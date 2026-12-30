import picture from "../art/marble.webp";
import { Marble, MARBLE } from "../sim/marble.ts";
import type { Game } from "./game.ts";

export const marble: Game<Marble> = {
  id: MARBLE,
  name: "Shared Marble",
  goal: "Tilt the board together and roll the ball to the flag",
  controls: [
    { way: "sideways", name: "Left and right" }, { way: "forward", name: "Forward and back" },
    { way: "press", name: "First gate" }, { way: "press", name: "Second gate" },
  ],
  picture,
  pictureAlt: "A wooden labyrinth with a steel ball, two holes, a pink gate, a cyan gate and a lime flag",
  round: Marble,
  view: async () => new (await import("./marble-view.ts")).MarbleView(),
  setbacks: ["fall", "falls"],
  progress: round => `Checkpoint ${round.progress} of ${Marble.checkpoints.length / 2 - 1}`,
};
