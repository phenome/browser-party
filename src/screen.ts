// The room panel in the corner: starting a room, its link, who is in, and why a room failed.
import type { RoomFailure } from "./room.ts";
import { MAX_PLAYERS } from "./settings.ts";

const panel = document.querySelector<HTMLElement>("#room")!;
let count: HTMLElement | undefined;

function show(...children: HTMLElement[]): void {
  count = undefined;
  panel.replaceChildren(...children);
}

function text(words: string): HTMLParagraphElement {
  const p = document.createElement("p");
  p.textContent = words;
  return p;
}

function button(label: string, press: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => {
    b.blur(); // so that Space flies up instead of pressing it again
    press();
  });
  return b;
}

export const showBusy = (words: string) => show(text(words));

export function showAlone(startRoom: () => void): void {
  show(text("You're flying alone. Start a room to invite friends."), button("Start a room", startRoom));
}

export function showRoom(link: string): void {
  const field = document.createElement("input");
  field.readOnly = true;
  field.value = link;
  field.setAttribute("aria-label", "Link to this room");
  field.addEventListener("focus", () => field.select());
  const copied = text("Send this link to your friends.");
  const copy = button("Copy link", async () => {
    try {
      await navigator.clipboard.writeText(link);
      copied.textContent = "Link copied.";
    } catch (e) {
      console.warn("Copying was refused:", e);
      copied.textContent = "The browser didn't allow copying. The link is selected: press Ctrl+C, or ⌘C on a Mac.";
      field.focus();
      field.select();
    }
  });
  const players = text("");
  show(players, field, copied, copy);
  count = players;
}

/** Says how many are in the room. Does nothing while the panel shows something else. */
export function showCount(players: number): void {
  const words = `${players} of ${MAX_PLAYERS} players here`;
  if (count && count.textContent !== words) count.textContent = words;
}

export function showFailure(failure: RoomFailure, retry: () => void, playAlone: () => void): void {
  const alone = button("Play alone", playAlone);
  show(text(failure.message), ...(failure.retry === "none" ? [alone] : [button("Try again", retry), alone]));
}

/** Covers the whole page: the game can't go on. */
export function showFatal(message: string): void {
  const box = document.querySelector<HTMLElement>("#error")!;
  box.textContent = message;
  box.hidden = false;
}
