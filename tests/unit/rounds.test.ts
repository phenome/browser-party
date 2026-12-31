// Whether each game can be won, by scripted players who see it late and whose keys arrive late.
import { expect, test } from "bun:test";
import { Vec2, Vec3 } from "@purrnet/cheetah";
import { Jobs } from "../../src/sim/jobs.ts";
import { PILOTS, type Sight } from "../pilots.ts";
import { Phase, Party, Play, type Held } from "./match.ts";

function sight(play: Play): Sight {
  const round = play.round!, velocity = "velocity" in round ? round.velocity as Vec2 : Vec2.zero;
  const at = round.position as Vec3;
  const pick = (name: string) => (round as unknown as Record<string, number>)[name] ?? 0;
  return {
    seed: round.seed, level: round.level, ticks: round.ticks,
    x: at.x, y: at.y, z: at.z, vx: velocity.x, vy: velocity.y, progress: round.progress,
    angle: pick("angle"), spin: pick("spin"), yaw: pick("yaw"), pitch: pick("pitch"), roll: pick("roll"),
  };
}

/** A key is held or not, so whoever wants half of it taps. Ticks from one tap to the next. */
const TAP = 15;

/** Plays a round to its end, everything `late` ticks late, and returns its seconds and setbacks. */
export function playThrough(game: number, players: number, late: number, keys: boolean, level = 1, most = 180): { seconds: number; setbacks: number; done: boolean } {
  const play = new Play(players).start(game, level), pilots = play.players.map(() => PILOTS[game]!(late / 60)), seen: Sight[] = [], held: number[][] = [];
  while (Party.phase === Phase.Play && play.round!.ticks < most * 60) {
    seen.push(sight(play));
    const see = seen[Math.max(0, seen.length - 1 - late)]!;
    play.players.forEach((player, i) => {
      const hold: Held = {};
      const alone = Jobs.count(player.job) > 1;
      for (let control = 0; control < 3; control++) {
        if (!Jobs.has(player.job, control)) continue;
        let wish = pilots[i]!(see, control);
        if (keys) wish = play.tick % TAP < Math.abs(wish) * TAP ? Math.sign(wish) : 0;
        if (game === 1) Object.assign(hold, alone ? (control === 0 ? { left: wish > 0 } : { right: wish > 0 }) : { left: wish > 0, right: wish > 0 });
        else if (control === 1) hold.y = ramp(held, i, 1, wish);
        else hold.x = ramp(held, i, 0, wish);
      }
      play.hold(player.seat, hold);
    });
    play.step();
  }
  return { seconds: Math.round(play.round!.ticks / 60), setbacks: play.round!.setbacks, done: play.round!.done };
}
function ramp(held: number[][], player: number, axis: number, wish: number): number {
  const mine = held[player] ??= [0, 0], step = 1 / 60 / 0.25;
  return mine[axis] = mine[axis]! + Math.max(-step, Math.min(step, wish - mine[axis]!));
}

/** Maps for each level and number of players. Each run has other ones, and MAPS=100 tries more. */
const MAPS = Number(process.env.MAPS ?? 6);

for (const [game, name] of [[0, "Shared Marble"], [1, "One Engine Each"], [2, "Shadow Match"]] as const) {
  test.each(Array.from({ length: 11 }, (_, i) => i + 1))(`${name}, level %p, is won on every map`, level => {
    const results = Array.from({ length: MAPS }, (_, i) => playThrough(game, [2, 1, 8][i % 3]!, i % 2 ? 12 : 6, true, level));
    if (process.env.SHOW) {
      const middle = (pick: (one: (typeof results)[number]) => number) => results.map(pick).sort((a, b) => a - b)[results.length >> 1];
      console.log(name, level, "seconds", middle(one => one.seconds), "most", Math.max(...results.map(one => one.seconds)), "setbacks", middle(one => one.setbacks), "most", Math.max(...results.map(one => one.setbacks)), "won", results.filter(one => one.done).length);
    }
    expect(results.filter(one => !one.done)).toEqual([]);
  });
}
