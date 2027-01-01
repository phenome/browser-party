// What makes a level harder than the one before it.
import { describe, expect, test } from "bun:test";
import "./match.ts"; // first, so that the match's files get its stand-ins
import { Blocks } from "../../src/sim/blocks.ts";
import { Course } from "../../src/sim/course.ts";
import { Maze } from "../../src/sim/maze.ts";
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
