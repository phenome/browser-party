// Scripted players: what someone who sees the round would hold now. Each control decides for itself, as people without a
// voice chat do. The unit tests try the levels with them, and tests/tabs.ts plays with them in browsers.

import { Course } from "../src/sim/course.ts";
import { Maze } from "../src/sim/maze.ts";

/** What a pilot sees of a round. */
export interface Sight {
  readonly seed: number; readonly level: number; readonly ticks: number;
  readonly x: number; readonly y: number; readonly z: number;
  readonly vx: number; readonly vy: number;
  readonly progress: number;
  /** Radians: the ship's lean and spin. */
  readonly angle: number; readonly spin: number;
  /** Radians: the sculpture. */
  readonly yaw: number; readonly pitch: number; readonly roll: number;
}
/** From -1 to 1 for a tilt, and above 0 for a button that is held. */
export type Pilot = (see: Sight, control: number) => number;

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/** Follows `path` and goes on to the next place once it is near one, or well on its way from it. After a setback it finds the nearest place again. */
class Way {
  #next = 0;
  #last: { x: number; y: number } | undefined;
  /** The places can move, so each is asked for with the ticks. */
  constructor(readonly path: readonly ((ticks: number) => readonly [number, number])[], readonly near: number) {}
  at(x: number, y: number, ticks: number): readonly [number, number] {
    const path = this.path.map(place => place(ticks));
    const away = ([px, py]: readonly [number, number]) => Math.hypot(px - x, py - y);
    if (this.#last && Math.hypot(this.#last.x - x, this.#last.y - y) > 1.5) {
      this.#next = path.reduce((best, place, i) => away(place) < away(path[best]!) ? i : best, 0);
    }
    this.#last = { x, y };
    const place = path[this.#next]!, after = path[this.#next + 1];
    // Whoever looks seldom can miss the moment it is near.
    if (after && (away(place) < this.near || away(after) < 0.6 * Math.hypot(after[0] - place[0], after[1] - place[1]))) this.#next++;
    return path[this.#next]!;
  }
}

type Place = readonly [number, number];
/** The places on the way to the flag. A cell with a hole is passed on its other side, and one lines up for that before it. */
export function wayThrough(maze: Maze): Place[] {
  const route: number[] = [];
  for (let c = maze.from.findIndex((_, c) => maze.x(c) === maze.goalX && maze.z(c) === maze.goalZ); c >= 0; c = maze.from[c]!) route.unshift(c);
  return route.flatMap((c): Place[] => {
    const x = maze.x(c), z = maze.z(c), i = maze.holes.findIndex((hole, i) => i % 2 === 0 && Math.max(Math.abs(hole - x), Math.abs(maze.holes[i + 1]! - z)) < maze.size() / 2);
    if (i < 0) return [[x, z]];
    const sideX = Math.sign(maze.holes[i]! - x), sideZ = Math.sign(maze.holes[i + 1]! - z);
    if (sideX && sideZ) return [[x - sideX * 0.3, z - sideZ * 0.3]];
    const at = route.indexOf(c), before = route[at - 1]!, clear = Math.min(0.55, maze.size() / 2 - 0.63);
    const alongX = Math.sign(x - maze.x(before)), alongZ = Math.sign(z - maze.z(before));
    return [-0.9, 0.7].map(along => [x - sideX * clear + alongX * along, z - sideZ * clear + alongZ * along]);
  });
}

/** Shared Marble: along the way through the maze, slowly enough to turn. */
export function marblePilot(ahead = 0): Pilot {
  let way: Way | undefined;
  const speed = 1.7 / (1 + ahead * 3), firm = 1.6 / (1 + ahead * 2);
  return (see, control) => {
    if (!way) {
      const maze = new Maze();
      maze.build(see.seed, see.level);
      way = new Way(wayThrough(maze).map(place => () => place), 0.35);
    }
    const [x, z] = way.at(see.x, see.z, see.ticks);
    if (control === 0) return clamp((clamp(x - see.x - see.vx * ahead) * speed - see.vx) * firm);
    return clamp(-(clamp(z - see.z - see.vy * ahead) * speed - see.vy) * firm);
  };
}

/** Where there is room to fly past each rock, how high that is, and the rock's top: between two that hang over one another, or above one. Pads stand on the others. */
export function gaps(course: Course): { x: number; y: number; swing: number; high: number; top: number }[] {
  const rocks = course.swings.map((swing, i) => ({ swing, left: course.blocks[i * 4]!, bottom: course.blocks[i * 4 + 1]!, right: course.blocks[i * 4 + 2]!, top: course.blocks[i * 4 + 3]! })).slice(1);
  return rocks.flatMap(({ swing, left, right, top }, i) => {
    const x = (left + right) / 2, above = rocks[i + 1];
    if (rocks[i - 1]?.left === left || course.pads.some((pad, i) => i % 2 === 0 && pad === x)) return [];
    if (above?.left !== left) return [{ x, y: top + 2.1, swing, high: Infinity, top }];
    return [{ x, y: (top + above.bottom) / 2, swing, high: above.bottom - top, top }];
  });
}

/** One Engine Each: past each rock where there is room, and down on the last pad. */
export function enginesPilot(ahead = 0): Pilot {
  let way: Way | undefined, pad = 0;
  return (see, control) => {
    if (!way) {
      const course = new Course();
      course.build(see.seed, see.level);
      pad = course.pads.at(-2)!;
      const past = gaps(course).flatMap(({ x, y, swing }) =>
        [-2.7, 0, 2.7].map(off => (ticks: number) => [x + off, y + Course.moved(swing, x, ticks)] as const));
      way = new Way([() => [2, 0.6], () => [2.6, past[0]!(0)[1]], ...past, () => [pad - 0.4, 2.4], () => [pad, 0.6]], 0.8);
    }
    const [x, y] = way.at(see.x, see.y, see.ticks);
    if (Math.abs(see.x - pad) < 1.2 && see.y < 0.85) return 0;
    const speed = clamp((x - see.x) / 3) * 2.1;
    const lean = -Math.max(-0.42, Math.min(0.42, (speed - see.vx) * 0.45));
    const lift = 0.55 + (Math.max(-1.1, Math.min(1.6, (y - see.y) * 0.9)) - see.vy) * 0.8;
    const turn = (lean - see.angle - see.spin * ahead) * 1.6 - see.spin * 0.9;
    return lift + (control === 0 ? -turn : turn) > 0.5 ? 1 : 0;
  };
}

/** Shadow Match: each axis turns the shorter way back. */
export function shadowPilot(): Pilot {
  // All three this far off are still close enough in the hardest level.
  const push = (off: number) => Math.abs(off) < 0.075 ? 0 : clamp(off * 3);
  return (see, control) => {
    if (control === 1) return push(see.pitch);
    if (control === 2) return push(see.roll);
    const half = see.yaw > Math.PI / 2 ? see.yaw - Math.PI : see.yaw < -Math.PI / 2 ? see.yaw + Math.PI : see.yaw;
    return push(-half);
  };
}

export const PILOTS = [marblePilot, enginesPilot, shadowPilot] as const;
