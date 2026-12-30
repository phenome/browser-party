# bloody

A small multiplayer game for the browser: up to four friends fly around the same spinning cube. The match runs on [PurrNet Cheetah](https://purrnet.dev/docs/cheetah), and the drawing is plain WebGPU.

```sh
bun install
bun run dev         # http://localhost:5173
bun run test        # the rules of flight, the mesh and the failure messages, in under a second
bun run test:tabs   # two players in real browsers, in about 15 seconds
bun run build       # type check and production build, in dist/
```

It needs [Bun](https://bun.sh), Node 24.22 or newer (Vite runs on it) and a browser with WebGPU. The first run downloads Cheetah's compiler, about 100 MB. `test:tabs` also needs the internet, a graphics card and Chromium: set `CHROMIUM` if it isn't at `/usr/bin/chromium`. `PICTURES=folder` saves what the players see.

Press **Start a room** and send the link. Opening a room starts a new match, so you return to your starting place.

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
| `src/room.ts` | opening, joining and losing a room, and what each failure says |
| `src/screen.ts` | the room panel and the error page |
| `src/main.ts` | puts them together |
| `src/settings.ts` | hosting and the number of players |
| `src/game/` | written by the build |
