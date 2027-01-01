import { after, Events, Match, on, simulate, Vec3, type f32, type i32 } from "@purrnet/cheetah";
import { Party } from "./party.ts";
import { MAT, NOWHERE, STRIDE, Trail } from "./path.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const FEET = 3;

/** The controls, which are also the numbers of the legs. */
export const LEFT = 0;
export const RIGHT = 1;

/** What a foot does. */
export const DOWN = 0;
export const LIFTED = 1;
export const COMING_DOWN = 2;

/** How high a foot gets. */
const HIGH = 0.95;
/** Units per second: a foot forward, up, and down again. */
const SWING = 3.1;
const LIFT = 3.6;
const DROP = 5;
/** How quickly a foot gets to that speed, and how it slows down where it stops, per second. */
const GATHER = 9;
const EASE = 7;
/** A foot goes up when its team presses this much more than since it came down, and down when they press less than this part of their most. */
const MORE = 0.15;
const LESS = 0.6;
/** It takes more of a team than this to lift a foot, which half of them are and one of three isn't. While the other foot is up, it takes more than MOST to press anew. */
const HALF = 0.45;
const MOST = 0.6;
/** How far past the other foot it gets at least when only some of a team let go. */
const STEP = 0.6;
/** A team lets go together when the last one does within this many ticks of the others. */
const TOGETHER = 3;
/** How quickly the robot takes a team that held on through a fall for one that presses again, per second. */
const FORGET = 0.25;
/** How much of its speed a foot loses on ice in a second. */
export const GRIP = 5;
/** A foot that slides to an edge slower than this stops there. */
const TEETER = 1.4;
/** Seconds that both feet can be in the air. Feet that follow each other quickly, or orders that come late, are no fall. */
export const GRACE = 0.65;
/** Ticks on the nose, or down a gap, until the robot is back on its feet. */
export const FALL_TICKS = 75;
/** The body's middle over the ground. */
export const HIPS = 1.9;
const FOLLOW = 7;
/** How far the two feet are from a flag when the robot stands there. */
const APART = 0.2;

/** Two Left Feet: the robot. Its position is the middle of its body, which follows the feet. */
export class Robot extends Round {
  path = new Trail();

  /** Each of these has the left foot's first, and then the right one's: where it is, its speed, and what it does. */
  footX: f32[] = [];
  footY: f32[] = [];
  speed: f32[] = [];
  doing: i32[] = [];
  /** How hard its team presses, the most in this step, and the least since it came down. */
  push: f32[] = [];
  most: f32[] = [];
  least: f32[] = [];
  /** Ticks for which only some of it have been pressing, since most of them last did. */
  split: i32[] = [];

  /** From 0 to 1, how near it is to falling over because both feet are in the air. */
  wobble = 0;
  /** Ticks until it is back after a fall, and whether it fell down a gap. */
  fallen: i32 = 0;
  dropped = false;

  @on(Events.Started) static offer() {
    Party.games.push(FEET);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== FEET) return;
    const path = new Trail();
    path.build(e.seed, e.level);
    Robot.spawn({
      game: FEET, level: e.level, seed: e.seed, path, position: new Vec3(0, HIPS, 0),
      footX: [-APART, APART], footY: [0, 0], speed: [0, 0], doing: [DOWN, DOWN], push: [0, 0], most: [0, 0], least: [0, 0], split: [0, 0],
    });
  }

  point(): Vec3 { return this.position; }

  @simulate @after(Party) walk() {
    if (this.done) return;
    const dt = Match.deltaTime;
    this.push[LEFT] = this.pressed(LEFT);
    this.push[RIGHT] = this.pressed(RIGHT);
    if (this.fallen > 0) {
      this.fallen--;
      if (this.fallen === 0) this.standUp();
      return;
    }
    this.move(LEFT, RIGHT, dt);
    if (this.fallen === 0) this.move(RIGHT, LEFT, dt);
    if (this.fallen > 0) return;

    if (this.doing[LEFT] !== DOWN && this.doing[RIGHT] !== DOWN) this.wobble += dt / GRACE;
    else this.wobble = Math.max(0, this.wobble - dt / GRACE * 2);
    if (this.wobble >= 1) {
      this.fall(false);
      return;
    }
    this.follow(dt);

    // One foot on the ground is enough: whoever walks briskly never has both there.
    if (this.doing[LEFT] !== DOWN && this.doing[RIGHT] !== DOWN) return;
    const behind = Math.min(this.footX[LEFT]!, this.footX[RIGHT]!);
    for (let i: i32 = this.progress + 1; i + 1 < this.path.flags.length; i++) {
      if (behind < this.path.flags[i]! - MAT) continue;
      this.progress = i;
      Match.send(Happened, { what: News.Progress, game: FEET, value: i });
    }
    if (behind > this.path.flags[this.path.flags.length - 1]! - MAT) this.done = true;
  }

  /** Moves one foot, while the other one is where it is. */
  move(leg: i32, other: i32, dt: number): void {
    const push = this.push[leg]!;
    let x = this.footX[leg]!;
    let y = this.footY[leg]!;
    let speed = this.speed[leg]!;
    if (this.doing[leg] === DOWN) {
      this.least[leg] = Math.min(this.least[leg]!, push);
      if (this.least[leg]! > LESS && this.doing[other] === DOWN) this.least[leg] = this.least[leg]! - FORGET * dt;
      const least = this.least[leg]!;
      if (push > (this.doing[other] === LIFTED ? least + MOST : Math.max(least + MORE, HALF))) {
        this.doing[leg] = LIFTED;
        this.split[leg] = 0;
        this.most[leg] = push;
        speed = 0;
      } else if (speed > 0) {
        const to = x + speed * dt;
        x = this.path.reach(x, y, to);
        speed = x < to ? 0 : Math.max(0, speed - (speed * GRIP + 0.2) * dt);
        if (this.path.blockAt(x) < 0) {
          if (speed > TEETER) {
            this.fall(true);
            return;
          }
          x = this.footX[leg]!;
          speed = 0;
        }
      }
    }
    if (this.doing[leg] === LIFTED) {
      this.most[leg] = Math.max(this.most[leg]!, push);
      if (push > MOST) this.split[leg] = 0;
      else if (push > 0) this.split[leg] = this.split[leg]! + 1;
      // Whether the team doesn't agree: some still press but too few, or did a moment ago, or never enough of them did.
      const split = push < MOST && (push > 0 || this.most[leg]! < MOST || this.split[leg]! > TOGETHER);
      const far = this.footX[other]! + STRIDE;
      const place = this.path.landing(x);
      // Only a team that lets go together comes down in a gap. For one that doesn't agree, the foot finds the next place by itself.
      const end = split && place === NOWHERE ? this.path.near(x, far) : this.path.stretch(this.footX[other]!, far);
      let down = push < this.most[leg]! * LESS;
      if (split) {
        // With some still pressing it makes a whole step first, or those who tap would keep it on the spot.
        if (push > 0 && x < Math.min(this.footX[other]! + STEP, end - 0.1)) down = false;
        // Half of a team gives way to the other leg, whose team agrees.
        if (this.most[leg]! < MOST && this.doing[other] === LIFTED && this.push[other]! > MOST) down = true;
        // And it ends its step, or it would hang there until the others press too.
        if (this.most[leg]! < MOST && x > end - 0.1) down = true;
        if (place === NOWHERE) down = false;
      }
      if (down) {
        this.doing[leg] = COMING_DOWN;
        this.least[leg] = push;
      } else {
        // A part of the team lifts it too, only slower and not as high.
        const power = 0.5 + push * 0.5;
        const ground = Math.max(this.path.topAt(this.footX[other]!), this.path.topAt(x));
        const high = ground + HIGH * power;
        y = y < high ? Math.min(high, y + LIFT * power * dt) : Math.max(high, y - LIFT * dt);
        const wish = Math.max(split ? -SWING * power : 0, Math.min(SWING * power, (end - x) * EASE));
        speed += (wish - speed) * Math.min(1, GATHER * dt);
        const to = x + speed * dt;
        x = this.path.reach(x, y, to);
        if (x < to) speed = 0;
        y = Math.max(y, this.path.under(x));
      }
    }
    if (this.doing[leg] === COMING_DOWN) {
      this.least[leg] = Math.min(this.least[leg]!, push);
      const place = this.path.landing(x);
      const under = this.path.under(x);
      y -= DROP * dt;
      if (place > NOWHERE) {
        if (place < x) speed = 0; // caught at an edge, it doesn't slide on
        x += Math.max(-SWING * dt, Math.min(SWING * dt, place - x));
        const ground = this.path.topAt(place);
        if (y <= ground) {
          x = place;
          y = ground;
          this.doing[leg] = DOWN;
          if (this.path.ice[this.path.blockAt(x)] !== 1) speed = 0;
        }
      } else if (y <= Math.max(under, -0.1)) {
        this.fall(under === NOWHERE || this.path.blockAt(x) < 0);
        return;
      }
    }
    this.footX[leg] = x;
    this.footY[leg] = y;
    this.speed[leg] = speed;
  }

  /** The body goes along between the feet, over the ground they stand on. */
  follow(dt: number): void {
    const x = (this.footX[LEFT]! + this.footX[RIGHT]!) / 2;
    const left = this.path.topAt(this.footX[LEFT]!);
    const right = this.path.topAt(this.footX[RIGHT]!);
    let ground = (left + right) / 2;
    if (left === NOWHERE || this.doing[LEFT] !== DOWN) ground = right;
    if (right === NOWHERE || this.doing[RIGHT] !== DOWN) ground = left;
    if (ground === NOWHERE) ground = this.position.y - HIPS;
    const apart = Math.abs(this.footX[LEFT]! - this.footX[RIGHT]!);
    const to = new Vec3(x, ground + HIPS - apart * apart * 0.1, 0);
    this.position = this.position.add(to.sub(this.position).scale(Math.min(1, FOLLOW * dt)));
  }

  fall(dropped: boolean): void {
    this.fallen = FALL_TICKS;
    this.dropped = dropped;
    this.setbacks++;
    Match.send(Happened, { what: News.Setback, game: FEET, value: this.setbacks });
  }

  /** Back on its feet at the last flag. A leg that is still held waits a moment, or it would fall again at once. */
  standUp(): void {
    const x = this.path.flags[this.progress]!;
    this.footX[LEFT] = x - APART;
    this.footX[RIGHT] = x + APART;
    for (let leg: i32 = 0; leg < 2; leg++) {
      this.footY[leg] = this.path.topAt(x);
      this.speed[leg] = 0;
      this.doing[leg] = DOWN;
      this.least[leg] = this.push[leg]!;
    }
    this.wobble = 0;
    this.position = new Vec3(x, this.path.topAt(x) + HIPS, 0);
    this.snap();
  }
}
