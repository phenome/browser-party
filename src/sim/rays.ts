import { Vec2, type f32, type i32 } from "@purrnet/cheetah";
import { Dice } from "./dice.ts";

/** The map is laid out in whole steps, this many to a unit, so that the match and each page place everything alike. */
export const STEPS = 5;
/** The board's edges, in steps from its middle. Forward is toward -z. */
export const EDGE_X = 28;
export const EDGE_Z = 32;
/** How far from the middle the lamp is, and the row that it and the first mirror stand in. */
const LAMP_X = 24;
const ROW = 25;
/** A wall's thickness. */
const THICK = 3;
/** What is kept free around a crystal, and around a mirror. */
const CRYSTAL_ROOM = 5;
const MIRROR_ROOM = 8;
/** Half of a square around the largest crystal. */
const CRYSTAL_HALF = 4;
/** Where the fixed mirror's glass is, and half of its length. */
const FIXED_X = 27;
const FIXED_HALF = 7;
/** Half a mirror's width, in units. The second one gets smaller with the levels. */
export const FIRST_HALF = 0.9;
/** The light can be turned this far to either side of the middle, in radians. */
export const MOST_TURN = 1.2;
/** Ticks in which a crystal goes along its track and back. */
const TRACK_TICKS = 840;
/** Farther than anything is from anything. */
const FAR = 99;

/** Where the light ends. */
export enum End { Edge, Wall, Back, Crystal }

/**
 * The board for one crystal. The lamp shines on the first mirror, which is at the near edge and sends the light forward.
 * The second one is at one side and sends it to the other. So a push to the right moves the light to the right, and a
 * push forward moves it forward, whichever way the glass has to turn for that.
 */
export class Board {
  dice = new Dice();
  /** How many crystals the level has. */
  crystals: i32 = 4;
  /** 1 if the lamp is on the right, and -1 if it is on the left. The same for the second mirror. */
  lampSide: i32 = 1;
  side: i32 = 1;
  firstX: i32 = 0;
  secondX: i32 = 0;
  secondZ: i32 = 0;
  crystalX: i32 = 0;
  crystalZ: i32 = 0;
  /** How far the crystal moves to each side of its place, toward the viewer and back. */
  track: i32 = 0;
  /** Whether the light has to go by a fixed mirror at the edge, and how far down the edge that is. */
  fixed = false;
  fixedZ: i32 = 0;
  /** Boxes: left, top, right, bottom. */
  walls: i32[] = [];
  /** Units. */
  crystalSize = 0.8;
  secondHalf = 1;
  /** Where the mirrors send the light at the start. */
  startFirst = 0;
  startSecond = 0;

  /** The board for the crystal `nth`, from 0. Each one follows from those before it. */
  build(seed: i32, level: i32, nth: i32): void {
    const hard: i32 = Dice.hard(level);
    this.dice.seed = seed;
    // A level has one more crystal than the last, or more of them that are unlike the plain ones.
    this.crystals = [4, 5, 5, 6, 6, 7, 8, 8, 9, 10][hard]!;
    this.crystalSize = 0.8 - hard * 0.035;
    this.secondHalf = 1 - hard * 0.025;
    // How many of them need the fixed mirror, and how many move.
    let fixed: i32 = [0, 0, 1, 1, 2, 2, 2, 3, 3, 4][hard]!;
    let moving: i32 = [0, 0, 0, 0, 0, 1, 2, 3, 5, 6][hard]!;
    const walls: i32 = [0, 1, 2, 2, 3, 3, 4, 4, 5, 6][hard]!;
    const room: i32 = [7, 7, 6, 6, 6, 5, 5, 5, 4, 4][hard]!;
    this.lampSide = this.dice.roll(2) * 2 - 1;
    this.firstX = this.dice.roll(13) - 6;
    this.side = this.dice.roll(2) * 2 - 1;
    for (let i: i32 = 0; i <= nth; i++) {
      this.side = -this.side; // the second mirror changes sides, so each crystal is new for both teams
      const kind: i32 = this.dice.roll(this.crystals - i);
      this.fixed = kind < fixed;
      const moves = !this.fixed && kind < fixed + moving;
      if (this.fixed) fixed--;
      if (moves) moving--;
      this.track = moves ? 6 : 0;
      while (!this.place()) { /* other dice. tests/unit/mirrors.test.ts tries that every seed gets there */ }
      for (let wall: i32 = 0; wall < walls; wall++) this.narrow(room);
      const offFirst: i32 = this.dice.roll(100);
      const offSecond: i32 = this.dice.roll(100);
      this.startFirst = Board.start(this.aimFirst(), offFirst, hard);
      this.startSecond = Board.start(this.aimSecond(), offSecond, hard);
    }
  }

  /** Rolls a place for everything that has to be there, and answers whether the light can take its way and no other. */
  place(): boolean {
    const way: i32 = -this.side; // where the second mirror sends the light
    this.walls.length = 0;
    this.secondX = this.side * (17 + this.dice.roll(7));
    this.secondZ = this.dice.roll(24) - 26;
    this.crystalX = way * (this.fixed ? this.dice.roll(17) - 8 : 6 + this.dice.roll(17));
    this.crystalZ = this.dice.roll(39) - 26;
    if (this.crystalZ - this.track < -26 || this.crystalZ + this.track > 12) return false;
    const over: i32 = Math.abs(this.secondX - this.firstX);
    if (over * 5 > (ROW - this.secondZ) * 6) return false;
    // Seen from the second mirror the crystal is well to the side, and so is its image in the fixed mirror.
    const far: i32 = Math.abs(this.targetX() - this.secondX);
    const up: i32 = Math.abs(this.crystalZ - this.secondZ) + this.track;
    if (far < 25 || up * 6 > far * 7) return false;
    const toFirstX: i32 = this.firstX - this.secondX;
    const toFirstZ: i32 = ROW - this.secondZ;
    if (!Board.wellApart(toFirstX, toFirstZ, this.targetX() - this.secondX, this.crystalZ - this.secondZ)) return false;
    if (this.fixed) {
      const part: i32 = (this.crystalZ - this.secondZ) * Math.abs(way * FIXED_X - this.secondX);
      this.fixedZ = this.secondZ + Math.trunc(part / far);
      if (this.fixedZ < -24 || this.fixedZ > 16) return false;
      // The first mirror alone mustn't reach the crystal by it.
      const other: i32 = (this.crystalZ - ROW) * Math.abs(way * FIXED_X - this.firstX);
      const across: i32 = Math.abs(this.targetX() - this.firstX);
      if (Math.abs(ROW + Math.trunc(other / across) - this.fixedZ) < FIXED_HALF + 5) return false;
    }
    // The crystal is in nobody's way.
    const space: i32 = CRYSTAL_ROOM + 2;
    const left: i32 = this.crystalX - space;
    const top: i32 = this.crystalZ - this.track - space;
    const right: i32 = this.crystalX + space;
    const bottom: i32 = this.crystalZ + this.track + space;
    if (Board.crosses(this.firstX, ROW, this.secondX, this.secondZ, left, top, right, bottom)) return false;
    if (this.fixed && Board.crosses(this.secondX, this.secondZ, way * FIXED_X, this.fixedZ, left, top, right, bottom)) return false;
    if (!this.screenFirst()) return false;
    return !this.fixed || this.screenSecond();
  }

  /** A wall between the first mirror and the crystal. */
  screenFirst(): boolean {
    const most: i32 = ROW - 10;
    const least: i32 = this.crystalZ + this.track + CRYSTAL_ROOM + 3;
    if (least > most) return false;
    const rows: i32 = most - least + 1;
    const from: i32 = this.dice.roll(rows);
    for (let i: i32 = 0; i < rows; i++) {
      const z: i32 = least + (from + i) % rows;
      let left: i32 = EDGE_X;
      let right: i32 = -EDGE_X;
      for (let corner: i32 = 0; corner < 4; corner++) {
        const x: i32 = this.crystalX + (corner % 2 === 0 ? -CRYSTAL_HALF : CRYSTAL_HALF);
        const reach: i32 = this.track + CRYSTAL_HALF;
        const far: i32 = ROW - this.crystalZ + (corner < 2 ? -reach : reach);
        const at: i32 = this.firstX + Math.trunc((x - this.firstX) * (ROW - z) / far);
        left = Math.min(left, at - 1);
        right = Math.max(right, at + 1);
      }
      if (right - left > 20 || left < -EDGE_X || right > EDGE_X) continue;
      if (this.wall(left, z - 1, right, z - 1 + THICK, 3)) return true;
    }
    return false;
  }

  /** A wall between the second mirror and the crystal, so that only the way by the fixed mirror is left. */
  screenSecond(): boolean {
    const way: i32 = -this.side;
    const most: i32 = Math.abs(this.crystalX - this.secondX) - CRYSTAL_ROOM - 3;
    const least: i32 = MIRROR_ROOM + 2;
    if (least > most) return false;
    const columns: i32 = most - least + 1;
    const from: i32 = this.dice.roll(columns);
    for (let i: i32 = 0; i < columns; i++) {
      const away: i32 = least + (from + i) % columns;
      const x: i32 = this.secondX + way * away;
      let top: i32 = EDGE_Z;
      let bottom: i32 = -EDGE_Z;
      for (let corner: i32 = 0; corner < 4; corner++) {
        const z: i32 = this.crystalZ + (corner % 2 === 0 ? -CRYSTAL_HALF : CRYSTAL_HALF);
        const far: i32 = Math.abs(this.crystalX - this.secondX) + (corner < 2 ? -CRYSTAL_HALF : CRYSTAL_HALF);
        const at: i32 = this.secondZ + Math.trunc((z - this.secondZ) * away / far);
        top = Math.min(top, at - 1);
        bottom = Math.max(bottom, at + 1);
      }
      if (this.wall(x - 1, top, x - 1 + THICK, bottom, 3)) return true;
    }
    return false;
  }

  /** One more wall close to the light's way, if there is a place for it. */
  narrow(room: i32): void {
    for (let attempt: i32 = 0; attempt < 30; attempt++) {
      const long: i32 = 6 + this.dice.roll(7);
      const lies = this.dice.roll(2) === 0;
      const width: i32 = lies ? long : THICK;
      const depth: i32 = lies ? THICK : long;
      const left: i32 = this.dice.roll(2 * EDGE_X - width) - EDGE_X;
      const top: i32 = this.dice.roll(2 * EDGE_Z - 17 - depth) - EDGE_Z; // not in the lamp's row
      if (!this.onWay(left - room - 7, top - room - 7, left + width + room + 7, top + depth + room + 7)) continue;
      if (this.wall(left, top, left + width, top + depth, room)) return;
    }
  }

  /** Puts a wall there, if it leaves that much room beside the light's way and some around everything else. */
  wall(left: i32, top: i32, right: i32, bottom: i32, room: i32): boolean {
    if (this.onWay(left - room, top - room, right + room, bottom + room)) return false;
    if (Board.touches(left, top, right, bottom, this.firstX, ROW, 9, 9)) return false;
    if (Board.touches(left, top, right, bottom, this.secondX, this.secondZ, MIRROR_ROOM, MIRROR_ROOM)) return false;
    if (Board.touches(left, top, right, bottom, this.crystalX, this.crystalZ, CRYSTAL_ROOM + 1, CRYSTAL_ROOM + 1 + this.track)) return false;
    if (this.fixed && Board.touches(left, top, right, bottom, -this.side * FIXED_X, this.fixedZ, 5, FIXED_HALF + 2)) return false;
    for (let i: i32 = 0; i < this.walls.length; i += 4) {
      if (left < this.walls[i + 2]! + 2 && right > this.walls[i]! - 2 && top < this.walls[i + 3]! + 2 && bottom > this.walls[i + 1]! - 2) return false;
    }
    this.walls.push(left);
    this.walls.push(top);
    this.walls.push(right);
    this.walls.push(bottom);
    return true;
  }

  /** Whether the light goes through this box on its way to the crystal, wherever on its track that is. */
  onWay(left: i32, top: i32, right: i32, bottom: i32): boolean {
    if (Board.crosses(this.firstX, ROW, this.secondX, this.secondZ, left, top, right, bottom)) return true;
    if (this.fixed) {
      const x: i32 = -this.side * FIXED_X;
      return Board.crosses(this.secondX, this.secondZ, x, this.fixedZ, left, top, right, bottom)
        || Board.crosses(x, this.fixedZ, this.crystalX, this.crystalZ, left, top, right, bottom);
    }
    for (let at: i32 = -this.track; at <= this.track; at += 3) {
      if (Board.crosses(this.secondX, this.secondZ, this.crystalX, this.crystalZ + at, left, top, right, bottom)) return true;
    }
    return false;
  }

  /** Where the second mirror has to send the light: to the crystal, or to its image behind the fixed mirror. */
  targetX(): i32 { return this.fixed ? -this.side * FIXED_X * 2 - this.crystalX : this.crystalX; }

  lamp(): Vec2 { return new Vec2(this.lampSide * LAMP_X / STEPS, ROW / STEPS); }
  first(): Vec2 { return new Vec2(this.firstX / STEPS, ROW / STEPS); }
  second(): Vec2 { return new Vec2(this.secondX / STEPS, this.secondZ / STEPS); }
  /** The middle of the fixed mirror. */
  third(): Vec2 { return new Vec2(-this.side * FIXED_X / STEPS, this.fixedZ / STEPS); }
  thirdHalf(): number { return FIXED_HALF / STEPS; }
  /** Where the crystal is after so many ticks. */
  crystal(ticks: number): Vec2 {
    return new Vec2(this.crystalX / STEPS, (this.crystalZ + Math.sin(ticks / TRACK_TICKS * Math.PI * 2) * this.track) / STEPS);
  }

  /** The turns with which the light goes from the middle of one thing to the next. */
  aimFirst(): number {
    const to = this.second().sub(this.first());
    return Math.atan2(to.x, -to.y);
  }
  aimSecond(): number {
    const forward: number = this.secondZ - this.crystalZ;
    const aside: number = Math.abs(this.targetX() - this.secondX);
    return Math.atan2(forward, aside);
  }

  /** Which way the light goes from each mirror's middle. 0 is straight forward for the first, and straight to the side for the second. */
  static wayFirst(turn: number): Vec2 { return new Vec2(Math.sin(turn), -Math.cos(turn)); }
  static waySecond(turn: number, side: number): Vec2 { return new Vec2(-side * Math.cos(turn), -Math.sin(turn)); }
  /** Where the glass has to face to send light that comes from `from` that way. */
  static facing(at: Vec2, from: Vec2, way: Vec2): Vec2 { return from.sub(at).normalized().add(way).normalized(); }

  /** A start to one side of where the light has to go, farther off in harder levels. */
  static start(aim: number, random: i32, hard: i32): number {
    const off = 0.5 + hard * 0.03 + (random % 50) * 0.008;
    const to = random < 50 ? aim - off : aim + off;
    if (to > MOST_TURN) return aim - off;
    return to < -MOST_TURN ? aim + off : to;
  }

  /** Whether two ways from a mirror are neither nearly the same nor so wide apart that the light would only graze it. */
  static wellApart(ax: i32, az: i32, bx: i32, bz: i32): boolean {
    const dot: i32 = ax * bx + az * bz;
    const both: i32 = (ax * ax + az * az) * (bx * bx + bz * bz);
    return dot > 0 ? dot * dot * 5 < both * 4 : dot * dot * 20 < both * 7;
  }

  /** Whether the line from one place to another goes through a box. */
  static crosses(fromX: i32, fromZ: i32, toX: i32, toZ: i32, left: i32, top: i32, right: i32, bottom: i32): boolean {
    if (Math.max(fromX, toX) <= left || Math.min(fromX, toX) >= right || Math.max(fromZ, toZ) <= top || Math.min(fromZ, toZ) >= bottom) return false;
    const x: i32 = toX - fromX;
    const z: i32 = toZ - fromZ;
    const a: i32 = x * (top - fromZ) - z * (left - fromX);
    const b: i32 = x * (top - fromZ) - z * (right - fromX);
    const c: i32 = x * (bottom - fromZ) - z * (left - fromX);
    const d: i32 = x * (bottom - fromZ) - z * (right - fromX);
    return !(a > 0 && b > 0 && c > 0 && d > 0) && !(a < 0 && b < 0 && c < 0 && d < 0);
  }
  static touches(left: i32, top: i32, right: i32, bottom: i32, x: i32, z: i32, roomX: i32, roomZ: i32): boolean {
    return left < x + roomX && right > x - roomX && top < z + roomZ && bottom > z - roomZ;
  }
}

/** The light on its way from the lamp to where it ends. The match asks it in every tick, and the page draws it. */
export class Beam {
  /** The places it goes by, from the lamp to its end: x and z. */
  points: f32[] = [];
  end: i32 = End.Edge;
  /** Whether the second mirror catches it. */
  caught = false;
  /** How near it comes to the crystal's middle after that. */
  near = 99;
  /** How far the second mirror has to turn the light so that it meets the crystal's middle. Without light on the mirror,
   * this is for light that would come from the middle of the first one to the middle of the second. */
  off = 0;

  /** `first` and `second` are where the mirrors send the light, and `ticks` say where the crystal is. */
  shine(map: Board, first: number, second: number, ticks: number): void {
    const lamp = map.lamp();
    const one = map.first();
    const two = map.second();
    const three = map.third();
    const crystal = map.crystal(ticks);
    const target = new Vec2(map.targetX() / STEPS, crystal.y);
    const faceOne = Board.facing(one, lamp, Board.wayFirst(first));
    const faceTwo = Board.facing(two, one, Board.waySecond(second, map.side));
    const faceThree = new Vec2(map.side, 0);
    this.points.length = 0;
    this.add(lamp);
    this.add(one);
    this.end = End.Edge;
    this.caught = false;
    this.near = FAR;
    this.off = Beam.between(Board.waySecond(second, map.side), target.sub(two)) * map.side;
    let at = one;
    let way = Board.wayFirst(first);
    let left: i32 = 1; // the mirror it comes from
    for (let leg: i32 = 0; leg < 5; leg++) {
      let far = Beam.toEdge(at, way);
      let hit: i32 = 0;
      this.end = End.Edge;
      for (let i: i32 = 0; i < map.walls.length; i += 4) {
        const to = Beam.toBox(at, way, map.walls[i]! / STEPS, map.walls[i + 1]! / STEPS, map.walls[i + 2]! / STEPS, map.walls[i + 3]! / STEPS);
        if (to >= far) continue;
        far = to;
        this.end = End.Wall;
      }
      const toCrystal = Beam.toRound(at, way, crystal, map.crystalSize);
      if (toCrystal < far) {
        far = toCrystal;
        this.end = End.Crystal;
      }
      for (let mirror: i32 = 1; mirror <= (map.fixed ? 3 : 2); mirror++) {
        if (mirror === left) continue;
        const middle = mirror === 1 ? one : mirror === 2 ? two : three;
        const face = mirror === 1 ? faceOne : mirror === 2 ? faceTwo : faceThree;
        const to = Beam.toGlass(at, way, middle, face, mirror === 1 ? FIRST_HALF : mirror === 2 ? map.secondHalf : map.thirdHalf());
        if (to >= far) continue;
        far = to;
        hit = mirror;
        this.end = End.Back;
      }
      if (this.caught) this.near = Math.min(this.near, Beam.passes(at, way, far, crystal));
      at = at.add(way.scale(far));
      this.add(at);
      if (hit === 0) return;
      const face = hit === 1 ? faceOne : hit === 2 ? faceTwo : faceThree;
      const into = way.dot(face);
      if (into >= 0 || hit === 1) return; // the back of it, or light that came round to the first one again
      way = way.sub(face.scale(2 * into));
      left = hit;
      if (hit === 2 && !this.caught) {
        this.caught = true;
        this.off = Beam.between(way, target.sub(at)) * map.side;
      }
    }
  }

  add(at: Vec2): void {
    this.points.push(at.x);
    this.points.push(at.y);
  }

  /** Radians from one way to another. Positive is the way a second mirror on the right turns the light when pushed forward. */
  static between(from: Vec2, to: Vec2): number {
    return Math.atan2(from.x * to.y - from.y * to.x, from.dot(to));
  }

  /** How far light goes before it meets each kind of thing, and FAR if it passes it. */
  static toEdge(at: Vec2, way: Vec2): number {
    const x = EDGE_X / STEPS;
    const z = EDGE_Z / STEPS;
    let far = FAR;
    if (way.x > 0.0001) far = Math.min(far, (x - at.x) / way.x);
    if (way.x < -0.0001) far = Math.min(far, (-x - at.x) / way.x);
    if (way.y > 0.0001) far = Math.min(far, (z - at.y) / way.y);
    if (way.y < -0.0001) far = Math.min(far, (-z - at.y) / way.y);
    return Math.max(0, far);
  }
  static toBox(at: Vec2, way: Vec2, left: number, top: number, right: number, bottom: number): number {
    const x = Math.abs(way.x) < 0.0001 ? 0.0001 : way.x;
    const z = Math.abs(way.y) < 0.0001 ? 0.0001 : way.y;
    const a = (left - at.x) / x, b = (right - at.x) / x;
    const c = (top - at.y) / z, d = (bottom - at.y) / z;
    const from = Math.max(Math.min(a, b), Math.min(c, d));
    const to = Math.min(Math.max(a, b), Math.max(c, d));
    return from > 0 && from < to ? from : FAR;
  }
  static toRound(at: Vec2, way: Vec2, middle: Vec2, size: number): number {
    const to = middle.sub(at);
    const along = to.dot(way);
    const beside = to.lengthSq() - along * along;
    if (along <= 0 || beside >= size * size) return FAR;
    return Math.max(0, along - Math.sqrt(size * size - beside));
  }
  static toGlass(at: Vec2, way: Vec2, middle: Vec2, face: Vec2, half: number): number {
    const into = way.dot(face);
    if (Math.abs(into) < 0.001) return FAR;
    const far = middle.sub(at).dot(face) / into;
    if (far < 0.001 || at.add(way.scale(far)).distance(middle) > half) return FAR;
    return far;
  }
  /** How near light that goes this far comes to a place. */
  static passes(at: Vec2, way: Vec2, far: number, place: Vec2): number {
    const along = Math.max(0, Math.min(far, place.sub(at).dot(way)));
    return at.add(way.scale(along)).distance(place);
  }
}
