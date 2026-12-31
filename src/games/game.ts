// What the page needs to know about a game. Its rules are in src/sim/. To add one, write both and put it in index.ts.
import type { PerspectiveCamera, Scene } from "three/webgpu";
import type { Round } from "../sim/round.ts";
import type { Insets } from "../view/toys.ts";

/** What a control asks the player to do. "roll" is a tilt to the left and right as well. */
export type Way = "sideways" | "forward" | "roll" | "press";
export interface Control { readonly way: Way; readonly name: string }

export interface Holder { readonly seat: number; readonly job: number; readonly x: number; readonly y: number; readonly left: boolean; readonly right: boolean }

/** What a view shows in a frame. */
export interface Sight<R> {
  /** Missing on a card, where the view shows the game gently moving by itself. */
  readonly round: R | undefined;
  readonly players: readonly Holder[];
  /** Seconds since the page opened, and since the last frame. */
  readonly now: number;
  readonly seconds: number;
}
export interface View<R> {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  show(sight: Sight<R>): void;
  /** Aims the camera for a screen of this size, or for a card's picture. */
  fit(width: number, height: number, insets: Insets, card: boolean): void;
}

export interface Game<R extends Round = Round> {
  /** Its number in the match. */
  readonly id: number;
  /** Where its words are. */
  readonly key: "marble" | "engines" | "shadow";
  readonly name: string;
  /** What to do, in a few words. */
  readonly goal: string;
  /** In the order of their numbers in the match. */
  readonly controls: readonly Control[];
  /** The address of the picture on its card, 3 wide by 2 high, and what it shows. Without one, or if it doesn't load, the
   * card shows the game itself. */
  readonly picture?: string;
  readonly pictureAlt?: string;
  readonly round: abstract new () => R;
  /** Loads what draws it, and builds its models. */
  view(): Promise<View<R>>;
  /** What is said about a finished round next to its time. */
  summary(setbacks: number): string;
  /** How far the players are, in a few words. */
  progress(round: R): string;
}

/** Whether any of its controls is a tilt, so that a phone has to allow it. */
export const tilts = (game: Pick<Game, "controls">) => game.controls.some(control => control.way !== "press");
