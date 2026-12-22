# ☀️ Sunbeam Kart GP

[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/mytlyy0745/kart-racer-20261223/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rate](https://make.fun/badge/best-kart-racer-game-20261222-1600/mytlyy0745/kart-racer-20261223/rate.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![prize](https://make.fun/badge/best-kart-racer-game-20261222-1600/mytlyy0745/kart-racer-20261223/prize.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

An original pseudo-3D kart racer in plain canvas 2D — no libraries, no image
assets, no network. Every kart, palm tree, billboard and grandstand is painted
with canvas paths at draw time. Built for the make.fun
[Best Kart Racer Game](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
competition.

![Racing the pack on Palm Beach Circuit](screenshots/1-race.png)

## The race

You start **8th on the grid**, whole field in view under the start gantry, and
fight through seven rival karts — Mango, Pepper, Bubbles, Violet, Cocoa,
Minty and Sunny — over **3 laps** of Palm Beach Circuit: a start straight with
grandstands, a hill crest, S-curves through palm groves, a hairpin, downhill
esses and a long home straight.

- **Item boxes** — drive through a floating `?` box for a random item, weighted
  by position (leaders get defence, the back of the pack gets the big boosts):
  - 🌶️ **Chili Boost** — fire-breathing top speed
  - 🫧 **Bubble Shield** — one free save from a banana peel
  - 🍌 **Banana Peel** — drop it behind you and watch rivals spin
  - 🧲 **Magnet Coins** — coins fly to you for 7 seconds
- **Coins** — collect gold coins on the racing line; every 10 raises your pace.
- **Drifting** — hold Shift through a corner to charge smoke and sparks, then
  release for a drift boost (blue sparks = boost, orange = super boost).
- **Rivals with brains** — racing lines, curve braking, rubber-banding,
  jostling, their own boosts, shields and banana-dodging. They finish too.
- **Full race furniture** — 3-2-1-GO countdown with gantry lights, live
  position (1st–8th), lap counter, minimap, speedometer, race timer, best lap,
  confetti finish and a results table.

## How to play

Open `game/index.html` in a desktop browser (or serve the folder), then:

| Input | Action |
|---|---|
| ← → / A D | Steer |
| ↑ / W | Accelerate |
| ↓ / S | Brake & reverse |
| Shift (hold, while steering) | Drift — release for a boost |
| Space / E | Use held item |
| Enter / click | Start, confirm, race again |
| P / Esc | Pause |
| M | Mute |
| R | Restart race |
| Mouse hold + slide | Steer (hold upper area to accelerate) |

Stay off the grass — offroad drag will kill your speed, and the red/white
rumble strips buzz. Fast curves throw you wide, so brake or drift the hairpin.

## Screenshots

Deterministic staging renders (also handy for testing):
`game/index.html?shot=race&seed=1`, `?shot=grid`, `?shot=boost`, `?shot=finish`.

| | |
|---|---|
| ![On the grid](screenshots/2-grid.png) | ![Drift boost](screenshots/3-boost.png) |
| ![Finish](screenshots/4-finish.png) | |

## Project layout

```
main.ts            Node 22 entry: copies game/ + screenshots/ to the output
                   folder and writes dossier.json (vendored make.fun lib)
game/index.html    the page (canvas + module entry)
game/src/main.js   race states, player physics, items, particles, staging
game/src/track.js  circuit construction, scenery, pickups, minimap outline
game/src/karts.js  racer roster, item economy, rival AI
game/src/render.js sky, pseudo-3D road, scenery, kart sprites, title screen
game/src/input.js  keyboard + mouse
game/src/audio.js  WebAudio engine hum and effects (no audio files)
game/src/hud.js    race HUD, countdown, results table
screenshots/       1280×480 staging renders (first is the cover)
vendor/            make.fun dossier library (unmodified)
```

Run the entry locally with `MAKEFUN_OUTPUT_DIR=out node main.ts`.

## License

MIT — see [LICENSE](LICENSE).
