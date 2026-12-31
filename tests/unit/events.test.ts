// The log's events about the games: what is taken, how it reads, and how corrections are measured.
import { describe, expect, test } from "bun:test";
import { Corrections } from "../../devlog/corrections.ts";
import { describe as inWords, readBatch, readLine, type Line } from "../../devlog/events.ts";
import { GAMES } from "../../src/games/index.ts";

const NOW = Date.UTC(2026, 11, 30, 12);
const take = (event: object) => readBatch(JSON.stringify({ page: "0123abcd", sent: NOW, failed: 0, dropped: 0, events: [{ n: 1, at: NOW, ...event }] }))?.events[0];
const say = (event: object) => {
  const line = readLine(JSON.stringify({ time: "2026-12-30T12:00:00.000Z", page: "0123abcd", n: 1, ...event }));
  expect(line).toBeDefined();
  return inWords(line as Line);
};

test.each([
  [{ type: "voted", game: "Shared Marble" }, "voted for Shared Marble"],
  [{ type: "chosen", game: "Shared Marble", tie: false }, "THE VOTE: Shared Marble"],
  [{ type: "chosen", game: "Shadow Match", tie: true }, "THE VOTE: Shadow Match, by tiebreak"],
  [{ type: "round_started", game: "Shadow Match", players: 1 }, "ROUND of Shadow Match started, 1 player"],
  [{ type: "role", game: "Shared Marble", role: "left and right and forward and back" }, "has left and right and forward and back in Shared Marble"],
  [{ type: "setback", game: "Shared Marble", nth: 2 }, "Shared Marble: fall number 2"],
  [{ type: "setback", game: "One Engine Each", nth: 1 }, "One Engine Each: crash number 1"],
  [{ type: "finished", game: "One Engine Each", seconds: 61.25 }, "ROUND of One Engine Each finished in 61.25 s"],
  [{ type: "back_to_games", game: "One Engine Each", asked: 2 }, "ROUND of One Engine Each ended: 2 players asked to go back"],
  [{ type: "control", control: "tilt" }, "plays with tilt"],
  [{ type: "tilt_problem", problem: "failed", reason: "NotAllowedError: no tap" }, "no tilt: asking for it failed (NotAllowedError: no tap)"],
  [{ type: "round_started", game: "Shadow Match", level: 3, players: 2 }, "ROUND of Shadow Match started at level 3, 2 players"],
  [{ type: "tilt_problem", problem: "still" }, "no tilt: the readings stopped changing"],
  [{ type: "tilt_problem", problem: "silent" }, "no tilt: allowed, but no readings came"],
])("%p is taken and reads well", (event, words) => {
  expect(take(event)).toMatchObject(event);
  expect(say(event)).toBe(words);
});

test.each([
  { type: "voted" }, { type: "voted", game: "" }, { type: "voted", game: "a\u001b[31m" }, { type: "voted", game: "x".repeat(61) },
  { type: "voted", game: 3 }, { type: "voted", game: "Shared Marble", seat: 1 }, { type: "chosen", game: "Shared Marble", tie: "yes" },
  { type: "round_started", game: "Shared Marble", players: -1 }, { type: "role", game: "Shared Marble", role: "<b>" },
  { type: "setback", game: "Shared Marble", nth: 1.5 }, { type: "finished", game: "Shared Marble", seconds: "3" },
  { type: "back_to_games", game: "Shared Marble" }, { type: "control", control: "gamepad" },
  { type: "tilt_problem", problem: "none" }, { type: "tilt_problem", problem: "failed", reason: "a".repeat(301) },
])("%p is refused", event => expect(take(event)).toBeUndefined());

test("every game's name and jobs can be logged", () => {
  for (const { name, controls } of GAMES) {
    expect(take({ type: "voted", game: name })).toBeDefined();
    const all = controls.map(control => control.name).join(" and ").toLowerCase();
    expect(take({ type: "role", game: name, role: all.slice(0, 60) })).toBeDefined();
    expect(take({ type: "role", game: name, role: controls.slice(0, 2).map(control => control.name).join(" and ").toLowerCase() })).toBeDefined();
  }
});

describe("corrections", () => {
  const at = (tick: number, x: number) => ({ tick, x, y: 0, z: 0 });
  test("a right guess is none, and a wrong one counts by how far it was off", () => {
    const measure = new Corrections();
    measure.guessed(at(6, 1));
    measure.agreed(at(6, 1.001));
    expect(measure.take()).toEqual({ corrections: 0, furthest: 0, corrected: 0 });
    measure.guessed(at(12, 1));
    measure.agreed(at(12, 1.5));
    expect(measure.take()).toEqual({ corrections: 1, furthest: 0.5, corrected: 0.5 });
    expect(measure.take().corrections).toBe(0);
  });
  test("the first guess of a tick is the one the player saw", () => {
    const measure = new Corrections();
    measure.guessed(at(6, 0));
    measure.guessed(at(6, 2));
    measure.agreed(at(6, 2));
    expect(measure.take().furthest).toBe(2);
  });
  test("those that run together count as one, and later ones don't", () => {
    const measure = new Corrections();
    for (const tick of [6, 12, 18, 60]) measure.guessed(at(tick, 0));
    for (const [tick, off] of [[6, 0.2], [12, 0.6], [18, 0.4], [60, 0.1]] as const) measure.agreed(at(tick, off));
    const { corrections, furthest, corrected } = measure.take();
    expect([corrections, furthest]).toEqual([2, 0.6]);
    expect(corrected).toBeCloseTo(0.7, 9);
  });
  test("guesses from before a new match are forgotten", () => {
    const measure = new Corrections();
    measure.guessed(at(6, 0));
    measure.restart();
    measure.agreed(at(6, 5));
    expect(measure.take().corrections).toBe(0);
  });
});
