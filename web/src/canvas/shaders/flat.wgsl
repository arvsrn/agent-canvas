// Solid placeholders: one rect per instance, colour from the uniform.
@group(0) @binding(1) var<uniform> flat: vec4f;

@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) rect: vec4f) -> @builtin(position) vec4f {
  let p0 = round(rect.xy * view.scale + view.offset);
  let p1 = max(round((rect.xy + rect.zw) * view.scale + view.offset), p0 + vec2f(1.0));
  return toClip(mix(p0, p1, CORNERS[vi]));
}

@fragment fn fs() -> @location(0) vec4f {
  return vec4f(flat.rgb * flat.a, flat.a);
}
