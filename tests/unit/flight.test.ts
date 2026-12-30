// The rules of flight, run as plain TypeScript. tests/tabs.ts checks the compiled match.
import { expect, test } from "bun:test";
import { Vec3 } from "@purrnet/cheetah";
import { LOOK_SPEED, PlayerInput } from "../../src/input.ts";
import { camera, multiply, placed } from "../../src/render/matrix.ts";
import { FAST_SPEED, MAX_PITCH, MIN_HEIGHT, Player, WALK_SPEED } from "../../src/sim/player.ts";

const TICK = 1 / 60;
const CUBE = new Vec3(0, 2, 0);

function newInput(): PlayerInput {
  Object.assign(globalThis, { window: new EventTarget() });
  return new PlayerInput(new EventTarget() as HTMLCanvasElement);
}

/** Where `point` lands on the screen, from -1 to 1. */
function onScreen(point: Vec3, eye: Vec3, yaw: number, pitch: number) {
  const m = multiply(camera({ eye, yaw, pitch }, 1.6), placed(point, { x: 0, y: 0, z: 0, w: 1 }));
  return { x: m[12]! / m[15]!, y: m[13]! / m[15]!, inFront: m[15]! > 0 };
}

test.each([0, 1, 2, 3])("seat %i starts with the cube in the middle of the screen", seat => {
  const input = newInput(), eye = Player.start(seat);
  input.face(eye, CUBE);
  const at = onScreen(CUBE, eye, input.controls.yaw, input.controls.pitch);
  expect(at.inFront).toBe(true);
  expect(at.x).toBeCloseTo(0);
  expect(at.y).toBeCloseTo(0);
});

test("everyone starts in view of whoever opened the room", () => {
  const input = newInput(), eye = Player.start(0);
  input.face(eye, CUBE);
  for (const seat of [1, 2, 3]) {
    const at = onScreen(Player.start(seat), eye, input.controls.yaw, input.controls.pitch);
    expect(at.inFront).toBe(true);
    expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThan(0.9);
  }
});

test("forward moves toward what the camera faces, at walking speed", () => {
  const input = newInput(), eye = Player.start(0);
  input.face(eye, CUBE);
  const to = Player.move(eye, Player.look(input.controls.yaw, input.controls.pitch), 1, 0, 0, false, TICK);
  expect(eye.distance(CUBE) - to.distance(CUBE)).toBeCloseTo(WALK_SPEED * TICK);
});

test("right moves toward the right of the screen", () => {
  const eye = Player.start(0), yaw = 2.2, pitch = -0.4;
  const to = Player.move(eye, Player.look(yaw, pitch), 5, 0.1, 0, true, TICK);
  const straight = Player.move(eye, Player.look(yaw, pitch), 5, 0, 0, true, TICK);
  expect(onScreen(straight, eye, yaw, pitch).x).toBeCloseTo(0);
  expect(onScreen(to, eye, yaw, pitch).x).toBeGreaterThan(0.005);
});

test("moving diagonally is no faster", () => {
  const from = new Vec3(0, 10, 0);
  const to = Player.move(from, Player.look(0.7, 0.3), 1, 1, 1, true, TICK);
  expect(to.distance(from)).toBeCloseTo(FAST_SPEED * TICK);
});

test("moving the mouse right turns right, and down looks down, within limits", () => {
  const input = newInput();
  input.turn(100, 100);
  expect(input.controls.yaw).toBeCloseTo(100 * LOOK_SPEED);
  const facing = Player.look(input.controls.yaw, input.controls.pitch).rotate(Vec3.back);
  expect(facing.x).toBeGreaterThan(0);
  expect(facing.y).toBeLessThan(0);
  input.turn(0, 1e6);
  expect(input.controls.pitch).toBe(-MAX_PITCH);
});

test("the match limits pitch and height whatever a player sends", () => {
  expect(Player.look(0, 50)).toEqual(Player.look(0, MAX_PITCH));
  let at = Player.start(0);
  for (let i = 0; i < 600; i++) at = Player.move(at, Player.look(0, -1), 1, 0, 0, true, TICK);
  expect(at.y).toBe(MIN_HEIGHT);
});
