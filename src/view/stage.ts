// Draws the games on the page's canvas: one of them over all of it, or each in the window of its card.
import { Color, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Scene, WebGPURenderer, type Camera } from "three/webgpu";
import type { Game, Push, View } from "../games/game.ts";
import { Problem } from "../problem.ts";
import type { Round } from "../sim/round.ts";
import { blockShape, NIGHT, NO_INSETS, type Insets } from "./toys.ts";

/** Phones have up to four pixels in a dot each way, which costs a lot and hardly shows. */
const MOST_PIXELS = 2;

export interface Stage {
  /** "WebGPU" or "WebGL 2", and the graphics card's name if the browser says it. */
  readonly graphics: string;
  /** Loads a game's drawing and gets it ready, once. Call it as soon as somebody votes for the game. */
  need(game: Game): void;
  /** Draws the round, and answers false while the game isn't ready. Throws why if it couldn't be loaded. */
  round(game: Game, round: Round, pushes: readonly Push[], insets: Insets): boolean;
  /** `windows` has each game's place on the page, or nothing if its card has another picture. None is drawn outside the
   * `list`, whose cards can be scrolled partly out of it. */
  cards(windows: readonly { game: Game; box: DOMRect }[], list: DOMRect): void;
}

// Chromium can answer null while it is still starting up, and Three.js asks only once before it takes WebGL 2.
async function waitForWebGpu(): Promise<void> {
  for (let attempt = 0; attempt < 4 && navigator.gpu; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 300));
    if (await navigator.gpu.requestAdapter().catch(() => null)) return;
  }
}

/** How often a game's file is asked for, and the milliseconds in between. */
const TRIES = 3, PAUSE = 1000;

async function load(game: Game): Promise<View<Round>> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await game.view();
    } catch (cause) {
      if (attempt === TRIES) throw new Problem("drawing", cause);
      await new Promise(resolve => setTimeout(resolve, PAUSE));
    }
  }
}

const night = new Color(NIGHT);
/** A round has the navy of the page behind it. A card's picture is drawn over the backdrop. */
function fit(view: View<Round>, width: number, height: number, insets: Insets, card: boolean): void {
  view.scene.background = card ? null : night;
  view.fit(width, height, insets, card);
}

/** Opens the graphics card, or throws a `Problem`. `onProblem` hears what goes wrong with it later. */
export async function openStage(canvas: HTMLCanvasElement, onProblem: (problem: Problem) => void): Promise<Stage> {
  let renderer: WebGPURenderer;
  const forceWebGL = new URLSearchParams(location.search).has("webgl"); // to try what a browser without WebGPU gets
  if (!forceWebGL) await waitForWebGpu();
  try {
    // Three.js draws with WebGPU, and with WebGL 2 where the browser has no WebGPU.
    renderer = new WebGPURenderer({ canvas, antialias: true, powerPreference: "high-performance", forceWebGL });
    renderer.onDeviceLost = info => onProblem(new Problem("graphicsLost", info));
    await renderer.init();
  } catch (cause) {
    throw new Problem("noGraphics", cause);
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(night);
  renderer.autoClear = false;

  /** A game that was asked for. It has no view while it loads, and `drawn` is whether it was drawn before. */
  const slots = new Map<Game, { view?: View<Round>; drawn?: boolean; failure?: unknown }>();
  function need(game: Game): void {
    if (slots.has(game) && !slots.get(game)!.failure) return;
    const slot: NonNullable<ReturnType<typeof slots.get>> = {};
    slots.set(game, slot);
    void load(game).then(async view => {
      fit(view, 300, 200, NO_INSETS, true);
      view.show({ round: undefined, pushes: [], now: 0, seconds: 0 });
      await renderer.compileAsync(view.scene, view.camera);
      slot.view = view;
    }).catch(failure => {
      console.warn(`${game.key} can't be drawn:`, failure);
      slot.failure = failure;
    });
  }
  const room = backdrop();
  let last = performance.now();
  let width = 0, height = 0;

  function size(): void {
    const ratio = Math.min(MOST_PIXELS, devicePixelRatio), { clientWidth, clientHeight } = canvas;
    if (width === clientWidth && height === clientHeight && renderer.getPixelRatio() === ratio) return;
    width = clientWidth;
    height = clientHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
  }
  function time(): { now: number; seconds: number } {
    const now = performance.now(), seconds = Math.min(0.1, (now - last) / 1000);
    last = now;
    return { now: now / 1000, seconds };
  }
  /** Only what is between `from` and `to`, down the page, is drawn. */
  function draw(scene: Scene, camera: Camera, x: number, y: number, wide: number, tall: number, from = y, to = y + tall): void {
    renderer.setViewport(x, y, wide, tall);
    renderer.setScissor(x, from, wide, to - from);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
  }
  function clear(): void {
    renderer.setScissorTest(false); // it still has the last window, which may be off the canvas once a phone has turned
    renderer.clear();
  }
  function behind(now: number): void {
    clear();
    room.move(now, width / height);
    draw(room.scene, room.camera, 0, 0, width, height);
  }
  const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: { adapterInfo?: GPUAdapterInfo } };
  const card = backend.device?.adapterInfo;

  return {
    graphics: [backend.isWebGPUBackend ? "WebGPU" : "WebGL 2", card?.vendor, card?.architecture, card?.description].filter(Boolean).join(" "),
    need,
    round(game, round, pushes, insets) {
      const slot = slots.get(game);
      if (slot?.failure) throw slot.failure;
      size();
      const { now, seconds } = time();
      if (!slot?.view) {
        behind(now);
        return false;
      }
      const { view } = slot;
      fit(view, width, height, insets, false);
      view.show({ round, pushes, now, seconds });
      clear();
      draw(view.scene, view.camera, 0, 0, width, height);
      return slot.drawn = true;
    },
    cards(windows, list) {
      size();
      const { now, seconds } = time();
      // Drawing a game for the first time takes a moment, because its shadows are made ready. So that is done here, in one
      // dot that the backdrop then covers, and not as the round starts.
      const fresh = [...slots.values()].find(slot => slot.view && !slot.drawn);
      if (fresh) {
        draw(fresh.view!.scene, fresh.view!.camera, 0, 0, 1, 1);
        fresh.drawn = true;
      }
      behind(now);
      for (const { game, box } of windows) {
        const from = Math.max(0, box.top, list.top), to = Math.min(height, box.bottom, list.bottom);
        if (to - from < 1 || box.width < 1) continue;
        if (!slots.has(game)) need(game);
        const view = slots.get(game)?.view;
        if (!view) continue;
        fit(view, box.width, box.height, NO_INSETS, true);
        view.show({ round: undefined, pushes: [], now, seconds });
        draw(view.scene, view.camera, box.left, box.top, box.width, box.height, from, to);
      }
    },
  };
}

/** A few dark blocks that barely move behind the cards, so that they leave the eye to the pictures. */
function backdrop(): { scene: Scene; camera: PerspectiveCamera; move: (now: number, aspect: number) => void } {
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 0.1, 60);
  scene.background = night;
  scene.add(new HemisphereLight("#ffffff", "#8090c0", 1.6));
  camera.position.z = 14;
  const shape = blockShape(1, 1, 1, 0.2), material = new MeshStandardMaterial({ color: "#0b2c70", roughness: 1 });
  const blocks = Array.from({ length: 7 }, (_, i) => {
    const mesh = new Mesh(shape, material);
    mesh.scale.setScalar(0.8 + (i * 7 % 5) * 0.3);
    scene.add(mesh);
    return mesh;
  });
  return {
    scene, camera,
    move(now, aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      blocks.forEach((mesh, i) => {
        const across = ((i * 0.618) % 1 - 0.5) * 11 * Math.max(0.7, aspect), up = ((i * 0.377 + now * 0.004) % 1 - 0.5) * 14;
        mesh.position.set(across, up, -2 - i % 3);
        mesh.rotation.set(now * 0.03 + i, now * 0.04 + i * 2, 0);
      });
    },
  };
}
