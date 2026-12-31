import picture from "../art/marble.webp";
import { Marble, MARBLE } from "../sim/marble.ts";
import { t } from "../words/index.ts";
import type { Game } from "./game.ts";

const words = t.marble;

export const marble: Game<Marble> = {
  id: MARBLE,
  key: "marble",
  name: words.name,
  goal: words.goal,
  controls: [
    { way: "sideways", name: words.controls[0]! }, { way: "forward", name: words.controls[1]! },
    { way: "press", name: words.controls[2]! }, { way: "press", name: words.controls[3]! },
  ],
  picture,
  pictureAlt: words.picture,
  round: Marble,
  view: async () => new (await import("./marble-view.ts")).MarbleView(),
  summary: words.summary,
  progress: round => words.checkpoint(round.progress, Marble.checkpoints.length / 2 - 1),
};
