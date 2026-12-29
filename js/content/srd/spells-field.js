/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry;
  const { base, inRange, areaMethods, buffSpell } = Arena.Spells.builders;
  const avg = expr => Arena.Dice.average(expr);
  const UNDEAD_OR_CONSTRUCT = /undead|construct/i;
  const exempt = c => UNDEAD_OR_CONSTRUCT.test(c.template?.type || "");

  const sideValue = (battle, actor, list, per) => list.reduce((s, t) => s + (battle.hostile(actor, t) ? per(t) : -per(t) * 1.5), 0);
  const casters = (battle, list) => list.filter(c => R().isActive(c) && Object.values(c.spellcasting?.slots || {}).some(s => s.left > 0));

  Arena.Effects.add({
    featherFalling: {
      name: "Feather Fall", tone: "good", safeFall: true,
      text: "Falls slowly for a minute: lands without taking falling damage."
    },
    spiderClimb: {
      name: "Spider Climb", tone: "good", climbs: true,
      text: "Can move up, down and across walls and along the ceiling at its normal Speed, hands free. It stays put on a wall or the ceiling."
    },
    reverseGravity: {
      name: "Reverse Gravity", tone: "bad", aloft: true,
      text: "Fallen upward: it floats at the top of the area and can't move unless it can fly. When the spell ends, it falls."
    },
    telekineticHold: {
      name: "Held aloft", tone: "bad", aloft: true,
      text: "Held up in the air by Telekinesis. It falls when the hold ends."
    },
    tkDisarmed: {
      name: "Weapon pulled away", tone: "bad", label: e => `Lost ${e.data.name}`,
      text: "Telekinesis pulled its weapon away; picking it up takes its free object interaction within 5 ft of where it landed.",
      blocksAction: (a, e) => (a.id === e.data.weaponId || (a.weapon && a.weapon.name === e.data.name)) && `The ${e.data.name} is on the ground`,
      grantsActions: e => [{
        id: "pick-up-tk", name: `Pick Up the ${e.data.name}`, cost: "free", tags: ["basic"], target: { type: "none" },
        text: "Pick up your weapon (your free object interaction; within 5 ft of where it landed).",
        usable: (b, c) => c.turn?.used?.interact ? "Already interacted with an object this turn" : b.distance(c, { x: e.data.x, y: e.data.y, z: 0, size: 1 }) > 5 ? "Too far from it" : true,
        async run(b, c) { if (c.turn?.used) c.turn.used.interact = true; b.removeEffect(c, e); b.log(`${c.name} picks up the ${e.data.name}.`, { actor: c }); },
        estimate: () => 6
      }]
    },
    telekinesis: {
      name: "Telekinesis", tone: "good",
      text: "A Magic action each turn moves a creature up to 30 ft (Strength save) or lifts it into the air.",
      label: () => "Telekinesis",
      grantsActions: (e, c) => [telekinesisAction(e), telekinesisObjectAction(e)],

      onRemove(battle, c, e) {
        for (const t of battle.combatants) for (const x of [...t.effects]) if (x.sourceId === c.id && x.data?.tk) battle.removeEffect(t, x);
      }
    },
    etherealPlane: {
      name: "Ethereal", tone: "good", untargetable: true, passThroughCreatures: true, noOpportunityAttacks: true,

      pocket: () => "border-ethereal",
      text: "In the Border Ethereal (Etherealness): it can't be seen, targeted or affected by creatures on the battlefield, and it can't affect them; others in the Border Ethereal it can. It moves through creatures (not walls). Returning is free on the caster's turn and brings back everyone who came along.",

      grantsActions: (e, c) => e.data?.with ? [] : [{
        id: "ethereal-return", name: "Return from the Ethereal Plane", cost: "free", tags: ["spell-rider"], target: { type: "none" },
        text: "End Etherealness and step back onto the battlefield where you are (shoved to the nearest free space if someone is there), with anyone who came along.",
        async run(battle, actor) {
          battle.removeEffect(actor, e);
          for (const o of battle.combatants) for (const x of o.effects.filter(x => x.key === "etherealPlane" && x.data?.with === actor.id)) battle.removeEffect(o, x);
          battle.log(`${actor.name} returns from the Ethereal Plane.`, { actor });
        },
        estimate: () => 0
      }],
      onRemove(battle, c) {
        if (battle.canStandAt(c, c.x, c.y)) return;
        const spot = battle.nearestFreeSquare(c);
        if (!spot) return;
        const feet = Arena.Geometry.distanceFt(c, { x: spot.x, y: spot.y, size: c.size });
        c.x = spot.x; c.y = spot.y;
        battle.log(`${c.name} is shunted ${feet} ft to a free space.`, { actor: c });
        battle.dealDamage(c, feet * 2, "force", { detail: `Shunted ${feet} ft` });
      }
    },
    stormOfVengeance: {
      name: "Storm of Vengeance", tone: "good",
      text: "A storm rages above the battlefield: something new happens at the start of each of your turns.",
      async onTurnStart(battle, c, e) { await storm(battle, c, e); }
    },
    tsunami: {
      name: "Tsunami", tone: "good", label: e => `Tsunami (${e.data.height} ft high)`,
      text: "Your wall of water rolls 50 feet farther from you at the start of each of your turns, carrying the creatures in it; each turn it's 50 feet lower and hits 1d10 softer.",
      async onTurnStart(battle, c, e) { if (e.data.armed) await rollWave(battle, c, e); },
      onTurnEnd(battle, c, e) {
        if (!e.data.armed) { e.data.armed = true; return; }
        e.data.height -= 50; e.data.dice -= 1;
        if (e.data.height <= 0 || e.data.dice <= 0) battle.endConcentration(c, "the wave has spent itself");
        battle.changed();
      }
    },
    tsunamiHeld: {
      name: "Held by the Wave", tone: "bad", speedZero: true,
      text: "Failed its Strength (Athletics) check in the tsunami: it can't move this turn."
    },
    earthquake: {
      name: "Earthquake", tone: "good",
      text: "The ground shakes in the area: at the end of each of your turns, creatures on the ground there make a Dexterity save or fall Prone and lose Concentration.",
      async onTurnEnd(battle, c, e) {
        const z = battle.zones.find(x => x.id === e.data.zoneId);
        if (!z) return;

        if (e.data.fissures) { e.data.fissures = false; await openFissures(battle, c, z, e.data.dc); }
        await shake(battle, c, z, e.data.dc);
      }
    },
    rubbleBuried: {
      name: "Buried in rubble", tone: "bad", speedZero: true, condition: true, conditionKey: "restrained",
      text: "Buried in the rubble of a collapsed structure: Restrained (Speed 0, attacks against it have Advantage, its own have Disadvantage, Disadvantage on Dexterity saves). An action and a DC 20 Strength (Athletics) check digs it out.",
      attackerMods(ctx) { ctx.dis("attacker is buried"); },
      targetMods(ctx) { ctx.adv("target is buried"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("buried"); }
    }
  });

  const FISSURE_DIRS = [{ id: "ns", label: "North–south", dx: 0, dy: 1 }, { id: "ew", label: "East–west", dx: 1, dy: 0 }, { id: "nesw", label: "Northeast–southwest", dx: 1, dy: -1 }, { id: "nwse", label: "Northwest–southeast", dx: 1, dy: 1 }];
  function fissureCells(battle, zone, p, dir) {
    const g = battle.grid, len = Math.hypot(dir.dx, dir.dy), nx = -dir.dy / len, ny = dir.dx / len;
    const r = Math.ceil(zone.radius / 5) + 1, out = [];
    for (let y = Math.max(0, zone.y - r); y <= Math.min(g.height - 1, zone.y + r); y++) for (let x = Math.max(0, zone.x - r); x <= Math.min(g.width - 1, zone.x + r); x++) {
      const off = ((x - p.x) * nx + (y - p.y) * ny) * 5;
      if (off < -5 || off >= 5) continue;
      if (!battle.inZone(zone, { x, y, z: 0, size: 1 })) continue;
      const t = g.get(x, y);
      if (t === "wall" || g.doorAt(x, y) || Arena.Objects.objectAt(g, x, y) || g.isBottomless(x, y)) continue;
      out.push({ x, y });
    }
    return out;
  }
  async function openFissures(battle, actor, zone, dc) {
    const g = battle.grid, n = D().roll("1d6").total;
    battle.log(`The earth splits: ${n} fissure${n > 1 ? "s" : ""} open.`, { actor });
    for (let i = 0; i < n; i++) {

      const best = (() => {
        let top = null;
        for (const e of battle.combatants.filter(o => !o.dead && !R().isRemoved(o) && !Arena.Geometry.aloft(o) && battle.inZone(zone, o))) for (const dir of FISSURE_DIRS) {
          const cells = fissureCells(battle, zone, e, dir);
          const v = battle.combatants.filter(o => !o.dead && !Arena.Geometry.aloft(o) && cells.some(k => battle.covers(o, k.x, k.y))).reduce((s, o) => s + (battle.hostile(actor, o) ? battle.failChance(o, "dex", dc) : -1.5), 0);
          if (!top || v > top.v) top = { v, p: { x: e.x, y: e.y }, dir };
        }
        return top && top.v > 0 ? top : null;
      })();
      const p = await battle.pickSquare(actor, { title: `Earthquake: fissure ${i + 1} of ${n}`, text: "Pick a square the fissure runs through (Cancel: it opens somewhere harmless).", valid: (x, y) => battle.inZone(zone, { x, y, z: 0, size: 1 }) ? true : "Outside the earthquake", ai: () => best?.p || null });
      if (!p) continue;
      const dirId = await battle.ask(actor, { title: "Earthquake", text: "Which way does the fissure run?", options: FISSURE_DIRS.map(d => ({ id: d.id, label: d.label, primary: d === (best?.dir || FISSURE_DIRS[0]) })), ai: () => (best?.dir || FISSURE_DIRS[0]).id });
      const dir = FISSURE_DIRS.find(d => d.id === dirId) || FISSURE_DIRS[0];
      const cells = fissureCells(battle, zone, p, dir);
      if (!cells.length) continue;
      const depth = D().roll("1d10").total * 10;
      const inIt = o => !o.dead && !R().isRemoved(o) && !Arena.Geometry.aloft(o) && cells.some(k => battle.covers(o, k.x, k.y));
      const caught = battle.combatants.filter(inIt);
      const saved = [];
      for (const t of caught) { const sv = await battle.savingThrow(t, "dex", dc, { label: "Fissure", by: actor }); if (sv.success) saved.push(t); }
      for (const k of cells) g.setPitDepth(k.x, k.y, depth);
      battle.log(`A fissure ${depth} ft deep tears open.`, { actor });
      for (const t of saved) {

        let spot = null;
        for (let r = 1; !spot && r < 30; r++) spot = Arena.Geometry.ring(t.x, t.y, r).find(q => Arena.Geometry.footprint(q.x, q.y, t.size).every(k => g.inBounds(k.x, k.y) && g.get(k.x, k.y) !== "pit") && battle.canStandAt(t, q.x, q.y, 0)) || null;
        if (spot) { t.x = spot.x; t.y = spot.y; t.z = g.standZ(spot.x, spot.y, t.size); battle.log(`${t.name} rides the edge of the fissure.`, { actor: t }); }
      }
      for (const t of caught.filter(o => !saved.includes(o))) battle.log(`${t.name} falls into the fissure!`, { actor: t });
      battle.changed();
      await battle.resolveFalls();
    }
  }

  async function quakeStructures(battle, actor, zone, dc) {
    const O = Arena.Objects, g = battle.grid;
    const inArea = cells => cells.some(k => battle.inZone(zone, { x: k.x, y: k.y, z: 0, size: 1 }));
    const walls = [...new Set(g.spellObjects?.values() || [])].filter(o => o.solid && o.hp > 0 && inArea(o.cells));
    const doors = [...(g.doors?.values() || [])].filter(d => inArea([d]));
    for (const d of doors) O.damage(battle, d, { bludgeoning: 50 }, { by: actor, detail: "Earthquake" });
    for (const o of walls) {
      O.damage(battle, o, { bludgeoning: 50 }, { by: actor, detail: "Earthquake" });
      if (o.hp > 0) continue;
      battle.log(`The ${o.name} collapses!`, { actor });
      const reach = Math.max(5, Math.floor((o.height || 10) / 2));
      for (const t of battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && o.cells.some(k => battle.distance(c, { x: k.x, y: k.y, z: 0, size: 1 }) <= reach))) {
        const sv = await battle.savingThrow(t, "dex", dc, { label: "Collapsing structure", by: actor });
        const dmg = D().roll("12d6").total;
        await battle.dealDamage(t, sv.success ? Math.floor(dmg / 2) : dmg, "bludgeoning", { attacker: actor, source: { name: "Collapsing structure" } });
        if (sv.success || t.dead) continue;
        if (!R().hasEffect(t, "prone")) battle.addEffect(t, "prone", { source: actor });
        battle.addEffect(t, "rubbleBuried", { source: actor, data: { name: "Rubble", escape: [{ ability: "str", skill: "athletics", dc: 20, label: "Dig out" }] } });
        battle.log(`${t.name} is buried in the rubble.`, { actor: t });
      }
    }
  }

  async function shake(battle, actor, zone, dc) {
    battle.log("The ground heaves.", { actor });
    for (const t of battle.combatants.filter(o => !o.dead && !R().isRemoved(o) && !Arena.Geometry.aloft(o) && battle.inZone(zone, o))) {
      const s = await battle.savingThrow(t, "dex", dc, { label: "Earthquake", by: actor });
      if (s.success) continue;
      if (!R().hasEffect(t, "prone")) battle.addEffect(t, "prone", { source: actor });
      if (t.concentration) battle.endConcentration(t, "the earthquake");
    }
    await quakeStructures(battle, actor, zone, dc);
  }

  async function telekinesisMove(battle, actor, t, dc, castBy) {
    if (R().sizeRank(t) > 4) { battle.log(`${t.name} is too big to move with Telekinesis.`, { actor }); return; }
    const s = await battle.savingThrow(t, "str", dc, { label: "Telekinesis", by: actor });
    if (s.success) { battle.log(`${t.name} resists the telekinetic grip.`, { actor: t }); return; }
    const ends = battle.untilEndOfNextTurn(actor);

    for (const o of battle.combatants) for (const x of [...o.effects]) if (x.sourceId === actor.id && x.data?.tk) battle.removeEffect(o, x);
    const choice = await battle.ask(actor, {
      title: "Telekinesis", text: `Move ${t.name} up to 30 ft: lift it into the air, or move it to a square?`,
      options: [{ id: "up", label: "Lift it 30 ft", primary: true }, { id: "move", label: "Move it to a square" }, { id: "stay", label: "Just hold it" }],
      ai: () => (R().canFly(t) ? "stay" : "up")
    });
    if (choice === "up") {
      const top = Math.min((t.z || 0) + 30, battle.grid.maxZ(t.size));
      if (top > (t.z || 0)) { t.z = top; battle.addEffect(t, "telekineticHold", { source: actor, ends, data: { tk: true } }); battle.log(`${t.name} is lifted ${top} ft into the air.`, { actor: t }); }
    } else if (choice === "move") {
      const valid = (x, y) => G().distanceFt(t, { x, y, size: t.size }) > 30 ? "More than 30 ft from it"
        : inRange(battle, actor, { x, y, z: t.z || 0, size: t.size }, 60) !== true ? "Out of the spell's range"
        : !battle.canStandAt(t, x, y, t.z || 0) ? "It doesn't fit there" : true;
      const p = await battle.pickSquare(actor, { title: "Telekinesis", text: `Where does ${t.name} go (up to 30 ft)?`, valid, ai: () => null });
      if (p) { const before = { x: t.x, y: t.y, z: t.z, size: t.size }; t.x = p.x; t.y = p.y; battle.log(`${t.name} is hauled through the air.`, { actor: t }); await battle.afterStep(t, before); }
    }
    if (Arena.Geometry.aloft(t)) battle.addEffect(t, "telekineticHold", { source: actor, ends, data: { tk: true } });
    battle.addEffect(t, "restrained", { source: actor, ends, data: { tk: true } });
    battle.changed();
  }
  function telekinesisAction(e) {
    return {
      id: "telekinesis-again", name: "Telekinesis: move a creature", cost: "action", tags: ["spell-rider"],
      text: "Magic action: a Huge or smaller creature within 60 ft makes a Strength save, or you move it up to 30 ft (or lift it) and it's Restrained until the end of your next turn.",
      target: { type: "creature", who: "any", range: 60 },
      validTarget: (b, a, t, from) => t === a ? "Not yourself" : inRange(b, a, t, 60, from),
      async run(battle, actor, sel) { await telekinesisMove(battle, actor, sel.targets[0], e.data.dc); },
      estimate(battle, actor, sel) { return tkValue(battle, actor, sel.targets[0], e.data.dc); }
    };
  }

  const MADE = /sword|axe|mace|spear|pike|halberd|glaive|dagger|scimitar|rapier|trident|morningstar|flail|hammer|lance|javelin|sickle|scythe|club|quarterstaff|staff|sling|bow|crossbow|dart|whip|blowgun|maul|pick/i;
  function heldWeapons(t) {
    const list = (t.actions || []).filter(a => a.weapon && !a.weapon.unarmed && (t.kind === "hero" || MADE.test(a.weapon.name || a.name)) && !t.effects.some(e => e.key === "tkDisarmed" && e.data.name === (a.weapon.name || a.name)));
    return [...new Map(list.map(a => [a.weapon.name || a.name, a])).values()];
  }

  function tkObjectAt(battle, p) {
    const O = Arena.Objects, g = battle.grid;
    const c = battle.combatants.find(o => !o.dead && !R().isRemoved(o) && battle.covers(o, p.x, p.y));
    if (c) return heldWeapons(c).length ? { kind: "weapon", holder: c } : null;
    const d = g.doorAt(p.x, p.y);
    if (d && d.kind === "door") return { kind: "door", door: d };
    const prop = O.propAt(g, p.x, p.y);
    if (prop) return { kind: "prop", prop };
    return null;
  }

  function telekinesisObjectAction(e) {
    return {
      id: "telekinesis-object", name: "Telekinesis: move an object", cost: "action", tags: ["spell-rider"],
      text: "Magic action: move a Huge or smaller object within 60 ft up to 30 ft (a table, crate, barrel…); pull a weapon out of a creature's grip (Strength save); or open or close a door that isn't locked or barred.",
      target: { type: "point", range: 60 }, pointLabel: () => "Grab this object",
      validPoint(b, a, p) {
        if (b.distance(a, { x: p.x, y: p.y, z: 0, size: 1 }) > 60) return "Out of range (60 ft)";
        const o = tkObjectAt(b, p);
        if (!o) return "No object Telekinesis can move there";
        if (o.kind === "door" && (o.door.commandOnly || Arena.Objects.shutTo(b, a, o.door))) return "Locked, barred or held shut";
        if (o.kind === "door" && o.door.open && Arena.Objects.occupied(b, o.door)) return "Someone is in the doorway";
        if (o.kind === "weapon" && o.holder === a) return "Not your own weapon";
        return true;
      },
      candidatePoints: (b, a) => b.enemiesOf(a).filter(t => R().isActive(t) && heldWeapons(t).length).map(t => ({ x: t.x, y: t.y, z: 0 })),
      async run(battle, actor, sel) { await telekinesisObject(battle, actor, sel.point, e.data.dc); },
      estimate(b, a, sel) {
        const o = sel.point && tkObjectAt(b, sel.point);
        if (!o || o.kind !== "weapon" || !b.hostile(a, o.holder)) return 0;
        return b.failChance(o.holder, "str", e.data.dc) * (o.holder.kind === "hero" ? 8 : 5);
      }
    };
  }
  async function telekinesisObject(battle, actor, p, dc) {
    const o = tkObjectAt(battle, p), g = battle.grid, O = Arena.Objects;
    if (!o) return;
    const reach = (from, x, y) => battle.distance({ x: from.x, y: from.y, z: 0, size: 1 }, { x, y, z: 0, size: 1 }) <= 30 && battle.distance(actor, { x, y, z: 0, size: 1 }) <= 60;
    if (o.kind === "door") { O.setOpen(battle, actor, o.door, !o.door.open, " with Telekinesis"); return; }
    if (o.kind === "prop") {
      const from = o.prop, look = g.lookAt(from.x, from.y), i = from.y * g.width + from.x, hp = g.propHp?.get(i);
      const valid = (x, y) => !reach(from, x, y) ? "Too far" : g.get(x, y) !== "floor" || g.doorAt(x, y) || O.objectAt(g, x, y) || battle.combatants.some(c => !c.dead && battle.covers(c, x, y)) ? "Needs an empty floor square" : true;
      const to = await battle.pickSquare(actor, { title: "Telekinesis", text: `Where does the ${from.name.toLowerCase()} go (up to 30 ft)?`, valid, ai: () => null });
      if (!to || valid(to.x, to.y) !== true) return;
      g.set(from.x, from.y, "floor");
      g.propHp?.delete(i);
      g.set(to.x, to.y, "low", look);
      if (hp != null) (g.propHp = g.propHp || new Map()).set(to.y * g.width + to.x, hp);
      battle.changed();
      battle.log(`${actor.name} moves the ${from.name.toLowerCase()} with Telekinesis.`, { actor });
      return;
    }
    const t = o.holder, weapons = heldWeapons(t);
    const id = weapons.length > 1 ? await battle.ask(actor, { title: "Telekinesis", text: `Which of ${t.name}'s weapons?`, options: weapons.map((a, k) => ({ id: a.id, label: a.weapon.name || a.name, primary: k === 0 })), ai: () => weapons[0].id }) : weapons[0].id;
    const w = weapons.find(a => a.id === id) || weapons[0], name = w.weapon.name || w.name;

    const okLand = (x, y) => reach(t, x, y) && g.inBounds(x, y) && g.get(x, y) !== "wall" ? true : "Too far";
    const away = () => { let best = null; for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (okLand(x, y) === true) { const d = battle.distance(t, { x, y, z: 0, size: 1 }); if (!best || d > best.d) best = { x, y, d }; } return best; };
    const land = await battle.pickSquare(actor, { title: "Telekinesis", text: `Where does the ${name} land (up to 30 ft from ${t.name})?`, valid: okLand, ai: away }) || away() || { x: t.x, y: t.y };
    const s = await battle.savingThrow(t, "str", dc, { label: "Telekinesis", by: actor });
    if (s.success) { battle.log(`${t.name} keeps hold of the ${name}.`, { actor: t }); return; }
    battle.addEffect(t, "tkDisarmed", { source: actor, data: { weaponId: w.id, name, x: land.x, y: land.y } });
    battle.log(`${actor.name} tears the ${name} out of ${t.name}'s grip with Telekinesis.`, { actor });
  }
  function tkValue(battle, actor, t, dc) {
    if (!battle.hostile(actor, t) || R().sizeRank(t) > 4 || R().hasEffect(t, "restrained")) return 0;
    const lift = R().canFly(t) ? 0 : avg(`${Math.min(3, Math.floor((battle.grid.maxZ(t.size) - (t.z || 0)) / 10))}d6`) || 0;
    return battle.failChance(t, "str", dc) * (6 + lift);
  }

  async function storm(battle, actor, e) {
    const z = battle.zones.find(x => x.id === e.data.zoneId);
    if (!z) return;
    e.data.round = (e.data.round || 1) + 1;
    const under = battle.combatants.filter(t => !t.dead && !R().isRemoved(t) && battle.inZone(z, t));
    const r = e.data.round, dc = e.data.dc;
    if (r === 2) {
      battle.log("Acid rain falls from the storm.", { actor });
      const roll = D().roll("4d6");
      for (const t of under) await battle.dealDamage(t, roll.total, "acid", { attacker: actor, detail: `Acid rain: ${roll.text}` });
    } else if (r === 3) {

      const targets = [...under].sort((a, b) => (battle.hostile(actor, b) ? 1 : 0) - (battle.hostile(actor, a) ? 1 : 0)).filter(t => battle.hostile(actor, t)).slice(0, 6);
      battle.log(`Lightning lances down at ${targets.length ? targets.map(t => t.name).join(", ") : "the empty ground"}.`, { actor });
      for (const t of targets) {
        const roll = D().roll("10d6");
        const s = await battle.savingThrow(t, "dex", dc, { label: "Storm of Vengeance", by: actor });
        const amount = battle.saveDamage(t, roll.total, s.success, true, "dex");
        if (amount > 0) await battle.dealDamage(t, amount, "lightning", { attacker: actor, detail: `Lightning bolt: ${roll.text}${amount !== roll.total ? " → halved" : ""}` });
      }
    } else if (r === 4) {
      battle.log("Hailstones hammer down.", { actor });
      const roll = D().roll("2d6");
      for (const t of under) await battle.dealDamage(t, roll.total, "bludgeoning", { attacker: actor, detail: `Hail: ${roll.text}` });
    } else if (r >= 5 && r <= 10) {

      if (r === 5) {
        battle.log("Gusts and freezing rain lash the area: it's Difficult Terrain and Heavily Obscured, and no ranged weapon attack can be made in it.", { actor });
        Object.assign(z, { slows: true, groundOnly: true, obscures: "heavy", blocksMissiles: true });
      } else battle.log("Freezing rain keeps lashing the area.", { actor });
      const roll = D().roll("1d6");
      for (const t of under) await battle.dealDamage(t, roll.total, "cold", { attacker: actor, detail: `Freezing rain: ${roll.text}` });
      battle.changed();
    }
  }

  function waveDir(from, cells) {
    const cx = cells.reduce((s, k) => s + k.x, 0) / cells.length - from.x, cy = cells.reduce((s, k) => s + k.y, 0) / cells.length - from.y;
    return Math.abs(cx) >= Math.abs(cy) ? { dx: Math.sign(cx) || 1, dy: 0 } : { dx: 0, dy: Math.sign(cy) || 1 };
  }

  function waveBand(battle, face, dir) {
    const out = [], seen = new Set();
    for (const k of face) for (let i = 0; i < 10; i++) {
      const x = k.x + dir.dx * i, y = k.y + dir.dy * i, key = `${x},${y}`;
      if (seen.has(key) || !battle.grid.inBounds(x, y) || battle.grid.isWall(x, y)) continue;
      seen.add(key); out.push({ x, y });
    }
    return out;
  }

  const inWave = (battle, z, height) => battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && !c.template?.illusory && R().sizeRank(c) <= 4 && (c.z || 0) < height && z.cells.some(k => battle.covers(c, k.x, k.y)));
  async function rollWave(battle, actor, e) {
    const z = battle.zones.find(x => x.id === e.data.zoneId);
    if (!z) return;
    const { dir, height, dc } = e.data;
    const carried = inWave(battle, z, height);
    z.cells = z.cells.map(k => ({ x: k.x + dir.dx * 10, y: k.y + dir.dy * 10 })).filter(k => battle.grid.inBounds(k.x, k.y) && !battle.grid.isWall(k.x, k.y));

    carried.sort((a, b) => (b.x * dir.dx + b.y * dir.dy) - (a.x * dir.dx + a.y * dir.dy));
    for (const c of carried) {
      let steps = 0;
      while (steps < 10 && battle.canStandAt(c, c.x + dir.dx, c.y + dir.dy)) { c.x += dir.dx; c.y += dir.dy; steps++; }
      if (steps) battle.log(`The wave carries ${c.name} ${steps * 5} ft.`, { actor: c });
    }
    battle.log(`The tsunami rolls 50 ft on (${height} ft high).`, { actor });
    if (!z.cells.length) { battle.endConcentration(actor, "the wave has left the battlefield"); return; }
    const roll = D().roll(`${e.data.dice}d10`);
    for (const t of new Set([...carried.filter(c => z.cells.some(k => battle.covers(c, k.x, k.y))), ...inWave(battle, z, height)])) {
      const s = await battle.savingThrow(t, "str", dc, { label: "Tsunami", by: actor });
      if (!s.success) await battle.dealDamage(t, roll.total, "bludgeoning", { attacker: actor, detail: `Tsunami: ${roll.text}` });
    }
    battle.changed();
  }

  const LAYERS = [
    { colour: "Red", type: "fire", breaks: { type: "cold", min: 25 } }, { colour: "Orange", type: "acid", breaks: "wind" },
    { colour: "Yellow", type: "lightning", breaks: { type: "force", min: 60 } },
    { colour: "Green", type: "poison", breaks: "passwall" }, { colour: "Blue", type: "cold", breaks: { type: "fire", min: 25 } },
    { colour: "Indigo", effect: "restrained", ends: "con", breaks: "daylight" }, { colour: "Violet", effect: "blinded", ends: "wis", breaks: "dispel" }
  ];
  const HOW = { wind: "a strong wind", passwall: "Passwall", daylight: "Daylight's sunlight", dispel: "Dispel Magic" };

  const standing = z => LAYERS.filter(L => !z.prism.gone.includes(L.colour));
  const prismWalls = battle => battle.zones.filter(z => z.prism);
  const topLayer = z => standing(z)[0];

  function breakLayer(battle, z, by, how) {
    const L = topLayer(z);
    if (!L) return;
    z.prism.gone.push(L.colour);
    battle.log(`${how ? cap1(how) + " destroys" : "Destroyed:"} the ${L.colour.toLowerCase()} layer of the Prismatic Wall${standing(z).length ? "" : ", the last one: the wall is gone"}.`, by ? { actor: by } : {});
    if (!standing(z).length) {
      battle.removeZone(z);
      for (const g of battle.zones.filter(x => x.prismGlareOf === z.id)) battle.removeZone(g);
      if (z.prism.obj) Arena.Objects.removeSpellObject(battle, z.prism.obj);
    } else if (topLayer(z).breaks === "daylight") daylightOn(battle, z);
    battle.changed();
  }
  const cap1 = t => t[0].toUpperCase() + t.slice(1);

  function daylightOn(battle, z) {
    if (topLayer(z)?.breaks !== "daylight") return;
    const lit = battle.zones.find(d => d.sunlight && d.name === "Daylight" && (() => { const c = battle.zoneCenter(d); return c && z.cells.some(k => G().distanceFt({ x: c.x, y: c.y, size: 1 }, { x: k.x, y: k.y, size: 1 }) <= 60); })());
    if (lit) breakLayer(battle, z, battle.byId(lit.ownerId), HOW.daylight);
  }

  function prismDamage(battle, z, parts, by) {
    let broke = 0;
    for (let L = topLayer(z); L && typeof L.breaks === "object" && (parts[L.breaks.type] || 0) >= L.breaks.min; L = topLayer(z)) {
      const amount = parts[L.breaks.type];
      breakLayer(battle, z, by, `${amount} ${L.breaks.type} damage`);
      broke++;
    }
    if (!broke && Object.values(parts).some(v => v > 0)) {
      const L = topLayer(z);
      battle.log(`The Prismatic Wall's ${L.colour.toLowerCase()} layer is unharmed${typeof L.breaks === "object" ? ` (it takes at least ${L.breaks.min} ${L.breaks.type} damage)` : ` (only ${HOW[L.breaks]} destroys it)`}.`, by ? { actor: by } : {});
    }
    return broke;
  }

  function prismAt(battle, cells, how) {
    return prismWalls(battle).filter(z => topLayer(z)?.breaks === how && z.cells.some(k => cells.some(c => c.x === k.x && c.y === k.y)));
  }
  Arena.PrismaticWall = {
    LAYERS, standing, topLayer, breakLayer,
    blow(battle, cells, by) { for (const z of prismAt(battle, cells, "wind")) breakLayer(battle, z, by, HOW.wind); },
    daylight(battle) { for (const z of prismWalls(battle)) daylightOn(battle, z); },
    at: (battle, p) => prismWalls(battle).find(z => z.cells.some(k => k.x === p.x && k.y === p.y)) || null
  };

  async function throughPrism(battle, owner, t, dc, zone) {
    battle.log(`${t.name} passes through the Prismatic Wall.`, { actor: t });
    for (const L of zone ? standing(zone) : LAYERS) {
      if (t.dead) return;
      const s = await battle.savingThrow(t, "dex", dc, { label: `Prismatic Wall (${L.colour})`, by: owner });
      if (L.type) {
        const roll = D().roll("12d6");
        const amount = battle.saveDamage(t, roll.total, s.success, true, "dex");
        if (amount > 0) await battle.dealDamage(t, amount, L.type, { attacker: owner, detail: `${L.colour} layer: ${roll.text}${amount !== roll.total ? " → halved" : ""}` });
      } else if (s.success) continue;

      else if (L.colour === "Indigo") {
        if (!R().hasEffect(t, "prismaticIndigo") && battle.addEffect(t, "restrained", { source: owner })) battle.addEffect(t, "prismaticIndigo", { source: owner, data: { dc, s: 0, f: 0, whileEffect: "restrained" } });
      }

      else if (!t.effects.some(x => x.key === "blinded" && x.sourceId === owner.id && x.data?.violet) && battle.addEffect(t, "blinded", { source: owner, data: { violet: true } })) {
        battle.addEffect(owner, "prismaticViolet", { source: t, data: { dc } });
      }
    }
  }

  const STRAIGHT = n => ({ id: "line", kind: "line", name: `Straight, up to ${n * 5} ft`, squares: n });

  const list = [
    {
      ...base({ name: "Silence", level: 2, concentration: true, text: "Concentration. For 10 minutes no sound can be made in or pass through a 20-foot-radius sphere within 120 ft. Creatures inside can't cast spells with a Verbal component (Counterspell included), and they're immune to Thunder damage. (Being Deafened inside isn't tracked.)" }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 120 }),
      tags: ["spell", "concentration", "zone"],
      summary: () => "20-ft sphere: no spells with Verbal components",
      async run(battle, actor, sel) {
        battle.startConcentration(actor, "Silence", []);
        battle.addZone({ owner: actor, name: "Silence", x: sel.point.x, y: sel.point.y, radius: 20, concentration: true, affectsAll: true, enter: false, endTurn: false, silence: true });
        battle.log(`${actor.name} casts Silence. Sound dies away.`, { actor });
      },

      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const hit = this.affected(battle, actor, sel);
        if (hit.includes(actor)) return 0;
        return sideValue(battle, actor, casters(battle, hit), () => 7);
      }
    },
    {
      ...base({ name: "Feather Fall", level: 1, cost: "reaction", text: "Reaction when you or a creature within 60 ft falls: up to five falling creatures within 60 ft descend slowly for 1 minute and take no damage from the fall." }),
      tags: ["spell", "reaction"],
      trigger: "creatureFalls",
      target: { type: "none" },
      summary: () => "Reaction · falling creatures land unharmed",
      relevant: (b, c, info) => !b.hostile(c, info.creature) && b.distance(c, info.creature) <= 60 && !R().hasEffect(info.creature, "featherFalling"),
      prompt: (b, c, info) => `${info.creature.name} is falling ${info.feet} ft. Cast Feather Fall?`,
      aiWants: (b, c, info) => info.feet >= 30 || info.creature.hp <= Math.floor(info.feet / 10) * 6,
      async react(battle, c, info) {
        battle.log(`${c.name} casts Feather Fall.`, { actor: c });
        const who = info.falling.filter((t, i, all) => all.indexOf(t) === i && !battle.hostile(c, t) && battle.distance(c, t) <= 60).slice(0, 5);
        for (const t of who) battle.addEffect(t, "featherFalling", { source: c });
      },
      async run() {}
    },
    buffSpell({
      name: "Spider Climb", level: 2, range: 5, effect: "spiderClimb", concentration: true, count: slot => slot - 1, value: 1,
      aiWhen: () => false,
      summary: "Climb walls and ceilings at normal Speed",
      text: "Concentration. Up to 1 hour, a willing creature you touch can move up, down and across walls and upside down along ceilings at its normal Speed, with its hands free. One more creature per slot level above 2. (Use the height buttons to climb; it stays where it is on a wall or the ceiling.)"
    }),
    {
      ...base({ name: "Antilife Shell", level: 5, concentration: true, text: "Concentration. A 10-foot emanation surrounds you for 1 hour. Creatures other than Undead and Constructs can't pass through it or reach through it with a melee attack (Reach weapons, ranged attacks and spells still work). If you move so that one of them would have to pass through it, the spell ends." }),
      tags: ["spell", "concentration"],
      target: { type: "self" },
      summary: () => "10-ft barrier against the living",
      async run(battle, actor) {
        battle.startConcentration(actor, "Antilife Shell", []);
        const blocked = c => c !== actor && !exempt(c);
        battle.addZone({
          owner: actor, follow: true, radius: 10, name: "Antilife Shell", concentration: true, affectsAll: true, enter: false, endTurn: false,
          blocksEntry: blocked, blocksExit: blocked,
          blocksAttack(b, attacker, target, opts) {
            if (opts.mode !== "melee" || !blocked(attacker) || (opts.source?.weapon?.reach || 5) > 5) return false;
            return b.inZone(this, attacker) !== b.inZone(this, target);
          },
          async ownerStep(b, zone, before) {
            const crossed = b.combatants.find(o => !o.dead && blocked(o) && (b.distance(before, o) <= zone.radius) !== b.inZone(zone, o));
            if (crossed) b.endConcentration(actor, `the shell pressed against ${crossed.name}`);
          }
        });
        battle.log(`${actor.name} casts Antilife Shell.`, { actor });
      },

      estimate(battle, actor) {
        if (actor.concentration) return 0;
        const brutes = battle.enemiesOf(actor).filter(e => R().isActive(e) && !exempt(e) && battle.distance(actor, e) <= 30 && battle.distance(actor, e) > 10
          && !e.actions.some(a => a.weapon && (a.weapon.range || (a.weapon.reach || 5) > 5)) && !casters(battle, [e]).length);
        return brutes.length * 5;
      }
    },
    {
      ...base({ name: "Globe of Invulnerability", level: 6, concentration: true, text: "Concentration. An immobile 10-foot emanation shimmers around you for 1 minute. Spells of level 5 or lower cast from outside it can't affect anything inside it (no damage, no harmful effects), even if cast with a higher slot. Spells cast inside it work normally. +1 spell level it stops per slot level above 6." }),
      tags: ["spell", "concentration"],
      target: { type: "self" },
      summary: () => "Spells of level 5 or lower can't get in",
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 6;
        battle.startConcentration(actor, "Globe of Invulnerability", []);
        battle.addZone({ owner: actor, x: actor.x, y: actor.y, z: actor.z || 0, radius: 10, name: "Globe of Invulnerability", concentration: true, affectsAll: true, enter: false, endTurn: false, globe: slot - 1 });
        battle.log(`${actor.name} casts Globe of Invulnerability.`, { actor });
      },
      estimate(battle, actor) {
        if (actor.concentration) return 0;
        return casters(battle, battle.enemiesOf(actor)).length * 6;
      }
    },
    {
      ...base({ name: "Plant Growth", level: 3, text: "Overgrowth: plants in a 100-foot radius within 150 ft become thick and tangled. Moving through the area costs 4 feet for every foot moved, until the plants are cut back (the rest of the fight). (Leaving parts of the area untouched isn't offered; the 8-hour Enrichment option has no arena effect.)" }),
      ...areaMethods({ shape: "sphere", radius: 100, range: 150 }),
      tags: ["spell", "zone"],
      summary: () => "100-ft radius of overgrowth: ×4 movement cost",
      async run(battle, actor, sel) {
        battle.addZone({ owner: actor, name: "Plant Growth", x: sel.point.x, y: sel.point.y, radius: 100, affectsAll: true, enter: false, endTurn: false, slows: 4, groundOnly: true });
        battle.log(`${actor.name} casts Plant Growth. Thick brush springs up.`, { actor });
      },

      estimate(battle, actor, sel) {
        const melee = c => !R().canFly(c) && !c.actions.some(a => a.weapon?.range) && !casters(battle, [c]).length;
        const hit = this.affected(battle, actor, sel).filter(t => R().isActive(t) && melee(t));
        if (hit.includes(actor)) return 0;
        return sideValue(battle, actor, hit.filter(t => battle.enemiesOf(t).every(o => battle.distance(o, t) > 15)), () => 4);
      }
    },
    {
      ...base({ name: "Reverse Gravity", level: 7, concentration: true, text: "Concentration. Gravity reverses in a 50-foot-radius, 100-foot-high cylinder within 100 ft. Creatures in it that aren't anchored fall upward to the top (taking falling damage if they hit a ceiling) and float there; one next to a wall can make a Dexterity save to grab hold. When the spell ends, they fall. (Creatures that can fly keep their height; creatures entering the area later aren't affected.)" }),
      ...areaMethods({ shape: "sphere", radius: 50, range: 100 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · everyone falls up`; },
      affected(battle, actor, sel) {
        return battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && (c.z || 0) <= 100 && battle.distance({ ...sel.point, z: 0, size: 1 }, { x: c.x, y: c.y, z: 0, size: c.size }) <= 50);
      },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc, links = [];
        battle.startConcentration(actor, "Reverse Gravity", []);
        battle.log(`${actor.name} casts Reverse Gravity.`, { actor });
        for (const t of this.affected(battle, actor, sel)) {
          if (R().canFly(t)) continue;
          if (battle.clingsAt(t, { x: t.x, y: t.y, z: 1 })) {
            const s = await battle.savingThrow(t, "dex", dc, { label: "Reverse Gravity", by: actor });
            if (s.success) { battle.log(`${t.name} grabs hold of the wall.`, { actor: t }); continue; }
          }
          const top = Math.min(100, battle.grid.maxZ(t.size)), rise = top - (t.z || 0);
          if (rise <= 0) continue;
          t.z = top;
          links.push({ target: t, effect: battle.addEffect(t, "reverseGravity", { source: actor }) });
          battle.log(`${t.name} falls upward ${rise} ft.`, { actor: t });

          const dice = Math.min(20, Math.floor(rise / 10));
          if (battle.grid.ceiling != null && dice > 0 && !R().hookSources(t).some(({ owner }) => owner.safeFall)) {
            const r = D().roll(`${dice}d6`);
            await battle.dealDamage(t, r.total, "bludgeoning", { source: { name: "Falling" }, detail: `Falling ${rise} ft into the ceiling: ${r.text}` });
          }
        }
        if (actor.concentration) actor.concentration.links.push(...links.filter(l => l.effect));
        battle.addZone({ owner: actor, name: "Reverse Gravity", x: sel.point.x, y: sel.point.y, radius: 50, concentration: true, affectsAll: true, enter: false, endTurn: false });
        battle.changed();
      },

      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const top = Math.min(100, battle.grid.maxZ(1));
        const hit = this.affected(battle, actor, sel).filter(t => R().isActive(t) && !R().canFly(t));
        if (hit.includes(actor)) return 0;
        return sideValue(battle, actor, hit, () => avg(`${Math.max(1, Math.floor(top / 10))}d6`) + 6);
      }
    },
    {
      ...base({ name: "Telekinesis", level: 5, concentration: true, text: "Concentration. For up to 10 minutes, as a Magic action (including when you cast it) you move a Huge or smaller creature within 60 ft: it makes a Strength save, or you move it up to 30 ft (you can lift it into the air) and it's Restrained until the end of your next turn. A lifted creature falls when that ends, unless you hold it again; switching to another creature lets the old one go. Later Magic actions can move an object instead: up to 30 ft if nobody holds it (a table, crate or barrel), out of a creature's grip on a failed Strength save (a weapon), or open or close a door. (The first use, on casting, is on a creature.)" }),
      tags: ["spell", "concentration"],
      target: { type: "creature", who: "any", range: 60 },
      validTarget: (b, a, t, from) => t === a ? "Not yourself" : inRange(b, a, t, 60, from),
      summary(actor) { return `DC ${this.casting(actor).dc} STR · move or lift 30 ft`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const e = battle.addEffect(actor, "telekinesis", { source: actor, data: { dc } });
        battle.startConcentration(actor, "Telekinesis", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Telekinesis.`, { actor });
        await telekinesisMove(battle, actor, sel.targets[0], dc);
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : tkValue(battle, actor, sel.targets[0], this.casting(actor).dc) * 2; }
    },
    {
      ...base({ name: "Earthquake", level: 8, concentration: true, text: "Concentration. The ground shakes in a 100-foot radius within 500 ft for 1 minute; it's Difficult Terrain. When you cast it and at the end of each of your turns, each creature on the ground there makes a Dexterity save; on a failure it falls Prone and its Concentration is broken. Structures in the area (doors and breakable walls) take 50 Bludgeoning damage each time; one that collapses makes creatures within half its height save (Dex) or take 12d6 Bludgeoning, fall Prone and be buried (DC 20 Strength (Athletics) action to dig out), half damage only on a success. Fissures: at the end of the turn you cast it, 1d6 fissures open where you choose (not under structures), each 1d10 × 10 ft deep and 10 ft wide, running straight across the area; a creature where one opens makes a Dexterity save or falls in (on a success it moves with the edge). Climbing out costs 1 extra foot per foot." }),
      ...areaMethods({ shape: "sphere", radius: 100, range: 500 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · Prone, lose Concentration`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        battle.log(`${actor.name} casts Earthquake.`, { actor });
        const e = battle.addEffect(actor, "earthquake", { source: actor, data: { dc, fissures: true } });
        battle.startConcentration(actor, "Earthquake", [{ target: actor, effect: e }]);
        const zone = battle.addZone({ owner: actor, name: "Earthquake", x: sel.point.x, y: sel.point.y, radius: 100, concentration: true, affectsAll: true, enter: false, endTurn: false, slows: true, groundOnly: true });
        e.data.zoneId = zone.id;
        await shake(battle, actor, zone, dc);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc;
        const hit = this.affected(battle, actor, sel).filter(t => R().isActive(t) && !Arena.Geometry.aloft(t));
        if (hit.includes(actor)) return 0;
        return sideValue(battle, actor, hit, t => battle.failChance(t, "dex", dc) * (4 + (t.concentration ? 10 : 0))) * 2;
      }
    },
    {
      ...base({ name: "Time Stop", level: 9, text: "You briefly stop time for everyone but yourself: you take 1d4 + 1 turns in a row, while nobody else can act or react. It ends early if anything you do (or an effect you create) affects another creature." }),
      tags: ["spell"],
      target: { type: "self" },
      summary: () => "Take 1d4 + 1 turns in a row",
      async run(battle, actor) {
        const n = D().roll("1d4").total + 1;
        battle.log(`${actor.name} casts Time Stop: ${n} turns in a row.`, { actor });
        battle.startTimeStop(actor, n);
      },

      estimate(battle, actor) {
        const left = Object.entries(actor.spellcasting?.slots || {}).filter(([l]) => Number(l) >= 3).reduce((n, [, s]) => n + s.left, 0);
        return left >= 3 ? 20 : 0;
      }
    },
    {
      ...base({ name: "Prismatic Wall", level: 9, text: "A shimmering wall of seven colours appears within 60 ft for 10 minutes: up to 90 ft long, or a globe 30 ft across. It blocks sight and stops ranged weapon attacks. If it would pass through a creature's space, the spell fails. An enemy that can see it and moves within 20 ft of it or starts its turn there makes a Constitution save or is Blinded for 1 minute. An enemy passing through it makes a Dexterity save for each layer: Red 12d6 Fire, Orange 12d6 Acid, Yellow 12d6 Lightning, Green 12d6 Poison, Blue 12d6 Cold (half on a success each), Indigo Restrained (a Constitution save at the end of each of its turns: three successes end it, three failures turn it to stone), Violet Blinded (a Wisdom save at the start of your next turn: a success ends it, a failure sends it to another plane). You and your allies pass through safely. (Destroying the layers one by one isn't simulated.)" }),
      ...Arena.Walls.wallArea({ range: 60, auto: 18, shapes: [STRAIGHT(18), { id: "globe", kind: "ring", name: "Globe, 30 ft across", radius: 15 }] }),
      tags: ["spell", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} · seven-layer wall`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const cells = Arena.Walls.placedCells(battle, actor, this, sel);
        const inWay = battle.combatants.find(c => !c.dead && cells.some(k => battle.covers(c, k.x, k.y)));
        if (inWay) { battle.log(`${actor.name}'s Prismatic Wall would pass through ${inWay.name}'s space, and the spell fails.`, { actor }); return; }
        battle.log(`${actor.name} casts Prismatic Wall.`, { actor });
        const wall = battle.addZone({
          owner: actor, name: "Prismatic Wall", cells, affectsAll: true, enter: true, endTurn: false, obscures: "heavy",
          async onHit(b, t, zone) { if (b.hostile(actor, t)) await throughPrism(b, actor, t, dc, zone); },

          blocksMissiles(opts) { const left = standing(wall).map(L => L.colour); return opts.magical ? left.includes("Orange") : left.includes("Red"); },
          blocksSpellsThrough: () => standing(wall).some(L => L.colour === "Indigo"),

          onDispel(b, by) { if (topLayer(wall)?.breaks === "dispel") { breakLayer(b, wall, by, HOW.dispel); return true; } b.log(`Dispel Magic can't touch the Prismatic Wall's ${topLayer(wall).colour.toLowerCase()} layer.`, { actor: by }); return true; },
          prism: { gone: [], obj: null }
        });

        wall.prism.obj = Arena.Objects.addSpellObject(battle, {
          name: "Prismatic Wall", cells, ac: 10, hp: 7, maxHp: 7, noHp: true, owner: actor.id,
          get text() { return `layers left: ${standing(wall).map(L => L.colour).join(", ")}; destroyed outer layer first`; },
          absorb: (b, o, parts, by) => prismDamage(b, wall, parts, by)
        });

        const near = [];
        for (let y = 0; y < battle.grid.height; y++) for (let x = 0; x < battle.grid.width; x++) if (cells.some(k => G().distanceFt({ x, y, size: 1 }, { x: k.x, y: k.y, size: 1 }) <= 20)) near.push({ x, y });
        battle.addZone({
          owner: actor, name: "Prismatic Wall (glare)", cells: near, affectsAll: true, enter: true, startTurn: true, endTurn: false, prismGlareOf: wall.id,
          noDispel: true,
          async onHit(b, t) {
            if (!b.hostile(actor, t) || t.effects.some(x => x.key === "blinded" && x.data?.glare) || Arena.Vision.isBlinded(t) || !cells.some(k => G().lineOfSight(b.grid, t, { x: k.x, y: k.y, z: 0, size: 1 }))) return;
            const s = await b.savingThrow(t, "con", dc, { label: "Prismatic Wall", by: actor, against: "blinded" });
            if (!s.success) b.addEffect(t, "blinded", { source: actor, ends: b.oneMinute(actor), data: { glare: true } });
          }
        });
      },

      estimate(battle, actor, sel, from = actor) {
        const cells = Arena.Walls.placedCells(battle, actor, this, sel, from);
        if (battle.combatants.some(c => !c.dead && cells.some(k => battle.covers(c, k.x, k.y)))) return 0;
        const dc = this.casting(actor).dc;
        const near = battle.enemiesOf(actor).filter(e => R().isActive(e) && cells.some(k => G().distanceFt(e, { x: k.x, y: k.y, size: 1 }) <= 20));
        return near.reduce((s, e) => s + battle.failChance(e, "con", dc) * 12, 0);
      }
    }
,
    {
      ...base({ name: "Etherealness", level: 7, text: "You step into the border regions of the Ethereal Plane for up to 8 hours. Creatures on the battlefield can't see, target or affect you, and you can't affect them (others in the Border Ethereal you can); you move through creatures. You return (free, on your turn) where you are, shunted to the nearest free space if it's occupied (2 Force damage per foot moved). With a higher slot, up to three willing creatures per slot level above 7th (you included) within 10 ft go with you, and come back when you do. (Moving through walls isn't simulated.)" }),
      tags: ["spell"],
      target: { type: "self" },
      summary: () => "Vanish to the Ethereal Plane",
      async run(battle, actor, sel) {
        battle.addEffect(actor, "etherealPlane", { source: actor });
        battle.log(`${actor.name} casts Etherealness and fades from sight.`, { actor });

        let room = 3 * Math.max(0, (sel.slotLevel || 7) - 7) - 1;
        while (room > 0) {
          const near = battle.alliesOf(actor).filter(o => o !== actor && R().isActive(o) && !R().hasEffect(o, "etherealPlane") && battle.distance(actor, o) <= 10);
          if (!near.length) break;
          const id = await battle.ask(actor, { title: "Etherealness", text: `Take another willing creature within 10 ft along (${room} more)?`, options: [...near.map(o => ({ id: o.id, label: o.name })), { id: "none", label: "No one else", primary: true }], ai: () => "none" });
          const o = near.find(x => x.id === id);
          if (!o) break;
          battle.addEffect(o, "etherealPlane", { source: actor, data: { with: actor.id } });
          battle.log(`${o.name} fades into the Ethereal Plane too.`, { actor });
          room--;
        }
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Antimagic Field", level: 8, concentration: true, text: "Concentration. A 10-foot emanation of antimagic surrounds you for up to 1 hour. No spells can be cast inside it (yours included), nor Magic actions or a magic item's own actions taken there, and spells cast from anywhere deal no damage to and put no harmful effects on creatures inside. Spells already on a creature are suppressed while it's inside (they don't work, but their time runs), lasting spell areas don't reach into it, magic items' properties don't work there, and nobody teleports into or out of it." }),
      tags: ["spell", "concentration"],
      target: { type: "self" },
      summary: () => "10-ft field: no spells in or out",
      async run(battle, actor) {
        battle.startConcentration(actor, "Antimagic Field", []);
        battle.addZone({ owner: actor, follow: true, radius: 10, name: "Antimagic Field", concentration: true, affectsAll: true, enter: false, endTurn: false, antimagic: true, noTeleportAcross: true, noPlanar: true });
        battle.log(`${actor.name} casts Antimagic Field.`, { actor });
      },

      estimate(battle, actor) {
        if (actor.concentration || !actor.actions.some(a => a.weapon)) return 0;
        return casters(battle, battle.enemiesOf(actor)).filter(e => battle.distance(actor, e) <= 30).length * 6;
      }
    },
    {
      ...base({ name: "Passwall", level: 5, text: "A passage 5 feet wide and up to 20 feet deep opens through a wall within 30 ft, for 1 hour (the rest of the fight). Click the wall square where it starts; it runs straight away from you." }),
      tags: ["spell"],
      target: { type: "point", range: 30 },
      validPoint(battle, actor, p) {

        const prism = Arena.PrismaticWall.at(battle, p);
        if (prism) return Arena.PrismaticWall.topLayer(prism)?.breaks !== "passwall" ? `Only the Prismatic Wall's green layer gives way to Passwall` : G().distanceFt(actor, { x: p.x, y: p.y, size: 1 }) <= 30 ? true : "Out of range";
        if (!battle.grid.isWall(p.x, p.y)) return "Pick a wall square";
        return G().distanceFt(actor, { x: p.x, y: p.y, size: 1 }) <= 30 ? true : "Out of range";
      },
      passage(battle, actor, p) {

        const far = { x: p.x + (p.x - actor.x) * 20, y: p.y + (p.y - actor.y) * 20 };
        const line = Arena.Walls.lineFrom(p, far, 4);
        return line.filter(c => battle.grid.inBounds(c.x, c.y) && battle.grid.isWall(c.x, c.y));
      },
      summary: () => "A 20-ft tunnel through a wall",
      async run(battle, actor, sel) {
        const prism = Arena.PrismaticWall.at(battle, sel.point);
        if (prism) { battle.log(`${actor.name} casts Passwall at the Prismatic Wall.`, { actor }); Arena.PrismaticWall.breakLayer(battle, prism, actor, "Passwall"); return; }
        const cells = this.passage(battle, actor, sel.point);
        for (const c of cells) battle.grid.tiles[c.y * battle.grid.width + c.x] = "floor";
        battle.changed();
        battle.log(`${actor.name} casts Passwall: a passage opens ${cells.length * 5} ft into the wall.`, { actor });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Storm of Vengeance", level: 9, concentration: true, text: "Concentration. A churning storm cloud spreads 300 feet from a point you can see. Each creature under it makes a Constitution save, taking 2d6 Thunder damage and being Deafened on a failure. At the start of each of your later turns: acid rain (4d6 Acid to everyone under it), then six bolts of lightning at creatures of your choice (Dexterity save, 10d6 Lightning, half on a success; enemies are picked), then hail (2d6 Bludgeoning), and from then on gusts and freezing rain (1d6 Cold to everyone under it each turn): Difficult Terrain, Heavily Obscured, and no ranged weapon attacks." }),
      ...areaMethods({ shape: "sphere", radius: 300, range: 1000 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} CON · a storm over everything`; },
      affected(battle, actor, sel) {
        return battle.combatants.filter(t => !t.dead && !R().isRemoved(t) && battle.distance({ ...sel.point, z: 0, size: 1 }, { x: t.x, y: t.y, z: 0, size: t.size }) <= 300);
      },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        battle.log(`${actor.name} casts Storm of Vengeance. Thunder booms from a churning cloud.`, { actor });
        const e = battle.addEffect(actor, "stormOfVengeance", { source: actor, data: { dc, round: 1 } });
        battle.startConcentration(actor, "Storm of Vengeance", [{ target: actor, effect: e }]);
        const zone = battle.addZone({ owner: actor, name: "Storm of Vengeance", x: sel.point.x, y: sel.point.y, radius: 300, concentration: true, affectsAll: true, enter: false, endTurn: false });
        e.data.zoneId = zone.id;
        const roll = D().roll("2d6");
        for (const t of this.affected(battle, actor, sel)) {
          const s = await battle.savingThrow(t, "con", dc, { label: "Storm of Vengeance", by: actor });
          if (s.success) continue;
          await battle.dealDamage(t, roll.total, "thunder", { attacker: actor, detail: `Thunder: ${roll.text}` });
          if (!t.dead) battle.addEffect(t, "deafened", { source: actor });
        }
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const hit = this.affected(battle, actor, sel).filter(t => R().isActive(t));
        return sideValue(battle, actor, hit, () => 28);
      }
    },
    {
      ...base({ name: "Tsunami", level: 8, concentration: true, text: "Concentration, up to 6 rounds. A wall of water up to 300 ft long, 300 ft high and 50 ft thick rises where you choose (you place its near face; it's 50 ft deep, away from you). Each creature in it makes a Strength save: 6d10 Bludgeoning damage, half on a success. At the start of each of your turns the wall rolls 50 ft farther from you, carrying the creatures in it, and each Huge or smaller creature in it makes a Strength save or takes 5d10 Bludgeoning damage; after each such turn it's 50 ft lower and its damage drops by 1d10, and at 0 ft it's gone. A creature in the wall has to pass a Strength (Athletics) check against your spell save DC at the start of its turn to move at all. Creatures above its top are untouched." }),
      ...Arena.Walls.wallArea({ range: 5280, auto: 60, shapes: [STRAIGHT(60), { id: "path", kind: "path", name: "Any shape, up to 300 ft", squares: 60 }] }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} STR · 6d10, then rolls on`; },
      affected(battle, actor, sel, from = actor) {
        const face = Arena.Walls.placedCells(battle, actor, this, sel, from);
        if (!face.length) return [];
        const z = { cells: waveBand(battle, face, waveDir(from, face)) };
        return battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && !c.template?.illusory && z.cells.some(k => battle.covers(c, k.x, k.y)));
      },
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Tsunami");
        const dc = this.casting(actor).dc;
        const face = Arena.Walls.placedCells(battle, actor, this, sel);
        const dir = waveDir(actor, face);
        const cells = waveBand(battle, face, dir);
        battle.log(`${actor.name} casts Tsunami: a wall of water rises.`, { actor });
        const roll = D().roll("6d10");
        for (const t of this.affected(battle, actor, sel)) {
          const s = await battle.savingThrow(t, "str", dc, { label: "Tsunami", by: actor });
          const amount = battle.saveDamage(t, roll.total, s.success, true, "str");
          if (amount > 0) await battle.dealDamage(t, amount, "bludgeoning", { attacker: actor, source: this, detail: `Tsunami: ${roll.text}${amount !== roll.total ? " → halved" : ""}` });
        }
        const e = battle.addEffect(actor, "tsunami", { source: actor, data: { dc, dir, height: 300, dice: 5, armed: false } });
        const zone = battle.addZone({
          owner: actor, name: "Tsunami", cells, concentration: true, affectsAll: true, enter: false, endTurn: false, startTurn: true,

          async onHit(b, t) {
            if ((t.z || 0) >= (e.data.height || 0) || R().sizeRank(t) > 4 || t.template?.illusory) return;
            const r = await b.abilityCheck(t, "str", dc, { skill: "athletics", label: "Swim in the tsunami" });
            if (!r.success) b.addEffect(t, "tsunamiHeld", { source: actor, ends: { id: t.id, at: "end" } });
          }
        });
        e.data.zoneId = zone.id;
        battle.startConcentration(actor, "Tsunami", [{ target: actor, effect: e }]);
      },
      estimate(battle, actor, sel, from = actor) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc;
        return sideValue(battle, actor, this.affected(battle, actor, sel, from).filter(t => R().isActive(t)), t => 33 * (0.5 + battle.failChance(t, "str", dc) / 2) + 15 * battle.failChance(t, "str", dc));
      }
    }
  ];
  Arena.Spells.add(list);
})();
