// Draws the games on the page's canvas: one of them over all of it, or each in the window of its card.
import { Color, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Scene, WebGPURenderer, type Camera } from "three/webgpu";
import type { Game, Holder, View } from "../games/game.ts";
import { Problem } from "../problem.ts";
import type { Round } from "../sim/round.ts";
import { blockShape, NIGHT, NO_INSETS, type Insets } from "./toys.ts";

/** Phones have up to four pixels in a dot each way, which costs a lot and hardly shows. */
const MOST_PIXELS = 2;

export interface Stage {
  /** "WebGPU" or "WebGL 2", and the graphics card's name if the browser says it. */
  readonly graphics: string;
  /** Gets every game ready to draw, which freezes a slow phone for a moment. Do it before entering a room. */
  prepare(): Promise<void>;
  round(game: Game, round: Round, players: readonly Holder[], insets: Insets): void;
  /** `windows` has each game's place on the page, or nothing if its card has another picture. */
  cards(windows: readonly { game: Game; box: DOMRect }[]): void;
}

// Chromium can answer null while it is still starting up, and Three.js asks only once before it takes WebGL 2.
async function waitForWebGpu(): Promise<void> {
  for (let attempt = 0; attempt < 4 && navigator.gpu; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 300));
    if (await navigator.gpu.requestAdapter().catch(() => null)) return;
  }
}

/** Opens the graphics card, or throws a `Problem`. `onProblem` hears what goes wrong with it later. */
export async function openStage(canvas: HTMLCanvasElement, games: readonly Game[], onProblem: (problem: Problem) => void): Promise<Stage> {
  let renderer: WebGPURenderer;
  const forceWebGL = new URLSearchParams(location.search).has("webgl"); // to try what a browser without WebGPU gets
  if (!forceWebGL) await waitForWebGpu();
  try {
    // Three.js draws with WebGPU, and with WebGL 2 where the browser has no WebGPU.
    renderer = new WebGPURenderer({ canvas, antialias: true, powerPreference: "high-performance", forceWebGL });
    renderer.onDeviceLost = info => onProblem(new Problem("The connection to the graphics card was lost. Reload to start again.", info));
    await renderer.init();
  } catch (cause) {
    throw new Problem("This browser can't draw the game: it has neither WebGPU nor WebGL 2.\nUpdate the browser, or check that hardware acceleration is on.", cause);
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(new Color(NIGHT));
  renderer.autoClear = false;

  const views = new Map<Game, View<Round>>();
  const viewOf = (game: Game) => {
    if (!views.has(game)) views.set(game, game.view());
    return views.get(game)!;
  };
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
  function draw(scene: Scene, camera: Camera, x: number, y: number, wide: number, tall: number): void {
    renderer.setViewport(x, y, wide, tall);
    renderer.setScissor(x, y, wide, tall);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
  }
  function clear(): void {
    renderer.setScissorTest(false); // it still has the last window, which may be off the canvas once a phone has turned
    renderer.clear();
  }
  const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: { adapterInfo?: GPUAdapterInfo } };
  const card = backend.device?.adapterInfo;

  return {
    graphics: [backend.isWebGPUBackend ? "WebGPU" : "WebGL 2", card?.vendor, card?.architecture, card?.description].filter(Boolean).join(" "),
    async prepare() {
      size();
      for (const game of games) {
        const view = viewOf(game);
        view.fit(300, 200, NO_INSETS, true);
        view.show({ round: undefined, players: [], ...time() });
        await renderer.compileAsync(view.scene, view.camera);
        draw(view.scene, view.camera, 0, 0, width, height); // the shadows are only made ready by drawing
        await new Promise(resolve => setTimeout(resolve));
      }
      await renderer.compileAsync(room.scene, room.camera);
    },
    round(game, round, players, insets) {
      size();
      const view = viewOf(game);
      view.fit(width, height, insets, false);
      view.show({ round, players, ...time() });
      clear();
      draw(view.scene, view.camera, 0, 0, width, height);
    },
    cards(windows) {
      size();
      const { now, seconds } = time();
      clear();
      room.move(now, width / height);
      draw(room.scene, room.camera, 0, 0, width, height);
      for (const { game, box } of windows) {
        if (box.bottom <= 0 || box.top >= height || box.width < 1) continue;
        const view = viewOf(game);
        view.fit(box.width, box.height, NO_INSETS, true);
        view.show({ round: undefined, players: [], now, seconds });
        draw(view.scene, view.camera, box.left, box.top, box.width, box.height);
      }
    },
  };
}

/** A few dark blocks that barely move behind the cards, so that they leave the eye to the pictures. */
function backdrop(): { scene: Scene; camera: PerspectiveCamera; move: (now: number, aspect: number) => void } {
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 0.1, 60);
  scene.background = new Color(NIGHT);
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
