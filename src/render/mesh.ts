// The scene's triangles. Each vertex is nine floats: position, normal, color. Triangles run counterclockwise seen from
// outside.
import { Vec3 } from "@purrnet/cheetah";

export const VERTEX_FLOATS = 9;

export interface Mesh {
  readonly vertices: Float32Array<ArrayBuffer>;
  /** Where each model is in `vertices`, counted in vertices. */
  readonly cube: Range;
  readonly floor: Range;
  readonly ship: Range;
}
export interface Range { readonly first: number; readonly count: number }

const FLOOR_HALF = 100;
const SHIP_SIZE = 1.6;
const { zero, right: x, up: y, forward: z } = Vec3;
const at = (px: number, py: number, pz: number) => new Vec3(px, py, pz);

export function buildMesh(): Mesh {
  const floats: number[] = [];

  function triangle(a: Vec3, b: Vec3, c: Vec3, color: Vec3): void {
    const normal = b.sub(a).cross(c.sub(a)).normalized();
    for (const p of [a, b, c]) for (const v of [p, normal, color]) floats.push(v.x, v.y, v.z);
  }
  /** The quad `center ± u ± v`. `u` cross `v` is the outward normal. */
  function quad(center: Vec3, u: Vec3, v: Vec3, color: Vec3): void {
    const a = center.sub(u).sub(v), b = center.add(u).sub(v), c = center.add(u).add(v), d = center.sub(u).add(v);
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  }
  /** A thin triangle, visible from both sides. */
  function fin(a: Vec3, b: Vec3, c: Vec3, color: Vec3): void {
    triangle(a, b, c, color);
    triangle(a, c, b, color);
  }
  function model(build: () => void): Range {
    const first = floats.length / VERTEX_FLOATS;
    build();
    return { first, count: floats.length / VERTEX_FLOATS - first };
  }

  const cube = model(() => {
    quad(x, y, z, at(0.90, 0.16, 0.14));
    quad(x.neg(), z, y, at(0.10, 0.55, 0.85));
    quad(y, z, x, at(0.98, 0.72, 0.12));
    quad(y.neg(), x, z, at(0.55, 0.25, 0.80));
    quad(z, x, y, at(0.15, 0.70, 0.35));
    quad(z.neg(), y, x, at(0.95, 0.42, 0.10));
  });
  const floor = model(() => quad(zero, z.scale(FLOOR_HALF), x.scale(FLOOR_HALF), at(0.16, 0.18, 0.24)));

  // A dart that flies nose first, toward -Z. White parts take the player's color.
  const ship = model(() => {
    const part = (px: number, py: number, pz: number) => at(px, py, pz).scale(SHIP_SIZE);
    const paint = Vec3.one, glass = at(0.03, 0.04, 0.07), engine = at(0.25, 0.25, 0.28);
    const nose = part(0, 0, -0.7);
    const topLeft = part(-0.26, 0.18, 0.4), topRight = part(0.26, 0.18, 0.4);
    const bottomLeft = part(-0.26, -0.18, 0.4), bottomRight = part(0.26, -0.18, 0.4);
    triangle(nose, topLeft, topRight, paint);
    triangle(nose, bottomRight, bottomLeft, paint);
    triangle(nose, bottomLeft, topLeft, paint);
    triangle(nose, topRight, bottomRight, paint);
    quad(part(0, 0, 0.4), part(0.26, 0, 0), part(0, 0.18, 0), engine);

    const front = part(0, 0.05, -0.4), peak = part(0, 0.28, 0), backLeft = part(-0.13, 0.12, 0.2), backRight = part(0.13, 0.12, 0.2);
    triangle(front, backLeft, peak, glass);
    triangle(front, peak, backRight, glass);
    triangle(peak, backLeft, backRight, glass);

    fin(part(-0.12, 0, -0.2), part(-0.75, -0.04, 0.45), part(-0.2, 0, 0.4), paint);
    fin(part(0.12, 0, -0.2), part(0.75, -0.04, 0.45), part(0.2, 0, 0.4), paint);
    fin(part(0, 0.15, 0.1), part(0, 0.55, 0.5), part(0, 0.15, 0.4), paint);
  });

  return { vertices: new Float32Array(floats), cube, floor, ship };
}
