import { describe, it, expect } from "vitest";
import {
  WEAPONS,
  CHARACTERS,
  applyCharacter,
  calcDamageFalloff,
  HEADSHOT_MULT,
  RAPID_FIRE_MULT,
  enemiesPerWave,
  waveSpeedMult,
  waveAccuracyMult,
  POWERUP_COSTS,
  isNight,
  getDarkness,
  pnoise,
  DIFFICULTIES,
  difficultyMult,
  MODES,
  DEFAULT_LOADOUT,
  isValidLoadout,
  normalizeLoadout,
  cashFromScore,
  SETTINGS_BOUNDS,
  QUALITY_LEVELS,
  clampSettings,
  serializeSettings,
  deserializeSettings,
  graphicsPreset,
  placeAlongRoads,
  isBossWave,
  bossHealth,
  BOSS_SPECIAL,
  ENEMY_UNLOCK_WAVE,
  isEnemyUnlocked,
  unlockedEnemyTypes,
  ENEMY_PAYOUT,
  enemyPayout,
  EXPLODER,
  radialDamage,
  streakTier,
  streakTone,
} from "../src/game-logic.js";

describe("WEAPONS table", () => {
  it("has the full arsenal in order", () => {
    expect(WEAPONS).toHaveLength(7);
    expect(WEAPONS.map((w) => w.name)).toEqual([
      "Assault Rifle",
      "Shotgun",
      "Sniper Rifle",
      "SMG",
      "Pistol",
      "Marksman DMR",
      "Minigun",
    ]);
  });

  it("every weapon has the required numeric stats and a recoil pattern", () => {
    for (const w of WEAPONS) {
      expect(typeof w.name).toBe("string");
      expect(w.maxAmmo).toBeGreaterThan(0);
      expect(w.fireRate).toBeGreaterThan(0);
      expect(w.damage).toBeGreaterThan(0);
      expect(w.optimalRange).toBeGreaterThan(0);
      expect(w.maxRange).toBeGreaterThan(w.optimalRange);
      expect(typeof w.auto).toBe("boolean");
      expect(Array.isArray(w.recoilPattern)).toBe(true);
      expect(w.recoilPattern.length).toBeGreaterThan(0);
      for (const r of w.recoilPattern) {
        expect(typeof r.x).toBe("number");
        expect(typeof r.y).toBe("number");
      }
    }
  });

  it("pins the exact balance values that drive gameplay", () => {
    expect(WEAPONS[0].damage).toBe(28);
    expect(WEAPONS[0].maxAmmo).toBe(60);
    expect(WEAPONS[1].pellets).toBe(10);
    expect(WEAPONS[2].damage).toBe(180);
    expect(WEAPONS[2].zoom).toBe(4);
    expect(WEAPONS[3].fireRate).toBe(35);
  });

  it("only the shotgun carries pellets", () => {
    expect(WEAPONS[1].pellets).toBeDefined();
    expect(WEAPONS[0].pellets).toBeUndefined();
    expect(WEAPONS[2].pellets).toBeUndefined();
    expect(WEAPONS[3].pellets).toBeUndefined();
  });
});

describe("CHARACTERS roster", () => {
  const STAT_KEYS = ["healthMult", "speedMult", "damageMult", "reloadMult"];

  it("has between four and six selectable characters", () => {
    expect(CHARACTERS.length).toBeGreaterThanOrEqual(4);
    expect(CHARACTERS.length).toBeLessThanOrEqual(6);
  });

  it("every entry has the required shape", () => {
    for (const c of CHARACTERS) {
      expect(typeof c.id).toBe("string");
      expect(c.id.length).toBeGreaterThan(0);
      expect(typeof c.name).toBe("string");
      expect(c.name.length).toBeGreaterThan(0);
      expect(typeof c.tagline).toBe("string");
      expect(c.tagline.length).toBeGreaterThan(0);
      expect(typeof c.tint).toBe("number");
      expect(c.tint).toBeGreaterThanOrEqual(0);
      expect(c.tint).toBeLessThanOrEqual(0xffffff);
      for (const k of STAT_KEYS) {
        expect(typeof c[k]).toBe("number");
      }
    }
  });

  it("keeps every stat multiplier within a sane 0.5..2 range", () => {
    for (const c of CHARACTERS) {
      for (const k of STAT_KEYS) {
        expect(c[k]).toBeGreaterThanOrEqual(0.5);
        expect(c[k]).toBeLessThanOrEqual(2);
      }
    }
  });

  it("has unique ids", () => {
    const ids = CHARACTERS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every character is a real tradeoff, not all 1.0", () => {
    const baselines = CHARACTERS.filter((c) =>
      STAT_KEYS.every((k) => c[k] === 1),
    );
    // At most one pure all-rounder; the rest must move at least one stat.
    expect(baselines.length).toBeLessThanOrEqual(1);
  });
});

describe("applyCharacter", () => {
  const base = { maxHealth: 100, health: 100, score: 7 };

  it("scales maxHealth and refills health to the new max", () => {
    const tanky = CHARACTERS.find((c) => c.healthMult > 1);
    const out = applyCharacter(base, tanky);
    expect(out.maxHealth).toBe(Math.round(100 * tanky.healthMult));
    expect(out.health).toBe(out.maxHealth);
  });

  it("copies the speed, damage and reload multipliers onto the state", () => {
    const c = CHARACTERS[1];
    const out = applyCharacter(base, c);
    expect(out.speedMult).toBe(c.speedMult);
    expect(out.damageMult).toBe(c.damageMult);
    expect(out.reloadMult).toBe(c.reloadMult);
    expect(out.characterId).toBe(c.id);
  });

  it("is pure: does not mutate the input state", () => {
    const snapshot = { ...base };
    applyCharacter(base, CHARACTERS[2]);
    expect(base).toEqual(snapshot);
  });

  it("preserves unrelated state fields", () => {
    const out = applyCharacter(base, CHARACTERS[0]);
    expect(out.score).toBe(7);
  });
});

describe("calcDamageFalloff", () => {
  const ar = WEAPONS[0]; // optimal 25, max 60

  it("does full damage at or inside the optimal range", () => {
    expect(calcDamageFalloff(28, 0, ar)).toBe(28);
    expect(calcDamageFalloff(28, 25, ar)).toBe(28);
  });

  it("clamps to 30% at or beyond max range", () => {
    expect(calcDamageFalloff(28, 60, ar)).toBeCloseTo(28 * 0.3);
    expect(calcDamageFalloff(28, 200, ar)).toBeCloseTo(28 * 0.3);
  });

  it("interpolates linearly between optimal and max", () => {
    // halfway between 25 and 60 -> t = 0.5 -> factor 1 - 0.35 = 0.65
    expect(calcDamageFalloff(100, 42.5, ar)).toBeCloseTo(65);
  });

  it("never increases damage and is monotonically non-increasing with distance", () => {
    let prev = Infinity;
    for (let d = 0; d <= 80; d += 5) {
      const v = calcDamageFalloff(100, d, ar);
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });

  it("falls back to default ranges when the weapon omits them", () => {
    expect(calcDamageFalloff(50, 10, {})).toBe(50); // default opt 25
    expect(calcDamageFalloff(50, 100, {})).toBeCloseTo(15); // default max 60 -> 30%
  });
});

describe("damage multipliers", () => {
  it("exposes the headshot and rapid-fire multipliers", () => {
    expect(HEADSHOT_MULT).toBe(2.5);
    expect(RAPID_FIRE_MULT).toBe(1.3);
  });

  it("a rapid-fire headshot stacks both multipliers", () => {
    const base = WEAPONS[0].damage; // 28
    expect(base * RAPID_FIRE_MULT * HEADSHOT_MULT).toBeCloseTo(91);
  });
});

describe("wave scaling", () => {
  it("enemiesPerWave matches the original floor(4 + wave*2) formula", () => {
    expect(enemiesPerWave(1)).toBe(6);
    expect(enemiesPerWave(2)).toBe(8);
    expect(enemiesPerWave(5)).toBe(14);
  });

  it("enemiesPerWave is strictly increasing", () => {
    for (let w = 1; w < 50; w++) {
      expect(enemiesPerWave(w + 1)).toBeGreaterThan(enemiesPerWave(w));
    }
  });

  it("waveSpeedMult grows 5% per wave and is monotonic", () => {
    expect(waveSpeedMult(0)).toBe(1);
    expect(waveSpeedMult(10)).toBeCloseTo(1.5);
    for (let w = 0; w < 50; w++) {
      expect(waveSpeedMult(w + 1)).toBeGreaterThan(waveSpeedMult(w));
    }
  });

  it("waveAccuracyMult grows 3% per wave but caps at 2x", () => {
    expect(waveAccuracyMult(0)).toBe(1);
    expect(waveAccuracyMult(10)).toBeCloseTo(1.3);
    expect(waveAccuracyMult(100)).toBe(2.0);
    for (let w = 0; w < 200; w++) {
      expect(waveAccuracyMult(w)).toBeLessThanOrEqual(2.0);
    }
  });
});

describe("economy", () => {
  it("powerup unlock costs are the documented values", () => {
    expect(POWERUP_COSTS).toEqual({
      thermal: 500,
      drone: 1000,
      rapid: 750,
      shield: 1500,
    });
  });
});

describe("day/night helpers", () => {
  it("isNight is true at and after 19:00 and before 05:00", () => {
    expect(isNight(19)).toBe(true);
    expect(isNight(23)).toBe(true);
    expect(isNight(0)).toBe(true);
    expect(isNight(4.99)).toBe(true);
  });

  it("isNight is false during the day", () => {
    expect(isNight(5)).toBe(false);
    expect(isNight(12)).toBe(false);
    expect(isNight(18.99)).toBe(false);
  });

  it("getDarkness is 0 in full daylight and 1 deep at night", () => {
    expect(getDarkness(7)).toBe(0);
    expect(getDarkness(12)).toBe(0);
    expect(getDarkness(17)).toBe(0);
    expect(getDarkness(0)).toBe(1);
    expect(getDarkness(22)).toBe(1);
  });

  it("getDarkness ramps up at dusk and down at dawn", () => {
    // dusk window 17..20, halfway (18.5) -> 0.5
    expect(getDarkness(18.5)).toBeCloseTo(0.5);
    // dawn window 4..7, at 5.5 -> 1 - (1.5/3) = 0.5
    expect(getDarkness(5.5)).toBeCloseTo(0.5);
  });

  it("getDarkness always stays within 0..1", () => {
    for (let t = 0; t < 24; t += 0.25) {
      const d = getDarkness(t);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });
});

describe("difficulty", () => {
  it("exposes exactly the three presets in order with the documented mults", () => {
    expect(DIFFICULTIES.map((d) => d.id)).toEqual(["rookie", "vice", "insane"]);
    expect(DIFFICULTIES.map((d) => d.mult)).toEqual([0.8, 1.0, 1.3]);
  });

  it("difficultyMult resolves a known id to its scalar", () => {
    expect(difficultyMult("rookie")).toBe(0.8);
    expect(difficultyMult("vice")).toBe(1.0);
    expect(difficultyMult("insane")).toBe(1.3);
  });

  it("difficultyMult falls back to 1.0 for unknown or missing ids", () => {
    expect(difficultyMult("nope")).toBe(1.0);
    expect(difficultyMult(undefined)).toBe(1.0);
    expect(difficultyMult(null)).toBe(1.0);
  });

  it("every preset has a name and tag", () => {
    for (const d of DIFFICULTIES) {
      expect(typeof d.name).toBe("string");
      expect(d.name.length).toBeGreaterThan(0);
      expect(typeof d.tag).toBe("string");
      expect(d.tag.length).toBeGreaterThan(0);
    }
  });
});

describe("modes", () => {
  it("has survival, endless and a not-yet-playable objectives mode", () => {
    const byId = Object.fromEntries(MODES.map((m) => [m.id, m]));
    expect(byId.survival.playable).toBe(true);
    expect(byId.endless.playable).toBe(true);
    expect(byId.objectives.playable).toBe(false);
  });

  it("every mode has a name and tag", () => {
    for (const m of MODES) {
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.tag.length).toBeGreaterThan(0);
    }
  });
});

describe("loadout", () => {
  it("the default is two distinct valid indices", () => {
    expect(DEFAULT_LOADOUT).toEqual([0, 3]);
    expect(isValidLoadout(DEFAULT_LOADOUT)).toBe(true);
  });

  it("accepts any pair of distinct in-range integer indices", () => {
    expect(isValidLoadout([0, 1])).toBe(true);
    expect(isValidLoadout([6, 2])).toBe(true);
    expect(isValidLoadout([WEAPONS.length - 1, 0])).toBe(true);
  });

  it("rejects duplicates, wrong length, out-of-range and non-integers", () => {
    expect(isValidLoadout([2, 2])).toBe(false);
    expect(isValidLoadout([0])).toBe(false);
    expect(isValidLoadout([0, 1, 2])).toBe(false);
    expect(isValidLoadout([0, WEAPONS.length])).toBe(false);
    expect(isValidLoadout([-1, 2])).toBe(false);
    expect(isValidLoadout([0, 2.5])).toBe(false);
    expect(isValidLoadout("0,1")).toBe(false);
    expect(isValidLoadout(null)).toBe(false);
  });

  it("normalizeLoadout passes valid pairs through as a fresh array", () => {
    const src = [1, 4];
    const out = normalizeLoadout(src);
    expect(out).toEqual([1, 4]);
    expect(out).not.toBe(src);
  });

  it("normalizeLoadout repairs anything invalid to the default", () => {
    expect(normalizeLoadout([2, 2])).toEqual(DEFAULT_LOADOUT);
    expect(normalizeLoadout(undefined)).toEqual(DEFAULT_LOADOUT);
    expect(normalizeLoadout([99, -1])).toEqual(DEFAULT_LOADOUT);
  });
});

describe("cashFromScore", () => {
  it("banks 1 cash per 10 score, floored", () => {
    expect(cashFromScore(0)).toBe(0);
    expect(cashFromScore(9)).toBe(0);
    expect(cashFromScore(10)).toBe(1);
    expect(cashFromScore(1999)).toBe(199);
    expect(cashFromScore(12340)).toBe(1234);
  });

  it("never returns a negative or non-finite amount", () => {
    expect(cashFromScore(-50)).toBe(0);
    expect(cashFromScore(NaN)).toBe(0);
    expect(cashFromScore(Infinity)).toBe(0);
    expect(cashFromScore("100")).toBe(0);
  });
});

describe("settings clamp and persistence", () => {
  it("keeps in-range values untouched", () => {
    const out = clampSettings({
      sensitivity: 0.003,
      volume: 0.4,
      quality: "medium",
    });
    expect(out).toEqual({ sensitivity: 0.003, volume: 0.4, quality: "medium" });
  });

  it("clamps sensitivity and volume to their bounds", () => {
    const hi = clampSettings({ sensitivity: 99, volume: 99, quality: "high" });
    expect(hi.sensitivity).toBe(SETTINGS_BOUNDS.sensitivity.max);
    expect(hi.volume).toBe(SETTINGS_BOUNDS.volume.max);
    const lo = clampSettings({ sensitivity: -1, volume: -1, quality: "high" });
    expect(lo.sensitivity).toBe(SETTINGS_BOUNDS.sensitivity.min);
    expect(lo.volume).toBe(SETTINGS_BOUNDS.volume.min);
  });

  it("falls back to safe defaults for garbage input", () => {
    const out = clampSettings(null);
    expect(out.sensitivity).toBe(0.002);
    expect(out.volume).toBe(0.5);
    // Default graphics quality is Medium — a balanced preset for most machines.
    expect(out.quality).toBe("medium");
    expect(clampSettings({ quality: "ultra" }).quality).toBe("medium");
    expect(QUALITY_LEVELS).toContain(out.quality);
  });

  it("serialize then deserialize round-trips a clean object", () => {
    const src = { sensitivity: 0.0025, volume: 0.7, quality: "low" };
    const round = deserializeSettings(serializeSettings(src));
    expect(round).toEqual(src);
  });

  it("deserialize tolerates malformed JSON", () => {
    const out = deserializeSettings("{not json");
    expect(out).toEqual(clampSettings(null));
  });
});

describe("graphicsPreset", () => {
  it("scales pixel ratio, shadow map, shadows and bloom by level", () => {
    const low = graphicsPreset("low", 3);
    const med = graphicsPreset("medium", 3);
    const high = graphicsPreset("high", 3);
    expect(low.pixelRatio).toBe(1.0);
    expect(med.pixelRatio).toBe(1.25);
    expect(high.pixelRatio).toBe(1.5);
    expect(low.shadowMapSize).toBe(1024);
    expect(med.shadowMapSize).toBe(2048);
    expect(high.shadowMapSize).toBe(2048);
    expect(low.shadows).toBe(false);
    expect(med.shadows).toBe(true);
    expect(high.shadows).toBe(true);
    expect(low.bloom).toBeLessThan(med.bloom);
    expect(med.bloom).toBeLessThan(high.bloom);
  });

  it("never exceeds the device pixel ratio", () => {
    expect(graphicsPreset("high", 1).pixelRatio).toBe(1);
    expect(graphicsPreset("medium", 1).pixelRatio).toBe(1);
    expect(graphicsPreset("low", 0.75).pixelRatio).toBe(0.75);
  });

  it("falls back to medium for an unknown level", () => {
    expect(graphicsPreset("ultra", 3)).toEqual(graphicsPreset("medium", 3));
    expect(graphicsPreset(undefined, 3)).toEqual(graphicsPreset("medium", 3));
  });

  it("is deterministic", () => {
    expect(graphicsPreset("high", 2)).toEqual(graphicsPreset("high", 2));
  });
});

describe("placeAlongRoads", () => {
  const roads = [-60, -20, 20, 60];

  it("is deterministic for the same input", () => {
    const a = placeAlongRoads({ roads, half: 100, spacing: 20 });
    const b = placeAlongRoads({ roads, half: 100, spacing: 20 });
    expect(a).toEqual(b);
  });

  it("places points on both axes for every road line", () => {
    const pts = placeAlongRoads({ roads, half: 40, spacing: 40 });
    expect(pts.some((p) => p.axis === "x")).toBe(true);
    expect(pts.some((p) => p.axis === "z")).toBe(true);
    // 4 roads x 2 axes x (steps from -40..40 by 40 = 3) = 24 points
    expect(pts).toHaveLength(24);
  });

  it("offsets points to the kerb side of the road", () => {
    const pts = placeAlongRoads({
      roads: [20],
      half: 0,
      spacing: 1,
      offset: 2,
    });
    // axis x at r=20 -> x = 20 + 2*sign(+) = 22; axis z -> z offset
    const xrow = pts.find((p) => p.axis === "x");
    expect(xrow.x).toBe(22);
    const neg = placeAlongRoads({
      roads: [-20],
      half: 0,
      spacing: 1,
      offset: 2,
    }).find((p) => p.axis === "x");
    expect(neg.x).toBe(-22);
  });

  it("skips points inside the spawn-plaza radius", () => {
    const pts = placeAlongRoads({
      roads: [0],
      half: 30,
      spacing: 5,
      skipRadius: 12,
    });
    for (const p of pts) {
      expect(p.x * p.x + p.z * p.z).toBeGreaterThanOrEqual(12 * 12);
    }
  });

  it("respects startPad as the first step offset", () => {
    const pts = placeAlongRoads({
      roads: [50],
      half: 50,
      spacing: 100,
      startPad: 10,
    });
    // first step at d = -50 + 10 = -40
    const first = pts.find((p) => p.axis === "x");
    expect(first.z).toBe(-40);
  });
});

describe("boss waves", () => {
  it("flags every 5th wave as a boss wave", () => {
    expect(isBossWave(5)).toBe(true);
    expect(isBossWave(10)).toBe(true);
    expect(isBossWave(25)).toBe(true);
  });

  it("never flags wave 0 or non-multiples of 5", () => {
    expect(isBossWave(0)).toBe(false);
    expect(isBossWave(1)).toBe(false);
    expect(isBossWave(4)).toBe(false);
    expect(isBossWave(6)).toBe(false);
    expect(isBossWave(9)).toBe(false);
  });

  it("rejects non-integer / garbage waves", () => {
    expect(isBossWave(2.5)).toBe(false);
    expect(isBossWave(NaN)).toBe(false);
    expect(isBossWave(undefined)).toBe(false);
    expect(isBossWave("5")).toBe(false);
  });

  it("every boss wave from 5..200 lands on a multiple of 5", () => {
    for (let w = 1; w <= 200; w++) {
      expect(isBossWave(w)).toBe(w % 5 === 0);
    }
  });
});

describe("bossHealth", () => {
  it("scales up with each boss tier", () => {
    expect(bossHealth(5)).toBe(860); // boss 1: 600 + 1*260
    expect(bossHealth(10)).toBe(1120); // boss 2: 600 + 2*260
    expect(bossHealth(15)).toBe(1380);
  });

  it("is strictly increasing across boss tiers", () => {
    let prev = 0;
    for (let w = 5; w <= 100; w += 5) {
      const hp = bossHealth(w);
      expect(hp).toBeGreaterThan(prev);
      prev = hp;
    }
  });

  it("folds in the difficulty scalar", () => {
    expect(bossHealth(5, 1.3)).toBe(Math.round(860 * 1.3));
    expect(bossHealth(5, 0.8)).toBe(Math.round(860 * 0.8));
  });

  it("is always a positive integer, even on garbage difficulty", () => {
    expect(bossHealth(5, 0)).toBeGreaterThan(0);
    expect(bossHealth(5, -1)).toBeGreaterThan(0);
    expect(Number.isInteger(bossHealth(5))).toBe(true);
    expect(Number.isInteger(bossHealth(5, 1.3))).toBe(true);
  });

  it("never returns far more HP than the curve at extreme waves (bounded, linear)", () => {
    // Linear, not exponential: boss 40 (wave 200) stays in a sane range.
    expect(bossHealth(200)).toBe(600 + 40 * 260);
  });
});

describe("BOSS_SPECIAL telegraph constants", () => {
  it("has a readable windup shorter than its cooldown", () => {
    expect(BOSS_SPECIAL.windup).toBeGreaterThan(0);
    expect(BOSS_SPECIAL.windup).toBeLessThan(BOSS_SPECIAL.cooldown);
    expect(BOSS_SPECIAL.slamRadius).toBeGreaterThan(0);
    expect(BOSS_SPECIAL.slamDamage).toBeGreaterThan(0);
  });
});

describe("enemy unlock gating", () => {
  it("keeps the original fast(>=2)/heavy(>=3) schedule", () => {
    expect(ENEMY_UNLOCK_WAVE.fast).toBe(2);
    expect(ENEMY_UNLOCK_WAVE.heavy).toBe(3);
    expect(ENEMY_UNLOCK_WAVE.normal).toBe(1);
  });

  it("gates the new roster behind progressively later waves", () => {
    expect(isEnemyUnlocked("ranged", 2)).toBe(false);
    expect(isEnemyUnlocked("ranged", 3)).toBe(true);
    expect(isEnemyUnlocked("swarm", 3)).toBe(false);
    expect(isEnemyUnlocked("swarm", 4)).toBe(true);
    expect(isEnemyUnlocked("shielded", 5)).toBe(false);
    expect(isEnemyUnlocked("shielded", 6)).toBe(true);
    expect(isEnemyUnlocked("exploder", 6)).toBe(false);
    expect(isEnemyUnlocked("exploder", 7)).toBe(true);
  });

  it("an unknown type is never unlocked", () => {
    expect(isEnemyUnlocked("dragon", 99)).toBe(false);
  });

  it("unlockedEnemyTypes grows as the run deepens and never lists the boss", () => {
    expect(unlockedEnemyTypes(1)).toEqual(["normal"]);
    expect(unlockedEnemyTypes(3).sort()).toEqual(
      ["fast", "heavy", "normal", "ranged"].sort(),
    );
    const late = unlockedEnemyTypes(10);
    expect(late).toContain("exploder");
    expect(late).toContain("shielded");
    expect(late).not.toContain("boss");
  });
});

describe("enemy payouts", () => {
  it("bosses pay the most score and cash", () => {
    const boss = enemyPayout("boss");
    for (const t of Object.keys(ENEMY_PAYOUT)) {
      if (t === "boss") continue;
      expect(boss.score).toBeGreaterThan(ENEMY_PAYOUT[t].score);
      expect(boss.cash).toBeGreaterThan(ENEMY_PAYOUT[t].cash);
    }
  });

  it("every payout is a positive score and cash pair", () => {
    for (const t of Object.keys(ENEMY_PAYOUT)) {
      expect(ENEMY_PAYOUT[t].score).toBeGreaterThan(0);
      expect(ENEMY_PAYOUT[t].cash).toBeGreaterThan(0);
    }
  });

  it("falls back to the grunt payout for an unknown type", () => {
    expect(enemyPayout("dragon")).toEqual(ENEMY_PAYOUT.normal);
  });
});

describe("radialDamage", () => {
  it("does full damage at the centre", () => {
    expect(radialDamage(40, 0, 6)).toBe(40);
  });

  it("falls off linearly to zero at the edge", () => {
    expect(radialDamage(40, 3, 6)).toBeCloseTo(20);
    expect(radialDamage(40, 6, 6)).toBe(0);
  });

  it("is zero beyond the radius and never negative", () => {
    expect(radialDamage(40, 10, 6)).toBe(0);
    for (let d = 0; d <= 12; d += 0.5) {
      expect(radialDamage(40, d, 6)).toBeGreaterThanOrEqual(0);
    }
  });

  it("returns zero for a non-positive radius", () => {
    expect(radialDamage(40, 0, 0)).toBe(0);
    expect(radialDamage(40, 1, -2)).toBe(0);
  });

  it("exploder tuning is sane (radius/damage/fuse positive, trigger inside radius)", () => {
    expect(EXPLODER.radius).toBeGreaterThan(0);
    expect(EXPLODER.damage).toBeGreaterThan(0);
    expect(EXPLODER.fuse).toBeGreaterThan(0);
    expect(EXPLODER.triggerDist).toBeLessThan(EXPLODER.radius);
  });
});

describe("streak tiers and tone", () => {
  it("names the escalation ladder at each threshold", () => {
    expect(streakTier(2)).toBe("DOUBLE KILL");
    expect(streakTier(3)).toBe("TRIPLE KILL");
    expect(streakTier(5)).toBe("RAMPAGE");
    expect(streakTier(7)).toBe("DOMINATING");
    expect(streakTier(10)).toBe("UNSTOPPABLE");
    expect(streakTier(15)).toBe("GODLIKE");
  });

  it("returns null between tiers so the announcer only fires on a crossing", () => {
    expect(streakTier(1)).toBe(null);
    expect(streakTier(4)).toBe(null);
    expect(streakTier(6)).toBe(null);
    expect(streakTier(99)).toBe(null);
  });

  it("the announcer tone rises with each tier and is bounded", () => {
    const f2 = streakTone(2);
    const f5 = streakTone(5);
    const f15 = streakTone(15);
    expect(f5).toBeGreaterThan(f2);
    expect(f15).toBeGreaterThan(f5);
    expect(f15).toBeLessThanOrEqual(1200);
  });

  it("returns no tone for a non-tier count", () => {
    expect(streakTone(1)).toBe(null);
    expect(streakTone(4)).toBe(null);
  });
});

describe("pnoise", () => {
  it("is deterministic for the same inputs", () => {
    expect(pnoise(1.5, 2.5)).toBe(pnoise(1.5, 2.5));
    expect(pnoise(0, 0)).toBe(pnoise(0, 0));
  });

  it("stays within the 0..1 range across a grid", () => {
    for (let x = 0; x < 12; x += 0.37) {
      for (let y = 0; y < 12; y += 0.53) {
        const n = pnoise(x, y);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(1);
      }
    }
  });

  it("varies across the field (not a constant)", () => {
    const a = pnoise(0, 0);
    const b = pnoise(3.3, 7.1);
    expect(a).not.toBeCloseTo(b);
  });
});
