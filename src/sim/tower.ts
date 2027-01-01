import { after, Events, Match, on, simulate, Vec3, type f32, type i32 } from "@purrnet/cheetah";
import { Blocks } from "./blocks.ts";
import { Party } from "./party.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const TOWER = 4;

/** The controls. */
export const CRANE = 0;
export const LOWER = 1;

/** How far the crane goes to each side, and how far beyond the middle of the tower's top, if that is further. */
export const REACH = 2.8;
const BEYOND = 0.3;
/** Its speed, and how quickly the heavy thing follows the players, per second. */
const SPEED = 2.3;
const FOLLOW = 3;
/** The part of that speed that is left when the block is right above the tower, for aiming. */
const LOW = 0.45;
/** Units per second with everybody pressing, and with nobody. */
const DOWN = 1.9;
const UP = 0.75;
const WINCH = 7;
/** What pulls the block back under the crane, and what the strongest wind does against it. */
const GRAVITY = 15;
const WIND = 1.5;
const MOST_SWING = 0.55;
/** How high a block waits above the tower, and how close it gets beside it. */
const ABOVE = 1.7;
const BESIDE = 0.3;
/** How much of its sliding a block on the tower loses in a second, and the speed at which it can be set down. */
const RUB = 7;
const STILL = 0.7;
const SET_TICKS = 9;
/** A block whose middle is further out than this slides off the edge if they go on lowering it for so long. After the
 * first few of those ticks the players are warned. */
export const EDGE = 0.96;
export const SLIP_TICKS = 40;
export const SLIPPING = 8;
/** How long the crane takes for the next block, a tower to tip over, and how long the last block has to stand. */
export const FETCH_TICKS = 70;
export const TIP_TICKS = 85;
export const HOLD_TICKS = 60;

/** Wobbly Tower: the crane, the block on its rope and the tower. Its position is the middle of the block's lower side. */
export class Tower extends Round {
  blocks = new Blocks();
  /** Where the crane is, how high the rope starts, how long it is and how far it swings to the right, in radians. */
  crane = 0;
  speed = 0;
  lift = 0;
  rope = 0;
  winch = 0;
  angle = 0;
  spin = 0;
  /** Where the blocks of the tower stand, from the lowest up, and how many of them are made fast. */
  xs: f32[] = [];
  fast: i32 = 0;
  /** How far the loose part bends to the right, see `Blocks.bent`. */
  bend = 0;
  bending = 0;
  /** Ticks until the crane has the next block, and until the blocks from `tip` up fall. */
  fetch: i32 = 0;
  tipping: i32 = 0;
  tip: i32 = 0;
  /** Whether the block touches the tower, for how long it has rested, and for how long it has been sliding off. */
  touching = false;
  resting: i32 = 0;
  slip: i32 = 0;
  hold: i32 = 0;

  @on(Events.Started) static offer() {
    Party.games.push(TOWER);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== TOWER) return;
    const blocks = new Blocks();
    blocks.build(e.seed, e.level);
    const crane = blocks.sides[0]! * REACH;
    const lift = Tower.height(blocks, 0);
    Tower.spawn({ game: TOWER, level: e.level, seed: e.seed, blocks, crane, lift, rope: blocks.rope, position: new Vec3(crane, ABOVE, 0) });
  }

  point(): Vec3 { return this.position; }

  @simulate @after(Party) build() {
    if (this.done) return;
    const dt = Match.deltaTime;
    const before = this.speed;
    if (this.fetch > 0) {
      // It drives to the next block by itself.
      const to = this.blocks.sides[this.xs.length]! * REACH;
      this.speed += ((to - this.crane) * 5 - this.speed) * 9 * dt;
    } else {
      const gap = (this.lift - this.rope - Tower.height(this.blocks, this.xs.length) + ABOVE + this.blocks.rope) / ABOVE;
      const fastest = SPEED * (LOW + (1 - LOW) * Math.max(0, Math.min(1, gap)));
      this.speed += (this.sideways(CRANE) * fastest - this.speed) * FOLLOW * dt;
    }
    this.crane += this.speed * dt;
    // It always gets over the top, however far to a side a crooked tower has grown.
    const top = this.blocks.middle(this.xs) + Blocks.bent(this.bend, this.blocks.topOf(this.xs.length) - this.blocks.topOf(this.fast));
    const least = Math.min(-REACH, top - BEYOND), most = Math.max(REACH, top + BEYOND);
    if (this.crane < least || this.crane > most) {
      this.crane = Math.max(least, Math.min(most, this.crane));
      this.speed = 0;
    }
    this.lift += (Tower.height(this.blocks, this.xs.length) - this.lift) * 2.5 * dt;
    const wind = Blocks.blows(this.blocks.wind, this.seed, this.ticks);
    this.sway(wind, dt);

    const pressed = this.pressed(LOWER);
    const carrying = Tower.carries(this.fetch, this.tipping, this.xs.length, this.blocks);
    const pull = carrying ? pressed * DOWN - (1 - pressed) * UP : -3;
    this.winch += (pull - this.winch) * WINCH * dt;
    this.rope += this.winch * dt;
    if (this.rope < this.blocks.rope) {
      this.rope = this.blocks.rope;
      this.winch = Math.max(0, this.winch);
    }
    this.spin += ((WIND * wind - GRAVITY * Math.sin(this.angle) - (this.speed - before) / dt) / this.rope - this.spin * this.blocks.calm) * dt;
    this.angle = Math.max(-MOST_SWING, Math.min(MOST_SWING, this.angle + this.spin * dt));
    if (Math.abs(this.angle) === MOST_SWING) this.spin = 0;

    if (carrying) this.carry(pull > 0, dt);
    else this.wait();
  }

  /** The block on the hook: it touches the tower, slides on it, and is set down or slips off. */
  carry(lowering: boolean, dt: number): void {
    const block: i32 = this.xs.length;
    const top = this.blocks.topOf(block), high = top - this.blocks.topOf(this.fast), height = this.blocks.heights[block]!;
    const x = this.crane + this.rope * Math.sin(this.angle);
    const at = x - Blocks.bent(this.bend, high);
    const xs: f32[] = [...this.xs];
    xs.push(at);
    const above = this.blocks.start(block, xs) < this.blocks.end(block, xs);
    const longest = (this.lift - height - top - (above ? 0 : BESIDE)) / Math.cos(this.angle);
    const touched = this.touching;
    this.touching = false;
    if (this.rope >= longest) {
      // Beside the tower it stays a bit above it, and is pulled up there without a jerk.
      this.rope = above ? longest : Math.max(longest, this.rope - 3 * dt);
      this.touching = above;
    }
    this.position = new Vec3(x, this.lift - this.rope * Math.cos(this.angle) - height, 0);
    if (!this.touching) {
      this.resting = 0;
      this.slip = Math.max(0, this.slip - 1);
      return;
    }
    const sliding = this.speed + this.rope * this.spin - Blocks.bent(this.bending, high);
    if (!touched) this.bending += (sliding * 0.09 + this.winch * 0.06 * (at < xs[Math.max(0, block - 1)]! ? -1 : 1)) / Math.max(1, high * high);
    this.winch = Math.min(0, this.winch);
    this.spin -= sliding / this.rope * RUB * dt;
    if (Math.abs(this.blocks.lean(block, xs)) >= EDGE) {
      this.resting = 0;
      if (lowering) this.slip++;
      if (this.slip >= SLIP_TICKS) this.fall();
      return;
    }
    this.slip = Math.max(0, this.slip - 1);
    this.resting = lowering && Math.abs(sliding) < STILL ? this.resting + 1 : 0;
    if (this.resting < SET_TICKS) return;
    this.xs.push(at);
    this.resting = 0;
    this.slip = 0;
    this.touching = false;
    this.hold = 0;
    const falls = this.blocks.falling(this.xs, this.fast);
    if (falls >= 0) {
      this.tip = falls;
      this.tipping = TIP_TICKS;
      return;
    }
    if (this.xs.length < this.blocks.count) this.fetch = FETCH_TICKS;
    this.progress = this.xs.length;
    Match.send(Happened, { what: News.Progress, game: TOWER, value: this.progress });
  }

  /** The hook is empty: the tower tips over, or the crane gets the next block, or the last one has to stand for a moment. */
  wait(): void {
    if (this.tipping > 0) {
      this.tipping--;
      if (this.tipping > 0) return;
      while (this.xs.length > this.tip) this.xs.pop();
      this.progress = this.tip;
      this.fall();
      return;
    }
    if (this.xs.length === this.blocks.count) {
      this.hold++;
      if (this.hold >= HOLD_TICKS) this.done = true;
      return;
    }
    this.fetch--;
    if (this.fetch > 0) return;
    if (Tower.fastens(this.xs.length, this.fast, this.blocks)) {
      this.fast = this.xs.length;
      this.bend = 0;
      this.bending = 0;
    }
    this.rope = this.blocks.rope;
    this.winch = 0;
    this.speed = 0;
    this.angle = 0;
    this.spin = 0;
    this.position = new Vec3(this.crane, this.lift - this.rope - this.blocks.heights[this.xs.length]!, 0);
    this.snap();
  }

  /** Something fell, and the crane gets another block. */
  fall(): void {
    this.slip = 0;
    this.touching = false;
    this.fetch = FETCH_TICKS;
    this.setbacks++;
    Match.send(Happened, { what: News.Setback, game: TOWER, value: this.setbacks });
  }

  /** Whether a block hangs on the hook. */
  static carries(fetch: i32, tipping: i32, built: i32, blocks: Blocks): boolean {
    return fetch === 0 && tipping === 0 && built < blocks.count;
  }

  /** Whether the tower is made fast at its top now. The last block has to stand by itself. */
  static fastens(built: i32, fast: i32, blocks: Blocks): boolean {
    return built > fast && built < blocks.count && built % blocks.section === 0;
  }

  /** The loose part bends to where it leans, more the closer it is to falling, and sways around that. */
  sway(wind: number, dt: number): void {
    const high = this.blocks.topOf(this.xs.length) - this.blocks.topOf(this.fast);
    if (Tower.fastens(this.xs.length, this.fast, this.blocks) && this.tipping === 0) {
      // The clamp closes, and straightens it.
      this.bending += (-this.bend * 90 - this.bending * 19) * dt;
    } else {
      const worst = Math.max(-1, Math.min(1, this.blocks.worst(this.xs, this.fast)));
      const wish = (worst * Math.abs(worst) * 0.13 + wind * 0.01) / Math.max(1, high);
      this.bending += ((wish - this.bend) * 16 / (2 + high) - this.bending * 0.9) * dt;
    }
    this.bend += this.bending * dt;
  }

  /** How high the rope starts above a tower of that many blocks. */
  static height(blocks: Blocks, built: i32): number {
    return blocks.topOf(built) + ABOVE + blocks.rope + blocks.heights[Math.min(built, blocks.count - 1)]!;
  }
}
