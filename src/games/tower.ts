import picture from "../art/tower.webp";
import { Blocks } from "../sim/blocks.ts";
import { SLIPPING, Tower, TOWER } from "../sim/tower.ts";
import { t } from "../words/index.ts";
import { Change } from "./change.ts";
import type { Game } from "./game.ts";

const words = t.tower;

let made = new Blocks();
const change = new Change();
/** The same blocks as the match has. What the page gets of a round has no methods. */
export function blocksOf(seed: number, level: number): Blocks {
  if (change.to(seed, level)) {
    made = new Blocks();
    made.build(seed, level);
  }
  return made;
}

/** From here on the tower shows that it is close to falling. */
export const RISKY = 0.66;

export const tower: Game<Tower> = {
  id: TOWER,
  key: "tower",
  name: words.name,
  goal: words.goal,
  controls: [{ way: "sideways", name: words.controls[0]! }, { way: "press", name: words.controls[1]! }],
  picture,
  pictureAlt: words.picture,
  round: Tower,
  view: async () => new (await import("./tower-view.ts")).TowerView(),
  summary: words.summary,
  progress: round => {
    const { xs, fast } = round, blocks = blocksOf(round.seed, round.level);
    if (round.tipping > 0) return words.tipping;
    if (round.slip > SLIPPING) return words.slipping;
    if (xs.length === blocks.count) return round.done ? words.stands : words.hold;
    const worst = blocks.worst(xs, fast);
    if (Math.abs(worst) < RISKY || Tower.fastens(xs.length, fast, blocks)) return words.blocks(xs.length, blocks.count);
    return worst < 0 ? words.leansLeft : words.leansRight;
  },
};
