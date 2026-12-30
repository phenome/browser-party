// Plays the game in real browsers against the dev server, whose rooms go through PurrNet's development relay.
// Needs the internet, a graphics card and Chromium (CHROMIUM names another one). PICTURES=folder saves what players see.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer as createProxy, type AddressInfo, type Socket } from "node:net";
import { join, relative, resolve } from "node:path";
import { createServer } from "vite";
import { FAST_SPEED, WALK_SPEED } from "../src/sim/player.ts";
import { SPIN_SPEED } from "../src/sim/cube.ts";
import { readdirSync, readFileSync } from "node:fs";
import { readLine, type Line } from "../devlog/events.ts";
import { GPU, PHONE, Tab, until, type Craft, type Spot } from "./browser.ts";

const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const matches = (a: Craft | undefined, b: Craft) => !!a && distance(a.at, b.at) < 0.05 && distance(a.facing, b.facing) < 0.02;
const shot = (name: string) => process.env.PICTURES && `${process.env.PICTURES}/${name}.png`;

const logs = process.env.LOGS = await mkdtemp(resolve("node_modules/.session-log-")); // in the project, as the real one is. vite.config.ts reads it
const logged = (): Line[] => readdirSync(logs).flatMap(name => readFileSync(join(logs, name), "utf8").trim().split("\n")).map(line => {
  const read = readLine(line);
  assert(read, `the log has a malformed line: ${line}`);
  return read;
});
/** Waits until the log has a line like that. */
async function waitForLog(what: string, test: (line: Line) => boolean): Promise<Line> {
  let found: Line | undefined;
  await until(async () => !!(found = logged().find(test)), 15_000, async () => `the log to have ${what}`);
  return found!;
}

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

    const room = cubeA.room;
    await waitForLog("a summary from each page", line => line.type === "summary" && line.room === room);
    await b.leave();
    await a.waitForPanel(/1 of 4 players here/);
    await a.waitToSee("B to be gone", s => s.others.length === 0);
    const after = await a.picture();
    assert(after.cyan < 20, `A still sees ${after.cyan} pixels of B`);
    assert.deepEqual(tabs.flatMap(tab => tab.errors), []);

    const left = await waitForLog("B leaving as A saw it", line => line.type === "player_left" && line.room === room);
    const lines = logged(), of = (page: string) => lines.filter(line => line.page === page).map(line => line.type);
    const joined = lines.find(line => line.type === "room_joined" && line.room === room)!;
    assert.notEqual(joined.page, left.page);
    for (const type of ["opened", "graphics", "room_opened", "player_joined", "summary"] as const) assert(of(left.page).includes(type), `A's log has no ${type}`);
    for (const type of ["opened", "graphics", "closed"] as const) assert(of(joined.page).includes(type), `B's log has no ${type}`);
    assert(![...of(left.page), ...of(joined.page)].some(type => ["server_lost", "error", "rejection"].includes(type)));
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
    const { room } = await tab.waitToSee("the room", s => s.me !== null && s.room !== "");
    await tab.page.waitForTimeout(1000);

    // The page freezes and a key is let go meanwhile, so the relay holds the key longer than the page did.
    await tab.page.keyboard.down("KeyD");
    await tab.page.waitForTimeout(300);
    await tab.page.evaluate(() => {
      const end = performance.now() + 500;
      while (performance.now() < end);
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" }));
    });
    const released = (await tab.see()).me!;
    await tab.page.waitForTimeout(600);
    const pushed = distance((await tab.see()).me!.at, released.at);
    const summary = await waitForLog("a correction", line => line.type === "summary" && line.room === room && line.corrections > 0);
    assert(summary.type === "summary");
    console.log(`  a freeze moved the player ${pushed.toFixed(2)} after the key, and the log has ${summary.corrected}`);
    assert(pushed > 0.5 && Math.abs(summary.corrected - pushed) < 0.5, "the log has another distance");
    await tab.page.keyboard.up("KeyD");
    await tab.disconnect();
    await tab.waitForPanel(/connection to the room was lost/);
    await tab.reconnect();
    await tab.press("Try again");
    await tab.waitForPanel(/of 4 players here/);
    await tab.waitToSee("the same room", s => s.room === room && s.me !== null);
    await waitForLog("the room lost", line => line.type === "room_lost" && line.room === room);
    await waitForLog("the room again", line => line.type === "room_rejoined" && line.room === room);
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

/** A phone flies, looks and rises at once with three fingers, and nothing stays held when they are taken away. */
async function touch(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const a = await Tab.open(url);
    tabs.push(a);
    await a.waitForPanel(/flying alone/);
    await a.press("Start a room");
    await a.waitForPanel(/1 of 4 players here/);
    const phone = await Tab.open(await a.page.getByLabel("Link to this room").inputValue(), GPU, PHONE);
    tabs.push(phone);
    await phone.waitForPanel(/2 of 4 players here/);
    await phone.waitToSee("its player", s => s.me !== null && s.others.length === 1);
    const up = phone.page.getByRole("button", { name: "Fly up" });
    assert(!await up.isVisible(), "the controls show before a touch");
    await phone.page.touchscreen.tap(90, 400);
    await up.waitFor();
    assert.match(await phone.page.locator("#help").innerText(), /^Left thumb/);
    assert.equal(await phone.page.evaluate(() => document.pointerLockElement), null);

    const center = async (name: string) => {
      const box = (await phone.page.getByRole("button", { name }).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const upAt = await center("Fly up"), before = (await phone.waitToSee("rest", s => s.me !== null)).me!, view = await phone.asks();
    const thumb = { id: 1, x: 90, y: 600 }, look = { id: 2, x: 250, y: 400 }, rise = { id: 3, ...upAt };
    await phone.touch(thumb, look, rise);
    await phone.touch({ ...thumb, y: 500 }, { ...look, x: 290 }, rise);
    const asked = await phone.asks();
    assert.deepEqual([asked.forward, asked.right, asked.up, asked.fast], [1, 0, 1, false]);
    assert(asked.yaw - view.yaw > 0.1, `the view turned ${asked.yaw - view.yaw}`);
    const started = performance.now(), from = (await phone.see()).me!;
    await phone.page.waitForTimeout(600);
    const to = (await phone.see()).me!, speed = distance(to.at, from.at) / ((performance.now() - started) / 1000);
    assert(speed > WALK_SPEED * 0.7 && speed < WALK_SPEED * 1.15, `three fingers fly at ${speed}`);
    if (shot("phone")) await phone.picture(shot("phone") as string);
    assert(to.at.y > before.at.y + 0.5, "it didn't rise");
    assert(Math.hypot(to.at.x - before.at.x, to.at.z - before.at.z) > 0.5, "it didn't move along");
    console.log(`  the phone flew at ${speed.toFixed(2)} with three fingers`);

    const still = async (why: string) => {
      const { forward, right, up, fast } = await phone.asks();
      assert.deepEqual([forward, right, up, fast], [0, 0, 0, false], why);
    };
    await phone.cancelTouch();
    await still("a cancelled touch goes on");
    await phone.page.waitForTimeout(300);
    const stopped = (await phone.see()).me!;
    await a.waitToSee("the phone where it stopped", s => matches(s.others[0], stopped));
    await phone.page.waitForTimeout(200);
    assert(matches((await phone.see()).me!, stopped), "it moves after a cancelled touch");

    const fast = { id: 1, ...await center("Fly faster") };
    await phone.touch(fast);
    assert.equal((await phone.asks()).fast, true);
    await phone.touch({ ...fast, y: fast.y - 150 });
    await still("a finger that slid off a button holds it");
    await phone.touch();

    for (const [why, leave] of [
      ["turning the phone", () => phone.page.setViewportSize({ width: 740, height: 360 })],
      ["leaving the page", () => phone.page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); })],
    ] as const) {
      await phone.touch({ id: 1, x: 60, y: 300 });
      await phone.touch({ id: 1, x: 60, y: 240 }, { id: 2, ...await center("Fly down") });
      assert.deepEqual((await phone.asks()).up, -1);
      await leave();
      await phone.page.waitForTimeout(100);
      await still(`${why} leaves a control held`);
      await phone.touch({ id: 1, x: 70, y: 230 }, { id: 2, x: 600, y: 200 });
      await still(`fingers from before ${why} still fly`);
      await phone.touch();
    }

    await phone.touch({ id: 1, x: 90, y: 300 });
    await phone.page.keyboard.press("KeyW");
    assert(await up.isVisible(), "a key hides the controls under a finger");
    await phone.touch();
    await phone.page.keyboard.press("KeyW");
    assert(!await up.isVisible(), "the controls stay when the keys are used");
    assert.match(await phone.page.locator("#help").innerText(), /WASD/);
    assert.deepEqual(tabs.flatMap(tab => tab.errors), []);
  } finally {
    await Promise.all(tabs.map(tab => tab.close()));
  }
}

/** On a phone either way up, with each thing the panel can show, everything is on the screen and nothing covers another. */
async function layout(): Promise<void> {
  const tab = await Tab.open(url, GPU, PHONE);
  try {
    await tab.waitForPanel(/flying alone/);
    const check = async (state: string) => {
      for (const [width, height] of [[360, 740], [740, 360]] as const) {
        await tab.page.setViewportSize({ width, height });
        const name = `${state} ${width}x${height}`;
        await tab.page.touchscreen.tap(width / 2 + 10, height / 2 + 20);
        await tab.page.getByRole("button", { name: "Fly up" }).waitFor();
        if (shot(name)) await tab.page.screenshot({ path: shot(name) as string });
        const boxes = await tab.page.evaluate(() => [...document.querySelectorAll("#room, #stick, #buttons button, #help")].map(e => {
          const { left, top, right, bottom } = e.getBoundingClientRect();
          return { what: e.id || e.textContent!, left, top, right, bottom };
        }));
        assert.equal(boxes.length, 6);
        for (const box of boxes) {
          assert(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height, `${name}: ${box.what} is off the screen`);
          assert(box.right - box.left >= 44 && (box.bottom - box.top >= 44 || box.what === "help"), `${name}: ${box.what} is too small`);
          for (const other of boxes) {
            assert(box === other || box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top,
              `${name}: ${box.what} covers ${other.what}`);
          }
        }
      }
    };
    const small = await tab.page.locator("#room button").evaluateAll(all => all.filter(b => b.getBoundingClientRect().height < 44).length);
    assert.equal(small, 0, "a button of the panel is too small");
    await check("alone");
    await tab.page.getByRole("button", { name: "Start a room" }).tap();
    await tab.waitForPanel(/1 of 4 players here/);
    await check("room");
    await tab.page.getByRole("button", { name: "Copy link" }).tap();
    await tab.waitForPanel(/Link copied|didn't allow/);
    await tab.disconnect();
    await tab.waitForPanel(/connection to the room was lost/);
    await check("lost");
  } finally {
    await tab.close();
  }
}

/** The log tells a tunnel that dropped from a page that was closed. */
async function tunnel(): Promise<void> {
  const target = Number(new URL(url).port), sockets = new Set<Socket>();
  let open = true;
  const proxy = createProxy(near => {
    if (!open) return near.destroy();
    const far = connect(target, "127.0.0.1");
    for (const [from, to] of [[near, far], [far, near]] as const) {
      sockets.add(from);
      from.on("error", () => {}).on("close", () => { sockets.delete(from); to.destroy(); });
      from.pipe(to);
    }
  });
  await new Promise<void>(done => proxy.listen(0, "127.0.0.1", done));
  const tabs: Tab[] = [];
  const pageOf = async (tab: Tab, width: number) => {
    await tab.waitForPanel(/flying alone/);
    return (await waitForLog(`a page ${width} wide`, line => line.type === "opened" && line.width === width)).page;
  };
  try {
    const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/`;
    const sized = (width: number) => ({ viewport: { width, height: 500 }, screen: { width, height: 500 } });
    const [stays, leaves] = await Promise.all([Tab.open(address, GPU, sized(701)), Tab.open(address, GPU, sized(702))]);
    tabs.push(stays, leaves);
    const [stayed, closed] = await Promise.all([pageOf(stays, 701), pageOf(leaves, 702)]);
    await leaves.leave();
    await waitForLog("the closed page", line => line.page === closed && line.type === "closed");

    const dropped = Date.now();
    open = false;
    for (const socket of sockets) socket.destroy();
    await stays.page.waitForTimeout(3000);
    assert(!logged().some(line => line.page === stayed && line.type === "server_lost"), "the drop reached the log while it lasted");
    open = true;
    const back = await waitForLog("the server back", line => line.type === "server_back" && (line.page === stayed || line.was === stayed));
    const lost = logged().find(line => line.page === stayed && line.type === "server_lost")!;
    assert(Math.abs(Date.parse(lost.time) - dropped) < 1000, `the drop is logged at ${lost.time}, and was at ${new Date(dropped).toISOString()}`);
    assert(back.type === "server_back" && back.seconds > 2.5 && back.seconds < 8, `the server was gone for ${JSON.stringify(back)}`);
    assert(!logged().some(line => line.page === closed && line.type === "server_lost"), "the closed page says it lost the server");
  } finally {
    await Promise.all(tabs.map(tab => tab.close()));
    for (const socket of sockets) socket.destroy();
    proxy.close();
  }
}

/** Vite serves the project's files, but not the log, and takes no report from another site. */
async function guarded(): Promise<void> {
  const report = (origin: string) => fetch(new URL("/__log", url), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ page: "00000001", sent: 1000, failed: 0, dropped: 0, events: [{ n: 1, at: 1000, type: "hidden" }] }),
  }).then(answer => answer.status);
  assert.equal(await report("https://evil.example"), 403);
  assert.equal(await report(new URL(url).origin), 204);
  const file = join(logs, readdirSync(logs)[0]!);
  for (const address of [`/${relative(".", file)}`, `/${relative(".", file)}?raw`, `/@fs${file}`, `/@fs${file}?raw`, `/@fs${file}?import&raw`, `/@fs${file}?url`, "/__log"]) {
    const answer = await fetch(new URL(address, url));
    assert(!(await answer.text()).includes("00000001"), `${address} gives the log away`);
  }
}

const noInternet = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1";
const checks: Record<string, () => Promise<void>> = {
  "two players in one room": together,
  "a connection lost mid-game": cutOff,
  "flying with several fingers": touch,
  "the controls on a phone": layout,
  "a tunnel that drops": tunnel,
  "the log is guarded": guarded,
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
await rm(logs, { recursive: true });
process.exit(failures ? 1 : 0);
