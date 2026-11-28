// Paste into the page (or run via evaluate) on a canvas page. Drives real wheel events along a fixed
// pan/zoom path and reports main-thread time spent in requestAnimationFrame callbacks per frame.
return await (async () => {
  const host = document.querySelector(".canvas")
  if (!host) return "no canvas"
  const r = host.getBoundingClientRect()
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  const wheel = (dx, dy, ctrl) =>
    host.dispatchEvent(new WheelEvent("wheel", { deltaX: dx, deltaY: dy, ctrlKey: ctrl, clientX: cx, clientY: cy, bubbles: true, cancelable: true }))

  // Fit everything first.
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1", key: "!", shiftKey: true }))
  await new Promise((res) => setTimeout(res, 600))

  // Pinch: 50px of deltaY doubles the zoom.
  const steps = []
  const phases = []
  const phase = (name, n, fn) => { phases.push({ name, start: steps.length, end: steps.length + n }); for (let i = 0; i < n; i++) steps.push(fn) }
  phase("pan, zoomed out", 90, () => wheel(3, 2, false))
  phase("zoom in x8", 120, () => wheel(0, -1.25, true))
  phase("pan, zoomed in", 120, () => wheel(-8, 4, false))
  phase("zoom in x4", 100, () => wheel(0, -1, true))
  phase("pan, close", 120, () => wheel(10, 6, false))
  phase("zoom out x32", 150, () => wheel(0, 1.67, true))

  const orig = window.requestAnimationFrame
  let work = 0
  window.requestAnimationFrame = (cb) =>
    orig((t) => {
      const s = performance.now()
      try { cb(t) } finally { work += performance.now() - s }
    })
  const frames = []
  const intervals = []
  const seen = []
  let last = performance.now()
  for (const step of steps) {
    await new Promise((res) => orig(() => res()))
    const now = performance.now()
    intervals.push(now - last)
    last = now
    frames.push(work)
    seen.push(window.__agentCanvasFrame?.stats?.visible ?? -1)
    work = 0
    const s = performance.now()
    step()
    frames[frames.length - 1] += performance.now() - s
  }
  await new Promise((res) => orig(() => res()))
  window.requestAnimationFrame = orig
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) }
  const avg = (a) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)
  const stat = (f, iv, v) => ({ visible: Math.round(avg(v)), workAvg: avg(f), workP95: pct(f, 0.95), workMax: pct(f, 1), fps: +(1000 / avg(iv)).toFixed(0), intervalMax: pct(iv, 1) })
  return {
    phases: Object.fromEntries(phases.map((p) => [p.name, stat(frames.slice(p.start, p.end), intervals.slice(p.start + 1, p.end + 1), seen.slice(p.start + 1, p.end + 1))])),
    frames: frames.length,
    workMs: { avg: avg(frames), p50: pct(frames, 0.5), p95: pct(frames, 0.95), max: pct(frames, 1) },
    intervalMs: { avg: avg(intervals.slice(1)), p95: pct(intervals.slice(1), 0.95), max: pct(intervals.slice(1), 1) },
    over8ms: frames.filter((f) => f > 8.33).length,
  }
})()
