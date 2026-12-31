// Puts the parts together: the match (sim/), the room, the games, this player's controls and the drawing.
import { PurrError, Session, Simulation } from "@purrnet/cheetah";
import { keepAwake } from "./awake.ts";
import { game as match } from "./game/game.js";
import { tilts, type Game, type Holder } from "./games/game.ts";
import { gameOf, GAMES } from "./games/index.ts";
import { Hands } from "./hands.ts";
import { onHappening } from "./happenings.ts";
import { cardHint, meansOf, roundHint, tiltProblem } from "./hints.ts";
import { Problem } from "./problem.ts";
import { enterRoom, isCode, newCode, onRoomLost, type Trouble } from "./room.ts";
import { Cards, RoomPanel, RoundScreen, showFatal, showResult, translatePage, type Job } from "./screen.ts";
import { HOSTING } from "./settings.ts";
import { Jobs } from "./sim/jobs.ts";
import { HOPS, Party, Phase } from "./sim/party.ts";
import { Player } from "./sim/player.ts";
import { Round } from "./sim/round.ts";
import { isMuted, mute, sound } from "./sounds.ts";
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

/** What may work a moment later, so the page tries again by itself. */
const PASSING: ReadonlySet<Trouble> = new Set(["unreachable", "lost", "hostSilent"]);
/** For how long it does, and the milliseconds in between. */
const KEEP_TRYING = 15_000, PAUSE = 1500;

function manageRoom(): RoomPanel {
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
    const began = performance.now();
    for (;;) {
      await inSight();
      let hidden = false; // a phone stops a page that is behind another app, such as the one the link was sent with
      const hide = () => { hidden = true; };
      document.addEventListener("visibilitychange", hide);
      const result = await enterRoom(code, fresh);
      document.removeEventListener("visibilitychange", hide);
      if (result.ok) {
        if (import.meta.env.DEV) log?.roomEntered(result.opened ? "open" : "join", code);
        panel.room(page.href);
        if (!fresh) panel.note(result.opened ? t.room.renewed : "");
        return;
      }
      if (import.meta.env.DEV) log?.roomFailed(fresh ? "open" : "join", code, result.said);
      if (!PASSING.has(result.trouble) || !hidden && performance.now() - began > KEEP_TRYING) {
        return panel.failure(result.trouble, result.trouble === "otherVersion" ? () => location.reload() : retry, () => alone());
      }
      await new Promise(resolve => setTimeout(resolve, PAUSE));
    }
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

/** Resolves once the player can see the page. */
const inSight = () => new Promise<void>(resolve => {
  const look = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", look);
    resolve();
  };
  document.addEventListener("visibilitychange", look);
  look();
});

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
    level: () => hands.tilt.level(),
    allow: () => void hands.tilt.ask(),
  });
  /** The round on the screen, and this player's job in it. */
  let shown: Round | undefined;
  let job = 0;
  let last = performance.now(), hops = 0;
  let room: RoomPanel | undefined;
  /** The game this player wants or plays without a room. */
  let wanted: number | undefined;

  hands.onDevice = device => { if (import.meta.env.DEV) log?.control(device); };
  hands.tilt.onState = (state, reason) => {
    if (import.meta.env.DEV && (state === "refused" || state === "failed" || state === "silent")) log?.tiltProblem(state, reason);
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
    hands.start(tilts(game));
    (document.activeElement as HTMLElement | null)?.blur();
    keepAwake(true);
  }
  function exit(): void {
    if (!shown) return;
    shown = undefined;
    hands.stop();
    keepAwake(false);
    screen.close();
    showResult(undefined);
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
      tied: tie ? Party.tied : [], lit: tie ? Party.lit : undefined, settled: tie && Party.hops === HOPS, last: Party.game,
    }, game => cardHint(game, hands.tilt.state));
    for (const { vote } of players) {
      const game = gameOf(vote);
      if (game) stage.need(game); // it may be next
    }
    stage.cards(cards.windows());
  }

  function showRound(round: Round, game: Game, players: readonly Player[], me: Player | undefined): void {
    if (round !== shown) {
      exit();
      enter(round, game);
    }
    const over = Party.phase === Phase.Result, own = hands.read(0);
    const controlsOf = (held: number) => game.controls.filter((_, i) => Jobs.has(held, i));
    // This player's own controls show at once, before the match has them.
    const jobs: Job[] = players.map(player => {
      const { x, y, left, right } = player.isOwner ? own : player;
      return { seat: player.seat, me: player.isOwner, controls: controlsOf(player.job), x, y, left, right };
    }).sort((a, b) => a.seat - b.seat);
    const holders: Holder[] = players.map(player => ({ ...jobs.find(job => job.seat === player.seat)!, job: player.job }));

    const held = me?.job ?? 0, controls = controlsOf(held), tilting = controls.some(control => control.way !== "press");
    hands.use(tilting);
    if (held && held !== job) {
      if (job) screen.changed(t.round.newJob(controls.map(control => control.name).join(t.and).toLowerCase()));
      if (import.meta.env.DEV) log?.role(en[game.key].name, en[game.key].controls.filter((_, i) => Jobs.has(held, i)).join(" and ").toLowerCase());
      job = held;
    }
    const tilt = hands.tilt.state;
    screen.jobs(jobs, roundHint(controls, meansOf(hands.device, tilt)));
    screen.tilt(tilting && !over ? tiltProblem(tilt) : undefined, tilting && tilt === "ask", tilting && tilt === "on");
    screen.progress(round.ticks / TICKS, game.progress(round));
    screen.back(players.filter(player => player.leaving).length, Math.ceil(players.length / 2), me?.leaving ?? false);
    if (over && hands.playing) hands.stop();
    showResult(over ? {
      game: game.name, seconds: round.ticks / TICKS,
      note: game.summary(round.setbacks),
    } : undefined);
    screen.loading(!stage.round(game, round, holders, screen.insets()));
  }

  /** A room starts a new match. Whoever voted or began to play while it opened doesn't have to vote again. */
  function keepVote(me: Player | undefined, round: Round | undefined): void {
    if (!me) return; // between two matches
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
    keepVote(me, round);
    if (round && game && (Party.phase === Phase.Play || Party.phase === Phase.Result)) showRound(round, game, players, me);
    else showCards(players);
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
  room = manageRoom();
  if (import.meta.env.DEV) Object.assign(window, { game: { sim, Session, Party, Player, Round, Jobs, hands, stage } }); // for tests/tabs.ts
}

main().catch(e => fail(e, "start"));
