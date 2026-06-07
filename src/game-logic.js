// Pure game logic and data: no DOM, no Three.js, no Web Audio.
// These are the single source of truth for weapon stats, damage math,
// wave/economy scaling and the procedural noise / day-night helpers.
// main.js imports everything here so the values are never duplicated.

/* ======= WEAPONS ======= */
export const WEAPONS = [
  {
    name: "Assault Rifle",
    maxAmmo: 60,
    fireRate: 42,
    damage: 28,
    recoil: 0.03,
    spread: 0.007,
    auto: true,
    zoom: 1.5,
    reloadTime: 1000,
    tracerColor: 0xffdd44,
    optimalRange: 25,
    maxRange: 60,
    recoilPattern: [
      { x: 0.003, y: 0.012 },
      { x: 0.006, y: 0.014 },
      { x: 0.008, y: 0.011 },
      { x: 0.004, y: 0.015 },
      { x: -0.003, y: 0.013 },
      { x: -0.007, y: 0.012 },
      { x: -0.005, y: 0.014 },
      { x: -0.002, y: 0.01 },
      { x: 0.005, y: 0.016 },
      { x: 0.009, y: 0.011 },
    ],
  },
  {
    name: "Shotgun",
    maxAmmo: 12,
    fireRate: 350,
    damage: 22,
    recoil: 0.1,
    spread: 0.05,
    auto: false,
    zoom: 1.2,
    reloadTime: 1400,
    tracerColor: 0xffaa22,
    pellets: 10,
    optimalRange: 10,
    maxRange: 25,
    recoilPattern: [
      { x: 0.02, y: 0.04 },
      { x: -0.015, y: 0.035 },
      { x: 0.025, y: 0.045 },
      { x: -0.02, y: 0.038 },
      { x: 0.018, y: 0.042 },
      { x: -0.022, y: 0.04 },
      { x: 0.01, y: 0.05 },
      { x: -0.012, y: 0.036 },
    ],
  },
  {
    name: "Sniper Rifle",
    maxAmmo: 8,
    fireRate: 600,
    damage: 180,
    recoil: 0.12,
    spread: 0.0005,
    auto: false,
    zoom: 4,
    reloadTime: 1800,
    tracerColor: 0x44ddff,
    optimalRange: 50,
    maxRange: 180,
    recoilPattern: [
      { x: 0.0, y: 0.04 },
      { x: 0.002, y: 0.038 },
      { x: -0.002, y: 0.042 },
      { x: 0.001, y: 0.036 },
      { x: -0.001, y: 0.04 },
      { x: 0.0, y: 0.044 },
      { x: 0.003, y: 0.037 },
      { x: -0.003, y: 0.041 },
    ],
  },
  {
    name: "SMG",
    maxAmmo: 80,
    fireRate: 35,
    damage: 16,
    recoil: 0.02,
    spread: 0.02,
    auto: true,
    zoom: 1.3,
    reloadTime: 900,
    tracerColor: 0xffee66,
    optimalRange: 18,
    maxRange: 45,
    recoilPattern: [
      { x: 0.004, y: 0.006 },
      { x: 0.002, y: 0.007 },
      { x: -0.003, y: 0.005 },
      { x: -0.005, y: 0.006 },
      { x: -0.003, y: 0.007 },
      { x: 0.001, y: 0.005 },
      { x: 0.005, y: 0.006 },
      { x: 0.003, y: 0.008 },
      { x: -0.002, y: 0.005 },
      { x: -0.004, y: 0.007 },
      { x: 0.002, y: 0.006 },
      { x: 0.004, y: 0.005 },
    ],
  },
  {
    name: "Pistol",
    maxAmmo: 17,
    fireRate: 140,
    damage: 34,
    recoil: 0.04,
    spread: 0.01,
    auto: false,
    zoom: 1.2,
    reloadTime: 700,
    tracerColor: 0xffffaa,
    optimalRange: 20,
    maxRange: 50,
    recoilPattern: [
      { x: 0.0, y: 0.02 },
      { x: 0.003, y: 0.022 },
      { x: -0.003, y: 0.021 },
      { x: 0.002, y: 0.023 },
    ],
  },
  {
    name: "Marksman DMR",
    maxAmmo: 20,
    fireRate: 200,
    damage: 75,
    recoil: 0.07,
    spread: 0.002,
    auto: false,
    zoom: 2.5,
    reloadTime: 1500,
    tracerColor: 0x66ffcc,
    optimalRange: 70,
    maxRange: 140,
    recoilPattern: [
      { x: 0.0, y: 0.05 },
      { x: 0.002, y: 0.048 },
      { x: -0.002, y: 0.052 },
      { x: 0.001, y: 0.046 },
    ],
  },
  {
    name: "Minigun",
    maxAmmo: 200,
    fireRate: 28,
    damage: 14,
    recoil: 0.018,
    spread: 0.03,
    auto: true,
    zoom: 1.1,
    reloadTime: 2600,
    tracerColor: 0xff8844,
    optimalRange: 25,
    maxRange: 60,
    recoilPattern: [
      { x: 0.005, y: 0.005 },
      { x: -0.004, y: 0.006 },
      { x: 0.006, y: 0.004 },
      { x: -0.005, y: 0.006 },
      { x: 0.003, y: 0.005 },
      { x: -0.006, y: 0.005 },
      { x: 0.007, y: 0.006 },
      { x: -0.003, y: 0.004 },
    ],
  },
];

/* ======= CHARACTERS ======= */
// Playable operatives shown on the character-select screen. Each one is a
// real tradeoff built around a 1.0 baseline: bump one stat, pay for it in
// another so no pick is strictly best. `tint` is a hex int used to colour the
// first-person weapon mesh. NOTE: index.html hardcodes one card per entry and
// must be kept in sync with this array (same order, name, tagline, stats).
export const CHARACTERS = [
  {
    id: "tanner",
    name: "TANNER",
    tagline: "All-rounder. No excuses.",
    tint: 0xffffff,
    healthMult: 1.0,
    speedMult: 1.0,
    damageMult: 1.0,
    reloadMult: 1.0,
  },
  {
    id: "vice",
    name: "VICE",
    tagline: "Glass cannon. Hits like a freight train.",
    tint: 0xff2e88,
    healthMult: 0.75,
    speedMult: 1.1,
    damageMult: 1.45,
    reloadMult: 1.0,
  },
  {
    id: "razor",
    name: "RAZOR",
    tagline: "Fast hands, faster feet.",
    tint: 0x00e5ff,
    healthMult: 0.9,
    speedMult: 1.3,
    damageMult: 0.9,
    reloadMult: 0.65,
  },
  {
    id: "ghost",
    name: "GHOST",
    tagline: "Slow, silent, unkillable.",
    tint: 0xffa028,
    healthMult: 1.6,
    speedMult: 0.8,
    damageMult: 0.95,
    reloadMult: 1.15,
  },
];

// Pure helper: returns a NEW state object with the character's multipliers
// folded in. Health and maxHealth scale together so you spawn at full. Speed,
// damage and reload multipliers are stored on the state for main.js to read
// at the point each one is applied (movement, hit math, reload timer).
export function applyCharacter(baseState, char) {
  const maxHealth = Math.round((baseState.maxHealth || 100) * char.healthMult);
  return {
    ...baseState,
    maxHealth,
    health: maxHealth,
    speedMult: char.speedMult,
    damageMult: char.damageMult,
    reloadMult: char.reloadMult,
    characterId: char.id,
  };
}

/* ======= DAMAGE MATH ======= */
// Distance-based damage falloff. Full damage inside the optimal range,
// fades to 30% at max range, linearly in between.
export function calcDamageFalloff(baseDmg, dist, w) {
  const opt = w.optimalRange || 25;
  const max = w.maxRange || 60;
  if (dist <= opt) return baseDmg;
  if (dist >= max) return baseDmg * 0.3;
  const t = (dist - opt) / (max - opt);
  return baseDmg * (1 - t * 0.7);
}

// Multipliers applied to base weapon damage on a hit.
export const HEADSHOT_MULT = 2.5;
export const RAPID_FIRE_MULT = 1.3;

/* ======= WAVE SCALING ======= */
// Number of enemies that spawn on a given wave.
export function enemiesPerWave(wave) {
  return Math.floor(4 + wave * 2);
}

// Enemy movement speed multiplier that ramps up each wave.
export function waveSpeedMult(wave) {
  return 1 + wave * 0.05;
}

// Enemy fire accuracy multiplier, capped at 2x.
export function waveAccuracyMult(wave) {
  return Math.min(1 + wave * 0.03, 2.0);
}

/* ======= BOSSES & ENEMY VARIETY (PHASE D) ======= */
// Every 5th wave is a boss wave: one big, telegraphed enemy instead of the
// usual swarm tail. Wave 0 is never a boss wave so a fresh run starts normally.
export function isBossWave(wave) {
  return Number.isInteger(wave) && wave > 0 && wave % 5 === 0;
}

// Boss HP curve. Bosses are the run's spike fights, so HP climbs with the boss
// number (wave/5) on top of the difficulty scalar. The curve is intentionally
// steep-but-bounded: linear growth, no exponential blowups that would make a
// late boss an unkillable bullet sponge. Returns a rounded, positive integer.
export function bossHealth(wave, diff = 1) {
  const bossNum = Math.max(1, Math.floor(wave / 5));
  // 600 base, +260 per boss tier. Boss 1 (wave 5) = 860, boss 2 (wave 10) = 1120.
  const raw = (600 + bossNum * 260) * (diff > 0 ? diff : 1);
  return Math.max(1, Math.round(raw));
}

// The boss's telegraphed special attack timing, in seconds. windup is the
// readable tell (colour flash / scale pulse) before the hit lands; cooldown is
// the gap between specials. Kept here so the tell can never silently drift out
// of sync with the damage application in main.js.
export const BOSS_SPECIAL = {
  windup: 1.2,
  cooldown: 6,
  slamRadius: 9,
  slamDamage: 34,
};

// Per-type unlock gating by wave. Mirrors the original fast(>=2)/heavy(>=3)
// pattern and extends it with the Phase D roster so new threats arrive in a
// readable order rather than all at once. Pure so the spawn picker and tests
// share one schedule.
export const ENEMY_UNLOCK_WAVE = {
  normal: 1,
  fast: 2,
  heavy: 3,
  ranged: 3,
  swarm: 4,
  shielded: 6,
  exploder: 7,
  boss: 5,
};

// True when a given enemy type is allowed to spawn on the given wave.
export function isEnemyUnlocked(type, wave) {
  const min = ENEMY_UNLOCK_WAVE[type];
  if (min === undefined) return false;
  return wave >= min;
}

// The set of regular (non-boss) types eligible on a wave, in roster order.
// Used by the spawn picker so it never rolls a type the wave hasn't unlocked.
export function unlockedEnemyTypes(wave) {
  return Object.keys(ENEMY_UNLOCK_WAVE).filter(
    (t) => t !== "boss" && isEnemyUnlocked(t, wave),
  );
}

// Score + cash payout per enemy type. Cash is what the meta-loop banks; score
// drives streaks and the leaderboard. Bosses pay out big to reward the fight.
// One source of truth so the HUD, the kill handler and the economy agree.
export const ENEMY_PAYOUT = {
  normal: { score: 100, cash: 10 },
  fast: { score: 75, cash: 8 },
  heavy: { score: 150, cash: 16 },
  ranged: { score: 120, cash: 13 },
  shielded: { score: 170, cash: 18 },
  exploder: { score: 90, cash: 12 },
  swarm: { score: 40, cash: 4 },
  boss: { score: 2000, cash: 250 },
};

// Resolve a type's payout, falling back to the normal grunt so an unknown type
// can never crash the kill path or pay nothing.
export function enemyPayout(type) {
  return ENEMY_PAYOUT[type] || ENEMY_PAYOUT.normal;
}

// Exploder tuning: how close the detonation hurts the player and for how much,
// plus the fuse length once it commits to the rush. Pure so the telegraph and
// the damage radius read the same numbers.
export const EXPLODER = {
  radius: 6,
  damage: 45,
  fuse: 0.9,
  triggerDist: 4.5,
};

// Falloff for a radial blast (exploder, boss slam): full damage at the centre,
// linearly down to zero at the edge of the radius, zero beyond. Never negative.
export function radialDamage(baseDmg, dist, radius) {
  if (radius <= 0) return 0;
  if (dist >= radius) return 0;
  if (dist <= 0) return baseDmg;
  return baseDmg * (1 - dist / radius);
}

// Kill-streak announcer tiers. Returns the headline for a given streak count, or
// null when the count doesn't cross a tier (so main.js only announces on the
// exact threshold). Thresholds escalate the existing 3/5/10 announcer into a
// full ladder topping out at GODLIKE.
export function streakTier(n) {
  const tiers = {
    2: "DOUBLE KILL",
    3: "TRIPLE KILL",
    5: "RAMPAGE",
    7: "DOMINATING",
    10: "UNSTOPPABLE",
    15: "GODLIKE",
  };
  return tiers[n] || null;
}

// Rising announcer tone: each tier crossed plays a higher note so the audio
// escalates with the streak. Maps a streak count to a frequency in Hz, clamped
// so it never shrieks. Returns null when the count isn't a tier (no sound).
export function streakTone(n) {
  if (!streakTier(n)) return null;
  // Step up ~80Hz per named tier from a 440Hz base, capped at 1200Hz.
  const order = [2, 3, 5, 7, 10, 15];
  const idx = order.indexOf(n);
  return Math.min(1200, 440 + idx * 130);
}

/* ======= ECONOMY ======= */
// Score cost to unlock each powerup slot (keys 1-4).
export const POWERUP_COSTS = {
  thermal: 500,
  drone: 1000,
  rapid: 750,
  shield: 1500,
};

/* ======= DIFFICULTY ======= */
// The three difficulty presets shown on the mode-select screen. Each maps to a
// single multiplier the wave code folds into enemy speed and hp so the choice
// has a visible, predictable effect without touching the combat tuning.
export const DIFFICULTIES = [
  { id: "rookie", name: "ROOKIE", mult: 0.8, tag: "Take it easy." },
  { id: "vice", name: "VICE", mult: 1.0, tag: "The intended fight." },
  { id: "insane", name: "INSANE", mult: 1.3, tag: "They hit back harder." },
];

// Resolve a difficulty id to its scalar. Unknown ids fall back to the 1.0
// baseline so a stale/missing save can never break a run.
export function difficultyMult(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  return d ? d.mult : 1.0;
}

/* ======= GAME MODES ======= */
// Selectable run modes. `playable` gates the disabled "coming soon" card so the
// UI can show the full roadmap honestly without letting you start it.
export const MODES = [
  {
    id: "survival",
    name: "SURVIVAL",
    tag: "Hold the line, wave after wave.",
    playable: true,
  },
  {
    id: "endless",
    name: "ENDLESS",
    tag: "No finish line. How deep can you go?",
    playable: true,
  },
  {
    id: "objectives",
    name: "OBJECTIVES",
    tag: "Defend, extract, escort. Coming soon.",
    playable: false,
  },
];

/* ======= LOADOUT ======= */
// A loadout is two distinct, in-range weapon indices: [primary, secondary].
// The default keeps the original Assault Rifle start (0) plus the SMG (3) so
// pre-loadout behaviour is preserved if a player skips the garage.
export const DEFAULT_LOADOUT = [0, 3];

// True only for a pair of distinct integer indices that both point at a real
// weapon. main.js refuses to start a run on anything else.
export function isValidLoadout(loadout) {
  if (!Array.isArray(loadout) || loadout.length !== 2) return false;
  const [a, b] = loadout;
  if (!Number.isInteger(a) || !Number.isInteger(b)) return false;
  if (a === b) return false;
  if (a < 0 || a >= WEAPONS.length) return false;
  if (b < 0 || b >= WEAPONS.length) return false;
  return true;
}

// Coerce any stored/incoming value into a usable loadout, falling back to the
// default whenever the input is missing or invalid.
export function normalizeLoadout(loadout) {
  return isValidLoadout(loadout)
    ? [loadout[0], loadout[1]]
    : [...DEFAULT_LOADOUT];
}

/* ======= ECONOMY: CASH ======= */
// Cash banked from a finished run. 1 unit per 10 score, floored, never
// negative. Phase B spends this in the shop; for now it just accumulates.
export function cashFromScore(score) {
  if (typeof score !== "number" || !isFinite(score) || score <= 0) return 0;
  return Math.floor(score / 10);
}

/* ======= ECONOMY: UPGRADES (META PROGRESSION) ======= */
// The permanent upgrades sold in the Black Market. Each has a stable `id`
// (persisted in the save), the card copy shown in the shop, a `cost` in banked
// cash, and a single typed `effect` the run folds in at one specific point.
// This array is the single source of truth: the shop reads its prices and copy
// straight from here so the UI can never drift from the numbers the run uses.
//
// effect kinds and how the run reads them:
//   magazine   {mult}  -> multiplies a weapon's maxAmmo
//   fireRate   {mult}  -> multiplies the fire INTERVAL (so <1 = faster)
//   damage     {mult}  -> multiplies hit damage
//   reload     {mult}  -> multiplies reload duration (<1 = quicker)
//   healPerKill{add}   -> flat HP healed on each kill, on top of the base heal
//   cashMult   {mult}  -> multiplies cash earned at game over
//   damageTaken{mult}  -> multiplies incoming damage (<1 = tougher)
//   moveSpeed  {mult}  -> multiplies move speed
export const UPGRADES = [
  {
    id: "extended_mag",
    name: "Extended Mag",
    desc: "+30% magazine size",
    cost: 400,
    effect: { kind: "magazine", mult: 1.3 },
  },
  {
    id: "match_trigger",
    name: "Match Trigger",
    desc: "+15% fire rate",
    cost: 650,
    // +15% fire rate = shots come 15% closer together, i.e. interval * 0.85.
    effect: { kind: "fireRate", mult: 0.85 },
  },
  {
    id: "hollow_points",
    name: "Hollow Points",
    desc: "+20% damage",
    cost: 900,
    effect: { kind: "damage", mult: 1.2 },
  },
  {
    id: "quick_hands",
    name: "Quick Hands",
    desc: "-25% reload time",
    cost: 550,
    effect: { kind: "reload", mult: 0.75 },
  },
  {
    id: "adrenaline",
    name: "Adrenaline",
    desc: "+12 HP per kill",
    cost: 700,
    effect: { kind: "healPerKill", add: 12 },
  },
  {
    id: "scavenger",
    name: "Scavenger",
    desc: "+25% cash earned",
    cost: 500,
    effect: { kind: "cashMult", mult: 1.25 },
  },
  {
    id: "iron_skin",
    name: "Iron Skin",
    desc: "-15% damage taken",
    cost: 1200,
    effect: { kind: "damageTaken", mult: 0.85 },
  },
  {
    id: "fast_boots",
    name: "Fast Boots",
    desc: "+8% move speed",
    cost: 600,
    effect: { kind: "moveSpeed", mult: 1.08 },
  },
];

// The full set of effect kinds the run knows how to apply. Tests assert every
// UPGRADE uses one of these so a typo can never ship a dead upgrade.
export const UPGRADE_KINDS = [
  "magazine",
  "fireRate",
  "damage",
  "reload",
  "healPerKill",
  "cashMult",
  "damageTaken",
  "moveSpeed",
];

const SAVE_KEY = "warzone-save";
const LEGACY_CASH_KEY = "warzone-cash";

// Look up an upgrade definition by id (null if unknown).
function findUpgrade(id) {
  return UPGRADES.find((u) => u.id === id) || null;
}

// Coerce any value into a clean save shape: a non-negative integer `cash` and a
// de-duplicated `owned` list of known upgrade ids only. Defends every entry
// point (deserialize, buy, ownedEffects) against stale or hand-edited data.
function normalizeSave(save) {
  const src = save && typeof save === "object" ? save : {};
  const cashNum = Math.floor(Number(src.cash));
  const cash = Number.isFinite(cashNum) && cashNum > 0 ? cashNum : 0;
  const ownedSrc = Array.isArray(src.owned) ? src.owned : [];
  const owned = [];
  for (const id of ownedSrc) {
    if (findUpgrade(id) && !owned.includes(id)) owned.push(id);
  }
  return { cash, owned };
}

// A fresh, empty save. Exposed so callers (and tests) share one definition of
// "new game" state.
export function emptySave() {
  return { cash: 0, owned: [] };
}

// The Economy helpers are deliberately pure: every one takes a save and returns
// a value, never mutating its input. main.js / screens.js own persistence.
export const Economy = {
  // True only when the upgrade exists, is not already owned, and is affordable.
  canAfford(save, id) {
    const s = normalizeSave(save);
    const up = findUpgrade(id);
    if (!up) return false;
    if (s.owned.includes(id)) return false;
    return s.cash >= up.cost;
  },

  // Returns a NEW save with the cost deducted and the id added to `owned`.
  // Returns an equivalent normalized save unchanged when the buy is not
  // allowed, so cash can never go negative and nothing is ever double-owned.
  buy(save, id) {
    const s = normalizeSave(save);
    const up = findUpgrade(id);
    if (!up || s.owned.includes(id) || s.cash < up.cost) return s;
    return { cash: s.cash - up.cost, owned: [...s.owned, id] };
  },

  // Fold every owned upgrade into one flat object of multipliers/adds the run
  // applies. Starts from identity so an empty save changes nothing, and
  // composes (multiplies / sums) when several upgrades touch the same stat.
  ownedEffects(save) {
    const s = normalizeSave(save);
    const out = {
      magazineMult: 1,
      fireRateMult: 1,
      damageMult: 1,
      reloadMult: 1,
      healPerKill: 0,
      cashMult: 1,
      damageTakenMult: 1,
      moveSpeedMult: 1,
    };
    for (const id of s.owned) {
      const up = findUpgrade(id);
      if (!up) continue;
      const e = up.effect;
      switch (e.kind) {
        case "magazine":
          out.magazineMult *= e.mult;
          break;
        case "fireRate":
          out.fireRateMult *= e.mult;
          break;
        case "damage":
          out.damageMult *= e.mult;
          break;
        case "reload":
          out.reloadMult *= e.mult;
          break;
        case "healPerKill":
          out.healPerKill += e.add;
          break;
        case "cashMult":
          out.cashMult *= e.mult;
          break;
        case "damageTaken":
          out.damageTakenMult *= e.mult;
          break;
        case "moveSpeed":
          out.moveSpeedMult *= e.mult;
          break;
      }
    }
    return out;
  },
};

// JSON for localStorage, always normalized so a corrupt write is impossible.
export function serializeSave(save) {
  return JSON.stringify(normalizeSave(save));
}

// Parse a stored save. On malformed JSON, or when an old build only left the
// legacy `warzone-cash` number, fall back to / migrate into the new shape. Pass
// the legacy cash in so the storage read stays in main.js (this module is pure).
export function deserializeSave(str, legacyCash) {
  let parsed = null;
  try {
    parsed = str ? JSON.parse(str) : null;
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === "object") return normalizeSave(parsed);
  // No usable save: migrate the old standalone cash number if one was passed.
  const migrated = Math.floor(Number(legacyCash));
  if (Number.isFinite(migrated) && migrated > 0) {
    return { cash: migrated, owned: [] };
  }
  return emptySave();
}

// The localStorage keys, exported so the UI/game reference one constant.
export const SAVE_STORAGE_KEY = SAVE_KEY;
export const LEGACY_CASH_STORAGE_KEY = LEGACY_CASH_KEY;

/* ======= SETTINGS ======= */
// Bounds for the player-facing sliders, kept here so the UI, the clamp and the
// tests all read from one source of truth.
export const SETTINGS_BOUNDS = {
  sensitivity: { min: 0.001, max: 0.005 },
  volume: { min: 0, max: 1 },
};
export const QUALITY_LEVELS = ["low", "medium", "high"];

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

// Sanitise a settings object read from localStorage (or anywhere untrusted)
// into safe, in-range values the game can apply directly.
export function clampSettings(s) {
  const src = s && typeof s === "object" ? s : {};
  const sens = Number(src.sensitivity);
  const vol = Number(src.volume);
  const quality = QUALITY_LEVELS.includes(src.quality) ? src.quality : "medium";
  return {
    sensitivity: clamp(
      isFinite(sens) ? sens : 0.002,
      SETTINGS_BOUNDS.sensitivity.min,
      SETTINGS_BOUNDS.sensitivity.max,
    ),
    volume: clamp(
      isFinite(vol) ? vol : 0.5,
      SETTINGS_BOUNDS.volume.min,
      SETTINGS_BOUNDS.volume.max,
    ),
    quality,
  };
}

// Map a graphics-quality level to the concrete render knobs main.js applies:
// device pixel ratio cap, shadow-map resolution, whether shadows render at all,
// and the bloom strength. Unknown levels fall back to "medium". The pixel ratio
// is capped against the device so a Retina screen never pays for more than the
// preset allows.
export function graphicsPreset(quality, devicePixelRatio = 1) {
  const presets = {
    low: { pixelRatio: 1.0, shadowMapSize: 1024, shadows: false, bloom: 0.3 },
    medium: {
      pixelRatio: 1.25,
      shadowMapSize: 2048,
      shadows: true,
      bloom: 0.45,
    },
    high: { pixelRatio: 1.5, shadowMapSize: 2048, shadows: true, bloom: 0.6 },
  };
  const p = presets[quality] || presets.medium;
  return {
    pixelRatio: Math.min(p.pixelRatio, devicePixelRatio),
    shadowMapSize: p.shadowMapSize,
    shadows: p.shadows,
    bloom: p.bloom,
  };
}

// Deterministic placement of decoration along the road grid (street lights,
// parked cars). For each road line at coordinate `r` on each axis, walk from
// -half to +half in `spacing` steps and drop a point offset `offset` to the
// side of the road. Points within `skipRadius` of the origin (the spawn plaza)
// are dropped so nothing clutters the player's start. Pure + deterministic so
// it can be unit-tested; main.js turns the points into InstancedMeshes.
export function placeAlongRoads({
  roads,
  half,
  spacing,
  offset = 0,
  skipRadius = 0,
  startPad = 0,
}) {
  const pts = [];
  for (const r of roads) {
    for (const axis of ["x", "z"]) {
      for (let d = -half + startPad; d <= half; d += spacing) {
        // side roads get the offset; place on both kerbs by sign of r side.
        const sign = r >= 0 ? 1 : -1;
        const x = axis === "x" ? r + offset * sign : d;
        const z = axis === "x" ? d : r + offset * sign;
        if (skipRadius > 0 && x * x + z * z < skipRadius * skipRadius) continue;
        pts.push({ x, z, axis });
      }
    }
  }
  return pts;
}

// Round-trippable JSON for the settings, always normalised on the way out.
export function serializeSettings(s) {
  return JSON.stringify(clampSettings(s));
}
export function deserializeSettings(json) {
  try {
    return clampSettings(JSON.parse(json));
  } catch {
    return clampSettings(null);
  }
}

/* ======= DAY/NIGHT CYCLE ======= */
export function isNight(tod) {
  return tod >= 19 || tod < 5;
}
export function getDarkness(tod) {
  if (tod >= 7 && tod <= 17) return 0;
  if (tod >= 20 || tod <= 4) return 1;
  if (tod > 17 && tod < 20) return (tod - 17) / 3;
  if (tod > 4 && tod < 7) return 1 - (tod - 4) / 3;
  return 0;
}

/* ======= PROCEDURAL NOISE ======= */
// Simplex-like noise via layered sine. Deterministic, range 0..1.
export function pnoise(x, y) {
  return (
    (Math.sin(x * 1.2 + y * 0.8) * 0.3 +
      Math.sin(x * 3.7 - y * 2.1) * 0.15 +
      Math.sin(x * 7.3 + y * 5.9) * 0.08 +
      Math.sin(x * 13.1 - y * 11.3) * 0.04 +
      Math.sin(x * 0.3 + y * 0.2) * 0.5) *
      0.5 +
    0.5
  );
}
