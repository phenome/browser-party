import type { HostingMode } from "@purrnet/cheetah";

/**
 * Who runs a room. "consensus": the relay does, so anyone can leave and the rest play on. "player-hosted": whoever
 * opened it does, and the game ends when they leave.
 */
export const HOSTING: HostingMode = "consensus";

/** The vite config builds this into the game, and the room refuses the next player. */
export const MAX_PLAYERS = 8;
