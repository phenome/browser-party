// Puts the parts together: the match (sim/), the room, the games, this player's controls and the drawing.
import { PurrError, Session, Simulation } from "@purrnet/cheetah";
import { keepAwake } from "./awake.ts";
import { game as match } from "./game/game.js";
import { presses, tilts, type Game } from "./games/game.ts";
import { gameOf, GAMES } from "./games/index.ts";
import { Hands } from "./hands.ts";
import { onHappening } from "./happenings.ts";
import { cardHint, meansOf, roundHint, tiltProblem } from "./hints.ts";
import { Problem } from "./problem.ts";
import { isCode, newCode, onRoomLost, reachRoom } from "./room.ts";
import { Cards, RoomPanel, RoundScreen, showFatal, translatePage } from "./screen.ts";
import { HOSTING } from "./settings.ts";
import { Jobs } from "./sim/jobs.ts";
import { HOPS, Party, Phase } from "./sim/party.ts";
import { Player } from "./sim/player.ts";
import { Round } from "./sim/round.ts";
import { isMuted, mute, sound } from "./sounds.ts";
import { membersOf, pushOn } from "./teams.ts";
import { isProblem } from "./tilt.ts";
import { openStage } from "./view/stage.ts";
import { en } from "./words/en.ts";
import { t, type Words } from "./words/index.ts";

/** Reports the session to the dev server. The game plays on without it, and a build has none of it. */
const log = import.meta.env.DEV ? await import("../devlog/page.ts").catch(() => undefined) : undefined;
const TICKS = 60;

let failed = false;

// Shows the first failure and stops the game. Later ones are usually caused by it.
function fail(error: unknown, otherwise: keyof Words["fatal"]): void {
  console.error(error);
  if (failed) return;
  failed = true;
  const what = error instanceof Problem ? error.what : otherwise;
  showFatal(t.fatal[what]);
  if (import.meta.env.DEV) log?.fatal(`${en.fatal[what]} ${error instanceof Problem ? "" : error}`);
  try { Session.leave(); } catch { /* it never got as far as a match */ }
}

async function loadMatch(canvas: HTMLCanvasElement): Promise<Simulation> {
  try {
    // An address with ?join=CODE makes this join that room, and otherwise it starts a match for one.
    return await Simulation.load(match, {
      start: true,
      canvas,
      hosting: HOSTING,
      projectKey: import.meta.env.VITE_PURRNET_KEY,
      relay: import.meta.env.VITE_RELAY,
    });
  } catch (cause) {
    if (cause instanceof PurrError && (cause.code === "PWB0004" || cause.message.includes("couldn't download"))) {
      throw new Problem("download", cause);
    }
    throw new Problem("browser", cause);
  }
}

/** `leaving` hears that this match may end for a room, and `opened` that the room is a new one of this page. */
function manageRoom(hear: { leaving(): void; opened(): void }): RoomPanel {
  const page = new URL(location.href), panel = new RoomPanel(link);
  /** The room this page is in, or on its way to. */
  let code = "";

  function setCode(room: string): void {
    code = room;
    if (room) page.searchParams.set("join", room);
    else page.searchParams.delete("join");
    history.replaceState(null, "", page); // so that reloading comes back to the same room
  }
  /** The room is only made when somebody wants its link. They don't have to wait for it: it opens while they send the link. */
  function link(): string {
    if (!code) {
      setCode(newCode());
      void open();
    }
    return page.href;
  }
  function open(): Promise<void> {
    panel.opening();
    return enter(true, open);
  }
  function join(): Promise<void> {
    panel.busy(t.room.joining);
    return enter(false, join);
  }
  async function enter(fresh: boolean, retry: () => void): Promise<void> {
    const result = await reachRoom(code, fresh, {
      before: hear.leaving,
      failed: said => { if (import.meta.env.DEV) log?.roomFailed(fresh ? "open" : "join", code, said); },
    });
    if (!result.ok) {
      return panel.failure(result.trouble, result.trouble === "otherVersion" ? () => location.reload() : retry, () => alone());
    }
    if (import.meta.env.DEV) log?.roomEntered(result.opened ? "open" : "join", code);
    if (result.opened) hear.opened();
    panel.room(page.href);
    if (!fresh) panel.note(result.opened ? t.room.renewed : "");
  }
  function alone(note?: string): void {
    setCode("");
    if (sessionOver()) Session.start();
    panel.start(note);
  }

  onRoomLost((_, said) => {
    if (import.meta.env.DEV) log?.roomLost(said);
    panel.busy(t.room.reconnecting);
    void enter(false, join);
  });
  const asked = page.searchParams.get("join")?.trim().toUpperCase() ?? "";
  if (isCode(asked)) {
    setCode(asked);
    void join();
  } else alone(asked && t.room.broken);
  return panel;
}

/** The log is in English whatever the player reads. */
const nameInLog = (id: number) => { const game = gameOf(id); return game ? en[game.key].name : String(id); };

const sessionOver = () => Session.players.length === 0;

/** The button that turns the sounds off and on. */
function manageSound(): void {
  const button = document.querySelector<HTMLButtonElement>("#mute")!;
  const show = () => {
    button.textContent = isMuted() ? t.soundOff : t.soundOn;
    button.setAttribute("aria-pressed", String(!isMuted()));
  };
  button.addEventListener("click", () => { button.blur(); mute(!isMuted()); show(); });
  show();
}

async function main(): Promise<void> {
  translatePage();
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!, panel = document.querySelector("#room")!;
  // First, so that a page that can't draw doesn't take a place in the room.
  const stage = await openStage(canvas, problem => fail(problem, problem.what));
  if (import.meta.env.DEV) log?.graphics(stage.graphics);
  const sim = await loadMatch(canvas);
  if (failed) return;
  if (import.meta.env.DEV) log?.match(sim);

  const hands = new Hands(canvas);
  const mine = () => sim.entities(Player).find(player => player.isOwner);
  const cards = new Cards(GAMES, game => {
    if (tilts(game)) void hands.tilt.ask(); // the system only asks in a tap
    if (Party.phase !== Phase.Vote) return;
    mine()?.choose(game.id);
    sound("vote");
    if (import.meta.env.DEV) log?.voted(en[game.key].name);
  });
  const screen = new RoundScreen({
    back: () => mine()?.askBack(!mine()!.leaving),
    next: () => mine()?.askNext(!mine()!.ready),
    center: () => hands.tilt.level(),
    allow: () => void hands.tilt.ask(),
  });
  /** The round on the screen, and this player's job in it. */
  let shown: Round | undefined;
  let job = 0;
  let last = performance.now(), hops = 0;
  let room: RoomPanel | undefined;
  /** The game this player wants or plays without a room. */
  let wanted: number | undefined;
  /** The levels of the match, those of the one before it, and whether the match goes on with them. */
  let levels: readonly number[] = [], left = levels, brings = false;

  hands.onDevice = device => { if (import.meta.env.DEV) log?.control(device); };
  hands.tilt.onState = (state, reason) => {
    if (import.meta.env.DEV && isProblem(state)) log?.tiltProblem(state, reason);
  };
  onHappening((what, id, value) => {
    if (what === "setback") sound("setback");
    if (what === "progress") sound("progress");
    if (what === "finished") sound("finish");
    if (what === "started") sound("start");
    // Everyone sees the same, so one of them reports it.
    const players = sim.entities(Player), first = players.reduce<Player | undefined>((a, b) => a && a.seat < b.seat ? a : b, undefined);
    if (import.meta.env.DEV && first?.isOwner) log?.happened(what, nameInLog(id), value, players.length);
  });

  function enter(round: Round, game: Game): void {
    shown = round;
    job = 0;
    stage.need(game);
    panel.remove();
    cards.hide();
    screen.open(game);
    document.querySelector("#round")!.append(panel);
    hands.start();
    (document.activeElement as HTMLElement | null)?.blur();
    keepAwake(true);
  }
  function exit(): void {
    if (!shown) return;
    shown = undefined;
    hands.stop();
    keepAwake(false);
    screen.close();
    document.querySelector("#vote")!.append(panel);
  }

  function showCards(players: readonly Player[]): void {
    exit();
    const tie = Party.phase === Phase.Tie;
    if (tie && Party.hops !== hops) sound("hop");
    hops = tie ? Party.hops : 0;
    cards.show({
      players: players.map(({ seat, vote, isOwner }) => ({ seat, vote, me: isOwner })),
      seconds: !tie && Party.left > 0 ? Math.ceil(Party.left / TICKS) : undefined,
      tied: tie ? Party.tied : [], lit: tie ? Party.lit : undefined, settled: tie && Party.hops === HOPS, last: Party.game, levels: Party.levels,
    }, game => cardHint(game, hands.tilt.state));
    for (const { vote } of players) {
      const game = gameOf(vote);
      if (game) stage.need(game); // it may be next
    }
    const { windows, list } = cards.windows();
    stage.cards(windows, list);
  }

  function showRound(round: Round, game: Game, players: readonly Player[], me: Player | undefined): void {
    if (round !== shown) {
      exit();
      enter(round, game);
    }
    const over = Party.phase === Phase.Result, members = membersOf(players, hands.read(0));
    const pushes = game.controls.map((_, control) => pushOn(control, members));
    const held = me?.job ?? 0, controls = game.controls.filter((_, i) => Jobs.has(held, i));
    const tilting = tilts({ controls }), pressing = presses({ controls });
    hands.use(tilting && !over, pressing && !over);
    if (held && held !== job) {
      if (job) screen.changed(t.round.newJob(controls.map(control => control.name).join(t.and).toLowerCase()));
      if (import.meta.env.DEV) log?.role(en[game.key].name, en[game.key].controls.filter((_, i) => Jobs.has(held, i)).join(" and ").toLowerCase());
      job = held;
    }
    const tilt = hands.tilt.state, moving = tilting && !over;
    screen.teams(game, members, pushes, roundHint(game, controls, meansOf(hands.device, tilt)));
    screen.tilt(moving ? tiltProblem(tilt, pressing) : undefined, moving && tilt === "ask", moving && tilt === "on");
    const own = members.find(member => member.me);
    screen.pad(moving && own && isProblem(tilt) ? { x: own.x, y: own.y, pressed: own.left || own.right, ways: controls.map(control => control.way) } : undefined);
    screen.progress(round.level, round.ticks / TICKS, game.progress(round));
    const needed = Math.ceil(players.length / 2);
    screen.choices(
      { asked: players.filter(player => player.leaving).length, needed, mine: me?.leaving ?? false },
      over ? {
        level: round.level, seconds: round.ticks / TICKS, note: game.summary(round.setbacks),
        next: { asked: players.filter(player => player.ready).length, needed, mine: me?.ready ?? false },
      } : undefined);
    if (over && hands.playing) hands.stop();
    screen.loading(!stage.round(game, round, pushes, screen.insets()));
  }

  /** A room starts a new match. It goes on at the levels this player had, and with the game they voted for or played. */
  function carryOver(me: Player | undefined, round: Round | undefined): void {
    if (!me) return; // between two matches
    if (brings && Session.room) {
      brings = false;
      left.forEach((level, game) => { if (level > 1) me.bring(game, level); });
    }
    levels = [...Party.levels];
    if (!Session.room) wanted = Party.phase === Phase.Play ? round?.game : gameOf(me.vote)?.id;
    else if (wanted !== undefined) {
      if (Party.phase === Phase.Vote) me.choose(wanted);
      wanted = undefined;
    }
  }

  function step(): void {
    const now = performance.now();
    sim.setInput(hands.read((now - last) / 1000));
    last = now;
    sim.frame();
    const players = sim.entities(Player), me = players.find(player => player.isOwner), round = sim.entities(Round)[0];
    const game = round && gameOf(round.game);
    room?.count(Session.players.length);
    carryOver(me, round);
    if (round && game && (Party.phase === Phase.Play || Party.phase === Phase.Result)) showRound(round, game, players, me);
    // Between two levels there is no round for a moment, and the last one stays on the screen.
    else if (!shown || Party.phase !== Phase.Play) showCards(players);
    if (import.meta.env.DEV) log?.frame();
  }

  function tick(): void {
    if (failed) return;
    try {
      step();
    } catch (e) {
      return fail(e, "stopped");
    }
    requestAnimationFrame(tick);
  }
  manageSound();
  tick(); // the cards are there before the room is
  room = manageRoom({ leaving: () => { left = levels; }, opened: () => { brings = true; } });
  if (import.meta.env.DEV) Object.assign(window, { game: { sim, Session, Party, Player, Round, Jobs, hands, stage } }); // for tests/tabs.ts
}

main().catch(e => fail(e, "start"));
