// Everything on the page that isn't drawn by a game: the room panel, the cards, what a round shows, and the error page.
import type { Control, Game } from "./games/game.ts";
import type { RoomFailure } from "./room.ts";
import { badge, SEATS } from "./seats.ts";
import { MAX_PLAYERS } from "./settings.ts";
import type { Insets } from "./view/toys.ts";

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find("#room");
let count: HTMLElement | undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name = "", ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (name) made.className = name;
  made.append(...children);
  return made;
}
function say(at: HTMLElement, words: string): void {
  if (at.textContent !== words) at.textContent = words;
}

/** `urgent` keeps the panel on the screen during a round. */
function show(urgent: boolean, ...children: HTMLElement[]): void {
  count = undefined;
  panel.classList.toggle("urgent", urgent);
  panel.replaceChildren(...children);
}
const text = (words: string) => element("p", "", words);

function button(label: string, press: () => void): HTMLButtonElement {
  const b = element("button", "", label);
  b.type = "button";
  b.addEventListener("click", () => {
    b.blur(); // so that Space goes to the game instead of pressing it again
    press();
  });
  return b;
}

export const showBusy = (words: string) => show(true, text(words));

export function showAlone(startRoom: () => void): void {
  show(false, text("You're playing alone. Start a room to invite friends."), button("Start a room", startRoom));
}

export function showRoom(link: string): void {
  const field = element("input");
  field.readOnly = true;
  field.value = link;
  field.setAttribute("aria-label", "Link to this room");
  field.addEventListener("focus", () => field.select());
  const copied = text("Send this link to your friends.");
  const copy = button("Copy link", async () => {
    try {
      await navigator.clipboard.writeText(link);
      say(copied, "Link copied.");
    } catch (e) {
      console.warn("Copying was refused:", e);
      say(copied, "The browser didn't allow copying. The link is selected: press Ctrl+C, or ⌘C on a Mac.");
      field.focus();
      field.select();
    }
  });
  const players = text("");
  show(false, players, element("div", "link", field, copy), copied);
  count = players;
}

/** Says how many are in the room. Does nothing while the panel shows something else. */
export function showCount(players: number): void {
  if (count) say(count, `${players} of ${MAX_PLAYERS} players here`);
}

export function showFailure(failure: RoomFailure, retry: () => void, playAlone: () => void): void {
  const alone = button("Play alone", playAlone);
  show(true, text(failure.message), element("div", "choices", ...(failure.retry === "none" ? [alone] : [button("Try again", retry), alone])));
}

/** Covers the whole page: the game can't go on. */
export function showFatal(message: string): void {
  const box = find("#error");
  say(box, message);
  box.hidden = false;
}

/** Puts a badge for each seat in a row, and leaves it alone if it has them already. */
function badges(row: HTMLElement, seats: readonly number[], mine: number | undefined): void {
  const key = `${seats.join()} ${mine}`;
  if (row.dataset.seats === key) return;
  row.dataset.seats = key;
  row.replaceChildren(...seats.map(seat => element("span", "who", badge(seat), ...(seat === mine ? ["You"] : []))));
}

export interface Voter { readonly seat: number; readonly vote: number; readonly me: boolean }
export interface VoteShown {
  readonly players: readonly Voter[];
  /** Whole seconds left to vote, if they are counted. */
  readonly seconds: number | undefined;
  /** The games in the tiebreak, and the one that is lit. */
  readonly tied: readonly number[];
  readonly lit: number | undefined;
  readonly settled: boolean;
  /** The game that was played last. */
  readonly last: number;
}

/** The cards. `vote` hears a tap on one. */
export class Cards {
  readonly #root = find("#vote");
  readonly #title = find("#title");
  readonly #clock = find("#clock");
  readonly #people = find("#people");
  readonly #cards: { game: Game; card: HTMLButtonElement; window: HTMLElement; hint: HTMLElement; votes: HTMLElement; again: HTMLElement }[];

  constructor(games: readonly Game[], vote: (game: Game) => void) {
    this.#cards = games.map((game, i) => {
      const window = element("span", "window"), hint = element("span", "hint"), votes = element("span", "votes"), again = element("span", "again", "Play again");
      if (game.picture) {
        const image = element("img");
        image.src = game.picture;
        image.alt = game.pictureAlt ?? "";
        image.addEventListener("error", () => image.remove());
        window.append(image);
      }
      const card = element("button", "card", window, element("span", "words", element("b", "", game.name), hint, votes), again);
      card.type = "button";
      card.addEventListener("click", () => vote(game));
      card.setAttribute("aria-keyshortcuts", String(i + 1));
      return { game, card, window, hint, votes, again };
    });
    find("#cards").replaceChildren(...this.#cards.map(({ card }) => card));
    window.addEventListener("keydown", e => {
      if (this.#root.hidden || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === "INPUT") return;
      const at = this.#cards.findIndex(({ card }) => card === document.activeElement), number = Number(e.key);
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (number >= 1 && number <= this.#cards.length) this.#cards[number - 1]!.card.click();
      else if (step) this.#cards[at < 0 ? 0 : (at + step + this.#cards.length) % this.#cards.length]!.card.focus();
      else return;
      e.preventDefault();
    });
  }

  show(shown: VoteShown, hintOf: (game: Game) => string): void {
    this.#root.hidden = false;
    const { players, seconds, tied, lit, settled, last } = shown;
    const me = players.find(player => player.me)?.seat;
    const winner = this.#cards.find(({ game }) => game.id === lit)?.game.name;
    say(this.#title, settled ? `${winner} it is!` : tied.length ? "A tie! Picking one…" : "Pick a game");
    say(this.#clock, seconds === undefined ? "" : String(seconds));
    this.#clock.hidden = seconds === undefined;
    badges(this.#people, players.map(player => player.seat), me);
    for (const { game, card, hint, votes, again } of this.#cards) {
      say(hint, hintOf(game));
      const voters = players.filter(player => player.vote === game.id);
      badges(votes, voters.map(player => player.seat), me);
      card.setAttribute("aria-pressed", String(voters.some(player => player.me)));
      card.classList.toggle("out", tied.length > 0 && !tied.includes(game.id));
      card.classList.toggle("lit", game.id === lit);
      card.classList.toggle("settled", settled && game.id === lit);
      again.hidden = game.id !== last;
    }
  }
  hide(): void { this.#root.hidden = true; }

  /** Where each card without a picture wants its game drawn. */
  windows(): { game: Game; box: DOMRect }[] {
    return this.#cards.filter(({ window }) => !window.firstElementChild).map(({ game, window }) => ({ game, box: window.getBoundingClientRect() }));
  }
}

export interface Job { readonly seat: number; readonly me: boolean; readonly controls: readonly Control[]; readonly x: number; readonly y: number; readonly left: boolean; readonly right: boolean }

const ICONS: Record<Control["way"], string> = { sideways: "↔", roll: "↻", forward: "↕", press: "●" };

/** What a round shows around the game: what to do, who does what, the time, and the way back. */
export class RoundScreen {
  readonly #root = find("#round");
  readonly #top = find("#top");
  readonly #bottom = find("#bottom");
  readonly #hint = find("#hint");
  readonly #name = find("#job");
  readonly #jobs = find("#jobs");
  readonly #notice = find("#notice");
  readonly #back = find<HTMLButtonElement>("#back");
  readonly #level = find<HTMLButtonElement>("#level");
  readonly #allow = find<HTMLButtonElement>("#allow");
  readonly #changed = find("#changed");
  #timer: ReturnType<typeof setTimeout> | undefined;
  #shown = "";
  #meters: { dot: HTMLElement; way: Control["way"]; job: number }[] = [];
  #insets: Insets | undefined;

  constructor(press: { back: () => void; level: () => void; allow: () => void }) {
    for (const [button, act] of [[this.#back, press.back], [this.#level, press.level], [this.#allow, press.allow]] as const) {
      button.addEventListener("click", () => { button.blur(); act(); });
    }
    new ResizeObserver(() => { this.#insets = undefined; }).observe(this.#bottom);
    new ResizeObserver(() => { this.#insets = undefined; }).observe(this.#top);
    window.addEventListener("resize", () => { this.#insets = undefined; });
  }

  open(game: Game): void {
    this.#root.hidden = false;
    say(find("#goal"), game.goal);
    this.#changed.hidden = true;
    this.#shown = "";
    this.#insets = undefined;
  }
  close(): void { this.#root.hidden = true; }

  jobs(jobs: readonly Job[], hint: string): void {
    const mine = jobs.find(job => job.me);
    say(this.#name, mine?.controls.map(control => control.name).join(" + ") ?? "");
    say(this.#hint, hint);
    const key = jobs.map(job => `${job.seat}${job.me}${job.controls.map(control => control.name)}`).join();
    if (key !== this.#shown) {
      this.#shown = key;
      this.#meters = [];
      this.#jobs.replaceChildren(...jobs.map((job, i) => element("div", job.me ? "worker me" : "worker",
        badge(job.seat), element("span", "name", job.me ? "You" : SEATS[job.seat]!.name),
        ...job.controls.map(control => {
          const dot = element("i"), meter = element("span", `meter ${control.way}`, element("em", "", ICONS[control.way]), dot);
          meter.title = control.name;
          meter.style.setProperty("--color", SEATS[job.seat]!.color);
          this.#meters.push({ dot, way: control.way, job: i });
          return meter;
        }))));
    }
    let nth = 0;
    this.#meters.forEach(({ dot, way, job }, i) => {
      nth = i && this.#meters[i - 1]!.job === job ? nth + 1 : 0;
      const { x, y, left, right, controls } = jobs[job]!;
      const pressed = controls.length > 1 ? (nth === 0 ? left : right) : left || right;
      const amount = way === "press" ? Number(pressed) : way === "forward" ? y : x;
      const style = String(Math.round(amount * 100) / 100);
      if (dot.dataset.amount === style) return;
      dot.dataset.amount = style;
      dot.style.setProperty("--amount", style);
    });
  }

  /** The time, and how far the players are. */
  progress(seconds: number, words: string): void {
    say(find("#time"), clock(seconds));
    say(find("#progress"), words);
  }
  back(asked: number, needed: number, mine: boolean): void {
    say(this.#back, asked ? `Back to games ${asked}/${needed}` : "Back to games");
    this.#back.setAttribute("aria-pressed", String(mine));
  }
  /** What is wrong with tilting, whether a tap can allow it, and whether it can be levelled. */
  tilt(problem: string | undefined, ask: boolean, level: boolean): void {
    say(this.#notice, problem ?? "");
    this.#notice.hidden = !problem;
    this.#allow.hidden = !ask;
    this.#level.hidden = !level;
  }
  /** Says that the game isn't there to see yet. */
  loading(on: boolean): void { find("#loading").hidden = !on; }
  /** Tells the player for a moment that their job is another one. */
  changed(words: string): void {
    say(this.#changed, words);
    this.#changed.hidden = false;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { this.#changed.hidden = true; }, 3500);
  }

  /** The part of the screen the words take. On a low screen they are at the sides. */
  insets(): Insets {
    if (this.#insets) return this.#insets;
    const top = this.#top.getBoundingClientRect(), bottom = this.#bottom.getBoundingClientRect(), space = 8;
    const sides = top.bottom > innerHeight / 2 || top.right < innerWidth / 2 && innerHeight <= 480;
    return this.#insets = sides
      ? { top: space, bottom: space, left: top.right + space, right: innerWidth - bottom.left + space }
      : { top: top.bottom + space, bottom: innerHeight - bottom.top + space, left: space, right: space };
  }
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function showResult(result: { game: string; seconds: number; note: string } | undefined): void {
  const box = find("#result");
  box.hidden = !result;
  if (!result) return;
  say(find("#result b"), `${result.game}: done!`);
  say(find("#result time"), clock(result.seconds));
  say(find("#result span"), result.note);
}
