// Plays a round in a browser as a person would: looks at it, and moves only real keys, fingers or the phone itself.
import { setTimeout as sleep } from "node:timers/promises";
import type { Seen, Tab } from "./browser.ts";
import { PILOTS } from "./pilots.ts";

export type With = "keys" | "tilt" | "touch";
const LOOK_MS = 40;
/** How the phone is held when the round starts, which is level. */
export const HELD = 50;

const has = (job: number, control: number) => (job >> control) % 2 === 1;
/** The degrees that ask for this much, from -1 to 1. */
const degrees = (amount: number) => Math.abs(amount) < 0.03 ? 0 : Math.sign(amount) * (1.5 + 13.5 * Math.abs(amount));

/** Plays until the round is over, or until `stop` says so. */
export async function drive(tab: Tab, using: With, stop: (seen: Seen) => boolean = () => false, most = 100_000): Promise<Seen> {
  const end = performance.now() + most, { width, height } = tab.page.viewportSize()!;
  let pilot: ReturnType<(typeof PILOTS)[number]> | undefined;
  for (;;) {
    const seen = await tab.see(), me = seen.players.find(player => player.me);
    if (seen.phase !== "play" && pilot || stop(seen)) break;
    if (performance.now() > end) throw new Error(`The round didn't end in ${most / 1000} s: ${JSON.stringify(seen)}`);
    if (seen.phase !== "play" || !seen.round || !me) { await sleep(LOOK_MS); continue; }
    if (using === "tilt" && !pilot && seen.game !== 1) {
      // The first reading of the round is level, so nobody tilts before it.
      await tab.hold(HELD, 0);
      if (await tab.page.evaluate(() => window.game.hands.tilt.state) !== "on") { await sleep(LOOK_MS); continue; }
    }
    pilot ??= PILOTS[seen.game]!(0.06);
    const wish = (control: number) => has(me.job, control) ? pilot!(seen.round!, control) : 0;
    const buttons = seen.game === 1 ? [0, 1].filter(control => has(me.job, control)) : seen.game === 0 ? [2, 3].filter(control => has(me.job, control)) : [];
    if (buttons.length) {
      const pressed = buttons.filter(control => wish(control) > 0), alone = buttons.length > 1;
      if (using === "keys") await tab.keys(...pressed.map(control => alone ? (control ? "ArrowRight" : "ArrowLeft") : "Space"));
      else await tab.touch(...pressed.map(control => ({ id: control, x: width * (control % 2 ? 0.75 : 0.25), y: height * 0.55 })));
    } else {
      const x = wish(0) + (seen.game === 2 ? wish(2) : 0), y = wish(1);
      if (using === "tilt") await tab.hold(HELD - degrees(y), degrees(x) / Math.cos(HELD * Math.PI / 180));
      else if (using === "touch") {
        const from = { id: 1, x: width / 2, y: height * 0.55 }, pixels = (amount: number) => Math.abs(amount) < 0.03 ? 0 : Math.sign(amount) * (6 + 74 * Math.abs(amount));
        if (!tab.touching) await tab.touch(from);
        await tab.touch({ ...from, x: from.x + pixels(x), y: from.y - pixels(y) });
      } else {
        const keys: string[] = [];
        if (Math.abs(x) > 0.25) keys.push(x > 0 ? "KeyD" : "ArrowLeft");
        if (Math.abs(y) > 0.25) keys.push(y > 0 ? "ArrowUp" : "KeyS");
        await tab.keys(...keys);
      }
    }
    await sleep(LOOK_MS);
  }
  if (using === "keys") await tab.keys();
  if (using === "touch" && tab.touching) await tab.touch();
  return tab.see();
}
