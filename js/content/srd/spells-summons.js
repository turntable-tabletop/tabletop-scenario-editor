/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const G = () => Arena.Geometry;
  const W = o => Arena.Actions.weapon(o);
  const { saveSpell, base, inRange } = Arena.Spells.builders;
  const cap = s => s[0].toUpperCase() + s.slice(1);

  function spotNear(battle, point, size = 1) {
    for (let r = 0; r <= 6; r++) for (const p of Arena.Geometry.ring(point.x, point.y, r)) {
      if (battle.canStandAt({ size, id: "_" }, p.x, p.y)) return p;
    }
    return null;
  }

  function summon(battle, owner, template, point, { label = template.name, link = true, ends = null } = {}) {
    const spot = spotNear(battle, point, template.size || 1);
    if (!spot) { battle.log(`There's no room for the ${label}.`, { actor: owner }); return null; }
    const c = Arena.createCombatant(template, { team: owner.team, controller: owner.controller, x: spot.x, y: spot.y });
    c.name = `${owner.name}'s ${label}`;
    battle.addCombatant(c, { companionOf: owner });
    const e = battle.addEffect(c, "summoned", { source: owner, ends });
    if (link && owner.concentration) owner.concentration.links.push({ target: c, effect: e });
    battle.log(`${c.name} appears.`, { actor: owner });
    return c;
  }

  const summonsOf = (battle, owner, kind) => battle.combatants.filter(c => !c.dead && c.companionOf === owner.id && (!kind || c.template.summonKind === kind));

  Arena.Summons = { summon, spotNear, summonsOf, summonSpell };

  Arena.Effects.add({
    summoned: {
      name: "Summoned", tone: "good",
      text: "Called by a spell: it vanishes when the spell ends or it drops to 0 hit points.",
      onRemove(battle, c) { if (!c.dead) battle.kill(c, `${c.name} vanishes.`); }
    },
    commandsSummons: {
      name: "Commands summoned creatures", tone: "good",
      text: "A Bonus Action commands the creatures this spell created; without a command they only Dodge.",
      grantsActions: (e) => [{
        id: "command-" + e.data.kind, name: `Command ${e.data.label}`, cost: "bonus", tags: ["feature"], target: { type: "none" },
        text: `Your ${e.data.label.toLowerCase()} act this round (right after you).`,
        usable: (b, a) => summonsOf(b, a, e.data.kind).length ? true : "None left",
        async run(battle, actor) {
          for (const c of summonsOf(battle, actor, e.data.kind)) c._commanded = true;
          battle.log(`${actor.name} commands the ${e.data.label.toLowerCase()}.`, { actor });
        },
        estimate(b, a) {
          const mine = summonsOf(b, a, e.data.kind).filter(c => !c._commanded);
          return mine.filter(c => b.enemiesOf(c).some(x => R().isActive(x) && b.distance(c, x) <= R().speed(c) + 5)).length * 5;
        }
      }]
    },
    arcaneHand: {
      name: "Arcane Hand", tone: "good",
      text: "A Bonus Action moves the hand up to 60 feet and makes it punch, push, grab or shield you. The hand is an object (AC 20, Hit Points equal to your Hit Point maximum): when it's destroyed, the spell ends.",
      grantsActions: (e) => handActions(e),
      onRemove(battle, c, e) {
        if (e.data.obj) Arena.Objects.removeSpellObject(battle, e.data.obj);
        const z = battle.zones.find(x => x.id === e.data.zoneId);
        if (z) battle.removeZone(z);
      }
    },
    handGrasp: {
      name: "Grasped", tone: "bad", speedZero: true, condition: true, conditionKey: "grappled",
      text: "Held by an Arcane Hand: Speed 0. The caster can crush it as a Bonus Action. Escape with a Strength (Athletics) or Dexterity (Acrobatics) check.",
      attackerMods() {}
    },
    helped: {
      name: "Distracted", tone: "bad",
      text: "Someone took the Help action against it: the next attack roll one of the helper's allies makes against it has Advantage.",

      targetMods(ctx, e) { if (ctx.attacker.team === e.data.team && ctx.attacker.id !== e.sourceId) { ctx.adv("Help"); ctx.consume(e); } }
    }
  });

  const spirit = (o) => ({ kind: "monster", alwaysCommanded: true, prof: o.prof, saves: [], color: "#7E6BA8", ...o });

  function giantInsect(owner, L, form) {
    const c = R().casting(owner, Arena.Spells.byId["giant-insect"]);
    const actions = [W({ name: "Poison Jab", bonus: c.attack, damage: `1d6+${3 + L}`, type: "piercing", reach: 10, extraDamage: [{ expr: "1d4", type: "poison" }], text: "Plus 1d4 Poison damage." })];
    if (form === "spider") actions.push(W({
      name: "Web Bolt", bonus: c.attack, damage: `1d10+${3 + L}`, type: "bludgeoning", range: [60, 60], text: "The target's Speed is 0 until the start of the insect's next turn.",
      onHit: async (b, ins, t) => b.addEffect(t, "rooted", { source: ins, ends: { id: ins.id, at: "start" } })
    }));
    if (form === "centipede") actions.push(saveSpell({
      id: "venomous-spew", name: "Venomous Spew", level: 0, cost: "bonus", range: 10, ability: "con", isSpell: false,
      castWith: { ability: c.ability, dc: c.dc }, condition: { key: "poisoned", ends: "startOfNextTurn" }, conditionValue: 4,
      text: "Bonus Action: a creature within 10 ft makes a Constitution save or is Poisoned until the start of the centipede's next turn."
    }));
    return spirit({
      id: "giant-insect-" + form, name: `Giant ${cap(form)}`, type: "Large Beast", size: 2, summonKind: "insect",

      ac: 11 + L, hp: 30 + 10 * (L - 4), speed: 40, climb: 40, fly: form === "wasp" ? 40 : 0, prof: owner.prof, features: ["monster-spider-climb"],
      abilities: { str: 17, dex: 13, con: 15, int: 4, wis: 14, cha: 3 }, attacksPerAction: Math.floor(L / 2), actions
    });
  }

  function draconicSpirit(owner, L, type) {
    const c = R().casting(owner, Arena.Spells.byId["summon-dragon"]);

    const breath = saveSpell({
      id: "draconic-breath", name: "Breath Weapon", level: 0, cost: "free", ability: "dex", damage: "2d6", type, half: true, isSpell: false,
      castWith: { ability: c.ability, dc: c.dc }, area: { shape: "cone", size: 30 },
      text: `Part of its Multiattack, once per turn: 30-foot cone, Dexterity save, 2d6 ${type} damage, half on a success.`
    });
    const run = breath.run;
    breath.usable = (b, a) => a.turn?.used?.dragonBreath ? "Already used this turn" : a.turn && a.turn.actionsLeft < 1 && !a.turn.attackActionUsed ? "Part of the Attack action" : true;
    breath.run = async function (b, a, sel) { if (a.turn) a.turn.used.dragonBreath = true; return run.call(this, b, a, sel); };
    return spirit({
      id: "draconic-spirit", name: `Draconic Spirit (${type})`, type: "Large Dragon", size: 2, summonKind: "dragon",
      ac: 14 + L, hp: 50 + 10 * (L - 5), speed: 30, fly: 60, swim: 30, prof: owner.prof,
      abilities: { str: 19, dex: 14, con: 17, int: 10, wis: 14, cha: 14 }, resist: ["acid", "cold", "fire", "lightning", "poison"], conditionImmune: ["charmed", "frightened", "poisoned"],
      attacksPerAction: Math.floor(L / 2),
      actions: [W({ name: "Rend", bonus: c.attack, damage: `1d6+${4 + L}`, type: "piercing", reach: 10 }), breath],
    });
  }

  const STEED = { celestial: "radiant", fey: "psychic", fiend: "necrotic" };
  function otherworldlySteed(owner, L, kind) {
    const c = R().casting(owner, Arena.Spells.byId["find-steed"]);
    const trick = {
      celestial: {
        id: "steed-healing-touch", name: "Healing Touch", cost: "bonus", resource: "steedTrick", tags: ["feature", "heal"], target: { type: "creature", who: "ally", range: 5 },
        text: `A creature within 5 ft regains 2d8 + ${L} hit points (once per Long Rest).`,
        validTarget: (b, a, t) => t.hp >= t.maxHp ? "Unhurt" : b.distance(a, t) <= 5 ? true : "Out of reach",
        async run(battle, actor, sel) { battle.heal(sel.targets[0], D().roll(`2d8+${L}`).total, "Healing Touch"); },
        estimate: (b, a, sel) => sel.targets[0].hp <= 0 ? 25 : R().isBloodied(sel.targets[0]) ? 9 : 0
      },
      fiend: saveSpell({
        id: "steed-fell-glare", name: "Fell Glare", level: 0, cost: "bonus", range: 60, ability: "wis", isSpell: false, resource: "steedTrick",
        castWith: { ability: c.ability, dc: c.dc }, condition: { key: "frightened", ends: "endOfNextTurn" }, conditionValue: 5,
        text: "A creature within 60 ft makes a Wisdom save or is Frightened until the end of the steed's next turn (once per Long Rest)."
      }),
      fey: null
    }[kind];
    return spirit({
      id: "otherworldly-steed", name: `Otherworldly Steed (${cap(kind)})`, type: `Large ${cap(kind)}`, size: 2, summonKind: "steed",
      ac: 10 + L, hp: 5 + 10 * L, speed: 60, fly: L >= 4 ? 60 : 0, prof: owner.prof,
      abilities: { str: 18, dex: 12, con: 14, int: 6, wis: 12, cha: 8 }, resources: trick ? { steedTrick: 1 } : {},
      actions: [W({ name: "Otherworldly Slam", bonus: c.attack, damage: `1d8+${L}`, type: STEED[kind] }), ...(trick ? [trick] : [])],

      trainedMount: true,
      notes: "Rideable: mount it with the Mount button (half your Speed) and it becomes a controlled mount. Fey Step and Life Bond aren't simulated."
    });
  }

  function slamDamage(owner, L, size) {
    const up = L - 5, mod = Math.max(0, R().casting(owner, Arena.Spells.byId["animate-objects"]).mod || 0);
    return { 1: `${1 + up}d4+3`, 2: `${2 + up}d6+${3 + mod}`, 3: `${2 + up}d12+${3 + mod}` }[size];
  }
  function animatedObject(owner, L, size) {
    const c = R().casting(owner, Arena.Spells.byId["animate-objects"]);
    const dmg = slamDamage(owner, L, size);
    return {
      id: "animated-object", name: "Animated Object", kind: "monster", type: `${size === 1 ? "Medium" : size === 2 ? "Large" : "Huge"} Construct`, size, summonKind: "objects",
      ac: 15, hp: { 1: 10, 2: 20, 3: 40 }[size], speed: 30, prof: owner.prof, saves: [], color: "#7C8590",
      abilities: { str: 16, dex: 10, con: 10, int: 3, wis: 3, cha: 1 }, immune: ["poison", "psychic"], conditionImmune: ["charmed", "exhaustion", "frightened", "paralyzed", "poisoned"],
      actions: [W({ name: "Slam", bonus: c.attack, damage: dmg, type: "force" })]
    };
  }

  function animateMixes(actor) {
    const n = Math.max(1, castOf(actor, "animate-objects").mod);
    const mix = (id, label, size, cost) => {
      const big = Math.floor(n / cost), sizes = [...Array(big).fill(size), ...Array(n - big * cost).fill(1)];
      return { id, label: `${label}: ${sizes.map(s => ({ 1: "Medium", 2: "Large", 3: "Huge" })[s]).join(", ")}`, sizes };
    };
    return [mix("medium", "Medium objects", 1, 1), ...(n >= 2 ? [mix("large", "Large objects", 2, 2)] : []), ...(n >= 3 ? [mix("huge", "Huge objects", 3, 3)] : [])];
  }

  function animateDamage(actor, slot, mix) {
    return mix.sizes.reduce((s, size) => s + hitAvg(slamDamage(actor, slot, size), 1), 0);
  }

  const FAMILIAR_FORMS = ["bat", "cat", "frog", "hawk", "lizard", "octopus", "owl", "rat", "raven", "spider", "weasel"];
  const FAMILIAR_TYPES = ["celestial", "fey", "fiend"];
  const hasF = (c, id) => c.features.some(f => f.id === id);
  const crZero = m => String(m.cr ?? "") === "0";
  const Familiar = {
    FORMS: FAMILIAR_FORMS, TYPES: FAMILIAR_TYPES,

    forms() {
      const all = (Arena.Monsters || []).filter(m => /\bbeast\b/i.test(m.type || "") && !/swarm/i.test(m.type || "") && crZero(m) && !m.familiar);
      const named = FAMILIAR_FORMS.map(id => all.find(m => m.id === id)).filter(Boolean);
      return [...named, ...all.filter(m => !named.includes(m)).sort((x, y) => x.name.localeCompare(y.name))];
    },

    of: (battle, owner) => battle.combatants.find(c => !c.dead && c.companionOf === owner.id && c.template.familiar),

    deliverer(battle, owner, from = owner) {
      const f = Familiar.of(battle, owner);
      return f && !f.template.battleFamiliar && R().isActive(f) && R().canReact(f) && !R().isRemoved(f) && battle.distance(from, f) <= 100 ? f : null;
    },

    casting(owner) {
      const ab = owner.template.familiarAbility;
      return ab ? R().casting(owner, { castWith: { ability: ab } }) : R().casting(owner, Arena.Spells.byId["find-familiar"]);
    },

    hooks: owner => owner.features.filter(f => f.familiar).map(f => f.familiar),

    perks(owner) {
      const imbue = owner.template.familiarImbue || {}, hooks = Familiar.hooks(owner);
      return {
        resist: [imbue.elemental, imbue.otherworldly].filter(Boolean),
        features: hooks.flatMap(h => h.features?.(owner) || []),
        actions: hooks.flatMap(h => h.actions?.(owner) || [])
      };
    },

    bonusHp: owner => Familiar.hooks(owner).reduce((n, h) => n + (h.hpPerLevel || 0), 0) * R().charLevel(owner),

    template(owner, choice, opts = {}) {
      const [formId, type0] = String(choice || "owl").split(":");
      const m = Familiar.forms().find(x => x.id === formId) || (Arena.Monsters || []).find(x => x.id === "owl");
      const type = opts.type || (FAMILIAR_TYPES.includes(type0) ? type0 : "fey");
      const sizeWord = (m.type || "Tiny").split(" ")[0];
      const extra = Familiar.bonusHp(owner);
      const p = Familiar.perks(owner);
      return {
        ...m, id: "find-familiar-" + m.id, type: `${sizeWord} ${cap(type)}`, creatureType: type, summonKind: "familiar", familiar: true, findFamiliar: true,
        ownInitiative: true, alwaysCommanded: true, color: "#7E6BA8",
        hp: m.hp + extra,
        resist: [...new Set([...(m.resist || []), ...p.resist])],
        features: [...(m.features || []), ...p.features],
        actions: [familiarHelp(), ...p.actions],
        notes: "A familiar can't attack. It can deliver its caster's touch spells with its Reaction."
      };
    },

    soothing(battle, healer) {
      return battle.combatants.some(f => {
        if (f.dead || !f.template.familiar || !f.companionOf) return false;
        const owner = battle.byId(f.companionOf);
        return owner && !owner.dead && Familiar.hooks(owner).some(h => h.soothing) && !battle.hostile(owner, healer) && battle.distance(owner, f) <= 120 && battle.distance(f, healer) <= 5;
      });
    },

    summonFor(battle, owner, template) {
      const old = Familiar.of(battle, owner);
      if (old) battle.kill(old, `${old.name} fades as a new familiar takes its place.`);
      return summon(battle, owner, template, owner, { label: template.name, link: false });
    }
  };
  Arena.Familiar = Familiar;

  function familiarHelp() {
    return {
      id: "familiar-help", name: "Help", cost: "action", tags: ["feature"], target: { type: "creature", who: "enemy", range: 5 },
      text: "Distract an enemy within 5 ft: the next attack roll an ally makes against it has Advantage.",
      validTarget: (b, a, t) => b.distance(a, t) <= 5 ? true : "Out of reach",
      async run(battle, actor, sel) { battle.addEffect(sel.targets[0], "helped", { source: actor, ends: { id: actor.id, at: "start" }, data: { team: actor.team } }); battle.log(`${actor.name} distracts ${sel.targets[0].name}.`, { actor }); },
      estimate: (b, a, sel) => b.alliesOf(a).some(x => x.companionOf !== a.companionOf && R().isActive(x) && b.distance(x, sel.targets[0]) <= 10) ? 3 : 0
    };
  }

  function handSpot(battle, t, d) {
    const g = battle.grid, ts = t.size || 1;
    let best = null, bs = Infinity;
    for (let y = t.y - 2; y <= t.y + ts; y++) for (let x = t.x - 2; x <= t.x + ts; x++) {
      const cells = G().footprint(x, y, 2);
      if (cells.some(c => !g.inBounds(c.x, c.y) || g.isWall(c.x, c.y) || G().covers(t, c.x, c.y))) continue;
      if (G().distanceFt({ x, y, size: 2 }, t) > 5) continue;
      const score = (cells.some(c => battle.creatureAt(c.x, c.y)) ? 1000 : 0) + G().distanceFt({ x, y, size: 2 }, { x: d.pos.x, y: d.pos.y, size: 2 });
      if (score < bs) { bs = score; best = { x, y }; }
    }
    return best || { x: t.x, y: t.y };
  }

  function placeHand(battle, d, pos, interpose = false) {
    d.pos = { x: pos.x, y: pos.y };
    d.interpose = interpose;
    const cells = G().footprint(pos.x, pos.y, 2).filter(c => battle.grid.inBounds(c.x, c.y));
    if (d.obj) Arena.Objects.moveSpellObject(battle, d.obj, cells);
    const z = battle.zones.find(x => x.id === d.zoneId);
    if (z) { z.cells = cells; z.slows = interpose; z.cover = interpose ? 2 : 0; }
    battle.changed();
  }
  function handActions(e) {
    const d = e.data;
    const near = (b, t) => b.distance({ x: d.pos.x, y: d.pos.y, size: 2 }, t) <= 65;
    const held = b => b.combatants.find(c => !c.dead && c.effects.some(x => x.key === "handGrasp" && x.sourceId === e.sourceId));
    return [
      {
        id: "hand-fist", name: "Arcane Hand: Clenched Fist", cost: "bonus", tags: ["spell-sustain", "melee"],
        target: { type: "creature", who: "enemy", range: 300 }, damageType: "force", attackMode: "melee",
        attackBonus: () => d.attack, damageExpr: () => d.fist,
        text: `Move the hand and strike: melee spell attack, ${d.fist} Force damage.`,
        validTarget: (b, a, t) => near(b, t) ? true : "Too far from the hand",
        async run(battle, actor, sel) { await handFist(battle, actor, sel.targets[0], d); },
        estimate(b, a, sel) { return b.previewAttack(a, sel.targets[0], this).expectedDamage; }
      },
      {
        id: "hand-grasp", name: "Arcane Hand: Grasping Hand", cost: "bonus", tags: ["spell-sustain"],
        target: { type: "creature", who: "enemy", range: 300 },
        text: `Move the hand and grab a Huge or smaller creature (Dexterity save, DC ${d.dc}); while it holds one, this crushes it for ${d.crush} Bludgeoning damage instead.`,
        validTarget(b, a, t) { const h = held(b); if (h && h !== t) return "The hand holds someone else"; if (t.size > 3) return "Too big"; return near(b, t) ? true : "Too far from the hand"; },
        async run(battle, actor, sel) { await handGrasp(battle, actor, sel.targets[0], d); },
        estimate: (b, a, sel) => held(b) === sel.targets[0] ? D().average(d.crush) : b.failChance(sel.targets[0], "dex", d.dc, "grappled", a) * 6
      },
      {
        id: "hand-push", name: "Arcane Hand: Forceful Hand", cost: "bonus", tags: ["spell-sustain"],
        target: { type: "creature", who: "enemy", range: 300 },
        text: `Move the hand and shove a creature (Strength save, DC ${d.dc}): pushed ${d.push} feet away from you.`,
        validTarget: (b, a, t) => near(b, t) ? true : "Too far from the hand",
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          placeHand(battle, d, handSpot(battle, t, d));
          const s = await battle.savingThrow(t, "str", d.dc, { label: "Forceful Hand", by: actor });
          if (!s.success) { await battle.push(actor, t, d.push); placeHand(battle, d, handSpot(battle, t, d)); }
        },
        estimate: () => 0
      },
      {

        id: "hand-interpose", name: "Arcane Hand: Interposing Hand", cost: "bonus", tags: ["spell-sustain"],
        target: { type: "point", range: 300 },
        text: "Move the hand to a spot up to 60 feet away: it gives you Half Cover against attacks and other effects that come from its space or pass through it, and its space is Difficult Terrain for your enemies.",
        validPoint(b, a, p) {
          const cells = G().footprint(p.x, p.y, 2);
          if (cells.some(c => !b.grid.inBounds(c.x, c.y) || b.grid.isWall(c.x, c.y))) return "The hand doesn't fit there";
          return G().distanceFt({ x: p.x, y: p.y, size: 2 }, { x: d.pos.x, y: d.pos.y, size: 2 }) <= 60 ? true : "More than 60 feet from the hand";
        },
        async run(battle, actor, sel) {
          placeHand(battle, d, sel.point, true);
          battle.log(`${actor.name}'s Arcane Hand moves to shield ${actor.name}.`, { actor });
        },
        estimate: () => 0
      }
    ];
  }
  async function handFist(battle, actor, t, d) {
    placeHand(battle, d, handSpot(battle, t, d));
    await battle.attack({ attacker: actor, target: t, source: { name: "Clenched Fist", tags: ["spell"] }, mode: "melee", bonus: d.attack, damage: d.fist, damageType: "force", isSpell: true });
  }
  async function handGrasp(battle, actor, t, d) {
    placeHand(battle, d, handSpot(battle, t, d));
    const mine = t.effects.find(x => x.key === "handGrasp" && x.sourceId === actor.id);
    if (mine) {
      const r = D().roll(d.crush);
      await battle.dealDamage(t, r.total, "bludgeoning", { attacker: actor, detail: `Grasping Hand: ${r.text}` });
      return;
    }
    const s = await battle.savingThrow(t, "dex", d.dc, { label: "Grasping Hand", by: actor, against: "grappled" });
    if (s.success) return;
    const e = battle.addEffect(t, "handGrasp", { source: actor, data: { escape: [{ ability: "str", skill: "athletics", dc: d.dc, label: "Escape the hand" }, { ability: "dex", skill: "acrobatics", dc: d.dc, label: "Slip out of the hand" }] } });
    if (e && actor.concentration) actor.concentration.links.push({ target: t, effect: e });
    if (e) battle.log(`The hand grabs ${t.name}.`, { actor });
  }

  function summonSpell(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: o.concentration !== false, text: o.text }),
      tags: ["spell", "summon", ...(o.concentration !== false ? ["concentration"] : [])],
      target: { type: "point", range: o.range },
      summary: () => o.summary,
      validPoint(battle, actor, p, from = actor) {
        if (battle.grid.isWall(p.x, p.y)) return "That's a wall";
        return inRange(battle, actor, { x: p.x, y: p.y, z: 0, size: 1 }, o.range, from);
      },

      candidatePoints: (battle, actor) => [...battle.enemiesOf(actor).filter(R().isActive).map(t => ({ x: t.x, y: t.y })), { x: actor.x, y: actor.y }],
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || o.level;
        const choice = o.choose ? await battle.ask(actor, { title: o.name, text: o.choose.title, options: o.choose.options(battle, actor).map((x, i) => ({ ...x, primary: x.id === o.choose.ai(battle, actor) || (i === 0 && !o.choose.ai) })), ai: () => o.choose.ai(battle, actor) }) : null;

        const conc = o.concentration !== false && !this.noConcentration;
        if (conc) { battle.endConcentration(actor, `switching to ${o.name}`); battle.startConcentration(actor, o.name, []); }
        else if (o.concentration === false) for (const old of summonsOf(battle, actor, o.kind)) battle.kill(old, `${old.name} vanishes.`);
        battle.log(`${actor.name} casts ${o.name}.`, { actor });
        const made = [];
        for (const tpl of o.make(actor, slot, choice)) { const c = summon(battle, actor, tpl, sel.point, { label: tpl.name, link: conc, ends: conc || o.concentration === false ? null : battle.oneMinute(actor) }); if (c) made.push(c); }
        if (o.after && made.length) await o.after(battle, actor, made, choice);
        if (o.command && made.length) {
          const e = battle.addEffect(actor, "commandsSummons", { source: actor, data: o.command });
          if (conc && actor.concentration) actor.concentration.links.push({ target: actor, effect: e });
          for (const c of made) c._commanded = true;
        }
      },
      estimate(battle, actor, sel) {
        if (o.concentration !== false && !this.noConcentration && actor.concentration) return 0;
        if ((o.concentration === false || this.noConcentration) && summonsOf(battle, actor, o.kind).length) return 0;
        if (!battle.enemiesOf(actor).some(R().isActive)) return 0;
        const p = sel.point, near = battle.enemiesOf(actor).some(t => R().isActive(t) && battle.distance({ x: p.x, y: p.y, size: 1 }, t) <= 10);
        return o.perRound(actor, sel.slotLevel || o.level) * (near ? 2.5 : 2);
      }
    };
  }
  const hitAvg = (expr, n) => D().average(expr) * 0.65 * n;
  const castOf = (actor, id) => R().casting(actor, Arena.Spells.byId[id]);

  const list = [
    summonSpell({
      name: "Giant Insect", level: 4, range: 60, kind: "insect", summary: "Summon a giant centipede, spider or wasp",
      text: "Concentration. A Large giant centipede, spider or wasp appears within 60 ft and fights for you, acting right after you. It has AC 11 + the spell's level, 30 hit points (+10 per level above 4th), and makes one Poison Jab (1d6 + 3 + level Piercing plus 1d4 Poison, reach 10 ft) per two spell levels; the centipede can spew venom (Bonus Action, Constitution save or Poisoned), the spider can shoot webs, the wasp flies. Every form climbs at 40 ft, along walls and ceilings (Spider Climb).",
      choose: {
        title: "Which insect?",
        options: () => [{ id: "spider", label: "Spider (web bolts)" }, { id: "wasp", label: "Wasp (flies)" }, { id: "centipede", label: "Centipede (venomous spew)" }],
        ai: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && Arena.Geometry.aloft(e)) ? "wasp" : "spider"
      },
      make: (actor, slot, form) => [giantInsect(actor, slot, form || "spider")],
      perRound: (actor, slot) => hitAvg(`1d6+${3 + slot}+1d4`, Math.floor(slot / 2))
    }),
    summonSpell({
      name: "Summon Dragon", level: 5, range: 60, kind: "dragon", summary: "Summon a draconic spirit",
      text: "Concentration. A Large draconic spirit appears within 60 ft and fights for you, acting right after you: AC 14 + the spell's level, 50 hit points (+10 per level above 5th), flying, Resistance to Acid, Cold, Fire, Lightning and Poison; you share its Resistance to the type you choose. It makes one Rend (1d6 + 4 + level Piercing, reach 10 ft) per two spell levels and breathes a 30-foot cone (Dexterity save, 2d6 of the chosen type, half on a success).",
      choose: {
        title: "Which kind of dragon?",
        options: () => ["acid", "cold", "fire", "lightning", "poison"].map(t => ({ id: t, label: cap(t) })),
        ai: (b, a) => ["fire", "cold", "lightning", "acid", "poison"].find(t => b.enemiesOf(a).filter(R().isActive).every(e => b.damageMultiplier(e, t, a) >= 1)) || "fire"
      },
      make: (actor, slot, type) => [draconicSpirit(actor, slot, type || "fire")],

      after(battle, actor, made, type) {
        const e = battle.addEffect(actor, "energyProtection", { source: actor, data: { type: type || "fire" } });
        if (e && actor.concentration?.name === "Summon Dragon") actor.concentration.links.push({ target: actor, effect: e });
      },
      perRound: (actor, slot) => hitAvg(`1d6+${4 + slot}`, Math.floor(slot / 2))
    }),
    summonSpell({
      name: "Find Steed", level: 2, range: 30, kind: "steed", concentration: false, summary: "Summon an otherworldly steed",
      text: "A Large otherworldly steed (Celestial, Fey or Fiend) appears within 30 ft and fights beside you until it drops to 0 hit points. It has AC 10 + the spell's level, 5 + 10 × level hit points, Speed 60 ft (and flies with a 4th-level slot or higher), and an Otherworldly Slam (1d8 + level). Once per fight a Celestial steed heals 2d8 + level, and a Fiend frightens. You can ride it as a controlled mount.",
      choose: {
        title: "What kind of steed?",
        options: () => [{ id: "celestial", label: "Celestial (radiant, Healing Touch)" }, { id: "fiend", label: "Fiend (necrotic, Fell Glare)" }, { id: "fey", label: "Fey (psychic)" }],
        ai: () => "celestial"
      },
      make: (actor, slot, kind) => [otherworldlySteed(actor, slot, kind || "celestial")],
      perRound: (actor, slot) => hitAvg(`1d8+${slot}`, 1) + 2
    }),
    summonSpell({
      name: "Animate Objects", level: 5, range: 120, kind: "objects", summary: "Animate objects that fight for you",
      text: "Concentration. Objects within 120 ft come to life, up to your spellcasting modifier in number: a Medium or smaller object counts as one, a Large one as two, a Huge one as three. Each is a Construct with AC 15 and a Slam with your spell attack bonus: Medium 10 hit points, 1d4 + 3 Force; Large 20 hit points, 2d6 + 3 + your modifier; Huge 40 hit points, 2d12 + 3 + your modifier (+1 die per slot level above 5th). They act right after you when you command them with a Bonus Action; otherwise they Dodge.",
      command: { kind: "objects", label: "Animated Objects" },
      choose: {
        title: "Which objects?",
        options: (b, actor) => animateMixes(actor).map(m => ({ id: m.id, label: m.label })),

        ai: (b, actor) => animateMixes(actor).reduce((best, m) => animateDamage(actor, 5, m) > animateDamage(actor, 5, best) ? m : best).id
      },
      make: (actor, slot, choice) => {
        const mix = animateMixes(actor).find(m => m.id === choice) || animateMixes(actor)[0];
        return mix.sizes.map(size => animatedObject(actor, slot, size));
      },
      perRound: (actor, slot) => Math.max(...animateMixes(actor).map(m => animateDamage(actor, slot, m)))
    }),
    {
      ...base({ name: "Arcane Hand", level: 5, concentration: true, text: "Concentration. A Large hand of force appears within 120 ft. When you cast it, and as a Bonus Action on later turns, move it up to 60 ft and: punch (melee spell attack, 5d8 Force, +2d8 per slot level above 5th), shove (Strength save or pushed 5 ft + 5 × your spellcasting modifier), or grab a creature (Dexterity save or Grappled; while held, crush it for 4d6 + your modifier Bludgeoning, +2d6 per level above 5th). Or interpose it: Half Cover for you against attacks and effects from its space or through it, and its space is Difficult Terrain for your enemies. The hand is an object with AC 20 and Hit Points equal to your Hit Point maximum: if it's destroyed, the spell ends." }),
      target: { type: "creature", who: "enemy", range: 125 },
      tags: ["spell", "concentration", "attack", "melee"],
      damageType: "force", attackMode: "melee",
      attackBonus(actor) { return this.casting(actor).attack; },
      damageExpr(actor, slot = 5) { return `${5 + 2 * (slot - 5)}d8`; },
      summary(actor) { return `${R().signed(this.attackBonus(actor))} to hit · 5d8 force, again each turn`; },
      validTarget: (battle, actor, t, from) => inRange(battle, actor, t, 125, from),
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 5, c = this.casting(actor), t = sel.targets[0];
        const d = { attack: c.attack, dc: c.dc, fist: this.damageExpr(actor, slot), crush: `${4 + 2 * (slot - 5)}d6+${c.mod}`, push: 5 + 5 * Math.max(0, c.mod), pos: { x: actor.x, y: actor.y } };
        battle.endConcentration(actor, "switching to Arcane Hand");
        const e = battle.addEffect(actor, "arcaneHand", { source: actor, data: d });
        battle.startConcentration(actor, "Arcane Hand", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Arcane Hand.`, { actor });

        const hp = actor.maxHp;
        d.zoneId = battle.addZone({ owner: actor, name: "Arcane Hand", cells: [], enter: false, endTurn: false, slows: false, cover: 0, coverFor: actor.id }).id;
        d.obj = Arena.Objects.addSpellObject(battle, {
          name: `${actor.name}'s Arcane Hand`, cells: [{ x: actor.x, y: actor.y }], size: 2, ac: 20, hp, maxHp: hp, owner: actor.id,
          text: "a Large hand of force (it doesn't fill its space)",
          onBreak(b) { const o = b.byId(actor.id); if (o?.concentration?.spell?.name === "Arcane Hand") b.endConcentration(o, "the hand is destroyed"); }
        });
        await handFist(battle, actor, t, d);
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : battle.previewAttack(actor, sel.targets[0], this, actor, sel.slotLevel).expectedDamage * 2.5; }
    }
  ];

  const undeadOptions = { skeleton: "Skeleton", zombie: "Zombie" };
  const prefightList = [
    {
      ...base({ name: "Find Familiar", level: 1, text: "Cast before the fight (a ritual, so no slot is spent if you have it prepared): a familiar in the form of a CR 0 Beast (owl, cat, bat…) that is a Celestial, Fey or Fiend. It rolls its own Initiative and can't attack, but it can take the Help action, and it can deliver your touch spells (Cure Wounds, Shocking Grasp…) from up to 100 ft away by taking its Reaction." }),
      tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {},
      prefightChoices: () => Familiar.forms().flatMap(m => FAMILIAR_TYPES.map(t => ({ id: `${m.id}:${t}`, label: `${m.name} (${cap(t)})` }))),
      prefight(battle, caster, slot, choice, entry) {

        if (hasF(caster, "pact-of-the-chain") && caster.template.familiarId) { battle.log(`${caster.name} already has a familiar (Pact of the Chain).`, { actor: caster }); return; }
        const t = Familiar.template(caster, choice || "owl:fey", { type: entry?.via === "wild-companion" ? "fey" : null });
        Familiar.summonFor(battle, caster, t);
      }
    },
    {
      ...base({ name: "Animate Dead", level: 3, text: "Cast before the fight (1 minute): a Skeleton or Zombie of your choice rises to serve you (two more per slot level above 3rd). A Bonus Action commands them; without a command they only Dodge." }),
      tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {},
      prefightChoices: () => Object.keys(undeadOptions),
      prefight(battle, caster, slot, choice) {
        const m = (Arena.Monsters || []).find(x => x.id === (choice || "skeleton"));
        if (!m) return;
        const count = 1 + 2 * (slot - 3);
        for (let i = 0; i < count; i++) summon(battle, caster, { ...m, summonKind: "undead" }, caster, { label: m.name, link: false });
        battle.addEffect(caster, "commandsSummons", { source: caster, data: { kind: "undead", label: "Undead" } });
      }
    },
    {
      ...base({ name: "Create Undead", level: 6, text: "Cast before the fight (1 minute): three Ghouls rise to serve you (four with a 7th-level slot; five, or two Ghasts or Wights, with 8th; six, or three Ghasts or Wights, or two Mummies, with 9th). A Bonus Action commands them; without a command they only Dodge." }),
      tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {},
      prefightChoices: (slot) => slot >= 9 ? ["ghoul", "ghast", "wight", "mummy"] : slot >= 8 ? ["ghoul", "ghast", "wight"] : ["ghoul"],
      prefight(battle, caster, slot, choice) {
        const id = choice || "ghoul";
        const m = (Arena.Monsters || []).find(x => x.id === id);
        if (!m) return;
        const count = id === "ghoul" ? slot - 3 : id === "mummy" ? 2 : slot >= 9 ? 3 : 2;
        for (let i = 0; i < count; i++) summon(battle, caster, { ...m, summonKind: "undead" }, caster, { label: m.name, link: false });
        battle.addEffect(caster, "commandsSummons", { source: caster, data: { kind: "undead", label: "Undead" } });
      }
    }
  ];

  Arena.Spells.add([...list, ...prefightList]);
})();
