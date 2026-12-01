import type { DrawCommand, GpuBackend, RGBA, SlotUpload } from "./backend"
import { ATLAS_WGSL, FLAT_WGSL, GRID_WGSL, IMAGE_WGSL, MIP_WGSL, RECT_WGSL } from "./shaders"

const BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
}

const RECT_FLOATS = 14
const ATLAS_FLOATS = 8

type Page = {
  texture: GPUTexture
  bind: GPUBindGroup
  levels: GPUTextureView[]
  sources: GPUBindGroup[]
}

type Dedicated = {
  texture: GPUTexture
  bind: GPUBindGroup
}

export class WebGpuBackend implements GpuBackend<Page, Dedicated> {
  readonly kind = "webgpu" as const
  readonly maxTextureDim: number
  onLost: () => void = () => {}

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
  #lastPlaceholder: RGBA | null = null
  #rectBuffer: GPUBuffer | null = null
  #flatBuffer: GPUBuffer | null = null
  #atlasBuffer: GPUBuffer | null = null
  #imageBuffer: GPUBuffer | null = null

  static async create(canvas: HTMLCanvasElement): Promise<WebGpuBackend | null> {
    if (!navigator.gpu) return null
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })
      if (!adapter) return null
      const device = await adapter.requestDevice({
        requiredLimits: { maxTextureDimension2D: Math.min(16384, adapter.limits.maxTextureDimension2D) },
      })
      const context = canvas.getContext("webgpu")
      if (!context) {
        device.destroy()
        return null
      }
      return new WebGpuBackend(device, context)
    } catch {
      return null
    }
  }

  constructor(device: GPUDevice, context: GPUCanvasContext) {
    this.#device = device
    this.#context = context
    this.maxTextureDim = device.limits.maxTextureDimension2D
    this.#format = navigator.gpu.getPreferredCanvasFormat()
    context.configure({ device, format: this.#format, alphaMode: "opaque" })
    device.lost.then(() => this.onLost())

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
  }

  createPage(size: number, levels: number): Page {
    const device = this.#device
    const texture = device.createTexture({
      size: [size, size],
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

  destroyPage(page: Page) {
    page.texture.destroy()
  }

  uploadAtlasSlot(page: Page, x: number, y: number, slot: number, bitmap: ImageBitmap) {
    this.#device.queue.copyExternalImageToTexture(
      { source: bitmap },
      { texture: page.texture, origin: [x, y], premultipliedAlpha: true },
      [slot, slot],
    )
  }

  mipAtlasSlots(slotSize: number, levels: number, slots: SlotUpload<Page>[]) {
    if (!slots.length || levels <= 1) return
    const encoder = this.#device.createCommandEncoder()
    const byPage = new Map<Page, { x: number; y: number }[]>()
    for (const s of slots) {
      const list = byPage.get(s.page) ?? []
      list.push({ x: s.x, y: s.y })
      byPage.set(s.page, list)
    }
    for (const [page, list] of byPage) {
      for (let level = 1; level < levels; level++) {
        const size = slotSize >> level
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

  createDedicated(bitmap: ImageBitmap): { handle: Dedicated; bytes: number } {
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
    return { handle: { texture, bind }, bytes: Math.round(width * height * 4 * (4 / 3)) }
  }

  destroyDedicated(handle: Dedicated) {
    handle.texture.destroy()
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

  render(cmd: DrawCommand<Page, Dedicated>): number {
    const device = this.#device
    device.queue.writeBuffer(this.#view, 0, cmd.view.buffer, cmd.view.byteOffset, 64)
    if (cmd.placeholder !== this.#lastPlaceholder) {
      this.#lastPlaceholder = cmd.placeholder
      device.queue.writeBuffer(this.#flat, 0, new Float32Array(cmd.placeholder))
    }

    this.#rectBuffer = this.#upload(this.#rectBuffer, cmd.rects, cmd.rectCount * RECT_FLOATS)
    this.#flatBuffer = this.#upload(this.#flatBuffer, cmd.flats, cmd.flatCount * 4)
    this.#atlasBuffer = this.#upload(this.#atlasBuffer, cmd.atlasData, cmd.atlasCount * ATLAS_FLOATS)
    this.#imageBuffer = this.#upload(this.#imageBuffer, cmd.imageData, cmd.dedicatedDraws.length * 4)

    const encoder = device.createCommandEncoder()
    const [bgR, bgG, bgB] = cmd.background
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
    if (cmd.rectCount) {
      pass.setPipeline(this.#rectPipeline)
      pass.setVertexBuffer(0, this.#rectBuffer)
      pass.draw(6, cmd.rectCount)
      drawCalls++
    }
    if (cmd.flatCount) {
      pass.setPipeline(this.#flatPipeline)
      pass.setBindGroup(0, this.#flatBind)
      pass.setVertexBuffer(0, this.#flatBuffer)
      pass.draw(6, cmd.flatCount)
      pass.setBindGroup(0, this.#viewBind)
      drawCalls++
    }
    if (cmd.atlasCount) {
      pass.setPipeline(this.#atlasPipeline)
      pass.setVertexBuffer(0, this.#atlasBuffer)
      for (const batch of cmd.atlasBatches) {
        pass.setBindGroup(1, batch.page.bind)
        pass.draw(6, batch.count, 0, batch.first)
        drawCalls++
      }
    }
    if (cmd.dedicatedDraws.length) {
      pass.setPipeline(this.#imagePipeline)
      pass.setVertexBuffer(0, this.#imageBuffer)
      for (let k = 0; k < cmd.dedicatedDraws.length; k++) {
        pass.setBindGroup(1, cmd.dedicatedDraws[k]!.bind)
        pass.draw(6, 1, 0, k)
        drawCalls++
      }
    }
    if (cmd.grid) {
      pass.setPipeline(this.#gridPipeline)
      pass.draw(3)
      drawCalls++
    }
    pass.end()
    device.queue.submit([encoder.finish()])
    return drawCalls
  }

  destroy() {
    this.#rectBuffer?.destroy()
    this.#flatBuffer?.destroy()
    this.#atlasBuffer?.destroy()
    this.#imageBuffer?.destroy()
    this.#view.destroy()
    this.#flat.destroy()
    this.#device.destroy()
  }
}
