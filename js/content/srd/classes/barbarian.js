/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "barbarian");
  const has = (c, id) => c.features.some(f => f.id === id);
  const raging = c => c.effects.find(e => e.key === "raging") || null;
  const rageDamage = c => c.template.rageDamage || 2;
  const strDc = c => 8 + R().abilityMod(c, "str") + c.prof;

  const stamp = b => `${b.round}:${b.turnIndex}`;

  const strBased = (action, c) => !!action?.weapon && action.abilityFor?.(c) === "str";
  const BPS = ["bludgeoning", "piercing", "slashing"];

  const rageHooks = c => c.features.filter(f => f.rage).map(f => f.rage);

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    rage: "Rage", intimidatingPresence: "Intimidating Presence"
  });

  async function startRage(battle, a) {
    if (a.concentration) battle.endConcentration(a, "flying into a Rage");
    const e = battle.addEffect(a, "raging", { source: a, data: { since: stamp(battle) } });
    battle.log(`${a.name} flies into a Rage!`, { actor: a });
    if (has(a, "mindless-rage")) for (const x of a.effects.filter(x => ["charmed", "frightened"].includes(Arena.Effects.def(x.key).conditionKey || x.key))) battle.removeEffect(a, x);
    if (has(a, "instinctive-pounce") && a.turn) { a.turn.dashFeet += Math.floor(R().speed(a) / 2); battle.log(`Instinctive Pounce: ${a.name} can move half their Speed more.`, { actor: a }); }
    for (const f of a.features) if (f.onRage) await f.onRage(battle, a, e);
    delete e._actions;
    battle.changed();
  }
  function endRage(battle, c, why) {
    const e = raging(c);
    if (!e) return;
    e.data.why = why;
    battle.removeEffect(c, e);
  }

  const BRUTAL = [
    { id: "staggering", label: "Staggering Blow (Disadvantage on its next save, no Opportunity Attacks)", needs: "improved-brutal-strike",
      run: async (b, a, t) => { b.addEffect(t, "staggeredSave", { source: a, ends: { id: a.id, at: "start" } }); b.addEffect(t, "staggered", { source: a, ends: { id: a.id, at: "start" } }); } },
    { id: "sundering", label: "Sundering Blow (+5 to the next attack against it by someone else)", needs: "improved-brutal-strike",
      run: async (b, a, t) => { b.addEffect(t, "sundered", { source: a, ends: { id: a.id, at: "start" } }); } },
    { id: "hamstring", label: "Hamstring Blow (−15 ft Speed)",
      run: async (b, a, t) => { b.addEffect(t, "hamstrung", { source: a, ends: { id: a.id, at: "start" } }); } },
    { id: "forceful", label: "Forceful Blow (push 15 ft, then follow)",
      run: async (b, a, t) => {
        await b.push(a, t, 15);
        if (t.dead) return;

        const feet = Math.floor(R().speed(a) / 2), from = Arena.Geometry.center(a), to = Arena.Geometry.center(t);
        const line = Arena.Geometry.rayCells(a, to.x - from.x, to.y - from.y, Math.floor(feet / 5));
        await b.reactionMove(a, feet, { title: "Forceful Blow", line, text: `Follow ${t.name}: move up to half your Speed straight toward it, without provoking Opportunity Attacks.`,
          ai: (map, ok) => line.filter(l => ok(l.x, l.y)).pop() || null });
      } }
  ];

  Arena.Features.add([
    {
      id: "rage", name: "Rage",
      text: "Bonus Action (not in Heavy armor): Resistance to Bludgeoning, Piercing and Slashing damage, extra damage on Strength attacks, Advantage on Strength checks and saves; no spells or Concentration. Lasts until the end of your next turn; keep it going each turn by attacking an enemy, forcing an enemy to save, or a Bonus Action.",
      actions: [{
        id: "rage", name: "Rage", cost: "bonus", resource: "rage", tags: ["feature", "buff"], target: { type: "none" },
        text: "Enter a Rage.",
        usable: (b, a) => a.template.heavyArmor ? "Not in Heavy armor" : raging(a) ? "Already raging" : true,
        async run(battle, actor) { await startRage(battle, actor); },

        estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= R().speed(a) * 2 + 10) ? 12 : 0
      }]
    },
    {
      id: "unarmored-defense-barbarian", name: "Unarmored Defense",
      text: "Without armor, your AC is 10 + Dexterity + Constitution modifiers (a Shield still counts; already included)."
    },
    {
      id: "danger-sense", name: "Danger Sense",
      text: "Advantage on Dexterity saving throws unless you're Incapacitated.",
      saveMods(ctx) { if (ctx.ability === "dex" && !R().isIncapacitated(ctx.creature)) ctx.adv("Danger Sense"); }
    },
    {
      id: "reckless-attack", name: "Reckless Attack",
      text: "On your first attack roll each turn you can attack recklessly: Advantage on Strength attack rolls until your next turn, but attack rolls against you have Advantage too. You'll be asked.",
      async beforeAttackRoll(battle, a, ctx) {
        const t = a.turn;
        if (!t || battle.current() !== a || ctx.opts?.opportunity) return;
        if (!t.used.recklessAsked) {
          t.used.recklessAsked = true;
          if (strBased(ctx.action, a) && await K.askUse(battle, a, "Reckless Attack", "Attack recklessly? Advantage on your Strength attacks until your next turn, but attacks against you have Advantage too.", () => !!raging(a) || !R().isBloodied(a))) {
            battle.addEffect(a, "reckless", { source: a, ends: { id: a.id, at: "start" } });
            ctx.adv("Reckless Attack");
            battle.log(`${a.name} attacks recklessly!`, { actor: a });
          }
        }

        if (has(a, "brutal-strike") && R().hasEffect(a, "reckless") && !t.used.brutal && strBased(ctx.action, a) && ctx.advantages.length && !ctx.disadvantages.length) {
          const normal = D().chanceToMeet({ bonus: (ctx.opts?.bonus || 0) + ctx.flatBonus.reduce((s, x) => s + x.value, 0), needed: battle.acWithCover(ctx.target, ctx).ac, isAttack: true });
          const dice = has(a, "improved-brutal-strike-ii") ? "2d10" : "1d10";
          if (await K.askUse(battle, a, "Brutal Strike", `Give up Advantage on this attack for Brutal Strike (+${dice} damage and a Brutal Strike effect if it hits)?`, () => normal >= 0.6)) {
            t.used.brutal = true;
            ctx.noAdvantage = true;
            ctx.brutal = true;
            battle.log(`${a.name} winds up a Brutal Strike.`, { actor: a });
          }
        }
      }
    },
    K.text("primal-knowledge", "Primal Knowledge", "An extra Barbarian skill (picked under Skills). While raging you can use Strength for some skill checks (not simulated yet)."),
    { id: "fast-movement", name: "Fast Movement", text: "+10 ft Speed while you aren't wearing Heavy armor (already included)." },
    {
      id: "feral-instinct", name: "Feral Instinct",
      text: "Advantage on Initiative rolls.",
      initiativeMods(ctx) { ctx.advantage = true; ctx.notes.push("Feral Instinct: advantage"); }
    },
    K.text("instinctive-pounce", "Instinctive Pounce", "As part of the Bonus Action you take to enter your Rage, you can move up to half your Speed."),
    {
      id: "brutal-strike", name: "Brutal Strike",
      text: "Once per turn, when you've attacked recklessly, give up Advantage on a Strength attack (you'll be asked): if it hits, +1d10 damage and a Brutal Strike effect (Forceful Blow: push 15 ft and follow; Hamstring Blow: −15 ft Speed).",
      async onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        if (!h.result.ctx?.brutal) return;
        const ii = has(a, "improved-brutal-strike-ii");
        h.extraDamage.push({ expr: ii ? "2d10" : "1d10", type: h.opts.damageType, label: "Brutal Strike" });
        const chosen = [];
        for (let i = 0; i < (ii ? 2 : 1); i++) {
          const opts = BRUTAL.filter(o => (!o.needs || has(a, o.needs)) && !chosen.includes(o));

          const allies = battle.alliesOf(a).some(x => R().isActive(x) && battle.distance(x, target) <= 30);
          const aiPick = (opts.find(o => o.id === "staggering") || opts.find(o => o.id === "sundering" && allies) || opts.find(o => o.id === "hamstring") || opts[0]).id;
          const pick = await battle.ask(a, {
            title: "Brutal Strike", text: `Brutal Strike against ${target.name}: choose an effect${ii ? ` (${i + 1} of 2)` : ""}.`,
            options: opts.map(o => ({ id: o.id, label: o.label, primary: o.id === aiPick })), ai: () => aiPick
          });
          const o = BRUTAL.find(x => x.id === pick) || opts[0];
          chosen.push(o);
          h.afterDamage.push(async () => { battle.log(`${o.label.replace(/ \(.*/, "")}!`, { actor: a }); await o.run(battle, a, target); });
        }
      }
    },
    {
      id: "relentless-rage", name: "Relentless Rage",
      text: "If you drop to 0 HP while raging (and aren't killed outright), make a DC 10 Constitution save; on a success you're at 2 × your barbarian level HP instead. The DC rises by 5 each time.",
      async onDropToZero(battle, c, info) {
        if (!raging(c) || info.overflow >= c.maxHp) return false;
        const dc = c._relentlessDc || 10;
        c._relentlessDc = dc + 5;
        const s = await battle.savingThrow(c, "con", dc, { label: "Relentless Rage" });
        if (!s.success) return false;
        c.hp = 2 * lvl(c);
        battle.log(`${c.name} refuses to fall (Relentless Rage)!`, { kind: "save" });
        return true;
      }
    },
    K.text("improved-brutal-strike", "Improved Brutal Strike", "New Brutal Strike effects: Staggering Blow (Disadvantage on its next save and no Opportunity Attacks until your next turn) and Sundering Blow (the next attack against it by someone else gets +5)."),
    K.text("persistent-rage", "Persistent Rage", "Your Rage no longer needs to be kept going each turn (it lasts the whole fight). You regain all Rage uses when you roll Initiative once per Long Rest."),
    K.text("improved-brutal-strike-ii", "Improved Brutal Strike", "Brutal Strike deals 2d10 extra damage, and you can use two different effects."),
    {
      id: "indomitable-might", name: "Indomitable Might",
      text: "If your total for a Strength check is less than your Strength score, you can use the score instead.",
      rescueOptions(battle, c, info) {
        if (info.kind !== "check" || info.ability !== "str" || info.total >= c.abilities.str) return [];
        return [{ id: "indomitable-might", label: `Indomitable Might (use your Strength ${c.abilities.str})`, flat: c.abilities.str - info.total, auto: true }];
      }
    },
    K.text("primal-champion", "Primal Champion", "+4 Strength and Constitution, to a maximum of 25 (already included)."),

    {
      id: "frenzy", name: "Frenzy",
      text: "If you attack recklessly while raging, the first creature you hit on your turn with a Strength attack takes extra damage: as many d6s as your Rage Damage bonus.",
      onAttackHit(h) {
        const { battle, attacker: a } = h;
        if (!raging(a) || !R().hasEffect(a, "reckless") || battle.current() !== a || !strBased(h.opts.source, a) || !battle.oncePerTurn(a, "frenzy")) return;
        h.extraDamage.push({ expr: `${rageDamage(a)}d6`, type: h.opts.damageType, label: "Frenzy" });
      },
      previewDamage(battle, a, target, action) {
        return raging(a) && R().hasEffect(a, "reckless") && battle.current() === a && strBased(action, a) && !battle.usedThisTurn(a, "frenzy") ? rageDamage(a) * 3.5 : 0;
      }
    },
    K.text("mindless-rage", "Mindless Rage", "Immune to Charmed and Frightened while raging; entering a Rage ends those conditions."),
    {
      id: "retaliation", name: "Retaliation",
      text: "Reaction when a creature within 5 feet damages you: make a melee attack against it.",
      actions: [{
        id: "retaliation", name: "Retaliation", cost: "reaction", trigger: "afterDamaged", tags: ["feature", "reaction"], target: { type: "none" },
        text: "Strike back at a creature within 5 feet that damaged you.",
        relevant: (b, me, info) => info.attacker && !info.attacker.dead && b.hostile(me, info.attacker) && b.distance(me, info.attacker) <= 5,
        prompt: (b, me, info) => `${info.attacker.name} damaged you. Retaliate with a melee attack?`,
        async react(b, me, info) { b.log(`${me.name} retaliates!`, { actor: me }); await K.strike(b, me, info.attacker, true); },
        async run() {}
      }]
    },
    {
      id: "intimidating-presence", name: "Intimidating Presence",
      text: "Bonus Action: creatures of your choice within 30 feet make a Wisdom save or are Frightened for 1 minute (save again at the end of each turn). Once per Long Rest, or spend a use of Rage.",
      actions: [{
        id: "intimidating-presence", name: "Intimidating Presence", cost: "bonus", tags: ["feature"], target: { type: "none" },
        text: "Enemies within 30 ft: Wisdom save or Frightened (repeats at the end of each turn). Uses a Rage if the free use is spent.",
        usable: (b, a) => K.has(a, "intimidatingPresence") || K.has(a, "rage") ? true : "No uses left",
        async run(battle, actor) {
          if (!K.spend(actor, "intimidatingPresence")) K.spend(actor, "rage");
          battle.log(`${actor.name} unleashes a terrifying roar!`, { actor });
          const dc = strDc(actor);
          for (const t of battle.enemiesOf(actor).filter(t => R().isActive(t) && K.near(battle, actor, t, 30))) {
            const s = await battle.savingThrow(t, "wis", dc, { label: "Intimidating Presence", against: "frightened", by: actor });
            if (!s.success) battle.addEffect(t, "frightened", { source: actor, data: { saveEnds: { ability: "wis", dc } } });
          }
        },
        estimate(battle, actor) {
          const v = battle.enemiesOf(actor).filter(t => R().isActive(t) && !R().hasEffect(t, "frightened") && K.near(battle, actor, t, 30))
            .reduce((s, t) => s + battle.failChance(t, "wis", strDc(actor), "frightened", actor) * 5, 0);
          return v - (K.has(actor, "intimidatingPresence") ? 0 : 3);
        }
      }]
    },
  ]);

  Arena.Effects.add({
    raging: {
      name: "Raging", tone: "good", blocksSpells: true,
      text: "Resistance to Bludgeoning, Piercing and Slashing damage; extra damage on Strength attacks; Advantage on Strength checks and saves. Can't cast spells or concentrate.",
      resist: (c, e) => R().isIncapacitated(c) ? [] : [...new Set([...BPS, ...rageHooks(c).flatMap(h => h.resist?.(c, e) || [])])],
      conditionImmune: c => has(c, "mindless-rage") ? ["charmed", "frightened"] : [],
      flySpeed: (c, e) => Math.max(0, ...rageHooks(c).map(h => h.flySpeed?.(c, e) || 0)),
      saveMods(ctx) { if (ctx.ability === "str") ctx.adv("Rage"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.adv("Rage"); },
      onAttackHit(h, e) {
        const { battle, attacker: a, target, opts } = h;
        if (!strBased(opts.source, a)) return;
        h.flatDamage.push({ value: rageDamage(a), type: opts.damageType, label: "Rage" });
        for (const r of rageHooks(a)) r.onAttackHit?.(h, e);
      },
      previewDamage: (battle, a, target, action) => strBased(action, a) ? rageDamage(a) : 0,
      allyAttackMods(ctx, me, e) { for (const r of rageHooks(me)) r.allyAttackMods?.(ctx, me, e); },
      allyDefenseMods(ctx, me, e) { for (const r of rageHooks(me)) r.allyDefenseMods?.(ctx, me, e); },
      async onTurnStart(battle, c, e) {
        if (R().isIncapacitated(c)) { endRage(battle, c, "Incapacitated"); return; }
        for (const r of rageHooks(c)) if (r.onTurnStart) await r.onTurnStart(battle, c, e);
      },

      onTurnEnd(battle, c, e) {
        if (e.data.since === stamp(battle) || has(c, "persistent-rage")) return;
        const t = c.turn;
        if (t && (t.attackedEnemy || t.forcedSave || t.used.extendRage)) return;
        endRage(battle, c, "it wasn't kept going");
      },
      onRemove(battle, c, e) { if (!c.dead) battle.log(`${c.name}'s Rage ends${e.data.why ? ` (${e.data.why})` : ""}.`, { actor: c }); },
      grantsActions: (e, c) => [
        {
          id: "extend-rage", name: "Keep Raging", cost: "bonus", tags: ["feature"], target: { type: "none" },
          text: "Use your Bonus Action to keep your Rage going this turn (attacking an enemy or forcing a save does it too).",
          usable: (b, a) => has(a, "persistent-rage") ? "Persistent Rage: no need" : e.data.since === stamp(b) ? "Your Rage just started" : (a.turn.attackedEnemy || a.turn.forcedSave || a.turn.used.extendRage) ? "Already kept going" : true,
          async run(battle, actor) { actor.turn.used.extendRage = true; battle.log(`${actor.name} keeps raging.`, { actor }); },

          estimate: (b, a) => b.enemiesOf(a).some(x => R().isActive(x) && b.distance(a, x) <= b.reachOf(a)) ? 0 : 1
        },
        ...rageHooks(c).flatMap(r => r.actions?.(e, c) || [])
      ]
    },
    reckless: {
      name: "Reckless", tone: "bad",
      text: "Advantage on Strength attack rolls, but attack rolls against it have Advantage too, until the start of its next turn.",
      attackerMods(ctx) { if (strBased(ctx.action, ctx.attacker)) ctx.adv("Reckless Attack"); },
      targetMods(ctx) { ctx.adv("target is Reckless"); }
    },
    staggeredSave: {
      name: "Staggered", tone: "bad",
      text: "Disadvantage on its next saving throw (Staggering Blow).",
      saveMods(ctx, e) { ctx.dis("Staggering Blow"); ctx.consume(e); }
    },
    staggered: {
      name: "Staggered", tone: "bad", noOpportunityAttacks: true,
      text: "Can't make Opportunity Attacks (Staggering Blow)."
    },
    sundered: {
      name: "Sundered", tone: "bad",
      text: "The next attack roll against it by anyone but the barbarian gets +5 (Sundering Blow).",
      targetMods(ctx, e) { if (ctx.attacker.id !== e.sourceId) { ctx.flatBonus.push({ value: 5, label: "Sundering Blow" }); ctx.consume(e); } }
    },
    hamstrung: {
      name: "Hamstrung", tone: "bad", speedPenalty: 15,
      text: "Speed reduced by 15 feet (Hamstring Blow)."
    },
  });

  const SKILLS = ["animal-handling", "athletics", "intimidation", "nature", "perception", "survival"];
  const rages = l => K.byLevel(l, { 1: 2, 3: 3, 6: 4, 12: 5, 17: 6 });
  const rageBonus = l => K.byLevel(l, { 1: 2, 9: 3, 16: 4 });
  const masteryCount = l => K.byLevel(l, { 1: 2, 4: 3, 10: 4 });
  const mod = s => Math.floor((s - 10) / 2);

  Arena.Classes.register({
    id: "barbarian", name: "Barbarian", hitDie: 12,

    startingEquipment: ["Greataxe, 4 Handaxes, Explorer's Pack, 15 GP", "75 GP"],
    primary: ["str"], saves: ["str", "con"], primaryText: "Strength",
    skills: { count: 2, from: SKILLS },
    armor: ["light", "medium", "shield"], weapons: "martial",
    multiclass: { armor: ["shield"], weapons: "martial" },
    subclassLevel: 3, asiLevels: [4, 8, 12, 16],
    features: {
      1: ["rage", "unarmored-defense-barbarian", "weapon-mastery"],
      2: ["danger-sense", "reckless-attack"],
      3: ["primal-knowledge"],
      5: ["extra-attack", "fast-movement"],
      7: ["feral-instinct", "instinctive-pounce"],
      9: ["brutal-strike"],
      11: ["relentless-rage"],
      13: ["improved-brutal-strike"],
      15: ["persistent-rage"],
      17: ["improved-brutal-strike-ii"],
      18: ["indomitable-might"],
      20: ["primal-champion"]
    },
    resources: l => ({ rage: rages(l) }),
    attacks: l => (l >= 5 ? 2 : 1),
    masteries: masteryCount,
    compile(ctx, e, l) {
      ctx.template.rageDamage = rageBonus(l);
      ctx.acOptions.push({ ac: s => 10 + mod(s.dex) + mod(s.con), text: "Unarmored Defense 10 + Dex + Con", shield: true });
      if (l >= 3) ctx.addSkillChoice({ key: "barbarian-primal", label: "Primal Knowledge", count: 1, from: SKILLS });
      if (l >= 5) ctx.speedBonus.push({ value: 10, text: "Fast Movement", noHeavyArmor: true });
      if (l >= 20) ctx.scoreBoosts = { ...(ctx.scoreBoosts || {}), str: (ctx.scoreBoosts?.str || 0) + 4, con: (ctx.scoreBoosts?.con || 0) + 4 };
    },
    table: l => ({ Rages: rages(l), "Rage Damage": `+${rageBonus(l)}`, "Weapon Masteries": masteryCount(l) }),
    color: "#B5452B",

    subclasses: {
      berserker: {
        name: "Path of the Berserker", source: "SRD",
        text: "Untrammeled fury: frenzied strikes and a terrifying presence.",
        features: { 3: ["frenzy"], 6: ["mindless-rage"], 10: ["retaliation"], 14: ["intimidating-presence"] },
        resources: l => (l >= 14 ? { intimidatingPresence: 1 } : {})
      },
    }
  });
})();
