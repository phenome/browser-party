import { after, Events, Match, on, simulate, Vec2, Vec3, type i32 } from "@purrnet/cheetah";
import { Party } from "./party.ts";
import { HALF, HOLE_RADIUS, Maze, RADIUS } from "./maze.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const MARBLE = 0;

/** The controls: one team tilts left and right, the other forward and back. */
export const SIDEWAYS = 0;
export const FORWARD = 1;

export const GOAL_RADIUS = 0.75;
/** Units per second squared at full tilt on a board with wide passages, and how much of its speed the ball loses in a second. */
const PULL = 3.2;
const DRAG = 0.65;
const BOUNCE = 0.3;
/** How quickly the heavy board follows the players, per second. */
const FOLLOW = 11;
/** How long a fall takes before the ball is back. */
export const FALL_TICKS = 50;

/** Shared Marble: the ball. Its y is below 0 while it falls. */
export class Marble extends Round {
  maze = new Maze();
  velocity = Vec2.zero;
  /** How far the board leans to the right and forward, from -1 to 1. */
  lean = Vec2.zero;
  falling: i32 = 0;

  @on(Events.Started) static offer() {
    Party.games.push(MARBLE);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== MARBLE) return;
    const maze = new Maze();
    maze.build(e.seed, e.level);
    Marble.spawn({ game: MARBLE, level: e.level, seed: e.seed, maze, position: Marble.on(maze.checkpoint(0)) });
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
      this.position = Marble.on(this.maze.checkpoint(this.progress));
      this.velocity = Vec2.zero;
      this.snap();
      return;
    }
    this.velocity = Marble.pulled(this.velocity, this.lean.scale(0.5 + this.maze.size() / 8), dt);
    const from = new Vec2(this.position.x, this.position.z);
    let at = from.add(this.velocity.scale(dt));
    for (let i: i32 = 0; i * 4 < this.maze.walls.length; i++) {
      const out = Marble.pushedOut(at, this.maze.walls[i * 4]!, this.maze.walls[i * 4 + 1]!, this.maze.walls[i * 4 + 2]!, this.maze.walls[i * 4 + 3]!);
      this.velocity = Marble.bounced(this.velocity, out);
      at = at.add(out);
    }
    const inside = HALF - RADIUS;
    const kept = new Vec2(Math.max(-inside, Math.min(inside, at.x)), Math.max(-inside, Math.min(inside, at.y)));
    this.velocity = Marble.bounced(this.velocity, kept.sub(at));
    this.position = new Vec3(kept.x, 0, kept.y);

    if (this.overHole(kept)) {
      this.falling = FALL_TICKS;
      this.setbacks++;
      Match.send(Happened, { what: News.Setback, game: MARBLE, value: this.setbacks });
    }
    for (let i: i32 = this.progress + 1; i * 2 < this.maze.checkpoints.length; i++) {
      if (kept.distance(this.maze.checkpoint(i)) > 1.3) continue;
      this.progress = i;
      Match.send(Happened, { what: News.Progress, game: MARBLE, value: i });
    }
    if (kept.distance(new Vec2(this.maze.goalX, this.maze.goalZ)) < GOAL_RADIUS) this.done = true;
  }

  /** A place on the board, which has x and z. */
  static on(at: Vec2): Vec3 { return new Vec3(at.x, 0, at.y); }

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
    return new Vec2(0, top - RADIUS - at.y);
  }

  /** The speed after being pushed out of something. */
  static bounced(velocity: Vec2, out: Vec2): Vec2 {
    if (out.lengthSq() === 0) return velocity;
    const away = out.normalized(), into = velocity.dot(away);
    return into < 0 ? velocity.sub(away.scale(into * (1 + BOUNCE))) : velocity;
  }

  overHole(at: Vec2): boolean {
    for (let i: i32 = 0; i * 2 < this.maze.holes.length; i++) {
      if (at.distance(new Vec2(this.maze.holes[i * 2]!, this.maze.holes[i * 2 + 1]!)) < HOLE_RADIUS * 0.85) return true;
    }
    return false;
  }
}
