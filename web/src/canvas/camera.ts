export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 256
const TRACKPAD_PAN_SENSITIVITY = 1

export type Camera = { x: number; y: number; scale: number }

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Zoom factor for one wheel sample (from Runic). Pinch (`ctrlKey`) is linear in log space:
 * 50px doubles the zoom. A mouse wheel is linear up to 30px, then grows with the cube root.
 */
export function zoomFactor(deltaY: number, pinch: boolean, reverse = false): number {
  const delta = Math.abs(deltaY)
  if (delta === 0) return 1
  const logStep = pinch ? (delta * Math.LN2) / 50 : (delta <= 30 ? delta : 30 * Math.cbrt(delta / 30)) / 199.5
  return Math.exp(-Math.sign(deltaY) * logStep * (reverse ? -1 : 1))
}

export function scaleAt(camera: Camera, sx: number, sy: number, factor: number): Camera {
  const wx = (sx - camera.x) / camera.scale
  const wy = (sy - camera.y) / camera.scale
  let scale = clamp(camera.scale * factor, MIN_ZOOM, MAX_ZOOM)
  if (Math.abs(scale - 1) < 0.001) scale = 1
  return { scale, x: sx - wx * scale, y: sy - wy * scale }
}

export function wheelPan(camera: Camera, dx: number, dy: number, deltaMode: number): Camera {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1
  const trackpad = deltaMode === 0 && Math.abs(dy) < 50
  const k = unit * (trackpad ? TRACKPAD_PAN_SENSITIVITY : 1)
  return { x: camera.x - dx * k, y: camera.y - dy * k, scale: camera.scale }
}

export function fit(rect: { x: number; y: number; w: number; h: number }, width: number, height: number, pad = 80, maxScale = 1): Camera {
  const scale = clamp(Math.min((width - pad * 2) / rect.w, (height - pad * 2) / rect.h, maxScale), MIN_ZOOM, MAX_ZOOM)
  return { scale, x: width / 2 - (rect.x + rect.w / 2) * scale, y: height / 2 - (rect.y + rect.h / 2) * scale }
}

export const ZOOM_STEPS = [0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256]

export function nextStep(scale: number, dir: 1 | -1) {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > scale * 1.001) ?? MAX_ZOOM
  return [...ZOOM_STEPS].reverse().find((s) => s < scale / 1.001) ?? MIN_ZOOM
}
