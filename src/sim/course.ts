import { Vec2, type f32, type i32 } from "@purrnet/cheetah";
import { Dice, HARDEST } from "./dice.ts";

/** The world starts at FIRST_X, and goes up to TOP. Its ground is at y = 0. */
export const FIRST_X = -1;
export const TOP = 11;
/** Half of a pad's width. */
export const REACH = 1.9;
/** Where the ship starts, the first rock, and from the middle of one to the next. */
const START_X = 2;
const FIRST_ROCK = 9;
const APART = 6.5;
/** How much higher the lowest way past a rock is with each level. */
const TALLER = 0.2;
/** Half of a rock's width. */
const WIDE = 1.5;
/** Ticks in which a rock that moves goes up and down once, and how far to each side. */
const SWING_TICKS = 300;
const SWING = 0.8;

/** The way from the first pad to the last, in one round of One Engine Each. */
export class Course {
  dice = new Dice();
  /** Blocks: left, bottom, right, top. The first one is the ground. `swings` has how far each moves up and down. */
  blocks: f32[] = [];
  swings: f32[] = [];
  /** The middles of the pads' tops: the start, those on the way, which are safe once the ship came by, and the last one. */
  pads: f32[] = [];
  lastX = 0;

  build(seed: i32, level: i32): void {
    const hard: i32 = Math.min(level, HARDEST) - 1;
    this.dice.seed = seed;
    this.blocks.length = 0;
    this.swings.length = 0;
    this.pads.length = 0;
    // For each level, how many rocks there are, how many of them leave a gap, how high that is, and how many move.
    const rocks: i32 = [1, 2, 2, 3, 3, 4, 4, 5, 5, 6][hard]!;
    let gates: i32 = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5][hard]!;
    const high: f32 = [5, 5, 4.8, 4.6, 4.4, 4.2, 4.2, 4, 3.8, 3.6][hard]!;
    let moving: i32 = [0, 0, 0, 0, 0, 0, 1, 2, 2, 3][hard]!;
    this.block(-20, -4, 200, 0, 0);
    this.pad(START_X, 0);
    let x = FIRST_ROCK;
    let middle = 3;
    for (let rock: i32 = 0; rock < rocks; rock++) {
      const left: i32 = rocks - rock;
      const gate = this.dice.roll(left) < gates;
      // The next one is never so much higher or lower that the ship can't get there in time.
      const least = Math.max(high / 2 + 0.6 + hard * TALLER, middle - 2);
      const most = Math.min(TOP - high / 2 - 0.8, middle + 2);
      middle = least + (most - least) * this.dice.roll(101) / 100;
      if (gate) {
        const moves = this.dice.roll(gates) < moving;
        const swing = moves ? SWING : 0;
        gates--;
        if (moves) moving--;
        this.block(x - WIDE, moves ? -4 : 0, x + WIDE, middle - high / 2, swing);
        this.block(x - WIDE, middle + high / 2, x + WIDE, TOP + 6, swing);
      } else {
        this.block(x - WIDE, 0, x + WIDE, middle - 0.6, 0);
      }
      x += APART;
      // A safe pad on a low rock after every second one, but not right before the end.
      if (rock % 2 === 1 && left > 1) {
        const top = 0.6 + this.dice.roll(11) / 10;
        this.block(x - 2, 0, x + 2, top, 0);
        this.pad(x, top);
        x += APART;
        middle = Math.min(middle, 5);
      }
    }
    this.pad(x, 0);
    this.lastX = x + 4;
  }

  block(left: number, bottom: number, right: number, top: number, swing: number): void {
    this.blocks.push(left);
    this.blocks.push(bottom);
    this.blocks.push(right);
    this.blocks.push(top);
    this.swings.push(swing);
  }
  pad(x: number, y: number): void {
    this.pads.push(x);
    this.pads.push(y);
  }
  padAt(nth: i32): Vec2 {
    return new Vec2(this.pads[nth * 2]!, this.pads[nth * 2 + 1]!);
  }

  /** How far a block with this swing is from its place after so many ticks. Those far from each other aren't in step. */
  static moved(swing: number, x: number, ticks: number): number {
    return swing === 0 ? 0 : Math.sin(ticks / SWING_TICKS * Math.PI * 2 + x) * swing;
  }
}
