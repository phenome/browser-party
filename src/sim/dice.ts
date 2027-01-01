import type { i32 } from "@purrnet/cheetah";

/** The seeds go from 1 to one less than this. */
export const DICE_SIDES = 65521;
/** Levels go on for ever, and from this one on they are as hard as it gets. */
export const HARDEST = 10;

/**
 * Whole random numbers that follow from a seed. The match and each page make the same map from the same seed, so only
 * the seed has to be told. Whole numbers are the same in both, and decimal ones aren't quite.
 */
export class Dice {
  seed: i32 = 1;

  /** From 0 to one less than `sides`. */
  roll(sides: i32): i32 {
    this.seed = this.seed * 17364 % DICE_SIDES; // stays below 2^31
    return this.seed % sides;
  }

  /** How hard a level is, from 0 to one less than HARDEST. */
  static hard(level: i32): i32 { return Math.min(level, HARDEST) - 1; }
}
