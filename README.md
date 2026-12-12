# Ember Atlas — a lantern-lit maze game

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/Collapse-body/ember-atlas-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/Collapse-body/ember-atlas-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

Entry for the [make.fun bounty "Make the best maze game"](https://make.fun/bounty/best-maze-game-20261212-1200)
($100 shared by the top 50, deadline 2026-12-13 20:00 CST). MIT licensed.

The garden redraws itself every night, and you are its cartographer. Cross
three hedge mazes by lantern light: gather each maze's three star-seeds to
unchain its gate, ink your atlas as you walk — the map panel fills in with
every tile you explore — and slip past the ink sentries that drift toward
your light. Every run is timed and counted: time, steps, seeds, score and
mapped percentage are always on screen, and dawn grades your chart with stars.

## Play

No build step and no network: serve `game/` with any static server, or

```sh
node serve.ts        # then open http://localhost:8080
```

- Arrow keys / WASD — walk (hold to keep walking); hold Shift to hurry
- Click any tile — pathfind there, with a dotted route preview
- P pause · R restart the maze · M mute · Enter begin / continue
- `?seed=<n>` replays the same garden; sentries cost a lantern flame and
  send you back to the entrance, three flames and the night ends

## How it is built

Plain ES modules on a 1280×720 canvas, no libraries and no assets: hedges,
the cloaked cartographer, sentries, particles and the atlas are all drawn in
code, and every sound is synthesised with WebAudio. Mazes are carved by a
seeded recursive backtracker with a few walls knocked through for escape
loops; the gate sits at the tile farthest by walking distance, star-seeds
are spread across dead ends, and click-to-walk plus sentry wandering share
one BFS pathfinder.

- `game/index.html` + `game/src/` — the playable game (`main.js`, `maze.js`,
  `random.js`, `audio.js`)
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
  (locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`)
- `screenshots/` — four real renders of the game (title, mid-maze with the
  atlas filling in, the unchained gate, dawn)
