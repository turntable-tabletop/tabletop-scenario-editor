/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { saveSpell, buffSpell, base, inRange, areaMethods } = Arena.Spells.builders;
  const { isHumanoid } = Arena.Spells.helpers;
  const ORD = Arena.Spells.ORD;
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const typeOf = c => (c.template.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();
  const isType = (c, re) => re.test(typeOf(c));
  const casting = (actor, id) => R().casting(actor, Arena.Spells.byId[id]);

  function relink(battle, casterId, oldEffect, target, newEffect) {
    const caster = battle.byId(casterId);
    const conc = caster?.concentration;
    if (!conc) return;
    conc.links = conc.links.filter(l => l.effect !== oldEffect);
    if (newEffect) conc.links.push({ target, effect: newEffect });
  }

  function link(caster, target, effect) { if (caster.concentration && effect) caster.concentration.links.push({ target, effect }); }

  async function flee(battle, c, from) {
    const dash = battle.actionsOf(c).find(a => a.id === "dash");
    if (dash && battle.canUse(c, dash) === true) await battle.perform(c, dash, {});
    if (!R().isActive(c)) return;
    const map = battle.movementMapFor(c);
    const spot = battle.bestSquare(c, map, p => battle.distance(p, from));
    if (spot) await battle.moveAlong(c, map.pathTo(spot.x, spot.y, spot.z));
  }
  Arena.Spells.helpers.flee = flee;

  async function fleeTurn(battle, c, from, o = {}) {
    if (!from || from.dead || !R().isActive(c)) return false;
    const useAct = id => { const a = battle.actionsOf(c).find(x => x.id === id || (id === "escape" && (x.tags?.includes("escape") || x.id.startsWith("escape")))); return a && battle.canUse(c, a) === true ? a : null; };
    const map = battle.movementMapFor(c, R().speed(c) * (o.dash === false ? 1 : 2));
    const here = battle.distance(c, from);
    const spot = R().speed(c) > 0 ? battle.bestSquare(c, map, p => battle.distance(p, from)) : null;
    if (!spot || battle.distance(spot, from) <= here) {
      const esc = useAct("escape");
      if (esc) { battle.log(`${c.name} struggles to get away from ${from.name}.`, { actor: c }); await battle.perform(c, esc, {}); return true; }
      if (o.stuck === "act") return false;
      const dodge = useAct("dodge");
      battle.log(`${c.name} cowers, with nowhere to run.`, { actor: c });
      if (dodge) await battle.perform(c, dodge, {});
      return true;
    }
    battle.log(`${c.name} flees from ${from.name}.`, { actor: c });
    await flee(battle, c, from);
    return true;
  }
  Arena.Spells.helpers.fleeTurn = fleeTurn;

  const enemiesInRange = (battle, actor, range, from = actor) => battle.enemiesOf(actor).filter(t => R().isActive(t) && inRange(battle, actor, t, range, from) === true);

  function favouriteSave(actor) {
    const count = {};
    for (const a of actor.actions) if (a.saveAbility) count[a.saveAbility] = (count[a.saveAbility] || 0) + 1;
    return Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0] || "con";
  }

  Arena.Effects.catalog.hexed.curse = true;

  Arena.Effects.add({
    barkskin: {
      name: "Barkskin", tone: "good", acFloor: 17,
      text: "Its Armor Class can't be less than 17."
    },
    cursed: {
      name: "Cursed", tone: "bad", curse: true,
      text: "Bestow Curse: Disadvantage on checks and saves with one ability, or on attacks against the caster; or a Wisdom save each turn to avoid losing the turn to the Dodge action; or the caster's attacks and spells deal an extra 1d8 Necrotic damage.",
      checkMods(ctx, e) { if (e.data.mode === "ability" && ctx.ability === e.data.ability) ctx.dis("Bestow Curse"); },
      saveMods(ctx, e) { if (e.data.mode === "ability" && ctx.ability === e.data.ability) ctx.dis("Bestow Curse"); },
      attackerMods(ctx, e) { if (e.data.mode === "attacks" && ctx.target.id === e.sourceId) ctx.dis("Bestow Curse"); },
      targetHitExtra(h, e) { if (e.data.mode === "damage" && h.attacker.id === e.sourceId) h.extraDamage.push({ expr: "1d8", type: "necrotic", label: "Bestow Curse" }); },

      async onDamaged(battle, c, dealt, opts, e) {
        if (e.data.mode !== "damage" || opts.fromAttack || opts.curseExtra || c.dead || opts.attacker?.id !== e.sourceId) return;
        const sp = battle.spellContext();
        if (!sp || sp.casterId !== e.sourceId || e.data.lastSpell === sp.uid) return;
        e.data.lastSpell = sp.uid;
        const r = D().roll("1d8");
        await battle.dealDamage(c, r.total, "necrotic", { attacker: opts.attacker, curseExtra: true, detail: `Bestow Curse: ${r.text}` });
      },
      async overrideTurn(battle, c, e) {
        if (e.data.mode !== "dodge") return false;
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Bestow Curse", by: battle.byId(e.sourceId) });
        if (s.success) return false;
        battle.addEffect(c, "dodging", { source: c, ends: { id: c.id, at: "start" } });
        battle.log(`${c.name} is compelled to take the Dodge action (Bestow Curse).`, { actor: c });
        return true;
      }
    },
    tentacleHeld: {
      name: "Black Tentacles", tone: "bad", speedZero: true, condition: true, conditionKey: "restrained",
      text: "Restrained by tentacles: attacks against it have Advantage, its own attacks and Dexterity saves have Disadvantage. Use an action for a Strength (Athletics) check to break free.",
      attackerMods(ctx) { ctx.dis("attacker is Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); }
    },
    woodlandStep: {
      name: "Conjure Woodland Beings", tone: "good",
      text: "Nature spirits flit around it; it can Disengage as a Bonus Action.",
      grantsActions: () => [{
        id: "woodland-disengage", name: "Disengage (Woodland Beings)", cost: "bonus", tags: ["feature", "disengage"], target: { type: "none" },
        text: "Take the Disengage action as a Bonus Action.",
        usable: (b, a) => a.turn.disengaged ? "Already disengaged" : true,
        async run(battle, actor) { actor.turn.disengaged = true; battle.log(`${actor.name} slips away with the spirits' help.`, { actor }); }
      }]
    },
    minorElementals: {
      name: "Conjure Minor Elementals", tone: "good",
      text: "Its attacks against creatures within 15 feet deal extra elemental damage; enemies near it move through difficult terrain.",
      onAttackHit(h, e) {
        if (h.battle.distance(h.attacker, h.target) <= 15) h.extraDamage.push({ expr: e.data.dice, type: e.data.type, label: "Minor Elementals" });
      }
    },
    flameBlade: {
      name: "Flame Blade", tone: "good",
      text: "A fiery blade in its hand: a Magic action makes a melee spell attack with it.",
      grantsActions: (e) => [{
        id: "flame-blade-slash", name: "Flame Blade: slash", cost: "action", tags: ["spell-sustain", "melee"],
        target: { type: "creature", who: "enemy", range: 5 },
        text: "Melee spell attack with the blade: Fire damage.",
        damageType: "fire", attackMode: "melee",
        attackBonus: () => e.data.attack, damageExpr: () => e.data.damage,
        validTarget: (b, a, t, from) => inRange(b, a, t, 5, from),
        async run(battle, actor, sel) {
          await battle.attack({ attacker: actor, target: sel.targets[0], source: { name: "Flame Blade" }, mode: "melee", bonus: e.data.attack, damage: e.data.damage, damageType: "fire", isSpell: true });
        },
        estimate(battle, actor, sel) { return battle.previewAttack(actor, sel.targets[0], this).expectedDamage; }
      }]
    },
    contagion: {
      name: "Contagion", tone: "bad", condition: true, conditionKey: "poisoned",
      text: "Poisoned by a magical disease, with Disadvantage on saves of one ability. It repeats the Constitution save at the end of each turn: three successes cure it, three failures make it last.",
      attackerMods(ctx) { ctx.dis("attacker is Poisoned"); },
      checkMods(ctx) { ctx.dis("Poisoned"); },
      saveMods(ctx, e) { if (ctx.ability === e.data.ability) ctx.dis("Contagion"); },
      async onTurnEnd(battle, c, e) {
        if (e.data.fails >= 3) return;
        const s = await battle.savingThrow(c, "con", e.data.dc, { label: "Contagion" });
        if (s.success && ++e.data.saves >= 3) { battle.removeEffect(c, e); battle.log(`${c.name} shakes off the contagion.`, { actor: c }); }
        else if (!s.success && ++e.data.fails >= 3) battle.log(`The contagion takes hold of ${c.name} for good.`, { actor: c });
      }
    },
    petrifying: {
      name: "Turning to Stone", tone: "bad", speedZero: true, condition: true, conditionKey: "restrained",
      text: "Restrained as its flesh hardens (Flesh to Stone). At the end of each turn it makes a Constitution save: three successes end the spell, three failures turn it to stone.",
      attackerMods(ctx) { ctx.dis("attacker is Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); },
      async onTurnEnd(battle, c, e) {
        const s = await battle.savingThrow(c, "con", e.data.dc, { label: "Flesh to Stone" });
        if (s.success) {
          if (++e.data.saves >= 3) { relink(battle, e.sourceId, e, c, null); battle.removeEffect(c, e); battle.log(`${c.name} resists the petrification.`, { actor: c }); }
          return;
        }
        if (++e.data.fails < 3) return;
        battle.removeEffect(c, e);
        const p = battle.addEffect(c, "petrified", { source: battle.byId(e.sourceId) });
        relink(battle, e.sourceId, e, c, p);
        battle.log(`${c.name} turns to stone!`, { actor: c, kind: "death" });
      }
    },
    befuddled: {
      name: "Befuddled", tone: "bad", blocksSpells: true,
      text: "Its mind is shattered: it can't cast spells (Befuddlement)."
    },
    dancing: {
      name: "Irresistible Dance", tone: "bad", speedZero: true, condition: true, conditionKey: "charmed",
      text: "Charmed and dancing in place: Disadvantage on attack rolls and Dexterity saves, and attacks against it have Advantage. It can use an action to repeat the Wisdom save.",
      attackerMods(ctx) { ctx.dis("dancing"); },
      targetMods(ctx) { ctx.adv("target is dancing"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("dancing"); },
      grantsActions: (e) => [{
        id: "stop-dancing", name: "Collect yourself", cost: "action", tags: ["basic"], target: { type: "none" },
        text: `Repeat the Wisdom save (DC ${e.data.dc}) to stop dancing.`,
        async run(battle, actor) {
          const s = await battle.savingThrow(actor, "wis", e.data.dc, { label: "Irresistible Dance", by: battle.byId(e.sourceId) });
          if (s.success) { battle.removeEffect(actor, e); battle.log(`${actor.name} stops dancing.`, { actor }); }
        },
        estimate: (battle, actor) => 10 * (1 - battle.failChance(actor, "wis", e.data.dc))
      }]
    },
    jig: {
      name: "Dancing", tone: "bad", speedZero: true,
      text: "Dances in place until the end of its turn (Irresistible Dance, saved)."
    },
    eyebiteGaze: {
      name: "Eyebite", tone: "good",
      text: "A Magic action targets another creature with the spell's gaze.",
      grantsActions: (e) => [{
        id: "eyebite-gaze", name: "Eyebite: gaze", cost: "action", tags: ["spell-sustain", "save"],
        target: { type: "creature", who: "enemy", range: 60 },
        text: "A creature within 60 ft makes a Wisdom save or falls asleep, panics or sickens (your choice).",
        validTarget(battle, actor, t, from) {
          if (e.data.saved.includes(t.id)) return "Already resisted this casting";
          if (t.effects.some(x => x.sourceId === actor.id && EYEBITE_KEYS.includes(x.key))) return "Already affected";
          return inRange(battle, actor, t, 60, from);
        },
        async run(battle, actor, sel) { await eyebite(battle, actor, sel.targets[0], e.data); },
        estimate: (battle, actor, sel) => battle.failChance(sel.targets[0], "wis", e.data.dc) * (sel.targets[0].hp > 10 ? 12 : 4)
      }]
    },
    eyebiteAsleep: {
      name: "Asleep (Eyebite)", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, wakeable: true, magicSleep: true, condition: true, conditionKey: "unconscious",
      text: "Unconscious until it takes damage or another creature takes an action to shake it awake: attacks against it have Advantage, and hits from within 5 feet are critical.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    eyebitePanic: {
      name: "Panicked (Eyebite)", tone: "bad", condition: true, conditionKey: "frightened",
      text: "Frightened: on each of its turns it Dashes away from the caster by the safest route.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      async overrideTurn(battle, c, e) {
        const from = battle.byId(e.sourceId);
        if (!from) return false;
        battle.log(`${c.name} flees in panic.`, { actor: c });
        await flee(battle, c, from);
        return true;
      }
    }
  });
  Arena.Effects.add({

    fearFlee: {
      name: "Frightened (Fear)", tone: "bad", condition: true, conditionKey: "frightened",
      text: "Frightened: on each of its turns it Dashes away from the caster by the safest route (unless it has nowhere to go). Only when it ends a turn where it can't see the caster does it make a Wisdom save to end the spell on itself.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      overrideTurn(battle, c, e) { return fleeTurn(battle, c, battle.byId(e.sourceId), { stuck: "act" }); },
      async onTurnEnd(battle, c, e) {
        const from = battle.byId(e.sourceId);
        if (!e.data.dc || !c.effects.includes(e) || (from && !from.dead && Arena.Vision.canSee(battle, c, from))) return;
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Fear", against: "frightened", by: from });
        if (s.success) { battle.removeEffect(c, e); battle.log(`${c.name} shakes off the Fear.`, { actor: c }); }
      }
    },

    commandFlee: {
      name: "Commanded: Flee", tone: "bad",
      text: "Obeys Command on its next turn: it spends the turn moving away from the caster as fast as it can.",
      overrideTurn(battle, c, e) { return fleeTurn(battle, c, battle.byId(e.sourceId), { stuck: "dodge" }); }
    }
  });
  const EYEBITE_KEYS = ["eyebiteAsleep", "eyebitePanic", "poisoned"];

  async function eyebite(battle, actor, t, data) {
    const pick = await battle.ask(actor, {
      title: "Eyebite", text: `What does your gaze do to ${t.name}?`,
      options: [{ id: "eyebiteAsleep", label: "Asleep (Unconscious until damaged)", primary: true }, { id: "eyebitePanic", label: "Panicked (Frightened, flees)" }, { id: "poisoned", label: "Sickened (Poisoned)" }],
      ai: () => battle.alliesOf(actor).some(a => R().isActive(a) && battle.distance(a, t) <= 10) ? "eyebiteAsleep" : "eyebitePanic"
    });
    battle.log(`${actor.name} fixes ${t.name} with an Eyebite gaze.`, { actor });
    const s = await battle.savingThrow(t, "wis", data.dc, { label: "Eyebite", by: actor, against: { eyebiteAsleep: "unconscious", eyebitePanic: "frightened", poisoned: "poisoned" }[pick] });
    if (s.success) { data.saved.push(t.id); return; }
    const e = battle.addEffect(t, pick, { source: actor });
    if (e) battle.log(`${t.name} is ${Arena.Effects.def(pick).name}.`, { actor });
    link(actor, t, e);
  }

  async function divineWord(battle, actor, t) {
    if (isType(t, /celestial|elemental|fey|fiend/)) { battle.kill(t, `${t.name} is cast back to its home plane by the Divine Word.`); return; }
    const hp = t.hp;
    if (hp <= 20) { battle.instantDeath(t, `${t.name} dies at the Divine Word.`); return; }
    const forever = { source: actor };
    if (hp <= 30) for (const k of ["blinded", "deafened", "stunned"]) battle.addEffect(t, k, forever);
    else if (hp <= 40) for (const k of ["blinded", "deafened"]) battle.addEffect(t, k, forever);
    else if (hp <= 50) battle.addEffect(t, "deafened", forever);
    else return;
    battle.log(`${t.name} reels from the Divine Word.`, { actor });
  }

  function divineWordValue(t) {
    if (isType(t, /celestial|elemental|fey|fiend/) || t.hp <= 20) return t.hp + 10;
    return t.hp <= 30 ? 25 : t.hp <= 40 ? 6 : 0;
  }

  const list = [

    {
      ...buffSpell({
        name: "Barkskin", level: 2, cost: "bonus", range: 5, effect: "barkskin",
        summary: "AC can't be less than 17",
        text: "Bonus Action. A willing creature you touch has an Armor Class of at least 17 for 1 hour."
      }),
      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (R().hasEffect(t, "barkskin") ? 0 : Math.max(0, 17 - R().ac(t)) * 1.2), 0)
    },
    saveSpell({
      name: "Bestow Curse", level: 3, range: 5, ability: "wis", concentration: true, noConcentrationAt: 5,
      condition: { key: "cursed" }, conditionValue: 8,
      text: "Concentration (none with a 5th-level slot or higher). A creature you touch makes a Wisdom save or is cursed. Choose: Disadvantage on checks and saves with one ability; Disadvantage on its attacks against you; a Wisdom save at the start of each turn or it loses the turn to the Dodge action; or your attacks and spells deal it an extra 1d8 Necrotic damage.",
      async onFail(battle, actor, t) {
        const e = t.effects.find(x => x.key === "cursed" && x.sourceId === actor.id);
        if (!e) return;
        const attacker = actor.attacksPerAction >= 2 || actor.actions.some(a => a.weapon && !a.weapon.unarmed && actor.abilities.str + actor.abilities.dex > 28);
        const mode = await battle.ask(actor, {
          title: "Bestow Curse", text: `Which curse do you lay on ${t.name}?`,
          options: [
            { id: "damage", label: "Your attacks deal +1d8 Necrotic", primary: attacker },
            { id: "dodge", label: "Wisdom save each turn or it only Dodges", primary: !attacker },
            { id: "attacks", label: "Disadvantage on its attacks against you" },
            { id: "ability", label: "Disadvantage on Wisdom checks and saves" }
          ],
          ai: () => attacker ? "damage" : "dodge"
        });
        e.data = { ...e.data, mode, ability: "wis", dc: this.casting(actor).dc };
      }
    }),
    {
      ...base({ name: "Remove Curse", level: 3, range: 5, text: "A creature you touch is freed of every curse on it (Bestow Curse, Hex…)." }),
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "End curses on a creature",
      validTarget(battle, actor, t, from) {
        if (!t.effects.some(e => Arena.Effects.def(e.key).curse)) return "Not cursed";
        return inRange(battle, actor, t, 5, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.log(`${actor.name} casts Remove Curse on ${t.name}.`, { actor });
        for (const e of t.effects.filter(e => Arena.Effects.def(e.key).curse)) battle.removeEffect(t, e);
      },
      estimate: (b, a, sel) => sel.targets[0].effects.some(e => Arena.Effects.def(e.key).curse) ? 7 : 0
    },

    {
      ...base({ name: "Black Tentacles", level: 4, concentration: true, text: "Concentration. Tentacles fill a 20-foot square within 90 ft (difficult terrain). A creature there, or entering or ending its turn there, makes a Strength save or takes 3d6 Bludgeoning damage and is Restrained until the spell ends (once per turn). A Restrained creature can use an action for a Strength (Athletics) check to break free." }),
      ...areaMethods({ shape: "square", size: 20, range: 90 }),
      tags: ["spell", "concentration", "zone"],
      saveAbility: "str",
      summary(actor) { return `DC ${this.casting(actor).dc} STR · 3d6 bludgeoning + Restrained`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const cells = this.areaCells(battle, actor, sel.point);
        battle.startConcentration(actor, "Black Tentacles", []);
        const zone = battle.addZone({
          owner: actor, x: sel.point.x, y: sel.point.y, cells, name: "Black Tentacles", concentration: true, affectsAll: true, slows: true,
          async onHit(b, t) {
            const s = await b.savingThrow(t, "str", dc, { label: "Black Tentacles", by: actor, against: "restrained" });
            if (s.success) return;
            const r = D().roll("3d6");
            await b.dealDamage(t, r.total, "bludgeoning", { attacker: actor, detail: `Black Tentacles: ${r.text}` });
            if (t.dead || t.effects.some(e => e.key === "tentacleHeld" && e.sourceId === actor.id)) return;
            const e = b.addEffect(t, "tentacleHeld", { source: actor, data: { escape: [{ ability: "str", skill: "athletics", dc, label: "Break free of the tentacles" }] } });
            if (e) { link(actor, t, e); b.log(`${t.name} is Restrained by the tentacles.`, { actor }); }
          }
        });
        battle.log(`${actor.name} casts Black Tentacles.`, { actor });
        for (const t of battle.combatants.filter(c => !c.dead && battle.inZone(zone, c))) await battle.zoneHit(zone, t);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc;
        return this.affected(battle, actor, sel).reduce((s, t) => {
          const v = battle.failChance(t, "str", dc, "restrained", actor) * (10.5 + 8) * 1.5;
          return s + (battle.hostile(actor, t) ? v : -v * 1.5);
        }, 0);
      }
    },
    {
      ...base({ name: "Conjure Animals", level: 3, concentration: true, text: "Concentration. A Large pack of spectral animals appears within 60 ft. Enemies within 10 feet of it when it appears, enters or ends its turn there, or that the pack moves near, make a Dexterity save or take 3d10 Slashing damage (once per turn). You can move the pack 30 feet on each of your turns. You have Advantage on Strength saves while within 5 feet of the (Large) pack. +1d10 per slot level above 3rd." }),
      ...areaMethods({ shape: "sphere", radius: 10, range: 60 }),
      tags: ["spell", "concentration", "zone"],
      saveAbility: "dex",
      summary: () => "Pack: 3d10 slashing, Dex save, moves 30 ft",
      async run(battle, actor, sel) {
        const { makeZoneSpell } = Arena.Spells.helpers;
        await makeZoneSpell(battle, actor, sel, this, { name: "Conjure Animals", radius: 10, save: "dex", damage: `${sel.slotLevel || 3}d10`, type: "slashing", half: false, move: 30, moveCost: "free" });

        const z = battle.zones.find(x => x.ownerId === actor.id && x.name === "Conjure Animals");
        if (z) z.ownerSaveMods = (ctx, zone, b) => { if (ctx.ability === "str" && b.distance(ctx.creature, { x: zone.x, y: zone.y, z: zone.z || 0, size: 2 }) <= 5) ctx.adv("near the Conjure Animals pack"); };
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : Arena.Spells.helpers.zoneEstimate(battle, actor, this, sel, D().average(`${sel.slotLevel || 3}d10`) * 0.55, 2.5); }
    },
    {
      ...base({ name: "Conjure Woodland Beings", level: 4, concentration: true, text: "Concentration. Nature spirits fill a 10-foot Emanation around you. An enemy in it when it reaches them, or entering or ending its turn there, makes a Wisdom save: 5d8 Force damage, half on a success (once per turn). You can Disengage as a Bonus Action. +1d8 per slot level above 4th." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "zone"],
      saveAbility: "wis",
      summary: () => "10-ft aura: 5d8 force, Wis save half",
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 4;
        battle.endConcentration(actor, "switching to Conjure Woodland Beings");
        const zone = battle.addZone({ owner: actor, follow: true, radius: 10, name: "Woodland Beings", save: { ability: "wis", dc: this.casting(actor).dc }, damage: `${slot + 1}d8`, type: "force", half: true, concentration: true });
        const e = battle.addEffect(actor, "woodlandStep", { source: actor });
        battle.startConcentration(actor, "Conjure Woodland Beings", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Conjure Woodland Beings.`, { actor });
        for (const t of battle.enemiesOf(actor)) if (battle.inZone(zone, t)) await battle.zoneHit(zone, t);
      },
      estimate(battle, actor) {
        if (actor.concentration) return 0;
        const near = battle.enemiesOf(actor).filter(t => R().isActive(t) && battle.distance(actor, t) <= 20).length;
        return near * 22.5 * 0.65 * 2;
      }
    },
    {
      ...base({ name: "Conjure Minor Elementals", level: 4, concentration: true, text: "Concentration. Elemental spirits fill a 15-foot Emanation around you: your attacks that hit a creature in it deal an extra 2d8 Acid, Cold, Fire or Lightning damage (your choice), and it's difficult terrain for your enemies. +1d8 per slot level above 4th." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "buff"],
      summary: () => "+2d8 elemental damage on hits within 15 ft",
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 4;
        const types = ["acid", "cold", "fire", "lightning"];
        const foes = battle.enemiesOf(actor).filter(R().isActive);
        const best = types.reduce((x, y) => foes.reduce((s, t) => s + battle.damageMultiplier(t, y, actor), 0) > foes.reduce((s, t) => s + battle.damageMultiplier(t, x, actor), 0) ? y : x);
        const type = await battle.ask(actor, { title: "Conjure Minor Elementals", text: "Which element?", options: types.map(t => ({ id: t, label: cap(t), primary: t === best })), ai: () => best });
        battle.endConcentration(actor, "switching to Conjure Minor Elementals");
        battle.addZone({ owner: actor, follow: true, radius: 15, name: "Minor Elementals", slows: true, enter: false, endTurn: false, concentration: true, onHit: async () => {} });
        const e = battle.addEffect(actor, "minorElementals", { source: actor, data: { dice: `${slot - 2}d8`, type } });
        battle.startConcentration(actor, "Conjure Minor Elementals", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Conjure Minor Elementals (${type}).`, { actor });
      },
      estimate(battle, actor) {
        if (actor.concentration || !battle.enemiesOf(actor).some(t => R().isActive(t) && battle.distance(actor, t) <= 30)) return 0;
        const attacks = actor.attacksPerAction + (actor.actions.some(a => a.weapon) ? 0 : 0.5);
        return attacks * 9 * 0.6 * 2;
      }
    },

    saveSpell({
      name: "Charm Monster", level: 4, range: 30, ability: "wis", count: slot => slot - 3, saveAdvantage: "you're fighting it",
      condition: { key: "charmedSpell" }, conditionValue: 4,
      text: "A creature within 30 ft makes a Wisdom save (with Advantage, since you're fighting it) or is Charmed by you: it won't attack you. It ends if you or your allies damage it. One more target per slot level above 4th."
    }),
    {
      ...base({ name: "Flame Blade", level: 2, cost: "bonus", concentration: true, text: "Bonus Action, Concentration. A fiery blade forms in your hand. As a Magic action you make a melee spell attack with it: 3d6 + your spellcasting modifier Fire damage. +1d6 per slot level above 2nd." }),
      target: { type: "self" },
      summary(actor) { return `Blade: ${this.casting(actor).attack >= 0 ? "+" : ""}${this.casting(actor).attack} to hit, 3d6${R().signed(this.casting(actor).mod)} fire`; },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 2, c = this.casting(actor);
        const e = battle.addEffect(actor, "flameBlade", { source: actor, data: { attack: c.attack, damage: `${slot + 1}d6+${c.mod}` } });
        battle.startConcentration(actor, "Flame Blade", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} conjures a Flame Blade.`, { actor });
      },
      estimate: (b, a) => a.concentration || R().hasEffect(a, "flameBlade") || !b.enemiesOf(a).some(R().isActive) ? 0 : 6
    },
    saveSpell({
      name: "Contagion", level: 5, range: 5, ability: "con", damage: "11d8", type: "necrotic",
      condition: { key: "contagion" }, conditionValue: 8,
      text: "A creature you touch makes a Constitution save or takes 11d8 Necrotic damage and is Poisoned, with Disadvantage on saves of an ability you choose. It repeats the save at the end of each turn: three successes end it, three failures make it last.",
      async onFail(battle, actor, t) {
        const e = t.effects.find(x => x.key === "contagion" && x.sourceId === actor.id);
        if (!e) return;
        const best = favouriteSave(actor);
        const ability = await battle.ask(actor, { title: "Contagion", text: `Which saving throws does ${t.name} have Disadvantage on?`, options: R().ABILITIES.map(a => ({ id: a, label: R().ABILITY_NAMES[a], primary: a === best })), ai: () => best });
        e.data = { ...e.data, ability, dc: this.casting(actor).dc, saves: 0, fails: 0 };
      }
    }),
    saveSpell({
      name: "Flesh to Stone", level: 6, range: 60, ability: "con", concentration: true,
      filter: t => isType(t, /construct/) ? "Constructs are unaffected" : true,
      condition: { key: "petrifying" }, conditionValue: 14,
      text: "Concentration. A creature within 60 ft makes a Constitution save. On a failure it's Restrained, and repeats the save at the end of each turn: three failures turn it to stone (Petrified), three successes end the spell. On a success its Speed is 0 until the start of your next turn. Constructs succeed automatically.",
      async onFail(battle, actor, t) { const e = t.effects.find(x => x.key === "petrifying" && x.sourceId === actor.id); if (e) e.data = { ...e.data, dc: this.casting(actor).dc, saves: 0, fails: 0 }; },
      async onSave(battle, actor, t) { battle.addEffect(t, "rooted", { source: actor, ends: { id: actor.id, at: "start" } }); }
    }),
    {
      ...base({ name: "Divine Word", level: 7, cost: "bonus", text: "Bonus Action. Each enemy within 30 ft makes a Charisma save. On a failure: 20 HP or fewer, it dies; 30 or fewer, Blinded, Deafened and Stunned; 40 or fewer, Blinded and Deafened; 50 or fewer, Deafened. Celestials, Elementals, Fey and Fiends that fail are sent back to their home plane (out of the fight)." }),
      tags: ["spell", "save"],
      target: { type: "none" },
      saveAbility: "cha",
      summary(actor) { return `DC ${this.casting(actor).dc} CHA · kills, stuns or blinds by HP`; },
      async run(battle, actor) {
        const dc = this.casting(actor).dc;
        const targets = enemiesInRange(battle, actor, 30);
        battle.log(`${actor.name} speaks a Divine Word!`, { actor });
        for (const t of targets) {
          const s = await battle.savingThrow(t, "cha", dc, { label: "Divine Word", by: actor, source: this });
          if (!s.success && !t.dead) await divineWord(battle, actor, t);
        }
      },
      estimate(battle, actor) {
        const dc = this.casting(actor).dc;
        return enemiesInRange(battle, actor, 30).reduce((s, t) => s + battle.failChance(t, "cha", dc, null, actor) * divineWordValue(t), 0);
      }
    },
    saveSpell({
      name: "Befuddlement", level: 8, range: 150, ability: "int", damage: "10d12", type: "psychic", half: true,
      condition: { key: "befuddled" }, conditionValue: 10,
      text: "A creature within 150 ft makes an Intelligence save: 10d12 Psychic damage, half on a success. On a failure it also can't cast spells or take the Magic action (until Greater Restoration, Heal or Wish ends it)."
    }),
    saveSpell({
      name: "Irresistible Dance", level: 6, range: 30, ability: "wis", concentration: true,
      condition: { key: "dancing" }, conditionValue: 14,
      text: "Concentration. A creature within 30 ft makes a Wisdom save. On a failure it's Charmed and dances in place: Disadvantage on attack rolls and Dexterity saves, attacks against it have Advantage, and it can spend its action to repeat the save. On a success it only dances (can't move) until the end of its next turn.",
      async onFail(battle, actor, t) { const e = t.effects.find(x => x.key === "dancing" && x.sourceId === actor.id); if (e) e.data = { ...e.data, dc: this.casting(actor).dc }; },
      async onSave(battle, actor, t) { battle.addEffect(t, "jig", { source: actor, ends: { id: t.id, at: "end", skip: battle.current() === t ? 1 : 0 } }); }
    }),
    {
      ...base({ name: "Eyebite", level: 6, concentration: true, text: "Concentration. A creature within 60 ft makes a Wisdom save or (your choice) falls Unconscious until it takes damage, panics (Frightened, and Dashes away from you each turn), or sickens (Poisoned). On each of your later turns a Magic action targets another creature; one that saved against this casting can't be targeted again." }),
      target: { type: "creature", who: "enemy", range: 60 },
      tags: ["spell", "concentration", "save"],
      saveAbility: "wis",
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · asleep, panicked or sickened`; },
      validTarget: (battle, actor, t, from) => inRange(battle, actor, t, 60, from),
      async run(battle, actor, sel) {
        const data = { dc: this.casting(actor).dc, saved: [] };
        battle.log(`${actor.name} casts Eyebite.`, { actor });
        const holder = battle.addEffect(actor, "eyebiteGaze", { source: actor, data });
        battle.startConcentration(actor, "Eyebite", [{ target: actor, effect: holder }]);
        await eyebite(battle, actor, sel.targets[0], data);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const t = sel.targets[0];
        return battle.failChance(t, "wis", this.casting(actor).dc) * (t.hp > 10 ? 14 : 4) + 6;
      }
    }
  ];

  Arena.Effects.add({
    spectralStriker: {
      name: "Spectral striker", tone: "good",
      text: "A Bonus Action moves your conjured spirit or weapon and attacks with it.",
      grantsActions: (e) => [{
        id: "striker-" + e.data.id, name: `${e.data.label}: strike`, cost: "bonus", tags: ["spell-sustain", "melee"],
        target: { type: "creature", who: "enemy", range: e.data.move + 200 },
        text: `Move it up to ${e.data.move} feet and make a melee spell attack against a creature within 5 feet of it.`,
        damageType: e.data.type, attackMode: "melee",
        attackBonus: () => e.data.attack, damageExpr: () => e.data.damage,
        validTarget(battle, actor, t) {
          const p = e.data.pos;
          return battle.distance({ x: p.x, y: p.y, size: 1 }, t) <= e.data.move + 5 ? true : `Too far (it moves ${e.data.move} ft)`;
        },
        async run(battle, actor, sel) { await strike(battle, actor, sel.targets[0], e.data); },
        estimate(battle, actor, sel) { return battle.previewAttack(actor, sel.targets[0], this).expectedDamage + (e.data.frighten ? 2 : 0); }
      }]
    }
  });
  async function strike(battle, actor, t, data) {
    data.pos = { x: t.x, y: t.y };
    const r = await battle.attack({ attacker: actor, target: t, source: { name: data.label, tags: ["spell"] }, mode: "melee", bonus: data.attack, damage: data.damage, damageType: data.type, isSpell: true });
    if (r.hit && data.frighten && !t.dead) battle.addEffect(t, "frightened", { source: actor, ends: { id: actor.id, at: "start" } });
  }
  function spectralStriker(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: true, text: o.text }),
      tags: ["spell", "concentration", "attack", "melee"],
      target: { type: "creature", who: "enemy", range: o.range + 5 },
      damageType: o.type, attackMode: "melee",
      attackBonus(actor) { return this.casting(actor).attack; },
      damageExpr(actor, slot = o.level) { return `${o.dice + (slot - o.level) * (o.upcast || 0)}d12+${this.casting(actor).mod}`; },
      summary(actor) { return `${R().signed(this.attackBonus(actor))} to hit · ${this.damageExpr(actor)} ${o.type}, again each turn`; },
      validTarget: (battle, actor, t, from) => inRange(battle, actor, t, o.range + 5, from),
      async run(battle, actor, sel) {
        const c = this.casting(actor);
        const data = { id: this.id, label: o.label, move: o.move, attack: c.attack, damage: this.damageExpr(actor, sel.slotLevel || o.level), type: o.type, frighten: !!o.frighten, pos: { x: actor.x, y: actor.y } };
        battle.endConcentration(actor, `switching to ${o.name}`);
        const e = battle.addEffect(actor, "spectralStriker", { source: actor, data });
        battle.startConcentration(actor, o.name, [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts ${o.name}.`, { actor });
        await strike(battle, actor, sel.targets[0], data);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        return battle.previewAttack(actor, sel.targets[0], this, actor, sel.slotLevel).expectedDamage * 2.5;
      }
    };
  }

  Arena.Effects.add({
    elementalHeld: {
      name: "Held by an elemental", tone: "bad", speedZero: true, condition: true, conditionKey: "restrained",
      text: "Restrained by a conjured elemental spirit. At the start of each turn it repeats the Dexterity save: a success frees it, a failure deals more damage.",
      attackerMods(ctx) { ctx.dis("attacker is Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); }
    },
    auraOfLife: {
      name: "Aura of Life", tone: "good",
      text: "Allies within 30 ft resist Necrotic damage, and a dying ally there regains 1 hit point at the start of its turn.",
      allyResist(c, ally) { return c._battle && c._battle.distance(ally, c) <= 30 ? ["necrotic"] : []; },
      allyTurnStart(battle, c, owner) { if (c.hp <= 0 && !c.dead && battle.distance(owner, c) <= 30) battle.heal(c, 1, "Aura of Life"); }
    },
    dispelEvilGood: {
      name: "Dispel Evil and Good", tone: "good",
      text: "Celestials, Elementals, Fey, Fiends and Undead have Disadvantage on attacks against it. It can end the spell to break their enchantments on an ally or to send one of them home.",
      targetMods(ctx) { if (isType(ctx.attacker, OTHERWORLDLY)) ctx.dis("Dispel Evil and Good"); },
      grantsActions: (e) => [
        {
          id: "dispel-break", name: "Dispel Evil and Good: Break Enchantment", cost: "action", tags: ["spell-sustain"],
          target: { type: "creature", who: "ally", range: 5 },
          text: "End the spell: a creature you touch stops being Charmed or Frightened by Celestials, Elementals, Fey, Fiends or Undead.",
          validTarget: (b, a, t, from) => enchantedBy(b, t).length ? inRange(b, a, t, 5, from) : "Not charmed or frightened by such a creature",
          async run(battle, actor, sel) {
            for (const x of enchantedBy(battle, sel.targets[0])) battle.removeEffect(sel.targets[0], x);
            battle.log(`${actor.name} breaks the enchantment on ${sel.targets[0].name}.`, { actor });
            battle.endConcentration(actor, "Break Enchantment");
          },
          estimate: (b, a, sel) => enchantedBy(b, sel.targets[0]).length * 8
        },
        {
          id: "dispel-dismiss", name: "Dispel Evil and Good: Dismissal", cost: "action", tags: ["spell-sustain", "save"],
          target: { type: "creature", who: "enemy", range: 5 },
          text: `End the spell: a Celestial, Elemental, Fey, Fiend or Undead within 5 ft makes a Charisma save (DC ${e.data.dc}) or is sent back to its home plane.`,
          validTarget: (b, a, t, from) => isType(t, OTHERWORLDLY) ? inRange(b, a, t, 5, from) : "Not a Celestial, Elemental, Fey, Fiend or Undead",
          async run(battle, actor, sel) {
            const t = sel.targets[0];
            battle.endConcentration(actor, "Dismissal");
            const s = await battle.savingThrow(t, "cha", e.data.dc, { label: "Dismissal", by: actor });
            if (!s.success) battle.kill(t, `${t.name} is sent back to its home plane.`);
          },
          estimate: (b, a, sel) => b.failChance(sel.targets[0], "cha", e.data.dc) * (sel.targets[0].hp + 5) - 4
        }
      ]
    },
    seeInvisibility: {
      name: "See Invisibility", tone: "good", seesInvisible: true,
      text: "Sees Invisible creatures: they get no Advantage or Disadvantage against it for being Invisible."
    },
    trueSeeing: {
      name: "True Seeing", tone: "good", senses: { truesight: 120 },
      text: "Truesight 120 ft: Invisible creatures get no benefit against it."
    },
    mindBlank: {
      name: "Mind Blank", tone: "good", conditionImmune: ["charmed"],
      text: "Immune to Psychic damage and the Charmed condition.",
      immune: () => ["psychic"]
    },
    aquaticAdaptation: { name: "Alter Self (Aquatic)", tone: "good", text: "Gills and webbed limbs: a Swim Speed equal to its Speed.", swimSpeed: c => c.baseSpeed },
    naturalWeapons: {
      name: "Alter Self", tone: "good",
      text: "Natural weapons: Unarmed Strikes deal 1d6 damage and use the spellcasting modifier for attack and damage rolls.",
      grantsActions: (e, c) => [Arena.Actions.weapon({
        id: "alter-self-claws", name: "Natural Weapon (Alter Self)", bonus: c.prof + e.data.mod, damage: `1d6+${e.data.mod}`, type: "slashing",
        text: "Claws, fangs or horns grown with Alter Self."
      })]
    },
    dragonsBreath: {
      name: "Dragon's Breath", tone: "good",
      text: "A Magic action exhales a 15-foot cone of energy (Dexterity save for half).",
      grantsActions: (e) => [saveSpell({
        id: "dragons-breath-exhale", name: `Dragon's Breath: exhale (${e.data.type})`, level: 0, ability: "dex", damage: e.data.dice, type: e.data.type, half: true, isSpell: false,
        castWith: { ability: e.data.ability, dc: e.data.dc }, area: { shape: "cone", size: 15 },
        text: `15-foot cone: Dexterity save, ${e.data.dice} ${e.data.type} damage, half on a success.`
      })]
    },
    faithfulHound: {
      name: "Faithful Hound", tone: "good",
      text: "An invisible hound guards a spot: at the start of your turns it bites an enemy within 5 feet of it (Dexterity save or 4d8 Force).",
      async onTurnStart(battle, c, e) {
        const z = battle.zones.find(z => z.id === e.data.zoneId);
        if (!z) { battle.removeEffect(c, e); return; }
        const foes = battle.enemiesOf(c).filter(t => R().isActive(t) && !R().isRemoved(t) && battle.distance({ x: z.x, y: z.y, size: 1 }, t) <= 5);
        if (!foes.length) return;
        const t = foes.reduce((a, b) => (b.hp < a.hp ? b : a));
        const s = await battle.savingThrow(t, "dex", e.data.dc, { label: "Faithful Hound", by: c });
        if (s.success) return;
        const r = D().roll("4d8");
        await battle.dealDamage(t, r.total, "force", { attacker: c, detail: `Faithful Hound: ${r.text}` });
      },
      onRemove(battle, c, e) { const z = battle.zones.find(z => z.id === e.data.zoneId); if (z) battle.removeZone(z); }
    },
    blinking: {
      name: "Blink", tone: "good",
      text: "At the end of each of its turns, a d6 roll of 4–6 sends it to the Ethereal Plane until the start of its next turn."
    },
    ethereal: {
      name: "Ethereal", tone: "good", untargetable: true,
      text: "On the Ethereal Plane (Blink): it can't be targeted or affected until the start of its next turn."
    },
    mazed: {
      name: "Maze", tone: "bad", untargetable: true, speedZero: true,
      text: "Banished into a labyrinth. On its turn it searches for the exit: an Intelligence (Investigation) check, DC 20.",
      async overrideTurn(battle, c, e) {
        const r = await battle.abilityCheck(c, "int", 20, { skill: "investigation", label: "find the way out of the Maze" });
        if (r.success) { relink(battle, e.sourceId, e, c, null); battle.removeEffect(c, e); battle.log(`${c.name} escapes the Maze!`, { actor: c }); }
        return true;
      },
      onRemove(battle, c) { if (!battle.canStandAt(c, c.x, c.y)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } } }
    },
    gaseous: {
      name: "Gaseous Form", tone: "good", endsAtZero: true,

      grantsActions: (e) => e.data?.potion ? [{
        id: "end-gaseous-potion", name: "End Gaseous Form (potion)", cost: "bonus", tags: ["item"], target: { type: "none" },
        text: "Bonus Action: turn solid again.",
        async run(battle, actor) { battle.removeEffect(actor, e); battle.log(`${actor.name} turns solid again.`, { actor }); },
        estimate: (battle, actor) => actor.hp > actor.maxHp / 2 && battle.enemiesOf(actor).some(o => R().isActive(o) && battle.distance(actor, o) <= 30) ? 2 : 0
      }] : [], flySpeed: 10, hover: true, conditionImmune: ["prone"], noAttacks: true, blocksSpells: true, sharesSpace: true,
      text: "A misty cloud: Fly Speed 10 ft (hover), can enter and occupy other creatures' spaces, Resistance to Bludgeoning, Piercing and Slashing damage, immune to Prone, Advantage on Strength, Dexterity and Constitution saves. It can't attack or cast spells.",
      resist: () => ["bludgeoning", "piercing", "slashing"],
      speedCap: 10,
      saveMods(ctx) { if (["str", "dex", "con"].includes(ctx.ability)) ctx.adv("Gaseous Form"); }
    },
    goodberries: {
      name: "Goodberries", tone: "good",
      text: "Magic berries: a Bonus Action eats one (or feeds one to a creature within 5 ft) to restore 1 hit point.",
      grantsActions: (e) => [{
        id: "eat-goodberry", name: `Goodberry (${e.data.left} left)`, cost: "bonus", tags: ["heal"],
        target: { type: "creature", who: "ally", range: 5 },
        text: "A creature within 5 feet (or you) eats a berry and regains 1 hit point.",
        validTarget: (b, a, t) => t.dead ? "Dead" : t.hp >= t.maxHp ? "At full health" : b.distance(a, t) <= 5 ? true : "Too far",
        usable: () => e.data.left > 0 ? true : "No berries left",
        async run(battle, actor, sel) {
          e.data.left--;
          this.name = `Goodberry (${e.data.left} left)`;
          battle.heal(sel.targets[0], 1, "Goodberry");
          if (e.data.left <= 0) battle.removeEffect(actor, e);
        },
        estimate: (b, a, sel) => sel.targets[0].hp <= 0 ? 22 : 0
      }]
    }
  });
  const OTHERWORLDLY = /celestial|elemental|fey|fiend|undead/;

  function enchantedBy(battle, t) {
    return t.effects.filter(e => {
      const def = Arena.Effects.def(e.key), k = def.conditionKey || e.key;
      const src = battle.byId(e.sourceId);
      return ["charmed", "frightened"].includes(k) && src && isType(src, OTHERWORLDLY);
    });
  }

  Arena.Features.add([{
    id: "blink-roll", name: "Blink", text: "",
    async onTurnEnd(battle, c) {
      if (!R().hasEffect(c, "blinking") || c.dead) return;
      const d = D().die(6);
      if (d < 4) { battle.log(`${c.name} stays put (Blink d6: ${d}).`, { actor: c }); return; }
      battle.addEffect(c, "ethereal", { source: c, ends: { id: c.id, at: "start" } });
      battle.log(`${c.name} blinks out to the Ethereal Plane.`, { actor: c, detail: `d6: ${d}` });
    }
  }]);
  const ENERGY5 = ["acid", "cold", "fire", "lightning", "poison"];

  const list2 = [
    spectralStriker({
      name: "Conjure Fey", level: 6, range: 60, move: 30, dice: 3, upcast: 1, type: "psychic", label: "Fey spirit", frighten: true,
      text: "Concentration. A Fey spirit appears within 60 ft and you make a melee spell attack against a creature next to it: 3d12 + your spellcasting modifier Psychic damage, and the target is Frightened until the start of your next turn. On later turns a Bonus Action teleports it 30 ft and repeats the attack. +1d12 per slot level above 6th."
    }),
    spectralStriker({
      name: "Arcane Sword", level: 7, range: 90, move: 30, dice: 4, upcast: 0, type: "force", label: "Arcane Sword",
      text: "Concentration. A spectral sword appears within 90 ft and you make a melee spell attack against a creature next to it: 4d12 + your spellcasting modifier Force damage. On later turns a Bonus Action moves it 30 ft and repeats the attack."
    }),
    {
      ...base({ name: "Conjure Elemental", level: 5, concentration: true, text: "Concentration. A Large elemental spirit appears within 60 ft. An enemy entering its space or starting its turn within 5 feet of it makes a Dexterity save or takes 8d8 damage (Lightning, Thunder, Fire or Cold by element) and is Restrained; it holds one creature at a time. A held creature repeats the save at the start of each turn: success frees it, failure deals 4d8. +1d8 per slot level above 5th." }),
      ...areaMethods({ shape: "sphere", radius: 10, range: 60 }),
      tags: ["spell", "concentration", "zone"],
      saveAbility: "dex",
      summary: () => "Elemental: 8d8 + Restrained, Dex save",
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 5, dc = this.casting(actor).dc;
        const elements = { air: "lightning", earth: "thunder", fire: "fire", water: "cold" };
        const foes = battle.enemiesOf(actor).filter(R().isActive);
        const best = Object.keys(elements).reduce((x, y) => foes.reduce((s, t) => s + battle.damageMultiplier(t, elements[y], actor), 0) > foes.reduce((s, t) => s + battle.damageMultiplier(t, elements[x], actor), 0) ? y : x);
        const el = await battle.ask(actor, { title: "Conjure Elemental", text: "Which element?", options: Object.keys(elements).map(k => ({ id: k, label: `${cap(k)} (${elements[k]})`, primary: k === best })), ai: () => best });
        const type = elements[el];
        battle.endConcentration(actor, "switching to Conjure Elemental");
        battle.startConcentration(actor, "Conjure Elemental", []);
        const zone = battle.addZone({
          owner: actor, x: sel.point.x, y: sel.point.y, radius: 10, name: `${cap(el)} elemental`, concentration: true, startTurn: true, endTurn: false, damage: `${slot + 3}d8`,
          async onHit(b, t) {
            const mine = t.effects.find(e => e.key === "elementalHeld" && e.sourceId === actor.id);
            const holding = b.combatants.some(c => !c.dead && c.effects.some(e => e.key === "elementalHeld" && e.sourceId === actor.id));
            if (!mine && holding) return;
            const s = await b.savingThrow(t, "dex", dc, { label: "Conjure Elemental", by: actor, against: mine ? null : "restrained" });
            if (s.success) { if (mine) { b.removeEffect(t, mine); b.log(`${t.name} breaks free of the elemental.`, { actor: t }); } return; }
            const r = D().roll(mine ? `${slot - 1}d8` : `${slot + 3}d8`);
            await b.dealDamage(t, r.total, type, { attacker: actor, detail: `Elemental: ${r.text}` });
            if (!mine && !t.dead) { const e = b.addEffect(t, "elementalHeld", { source: actor }); if (e) { link(actor, t, e); b.log(`${t.name} is Restrained by the elemental.`, { actor }); } }
          }
        });
        battle.log(`${actor.name} conjures ${/^[ae]/.test(el) ? "an" : "a"} ${el} elemental.`, { actor });
        const first = battle.enemiesOf(actor).filter(t => battle.inZone(zone, t)).sort((a, b) => b.hp - a.hp)[0];
        if (first) await battle.zoneHit(zone, first);
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : Arena.Spells.helpers.zoneEstimate(battle, actor, this, sel, 36 * 0.55, 1.8); }
    },
    {
      ...base({ name: "Conjure Celestial", level: 7, concentration: true, text: "Concentration. A 10-foot-radius pillar of light appears within 90 ft. A creature that enters it or ends its turn there (once per turn) is bathed in Healing Light (allies regain 4d12 + your spellcasting modifier) or Searing Light (enemies make a Dexterity save: 6d12 Radiant, half on a success). You can move the pillar 30 ft on your turn. +1d12 per slot level above 7th." }),
      ...areaMethods({ shape: "sphere", radius: 10, range: 90 }),
      tags: ["spell", "concentration", "zone"],
      saveAbility: "dex",
      summary: () => "Pillar: heals allies 4d12, sears enemies 6d12",
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 7, c = this.casting(actor);
        const heal = `${4 + slot - 7}d12+${c.mod}`, dmg = `${6 + slot - 7}d12`;
        battle.endConcentration(actor, "switching to Conjure Celestial");
        const zone = battle.addZone({
          owner: actor, x: sel.point.x, y: sel.point.y, radius: 10, name: "Conjure Celestial", concentration: true, affectsAll: true, damage: dmg,
          async onHit(b, t) {
            if (!b.hostile(actor, t)) {
              if (t.hp < t.maxHp) { const r = D().roll(heal); b.log(`Healing Light bathes ${t.name}.`, { detail: r.text }); b.heal(t, r.total, "Conjure Celestial"); }
              return;
            }
            const r = D().roll(dmg);
            const s = await b.savingThrow(t, "dex", c.dc, { label: "Searing Light", by: actor });
            const amt = b.saveDamage(t, r.total, s.success, true, "dex");
            if (amt) await b.dealDamage(t, amt, "radiant", { attacker: actor, detail: `Searing Light: ${r.text}` });
          }
        });
        const mover = battle.addEffect(actor, "movableZone", { source: actor, data: { zoneId: zone.id, name: "the pillar of light", move: 30, cost: "free" } });
        battle.startConcentration(actor, "Conjure Celestial", [{ target: actor, effect: mover }]);
        battle.log(`${actor.name} calls down a pillar of celestial light.`, { actor });
        for (const t of battle.combatants.filter(t => !t.dead && battle.inZone(zone, t))) await battle.zoneHit(zone, t);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        return this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 39 * 0.7 * 2 : Math.min(30, t.maxHp - t.hp) * 0.5), 0);
      }
    },
    {
      ...base({ name: "Aura of Life", level: 4, concentration: true, text: "Concentration. For 10 minutes, you and your allies within 30 ft have Resistance to Necrotic damage (and their hit point maximums can't be reduced). A dying ally that starts its turn in the aura regains 1 hit point." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "buff"],
      summary: () => "Allies resist necrotic; the dying get back up",
      async run(battle, actor) {
        const e = battle.addEffect(actor, "auraOfLife", { source: actor });
        battle.startConcentration(actor, "Aura of Life", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} radiates an Aura of Life.`, { actor });
      },
      estimate(battle, actor) {
        if (actor.concentration) return 0;
        const allies = battle.alliesOf(actor, true).filter(a => !a.dead && battle.distance(actor, a) <= 30);
        const down = allies.filter(a => a.hp <= 0).length;
        const necro = battle.enemiesOf(actor).some(e => e.actions.some(x => x.damageType === "necrotic"));
        return down * 12 + (necro ? allies.length * 2 : 0);
      }
    },
    {
      ...base({ name: "Dispel Evil and Good", level: 5, concentration: true, text: "Concentration. Celestials, Elementals, Fey, Fiends and Undead have Disadvantage on attack rolls against you. You can end the spell with a Magic action to free an ally you touch from their charms and fears, or to make one of them within 5 ft save (Charisma) or be sent back to its home plane." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "buff"],
      summary: () => "Ward and banish otherworldly creatures",
      async run(battle, actor) {
        const e = battle.addEffect(actor, "dispelEvilGood", { source: actor, data: { dc: this.casting(actor).dc } });
        battle.startConcentration(actor, "Dispel Evil and Good", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Dispel Evil and Good.`, { actor });
      },
      estimate: (b, a) => a.concentration ? 0 : b.enemiesOf(a).filter(e => R().isActive(e) && isType(e, OTHERWORLDLY)).length * 4
    },
    {
      ...buffSpell({ name: "See Invisibility", level: 2, self: true, effect: "seeInvisibility", summary: "See Invisible creatures", text: "For 1 hour you see Invisible creatures: they get no Advantage or Disadvantage against you for being Invisible." }),
      estimate: (b, a) => R().hasEffect(a, "seeInvisibility") ? 0 : b.enemiesOf(a).some(e => R().isActive(e) && e.effects.some(x => (Arena.Effects.def(x.key).conditionKey || x.key) === "invisible")) ? 6 : 0
    },
    {
      ...buffSpell({ name: "True Seeing", level: 6, range: 5, effect: "trueSeeing", summary: "Truesight: see Invisible creatures", text: "A willing creature you touch gains Truesight 120 ft for 1 hour: Invisible creatures get no benefit against it. (Seeing through illusions isn't simulated.)" }),
      estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && e.effects.some(x => (Arena.Effects.def(x.key).conditionKey || x.key) === "invisible")) ? 6 : 0
    },
    buffSpell({ name: "Mind Blank", level: 8, range: 5, effect: "mindBlank", value: 3, summary: "Immune to Psychic damage and Charmed", text: "For 24 hours a willing creature you touch is immune to Psychic damage and the Charmed condition (and to divination and mind reading).",
      aiWhen: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && e.actions.some(x => x.damageType === "psychic" || /charm/i.test(x.name))) }),
    {
      ...base({ name: "Alter Self", level: 2, concentration: true, text: "Concentration. You change your form. In the arena, pick one: Natural Weapons (your Unarmed Strikes deal 1d6 Slashing damage and use your spellcasting modifier instead of Strength for attack and damage rolls) or Aquatic Adaptation (a Swim Speed equal to your Speed). Change Appearance has no effect here." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "buff"],
      summary: () => "Natural weapons (1d6 + modifier) or a Swim Speed",
      async run(battle, actor) {
        const pick = await battle.ask(actor, { title: "Alter Self", text: "Which change?",
          options: [{ id: "weapons", label: "Natural Weapons: claws, 1d6 + modifier", primary: true }, { id: "aquatic", label: "Aquatic Adaptation: swim at your Speed" }], ai: () => "weapons" }) || "weapons";
        if (pick === "aquatic") {
          const e = battle.addEffect(actor, "aquaticAdaptation", { source: actor });
          battle.startConcentration(actor, "Alter Self", [{ target: actor, effect: e }]);
          return battle.log(`${actor.name} grows gills and webbed fingers (Alter Self).`, { actor });
        }
        const mod = this.casting(actor).mod;
        const e = battle.addEffect(actor, "naturalWeapons", { source: actor, data: { mod } });
        battle.startConcentration(actor, "Alter Self", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} grows claws and fangs (Alter Self).`, { actor });
      },
      estimate: (b, a) => a.concentration || a.attacksPerAction < 2 ? 0 : 3
    },
    {
      ...buffSpell({ name: "Dragon's Breath", level: 2, cost: "bonus", range: 5, effect: "dragonsBreath", concentration: true, value: 5, summary: "Breathe a 15-ft cone: 3d6, Dex half", text: "Bonus Action, Concentration. A willing creature you touch can exhale a 15-foot cone as a Magic action: Dexterity save (your DC), 3d6 Acid, Cold, Fire, Lightning or Poison damage (your choice), half on a success. +1d6 per slot level above 2nd." }),
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 2, c = this.casting(actor), t = sel.targets[0];
        const foes = battle.enemiesOf(actor).filter(R().isActive);
        const best = ENERGY5.reduce((x, y) => foes.reduce((s, f) => s + battle.damageMultiplier(f, y, actor), 0) > foes.reduce((s, f) => s + battle.damageMultiplier(f, x, actor), 0) ? y : x);
        const type = await battle.ask(actor, { title: "Dragon's Breath", text: "Which damage type?", options: ENERGY5.map(k => ({ id: k, label: cap(k), primary: k === best })), ai: () => best });
        const e = battle.addEffect(t, "dragonsBreath", { source: actor, data: { dice: `${slot + 1}d6`, type, dc: c.dc, ability: c.ability } });
        battle.startConcentration(actor, "Dragon's Breath", [{ target: t, effect: e }]);
        battle.log(`${actor.name} casts Dragon's Breath on ${t.name} (${type}).`, { actor });
      },

      estimate: (b, a, sel) => a.concentration || R().hasEffect(sel.targets[0], "dragonsBreath") ? 0 : 4
    },
    {
      ...base({ name: "Faithful Hound", level: 4, text: "An invisible, invulnerable hound guards a spot within 30 ft for 8 hours. At the start of each of your turns it bites an enemy within 5 feet of it: Dexterity save or 4d8 Force damage. A Magic action moves it 30 ft." }),
      ...areaMethods({ shape: "sphere", radius: 5, range: 30 }),
      tags: ["spell", "zone"],
      summary: () => "Hound: 4d8 force bite each turn",
      async run(battle, actor, sel) {
        const zone = battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, radius: 5, name: "Faithful Hound", enter: false, endTurn: false, damage: "4d8", maxTargets: 1, onHit: async () => {} });
        battle.addEffect(actor, "faithfulHound", { source: actor, data: { zoneId: zone.id, dc: this.casting(actor).dc } });
        battle.addEffect(actor, "movableZone", { source: actor, data: { zoneId: zone.id, name: "the Faithful Hound", move: 30, cost: "action" } });
        battle.log(`${actor.name} conjures a Faithful Hound.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.effects.some(e => e.key === "faithfulHound")) return 0;
        return this.affected(battle, actor, sel).filter(t => battle.hostile(actor, t)).length ? 18 * 0.55 * 2.5 : 0;
      }
    },
    {
      ...buffSpell({ name: "Blink", level: 3, self: true, effect: "blinking", summary: "50% chance to vanish between turns", text: "For 1 minute, at the end of each of your turns roll a d6: on 4–6 you vanish to the Ethereal Plane until the start of your next turn, out of reach of everything here.",
        after: async (b, a) => { if (!a.features.some(f => f.id === "blink-roll")) a.features.push(Arena.Features.get("blink-roll")); } }),
      estimate: (b, a) => R().hasEffect(a, "blinking") ? 0 : b.enemiesOf(a).filter(R().isActive).length >= 2 ? 6 : 0
    },
    {
      ...base({ name: "Maze", level: 8, concentration: true, text: "Concentration. A creature within 60 ft is banished into a labyrinth (no save). On each of its turns it can search for the exit: an Intelligence (Investigation) check, DC 20. When it escapes or the spell ends, it returns where it was." }),
      target: { type: "creature", who: "enemy", range: 60 },
      tags: ["spell", "concentration"],
      summary: () => "Banish a creature (Int DC 20 to escape)",
      validTarget: (battle, actor, t, from) => inRange(battle, actor, t, 60, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        const e = battle.addEffect(t, "mazed", { source: actor });
        battle.startConcentration(actor, "Maze", [{ target: t, effect: e }]);
        battle.log(`${actor.name} banishes ${t.name} into a Maze.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const t = sel.targets[0];
        return Math.min(40, t.hp) * (1 - battle.checkChance(t, [{ ability: "int", skill: "investigation" }], 20)) * 0.6;
      }
    },
    saveSpell({
      name: "Animal Friendship", level: 1, range: 30, ability: "wis", count: slot => slot,
      filter: t => isType(t, /beast/) ? true : "Only works on Beasts",
      condition: { key: "charmedSpell" }, conditionValue: 4,
      text: "A Beast within 30 ft makes a Wisdom save or is Charmed by you for 24 hours: it won't attack you. It ends if you or your allies damage it. One more Beast per slot level above 1st."
    }),
    {
      ...buffSpell({ name: "Gaseous Form", level: 3, range: 5, effect: "gaseous", concentration: true, count: slot => slot - 2, summary: "Become mist: resist weapons, can't attack", text: "Concentration. A willing creature you touch becomes a misty cloud: Fly Speed 10 ft (it hovers), Resistance to Bludgeoning, Piercing and Slashing damage, immune to Prone, Advantage on Strength, Dexterity and Constitution saves. It can enter and occupy another creature's space. It can't attack or cast spells, and the spell ends on it if it drops to 0 hit points. One more creature per slot level above 3rd." }),

      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (t !== a && t.hp > 0 && t.hp <= t.maxHp / 4 && b.enemiesOf(t).filter(e => R().isActive(e) && b.distance(e, t) <= 5).length >= 2 ? 7 : 0), 0)
    },
    {
      ...base({ name: "Goodberry", level: 1, text: "Ten magic berries appear in your hand for 24 hours. A creature can eat one as a Bonus Action to regain 1 hit point (you can also feed one to a creature within 5 ft)." }),
      target: { type: "self" },
      tags: ["spell", "heal"],
      summary: () => "10 berries: 1 HP each, Bonus Action",
      async run(battle, actor) {
        battle.addEffect(actor, "goodberries", { source: actor, data: { left: 10 } });
        battle.log(`${actor.name} conjures ten goodberries.`, { actor });
      },
      estimate: (b, a) => R().hasEffect(a, "goodberries") ? 0 : b.alliesOf(a).some(x => !x.dead && x.hp <= 0 && b.distance(a, x) <= 35) ? 5 : 0
    },
    {

      ...base({ name: "Plane Shift", level: 7, text: "You and up to eight willing creatures who link hands in a circle are transported to a different plane of existence. In the arena, everyone who goes leaves the fight for good. Pick yourself, then a chain of allies: each within 5 ft of you or of an ally already picked." }),
      target: {
        type: "multi", who: "ally", range: 60, distinct: true, count: () => 9,
        validWith: (battle, actor, t, picks) => t === actor || [actor, ...picks].some(p => p !== t && battle.distance(p, t) <= 5) ? true : "Not linked: pick allies next to you or to someone already picked"
      },
      tags: ["spell"],

      usable: (battle, actor) => Arena.SpellsTravel?.travelBlocked(battle, actor) || true,
      summary: () => "You and up to 8 linked allies leave the fight",
      validTarget: (battle, actor, t) => !R().isAlive(t) ? "Dead" : true,
      async run(battle, actor, sel) {
        const travelers = [...new Set([actor, ...sel.targets])].filter(t => !t.dead).slice(0, 9);
        battle.log(`${actor.name} casts Plane Shift${travelers.length > 1 ? `, hands linked with ${travelers.filter(t => t !== actor).map(t => t.name).join(", ")}` : ""}.`, { actor });
        for (const t of travelers) battle.leaveBattle(t, `${t.name} shifts to another plane and leaves the fight.`);
        battle.checkVictory();
      },
      estimate: () => 0
    }
  ];

  Arena.Spells.add(list);
  Arena.Spells.add(list2);
})();
