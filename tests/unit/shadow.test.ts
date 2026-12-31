// Shadow Match: only the picture looks like the picture, and a round never starts near it.
import { describe, expect, test } from "bun:test";
import { Play, Sculpture } from "./match.ts"; // first, so that the match's files get its stand-ins
import { Quat, Vec3 } from "@purrnet/cheetah";
import { CELL, cells, PICTURE_LIST, type Cell } from "../../src/games/pictures.ts";
import { CLOSE, HOLD_TICKS, ALL_PICTURES, MOST_PITCH, PICTURES, ROLL, ROLL_LEVEL } from "../../src/sim/shadow.ts";

const GRID = 48, SPAN = 9;
/** The shadow on the wall, as a grid of what is dark. Every block is turned with the sculpture. */
function shadow(blocks: Cell[], pose: Quat): Uint8Array {
  const dark = new Uint8Array(GRID * GRID), step = SPAN / GRID, half = CELL / 2;
  const [ax, ay, az] = [new Vec3(1, 0, 0), new Vec3(0, 1, 0), new Vec3(0, 0, 1)].map(axis => pose.rotate(axis)) as [Vec3, Vec3, Vec3];
  // Points on each face, closer than the grid.
  const points: [number, number][] = [];
  for (let u = -1; u <= 1; u += 0.5) for (let v = -1; v <= 1; v += 0.5) {
    for (const [p, q, r] of [[ax, ay, az], [ay, az, ax], [az, ax, ay]] as const) for (const side of [-1, 1]) {
      points.push([(p.x * u + q.x * v + r.x * side) * half, (p.y * u + q.y * v + r.y * side) * half]);
    }
  }
  for (const { x, y, z } of blocks) {
    const at = pose.rotate(new Vec3(x, y, z));
    for (const [px, py] of points) {
      const column = Math.floor((at.x + px) / step + GRID / 2), row = Math.floor((at.y + py) / step + GRID / 2);
      if (column >= 0 && row >= 0 && column < GRID && row < GRID) dark[row * GRID + column] = 1;
    }
  }
  return dark;
}
/** How much of two shadows together is in both, from 0 to 1. */
function alike(a: Uint8Array, b: Uint8Array): number {
  let both = 0, either = 0;
  for (let i = 0; i < a.length; i++) { both += a[i]! & b[i]!; either += a[i]! | b[i]!; }
  return both / either;
}
/** The other way round, as the page turns the outline while the sculpture shows its back. */
const mirrored = (dark: Uint8Array) => dark.map((_, i) => dark[Math.floor(i / GRID) * GRID + GRID - 1 - i % GRID]!);

test("the match and the page have as many pictures", () => expect(PICTURE_LIST).toHaveLength(ALL_PICTURES));

describe.each(PICTURE_LIST.map(one => [one.name, one] as const))("the %s", (_, one) => {
  const blocks = cells(one), front = shadow(blocks, Quat.identity), back = mirrored(front);
  /** How well the shadow fills the outline that the page shows. */
  const fills = (yaw: number, pitch: number, roll: number) =>
    alike(Math.abs(yaw) > Math.PI / 2 ? back : front, shadow(blocks, Sculpture.pose(yaw, pitch, roll)));

  test("fills its outline from the front and from the back", () => {
    expect(fills(0, 0, 0)).toBe(1);
    expect(fills(Math.PI, 0, 0)).toBeGreaterThan(0.9); // the grid isn't quite even
  });
  test("is never refused where it fills the outline as well as halfway into what the game takes", () => {
    let worst = 1, best = 0, where = "";
    for (const side of [0, Math.PI]) for (const [yaw, pitch, roll] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0.5]] as const) {
      const [y, p, r] = [side ? side - yaw * CLOSE / 2 : yaw * CLOSE / 2, pitch * CLOSE / 2, roll * CLOSE / 2] as [number, number, number];
      worst = Math.min(worst, fills(y, p, r));
    }
    for (let yaw = -Math.PI; yaw < Math.PI; yaw += 0.2) for (let pitch = -MOST_PITCH; pitch <= MOST_PITCH; pitch += 0.2) {
      for (let roll = -Math.PI; roll < Math.PI; roll += 0.2) {
        if (Sculpture.off(yaw, pitch, roll) < 0.5) continue; // still on its way there
        const like = fills(yaw, pitch, roll);
        if (like > best) [best, where] = [like, [yaw, pitch, roll].map(n => n.toFixed(2)).join(" ")];
      }
    }
    if (process.env.SHOW) console.log(one.name, "halfway", worst.toFixed(3), "best elsewhere", best.toFixed(3), "at", where);
    expect(worst).toBeGreaterThan(best);
  });
});

test("no start is nearly solved", () => {
  for (let i = 0; i < 300; i++) {
    const play = new Play(1 + i % 4).start(2, 1 + i % 10), sculpture = play.round as InstanceType<typeof Sculpture>;
    play.step(3);
    expect(Sculpture.off(sculpture.yaw, sculpture.pitch, sculpture.roll)).toBeGreaterThan(3 * CLOSE);
  }
});

test("it is done only after it is held close for a moment, and what nobody rolls rolls back", () => {
  const play = new Play(2).start(2, ROLL_LEVEL), sculpture = play.round as InstanceType<typeof Sculpture>;
  play.step(3);
  expect(play.ask("isHeld", ROLL)).toBe(true);
  play.leave(1);
  play.step(200);
  expect(Math.abs(sculpture.roll)).toBeLessThan(0.01);
  Object.assign(sculpture, { yaw: 0.02, pitch: 0.02, roll: 0 });
  play.step(HOLD_TICKS - 5);
  expect(sculpture.progress).toBe(0);
  sculpture.yaw = 1;
  play.step(2);
  expect(sculpture.held).toBe(0);
  sculpture.yaw = Math.PI - 0.02; // the back
  play.step(HOLD_TICKS + 1);
  expect(sculpture.progress).toBe(1);
});

test("the room sees every picture before one comes again, and never the same twice in a round", () => {
  const play = new Play(2), seen: number[] = [];
  for (let i = 0; i < 40; i++) {
    Sculpture.begin({ game: 2, level: 1, seed: 1 } as never);
    const { pictures } = play.round as InstanceType<typeof Sculpture>;
    expect(new Set(pictures).size).toBe(PICTURES);
    seen.push(...pictures);
    play.round!.destroy();
  }
  expect(new Set(seen.slice(0, ALL_PICTURES)).size).toBe(ALL_PICTURES);
  // The same pictures come again later, in another order.
  expect(new Set(seen.slice(-2 * ALL_PICTURES)).size).toBe(ALL_PICTURES);
});
