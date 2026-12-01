import { randomBytes } from "node:crypto"
import { ID_PATTERN, randomId, uniqueId } from "../shared/ids"
import { imageSize, layout, PLACE_GAP, SECTION_DEFAULTS } from "../shared/layout"
import type {
  Anchor,
  Author,
  Comment,
  CommentStatus,
  Doc,
  FileMeta,
  Image,
  Placement,
  Section,
  ServerMessage,
} from "../shared/types"
import { db } from "./db"

type Listener = (message: ServerMessage) => void
const fileListeners = new Map<string, Set<Listener>>()
const globalListeners = new Set<Listener>()

export function subscribe(file: string, listener: Listener) {
  const set = fileListeners.get(file) ?? new Set()
  set.add(listener)
  fileListeners.set(file, set)
  return () => {
    set.delete(listener)
    if (!set.size && fileListeners.get(file) === set) fileListeners.delete(file)
  }
}

export function subscribeGlobal(listener: Listener) {
  globalListeners.add(listener)
  return () => globalListeners.delete(listener)
}

function emit(file: string, message: ServerMessage) {
  for (const listener of fileListeners.get(file) ?? []) listener(message)
}

function emitFiles() {
  const message: ServerMessage = { t: "files", files: listFiles() }
  for (const listener of globalListeners) listener(message)
}

export class UserError extends Error {}

// ---------- rows ----------

type Row = Record<string, any>

const toFile = (r: Row): FileMeta => ({ id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at })

const toSection = (r: Row): Section => ({
  id: r.id,
  title: r.title,
  x: r.x,
  y: r.y,
  place: r.place ? JSON.parse(r.place) : null,
  columns: r.columns,
  gap: r.gap,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const toImage = (r: Row): Image => ({
  id: r.id,
  section: r.section,
  order: r.ord,
  x: r.x,
  y: r.y,
  title: r.title,
  description: r.description,
  tags: JSON.parse(r.tags),
  source: r.source,
  asset: r.asset,
  width: r.width,
  height: r.height,
  scale: r.scale,
  displayWidth: r.display_width ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const toComment = (r: Row): Comment => ({
  id: r.id,
  anchor: JSON.parse(r.anchor),
  body: r.body,
  author: { id: r.author_id, name: r.author_name },
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

// ---------- files ----------

/** Files people and agents work with. Archived files are left out unless asked for. */
export function listFiles(opts: { archived?: boolean } = {}): FileMeta[] {
  const where = opts.archived ? "archived_at is not null" : "archived_at is null"
  return (db.query(`select * from files where ${where} order by updated_at desc`).all() as Row[]).map(toFile)
}

export function isArchived(id: string) {
  const row = db.query("select archived_at from files where id = ?").get(id) as Row | null
  return !!row?.archived_at
}

/** Hides a file from lists, search and the switcher. Its data stays; unarchiveFile brings it back. */
export function archiveFile(id: string, archived = true) {
  requireFile(id)
  db.query("update files set archived_at = ? where id = ?").run(archived ? Date.now() : null, id)
  emitFiles()
}

export function getFile(id: string): FileMeta | null {
  const row = db.query("select * from files where id = ?").get(id) as Row | null
  return row ? toFile(row) : null
}

export function requireFile(id: string): FileMeta {
  const file = getFile(id)
  if (!file) {
    const known = listFiles().map((f) => f.id)
    if (known.length > 20) throw new UserError(`No file "${id}". Call list_files to see the files.`)
    throw new UserError(`No file "${id}". Files: ${known.length ? known.join(", ") : "none yet, call create_file"}.`)
  }
  return file
}

export function createFile(input: { id?: string; name: string }): FileMeta {
  const id = input.id ?? uniqueId(input.name, (id) => !!getFile(id), "canvas")
  checkId(id)
  if (getFile(id)) throw new UserError(`File "${id}" already exists.`)
  const now = Date.now()
  db.query("insert into files (id, name, created_at, updated_at) values (?, ?, ?, ?)").run(id, input.name, now, now)
  emitFiles()
  return getFile(id)!
}

export function renameFile(id: string, name: string): FileMeta {
  requireFile(id)
  db.query("update files set name = ?, updated_at = ? where id = ?").run(name, Date.now(), id)
  const file = getFile(id)!
  emit(id, { t: "file", file })
  emitFiles()
  return file
}

export function deleteFile(id: string) {
  requireFile(id)
  db.query("delete from files where id = ?").run(id)
  emitFiles()
}

export function getShareToken(id: string): string | null {
  requireFile(id)
  const row = db.query("select share_token from files where id = ?").get(id) as Row | null
  return (row?.share_token as string | null) ?? null
}

/** Creates (or rotates) a secret share token for one file. */
export function shareFile(id: string, opts: { rotate?: boolean } = {}): string {
  const existing = getShareToken(id)
  if (existing && !opts.rotate) return existing
  const token = randomBytes(18).toString("base64url")
  db.query("update files set share_token = ? where id = ?").run(token, id)
  return token
}

export function unshareFile(id: string) {
  requireFile(id)
  db.query("update files set share_token = null where id = ?").run(id)
}

export function getFileByShareToken(token: string): FileMeta | null {
  if (!token || token.length < 16) return null
  const row = db.query("select * from files where share_token = ?").get(token) as Row | null
  return row ? toFile(row) : null
}

export function fileHasAsset(file: string, hash: string): boolean {
  return !!db.query("select 1 from images where file = ? and asset = ? limit 1").get(file, hash)
}

function touch(file: string) {
  db.query("update files set updated_at = ? where id = ?").run(Date.now(), file)
}

export function getDoc(id: string): Doc | null {
  const file = getFile(id)
  if (!file) return null
  return {
    file,
    sections: listSections(id),
    images: listImages(id),
    comments: listComments(id),
  }
}

export function docLayout(file: string) {
  return layout(listSections(file), listImages(file))
}

// ---------- ids ----------

function checkId(id: string) {
  if (!ID_PATTERN.test(id)) {
    throw new UserError(`"${id}" is not a valid id. Use lowercase letters, digits, "-", "_" or ".", up to 80 characters.`)
  }
}

/** Sections and images have their own ids: a section and an image may share one. */
function sectionTaken(file: string, id: string) {
  return !!db.query("select 1 from sections where file = ? and id = ?").get(file, id)
}

function imageTaken(file: string, id: string) {
  return !!db.query("select 1 from images where file = ? and id = ?").get(file, id)
}

function takenMessage(kind: "section" | "image", id: string, free: string) {
  return `There is already ${kind === "section" ? "a section" : "an image"} "${id}" in this file. Pick another id, e.g. "${free}".`
}

// ---------- sections ----------

export function listSections(file: string): Section[] {
  return (db.query("select * from sections where file = ? order by created_at").all(file) as Row[]).map(toSection)
}

export function getSection(file: string, id: string): Section | null {
  const row = db.query("select * from sections where file = ? and id = ?").get(file, id) as Row | null
  return row ? toSection(row) : null
}

export function requireSection(file: string, id: string): Section {
  const section = getSection(file, id)
  if (!section) {
    const ids = listSections(file).map((s) => s.id)
    const known = ids.length ? `Sections: ${ids.join(", ")}.` : "It has no sections yet."
    throw new UserError(`No section "${id}" in file "${file}". ${known} Create one with upsert_section first.`)
  }
  return section
}

/** Ids that look like `id`, for "did you mean" hints. */
function similar(id: string, ids: string[], max = 5) {
  const words = id.split(/[-_.]/).filter(Boolean)
  return ids
    .map((other) => ({ other, score: words.filter((w) => other.includes(w)).length + (other.includes(id) || id.includes(other) ? 2 : 0) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((c) => c.other)
}

export type SectionInput = {
  id?: string
  title?: string
  x?: number
  y?: number
  place?: { to: string; side: Placement["side"]; gap?: number } | null
  columns?: number
  gap?: number
}

export function upsertSection(file: string, input: SectionInput): Section {
  requireFile(file)
  const existing = input.id ? getSection(file, input.id) : null
  const now = Date.now()

  let place: Placement | null | undefined
  if (input.place === null) place = null
  else if (input.place) {
    requireSection(file, input.place.to)
    if (input.place.to === input.id) throw new UserError("A section cannot be placed relative to itself.")
    place = { to: input.place.to, side: input.place.side, gap: input.place.gap ?? PLACE_GAP }
  }

  if (existing) {
    const moving = input.place !== undefined || input.x !== undefined || input.y !== undefined
    if (moving) closeGap(file, existing, place)
    if (input.place && wouldCycle(file, existing.id, input.place.to)) {
      throw new UserError(`Placing "${existing.id}" next to "${input.place.to}" would make a loop.`)
    }
    const next: Section = {
      ...existing,
      title: input.title ?? existing.title,
      columns: input.columns ?? existing.columns,
      gap: input.gap ?? existing.gap,
      updatedAt: now,
    }
    if (input.x !== undefined || input.y !== undefined) {
      const current = docLayout(file).sections.get(existing.id)
      next.x = input.x ?? current?.x ?? existing.x
      next.y = input.y ?? current?.y ?? existing.y
      next.place = place ?? null
    } else if (place !== undefined) next.place = place
    writeSection(file, next)
    touch(file)
    emit(file, { t: "section", section: next })
    return next
  }

  if (!input.title) throw new UserError("A new section needs a title.")
  const id = input.id ?? uniqueId(input.title, (id) => sectionTaken(file, id), "section")
  checkId(id)
  if (sectionTaken(file, id)) throw new UserError(takenMessage("section", id, uniqueId(id, (c) => sectionTaken(file, c))))

  if (place === undefined && input.x === undefined && input.y === undefined) {
    const last = listSections(file).at(-1)
    place = last ? { to: last.id, side: "below", gap: PLACE_GAP } : null
  }
  const section: Section = {
    id,
    title: input.title,
    x: input.x ?? 0,
    y: input.y ?? 0,
    place: place ?? null,
    columns: input.columns ?? SECTION_DEFAULTS.columns,
    gap: input.gap ?? SECTION_DEFAULTS.gap,
    createdAt: now,
    updatedAt: now,
  }
  writeSection(file, section)
  touch(file)
  emit(file, { t: "section", section })
  return section
}

/**
 * A section moving out of a stack hands its old slot to the section stacked under (or over) it,
 * so "put X first" is one call and the rest of the stack closes up. Sections beside it (left or
 * right, like a dark-mode twin) keep following it. A section pinned at x/y keeps everything attached.
 */
function closeGap(file: string, moved: Section, next: Placement | null | undefined) {
  const old = moved.place
  if (!old || (next && next.to === old.to && next.side === old.side)) return
  const attached = listSections(file).filter((s) => s.place?.to === moved.id)
  const heir = attached.find((s) => s.place!.side === "below") ?? attached.find((s) => s.place!.side === "above")
  if (!heir) return
  const updated = { ...heir, place: { ...old }, updatedAt: Date.now() }
  writeSection(file, updated)
  emit(file, { t: "section", section: updated })
}

function wouldCycle(file: string, id: string, to: string) {
  const sections = new Map(listSections(file).map((s) => [s.id, s]))
  let cursor: string | undefined = to
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor)) {
    if (cursor === id) return true
    seen.add(cursor)
    cursor = sections.get(cursor)?.place?.to
  }
  return false
}

function writeSection(file: string, s: Section) {
  db.query(
    `insert into sections (file, id, title, x, y, place, columns, gap, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict(file, id) do update set title = excluded.title, x = excluded.x, y = excluded.y, place = excluded.place,
       columns = excluded.columns, gap = excluded.gap, updated_at = excluded.updated_at`,
  ).run(file, s.id, s.title, s.x, s.y, s.place ? JSON.stringify(s.place) : null, s.columns, s.gap, s.createdAt, s.updatedAt)
}

export function removeSection(file: string, id: string, keepImages: boolean) {
  requireSection(file, id)
  const current = docLayout(file)
  const rect = current.sections.get(id)!
  // Sections placed next to this one keep their current position.
  for (const s of listSections(file)) {
    if (s.place?.to !== id) continue
    const r = current.sections.get(s.id)!
    const next = { ...s, x: r.x, y: r.y, place: null, updatedAt: Date.now() }
    writeSection(file, next)
    emit(file, { t: "section", section: next })
  }
  const images = listImages(file).filter((i) => i.section === id)
  if (keepImages) {
    for (const image of images) {
      const r = current.images.get(image.id)!
      updateImageRow(file, { ...image, section: null, x: r.x, y: r.y - 28, updatedAt: Date.now() })
    }
  } else {
    db.query("delete from images where file = ? and section = ?").run(file, id)
    for (const image of images) emit(file, { t: "image.remove", id: image.id })
  }
  db.query("delete from sections where file = ? and id = ?").run(file, id)
  touch(file)
  emit(file, { t: "section.remove", id })
  return { rect, images: images.length }
}

// ---------- images ----------

export function listImages(file: string): Image[] {
  return (db.query("select * from images where file = ? order by section, ord").all(file) as Row[]).map(toImage)
}

export function getImage(file: string, id: string): Image | null {
  const row = db.query("select * from images where file = ? and id = ?").get(file, id) as Row | null
  return row ? toImage(row) : null
}

export function requireImage(file: string, id: string): Image {
  const image = getImage(file, id)
  if (!image) {
    const close = similar(id, listImages(file).map((i) => i.id))
    const hint = close.length ? ` Did you mean ${close.join(", ")}?` : " Call overview to see the ids."
    throw new UserError(`No image "${id}" in file "${file}".${hint}`)
  }
  return image
}

export type Position = { index?: number; after?: string; before?: string }

/** Inserts ids into a section's order at a position and renumbers the section. */
function placeInSection(file: string, section: string, ids: string[], position: Position) {
  const moving = new Set(ids)
  const current = sectionImageIds(file, section).filter((id) => !moving.has(id))
  let index = current.length
  if (position.after) {
    const at = current.indexOf(position.after)
    if (at < 0) throw new UserError(`"${position.after}" is not in section "${section}".`)
    index = at + 1
  } else if (position.before) {
    const at = current.indexOf(position.before)
    if (at < 0) throw new UserError(`"${position.before}" is not in section "${section}".`)
    index = at
  } else if (position.index !== undefined) index = Math.max(0, Math.min(current.length, position.index))
  const order = [...current.slice(0, index), ...ids, ...current.slice(index)]
  return order
}

function sectionImageIds(file: string, section: string): string[] {
  return (db.query("select id from images where file = ? and section = ? order by ord").all(file, section) as Row[]).map((r) => r.id)
}

function applyOrder(file: string, section: string, order: string[], quiet?: Set<string>) {
  const rows = db.query("select id, ord from images where file = ? and section = ?").all(file, section) as Row[]
  const current = new Map(rows.map((r) => [r.id as string, r.ord as number]))
  order.forEach((id, i) => {
    if (current.get(id) === i) return
    const image = getImage(file, id)
    if (!image) return
    updateImageRow(file, { ...image, section, order: i, updatedAt: Date.now() }, !quiet?.has(id))
  })
}

function updateImageRow(file: string, image: Image, broadcast = true) {
  db.query(
    `update images set id = ?, section = ?, ord = ?, x = ?, y = ?, title = ?, description = ?, tags = ?, source = ?,
     asset = ?, width = ?, height = ?, scale = ?, display_width = ?, updated_at = ? where file = ? and id = ?`,
  ).run(
    image.id,
    image.section,
    image.order,
    image.x,
    image.y,
    image.title,
    image.description,
    JSON.stringify(image.tags),
    image.source,
    image.asset,
    image.width,
    image.height,
    image.scale,
    image.displayWidth,
    image.updatedAt,
    file,
    image.id,
  )
  if (broadcast) emit(file, { t: "image", image })
}

export type ImageInput = {
  id?: string
  title: string
  description?: string
  tags?: string[]
  source?: string
  scale?: number
  displayWidth?: number
  x?: number
  y?: number
  asset: { hash: string; width: number; height: number; scale: number }
}

export function addImages(file: string, inputs: ImageInput[], target: { section?: string } & Position): Image[] {
  requireFile(file)
  if (target.section) requireSection(file, target.section)
  const now = Date.now()
  const created: Image[] = []
  const ids = new Set<string>()
  for (const input of inputs) {
    const id = input.id ?? uniqueId(input.title, (id) => imageTaken(file, id) || ids.has(id), "image")
    checkId(id)
    if (ids.has(id)) throw new UserError(`Id "${id}" is given to two images in this call.`)
    if (imageTaken(file, id)) throw new UserError(takenMessage("image", id, uniqueId(id, (c) => imageTaken(file, c) || ids.has(c))))
    if (!target.section && (input.x === undefined || input.y === undefined)) {
      throw new UserError(`"${id}" has no section, so it needs x and y.`)
    }
    ids.add(id)
  }
  const tx = db.transaction(() => {
    inputs.forEach((input, i) => {
      const id = [...ids][i]!
      const image: Image = {
        id,
        section: target.section ?? null,
        order: 0,
        x: input.x ?? 0,
        y: input.y ?? 0,
        title: input.title,
        description: input.description ?? "",
        tags: input.tags ?? [],
        source: input.source ?? "",
        asset: input.asset.hash,
        width: input.asset.width,
        height: input.asset.height,
        scale: input.scale ?? input.asset.scale,
        displayWidth: input.displayWidth ?? null,
        createdAt: now + i,
        updatedAt: now,
      }
      db.query(
        `insert into images (file, id, section, ord, x, y, title, description, tags, source, asset, width, height, scale, display_width, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        file,
        image.id,
        image.section,
        image.order,
        image.x,
        image.y,
        image.title,
        image.description,
        JSON.stringify(image.tags),
        image.source,
        image.asset,
        image.width,
        image.height,
        image.scale,
        image.displayWidth,
        image.createdAt,
        image.updatedAt,
      )
      created.push(image)
    })
    if (target.section) applyOrder(file, target.section, placeInSection(file, target.section, [...ids], target), ids)
  })
  tx()
  touch(file)
  const result = [...ids].map((id) => getImage(file, id)!)
  for (const image of result) emit(file, { t: "image", image })
  return result
}

export type ImagePatch = {
  id: string
  newId?: string
  title?: string
  description?: string
  tags?: string[]
  source?: string
  scale?: number
  /** null goes back to the size from scale. */
  displayWidth?: number | null
  /** Replaces the image file in place while keeping its position and comments. */
  asset?: { hash: string; width: number; height: number; scale: number }
}

export function updateImages(file: string, patches: ImagePatch[]): Image[] {
  requireFile(file)
  return patches.map((patch) => {
    const image = requireImage(file, patch.id)
    if (patch.newId && patch.newId !== image.id) {
      checkId(patch.newId)
      if (imageTaken(file, patch.newId)) throw new UserError(takenMessage("image", patch.newId, uniqueId(patch.newId, (c) => imageTaken(file, c))))
      db.query("update images set id = ? where file = ? and id = ?").run(patch.newId, file, image.id)
      retargetComments(file, image.id, patch.newId)
      emit(file, { t: "image.remove", id: image.id })
    }
    const next: Image = {
      ...image,
      id: patch.newId ?? image.id,
      title: patch.title ?? image.title,
      description: patch.description ?? image.description,
      tags: patch.tags ?? image.tags,
      source: patch.source ?? image.source,
      asset: patch.asset?.hash ?? image.asset,
      width: patch.asset?.width ?? image.width,
      height: patch.asset?.height ?? image.height,
      scale: patch.scale ?? (patch.asset ? patch.asset.scale : image.scale),
      displayWidth: patch.displayWidth !== undefined ? patch.displayWidth : image.displayWidth,
      updatedAt: Date.now(),
    }
    updateImageRow(file, next)
    touch(file)
    return next
  })
}

function retargetComments(file: string, from: string, to: string) {
  for (const comment of listComments(file)) {
    if (comment.anchor.image !== from) continue
    const next = { ...comment, anchor: { ...comment.anchor, image: to } }
    db.query("update comments set anchor = ? where file = ? and id = ?").run(JSON.stringify(next.anchor), file, comment.id)
    emit(file, { t: "comment", comment: next })
  }
}

export function moveImages(
  file: string,
  ids: string[],
  target: ({ section: string } & Position) | { section: null; x: number; y: number },
) {
  requireFile(file)
  const images = ids.map((id) => requireImage(file, id))
  const tx = db.transaction(() => {
    if (target.section !== null) {
      requireSection(file, target.section)
      const previous = new Set(images.map((i) => i.section).filter((s): s is string => !!s && s !== target.section))
      applyOrder(file, target.section, placeInSection(file, target.section, ids, target))
      for (const section of previous) {
        applyOrder(file, section, sectionImageIds(file, section))
      }
    } else {
      let x = target.x
      for (const image of images) {
        updateImageRow(file, { ...image, section: null, x, y: target.y, updatedAt: Date.now() })
        x += imageSize(image).w + 48
      }
    }
  })
  tx()
  touch(file)
}

export function removeImages(file: string, ids: string[]) {
  requireFile(file)
  for (const id of ids) requireImage(file, id)
  for (const id of ids) {
    db.query("delete from images where file = ? and id = ?").run(file, id)
    emit(file, { t: "image.remove", id })
  }
  touch(file)
}

export function searchImages(query: { text?: string; tags?: string[]; file?: string; limit?: number }) {
  const rows = (
    query.file
      ? db.query("select * from images where file = ? order by updated_at desc").all(query.file)
      : db.query("select i.* from images i join files f on f.id = i.file where f.archived_at is null order by i.updated_at desc").all()
  ) as Row[]
  const words = (query.text ?? "").toLowerCase().split(/\s+/).filter(Boolean)
  const results: { file: string; image: Image; score: number }[] = []
  for (const row of rows) {
    const image = toImage(row)
    if (query.tags?.length && !query.tags.every((t) => image.tags.includes(t))) continue
    const hay = [image.id, image.title, image.description, image.source, image.section ?? "", ...image.tags].join(" ").toLowerCase()
    let score = 0
    for (const word of words) if (hay.includes(word)) score += image.title.toLowerCase().includes(word) ? 2 : 1
    if (words.length && score === 0) continue
    results.push({ file: row.file, image, score })
  }
  results.sort((a, b) => b.score - a.score || b.image.updatedAt - a.image.updatedAt)
  return results.slice(0, query.limit ?? 30)
}

// ---------- comments ----------

export function listComments(file: string): Comment[] {
  return (db.query("select * from comments where file = ? order by created_at").all(file) as Row[]).map(toComment)
}

export function getComment(file: string, id: string): Comment | null {
  const row = db.query("select * from comments where file = ? and id = ?").get(file, id) as Row | null
  return row ? toComment(row) : null
}

export function createComment(file: string, input: { id?: string; anchor: Anchor; body: string; author: Author }) {
  requireFile(file)
  const body = input.body.trim()
  if (!body) throw new UserError("Comment is empty.")
  const now = Date.now()
  const comment: Comment = {
    id: input.id && /^[a-z0-9]{6,24}$/.test(input.id) ? input.id : randomId("c"),
    anchor: sanitizeAnchor(input.anchor),
    body,
    author: input.author,
    status: "open",
    createdAt: now,
    updatedAt: now,
  }
  db.query(
    `insert into comments (file, id, anchor, body, author_id, author_name, status, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(file, comment.id, JSON.stringify(comment.anchor), comment.body, comment.author.id, comment.author.name, comment.status, now, now)
  touch(file)
  emit(file, { t: "comment", comment })
  return comment
}

function sanitizeAnchor(anchor: Anchor): Anchor {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const out: Anchor = { image: typeof anchor.image === "string" ? anchor.image : null, x: n(anchor.x), y: n(anchor.y) }
  if (anchor.w !== undefined && anchor.h !== undefined && n(anchor.w) > 0 && n(anchor.h) > 0) {
    out.w = n(anchor.w)
    out.h = n(anchor.h)
  }
  return out
}

/** Editing the text sends the comment back to "open" so agents see the change. */
export function editComment(file: string, id: string, body: string) {
  const comment = getComment(file, id)
  if (!comment) throw new UserError(`No comment "${id}".`)
  const text = body.trim()
  if (!text) return deleteComment(file, id)
  if (text === comment.body) return comment
  const next: Comment = { ...comment, body: text, status: "open", updatedAt: Date.now() }
  db.query("update comments set body = ?, status = 'open', updated_at = ? where file = ? and id = ?").run(text, next.updatedAt, file, id)
  touch(file)
  emit(file, { t: "comment", comment: next })
  return next
}

export function deleteComment(file: string, id: string) {
  db.query("delete from comments where file = ? and id = ?").run(file, id)
  emit(file, { t: "comment.remove", id })
  return null
}

export function setCommentStatus(file: string, ids: string[], status: CommentStatus) {
  requireFile(file)
  return ids.map((id) => {
    const comment = getComment(file, id)
    if (!comment) throw new UserError(`No comment "${id}" in file "${file}".`)
    const next = { ...comment, status }
    db.query("update comments set status = ? where file = ? and id = ?").run(status, file, id)
    emit(file, { t: "comment", comment: next })
    return next
  })
}
