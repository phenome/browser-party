// Scripted players: what someone who sees the round would hold now. Each control decides for itself, as people without a
// voice chat do. The unit tests try the levels with them, and tests/tabs.ts plays with them in browsers.

/** What a pilot sees of a round. */
export interface Sight {
  readonly x: number; readonly y: number; readonly z: number;
  readonly vx: number; readonly vy: number;
  readonly progress: number;
  /** Radians: the ship's lean and spin. */
  readonly angle: number; readonly spin: number;
  /** Radians: the sculpture. */
  readonly yaw: number; readonly pitch: number; readonly roll: number;
}
/** From -1 to 1 for a tilt, and above 0 for a button that is held. */
export type Pilot = (see: Sight, control: number) => number;

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/** Follows `path` and goes on to the next place once it is near one, or well on its way from it. After a setback it finds the nearest place again. */
class Way {
  #next = 0;
  #last: { x: number; y: number } | undefined;
  constructor(readonly path: readonly (readonly [number, number])[], readonly near: number) {}
  at(x: number, y: number): readonly [number, number] {
    const away = ([px, py]: readonly [number, number]) => Math.hypot(px - x, py - y);
    if (this.#last && Math.hypot(this.#last.x - x, this.#last.y - y) > 1.5) {
      this.#next = this.path.reduce((best, place, i) => away(place) < away(this.path[best]!) ? i : best, 0);
    }
    this.#last = { x, y };
    const place = this.path[this.#next]!, after = this.path[this.#next + 1];
    // Whoever looks seldom can miss the moment it is near.
    if (after && (away(place) < this.near || away(after) < 0.6 * Math.hypot(after[0] - place[0], after[1] - place[1]))) this.#next++;
    return this.path[this.#next]!;
  }
}

/** Shared Marble: around the holes, slowly enough to turn. Gates are opened as the ball comes. */
export function marblePilot(ahead = 0): Pilot {
  const way = new Way([
    [-5, 4.5], [-2.6, 4], [-1, 4.2], [0.4, 5.2], [2, 5.2], [4.6, 4.6], [4.6, 2.2], [3.4, 2], [1.8, 2.15], [0, 1.6], [-1.6, 0.85],
    [-4.4, 1.2], [-4.5, -1.2], [-2.6, -1], [-1.2, -0.85], [0.6, -1.6], [2, -2.15], [4.6, -1.7], [4.6, -4.3], [2.4, -4.1], [1, -3.9],
    [-0.4, -4.4], [-2, -5.2], [-4.9, -4.6],
  ], 0.55);
  const speed = 1.7 / (1 + ahead * 3), firm = 1.6 / (1 + ahead * 2);
  return (see, control) => {
    const [x, z] = way.at(see.x, see.z);
    if (control === 0) return clamp((clamp(x - see.x - see.vx * ahead) * speed - see.vx) * firm);
    if (control === 1) return clamp(-(clamp(z - see.z - see.vy * ahead) * speed - see.vy) * firm);
    return see.z < 4.6 && see.x > 2 ? 1 : 0;
  };
}

/** One Engine Each: over the tower, a rest on the way, through the gap and down on the pad. */
export function enginesPilot(ahead = 0): Pilot {
  const way = new Way([
    [2, 0.6], [2.6, 5], [7, 5.6], [11, 5.4], [15.6, 4], [16, 2.2], [16.6, 3.4], [20, 3.5], [25, 3.4], [28.6, 2.4], [29, 0.6],
  ], 0.8);
  return (see, control) => {
    const [x, y] = way.at(see.x, see.y);
    if (Math.abs(see.x - 29) < 1.2 && see.y < 0.85) return 0;
    const speed = clamp((x - see.x) / 3) * 2.1;
    const lean = -Math.max(-0.42, Math.min(0.42, (speed - see.vx) * 0.45));
    const lift = 0.55 + (Math.max(-1.1, Math.min(1.6, (y - see.y) * 0.9)) - see.vy) * 0.8;
    const turn = (lean - see.angle - see.spin * ahead) * 1.6 - see.spin * 0.9;
    return lift + (control === 0 ? -turn : turn) > 0.5 ? 1 : 0;
  };
}

/** Shadow Match: each axis turns the shorter way back. */
export function shadowPilot(): Pilot {
  const push = (off: number) => Math.abs(off) < 0.09 ? 0 : clamp(off * 3);
  return (see, control) => {
    if (control === 1) return push(see.pitch);
    if (control === 2) return push(see.roll);
    const half = see.yaw > Math.PI / 2 ? see.yaw - Math.PI : see.yaw < -Math.PI / 2 ? see.yaw + Math.PI : see.yaw;
    return push(-half);
  };
}

export const PILOTS = [marblePilot, enginesPilot, shadowPilot] as const;
