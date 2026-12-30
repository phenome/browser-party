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
    x: at.x, y: at.y, z: at.z, vx: velocity.x, vy: velocity.y, progress: round.progress,
    angle: pick("angle"), spin: pick("spin"), yaw: pick("yaw"), pitch: pick("pitch"), roll: pick("roll"),
  };
}

/** Plays a round to its end, everything `late` ticks late, and returns its seconds and setbacks. */
export function playThrough(game: number, players: number, late: number, keys: boolean, most = 180): { seconds: number; setbacks: number; done: boolean } {
  const play = new Play(players).start(game), pilots = play.players.map(() => PILOTS[game]!(late / 60)), seen: Sight[] = [], held: number[][] = [];
  while (Party.phase === Phase.Play && play.round!.ticks < most * 60) {
    seen.push(sight(play));
    const see = seen[Math.max(0, seen.length - 1 - late)]!;
    play.players.forEach((player, i) => {
      const hold: Held = {};
      const alone = Jobs.count(player.job) > 1;
      for (let control = 0; control < 4; control++) {
        if (!Jobs.has(player.job, control)) continue;
        let wish = pilots[i]!(see, control);
        if (keys && Math.abs(wish) < 1) wish = Math.abs(wish) > 0.25 ? Math.sign(wish) : 0;
        if (game === 1) Object.assign(hold, alone ? (control === 0 ? { left: wish > 0 } : { right: wish > 0 }) : { left: wish > 0, right: wish > 0 });
        else if (control === 1) hold.y = ramp(held, i, 1, wish);
        else if (control === 0 || game === 2) hold.x = ramp(held, i, 0, wish);
        else hold.left = wish > 0;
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

for (const [game, name] of [[0, "Shared Marble"], [1, "One Engine Each"], [2, "Shadow Match"]] as const) {
  for (const players of [1, 2, 3, 4]) {
    for (const late of [6, 12]) {
      test(`${name} is won by ${players} with keys, ${Math.round(late * 1000 / 60)} ms late`, () => {
        const result = playThrough(game, players, late, true);
        if (process.env.SHOW) console.log(name, players, late, JSON.stringify(result));
        expect(result.done).toBe(true);
      });
    }
  }
}
