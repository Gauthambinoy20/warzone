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
