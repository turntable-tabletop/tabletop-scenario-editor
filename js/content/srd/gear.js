/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const I = Arena.Items;
  const dexDc = c => 8 + R().abilityMod(c, "dex") + c.prof;
  const near = (b, a, t, ft) => b.distance(a, t) <= ft;

  Arena.Effects.add({
    vitality: {
      name: "Potion of Vitality", tone: "good", maxHitDice: true,
      text: "For 24 hours, each Hit Point Die it spends restores its maximum number of Hit Points."
    },
    oiled: {
      name: "Covered in oil", tone: "bad", text: "The next Fire damage it takes is increased by 5.",
      reduceIncoming(battle, c, info, e) { if ((info.byType.fire || 0) > 0) { info.byType.fire += 5; battle.removeEffect(c, e); battle.log(`The oil on ${c.name} ignites (+5 Fire).`, { actor: c }); } }
    },
    coated: {
      name: "Poisoned weapon", tone: "good", text: "The next creature it hits with Piercing or Slashing damage is poisoned.",
      async onAttackHit(h, e) {
        const p = POISON_EFFECTS[e.data.poison];
        if (!p || !h.opts.isWeapon || (e.data.item && h.opts.source?.weapon?.item !== e.data.item)) return;
        if (!["piercing", "slashing"].includes(h.opts.damageType) && !e.data.item) return;
        h.battle.removeEffect(h.attacker, e);
        if (p.extra) h.extraDamage.push({ expr: p.extra, type: "poison", label: p.name });
        if (p.onTarget) h.afterDamage.push(() => p.onTarget(h.battle, h.attacker, h.target));
      }
    },
    antitoxin: { name: "Antitoxin", tone: "good", text: "Advantage on saves against being Poisoned.", saveMods(ctx) { if (ctx.against === "poisoned") ctx.adv("Antitoxin"); } },
    bound: {
      name: "Manacled", tone: "bad", text: "Bound: Disadvantage on attack rolls.",
      attackerMods(ctx) { ctx.dis("Manacled"); }
    },
    caltropped: { name: "Caltrops", tone: "bad", speedZero: true, text: "Speed 0 until the start of its next turn (stepped on Caltrops)." },
    trapped: { name: "Hunting Trap", tone: "bad", speedZero: true, text: "Caught in a Hunting Trap: it can't move until it breaks free (Strength check, DC 13)." },

    drugged: {
      name: "Unconscious (poison)", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, wakeable: true, condition: true, conditionKey: "unconscious",
      text: "Unconscious while Poisoned. Wakes if it takes damage or another creature takes an action to shake it awake.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },

    taggitSleep: {
      name: "Unconscious (Oil of Taggit)", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, condition: true, conditionKey: "unconscious",
      text: "Unconscious while Poisoned. Wakes only if it takes damage.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    othurFumes: {
      name: "Burnt Othur Fumes", tone: "bad", text: "Saves at the start of each turn: 1d6 Poison damage on a failure. Three successes end it.",
      async onTurnStart(battle, c, e) {
        const s = await battle.savingThrow(c, "con", 13, { label: "Burnt Othur Fumes", against: "poisoned" });
        if (s.success) { e.data.successes = (e.data.successes || 0) + 1; if (e.data.successes >= 3) battle.removeEffect(c, e); }
        else await battle.applyDamageParts(c, [{ expr: "1d6", type: "poison", label: "Othur Fumes" }], {});
      }
    },
    malice: { name: "Blinded (Malice)", tone: "bad", condition: true, conditionKey: "blinded", text: "Blinded while Poisoned by Malice.", attackerMods(ctx) { ctx.dis("Blinded"); }, targetMods(ctx) { ctx.adv("target is Blinded"); } }
  });

  async function saveOrSuffer(battle, src, t, dc, label, { damage, half, then } = {}) {
    const s = await battle.savingThrow(t, "con", dc, { label, by: src, against: "poisoned" });

    if (damage && (!s.success || half)) await battle.applyDamageParts(t, [{ expr: damage, type: "poison", label }], { attacker: src, half: s.success });
    if (!s.success && then && !t.dead) await then(s);
    return s;
  }

  const poisoned = (b, src, t, extra, opts = {}) => {
    b.addEffect(t, "poisoned", { source: src, ...(opts.ends ? { ends: opts.ends } : {}), ...(opts.data ? { data: opts.data } : {}) });
    if (extra) b.addEffect(t, extra, { source: src, data: { whileEffect: "poisoned" } });
  };
  const POISON_EFFECTS = {
    "basic-poison": { name: "Basic Poison", extra: "1d4" },
    "dagger-of-venom": { name: "Dagger of Venom", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 15, "Dagger of Venom", { damage: "2d10", then: () => poisoned(b, a, t, null, { ends: b.oneMinute(t) }) }) },
    "serpent-venom": { name: "Serpent Venom", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 11, "Serpent Venom", { damage: "3d6", half: true }) },
    "wyvern-poison": { name: "Wyvern Poison", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 14, "Wyvern Poison", { damage: "7d6", half: true }) },
    "purple-worm-poison": { name: "Purple Worm Poison", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 21, "Purple Worm Poison", { damage: "10d6", half: true }) },
    "spiders-sting": {
      name: "Spider's Sting",
      onTarget: async (b, a, t) => {
        const s = await b.savingThrow(t, "con", 13, { label: "Spider's Sting", by: a, against: "poisoned" });
        if (s.success) return;
        poisoned(b, a, t, s.total <= 8 ? "drugged" : null);
      }
    },

    "crawler-mucus": { name: "Crawler Mucus", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 13, "Crawler Mucus", { then: () => poisoned(b, a, t, "paralyzed", { ends: b.oneMinute(t), data: { saveEnds: { ability: "con", dc: 13 } } }) }) },
    "oil-of-taggit": { name: "Oil of Taggit", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 13, "Oil of Taggit", { then: () => poisoned(b, a, t, "taggitSleep") }) },
    "burnt-othur-fumes": { name: "Burnt Othur Fumes", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 13, "Burnt Othur Fumes", { then: async () => { await b.applyDamageParts(t, [{ expr: "3d6", type: "poison", label: "Othur Fumes" }], { attacker: a }); if (!t.dead) b.addEffect(t, "othurFumes", { source: a }); } }) },
    "essence-of-ether": { name: "Essence of Ether", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 15, "Essence of Ether", { then: () => poisoned(b, a, t, "drugged") }) },
    "malice": { name: "Malice", onTarget: (b, a, t) => saveOrSuffer(b, a, t, 15, "Malice", { then: () => poisoned(b, a, t, "malice") }) }
  };
  Arena.PoisonEffects = POISON_EFFECTS;

  function thrown(api, inst, o) {
    const key = api.resource(Math.max(1, inst.qty || 1), o.name);
    return api.action({
      id: `${o.id}-${inst.uid}`, name: `Throw ${o.name}`, cost: "attack", resource: key, tags: ["item", "save"],
      target: { type: "creature", who: "enemy", range: o.range || 20 },
      text: o.text,
      validTarget: (b, a, t, from = a) => { if (o.filter && !o.filter(t)) return o.filterText; return b.distance({ ...a, x: from.x, y: from.y }, t) <= (o.range || 20) ? true : "Out of range"; },
      async run(b, a, sel) {
        const t = sel.targets[0];
        b.log(`${a.name} throws ${o.name.toLowerCase().startsWith("a ") ? "" : "a "}${o.name} at ${t.name}.`, { actor: a });
        if (o.autoSucceed?.(t)) { b.log(`${t.name} is too big to be caught.`, { actor: a }); return; }
        const s = await b.savingThrow(t, "dex", dexDc(a), { label: o.name, by: a });
        if (!s.success) await o.onFail(b, a, t);
      },
      estimate(b, a, sel) { const t = sel.targets[0]; return b.failChance(t, "dex", dexDc(a)) * (o.value ? o.value(b, a, t) : 4); }
    });
  }

  function binder(api, inst, o) {
    const key = api.resource(Math.max(1, inst.qty || 1), o.name);
    return api.action({
      id: `${o.id}-${inst.uid}`, name: `Bind with ${o.name}`, cost: "action", resource: key, tags: ["item"],
      target: { type: "creature", who: "enemy", range: 5 },
      text: o.text,
      validTarget(b, a, t, from = a) {
        if (b.distance({ ...a, x: from.x, y: from.y }, t) > 5) return "Out of reach";
        if (o.sizes && !o.sizes.includes(R().sizeRank(t))) return "Only Small or Medium creatures";
        if (!["grappled", "restrained"].some(k => R().hasEffect(t, k)) && !R().isIncapacitated(t)) return "Must be Grappled, Incapacitated or Restrained";
        return t.effects.some(e => e.key === o.effect && e.data?.bindItem === o.id) ? "Already bound" : true;
      },
      async run(b, a, sel) {
        const t = sel.targets[0];
        const r = await b.abilityCheck(a, o.ability, o.dc, { skill: o.skill, label: `bind with ${o.name}`, by: t });
        if (!r.success) return;
        b.addEffect(t, o.effect, { source: a, data: { bindItem: o.id, escape: o.escape } });
        b.log(`${t.name} is bound with ${o.name}.`, { actor: a });
      },
      estimate: (b, a, sel) => sel.targets[0].hp > 10 ? 4 : 0
    });
  }

  function hazard(api, inst, o) {
    const key = api.resource(Math.max(1, inst.qty || 1), o.name);
    return api.action({
      id: `${o.id}-${inst.uid}`, name: o.verb, cost: "action", resource: key, tags: ["item"],
      target: { type: "point", range: o.range },
      text: o.text,
      validPoint: (b, a, p) => {
        const cells = o.cells(p);
        if (cells.some(c => !b.grid.inBounds(c.x, c.y) || b.grid.isWall(c.x, c.y))) return "Not enough open ground";
        return b.distance(a, { x: p.x, y: p.y, size: o.size || 1 }) <= o.range ? true : "Too far";
      },
      async run(b, a, sel) {
        b.addZone({ owner: a, name: o.name, cells: o.cells(sel.point), affectsAll: true, endTurn: false, once: !!o.once, hazard: true, onHit: o.onHit });
        b.log(`${a.name} ${o.logVerb}.`, { actor: a });
      }
    });
  }

  const GEAR = [
    { id: "acid", name: "Acid (vial)", price: "25 GP", arena: "full",
      text: "When you take the Attack action, you can replace one of your attacks with throwing a vial of Acid. Target one creature or object you can see within 20 feet of yourself. The target must succeed on a Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus) or take 2d6 Acid damage.",
      compile(ctx, inst, api) { thrown(api, inst, { id: "acid", name: "Acid", text: "Replace an attack: a creature within 20 ft makes a Dex save or takes 2d6 Acid damage.",
        onFail: (b, a, t) => b.applyDamageParts(t, [{ expr: "2d6", type: "acid", label: "Acid" }], { attacker: a }), value: () => 7 }); } },
    { id: "alchemists-fire", name: "Alchemist's Fire (flask)", price: "50 GP", arena: "full",
      text: "When you take the Attack action, you can replace one of your attacks with throwing a flask of Alchemist's Fire. Target one creature or object you can see within 20 feet of yourself. The target must succeed on a Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus) or take 1d4 Fire damage and start burning.",
      compile(ctx, inst, api) { thrown(api, inst, { id: "alchemists-fire", name: "Alchemist's Fire", text: "Replace an attack: a creature within 20 ft makes a Dex save or takes 1d4 Fire damage and starts Burning (1d4 Fire each turn until it puts the flames out).",
        onFail: async (b, a, t) => { await b.applyDamageParts(t, [{ expr: "1d4", type: "fire", label: "Alchemist's Fire" }], { attacker: a }); if (!t.dead) b.addEffect(t, "burning", { source: a, data: { damage: "1d4" } }); }, value: () => 8 }); } },
    { id: "holy-water", name: "Holy Water (flask)", price: "25 GP", arena: "full",
      text: "When you take the Attack action, you can replace one of your attacks with throwing a flask of Holy Water. Target one creature you can see within 20 feet of yourself. The target must succeed on a Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus) or take 2d8 Radiant damage if it is a Fiend or an Undead.",
      compile(ctx, inst, api) { thrown(api, inst, { id: "holy-water", name: "Holy Water", text: "Replace an attack: a Fiend or Undead within 20 ft makes a Dex save or takes 2d8 Radiant damage.",
        filter: t => /fiend|undead/i.test(t.template.type || ""), filterText: "Only Fiends and Undead",
        onFail: (b, a, t) => b.applyDamageParts(t, [{ expr: "2d8", type: "radiant", label: "Holy Water" }], { attacker: a }), value: () => 9 }); } },
    { id: "oil", name: "Oil (flask)", price: "1 SP", arena: "partial", missing: "Pouring and lighting oil on the ground; using it as lamp fuel.",
      text: "Dousing a Creature or an Object. When you take the Attack action, you can replace one of your attacks with throwing an Oil flask. Target one creature or object within 20 feet of yourself. The target must succeed on a Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus) or be covered in oil. If the target takes Fire damage before the oil dries (after 1 minute), the target takes an extra 5 Fire damage from burning oil.",
      compile(ctx, inst, api) { thrown(api, inst, { id: "oil", name: "Oil", text: "Replace an attack: a creature within 20 ft makes a Dex save or is covered in oil; the next Fire damage it takes is 5 higher.",
        onFail: (b, a, t) => { b.addEffect(t, "oiled", { source: a }); b.log(`${t.name} is doused in oil.`, { actor: a }); }, value: (b, a) => b.alliesOf(a, true).some(x => x.actions?.some(y => y.damageType === "fire")) ? 4 : 1 }); } },
    { id: "net", name: "Net", price: "1 GP", arena: "partial", missing: "Destroying the net by damage (5 Slashing damage, AC 10).",
      text: "When you take the Attack action, you can replace one of your attacks with throwing a Net. Target a creature you can see within 15 feet of yourself. The target must succeed on a Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus) or have the Restrained condition until it escapes. The target succeeds automatically if it is Huge or larger. To escape, the target or a creature within 5 feet of it must take an action to make a DC 10 Strength (Athletics) check, freeing the Restrained creature on a success.",
      compile(ctx, inst, api) { thrown(api, inst, { id: "net", name: "Net", range: 15, text: "Replace an attack: a creature within 15 ft makes a Dex save or is Restrained until it or a creature within 5 ft takes an action to make a DC 10 Strength (Athletics) check. Huge or larger creatures can't be caught.",
        autoSucceed: t => t.size >= 3,
        onFail: (b, a, t) => { b.addEffect(t, "restrained", { source: a, data: { name: "Net", escape: [{ ability: "str", dc: 10, label: "Break free", others: true }] } }); b.log(`${t.name} is caught in the net!`, { actor: a }); },
        value: (b, a, t) => R().hasEffect(t, "restrained") || t.size >= 3 ? 0 : 7 }); } },
    { id: "ball-bearings", name: "Ball Bearings (bag)", price: "1 GP", arena: "full",
      text: "As a Utilize action, you can spill Ball Bearings from their pouch. They spread to cover a level, 10-foot-square area within 10 feet of yourself. A creature that enters this area for the first time on a turn must succeed on a DC 10 Dexterity saving throw or have the Prone condition.",
      compile(ctx, inst, api) { hazard(api, inst, { id: "ball-bearings", name: "Ball Bearings", verb: "Spill Ball Bearings", logVerb: "spills ball bearings across the floor", range: 10, size: 2,
        text: "Utilize: cover a 10-foot square within 10 ft. A creature entering it makes a DC 10 Dex save or falls Prone.",
        cells: p => Arena.Geometry.footprint(p.x, p.y, 2),
        onHit: async (b, t, z) => { const s = await b.savingThrow(t, "dex", 10, { label: "Ball Bearings" }); if (!s.success) { b.addEffect(t, "prone", { source: b.byId(z.ownerId) }); b.log(`${t.name} slips on the ball bearings.`, {}); } } }); } },
    { id: "caltrops", name: "Caltrops (bag)", price: "1 GP", arena: "full",
      text: "As a Utilize action, you can spread Caltrops from their bag to cover a 5-foot-square area within 5 feet of yourself. A creature that enters this area for the first time on a turn must succeed on a DC 15 Dexterity saving throw or take 1 Piercing damage and have its Speed reduced to 0 until the start of its next turn.",
      compile(ctx, inst, api) { hazard(api, inst, { id: "caltrops", name: "Caltrops", verb: "Spread Caltrops", logVerb: "scatters caltrops", range: 5,
        text: "Utilize: cover a 5-foot square within 5 ft. A creature entering it makes a DC 15 Dex save or takes 1 Piercing damage and its Speed becomes 0 until its next turn.",
        cells: p => [{ x: p.x, y: p.y }],
        onHit: async (b, t, z) => { const s = await b.savingThrow(t, "dex", 15, { label: "Caltrops" }); if (!s.success) { await b.dealDamage(t, 1, "piercing", { detail: "Caltrops" }); if (!t.dead) b.addEffect(t, "caltropped", { source: b.byId(z.ownerId), ends: { id: t.id, at: "start", skip: b.current() === t ? 1 : 0 } }); } } }); } },
    { id: "hunting-trap", name: "Hunting Trap", price: "5 GP", arena: "partial", missing: "The chain's length (a trapped creature just can't move); freeing someone else.",
      text: "As a Utilize action, you can set a Hunting Trap. A creature that steps on the plate must succeed on a DC 13 Dexterity saving throw or take 1d4 Piercing damage and have its Speed reduced to 0 until the start of its next turn. Thereafter, until the creature breaks free of the trap, its movement is limited by the length of the chain. A creature can use its action to make a DC 13 Strength (Athletics) check, freeing itself or another creature within its reach on a success.",
      compile(ctx, inst, api) { hazard(api, inst, { id: "hunting-trap", name: "Hunting Trap", verb: "Set a Hunting Trap", logVerb: "sets a hunting trap", range: 5, once: true,
        text: "Utilize: set it on a square within 5 ft. The first creature to step there makes a DC 13 Dex save or takes 1d4 Piercing damage and is caught (an action and a DC 13 Strength check to break free).",
        cells: p => [{ x: p.x, y: p.y }],
        onHit: async (b, t, z) => { const s = await b.savingThrow(t, "dex", 13, { label: "Hunting Trap" }); b.log(`A hunting trap snaps shut on ${t.name}!`, {}); if (!s.success) { await b.applyDamageParts(t, [{ expr: "1d4", type: "piercing", label: "Hunting Trap" }], {}); if (!t.dead) b.addEffect(t, "trapped", { source: b.byId(z.ownerId), data: { name: "Hunting Trap", escape: [{ ability: "str", skill: "athletics", dc: 13, label: "Break free", others: true }] } }); } } }); } },
    { id: "rope", name: "Rope", price: "1 GP", arena: "partial", missing: "Knots, climbing.",
      text: "You can bind an unwilling creature with the Rope only if the creature has the Grappled, Incapacitated, or Restrained condition. If the creature's legs are bound, the creature has the Restrained condition until it escapes. Escaping the Rope requires the creature to make a successful DC 15 Dexterity (Acrobatics) check as an action. The Rope can be burst with a successful DC 20 Strength (Athletics) check. Tying a knot takes a DC 10 Dexterity (Sleight of Hand) check as a Utilize action.",
      compile(ctx, inst, api) { binder(api, inst, { id: "rope", name: "Rope", ability: "dex", skill: "sleight-of-hand", dc: 10, effect: "restrained",
        text: "Utilize: tie up a Grappled, Incapacitated or Restrained creature within 5 ft (DC 10 Dex check). It's Restrained until it escapes (DC 15 Dex) or bursts the rope (DC 20 Str).",
        escape: [{ ability: "dex", skill: "acrobatics", dc: 15, label: "Slip the rope" }, { ability: "str", skill: "athletics", dc: 20, label: "Burst the rope" }] }); } },
    { id: "chain", name: "Chain", price: "5 GP", arena: "full",
      text: "As a Utilize action, you can wrap a Chain around an unwilling creature within 5 feet of yourself that has the Grappled, Incapacitated, or Restrained condition if you succeed on a DC 13 Strength (Athletics) check. If the creature's legs are bound, the creature has the Restrained condition until it escapes. Escaping the Chain requires the creature to make a successful DC 18 Dexterity (Acrobatics) check as an action. Bursting the Chain requires a successful DC 20 Strength (Athletics) check as an action.",
      compile(ctx, inst, api) { binder(api, inst, { id: "chain", name: "Chain", ability: "str", skill: "athletics", dc: 13, effect: "restrained",
        text: "Utilize: wrap a Grappled, Incapacitated or Restrained creature within 5 ft (DC 13 Str check). It's Restrained until it escapes (DC 18 Dex) or bursts the chain (DC 20 Str).",
        escape: [{ ability: "dex", dc: 18, label: "Slip the chain" }, { ability: "str", dc: 20, label: "Burst the chain" }] }); } },
    { id: "manacles", name: "Manacles", price: "2 GP", arena: "partial", missing: "Fixing them to a chain or hook (which would also Restrain).",
      text: "As a Utilize action, you can use Manacles to bind an unwilling Small or Medium creature within 5 feet of yourself that has the Grappled, Incapacitated, or Restrained condition if you succeed on a DC 13 Dexterity (Sleight of Hand) check. While bound, a creature has Disadvantage on attack rolls. Escaping the Manacles requires a successful DC 20 Dexterity (Sleight of Hand) check as an action. Bursting them requires a successful DC 25 Strength (Athletics) check as an action.",
      compile(ctx, inst, api) { binder(api, inst, { id: "manacles", name: "Manacles", ability: "dex", skill: "sleight-of-hand", dc: 13, effect: "bound", sizes: [1, 2],
        text: "Utilize: manacle a Small or Medium creature within 5 ft that's Grappled, Incapacitated or Restrained (DC 13 Dex check). It has Disadvantage on attacks until it escapes (DC 20 Dex) or bursts them (DC 25 Str).",
        escape: [{ ability: "dex", skill: "sleight-of-hand", dc: 20, label: "Slip the manacles" }, { ability: "str", skill: "athletics", dc: 25, label: "Burst the manacles" }] }); } },
    { id: "basic-poison", name: "Poison, Basic (vial)", price: "100 GP", arena: "full",
      text: "As a Bonus Action, you can use a vial of Basic Poison to coat one weapon or up to three pieces of ammunition. A creature that takes Piercing or Slashing damage from the poisoned weapon or ammunition takes an extra 1d4 Poison damage. Once applied, the poison retains potency for 1 minute or until its damage is dealt, whichever comes first.",
      compile(ctx, inst, api) { coat(api, inst, "basic-poison", "Basic Poison", "Bonus Action: your next Piercing or Slashing weapon hit deals +1d4 Poison damage.", 2.5); } },
    { id: "antitoxin", name: "Antitoxin (vial)", price: "50 GP", arena: "full",
      text: "As a Bonus Action, you can drink a vial of Antitoxin to gain Advantage on saving throws to avoid or end the Poisoned condition for 1 hour.",
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), "Antitoxin");
        api.action({ id: `antitoxin-${inst.uid}`, name: "Drink Antitoxin", cost: "bonus", resource: key, tags: ["item"], target: { type: "none" },
          text: "Advantage on saves against being Poisoned for 1 hour.",
          usable: (b, a) => R().hasEffect(a, "antitoxin") ? "Already protected" : true,
          async run(b, a) { b.addEffect(a, "antitoxin", { source: a }); b.log(`${a.name} drinks antitoxin.`, { actor: a }); }, estimate: () => 0 });
      } },
    { id: "healers-kit", name: "Healer's Kit", price: "5 GP", arena: "full",
      text: "A Healer's Kit has ten uses. As a Utilize action, you can expend one of its uses to stabilize an Unconscious creature that has 0 Hit Points without needing to make a Wisdom (Medicine) check.",
      compile(ctx, inst, api) {
        const key = api.resource(10 * Math.max(1, inst.qty || 1), "Healer's Kit uses");
        api.action({ id: `stabilize-${inst.uid}`, name: "Healer's Kit: stabilize", cost: "action", resource: key, tags: ["item", "heal"], target: { type: "creature", who: "ally", range: 5, },
          targetDead: false, text: "Stabilize a creature at 0 Hit Points within 5 ft.",
          validTarget: (b, a, t, from = a) => t.hp > 0 ? "Not dying" : t.stable ? "Already stable" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
          async run(b, a, sel) { const t = sel.targets[0]; t.stable = true; b.log(`${a.name} stabilizes ${t.name}.`, { actor: a }); },
          estimate: (b, a, sel) => sel.targets[0].hp <= 0 && !sel.targets[0].stable ? 6 : 0 });
      } },
    { id: "torch", name: "Torch", price: "1 CP",
      text: "When you take the Attack action, you can attack with the Torch, using it as a Simple Melee weapon. On a hit, the target takes 1 Fire damage.",
      compile(ctx, inst, api) { ctx.extraWeaponActions = ctx.extraWeaponActions || []; ctx.extraWeaponActions.push(() => Arena.Actions.weapon({ id: `torch-${inst.uid}`, name: "Torch", damage: "1", type: "fire", ability: "str", noAbilityDamage: true, text: "1 Fire damage" }));

        if (!ctx.features.includes("lit-torch")) ctx.features.push("lit-torch"); } },
    { id: "spell-scroll", name: "Spell Scroll", price: "varies", arena: "full", kind: "magic", category: "Scroll", stack: true, pickSpell: true },
  ];

  function coat(api, inst, poisonId, name, text, value) {
    const key = api.resource(Math.max(1, inst.qty || 1), name);
    api.action({ id: `coat-${poisonId}-${inst.uid}`, name: `Coat a weapon: ${name}`, cost: "bonus", resource: key, tags: ["item"], target: { type: "none" },
      text, usable: (b, a) => R().hasEffect(a, "coated") ? "A weapon is already coated" : true,
      async run(b, a) { b.addEffect(a, "coated", { source: a, ends: b.oneMinute(a), data: { poison: poisonId } }); b.log(`${a.name} coats a weapon with ${name}.`, { actor: a }); },
      estimate: (b, a) => R().hasEffect(a, "coated") || !a.actions.some(x => x.weapon && ["piercing", "slashing"].includes(x.weapon.type)) ? 0 : value });
  }

  for (const g of GEAR) {
    const old = I.byId[g.id];
    I.define({ kind: "gear", category: "Gear", stack: true, ...(old ? { text: old.text, rarity: old.rarity } : {}), ...g });
  }

  I.byId["spell-scroll"].kind = "magic";

  for (const p of Arena.PoisonData || []) {
    const fx = POISON_EFFECTS[p.id];
    const def = { id: p.id, name: p.name, kind: "poison", category: "Poison", price: `${p.price} GP`, stack: true, text: `${p.type[0].toUpperCase() + p.type.slice(1)} poison. ${p.text}` };
    if (!fx || p.type === "ingested") { I.define({ ...def, arena: "none", missing: "Ingested poisons can't be slipped to anyone during a fight." }); continue; }
    if (p.type === "injury" || p.type === "contact") {
      I.define({ ...def, arena: p.type === "contact" ? "partial" : "full", missing: p.type === "contact" ? "Ruling: a contact poison is smeared on a weapon and delivered by its next hit." : undefined,
        compile(ctx, inst, api) { coat(api, inst, p.id, p.name, `Bonus Action: your next Piercing or Slashing weapon hit exposes the target to ${p.name}.`, 6); } });
    } else {
      I.define({ ...def, arena: "full",
        compile(ctx, inst, api) {
          const key = api.resource(Math.max(1, inst.qty || 1), p.name);
          api.action({ id: `blow-${p.id}-${inst.uid}`, name: `Release ${p.name}`, cost: "action", resource: key, tags: ["item"], target: { type: "point", range: 5 },
            text: `Utilize: creatures in a 5-foot square next to you are exposed to ${p.name}.`,
            validPoint: (b, a, pt) => b.distance(a, { x: pt.x, y: pt.y, size: 1 }) <= 5 && !b.grid.isWall(pt.x, pt.y) ? true : "Must be next to you",
            async run(b, a, sel) {
              b.log(`${a.name} releases ${p.name}!`, { actor: a });
              for (const t of b.combatants.filter(c => !c.dead && c !== a && b.covers(c, sel.point.x, sel.point.y))) await fx.onTarget(b, a, t);
            } });
        } });
    }
  }

  function potion(id, o) {
    const def = I.byId[id];
    if (!def) return;
    Object.assign(def, {
      arena: o.arena || "full", missing: o.missing, stack: true, variants: o.variants,
      compile(ctx, inst, api) {
        const v = api.variant;
        const key = api.resource(Math.max(1, inst.qty || 1), v ? (v.short || `${def.name} (${v.name})`) : def.name);
        api.action({
          id: `potion-${inst.uid}`, name: `${o.self ? "Drink" : "Drink / give"}: ${v?.short || def.name}`, cost: "bonus", resource: key, tags: ["item", ...(o.heal ? ["heal"] : [])],
          target: o.self ? { type: "none" } : { type: "creature", who: "ally", range: 5 },
          text: (o.text ? o.text(v) : def.text.slice(0, 160)) + (o.self ? "" : " Bonus Action, on you or a creature within 5 ft."),
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? (o.valid ? o.valid(t) : true) : "Out of reach",
          async run(b, a, sel) {
            const t = sel.targets?.[0] || a;
            b.log(`${t === a ? a.name : `${a.name} gives ${t.name}`} ${t === a ? "drinks" : "a"} ${v?.short || def.name}.`, { actor: a });
            await o.effect(b, a, t, v);
          },
          estimate: (b, a, sel) => o.estimate ? o.estimate(b, a, sel.targets?.[0] || a, v) : 0
        });
      }
    });
  }
  const heal = (expr) => async (b, a, t) => { const r = D().roll(expr); b.log(`${t.name} feels the potion take hold.`, { detail: r.text }); b.heal(t, r.total, "potion"); };
  potion("potions-of-healing", {
    heal: true,
    variants: [["healing", "Potion of Healing", "2d4+2"], ["greater", "Greater Healing", "4d4+4"], ["superior", "Superior Healing", "8d4+8"], ["supreme", "Supreme Healing", "10d4+20"]].map(([id, n, e]) => ({ id, name: n, short: n.includes("Potion") ? n : `Potion of ${n}`, dice: e })),
    text: v => `Regain ${v.dice} hit points.`,
    valid: t => t.hp < t.maxHp ? true : "Already at full health",
    effect: async (b, a, t, v) => heal(v.dice)(b, a, t),
    estimate: (b, a, t, v) => t.hp <= 0 ? 20 + D().average(v.dice) : R().isBloodied(t) ? Math.min(D().average(v.dice), t.maxHp - t.hp) * 0.8 : 0
  });
  potion("potion-of-giant-strength", {
    self: true,
    variants: [["hill", 21], ["frost", 23], ["stone", 23], ["fire", 25], ["cloud", 27], ["storm", 29]].map(([g, s]) => ({ id: g, name: `${g[0].toUpperCase() + g.slice(1)} (Str ${s})`, score: s })),
    text: v => `Strength becomes ${v.score} for 1 hour.`,
    effect: async (b, a, t, v) => { if (t.abilities.str >= v.score) return; const e = b.addEffect(t, "giantStrength", { source: a, data: { old: t.abilities.str } }); t.abilities.str = v.score; },
    estimate: (b, a, t, v) => a.abilities.str < v.score && !R().hasEffect(a, "giantStrength") && a.actions.some(x => x.weapon && x.abilityFor?.(a) === "str") ? 4 : 0
  });
  potion("potion-of-heroism", { self: true, text: () => "10 temporary hit points and the effect of Bless for 1 hour.",
    effect: async (b, a, t) => { b.giveTempHp(t, 10, "Potion of Heroism"); b.addEffect(t, "blessed", { source: a }); }, estimate: (b, a) => R().hasEffect(a, "blessed") ? 0 : 6 });
  potion("potion-of-invulnerability", { self: true, text: () => "Resistance to all damage for 1 minute.",
    effect: async (b, a, t) => { b.addEffect(t, "invulnerable", { source: a }); }, estimate: (b, a) => R().hasEffect(a, "invulnerable") ? 0 : b.enemiesOf(a).filter(e => R().isActive(e)).length * 2.5 });
  potion("potion-of-resistance", { self: true, variants: ENERGY_VARIANTS(), text: v => `Resistance to ${v.type} damage for 1 hour.`,
    effect: async (b, a, t, v) => { b.addEffect(t, "resistant", { source: a, data: { types: [v.type] } }); }, estimate: () => 0 });
  potion("potion-of-speed", { self: true, text: () => "The effect of Haste for 1 minute (no Concentration, no lethargy afterwards).",
    effect: async (b, a, t) => { b.addEffect(t, "hasted", { source: a, data: { noLethargy: true } }); }, estimate: (b, a) => R().hasEffect(a, "hasted") ? 0 : 7 });
  potion("potion-of-invisibility", { self: true, text: () => "Invisible for 1 hour, until you attack, deal damage or cast a spell.",
    effect: async (b, a, t) => { b.addEffect(t, "invisibleSpell", { source: a }); }, estimate: () => 0 });
  potion("potion-of-growth", { self: true, text: () => "Enlarge for 10 minutes: one size larger (if there's room), +1d4 weapon damage, Advantage on Strength checks and saves.",
    effect: async (b, a, t) => {
      const old = t.size;
      if (!b.resize(t, old + 1)) b.log(`There's no room for ${t.name} to grow; it stays its size but still gains the other benefits.`, {});
      b.addEffect(t, "enlarged", { source: a, data: { oldSize: old } });
    }, estimate: (b, a) => R().hasEffect(a, "enlarged") ? 0 : a.attacksPerAction * 2 });
  potion("potion-of-vitality", { text: () => "Removes all Exhaustion levels and ends the Poisoned condition; for 24 hours each Hit Point Die you spend restores its maximum.",
    effect: async (b, a, t) => { b.removeEffect(t, "poisoned"); b.removeExhaustion(t); if (!t.effects.some(e => e.key === "vitality")) b.addEffect(t, "vitality", { source: a }); },
    estimate: (b, a, t) => (R().hasEffect(t, "poisoned") ? 4 : 0) + 4 * R().exhaustionLevel(t) });
  potion("elixir-of-health", { text: () => "Ends Blinded, Deafened, Paralyzed and Poisoned.",
    effect: async (b, a, t) => { for (const k of ["blinded", "deafened", "paralyzed", "poisoned"]) b.removeEffect(t, k); },
    estimate: (b, a, t) => ["blinded", "paralyzed", "poisoned"].some(k => R().hasEffect(t, k)) ? 8 : 0 });

  function ENERGY_VARIANTS() { return I.ENERGY.map(t => ({ id: t, name: t[0].toUpperCase() + t.slice(1), type: t })); }

  Object.assign(I.byId["oil-of-sharpness"] || {}, {
    arena: "full", missing: "Applied before the fight; choose the weapon it coats.", base: { kind: "weapon", filter: w => w.kind === "melee" && ["piercing", "slashing"].includes(w.type) },
    compile(ctx, inst, api) { api.weapon({ bonus: 3 }); }
  });

  Object.assign(I.byId["spell-scroll"], {
    arena: "full", missing: "Reading a scroll of a higher level than you can cast (the ability check) isn't simulated: you just can't use it.", pickSpell: true,
    compile(ctx, inst, api) {
      const spell = inst.spell && Arena.Spells.byId[inst.spell];
      if (!spell) { ctx.errors.push("Spell Scroll: choose the spell on it."); return; }
      const lists = ctx.casters.map(c => Arena.Classes.get(c.classId).spellcasting?.list).filter(Boolean);
      const known = new Set(ctx.casters.flatMap(c => [...c.cantripOptions, ...c.spellOptions]));
      const maxLvl = Math.max(-1, ...ctx.casters.map(c => c.maxSpellLevel));
      if (!known.has(spell.id) && !spell.classes?.some(c => lists.includes(c))) { ctx.warnings.push(`Spell Scroll of ${spell.name}: it isn't on your spell list, so you can't read it.`); return; }
      if (spell.level > maxLvl) { ctx.warnings.push(`Spell Scroll of ${spell.name}: higher than you can cast; the arena doesn't simulate the check to read it.`); return; }
      const [dc, attack] = I.SCROLL[spell.level];
      api.resource(Math.max(1, inst.qty || 1), `Spell Scroll (${spell.name})`);
      api.spell(spell.id, { cost: 1, level: spell.level || undefined, dc, attack, label: `${spell.name} (Spell Scroll)` });
      if (spell.notSimulated) ctx.warnings.push(`${spell.name} (Spell Scroll) isn't simulated in the arena yet.`);
    }
  });
})();
