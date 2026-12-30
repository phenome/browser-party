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
import { joinRoom, onRoomLost, openRoom, type RoomFailure, type RoomResult } from "./room.ts";
import { Cards, RoundScreen, showAlone, showBusy, showCount, showFailure, showFatal, showResult, showRoom, type Job } from "./screen.ts";
import { HOSTING } from "./settings.ts";
import { Jobs } from "./sim/jobs.ts";
import { HOPS, Party, Phase } from "./sim/party.ts";
import { Player } from "./sim/player.ts";
import { Round } from "./sim/round.ts";
import { isMuted, mute, sound } from "./sounds.ts";
import { openStage } from "./view/stage.ts";

/** Reports the session to the dev server. The game plays on without it, and a build has none of it. */
const log = import.meta.env.DEV ? await import("../devlog/page.ts").catch(() => undefined) : undefined;
const TICKS = 60;

let failed = false;

// Shows the first failure and stops the game. Later ones are usually caused by it.
function fail(error: unknown, otherwise: string): void {
  console.error(error);
  if (failed) return;
  failed = true;
  const message = error instanceof Problem ? error.message : otherwise;
  showFatal(message);
  if (import.meta.env.DEV) log?.fatal(`${message} ${error instanceof Problem ? "" : error}`);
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
      throw new Problem("Couldn't download the game. Check your internet connection, then reload.", cause);
    }
    throw new Problem("The game downloaded but couldn't start in this browser. The browser console has the details.", cause);
  }
}

function manageRoom(): void {
  const page = new URL(location.href);
  let code = page.searchParams.get("join")?.trim().toUpperCase() ?? "";

  function setAddress(room: string): void {
    if (room) page.searchParams.set("join", room);
    else page.searchParams.delete("join");
    history.replaceState(null, "", page); // so that reloading comes back to the same room
  }
  function entered(action: "open" | "join", result: RoomResult, retry: () => void): void {
    if (!result.ok) {
      if (import.meta.env.DEV) log?.roomFailed(action, code, result.said);
      return failure(result.failure, retry);
    }
    code = result.code;
    if (import.meta.env.DEV) log?.roomEntered(action, code);
    setAddress(code);
    showRoom(page.href);
  }
  function failure(why: RoomFailure, retry: () => void): void {
    showFailure(why, why.retry === "reload" ? () => location.reload() : retry, alone);
  }
  async function join(): Promise<void> {
    showBusy(`Joining room ${code}…`);
    entered("join", await joinRoom(code), join);
  }
  async function open(): Promise<void> {
    showBusy("Opening a room…");
    entered("open", await openRoom(), open);
  }
  function alone(): void {
    setAddress("");
    if (sessionOver()) Session.start();
    showAlone(open);
  }

  onRoomLost((why, said) => {
    if (import.meta.env.DEV) log?.roomLost(said);
    failure(why, join);
  });
  if (code) void join();
  else showAlone(open);
}

const sessionOver = () => Session.players.length === 0;

/** The button that turns the sounds off and on. */
function manageSound(): void {
  const button = document.querySelector<HTMLButtonElement>("#mute")!;
  const show = () => {
    button.textContent = isMuted() ? "♪ off" : "♪ on";
    button.setAttribute("aria-pressed", String(!isMuted()));
  };
  button.addEventListener("click", () => { button.blur(); mute(!isMuted()); show(); });
  show();
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!, panel = document.querySelector("#room")!;
  // First, so that a page that can't draw doesn't take a place in the room.
  const stage = await openStage(canvas, problem => fail(problem, problem.message));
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
    if (import.meta.env.DEV) log?.voted(game.name);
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
    if (import.meta.env.DEV && first?.isOwner) log?.happened(what, gameOf(id)?.name ?? String(id), value, players.length);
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
      const names = controls.map(control => control.name).join(" and ").toLowerCase();
      if (job) screen.changed(`Your job is now: ${names}`);
      if (import.meta.env.DEV) log?.role(game.name, names);
      job = held;
    }
    const tilt = hands.tilt.state;
    screen.jobs(jobs, roundHint(controls, meansOf(hands.device, tilt)));
    screen.tilt(tilting && !over ? tiltProblem(tilt) : undefined, tilting && tilt === "ask", tilting && tilt === "on");
    screen.progress(round.ticks / TICKS, game.progress(round));
    screen.back(players.filter(player => player.leaving).length, Math.ceil(players.length / 2), me?.leaving ?? false);
    if (over && hands.playing) hands.stop();
    const [once, often] = game.setbacks ?? [];
    showResult(over ? {
      game: game.name, seconds: round.ticks / TICKS,
      note: once ? `${round.setbacks || "No"} ${round.setbacks === 1 ? once : often}` : "All the pictures found",
    } : undefined);
    screen.loading(!stage.round(game, round, holders, screen.insets()));
  }

  function step(): void {
    const now = performance.now();
    sim.setInput(hands.read((now - last) / 1000));
    last = now;
    sim.frame();
    const players = sim.entities(Player), me = players.find(player => player.isOwner), round = sim.entities(Round)[0];
    const game = round && gameOf(round.game);
    showCount(Session.players.length);
    if (round && game && (Party.phase === Phase.Play || Party.phase === Phase.Result)) showRound(round, game, players, me);
    else showCards(players);
    if (import.meta.env.DEV) log?.frame();
  }

  function tick(): void {
    if (failed) return;
    try {
      step();
    } catch (e) {
      return fail(e, "The game stopped because of an error. The browser console has the details.");
    }
    requestAnimationFrame(tick);
  }
  manageSound();
  tick(); // the cards are there before the room is
  manageRoom();
  if (import.meta.env.DEV) Object.assign(window, { game: { sim, Session, Party, Player, Round, Jobs, hands, stage } }); // for tests/tabs.ts
}

main().catch(e => fail(e, "The game failed to start. The browser console has the details."));
