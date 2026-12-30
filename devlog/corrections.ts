import type { Place } from "../src/happenings.ts";

/** Units. Below this it is rounding. */
const SAME = 0.01;
/** Reports this far apart belong to different corrections. */
const APART_TICKS = 12;
/** Guesses that nobody confirmed are from another match. */
const MOST_WAITING = 100;

/**
 * Measures how often and how far the match moved the shared object of a round (the ball, the ship, the sculpture) from
 * where this page had guessed it. The match reports where the object is ten times a second: once as the page guesses the
 * tick, and once more when everyone agrees on it. Corrections that run into each other count as one.
 */
export class Corrections {
  readonly #guesses = new Map<number, Place>();
  #last = -Infinity;
  #count = 0;
  #furthest = 0;
  /** The furthest of each correction, added up. */
  #total = 0;
  #current = 0;

  guessed(place: Place): void {
    // The first guess is what the player saw. Later ones for the same tick are already corrected.
    if (!this.#guesses.has(place.tick)) this.#guesses.set(place.tick, place);
    if (this.#guesses.size > MOST_WAITING) this.#guesses.delete(this.#guesses.keys().next().value!);
  }

  agreed(place: Place): void {
    const guess = this.#guesses.get(place.tick);
    if (!guess) return;
    this.#guesses.delete(place.tick);
    const off = Math.hypot(place.x - guess.x, place.y - guess.y, place.z - guess.z);
    if (off <= SAME) return;
    if (place.tick - this.#last > APART_TICKS) {
      this.#count++;
      this.#current = 0;
    }
    this.#last = place.tick;
    this.#total += Math.max(0, off - this.#current);
    this.#current = Math.max(this.#current, off);
    this.#furthest = Math.max(this.#furthest, off);
  }

  /** Forgets the guesses: another match, or the page was away. */
  restart(): void {
    this.#guesses.clear();
    this.#last = -Infinity;
  }

  /** What was measured since the last call. */
  take(): { corrections: number; furthest: number; corrected: number } {
    const taken = { corrections: this.#count, furthest: this.#furthest, corrected: this.#total };
    this.#count = this.#furthest = this.#total = this.#current = 0;
    return taken;
  }
}
