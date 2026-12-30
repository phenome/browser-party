// The room: votes, the countdown, ties, the round that follows, and who does what in it.
import { describe, expect, test } from "bun:test";
import { News, Party, Phase, Play } from "./match.ts"; // first, so that the match's files get its stand-ins
import { GAMES } from "../../src/games/index.ts";
import { ABSENT, Jobs } from "../../src/sim/jobs.ts";
import { ALL_VOTED_TICKS, FIRST_HOP_TICKS, HOPS, RESULT_TICKS, VOTE_TICKS, WINNER_TICKS } from "../../src/sim/party.ts";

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
  test("starts fresh, and its end brings the cards back without votes", () => {
    const play = new Play(2).start(MARBLE);
    expect(play.happened.map(one => one.what)).toEqual([News.Chosen, News.Started]);
    play.round!.done = true;
    play.step();
    expect([Party.phase, Party.left]).toEqual([Phase.Result, RESULT_TICKS]);
    play.step(RESULT_TICKS);
    expect([Party.phase, Party.left, Party.game]).toEqual([Phase.Vote, 0, MARBLE]);
    expect(play.round).toBeUndefined();
    expect(play.players.map(player => [player.vote, player.job])).toEqual([[-1, 0], [-1, 0]]);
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

describe("who does what", () => {
  test.each([
    [MARBLE, [[3], [1, 2], [1, 2, 4], [1, 2, 4, 8]]],
    [ENGINES, [[3], [1, 2], [1, 2, 1], [1, 2, 1, 2]]],
    [SHADOW, [[3], [1, 2], [1, 2, 4], [1, 2, 4, 1]]],
  ])("in game %p by number of players", (game, expected) => {
    expected.forEach((each, i) => expect(jobs(new Play(i + 1).start(game))).toEqual(each));
  });
  test("it is the same when they join one by one mid-round", () => {
    for (const { id } of GAMES) {
      const play = new Play(1).start(id);
      for (let players = 2; players <= 4; players++) {
        play.join();
        play.step();
        const held = jobs(play);
        expect(held.every(job => Jobs.count(job) === 1)).toBe(true);
        for (const control of [0, 1]) expect(Jobs.holders(held, control)).toBeGreaterThan(0);
      }
    }
  });
  test("whoever leaves, both needed controls keep a holder, and nobody else changes without need", () => {
    for (const { id } of GAMES) for (const [first, second, third] of [[0, 1, 2], [3, 2, 1], [1, 0, 3], [2, 3, 0], [0, 3, 1], [1, 2, 0]] as const) {
      const play = new Play(4).start(id);
      for (const seat of [first, second, third]) {
        const before = new Map(play.players.map(player => [player, player.job]));
        const alone = Jobs.holders(jobs(play), Math.log2(play.seat(seat).job)) === 1 && play.seat(seat).job < 4;
        play.leave(seat);
        play.step();
        for (const control of [0, 1]) expect(Jobs.holders(jobs(play), control)).toBeGreaterThan(0);
        const changed = play.players.filter(player => player.job !== before.get(player)).length;
        expect(changed).toBeLessThanOrEqual(1);
        if (!alone && id === ENGINES && play.players.length > 1) expect(changed).toBe(0);
      }
      expect(jobs(play)).toEqual([3]);
    }
  });
  test("a seat nobody has gets nothing", () => expect(Jobs.assign([0, ABSENT, 0, ABSENT], 2, 2, false)).toEqual([1, ABSENT, 2, ABSENT]));
  test("a gate without a holder stands open", () => {
    const play = new Play(2).start(MARBLE);
    expect([2, 3].map(control => play.ask("isHeld", control))).toEqual([false, false]);
  });
  test("two on one engine push half as hard each", () => {
    const play = new Play(3).start(ENGINES);
    play.hold(0, { left: true });
    play.step();
    expect(play.ask("pressed", 0)).toBe(0.5);
    play.hold(2, { right: true });
    play.step();
    expect(play.ask("pressed", 0)).toBe(1);
  });
});

test("the cards' games are the ones the match offers, each with its own number", () => {
  new Play(1);
  expect(GAMES.map(game => game.id)).toEqual(Party.games);
  expect(new Set(Party.games).size).toBe(GAMES.length);
});
