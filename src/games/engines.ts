import picture from "../art/engines.webp";
import { ENGINES, Ship } from "../sim/engines.ts";
import type { Game } from "./game.ts";

export const engines: Game<Ship> = {
  id: ENGINES,
  name: "One Engine Each",
  goal: "Fly together and land gently on the pad with the lights",
  controls: [{ way: "press", name: "Left engine" }, { way: "press", name: "Right engine" }],
  picture,
  pictureAlt: "A small ship with a pink and a cyan engine over a round pad with lights",
  round: Ship,
  view: async () => new (await import("./engines-view.ts")).EnginesView(),
  setbacks: ["bang", "bangs"],
  progress: round => {
    const far = Math.round(Ship.pads.at(-2)! - round.position.x);
    return Math.abs(far) < 2 ? "Land here" : far > 0 ? `Pad: ${far} to go →` : `← Pad: ${-far} back`;
  },
};
