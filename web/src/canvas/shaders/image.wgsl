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
