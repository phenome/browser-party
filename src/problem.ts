/** A failure whose message is written for the player. */
export class Problem extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "Problem";
  }
}
