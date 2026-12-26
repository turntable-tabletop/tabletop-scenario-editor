(function () {
  "use strict";

  const GRAPPLE_ESCAPE = [{ ability: "str", skill: "athletics" }, { ability: "dex", skill: "acrobatics" }];

  const catalog = {

    prone: {
      name: "Prone", tone: "bad", condition: true,
      text: "Attack rolls against it have Advantage within 5 feet, Disadvantage from farther away. Its own attacks have Disadvantage. Standing up costs half its Speed.",

      attackerMods(ctx) { if (!ctx.attacker.features?.some(f => f.proneFighter)) ctx.dis("attacker is Prone"); },
      targetMods(ctx) {
        if (ctx.distance > 5) ctx.dis("target is Prone and far away");
        else if (!ctx.target.features?.some(f => f.proneFighter)) ctx.adv("target is Prone");
      }
    },
    unconscious: {
      name: "Unconscious", tone: "bad", incapacitated: true, speedZero: true,
      text: "Incapacitated and Prone. Fails Strength and Dexterity saves. Attacks against it have Advantage, and hits from within 5 feet are critical hits.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    frightened: {
      name: "Frightened", tone: "bad", condition: true,
      text: "Disadvantage on attack rolls and ability checks while the source of fear is in line of sight. Can't willingly move closer to it.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); }
    },
    incapacitated: {
      name: "Incapacitated", tone: "bad", incapacitated: true, condition: true,
      text: "Can't take actions, bonus actions or reactions."
    },
    poisoned: {
      name: "Poisoned", tone: "bad", condition: true,
      text: "Disadvantage on attack rolls and ability checks.",
      attackerMods(ctx) { ctx.dis("attacker is Poisoned"); },
      checkMods(ctx) { ctx.dis("Poisoned"); }
    },
    paralyzed: {
      name: "Paralyzed", tone: "bad", incapacitated: true, speedZero: true, condition: true,
      text: "Incapacitated and can't move. Fails Strength and Dexterity saves. Attacks against it have Advantage, and hits from within 5 feet are critical hits.",
      targetMods(ctx) { ctx.adv("target is Paralyzed"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    stunned: {
      name: "Stunned", tone: "bad", incapacitated: true, condition: true,
      text: "Incapacitated (no actions, Bonus Actions or Reactions; it can still move). Fails Strength and Dexterity saves. Attack rolls against it have Advantage.",
      targetMods(ctx) { ctx.adv("target is Stunned"); },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    restrained: {
      name: "Restrained", tone: "bad", speedZero: true, condition: true,
      text: "Speed 0. Attacks against it have Advantage, its own attacks have Disadvantage, and it has Disadvantage on Dexterity saves.",
      attackerMods(ctx) { ctx.dis("attacker is Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); }
    },
    grappled: {
      name: "Grappled", tone: "bad", speedZero: true, condition: true,
      text: "Speed 0, and Disadvantage on attacks against anyone but the grappler. Use the Escape action to break free.",

      attackerMods(ctx, e) { if (ctx.target.id !== e.sourceId) ctx.dis("Grappled"); },

      onRemove(battle, c, e) { for (const x of c.effects.filter(x => x !== e && x.data?.whileGrappledBy === e.sourceId)) battle.removeEffect(c, x); },
      grantsActions: (e, c) => [{
        id: "escape-grapple", name: "Escape Grapple", cost: "action", tags: ["basic"], target: { type: "none" },
        text: `Make a Strength (Athletics) or Dexterity (Acrobatics) check (DC ${e.data.dc}) to end the grapple.`,
        async run(battle, actor) {
          const s = await battle.abilityCheck(actor, "str", e.data.dc, { options: GRAPPLE_ESCAPE, label: "escape the grapple", by: battle.byId(e.sourceId), dis: e.data.escapeDis || null });
          if (s.success) { battle.removeEffect(actor, e); battle.log(`${actor.name} breaks free.`, { actor }); }
        },
        estimate: (battle, actor) => 9 * battle.checkChance(actor, GRAPPLE_ESCAPE, e.data.dc)
      }]
    },
    blinded: {
      name: "Blinded", tone: "bad", condition: true,
      text: "Can't see. Its attacks have Disadvantage; attacks against it have Advantage.",
      attackerMods(ctx) { ctx.dis("attacker is Blinded"); },
      targetMods(ctx) { ctx.adv("target is Blinded"); }
    },
    invisible: {
      name: "Invisible", tone: "good", condition: true,
      text: "Can't be seen. Its attacks have Advantage; attacks against it have Disadvantage.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    },
    charmed: {
      name: "Charmed", tone: "bad", condition: true,
      text: "Can't attack the creature that charmed it.",
      attackerMods(ctx, e) { if (ctx.target.id === e.sourceId) ctx.dis("Charmed (can't really attack its charmer)"); }
    },
    turned: {
      name: "Turned", tone: "bad", incapacitated: true, endsOnDamage: true, condition: true, conditionKey: "frightened",
      text: "Frightened and Incapacitated by Turn Undead: it moves as far from the turner as it can on its turns. Ends if it takes damage.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); }
    },
    burning: {
      name: "Burning", tone: "bad",
      text: "Takes fire damage at the start of each of its turns until it puts the flames out (an action).",
      grantsActions: (e) => [{
        id: "extinguish", name: "Put out the flames", cost: "action", tags: ["basic"], target: { type: "none" },
        text: "Use your action to douse the fire (Burning ends).",
        async run(battle, actor) { battle.removeEffect(actor, e); battle.log(`${actor.name} puts out the flames.`, { actor }); },
        estimate: () => 4
      }],
      async onTurnStart(battle, c, e) {
        const r = Arena.Dice.roll(e.data.damage || "1d4");
        await battle.dealDamage(c, r.total, "fire", { detail: `Burning: ${r.text}` });
      }
    },

    petrified: {
      name: "Petrified", tone: "bad", incapacitated: true, speedZero: true, condition: true,
      text: "Turned to stone: Incapacitated and can't move. Fails Strength and Dexterity saves, Resistance to all damage, immune to the Poisoned condition. Attack rolls against it have Advantage.",
      resist: () => ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "psychic", "poison", "radiant", "slashing", "thunder"],
      conditionImmune: ["poisoned"],
      targetMods(ctx) { ctx.adv("target is Petrified"); },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    deafened: {
      name: "Deafened", tone: "bad", condition: true,
      text: "Can't hear (no effect on fighting here)."
    },

    dodging: {
      name: "Dodging", tone: "good",
      text: "Attack rolls against it have Disadvantage, and it has Advantage on Dexterity saves. Ends at the start of its next turn.",
      targetMods(ctx) { ctx.dis("target is Dodging"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.adv("Dodging"); }
    },

    blessed: {
      name: "Blessed", tone: "good",
      text: "Adds 1d4 to attack rolls and saving throws.",
      attackerMods(ctx) { ctx.bonusDice.push({ expr: "1d4", label: "Bless" }); },
      saveMods(ctx) { ctx.bonusDice.push({ expr: "1d4", label: "Bless" }); }
    },
    shielded: {
      name: "Shield", tone: "good", acBonus: 5,
      text: "+5 AC until the start of the caster's next turn."
    },
    shieldOfFaith: {
      name: "Shield of Faith", tone: "good", acBonus: 2,
      text: "+2 AC while the caster concentrates."
    },
    guidingBolt: {
      name: "Guiding Bolt", tone: "bad",
      text: "The next attack roll against it has Advantage.",
      targetMods(ctx, e) { ctx.adv("Guiding Bolt"); ctx.consume(e); }
    },
    rayOfFrost: {
      name: "Chilled", tone: "bad", speedPenalty: 10,
      text: "Speed reduced by 10 feet (Ray of Frost)."
    },
    shockingGrasp: {
      name: "Jolted", tone: "bad", noReactions: true,
      text: "Can't take reactions (Shocking Grasp)."
    },
    chillTouch: {
      name: "Grave Chill", tone: "bad", noHealing: true,
      text: "Can't regain hit points (Chill Touch)."
    },
    longstrider: {
      name: "Longstrider", tone: "good", speedBonus: 10,
      text: "+10 feet of Speed."
    },
    spiritGuardians: {
      name: "Spirit Guardians", tone: "good",
      text: "Enemies within 15 feet have their Speed halved, and take damage when they enter the area or end their turn in it (Wisdom save for half).",
      aura: { radius: 15 }
    },

    exhaustion: {
      name: "Exhaustion", tone: "bad",
      label: e => `Exhaustion ${e.data.level || 1}`,
      text: "Each level of Exhaustion: −2 to D20 Tests (attack rolls, ability checks, saving throws) and −5 ft of Speed. Level 6 is death. A Long Rest removes one level.",
      speedReduction: (c, e) => 5 * (e.data.level || 1),
      attackerMods(ctx, e) { ctx.flatBonus.push({ value: -2 * (e.data.level || 1), label: "Exhaustion" }); },
      saveMods(ctx, e) { ctx.flatBonus.push({ value: -2 * (e.data.level || 1), label: "Exhaustion" }); },
      checkMods(ctx, e) { ctx.flatBonus.push({ value: -2 * (e.data.level || 1), label: "Exhaustion" }); }
    },
    sapped: {
      name: "Sapped", tone: "bad",
      text: "Disadvantage on its next attack roll (Sap mastery).",
      attackerMods(ctx, e) { ctx.dis("Sapped"); ctx.consume(e); }
    },
    slowed: {
      name: "Slowed", tone: "bad", speedPenalty: 10,
      text: "Speed reduced by 10 feet (Slow mastery)."
    },
    vexed: {
      name: "Vexed", tone: "bad",
      text: "The creature that vexed it has Advantage on its next attack roll against it (Vex mastery).",
      targetMods(ctx, e) { if (ctx.attacker.id === e.sourceId) { ctx.adv("Vex"); ctx.consume(e); } }
    },

    steadyAim: {
      name: "Steady Aim", tone: "good", speedZero: true,
      text: "Advantage on its next attack roll this turn. Speed is 0 until the end of the turn.",
      attackerMods(ctx, e) { ctx.adv("Steady Aim"); ctx.consume(e); }
    },

    draconicFlight: { name: "Draconic Flight", tone: "good", flySpeed: c => Arena.Rules.walkSpeed(c), text: "Spectral wings: Fly Speed equal to its Speed." },
    largeForm: {
      name: "Large Form", tone: "good", speedBonus: 10,
      text: "Goliath Large Form: Large, +10 feet of Speed and Advantage on Strength checks.",
      checkMods(ctx) { if (ctx.ability === "str") ctx.adv("Large Form"); },
      onRemove(battle, c, e) { if (e.data?.oldSize) battle.resize(c, e.data.oldSize); }
    },
    frostsChill: {
      name: "Frost's Chill", tone: "bad", speedPenalty: 10,
      text: "Speed reduced by 10 feet (Goliath Frost's Chill)."
    }
  };

  function def(keyName) {
    const d = catalog[keyName];
    if (!d) throw new Error(`Unknown effect "${keyName}"`);
    return d;
  }

  function add(defs) {
    for (const k of Object.keys(defs)) if (catalog[k] && catalog[k] !== defs[k]) console.warn(`Effect "${k}" is defined twice; the later definition wins.`);
    Object.assign(catalog, defs);
  }

  function firstFailure(battle, src, target, { first, then, ability, dc, label, thenSaveEnds = false }) {
    if (target.dead) return null;
    const e = battle.addEffect(target, first, { source: src });
    if (!e || e.blocked || e.sourceId !== (src?.id || null)) return e;
    battle.log(`${target.name} is ${def(first).name}.`, { actor: src });
    battle.addEffect(target, "stagedSave", { source: src, data: { first, then, ability, dc, label, thenSaveEnds, whileEffect: first, skip: battle.current() === target ? 1 : 0 } });
    return e;
  }

  catalog.zoneBlinded = {
    ...catalog.blinded, conditionKey: "blinded",
    label: e => `Blinded${e.data?.name ? ` (${e.data.name})` : ""}`,
    text: "Blinded while it stays inside the area."
  };
  catalog.stagedSave = {
    name: "Second Save Coming", tone: "bad",
    label: e => `${def(e.data.first).name}, then ${def(e.data.then).name}?`,
    text: "Repeats the save at the end of its next turn: a success ends the condition, a failure brings on the worse one (First Failure / Second Failure).",
    async onTurnEnd(battle, c, e) {
      const d = e.data;
      if (d.skip > 0) { d.skip--; return; }
      const first = c.effects.find(x => x.key === d.first && x.sourceId === e.sourceId);
      battle.removeEffect(c, e);
      if (!first || c.dead) return;
      const src = battle.byId(e.sourceId);
      const save = await battle.savingThrow(c, d.ability, d.dc, { label: d.label || def(d.then).name, against: d.then, by: src });
      battle.removeEffect(c, first);
      if (save.success) { battle.log(`${c.name} is no longer ${def(d.first).name}.`, { actor: c }); return; }
      if (battle.addEffect(c, d.then, { source: src, data: d.thenSaveEnds ? { saveEnds: { ability: d.ability, dc: d.dc } } : {} })) battle.log(`${c.name} is ${def(d.then).name}!`, { actor: src });
    }
  };

  Arena.Effects = { catalog, def, add, firstFailure };
})();
