import { absolute, Input } from "@purrnet/cheetah";

/** What one player is doing. The page fills it every frame and each tick sends it to everyone. Moves go from -1 to 1. */
export class Controls extends Input {
  /** Radians. 0 faces -Z, and positive turns right. */
  @absolute yaw = 0;
  /** Radians. Positive looks up. */
  @absolute pitch = 0;
  forward = 0;
  right = 0;
  up = 0;
  fast = false;
}
