# WARZONE — Architecture

All diagrams below are derived from the actual source. Every node maps to a
real file, export, or DOM element you can grep for.

## Module map

The game is a single-page Vite app. `main.js` owns the Three.js scene, the
render loop, input, and all combat. `game-logic.js` is a pure, dependency-free
module (no DOM, no Three) that holds the rules and is fully unit-tested.
`screens.js` is the menu router that drives the DOM overlays in `index.html`.
The pure module is shared by both the game and the menus so the displayed
weapon/economy data and the in-run behaviour can never drift.

```mermaid
graph TD
  HTML["index.html<br/>screen overlays + HUD + manifest link"]
  CSS["src/style.css<br/>Vice neon design tokens"]
  INTRO["src/intro.js<br/>boot particle canvas"]
  MAIN["src/main.js<br/>Three scene, render loop, input, combat"]
  SCREENS["src/screens.js<br/>createRouter() menu state machine"]
  LOGIC["src/game-logic.js<br/>pure rules: weapons, waves, economy, settings"]
  THREE["three + postprocessing<br/>(EffectComposer, UnrealBloomPass)"]
  SW["public/sw.js<br/>runtime cache service worker"]
  MAN["public/manifest.webmanifest + icons"]

  HTML --> MAIN
  HTML --> CSS
  HTML --> MAN
  MAIN --> INTRO
  MAIN --> THREE
  MAIN --> SCREENS
  MAIN --> LOGIC
  MAIN -. "registers (prod only)" .-> SW
  SCREENS --> LOGIC
  SCREENS -. "hooks: startRun / stopRun / applySettings / onSaveChanged" .-> MAIN
```

## Screen-flow state machine

`createRouter()` in `screens.js` shows exactly one `.wz-screen` overlay at a
time and keeps a back-stack so Back/ESC walks up the flow. The play path is
`mainmenu → mode → character → loadout → (run)`; Garage, Shop, Settings,
Leaderboard, How to Play, and Achievements are standalone pages reachable from
the hub. Each node is a key in the router's `SCREENS` map.

```mermaid
stateDiagram-v2
  [*] --> boot
  boot --> mainmenu : runBoot() auto-advance

  mainmenu --> mode : PLAY
  mode --> character : CONTINUE (mode-next)
  character --> loadout : DEPLOY (goLoadout)
  loadout --> game : DEPLOY (startRun)

  mainmenu --> loadout : GARAGE (view-only)
  mainmenu --> shop : SHOP
  mainmenu --> settings : SETTINGS
  mainmenu --> leaderboard : LEADERBOARD
  mainmenu --> howto : HOW TO PLAY
  mainmenu --> achievements : ACHIEVEMENTS

  game --> results : death / run end
  results --> game : PLAY AGAIN (restart)
  results --> mainmenu : MENU (quitToMenu)

  mode --> mainmenu : BACK
  character --> mode : BACK
  loadout --> character : BACK
  shop --> mainmenu : BACK
  settings --> mainmenu : DONE
  leaderboard --> mainmenu : BACK
  howto --> mainmenu : BACK
  achievements --> mainmenu : BACK
```

## Core game loop / combat sequence

Once a run starts, `main.js` requests pointer lock and runs a `requestAnimation
Frame` loop: it reads input, steps movement and AI, resolves shots through the
pure damage math in `game-logic.js`, and renders the scene through the bloom
composer. Kills feed score, streaks, and cash.

```mermaid
sequenceDiagram
  participant Player
  participant Input as main.js (input)
  participant Loop as render loop
  participant Logic as game-logic.js
  participant Scene as Three scene + composer

  Player->>Input: WASD / mouse / click / R / G
  Input->>Loop: update movement + intent
  Loop->>Logic: calcDamageFalloff() + HEADSHOT_MULT
  Logic-->>Loop: applied damage
  Loop->>Logic: enemiesPerWave() / isBossWave() / streakTier()
  Logic-->>Loop: spawn count, boss flag, streak tier
  Loop->>Scene: move enemies, spawn FX (shake, gibs, slow-mo)
  Scene-->>Player: rendered frame + HUD update
  Loop->>Logic: enemyPayout() on kill
  Logic-->>Loop: score + cash delta
```

## Run / economy loop

The "one more run" hook. A run earns score; on death `cashFromScore()` converts
it to meta-currency that is banked into the persistent save (`localStorage` via
`serializeSave`/`deserializeSave`). The Shop spends that cash through
`Economy.buy()` on upgrades from `UPGRADES`; owned upgrades carry into the next
run, which starts stronger.

```mermaid
flowchart LR
  RUN["RUN<br/>survive waves (main.js)"] -->|score| DEATH["Results screen<br/>game-over overlay"]
  DEATH -->|cashFromScore| BANK["Save<br/>SAVE_STORAGE_KEY in localStorage"]
  BANK --> SHOP["Black Market<br/>buildShop() in screens.js"]
  SHOP -->|Economy.buy| UPG["Owned upgrades<br/>save.owned"]
  UPG -->|applied at run start| RUN
```
