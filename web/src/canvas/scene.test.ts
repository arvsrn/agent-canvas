import { describe, expect, test } from "bun:test"
import { contains, intersects, layout } from "../../../shared/layout"
import type { Image, Section } from "../../../shared/types"
import { Scene } from "./scene"

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

describe("Scene spatial index", () => {
  test("query() and hit() match brute-force scan across random overlapping rects", () => {
    const rand = seeded(42)
    const images = new Map<string, Image>()
    const sections = new Map<string, Section>()
    for (let i = 0; i < 400; i++) {
      const id = `img-${i}`
      images.set(id, {
        id,
        section: null,
        order: i,
        x: Math.floor((rand() - 0.5) * 4000),
        y: Math.floor((rand() - 0.5) * 4000),
        title: id,
        description: "",
        tags: [],
        source: "",
        asset: String(i).padStart(32, "0"),
        width: 40 + Math.floor(rand() * 400),
        height: 40 + Math.floor(rand() * 400),
        scale: 1,
        displayWidth: null,
        createdAt: i,
        updatedAt: i,
      })
    }

    const lay = layout(sections.values(), images.values())
    const scene = new Scene(lay, images, sections)
    const out = new Int32Array(scene.count)

    // Fuzz 80 viewport queries against brute force
    for (let q = 0; q < 80; q++) {
      const x0 = (rand() - 0.5) * 5000
      const y0 = (rand() - 0.5) * 5000
      const w = 50 + rand() * 3000
      const h = 50 + rand() * 3000
      const n = scene.query(x0, y0, x0 + w, y0 + h, out)
      const got = Array.from(out.subarray(0, n)).sort((a, b) => a - b)

      const expected: number[] = []
      const box = { x: x0, y: y0, w, h }
      for (let i = 0; i < scene.count; i++) {
        const o = i * 4
        const r = { x: scene.rects[o]!, y: scene.rects[o + 1]!, w: scene.rects[o + 2]!, h: scene.rects[o + 3]! }
        if (intersects(r, box)) expected.push(i)
      }
      expect(got).toEqual(expected)
    }

    // Fuzz 200 hit tests against reverse linear scan (topmost image wins)
    for (let h = 0; h < 200; h++) {
      const x = (rand() - 0.5) * 4500
      const y = (rand() - 0.5) * 4500
      let expected = -1
      for (let i = scene.count - 1; i >= 0; i--) {
        const o = i * 4
        const r = { x: scene.rects[o]!, y: scene.rects[o + 1]!, w: scene.rects[o + 2]!, h: scene.rects[o + 3]! }
        if (contains(r, x, y)) {
          expected = i
          break
        }
      }
      expect(scene.hit(x, y)).toBe(expected)
    }
  })
})
