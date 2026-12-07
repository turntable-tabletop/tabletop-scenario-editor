/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "paladin");
  const has = (c, id) => c.features.some(f => f.id === id);
  const chaMod = c => Math.max(1, R().abilityMod(c, "cha"));
  const chaDc = c => K.dc(c, "cha");
  const auraRange = c => (lvl(c) >= 18 ? 30 : 10);

  const inAura = (owner, c) => R().isActive(owner) && !R().isIncapacitated(owner) && Arena.Geometry.distanceFt(owner, c) <= auraRange(owner);

  const duringAttack = (b, a) => a.turn && (a.turn.actionsLeft > 0 || a.turn.attackActionUsed) ? true : "Use it as you take the Attack action";
  const isDivineSmite = h => h.extraDamage.some(p => p.label === "Divine Smite");

  const CHANNEL = { id: "channel-divinity", channelDivinity: true };

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    layOnHands: "Lay on Hands (HP)", paladinsSmite: "Paladin's Smite (free)",
    faithfulSteed: "Faithful Steed (free)", holyNimbus: "Holy Nimbus"
  });

  function strikeWeapon(battle, me, target, meleeOnly = false) {
    return me.actions.filter(x => x.weapon && !x.weapon.offhand && x.cost === "attack" && (!meleeOnly || x.tags?.includes("melee")) && x.validTarget(battle, me, target) === true)
      .sort((x, y) => y.estimate(battle, me, { targets: [target] }) - x.estimate(battle, me, { targets: [target] }))[0] || null;
  }

  const RESTORING = ["blinded", "charmed", "deafened", "frightened", "paralyzed", "stunned"];
  const conditionsOn = (t, keys) => t.effects.filter(e => { const d = Arena.Effects.def(e.key); return keys.includes(d.conditionKey || e.key); });

  Arena.Features.add([
    {
      id: "lay-on-hands", name: "Lay on Hands",
      text: "A pool of healing (5 × paladin level). Bonus Action: touch a creature to restore hit points from the pool, or spend 5 to end its Poisoned condition.",
      actions: [{
        id: "lay-on-hands", name: "Lay on Hands", cost: "bonus", tags: ["feature", "heal"],
        target: { type: "creature", who: "ally", range: 5 },
        text: "Touch a creature within 5 ft: restore any number of hit points from your pool, or spend 5 points to end Poisoned (and, with Restoring Touch, other conditions).",
        usable: (b, a) => K.has(a, "layOnHands") ? true : "Pool is empty",
        validTarget(b, a, t, from = a) {
          if (t.dead) return "Dead";
          if (b.distance({ ...a, x: from.x, y: from.y }, t) > 5) return "Out of reach";
          const cures = conditionsOn(t, has(a, "restoring-touch") ? ["poisoned", ...RESTORING] : ["poisoned"]);
          return t.hp < t.maxHp || (cures.length && K.has(a, "layOnHands", 5)) ? true : "Nothing to heal";
        },
        async run(battle, actor, sel) {
          const t = sel.targets[0], pool = actor.resources.layOnHands;
          const missing = t.maxHp - Math.max(0, t.hp);
          const cures = pool.left >= 5 ? conditionsOn(t, has(actor, "restoring-touch") ? ["poisoned", ...RESTORING] : ["poisoned"]) : [];

          const want = Math.min(pool.left, missing, t.hp <= 0 ? Math.max(5, Math.ceil(pool.max / 4)) : missing);
          const amounts = [...new Set([1, 5, 10, Math.floor(missing / 2), want, missing, pool.left].map(n => Math.min(n, pool.left, missing)).filter(n => n > 0))].sort((x, y) => x - y);
          const options = [
            ...amounts.map(n => ({ id: `heal-${n}`, label: `Restore ${n} HP${n === missing ? " (full)" : ""}`, primary: n === Math.min(missing, pool.left) })),
            ...cures.map(e => ({ id: `cure-${e.key}`, label: `End ${Arena.Effects.def(e.key).name} (5 points)` }))
          ];
          const pick = await battle.ask(actor, {
            title: "Lay on Hands", text: `${pool.left} points left in your pool. ${t.name} is missing ${missing} hit points.`, options,

            ai: () => {
              const bad = cures.find(e => ["paralyzed", "stunned"].includes(Arena.Effects.def(e.key).conditionKey || e.key));
              if (bad) return `cure-${bad.key}`;
              return `heal-${want}`;
            }
          });
          if (pick.startsWith("cure-")) {
            const e = cures.find(x => `cure-${x.key}` === pick);
            pool.left -= 5;
            battle.removeEffect(t, e);
            battle.log(`${actor.name} lays on hands: ${t.name} is no longer ${Arena.Effects.def(e.key).name}.`, { actor });
          } else {
            const n = Number(pick.slice(5));
            pool.left -= n;
            battle.log(`${actor.name} lays on hands.`, { actor, detail: `${pool.left} points left` });
            battle.heal(t, n, "Lay on Hands");
          }
        },
        estimate(battle, actor, sel) {
          const t = sel.targets[0];
          if (t.hp <= 0) return 22;
          if (conditionsOn(t, ["paralyzed", "stunned"]).length && has(actor, "restoring-touch") && K.has(actor, "layOnHands", 5)) return 12;
          return R().isBloodied(t) ? Math.min(actor.resources.layOnHands.left, t.maxHp - t.hp) / 3 : 0;
        }
      }]
    },
    K.text("paladins-smite", "Paladin's Smite", "Divine Smite is always prepared, and once per Long Rest you can cast it without a spell slot."),
    K.text("divine-sense", "Divine Sense", "Channel Divinity: sense Celestials, Fiends and Undead nearby. (No effect in a fight here.)"),
    K.text("faithful-steed", "Faithful Steed", "Find Steed is always prepared and can be cast once per Long Rest without a slot (its own button)."),
    K.text("blessed-warrior", "Blessed Warrior", "Instead of a Fighting Style: two Cleric cantrips, cast with Charisma."),
    {
      id: "aura-of-protection", name: "Aura of Protection",
      text: "You and allies within 10 ft (30 ft from level 18) add your Charisma modifier (minimum +1) to saving throws, while you aren't Incapacitated. Auras from several paladins don't stack.",
      allySaveMods(ctx, owner) {
        if (!inAura(owner, ctx.creature)) return;
        const v = chaMod(owner);
        const old = ctx.flatBonus.find(b => b.label === "Aura of Protection");
        if (old) old.value = Math.max(old.value, v);
        else ctx.flatBonus.push({ value: v, label: "Aura of Protection" });
      }
    },
    {
      id: "abjure-foes", name: "Abjure Foes",
      text: "Channel Divinity, Magic action: up to your Charisma modifier of creatures within 60 ft make a Wisdom save or are Frightened for 1 minute or until they take damage. While Frightened this way, on its turn each can only move, take an action or take a Bonus Action (one of them), and can't take Reactions.",
      actions: [{
        id: "abjure-foes", name: "Abjure Foes", cost: "action", resource: "channelDivinity", tags: ["feature", "save"],
        target: { type: "multi", who: "enemy", range: 60, distinct: true, count: actor => chaMod(actor) },
        text: "Up to Charisma-modifier creatures within 60 ft: Wisdom save or Frightened (ends if they take damage).",
        validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 60 && Arena.Geometry.lineOfSight(b.grid, { ...a, x: from.x, y: from.y }, t) ? true : "Out of range",
        async run(battle, actor, sel) {
          battle.log(`${actor.name} presents a holy symbol and abjures their foes!`, { actor });
          for (const t of sel.targets) {
            const s = await battle.savingThrow(t, "wis", chaDc(actor), { label: "Abjure Foes", against: "frightened", by: actor, source: CHANNEL });
            if (!s.success) battle.addEffect(t, "abjured", { source: actor });
          }
        },
        estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + b.failChance(t, "wis", chaDc(a), "frightened", a) * Math.min(t.hp, 30) / 6, 0)
      }]
    },
    {
      id: "aura-of-courage", name: "Aura of Courage",
      text: "You and allies in your aura can't be Frightened, and a Frightened ally who enters it isn't affected by the fear while it stays there.",
      allyConditionImmune: (c, owner) => inAura(owner, c) ? ["frightened"] : []
    },
    {
      id: "radiant-strikes", name: "Radiant Strikes",
      text: "Your melee weapon attacks and Unarmed Strikes deal an extra 1d8 Radiant damage on a hit.",
      onAttackHit(h) { if ((h.opts.isWeapon || h.opts.isUnarmed) && h.opts.mode === "melee") h.extraDamage.push({ expr: "1d8", type: "radiant", label: "Radiant Strikes" }); },
      previewDamage: (b, a, t, action) => action.weapon && action.tags?.includes("melee") ? 4.5 : 0
    },
    K.text("restoring-touch", "Restoring Touch", "Lay on Hands can also end Blinded, Charmed, Deafened, Frightened, Paralyzed or Stunned (5 points each)."),
    K.text("aura-expansion", "Aura Expansion", "Your auras reach 30 feet."),

    {
      id: "sacred-weapon", name: "Sacred Weapon",
      text: "Channel Divinity, as you take the Attack action: for 10 minutes, add your Charisma modifier (minimum +1) to attack rolls with melee weapons, and their damage can be Radiant.",
      actions: [{
        id: "sacred-weapon", name: "Sacred Weapon", cost: "free", resource: "channelDivinity", tags: ["feature"], target: { type: "none" },
        text: "For 10 minutes, +Charisma to melee weapon attack rolls; the damage can be Radiant (used when that's better).",
        usable: (b, a) => R().hasEffect(a, "sacredWeapon") ? "Already active" : duringAttack(b, a),
        async run(battle, actor) { battle.addEffect(actor, "sacredWeapon", { source: actor, data: { bonus: chaMod(actor) } }); battle.log(`${actor.name}'s weapon blazes with holy light.`, { actor }); },
        estimate: (b, a) => R().hasEffect(a, "sacredWeapon") || !b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 30) ? 0 : 3 + chaMod(a)
      }]
    },
    {
      id: "aura-of-devotion", name: "Aura of Devotion",
      text: "You and allies in your aura can't be Charmed.",
      allyConditionImmune: (c, owner) => inAura(owner, c) ? ["charmed"] : []
    },
    {
      id: "smite-of-protection", name: "Smite of Protection",
      text: "When you cast Divine Smite, you and allies in your aura have Half Cover (+2 AC and Dexterity saves) until the start of your next turn.",
      async afterSmite(battle, c, target, slot, h) {
        if (!isDivineSmite(h)) return;
        for (const a of battle.alliesOf(c, true)) if (inAura(c, a)) battle.addEffect(a, "halfCover", { source: c, ends: { id: c.id, at: "start" } });
        battle.log(`${c.name}'s smite shields their allies (Half Cover).`, { actor: c });
      }
    },
    {
      id: "holy-nimbus", name: "Holy Nimbus",
      text: "Bonus Action, once per Long Rest (or a level 5 slot): for 10 minutes, enemies that start their turn within 30 ft take Radiant damage equal to your Charisma modifier + Proficiency Bonus, and you have Advantage on saves against Fiends and Undead.",
      actions: [{
        id: "holy-nimbus", name: "Holy Nimbus", cost: "bonus", resource: "holyNimbus", resourceSlot: 5, tags: ["feature"], target: { type: "none" },
        text: "For 10 minutes: enemies starting their turn within 30 ft take Cha + PB Radiant damage; Advantage on saves against Fiends and Undead.",
        usable: (b, a) => R().hasEffect(a, "holyNimbus") ? "Already active" : true,
        async run(battle, actor) { battle.addEffect(actor, "holyNimbus", { source: actor }); battle.log(`${actor.name} shines with a Holy Nimbus!`, { actor }); },
        estimate: (b, a) => R().hasEffect(a, "holyNimbus") ? 0 : b.enemiesOf(a).filter(e => R().isActive(e) && b.distance(a, e) <= 30).length * 4 + 2
      }]
    },

  ]);

  function abjuredChoice(battle, c) {
    const canHitNow = battle.enemiesOf(c).some(t => R().isActive(t) && c.actions.some(a => a.cost === "attack" || a.cost === "action" ? a.validTarget?.(battle, c, t) === true : false));
    if (canHitNow) return "action";
    const bonusUse = c.actions.some(a => a.cost === "bonus" && !a.trigger && battle.canUse?.(c, a) === true && (a.tags?.includes("heal") || a.tags?.includes("spell")));
    return bonusUse && battle.enemiesOf(c).every(t => battle.distance(c, t) > 60) ? "bonus" : "move";
  }

  Arena.Effects.add({
    abjured: {
      name: "Abjured", tone: "bad", condition: true, conditionKey: "frightened", endsOnDamage: true,
      text: "Frightened by Abjure Foes until it takes damage: Disadvantage on attacks and checks. On its turn it can only move, take an action or take a Bonus Action (it picks one as the turn starts), and it can't take Reactions.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      async onTurnStart(battle, c, e) {
        if (!c.turn) return;
        c.reactionAvailable = false;
        e.data.lockedReaction = true;
        const pick = await battle.ask(c, {
          title: "Abjure Foes", text: "You're abjured: this turn you can only move, take an action, or take a Bonus Action. Which one?",
          options: [{ id: "action", label: "Take an action", primary: true }, { id: "bonus", label: "Take a Bonus Action" }, { id: "move", label: "Move" }],
          ai: () => abjuredChoice(battle, c)
        });
        if (pick !== "action") { c.turn.actionsLeft = 0; c.turn.attacksLeft = 0; }
        if (pick !== "bonus") c.turn.bonusLeft = 0;
        if (pick !== "move") battle.addEffect(c, "abjuredStill", { source: battle.byId(e.sourceId), ends: { id: c.id, at: "end" } });
        battle.log(`${c.name} is abjured and can only ${pick === "action" ? "take an action" : pick === "bonus" ? "take a Bonus Action" : "move"} this turn.`, { actor: c });
      },
      onTurnEnd(battle, c, e) { if (e.data.lockedReaction) { c.reactionAvailable = true; e.data.lockedReaction = false; } }
    },
    abjuredStill: {
      name: "Abjured (can't move)", tone: "bad", speedZero: true,
      text: "Chose not to move this turn (Abjure Foes)."
    },
    sacredWeapon: {
      name: "Sacred Weapon", tone: "good",
      text: "Adds the paladin's Charisma modifier to melee weapon attack rolls; the damage can be Radiant. The weapon sheds Bright Light 20 ft and Dim Light 20 ft more.",
      light: { bright: 20, dim: 20 },
      attackerMods(ctx, e) { if (ctx.mode === "melee" && ctx.action?.weapon) ctx.flatBonus.push({ value: e.data.bonus, label: "Sacred Weapon" }); },
      onAttackHit(h) {

        if (h.opts.isWeapon && h.opts.mode === "melee" && h.battle.damageMultiplier(h.target, "radiant") > h.battle.damageMultiplier(h.target, h.main.type)) h.main.type = "radiant";
      }
    },
    halfCover: {
      name: "Half Cover", tone: "good", acBonus: 2, cover: 2,
      text: "+2 AC and Dexterity saving throws (Smite of Protection).",
      saveMods(ctx) { if (ctx.ability === "dex") ctx.flatBonus.push({ value: 2, label: "Half Cover" }); }
    },
    holyNimbus: {
      name: "Holy Nimbus", tone: "good",
      text: "Your aura is filled with sunlight (Bright Light 30 ft). Enemies that start their turn within 30 ft take Radiant damage; Advantage on saves against Fiends and Undead.",
      light: { bright: 30, sunlight: true },
      saveMods(ctx) { if (ctx.by && /fiend|undead/i.test(ctx.by.template.type || "")) ctx.adv("Holy Nimbus"); },
      async enemyTurnStart(battle, enemy, owner) {
        if (battle.distance(owner, enemy) > 30 || !R().isActive(enemy)) return;
        await battle.dealDamage(enemy, chaMod(owner) + owner.prof, "radiant", { attacker: owner, detail: "Holy Nimbus" });
      }
    }
  });

  const PREPARED = K.column({ 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 7: 7, 9: 9, 11: 10, 13: 11, 15: 12, 17: 14, 19: 15 });

  const clericCantrips = () => Arena.Spells.list.filter(s => s.level === 0 && s.classes?.includes("cleric")).map(s => ({ id: s.id, name: s.name, text: s.notSimulated ? "not simulated yet" : (s.text || "").split(". ")[0],
    compile(ctx) { ctx.actions.push({ spell: s.id, castWith: { ability: "cha" }, source: "Blessed Warrior", classId: "paladin" }); } }));

  (Arena.ClassHelpers = Arena.ClassHelpers || {}).paladin = { duringAttack, strikeWeapon, abjuredChoice };

  Arena.Classes.register({
    id: "paladin", name: "Paladin", hitDie: 10,

    startingEquipment: ["Chain Mail, Shield, Longsword, 6 Javelins, Holy Symbol, Priest's Pack, 9 GP", "150 GP"],
    primary: ["str", "cha"], saves: ["wis", "cha"], primaryText: "Strength and Charisma",
    skills: { count: 2, from: ["athletics", "insight", "intimidation", "medicine", "persuasion", "religion"] },
    armor: ["light", "medium", "heavy", "shield"], weapons: "martial",
    multiclass: { armor: ["light", "medium", "shield"], weapons: "martial" },
    subclassLevel: 3,
    spellcasting: {
      progression: "half", ability: "cha", list: "paladin",
      prepared: PREPARED,
      alwaysPrepared: l => [...(l >= 2 ? ["divine-smite"] : []), ...(l >= 5 ? ["find-steed"] : [])]
    },
    features: {
      1: ["lay-on-hands", "weapon-mastery"],
      2: ["fighting-style-feature", "paladins-smite"],
      3: ["channel-divinity-paladin", "divine-sense"],
      5: ["extra-attack", "faithful-steed"],
      6: ["aura-of-protection"],
      9: ["abjure-foes"],
      10: ["aura-of-courage"],
      11: ["radiant-strikes"],
      14: ["restoring-touch"],
      18: ["aura-expansion"]
    },
    choices: [
      { key: "fightingStyle", label: "Fighting Style", level: 2, count: 1,
        options: () => K.fightingStyles([{ id: "blessed-warrior", name: "Blessed Warrior", text: "Two Cleric cantrips (Charisma) instead of a Fighting Style.", features: ["blessed-warrior"] }]) },
      { key: "blessedWarrior", label: "Blessed Warrior cantrips", level: 2, count: (l, e) => e.choices?.fightingStyle?.includes("blessed-warrior") ? 2 : 0, options: clericCantrips }
    ],
    resources: l => ({ layOnHands: 5 * l, ...(l >= 2 ? { paladinsSmite: 1 } : {}), ...(l >= 5 ? { faithfulSteed: 1 } : {}), ...(l >= 3 ? { channelDivinity: l >= 11 ? 3 : 2 } : {}) }),
    attacks: l => (l >= 5 ? 2 : 1),
    masteries: () => 2,
    compile(ctx, e, l) {

      if (l >= 2) ctx.actions.push({ spell: "divine-smite", castWith: { ability: "cha" }, freeResource: "paladinsSmite", slotless: true, source: "Paladin's Smite", classId: "paladin" });

      if (l >= 5 && Arena.Spells.byId["find-steed"]) ctx.spellActions.push({ spell: "find-steed", castWith: { ability: "cha" }, freeResource: "faithfulSteed", slotless: true, notPrepared: true, source: "Faithful Steed", classId: "paladin" });
    },
    table: l => ({ "Channel Divinity": l >= 3 ? (l >= 11 ? 3 : 2) : "–", "Lay on Hands": 5 * l }),
    color: "#C9A227",

    subclasses: {
      devotion: {
        name: "Oath of Devotion", source: "SRD",
        text: "Honesty, courage and compassion: the ideal of the knight in shining armor.",
        features: { 3: ["sacred-weapon"], 7: ["aura-of-devotion"], 15: ["smite-of-protection"], 20: ["holy-nimbus"] },
        spells: { 3: ["protection-from-evil-and-good", "shield-of-faith"], 5: ["aid", "zone-of-truth"], 9: ["beacon-of-hope", "dispel-magic"], 13: ["freedom-of-movement", "guardian-of-faith"], 17: ["commune", "flame-strike"] },
        resources: l => (l >= 20 ? { holyNimbus: 1 } : {})
      },
    }
  });

  Arena.Features.add([K.text("channel-divinity-paladin", "Channel Divinity", "Two uses (three from level 11) for Divine Sense, Abjure Foes and your Oath's options. They come back on a Short Rest.")]);
})();
