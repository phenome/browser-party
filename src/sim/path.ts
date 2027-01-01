import type { f32, i32 } from "@purrnet/cheetah";
import { Dice, HARDEST } from "./dice.ts";

/** How far a boot goes forward and back from the ankle. */
export const TOE = 0.42;
export const HEEL = 0.3;
/** How far a foot gets ahead of the other one. */
export const STRIDE = 1.45;
/** Half of a hurdle's width. */
export const HURDLE = 0.12;
/** Half of the mat at the finish, and of the ground around a flag. */
export const MAT = 1.2;
/** There is no place for a boot, or no ground. */
export const NOWHERE = -99;

/** The way to the finish in one round of Two Left Feet, from left to right. Cheetah keeps the name Path for itself. */
export class Trail {
  dice = new Dice();
  /** The ground, in order: left, right and top of each block. There can be a gap between two of them. `ice` has a 1 for each slippery one. */
  blocks: f32[] = [];
  ice: i32[] = [];
  /** The middle and the top of each hurdle. */
  hurdles: f32[] = [];
  /** The places that are safe once the robot came by: the start, those on the way, and the finish. */
  flags: f32[] = [];
  /** How far a boot that comes down beside a good place is helped onto it. */
  help = 0.3;
  /** Where the next block begins, and its top, while the way is built. */
  x = 0;
  top = 0;

  build(seed: i32, level: i32): void {
    const hard: i32 = Math.min(level, HARDEST) - 1;
    this.dice.seed = seed;
    this.blocks.length = 0;
    this.ice.length = 0;
    this.hurdles.length = 0;
    this.flags.length = 0;
    this.help = 0.32 - hard * 0.012;
    // For each level, how many there are of each thing on the way, and how many of them come between two flags.
    const plain: i32 = [4, 2, 1, 1, 0, 0, 0, 0, 0, 0][hard]!;
    let hurdles: i32 = [0, 2, 4, 2, 4, 3, 2, 2, 2, 3][hard]!;
    let stairs: i32 = [0, 0, 0, 2, 2, 2, 3, 3, 3, 3][hard]!;
    let stones: i32 = [0, 0, 0, 0, 0, 2, 3, 3, 3, 3][hard]!;
    let floes: i32 = [0, 0, 0, 0, 0, 0, 0, 1, 2, 3][hard]!;
    const apart: i32 = [1, 1, 1, 1, 1, 1, 2, 2, 3, 3][hard]!;
    const pieces: i32 = plain + hurdles + stairs + stones + floes;
    this.x = -7;
    this.top = 0;
    this.block(9, 0);
    this.flags.push(0);
    for (let piece: i32 = 0; piece < pieces; piece++) {
      // The plain ones come first, and the others in any order.
      if (piece < plain) {
        this.block(3.4, 0);
      } else {
        const one = this.dice.roll(hurdles + stairs + stones + floes);
        if (one < hurdles) {
          hurdles--;
          this.hurdle(hard);
        } else if (one < hurdles + stairs) {
          stairs--;
          this.stairs(hard);
        } else if (one < hurdles + stairs + stones) {
          stones--;
          this.stones(hard);
        } else {
          floes--;
          this.floe(hard);
        }
      }
      if (piece === pieces - 1) break;
      if (piece % apart === apart - 1) {
        this.block(MAT * 2, 0);
        this.flags.push(this.x - MAT);
      } else {
        this.block(1 + this.dice.roll(9) / 10, 0);
      }
    }
    this.block(1, 0);
    this.flags.push(this.x + MAT);
    this.block(8, 0);
  }

  block(long: number, ice: i32): void {
    this.blocks.push(this.x);
    this.x += long;
    this.blocks.push(this.x);
    this.blocks.push(this.top);
    this.ice.push(ice);
  }
  hurdle(hard: i32): void {
    this.block(1.3, 0);
    this.block(2.4, 0);
    this.hurdles.push(this.x - 1.2);
    this.hurdles.push(this.top + 0.28 + hard * 0.026);
  }
  /** Up, along and down again. */
  stairs(hard: i32): void {
    const steps: i32 = hard < 4 ? 2 : 2 + this.dice.roll(2);
    const rise = 0.26 + hard * 0.016;
    for (let step: i32 = 0; step < steps; step++) {
      this.top += rise;
      this.block(1.25, 0);
    }
    this.block(0.6, 0);
    for (let step: i32 = 1; step < steps; step++) {
      this.top -= rise;
      this.block(1.25, 0);
    }
    this.top = 0;
  }
  /** Stones with gaps around them. */
  stones(hard: i32): void {
    const stones: i32 = hard < 7 ? 2 : 2 + this.dice.roll(2);
    const gap = 0.48 + hard * 0.027;
    for (let stone: i32 = 0; stone < stones; stone++) {
      this.x += gap + this.dice.roll(3) / 20;
      this.block(1.35 - hard * 0.045, 0);
    }
    this.x += gap;
  }
  /** Ice, and later a gap right after it. */
  floe(hard: i32): void {
    this.block(4.2, 1);
    if (hard > 7) this.x += 0.6;
  }

  /** The block with this place on it, or -1 over a gap. */
  blockAt(x: number): i32 {
    for (let i: i32 = 0; i < this.ice.length; i++) if (x >= this.blocks[i * 3]! && x < this.blocks[i * 3 + 1]!) return i;
    return -1;
  }
  topAt(x: number): number {
    const at = this.blockAt(x);
    return at < 0 ? NOWHERE : this.blocks[at * 3 + 2]!;
  }

  /** The highest thing under a boot, which is as long as the boot and counts hurdles. */
  under(x: number): number {
    let top = NOWHERE;
    for (let i: i32 = 0; i < this.ice.length; i++) {
      if (x + TOE > this.blocks[i * 3]! + 0.01 && x - HEEL < this.blocks[i * 3 + 1]! - 0.01) top = Math.max(top, this.blocks[i * 3 + 2]!);
    }
    for (let i: i32 = 0; i * 2 < this.hurdles.length; i++) {
      if (x + TOE > this.hurdles[i * 2]! - HURDLE + 0.01 && x - HEEL < this.hurdles[i * 2]! + HURDLE - 0.01) top = Math.max(top, this.hurdles[i * 2 + 1]!);
    }
    return top;
  }

  /** How far a boot at the height `y` gets from `x` toward `to`, until its toe is at something higher. */
  reach(x: number, y: number, to: number): number {
    let far = to;
    for (let i: i32 = 0; i < this.ice.length; i++) {
      const left = this.blocks[i * 3]!;
      if (this.blocks[i * 3 + 2]! > y && left > x) far = Math.min(far, left - TOE);
    }
    for (let i: i32 = 0; i * 2 < this.hurdles.length; i++) {
      const left = this.hurdles[i * 2]! - HURDLE;
      if (this.hurdles[i * 2 + 1]! > y && left > x) far = Math.min(far, left - TOE);
    }
    return Math.max(x, far);
  }

  /** Where a boot stands that comes down here. It may be a bit to one side, or NOWHERE. */
  landing(x: number): number {
    let at = this.blockAt(x);
    let to = x;
    if (at < 0) {
      // Onto an edge that is near enough.
      let best = this.help;
      for (let i: i32 = 0; i < this.ice.length; i++) {
        const left = this.blocks[i * 3]!;
        const right = this.blocks[i * 3 + 1]!;
        if (Math.abs(x - left) < best) {
          best = Math.abs(x - left);
          at = i;
          to = left + 0.05;
        }
        if (Math.abs(x - right) < best) {
          best = Math.abs(x - right);
          at = i;
          to = right - 0.05;
        }
      }
      if (at < 0) return NOWHERE;
    }
    // Clear of the higher step behind it and the one ahead.
    const top = this.blocks[at * 3 + 2]!;
    if (at > 0 && this.blocks[at * 3 - 2]! > this.blocks[at * 3]! - 0.01 && this.blocks[at * 3 - 1]! > top) to = Math.max(to, this.blocks[at * 3]! + HEEL);
    if (at + 1 < this.ice.length && this.blocks[at * 3 + 3]! < this.blocks[at * 3 + 1]! + 0.01 && this.blocks[at * 3 + 5]! > top) to = Math.min(to, this.blocks[at * 3 + 1]! - TOE);
    for (let i: i32 = 0; i * 2 < this.hurdles.length; i++) {
      const before = this.hurdles[i * 2]! - HURDLE - TOE;
      const after = this.hurdles[i * 2]! + HURDLE + HEEL;
      if (to <= before || to >= after) continue;
      if (to - before <= this.help && to - before < after - to) return before;
      if (after - to <= this.help) return after;
      return NOWHERE;
    }
    return to;
  }

  /** The next place for a boot that could go as far as `most`, or the last one behind it. */
  near(x: number, most: number): number {
    for (let to = x; to <= most; to += 0.05) if (this.landing(to) > NOWHERE) return to;
    for (let to = x; to > x - 2; to -= 0.05) if (this.landing(to) > NOWHERE) return to;
    return x;
  }

  /**
   * How far a foot is stretched that could go as far as `most`, while the other one is at `from`. It isn't left hanging
   * over the middle of a hurdle, nor over a gap that is too wide from there. Over a gap behind the next stone it is.
   */
  stretch(from: number, most: number): number {
    const place = this.landing(most);
    if (place > NOWHERE) return place;
    for (let i: i32 = 0; i * 2 < this.hurdles.length; i++) {
      const before = this.hurdles[i * 2]! - HURDLE - TOE;
      if (most > before && most < this.hurdles[i * 2]! + HURDLE + HEEL) return before;
    }
    const at = this.blockAt(from);
    if (at < 0) return most;
    const edge = this.blocks[at * 3 + 1]!;
    // Whether there is ground between the gap after this block and there.
    for (let i: i32 = at + 1; i < this.ice.length; i++) if (this.blocks[i * 3]! > edge + 0.01 && this.blocks[i * 3]! < most) return most;
    let last = at;
    while (last + 1 < this.ice.length && this.blocks[last * 3 + 3]! < this.blocks[last * 3 + 1]! + 0.01) last++;
    return Math.min(most, this.blocks[last * 3 + 1]! - 0.05);
  }
}
