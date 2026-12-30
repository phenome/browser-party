// Prints the latest session as a timeline. LOGS=folder reads another folder.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, readLine, type Line } from "./events.ts";

/** Pages in a room report every 5 seconds, so a longer silence than this means nobody was playing. */
const QUIET_MS = 15 * 60_000;

/** The timeline of the latest session in `folder`, or which reason there is for having none. */
export function timeline(folder: string): { text: string; ok: boolean } {
  let names: string[];
  try {
    names = readdirSync(folder).filter(name => name.endsWith(".jsonl")).sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return { ok: false, text: `The log folder ${folder} can't be read: ${(e as Error).message}` };
    names = [];
  }
  if (!names.length) return { ok: true, text: `No log yet: ${folder} has none. Run \`bun run dev\` and open the game.` };

  const notes: string[] = [];
  const lines: Line[] = [];
  const seen = new Set<string>();
  let written = 0, unreadable = 0;
  for (const name of names) {
    let content: string;
    try {
      content = readFileSync(join(folder, name), "utf8");
    } catch (e) {
      unreadable++;
      notes.push(`Unreadable, so not shown: ${join(folder, name)}: ${(e as Error).message}`);
      continue;
    }
    const all = content.split("\n").filter(line => line.trim());
    written += all.length;
    const good = all.map(readLine).filter(line => line !== undefined);
    if (good.length < all.length) notes.push(`Skipped ${all.length - good.length} malformed of ${all.length} lines in ${join(folder, name)}.`);
    for (const line of good) {
      // A page sends again what it got no answer for, and the first time may have arrived.
      const key = "n" in line ? `${line.page} ${line.n}` : undefined;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      lines.push(line);
    }
  }
  const ok = unreadable === 0;
  const say = (words: string) => ({ ok, text: [words, ...notes].join("\n") });
  if (!lines.length) {
    if (unreadable === names.length) return say("The log is unreadable.");
    return say(written ? "The log has no line that can be read." : `The log is empty: nothing was written to ${folder} yet.`);
  }

  const order = (line: Line) => "n" in line ? line.n : 0;
  lines.sort((a, b) => a.time.localeCompare(b.time) || (a.page === b.page ? order(a) - order(b) : 0));
  let start = lines.length - 1;
  while (start > 0 && Date.parse(lines[start]!.time) - Date.parse(lines[start - 1]!.time) < QUIET_MS) start--;
  return say(render(lines.slice(start)));
}

function render(session: Line[]): string {
  const first = new Date(session[0]!.time), last = new Date(session.at(-1)!.time);
  const pages = [...new Set(session.map(line => line.page).filter(Boolean))];
  const named = new Map(pages.map((page, i) => [page, `page ${i + 1}`]));
  const clock = (time: string | Date) => {
    const d = new Date(time);
    return `${d.toLocaleTimeString("en-GB")}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  };
  const rows = session.map(line => `${clock(line.time)}  ${(named.get(line.page) ?? "server").padEnd(7)}  ${describe(line)}`);
  const ends = pages.map(page => {
    const own = session.filter(line => line.page === page), end = own.at(-1)!;
    const opened = own.find(line => line.type === "opened");
    const what = opened?.type === "opened" ? `${opened.browser} on ${opened.system}` : "opened earlier";
    const next = session.find(line => line.type === "server_back" && line.was === page);
    const how = next ? `loaded again as ${named.get(next.page)} once the dev server was back`
      : end.type === "closed" ? `closed at ${clock(end.time)}`
      : `last heard at ${clock(end.time)}, and never said it closed: still open, cut off, or stopped by the system`;
    return `${named.get(page)} (${page}, ${what}): ${how}`;
  });
  return [`Session of ${first.toLocaleDateString("en-CA")}, ${clock(first)} to ${clock(last)}`, "", ...rows, "", ...ends].join("\n");
}

if (import.meta.main) {
  const { text, ok } = timeline(process.env.LOGS ?? "logs");
  console.log(text);
  process.exitCode = ok ? 0 : 1;
}
