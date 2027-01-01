// Two Left Feet: what makes the robot fall, what doesn't, and that it always gets on.
import { describe, expect, test } from "bun:test";
import { Play, News } from "./match.ts"; // first, so that the match's files get its stand-ins
import { DOWN, FALL_TICKS, FEET, GRACE, LEFT, LIFTED, RIGHT, type Robot } from "../../src/sim/feet.ts";
import { HEEL, HURDLE, NOWHERE, STRIDE, TOE, Trail } from "../../src/sim/path.ts";
import { feetPilot, sightOf, type Sight } from "../pilots.ts";

const robotOf = (play: Play) => play.round as Robot;
function begin(players: number, level = 1): { play: Play; robot: Robot } {
  const play = new Play(players).start(FEET, level);
  return { play, robot: robotOf(play) };
}
/** Everyone of a team, whose seats are every second one, holds their button or lets go. */
function team(play: Play, leg: number, down: boolean): void {
  for (const { seat } of play.players) if (seat % 2 === leg) play.hold(seat, { left: down, right: down });
}
/** One step: a leg is held for so many ticks, and comes down. */
function step(play: Play, leg: number, ticks: number): void {
  team(play, leg, true);
  play.step(ticks);
  team(play, leg, false);
  play.step(15);
}

describe("a step", () => {
  test("is longer the longer it is held, up to a limit where the foot waits in the air", () => {
    const far = [10, 20, 30, 50, 90, 300].map(ticks => {
      const { play, robot } = begin(2);
      step(play, LEFT, ticks);
      expect(robot.setbacks).toBe(0);
      expect(robot.doing[LEFT]).toBe(DOWN);
      return robot.footX[LEFT]!;
    });
    for (let i = 1; i < 4; i++) expect(far[i]!).toBeGreaterThan(far[i - 1]! + 0.1);
    expect(Math.abs(far[5]! - far[4]!)).toBeLessThan(0.05);
  });
  test("called out blindly, left and right, gets through level 1 in half a minute without a fall", () => {
    const { play, robot } = begin(2);
    while (!robot.done && robot.ticks < 60 * 60) {
      const beat = play.tick % 110;
      team(play, LEFT, beat < 42);
      team(play, RIGHT, beat >= 55 && beat < 97);
      play.step();
    }
    expect(robot.done).toBe(true);
    expect(robot.setbacks).toBe(0);
    expect(robot.ticks / 60).toBeLessThan(33);
  });
  test.each([39, 47, 57])("in a brisk march, each leg %p of 90 ticks, passes the flags and wins", ticks => {
    const { play, robot } = begin(2);
    while (!robot.done && robot.ticks < 40 * 60) {
      team(play, LEFT, play.tick % 90 < ticks);
      team(play, RIGHT, (play.tick + 45) % 90 < ticks);
      play.step();
    }
    expect(robot.done).toBe(true);
    expect(robot.setbacks).toBe(0);
    expect(robot.progress).toBe(robot.path.flags.length - 2);
  });
  test("that only half of a team holds comes to an end by itself", () => {
    const { play, robot } = begin(4);
    for (const seat of [0, 1]) play.hold(seat, { left: true, right: true });
    for (let i = 0; i < 170; i++) {
      play.step();
      expect(robot.setbacks).toBe(0);
    }
    expect(robot.doing[LEFT]).toBe(DOWN);
    expect(robot.doing[RIGHT]).toBe(DOWN);
  });
  test("may begin while the other foot is still coming down", () => {
    const { play, robot } = begin(2);
    for (let i = 0; i < 8; i++) {
      team(play, i % 2, true);
      play.step(12); // the other one still holds on
      team(play, 1 - i % 2, false);
      play.step(33);
    }
    expect(robot.setbacks).toBe(0);
    expect(robot.footX[LEFT]!).toBeGreaterThan(4);
  });
});

describe("a fall", () => {
  test("comes from both feet in the air, only after a moment, and costs about a second", () => {
    const { play, robot } = begin(2);
    team(play, LEFT, true);
    team(play, RIGHT, true);
    play.step(Math.floor(GRACE * 60) - 3);
    expect(robot.setbacks).toBe(0);
    play.step(6);
    expect(robot.setbacks).toBe(1);
    expect(play.happened.filter(({ what }) => what === News.Setback)).toHaveLength(1);
    team(play, LEFT, false);
    team(play, RIGHT, false);
    play.step(FALL_TICKS);
    expect([robot.fallen, robot.doing[LEFT], robot.doing[RIGHT]]).toEqual([0, DOWN, DOWN]);
  });
  test("goes back to the last flag", () => {
    const { play, robot } = begin(2);
    for (let i = 0; robot.progress === 0; i++) step(play, i % 2, 45);
    const flag = robot.path.flags[1]!;
    for (let i = 0; i < 2; i++) step(play, robot.footX[LEFT]! < robot.footX[RIGHT]! ? LEFT : RIGHT, 45);
    team(play, LEFT, true);
    team(play, RIGHT, true);
    play.step(60);
    expect(robot.setbacks).toBe(1);
    play.step(FALL_TICKS);
    expect(Math.abs(robot.position.x - flag)).toBeLessThan(1);
  });
  test("isn't followed by another one when everybody holds on, and the legs work again", () => {
    const { play, robot } = begin(2);
    team(play, LEFT, true);
    team(play, RIGHT, true);
    play.step(300);
    expect(robot.setbacks).toBe(1);
    expect([robot.doing[LEFT], robot.doing[RIGHT]]).toContain(LIFTED);
  });
  test("comes from a foot let go over a gap or on top of a hurdle", () => {
    const trail = new Trail();
    trail.build(5, 6);
    const middle = (trail.hurdles[0]! * 2 + HEEL - TOE) / 2;
    expect(trail.landing(middle)).toBe(NOWHERE);
    expect(trail.landing(trail.hurdles[0]! - HURDLE - TOE - 0.1)).toBeGreaterThan(NOWHERE);
    for (const place of [middle, gapsOf(trail)[0]!.middle]) {
      const { play, robot } = begin(2, 6);
      Object.assign(robot, { path: trail });
      Object.assign(robot, { footX: [place, place - 0.9], footY: [0.9, 0], doing: [LIFTED, DOWN], most: [1, 0], least: [0, 0], split: [0, 0] });
      play.step(20);
      expect(robot.setbacks).toBe(1);
    }
  });
});

describe("a team that doesn't agree", () => {
  test("lifts its leg slower and lower the fewer press", () => {
    const [all, half] = [4, 2].map(pressing => {
      const { play, robot } = begin(8);
      for (let i = 0; i < pressing; i++) play.hold(i * 2, { left: true });
      play.step(20);
      return { x: robot.footX[LEFT]!, y: robot.footY[LEFT]! };
    });
    expect(half!.y).toBeGreaterThan(0.2);
    expect(half!.y).toBeLessThan(all!.y - 0.1);
    expect(half!.x).toBeLessThan(all!.x - 0.05);
  });
  for (const [what, other] of [["never presses", false], ["never lets go", true]] as const) {
    test(`still gets to the finish when one of two ${what}`, () => {
      const { play, robot } = begin(4);
      const pilots = [feetPilot(), feetPilot()];
      while (!robot.done && robot.ticks < 90 * 60) {
        const see = sightOf(robot) as unknown as Sight<Robot>;
        play.hold(0, { left: pilots[0]!(see, LEFT) > 0 });
        play.hold(1, { left: pilots[1]!(see, RIGHT) > 0 });
        play.hold(2, { left: other });
        play.step();
      }
      expect(robot.done).toBe(true);
      expect(robot.setbacks).toBeLessThan(4);
    });
  }
});

describe("a team with one who presses out of step", () => {
  /** Everybody else sees it a bit later than 0.1 seconds, each in their own way, and starts a step only with both feet down. */
  function among(players: number, level: number, lasts: () => number): { seconds: number; falls: number } {
    const { play, robot } = begin(players, level), seen: Sight<Robot>[] = [];
    const others = play.players.slice(0, -1).map(({ seat }, i) => ({ seat, late: 6 + i % 4 * 2, pilot: feetPilot(0.15) }));
    const odd = play.players.at(-1)!.seat;
    let presses = false, left = 0;
    while (!robot.done && robot.ticks < 240 * 60) {
      seen.push(sightOf(robot) as unknown as Sight<Robot>);
      for (const { seat, late, pilot } of others) play.hold(seat, { left: pilot(seen[Math.max(0, seen.length - 1 - late)]!, seat % 2) > 0 });
      if (--left <= 0) [presses, left] = [!presses, lasts()];
      play.hold(odd, { left: presses });
      play.step();
    }
    return { seconds: robot.ticks / 60, falls: robot.setbacks };
  }
  const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;
  // Nobody is as exact as a clock. One who was could make the same wrong step for ever.
  const rhythms = [["at random", () => 18 + Math.random() * 72], ["a second on and a second off", () => 57 + Math.random() * 6], ["in quick taps", () => 18 + Math.random() * 4]] as const;
  // About twice what it takes a team that agrees.
  for (const players of [4, 8]) for (const [what, lasts] of rhythms) for (const [level, seconds, falls] of [[1, 50, 2], [5, 95, 2], [10, 150, 4]] as const) {
    test(`${what}, ${players} players, level ${level}: gets to the finish with few falls`, () => {
      const rounds = Array.from({ length: 5 }, () => among(players, level, lasts));
      if (process.env.SHOW) console.log(what, players, "players, level", level, "seconds", rounds.map(one => Math.round(one.seconds)).join(" "), "falls", rounds.map(one => one.falls).join(" "));
      for (const one of rounds) expect(one.seconds).toBeLessThan(seconds * 1.4);
      expect(middle(rounds.map(one => one.seconds))).toBeLessThan(seconds);
      expect(middle(rounds.map(one => one.falls))).toBeLessThanOrEqual(falls);
    });
  }
  test("doesn't lift a foot alone among four, and two of four do, but not while the other foot is up", () => {
    const { play, robot } = begin(8);
    play.hold(0, { left: true });
    play.step(60);
    expect(robot.doing[LEFT]).toBe(DOWN);
    team(play, RIGHT, true);
    play.step(10);
    play.hold(2, { left: true });
    play.step(20);
    expect([robot.doing[LEFT], robot.doing[RIGHT]]).toEqual([DOWN, LIFTED]);
    team(play, RIGHT, false);
    play.step(20);
    expect(robot.doing[LEFT]).toBe(LIFTED);
  });
  test("comes down in a gap only when all of them let go", () => {
    for (const [letting, falls] of [[4, 1], [3, 0]] as const) {
      const { play, robot } = begin(8, 6), trail = new Trail();
      trail.build(5, 6);
      const gap = gapsOf(trail)[0]!.middle;
      team(play, LEFT, true);
      play.step();
      Object.assign(robot, { path: trail, footX: [gap, gap - 0.9], footY: [0.9, 0], doing: [LIFTED, DOWN], most: [1, 0], least: [0, 0], split: [0, 0] });
      for (let i = 0; i < letting; i++) play.hold(i * 2, {});
      play.step(40);
      expect(robot.setbacks).toBe(falls);
      // And it is never left hanging.
      expect(robot.fallen > 0 || robot.doing[LEFT] === DOWN).toBe(true);
    }
  });
  test("still falls when two whole teams lift a leg each", () => {
    const { play, robot } = begin(8);
    team(play, LEFT, true);
    team(play, RIGHT, true);
    play.step(60);
    expect(robot.setbacks).toBe(1);
  });
});

/** The gaps in the ground, by their middle and width. */
function gapsOf(trail: Trail): { middle: number; wide: number }[] {
  return trail.ice.slice(1).flatMap((_, i) => {
    const from = trail.blocks[i * 3 + 1]!, to = trail.blocks[i * 3 + 3]!;
    return to - from > 0.01 ? [{ middle: (from + to) / 2, wide: to - from }] : [];
  });
}

test("no place on any way is a dead end", () => {
  for (let level = 1; level <= 10; level++) for (let seed = 1; seed < 60; seed++) {
    const trail = new Trail();
    trail.build(seed * 331, level);
    // From wherever a foot can stand, the other one gets further in two steps at most: to the edge, and across.
    const goal = trail.flags.at(-1)!;
    const next = (x: number) => {
      let best = x;
      for (let to = x + STRIDE; to > x; to -= 0.02) if (trail.landing(to) > best) { best = trail.landing(to); break; }
      return best;
    };
    for (let from = 0; from < goal; from += 0.37) {
      const x = trail.landing(from);
      if (x === NOWHERE) continue;
      const far = next(next(x));
      expect(far - x).toBeGreaterThan(0.6);
      // A foot that is held as long as it can be never has to come down in a gap that is too wide for it.
      const end = trail.stretch(x, x + STRIDE);
      if (trail.landing(end) === NOWHERE) expect(next(x)).toBeGreaterThan(x + 0.3);
    }
  }
});

test("a clumsy pair gets there too, with some falls", () => {
  // They see it 0.2 seconds late, misjudge where a foot is, let go early and start before the other foot is down.
  for (const [level, most] of [[1, 60], [5, 120], [10, 300]] as const) {
    const falls: number[] = [], times = Array.from({ length: 7 }, () => {
      const { play, robot } = begin(2, level), seen: Sight<Robot>[] = [], pilots = [feetPilot(0.2), feetPilot(0.2)];
      const legs = pilots.map(() => ({ holds: false, since: 0, off: 0, lets: 90, hasty: false }));
      while (!robot.done && robot.ticks < 1600 * 60) {
        seen.push(sightOf(robot) as unknown as Sight<Robot>);
        const see = seen[Math.max(0, seen.length - 13)]!;
        legs.forEach((leg, i) => {
          if (++leg.since <= 15) return;
          const other = 1 - i, footX = see.footX.map((x, foot) => foot === i && leg.holds ? x + leg.off : x);
          let holds = pilots[i]!({ ...see, footX }, i) > 0;
          if (leg.holds && leg.since > leg.lets) holds = false;
          if (!leg.holds && leg.hasty && see.doing[i] === DOWN && see.footX[other]! > see.footX[i]! + 0.6) holds = true;
          if (holds === leg.holds) return;
          Object.assign(leg, { holds, since: 0, off: (Math.random() - 0.5) * 0.8, lets: Math.random() < 0.08 ? 15 + Math.random() * 30 : 90, hasty: Math.random() < 0.15 });
          team(play, i, holds);
        });
        play.step();
      }
      expect(robot.done).toBe(true);
      falls.push(robot.setbacks);
      return robot.ticks / 60;
    }).sort((a, b) => a - b);
    if (process.env.SHOW) console.log("clumsy, level", level, "seconds", times.map(Math.round).join(" "), "falls", falls.sort((a, b) => a - b).join(" "));
    expect(times[3]!).toBeLessThan(most);
  }
});
