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
