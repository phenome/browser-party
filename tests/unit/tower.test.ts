// Wobbly Tower: what stays up, what falls, and that there is always a way on.
import { describe, expect, test } from "bun:test";
import { Party, Phase, Play } from "./match.ts"; // first, so that the match's files get its stand-ins
import { Blocks } from "../../src/sim/blocks.ts";
import { HOLD_TICKS, REACH, TIP_TICKS, TOWER, type Tower } from "../../src/sim/tower.ts";
import { bestPlace, sightOf, towerPilot } from "../pilots.ts";

const PRESS = { left: true, right: true };

function begun(level = 1, players = 1): { play: Play; tower: Tower } {
  const play = new Play(players).start(TOWER, level);
  return { play, tower: play.round as Tower };
}
/** Hangs the block quietly `off` from the middle of the tower's top, and close above it. */
function hang(play: Play, tower: Tower, off: number): void {
  while (tower.fetch > 0) play.step();
  const high = tower.blocks.topOf(tower.xs.length) - tower.blocks.topOf(tower.fast);
  Object.assign(tower, { crane: tower.blocks.middle(tower.xs) + off + Blocks.bent(tower.bend, high), speed: 0, angle: 0, spin: 0, slip: 0 });
}
/** Lowers it from there until it is set down or has slipped off. */
function put(play: Play, tower: Tower, off: number): void {
  const { length } = tower.xs, { setbacks } = tower;
  hang(play, tower, off);
  play.hold(0, PRESS);
  for (let i = 0; i < 400 && tower.xs.length === length && tower.setbacks === setbacks; i++) play.step();
  play.hold(0, {});
}

test("a block is set down where it touches, and can be lifted off until then", () => {
  const { play, tower } = begun();
  hang(play, tower, 0.3);
  play.hold(0, PRESS);
  while (!tower.touching) play.step();
  play.hold(0, {});
  play.step(60);
  expect(tower.touching as boolean).toBe(false);
  expect(tower.xs).toEqual([]);
  put(play, tower, 0.3);
  expect(tower.xs[0]).toBeCloseTo(0.3, 1);
  expect(tower.progress).toBe(1);
  expect(tower.setbacks).toBe(0);
});

test("one that hangs over the edge slips off only when it is pushed on, and one beside the tower never falls", () => {
  const { play, tower } = begun();
  hang(play, tower, 1.7);
  play.hold(0, PRESS);
  while (!tower.touching) play.step();
  play.step(10);
  play.hold(0, {});
  play.step(120);
  expect(tower.setbacks).toBe(0);
  put(play, tower, 1.7);
  expect(tower.setbacks).toBe(1);
  expect(tower.xs).toEqual([]);

  play.step(200);
  Object.assign(tower, { crane: REACH, xs: [-1.4], angle: 0, spin: 0, speed: 0 });
  tower.blocks.parts.splice(0, 4, -0.9, 0.9, -0.9, 0.9);
  play.hold(0, PRESS);
  play.step(300);
  expect(tower.setbacks).toBe(1);
  expect(tower.position.y).toBeGreaterThan(tower.blocks.topOf(1));
});

describe("a tower that isn't built straight", () => {
  test("leans more with each sloppy block, and then falls down to what still stands", () => {
    const { play, tower } = begun(3); // plain blocks, and the third is the last before a clamp
    const leans: number[] = [];
    while (!tower.tipping) {
      const width = tower.blocks.parts.slice(tower.xs.length * 4, tower.xs.length * 4 + 2).reduce((from, to) => to - from);
      put(play, tower, width * 0.4);
      if (tower.xs.length > 8) break;
      if (!tower.tipping) leans.push(Math.abs(tower.blocks.worst(tower.xs, tower.fast)));
    }
    expect(tower.tipping).toBeGreaterThan(0);
    expect(leans.length).toBeGreaterThan(1);
    expect(leans.at(-1)!).toBeGreaterThan(leans[0]!);
    // It takes its time to fall, and nothing counts as lost before.
    const { xs: { length }, setbacks } = tower; // one may have slipped off before
    play.step(TIP_TICKS - 5);
    expect(tower.xs.length).toBe(length);
    expect(tower.setbacks).toBe(setbacks);
    play.step(10);
    expect(tower.setbacks).toBe(setbacks + 1);
    expect(tower.xs.length).toBe(tower.tip);
    // What is left is a good start again.
    expect(Math.abs(tower.blocks.worst(tower.xs, tower.fast))).toBeLessThan(0.75);
  });
  test("is saved by a block to the other side", () => {
    const blocks = new Blocks();
    blocks.build(5, 3);
    const leaning = [0, 0.6, 0.9], before = Math.abs(blocks.worst(leaning, 0));
    expect(Math.abs(blocks.worst([...leaning, 0.2], 0))).toBeLessThan(before);
  });
  test("keeps what is made fast", () => {
    const { play, tower } = begun(1);
    put(play, tower, 0.9);
    put(play, tower, 0.2);
    play.step(200);
    expect(tower.fast).toBe(2);
    while (!tower.setbacks) put(play, tower, 1.15), play.step(TIP_TICKS + 5);
    expect(tower.xs.length).toBeGreaterThanOrEqual(2);
  });
});

test("a tower that stands goes on standing, whatever the wind and the crane do", () => {
  for (let run = 0; run < 8; run++) {
    const { play, tower } = begun(10);
    for (let i = 0; i < 4; i++) {
      put(play, tower, bestPlace(tower.blocks, tower.xs, tower.fast) - tower.blocks.middle(tower.xs) + (i % 2 ? 0.2 : -0.2));
      play.step(TIP_TICKS + 80);
    }
    const before = [...tower.xs], { setbacks } = tower;
    for (let i = 0; i < 60; i++) {
      play.hold(0, { x: i % 4 < 2 ? 1 : -1 });
      play.step(30);
    }
    expect(tower.xs).toEqual(before);
    expect(tower.setbacks).toBe(setbacks);
    expect(Math.abs(Blocks.bent(tower.bend, tower.blocks.topOf(tower.xs.length) - tower.blocks.topOf(tower.fast)))).toBeLessThan(1);
  }
});

test("the level is over once the last block has stood for a moment", () => {
  const { play, tower } = begun(1);
  for (let i = 0; i < 4; i++) { put(play, tower, 0); if (i < 3) play.step(100); }
  expect(tower.xs.length).toBe(4);
  play.step(HOLD_TICKS - 10);
  expect(tower.done).toBe(false);
  expect(Math.abs(tower.crane)).toBeLessThan(REACH);
  play.step(12);
  expect(tower.done).toBe(true);
});

describe("a team", () => {
  /** How fast the rope gets longer while so many of the second team's three press. */
  const lowers = (pressing: number) => {
    const { play, tower } = begun(1, 6);
    Object.assign(tower, { rope: tower.rope + 0.8 });
    [1, 3, 5].forEach((seat, i) => play.hold(seat, i < pressing ? PRESS : { x: 0.1 }));
    play.step(20);
    const from = tower.rope;
    play.step(10);
    return tower.rope - from;
  };
  test("lowers the faster the more of it press, and lets the hook rise when nobody does", () => {
    const speeds = [0, 1, 2, 3].map(lowers);
    speeds.slice(1).forEach((speed, i) => expect(speed).toBeGreaterThan(speeds[i]!));
    expect(speeds[0]).toBeLessThan(0);
    expect(speeds[2]).toBeGreaterThan(0);
  });
  test("still builds with one who does nothing in each", () => {
    const { play, tower } = begun(2, 4), pilot = towerPilot();
    while (Party.phase === Phase.Play && tower.ticks < 180 * 60) {
      const see = sightOf(tower) as Parameters<typeof pilot>[0], x = pilot(see, 0), down = pilot(see, 1) > 0.5;
      play.hold(0, { x });
      play.hold(1, { left: down, right: down });
      play.step();
    }
    expect(tower.done).toBe(true);
  });
});

/** What someone clumsy does: they see late, aim badly and for the middle only, tap, and let go at random. */
function clumsily(play: Play, tower: Tower, most: number): void {
  const LATE = 24, seen: Tower[] = [];
  let aimedFor = "", miss = 0, x = 0, key = 0, down = false, away = 0;
  while (Party.phase === Phase.Play && tower.ticks < most) {
    seen.push(sightOf(tower) as unknown as Tower);
    const see = seen[Math.max(0, seen.length - 1 - LATE)]!, { blocks } = tower, count = see.xs.length, block = `${count} ${see.setbacks}`;
    if (block !== aimedFor) [aimedFor, miss] = [block, (Math.random() + Math.random() - 1) * 0.8];
    let near = false;
    if (count < blocks.count && !see.fetch && !see.tipping) {
      const goal = blocks.middle(see.xs) + miss + Blocks.bent(see.bend, blocks.topOf(count) - blocks.topOf(see.fast));
      const off = goal - see.crane - see.speed * 0.5, hangs = Math.abs(goal - see.crane - see.rope * Math.sin(see.angle));
      near = Math.abs(off) < 0.8;
      key = Math.abs(off) > 0.3 ? Math.sign(off) : Math.abs(off) < 0.15 ? 0 : key;
      down = hangs < (down ? 0.7 : 0.3);
    } else [key, down] = [0, false];
    if (Math.random() < 0.005) away = 40;
    if (away-- > 0) down &&= Math.random() < 0.5;
    const wish = near && play.tick % 24 >= 12 ? 0 : key;
    x += Math.max(-1 / 15, Math.min(1 / 15, wish - x));
    play.hold(0, { x, left: down, right: down });
    play.step();
  }
}

test.each([1, 4, 7, 10])("someone clumsy gets there as well, at level %p", level => {
  for (let run = 0; run < 5; run++) {
    const { play, tower } = begun(level);
    clumsily(play, tower, 25 * 60 * 60); // most take one or two minutes
    expect(tower.done).toBe(true);
  }
});

test("the crane gets over a tower that has grown to a side", () => {
  for (const side of [-1, 1]) {
    const { play, tower } = begun(7);
    Object.assign(tower, { xs: [side * 3.6], fetch: 0 });
    play.hold(0, { x: side });
    play.step(300);
    expect(tower.crane * side).toBeGreaterThan(tower.blocks.middle(tower.xs) * side);
  }
});

test("there is a way on from any mess", () => {
  for (let run = 0; run < 12; run++) {
    const { play, tower } = begun(1 + run % 10), pilot = towerPilot();
    // Somebody holds anything for half a minute, and then somebody who can do it takes over.
    for (let i = 0; i < 60 && !tower.done; i++) {
      play.hold(0, { x: Math.random() * 2 - 1, ...(Math.random() < 0.6 ? PRESS : {}) });
      play.step(30);
    }
    const limit = tower.ticks + 150 * 60;
    while (!tower.done && tower.ticks < limit) {
      const see = sightOf(tower) as Parameters<typeof pilot>[0], down = pilot(see, 1) > 0.5;
      play.hold(0, { x: pilot(see, 0), left: down, right: down });
      play.step();
    }
    expect(tower.done).toBe(true);
  }
});
