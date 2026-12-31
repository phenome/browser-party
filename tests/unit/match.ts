// Plays the match's own rules as plain TypeScript, without the compiled game: the room, the jobs and the rounds, tick by
// tick. tests/tabs.ts plays the compiled match in browsers.
import { mock } from "bun:test";
import * as cheetah from "@purrnet/cheetah";

export const TICK = 1 / 60;
let tick = 0;
let sent: { type: unknown; data: object }[] = [];
let objects: any[] = [];

mock.module("@purrnet/cheetah", () => ({
  ...cheetah,
  Simulated: class {},
  Match: {
    get tick() { return tick; },
    get deltaTime() { return TICK; },
    send: (type: unknown, data: object) => { sent.push({ type, data }); },
  },
}));

const { Player } = await import("../../src/sim/player.ts");
const { Party, Phase } = await import("../../src/sim/party.ts");
const { Round, Begin, Happened, News } = await import("../../src/sim/round.ts");
const { Marble } = await import("../../src/sim/marble.ts");
const { Ship } = await import("../../src/sim/engines.ts");
const { Sculpture } = await import("../../src/sim/shadow.ts");

for (const kind of [Player, Round, Marble, Ship, Sculpture] as any[]) {
  kind.findAll = () => objects.filter(o => o instanceof kind);
  kind.spawn = (fields: object) => {
    const made = new kind();
    Object.defineProperties(made, {
      position: { value: cheetah.Vec3.zero, writable: true }, rotation: { value: cheetah.Quat.identity, writable: true },
      owner: { value: 0, writable: true }, snap: { value: () => {} },
      destroy: { value: () => { objects = objects.filter(o => o !== made); } },
    });
    Object.assign(made, fields);
    objects.push(made);
    return made;
  };
}

export { Player, Party, Phase, Round, Marble, Ship, Sculpture, News };
export type Held = { x?: number; y?: number; left?: boolean; right?: boolean };
type PlayerObject = InstanceType<typeof Player>;
type Round = InstanceType<typeof Round>;

/** A match with this many players. `happened` has what it told its pages. */
export class Play {
  readonly happened: { what: number; game: number; value: number }[] = [];
  readonly #hands = new Map<PlayerObject, Held>();
  #nextOwner = 1;

  constructor(players: number) {
    tick = 0;
    sent = [];
    objects = [];
    Player.seats = [];
    Object.assign(Party, { games: [], phase: Phase.Vote, left: 0, tied: [], lit: -1, hops: 0, game: -1, levels: [] });
    Sculpture.unseen = [];
    for (const game of [Marble, Ship, Sculpture]) game.offer();
    for (let i = 0; i < players; i++) this.join();
  }

  get players(): PlayerObject[] { return [...Player.findAll()].sort((a, b) => a.seat - b.seat); }
  get round() { return [...Round.findAll()][0]; }
  get tick() { return tick; }
  /** Asks the round about a control. Cheetah lets only the match call these, and takes this for a page. */
  ask<T extends "isHeld" | "pressed" | "sideways" | "forward">(what: T, control: number): ReturnType<Round[T]> { return (this.round as any)[what](control); }
  seat = (seat: number): PlayerObject => this.players.find(player => player.seat === seat)!;

  join(): void { Player.join({ player: this.#nextOwner++ } as never); }
  leave(seat: number): void { Player.leave({ player: this.seat(seat).owner } as never); }
  /** What a player holds from now on. */
  hold(seat: number, held: Held): void { this.#hands.set(this.seat(seat), held); }

  step(ticks = 1): void {
    for (let i = 0; i < ticks; i++) {
      tick++;
      for (const player of Player.findAll()) player.hold({ x: 0, y: 0, left: false, right: false, ...this.#hands.get(player) } as never);
      for (const round of Round.findAll()) round.clock();
      Party.run();
      for (const round of Round.findAll()) {
        if (round instanceof Marble) round.roll();
        if (round instanceof Ship) round.fly();
        if (round instanceof Sculpture) round.turn();
      }
      const now = sent;
      sent = [];
      for (const { type, data } of now) {
        if (type === Happened) this.happened.push(data as never);
        if (type === Begin) for (const game of [Marble, Ship, Sculpture]) game.begin(data as never);
      }
    }
  }

  /** Votes a game in and waits for its round, in this level. */
  start(game: number, level = 1): this {
    Party.levels = [level, level, level];
    for (const player of this.players) player.choose(game);
    while (Party.phase !== Phase.Play) this.step();
    this.step();
    return this;
  }
}
