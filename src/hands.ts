// What this player does with the device in their hands: keys, a finger or the mouse on the screen, or tilting the phone.
import { Controls } from "./sim/controls.ts";
import { Tilt } from "./tilt.ts";

/** Seconds a key takes to reach the same maximum as a tilt, and to let go of it. */
export const KEY_SECONDS = 0.25;
/** Pixels a drag takes to reach it, and how many of those do nothing. */
export const DRAG_FULL = 80;
export const DRAG_REST = 6;

export type Device = "tilt" | "drag" | "keys" | "button";

const KEYS: Readonly<Record<string, Partial<Record<"x" | "y", number> & Record<"left" | "right", true>>>> = {
  ArrowLeft: { x: -1, left: true }, KeyA: { x: -1, left: true },
  ArrowRight: { x: 1, right: true }, KeyD: { x: 1, right: true },
  ArrowUp: { y: 1 }, KeyW: { y: 1 },
  ArrowDown: { y: -1 }, KeyS: { y: -1 },
  Space: { left: true, right: true },
};

/** Where a held key has moved the control to after `seconds`. */
export function ramp(from: number, wish: number, seconds: number): number {
  const step = seconds / KEY_SECONDS;
  return from + Math.max(-step, Math.min(step, wish - from));
}

/** What a drag of this many pixels asks for, from -1 to 1. */
export function dragAmount(pixels: number): number {
  const far = Math.abs(pixels);
  return far <= DRAG_REST ? 0 : Math.sign(pixels) * Math.min(1, (far - DRAG_REST) / (DRAG_FULL - DRAG_REST));
}

/** Whether this is a phone or a tablet. A computer with a touch screen still has its mouse, so it is none. */
export const isPhone = () => matchMedia("(hover: none) and (pointer: coarse)").matches;

export class Hands {
  readonly tilt = new Tilt(isPhone());
  /** Hears which device the player uses, each time it changes. */
  onDevice = (_device: Device) => {};
  /** The last one used in this round. */
  device: Device | undefined;
  readonly #controls = new Controls();
  readonly #keys = new Set<string>();
  readonly #fingers = new Map<number, { x: number; y: number; fromX: number; fromY: number }>();
  #keyX = 0;
  #keyY = 0;
  #playing = false;
  /** Whether this player's controls are tilts, and not buttons. */
  #tilting = false;

  constructor(readonly canvas: HTMLElement) {
    window.addEventListener("keydown", e => {
      if (!this.#playing || !KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      this.#keys.add(e.code);
    });
    window.addEventListener("keyup", e => this.#keys.delete(e.code));
    canvas.addEventListener("pointerdown", e => {
      if (!this.#playing || e.button !== 0) return;
      this.#fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY });
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
      const finger = this.#fingers.get(e.pointerId);
      if (finger) Object.assign(finger, { x: e.clientX, y: e.clientY });
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      window.addEventListener(end, e => this.#fingers.delete(e.pointerId), true);
    }
    canvas.addEventListener("contextmenu", e => e.preventDefault());

    // Tilting only pauses while the page is hidden: a phone's own question takes the focus, and may not give it back.
    window.addEventListener("blur", () => this.letGo());
    window.addEventListener("pagehide", () => this.letGo());
    document.addEventListener("visibilitychange", () => this.letGo());
    const turned = () => { this.letGo(); this.tilt.turned(); };
    if (screen.orientation) screen.orientation.addEventListener("change", turned);
    else window.addEventListener("orientationchange", turned);
  }

  /** A round starts, and nothing held before it counts. */
  start(): void {
    this.letGo();
    this.device = undefined;
    this.#playing = true;
    this.tilt.start();
  }
  stop(): void {
    this.#playing = false;
    this.tilt.stop();
    this.letGo();
  }
  get playing(): boolean { return this.#playing; }
  /** Tells whether this player's job is a tilt or a button. */
  use(tilting: boolean): void { this.#tilting = tilting; }

  letGo(): void {
    this.#keys.clear();
    this.#fingers.clear();
    this.#keyX = this.#keyY = 0;
    this.tilt.letGo();
  }

  #used(device: Device): void {
    if (device === this.device) return;
    this.device = device;
    this.onDevice(device);
  }

  /** The controls as they are now, `seconds` after the last call. */
  read(seconds: number): Controls {
    const c = this.#controls;
    let x = 0, y = 0;
    c.left = c.right = false;
    for (const code of this.#keys) {
      const key = KEYS[code]!;
      x += key.x ?? 0;
      y += key.y ?? 0;
      c.left ||= key.left ?? false;
      c.right ||= key.right ?? false;
    }
    this.#keyX = ramp(this.#keyX, Math.max(-1, Math.min(1, x)), seconds);
    this.#keyY = ramp(this.#keyY, Math.max(-1, Math.min(1, y)), seconds);
    c.x = this.#keyX;
    c.y = this.#keyY;
    const keys = this.#keys.size > 0;
    if (!keys && c.x === 0 && c.y === 0) {
      const tilt = this.tilt.read(seconds, this.#tilting && this.#fingers.size === 0);
      if (this.#playing && document.visibilityState === "visible") Object.assign(c, tilt);
    }
    // One finger at a time drags, and each presses the half it is on.
    const [finger] = this.#fingers.values();
    if (finger) {
      c.x = dragAmount(finger.x - finger.fromX);
      c.y = dragAmount(finger.fromY - finger.y);
    }
    for (const { x } of this.#fingers.values()) {
      if (x < innerWidth / 2) c.left = true;
      else c.right = true;
    }
    if (this.#playing) {
      if (finger) {
        if (!this.#tilting) this.#used("button");
        else if (c.x || c.y) this.#used("drag");
      } else if (keys) this.#used("keys");
      else if (this.#tilting && (c.x || c.y) && this.tilt.state === "on") this.#used("tilt");
    }
    return c;
  }
}
