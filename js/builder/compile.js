(function () {
  "use strict";
  const RULES = () => Arena.BuildRules;
  const ABIL = ["str", "dex", "con", "int", "wis", "cha"];
  const NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const mod = s => Math.floor((s - 10) / 2);
  const signed = n => (n >= 0 ? "+" : "−") + Math.abs(n);

  function newBuild() {
    return {
      version: 2,
      id: Math.random().toString(36).slice(2, 10),
      name: "New Hero", color: "#3E6FB0",
      classes: [{ id: "fighter", level: 1, subclass: null, choices: { fightingStyle: ["fs-defense"] }, asi: {}, cantrips: [], prepared: [] }],
      speciesId: "human", speciesOption: null, speciesCasting: "cha", speciesSize: null,
      backgroundId: "soldier", bgBonus: { mode: "2-1", plus2: "str", plus1: "con" },
      abilityMethod: "array", base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
      bgFeat: null, humanFeat: { id: "alert" },
      masteries: ["longsword", "javelin", "greatsword"],
      armor: "chain-mail", shield: true, mageArmor: false,
      weapons: [{ id: "longsword" }, { id: "javelin" }]
    };
  }

  function normalize(build) {
    const b = JSON.parse(JSON.stringify(build || {}));
    if (!b.version || b.version < 2) {
      const v1Sub = { fighter: "champion", rogue: "thief", cleric: "life", wizard: "evoker" };
      const lvl = b.level || 1;
      const choices = {};
      if (b.classId === "fighter" || !b.classId) choices.fightingStyle = [`fs-${b.fightingStyle || "defense"}`];
      if (b.classId === "cleric") choices.divineOrder = [b.divineOrder || "protector"];
      b.classes = [{
        id: b.classId || "fighter", level: lvl, subclass: lvl >= 3 ? v1Sub[b.classId || "fighter"] : null,
        choices, asi: lvl >= 4 && b.asi4 ? { 4: b.asi4 } : {}, cantrips: b.cantrips || [], prepared: b.prepared || []
      }];
      b.version = 2;
      for (const k of ["classId", "level", "fightingStyle", "divineOrder", "asi4", "cantrips", "prepared"]) delete b[k];
    }
    b.classes = (b.classes || []).map(e => ({ choices: {}, asi: {}, cantrips: [], prepared: [], arcanum: {}, ...e }));
    if (!b.classes.length) b.classes = newBuild().classes;
    b.weapons = b.weapons || [];
    b.items = b.items || [];
    b.skills = b.skills || {};
    b.tools = b.tools || {};
    b.masteries = b.masteries || [];
    b.prefight = b.prefight || [];
    b.base = Object.assign({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, b.base);
    b.bgBonus = b.bgBonus || { mode: "2-1" };
    return b;
  }

  const pointBuyCost = base => ABIL.reduce((s, a) => s + (RULES().POINT_BUY_COST[base[a]] ?? 99), 0);

  function asiLevelsFor(cls, level) {
    return [...(cls.asiLevels || [4, 8, 12, 16]), 19].filter(l => l <= level).sort((a, b) => a - b);
  }

  const listSpells = (listId, minLvl, maxLvl) => Arena.Spells.list.filter(s => s.classes?.includes(listId) && s.level >= minLvl && s.level <= maxLvl).map(s => s.id);

  function featSpells(feat, key, hasSlots, errors, label) {
    if (!feat || feat.id !== "magic-initiate") return { actions: [], resources: {} };
    const listId = feat.fixedList || feat.list;
    const ability = feat.ability || "wis";
    const cantrips = (feat.cantrips || []).filter(Boolean);
    if (!["cleric", "druid", "wizard"].includes(listId)) { errors.push(`${label}: choose the Cleric, Druid or Wizard spell list.`); return { actions: [], resources: {} }; }
    if (cantrips.length !== 2) errors.push(`${label}: choose 2 cantrips (you have ${cantrips.length}).`);
    if (!feat.spell) errors.push(`${label}: choose a 1st-level spell.`);
    const actions = cantrips.map(id => ({ spell: id, castWith: { ability }, source: label }));
    const resources = {};
    if (feat.spell) {
      actions.push({ spell: feat.spell, castWith: { ability }, freeResource: key, slotless: !hasSlots, source: label });
      resources[key] = 1;
    }
    return { actions, resources };
  }

  function compileBuild(input) {
    const build = normalize(input);
    const errors = [], warnings = [];
    const R = RULES();
    const sp = R.species[build.speciesId] || R.species.human;
    const spOpt = sp.options ? sp.options[build.speciesOption] : null;
    const bg = R.backgrounds[build.backgroundId] || R.backgrounds.soldier;
    const entries = build.classes.filter(e => Arena.Classes.get(e.id));
    if (!entries.length) entries.push(...newBuild().classes);
    const L = entries.reduce((s, e) => s + Math.max(1, Number(e.level) || 1), 0);
    if (L > 20) errors.push(`Total level ${L} is above 20.`);
    const totalLevel = Math.min(20, L);
    const prof = R.profBonus(totalLevel);
    const multiclass = entries.length > 1;
    if (new Set(entries.map(e => e.id)).size !== entries.length) errors.push("Each class can only appear once; raise its level instead.");
    if (sp.options && !spOpt) errors.push(`Choose a ${sp.optionLabel.toLowerCase()} for your ${sp.name}.`);

    const base = build.base;
    if (build.abilityMethod === "array") {
      const sorted = ABIL.map(a => base[a]).sort((a, b) => b - a).join(",");
      if (sorted !== R.STANDARD_ARRAY.join(",")) errors.push("Standard array: use each of 15, 14, 13, 12, 10 and 8 exactly once.");
    } else if (build.abilityMethod === "pointbuy") {
      if (ABIL.some(a => base[a] < 8 || base[a] > 15)) errors.push("Point buy: scores must be between 8 and 15.");
      else if (pointBuyCost(base) > 27) errors.push(`Point buy: you've spent ${pointBuyCost(base)} of 27 points.`);
    } else if (ABIL.some(a => base[a] < 3 || base[a] > 18)) errors.push("Manual scores should be between 3 and 18 before bonuses.");

    const scores = { ...base };
    const sources = Object.fromEntries(ABIL.map(a => [a, [`${base[a]} base`]]));

    const bump = (a, n, why, max = 20) => {
      const before = scores[a];
      scores[a] = Math.min(Math.max(max, scores[a]), scores[a] + n);
      if (scores[a] - before < n) warnings.push(`${NAMES[a]} can't go above ${max}; ${why} was partly wasted.`);
      sources[a].push(`${signed(scores[a] - before)} ${why}`);
    };

    const bb = build.bgBonus || {};
    if (bb.mode === "1-1-1") bg.abilities.forEach(a => bump(a, 1, bg.name));
    else if (!bg.abilities.includes(bb.plus2) || !bg.abilities.includes(bb.plus1) || bb.plus2 === bb.plus1) {
      errors.push(`${bg.name}: choose +2 and +1 for two different abilities among ${bg.abilities.map(a => NAMES[a]).join(", ")}.`);
    } else { bump(bb.plus2, 2, bg.name); bump(bb.plus1, 1, bg.name); }

    const levelFeats = [];
    for (const e of entries) {
      const cls = Arena.Classes.get(e.id);
      for (const lvl of asiLevelsFor(cls, Math.min(20, e.level))) {
        const slot = e.asi?.[lvl];
        const where = `${cls.name} level ${lvl}`;
        if (!slot || (slot.type === "feat" && !slot.feat?.id)) { errors.push(`${where}: choose an Ability Score Improvement or a feat.`); continue; }
        if (slot.type === "asi") {
          const plus = slot.plus || {};
          const total = ABIL.reduce((s, a) => s + (plus[a] || 0), 0);
          if (total !== 2 || ABIL.some(a => (plus[a] || 0) > 2)) errors.push(`${where}: spend exactly 2 points (+2 to one ability or +1 to two).`);
          ABIL.forEach(a => plus[a] && bump(a, plus[a], `ASI (${where})`));
        } else {
          const f = R.feat(slot.feat.id);
          if (!f) { errors.push(`${where}: unknown feat.`); continue; }
          if (f.category === "epic" && lvl < 19) errors.push(`${where}: ${f.name} needs level 19.`);

          const need = f.needs?.abilities;

          if (need && !(f.needs.all ? need.every(a => scores[a] >= (f.needs.min || 13)) : need.some(a => scores[a] >= (f.needs.min || 13)))) errors.push(`${f.name} needs ${need.map(a => NAMES[a]).join(f.needs.all ? " and " : " or ")} ${f.needs.min || 13} or higher.`);
          levelFeats.push({ ...slot.feat, label: `${where} feat` });
          if (f.plus) {
            const ab = slot.feat.plus;
            if (!f.plus.choose.includes(ab)) errors.push(`${f.name}: choose which ability gets +${f.plus.amount}.`);
            else bump(ab, f.plus.amount, f.name, f.plus.max);
          }
        }
      }
    }

    const itemList = (build.items || []).map(inst => ({ inst, def: Arena.Items?.byId[inst.id] })).filter(x => x.def);
    for (const x of (build.items || []).filter(i => !Arena.Items?.byId[i.id])) warnings.push(`Unknown item "${x.id}" ignored.`);
    const attuned = itemList.filter(x => x.def.attune && x.inst.attuned);
    const activeItems = itemList.filter(x => !x.def.attune || x.inst.attuned);
    for (const x of itemList.filter(x => x.def.attune && !x.inst.attuned)) warnings.push(`${x.def.name} needs attunement to work (tick "attuned").`);
    for (const { def, inst } of activeItems) {
      const sc = def.scores?.(inst, activeItems);
      if (!sc) continue;
      for (const [a, v] of Object.entries(sc.set || {})) {
        if (scores[a] >= v) { warnings.push(`${def.name} does nothing: your ${NAMES[a]} is already ${scores[a]}.`); continue; }
        sources[a].push(`set to ${v} by ${def.name}`); scores[a] = v;
      }
      for (const [a, v] of Object.entries(sc.raise || {})) bump(a, v, def.name, sc.max || 20);
    }

    const itemArmorDef = activeItems.find(x => x.def.base?.kind === "armor");
    const wornArmorId = itemArmorDef ? (itemArmorDef.def.base.fixed || itemArmorDef.inst.base || null) : build.armor || null;
    const ctx = {
      build, totalLevel, prof, multiclass, scores, errors, warnings,
      mod: a => mod(scores[a]),

      wornArmor: () => wornArmorId ? Arena.Equipment.armorById(wornArmorId) || { id: wornArmorId, cat: "medium" } : null,
      features: [], actions: [], resources: {}, resist: [...(sp.resist || []), ...(spOpt?.resist || [])],
      conditionImmune: [], saves: new Set(),
      acOptions: [],
      speedBonus: [],
      weaponMods: [],
      unarmed: null,
      bonusUnarmed: false,
      attacks: 1, critOn: 20,
      scoreCaps: {},
      unarmedOptions: [],
      extraMasteries: [],
      classLevels: {}, casters: [], spellActions: [], notes: [],
      template: {},
      skillGrants: {},
      skillChoices: [],
      skillExtra: {},
      toolGrants: {},
      toolChoices: []
    };

    ctx.grantSkill = (skill, source) => { (ctx.skillGrants[skill] = ctx.skillGrants[skill] || []).push(source); };

    ctx.addSkillChoice = o => { if (o.count > 0) ctx.skillChoices.push({ kind: "prof", ...o }); };

    ctx.grantTool = (tool, source) => { (ctx.toolGrants[tool] = ctx.toolGrants[tool] || []).push(source); };

    ctx.addToolChoice = o => { if (o.count > 0) ctx.toolChoices.push(o); };
    ctx.toolPool = toolPool;

    const addTools = (t, key, label) => {
      if (!t) return;
      for (const id of t.grant || []) ctx.grantTool(id, label);
      if (t.choice) ctx.addToolChoice({ key, label: t.choice.label ? `${t.choice.label} (${label})` : `${label} tools`, count: t.choice.count, from: toolPool(t.choice.from) });
    };
    ctx.itemList = itemList;
    ctx.magicWeaponMods = [];

    ctx.addResource = (k, v) => { if (v > 0) ctx.resources[k] = Math.max(ctx.resources[k] || 0, v); };

    if (multiclass) {
      for (const e of entries) {
        const cls = Arena.Classes.get(e.id);
        const prim = cls.primary || [];
        const ok = cls.primaryAny ? prim.some(a => scores[a] >= 13) : prim.every(a => scores[a] >= 13);
        if (!ok) errors.push(`Multiclassing: ${cls.name} needs ${prim.map(a => NAMES[a]).join(cls.primaryAny ? " or " : " and ")} 13.`);
      }
    }

    const armorTraining = new Set();
    const weaponTrainers = [];
    entries.forEach((e, i) => {
      const cls = Arena.Classes.get(e.id);
      const armor = i === 0 ? cls.armor : (cls.multiclass?.armor || []);
      (typeof armor === "function" ? armor(e, build) : armor).forEach(a => armorTraining.add(a));
      const weapons = i === 0 ? cls.weapons : cls.multiclass?.weapons;
      if (weapons) weaponTrainers.push(typeof weapons === "function" ? w => weapons(w, e) : w => weapons === "martial" || w.cat === "simple");
      if (i === 0) cls.saves.forEach(s => ctx.saves.add(s));
    });
    const isTrained = w => weaponTrainers.some(fn => fn(w));
    ctx.isWeaponTrained = isTrained;
    ctx.armorTraining = armorTraining;

    ctx.addWeaponTraining = fn => weaponTrainers.push(fn);

    entries.forEach((e, i) => {
      const cls = Arena.Classes.get(e.id);
      if (i === 0 && cls.skills) ctx.addSkillChoice({ key: "class", label: `${cls.name} skills`, count: cls.skills.count, from: cls.skills.from });
      if (i > 0 && cls.multiclassSkills) ctx.addSkillChoice({ key: `multiclass-${cls.id}`, label: `${cls.name} skill (multiclass)`, count: cls.multiclassSkills, from: cls.skills?.from });
      addTools(i === 0 ? cls.tools : cls.multiclassTools, i === 0 ? "class" : `multiclass-${cls.id}`, cls.name);
      const sub = e.subclass && cls.subclasses?.[e.subclass];
      if (sub?.tools && (Number(e.level) || 1) >= (sub.toolsLevel || 3)) addTools(sub.tools, `subclass-${cls.id}`, sub.name);
    });
    for (const e of entries) {
      const cls = Arena.Classes.get(e.id);
      const lvl = Math.max(1, Math.min(20, Number(e.level) || 1));
      ctx.classLevels[cls.id] = lvl;
      const sub = lvl >= (cls.subclassLevel || 3) ? Arena.Classes.subclass(cls.id, e.subclass) : null;
      if (lvl >= (cls.subclassLevel || 3) && !sub) errors.push(`${cls.name} level ${cls.subclassLevel || 3}: choose a subclass.`);

      for (let l = 1; l <= lvl; l++) ctx.features.push(...(cls.features[l] || []));
      if (sub) for (let l = 1; l <= lvl; l++) ctx.features.push(...(sub.features?.[l] || []));

      for (const spec of [...(cls.choices || []), ...(sub?.choices || [])]) {
        if (spec.level > lvl) continue;
        const count = typeof spec.count === "function" ? spec.count(lvl, e, build) : (spec.count ?? 1);
        if (!count) continue;
        const options = typeof spec.options === "function" ? spec.options(lvl, e, build) : spec.options;
        const picks = (e.choices?.[spec.key] || []).filter(id => options.some(o => o.id === id));
        if (picks.length < count) errors.push(`${cls.name}: choose ${count === 1 ? (/^[AEIOU]/i.test(spec.label) ? "an" : "a") : count} ${spec.label}${picks.length ? ` (${picks.length} chosen)` : ""}.`);
        if (picks.length > count) errors.push(`${cls.name}: too many ${spec.label} (${picks.length} of ${count}).`);
        for (const id of picks.slice(0, count)) {
          const o = options.find(x => x.id === id);
          if (o.prereq) { const ok = o.prereq({ level: lvl, entry: e, build, scores, ctx }); if (ok !== true) errors.push(`${o.name}: ${ok}`); }
          ctx.features.push(...(o.features || []));
          o.compile?.(ctx, e, lvl);
        }
      }

      for (const [k, v] of Object.entries(cls.resources ? cls.resources(lvl, ctx, e) : {})) ctx.addResource(k, v);
      for (const [k, v] of Object.entries(sub?.resources ? sub.resources(lvl, ctx, e) : {})) ctx.addResource(k, v);
      ctx.attacks = Math.max(ctx.attacks, cls.attacks ? cls.attacks(lvl) : 1, sub?.attacks ? sub.attacks(lvl) : 1);
      cls.compile?.(ctx, e, lvl);
      sub?.compile?.(ctx, e, lvl);

      const sc = cls.spellcasting || sub?.spellcasting;
      if (sc) compileSpells(ctx, cls, sub, sc, e, lvl);
      else if (sub?.spells) warnings.push(`${sub.name} spells need the Spellcasting feature.`);
    }

    let slots = {};
    const casting = ctx.casters.filter(c => c.progression !== "pact");
    if (casting.length === 1) slots = R.slotsFor(R.casterLevel(casting[0].progression, casting[0].level, false));
    else if (casting.length > 1) slots = R.slotsFor(casting.reduce((s, c) => s + R.casterLevel(c.progression, c.level, true), 0));
    const pact = ctx.casters.find(c => c.progression === "pact");
    if (pact) { const p = R.pactSlots(pact.level); slots[p.level] = (slots[p.level] || 0) + p.count; ctx.template.pactSlotLevel = p.level; }
    const spellcasting = ctx.casters.length ? { ability: ctx.casters[0].ability, slots } : null;

    ctx.features.push(...sp.features);
    if (spOpt?.feature) ctx.features.push(spOpt.feature);
    if (sp.skillChoice) ctx.addSkillChoice({ key: "species", label: `${sp.skillChoice.label} (${sp.name})`, count: sp.skillChoice.count, from: sp.skillChoice.from });
    for (const s of bg.skills || []) ctx.grantSkill(s, bg.name);
    addTools(bg.tools, "background", bg.name);
    for (const [l, fs] of Object.entries(sp.levelFeatures || {})) if (totalLevel >= Number(l)) ctx.features.push(...fs);
    for (const [k, v] of Object.entries(sp.resources ? sp.resources(totalLevel, prof) : {})) ctx.addResource(k, v);
    for (const src of [sp.notSimulated, spOpt?.notSimulated]) for (const [l, t] of Object.entries(src || {})) if (totalLevel >= Number(l)) warnings.push(t);

    for (const def of [sp, spOpt]) def?.compile?.(ctx, { level: totalLevel, prof, option: spOpt, build });

    const bgFeatId = bg.featCategory ? build.bgFeat?.id : bg.feat;
    if (bg.featCategory && !(bgFeatId && R.feat(bgFeatId)?.category === bg.featCategory)) errors.push(`${bg.name}: choose its feat (${bg.featCategoryName || bg.featCategory}).`);
    const feats = [{ ...(build.bgFeat || {}), id: bgFeatId, fixedList: bg.featList, label: `${bg.name} feat` }];
    if (sp.extraOriginFeat) {
      const hf = build.humanFeat || {};
      if (!hf.id) errors.push("Human: choose an extra Origin feat (Versatile).");
      else feats.push({ ...hf, label: "Versatile feat" });
    }
    feats.push(...levelFeats);
    for (const def of R.feats) {
      if (!def.repeatable && feats.filter(f => f.id === def.id).length > 1) errors.push(`You can only take ${def.name} once.`);
    }

    const featApi = (f, i) => ({
      level: totalLevel,
      addWeaponTraining: fn => weaponTrainers.push(fn),

      skillChoice: o => ctx.addSkillChoice({ label: R.feat(f.id).name, ...o, key: `feat-${slugOf(f.label)}${o.suffix ? "-" + o.suffix : ""}` }),

      toolChoice: o => ctx.addToolChoice({ label: `${R.feat(f.id).name} (tools)`, ...o, from: toolPool(o.from), key: `feat-${slugOf(f.label)}-tools${o.suffix ? "-" + o.suffix : ""}` }),

      skillsOrTools(n) {
        const key = `feat-${slugOf(f.label)}`, name = R.feat(f.id).name;
        const toolPicks = Math.min(n, (build.tools?.[`${key}-tools`] || []).length), skillPicks = Math.min(n, (build.skills?.[key] || []).length);
        ctx.addSkillChoice({ label: name, key, count: n - toolPicks });
        ctx.addToolChoice({ label: `${name} (tools instead of skills)`, key: `${key}-tools`, count: n - skillPicks, from: toolPool(), optional: true });
      },

      maxSlotLevel: () => Math.max(0, ...Object.entries(spellcasting?.slots || {}).filter(([, n]) => n > 0).map(([l]) => Number(l))),
      featSpell(id, ability, key = `feat${i}-${id}`) {
        if (!Arena.Spells.byId[id]) { warnings.push(`${Arena.Spells.prettyId(id)} (${R.feat(f.id).name}) isn't in the spell list.`); return; }
        const spell = Arena.Spells.get(id);
        const entry = { spell: id, castWith: { ability: ability || "int" }, source: R.feat(f.id).name };
        if (spell.level > 0) { entry.freeResource = key; entry.slotless = !spellcasting; ctx.resources[key] = 1; }
        ctx.actions.push(entry);
      }
    });
    const miLists = [];
    feats.forEach((f, i) => {
      const def = R.feat(f.id);
      if (f.id && !def) { errors.push(`${f.label}: unknown feat "${f.id}".`); return; }
      if (!def) return;

      const needs = def.needs || {};
      if (needs.fightingStyle && !ctx.features.some(x => x === "fighting-style-feature")) errors.push(`${def.name} needs the Fighting Style feature.`);
      if (needs.spellcasting && !spellcasting) errors.push(`${def.name} needs the Spellcasting or Pact Magic feature.`);
      if (needs.armor && !armorTraining.has(needs.armor)) errors.push(`${def.name} needs ${needs.armor === "shield" ? "Shield" : needs.armor[0].toUpperCase() + needs.armor.slice(1) + " armor"} training.`);
      if (def.category === "general" && totalLevel < 4) errors.push(`${def.name} needs level 4.`);

      for (const pick of def.picks || (def.pick ? [def.pick] : [])) {
        const v = f[pick.key];
        const n = Array.isArray(v) ? v.filter(Boolean).length : v ? 1 : 0;
        if (n < (pick.count || 1)) errors.push(`${def.name}: choose ${pick.count > 1 ? pick.count + " " : "a "}${pick.label.toLowerCase()}.`);
      }

      if (needs.feat && !feats.some(x => x.id === needs.feat)) errors.push(`${def.name} needs the ${R.feat(needs.feat)?.name || needs.feat} feat.`);

      if (needs.feature && !ctx.features.includes(needs.feature)) errors.push(`${def.name} needs the ${needs.featureText || Arena.Features.byId[needs.feature]?.name || needs.feature} feature.`);

      if (needs.onlyOne && feats.filter(x => R.feat(x.id)?.category === needs.onlyOne).length > 1 && feats.findIndex(x => R.feat(x.id)?.category === needs.onlyOne) !== i) errors.push(`${def.name}: you can only have one ${needs.onlyOneText || needs.onlyOne} feat.`);
      if (needs.species && !needs.species.includes(sp.id)) errors.push(`${def.name} is only for ${needs.speciesText || needs.species.join(" or ")} characters.`);
      if (f.id === "magic-initiate") {
        const listId = f.fixedList || f.list;

        ctx.template.magicInitiateAbility = ctx.template.magicInitiateAbility || f.ability || "wis";
        ctx.template.magicInitiateLists = [...(ctx.template.magicInitiateLists || []), listId];
        if (listId && miLists.includes(listId)) errors.push("Magic Initiate taken twice needs a different spell list each time.");
        miLists.push(listId);
      }
      if (!ctx.features.includes(f.id)) ctx.features.push(f.id);
      def.compile?.(ctx, f, featApi(f, i));
      const r = featSpells(f, `featSpell${i}`, !!spellcasting, errors, f.label);
      ctx.actions.push(...r.actions);
      Object.assign(ctx.resources, r.resources);
    });

    ctx.attuneMax = 3 + (ctx.attuneBonus || 0);
    if (attuned.length > ctx.attuneMax) errors.push(`Attuned to ${attuned.length} items; the limit is ${ctx.attuneMax}.`);
    for (const { def } of attuned) {
      const by = def.attuneBy;
      if (!by) continue;
      if (/spellcaster/i.test(by)) { if (!ctx.casters.length) errors.push(`${def.name} requires attunement by a spellcaster.`); continue; }
      const allowed = by.replace(/^an? /i, "").split(/,\s*(?:or\s+)?|\s+or\s+/).map(s => s.trim().toLowerCase());
      if (!entries.some(e => allowed.includes(Arena.Classes.get(e.id).name.toLowerCase()))) errors.push(`${def.name} requires attunement by ${by}.`);
    }
    ctx.itemWeapons = []; ctx.itemShields = []; ctx.itemArmor = null; ctx.itemNames = {};
    for (const x of activeItems) x.def.compile?.(ctx, x.inst, itemApi(ctx, x, { weaponTrainers, spellcasting }));
    if (ctx.profBonus) { ctx.prof += ctx.profBonus; }
    const skills = resolveSkills(ctx, build, prof + (ctx.profBonus || 0));
    const tools = resolveTools(ctx, build);

    const toolAdvantage = {};
    for (const id of Object.keys(tools.have)) for (const sk of Arena.Tools?.get(id)?.skills || []) if (skills.prof[sk] && !toolAdvantage[sk]) toolAdvantage[sk] = Arena.Tools.name(id);

    const adept = ctx.template.elementalAdept || [];
    if (new Set(adept).size < adept.length) errors.push(`${ctx.template.elementalAdeptName || "Feat"}: choose a different damage type each time.`);

    for (const [a, v] of Object.entries(ctx.scoreBoosts || {})) { scores[a] = Math.min(25, scores[a] + v); sources[a].push(`+${v} capstone`); }
    const m = a => mod(scores[a]);

    let hp = 0, hpParts = [];
    entries.forEach((e, i) => {
      const cls = Arena.Classes.get(e.id);
      const avg = cls.hitDie / 2 + 1;
      const lv = Math.min(20, e.level);
      const first = i === 0 ? cls.hitDie : 0;
      const rest = (i === 0 ? lv - 1 : lv) * avg;
      hp += first + rest;
      hpParts.push(`${cls.name}: ${i === 0 ? `${cls.hitDie} + ` : ""}${i === 0 ? lv - 1 : lv} × ${avg}`);
    });
    const perLevelBonus = (sp.hpPerLevel || 0) + (ctx.hpPerLevel || 0);
    hp += totalLevel * (m("con") + perLevelBonus);
    hp += ctx.hpBonus || 0;
    hp = Math.max(totalLevel, hp);
    const hpText = `${hpParts.join(" + ")}; + ${totalLevel} × ${signed(m("con"))} Con${perLevelBonus ? ` + ${totalLevel} × ${perLevelBonus} (traits and feats)` : ""}${ctx.hpBonus ? ` + ${ctx.hpBonus} (feats and items)` : ""} = ${hp}`;

    const ia = ctx.itemArmor;
    const armor = ia ? Arena.Equipment.armorById(ia.base) : build.armor ? Arena.Equipment.armorById(build.armor) : null;
    if (ia && build.armor && build.armor !== ia.base) warnings.push(`You're wearing your ${ia.name}; the ${Arena.Equipment.armorById(build.armor).name} picked under Armor is ignored.`);
    let ac, acText;
    if (armor) {
      if (!armorTraining.has(armor.cat) && !ia?.trained) errors.push(`You aren't trained with ${armor.cat} armor (${armor.name}).`);

      const cap = armor.cat === "medium" && ctx.mediumArmorDexCap && scores.dex >= 16 ? ctx.mediumArmorDexCap : armor.dexCap;
      const dexPart = cap === null ? m("dex") : Math.min(m("dex"), cap);
      ac = armor.ac + dexPart;
      acText = `${ia ? ia.name : armor.name} ${armor.ac}${cap === 0 ? "" : ` + Dex ${signed(dexPart)}`}${cap !== armor.dexCap ? ` (${ctx.mediumArmorDexCapFrom || "feat"})` : ""}`;
      if (ia?.bonus) { ac += ia.bonus; acText += ` + ${ia.bonus} magic`; }
    } else {
      const options = [{ ac: 10 + m("dex"), text: `10 + Dex ${signed(m("dex"))}`, shield: true }];
      if (build.mageArmor) options.push({ ac: 13 + m("dex"), text: `Mage Armor 13 + Dex ${signed(m("dex"))}`, shield: true });
      options.push(...ctx.acOptions.map(o => ({ ...o, ac: typeof o.ac === "function" ? o.ac(scores) : o.ac })));
      const usable = options.filter(o => o.shield || !build.shield);
      const best = usable.reduce((a, b) => (b.ac > a.ac ? b : a));
      ac = best.ac; acText = best.text;
    }
    if (build.shield) {
      if (!armorTraining.has("shield")) errors.push("You aren't trained with shields.");
      ac += 2; acText += " + Shield 2";
      for (const s of ctx.itemShields) if (s.bonus) { ac += s.bonus; acText += ` + ${s.bonus} (${s.name})`; }
    } else if (ctx.itemShields.length) warnings.push(`${ctx.itemShields.map(s => s.name).join(", ")}: tick Shield under Equipment to carry it.`);
    if (armor && ctx.features.includes("fs-defense")) { ac += 1; acText += " + Defense 1"; }
    for (const b of ctx.acBonuses || []) {

      if ((b.noArmor && armor) || (b.noShield && build.shield)) { warnings.push(`${b.text}: no bonus while wearing armor or a shield.`); continue; }
      ac += b.value; acText += ` + ${b.text} ${b.value}`;
    }

    let speed = spOpt?.speed || sp.speed;
    const heavy = armor?.cat === "heavy";
    for (const s of ctx.speedBonus) {
      if ((s.noHeavyArmor && heavy) || (s.noArmor && (armor || build.shield))) continue;
      speed += s.value;
    }
    if (ctx.minSpeed && speed < ctx.minSpeed) speed = ctx.minSpeed;
    if (armor?.str && scores.str < armor.str && !ia?.noStr && !ctx.armorNoStr) {
      speed -= 10;
      warnings.push(`${armor.name} needs Strength ${armor.str}: your Speed drops by 10 ft.`);
    }

    if (armor?.stealth && !ia?.noStealth) ctx.features.push("armor-stealth-disadvantage");

    const hasMastery = ctx.features.includes("weapon-mastery");
    const masteryCount = Math.max(0, ...entries.map(e => Arena.Classes.get(e.id).masteries?.(Math.min(20, e.level)) || 0));

    const masteries = [...(build.masteries || []).slice(0, masteryCount), ...ctx.extraMasteries];
    if (hasMastery && (build.masteries || []).length > masteryCount) warnings.push(`Only ${masteryCount} weapon masteries at this level; the rest are ignored.`);
    if (hasMastery && masteries.length < masteryCount) warnings.push(`You can master ${masteryCount - masteries.length} more weapon kind${masteryCount - masteries.length === 1 ? "" : "s"}.`);

    const wlist = (build.weapons || []).map(w => ({ ...w, def: Arena.Equipment.weapon(w.id) })).filter(w => w.def);
    const twf = ctx.features.includes("fs-twf");
    const gwfStyle = ctx.features.includes("fs-gwf");
    const archery = ctx.features.includes("fs-archery");

    const flagged = k => ctx.features.some(id => R.feat(id)?.[k] || Arena.Features.byId[id]?.[k]);
    const dueling = flagged("dueling");

    const dualWielding = !build.shield && wlist.filter(w => w.def.props.includes("light")).length + wlist.filter(w => w.pair).length >= 2;
    const crossbowExpert = flagged("crossbowExpert");

    function weaponOptions(d, pair) {
      const trained = isTrained(d);
      const ranged = d.kind === "ranged";
      const twoHandedGrip = !!d.versatile && !build.shield && !dualWielding;
      const o = {
        name: d.name,
        ability: d.props.includes("finesse") ? "finesse" : ranged ? "dex" : "str",
        damage: twoHandedGrip ? d.versatile : d.damage,
        versatileUsed: twoHandedGrip,

        versatileFree: d.versatile && build.shield && !dualWielding ? d.versatile : undefined,
        gwfFree: gwfStyle && !ranged && !!d.versatile && !!build.shield,
        type: d.type,
        light: d.props.includes("light"), heavy: d.props.includes("heavy"),
        loading: d.props.includes("loading"), twoHanded: d.props.includes("twoHanded"), twoHandedUnlessMounted: !!d.unlessMounted,
        finesse: d.props.includes("finesse"),
        reach: d.props.includes("reach") ? 10 : 5,
        range: d.range, thrown: d.thrown,
        mastery: trained && masteries.includes(d.id) ? d.mastery : undefined,
        attackBonusExtra: (trained ? 0 : -prof) + (archery && ranged ? 2 : 0),
        damageBonus: dueling && !ranged && !d.props.includes("twoHanded") && !twoHandedGrip && !dualWielding ? 2 : 0,
        gwf: gwfStyle && !ranged && (d.props.includes("twoHanded") || twoHandedGrip),

        twf: twf || (crossbowExpert && /crossbow/i.test(d.name)), pair, trained, def: d
      };
      for (const fn of ctx.weaponMods) fn(o, d);
      if (!trained) warnings.push(`Not trained with the ${d.name}: no proficiency bonus to hit.`);
      if (d.props.includes("twoHanded") && build.shield && ctx.shieldAnimates) warnings.push(`The ${d.name} needs two hands: animate your shield (a Bonus Action) to use it with the shield up.`);
      else if (d.props.includes("twoHanded") && build.shield) warnings.push(d.unlessMounted ? `The ${d.name} needs two hands unless you're mounted: with your shield, you can only use it while riding.` : `The ${d.name} needs two hands; you'd have to put your shield away to use it.`);
      return o;
    }

    const weaponActions = [];
    const seen = new Set();
    for (const w of wlist) {
      if (seen.has(w.def.id)) continue;
      seen.add(w.def.id);
      weaponActions.push(Arena.Actions.weapon(weaponOptions(w.def, !!w.pair)));
    }

    const dualWielder = flagged("dualWielder");
    const lights = wlist.filter(w => w.def.props.includes("light"));
    const offhandOk = w => w.def.props.includes("light") || (dualWielder && w.def.kind === "melee" && !w.def.props.includes("twoHanded"));
    const offhands = wlist.filter(offhandOk);
    if (!build.shield && lights.length && (offhands.length >= 2 || offhands.some(w => w.pair))) {
      const done = new Set();
      for (const w of offhands) {
        if (done.has(w.def.id)) continue;
        done.add(w.def.id);
        if (!offhands.some(x => x.def.id !== w.def.id) && !w.pair) continue;
        weaponActions.push(Arena.Actions.offhand(weaponOptions(w.def, !!w.pair)));
      }
    }

    if (ctx.polearmMaster) {
      for (const w of wlist.filter(x => x.def.kind === "melee" && Arena.FeatHelpers.isPolearm(x.def))) {
        const o = weaponOptions(w.def, false);
        weaponActions.push(Arena.Actions.weapon({
          ...o, id: `pole-strike-${w.def.id}`, name: `${w.def.name} (Pole Strike)`, damage: "1d4", type: "bludgeoning",
          cost: "bonus", mastery: undefined, light: false, tags: ["feature"],
          usable: (b, a) => a.turn.attackActionUsed ? true : "Take the Attack action first"
        }));
      }
    }

    let unarmedOpts = { damage: "1", ability: "str" };
    const unarmedStyle = ctx.features.map(id => R.feat(id)).find(d => d?.unarmedFighting);
    if (unarmedStyle) unarmedOpts = { damage: !wlist.length && !build.shield ? "1d8" : "1d6", ability: "str", text: unarmedStyle.name };
    if (ctx.unarmed) unarmedOpts = ctx.unarmed;

    for (const u of ctx.unarmedOptions) if (Arena.Dice.average(u.damage) > Arena.Dice.average(unarmedOpts.damage)) unarmedOpts = { ...unarmedOpts, ...u };

    if (ctx.unarmedMagic) unarmedOpts = { ...unarmedOpts, attackBonusExtra: (unarmedOpts.attackBonusExtra || 0) + ctx.unarmedMagic, damageBonus: (unarmedOpts.damageBonus || 0) + ctx.unarmedMagic, magic: true, name: `Unarmed Strike +${ctx.unarmedMagic}` };
    if (ctx.unarmedType) unarmedOpts = { ...unarmedOpts, type: ctx.unarmedType };
    weaponActions.push(Arena.Actions.unarmed(unarmedOpts));

    if (ctx.bonusUnarmed) weaponActions.push(Arena.Actions.unarmed({ ...unarmedOpts, id: "unarmed-bonus", name: `${unarmedOpts.name || "Unarmed Strike"} (Bonus Action)`, cost: "bonus", tags: ["bonus-unarmed"] }));
    for (const extra of ctx.extraWeaponActions || []) { const a = extra(weaponOptions); if (a) weaponActions.push(a); }

    for (const w of ctx.itemWeapons) {
      const d = Arena.Equipment.weapon(w.base);
      if (!d) { errors.push(`${w.def.name}: choose which weapon it is.`); continue; }
      const o = weaponOptions(d, false);
      const m = w.mods;
      Object.assign(o, {
        id: `item-${w.inst.uid}${m.bonusAction ? "-bonus" : m.thrown ? "-thrown" : ""}${m.idSuffix ? `-${m.idSuffix}` : ""}`,
        name: `${w.def.name.replace(/, \+1, \+2, or \+3$/, "")}${m.bonus && /\+1, \+2/.test(w.def.name) ? ` +${m.bonus}` : ""}${w.def.base?.fixed ? "" : ` (${d.name})`}${m.nameSuffix ? ` (${m.nameSuffix})` : ""}${m.bonusAction ? " (Bonus Action)" : ""}`,
        item: w.def.id, itemUid: w.inst.uid, itemKey: `item-${w.inst.uid}`, magic: true, thunderclap: m.thunderclap,
        ...(m.flags || {})
      });
      o.attackBonusExtra = (o.attackBonusExtra || 0) + (m.bonus || 0);
      o.damageBonus = (o.damageBonus || 0) + (m.bonus || 0);
      if (m.type) o.type = m.type;
      if (m.finesse) { o.ability = "finesse"; o.finesse = true; }
      if (m.thrown) { o.thrown = m.thrown; }
      if (m.extraDamage) o.extraDamage = [...(o.extraDamage || []), ...m.extraDamage];
      if (m.bonusAction) o.cost = "bonus";
      if (m.noLoading) o.loading = false;
      for (const fn of ctx.magicWeaponMods) fn(o, w);
      const action = Arena.Actions.weapon(o);
      if (m.resource) { action.resource = m.resource; }
      if (m.critOn) action.critOn = m.critOn;
      weaponActions.push(action);
    }

    if (build.mageArmor && !armor) {
      const knows = ctx.spellActions.some(a => a.spell === "mage-armor") || ctx.actions.some(a => a.spell === "mage-armor");
      if (!knows) errors.push("Mage Armor isn't prepared (or known through a feat).");
      else if (ctx.atWill?.includes("mage-armor")) acText += " (cast at will)";
      else if (spellcasting && slots[1] > 0) { slots[1]--; acText += " (a 1st-level slot was spent before the fight)"; }
      else { const mi = ctx.actions.find(a => a.spell === "mage-armor" && a.freeResource); if (mi) ctx.resources[mi.freeResource] = 0; acText += " (free cast spent before the fight)"; }
    }
    if (build.mageArmor && armor) warnings.push("Mage Armor does nothing while you wear armor.");

    const prefight = [];
    let prefightConc = null;
    for (const entry of build.prefight || []) {
      const spell = Arena.Spells.byId[entry.spell];
      const how = [...ctx.spellActions, ...ctx.actions].find(a => a.spell === entry.spell);
      if (!spell || !how) { errors.push(`${spell?.name || entry.spell} isn't prepared, so it can't be cast before the fight.`); continue; }
      if (!Arena.Prefight?.eligible(spell)) { warnings.push(`${spell.name} can't be cast before the fight.`); continue; }
      if (spell.concentration) {
        if (prefightConc) { errors.push(`Only one Concentration spell can be up before the fight (${prefightConc} and ${spell.name}).`); continue; }
        prefightConc = spell.name;
      }

      const stored = spell.id === "contingency" && entry.choice ? Arena.Spells.byId[entry.choice] : spell.storedSpell ? spell.storedSpell(entry.choice) : null;
      if (spell.id === "contingency" && !stored) { errors.push("Contingency: choose the spell it holds."); continue; }
      let via = null;
      const pay = (level, s = spell) => {

        if (s.ritual && level === s.level && [...ctx.spellActions, ...ctx.actions].some(a => a.spell === s.id && !a.itemUid && !a.notPrepared)) { via = "ritual"; return true; }

        if (ctx.atWill?.includes(s.id) && level === s.level) { via = "at-will"; return true; }
        if (slots[level] > 0) { slots[level]--; return true; }

        const free = [...ctx.spellActions, ...ctx.actions].find(a => a.spell === s.id && a.freeResource && ctx.resources[a.freeResource] >= (a.freeCost || 1));
        if (free && level === s.level) { ctx.resources[free.freeResource] = free.freeCost ? ctx.resources[free.freeResource] - free.freeCost : 0; via = free.via || "free"; return true; }
        return false;
      };
      const slot = Math.max(spell.level, entry.slot || 0);
      if (!pay(slot)) { errors.push(`No ${Arena.Spells.ORD[slot]}-level slot left to cast ${spell.name} before the fight.`); continue; }
      if (stored && !pay(stored.level, stored)) { errors.push(`No ${Arena.Spells.ORD[stored.level]}-level slot left for the spell held by ${spell.name}.`); continue; }
      if (how.via && via !== "ritual") via = how.via;
      prefight.push({ spell: spell.id, slot, choice: entry.choice || null, ...(via ? { via } : {}) });
    }
    if (prefight.length) ctx.features.push("prefight-casting");

    const spCast = build.speciesCasting || "cha";

    const spSpells = [sp.spells, spOpt?.spells].flatMap(t => Object.entries(t || {}).flatMap(([l, ids]) => [].concat(ids).map(id => [l, id])));
    for (const [lvl, id] of spSpells) {
      if (totalLevel < Number(lvl)) continue;
      if (!Arena.Spells.byId[id]) { warnings.push(`${Arena.Spells.prettyId(id)} (${sp.name} spell) isn't implemented yet.`); continue; }
      const spell = Arena.Spells.get(id);
      const entry = { spell: id, castWith: { ability: spCast }, source: sp.name };
      if (spell.level > 0) { entry.freeResource = `species-${id}`; entry.slotless = !spellcasting; ctx.resources[entry.freeResource] = 1; }
      ctx.actions.push(entry);
    }
    for (const id of sp.bonusCantrips || []) ctx.actions.push({ spell: id, castWith: { ability: spCast }, source: sp.name });

    const finalActions = [...weaponActions];
    const known = new Set();
    for (const a of [...ctx.spellActions, ...ctx.actions]) {
      if (a.spell && !a.freeResource) {
        if (known.has(a.spell)) continue;
        known.add(a.spell);
      }
      finalActions.push(a);
    }

    if (finalActions.some(a => a.spell && Arena.Spells.byId[a.spell]?.smite)) ctx.features.push("smite-casting");

    const speciesLabel = sp.label ? sp.label(spOpt) : sp.name;
    const classLabel = entries.length === 1
      ? (() => { const e = entries[0], cls = Arena.Classes.get(e.id), sub = Arena.Classes.subclass(e.id, e.subclass); return `${cls.name}${sub && e.level >= (cls.subclassLevel || 3) ? ` (${sub.name})` : ""} · Level ${totalLevel}`; })()
      : entries.map(e => `${Arena.Classes.get(e.id).name} ${e.level}`).join(" / ");
    const first = Arena.Classes.get(entries[0].id);
    const template = {
      id: "char-" + build.id,
      name: build.name || "Unnamed hero",
      kind: "hero", level: totalLevel, classLevels: ctx.classLevels,
      subtitle: `${speciesLabel} ${classLabel}`,
      type: `${sp.sizes?.includes(build.speciesSize) ? build.speciesSize : sp.size} ${sp.creatureType || "Humanoid"}`,
      ac, acNote: acText, hp, speed, prof: prof + (ctx.profBonus || 0),
      critOn: ctx.critOn,
      prefight,
      attacksPerAction: ctx.attacks,
      pactAttacks: ctx.pactAttacks || 0,
      abilities: scores,
      saves: [...ctx.saves],
      resist: [...new Set(ctx.resist)],
      conditionImmune: [...new Set(ctx.conditionImmune)],
      actions: finalActions,
      features: [...new Set(ctx.features.filter(f => f !== "fighting-style-feature" && Arena.Features.byId[f] !== undefined))],

      resourceNames: ctx.itemNames,
      attunement: { used: attuned.length, max: ctx.attuneMax },
      items: itemList.map(({ def, inst }) => ({ uid: inst.uid, id: def.id, name: itemLabel(def, inst), qty: inst.qty, active: !def.attune || !!inst.attuned, replicated: !!inst.replicated, rarity: rarityOf(def, inst), category: def.category })),
      saveBonusAll: ctx.saveBonusAll || 0,
      skillProf: skills.prof, skillBonus: skills.bonus, tools: Object.keys(tools.have), toolAdvantage, halfProf: ctx.halfProf ? Math.floor((prof + (ctx.profBonus || 0)) / 2) : 0,
      spellAttackBonus: ctx.spellAttackBonus || 0, spellDcBonus: ctx.spellDcBonus || 0,
      resources: Object.fromEntries(Object.entries(ctx.resources).filter(([, v]) => v > 0)),
      spellcasting,

      hitDice: { die: Math.max(...entries.map(e => Arena.Classes.get(e.id).hitDie)), count: totalLevel },
      wearsArmor: !!armor, heavyArmor: heavy, metalArmor: !!armor && (heavy || (armor.cat === "medium" && armor.id !== "hide-armor")), magicArmor: !!ia, armorName: armor ? (ia ? ia.name : armor.name) : null, shieldBonus: build.shield ? 2 : 0, noArmorNoShield: !armor && !build.shield,
      color: build.color || first.color,
      art: build.art || null,

      mainClass: entries.reduce((a, e) => (Number(e.level) || 1) > (Number(a.level) || 1) ? e : a).id,
      build,
      ...ctx.template
    };

    const Wt = Arena.Weights || { weapons: {}, armor: {}, items: {} };
    let carried = Arena.StartingKit ? Arena.StartingKit.gearWeight(build) : 0;
    for (const w of build.weapons || []) carried += (Wt.weapons[w.id] || 0) * (w.pair ? 2 : 1);
    if (armor && !ia) carried += Wt.armor[armor.id] || 0;
    if (build.shield) carried += 6;
    for (const { def, inst } of itemList) {
      const base = def.base?.fixed || inst.base;
      const each = Wt.items[def.id] ?? (base ? (Wt.weapons[base] ?? Wt.armor[base] ?? 0) : 0);
      carried += each * (inst.qty || 1);
    }
    template.carried = Math.round(carried * 100) / 100;
    if (itemList.some(x => x.def.id === "bag-of-holding")) template.carryBonus = 495;
    const capacity = Arena.Rules.carryCapacity({ abilities: scores, template, size: 1, features: template.features });
    if (template.carried > capacity) warnings.push(template.ignoresOverload ? `Carrying ${template.carried} lb, over your capacity of ${capacity} lb (your boots keep your Speed).` : `Carrying ${template.carried} lb, over your capacity of ${capacity} lb: your Speed is 5 ft in battle.`);

    const missing = [...new Set(ctx.features)].filter(f => f !== "fighting-style-feature" && !Arena.Features.byId[f]);
    if (missing.length) warnings.push(`Not implemented yet: ${missing.join(", ")}.`);

    template.vuln = [...new Set([...(template.vuln || [])])];
    const sheet = {
      scores, sources, hpText, acText, prof, speed, subtitle: template.subtitle, notes: ctx.notes, carried: template.carried, capacity,

      armorTraining: [...armorTraining], isTrained, masteryCount, casters: ctx.casters, totalLevel,
      skillChoices: skills.choices, skillSources: skills.sources,
      toolChoices: tools.choices, toolSources: tools.have
    };
    return { template, errors, warnings, sheet };
  }

  function itemApi(ctx, { def, inst }, { weaponTrainers, spellcasting }) {
    const key = `item-${inst.uid}`;
    const variant = def.variants ? (def.variants.find(v => v.id === inst.variant) || def.variants[0]) : null;
    const casterAbility = ctx.casters[0]?.ability || "int";
    return {
      key, variant, inst, def,
      resource(n, name, suffix) { const k = suffix ? `${key}-${suffix}` : key; ctx.resources[k] = Math.max(ctx.resources[k] || 0, n); ctx.itemNames[k] = name || def.name; return k; },
      action(a) { a.tags = [...new Set([...(a.tags || []), "item"])]; a.sourceLabel = def.name; ctx.actions.push(a); return a; },
      spell(id, o = {}) {
        if (!Arena.Spells.byId[id]) { ctx.warnings.push(`${def.name}: ${Arena.Spells.prettyId(id)} isn't in the spell list.`); return; }
        const s = Arena.Spells.get(id);
        if (s.notSimulated) { ctx.warnings.push(`${def.name}: ${s.name} isn't simulated yet.`); return; }
        const cost = o.cost ?? 1, level = o.level || s.level;
        ctx.actions.push({
          spell: id, castWith: { ability: o.ability || casterAbility, dc: o.dc, attack: o.attack, mod: o.mod, noComponents: o.noCounter, options: o.options, targetFilter: o.targetFilter },
          freeResource: key, freeCost: cost, slotless: true, castLevel: level > 0 ? level : undefined, itemUid: inst.uid, actionCost: o.actionCost, selfOnly: o.selfOnly, override: o.override,
          ...(s.level === 0 && cost > 0 ? { resource: key } : {}),
          label: o.label || `${s.name} (${def.name}${cost === 0 ? ", at will" : cost > 1 || def.charges !== undefined || /charges/i.test(ctx.itemNames[key] || "") ? `, ${cost} charge${cost > 1 ? "s" : ""}` : ""}${level !== s.level ? `, level ${level}` : ""})`,
          source: def.name
        });
      },
      weapon(mods = {}) {
        const base = mods.fixedBase || def.base?.fixed || inst.base;
        ctx.itemWeapons.push({ def, inst, base, mods });
      },
      armor(mods = {}) {
        const base = def.base?.fixed || inst.base;
        if (!base) { ctx.errors.push(`${def.name}: choose which armor it is.`); return; }
        if (ctx.itemArmor) { ctx.warnings.push(`You can only wear one suit of armor: ${def.name} is ignored.`); return; }
        const a = Arena.Equipment.armorById(base);
        ctx.itemArmor = { base, name: `${def.name.replace(/, \+1, \+2, or \+3$/, mods.bonus ? ` +${mods.bonus}` : "")}${def.base?.fixed ? "" : ` (${a?.name || base})`}`, ...mods };
      },
      shield(mods = {}) { ctx.itemShields.push({ name: def.name.replace(/, \+1, \+2, or \+3$/, mods.bonus ? ` +${mods.bonus}` : ""), ...mods }); },
      ac(n, cond = {}) { (ctx.acBonuses = ctx.acBonuses || []).push({ value: n, text: def.name, ...cond }); },
      saves(n) { ctx.saveBonusAll = (ctx.saveBonusAll || 0) + n; },
      spellBonus({ attack = 0, dc = 0 }) { ctx.spellAttackBonus = (ctx.spellAttackBonus || 0) + attack; ctx.spellDcBonus = (ctx.spellDcBonus || 0) + dc; },
      resist(types) { ctx.resist.push(...types); },
      immune(types) { ctx.template.immune = [...(ctx.template.immune || []), ...types]; },
      conditionImmune(list) { ctx.conditionImmune.push(...list); },
      weaponTraining(fn) { weaponTrainers.push(fn); },
      feature(id) { if (!ctx.features.includes(id)) ctx.features.push(id); }
    };
  }

  function compileSpells(ctx, cls, sub, sc, e, lvl) {
    const R = RULES();
    const ability = sc.ability;
    const maxLvl = R.maxSpellLevel(sc.progression, lvl);
    const listId = sc.list;
    const nC = (sc.cantrips ? sc.cantrips[lvl - 1] || 0 : 0) + (sc.cantripsBonus ? sc.cantripsBonus(lvl, e) : 0);
    const nP = sc.prepared ? sc.prepared[lvl - 1] || 0 : 0;
    const allowedCantrips = new Set([...listSpells(listId, 0, 0), ...(sc.extraCantrips?.(lvl, e) || [])]);
    const extraLists = sc.extraLists ? sc.extraLists(lvl, e) : [];
    const allowedSpells = new Set([listId, ...extraLists].flatMap(l => listSpells(l, 1, maxLvl)));
    const always = new Set();
    for (const [l, ids] of Object.entries(sub?.spells || {})) if (lvl >= Number(l)) ids.forEach(id => always.add(id));
    for (const id of sc.alwaysPrepared ? sc.alwaysPrepared(lvl, e) : []) always.add(id);

    const cantrips = (e.cantrips || []).filter(id => allowedCantrips.has(id) && Arena.Spells.byId[id]);
    if (nC && cantrips.length !== nC) ctx.errors.push(`${cls.name}: choose ${nC} cantrips (you have ${cantrips.length}).`);
    const prepared = (e.prepared || []).filter(id => allowedSpells.has(id) && !always.has(id) && Arena.Spells.byId[id]);
    if (prepared.length > nP) ctx.errors.push(`${cls.name}: too many prepared spells (${prepared.length} of ${nP}).`);
    else if (prepared.length < nP) ctx.warnings.push(`${cls.name}: you can prepare ${nP - prepared.length} more spell${nP - prepared.length === 1 ? "" : "s"}.`);

    const label = ctx.multiclass ? cls.name : undefined;
    for (const id of [...cantrips, ...always, ...prepared]) {
      if (!Arena.Spells.byId[id]) { ctx.warnings.push(`${Arena.Spells.prettyId(id)} isn't in the SRD spell list, so it has no arena effect.`); continue; }
      ctx.spellActions.push({ spell: id, castWith: { ability }, source: label, classId: cls.id });
    }

    for (const [l, need] of Object.entries(sc.arcanum || {})) {
      if (lvl < need) continue;
      const id = e.arcanum?.[l];
      if (!id) { ctx.errors.push(`${cls.name}: choose a level ${l} Mystic Arcanum spell.`); continue; }
      if (!Arena.Spells.byId[id]) continue;
      ctx.spellActions.push({ spell: id, castWith: { ability }, freeResource: `arcanum${l}`, slotless: true, source: "Mystic Arcanum" });
      ctx.resources[`arcanum${l}`] = 1;
    }

    ctx.casters.push({
      progression: sc.progression, level: lvl, ability, classId: cls.id, className: cls.name,
      cantripCount: nC, preparedCount: nP, maxSpellLevel: maxLvl,
      cantripOptions: [...allowedCantrips], spellOptions: [...allowedSpells], alwaysPrepared: [...always],
      arcanum: sc.arcanum || null
    });
  }

  const slugOf = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  function rarityOf(def, inst) {
    const r = def.rarity || "";
    if (!/\(/.test(r)) return r.replace(/ ?\(.*$/, "").trim() || null;
    const v = def.variants?.find(x => x.id === inst.variant);
    if (v) {
      const part = r.split(/,\s*(?:or\s+)?/).find(p => p.includes(`(${v.id})`) || p.includes(`(${v.name})`));
      if (part) return part.replace(/ ?\(.*$/, "").trim();
    }
    return r.split(/[ ,(]/)[0];
  }

  function resolveSkills(ctx, build, prof) {
    const SK = Arena.Rules.SKILLS, NAME = Arena.Rules.SKILL_NAMES, all = Object.keys(SK);
    const level = {}, sources = {};
    const note = (s, why) => (sources[s] = sources[s] || []).push(why);
    for (const [s, from] of Object.entries(ctx.skillGrants)) { level[s] = 1; from.forEach(w => note(s, w)); }
    const choices = [];

    const order = [...ctx.skillChoices.filter(c => c.kind !== "expertise"), ...ctx.skillChoices.filter(c => c.kind === "expertise")];
    for (const c of order) {
      const pool = (c.from || all).filter(s => SK[s]);
      const options = c.kind === "expertise" ? pool.filter(s => level[s] >= 1) : pool;
      const raw = (build.skills?.[c.key] || []).filter(s => SK[s]);
      const picks = [];
      for (const s of raw) {
        if (!options.includes(s)) { if (c.kind === "expertise" && pool.includes(s)) ctx.errors.push(`${c.label}: you need proficiency in ${NAME[s]} first.`); continue; }
        if (c.kind === "prof" && level[s] >= 1) { ctx.errors.push(`${c.label}: you're already proficient in ${NAME[s]} (${sources[s].join(", ")}); choose another skill.`); continue; }
        if (c.kind === "expertise" && level[s] >= 2) { ctx.errors.push(`${c.label}: you already have Expertise in ${NAME[s]}.`); continue; }
        picks.push(s);
      }
      if (picks.length > c.count) ctx.errors.push(`${c.label}: choose ${c.count} (you have ${picks.length}).`);

      else if (picks.length < c.count) ctx.warnings.push(`${c.label}: choose ${c.count === 1 ? "a skill" : `${c.count} skills`}${picks.length ? ` (${picks.length} chosen)` : ""}.`);
      for (const s of picks.slice(0, c.count)) {
        const up = c.kind === "expertise" || (c.kind === "profOrExpertise" && level[s] >= 1);
        level[s] = up ? 2 : 1;
        note(s, `${c.label}${up ? " (Expertise)" : ""}`);
      }
      choices.push({ ...c, options: c.kind === "expertise" ? pool : options, picks: raw });
    }
    const bonus = {};
    for (const s of all) {
      const v = (level[s] || 0) * prof + (ctx.skillExtra[s] || 0);
      if (v) bonus[s] = v;
    }
    return { prof: Object.fromEntries(Object.entries(level).filter(([, v]) => v)), bonus, sources, choices };
  }

  function toolPool(from) {
    const T = Arena.Tools;
    if (!T) return [];
    if (!from) return T.list.map(x => x.id);
    return [...new Set(from.flatMap(f => T.byId[f] ? [f] : T.choice(f)))];
  }

  function resolveTools(ctx, build) {
    const T = Arena.Tools;
    const have = {};
    if (!T) return { have, choices: [] };
    for (const [id, from] of Object.entries(ctx.toolGrants)) if (T.byId[id]) have[id] = [...from];
    const choices = [];
    for (const c of ctx.toolChoices) {
      const raw = (build.tools?.[c.key] || []).filter(id => c.from.includes(id));
      const picks = [];
      for (const id of raw) {
        if (have[id]) { ctx.errors.push(`${c.label}: you already have ${T.name(id)} (${have[id].join(", ")}); choose another tool.`); continue; }
        picks.push(id);
      }
      if (picks.length > c.count) ctx.errors.push(`${c.label}: choose ${c.count} (you have ${picks.length}).`);
      else if (picks.length < c.count && !c.optional) ctx.warnings.push(`${c.label}: choose ${c.count === 1 ? "a tool" : `${c.count} tools`}${picks.length ? ` (${picks.length} chosen)` : ""}.`);
      for (const id of picks.slice(0, c.count)) have[id] = [c.label];
      choices.push({ ...c, options: c.from, picks: raw });
    }
    return { have, choices };
  }

  function itemLabel(def, inst) {
    const v = def.variants?.find(x => x.id === inst.variant);
    const base = inst.base && !def.base?.fixed ? (Arena.Equipment.weapon(inst.base) || Arena.Equipment.armorById(inst.base))?.name : null;
    if (/, \+1, \+2, or \+3$/.test(def.name) && base) return `${base} ${v ? v.name : ""}`.trim();
    let name = v?.short || def.name;
    if (base) name += ` (${base})`;
    if (v && !v.short) name += /^\+/.test(v.name) ? ` ${v.name}` : ` (${v.name})`;
    if (inst.spell) name += ` (${Arena.Spells.get(inst.spell)?.name || inst.spell})`;
    return name;
  }

  Arena.itemLabel = itemLabel;
  Arena.itemRarity = rarityOf;
  Arena.compileBuild = compileBuild;
  Arena.newBuild = newBuild;
  Arena.normalizeBuild = normalize;
  Arena.pointBuyCost = pointBuyCost;
  Arena.asiLevelsFor = asiLevelsFor;
  Arena.listSpells = listSpells;
})();
