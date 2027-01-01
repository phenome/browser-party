import picture from "../art/feet.webp";
import { FEET_GAME, Robot } from "../sim/feet.ts";
import { t } from "../words/index.ts";
import type { Game } from "./game.ts";

const words = t.feet;

export const feet: Game<Robot> = {
  id: FEET_GAME,
  key: "feet",
  name: words.name,
  goal: words.goal,
  controls: [{ way: "press", name: words.controls[0]! }, { way: "press", name: words.controls[1]! }],
  each: words.each,
  picture,
  pictureAlt: words.picture,
  round: Robot,
  view: async () => new (await import("./feet-view.ts")).FeetView(),
  summary: words.summary,
  progress: round => {
    const far = Math.ceil(round.path.flags.at(-1)! - round.position.x);
    return far > 2 ? words.ahead(far) : words.both;
  },
};
