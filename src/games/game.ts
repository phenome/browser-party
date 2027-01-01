// What the page needs to know about a game. README.md says what to write for a new one.
import type { PerspectiveCamera, Scene } from "three/webgpu";
import type { Round } from "../sim/round.ts";
import type { Insets } from "../view/toys.ts";
import type { Words } from "../words/index.ts";

/** What a control asks the player to do. "roll" is a tilt to the left and right as well. */
export type Way = "sideways" | "forward" | "roll" | "press";
export interface Control { readonly way: Way; readonly name: string }

/** What a control gets from those who hold it, on average. A button counts from 0 to 1. */
export interface Push { readonly x: number; readonly y: number; readonly pressed: number }

/** What a view shows in a frame. */
export interface Sight<R> {
  /** Missing on a card, where the view shows the game gently moving by itself. */
  readonly round: R | undefined;
  /** For each control. Empty on a card. */
  readonly pushes: readonly Push[];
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

/** The parts of the words that are a game's. */
export type GameKey = { [K in keyof Words]: Words[K] extends { goal: string } ? K : never }[keyof Words];

export interface Game<R extends Round = Round> {
  /** Its number in the match. */
  readonly id: number;
  /** Where its words are. */
  readonly key: GameKey;
  readonly name: string;
  /** What to do, in a few words. */
  readonly goal: string;
  /** In the order of their numbers in the match. */
  readonly controls: readonly Control[];
  /** For a game of two buttons: what someone alone has one for, as in "one for each engine". */
  readonly each?: string;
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
/** Whether any of them is a button. */
export const presses = (game: Pick<Game, "controls">) => game.controls.some(control => control.way === "press");
