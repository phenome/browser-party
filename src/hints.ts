// The words that tell a player what their hands do, for the device they hold. A computer is never told about tilting.
import type { Control, Game } from "./games/game.ts";
import { tilts } from "./games/game.ts";
import type { Device } from "./hands.ts";
import type { TiltState } from "./tilt.ts";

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
export function cardHint(game: Game, tilt: TiltState): string {
  if (!tilts(game)) return tilt === "none" ? "Space bar or mouse button" : "Hold the screen";
  if (tilt === "none") return "Arrow keys";
  return tilt === "refused" || tilt === "failed" || tilt === "silent" ? "Drag on the screen" : "Tilt your phone";
}

const WAYS: Record<Means, Record<Control["way"], string>> = {
  tilt: { sideways: "Tilt left and right", forward: "Tilt forward and back", roll: "Tilt left and right", press: "Hold the screen anywhere" },
  touch: { sideways: "Drag left and right", forward: "Drag up and down", roll: "Drag left and right", press: "Hold the screen anywhere" },
  keys: { sideways: "← → or A D", forward: "↑ ↓ or W S", roll: "← → or A D", press: "Hold Space or the mouse button" },
};

/** What to do for these controls, in a round. */
export function roundHint(controls: readonly Control[], means: Means): string {
  if (controls.length > 1 && controls.every(control => control.way === "press")) {
    return means === "keys" ? "← and → or A and D, one for each engine" : "Hold the left and right half, one for each engine";
  }
  if (controls.length > 1) return { tilt: "Tilt any way", touch: "Drag any way", keys: "Arrow keys or W A S D" }[means];
  return controls[0] ? WAYS[means][controls[0].way] : "";
}

/** Why the phone doesn't tilt the game, or nothing if it does or if this is no phone. */
export function tiltProblem(state: TiltState): string | undefined {
  switch (state) {
    case "ask": return "This phone asks before it lets the game feel you tilt it.";
    case "refused": return "Tilting wasn't allowed on this phone. Drag on the screen instead.";
    case "failed": return "Asking the phone for tilting went wrong. Drag on the screen instead.";
    case "silent": return "Tilting is allowed, but this phone sends no readings. Drag on the screen instead.";
  }
}
