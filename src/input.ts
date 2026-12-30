import type { Vec3 } from "@purrnet/cheetah";
import { Controls } from "./sim/controls.ts";
import { MAX_PITCH } from "./sim/player.ts";

/** Radians of turn per pixel of mouse movement. */
export const LOOK_SPEED = 0.002;

const MOVES = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyC", "ShiftLeft", "ShiftRight"]);

/**
 * This player's keyboard and mouse, with what src/touch.ts adds. `controls` turns the moment the mouse moves, so the camera can follow it without
 * waiting for the match.
 */
export class PlayerInput {
  readonly controls = new Controls();
  /** What the fingers ask for, from -1 to 1 each way. */
  readonly touch = { forward: 0, right: 0, up: 0, fast: false };
  /** Hears each flying key pressed. */
  onKey = () => {};
  readonly #held = new Set<string>();

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", e => {
      if (!MOVES.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
      this.#held.add(e.code);
      this.onKey();
      e.preventDefault();
    });
    window.addEventListener("keyup", e => this.#held.delete(e.code));
    window.addEventListener("blur", () => this.#held.clear());
    canvas.addEventListener("click", async e => {
      if (["touch", "pen"].includes((e as PointerEvent).pointerType)) return;
      // The browser refuses for about a second after Esc. Clicking again works.
      try { await canvas.requestPointerLock(); } catch (e) { console.warn("Mouse look was refused:", e); }
    });
    window.addEventListener("mousemove", e => {
      if (document.pointerLockElement === canvas) this.turn(e.movementX, e.movementY);
    });
  }

  /** Turns by a mouse movement in pixels. */
  turn(x: number, y: number): void {
    const yaw = this.controls.yaw + x * LOOK_SPEED;
    this.controls.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); // within one turn of zero, so it stays precise
    this.controls.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.controls.pitch - y * LOOK_SPEED));
  }

  face(from: Vec3, target: Vec3): void {
    const to = target.sub(from).normalized();
    this.controls.yaw = Math.atan2(to.x, -to.z);
    this.controls.pitch = Math.asin(to.y);
  }

  /** The controls as they are now. */
  read(): Controls {
    const axis = (plus: string, minus: string, touch: number) =>
      Math.max(-1, Math.min(1, Number(this.#held.has(plus)) - Number(this.#held.has(minus)) + touch));
    this.controls.forward = axis("KeyW", "KeyS", this.touch.forward);
    this.controls.right = axis("KeyD", "KeyA", this.touch.right);
    this.controls.up = axis("Space", "KeyC", this.touch.up);
    this.controls.fast = this.#held.has("ShiftLeft") || this.#held.has("ShiftRight") || this.touch.fast;
    return this.controls;
  }
}
