import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe as inWords, readBatch, readLine, type Line } from "../../devlog/events.ts";
import { sessionLog } from "../../devlog/server.ts";
import { timeline } from "../../devlog/timeline.ts";

const PAGE = "0123abcd";
const NOW = Date.UTC(2026, 11, 30, 12);
const batch = (events: unknown[] = [{ n: 1, at: NOW, type: "hidden" }], more = {}) =>
  JSON.stringify({ page: PAGE, sent: NOW, failed: 0, dropped: 0, events, ...more });
const one = (event: object) => batch([{ n: 1, at: NOW, ...event }]);

let folder: string, server: Server, address: { host: string; port: number }, now: number, printed: string[];

async function serve(maxBytes?: number): Promise<void> {
  const answer = sessionLog({ folder, print: line => printed.push(line), now: () => now, ...(maxBytes ? { maxBytes } : {}) });
  server = createServer((req, res) => void answer(req, res));
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  address = { host: "127.0.0.1", port: (server.address() as AddressInfo).port };
}
beforeEach(async () => {
  folder = join(mkdtempSync(join(tmpdir(), "log-test-")), "logs");
  now = NOW;
  printed = [];
  await serve();
});
afterEach(() => {
  server.close();
  rmSync(join(folder, ".."), { recursive: true });
});

function send(body: string, { method = "POST", ...headers }: Record<string, string> = {}): Promise<number> {
  return new Promise((done, fail) => {
    const origin = `http://${address.host}:${address.port}`;
    const req = request({ ...address, method, headers: { "Content-Type": "application/json", Origin: origin, ...headers } }, res => {
      res.resume();
      done(res.statusCode!);
    });
    req.on("error", fail);
    req.end(body);
  });
}
const written = () => existsSync(folder) ? readdirSync(folder).map(name => readFileSync(join(folder, name), "utf8")).join("") : "";

test("an event is written with the time it happened, by the server's clock", async () => {
  now = NOW + 3_600_000; // the page's clock is an hour behind
  expect(await send(batch([{ n: 1, at: NOW - 20_000, type: "server_lost" }, { n: 2, at: NOW, type: "server_back", seconds: 20 }], { failed: 7, dropped: 2 }))).toBe(204);
  const lines = written().trim().split("\n").map(line => JSON.parse(line));
  expect(lines.map(({ type, time }) => [type, time])).toEqual([
    ["server_started", "2026-12-30T12:00:00.000Z"],
    ["server_lost", "2026-12-30T12:59:40.000Z"],
    ["server_back", "2026-12-30T13:00:00.000Z"],
    ["gap", "2026-12-30T13:00:00.000Z"],
  ]);
  expect(lines[3]).toMatchObject({ failed: 7, dropped: 2 });
  expect(lines.every(line => readLine(JSON.stringify(line)))).toBe(true);
  expect(printed.join("\n")).toContain("lost the dev server");
});

test.each([
  ["not JSON", "{"],
  ["not an object", "[]"],
  ["null", "null"],
  ["no events", batch([])],
  ["too many events", batch(Array.from({ length: 41 }, (_, i) => ({ n: i + 1, at: NOW, type: "hidden" })))],
  ["an event that isn't an object", batch([null])],
  ["another type", one({ type: "shell" })],
  ["a type every object has", one({ type: "constructor" })],
  ["__proto__ as the type", one({ type: "__proto__" })],
  ["a type only the server writes", one({ type: "server_started" })],
  ["a field that isn't known", one({ type: "hidden", ip: "10.0.0.1" })],
  ["a __proto__ field", one({ type: "hidden" }).replace('"type"', '"__proto__":{"a":1},"type"')],
  ["a field on the batch that isn't known", batch(undefined, { file: "../../etc/passwd" })],
  ["a missing field", one({ type: "error" })],
  ["words that are too long", one({ type: "error", message: "a".repeat(301) })],
  ["words that aren't text", one({ type: "error", message: { toString: "a" } })],
  ["a room code that is a path", one({ type: "room_opened", room: "../../" })],
  ["a room code with a line after it", one({ type: "room_opened", room: "ABCDEF\n" })],
  ["a page id that is a path", batch(undefined, { page: "../../ab" })],
  ["a number that is text", one({ type: "player_left", player: "1", players: 1 })],
  ["a number out of range", one({ type: "player_left", player: 1, players: -1 })],
  ["a number JSON reads as Infinity", one({ type: "server_back", seconds: 1 }).replace('"seconds":1', '"seconds":1e999')],
  ["a browser that isn't on the list", one({ type: "opened", browser: "Mozilla/5.0", system: "Linux", width: 1, height: 1, ratio: 1, touch: false })],
  ["a time after it was sent", batch([{ n: 1, at: NOW + 1, type: "hidden" }])],
  ["a time days before", batch([{ n: 1, at: NOW - 2 * 86_400_000, type: "hidden" }])],
  ["one bad event among good ones", batch([{ n: 1, at: NOW, type: "hidden" }, { n: 2, at: NOW, type: "nope" }])],
])("%s is refused and not written", async (_, body) => {
  expect(readBatch(body)).toBeUndefined();
  expect(await send(body)).toBe(400);
  expect(written()).toBe("");
});

test("control characters, terminal escapes and reordering are taken out of words", async () => {
  const message = "\x1b[31mred\x1b[0m\x07 one\r\ntwo\u2028three \u202Eevil\u200B \x9b2J\x1b]0;title\x07 ação 🎮";
  expect(await send(one({ type: "error", message }))).toBe(204);
  const line = JSON.parse(written().trim().split("\n")[1]!);
  expect(line.message).toBe("red one two three evil 2J ]0;title ação 🎮");
  expect(printed.join("")).not.toMatch(/[\p{Cc}\u2028\u202E\u200B]/u);
});

test("only a small same-origin POST of JSON is taken, and nothing reads the log back", async () => {
  expect(await send("", { method: "GET" })).toBe(405);
  expect(await send(batch(), { method: "PUT" })).toBe(405);
  expect(await send(batch(), { Origin: "https://evil.example" })).toBe(403);
  expect(await send(batch(), { Origin: "null" })).toBe(403);
  expect(await send(batch(), { "Sec-Fetch-Site": "cross-site" })).toBe(403);
  expect(await send(batch(), { "Sec-Fetch-Site": "same-site" })).toBe(403);
  expect(await send(batch(), { "Content-Type": "text/plain" })).toBe(415);
  expect(await send(" ".repeat(16_385))).toBe(413);
  expect(written()).toBe("");
  expect(await send(batch(), { "Sec-Fetch-Site": "same-origin" })).toBe(204);
});

test("a page that sends too much is refused, others aren't, and it may go on later", async () => {
  const many = (page: string) => batch(Array.from({ length: 40 }, (_, i) => ({ n: i + 1, at: NOW, type: "hidden" })), { page });
  for (let i = 0; i < 3; i++) expect(await send(many(PAGE))).toBe(204);
  expect(await send(many(PAGE))).toBe(429);
  expect(await send(many("99999999"))).toBe(204);
  now += 60_000;
  expect(await send(many(PAGE))).toBe(204);
});

test("a stranger with a new page id each time is limited too", async () => {
  const answers = [];
  for (let i = 0; i < 40; i++) {
    const page = i.toString(16).padStart(8, "0");
    answers.push(await send(batch(Array.from({ length: 40 }, (_, n) => ({ n: n + 1, at: NOW, type: "hidden" })), { page })));
  }
  expect(answers.filter(status => status === 204).length).toBe(15);
  for (let i = 0; i < 100; i++) await send("{");
  expect(await send("{")).toBe(429);
});

test("the files together stay under their limit, and it is said once", async () => {
  server.close();
  mkdirSync(folder);
  writeFileSync(join(folder, "before.jsonl"), "x".repeat(900));
  await serve(1200);
  const answers = [];
  for (let i = 0; i < 10; i++) answers.push(await send(batch()));
  expect(answers[0]).toBe(204);
  expect(answers.at(-1)).toBe(507);
  expect(written().length).toBeLessThanOrEqual(1200);
  expect(printed.filter(line => line.includes("Nothing more is being recorded")).length).toBe(1);
});

const file = (...lines: (Line | string)[]) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${readdirSync(folder).length}.jsonl`), lines.map(line => `${typeof line === "string" ? line : JSON.stringify(line)}\n`).join(""));
};
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

test("the timeline says why it has nothing to show", () => {
  expect(timeline(folder).text).toStartWith("No log yet");
  file();
  expect(timeline(folder).text).toStartWith("The log is empty");
  file("nonsense");
  expect(timeline(folder).text).toMatch(/^The log has no line that can be read\.\nSkipped 1 malformed of 1 lines/);
  writeFileSync(join(folder, "..", "file"), "");
  expect(timeline(join(folder, "..", "file"))).toMatchObject({ ok: false, text: expect.stringContaining("can't be read") });
});

test("a file that can't be read is named, and isn't called empty", () => {
  file({ time: at(0), page: PAGE, n: 1, type: "hidden" });
  chmodSync(join(folder, "0.jsonl"), 0);
  const { text, ok } = timeline(folder);
  expect(ok).toBe(false);
  expect(text).toStartWith("The log is unreadable");
  expect(text).toContain("0.jsonl");
});

test("the timeline has the latest session in order, each event once, and how each page ended", () => {
  const opened = { type: "opened", browser: "Chrome", system: "Android", width: 1, height: 1, ratio: 1, touch: true } as const;
  file({ time: at(-3600), page: "aaaaaaaa", n: 1, type: "error", message: "yesterday's" });
  file(
    { time: at(3), page: PAGE, n: 2, type: "server_lost" },
    { time: at(0), page: PAGE, n: 1, ...opened },
    { time: at(1), page: "bbbbbbbb", n: 1, ...opened },
    { time: at(2), page: "bbbbbbbb", n: 2, type: "closed" },
    '{"time":"broken',
    { time: at(3), page: PAGE, n: 2, type: "server_lost" },
    { time: at(9), page: "cccccccc", n: 1, ...opened },
    { time: at(10), page: "cccccccc", n: 2, type: "server_back", seconds: 7, was: PAGE });
  const { text } = timeline(folder);
  expect(text).not.toContain("yesterday's");
  expect(text.match(/lost the dev server/g)?.length).toBe(1);
  expect(text.indexOf("page opened")).toBeLessThan(text.indexOf("lost the dev server"));
  expect(text).toMatch(/page 1 \(0123abcd.*loaded again as page 3/);
  expect(text).toMatch(/page 2 \(bbbbbbbb.*closed at/);
  expect(text).toMatch(/page 3 \(cccccccc.*never said it closed/);
  expect(text).toContain("Skipped 1 malformed of 8 lines");
});

test("what a summary couldn't measure isn't in its words", () => {
  const summary = { time: at(0), page: PAGE, n: 1, type: "summary", room: "ABCDEF", seconds: 5, fps: 60, worst: 17, corrections: 0, furthest: 0, corrected: 0 } as const;
  expect(inWords(summary)).toBe("60 fps, worst frame 17 ms, no corrections");
  expect(inWords({ ...summary, ping: 24, worstPing: 40 })).toContain("relay 24 ms (worst 40)");
});
