import { expect, test } from "bun:test";
import { Vec3 } from "@purrnet/cheetah";
import { Corrections } from "../../devlog/corrections.ts";
import { PlayerInput } from "../../src/input.ts";
import { FAST_SPEED, Player, WALK_SPEED } from "../../src/sim/player.ts";
import { STICK_RADIUS, STICK_REST, stickMove } from "../../src/touch.ts";

const TICK = 1 / 60;

function newInput(): { input: PlayerInput; key: (type: string, code: string) => void } {
  const window = new EventTarget();
  Object.assign(globalThis, { window });
  const input = new PlayerInput(new EventTarget() as HTMLCanvasElement);
  return { input, key: (type, code) => window.dispatchEvent(Object.assign(new Event(type), { code })) };
}
/** Units per second. */
function speed(input: PlayerInput): number {
  const from = new Vec3(0, 10, 0), c = input.read();
  return Player.move(from, Player.look(0.7, 0.3), c.forward, c.right, c.up, c.fast, TICK).distance(from) / TICK;
}

test("the stick rests in the middle, grows with the distance and stops at the edge", () => {
  expect(stickMove(0, 0)).toEqual({ right: 0, forward: 0 });
  expect(stickMove(STICK_REST, 0)).toEqual({ right: 0, forward: 0 });
  expect(stickMove((STICK_REST + STICK_RADIUS) / 2, 0)).toEqual({ right: 0.5, forward: 0 });
  expect(stickMove(0, -STICK_RADIUS)).toEqual({ right: 0, forward: 1 });
  expect(stickMove(0, 1e6)).toEqual({ right: 0, forward: -1 });
  const corner = stickMove(500, -500);
  expect(Math.hypot(corner.right, corner.forward)).toBeCloseTo(1);
  expect(corner.right).toBeCloseTo(corner.forward);
});

test("half a push flies at half the speed", () => {
  const { input } = newInput();
  Object.assign(input.touch, stickMove((STICK_REST + STICK_RADIUS) / 2, 0));
  expect(speed(input)).toBeCloseTo(WALK_SPEED / 2, 2);
  input.touch.fast = true;
  expect(speed(input)).toBeCloseTo(FAST_SPEED / 2, 2);
});

test("the stick, the buttons and the keys together are no faster than one of them", () => {
  const { input, key } = newInput();
  for (const code of ["KeyW", "KeyD", "Space"]) key("keydown", code);
  expect(speed(input)).toBeCloseTo(WALK_SPEED, 2);
  Object.assign(input.touch, stickMove(60, -60), { up: 1 });
  expect(speed(input)).toBeCloseTo(WALK_SPEED, 2);
  key("keydown", "ShiftLeft");
  input.touch.fast = true;
  expect(speed(input)).toBeCloseTo(FAST_SPEED, 2);
});

test("keys that partly cancel out still fly at full speed, as before the stick", () => {
  const from = new Vec3(0, 10, 0);
  expect(Player.move(from, Player.look(0, -1.2), 1, 0, 1, false, TICK).distance(from)).toBeCloseTo(WALK_SPEED * TICK);
});

test("a correction after a freeze, when the match goes back some ticks, is counted", () => {
  const meter = new Corrections(), at = new Vec3(0, 5, 0), still = { yaw: 0, pitch: 0, forward: 0, right: 0, up: 0, fast: false };
  let tick = 0;
  while (tick < 40) meter.frame(++tick, 1, still, at);
  meter.frame(56, 1, still, at); // the freeze ends, and the key was let go in it
  for (tick = 44; tick <= 100; tick += 4) meter.frame(tick, 1, still, at.add(new Vec3(Math.min(2, (tick - 40) / 12), 0, 0)));
  const { corrections, furthest } = meter.take();
  expect(corrections).toBe(1);
  expect(furthest).toBeCloseTo(2, 1);
});

test("a correction is counted once with its distance, and flying alone is none", () => {
  const meter = new Corrections(), moves = { yaw: 0.4, pitch: 0.1, forward: 1, right: 0.3, up: 0, fast: false };
  let from = new Vec3(0, 5, 0), to = from, tick = 0;
  const fly = (frames: number, off: (frame: number) => number) => {
    for (let i = 0; i < frames; i++) {
      from = to;
      to = Player.move(from, Player.look(moves.yaw, moves.pitch), moves.forward, moves.right, moves.up, moves.fast, TICK);
      meter.frame(++tick, 0.5, moves, from.lerp(to, 0.5).add(new Vec3(off(i), 0, 0)));
    }
  };
  fly(120, () => 0);
  expect(meter.take()).toEqual({ corrections: 0, furthest: 0, corrected: 0 });
  fly(60, i => Math.min(0.5, i * 0.05)); // eased in over ten frames
  const { corrections, furthest, corrected } = meter.take();
  expect(corrections).toBe(1);
  expect(furthest).toBeCloseTo(0.5, 2);
  expect(corrected).toBeCloseTo(0.5, 2);
  expect(meter.take().corrections).toBe(0);
});
