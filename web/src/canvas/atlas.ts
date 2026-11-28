/**
 * Paged square-slot atlas allocator with LRU eviction.
 * Generic over the backing page type so it can be unit-tested without WebGPU.
 */
export class Atlas<TPage> {
  readonly perRow: number
  readonly perPage: number
  readonly levels: number
  readonly pages: TPage[] = []
  readonly owner: Int32Array
  readonly used: Uint32Array
  readonly free: number[] = []
  /** Frame until which new loads at this level wait, after it ran out of room. */
  fullUntil = 0

  constructor(
    readonly pageSize: number,
    readonly slot: number,
    readonly maxPages: number,
    mip: boolean,
    readonly makePage: (levels: number) => TPage,
    readonly destroyPage: (page: TPage) => void,
  ) {
    this.perRow = pageSize / slot
    this.perPage = this.perRow * this.perRow
    this.levels = mip ? Math.log2(slot) + 1 : 1
    this.owner = new Int32Array(this.perPage * maxPages).fill(-1)
    this.used = new Uint32Array(this.perPage * maxPages)
  }

  get bytes() {
    return this.pages.length * this.pageSize * this.pageSize * 4 * (this.levels > 1 ? 4 / 3 : 1)
  }

  /**
   * Returns a free slot, allocating a new page or evicting the least recently drawn slots if needed.
   * Returns -1 when every slot was drawn in the current or previous frame.
   */
  alloc(frame: number, evicted: (asset: number) => void): number {
    if (!this.free.length) {
      if (this.pages.length < this.maxPages) {
        const base = this.pages.length * this.perPage
        this.pages.push(this.makePage(this.levels))
        for (let s = this.perPage - 1; s >= 0; s--) this.free.push(base + s)
      } else {
        const stale: number[] = []
        for (let s = 0; s < this.owner.length; s++) if (this.owner[s]! >= 0 && this.used[s]! + 1 < frame) stale.push(s)
        stale.sort((a, b) => this.used[a]! - this.used[b]!)
        const n = Math.min(stale.length, Math.max(1, this.owner.length >> 4))
        for (let k = 0; k < n; k++) {
          const s = stale[k]!
          evicted(this.owner[s]!)
          this.owner[s] = -1
          this.free.push(s)
        }
      }
    }
    return this.free.pop() ?? -1
  }

  origin(slot: number) {
    const i = slot % this.perPage
    return {
      page: Math.floor(slot / this.perPage),
      x: (i % this.perRow) * this.slot,
      y: Math.floor(i / this.perRow) * this.slot,
    }
  }

  clear() {
    for (const p of this.pages) this.destroyPage(p)
    this.pages.length = 0
    this.owner.fill(-1)
    this.used.fill(0)
    this.free.length = 0
    this.fullUntil = 0
  }
}

/** Indices of the `take` smallest values in `values[0..count)`, smallest first, via a bounded max-heap. */
export function nearest(values: Float32Array, count: number, take: number): number[] {
  if (take <= 0) return []
  const heap: number[] = []
  const v = (k: number) => values[heap[k]!]!
  const up = (k: number) => {
    while (k > 0) {
      const parent = (k - 1) >> 1
      if (v(parent) >= v(k)) break
      ;[heap[parent], heap[k]] = [heap[k]!, heap[parent]!]
      k = parent
    }
  }
  const down = (k: number) => {
    for (;;) {
      const l = 2 * k + 1
      const r = l + 1
      let m = k
      if (l < heap.length && v(l) > v(m)) m = l
      if (r < heap.length && v(r) > v(m)) m = r
      if (m === k) break
      ;[heap[m], heap[k]] = [heap[k]!, heap[m]!]
      k = m
    }
  }
  for (let i = 0; i < count; i++) {
    if (heap.length < take) {
      heap.push(i)
      up(heap.length - 1)
    } else if (values[i]! < v(0)) {
      heap[0] = i
      down(0)
    }
  }
  return heap.sort((a, b) => values[a]! - values[b]!)
}
