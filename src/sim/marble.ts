import { after, Events, Match, on, simulate, Vec2, Vec3, type f32, type i32 } from "@purrnet/cheetah";
import { Party } from "./party.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const MARBLE = 0;

/** The controls: who tilts left and right, who tilts forward and back, and who opens each gate. */
export const SIDEWAYS = 0;
export const FORWARD = 1;
export const FIRST_GATE = 2;

/** The board goes from -HALF to HALF in x and z. */
export const HALF = 6;
export const RADIUS = 0.4;
export const HOLE_RADIUS = 0.6;
export const GOAL_RADIUS = 0.75;
/** Units per second squared at full tilt, and how much of its speed the ball loses in a second. */
const PULL = 3.2;
const DRAG = 0.65;
const BOUNCE = 0.3;
/** How quickly the heavy board follows the players, per second. */
const FOLLOW = 11;
/** How long a fall takes before the ball is back. */
export const FALL_TICKS = 50;

export const GOAL_X = -4.9;
export const GOAL_Z = -4.6;

/** Shared Marble: the ball. Its y is below 0 while it falls. */
export class Marble extends Round {
  /** Boxes on the board: left, top, right, bottom. The edge of the board is no box. */
  static walls: f32[] = [
    -6, 2.8, 3, 3.2,
    -3, -0.2, 6, 0.2,
    -6, -3.2, 3, -2.8,
  ];
  /** The gates are boxes too, and shut until their holder opens them. */
  static gates: f32[] = [
    3, 2.8, 6, 3.2,
    3, -3.2, 6, -2.8,
  ];
  /** The middles of the holes. */
  static holes: f32[] = [
    -2, 5.3,
    1.2, 3.8,
    1.8, 0.8,
    -1.6, 2.2,
    -1.2, -2.2,
    2, -0.8,
    1, -5.3,
    -2, -3.8,
  ];
  /** Where the ball starts, and where it comes back once it was there. */
  static checkpoints: f32[] = [
    -5, 4.5,
    -4.6, 0,
    4.6, -1.5,
  ];

  velocity = Vec2.zero;
  /** How far the board leans to the right and forward, from -1 to 1. */
  lean = Vec2.zero;
  falling: i32 = 0;

  @on(Events.Started) static offer() {
    Party.games.push(MARBLE);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== MARBLE) return;
    Marble.spawn({ game: MARBLE, extra: 2, position: new Vec3(Marble.checkpoints[0]!, 0, Marble.checkpoints[1]!) });
  }

  point(): Vec3 { return this.position; }

  @simulate @after(Party) roll() {
    if (this.done) return;
    const dt = Match.deltaTime;
    const wish = new Vec2(this.sideways(SIDEWAYS), this.forward(FORWARD));
    this.lean = this.lean.lerp(wish, FOLLOW * dt);
    if (this.falling > 0) {
      this.falling--;
      if (this.falling > 0) {
        this.position = this.position.sub(new Vec3(0, 3 * dt, 0));
        return;
      }
      this.position = new Vec3(Marble.checkpoints[this.progress * 2]!, 0, Marble.checkpoints[this.progress * 2 + 1]!);
      this.velocity = Vec2.zero;
      this.snap();
      return;
    }
    this.velocity = Marble.pulled(this.velocity, this.lean, dt);
    const from = new Vec2(this.position.x, this.position.z);
    let at = from.add(this.velocity.scale(dt));
    for (let i: i32 = 0; i * 4 < Marble.walls.length; i++) {
      const out = Marble.pushedOut(at, Marble.walls[i * 4]!, Marble.walls[i * 4 + 1]!, Marble.walls[i * 4 + 2]!, Marble.walls[i * 4 + 3]!);
      this.velocity = Marble.bounced(this.velocity, out);
      at = at.add(out);
    }
    for (let i: i32 = 0; i * 4 < Marble.gates.length; i++) {
      if (this.open(i)) continue;
      const out = Marble.pushedOut(at, Marble.gates[i * 4]!, Marble.gates[i * 4 + 1]!, Marble.gates[i * 4 + 2]!, Marble.gates[i * 4 + 3]!);
      this.velocity = Marble.bounced(this.velocity, out);
      at = at.add(out);
    }
    const inside = HALF - RADIUS;
    const kept = new Vec2(Math.max(-inside, Math.min(inside, at.x)), Math.max(-inside, Math.min(inside, at.y)));
    this.velocity = Marble.bounced(this.velocity, kept.sub(at));
    this.position = new Vec3(kept.x, 0, kept.y);

    if (Marble.overHole(kept)) {
      this.falling = FALL_TICKS;
      this.setbacks++;
      Match.send(Happened, { what: News.Setback, game: MARBLE, value: this.setbacks });
    }
    for (let i: i32 = this.progress + 1; i * 2 < Marble.checkpoints.length; i++) {
      if (kept.distance(new Vec2(Marble.checkpoints[i * 2]!, Marble.checkpoints[i * 2 + 1]!)) > 1.3) continue;
      this.progress = i;
      Match.send(Happened, { what: News.Progress, game: MARBLE, value: i });
    }
    if (kept.distance(new Vec2(GOAL_X, GOAL_Z)) < GOAL_RADIUS) this.done = true;
  }

  /** A gate that nobody holds is open. */
  open(gate: i32): boolean {
    return !this.isHeld(FIRST_GATE + gate) || this.pressed(FIRST_GATE + gate) > 0;
  }

  /** The speed after `dt` seconds on a board that leans this far. Forward is away from the viewer, toward -z. */
  static pulled(velocity: Vec2, lean: Vec2, dt: number): Vec2 {
    return velocity.add(new Vec2(lean.x, -lean.y).scale(PULL * dt)).scale(1 - DRAG * dt);
  }

  /** How far a ball at `at` has to move to be out of a box. */
  static pushedOut(at: Vec2, left: number, top: number, right: number, bottom: number): Vec2 {
    const near = new Vec2(Math.max(left, Math.min(right, at.x)), Math.max(top, Math.min(bottom, at.y)));
    const off = at.sub(near), far = off.length();
    if (far >= RADIUS) return Vec2.zero;
    if (far > 0) return off.scale((RADIUS - far) / far);
    // A gate closed on it: out by the shorter way.
    const up = at.y - top, down = bottom - at.y;
    return up < down ? new Vec2(0, -up - RADIUS) : new Vec2(0, down + RADIUS);
  }

  /** The speed after being pushed out of something. */
  static bounced(velocity: Vec2, out: Vec2): Vec2 {
    if (out.lengthSq() === 0) return velocity;
    const away = out.normalized(), into = velocity.dot(away);
    return into < 0 ? velocity.sub(away.scale(into * (1 + BOUNCE))) : velocity;
  }

  static overHole(at: Vec2): boolean {
    for (let i: i32 = 0; i * 2 < Marble.holes.length; i++) {
      if (at.distance(new Vec2(Marble.holes[i * 2]!, Marble.holes[i * 2 + 1]!)) < HOLE_RADIUS * 0.85) return true;
    }
    return false;
  }
}
