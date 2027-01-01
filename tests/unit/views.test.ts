// What a player sees of a round whose page guessed wrong, or that they joined late.
import { expect, test } from "bun:test";
import "./match.ts"; // first, so that the match's files get its stand-ins
import { Box3, Mesh, type Object3D } from "three/webgpu";
import { Rises } from "../../src/games/rises.ts";
import { blocksOf } from "../../src/games/tower.ts";
import { TowerView } from "../../src/games/tower-view.ts";
import type { Tower } from "../../src/sim/tower.ts";

/** Shows a number that goes through these values, each for so many ticks, and counts how often it is news. */
function news(...steps: readonly (readonly [count: number, ticks: number])[]): number {
  const rises = new Rises(), round = { ticks: 0 };
  let told = 0;
  for (const [count, ticks] of steps) for (let i = 0; i < ticks; i++, round.ticks++) told += Number(rises.risen(round, count));
  return told;
}
test("a number that rises is news once, also when the page guessed it too early", () => {
  expect(news([0, 50], [1, 50], [2, 50])).toBe(2);
  expect(news([0, 50], [1, 5], [0, 8], [1, 50])).toBe(1);
  expect(news([0, 50], [1, 5], [0, 4], [1, 3], [0, 6], [1, 50], [2, 50])).toBe(2);
});
test("it is news again after a guess that never came true, and after blocks that are gone", () => {
  expect(news([0, 50], [1, 5], [0, 90], [1, 50])).toBe(2);
  expect(news([0, 50], [3, 200], [1, 90], [2, 50])).toBe(2);
});
test("what was there when the player came isn't news, and each round begins anew", () => {
  expect(news([4, 50])).toBe(0);
  const rises = new Rises(), first = { ticks: 9 }, second = { ticks: 0 };
  expect([rises.risen(first, 0), rises.risen(first, 3), rises.risen(undefined, 0), rises.risen(second, 0), rises.risen(second, 1)]).toEqual([false, true, false, false, true]);
});

/** A tower of two blocks with the third on the hook. */
function standing(): Tower {
  const seed = 5, level = 1, blocks = blocksOf(seed, level);
  return {
    seed, level, ticks: 500, setbacks: 0, done: false, crane: 0.4, lift: blocks.topOf(2) + 4, rope: 2.5, angle: 0, xs: [0.5, 0.7], fast: 0, bend: 0,
    fetch: 0, tipping: 0, tip: 0, touching: true, slip: 30, progress: 2,
  } as unknown as Tower;
}
function showing(round: Tower): { view: TowerView; show: (change: Partial<Tower>, frames?: number) => void } {
  const view = new TowerView();
  view.fit(800, 600, { top: 0, right: 0, bottom: 0, left: 0 }, false);
  return { view, show: (change, frames = 1) => {
    Object.assign(round, change);
    for (let i = 0; i < frames; i++, round.ticks++) view.show({ round, pushes: [], now: round.ticks / 60, seconds: 1 / 60 });
  } };
}
const meshes = (root: Object3D) => { let count = 0; root.traverse(one => { if (one instanceof Mesh) count++; }); return count; };

test("a block that falls, is back on the hook and falls after all is one falling block", () => {
  const { view, show } = showing(standing());
  show({}, 5);
  const before = meshes(view.scene);
  show({ setbacks: 1, slip: 0, fetch: 70, touching: false }, 4);
  const falling = meshes(view.scene) - before;
  expect(falling).toBeGreaterThan(0);
  show({ setbacks: 0, slip: 34, fetch: 0, touching: true }, 5);
  show({ setbacks: 1, slip: 0, fetch: 70, touching: false }, 4);
  expect(meshes(view.scene) - before).toBe(falling);
});

test("the clamp reaches from the mast to the tower, whenever the player came", () => {
  const reach = (change: Partial<Tower>[]) => {
    const { view, show } = showing(standing());
    for (const one of change) show(one, 2);
    const box = new Box3().setFromObject(view.scene.getObjectByName("5 1 2")!);
    return [box.min.x, box.max.x];
  };
  const there = reach([{}, { fetch: 60 }, { fetch: 20 }, { fetch: 0, fast: 2 }]), late = reach([{ fetch: 0, fast: 2 }]);
  late.forEach((x, i) => expect(x).toBeCloseTo(there[i]!, 5));
  expect(late[0]!).toBeLessThan(-3.9);
  expect(late[0]!).toBeGreaterThan(-4.5);
});
