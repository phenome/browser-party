// What the match tells this page, for its sounds, celebrations and the session log. The match calls `tell` once
// everyone agrees that it happened.

export type Happening =
  /** The vote ended for `game`. `value` is 1 if a tiebreak chose it. */
  | "chosen"
  | "started"
  /** Something went wrong: a fall, a crash or a block that slipped off. `value` counts them. */
  | "setback"
  /** One more part of the level is done: a checkpoint, a picture, a block or a crystal. `value` counts them. */
  | "progress"
  /** `value` is the time in ticks. */
  | "finished"
  /** Enough players went back to the games. */
  | "stopped";

const NAMES: readonly Happening[] = ["chosen", "started", "setback", "progress", "finished", "stopped"];
type Listener = (what: Happening, game: number, value: number) => void;
const listeners = new Set<Listener>();

export const onHappening = (listener: Listener) => void listeners.add(listener);

export function tell(what: number, game: number, value: number): void {
  for (const listener of listeners) listener(NAMES[what]!, game, value);
}

/** Where the shared object of a round was at a tick. */
export interface Place { readonly tick: number; readonly x: number; readonly y: number; readonly z: number }
type PlaceListener = (place: Place, agreed: boolean) => void;
let placeListener: PlaceListener | undefined;

/** Hears where the shared object is ten times a second: as this page guessed it, and later as everyone agreed. */
export const onPlace = (listener: PlaceListener) => { placeListener = listener; };
export const tellPlace = (place: Place, agreed: boolean) => placeListener?.(place, agreed);
