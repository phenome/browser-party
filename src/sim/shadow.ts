import { after, Events, Match, on, Quat, simulate, Vec3, type i32 } from "@purrnet/cheetah";
import { HARDEST } from "./dice.ts";
import { Party } from "./party.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const SHADOW = 2;

/** The controls: left and right, up and down, and rolling in the plane of the wall. */
export const YAW = 0;
export const PITCH = 1;
export const ROLL = 2;

/** Pictures in a round, and how many there are. src/games/pictures.ts has as many. */
export const PICTURES = 3;
export const ALL_PICTURES = 20;
/** Radians per second at full tilt, and how quickly the sculpture follows, per second. */
const SPEED = 1;
const FOLLOW = 8;
/** Up and down stop here, short of looking at it from the top. */
export const MOST_PITCH = 1.3;
/** Radians from the picture that are close enough in the first level and in the hardest, and for how long. */
export const CLOSE = 0.2;
export const CLOSEST = 0.14;
export const HOLD_TICKS = 55;
/** From this level on, the second team rolls it as well. */
export const ROLL_LEVEL = 5;
/** Near the picture it turns slower, so that it is easy to stop at. */
const NEAR = 0.5;
export const CHEER_TICKS = 110;
/** At least this far off at the start, in radians, and up to this much more. */
export const START_YAW = 0.9;
export const START_PITCH = 0.55;
export const START_ROLL = 0.7;
const START_MORE = 0.6;
/** How much further off it starts in the hardest level. Up and down there is little room left. */
const FURTHER = 0.4;
const FURTHER_PITCH = 0.14;

/**
 * Shadow Match: the sculpture. With all angles at 0 its shadow is the picture. Half a turn shows the same picture from
 * behind, which counts as well. Nothing else does: tests/unit/shadow.test.ts tries.
 */
export class Sculpture extends Round {
  /** Radians. */
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** How fast each one turns, from -1 to 1. */
  yawSpeed = 0;
  pitchSpeed = 0;
  rollSpeed = 0;
  /** The pictures of the round. `progress` counts those that are done. */
  pictures: i32[] = [];
  /** Ticks it has been close enough. */
  held: i32 = 0;
  /** Ticks left of the celebration, with the picture in place. */
  cheer: i32 = 0;

  /** The pictures that the room hasn't seen yet. */
  static unseen: i32[] = [];

  @on(Events.Started) static offer() {
    Party.games.push(SHADOW);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== SHADOW) return;
    const pictures: i32[] = [];
    while (pictures.length < PICTURES) {
      if (Sculpture.unseen.length === 0) {
        for (let i: i32 = 0; i < ALL_PICTURES; i++) if (!pictures.includes(i)) Sculpture.unseen.push(i);
      }
      const at: i32 = Math.floor(Math.random() * Sculpture.unseen.length);
      pictures.push(Sculpture.unseen[at]!);
      Sculpture.unseen.splice(at, 1);
    }
    Sculpture.spawn({
      game: SHADOW, level: e.level, seed: e.seed, pictures, even: e.level < ROLL_LEVEL ? 1 << PITCH : (1 << PITCH) + (1 << ROLL),
      yaw: Sculpture.start(START_YAW, FURTHER, Math.random(), e.level), pitch: Sculpture.start(START_PITCH, FURTHER_PITCH, Math.random(), e.level),
    });
  }

  point(): Vec3 { return this.rotation.rotate(new Vec3(1, 1, 1)); }

  @simulate @after(Party) turn() {
    if (this.done) return;
    const dt = Match.deltaTime;
    if (this.cheer > 0) {
      this.settle(dt);
      this.cheer--;
      if (this.cheer > 0) return;
      if (this.progress === PICTURES) {
        this.done = true;
        return;
      }
      this.yaw = Sculpture.start(START_YAW, FURTHER, Math.random(), this.level);
      this.pitch = Sculpture.start(START_PITCH, FURTHER_PITCH, Math.random(), this.level);
      this.roll = this.isHeld(ROLL) ? Sculpture.start(START_ROLL, FURTHER, Math.random(), this.level) : 0;
      this.rotation = Sculpture.pose(this.yaw, this.pitch, this.roll);
      this.snap();
      return;
    }
    // Nobody has a job in the first tick, so only now is it known whether someone rolls it.
    if (this.ticks === 2 && this.isHeld(ROLL)) this.roll = Sculpture.start(START_ROLL, FURTHER, Math.random(), this.level);

    const off = Sculpture.off(this.yaw, this.pitch, this.roll);
    const speed = SPEED * Sculpture.care(off) * dt;
    const follow = FOLLOW * dt;
    this.yawSpeed += (this.sideways(YAW) - this.yawSpeed) * follow;
    this.pitchSpeed += (this.forward(PITCH) - this.pitchSpeed) * follow;
    this.rollSpeed += (this.sideways(ROLL) - this.rollSpeed) * follow;
    this.yaw = Sculpture.within(this.yaw + this.yawSpeed * speed);
    this.pitch = Math.max(-MOST_PITCH, Math.min(MOST_PITCH, this.pitch - this.pitchSpeed * speed));
    if (this.isHeld(ROLL)) this.roll = Sculpture.within(this.roll - this.rollSpeed * speed);
    else this.roll -= this.roll * 2 * dt; // nobody rolls it, so it finds its own way back
    this.rotation = Sculpture.pose(this.yaw, this.pitch, this.roll);

    this.held = off < Sculpture.close(this.level) ? this.held + 1 : 0;
    if (this.held < HOLD_TICKS) return;
    this.held = 0;
    this.cheer = CHEER_TICKS;
    this.progress++;
    this.yawSpeed = 0;
    this.pitchSpeed = 0;
    this.rollSpeed = 0;
    Match.send(Happened, { what: News.Progress, game: SHADOW, value: this.progress });
  }

  /** Eases it into the exact place. */
  settle(dt: number): void {
    const part = 9 * dt;
    this.yaw -= Sculpture.half(this.yaw) * part;
    this.pitch -= this.pitch * part;
    this.roll -= this.roll * part;
    this.rotation = Sculpture.pose(this.yaw, this.pitch, this.roll);
  }

  /** From 0 in the first level to 1 in the hardest. */
  static hard(level: i32): number {
    return (Math.min(level, HARDEST) - 1) / (HARDEST - 1);
  }
  /** Radians from the picture that are close enough. */
  static close(level: i32): number {
    return CLOSE + (CLOSEST - CLOSE) * Sculpture.hard(level);
  }

  /** A start angle to either side, from a random number up to 1. Harder levels start farther away. */
  static start(least: number, further: number, random: number, level: i32): number {
    const from = least + further * Sculpture.hard(level);
    return random < 0.5 ? -from - random * 2 * START_MORE : from + (random - 0.5) * 2 * START_MORE;
  }

  /** The sculpture turns on its own axis, then leans to the viewer, then rolls along the light. */
  static pose(yaw: number, pitch: number, roll: number): Quat {
    return Quat.axisAngle(new Vec3(0, 0, 1), roll)
      .mul(Quat.axisAngle(new Vec3(1, 0, 0), pitch))
      .mul(Quat.axisAngle(new Vec3(0, 1, 0), yaw));
  }

  /** The angle within half a turn of 0. */
  static within(angle: number): number {
    if (angle > Math.PI) return angle - Math.PI * 2;
    if (angle < -Math.PI) return angle + Math.PI * 2;
    return angle;
  }

  /** How far a yaw is from the picture's front or back, whichever is nearer. */
  static half(yaw: number): number {
    if (yaw > Math.PI / 2) return yaw - Math.PI;
    if (yaw < -Math.PI / 2) return yaw + Math.PI;
    return yaw;
  }

  /** Radians from the nearest place where the shadow is the picture. */
  static off(yaw: number, pitch: number, roll: number): number {
    const pose = Sculpture.pose(Sculpture.half(yaw), pitch, roll);
    return 2 * Math.acos(Math.min(1, Math.abs(pose.w)));
  }

  /** The part of its speed it has this close to the picture. */
  static care(off: number): number {
    return off > NEAR ? 1 : 0.3 + 0.7 * off / NEAR;
  }
}
