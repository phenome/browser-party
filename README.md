# Browser Party

**Play it: https://phenome.github.io/browser-party/**

Small games for up to eight friends who play together in the browser, on phones and computers. Send a link, vote on a game, and play its levels, each a minute or so and each harder than the last. Nobody can lose. The match runs on [PurrNet Cheetah](https://purrnet.dev/docs/cheetah), and [Three.js](https://threejs.org) draws it.

```sh
bun install
bun run dev         # http://localhost:5173
bun run logs        # what happened in the latest session on the dev server
bun run test        # the vote, the teams, each game at each level played by scripted players, tilting, the log, in 15 seconds
bun run test:tabs   # players in real browsers, some of them phones, in a few minutes
bun run build       # type check and production build, in dist/
```

It needs [Bun](https://bun.sh), Node 24.22 or newer (Vite runs on it) and a browser with WebGPU or WebGL 2. The first run downloads Cheetah's compiler, about 100 MB. `test:tabs` also needs the internet, a graphics card and Chromium: set `CHROMIUM` if it isn't at `/usr/bin/chromium`. `PICTURES=folder` saves what the players see, and `bun tests/tabs.ts tie` runs only the checks with that in their name.

## Playing

Press **Share** on a phone or **Copy link** on a computer, and send the link. That opens the room, so there is none before somebody wants one, and the link can be sent at once. Everyone taps a game, or presses its number. The first vote starts 15 seconds, and once everybody has voted there are 3 left. A tie is broken at random. **Back to games** ends a round when half the players press it.

The players are two teams, and each holds a control or two of its own. What a team does is the average of what its players do, so all of them have to agree. Whoever does nothing for 3 seconds, or exactly the same for 10, isn't counted until they move again. Whoever joins during a round goes to the smaller team at once, and someone changes teams if one gets two players larger than the other. Alone, a player is both teams.

| Game | The two teams | On a phone | On a computer |
|---|---|---|---|
| Shared Marble | One tilts the board left and right, the other forward and back, to roll the ball to the flag | Tilt, or drag | Arrow keys or W A S D |
| One Engine Each | Each has an engine of the ship, to land it on the pad with the lights | Hold the screen | Hold Space or the mouse button |
| Shadow Match | One turns the blocks left and right, the other up and down, until the shadow fills the outline. From level 5 on, the second team rolls them too. Someone alone never has to | Tilt, or drag | Arrow keys or W A S D |
| Two Left Feet | Each has a leg of the robot, to walk it to the finish. Holding lifts the foot and swings it forward, and letting go puts it down. With both feet in the air it falls on its nose | Hold the screen | Hold Space or the mouse button |
| Wobbly Tower | One drives the crane, the other lowers the block on its rope, to stack a tower up to the line | Tilt, or drag; hold the screen | Arrow keys or A D; Space or the mouse button |
| Mirror Relay | One turns the first mirror with left and right, the other the second with forward and back, to send the light to a sleeping crystal until it wakes up | Tilt, or drag | Arrow keys or W A S D |

After a level, half the players choose **Next level** (or press Enter) or **Back to games**. The room remembers how far each game got, and takes over the levels of whoever opened it. Levels get harder up to the tenth, and go on for ever after it, each with a new map:

- **Shared Marble:** a new maze each time, with narrower passages, more holes and fewer checkpoints.
- **One Engine Each:** a new course each time, longer, with taller towers, narrower gaps and rocks that move.
- **Shadow Match:** three of 20 shapes, none of them again until all were there, that start further off and have to match better.
- **Two Left Feet:** a new way each time, longer and with fewer flags to come back to. Hurdles come from level 2 on, stairs from 4, stones with gaps from 6 and ice from 8.
- **Wobbly Tower:** new blocks each time, more of them, narrower and in odd shapes, on a longer rope that swings more, then in the wind, and with more of the tower loose before a clamp holds it.
- **Mirror Relay:** four to ten crystals, each with a new board, that get smaller, with more walls. From level 3 on, some can only be reached by a third mirror that is fixed, and from level 6 on, some move.

A link keeps working. If its room has ended, the first to follow it opens a new one with the same code, and the others find them there. A page that loses its connection goes back to its room by itself, and a phone does so when the player comes back from another app.

The page is in English, or in Brazilian Portuguese if the browser asks for Portuguese first.

However the phone was held just before a round is level, and the game slowly follows when the player holds it another way. **Center** sets it at once. An iPhone asks before it lets a page feel it tilt. A phone whose usual sensor is missing or stuck tilts with its accelerometer instead. When nothing works, or the readings stop changing, the page says so for a few seconds and shows a pad to drag on, though dragging works anywhere. Phones give readings only to pages on HTTPS.

## The games' code

A game is three files and a line:

1. `src/sim/<game>.ts`: its rules. A class under `Round` with a number of its own, which says which controls each team holds and moves the one object everybody shares. It makes its map from the level and the seed it begins with, by `src/sim/dice.ts`, so that the page can make the same one. A game without a map, such as Shadow Match, needs no seed.
2. `src/games/<game>.ts`: its controls and its picture, which every page needs from the start. Its name and all its other words are in `src/words/`, once for each language.

   Each control is a tilt (`sideways`, `forward` or `roll`) or a button (`press`), and a game can have one of each. Someone alone holds the first two, and the page finds the keys, halves of the screen and hints for them. A game of two buttons also says in `each` what they are for.
3. `src/games/<game>-view.ts`: its models, and how a round is drawn. A page loads it when somebody votes for the game, so import it only there.
4. The line in `src/games/index.ts`.

The tests find a game by that line. They ask for one thing more: a scripted player in `tests/pilots.ts`, which sees all the numbers, lists of numbers and vectors of the round.

The picture on its card is in `src/art/`, 768 by 512. Without one, or if it doesn't load, the card shows the game itself.

Add `?webgl` to the address to see what a browser without WebGPU draws.

## What happened in a session

While the game runs on the dev server, each page reports to it, and the server writes `logs/<start time>.jsonl`, one event a line. `bun run logs` prints the latest session, which ends where nobody reported for 15 minutes. `LOGS=folder` uses another folder, for both. A build has none of this.

- **Page:** opened (browser and system family, screen size, pixel ratio, touch, graphics card), hidden, visible and closed.
- **Room:** opened, joined, failed, lost and joined again, with Cheetah's reason, and the players this page saw join and leave.
- **Games:** votes, the winner and whether a tie was broken, the start of a round and its level, who has which job, what set the players back, the time at the end, or how many asked to go back. Also what each player holds the game with, and why a phone can't tilt.
- **Errors:** uncaught ones, and the one that stopped the game.
- **Dev server:** lost and reached again. A page keeps its events meanwhile and sends them later with their original times, so a dropped tunnel reads "lost the dev server" and a closed page reads "page closed". Vite loads the page again once the server is back, and the log says which page it was before. A page that is closed while the server is gone can't say so: it is listed as "never said it closed".
- **Every 5 seconds in a room:** frames per second and the worst frame, the round trip to the relay, and how often and how far the match moved what the players move together from where the page had guessed them. Cheetah doesn't count that, so `devlog/corrections.ts` measures it. Corrections that run together count as one.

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
| `src/sim/` | the match: players, the vote, the teams, the levels, and the rules and maps of each game. Cheetah compiles it to WebAssembly |
| `src/games/` | what the page knows of each game: its picture, controls and drawing |
| `src/art/` | the pictures on the cards |
| `src/view/` | the graphics card, and the toys the games are built of |
| `src/hands.ts` | keyboard, mouse and fingers |
| `src/tilt.ts` | tilting the phone |
| `src/teams.ts` | what each player and each team does now, to show it |
| `src/hints.ts` | what a player is told to do, for the device they hold |
| `src/room.ts` | opening, joining and losing a room, and why it failed |
| `src/words/` | the words a player reads, in English and Portuguese. `index.html` picks the language, and has the few that are needed before the game loads |
| `src/screen.ts` | the cards, the words around a round, the room panel and the error page |
| `src/sounds.ts` | the sounds, made in the browser |
| `src/main.ts` | puts them together |
| `src/settings.ts` | hosting and the number of players |
| `src/game/` | written by the build |
| `devlog/` | the session log: what a page may report, the page's and the server's side, and the timeline |

## License

[MIT](LICENSE)
