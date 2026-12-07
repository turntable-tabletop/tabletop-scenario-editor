(function () {
  "use strict";
  const SOURCES = ["class", "background"];
  const norm = s => String(s).toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();

  const GP = 100, SP = 10;
  const WEAPON_PRICE = {
    club: 1 * SP, dagger: 2 * GP, greatclub: 2 * SP, handaxe: 5 * GP, javelin: 5 * SP, "light-hammer": 2 * GP, mace: 5 * GP,
    quarterstaff: 2 * SP, sickle: 1 * GP, spear: 1 * GP, dart: 5, "light-crossbow": 25 * GP, shortbow: 25 * GP, sling: 1 * SP,
    battleaxe: 10 * GP, flail: 10 * GP, glaive: 20 * GP, greataxe: 30 * GP, greatsword: 50 * GP, halberd: 20 * GP, lance: 10 * GP,
    longsword: 15 * GP, maul: 10 * GP, morningstar: 15 * GP, pike: 5 * GP, rapier: 25 * GP, scimitar: 25 * GP, shortsword: 10 * GP,
    trident: 5 * GP, warhammer: 15 * GP, "war-pick": 5 * GP, whip: 2 * GP, blowgun: 10 * GP, "hand-crossbow": 75 * GP,
    "heavy-crossbow": 50 * GP, longbow: 50 * GP, musket: 500 * GP, pistol: 250 * GP
  };
  const ARMOR_PRICE = {
    "padded-armor": 5 * GP, "leather-armor": 10 * GP, "studded-leather-armor": 45 * GP, "hide-armor": 10 * GP, "chain-shirt": 50 * GP,
    "scale-mail": 50 * GP, breastplate: 400 * GP, "half-plate-armor": 750 * GP, "ring-mail": 30 * GP, "chain-mail": 75 * GP,
    "splint-armor": 200 * GP, "plate-armor": 1500 * GP
  };
  const SHIELD_PRICE = 10 * GP;

  const GEAR = {
    "backpack": 5, "bedroll": 7, "bell": 0, "blanket": 3, "book": 5, "candle": 0, "crowbar": 5, "costume": 4, "fine clothes": 6,
    "travelers clothes": 4, "robe": 4, "pouch": 1, "quiver": 1, "arrow": 0.05, "bolt": 0.075, "lamp": 1, "hooded lantern": 2,
    "bullseye lantern": 2, "mirror": 0.5, "perfume": 0, "parchment": 0, "ink": 0, "ink pen": 0, "iron pot": 10, "shovel": 5,
    "tent": 20, "iron spikes": 5, "map": 0, "string": 0, "tinderbox": 1, "waterskin": 5, "rations": 2, "spellbook": 3,
    "holy symbol": 1, "arcane focus (crystal)": 1, "arcane focus (orb)": 3, "druidic focus (sprig of mistletoe)": 0,
    "musical instrument": 2, "gaming set": 0, "artisans tools or musical instrument": 5,

    "calligraphers supplies": 5, "carpenters tools": 6, "cartographers tools": 6, "cooks utensils": 8, "glassblowers tools": 5,
    "tinkers tools": 10, "weavers tools": 5, "artisans tools": 5, "disguise kit": 3, "forgery kit": 5, "herbalism kit": 3,
    "navigators tools": 2, "thieves tools": 1, "smiths tools": 8
  };

  const PACKS = {
    "burglars pack": { lb: 42, items: { "ball-bearings": 1, oil: 7, rope: 1 } },
    "dungeoneers pack": { lb: 55, items: { caltrops: 1, oil: 2, rope: 1, torch: 10 } },
    "entertainers pack": { lb: 58.5, items: { oil: 8 } },
    "explorers pack": { lb: 55, items: { oil: 2, rope: 1, torch: 10 } },
    "priests pack": { lb: 29, items: { "holy-water": 1 } },
    "scholars pack": { lb: 22, items: { oil: 10 } }
  };

  const ALIASES = {
    "druidic focus (quarterstaff)": { weapon: "quarterstaff" }, "arcane focus (quarterstaff)": { weapon: "quarterstaff" },
    "shield": { shield: true }, "oil": { item: "oil" }, "rope": { item: "rope" }, "healers kit": { item: "healers-kit" },
    "manacles": { item: "manacles" }, "torch": { item: "torch" }, "holy water": { item: "holy-water" },
    "ball bearings": { item: "ball-bearings" }, "caltrops": { item: "caltrops" }, "net": { item: "net" }
  };

  function splitQty(text) {
    let qty = 1, name = text.trim();
    const lead = name.match(/^(\d+)\s+(.*)$/);
    if (lead) { qty = Number(lead[1]); name = lead[2]; }
    const inner = name.match(/^(.*?)\s*\((\d+) (?:flasks?|sheets?)\)$/);
    if (inner) { qty = Number(inner[2]); name = inner[1]; }
    return { qty, name };
  }

  function resolve(name) {
    const full = norm(name);
    const tries = [full, full.replace(/\s*\(.*\)$/, "")];
    for (const t of [...tries]) tries.push(t.replace(/s$/, ""), t.replace(/es$/, ""));
    for (const t of tries) {
      if (ALIASES[t]) return { ...ALIASES[t] };
      const w = Arena.Equipment.weapons.find(x => norm(x.name) === t);
      if (w) return { weapon: w.id };
      const a = Arena.Equipment.armor.find(x => norm(x.name) === t);
      if (a) return { armor: a.id };
      if (PACKS[t]) return { pack: t };
      if (t in GEAR) return { gear: t };
    }
    return { gear: null };
  }

  function parse(text) {
    const out = { cp: 0, pieces: [], text };
    for (const part of String(text).split(/,\s*/)) {
      const money = part.match(/^([\d,]+)\s*(GP|SP|CP)$/i);
      if (money) { out.cp += Number(money[1].replace(/,/g, "")) * ({ gp: GP, sp: SP, cp: 1 }[money[2].toLowerCase()]); continue; }
      const { qty, name } = splitQty(part);
      out.pieces.push({ name, qty, ...resolve(name) });
    }
    return out;
  }

  function options(source, build) {
    const def = source === "class" ? Arena.Classes.get(build.classes?.[0]?.id) : Arena.BuildRules.backgrounds[build.backgroundId];
    const list = (source === "class" ? def?.startingEquipment : def?.equipment) || [];
    return list.map((text, i) => ({ key: "ABCDE"[i], ...parse(text), goldOnly: !parse(text).pieces.length }));
  }
  const chosen = (build, source) => options(source, build).find(o => o.key === build.kit?.[source]) || null;

  const weaponName = id => Arena.Equipment.weapon(id)?.name || id;
  const isPairable = id => { const w = Arena.Equipment.weapon(id); return w && w.kind === "melee" && w.props.includes("light"); };

  function apply(build, source, opt) {
    build.kit.gear = build.kit.gear || {};
    const gear = build.kit.gear[source] = [];
    const addGear = (name, qty, lb) => { const g = gear.find(x => x.name === name); if (g) g.qty += qty; else gear.push({ name, qty, lb }); };
    const addItem = (id, qty) => {
      if (!Arena.Items.byId[id]) return false;
      let inst = build.items.find(x => x.id === id && !x.variant);
      if (!inst) {
        inst = { uid: Math.random().toString(36).slice(2, 8), id, qty: 0, attuned: false, variant: null, base: null, spell: null };
        build.items.push(inst);
      }
      inst.qty = (inst.qty || 0) + qty;
      inst.kit = inst.kit || {};
      inst.kit[source] = (inst.kit[source] || 0) + qty;
      return true;
    };
    for (const p of opt.pieces) {
      if (p.armor) { build.armor = p.armor; build.armorKit = p.armor; continue; }
      if (p.shield) { build.shield = true; build.shieldKit = true; continue; }
      if (p.weapon) {
        let left = p.qty;
        const carried = build.weapons.find(w => w.id === p.weapon);
        if (carried && !carried.kit) { carried.kit = source; left -= carried.pair ? 2 : 1; }
        else if (!carried) {
          const pair = left >= 2 && isPairable(p.weapon);
          build.weapons.push({ id: p.weapon, ...(pair ? { pair: true } : {}), kit: source });
          left -= pair ? 2 : 1;
        }
        if (left > 0) addGear(`${weaponName(p.weapon)} (spare)`, left, Arena.Weights?.weapons?.[p.weapon] || 0);
        continue;
      }
      if (p.item) { if (!addItem(p.item, p.qty)) addGear(p.name, p.qty, 0); continue; }
      if (p.pack) {
        const pack = PACKS[p.pack];
        let lb = pack.lb;
        for (const [id, n] of Object.entries(pack.items)) if (addItem(id, n * p.qty)) lb -= (Arena.Weights?.items?.[id] || 0) * n;
        addGear(`${p.name} (rest of it)`, p.qty, Math.max(0, Math.round(lb * 100) / 100));
        continue;
      }
      addGear(p.name, p.qty, GEAR[p.gear] ?? 0);
    }
  }

  function strip(build, source) {
    build.weapons = (build.weapons || []).filter(w => w.kit !== source);
    for (const inst of build.items || []) {
      const n = inst.kit?.[source];
      if (!n) continue;
      inst.qty = (inst.qty || 1) - n;
      delete inst.kit[source];
    }
    build.items = (build.items || []).filter(x => !x.kit || x.qty > 0);
    for (const inst of build.items) if (inst.kit && !Object.keys(inst.kit).length) delete inst.kit;
    const other = SOURCES.find(s => s !== source);
    const otherHas = key => chosen(build, other)?.pieces.some(p => p[key]);
    if (build.armorKit && !otherHas("armor")) { if (build.armor === build.armorKit) build.armor = null; delete build.armorKit; }
    if (build.shieldKit && !otherHas("shield")) { build.shield = false; delete build.shieldKit; }
    if (build.kit?.gear) delete build.kit.gear[source];
  }

  function choose(build, source, key) {
    build.kit = build.kit || { on: true };
    strip(build, source);
    build.kit[source] = key || "";
    const opt = chosen(build, source);
    if (opt && opt.pieces.length) apply(build, source, opt);
  }

  function setOn(build, on) {
    build.kit = build.kit || {};
    if (!on) {
      for (const w of build.weapons || []) delete w.kit;
      for (const inst of build.items || []) delete inst.kit;
      delete build.armorKit; delete build.shieldKit;
      for (const s of SOURCES) build.kit[s] = "";
      build.kit.gear = {};
    }
    build.kit.on = !!on;
  }

  const HIGHER = [
    { from: 2, to: 4, base: 0, per: 0, magic: { common: 1 } },
    { from: 5, to: 10, base: 500, per: 25, magic: { common: 1, uncommon: 1 } },
    { from: 11, to: 16, base: 5000, per: 250, magic: { common: 2, uncommon: 3, rare: 1 } },
    { from: 17, to: 20, base: 20000, per: 250, magic: { common: 2, uncommon: 4, rare: 3, "very rare": 1 } }
  ];
  const higherLevel = level => HIGHER.find(r => level >= r.from && level <= r.to) || null;

  function itemPrice(def, inst) {
    if (def.id === "potions-of-healing" && (inst.variant || "healing") === "healing") return 50 * GP;
    if (def.id === "spell-scroll") {
      const lvl = Arena.Spells?.byId?.[inst.spell]?.level;
      if (lvl === 0) return 30 * GP;
      if (lvl === 1) return 50 * GP;
      return null;
    }
    const m = typeof def.price === "number" ? [0, def.price, "gp"] : String(def.price || "").match(/^([\d,]+)\s*(GP|SP|CP)$/i);
    if (m) return Number(String(m[1]).replace(/,/g, "")) * ({ gp: GP, sp: SP, cp: 1 }[String(m[2]).toLowerCase()]);
    return def.rarity ? null : 0;
  }
  const rarityKey = (def, inst) => {
    const r = norm((Arena.itemRarity ? Arena.itemRarity(def, inst) : def.rarity) || "");
    return ["very rare", "legendary", "artifact", "uncommon", "common", "rare"].find(k => r.startsWith(k)) || null;
  };

  function budget(build, totalLevel) {
    const k = build.kit || {};
    const income = [];
    for (const s of SOURCES) {
      const o = chosen(build, s);
      if (o && o.cp) income.push({ label: `${s === "class" ? Arena.Classes.get(build.classes[0].id)?.name : Arena.BuildRules.backgrounds[build.backgroundId]?.name} (${o.goldOnly ? "gold" : `option ${o.key}`})`, cp: o.cp });
    }
    const row = higherLevel(totalLevel);
    if (row && row.base) {
      const roll = k.roll >= 1 && k.roll <= 10 ? k.roll : null;
      income.push({ label: `Level ${totalLevel} wealth: ${row.base.toLocaleString("en")} GP + ${roll ?? "5.5 (average)"} × ${row.per} GP`, cp: Math.floor((row.base + (roll ?? 5.5) * row.per) * GP) });
    }
    if (k.adjust) income.push({ label: "Adjusted by hand", cp: Math.round(Number(k.adjust) * GP) });

    const buys = [];
    if (build.armor && build.armor !== build.armorKit && ARMOR_PRICE[build.armor] != null)
      buys.push({ name: Arena.Equipment.armorById(build.armor)?.name || build.armor, cp: ARMOR_PRICE[build.armor] });
    if (build.shield && !build.shieldKit) buys.push({ name: "Shield", cp: SHIELD_PRICE });
    for (const w of build.weapons || []) if (!w.kit) buys.push({ name: `${weaponName(w.id)}${w.pair ? " ×2" : ""}`, cp: (WEAPON_PRICE[w.id] || 0) * (w.pair ? 2 : 1) });
    const have = {};
    for (const inst of build.items || []) {
      const def = Arena.Items.byId[inst.id];
      if (!def) continue;
      const free = Object.values(inst.kit || {}).reduce((a, b) => a + b, 0);
      const extra = Math.max(0, (inst.qty || 1) - free);
      if (!extra) continue;
      const each = itemPrice(def, inst);
      if (each === null) { const r = rarityKey(def, inst); if (r) have[r] = (have[r] || 0) + extra; continue; }
      buys.push({ name: `${Arena.itemLabel ? Arena.itemLabel(def, inst) : def.name}${extra > 1 ? ` ×${extra}` : ""}`, cp: each * extra });
    }
    const purse = income.reduce((a, x) => a + x.cp, 0), spent = buys.reduce((a, x) => a + x.cp, 0);
    return { income, buys, purse, spent, left: purse - spent, magic: { have, allowed: row ? row.magic : null }, level: totalLevel };
  }

  function money(cp) {
    const neg = cp < 0; cp = Math.abs(Math.round(cp));
    const g = Math.floor(cp / GP), s = Math.floor((cp % GP) / SP), c = cp % SP;
    const parts = [g ? `${g.toLocaleString("en")} GP` : "", s ? `${s} SP` : "", c ? `${c} CP` : ""].filter(Boolean);
    return (neg ? "−" : "") + (parts.join(" ") || "0 GP");
  }

  function gearWeight(build) {
    if (!build.kit?.on) return 0;
    let lb = 0;
    for (const s of SOURCES) for (const g of build.kit.gear?.[s] || []) lb += (g.lb || 0) * (g.qty || 1);
    return Math.round(lb * 100) / 100;
  }

  Arena.StartingKit = { parse, options, chosen, choose, apply, strip, setOn, budget, money, gearWeight, higherLevel, itemPrice, HIGHER, WEAPON_PRICE, ARMOR_PRICE };
})();
