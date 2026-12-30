import { command, Events, noPlayer, on, simulate, Simulated, withOwnership, type i32, type PlayerID } from "@purrnet/cheetah";
import { Controls } from "./controls.ts";

export const NO_VOTE = -1;

/** One player in the match, with what they hold now. */
export class Player extends Simulated {
  /** Picks the color and the badge. No two players in a match share one. */
  seat: i32 = 0;
  /** The game they voted for. */
  vote: i32 = NO_VOTE;
  /** Whether they asked to go back to the games. */
  leaving = false;
  /** The controls of the round they hold, one bit each (src/sim/jobs.ts). */
  job: i32 = 0;

  x = 0;
  y = 0;
  left = false;
  right = false;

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
    this.x = Math.max(-1, Math.min(1, controls.x));
    this.y = Math.max(-1, Math.min(1, controls.y));
    this.left = controls.left;
    this.right = controls.right;
  }

  /** Votes for a game, or changes the vote. The room takes no notice while nobody can vote. */
  @command @withOwnership choose(game: i32) {
    this.vote = game;
  }

  /** Asks to end the round, or takes it back. */
  @command @withOwnership askBack(yes: boolean) {
    this.leaving = yes;
  }
}
