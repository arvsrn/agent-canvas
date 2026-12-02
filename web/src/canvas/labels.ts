import type { Camera } from "./camera"
import type { Scene } from "./scene"

export type LabelPalette = {
  chip: string
  chipStroke?: string
  chipText: string
  title: string
  titleActive: string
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
// Matches Runic's overlay labels: fixed 11px screen size regardless of zoom, 8px gap above the box.
const TITLE_FONT = `400 11px ${FONT}`
const LABEL_GAP = 8
const LABEL_ELLIPSIS_RESERVE = 10
const CHIP_FONT = `500 12px ${FONT}`
const CHIP_H = 24
const CHIP_PAD = 8

/**
 * Text widths measured once per string at its fixed screen font, so fitting a title to its
 * box while zooming is binary search over cached prefix widths instead of measureText calls.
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

  /** `text` cut with an ellipsis to fit `max` screen px. */
  fit(text: string, max: number): string {
    if (max <= 0) return ""
    let e = this.#cache.get(text)
    if (!e) {
      e = { full: this.#ctx.measureText(text).width, prefix: null, max: -1, fit: text }
      if (this.#cache.size > 50000) this.#cache.clear()
      this.#cache.set(text, e)
    }
    if (e.full <= max) return text
    if (Math.abs(e.max - max) < 2) return e.fit
    if (!e.prefix) {
      e.prefix = new Float32Array(text.length + 1)
      for (let i = 1; i <= text.length; i++) e.prefix[i] = this.#ctx.measureText(text.slice(0, i)).width
    }
    let lo = 0
    let hi = text.length
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (e.prefix[mid]! + this.#ellipsis <= max) lo = mid
      else hi = mid - 1
    }
    e.max = max
    e.fit = lo === 0 ? "" : text.slice(0, lo).trimEnd() + "…"
    return e.fit
  }

  width(text: string) {
    let e = this.#cache.get(text)
    if (!e) {
      e = { full: this.#ctx.measureText(text).width, prefix: null, max: -1, fit: text }
      this.#cache.set(text, e)
    }
    return e.full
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

/** Section chips and image titles, drawn at a constant screen size (never scaling with zoom), matching Runic. */
export function drawLabels(ctx: CanvasRenderingContext2D, frame: LabelFrame) {
  titles ??= new Measure(TITLE_FONT)
  chips ??= new Measure(CHIP_FONT)
  const { camera, dpr, palette, scene } = frame
  const { x: camX, y: camY, scale } = camera
  const W = frame.width
  const H = frame.height
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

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
  const hasVisibleImages = frame.visibleCount > 0
  if (!hasVisibleImages && !hoverOn && !chipsOn) {
    if (!blank) ctx.clearRect(0, 0, W, H)
    blank = true
    return
  }
  blank = false
  ctx.clearRect(0, 0, W, H)

  const r = scene.rects
  if (hasVisibleImages) {
    ctx.font = TITLE_FONT
    ctx.textBaseline = "bottom"
    ctx.textAlign = "left"
    ctx.fillStyle = palette.title
    for (let n = 0; n < frame.visibleCount; n++) {
      const i = frame.visible[n]!
      if (i === frame.hover) continue
      const o = i * 4
      const sw = r[o + 2]! * scale
      const maxWidth = sw - LABEL_ELLIPSIS_RESERVE
      if (maxWidth <= 0) continue
      const sx = r[o]! * scale + camX
      const sy = r[o + 1]! * scale + camY
      if (sx > W || sx + sw < 0 || sy - LABEL_GAP - 16 > H || sy - LABEL_GAP < 0) continue
      const text = titles.fit(scene.titles[i]!, maxWidth)
      if (text) ctx.fillText(text, sx, sy - LABEL_GAP)
    }
  }

  if (hoverOn) {
    const o = frame.hover * 4
    const sx = r[o]! * scale + camX
    const sy = r[o + 1]! * scale + camY
    const sw = r[o + 2]! * scale
    const sh = r[o + 3]! * scale
    const maxWidth = sw - LABEL_ELLIPSIS_RESERVE
    if (maxWidth > 0) {
      ctx.font = TITLE_FONT
      ctx.textBaseline = "bottom"
      ctx.textAlign = "left"
      ctx.fillStyle = palette.titleActive
      const text = titles.fit(scene.titles[frame.hover]!, maxWidth)
      if (text) ctx.fillText(text, sx, sy - LABEL_GAP)
    }
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 2
    ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2)
  }

  if (!chipsOn) return
  ctx.font = CHIP_FONT
  ctx.textBaseline = "middle"
  ctx.textAlign = "left"
  for (let i = 0; i < scene.sectionCount; i++) {
    const sw = sr[i * 4 + 2]! * scale
    const sh = sr[i * 4 + 3]! * scale
    const sx = sr[i * 4]! * scale + camX
    const sy = sr[i * 4 + 1]! * scale + camY
    if (sw < 28 || sh < 16 || sx > W + 40 || sx + sw < -40 || sy > H + 40 || sy + sh < -40) continue
    const text = chips.fit(scene.sectionTitles[i]!, Math.max(0, sw - CHIP_PAD * 2))
    if (!text) continue
    const w = chips.width(text) + CHIP_PAD * 2
    const x = Math.round(sx)
    const y = Math.round(sy - CHIP_H - LABEL_GAP)
    ctx.fillStyle = palette.chip
    ctx.beginPath()
    ctx.roundRect(x, y, w, CHIP_H, 6)
    ctx.fill()
    if (palette.chipStroke) {
      ctx.strokeStyle = palette.chipStroke
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.fillStyle = palette.chipText
    ctx.fillText(text, x + CHIP_PAD, y + CHIP_H / 2 + 0.5)
  }
}
