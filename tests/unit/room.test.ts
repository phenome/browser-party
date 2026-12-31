import { expect, test } from "bun:test";
import { explain, isCode, newCode } from "../../src/room.ts";

// Word for word from Cheetah 0.58.0. After an update, check them again.
test.each([
  ["failed", "Couldn't reach PurrLay's relay. Check the network connection and try again.", "unreachable"],
  ["failed", "No room code came in 20 seconds. Check the internet connection.", "unreachable"],
  ["failed", "No room with the code K7QF2M is running. It may have ended: ask for a new invite.", "gone"],
  ["denied", "Another room already has the code K7QF2M. Open with another code, or with none for a random one.", "taken"],
  ["full", "The match is full. Try again later or join another match.", "full"],
  ["failed", "The relay turned this player away. The room may be full or its match over.", "fullOrOver"],
  ["failed", "The room RY6F95 runs another version of the game. Everyone reloads the page, then opens or joins a new room.", "otherVersion"],
  ["wrong-build", "Different simulation: ...", "otherVersion"],
  ["failed", "The room K7QF2M runs another build of the game. Rebuild both machines' games after a change to the simulation or its scenes.", "otherVersion"],
  ["failed", "Lost the connection to the room. Join the same room to take your place in it again.", "lost"],
  ["failed", "To play with others, publish this page to a temporary link (purrnet.dev/publish-game.mjs).", "notSetUp"],
  ["denied", "This build isn't registered for Consensus. As a member of the project, open a room once from the editor or the dev server, or build the game there again.", "notSetUp"],
  ["timed-out", "The host at room K7QF2M stopped answering.", "hostSilent"],
  ["timed-out", "Lost the connection to the room. Join the same room to take your place in it again.", "lost"],
  ["server-left", "", "ended"],
  ["failed", "Something new.", "refused"],
] as const)("%s: %s", (reason, message, shown) => {
  expect(explain(reason, message)).toBe(shown);
});

test("a code the page makes is one the relay takes, and a broken link has none", () => {
  const codes = Array.from({ length: 500 }, newCode);
  expect(codes.every(isCode)).toBe(true);
  expect(new Set(codes).size).toBe(500);
  expect(new Set(codes.join("")).size).toBe(32);
  expect(["", "K7QF2", "K7QF2M2", "K7QF2O", "K7QF 2", "k7qf2m"].filter(isCode)).toEqual([]);
});
