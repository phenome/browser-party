// Scripted players: what someone who sees the round would hold now. Each control decides for itself, as people without a
// voice chat do. The unit tests try the levels with them, and tests/tabs.ts plays with them in browsers.

import type { GameKey } from "../src/games/game.ts";
import { Blocks } from "../src/sim/blocks.ts";
import { Course } from "../src/sim/course.ts";
import type { Ship } from "../src/sim/engines.ts";
import type { Marble } from "../src/sim/marble.ts";
import { DOWN, LIFTED, type Robot } from "../src/sim/feet.ts";
import { Maze } from "../src/sim/maze.ts";
import { NOWHERE, STRIDE, Trail } from "../src/sim/path.ts";
import type { Mirrors } from "../src/sim/mirrors.ts";
import { Beam, Board } from "../src/sim/rays.ts";
import type { Round } from "../src/sim/round.ts";
import type { Sculpture } from "../src/sim/shadow.ts";
import type { Tower } from "../src/sim/tower.ts";

type Value = number | boolean | readonly number[];
/** What can be seen of a field: a number, a yes or no, a list of numbers, or the parts of a vector. Nothing of a map, which the seed gives. */
type Shown<T> = T extends Value ? T : T extends { x: number; y: number } ? { readonly [K in keyof T & ("x" | "y" | "z" | "w")]: number } : never;
/** What a pilot sees of a round: all such fields that the game's class has. */
export type Sight<R extends Round = Round> = { readonly [K in keyof R as [Shown<R[K]>] extends [never] ? never : K]: Shown<R[K]> };

/** Takes them from a round. tests/browser.ts runs it in the page, so it can't use anything from outside. */
export function sightOf(round: object): Sight {
  const seen: Record<string, unknown> = {}, names = ["position", "rotation", ...Object.keys(round)];
  // In the page the fields are getters of the game's class and of Round. The class above those is Cheetah's.
  for (let kind = Object.getPrototypeOf(round); kind && kind !== Object.prototype && !Object.hasOwn(kind, "position"); kind = Object.getPrototypeOf(kind)) {
    names.push(...Object.getOwnPropertyNames(kind));
  }
  for (const name of new Set(names)) {
    const value = (round as Record<string, any>)[name];
    if (typeof value === "number" || typeof value === "boolean") seen[name] = value;
    else if (Array.isArray(value)) {
      if (value.every(one => typeof one === "number")) seen[name] = [...value];
    } else if (typeof value?.x === "number" && typeof value.y === "number") {
      seen[name] = Object.fromEntries(["x", "y", "z", "w"].filter(part => typeof value[part] === "number").map(part => [part, value[part]]));
    }
  }
  return seen as unknown as Sight;
}
/** From -1 to 1 for a tilt, and above 0 for a button that is held. */
export type Pilot<R extends Round = Round> = (see: Sight<R>, control: number) => number;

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
export function marblePilot(ahead = 0): Pilot<Marble> {
  let way: Way | undefined;
  const speed = 1.7 / (1 + ahead * 3), firm = 1.6 / (1 + ahead * 2);
  return (see, control) => {
    if (!way) {
      const maze = new Maze();
      maze.build(see.seed, see.level);
      way = new Way(wayThrough(maze).map(place => () => place), 0.35);
    }
    const [x, z] = way.at(see.position.x, see.position.z, see.ticks);
    if (control === 0) return clamp((clamp(x - see.position.x - see.velocity.x * ahead) * speed - see.velocity.x) * firm);
    return clamp(-(clamp(z - see.position.z - see.velocity.y * ahead) * speed - see.velocity.y) * firm);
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
export function enginesPilot(ahead = 0): Pilot<Ship> {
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
    const [x, y] = way.at(see.position.x, see.position.y, see.ticks);
    if (Math.abs(see.position.x - pad) < 1.2 && see.position.y < 0.85) return 0;
    const speed = clamp((x - see.position.x) / 3) * 2.1;
    const lean = -Math.max(-0.42, Math.min(0.42, (speed - see.velocity.x) * 0.45));
    const lift = 0.55 + (Math.max(-1.1, Math.min(1.6, (y - see.position.y) * 0.9)) - see.velocity.y) * 0.8;
    const turn = (lean - see.angle - see.spin * ahead) * 1.6 - see.spin * 0.9;
    return lift + (control === 0 ? -turn : turn) > 0.5 ? 1 : 0;
  };
}

/** Shadow Match: each axis turns the shorter way back. */
export function shadowPilot(): Pilot<Sculpture> {
  // All three this far off are still close enough in the hardest level.
  const push = (off: number) => Math.abs(off) < 0.075 ? 0 : clamp(off * 3);
  return (see, control) => {
    if (control === 1) return push(see.pitch);
    if (control === 2) return push(see.roll);
    const half = see.yaw > Math.PI / 2 ? see.yaw - Math.PI : see.yaw < -Math.PI / 2 ? see.yaw + Math.PI : see.yaw;
    return push(-half);
  };
}

/** Two Left Feet: the foot behind goes past the other one, and comes down where there is room for it. */
export function feetPilot(ahead = 0): Pilot<Robot> {
  let path: Trail | undefined;
  // Everyone judges a step a bit differently, so that a team doesn't press and let go as one.
  const taste = (Math.random() - 0.5) * 0.16;
  return (see, leg) => {
    if (!path) {
      path = new Trail();
      path.build(see.seed, see.level);
    }
    const x = see.footX[leg]!, other = see.footX[1 - leg]!;
    if (see.doing[leg] === DOWN) return see.doing[1 - leg] === DOWN && see.fallen === 0 && (x < other || x === other && leg === 0) ? 1 : 0;
    if (see.doing[leg] !== LIFTED) return 0;
    // The best place is a good step ahead, and not at an edge.
    const room = (at: number) => [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3].filter(off => path!.landing(at + off) !== NOWHERE).length;
    const end = path.stretch(other, other + STRIDE);
    let best = end, most = 0;
    for (let at = end; at > other + 0.1; at -= 0.05) {
      const good = path.landing(at) === NOWHERE ? 0 : room(at) + (at - other) * 1.5;
      if (good > most) [best, most] = [at, good];
    }
    const slides = path.ice[path.blockAt(best)] ? 0.2 : 0;
    return x + see.speed[leg]! * (ahead + slides) < best - 0.04 + taste ? 1 : 0;
  };
}

/** Where the next block is best set down: where the tower leans least, and of such places nearest to the middle of its top. */
export function bestPlace(blocks: Blocks, xs: readonly number[], fast: number): number {
  const middle = blocks.middle([...xs]);
  let best = middle, least = Infinity;
  for (let off = -1; off <= 1; off += 0.05) {
    const at = [...xs, middle + off], lean = Math.abs(blocks.worst(at, fast)) + Math.abs(off) * 0.05;
    if (lean < least) [best, least] = [middle + off, lean];
  }
  return best;
}

/** Wobbly Tower: over the best place, and down while the block hangs there quietly. */
export function towerPilot(ahead = 0): Pilot<Tower> {
  let blocks: Blocks | undefined;
  return (see, control) => {
    if (!blocks) {
      blocks = new Blocks();
      blocks.build(see.seed, see.level);
    }
    if (see.xs.length === blocks.count || see.tipping > 0) return 0;
    const top = blocks.topOf(see.xs.length), high = top - blocks.topOf(see.fast);
    const goal = bestPlace(blocks, see.xs, see.fast) + Blocks.bent(see.bend, high);
    const x = see.crane + see.rope * Math.sin(see.angle), moves = see.speed + see.rope * see.spin;
    if (control === 0) {
      // Where the block comes to rest in this wind, so that its swinging isn't chased.
      const rest = see.crane + see.speed * (0.33 + ahead) + see.rope * Blocks.blows(blocks.wind, see.seed, see.ticks) * 0.1;
      const off = goal - rest;
      return Math.abs(off) < 0.05 ? 0 : clamp(off * 0.9 + (see.spin * see.rope) * 0.12);
    }
    const off = Math.abs(x + moves * (ahead + 0.1) - goal), gap = see.position.y - top;
    if (see.touching) return off < 0.45 ? 1 : 0;
    return off < (gap > 0.5 ? 0.6 : 0.28) ? 1 : gap < 0.25 ? 0 : 0.28;
  };
}

/** Mirror Relay: the first mirror's light to the middle of the second, and that one's to the crystal. */
export function mirrorsPilot(ahead = 0): Pilot<Mirrors> {
  const map = new Board(), beam = new Beam();
  let nth = -1;
  // A mirror goes on turning until the player sees it, lets go and it has slowed down. Whoever holds a key can only push
  // fully, and without this would swing past the crystal for ever.
  const push = (off: number, speed: number, enough: number) => {
    const left = off - speed * 0.45 * (ahead + 0.25);
    return Math.abs(left) < enough || left * off < 0 ? 0 : Math.sign(left) * Math.min(1, 0.3 + Math.abs(left) * 2);
  };
  return (see, control) => {
    if (see.cheer > 0) return 0;
    if (see.nth !== nth) map.build(see.seed, see.level, nth = see.nth);
    // With both mirrors twice as far off as this, the light can miss a small crystal behind the fixed mirror, and then nobody would move again.
    if (control === 0) return push(map.aimFirst() - see.first, see.firstSpeed, 0.015);
    beam.shine(map, see.first, see.second, see.ticks);
    return push(beam.off, see.secondSpeed, 0.01);
  };
}

/** A new pilot for each round. `ahead` is how many seconds late its player sees and acts. */
export const PILOTS: Record<GameKey, (ahead: number) => Pilot<any>> = { marble: marblePilot, engines: enginesPilot, shadow: shadowPilot, feet: feetPilot, tower: towerPilot, mirrors: mirrorsPilot };
