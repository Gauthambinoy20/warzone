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
];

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

/* ======= ECONOMY ======= */
// Score cost to unlock each powerup slot (keys 1-4).
export const POWERUP_COSTS = {
  thermal: 500,
  drone: 1000,
  rapid: 750,
  shield: 1500,
};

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
