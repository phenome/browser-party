struct Object {
  model: mat4x4f,
  paint: vec4f, // rgb multiplies the vertex colors, and a is extra light
}
// The renderer fills this in the same order.
struct Frame {
  view_proj: mat4x4f,
  eye: vec4f,
  objects: array<Object, OBJECTS>, // the cube, the floor, then the other players
}
@group(0) @binding(0) var<uniform> frame: Frame;

const FLOOR = 1u;
const SUN = vec3f(0.48, 0.80, 0.36); // direction toward the sun, unit length
const SKY = vec3f(0.035, 0.045, 0.075); // renderer.ts clears to the same color

struct Varying {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) @interpolate(flat) object: u32,
  @location(4) glow: f32,
}

@vertex fn vertex(
  @builtin(instance_index) index: u32,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
) -> Varying {
  let object = frame.objects[index];
  let world = object.model * vec4f(position, 1);
  // The models only rotate and move, so normals can use the same matrix.
  let turned = (object.model * vec4f(normal, 0)).xyz;
  return Varying(frame.view_proj * world, world.xyz, turned, color * object.paint.rgb, index, object.paint.a);
}

// 1 on the lines of a one-unit grid and 0 between them, about a pixel wide at any distance.
fn grid(p: vec2f) -> f32 {
  let width = max(fwidth(p), vec2f(0.0001));
  let from_line = abs(fract(p - 0.5) - 0.5) / width;
  let line = 1 - min(min(from_line.x, from_line.y), 1);
  return line * (1 - smoothstep(0.2, 0.8, max(width.x, width.y)));
}

@fragment fn fragment(v: Varying) -> @location(0) vec4f {
  let n = normalize(v.normal);
  let offset = frame.eye.xyz - v.world;
  let distance = length(offset);
  let grid_line = grid(v.world.xz);

  var color = v.color;
  var shine = 0.45;
  if (v.object == FLOOR) {
    color = mix(color, vec3f(0.42, 0.50, 0.68), grid_line * 0.6);
    shine = 0.0;
  }
  let sun = max(dot(n, SUN), 0);
  let sky_light = 0.16 + 0.12 * n.y;
  let highlight = pow(max(dot(n, normalize(SUN + offset / distance)), 0), 48) * shine;
  let lit = color * (sky_light + 0.95 * sun + v.glow) + highlight;
  return vec4f(mix(SKY, lit, exp(-distance * 0.028)), 1);
}
