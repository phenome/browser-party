// Puts the parts together: the match (sim/), the room, the input and the drawing.
import { PurrError, Session, Simulation, Vec3 } from "@purrnet/cheetah";
import { game } from "./game/game.js";
import { PlayerInput } from "./input.ts";
import { Problem } from "./problem.ts";
import { openGpu } from "./render/gpu.ts";
import { createRenderer, type Ship } from "./render/renderer.ts";
import { joinRoom, onRoomLost, openRoom, type RoomFailure, type RoomResult } from "./room.ts";
import { showAlone, showBusy, showCount, showFailure, showFatal, showRoom } from "./screen.ts";
import { HOSTING } from "./settings.ts";
import { Cube } from "./sim/cube.ts";
import { Player } from "./sim/player.ts";
import { addTouchControls } from "./touch.ts";

/** Reports the session to the dev server. The game plays on without it, and a build has none of it. */
const log = import.meta.env.DEV ? await import("../devlog/page.ts").catch(() => undefined) : undefined;

/** By seat: pink, cyan, lime and white, which the cube's sides aren't. */
const COLORS: readonly Ship["color"][] = [[1, 0.2, 0.5], [0.1, 0.85, 0.9], [0.6, 1, 0.1], [0.9, 0.9, 0.9]];
const CUBE_CENTER = new Vec3(0, 2, 0);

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
    return await Simulation.load(game, {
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

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!;
  // First, so that a page that can't draw doesn't take a place in the room.
  const device = await openGpu(problem => fail(problem, problem.message));
  if (import.meta.env.DEV) log?.graphics(device.adapterInfo);
  const draw = await createRenderer(canvas, device);
  const sim = await loadMatch(canvas);
  if (failed) return;
  if (import.meta.env.DEV) log?.match(sim);
  const input = new PlayerInput(canvas);
  addTouchControls(canvas, input);
  let eye = new Vec3(4, 3.5, 7);
  let arriving = true;
  input.face(eye, CUBE_CENTER);
  Session.onConnected(() => { arriving = true; });

  function step(): void {
    sim.setInput(input.read());
    sim.frame();
    const players = sim.entities(Player);
    const me = players.find(player => player.isOwner);
    if (me) {
      eye = me.position;
      if (arriving) input.face(eye, CUBE_CENTER);
      arriving = false;
    }
    if (import.meta.env.DEV) log?.frame(input.controls, me?.position);
    showCount(Session.players.length);
    draw({
      view: { eye, yaw: input.controls.yaw, pitch: input.controls.pitch },
      cube: sim.entities(Cube)[0],
      ships: players.filter(player => player !== me).map(player => (
        { position: player.position, rotation: player.rotation, color: COLORS[player.seat]! })),
    });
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
  requestAnimationFrame(tick);
  manageRoom();
  if (import.meta.env.DEV) Object.assign(window, { game: { sim, Session, Player, Cube, input } }); // for tests/tabs.ts
}

main().catch(e => fail(e, "The game failed to start. The browser console has the details."));
