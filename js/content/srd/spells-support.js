/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { saveSpell, buffSpell, base, inRange } = Arena.Spells.builders;
  const SK = () => Arena.Rules.SKILL_NAMES;

  const OTHERWORLDLY = /aberration|celestial|elemental|fey|fiend|undead/i;

  function commonEnemyType(battle, actor, allowed) {
    const count = {};
    for (const e of battle.enemiesOf(actor)) for (const a of e.actions) {
      const t = a.damageType || a.weapon?.type;
      if (allowed.includes(t)) count[t] = (count[t] || 0) + 1;
    }
    return Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0] || allowed[0];
  }

  function choiceBuff(o) {
    const s = buffSpell(o);
    s.run = async function (battle, actor, sel) {
      const slot = sel.slotLevel || o.level;
      const links = [];
      const ch = this.choose || o.choose;
      for (const t of sel.targets) {
        const opts = ch.options(battle, actor, t);
        const pick = opts.length === 1 ? opts[0].id : await battle.ask(actor, { title: o.name, text: ch.text(t), options: opts.map((x, i) => ({ ...x, primary: i === 0 })), ai: () => ch.ai(battle, actor, t) });
        links.push({ target: t, effect: battle.addEffect(t, o.effect, { source: actor, data: o.data(pick, actor, slot) }) });
        battle.log(`${actor.name} casts ${o.name} on ${t.name} (${opts.find(x => x.id === pick)?.label || pick}).`, { actor });
      }
      if (o.concentration && !this.noConcentration) battle.startConcentration(actor, o.name, links);
    };
    return s;
  }

  const ENERGY = ["acid", "cold", "fire", "lightning", "thunder"];
  const RESIST_TYPES = ["acid", "bludgeoning", "cold", "fire", "lightning", "necrotic", "piercing", "poison", "radiant", "slashing", "thunder"];
  const cap = s => s[0].toUpperCase() + s.slice(1);

  Arena.Effects.add({
    guided: {
      name: "Guidance", tone: "good",
      text: "Adds 1d4 to ability checks with the chosen skill.",
      checkMods(ctx, e) { if (!e.data.skill || ctx.skill === e.data.skill) ctx.bonusDice.push({ expr: "1d4", label: "Guidance" }); }
    },
    resistanceCantrip: {
      name: "Resistance (cantrip)", tone: "good",
      text: "Once per turn, damage of the chosen type is reduced by 1d4.",
      reduceIncoming(battle, c, info, e) {
        if (!(info.byType[e.data.type] > 0) || !battle.oncePerTurn(c, "resistanceCantrip")) return;
        const r = D().roll("1d4");
        info.byType[e.data.type] = Math.max(0, info.byType[e.data.type] - r.total);
        battle.log(`Resistance softens the blow on ${c.name} (−${r.total}).`, { actor: c });
      }
    },
    magicWeapon: {
      name: "Magic Weapon", tone: "good",
      text: "Its weapon attacks get a bonus to attack and damage rolls.",
      attackerMods(ctx, e) { if (ctx.action?.weapon) ctx.flatBonus.push({ value: e.data.bonus, label: "Magic Weapon" }); },
      onAttackHit(h, e) { if (h.opts.isWeapon) h.flatDamage.push({ value: e.data.bonus, type: h.main.type, label: "Magic Weapon" }); }
    },
    protectedEvilGood: {
      name: "Protection from Evil and Good", tone: "good",
      text: "Aberrations, Celestials, Elementals, Fey, Fiends and Undead have Disadvantage on attack rolls against it, and can't Charm or Frighten it.",
      targetMods(ctx) { if (OTHERWORLDLY.test(ctx.attacker.template.type || "")) ctx.dis("Protection from Evil and Good"); },
      blocksConditionFrom: (source, key) => ["charmed", "frightened"].includes(key) && OTHERWORLDLY.test(source.template?.type || ""),

      saveMods(ctx) {
        const def = ctx.against && Arena.Effects.catalog[ctx.against];
        const k = def ? def.conditionKey || ctx.against : ctx.against;
        if (["charmed", "frightened"].includes(k) && ctx.by && OTHERWORLDLY.test(ctx.by.template?.type || "")) ctx.adv("Protection from Evil and Good");
      }
    },
    beacon: {
      name: "Beacon of Hope", tone: "good",
      text: "Advantage on Wisdom saves and death saves; healing it receives is maximized.",
      saveMods(ctx) { if (ctx.ability === "wis" || ctx.ability === "death") ctx.adv("Beacon of Hope"); }
    },
    energyProtection: {
      name: "Protection from Energy", tone: "good",
      text: "Resistance to one damage type.",
      resist: (c, e) => [e.data.type]
    },
    enhancedAbility: {
      name: "Enhance Ability", tone: "good",
      text: "Advantage on ability checks with the chosen ability.",
      checkMods(ctx, e) { if (ctx.ability === e.data.ability) ctx.adv("Enhance Ability"); }
    },
    freedomOfMovement: {
      name: "Freedom of Movement", tone: "good", conditionImmune: ["paralyzed", "restrained"], ignoresDifficultTerrain: true,
      text: "Can't be Paralyzed or Restrained, can spend 5 feet of movement to escape a grapple, ignores Difficult Terrain and swims at its Speed. (Its Speed can still be reduced here.)",
      swimSpeed: c => c.baseSpeed,
      grantsActions: () => [{
        id: "freedom-slip", name: "Slip free (Freedom of Movement)", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Spend 5 feet of movement to escape a grapple.",
        usable: (b, a) => !a.effects.some(e => e.key === "grappled") ? "Not grappled" : (a.baseSpeed || 0) - (a.turn?.moved || 0) < 5 ? "Needs 5 feet of movement" : true,
        async run(battle, actor) {
          for (const e of actor.effects.filter(e => e.key === "grappled")) battle.removeEffect(actor, e);
          if (actor.turn) actor.turn.moved += 5;
          battle.log(`${actor.name} slips free of the grapple.`, { actor });
        },
        estimate: () => 8
      }]
    },
    stoneskin: {
      name: "Stoneskin", tone: "good",
      text: "Resistance to Bludgeoning, Piercing and Slashing damage.",
      resist: () => ["bludgeoning", "piercing", "slashing"]
    },
    charmedSpell: {
      name: "Charmed (spell)", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Charmed by the caster: it treats them as a friend and won't attack them. Ends if the caster or their allies damage it.",
      onDamaged(battle, c, dealt, opts, e) {
        const caster = battle.byId(e.sourceId), a = opts.attacker;
        if (opts.source?.keepsCharm && a === caster) return;
        if (caster && a && (a === caster || !battle.hostile(caster, a))) battle.removeEffect(c, e);
      },
      attackerMods(ctx, e) { if (ctx.target.id === e.sourceId) ctx.dis("Charmed (it doesn't want to attack its friend)"); }
    }
  });

  function wordsOfCreation(battle, targets) {
    const [first, ...rest] = targets;
    const ok = rest.filter(t => battle.distance(first, t) <= 10);
    for (const t of rest.filter(t => !ok.includes(t))) battle.log(`${t.name} is more than 10 ft from ${first.name}, so Words of Creation can't reach it.`, {});
    return [first, ...ok];
  }

  wordsOfCreation.validWith = (battle, actor, t, picks) => !picks.length || battle.distance(picks[0], t) <= 10 ? true : `Must be within 10 ft of ${picks[0].name} (Words of Creation)`;
  Arena.Spells.helpers.wordsOfCreation = wordsOfCreation;

  Arena.Spells.builders.choiceBuff = choiceBuff;

  const list = [
    choiceBuff({
      name: "Guidance", level: 0, range: 5, effect: "guided", concentration: true, value: 0.3,
      summary: "+1d4 to checks with a skill",
      text: "Concentration. A creature you touch adds 1d4 to ability checks with a skill you choose (for 1 minute).",
      choose: {
        text: t => `Which skill should ${t.name} get +1d4 on?`,
        options: () => Object.keys(Arena.Rules.SKILLS).map(k => ({ id: k, label: SK()[k] })),

        ai: (b, a, t) => R().checkBonus(t, "dex", "acrobatics") > R().checkBonus(t, "str", "athletics") ? "acrobatics" : "athletics"
      },
      data: skill => ({ skill }),
      aiWhen: (b, a) => b.alliesOf(a, true).some(x => x.effects.some(e => e.key === "grappled" || e.data?.escape))
    }),
    choiceBuff({
      name: "Resistance", level: 0, range: 5, effect: "resistanceCantrip", concentration: true, value: 0.8,
      summary: "−1d4 damage of one type, once per turn",
      text: "Concentration. A creature you touch reduces damage of a type you choose by 1d4, once per turn (for 1 minute).",
      choose: {
        text: t => `Which damage type should ${t.name} resist?`,
        options: () => RESIST_TYPES.map(k => ({ id: k, label: cap(k) })),
        ai: (b, a) => commonEnemyType(b, a, RESIST_TYPES)
      },
      data: type => ({ type }),
      aiWhen: (b, a) => !a.concentration
    }),
    buffSpell({
      name: "Magic Weapon", level: 2, cost: "bonus", range: 5, effect: "magicWeapon", value: 3,
      data: (actor, slot) => ({ bonus: slot >= 6 ? 3 : slot >= 3 ? 2 : 1 }),
      summary: "+1 weapon attack and damage (more at higher levels)",
      text: "Bonus Action. A weapon you touch becomes magical for 1 hour: +1 to attack and damage rolls (+2 with a level 3–5 slot, +3 with level 6+).",

      aiWhen: (b, a) => a.actions.some(x => x.weapon && !x.weapon.unarmed) && !R().hasEffect(a, "magicWeapon")
    }),
    buffSpell({
      name: "Protection from Evil and Good", level: 1, range: 5, effect: "protectedEvilGood", concentration: true, value: 4,
      summary: "Disadvantage on attacks from fiends, undead, fey…",
      text: "Concentration. A creature you touch is protected from Aberrations, Celestials, Elementals, Fey, Fiends and Undead: they have Disadvantage on attack rolls against it. They also can't Charm or Frighten it. If one of them already Charmed or Frightened it, it has Advantage on new saves against that.",
      aiWhen: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && OTHERWORLDLY.test(e.template.type || ""))
    }),
    buffSpell({
      name: "Beacon of Hope", level: 3, range: 30, effect: "beacon", count: () => 6, concentration: true, value: 1.5,
      summary: "Advantage on Wis and death saves, maximum healing",
      text: "Concentration. Any number of creatures within 30 ft have Advantage on Wisdom saves and death saves, and regain the maximum possible hit points from healing."
    }),
    choiceBuff({
      name: "Protection from Energy", level: 3, range: 5, effect: "energyProtection", concentration: true, value: 3,
      summary: "Resistance to acid, cold, fire, lightning or thunder",
      text: "Concentration. A creature you touch has Resistance to one damage type you choose: Acid, Cold, Fire, Lightning or Thunder.",
      choose: {
        text: t => `Which energy should ${t.name} resist?`,
        options: () => ENERGY.map(k => ({ id: k, label: cap(k) })),
        ai: (b, a) => commonEnemyType(b, a, ENERGY)
      },
      data: type => ({ type }),
      aiWhen: (b, a) => b.enemiesOf(a).some(e => e.actions.some(x => ENERGY.includes(x.damageType)))
    }),
    choiceBuff({
      name: "Enhance Ability", level: 2, range: 5, effect: "enhancedAbility", count: slot => slot - 1, concentration: true, value: 0.5,
      summary: "Advantage on checks with one ability",
      text: "Concentration. A creature you touch has Advantage on ability checks with an ability you choose (not Constitution). One more creature per slot level above 2nd.",
      choose: {
        text: t => `Which ability should ${t.name} excel at?`,
        options: () => R().ABILITIES.filter(a => a !== "con").map(a => ({ id: a, label: R().ABILITY_NAMES[a] })),
        ai: (b, a, t) => t.abilities.str >= t.abilities.dex ? "str" : "dex"
      },
      data: ability => ({ ability }),
      aiWhen: (b, a) => b.alliesOf(a, true).some(x => x.effects.some(e => e.key === "grappled" || e.data?.escape))
    }),
    {
      ...buffSpell({
        name: "Freedom of Movement", level: 4, range: 5, effect: "freedomOfMovement", value: 3, count: slot => slot - 3,
        summary: "Immune to Paralyzed and Restrained; slips grapples",
        text: "For 1 hour, a creature you touch can't be Paralyzed or Restrained, can spend 5 feet of movement to escape a grapple, ignores Difficult Terrain and gains a Swim Speed equal to its Speed. One more creature per slot level above 4th.",
        after: async (battle, actor, sel) => {
          for (const t of sel.targets) for (const e of t.effects.filter(x => ["paralyzed", "restrained"].includes(Arena.Effects.def(x.key).conditionKey || x.key))) battle.removeEffect(t, e);
        }
      }),

      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (t.effects.some(e => ["paralyzed", "restrained", "grappled"].includes(Arena.Effects.def(e.key).conditionKey || e.key)) ? 10 : R().hasEffect(t, "freedomOfMovement") ? 0 : 1), 0)
    },
    buffSpell({
      name: "Stoneskin", level: 4, range: 5, effect: "stoneskin", concentration: true, value: 6,
      summary: "Resistance to weapon damage",
      text: "Concentration. A creature you touch has Resistance to Bludgeoning, Piercing and Slashing damage. (The diamond dust it consumes isn't tracked.)"
    }),
    saveSpell({
      name: "Banishment", level: 4, range: 30, ability: "cha", concentration: true, count: slot => slot - 3,
      condition: { key: "banished" }, conditionValue: 16,
      text: "Concentration. A creature within 30 ft makes a Charisma save or is banished to a harmless demiplane (out of the fight while you concentrate). One more target per slot level above 4th."
    }),
    saveSpell({
      name: "Charm Person", level: 1, range: 30, ability: "wis", count: slot => slot, saveAdvantage: "you're fighting it",
      filter: t => (t.kind === "hero" || /humanoid/i.test(t.template.type || "")) ? true : "Only works on Humanoids",
      condition: { key: "charmedSpell" }, conditionValue: 3,
      text: "A Humanoid within 30 ft makes a Wisdom save (with Advantage, since you're fighting it) or is Charmed by you: it won't attack you. It ends if you or your allies damage it. One more target per slot level above 1st."
    }),
    {
      ...base({ name: "Power Word Heal", level: 9, range: 60, text: "A creature within 60 ft regains all its hit points and stops being Charmed, Frightened, Paralyzed, Poisoned or Stunned. A Prone creature can use its Reaction to stand up. (A Bard's Words of Creation adds a second creature.)" }),
      tags: ["spell", "heal"],
      target: { type: "multi", who: "ally", range: 60, distinct: true, count: actor => actor.features.some(f => f.id === "words-of-creation") ? 2 : 1, validWith: wordsOfCreation.validWith },
      summary: () => "Full healing and cures",
      validTarget: (b, a, t, from) => t.dead ? "Dead" : inRange(b, a, t, 60, from),
      async run(battle, actor, sel) {
        battle.log(`${actor.name} speaks a Power Word: Heal!`, { actor });
        for (const t of wordsOfCreation(battle, sel.targets)) {
          battle.heal(t, t.maxHp - Math.max(0, t.hp), "Power Word Heal");
          for (const e of t.effects.filter(x => ["charmed", "frightened", "paralyzed", "poisoned", "stunned"].includes(Arena.Effects.def(x.key).conditionKey || x.key))) battle.removeEffect(t, e);

          if (t.hp > 0 && R().hasEffect(t, "prone") && R().canReact(t)) { battle.removeEffect(t, "prone"); t.reactionAvailable = false; battle.log(`${t.name} springs to its feet.`, { actor: t }); }
        }
      },
      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (t.hp <= 0 ? 40 : R().isBloodied(t) ? (t.maxHp - t.hp) * 0.8 : 0), 0)
    },
    {
      ...base({ name: "Dimension Door", level: 4, text: "Teleport to a spot you can picture up to 500 ft away. You can take one willing creature within 5 ft of you: it arrives within 5 ft of you." }),
      target: { type: "point", range: 500 },
      summary: () => "Teleport up to 500 ft",
      validPoint: (b, a, p) => b.canStandAt(a, p.x, p.y) ? true : "Occupied",
      async run(battle, actor, sel) {

        const near = battle.alliesOf(actor).filter(t => t !== actor && R().isActive(t) && battle.distance(actor, t) <= 5);
        let buddy = null;
        if (near.length) {
          const id = await battle.ask(actor, { title: "Dimension Door", text: "Take a willing creature along?", options: [{ id: "none", label: "Go alone", primary: true }, ...near.map(t => ({ id: t.id, label: t.name }))], ai: () => "none" });
          buddy = near.find(t => t.id === id) || null;
        }
        battle.log(`${actor.name} steps through a Dimension Door${buddy ? ` with ${buddy.name}` : ""}.`, { actor });
        await battle.teleport(actor, sel.point.x, sel.point.y);
        if (buddy && !actor.dead) {
          const spot = Arena.Geometry.ring(actor.x, actor.y, 1).find(p => battle.canStandAt(buddy, p.x, p.y, 0));
          if (spot) await battle.teleport(buddy, spot.x, spot.y);
          else battle.log(`There's no room for ${buddy.name} beside ${actor.name}.`, { actor });
        }
      }
    }
  ];

  Arena.Spells.add(list);
})();
