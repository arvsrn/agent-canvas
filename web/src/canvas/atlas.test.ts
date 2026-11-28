import { describe, expect, test } from "bun:test"
import { Atlas, nearest } from "./atlas"

describe("Atlas", () => {
  test("allocates pages lazily, evicts LRU stale slots, and never evicts active slots", () => {
    let created = 0
    let destroyed = 0
    // 256px page with 128px slots => 4 slots per page, max 2 pages => 8 slots total
    const atlas = new Atlas<number>(
      256,
      128,
      2,
      true,
      () => ++created,
      () => destroyed++,
    )

    const evicted: number[] = []
    for (let i = 0; i < 8; i++) {
      const slot = atlas.alloc(1, (a) => evicted.push(a))
      expect(slot).toBeGreaterThanOrEqual(0)
      atlas.owner[slot] = i
      atlas.used[slot] = i === 3 ? 1 : 2 // slot owning asset 3 is oldest
    }
    expect(created).toBe(2)
    expect(evicted).toEqual([])

    // Frame 2: all slots were used in frame 1 or 2 -> none are stale -> returns -1
    expect(atlas.alloc(2, (a) => evicted.push(a))).toBe(-1)

    // Frame 3: only asset 3 (used=1, 1+1 < 3) is stale -> evicted
    const reused = atlas.alloc(3, (a) => evicted.push(a))
    expect(reused).toBeGreaterThanOrEqual(0)
    expect(evicted).toEqual([3])

    // Origin maps slot indices to page + pixel coords
    expect(atlas.origin(0)).toEqual({ page: 0, x: 0, y: 0 })
    expect(atlas.origin(3)).toEqual({ page: 0, x: 128, y: 128 })
    expect(atlas.origin(4)).toEqual({ page: 1, x: 0, y: 0 })

    // Clear destroys all pages and resets state
    atlas.clear()
    expect(destroyed).toBe(2)
    expect(atlas.pages.length).toBe(0)
    expect(atlas.bytes).toBe(0)
  })
})

describe("nearest", () => {
  test("returns the k smallest indices in ascending order", () => {
    const values = new Float32Array([50, 10, 30, 5, 90, 20, 1, 40])
    expect(nearest(values, values.length, 4)).toEqual([6, 3, 1, 5])
    expect(nearest(values, values.length, 0)).toEqual([])
    expect(nearest(values, 3, 10)).toEqual([1, 2, 0])
  })
})
