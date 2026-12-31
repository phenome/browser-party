import { after, local, Match, MatchEvent, on, simulate, Simulated, verified, Vec3, type i32 } from "@purrnet/cheetah";
import { tell, tellPlace } from "../happenings.ts";
import { FORWARD_WAY, Jobs, PRESS_WAY, SIDEWAYS_WAY } from "./jobs.ts";
import { Player } from "./player.ts";

/** What can happen, in the order of NAMES in src/happenings.ts. */
export enum News { Chosen, Started, Setback, Progress, Finished, Stopped }

export class Happened extends MatchEvent {
  what: i32 = 0;
  game: i32 = 0;
  value: i32 = 0;
}

/** Asks the game with this number to begin a round. */
export class Begin extends MatchEvent {
  game: i32 = 0;
  level: i32 = 1;
  seed: i32 = 1;
}

export class Whereabouts extends MatchEvent {
  tick: i32 = 0;
  at = Vec3.zero;
}

/** Ticks between two reports of where the shared object is. */
export const REPORT_TICKS = 6;

/**
 * A round of a game. Each game has a class under this one, whose single object is what the players move together. It is
 * there from the start of the round until the cards are back.
 */
export abstract class Round extends Simulated {
  game: i32 = 0;
  /** How long it took so far. */
  ticks: i32 = 0;
  done = false;
  /** How often it set the players back, and how much of it they have reached. */
  setbacks: i32 = 0;
  progress: i32 = 0;

  /** The level, and the number its map is made from (src/sim/dice.ts). */
  level: i32 = 1;
  seed: i32 = 1;
  /** The controls each team holds, one bit each. Someone alone holds the first two. */
  odd: i32 = 1;
  even: i32 = 2;

  /** A point that follows every movement of the shared object. */
  abstract point(): Vec3;

  @simulate @after(Player) clock() {
    if (!this.done) this.ticks++;
    if (Match.tick % REPORT_TICKS === 0) Match.send(Whereabouts, { tick: Match.tick, at: this.point() });
  }

  /** How far the holders of a control push it on average, from -1 to 1. */
  sideways(control: i32): number { return this.average(control, SIDEWAYS_WAY); }
  forward(control: i32): number { return this.average(control, FORWARD_WAY); }
  /** How many of a control's holders press their button, from 0 to 1. One who holds both controls has a half for each. */
  pressed(control: i32): number { return this.average(control, PRESS_WAY); }

  /** Who is idle doesn't count, unless all of them are. src/teams.ts shows the same on the page. */
  average(control: i32, way: i32): number {
    let sum = 0;
    let holders: i32 = 0;
    let busySum = 0;
    let busy: i32 = 0;
    for (const player of Player.findAll()) {
      if (!Jobs.has(player.job, control)) continue;
      const push = Jobs.push(player.job, control, way, player.x, player.y, player.left, player.right);
      sum += push;
      holders++;
      if (Player.idle(player.still, Player.quiet(player.x, player.y, player.left, player.right))) continue;
      busySum += push;
      busy++;
    }
    if (busy > 0) return busySum / busy;
    return holders === 0 ? 0 : sum / holders;
  }
  isHeld(control: i32): boolean {
    for (const player of Player.findAll()) if (Jobs.has(player.job, control)) return true;
    return false;
  }

  @on(Happened) @local @verified static told(e: Happened) {
    tell(e.what, e.game, e.value);
  }
  @on(Whereabouts) @local static guessed(e: Whereabouts) {
    tellPlace({ tick: e.tick, x: e.at.x, y: e.at.y, z: e.at.z }, false);
  }
  @on(Whereabouts) @local @verified static agreed(e: Whereabouts) {
    tellPlace({ tick: e.tick, x: e.at.x, y: e.at.y, z: e.at.z }, true);
  }
}
