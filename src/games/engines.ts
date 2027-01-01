import picture from "../art/engines.webp";
import { ENGINES, Ship } from "../sim/engines.ts";
import { t } from "../words/index.ts";
import type { Game } from "./game.ts";

const words = t.engines;

export const engines: Game<Ship> = {
  id: ENGINES,
  key: "engines",
  name: words.name,
  goal: words.goal,
  controls: [{ way: "press", name: words.controls[0]! }, { way: "press", name: words.controls[1]! }],
  each: words.each,
  picture,
  pictureAlt: words.picture,
  round: Ship,
  view: async () => new (await import("./engines-view.ts")).EnginesView(),
  summary: words.summary,
  progress: round => {
    const far = Math.round(round.course.pads.at(-2)! - round.position.x);
    return Math.abs(far) < 2 ? words.land : far > 0 ? words.ahead(far) : words.behind(-far);
  },
};
