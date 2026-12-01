import { anchorRect, LABEL_SPACE, type Rect } from "../../../shared/layout"
import type { Comment } from "../../../shared/types"
import { doc } from "../lib/doc.svelte"
import {
  type Camera,
  type EaseKind,
  fit,
  MAX_ZOOM,
  MIN_ZOOM,
  scaleAbout,
  scaleAt,
  stepCamera,
  stepMomentum,
  stepZoomScale,
  VIEWPORT_PADDING,
} from "./camera"

class View {
  /** Raw, not deep state: it's replaced whole on every pan and zoom and read in hot loops. */
  camera = $state.raw<Camera>({ x: 0, y: 0, scale: 1 })
  width = $state(0)
  height = $state(0)
  /** Visual viewport height (shrinks when a mobile on-screen keyboard is open). */
  viewportHeight = $state(0)
}

export const view = new View()

let animation = 0
let coastSpeed = 0

const dpr = () => window.devicePixelRatio || 1

/** Replace the camera immediately. User input, keyboard zoom and fits use this, as in Runic. */
export function setCamera(camera: Camera) {
  cancelAnimationFrame(animation)
  animation = 0
  coastSpeed = 0
  view.camera = camera
  save()
}

/** Stop any active kinetic coasting. Returns true if it was moving fast enough to absorb a tap. */
export function stopCoast(): boolean {
  const wasMoving = coastSpeed >= 0.15
  if (coastSpeed > 0) {
    cancelAnimationFrame(animation)
    animation = 0
    coastSpeed = 0
    save()
  }
  return wasMoving
}

/** Coast the camera with touch kinetic momentum until velocity decays to rest. */
export function coast(vx: number, vy: number) {
  cancelAnimationFrame(animation)
  animation = 0
  coastSpeed = Math.hypot(vx, vy)
  if (coastSpeed === 0) return
  let cvx = vx
  let cvy = vy
  let last = performance.now()
  const step = (now: number) => {
    const dt = now - last
    last = now
    const next = stepMomentum(view.camera, cvx, cvy, dt)
    view.camera = next.camera
    cvx = next.vx
    cvy = next.vy
    coastSpeed = Math.hypot(cvx, cvy)
    if (next.settled) {
      animation = 0
      coastSpeed = 0
      save()
    } else {
      animation = requestAnimationFrame(step)
    }
  }
  animation = requestAnimationFrame(step)
}

/** Ease toward `target` one Runic lerp step per frame. User input never calls this. */
export function easeTo(target: Camera, kind: EaseKind = "coupled") {
  cancelAnimationFrame(animation)
  animation = 0
  coastSpeed = 0
  const step = () => {
    const next = stepCamera(view.camera, target, kind)
    view.camera = next.state
    if (next.settled) {
      animation = 0
      save()
    } else {
      animation = requestAnimationFrame(step)
    }
  }
  animation = requestAnimationFrame(step)
}

const center = () => ({ x: view.width / 2, y: view.height / 2 })

/** Lowest zoom allowed: 2%, or further out when needed so fitAll() can frame large canvases. */
export function minZoom(): number {
  const bounds = doc.layout.bounds
  if (!bounds || !view.width || !view.height) return MIN_ZOOM
  const fitScale = Math.min(
    Math.max(view.width - VIEWPORT_PADDING * 2, 1) / Math.max(bounds.w, 1),
    Math.max(view.height - VIEWPORT_PADDING * 2, 1) / Math.max(bounds.h, 1),
  )
  return Math.max(0.0005, Math.min(MIN_ZOOM, fitScale * 0.5))
}

export function zoomAround(factor: number, sx = view.width / 2, sy = view.height / 2) {
  setCamera(scaleAt(view.camera, sx, sy, factor, minZoom()))
}

/** Zoom to an exact scale about the viewport centre. At 100% the pan lands on the device-pixel grid. */
export function zoomTo(scale: number) {
  setCamera(scaleAbout(view.camera, scale, center(), dpr(), minZoom()))
}

/** Step through Runic's zoom levels: 2, 3, 6, 13, 25, 50, 100, 200, 400… percent. */
export function zoomStep(dir: 1 | -1) {
  zoomTo(stepZoomScale(view.camera.scale, dir, minZoom()))
}

export function fitRect(rect: Rect, maxScale = MAX_ZOOM, smooth = false) {
  if (!view.width || !view.height) return
  const target = fit(rect, view.width, view.height, VIEWPORT_PADDING, maxScale, minZoom())
  if (smooth) easeTo(target, "coupled")
  else setCamera(target)
}

export function fitAll() {
  const bounds = doc.layout.bounds
  if (bounds) fitRect(bounds)
  else setCamera({ x: view.width / 2, y: view.height / 2, scale: 1 })
}

/**
 * Fit an image (with its title) or a section by id. Capped so small images don't open at 800%.
 * Sections and images have separate ids, so pass the kind when known; without it an image wins.
 */
export function focus(id: string, kind?: "image" | "section") {
  const lay = doc.layout
  const image = kind === "section" ? undefined : lay.images.get(id)
  if (image) {
    fitRect({ x: image.x, y: image.y - LABEL_SPACE, w: image.w, h: image.h + LABEL_SPACE }, 2)
    return true
  }
  const section = kind === "image" ? undefined : lay.sections.get(id)
  if (section) {
    fitRect(section, 1)
    return true
  }
  return false
}

/** Smoothly pan (and gently zoom if far out) to bring a comment into view. */
export function focusComment(comment: Comment, rightInset = 0) {
  if (!view.width || !view.height) return false
  const rect = anchorRect(comment.anchor, doc.layout.images)
  if (!rect) return false
  const availW = Math.max(200, view.width - rightInset)
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  let scale = view.camera.scale
  if (rect.w > 0 && rect.h > 0) {
    const pad = 120
    const fitScale = Math.min((availW - pad * 2) / rect.w, (view.height - pad * 2) / rect.h)
    scale = Math.max(minZoom(), Math.min(2, fitScale))
  } else if (scale < 0.5) {
    scale = 1
  }
  easeTo({ x: availW / 2 - cx * scale, y: view.height / 2 - cy * scale, scale }, "coupled")
  return true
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
  if (saveTimer) return
  const file = doc.fileId
  saveTimer = setTimeout(() => {
    saveTimer = null
    if (file && file === doc.fileId) localStorage.setItem(`agent-canvas.camera.${file}`, JSON.stringify(view.camera))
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
