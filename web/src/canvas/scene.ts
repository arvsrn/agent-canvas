import type { Layout } from "../../../shared/layout"
import type { Image, Section } from "../../../shared/types"

const assetIds = new Map<string, number>()
/** Asset hashes by the small integer ids the renderer indexes its texture state with. */
export const assetHashes: string[] = []

export function assetIndex(hash: string): number {
  let id = assetIds.get(hash)
  if (id === undefined) {
    id = assetHashes.length
    assetHashes.push(hash)
    assetIds.set(hash, id)
  }
  return id
}

/**
 * Everything the canvas draws, packed into flat arrays once per document change, with a uniform grid
 * over the images so culling and hit testing cost what's on screen rather than what's in the file.
 */
export class Scene {
  readonly count: number
  readonly ids: string[]
  readonly titles: string[]
  #index: Map<string, number> | null = null
  /** x, y, w, h per image, in draw order. */
  readonly rects: Float64Array
  readonly assets: Int32Array
  /** Source pixel width, for picking a server tier. */
  readonly widths: Float64Array

  readonly sectionCount: number
  readonly sectionTitles: string[] = []
  readonly sectionRects: Float64Array

  #x0 = 0
  #y0 = 0
  #cell = 1
  #cols = 0
  #rows = 0
  #start = new Int32Array(1)
  #items = new Int32Array(0)
  #stamp: Uint32Array
  #mark = 0
  #bounds = { x0: 0, y0: 0, x1: 0, y1: 0 }

  constructor(lay: Layout, images: Map<string, Image>, sections: Map<string, Section>) {
    const max = lay.order.length
    const rects = new Float64Array(max * 4)
    const assets = new Int32Array(max)
    const widths = new Float64Array(max)
    const ids: string[] = []
    const titles: string[] = []
    let n = 0
    for (const id of lay.order) {
      const image = images.get(id)
      const r = lay.images.get(id)
      if (!image || !r) continue
      ids.push(id)
      titles.push(image.title)
      const o = n * 4
      rects[o] = r.x
      rects[o + 1] = r.y
      rects[o + 2] = r.w
      rects[o + 3] = r.h
      assets[n] = assetIndex(image.asset)
      widths[n] = image.width
      n++
    }
    this.count = n
    this.ids = ids
    this.titles = titles
    this.rects = n === max ? rects : rects.slice(0, n * 4)
    this.assets = n === max ? assets : assets.slice(0, n)
    this.widths = n === max ? widths : widths.slice(0, n)
    this.#stamp = new Uint32Array(n)

    const sectionIds = [...lay.sections.keys()].filter((id) => sections.has(id))
    this.sectionCount = sectionIds.length
    this.sectionRects = new Float64Array(sectionIds.length * 4)
    sectionIds.forEach((id, i) => {
      const r = lay.sections.get(id)!
      this.sectionTitles.push(sections.get(id)!.title)
      this.sectionRects.set([r.x, r.y, r.w, r.h], i * 4)
    })

    this.#buildGrid()
  }

  #buildGrid() {
    const n = this.count
    if (!n) return
    const r = this.rects
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    let area = 0
    for (let i = 0; i < n; i++) {
      const x = r[i * 4]!
      const y = r[i * 4 + 1]!
      const w = r[i * 4 + 2]!
      const h = r[i * 4 + 3]!
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x + w)
      y1 = Math.max(y1, y + h)
      area += w * h
    }
    this.#bounds = { x0, y0, x1, y1 }
    // Cells about twice an average image across, so most images touch one to four cells.
    let cell = Math.max(16, Math.sqrt(area / n) * 2)
    while (Math.ceil((x1 - x0) / cell) * Math.ceil((y1 - y0) / cell) > 4 * n + 1024) cell *= 1.5
    const cols = Math.max(1, Math.ceil((x1 - x0) / cell))
    const rows = Math.max(1, Math.ceil((y1 - y0) / cell))
    this.#x0 = x0
    this.#y0 = y0
    this.#cell = cell
    this.#cols = cols
    this.#rows = rows

    // Counting sort of images into cells: count, prefix sum, then fill. Cell spans are kept from the
    // first pass so the second doesn't recompute them.
    const cells = cols * rows
    const start = new Int32Array(cells + 1)
    const span = new Int32Array(n * 4)
    const inv = 1 / cell
    for (let i = 0; i < n; i++) {
      const o = i * 4
      const cx0 = Math.min(cols - 1, Math.floor((r[o]! - x0) * inv))
      const cy0 = Math.min(rows - 1, Math.floor((r[o + 1]! - y0) * inv))
      const cx1 = Math.min(cols - 1, Math.floor((r[o]! + r[o + 2]! - x0) * inv))
      const cy1 = Math.min(rows - 1, Math.floor((r[o + 1]! + r[o + 3]! - y0) * inv))
      span[o] = cx0
      span[o + 1] = cy0
      span[o + 2] = cx1
      span[o + 3] = cy1
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) start[cy * cols + cx + 1]!++
    }
    for (let c = 0; c < cells; c++) start[c + 1]! += start[c]!
    const fill = start.slice(0, cells)
    const items = new Int32Array(start[cells]!)
    for (let i = 0; i < n; i++) {
      const o = i * 4
      for (let cy = span[o + 1]!; cy <= span[o + 3]!; cy++) {
        for (let cx = span[o]!; cx <= span[o + 2]!; cx++) items[fill[cy * cols + cx]!++] = i
      }
    }
    this.#start = start
    this.#items = items
  }

  /** Scene index of an image id, or undefined. */
  indexOf(id: string): number | undefined {
    if (!this.#index) {
      this.#index = new Map()
      for (let i = 0; i < this.count; i++) this.#index.set(this.ids[i]!, i)
    }
    return this.#index.get(id)
  }

  #col(x: number) {
    return Math.min(this.#cols - 1, Math.max(0, Math.floor((x - this.#x0) / this.#cell)))
  }

  #row(y: number) {
    return Math.min(this.#rows - 1, Math.max(0, Math.floor((y - this.#y0) / this.#cell)))
  }

  /** Writes the indices of images overlapping the world rect into `out` and returns how many. */
  query(x0: number, y0: number, x1: number, y1: number, out: Int32Array): number {
    const n = this.count
    if (!n) return 0
    const b = this.#bounds
    if (x1 <= b.x0 || y1 <= b.y0 || x0 >= b.x1 || y0 >= b.y1) return 0
    const r = this.rects
    if (x0 <= b.x0 && y0 <= b.y0 && x1 >= b.x1 && y1 >= b.y1) {
      for (let i = 0; i < n; i++) out[i] = i
      return n
    }
    if (++this.#mark === 0xffffffff) {
      this.#stamp.fill(0)
      this.#mark = 1
    }
    const mark = this.#mark
    const stamp = this.#stamp
    const items = this.#items
    const start = this.#start
    const cols = this.#cols
    const cx0 = this.#col(x0)
    const cx1 = this.#col(x1)
    const cy1 = this.#row(y1)
    let count = 0
    for (let cy = this.#row(y0); cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * cols + cx
        for (let k = start[c]!, end = start[c + 1]!; k < end; k++) {
          const i = items[k]!
          if (stamp[i] === mark) continue
          stamp[i] = mark
          const o = i * 4
          const x = r[o]!
          const y = r[o + 1]!
          if (x < x1 && x + r[o + 2]! > x0 && y < y1 && y + r[o + 3]! > y0) out[count++] = i
        }
      }
    }
    return count
  }

  /** Topmost image under a world point, or -1. */
  hit(x: number, y: number): number {
    const b = this.#bounds
    if (!this.count || x < b.x0 || y < b.y0 || x > b.x1 || y > b.y1) return -1
    const c = this.#row(y) * this.#cols + this.#col(x)
    const r = this.rects
    let best = -1
    for (let k = this.#start[c]!, end = this.#start[c + 1]!; k < end; k++) {
      const i = this.#items[k]!
      const o = i * 4
      if (i > best && x >= r[o]! && x <= r[o]! + r[o + 2]! && y >= r[o + 1]! && y <= r[o + 1]! + r[o + 3]!) best = i
    }
    return best
  }
}
