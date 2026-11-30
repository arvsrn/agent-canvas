/**
 * Camera maths ported from Runic (`camera-math.ts`, `viewport.ts`), tuned against Figma.
 * Screen = world * scale + (x, y), in CSS pixels.
 */
export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 256
export const FLOATING_POINT_EPSILON = 0.001
export const VIEWPORT_PADDING = 40

/** Per-frame pan lerp for programmatic moves. User input does not ease. */
const POSITION_LERP = 0.25
/** Per-frame lerp when scale and pan ease together (smooth zoom to fit). */
const SMOOTH_ZOOM_TO_FIT_LERP = 0.12
/** Per-frame scale lerp for a programmatic move that is not a coupled fit. */
const PROGRAMMATIC_SCALE_LERP = 0.78
const TRACKPAD_PAN_SENSITIVITY = 1.8

const ZOOM_LEVELS = [2, 3, 6, 13, 25, 50, 100, 200, 400, 800, 1600, 3200, 6400, 12800, 25600] as const

export type Camera = { x: number; y: number; scale: number }
export type Point = { x: number; y: number }
export type VelocitySample = { x: number; y: number; t: number }

/** `pan` eases position only. `independent` eases scale at 0.78 and pan at 0.25. `coupled` eases both at 0.12. */
export type EaseKind = "pan" | "independent" | "coupled"

/** Exponential velocity decay per millisecond for touch kinetic panning (tau ≈ 250ms). */
const MOMENTUM_DECAY_PER_MS = 0.996
const MOMENTUM_K = -Math.log(MOMENTUM_DECAY_PER_MS)
/** Velocity (CSS px/ms) below which kinetic panning settles to rest. */
const MOMENTUM_STOP_VELOCITY = 0.015
/** Minimum release velocity (CSS px/ms) required to start kinetic coasting. */
const MOMENTUM_LAUNCH_VELOCITY = 0.08
/** Maximum release velocity (CSS px/ms) to guard against timestamp spikes. */
const MOMENTUM_MAX_VELOCITY = 6

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function roundDevicePixel(value: number, devicePixelRatio: number): number {
  const ratio = devicePixelRatio > 0 ? devicePixelRatio : 1
  return Math.round(value * ratio) / ratio
}

/**
 * Zoom factor for one wheel sample. Pinch (`ctrlKey`) is linear in log space:
 * 50px doubles the zoom. A mouse wheel is linear up to 30px, then grows with
 * the cube root. `reverse` flips the sign.
 */
export function zoomFactor(deltaY: number, pinch: boolean, reverse = false): number {
  const delta = Math.abs(deltaY)
  if (delta === 0) return 1
  const logStep = pinch ? (delta * Math.LN2) / 50 : (delta <= 30 ? delta : 30 * Math.cbrt(delta / 30)) / 199.5
  const sign = reverse ? -1 : 1
  return Math.exp(-Math.sign(deltaY) * logStep * sign)
}

/**
 * Wheel pan. Trackpad (`deltaMode === 0` and `|deltaY| < 50`) uses sensitivity
 * 1.8. The resulting pan is rounded to whole pixels. Deltas are the raw wheel
 * values; `deltaMode` only picks the sensitivity.
 */
export function wheelPan(camera: Camera, deltaX: number, deltaY: number, deltaMode: number): Camera {
  const trackpad = deltaMode === 0 && Math.abs(deltaY) < 50
  const sensitivity = trackpad ? TRACKPAD_PAN_SENSITIVITY : 1
  return {
    x: Math.round(camera.x - deltaX * sensitivity),
    y: Math.round(camera.y - deltaY * sensitivity),
    scale: camera.scale,
  }
}

/** Multiply the scale, keeping the world point under the cursor fixed. */
export function scaleAt(camera: Camera, cursorX: number, cursorY: number, factor: number, minZoom = MIN_ZOOM): Camera {
  const worldX = (cursorX - camera.x) / (camera.scale === 0 ? 1 : camera.scale)
  const worldY = (cursorY - camera.y) / (camera.scale === 0 ? 1 : camera.scale)
  let scale = clamp(camera.scale * factor, minZoom, MAX_ZOOM)
  if (Math.abs(scale - 1) < FLOATING_POINT_EPSILON) scale = 1
  return { scale, x: cursorX - worldX * scale, y: cursorY - worldY * scale }
}

/**
 * Set the scale and keep `anchor` over the same world point. Snaps to exactly 1
 * within `FLOATING_POINT_EPSILON`, and at 100% snaps the pan onto the device-pixel grid.
 */
export function scaleAbout(
  camera: Camera,
  targetScale: number,
  anchor: { x: number; y: number },
  devicePixelRatio = 1,
  minZoom = MIN_ZOOM,
): Camera {
  const oldScale = camera.scale === 0 ? 1 : camera.scale
  let scale = clamp(targetScale, minZoom, MAX_ZOOM)
  if (Math.abs(scale - 1) < FLOATING_POINT_EPSILON) scale = 1
  const wx = (anchor.x - camera.x) / oldScale
  const wy = (anchor.y - camera.y) / oldScale
  let x = anchor.x - wx * scale
  let y = anchor.y - wy * scale
  if (scale === 1) {
    x = roundDevicePixel(x, devicePixelRatio)
    y = roundDevicePixel(y, devicePixelRatio)
  }
  return { x, y, scale }
}

/** Next zoom as a scale, stepping through `ZOOM_LEVELS` percent. */
export function stepZoomScale(scale: number, direction: 1 | -1, minZoom = MIN_ZOOM): number {
  const current = Math.round(scale * 100)
  if (direction === 1) {
    if (scale < MIN_ZOOM * 0.99) return Math.min(MIN_ZOOM, scale * 2)
    return (ZOOM_LEVELS.find((level) => level > current) ?? ZOOM_LEVELS[ZOOM_LEVELS.length - 1]!) / 100
  }
  for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) if (ZOOM_LEVELS[i]! < current) return ZOOM_LEVELS[i]! / 100
  return Math.max(minZoom, scale / 2)
}

/** Frame `rect` with `padding` on every side. `maxScale` caps the zoom (Runic's fit has none). */
export function fit(
  rect: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
  padding = VIEWPORT_PADDING,
  maxScale = MAX_ZOOM,
  minZoom = MIN_ZOOM,
): Camera {
  const paddedWidth = Math.max(width - padding * 2, 1)
  const paddedHeight = Math.max(height - padding * 2, 1)
  const scale = clamp(
    Math.min(paddedWidth / Math.max(rect.w, 1), paddedHeight / Math.max(rect.h, 1), maxScale),
    minZoom,
    MAX_ZOOM,
  )
  return {
    scale,
    x: padding + paddedWidth / 2 - (rect.x + rect.w / 2) * scale,
    y: padding + paddedHeight / 2 - (rect.y + rect.h / 2) * scale,
  }
}

/** One frame of a programmatic ease toward `target`. */
export function stepCamera(state: Camera, target: Camera, kind: EaseKind): { state: Camera; settled: boolean } {
  const panLerp = kind === "coupled" ? SMOOTH_ZOOM_TO_FIT_LERP : POSITION_LERP
  const scaleLerp = kind === "pan" ? 0 : kind === "coupled" ? SMOOTH_ZOOM_TO_FIT_LERP : PROGRAMMATIC_SCALE_LERP
  const next = {
    x: state.x + (target.x - state.x) * panLerp,
    y: state.y + (target.y - state.y) * panLerp,
    scale: scaleLerp === 0 ? state.scale : state.scale + (target.scale - state.scale) * scaleLerp,
  }
  const panLimit = kind === "coupled" ? 0.5 : 1e-3
  const panClose = Math.abs(target.x - next.x) < panLimit && Math.abs(target.y - next.y) < panLimit
  const scaleClose = Math.abs(target.scale - next.scale) < 1e-4
  if (panClose && scaleClose) return { state: { ...target }, settled: true }
  return { state: next, settled: false }
}

/**
 * Two-finger pinch and pan: scales by the change in finger spacing and moves
 * the world point under `prevMid` to `nextMid`.
 */
export function pinchCamera(
  camera: Camera,
  prevMid: Point,
  nextMid: Point,
  prevDist: number,
  nextDist: number,
  minZoom = MIN_ZOOM,
): Camera {
  const oldScale = camera.scale === 0 ? 1 : camera.scale
  const factor = prevDist > 0 && nextDist > 0 ? nextDist / prevDist : 1
  let scale = clamp(oldScale * factor, minZoom, MAX_ZOOM)
  if (Math.abs(scale - 1) < FLOATING_POINT_EPSILON) scale = 1
  const wx = (prevMid.x - camera.x) / oldScale
  const wy = (prevMid.y - camera.y) / oldScale
  return {
    scale,
    x: nextMid.x - wx * scale,
    y: nextMid.y - wy * scale,
  }
}

/**
 * Compute release velocity (CSS px/ms) from recent touch pan samples.
 * Returns zero if the finger paused before lifting or moved too slowly.
 */
export function computeVelocity(samples: readonly VelocitySample[], now: number): { vx: number; vy: number } {
  if (samples.length < 2) return { vx: 0, vy: 0 }
  const last = samples[samples.length - 1]!
  if (now - last.t > 80) return { vx: 0, vy: 0 }
  let first = samples[samples.length - 2]!
  for (let i = samples.length - 2; i >= 0; i--) {
    const s = samples[i]!
    if (last.t - s.t > 100) break
    first = s
  }
  const dt = last.t - first.t
  if (dt < 8) return { vx: 0, vy: 0 }
  let vx = (last.x - first.x) / dt
  let vy = (last.y - first.y) / dt
  const speed = Math.hypot(vx, vy)
  if (speed < MOMENTUM_LAUNCH_VELOCITY) return { vx: 0, vy: 0 }
  if (speed > MOMENTUM_MAX_VELOCITY) {
    const k = MOMENTUM_MAX_VELOCITY / speed
    vx *= k
    vy *= k
  }
  return { vx, vy }
}

/**
 * Advance kinetic panning by `dtMs` using exact exponential decay integration,
 * so 60Hz, 120Hz and dropped frames coast the exact same distance.
 */
export function stepMomentum(
  camera: Camera,
  vx: number,
  vy: number,
  dtMs: number,
): { camera: Camera; vx: number; vy: number; settled: boolean } {
  const dt = clamp(dtMs, 0, 64)
  if (dt === 0) return { camera, vx, vy, settled: Math.hypot(vx, vy) < MOMENTUM_STOP_VELOCITY }
  const decay = Math.exp(-MOMENTUM_K * dt)
  const factor = (1 - decay) / MOMENTUM_K
  const next: Camera = {
    x: camera.x + vx * factor,
    y: camera.y + vy * factor,
    scale: camera.scale,
  }
  const nvx = vx * decay
  const nvy = vy * decay
  const settled = Math.hypot(nvx, nvy) < MOMENTUM_STOP_VELOCITY
  return {
    camera: next,
    vx: settled ? 0 : nvx,
    vy: settled ? 0 : nvy,
    settled,
  }
}
