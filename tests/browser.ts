// Opens the game in headless Chromium, one browser a player: a tab in the background stops drawing.
import { writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Browser, type BrowserContextOptions, type CDPSession, type Page } from "playwright-core";
import type { PlayerInput } from "../src/input.ts";
import type { Cube } from "../src/sim/cube.ts";
import type { Player } from "../src/sim/player.ts";
import type { Session, Simulation } from "@purrnet/cheetah";

declare global {
  interface Window {
    /** src/main.ts puts this there on the dev server. */
    game: { sim: Simulation; Session: typeof Session; Player: typeof Player; Cube: typeof Cube; input: PlayerInput };
    /** Set by `Tab.open` for `disconnect`. */
    links: { close(): void }[];
    offline: boolean;
  }
}

export const GPU = ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-angle=vulkan", "--ignore-gpu-blocklist", "--disable-vulkan-surface"];

export const PHONE: BrowserContextOptions = {
  viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
};

export type Spot = { x: number; y: number; z: number };
/** Where a player is and the direction they face. */
export interface Craft { at: Spot; facing: Spot }
export interface Seen { me: Craft | null; others: Craft[]; players: number; turn: number; at: number; room: string }

export class Tab {
  readonly errors: string[] = [];
  readonly #browser: Browser;
  readonly page: Page;
  #cdp: CDPSession | undefined;
  #fingers: number[] = [];

  private constructor(browser: Browser, page: Page) {
    this.#browser = browser;
    this.page = page;
    page.on("pageerror", e => this.errors.push(String(e)));
    page.on("console", m => { if (m.type() === "error") this.errors.push(m.text()); });
  }

  static async open(url: string, flags: readonly string[] = GPU, device: BrowserContextOptions = { viewport: { width: 960, height: 600 } }): Promise<Tab> {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--headless=new", "--mute-audio", ...flags] });
    try {
      const page = await browser.newPage(device);
      const tab = new Tab(browser, page);
      await page.addInitScript(() => {
        window.links = [];
        window.offline = false;
        const record = <T extends new (...args: any[]) => { close(): void }>(kind: T): T => new Proxy(kind, {
          construct(target, args) {
            if (String(args[0]).includes(location.host)) return new target(...args); // Vite's own
            if (window.offline) throw new Error("offline");
            const link = new target(...args);
            window.links.push(link);
            return link;
          },
        });
        window.WebSocket = record(WebSocket);
        window.RTCPeerConnection = record(RTCPeerConnection);
      });
      await page.goto(url);
      return tab;
    } catch (e) {
      await browser.close();
      throw e;
    }
  }

  /** Closes the tab as a player does. `close` kills the browser, which the relay takes half a minute to notice. */
  leave = () => this.page.close({ runBeforeUnload: true });
  close = () => this.#browser.close();

  /** Cuts the page off from the relay, or lets it connect again. */
  disconnect = () => this.page.evaluate(() => {
    window.offline = true;
    for (const link of window.links) link.close();
  });
  reconnect = () => this.page.evaluate(() => { window.offline = false; });

  panel = () => this.page.locator("#room").innerText();
  press = (name: string) => this.page.getByRole("button", { name }).click();

  async waitForPanel(words: RegExp, timeout = 30_000): Promise<void> {
    await until(async () => words.test(await this.panel()), timeout, async () => `the panel to say ${words}. It says: ${await this.panel()}`);
  }

  see = (): Promise<Seen> => this.page.evaluate(() => {
    const { sim, Session, Player, Cube } = window.game;
    const craft = ({ position: { x, y, z }, rotation: q }: Player) => ({
      at: { x, y, z },
      facing: { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: 2 * (q.x * q.x + q.y * q.y) - 1 },
    });
    const players = [...sim.entities(Player)], mine = players.find(p => p.isOwner), cube = sim.entities(Cube)[0];
    return {
      me: mine ? craft(mine) : null,
      others: players.filter(p => p !== mine).map(craft),
      players: Session.players.length,
      turn: cube ? 2 * Math.atan2(Math.hypot(cube.rotation.x, cube.rotation.y, cube.rotation.z) * Math.sign(cube.rotation.y), cube.rotation.w) : NaN,
      at: performance.timeOrigin + performance.now(),
      room: Session.room,
    };
  });

  async waitToSee(what: string, test: (seen: Seen) => boolean, timeout = 15_000): Promise<Seen> {
    let last: Seen | undefined;
    await until(async () => test(last = await this.see()), timeout, async () => `${what}. Last seen: ${JSON.stringify(last)}`);
    return last!;
  }

  /** Puts these fingers on the screen, moves the ones that are there and lifts those left out. */
  async touch(...fingers: { id: number; x: number; y: number }[]): Promise<void> {
    this.#cdp ??= await this.page.context().newCDPSession(this.page);
    const down = new Set(this.#fingers), stay = fingers.filter(f => down.has(f.id)), fresh = fingers.filter(f => !down.has(f.id));
    const dispatch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", touchPoints: typeof fingers) =>
      this.#cdp!.send("Input.dispatchTouchEvent", { type, touchPoints });
    if (stay.length < down.size) await dispatch("touchEnd", stay);
    if (stay.length) await dispatch("touchMove", stay);
    for (let i = 0; i < fresh.length; i++) await dispatch("touchStart", [...stay, ...fresh.slice(0, i + 1)]);
    this.#fingers = fingers.map(f => f.id);
  }
  /** What the system does when it takes a gesture for itself. */
  async cancelTouch(): Promise<void> {
    await this.#cdp!.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    this.#fingers = [];
  }
  /** What the controls ask for now. */
  asks = () => this.page.evaluate(() => {
    const { forward, right, up, fast, yaw, pitch } = window.game.input.read();
    return { forward, right, up, fast, yaw, pitch };
  });

  async hold(key: string, milliseconds: number): Promise<void> {
    await this.page.keyboard.down(key);
    await sleep(milliseconds);
    await this.page.keyboard.up(key);
  }

  /**
   * The canvas as drawn. A page screenshot shows a WebGPU canvas blank here, so this reads it in the frame that drew it.
   * Returns how many pixels have the color of the player in seat 0 and in seat 1, and saves the picture if given a file.
   */
  async picture(file?: string): Promise<{ pink: number; cyan: number; colors: number }> {
    const { url, ...counts } = await this.page.evaluate(() => new Promise<{ url: string; pink: number; cyan: number; colors: number }>(resolve =>
      requestAnimationFrame(async () => {
        const url = document.querySelector<HTMLCanvasElement>("#view")!.toDataURL();
        const image = new Image(); // drawing the canvas itself on another one gives blank pixels here
        image.src = url;
        await image.decode();
        const copy = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        copy.drawImage(image, 0, 0);
        const { data } = copy.getImageData(0, 0, image.width, image.height);
        let pink = 0, cyan = 0;
        const colors = new Set<number>();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
          colors.add(r << 16 | g << 8 | b);
          if (r > g + 60 && b > g + 25 && r > b + 25) pink++;
          if (g > r + 60 && b > r + 60 && Math.abs(g - b) < 25) cyan++;
        }
        resolve({ url, pink, cyan, colors: colors.size });
      })));
    if (file) await writeFile(file, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
    return counts;
  }
}

export async function until(test: () => Promise<boolean>, timeout: number, waitingFor: () => Promise<string>): Promise<void> {
  const end = performance.now() + timeout;
  while (!await test()) {
    if (performance.now() > end) throw new Error(`Gave up after ${timeout / 1000} s waiting for ${await waitingFor()}`);
    await sleep(50);
  }
}
