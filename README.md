# bloody

A small multiplayer game for the browser: up to four friends fly around the same spinning cube. The match runs on [PurrNet Cheetah](https://purrnet.dev/docs/cheetah), and the drawing is plain WebGPU.

```sh
bun install
bun run dev         # http://localhost:5173
bun run logs        # what happened in the latest session on the dev server
bun run test        # the rules of flight, the stick, the mesh, the log and the failure messages, in under a second
bun run test:tabs   # players in real browsers, one of them a phone, in about 20 seconds
bun run build       # type check and production build, in dist/
```

It needs [Bun](https://bun.sh), Node 24.22 or newer (Vite runs on it) and a browser with WebGPU. The first run downloads Cheetah's compiler, about 100 MB. `test:tabs` also needs the internet, a graphics card and Chromium: set `CHROMIUM` if it isn't at `/usr/bin/chromium`. `PICTURES=folder` saves what the players see.

Press **Start a room** and send the link. Opening a room starts a new match, so you return to your starting place.

On a phone, or after touching any screen, the left half is a stick: it starts where the thumb lands, and how far you push sets the speed. Drag on the right half to look around, and hold **Up**, **Down** and **Fast**. The mouse or a flying key brings the keyboard help back.

## What happened in a session

While the game runs on the dev server, each page reports to it, and the server writes `logs/<start time>.jsonl`, one event a line. `bun run logs` prints the latest session, which ends where nobody reported for 15 minutes. `LOGS=folder` uses another folder, for both. A build has none of this.

- **Page:** opened (browser and system family, screen size, pixel ratio, touch, graphics card), hidden, visible and closed.
- **Room:** opened, joined, failed, lost and joined again, with Cheetah's reason, and the players this page saw join and leave.
- **Errors:** uncaught ones, and the one that stopped the game.
- **Dev server:** lost and reached again. A page keeps its events meanwhile and sends them later with their original times, so a dropped tunnel reads "lost the dev server" and a closed page reads "page closed". Vite loads the page again once the server is back, and the log says which page it was before. A page that is closed while the server is gone can't say so: it is listed as "never said it closed".
- **Every 5 seconds in a room:** frames per second and the worst frame, the round trip to the relay, and how often and how far the match moved the player from where their own controls put them. Cheetah doesn't count that, so `devlog/corrections.ts` measures it. Corrections that run together count as one.

Each page has a random id, and pages in a room share its code. The log has no IP addresses and no full user agent. Times are by the server's clock.

A public tunnel lets strangers report too, so the server takes only small, same-origin reports of known events, limits how many, and never sends the log out. It stops at 20 MB in `logs/` and says so in its console: delete old files and restart it.

## Playing with friends on other networks

Rooms open without an account only on the dev server and on PurrNet's temporary links. For any other site:

1. Make a free project on [purrnet.dev](https://purrnet.dev) and put its public key in `.env.local`: `VITE_PURRNET_KEY=pk_pub_...`
2. Run `bun run build`. It registers the build with the project, and the first time gives a link to sign in. Do this again after each change to `src/sim` or the settings.
3. Serve `dist/` over HTTPS, which WebGPU requires, with the headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Without them the match runs on one thread.

`HOSTING` in `src/settings.ts` says who runs a room. To play without PurrNet's servers, set it to `"player-hosted"`, run `bunx purr-relay` and put the address it prints in `.env.local` as `VITE_RELAY`. The game then ends when whoever opened the room leaves.

## Files

| File | Holds |
|---|---|
| `src/sim/` | the match: players, the cube, and what a player sends. Cheetah compiles it to WebAssembly |
| `src/render/` | the graphics card, camera, mesh, shader and drawing |
| `src/input.ts` | keyboard and mouse |
| `src/touch.ts` | the stick, the buttons and turning with a finger |
| `src/room.ts` | opening, joining and losing a room, and what each failure says |
| `src/screen.ts` | the room panel and the error page |
| `src/main.ts` | puts them together |
| `src/settings.ts` | hosting and the number of players |
| `src/game/` | written by the build |
| `devlog/` | the session log: what a page may report, the page's and the server's side, and the timeline |
