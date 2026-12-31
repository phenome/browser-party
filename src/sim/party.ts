import { after, Match, simulate, Simulated, type i32 } from "@purrnet/cheetah";
import { DICE_SIDES } from "./dice.ts";
import { ABSENT, ALONE, BOTH, EVEN, Jobs, NO_TEAM, ODD } from "./jobs.ts";
import { NO_VOTE, Player } from "./player.ts";
import { Begin, Happened, News, Round } from "./round.ts";

export enum Phase { Vote, Tie, Play, Result }

/** Ticks, 60 a second. */
export const VOTE_TICKS = 900;
export const ALL_VOTED_TICKS = 180;
/** The highlight stays this long on the winner of a tie. */
export const WINNER_TICKS = 60;
/** How often it hops before that, and how long it stays on the first game. Each stay is a bit longer than the last. */
export const HOPS = 11;
export const FIRST_HOP_TICKS = 5;

/** The room: the vote, the tiebreak, the round and its result. One for the whole match. */
export class Party extends Simulated {
  /** The games there are. Each adds its own number as the match starts. */
  static games: i32[] = [];
  static phase: Phase = Phase.Vote;
  /** Ticks until the phase ends. 0 while nothing counts down. */
  static left: i32 = 0;
  /** The games with the most votes, while a tie is broken, the one that is lit, and how often it hopped. */
  static tied: i32[] = [];
  static lit: i32 = NO_VOTE;
  static hops: i32 = 0;
  /** The game that is played or was played last. */
  static game: i32 = NO_VOTE;
  /** The level each game goes on with, by its number. */
  static levels: i32[] = [];

  @simulate @after(Player) static run() {
    let present: i32 = 0;
    let voted: i32 = 0;
    let leaving: i32 = 0;
    let ready: i32 = 0;
    const votes: i32[] = [];
    for (const player of Player.findAll()) {
      present++;
      if (!Party.games.includes(player.vote)) player.vote = NO_VOTE;
      if (player.vote !== NO_VOTE) {
        voted++;
        votes.push(player.vote);
      }
      for (let i: i32 = 0; i < player.brought.length; i += 2) Party.reach(player.brought[i]!, player.brought[i + 1]!);
      player.brought.length = 0;
      if (Party.phase !== Phase.Result) player.ready = false; // pressed for the level before, and heard too late
      if (player.leaving) leaving++;
      if (player.ready) ready++;
    }

    if (Party.phase === Phase.Vote) {
      const before = Party.left;
      Party.left = Party.countdown(before, voted, present);
      if (before > 0 && voted > 0 && Party.left === 0) Party.close(votes);
    } else if (Party.phase === Phase.Tie) {
      Party.left--;
      if (Party.left > 0) return;
      if (Party.hops === HOPS) {
        Party.begin(Party.lit, true);
        return;
      }
      Party.hops++;
      Party.lit = Party.next(Party.tied, Party.lit);
      Party.left = Party.hops === HOPS ? WINNER_TICKS : Party.stay(Party.hops);
    } else if (Party.phase === Phase.Play) {
      Party.share();
      if (Party.enough(leaving, present)) {
        Match.send(Happened, { what: News.Stopped, game: Party.game, value: leaving });
        Party.showCards();
        return;
      }
      for (const round of Round.findAll()) {
        if (!round.done) continue;
        Match.send(Happened, { what: News.Finished, game: Party.game, value: round.ticks });
        Party.phase = Phase.Result;
        Party.reach(Party.game, round.level + 1);
      }
    } else {
      Party.share();
      if (Party.enough(ready, present)) Party.play();
      else if (Party.enough(leaving, present)) Party.showCards();
    }
  }

  /** The ticks left after this one. The first vote starts them, everyone's shortens them, and no votes stop them. */
  static countdown(left: i32, voted: i32, present: i32): i32 {
    if (voted === 0) return 0;
    const now: i32 = left === 0 ? VOTE_TICKS : left - 1;
    return voted === present && now > ALL_VOTED_TICKS ? ALL_VOTED_TICKS : now;
  }

  /** The games with the most votes. */
  static leaders(votes: i32[], games: i32[]): i32[] {
    const ahead: i32[] = [];
    let most: i32 = 1;
    for (const game of games) {
      let count: i32 = 0;
      for (const vote of votes) if (vote === game) count++;
      if (count > most) {
        most = count;
        ahead.length = 0;
      }
      if (count === most) ahead.push(game);
    }
    return ahead;
  }

  /** The game after `lit` in the tie. */
  static next(tied: i32[], lit: i32): i32 {
    return tied[(tied.indexOf(lit) + 1) % tied.length]!;
  }

  /** Where the highlight starts so that it stops at `winner`, a place in a list of `tied` games. */
  static firstHop(winner: i32, tied: i32): i32 {
    return (winner + tied * HOPS - HOPS) % tied;
  }

  /** How long the highlight stays after that many hops. */
  static stay(hops: i32): i32 {
    return FIRST_HOP_TICKS + Math.floor(hops * hops / 5);
  }

  /** Whether enough of the players want the same: at least half. */
  static enough(asking: i32, present: i32): boolean {
    return asking > 0 && asking * 2 >= present;
  }

  static close(votes: i32[]): void {
    const tied: i32[] = Party.leaders(votes, Party.games);
    if (tied.length === 1) {
      Party.begin(tied[0]!, false);
      return;
    }
    const winner: i32 = Math.floor(Math.random() * tied.length);
    Party.tied = [...tied];
    Party.lit = tied[Party.firstHop(winner, tied.length)]!;
    Party.hops = 0;
    Party.phase = Phase.Tie;
    Party.left = FIRST_HOP_TICKS;
  }

  static begin(game: i32, tie: boolean): void {
    Party.game = game;
    Party.reach(game, 1);
    for (const player of Player.findAll()) player.team = NO_TEAM;
    Match.send(Happened, { what: News.Chosen, game, value: tie ? 1 : 0 });
    Party.play();
  }

  /** Goes on with a game at this level, unless it is further already. */
  static reach(game: i32, level: i32): void {
    if (!Party.games.includes(game)) return;
    while (Party.levels.length <= game) Party.levels.push(1);
    if (level > Party.levels[game]!) Party.levels[game] = level;
  }

  /** Starts the level that is next in the game, with a new map. */
  static play(): void {
    for (const round of Round.findAll()) round.destroy();
    for (const player of Player.findAll()) {
      player.job = 0;
      player.leaving = false;
      player.ready = false;
      player.still = 0; // waiting for the round isn't resting
    }
    Party.phase = Phase.Play;
    Party.left = 0;
    const level: i32 = Party.levels[Party.game]!;
    Match.send(Begin, { game: Party.game, level, seed: 1 + Math.floor(Math.random() * (DICE_SIDES - 1)) });
    Match.send(Happened, { what: News.Started, game: Party.game, value: level });
  }

  static showCards(): void {
    for (const round of Round.findAll()) round.destroy();
    for (const player of Player.findAll()) {
      player.vote = NO_VOTE;
      player.leaving = false;
      player.ready = false;
      player.job = 0;
    }
    Party.phase = Phase.Vote;
    Party.left = 0;
    Party.lit = NO_VOTE;
    Party.tied = [];
  }

  /** Gives everyone their team and its controls again, since someone may have joined or left. */
  static share(): void {
    for (const round of Round.findAll()) {
      let teams: i32[] = [];
      for (let seat: i32 = 0; seat < Player.seats.length; seat++) teams.push(ABSENT);
      for (const player of Player.findAll()) teams[player.seat] = player.team;
      teams = Jobs.teams(teams);
      for (const player of Player.findAll()) {
        player.team = teams[player.seat]!;
        player.job = player.team === ODD ? round.odd : player.team === EVEN ? round.even : player.team === BOTH ? ALONE : 0;
      }
    }
  }
}
