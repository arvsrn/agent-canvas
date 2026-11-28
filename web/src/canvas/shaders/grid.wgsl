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
