import { describe, expect, test } from "bun:test"
import { tierFor } from "./assets"
import { anchorRect, contains, EMPTY_SECTION, imageSize, intersects, LABEL_SPACE, layout, SECTION_PAD, SECTION_PAD_TOP, union } from "./layout"
import type { Image, Section } from "./types"

const section = (id: string, overrides: Partial<Section> = {}): Section => ({
  id,
  title: id,
  x: 0,
  y: 0,
  place: null,
  columns: 2,
  gap: 20,
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
})

const image = (id: string, overrides: Partial<Image> = {}): Image => ({
  id,
  section: null,
  order: 0,
  x: 0,
  y: 0,
  title: id,
  description: "",
  tags: [],
  source: "",
  asset: "a".repeat(32),
  width: 200,
  height: 100,
  scale: 1,
  displayWidth: null,
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
})

describe("layout", () => {
  test("sizes columns to widest image and rows to tallest image", () => {
    const s = section("s1", { columns: 2, gap: 20 })
    const imgs = [
      image("i0", { section: "s1", order: 0, width: 100, height: 80 }),
      image("i1", { section: "s1", order: 1, width: 200, height: 120 }),
      image("i2", { section: "s1", order: 2, width: 300, height: 60 }),
    ]
    const lay = layout([s], imgs)
    // Col 0 width = max(100, 300) = 300; Col 1 width = 200
    expect(lay.images.get("i0")).toEqual({ x: SECTION_PAD, y: SECTION_PAD, w: 100, h: 80 })
    expect(lay.images.get("i1")).toEqual({ x: SECTION_PAD + 300 + 20, y: SECTION_PAD, w: 200, h: 120 })
    // Row 0 height = max(80, 120) = 120, uniform padding on all sides
    expect(lay.images.get("i2")).toEqual({
      x: SECTION_PAD,
      y: SECTION_PAD + 120 + 20,
      w: 300,
      h: 60,
    })
    expect(lay.sections.get("s1")).toEqual({
      x: 0,
      y: 0,
      w: SECTION_PAD + 300 + 20 + 200 + SECTION_PAD,
      h: SECTION_PAD + 120 + 20 + 60 + SECTION_PAD,
    })
    expect(lay.order).toEqual(["i0", "i1", "i2"])
  })

  test("applies image pixel density scale", () => {
    expect(imageSize({ width: 2880, height: 1800, scale: 2 })).toEqual({ w: 1440, h: 900 })
    expect(imageSize({ width: 100, height: 50, scale: 0 })).toEqual({ w: 100, h: 50 })
  })

  test("display width overrides scale and keeps the aspect ratio", () => {
    expect(imageSize({ width: 12000, height: 9000, scale: 1, displayWidth: 2400 })).toEqual({ w: 2400, h: 1800 })
    expect(imageSize({ width: 2880, height: 1800, scale: 2, displayWidth: null })).toEqual({ w: 1440, h: 900 })
  })

  test("resolves relative section placement and breaks cycles safely", () => {
    const a = section("a", { x: 100, y: 50 })
    const b = section("b", { place: { to: "a", side: "right", gap: 40 } })
    const c = section("c", { place: { to: "b", side: "below", gap: 30 } })
    const lay = layout([a, b, c], [])
    expect(lay.sections.get("a")).toEqual({ x: 100, y: 50, ...EMPTY_SECTION })
    expect(lay.sections.get("b")).toEqual({ x: 100 + EMPTY_SECTION.w + 40, y: 50, ...EMPTY_SECTION })
    expect(lay.sections.get("c")).toEqual({ x: 100 + EMPTY_SECTION.w + 40, y: 50 + EMPTY_SECTION.h + 30, ...EMPTY_SECTION })

    // Cycle falls back to own x, y instead of infinite recursion
    const c1 = section("c1", { x: 10, y: 20, place: { to: "c2", side: "right", gap: 10 } })
    const c2 = section("c2", { x: 30, y: 40, place: { to: "c1", side: "right", gap: 10 } })
    const cyc = layout([c1, c2], [])
    expect(cyc.sections.size).toBe(2)
  })

  test("anchorRect maps fractional image anchors and world anchors", () => {
    const rects = new Map([["img", { x: 100, y: 200, w: 400, h: 200 }]])
    expect(anchorRect({ image: "img", x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, rects)).toEqual({ x: 200, y: 300, w: 200, h: 50 })
    expect(anchorRect({ image: "missing", x: 0.5, y: 0.5 }, rects)).toBeNull()
    expect(anchorRect({ image: null, x: 10, y: 20, w: 30, h: 40 }, rects)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
  })

  test("geometry helpers and tierFor", () => {
    expect(union(null, { x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 })
    expect(union({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: -5, w: 20, h: 10 })).toEqual({ x: 0, y: -5, w: 25, h: 15 })
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true)
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false)
    expect(contains({ x: 0, y: 0, w: 10, h: 10 }, 10, 10)).toBe(true)
    expect(contains({ x: 0, y: 0, w: 10, h: 10 }, 11, 5)).toBe(false)

    expect(tierFor(2000, 100)).toBe(256)
    expect(tierFor(2000, 500)).toBe(1024)
    expect(tierFor(2000, 1500)).toBe(2000)
    expect(tierFor(200, 100)).toBe(200)
  })
})
