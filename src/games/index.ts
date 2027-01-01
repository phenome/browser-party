// The games in the room, in the order of their cards.
import { engines } from "./engines.ts";
import { feet } from "./feet.ts";
import type { Game } from "./game.ts";
import { marble } from "./marble.ts";
import { mirrors } from "./mirrors.ts";
import { shadow } from "./shadow.ts";
import { tower } from "./tower.ts";

export const GAMES = [marble, engines, shadow, feet, tower, mirrors] as unknown as readonly Game[];
export const gameOf = (id: number): Game | undefined => GAMES.find(game => game.id === id);
