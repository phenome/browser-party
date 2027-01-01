// What makes a level harder than the one before it.
import { describe, expect, test } from "bun:test";
import "./match.ts"; // first, so that the match's files get its stand-ins
import { Blocks } from "../../src/sim/blocks.ts";
import { Course } from "../../src/sim/course.ts";
import { Maze } from "../../src/sim/maze.ts";
import { Trail } from "../../src/sim/path.ts";
import { Board } from "../../src/sim/rays.ts";
import { gaps } from "../pilots.ts";

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], MAPS = 400;
const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;
/** One number for each level: the average of all the maps' own. */
const perLevel = <T>(kind: new () => T & { build(seed: number, level: number): void }, measure: (map: T) => number) => LEVELS.map(level =>
  mean(Array.from({ length: MAPS }, (_, seed) => {
    const map = new kind();
    map.build(seed * 97 + 1, level);
    return measure(map);
  })));
/** It rises from the first level to the last, and never falls by more than chance does. */
function rises(numbers: readonly number[]): void {
  numbers.slice(1).forEach((now, i) => expect(now).toBeGreaterThan(numbers[i]! - 0.12));
  expect(numbers.at(-1)!).toBeGreaterThan(numbers[0]! * 1.15);
}

describe("each level of One Engine Each", () => {
  const free = (course: Course) => gaps(course).filter(gap => gap.high === Infinity).map(gap => gap.top);
  test("has a longer flight", () => rises(perLevel(Course, course => course.lastX)));
  test("has taller towers", () => rises(LEVELS.map(level => mean(Array.from({ length: MAPS }, (_, seed) => {
    const course = new Course();
    course.build(seed * 97 + 1, level);
    return free(course);
  }).flat()))));
  test("has narrower gaps", () => rises(perLevel(Course, course => -Math.min(5, ...gaps(course).map(({ high }) => high))).map(high => high + 10)));
  test("has more that moves", () => {
    const moving = perLevel(Course, course => course.swings.filter(swing => swing > 0).length);
    expect(moving[0]).toBe(0);
    expect(moving.at(-1)).toBeGreaterThan(2);
  });
});

describe("each level of Shared Marble", () => {
  test("has at least as many holes", () => rises(perLevel(Maze, maze => maze.holes.length / 2)));
  test("has passages at least as narrow", () => rises(perLevel(Maze, maze => -maze.size()).map(size => size + 10)));
  test("has no more checkpoints", () => rises(perLevel(Maze, maze => -maze.checkpoints.length).map(count => count + 12)));
});

describe("each level of Two Left Feet", () => {
  /** How wide each gap is. */
  const wide = (trail: Trail) => trail.ice.slice(1).map((_, i) => trail.blocks[i * 3 + 3]! - trail.blocks[i * 3 + 1]!).filter(gap => gap > 0.01);
  const stairs = (trail: Trail) => trail.ice.filter((_, i) => trail.blocks[i * 3 + 2]! > 0).length;
  const counts = (measure: (trail: Trail) => number) => perLevel(Trail, measure);
  // A new kind of thing can make it a bit less far from one flag to the next.
  const grows = (numbers: readonly number[]) => {
    numbers.slice(1).forEach((now, i) => expect(now).toBeGreaterThan(numbers[i]! * 0.9));
    expect(numbers.at(-1)!).toBeGreaterThan(numbers[0]! * 2);
  };
  test("has a longer way", () => {
    const long = counts(trail => trail.flags.at(-1)!);
    long.slice(1).forEach((now, i) => expect(now).toBeGreaterThan(long[i]!));
    expect(long.at(-1)!).toBeGreaterThan(long[0]! * 2);
  });
  test("has higher hurdles", () => rises(counts(trail => Math.max(0, ...trail.hurdles.filter((_, i) => i % 2)))));
  test("has wider gaps and fewer flags on the way", () => {
    rises(counts(trail => Math.max(0, ...wide(trail))));
    grows(counts(trail => trail.flags.at(-1)! / (trail.flags.length - 1)));
  });
  test("brings in one thing after the other, and the first has none of them", () => {
    const first = [(trail: Trail) => trail.hurdles.length, stairs, (trail: Trail) => wide(trail).length, (trail: Trail) => trail.ice.filter(Boolean).length]
      .map(measure => counts(measure).findIndex(mean => mean > 0) + 1);
    expect(first).toEqual([2, 4, 6, 8]);
  });
});

describe("each level of Wobbly Tower", () => {
  /** The least that any block stands on or carries. */
  const narrowest = (blocks: Blocks) => Math.min(...blocks.heights.flatMap((_, i) => [blocks.parts[i * 4 + 1]! - blocks.parts[i * 4]!, blocks.parts[i * 4 + 3]! - blocks.parts[i * 4 + 2]!]));
  test("has a line at least as high", () => rises(perLevel(Blocks, blocks => blocks.tops.at(-1)!)));
  test("has narrower blocks", () => rises(perLevel(Blocks, blocks => -narrowest(blocks)).map(wide => wide + 4)));
  test("has a longer rope", () => rises(perLevel(Blocks, blocks => blocks.rope)));
  test("has at least as many blocks between two clamps", () => rises(perLevel(Blocks, blocks => blocks.section)));
  test("has more wind, and none at first", () => {
    const wind = perLevel(Blocks, blocks => blocks.wind);
    expect(wind.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    rises(wind.slice(5));
  });
});

describe("each level of Mirror Relay", () => {
  /** The average over all the boards of each level. */
  const boards = (measure: (map: Board) => number) => LEVELS.map(level => mean(Array.from({ length: MAPS / 4 }, (_, seed) => {
    const map = new Board(), all: number[] = [];
    for (let nth = 0; nth === 0 || nth < map.crystals; nth++) {
      map.build(seed * 97 + 1, level, nth);
      all.push(measure(map));
    }
    return mean(all);
  })));
  test("has more crystals, or more of them unlike the plain ones", () => {
    const crystals = boards(map => map.crystals), odd = boards(map => map.fixed || map.track > 0 ? 1 : 0).map((part, i) => part * crystals[i]!);
    rises(crystals);
    LEVELS.slice(1).forEach((_, i) => expect(crystals[i + 1]! + odd[i + 1]!).toBeGreaterThan(crystals[i]! + odd[i]! + 0.9));
  });
  test("has smaller ones", () => rises(boards(map => 2 - map.crystalSize)));
  test("has more walls", () => rises(boards(map => map.walls.length / 4)));
  test("starts farther off", () => rises(boards(map => Math.abs(map.startFirst - map.aimFirst()) + Math.abs(map.startSecond - map.aimSecond()))));
  test("has more by the fixed mirror or on the move, and none of them at first", () => {
    const odd = boards(map => map.fixed || map.track > 0 ? 1 : 0);
    rises(odd);
    expect(odd.slice(0, 2)).toEqual([0, 0]);
    expect(odd.at(-1)).toBe(1);
  });
});
