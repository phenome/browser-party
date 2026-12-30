// Turns how a phone is held into a tilt, and says why there is none.

/** Degrees. Tilting this far is the maximum, and the first ones do nothing. */
export const FULL_TILT = 15;
export const REST_TILT = 1.5;
/** Seconds in which the smoothed tilt covers most of the way to a new one. */
const SMOOTHING = 0.07;
const SILENT_MS = 1000;
/** After the screen turned, readings are ignored this long: the phone is still moving. */
const TURNING_MS = 350;

export type Direction = readonly [x: number, y: number, z: number];

const RADIANS = Math.PI / 180;
const dot = (a: Direction, b: Direction) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Direction, b: Direction): Direction =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The way up as the screen sees it: x to its right, y to its top, z out of it. `beta` and `gamma` are a reading's
 * angles in degrees. They jump when the phone is near upright, and this doesn't. `turned` is the screen's angle.
 */
export function wayUp(beta: number, gamma: number, turned: number): Direction {
  const b = beta * RADIANS, g = gamma * RADIANS, t = turned * RADIANS;
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g);
  return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z];
}

/** Degrees that the phone leans to its right and away from the player, since it was `level`. */
export function leanFrom(level: Direction, up: Direction): { right: number; forward: number } {
  // The screen's right-hand direction, made level. On its side it has none, so its top edge stands in.
  const side: Direction = Math.abs(level[0]) < 0.95 ? [1, 0, 0] : [0, 1, 0];
  const along = dot(side, level);
  const flat: Direction = [side[0] - along * level[0], side[1] - along * level[1], side[2] - along * level[2]];
  const length = Math.hypot(...flat);
  const right: Direction = [flat[0] / length, flat[1] / length, flat[2] / length];
  const angle = (axis: Direction) => -Math.atan2(dot(up, axis), dot(up, level)) / RADIANS;
  return { right: angle(right), forward: angle(cross(level, right)) };
}

/** What a lean in degrees asks for, from -1 to 1. */
export function tiltAmount(degrees: number): number {
  const far = Math.abs(degrees);
  return far <= REST_TILT ? 0 : Math.sign(degrees) * Math.min(1, (far - REST_TILT) / (FULL_TILT - REST_TILT));
}

/**
 * "none": this is no phone, so tilting is never mentioned. "ask": the system wants a tap before it asks the player.
 * "ready": it may be used. "waiting": no reading came yet. "on": it works. "refused": the player or the system said no.
 * "failed": asking went wrong. "silent": allowed, but no reading comes.
 */
export type TiltState = "none" | "ask" | "ready" | "waiting" | "on" | "refused" | "failed" | "silent";

/** iPhones and iPads have this. */
type Asks = { requestPermission?: () => Promise<PermissionState> };

const screenAngle = () => screen.orientation?.angle ?? ((window as { orientation?: number }).orientation ?? 0);

export class Tilt {
  /** Hears each new state, and what the browser said if asking failed. */
  onState = (_state: TiltState, _reason?: string) => {};
  #state: TiltState;
  #level: Direction | undefined;
  #up: Direction | undefined;
  #x = 0;
  #y = 0;
  #on = false;
  #turnedAt = -Infinity;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(phone: boolean) {
    this.#state = !phone ? "none" : this.#asker() ? "ask" : "ready";
  }

  get state(): TiltState { return this.#state; }

  #asker(): (() => Promise<PermissionState>) | undefined {
    const events = (window as { DeviceOrientationEvent?: Asks }).DeviceOrientationEvent;
    return events?.requestPermission?.bind(events);
  }

  #become(state: TiltState, reason?: string): void {
    if (state === this.#state) return;
    this.#state = state;
    this.onState(state, reason);
  }

  /** Asks for permission if that is needed. Call it in a tap, or the system refuses without asking. */
  async ask(): Promise<void> {
    if (this.#state !== "ask") return;
    try {
      const answer = await this.#asker()!();
      this.#become(answer === "granted" ? "ready" : "refused");
    } catch (e) {
      this.#become("failed", e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    }
    if (this.#on) this.#listen();
  }

  /** A round starts. The way the phone is held now is level. */
  start(): void {
    this.#on = true;
    this.level();
    this.#listen();
  }
  stop(): void {
    this.#on = false;
    clearTimeout(this.#timer);
    window.removeEventListener("deviceorientation", this.#read);
    if (["waiting", "on", "silent"].includes(this.#state)) this.#become("ready");
    this.letGo();
  }

  #listen(): void {
    if (this.#state !== "ready") return;
    window.addEventListener("deviceorientation", this.#read);
    this.#become("waiting");
    this.#expect();
  }
  /** Gives up on readings after a while, but not while the page is hidden, when there are none. */
  #expect(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#state !== "waiting") return;
      if (document.visibilityState === "hidden") this.#expect();
      else this.#become("silent");
    }, SILENT_MS);
  }

  readonly #read = ({ beta, gamma }: DeviceOrientationEvent): void => {
    if (beta === null || gamma === null) return; // the browser has no sensor to ask
    clearTimeout(this.#timer);
    this.#up = wayUp(beta, gamma, screenAngle());
    this.#become("on");
  };

  /** The way the phone is held at the next reading is level. */
  level(): void {
    this.#level = this.#up = undefined;
    this.letGo();
  }
  letGo(): void { this.#x = this.#y = 0; }
  /** The screen turned. It stays level as it was held toward the player. */
  turned(): void {
    this.#turnedAt = performance.now();
    this.letGo();
  }

  /** The smoothed tilt, `seconds` after the last call. */
  read(seconds: number): { x: number; y: number } {
    if (this.#state === "on" && this.#up && performance.now() - this.#turnedAt > TURNING_MS) {
      this.#level ??= this.#up;
      const { right, forward } = leanFrom(this.#level, this.#up);
      const part = 1 - Math.exp(-seconds / SMOOTHING);
      this.#x += (tiltAmount(right) - this.#x) * part;
      this.#y += (tiltAmount(forward) - this.#y) * part;
    }
    return { x: this.#x, y: this.#y };
  }
}
