import type { Rect } from "../../../shared/layout"
import type { Camera } from "./camera"

export type RGBA = [number, number, number, number]

export type Palette = {
  background: RGBA
  section: RGBA
  sectionStroke: RGBA
  placeholder: RGBA
  grid: RGBA
}

export type FrameImage = { id: string; rect: Rect; asset: string; width: number; height: number }

export type Frame = {
  camera: Camera
  dpr: number
  width: number
  height: number
  palette: Palette
  sections: Rect[]
  images: FrameImage[]
}

const VIEW_WGSL = /* wgsl */ `
struct View {
  size: vec2f,
  offset: vec2f,
  scale: f32,
  dpr: f32,
  grid: f32,
  _pad: f32,
  gridColor: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;

fn toClip(p: vec2f) -> vec4f {
  return vec4f(p.x / view.size.x * 2.0 - 1.0, 1.0 - p.y / view.size.y * 2.0, 0.0, 1.0);
}

const CORNERS = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));
`

const RECT_WGSL = VIEW_WGSL + /* wgsl */ `
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) local: vec2f,
  @location(1) half: vec2f,
  @location(2) fill: vec4f,
  @location(3) stroke: vec4f,
  @location(4) params: vec2f,
}

@vertex fn vs(
  @builtin(vertex_index) vi: u32,
  @location(0) rect: vec4f,
  @location(1) fill: vec4f,
  @location(2) stroke: vec4f,
  @location(3) params: vec2f,
) -> VOut {
  let c = CORNERS[vi];
  let p0 = rect.xy * view.scale + view.offset;
  let half = rect.zw * view.scale * 0.5;
  let local = (c * 2.0 - 1.0) * (half + vec2f(1.0));
  var out: VOut;
  out.pos = toClip(p0 + half + local);
  out.local = local;
  out.half = half;
  out.fill = fill;
  out.stroke = stroke;
  out.params = params * view.dpr;
  return out;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let r = min(in.params.x, min(in.half.x, in.half.y));
  let q = abs(in.local) - in.half + vec2f(r);
  let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  let coverage = clamp(0.5 - d, 0.0, 1.0);
  var color = in.fill;
  if (in.params.y > 0.0) {
    let inner = clamp(0.5 - (d + in.params.y), 0.0, 1.0);
    color = mix(in.stroke, in.fill, inner);
  }
  return vec4f(color.rgb * color.a, color.a) * coverage;
}
`

const IMAGE_WGSL = VIEW_WGSL + /* wgsl */ `
@group(1) @binding(0) var tex: texture_2d<f32>;
@group(1) @binding(1) var samp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) rect: vec4f) -> VOut {
  let c = CORNERS[vi];
  let p0 = round(rect.xy * view.scale + view.offset);
  let p1 = round((rect.xy + rect.zw) * view.scale + view.offset);
  var out: VOut;
  out.pos = toClip(mix(p0, max(p1, p0 + vec2f(1.0)), c));
  out.uv = c;
  return out;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  return textureSample(tex, samp, in.uv);
}
`

const GRID_WGSL = VIEW_WGSL + /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
  return vec4f(p[vi], 0.0, 1.0);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let world = (pos.xy - view.offset) / view.scale;
  let f = fract(world);
  let dist = min(f, vec2f(1.0) - f) * view.scale;
  let line = select(0.0, 1.0, min(dist.x, dist.y) < 0.5 * view.dpr);
  let a = view.gridColor.a * line * view.grid;
  return vec4f(view.gridColor.rgb * a, a);
}
`

const MIP_WGSL = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let p = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
  var out: VOut;
  out.pos = vec4f(p[vi], 0.0, 1.0);
  out.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return out;
}
@fragment fn fs(in: VOut) -> @location(0) vec4f { return textureSample(src, samp, in.uv); }
`

const BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
}

const RECT_FLOATS = 14
const TEXTURE_BUDGET = 768 * 1024 * 1024
const MAX_LOADS = 6

/** Server keeps 256px and 1024px copies next to the original. */
export function tierFor(width: number, want: number) {
  if (want <= 256 && width > 256) return 256
  if (want <= 1024 && width > 1024) return 1024
  return width
}

type Entry = {
  tier: number
  texture: GPUTexture
  bind: GPUBindGroup
  bytes: number
  used: number
}

export class Renderer {
  #device: GPUDevice
  #context: GPUCanvasContext
  #format: GPUTextureFormat
  #view: GPUBuffer
  #viewBind: GPUBindGroup
  #rectPipeline: GPURenderPipeline
  #imagePipeline: GPURenderPipeline
  #gridPipeline: GPURenderPipeline
  #mipPipeline: GPURenderPipeline
  #imageLayout: GPUBindGroupLayout
  #sampler: GPUSampler
  #mipSampler: GPUSampler
  #rectBuffer: GPUBuffer | null = null
  #imageBuffer: GPUBuffer | null = null
  #entries = new Map<string, Entry>()
  #loading = new Map<string, number>()
  #failed = new Set<string>()
  #bytes = 0
  #frame = 0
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
    const viewLayout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }],
    })
    this.#viewBind = device.createBindGroup({ layout: viewLayout, entries: [{ binding: 0, resource: { buffer: this.#view } }] })
    this.#imageLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    })

    const target: GPUColorTargetState = { format: this.#format, blend: BLEND }
    const rectModule = device.createShaderModule({ code: RECT_WGSL })
    this.#rectPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [viewLayout] }),
      vertex: {
        module: rectModule,
        entryPoint: "vs",
        buffers: [
          {
            arrayStride: RECT_FLOATS * 4,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x4" },
              { shaderLocation: 1, offset: 16, format: "float32x4" },
              { shaderLocation: 2, offset: 32, format: "float32x4" },
              { shaderLocation: 3, offset: 48, format: "float32x2" },
            ],
          },
        ],
      },
      fragment: { module: rectModule, entryPoint: "fs", targets: [target] },
    })

    const imageModule = device.createShaderModule({ code: IMAGE_WGSL })
    this.#imagePipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [viewLayout, this.#imageLayout] }),
      vertex: {
        module: imageModule,
        entryPoint: "vs",
        buffers: [{ arrayStride: 16, stepMode: "instance", attributes: [{ shaderLocation: 0, offset: 0, format: "float32x4" }] }],
      },
      fragment: { module: imageModule, entryPoint: "fs", targets: [target] },
    })

    const gridModule = device.createShaderModule({ code: GRID_WGSL })
    this.#gridPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [viewLayout] }),
      vertex: { module: gridModule, entryPoint: "vs" },
      fragment: { module: gridModule, entryPoint: "fs", targets: [target] },
    })

    const mipModule = device.createShaderModule({ code: MIP_WGSL })
    this.#mipPipeline = device.createRenderPipeline({
      layout: "auto",
      vertex: { module: mipModule, entryPoint: "vs" },
      fragment: { module: mipModule, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
    })

    // Hard pixels when magnified, mipmapped when minified.
    this.#sampler = device.createSampler({ magFilter: "nearest", minFilter: "linear", mipmapFilter: "linear" })
    this.#mipSampler = device.createSampler({ magFilter: "linear", minFilter: "linear" })
  }

  draw(frame: Frame) {
    if (this.lost) return
    const device = this.#device
    const { camera, dpr, palette } = frame
    this.#frame++
    const scale = camera.scale * dpr
    const W = Math.max(1, Math.round(frame.width * dpr))
    const H = Math.max(1, Math.round(frame.height * dpr))
    const grid = camera.scale >= 8 ? 1 : 0
    device.queue.writeBuffer(
      this.#view,
      0,
      new Float32Array([W, H, camera.x * dpr, camera.y * dpr, scale, dpr, grid, 0, ...palette.grid]),
    )

    const visible = {
      x: -camera.x / camera.scale,
      y: -camera.y / camera.scale,
      w: frame.width / camera.scale,
      h: frame.height / camera.scale,
    }
    const inView = (r: Rect) =>
      r.x < visible.x + visible.w && r.x + r.w > visible.x && r.y < visible.y + visible.h && r.y + r.h > visible.y

    const rects: number[] = []
    const pushRect = (r: Rect, fill: RGBA, stroke: RGBA, radius: number, strokeWidth: number) =>
      rects.push(r.x, r.y, r.w, r.h, ...fill, ...stroke, radius, strokeWidth)

    for (const r of frame.sections) if (inView(r)) pushRect(r, palette.section, palette.sectionStroke, 6, 1)

    const draws: { entry: Entry; rect: Rect }[] = []
    const wanted: { asset: string; tier: number; size: number }[] = []
    for (const image of frame.images) {
      const r = image.rect
      if (!inView(r)) continue
      const px = r.w * scale
      if (px < 2) {
        pushRect(r, palette.placeholder, palette.placeholder, 0, 0)
        continue
      }
      const maxDim = device.limits.maxTextureDimension2D
      const tier = Math.min(tierFor(image.width, px), maxDim)
      const entry = this.#entries.get(image.asset)
      if (entry) entry.used = this.#frame
      if (!entry || entry.tier < tier) {
        if (!this.#failed.has(image.asset)) wanted.push({ asset: image.asset, tier, size: px })
      }
      if (entry) draws.push({ entry, rect: r })
      else pushRect(r, palette.placeholder, palette.placeholder, 0, 0)
    }

    this.#rectBuffer = this.#upload(this.#rectBuffer, new Float32Array(rects))
    const imageData = new Float32Array(draws.length * 4)
    draws.forEach((d, i) => imageData.set([d.rect.x, d.rect.y, d.rect.w, d.rect.h], i * 4))
    this.#imageBuffer = this.#upload(this.#imageBuffer, imageData)

    const encoder = device.createCommandEncoder()
    const [r, g, b] = palette.background
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: this.#context.getCurrentTexture().createView(), clearValue: { r, g, b, a: 1 }, loadOp: "clear", storeOp: "store" },
      ],
    })
    pass.setBindGroup(0, this.#viewBind)
    if (rects.length) {
      pass.setPipeline(this.#rectPipeline)
      pass.setVertexBuffer(0, this.#rectBuffer)
      pass.draw(6, rects.length / RECT_FLOATS)
    }
    if (draws.length) {
      pass.setPipeline(this.#imagePipeline)
      pass.setVertexBuffer(0, this.#imageBuffer)
      draws.forEach((d, i) => {
        pass.setBindGroup(1, d.entry.bind)
        pass.draw(6, 1, 0, i)
      })
    }
    if (grid) {
      pass.setPipeline(this.#gridPipeline)
      pass.draw(3)
    }
    pass.end()
    device.queue.submit([encoder.finish()])

    wanted.sort((a, b) => b.size - a.size)
    for (const w of wanted) {
      if (this.#loading.size >= MAX_LOADS) break
      if (this.#loading.has(w.asset)) continue
      void this.#load(w.asset, w.tier)
    }
    this.#evict()
  }

  #upload(buffer: GPUBuffer | null, data: Float32Array<ArrayBuffer>) {
    if (data.byteLength === 0) return buffer
    if (!buffer || buffer.size < data.byteLength) {
      buffer?.destroy()
      buffer = this.#device.createBuffer({
        size: Math.max(1024, 2 ** Math.ceil(Math.log2(data.byteLength))),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      })
    }
    this.#device.queue.writeBuffer(buffer, 0, data)
    return buffer
  }

  async #load(asset: string, tier: number) {
    this.#loading.set(asset, tier)
    try {
      const res = await fetch(`/assets/${asset}?w=${tier}`)
      if (!res.ok) throw new Error(`${res.status}`)
      const blob = await res.blob()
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
      if (this.lost) return
      const entry = this.#upload2d(bitmap)
      bitmap.close()
      const old = this.#entries.get(asset)
      if (old) {
        if (old.tier >= entry.tier) {
          entry.texture.destroy()
          return
        }
        old.texture.destroy()
        this.#bytes -= old.bytes
      }
      entry.tier = tier
      entry.used = this.#frame
      this.#entries.set(asset, entry)
      this.#bytes += entry.bytes
      this.onChange()
    } catch (error) {
      console.warn("Could not load image", asset, error)
      this.#failed.add(asset)
    } finally {
      this.#loading.delete(asset)
      this.onChange()
    }
  }

  #upload2d(bitmap: ImageBitmap): Entry {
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
      for (let level = 1; level < mips; level++) {
        const bind = device.createBindGroup({
          layout: this.#mipPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) },
            { binding: 1, resource: this.#mipSampler },
          ],
        })
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: "clear", storeOp: "store" },
          ],
        })
        pass.setPipeline(this.#mipPipeline)
        pass.setBindGroup(0, bind)
        pass.draw(3)
        pass.end()
      }
      device.queue.submit([encoder.finish()])
    }
    const bind = device.createBindGroup({
      layout: this.#imageLayout,
      entries: [
        { binding: 0, resource: texture.createView() },
        { binding: 1, resource: this.#sampler },
      ],
    })
    return { tier: 0, texture, bind, bytes: Math.round(width * height * 4 * 1.34), used: 0 }
  }

  #evict() {
    if (this.#bytes <= TEXTURE_BUDGET) return
    const stale = [...this.#entries.entries()].filter(([, e]) => e.used < this.#frame).sort((a, b) => a[1].used - b[1].used)
    for (const [asset, entry] of stale) {
      if (this.#bytes <= TEXTURE_BUDGET * 0.8) break
      entry.texture.destroy()
      this.#bytes -= entry.bytes
      this.#entries.delete(asset)
    }
  }

  get busy() {
    return this.#loading.size > 0
  }

  destroy() {
    for (const e of this.#entries.values()) e.texture.destroy()
    this.#entries.clear()
    this.#device.destroy()
  }
}
