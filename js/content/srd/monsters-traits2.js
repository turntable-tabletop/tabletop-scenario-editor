/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry, B = () => Arena.Bodies;
  const tpl = id => Arena.Monsters.find(m => m.id === id && !m.source);
  const act = (t, id) => t?.actions.find(a => a.id === id);
  const dropNotSim = (t, ...names) => { t.notSimulated = (t.notSimulated || []).filter(n => !names.includes(n)); };
  const sees = (b, a, x) => Arena.Vision.canSee(b, a, x);
  const active = c => !c.dead && R().isActive(c) && !R().isRemoved(c);
  const typeOf = c => `${c.template?.type || (c.kind === "hero" ? "humanoid" : "")}`.toLowerCase();
  const isHumanoid = c => Arena.Spells.helpers.isHumanoid(c);
  const feat = (id, f, ...names) => { const t = tpl(id); if (!t) return; t.features.push(f); dropNotSim(t, ...names); };

  const stamp = b => `${b.round}:${b.turnIndex}:${b.current?.()?.id ?? ""}`;
  function turnDamage(b, c) {
    if (c._turnDamage?.stamp !== stamp(b)) c._turnDamage = { stamp: stamp(b), total: 0, byType: {} };
    return c._turnDamage;
  }

  function actsNext(b, owner, newcomer) {
    const ro = b.roundOrder;
    if (!ro || ro === b.order || ro.includes(newcomer)) return;
    const i = ro.indexOf(owner);
    if (i >= 0 && i >= (b.turnIndex ?? 0)) {
      let at = i + 1;
      while (ro[at]?.companionOf === owner.id && ro[at] !== newcomer) at++;
      ro.splice(at, 0, newcomer);
    }
  }

  async function wanderRandomly(b, c) {
    const dirs = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    const [dx, dy] = dirs[D().die(8) - 1];
    const map = b.movementMapFor(c);
    let best = null;
    for (let k = 1; k < 200; k++) {
      const x = c.x + dx * k, y = c.y + dy * k;
      if (!b.grid.inBounds?.(x, y) && (x < 0 || y < 0 || x >= b.grid.width || y >= b.grid.height)) break;
      const path = map.pathTo(x, y, c.z || 0);
      if (!path) break;
      if (map.canStop(x, y)) best = path;
    }
    if (best?.length) await b.moveAlong(c, best);
  }

  Arena.Effects.add({
    gibbered: {
      name: "Gibbering", tone: "bad",
      describe: e => ["", "It does nothing this turn.", "It stumbles off in a random direction this turn.", "It lashes out at a random creature within reach this turn."][e.data.what],
      text: "Overcome by a Gibbering Mouther's babble for this turn: it does nothing, wanders off at random, or attacks a random creature within its reach.",
      async overrideTurn(b, c, e) {
        if (e.data.what === 1) { b.log(`${c.name} stands babbling and does nothing.`, { actor: c }); return true; }
        if (e.data.what === 2) { b.log(`${c.name} stumbles off at random.`, { actor: c }); await wanderRandomly(b, c); return true; }
        const reach = b.reachOf(c);
        const near = b.combatants.filter(o => o !== c && active(o) && b.distance(c, o) <= reach);
        if (!near.length) { b.log(`${c.name} flails at nothing.`, { actor: c }); return true; }
        const t = near[D().die(near.length) - 1];
        const w = b.actionsOf(c).find(a => a.weapon && a.tags?.includes("melee") && a.validTarget?.(b, c, t) === true);
        b.log(`${c.name} lashes out at ${t.name}.`, { actor: c });
        if (w && b.canUse(c, w) === true) await b.perform(c, w, { targets: [t] });
        return true;
      }
    },
    infernalChain: {
      name: "Infernal Chain", tone: "bad", condition: true, conditionKey: "restrained",
      text: "Bound by a fiery chain: Restrained until the end of the chain devil's next turn.",
      attackerMods(ctx) { ctx.dis("Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); },
      speedZero: true
    },
    trollLimbsLost: {
      name: "Missing limbs", tone: "bad",
      describe: e => `${e.data.lost} limb${e.data.lost > 1 ? "s" : ""} severed (1 Exhaustion level each); they grow back the next time it regains Hit Points.`,
      text: "Severed limbs: 1 Exhaustion level for each; they grow back the next time it regains Hit Points.",
      onHealed(b, c, gained, source, e) {
        b.later(() => {
          if (!c.effects.includes(e)) return;
          b.removeExhaustion(c, e.data.lost);
          b.removeEffect(c, e);
          b.log(`${c.name}'s severed limbs grow back.`, { actor: c });
        });
      }
    }
  });

  Arena.Features.add([
    { id: "agile-beast", name: "Agile", noOpportunityAttacks: true, text: "It doesn't provoke an Opportunity Attack when it moves out of an enemy's reach." },
    {
      id: "blurred-form", name: "Blurred Form", text: "Attack rolls against it have Disadvantage unless it has the Incapacitated condition.",
      targetMods(ctx) { if (!R().isIncapacitated(ctx.target)) ctx.dis("Blurred Form"); }
    },
    {

      id: "reactive-every-turn", name: "Reactive", text: "It can take one Reaction on every turn of combat.",
      allyTurnStart(b, c, me) { me.reactionAvailable = true; },
      enemyTurnStart(b, c, me) { me.reactionAvailable = true; }
    },
    {
      id: "hydra-heads", name: "Multiple Heads",
      text: "Five heads. Whenever it takes 25+ damage on a single turn, one head dies; it dies when none are left. At the end of its turn it grows two heads for each head that died since its last turn (unless it took Fire damage since then) and regains 20 Hit Points. It makes one Bite per head, and each head beyond one gives an extra Reaction for Opportunity Attacks only.",
      onBattleStart(b, c) { c._heads = c._heads ?? 5; c._headsLost = 0; c._fireSince = false; c.attacksPerAction = c._heads; },
      opportunityReactions: c => Math.max(0, (c._heads ?? 5) - 1),
      onDamaged(b, c, dealt) {
        if (c.dead) return;
        if (c._lastDamageByType?.fire > 0) c._fireSince = true;
        const td = turnDamage(b, c);
        const before = td.total;
        td.total += dealt;
        if (before >= 25 || td.total < 25) return;
        c._heads = (c._heads ?? 5) - 1;
        c._headsLost = (c._headsLost || 0) + 1;
        c.attacksPerAction = Math.max(1, c._heads);
        b.log(`One of ${c.name}'s heads dies (${c._heads} left).`, { actor: c });
        if (c._heads <= 0) b.later(() => { if (!c.dead) b.kill(c, `${c.name}'s last head dies.`); });
      },
      onTurnEnd(b, c) {
        if (c.dead || !(c._heads > 0)) return;
        const lost = c._headsLost || 0, fire = c._fireSince;
        c._headsLost = 0; c._fireSince = false;
        if (!lost) return;
        if (fire) { b.log(`Fire sears ${c.name}'s stumps: no new heads grow.`, { actor: c }); return; }
        c._heads += 2 * lost;
        c.attacksPerAction = c._heads;
        b.log(`${c.name} grows ${2 * lost} new heads (${c._heads}).`, { actor: c });
        b.heal(c, 20, "Multiple Heads");
      }
    },
    {
      id: "loathsome-limbs", name: "Loathsome Limbs",
      text: "4/Day: if it ends any turn Bloodied after taking 15+ Slashing damage that turn, a limb is severed and becomes a Troll Limb that acts right after the troll's turn. 1 Exhaustion level per missing limb; the limbs grow back the next time it regains Hit Points.",
      onDamaged(b, c) {
        const td = turnDamage(b, c);
        td.byType.slashing = (td.byType.slashing || 0) + (c._lastDamageByType?.slashing || 0);
      },
      async anyTurnEnd(b, me) {
        const td = me._turnDamage;
        if (me.dead || me.hp <= 0 || td?.stamp !== stamp(b) || !((td.byType.slashing || 0) >= 15) || !R().isBloodied(me)) return;
        if (!((me._limbsLeft ?? 4) > 0)) return;
        me._limbsLeft = (me._limbsLeft ?? 4) - 1;
        td.byType.slashing = 0;
        const limbT = tpl("troll-limb");
        let e = me.effects.find(x => x.key === "trollLimbsLost");
        if (e) e.data.lost++; else e = b.addEffect(me, "trollLimbsLost", { source: me, data: { lost: 1 } });
        b.addExhaustion(me, 1, "Loathsome Limbs");
        if (!limbT) return;
        const spot = Arena.Summons.spotNear(b, me, limbT.size || 1);
        if (!spot) return;
        const limb = Arena.createCombatant(limbT, { team: me.team, controller: me.controller, x: spot.x, y: spot.y });
        limb.name = `${me.name}'s severed limb`;
        b.addCombatant(limb, { after: me });
        b.log(`One of ${me.name}'s limbs is severed and starts to crawl on its own!`, { actor: me });
        actsNext(b, me, limb);
      }
    },
    {

      id: "aberrant-ground", name: "Aberrant Ground", text: "The ground in a 10-foot Emanation originating from it is Difficult Terrain.",
      onBattleStart(b, c) {
        if (b.zones.some(z => z.ownerId === c.id && z.name === "Aberrant Ground")) return;
        b.addZone({ owner: c, follow: true, radius: 10, name: "Aberrant Ground", affectsAll: true, slows: true, groundOnly: true, enter: false, endTurn: false, onHit: async () => {} });
      }
    },
    {
      id: "gibbering", name: "Gibbering",
      text: "While it isn't Incapacitated, any creature that starts its turn within 20 ft makes a Wisdom save (DC 10). Failure: it rolls 1d8 — 1–4 it does nothing that turn, 5–6 it moves in a random direction (no action or Bonus Action), 7–8 it makes a melee attack against a random creature within reach.",
      async enemyTurnStart(b, c, me) { await gibber(b, c, me); },
      async allyTurnStart(b, c, me) { await gibber(b, c, me); }
    },
    {
      id: "vile-appearance", name: "Vile Appearance",
      text: "Any Beast or Humanoid that starts its turn within 30 ft and can see the hag's true form makes a Wisdom save (DC 11) or is Frightened until the start of its next turn; on a success it's immune for 24 hours.",
      async enemyTurnStart(b, c, me) {
        if (R().isIncapacitated(me) || !/beast|humanoid/.test(typeOf(c)) || b.distance(me, c) > 30 || !sees(b, c, me)) return;
        if ((me._vileImmune ||= new Set()).has(c.id)) return;
        const s = await b.savingThrow(c, "wis", 11, { label: "Vile Appearance", by: me });
        if (s.success) { me._vileImmune.add(c.id); return; }
        b.addEffect(c, "frightened", { source: me, ends: { id: c.id, at: "start" } });
      }
    },
    {

      id: "unnerving-gaze", name: "Unnerving Gaze",
      text: "Reaction: when a creature it can see starts its turn within 30 ft and can see it, that creature makes a Wisdom save (DC 15) or is Frightened until the end of its turn; on a success it's immune for 24 hours.",
      async enemyTurnStart(b, c, me) {
        if (!R().canReact(me) || b.distance(me, c) > 30 || !sees(b, me, c) || !sees(b, c, me)) return;
        if ((me._gazeImmune ||= new Set()).has(c.id)) return;
        const use = await b.ask(me, { title: "Unnerving Gaze", text: `${c.name} starts its turn under ${me.name}'s gaze. Use the Reaction?`, options: [{ id: "yes", label: "Yes", primary: true }, { id: "no", label: "No" }], ai: () => "yes" });
        if (use !== "yes") return;
        me.reactionAvailable = false;
        const s = await b.savingThrow(c, "wis", 15, { label: "Unnerving Gaze", by: me });
        if (s.success) { me._gazeImmune.add(c.id); return; }
        b.addEffect(c, "frightened", { source: me, ends: { id: c.id, at: "end" } });
      }
    }
  ]);

  async function gibber(b, c, me) {
    if (me.dead || R().isIncapacitated(me) || c === me || c.dead || b.distance(me, c) > 20) return;
    const s = await b.savingThrow(c, "wis", 10, { label: "Gibbering", by: me });
    if (s.success || c.dead) return;
    const d = D().die(8);
    const what = d <= 4 ? 1 : d <= 6 ? 2 : 3;
    b.log(`${c.name} is overcome by the gibbering (d8: ${d}).`, { actor: c });
    b.addEffect(c, "gibbered", { source: me, ends: { id: c.id, at: "end" }, data: { what } });
  }

  feat("deer", "agile-beast", "Agile");
  feat("rat", "agile-beast", "Agile");
  feat("steam-mephit", "blurred-form", "Blurred Form");
  feat("marilith", "reactive-every-turn", "Reactive");
  feat("hydra", "hydra-heads", "Multiple Heads", "Reactive Heads");
  feat("troll", "loathsome-limbs", "Loathsome Limbs");
  feat("gibbering-mouther", "aberrant-ground", "Aberrant Ground");
  feat("gibbering-mouther", "gibbering", "Gibbering");
  feat("sea-hag", "vile-appearance", "Vile Appearance");
  feat("chain-devil", "unnerving-gaze", "Unnerving Gaze");
  { const t = tpl("hydra"); if (t) t.notes = "Multiattack: one Bite per living head."; }

  {
    const t = tpl("goblin-boss");
    if (t) {
      const allies = (b, me) => b.alliesOf(me).filter(a => a !== me && active(a) && R().sizeRank(a) >= 1 && R().sizeRank(a) <= 2 && (a.size || 1) === 1 && b.distance(me, a) <= 5);
      t.actions.push({
        id: "redirect-attack", name: "Redirect Attack", cost: "reaction", trigger: "attackAimed", tags: ["feature", "reaction"], target: { type: "none" },
        text: "When a creature it can see makes an attack roll against it: it swaps places with a Small or Medium ally within 5 ft, and that ally becomes the target instead.",
        relevant: (b, me, info) => info.attacker && sees(b, me, info.attacker) && allies(b, me).length > 0,
        prompt: (b, me, info) => `${info.attacker.name} attacks ${me.name}. Swap places with an ally to take the hit instead?`,
        aiWants: () => true,
        async react(b, me, info) {
          const list = allies(b, me);
          const best = list.reduce((a, x) => (x.hp > a.hp ? x : a), list[0]);
          const id = await b.ask(me, { title: "Redirect Attack", text: "Which ally takes the attack?", options: list.map(x => ({ id: x.id, label: x.name, primary: x === best })), ai: () => best.id });
          const ally = b.byId(id) || best;
          const { x, y, z } = me;
          me.x = ally.x; me.y = ally.y; me.z = ally.z;
          ally.x = x; ally.y = y; ally.z = z;
          b.log(`${me.name} ducks behind ${ally.name}, who takes the attack instead.`, { actor: me });
          b.changed();
          info.target = ally;
        },
        async run() {}
      });
      dropNotSim(t, "Redirect Attack");
    }
  }

  {
    const t = tpl("darkmantle");
    if (t) {
      t.resources = { ...(t.resources || {}), "darkness-aura": 1 };
      t.actions.push({
        id: "darkness-aura", name: "Darkness Aura", cost: "action", resource: "darkness-aura", tags: ["feature", "zone"], target: { type: "none" },
        text: "1/Day: magical Darkness fills a 15-foot Emanation from it while it keeps Concentration (up to 10 minutes). Darkvision can't see through it and no light can illuminate it.",
        async run(b, me) {
          b.endConcentration(me, "Darkness Aura");
          b.addZone({ owner: me, follow: true, radius: 15, name: "Darkness Aura", darkness: true, concentration: true, affectsAll: true, enter: false, endTurn: false });
          b.startConcentration(me, "Darkness Aura", []);
          b.log(`${me.name} blots out the light around it.`, { actor: me });
        },
        estimate: (b, me) => me.concentration ? 0 : b.enemiesOf(me).some(e => active(e) && b.distance(me, e) <= 15 && !R().seesInvisible?.(e) && !(e.senses?.blindsight > 0)) ? 6 : 0
      });
      dropNotSim(t, "Darkness Aura");
    }
  }

  {
    const t = tpl("chain-devil");
    if (t) {
      t.actions.push({
        id: "conjure-infernal-chain", name: "Conjure Infernal Chain", cost: "action", tags: ["feature", "save"], target: { type: "creature", range: 60 },
        text: "Dexterity save (DC 15), one creature it can see within 60 ft. Failure: 2d4 + 4 Fire damage, Restrained until the end of the devil's next turn, and (Large or smaller) pulled up to 30 ft straight toward the devil.",
        validTarget: (b, me, x) => x === me ? "Not itself" : b.distance(me, x) > 60 ? "Out of range (60 ft)" : !sees(b, me, x) ? "Can't see it" : true,
        async run(b, me, sel) {
          const x = sel.targets[0];
          b.log(`${me.name} conjures a fiery chain at ${x.name}.`, { actor: me });
          const s = await b.savingThrow(x, "dex", 15, { label: "Conjure Infernal Chain", by: me });
          if (s.success) { b.log("The chain disappears.", { actor: me }); return; }
          await b.dealDamage(x, D().roll("2d4+4").total, "fire", { attacker: me, source: { name: "Infernal Chain" } });
          if (x.dead) return;
          b.addEffect(x, "infernalChain", { source: me, ends: b.untilEndOfNextTurn(me) });
          if (R().sizeRank(x) <= 3) await b.push(me, x, 30, true);
        },
        estimate: (b, me, sel) => { const x = sel.targets?.[0]; return x && b.hostile(me, x) ? 12 : 0; }
      });
      dropNotSim(t, "Conjure Infernal Chain");
    }
  }

  {
    const t = tpl("wraith");
    if (t) {
      const specters = (b, me) => b.combatants.filter(c => !c.dead && c.companionOf === me.id && c.template.id === "specter").length;
      const corpses = (b, me) => b.combatants.filter(c => B().isBody(c) && isHumanoid(c) && b.distance(me, c) <= 10 && (b.round - (c.diedRound ?? b.round)) <= 10);
      t.actions.push({
        id: "create-specter", name: "Create Specter", cost: "action", tags: ["feature"], target: { type: "none" },
        text: "A Humanoid corpse within 10 ft that died no more than 1 minute ago rises as a Specter under its control (at most seven).",
        usable: (b, me) => specters(b, me) >= 7 ? "Already controls seven specters" : !corpses(b, me).length ? "No fresh Humanoid corpse within 10 ft" : true,
        async run(b, me) {
          const list = corpses(b, me);
          const id = list.length > 1 ? await b.ask(me, { title: "Create Specter", text: "Which corpse?", options: list.map((x, i) => ({ id: x.id, label: x.name, primary: i === 0 })), ai: () => list[0].id }) : list[0].id;
          const body = b.byId(id) || list[0];
          const st = tpl("specter");
          if (!st) return;
          body.noBody = true;
          const c = Arena.Summons.summon(b, me, { ...st, alwaysCommanded: true, summonKind: "undead" }, body, { label: "Specter", link: false });
          if (!c) { body.noBody = false; return; }
          c.name = `${body.name} (Specter)`;
          b.log(`${body.name}'s spirit rises as a Specter under ${me.name}'s control!`, { actor: me, kind: "death" });
          actsNext(b, me, c);
          b.changed();
        },
        estimate: () => 15
      });
      dropNotSim(t, "Create Specter");
    }
  }

  {
    const t = tpl("bulette");
    if (t) {
      const under = (b, me, p) => b.combatants.filter(o => o !== me && active(o) && G().footprint(p.x, p.y, me.size).some(q => b.covers(o, q.x, q.y)));
      t.actions.push({
        id: "deadly-leap", name: "Deadly Leap", cost: "action", tags: ["feature", "save", "movement"], target: { type: "point", range: 15 },
        text: "Spends 5 ft of movement to jump to a space within 15 ft holding one or more Large or smaller creatures. Dexterity save (DC 15) for each: Failure 3d12 Bludgeoning and Prone; Success half damage and pushed 5 ft straight away. Anyone still in its landing space is shoved to the nearest free space.",
        usable: (b, me) => G().aloft(me) ? "It's in the air" : b.walkLeft(me) < 5 ? "Needs 5 ft of movement" : true,
        validPoint(b, me, p) {
          if (G().distanceFt({ x: me.x, y: me.y, size: me.size }, { x: p.x, y: p.y, size: me.size }) > 15) return "Too far (15 ft)";
          const list = under(b, me, p);
          if (!list.length) return "No creature there";
          if (list.some(o => R().sizeRank(o) > 3)) return "Only Large or smaller creatures";
          return true;
        },
        async run(b, me, sel) {
          const p = sel.point, list = under(b, me, p);
          if (me.turn) me.turn.moved += 5;
          const before = { x: me.x, y: me.y, z: me.z, size: me.size };
          b.log(`${me.name} leaps and crashes down!`, { actor: me });
          me.x = p.x; me.y = p.y; me.z = 0;
          const dmg = D().roll("3d12").total;
          for (const x of list) {
            const s = await b.savingThrow(x, "dex", 15, { label: "Deadly Leap", by: me });
            await b.dealDamage(x, s.success ? Math.floor(dmg / 2) : dmg, "bludgeoning", { attacker: me, source: { name: "Deadly Leap" } });
            if (x.dead) continue;
            if (s.success) await b.push(me, x, 5);
            else b.addEffect(x, "prone", { source: me });
          }
          for (const x of list) if (!x.dead && G().footprint(me.x, me.y, me.size).some(q => b.covers(x, q.x, q.y))) {
            const q = b.nearestFreeSquare(x);
            if (q) { x.x = q.x; x.y = q.y; }
          }
          b.changed();
          await b.afterStep?.(me, before);
          await b.afterMove(me);
        },
        candidatePoints(b, me) {
          const out = [];
          for (const e of b.enemiesOf(me).filter(active)) for (let dx = 0; dx < me.size; dx++) for (let dy = 0; dy < me.size; dy++) out.push({ x: e.x - dx, y: e.y - dy, z: 0 });
          return out;
        },
        estimate(b, me, sel) {
          if (!sel.point) return 0;
          return under(b, me, sel.point).reduce((s, o) => s + (b.hostile(me, o) ? 14 : -14), 0);
        }
      });
      dropNotSim(t, "Deadly Leap");
    }
  }

  {
    const t = tpl("centaur-trooper");
    if (t) {
      t.resources = { ...(t.resources || {}), "trampling-charge": 1 };
      t.recharge = { ...(t.recharge || {}), "trampling-charge": 5 };
      Arena.Effects.add({
        trampling: { name: "Trampling", tone: "good", sharesSpace: true, text: "Moving through the spaces of Medium or smaller creatures (Trampling Charge)." }
      });
      t.actions.push({
        id: "trampling-charge", name: "Trampling Charge", cost: "bonus", resource: "trampling-charge", tags: ["feature", "movement"], target: { type: "none" },
        text: "Recharge 5–6. It moves up to its Speed without provoking Opportunity Attacks and can move through the spaces of Medium or smaller creatures. Each creature whose space it enters makes a Strength save (DC 14) or takes 1d6 + 4 Bludgeoning damage and falls Prone.",
        async run(b, me) {
          const e = b.addEffect(me, "trampling", { source: me });
          try {
            await Arena.Trails.trailMove(b, me, R().speed(me), {
              title: "Trampling Charge", reach: 0,
              async each(x) {
                if (R().sizeRank(x) > 2) return;
                const s = await b.savingThrow(x, "str", 14, { label: "Trampling Charge", by: me });
                if (s.success || x.dead) return;
                await b.dealDamage(x, D().roll("1d6+4").total, "bludgeoning", { attacker: me, source: { name: "Trampling Charge" } });
                if (!x.dead) b.addEffect(x, "prone", { source: me });
              }
            });
          } finally {
            if (me.effects.includes(e)) b.removeEffect(me, e);

            if (b.combatants.some(o => o !== me && !o.dead && !o._insideOf && G().footprint(me.x, me.y, me.size).some(q => b.covers(o, q.x, q.y)))) {
              const q = b.nearestFreeSquare(me);
              if (q) { me.x = q.x; me.y = q.y; b.changed(); }
            }
          }
        },
        estimate: (b, me) => Arena.Trails.trailEstimate(8, c => R().speed(c))(b, me)
      });
      dropNotSim(t, "Trampling Charge");
    }
  }

  Arena.MonsterTraits2 = { actsNext, turnDamage };
})();
