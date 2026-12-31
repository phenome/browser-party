// The page's side of the log, on the dev server only. Nothing here may throw into the game or wait for the server.
import { Session, type Simulation } from "@purrnet/cheetah";
import type { Device } from "../src/hands.ts";
import { onPlace, type Happening } from "../src/happenings.ts";
import type { TiltProblem } from "../src/tilt.ts";
import { Corrections } from "./corrections.ts";
import { clean, MAX_BODY, MAX_EVENTS, MAX_NAME, MAX_WORDS, type Batch, type BROWSERS, type Event, type Sent, type SYSTEMS } from "./events.ts";

const ADDRESS = "/__log", ANSWER_HEADER = "x-session-log"; // devlog/server.ts, which the page can't import
const SUMMARY_MS = 5000, PING_MS = 1000, GATHER_MS = 500, RETRY_MS = 2000, GIVE_UP_MS = 8000;
const MOST_WAITING = 500;
const KEPT = "session-log";

const page = Array.from(crypto.getRandomValues(new Uint8Array(4)), byte => byte.toString(16).padStart(2, "0")).join("");
let counted = 0, failed = 0, dropped = 0;
let waiting: Sent[] = [];
let sending = false, closed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** When the dev server was lost. */
let lostAt: number | undefined;
/** What the page before this one in the tab couldn't send. */
let earlier: { page: string; lostAt: number; failed: number; dropped: number; events: Sent[] } | undefined;

/** Keeps a mistake in here away from the game. */
function quietly<A extends unknown[]>(work: (...args: A) => void): (...args: A) => void {
  return (...args) => { try { work(...args); } catch (e) { console.debug("The session log failed:", e); } };
}

function add(event: Event, at = Date.now()): void {
  waiting.push({ ...event, n: ++counted, at });
  if (waiting.length > MOST_WAITING) dropped += waiting.splice(0, waiting.length - MOST_WAITING).length;
  if (!sending && lostAt === undefined) sendIn(GATHER_MS);
}

function sendIn(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => void send(), ms);
}

/** The oldest of `events` that fit in one request. */
function bodyOf(from: Pick<Batch, "page" | "failed" | "dropped">, events: Sent[]): { body: string; count: number } {
  for (let count = Math.min(events.length, MAX_EVENTS); ; count = Math.ceil(count / 2)) {
    // The clock can have been set back since an event.
    const sent = events.slice(0, count).reduce((latest, { at }) => Math.max(latest, at), Date.now());
    const body = JSON.stringify({ page: from.page, failed: from.failed, dropped: from.dropped, sent, events: events.slice(0, count) } satisfies Batch);
    if (count === 1 || new Blob([body]).size <= MAX_BODY) return { body, count };
  }
}

/** "lost": no answer, or a tunnel's in the server's place. "later": the server can't take it now. */
async function post(body: string): Promise<"taken" | "refused" | "later" | "lost"> {
  try {
    const answer = await fetch(ADDRESS, {
      method: "POST", body, headers: { "Content-Type": "application/json" },
      keepalive: document.visibilityState === "hidden", // the phone may stop the page before it is through
      signal: AbortSignal.timeout(GIVE_UP_MS),
    });
    if (!answer.headers.has(ANSWER_HEADER)) return "lost";
    return answer.ok ? "taken" : answer.status === 429 || answer.status >= 500 ? "later" : "refused";
  } catch {
    return "lost";
  }
}

async function send(): Promise<void> {
  if (sending || closed) return;
  sending = true;
  let retry = false;
  while (!closed && !retry && (earlier || waiting.length)) {
    const from = earlier ?? { page, failed, dropped, events: waiting };
    const { body, count } = bodyOf(from, from.events);
    const first = from.events[0]!.n;
    const result = await post(body);
    if (result === "taken" || result === "refused") {
      const gone = first + count;
      if (earlier) {
        earlier.failed = earlier.dropped = 0;
        earlier.events = earlier.events.slice(count);
      } else {
        // What failed meanwhile is for the next one.
        if (result === "taken") { failed -= from.failed; dropped -= from.dropped; } else dropped += count;
        waiting = waiting.filter(event => event.n >= gone);
      }
      serverBack();
      if (earlier?.events.length === 0) earlier = undefined;
    } else {
      failed++;
      if (result === "lost") serverLost();
      retry = true;
    }
  }
  sending = false;
  if (retry) sendIn(RETRY_MS);
}

function serverLost(): void {
  if (lostAt !== undefined || closed) return;
  lostAt = Date.now();
  add({ type: "server_lost" });
  if (!sending) sendIn(RETRY_MS);
}

function serverBack(): void {
  if (lostAt === undefined) return;
  add({ type: "server_back", seconds: Math.max(0, Date.now() - lostAt) / 1000, was: earlier?.page });
  lostAt = undefined;
}

/** On leaving. Vite loads the page again after the server was gone, and the next page then sends what this one couldn't. */
function leave(): void {
  add({ type: "closed" });
  closed = true;
  clearTimeout(timer);
  if (lostAt !== undefined) {
    try {
      sessionStorage.setItem(KEPT, JSON.stringify({ page, lostAt, failed, dropped, events: waiting }));
      return;
    } catch { /* no room or not allowed: try to send it */ }
  }
  for (let left = waiting, first = true; left.length; first = false) {
    const { body, count } = bodyOf({ page, failed: first ? failed : 0, dropped: first ? dropped : 0 }, left);
    navigator.sendBeacon(ADDRESS, new Blob([body], { type: "application/json" }));
    left = left.slice(count);
  }
}

function takeEarlier(): void {
  const kept = sessionStorage.getItem(KEPT);
  if (!kept) return;
  sessionStorage.removeItem(KEPT);
  earlier = JSON.parse(kept);
  if (!earlier?.events.length) earlier = undefined;
  lostAt = earlier?.lostAt;
}

function browser(): (typeof BROWSERS)[number] {
  const agent = navigator.userAgent;
  if (/SamsungBrowser/.test(agent)) return "Samsung Internet";
  if (/Edg/.test(agent)) return "Edge";
  if (/OPR\//.test(agent)) return "Opera";
  if (/Firefox|FxiOS/.test(agent)) return "Firefox";
  if (/Chrome|CriOS/.test(agent)) return "Chrome";
  return /Safari/.test(agent) ? "Safari" : "other";
}

function system(): (typeof SYSTEMS)[number] {
  const agent = navigator.userAgent;
  if (/Android/.test(agent)) return "Android";
  if (/iPhone|iPad|iPod/.test(agent) || /Mac/.test(agent) && navigator.maxTouchPoints > 1) return "iOS"; // an iPad says it's a Mac
  if (/CrOS/.test(agent)) return "ChromeOS";
  if (/Windows/.test(agent)) return "Windows";
  if (/Mac/.test(agent)) return "macOS";
  return /Linux/.test(agent) ? "Linux" : "other";
}

const short = (words: string, most = MAX_WORDS) => clean(words).slice(0, most);
const codeOf = (room: string) => /^[A-Z0-9]{6}$/.test(room) ? room : undefined;
const saying = (error: unknown) => short(error instanceof Error ? `${error.name}: ${error.message}` : String(error));

// What a summary is made of.
const corrections = new Corrections();
let sim: Simulation | undefined;
let room = "", lostRoom = "";
let since = 0, last = 0, frames = 0, worst = 0;
let pings: number[] = [], pingAt = 0;

function restart(): void {
  since = last = pingAt = 0;
  frames = worst = 0;
  pings = [];
  corrections.restart();
  corrections.take();
}

function summarize(now: number): void {
  const seconds = (now - since) / 1000;
  add({
    type: "summary", room, seconds: round(seconds), fps: round(frames / seconds), worst: round(worst),
    // 0 until Cheetah has measured one
    ...(pings.length ? { ping: round(pings.reduce((sum, ping) => sum + ping, 0) / pings.length), worstPing: Math.max(...pings) } : {}),
    ...rounded(corrections.take()),
  });
  since = now;
  frames = worst = 0;
  pings = [];
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const rounded = <T extends Record<string, number>>(numbers: T) =>
  Object.fromEntries(Object.entries(numbers).map(([name, n]) => [name, round(n)])) as T;

/** After the graphics card opened. */
export const graphics = quietly((adapter: string) => add({ type: "graphics", adapter: short(adapter, MAX_NAME) }));

/** After the match loaded. */
export const match = quietly((loaded: Simulation) => {
  sim = loaded;
  onPlace(quietly((place, agreed) => { if (room) agreed ? corrections.agreed(place) : corrections.guessed(place); }));
  const others = (type: "player_joined" | "player_left") => quietly((player: number) =>
    add({ type, player, players: Session.players.length, room: codeOf(Session.room) }));
  Session.onPlayerJoined(others("player_joined"));
  Session.onPlayerLeft(others("player_left"));
  Session.onConnected(quietly(restart));
});

/** After each frame. */
export const frame = quietly(() => {
  if (!sim || !room) return;
  const now = performance.now();
  if (!last) {
    since = last = now;
    return;
  }
  frames++;
  worst = Math.max(worst, now - last);
  last = now;
  if (now - pingAt >= PING_MS) {
    pingAt = now;
    const { ping } = sim.status;
    if (ping) pings.push(ping);
  }
  if (now - since >= SUMMARY_MS) summarize(now);
});

export const roomEntered = quietly((action: "open" | "join", code: string) => {
  const players = Session.players.length;
  add(action === "open" ? { type: "room_opened", room: code } : { type: code === lostRoom ? "room_rejoined" : "room_joined", room: code, players });
  room = code;
  lostRoom = "";
  restart();
});

export const roomFailed = quietly((action: "open" | "join", code: string, reason: string) => {
  add({ type: "room_failed", action, room: action === "join" ? codeOf(code) : undefined, reason: short(reason) });
});

export const roomLost = quietly((reason: string) => {
  add({ type: "room_lost", room, reason: short(reason) });
  lostRoom = room;
  room = "";
});

export const voted = quietly((game: string) => add({ type: "voted", game }));
export const role = quietly((game: string, role: string) => add({ type: "role", game, role }));
export const control = quietly((control: Device) => add({ type: "control", control }));
export const tiltProblem = quietly((problem: TiltProblem, reason?: string) =>
  add({ type: "tilt_problem", problem, reason: reason === undefined ? undefined : short(reason) }));

/** What happened to everyone at once. One page of a room reports it. */
export const happened = quietly((what: Happening, game: string, value: number, players: number) => {
  switch (what) {
    case "chosen": return add({ type: "chosen", game, tie: value === 1 });
    case "started": return add({ type: "round_started", game, level: value, players });
    case "setback": return add({ type: "setback", game, nth: value });
    case "finished": return add({ type: "finished", game, seconds: round(value / 60) });
    case "stopped": return add({ type: "back_to_games", game, asked: value });
  }
});

export const fatal = quietly((message: string) => {
  add({ type: "fatal", message: short(message) });
  room = "";
});

quietly(() => {
  quietly(takeEarlier)();
  add({
    type: "opened", browser: browser(), system: system(), width: screen.width, height: screen.height,
    ratio: round(devicePixelRatio), touch: navigator.maxTouchPoints > 0,
  });
  if (lostAt !== undefined) void send(); // so that `server_back` follows
  window.addEventListener("error", quietly(e => { if (e.message) add({ type: "error", message: short(e.message) }); }));
  window.addEventListener("unhandledrejection", quietly(e => add({ type: "rejection", message: saying(e.reason) })));
  document.addEventListener("visibilitychange", quietly(() => {
    const hidden = document.visibilityState === "hidden";
    add({ type: hidden ? "hidden" : "visible" });
    restart(); // no frames are drawn while hidden, which isn't a slow frame
    if (hidden && lostAt === undefined) void send(); // now, as the phone may stop the page
  }));
  window.addEventListener("pagehide", quietly(leave));
  window.addEventListener("pageshow", quietly(e => {
    if (!e.persisted) return;
    closed = false;
    waiting = [];
    add({ type: "visible" });
  }));
  import.meta.hot?.on("vite:ws:disconnect", quietly(serverLost));
})();
