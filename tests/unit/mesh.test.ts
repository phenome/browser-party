import { expect, test } from "bun:test";
import { Vec3 } from "@purrnet/cheetah";
import { buildMesh, VERTEX_FLOATS } from "../../src/render/mesh.ts";

test("the models fill the mesh, and every cube face points outward", () => {
  const { vertices, cube, floor, ship } = buildMesh();
  expect(cube).toEqual({ first: 0, count: 36 });
  expect(floor).toEqual({ first: 36, count: 6 });
  expect((ship.first + ship.count) * VERTEX_FLOATS).toBe(vertices.length);
  const vec = (vertex: number, offset = 0) => new Vec3(...vertices.subarray(vertex * VERTEX_FLOATS + offset));
  for (let i = 0; i < cube.count; i += 3) {
    const a = vec(i), wound = vec(i + 1).sub(a).cross(vec(i + 2).sub(a));
    expect(wound.dot(a)).toBeGreaterThan(0);
    expect(wound.dot(vec(i, 3))).toBeGreaterThan(0);
  }
});
