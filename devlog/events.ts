// What a page may report, how it is checked and how it reads. The page, the dev server and `bun run logs` share it.

import { en } from "../src/words/en.ts";

const PAGE_ID = /^[0-9a-f]{8}$/;
const ROOM_CODE = /^[A-Z0-9]{6}$/;

export interface Kind<T> { readonly check: (value: unknown) => T | undefined; readonly optional?: true }
type Optional<T> = Kind<T> & { readonly optional: true };

const optional = <T>(kind: Kind<T>): Optional<T> => ({ ...kind, optional: true });
const pattern = (shape: RegExp): Kind<string> => ({ check: v => typeof v === "string" && shape.test(v) ? v : undefined });
const number = (min: number, max: number): Kind<number> => ({ check: v => typeof v === "number" && v >= min && v <= max ? v : undefined });
const whole = (min: number, max: number): Kind<number> => ({ check: v => Number.isInteger(v) ? number(min, max).check(v) : undefined });
const flag: Kind<boolean> = { check: v => typeof v === "boolean" ? v : undefined };
const oneOf = <T extends string>(...words: T[]): Kind<T> => ({ check: v => words.find(word => word === v) });
const text = (length: number): Kind<string> => ({ check: v => typeof v === "string" && v.length <= length ? clean(v) : undefined });

/** Without what could move the cursor, color the terminal, start a line or reorder the text. */
export const clean = (words: string): string => words
  .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
  .replace(/[\s\p{Cc}\p{Cf}\p{Cs}]+/gu, " ")
  .trim();

export const BROWSERS = ["Chrome", "Edge", "Firefox", "Opera", "Safari", "Samsung Internet", "other"] as const;
export const SYSTEMS = ["Android", "ChromeOS", "iOS", "Linux", "macOS", "Windows", "other"] as const;
/** The longest reason or error message. */
export const MAX_WORDS = 300;
export const MAX_NAME = 80;

const room = pattern(ROOM_CODE);
const words = text(MAX_WORDS);
const player = whole(0, 1000);
const count = whole(0, 1e6);
/** A game's name or a player's job: plain words, so that adding a game changes nothing here. */
const plain = pattern(/^[A-Za-z][A-Za-z ]{0,59}$/);

/** Every event and its fields. The server refuses anything else. */
export const EVENTS = {
  opened: { browser: oneOf(...BROWSERS), system: oneOf(...SYSTEMS), width: whole(0, 1e5), height: whole(0, 1e5), ratio: number(0, 100), touch: flag },
  graphics: { adapter: text(MAX_NAME) },
  room_opened: { room },
  room_joined: { room, players: count },
  room_rejoined: { room, players: count },
  room_failed: { action: oneOf("open", "join"), room: optional(room), reason: words },
  room_lost: { room, reason: words },
  player_joined: { room: optional(room), player, players: count },
  player_left: { room: optional(room), player, players: count },
  voted: { game: plain },
  chosen: { game: plain, tie: flag },
  round_started: { game: plain, level: optional(count), players: count },
  role: { game: plain, role: plain },
  /** The players were set back, as by a fall or a crash. `nth` counts them in the round. */
  setback: { game: plain, nth: count },
  finished: { game: plain, seconds: number(0, 1e6) },
  back_to_games: { game: plain, asked: count },
  /** What the player holds the game with, when it changes. */
  control: { control: oneOf("tilt", "drag", "keys", "button") },
  tilt_problem: { problem: oneOf("refused", "failed", "silent", "still"), reason: optional(words) },
  error: { message: words },
  rejection: { message: words },
  fatal: { message: words },
  hidden: {},
  visible: {},
  closed: {},
  /** The page lost the dev server, which says nothing about the room: that goes through the relay. */
  server_lost: {},
  /** `was` is the page this one replaced: Vite loads the page again once the server is back. */
  server_back: { seconds: number(0, 1e9), was: optional(pattern(PAGE_ID)) },
  /** `worst` is a frame time, `ping` the round trip to the relay, both in milliseconds. Distances are in units,
   * and of the round's shared object. */
  summary: {
    room, seconds: number(0, 1e6), fps: number(0, 1e4), worst: number(0, 1e9),
    ping: optional(number(0, 1e6)), worstPing: optional(number(0, 1e6)),
    corrections: count, furthest: number(0, 1e9), corrected: number(0, 1e9),
  },
} satisfies Record<string, Record<string, Kind<unknown>>>;

type Events = typeof EVENTS;
export type EventType = keyof Events;
type Value<K> = K extends Kind<infer T> ? T : never;
type Required<F> = { [K in keyof F as F[K] extends Optional<unknown> ? never : K]: Value<F[K]> };
type Maybe<F> = { [K in keyof F as F[K] extends Optional<unknown> ? K : never]?: Value<F[K]> | undefined };
export type Fields<T extends EventType> = Required<Events[T]> & Maybe<Events[T]>;
export type Event = { [T in EventType]: { type: T } & Fields<T> }[EventType];

/** `n` counts a page's events, so one that was sent twice can be told. `at` is by the page's clock. */
export type Sent = Event & { n: number; at: number };
export interface Batch {
  page: string;
  /** The page's clock as it sends, since its clock can differ from the server's. */
  sent: number;
  /** Sends that failed and events thrown away since the last batch that arrived. */
  failed: number;
  dropped: number;
  events: Sent[];
}

/** A line of the log. `time` is by the server's clock. The server writes the last two kinds itself. */
export type Line = { time: string; page: string } & (
  | Event & { n: number }
  | { type: "gap"; failed: number; dropped: number }
  | { type: "server_started" });

export const MAX_BODY = 16_384;
export const MAX_EVENTS = 40;
const DAY = 86_400_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The fields of `raw`, or nothing if one is missing, wrong or not in `kinds`. */
function fields(raw: Record<string, unknown>, kinds: Record<string, Kind<unknown>>): Record<string, unknown> | undefined {
  if (Object.keys(raw).some(name => !Object.hasOwn(kinds, name))) return;
  const checked: Record<string, unknown> = {};
  for (const [name, kind] of Object.entries(kinds)) {
    if (kind.optional && raw[name] === undefined) continue;
    const value = kind.check(raw[name]);
    if (value === undefined) return;
    checked[name] = value;
  }
  return checked;
}

function event(raw: Record<string, unknown>, more: Record<string, Kind<unknown>>): Record<string, unknown> | undefined {
  const { type, ...rest } = raw;
  if (typeof type !== "string" || !Object.hasOwn(EVENTS, type)) return;
  const checked = fields(rest, { ...more, ...EVENTS[type as EventType] });
  return checked && { type, ...checked };
}

const anyTime = number(0, 8e15); // the most a Date takes
const nth = whole(1, 1e9);

/** The batch in a request's body, or nothing if any part of it isn't as it should be. */
export function readBatch(body: string): Batch | undefined {
  const raw = parse(body);
  if (!isRecord(raw)) return;
  const { events, ...rest } = raw;
  const batch = fields(rest, { page: pattern(PAGE_ID), sent: anyTime, failed: count, dropped: count });
  if (!batch || !Array.isArray(events) || events.length === 0 || events.length > MAX_EVENTS) return;
  const sent = batch.sent as number;
  const at = number(Math.max(0, sent - DAY), sent);
  const checked = events.map(one => isRecord(one) ? event(one, { n: nth, at }) : undefined);
  if (checked.includes(undefined)) return;
  return { ...batch, events: checked } as unknown as Batch;
}

const SERVER_LINES: Record<string, Record<string, Kind<unknown>>> = { gap: { failed: count, dropped: count }, server_started: {} };
const LINE = {
  time: { check: (v: unknown) => typeof v === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined },
  page: pattern(/^([0-9a-f]{8})?$/),
};

/** A line of a log file, or nothing if it is malformed. */
export function readLine(line: string): Line | undefined {
  const raw = parse(line);
  if (!isRecord(raw)) return;
  const { type, ...rest } = raw;
  if (typeof type === "string" && Object.hasOwn(SERVER_LINES, type)) {
    const checked = fields(rest, { ...LINE, ...SERVER_LINES[type] });
    return checked && { type, ...checked } as unknown as Line;
  }
  return event(raw, { ...LINE, n: nth }) as Line | undefined;
}

function parse(json: string): unknown {
  try { return JSON.parse(json); } catch { return undefined; }
}

const times = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const near = (n: number) => String(Math.round(n * 100) / 100);

const CONTROLS = { tilt: "tilt", drag: "a drag on the screen", keys: "the keyboard", button: "a finger or mouse button held down" };
const TILT = { refused: "it wasn't allowed", failed: "asking for it failed", silent: "allowed, but no readings came", still: "the readings stopped changing" };
/** A game's own words for its setbacks, as in "2 falls". An old log can have a game that is gone. */
function setbacks(game: string, nth: number): string {
  for (const words of Object.values(en)) if (typeof words === "object" && "summary" in words && words.name === game) return words.summary(nth);
  return `setback number ${nth}`;
}

/** The event in words. */
export function describe(e: Line): string {
  switch (e.type) {
    case "opened": return `page opened: ${e.browser} on ${e.system}, ${e.width}x${e.height} at ${near(e.ratio)}x, ${e.touch ? "touch" : "no touch"}`;
    case "graphics": return `graphics: ${e.adapter || "the browser doesn't say"}`;
    case "room_opened": return `opened room ${e.room}`;
    case "room_joined": return `joined room ${e.room}, ${times(e.players, "player")} there`;
    case "room_rejoined": return `came back to room ${e.room}, ${times(e.players, "player")} there`;
    case "room_failed": return `couldn't ${e.action} ${e.room ? `room ${e.room}` : "a room"}: ${e.reason}`;
    case "room_lost": return `lost room ${e.room}: ${e.reason}`;
    case "player_joined": return `saw player ${e.player} join, ${times(e.players, "player")} there`;
    case "player_left": return `saw player ${e.player} leave, ${times(e.players, "player")} there`;
    case "voted": return `voted for ${e.game}`;
    case "chosen": return `THE VOTE: ${e.game}${e.tie ? ", by tiebreak" : ""}`;
    case "round_started": return `ROUND of ${e.game} started${e.level === undefined ? "" : ` at level ${e.level}`}, ${times(e.players, "player")}`;
    case "role": return `has ${e.role} in ${e.game}`;
    case "setback": return `${e.game}: ${setbacks(e.game, e.nth)}`;
    case "finished": return `ROUND of ${e.game} finished in ${near(e.seconds)} s`;
    case "back_to_games": return `ROUND of ${e.game} ended: ${times(e.asked, "player")} asked to go back`;
    case "control": return `plays with ${CONTROLS[e.control]}`;
    case "tilt_problem": return `no tilt: ${TILT[e.problem]}${e.reason ? ` (${e.reason})` : ""}`;
    case "error": return `ERROR ${e.message}`;
    case "rejection": return `ERROR in a promise: ${e.message}`;
    case "fatal": return `GAME STOPPED: ${e.message}`;
    case "hidden": return "page hidden";
    case "visible": return "page visible";
    case "closed": return "page closed or left";
    case "server_lost": return "lost the dev server (the page is still open)";
    case "server_back": return `reached the dev server again after ${near(e.seconds)} s${e.was ? `, loaded again (it was page ${e.was})` : ""}`;
    case "summary": return `${near(e.fps)} fps, worst frame ${near(e.worst)} ms, `
      + (e.ping === undefined ? "" : `relay ${near(e.ping)} ms${e.worstPing === undefined ? "" : ` (worst ${near(e.worstPing)})`}, `)
      + (e.corrections ? `shared object corrected ${times(e.corrections, "time")}, ${near(e.corrected)} units in all, furthest ${near(e.furthest)}` : "no corrections");
    case "gap": return `log gap: ${times(e.failed, "failed send")}, ${times(e.dropped, "event")} thrown away`;
    case "server_started": return "dev server started";
  }
}
