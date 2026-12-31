// Turns how a phone is held into a tilt, and says why there is none.

/** Degrees. Tilting this far is the maximum, and the first ones do nothing. */
export const FULL_TILT = 15;
export const REST_TILT = 1.5;
/** Seconds in which the smoothed tilt covers most of the way to a new one. */
const SMOOTHING = 0.07;
/** The same for how the phone is held in general, which is level when a round starts. One moment would be too crooked. */
const STEADY = 0.3;
/** Nobody holds a phone the whole round as they did at its start. So the level follows them: slowly, in this many
 * seconds, and hardly at all while they lean on purpose. It follows at once when they lean further than LEASH degrees,
 * which nobody needs to. */
const FOLLOWING = 20;
const FOLLOWING_LEAN = 120;
const ON_PURPOSE = 8;
export const LEASH = 25;
/** And for the pull of the earth, which the other sensor feels along with every shake. */
const GRAVITY = 0.1;
const SILENT_MS = 1000;
/** A sensor in a hand never says the same for this long, so it is stuck, or the phone lies somewhere. */
export const STILL_MS = 3000;
const STUCK_MS = 1000;
/** After the screen turned, readings are ignored this long: the phone is still moving. */
const TURNING_MS = 350;

export type Direction = readonly [x: number, y: number, z: number];

const RADIANS = Math.PI / 180;
const dot = (a: Direction, b: Direction) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Direction, b: Direction): Direction =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A direction as the screen sees it, from one as the phone does. `turned` is the screen's angle in degrees. */
export function onScreen([x, y, z]: Direction, turned: number): Direction {
  const t = turned * RADIANS;
  return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t), z];
}

/**
 * The way up as the screen sees it: x to its right, y to its top, z out of it. `beta` and `gamma` are a reading's
 * angles in degrees. They jump when the phone is near upright, and this doesn't. `turned` is the screen's angle.
 */
export function wayUp(beta: number, gamma: number, turned: number): Direction {
  const b = beta * RADIANS, g = gamma * RADIANS;
  return onScreen([-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)], turned);
}

/** The direction this part of the way from one to another, from 0 to 1. */
export function between(from: Direction, to: Direction, part: number): Direction {
  const at: Direction = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part, from[2] + (to[2] - from[2]) * part];
  const length = Math.hypot(...at);
  return length < 1e-6 ? to : [at[0] / length, at[1] / length, at[2] / length];
}

/** What is level `seconds` later, for a phone that is held like this. */
export function follow(level: Direction, up: Direction, seconds: number): Direction {
  const far = Math.acos(Math.max(-1, Math.min(1, dot(level, up)))) / RADIANS;
  if (far > LEASH) return between(level, up, 1 - LEASH / far);
  return between(level, up, 1 - Math.exp(-seconds / (far > ON_PURPOSE ? FOLLOWING_LEAN : FOLLOWING)));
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
 * "waiting": no reading came yet. "on": it works. "refused": the player or the system said no. "failed": asking went
 * wrong. "silent": allowed, but no reading comes. "still": the readings don't change during a round.
 */
export type TiltState = "none" | "ask" | "waiting" | "on" | "refused" | "failed" | "silent" | "still";
/** The states in which the player has to drag. */
export type TiltProblem = "refused" | "failed" | "silent" | "still";
export const isProblem = (state: TiltState): state is TiltProblem => ["refused", "failed", "silent", "still"].includes(state);

/** iPhones, iPads and newer Chromes have this. */
type Asks = { requestPermission?: () => Promise<PermissionState> };

/** Only the browsers of iPhones and iPads know this property. Their sensor measures the pull the other way round. */
const PULL_SIGN = globalThis.CSS?.supports("-webkit-touch-callout", "none") ? -1 : 1;

/** Whether the browser lets the page feel the tilt without a question. Safari doesn't know what is asked here. */
async function isAllowed(): Promise<boolean> {
  try {
    const answers = await Promise.all(["accelerometer", "gyroscope"].map(name => navigator.permissions.query({ name: name as PermissionName })));
    return answers.every(({ state }) => state === "granted");
  } catch {
    return false;
  }
}

const screenAngle = () => screen.orientation?.angle ?? ((window as { orientation?: number }).orientation ?? 0);

/** What a sensor said last, and when it last said something else. */
class Sensor {
  up: Direction | undefined;
  changedAt = -Infinity;
  /** Whether it said the same for so long since its first word that it can't have been in a hand. */
  stuck = false;
  #since = 0;
  #said = "";
  /** Returns whether this differs from the last reading. The first one doesn't: a stuck sensor has one too. */
  hear(said: string, up: Direction): boolean {
    const changed = this.#said !== "" && said !== this.#said;
    if (this.#said === "") this.#since = performance.now();
    if (this.changedAt === -Infinity) this.stuck = performance.now() - this.#since > STUCK_MS;
    this.#said = said;
    this.up = up;
    if (changed) this.changedAt = performance.now();
    return changed;
  }
  get alive(): boolean { return performance.now() - this.changedAt < STILL_MS; }
}

export class Tilt {
  /** Hears each new state, and what the browser said if asking failed. */
  onState = (_state: TiltState, _reason?: string) => {};
  #state: TiltState = "none";
  /** The browser's own idea of how the phone is held, and the pull of the earth for phones that have only that. */
  readonly #angles = new Sensor();
  readonly #pull = new Sensor();
  #using: Sensor | undefined;
  #pulledAt = 0;
  #steady: Direction | undefined;
  #level: Direction | undefined;
  #x = 0;
  #y = 0;
  /** Whether a round is played, and since when the player should be moving the phone. */
  #on = false;
  #since = 0;
  #turnedAt = -Infinity;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(phone: boolean) {
    if (!phone) return;
    // It listens now if it may, so that the cards already say it if tilting doesn't work.
    if (!this.#asker()) {
      this.#listen();
      return;
    }
    this.#state = "ask";
    void isAllowed().then(allowed => { if (allowed && this.#state === "ask") this.#listen(); });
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
      if (this.#state !== "ask") return; // it was allowed already
      if (answer === "granted") this.#listen();
      else this.#become("refused");
    } catch (e) {
      this.#become("failed", e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    }
  }

  /** A round starts. The way the phone has been held is level. */
  start(): void {
    this.#on = true;
    this.#since = performance.now();
    this.level();
  }
  stop(): void {
    this.#on = false;
    this.letGo();
  }

  #listen(): void {
    window.addEventListener("deviceorientation", this.#readAngles);
    window.addEventListener("devicemotion", this.#readPull);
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

  readonly #readAngles = ({ beta, gamma }: DeviceOrientationEvent): void => {
    if (beta === null || gamma === null) return; // the browser has no sensor to ask
    this.#heard(this.#angles, `${beta} ${gamma}`, wayUp(beta, gamma, screenAngle()));
  };
  readonly #readPull = ({ accelerationIncludingGravity: pull }: DeviceMotionEvent): void => {
    if (!pull || pull.x === null || pull.y === null || pull.z === null) return;
    const length = Math.hypot(pull.x, pull.y, pull.z);
    if (length < 1) return; // it falls
    const by = PULL_SIGN / length, now = performance.now();
    const up = onScreen([pull.x * by, pull.y * by, pull.z * by], screenAngle());
    const before = this.#pull.up, part = 1 - Math.exp(-(now - this.#pulledAt) / 1000 / GRAVITY);
    this.#pulledAt = now;
    this.#heard(this.#pull, `${pull.x} ${pull.y} ${pull.z}`, before ? between(before, up, part) : up);
  };

  /** Takes the browser's angles while they change, else the pull if there is one. */
  #heard(sensor: Sensor, said: string, up: Direction): void {
    const changed = sensor.hear(said, up);
    clearTimeout(this.#timer);
    const best = this.#angles.up && (this.#angles.alive || !this.#pull.up) ? this.#angles : this.#pull;
    // What was level by a sensor that never moved means nothing, whether another one takes over or it wakes up.
    if (best === this.#using ? best.stuck && changed : this.#using?.changedAt === -Infinity) this.#steady = this.#level = undefined;
    if (changed) sensor.stuck = false;
    this.#using = best;
    if (changed || this.#state !== "still") this.#become("on");
  }

  /** The way the phone has been held for a moment is level. */
  level(): void {
    this.#level = undefined;
    this.letGo();
  }
  letGo(): void {
    this.#x = this.#y = 0;
    this.#since = performance.now();
  }
  /** The screen turned. It stays level as it was held toward the player. */
  turned(): void {
    this.#turnedAt = performance.now();
    this.#steady = this.#level;
    this.letGo();
  }

  /** The smoothed tilt, `seconds` after the last call. `needed` is whether the player has to tilt now. */
  read(seconds: number, needed = true): { x: number; y: number } {
    const up = this.#using?.up, now = performance.now();
    if (this.#state === "on" && up && now - this.#turnedAt > TURNING_MS) {
      const part = (time: number) => 1 - Math.exp(-seconds / time);
      this.#steady = this.#steady ? between(this.#steady, up, part(STEADY)) : up;
      if (this.#on) {
        this.#level = follow(this.#level ?? this.#steady, up, seconds);
        const { right, forward } = leanFrom(this.#level, up);
        this.#x += (tiltAmount(right) - this.#x) * part(SMOOTHING);
        this.#y += (tiltAmount(forward) - this.#y) * part(SMOOTHING);
        if (!needed) this.#since = now;
        else if (now - Math.max(this.#since, this.#angles.changedAt, this.#pull.changedAt) > STILL_MS) {
          this.#become("still");
          this.letGo();
        }
      }
    }
    return { x: this.#x, y: this.#y };
  }
}
