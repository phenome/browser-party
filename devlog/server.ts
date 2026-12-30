// The dev server's side of the log. Strangers can reach it through a tunnel, so it trusts nothing a page sends.
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { describe, MAX_BODY, MAX_EVENTS, readBatch, type Line } from "./events.ts";

export const ADDRESS = "/__log";
/** On every answer from here, so a page can tell it from a tunnel's own error page. */
export const ANSWER_HEADER = "x-session-log";
const MAX_FOLDER_BYTES = 20_000_000;
const MAX_PAGES = 200;
const BODY_SECONDS = 5;

/** Allows `size` at once and `perSecond` over time. */
class Allowance {
  #left: number;
  #then = 0;
  constructor(readonly size: number, readonly perSecond: number) { this.#left = size; }

  #refill(now: number): void {
    this.#left = Math.min(this.size, this.#left + Math.max(0, now - this.#then) / 1000 * this.perSecond);
    this.#then = now;
  }
  take(amount: number, now: number): boolean {
    this.#refill(now);
    if (this.#left < amount) return false;
    this.#left -= amount;
    return true;
  }
  full(now: number): boolean {
    this.#refill(now);
    return this.#left === this.size;
  }
}

export interface LogOptions {
  readonly folder: string;
  /** Prints an important event. */
  readonly print: (line: string) => void;
  readonly now?: () => number;
  readonly maxBytes?: number;
}

/** Answers the pages' reports and writes them to a new file in `folder`. */
export function sessionLog({ folder, print, now = Date.now, maxBytes = MAX_FOLDER_BYTES }: LogOptions) {
  const started = now();
  const file = join(folder, `${new Date(started).toISOString().replace(/[:.]/g, "-")}.jsonl`);
  const requests = new Allowance(100, 20), everyone = new Allowance(600, 40);
  const pages = new Map<string, Allowance>();
  let size: number | undefined;
  let told = false;
  let writing: Promise<unknown> = Promise.resolve();

  function allowed(page: string, events: number, time: number): boolean {
    if (!pages.has(page)) {
      for (const [id, allowance] of pages) if (allowance.full(time)) pages.delete(id);
      if (pages.size >= MAX_PAGES) return false;
      pages.set(page, new Allowance(3 * MAX_EVENTS, 4));
    }
    return pages.get(page)!.take(events, time) && everyone.take(events, time);
  }

  function complain(problem: string): void {
    if (!told) print(`${problem} Nothing more is being recorded.`);
    told = true;
  }

  async function write(lines: Line[]): Promise<number> {
    try {
      if (size === undefined) {
        mkdirSync(folder, { recursive: true });
        size = readdirSync(folder).filter(name => name.endsWith(".jsonl")).reduce((sum, name) => sum + statSync(join(folder, name)).size, 0);
        lines = [{ time: new Date(started).toISOString(), page: "", type: "server_started" }, ...lines];
      }
      const data = lines.map(line => `${JSON.stringify(line)}\n`).join("");
      const bytes = Buffer.byteLength(data);
      if (size + bytes > maxBytes) {
        complain(`The logs in ${folder} reached ${maxBytes / 1e6} MB. Delete old ones and restart the dev server.`);
        return 507;
      }
      await appendFile(file, data);
      size += bytes;
      told = false;
      return 204;
    } catch (e) {
      complain(`Couldn't write the log ${file}: ${(e as Error).message}.`);
      return 500;
    }
  }

  async function receive(req: IncomingMessage): Promise<number> {
    if (req.method !== "POST") return 405;
    if (!requests.take(1, now())) return 429;
    if (!sameOrigin(req)) return 403;
    if (req.headers["content-type"] !== "application/json") return 415;
    const body = await read(req);
    if (body === undefined) return 413;
    const batch = readBatch(body);
    if (!batch) return 400;
    const received = now();
    if (!allowed(batch.page, batch.events.length, received)) return 429;

    const { page, failed, dropped } = batch;
    const time = (at: number) => new Date(received - (batch.sent - at)).toISOString();
    const lines: Line[] = batch.events.map(({ at, ...event }) => ({ time: time(at), page, ...event }));
    if (failed || dropped) lines.push({ time: time(batch.sent), page, type: "gap", failed, dropped });
    const written = writing.then(() => write(lines));
    writing = written;
    const status = await written;
    if (status === 204) {
      for (const line of lines) {
        if (!["summary", "hidden", "visible", "graphics"].includes(line.type)) print(`${page.slice(0, 4)} ${describe(line)}`);
      }
    }
    return status;
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const status = await receive(req).catch(() => 400); // the request broke off
    res.writeHead(status, { [ANSWER_HEADER]: "1", "Cache-Control": "no-store", ...(status === 413 ? { Connection: "close" } : {}) }).end();
  };
}

function sameOrigin({ headers }: IncomingMessage): boolean {
  const site = headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return false;
  try {
    return new URL(headers.origin ?? "").host === headers.host;
  } catch {
    return false;
  }
}

/** The request's body, or nothing if it is too long. */
function read(req: IncomingMessage): Promise<string | undefined> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => fail(new Error("too slow")), BODY_SECONDS * 1000);
    const finish = (body: string | undefined) => { clearTimeout(timer); done(body); };
    req.on("data", (part: Buffer) => {
      size += part.length;
      if (size > MAX_BODY) finish(undefined);
      else parts.push(part);
    });
    req.on("end", () => finish(Buffer.concat(parts).toString("utf8")));
    req.on("error", e => { clearTimeout(timer); fail(e); });
  });
}

/** Adds the log to the dev server, and nothing to a build. */
export function sessionLogPlugin(folder: string): Plugin {
  const path = resolve(folder);
  return {
    name: "session-log",
    apply: "serve",
    // Vite serves the project's files, and strangers must not read these.
    config: () => ({ server: { fs: { deny: [`${path}/**`] }, watch: { ignored: [`${path}/**`] } } }),
    configureServer(server) {
      const answer = sessionLog({ folder: path, print: line => server.config.logger.info(`[log] ${line}`, { timestamp: true }) });
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] === ADDRESS) void answer(req, res);
        else next();
      });
    },
  };
}
