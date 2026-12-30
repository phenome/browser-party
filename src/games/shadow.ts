import picture from "../art/shadow.webp";
import { CLOSE, PICTURES, Sculpture, SHADOW } from "../sim/shadow.ts";
import type { Game } from "./game.ts";
import { PICTURE_LIST } from "./pictures.ts";

/** From 0 when it is a quarter turn off to 1 when it is close enough. */
export const warmth = (off: number) => Math.max(0, Math.min(1, 1 - (off - CLOSE) / 1.3));

export const pictureOf = (round: Sculpture) =>
  PICTURE_LIST[(round.first + (round.cheer > 0 || round.done ? round.progress - 1 : round.progress)) % PICTURES]!;

export const shadow: Game<Sculpture> = {
  id: SHADOW,
  name: "Shadow Match",
  goal: "Turn the blocks until their shadow fills the outline",
  controls: [
    { way: "sideways", name: "Turn left and right" }, { way: "forward", name: "Turn up and down" }, { way: "roll", name: "Roll" },
  ],
  picture,
  pictureAlt: "A cloud of wooden, pink, cyan and lime blocks, whose shadow is a heart",
  round: Sculpture,
  view: async () => new (await import("./shadow-view.ts")).ShadowView(),
  progress: round => {
    const done = round.cheer > 0 || round.done;
    if (done) return `It's a ${pictureOf(round).name}! ${round.progress} of ${PICTURES}`;
    const warm = warmth(Sculpture.off(round.yaw, round.pitch, round.roll));
    return `${round.held > 0 ? "Hold it there!" : warm > 0.8 ? "Hot" : warm > 0.55 ? "Warmer" : warm > 0.3 ? "Lukewarm" : "Cold"} · ${round.progress} of ${PICTURES}`;
  },
};
