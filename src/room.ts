// Opening, joining and losing a room. Nothing here knows about the game or what the page says, so a lobby can use it as it is.
import { Session, type DisconnectReason, type SessionResult } from "@purrnet/cheetah";

/** Why somebody isn't in a room. */
export type Trouble = "unreachable" | "lost" | "gone" | "taken" | "full" | "fullOrOver" | "otherVersion" | "hostSilent" | "ended" | "busy" | "notSetUp" | "refused";
export type RoomResult =
  /** `opened` if nobody had the room open before. */
  | { readonly ok: true; readonly opened: boolean }
  /** `said` is the reason in Cheetah's words. */
  | { readonly ok: false; readonly trouble: Trouble; readonly said: string };

/** The signs of a code. There are 32, so 5 bits pick each one evenly. */
const SIGNS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", LENGTH = 6;
/** A code for a new room. The page picks it, so that a link can be sent before the relay has answered. */
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(LENGTH)), byte => SIGNS[byte & 31]).join("");
export const isCode = (code: string) => code.length === LENGTH && [...code].every(sign => SIGNS.includes(sign));

/** A room takes about 3 seconds to open. Its code is taken from the start, but nobody can join before the end. If the
 * relay's answer is lost on the way, the code stays taken for half a minute, until the relay gives the room up. */
const OPENS_WITHIN = 45_000, PAUSE = 500;

let inRoom = false;

/**
 * Goes to the room with this code, and opens it if it isn't open. So a link never leads nowhere: whoever comes first opens
 * the room, and the others find them there. `fresh` if the code is a new one, which saves asking for its room first.
 */
export async function enterRoom(code: string, fresh: boolean): Promise<RoomResult> {
  inRoom = false;
  const began = performance.now();
  let opening = fresh;
  for (;;) {
    const result = await (opening ? Session.open({ code }) : Session.join(code));
    if (result.ok) {
      inRoom = true;
      return { ok: true, opened: opening };
    }
    const trouble = explain(result.reason, result.message);
    // "gone" and then "taken": somebody else is opening it just now, or has done so in between.
    if (trouble !== (opening ? "taken" : "gone") || performance.now() - began > OPENS_WITHIN) return { ok: false, trouble, said: words(result) };
    opening = !opening;
    if (!opening) await new Promise(resolve => setTimeout(resolve, PAUSE));
  }
}

/** What may work a moment later, so the page tries again by itself. */
const PASSING: ReadonlySet<Trouble> = new Set(["unreachable", "lost", "hostSilent"]);
/** For how long it does, and the milliseconds in between. */
const KEEP_TRYING = 15_000, WAIT = 1500;

/** Goes to the room as `enterRoom` does, but not while the page is hidden, and again after what may pass. `before` and `failed` hear of each try. */
export async function reachRoom(code: string, fresh: boolean, hear: { before(): void; failed(said: string): void }): Promise<RoomResult> {
  const began = performance.now();
  for (;;) {
    await inSight();
    let hidden = false; // a phone stops a page that is behind another app, such as the one the link was sent with
    const hide = () => { hidden = true; };
    document.addEventListener("visibilitychange", hide);
    hear.before();
    const result = await enterRoom(code, fresh);
    document.removeEventListener("visibilitychange", hide);
    if (result.ok) return result;
    hear.failed(result.said);
    if (!PASSING.has(result.trouble) || !hidden && performance.now() - began > KEEP_TRYING) return result;
    await new Promise(resolve => setTimeout(resolve, WAIT));
  }
}

/** Resolves once the player can see the page. */
const inSight = () => new Promise<void>(resolve => {
  const look = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", look);
    resolve();
  };
  document.addEventListener("visibilitychange", look);
  look();
});

const words = ({ reason, message }: Pick<SessionResult, "reason" | "message">) => message ? `${reason}: ${message}` : reason;

/** Calls `listener` when a room this page was in is lost. A room that couldn't be entered is the call's result. */
export function onRoomLost(listener: (trouble: Trouble, said: string) => void): void {
  Session.onDisconnected(({ reason, message }) => {
    if (!inRoom) return;
    inRoom = false;
    if (reason !== "left") listener(explain(reason, message), words({ reason, message }));
  });
}

// Cheetah gives most failures the same reason, "failed", and tells them apart only in the message. Its words can change
// with its version, so tests/unit/room.test.ts has the ones these are for.
const BY_MESSAGE: readonly (readonly [RegExp, Trouble])[] = [
  [/already has the code/i, "taken"],
  [/no room with the code|has closed: its match ended/i, "gone"],
  [/another build|another version|different simulation/i, "otherVersion"],
  [/may be full or its match over/i, "fullOrOver"], // the relay doesn't say which
  [/match is full|server is full/i, "full"],
  [/relay is full/i, "busy"],
  [/publish this page|project key|linked project only|isn't registered for Consensus/i, "notSetUp"],
  [/^the host .*(stopped answering|didn't answer)/i, "hostSilent"],
  [/lost the connection|connection to the match's host was lost/i, "lost"],
  [/check the (network|internet) connection|relay is unavailable|can't be reached/i, "unreachable"],
];
const BY_REASON: Partial<Record<DisconnectReason, Trouble>> = {
  "full": "full", "wrong-build": "otherVersion", "timed-out": "lost", "server-left": "ended", "ended": "ended",
};

export function explain(reason: DisconnectReason, message: string): Trouble {
  return BY_MESSAGE.find(([words]) => words.test(message))?.[1] ?? BY_REASON[reason] ?? "refused";
}
