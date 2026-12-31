// The words that tell a player what their hands do, for the device they hold. A computer is never told about tilting.
import type { Control, Game } from "./games/game.ts";
import { tilts } from "./games/game.ts";
import type { Device } from "./hands.ts";
import type { TiltState } from "./tilt.ts";
import { t } from "./words/index.ts";

/** How this player tilts now: with the phone, a finger or the keys. */
export type Means = "tilt" | "touch" | "keys";

/** Before anything was used, a phone tilts if it can, and a computer has its keys. */
export function meansOf(device: Device | undefined, tilt: TiltState): Means {
  if (device === "keys") return "keys";
  if (device === "tilt") return "tilt";
  if (tilt === "none") return "keys";
  return ["ready", "waiting", "on"].includes(tilt) ? "tilt" : "touch";
}

/** On a card. */
export function cardHint(game: Pick<Game, "controls">, tilt: TiltState): string {
  const words = t.hints.card;
  if (!tilts(game)) return tilt === "none" ? words.pressKeys : words.press;
  if (tilt === "none") return words.keys;
  return tilt === "refused" || tilt === "failed" || tilt === "silent" ? words.touch : words.tilt;
}

/** What to do for these controls, in a round. */
export function roundHint(controls: readonly Control[], means: Means): string {
  const words = t.hints[means];
  if (controls.length > 1) return controls.every(control => control.way === "press") ? words.both : words.any;
  return controls[0] ? words[controls[0].way] : "";
}

/** Why the phone doesn't tilt the game, or nothing if it does or if this is no phone. */
export function tiltProblem(state: TiltState): string | undefined {
  return state === "ask" || state === "refused" || state === "failed" || state === "silent" ? t.tiltTrouble[state] : undefined;
}
