/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { saveSpell, base, inRange, areaMethods } = Arena.Spells.builders;
  const { isHumanoid, flee } = Arena.Spells.helpers;
  const typeOf = c => (c.template.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();
  const crValue = cr => { const [a, b] = String(cr ?? 0).split("/").map(Number); return b ? a / b : a || 0; };

  const crOf = c => c.kind === "hero" ? R().charLevel(c) : crValue(c.template.cr);
  const link = (caster, target, effect) => { if (caster?.concentration && effect) caster.concentration.links.push({ target, effect }); };

  const SWAP = ["name", "abilities", "baseAc", "baseSpeed", "baseFly", "baseSwim", "hover", "size", "actions", "attacksPerAction", "resist", "immune", "vuln", "critOn", "features", "saves", "spellcasting"];

  function forms({ maxCR, beastOnly = false, maxSize = 9 }) {
    return (Arena.Monsters || []).filter(m => !m.familiar && (!beastOnly || /\bbeast\b/i.test(m.type || "")) && !/swarm|construct|undead/i.test(m.type || "") &&
      crValue(m.cr) <= maxCR && (m.size || 1) <= maxSize && ((m.speed || 0) >= 10 || m.fly));
  }

  function formValue(m) {
    const hit = b => Math.min(0.95, Math.max(0.3, ((b || 0) + 10) / 20));
    const best = Math.max(0, ...(m.actions || []).filter(a => a.weapon).map(a => D().average(a.weapon.damage) * hit(a.weapon.bonus)));
    return best * (m.attacksPerAction || 1) + m.hp * 0.1 + m.ac * 0.3;
  }
  const strongest = list => list.reduce((a, b) => (formValue(b) > formValue(a) ? b : a), list[0]);
  const weakest = list => list.reduce((a, b) => (formValue(b) < formValue(a) ? b : a), list[0]);

  async function chooseForm(battle, actor, title, list, aiPick) {
    if (!list.length) return null;
    const shown = [aiPick, ...[...list].sort((a, b) => formValue(b) - formValue(a)).filter(m => m !== aiPick).slice(0, 11)];
    const id = await battle.ask(actor, {
      title, text: "Choose the form.", options: shown.map(m => ({ id: m.id, label: `${m.name} (CR ${m.cr}, ${m.hp} HP)`, primary: m === aiPick })), ai: () => aiPick.id
    });
    return list.find(m => m.id === id) || aiPick;
  }

  const Transform = {
    forms, formValue,

    assume(battle, c, form, { keepMind = false, keepSpells = false, tempHpForm = true, tempHp = true, reform = false } = {}) {

      const keptTemp = c.tempHp;
      if (c.shape) Transform.revert(battle, c, true, { keepEffects: reform });
      if (c.form) Arena.WildShape?.revert(battle, c, true);
      const saved = Object.fromEntries(SWAP.map(k => [k, c[k]]));
      saved.abilities = { ...c.abilities };
      const fresh = Arena.createCombatant(form, { team: c.team, controller: c.controller, x: c.x, y: c.y });
      c.size = fresh.size;
      if (!battle.canStandAt(c, c.x, c.y)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
      c.name = `${saved.name} (${form.name})`;
      c.abilities = keepMind ? { ...fresh.abilities, int: saved.abilities.int, wis: saved.abilities.wis, cha: saved.abilities.cha } : { ...fresh.abilities };
      for (const k of ["baseAc", "baseSpeed", "baseFly", "baseSwim", "hover", "resist", "immune", "vuln", "critOn", "attacksPerAction"]) c[k] = fresh[k];
      c.saves = keepMind ? [...new Set([...fresh.saves, ...saved.saves.filter(a => ["int", "wis", "cha"].includes(a))])] : fresh.saves;
      c.features = keepMind ? [...saved.features, ...fresh.features.filter(f => !saved.features.includes(f))] : fresh.features;
      c.actions = keepSpells ? [...fresh.actions, ...saved.actions.filter(a => a.tags?.includes("spell"))] : fresh.actions;
      c.spellcasting = keepSpells ? saved.spellcasting : null;
      const added = Object.keys(fresh.resources).filter(k => !c.resources[k]);
      for (const k of added) c.resources[k] = fresh.resources[k];

      c.shape = { id: form.id, name: form.name, saved, added, tempHpForm };
      if (reform) c.tempHp = keptTemp;
      else if (tempHp) battle.giveTempHp(c, fresh.maxHp, form.name);
      battle.changed();
    },

    revert(battle, c, silent = false, { keepEffects = false } = {}) {
      const s = c.shape;
      if (!s) return;
      c.shape = null;
      for (const k of SWAP) c[k] = s.saved[k];
      for (const k of s.added) delete c.resources[k];
      c.tempHp = 0;
      if (keepEffects) return;
      for (const e of c.effects.filter(e => Arena.Effects.def(e.key).shapeEffect)) {
        battle.removeEffect(c, e);

        const caster = battle.byId(e.sourceId), conc = caster?.concentration;
        if (conc?.links.some(l => l.effect === e)) {
          conc.links = conc.links.filter(l => l.effect !== e);
          if (!conc.links.length) battle.endConcentration(caster, "the shape is gone");
        }
      }
      if (!c.dead && !battle.canStandAt(c, c.x, c.y)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
      if (!silent) battle.log(`${c.name} returns to its true form.`, { actor: c });
      battle.changed();
    }
  };
  Arena.Transform = Transform;

  async function moveInDirection(battle, c, dx, dy) {
    if (!dx && !dy) return false;
    const map = battle.movementMapFor(c);

    const G = Arena.Geometry, o = G.cellCenter(c.x, c.y), v = p => { const q = G.cellCenter(p.x, p.y); return { x: q.x - o.x, y: q.y - o.y }; };
    const along = p => { const d = v(p); return d.x * dx + d.y * dy; }, off = p => { const d = v(p); return Math.abs(d.x * dy - d.y * dx); };
    const spot = battle.bestSquare(c, map, p => along(p) * 10 - off(p));
    if (!spot || along(spot) <= 0) return false;
    await battle.moveAlong(c, map.pathTo(spot.x, spot.y, spot.z));
    return true;
  }
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  Arena.Effects.add({
    polymorphed: {
      name: "Polymorphed", tone: "bad", shapeEffect: true,
      text: "Turned into another creature. It has that creature's statistics; the form's hit points are temporary hit points, and it changes back when they're gone or the spell ends.",
      onRemove(battle, c) { Transform.revert(battle, c); }
    },
    shapeChanged: {
      name: "Shape changed", tone: "good", shapeEffect: true,
      text: "In another creature's form: that creature's statistics, with the form's hit points as temporary hit points. It changes back when the spell ends, or (Polymorph, True Polymorph) when those are gone. Shapechange: they don't end the form, and a Magic action changes to another form.",
      onRemove(battle, c) { Transform.revert(battle, c); },

      grantsActions: (e, c) => e.data?.shapechange ? [{
        id: "shapechange-again", name: "Shapechange: New Form", cost: "action", tags: ["spell-sustain"], target: { type: "none" },
        text: "Magic action: shape-shift into a different eligible form (Challenge Rating up to your level, not a Construct or Undead).",
        async run(battle, actor) {
          const list = forms({ maxCR: e.data.maxCR }).filter(m => m.id !== actor.shape?.id);
          const form = await chooseForm(battle, actor, "Shapechange", list, strongest(list));
          if (!form) return;
          Transform.assume(battle, actor, form, { keepMind: true, keepSpells: true, tempHpForm: false, reform: true });
          battle.log(`${actor.name.replace(/ \(.*\)$/, "")} shifts into ${/^[aeiou]/i.test(form.name) ? "an" : "a"} ${form.name}.`, { actor });
        },
        estimate: () => 0
      }] : []
    },
    dominated: {
      name: "Dominated", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Charmed and under the caster's control: it fights for the caster's side. Each time it takes damage it repeats the Wisdom save, ending the spell on a success.",
      async onDamaged(battle, c, dealt, opts, e) {
        if (c.dead || !c.effects.includes(e) || e.data.noResave) return;
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Dominate", by: battle.byId(e.sourceId) });
        if (s.success) { battle.removeEffect(c, e); battle.log(`${c.name} throws off the domination.`, { actor: c }); }
      },
      onRemove(battle, c, e) {
        if (!e.data.team) return;
        c.team = e.data.team;
        c.controller = e.data.controller;
        battle.checkVictory?.();
      }
    },
    confused: {
      name: "Confused", tone: "bad", noReactions: true, noBonusActions: true,
      text: "Can't take Bonus Actions or Reactions. At the start of each turn it rolls a d10: 1 wanders off (north, east, south or west), 2–6 does nothing, 7–8 attacks a random creature within reach, 9–10 acts normally. It repeats the Wisdom save at the end of each turn.",
      async overrideTurn(battle, c) {
        const d = D().die(10);
        if (d >= 9) { battle.log(`${c.name} shakes off its confusion this turn (d10: ${d}).`, { actor: c }); return false; }
        if (d === 1) {
          const [dx, dy] = DIRS[D().die(4) - 1];
          battle.log(`${c.name} wanders off in confusion (d10: 1).`, { actor: c });
          await moveInDirection(battle, c, dx, dy);
          return true;
        }
        if (d <= 6) { battle.log(`${c.name} stands bewildered and does nothing (d10: ${d}).`, { actor: c }); return true; }
        const reach = battle.reachOf(c);
        const near = battle.combatants.filter(o => o !== c && R().isActive(o) && !R().isRemoved(o) && battle.distance(c, o) <= reach);
        battle.log(`${c.name} lashes out in confusion (d10: ${d}).`, { actor: c });
        if (!near.length) return true;
        const t = near[D().die(near.length) - 1];
        const w = battle.actionsOf(c).find(a => a.weapon && a.tags?.includes("melee") && a.validTarget?.(battle, c, t) === true);
        if (w && battle.canUse(c, w) === true) await battle.perform(c, w, { targets: [t] });
        return true;
      }
    },
    suggested: {
      name: "Suggestion", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Charmed and following a suggestion to leave the fight: it moves away from the caster each turn. Ends if the caster or the caster's allies damage it.",
      onDamaged(battle, c, dealt, opts, e) {
        const caster = battle.byId(e.sourceId), a = opts.attacker;
        if (a && caster && (a === caster || !battle.hostile(caster, a))) battle.removeEffect(c, e);
      },
      async overrideTurn(battle, c, e) {
        const from = battle.byId(e.sourceId);
        if (!from || from.dead) return false;
        battle.log(`${c.name} follows the suggestion and walks away.`, { actor: c });
        await flee(battle, c, from);
        return true;
      }
    },
    calmed: {
      name: "Calmed", tone: "bad", condition: true, conditionKey: "charmed", endsOnDamage: true, endsOnAllyDamaged: true,
      text: "Indifferent toward its enemies (Calm Emotions): it doesn't fight. Ends if it takes damage or sees one of its allies take damage.",
      async overrideTurn(battle, c) { battle.log(`${c.name} feels no urge to fight.`, { actor: c }); return true; }
    },
    compelled: {
      name: "Compelled", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Charmed (Compulsion): on its turn it must move as far as it can in the direction the caster chooses. After moving it repeats the Wisdom save.",
      async overrideTurn(battle, c, e) {
        const caster = battle.byId(e.sourceId);
        const dir = caster?.effects.find(x => x.key === "compulsion")?.data.point;

        const to = dir || (caster ? { x: 2 * c.x - caster.x, y: 2 * c.y - caster.y } : null);
        if (!to) return false;
        const dx = Math.sign(to.x - c.x), dy = Math.sign(to.y - c.y);
        battle.log(`${c.name} is compelled to move.`, { actor: c });
        await moveInDirection(battle, c, dx, dy);
        if (c.turn) c.turn.moved += battle.movementLeft(c);

        const se = e.data.afterMove;
        if (se && !c.dead) {
          const s = await battle.savingThrow(c, se.ability, se.dc, { label: "Compulsion", by: caster });
          if (s.success) { battle.removeEffect(c, e); battle.log(`${c.name} shakes off the compulsion.`, { actor: c }); }
        }
        return false;
      }
    },
    compulsion: {
      name: "Compulsion", tone: "good",
      text: "A Bonus Action chooses which way the creatures you compel must move.",
      grantsActions: (e) => [{
        id: "compulsion-direction", name: "Compulsion: choose direction", cost: "bonus", tags: ["spell-sustain"],
        target: { type: "point", range: 300 },
        text: "Pick a square: compelled creatures move toward it on their next turns.",
        validPoint: () => true,
        async run(battle, actor, sel) { e.data.point = { x: sel.point.x, y: sel.point.y }; battle.log(`${actor.name} directs the compelled creatures.`, { actor }); }
      }]
    }
  });

  function polymorphSpell(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: true, text: o.text }),
      target: { type: "creature", who: "any", range: o.range },
      tags: ["spell", "concentration", "save"],
      saveAbility: "wis",
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · turn a foe into a harmless beast, or a friend into a mighty one`; },
      validTarget(battle, actor, t, from) {
        if (t.hp <= 0) return "Not at 0 hit points";
        if (/shapechanger/i.test(t.template.type || "")) return "Shapechangers are unaffected";
        if (!this.formsFor(t).length) return "No form available";
        return inRange(battle, actor, t, o.range, from);
      },
      formsFor: t => forms({ maxCR: crOf(t), beastOnly: o.beastOnly }),
      async run(battle, actor, sel) {
        const t = sel.targets[0], foe = battle.hostile(actor, t);

        const list = this.formsFor(t);
        const form = await chooseForm(battle, actor, o.name, list, foe ? weakest(list) : strongest(list));
        if (!form) return;
        battle.log(`${actor.name} casts ${o.name} on ${t.name}.`, { actor });
        battle.endConcentration(actor, `switching to ${o.name}`);
        if (foe) {
          const s = await battle.savingThrow(t, "wis", this.casting(actor).dc, { label: o.name, by: actor, source: this });
          if (s.success) return;
        }
        Transform.assume(battle, t, form);
        const e = battle.addEffect(t, foe ? "polymorphed" : "shapeChanged", { source: actor });
        battle.startConcentration(actor, o.name, [{ target: t, effect: e }]);
        battle.log(`${t.name.replace(/ \(.*\)$/, "")} becomes ${/^[aeiou]/i.test(form.name) ? "an" : "a"} ${form.name}.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const t = sel.targets[0];
        if (battle.hostile(actor, t)) {

          return battle.failChance(t, "wis", this.casting(actor).dc, null, actor) * (6 + Math.min(t.hp, 120) * 0.12);
        }
        const best = strongest(this.formsFor(t));
        return best && R().isBloodied(t) ? Math.min(best.hp, 60) * 0.3 : 0;
      }
    };
  }

  function dominateSpell(o) {
    return saveSpell({
      name: o.name, level: o.level, range: 60, ability: "wis", concentration: true, saveAdvantage: "you're fighting it",
      filter: o.filter, condition: { key: "dominated" }, conditionValue: 20,
      text: o.text,
      async onFail(battle, actor, t) {
        const e = t.effects.find(x => x.key === "dominated" && x.sourceId === actor.id);
        if (!e) return;
        e.data = { dc: this.casting(actor).dc, team: t.team, controller: t.controller };
        t.team = actor.team;
        t.controller = actor.controller;
        battle.log(`${t.name} now obeys ${actor.name}.`, { actor });
      }
    });
  }

  const list = [
    {
      ...base({ name: "Spike Growth", level: 2, concentration: true, text: "Concentration. The ground in a 20-foot radius within 150 ft sprouts spikes: difficult terrain, and a creature takes 2d4 Piercing damage for every 5 feet it moves into or within the area (teleporting doesn't count)." }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 150 }),
      tags: ["spell", "concentration", "zone"],
      summary: () => "Difficult terrain: 2d4 piercing per 5 ft moved",
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Spike Growth");
        battle.addZone({
          owner: actor, x: sel.point.x, y: sel.point.y, radius: 20, name: "Spike Growth", concentration: true, affectsAll: true, slows: true, enter: false, endTurn: false,
          onHit: async () => {},
          async perStep(b, c) {
            const r = D().roll("2d4");
            await b.dealDamage(c, r.total, "piercing", { attacker: actor, detail: `Spike Growth: ${r.text}` });
          }
        });
        battle.startConcentration(actor, "Spike Growth", []);
        battle.log(`${actor.name} casts Spike Growth.`, { actor });
      },

      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const p = { x: sel.point.x, y: sel.point.y, size: 1 };
        return battle.combatants.filter(c => R().isActive(c) && battle.distance(p, c) <= 30).reduce((s, c) => s + (battle.hostile(actor, c) ? 10 : -12), 0);
      }
    },
    polymorphSpell({
      name: "Polymorph", level: 4, range: 60, beastOnly: true,
      text: "Concentration. A creature within 60 ft turns into a Beast whose Challenge Rating is no higher than its own (or its level): it has the Beast's statistics and the Beast's hit points as temporary hit points, keeping its own hit points. An unwilling target makes a Wisdom save. It reverts when the temporary hit points are gone or the spell ends."
    }),
    polymorphSpell({
      name: "True Polymorph", level: 9, range: 30, beastOnly: false,
      text: "Concentration. A creature within 30 ft turns into another creature whose Challenge Rating is no higher than its own (or its level), with that creature's hit points as temporary hit points. An unwilling target makes a Wisdom save. (Making it permanent after an hour, and turning objects into creatures, isn't simulated.)"
    }),
    {
      ...base({ name: "Shapechange", level: 9, concentration: true, text: "Concentration. You turn into a creature whose Challenge Rating is no higher than your level (not a Construct or Undead), gaining its statistics and its hit points as temporary hit points (they don't end the form). You keep your own hit points, Intelligence, Wisdom, Charisma, features and Spellcasting. A Magic action shape-shifts you into another eligible form (no new temporary hit points)." }),
      target: { type: "self" },
      tags: ["spell", "concentration", "buff"],
      summary: () => "Become a mighty creature",
      async run(battle, actor) {
        const list = forms({ maxCR: R().charLevel(actor) });
        const form = await chooseForm(battle, actor, "Shapechange", list, strongest(list));
        if (!form) return;
        battle.endConcentration(actor, "switching to Shapechange");
        Transform.assume(battle, actor, form, { keepMind: true, keepSpells: true, tempHpForm: false });
        const e = battle.addEffect(actor, "shapeChanged", { source: actor, data: { shapechange: true, maxCR: R().charLevel(actor) } });
        battle.startConcentration(actor, "Shapechange", [{ target: actor, effect: e }]);
        battle.log(`${actor.name.replace(/ \(.*\)$/, "")} takes the shape of ${/^[aeiou]/i.test(form.name) ? "an" : "a"} ${form.name}.`, { actor });
      },
      estimate: (b, a) => a.concentration || a.shape || !b.enemiesOf(a).some(R().isActive) ? 0 : 25
    },
    {
      ...base({ name: "Animal Shapes", level: 8, text: "Willing creatures you choose within 30 ft turn into Large or smaller Beasts of Challenge Rating 4 or lower for 24 hours, gaining the Beast's statistics (keeping Intelligence, Wisdom and Charisma) and its hit points as temporary hit points. They can't cast spells." }),
      target: { type: "multi", who: "ally", range: 30, distinct: true, count: () => 6 },
      tags: ["spell", "buff"],
      summary: () => "Allies become CR 4 beasts",
      validTarget: (battle, actor, t, from) => t.hp <= 0 ? "Down" : t.shape ? "Already transformed" : inRange(battle, actor, t, 30, from),
      async run(battle, actor, sel) {
        const list = forms({ maxCR: 4, beastOnly: true, maxSize: 2 });
        const form = await chooseForm(battle, actor, "Animal Shapes", list, strongest(list));
        if (!form) return;
        battle.log(`${actor.name} casts Animal Shapes.`, { actor });
        for (const t of sel.targets) {
          Transform.assume(battle, t, form, { keepMind: true });
          battle.addEffect(t, "shapeChanged", { source: actor });
        }
      },

      estimate: (b, a, sel) => sel.targets.filter(t => !t.spellcasting && !t.shape).length * 12
    },
    dominateSpell({
      name: "Dominate Beast", level: 4, filter: t => /\bbeast\b/.test(typeOf(t)) ? true : "Only works on Beasts",
      text: "Concentration. A Beast within 60 ft makes a Wisdom save (with Advantage, since you're fighting it) or is Charmed and fights on your side. Each time it takes damage it repeats the save, ending the spell on a success."
    }),
    dominateSpell({
      name: "Dominate Person", level: 5, filter: t => isHumanoid(t) ? true : "Only works on Humanoids",
      text: "Concentration. A Humanoid within 60 ft makes a Wisdom save (with Advantage, since you're fighting it) or is Charmed and fights on your side. Each time it takes damage it repeats the save, ending the spell on a success."
    }),
    dominateSpell({
      name: "Dominate Monster", level: 8, filter: () => true,
      text: "Concentration. A creature within 60 ft makes a Wisdom save (with Advantage, since you're fighting it) or is Charmed and fights on your side. Each time it takes damage it repeats the save, ending the spell on a success."
    }),
    (() => {
      const spell = saveSpell({
        name: "Confusion", level: 4, ability: "wis", concentration: true, area: { shape: "sphere", radius: 10, range: 90 },
        condition: { key: "confused", saveEnds: true }, conditionValue: 9,
        text: "Concentration. Each creature in a 10-foot radius within 90 ft makes a Wisdom save or is confused: no reactions, and each turn a d10 decides — 1 wander off, 2–6 do nothing, 7–8 attack a random creature in reach, 9–10 act normally. It can't take Bonus Actions either. It repeats the save at the end of each turn. The radius grows by 5 feet per slot level above 4th (the map preview shows the 10-foot one)."
      });

      spell.affected = (battle, actor, sel, from) => areaMethods({ shape: "sphere", radius: 10 + 5 * Math.max(0, (sel.slotLevel || 4) - 4), range: 90 }).affected(battle, actor, sel, from);
      return spell;
    })(),
    saveSpell({
      name: "Suggestion", level: 2, range: 30, ability: "wis", concentration: true,
      condition: { key: "suggested" }, conditionValue: 12,
      text: "Concentration. A creature within 30 ft makes a Wisdom save or is Charmed and follows your suggestion: here, to walk away from the fight. It ends if you or your allies damage the target."
    }),
    saveSpell({
      name: "Mass Suggestion", level: 6, range: 60, ability: "wis", count: () => 12,
      condition: { key: "suggested" }, conditionValue: 12,
      text: "Up to twelve creatures within 60 ft make a Wisdom save or are Charmed and follow your suggestion (here, to walk away from the fight) for 24 hours. It ends on a creature that you or your allies damage."
    }),
    saveSpell({
      name: "Calm Emotions", level: 2, ability: "cha", concentration: true, area: { shape: "sphere", radius: 20, range: 60 },
      filter: (t, actor, battle) => !isHumanoid(t) ? "Only Humanoids" : battle && !battle.hostile(actor, t) ? "Allies aren't calmed" : true,
      condition: { key: "calmed" }, conditionValue: 10,
      text: "Concentration. Each enemy Humanoid in a 20-foot radius within 60 ft makes a Charisma save or becomes indifferent and stops fighting until it takes damage or sees one of its allies take damage. Your allies in the area stop being Charmed or Frightened.",
      async after(battle, actor, sel) {
        for (const t of battle.alliesOf(actor, true).filter(t => battle.distance({ x: sel.point.x, y: sel.point.y, size: 1 }, t) <= 20)) {
          for (const e of t.effects.filter(e => ["charmed", "frightened"].includes(Arena.Effects.def(e.key).conditionKey || e.key))) battle.removeEffect(t, e);
        }
      }
    }),
    {
      ...saveSpell({
        name: "Compulsion", level: 4, range: 30, ability: "wis", concentration: true, count: () => 6,
        condition: { key: "compelled", saveEnds: true }, conditionValue: 6,
        text: "Concentration. Creatures you choose within 30 ft make a Wisdom save or are Charmed. On your turns a Bonus Action picks a direction; on its turn each must use all its movement going that way (it can still act), then repeats the save. (Without a direction, they move away from you.)",
        async after(battle, actor, sel, targets) {

          for (const t of targets || []) for (const x of t.effects) if (x.key === "compelled" && x.sourceId === actor.id && x.data.saveEnds) { x.data.afterMove = x.data.saveEnds; delete x.data.saveEnds; }
          const e = battle.addEffect(actor, "compulsion", { source: actor, data: { point: null } });
          link(actor, actor, e);
        }
      })
    }
  ];

  Arena.Spells.add(list);
})();
