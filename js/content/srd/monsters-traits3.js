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
  const sees = (b, a, x) => Arena.Vision.canSee(b, a, x);
  const active = c => !c.dead && R().isActive(c) && !R().isRemoved(c);
  const typeOf = c => `${c.template?.type || (c.kind === "hero" ? "humanoid" : "")}`.toLowerCase();
  const inWater = (b, c) => G().footprint(c.x, c.y, c.size).some(q => b.grid.isWater(q.x, q.y));
  const pt = (c, p) => ({ x: p.x, y: p.y, z: p.z || 0, size: c.size });
  const near = (b, p, feet, filter = () => true) => b.combatants.filter(o => active(o) && filter(o) && b.distance(p, o) <= feet);

  function teleportSpots(b, c, feet) {
    const out = [], r = Math.floor(feet / 5);
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if ((dx + dy) % 2 && Math.abs(dx) + Math.abs(dy) > 2) continue;
      const p = { x: c.x + dx, y: c.y + dy, z: 0 };
      if ((dx || dy) && b.distance(c, pt(c, p)) <= feet && b.canStandAt(c, p.x, p.y, 0) && Arena.Vision.canSeePoint?.(b, c, p) !== false) out.push(p);
    }
    return out;
  }
  const teleportCheck = (b, c, p, feet) => (p.x === c.x && p.y === c.y) ? "That's where it is" : b.distance(c, pt(c, p)) > feet ? `Too far (${feet} ft)` : !b.canStandAt(c, p.x, p.y, 0) ? "Not a free space" : true;

  const spotNearEnemy = (b, c, feet) => {
    const foes = b.enemiesOf(c).filter(active);
    let best = null;
    for (const p of teleportSpots(b, c, feet)) {
      const d = Math.min(99, ...foes.map(e => b.distance(pt(c, p), e)));
      if (!best || d < best.d) best = { ...p, d };
    }
    return best;
  };
  const spotAway = (b, c, feet) => {
    const foes = b.enemiesOf(c).filter(active);
    let best = null;
    for (const p of teleportSpots(b, c, feet)) {
      const d = Math.min(99, ...foes.map(e => b.distance(pt(c, p), e)));
      if (!best || d > best.d) best = { ...p, d };
    }
    return best;
  };

  Arena.Effects.add({
    jauntEthereal: {
      name: "Ethereal", tone: "good", untargetable: true, passThroughCreatures: true, noOpportunityAttacks: true,
      pocket: () => "border-ethereal",
      text: "In the Border Ethereal: it can't be seen, targeted or affected by creatures on the battlefield, and it can't affect them. It moves through creatures.",
      onRemove(b, c) {
        if (b.canStandAt(c, c.x, c.y)) return;
        const spot = b.nearestFreeSquare(c);
        if (spot) { c.x = spot.x; c.y = spot.y; b.changed(); }
      }
    },
    shimmeringShield: {
      name: "Shimmering Shield", tone: "good", acBonus: 2,
      text: "+2 AC until the end of the unicorn's next turn."
    },
    whirlwindBlinded: {
      name: "Blinded (Whirlwind of Sand)", tone: "bad", condition: true, conditionKey: "blinded",
      text: "Blinded by whirling sand until the end of the mummy lord's next turn.",
      attackerMods(ctx) { ctx.dis("attacker is Blinded"); },
      targetMods(ctx) { ctx.adv("target is Blinded"); }
    },
    sandShield: { name: "Whirlwind of Sand", tone: "good", acBonus: 2, text: "+2 AC against the triggering attack." },
    toxicInk: {
      name: "Toxic Ink", tone: "bad", condition: true, conditionKey: "blinded",
      text: "Blinded and Poisoned by the kraken's ink until the end of the kraken's next turn.",
      attackerMods(ctx) { ctx.dis("Blinded and Poisoned"); },
      targetMods(ctx) { ctx.adv("target is Blinded"); },
      checkMods(ctx) { ctx.dis("Poisoned"); }
    },
    luredBySong: {
      name: "Charmed (Luring Song)", tone: "bad", condition: true, conditionKey: "charmed", incapacitated: true,
      text: "Charmed and Incapacitated by a harpy's song: on its turn it moves straight toward the harpy until within 5 ft (it doesn't avoid Opportunity Attacks). It repeats the Wisdom save at the end of each of its turns, and when it takes damage from anything but the harpy.",
      async overrideTurn(b, c, e) {
        const h = b.byId(e.sourceId);
        if (!h || h.dead) return false;
        if (b.distance(c, h) <= 5) { b.log(`${c.name} stands entranced beside ${h.name}.`, { actor: c }); return true; }
        const map = b.movementMapFor(c);
        const p = b.bestSquare(c, map, q => -b.distance(q, h));
        b.log(`${c.name} walks toward the singing ${h.name}.`, { actor: c });
        if (p) await b.moveAlong(c, map.pathTo(p.x, p.y, p.z));
        return true;
      },
      async onDamaged(b, c, dealt, opts, e) {
        if (c.dead || !c.effects.includes(e) || opts.attacker?.id === e.sourceId) return;
        const s = await b.savingThrow(c, "wis", 11, { label: "Luring Song", by: b.byId(e.sourceId) });
        if (s.success) { b.removeEffect(c, e); b.log(`${c.name} snaps out of the song.`, { actor: c }); }
      }
    },
    luringSong: { name: "Luring Song", tone: "good", text: "Singing its Luring Song (Concentration)." }
  });

  {
    const t = tpl("balor");
    if (t) {
      t.actions.push({
        id: "balor-teleport", name: "Teleport", cost: "bonus", tags: ["feature", "movement", "teleport"], target: { type: "point", range: 60 },
        text: "It teleports up to 60 ft to an unoccupied space it can see (taking a willing demon within 10 ft along isn't offered).",
        validPoint: (b, me, p) => teleportCheck(b, me, p, 60),
        candidatePoints: (b, me) => { const p = spotNearEnemy(b, me, 60); return p ? [p] : []; },
        async run(b, me, sel) { await b.teleport(me, sel.point.x, sel.point.y, 0); },
        estimate(b, me, sel) {
          const foes = b.enemiesOf(me).filter(active);
          const reach = b.reachOf(me);
          if (foes.some(e => b.distance(me, e) <= reach)) return 0;
          return sel.point && foes.some(e => b.distance(pt(me, sel.point), e) <= reach) ? 8 : 0;
        }
      });
      dropNotSim(t, "Teleport");
    }
  }

  Arena.Features.add([{
    id: "nalfeshnee-pursuit", name: "Pursuit",
    text: "Reaction: when another creature it can see ends its move within 120 ft, it teleports up to 120 ft to a space within 10 ft of that creature.",
    async anyoneMoved(b, mover, me) {
      if (mover === me || !active(me) || !R().canReact(me) || !active(mover) || b.distance(me, mover) > 120 || !sees(b, me, mover)) return;
      if (!b.hostile(me, mover) || b.distance(me, mover) <= b.reachOf(me)) return;
      const spots = teleportSpots(b, me, 120).filter(p => b.distance(pt(me, p), mover) <= 10);
      if (!spots.length) return;
      const use = await b.ask(me, { title: "Pursuit", text: `${mover.name} ends its move within 120 ft. Teleport next to it?`, options: [{ id: "yes", label: "Teleport", primary: true }, { id: "no", label: "No" }], ai: () => "yes" });
      if (use !== "yes") return;
      const best = spots.reduce((a, p) => b.distance(pt(me, p), mover) < b.distance(pt(me, a), mover) ? p : a, spots[0]);
      const p = await b.pickSquare(me, { title: "Pursuit", text: "Pick a space within 10 ft of it.", valid: (x, y) => spots.some(q => q.x === x && q.y === y) ? true : "Not within 10 ft of it", ai: () => best }) || best;
      me.reactionAvailable = false;
      b.log(`${me.name} pursues ${mover.name}.`, { actor: me });
      await b.teleport(me, p.x, p.y, 0);
    }
  }]);
  { const t = tpl("nalfeshnee"); if (t) { t.features.push("nalfeshnee-pursuit"); dropNotSim(t, "Pursuit"); } }

  {
    const t = tpl("phase-spider");
    if (t) {
      t.actions.push({
        id: "ethereal-jaunt", name: "Ethereal Jaunt", cost: "bonus", tags: ["feature", "teleport"], target: { type: "none" },
        text: "It teleports from the Material Plane to the Ethereal Plane or back.",
        async run(b, me) {
          const e = me.effects.find(x => x.key === "jauntEthereal");
          if (e) { b.removeEffect(me, e); b.log(`${me.name} phases back in.`, { actor: me }); }
          else { b.addEffect(me, "jauntEthereal", { source: me }); b.log(`${me.name} phases out to the Ethereal Plane.`, { actor: me }); }
        },

        estimate(b, me) {
          const out = me.effects.some(x => x.key === "jauntEthereal");
          if (out) return 6;
          return me.turn?.attackedEnemy ? 5 : 0;
        }
      });
      dropNotSim(t, "Ethereal Jaunt");
    }
  }

  {
    const t = tpl("nightmare");
    if (t) {
      t.actions.push({
        id: "ethereal-stride", name: "Ethereal Stride", cost: "action", tags: ["feature", "teleport"], target: { type: "none" },
        text: "It and up to three willing creatures (its allies) within 5 ft teleport to the Ethereal Plane, or back.",
        async run(b, me) {
          const out = me.effects.some(x => x.key === "jauntEthereal");
          const party = [me, ...b.alliesOf(me).filter(a => a !== me && active(a) && b.distance(me, a) <= 5 && a.effects.some(x => x.key === "jauntEthereal") === out).slice(0, 3)];
          for (const c of party) {
            const e = c.effects.find(x => x.key === "jauntEthereal");
            if (out) { if (e) b.removeEffect(c, e); } else b.addEffect(c, "jauntEthereal", { source: me });
          }
          b.log(`${party.map(c => c.name).join(", ")} ${out ? "return from" : "stride into"} the Ethereal Plane.`, { actor: me });
        },
        estimate: (b, me) => me.effects.some(x => x.key === "jauntEthereal") ? 4 : R().isBloodied(me) ? 3 : 0
      });
      dropNotSim(t, "Ethereal Stride");
    }
  }

  const ensureLegendary = t => {
    if (t && !t.legendary) {
      const raw = (Arena.MonsterData || []).find(m => m.id === t.id);
      if (raw?.legendary?.length) t.legendary = { uses: raw.legendaryUses || 3, options: [] };
    }
    return t?.legendary;
  };
  const legendary = (t, option) => { if (ensureLegendary(t)) { t.legendary.options.push(option); dropNotSim(t, `${option.name} (legendary)`); } };

  legendary(tpl("lich"), {
    name: "Deathly Teleport", kind: "save",
    action: {
      id: "leg-deathly-teleport", name: "Deathly Teleport", cost: "legendary", tags: ["feature", "teleport"], target: { type: "point", range: 60 },
      text: "It teleports up to 60 ft to an unoccupied space it can see, and each creature within 10 ft of the space it left takes 2d10 Necrotic damage.",
      validPoint: (b, me, p) => teleportCheck(b, me, p, 60),
      candidatePoints: (b, me) => { const p = spotAway(b, me, 60); return p ? [p] : []; },
      async run(b, me, sel) {
        const from = { x: me.x, y: me.y, z: me.z || 0, size: me.size };
        const hit = near(b, from, 10, o => o !== me);
        if (await b.teleport(me, sel.point.x, sel.point.y, 0) === false) return;
        for (const x of hit) await b.dealDamage(x, D().roll("2d10").total, "necrotic", { attacker: me, source: { name: "Deathly Teleport" } });
      },
      estimate(b, me, sel) {
        if (!sel.point) return 0;
        const hit = near(b, me, 10, o => o !== me);
        const s = hit.reduce((n, o) => n + (b.hostile(me, o) ? 11 : -11), 0);
        const threatened = b.enemiesOf(me).some(e => active(e) && b.distance(me, e) <= 5);
        return s + (threatened ? 6 : 0);
      }
    }
  });

  legendary(tpl("solar"), {
    name: "Radiant Teleport", kind: "save",
    action: {
      id: "leg-radiant-teleport", name: "Radiant Teleport", cost: "legendary", tags: ["feature", "teleport", "save"], target: { type: "point", range: 60 },
      text: "It teleports up to 60 ft to an unoccupied space it can see; each creature in a 10-foot Emanation from it there makes a Dexterity save (DC 25): 2d10 Radiant damage, half on a success.",
      validPoint: (b, me, p) => teleportCheck(b, me, p, 60),
      candidatePoints(b, me) {
        const foes = b.enemiesOf(me).filter(active);
        return teleportSpots(b, me, 60).filter(p => foes.some(e => b.distance(pt(me, p), e) <= 10));
      },
      async run(b, me, sel) {
        if (await b.teleport(me, sel.point.x, sel.point.y, 0) === false) return;
        const dmg = D().roll("2d10").total;
        for (const x of near(b, me, 10, o => o !== me)) {
          const s = await b.savingThrow(x, "dex", 25, { label: "Radiant Teleport", by: me });
          await b.dealDamage(x, s.success ? Math.floor(dmg / 2) : dmg, "radiant", { attacker: me, source: { name: "Radiant Teleport" } });
        }
      },
      estimate(b, me, sel) {
        if (!sel.point) return 0;
        return near(b, pt(me, sel.point), 10, o => o !== me).reduce((n, o) => n + (b.hostile(me, o) ? 10 : -10), 0);
      }
    }
  });

  legendary(tpl("unicorn"), {
    name: "Shimmering Shield", kind: "save", oncePerRound: true,
    action: {
      id: "leg-shimmering-shield", name: "Shimmering Shield", cost: "legendary", tags: ["feature", "buff"], target: { type: "creature", who: "ally", range: 60, self: true },
      text: "It or one creature it can see within 60 ft gains 3d6 Temporary Hit Points and +2 AC until the end of the unicorn's next turn. Not again until the start of its next turn.",
      validTarget: (b, me, x) => x !== me && (b.hostile(me, x) || !sees(b, me, x) || b.distance(me, x) > 60) ? "Itself or an ally it can see within 60 ft" : true,
      async run(b, me, sel) {
        const x = sel.targets?.[0] || me;
        b.giveTempHp(x, D().roll("3d6").total, "Shimmering Shield");
        b.addEffect(x, "shimmeringShield", { source: me, ends: b.untilEndOfNextTurn(me) });
      },
      estimate: (b, me, sel) => { const x = sel.targets?.[0] || me; return x.tempHp > 0 ? 0 : R().isBloodied(x) ? 8 : 4; }
    }
  });

  {
    const t = tpl("tarrasque");
    if (ensureLegendary(t)) {
      for (const id of ["claw", "tail"]) if (act(t, id)) t.legendary.options.push({ name: `Onslaught (${act(t, id).name})`, kind: "attack", actionId: id, count: 1, move: true });
      dropNotSim(t, "Onslaught (legendary)");
      legendary(t, {
        name: "World-Shaking Movement", kind: "save", oncePerRound: true,
        action: {
          id: "leg-world-shaking-movement", name: "World-Shaking Movement", cost: "legendary", tags: ["feature", "movement"], target: { type: "none" },
          text: "It moves up to its Speed; then a shock wave in a 60-foot Emanation makes every creature there lose Concentration, and Medium or smaller creatures fall Prone. Not again until the start of its next turn.",
          async run(b, me) {
            await b.reactionMove(me, R().speed(me), { title: "World-Shaking Movement", noOpportunity: false, ai: map => b.squareNearEnemies(me, map) });
            if (!active(me)) return;
            b.log(`The ground heaves around ${me.name}!`, { actor: me });
            for (const x of near(b, me, 60, o => o !== me)) {
              if (x.concentration) b.endConcentration(x, "World-Shaking Movement");
              if (R().sizeRank(x) <= 2 && !G().aloft(x)) b.addEffect(x, "prone", { source: me });
            }
          },
          estimate: (b, me) => near(b, me, 60 + R().speed(me), o => o !== me).reduce((n, o) => n + (b.hostile(me, o) ? (o.concentration ? 8 : 3) : -3), 0)
        }
      });
    }
  }

  {
    const t = tpl("mummy-lord");
    if (ensureLegendary(t)) {
      for (const id of ["rotting-fist", "channel-negative-energy"]) if (act(t, id)) t.legendary.options.push({ name: `Necrotic Strike (${act(t, id).name})`, kind: "attack", actionId: id, count: 1 });
      dropNotSim(t, "Necrotic Strike (legendary)");
    }
  }

  {
    const t = tpl("aboleth"), cm = act(t, "consume-memories");
    if (ensureLegendary(t) && cm) {
      const holds = (b, me) => b.combatants.some(x => !x.dead && x.effects.some(e => (e.key === "grappled" || e.key === "charmed" || e.key === "dominated") && e.sourceId === me.id));
      legendary(t, {
        name: "Psychic Drain", kind: "save",
        action: {
          ...cm, id: "leg-psychic-drain", name: "Psychic Drain", cost: "legendary",
          text: `If it has a creature Charmed or Grappled, it uses Consume Memories and regains 1d10 Hit Points. ${cm.text || ""}`,
          usable: (b, me) => holds(b, me) ? true : "No creature Charmed or Grappled",
          async run(b, me, sel) {
            if (!holds(b, me)) return;
            await cm.run.call(this, b, me, sel);
            b.heal(me, D().roll("1d10").total, "Psychic Drain");
          },
          estimate(b, me, sel) { return holds(b, me) ? (cm.estimate ? cm.estimate.call(this, b, me, sel) : 8) + 3 : 0; }
        }
      });
    }
  }

  {
    const t = tpl("kraken");
    if (ensureLegendary(t)) legendary(t, {
      name: "Toxic Ink", kind: "save", oncePerRound: true,
      action: {
        id: "leg-toxic-ink", name: "Toxic Ink", cost: "legendary", tags: ["feature", "save"], target: { type: "none" },
        text: "While underwater: each creature in a 15-foot Emanation makes a Constitution save (DC 23) or is Blinded and Poisoned until the end of the kraken's next turn. The kraken then moves up to its Speed. Not again until the start of its next turn.",
        usable: (b, me) => inWater(b, me) ? true : "Only underwater",
        async run(b, me) {
          for (const x of near(b, me, 15, o => o !== me)) {
            const s = await b.savingThrow(x, "con", 23, { label: "Toxic Ink", by: me });
            if (!s.success && !x.dead) b.addEffect(x, "toxicInk", { source: me, ends: b.untilEndOfNextTurn(me) });
          }
          await b.reactionMove(me, Math.max(R().speed(me), R().swimSpeed(me) || 0), { title: "Toxic Ink", noOpportunity: false, ai: map => b.squareAwayFromEnemies(me, map) });
        },
        estimate: (b, me) => inWater(b, me) ? near(b, me, 15, o => o !== me).reduce((n, o) => n + (b.hostile(me, o) ? 6 : -6), 0) : 0
      }
    });
  }

  {
    const t = tpl("mummy-lord");
    if (t) {
      t.actions.push({
        id: "whirlwind-of-sand", name: "Whirlwind of Sand", cost: "reaction", trigger: "hitByAttack", tags: ["feature", "reaction", "teleport"], target: { type: "none" },
        text: "When an attack roll hits it: +2 AC against that attack (possibly making it miss), then it teleports up to 60 ft to an unoccupied space it can see, and each creature of its choice within 5 ft of that space is Blinded until the end of its next turn.",
        prompt: (b, me, info) => `${info.attacker?.name || "An attack"} hits ${me.name}. Use Whirlwind of Sand?`,
        aiWants: () => true,
        async react(b, me, info) {
          const shield = b.addEffect(me, "sandShield", { source: me });
          b.log(`${me.name} dissolves into a whirlwind of sand.`, { actor: me });
          (info.afterResolve ||= []).push(async () => {
            if (shield && me.effects.includes(shield)) b.removeEffect(me, shield);
            if (!active(me)) return;
            const best = spotNearEnemy(b, me, 60) || spotAway(b, me, 60);
            const p = await b.pickSquare(me, { title: "Whirlwind of Sand", text: "Teleport up to 60 ft.", valid: (x, y) => teleportCheck(b, me, { x, y }, 60), ai: () => best });
            if (!p || await b.teleport(me, p.x, p.y, 0) === false) return;
            for (const x of near(b, me, 5, o => o !== me && b.hostile(me, o) && sees(b, me, o))) b.addEffect(x, "whirlwindBlinded", { source: me, ends: b.untilEndOfNextTurn(me) });
          });
        },
        async run() {}
      });
      dropNotSim(t, "Whirlwind of Sand");
    }
  }

  Arena.Features.add([{
    id: "reflective-carapace", name: "Reflective Carapace",
    text: "If targeted by Magic Missile or a spell that needs a ranged attack roll, it rolls a d6: on 1–5 it's unaffected; on a 6 it's unaffected and the spell is reflected, turning the caster into the target.",
    reflectsSpells: true
  }]);
  { const t = tpl("tarrasque"); if (t) { t.features.push("reflective-carapace"); dropNotSim(t, "Reflective Carapace"); } }

  {
    const t = tpl("kraken");
    if (t) {
      const held = (b, me) => b.combatants.filter(x => !x.dead && R().sizeRank(x) <= 3 && x.effects.some(e => e.key === "grappled" && e.sourceId === me.id));
      t.actions.push({
        id: "fling", name: "Fling", cost: "action", tags: ["feature", "save"], target: { type: "point", range: 60 },
        text: "It throws a Large or smaller creature it Grapples to a space it can see within 60 ft that isn't in the air. Dexterity save (DC 25) for the thrown creature and each creature in the destination space: 4d8 Bludgeoning and Prone on a failure, half damage on a success.",
        usable: (b, me) => held(b, me).length ? true : "Isn't grappling a Large or smaller creature",
        validPoint: (b, me, p) => b.distance(me, { ...p, size: 1 }) > 60 ? "Too far (60 ft)" : !sees(b, me, { ...p, size: 1 }) && Arena.Vision.canSeePoint?.(b, me, p) === false ? "Can't see it" : true,
        candidatePoints: (b, me) => b.enemiesOf(me).filter(e => active(e) && !held(b, me).includes(e)).map(e => ({ x: e.x, y: e.y, z: 0 })),
        async run(b, me, sel) {
          const list = held(b, me);
          const pick = list.length > 1 ? await b.ask(me, { title: "Fling", text: "Throw whom?", options: list.map((x, i) => ({ id: x.id, label: x.name, primary: i === 0 })), ai: () => list[0].id }) : list[0].id;
          const x = b.byId(pick) || list[0];
          const p = sel.point;
          const there = b.combatants.filter(o => o !== x && o !== me && active(o) && G().footprint(x.size === 1 ? p.x : p.x, p.y, x.size).some(q => b.covers(o, q.x, q.y)));
          for (const e of x.effects.filter(e => e.key === "grappled" && e.sourceId === me.id)) b.removeEffect(x, e);
          x.x = p.x; x.y = p.y; x.z = 0;
          if (!b.canStandAt(x, p.x, p.y, 0)) { const q = b.nearestFreeSquare(x); if (q) { x.x = q.x; x.y = q.y; } }
          b.log(`${me.name} flings ${x.name}!`, { actor: me });
          b.changed();
          const dmg = D().roll("4d8").total;
          for (const o of [x, ...there]) {
            const s = await b.savingThrow(o, "dex", 25, { label: "Fling", by: me });
            await b.dealDamage(o, s.success ? Math.floor(dmg / 2) : dmg, "bludgeoning", { attacker: me, source: { name: "Fling" } });
            if (!s.success && !o.dead) b.addEffect(o, "prone", { source: me });
          }
          await b.afterMove(x);
        },
        estimate: (b, me, sel) => {
          if (!sel.point) return 0;
          const there = b.combatants.filter(o => active(o) && o !== me && b.covers(o, sel.point.x, sel.point.y));
          return 10 + there.reduce((n, o) => n + (b.hostile(me, o) ? 10 : -10), 0);
        }
      });
      dropNotSim(t, "Fling");
    }
  }

  {
    const t = tpl("roc");
    if (t) {
      t.resources = { ...(t.resources || {}), swoop: 1 };
      t.recharge = { ...(t.recharge || {}), swoop: 5 };
      const held = (b, me) => b.combatants.filter(x => !x.dead && x.effects.some(e => e.key === "grappled" && e.sourceId === me.id));
      t.actions.push({
        id: "swoop", name: "Swoop", cost: "bonus", resource: "swoop", tags: ["feature", "movement"], target: { type: "none" },
        text: "Recharge 5–6. If it has a creature Grappled, it flies up to half its Fly Speed without provoking Opportunity Attacks, carrying it, and drops it.",
        usable: (b, me) => held(b, me).length ? true : "Isn't grappling anyone",
        async run(b, me) {
          const fly = Math.floor((R().flySpeed(me) || 0) / 2);
          await b.reactionMove(me, fly, { title: "Swoop", ai: map => b.bestSquare(me, map, q => (q.z || 0) - Math.min(99, ...b.enemiesOf(me).filter(active).map(e => b.distance(q, e))) / 50) });
          for (const x of held(b, me)) {
            for (const e of x.effects.filter(e => e.key === "grappled" && e.sourceId === me.id)) b.removeEffect(x, e);
            b.log(`${me.name} drops ${x.name}.`, { actor: me });
          }
          b.checkFalls();
          await b.resolveFalls();
        },
        estimate: (b, me) => (me.z || 0) >= 20 || R().flySpeed(me) >= 60 ? 9 : 0
      });
      dropNotSim(t, "Swoop");
    }
  }

  {
    const t = tpl("harpy");
    if (t) {
      t.actions.push({
        id: "luring-song", name: "Luring Song", cost: "action", tags: ["feature", "save", "concentration"], target: { type: "none" },
        text: "Concentration. Each Humanoid and Giant within 300 ft makes a Wisdom save (DC 11). Failure: Charmed and Incapacitated until the song ends; on its turns it moves straight toward the harpy until within 5 ft, repeating the save at the end of each of its turns and when it takes damage from another source. Success: immune for 24 hours.",
        async run(b, me) {
          b.endConcentration(me, "Luring Song");
          const keeper = b.addEffect(me, "luringSong", { source: me });
          const links = [{ target: me, effect: keeper }];
          me._songImmune ||= new Set();
          for (const x of near(b, me, 300, o => o !== me && /humanoid|giant/.test(typeOf(o)) && !o.effects.some(e => e.key === "luredBySong"))) {
            if (me._songImmune.has(x.id)) continue;
            const s = await b.savingThrow(x, "wis", 11, { label: "Luring Song", by: me });
            if (s.success) { me._songImmune.add(x.id); continue; }
            const e = b.addEffect(x, "luredBySong", { source: me, data: { saveEnds: { ability: "wis", dc: 11 } } });
            if (e) links.push({ target: x, effect: e });
          }
          b.startConcentration(me, "Luring Song", links);
          b.log(`${me.name} sings its Luring Song.`, { actor: me });
        },
        estimate: (b, me) => me.concentration ? 0 : near(b, me, 300, o => b.hostile(me, o) && /humanoid|giant/.test(typeOf(o))).length * 6
      });
      dropNotSim(t, "Luring Song");
    }
  }

  {
    const t = tpl("sahuagin-warrior");
    if (t) {
      t.actions.push({
        id: "aquatic-charge", name: "Aquatic Charge", cost: "bonus", tags: ["feature", "movement"], target: { type: "creature", who: "enemy" },
        text: "In water, it swims up to its Swim Speed straight toward an enemy it can see.",
        usable: (b, me) => inWater(b, me) && R().swimSpeed(me) > 0 ? true : "Only in water",
        validTarget: (b, me, x) => !b.hostile(me, x) ? "Only an enemy" : !sees(b, me, x) ? "Can't see it" : true,
        async run(b, me, sel) {
          const x = sel.targets[0];
          const line = G().cellsOnLine({ x: me.x, y: me.y, size: 1 }, { x: x.x, y: x.y, size: 1 }).slice(1, -1);
          await b.reactionMove(me, R().swimSpeed(me), { title: "Aquatic Charge", noOpportunity: false, line, ai: map => { let best = null; for (const q of line) if (map.canStop(q.x, q.y)) best = q; return best; } });
        },
        estimate: (b, me, sel) => { const x = sel.targets?.[0]; return x && b.distance(me, x) > 5 && b.distance(me, x) <= (R().swimSpeed(me) || 0) + 5 ? 6 : 0; }
      });
      dropNotSim(t, "Aquatic Charge");
    }
    for (const id of ["giant-seahorse", "seahorse"]) {
      const s = tpl(id);
      if (!s) continue;
      s.actions.push({
        id: "bubble-dash", name: "Bubble Dash", cost: "bonus", tags: ["feature", "movement"], target: { type: "none" },
        text: "While underwater, it moves up to half its Swim Speed without provoking Opportunity Attacks.",
        usable: (b, me) => inWater(b, me) ? true : "Only underwater",
        async run(b, me) { await b.reactionMove(me, Math.floor((R().swimSpeed(me) || 0) / 2), { title: "Bubble Dash", ai: map => b.squareAwayFromEnemies(me, map) }); },
        estimate: (b, me) => R().isBloodied(me) && b.enemiesOf(me).some(e => active(e) && b.distance(me, e) <= 5) ? 4 : 0
      });
      dropNotSim(s, "Bubble Dash");
    }
  }

  Arena.MonsterTraits3 = { teleportSpots, teleportCheck };
})();
