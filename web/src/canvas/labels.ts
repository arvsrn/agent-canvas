import { LABEL_SPACE, SECTION_PAD_TOP, type Rect } from "../../../shared/layout"
import type { Camera } from "./camera"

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
  sections: { id: string; title: string; rect: Rect }[]
  images: { id: string; title: string; rect: Rect }[]
  hover: string | null
}

const FONT = "Inter, system-ui, -apple-system, sans-serif"
const CHIP_FONT = `500 12px ${FONT}`
const CHIP_H = 24
const CHIP_PAD = 8

const fitCache = new Map<string, string>()

function fitText(ctx: CanvasRenderingContext2D, font: string, text: string, max: number): string {
  const bucket = Math.floor(max / 4) * 4
  const key = `${font}|${bucket}|${text}`
  const hit = fitCache.get(key)
  if (hit !== undefined) return hit
  let result = text
  if (ctx.measureText(text).width > bucket) {
    let lo = 0
    let hi = text.length
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (ctx.measureText(text.slice(0, mid) + "…").width <= bucket) lo = mid
      else hi = mid - 1
    }
    result = lo === 0 ? "" : text.slice(0, lo).trimEnd() + "…"
  }
  if (fitCache.size > 5000) fitCache.clear()
  fitCache.set(key, result)
  return result
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Section chips and image titles, drawn at a fixed screen size over the WebGPU layer. */
export function drawLabels(ctx: CanvasRenderingContext2D, frame: LabelFrame) {
  const { camera, dpr, palette } = frame
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, frame.width, frame.height)
  ctx.textBaseline = "middle"

  const toScreen = (r: Rect) => ({
    x: r.x * camera.scale + camera.x,
    y: r.y * camera.scale + camera.y,
    w: r.w * camera.scale,
    h: r.h * camera.scale,
  })
  const onScreen = (s: Rect, margin = 40) =>
    s.x < frame.width + margin && s.x + s.w > -margin && s.y < frame.height + margin && s.y + s.h > -margin

  // Image titles: 11px, sitting just above the image and allowed to use the row gap above it.
  // They shrink when even that gets small and hide below 7px.
  const space = (LABEL_SPACE + 40) * camera.scale
  const size = Math.min(11, space * 0.7)
  if (size >= 7) {
    const font = `400 ${size.toFixed(1)}px ${FONT}`
    ctx.font = font
    for (const image of frame.images) {
      const s = toScreen(image.rect)
      if (!onScreen(s) || s.w < 24) continue
      const hovered = image.id === frame.hover
      const text = fitText(ctx, font, image.title, Math.max(s.w, 24))
      if (!text) continue
      ctx.fillStyle = hovered ? palette.accent : palette.title
      ctx.fillText(text, s.x, s.y - size * 0.5 - 5)
    }
  }

  const hover = frame.images.find((i) => i.id === frame.hover)
  if (hover) {
    const s = toScreen(hover.rect)
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 1.5
    ctx.strokeRect(Math.round(s.x) - 0.75, Math.round(s.y) - 0.75, Math.round(s.w) + 1.5, Math.round(s.h) + 1.5)
  }

  ctx.font = CHIP_FONT
  for (const section of frame.sections) {
    const s = toScreen(section.rect)
    if (!onScreen(s) || s.w < 28 || s.h < 16) continue
    const inset = 8
    // Inside the section's top padding when it fits, otherwise just above the section.
    const inside = SECTION_PAD_TOP * camera.scale >= CHIP_H + inset * 2
    const text = fitText(ctx, CHIP_FONT, section.title, Math.max(0, s.w - (inside ? inset * 2 : 0) - CHIP_PAD * 2))
    if (!text) continue
    const w = ctx.measureText(text).width + CHIP_PAD * 2
    const x = Math.round(inside ? s.x + inset : s.x)
    const y = Math.round(inside ? s.y + inset : s.y - CHIP_H - 6)
    ctx.fillStyle = palette.chip
    roundRect(ctx, x, y, w, CHIP_H, 6)
    ctx.fill()
    ctx.fillStyle = palette.chipText
    ctx.fillText(text, x + CHIP_PAD, y + CHIP_H / 2 + 0.5)
  }
}
