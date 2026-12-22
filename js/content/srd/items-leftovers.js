/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry, V = () => Arena.Vision;
  const I = Arena.Items;
  const resKey = (c, name) => Object.keys(c.resources || {}).find(k => c.template.resourceNames?.[k] === name);

  Arena.Effects.add({

    wonderRain: {
      name: "Heavy rain (Wand of Wonder)", tone: "neutral",
      text: "The rain the wand called up stops after 1 minute.",
      onRemove(battle, c, e) { if (c.dead) return; const z = battle.zones.find(x => x.id === e.data.zoneId); if (z) battle.removeZone(z); }
    },
    shackled: {
      name: "Dimensional Shackles", tone: "bad", noTeleport: true,
      text: "Bound by Dimensional Shackles: it can't teleport or use any other extradimensional movement."
    },
    wonderPetrifying: {
      ...Arena.Effects.def("restrained"), name: "Turning to Stone", tone: "bad", conditionKey: "restrained",
      text: "Restrained as it turns to stone. At the end of its next turn it saves again: a success ends this, a failure Petrifies it.",
      async onTurnEnd(battle, c, e) {
        const s = await battle.savingThrow(c, "con", e.data.dc, { label: "Wand of Wonder (petrification)" });
        battle.removeEffect(c, e);
        if (s.success) battle.log(`${c.name} shakes off the creeping stone.`, { actor: c });
        else { battle.addEffect(c, "petrified", { source: battle.byId(e.sourceId) || c }); battle.log(`${c.name} turns to stone!`, { actor: c }); }
      }
    }
  });

  async function castFromWand(battle, actor, id, sel, level, dc = 15) {
    const spell = Object.create(Arena.Spells.get(id));
    spell.castWith = { ability: "int", dc, noComponents: true };
    const slotLevel = level || spell.level;
    battle.beginSpell(actor, spell, slotLevel);
    try { await spell.run(battle, actor, { targets: [], ...sel, slotLevel, free: true }); } finally { battle.endSpell(); }
  }
  const closest = (battle, p) => battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && !c.template?.illusory)
    .sort((a, b) => G().distanceFt(a, p) - G().distanceFt(b, p))[0] || null;

  async function wonder(battle, actor, point) {
    const p = { x: point.x, y: point.y, z: 0, size: 1 };
    const roll = D().roll("1d100").total;
    battle.log(`${actor.name} waves the Wand of Wonder (d100: ${roll}).`, { actor });
    if (roll <= 20) {
      const pick = D().roll("1d10").total;
      const id = ["darkness", "faerie-fire", "fireball", "slow", "stinking-cloud"][Math.ceil(pick / 2) - 1];
      battle.log(`The wand casts ${Arena.Spells.get(id).name}.`, { actor });
      if (Arena.Spells.get(id).concentration) battle.endConcentration(actor, "the wand casts another spell");
      await castFromWand(battle, actor, id, { point });
    } else if (roll <= 25) {
      battle.addEffect(actor, "stunned", { source: actor, ends: { id: actor.id, at: "start" } });
      battle.log(`${actor.name} is Stunned, sure that something awesome just happened.`, { actor });
    } else if (roll <= 30) {
      battle.log("The wand casts Gust of Wind.", { actor });
      battle.endConcentration(actor, "the wand casts another spell");
      await castFromWand(battle, actor, "gust-of-wind", { point });
    } else if (roll <= 35) {
      const r = D().roll("1d6");
      battle.log(`The wand's backlash hurts ${actor.name}.`, { actor });
      await battle.dealDamage(actor, r.total, "psychic", { detail: `Wand of Wonder: ${r.text}` });
    } else if (roll <= 40) {
      const z = battle.addZone({ owner: actor, name: "Heavy rain", x: point.x, y: point.y, radius: 60, obscures: "light", affectsAll: true, enter: false, endTurn: false });
      battle.addEffect(actor, "wonderRain", { source: actor, data: { zoneId: z.id }, ends: battle.oneMinute(actor) });
      battle.log("Heavy rain pours down around the point for 1 minute: Lightly Obscured.", { actor });
    } else if (roll <= 45) {
      battle.addZone({ owner: actor, name: "Cloud of butterflies", x: point.x, y: point.y, radius: 30, obscures: "heavy", affectsAll: true, enter: false, endTurn: false });
      battle.log("A cloud of oversized butterflies fills the area: Heavily Obscured.", { actor });
    } else if (roll <= 50) {
      battle.log("The wand casts Lightning Bolt.", { actor });
      await castFromWand(battle, actor, "lightning-bolt", { point });
    } else if (roll <= 55) {
      let t = closest(battle, p);
      if (t && t !== actor && battle.hostile(actor, t)) {
        const s = await battle.savingThrow(t, "con", 15, { label: "Wand of Wonder (Enlarge)", by: actor });
        if (s.success) t = actor;
      }
      t = t || actor;
      battle.endConcentration(actor, "the wand casts Enlarge");
      const old = t.size;
      if (!battle.resize(t, old + 1)) battle.log(`There's no room for ${t.name} to grow; it stays its size but still gains the other benefits.`, {});
      const e = battle.addEffect(t, "enlarged2", { source: actor, data: { oldSize: old } });
      if (e) battle.startConcentration(actor, "Enlarge/Reduce", [{ target: t, effect: e }]);
      battle.log(`${t.name} is enlarged.`, { actor });
    } else if (roll <= 60) {
      const kind = D().roll("1d4").total;
      const id = kind === 1 ? "rhinoceros" : kind === 2 ? "elephant" : "rat";
      const tpl = Arena.Monsters.find(m => m.id === id);
      if (tpl) {
        const c = Arena.createCombatant(tpl, { team: battle.neutralTeam(), controller: "ai", x: point.x, y: point.y });
        if (!battle.canStandAt(c, c.x, c.y)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
        c.name = `${tpl.name} (Wand of Wonder)`;
        c.initiative = actor.initiative ?? 0;
        battle.addCombatant(c);
        battle.log(`${/^[aeiou]/i.test(tpl.name) ? "An" : "A"} ${tpl.name} appears out of nowhere, on no one's side.`, { actor });
      }
    } else if (roll <= 64) {
      battle.log("Grass bursts up around the point, ten times its normal height. (It has no effect in the arena.)", { actor });
    } else if (roll <= 68) {
      battle.log("A loose object nearby vanishes into the Ethereal Plane. (Nothing in the arena changes.)", { actor });
    } else if (roll <= 72) {
      const old = actor.size;
      battle.resize(actor, Math.max(1, old - 1));
      battle.addEffect(actor, "reduced", { source: actor, data: { oldSize: old }, ends: battle.oneMinute(actor) });
      battle.log(`${actor.name} shrinks for 1 minute.`, { actor });
    } else if (roll <= 77) {
      const t = closest(battle, p);
      battle.log(`Leaves sprout from ${t ? t.name : "the ground"}. (Harmless.)`, { actor });
    } else if (roll <= 82) {
      battle.log("A burst of shimmering light flares out from the wand.", { actor });
      for (const t of battle.combatants.filter(c => !c.dead && c !== actor && !R().isRemoved(c) && !c.template?.illusory && battle.distance(actor, c) <= 30)) {
        const s = await battle.savingThrow(t, "con", 15, { label: "Wand of Wonder (light)", by: actor });
        if (!s.success) battle.addEffect(t, "blinded", { source: actor, data: { saveEnds: { ability: "con", dc: 15 } }, ends: battle.oneMinute(actor) });
      }
    } else if (roll <= 87) {
      battle.log("The wand casts Invisibility on its wielder.", { actor });
      battle.endConcentration(actor, "the wand casts Invisibility");
      const e = battle.addEffect(actor, "invisibleSpell", { source: actor });
      if (e) battle.startConcentration(actor, "Invisibility", [{ target: actor, effect: e }]);
    } else if (roll <= 92) {
      const gems = D().roll("1d4").total * 10;
      const line = G().lineCells(battle.grid, actor, point, 30);
      const hit = battle.combatants.filter(c => !c.dead && c !== actor && !R().isRemoved(c) && !c.template?.illusory && line.some(k => battle.covers(c, k.x, k.y)));
      battle.log(`${gems} gems shoot from the wand${hit.length ? "" : ", hitting nobody"}.`, { actor });
      const each = hit.length ? Math.floor(gems / hit.length) : 0;
      for (const t of hit) if (each > 0) await battle.dealDamage(t, each, "bludgeoning", { attacker: actor, detail: `Gems: ${gems} ÷ ${hit.length}` });
    } else if (roll <= 97) {
      const t = closest(battle, p);
      const kind = D().roll("1d4").total;
      const form = Arena.Monsters.find(m => m.id === (kind === 1 ? "black-bear" : kind === 2 ? "giant-wasp" : "frog"));
      if (!t || !form || t.shape) { battle.log("The polymorph fizzles.", { actor }); return; }
      if (t !== actor && battle.hostile(actor, t)) {
        const s = await battle.savingThrow(t, "wis", 15, { label: "Wand of Wonder (Polymorph)", by: actor });
        if (s.success) { battle.log(`${t.name} resists the polymorph.`, { actor }); return; }
      }
      battle.endConcentration(actor, "the wand casts Polymorph");
      Arena.Transform.assume(battle, t, form);
      const e = battle.addEffect(t, battle.hostile(actor, t) ? "polymorphed" : "shapeChanged", { source: actor });
      if (e) battle.startConcentration(actor, "Polymorph", [{ target: t, effect: e }]);
      battle.log(`${t.name.replace(/ \(.*\)$/, "")} turns into ${/^[aeiou]/i.test(form.name) ? "an" : "a"} ${form.name}.`, { actor });
    } else {
      const t = closest(battle, p);
      if (!t) return;
      const s = await battle.savingThrow(t, "con", 15, { label: "Wand of Wonder (petrification)", by: actor });
      if (!s.success) {
        battle.addEffect(t, "wonderPetrifying", { source: actor, data: { dc: 15 }, ends: null });
        battle.log(`${t.name} begins to turn to stone.`, { actor });
      }
    }
  }

  const RULES = {
    "wand-of-wonder": {
      arena: "partial", missing: "The wand crumbling when its last charge is spent; the cosmetic results (grass, leaves, a vanishing object) do nothing.",
      compile(ctx, inst, api) {
        const key = api.resource(7, "Wand of Wonder charges");
        api.action({
          id: `wonder-${inst.uid}`, name: "Wand of Wonder", cost: "action", resource: key, tags: ["item", "magic"],
          target: { type: "point", range: 120 },
          text: "Magic action, 1 charge: choose a point within 120 ft and roll on the Wand of Wonder table (spells from it have save DC 15).",
          validPoint: (b, a, p) => !b.grid.inBounds(p.x, p.y) ? "Off the map" : G().distanceFt(a, { x: p.x, y: p.y, size: 1 }) <= 120 ? true : "Out of range",
          async run(b, a, sel) { await wonder(b, a, sel.point); },

          estimate: (b, a, sel) => b.enemiesOf(a).some(e => R().isActive(e) && G().distanceFt(e, { x: sel.point.x, y: sel.point.y, size: 1 }) <= 20) ? 3 : 0
        });
      }
    },
    "ring-of-telekinesis": {
      arena: "full",
      compile(ctx, inst, api) { api.resource(99, "Ring of Telekinesis (at will)"); api.spell("telekinesis", { cost: 1, label: "Telekinesis (Ring of Telekinesis)" }); }
    },
    "cube-of-force": {
      arena: "full",
      compile(ctx, inst, api) {
        api.resource(10, "Cube of Force charges");
        for (const [id, cost] of [["mage-armor", 1], ["shield", 1], ["tiny-hut", 3], ["private-sanctum", 4], ["resilient-sphere", 4], ["wall-of-force", 5]]) {
          if (Arena.Spells.byId[id] && !Arena.Spells.get(id).notSimulated) api.spell(id, { cost, dc: 17 });
        }
      }
    },
    "rod-of-absorption": {
      arena: "partial", missing: "Its 50-level lifetime limit is counted per fight; a found rod starts with 5 stored levels (the book's typical 1d10).",
      compile(ctx, inst, api) {
        const key = api.resource(5, "Rod of Absorption (stored levels)");
        api.action({
          id: `absorb-${inst.uid}`, name: "Rod of Absorption", cost: "reaction", trigger: "spellCast", tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction when a spell targets only you and makes no area: it's cancelled (the caster's slot is still spent) and its level is stored in the rod.",
          relevant(b, c, info) {
            const sp = info.spell, t = info.sel?.targets || [];
            if (sp.areaCells || sp.area || ["point", "self", "none", "square"].includes(sp.target?.type)) return false;
            if (t.length !== 1 || t[0] !== c) return false;
            return (c._rodAbsorbed || 0) < 50;
          },
          prompt: (b, c, info) => `${info.caster.name} casts ${info.spell.name} at ${c.name}. Absorb it with the Rod of Absorption?`,
          aiWants: (b, c, info) => b.hostile(c, info.caster),
          async react(b, c, info) {
            info.absorbed = true;
            const lvl = Math.min(info.slotLevel || 0, 50 - (c._rodAbsorbed || 0));
            c._rodAbsorbed = (c._rodAbsorbed || 0) + lvl;
            c.resources[key].left += lvl;
            b.log(`${c.name}'s Rod of Absorption drinks in the ${info.spell.name}${lvl ? ` (${lvl} level${lvl > 1 ? "s" : ""} stored)` : ""}.`, { actor: c });
          },
          async run() {}
        });

        for (let n = 1; n <= 5; n++) api.action({
          id: `absorb-slot-${n}-${inst.uid}`, name: `Rod of Absorption: level ${n} slot`, cost: "free", tags: ["item"], target: { type: "none" },
          text: `Spend ${n} stored level${n > 1 ? "s" : ""} for a level ${n} spell slot.`,
          usable(b, a) {
            if (!a.spellcasting?.slots?.[n]) return "You have no slots of that level";
            return (a.resources[key]?.left || 0) >= n ? true : `Needs ${n} stored levels`;
          },
          async run(b, a) {
            a.resources[key].left -= n;
            a.spellcasting.slots[n].left++;
            b.log(`${a.name} draws a level ${n} spell slot from the Rod of Absorption.`, { actor: a });
          },
          estimate: () => 0
        });
      }
    },
    "dimensional-shackles": {
      arena: "partial", missing: "Taking them off again, and the bound creature's DC 30 check (once every 30 days).",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Dimensional Shackles");
        api.action({
          id: `shackles-${inst.uid}`, name: "Dimensional Shackles", cost: "action", resource: key, tags: ["item"],
          target: { type: "creature", who: "enemy", range: 5 },
          text: "Utilize action: shackle an Incapacitated Small to Large creature within 5 ft. It can't teleport or travel between planes.",
          validTarget(b, a, t, from = a) {
            if (!R().isIncapacitated(t) || t.dead) return "Must be Incapacitated";
            const s = R().sizeRank(t);
            if (s < 1 || s > 3) return "Small to Large only";
            return b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach";
          },
          async run(b, a, sel) {
            const t = sel.targets[0];
            b.addEffect(t, "shackled", { source: a });
            b.log(`${a.name} snaps Dimensional Shackles onto ${t.name}.`, { actor: a });
          },
          estimate: (b, a, sel) => (sel.targets?.[0]?.actions || []).some(x => /teleport|misty|dimension|plane shift/i.test(`${x.id} ${x.name}`)) ? 4 : 0
        });
      }
    }
  };

  const typeOf = c => (c.template?.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();
  const isElemental = c => !!c && /elemental/.test(typeOf(c));
  const intMod = c => Math.floor(((c.abilities?.int ?? c.stats?.int ?? 10) - 10) / 2);

  const SPHERE = "Sphere of Annihilation";
  const sphereAt = z => z.cells[0];

  async function sphereTouch(b, t, by, save) {
    if (t.dead || R().isRemoved(t)) return;
    if (save) {
      const s = await b.savingThrow(t, "dex", 19, { label: SPHERE, by });
      if (s.success) { b.log(`${t.name} twists away from the ${SPHERE}.`, { actor: t }); return; }
    }
    const r = D().roll("8d10");
    await b.dealDamage(t, r.total, "force", { attacker: by, detail: `${SPHERE}: ${r.text}` });
    if (t.hp <= 0 && !t.dead) b.kill(t, `${t.name} is obliterated by the ${SPHERE}!`);
    else if (t.hp <= 0 && t.dead && !t.lost) b.log(`Nothing is left of ${t.name}.`, { actor: t });
    if (t.hp <= 0) t.lost = true;
  }

  async function moveSphere(b, zone, to, by, feet) {
    const from = sphereAt(zone), hit = new Set();
    const path = G().cellsOnLine({ x: from.x, y: from.y, size: 1 }, { x: to.x, y: to.y, size: 1 }).slice(1);
    for (const k of path) {
      if (G().distanceFt({ x: from.x, y: from.y, size: 1 }, { x: k.x, y: k.y, size: 1 }) > feet) break;
      if (!b.grid.inBounds(k.x, k.y) || b.grid.isWall(k.x, k.y)) break;
      zone.cells = [{ x: k.x, y: k.y }];
      for (const t of b.combatants.filter(o => !o.dead && !R().isRemoved(o) && !hit.has(o.id) && b.covers(o, k.x, k.y))) {
        hit.add(t.id);
        await sphereTouch(b, t, by, true);
      }
    }
    b.changed();
  }

  function sphereVictims(b, zone, to, feet) {
    const from = sphereAt(zone), out = new Set();
    for (const k of G().cellsOnLine({ x: from.x, y: from.y, size: 1 }, { x: to.x, y: to.y, size: 1 }).slice(1)) {
      if (G().distanceFt({ x: from.x, y: from.y, size: 1 }, { x: k.x, y: k.y, size: 1 }) > feet || !b.grid.inBounds(k.x, k.y) || b.grid.isWall(k.x, k.y)) break;
      for (const o of b.combatants) if (!o.dead && !R().isRemoved(o) && b.covers(o, k.x, k.y)) out.add(o);
    }
    return [...out];
  }
  const sphereValue = (b, a, victims) => victims.reduce((s, t) => s + (b.hostile(a, t) ? 1 : -1.5) * 44 * b.failChance(t, "dex", 19), 0);
  function sphereMoveAction(zone, { id, name, cost, feet, text, usable }) {
    return {
      id, name, cost, tags: ["item"], target: { type: "point", range: 1000 }, text, usable,
      validPoint(b, a, p) {
        if (!b.grid.inBounds(p.x, p.y)) return "Off the map";
        return G().distanceFt({ ...sphereAt(zone), size: 1 }, { x: p.x, y: p.y, size: 1 }) <= feet(a) ? true : `More than ${feet(a)} ft from the sphere`;
      },
      async run(b, a, sel) {
        b.log(`${a.name} sends the ${SPHERE} rolling.`, { actor: a });
        await moveSphere(b, zone, sel.point, a, feet(a));
      },
      candidatePoints: (b, a) => b.enemiesOf(a).filter(R().isActive).map(t => ({ x: t.x, y: t.y })),
      estimate: (b, a, sel) => sphereValue(b, a, sphereVictims(b, zone, sel.point, feet(a)))
    };
  }
  function placeSphere(b, owner) {
    const spot = Arena.Summons.spotNear(b, owner, 1);
    if (!spot) return null;
    const zone = b.addZone({
      owner, name: SPHERE, cells: [{ x: spot.x, y: spot.y }], sphere: true, affectsAll: true, enter: true, endTurn: false, controllerId: null,

      async onHit(bb, t, z) { bb.log(`${t.name} blunders into the ${SPHERE}!`, { actor: t }); await sphereTouch(bb, t, null, false); },
      actionsFor(bb, c) {
        return [{
          id: `sphere-control-${zone.id}`, name: `Control the ${SPHERE}`, cost: "action", tags: ["item", "magic"], target: { type: "none" },
          text: "Magic action within 60 ft: Intelligence (Arcana) check, DC 25. Success: you control the sphere until the start of your next turn (move it with a Bonus Action). Failure: it moves 10 ft toward you.",
          usable: (b2, a) => G().distanceFt(a, { ...sphereAt(zone), size: 1 }) > 60 ? "More than 60 ft from the sphere" : zone.controllerId === a.id ? "You control it already" : true,
          async run(b2, a) {
            a._sphereCheck = true;
            let r;
            try { r = await b2.abilityCheck(a, "int", 25, { skill: "arcana", label: `control the ${SPHERE}` }); } finally { delete a._sphereCheck; }
            if (r.success) {
              const prev = b2.byId(zone.controllerId);
              if (prev) for (const e of prev.effects.filter(e => e.key === "sphereControl" && e.data.zoneId === zone.id)) b2.removeEffect(prev, e);
              zone.controllerId = a.id;
              b2.addEffect(a, "sphereControl", { source: a, data: { zoneId: zone.id }, ends: { id: a.id, at: "start" } });
              b2.log(`${a.name} seizes control of the ${SPHERE}.`, { actor: a });
            } else {
              b2.log(`The ${SPHERE} drifts toward ${a.name}.`, { actor: a });
              await moveSphere(b2, zone, a, null, 10);
            }
          },

          estimate(b2, a) {
            const p = b2.checkChance(a, [{ ability: "int", skill: "arcana" }], 25);
            return p >= 0.35 && b2.enemiesOf(a).some(e => R().isActive(e)) ? 6 * p : 0;
          }
        }, sphereMoveAction(zone, {
          id: `sphere-move-${zone.id}`, name: `Move the ${SPHERE}`, cost: "bonus",
          feet: a => 5 * Math.max(1, intMod(a)),
          text: "Bonus Action while you control it: move the sphere in a straight line, 5 ft × your Intelligence modifier (at least 5 ft). Anyone in its way makes a DC 19 Dexterity save or takes 8d10 Force damage (obliterated at 0 HP).",
          usable: (b2, a) => zone.controllerId === a.id ? true : "You don't control the sphere"
        }), sphereMoveAction(zone, {
          id: `sphere-talisman-${zone.id}`, name: `Talisman: move the ${SPHERE}`, cost: "action",
          feet: a => 10 + 10 * Math.max(0, intMod(a)),
          text: "Magic action, when you start your turn in control of the sphere (Talisman of the Sphere): move it 10 ft + 10 ft × your Intelligence modifier.",
          usable: (b2, a) => !a.features.some(f => f.id === "item-talisman-of-the-sphere") ? "Needs the Talisman of the Sphere" : a.turn?.sphereTalisman === zone.id ? true : "Only when you start your turn in control of the sphere"
        })].filter(x => x.id.startsWith(`sphere-control`) || x.id.startsWith(`sphere-move`) || c.features.some(f => f.id === "item-talisman-of-the-sphere"));
      }
    });
    b.log(`A ${SPHERE} hangs in the air beside ${owner.name}.`, { actor: owner });
    return zone;
  }

  const OTHERWORLDLY = /celestial|elemental|fey|fiend/;

  Arena.Effects.add({
    sphereControl: {
      name: "Controls the Sphere", tone: "good",
      text: "In control of the Sphere of Annihilation until the start of its next turn: a Bonus Action moves the sphere.",
      onRemove(b, c, e) {
        const z = b.zones.find(x => x.id === e.data.zoneId);
        if (!z || z.controllerId !== c.id) return;
        z.controllerId = null;
        if (c.turn && c.features.some(f => f.id === "item-talisman-of-the-sphere")) c.turn.sphereTalisman = z.id;
      }
    },
    climbingPotion: {
      name: "Climbing (potion)", tone: "good", climbs: "walls",
      text: "A Climb Speed equal to its Speed for 1 hour: it moves up and down walls (not along the ceiling)."
    }
  });

  Arena.Features.add([
    { id: "item-slippers-of-spider-climbing", name: "Slippers of Spider Climbing", climbs: true, text: "Moves up, down and across walls and along ceilings at its Speed (magic item)." },
    { id: "item-gloves-of-swimming-and-climbing", name: "Gloves of Swimming and Climbing", climbs: "walls", swimSpeed: c => c.baseSpeed || 30,
      text: "A Climb Speed and a Swim Speed equal to its Speed (magic item)." },
    { id: "item-talisman-of-the-sphere", name: "Talisman of the Sphere", text: "Advantage on the check to control a Sphere of Annihilation; moves a sphere it starts its turn controlling farther (magic item).",
      checkMods(ctx) { if (ctx.creature._sphereCheck) ctx.adv("Talisman of the Sphere"); } },
    { id: "item-sphere-of-annihilation", name: SPHERE, text: "Brought a Sphere of Annihilation to the fight (magic item).",
      onBattleStart(b, c) { placeSphere(b, c); } },
    { id: "item-ring-of-elemental-command", name: "Ring of Elemental Command", text: "Advantage on attacks against Elementals; Elementals have Disadvantage on attacks against you (magic item).",
      attackerMods(ctx) { if (isElemental(ctx.target)) ctx.adv("Ring of Elemental Command"); },
      targetMods(ctx) { if (isElemental(ctx.attacker)) ctx.dis("Ring of Elemental Command"); } },
    { id: "item-ring-of-elemental-command-air", name: "Ring of Elemental Command (air)", text: "A Fly Speed equal to its Speed, and it can hover (magic item).",
      onBattleStart(b, c) { b.addEffect(c, "itemFlight", { source: c, data: { uid: `rec-${c.id}`, name: "Ring of Elemental Command", speed: "walk", hover: true } }); } },
    { id: "item-ring-of-elemental-command-earth", name: "Ring of Elemental Command (earth)", ignoresDifficultTerrain: true, text: "Rubble, rocks and dirt aren't Difficult Terrain for it (magic item)." },
    { id: "item-ring-of-elemental-command-water", name: "Ring of Elemental Command (water)", swimSpeed: 60, text: "A Swim Speed of 60 ft (magic item)." },
    { id: "item-saddle-of-the-cavalier", name: "Saddle of the Cavalier", text: "Can't be knocked out of the saddle while conscious; attack rolls against its mount have Disadvantage (magic item).",
      keepsSaddle: true, mountTargetMods(ctx) { ctx.dis("Saddle of the Cavalier"); } }
  ]);

  function potionRule(id, o) {
    const def = I.byId[id];
    return {
      arena: o.arena || "full", missing: o.missing, stack: true,
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), def?.name || id);
        api.action({
          id: `potion-${inst.uid}`, name: `Drink / give: ${def?.name || id}`, cost: "bonus", resource: key, tags: ["item"],
          target: { type: "creature", who: "ally", range: 5 }, text: `${o.text} Bonus Action, on you or a creature within 5 ft.`,
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
          async run(b, a, sel) { const t = sel.targets?.[0] || a; b.log(`${t === a ? `${a.name} drinks` : `${a.name} gives ${t.name}`} a ${def?.name || id}.`, { actor: a }); await o.effect(b, a, t); },
          estimate: () => 0
        });
      }
    };
  }

  const ELEMENTAL_RINGS = [
    { id: "air", name: "Air", resist: ["lightning"], spells: [["feather-fall", 0], ["wind-wall", 1], ["gust-of-wind", 2], ["chain-lightning", 3]] },
    { id: "earth", name: "Earth", resist: ["acid"], spells: [["stone-shape", 2], ["stoneskin", 3], ["wall-of-stone", 3], ["earthquake", 5]] },
    { id: "fire", name: "Fire", immune: ["fire"], spells: [["burning-hands", 1], ["fireball", 2], ["wall-of-fire", 3], ["fire-storm", 4]] },
    { id: "water", name: "Water", spells: [["ice-storm", 2], ["water-walk", 2], ["wall-of-ice", 3], ["tsunami", 5]] }
  ];

  Object.assign(RULES, {
    "ring-of-spell-storing": {
      arena: "partial", missing: "It holds one stored spell (picked in the builder), cast with your own spell save DC and attack bonus (DC 15, +7 if you aren't a spellcaster), not the original caster's. Casting new spells into it during the fight isn't offered.",
      variants: [1, 2, 3, 4, 5].map(n => ({ id: `level-${n}`, name: `Stored at level ${n}`, level: n })), variantLabel: "Slot level",
      pickSpell: (s, inst) => s.level >= 1 && s.level <= ((I.byId["ring-of-spell-storing"].variants.find(v => v.id === inst?.variant) || { level: 5 }).level),
      compile(ctx, inst, api) {
        const v = api.variant, spell = inst.spell && Arena.Spells.byId[inst.spell];
        if (!spell) { ctx.warnings.push("Ring of Spell Storing: choose the spell stored in it."); return; }
        if (spell.level > v.level) { ctx.errors.push(`Ring of Spell Storing: ${spell.name} needs a slot of level ${spell.level} or higher.`); return; }
        api.resource(1, "Ring of Spell Storing");
        const caster = ctx.casters.length > 0;
        api.spell(spell.id, { cost: 1, level: v.level, ...(caster ? {} : { dc: 15, attack: 7 }), label: `${spell.name} (Ring of Spell Storing, level ${v.level})` });
      }
    },
    "sphere-of-annihilation": {
      arena: "partial", missing: "The sphere starts the fight hovering beside whoever brought it, uncontrolled. Walls stop it (it doesn't eat through them), it moves along the ground (flyers above it are safe), and planar portals don't matter.",
      compile(ctx, inst, api) { api.feature("item-sphere-of-annihilation"); }
    },
    "talisman-of-the-sphere": {
      arena: "partial", missing: "Its long move still goes in a straight line.",
      compile(ctx, inst, api) { api.feature("item-talisman-of-the-sphere"); }
    },
    "iron-flask": {
      arena: "partial", missing: "It starts empty (no creature the DM put in it), Advantage for a creature trapped in it before isn't tracked, and a released creature obeys you for the rest of the fight.",
      compile(ctx, inst, api) {
        api.action({
          id: `flask-trap-${inst.uid}`, name: "Iron Flask: trap", cost: "action", tags: ["item", "magic"],
          target: { type: "creature", who: "enemy", range: 60 },
          text: "Magic action, flask empty: a creature from another plane (Celestial, Elemental, Fey or Fiend) within 60 ft makes a DC 17 Wisdom save or is trapped in the flask.",
          usable: (b, a) => a._flasked?.[inst.uid] ? "The flask is full" : true,
          validTarget(b, a, t) {
            if (!OTHERWORLDLY.test(typeOf(t))) return "Only creatures from other planes";
            if (!V().canSee(b, a, t)) return "You can't see it";
            return b.distance(a, t) <= 60 ? true : "Out of range";
          },
          async run(b, a, sel) {
            const t = sel.targets[0];
            const s = await b.savingThrow(t, "wis", 17, { label: "Iron Flask", by: a });
            if (s.success) { b.log(`${t.name} resists the pull of the Iron Flask.`, { actor: a }); return; }
            (a._flasked ||= {})[inst.uid] = t;
            b.leaveBattle(t, `${t.name} is drawn into ${a.name}'s Iron Flask!`);
            b.checkVictory?.();
          },
          estimate: (b, a, sel) => { const t = sel.targets?.[0]; return t ? b.failChance(t, "wis", 17) * Math.min(t.hp, 80) * 0.5 : 0; }
        });
        api.action({
          id: `flask-release-${inst.uid}`, name: "Iron Flask: release", cost: "action", tags: ["item", "magic"], target: { type: "none" },
          text: "Magic action: unstopper the flask. The creature inside appears beside you and obeys you (it acts right after you).",
          usable: (b, a) => a._flasked?.[inst.uid] ? true : "The flask is empty",
          async run(b, a) {
            const t = a._flasked[inst.uid];
            delete a._flasked[inst.uid];
            const c = Arena.Summons.summon(b, a, { ...t.template, alwaysCommanded: true, summonKind: "item" }, a, { label: t.template.name, link: false });
            if (c) { c.hp = Math.min(c.maxHp, t.hp); b.log(`${c.name} bursts from the Iron Flask and obeys ${a.name}.`, { actor: a }); }
          },
          estimate: (b, a) => a._flasked?.[inst.uid] && b.enemiesOf(a).some(e => R().isActive(e)) ? 10 : 0
        });
      }
    },
    "ring-of-elemental-command": {
      arena: "partial", missing: "Languages; Create or Destroy Water (Water) isn't simulated; the Earth ring ignores all Difficult Terrain and doesn't move through solid rock; compelled Elementals fight for you instead of you choosing each move.",
      variants: ELEMENTAL_RINGS.map(r => ({ id: r.id, name: r.name })), variantLabel: "Plane",
      compile(ctx, inst, api) {
        const r = ELEMENTAL_RINGS.find(x => x.id === api.variant.id) || ELEMENTAL_RINGS[0];
        api.feature("item-ring-of-elemental-command");
        if (r.resist) api.resist(r.resist);
        if (r.immune) api.immune(r.immune);
        if (r.id !== "fire") api.feature(`item-ring-of-elemental-command-${r.id}`);
        api.resource(5, "Ring of Elemental Command charges");
        for (const [id, cost] of r.spells) api.spell(id, { cost, dc: 18 });
        api.action({
          id: `elemental-compulsion-${inst.uid}`, name: "Elemental Compulsion", cost: "action", tags: ["item", "magic"],
          target: { type: "creature", who: "enemy", range: 60 },
          text: "Magic action: an Elemental within 60 ft makes a DC 18 Wisdom save or is Charmed until the start of your next turn and fights for you on its next turn.",
          validTarget: (b, a, t) => !isElemental(t) ? "Only Elementals" : !V().canSee(b, a, t) ? "You can't see it" : b.distance(a, t) <= 60 ? true : "Out of range",
          async run(b, a, sel) {
            const t = sel.targets[0];
            const s = await b.savingThrow(t, "wis", 18, { label: "Elemental Compulsion", by: a });
            if (s.success) { b.log(`${t.name} shrugs off the ring's command.`, { actor: a }); return; }
            const old = { team: t.team, controller: t.controller };
            const e = b.addEffect(t, "dominated", { source: a, ends: { id: a.id, at: "start" } });
            if (e) { e.data = { dc: 18, ...old, noResave: true }; t.team = a.team; t.controller = a.controller; b.log(`${t.name} bends to ${a.name}'s will.`, { actor: a }); b.checkVictory?.(); }
          },
          estimate: (b, a, sel) => { const t = sel.targets?.[0]; return t ? b.failChance(t, "wis", 18) * 12 : 0; }
        });
      }
    },
    "boots-of-levitation": {
      arena: "full",
      compile(ctx, inst, api) { api.resource(99, "Boots of Levitation (at will)"); api.spell("levitate", { cost: 1, selfOnly: true, label: "Levitate on yourself (Boots of Levitation)" }); }
    },
    "slippers-of-spider-climbing": {
      arena: "partial", missing: "Ice and oil don't stop them.",
      compile(ctx, inst, api) { api.feature("item-slippers-of-spider-climbing"); }
    },
    "gloves-of-swimming-and-climbing": {
      arena: "full",
      compile(ctx, inst, api) { api.feature("item-gloves-of-swimming-and-climbing"); }
    },
    "potion-of-climbing": potionRule("potion-of-climbing", {
      text: "A Climb Speed equal to its Speed for 1 hour (up and down walls).",
      effect: async (b, a, t) => { b.addEffect(t, "climbingPotion", { source: a }); }
    }),
    "wind-fan": {
      arena: "full",
      compile(ctx, inst, api) {
        api.action({
          id: `wind-fan-${inst.uid}`, name: "Wind Fan: Gust of Wind", cost: "action", tags: ["item", "magic"],
          ...Arena.Spells.builders.areaMethods({ shape: "line", size: 60 }),
          text: "Magic action: cast Gust of Wind (DC 13) toward a point. Every use after the first has a cumulative 20% chance that the fan tears and is ruined.",
          usable: (b, a) => a._fanTorn?.[inst.uid] ? "The fan is in tatters" : true,
          async run(b, a, sel) {
            const n = ((a._fanUses ||= {})[inst.uid] || 0);
            if (n > 0 && D().die(100) <= 20 * n) {
              (a._fanTorn ||= {})[inst.uid] = true;
              b.log(`${a.name}'s Wind Fan tears into useless tatters.`, { actor: a });
              return;
            }
            a._fanUses[inst.uid] = n + 1;
            await castFromWand(b, a, "gust-of-wind", sel, 2, 13);
          },
          estimate: () => 0
        });
      }
    },
    "bag-of-beans": {
      arena: "partial", missing: "Planting beans (the d100 table) takes a minute and water; only dumping them out to explode is offered.",
      compile(ctx, inst, api) {
        const key = api.resource(7, "Bag of Beans (beans)");
        const a = api.action(Arena.Spells.builders.saveSpell({ id: `beans-${inst.uid}`, name: "Bag of Beans: dump a bean", level: 0, isSpell: false, resource: key,
          ability: "dex", damage: "5d4", type: "force", half: true, who: "any", area: { shape: "sphere", radius: 10, range: 5 },
          text: "Utilize action: dump a bean out within 5 ft. It explodes: each creature in a 10-foot-radius Sphere, you included, makes a DC 15 Dexterity save, taking 5d4 Force damage (half on a success)." }));
        a.casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "dust-of-dryness": {
      arena: "partial", missing: "Drying up water isn't simulated; only its use against water Elementals.",
      compile(ctx, inst, api) {
        const key = api.resource(7, "Dust of Dryness (pinches)");
        const a = api.action(Arena.Spells.builders.saveSpell({ id: `dust-dry-${inst.uid}`, name: "Dust of Dryness", level: 0, isSpell: false, resource: key, range: 5,
          ability: "con", damage: "10d6", type: "necrotic", half: true, filter: t => /water/i.test(`${t.template?.id} ${t.name}`) && isElemental(t) ? true : "Only an Elemental made of water",
          text: "Utilize action: sprinkle a pinch on an Elemental made mostly of water within 5 ft. DC 13 Constitution save: 10d6 Necrotic damage (half on a success)." }));
        a.casting = () => ({ dc: 13, mod: 0, attack: 0 });
      }
    }
  });

  for (const [id, r] of Object.entries(RULES)) if (I.byId[id]) Object.assign(I.byId[id], r);
  Arena.ItemsLeftovers = { wonder, castFromWand, placeSphere, moveSphere };
})();
