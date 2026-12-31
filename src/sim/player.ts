import { command, Events, noPlayer, on, simulate, Simulated, withOwnership, type i32, type PlayerID } from "@purrnet/cheetah";
import { Controls } from "./controls.ts";
import { NO_TEAM } from "./jobs.ts";

export const NO_VOTE = -1;
/** Ticks after which someone who holds nothing, or who holds exactly the same, doesn't count in their team's average. */
export const REST_TICKS = 180;
export const STUCK_TICKS = 600;

/** One player in the match, with what they hold now. */
export class Player extends Simulated {
  /** Picks the color and the badge. No two players in a match share one. */
  seat: i32 = 0;
  /** The game they voted for. */
  vote: i32 = NO_VOTE;
  /** Whether they asked to go back to the games, or for the next level. */
  leaving = false;
  ready = false;
  /** Their team in the round, and the controls it holds, one bit each (src/sim/jobs.ts). */
  team: i32 = NO_TEAM;
  job: i32 = 0;

  /** The games they bring a level for, each followed by the level. The room takes them as it hears of them. */
  brought: i32[] = [];

  x = 0;
  y = 0;
  left = false;
  right = false;
  /** Ticks since they last did something else. */
  still: i32 = 0;

  /** Who has each seat. */
  static seats: PlayerID[] = [];

  @on(Events.PlayerJoined) static join(e: Events.PlayerJoined) {
    let seat: i32 = 0;
    while (seat < Player.seats.length && Player.seats[seat] !== noPlayer) seat++;
    if (seat === Player.seats.length) Player.seats.push(e.player);
    else Player.seats[seat] = e.player;
    Player.spawn({ seat, owner: e.player });
  }

  @on(Events.PlayerLeft) static leave(e: Events.PlayerLeft) {
    for (const player of Player.findAll()) {
      if (player.owner !== e.player) continue;
      Player.seats[player.seat] = noPlayer;
      player.destroy();
    }
  }

  @simulate hold(controls: Controls) {
    const x = Math.max(-1, Math.min(1, controls.x));
    const y = Math.max(-1, Math.min(1, controls.y));
    const same = Player.quiet(x, y, controls.left, controls.right)
      ? Player.quiet(this.x, this.y, this.left, this.right)
      : x === this.x && y === this.y && controls.left === this.left && controls.right === this.right;
    this.still = same ? this.still + 1 : 0;
    this.x = x;
    this.y = y;
    this.left = controls.left;
    this.right = controls.right;
  }

  /** Whether somebody holds nothing. */
  static quiet(x: number, y: number, left: boolean, right: boolean): boolean {
    return Math.abs(x) < 0.05 && Math.abs(y) < 0.05 && !left && !right;
  }
  /** Whether they put the phone down or went away, so that their team shouldn't wait for them. */
  static idle(still: i32, quiet: boolean): boolean {
    return still > (quiet ? REST_TICKS : STUCK_TICKS);
  }

  /** Goes on with a game at a level that this player's page reached before the room was opened. */
  @command @withOwnership bring(game: i32, level: i32) {
    this.brought.push(game);
    this.brought.push(level);
  }

  /** Votes for a game, or changes the vote. The room takes no notice while nobody can vote. */
  @command @withOwnership choose(game: i32) {
    this.vote = game;
  }

  /** Asks to end the round, or takes it back. */
  @command @withOwnership askBack(yes: boolean) {
    this.leaving = yes;
    if (yes) this.ready = false;
  }

  /** Asks for the next level, or takes it back. */
  @command @withOwnership askNext(yes: boolean) {
    this.ready = yes;
    if (yes) this.leaving = false;
  }
}
