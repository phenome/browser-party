import picture from "../art/mirrors.webp";
import { Mirrors, MIRRORS } from "../sim/mirrors.ts";
import { Beam, End, Rays } from "../sim/rays.ts";
import { t } from "../words/index.ts";
import type { Game } from "./game.ts";

const words = t.mirrors;

/** The board of a round, which the page makes again from its seed, and the light on it. */
export class Board {
  readonly map = new Rays();
  readonly beam = new Beam();
  #built = "";
  /** Makes the board if it isn't there yet, and answers whether it is a new one. */
  build(seed: number, level: number, nth: number): boolean {
    const name = `${seed} ${level} ${nth}`;
    if (name === this.#built) return false;
    this.#built = name;
    this.map.build(seed, level, nth);
    return true;
  }
}

/** The light counts as nearly there this far beside the crystal's edge, in units. */
const NEARLY = 0.7;
const board = new Board();

export const mirrors: Game<Mirrors> = {
  id: MIRRORS,
  key: "mirrors",
  name: words.name,
  goal: words.goal,
  controls: [{ way: "sideways", name: words.controls[0]! }, { way: "forward", name: words.controls[1]! }],
  picture,
  pictureAlt: words.picture,
  round: Mirrors,
  view: async () => new (await import("./mirrors-view.ts")).MirrorsView(),
  summary: words.summary,
  progress: round => {
    const { map, beam } = board;
    board.build(round.seed, round.level, round.board);
    const count = words.count(round.progress, map.crystals);
    if (round.progress > round.board || round.done) return `${words.awake} ${count}`;
    beam.shine(map, round.first, round.second, round.ticks);
    const says = !beam.caught ? words.miss : beam.end === End.Crystal ? words.hold : beam.near < map.crystalSize + NEARLY ? words.near : words.caught;
    return `${says} · ${count}`;
  },
};
