// The words that tell a player what their hands do, for the device they hold. A computer is never told about tilting.
import type { Control, Game } from "./games/game.ts";
import { presses, tilts } from "./games/game.ts";
import type { Device } from "./hands.ts";
import { isProblem, type TiltState } from "./tilt.ts";
import { t } from "./words/index.ts";

/** How this player tilts now: with the phone, a finger or the keys. */
export type Means = "tilt" | "touch" | "keys";

/** Before anything was used, a phone tilts if it can, and a computer has its keys. */
export function meansOf(device: Device | undefined, tilt: TiltState): Means {
  if (device === "keys") return "keys";
  if (tilt === "none") return "keys";
  return tilt === "waiting" || tilt === "on" ? "tilt" : "touch";
}

/** On a card. */
export function cardHint(game: Pick<Game, "controls">, tilt: TiltState): string {
  const words = t.hints.card;
  if (!tilts(game)) return tilt === "none" ? words.pressKeys : words.press;
  // One team tilts and the other presses, and nobody knows yet which one they will be in.
  if (presses(game)) return tilt === "none" ? words.eitherKeys : isProblem(tilt) ? words.eitherTouch : words.either;
  if (tilt === "none") return words.keys;
  return isProblem(tilt) ? words.touch : words.tilt;
}

/** What to do for these controls of a game, in a round. */
export function roundHint(game: Pick<Game, "each">, controls: readonly Control[], means: Means): string {
  const words = t.hints[means];
  if (controls.length > 1) {
    if (!presses({ controls })) return words.any;
    return tilts({ controls }) ? words.mixed : [words.both, game.each].filter(Boolean).join(", ");
  }
  return controls[0] ? words[controls[0].way] : "";
}

/** Why the phone doesn't tilt the game, or nothing if it does or if this is no phone. Who also `presses` drags on the left. */
export function tiltProblem(state: TiltState, presses = false): string | undefined {
  if (state === "ask") return t.tiltTrouble.ask;
  return isProblem(state) ? `${t.tiltTrouble[state]} ${presses ? t.tiltTrouble.dragLeft : t.tiltTrouble.drag}` : undefined;
}
