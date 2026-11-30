import { SQUARES, TIERS, tierFor } from "../../../shared/assets"
import { Atlas, nearest } from "./atlas"
import type { Camera } from "./camera"
import { assetHashes, type Scene } from "./scene"
import { ATLAS_WGSL, FLAT_WGSL, GRID_WGSL, IMAGE_WGSL, MIP_WGSL, RECT_WGSL } from "./shaders"

export type RGBA = [number, number, number, number]

export type Palette = {
  background: RGBA
  section: RGBA
  sectionStroke: RGBA
  placeholder: RGBA
  grid: RGBA
}

export type Frame = {
  camera: Camera
  dpr: number
  width: number
  height: number
  palette: Palette
  scene: Scene
  /** Indices into the scene of the images to consider this frame. */
  visible: Int32Array
  visibleCount: number
}

export type Stats = {
  visible: number
  atlas: number
  dedicated: number
  placeholders: number
  drawCalls: number
  pages: number
  textureMB: number
  loading: number
}

const BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
}

const RECT_FLOATS = 14
const ATLAS_FLOATS = 8
const PAGE = 2048
/**
 * Atlas levels: on-screen sizes (device pixels, longest side) up to `max` draw from `slot`-sized
 * squares. Bigger images get their own texture. Pages are made as needed, up to `pages`.
 */
const LEVELS = [
  { slot: SQUARES[0], max: 32, pages: 4, mip: false },
  { slot: SQUARES[1], max: 128, pages: 4, mip: true },
  { slot: SQUARES[2], max: 512, pages: 3, mip: true },
] as const
/** Up to this many visible images, prefer crisp aspect-preserving dedicated textures over square atlases. */
const DEDICATED_VISIBLE_LIMIT = 64
const CHOICE_PLACEHOLDER = -1
const CHOICE_DEDICATED = -2
const PAGE_SHIFT = 20
const SLOT_MASK = (1 << PAGE_SHIFT) - 1
const DEDICATED = LEVELS.length
const DEDICATED_BUDGET = 192 * 1024 * 1024
const BATCH = [96, 32, 8]
const MAX_BATCHES = 6
const MAX_DEDICATED_LOADS = 4

type Page = { texture: GPUTexture; bind: GPUBindGroup; levels: GPUTextureView[]; sources: GPUBindGroup[] }

type Dedicated = { tier: number; texture: GPUTexture; bind: GPUBindGroup; bytes: number; used: number }

/** Growable typed array helpers, so frames reuse their buffers. */
function grow<T extends Float32Array | Int32Array>(a: T, n: number, make: (n: number) => T): T {
  if (a.length >= n) return a
  return make(Math.max(n, a.length * 2))
}

export class Renderer {
  #device: GPUDevice
  #context: GPUCanvasContext
  #format: GPUTextureFormat
  #view: GPUBuffer
  #flat: GPUBuffer
  #viewBind: GPUBindGroup
  #flatBind: GPUBindGroup
  #rectPipeline: GPURenderPipeline
  #flatPipeline: GPURenderPipeline
  #atlasPipeline: GPURenderPipeline
  #imagePipeline: GPURenderPipeline
  #gridPipeline: GPURenderPipeline
  #mipPipeline: GPURenderPipeline
  #textureLayout: GPUBindGroupLayout
  #linear: GPUSampler

  #atlases: Atlas<Page>[]
  /** Per asset: the atlas slot at each level (-1 when absent). */
  #slots: Int32Array[] = LEVELS.map(() => new Int32Array(0))
  #dedicated: (Dedicated | undefined)[] = []
  #dedicatedBytes = 0
  /** Per asset bit flags, one bit per level plus one for the dedicated texture. */
  #loading = new Uint8Array(0)
  #failed = new Uint8Array(0)
  #hasFailed = false
  #failedClearAt = 0
  #lastPlaceholder: RGBA | null = null
  #epoch = 0
  #batches = 0
  #dedicatedLoads = 0
  #retryAt = 0

  // Per-frame scratch, reused.
  #viewData = new Float32Array(16)
  #rects = new Float32Array(1024)
  #flats = new Float32Array(1024)
  #atlasData = new Float32Array(1024)
  #imageData = new Float32Array(256)
  #choice = new Int32Array(1024)
  #pageCount = new Int32Array(16)
  #pageCursor = new Int32Array(16)
  #dedicatedDraws: Dedicated[] = []
  #wantAsset = new Int32Array(1024)
  #wantScene = new Int32Array(1024)
  #wantLevel = new Int32Array(1024)
  #wantTier = new Int32Array(1024)
  #wantDist = new Float32Array(1024)
  #dedicatedControllers = new Map<number, AbortController>()
  #wantedDedicated = new Set<number>()
  #prefetchBuf = new Int32Array(0)
  #lastPrefetchKey = ""
  #rectBuffer: GPUBuffer | null = null
  #flatBuffer: GPUBuffer | null = null
  #atlasBuffer: GPUBuffer | null = null
  #imageBuffer: GPUBuffer | null = null
  #frame = 0
  stats: Stats = { visible: 0, atlas: 0, dedicated: 0, placeholders: 0, drawCalls: 0, pages: 0, textureMB: 0, loading: 0 }
  onChange: () => void = () => {}
  lost = false

  static async create(canvas: HTMLCanvasElement): Promise<Renderer | string> {
    if (!navigator.gpu) return "This browser does not support WebGPU."
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })
    if (!adapter) return "No WebGPU adapter is available."
    const device = await adapter.requestDevice({
      requiredLimits: { maxTextureDimension2D: Math.min(16384, adapter.limits.maxTextureDimension2D) },
    })
    const context = canvas.getContext("webgpu")
    if (!context) return "Could not create a WebGPU canvas."
    return new Renderer(device, context)
  }

  constructor(device: GPUDevice, context: GPUCanvasContext) {
    this.#device = device
    this.#context = context
    this.#format = navigator.gpu.getPreferredCanvasFormat()
    context.configure({ device, format: this.#format, alphaMode: "opaque" })
    device.lost.then(() => {
      this.lost = true
      this.onChange()
    })

    this.#view = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    this.#flat = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
    const viewLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: both, buffer: {} }] })
    const flatLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: {} },
      ],
    })
    this.#viewBind = device.createBindGroup({ layout: viewLayout, entries: [{ binding: 0, resource: { buffer: this.#view } }] })
    this.#flatBind = device.createBindGroup({
      layout: flatLayout,
      entries: [
        { binding: 0, resource: { buffer: this.#view } },
        { binding: 1, resource: { buffer: this.#flat } },
      ],
    })
    this.#textureLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    })

    const target: GPUColorTargetState = { format: this.#format, blend: BLEND }
    const pipeline = (code: string, layouts: GPUBindGroupLayout[], buffers: GPUVertexBufferLayout[]) => {
      const module = device.createShaderModule({ code })
      return device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
        vertex: { module, entryPoint: "vs", buffers },
        fragment: { module, entryPoint: "fs", targets: [target] },
      })
    }
    const instance = (stride: number, formats: GPUVertexFormat[]): GPUVertexBufferLayout => {
      let offset = 0
      return {
        arrayStride: stride,
        stepMode: "instance",
        attributes: formats.map((format, i) => {
          const a = { shaderLocation: i, offset, format }
          offset += format === "float32x4" ? 16 : 8
          return a
        }),
      }
    }
    this.#rectPipeline = pipeline(RECT_WGSL, [viewLayout], [instance(RECT_FLOATS * 4, ["float32x4", "float32x4", "float32x4", "float32x2"])])
    this.#flatPipeline = pipeline(FLAT_WGSL, [flatLayout], [instance(16, ["float32x4"])])
    this.#atlasPipeline = pipeline(ATLAS_WGSL, [viewLayout, this.#textureLayout], [instance(ATLAS_FLOATS * 4, ["float32x4", "float32x4"])])
    this.#imagePipeline = pipeline(IMAGE_WGSL, [viewLayout, this.#textureLayout], [instance(16, ["float32x4"])])
    this.#gridPipeline = pipeline(GRID_WGSL, [viewLayout], [])

    const mipModule = device.createShaderModule({ code: MIP_WGSL })
    this.#mipPipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: mipModule, entryPoint: "vs" },
      fragment: { module: mipModule, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
    })

    this.#linear = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear" })

    this.#atlases = LEVELS.map(
      (l) => new Atlas(PAGE, l.slot, l.pages, l.mip, (levels) => this.#makePage(levels), (p) => p.texture.destroy()),
    )
  }

  #makePage(levels: number): Page {
    const device = this.#device
    const texture = device.createTexture({
      size: [PAGE, PAGE],
      format: "rgba8unorm",
      mipLevelCount: levels,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    const views = Array.from({ length: levels }, (_, level) => texture.createView({ baseMipLevel: level, mipLevelCount: 1 }))
    return {
      texture,
      bind: device.createBindGroup({
        layout: this.#textureLayout,
        entries: [
          { binding: 0, resource: texture.createView() },
          { binding: 1, resource: this.#linear },
        ],
      }),
      levels: views,
      sources: views.map((view) =>
        device.createBindGroup({ layout: this.#mipPipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: view }] }),
      ),
    }
  }

  #ensure(assets: number) {
    if (this.#loading.length >= assets) return
    const n = Math.max(assets, this.#loading.length * 2, 1024)
    this.#slots = this.#slots.map((old) => {
      const next = new Int32Array(n).fill(-1)
      next.set(old)
      return next
    })
    const loading = new Uint8Array(n)
    loading.set(this.#loading)
    this.#loading = loading
    const failed = new Uint8Array(n)
    failed.set(this.#failed)
    this.#failed = failed
  }

  draw(frame: Frame) {
    if (this.lost) return this.stats
    const device = this.#device
    const { camera, dpr, palette, scene, visible, visibleCount } = frame
    const frameNo = ++this.#frame
    this.#ensure(assetHashes.length)

    const scale = camera.scale * dpr
    const W = Math.max(1, Math.round(frame.width * dpr))
    const H = Math.max(1, Math.round(frame.height * dpr))
    const grid = camera.scale >= 8 ? 1 : 0
    const vd = this.#viewData
    vd[0] = W
    vd[1] = H
    vd[2] = camera.x * dpr
    vd[3] = camera.y * dpr
    vd[4] = scale
    vd[5] = dpr
    vd[6] = grid
    vd.set(palette.grid, 8)
    device.queue.writeBuffer(this.#view, 0, vd)
    if (palette.placeholder !== this.#lastPlaceholder) {
      this.#lastPlaceholder = palette.placeholder
      device.queue.writeBuffer(this.#flat, 0, new Float32Array(palette.placeholder))
    }
    if (this.#hasFailed && performance.now() > this.#failedClearAt) {
      this.#failed.fill(0)
      this.#hasFailed = false
    }

    // Sections.
    const vx0 = -camera.x / camera.scale
    const vy0 = -camera.y / camera.scale
    const vx1 = vx0 + frame.width / camera.scale
    const vy1 = vy0 + frame.height / camera.scale
    this.#rects = grow(this.#rects, scene.sectionCount * RECT_FLOATS, (n) => new Float32Array(n))
    const rects = this.#rects
    let rectCount = 0
    const sr = scene.sectionRects
    for (let i = 0; i < scene.sectionCount; i++) {
      const x = sr[i * 4]!
      const y = sr[i * 4 + 1]!
      const w = sr[i * 4 + 2]!
      const h = sr[i * 4 + 3]!
      if (x > vx1 || y > vy1 || x + w < vx0 || y + h < vy0) continue
      const o = rectCount++ * RECT_FLOATS
      rects[o] = x
      rects[o + 1] = y
      rects[o + 2] = w
      rects[o + 3] = h
      rects.set(palette.section, o + 4)
      rects.set(palette.sectionStroke, o + 8)
      rects[o + 12] = 6
      rects[o + 13] = 1
    }

    // Pick what each visible image draws from: an atlas slot, its own texture, or a placeholder.
    // choice: >= 0 is (page index across all atlases) << 20 | slot index within the atlas, -1 placeholder, -2 dedicated.
    this.#choice = grow(this.#choice, visibleCount, (n) => new Int32Array(n))
    this.#flats = grow(this.#flats, visibleCount * 4, (n) => new Float32Array(n))
    const want = Math.min(visibleCount, 1 << 16)
    this.#wantAsset = grow(this.#wantAsset, want, (n) => new Int32Array(n))
    this.#wantScene = grow(this.#wantScene, want, (n) => new Int32Array(n))
    this.#wantLevel = grow(this.#wantLevel, want, (n) => new Int32Array(n))
    this.#wantTier = grow(this.#wantTier, want, (n) => new Int32Array(n))
    this.#wantDist = grow(this.#wantDist, want, (n) => new Float32Array(n))
    this.#wantedDedicated.clear()
    const choice = this.#choice
    const flats = this.#flats
    const atlases = this.#atlases
    const pageBase: number[] = []
    let totalPages = 0
    for (const a of atlases) {
      pageBase.push(totalPages)
      totalPages += a.pages.length
    }
    this.#pageCount = grow(this.#pageCount, totalPages, (n) => new Int32Array(n))
    const pageCount = this.#pageCount
    pageCount.fill(0, 0, totalPages)
    const dedicatedDraws = this.#dedicatedDraws
    dedicatedDraws.length = 0
    const slots = this.#slots
    const loading = this.#loading
    const failed = this.#failed
    const r = scene.rects
    const maxDim = device.limits.maxTextureDimension2D
    const cx = frame.width / 2
    const cy = frame.height / 2
    let flatCount = 0
    let atlasCount = 0
    let wantCount = 0

    for (let k = 0; k < visibleCount; k++) {
      const i = visible[k]!
      const o = i * 4
      const sw = r[o + 2]! * scale
      const sh = r[o + 3]! * scale
      const size = Math.max(sw, sh)
      const asset = scene.assets[i]!
      const preferDedicated = visibleCount <= DEDICATED_VISIBLE_LIMIT
      let level: number = DEDICATED
      const atlasLevels = preferDedicated ? LEVELS.length - 1 : LEVELS.length
      for (let l = 0; l < atlasLevels; l++) {
        if (size <= LEVELS[l]!.max) {
          level = l
          break
        }
      }
      let tier = 0
      let has = false
      if (level === DEDICATED) {
        tier = Math.min(tierFor(scene.widths[i]!, sw), maxDim)
        const d = this.#dedicated[asset]
        has = !!d && d.tier >= tier
        if (!has) this.#wantedDedicated.add(asset)
      } else has = slots[level]![asset]! >= 0
      if (!has && size >= 2 && !((loading[asset]! | failed[asset]!) & (1 << level)) && wantCount < want) {
        const atlas = atlases[level]
        if (!atlas || atlas.fullUntil <= frameNo) {
          this.#wantAsset[wantCount] = asset
          this.#wantScene[wantCount] = i
          this.#wantLevel[wantCount] = level
          this.#wantTier[wantCount] = tier
          const dx = (r[o]! + r[o + 2]! / 2) * camera.scale + camera.x - cx
          const dy = (r[o + 1]! + r[o + 3]! / 2) * camera.scale + camera.y - cy
          this.#wantDist[wantCount++] = dx * dx + dy * dy
        }
      }

      // Best available source: the wanted one, else the sharpest other one we have.
      let picked = CHOICE_PLACEHOLDER
      if (level === DEDICATED || preferDedicated || (level === LEVELS.length - 1 && !has)) {
        const d = this.#dedicated[asset]
        if (d) {
          d.used = frameNo
          dedicatedDraws.push(d)
          picked = CHOICE_DEDICATED
        }
      }
      if (picked === CHOICE_PLACEHOLDER) {
        const from = level === DEDICATED ? LEVELS.length - 1 : level
        for (let l = from; l >= 0 && picked === CHOICE_PLACEHOLDER; l--) picked = this.#pick(l, asset, frameNo, pageBase)
        for (let l = from + 1; l < LEVELS.length && picked === CHOICE_PLACEHOLDER; l++) picked = this.#pick(l, asset, frameNo, pageBase)
        if (picked === CHOICE_PLACEHOLDER) {
          const d = this.#dedicated[asset]
          if (d) {
            d.used = frameNo
            dedicatedDraws.push(d)
            picked = CHOICE_DEDICATED
          }
        }
      }
      choice[k] = picked
      if (picked >= 0) {
        pageCount[picked >> PAGE_SHIFT]!++
        atlasCount++
      } else if (picked === CHOICE_PLACEHOLDER) {
        const f = flatCount++ * 4
        flats[f] = r[o]!
        flats[f + 1] = r[o + 1]!
        flats[f + 2] = r[o + 2]!
        flats[f + 3] = r[o + 3]!
      }
    }

    // Atlas instances grouped by page, one draw per page.
    this.#pageCursor = grow(this.#pageCursor, totalPages, (n) => new Int32Array(n))
    const cursor = this.#pageCursor
    let acc = 0
    for (let p = 0; p < totalPages; p++) {
      cursor[p] = acc
      acc += pageCount[p]!
    }
    this.#atlasData = grow(this.#atlasData, atlasCount * ATLAS_FLOATS, (n) => new Float32Array(n))
    this.#imageData = grow(this.#imageData, dedicatedDraws.length * 4, (n) => new Float32Array(n))
    const ad = this.#atlasData
    const id = this.#imageData
    let dedicatedIndex = 0
    for (let k = 0; k < visibleCount; k++) {
      const c = choice[k]!
      if (c === CHOICE_PLACEHOLDER) continue
      const o = visible[k]! * 4
      if (c === CHOICE_DEDICATED) {
        const d = dedicatedIndex++ * 4
        id[d] = r[o]!
        id[d + 1] = r[o + 1]!
        id[d + 2] = r[o + 2]!
        id[d + 3] = r[o + 3]!
        continue
      }
      const page = c >> PAGE_SHIFT
      let l = 0
      while (l + 1 < atlases.length && pageBase[l + 1]! <= page) l++
      const atlas = atlases[l]!
      const local = (page - pageBase[l]!) * atlas.perPage + (c & SLOT_MASK)
      const at = atlas.origin(local)
      const a = cursor[page]!++ * ATLAS_FLOATS
      ad[a] = r[o]!
      ad[a + 1] = r[o + 1]!
      ad[a + 2] = r[o + 2]!
      ad[a + 3] = r[o + 3]!
      ad[a + 4] = at.x / PAGE
      ad[a + 5] = at.y / PAGE
      ad[a + 6] = atlas.slot / PAGE
      ad[a + 7] = atlas.levels > 1 ? atlas.slot : -atlas.slot
    }

    this.#rectBuffer = this.#upload(this.#rectBuffer, rects, rectCount * RECT_FLOATS)
    this.#flatBuffer = this.#upload(this.#flatBuffer, flats, flatCount * 4)
    this.#atlasBuffer = this.#upload(this.#atlasBuffer, ad, atlasCount * ATLAS_FLOATS)
    this.#imageBuffer = this.#upload(this.#imageBuffer, id, dedicatedDraws.length * 4)

    const encoder = device.createCommandEncoder()
    const [bgR, bgG, bgB] = palette.background
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.#context.getCurrentTexture().createView(),
          clearValue: { r: bgR, g: bgG, b: bgB, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    })
    let drawCalls = 0
    pass.setBindGroup(0, this.#viewBind)
    if (rectCount) {
      pass.setPipeline(this.#rectPipeline)
      pass.setVertexBuffer(0, this.#rectBuffer)
      pass.draw(6, rectCount)
      drawCalls++
    }
    if (flatCount) {
      pass.setPipeline(this.#flatPipeline)
      pass.setBindGroup(0, this.#flatBind)
      pass.setVertexBuffer(0, this.#flatBuffer)
      pass.draw(6, flatCount)
      pass.setBindGroup(0, this.#viewBind)
      drawCalls++
    }
    if (atlasCount) {
      pass.setPipeline(this.#atlasPipeline)
      pass.setVertexBuffer(0, this.#atlasBuffer)
      let first = 0
      for (let l = 0; l < atlases.length; l++) {
        const atlas = atlases[l]!
        for (let p = 0; p < atlas.pages.length; p++) {
          const n = pageCount[pageBase[l]! + p]!
          if (!n) continue
          pass.setBindGroup(1, atlas.pages[p]!.bind)
          pass.draw(6, n, 0, first)
          first += n
          drawCalls++
        }
      }
    }
    if (dedicatedDraws.length) {
      pass.setPipeline(this.#imagePipeline)
      pass.setVertexBuffer(0, this.#imageBuffer)
      for (let k = 0; k < dedicatedDraws.length; k++) {
        pass.setBindGroup(1, dedicatedDraws[k]!.bind)
        pass.draw(6, 1, 0, k)
        drawCalls++
      }
    }
    if (grid) {
      pass.setPipeline(this.#gridPipeline)
      pass.draw(3)
      drawCalls++
    }
    pass.end()
    device.queue.submit([encoder.finish()])

    // Cancel in-flight full-res loads for images that have left the viewport or zoomed out.
    if (this.#dedicatedControllers.size) {
      for (const [asset, ac] of this.#dedicatedControllers) {
        if (!this.#wantedDedicated.has(asset)) {
          ac.abort()
          this.#dedicatedControllers.delete(asset)
        }
      }
    }
    if (wantCount) this.#schedule(scene, wantCount)
    else if (this.#batches === 0) this.#prefetch(scene, vx0, vy0, vx1, vy1, scale)
    if (this.#dedicatedBytes > DEDICATED_BUDGET) this.#evictDedicated()

    const s = this.stats
    s.visible = visibleCount
    s.atlas = atlasCount
    s.dedicated = dedicatedDraws.length
    s.placeholders = flatCount
    s.drawCalls = drawCalls
    s.pages = totalPages
    s.textureMB = Math.round((atlases.reduce((n, a) => n + a.bytes, 0) + this.#dedicatedBytes) / 1048576)
    s.loading = this.#batches + this.#dedicatedLoads
    return s
  }

  /** Atlas page/slot for an asset at a level, marking it used, or -1. */
  #pick(level: number, asset: number, frameNo: number, pageBase: number[]) {
    const slot = this.#slots[level]![asset]!
    if (slot < 0) return CHOICE_PLACEHOLDER
    const atlas = this.#atlases[level]!
    atlas.used[slot] = frameNo
    return ((pageBase[level]! + Math.floor(slot / atlas.perPage)) << PAGE_SHIFT) | slot % atlas.perPage
  }

  #upload(buffer: GPUBuffer | null, data: Float32Array, floats: number) {
    if (floats === 0) return buffer
    const bytes = floats * 4
    if (!buffer || buffer.size < bytes) {
      buffer?.destroy()
      buffer = this.#device.createBuffer({
        size: Math.max(1024, 2 ** Math.ceil(Math.log2(bytes))),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      })
    }
    this.#device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, bytes)
    return buffer
  }

  /** Starts loads for the wanted images nearest the middle of the screen, using fixed scene chunks so URLs hit the HTTP cache. */
  #schedule(scene: Scene, wantCount: number) {
    const now = performance.now()
    if (now < this.#retryAt) return
    let batchesLeft = MAX_BATCHES - this.#batches
    let dedicatedLeft = MAX_DEDICATED_LOADS - this.#dedicatedLoads
    if (batchesLeft <= 0 && dedicatedLeft <= 0) return
    const take = Math.min(wantCount, Math.max(0, batchesLeft) * BATCH[0]! + Math.max(0, dedicatedLeft))
    const order = nearest(this.#wantDist, wantCount, take)
    const loading = this.#loading
    const seenChunks = new Set<number>()
    for (const k of order) {
      const asset = this.#wantAsset[k]!
      const level = this.#wantLevel[k]!
      const bit = 1 << level
      if (loading[asset]! & bit) continue
      if (level === DEDICATED) {
        if (dedicatedLeft <= 0) continue
        dedicatedLeft--
        loading[asset]! |= bit
        const tier = this.#wantTier[k]!
        const full = tier >= scene.widths[this.#wantScene[k]!]! || tier > TIERS[TIERS.length - 1]!
        void this.#loadDedicated(asset, tier, full)
        continue
      }
      if (batchesLeft <= 0) continue
      const chunk = Math.floor(this.#wantScene[k]! / BATCH[level]!)
      const key = (chunk << 3) | level
      if (seenChunks.has(key)) continue
      seenChunks.add(key)
      if (this.#loadChunk(scene, level, chunk)) batchesLeft--
    }
  }

  /**
   * When everything on screen is loaded, quietly warm up to two atlas chunks in a half-viewport halo
   * around the screen so panning reveals images instead of placeholders.
   */
  #prefetch(scene: Scene, vx0: number, vy0: number, vx1: number, vy1: number, scale: number) {
    const now = performance.now()
    if (now < this.#retryAt || !scene.count) return
    const vw = vx1 - vx0
    const vh = vy1 - vy0
    if (vw <= 0 || vh <= 0) return
    const key = `${Math.floor(vx0 / (vw * 0.5))}|${Math.floor(vy0 / (vh * 0.5))}|${Math.round(Math.log2(scale) * 4)}|${scene.count}`
    if (key === this.#lastPrefetchKey) return
    this.#lastPrefetchKey = key
    if (this.#prefetchBuf.length < scene.count) this.#prefetchBuf = new Int32Array(scene.count)
    const count = scene.query(vx0 - vw * 0.5, vy0 - vh * 0.5, vx1 + vw * 0.5, vy1 + vh * 0.5, this.#prefetchBuf)
    const r = scene.rects
    const slots = this.#slots
    const loading = this.#loading
    const failed = this.#failed
    const seenChunks = new Set<number>()
    let started = 0
    for (let k = 0; k < count && started < 2; k++) {
      const i = this.#prefetchBuf[k]!
      const o = i * 4
      const size = Math.max(r[o + 2]! * scale, r[o + 3]! * scale)
      if (size < 2) continue
      let level = -1
      for (let l = 0; l < LEVELS.length; l++) {
        if (size <= LEVELS[l]!.max) {
          level = l
          break
        }
      }
      if (level < 0 || this.#atlases[level]!.fullUntil > this.#frame) continue
      const asset = scene.assets[i]!
      if (slots[level]![asset]! >= 0 || ((loading[asset]! | failed[asset]!) & (1 << level))) continue
      const chunk = Math.floor(i / BATCH[level]!)
      const ckey = (chunk << 3) | level
      if (seenChunks.has(ckey)) continue
      seenChunks.add(ckey)
      if (this.#loadChunk(scene, level, chunk)) started++
    }
  }

  /** Requests one fixed slice of the scene at an atlas level so its URL is identical across reloads. */
  #loadChunk(scene: Scene, level: number, chunk: number): boolean {
    const size = BATCH[level]!
    const start = chunk * size
    const end = Math.min(scene.count, start + size)
    const assets: number[] = []
    const marked: number[] = []
    const seen = new Set<number>()
    const bit = 1 << level
    const slots = this.#slots[level]!
    const loading = this.#loading
    const failed = this.#failed
    for (let i = start; i < end; i++) {
      const a = scene.assets[i]!
      if (seen.has(a)) continue
      seen.add(a)
      assets.push(a)
      if (slots[a]! < 0 && !((loading[a]! | failed[a]!) & bit)) marked.push(a)
    }
    if (!marked.length) return false
    for (const a of marked) loading[a]! |= bit
    void this.#loadBatch(level, assets, marked)
    return true
  }

  async #loadBatch(level: number, assets: number[], marked: number[]) {
    this.#batches++
    const epoch = this.#epoch
    const atlas = this.#atlases[level]!
    const bit = 1 << level
    try {
      const res = await fetch(`/thumbs/${atlas.slot}?h=${assets.map((a) => assetHashes[a]).join(",")}`)
      if (!res.ok) throw new Error(`${res.status}`)
      const buf = await res.arrayBuffer()
      const head = new Uint32Array(buf, 0, 1 + assets.length)
      let offset = head.byteLength
      const bitmaps = await Promise.all(
        assets.map((asset, i) => {
          const length = head[i + 1]!
          const start = offset
          offset += length
          if (!length || this.#slots[level]![asset]! >= 0) return null
          return createImageBitmap(new Blob([new Uint8Array(buf, start, length)]), {
            premultiplyAlpha: "premultiply",
            colorSpaceConversion: "none",
          }).catch(() => null)
        }),
      )
      if (this.lost || epoch !== this.#epoch) {
        for (const b of bitmaps) b?.close()
        return
      }
      const placed: number[] = []
      bitmaps.forEach((bitmap, i) => {
        const asset = assets[i]!
        if (!bitmap) {
          if (this.#slots[level]![asset]! < 0) this.#markFailed(asset, bit)
          return
        }
        if (bitmap.width !== atlas.slot || bitmap.height !== atlas.slot) {
          bitmap.close()
          this.#markFailed(asset, bit)
          return
        }
        if (this.#slots[level]![asset]! < 0) {
          const slot = atlas.alloc(this.#frame, (evicted) => (this.#slots[level]![evicted] = -1))
          if (slot < 0) atlas.fullUntil = this.#frame + 120
          else {
            const at = atlas.origin(slot)
            this.#device.queue.copyExternalImageToTexture(
              { source: bitmap },
              { texture: atlas.pages[at.page]!.texture, origin: [at.x, at.y], premultipliedAlpha: true },
              [atlas.slot, atlas.slot],
            )
            atlas.owner[slot] = asset
            atlas.used[slot] = this.#frame
            this.#slots[level]![asset] = slot
            placed.push(slot)
          }
        }
        bitmap.close()
      })
      if (placed.length && atlas.levels > 1) this.#mipSlots(atlas, placed)
    } catch (error) {
      console.warn("Could not load thumbnails", error)
      this.#retryAt = performance.now() + 1000
    } finally {
      if (epoch === this.#epoch) for (const a of marked) this.#loading[a]! &= ~bit
      this.#batches--
      this.onChange()
    }
  }

  /** Fills the smaller mip levels of just the given slots. */
  #mipSlots(atlas: Atlas<Page>, slots: number[]) {
    const encoder = this.#device.createCommandEncoder()
    const byPage = new Map<number, { x: number; y: number }[]>()
    for (const slot of slots) {
      const at = atlas.origin(slot)
      const list = byPage.get(at.page) ?? []
      list.push(at)
      byPage.set(at.page, list)
    }
    for (const [p, list] of byPage) {
      const page = atlas.pages[p]!
      for (let level = 1; level < atlas.levels; level++) {
        const size = atlas.slot >> level
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: page.levels[level]!, loadOp: "load", storeOp: "store" }],
        })
        pass.setPipeline(this.#mipPipeline)
        pass.setBindGroup(0, page.sources[level - 1]!)
        for (const at of list) {
          const x = at.x >> level
          const y = at.y >> level
          pass.setViewport(x, y, size, size, 0, 1)
          pass.setScissorRect(x, y, size, size)
          pass.draw(3)
        }
        pass.end()
      }
    }
    this.#device.queue.submit([encoder.finish()])
  }

  async #loadDedicated(asset: number, tier: number, full: boolean) {
    this.#dedicatedLoads++
    const epoch = this.#epoch
    const bit = 1 << DEDICATED
    const ac = new AbortController()
    this.#dedicatedControllers.set(asset, ac)
    try {
      const url = full ? `/assets/${assetHashes[asset]}` : `/assets/${assetHashes[asset]}?w=${tier}`
      const res = await fetch(url, { signal: ac.signal })
      if (!res.ok) throw new Error(`${res.status}`)
      const blob = await res.blob()
      if (ac.signal.aborted || this.lost || epoch !== this.#epoch) return
      let bitmap = await createImageBitmap(blob, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" })
      const max = this.#device.limits.maxTextureDimension2D
      if (bitmap.width > max || bitmap.height > max) {
        const k = max / Math.max(bitmap.width, bitmap.height)
        const resized = await createImageBitmap(bitmap, {
          resizeWidth: Math.floor(bitmap.width * k),
          resizeHeight: Math.floor(bitmap.height * k),
          resizeQuality: "high",
        })
        bitmap.close()
        bitmap = resized
      }
      if (ac.signal.aborted || this.lost || epoch !== this.#epoch) {
        bitmap.close()
        return
      }
      const entry = this.#texture(bitmap, tier)
      bitmap.close()
      const old = this.#dedicated[asset]
      if (old) {
        if (old.tier >= entry.tier) {
          entry.texture.destroy()
          return
        }
        old.texture.destroy()
        this.#dedicatedBytes -= old.bytes
      }
      entry.used = this.#frame
      this.#dedicated[asset] = entry
      this.#dedicatedBytes += entry.bytes
    } catch (error) {
      if (!ac.signal.aborted) {
        console.warn("Could not load image", assetHashes[asset], error)
        if (epoch === this.#epoch) this.#markFailed(asset, bit)
      }
    } finally {
      if (this.#dedicatedControllers.get(asset) === ac) this.#dedicatedControllers.delete(asset)
      if (epoch === this.#epoch) this.#loading[asset]! &= ~bit
      this.#dedicatedLoads--
      this.onChange()
    }
  }

  #markFailed(asset: number, bit: number) {
    this.#failed[asset]! |= bit
    if (!this.#hasFailed) {
      this.#hasFailed = true
      this.#failedClearAt = performance.now() + 15000
    }
  }

  #texture(bitmap: ImageBitmap, tier: number): Dedicated {
    const device = this.#device
    const { width, height } = bitmap
    const mips = Math.floor(Math.log2(Math.max(width, height))) + 1
    const texture = device.createTexture({
      size: [width, height],
      format: "rgba8unorm",
      mipLevelCount: mips,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    device.queue.copyExternalImageToTexture({ source: bitmap }, { texture, premultipliedAlpha: true }, [width, height])
    if (mips > 1) {
      const encoder = device.createCommandEncoder()
      const layout = this.#mipPipeline.getBindGroupLayout(0)
      for (let level = 1; level < mips; level++) {
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: "clear", storeOp: "store" },
          ],
        })
        pass.setPipeline(this.#mipPipeline)
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout,
            entries: [{ binding: 0, resource: texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) }],
          }),
        )
        pass.draw(3)
        pass.end()
      }
      device.queue.submit([encoder.finish()])
    }
    const bind = device.createBindGroup({
      layout: this.#textureLayout,
      entries: [
        { binding: 0, resource: texture.createView() },
        { binding: 1, resource: this.#linear },
      ],
    })
    return { tier, texture, bind, bytes: Math.round(width * height * 4 * (4 / 3)), used: 0 }
  }

  #evictDedicated() {
    const stale: number[] = []
    this.#dedicated.forEach((d, asset) => d && d.used < this.#frame && stale.push(asset))
    stale.sort((a, b) => this.#dedicated[a]!.used - this.#dedicated[b]!.used)
    for (const asset of stale) {
      if (this.#dedicatedBytes <= DEDICATED_BUDGET * 0.8) break
      const d = this.#dedicated[asset]!
      d.texture.destroy()
      this.#dedicatedBytes -= d.bytes
      this.#dedicated[asset] = undefined
    }
  }

  get busy() {
    return this.#batches + this.#dedicatedLoads > 0
  }

  /** Release all cached textures and atlas pages (e.g. when switching files). */
  reset() {
    this.#epoch++
    for (const ac of this.#dedicatedControllers.values()) ac.abort()
    this.#dedicatedControllers.clear()
    this.#lastPrefetchKey = ""
    for (const d of this.#dedicated) d?.texture.destroy()
    this.#dedicated.length = 0
    this.#dedicatedBytes = 0
    for (const a of this.#atlases) a.clear()
    for (const s of this.#slots) s.fill(-1)
    this.#loading.fill(0)
    this.#failed.fill(0)
    this.#hasFailed = false
  }

  destroy() {
    this.reset()
    this.#device.destroy()
  }
}
