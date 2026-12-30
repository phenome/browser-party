// Column-major 4x4 matrices, as WGSL reads them.
import type { Quat, Vec3 } from "@purrnet/cheetah";

export type Matrix = number[];

export interface View {
  readonly eye: Pick<Vec3, "x" | "y" | "z">;
  /** Radians. 0 faces -Z, and positive turns right. */
  readonly yaw: number;
  /** Radians. Positive looks up. */
  readonly pitch: number;
}

const FIELD_OF_VIEW = 1.05;
const NEAR = 0.1;
const FAR = 200;

export function multiply(a: Matrix, b: Matrix): Matrix {
  return b.map((_, i) => {
    const row = i % 4, column = i - row;
    return a[row]! * b[column]! + a[row + 4]! * b[column + 1]! + a[row + 8]! * b[column + 2]! + a[row + 12]! * b[column + 3]!;
  });
}

/** Takes world positions to clip space, for a screen with this width-to-height ratio. */
export function camera({ eye, yaw, pitch }: View, aspect: number): Matrix {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const right = [cy, 0, sy], up = [-sy * sp, cp, cy * sp], back = [-sy * cp, -sp, cy * cp];
  const along = (axis: number[]) => -(axis[0]! * eye.x + axis[1]! * eye.y + axis[2]! * eye.z);
  const view = [
    right[0]!, up[0]!, back[0]!, 0,
    right[1]!, up[1]!, back[1]!, 0,
    right[2]!, up[2]!, back[2]!, 0,
    along(right), along(up), along(back), 1,
  ];
  const zoom = 1 / Math.tan(FIELD_OF_VIEW / 2), depth = FAR / (NEAR - FAR);
  return multiply([zoom / aspect, 0, 0, 0, 0, zoom, 0, 0, 0, 0, depth, -1, 0, 0, NEAR * depth, 0], view);
}

/** Turns a model by `q` and moves it to `at`. */
export function placed(at: Pick<Vec3, "x" | "y" | "z">, q: Pick<Quat, "x" | "y" | "z" | "w">): Matrix {
  const { x, y, z, w } = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    at.x, at.y, at.z, 1,
  ];
}
