/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "rogue");
  const has = (c, id) => c.features.some(f => f.id === id);
  const strikeDc = a => 8 + R().abilityMod(a, "dex") + a.prof;

  const CUNNING = [
    { id: "poison", label: "Poison", cost: 1, ok: (t) => !t.immune.includes("poison"),
      run: async (b, a, t) => {
        const s = await b.savingThrow(t, "con", strikeDc(a), { label: "Cunning Strike: Poison", against: "poisoned", by: a });
        if (!s.success) {
          b.addEffect(t, "poisoned", { source: a, data: { saveEnds: { ability: "con", dc: strikeDc(a) } } });

          for (const f of a.features) if (f.onCunningPoison) await f.onCunningPoison(b, a, t);
        }
      } },
    { id: "trip", label: "Trip", cost: 1, ok: (t) => t.size <= 2,
      run: async (b, a, t) => { const s = await b.savingThrow(t, "dex", strikeDc(a), { label: "Cunning Strike: Trip", by: a }); if (!s.success) { b.addEffect(t, "prone", { source: a }); b.log(`${t.name} is tripped and falls Prone.`, { actor: a }); } } },
    { id: "withdraw", label: "Withdraw", cost: 1, ok: () => true,
      run: async (b, a) => { if (!a.turn) return; a.turn.dashFeet += Math.floor(R().speed(a) / 2); a.turn.disengaged = true; a.turn.quietDisengage = true; b.log(`${a.name} prepares to withdraw.`, { actor: a }); } },

    { id: "stealth-attack", label: "Stealth Attack (stay hidden)", cost: 1, needs: "supreme-sneak", ok: (t, a) => !!a?._hiddenBeforeAttack,
      run: async (b, a) => { if (!a._hiddenBeforeAttack || Arena.Hiding.isHidden(a)) return; b.addEffect(a, "hidden", { source: a, data: { dc: a._hiddenBeforeAttack } }); b.log(`${a.name} stays hidden (Stealth Attack).`, { actor: a }); } },
    { id: "daze", label: "Daze", cost: 2, needs: "devious-strikes", ok: () => true,
      run: async (b, a, t) => { const s = await b.savingThrow(t, "con", strikeDc(a), { label: "Cunning Strike: Daze", by: a }); if (!s.success) b.addEffect(t, "dazed", { source: a, ends: { id: t.id, at: "end", skip: b.current() === t ? 1 : 0 } }); } },
    { id: "obscure", label: "Obscure", cost: 3, needs: "devious-strikes", ok: () => true,
      run: async (b, a, t) => { const s = await b.savingThrow(t, "dex", strikeDc(a), { label: "Cunning Strike: Obscure", against: "blinded", by: a }); if (!s.success) b.addEffect(t, "blinded", { source: a, ends: { id: t.id, at: "end", skip: b.current() === t ? 1 : 0 } }); } },
    { id: "knock-out", label: "Knock Out", cost: 6, needs: "devious-strikes", ok: () => true,
      run: async (b, a, t) => { const s = await b.savingThrow(t, "con", strikeDc(a), { label: "Cunning Strike: Knock Out", against: "unconscious", by: a }); if (!s.success) b.addEffect(t, "knockedOut", { source: a, data: { saveEnds: { ability: "con", dc: strikeDc(a) } } }); } }
  ];

  Arena.Features.add([
    {
      id: "sneak-attack", name: "Sneak Attack",
      text: "Once per turn, deal extra damage when you hit with a Finesse or ranged weapon and you have Advantage, or an ally is within 5 feet of the target (and you don't have Disadvantage).",
      async onAttackHit(h) {
        const { battle, attacker: a, target, opts, result } = h;
        if (!opts.isWeapon || !(opts.finesse || opts.mode === "ranged")) return;

        if (battle.usedThisTurn(a, "sneak")) return;
        const allyClose = battle.alliesOf(a).some(x => R().isActive(x) && !R().isIncapacitated(x) && battle.distance(x, target) <= 5);
        if (!(result.rollMode === "advantage" || (allyClose && result.rollMode !== "disadvantage"))) return;
        battle.oncePerTurn(a, "sneak");
        let dice = Number((a.template.sneakDice || "1d6").split("d")[0]);

        if (has(a, "cunning-strike") && !target.dead) {
          const picks = has(a, "improved-cunning-strike") ? 2 : 1;
          const chosen = [];
          for (let i = 0; i < picks; i++) {
            const opts2 = CUNNING.filter(o => (!o.needs || has(a, o.needs)) && o.ok(target, a) && o.cost <= dice && !chosen.includes(o));
            if (!opts2.length) break;
            const pick = await battle.ask(a, {
              title: "Cunning Strike",
              text: `Sneak Attack! You have ${dice}d6. Spend some on a Cunning Strike against ${target.name}?`,
              options: [{ id: "none", label: `Keep the damage (${dice}d6)`, primary: true }, ...opts2.map(o => ({ id: o.id, label: `${o.label} (−${o.cost}d6)` }))],
              ai: () => (i === 0 && opts2.find(o => o.id === "trip") && !R().hasEffect(target, "prone") && target.hp > 10) ? "trip" : "none"
            });
            if (pick === "none") break;
            const o = CUNNING.find(x => x.id === pick);
            dice -= o.cost;
            chosen.push(o);
            h.afterDamage.push(() => o.run(battle, a, target));
          }
        }
        if (dice > 0) h.extraDamage.push({ expr: `${dice}d6`, type: opts.damageType, label: "Sneak Attack" });

        for (const f of a.features) if (f.onSneakAttack) f.onSneakAttack(h, lvl(a), strikeDc(a));
      },

      previewDamage(battle, a, target, action, ctx) {
        const w = action.weapon;
        if (!w || !(w.finesse || w.ability === "finesse" || ctx.mode === "ranged") || battle.usedThisTurn(a, "sneak")) return 0;
        const allyClose = battle.alliesOf(a).some(x => R().isActive(x) && battle.distance(x, target) <= 5);
        return ctx.rollMode === "advantage" || (allyClose && ctx.rollMode !== "disadvantage") ? D().average(a.template.sneakDice || "1d6") : 0;
      }
    },
    {
      id: "cunning-action", name: "Cunning Action",
      text: "Bonus Action: Dash, Disengage or Hide.",
      actions: [
        Arena.Hiding.hideAction({ id: "cunning-hide", name: "Hide (Cunning Action)", cost: "bonus", tags: ["feature"], label: "Cunning Action" }),
        {
          id: "cunning-dash", name: "Dash (Cunning Action)", cost: "bonus", tags: ["feature"], target: { type: "none" },
          text: "Gain extra movement equal to your Speed.",
          async run(battle, actor) { actor.turn.dashFeet += R().speed(actor); battle.log(`${actor.name} dashes (Cunning Action).`, { actor }); }
        },
        {
          id: "cunning-disengage", name: "Disengage (Cunning Action)", cost: "bonus", tags: ["feature", "disengage"], target: { type: "none" },
          text: "Your movement doesn't provoke Opportunity Attacks this turn.",
          usable: (b, a) => a.turn.disengaged ? "Already disengaged" : true,
          async run(battle, actor) { actor.turn.disengaged = true; battle.log(`${actor.name} disengages (Cunning Action).`, { actor }); }
        }
      ]
    },
    {
      id: "steady-aim", name: "Steady Aim",
      text: "Bonus Action, only if you haven't moved this turn: Advantage on your next attack roll this turn, but your Speed becomes 0 until the end of the turn.",
      actions: [{
        id: "steady-aim", name: "Steady Aim", cost: "bonus", tags: ["feature"], target: { type: "none" },
        text: "Advantage on your next attack this turn. You can't move afterwards (unless you have Roving Aim).",
        usable: (b, a) => a.turn.moved > 0 ? "You've already moved" : true,
        async run(battle, actor) {
          battle.addEffect(actor, actor.features.some(f => f.rovingAim) ? "steadyAimRoving" : "steadyAim", { source: actor, ends: { id: actor.id, at: "end" } });
          battle.log(`${actor.name} takes careful aim.`, { actor });
        },
        estimate(battle, actor) {

          const bow = actor.actions.find(a => a.tags?.includes("ranged") && a.cost === "attack");
          if (!bow || actor.turn.attacksLeft || actor.turn.actionsLeft < 1) return 0;
          return battle.enemiesOf(actor).some(e => R().isActive(e) && bow.validTarget(battle, actor, e) === true) ? 4 : 0;
        }
      }]
    },
    K.text("thieves-cant", "Thieves' Cant", "A secret language. No effect in combat."),
    K.text("cunning-strike", "Cunning Strike", "When you deal Sneak Attack damage, trade dice for Poison, Trip or Withdraw. You'll be asked on each Sneak Attack."),
    {
      id: "uncanny-dodge", name: "Uncanny Dodge",
      text: "Reaction when an attacker you can see hits you: halve the attack's damage.",
      actions: [{
        id: "uncanny-dodge", name: "Uncanny Dodge", cost: "reaction", trigger: "incomingDamage", tags: ["feature", "reaction"],
        target: { type: "none" }, text: "Halve the damage of an attack that hits you.",
        relevant: (b, c, info) => info.fromAttack && info.total >= 4,
        prompt: (b, c, info) => `${info.attacker?.name || "An attack"} is about to deal ${info.total} damage. Use Uncanny Dodge to halve it?`,
        aiWants: (b, c, info) => info.total >= 6,
        async react(battle, c, info) { info.factor *= 0.5; battle.log(`${c.name} uses Uncanny Dodge!`, { actor: c, kind: "save" }); },
        async run() {}
      }]
    },
    { id: "reliable-talent", name: "Reliable Talent", reliableTalent: true, text: "Ability checks with a skill you're proficient in treat a d20 roll of 9 or lower as a 10." },
    K.text("improved-cunning-strike", "Improved Cunning Strike", "Use up to two Cunning Strike effects on one Sneak Attack."),
    K.text("devious-strikes", "Devious Strikes", "New Cunning Strike options: Daze (2d6), Obscure (3d6), Knock Out (6d6)."),
    K.text("slippery-mind", "Slippery Mind", "Proficiency in Wisdom and Charisma saving throws (already included)."),
    {
      id: "elusive", name: "Elusive",
      text: "No attack roll has Advantage against you unless you're Incapacitated.",
      targetMods(ctx) { if (!R().isIncapacitated(ctx.target)) ctx.noAdvantage = true; }
    },
    {
      id: "stroke-of-luck", name: "Stroke of Luck",
      text: "Once per rest, turn a failed d20 test into a 20.",
      rescueOptions(battle, c) { return K.has(c, "strokeOfLuck") ? [{ id: "stroke", label: "Stroke of Luck (make it a 20)", setD20: 20, pay: () => K.spend(c, "strokeOfLuck") }] : []; }
    },

    K.text("fast-hands", "Fast Hands", "Bonus Action: Sleight of Hand, or use an object or magic item. (Not simulated yet.)"),
    { id: "second-story-work", name: "Second-Story Work", text: "A Climb Speed equal to your Speed, and you jump using Dexterity: your Long Jumps use the better of Strength and Dexterity.", climbs: "walls" },
    K.text("supreme-sneak", "Supreme Sneak", "New Cunning Strike option, Stealth Attack (1d6): if you were hidden, the attack doesn't give you away (you're still found at the end of your turn unless you're behind Three-Quarters Cover)."),
    K.text("use-magic-device", "Use Magic Device", "You can attune to up to four magic items (already included). Its rules for charges and Spell Scrolls aren't simulated."),
    {
      id: "thiefs-reflexes", name: "Thief's Reflexes",
      text: "In the first round of combat you take two turns: one at your initiative and one at initiative − 10.",
      extraFirstTurn: true
    }
  ]);

  Arena.Effects.add({
    steadyAimRoving: {
      name: "Steady Aim", tone: "good",
      text: "Advantage on its next attack roll this turn (Roving Aim: Speed unaffected).",
      attackerMods(ctx, e) { ctx.adv("Steady Aim"); ctx.consume(e); }
    },
    dazed: {
      name: "Dazed", tone: "bad",
      text: "On its next turn it can do only one of these: move, take an action, or take a Bonus Action (it picks as the turn starts).",
      async onTurnStart(battle, c, e) {
        if (!c.turn) return;
        const pick = await battle.ask(c, {
          title: "Dazed", text: "You're Dazed: this turn you can only move, take an action, or take a Bonus Action. Which one?",
          options: [{ id: "action", label: "Take an action", primary: true }, { id: "bonus", label: "Take a Bonus Action" }, { id: "move", label: "Move" }],
          ai: () => Arena.ClassHelpers.paladin.abjuredChoice(battle, c)
        });
        if (pick !== "action") { c.turn.actionsLeft = 0; c.turn.attacksLeft = 0; }
        if (pick !== "bonus") c.turn.bonusLeft = 0;
        if (pick !== "move") battle.addEffect(c, "abjuredStill", { source: battle.byId(e.sourceId), ends: { id: c.id, at: "end" } });
        battle.log(`${c.name} is Dazed and can only ${pick === "action" ? "take an action" : pick === "bonus" ? "take a Bonus Action" : "move"} this turn.`, { actor: c });
      }
    },
    knockedOut: {
      name: "Knocked Out", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, condition: true, conditionKey: "unconscious",
      text: "Unconscious until it takes damage or succeeds on the Constitution save at the end of its turn.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    }
  });

  const sneak = l => `${Math.ceil(l / 2)}d6`;

  Arena.Classes.register({
    id: "rogue", name: "Rogue", hitDie: 8,

    startingEquipment: ["Leather Armor, 2 Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, 8 GP", "100 GP"],
    primary: ["dex"], saves: ["dex", "int"], primaryText: "Dexterity",
    skills: { count: 4, from: ["acrobatics", "athletics", "deception", "insight", "intimidation", "investigation", "perception", "persuasion", "sleight-of-hand", "stealth"] },
    tools: { grant: ["thieves-tools"] }, multiclassTools: { grant: ["thieves-tools"] },
    multiclassSkills: 1,
    armor: ["light"],
    weapons: w => w.cat === "simple" || w.props.includes("finesse") || w.props.includes("light"),
    multiclass: { armor: ["light"] },
    subclassLevel: 3, asiLevels: [4, 8, 10, 12, 16],
    features: {
      1: ["expertise", "sneak-attack", "thieves-cant", "weapon-mastery"],
      6: ["expertise"],
      2: ["cunning-action"],
      3: ["steady-aim"],
      5: ["cunning-strike", "uncanny-dodge"],
      7: ["evasion", "reliable-talent"],
      11: ["improved-cunning-strike"],
      14: ["devious-strikes"],
      15: ["slippery-mind"],
      18: ["elusive"],
      20: ["stroke-of-luck"]
    },
    resources: l => (l >= 20 ? { strokeOfLuck: 1 } : {}),
    masteries: () => 2,
    compile(ctx, e, l) {
      ctx.template.sneakDice = sneak(l);
      ctx.addSkillChoice({ key: "rogue-expertise", label: "Expertise (Rogue)", count: l >= 6 ? 4 : 2, kind: "expertise" });
      if (l >= 15) { ctx.saves.add("wis"); ctx.saves.add("cha"); }

      if (l >= 13 && e.subclass === "thief") ctx.attuneBonus = Math.max(ctx.attuneBonus || 0, 1);
    },
    table: l => ({ "Sneak Attack": sneak(l) }),
    color: "#6B4FA0",

    subclasses: {
      thief: {
        name: "Thief", source: "SRD",
        text: "Burglar and treasure hunter: quick hands, nimble climbing.",
        features: { 3: ["fast-hands", "second-story-work"], 9: ["supreme-sneak"], 13: ["use-magic-device"], 17: ["thiefs-reflexes"] }
      },
    }
  });
})();
