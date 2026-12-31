import { Vec2, type f32, type i32 } from "@purrnet/cheetah";
import { Dice, HARDEST } from "./dice.ts";

/** The board goes from -HALF to HALF in x and z. */
export const HALF = 6;
export const RADIUS = 0.4;
export const HOLE_RADIUS = 0.6;
/** Half of a wall's thickness. */
const THIN = 0.15;
const NOBODY = -1;

/** The board of one round of Shared Marble. One way leads from the start to the flag, and dead ends lead off it. */
export class Maze {
  dice = new Dice();
  /** Cells across. */
  across: i32 = 3;
  /** Boxes on the board: left, top, right, bottom. The edge of the board is no box. */
  walls: f32[] = [];
  /** The middles of the holes. */
  holes: f32[] = [];
  /** Where the ball starts, and where it comes back once it was there. */
  checkpoints: f32[] = [];
  goalX = 0;
  goalZ = 0;

  /** The cell each one was reached from, NOBODY for the start, and whether it is open to the one right of it and below it. */
  from: i32[] = [];
  right: boolean[] = [];
  below: boolean[] = [];

  build(seed: i32, level: i32): void {
    const hard: i32 = Math.min(level, HARDEST) - 1;
    this.dice.seed = seed;
    // For each level, the cells across and how many of all cells have a hole.
    this.across = [3, 3, 4, 4, 4, 5, 5, 5, 5, 5][hard]!;
    const holes: i32 = [1, 3, 3, 5, 6, 7, 8, 10, 12, 14][hard]!;
    this.walls.length = 0;
    this.holes.length = 0;
    this.checkpoints.length = 0;
    const cells: i32 = this.across * this.across;
    const start: i32 = cells - this.across; // the near left corner
    const goal = this.carve(start);

    // The way back from the flag, turned round.
    const route: i32[] = [];
    let cell = goal;
    while (cell !== NOBODY) {
      route.splice(0, 0, cell);
      cell = this.from[cell]!;
    }
    const stops: i32 = hard < 8 ? 2 : 1;
    const safe: i32[] = [start, goal];
    this.checkpoints.push(this.x(start));
    this.checkpoints.push(this.z(start));
    for (let stop: i32 = 1; stop <= stops; stop++) {
      const at: i32 = route[Math.floor(route.length * stop / (stops + 1))]!;
      safe.push(at);
      this.checkpoints.push(this.x(at));
      this.checkpoints.push(this.z(at));
    }
    this.goalX = this.x(goal);
    this.goalZ = this.z(goal);

    const holed: boolean[] = [];
    let free: i32 = 0;
    for (let c: i32 = 0; c < cells; c++) {
      holed.push(false);
      if (!safe.includes(c)) free++;
    }
    let left: i32 = Math.min(holes, free);
    while (left > 0) {
      const c = this.dice.roll(cells);
      if (safe.includes(c) || holed[c]!) continue;
      holed[c] = true;
      left--;
    }

    const off = this.size() / 2 - THIN - HOLE_RADIUS;
    for (let i: i32 = 0; i < route.length; i++) {
      const c: i32 = route[i]!;
      if (!holed[c]!) continue;
      // A hole on the way is beside it: opposite the turn, or at one side of a straight passage.
      const before: i32 = route[i - 1]!;
      const after: i32 = route[i + 1]!;
      let sideX: i32 = 2 * this.column(c) - this.column(before) - this.column(after);
      let sideZ: i32 = 2 * this.row(c) - this.row(before) - this.row(after);
      if (sideX === 0) {
        const side: i32 = this.dice.roll(2) * 2 - 1;
        if (this.row(before) === this.row(c)) sideZ = side;
        else sideX = side;
      }
      this.holes.push(this.x(c) + sideX * off);
      this.holes.push(this.z(c) + sideZ * off);
    }
    for (let c: i32 = 0; c < cells; c++) {
      if (!holed[c]! || route.includes(c)) continue;
      this.holes.push(this.x(c));
      this.holes.push(this.z(c));
    }
    this.raise();
  }

  checkpoint(nth: i32): Vec2 {
    return new Vec2(this.checkpoints[nth * 2]!, this.checkpoints[nth * 2 + 1]!);
  }

  /** Opens cells into one another from the start until all are reached, and gives back the one farthest from it. */
  carve(start: i32): i32 {
    const cells: i32 = this.across * this.across;
    const steps: i32[] = [];
    this.from.length = 0;
    this.right.length = 0;
    this.below.length = 0;
    for (let c: i32 = 0; c < cells; c++) {
      steps.push(0);
      this.from.push(NOBODY);
      this.right.push(false);
      this.below.push(false);
    }
    steps[start] = 1;
    const trail: i32[] = [start];
    let farthest = start;
    while (trail.length > 0) {
      const cell: i32 = trail[trail.length - 1]!;
      const near: i32[] = [];
      if (this.column(cell) > 0 && steps[cell - 1] === 0) near.push(cell - 1);
      if (this.column(cell) < this.across - 1 && steps[cell + 1] === 0) near.push(cell + 1);
      if (this.row(cell) > 0 && steps[cell - this.across] === 0) near.push(cell - this.across);
      if (this.row(cell) < this.across - 1 && steps[cell + this.across] === 0) near.push(cell + this.across);
      if (near.length === 0) {
        trail.splice(trail.length - 1, 1);
        continue;
      }
      const next: i32 = near[this.dice.roll(near.length)]!;
      if (next === cell + 1) this.right[cell] = true;
      else if (next === cell - 1) this.right[next] = true;
      else if (next > cell) this.below[cell] = true;
      else this.below[next] = true;
      steps[next] = steps[cell]! + 1;
      this.from[next] = cell;
      if (steps[next]! > steps[farthest]!) farthest = next;
      trail.push(next);
    }
    return farthest;
  }

  /** Puts walls between the cells that aren't open to one another, each as long as it goes. */
  raise(): void {
    const size = this.size();
    for (let line: i32 = 0; line < this.across - 1; line++) {
      const at = -HALF + (line + 1) * size;
      let flat: i32 = 0;
      let deep: i32 = 0;
      for (let i: i32 = 0; i <= this.across; i++) {
        const shutBelow = i < this.across && !this.below[line * this.across + i]!;
        const shutRight = i < this.across && !this.right[i * this.across + line]!;
        const end = -HALF + i * size;
        if (shutBelow) flat++;
        else if (flat > 0) {
          this.wall(end - flat * size - THIN, at - THIN, end + THIN, at + THIN);
          flat = 0;
        }
        if (shutRight) deep++;
        else if (deep > 0) {
          this.wall(at - THIN, end - deep * size - THIN, at + THIN, end + THIN);
          deep = 0;
        }
      }
    }
  }
  wall(left: number, top: number, right: number, bottom: number): void {
    this.walls.push(Math.max(-HALF, left));
    this.walls.push(Math.max(-HALF, top));
    this.walls.push(Math.min(HALF, right));
    this.walls.push(Math.min(HALF, bottom));
  }

  column(cell: i32): i32 { return cell % this.across; }
  row(cell: i32): i32 { return Math.floor(cell / this.across); }
  size(): number { return HALF * 2 / this.across; }
  x(cell: i32): number { return -HALF + (this.column(cell) + 0.5) * this.size(); }
  z(cell: i32): number { return -HALF + (this.row(cell) + 0.5) * this.size(); }
}
