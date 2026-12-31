// Everything on the page that isn't drawn by a game: the room panel, the cards, what a round shows, and the error page.
import type { Control, Game } from "./games/game.ts";
import type { Trouble } from "./room.ts";
import { badge, SEATS } from "./seats.ts";
import { MAX_PLAYERS } from "./settings.ts";
import type { Insets } from "./view/toys.ts";
import { t } from "./words/index.ts";

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
function element<K extends keyof HTMLElementTagNameMap>(tag: K, name = "", ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (name) made.className = name;
  made.append(...children);
  return made;
}
function say(at: HTMLElement, words: string): void {
  if (at.textContent !== words) at.textContent = words;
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

/** Puts the words on the page that never change, in the player's language. index.html has the ones needed before that. */
export function translatePage(): void {
  for (const [selector, words] of [["#loading", t.round.loading], ["#allow", t.round.allowTilt], ["#level", t.round.level]] as const) say(find(selector), words);
  for (const [selector, words] of [["#view", t.gameView], ["#clock", t.vote.clock], ["#people", t.vote.people], ["#mute", t.sound], ["#jobs", t.round.jobs]] as const) {
    find(selector).setAttribute("aria-label", words);
  }
}

/** The panel about the room: how to invite friends, who is there, and what went wrong. */
export class RoomPanel {
  readonly #panel = find("#room");
  readonly #status = text("");
  readonly #field = element("input");
  readonly #buttons: HTMLElement;
  readonly #note = text("");
  /** A phone sends the link to an app. Elsewhere it is copied. */
  readonly #shares = typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;
  #counts = false;

  /** `link` gives the link to the room, and is asked for it in a tap. If there is no room yet, it makes one. */
  constructor(readonly link: () => string) {
    this.#field.readOnly = true;
    this.#field.setAttribute("aria-label", t.room.link);
    this.#field.addEventListener("focus", () => this.#field.select());
    const copy = button(t.room.copy, () => void this.#copy());
    this.#buttons = element("div", "link", this.#field, ...(this.#shares ? [button(t.room.share, () => void this.#share())] : []), copy);
  }

  // The browser only shares and copies in the tap itself, so nothing may be waited for before that.
  async #share(): Promise<void> {
    const url = this.link();
    try {
      await navigator.share({ title: t.title, text: t.room.message, url });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // the player closed the list of apps
      console.warn("Sharing was refused:", e);
      await this.#copy();
    }
  }
  async #copy(): Promise<void> {
    const url = this.link();
    try {
      await navigator.clipboard.writeText(url);
      this.note(t.room.copied);
    } catch (e) {
      console.warn("Copying was refused:", e);
      this.note(t.room.selected);
      this.#field.value = url;
      this.#field.hidden = false;
      this.#field.focus();
      this.#field.select();
    }
  }

  /** `urgent` keeps the panel on the screen during a round. */
  #show(urgent: boolean, ...children: HTMLElement[]): void {
    this.#counts = false;
    this.#panel.classList.toggle("urgent", urgent);
    // Putting back what is there would take the focus from it.
    if (children.length !== this.#panel.childNodes.length || children.some((child, i) => child !== this.#panel.childNodes[i])) this.#panel.replaceChildren(...children);
  }
  #invite(status: string): void {
    this.#show(false, this.#status, this.#buttons, this.#note);
    say(this.#status, status);
  }

  note(words: string): void {
    say(this.#note, words);
    this.#note.hidden = !words;
  }
  /** There is no room yet, and the link makes one. */
  start(note = ""): void {
    this.#field.hidden = true;
    this.#invite(t.room.start);
    this.note(note);
  }
  /** The link can be sent already. */
  opening(): void { this.#invite(t.room.opening); }
  room(link: string): void {
    this.#field.value = link;
    if (!this.#shares) this.#field.hidden = false; // a phone has little space, and its button is enough
    this.#invite("");
    this.#counts = true;
  }
  /** Says how many are in the room, while the panel is about that. */
  count(players: number): void {
    if (this.#counts) say(this.#status, t.room.count(players, MAX_PLAYERS));
  }
  busy(words: string): void { this.#show(true, text(words)); }
  failure(trouble: Trouble, retry: () => void, playAlone: () => void): void {
    const alone = button(t.room.alone, playAlone);
    this.#show(true, text(t.trouble[trouble]), element("div", "choices", ...(trouble === "notSetUp" ? [alone] : [button(t.room.retry, retry), alone])));
  }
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
  row.replaceChildren(...seats.map(seat => element("span", "who", badge(seat), ...(seat === mine ? [t.you] : []))));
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
      const window = element("span", "window"), hint = element("span", "hint"), votes = element("span", "votes"), again = element("span", "again", t.vote.again);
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
    say(this.#title, settled && winner ? t.vote.winner(winner) : tied.length ? t.vote.tie : t.vote.title);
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
        badge(job.seat), element("span", "name", job.me ? t.you : SEATS[job.seat]!.name),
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
    say(this.#back, asked ? t.round.backAsked(asked, needed) : t.round.back);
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
  say(find("#result b"), t.round.done(result.game));
  say(find("#result time"), clock(result.seconds));
  say(find("#result span"), result.note);
}
