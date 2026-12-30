import purr from "@purrnet/vite";
import { defineConfig } from "vite";
import { sessionLogPlugin } from "./devlog/server.ts";
import { MAX_PLAYERS } from "./src/settings.ts";

export default defineConfig({
  // "owned" predicts only this player. Guessing the others' input makes them fly on and slide back when they stop.
  plugins: [
    purr({ tickRate: 60, maxPlayers: MAX_PLAYERS, prediction: "owned", title: "cube-flight" }),
    sessionLogPlugin(process.env.LOGS ?? "logs"),
  ],
});
