import sharp, { type OverlayOptions } from "sharp"
import { anchorRect, intersects, LABEL_SPACE, type Rect } from "../shared/layout"
import type { Comment, Image } from "../shared/types"
import { getAsset, pickTier } from "./assets"
import { imageWork } from "./limit"
import { docLayout, getSection, listComments, listImages, listSections, requireFile, UserError } from "./store"

const BG = "#f5f5f5"
const SECTION_FILL = "#ffffff"
const SECTION_STROKE = "#e3e3e3"
const ACCENT = "#e5484d"
const MAX_SIDE = 1800

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function truncate(text: string, px: number, size: number) {
  const max = Math.max(1, Math.floor(px / (size * 0.5)))
  return text.length > max ? text.slice(0, Math.max(1, max - 1)) + "…" : text
}

export type ViewTarget = { section?: string; images?: string[]; rect?: Rect }

export type Rendered = { png: Buffer; legend: string[]; width: number; height: number }

/** Renders part of the canvas the way the app draws it, with numbered comment markers. */
async function renderViewNow(file: string, target: ViewTarget, opts: { width?: number; comments?: boolean } = {}): Promise<Rendered> {
  requireFile(file)
  const lay = docLayout(file)
  const images = new Map(listImages(file).map((i) => [i.id, i]))
  const sections = listSections(file)

  let area: Rect | null = null
  if (target.rect) area = target.rect
  else if (target.section) {
    if (!getSection(file, target.section)) throw new UserError(`No section "${target.section}".`)
    area = lay.sections.get(target.section)!
  } else if (target.images?.length) {
    for (const id of target.images) {
      const r = lay.images.get(id)
      if (!r) throw new UserError(`No image "${id}".`)
      const withLabel = { x: r.x, y: r.y - LABEL_SPACE, w: r.w, h: r.h + LABEL_SPACE }
      area = area ? unionRect(area, withLabel) : withLabel
    }
  } else area = lay.bounds
  if (!area) throw new UserError("The file is empty.")

  const pad = Math.max(24, Math.min(area.w, area.h) * 0.04)
  const view = { x: area.x - pad, y: area.y - pad, w: area.w + pad * 2, h: area.h + pad * 2 }
  const want = Math.min(opts.width ?? 1600, MAX_SIDE)
  const fit = () => Math.min(want / view.w, MAX_SIDE / view.h, 2)
  // Like the app: section titles always sit just above the section (so the view grows to show them).
  const chipSize = (scale: number) => Math.max(12, Math.min(22, 26 * scale))
  let scale = fit()
  if (sections.length) {
    const room = (chipSize(scale) + 14) / scale
    view.y -= room
    view.h += room
    scale = fit()
  }
  const W = Math.max(1, Math.round(view.w * scale))
  const H = Math.max(1, Math.round(view.h * scale))
  const sx = (x: number) => (x - view.x) * scale
  const sy = (y: number) => (y - view.y) * scale

  const under: string[] = []
  const over: string[] = []
  for (const s of sections) {
    const r = lay.sections.get(s.id)!
    if (!intersects(r, view)) continue
    under.push(`<rect x="${sx(r.x)}" y="${sy(r.y)}" width="${r.w * scale}" height="${r.h * scale}" rx="6" fill="${SECTION_FILL}" stroke="${SECTION_STROKE}"/>`)
    const size = chipSize(scale)
    const label = esc(truncate(`${s.title}  [${s.id}]`, Math.max(r.w * scale, 160), size))
    over.push(`<text x="${sx(r.x)}" y="${sy(r.y) - 8}" font-size="${size}" font-weight="600" fill="#1e1e1e">${label}</text>`)
  }

  const layers: OverlayOptions[] = []
  for (const id of lay.order) {
    const r = lay.images.get(id)!
    if (!intersects(r, view)) continue
    const image = images.get(id)!
    const tile = await imageTile(image, r, view, scale)
    // A grey box only stands in for images that can't be drawn; behind real ones it shows through transparent corners.
    if (tile) layers.push(tile)
    else under.push(`<rect x="${sx(r.x)}" y="${sy(r.y)}" width="${r.w * scale}" height="${r.h * scale}" fill="#e8e8e8"/>`)
    // Captions use the label space and the row gap above the image, like the app, and hide when too small to read.
    const gap = sections.find((sec) => sec.id === image.section)?.gap ?? 48
    const size = Math.min(16, (LABEL_SPACE + Math.min(gap, 40)) * scale * 0.7)
    if (size < 8) continue
    // The id helps when there's room; otherwise the title matters more.
    const full = `${image.title}  [${id}]`
    // Cut to the image's own width, like the app, so captions never run into the next image.
    const room = r.w * scale
    if (room < 24) continue
    const label = esc(truncate(full, room, size) === full ? full : truncate(image.title, room, size))
    over.push(`<text x="${sx(r.x)}" y="${sy(r.y) - 6}" font-size="${size}" fill="#555">${label}</text>`)
  }

  const legend: string[] = []
  if (opts.comments !== false) {
    const comments = listComments(file)
    comments.forEach((c) => {
      const r = anchorRect(c.anchor, lay.images)
      if (!r || !intersects({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 }, view)) return
      const n = legend.length + 1
      legend.push(`${n}. [${c.id}] (${c.status}) ${c.author.name}: ${c.body}`)
      over.push(marker(n, r, sx, sy, scale, c.status))
    })
  }

  const svg = (parts: string[]) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Inter, Helvetica, Arial, sans-serif">${parts.join("")}</svg>`)

  const png = await sharp({ create: { width: W, height: H, channels: 4, background: BG } })
    .composite([{ input: svg(under), top: 0, left: 0 }, ...layers, { input: svg(over), top: 0, left: 0 }])
    .png()
    .toBuffer()
  return { png, legend, width: W, height: H }
}

function marker(n: number, r: Rect, sx: (x: number) => number, sy: (y: number) => number, scale: number, status: Comment["status"]) {
  const color = status === "addressed" ? "#30a46c" : ACCENT
  const parts: string[] = []
  if (r.w > 0 && r.h > 0) {
    parts.push(`<rect x="${sx(r.x)}" y="${sy(r.y)}" width="${Math.max(2, r.w * scale)}" height="${Math.max(2, r.h * scale)}" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-width="2" stroke-dasharray="6 4"/>`)
  }
  const point = !(r.w > 0 && r.h > 0)
  if (point) {
    parts.push(`<circle cx="${sx(r.x)}" cy="${sy(r.y)}" r="5" fill="none" stroke="${color}" stroke-width="2.5"/>`)
    parts.push(`<circle cx="${sx(r.x)}" cy="${sy(r.y)}" r="5" fill="none" stroke="#fff" stroke-width="1" stroke-opacity=".9"/>`)
  }
  const cx = sx(r.x + r.w) + (point ? 16 : 0)
  const cy = sy(r.y) - (point ? 16 : 0)
  parts.push(`<circle cx="${cx}" cy="${cy}" r="12" fill="${color}" stroke="#fff" stroke-width="2"/>`)
  parts.push(`<text x="${cx}" y="${cy + 4.5}" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${n}</text>`)
  return parts.join("")
}

async function imageTile(image: Image, r: Rect, view: Rect, scale: number): Promise<OverlayOptions | null> {
  const asset = getAsset(image.asset)
  if (!asset) return null
  const w = Math.max(1, Math.round(r.w * scale))
  const h = Math.max(1, Math.round(r.h * scale))
  const left = Math.round((r.x - view.x) * scale)
  const top = Math.round((r.y - view.y) * scale)
  const W = Math.round(view.w * scale)
  const H = Math.round(view.h * scale)
  const cx = Math.max(0, -left)
  const cy = Math.max(0, -top)
  const cw = Math.min(w, W - left) - cx
  const ch = Math.min(h, H - top) - cy
  if (cw <= 0 || ch <= 0) return null
  const src = pickTier(asset, w)
  let pipeline = sharp(src.path).resize(w, h, { fit: "fill", kernel: scale * (image.scale || 1) > 1.5 ? "nearest" : "lanczos3" })
  if (cx || cy || cw !== w || ch !== h) pipeline = pipeline.extract({ left: cx, top: cy, width: cw, height: ch })
  return { input: await pipeline.png().toBuffer(), left: left + cx, top: top + cy }
}

function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/** An image (or a 0–1 region of it) at up to MAX_SIDE pixels, optionally with its comments drawn on. */
async function renderImageNow(
  file: string,
  image: Image,
  opts: { region?: Rect; comments?: Comment[] },
): Promise<Rendered> {
  const asset = getAsset(image.asset)
  if (!asset) throw new UserError("The image file is missing.")
  const region = opts.region ?? { x: 0, y: 0, w: 1, h: 1 }
  const px = {
    left: Math.max(0, Math.round(region.x * asset.width)),
    top: Math.max(0, Math.round(region.y * asset.height)),
    width: 0,
    height: 0,
  }
  px.width = Math.max(1, Math.min(asset.width - px.left, Math.round(region.w * asset.width)))
  px.height = Math.max(1, Math.min(asset.height - px.top, Math.round(region.h * asset.height)))
  const scale = Math.min(1, MAX_SIDE / Math.max(px.width, px.height))
  const W = Math.max(1, Math.round(px.width * scale))
  const H = Math.max(1, Math.round(px.height * scale))

  let pipeline = sharp(pickTier(asset, Infinity).path).extract(px)
  if (scale < 1) pipeline = pipeline.resize(W, H)
  const legend: string[] = []
  const parts: string[] = []
  for (const c of opts.comments ?? []) {
    if (c.anchor.image !== image.id) continue
    const r = {
      x: c.anchor.x * asset.width,
      y: c.anchor.y * asset.height,
      w: (c.anchor.w ?? 0) * asset.width,
      h: (c.anchor.h ?? 0) * asset.height,
    }
    const n = legend.length + 1
    legend.push(`${n}. [${c.id}] (${c.status}) ${c.author.name}: ${c.body}`)
    parts.push(marker(n, r, (x) => (x - px.left) * scale, (y) => (y - px.top) * scale, scale, c.status))
  }
  if (parts.length) {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Inter, Helvetica, Arial, sans-serif">${parts.join("")}</svg>`)
    pipeline = sharp(await pipeline.png().toBuffer()).composite([{ input: svg, top: 0, left: 0 }])
  }
  return { png: await pipeline.png().toBuffer(), legend, width: W, height: H }
}

/** A crop around one comment with context, for reviewing what the comment points at. */
export async function renderComment(file: string, comment: Comment, image: Image): Promise<Rendered> {
  const a = comment.anchor
  const aw = a.w ?? 0
  const ah = a.h ?? 0
  const aspect = image.width / image.height
  // Context window: the area plus margin, or a window around a point. At least 40% of the image.
  const minW = 0.4
  const minH = Math.min(1, 0.4 * aspect)
  let w = Math.min(1, Math.max(minW, aw * 1.6))
  let h = Math.min(1, Math.max(minH, ah * 1.6))
  let x = Math.max(0, Math.min(1 - w, a.x + aw / 2 - w / 2))
  let y = Math.max(0, Math.min(1 - h, a.y + ah / 2 - h / 2))
  if (w > 0.85 && h > 0.85) {
    x = 0
    y = 0
    w = 1
    h = 1
  }
  return renderImage(file, image, { region: { x, y, w, h }, comments: [comment] })
}

/** Renders take one image-work slot each, so several agents calling view at once queue up. */
export const renderView = (...args: Parameters<typeof renderViewNow>) => imageWork(() => renderViewNow(...args))
export const renderImage = (...args: Parameters<typeof renderImageNow>) => imageWork(() => renderImageNow(...args))
