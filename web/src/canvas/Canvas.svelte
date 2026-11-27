<script lang="ts">
  import { onMount } from "svelte"
  import { contains, type Rect } from "../../../shared/layout"
  import type { Anchor } from "../../../shared/types"
  import CommentLayer from "../comments/CommentLayer.svelte"
  import Cursors from "../comments/Cursors.svelte"
  import { doc } from "../lib/doc.svelte"
  import { prefs, theme } from "../lib/prefs.svelte"
  import { ui } from "../lib/ui.svelte"
  import { wheelPan, zoomFactor, scaleAt } from "./camera"
  import { drawLabels, type LabelPalette } from "./labels"
  import { Renderer, type Palette } from "./renderer"
  import { fitAll, screenToWorld, setCamera, view, zoomAround, zoomStep, zoomTo } from "./view.svelte"

  let host: HTMLDivElement
  let gpuCanvas: HTMLCanvasElement
  let labelCanvas: HTMLCanvasElement
  let renderer: Renderer | null = null
  let error = $state<string | null>(null)
  let dpr = $state(window.devicePixelRatio || 1)
  let raf = 0

  const LIGHT: Palette = {
    background: [0.961, 0.961, 0.961, 1],
    section: [1, 1, 1, 1],
    sectionStroke: [0, 0, 0, 0.08],
    placeholder: [0.91, 0.91, 0.91, 1],
    grid: [0.55, 0.55, 0.55, 0.28],
  }
  const DARK: Palette = {
    background: [0.118, 0.118, 0.118, 1],
    section: [0.173, 0.173, 0.173, 1],
    sectionStroke: [1, 1, 1, 0.07],
    placeholder: [0.24, 0.24, 0.24, 1],
    grid: [0.5, 0.5, 0.5, 0.32],
  }
  const LIGHT_LABELS: LabelPalette = { chip: "#ebebeb", chipText: "#1e1e1e", title: "#8a8a8a", accent: "#0d99ff" }
  const DARK_LABELS: LabelPalette = { chip: "#383838", chipText: "#f2f2f2", title: "#9a9a9a", accent: "#0c8ce9" }

  function request() {
    if (!raf) raf = requestAnimationFrame(frame)
  }

  function frame() {
    raf = 0
    const lay = doc.layout
    const camera = view.camera
    const dark = theme.dark
    if (renderer) {
      renderer.draw({
        camera,
        dpr,
        width: view.width,
        height: view.height,
        palette: dark ? DARK : LIGHT,
        sections: [...lay.sections.values()],
        images: lay.order.map((id) => {
          const image = doc.images.get(id)!
          return { id, rect: lay.images.get(id)!, asset: image.asset, width: image.width, height: image.height }
        }),
      })
    }
    const ctx = labelCanvas.getContext("2d")
    if (ctx) {
      drawLabels(ctx, {
        camera,
        dpr,
        width: view.width,
        height: view.height,
        palette: dark ? DARK_LABELS : LIGHT_LABELS,
        sections: [...doc.sections.values()].map((s) => ({ id: s.id, title: s.title, rect: lay.sections.get(s.id)! })),
        images: lay.order.map((id) => ({ id, title: doc.images.get(id)!.title, rect: lay.images.get(id)! })),
        hover: ui.hoverImage,
      })
    }
  }

  $effect(() => {
    // Redraw whenever anything the frame reads changes.
    void view.camera
    void view.width
    void view.height
    void doc.version
    void theme.dark
    void ui.hoverImage
    void dpr
    request()
  })

  function resize() {
    const rect = host.getBoundingClientRect()
    view.width = rect.width
    view.height = rect.height
    dpr = window.devicePixelRatio || 1
    for (const c of [gpuCanvas, labelCanvas]) {
      c.width = Math.max(1, Math.round(rect.width * dpr))
      c.height = Math.max(1, Math.round(rect.height * dpr))
    }
    request()
  }

  // ---------- hit testing ----------

  function imageAt(x: number, y: number): { id: string; rect: Rect } | null {
    const lay = doc.layout
    for (let i = lay.order.length - 1; i >= 0; i--) {
      const id = lay.order[i]!
      const rect = lay.images.get(id)!
      if (contains(rect, x, y)) return { id, rect }
    }
    return null
  }

  function anchorFor(a: { x: number; y: number }, b: { x: number; y: number } | null): Anchor {
    const hit = imageAt(a.x, a.y)
    if (!b) {
      if (!hit) return { image: null, x: a.x, y: a.y }
      return { image: hit.id, x: (a.x - hit.rect.x) / hit.rect.w, y: (a.y - hit.rect.y) / hit.rect.h }
    }
    let x0 = Math.min(a.x, b.x)
    let y0 = Math.min(a.y, b.y)
    let x1 = Math.max(a.x, b.x)
    let y1 = Math.max(a.y, b.y)
    if (!hit) return { image: null, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    const r = hit.rect
    x0 = Math.max(x0, r.x)
    y0 = Math.max(y0, r.y)
    x1 = Math.min(x1, r.x + r.w)
    y1 = Math.min(y1, r.y + r.h)
    return { image: hit.id, x: (x0 - r.x) / r.w, y: (y0 - r.y) / r.h, w: (x1 - x0) / r.w, h: (y1 - y0) / r.h }
  }

  // ---------- pointer ----------

  type Gesture =
    | { kind: "pan"; id: number; lastX: number; lastY: number }
    | { kind: "comment"; id: number; start: { x: number; y: number }; sx: number; sy: number; area: boolean }

  let gesture: Gesture | null = null
  let lastCursor = 0

  function capture(id: number) {
    try {
      host.setPointerCapture(id)
    } catch {}
  }

  function local(e: PointerEvent | WheelEvent | MouseEvent) {
    const r = host.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e: PointerEvent) {
    if (e.target !== host && e.target !== labelCanvas) return
    const p = local(e)
    const pan = e.button === 1 || (e.button === 0 && ui.space) || (e.button === 2 && prefs.rightClickToPan)
    if (pan) {
      e.preventDefault()
      gesture = { kind: "pan", id: e.pointerId, lastX: e.clientX, lastY: e.clientY }
      ui.panning = true
      capture(e.pointerId)
      return
    }
    if (e.button !== 0) return
    if (ui.open) {
      ui.open = null
      return
    }
    if (ui.draft) {
      if (ui.draft.text.trim()) {
        document.querySelector<HTMLTextAreaElement>("[data-composer] textarea")?.focus()
        return
      }
      ui.draft = null
    }
    gesture = { kind: "comment", id: e.pointerId, start: screenToWorld(p.x, p.y), sx: p.x, sy: p.y, area: false }
    capture(e.pointerId)
  }

  function onPointerMove(e: PointerEvent) {
    const p = local(e)
    const world = screenToWorld(p.x, p.y)
    const now = performance.now()
    if (now - lastCursor > 40) {
      lastCursor = now
      doc.cursor(world)
    }
    if (gesture?.kind === "pan" && gesture.id === e.pointerId) {
      const dx = e.clientX - gesture.lastX
      const dy = e.clientY - gesture.lastY
      gesture.lastX = e.clientX
      gesture.lastY = e.clientY
      setCamera({ ...view.camera, x: view.camera.x + dx, y: view.camera.y + dy })
      return
    }
    if (gesture?.kind === "comment" && gesture.id === e.pointerId) {
      if (!gesture.area && Math.hypot(p.x - gesture.sx, p.y - gesture.sy) > 4) gesture.area = true
      if (gesture.area) {
        const a = anchorFor(gesture.start, world)
        ui.band = bandRect(a)
      }
      return
    }
    if (!e.buttons) ui.hoverImage = imageAt(world.x, world.y)?.id ?? null
  }

  function bandRect(anchor: Anchor) {
    if (!anchor.image) return { x: anchor.x, y: anchor.y, w: anchor.w ?? 0, h: anchor.h ?? 0 }
    const r = doc.layout.images.get(anchor.image)!
    return { x: r.x + anchor.x * r.w, y: r.y + anchor.y * r.h, w: (anchor.w ?? 0) * r.w, h: (anchor.h ?? 0) * r.h }
  }

  function onPointerUp(e: PointerEvent) {
    if (!gesture || gesture.id !== e.pointerId) return
    const g = gesture
    gesture = null
    ui.panning = false
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
    if (g.kind !== "comment") return
    const p = local(e)
    const end = screenToWorld(p.x, p.y)
    ui.band = null
    let anchor = anchorFor(g.start, g.area ? end : null)
    // A drag too thin to be an area becomes a point.
    if (anchor.w !== undefined && (anchor.w <= 0 || anchor.h! <= 0)) anchor = anchorFor(g.start, null)
    ui.draft = { anchor, text: "" }
  }

  function onPointerCancel(e: PointerEvent) {
    if (gesture?.id === e.pointerId) gesture = null
    ui.band = null
    ui.panning = false
  }

  function onPointerLeave() {
    ui.hoverImage = null
    doc.cursor(null)
  }

  // ---------- wheel ----------

  function onWheel(e: WheelEvent) {
    e.preventDefault()
    const p = local(e)
    if (e.ctrlKey || e.metaKey || prefs.scrollToZoom) {
      const pinch = e.ctrlKey && !e.metaKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 50
      const unit = e.deltaMode === 1 ? 16 : 1
      setCamera(scaleAt(view.camera, p.x, p.y, zoomFactor(e.deltaY * unit, pinch, prefs.invertZoom)))
      return
    }
    let dx = e.deltaX
    let dy = e.deltaY
    if (e.shiftKey && dx === 0) {
      dx = dy
      dy = 0
    }
    setCamera(wheelPan(view.camera, dx, dy, e.deltaMode))
  }

  // Safari pinch
  let gestureScale = 1
  function onGestureStart(e: Event) {
    e.preventDefault()
    gestureScale = 1
  }
  function onGestureChange(e: Event) {
    e.preventDefault()
    const ge = e as Event & { scale: number; clientX: number; clientY: number }
    const r = host.getBoundingClientRect()
    zoomAround(ge.scale / gestureScale, ge.clientX - r.left, ge.clientY - r.top)
    gestureScale = ge.scale
  }

  // ---------- keys ----------

  function typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      ui.draft = null
      ui.open = null
      return
    }
    if (typing(e)) return
    const mod = e.metaKey || e.ctrlKey
    if (e.code === "Space") {
      ui.space = true
      e.preventDefault()
    } else if (e.shiftKey && e.code === "Digit1") {
      e.preventDefault()
      fitAll()
    } else if ((e.shiftKey || mod) && e.code === "Digit0") {
      e.preventDefault()
      zoomTo(1)
    } else if ((mod && (e.key === "=" || e.key === "+")) || (!mod && (e.key === "+" || e.key === "="))) {
      e.preventDefault()
      zoomStep(1)
    } else if ((mod && e.key === "-") || (!mod && e.key === "-")) {
      e.preventDefault()
      zoomStep(-1)
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    if (e.code === "Space") ui.space = false
  }

  onMount(() => {
    let disposed = false
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    resize()
    Renderer.create(gpuCanvas).then((r) => {
      if (disposed) {
        if (typeof r !== "string") r.destroy()
        return
      }
      if (typeof r === "string") error = r
      else {
        renderer = r
        r.onChange = request
        request()
      }
    })
    const dprQuery = () => matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    let mq = dprQuery()
    const onDpr = () => {
      resize()
      mq.removeEventListener("change", onDpr)
      mq = dprQuery()
      mq.addEventListener("change", onDpr)
    }
    mq.addEventListener("change", onDpr)
    host.addEventListener("wheel", onWheel, { passive: false })
    host.addEventListener("gesturestart", onGestureStart)
    host.addEventListener("gesturechange", onGestureChange)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      disposed = true
      ro.disconnect()
      mq.removeEventListener("change", onDpr)
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      cancelAnimationFrame(raf)
      renderer?.destroy()
    }
  })
</script>

<div
  class="canvas"
  class:panning={ui.panning}
  class:grab={ui.space && !ui.panning}
  bind:this={host}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerCancel}
  onpointerleave={onPointerLeave}
  oncontextmenu={(e) => prefs.rightClickToPan && e.preventDefault()}
  onauxclick={(e) => e.button === 1 && e.preventDefault()}
  role="application"
>
  <canvas class="layer" bind:this={gpuCanvas}></canvas>
  <canvas class="layer" bind:this={labelCanvas}></canvas>
  <CommentLayer />
  <Cursors />
  {#if error}
    <div class="error">{error} Try a recent Chrome, Edge or Safari.</div>
  {/if}
</div>

<style>
  .canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    cursor: var(--comment-cursor);
    background: var(--canvas);
  }
  .canvas.grab {
    cursor: grab;
  }
  .canvas.panning {
    cursor: grabbing;
  }
  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .error {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    color: var(--text-2);
    font-size: 13px;
  }
</style>
