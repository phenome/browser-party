import { expect, test } from "bun:test";
import { explain } from "../../src/room.ts";

// Word for word from Cheetah 0.58.0. After an update, check them again.
test.each([
  ["failed", "Couldn't reach PurrLay's relay. Check the network connection and try again.", /Couldn't reach the server/],
  ["failed", "No room code came in 20 seconds. Check the internet connection.", /Couldn't reach the server/],
  ["failed", "No room with the code K7QF2M is running. It may have ended: ask for a new invite.", /doesn't exist or has ended/],
  ["full", "The match is full. Try again later or join another match.", /is full/],
  ["failed", "The relay turned this player away. The room may be full or its match over.", /is full, or its game is over/],
  ["failed", "The room RY6F95 runs another version of the game. Everyone reloads the page, then opens or joins a new room.", /different version/],
  ["wrong-build", "Different simulation: ...", /different version/],
  ["failed", "The room K7QF2M runs another build of the game. Rebuild both machines' games after a change to the simulation or its scenes.", /different version/],
  ["failed", "Lost the connection to the room. Join the same room to take your place in it again.", /connection to the room was lost/],
  ["failed", "To play with others, publish this page to a temporary link (purrnet.dev/publish-game.mjs).", /isn't set up for playing together/],
  ["denied", "This build isn't registered for Consensus. As a member of the project, open a room once from the editor or the dev server, or build the game there again.", /isn't set up for playing together/],
  ["timed-out", "The host at room K7QF2M stopped answering.", /who opened this room stopped answering/],
  ["timed-out", "Lost the connection to the room. Join the same room to take your place in it again.", /connection to the room was lost/],
  ["server-left", "", /who opened this room left/],
  ["failed", "Something new.", /Something new\./],
] as const)("%s: %s", (reason, message, shown) => {
  expect(explain(reason, message).message).toMatch(shown);
});
