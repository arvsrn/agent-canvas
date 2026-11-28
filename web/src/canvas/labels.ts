import { LABEL_SPACE, SECTION_PAD_TOP } from "../../../shared/layout"
import type { Camera } from "./camera"
import type { Scene } from "./scene"

export type LabelPalette = {
  chip: string
  chipText: string
  title: string
  accent: string
}

export type LabelFrame = {
  camera: Camera
  dpr: number
  width: number
  height: number
  palette: LabelPalette
  scene: Scene
  visible: Int32Array
  visibleCount: number
  hover: number
}

const FONT = "Inter, system-ui, -apple-system, sans-serif"
const TITLE_REF = 11
const TITLE_FONT = (size: number) => `400 ${size}px ${FONT}`
const CHIP_FONT = `500 12px ${FONT}`
const CHIP_H = 24
const CHIP_PAD = 8

/**
 * Text widths measured once per string at a reference size and scaled, so fitting a title to its
 * image while zooming is arithmetic instead of measureText calls.
 */
class Measure {
  #ctx: OffscreenCanvasRenderingContext2D
  #cache = new Map<string, { full: number; prefix: Float32Array | null; max: number; fit: string }>()
  #ellipsis: number

  constructor(font: string) {
    this.#ctx = new OffscreenCanvas(1, 1).getContext("2d")!
    this.#ctx.font = font
    this.#ellipsis = this.#ctx.measureText("…").width
  }

  /** `text` cut with an ellipsis to fit `max` px when drawn at `k` times the reference size. */
  fit(text: string, max: number, k = 1): string {
    let e = this.#cache.get(text)
    if (!e) {
      e = { full: this.#ctx.measureText(text).width, prefix: null, max: -1, fit: text }
      if (this.#cache.size > 50000) this.#cache.clear()
      this.#cache.set(text, e)
    }
    const limit = max / k
    if (e.full <= limit) return text
    if (Math.abs(e.max - limit) < 2) return e.fit
    if (!e.prefix) {
      e.prefix = new Float32Array(text.length + 1)
      for (let i = 1; i <= text.length; i++) e.prefix[i] = this.#ctx.measureText(text.slice(0, i)).width
    }
    let lo = 0
    let hi = text.length
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (e.prefix[mid]! + this.#ellipsis <= limit) lo = mid
      else hi = mid - 1
    }
    e.max = limit
    e.fit = lo === 0 ? "" : text.slice(0, lo).trimEnd() + "…"
    return e.fit
  }

  width(text: string, k = 1) {
    let e = this.#cache.get(text)
    if (!e) {
      e = { full: this.#ctx.measureText(text).width, prefix: null, max: -1, fit: text }
      this.#cache.set(text, e)
    }
    return e.full * k
  }
}

let titles: Measure | null = null
let chips: Measure | null = null
let blank = false
// Widths measured before a web font arrives are wrong; measure again once it has.
document.fonts?.addEventListener("loadingdone", () => {
  titles = null
  chips = null
})

/** Section chips and image titles, drawn at a fixed screen size over the WebGPU layer. */
export function drawLabels(ctx: CanvasRenderingContext2D, frame: LabelFrame) {
  titles ??= new Measure(TITLE_FONT(TITLE_REF))
  chips ??= new Measure(CHIP_FONT)
  const { camera, dpr, palette, scene } = frame
  const { x: camX, y: camY, scale } = camera
  const W = frame.width
  const H = frame.height
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // Image titles: 11px, sitting just above the image and allowed to use the row gap above it.
  // They shrink when even that gets small and hide below 7px.
  const space = (LABEL_SPACE + 40) * scale
  const size = Math.min(11, space * 0.7)
  const showTitles = size >= 7
  const hoverOn = frame.hover >= 0
  let chipsOn = false
  const sr = scene.sectionRects
  for (let i = 0; i < scene.sectionCount && !chipsOn; i++) {
    const sw = sr[i * 4 + 2]! * scale
    const sh = sr[i * 4 + 3]! * scale
    const sx = sr[i * 4]! * scale + camX
    const sy = sr[i * 4 + 1]! * scale + camY
    if (sw >= 28 && sh >= 16 && sx < W + 40 && sx + sw > -40 && sy < H + 40 && sy + sh > -40) chipsOn = true
  }
  if (!showTitles && !hoverOn && !chipsOn) {
    if (!blank) ctx.clearRect(0, 0, W, H)
    blank = true
    return
  }
  blank = false
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = "middle"

  const r = scene.rects
  if (showTitles) {
    const k = size / TITLE_REF
    ctx.font = TITLE_FONT(+size.toFixed(1))
    ctx.fillStyle = palette.title
    const ty = size * 0.5 + 5
    for (let n = 0; n < frame.visibleCount; n++) {
      const i = frame.visible[n]!
      const o = i * 4
      const sw = r[o + 2]! * scale
      if (sw < 24 || i === frame.hover) continue
      const sx = r[o]! * scale + camX
      const sy = r[o + 1]! * scale + camY
      if (sx > W || sx + sw < 0 || sy - ty > H + 10 || sy < -10) continue
      const text = titles.fit(scene.titles[i]!, sw, k)
      if (text) ctx.fillText(text, sx, sy - ty)
    }
  }

  if (hoverOn) {
    const o = frame.hover * 4
    const sx = r[o]! * scale + camX
    const sy = r[o + 1]! * scale + camY
    const sw = r[o + 2]! * scale
    const sh = r[o + 3]! * scale
    if (showTitles && sw >= 24) {
      const text = titles.fit(scene.titles[frame.hover]!, sw, size / TITLE_REF)
      ctx.fillStyle = palette.accent
      if (text) ctx.fillText(text, sx, sy - size * 0.5 - 5)
    }
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 1.5
    ctx.strokeRect(Math.round(sx) - 0.75, Math.round(sy) - 0.75, Math.round(sw) + 1.5, Math.round(sh) + 1.5)
  }

  if (!chipsOn) return
  ctx.font = CHIP_FONT
  const inset = 8
  // Inside the section's top padding when it fits, otherwise just above the section.
  const inside = SECTION_PAD_TOP * scale >= CHIP_H + inset * 2
  for (let i = 0; i < scene.sectionCount; i++) {
    const sw = sr[i * 4 + 2]! * scale
    const sh = sr[i * 4 + 3]! * scale
    const sx = sr[i * 4]! * scale + camX
    const sy = sr[i * 4 + 1]! * scale + camY
    if (sw < 28 || sh < 16 || sx > W + 40 || sx + sw < -40 || sy > H + 40 || sy + sh < -40) continue
    const text = chips.fit(scene.sectionTitles[i]!, Math.max(0, sw - (inside ? inset * 2 : 0) - CHIP_PAD * 2))
    if (!text) continue
    const w = chips.width(text) + CHIP_PAD * 2
    const x = Math.round(inside ? sx + inset : sx)
    const y = Math.round(inside ? sy + inset : sy - CHIP_H - 6)
    ctx.fillStyle = palette.chip
    ctx.beginPath()
    ctx.roundRect(x, y, w, CHIP_H, 6)
    ctx.fill()
    ctx.fillStyle = palette.chipText
    ctx.fillText(text, x + CHIP_PAD, y + CHIP_H / 2 + 0.5)
  }
}
