// Opens the game in headless Chromium, one browser a player: a tab in the background stops drawing.
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Browser, type BrowserContextOptions, type CDPSession, type Page } from "playwright-core";
import type { Hands } from "../src/hands.ts";
import type { Jobs } from "../src/sim/jobs.ts";
import type { Party } from "../src/sim/party.ts";
import type { Player } from "../src/sim/player.ts";
import type { Round } from "../src/sim/round.ts";
import type { Stage } from "../src/view/stage.ts";
import type { Sight } from "./pilots.ts";
import type { Session, Simulation } from "@purrnet/cheetah";

declare global {
  interface Window {
    /** src/main.ts puts this there on the dev server. */
    game: { sim: Simulation; Session: typeof Session; Party: typeof Party; Player: typeof Player; Round: typeof Round; Jobs: typeof Jobs; hands: Hands; stage: Stage };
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

export const PHASES = ["vote", "tie", "play", "result"] as const;
/** What the match is like on one screen. */
export interface Seen {
  phase: (typeof PHASES)[number];
  /** Ticks left, the game that is played, and the one a tie has lit. */
  left: number; game: number; lit: number;
  room: string;
  /** By seat. `me` marks this page's. */
  players: { seat: number; me: boolean; vote: number; team: number; job: number; ready: boolean; x: number; y: number; left: boolean; right: boolean }[];
  round: (Sight & { setbacks: number; done: boolean; held: number }) | null;
}

export class Tab {
  readonly errors: string[] = [];
  readonly #browser: Browser;
  readonly page: Page;
  #cdp: Promise<CDPSession> | undefined;
  #fingers: number[] = [];
  /** Reading the canvas for a picture stops the page, for seconds while other browsers are busy. */
  #pictured = false;
  get touching(): boolean { return this.#fingers.length > 0; }

  private constructor(browser: Browser, page: Page) {
    this.#browser = browser;
    this.page = page;
    page.on("pageerror", e => this.errors.push(String(e)));
    page.on("console", m => {
      if (m.type() !== "error" || this.#pictured && /this machine stood still/.test(m.text())) return;
      this.errors.push(m.text());
    });
  }

  static async open(url: string, flags: readonly string[] = GPU, device: BrowserContextOptions = { viewport: { width: 960, height: 600 } }, ...before: ((() => void) | undefined)[]): Promise<Tab> {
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
      for (const script of before) if (script) await page.addInitScript(script);
      await page.goto(url);
      return tab;
    } catch (e) {
      await browser.close();
      throw e;
    }
  }

  /** Closes the tab as a player does, so that the relay hears of it at once. */
  async leave(): Promise<void> {
    if (this.page.isClosed()) return;
    const closed = this.page.waitForEvent("close", { timeout: 2000 }).catch(() => {});
    await this.page.close({ runBeforeUnload: true });
    await closed;
  }
  /** Leaves and closes the browser. Only killing it would keep its room for another half a minute, and a network may have only a few. */
  async close(): Promise<void> {
    this.freeze();
    await this.leave().catch(() => {});
    await this.#browser.close();
  }

  /** Cuts the page off from the relay, or lets it connect again. */
  disconnect = () => this.page.evaluate(() => {
    window.offline = true;
    for (const link of window.links) link.close();
  });
  reconnect = () => this.page.evaluate(() => { window.offline = false; });

  panel = () => this.page.locator("#room").innerText();
  press = (name: string) => this.page.getByRole("button", { name, exact: true }).click();

  async waitForPanel(words: RegExp, timeout = 30_000): Promise<void> {
    await until(async () => words.test(await this.panel()), timeout, async () => `the panel to say ${words}. It says: ${await this.panel()}`);
  }

  see = (): Promise<Seen> => this.page.evaluate(phases => {
    const { sim, Session, Party, Player, Round } = window.game;
    const round = [...sim.entities(Round)][0] as (Round & Record<string, any>) | undefined;
    return {
      phase: phases[Party.phase]!, left: Party.left, game: Party.game, lit: Party.lit, room: Session.room,
      players: [...sim.entities(Player)].map(({ seat, isOwner, vote, team, job, ready, x, y, left, right }) => ({ seat, me: isOwner, vote, team, job, ready, x, y, left, right })).sort((a, b) => a.seat - b.seat),
      round: round ? {
        seed: round.seed, level: round.level,
        x: round.position.x, y: round.position.y, z: round.position.z, vx: round.velocity?.x ?? 0, vy: round.velocity?.y ?? 0,
        progress: round.progress, angle: round.angle ?? 0, spin: round.spin ?? 0, yaw: round.yaw ?? 0, pitch: round.pitch ?? 0, roll: round.roll ?? 0,
        ticks: round.ticks, setbacks: round.setbacks, done: round.done, held: round.held ?? 0,
      } : null,
    };
  }, PHASES);

  async waitToSee(what: string, test: (seen: Seen) => boolean, timeout = 15_000): Promise<Seen> {
    let last: Seen | undefined;
    await until(async () => await this.page.evaluate(() => !!window.game) && test(last = await this.see()), timeout, async () => `${what}. Last seen: ${JSON.stringify(last)}`);
    return last!;
  }

  #send: CDPSession["send"] = async (method, params) => (await (this.#cdp ??= this.page.context().newCDPSession(this.page))).send(method, params);

  /** Holds the phone so. `beta` is how far its top edge is raised and `gamma` how far its left one is, in degrees. */
  async hold(beta: number, gamma: number): Promise<void> {
    this.#held = { beta, gamma };
    await this.#tremble();
    this.#hand ??= setInterval(() => void this.#tremble().catch(() => {}), 300); // the page may be gone
  }
  /** Nobody's hand is quite still. */
  #tremble = () => {
    const { beta, gamma } = this.#held, off = this.#shake = -this.#shake;
    return this.#send("DeviceOrientation.setDeviceOrientationOverride", { alpha: 0, beta: beta + off, gamma });
  };
  #held = { beta: 0, gamma: 0 };
  #shake = 0.1;
  #hand: ReturnType<typeof setInterval> | undefined;
  /** The sensor goes on saying the same. */
  freeze(): void {
    clearInterval(this.#hand);
    this.#hand = undefined;
  }
  /** Turns the phone, and its screen with it. */
  async turn(onItsSide: boolean): Promise<void> {
    const { width, height } = this.page.viewportSize()!, long = Math.max(width, height), short = Math.min(width, height);
    await this.page.setViewportSize(onItsSide ? { width: long, height: short } : { width: short, height: long });
    await this.page.waitForFunction(([wide, angle]) => innerWidth === wide && screen.orientation.angle === angle, onItsSide ? [long, 90] : [short, 0]);
  }
  /** Puts exactly these keys down. */
  async keys(...codes: string[]): Promise<void> {
    for (const code of [...this.#down]) if (!codes.includes(code)) { this.#down.delete(code); await this.page.keyboard.up(code); }
    for (const code of codes) if (!this.#down.has(code)) { this.#down.add(code); await this.page.keyboard.down(code); }
  }
  readonly #down = new Set<string>();

  /** Puts these fingers on the screen, moves the ones that are there and lifts those left out. */
  async touch(...fingers: { id: number; x: number; y: number }[]): Promise<void> {
    const down = new Set(this.#fingers), stay = fingers.filter(f => down.has(f.id)), fresh = fingers.filter(f => !down.has(f.id));
    const dispatch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", touchPoints: typeof fingers) =>
      this.#send("Input.dispatchTouchEvent", { type, touchPoints });
    if (stay.length < down.size) await dispatch("touchEnd", stay);
    if (stay.length) await dispatch("touchMove", stay);
    for (let i = 0; i < fresh.length; i++) await dispatch("touchStart", [...stay, ...fresh.slice(0, i + 1)]);
    this.#fingers = fingers.map(f => f.id);
  }
  /** What the system does when it takes a gesture for itself. */
  async cancelTouch(): Promise<void> {
    await this.#send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    this.#fingers = [];
  }
  /** Does something and returns pictures of all that the player saw meanwhile. The canvas is only in them if WebGL draws it. */
  async watch(act: () => Promise<void>): Promise<string[]> {
    const frames: string[] = [], cdp = await this.page.context().newCDPSession(this.page);
    const keep = ({ data, sessionId }: { data: string; sessionId: number }) => {
      frames.push(data);
      void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    };
    cdp.on("Page.screencastFrame", keep);
    await cdp.send("Page.startScreencast", { format: "png", maxWidth: 360, maxHeight: 740 });
    await act();
    await cdp.send("Page.stopScreencast");
    await cdp.detach();
    return frames;
  }
  /** What the controls ask for now. */
  asks = () => this.page.evaluate(() => {
    const { x, y, left, right } = window.game.hands.read(0);
    return { x, y, left, right };
  });

  /**
   * The page as the player sees it. A page screenshot shows the canvas blank here, so this reads it in the frame that drew
   * it and puts that picture in its place. Returns how many colors the canvas has.
   */
  async picture(file?: string): Promise<number> {
    this.#pictured = true;
    const colors = await this.page.evaluate(() => new Promise<number>(resolve => requestAnimationFrame(async () => {
      const image = new Image(), view = document.querySelector<HTMLCanvasElement>("#view")!;
      image.id = "still";
      image.src = view.toDataURL();
      await image.decode();
      image.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none";
      view.after(image);
      const copy = new OffscreenCanvas(200, 200).getContext("2d")!;
      copy.drawImage(image, 0, 0, 200, 200);
      const { data } = copy.getImageData(0, 0, 200, 200), colors = new Set<number>();
      for (let i = 0; i < data.length; i += 4) colors.add(data[i]! << 16 | data[i + 1]! << 8 | data[i + 2]!);
      resolve(colors.size);
    })));
    if (file) await this.page.screenshot({ path: file });
    await this.page.evaluate(() => document.querySelector("#still")?.remove());
    return colors;
  }
}

export async function until(test: () => Promise<boolean>, timeout: number, waitingFor: () => Promise<string>): Promise<void> {
  const end = performance.now() + timeout;
  while (!await test()) {
    if (performance.now() > end) throw new Error(`Gave up after ${timeout / 1000} s waiting for ${await waitingFor()}`);
    await sleep(50);
  }
}
