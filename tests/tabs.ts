// Plays the game in real browsers against the dev server, whose rooms go through PurrNet's development relay.
// Needs the internet, a graphics card and Chromium (CHROMIUM names another one). PICTURES=folder saves what players see.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { FAST_SPEED, WALK_SPEED } from "../src/sim/player.ts";
import { SPIN_SPEED } from "../src/sim/cube.ts";
import { GPU, Tab, type Craft, type Spot } from "./browser.ts";

const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const matches = (a: Craft | undefined, b: Craft) => !!a && distance(a.at, b.at) < 0.05 && distance(a.facing, b.facing) < 0.02;
const shot = (name: string) => process.env.PICTURES && `${process.env.PICTURES}/${name}.png`;

const server = await createServer({ logLevel: "warn", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const url = server.resolvedUrls!.local[0]!;

/** Two players meet, move, agree on the cube, and one leaves. */
async function together(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const a = await Tab.open(url);
    tabs.push(a);
    await a.waitForPanel(/flying alone/);
    await a.waitToSee("A to be in a match alone", s => s.me !== null && s.players === 1);
    await a.press("Start a room");
    await a.waitForPanel(/1 of 4 players here/);
    const link = await a.page.getByLabel("Link to this room").inputValue();
    assert.match(link, /\?join=[A-Z0-9]{6}$/);
    await a.waitToSee("A to be in the room", s => s.me !== null && s.room !== "");
    const alone = await a.picture(shot("a-alone"));
    assert(alone.colors > 200, `A's canvas has only ${alone.colors} colors`);
    assert(alone.cyan < 20, `A sees ${alone.cyan} pixels of B before B joined`);

    // A moves before B joins, so B has to be given the room as it is.
    await a.hold("KeyD", 500);
    const b = await Tab.open(link);
    tabs.push(b);
    await b.waitForPanel(/2 of 4 players here/);
    await a.waitForPanel(/2 of 4 players here/);
    const mineA = (await a.waitToSee("A to see B", s => s.others.length === 1)).me!;
    const mineB = (await b.waitToSee("B to see A as A is", s => s.me !== null && matches(s.others[0], mineA))).me!;
    const toCube = { x: -mineB.at.x, y: 2 - mineB.at.y, z: -mineB.at.z }, far = distance(mineB.at, { x: 0, y: 2, z: 0 });
    assert(distance(mineB.facing, { x: toCube.x / far, y: toCube.y / far, z: toCube.z / far }) < 0.02, "B doesn't start facing the cube");
    await a.waitToSee("A to see B as B is", s => matches(s.others[0], mineB));

    const [seenByA, seenByB] = await Promise.all([a.picture(shot("a")), b.picture(shot("b"))]);
    assert(seenByA.cyan > 50, `A's canvas shows only ${seenByA.cyan} pixels of B`);
    assert(seenByB.pink > 50, `B's canvas shows only ${seenByB.pink} pixels of A`);

    for (const [name, mover, watcher, keys, speed] of [
      ["A", a, b, ["KeyA"], WALK_SPEED],
      ["B", b, a, ["ShiftLeft", "Space"], FAST_SPEED],
    ] as const) {
      const before = await mover.see(), seenBefore = (await watcher.see()).others[0]!;
      const started = performance.now();
      for (const key of keys) await mover.page.keyboard.down(key);
      await mover.page.waitForTimeout(600);
      for (const key of keys) await mover.page.keyboard.up(key);
      const held = (performance.now() - started) / 1000;
      await mover.page.waitForTimeout(300);
      const after = (await mover.see()).me!, moved = distance(after.at, before.me!.at);
      assert(Math.abs(moved - speed * held) < speed * 0.15, `${name} moved ${moved} in ${held} s at ${speed}`);
      const seen = await watcher.waitToSee(`${name} to arrive on the other screen`, s => matches(s.others[0], after));
      const watched = distance(seen.others[0]!.at, seenBefore.at);
      assert(Math.abs(watched - moved) < 0.1, `${name} moved ${moved}, and ${watched} on the other screen`);
      console.log(`  ${name} moved ${moved.toFixed(2)} in ${held.toFixed(2)} s, and ${watched.toFixed(2)} on the other screen`);
    }

    const [cubeA, cubeB] = await Promise.all([a.see(), b.see()]);
    const apart = cubeA.turn - cubeB.turn - SPIN_SPEED * (cubeA.at - cubeB.at) / 1000;
    const difference = Math.abs(Math.atan2(Math.sin(apart), Math.cos(apart)));
    console.log(`  the cube differs by ${(difference * 180 / Math.PI).toFixed(1)} degrees`);
    assert(difference < 0.15, `the cube differs by ${difference} radians`);

    await b.leave();
    await a.waitForPanel(/1 of 4 players here/);
    await a.waitToSee("B to be gone", s => s.others.length === 0);
    const after = await a.picture();
    assert(after.cyan < 20, `A still sees ${after.cyan} pixels of B`);
    assert.deepEqual(tabs.flatMap(tab => tab.errors), []);
  } finally {
    await Promise.all(tabs.map(tab => tab.close()));
  }
}

/** A player loses the connection mid-game, is told, and comes back to the same room. */
async function cutOff(): Promise<void> {
  const tab = await Tab.open(url);
  try {
    await tab.waitForPanel(/flying alone/);
    await tab.press("Start a room");
    await tab.waitForPanel(/1 of 4 players here/);
    const { room } = await tab.see();
    await tab.disconnect();
    await tab.waitForPanel(/connection to the room was lost/);
    await tab.reconnect();
    await tab.press("Try again");
    await tab.waitForPanel(/of 4 players here/);
    await tab.waitToSee("the same room", s => s.room === room && s.me !== null);
  } finally {
    await tab.close();
  }
}

/** Opens an address whose room can't be entered, checks the words, and then flies alone. */
async function refused(address: string, words: RegExp, flags: readonly string[] = GPU): Promise<void> {
  const tab = await Tab.open(address, flags);
  try {
    await tab.waitForPanel(words, 40_000);
    await tab.press("Play alone");
    await tab.waitForPanel(/flying alone/);
    await tab.waitToSee("a match alone", s => s.me !== null && s.players === 1);
  } finally {
    await tab.close();
  }
}

async function covered(words: RegExp, flags: readonly string[]): Promise<void> {
  const tab = await Tab.open(url, flags);
  try {
    await tab.page.getByRole("alert").filter({ hasText: words }).waitFor({ timeout: 20_000 });
  } finally {
    await tab.close();
  }
}

const noInternet = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1";
const checks: Record<string, () => Promise<void>> = {
  "two players in one room": together,
  "a connection lost mid-game": cutOff,
  "a code nobody has": () => refused(`${url}?join=ZZZZZ9`, /doesn't exist or has ended/),
  "no way to the relay": () => refused(`${url}?join=ZZZZZ9`, /Couldn't reach the server that connects players/, [...GPU, noInternet]),
  "no graphics card": () => covered(/found no graphics card/, ["--disable-gpu", "--disable-software-rasterizer"]),
};
const only = process.argv[2];
let failures = 0;
await Promise.all(Object.entries(checks).filter(([name]) => !only || name.includes(only)).map(async ([name, check]) => {
  const started = performance.now();
  try {
    await check();
    console.log(`ok    ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failures++;
    console.error(`FAIL  ${name}\n`, e);
  }
}));
await server.close();
process.exit(failures ? 1 : 0);
