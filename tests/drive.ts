// Plays a round in a browser as a person would: looks at it, and moves only real keys, fingers or the phone itself.
import { setTimeout as sleep } from "node:timers/promises";
import type { Seen, Tab } from "./browser.ts";
import { gameOf } from "../src/games/index.ts";
import { PILOTS, type Pilot } from "./pilots.ts";

export type With = "keys" | "tilt" | "touch";
const LOOK_MS = 40;
/** A key is held or not, so whoever wants half of it taps. The milliseconds from one tap to the next. */
const TAP_MS = 250;
/** How the phone is held when the round starts, which is level. */
export const HELD = 50;

const has = (job: number, control: number) => (job >> control) % 2 === 1;
/** The degrees that ask for this much, from -1 to 1. */
const degrees = (amount: number) => Math.abs(amount) < 0.03 ? 0 : Math.sign(amount) * (1.5 + 13.5 * Math.abs(amount));

/** Plays until the round is over, or until `stop` says so. */
export async function drive(tab: Tab, using: With, stop: (seen: Seen) => boolean = () => false, most = 100_000): Promise<Seen> {
  const end = performance.now() + most, { width, height } = tab.page.viewportSize()!;
  let pilot: Pilot | undefined;
  for (;;) {
    const seen = await tab.see(), me = seen.players.find(player => player.me);
    if (seen.phase !== "play" && pilot || stop(seen)) break;
    if (performance.now() > end) throw new Error(`The round didn't end in ${most / 1000} s: ${JSON.stringify(seen)}`);
    if (seen.phase !== "play" || !seen.round || !me?.job) { await sleep(LOOK_MS); continue; }
    const game = gameOf(seen.game)!, held = game.controls.map(({ way }, control) => ({ way, control })).filter(({ control }) => has(me.job, control));
    const buttons = held.filter(({ way }) => way === "press"), tilts = held.length > buttons.length;
    if (using === "tilt" && !pilot && tilts) {
      // How the phone is held as the round starts is level, so nobody tilts before that.
      await tab.hold(HELD, 0);
      if (await tab.page.evaluate(() => window.game.hands.tilt.state) !== "on") { await sleep(LOOK_MS); continue; }
    }
    pilot ??= PILOTS[game.key](0.06);
    const wish = (...ways: string[]) => held.filter(({ way }) => ways.includes(way)).reduce((sum, { control }) => sum + pilot!(seen.round!, control), 0);
    const x = wish("sideways", "roll"), y = wish("forward"), pressed = buttons.filter(({ control }) => pilot!(seen.round!, control) > 0);
    if (using === "keys") {
      const keys: string[] = pressed.map(({ control }) => buttons.length > 1 ? (control ? "ArrowRight" : "ArrowLeft") : "Space");
      const taps = (amount: number) => performance.now() % TAP_MS < Math.abs(amount) * TAP_MS;
      if (taps(x)) keys.push(x > 0 ? "KeyD" : "ArrowLeft");
      if (taps(y)) keys.push(y > 0 ? "ArrowUp" : "KeyS");
      await tab.keys(...keys);
    } else {
      if (using === "tilt" && tilts) await tab.hold(HELD - degrees(y), degrees(x) / Math.cos(HELD * Math.PI / 180));
      const fingers = pressed.map(({ control }) => ({ id: 2 + control, x: width * (control ? 0.75 : 0.25), y: height * 0.55 }));
      if (using === "touch" && tilts) {
        // Someone with a button as well drags in the left half.
        const from = { id: 1, x: width * (buttons.length ? 0.25 : 0.5), y: height * 0.55 }, pixels = (amount: number) => Math.abs(amount) < 0.03 ? 0 : Math.sign(amount) * (6 + 74 * Math.abs(amount));
        if (!tab.touching) await tab.touch(from);
        fingers.unshift({ ...from, x: from.x + pixels(x), y: from.y - pixels(y) });
      }
      await tab.touch(...fingers);
    }
    await sleep(LOOK_MS);
  }
  if (using === "keys") await tab.keys();
  if (tab.touching) await tab.touch();
  return tab.see();
}
