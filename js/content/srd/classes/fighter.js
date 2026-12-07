/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "fighter");

  Arena.Features.add([
    {
      id: "second-wind", name: "Second Wind",
      text: "Bonus Action: regain 1d10 + fighter level hit points.",
      actions: [{
        id: "second-wind", name: "Second Wind", cost: "bonus", resource: "secondWind", tags: ["feature", "heal"],
        target: { type: "self" },
        text: "Regain 1d10 + your fighter level hit points. With Tactical Shift (level 5) you can then move half your Speed without provoking Opportunity Attacks.",
        usable: (b, a) => a.hp < a.maxHp ? true : "Already at full health",
        async run(battle, actor) {
          const roll = D().roll(`1d10+${lvl(actor)}`);
          battle.log(`${actor.name} uses Second Wind.`, { actor, detail: roll.text });
          battle.heal(actor, roll.total, "Second Wind");
          if (actor.features.some(f => f.id === "tactical-shift")) {

            actor.turn.dashFeet += Math.floor(R().speed(actor) / 2);
            actor.turn.disengaged = true; actor.turn.quietDisengage = true;
            battle.log(`Tactical Shift: ${actor.name} can reposition safely.`, { actor });
            for (const f of actor.features) if (f.onTacticalShift) await f.onTacticalShift(battle, actor);
          }
        },
        estimate(battle, actor) {
          const avg = 5.5 + lvl(actor);
          return R().isBloodied(actor) ? Math.min(avg, actor.maxHp - actor.hp) * 0.9 : 0;
        }
      }]
    },
    {
      id: "action-surge", name: "Action Surge",
      text: "Once per turn, take one additional action (not a Magic action).",
      actions: [{
        id: "action-surge", name: "Action Surge", cost: "free", resource: "actionSurge", tags: ["feature"],
        target: { type: "none" },
        text: "Gain one additional action this turn.",
        usable: (b, a) => a.turn.used.actionSurge ? "Already used this turn" : true,
        async run(battle, actor) {
          actor.turn.used.actionSurge = true;
          actor.turn.actionsLeft++;
          actor.turn.surgeActions = (actor.turn.surgeActions || 0) + 1;
          battle.log(`${actor.name} uses Action Surge!`, { actor });
          for (const f of actor.features) if (f.onActionSurge) f.onActionSurge(battle, actor);
        },

        estimate(battle, actor) {
          const t = actor.turn;
          return t.actionsLeft === 0 && t.attacksLeft === 0 && battle.enemiesOf(actor).some(R().isActive) ? 6 : 0;
        }
      }]
    },
    {
      id: "tactical-mind", name: "Tactical Mind",
      text: "When you fail an ability check, you can spend a use of Second Wind to add 1d10 to it; if it still fails, the use isn't spent.",
      rescueOptions(battle, c, info) {
        if (info.kind !== "check" || !K.has(c, "secondWind")) return [];
        return [{ id: "tactical-mind", label: "Tactical Mind (+1d10, uses Second Wind)", add: "1d10", pay: () => K.spend(c, "secondWind"), refund: () => { c.resources.secondWind.left++; } }];
      }
    },
    K.text("tactical-shift", "Tactical Shift", "When you use Second Wind, you can move up to half your Speed without provoking Opportunity Attacks."),
    {
      id: "indomitable", name: "Indomitable",
      text: "Reroll a failed saving throw with a bonus equal to your fighter level (1–3 uses).",
      rescueOptions(battle, c, info) {
        if (info.kind !== "save" || info.ability === "death" || !K.has(c, "indomitable")) return [];
        return [{ id: "indomitable", label: `Indomitable (reroll +${lvl(c)})`, reroll: true, rerollBonus: lvl(c), pay: () => K.spend(c, "indomitable") }];
      }
    },
    K.text("tactical-master", "Tactical Master", "Swap a weapon's mastery for Push, Sap or Slow on an attack. (Not simulated yet: each weapon uses its own mastery.)"),
    K.text("two-extra-attacks", "Two Extra Attacks", "Attack three times whenever you take the Attack action."),
    K.text("three-extra-attacks", "Three Extra Attacks", "Attack four times whenever you take the Attack action."),
    {
      id: "studied-attacks", name: "Studied Attacks",
      text: "If you miss a creature, you have Advantage on your next attack roll against it before the end of your next turn.",
      async onAttackMiss(battle, c, target) {
        if (c.turn && !target.dead) battle.addEffect(target, "studied", { source: c, ends: battle.untilEndOfNextTurn(c) });
      }
    },

    K.text("improved-critical", "Improved Critical", "Your weapon and Unarmed Strike attacks score a Critical Hit on a 19 or 20."),
    {
      id: "remarkable-athlete", name: "Remarkable Athlete",
      text: "Advantage on Initiative rolls and Strength (Athletics) checks. After a Critical Hit you can move half your Speed without provoking Opportunity Attacks.",
      initiativeMods(ctx) { ctx.advantage = true; ctx.notes.push("Remarkable Athlete: advantage"); },
      checkMods(ctx) { if (ctx.skill === "athletics") ctx.adv("Remarkable Athlete"); },
      onAttackHit(h) {
        if (h.result.crit && h.attacker.turn && h.battle.current() === h.attacker) {
          h.attacker.turn.dashFeet += Math.floor(R().speed(h.attacker) / 2);
          h.attacker.turn.disengaged = true; h.attacker.turn.quietDisengage = true;
        }
      }
    },
    K.text("additional-fighting-style", "Additional Fighting Style", "A second Fighting Style feat."),
    {
      id: "heroic-warrior", name: "Heroic Warrior",
      text: "At the start of each of your turns, you gain Heroic Inspiration if you don't have it.",
      rescueOptions(battle, c) {
        const r = c.resources.heroicInspiration;

        if (c.features.some(f => f.id === "resourceful")) return [];
        return r?.left > 0 ? [{ id: "heroic", label: "Heroic Inspiration (reroll)", reroll: true, pay: () => r.left-- }] : [];
      },
      onTurnStart(battle, c) {
        const r = c.resources.heroicInspiration || (c.resources.heroicInspiration = { max: 1, left: 0 });
        if (r.left < 1) r.left = 1;
      }
    },
    K.text("superior-critical", "Superior Critical", "Your weapon and Unarmed Strike attacks score a Critical Hit on an 18–20."),
    {
      id: "survivor", name: "Survivor",
      text: "Advantage on death saves (18–20 counts as a 20). At the start of your turn, if you're Bloodied and above 0 HP, regain 5 + Con modifier hit points.",
      saveMods(ctx) { if (ctx.ability === "death") ctx.adv("Survivor"); },
      onTurnStart(battle, c) {
        if (c.hp > 0 && R().isBloodied(c)) battle.heal(c, 5 + R().abilityMod(c, "con"), "Heroic Rally");
      }
    }
  ]);

  Arena.Effects.add({
    studied: {
      name: "Studied", tone: "bad",
      text: "The Fighter who missed it has Advantage on their next attack roll against it.",
      targetMods(ctx, e) { if (ctx.attacker.id === e.sourceId) { ctx.adv("Studied Attacks"); ctx.consume(e); } }
    }
  });

  const masteryCount = l => K.byLevel(l, { 1: 3, 4: 4, 10: 5, 16: 6 });
  const attacks = l => K.byLevel(l, { 1: 1, 5: 2, 11: 3, 20: 4 });

  Arena.Classes.register({
    id: "fighter", name: "Fighter", hitDie: 10,

    startingEquipment: ["Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer's Pack, 4 GP", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, 11 GP", "155 GP"],
    primary: ["str", "dex"], primaryAny: true, saves: ["str", "con"],
    skills: { count: 2, from: ["acrobatics", "animal-handling", "athletics", "history", "insight", "intimidation", "perception", "persuasion", "survival"] },
    primaryText: "Strength or Dexterity",
    armor: ["light", "medium", "heavy", "shield"], weapons: "martial",
    multiclass: { armor: ["light", "medium", "shield"], weapons: "martial" },
    subclassLevel: 3, asiLevels: [4, 6, 8, 12, 14, 16],
    features: {
      1: ["fighting-style-feature", "second-wind", "weapon-mastery"],
      2: ["action-surge", "tactical-mind"],
      5: ["extra-attack", "tactical-shift"],
      9: ["indomitable", "tactical-master"],
      11: ["two-extra-attacks"],
      13: ["studied-attacks"],
      20: ["three-extra-attacks"]
    },
    choices: [{ key: "fightingStyle", label: "Fighting Style", level: 1, count: 1, options: () => K.fightingStyles() }],
    resources: l => ({
      secondWind: K.byLevel(l, { 1: 2, 4: 3, 10: 4 }),
      actionSurge: K.byLevel(l, { 2: 1, 17: 2 }) || 0,
      indomitable: K.byLevel(l, { 9: 1, 13: 2, 17: 3 }) || 0
    }),
    attacks,
    masteries: masteryCount,
    table: l => ({ "Second Wind": K.byLevel(l, { 1: 2, 4: 3, 10: 4 }), "Weapon Masteries": masteryCount(l), Attacks: attacks(l) }),
    color: "#3E6FB0",

    subclasses: {
      champion: {
        name: "Champion", source: "SRD",
        text: "Raw athletic power and devastating critical hits.",
        features: { 3: ["improved-critical", "remarkable-athlete"], 7: ["additional-fighting-style"], 10: ["heroic-warrior"], 15: ["superior-critical"], 18: ["survivor"] },
        choices: [{ key: "fightingStyle2", label: "Additional Fighting Style", level: 7, count: 1, options: () => K.fightingStyles() }],
        compile(ctx, e, l) { ctx.critOn = Math.min(ctx.critOn, l >= 15 ? 18 : 19); if (l >= 10) ctx.addResource("heroicInspiration", 1); }
      },
    }
  });
})();
