import { after, Events, Match, on, Quat, simulate, Vec2, Vec3, type f32, type i32 } from "@purrnet/cheetah";
import { Party } from "./party.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const ENGINES = 1;

/** The controls. */
export const LEFT = 0;
export const RIGHT = 1;

/** The world goes from FIRST_X to LAST_X, and up to TOP. Its ground is at y = 0. */
export const FIRST_X = -1;
export const LAST_X = 33;
export const TOP = 11;
/** The ship's half width, how far its feet are below its middle, and its nose above it. */
export const HALF_WIDTH = 0.85;
export const FEET = 0.6;
export const NOSE = 0.95;

/** Units per second squared. One engine alone can't hold the ship up, and two lift it well. */
const GRAVITY = 2.6;
const THRUST = 2.35;
const DRAG = 0.35;
/** Radians per second squared: what one engine turns, and what turns the ship upright again. */
const TURN = 1.9;
const UPRIGHT = 1.6;
const CALM = 1.7;
/** Speed into something, from which it is a bang. */
export const CRASH_SPEED = 2.4;
/** Leaning further than this is a flip. */
const FLIP = 1.9;
export const BANG_TICKS = 70;
/** How long the ship has to stand on the last pad. */
const REST_TICKS = 40;

/** One Engine Each: the ship. */
export class Ship extends Round {
  /** Blocks: left, bottom, right, top. */
  static blocks: f32[] = [
    -6, -4, 40, 0,
    8, 0, 11, 3.6,
    14, 0, 18, 1.6,
    21, 0, 24, 1.4,
    21, 5.8, 24, 16,
  ];
  /** The middles of the pads' tops: the start, one on the way, which is safe once the ship came by, and the last one. */
  static pads: f32[] = [
    2, 0,
    16, 1.6,
    29, 0,
  ];
  /** Half of a pad's width. */
  static reach: f32 = 1.9;

  velocity = Vec2.zero;
  /** Radians. Positive leans left. */
  angle = 0;
  spin = 0;
  /** How hard each engine fires, from 0 to 1. */
  left = 0;
  right = 0;
  /** Ticks until the ship is back after a bang. */
  bang: i32 = 0;
  resting: i32 = 0;

  @on(Events.Started) static offer() {
    Party.games.push(ENGINES);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== ENGINES) return;
    Ship.spawn({ game: ENGINES, shares: true, position: new Vec3(Ship.pads[0]!, Ship.pads[1]! + FEET, 0) });
  }

  point(): Vec3 { return this.position; }

  @simulate @after(Party) fly() {
    if (this.done) {
      this.left = 0;
      this.right = 0;
      return;
    }
    const dt = Match.deltaTime;
    this.left = this.pressed(LEFT);
    this.right = this.pressed(RIGHT);
    if (this.bang > 0) {
      this.bang--;
      if (this.bang > 0) return;
      this.position = new Vec3(Ship.pads[this.progress * 2]!, Ship.pads[this.progress * 2 + 1]! + FEET, 0);
      this.velocity = Vec2.zero;
      this.angle = 0;
      this.spin = 0;
      this.rotation = Quat.identity;
      this.snap();
      return;
    }
    this.velocity = Ship.pushed(this.velocity, this.angle, this.left + this.right, dt);
    this.spin += Ship.turned(this.angle, this.spin, this.right - this.left) * dt;
    this.angle += this.spin * dt;
    let at = new Vec2(this.position.x, this.position.y).add(this.velocity.scale(dt));
    let standing = false;
    let hard = Math.abs(this.angle) > FLIP;
    for (let part: i32 = 0; part < 6; part++) {
      const arm = Ship.part(part, this.angle);
      for (let i: i32 = 0; i * 4 < Ship.blocks.length; i++) {
        const out = Ship.pushedOut(at.add(arm), Ship.blocks[i * 4]!, Ship.blocks[i * 4 + 1]!, Ship.blocks[i * 4 + 2]!, Ship.blocks[i * 4 + 3]!);
        if (out.lengthSq() === 0) continue;
        const away = out.normalized();
        const into = -this.velocity.add(new Vec2(-arm.y, arm.x).scale(this.spin)).dot(away);
        if (into > CRASH_SPEED) hard = true;
        at = at.add(out);
        const slide = this.velocity.dot(away);
        if (slide < 0) this.velocity = this.velocity.sub(away.scale(slide * 1.2));
        if (away.y > 0.5) standing = true;
      }
    }
    if (hard) {
      this.bang = BANG_TICKS;
      this.setbacks++;
      this.resting = 0;
      Match.send(Happened, { what: News.Setback, game: ENGINES, value: this.setbacks });
      return;
    }
    if (standing) {
      this.velocity = new Vec2(this.velocity.x * 0.9, this.velocity.y);
      this.spin = this.spin * 0.8 - this.angle * 0.35;
    }
    if (at.y > TOP) this.velocity = new Vec2(this.velocity.x, Math.min(0, this.velocity.y));
    if (at.x < FIRST_X) this.velocity = new Vec2(Math.max(0, this.velocity.x), this.velocity.y);
    if (at.x > LAST_X) this.velocity = new Vec2(Math.min(0, this.velocity.x), this.velocity.y);
    at = new Vec2(Math.max(FIRST_X, Math.min(LAST_X, at.x)), Math.min(TOP, at.y));
    this.position = new Vec3(at.x, at.y, 0);
    this.rotation = Quat.axisAngle(new Vec3(0, 0, 1), this.angle);

    for (let i: i32 = this.progress + 1; i * 2 + 2 < Ship.pads.length; i++) {
      if (at.x < Ship.pads[i * 2]! - Ship.reach) continue;
      this.progress = i;
      Match.send(Happened, { what: News.Progress, game: ENGINES, value: i });
    }
    const last: i32 = Ship.pads.length - 2;
    const onPad = Math.abs(at.x - Ship.pads[last]!) < Ship.reach && at.y - Ship.pads[last + 1]! - FEET < 0.2;
    this.resting = standing && onPad && this.velocity.length() < 0.5 && Math.abs(this.angle) < 0.2 ? this.resting + 1 : 0;
    if (this.resting >= REST_TICKS) this.done = true;
  }

  /** The speed after `dt` seconds with this much power, where 1 is one engine. */
  static pushed(velocity: Vec2, angle: number, power: number, dt: number): Vec2 {
    const push = new Vec2(-Math.sin(angle), Math.cos(angle)).scale(power * THRUST);
    return velocity.add(push.add(new Vec2(0, -GRAVITY)).scale(dt)).scale(1 - DRAG * dt);
  }

  /** How the spin changes. `turn` is 1 for the right engine alone, which lifts the right side. */
  static turned(angle: number, spin: number, turn: number): number {
    return turn * TURN - Math.sin(angle) * UPRIGHT - spin * CALM;
  }

  /** The points of the ship that touch things, seen from its middle: feet, sides, nose and belly. */
  static part(part: i32, angle: number): Vec2 {
    let x = 0;
    let y = NOSE;
    if (part < 4) x = part % 2 === 0 ? -HALF_WIDTH : HALF_WIDTH;
    if (part < 2) y = -FEET;
    else if (part < 4) y = 0.15;
    else if (part === 4) y = -FEET;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    return new Vec2(x * cos - y * sin, x * sin + y * cos);
  }

  /** The shortest way out of a block, and nothing for a point outside it. */
  static pushedOut(at: Vec2, left: number, bottom: number, right: number, top: number): Vec2 {
    if (at.x <= left || at.x >= right || at.y <= bottom || at.y >= top) return Vec2.zero;
    const toLeft = at.x - left, toRight = right - at.x, down = at.y - bottom, up = top - at.y;
    const least = Math.min(Math.min(toLeft, toRight), Math.min(down, up));
    if (least === up) return new Vec2(0, up);
    if (least === toLeft) return new Vec2(-toLeft, 0);
    if (least === toRight) return new Vec2(toRight, 0);
    return new Vec2(0, -down);
  }
}
