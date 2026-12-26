/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry;
  const tpl = id => Arena.Monsters.find(m => m.id === id && !m.source);
  const act = (t, id) => t?.actions.find(a => a.id === id);
  const dropNotSim = (t, ...names) => { t.notSimulated = (t.notSimulated || []).filter(n => !names.includes(n)); };
  const raw = id => (Arena.MonsterData || []).find(m => m.id === id);
  const rawEntry = (id, name) => { const m = raw(id); return m && [...(m.actions || []), ...(m.bonus || []), ...(m.traits || [])].find(e => e.name === name); };
  const sees = (b, a, x) => Arena.Vision.canSee(b, a, x);
  const active = c => !c.dead && R().isActive(c) && !R().isRemoved(c);
  const SIZE_WORDS = ["tiny", "small", "medium", "large", "huge", "gargantuan"];

  Arena.Effects.add({
    slowingBreath: {
      name: "Slowed (Slowing Breath)", tone: "bad", noReactions: true, actionOrBonus: true, speedPenalty: c => Math.floor(c.baseSpeed / 2),
      text: "Can't take Reactions, its Speed is halved, and on its turn it takes either an action or a Bonus Action, not both (until the end of its next turn)."
    },
    weakeningBreath: {
      name: "Weakened (Weakening Breath)", tone: "bad",
      describe: e => `Disadvantage on Strength-based D20 Tests and −${e.data.dice} on its damage rolls; it repeats the Strength save at the end of each turn.`,
      text: "Disadvantage on Strength-based D20 Tests, and it subtracts a die from its damage rolls. It repeats the save at the end of each of its turns; after 1 minute it succeeds automatically.",
      attackerMods(ctx) { if (ctx.action?.abilityFor?.(ctx.attacker) === "str") ctx.dis("Weakening Breath"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.dis("Weakening Breath"); },
      saveMods(ctx) { if (ctx.ability === "str") ctx.dis("Weakening Breath"); },
      onAttackHit(h, e) { h.flatDamage.push({ value: -D().roll(e.data.dice).total, type: h.main.type, label: "Weakening Breath", floor1: true }); }
    },
    fireAversion: {
      name: "Aversion to Fire", tone: "bad", text: "Burned: Disadvantage on attack rolls and ability checks until the end of its next turn.",
      attackerMods(ctx) { ctx.dis("Aversion to Fire"); }, checkMods(ctx) { ctx.dis("Aversion to Fire"); }
    },
    golemBerserk: {
      name: "Berserk", tone: "bad",
      text: "Berserk: on each of its turns it attacks the nearest creature it can see, friend or foe. It stays berserk until it's destroyed or no longer Bloodied.",
      async overrideTurn(b, c) {
        const near = b.combatants.filter(o => o !== c && active(o) && sees(b, c, o)).sort((x, y) => b.distance(c, x) - b.distance(c, y));
        b.log(`${c.name} rages berserk.`, { actor: c });
        if (near.length) await attackCreature(b, c, near[0]);
        return true;
      }
    },
    corrodedWeapon: {
      name: "Corroded weapon", tone: "bad",
      describe: e => `Its weapons were eaten by an ooze: ${Object.entries(e.data.pen).map(([id, n]) => `${e.data.names[id] || id} −${n}${n >= 5 ? " (destroyed)" : ""}`).join(", ")}.`,
      text: "A weapon eaten by an ooze takes a cumulative −1 penalty to attack rolls; at −5 it's destroyed.",
      attackerMods(ctx, e) { const n = e.data.pen[ctx.action?.id]; if (n) ctx.flatBonus.push({ value: -n, label: "corroded" }); },
      blocksAction(action, e) { return (e.data.pen[action.id] || 0) >= 5 ? "Destroyed by an ooze" : null; }
    }
  });

  async function attackCreature(b, c, t) {
    const melee = () => b.actionsOf(c).filter(a => a.weapon && a.tags?.includes("melee"));
    const reach = Math.max(5, ...melee().map(a => a.weapon.reach || 5));
    if (b.distance(c, t) > reach) {
      const map = b.movementMapFor(c);
      const spot = b.bestSquare(c, map, p => { const d = b.distance({ ...c, x: p.x, y: p.y, z: p.z ?? c.z }, t); return (d <= reach ? 10000 : 0) - d; });
      if (spot && (spot.x !== c.x || spot.y !== c.y)) await b.moveAlong(c, map.pathTo(spot.x, spot.y, spot.z));
    }
    for (let i = 0; i < 8 && !t.dead && active(c); i++) {
      const w = melee().find(a => b.canUse(c, a) === true && (a.validTarget ? a.validTarget(b, c, t) === true : b.distance(c, t) <= (a.weapon.reach || 5)));
      if (!w) break;
      await b.perform(c, w, { targets: [t] });
    }
  }

  const absorption = (type, name) => ({
    id: `${type}-absorption`, name,
    text: `${type[0].toUpperCase() + type.slice(1)} damage heals it instead: it takes none and regains that many Hit Points.`,
    reduceIncoming(b, c, info) {
      const n = info.byType[type] || 0;
      if (n <= 0) return;
      info.byType[type] = 0;
      b.later(async () => { if (!c.dead) { const got = b.heal(c, n, name); if (got) b.log(`${c.name} absorbs the ${type} and regains ${got} Hit Points (${name}).`, { actor: c }); } });
    }
  });

  const corrosive = burn => ({
    id: burn ? "corrosive-form-burning" : "corrosive-form", name: "Corrosive Form",
    text: `${burn ? `A creature that hits it with a melee attack takes ${burn} Acid damage. ` : ""}A nonmagical weapon that hits it takes a cumulative −1 penalty to attack rolls, and is destroyed at −5.`,
    async afterHitBy(b, me, attacker, { mode, opts }) {
      if (!attacker || attacker.dead) return;
      const src = opts?.source;
      if (opts?.isWeapon && src?.id && !src.weapon?.magic && !opts.magical && !opts.isSpell) {
        let e = attacker.effects.find(x => x.key === "corrodedWeapon");
        if (!e) e = b.addEffect(attacker, "corrodedWeapon", { source: attacker, data: { pen: {}, names: {} } });
        if (e) {
          e.data.pen[src.id] = (e.data.pen[src.id] || 0) + 1;
          e.data.names[src.id] = src.name;
          b.log(e.data.pen[src.id] >= 5 ? `${attacker.name}'s ${src.name} dissolves.` : `${attacker.name}'s ${src.name} corrodes (−${e.data.pen[src.id]} to hit).`, { actor: me });
        }
      }
      if (burn && mode === "melee") await b.dealDamage(attacker, D().roll(burn).total, "acid", { attacker: me, source: { name: "Corrosive Form" } });
    }
  });

  Arena.Features.add([
    absorption("acid", "Acid Absorption"),
    absorption("lightning", "Lightning Absorption"),
    absorption("fire", "Fire Absorption"),
    corrosive("1d8"),
    corrosive(null),
    {
      id: "aversion-to-fire", name: "Aversion to Fire",
      text: "After it takes Fire damage: Disadvantage on attack rolls and ability checks until the end of its next turn.",
      onDamaged(b, c) { if (!c.dead && c._lastDamageByType?.fire > 0) b.addEffect(c, "fireAversion", { source: c, ends: b.untilEndOfNextTurn(c) }); }
    },
    {
      id: "golem-berserk", name: "Berserk",
      text: "Starting its turn Bloodied, it rolls a d6: on a 6 it goes berserk, attacking the nearest creature it can see each turn until it's destroyed or no longer Bloodied.",
      onTurnStart(b, c) {
        const on = c.effects.find(e => e.key === "golemBerserk");
        if (on && !R().isBloodied(c)) { b.removeEffect(c, on); b.log(`${c.name} calms down.`, { actor: c }); return; }
        if (on || !R().isBloodied(c)) return;
        const d = D().die(6);
        if (d === 6) { b.addEffect(c, "golemBerserk", { source: c }); b.log(`${c.name} goes berserk!`, { actor: c, detail: "d6: 6" }); }
      }
    },
    {

      id: "ooze-split", name: "Split",
      text: "Reaction: while Large or Medium with 10+ Hit Points, when it becomes Bloodied or is subjected to Lightning or Slashing damage it splits into two, each one size smaller, sharing its Hit Points.",
      reduceIncoming(b, c, info) {
        const was = R().isBloodied(c), ls = (info.byType.lightning || 0) > 0 || (info.byType.slashing || 0) > 0;
        b.later(async () => { if (!c.dead && (ls || (!was && R().isBloodied(c)))) await split(b, c); });
      }
    },
    {

      id: "roper-tentacles", name: "Tentacles",
      text: "Its Tentacle attacks deal no damage: they grapple (and poison) instead.",
      onAttackHit(h) { if (h.opts.source?.id === "tentacle") h.noDamage = true; }
    }
  ]);

  async function split(b, c) {
    const rank = R().sizeRank(c);
    if (rank < 2 || rank > 3 || c.hp < 10 || !R().canReact(c)) return;
    const yes = await b.ask(c, { title: "Split", text: `${c.name} can split in two. Use its Reaction?`, options: [{ id: "yes", label: "Split", primary: true }, { id: "no", label: "Don't" }], ai: () => "yes" });
    if (yes !== "yes") return;
    c.reactionAvailable = false;
    const hp = Math.floor(c.hp / 2), word = SIZE_WORDS[rank - 1];
    if (c.size > 1) b.resize(c, 1);
    c.sizeWord = word;
    c.hp = c.maxHp = hp;
    const spot = Arena.Summons.spotNear(b, c, 1);
    if (!spot) { b.log(`${c.name} shrinks but has no room to split.`, { actor: c }); return; }
    const twin = Arena.createCombatant(c.template, { team: c.team, controller: c.controller, x: spot.x, y: spot.y });
    twin.name = `${c.name.replace(/ \(split.*\)$/, "")} (split)`;
    twin.size = 1; twin.sizeWord = word; twin.hp = twin.maxHp = hp;
    twin.initiative = c.initiative;
    twin.reactionAvailable = false;
    twin._battle = b;
    b.combatants.push(twin);

    const i = b.order.indexOf(c);
    b.order.splice(i >= 0 ? i + 1 : b.order.length, 0, twin);
    const ro = b.roundOrder;
    if (ro && ro !== b.order) { const j = ro.indexOf(c); if (j > (b.turnIndex ?? 0)) ro.splice(j + 1, 0, twin); }
    b.log(`${c.name} splits in two (${hp} Hit Points each)!`, { actor: c });
    b.changed();
  }

  function chargeAction(t, { name, half, noOpportunity, burrow }) {
    t.actions.push({
      id: "charge", name, cost: "bonus", tags: ["feature", "movement"],
      target: { type: "creature", who: "enemy", range: 500 },
      text: `Moves up to ${half ? "half its Speed" : "its Speed"} straight toward an enemy it can see${noOpportunity ? " without provoking Opportunity Attacks" : ""}.`,
      validTarget: (b, me, x) => !sees(b, me, x) && !burrow ? "Can't see it" : b.distance(me, x) <= 5 ? "Already next to it" : true,
      usable: (b, me) => R().speed(me) < 5 ? "Can't move" : true,
      async run(b, me, sel) {
        const x = sel.targets[0];
        const feet = half ? Math.floor(R().speed(me) / 2) : R().speed(me), from = G().center(me), to = G().center(x);
        const line = G().rayCells(me, to.x - from.x, to.y - from.y, Math.floor(feet / 5));
        await b.reactionMove(me, feet, { title: name, line, noOpportunity, text: `Move up to ${feet} ft straight toward ${x.name}.`, ai: (map, ok) => line.filter(l => ok(l.x, l.y)).pop() || null });
      },

      estimate(b, me, sel) {
        const x = sel.targets?.[0];
        if (!x || !b.hostile(me, x)) return 0;
        const reach = Math.max(5, ...me.actions.filter(a => a.weapon && a.tags?.includes("melee")).map(a => a.weapon.reach || 5));
        if (b.enemiesOf(me).some(e => R().isActive(e) && b.distance(me, e) <= reach)) return 0;
        const feet = half ? Math.floor(R().speed(me) / 2) : R().speed(me);
        return b.distance(me, x) - feet <= reach ? 6 : 1;
      }
    });
  }

  Arena.MonsterTraits = { chargeAction, attackCreature };

  function altBreath(t, name, damageBreath, onFail, extraText, filter) {
    const e = rawEntry(t.id, name), main = act(t, damageBreath);
    if (!e || !main) { console.warn(`monsters-traits.js: ${t.id} lacks ${name} or ${damageBreath}`); return; }
    const a = Arena.Spells.builders.saveSpell({
      id: name.toLowerCase().replace(/ /g, "-"), name, level: 0, isSpell: false, cost: "action",
      ability: e.ability, area: { shape: "cone", size: e.target.size }, range: 5, resource: main.resource, filter,
      text: `${R().ABILITY_NAMES[e.ability]} save, DC ${e.dc}, ${e.target.size}-ft cone: ${extraText} (shares the Breath Weapon's Recharge 5–6)`
    });
    a.casting = () => ({ ability: e.ability, mod: 0, attack: 0, dc: e.dc });
    a.onFail = onFail(e);
    t.actions.splice(t.actions.indexOf(main) + 1, 0, a);
    dropNotSim(t, name);
  }

  for (const id of ["copper-dragon-wyrmling", "young-copper-dragon", "adult-copper-dragon", "ancient-copper-dragon"]) {
    const t = tpl(id);
    if (t) altBreath(t, "Slowing Breath", "acid-breath",
      () => async (b, src, x) => { if (!x.dead) b.addEffect(x, "slowingBreath", { source: src, ends: b.untilEndOfNextTurn(x) }); },
      "no Reactions, half Speed, and an action or a Bonus Action (not both) until the end of its next turn");
  }
  const WEAK_DIE = { "gold-dragon-wyrmling": "1d4", "young-gold-dragon": "1d6", "adult-gold-dragon": "1d6", "ancient-gold-dragon": "1d10" };
  for (const [id, dice] of Object.entries(WEAK_DIE)) {
    const t = tpl(id);
    if (t) altBreath(t, "Weakening Breath", "fire-breath",
      e => async (b, src, x) => { if (!x.dead) b.addEffect(x, "weakeningBreath", { source: src, ends: b.oneMinute(src), data: { dice, saveEnds: { ability: "str", dc: e.dc } } }); },
      `Disadvantage on Strength-based D20 Tests and −${dice} on damage rolls; a save at the end of each turn ends it (1 minute at most); creatures already weakened aren't affected`,
      x => x.effects.some(e => e.key === "weakeningBreath") ? "Already weakened" : true);
  }

  const feat = (id, f, ...names) => { const t = tpl(id); if (!t) return; t.features.push(f); dropNotSim(t, ...names); };
  feat("black-pudding", "corrosive-form-burning", "Corrosive Form");
  feat("gray-ooze", "corrosive-form", "Corrosive Form");
  feat("black-pudding", "ooze-split", "Split");
  feat("ochre-jelly", "ooze-split", "Split");
  feat("clay-golem", "acid-absorption", "Acid Absorption");
  feat("clay-golem", "golem-berserk", "Berserk");
  feat("flesh-golem", "golem-berserk", "Berserk");
  feat("flesh-golem", "lightning-absorption", "Lightning Absorption");
  feat("flesh-golem", "aversion-to-fire", "Aversion to Fire");
  feat("iron-golem", "fire-absorption", "Fire Absorption");
  feat("shambling-mound", "lightning-absorption", "Lightning Absorption");

  { const t = tpl("troll"); if (t) { chargeAction(t, { name: "Charge", half: true }); dropNotSim(t, "Charge"); } }
  { const t = tpl("xorn"); if (t) { chargeAction(t, { name: "Charge", half: false, burrow: true }); dropNotSim(t, "Charge"); } }

  {
    const t = tpl("ettercap");
    if (t) {
      t.actions.push({
        id: "reel", name: "Reel", cost: "bonus", tags: ["feature"], target: { type: "creature", range: 30 },
        text: "Pulls one creature within 30 ft that its Web Strand Restrains up to 25 ft straight toward it.",
        validTarget: (b, me, x) => b.distance(me, x) > 30 ? "Out of range (30 ft)" : x.effects.some(e => e.key === "restrained" && e.sourceId === me.id) ? true : "Not caught in its web",
        async run(b, me, sel) { const x = sel.targets[0]; b.log(`${me.name} reels ${x.name} in.`, { actor: me }); await b.push(me, x, 25, true); },
        estimate: (b, me, sel) => sel.targets?.[0] && b.hostile(me, sel.targets[0]) && b.distance(me, sel.targets[0]) > 5 ? 4 : 0
      });
      dropNotSim(t, "Reel");
    }
  }

  {
    const t = tpl("roper");
    if (t) {
      const tentacle = Arena.Actions.weapon({
        name: "Tentacle", bonus: 7, reach: 60, damage: "0", type: "bludgeoning",
        text: "No damage: Grappled (escape DC 14) and Poisoned until the grapple ends; up to six creatures at a time. Its tentacles (AC 20, 10 Hit Points) aren't separate targets here.",
        async onHit(b, me, x) {
          const held = b.combatants.filter(o => !o.dead && o.effects.some(e => e.key === "grappled" && e.sourceId === me.id));
          if (held.length >= 6 && !held.includes(x)) { b.log(`${me.name} has no free tentacle.`, { actor: me }); return; }
          if (x.effects.some(e => e.key === "grappled" && e.sourceId === me.id)) return;
          if (b.addEffect(x, "grappled", { source: me, data: { dc: 14 } })) {
            b.addEffect(x, "poisoned", { source: me, data: { whileEffect: "grappled" } });
            b.log(`${x.name} is caught by a tentacle: Grappled and Poisoned.`, { actor: me });
          }
        }
      });
      tentacle.id = "tentacle";
      t.actions.unshift(tentacle);
      t.features.push("roper-tentacles");
      t.actions.push({
        id: "reel", name: "Reel", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Part of its Multiattack (once per turn, after it attacks): pulls each creature it has Grappled up to 30 ft straight toward it.",
        usable(b, me) {
          if (me.turn?.reeled) return "Already used this turn";
          if (!(me.turn?.attacksLeft > 0 || me.turn?.tookAction)) return "Part of its Multiattack";
          return b.combatants.some(o => !o.dead && o.effects.some(e => e.key === "grappled" && e.sourceId === me.id)) ? true : "Nothing grappled";
        },
        async run(b, me) {
          me.turn.reeled = true;
          for (const x of b.combatants.filter(o => !o.dead && o.effects.some(e => e.key === "grappled" && e.sourceId === me.id))) {
            b.log(`${me.name} reels ${x.name} in.`, { actor: me });
            await b.push(me, x, 30, true);
          }
        },
        estimate: (b, me) => b.combatants.some(o => !o.dead && b.hostile(me, o) && b.distance(me, o) > 5 && o.effects.some(e => e.key === "grappled" && e.sourceId === me.id)) ? 5 : 0
      });
      dropNotSim(t, "Tentacle", "Reel");
    }
  }

  Arena.Effects.add({
    elementalFrozen: {
      name: "Freezing", tone: "bad", speedReduction: 20,
      text: "Cold damage stiffens it: Speed −20 ft until the end of its next turn."
    },
    warCry: {
      name: "War Cry", tone: "good",
      text: "Advantage on attack rolls until the start of the frost giant's next turn.",
      attackerMods(ctx) { ctx.adv("War Cry"); }
    },
    wispVanish: {
      name: "Invisible (Vanish)", tone: "good", condition: true, conditionKey: "invisible",
      text: "The wisp and its light are Invisible while it concentrates, until it makes an attack roll or uses Consume Life.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); },
      beforeAttackRoll(b, c, ctx, e) { (ctx.afterResolve ||= []).push(() => { if (c.effects.includes(e)) b.endConcentration(c, "attacked"); }); }
    },
    stalkerInvisible: {
      name: "Invisible", tone: "good", condition: true, conditionKey: "invisible",
      text: "The stalker is always Invisible.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    }
  });

  const passedCells = c => (c.turn?.visited || []).slice(1);

  Arena.Features.add([

    { id: "air-form", name: "Air Form", sharesSpace: true, text: "It can enter a creature's space and stop there, and slips through gaps as narrow as 1 inch." },
    { id: "water-form", name: "Water Form", sharesSpace: true, text: "It can enter an enemy's space and stop there, and slips through gaps as narrow as 1 inch." },
    {
      id: "fire-form", name: "Fire Form", sharesSpace: true,
      text: "It can enter a creature's space and stop there; the first time it enters a creature's space on a turn, that creature takes 1d10 Fire damage.",
      async anyoneMoved(b, mover, me) {
        if (mover !== me || me.dead) return;
        const keys = new Set(passedCells(me).map(q => `${q.x},${q.y}`));
        for (const x of b.combatants.filter(o => o !== me && !o.dead && !R().isRemoved(o))) {
          if (!G().footprint(x.x, x.y, x.size).some(q => keys.has(`${q.x},${q.y}`)) && !G().footprint(me.x, me.y, me.size).some(q => G().footprint(x.x, x.y, x.size).some(k => k.x === q.x && k.y === q.y))) continue;
          if (!b.oncePerTurn(me, `fire-form-${x.id}`)) continue;
          await b.dealDamage(x, D().roll("1d10").total, "fire", { attacker: me, source: { name: "Fire Form" } });
        }
      }
    },
    {
      id: "water-susceptibility", name: "Water Susceptibility",
      text: "It takes 1d6 Cold damage for every 5 feet it moves in water.",
      async anyoneMoved(b, mover, me) {
        if (mover !== me || me.dead) return;
        const from = Math.max(1, me.turn?._wetSeen || 0);
        if (me.turn) me.turn._wetSeen = me.turn.visited?.length || 0;
        const wet = (me.turn?.visited || []).slice(from).filter(q => G().footprint(q.x, q.y, me.size).some(k => b.grid.isWater(k.x, k.y))).length;
        if (wet) await b.dealDamage(me, D().roll(`${wet}d6`).total, "cold", { source: { name: "Water Susceptibility" } });
      }
    },
    {
      id: "elemental-freeze", name: "Freeze",
      text: "If it takes Cold damage, its Speed decreases by 20 feet until the end of its next turn.",
      onDamaged(b, c) { if (!c.dead && c._lastDamageByType?.cold > 0) b.addEffect(c, "elementalFrozen", { source: c, ends: b.untilEndOfNextTurn(c) }); }
    },
    {

      id: "mimic-adhesive", name: "Adhesive",
      text: "In object form, a Huge or smaller creature that hits it with a melee attack sticks to it: Grappled (escape DC 13, with Disadvantage on the check).",
      async afterHitBy(b, me, attacker, { mode }) {
        if (mode !== "melee" || !attacker || attacker.dead || Arena.ShapeShift?.formId(me) === "true" || R().sizeRank(attacker) > 4) return;
        if (attacker.effects.some(e => e.key === "grappled" && e.sourceId === me.id) || b.distance(me, attacker) > 5) return;
        if (b.addEffect(attacker, "grappled", { source: me, data: { dc: 13, escapeDis: "Adhesive" } })) b.log(`${attacker.name} sticks to ${me.name}!`, { actor: me });
      }
    },
    {
      id: "barbed-hide", name: "Barbed Hide",
      text: "At the start of each of its turns it deals 1d10 Piercing damage to any creature it's grappling or that's grappling it.",
      async onTurnStart(b, me) {
        const stuck = b.combatants.filter(o => o !== me && !o.dead && (o.effects.some(e => e.key === "grappled" && e.sourceId === me.id) || me.effects.some(e => e.key === "grappled" && e.sourceId === o.id)));
        for (const x of stuck) await b.dealDamage(x, D().roll("1d10").total, "piercing", { attacker: me, source: { name: "Barbed Hide" } });
      }
    },
    {
      id: "balor-death-throes", name: "Death Throes",
      text: "When it dies it explodes: each creature within 30 ft makes a Dexterity save (DC 20), taking 9d6 Fire + 9d6 Force damage, half on a success.",
      async onDeath(b, me) {
        b.log(`${me.name} explodes in its death throes!`, { actor: me, kind: "death" });
        const fire = D().roll("9d6").total, force = D().roll("9d6").total;
        for (const x of b.combatants.filter(o => o !== me && !o.dead && !R().isRemoved(o) && b.distance(me, o) <= 30)) {
          const s = await b.savingThrow(x, "dex", 20, { label: "Death Throes", by: me });
          const k = s.success ? 0.5 : 1;
          await b.damage(x, { fire: Math.floor(fire * k), force: Math.floor(force * k) }, { attacker: me, source: { name: "Death Throes" } });
        }
      }
    },
    { id: "bugbear-abduct", name: "Abduct", fastWrestler: true, text: "Moving a creature it's grappling costs it no extra movement." },
    {
      id: "stalker-invisibility", name: "Invisibility", text: "It is always Invisible.",
      onBattleStart(b, c) { if (!c.effects.some(e => e.key === "stalkerInvisible")) b.addEffect(c, "stalkerInvisible", { source: c }); }
    }
  ]);

  feat("air-elemental", "air-form", "Air Form");
  feat("invisible-stalker", "air-form", "Air Form");
  feat("invisible-stalker", "stalker-invisibility", "Invisibility");
  feat("water-elemental", "water-form", "Water Form");
  feat("water-elemental", "elemental-freeze", "Freeze");
  feat("fire-elemental", "fire-form", "Fire Form");
  feat("fire-elemental", "water-susceptibility", "Water Susceptibility");
  feat("mimic", "mimic-adhesive", "Adhesive");
  feat("barbed-devil", "barbed-hide", "Barbed Hide");
  feat("balor", "balor-death-throes", "Death Throes");
  feat("bugbear-warrior", "bugbear-abduct", "Abduct");
  feat("bugbear-stalker", "bugbear-abduct", "Abduct");

  {
    const a = act(tpl("mimic"), "pseudopod");
    if (a?.weapon) {
      const hit = a.weapon.onHit;
      a.weapon.onHit = async (b, me, x, r) => {
        if (hit) await hit(b, me, x, r);
        const g = x.effects.find(e => e.key === "grappled" && e.sourceId === me.id);
        if (g) g.data.escapeDis = "Adhesive";
      };
    }
  }

  {
    const t = tpl("frost-giant");
    if (t) {
      t.actions.push({
        id: "war-cry", name: "War Cry", cost: "bonus", tags: ["feature", "buff"], target: { type: "creature", who: "ally", range: 300, self: true },
        text: "It or one creature of its choice that can see or hear it gains 2d10 + 5 Temporary Hit Points and Advantage on attack rolls until the start of the giant's next turn.",
        validTarget: (b, me, x) => x === me || !b.hostile(me, x) ? true : "Only itself or an ally",
        async run(b, me, sel) {
          const x = sel.targets?.[0] || me;
          b.log(`${me.name} bellows a war cry.`, { actor: me });
          b.giveTempHp(x, D().roll("2d10+5").total, "War Cry");
          b.addEffect(x, "warCry", { source: me, ends: { id: me.id, at: "start" } });
        },
        estimate: (b, me, sel) => { const x = sel.targets?.[0] || me; return b.enemiesOf(me).some(e => R().isActive(e) && b.distance(x, e) <= 15) ? 8 : 2; }
      });
      dropNotSim(t, "War Cry");
    }
  }

  {
    const t = tpl("stone-giant");
    if (t) {
      (t.reactions ||= []);
      const deflect = {
        id: "deflect-missile", name: "Deflect Missile", cost: "reaction", trigger: "incomingDamage", tags: ["feature", "reaction"], target: { type: "none" },
        text: "When a ranged attack roll hits it for Bludgeoning, Piercing or Slashing damage: it reduces that damage by 1d10 + 6; if that stops it all, one creature it can see within 60 ft makes a Dexterity save (DC 17) or takes 1d10 + 6 Force damage.",
        relevant: (b, me, info) => info.fromAttack && info.attackMode === "ranged" && ["bludgeoning", "piercing", "slashing"].some(ty => info.byType[ty] > 0),
        prompt: (b, me, info) => `A missile hits for ${info.total}. Deflect it?`,
        aiWants: () => true,
        async react(b, me, info) {
          let cut = D().roll("1d10+6").total;
          for (const ty of ["bludgeoning", "piercing", "slashing"]) { if (!(info.byType[ty] > 0)) continue; const r = Math.min(cut, info.byType[ty]); info.byType[ty] -= r; cut -= r; }
          b.log(`${me.name} deflects the missile.`, { actor: me });
          if (["bludgeoning", "piercing", "slashing"].some(ty => info.byType[ty] > 0)) return;
          const foes = b.enemiesOf(me).filter(x => active(x) && sees(b, me, x) && b.distance(me, x) <= 60);
          if (!foes.length) return;
          const best = info.attacker && foes.includes(info.attacker) ? info.attacker : foes[0];
          const id = await b.ask(me, { title: "Deflect Missile", text: "Hurl it back at whom?", options: foes.map(x => ({ id: x.id, label: x.name, primary: x === best })), ai: () => best.id });
          const x = b.byId(id) || best;
          const s = await b.savingThrow(x, "dex", 17, { label: "Deflect Missile", by: me });
          if (!s.success) b.later(() => b.dealDamage(x, D().roll("1d10+6").total, "force", { attacker: me, source: { name: "Deflect Missile" } }));
        },
        async run() {}
      };
      t.actions.push(deflect);
      dropNotSim(t, "Deflect Missile");
    }
  }

  {
    const t = tpl("will-o-wisp");
    if (t) {
      t.actions.push({
        id: "consume-life", name: "Consume Life", cost: "bonus", tags: ["feature"], target: { type: "creature", range: 5 },
        text: "One living creature it can see within 5 ft that has 0 Hit Points: Constitution save (DC 10) or it dies, and the wisp regains 3d6 Hit Points.",
        validTarget: (b, me, x) => x === me ? "Not itself" : x.dead || x.hp > 0 ? "Only a creature at 0 Hit Points" : /undead|construct/i.test(x.template.type || "") ? "Not a living creature" : b.distance(me, x) > 5 ? "Out of reach (5 ft)" : true,
        async run(b, me, sel) {
          const x = sel.targets[0];
          for (const e of me.effects.filter(e => e.key === "wispVanish")) b.endConcentration(me, "Consume Life");
          const s = await b.savingThrow(x, "con", 10, { label: "Consume Life", by: me });
          if (s.success || x.dead) return;
          b.kill(x, `${me.name} consumes ${x.name}'s life.`);
          b.heal(me, D().roll("3d6").total, "Consume Life");
        },
        estimate: (b, me, sel) => sel.targets?.[0] && b.hostile(me, sel.targets[0]) ? 30 : 0
      });
      t.actions.push({
        id: "vanish", name: "Vanish", cost: "bonus", tags: ["feature", "buff"], target: { type: "none" },
        text: "The wisp and its light become Invisible while it keeps Concentration; it ends after the wisp makes an attack roll or uses Consume Life.",
        usable: (b, me) => me.effects.some(e => e.key === "wispVanish") ? "Already invisible" : true,
        async run(b, me) {
          const e = b.addEffect(me, "wispVanish", { source: me });
          if (e) b.startConcentration(me, "Vanish", [{ target: me, effect: e }]);
          b.log(`${me.name} winks out of sight.`, { actor: me });
        },
        estimate: (b, me) => me.concentration ? 0 : 4
      });
      dropNotSim(t, "Consume Life", "Vanish");
    }
  }

  {
    const t = tpl("giant-ape");
    if (t) {
      t.resources = { ...(t.resources || {}), "boulder-toss": 1 };
      t.recharge = { ...(t.recharge || {}), "boulder-toss": 6 };
      const a = Arena.Spells.builders.saveSpell({
        id: "boulder-toss", name: "Boulder Toss", level: 0, isSpell: false, cost: "action", ability: "dex",
        damage: "7d6", type: "bludgeoning", half: true, area: { shape: "sphere", radius: 5, range: 90 }, range: 90, resource: "boulder-toss",
        text: "Dexterity save, DC 17, 5-ft-radius sphere within 90 ft: 7d6 bludgeoning, half on a success; Large or smaller creatures that fail fall Prone (Recharge 6)"
      });
      a.casting = () => ({ ability: "dex", mod: 0, attack: 0, dc: 17 });
      a.onFail = async (b, me, x) => { if (!x.dead && R().sizeRank(x) <= 3) b.addEffect(x, "prone", { source: me }); };
      t.actions.push(a);
      dropNotSim(t, "Boulder Toss");
    }
  }

})();
