// Menu / screen architecture for WARZONE (Phase A).
//
// One small router shows exactly one screen overlay at a time and remembers a
// back-stack so ESC/Back walks up the flow. The game itself lives in main.js;
// this module never touches the render loop or combat. main.js hands us a set
// of callbacks (hooks) so we can apply settings, set the loadout and launch a
// run without reaching into its internals.

import {
  WEAPONS,
  MODES,
  DIFFICULTIES,
  DEFAULT_LOADOUT,
  isValidLoadout,
  cashFromScore,
  clampSettings,
  SETTINGS_BOUNDS,
  UPGRADES,
  Economy,
  serializeSave,
  deserializeSave,
  SAVE_STORAGE_KEY,
  LEGACY_CASH_STORAGE_KEY,
} from "./game-logic.js";

const SETTINGS_KEY = "warzone-settings";
const HISCORE_KEY = "warzone-highscores";

// Which UPGRADE ids show under each shop heading, in display order. The cards
// already exist in index.html; we render into #shop-weapons / #shop-perks.
const SHOP_WEAPON_IDS = [
  "extended_mag",
  "match_trigger",
  "hollow_points",
  "quick_hands",
];
const SHOP_PERK_IDS = ["adrenaline", "scavenger", "iron_skin", "fast_boots"];

// Every routable screen maps to its overlay element id. Character select keeps
// its legacy id and its own .visible class; the rest use .wz-active.
const SCREENS = {
  boot: "screen-boot",
  mainmenu: "screen-mainmenu",
  mode: "screen-mode",
  character: "character-select",
  loadout: "screen-loadout",
  shop: "screen-shop",
  settings: "screen-settings",
  leaderboard: "screen-leaderboard",
  howto: "screen-howto",
  achievements: "screen-achievements",
};

// Stat readouts for the loadout cards: role keeps the table honest about what
// each gun is for without re-deriving it from raw numbers every render.
const WEAPON_ROLES = [
  "Workhorse rifle",
  "Close-range bruiser",
  "One-shot specialist",
  "Run-and-gun spray",
  "Reliable sidearm",
  "Precision DMR",
  "Suppression beast",
];

// The achievement targets shown on the grid. These are honest "coming soon"
// goals — no fake unlock state. Real tracking is Phase D.
const ACHIEVEMENTS = [
  { icon: "🎯", name: "Dead Eye", goal: "Land 100 headshots" },
  { icon: "🔥", name: "Killstreak", goal: "Chain a 20-kill streak" },
  { icon: "🌊", name: "Survivor", goal: "Reach wave 10" },
  { icon: "💀", name: "Boss Hunter", goal: "Down your first boss" },
  { icon: "💰", name: "High Roller", goal: "Bank 5,000 cash" },
  { icon: "🏆", name: "Legend", goal: "Score 50,000 in one run" },
];

export function createRouter(hooks) {
  // Live menu-side state. main.js owns S; we mirror the menu choices here and
  // push them onto S only when a run actually starts.
  const state = {
    mode: "survival",
    difficulty: "vice",
    loadout: [...DEFAULT_LOADOUT],
    fromMenuGarage: false, // true when garage was opened standalone (no run flow)
  };

  const stack = [];
  let current = null;

  const el = (id) => document.getElementById(id);
  const screenEl = (name) => el(SCREENS[name]);

  function setVisible(name, on) {
    const node = screenEl(name);
    if (!node) return;
    if (name === "character") {
      node.classList.toggle("visible", on);
    } else {
      node.classList.toggle("wz-active", on);
    }
    node.setAttribute("aria-hidden", on ? "false" : "true");
  }

  // Show one screen, hiding the rest. `push` records the previous screen so
  // Back can return to it. Entering "game" is handled separately by startRun.
  function go(name, { push = true } = {}) {
    if (current && push) stack.push(current);
    for (const key of Object.keys(SCREENS)) setVisible(key, key === name);
    current = name;
    el("blocker").style.display = "flex";
    onEnter(name);
    return name;
  }

  function back() {
    const prev = stack.pop();
    if (prev) {
      go(prev, { push: false });
    } else {
      go("mainmenu", { push: false });
    }
  }

  // ---- per-screen entry side effects (focus, fresh data) ----
  function onEnter(name) {
    const node = screenEl(name);
    if (name === "mode") buildMode();
    if (name === "loadout") buildLoadout();
    if (name === "shop") buildShop();
    if (name === "settings") syncSettingsForm();
    if (name === "leaderboard") buildLeaderboard();
    if (name === "achievements") buildAchievements();
    // Move focus to the first interactive element for keyboard users.
    if (node) {
      const focusable = node.querySelector(
        "button:not([disabled]), [tabindex='0'], select, input",
      );
      if (focusable) focusable.focus();
    }
  }

  /* ============================ BOOT ============================ */
  function runBoot() {
    go("boot", { push: false });
    const fill = el("boot-bar-fill");
    const status = el("boot-status");
    const steps = [
      [18, "LOADING ARSENAL"],
      [44, "WAKING THE CITY"],
      [70, "ARMING OPERATIVES"],
      [100, "READY"],
    ];
    let i = 0;
    const tick = () => {
      if (i >= steps.length) {
        setTimeout(() => go("mainmenu", { push: false }), 350);
        return;
      }
      const [pct, label] = steps[i++];
      if (fill) fill.style.width = pct + "%";
      if (status) status.textContent = label;
      setTimeout(tick, 280);
    };
    tick();
  }

  /* ========================== MODE SELECT ====================== */
  function buildMode() {
    const grid = el("mode-grid");
    grid.innerHTML = "";
    MODES.forEach((m) => {
      const card = document.createElement("button");
      card.className = "mode-card";
      card.dataset.mode = m.id;
      if (!m.playable) card.classList.add("locked");
      if (m.id === state.mode && m.playable) card.classList.add("selected");
      card.disabled = !m.playable;
      card.innerHTML =
        `<div class="mode-name">${m.name}</div>` +
        `<div class="mode-tag">${m.tag}</div>` +
        (m.playable ? "" : `<div class="mode-soon">COMING SOON</div>`);
      card.addEventListener("click", () => {
        if (!m.playable) return;
        state.mode = m.id;
        grid
          .querySelectorAll(".mode-card")
          .forEach((c) => c.classList.toggle("selected", c === card));
      });
      grid.appendChild(card);
    });

    const toggle = el("diff-toggle");
    toggle.innerHTML = "";
    DIFFICULTIES.forEach((d) => {
      const b = document.createElement("button");
      b.className = "diff-opt";
      b.dataset.diff = d.id;
      b.setAttribute("role", "radio");
      const on = d.id === state.difficulty;
      b.setAttribute("aria-checked", on ? "true" : "false");
      if (on) b.classList.add("selected");
      b.innerHTML = `<span class="diff-name">${d.name}</span><span class="diff-tag">${d.tag}</span>`;
      b.addEventListener("click", () => {
        state.difficulty = d.id;
        toggle.querySelectorAll(".diff-opt").forEach((x) => {
          const sel = x === b;
          x.classList.toggle("selected", sel);
          x.setAttribute("aria-checked", sel ? "true" : "false");
        });
      });
      toggle.appendChild(b);
    });
  }

  /* ============================ GARAGE ========================= */
  function buildLoadout() {
    const grid = el("weapon-grid");
    grid.innerHTML = "";
    if (!isValidLoadout(state.loadout)) state.loadout = [...DEFAULT_LOADOUT];

    const renderSlots = () => {
      el("slot-primary-name").textContent = WEAPONS[state.loadout[0]].name;
      el("slot-secondary-name").textContent = WEAPONS[state.loadout[1]].name;
      grid.querySelectorAll(".weapon-card").forEach((c) => {
        const idx = Number(c.dataset.idx);
        c.classList.toggle("is-primary", idx === state.loadout[0]);
        c.classList.toggle("is-secondary", idx === state.loadout[1]);
      });
    };

    WEAPONS.forEach((w, idx) => {
      const card = document.createElement("div");
      card.className = "weapon-card";
      card.dataset.idx = String(idx);
      card.setAttribute("role", "option");
      card.tabIndex = 0;
      card.innerHTML =
        `<div class="wc-head"><span class="wc-name">${w.name}</span>` +
        `<span class="wc-role">${WEAPON_ROLES[idx] || ""}</span></div>` +
        `<div class="wc-stats">` +
        statBar("DMG", w.damage, 180) +
        statBar("AMMO", w.maxAmmo, 200) +
        statBar("RATE", Math.round(1000 / w.fireRate), Math.round(1000 / 28)) +
        `</div>` +
        `<div class="wc-actions">` +
        `<button class="wc-pick" data-pick="primary">PRIMARY</button>` +
        `<button class="wc-pick" data-pick="secondary">SECONDARY</button>` +
        `</div>`;

      const pick = (role) => {
        const otherRole = role === "primary" ? "secondary" : "primary";
        const slot = role === "primary" ? 0 : 1;
        const other = role === "primary" ? 1 : 0;
        // If this weapon already fills the other slot, swap them so the two
        // picks always stay distinct.
        if (state.loadout[other] === idx)
          state.loadout[other] = state.loadout[slot];
        state.loadout[slot] = idx;
        renderSlots();
        void otherRole;
      };

      card
        .querySelector('[data-pick="primary"]')
        .addEventListener("click", () => pick("primary"));
      card
        .querySelector('[data-pick="secondary"]')
        .addEventListener("click", () => pick("secondary"));
      // Click body / Enter = set primary; that is the common case.
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          pick("primary");
        }
      });
      grid.appendChild(card);
    });

    renderSlots();
    // The deploy button is hidden when garage is opened standalone from the
    // menu (you are only viewing/setting, not in the start flow).
    el("loadout-deploy").style.display = state.fromMenuGarage ? "none" : "";
    el("loadout-kicker").textContent = state.fromMenuGarage
      ? "Loadout"
      : "Step 3 of 3";
  }

  function statBar(label, val, max) {
    const pct = Math.max(6, Math.min(100, Math.round((val / max) * 100)));
    return (
      `<div class="wc-stat"><span class="wc-stat-label">${label}</span>` +
      `<span class="wc-bar"><i style="width:${pct}%"></i></span>` +
      `<span class="wc-stat-num">${val}</span></div>`
    );
  }

  /* ============================= SHOP ========================== */
  // Build the Black Market from the live save: cash header, then one card per
  // upgrade with three states driven entirely by the save (no fake owned data):
  // OWNED (dimmed, checked), affordable (buyable), too expensive (disabled).
  function buildShop() {
    const save = loadSave();
    renderShopCash(save.cash);
    renderShopCards(el("shop-weapons"), SHOP_WEAPON_IDS, save);
    renderShopCards(el("shop-perks"), SHOP_PERK_IDS, save);
  }

  function renderShopCash(cash) {
    el("shop-cash").textContent = cash.toLocaleString();
  }

  function upgradeById(id) {
    return UPGRADES.find((u) => u.id === id);
  }

  function renderShopCards(container, ids, save) {
    container.innerHTML = "";
    ids.forEach((id) => {
      const up = upgradeById(id);
      if (!up) return;
      const card = document.createElement("div");
      card.dataset.upgrade = id;
      container.appendChild(card);
      paintCard(card, up, save);
    });
  }

  // Paint a single card to match the current save. Reused after a purchase so
  // states (cash header, OWNED, affordability) update live without a rebuild.
  function paintCard(card, up, save) {
    const owned = save.owned.includes(up.id);
    const affordable = Economy.canAfford(save, up.id);
    card.className =
      "shop-card" +
      (owned ? " owned" : "") +
      (!owned && !affordable ? " unaffordable" : "");
    if (owned) {
      card.innerHTML =
        `<div class="sc-name">${up.name}</div>` +
        `<div class="sc-desc">${up.desc}</div>` +
        `<div class="sc-owned">&#x2713; OWNED</div>`;
      return;
    }
    card.innerHTML =
      `<div class="sc-name">${up.name}</div>` +
      `<div class="sc-desc">${up.desc}</div>` +
      `<button class="sc-buy" ${affordable ? "" : "disabled"}>` +
      `&#x1F4B5; ${up.cost}</button>`;
    if (!affordable) return;
    card.querySelector(".sc-buy").addEventListener("click", () => {
      const before = loadSave();
      const after = Economy.buy(before, up.id);
      // Guard against a stale render: only persist a real state change.
      if (after === before || after.owned.length === before.owned.length) {
        if (after.cash === before.cash) return;
      }
      saveSave(after);
      hooks.onSaveChanged?.(after);
      // Repaint the whole shop so every card re-evaluates affordability
      // against the new, lower cash balance.
      renderShopCash(after.cash);
      document.querySelectorAll("#screen-shop [data-upgrade]").forEach((c) => {
        paintCard(c, upgradeById(c.dataset.upgrade), after);
      });
    });
  }

  /* =========================== SETTINGS ======================== */
  function syncSettingsForm() {
    const s = loadSettings();
    const sens = el("set-sens");
    const vol = el("set-vol");
    const quality = el("set-quality");
    sens.value = s.sensitivity;
    vol.value = s.volume;
    quality.value = s.quality;
    el("set-sens-val").textContent = Number(s.sensitivity).toFixed(4);
    el("set-vol-val").textContent = Math.round(s.volume * 100) + "%";
  }

  function wireSettings() {
    const sens = el("set-sens");
    const vol = el("set-vol");
    const quality = el("set-quality");
    sens.min = SETTINGS_BOUNDS.sensitivity.min;
    sens.max = SETTINGS_BOUNDS.sensitivity.max;

    const persist = () => {
      const s = clampSettings({
        sensitivity: parseFloat(sens.value),
        volume: parseFloat(vol.value),
        quality: quality.value,
      });
      saveSettings(s);
      hooks.applySettings?.(s);
    };
    sens.addEventListener("input", () => {
      el("set-sens-val").textContent = parseFloat(sens.value).toFixed(4);
      persist();
    });
    vol.addEventListener("input", () => {
      el("set-vol-val").textContent =
        Math.round(parseFloat(vol.value) * 100) + "%";
      persist();
    });
    quality.addEventListener("change", persist);
  }

  /* ========================= LEADERBOARD ======================= */
  function buildLeaderboard() {
    const body = el("lb-body");
    const scores = readHighScores();
    if (!scores.length) {
      body.innerHTML =
        `<div class="lb-empty">No runs recorded yet.<br>` +
        `<span>Survive a wave to set the first record.</span></div>`;
      return;
    }
    let html =
      `<table class="lb-table"><thead><tr>` +
      `<th>Rank</th><th>Score</th><th>Wave</th><th>Kills</th><th>Date</th>` +
      `</tr></thead><tbody>`;
    scores.forEach((s, i) => {
      html +=
        `<tr><td class="lb-rank">#${i + 1}</td>` +
        `<td class="lb-score">${(s.score || 0).toLocaleString()}</td>` +
        `<td>${s.wave ?? "-"}</td><td>${s.kills ?? "-"}</td>` +
        `<td>${s.date || "-"}</td></tr>`;
    });
    html += "</tbody></table>";
    body.innerHTML = html;
  }

  /* ======================== ACHIEVEMENTS ======================= */
  function buildAchievements() {
    const grid = el("ach-grid");
    grid.innerHTML = "";
    ACHIEVEMENTS.forEach((a) => {
      const card = document.createElement("div");
      // Honestly locked — no fake progress until Phase D wires real tracking.
      card.className = "ach-card locked";
      card.innerHTML =
        `<div class="ach-icon">${a.icon}</div>` +
        `<div class="ach-name">${a.name}</div>` +
        `<div class="ach-goal">${a.goal}</div>` +
        `<div class="ach-state">LOCKED</div>`;
      grid.appendChild(card);
    });
  }

  /* ====================== STORAGE HELPERS ====================== */
  function loadSettings() {
    try {
      return clampSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY)));
    } catch {
      return clampSettings(null);
    }
  }
  function saveSettings(s) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(clampSettings(s)));
    } catch {
      /* storage may be unavailable; settings still apply this session */
    }
  }
  function readHighScores() {
    try {
      const d = localStorage.getItem(HISCORE_KEY);
      return d ? JSON.parse(d) : [];
    } catch {
      return [];
    }
  }
  // Read the persistent save, migrating the legacy standalone cash number if a
  // pre-Phase-B build only left that behind. Always returns a clean shape.
  function loadSave() {
    let raw = null;
    let legacy = 0;
    try {
      raw = localStorage.getItem(SAVE_STORAGE_KEY);
      legacy = parseInt(localStorage.getItem(LEGACY_CASH_STORAGE_KEY), 10) || 0;
    } catch {
      /* storage unavailable; deserialize handles the empty case */
    }
    return deserializeSave(raw, legacy);
  }

  // Persist the save and clear the now-migrated legacy cash key so the two can
  // never drift. main.js reads the same key on the next run.
  function saveSave(save) {
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, serializeSave(save));
      localStorage.removeItem(LEGACY_CASH_STORAGE_KEY);
    } catch {
      /* storage may be unavailable; the buy still applies this session */
    }
  }

  /* ====================== FLOW / LAUNCH ======================== */
  // Hand the menu choices to main.js and start the run. The router hides the
  // whole menu layer; main.js requests pointer lock and runs the loop.
  function startRun() {
    if (!isValidLoadout(state.loadout)) state.loadout = [...DEFAULT_LOADOUT];
    for (const key of Object.keys(SCREENS)) setVisible(key, false);
    el("blocker").style.display = "none";
    state.fromMenuGarage = false;
    hooks.startRun?.({
      mode: state.mode,
      difficulty: state.difficulty,
      loadout: [...state.loadout],
    });
  }

  // Quit a live or finished run back to the hub. main.js stops the run; we show
  // the menu layer again with a clean stack.
  function quitToMenu() {
    hooks.stopRun?.();
    stack.length = 0;
    go("mainmenu", { push: false });
  }

  /* ========================= WIRING ============================ */
  function wireMainMenu() {
    const items = Array.from(document.querySelectorAll(".mm-item"));
    items.forEach((item, i) => {
      item.addEventListener("click", () => handleNav(item.dataset.nav));
      item.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          items[(i + 1) % items.length].focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          items[(i - 1 + items.length) % items.length].focus();
        }
      });
    });
  }

  function handleNav(nav) {
    switch (nav) {
      case "play":
        go("mode");
        break;
      case "garage":
        state.fromMenuGarage = true;
        go("loadout");
        break;
      case "shop":
        go("shop");
        break;
      case "leaderboard":
        go("leaderboard");
        break;
      case "settings":
        go("settings");
        break;
      case "howto":
        go("howto");
        break;
      case "achievements":
        go("achievements");
        break;
    }
  }

  // Generic Back/primary buttons across the simple pages.
  function wireBackButtons() {
    document.querySelectorAll("[data-act]").forEach((btn) => {
      const act = btn.dataset.act;
      if (act === "back") btn.addEventListener("click", () => back());
      if (act === "deploy") btn.addEventListener("click", () => startRun());
    });
    // Mode-select buttons.
    el("mode-next").addEventListener("click", () => go("character"));
    el("screen-mode")
      .querySelector('[data-act="back"]')
      .addEventListener("click", () => back());
  }

  function init() {
    wireMainMenu();
    wireBackButtons();
    wireSettings();
    // Apply any persisted settings on load so the game starts configured.
    hooks.applySettings?.(loadSettings());
    runBoot();
  }

  return {
    init,
    go,
    back,
    startRun,
    quitToMenu,
    state,
    // exposed for the character-select DEPLOY hook and results screen
    goLoadout: () => go("loadout"),
    showMainMenu: () => {
      stack.length = 0;
      go("mainmenu", { push: false });
    },
    current: () => current,
    cashFromScore,
  };
}
