# WARZONE: Last Stand

> A neon Vice City wave-survival FPS that runs in any modern browser. Pick an
> operative, build a loadout, survive escalating waves, bank cash, and come
> back stronger.

[![CI](https://github.com/Gauthambinoy20/warzone/actions/workflows/ci.yml/badge.svg)](https://github.com/Gauthambinoy20/warzone/actions/workflows/ci.yml)
[![Security](https://github.com/Gauthambinoy20/warzone/actions/workflows/security.yml/badge.svg)](https://github.com/Gauthambinoy20/warzone/actions/workflows/security.yml)
[![CodeQL](https://github.com/Gauthambinoy20/warzone/actions/workflows/codeql.yml/badge.svg)](https://github.com/Gauthambinoy20/warzone/actions/workflows/codeql.yml)
[![Pages](https://github.com/Gauthambinoy20/warzone/actions/workflows/deploy.yml/badge.svg)](https://github.com/Gauthambinoy20/warzone/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-ff2e88.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Three.js-r160-00e5ff.svg)](https://threejs.org)
[![Vite](https://img.shields.io/badge/Vite-6-646cff.svg)](https://vitejs.dev)
[![PWA](https://img.shields.io/badge/PWA-installable-ff2e88.svg)](#install-as-an-app)

![Main menu](docs/screenshots/main-menu.png)

## What it is

WARZONE is a first-person, wave-survival arena shooter set in a neon
80s-Miami city. It is fully static: a Vite build of vanilla JavaScript and
Three.js, no backend, all progress saved in `localStorage`. You boot into a
slick menu hub, choose an operative and a two-weapon loadout, then drop into
the city to hold the line wave after wave — every fifth wave a boss arrives.
Kills heal you and pay out cash you spend at the Black Market between runs.

## How to play

The run loop is the hook:

**Pick an operative → build a loadout → survive waves → earn cash → shop
upgrades → push deeper → bosses every 5 waves → die → bank cash → run again,
stronger.**

Controls:

| Key            | Action            |
| -------------- | ----------------- |
| `WASD`         | Move              |
| `Mouse`        | Aim (360°)        |
| `Click`        | Shoot             |
| `Right click`  | Zoom / ADS        |
| `Scroll`       | Switch weapon     |
| `R`            | Reload            |
| `Shift`        | Sprint            |
| `Space`        | Jump              |
| `C`            | Crouch            |
| `G`            | Grenade           |
| `F`            | Flashlight        |
| `1` – `4`      | Powerups          |
| `Esc`          | Pause             |

Tips: every kill heals you (+25 HP) so staying aggressive keeps you alive;
headshots deal 2.5× damage; weapons fall off with range; a boss plus two
guards arrives every 5th wave.

## Features

- **Four operatives** with real stat tradeoffs — Tanner (all-rounder), Vice
  (glass cannon), Razor (speed/fast reload), Ghost (tank).
- **Seven weapons** — Assault Rifle, Shotgun, Sniper Rifle, SMG, Pistol,
  Marksman DMR, Minigun — picked as a distinct primary + secondary.
- **Meta progression** — cash banked across runs, spent on weapon tiers and
  perks at the Black Market; upgrades persist into the next run.
- **Escalating waves** with bosses every fifth wave, enemy variety, and
  difficulty tiers (Rookie / Vice / Insane).
- **Combat juice** — screen shake, hitstop, gibs, slow-mo, kill-streak
  escalation.
- **Beauty pass** — Vice-City sunset palette, bloom/postprocessing, neon city
  arena.
- **Installable PWA** — manifest + service worker + icons; works offline after
  first load.

## Screens

The game is a flow of screens driven by one small router (`src/screens.js`):

| Screen            | Purpose                                          |
| ----------------- | ------------------------------------------------ |
| Boot / Loading    | Branded loader while the city warms up           |
| Main Menu         | Hub: Play, Garage, Shop, Leaderboard, Settings…  |
| Mode Select       | Survival / Endless + difficulty                  |
| Character Select  | Choose your fighter                              |
| Garage / Loadout  | Pick primary + secondary weapon                  |
| Black Market      | Spend cash on weapon tiers + perks               |
| In-Game HUD       | Score, wave, combo, health, ammo, minimap        |
| Pause             | Resume, settings, quit to menu                   |
| Results           | Run stats, cash banked, share                    |
| Leaderboard       | Local high scores                                |
| Settings          | Sensitivity, volume, graphics quality            |
| How to Play       | Controls + tips                                  |
| Achievements      | Goal grid                                        |

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full screen-flow
state machine and game-loop diagrams.

### The menus

| Choose your fighter                               | Garage                            |
| ------------------------------------------------- | --------------------------------- |
| ![Character select](docs/screenshots/character-select.png) | ![Garage](docs/screenshots/garage.png) |

| Black Market                                  | In a real run                          |
| --------------------------------------------- | -------------------------------------- |
| ![Black Market](docs/screenshots/black-market.png) | ![Gameplay](docs/screenshots/gameplay.png) |

> The gameplay frame above is captured from an actual run of the production
> build, not staged.

## Tech stack

- **Three.js** (r160) for the 3D scene, with `EffectComposer` + `UnrealBloom
  Pass` postprocessing.
- **Vanilla JS** game and menu code; no UI framework.
- **Vite 6** build and dev server; `base: "./"` so the build works on GitHub
  Pages.
- **Vitest** for the pure logic suite (111 tests over weapons, waves, economy,
  settings).
- **ESLint + Prettier** for lint/format.
- Hand-rolled **PWA** (manifest + service worker + icons), no extra deps.

## Quick start

```bash
npm install        # install dependencies
npm run dev        # dev server with HMR
npm run build      # production build into dist/
npm run preview    # serve the production build on :4173
npm test           # run the Vitest suite (111 tests)
npm run lint       # eslint
npm run format:check
```

## Install as an app

The site ships a web manifest, icons, and a service worker, so Chrome and
other PWA-capable browsers offer **Install** from the address bar. Installed,
it launches fullscreen with the Vice palette and the in-app cache serves it
offline after the first load. The service worker only registers in the
production build (`import.meta.env.PROD`), so dev with HMR is never cached.

## Architecture

`src/main.js` owns the Three.js scene, the render loop, input, and all combat.
`src/game-logic.js` is a pure, dependency-free module (no DOM, no Three) that
holds every rule — weapons, wave scaling, the economy, settings clamping — and
is the part covered by the test suite. `src/screens.js` is the menu router that
drives the DOM overlays in `index.html`. The pure module is shared by both the
game and the menus so displayed data and in-run behaviour can never drift.
Full diagrams (module map, screen-flow state machine, combat sequence, economy
loop) are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Why I built it

✍️ TODO: my words.

## License

[MIT](LICENSE) © 2026 Gautham Binoy.
