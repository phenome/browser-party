import type { Round } from "../sim/round.ts";

/** Ticks for which a number has to stay lower before its next rise is news. Corrections come well before that. */
const SETTLED = 30;

/**
 * Tells once that a number of the round has risen, for what a view shows at that moment: pieces that fly, or a block that
 * falls. A page guesses ahead of the match, so a number can rise, be taken back and rise again a moment later, and the
 * player has already seen what belongs to it.
 */
export class Rises {
  #round: unknown;
  #most = 0;
  /** When it was last as high as that. */
  #at = 0;

  /** Ask in every frame. What is there when a page first sees a round, as after joining late, isn't news. */
  risen(round: Pick<Round, "ticks"> | undefined, count: number): boolean {
    const ticks = round?.ticks ?? 0;
    // It has stayed lower, so the guess was wrong, or blocks of a tower are gone.
    const fresh = round !== this.#round || count < this.#most && ticks > this.#at + SETTLED, risen = !fresh && count > this.#most;
    this.#round = round;
    if (fresh || count >= this.#most) {
      this.#most = count;
      this.#at = ticks;
    }
    return risen;
  }
}
