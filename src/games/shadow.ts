import picture from "../art/shadow.webp";
import { CLOSE, PICTURES, Sculpture, SHADOW } from "../sim/shadow.ts";
import { t } from "../words/index.ts";
import type { Game } from "./game.ts";
import { PICTURE_LIST } from "./pictures.ts";

const words = t.shadow;

/** From 0 when it is a quarter turn off to 1 when it is close enough. */
export const warmth = (off: number) => Math.max(0, Math.min(1, 1 - (off - CLOSE) / 1.3));

export const pictureOf = (round: Sculpture) =>
  PICTURE_LIST[(round.first + (round.cheer > 0 || round.done ? round.progress - 1 : round.progress)) % PICTURES]!;

export const shadow: Game<Sculpture> = {
  id: SHADOW,
  key: "shadow",
  name: words.name,
  goal: words.goal,
  controls: [
    { way: "sideways", name: words.controls[0]! }, { way: "forward", name: words.controls[1]! }, { way: "roll", name: words.controls[2]! },
  ],
  picture,
  pictureAlt: words.picture,
  round: Sculpture,
  view: async () => new (await import("./shadow-view.ts")).ShadowView(),
  summary: words.summary,
  progress: round => {
    const count = words.count(round.progress, PICTURES);
    const done = round.cheer > 0 || round.done;
    if (done) return `${words.found[pictureOf(round).name]} ${count}`;
    const warm = warmth(Sculpture.off(round.yaw, round.pitch, round.roll));
    return `${round.held > 0 ? words.hold : warm > 0.8 ? words.hot : warm > 0.55 ? words.warmer : warm > 0.3 ? words.lukewarm : words.cold} · ${count}`;
  },
};
