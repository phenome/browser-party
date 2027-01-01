import { absolute, Input } from "@purrnet/cheetah";

/**
 * What one player is doing, whichever device they do it with. The page fills it every frame and each tick sends it to
 * everyone. The round takes from it what the player's job needs. All of it is absolute: while a player's input is late,
 * the others' screens guess that they still hold what they held.
 */
export class Controls extends Input {
  /** From -1 (left) to 1 (right), and from -1 (back, down) to 1 (forward, up). */
  @absolute x = 0;
  @absolute y = 0;
  /** The left and the right half of the screen, or the keys for them. One button holds both, also for someone who tilts as well. */
  @absolute left = false;
  @absolute right = false;
}
