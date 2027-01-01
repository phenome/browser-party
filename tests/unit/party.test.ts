// The room: votes, the countdown, ties, the round that follows, and who does what in it.
import { describe, expect, test } from "bun:test";
import { News, Party, Phase, Play } from "./match.ts"; // first, so that the match's files get its stand-ins
import { GAMES } from "../../src/games/index.ts";
import { ABSENT, BOTH, EVEN, Jobs, ODD } from "../../src/sim/jobs.ts";
import { MAX_PLAYERS } from "../../src/settings.ts";
import { REST_TICKS, STUCK_TICKS } from "../../src/sim/player.ts";
import { membersOf, pushOn } from "../../src/teams.ts";
import { ROLL_LEVEL } from "../../src/sim/shadow.ts";
import { ALL_VOTED_TICKS, FIRST_HOP_TICKS, HOPS, VOTE_TICKS, WINNER_TICKS } from "../../src/sim/party.ts";

const MARBLE = 0, ENGINES = 1, SHADOW = 2;
const jobs = (play: Play) => play.players.map(player => player.job);

describe("the vote", () => {
  test("nothing counts down without a vote", () => {
    const play = new Play(3);
    play.step(2 * VOTE_TICKS);
    expect([Party.phase, Party.left]).toEqual([Phase.Vote, 0]);
  });
  test("the first vote starts the countdown, and it decides when it ends", () => {
    const play = new Play(3);
    play.seat(0).choose(SHADOW);
    play.step();
    expect(Party.left).toBe(VOTE_TICKS);
    play.step(VOTE_TICKS - 1);
    expect([Party.phase, Party.left]).toEqual([Phase.Vote, 1]);
    play.step();
    expect([Party.phase, Party.game]).toEqual([Phase.Play, SHADOW]);
  });
  test("another vote or a changed one doesn't start it again", () => {
    const play = new Play(3);
    play.seat(0).choose(MARBLE);
    play.step(100);
    play.seat(0).choose(ENGINES);
    play.seat(1).choose(MARBLE);
    play.step();
    expect(Party.left).toBe(VOTE_TICKS - 100);
  });
  test("when everybody has voted there are 3 seconds, and never more than there were", () => {
    const play = new Play(2);
    play.seat(0).choose(MARBLE);
    play.step(10);
    play.seat(1).choose(MARBLE);
    play.step();
    expect(Party.left).toBe(ALL_VOTED_TICKS);

    const late = new Play(2);
    late.seat(0).choose(MARBLE);
    late.step(VOTE_TICKS - 50);
    const before = Party.left;
    late.seat(1).choose(MARBLE);
    late.step();
    expect(Party.left).toBe(before - 1);
  });
  test("someone who joins doesn't lengthen it", () => {
    const play = new Play(1);
    play.seat(0).choose(MARBLE);
    play.step(20);
    const before = Party.left;
    play.join();
    play.step();
    expect(Party.left).toBe(before - 1);
  });
  test("a leaver's vote goes, and the countdown with the last one", () => {
    const play = new Play(3);
    play.seat(2).choose(ENGINES);
    play.step(5);
    play.leave(2);
    play.step();
    expect([Party.phase, Party.left]).toEqual([Phase.Vote, 0]);
    play.seat(0).choose(MARBLE);
    play.step();
    expect(Party.left).toBe(VOTE_TICKS);
  });
  test("a vote for a game there isn't counts for nothing", () => {
    const play = new Play(1);
    play.seat(0).choose(77);
    play.step(5);
    expect([play.seat(0).vote, Party.left]).toEqual([-1, 0]);
  });
  test.each([
    [[0, 0, 1], [0]], [[2, 1, 2, 1], [1, 2]], [[2, 0, 1], [0, 1, 2]], [[1], [1]], [[0, 2, 2, 1], [2]],
  ])("of the votes %p, %p lead", (votes, leaders) => expect(Party.leaders(votes, [0, 1, 2])).toEqual(leaders));
});

describe("a tie", () => {
  test("lights only the tied games, slower and slower, and plays the one it stops at", () => {
    const winners = new Set<number>();
    for (let round = 0; round < 60; round++) {
      const play = new Play(4);
      [SHADOW, MARBLE, SHADOW, MARBLE].forEach((game, seat) => play.seat(seat).choose(game));
      while (Party.phase === Phase.Vote) play.step();
      expect([Party.phase, Party.tied]).toEqual([Phase.Tie, [MARBLE, SHADOW]]);
      const stays: number[] = [];
      let lit = -1, hops = -1;
      while (Party.phase === Phase.Tie) {
        expect(Party.tied).toContain(Party.lit);
        if (Party.hops !== hops) {
          expect(Party.lit).not.toBe(lit);
          stays.push(0);
        }
        [lit, hops] = [Party.lit, Party.hops];
        stays[stays.length - 1]!++;
        play.step();
      }
      expect(stays).toHaveLength(HOPS + 1);
      expect(stays).toEqual([...stays].sort((a, b) => a - b));
      expect([stays[0], stays.at(-1)]).toEqual([FIRST_HOP_TICKS, WINNER_TICKS]);
      expect(Party.game).toBe(lit);
      winners.add(lit);
    }
    expect([...winners].sort()).toEqual([MARBLE, SHADOW]);
  });
  test.each([2, 3])("of %p games any can win", tied => {
    for (let winner = 0; winner < tied; winner++) {
      let lit = Party.firstHop(winner, tied);
      for (let i = 0; i < HOPS; i++) lit = Party.next([0, 1, 2].slice(0, tied), lit);
      expect(lit).toBe(winner);
    }
  });
});

describe("a round", () => {
  test("starts fresh, and once it is won the players decide what comes next", () => {
    const play = new Play(3).start(MARBLE);
    expect(play.happened.map(one => one.what)).toEqual([News.Chosen, News.Started]);
    play.round!.done = true;
    play.step(5000);
    expect([Party.phase, Party.levels[MARBLE]]).toEqual([Phase.Result, 2]);
    play.seat(0).askNext(true);
    play.step();
    expect(Party.phase).toBe(Phase.Result);
    play.seat(2).askNext(true);
    play.step(2);
    expect([Party.phase, play.round!.level, play.round!.done]).toEqual([Phase.Play, 2, false]);
    expect(play.players.some(player => player.ready)).toBe(false);
  });
  test("whoever wants the next level no longer wants to go back, and the other way round", () => {
    const play = new Play(4).start(MARBLE);
    play.round!.done = true;
    play.step();
    play.seat(0).askBack(true);
    play.seat(0).askNext(true);
    play.seat(1).askNext(true);
    play.seat(1).askBack(true);
    expect(play.players.map(player => [player.leaving, player.ready])).toEqual([[false, true], [true, false], [false, false], [false, false]]);
    play.seat(2).askBack(true);
    play.step();
    expect([Party.phase, Party.left, Party.game]).toEqual([Phase.Vote, 0, MARBLE]);
    expect(play.round).toBeUndefined();
    expect(play.players.map(player => [player.vote, player.job, player.leaving, player.ready])).toEqual(Array(4).fill([-1, 0, false, false]));
  });
  test("each game goes on where the room left it, with another map", () => {
    const play = new Play(1).start(MARBLE);
    const seeds = new Set<number>();
    for (let level = 1; level <= 12; level++) {
      expect(play.round!.level).toBe(level);
      seeds.add(play.round!.seed);
      play.round!.done = true;
      play.step();
      play.seat(0).askNext(true);
      play.step(2);
    }
    expect(seeds.size).toBeGreaterThan(10);
    play.seat(0).askBack(true);
    play.step();
    expect([Party.phase, Party.levels[MARBLE], Party.levels[ENGINES]]).toEqual([Phase.Vote, 13, 1]);
  });
  test.each([[1, 1], [2, 1], [3, 2], [4, 2]])("of %p players, %p can end it", (players, enough) => {
    const play = new Play(players).start(ENGINES);
    for (let seat = 0; seat < enough; seat++) {
      expect(Party.phase).toBe(Phase.Play);
      play.seat(seat).askBack(true);
      play.step();
    }
    expect([Party.phase, play.round]).toEqual([Phase.Vote, undefined]);
    expect(play.players.some(player => player.leaving)).toBe(false);
  });
  test("asking to go back can be taken back, and goes with the player", () => {
    const play = new Play(4).start(ENGINES);
    play.seat(0).askBack(true);
    play.step();
    play.seat(0).askBack(false);
    play.seat(1).askBack(true);
    play.step();
    play.leave(1);
    play.step();
    expect(Party.phase).toBe(Phase.Play);
  });
});

describe("the teams", () => {
  const teams = (play: Play) => play.players.map(player => player.team);
  test("one player is both, and the others are odd and even", () => {
    const play = new Play(1).start(ENGINES);
    expect([teams(play), jobs(play)]).toEqual([[BOTH], [3]]);
    for (let players = 2; players <= MAX_PLAYERS; players++) {
      play.join();
      play.step();
      expect(teams(play)).toEqual(Array.from({ length: players }, (_, i) => i % 2 ? EVEN : ODD));
    }
    expect(jobs(play)).toEqual([1, 2, 1, 2, 1, 2, 1, 2]);
  });
  test("whoever leaves, both teams have players, about as many, and at most one player changes", () => {
    for (let run = 0; run < 200; run++) {
      const play = new Play(MAX_PLAYERS).start(GAMES[run % GAMES.length]!.id);
      while (play.players.length > 1) {
        const before = new Map(play.players.map(player => [player, player.team]));
        play.leave(play.players[Math.floor(Math.random() * play.players.length)]!.seat);
        play.step();
        const now = teams(play);
        if (now.length === 1) expect(now).toEqual([BOTH]);
        else {
          expect(Math.abs(Jobs.size(now, ODD) - Jobs.size(now, EVEN))).toBeLessThan(2);
          expect(play.players.filter(player => player.team !== before.get(player)).length).toBeLessThan(2);
        }
      }
    }
  });
  test("they stay the same from level to level", () => {
    const play = new Play(5).start(MARBLE);
    play.leave(0);
    play.step();
    const before = teams(play);
    play.round!.done = true;
    play.step();
    for (const player of play.players) player.askNext(true);
    play.step(2);
    expect([play.round!.level, teams(play)]).toEqual([2, before]);
  });
  test("a seat nobody has gets no team", () => expect(Jobs.teams([0, ABSENT, 0, ABSENT])).toEqual([ODD, ABSENT, EVEN, ABSENT]));
  test("in the harder levels the second team rolls the shadow as well, and one player alone doesn't", () => {
    expect(jobs(new Play(3).start(SHADOW, ROLL_LEVEL - 1))).toEqual([1, 2, 1]);
    expect(jobs(new Play(3).start(SHADOW, ROLL_LEVEL))).toEqual([1, 6, 1]);
    expect(jobs(new Play(1).start(SHADOW, ROLL_LEVEL))).toEqual([3]);
  });
});

describe("the next level", () => {
  const finish = (play: Play) => { (play.round as { done: boolean }).done = true; play.step(); };
  test("a press that is heard after it began doesn't skip the result after it", () => {
    const play = new Play(2).start(MARBLE);
    finish(play);
    play.seat(0).askNext(true);
    play.step();
    play.seat(1).askNext(true);
    play.step(2);
    expect([Party.phase, play.round!.level]).toEqual([Phase.Play, 2]);
    finish(play);
    play.step(100);
    expect(Party.phase).toBe(Phase.Result);
  });
  test("whoever opens a room brings the levels they reached alone, and nobody takes one back", () => {
    const play = new Play(2);
    play.seat(0).bring(MARBLE, 5);
    play.seat(0).bring(SHADOW, 3);
    play.seat(1).bring(MARBLE, 2);
    play.seat(1).bring(77, 9);
    play.seat(1).bring(ENGINES, -4);
    play.step();
    expect([...Party.levels]).toEqual([5, 1, 3]);
  });
});

describe("a team", () => {
  test("pushes as hard as its players do on average", () => {
    const play = new Play(6).start(MARBLE);
    play.hold(0, { x: 1, y: 1 });
    play.hold(2, { x: 0.5 });
    play.hold(4, { x: -0.6 });
    play.hold(1, { x: 1, y: -0.9 });
    play.step();
    expect(play.ask("sideways", 0)).toBeCloseTo(0.3, 5);
    expect(play.ask("forward", 1)).toBeCloseTo(-0.3, 5);
  });
  test("is shown on the page with the same average that the match takes", () => {
    for (const game of [MARBLE, ENGINES]) for (const players of [1, 2, 5]) {
      const play = new Play(players).start(game);
      play.step(REST_TICKS + 5); // everyone idles, and then some don't
      for (let seat = 0; seat < players; seat += 2) play.hold(seat, { x: 0.3 * seat - 0.7, y: 0.4, left: seat !== 2, right: seat === 4 });
      play.step();
      const members = membersOf(play.players.map(({ seat, job, still, x, y, left, right }) => ({ seat, job, still, x, y, left, right, isOwner: false })), {} as never);
      for (const control of [0, 1]) {
        expect(pushOn(control, members)).toEqual({ x: play.ask("sideways", control), y: play.ask("forward", control), pressed: play.ask("pressed", control) });
      }
    }
  });
  test("fires its engine by the part of it that presses", () => {
    const play = new Play(4).start(ENGINES);
    play.hold(0, { left: true });
    play.step();
    expect([play.ask("pressed", 0), play.ask("pressed", 1)]).toEqual([0.5, 0]);
    play.hold(2, { right: true });
    play.step();
    expect(play.ask("pressed", 0)).toBe(1);
  });
  test("doesn't wait for someone who put the phone down, and counts them again at once", () => {
    const play = new Play(4).start(MARBLE);
    play.hold(0, { x: 1 });
    play.step(REST_TICKS - 50);
    expect(play.ask("sideways", 0)).toBe(0.5);
    play.step(100);
    expect(play.ask("sideways", 0)).toBe(1);
    play.hold(2, { x: -1 });
    play.step();
    expect(play.ask("sideways", 0)).toBe(0);
  });
  test("goes on without a phone that lies there crooked, but keeps to it if there is nobody else", () => {
    const play = new Play(4).start(MARBLE);
    play.hold(0, { x: 1 });
    for (let i = 0; i < STUCK_TICKS + 10; i++) {
      play.hold(2, { x: 0.2 + i % 2 * 0.1 });
      play.step();
    }
    expect(play.ask("sideways", 0)).toBeLessThan(0.31);
    play.leave(2);
    play.step(5);
    expect(play.ask("sideways", 0)).toBe(1);
  });
});

test("the cards' games are the ones the match offers, each with its own number", () => {
  new Play(1);
  expect(GAMES.map(game => game.id)).toEqual(Party.games);
  expect(new Set(Party.games).size).toBe(GAMES.length);
});
