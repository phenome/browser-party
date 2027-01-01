// Everything on the page that isn't drawn by a game: the room panel, the cards, what a round shows, and the error page.
import type { Game, Push, Way } from "./games/game.ts";
import { isPhone } from "./hands.ts";
import type { Trouble } from "./room.ts";
import { badge, SEATS, TEAM_COLORS } from "./seats.ts";
import { MAX_PLAYERS } from "./settings.ts";
import { Jobs } from "./sim/jobs.ts";
import type { Member } from "./teams.ts";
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
  for (const [selector, words] of [["#loading", t.round.loading], ["#allow", t.round.allowTilt], ["#center", t.round.center]] as const) say(find(selector), words);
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
  readonly #shares = typeof navigator.share === "function" && isPhone();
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
  /** The level each game goes on with, by its number. */
  readonly levels: readonly number[];
}

/** The cards. `vote` hears a tap on one. */
export class Cards {
  readonly #root = find("#vote");
  readonly #title = find("#title");
  readonly #clock = find("#clock");
  readonly #people = find("#people");
  readonly #list = find("#cards");
  readonly #more = find("#more");
  #lit: number | undefined;
  readonly #cards: { game: Game; card: HTMLButtonElement; window: HTMLElement; hint: HTMLElement; votes: HTMLElement; again: HTMLElement; level: HTMLElement }[];

  constructor(games: readonly Game[], vote: (game: Game) => void) {
    this.#cards = games.map((game, i) => {
      const window = element("span", "window"), hint = element("span", "hint"), votes = element("span", "votes"), again = element("span", "again", t.vote.again), level = element("span", "level");
      if (game.picture) {
        const image = element("img");
        image.src = game.picture;
        image.alt = game.pictureAlt ?? "";
        image.addEventListener("error", () => image.remove());
        window.append(image);
      }
      const card = element("button", "card", window, element("span", "words", element("b", "", game.name), hint, votes), element("span", "marks", again, level));
      card.type = "button";
      card.addEventListener("click", () => vote(game));
      card.setAttribute("aria-keyshortcuts", String(i + 1));
      return { game, card, window, hint, votes, again, level };
    });
    this.#list.replaceChildren(...this.#cards.map(({ card }) => card));
    const sizes = new ResizeObserver(() => requestAnimationFrame(() => this.#measure()));
    for (const each of [this.#list, ...this.#list.children]) sizes.observe(each);
    this.#list.addEventListener("scroll", () => this.#measure());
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

  /** Lets the list scroll only where the cards don't fit, since that cuts off the glow around them, and shows where there are more. */
  #measure(): void {
    const first = this.#list.firstElementChild as HTMLElement, last = this.#list.lastElementChild as HTMLElement;
    const { paddingTop, paddingBottom } = getComputedStyle(this.#list);
    const room = this.#list.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
    const scrolls = last.offsetTop + last.offsetHeight - first.offsetTop > room + 1;
    this.#list.classList.toggle("scrolls", scrolls);
    const below = scrolls && this.#list.scrollTop + this.#list.clientHeight < this.#list.scrollHeight - 8;
    this.#list.classList.toggle("above", scrolls && this.#list.scrollTop > 8);
    this.#list.classList.toggle("below", below);
    this.#more.hidden = !below;
  }

  show(shown: VoteShown, hintOf: (game: Game) => string): void {
    this.#root.hidden = false;
    const { players, seconds, tied, lit, settled, last, levels } = shown;
    const me = players.find(player => player.me)?.seat;
    const winner = this.#cards.find(({ game }) => game.id === lit)?.game.name;
    say(this.#title, settled && winner ? t.vote.winner(winner) : tied.length ? t.vote.tie : t.vote.title);
    say(this.#clock, seconds === undefined ? "" : String(seconds));
    this.#clock.hidden = seconds === undefined;
    badges(this.#people, players.map(player => player.seat), me);
    for (const { game, card, hint, votes, again, level } of this.#cards) {
      say(hint, hintOf(game));
      const voters = players.filter(player => player.vote === game.id);
      badges(votes, voters.map(player => player.seat), me);
      card.setAttribute("aria-pressed", String(voters.some(player => player.me)));
      card.classList.toggle("out", tied.length > 0 && !tied.includes(game.id));
      card.classList.toggle("lit", game.id === lit);
      card.classList.toggle("settled", settled && game.id === lit);
      again.hidden = game.id !== last;
      const at = levels[game.id] ?? 1;
      say(level, t.round.level(at));
      level.hidden = at === 1;
    }
    if (lit === this.#lit) return;
    this.#lit = lit;
    // At once: the highlight hops on before a smooth movement would be over.
    this.#cards.find(({ game }) => game.id === lit)?.card.scrollIntoView({ block: "nearest" });
  }
  hide(): void { this.#root.hidden = true; }

  /** Where each card without a picture wants its game drawn, and the part of the page where that can be seen. */
  windows(): { list: DOMRect; windows: { game: Game; box: DOMRect }[] } {
    return {
      list: this.#list.getBoundingClientRect(),
      windows: this.#cards.filter(({ window }) => !window.firstElementChild).map(({ game, window }) => ({ game, box: window.getBoundingClientRect() })),
    };
  }
}

const ICONS: Record<Way, string> = { sideways: "↔", roll: "↻", forward: "↕", press: "●" };
const amountOf = (way: Way, { x, y, pressed }: Push) => way === "press" ? pressed : way === "forward" ? y : x;

/** Moves a dot to an amount from -1 to 1. */
function place(dot: HTMLElement, amount: number): void {
  const at = String(Math.round(amount * 100) / 100);
  if (dot.dataset.amount === at) return;
  dot.dataset.amount = at;
  dot.style.setProperty("--amount", at);
}

/** A choice that enough of the players have to make. */
export interface Asking { readonly asked: number; readonly needed: number; readonly mine: boolean }
function ask(button: HTMLElement, { asked, needed, mine }: Asking, plain: string, counted: (asked: number, needed: number) => string): void {
  say(button, asked ? counted(asked, needed) : plain);
  button.setAttribute("aria-pressed", String(mine));
}

export interface Result { readonly level: number; readonly seconds: number; readonly note: string; readonly next: Asking }

/** Milliseconds to read what is wrong with tilting. After them the game gets the room, and the pad and the hint still say what to do. */
const READ = 5000;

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
  readonly #leave = find<HTMLButtonElement>("#leave");
  readonly #next = find<HTMLButtonElement>("#next");
  readonly #result = find("#result");
  readonly #center = find<HTMLButtonElement>("#center");
  readonly #pad = find("#pad");
  readonly #press = find("#press");
  readonly #allow = find<HTMLButtonElement>("#allow");
  readonly #changed = find("#changed");
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** What was last said to be wrong with tilting, and until when it is shown. */
  #wrong = { words: "", until: 0 };
  #shown = "";
  #meters: { control: number; way: Way; team: HTMLElement; each: { seat: number; dot: HTMLElement }[] }[] = [];
  #people = new Map<number, HTMLElement>();
  #insets: Insets | undefined;

  constructor(press: { back: () => void; next: () => void; center: () => void; allow: () => void }) {
    for (const [button, act] of [
      [this.#back, press.back], [this.#leave, press.back], [this.#next, press.next], [this.#center, press.center], [this.#allow, press.allow],
    ] as const) button.addEventListener("click", () => { button.blur(); act(); });
    window.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.repeat || this.#root.hidden || this.#result.hidden || (e.target as HTMLElement).tagName === "BUTTON") return;
      press.next();
    });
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

  /** This player's job, and the two teams with what they do now. `pushes` has what each control gets from its team. */
  teams(game: Game, members: readonly Member[], pushes: readonly Push[], hint: string): void {
    const mine = members.find(member => member.me)?.job ?? 0;
    const key = members.map(({ seat, me, job }) => `${seat}${me}${job}`).join();
    if (key !== this.#shown) {
      this.#shown = key;
      this.#build(game, members, mine);
    }
    say(this.#hint, hint);
    for (const { seat, idle, left, right } of members) {
      const person = this.#people.get(seat);
      person?.classList.toggle("idle", idle);
      person?.classList.toggle("pressing", left || right);
      if (person) person.title = idle ? t.round.resting : "";
    }
    for (const { control, way, team, each } of this.#meters) {
      place(team, amountOf(way, pushes[control]!));
      for (const { seat, dot } of each) {
        const { x, y } = members.find(member => member.seat === seat)!;
        place(dot, amountOf(way, { x, y, pressed: 0 }));
      }
    }
  }
  #build(game: Game, members: readonly Member[], mine: number): void {
    const held = (job: number) => game.controls.map((control, i) => ({ ...control, i })).filter(({ i }) => Jobs.has(job, i));
    say(this.#name, held(mine).map(({ name }) => name).join(" + "));
    this.#meters = [];
    this.#people.clear();
    const jobs = [...new Set(members.map(({ job }) => job))].filter(job => job > 0).sort((a, b) => a - b);
    this.#jobs.replaceChildren(...jobs.map(job => {
      const team = members.filter(member => member.job === job);
      const people = team.map(({ seat, me }) => {
        const person = element("span", "who", badge(seat), ...(me ? [t.you] : []));
        this.#people.set(seat, person);
        return person;
      });
      const meters = held(job).map(({ way, name, i }) => {
        const dot = element("i"), meter = element("span", `meter ${way}`, element("em", "", ICONS[way]));
        // What each one does is only worth showing next to what comes of it.
        const each = way === "press" || team.length === 1 ? [] : team.map(({ seat }) => {
          const small = element("i", "each");
          small.style.setProperty("--color", SEATS[seat]!.color);
          return { seat, dot: small };
        });
        meter.append(dot, ...each.map(({ dot }) => dot));
        meter.title = name;
        meter.style.setProperty("--color", TEAM_COLORS[i ? 1 : 0]);
        this.#meters.push({ control: i, way, team: dot, each });
        return meter;
      });
      return element("div", job === mine ? "team mine" : "team", element("span", "members", ...people), ...meters);
    }));
  }

  /** The time, and how far the players are. */
  progress(level: number, seconds: number, words: string): void {
    say(find("#at"), t.round.level(level));
    say(find("#time"), clock(seconds));
    say(find("#progress"), words);
  }
  /** The way back to the games, and once the level is over, what came of it and the way on. */
  choices(back: Asking, result: Result | undefined): void {
    ask(result ? this.#leave : this.#back, back, t.round.back, t.round.backAsked);
    this.#back.hidden = !!result;
    this.#result.hidden = !result;
    if (!result) return;
    say(find("#result b"), t.round.done(result.level));
    say(find("#result time"), clock(result.seconds));
    say(find("#result span"), result.note);
    ask(this.#next, result.next, t.round.next, t.round.nextAsked);
  }
  /** What is wrong with tilting, whether a tap can allow it, and whether the way the phone is held can be made level. */
  tilt(problem: string | undefined, ask: boolean, center: boolean): void {
    if (center) this.#wrong.words = ""; // it works again, so the next problem is news
    if (problem && problem !== this.#wrong.words) this.#wrong = { words: problem, until: performance.now() + READ };
    say(this.#notice, problem ?? "");
    this.#notice.hidden = !problem || !ask && performance.now() > this.#wrong.until;
    this.#allow.hidden = !ask;
    this.#center.hidden = !center;
  }
  /** A place to drag, for a phone that can't tilt: what this player asks for, and which ways count. Dragging works everywhere,
   * but for someone with a button as well: they drag in the left half, and the right one is the button. */
  pad(shown: { x: number; y: number; pressed: boolean; ways: readonly Way[] } | undefined): void {
    this.#pad.hidden = !shown;
    this.#press.hidden = !shown?.ways.includes("press");
    if (!shown) return;
    const { x, y, pressed, ways } = shown;
    this.#press.classList.toggle("pressed", pressed);
    this.#pad.classList.toggle("across", ways.some(way => way === "sideways" || way === "roll"));
    this.#pad.classList.toggle("along", ways.includes("forward"));
    this.#pad.style.setProperty("--x", x.toFixed(2));
    this.#pad.style.setProperty("--y", y.toFixed(2));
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
