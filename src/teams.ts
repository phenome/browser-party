// The players of a round as this page shows them, and what each control gets from those who hold it.
import type { Push } from "./games/game.ts";
import type { Controls } from "./sim/controls.ts";
import { FORWARD_WAY, Jobs, PRESS_WAY, SIDEWAYS_WAY } from "./sim/jobs.ts";
import { Player } from "./sim/player.ts";

export interface Member {
  readonly seat: number;
  readonly me: boolean;
  /** The controls they hold, one bit each. */
  readonly job: number;
  /** They put the phone down or went away, so their team goes on without them. */
  readonly idle: boolean;
  readonly x: number;
  readonly y: number;
  readonly left: boolean;
  readonly right: boolean;
}

type Seated = Pick<Player, "seat" | "job" | "still" | "x" | "y" | "left" | "right"> & { readonly isOwner: boolean };

/** By seat. This player's own controls show at once, before the match has them. */
export function membersOf(players: readonly Seated[], own: Controls): Member[] {
  return players.map(player => {
    const { x, y, left, right } = player.isOwner ? own : player;
    return { seat: player.seat, me: player.isOwner, job: player.job, idle: Player.idle(player.still, Player.quiet(x, y, left, right)), x, y, left, right };
  }).sort((a, b) => a.seat - b.seat);
}

/** The average that the match takes too (Round.average): who is idle doesn't count, unless all of them are. */
export function pushOn(control: number, members: readonly Member[]): Push {
  const holders = members.filter(({ job }) => Jobs.has(job, control)), busy = holders.filter(({ idle }) => !idle);
  const counted = busy.length ? busy : holders;
  const mean = (way: number) => counted.length
    ? counted.reduce((sum, { job, x, y, left, right }) => sum + Jobs.push(job, control, way, x, y, left, right), 0) / counted.length : 0;
  return { x: mean(SIDEWAYS_WAY), y: mean(FORWARD_WAY), pressed: mean(PRESS_WAY) };
}
