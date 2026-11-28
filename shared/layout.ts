import type { Image, Section } from "./types"

export type Rect = { x: number; y: number; w: number; h: number }

export const SECTION_PAD = 48
export const SECTION_PAD_TOP = 88
export const LABEL_SPACE = 28
export const EMPTY_SECTION = { w: 480, h: 240 }

export const SECTION_DEFAULTS = { columns: 4, gap: 48 }
export const PLACE_GAP = 160

export type Layout = {
  sections: Map<string, Rect>
  images: Map<string, Rect>
  /** Image ids in draw order: by section, then loose images. */
  order: string[]
  bounds: Rect | null
}

/**
 * Size in canvas units, which are CSS pixels: a 2x screenshot is half its pixel size. A display width
 * overrides that, keeping the aspect ratio.
 */
export function imageSize(image: Pick<Image, "width" | "height" | "scale"> & { displayWidth?: number | null }) {
  if (image.displayWidth) return { w: image.displayWidth, h: (image.height * image.displayWidth) / image.width }
  const scale = image.scale || 1
  return { w: image.width / scale, h: image.height / scale }
}

type Local = { w: number; h: number; images: [string, Rect][] }

/** Grid with `columns` columns, each as wide as its widest image. Rows are as tall as their tallest image. */
function measure(section: Section, images: Image[]): Local {
  const columns = Math.max(1, Math.floor(section.columns))
  const { gap } = section
  if (images.length === 0) return { ...EMPTY_SECTION, images: [] }
  const used = Math.min(columns, images.length)
  const sizes = images.map((image) => imageSize(image))
  const widths = new Array<number>(used).fill(0)
  sizes.forEach((size, i) => (widths[i % columns] = Math.max(widths[i % columns]!, size.w)))
  const offsets: number[] = []
  let x = SECTION_PAD
  for (const w of widths) {
    offsets.push(x)
    x += w + gap
  }
  const rects: [string, Rect][] = []
  let y = SECTION_PAD_TOP
  for (let start = 0; start < images.length; start += columns) {
    let rowHeight = 0
    for (let i = start; i < Math.min(start + columns, images.length); i++) {
      const size = sizes[i]!
      rects.push([images[i]!.id, { x: offsets[i - start]!, y: y + LABEL_SPACE, w: size.w, h: size.h }])
      rowHeight = Math.max(rowHeight, LABEL_SPACE + size.h)
    }
    y += rowHeight + gap
  }
  return { w: x - gap + SECTION_PAD, h: y - gap + SECTION_PAD, images: rects }
}

export function layout(sectionList: Iterable<Section>, imageList: Iterable<Image>): Layout {
  const sections = new Map<string, Section>()
  for (const s of sectionList) sections.set(s.id, s)

  const bySection = new Map<string, Image[]>()
  const loose: Image[] = []
  for (const image of imageList) {
    if (image.section && sections.has(image.section)) {
      const list = bySection.get(image.section) ?? []
      list.push(image)
      bySection.set(image.section, list)
    } else loose.push(image)
  }

  const local = new Map<string, Local>()
  for (const s of sections.values()) {
    local.set(s.id, measure(s, (bySection.get(s.id) ?? []).sort((a, b) => a.order - b.order)))
  }

  const positions = new Map<string, { x: number; y: number }>()
  const visiting = new Set<string>()
  const resolve = (id: string): { x: number; y: number } => {
    const done = positions.get(id)
    if (done) return done
    const s = sections.get(id)!
    const size = local.get(id)!
    let pos = { x: s.x, y: s.y }
    const place = s.place
    if (place && sections.has(place.to) && !visiting.has(place.to) && place.to !== id) {
      visiting.add(id)
      const anchor = resolve(place.to)
      const other = local.get(place.to)!
      if (place.side === "right") pos = { x: anchor.x + other.w + place.gap, y: anchor.y }
      if (place.side === "left") pos = { x: anchor.x - place.gap - size.w, y: anchor.y }
      if (place.side === "below") pos = { x: anchor.x, y: anchor.y + other.h + place.gap }
      if (place.side === "above") pos = { x: anchor.x, y: anchor.y - place.gap - size.h }
      visiting.delete(id)
    }
    positions.set(id, pos)
    return pos
  }

  const out: Layout = { sections: new Map(), images: new Map(), order: [], bounds: null }
  for (const s of sections.values()) {
    const pos = resolve(s.id)
    const size = local.get(s.id)!
    out.sections.set(s.id, { x: pos.x, y: pos.y, w: size.w, h: size.h })
    for (const [id, r] of size.images) {
      out.images.set(id, { x: pos.x + r.x, y: pos.y + r.y, w: r.w, h: r.h })
      out.order.push(id)
    }
  }

  let bounds: Rect | null = null
  for (const rect of out.sections.values()) bounds = union(bounds, rect)
  for (const image of loose.sort((a, b) => a.createdAt - b.createdAt)) {
    const size = imageSize(image)
    out.images.set(image.id, { x: image.x, y: image.y + LABEL_SPACE, w: size.w, h: size.h })
    out.order.push(image.id)
    bounds = union(bounds, { x: image.x, y: image.y, w: size.w, h: size.h + LABEL_SPACE })
  }
  out.bounds = bounds
  return out
}

export function union(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b }
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

/** World rect a comment anchor points at. */
export function anchorRect(
  anchor: { image: string | null; x: number; y: number; w?: number; h?: number },
  images: Map<string, Rect>,
): Rect | null {
  if (!anchor.image) return { x: anchor.x, y: anchor.y, w: anchor.w ?? 0, h: anchor.h ?? 0 }
  const r = images.get(anchor.image)
  if (!r) return null
  return { x: r.x + anchor.x * r.w, y: r.y + anchor.y * r.h, w: (anchor.w ?? 0) * r.w, h: (anchor.h ?? 0) * r.h }
}
