@group(1) @binding(0) var tex: texture_2d<f32>;
@group(1) @binding(1) var samp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) px: vec2f,
}

@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) rect: vec4f) -> VOut {
  let c = CORNERS[vi];
  let p0 = round(rect.xy * view.scale + view.offset);
  let p1 = max(round((rect.xy + rect.zw) * view.scale + view.offset), p0 + vec2f(1.0));
  var out: VOut;
  out.pos = toClip(mix(p0, p1, c));
  out.uv = c;
  out.px = p1 - p0;
  return out;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let dim0 = textureDimensions(tex, 0);
  let texSize = vec2f(dim0);
  let ratio = texSize / in.px;
  let rMax = max(ratio.x, ratio.y);
  // Magnified or 1:1: exact nearest-neighbor pixels.
  if (rMax <= 1.001) {
    let coord = clamp(vec2i(floor(in.uv * texSize)), vec2i(0), vec2i(dim0) - 1);
    return textureLoad(tex, coord, 0);
  }
  // Minified: stay on floor(lod) instead of trilinearly upscaling the coarser mip,
  // and cover the pixel footprint with 4 bilinear taps that meet the next mip seamlessly at 2x.
  let maxLod = f32(textureNumLevels(tex) - 1u);
  let base = clamp(floor(log2(rMax)), 0.0, maxLod);
  let mipTexelUV = 1.0 / vec2f(textureDimensions(tex, u32(base)));
  let pixelUV = 1.0 / in.px;
  let d = max(vec2f(0.0), (pixelUV - mipTexelUV) * 0.5);
  return (
    textureSampleLevel(tex, samp, in.uv + vec2f(-d.x, -d.y), base) +
    textureSampleLevel(tex, samp, in.uv + vec2f( d.x, -d.y), base) +
    textureSampleLevel(tex, samp, in.uv + vec2f(-d.x,  d.y), base) +
    textureSampleLevel(tex, samp, in.uv + vec2f( d.x,  d.y), base)
  ) * 0.25;
}
