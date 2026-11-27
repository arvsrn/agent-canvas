import { LABEL_SPACE, type Rect } from "../../../shared/layout"
import { doc } from "../lib/doc.svelte"
import { type Camera, clamp, fit, MAX_ZOOM, MIN_ZOOM, nextStep, scaleAt } from "./camera"

export const view = $state({
  camera: { x: 0, y: 0, scale: 1 } as Camera,
  width: 0,
  height: 0,
})

let animation = 0

export function setCamera(camera: Camera) {
  cancelAnimationFrame(animation)
  view.camera = camera
  save()
}

export function animateTo(target: Camera, duration = 260) {
  cancelAnimationFrame(animation)
  const from = { ...view.camera }
  const start = performance.now()
  const ease = (t: number) => 1 - (1 - t) ** 3
  // Interpolate scale in log space so zooms feel even.
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / duration)
    const k = ease(t)
    const scale = Math.exp(Math.log(from.scale) + (Math.log(target.scale) - Math.log(from.scale)) * k)
    // Keep the world point under the screen centre moving on a straight line.
    const cx = view.width / 2
    const cy = view.height / 2
    const fromWorld = { x: (cx - from.x) / from.scale, y: (cy - from.y) / from.scale }
    const toWorld = { x: (cx - target.x) / target.scale, y: (cy - target.y) / target.scale }
    const wx = fromWorld.x + (toWorld.x - fromWorld.x) * k
    const wy = fromWorld.y + (toWorld.y - fromWorld.y) * k
    view.camera = { scale, x: cx - wx * scale, y: cy - wy * scale }
    if (t < 1) animation = requestAnimationFrame(step)
    else save()
  }
  animation = requestAnimationFrame(step)
}

export function zoomAround(factor: number, sx = view.width / 2, sy = view.height / 2) {
  setCamera(scaleAt(view.camera, sx, sy, factor))
}

export function zoomTo(scale: number) {
  const target = scaleAt(view.camera, view.width / 2, view.height / 2, clamp(scale, MIN_ZOOM, MAX_ZOOM) / view.camera.scale)
  animateTo(target, 180)
}

export function zoomStep(dir: 1 | -1) {
  zoomTo(nextStep(view.camera.scale, dir))
}

export function fitRect(rect: Rect, maxScale = 1, animate = true) {
  if (!view.width || !view.height) return
  const target = fit(rect, view.width, view.height, 80, maxScale)
  if (animate) animateTo(target)
  else setCamera(target)
}

export function fitAll(animate = true) {
  const bounds = doc.layout.bounds
  if (bounds) fitRect(bounds, 1, animate)
  else setCamera({ x: view.width / 2, y: view.height / 2, scale: 1 })
}

/** Fit an image (with its title) or a section by id. */
export function focus(id: string, animate = true) {
  const lay = doc.layout
  const image = lay.images.get(id)
  if (image) {
    fitRect({ x: image.x, y: image.y - LABEL_SPACE, w: image.w, h: image.h + LABEL_SPACE }, 4, animate)
    return true
  }
  const section = lay.sections.get(id)
  if (section) {
    fitRect(section, 1, animate)
    return true
  }
  return false
}

export function screenToWorld(sx: number, sy: number) {
  const c = view.camera
  return { x: (sx - c.x) / c.scale, y: (sy - c.y) / c.scale }
}

export function worldToScreen(x: number, y: number) {
  const c = view.camera
  return { x: x * c.scale + c.x, y: y * c.scale + c.y }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function save() {
  if (saveTimer) clearTimeout(saveTimer)
  const file = doc.fileId
  if (!file) return
  saveTimer = setTimeout(() => {
    localStorage.setItem(`agent-canvas.camera.${file}`, JSON.stringify(view.camera))
  }, 250)
}

export function restore(file: string): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(`agent-canvas.camera.${file}`) ?? "")
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y) && saved?.scale > 0) {
      setCamera(saved)
      return true
    }
  } catch {}
  return false
}
