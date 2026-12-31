import purr from "@purrnet/vite";
import { defineConfig } from "vite";
import { sessionLogPlugin } from "./devlog/server.ts";
import { MAX_PLAYERS } from "./src/settings.ts";

export default defineConfig({
  base: "./", // GitHub Pages serves the game from a folder
  // Everyone moves the same ball, ship or sculpture, which nobody owns. "rollback" shows a player's own push at once and
  // guesses that the others go on as they were. "owned" and "delay" would show it only after the way to the relay and back.
  plugins: [
    purr({ tickRate: 60, maxPlayers: MAX_PLAYERS, prediction: "rollback", title: "browser-party" }),
    sessionLogPlugin(process.env.LOGS ?? "logs"),
  ],
});
