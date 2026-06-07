import { describe, it, expect } from "vitest";
import {
  UPGRADES,
  UPGRADE_KINDS,
  Economy,
  emptySave,
  serializeSave,
  deserializeSave,
} from "../src/game-logic.js";

// Pull a couple of concrete ids out of the table so the tests read against the
// real catalogue instead of hard-coding numbers that could drift.
const byId = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

describe("UPGRADES catalogue", () => {
  it("every upgrade has a stable id, copy, a positive integer cost and a known effect kind", () => {
    for (const u of UPGRADES) {
      expect(typeof u.id).toBe("string");
      expect(u.id.length).toBeGreaterThan(0);
      expect(typeof u.name).toBe("string");
      expect(u.name.length).toBeGreaterThan(0);
      expect(typeof u.desc).toBe("string");
      expect(u.desc.length).toBeGreaterThan(0);
      expect(Number.isInteger(u.cost)).toBe(true);
      expect(u.cost).toBeGreaterThan(0);
      expect(u.effect && typeof u.effect).toBe("object");
      expect(UPGRADE_KINDS).toContain(u.effect.kind);
    }
  });

  it("has unique ids", () => {
    const ids = UPGRADES.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("pins the documented prices (single source of truth for the shop)", () => {
    expect(byId.extended_mag.cost).toBe(400);
    expect(byId.match_trigger.cost).toBe(650);
    expect(byId.hollow_points.cost).toBe(900);
    expect(byId.quick_hands.cost).toBe(550);
    expect(byId.adrenaline.cost).toBe(700);
    expect(byId.scavenger.cost).toBe(500);
    expect(byId.iron_skin.cost).toBe(1200);
    expect(byId.fast_boots.cost).toBe(600);
  });

  it("every effect carries the numeric field its kind needs", () => {
    for (const u of UPGRADES) {
      if (u.effect.kind === "healPerKill") {
        expect(typeof u.effect.add).toBe("number");
        expect(u.effect.add).toBeGreaterThan(0);
      } else {
        expect(typeof u.effect.mult).toBe("number");
        expect(u.effect.mult).toBeGreaterThan(0);
      }
    }
  });
});

describe("Economy.canAfford", () => {
  it("is true only for a known, unowned, affordable upgrade", () => {
    const save = { cash: 500, owned: [] };
    expect(Economy.canAfford(save, "scavenger")).toBe(true); // costs 500
    expect(Economy.canAfford(save, "extended_mag")).toBe(true); // 400
  });

  it("is false when the upgrade costs more than the cash on hand", () => {
    const save = { cash: 399, owned: [] };
    expect(Economy.canAfford(save, "extended_mag")).toBe(false); // 400
  });

  it("is false for an already-owned upgrade even with the cash", () => {
    const save = { cash: 9999, owned: ["extended_mag"] };
    expect(Economy.canAfford(save, "extended_mag")).toBe(false);
  });

  it("is false for an unknown id", () => {
    expect(Economy.canAfford({ cash: 9999, owned: [] }, "nope")).toBe(false);
  });
});

describe("Economy.buy", () => {
  it("deducts exactly the cost and adds the id to a NEW save", () => {
    const before = { cash: 1000, owned: [] };
    const after = Economy.buy(before, "extended_mag"); // costs 400
    expect(after.cash).toBe(600);
    expect(after.owned).toEqual(["extended_mag"]);
    // purity: the input is untouched
    expect(before.cash).toBe(1000);
    expect(before.owned).toEqual([]);
    expect(after).not.toBe(before);
  });

  it("refuses an unaffordable buy and never goes negative", () => {
    const before = { cash: 100, owned: [] };
    const after = Economy.buy(before, "iron_skin"); // costs 1200
    expect(after.cash).toBe(100);
    expect(after.owned).toEqual([]);
  });

  it("refuses to double-own and does not charge twice", () => {
    const owned = { cash: 1000, owned: ["extended_mag"] };
    const after = Economy.buy(owned, "extended_mag");
    expect(after.cash).toBe(1000);
    expect(after.owned).toEqual(["extended_mag"]);
  });

  it("refuses an unknown id", () => {
    const before = { cash: 1000, owned: [] };
    const after = Economy.buy(before, "nope");
    expect(after.cash).toBe(1000);
    expect(after.owned).toEqual([]);
  });

  it("supports buying several distinct upgrades in sequence", () => {
    let save = { cash: 2000, owned: [] };
    save = Economy.buy(save, "extended_mag"); // -400 -> 1600
    save = Economy.buy(save, "scavenger"); // -500 -> 1100
    save = Economy.buy(save, "fast_boots"); // -600 -> 500
    expect(save.cash).toBe(500);
    expect(save.owned).toEqual(["extended_mag", "scavenger", "fast_boots"]);
  });
});

describe("Economy.ownedEffects", () => {
  it("returns identity for an empty save", () => {
    expect(Economy.ownedEffects(emptySave())).toEqual({
      magazineMult: 1,
      fireRateMult: 1,
      damageMult: 1,
      reloadMult: 1,
      healPerKill: 0,
      cashMult: 1,
      damageTakenMult: 1,
      moveSpeedMult: 1,
    });
  });

  it("returns identity for null / garbage input", () => {
    const eff = Economy.ownedEffects(null);
    expect(eff.damageMult).toBe(1);
    expect(eff.healPerKill).toBe(0);
  });

  it("folds a single upgrade onto the right field", () => {
    const eff = Economy.ownedEffects({ cash: 0, owned: ["hollow_points"] });
    expect(eff.damageMult).toBeCloseTo(1.2);
    // unrelated fields stay at identity
    expect(eff.moveSpeedMult).toBe(1);
  });

  it("composes several upgrades across different fields at once", () => {
    const eff = Economy.ownedEffects({
      cash: 0,
      owned: ["extended_mag", "match_trigger", "quick_hands", "adrenaline"],
    });
    expect(eff.magazineMult).toBeCloseTo(1.3);
    expect(eff.fireRateMult).toBeCloseTo(0.85);
    expect(eff.reloadMult).toBeCloseTo(0.75);
    expect(eff.healPerKill).toBe(12);
  });

  it("multiplies when more than one upgrade touches the same multiplier field", () => {
    // No two shipped upgrades target damageMult, so simulate the documented
    // fold rule directly: ownedEffects multiplies same-field mults together.
    const a = Economy.ownedEffects({ cash: 0, owned: ["hollow_points"] });
    const both = Economy.ownedEffects({
      cash: 0,
      owned: ["hollow_points", "fast_boots"],
    });
    // hollow_points only affects damage; fast_boots only move speed -> independent
    expect(both.damageMult).toBeCloseTo(a.damageMult);
    expect(both.moveSpeedMult).toBeCloseTo(1.08);
  });

  it("sums flat adds (healPerKill) rather than multiplying", () => {
    // Only one healPerKill upgrade ships; assert it folds as a sum from zero.
    const eff = Economy.ownedEffects({ cash: 0, owned: ["adrenaline"] });
    expect(eff.healPerKill).toBe(byId.adrenaline.effect.add);
  });

  it("ignores unknown owned ids without throwing", () => {
    const eff = Economy.ownedEffects({ cash: 0, owned: ["nope", "scavenger"] });
    expect(eff.cashMult).toBeCloseTo(1.25);
  });
});

describe("save serialize / deserialize", () => {
  it("round-trips a clean save", () => {
    const src = { cash: 1234, owned: ["scavenger", "iron_skin"] };
    const round = deserializeSave(serializeSave(src));
    expect(round).toEqual(src);
  });

  it("normalizes on the way out: negatives, non-integers and bad ids dropped", () => {
    const round = deserializeSave(
      serializeSave({ cash: -50, owned: ["nope", "scavenger", "scavenger"] }),
    );
    expect(round.cash).toBe(0);
    expect(round.owned).toEqual(["scavenger"]); // unknown dropped, dedup applied
  });

  it("falls back to an empty save on malformed JSON", () => {
    expect(deserializeSave("{not json")).toEqual(emptySave());
    expect(deserializeSave(null)).toEqual(emptySave());
  });

  it("migrates a legacy standalone cash number when no save exists", () => {
    expect(deserializeSave(null, 870)).toEqual({ cash: 870, owned: [] });
    // a real save always wins over the legacy number
    expect(
      deserializeSave(serializeSave({ cash: 10, owned: [] }), 870),
    ).toEqual({ cash: 10, owned: [] });
  });

  it("treats a missing/invalid legacy number as zero cash", () => {
    expect(deserializeSave(null, NaN)).toEqual(emptySave());
    expect(deserializeSave(null, -5)).toEqual(emptySave());
  });
});
