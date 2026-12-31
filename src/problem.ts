import { t, type Words } from "./words/index.ts";

/** A failure that has words for the player. */
export class Problem extends Error {
  constructor(readonly what: keyof Words["fatal"], cause?: unknown) {
    super(t.fatal[what], { cause });
    this.name = "Problem";
  }
}
