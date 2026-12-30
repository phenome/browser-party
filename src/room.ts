// Opening, joining and losing a room. Nothing here knows about the page or the game, so a lobby can use it as it is.
import { Session, type DisconnectReason, type SessionResult } from "@purrnet/cheetah";

export interface RoomFailure {
  readonly message: string;
  /** What can help: joining again, loading the page again (for a new version), or neither. */
  readonly retry: "join" | "reload" | "none";
}
export type RoomResult = { readonly ok: true; readonly code: string } | {
  readonly ok: false;
  readonly failure: RoomFailure;
  /** The reason in Cheetah's words. */
  readonly said: string;
};

let inRoom = false;
let asked = 0;

export const openRoom = () => settle(Session.open());
export const joinRoom = (code: string) => settle(Session.join(code));

async function settle(request: Promise<SessionResult>): Promise<RoomResult> {
  const mine = ++asked;
  inRoom = false;
  const result = await request;
  if (mine === asked) inRoom = result.ok;
  return result.ok ? { ok: true, code: result.room } : { ok: false, failure: explain(result.reason, result.message), said: words(result) };
}

const words = ({ reason, message }: { reason: DisconnectReason; message: string }) => message ? `${reason}: ${message}` : reason;

/** Calls `listener` when a room this page was in is lost. A room that couldn't be opened or joined is the call's result. */
export function onRoomLost(listener: (failure: RoomFailure, said: string) => void): void {
  Session.onDisconnected(({ reason, message }) => {
    if (!inRoom) return;
    inRoom = false;
    if (reason === "left") return;
    const failure = explain(reason, message);
    listener(failure === UNREACHABLE ? LOST : failure, words({ reason, message }));
  });
}

const UNREACHABLE: RoomFailure = { retry: "join", message: "Couldn't reach the server that connects players. Check your internet connection, or whether a firewall or ad blocker is in the way." };
const LOST: RoomFailure = { retry: "join", message: "The connection to the room was lost. Check your internet connection, then join again." };
const GONE: RoomFailure = { retry: "none", message: "This room doesn't exist or has ended. Check the link, or ask your friend for a new one." };
const FULL: RoomFailure = { retry: "join", message: "This room is full. Try again when someone leaves." };
const FULL_OR_OVER: RoomFailure = { retry: "join", message: "This room is full, or its game is over. Try again when someone leaves, or ask your friend for a new link." };
const OTHER_VERSION: RoomFailure = { retry: "reload", message: "This room runs a different version of the game. Everyone needs to reload the page, then open a new room." };
const HOST_LEFT: RoomFailure = { retry: "none", message: "The player who opened this room left, so it ended." };
const HOST_SILENT: RoomFailure = { retry: "join", message: "The player who opened this room stopped answering. They may have left or lost their connection." };
const ENDED: RoomFailure = { retry: "none", message: "This room has ended." };
const BUSY: RoomFailure = { retry: "join", message: "The server that connects players has no space right now, or too many rooms are open from your network. Wait a moment and try again." };
const NOT_SET_UP: RoomFailure = { retry: "none", message: "This copy of the game isn't set up for playing together. It has to be registered with a PurrNet project: see the README." };

// Cheetah gives most failures the same reason, "failed", and tells them apart only in the message. Its words can change
// with its version, so tests/unit/room.test.ts has the ones these are for.
const BY_MESSAGE: readonly (readonly [RegExp, RoomFailure])[] = [
  [/no room with the code|isn't a match's code|has closed: its match ended/i, GONE],
  [/another build|another version|different simulation/i, OTHER_VERSION],
  [/may be full or its match over/i, FULL_OR_OVER], // the relay doesn't say which
  [/match is full|server is full/i, FULL],
  [/relay is full/i, BUSY],
  [/publish this page|project key|linked project only|isn't registered for Consensus/i, NOT_SET_UP],
  [/^the host .*(stopped answering|didn't answer)/i, HOST_SILENT],
  [/lost the connection|connection to the match's host was lost/i, LOST],
  [/check the (network|internet) connection|relay is unavailable|can't be reached/i, UNREACHABLE],
];
const BY_REASON: Partial<Record<DisconnectReason, RoomFailure>> = {
  "full": FULL, "wrong-build": OTHER_VERSION, "timed-out": LOST, "server-left": HOST_LEFT, "ended": ENDED,
};

export function explain(reason: DisconnectReason, message: string): RoomFailure {
  return BY_MESSAGE.find(([words]) => words.test(message))?.[1] ?? BY_REASON[reason]
    ?? { retry: "join", message: `The room refused to let you in${message ? `: ${message}` : ` (${reason}).`}` };
}
