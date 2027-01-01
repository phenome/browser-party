import type { f32, i32 } from "@purrnet/cheetah";
import { Dice, HARDEST } from "./dice.ts";

/** Half of the plinth that the first block stands on. Its top is at y = 0, and its middle at x = 0. */
export const PLINTH = 1.5;
/** How much of its width an odd block has where it is narrow. */
const NARROW = 0.64;
/** What leans more than this falls along with what falls off it. */
const SHAKEN = 0.7;
/** The numbers in `parts` for each block. */
const PART = 4;

/** The blocks of one round of Wobbly Tower, from the lowest to the one that reaches the line. Whichever falls comes again. */
export class Blocks {
  dice = new Dice();
  /** How many there are, and after how many the tower is made fast. */
  count: i32 = 0;
  section: i32 = 0;
  /** Each block is a lower and an upper half: where the lower one starts and ends, and then the upper one. All of it is seen from
   * the block's middle of mass, which hangs under the hook. */
  parts: f32[] = [];
  /** How high each one is, how heavy, and how high its top is above the plinth. */
  heights: f32[] = [];
  masses: f32[] = [];
  tops: f32[] = [];
  /** The side where the crane gets it: -1 is left and 1 right. */
  sides: i32[] = [];
  /** How long the rope is before it is lowered, how strong the wind gets, and how soon the block stops swinging. */
  rope = 0;
  wind = 0;
  calm = 0;

  build(seed: i32, level: i32): void {
    const hard: i32 = Math.min(level, HARDEST) - 1;
    this.dice.seed = seed;
    this.parts.length = 0;
    this.heights.length = 0;
    this.masses.length = 0;
    this.tops.length = 0;
    this.sides.length = 0;
    this.count = [4, 5, 5, 6, 7, 7, 8, 9, 9, 10][hard]!;
    this.section = [2, 3, 3, 4, 4, 4, 5, 5, 5, 5][hard]!;
    this.rope = [1.2, 1.3, 1.9, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.2][hard]!;
    this.wind = [0, 0, 0, 0, 0, 0.5, 0.65, 0.8, 0.9, 1][hard]!;
    this.calm = [1.5, 1.4, 1.1, 1, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65][hard]!;
    const wide: f32 = [2.5, 2.3, 2.15, 2.1, 2, 1.95, 1.9, 1.85, 1.8, 1.75][hard]!;
    let odd: i32 = [0, 0, 0, 2, 3, 4, 5, 6, 6, 7][hard]!;
    let top = 0;
    for (let i: i32 = 0; i < this.count; i++) {
      const width = wide * (92 + this.dice.roll(17)) / 100;
      const isOdd = this.dice.roll(this.count - i) < odd;
      if (isOdd) odd--;
      const height = isOdd ? 1.1 : 0.9 + this.dice.roll(3) / 20;
      // Wide above or below, with the narrow half to the left, in the middle or to the right.
      if (isOdd) this.add(width, this.dice.roll(2) === 0, (this.dice.roll(3) - 1) * width * (1 - NARROW) / 2, NARROW, height);
      else this.add(width, true, 0, 1, height);
      top += height;
      this.tops.push(top);
      this.sides.push(this.dice.roll(2) * 2 - 1);
    }
  }

  /** `off` is how far the other half's middle is from that of the wide one, and `part` how wide it is next to it. */
  add(width: number, wideBelow: boolean, off: number, part: number, height: number): void {
    const middle = off * part / (1 + part), half = width / 2, narrow = width * part / 2;
    const left = wideBelow ? -half : off - narrow, right = wideBelow ? half : off + narrow;
    const upperLeft = wideBelow ? off - narrow : -half, upperRight = wideBelow ? off + narrow : half;
    this.parts.push(left - middle);
    this.parts.push(right - middle);
    this.parts.push(upperLeft - middle);
    this.parts.push(upperRight - middle);
    this.heights.push(height);
    this.masses.push(width * (1 + part) * height);
  }

  /** How high the tower is with that many blocks. */
  topOf(blocks: i32): number { return blocks === 0 ? 0 : this.tops[blocks - 1]!; }

  /** The middle of what the next block is to stand on. */
  middle(xs: f32[]): number {
    const built: i32 = xs.length;
    return built === 0 ? 0 : xs[built - 1]! + (this.parts[built * PART - 2]! + this.parts[built * PART - 1]!) / 2;
  }

  /** Where a block touches what is under it, when they stand at the places in `xs`. Nothing is there if the end comes before the start. */
  start(block: i32, xs: f32[]): number {
    const under = block === 0 ? -PLINTH : xs[block - 1]! + this.parts[block * PART - 2]!;
    return Math.max(under, xs[block]! + this.parts[block * PART]!);
  }
  end(block: i32, xs: f32[]): number {
    const under = block === 0 ? PLINTH : xs[block - 1]! + this.parts[block * PART - 1]!;
    return Math.min(under, xs[block]! + this.parts[block * PART + 1]!);
  }

  /** Where the middle of mass of a block and all above it is over what carries it: 0 in the middle, -1 and 1 at its edges. */
  lean(block: i32, xs: f32[]): number {
    const start = this.start(block, xs), end = this.end(block, xs);
    let mass = 0;
    let sum = 0;
    for (let i: i32 = block; i < xs.length; i++) {
      mass += this.masses[i]!;
      sum += this.masses[i]! * xs[i]!;
    }
    const off = sum / mass - (start + end) / 2;
    if (end - start < 0.02) return off < 0 ? -9 : 9;
    return Math.max(-9, Math.min(9, off * 2 / (end - start)));
  }

  /** The lean closest to an edge, of the blocks that aren't made fast. */
  worst(xs: f32[], fast: i32): number {
    let worst = 0;
    for (let i: i32 = fast; i < xs.length; i++) {
      const lean = this.lean(i, xs);
      if (Math.abs(lean) > Math.abs(worst)) worst = lean;
    }
    return worst;
  }

  /** The lowest block that falls with all above it, or -1 if the tower stands. What is left below isn't so
   * crooked that the next block would fall as well. */
  falling(xs: f32[], fast: i32): i32 {
    const left: f32[] = [...xs];
    let lowest: i32 = -1;
    for (let i: i32 = fast; i < left.length; i++) {
      if (Math.abs(this.lean(i, left)) < (lowest < 0 ? 1 : SHAKEN)) continue;
      lowest = i;
      while (left.length > i) left.pop();
      i = fast - 1;
    }
    return lowest;
  }

  /** The wind to the right, from -1 to 1 where it is strongest. It changes slowly. */
  static blows(wind: number, seed: i32, ticks: i32): number {
    const phase = seed % 97, time = ticks / 60;
    return wind * (0.65 * Math.sin(time * 0.35 + phase) + 0.35 * Math.sin(time * 0.8 + phase * 1.7));
  }

  /** How far to the right the loose part is, so high above where it is fast. It bends like a blade of grass. */
  static bent(bend: number, high: number): number { return bend * high * high; }
}
