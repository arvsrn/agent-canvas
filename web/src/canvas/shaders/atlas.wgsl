// Thumbnails from an atlas page. Each slot is a square holding the whole image stretched to fit,
// so one instance is a rect plus a slot. LOD is picked per instance and UVs are clamped inside the
// slot so neighbours never bleed in, at any mip level. Negative slot.w disables mipmapping.
@group(1) @binding(0) var tex: texture_2d<f32>;
@group(1) @binding(1) var samp: sampler;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) box: vec4f,
  @location(2) @interpolate(flat) lod: f32,
  @location(3) @interpolate(flat) spread: vec2f,
}

// slot: u0, v0, size in uv, signed size in texels (negative = no mipmaps)
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) rect: vec4f, @location(1) slot: vec4f) -> VOut {
  let c = CORNERS[vi];
  let p0 = round(rect.xy * view.scale + view.offset);
  let p1 = max(round((rect.xy + rect.zw) * view.scale + view.offset), p0 + vec2f(1.0));
  let px = p1 - p0;
  let texels = abs(slot.w);
  // Pick mip from the longer on-screen axis (smaller texels/px ratio) so non-square images
  // packed into square slots keep full resolution along their wide axis.
  let base = select(0.0, clamp(floor(log2(min(texels / px.x, texels / px.y))), 0.0, log2(texels)), slot.w > 0.0);
  let mipScale = exp2(base);
  let inset = 0.5 * mipScale * slot.z / texels;
  let mipTexelUV = vec2f(mipScale * slot.z / texels);
  let pixelUV = vec2f(slot.z) / px;
  var out: VOut;
  out.pos = toClip(mix(p0, p1, c));
  out.uv = slot.xy + c * slot.z;
  out.box = vec4f(slot.xy + vec2f(inset), slot.xy + vec2f(slot.z - inset));
  out.lod = base;
  out.spread = max(vec2f(0.0), (pixelUV - mipTexelUV) * 0.5);
  return out;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let d = in.spread;
  let b0 = in.box.xy;
  let b1 = in.box.zw;
  if (d.x == 0.0 && d.y == 0.0) {
    return textureSampleLevel(tex, samp, clamp(in.uv, b0, b1), in.lod);
  }
  return (
    textureSampleLevel(tex, samp, clamp(in.uv + vec2f(-d.x, -d.y), b0, b1), in.lod) +
    textureSampleLevel(tex, samp, clamp(in.uv + vec2f( d.x, -d.y), b0, b1), in.lod) +
    textureSampleLevel(tex, samp, clamp(in.uv + vec2f(-d.x,  d.y), b0, b1), in.lod) +
    textureSampleLevel(tex, samp, clamp(in.uv + vec2f( d.x,  d.y), b0, b1), in.lod)
  ) * 0.25;
}
