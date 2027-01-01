// What a tilt, a key and a drag ask for, and what players are told to do.
import { describe, expect, test } from "bun:test";
import type { Game } from "../../src/games/game.ts";
import { GAMES } from "../../src/games/index.ts";
import { DRAG_FULL, DRAG_REST, dragAmount, KEY_SECONDS, ramp } from "../../src/hands.ts";
import { cardHint, meansOf, roundHint, tiltProblem } from "../../src/hints.ts";
import { between, FULL_TILT, follow, leanFrom, LEASH, REST_TILT, tiltAmount, wayUp, type TiltState } from "../../src/tilt.ts";

type Vector = readonly [number, number, number];
const RADIANS = Math.PI / 180;
/** The reading of a phone whose screen sees the way up so: the other way round than `wayUp`, for a turned screen too. */
function reading(up: Vector, turned: number): { beta: number; gamma: number } {
  const t = turned * RADIANS, x = up[0] * Math.cos(t) + up[1] * Math.sin(t), y = -up[0] * Math.sin(t) + up[1] * Math.cos(t);
  const upsideDown = up[2] < 0, flat = Math.hypot(x, up[2]);
  // gamma stays within 90 degrees, so beta goes past them when the screen faces down.
  const gamma = Math.asin(Math.max(-1, Math.min(1, (upsideDown ? x : -x) / flat))) / RADIANS;
  const beta = Math.atan2(y, upsideDown ? -flat : flat) / RADIANS;
  return { beta, gamma };
}
/** Held with its top raised so many degrees, then leaned to the player's right and away from them. */
function held(raised: number, right: number, forward: number): Vector {
  const a = (raised - forward) * RADIANS, r = right * RADIANS;
  return [-Math.sin(r), Math.sin(a) * Math.cos(r), Math.cos(a) * Math.cos(r)];
}
function lean(raised: number, turned: number, right: number, forward: number) {
  const see = (up: Vector) => { const { beta, gamma } = reading(up, turned); return wayUp(beta, gamma, turned); };
  return leanFrom(see(held(raised, 0, 0)), see(held(raised, right, forward)));
}

describe("tilting", () => {
  // Flat on a table, in the hand, near upright and beyond, where the browser's own angles jump.
  for (const raised of [0, 20, 45, 70, 85, 90, 95, 120]) for (const turned of [0, 90, 180, 270]) {
    test(`held at ${raised} degrees with the screen turned by ${turned}`, () => {
      const still = lean(raised, turned, 0, 0);
      expect(still.right).toBeCloseTo(0, 5);
      expect(still.forward).toBeCloseTo(0, 5);
      for (const angle of [-15, -6, 6, 15]) {
        const forward = lean(raised, turned, 0, angle), right = lean(raised, turned, angle, 0);
        expect(forward.forward).toBeCloseTo(angle, 4);
        expect(forward.right).toBeCloseTo(0, 4);
        expect(right.right).toBeCloseTo(angle, 4);
        expect(Math.abs(right.forward)).toBeLessThan(0.01);
      }
    });
  }
  test("the start is level however crooked the phone is held", () => {
    const crooked = wayUp(50, 25, 0);
    const { right, forward } = leanFrom(crooked, crooked);
    expect(Math.hypot(right, forward)).toBeLessThan(1e-9);
  });
  test("the edge of the browser's angles isn't felt", () => {
    // The same way of holding it, told in two ways.
    const a = wayUp(89.9, 10, 0), b = wayUp(90.1, -10, 0);
    const { right, forward } = leanFrom(a, b);
    expect(Math.hypot(right, forward)).toBeLessThan(1);
  });
  describe("what is level follows the player", () => {
    /** The lean to the right after holding the phone like that for some seconds, as the game sees it. */
    const after = (level: Vector, up: Vector, seconds: number) => {
      let at = level as ReturnType<typeof wayUp>;
      for (let i = 0; i < seconds * 60; i++) at = follow(at, up, 1 / 60);
      return { level: at, lean: leanFrom(at, up).right };
    };
    test("a lean of ten seconds is hardly lost", () => {
      expect(after(held(50, 0, 0), held(50, 15, 0), 10).lean).toBeGreaterThan(13);
    });
    test("a round that started crooked is even after a while", () => {
      const { level } = after(held(50, 7, 0), held(50, 0, 0), 40);
      const right = leanFrom(level, held(50, 15, 0)).right, left = leanFrom(level, held(50, -15, 0)).right;
      expect(Math.abs(right + left)).toBeLessThan(2);
    });
    test("nobody has to lean back further than the leash", () => {
      const { level, lean } = after(held(90, 0, 0), held(90, 60, 0), 1 / 60);
      expect(Math.abs(lean - LEASH)).toBeLessThan(1);
      expect(leanFrom(level, held(90, 60 - LEASH - FULL_TILT, 0)).right).toBeLessThan(-13);
    });
    test("half the way between two directions", () => {
      expect(leanFrom(held(50, 0, 0), between(held(50, 0, 0), held(50, 20, 0), 0.5)).right).toBeCloseTo(10, 5);
    });
  });
  test("a small lean does nothing, and the maximum comes at 15 degrees and stays", () => {
    expect([0, REST_TILT, -REST_TILT].map(tiltAmount).map(Math.abs)).toEqual([0, 0, 0]);
    expect([FULL_TILT, 40, -FULL_TILT, -90].map(tiltAmount)).toEqual([1, 1, -1, -1]);
    expect(tiltAmount(8.25)).toBeCloseTo(0.5, 5);
  });
});

test("a held key reaches the maximum in a quarter of a second, and lets go as fast", () => {
  let at = 0;
  const follow = (wish: number, seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) at = ramp(at, wish, 1 / 60); return at; };
  expect(follow(1, KEY_SECONDS / 2)).toBeGreaterThan(0.4);
  expect(at).toBeLessThan(0.6);
  expect(follow(1, KEY_SECONDS)).toBe(1);
  expect(follow(0, KEY_SECONDS + 0.02)).toBe(0);
  expect(follow(-1, 1)).toBe(-1);
});

test("a drag has the same maximum as a key and a tilt", () => {
  expect(Math.abs(dragAmount(DRAG_REST)) + Math.abs(dragAmount(-DRAG_REST))).toBe(0);
  expect([DRAG_FULL, -DRAG_FULL, 500].map(dragAmount)).toEqual([1, -1, 1]);
  expect(dragAmount((DRAG_FULL + DRAG_REST) / 2)).toBeCloseTo(0.5, 5);
});

describe("the hints", () => {
  /** One team tilts and the other presses. */
  const mixed: Pick<Game, "controls" | "each"> = { controls: [{ way: "sideways", name: "Crane" }, { way: "press", name: "Lower" }] };
  const games = [...GAMES, mixed];
  const everyJob = games.flatMap(game => [...game.controls.map(control => [control]), game.controls.slice(0, 2)].map(controls => ({ game, controls })));
  test("a computer is never told about tilting, dragging or a screen to hold", () => {
    expect(tiltProblem("none")).toBeUndefined();
    const all = [...games.map(game => cardHint(game, "none")), ...everyJob.map(({ game, controls }) => roundHint(game, controls, meansOf(undefined, "none")))];
    for (const hint of all) expect(hint).not.toMatch(/tilt|drag|screen|phone/i);
  });
  test("a phone is never told about keys or a mouse", () => {
    for (const tilt of ["ask", "waiting", "on", "refused", "failed", "silent", "still"] as TiltState[]) {
      const all = [...games.map(game => cardHint(game, tilt)), ...everyJob.map(({ game, controls }) => roundHint(game, controls, meansOf(undefined, tilt)))];
      for (const hint of all) {
        expect(hint).not.toBe("");
        expect(hint).not.toMatch(/key|space|mouse|←|W A S D/i);
      }
    }
  });
  test("each reason for no tilt has its own words, and says that dragging works", () => {
    const words = (["refused", "failed", "silent", "still"] as const).map(state => tiltProblem(state)!);
    expect(new Set(words).size).toBe(4);
    for (const each of words) expect(each).toMatch(/Drag here instead/);
    for (const state of ["waiting", "on"] as const) expect(tiltProblem(state)).toBeUndefined();
  });
});
