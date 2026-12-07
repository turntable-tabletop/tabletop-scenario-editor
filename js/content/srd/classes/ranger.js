/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice, V = () => Arena.Vision;
  const lvl = c => K.lvl(c, "ranger");
  const has = (c, id) => c.features.some(f => f.id === id);
  const wis = c => R().abilityMod(c, "wis");
  const spellDc = c => 8 + wis(c) + c.prof;
  const MARK = "hunter-s-mark";

  const marked = (a, t) => t.effects.some(e => e.key === "huntersMark" && e.sourceId === a.id);
  const markDie = a => has(a, "foe-slayer") ? "1d10" : "1d6";

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    favoredEnemy: "Favored Enemy (free Hunter's Mark)", tireless: "Tireless",
    naturesVeil: "Nature's Veil"
  });

  const druidCantrips = () => Arena.Spells.list.filter(s => s.level === 0 && s.classes?.includes("druid")).map(s => ({ id: s.id, name: s.name, text: s.notSimulated ? "not simulated yet" : (s.text || "").split(". ")[0],
    compile(ctx) { ctx.actions.push({ spell: s.id, castWith: { ability: "wis" }, source: "Druidic Warrior", classId: "ranger" }); } }));

  Arena.Features.add([
    K.text("favored-enemy", "Favored Enemy", "Hunter's Mark is always prepared, and you can cast it a few times per Long Rest without a spell slot (its own button)."),
    K.text("deft-explorer", "Deft Explorer", "Expertise in one skill (picked under Skills) and two languages."),
    K.text("druidic-warrior", "Druidic Warrior", "Instead of a Fighting Style: two Druid cantrips, cast with Wisdom."),
    { id: "roving", name: "Roving", text: "+10 ft Speed while you aren't wearing Heavy armor (already included), and a Climb Speed and Swim Speed equal to your Speed.", swimSpeed: c => c.baseSpeed, climbs: "walls" },
    {
      id: "tireless", name: "Tireless",
      text: "Magic action (Wisdom-modifier times per Long Rest): gain 1d8 + Wisdom modifier temporary hit points (at least 1).",
      actions: [{
        id: "tireless", name: "Tireless", cost: "action", resource: "tireless", tags: ["feature"], target: { type: "self" },
        text: "Gain 1d8 + Wisdom modifier temporary hit points.",
        async run(battle, actor) { const r = D().roll("1d8"); battle.giveTempHp(actor, Math.max(1, r.total + wis(actor)), "Tireless"); },

        estimate: (b, a) => (a.tempHp || 0) > 0 || b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= R().speed(a) * 2 + b.reachOf(a)) ? 0 : 2
      }]
    },
    K.text("relentless-hunter", "Relentless Hunter", "Taking damage can't break your Concentration on Hunter's Mark."),
    {
      id: "natures-veil", name: "Nature's Veil",
      text: "Bonus Action (Wisdom-modifier times per Long Rest): become Invisible until the end of your next turn.",
      actions: [{
        id: "natures-veil", name: "Nature's Veil", cost: "bonus", resource: "naturesVeil", tags: ["feature", "buff"], target: { type: "none" },
        text: "Invisible until the end of your next turn.",
        usable: (b, a) => R().hasEffect(a, "invisible") ? "Already Invisible" : true,
        async run(battle, actor) { battle.addEffect(actor, "invisible", { source: actor, ends: battle.untilEndOfNextTurn(actor) }); battle.log(`${actor.name} fades into the surroundings.`, { actor }); },
        estimate: (b, a) => R().isBloodied(a) && b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 10) ? 5 : 2
      }]
    },
    K.text("precise-hunter", "Precise Hunter", "Advantage on attack rolls against the creature marked by your Hunter's Mark."),
    { id: "feral-senses", name: "Feral Senses", text: "Blindsight 30 feet.", senses: { blindsight: 30 } },
    K.text("foe-slayer", "Foe Slayer", "Hunter's Mark deals 1d10 instead of 1d6."),

    K.text("hunters-lore", "Hunter's Lore", "You know the immunities, resistances and vulnerabilities of your Hunter's Mark target."),
    {
      id: "colossus-slayer", name: "Hunter's Prey: Colossus Slayer",
      text: "Once per turn, a weapon hit deals an extra 1d8 damage if the target is missing any hit points.",
      onAttackHit(h) {
        const { battle, attacker: a, target, opts } = h;
        if (!opts.isWeapon || target.hp >= target.maxHp || !battle.oncePerTurn(a, "colossus")) return;
        h.extraDamage.push({ expr: "1d8", type: opts.damageType, label: "Colossus Slayer" });
      },
      previewDamage: (battle, a, t, action) => action.weapon && t.hp < t.maxHp && !battle.usedThisTurn(a, "colossus") ? 4.5 : 0
    },
    {
      id: "horde-breaker", name: "Hunter's Prey: Horde Breaker",
      text: "Once on each of your turns, after attacking with a weapon, you can attack another creature within 5 feet of that target with the same weapon (a free extra attack).",
      beforeAttackRoll(battle, a, ctx) {
        if (battle.current() !== a || !a.turn || !ctx.action?.weapon || ctx.action.weapon.unarmed) return;
        a.turn.hordeFrom = { action: ctx.action, target: ctx.target };
        (a.turn.attackedIds = a.turn.attackedIds || []).push(ctx.target.id);
      },
      actions: [{
        id: "horde-breaker", name: "Horde Breaker", cost: "free", tags: ["feature"],
        target: { type: "creature", who: "enemy", range: 600 },
        text: "Attack a different creature within 5 ft of the one you just attacked, with the same weapon.",
        usable: (b, a) => !a.turn.hordeFrom ? "Attack with a weapon first" : a.turn.used.hordeBreaker ? "Already used this turn" : true,
        validTarget(b, a, t, from = a) {
          const h = a.turn?.hordeFrom;
          if (!h) return "Attack with a weapon first";
          if ((a.turn.attackedIds || []).includes(t.id)) return "Already attacked this turn";
          if (b.distance(t, h.target) > 5) return "Not within 5 ft of your last target";
          return h.action.validTarget(b, a, t, from);
        },
        async run(battle, actor, sel) {
          actor.turn.used.hordeBreaker = true;
          battle.log(`${actor.name} breaks through the horde!`, { actor });
          await actor.turn.hordeFrom.action.run(battle, actor, { targets: sel.targets, opportunity: true });
        },
        estimate: (b, a, sel, from) => a.turn?.hordeFrom ? a.turn.hordeFrom.action.estimate(b, a, sel, from) : 0
      }]
    },
    {
      id: "escape-the-horde", name: "Defensive Tactics: Escape the Horde",
      text: "Opportunity Attacks against you have Disadvantage.",
      targetMods(ctx) { if (ctx.opts?.opportunityAttack) ctx.dis("Escape the Horde"); }
    },
    {
      id: "multiattack-defense", name: "Defensive Tactics: Multiattack Defense",
      text: "When a creature hits you with an attack roll, it has Disadvantage on its other attack rolls against you this turn.",
      afterHitBy(battle, me, attacker) {
        const now = battle.current();
        if (now) battle.addEffect(attacker, "multiattackDefense", { source: me, ends: { id: now.id, at: "end" } });
      }
    },
    {
      id: "superior-hunters-prey", name: "Superior Hunter's Prey",
      text: "Once per turn, when you damage the target of your Hunter's Mark, another creature within 30 feet of it takes the mark's extra damage too.",
      onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        if (!marked(a, target) || battle.usedThisTurn(a, "superiorPrey")) return;
        const others = battle.enemiesOf(a).filter(e => e !== target && R().isActive(e) && K.near(battle, target, e, 30) && V().canSee(battle, a, e));
        if (!others.length) return;
        battle.oncePerTurn(a, "superiorPrey");
        h.afterDamage.push(async () => {
          const aiPick = others.reduce((x, y) => (y.hp < x.hp ? y : x)).id;
          const pick = others.length === 1 ? others[0].id : await battle.ask(a, {
            title: "Superior Hunter's Prey", text: "Who else takes Hunter's Mark damage?",
            options: others.map(e => ({ id: e.id, label: `${e.name} (${e.hp} HP)`, primary: e.id === aiPick })), ai: () => aiPick
          });
          const t = battle.byId(pick);
          if (!t || t.dead) return;
          const r = D().roll(markDie(a));
          await battle.dealDamage(t, r.total, "force", { attacker: a, detail: `Superior Hunter's Prey: ${r.text}` });
        });
      }
    },
    {
      id: "superior-hunters-defense", name: "Superior Hunter's Defense",
      text: "Reaction when you take damage: Resistance to that damage, and to any other damage of the same type until the end of the turn.",
      actions: [{
        id: "superior-hunters-defense", name: "Superior Hunter's Defense", cost: "reaction", trigger: "incomingDamage", tags: ["feature", "reaction"], target: { type: "none" },
        text: "Resistance to the damage you're about to take, and to that type until the end of the turn.",
        relevant: (b, me, info) => info.total >= 6,
        prompt: (b, me, info) => `You're about to take ${info.total} damage. Use Superior Hunter's Defense to resist it?`,
        aiWants: (b, me, info) => info.total >= 10,
        async react(battle, me, info) {

          const now = battle.current() || me;
          battle.addEffect(me, "huntersDefense", { source: me, ends: { id: now.id, at: "end" }, data: { types: Object.keys(info.byType) } });
          battle.log(`${me.name} rolls with the blow (Superior Hunter's Defense).`, { actor: me, kind: "save" });
        },
        async run() {}
      }]
    },

  ]);

  Arena.Effects.add({
    huntersDefense: {
      name: "Superior Hunter's Defense", tone: "good",
      label: e => `Resists ${e.data.types.join(", ")}`,
      text: "Resistance to the damage type(s) that triggered Superior Hunter's Defense, until the end of the turn.",
      resist: (c, e) => e.data.types
    },
    multiattackDefense: {
      name: "Thwarted", tone: "bad",
      text: "Disadvantage on further attack rolls this turn against the ranger who used Multiattack Defense.",
      attackerMods(ctx, e) { if (ctx.target.id === e.sourceId) ctx.dis("Multiattack Defense"); }
    },
  });

  const SKILLS = ["animal-handling", "athletics", "insight", "investigation", "nature", "perception", "stealth", "survival"];
  const PREPARED = K.column({ 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 7: 7, 9: 9, 11: 10, 13: 11, 15: 12, 17: 14, 19: 15 });
  const favored = l => K.byLevel(l, { 1: 2, 5: 3, 9: 4, 13: 5, 17: 6 });

  Arena.Classes.register({
    id: "ranger", name: "Ranger", hitDie: 10,

    startingEquipment: ["Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus (sprig of mistletoe), Explorer's Pack, 7 GP", "150 GP"],
    primary: ["dex", "wis"], saves: ["str", "dex"], primaryText: "Dexterity and Wisdom",
    skills: { count: 3, from: SKILLS }, multiclassSkills: 1,
    armor: ["light", "medium", "shield"], weapons: "martial",
    multiclass: { armor: ["light", "medium", "shield"], weapons: "martial" },
    subclassLevel: 3, asiLevels: [4, 8, 12, 16],
    spellcasting: {
      progression: "half", ability: "wis", list: "ranger",
      prepared: PREPARED,
      alwaysPrepared: () => [MARK]
    },
    features: {
      1: ["favored-enemy", "weapon-mastery"],
      2: ["deft-explorer", "fighting-style-feature"],
      5: ["extra-attack"],
      6: ["roving"],
      9: ["expertise"],
      10: ["tireless"],
      13: ["relentless-hunter"],
      14: ["natures-veil"],
      17: ["precise-hunter"],
      18: ["feral-senses"],
      20: ["foe-slayer"]
    },
    choices: [
      { key: "fightingStyle", label: "Fighting Style", level: 2, count: 1,
        options: () => K.fightingStyles([{ id: "druidic-warrior", name: "Druidic Warrior", text: "Two Druid cantrips (Wisdom) instead of a Fighting Style.", features: ["druidic-warrior"] }]) },
      { key: "druidicWarrior", label: "Druidic Warrior cantrips", level: 2, count: (l, e) => e.choices?.fightingStyle?.includes("druidic-warrior") ? 2 : 0, options: druidCantrips }
    ],
    resources: (l, ctx) => ({
      favoredEnemy: favored(l),
      ...(l >= 10 ? { tireless: Math.max(1, ctx.mod("wis")) } : {}),
      ...(l >= 14 ? { naturesVeil: Math.max(1, ctx.mod("wis")) } : {})
    }),
    attacks: l => (l >= 5 ? 2 : 1),
    masteries: () => 2,
    compile(ctx, e, l) {

      ctx.actions.push({ spell: MARK, castWith: { ability: "wis" }, freeResource: "favoredEnemy", slotless: true, label: "Hunter's Mark (Favored Enemy)", source: "Favored Enemy", classId: "ranger" });
      if (l >= 2) ctx.addSkillChoice({ key: "ranger-expertise", label: "Expertise (Deft Explorer)", count: 1, kind: "expertise" });
      if (l >= 9) ctx.addSkillChoice({ key: "ranger-expertise-9", label: "Expertise (Ranger 9)", count: 2, kind: "expertise" });
      if (l >= 6) ctx.speedBonus.push({ value: 10, text: "Roving", noHeavyArmor: true });
    },
    table: l => ({ "Favored Enemy": favored(l), "Weapon Masteries": 2 }),
    color: "#4F7A3A",

    subclasses: {
      hunter: {
        name: "Hunter", source: "SRD",
        text: "Protector against the wild's dangers: tactics for giants and hordes.",
        features: { 3: ["hunters-lore"], 11: ["superior-hunters-prey"], 15: ["superior-hunters-defense"] },
        choices: [
          { key: "huntersPrey", label: "Hunter's Prey", level: 3, count: 1, options: [
            { id: "colossus-slayer", name: "Colossus Slayer", text: "+1d8 once per turn against a wounded creature.", features: ["colossus-slayer"] },
            { id: "horde-breaker", name: "Horde Breaker", text: "A free extra attack against a creature next to your target, once per turn.", features: ["horde-breaker"] }
          ] },
          { key: "defensiveTactics", label: "Defensive Tactics", level: 7, count: 1, options: [
            { id: "escape-the-horde", name: "Escape the Horde", text: "Opportunity Attacks against you have Disadvantage.", features: ["escape-the-horde"] },
            { id: "multiattack-defense", name: "Multiattack Defense", text: "A creature that hits you has Disadvantage on its other attacks against you that turn.", features: ["multiattack-defense"] }
          ] }
        ]
      },
    }
  });
})();
