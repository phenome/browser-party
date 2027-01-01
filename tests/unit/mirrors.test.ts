// Mirror Relay: where the light goes, that every board has a way for it and no short cut, and that anybody gets there.
import { describe, expect, test } from "bun:test";
import { Party, Phase, Play } from "./match.ts"; // first, so that the match's files get its stand-ins
import { CHEER_TICKS, DARK_TICKS, Mirrors, MIRRORS, WAKE_TICKS } from "../../src/sim/mirrors.ts";
import { Beam, Board, End, MOST_TURN } from "../../src/sim/rays.ts";
import { mirrorsPilot, sightOf, type Sight } from "../pilots.ts";

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** How far apart the seeds are that are tried. SEEDS=100 tries more of them. */
const EACH = Number(process.env.SEEDS ?? 1301);

/** Calls `see` with every board of a level, and the moments at which its crystal is in the middle and at both ends of its track. */
function boards(level: number, each: number, see: (map: Board, ticks: readonly number[], name: string) => void): void {
  for (let seed = 1; seed < 65521; seed += each) {
    const map = new Board();
    for (let nth = 0; nth === 0 || nth < map.crystals; nth++) {
      map.build(seed, level, nth);
      see(map, map.track ? [0, 210, 630] : [0], `seed ${seed}, crystal ${nth}`);
    }
  }
}

describe.each(LEVELS)("every board of level %p", level => {
  const beam = new Beam();
  test("can be lit wherever its crystal is, and never is at the start", () => boards(level, EACH, (map, ticks, name) => {
    expect(Math.abs(map.startFirst - map.aimFirst()), name).toBeGreaterThan(0.45);
    expect(Math.abs(map.startSecond - map.aimSecond()), name).toBeGreaterThan(0.45);
    for (const turn of [map.aimFirst(), map.aimSecond(), map.startFirst, map.startSecond]) expect(Math.abs(turn), name).toBeLessThan(MOST_TURN);
    for (const at of ticks) {
      beam.shine(map, map.aimFirst(), map.aimSecond(), at);
      beam.shine(map, map.aimFirst(), map.aimSecond() + beam.off, at);
      expect([beam.end, beam.caught], name).toEqual([End.Crystal, true]);
      expect(Math.abs(beam.off), name).toBeLessThan(0.001);
    }
  }));
  test("can be lit by hands that aren't quite steady", () => boards(level, EACH, (map, ticks, name) => {
    for (const at of ticks) for (const first of [-0.02, 0.02]) for (const second of [-0.015, 0.015]) {
      beam.shine(map, map.aimFirst() + first, map.aimSecond(), at);
      beam.shine(map, map.aimFirst() + first, map.aimSecond() + beam.off + second, at);
      expect([beam.end, beam.caught], name).toEqual([End.Crystal, true]);
    }
  }));
  test("needs both mirrors", () => boards(level, EACH * 5, (map, ticks, name) => {
    for (const at of ticks) for (let first = -MOST_TURN; first <= MOST_TURN; first += 0.01) for (const second of [-1, 0, 1]) {
      beam.shine(map, first, second, at);
      if (beam.end === End.Crystal) expect(beam.caught, name).toBe(true);
    }
  }));
});

test("a push to the right moves the light right, and a push forward moves it forward, on every board", () => {
  for (let seed = 1; seed < 65000; seed += 997) {
    const play = new Play(2).start(MIRRORS), round = play.round as Mirrors;
    round.map.build(seed, 1, seed % 3);
    Object.assign(round, { first: 0, second: 0 });
    const way = () => [Board.wayFirst(round.first).x, Board.waySecond(round.second, round.map.side).y];
    const [x, z] = way() as [number, number];
    play.hold(0, { x: 1 });
    play.hold(1, { y: 1 });
    play.step(10);
    expect(way()[0]).toBeGreaterThan(x + 0.02);
    expect(way()[1]).toBeLessThan(z - 0.02);
  }
});

test("the light ends at a wall and at a mirror's back, and is never lost", () => {
  const ends = new Set<number>(), beam = new Beam();
  boards(8, 9001, map => {
    for (let first = -MOST_TURN; first <= MOST_TURN; first += 0.02) for (let second = -MOST_TURN; second <= MOST_TURN; second += 0.2) {
      beam.shine(map, first, second, 0);
      ends.add(beam.end);
      expect(beam.points.length).toBeGreaterThanOrEqual(6);
      const [x, z] = beam.points.slice(-2) as [number, number];
      expect(Math.abs(x)).toBeLessThan(5.61);
      expect(Math.abs(z)).toBeLessThan(6.41);
    }
  });
  expect([...ends].sort()).toEqual([End.Edge, End.Wall, End.Back, End.Crystal]);
});

/** A round whose light is on the crystal. */
function lit(players: number): { play: Play; round: Mirrors } {
  const play = new Play(players).start(MIRRORS), round = play.round as Mirrors;
  Object.assign(round, { first: round.map.aimFirst(), second: round.map.aimSecond() });
  return { play, round };
}

test("a crystal wakes up after a moment of light, and a short slip only costs a part of it", () => {
  const { play, round } = lit(2), { second } = round;
  play.step(WAKE_TICKS - 20);
  round.second = second + 0.5;
  play.step(5);
  round.second = second;
  expect(round.held).toBeGreaterThan(20);
  play.step(WAKE_TICKS - round.held);
  expect([round.progress, round.nth]).toEqual([1, 0]);
  // The next one has its own board, where the first mirror is off as well.
  play.step(CHEER_TICKS - DARK_TICKS);
  expect(round.nth).toBe(1);
  const held = new Beam();
  held.shine(round.map, round.first, round.second, round.ticks);
  expect(held.end).not.toBe(End.Crystal);
});

test("a team turns as its players do on average, and one who rests doesn't hold it up", () => {
  const turned = (players: number, hold: (play: Play) => void) => {
    const play = new Play(players).start(MIRRORS), round = play.round as Mirrors;
    play.step(200); // who did nothing for 3 seconds is resting
    round.map.build(1, 1, 0);
    round.first = -1;
    hold(play);
    play.step(30);
    return round.first + 1;
  };
  const all = turned(4, play => { play.hold(0, { x: 1 }); play.hold(2, { x: 1 }); });
  expect(turned(4, play => play.hold(0, { x: 1 }))).toBeCloseTo(all, 2);
  const half = turned(4, play => { play.hold(0, { x: 1 }); play.hold(2, { x: 0.2 }); });
  expect(half).toBeGreaterThan(all * 0.25);
  expect(half).toBeLessThan(all * 0.75);
  expect(Math.abs(turned(4, play => { play.hold(0, { x: 1 }); play.hold(2, { x: -1 }); }))).toBeLessThan(0.01);
});

/** People who see everything a third of a second late, always push as hard as they can, tap once they are close, and let go now and then. */
function clumsy(level: number, players: number): { seconds: number; done: boolean } {
  const play = new Play(players).start(MIRRORS, level), pilots = play.players.map(() => mirrorsPilot()), seen: Sight<Mirrors>[] = [];
  const away = play.players.map(() => 0);
  while (Party.phase === Phase.Play && play.round!.ticks < 300 * 60) {
    seen.push(sightOf(play.round!) as Sight<Mirrors>);
    const see = seen[Math.max(0, seen.length - 21)]!;
    play.players.forEach((player, i) => {
      if (Math.random() < 0.01) away[i] = 40;
      const rests = away[i]!-- > 0, push = (control: number) => {
        const wish = pilots[i]!(see, control);
        return rests || see.held > 0 || Math.abs(wish) < 0.4 && play.tick % 24 >= 8 ? 0 : Math.sign(wish);
      };
      play.hold(player.seat, { x: player.job & 1 ? push(0) : 0, y: player.job & 2 ? push(1) : 0 });
    });
    play.step();
  }
  return { seconds: Math.round(play.round!.ticks / 60), done: play.round!.done };
}
test.each(LEVELS)("clumsy players get through level %p as well", level => {
  const results = Array.from({ length: Number(process.env.MAPS ?? 3) }, (_, i) => clumsy(level, [2, 1, 8][i % 3]!));
  if (process.env.SHOW) console.log("clumsy", level, results.map(({ seconds }) => seconds).sort((a, b) => a - b).join(" "));
  expect(results.filter(({ done }) => !done)).toEqual([]);
});
