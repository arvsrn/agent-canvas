import type { Stats } from "./renderer"

const SAMPLES = 240

/** Frame timings for the perf HUD (Shift+P, or ?perf in the URL). */
export const perf = $state({
  show: new URLSearchParams(location.search).has("perf"),
  /** Redraw every frame, to measure steady-state cost. */
  continuous: false,
  images: 0,
  cpuAvg: 0,
  cpuP95: 0,
  cpuMax: 0,
  fps: 0,
  stats: null as Stats | null,
})

const cpu = new Float32Array(SAMPLES)
const at = new Float64Array(SAMPLES)
let n = 0
let published = 0
let trailing: ReturnType<typeof setTimeout> | null = null
let latest = { images: 0, stats: undefined as Stats | undefined }

/** Last frame, for scripts/bench.browser.js. */
const last = { ms: 0, stats: null as Stats | null }
;(globalThis as { __agentCanvasFrame?: typeof last }).__agentCanvasFrame = last

export function recordFrame(ms: number, images: number, stats: Stats | undefined) {
  const now = performance.now()
  last.ms = ms
  last.stats = stats ?? null
  cpu[n % SAMPLES] = ms
  at[n % SAMPLES] = now
  n++
  latest = { images, stats }
  if (!perf.show) return
  if (now - published < 250) {
    // Publish the last frame of a burst too.
    trailing ??= setTimeout(() => {
      trailing = null
      publish(performance.now(), latest.images, latest.stats)
    }, 250)
    return
  }
  publish(now, images, stats)
}

function publish(now: number, images: number, stats: Stats | undefined) {
  published = now
  const count = Math.min(n, SAMPLES)
  const recent = Array.from(cpu.subarray(0, count)).sort((a, b) => a - b)
  perf.images = images
  perf.cpuAvg = recent.reduce((a, b) => a + b, 0) / count
  perf.cpuP95 = recent[Math.floor(count * 0.95)] ?? 0
  perf.cpuMax = recent[count - 1] ?? 0
  // Frames drawn in the last second.
  let frames = 0
  for (let i = 0; i < count; i++) if (now - at[i]! <= 1000) frames++
  perf.fps = frames
  perf.stats = stats ? { ...stats } : null
}
