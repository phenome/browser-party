import type { PlayerInput } from "./input.ts";

/** Pixels the thumb moves from where it landed to reach full speed, and how many of those do nothing. */
export const STICK_RADIUS = 56;
export const STICK_REST = 8;
/** How much further a finger turns the view than a mouse, which has a whole desk. */
const FINGER_LOOK = 2.5;

/** What a thumb `x` right of and `y` below where it landed asks for: how far to go each way, together at most 1. */
export function stickMove(x: number, y: number): { right: number; forward: number } {
  const far = Math.hypot(x, y);
  if (far <= STICK_REST) return { right: 0, forward: 0 };
  const amount = Math.min(1, (far - STICK_REST) / (STICK_RADIUS - STICK_REST));
  return { right: x / far * amount, forward: y === 0 ? 0 : -y / far * amount };
}

const byFinger = (e: PointerEvent) => e.pointerType !== "mouse";

/**
 * The on-screen controls: the left half of the canvas is a stick that starts where the thumb lands, the right half turns
 * the view, and there are three buttons. They show from the first touch until the mouse or a flying key is used.
 */
export function addTouchControls(canvas: HTMLCanvasElement, input: PlayerInput): void {
  const controls = document.querySelector<HTMLElement>("#touch")!;
  const stick = controls.querySelector<HTMLElement>("#stick")!;
  const knob = stick.querySelector<HTMLElement>("i")!;
  const buttons = [...controls.querySelectorAll<HTMLButtonElement>("button")];
  const helps = document.querySelectorAll<HTMLElement>("#help [data-for]");
  /** The fingers on the canvas, by pointer. */
  let moving: { id: number; x: number; y: number } | undefined;
  let looking: { id: number; x: number; y: number } | undefined;
  /** The finger on each button, and whether it is still over it. */
  const pressing = new Map<HTMLButtonElement, { id: number; over: boolean }>();

  function press(): void {
    const down = (name: string) => buttons.some(button => button.name === name && pressing.get(button)?.over);
    input.touch.up = Number(down("up")) - Number(down("down"));
    input.touch.fast = down("fast");
    for (const button of buttons) button.classList.toggle("held", pressing.get(button)?.over ?? false);
  }
  function move(x: number, y: number): void {
    Object.assign(input.touch, stickMove(x, y));
    const shorten = Math.min(1, STICK_RADIUS / (Math.hypot(x, y) || 1));
    knob.style.transform = `translate(${x * shorten}px, ${y * shorten}px)`;
  }
  function place(at?: { x: number; y: number }): void {
    stick.style.left = at ? `${at.x - STICK_RADIUS}px` : "";
    stick.style.top = at ? `${at.y - STICK_RADIUS}px` : "";
    stick.style.bottom = at ? "auto" : "";
  }
  function letGo(id: number): void {
    if (moving?.id === id) {
      moving = undefined;
      move(0, 0);
      place();
    }
    if (looking?.id === id) looking = undefined;
    for (const [button, finger] of pressing) if (finger.id === id) pressing.delete(button);
    press();
  }
  function letAllGo(): void {
    for (const finger of [moving, looking, ...pressing.values()]) if (finger) letGo(finger.id);
  }
  function show(touch: boolean): void {
    if (touch !== controls.hidden) return;
    if (!touch && (moving || looking || pressing.size)) return; // both at once: the fingers still need their controls
    controls.hidden = !touch;
    help(touch);
  }
  function help(touch: boolean): void {
    for (const words of helps) words.hidden = (words.dataset.for === "touch") !== touch;
  }
  help(matchMedia("(hover: none) and (pointer: coarse)").matches);

  window.addEventListener("pointerdown", e => show(byFinger(e)), true);
  window.addEventListener("pointermove", e => { if (!byFinger(e)) show(false); }, true);
  input.onKey = () => show(false);

  canvas.addEventListener("pointerdown", e => {
    if (!byFinger(e)) return;
    const finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (e.clientX >= innerWidth / 2) looking ??= finger;
    else if (!moving) {
      moving = finger;
      place(finger);
    }
  });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerId === moving?.id) move(e.clientX - moving.x, e.clientY - moving.y);
    if (e.pointerId === looking?.id) {
      input.turn((e.clientX - looking.x) * FINGER_LOOK, (e.clientY - looking.y) * FINGER_LOOK);
      looking = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  });

  for (const button of buttons) {
    button.addEventListener("pointerdown", e => {
      if (!byFinger(e) || pressing.has(button)) return;
      pressing.set(button, { id: e.pointerId, over: true });
      press();
    });
    button.addEventListener("pointermove", e => {
      const finger = pressing.get(button);
      if (finger?.id !== e.pointerId) return;
      const { left, right, top, bottom } = button.getBoundingClientRect();
      finger.over = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
      press();
    });
  }

  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) window.addEventListener(end, e => letGo(e.pointerId), true);
  window.addEventListener("blur", letAllGo);
  window.addEventListener("pagehide", letAllGo);
  document.addEventListener("visibilitychange", letAllGo);
  matchMedia("(orientation: portrait)").addEventListener("change", letAllGo); // the controls just moved under the fingers
  for (const place of [canvas, controls]) place.addEventListener("contextmenu", e => e.preventDefault());
}
