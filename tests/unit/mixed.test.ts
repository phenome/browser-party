// A game in which one team tilts and the other presses, and someone alone does both: what their hands ask for, and what
// the match and the page make of it.
import { beforeEach, describe, expect, test } from "bun:test";
import { Play } from "./match.ts"; // first, so that the match's files get its stand-ins
import type { Game } from "../../src/games/game.ts";
import { Hands } from "../../src/hands.ts";
import { cardHint, roundHint, tiltProblem } from "../../src/hints.ts";
import { Jobs } from "../../src/sim/jobs.ts";
import { membersOf, pushOn } from "../../src/teams.ts";

const WIDE = 400;
const canvas = Object.assign(new EventTarget(), { setPointerCapture() {} });
let phone = false, allowed = true;
/** As much of a browser as Hands and Tilt need. */
beforeEach(() => {
  phone = false;
  allowed = true;
  Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { DeviceOrientationEvent: { get requestPermission() { return allowed ? undefined : async () => "denied"; } } }),
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    screen: { orientation: Object.assign(new EventTarget(), { angle: 0 }) },
    matchMedia: () => ({ matches: phone }),
    innerWidth: WIDE,
  });
});

const send = (to: EventTarget, type: string, fields: object) => to.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
const key = (code: string, down = true) => send(window, down ? "keydown" : "keyup", { code });
const finger = (id: number, type: "down" | "move" | "up", x: number, y = 300) =>
  send(type === "up" ? window : canvas, `pointer${type}`, { pointerId: id, button: 0, clientX: x, clientY: y });
const lean = (gamma: number) => send(window, "deviceorientation", { beta: 50, gamma });

function playing(tilting: boolean, pressing: boolean): Hands {
  const hands = new Hands(canvas as unknown as HTMLElement);
  hands.start();
  hands.use(tilting, pressing);
  return hands;
}
/** What they ask for once a key or a tilt had the time to arrive. */
function asks(hands: Hands) {
  for (let i = 0; i < 60; i++) hands.read(1 / 60);
  const { x, left, right } = hands.read(1 / 60);
  return { x: Math.round(x * 100) / 100, left, right };
}
const both = { left: true, right: true }, none = { left: false, right: false };

/** Held level, and then leaned to the right. */
function tiltingPhone(pressing = true): Hands {
  phone = true;
  const hands = playing(true, pressing);
  lean(0);
  lean(0.1);
  asks(hands);
  lean(30);
  return hands;
}
async function phoneWithoutTilt(tilting = true, pressing = true): Promise<Hands> {
  phone = true;
  allowed = false;
  const hands = playing(tilting, pressing);
  await hands.tilt.ask();
  expect(hands.tilt.state).toBe("refused");
  return hands;
}

describe("someone with a tilt and a button", () => {
  test("moves with the arrows on a computer, and only Space presses", () => {
    const hands = playing(true, true);
    for (const [code, x] of [["ArrowLeft", -1], ["KeyD", 1]] as const) {
      key(code);
      expect(asks(hands)).toEqual({ x, ...none });
      key("Space");
      expect(asks(hands)).toEqual({ x, ...both });
      key(code, false);
      expect(asks(hands)).toEqual({ x: 0, ...both });
      key("Space", false);
      expect(asks(hands)).toEqual({ x: 0, ...none });
    }
  });
  test("presses with the mouse anywhere, and doesn't drag with it", () => {
    const hands = playing(true, true);
    key("ArrowRight");
    finger(1, "down", 50);
    finger(1, "move", 20);
    expect(asks(hands)).toEqual({ x: 1, ...both });
    finger(1, "up", 20);
    expect(asks(hands)).toEqual({ x: 1, ...none });
  });
  test("tilts on while a finger presses, wherever it is", () => {
    const hands = tiltingPhone();
    expect(asks(hands)).toEqual({ x: 1, ...none });
    for (const x of [50, 350]) {
      finger(1, "down", x);
      finger(1, "move", x + 100);
      expect(asks(hands)).toEqual({ x: 1, ...both });
      finger(1, "up", x);
      expect(asks(hands)).toEqual({ x: 1, ...none });
    }
    expect(hands.device).toBe("tilt");
  });
  test("drags with one thumb and presses with the other where tilting doesn't work, in any order", async () => {
    const hands = await phoneWithoutTilt();
    finger(1, "down", 100);
    finger(1, "move", 190);
    expect(asks(hands)).toEqual({ x: 1, ...none });
    finger(2, "down", 300);
    finger(2, "move", 150); // it stays a press wherever it goes
    expect(asks(hands)).toEqual({ x: 1, ...both });
    finger(1, "move", 250);
    expect(asks(hands)).toEqual({ x: 1, ...both });
    finger(1, "up", 250);
    expect(asks(hands)).toEqual({ x: 0, ...both });
    finger(3, "down", 100);
    finger(3, "move", 10);
    expect(asks(hands)).toEqual({ x: -1, ...both });
    finger(2, "up", 150);
    expect(asks(hands)).toEqual({ x: -1, ...none });
  });
  test("who was dragging when they got the button as well goes on dragging", async () => {
    const hands = await phoneWithoutTilt(true, false);
    finger(1, "down", 300);
    finger(1, "move", 390);
    hands.use(true, true);
    expect(asks(hands)).toEqual({ x: 1, ...none });
  });
});

describe("someone with one of the two", () => {
  test("presses with any arrow, Space or finger", () => {
    const hands = playing(false, true);
    for (const code of ["ArrowLeft", "ArrowRight", "Space"]) {
      key(code);
      const { left, right } = asks(hands);
      expect(Jobs.push(2, 1, 2, 0, 0, left, right)).toBe(1);
      key(code, false);
    }
    for (const x of [50, 350]) {
      finger(1, "down", x);
      const { left, right } = asks(hands);
      expect(Jobs.push(2, 1, 2, 0, 0, left, right)).toBe(1);
      finger(1, "up", x);
    }
  });
  test("drags instead of tilting with any finger", () => {
    const hands = tiltingPhone(false);
    expect(asks(hands).x).toBe(1);
    finger(1, "down", 300);
    expect(asks(hands).x).toBe(0);
    finger(1, "move", 200);
    expect(asks(hands).x).toBe(-1);
  });
});
test("someone with two buttons has a half or an arrow for each", () => {
  const hands = playing(false, true);
  key("ArrowLeft");
  expect(asks(hands)).toMatchObject({ left: true, right: false });
  key("ArrowLeft", false);
  finger(1, "down", 350);
  expect(asks(hands)).toMatchObject({ left: false, right: true });
});

describe("the match and the page agree", () => {
  const SIDEWAYS = 0, PRESS = 1;
  function pushes(play: Play) {
    const members = membersOf(play.players.map(({ seat, job, still, x, y, left, right }) => ({ seat, job, still, x, y, left, right, isOwner: false })), {} as never);
    const match = { x: play.ask("sideways", SIDEWAYS), pressed: play.ask("pressed", PRESS) };
    expect({ x: pushOn(SIDEWAYS, members).x, pressed: pushOn(PRESS, members).pressed }).toEqual(match);
    return match;
  }
  test("on one player with both", () => {
    const play = new Play(1).start(0), hands = playing(true, true);
    const step = () => { asks(hands); play.hold(0, { ...hands.read(0) }); play.step(); return pushes(play); };
    key("ArrowRight");
    expect(step()).toEqual({ x: 1, pressed: 0 });
    key("Space");
    expect(step()).toEqual({ x: 1, pressed: 1 });
    key("ArrowRight", false);
    expect(step()).toEqual({ x: 0, pressed: 1 });
  });
  test("on two teams, of which a part presses", () => {
    const play = new Play(5).start(0);
    play.hold(0, { x: 1, right: true });
    play.hold(2, { x: 0.5 });
    play.hold(4, {});
    play.hold(1, { left: true });
    play.step();
    expect(pushes(play)).toEqual({ x: 0.5, pressed: 0.5 });
    play.hold(3, { right: true });
    play.step();
    expect(pushes(play)).toEqual({ x: 0.5, pressed: 1 });
  });
});

describe("the hints", () => {
  const game: Pick<Game, "controls"> = { controls: [{ way: "sideways", name: "Crane" }, { way: "press", name: "Lower" }] };
  test("name both on the card, and both for someone alone", () => {
    for (const [state, means, moves, presses] of [["none", "keys", /arrow/i, /space/i], ["on", "tilt", /tilt/i, /hold/i], ["silent", "touch", /drag/i, /hold/i]] as const) {
      for (const hint of [cardHint(game, state), roundHint({}, game.controls, means)]) {
        expect(hint).toMatch(moves);
        expect(hint).toMatch(presses);
      }
    }
  });
  test("say where to drag when half the screen is the button", () => {
    expect(tiltProblem("silent", true)).toMatch(/on the left/);
    expect(tiltProblem("silent")).not.toMatch(/left/);
  });
  test("two buttons are for what the game says", () => {
    const buttons = [game.controls[1]!, game.controls[1]!];
    expect(roundHint({ each: "one for each leg" }, buttons, "tilt")).toMatch(/, one for each leg$/);
  });
});
