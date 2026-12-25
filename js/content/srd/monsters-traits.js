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
})();
