# Browser Party

**Play it: https://phenome.github.io/browser-party/**

Small games for two to four friends who play together in the browser, on phones and computers. Send a link, vote on a game, play a round of a minute or so, and vote again. Nobody can lose. The match runs on [PurrNet Cheetah](https://purrnet.dev/docs/cheetah), and [Three.js](https://threejs.org) draws it.

```sh
bun install
bun run dev         # http://localhost:5173
bun run logs        # what happened in the latest session on the dev server
bun run test        # the vote, the jobs, each game played by scripted players, tilting, the log, in a few seconds
bun run test:tabs   # players in real browsers, some of them phones, in two minutes
bun run build       # type check and production build, in dist/
```

It needs [Bun](https://bun.sh), Node 24.22 or newer (Vite runs on it) and a browser with WebGPU or WebGL 2. The first run downloads Cheetah's compiler, about 100 MB. `test:tabs` also needs the internet, a graphics card and Chromium: set `CHROMIUM` if it isn't at `/usr/bin/chromium`. `PICTURES=folder` saves what the players see, and `bun tests/tabs.ts tie` runs only the checks with that in their name.

## Playing

Press **Share** on a phone or **Copy link** on a computer, and send the link. That opens the room, so there is none before somebody wants one, and the link can be sent at once. Everyone taps a game, or presses its number. The first vote starts 15 seconds, and once everybody has voted there are 3 left. A tie is broken at random. **Back to games** ends a round when half the players press it.

| Game | Together | On a phone | On a computer |
|---|---|---|---|
| Shared Marble | One tilts the board left and right, one forward and back, and the third and fourth open the gates | Tilt, or drag. Hold the screen for a gate | Arrow keys or W A S D. Hold Space or the mouse button for a gate |
| One Engine Each | Each has an engine of the ship, and land it on the pad with the lights | Hold the screen | Hold Space or the mouse button |
| Shadow Match | One turns the blocks left and right, one up and down, and the third rolls them, until the shadow fills the outline | Tilt, or drag | Arrow keys or W A S D |

A link keeps working. If its room has ended, the first to follow it opens a new one with the same code, and the others find them there. A page that loses its connection goes back to its room by itself, and a phone does so when the player comes back from another app.

The page is in English, or in Brazilian Portuguese if the browser asks for Portuguese first.

With more players than controls, two share one at half the strength each. With fewer, a player holds two, or the gates stay open. Whoever joins during a round gets a job at once, and the job of whoever leaves goes to someone else.

However the phone is held as a round starts is level, and **Level** sets it again. An iPhone asks before it lets a page feel it tilt. When it can't tilt, the page says why, and dragging works. Phones give readings only to pages on HTTPS.

## The games' code

A game is three files and a line:

1. `src/sim/<game>.ts`: its rules. A class under `Round` with a number of its own, which says how many controls there are and moves the one object everybody shares.
2. `src/games/<game>.ts`: its controls and its picture, which every page needs from the start. Its name and all its other words are in `src/words/`, once for each language.
3. `src/games/<game>-view.ts`: its models, and how a round is drawn. A page loads it when somebody votes for the game, so import it only there.
4. The line in `src/games/index.ts`.

The picture on its card is in `src/art/`, 768 by 512. Without one, or if it doesn't load, the card shows the game itself.

Add `?webgl` to the address to see what a browser without WebGPU draws.

## What happened in a session

While the game runs on the dev server, each page reports to it, and the server writes `logs/<start time>.jsonl`, one event a line. `bun run logs` prints the latest session, which ends where nobody reported for 15 minutes. `LOGS=folder` uses another folder, for both. A build has none of this.

- **Page:** opened (browser and system family, screen size, pixel ratio, touch, graphics card), hidden, visible and closed.
- **Room:** opened, joined, failed, lost and joined again, with Cheetah's reason, and the players this page saw join and leave.
- **Games:** votes, the winner and whether a tie was broken, the start of a round, who has which job, falls and crashes, the time at the end, or how many asked to go back. Also what each player holds the game with, and why a phone can't tilt.
- **Errors:** uncaught ones, and the one that stopped the game.
- **Dev server:** lost and reached again. A page keeps its events meanwhile and sends them later with their original times, so a dropped tunnel reads "lost the dev server" and a closed page reads "page closed". Vite loads the page again once the server is back, and the log says which page it was before. A page that is closed while the server is gone can't say so: it is listed as "never said it closed".
- **Every 5 seconds in a room:** frames per second and the worst frame, the round trip to the relay, and how often and how far the match moved the ball, the ship or the blocks from where the page had guessed them. Cheetah doesn't count that, so `devlog/corrections.ts` measures it. Corrections that run together count as one.

Each page has a random id, and pages in a room share its code. The log has no IP addresses and no full user agent. Times are by the server's clock.

A public tunnel lets strangers report too, so the server takes only small, same-origin reports of known events, limits how many, and never sends the log out. It stops at 20 MB in `logs/` and says so in its console: delete old files and restart it.

## Publishing

Rooms open without an account only on the dev server and on PurrNet's temporary links. Anywhere else the build needs a free project on [purrnet.dev](https://purrnet.dev), and must be registered with it. `.env.production` has this project's public key, which is meant to be public.

Each push to `main` tests the game, builds it, registers the build and puts it on GitHub Pages: see `.github/workflows/publish.yml`. The registration uses the publisher token from the project's Relay page, in the repository secret `PURR_CONSENSUS_PUBLISHER_TOKEN`. The job stops if the build couldn't be registered, since its rooms wouldn't open. Everyone in a room needs the same build, so a room that is open while a new one is published takes nobody who loads the page afterwards.

To publish a copy of your own, put your project's key in `.env.production`, add the secret, and choose **GitHub Actions** under Settings, Pages.

WebGPU and tilting need HTTPS. The match runs on several threads if the site sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. GitHub Pages can't, so there it runs on one, which is enough for these games.

`HOSTING` in `src/settings.ts` says who runs a room. To play without PurrNet's servers, set it to `"player-hosted"`, run `bunx purr-relay` and put the address it prints in `.env.local` as `VITE_RELAY`. The game then ends when whoever opened the room leaves.

## Files

| File | Holds |
|---|---|
| `src/sim/` | the match: players, the vote, the jobs and the rules of each game. Cheetah compiles it to WebAssembly |
| `src/games/` | what the page knows of each game: words, controls and drawing |
| `src/art/` | the pictures on the cards |
| `src/view/` | the graphics card, and the toys the games are built of |
| `src/hands.ts` | keyboard, mouse and fingers |
| `src/tilt.ts` | tilting the phone |
| `src/hints.ts` | what a player is told to do, for the device they hold |
| `src/room.ts` | opening, joining and losing a room, and why it failed |
| `src/words/` | every word a player reads, in English and Portuguese. `index.html` picks the language |
| `src/screen.ts` | the cards, the words around a round, the room panel and the error page |
| `src/sounds.ts` | the sounds, made in the browser |
| `src/main.ts` | puts them together |
| `src/settings.ts` | hosting and the number of players |
| `src/game/` | written by the build |
| `devlog/` | the session log: what a page may report, the page's and the server's side, and the timeline |

## License

[MIT](LICENSE)
