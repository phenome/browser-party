// Plays the games in real browsers against the dev server, whose rooms go through PurrNet's development relay.
// Needs the internet, a graphics card and Chromium (CHROMIUM names another one). PICTURES=folder saves what players see.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { connect, createServer as createProxy, type AddressInfo, type Socket } from "node:net";
import { join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { BrowserContextOptions } from "playwright-core";
import { createServer } from "vite";
import { readLine, type Line } from "../devlog/events.ts";
import { gameOf, GAMES } from "../src/games/index.ts";
import { cardHint } from "../src/hints.ts";
import { newCode } from "../src/room.ts";
import { drive, HELD, type With } from "./drive.ts";
import type { Sight } from "./pilots.ts";
import type { Ship } from "../src/sim/engines.ts";
import { GPU, PHONE, Tab, until, type Seen } from "./browser.ts";
import { en, type Words } from "../src/words/en.ts";
import { ptBR } from "../src/words/pt-BR.ts";

const shot = (name: string) => process.env.PICTURES && `${process.env.PICTURES}/${name}.png`;
const [MARBLE, ENGINES, SHADOW] = [0, 1, 2];
/** What the panel says before there is a room. */
const START = /Send them the link/;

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

/** Without the internet no room can be entered. The page says so, and one can play alone. */
async function offline(): Promise<void> {
  const tab = await Tab.open(`${url}?join=ZZZZZ9`, [...GPU, noInternet]);
  try {
    await tab.waitForPanel(/Couldn't reach the server that connects players/, 40_000);
    await tab.press("Play alone");
    await tab.waitForPanel(START);
    await tab.waitToSee("a match alone", s => s.players.length === 1 && s.players[0]!.me);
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


const me = (seen: Seen) => seen.players.find(player => player.me)!;
/** The cards are in the order of GAMES, and a game's number can be another one. */
const card = (tab: Tab, game: number) => tab.page.locator(".card").nth(GAMES.findIndex(({ id }) => id === game));
const vote = (tab: Tab, game: number) => card(tab, game).click();
const tap = (tab: Tab, game: number) => card(tab, game).tap();
const playing = (tab: Tab, game: number) => tab.waitToSee(`a round of ${gameOf(game)!.name}`, s => s.phase === "play" && s.game === game && s.round !== null, 25_000);
const cards = (tab: Tab) => tab.waitToSee("the cards", s => s.phase === "vote" && s.round === null);
const hint = (tab: Tab) => tab.page.locator("#hint").innerText();
/** Every word on the page that can be read now. */
const words = (tab: Tab) => tab.page.locator("body").innerText();

/** The page may have tried more than once to enter its room, and Cheetah has its own words for each time. */
function forgetTries(tab: Tab): void {
  const kept = tab.errors.filter(words => !/couldn't (open|join) the match|status of (404|409)/.test(words));
  tab.errors.splice(0, tab.errors.length, ...kept);
}

/** Waits until this tab is in a room. The relay doesn't always answer, and then this tries again, as a player would. */
async function inRoom(tab: Tab): Promise<void> {
  const sorry = /Couldn't reach the server|has no space right now/;
  for (let attempt = 0; attempt < 3; attempt++) {
    await tab.waitForPanel(new RegExp(`of 8 players here|${sorry.source}`), 60_000);
    if (!sorry.test(await tab.panel())) {
      forgetTries(tab);
      return;
    }
    console.log(`  the relay didn't answer: ${(await tab.panel()).split("\n")[0]}`);
    tab.errors.length = 0;
    await tab.page.waitForTimeout(2000);
    await tab.press("Try again");
  }
  await tab.waitForPanel(/of 8 players here/);
}
async function openRoom(tab: Tab): Promise<void> {
  await tab.press("Copy link");
  await inRoom(tab);
}

/** Opens a room in the first tab and joins it with one for each other device. Everyone sees everyone before it returns. */
async function party(tabs: Tab[], first: BrowserContextOptions | undefined, ...others: (BrowserContextOptions | undefined)[]): Promise<string> {
  const a = await Tab.open(url, GPU, first);
  tabs.push(a);
  await a.waitForPanel(START);
  await openRoom(a);
  const link = await a.page.getByLabel("Link to this room").inputValue();
  assert.match(link, /\?join=[A-Z0-9]{6}$/);
  // One after the other, so that the seats are in this order.
  for (const device of others) {
    const tab = await Tab.open(link, GPU, device);
    tabs.push(tab);
    await inRoom(tab);
    await Promise.all(tabs.map(each => each.waitForPanel(new RegExp(`${tabs.length} of 8 players here`))));
    await Promise.all(tabs.map(each => each.waitToSee("everyone", s => s.players.length === tabs.length)));
  }
  return link;
}
const closeAll = (tabs: Tab[]) => Promise.all(tabs.map(tab => tab.close()));
const noErrors = (tabs: Tab[]) => assert.deepEqual(tabs.flatMap(tab => tab.errors), []);

/** A computer and a phone vote, land in the same game, play it to its end, agree on it and come back to the cards. */
async function throughout(game: number): Promise<void> {
  const tabs: Tab[] = [], about = gameOf(game)!;
  // The phone is the second player, and so has the second control.
  const presses = about.controls[1]!.way === "press", using: With = presses ? "touch" : "tilt";
  try {
    await party(tabs, undefined, PHONE);
    const [computer, phone] = tabs as [Tab, Tab];
    assert.equal(await card(computer, game).locator(".hint").innerText(), cardHint(about, "none"));
    await phone.hold(HELD, 0);
    await card(phone, game).locator(".hint").filter({ hasText: cardHint(about, "on") }).waitFor({ timeout: 5000 });
    const pictures = await phone.page.locator(".card img").evaluateAll(all => (all as HTMLImageElement[]).map(image => [image.naturalWidth, image.alt.length > 20]));
    assert.deepEqual(pictures, GAMES.filter(({ picture }) => picture).map(() => [768, true]));
    await vote(computer, game);
    const counting = await phone.waitToSee("the computer's vote", s => s.players[0]!.vote === game && s.left > 0);
    assert(counting.left > 600, `one vote of two leaves ${counting.left} ticks`);
    assert.equal(await card(phone, game).getByRole("img", { name: "Pink", exact: true }).count(), 1);
    if (shot("countdown")) await computer.picture(shot(`countdown-${game}`) as string);
    await tap(phone, game);
    await computer.waitToSee("both votes, and 3 seconds at most", s => s.players.every(player => player.vote === game) && s.left > 0 && s.left <= 180);
    const started = await Promise.all([playing(computer, game), playing(phone, game)]);
    await Promise.all(tabs.map(tab => tab.waitToSee("both jobs", s => s.players.map(player => player.job).join() === "1,2")));
    assert.equal(started[0].room, started[1].room);

    const finishes = Promise.all([drive(computer, "keys", undefined, 90_000), drive(phone, using, undefined, 90_000)]);
    finishes.catch(() => {});
    if (shot("round")) {
      await computer.page.waitForTimeout(5000);
      await Promise.all([computer.picture(shot(`round-${game}-computer`) as string), phone.picture(shot(`round-${game}-phone`) as string)]);
    }
    const [one, two] = await finishes;
    assert.equal(one.phase, "result");
    assert(one.round!.done && two.round!.done);
    for (const what of ["ticks", "setbacks", "progress"] as const) assert.equal(one.round![what], two.round![what], `the screens differ in ${what}`);
    console.log(`  ${about.name}: keys and ${using} finished in ${(one.round!.ticks / 60).toFixed(1)} s with ${one.round!.setbacks} setbacks`);
    await computer.page.waitForTimeout(500);
    const clock = await computer.page.locator("#result time").innerText();
    assert.match(clock, /^\d:\d\d$/);
    assert.equal(clock, await phone.page.locator("#result time").innerText());
    if (shot("result")) await Promise.all([computer.picture(shot(`result-${game}-computer`) as string), phone.picture(shot(`result-${game}-phone`) as string)]);

    for (const tab of tabs) await fits(tab, `result of ${about.name}`, "#next, #leave, .team, #result b");
    assert(!await computer.page.locator("#back").isVisible(), "there are two ways back");
    // One of two is half of them. The next level is another map.
    if (game === MARBLE) await computer.page.keyboard.press("Enter");
    else await phone.page.getByRole("button", { name: "Next level" }).tap();
    const [next, same] = await Promise.all(tabs.map(tab => tab.waitToSee("the second level", s => s.phase === "play" && s.round?.level === 2))) as [Seen, Seen];
    assert.notEqual(next.round!.seed, one.round!.seed);
    assert.equal(next.round!.seed, same.round!.seed);
    assert.equal(await computer.page.locator("#at").innerText(), "Level 2");
    assert(!await computer.page.locator("#result").isVisible());
    await computer.press("Back to games");
    for (const seen of await Promise.all(tabs.map(cards))) assert(seen.players.every(player => player.vote === -1 && player.job === 0), "old votes are left");
    assert.equal(await card(computer, game).getByText("Play again").isVisible(), true);
    assert.equal(await computer.page.locator(".again:visible").count(), 1);
    assert.deepEqual(await phone.page.locator(".level:visible").allInnerTexts(), ["Level 2"]);
    noErrors(tabs);

    const room = one.room, of = (type: Line["type"]) => logged().filter(line => "room" in line ? line.room === room && line.type === type : line.type === type && pages.has(line.page));
    const pages = new Set(logged().filter(line => "room" in line && line.room === room).map(line => line.page));
    await waitForLog("the round's end", line => line.type === "finished" && pages.has(line.page));
    await waitForLog("a summary", line => line.type === "summary" && line.room === room);
    assert.equal(of("voted").length, 2);
    await waitForLog("the way back", line => line.type === "back_to_games" && pages.has(line.page));
    for (const [type, times] of [["chosen", 1], ["round_started", 2], ["finished", 1]] as const) assert.equal(of(type).length, times, `${type} is logged ${of(type).length} times`);
    assert.equal(of("role").length, 4);
    const held = of("control").map(line => line.type === "control" && line.control);
    assert.deepEqual(held.sort(), ["keys", presses ? "button" : "tilt"].sort());
  } finally {
    await closeAll(tabs);
  }
}

/** Two games with a vote each: every screen shows the same tiebreak, and then the same game. */
async function tie(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    await party(tabs, undefined, PHONE);
    const [a, b] = tabs as [Tab, Tab];
    // The keyboard votes too, and a vote can be changed.
    await a.page.keyboard.press("2");
    await b.waitToSee("a vote by key", s => s.players[0]!.vote === ENGINES);
    await a.page.keyboard.press("1");
    await b.waitToSee("the changed vote", s => s.players[0]!.vote === MARBLE);
    await tap(b, SHADOW);
    const lit = tabs.map(() => new Set<number>());
    const [one, two] = await Promise.all(tabs.map(async (tab, i) => {
      await tab.waitToSee("a tie", s => s.phase === "tie");
      if (shot("tie")) void tab.picture(shot(`tie-${i ? "phone" : "computer"}`) as string).catch(() => {});
      let last: Seen;
      do {
        last = await tab.see();
        if (last.phase === "tie") lit[i]!.add(last.lit);
        await tab.page.waitForTimeout(15);
      } while (last.phase === "tie");
      return last;
    })) as [Seen, Seen];
    for (const games of lit) assert.deepEqual([...games].sort(), [MARBLE, SHADOW]);
    assert.equal(one.game, two.game);
    assert(one.game === MARBLE || one.game === SHADOW);
    await waitForLog("the tiebreak", line => line.type === "chosen" && line.tie);
    // One of two is half of them.
    await a.press("Back to games");
    await Promise.all(tabs.map(cards));
    await waitForLog("going back", line => line.type === "back_to_games" && line.asked === 1);
    noErrors(tabs);
  } finally {
    await closeAll(tabs);
  }
}

/** A round goes on with everyone who is there, whoever comes and goes. */
async function comeAndGo(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const link = await party(tabs, undefined, undefined);
    const [a, b] = tabs as [Tab, Tab];
    // The vote of someone who leaves goes, and with the last one the countdown.
    const guest = await Tab.open(link, GPU, PHONE);
    tabs.push(guest);
    await inRoom(guest);
    await guest.waitToSee("three players", s => s.players.length === 3);
    await tap(guest, ENGINES);
    await a.waitToSee("the countdown", s => s.left > 0);
    await guest.leave();
    await a.waitToSee("no countdown", s => s.players.length === 2 && s.left === 0 && s.players.every(player => player.vote === -1));

    await Promise.all([vote(a, MARBLE), vote(b, MARBLE)]);
    await Promise.all([playing(a, MARBLE), playing(b, MARBLE)]);
    const late = await Tab.open(link, GPU, PHONE);
    tabs.push(late);
    await inRoom(late);
    const jobs = (tab: Tab, wanted: string) => tab.waitToSee(`the jobs ${wanted}`, s => s.phase === "play" && s.players.map(player => player.job).join() === wanted, 25_000);
    await jobs(late, "1,2,1");
    await jobs(a, "1,2,1");
    await late.page.locator("#notice").waitFor(); // it has no tilt
    assert.match(await hint(late), /Drag left and right/);
    // Two hold the same control, and what it gets is their average. The first one did nothing for so long that they don't count.
    const push = (tab: Tab) => tab.page.locator("#jobs .sideways i:not(.each)").getAttribute("data-amount").then(Number);
    await a.page.locator(".who.idle").first().waitFor();
    await late.touch({ id: 1, x: 100, y: 300 });
    await late.touch({ id: 1, x: 250, y: 300 });
    await until(async () => await push(a) === 1 && await push(b) === 1, 5000, async () => `the late player's push, not ${await push(a)}`);
    await a.keys("ArrowLeft");
    await until(async () => await push(a) === 0 && await push(late) === 0, 5000, async () => `nothing left of two opposite pushes, not ${await push(a)}`);
    await a.keys();
    if (shot("three")) await Promise.all([a.picture(shot("three-players-computer") as string), late.picture(shot("three-players-phone") as string)]);
    await late.touch();

    await b.leave();
    await late.waitToSee("the forward tilt taken over", s => s.players.length === 2 && me(s).job === 2);
    assert.match(await late.page.locator("#changed").innerText(), /Your job is now: forward and back/);
    if (shot("changed")) await late.picture(shot("job-changed") as string);
    await a.waitToSee("the same jobs", s => s.players.map(player => player.job).join() === "1,2");
    await late.leave();
    await a.waitToSee("both tilts", s => s.players.length === 1 && me(s).job === 3);
    const end = await drive(a, "keys", s => s.round !== null && s.round.progress >= 1, 60_000);
    assert(end.round!.progress >= 1, "alone, the ball didn't reach the first checkpoint");
    noErrors([a, late]);
  } finally {
    await closeAll(tabs);
  }
}

/** One player without a room holds every control, on a phone that can only be touched. */
async function alone(): Promise<void> {
  const tab = await Tab.open(url, GPU, PHONE);
  try {
    await tab.waitForPanel(START);
    await tap(tab, SHADOW);
    await playing(tab, SHADOW);
    await tab.waitToSee("both axes", s => me(s).job === 3);
    const end = await drive(tab, "touch", undefined, 60_000);
    assert(end.round!.done);
    assert.equal(end.round!.progress, 3);
    console.log(`  alone, dragging: three pictures in ${(end.round!.ticks / 60).toFixed(1)} s`);
    await tab.press("Back to games");
    await cards(tab);
    // The room that opens for the link goes on at the same level.
    const level = () => tab.page.locator(".level:visible").allInnerTexts();
    assert.deepEqual(await level(), ["Level 2"]);
    await openRoom(tab);
    await until(async () => isDeepStrictEqual(await level(), ["Level 2"]), 5000, async () => `the level in the room, not ${await level()}`);
    // And both engines, one with each half of the screen.
    await tap(tab, ENGINES);
    await playing(tab, ENGINES);
    await tab.touch({ id: 1, x: 60, y: 400 });
    assert.deepEqual(await tab.asks(), { x: 0, y: 0, left: true, right: false });
    await tab.touch({ id: 1, x: 60, y: 400 }, { id: 2, x: 300, y: 400 });
    await tab.waitToSee("the ship in the air", s => (s.round as Sight<Ship>).position.y > 1.2);
    assert.deepEqual(await tab.asks(), { x: 0, y: 0, left: true, right: true });
    await tab.cancelTouch();
    noErrors([tab]);
  } finally {
    await tab.close();
  }
}

/** An iPhone's Safari doesn't tell whether the page may feel the tilt. */
const asIphone = () => { navigator.permissions.query = async () => { throw new TypeError("unknown name"); }; };

/** Every reason for having no tilt has its own words, and dragging works in each. */
async function tilting(): Promise<void> {
  const phones: Record<string, { before?: () => void; expect: RegExp; log?: string }> = {
    refused: { expect: /wasn't allowed on this phone\. Drag here/, log: "refused", before: () => {
      Object.assign(DeviceOrientationEvent, { requestPermission: async () => { (window as any).tapped = navigator.userActivation.isActive; return "denied"; } });
    } },
    failed: { expect: /went wrong\. Drag here/, log: "failed", before: () => {
      Object.assign(DeviceOrientationEvent, { requestPermission: async () => { (window as any).tapped = navigator.userActivation.isActive; throw new DOMException("No tap", "NotAllowedError"); } });
    } },
    silent: { expect: /Tilt isn't working on this phone\. Drag here/, log: "silent" },
  };
  await Promise.all(Object.entries(phones).map(async ([name, { before, expect, log }]) => {
    const tab = await Tab.open(url, GPU, PHONE, before, before && asIphone);
    try {
      await tab.waitForPanel(START);
      // Who needn't ask knows it before the first vote.
      await tab.page.locator(".hint").first().filter({ hasText: before ? /Tilt your phone/ : /Drag on the screen/ }).waitFor({ timeout: 5000 });
      await tap(tab, MARBLE);
      await playing(tab, MARBLE);
      await tab.page.locator("#notice").filter({ hasText: expect }).waitFor({ timeout: 5000 });
      if (before) assert.equal(await tab.page.evaluate(() => (window as any).tapped), true, "the phone wasn't asked in the tap");
      assert.match(await hint(tab), /Drag/);
      assert(!await tab.page.locator("#allow, #center").first().isVisible());
      if (shot("tilt")) await tab.picture(shot(`tilt-${name}`) as string);
      await tab.touch({ id: 1, x: 180, y: 400 });
      await tab.touch({ id: 1, x: 290, y: 400 });
      await tab.waitToSee("the ball dragged right", s => s.players[0]!.x === 1);
      assert.equal(await tab.page.locator("#pad").evaluate(pad => getComputedStyle(pad).getPropertyValue("--x")), "1.00");
      if (shot("tilt")) await tab.picture(shot(`tilt-${name}-dragged`) as string);
      assert.deepEqual(await tab.asks(), { x: 1, y: 0, left: false, right: true });
      await tab.touch();
      await waitForLog(`tilt ${log}`, line => line.type === "tilt_problem" && line.problem === log);
      noErrors([tab]);
    } finally {
      await tab.close();
    }
  }));
}

/** A sensor that gets stuck is noticed and told, and so is its coming back. One without the usual sensor uses the other. */
async function stuckTilt(): Promise<void> {
  await Promise.all([async () => {
    // Stuck at flat on the table from the start, and then it wakes up in the player's hand.
    const tab = await Tab.open(url, GPU, PHONE);
    try {
      await tab.waitForPanel(START);
      await tab.hold(0, 0);
      tab.freeze();
      await tap(tab, MARBLE);
      await playing(tab, MARBLE);
      await tab.page.locator("#pad").waitFor({ timeout: 8000 });
      await tab.hold(HELD, 0);
      await tab.page.locator("#pad").waitFor({ state: "hidden", timeout: 5000 });
      await tab.page.waitForTimeout(500);
      assert(Math.abs((await tab.asks()).y) < 0.1, "what was level while the sensor was stuck still counts");
      noErrors([tab]);
    } finally {
      await tab.close();
    }
  }, async () => {
    const tab = await Tab.open(url, GPU, PHONE);
    try {
      await tab.waitForPanel(START);
      await tab.hold(HELD, 0);
      await tap(tab, MARBLE);
      await playing(tab, MARBLE);
      await tab.page.getByRole("button", { name: "Center" }).waitFor();
      tab.freeze();
      await tab.page.locator("#notice").filter({ hasText: /doesn't feel you tilt it\. Drag here/ }).waitFor({ timeout: 8000 });
      assert(await tab.page.locator("#pad").isVisible());
      assert.match(await hint(tab), /Drag/);
      await waitForLog("the stuck sensor", line => line.type === "tilt_problem" && line.problem === "still");
      await tab.hold(HELD - 12, 0);
      await tab.page.locator("#pad").waitFor({ state: "hidden", timeout: 5000 });
      await tab.waitToSee("the tilt felt again", s => s.players[0]!.y > 0.5);
      noErrors([tab]);
    } finally {
      await tab.close();
    }
  }, async () => {
    const tab = await Tab.open(url, GPU, PHONE, () => {
      (window as any).pull = { x: 0, y: 7, z: 7 };
      // The usual sensor says one thing for ever.
      setInterval(() => {
        window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta: 0, gamma: 0 }));
        const { x, y, z } = (window as any).pull;
        window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: x + Math.random() * 0.1, y, z }, interval: 16 }));
      }, 16);
    });
    try {
      await tab.waitForPanel(START);
      assert.match(await words(tab), /Tilt your phone/);
      await tap(tab, MARBLE);
      await playing(tab, MARBLE);
      await tab.page.waitForTimeout(4000);
      assert(!await tab.page.locator("#notice").isVisible(), "the other sensor isn't used");
      assert(Math.abs((await tab.asks()).x) < 0.1);
      // Its right side down: the pull of the earth then goes to the right, and it measures the other way.
      await tab.page.evaluate(() => { (window as any).pull = { x: -3, y: 6.6, z: 6.6 }; });
      await tab.waitToSee("the tilt to the right", s => s.players[0]!.x > 0.9);
      noErrors([tab]);
    } finally {
      await tab.close();
    }
  }].map(run => run()));
}

/** As many as fit, on two teams, and one more who is told that the room is full. */
async function fullRoom(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const small = { viewport: { width: 480, height: 320 } };
    const link = await party(tabs, small, PHONE, small, small, small, small, small, small);
    const extra = await Tab.open(link, GPU, small);
    try {
      await extra.waitForPanel(/room is full/, 40_000);
    } finally {
      await extra.close();
    }
    const phone = tabs[1]!;
    assert.equal(await phone.page.locator("#people .badge").count(), 8);
    await fits(phone, "cards for eight", "#title, #clock, #mute, #people, .card, #vote #room");
    if (shot("eight")) await phone.picture(shot("eight-cards") as string);
    await Promise.all(tabs.map((tab, i) => i === 1 ? tap(tab, MARBLE) : vote(tab, MARBLE)));
    await Promise.all(tabs.map(tab => playing(tab, MARBLE)));
    await Promise.all(tabs.map(tab => tab.waitToSee("two teams of four", s => s.players.map(player => player.job).join() === "1,2,1,2,1,2,1,2")));
    await phone.page.waitForTimeout(500);
    await fits(phone, "a round for eight", "#back, #goal, #score, #notice, #pad, #center, #mine, .team");
    if (shot("eight")) await Promise.all([phone.picture(shot("eight-phone") as string), tabs[0]!.picture(shot("eight-computer") as string)]);
    // Half of them have to want it.
    await Promise.all(tabs.slice(0, 3).map(tab => tab.page.locator("#back").click()));
    await phone.page.getByRole("button", { name: "Back to games 3/4" }).waitFor();
    await phone.page.waitForTimeout(500);
    assert.equal((await phone.see()).phase, "play");
    await tabs[3]!.page.locator("#back").click();
    await Promise.all(tabs.map(cards));
    noErrors(tabs);
  } finally {
    await closeAll(tabs);
  }
}

/** An iPhone asks when it votes for a tilt game. One that didn't vote gets a button. A computer never reads of tilting. */
async function asked(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const link = await party(tabs, undefined), computer = tabs[0]!;
    const phone = await Tab.open(link, GPU, PHONE, () => {
      Object.assign(DeviceOrientationEvent, { requestPermission: async () => { (window as any).asks = ((window as any).asks ?? 0) + Number(navigator.userActivation.isActive);
        window.dispatchEvent(new Event("blur")); // the question takes the focus, and not every phone says that it is back
        return "granted";
      } });
    }, asIphone);
    tabs.push(phone);
    await inRoom(phone);
    await phone.waitToSee("both", s => s.players.length === 2);
    const quiet = async () => assert.doesNotMatch((await words(computer)).replaceAll(/Tilt the board together/g, ""), /tilt|phone/i, "a computer reads of tilting");
    await quiet();
    await phone.hold(HELD, 0);
    await vote(computer, MARBLE);
    // Only the computer votes, so the count goes on to its end.
    await playing(phone, MARBLE);
    await quiet();
    assert.equal(await phone.page.evaluate(() => (window as any).asks), undefined, "the phone was asked without a tap");
    const allow = phone.page.getByRole("button", { name: "Tap to use tilt" });
    await allow.waitFor();
    assert.match(await words(phone), /asks before it lets the game/);
    if (shot("ask")) await phone.picture(shot("tilt-ask") as string);
    await allow.tap();
    await phone.page.getByRole("button", { name: "Center" }).waitFor();
    assert.equal(await phone.page.evaluate(() => (window as any).asks), 1);
    assert(!await allow.isVisible());
    assert.match(await hint(phone), /Tilt forward and back/);
    await phone.hold(HELD - 20, 0);
    await computer.waitToSee("the phone tilted forward", s => s.players[1]!.y > 0.95);
    // As it has been held for a moment is level.
    await phone.page.waitForTimeout(1500);
    await phone.page.getByRole("button", { name: "Center" }).tap();
    await computer.waitToSee("the phone level again", s => s.players[1]!.y === 0);

    // The same lean on its side, once the screen has turned.
    await phone.turn(true);
    await phone.hold(0, -HELD + 20); // its left side is down now, and the top of the screen is raised as before
    await phone.page.waitForTimeout(500);
    assert(Math.abs((await phone.asks()).y) < 0.1, `turned, it asks for ${JSON.stringify(await phone.asks())}`);
    await phone.hold(0, -HELD + 40);
    await computer.waitToSee("the turned phone tilted forward", s => s.players[1]!.y > 0.95);
    noErrors(tabs);
  } finally {
    await closeAll(tabs);
  }
}

/** Nothing stays held when the player can't mean it any more. */
async function lettingGo(): Promise<void> {
  const tab = await Tab.open(url, GPU, PHONE);
  try {
    await tab.waitForPanel(START);
    await tap(tab, MARBLE);
    await playing(tab, MARBLE);
    await tab.page.locator("#notice").waitFor(); // no tilt in the way
    const nothing = { x: 0, y: 0, left: false, right: false };
    // The page hears a moment later that the screen has turned.
    const still = (why: string) => until(async () => isDeepStrictEqual(await tab.asks(), nothing), 1000, async () => `nothing held: ${why}, ${JSON.stringify(await tab.asks())}`);
    for (const [why, leave] of [
      ["a cancelled touch", () => tab.cancelTouch()],
      ["leaving the window", () => tab.page.evaluate(() => { window.dispatchEvent(new Event("blur")); })],
      ["hiding the page", () => tab.page.evaluate(() => { window.dispatchEvent(new Event("pagehide")); })],
      ["turning the phone", () => tab.turn(true)],
      ["the end of the round", async () => { await tab.touch({ id: 1, x: 150, y: 200 }); await tab.page.evaluate(() => window.game.sim.entities(window.game.Player)[0]!.askBack(true)); await cards(tab); }],
    ] as const) {
      await tab.touch();
      await tab.touch({ id: 1, x: 100, y: 200 });
      await tab.touch({ id: 1, x: 10, y: 140 });
      const held = await tab.asks();
      assert(held.x === -1 && held.y > 0.5 && held.left, `before ${why}: ${JSON.stringify(held)}`);
      await leave();
      await still(`${why} leaves a control held`);
    }
    noErrors([tab]);
  } finally {
    await tab.close();
  }
}

/** A player loses the connection mid-round, and comes back to the same room as a new player, or is told why not. */
async function cutOff(): Promise<void> {
  const tab = await Tab.open(url);
  try {
    await tab.waitForPanel(START);
    await openRoom(tab);
    await vote(tab, MARBLE);
    const { room } = await playing(tab, MARBLE);
    await tab.page.waitForTimeout(500);

    // The page freezes and a key is let go meanwhile, so the relay holds the key longer than the page did.
    await tab.page.keyboard.down("KeyD");
    await tab.page.waitForTimeout(500);
    await tab.page.evaluate(() => {
      const end = performance.now() + 700;
      while (performance.now() < end);
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD" }));
    });
    const summary = await waitForLog("a correction", line => line.type === "summary" && line.room === room && line.corrections > 0);
    assert(summary.type === "summary");
    console.log(`  a freeze moved the ball ${summary.furthest} units from where the page had guessed it`);
    assert(summary.furthest > 0.02 && summary.furthest < 3, `the correction is ${summary.furthest}`);
    await tab.page.keyboard.up("KeyD");
    // For a moment: the page comes back by itself.
    await tab.disconnect();
    await tab.waitForPanel(/Going back to the room/);
    await tab.reconnect();
    await inRoom(tab);
    await tab.waitToSee("the same room", s => s.room === room && s.players.length === 1);
    await waitForLog("the room again", line => line.type === "room_rejoined" && line.room === room);
    // For longer: the player is told.
    await tab.disconnect();
    await tab.waitForPanel(/Couldn't reach the server/, 40_000);
    assert(await tab.page.getByRole("button", { name: "Try again" }).isVisible(), "the round covers what went wrong");
    if (shot("lost")) await tab.picture(shot("connection-lost") as string);
    await tab.reconnect();
    await tab.press("Try again");
    await inRoom(tab);
    await tab.waitToSee("the same room again", s => s.room === room && s.players.length === 1);
    await waitForLog("the room lost", line => line.type === "room_lost" && line.room === room);
  } finally {
    await tab.close();
  }
}

/** Gives a page the phone's list of apps, which headless Chromium hasn't. `shared` has what was sent, and whether it was in a tap. */
const canShare = () => {
  Object.assign(navigator, { share: async (what: ShareData) => { (window as any).shared = { ...what, tapped: navigator.userActivation.isActive }; } });
};

/** A phone sends its link before the room is open, and whoever follows it, however early, lands with the first player. */
async function sharing(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const phone = await Tab.open(url, GPU, PHONE, canShare);
    tabs.push(phone);
    await phone.waitForPanel(START);
    assert.equal(new URL(phone.page.url()).search, "", "there is a room before anybody wants one");
    assert.equal((await phone.see()).room, "");
    assert.equal(await phone.page.locator("#room button").first().innerText(), "Share");
    await phone.page.getByRole("button", { name: "Share", exact: true }).tap();
    const shared = await phone.page.evaluate(() => (window as any).shared) as ShareData & { tapped: boolean };
    assert(shared.tapped, "the phone only shares in a tap");
    assert.match(shared.url!, /\?join=[A-Z2-9]{6}$/);
    await tap(phone, ENGINES); // while the room opens
    const friend = await Tab.open(shared.url!, GPU);
    tabs.push(friend);
    await Promise.all(tabs.map(inRoom));
    const [one, two] = await Promise.all(tabs.map(tab => tab.waitToSee("both", s => s.players.length === 2))) as [Seen, Seen];
    assert.equal(one.room, new URL(shared.url!).searchParams.get("join"));
    assert.equal(two.room, one.room);
    await Promise.all(tabs.map(tab => playing(tab, ENGINES))); // the vote came along
    await waitForLog("the room", line => line.type === "room_opened" && line.room === one.room);

    // Coming back from the other app without a connection, the page finds its room again before it is looked at for long.
    noErrors(tabs);
    await phone.page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => (window as any).behind });
      (window as any).behind = true;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await phone.disconnect();
    await phone.waitForPanel(/Going back to the room/);
    await phone.page.waitForTimeout(1500);
    assert(!logged().some(line => line.type === "room_failed" && line.room === one.room), "the page tried behind the other app");
    await phone.reconnect();
    await phone.page.evaluate(() => { (window as any).behind = false; document.dispatchEvent(new Event("visibilitychange")); });
    await inRoom(phone);
    await phone.waitToSee("the same room", s => s.room === one.room);
  } finally {
    await closeAll(tabs);
  }
}

/** Two friends follow a link whose room is gone, at once, and are in one new room with the same link. A broken link has no room. */
async function oldLink(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const code = newCode(), link = `${url}?join=${code}`;
    tabs.push(...await Promise.all([Tab.open(link), Tab.open(link, GPU, PHONE)]));
    await Promise.all(tabs.map(inRoom));
    await Promise.all(tabs.map(tab => tab.waitToSee("both in the room of the link", s => s.room === code && s.players.length === 2)));
    const told = await Promise.all(tabs.map(async tab => /this is a new one/.test(await tab.panel())));
    assert.equal(told.filter(Boolean).length, 1, "the one who opened the room is told, and the other found it open");
    const [first] = tabs as [Tab];
    await first.page.goto(`${url}?join=K7QF`);
    await first.waitForPanel(/That link isn't complete/);
    assert.match(await first.panel(), START);
    assert.equal(new URL(first.page.url()).search, "");
  } finally {
    await closeAll(tabs);
  }
}

/** The first of the player's languages that the game has, and English if it has none. */
async function languages(): Promise<void> {
  const tab = await Tab.open("about:blank");
  try {
    for (const [read, words] of [[["pt-BR", "en"], ptBR], [["pt"], ptBR], [["es-AR", "pt-BR", "en-US"], ptBR], [["en-GB", "pt-BR"], en], [["fr-FR"], en]] as const) {
      const context = await tab.page.context().browser()!.newContext();
      const page = await context.newPage();
      await page.addInitScript(read => Object.defineProperty(Navigator.prototype, "languages", { get: () => read }), [...read]);
      await page.goto(url);
      await page.locator("#title").filter({ hasText: words.vote.title }).waitFor({ timeout: 20_000 });
      assert.equal(await page.evaluate(() => document.documentElement.lang), words === ptBR ? "pt-BR" : "en");
      assert.match(await page.locator("body").innerText(), new RegExp(words.marble.name));
      await context.close();
    }
  } finally {
    await tab.close();
  }
}

/** While there are fewer games, copies of their cards stand in for six. Returns how many were there. */
const sixCards = (tab: Tab) => tab.page.evaluate(() => {
  const list = document.querySelector("#cards")!, all = [...list.children];
  for (let i = 0; list.children.length < 6; i++) list.append(Object.assign(all[i]!.cloneNode(true), { ariaPressed: "true" }));
  return all.length;
});

/** Fails unless each card can be seen whole, with its picture and words, if need be after scrolling a list that says it has more. */
async function cardsFit(tab: Tab, name: string): Promise<void> {
  const wrong = await tab.page.evaluate(() => {
    const list = document.querySelector("#cards")!, wrong: string[] = [], box = (e: Element) => e.getBoundingClientRect();
    const inside = (a: DOMRect, b: DOMRect, by: number) => a.left >= b.left - by && a.top >= b.top - by && a.right <= b.right + by && a.bottom <= b.bottom + by;
    list.scrollTop = 0;
    const hides = [...list.children].some(card => box(card).bottom > box(list).bottom + 0.5);
    if (hides && (!list.classList.contains("scrolls") || document.querySelector<HTMLElement>("#more")!.hidden)) wrong.push("there are more cards, and nothing says so");
    for (const card of list.children) {
      const called = card.querySelector("b")!.textContent, words = card.querySelector(".words")!;
      card.scrollIntoView({ block: "nearest" });
      if (!inside(box(card), box(list), 0.5)) wrong.push(`${called} can't be scrolled into sight`);
      if (box(card.querySelector(".window")!).height < 50) wrong.push(`${called} has hardly a picture`);
      for (const part of [card.querySelector(".window")!, words]) if (!inside(box(part), box(card), 1)) wrong.push(`${called} is smaller than what is in it`);
      for (const text of words.children) {
        const range = document.createRange();
        range.selectNodeContents(text);
        if (text.textContent && !inside(box(range as unknown as Element), box(words), 0.5)) wrong.push(`${called}: "${text.textContent}" is cut off`);
        if (parseFloat(getComputedStyle(text).fontSize) < 13) wrong.push(`${called}: "${text.textContent}" is too small`);
      }
    }
    list.scrollTop = 0;
    return wrong;
  });
  assert.deepEqual(wrong, [], name);
}

/** Fails unless everything that `selector` finds is on the screen, large enough, and covers nothing else. What a list that
 * scrolls hides doesn't count: see `cardsFit`. */
async function fits(tab: Tab, name: string, selector: string): Promise<void> {
  const { width, height } = tab.page.viewportSize()!;
  const boxes = await tab.page.locator(selector).evaluateAll(all => all.filter(e => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).position === "fixed").map(e => {
    const { left, top, right, bottom } = e.getBoundingClientRect(), list = e.closest(".scrolls")?.getBoundingClientRect();
    const from = Math.max(top, list?.top ?? top), to = Math.min(bottom, list?.bottom ?? bottom);
    return { what: e.id || (e as HTMLElement).innerText.replaceAll("\n", " "), button: e.tagName === "BUTTON" && from === top && to === bottom, left, top: from, right, bottom: to };
  }).filter(({ top, bottom }) => bottom > top));
  assert(boxes.length > 2);
  for (const box of boxes) {
    assert(box.left >= 0 && box.top >= 0 && box.right <= width + 0.5 && box.bottom <= height + 0.5, `${name}: ${box.what} is off the screen`);
    if (box.button) assert(box.right - box.left >= 44 && box.bottom - box.top >= 43.5, `${name}: ${box.what} is too small`);
    for (const other of boxes) {
      assert(box === other || box.right <= other.left + 0.5 || other.right <= box.left + 0.5 || box.bottom <= other.top + 0.5 || other.bottom <= box.top + 0.5,
        `${name}: ${box.what} covers ${other.what}`);
    }
  }
}

/** At each size everything is on the screen, large enough, and covers nothing else. */
async function layout(phone: boolean, t: Words = en): Promise<void> {
  const language = t === en ? "" : "-pt";
  const tab = await Tab.open(url, GPU, { ...(phone ? PHONE : { viewport: { width: 1280, height: 800 } }), locale: t === en ? "en-US" : "pt-BR" }, phone ? canShare : undefined);
  const inVote = "#title, #clock, #mute, #people, .card, #vote #room", inRound = "#back, #goal, #score, #notice, #pad, #press, #center, #allow, #mine, .team";
  async function check(state: string, selector: string): Promise<void> {
    const inCards = selector === inVote;
    if (!phone) {
      if (inCards) await resize(960, 600, state, selector);
      return resize(1280, 800, state, selector);
    }
    if (inCards) await resize(320, 568, state, selector);
    await resize(360, 740, state, selector);
    await tab.turn(true);
    await tab.page.waitForTimeout(300);
    await checkSize(state, selector, 740, 360);
    await tab.turn(false);
    await tab.page.waitForTimeout(300);
  }
  async function resize(width: number, height: number, state: string, selector: string): Promise<void> {
    await tab.page.setViewportSize({ width, height });
    await tab.page.waitForTimeout(300);
    await checkSize(state, selector, width, height);
  }
  async function checkSize(state: string, selector: string, width: number, height: number): Promise<void> {
    const name = `${state}${language}-${width}x${height}`;
    const colors = await tab.picture(shot(name) as string | undefined);
    // Behind the cards there is little to see.
    assert(colors > (selector === inVote ? 10 : 300), `${name}: the canvas has only ${colors} colors`);
    await fits(tab, name, selector);
    if (selector === inVote) await cardsFit(tab, name);
  }
  try {
    await tab.waitForPanel(new RegExp(t.room.start.replace("?", "\\?")));
    assert.equal(await tab.page.title(), t.title);
    await check("cards-alone", inVote);
    const few = await sixCards(tab);
    await check("cards-six", inVote);
    await tab.page.locator(".card").evaluateAll((all, few) => all.slice(few).forEach(copy => copy.remove()), few);
    await tab.press(phone ? t.room.share : t.room.copy);
    await tab.waitForPanel(new RegExp(t.room.count(1, 8)), 60_000);
    forgetTries(tab);
    await check("cards-room", inVote);
    await tab.press(t.room.copy);
    await until(async () => { const says = await tab.panel(); return says.includes(t.room.copied) || says.includes(t.room.selected); }, 5000, async () => "the link to be copied");
    if (phone) await tab.hold(HELD, 0);
    for (const { id: game, key } of GAMES) {
      await vote(tab, game);
      if (game === MARBLE) {
        await tab.waitToSee("the countdown", s => s.left > 0);
        await checkSize("cards-countdown", inVote, phone ? 360 : 1280, phone ? 740 : 800); // no time for other sizes
      }
      await playing(tab, game);
      await tab.page.waitForTimeout(600);
      await check(key, inRound);
      await tab.press(t.round.back);
      await cards(tab);
    }
    noErrors([tab]);
    await tab.disconnect();
    await tab.waitForPanel(new RegExp(t.trouble.unreachable.slice(0, 30)), 40_000);
    await check("cards-lost", inVote);
  } finally {
    await tab.close();
  }
}

/** A browser without WebGPU draws with WebGL 2, and a card whose picture doesn't load shows the game itself. */
async function webgl(): Promise<void> {
  const tab = await Tab.open(url, GPU, undefined,
    () => { Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined }); });
  try {
    // Headless Chromium starts its graphics process again in its first second or two, and WebGL pages lose the graphics card then.
    await tab.page.waitForTimeout(3000);
    tab.errors.length = 0;
    await tab.page.route("**/*.webp", route => route.abort());
    await tab.page.reload();
    await tab.waitForPanel(START);
    assert.match(await tab.page.evaluate(() => window.game.stage.graphics), /^WebGL 2/);
    await until(async () => await tab.page.locator(".card img").count() === 0, 5000, async () => "the pictures to go");
    assert(await tab.picture(shot("no-pictures") as string | undefined) > 300, "a card without its picture shows nothing");
    const few = await sixCards(tab);
    await tab.page.waitForTimeout(300);
    await fits(tab, "no pictures", "#title, #mute, .card, #vote #room");
    await cardsFit(tab, "no pictures");
    await tab.page.locator(".card").evaluateAll((all, few) => all.slice(few).forEach(copy => copy.remove()), few);
    tab.errors.length = 0; // Chromium's own words about the pictures
    await vote(tab, MARBLE);
    await playing(tab, MARBLE);
    await tab.page.waitForTimeout(300);
    assert(await tab.picture(shot("webgl-marble") as string | undefined) > 300);
    noErrors([tab]);
  } finally {
    await tab.close();
  }
}

/** The files of games' drawings that the page has loaded. */
const drawings = (tab: Tab) => tab.page.evaluate(() => performance.getEntriesByType("resource").flatMap(({ name }) => /games\/(\w+)-view\.ts/.exec(name)?.[1] ?? []));

/** Until the cards are there the player sees no game, and one is only loaded once somebody votes for it. */
async function start(): Promise<void> {
  const tab = await Tab.open(`${url}?webgl`, GPU, PHONE);
  try {
    await tab.page.waitForTimeout(3000); // see webgl()
    // Only what is drawn behind the cards counts, so they can't be seen.
    const hide = () => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("#vote { opacity: 0 }");
      document.adoptedStyleSheets = [sheet];
    };
    await tab.page.evaluate(hide); // the first pictures are of the page before
    await tab.page.addInitScript(hide);
    await tab.page.waitForTimeout(300);
    const frames = await tab.watch(async () => {
      await tab.page.reload();
      await tab.waitForPanel(START);
      await tab.page.waitForTimeout(500);
    });
    assert(frames.length > 3, `only ${frames.length} pictures of the start`);
    // Everything there is dark blue, and each game has something warmer.
    const warm = await tab.page.evaluate(all => Promise.all(all.map(async data => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), { width, height } = image;
      const copy = new OffscreenCanvas(width, height).getContext("2d")!;
      copy.drawImage(image, 0, 0);
      const { data: dots } = copy.getImageData(0, 0, width, height);
      let found = 0;
      for (let i = 0; i < dots.length; i += 4) if (dots[i]! > dots[i + 2]! + 20) found++;
      return found;
    })), frames);
    assert(warm.every(dots => dots === 0), `a game flashes up at the start: ${warm}`);
    assert.deepEqual(await drawings(tab), [], "drawings loaded before a vote");

    tab.errors.length = 0;
    await vote(tab, MARBLE);
    await until(async () => isDeepStrictEqual(await drawings(tab), ["marble"]), 5000, async () => `only the marble, not ${await drawings(tab)}`);
    await playing(tab, MARBLE);
    assert(!await tab.page.locator("#loading").isVisible(), "still loading as the round starts");
    assert(await tab.picture() > 300);
    noErrors([tab]);
  } finally {
    await tab.close();
  }
}

/** Someone who joins in the middle of a round waits for its drawing, and is told if it doesn't come. */
async function lateDrawing(): Promise<void> {
  const tabs: Tab[] = [];
  try {
    const link = await party(tabs, undefined), [first] = tabs as [Tab];
    await vote(first, ENGINES);
    await playing(first, ENGINES);
    const late = await Tab.open("about:blank", GPU, PHONE);
    tabs.push(late);
    let answer: () => void = () => {};
    await late.page.route("**/engines-view.ts*", async route => { await new Promise<void>(done => { answer = done; }); await route.continue(); });
    await late.page.goto(link);
    await playing(late, ENGINES);
    await late.page.getByText("Getting the game ready…").waitFor();
    if (shot("loading")) await late.picture(shot("loading") as string);
    answer();
    await late.page.locator("#loading").waitFor({ state: "hidden" });
    await late.page.waitForTimeout(300);
    assert(await late.picture() > 300);
    noErrors(tabs);

    await late.page.unroute("**/engines-view.ts*");
    await late.page.route("**/engines-view.ts*", route => route.abort());
    await late.page.reload();
    await late.page.getByText("Couldn't load this game. Check your internet connection, then reload.").waitFor({ timeout: 40_000 });
    await first.waitToSee("the late player gone", s => s.players.length === 1, 40_000);
  } finally {
    await Promise.all(tabs.map(tab => tab.close()));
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
    await tab.waitForPanel(START);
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
/** Each check, and how many browsers it opens at once. The long ones are first. */
const checks: Record<string, readonly [browsers: number, check: () => Promise<void>]> = {
  ...Object.fromEntries(GAMES.map(({ id, key }) => [`${key}, played through`, [2, () => throughout(id)] as const])),
  "players who come and go": [3, comeAndGo],
  "alone on a phone": [1, alone],
  "a phone that has to ask for tilt": [2, asked],
  "a phone without tilt": [3, tilting],
  "every screen on a phone, upright and on its side": [1, () => layout(true)],
  "every screen on a computer": [1, () => layout(false)],
  "a full room": [9, fullRoom],
  "a stuck tilt sensor, and the other one": [3, stuckTilt],
  "a tie": [2, tie],
  "a connection lost mid-round": [1, cutOff],
  "letting go": [1, lettingGo],
  "no WebGPU and no pictures": [1, webgl],
  "a clean start": [1, start],
  "a drawing that comes late": [2, lateDrawing],
  "a tunnel that drops": [2, tunnel],
  "the log is guarded": [0, guarded],
  "every screen on a phone, in Portuguese": [1, () => layout(true, ptBR)],
  "sharing from a phone": [2, sharing],
  "a link to a room that ended": [2, oldLink],
  "the player's language": [1, languages],
  "no way to the relay": [1, offline],
  "no graphics card": [1, () => covered(/neither WebGPU nor WebGL 2/, ["--disable-gpu", "--disable-software-rasterizer", "--disable-webgl", "--disable-3d-apis"])],
};
/** More browsers than this at once slow each other down. */
const MOST_BROWSERS = 10;

const only = process.argv[2]; // a regular expression
let failures = 0, open = 0;
const waiting = Object.entries(checks).filter(([name]) => !only || new RegExp(only).test(name));
const began = performance.now();
await new Promise<void>(done => {
  function next(): void {
    if (!waiting.length && !open) return done();
    for (let i = 0; i < waiting.length;) {
      const [name, [browsers, check]] = waiting[i]!;
      if (open && open + browsers > MOST_BROWSERS) { i++; continue; }
      waiting.splice(i, 1);
      // At least one, so that a check without a browser is waited for as well.
      const took = Math.max(1, browsers), started = performance.now();
      open += took;
      void check().then(() => console.log(`ok    ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`), e => {
        failures++;
        console.error(`FAIL  ${name}\n`, e);
      }).finally(() => { open -= took; next(); });
    }
  }
  next();
});
console.log(`${failures ? `${failures} failed` : "all passed"} in ${((performance.now() - began) / 1000).toFixed(0)} s`);
await server.close();
await rm(logs, { recursive: true });
process.exit(failures ? 1 : 0);
