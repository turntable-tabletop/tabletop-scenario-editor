/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "monk");
  const has = (c, id) => c.features.some(f => f.id === id);
  const die = c => c.template.martialDie || "1d6";
  const dieSides = c => Number(die(c).split("d")[1]);
  const focusDc = c => 8 + R().abilityMod(c, "wis") + c.prof;
  const wis = c => R().abilityMod(c, "wis");
  const unarmedOf = c => c.actions.find(x => x.id === "unarmed");
  const BPS = ["bludgeoning", "piercing", "slashing"];
  const ELEMENTS = ["acid", "cold", "fire", "lightning", "thunder"];
  const ALL_BUT_FORCE = ["acid", "bludgeoning", "cold", "fire", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  const cap = s => s[0].toUpperCase() + s.slice(1);

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    focus: "Focus Points", wholeness: "Wholeness of Body"
  });

  async function flurry(battle, a, first) {
    const strike = unarmedOf(a);
    if (!strike) return;
    const n = has(a, "heightened-focus") ? 3 : 2;
    battle.log(`${a.name} unleashes a Flurry of Blows!`, { actor: a });
    a._flurry = true;
    try {
      let t = first;
      for (let i = 0; i < n && R().isActive(a) && !battle.over; i++) {
        if (!t || t.dead || t.hp <= 0 || strike.validTarget(battle, a, t) !== true) {
          const others = battle.enemiesOf(a).filter(e => R().isActive(e) && strike.validTarget(battle, a, e) === true);
          if (!others.length) break;
          t = others.length === 1 ? others[0] : battle.byId(await battle.ask(a, {
            title: "Flurry of Blows", text: "Who takes the next strike?",
            options: others.map(e => ({ id: e.id, label: `${e.name} (${e.hp} HP)` })), ai: () => others.reduce((x, y) => (y.hp < x.hp ? y : x)).id
          }));
        }
        await strike.run(battle, a, { targets: [t], opportunity: true });
      }
    } finally { a._flurry = false; }
  }

  const focusPair = (id, name, freeText, focusText, free, withFocus, extra = {}) => [
    { id, name, cost: "bonus", tags: ["feature", ...(extra.tags || [])], target: { type: "none" }, text: freeText, usable: extra.usable, async run(b, a) { await free(b, a); } },
    { id: `${id}-focus`, name: `${name} (1 Focus)`, cost: "bonus", resource: "focus", tags: ["feature", ...(extra.focusTags || [])], target: { type: "none" }, text: focusText, async run(b, a) { await withFocus(b, a); }, estimate: extra.estimate }
  ];
  const dash = (b, a) => { a.turn.dashFeet += R().speed(a); a.turn.used.stepOfWind = true; };
  const disengage = a => { a.turn.disengaged = true; };

  Arena.Features.add([
    K.text("martial-arts", "Martial Arts", "Without armor or a Shield: your Unarmed Strikes and Monk weapons (Simple melee and Light Martial melee weapons) use the Martial Arts die and the better of Strength and Dexterity, and you can make an Unarmed Strike as a Bonus Action (already included)."),
    K.text("unarmored-defense-monk", "Unarmored Defense", "Without armor or a Shield, your AC is 10 + Dexterity + Wisdom modifiers (already included)."),
    {
      id: "monks-focus", name: "Monk's Focus",
      text: "Focus Points (one per monk level) fuel Flurry of Blows (two Unarmed Strikes as a Bonus Action), Patient Defense (Disengage, or Disengage and Dodge for 1 point) and Step of the Wind (Dash, or Dash and Disengage for 1 point).",
      actions: [
        {
          id: "flurry-of-blows", name: "Flurry of Blows", cost: "bonus", resource: "focus", tags: ["feature"],
          target: { type: "creature", who: "enemy", range: 5 },
          text: "Spend 1 Focus Point: two Unarmed Strikes (three from level 10).",
          validTarget: (b, a, t, from = a) => unarmedOf(a)?.validTarget(b, a, t, from) ?? "No Unarmed Strike",
          async run(battle, actor, sel) { await flurry(battle, actor, sel.targets[0]); },
          estimate: (b, a, sel, from) => (unarmedOf(a)?.estimate(b, a, sel, from) || 0) * (has(a, "heightened-focus") ? 3 : 2) - 3
        },
        ...focusPair("patient-defense", "Patient Defense", "Disengage.", "Disengage and Dodge (from level 10, also gain temporary hit points: two rolls of your Martial Arts die).",
          (b, a) => { disengage(a); b.log(`${a.name} disengages (Patient Defense).`, { actor: a }); },
          (b, a) => {
            disengage(a);
            b.addEffect(a, "dodging", { source: a, ends: { id: a.id, at: "start" } });
            b.log(`${a.name} takes a defensive stance (Patient Defense).`, { actor: a });
            if (has(a, "heightened-focus")) { const r = D().roll(D().scaleDice(die(a), 2)); b.giveTempHp(a, r.total, "Patient Defense"); }
          },
          {
            tags: ["disengage"], focusTags: ["disengage"],
            usable: (b, a) => a.turn.disengaged ? "Already disengaged" : true,

            estimate: (b, a) => { const n = b.enemiesOf(a).filter(e => R().isActive(e) && b.distance(a, e) <= 5).length; return R().isBloodied(a) && n ? 2.5 * n : 0; }
          }),
        ...focusPair("step-of-the-wind", "Step of the Wind", "Dash.", "Dash and Disengage; your jump distance is doubled this turn.",
          (b, a) => { dash(b, a); b.log(`${a.name} dashes (Step of the Wind).`, { actor: a }); },
          (b, a) => { dash(b, a); disengage(a); a.turn.jumpDoubled = true; b.log(`${a.name} moves like the wind.`, { actor: a }); },
          { tags: ["bonus-dash"], focusTags: ["disengage"] })
      ]
    },
    { id: "unarmored-movement", name: "Unarmored Movement", text: "Your Speed increases while you aren't wearing armor or holding a Shield (already included)." },
    K.text("uncanny-metabolism", "Uncanny Metabolism", "When you roll Initiative, once per Long Rest, regain all Focus Points and heal. (Every fight already starts fresh, so it changes nothing here.)"),
    {
      id: "deflect-attacks", name: "Deflect Attacks",
      text: "Reaction when an attack hits you with Bludgeoning, Piercing or Slashing damage: reduce it by 1d10 + Dexterity + monk level. If that brings it to 0, you can spend 1 Focus Point to redirect it at a creature (Dexterity save, two Martial Arts dice + Dexterity).",
      actions: [{
        id: "deflect-attacks", name: "Deflect Attacks", cost: "reaction", trigger: "incomingDamage", tags: ["feature", "reaction"], target: { type: "none" },
        text: "Reduce the damage of an attack that hits you.",
        relevant: (b, me, info) => info.fromAttack && info.total >= 3 && (has(me, "deflect-energy") || Object.keys(info.byType).some(t => BPS.includes(t) && info.byType[t] > 0)),
        prompt: (b, me, info) => `${info.attacker?.name || "An attack"} is about to deal ${info.total} damage. Deflect it (reduce by 1d10 + ${R().abilityMod(me, "dex") + lvl(me)})?`,
        async react(battle, me, info) {
          const r = D().roll(`1d10+${R().abilityMod(me, "dex") + lvl(me)}`);
          info.reduce += r.total;
          battle.log(`${me.name} deflects the blow.`, { actor: me, kind: "save", detail: `reduces damage by ${r.text}` });
          if (Math.floor(info.total * info.factor) - info.reduce > 0 || !K.has(me, "focus")) return;
          const range = info.attackMode === "melee" ? 5 : 60;
          const foes = battle.enemiesOf(me).filter(e => R().isActive(e) && K.near(battle, me, e, range));
          if (!foes.length) return;
          const aiPick = (foes.includes(info.attacker) ? info.attacker : foes[0]).id;
          const pick = await battle.ask(me, {
            title: "Deflect Attacks", text: "You caught it! Spend 1 Focus Point to hurl it back?",
            options: [...foes.map(e => ({ id: e.id, label: e.name, primary: e.id === aiPick })), { id: "no", label: "Don't" }], ai: () => aiPick
          });
          const t = battle.byId(pick);
          if (!t) return;
          K.spend(me, "focus");
          const type = Object.entries(info.byType).sort((x, y) => y[1] - x[1])[0][0];
          const s = await battle.savingThrow(t, "dex", focusDc(me), { label: "Deflect Attacks", by: me });
          if (s.success) return;
          const dmg = D().roll(`${D().scaleDice(die(me), 2)}+${Math.max(0, R().abilityMod(me, "dex"))}`);
          await battle.dealDamage(t, dmg.total, type, { attacker: me, detail: `Deflected: ${dmg.text}` });
        },
        async run() {}
      }]
    },
    {
      id: "slow-fall", name: "Slow Fall",
      text: "Reaction when you fall: reduce the falling damage by five times your monk level.",
      reduceIncoming(battle, c, info) {
        if (info.source?.name !== "Falling" || !R().canReact(c) || !info.byType.bludgeoning) return;
        c.reactionAvailable = false;
        info.byType.bludgeoning = Math.max(0, info.byType.bludgeoning - 5 * lvl(c));
        battle.log(`${c.name} slows the fall.`, { actor: c });
      }
    },
    {
      id: "stunning-strike", name: "Stunning Strike",
      text: "Once per turn, when you hit with a Monk weapon or an Unarmed Strike, spend 1 Focus Point: the target makes a Constitution save or is Stunned until the start of your next turn. On a success its Speed is halved and the next attack against it has Advantage.",
      onAttackHit(h) {
        const { battle, attacker: a, target, opts } = h;
        if (!opts.monk || !K.has(a, "focus") || battle.usedThisTurn(a, "stunningStrike") || target.hp <= 0) return;
        const want = !R().hasEffect(target, "stunned") && target.hp > 8 && battle.failChance(target, "con", focusDc(a), "stunned", a) >= 0.25;
        h.afterDamage.push(async () => {
          if (target.dead || !await K.askUse(battle, a, "Stunning Strike", `Spend 1 Focus Point to try to Stun ${target.name} (Constitution save, DC ${focusDc(a)})? (${a.resources.focus.left} left)`, () => want)) return;
          battle.oncePerTurn(a, "stunningStrike");
          K.spend(a, "focus");
          const s = await battle.savingThrow(target, "con", focusDc(a), { label: "Stunning Strike", against: "stunned", by: a });
          if (!s.success) { if (battle.addEffect(target, "stunned", { source: a, ends: { id: a.id, at: "start" } })) battle.log(`${target.name} is Stunned!`, { actor: a }); }
          else battle.addEffect(target, "stunningStrikeMiss", { source: a, ends: { id: a.id, at: "start" } });
        });
      }
    },
    {
      id: "empowered-strikes", name: "Empowered Strikes",
      text: "Your Unarmed Strikes can deal Force damage instead of their normal type (used automatically when it's better).",
      onAttackHit(h) {
        if (!h.opts.isUnarmed || h.main.type === "force") return;
        if (h.battle.damageMultiplier(h.target, "force", h.attacker) > h.battle.damageMultiplier(h.target, h.main.type, h.attacker)) h.main.type = "force";
      }
    },
    K.text("acrobatic-movement", "Acrobatic Movement", "Move along vertical surfaces and across liquids. (Not simulated yet.)"),
    K.text("heightened-focus", "Heightened Focus", "Flurry of Blows makes three strikes, and Patient Defense also gives temporary hit points."),
    {
      id: "self-restoration", name: "Self-Restoration",
      text: "At the end of each of your turns, you can end one Charmed, Frightened or Poisoned condition on yourself.",
      onTurnEnd(battle, c) {
        const bad = c.effects.find(e => ["charmed", "frightened", "poisoned"].includes(Arena.Effects.def(e.key).conditionKey || e.key));
        if (bad) { battle.removeEffect(c, bad); battle.log(`${c.name} shakes off being ${Arena.Effects.def(bad.key).name} (Self-Restoration).`, { actor: c }); }
      }
    },
    K.text("deflect-energy", "Deflect Energy", "Deflect Attacks works against attacks of any damage type."),
    {
      id: "disciplined-survivor", name: "Disciplined Survivor",
      text: "Proficiency in every saving throw (already included). Spend 1 Focus Point to reroll a failed save.",
      rescueOptions(battle, c, info) {
        return info.kind === "save" && info.ability !== "death" && K.has(c, "focus") ? [{ id: "disciplined-survivor", label: "Disciplined Survivor (1 Focus Point: reroll)", reroll: true, pay: () => K.spend(c, "focus") }] : [];
      }
    },
    K.text("perfect-focus", "Perfect Focus", "When you roll Initiative with 3 or fewer Focus Points, regain up to 4. (Every fight already starts fresh.)"),
    {
      id: "superior-defense", name: "Superior Defense",
      text: "At the start of your turn, spend 3 Focus Points: Resistance to all damage except Force for 1 minute (until you're Incapacitated).",
      async onTurnStart(battle, c) {
        if (!K.has(c, "focus", 3) || R().hasEffect(c, "superiorDefense")) return;
        const close = battle.enemiesOf(c).filter(e => R().isActive(e) && battle.distance(c, e) <= 10).length;
        if (!await K.askUse(battle, c, "Superior Defense", "Spend 3 Focus Points for Resistance to all damage except Force for 1 minute?", () => R().isBloodied(c) || close >= 2)) return;
        K.spend(c, "focus", 3);
        battle.addEffect(c, "superiorDefense", { source: c });
        battle.log(`${c.name} steels body and mind (Superior Defense).`, { actor: c });
      }
    },
    K.text("body-and-mind", "Body and Mind", "+4 Dexterity and Wisdom, to a maximum of 25 (already included)."),

    {
      id: "open-hand-technique", name: "Open Hand Technique",
      text: "When you hit with a Flurry of Blows strike: Addle (no Opportunity Attacks until its next turn), Push (Strength save or pushed 15 ft) or Topple (Dexterity save or Prone).",
      async onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        if (!a._flurry || target.hp <= 0) return;
        const aiPick = !R().hasEffect(target, "prone") ? "topple" : "addle";
        const pick = await battle.ask(a, {
          title: "Open Hand Technique", text: `Add a technique to your strike on ${target.name}?`,
          options: [{ id: "topple", label: "Topple (Dex save or Prone)", primary: aiPick === "topple" }, { id: "push", label: "Push (Str save or 15 ft)" }, { id: "addle", label: "Addle (no Opportunity Attacks)", primary: aiPick === "addle" }, { id: "none", label: "None" }],
          ai: () => aiPick
        });
        if (pick === "none") return;
        h.afterDamage.push(async () => {
          if (pick === "addle") { battle.addEffect(target, "addled", { source: a, ends: { id: target.id, at: "start", skip: battle.current() === target ? 1 : 0 } }); battle.log(`${target.name} is addled.`, { actor: a }); return; }
          const ability = pick === "push" ? "str" : "dex";
          const s = await battle.savingThrow(target, ability, focusDc(a), { label: `Open Hand Technique (${cap(pick)})`, by: a });
          if (s.success) return;
          if (pick === "push") await battle.push(a, target, 15);
          else { battle.addEffect(target, "prone", { source: a }); battle.log(`${target.name} is knocked Prone.`, { actor: a }); }
        });
      }
    },
    {
      id: "wholeness-of-body", name: "Wholeness of Body",
      text: "Bonus Action: regain hit points equal to a roll of your Martial Arts die + Wisdom modifier. Uses equal to your Wisdom modifier per Long Rest.",
      actions: [{
        id: "wholeness-of-body", name: "Wholeness of Body", cost: "bonus", resource: "wholeness", tags: ["feature", "heal"], target: { type: "self" },
        text: "Heal yourself: Martial Arts die + Wisdom modifier.",
        usable: (b, a) => a.hp < a.maxHp ? true : "Already at full health",
        async run(battle, actor) { const r = D().roll(`${die(actor)}+${Math.max(0, wis(actor))}`); battle.log(`${actor.name} centers themself.`, { actor, detail: r.text }); battle.heal(actor, Math.max(1, r.total), "Wholeness of Body"); },
        estimate: (b, a) => R().isBloodied(a) ? Math.min(a.maxHp - a.hp, D().average(die(a)) + wis(a)) * 0.9 : 0
      }]
    },
    {
      id: "fleet-step", name: "Fleet Step",
      text: "When you take a Bonus Action other than Step of the Wind, you can also use Step of the Wind right after it.",
      actions: [{
        id: "fleet-step", name: "Step of the Wind (Fleet Step)", cost: "free", tags: ["feature", "bonus-dash"], target: { type: "none" },
        text: "After another Bonus Action: Dash (spend 1 Focus Point to Disengage too).",
        usable: (b, a) => a.turn.bonusLeft > 0 ? "Take another Bonus Action first" : (a.turn.used.stepOfWind || a.turn.used.fleetStep) ? "Already used Step of the Wind" : true,
        async run(battle, actor) {
          actor.turn.used.fleetStep = true;
          dash(battle, actor);
          if (K.has(actor, "focus") && !actor.turn.disengaged && await K.askUse(battle, actor, "Fleet Step", "Spend 1 Focus Point to Disengage as well?", false)) { K.spend(actor, "focus"); disengage(actor); }
          battle.log(`${actor.name} dashes (Fleet Step).`, { actor });
        }
      }]
    },
    {
      id: "quivering-palm", name: "Quivering Palm",
      text: "When you hit with an Unarmed Strike, spend 4 Focus Points to set up lethal vibrations. Later, replace one attack of the Attack action to end them: Constitution save, 10d12 Force damage (half on a success).",
      async onAttackHit(h) {
        const { battle, attacker: a, target, opts } = h;
        if (!opts.isUnarmed || !K.has(a, "focus", 4) || target.effects.some(e => e.key === "quiveringPalm" && e.sourceId === a.id)) return;
        if (!await K.askUse(battle, a, "Quivering Palm", `Spend 4 Focus Points to set Quivering Palm vibrations in ${target.name}?`, () => target.hp >= 40)) return;
        K.spend(a, "focus", 4);
        h.afterDamage.push(async () => { battle.addEffect(target, "quiveringPalm", { source: a }); battle.log(`Deadly vibrations settle into ${target.name}.`, { actor: a }); });
      },
      actions: [{
        id: "quivering-palm-end", name: "Quivering Palm: end the vibrations", cost: "attack", tags: ["feature"],
        target: { type: "creature", who: "enemy", range: 9999 },
        text: "Replace one attack: the target makes a Constitution save, taking 10d12 Force damage (half on a success).",
        validTarget: (b, a, t) => t.effects.some(e => e.key === "quiveringPalm" && e.sourceId === a.id) ? true : "No vibrations in it",
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          t.effects.filter(e => e.key === "quiveringPalm" && e.sourceId === actor.id).forEach(e => battle.removeEffect(t, e));
          const s = await battle.savingThrow(t, "con", focusDc(actor), { label: "Quivering Palm", by: actor });
          const r = D().roll("10d12");
          await battle.dealDamage(t, s.success ? Math.floor(r.total / 2) : r.total, "force", { attacker: actor, detail: `Quivering Palm: ${r.text}${s.success ? " → halved" : ""}` });
        },
        estimate: (b, a, sel) => { const fc = b.failChance(sel.targets[0], "con", focusDc(a)); return 65 * fc + 32.5 * (1 - fc); }
      }]
    }
  ]);

  Arena.Effects.add({
    stunningStrikeMiss: {
      name: "Shaken", tone: "bad",
      text: "Speed halved, and the next attack roll against it has Advantage (resisted Stunning Strike).",
      speedPenalty: c => Math.ceil(c.baseSpeed / 2),
      targetMods(ctx, e) { ctx.adv("Stunning Strike"); ctx.consume(e); }
    },
    superiorDefense: {
      name: "Superior Defense", tone: "good",
      text: "Resistance to all damage except Force (ends if Incapacitated).",
      resist: c => R().isIncapacitated(c) ? [] : ALL_BUT_FORCE,
      onTurnStart(battle, c, e) { if (R().isIncapacitated(c)) battle.removeEffect(c, e); }
    },
    addled: {
      name: "Addled", tone: "bad", noOpportunityAttacks: true,
      text: "Can't make Opportunity Attacks until the start of its next turn (Open Hand Technique)."
    },
    quiveringPalm: {
      name: "Quivering Palm", tone: "bad",
      text: "Deadly vibrations: the monk can end them for 10d12 Force damage (Constitution save for half)."
    },
  });

  const SKILLS = ["acrobatics", "athletics", "history", "insight", "religion", "stealth"];
  const martialDie = l => K.byLevel(l, { 1: "1d6", 5: "1d8", 11: "1d10", 17: "1d12" });
  const movement = l => K.byLevel(l, { 2: 10, 6: 15, 10: 20, 14: 25, 18: 30 }) || 0;
  const mod = s => Math.floor((s - 10) / 2);
  const monkWeapon = d => d.kind === "melee" && (d.cat === "simple" || d.props.includes("light"));

  Arena.Classes.register({
    id: "monk", name: "Monk", hitDie: 8,

    startingEquipment: ["Spear, 5 Daggers, Artisan's Tools or Musical Instrument (your tool proficiency), Explorer's Pack, 11 GP", "50 GP"],
    primary: ["dex", "wis"], saves: ["str", "dex"], primaryText: "Dexterity and Wisdom",
    skills: { count: 2, from: SKILLS },
    tools: { choice: { count: 1, from: ["artisan", "instrument"], label: "Artisan's Tools or Musical Instrument" } },
    armor: [], weapons: w => w.cat === "simple" || w.props.includes("light"),
    multiclass: { armor: [] },
    subclassLevel: 3, asiLevels: [4, 8, 12, 16],
    features: {
      1: ["martial-arts", "unarmored-defense-monk"],
      2: ["monks-focus", "unarmored-movement", "uncanny-metabolism"],
      3: ["deflect-attacks"],
      4: ["slow-fall"],
      5: ["extra-attack", "stunning-strike"],
      6: ["empowered-strikes"],
      7: ["evasion"],
      9: ["acrobatic-movement"],
      10: ["heightened-focus", "self-restoration"],
      13: ["deflect-energy"],
      14: ["disciplined-survivor"],
      15: ["perfect-focus"],
      18: ["superior-defense"],
      20: ["body-and-mind"]
    },
    resources: l => (l >= 2 ? { focus: l } : {}),
    attacks: l => (l >= 5 ? 2 : 1),
    compile(ctx, e, l) {
      const b = ctx.build;
      ctx.template.martialDie = martialDie(l);
      ctx.acOptions.push({ ac: s => 10 + mod(s.dex) + mod(s.wis), text: "Unarmored Defense 10 + Dex + Wis", shield: false });
      if (l >= 2) ctx.speedBonus.push({ value: movement(l), text: "Unarmored Movement", noArmor: true });
      if (l >= 14) ["str", "dex", "con", "int", "wis", "cha"].forEach(a => ctx.saves.add(a));
      if (l >= 20) ctx.scoreBoosts = { ...(ctx.scoreBoosts || {}), dex: (ctx.scoreBoosts?.dex || 0) + 4, wis: (ctx.scoreBoosts?.wis || 0) + 4 };

      if (ctx.wornArmor() || b.shield) { ctx.warnings.push("Martial Arts, Unarmored Defense and Unarmored Movement need no armor and no Shield."); return; }
      const best = actor => R().abilityMod(actor, "dex") >= R().abilityMod(actor, "str") ? "dex" : "str";
      ctx.unarmed = { damage: martialDie(l), ability: undefined, abilityFn: best, text: "Martial Arts" };
      ctx.bonusUnarmed = true;
      ctx.weaponMods.push((o, d) => {
        if (!monkWeapon(d) || ctx.itemArmor) return;
        o.monk = true;
        if (o.ability === "str") { o.ability = undefined; o.abilityFn = best; }
        if (D().average(martialDie(l)) > D().average(o.damage)) o.damage = martialDie(l);
      });
    },
    table: l => ({ "Martial Arts": martialDie(l), "Focus Points": l >= 2 ? l : "—", "Unarmored Movement": l >= 2 ? `+${movement(l)} ft` : "—" }),
    color: "#2E8C83",

    subclasses: {
      "open-hand": {
        name: "Warrior of the Open Hand", source: "SRD",
        text: "Master of unarmed combat: strikes that topple, push and shatter.",
        features: { 3: ["open-hand-technique"], 6: ["wholeness-of-body"], 11: ["fleet-step"], 17: ["quivering-palm"] },
        resources: (l, ctx) => (l >= 6 ? { wholeness: Math.max(1, ctx.mod("wis")) } : {})
      },
    }
  });
})();
