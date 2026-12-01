import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { homedir } from "node:os"
import { z } from "zod"
import { imageSize, LABEL_SPACE } from "../shared/layout"
import type { Comment, Image } from "../shared/types"
import { assetPath, getAsset, ingest } from "./assets"
import { db } from "./db"
import { renderComment, renderImage, renderView } from "./render"
import * as store from "./store"

export const PUBLIC_URL = process.env.AGENT_CANVAS_PUBLIC_URL ?? "http://localhost:4401"
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(PUBLIC_URL).hostname)

export const INSTRUCTIONS = `agent-canvas is a shared canvas for showing images to a person and reading their feedback.
Files hold sections; sections hold images in an automatic grid (you never position images inside a section).
Images can also sit loose on the canvas at x/y, but prefer sections.

Putting images up: list_files (reuse a file that fits the work) or create_file, then upsert_sections (or upsert_section) for the groups, then add_images, then view to check it, then give the person the url.

- Ids are yours to choose: short, lowercase, meaningful slugs (e.g. "settings-dark-empty"). Remember them so you can refer to images later without looking them up.
- Titles say exactly what the image shows, in plain words, with what sets it apart from its neighbours first: "Settings dialog, Providers tab, no API keys, dark mode". Keep them under about 40 characters: zoomed out, the canvas cuts titles to the image's width. No marketing words, no "showcasing", no emoji.
- Section titles name the group and what sets it apart: "Settings dialogs, light mode", not "Light mode".
- Descriptions are optional. Only add one when something important does not fit in the title.
- A section holds a whole group (say, all light-mode screens), never just one image: ten light and dark screenshots are two sections of five. One section per group the person will compare. Light and dark (or before and after) go in two sections side by side: place: { to: "<light section>", side: "right" }. A later round goes below the earlier one: side: "below". Leave unrelated groups far apart.
- columns: 2–3 for full-window screenshots, 4–8 for icons and other small images.
- One canvas unit is one CSS pixel, so a 2x screenshot shows at half its pixel width. The density is read from PNGs that record it (macOS screenshots do); otherwise pass scale. Screenshots from one display must all have the same scale, or some look twice as big: add_images warns about this, and update_images fixes it. To show a very large image (poster, photo, map) smaller, set displayWidth; scale is only pixel density.
- To change a section, call upsert_section with its id and only the fields to change (a new place or x/y moves it). move_images reorders images or moves them between sections.
- The person comments by clicking (point) or dragging (area) on the canvas. list_comments shows what isn't addressed yet (and marks open ones read), view_comments shows what each points at, and mark_comments "addressed" records what you've acted on. Comments you can't act on from here stay "read"; say why in your reply.
- Use view to look at the canvas yourself before telling the person it is ready.
- Link the person to the canvas with the url returned by tools.`

const sideSchema = z.enum(["right", "below", "left", "above"])
const positionSchema = {
  index: z.number().int().min(0).optional().describe("Insert at this 0-based position in the section"),
  after: z.string().optional().describe("Insert after this image id"),
  before: z.string().optional().describe("Insert before this image id"),
}

const fileArg = z.string().describe("File id")

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
type Result = { content: Content[]; isError?: boolean; structuredContent?: Record<string, unknown> }

/** Prose for models reading the result, plus the same facts as JSON for agents scripting the calls. */
const NEXT_VIEW = "Next: call view to check the layout before sharing the link."
const both = (t: string, data: Record<string, unknown>): Result => ({ content: [{ type: "text", text: t }], structuredContent: { summary: t, ...data } })

const warningsOut = z.array(z.string()).describe("Things to check, e.g. scale mismatches")
const imageOut = z.object({ id: z.string(), title: z.string(), section: z.string().nullable(), width: z.number(), height: z.number(), scale: z.number(), displayWidth: z.number().nullable(), url: z.string() })
const rectOut = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
const imageData = (file: string, i: Image) => ({ id: i.id, title: i.title, section: i.section, width: i.width, height: i.height, scale: i.scale, displayWidth: i.displayWidth, url: imageUrl(file, i.id) })
const rectData = (r: { x: number; y: number; w: number; h: number }) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })
const png = (buf: Buffer): Content => ({ type: "image", data: buf.toString("base64"), mimeType: "image/png" })

export type LinkTarget = { image: string } | { section: string }

/**
 * Links used to carry ?focus=, which zooms to an image before a section. The web app reads ?image= and
 * ?section= now and still understands old ?focus= links, so new links leave it off.
 */
const LEGACY_FOCUS = false

/** A link to a file, zoomed to one image or section when given. */
export function fileUrl(file: string, target?: LinkTarget, opts: { imageExists?: (id: string) => boolean } = {}) {
  const base = `${PUBLIC_URL}/f/${encodeURIComponent(file)}`
  if (!target) return base
  const [kind, id] = "image" in target ? ["image", target.image] : ["section", target.section]
  const params = new URLSearchParams({ [kind]: id })
  if (LEGACY_FOCUS && (kind === "image" || !opts.imageExists?.(id))) params.set("focus", id)
  return `${base}?${params}`
}

const sectionUrl = (file: string, id: string) => fileUrl(file, { section: id }, { imageExists: (i) => !!store.getImage(file, i) })
const imageUrl = (file: string, id: string) => fileUrl(file, { image: id })

function ago(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

function describeImage(image: Image, extra = "") {
  const size = `${image.width}×${image.height}${image.scale !== 1 ? ` @${image.scale}x` : ""}${image.displayWidth ? `, shown ${Math.round(image.displayWidth)} wide` : ""}`
  const parts = [`${image.id} — "${image.title}" (${size})`]
  if (image.tags.length) parts.push(`tags: ${image.tags.join(", ")}`)
  if (extra) parts.push(extra)
  let line = parts.join(" · ")
  if (image.description) line += `\n      ${image.description}`
  return line
}

const pct = (v: number) => `${Math.round(v * 100)}%`

/** Where a comment on the empty canvas is, relative to the closest section, so it can be read without a picture. */
function nearSection(file: string, x: number, y: number) {
  let best: { id: string; d: number; where: string } | null = null
  for (const [id, r] of store.docLayout(file).sections) {
    const dx = x < r.x ? r.x - x : x > r.x + r.w ? x - r.x - r.w : 0
    const dy = y < r.y ? r.y - y : y > r.y + r.h ? y - r.y - r.h : 0
    const d = Math.hypot(dx, dy)
    const where =
      d === 0 ? "inside" : dy >= dx ? (y < r.y ? `${Math.round(dy)} units above` : `${Math.round(dy)} units below`) : x < r.x ? `${Math.round(dx)} units left of` : `${Math.round(dx)} units right of`
    if (!best || d < best.d) best = { id, d, where }
  }
  return best ? ` (${best.where} section ${best.id})` : ""
}

function describeComment(c: Comment, images: Map<string, Image>, file?: string) {
  const edited = c.updatedAt - c.createdAt > 1000 ? `, edited ${ago(c.updatedAt)}` : ""
  return `[${c.id}] ${c.status} · ${c.author.name} · ${ago(c.createdAt)}${edited}\n  ${commentWhere(c, images, file)}\n  "${c.body}"`
}

function commentWhere(c: Comment, images: Map<string, Image>, file?: string) {
  const a = c.anchor
  const area = a.w !== undefined && a.h !== undefined
  let where: string
  if (a.image) {
    const image = images.get(a.image)
    const title = image ? ` "${image.title}"` : " (image was removed)"
    if (area) {
      where = `area on ${a.image}${title}: x ${pct(a.x)}–${pct(a.x + a.w!)}, y ${pct(a.y)}–${pct(a.y + a.h!)}`
      if (image) where += ` (pixels ${Math.round(a.x * image.width)},${Math.round(a.y * image.height)} to ${Math.round((a.x + a.w!) * image.width)},${Math.round((a.y + a.h!) * image.height)})`
    } else {
      where = `point on ${a.image}${title} at x ${pct(a.x)}, y ${pct(a.y)}`
      if (image) where += ` (pixel ${Math.round(a.x * image.width)},${Math.round(a.y * image.height)})`
    }
  } else {
    where = area
      ? `area on the canvas, not on an image: ${Math.round(a.x)},${Math.round(a.y)} size ${Math.round(a.w!)}×${Math.round(a.h!)} in canvas units`
      : `point on the canvas, not on an image: ${Math.round(a.x)},${Math.round(a.y)} in canvas units`
    if (file) where += nearSection(file, a.x + (a.w ?? 0) / 2, a.y + (a.h ?? 0) / 2)
  }
  return where
}

/**
 * Screenshots often arrive without the DPI that says they're 2x, and then show at twice the size
 * of their neighbours. Point it out so the agent can pass scale.
 */
function scaleNotes(file: string, added: Image[], explicit: Set<string>) {
  const unsure = added.filter((i) => i.scale === 1 && !i.displayWidth && !explicit.has(i.id))
  if (!unsure.length) return ""
  const others = store.listImages(file).filter((i) => i.scale !== 1 && (!added[0]?.section || i.section === added[0].section))
  const mismatched = unsure.filter((i) => others.some((o) => o.width === i.width && o.height === i.height))
  if (mismatched.length) {
    return `Check the scale: ${mismatched.map((i) => i.id).join(", ")} ${mismatched.length === 1 ? "is" : "are"} shown at 1x, but other images here with the same pixel size are @${others[0]!.scale}x, so ${mismatched.length === 1 ? "it looks" : "they look"} twice as big. If they come from the same display, set scale with update_images.`
  }
  const huge = unsure.filter((i) => i.width >= 6000 || i.height >= 6000)
  if (huge.length) {
    return `${huge.map((i) => `${i.id} (${i.width}×${i.height})`).join(", ")}: shown at real size, one pixel per canvas unit, so ${huge.length === 1 ? "it dwarfs" : "they dwarf"} normal screenshots. To show ${huge.length === 1 ? "it" : "them"} smaller, set displayWidth with update_images (e.g. displayWidth: 2400) or give ${huge.length === 1 ? "it" : "them"} a section of ${huge.length === 1 ? "its" : "their"} own.`
  }
  const big = unsure.filter((i) => i.width >= 1800)
  if (big.length) {
    return `${big.map((i) => i.id).join(", ")}: no pixel density recorded, shown at 1x (one pixel per canvas unit). If ${big.length === 1 ? "it is a retina screenshot" : "these are retina screenshots"}, set scale: 2 with update_images.`
  }
  return ""
}

/**
 * A full window dropped into a row of toasts makes its whole column that wide. Say so when an image
 * is far wider than the rest of its section.
 */
function widthNotes(file: string, section: string, ids: string[]) {
  const images = store.listImages(file).filter((i) => i.section === section)
  const notes: string[] = []
  for (const id of ids) {
    const image = images.find((i) => i.id === id)
    if (!image) continue
    const others = images.filter((i) => !ids.includes(i.id)).map((i) => imageSize(i).w).sort((a, b) => a - b)
    if (others.length < 2) continue
    const median = others[Math.floor(others.length / 2)]!
    const w = imageSize(image).w
    if (w > median * 3) {
      notes.push(
        `${id} is ${Math.round(w / median)}× wider than the rest of section ${section} (${Math.round(w)} vs about ${Math.round(median)} units), so its column is that wide and its neighbours sit in empty space. Give it a section of its own, or set displayWidth to show it smaller.`,
      )
    }
  }
  return notes
}

async function loadSource(source: { path?: string; url?: string; data?: string }) {
  if (source.path) {
    const path = source.path.replace(/^~(?=\/|$)/, homedir())
    const file = Bun.file(path)
    if (!(await file.exists())) throw new store.UserError(`File not found: ${source.path}`)
    return new Uint8Array(await file.arrayBuffer())
  }
  if (source.url) {
    const res = await fetch(source.url)
    if (!res.ok) throw new store.UserError(`Could not download ${source.url}: ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  }
  if (source.data) {
    const b64 = source.data.replace(/^data:[^;]+;base64,/, "")
    return new Uint8Array(Buffer.from(b64, "base64"))
  }
  throw new store.UserError("Each image needs path, url or data.")
}

function overview(file: string) {
  const meta = store.requireFile(file)
  const sections = store.listSections(file)
  const images = store.listImages(file)
  const comments = store.listComments(file)
  const lay = store.docLayout(file)
  const counts = { open: 0, read: 0, addressed: 0 }
  const perImage = new Map<string, { open: number; read: number }>()
  for (const c of comments) {
    counts[c.status]++
    if (c.anchor.image && c.status !== "addressed") {
      const p = perImage.get(c.anchor.image) ?? { open: 0, read: 0 }
      p[c.status]++
      perImage.set(c.anchor.image, p)
    }
  }
  const commentNote = (id: string) => {
    const p = perImage.get(id)
    if (!p) return ""
    return [p.open && `${p.open} open`, p.read && `${p.read} read`].filter(Boolean).join(", ") + " comments"
  }
  const lines = [
    `${meta.name} (${meta.id}) — ${sections.length} sections, ${images.length} images`,
    `Comments: ${counts.open} open, ${counts.read} read, ${counts.addressed} addressed`,
    `URL: ${fileUrl(file)}`,
    "",
  ]
  for (const s of sections) {
    const r = lay.sections.get(s.id)!
    const place = s.place ? `${s.place.side} ${s.place.to}` : `at ${Math.round(s.x)},${Math.round(s.y)}`
    const list = images.filter((i) => i.section === s.id).sort((a, b) => a.order - b.order)
    lines.push(
      `Section ${s.id} — "${s.title}" · ${s.columns} columns · ${place} · bounds ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}×${Math.round(r.h)}`,
    )
    if (!list.length) lines.push("    (empty)")
    list.forEach((image, i) => lines.push(`  ${i}. ${describeImage(image, commentNote(image.id))}`))
    lines.push("")
  }
  const loose = images.filter((i) => !i.section || !sections.some((s) => s.id === i.section))
  if (loose.length) {
    lines.push("Loose images")
    for (const image of loose) {
      lines.push(`  - ${describeImage(image, [`at ${Math.round(image.x)},${Math.round(image.y)}`, commentNote(image.id)].filter(Boolean).join(" · "))}`)
    }
  }
  return lines.join("\n").trimEnd()
}

function overviewData(file: string) {
  const meta = store.requireFile(file)
  const sections = store.listSections(file)
  const images = store.listImages(file)
  const comments = store.listComments(file)
  const lay = store.docLayout(file)
  const counts = { open: 0, read: 0, addressed: 0 }
  const unaddressed = new Map<string, number>()
  for (const c of comments) {
    counts[c.status]++
    if (c.anchor.image && c.status !== "addressed") unaddressed.set(c.anchor.image, (unaddressed.get(c.anchor.image) ?? 0) + 1)
  }
  const entry = (i: Image) => {
    const { section: _, ...rest } = imageData(file, i)
    return { ...rest, unaddressedComments: unaddressed.get(i.id) ?? 0 }
  }
  return {
    file: { id: meta.id, name: meta.name, url: fileUrl(file) },
    comments: counts,
    sections: sections.map((s) => ({
      id: s.id,
      title: s.title,
      columns: s.columns,
      place: s.place,
      bounds: rectData(lay.sections.get(s.id)!),
      images: images.filter((i) => i.section === s.id).sort((a, b) => a.order - b.order).map(entry),
    })),
    loose: images.filter((i) => !i.section || !sections.some((s) => s.id === i.section)).map((i) => ({ ...entry(i), x: i.x, y: i.y })),
  }
}

/** The call log keeps the latest calls only, so it can't grow without bound. */
const LOG_KEEP = 5000
let logged = 0
const pruneLog = () => db.query("delete from mcp_log where id <= (select max(id) from mcp_log) - ?").run(LOG_KEEP)
pruneLog()

function log(tool: string, args: unknown, ok: boolean, result: string, ms: number) {
  const clean = JSON.stringify(args, (key, value) =>
    key === "data" && typeof value === "string" ? `<${value.length} chars>` : value,
  )
  db.query("insert into mcp_log (ts, tool, args, ok, result, ms) values (?, ?, ?, ?, ?, ?)").run(
    Date.now(),
    tool,
    clean.slice(0, 2000),
    ok ? 1 : 0,
    result.slice(0, 2000),
    ms,
  )
  if (++logged % 200 === 0) pruneLog()
}

function createServer() {
  const server = new McpServer({ name: "agent-canvas", version: "0.1.0" }, { instructions: INSTRUCTIONS })

  const tool = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: S,
    run: (args: z.infer<z.ZodObject<S>>) => Promise<Result> | Result,
    readOnly = false,
    outputSchema?: z.ZodRawShape,
  ) => {
    // Some clients (OpenCode's Code Mode) show only the structured result, so it always carries the prose too.
    const output = outputSchema && { summary: z.string().describe("The whole result in words, including warnings"), ...outputSchema }
    server.registerTool(name, { description, inputSchema: schema, outputSchema: output, annotations: { readOnlyHint: readOnly } }, (async (args: any) => {
      const start = performance.now()
      try {
        const result = await run(args)
        const summary = result.content.map((c) => (c.type === "text" ? c.text : "<image>")).join("\n")
        log(name, args, true, summary, Math.round(performance.now() - start))
        return result
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log(name, args, false, message, Math.round(performance.now() - start))
        if (!(error instanceof store.UserError)) console.error(error)
        return { content: [{ type: "text", text: message }], isError: true }
      }
    }) as any)
  }

  tool(
    "list_files",
    "List canvas files, most recently changed first. Archived files are left out unless archived is true.",
    { archived: z.boolean().optional().describe("List archived files instead") },
    ({ archived }) => {
      const files = store.listFiles({ archived })
      const hidden = archived ? 0 : store.listFiles({ archived: true }).length
      const note = hidden ? `\n(${hidden} archived file${hidden === 1 ? "" : "s"} not shown; list_files with archived: true)` : ""
      const data = { files: files.map((f) => ({ id: f.id, name: f.name, updatedAt: f.updatedAt, url: fileUrl(f.id) })), archivedHidden: hidden }
      if (!files.length) return both((archived ? "No archived files." : "No files yet. Create one with create_file.") + note, data)
      return both(files.map((f) => `${f.id} — "${f.name}" · changed ${ago(f.updatedAt)} · ${fileUrl(f.id)}`).join("\n") + note, data)
    },
    true,
    { files: z.array(z.object({ id: z.string(), name: z.string(), updatedAt: z.number(), url: z.string() })), archivedHidden: z.number() },
  )

  tool(
    "create_file",
    "Create a canvas file. Use one file per project or review (e.g. \"desktop-audit\"). Fails if the id is taken; check list_files first to reuse a file that fits.",
    { name: z.string().min(1).describe("Human name, e.g. \"Desktop app audit\""), id: z.string().optional().describe("Slug id; generated from name if omitted") },
    ({ name, id }) => {
      const file = store.createFile({ name, id })
      return both(`Created ${file.id}. ${fileUrl(file.id)}`, { id: file.id, url: fileUrl(file.id) })
    },
    false,
    { id: z.string(), url: z.string() },
  )

  tool(
    "archive_file",
    "Archive a file you no longer need, such as a scratch or test canvas. It disappears from list_files, search_images and the file switcher; nothing is deleted, and unarchive_file brings it back.",
    { file: fileArg },
    ({ file }) => {
      store.archiveFile(file, true)
      return both(`Archived ${file}. unarchive_file brings it back.`, { file, archived: true })
    },
    false,
    { file: z.string(), archived: z.boolean() },
  )

  tool(
    "unarchive_file",
    "Bring an archived file back into list_files, search and the switcher.",
    { file: fileArg },
    ({ file }) => {
      store.archiveFile(file, false)
      const url = fileUrl(file)
      return both(`Unarchived ${file}. ${url}`, { file, archived: false, url })
    },
    false,
    { file: z.string(), archived: z.boolean(), url: z.string() },
  )

  tool(
    "rename_file",
    "Rename a file.",
    { file: fileArg, name: z.string().min(1) },
    ({ file, name }) => {
      store.renameFile(file, name)
      const url = fileUrl(file)
      return both(`Renamed ${file} to "${name}".`, { file, name, url })
    },
    false,
    { file: z.string(), name: z.string(), url: z.string() },
  )

  tool(
    "overview",
    "Text outline of a file: sections in order with their images (id, title, size, tags), placement and comment counts. Cheap; call it first.",
    { file: fileArg },
    ({ file }) => both(overview(file), overviewData(file)),
    true,
    {
      file: z.object({ id: z.string(), name: z.string(), url: z.string() }),
      comments: z.object({ open: z.number(), read: z.number(), addressed: z.number() }),
      sections: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          columns: z.number(),
          place: z.object({ to: z.string(), side: z.string(), gap: z.number() }).nullable(),
          bounds: rectOut,
          images: z.array(imageOut.omit({ section: true }).extend({ unaddressedComments: z.number() })),
        }),
      ),
      loose: z.array(imageOut.omit({ section: true }).extend({ x: z.number(), y: z.number(), unaddressedComments: z.number() })),
    },
  )

  tool(
    "view",
    "Render part of the canvas to an image, as the person sees it, with numbered comment markers. Pick one of section, images or rect; with none, renders the whole file.",
    {
      file: fileArg,
      section: z.string().optional(),
      images: z.array(z.string()).optional(),
      rect: z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).optional().describe("World coordinates"),
      width: z.number().int().min(200).max(1800).optional().describe("Output width in pixels, default 1600"),
      comments: z.boolean().optional().describe("Draw comment markers, default true"),
    },
    async ({ file, section, images, rect, width, comments }) => {
      const out = await renderView(file, { section, images, rect }, { width, comments })
      const legend = out.legend.length ? `\nComments shown:\n${out.legend.join("\n")}` : ""
      const summary = `${out.width}×${out.height}${legend}`
      return {
        content: [png(out.png), { type: "text", text: summary }],
        structuredContent: { summary, width: out.width, height: out.height, comments: out.legend },
      }
    },
    true,
    { width: z.number(), height: z.number(), comments: z.array(z.string()).describe("The numbered comment markers drawn on the image") },
  )

  tool(
    "get_image",
    "Get one image at up to 1800px, or a zoomed-in region of it. Optionally draws its comments on it. Also gives a URL for the original file, e.g. to download it and make an edited version.",
    {
      file: fileArg,
      id: z.string(),
      region: z
        .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) })
        .optional()
        .describe("Crop as 0–1 fractions of the image"),
      comments: z.boolean().optional().describe("Draw comment markers, default false"),
    },
    async ({ file, id, region, comments }) => {
      const image = store.requireImage(file, id)
      const list = comments ? store.listComments(file).filter((c) => c.anchor.image === id) : []
      const out = await renderImage(file, image, { region, comments: list })
      const legend = out.legend.length ? `\nComments:\n${out.legend.join("\n")}` : ""
      const mime = getAsset(image.asset)?.mime ?? "image"
      // The server's own path only means something to agents on the same machine.
      const local = LOCAL ? `\n  Local path (no extension): ${assetPath(image.asset, "full")}` : ""
      const originalUrl = `${PUBLIC_URL}/assets/${image.asset}`
      const localPath = LOCAL ? assetPath(image.asset, "full") : null
      const original = `\nOriginal (${mime}, ${image.width}×${image.height}): ${originalUrl}${local}`
      const summary = describeImage(image) + original + legend
      return {
        content: [png(out.png), { type: "text", text: summary }],
        structuredContent: { summary, image: imageData(file, image), originalUrl, localPath, comments: out.legend },
      }
    },
    true,
    {
      image: imageOut,
      originalUrl: z.string(),
      localPath: z.string().nullable(),
      comments: z.array(z.string()),
    },
  )

  tool(
    "add_images",
    "Add images to a section (in order, at the end unless index/after/before is given) or loose on the canvas at x/y. Each image needs a source (path, url or base64 data) and a title. PNG, JPEG, WebP, GIF, AVIF and SVG all work. Create the section with upsert_section first. Sources that can't be read are skipped and listed; the rest are added.",
    {
      file: fileArg,
      section: z.string().optional().describe("Section id. Omit to place loose images (then each needs x and y)"),
      ...positionSchema,
      images: z
        .array(
          z.object({
            id: z.string().optional().describe("Your slug for this image; generated from the title if omitted"),
            path: z.string().optional().describe("Local file path"),
            url: z.string().optional(),
            data: z.string().optional().describe("Base64 or data URL"),
            title: z.string().min(1),
            description: z.string().optional(),
            tags: z.array(z.string()).optional(),
            source: z.string().optional().describe("Where it came from: route, prompt, command, session…"),
            scale: z.number().positive().optional().describe("Pixel density (2 for a retina screenshot). Read from the PNG when it records one, otherwise 1"),
            displayWidth: z.number().positive().optional().describe("Show it this many canvas units wide instead of its real size, e.g. to shrink a poster or photo. Keeps the aspect ratio"),
            x: z.number().optional(),
            y: z.number().optional(),
          }),
        )
        .min(1),
    },
    async ({ file, section, index, after, before, images }) => {
      store.requireFile(file)
      if (section) store.requireSection(file, section)
      // One unreadable source shouldn't sink the batch: add the rest and say what was skipped.
      const inputs: store.ImageInput[] = []
      const given: typeof images = []
      const skipped: string[] = []
      for (const image of images) {
        try {
          inputs.push({ ...image, asset: await ingest(await loadSource(image)) })
          given.push(image)
        } catch (error) {
          const why = error instanceof store.UserError ? error.message : `could not read it as an image (${error instanceof Error ? error.message : error})`
          skipped.push(`  ${image.id ?? image.title}: ${why}`)
        }
      }
      if (!inputs.length) throw new store.UserError(`Nothing added.\n${skipped.join("\n")}`)
      const added = store.addImages(file, inputs, { section, index, after, before })
      const explicit = new Set(added.filter((_, i) => given[i]?.scale !== undefined || given[i]?.displayWidth !== undefined).map((i) => i.id))
      const r = section ? store.docLayout(file).sections.get(section) : undefined
      const size = r ? `\nSection ${section} is now ${Math.round(r.w)}×${Math.round(r.h)} at ${Math.round(r.x)},${Math.round(r.y)}.` : ""
      const skipNote = skipped.length ? `\nNot added (${skipped.length}):\n${skipped.join("\n")}` : ""
      const warnings = [scaleNotes(file, added, explicit), ...(section ? widthNotes(file, section, added.map((i) => i.id)) : [])].filter(Boolean)
      const url = section ? sectionUrl(file, section) : added[0] ? imageUrl(file, added[0].id) : fileUrl(file)
      return both(
        `Added ${added.length} image${added.length === 1 ? "" : "s"}${section ? ` to ${section}` : ""}:\n${added.map((i) => `  ${describeImage(i)}`).join("\n")}${skipNote}${warnings.map((w) => `\n${w}`).join("")}${size}\n${url}\n${NEXT_VIEW}`,
        {
          added: added.map((i) => imageData(file, i)),
          skipped: skipped.map((s) => s.trim()),
          warnings,
          section: section && r ? { id: section, bounds: rectData(r) } : null,
          url,
        },
      )
    },
    false,
    {
      added: z.array(imageOut),
      skipped: z.array(z.string()).describe("Sources that couldn't be read, with the reason"),
      warnings: warningsOut,
      section: z.object({ id: z.string(), bounds: rectOut }).nullable(),
      url: z.string(),
    },
  )

  tool(
    "update_images",
    "Change titles, descriptions, tags, source, scale, display width or ids of images, or replace an image's file in place (path, url or data) while keeping its position and comments. Comments follow a renamed id.",
    {
      file: fileArg,
      images: z
        .array(
          z.object({
            id: z.string(),
            newId: z.string().optional(),
            path: z.string().optional().describe("Replace the image file from a local path"),
            url: z.string().optional().describe("Replace the image file from a URL"),
            data: z.string().optional().describe("Replace the image file from base64 or a data URL"),
            title: z.string().min(1).optional(),
            description: z.string().optional(),
            tags: z.array(z.string()).optional(),
            source: z.string().optional(),
            scale: z.number().positive().optional(),
            displayWidth: z.number().positive().nullable().optional().describe("Canvas units wide; null goes back to the size from scale"),
          }),
        )
        .min(1),
    },
    async ({ file, images }) => {
      store.requireFile(file)
      const patches: store.ImagePatch[] = []
      const replaced: number[] = []
      for (let i = 0; i < images.length; i++) {
        const img = images[i]!
        if (img.path || img.url || img.data) {
          patches.push({ ...img, asset: await ingest(await loadSource(img)) })
          replaced.push(i)
        } else {
          patches.push(img)
        }
      }
      const updated = store.updateImages(file, patches)
      const replacedImages = replaced.map((i) => updated[i]!)
      const explicit = new Set(
        replaced
          .filter((i) => images[i]?.scale !== undefined || images[i]?.displayWidth !== undefined)
          .map((i) => updated[i]!.id),
      )
      const warnings: string[] = []
      if (replacedImages.length) {
        const sNote = scaleNotes(file, replacedImages, explicit)
        if (sNote) warnings.push(sNote)
        const bySection = new Map<string, string[]>()
        for (const img of replacedImages) {
          if (!img.section) continue
          bySection.set(img.section, [...(bySection.get(img.section) ?? []), img.id])
        }
        for (const [sec, ids] of bySection) warnings.push(...widthNotes(file, sec, ids))
      }
      const lines = updated.map((i) => describeImage(i)).join("\n")
      const warn = warnings.map((w) => `\n${w}`).join("")
      const next = replacedImages.length ? `\n${NEXT_VIEW}` : ""
      return both(`${lines}${warn}${next}`, { updated: updated.map((i) => imageData(file, i)), warnings })
    },
    false,
    { updated: z.array(imageOut), warnings: warningsOut },
  )

  tool(
    "move_images",
    "Reorder images within a section, move them to another section, or take them out of sections (section: null with x/y). The ids keep the order given. To create or move a section itself, use upsert_section.",
    {
      file: fileArg,
      ids: z.array(z.string()).min(1),
      section: z.string().nullable(),
      ...positionSchema,
      x: z.number().optional(),
      y: z.number().optional(),
    },
    ({ file, ids, section, index, after, before, x, y }) => {
      const from = new Set(ids.map((id) => store.requireImage(file, id).section).filter((s): s is string => !!s && s !== section))
      if (section === null) {
        if (x === undefined || y === undefined) throw new store.UserError("Loose images need x and y.")
        store.moveImages(file, ids, { section: null, x, y })
      } else store.moveImages(file, ids, { section, index, after, before })
      // Only the sections that changed, in their new order; overview has the rest.
      const images = store.listImages(file)
      const ordered = (s: string) => images.filter((i) => i.section === s).sort((a, b) => a.order - b.order).map((i) => i.id)
      const changed = [...(section ? [section] : []), ...from]
      const lines = [
        ...(section ? [] : [`  loose at ${x},${y}: ${ids.join(", ")}`]),
        ...changed.map((s) => `  ${s}: ${ordered(s).join(", ") || "(empty)"}`),
      ]
      const warnings = section ? widthNotes(file, section, ids) : []
      const url = section ? sectionUrl(file, section) : imageUrl(file, ids[0]!)
      return both(`Moved ${ids.length}. New order:\n${lines.join("\n")}${warnings.map((w) => `\n${w}`).join("")}\n${url}\n${NEXT_VIEW}`, {
        sections: changed.map((s) => ({ id: s, images: ordered(s) })),
        warnings,
        url,
      })
    },
    false,
    { sections: z.array(z.object({ id: z.string(), images: z.array(z.string()).describe("Image ids in their new order") })), warnings: warningsOut, url: z.string() },
  )

  tool(
    "remove_images",
    "Delete images from the file. Their comments stay, marked as on a removed image.",
    { file: fileArg, ids: z.array(z.string()).min(1) },
    ({ file, ids }) => {
      store.removeImages(file, ids)
      return both(`Removed ${ids.join(", ")}.`, { removed: ids })
    },
    false,
    { removed: z.array(z.string()) },
  )

  const sectionInputSchema = {
    id: z.string().optional().describe("Section slug; generated from the title if omitted"),
    title: z.string().optional().describe("Required when creating"),
    columns: z.number().int().min(1).max(40).optional().describe("Default 4"),
    gap: z.number().min(0).max(1000).optional().describe("Space between images, default 48"),
    place: z
      .object({ to: z.string().describe("Another section id"), side: sideSchema, gap: z.number().min(0).optional().describe("Default 160") })
      .nullable()
      .optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  }

  const sectionOut = z.object({ id: z.string(), created: z.boolean(), bounds: rectOut, url: z.string() })

  tool(
    "upsert_section",
    `Create a section, or update one by id. Sections lay out their images in a grid with \`columns\` columns, each as wide as its widest image. Images always show at their real size. The section grows to fit.
Placement: "place" puts it next to another section (it follows that section when it grows); x/y puts it at a fixed spot. A new section with neither goes below the last section.
Updating: pass the id and only the fields to change; the rest stay as they are. A new place moves the section next to another one; x/y pins it at a fixed spot and drops its place. When a section placed in a stack moves away, the section stacked below it takes its old slot, so "put X first" is one call; sections beside it (left/right) move with it. A placement that would make a loop is refused.`,
    { file: fileArg, ...sectionInputSchema },
    ({ file, ...input }) => {
      const existed = input.id ? !!store.getSection(file, input.id) : false
      const section = store.upsertSection(file, input)
      const r = store.docLayout(file).sections.get(section.id)!
      return both(
        `${existed ? "Updated" : "Created"} section ${section.id} "${section.title}" · ${section.columns} columns · bounds ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}×${Math.round(r.h)}\n${sectionUrl(file, section.id)}${existed ? `\n${NEXT_VIEW}` : ""}`,
        { id: section.id, created: !existed, bounds: rectData(r), url: sectionUrl(file, section.id) },
      )
    },
    false,
    sectionOut.shape,
  )

  tool(
    "upsert_sections",
    "Create or update multiple sections in one call, in order (so later entries can reference earlier ones in place.to).",
    {
      file: fileArg,
      sections: z.array(z.object(sectionInputSchema)).min(1),
    },
    ({ file, sections }) => {
      store.requireFile(file)
      const results: { section: ReturnType<typeof store.upsertSection>; created: boolean }[] = []
      for (const input of sections) {
        const existed = input.id ? !!store.getSection(file, input.id) : false
        results.push({ section: store.upsertSection(file, input), created: !existed })
      }
      const lay = store.docLayout(file)
      const anyUpdated = results.some((r) => !r.created)
      const data = results.map(({ section, created }) => {
        const r = lay.sections.get(section.id)!
        return { id: section.id, created, bounds: rectData(r), url: sectionUrl(file, section.id) }
      })
      const lines = results.map(({ section, created }, i) => {
        const b = data[i]!.bounds
        return `${created ? "Created" : "Updated"} section ${section.id} "${section.title}" · ${section.columns} columns · bounds ${b.x},${b.y} ${b.w}×${b.h}`
      })
      const url = data[0]?.url ?? fileUrl(file)
      return both(`${lines.join("\n")}\n${url}${anyUpdated ? `\n${NEXT_VIEW}` : ""}`, { sections: data, url })
    },
    false,
    { sections: z.array(sectionOut), url: z.string() },
  )

  tool(
    "remove_section",
    "Delete a section. Its images are deleted too unless keepImages is true (then they stay loose where they were).",
    { file: fileArg, id: z.string(), keepImages: z.boolean().optional() },
    ({ file, id, keepImages }) => {
      const keptLoose = keepImages ?? false
      const out = store.removeSection(file, id, keptLoose)
      return both(`Removed ${id} (${out.images} images ${keptLoose ? "kept loose" : "deleted"}).`, {
        id,
        images: out.images,
        keptLoose,
      })
    },
    false,
    { id: z.string(), images: z.number(), keptLoose: z.boolean() },
  )

  tool(
    "search_images",
    "Find images across all files (or one file) by words in their id, title, description, tags or source. Use it to find earlier screenshots or generated images. Each result has a link that zooms to the image.",
    {
      query: z.string().optional(),
      tags: z.array(z.string()).optional(),
      file: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    ({ query, tags, file, limit }) => {
      const results = store.searchImages({ text: query, tags, file, limit })
      if (!results.length) return both("Nothing found.", { results: [] })
      // The same picture often sits in several files; list it once with the other places.
      const groups = new Map<string, typeof results>()
      for (const r of results) groups.set(r.image.asset, [...(groups.get(r.image.asset) ?? []), r])
      const lines = [...groups.values()].map(([first, ...rest]) => {
        const where = [first!.image.section ? `in ${first!.image.section}` : "loose", `added ${ago(first!.image.createdAt)}`].join(" · ")
        let line = `${first!.file}/${describeImage(first!.image, where)}\n      ${imageUrl(first!.file, first!.image.id)}`
        if (rest.length) line += `\n      Same image also in: ${rest.map((r) => `${r.file}/${r.image.id}`).join(", ")}`
        return line
      })
      const data = [...groups.values()].map(([first, ...rest]) => ({
        file: first!.file,
        ...imageData(first!.file, first!.image),
        createdAt: first!.image.createdAt,
        alsoIn: rest.map((r) => ({ file: r.file, id: r.image.id })),
      }))
      return both(lines.join("\n"), { results: data })
    },
    true,
    {
      results: z.array(
        imageOut.extend({ file: z.string(), createdAt: z.number(), alsoIn: z.array(z.object({ file: z.string(), id: z.string() })).describe("Copies of the same picture") }),
      ),
    },
  )

  tool(
    "list_comments",
    `Read the person's comments. Default: everything not yet addressed. Open comments are marked "read" when you list them (pass markRead: false to only peek). A comment the person edits goes back to "open".`,
    {
      file: fileArg,
      status: z.enum(["unaddressed", "open", "read", "addressed", "all"]).optional(),
      image: z.string().optional().describe("Only comments on this image"),
      section: z.string().optional().describe("Only comments on images in this section"),
      markRead: z.boolean().optional(),
    },
    ({ file, status = "unaddressed", image, section, markRead = true }) => {
      store.requireFile(file)
      const images = new Map(store.listImages(file).map((i) => [i.id, i]))
      let list = store.listComments(file)
      if (status === "unaddressed") list = list.filter((c) => c.status !== "addressed")
      else if (status !== "all") list = list.filter((c) => c.status === status)
      if (image) list = list.filter((c) => c.anchor.image === image)
      if (section) list = list.filter((c) => c.anchor.image && images.get(c.anchor.image)?.section === section)
      const data = list.map((c) => ({ id: c.id, status: c.status, author: c.author.name, body: c.body, where: commentWhere(c, images, file), image: c.anchor.image, anchor: c.anchor, createdAt: c.createdAt, updatedAt: c.updatedAt }))
      if (!list.length) return both(`No ${status === "all" ? "" : status + " "}comments.`, { comments: [] })
      const body = list.map((c) => describeComment(c, images, file)).join("\n\n")
      const open = list.filter((c) => c.status === "open").map((c) => c.id)
      if (markRead && open.length) store.setCommentStatus(file, open, "read")
      return both(`${list.length} comments${markRead && open.length ? ` (${open.length} now marked read)` : ""}:\n\n${body}\n\nUse view_comments to see what they point at.`, { comments: data })
    },
    false,
    {
      comments: z.array(
        z.object({
          id: z.string(),
          status: z.enum(["open", "read", "addressed"]).describe("Status before this call marked open ones read"),
          author: z.string(),
          body: z.string(),
          where: z.string().describe("What it points at, in words; view_comments shows it"),
          image: z.string().nullable(),
          anchor: z.object({ image: z.string().nullable(), x: z.number(), y: z.number(), w: z.number().optional(), h: z.number().optional() }).describe("0–1 fractions of the image, or canvas units when image is null"),
          createdAt: z.number(),
          updatedAt: z.number(),
        }),
      ),
    },
  )

  tool(
    "view_comments",
    "See what comments point at: for each comment, a crop of its image around the point or area with the marker drawn on.",
    { file: fileArg, ids: z.array(z.string()).min(1).max(12) },
    async ({ file, ids }) => {
      store.requireFile(file)
      const images = new Map(store.listImages(file).map((i) => [i.id, i]))
      const content: Content[] = []
      const lines: string[] = []
      const shown: { id: string; found: boolean; image: string | null }[] = []
      for (const id of ids) {
        const comment = store.getComment(file, id)
        if (!comment) {
          const msg = `[${id}] not found`
          content.push({ type: "text", text: msg })
          lines.push(msg)
          shown.push({ id, found: false, image: null })
          continue
        }
        const image = comment.anchor.image ? images.get(comment.anchor.image) : null
        if (image) {
          const out = await renderComment(file, comment, image)
          content.push(png(out.png))
        } else if (!comment.anchor.image) {
          const a = comment.anchor
          const w = Math.max(a.w ?? 0, 600)
          const h = Math.max(a.h ?? 0, 400)
          const rect = { x: a.x + (a.w ?? 0) / 2 - w / 2, y: a.y + (a.h ?? 0) / 2 - h / 2 - LABEL_SPACE, w, h }
          const out = await renderView(file, { rect }, { width: 1000 })
          content.push(png(out.png))
        }
        const desc = describeComment(comment, images, file)
        content.push({ type: "text", text: desc })
        lines.push(desc)
        shown.push({ id, found: true, image: comment.anchor.image })
      }
      return { content, structuredContent: { summary: lines.join("\n\n"), comments: shown } }
    },
    true,
    { comments: z.array(z.object({ id: z.string(), found: z.boolean(), image: z.string().nullable() })) },
  )

  tool(
    "mark_comments",
    `Set comment status: "addressed" once you've acted on it, "read" if seen but not done, "open" to put it back.`,
    { file: fileArg, ids: z.array(z.string()).min(1), status: z.enum(["open", "read", "addressed"]) },
    ({ file, ids, status }) => {
      store.setCommentStatus(file, ids, status)
      return both(`Marked ${ids.length} as ${status}.`, { ids, status })
    },
    false,
    { ids: z.array(z.string()), status: z.enum(["open", "read", "addressed"]) },
  )

  return server
}

export async function handleMcp(req: Request): Promise<Response> {
  const server = createServer()
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  const res = await transport.handleRequest(req)
  return res
}
