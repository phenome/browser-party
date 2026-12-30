import type { Vec3 } from "@purrnet/cheetah";
import type { Controls } from "../src/sim/controls.ts";
import { Player } from "../src/sim/player.ts";

const TICK = 1 / 60;
/** Units. Below this it is rounding. */
const SAME = 0.001;
/** Cheetah eases a correction in over at most 180 ms, so by then the place stopped moving against the path. */
const SETTLED_TICKS = 15;
/** After a longer jump the page's own path says nothing: it was asleep, or in another match. */
const MOST_TICKS = 120;
/** On a connection that never lets it settle, count what there is this often. */
const MOST_APART_TICKS = 60;

type Moves = Pick<Controls, "yaw" | "pitch" | "forward" | "right" | "up" | "fast">;

/**
 * Measures how often and how far the match moved this player from where their own controls put them. Cheetah has no
 * count of that, so this flies the same path beside it, by the same rule, and watches the distance between the two.
 * Corrections that run into each other count as one.
 */
export class Corrections {
  #path: { tick: number; from: Vec3; to: Vec3; off: Vec3 } | undefined;
  /** Whether the path is known to start where the match had the player, and not between two ticks. */
  #sure = false;
  #tapped = false;
  #calm = 0;
  #apart = 0;
  #count = 0;
  #furthest = 0;
  #total = 0;

  /** After a frame that ran the match up to `tick`, shown `alpha` of the way from the tick before. */
  frame(tick: number, alpha: number, moves: Moves, shown: Vec3): void {
    const path = this.#path, ticks = path ? tick - path.tick : 0;
    if (!path || Math.abs(ticks) > MOST_TICKS) {
      this.#path = { tick, from: shown, to: shown, off: shown.sub(shown) };
      this.#sure = false;
      this.#calm = this.#apart = 0;
      return;
    }
    // After a freeze Cheetah goes back to the last tick the relay settled and shows its way from there. The path was
    // flown past those ticks already, so wait for the match to reach its end.
    if (ticks < 0) return;
    path.tick = tick;
    this.#tapped ||= moves.fast; // Cheetah keeps a press until a tick has had it
    for (let i = 0; i < ticks; i++) {
      path.from = path.to;
      path.to = Player.move(path.from, Player.look(moves.yaw, moves.pitch), moves.forward, moves.right, moves.up, moves.fast || this.#tapped, TICK);
      this.#tapped = false;
    }
    const off = shown.sub(path.from.lerp(path.to, alpha));
    const steady = off.distance(path.off) <= SAME;
    path.off = off;
    if (this.#sure && off.length() <= SAME) {
      this.#calm = this.#apart = 0;
      return;
    }
    this.#calm = steady ? this.#calm + ticks : 0;
    this.#apart += ticks;
    if (this.#calm < SETTLED_TICKS && this.#apart < MOST_APART_TICKS) return;
    path.from = path.from.add(off);
    path.to = path.to.add(off);
    path.off = off.sub(off);
    this.#calm = this.#apart = 0;
    if (this.#sure) {
      this.#count++;
      this.#total += off.length();
      this.#furthest = Math.max(this.#furthest, off.length());
    }
    this.#sure = true;
  }

  /** Forgets the path: another match, or the page was away. */
  restart(): void {
    this.#path = undefined;
  }

  /** What was measured since the last call. */
  take(): { corrections: number; furthest: number; corrected: number } {
    const taken = { corrections: this.#count, furthest: this.#furthest, corrected: this.#total };
    this.#count = this.#furthest = this.#total = 0;
    return taken;
  }
}
