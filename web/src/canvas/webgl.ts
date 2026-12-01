import type { DrawCommand, GpuBackend, SlotUpload } from "./backend"

const RECT_FLOATS = 14
const ATLAS_FLOATS = 8

type GlPage = {
  texture: WebGLTexture
  size: number
  levels: number
}

type GlDedicated = {
  texture: WebGLTexture
  maxLod: number
}

const VIEW_GLSL = `
layout(std140) uniform View {
  vec2 u_size;
  vec2 u_offset;
  float u_scale;
  float u_dpr;
  float u_grid;
  float u_pad;
  vec4 u_gridColor;
};
vec4 toClip(vec2 p) {
  return vec4(p.x / u_size.x * 2.0 - 1.0, 1.0 - p.y / u_size.y * 2.0, 0.0, 1.0);
}
const vec2 CORNERS[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
);
`

const RECT_VS = `#version 300 es
precision highp float;
${VIEW_GLSL}
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_fill;
layout(location = 2) in vec4 a_stroke;
layout(location = 3) in vec2 a_params;
out vec2 v_local;
out vec2 v_half;
out vec4 v_fill;
out vec4 v_stroke;
out vec2 v_params;
void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 p0 = a_rect.xy * u_scale + u_offset;
  vec2 halfSize = a_rect.zw * u_scale * 0.5;
  vec2 local = (c * 2.0 - 1.0) * (halfSize + vec2(1.0));
  gl_Position = toClip(p0 + halfSize + local);
  v_local = local;
  v_half = halfSize;
  v_fill = a_fill;
  v_stroke = a_stroke;
  v_params = a_params * u_dpr;
}
`

const RECT_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_half;
in vec4 v_fill;
in vec4 v_stroke;
in vec2 v_params;
out vec4 fragColor;
void main() {
  float r = min(v_params.x, min(v_half.x, v_half.y));
  vec2 q = abs(v_local) - v_half + vec2(r);
  float d = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
  float coverage = clamp(0.5 - d, 0.0, 1.0);
  vec4 color = v_fill;
  if (v_params.y > 0.0) {
    float inner = clamp(0.5 - (d + v_params.y), 0.0, 1.0);
    color = mix(v_stroke, v_fill, inner);
  }
  fragColor = vec4(color.rgb * color.a, color.a) * coverage;
}
`

const FLAT_VS = `#version 300 es
precision highp float;
${VIEW_GLSL}
layout(location = 0) in vec4 a_rect;
void main() {
  vec2 p0 = round(a_rect.xy * u_scale + u_offset);
  vec2 p1 = max(round((a_rect.xy + a_rect.zw) * u_scale + u_offset), p0 + vec2(1.0));
  gl_Position = toClip(mix(p0, p1, CORNERS[gl_VertexID]));
}
`

const FLAT_FS = `#version 300 es
precision highp float;
uniform vec4 u_flat;
out vec4 fragColor;
void main() {
  fragColor = vec4(u_flat.rgb * u_flat.a, u_flat.a);
}
`

const ATLAS_VS = `#version 300 es
precision highp float;
${VIEW_GLSL}
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_slot;
out vec2 v_uv;
flat out vec4 v_box;
flat out float v_lod;
flat out vec2 v_spread;
void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 p0 = round(a_rect.xy * u_scale + u_offset);
  vec2 p1 = max(round((a_rect.xy + a_rect.zw) * u_scale + u_offset), p0 + vec2(1.0));
  vec2 px = p1 - p0;
  float texels = abs(a_slot.w);
  float base = a_slot.w > 0.0 ? clamp(floor(log2(min(texels / px.x, texels / px.y))), 0.0, log2(texels)) : 0.0;
  float mipScale = exp2(base);
  float inset = 0.5 * mipScale * a_slot.z / texels;
  vec2 mipTexelUV = vec2(mipScale * a_slot.z / texels);
  vec2 pixelUV = vec2(a_slot.z) / px;
  gl_Position = toClip(mix(p0, p1, c));
  v_uv = a_slot.xy + c * a_slot.z;
  v_box = vec4(a_slot.xy + vec2(inset), a_slot.xy + vec2(a_slot.z - inset));
  v_lod = base;
  v_spread = max(vec2(0.0), (pixelUV - mipTexelUV) * 0.5);
}
`

const ATLAS_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
in vec2 v_uv;
flat in vec4 v_box;
flat in float v_lod;
flat in vec2 v_spread;
out vec4 fragColor;
void main() {
  vec2 d = v_spread;
  vec2 b0 = v_box.xy;
  vec2 b1 = v_box.zw;
  if (d.x == 0.0 && d.y == 0.0) {
    fragColor = textureLod(u_tex, clamp(v_uv, b0, b1), v_lod);
    return;
  }
  fragColor = (
    textureLod(u_tex, clamp(v_uv + vec2(-d.x, -d.y), b0, b1), v_lod) +
    textureLod(u_tex, clamp(v_uv + vec2( d.x, -d.y), b0, b1), v_lod) +
    textureLod(u_tex, clamp(v_uv + vec2(-d.x,  d.y), b0, b1), v_lod) +
    textureLod(u_tex, clamp(v_uv + vec2( d.x,  d.y), b0, b1), v_lod)
  ) * 0.25;
}
`

const IMAGE_VS = `#version 300 es
precision highp float;
${VIEW_GLSL}
uniform vec4 u_rect;
out vec2 v_uv;
flat out vec2 v_px;
void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 p0 = round(u_rect.xy * u_scale + u_offset);
  vec2 p1 = max(round((u_rect.xy + u_rect.zw) * u_scale + u_offset), p0 + vec2(1.0));
  gl_Position = toClip(mix(p0, p1, c));
  v_uv = c;
  v_px = p1 - p0;
}
`

const IMAGE_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform float u_maxLod;
in vec2 v_uv;
flat in vec2 v_px;
out vec4 fragColor;
void main() {
  ivec2 dim0 = textureSize(u_tex, 0);
  vec2 texSize = vec2(dim0);
  vec2 ratio = texSize / v_px;
  float rMax = max(ratio.x, ratio.y);
  if (rMax <= 1.001) {
    ivec2 coord = clamp(ivec2(floor(v_uv * texSize)), ivec2(0), dim0 - 1);
    fragColor = texelFetch(u_tex, coord, 0);
    return;
  }
  float base = clamp(floor(log2(rMax)), 0.0, u_maxLod);
  vec2 mipTexelUV = 1.0 / vec2(textureSize(u_tex, int(base)));
  vec2 pixelUV = 1.0 / v_px;
  vec2 d = max(vec2(0.0), (pixelUV - mipTexelUV) * 0.5);
  fragColor = (
    textureLod(u_tex, v_uv + vec2(-d.x, -d.y), base) +
    textureLod(u_tex, v_uv + vec2( d.x, -d.y), base) +
    textureLod(u_tex, v_uv + vec2(-d.x,  d.y), base) +
    textureLod(u_tex, v_uv + vec2( d.x,  d.y), base)
  ) * 0.25;
}
`

const GRID_VS = `#version 300 es
precision highp float;
const vec2 TRI[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(TRI[gl_VertexID], 0.0, 1.0);
}
`

const GRID_FS = `#version 300 es
precision highp float;
${VIEW_GLSL}
out vec4 fragColor;
void main() {
  vec2 pos = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  vec2 world = (pos - u_offset) / u_scale;
  vec2 f = fract(world);
  vec2 dist = min(f, vec2(1.0) - f) * u_scale;
  float line = min(dist.x, dist.y) < 0.5 * u_dpr ? 1.0 : 0.0;
  float a = u_gridColor.a * line * u_grid;
  fragColor = vec4(u_gridColor.rgb * a, a);
}
`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`WebGL shader compile failed: ${info}`)
  }
  return shader
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc)
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc)
  const prog = gl.createProgram()!
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog)
    gl.deleteProgram(prog)
    throw new Error(`WebGL program link failed: ${info}`)
  }
  const block = gl.getUniformBlockIndex(prog, "View")
  if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(prog, block, 0)
  return prog
}

export class WebGlBackend implements GpuBackend<GlPage, GlDedicated> {
  readonly kind = "webgl2" as const
  readonly maxTextureDim: number
  onLost: () => void = () => {}

  #canvas: HTMLCanvasElement
  #gl: WebGL2RenderingContext
  #onContextLost: (e: Event) => void
  #viewUbo: WebGLBuffer
  #rectProg: WebGLProgram
  #flatProg: WebGLProgram
  #atlasProg: WebGLProgram
  #imageProg: WebGLProgram
  #gridProg: WebGLProgram
  #uFlat: WebGLUniformLocation | null
  #uImageRect: WebGLUniformLocation | null
  #uImageMaxLod: WebGLUniformLocation | null

  #rectVao: WebGLVertexArrayObject
  #flatVao: WebGLVertexArrayObject
  #atlasVao: WebGLVertexArrayObject
  #emptyVao: WebGLVertexArrayObject

  #rectBuf: WebGLBuffer
  #flatBuf: WebGLBuffer
  #atlasBuf: WebGLBuffer
  #rectCap = 0
  #flatCap = 0
  #atlasCap = 0

  static create(canvas: HTMLCanvasElement): WebGlBackend | null {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    })
    if (!gl) return null
    try {
      return new WebGlBackend(canvas, gl)
    } catch (error) {
      console.warn("Could not initialize WebGL2 fallback", error)
      return null
    }
  }

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.#canvas = canvas
    this.#gl = gl
    this.maxTextureDim = Math.min(16384, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
    this.#onContextLost = (e: Event) => {
      e.preventDefault()
      this.onLost()
    }
    canvas.addEventListener("webglcontextlost", this.#onContextLost)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)

    this.#viewUbo = gl.createBuffer()!
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#viewUbo)
    gl.bufferData(gl.UNIFORM_BUFFER, 64, gl.DYNAMIC_DRAW)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.#viewUbo)

    this.#rectProg = link(gl, RECT_VS, RECT_FS)
    this.#flatProg = link(gl, FLAT_VS, FLAT_FS)
    this.#atlasProg = link(gl, ATLAS_VS, ATLAS_FS)
    this.#imageProg = link(gl, IMAGE_VS, IMAGE_FS)
    this.#gridProg = link(gl, GRID_VS, GRID_FS)

    this.#uFlat = gl.getUniformLocation(this.#flatProg, "u_flat")
    this.#uImageRect = gl.getUniformLocation(this.#imageProg, "u_rect")
    this.#uImageMaxLod = gl.getUniformLocation(this.#imageProg, "u_maxLod")

    gl.useProgram(this.#atlasProg)
    gl.uniform1i(gl.getUniformLocation(this.#atlasProg, "u_tex"), 0)
    gl.useProgram(this.#imageProg)
    gl.uniform1i(gl.getUniformLocation(this.#imageProg, "u_tex"), 0)

    this.#rectBuf = gl.createBuffer()!
    this.#flatBuf = gl.createBuffer()!
    this.#atlasBuf = gl.createBuffer()!

    this.#rectVao = gl.createVertexArray()!
    gl.bindVertexArray(this.#rectVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#rectBuf)
    const rectStride = RECT_FLOATS * 4
    for (const [loc, size, offset] of [
      [0, 4, 0],
      [1, 4, 16],
      [2, 4, 32],
      [3, 2, 48],
    ] as const) {
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, rectStride, offset)
      gl.vertexAttribDivisor(loc, 1)
    }

    this.#flatVao = gl.createVertexArray()!
    gl.bindVertexArray(this.#flatVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#flatBuf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
    gl.vertexAttribDivisor(0, 1)

    this.#atlasVao = gl.createVertexArray()!
    gl.bindVertexArray(this.#atlasVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#atlasBuf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribDivisor(0, 1)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribDivisor(1, 1)

    this.#emptyVao = gl.createVertexArray()!
    gl.bindVertexArray(null)
  }

  createPage(size: number, levels: number): GlPage {
    const gl = this.#gl
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, size, size)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return { texture, size, levels }
  }

  destroyPage(page: GlPage) {
    this.#gl.deleteTexture(page.texture)
  }

  uploadAtlasSlot(page: GlPage, x: number, y: number, slot: number, bitmap: ImageBitmap) {
    const gl = this.#gl
    gl.bindTexture(gl.TEXTURE_2D, page.texture)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, slot, slot, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
  }

  mipAtlasSlots(_slotSize: number, levels: number, slots: SlotUpload<GlPage>[]) {
    if (!slots.length || levels <= 1) return
    const gl = this.#gl
    const pages = new Set<GlPage>()
    for (const s of slots) pages.add(s.page)
    for (const page of pages) {
      gl.bindTexture(gl.TEXTURE_2D, page.texture)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
  }

  createDedicated(bitmap: ImageBitmap): { handle: GlDedicated; bytes: number } {
    const gl = this.#gl
    const { width, height } = bitmap
    const maxLod = Math.floor(Math.log2(Math.max(width, height)))
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    if (maxLod > 0) {
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return { handle: { texture, maxLod }, bytes: Math.round(width * height * 4 * (4 / 3)) }
  }

  destroyDedicated(handle: GlDedicated) {
    this.#gl.deleteTexture(handle.texture)
  }

  #upload(buf: WebGLBuffer, cap: number, data: Float32Array, floats: number): number {
    if (floats === 0) return cap
    const gl = this.#gl
    const bytes = floats * 4
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    if (cap < bytes) {
      cap = Math.max(1024, 2 ** Math.ceil(Math.log2(bytes)))
      gl.bufferData(gl.ARRAY_BUFFER, cap, gl.DYNAMIC_DRAW)
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, floats))
    return cap
  }

  render(cmd: DrawCommand<GlPage, GlDedicated>): number {
    const gl = this.#gl
    gl.viewport(0, 0, cmd.width, cmd.height)
    const [bgR, bgG, bgB] = cmd.background
    gl.clearColor(bgR, bgG, bgB, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#viewUbo)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, cmd.view)

    this.#rectCap = this.#upload(this.#rectBuf, this.#rectCap, cmd.rects, cmd.rectCount * RECT_FLOATS)
    this.#flatCap = this.#upload(this.#flatBuf, this.#flatCap, cmd.flats, cmd.flatCount * 4)
    this.#atlasCap = this.#upload(this.#atlasBuf, this.#atlasCap, cmd.atlasData, cmd.atlasCount * ATLAS_FLOATS)

    let drawCalls = 0
    if (cmd.rectCount) {
      gl.useProgram(this.#rectProg)
      gl.bindVertexArray(this.#rectVao)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, cmd.rectCount)
      drawCalls++
    }
    if (cmd.flatCount) {
      gl.useProgram(this.#flatProg)
      gl.uniform4fv(this.#uFlat, cmd.placeholder)
      gl.bindVertexArray(this.#flatVao)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, cmd.flatCount)
      drawCalls++
    }
    if (cmd.atlasCount) {
      gl.useProgram(this.#atlasProg)
      gl.bindVertexArray(this.#atlasVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#atlasBuf)
      gl.activeTexture(gl.TEXTURE0)
      const stride = ATLAS_FLOATS * 4
      for (const batch of cmd.atlasBatches) {
        const base = batch.first * stride
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, base)
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, base + 16)
        gl.bindTexture(gl.TEXTURE_2D, batch.page.texture)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, batch.count)
        drawCalls++
      }
    }
    if (cmd.dedicatedDraws.length) {
      gl.useProgram(this.#imageProg)
      gl.bindVertexArray(this.#emptyVao)
      gl.activeTexture(gl.TEXTURE0)
      const id = cmd.imageData
      for (let k = 0; k < cmd.dedicatedDraws.length; k++) {
        const d = cmd.dedicatedDraws[k]!
        const o = k * 4
        gl.uniform4f(this.#uImageRect, id[o]!, id[o + 1]!, id[o + 2]!, id[o + 3]!)
        gl.uniform1f(this.#uImageMaxLod, d.maxLod)
        gl.bindTexture(gl.TEXTURE_2D, d.texture)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        drawCalls++
      }
    }
    if (cmd.grid) {
      gl.useProgram(this.#gridProg)
      gl.bindVertexArray(this.#emptyVao)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      drawCalls++
    }
    return drawCalls
  }

  destroy() {
    this.#canvas.removeEventListener("webglcontextlost", this.#onContextLost)
    const gl = this.#gl
    gl.deleteBuffer(this.#viewUbo)
    gl.deleteBuffer(this.#rectBuf)
    gl.deleteBuffer(this.#flatBuf)
    gl.deleteBuffer(this.#atlasBuf)
    gl.deleteVertexArray(this.#rectVao)
    gl.deleteVertexArray(this.#flatVao)
    gl.deleteVertexArray(this.#atlasVao)
    gl.deleteVertexArray(this.#emptyVao)
    gl.deleteProgram(this.#rectProg)
    gl.deleteProgram(this.#flatProg)
    gl.deleteProgram(this.#atlasProg)
    gl.deleteProgram(this.#imageProg)
    gl.deleteProgram(this.#gridProg)
  }
}
