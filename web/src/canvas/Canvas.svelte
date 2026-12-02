<script lang="ts">
  import { onMount } from "svelte"
  import { anchorRect, type Rect } from "../../../shared/layout"
  import type { Anchor } from "../../../shared/types"
  import CommentLayer from "../comments/CommentLayer.svelte"
  import Cursors from "../comments/Cursors.svelte"
  import { doc } from "../lib/doc.svelte"
  import { prefs, theme } from "../lib/prefs.svelte"
  import { ui } from "../lib/ui.svelte"
  import { computeVelocity, pinchCamera, type Point, type VelocitySample, wheelPan, zoomFactor, scaleAt } from "./camera"
  import { drawLabels, type LabelPalette } from "./labels"
  import PerfHud from "./PerfHud.svelte"
  import { perf, recordFrame } from "./perf.svelte"
  import { Renderer, type Palette } from "./renderer"
  import { Scene } from "./scene"
  import { coast, fitAll, minZoom, screenToWorld, setCamera, stopCoast, view, zoomAround, zoomStep, zoomTo } from "./view.svelte"

  let host: HTMLDivElement
  let gpuCanvas: HTMLCanvasElement
  let labelCanvas: HTMLCanvasElement
  let renderer: Renderer | null = null
  let error = $state<string | null>(null)
  let dpr = $state(window.devicePixelRatio || 1)
  let raf = 0

  const LIGHT: Palette = {
    background: [238 / 255, 238 / 255, 238 / 255, 1],
    section: [1, 1, 1, 1],
    sectionStroke: [0, 0, 0, 0.08],
    placeholder: [0.91, 0.91, 0.91, 1],
    grid: [0.5, 0.5, 0.5, 0.22],
  }
  const DARK: Palette = {
    background: [26 / 255, 26 / 255, 26 / 255, 1],
    section: [36 / 255, 36 / 255, 36 / 255, 1],
    sectionStroke: [1, 1, 1, 0.08],
    placeholder: [0.22, 0.22, 0.22, 1],
    grid: [0.5, 0.5, 0.5, 0.22],
  }
  const LIGHT_LABELS: LabelPalette = {
    chip: "#ffffff",
    chipStroke: "rgba(0, 0, 0, 0.08)",
    chipText: "#000000",
    title: "rgba(0, 0, 0, 0.5)",
    titleActive: "#258fed",
    accent: "#258fed",
  }
  const DARK_LABELS: LabelPalette = {
    chip: "#363636",
    chipText: "#ffffff",
    title: "#8c8c8c",
    titleActive: "#7cc4f8",
    accent: "#2e8ef3",
  }

  let dirtyGpu = true
  let dirtyLabels = true
  let dirtyQuery = true

  function request(gpu = true, labels = true, query = gpu) {
    if (gpu) dirtyGpu = true
    if (labels) dirtyLabels = true
    if (query) dirtyQuery = true
    if (!raf) raf = requestAnimationFrame(frame)
  }

  let scene: Scene | null = null
  let sceneVersion = -1
  let visible = new Int32Array(0)
  let visibleCount = 0
  let labelCtx: CanvasRenderingContext2D | null = null
  let cssCamera = ""

  /** Flat arrays and a spatial index over the document, rebuilt only when it changes. */
  function currentScene() {
    if (!scene || sceneVersion !== doc.version) {
      scene = new Scene(doc.layout, doc.images, doc.sections)
      sceneVersion = doc.version
      if (visible.length < scene.count) visible = new Int32Array(scene.count)
      dirtyQuery = true
    }
    return scene
  }

  function frame() {
    raf = 0
    const start = performance.now()
    const drawGpu = dirtyGpu
    const drawLbl = dirtyLabels
    const doQuery = dirtyQuery
    dirtyGpu = false
    dirtyLabels = false
    dirtyQuery = false

    const s = currentScene()
    const camera = view.camera
    const dark = theme.dark
    const width = view.width
    const height = view.height
    if (doQuery) {
      // One query for both layers, with room for titles that sit above images just off screen.
      const margin = 40 / camera.scale
      const x0 = -camera.x / camera.scale
      const y0 = -camera.y / camera.scale
      visibleCount = s.query(x0 - margin, y0 - margin, x0 + width / camera.scale + margin, y0 + height / camera.scale + margin, visible)
    }
    const stats = drawGpu
      ? renderer?.draw({ camera, dpr, width, height, palette: dark ? DARK : LIGHT, scene: s, visible, visibleCount })
      : renderer?.stats
    if (drawLbl) {
      labelCtx ??= labelCanvas.getContext("2d")
      if (labelCtx) {
        drawLabels(labelCtx, {
          camera,
          dpr,
          width,
          height,
          palette: dark ? DARK_LABELS : LIGHT_LABELS,
          scene: s,
          visible,
          visibleCount,
          hover: ui.hoverImage ? (s.indexOf(ui.hoverImage) ?? -1) : -1,
        })
      }
    }
    // DOM overlays (comments, cursors) place themselves from these, so panning touches no Svelte state.
    const css = `${camera.x}|${camera.y}|${camera.scale}`
    if (css !== cssCamera) {
      cssCamera = css
      host.style.setProperty("--cx", `${camera.x}px`)
      host.style.setProperty("--cy", `${camera.y}px`)
      host.style.setProperty("--s", `${camera.scale}`)
    }
    recordFrame(performance.now() - start, s.count, stats)
  }

  $effect(() => {
    // Redraw both layers when the view, document or theme changes.
    void view.camera
    void view.width
    void view.height
    void doc.version
    void theme.dark
    void dpr
    request(true, true, true)
  })

  $effect(() => {
    // Hover outline lives on the 2D label layer only, so don't re-run WebGPU.
    void ui.hoverImage
    request(false, true, false)
  })

  // Invisible <img> proxy over the hovered image so right-click gets the browser's native image
  // menu ("Copy Image", "Save Image As…", etc.) without mounting DOM nodes for the whole canvas.
  // While an OS context menu is open (contextLock), also mount proxies for other visible images so
  // right-clicking another image without first dismissing the open menu hits its <img> directly.
  const PROXY_DELAY_MS = 60
  const CONTEXT_PROXY_LIMIT = 24
  const loadedAssets = new Set<string>()
  let proxyId = $state<string | null>(null)
  let contextIds = $state.raw<string[]>([])
  let proxyTimer: ReturnType<typeof setTimeout> | null = null
  let contextLock = false

  function clearProxyTimer() {
    if (proxyTimer) {
      clearTimeout(proxyTimer)
      proxyTimer = null
    }
  }

  function unlockContext() {
    contextLock = false
    if (contextIds.length) contextIds = []
  }

  function isProxy(target: EventTarget | null): target is HTMLImageElement {
    return target instanceof HTMLImageElement && target.classList.contains("proxy-image")
  }

  function visibleImageIds(around: Point, limit = CONTEXT_PROXY_LIMIT): string[] {
    const s = currentScene()
    const { x, y, scale } = view.camera
    const x0 = -x / scale
    const y0 = -y / scale
    const out = new Int32Array(s.count)
    const n = s.query(x0, y0, x0 + view.width / scale, y0 + view.height / scale, out)
    const items: { id: string; d: number }[] = []
    const r = s.rects
    for (let k = 0; k < n; k++) {
      const i = out[k]!
      const cx = r[i * 4]! + r[i * 4 + 2]! / 2
      const cy = r[i * 4 + 1]! + r[i * 4 + 3]! / 2
      items.push({ id: s.ids[i]!, d: (cx - around.x) ** 2 + (cy - around.y) ** 2 })
    }
    if (items.length > limit) items.sort((a, b) => a.d - b.d)
    return items.slice(0, limit).map((item) => item.id)
  }

  $effect(() => {
    const id = ui.hoverImage
    clearProxyTimer()
    if (!id || prefs.rightClickToPan) {
      proxyId = null
      return
    }
    const image = doc.images.get(id)
    if (!image) {
      proxyId = null
      return
    }
    if (loadedAssets.has(image.asset) || contextLock || proxyId === id) {
      proxyId = id
      return
    }
    proxyId = null
    proxyTimer = setTimeout(() => {
      proxyTimer = null
      if (ui.hoverImage === id) proxyId = id
    }, PROXY_DELAY_MS)
    return clearProxyTimer
  })

  const proxies = $derived.by(() => {
    void doc.version
    if (prefs.rightClickToPan || ui.panning || ui.space || ui.band) return []
    const ids = new Set<string>()
    if (proxyId) ids.add(proxyId)
    for (const id of contextIds) ids.add(id)
    if (!ids.size) return []
    const out: { id: string; asset: string; title: string; rect: Rect }[] = []
    for (const id of [...ids].sort()) {
      const image = doc.images.get(id)
      const rect = doc.layout.images.get(id)
      if (image && rect) out.push({ id, asset: image.asset, title: image.title, rect })
    }
    return out
  })

  let lastFile: string | null = null
  $effect(() => {
    const file = doc.fileId ?? doc.shareToken
    if (renderer) renderer.shareToken = doc.shareToken
    if (lastFile && file !== lastFile) {
      renderer?.reset()
      unlockContext()
      ui.hoverImage = null
      proxyId = null
    }
    lastFile = file
  })

  // Keep drawing every frame while the HUD's continuous mode is on, to measure.
  $effect(() => {
    if (!perf.continuous) return
    let id = requestAnimationFrame(function loop() {
      dirtyGpu = true
      dirtyLabels = true
      dirtyQuery = true
      frame()
      id = requestAnimationFrame(loop)
    })
    return () => cancelAnimationFrame(id)
  })

  let hostRect = { left: 0, top: 0 }

  function syncViewport() {
    view.viewportHeight = window.visualViewport?.height ?? view.height
  }

  function resize() {
    const rect = host.getBoundingClientRect()
    hostRect = { left: rect.left, top: rect.top }
    view.width = rect.width
    view.height = rect.height
    syncViewport()
    dpr = window.devicePixelRatio || 1
    for (const c of [gpuCanvas, labelCanvas]) {
      c.width = Math.max(1, Math.round(rect.width * dpr))
      c.height = Math.max(1, Math.round(rect.height * dpr))
    }
    request()
  }

  // ---------- hit testing ----------

  function imageAt(x: number, y: number): { id: string; rect: Rect } | null {
    const s = currentScene()
    const i = s.hit(x, y)
    if (i < 0) return null
    const r = s.rects
    return { id: s.ids[i]!, rect: { x: r[i * 4]!, y: r[i * 4 + 1]!, w: r[i * 4 + 2]!, h: r[i * 4 + 3]! } }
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

  const TOUCH_DRAG_SLOP = 8
  const TOUCH_HOLD_MS = 320

  type Gesture =
    | { kind: "pan"; id: number; lastX: number; lastY: number }
    | { kind: "comment"; id: number; start: Point; sx: number; sy: number; area: boolean }
    | {
        kind: "touch-pending"
        id: number
        startX: number
        startY: number
        lastX: number
        lastY: number
        worldStart: Point
        samples: VelocitySample[]
        wasCoasting: boolean
      }
    | { kind: "touch-pan"; id: number; lastX: number; lastY: number; samples: VelocitySample[] }
    | { kind: "touch-area"; id: number; worldStart: Point; startX: number; startY: number; dragged: boolean }
    | { kind: "pinch"; prevMid: Point; prevDist: number }

  let gesture: Gesture | null = null
  const touches = new Map<number, Point>()
  let holdTimer: ReturnType<typeof setTimeout> | null = null
  let lastCursor = 0

  function clearHold() {
    if (holdTimer) {
      clearTimeout(holdTimer)
      holdTimer = null
    }
  }

  function pinchMetrics(): { mid: Point; dist: number } {
    const iter = touches.values()
    const a = iter.next().value!
    const b = iter.next().value!
    return {
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      dist: Math.hypot(b.x - a.x, b.y - a.y),
    }
  }

  function pushSample(samples: VelocitySample[], x: number, y: number, t: number) {
    samples.push({ x, y, t })
    while (samples.length > 2 && t - samples[0]!.t > 120) samples.shift()
  }

  function handoffSingleTouch() {
    const entry = touches.entries().next().value
    if (!entry) {
      gesture = null
      ui.panning = false
      return
    }
    const [remId, remPos] = entry
    gesture = {
      kind: "touch-pan",
      id: remId,
      lastX: remPos.x + hostRect.left,
      lastY: remPos.y + hostRect.top,
      samples: [],
    }
    ui.panning = true
  }

  function capture(id: number) {
    try {
      host.setPointerCapture(id)
    } catch {}
  }

  // Cached by resize(): reading layout here would force a synchronous layout on every pointer event.
  function local(e: PointerEvent | WheelEvent | MouseEvent) {
    return { x: e.clientX - hostRect.left, y: e.clientY - hostRect.top }
  }

  function onPointerDown(e: PointerEvent) {
    if (e.target !== host && e.target !== labelCanvas && !isProxy(e.target)) {
      unlockContext()
      return
    }
    const p = local(e)
    if (e.pointerType === "touch") {
      unlockContext()
      e.preventDefault()
      touches.set(e.pointerId, p)
      capture(e.pointerId)
      if (touches.size === 1) {
        clearHold()
        ui.areaReady = null
        ui.band = null
        const wasCoasting = stopCoast()
        const hadOverlay = !!ui.open || !!ui.draft
        const worldStart = screenToWorld(p.x, p.y)
        gesture = {
          kind: "touch-pending",
          id: e.pointerId,
          startX: p.x,
          startY: p.y,
          lastX: e.clientX,
          lastY: e.clientY,
          worldStart,
          samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
          wasCoasting,
        }
        if (!wasCoasting && !hadOverlay) {
          const id = e.pointerId
          holdTimer = setTimeout(() => {
            holdTimer = null
            if (gesture?.kind === "touch-pending" && gesture.id === id) {
              gesture = {
                kind: "touch-area",
                id,
                worldStart: gesture.worldStart,
                startX: gesture.startX,
                startY: gesture.startY,
                dragged: false,
              }
              ui.areaReady = gesture.worldStart
              navigator.vibrate?.(12)
            }
          }, TOUCH_HOLD_MS)
        }
      } else if (touches.size === 2) {
        clearHold()
        stopCoast()
        ui.areaReady = null
        ui.band = null
        ui.panning = false
        const { mid, dist } = pinchMetrics()
        gesture = { kind: "pinch", prevMid: mid, prevDist: dist }
      }
      return
    }
    const pan = e.button === 1 || (e.button === 0 && ui.space) || (e.button === 2 && prefs.rightClickToPan)
    if (pan) {
      unlockContext()
      e.preventDefault()
      gesture = { kind: "pan", id: e.pointerId, lastX: e.clientX, lastY: e.clientY }
      ui.panning = true
      capture(e.pointerId)
      return
    }
    const contextClick = e.button === 2 || (e.button === 0 && e.ctrlKey)
    if (contextClick) {
      if (!prefs.rightClickToPan) {
        const world = screenToWorld(p.x, p.y)
        const hit = imageAt(world.x, world.y)?.id ?? null
        ui.hoverImage = hit
        clearProxyTimer()
        if (hit) {
          proxyId = hit
        } else {
          unlockContext()
          proxyId = null
        }
      }
      return
    }
    unlockContext()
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
      return
    }
    gesture = { kind: "comment", id: e.pointerId, start: screenToWorld(p.x, p.y), sx: p.x, sy: p.y, area: false }
    capture(e.pointerId)
  }

  function onPointerMove(e: PointerEvent) {
    const p = local(e)
    if (e.pointerType === "touch") {
      if (!touches.has(e.pointerId)) return
      touches.set(e.pointerId, p)
      if (gesture?.kind === "pinch") {
        if (touches.size >= 2) {
          const { mid, dist } = pinchMetrics()
          setCamera(pinchCamera(view.camera, gesture.prevMid, mid, gesture.prevDist, dist, minZoom()))
          gesture.prevMid = mid
          gesture.prevDist = dist
        }
        return
      }
      if (gesture?.kind === "touch-pending" && gesture.id === e.pointerId) {
        pushSample(gesture.samples, e.clientX, e.clientY, e.timeStamp)
        if (Math.hypot(p.x - gesture.startX, p.y - gesture.startY) > TOUCH_DRAG_SLOP) {
          clearHold()
          const dx = e.clientX - gesture.lastX
          const dy = e.clientY - gesture.lastY
          gesture = {
            kind: "touch-pan",
            id: e.pointerId,
            lastX: e.clientX,
            lastY: e.clientY,
            samples: gesture.samples,
          }
          ui.panning = true
          setCamera({ ...view.camera, x: view.camera.x + dx, y: view.camera.y + dy })
        }
        return
      }
      if (gesture?.kind === "touch-pan" && gesture.id === e.pointerId) {
        const dx = e.clientX - gesture.lastX
        const dy = e.clientY - gesture.lastY
        gesture.lastX = e.clientX
        gesture.lastY = e.clientY
        pushSample(gesture.samples, e.clientX, e.clientY, e.timeStamp)
        setCamera({ ...view.camera, x: view.camera.x + dx, y: view.camera.y + dy })
        return
      }
      if (gesture?.kind === "touch-area" && gesture.id === e.pointerId) {
        const world = screenToWorld(p.x, p.y)
        if (!gesture.dragged && Math.hypot(p.x - gesture.startX, p.y - gesture.startY) > 4) {
          gesture.dragged = true
          ui.areaReady = null
        }
        if (gesture.dragged) {
          const a = anchorFor(gesture.worldStart, world)
          ui.band = anchorRect(a, doc.layout.images)
        }
        return
      }
      return
    }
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
        ui.band = anchorRect(a, doc.layout.images)
      }
      return
    }
    if (!e.buttons) {
      unlockContext()
      const hover = imageAt(world.x, world.y)?.id ?? null
      if (hover !== ui.hoverImage) ui.hoverImage = hover
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerType === "touch") {
      touches.delete(e.pointerId)
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
      if (gesture?.kind === "pinch") {
        if (touches.size >= 2) {
          const { mid, dist } = pinchMetrics()
          gesture.prevMid = mid
          gesture.prevDist = dist
        } else {
          handoffSingleTouch()
        }
        return
      }
      if (!gesture || !("id" in gesture) || gesture.id !== e.pointerId) return
      const g = gesture
      gesture = null
      clearHold()
      ui.panning = false
      ui.areaReady = null
      if (g.kind === "touch-pan") {
        const { vx, vy } = computeVelocity(g.samples, e.timeStamp)
        if (vx !== 0 || vy !== 0) coast(vx, vy)
        return
      }
      if (g.kind === "touch-pending") {
        if (g.wasCoasting) return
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
          return
        }
        ui.draft = { anchor: anchorFor(g.worldStart, null), text: "" }
        return
      }
      if (g.kind === "touch-area") {
        ui.band = null
        const p = local(e)
        const end = screenToWorld(p.x, p.y)
        let anchor = anchorFor(g.worldStart, g.dragged ? end : null)
        if (anchor.w !== undefined && (anchor.w <= 0 || anchor.h! <= 0)) anchor = anchorFor(g.worldStart, null)
        ui.draft = { anchor, text: "" }
      }
      return
    }
    if (!gesture || !("id" in gesture) || gesture.id !== e.pointerId) return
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
    if (e.pointerType === "touch") {
      touches.delete(e.pointerId)
      clearHold()
      if (touches.size === 0) {
        gesture = null
        ui.band = null
        ui.areaReady = null
        ui.panning = false
      } else if (touches.size === 1 && gesture?.kind === "pinch") {
        handoffSingleTouch()
      }
      return
    }
    if (gesture && "id" in gesture && gesture.id === e.pointerId) gesture = null
    ui.band = null
    ui.panning = false
  }

  function onPointerLeave() {
    doc.cursor(null)
    // Keep the proxy <img> mounted if the pointer left the page into an open OS context menu.
    if (!contextLock) ui.hoverImage = null
  }

  function onContextMenu(e: MouseEvent) {
    if (prefs.rightClickToPan || touches.size > 0) {
      e.preventDefault()
      return
    }
    const p = local(e)
    const world = screenToWorld(p.x, p.y)
    const hit = imageAt(world.x, world.y)?.id ?? null
    ui.hoverImage = hit
    if (hit && isProxy(e.target)) {
      contextLock = true
      proxyId = hit
      contextIds = visibleImageIds(world)
    } else {
      unlockContext()
    }
  }

  // ---------- wheel ----------

  // Same as Runic: ctrl (pinch), cmd or scroll-to-zoom zooms at the cursor, anything else pans.
  function onWheel(e: WheelEvent) {
    e.preventDefault()
    unlockContext()
    const p = local(e)
    if (e.ctrlKey || e.metaKey || prefs.scrollToZoom) {
      setCamera(scaleAt(view.camera, p.x, p.y, zoomFactor(e.deltaY, e.ctrlKey, prefs.invertZoom), minZoom()))
    } else {
      setCamera(wheelPan(view.camera, e.deltaX, e.deltaY, e.deltaMode))
    }
    const world = screenToWorld(p.x, p.y)
    const hover = imageAt(world.x, world.y)?.id ?? null
    if (hover !== ui.hoverImage) ui.hoverImage = hover
  }

  // Desktop Safari trackpad pinch (mobile Safari touch pinch is handled via Pointer Events above).
  let gestureScale = 1
  function onGestureStart(e: Event) {
    e.preventDefault()
    gestureScale = 1
  }
  function onGestureChange(e: Event) {
    e.preventDefault()
    if (touches.size > 0) return
    const ge = e as Event & { scale: number; clientX: number; clientY: number }
    zoomAround(ge.scale / gestureScale, ge.clientX - hostRect.left, ge.clientY - hostRect.top)
    gestureScale = ge.scale
  }

  // ---------- keys ----------

  function typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      unlockContext()
      ui.draft = null
      ui.open = null
      return
    }
    if (typing(e)) return
    const mod = e.metaKey || e.ctrlKey
    if (e.code === "Space") {
      ui.space = true
      e.preventDefault()
    } else if (e.shiftKey && e.code === "KeyP" && !mod) {
      perf.show = !perf.show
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
        r.shareToken = doc.shareToken
        r.onChange = () => request(true, false, false)
        request(true, true, true)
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
    window.visualViewport?.addEventListener("resize", syncViewport)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      disposed = true
      clearHold()
      clearProxyTimer()
      ro.disconnect()
      mq.removeEventListener("change", onDpr)
      window.visualViewport?.removeEventListener("resize", syncViewport)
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
  oncontextmenu={onContextMenu}
  onauxclick={(e) => e.button === 1 && e.preventDefault()}
  role="application"
>
  <canvas class="layer" bind:this={gpuCanvas}></canvas>
  <canvas class="layer" bind:this={labelCanvas}></canvas>
  {#each proxies as item (`${item.id}:${item.asset}`)}
    <img
      class="proxy-image"
      src={doc.shareToken ? `/assets/${item.asset}?share=${encodeURIComponent(doc.shareToken)}` : `/assets/${item.asset}`}
      alt={item.title}
      data-image-id={item.id}
      data-asset={item.asset}
      draggable="false"
      decoding="async"
      aria-hidden="true"
      style:--wx={item.rect.x}
      style:--wy={item.rect.y}
      style:--ww={item.rect.w}
      style:--wh={item.rect.h}
      onload={(e) => {
        const asset = e.currentTarget.getAttribute("data-asset")
        if (!asset) return
        if (loadedAssets.size > 512) loadedAssets.clear()
        loadedAssets.add(asset)
      }}
    />
  {/each}
  <CommentLayer />
  <Cursors />
  {#if perf.show}
    <PerfHud />
  {/if}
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
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    cursor: var(--canvas-cursor);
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
  .proxy-image {
    position: absolute;
    --x0: max(0px, calc(var(--wx) * var(--s) * 1px + var(--cx)));
    --y0: max(0px, calc(var(--wy) * var(--s) * 1px + var(--cy)));
    --x1: min(100%, calc((var(--wx) + var(--ww)) * var(--s) * 1px + var(--cx)));
    --y1: min(100%, calc((var(--wy) + var(--wh)) * var(--s) * 1px + var(--cy)));
    left: var(--x0);
    top: var(--y0);
    width: max(0px, calc(var(--x1) - var(--x0)));
    height: max(0px, calc(var(--y1) - var(--y0)));
    opacity: 0.001;
    pointer-events: auto;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-user-drag: none;
    cursor: inherit;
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
