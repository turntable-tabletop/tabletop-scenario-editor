/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "cleric");
  const has = (c, id) => c.features.some(f => f.id === id);
  const wisDc = c => K.dc(c, "wis");
  const sparkDice = c => `${K.byLevel(lvl(c), { 1: 1, 7: 2, 13: 3, 18: 4 })}d8`;

  Arena.Features.add([
    K.text("divine-order-protector", "Divine Order: Protector", "Trained with Martial weapons and Heavy armor."),
    K.text("divine-order-thaumaturge", "Divine Order: Thaumaturge", "One extra cleric cantrip, and Wisdom bonus to Arcana and Religion checks."),
    {
      id: "channel-divinity", name: "Channel Divinity",
      text: "Divine Spark (heal or harm) and Turn Undead. Uses recharge on a rest.",
      actions: [
        {
          id: "divine-spark-heal", name: "Divine Spark (Heal)", cost: "action", resource: "channelDivinity", tags: ["feature", "heal"],
          target: { type: "creature", who: "ally", range: 30 },
          text: "A creature within 30 ft regains hit points: 1d8 (more at higher levels) + your Wisdom modifier.",
          validTarget: (b, a, t, from = a) => t.hp >= t.maxHp ? "Already at full health" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 30 ? true : "Out of range",
          async run(battle, actor, sel) {
            const expr = `${sparkDice(actor)}+${R().abilityMod(actor, "wis")}`;
            const total = has(actor, "supreme-healing") ? Arena.Spells.helpers.maxRoll(expr) : D().roll(expr).total;
            battle.log(`${actor.name} channels a Divine Spark into ${sel.targets[0].name}.`, { actor, detail: expr });
            battle.heal(sel.targets[0], total, "Divine Spark");
          },
          estimate(battle, actor, sel) { const t = sel.targets[0]; return t.hp <= 0 ? 22 : R().isBloodied(t) ? 5 : 0; }
        },
        {
          id: "divine-spark-harm", name: "Divine Spark (Harm)", cost: "action", resource: "channelDivinity", tags: ["feature", "save"],
          target: { type: "creature", who: "enemy", range: 30 },
          text: "A creature within 30 ft makes a Constitution save: Radiant or Necrotic damage (1d8+ Wisdom, more at higher levels), half on a success.",
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 30 ? true : "Out of range",
          async run(battle, actor, sel) {
            const t = sel.targets[0];
            const roll = D().roll(`${sparkDice(actor)}+${R().abilityMod(actor, "wis")}`);
            const type = battle.damageMultiplier(t, "radiant") >= battle.damageMultiplier(t, "necrotic") ? "radiant" : "necrotic";
            battle.log(`${actor.name} hurls a Divine Spark at ${t.name}.`, { actor });
            const save = await battle.savingThrow(t, "con", wisDc(actor), { label: "Divine Spark", by: actor });
            const amt = battle.saveDamage(t, roll.total, save.success, true, "con");
            await battle.dealDamage(t, amt, type, { attacker: actor, detail: roll.text });
          },
          estimate: () => 0
        },
        {
          id: "turn-undead", name: "Turn Undead", cost: "action", resource: "channelDivinity", tags: ["feature"],
          target: { type: "none" },
          text: "Each Undead within 30 ft makes a Wisdom save or is Frightened and Incapacitated for 1 minute (ends if it takes damage). From level 5, Sear Undead adds radiant damage.",
          usable: (b, a) => b.enemiesOf(a).some(e => /undead/i.test(e.template.type || "") && R().isActive(e) && b.distance(a, e) <= 30) ? true : "No Undead within 30 ft",
          async run(battle, actor) {
            battle.log(`${actor.name} presents a holy symbol: Turn Undead!`, { actor });
            const searRoll = has(actor, "sear-undead") ? D().roll(`${Math.max(1, R().abilityMod(actor, "wis"))}d8`) : null;
            for (const e of battle.enemiesOf(actor)) {
              if (!/undead/i.test(e.template.type || "") || !R().isActive(e) || battle.distance(actor, e) > 30) continue;
              const save = await battle.savingThrow(e, "wis", wisDc(actor), { label: "Turn Undead", against: "frightened", by: actor });
              if (save.success) continue;
              if (searRoll) await battle.dealDamage(e, searRoll.total, "radiant", { attacker: actor, detail: "Sear Undead: " + searRoll.text });

              if (!e.dead) battle.addEffect(e, "turned", { source: actor });
            }
          },
          estimate: (b, a) => b.enemiesOf(a).filter(e => /undead/i.test(e.template.type || "") && R().isActive(e) && b.distance(a, e) <= 30).length * 5
        }
      ]
    },
    K.text("sear-undead", "Sear Undead", "Turn Undead also deals radiant damage: a d8 per point of Wisdom modifier."),
    {
      id: "divine-strike", name: "Blessed Strikes: Divine Strike",
      text: "Once on each of your turns, a weapon hit deals an extra 1d8 Radiant or Necrotic damage (2d8 from level 14).",
      onAttackHit(h) {

        if (!h.opts.isWeapon || h.battle.current() !== h.attacker || !h.battle.oncePerTurn(h.attacker, "divineStrike")) return;
        h.extraDamage.push({ expr: has(h.attacker, "improved-blessed-strikes") ? "2d8" : "1d8", type: h.battle.damageMultiplier(h.target, "radiant") >= h.battle.damageMultiplier(h.target, "necrotic") ? "radiant" : "necrotic", label: "Divine Strike" });
      },
      previewDamage: (b, a, t, action) => action.weapon && b.current() === a && !b.usedThisTurn(a, "divineStrike") ? (has(a, "improved-blessed-strikes") ? 9 : 4.5) : 0
    },
    {
      id: "potent-spellcasting", name: "Blessed Strikes: Potent Spellcasting",
      text: "Add your Wisdom modifier to the damage of your cleric cantrips. From level 14, a damaging cantrip also gives a creature within 60 ft temporary HP equal to twice your Wisdom modifier.",
      cantripDamageBonus: (c, action) => !action?.classId || action.classId === "cleric" ? Math.max(0, R().abilityMod(c, "wis")) : 0
    },
    K.text("improved-blessed-strikes", "Improved Blessed Strikes", "Divine Strike becomes 2d8; Potent Spellcasting also grants temporary hit points."),

    K.text("greater-divine-intervention", "Greater Divine Intervention", "Divine Intervention can cast Wish. (Wish isn't simulated, so this has no arena effect.)"),

    K.text("disciple-of-life", "Disciple of Life", "Healing spells cast with a spell slot restore an extra 2 + the slot's level hit points."),
    {
      id: "preserve-life", name: "Preserve Life",
      text: "Channel Divinity: restore 5 × cleric level hit points, split among Bloodied creatures within 30 ft, up to half their maximum.",
      actions: [{
        id: "preserve-life", name: "Preserve Life", cost: "action", resource: "channelDivinity", tags: ["feature", "heal"],
        target: { type: "none" },
        text: "Restore 5 × cleric level hit points, split among Bloodied creatures within 30 ft. Can't raise anyone above half their maximum.",
        usable(battle, actor) {
          return battle.alliesOf(actor, true).some(c => !c.dead && c.hp <= c.maxHp / 2 && battle.distance(actor, c) <= 30) ? true : "No Bloodied allies within 30 ft";
        },
        async run(battle, actor) {
          let pool = 5 * lvl(actor);
          battle.log(`${actor.name} uses Preserve Life.`, { actor });

          const hurt = battle.alliesOf(actor, true)
            .filter(c => !c.dead && c.hp <= c.maxHp / 2 && battle.distance(actor, c) <= 30)
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
          for (const c of hurt) {
            const give = Math.min(pool, Math.floor(c.maxHp / 2) - c.hp);
            if (give > 0) { battle.heal(c, give, "Preserve Life"); pool -= give; }
          }
        },
        estimate(battle, actor) {
          const hurt = battle.alliesOf(actor, true).filter(c => !c.dead && c.hp <= c.maxHp / 2 && battle.distance(actor, c) <= 30);
          return hurt.reduce((s, c) => s + (c.hp <= 0 ? 15 : 3), 0);
        }
      }]
    },
    {
      id: "blessed-healer", name: "Blessed Healer",
      text: "When you heal someone else with a spell slot, you regain 2 + the slot's level hit points.",
      async afterHealing(battle, c, target, slot) {
        if (target !== c && slot > 0 && !battle.usedThisTurn(c, "blessedHealer")) { battle.oncePerTurn(c, "blessedHealer"); battle.heal(c, 2 + slot, "Blessed Healer"); }
      }
    },
    { id: "supreme-healing", name: "Supreme Healing", maxHealingDice: true, text: "Your healing spells and Channel Divinity use the highest number on each die instead of rolling." },
  ]);

  const PREPARED = K.column({ 1: 4, 2: 5, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12, 9: 14, 10: 15, 11: 16, 13: 17, 15: 18, 17: 19, 18: 20, 19: 21, 20: 22 });

  Arena.Classes.register({
    id: "cleric", name: "Cleric", hitDie: 8,

    startingEquipment: ["Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, 7 GP", "110 GP"],
    primary: ["wis"], saves: ["wis", "cha"], primaryText: "Wisdom",
    skills: { count: 2, from: ["history", "insight", "medicine", "persuasion", "religion"] },
    armor: entry => ["light", "medium", "shield", ...(entry.choices?.divineOrder?.[0] === "protector" ? ["heavy"] : [])],
    weapons: (w, entry) => w.cat === "simple" || entry.choices?.divineOrder?.[0] === "protector",
    multiclass: { armor: ["light", "medium", "shield"] },
    subclassLevel: 3,
    spellcasting: {
      progression: "full", ability: "wis", list: "cleric",
      cantrips: K.column({ 1: 3, 4: 4, 10: 5 }),
      cantripsBonus: (l, e) => e.choices?.divineOrder?.[0] === "thaumaturge" ? 1 : 0,
      prepared: PREPARED
    },
    features: {
      1: [],
      2: ["channel-divinity"],
      5: ["sear-undead"],
      10: ["divine-intervention"],
      14: ["improved-blessed-strikes"],
      20: ["greater-divine-intervention"]
    },
    choices: [
      { key: "divineOrder", label: "Divine Order", level: 1, count: 1, options: [
        { id: "protector", name: "Protector", text: "Martial weapons and Heavy armor.", features: ["divine-order-protector"] },
        { id: "thaumaturge", name: "Thaumaturge", text: "One extra cantrip, and Wisdom bonus to Arcana and Religion checks.", features: ["divine-order-thaumaturge"],
          compile(ctx) { for (const s of ["arcana", "religion"]) ctx.skillExtra[s] = (ctx.skillExtra[s] || 0) + Math.max(1, ctx.mod("wis")); } }
      ] },
      { key: "blessedStrikes", label: "Blessed Strikes", level: 7, count: 1, options: [
        { id: "divine-strike", name: "Divine Strike", text: "Once per turn, +1d8 radiant or necrotic on a weapon hit.", features: ["divine-strike"] },
        { id: "potent-spellcasting", name: "Potent Spellcasting", text: "Add Wisdom to cantrip damage.", features: ["potent-spellcasting"] }
      ] }
    ],
    resources: l => ({ channelDivinity: K.byLevel(l, { 2: 2, 6: 3, 18: 4 }) || 0, divineIntervention: l >= 10 ? 1 : 0 }),
    table: l => ({ "Channel Divinity": K.byLevel(l, { 2: 2, 6: 3, 18: 4 }) || 0, "Divine Spark": `${K.byLevel(l, { 1: 1, 7: 2, 13: 3, 18: 4 })}d8` }),
    color: "#B0883E",

    subclasses: {
      life: {
        name: "Life Domain", source: "SRD",
        text: "Masters of healing.",
        features: { 3: ["disciple-of-life", "preserve-life"], 6: ["blessed-healer"], 17: ["supreme-healing"] },
        spells: { 3: ["aid", "bless", "cure-wounds", "lesser-restoration"], 5: ["mass-healing-word", "revivify"], 7: ["aura-of-life", "death-ward"], 9: ["greater-restoration", "mass-cure-wounds"] }
      },
    }
  });
})();
