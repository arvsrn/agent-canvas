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
}

// slot: u0, v0, size in uv, signed size in texels (negative = no mipmaps)
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) rect: vec4f, @location(1) slot: vec4f) -> VOut {
  let c = CORNERS[vi];
  let p0 = round(rect.xy * view.scale + view.offset);
  let p1 = max(round((rect.xy + rect.zw) * view.scale + view.offset), p0 + vec2f(1.0));
  let px = p1 - p0;
  let texels = abs(slot.w);
  let lod = select(0.0, clamp(log2(max(texels / px.x, texels / px.y)), 0.0, log2(texels)), slot.w > 0.0);
  let inset = 0.5 * exp2(ceil(lod)) * slot.z / texels;
  var out: VOut;
  out.pos = toClip(mix(p0, p1, c));
  out.uv = slot.xy + c * slot.z;
  out.box = vec4f(slot.xy + vec2f(inset), slot.xy + vec2f(slot.z - inset));
  out.lod = lod;
  return out;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  return textureSampleLevel(tex, samp, clamp(in.uv, in.box.xy, in.box.zw), in.lod);
}
