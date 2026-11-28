import { describe, expect, test } from "bun:test"
import { fit, MIN_ZOOM, scaleAbout, scaleAt, stepZoomScale, wheelPan, zoomFactor } from "./camera"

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
})
