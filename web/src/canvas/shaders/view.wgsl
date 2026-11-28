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
