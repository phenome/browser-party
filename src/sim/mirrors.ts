import { after, Events, Match, on, simulate, Vec3, type i32 } from "@purrnet/cheetah";
import { HARDEST } from "./dice.ts";
import { Party } from "./party.ts";
import { Beam, End, MOST_TURN, Rays } from "./rays.ts";
import { Begin, Happened, News, Round } from "./round.ts";

/** This game's number. */
export const MIRRORS = 5;

/** The controls: one team turns the first mirror with left and right, the other the second with forward and back. */
export const FIRST = 0;
export const SECOND = 1;

/** Radians per second that the light turns at a full push, and how quickly the heavy mirrors follow, per second. */
const SPEED = 1.15;
const FOLLOW = 8;
/** This close to where the light has to go, in radians, a mirror turns slower, down to this part of its speed. */
const NEAR = 0.45;
const SLOWEST = 0.34;
const SLOWEST_HARD = 0.24;
/** How long the light has to be on the crystal. Off it, what it has gathered goes twice as quickly. */
export const WAKE_TICKS = 60;
/** How long a crystal celebrates, and how much of that is left when the lamp goes dark and the next board comes. */
export const CHEER_TICKS = 125;
export const DARK_TICKS = 50;

/** Mirror Relay: the two mirrors, and the light they send on. */
export class Mirrors extends Round {
  map = new Rays();
  beam = new Beam();
  /** Where each mirror sends the light: radians to the right of straight forward, and forward of straight to the side. */
  first = 0;
  second = 0;
  /** How fast each one turns, from -1 to 1. */
  firstSpeed = 0;
  secondSpeed = 0;
  /** Ticks of light the crystal has gathered. */
  held: i32 = 0;
  /** Ticks left of the celebration and the change to the next board. */
  cheer: i32 = 0;
  /** Which crystal the board is for. `progress` counts those that are awake, so it is one ahead while one celebrates. */
  board: i32 = 0;

  @on(Events.Started) static offer() {
    Party.games.push(MIRRORS);
  }

  @on(Begin) static begin(e: Begin) {
    if (e.game !== MIRRORS) return;
    const map = new Rays();
    map.build(e.seed, e.level, 0);
    Mirrors.spawn({ game: MIRRORS, level: e.level, seed: e.seed, map, first: map.startFirst, second: map.startSecond });
  }

  /** How far the light is turned, as an arm of eight units would show it. */
  point(): Vec3 { return new Vec3(this.first * 8, 0, this.second * 8); }

  @simulate @after(Party) turn() {
    if (this.done) return;
    if (this.cheer > 0) {
      this.cheer--;
      if (this.cheer !== DARK_TICKS) return;
      if (this.progress === this.map.crystals) {
        this.cheer = 0;
        this.done = true;
        return;
      }
      this.board = this.progress;
      this.map.build(this.seed, this.level, this.board);
      this.first = this.map.startFirst;
      this.second = this.map.startSecond;
      return;
    }
    const dt = Match.deltaTime;
    this.beam.shine(this.map, this.first, this.second, this.ticks);
    const slowest = SLOWEST + (SLOWEST_HARD - SLOWEST) * (Math.min(this.level, HARDEST) - 1) / (HARDEST - 1);
    this.firstSpeed += (Mirrors.eased(this.sideways(FIRST)) - this.firstSpeed) * FOLLOW * dt;
    this.secondSpeed += (Mirrors.eased(this.forward(SECOND)) - this.secondSpeed) * FOLLOW * dt;
    this.first = Mirrors.kept(this.first + this.firstSpeed * SPEED * Mirrors.care(this.first - this.map.aimFirst(), slowest) * dt);
    this.second = Mirrors.kept(this.second + this.secondSpeed * SPEED * Mirrors.care(this.beam.off, slowest) * dt);

    this.held = this.beam.end === End.Crystal && this.beam.caught ? this.held + 1 : Math.max(0, this.held - 2);
    if (this.held < WAKE_TICKS) return;
    this.held = 0;
    this.cheer = CHEER_TICKS;
    this.progress++;
    this.firstSpeed = 0;
    this.secondSpeed = 0;
    Match.send(Happened, { what: News.Progress, game: MIRRORS, value: this.progress });
  }

  /** A small push is finer than its share. */
  static eased(push: number): number { return push * (0.4 + 0.6 * Math.abs(push)); }
  static kept(turn: number): number { return Math.max(-MOST_TURN, Math.min(MOST_TURN, turn)); }
  /** The part of its speed a mirror has with the light this far off. */
  static care(off: number, slowest: number): number {
    return slowest + (1 - slowest) * Math.min(1, Math.abs(off) / NEAR);
  }
}
