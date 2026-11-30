import { describe, expect, test } from "bun:test"
import {
  computeVelocity,
  fit,
  MIN_ZOOM,
  pinchCamera,
  scaleAbout,
  scaleAt,
  stepMomentum,
  stepZoomScale,
  wheelPan,
  zoomFactor,
} from "./camera"

describe("camera", () => {
  test("scaleAt keeps the world point under the cursor fixed", () => {
    const cam = { x: 120, y: -40, scale: 0.5 }
    const cx = 300
    const cy = 200
    const wxBefore = (cx - cam.x) / cam.scale
    const wyBefore = (cy - cam.y) / cam.scale
    const next = scaleAt(cam, cx, cy, 3)
    expect((cx - next.x) / next.scale).toBeCloseTo(wxBefore, 6)
    expect((cy - next.y) / next.scale).toBeCloseTo(wyBefore, 6)
  })

  test("scaleAbout snaps pan to device-pixel grid at 100%", () => {
    const next = scaleAbout({ x: 10.3, y: 20.7, scale: 0.5 }, 1, { x: 100, y: 100 }, 2)
    expect(next.scale).toBe(1)
    expect(next.x * 2).toBe(Math.round(next.x * 2))
    expect(next.y * 2).toBe(Math.round(next.y * 2))
  })

  test("fit respects dynamic minZoom below 2% for huge canvases", () => {
    const huge = { x: 0, y: 0, w: 500_000, h: 500_000 }
    const clamped = fit(huge, 1000, 700)
    expect(clamped.scale).toBe(MIN_ZOOM)
    const dynamic = fit(huge, 1000, 700, 40, 256, 0.0005)
    expect(dynamic.scale).toBeCloseTo(620 / 500_000, 6)
  })

  test("stepZoomScale steps cleanly above and below 2%", () => {
    expect(stepZoomScale(1, 1)).toBe(2)
    expect(stepZoomScale(1, -1)).toBe(0.5)
    expect(stepZoomScale(0.02, -1, 0.002)).toBe(0.01)
    expect(stepZoomScale(0.005, 1, 0.002)).toBe(0.01)
    expect(stepZoomScale(0.015, 1, 0.002)).toBe(0.02)
  })

  test("zoomFactor pinch doubles every 50px and wheelPan rounds pixels", () => {
    expect(zoomFactor(-50, true)).toBeCloseTo(2, 6)
    expect(zoomFactor(50, true)).toBeCloseTo(0.5, 6)
    expect(zoomFactor(0, true)).toBe(1)
    const panned = wheelPan({ x: 0, y: 0, scale: 1 }, 10, 5, 0)
    expect(panned.x).toBe(Math.round(panned.x))
    expect(panned.y).toBe(Math.round(panned.y))
  })

  test("pinchCamera pans and zooms while keeping the midpoint's world point locked", () => {
    const cam = { x: 80, y: -30, scale: 0.5 }
    const prevMid = { x: 200, y: 150 }
    const nextMid = { x: 240, y: 190 }
    const wxBefore = (prevMid.x - cam.x) / cam.scale
    const wyBefore = (prevMid.y - cam.y) / cam.scale
    const next = pinchCamera(cam, prevMid, nextMid, 100, 200)
    expect(next.scale).toBeCloseTo(1, 6)
    expect((nextMid.x - next.x) / next.scale).toBeCloseTo(wxBefore, 6)
    expect((nextMid.y - next.y) / next.scale).toBeCloseTo(wyBefore, 6)
  })

  test("pinchCamera with constant distance is a pure 1:1 pan", () => {
    const cam = { x: 10, y: 20, scale: 1.5 }
    const next = pinchCamera(cam, { x: 100, y: 100 }, { x: 130, y: 85 }, 120, 120)
    expect(next.scale).toBe(1.5)
    expect(next.x).toBeCloseTo(40, 6)
    expect(next.y).toBeCloseTo(5, 6)
  })

  test("computeVelocity measures recent fling and zeroes out pauses", () => {
    const fling = computeVelocity(
      [
        { x: 0, y: 0, t: 100 },
        { x: 50, y: -25, t: 150 },
      ],
      160,
    )
    expect(fling.vx).toBeCloseTo(1, 6)
    expect(fling.vy).toBeCloseTo(-0.5, 6)

    // Holding the finger still before lifting should not fling.
    const paused = computeVelocity(
      [
        { x: 0, y: 0, t: 100 },
        { x: 50, y: 0, t: 150 },
      ],
      300,
    )
    expect(paused).toEqual({ vx: 0, vy: 0 })
  })

  test("stepMomentum is frame-rate independent and settles to rest", () => {
    // Compare 60Hz (16ms steps) vs 120Hz (8ms steps) over the same 160ms duration.
    let cam60 = { x: 0, y: 0, scale: 1 }
    let vx60 = 2
    let vy60 = -1
    for (let i = 0; i < 10; i++) {
      const r = stepMomentum(cam60, vx60, vy60, 16)
      cam60 = r.camera
      vx60 = r.vx
      vy60 = r.vy
    }

    let cam120 = { x: 0, y: 0, scale: 1 }
    let vx120 = 2
    let vy120 = -1
    for (let i = 0; i < 20; i++) {
      const r = stepMomentum(cam120, vx120, vy120, 8)
      cam120 = r.camera
      vx120 = r.vx
      vy120 = r.vy
    }

    expect(cam60.x).toBeCloseTo(cam120.x, 4)
    expect(cam60.y).toBeCloseTo(cam120.y, 4)
    expect(vx60).toBeCloseTo(vx120, 4)

    // Eventually settles.
    let settled = false
    for (let i = 0; i < 200 && !settled; i++) {
      const r = stepMomentum(cam60, vx60, vy60, 16)
      cam60 = r.camera
      vx60 = r.vx
      vy60 = r.vy
      settled = r.settled
    }
    expect(settled).toBe(true)
    expect(vx60).toBe(0)
    expect(vy60).toBe(0)
  })
})
