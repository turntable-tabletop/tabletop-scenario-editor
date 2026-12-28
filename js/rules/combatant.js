(function () {
  "use strict";

  let nextId = 1;

  const mod = score => Math.floor((score - 10) / 2);

  const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
  const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma", death: "Death" };

  const SKILLS = {
    acrobatics: "dex", "animal-handling": "wis", arcana: "int", athletics: "str", deception: "cha", history: "int",
    insight: "wis", intimidation: "cha", investigation: "int", medicine: "wis", nature: "int", perception: "wis",
    performance: "cha", persuasion: "cha", religion: "int", "sleight-of-hand": "dex", stealth: "dex", survival: "wis"
  };
  const SKILL_NAMES = Object.fromEntries(Object.keys(SKILLS).map(k => [k, k.split("-").map(w => w === "of" ? w : w[0].toUpperCase() + w.slice(1)).join(" ")]));

  function createCombatant(template, { team, controller, x, y, z = 0 }) {
    const abilities = Object.assign({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, template.abilities);
    const c = {
      id: "c" + nextId++,
      templateId: template.id,
      template,
      name: template.name,
      kind: template.kind || "monster",
      team, controller, x, y,
      size: template.size || 1,
      abilities,
      prof: template.prof ?? 2,
      baseAc: template.ac,
      maxHp: template.hp,
      hp: template.hp,
      tempHp: 0,
      baseSpeed: template.speed ?? 30,
      baseFly: template.fly || 0,
      baseSwim: template.swim || 0,
      hover: !!template.hover,
      z: template.fly ? z : 0,
      saves: template.saves || [],
      resist: template.resist || [],
      immune: template.immune || [],
      vuln: template.vuln || [],
      critOn: template.critOn || 20,
      attacksPerAction: template.attacksPerAction || 1,
      features: (template.features || []).map(id => Arena.Features.get(id)),
      spellcasting: null,
      resources: {},
      effects: [],
      concentration: null,
      deathSaves: { success: 0, fail: 0 },
      dead: false,
      stable: false,
      reactionAvailable: true,
      ward: template.ward ? { name: template.ward.name || "Ward", hp: template.ward.hp, max: template.ward.hp } : null,

      hitDice: template.hitDice ? { die: template.hitDice.die, max: template.hitDice.count, left: template.hitDice.count } : null,
      shieldBonus: template.shieldBonus || 0,
      turn: null
    };

    for (const [k, v] of Object.entries(template.resources || {})) c.resources[k] = { max: v, left: v };

    if (template.spellcasting) {
      const sc = template.spellcasting;
      const abilityMod = mod(abilities[sc.ability]);
      c.spellcasting = {
        ability: sc.ability,
        attack: abilityMod + c.prof + (template.spellAttackBonus || 0),
        dc: 8 + abilityMod + c.prof + (template.spellDcBonus || 0),
        mod: abilityMod,
        slots: {}
      };
      for (const [lvl, n] of Object.entries(sc.slots || {})) c.spellcasting.slots[lvl] = { max: n, left: n };
    }

    const raw = [...(template.actions || []), ...c.features.flatMap(f => f.actions || [])];
    c.actions = raw.map(a => {
      if (typeof a === "string") return Arena.Spells.get(a);
      if (a.spell) {

        const derived = Object.create(Arena.Spells.get(a.spell));
        if (a.castWith) derived.castWith = a.castWith;
        if (a.freeResource) derived.freeResource = a.freeResource;
        if (a.source) derived.sourceLabel = a.source;
        if (a.slotless) derived.slotless = true;
        if (a.selfOnly) derived.target = { type: "self" };
        if (a.noConcentration) derived.noConcentration = true;
        if (a.classId) derived.classId = a.classId;
        if (a.castLevel) derived.castLevel = a.castLevel;
        if (a.freeCost !== undefined) derived.freeCost = a.freeCost;
        if (a.actionCost) derived.cost = a.actionCost;
        if (a.label) derived.name = a.label;
        if (a.itemUid) derived.itemUid = a.itemUid;
        if (a.resource) derived.resource = a.resource;
        if (a.override) Object.assign(derived, a.override);
        if (a.source && !a.classId) derived.sourceLabel = a.source;
        return derived;
      }
      return a;
    });

    c.actions.push(...Arena.Actions.standard().filter(a => (!a.heroOnly || c.kind === "hero") && !(a.replacedBy && c.actions.some(x => x.id === a.replacedBy))));
    return c;
  }

  const abilityMod = (c, ab) => mod(c.abilities[ab]);

  const skillProficient = (c, skill) => !!c.template.skillProf?.[skill];

  function checkBonus(c, ability, skill = null) {
    const t = c.template;
    let b = abilityMod(c, ability) + (t.checkBonus || 0);
    if (skill) b += t.skillBonus?.[skill] || 0;
    if (!(skill && t.skillProf?.[skill])) b += t.halfProf || 0;

    if (skill && c.form?.skills?.[skill] != null) b = Math.max(b, c.form.skills[skill]);
    return b;
  }

  const saveBonus = (c, ab) => Math.max(abilityMod(c, ab) + (c.saves.includes(ab) ? c.prof : 0) + (c.template?.saveBonusAll || 0), c.form?.saves?.[ab] ?? -99);

  const effectDefs = c => {
    const out = c.effects.map(e => ({ def: Arena.Effects.def(e.key), effect: e }))
      .filter(({ def, effect }) => !def.condition || !auraImmune(c, def.conditionKey || effect.key));

    return out.some(x => x.effect.spell) && inAntimagic(c) ? out.filter(x => !x.effect.spell) : out;
  };

  function inAntimagic(c) {
    const b = c._battle;
    return !!b?.zones?.some(z => z.antimagic) && b.inAntimagic(c);
  }

  let auraDepth = 0;
  function auraImmune(c, key) {
    const b = c._battle;
    if (!b || auraDepth) return false;
    auraDepth++;
    try {
      for (const ally of b.combatants) {
        if (ally.dead || ally.team !== c.team || ally.hp <= 0) continue;
        for (const f of ally.features) if (f.allyConditionImmune?.(c, ally).includes(key)) return true;
      }
      return false;
    } finally { auraDepth--; }
  }
  const hasEffect = (c, k) => c.effects.some(e => e.key === k);

  const val = (v, c, e) => typeof v === "function" ? v(c, e) : v;

  function ac(c) {
    const fromEffects = effectDefs(c).reduce((sum, { def, effect }) => sum + (val(def.acBonus, c, effect) || 0), 0);

    const aura = c.effects.some(e => e.key === "halfCover") ? 0 : Math.max(0, ...auraSources(c, "allyAcBonus").map(({ owner, ally }) => owner.allyAcBonus(c, ally) || 0));

    const floor = Math.max(0, ...effectDefs(c).map(({ def, effect }) => val(def.acFloor, c, effect) || 0));
    return Math.max(floor, c.baseAc + fromEffects + aura);
  }

  function grantedCover(c) {
    const fromEffects = Math.max(0, ...effectDefs(c).map(({ def, effect }) => val(def.cover, c, effect) || 0));
    const aura = auraSources(c, "allyAcBonus").some(({ owner, ally }) => (owner.allyAcBonus(c, ally) || 0) >= 2) ? 2 : 0;
    return Math.max(fromEffects, aura);
  }

  function reachBonus(c) {
    return effectDefs(c).reduce((s, { def, effect }) => s + (val(def.reachBonus, c, effect) || 0), 0);
  }

  function speedChange(c) {
    const list = effectDefs(c);

    if (list.some(x => val(x.def.speedZero, c, x.effect))) return { zero: true, change: 0, cap: 0 };
    const penalty = Math.max(0, ...list.map(x => val(x.def.speedPenalty, c, x.effect) || 0));
    const bonus = list.reduce((s, x) => s + (val(x.def.speedBonus, c, x.effect) || 0), 0)
      - list.reduce((s, x) => s + (val(x.def.speedReduction, c, x.effect) || 0), 0);

    const cap = Math.min(overloaded(c) ? 5 : Infinity, ...list.map(x => val(x.def.speedCap, c, x.effect) ?? Infinity));
    return { zero: false, change: bonus - penalty, cap };
  }

  function walkSpeed(c) {
    const { zero, change, cap } = speedChange(c);

    const walkCap = Math.min(...effectDefs(c).map(x => val(x.def.walkCap, c, x.effect) ?? Infinity));
    return zero ? 0 : Math.min(cap, walkCap, Math.max(0, c.baseSpeed + change));
  }

  function baseFlySpeed(c) {
    return Math.max(c.baseFly || 0, ...effectDefs(c).map(({ def, effect }) => val(def.flySpeed, c, effect) || 0));
  }

  const canFly = c => baseFlySpeed(c) > 0;

  function flySpeed(c) {
    const base = baseFlySpeed(c);
    if (!base) return 0;
    const { zero, change, cap } = speedChange(c);
    return zero ? 0 : Math.min(cap, Math.max(0, base + change));
  }

  function swimSpeed(c) {
    const base = Math.max(c.baseSwim || 0, ...effectDefs(c).map(({ def, effect }) => val(def.swimSpeed, c, effect) || 0),
      ...(c.features || []).map(f => (typeof f.swimSpeed === "function" ? f.swimSpeed(c) : f.swimSpeed) || 0));
    if (!base) return 0;
    const { zero, change, cap } = speedChange(c);
    return zero ? 0 : Math.min(cap, Math.max(0, base + change));
  }

  const levitation = c => c.effects?.find(e => Arena.Effects.def(e.key).levitates) || null;

  const climbing = c => {

    if (effectDefs(c).some(x => x.def.noClimb)) return false;

    const all = [...(c.effects || []).map(e => Arena.Effects.def(e.key)?.climbs), ...(c.features || []).map(f => typeof f.climbs === "function" ? f.climbs(c) : f.climbs),
      c.template?.climb > 0 ? "walls" : null].filter(Boolean);
    return all.includes(true) ? true : all.length ? "walls" : false;
  };

  const canRise = c => flySpeed(c) > 0 || !!levitation(c)?.data?.self || climbing(c);

  const canHover = c => canFly(c) && (!!c.hover || effectDefs(c).some(({ def, effect }) => val(def.hover, c, effect)));

  function speed(c) { return Math.max(walkSpeed(c), flySpeed(c), swimSpeed(c)); }

  function zoneLists(c, field) {
    const b = c._battle;
    if (!b?.zones?.length) return [];
    return b.zones.filter(z => z[field] && b.inZone(z, c)).flatMap(z => z[field](c, b, z) || []);
  }

  function resistances(c) {
    const list = [...c.resist, ...zoneLists(c, "resist")];
    for (const { def, effect } of effectDefs(c)) if (def.resist) list.push(...val(def.resist, c, effect));
    for (const { owner, ally } of auraSources(c, "allyResist")) list.push(...owner.allyResist(c, ally));

    for (const f of c.features || []) if (f.resistWhen) list.push(...(f.resistWhen(c) || []));
    return list;
  }
  function immunities(c) {
    const list = [...c.immune, ...zoneLists(c, "immune")];
    for (const { def, effect } of effectDefs(c)) if (def.immune) list.push(...val(def.immune, c, effect));
    return list;
  }

  const vulnerabilities = c => [...c.vuln, ...zoneLists(c, "vuln")];

  const SIZE_WORDS = ["tiny", "small", "medium", "large", "huge", "gargantuan"];
  function sizeRank(c) {

    const w = SIZE_WORDS.indexOf(String(c.sizeWord || String(c.template?.type || "").split(" ")[0]).toLowerCase());
    const bySquares = { 1: 2, 2: 3, 3: 4, 4: 5 }[c.size || 1] ?? 2;

    return w >= 0 && !(bySquares > Math.max(w, 2)) ? w : bySquares;
  }

  const CARRY_MULT = [0.5, 1, 1, 2, 4, 8];
  function carryCapacity(c) {
    const pb = (c.features || []).some(f => (f.id || f) === "powerful-build");
    return (c.abilities?.str || 0) * 15 * CARRY_MULT[Math.min(5, sizeRank(c) + (pb ? 1 : 0))] + (c.template?.carryBonus || 0);
  }

  const overloaded = c => c.kind === "hero" && !c.template?.ignoresOverload && (c.template?.carried || 0) > carryCapacity(c);

  const exhaustionLevel = c => c.effects.find(e => e.key === "exhaustion")?.data.level || 0;

  function conditionImmune(c, key) {
    if ((c.template.conditionImmune || []).includes(key)) return true;
    if (zoneLists(c, "conditionImmune").includes(key)) return true;
    for (const { owner, effect } of hookSources(c)) {
      const list = val(owner.conditionImmune, c, effect);
      if (list && list.includes(key)) return true;
    }
    for (const { owner, ally } of auraSources(c, "allyConditionImmune")) if (owner.allyConditionImmune(c, ally).includes(key)) return true;
    return false;
  }

  function auraSources(c, hook) {
    const b = c._battle;
    if (!b) return [];
    const out = [];
    for (const ally of b.combatants) {
      if (ally.dead || ally.team !== c.team || ally.hp <= 0) continue;
      for (const { owner, effect } of hookSources(ally)) if (owner[hook]) out.push({ owner, effect, ally });
    }
    return out;
  }

  const classLevel = (c, classId) => c.template.classLevels ? (c.template.classLevels[classId] || 0) : (c.template.level || 1);

  function casting(c, action) {
    const ab = action?.castWith?.ability;
    if (ab) {
      const m = mod(c.abilities[ab]);

      return { ability: ab, mod: action.castWith.mod ?? m, attack: action.castWith.attack ?? m + c.prof + (c.template.spellAttackBonus || 0), dc: action.castWith.dc ?? 8 + m + c.prof + (c.template.spellDcBonus || 0) };
    }
    return c.spellcasting || { ability: "int", mod: 0, attack: c.prof, dc: 8 + c.prof };
  }

  const charLevel = c => c.template.level || 1;

  const isDown = c => c.hp <= 0;
  const isAlive = c => !c.dead;
  const isActive = c => !c.dead && c.hp > 0;

  const cannotHeal = c => effectDefs(c).some(x => val(x.def.noHealing, c, x.effect)) || (c.features || []).some(f => f.noHealing) ||
    !!c._battle?.combatants.some(o => o !== c && !o.dead && o.hp > 0 && (o.features || []).some(f => f.suppressesHealing && c._battle.distance(o, c) <= f.suppressesHealing));
  const isIncapacitated = c => !isActive(c) || effectDefs(c).some(x => x.def.incapacitated);
  const canReact = c => !isIncapacitated(c) && c.reactionAvailable && !c._timeFrozen && !effectDefs(c).some(x => x.def.noReactions);
  const isBloodied = c => c.hp > 0 && c.hp <= c.maxHp / 2;

  const isRemoved = c => effectDefs(c).some(x => x.def.untargetable);

  const pocketOf = c => { for (const { def, effect } of effectDefs(c)) if (def.pocket) return def.pocket(effect); return null; };

  const sleepless = c => !!c.template?.noSleep || (c.immune || []).includes("exhaustion") || c.features.some(f => f.noMagicSleep) || conditionImmune(c, "exhaustion");

  const seesInvisible = (c, d) => {
    const within = v => v === true || (typeof v === "number" && v > 0 && (d === undefined || d <= v));
    return effectDefs(c).some(x => within(typeof x.def.seesInvisible === "function" ? x.def.seesInvisible(c, x.effect) : x.def.seesInvisible))
      || c.features.some(f => within(typeof f.seesInvisible === "function" ? f.seesInvisible(c) : f.seesInvisible));
  };

  function hookSources(c) {
    return [

      ...(inAntimagic(c) ? c.features.filter(f => !String(f.id || "").startsWith("item-")) : c.features).map(f => ({ owner: f, effect: null })),
      ...effectDefs(c).map(({ def, effect }) => ({ owner: def, effect }))
    ];
  }

  const signed = n => (n >= 0 ? "+" : "−") + Math.abs(n);

  function lowestSlot(c, level) {
    if (!c.spellcasting) return null;
    for (let l = level; l <= 9; l++) if (c.spellcasting.slots[l]?.left > 0) return l;
    return null;
  }

  Arena.Rules = {
    reachBonus, sizeRank, carryCapacity, overloaded, ABILITIES, ABILITY_NAMES, SKILLS, SKILL_NAMES, skillProficient, checkBonus, auraSources, mod, abilityMod, saveBonus, ac, grantedCover, speed, walkSpeed, flySpeed, swimSpeed, canFly, canHover, levitation, climbing, canRise, hasEffect, casting, charLevel,
    resistances, immunities, vulnerabilities, conditionImmune, exhaustionLevel, classLevel, val,
    isDown, isAlive, isActive, isIncapacitated, isRemoved, pocketOf, sleepless, seesInvisible, canReact, isBloodied, hookSources, signed, lowestSlot, cannotHeal, effectDefs
  };

  function rebuildCombatant(c, build) {
    const { template } = Arena.compileBuild(build);
    template.id = c.template.id;
    template.name = c.template.name;
    const f = createCombatant(template, { team: c.team, controller: c.controller, x: c.x, y: c.y });
    for (const k of ["template", "abilities", "prof", "baseAc", "baseSpeed", "baseFly", "baseSwim", "hover", "saves", "resist", "immune", "vuln", "critOn", "attacksPerAction", "features", "actions", "shieldBonus"]) c[k] = f[k];
    c.maxHp = f.maxHp;
    c.hp = Math.min(c.hp, c.maxHp);
    const old = c.resources;
    c.resources = Object.fromEntries(Object.entries(f.resources).map(([k, r]) => [k, old[k] ? { max: r.max, left: Math.min(r.max, old[k].left) } : r]));
    if (f.spellcasting) {
      const slots = c.spellcasting?.slots || {};
      f.spellcasting.slots = Object.fromEntries(Object.entries(f.spellcasting.slots).map(([l, s]) => [l, slots[l] ? { max: Math.max(s.max, slots[l].max), left: slots[l].left } : s]));
      for (const [l, s] of Object.entries(slots)) if (!f.spellcasting.slots[l]) f.spellcasting.slots[l] = s;
    }
    c.spellcasting = f.spellcasting;
    c._battle?.changed();
    return c;
  }

  Arena.createCombatant = createCombatant;
  Arena.rebuildCombatant = rebuildCombatant;
})();
