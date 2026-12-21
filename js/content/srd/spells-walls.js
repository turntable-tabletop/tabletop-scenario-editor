/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry;
  const { base, inRange, areaMethods } = Arena.Spells.builders;
  const avg = expr => Arena.Dice.average(expr);
  const sameCell = (a, b) => a.x === b.x && a.y === b.y;
  const has = (cells, c) => cells.some(k => sameCell(k, c));

  function lineFrom(a, b, n) {
    const ca = G().cellCenter(a.x, a.y), cb = G().cellCenter(b.x, b.y);
    const steps = Math.max(1, Math.round(G().distanceFt({ x: a.x, y: a.y, size: 1 }, { x: b.x, y: b.y, size: 1 }) / 5));
    const out = [];
    for (let i = 0; i <= steps && out.length < n; i++) {
      const c = G().cellAt(ca.x + (cb.x - ca.x) * i / steps, ca.y + (cb.y - ca.y) * i / steps);
      if (!has(out, c)) out.push(c);
    }
    return out;
  }

  const ringAround = (c, radiusFt) => G().ring(c.x, c.y, Math.max(1, Math.round(radiusFt / 5)));
  const touching = (a, b) => G().neighbors(a.x, a.y).some(n => sameCell(n, b));

  function orientation(from, point) {
    const dx = point.x - from.x, dy = point.y - from.y;
    const alongY = Math.abs(dx) >= Math.abs(dy);
    return { alongY, away: alongY ? Math.sign(dx) || 1 : Math.sign(dy) || 1 };
  }

  function autoCells(battle, from, point, squares) {
    const { alongY } = orientation(from, point);
    const half = Math.floor((squares - 1) / 2), out = [];
    for (let i = -half; i < squares - half; i++) {
      const x = alongY ? point.x : point.x + i, y = alongY ? point.y + i : point.y;
      if (battle.grid.inBounds(x, y) && !battle.grid.isWall(x, y) && !battle.grid.isForce(x, y)) out.push({ x, y });
    }
    return out;
  }

  function squareOk(battle, actor, action, cell, first = false) {
    const g = battle.grid;
    if (!g.inBounds(cell.x, cell.y)) return "Off the map";
    if (g.isWall(cell.x, cell.y) || g.isForce(cell.x, cell.y)) return "That's already a wall";
    const spot = { x: cell.x, y: cell.y, z: 0, size: 1 };
    if (first) return inRange(battle, actor, { ...spot, effectLine: true }, action.wall.range);
    return G().distanceFt(actor, spot) <= action.wall.range ? true : "Out of range";
  }

  function placement(battle, actor, action, st, hover) {
    const shape = action.wall.shapes.find(s => s.id === st.shape) || action.wall.shapes[0];
    const bad = list => list.map(c => squareOk(battle, actor, action, c)).find(v => v !== true);
    if (shape.kind === "ring") {
      if (!hover) return { cells: [] };
      const cells = ringAround(hover, shape.radius).filter(c => battle.grid.inBounds(c.x, c.y) && !battle.grid.isWall(c.x, c.y) && !battle.grid.isForce(c.x, c.y));
      const err = squareOk(battle, actor, action, hover, true);
      return { cells, center: hover, done: true, error: err === true ? null : err };
    }
    if (shape.kind === "line") {
      if (!st.anchor) return { cells: hover ? [hover] : [], error: hover ? squareOk(battle, actor, action, hover, true) : null };
      const cells = hover ? lineFrom(st.anchor, hover, shape.squares) : [st.anchor];
      return { cells, done: !!hover, error: bad(cells) };
    }

    const cells = [...st.cells];
    let error = null;
    if (hover && !has(cells, hover)) {
      error = squareOk(battle, actor, action, hover, !cells.length);
      if (error === true) error = cells.length >= shape.squares ? `That's all ${shape.squares} squares`
        : !cells.length || (shape.kind === "path" ? touching(cells[cells.length - 1], hover) : cells.some(c => touching(c, hover))) ? null
        : shape.kind === "path" ? "The path must continue from its last square" : "Each panel must touch the wall so far";
      if (!error) cells.push(hover);
    }
    return { cells, done: false, error };
  }

  function checkPlaced(battle, actor, action, w) {
    const shape = action.wall.shapes.find(s => s.id === w.shape);
    if (!shape || !w.cells?.length) return null;
    if (shape.kind === "ring" ? !w.center || squareOk(battle, actor, action, w.center, true) !== true || w.cells.some(c => !battle.grid.inBounds(c.x, c.y))
      : w.cells.some((c, i) => squareOk(battle, actor, action, c, i === 0) !== true)) return null;
    if (shape.kind !== "ring" && w.cells.length > shape.squares) return null;
    return { shape, cells: w.cells, center: w.center, side: w.side };
  }

  function placedCells(battle, actor, action, sel, from = actor) {
    const p = sel.wall && checkPlaced(battle, actor, action, sel.wall);
    if (p) return p.cells;
    return sel.point ? autoCells(battle, from, sel.point, action.wall.auto) : [];
  }

  function hotSide(battle, actor, action, sel, cells) {
    const p = sel.wall && checkPlaced(battle, actor, action, sel.wall);
    const side = p?.side || (p?.shape.kind === "ring" ? "inside" : "far");
    const out = [], g = battle.grid;
    const seen = new Set(cells.map(c => G().key(c.x, c.y)));
    for (const w of cells) for (let r = 1; r <= 2; r++) for (const c of G().ring(w.x, w.y, r)) {
      const k = G().key(c.x, c.y);
      if (seen.has(k) || !g.inBounds(c.x, c.y) || g.isWall(c.x, c.y)) continue;
      let ok;
      if (p?.shape.kind === "ring") {
        const d = G().cellSteps(c.x, c.y, p.center.x, p.center.y), rr = Math.round(p.shape.radius / 5);
        ok = side === "inside" ? d < rr : d > rr && d <= rr + 2;
      } else {

        const near = cells.reduce((b, k2) => G().cellSteps(c.x, c.y, k2.x, k2.y) < G().cellSteps(c.x, c.y, b.x, b.y) ? k2 : b, cells[0]);
        const dc = G().distanceFt(actor, { x: c.x, y: c.y, size: 1 }), dw = G().distanceFt(actor, { x: near.x, y: near.y, size: 1 });
        ok = side === "far" ? dc > dw : dc < dw;
      }
      if (ok) { seen.add(k); out.push(c); }
    }
    return out;
  }

  function wallArea(o) {
    return {
      target: { type: "square", size: 5, range: o.range },
      wall: { range: o.range, auto: o.auto, shapes: o.shapes, sides: o.sides || null },
      areaCells(battle, actor, point, from = actor) { return autoCells(battle, from, point, o.auto); },
      validPoint(battle, actor, point, from = actor) {
        if (battle.grid.isWall(point.x, point.y) || battle.grid.isForce(point.x, point.y)) return "That's a wall";
        return inRange(battle, actor, { x: point.x, y: point.y, z: 0, size: 1 }, o.range, from);
      },
      saveOrigin(battle, actor, sel) { const c = sel.point || sel.wall?.cells?.[0]; return { x: c.x, y: c.y, z: 0, point: true }; },
      affected(battle, actor, sel, from = actor) {
        const cells = placedCells(battle, actor, this, sel, from);
        return battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && cells.some(k => battle.covers(c, k.x, k.y)));
      }
    };
  }

  async function caughtSave(battle, actor, spell, sel, { ability, damage, type, half = true, label }) {
    const dc = spell.casting(actor).dc, roll = D().roll(damage);
    for (const t of spell.affected(battle, actor, sel)) {
      const s = await battle.savingThrow(t, ability, dc, { label: label || spell.name, by: actor, origin: spell.saveOrigin(battle, actor, sel) });
      const amount = battle.saveDamage(t, roll.total, s.success, half, ability);
      if (amount > 0) await battle.dealDamage(t, amount, type, { attacker: actor, source: spell, detail: `${label || spell.name}: ${roll.text}${amount !== roll.total ? " → halved" : ""}` });
    }
  }

  function shoveOut(battle, name) {
    for (const c of battle.combatants) {
      if (c.dead || battle.canStandAt(c, c.x, c.y)) continue;
      const spot = battle.nearestFreeSquare(c);
      if (!spot) continue;
      c.x = spot.x; c.y = spot.y;
      battle.log(`${c.name} is pushed out of the way of the ${name}.`, { actor: c });
    }
  }

  function raiseWall(battle, actor, cells, name, force = false) {
    const g = battle.grid, tiles = [], forced = [];
    let zoneId = null;
    if (force) {
      g.force = g.force || new Set();
      for (const k of cells) { const i = k.y * g.width + k.x; if (!g.force.has(i)) { g.force.add(i); forced.push(i); } }
      zoneId = battle.addZone({ owner: actor, name, cells, affectsAll: true, enter: false, endTurn: false, forceWall: true }).id;
    } else {
      for (const k of cells) {
        const i = k.y * g.width + k.x;
        if (g.tiles[i] === "wall") continue;
        tiles.push({ i, old: g.tiles[i] });
        g.tiles[i] = "wall";
      }
    }
    shoveOut(battle, name);
    battle.changed();
    return battle.addEffect(actor, "wallRaised", { source: actor, data: { name, tiles, forced, zoneId, objects: [] } });
  }

  function breakableSections(battle, actor, e, o) {
    const g = battle.grid, tiles = e.data.tiles;
    for (let n = 0; n * o.per < tiles.length; n++) {
      const part = tiles.slice(n * o.per, (n + 1) * o.per);
      const cells = part.map(t => ({ x: t.i % g.width, y: Math.floor(t.i / g.width) }));
      const obj = Arena.Objects.addSpellObject(battle, {
        name: `${e.data.name} (section)`, cells, ac: o.ac, hp: o.hp, maxHp: o.hp, immune: o.immune, vulnerable: o.vulnerable, solid: true,
        text: o.text, owner: actor.id,
        onBreak(b) {
          for (const t of part) if (g.tiles[t.i] === "wall") g.tiles[t.i] = t.old;
          e.data.objects = e.data.objects.filter(x => x !== obj);
          b.changed();
          o.onBreak?.(b, cells);
        }
      });
      e.data.objects.push(obj);
    }
  }

  const sideValue = (battle, actor, list, per) => list.reduce((s, t) => s + (battle.hostile(actor, t) ? per(t) : -per(t) * 1.5), 0);

  Arena.Walls = { lineFrom, ringAround, placement, checkPlaced, placedCells, hotSide, autoCells, wallArea };

  Arena.Effects.add({
    wallRaised: {
      name: "Holding up a wall", tone: "good", label: e => `Maintaining ${e.data.name}`,
      text: "A wall you made stands while you concentrate.",
      onRemove(battle, c, e) {
        for (const t of e.data.tiles) battle.grid.tiles[t.i] = t.old;
        for (const o of e.data.objects || []) Arena.Objects.removeSpellObject(battle, o);
        for (const i of e.data.forced || []) battle.grid.force?.delete(i);
        if (e.data.zoneId !== null && e.data.zoneId !== undefined) { const z = battle.zones.find(x => x.id === e.data.zoneId); if (z) battle.removeZone(z); }
        battle.changed();
        battle.log(`The ${e.data.name} disappears.`, {});
      }
    },
    resilientSphere: {
      name: "Resilient Sphere", tone: "bad", sealed: true,

      speedZero: c => !c._rollingSphere,
      text: "Sealed in a sphere of force: nothing (attacks, damage) gets in or out. It can't move, but an action pushes against the walls to roll the sphere up to half its Speed. A Strength check can't break it; Disintegrate would.",
      grantsActions: (e, c) => [{
        id: "roll-sphere", name: "Roll the Sphere", cost: "action", tags: ["feature"], target: { type: "none" },
        text: "Push against the sphere's walls: roll it up to half your Speed.",
        usable(battle, actor) {
          actor._rollingSphere = true;
          const feet = Math.floor(R().speed(actor) / 2 / 5) * 5;
          actor._rollingSphere = false;
          return feet >= 5 ? true : "Too slow to roll it";
        },
        async run(battle, actor) {
          actor._rollingSphere = true;
          try {
            const feet = Math.floor(R().speed(actor) / 2 / 5) * 5;
            await battle.reactionMove(actor, feet, { title: "Roll the Sphere", text: `Roll the sphere up to ${feet} ft.` });
          } finally { actor._rollingSphere = false; }
        },
        estimate: () => 0
      }]
    },
    gustingWind: {
      name: "Gust of Wind", tone: "good",
      text: "A strong wind blows from you: each turn you can use a Bonus Action to send it in a new direction.",
      grantsActions: (e, c) => [{
        ...areaMethods({ shape: "line", size: 60 }),
        id: "gust-again", name: "Gust of Wind: blow again", cost: "bonus", tags: ["spell-rider"],
        text: "Bonus Action: the wind blasts along a new 60-foot line; each creature in it makes a Strength save or is pushed 15 ft away from you.",
        async run(battle, actor, sel) { await gust(battle, actor, this, sel, e.data.dc); },
        estimate(battle, actor, sel) { return this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 2 * battle.failChance(t, "str", e.data.dc) : -2), 0); }
      }]
    }
  });

  async function gust(battle, actor, area, sel, dc) {
    battle.log(`A gust of wind roars away from ${actor.name}.`, { actor });
    const targets = area.affected(battle, actor, sel);
    gustZone(battle, actor, area, sel, dc);

    Arena.PrismaticWall?.blow(battle, area.areaCells(battle, actor, sel.point), actor);
    for (const t of targets) {
      const s = await battle.savingThrow(t, "str", dc, { label: "Gust of Wind", by: actor });
      if (!s.success) await battle.push(actor, t, 15);
    }
  }

  function gustZone(battle, actor, area, sel, dc) {
    for (const z of battle.zones.filter(z => z.gustOf === actor.id)) battle.removeZone(z);
    const off = { dx: sel.point.x - actor.x, dy: sel.point.y - actor.y };
    battle.addZone({
      owner: actor, name: "Gust of Wind", gustOf: actor.id, cells: area.areaCells(battle, actor, sel.point), off,
      concentration: true, affectsAll: true, enter: false, startTurn: false, endTurn: true, towardOwner: true,
      async onHit(b, c, z) {
        const o = b.byId(z.ownerId);
        if (!o || c === o) return;
        const s = await b.savingThrow(c, "str", dc, { label: "Gust of Wind", by: o });
        if (!s.success) await b.push(o, c, 15);
      },
      retrace(b, z, o) { z.cells = area.areaCells(b, o, { x: o.x + z.off.dx, y: o.y + z.off.dy }); b.changed(); }
    });
  }

  function areaWall(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: true, text: o.text }),
      ...wallArea(o),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} ${o.ability.toUpperCase()} · ${o.summary}`; },
      async run(battle, actor, sel) {
        battle.endConcentration(actor, `switching to ${o.name}`);
        const up = Math.max(0, (sel.slotLevel || o.level) - o.level);
        const dmg = `${o.dice + up * (o.perLevel ?? 1)}d${o.die}`;
        const dc = this.casting(actor).dc;
        const cells = placedCells(battle, actor, this, sel);
        battle.log(`${actor.name} casts ${o.name}.`, { actor });
        if (o.onCast !== false) await caughtSave(battle, actor, this, sel, { ability: o.ability, damage: dmg, type: o.castType || o.type, half: true });
        battle.addZone({
          owner: actor, name: o.name, cells, concentration: true, affectsAll: true, enter: o.enter !== false, endTurn: true,
          damage: o.zoneDamage === false ? undefined : dmg, type: o.type, save: o.zoneSave ? { ability: o.ability, dc } : null, half: !!o.zoneSave,
          obscures: o.opaque ? "heavy" : undefined, slows: o.slows, blocksMissiles: o.blocksMissiles, cover: o.cover, blocksPassing: o.blocksPassing
        });

        if (o.sides) battle.addZone({ owner: actor, name: `${o.name} (heat)`, cells: hotSide(battle, actor, this, sel, cells), concentration: true, affectsAll: true, enter: false, endTurn: true, damage: dmg, type: o.type });
        battle.startConcentration(actor, o.name, []);
      },
      estimate(battle, actor, sel, from = actor) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc, d = avg(`${o.dice}d${o.die}`);
        const now = o.onCast === false ? 0 : sideValue(battle, actor, this.affected(battle, actor, sel, from), t => d * (0.5 + battle.failChance(t, o.ability, dc) / 2));

        const cells = placedCells(battle, actor, this, sel, from);
        const near = battle.combatants.filter(c => R().isActive(c) && cells.some(k => G().distanceFt(c, { x: k.x, y: k.y, size: 1 }) <= (o.sides ? 10 : 5)));
        return now + sideValue(battle, actor, near, () => d * 0.4) + (o.extraValue ? o.extraValue(battle, actor) : 0);
      }
    };
  }

  function solidWall(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: true, text: o.text }),
      ...wallArea({ range: 120, auto: 20, shapes: o.shapes }),
      sections: o.sections,
      tags: ["spell", "concentration", "wall"],
      summary: () => o.summary,
      async run(battle, actor, sel) {
        battle.endConcentration(actor, `switching to ${o.name}`);
        const cells = placedCells(battle, actor, this, sel);
        battle.log(`${actor.name} casts ${o.name}.`, { actor });
        if (o.damage) {
          const up = Math.max(0, (sel.slotLevel || o.level) - o.level);
          await caughtSave(battle, actor, this, sel, { ability: "dex", damage: `${o.damage.dice + up * 2}d${o.damage.die}`, type: o.damage.type });
        }
        const e = raiseWall(battle, actor, cells, o.name, !!o.force);
        if (o.sections) breakableSections(battle, actor, e, o.sections(battle, actor, this, sel));
        battle.startConcentration(actor, o.name, [{ target: actor, effect: e }]);
      },

      estimate(battle, actor, sel, from = actor) {
        if (actor.concentration || !o.damage) return 0;
        const dc = this.casting(actor).dc, d = avg(`${o.damage.dice}d${o.damage.die}`);
        return sideValue(battle, actor, this.affected(battle, actor, sel, from), t => d * (0.5 + battle.failChance(t, "dex", dc) / 2));
      }
    };
  }

  const PANELS = { id: "panels", kind: "panels", name: "Ten 10-ft panels, each touching another", squares: 20 };
  const DOME = { id: "dome", kind: "ring", name: "Dome or globe, 10-ft radius", radius: 10 };
  const SMALL_DOME = { id: "dome5", kind: "ring", name: "Dome or globe, 5-ft radius", radius: 5 };
  const STRAIGHT = n => ({ id: "line", kind: "line", name: `Straight, up to ${n * 5} ft`, squares: n });
  const PATH = n => ({ id: "path", kind: "path", name: `Any shape, up to ${n * 5} ft`, squares: n });
  const RING = (ft) => ({ id: "ring", kind: "ring", name: `Ring, ${ft} ft across`, radius: ft / 2 });

  const list = [
    areaWall({
      name: "Wall of Fire", level: 4, auto: 12, range: 120, ability: "dex", dice: 5, die: 8, type: "fire", opaque: true, sides: true,
      shapes: [STRAIGHT(12), PATH(12), RING(20)],
      summary: "an opaque wall of flame, 5d8 Fire",
      text: "Concentration. A wall of fire up to 60 ft long, 20 ft high and 1 ft thick, or a ring up to 20 ft across, appears within 120 ft; it blocks sight. You place it square by square and choose which side burns (inside or outside for a ring). Creatures in its area make a Dexterity save, taking 5d8 Fire damage (half on a success). A creature that ends its turn within 10 ft of the burning side, or enters the wall or ends its turn inside it, takes 5d8 Fire damage. +1d8 per slot level above 4."
    }),
    areaWall({
      name: "Wall of Thorns", level: 6, auto: 12, range: 120, ability: "dex", dice: 7, die: 8, type: "slashing", castType: "piercing", opaque: true, slows: 4, zoneSave: true,
      shapes: [STRAIGHT(12), PATH(12), RING(20)],
      summary: "a wall of thorns, 7d8 Piercing",
      text: "Concentration. A wall of tangled brush up to 60 ft long, 10 ft high and 5 ft thick, or a circle 20 ft across, appears within 120 ft; it blocks sight. Creatures in its area make a Dexterity save, taking 7d8 Piercing damage (half on a success). Moving through it costs 4 feet for every foot, and a creature that enters it for the first time on a turn or ends its turn there makes a Dexterity save, taking 7d8 Slashing damage (half on a success). +1d8 per slot level above 6 (both damages)."
    }),
    areaWall({
      name: "Blade Barrier", level: 6, auto: 20, range: 90, ability: "dex", dice: 6, die: 10, type: "force", slows: true, zoneSave: true, cover: 5,
      shapes: [STRAIGHT(20), RING(60)],
      summary: "a wall of whirling blades, 6d10 Force",
      text: "Concentration. A straight wall of whirling blades up to 100 ft long, 20 ft high and 5 ft thick, or a ring up to 60 ft across, appears within 90 ft. It gives Three-Quarters Cover to what's behind it, and it is Difficult Terrain. Each creature in its space when it appears makes a Dexterity save, taking 6d10 Force damage (half on a success), and so does a creature that enters it or ends its turn there, at most once per turn."
    }),
    areaWall({
      name: "Wind Wall", level: 3, auto: 10, range: 120, ability: "str", dice: 4, die: 8, type: "bludgeoning", zoneDamage: false, enter: false, blocksMissiles: true,

      blocksPassing: (c, cell) => R().hasEffect(c, "gaseous") || (R().sizeRank(c) <= 1 && R().flySpeed(c) > 0 && (G().aloft({ x: cell.x, y: cell.y, z: cell.z || 0, size: c.size }) || R().walkSpeed(c) === 0)),
      shapes: [PATH(10), STRAIGHT(10)],
      summary: "a wall of wind that stops arrows, 4d8 Bludgeoning",
      text: "Concentration. A wall of strong wind up to 50 ft long, 15 ft high and 1 ft thick rises within 120 ft, in any shape as long as it makes one continuous path along the ground. Creatures in its area make a Strength save, taking 4d8 Bludgeoning damage (half on a success). Arrows, bolts and other ordinary missiles shot through it are blown away. Small or smaller flying creatures and creatures in Gaseous Form can't pass through it. (The wind keeping fog and gases at bay isn't simulated.)",

      extraValue: (battle, actor) => battle.enemiesOf(actor).filter(e => R().isActive(e) && e.actions.some(a => a.weapon && (a.weapon.range || a.tags?.includes("ranged")))).length * 6
    }),
    solidWall({
      name: "Wall of Stone", level: 5, summary: "a stone wall of ten 10-ft panels",
      shapes: [PANELS, { id: "thin", kind: "panels", name: "Ten 10 × 20-ft panels, 3 inches thick", squares: 40 }],

      sections(battle, actor, action, sel) {
        const thin = sel.wall?.shape === "thin";
        return { per: thin ? 4 : 2, ac: 15, hp: thin ? 90 : 180, immune: ["poison", "psychic"], text: `a stone panel (${thin ? "3" : "6"} inches thick)` };
      },
      text: "Concentration. A nonmagical wall of solid stone appears within 120 ft: ten 10-foot panels, 6 inches thick, each touching at least one other (or ten 10 × 20-ft panels, 3 inches thick). You place it square by square, so it can bend, close off a corridor or box someone in. Creatures in the way are pushed aside. It blocks movement, sight and attacks while the spell lasts. Each panel is an object you can attack or catch in an area: AC 15, 180 Hit Points (90 for the thin panels), Immunity to Poison and Psychic damage; at 0 HP it's gone. (Bridges and ramps aren't drawn, and the wall doesn't become permanent.)"
    }),
    solidWall({
      name: "Wall of Ice", level: 6, summary: "an ice wall or dome, 10d6 Cold", damage: { dice: 10, die: 6, type: "cold" },
      shapes: [PANELS, DOME, SMALL_DOME],

      sections(battle, actor, action, sel) {
        const up = Math.max(0, (sel.slotLevel || 6) - 6), dc = action.casting(actor).dc;
        return {
          per: 2, ac: 12, hp: 30, immune: ["cold", "poison", "psychic"], vulnerable: ["fire"], text: "a 10-foot section of ice",
          onBreak(b, cells) {
            b.addZone({
              owner: actor, name: "Frigid air", cells, concentration: true, affectsAll: true, enter: true, endTurn: false,
              damage: `${5 + up}d6`, type: "cold", save: { ability: "con", dc }, half: true
            });
            b.log("A sheet of frigid air hangs where the ice was.", {});
          }
        };
      },
      text: "Concentration. A wall of ice appears within 120 ft: a dome or globe up to 10 ft in radius, or ten 10-foot panels 1 ft thick, each touching another. Creatures in its area are pushed aside and make a Dexterity save, taking 10d6 Cold damage (half on a success). Each 10-foot section (two squares) is an object you can attack or catch in an area: AC 12, 30 Hit Points, Immunity to Cold, Poison and Psychic damage, Vulnerability to Fire damage. A destroyed section leaves a sheet of frigid air: a creature moving through it for the first time on a turn makes a Constitution save, taking 5d6 Cold damage (half on a success). +2d6 (and +1d6 for the frigid air) per slot level above 6."
    }),
    solidWall({
      name: "Wall of Force", level: 5, summary: "an invisible wall nothing gets through", force: true,
      shapes: [PANELS, DOME, SMALL_DOME],
      text: "Concentration. An invisible wall of force appears within 120 ft: a dome or globe up to 10 ft in radius, or ten 10-foot panels, each touching another. Creatures in the way are pushed aside. You can see through it, but nothing passes it: no movement, no attack, no spell or area, and nothing can be targeted through it (it gives Total Cover). Teleporting to a spot you can see on the other side still works. It can't be damaged or dispelled."
    }),
    {
      ...base({ name: "Gust of Wind", level: 2, concentration: true, text: "Concentration. A line of strong wind 60 ft long blasts from you (it moves with you). Each creature in it makes a Strength save or is pushed 15 ft away from you, and so does a creature that ends its turn in it. Moving closer to you inside the line costs 2 feet for every foot. On each of your later turns you can use a Bonus Action to send the wind in a new direction. (The wind dispersing gas isn't simulated.)" }),
      ...areaMethods({ shape: "line", size: 60 }),
      tags: ["spell", "concentration"],
      summary(actor) { return `DC ${this.casting(actor).dc} STR · push 15 ft`; },
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Gust of Wind");
        const dc = this.casting(actor).dc;
        battle.startConcentration(actor, "Gust of Wind", []);
        const e = battle.addEffect(actor, "gustingWind", { source: actor, data: { dc } });
        if (e) actor.concentration.links.push({ target: actor, effect: e });
        await gust(battle, actor, this, sel, dc);
      },

      estimate(battle, actor, sel, from = actor) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc;
        return this.affected(battle, actor, sel, from).reduce((s, t) => s + (battle.hostile(actor, t) ? (battle.distance(from, t) <= 10 ? 4 : 1.5) * battle.failChance(t, "str", dc) : -2), 0);
      }
    },
    {
      ...base({ name: "Resilient Sphere", level: 4, concentration: true, text: "Concentration. A creature (Large or smaller) within 30 ft is sealed in a sphere of force for 1 minute: an unwilling creature makes a Dexterity save to avoid it. Nothing can pass into or out of the sphere, so attacks and damage don't reach the creature and it can't hurt anyone outside. The creature inside can take an action to roll the sphere up to half its Speed. (Others picking up and carrying the sphere isn't simulated.)" }),
      range: 30,
      target: { type: "creature", who: "any", range: 30 },
      tags: ["spell", "concentration", "control"],
      validTarget: (b, a, t, from = a) => (t.size || 1) > 2 ? "Too large" : inRange(b, a, t, 30, from),
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · seal a creature away`; },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.endConcentration(actor, "switching to Resilient Sphere");
        battle.log(`${actor.name} casts Resilient Sphere on ${t.name}.`, { actor });
        if (battle.hostile(actor, t)) {
          const s = await battle.savingThrow(t, "dex", this.casting(actor).dc, { label: "Resilient Sphere", by: actor });
          if (s.success) return;
        }
        const e = battle.addEffect(t, "resilientSphere", { source: actor });
        battle.log(`A shimmering sphere closes around ${t.name}.`, { actor });
        battle.startConcentration(actor, "Resilient Sphere", [{ target: t, effect: e }]);
      },

      estimate(battle, actor, sel) {
        const t = sel.targets?.[0];
        if (!t || actor.concentration || R().hasEffect(t, "resilientSphere")) return 0;
        if (!battle.hostile(actor, t)) return t.hp <= 0 || (R().isBloodied(t) && battle.enemiesOf(actor).some(e => R().isActive(e) && battle.distance(e, t) <= 10)) ? 8 : 0;
        const others = battle.enemiesOf(actor).filter(e => R().isActive(e) && e !== t).length;
        return others || battle.alliesOf(actor, true).length > 1 ? battle.failChance(t, "dex", this.casting(actor).dc) * Math.min(25, 6 + (parseFloat(t.template.cr) || R().charLevel?.(t) || 3)) : 0;
      }
    },
    {
      ...base({ name: "Forcecage", level: 7, concentration: true, text: "Concentration, up to 1 hour. An invisible cage of force, a cube up to 20 ft on a side, appears within 100 ft. A creature completely inside is trapped: it can't leave by walking, and nothing can get in; attacks and spells pass between the bars. A creature only partly inside is pushed out. A trapped creature that tries to teleport out first makes a Charisma save: on a failure the magic is wasted and it stays put. It can't be dispelled. Or make it a solid box 10 ft on a side: nothing passes through it either way, attacks included, and no spell is cast into or out of it." }),
      ...areaMethods({ shape: "square", size: 20, range: 100 }),
      tags: ["spell", "concentration", "control"],
      summary: () => "trap creatures in a 20-ft cage",
      cageCells: point => G().footprint(point.x, point.y, 4),
      trapped(battle, cells) { return battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && G().footprint(c.x, c.y, c.size).every(k => has(cells, k))); },
      areaCells(battle, actor, point) { return this.cageCells(point); },
      async run(battle, actor, sel) {

        const box = (sel.forcecage || await battle.ask(actor, { title: "Forcecage", text: "A cage or a box?", options: [{ id: "cage", label: "Cage (20 ft; attacks and spells pass the bars)", primary: true }, { id: "box", label: "Box (10 ft; solid, blocks spells in and out)" }], ai: () => "cage" })) === "box";
        battle.endConcentration(actor, "switching to Forcecage");
        const cells = box ? G().footprint(sel.point.x, sel.point.y, 2) : this.cageCells(sel.point), dc = this.casting(actor).dc;

        for (const c of battle.combatants) {
          if (c.dead || R().isRemoved(c)) continue;
          const foot = G().footprint(c.x, c.y, c.size), inside = foot.filter(k => has(cells, k)).length;
          if (!inside || inside === foot.length) continue;
          const clear = (x, y) => battle.canStandAt(c, x, y) && !G().footprint(x, y, c.size).some(k => has(cells, k));
          let spot = null;
          for (let r = 1; !spot && r < Math.max(battle.grid.width, battle.grid.height); r++) spot = G().ring(c.x, c.y, r).find(p => clear(p.x, p.y)) || null;
          if (spot) { c.x = spot.x; c.y = spot.y; battle.log(`${c.name} is pushed out of the Forcecage.`, { actor: c }); }
        }
        const zone = battle.addZone({ owner: actor, name: box ? "Forcecage (box)" : "Forcecage", cells, concentration: true, affectsAll: true, enter: false, endTurn: false, blocksEntry: () => true, blocksExit: () => true, teleportOutSave: { ability: "cha", dc },
          ...(box ? { barrier: true, globe: 9, globeBoth: true } : {}) });
        const caught = this.trapped(battle, cells);
        battle.log(`${actor.name} casts Forcecage${caught.length ? `, trapping ${caught.map(c => c.name).join(" and ")}` : ""}.`, { actor });
        battle.startConcentration(actor, "Forcecage", []);
        battle.changed();
        return zone;
      },

      estimate(battle, actor, sel) {
        if (!sel.point || actor.concentration) return 0;
        return this.trapped(battle, this.cageCells(sel.point)).reduce((s, t) => {
          const reach = !t.actions.some(a => a.weapon?.range || a.tags?.includes("ranged") || a.tags?.includes("spell"));
          return s + (battle.hostile(actor, t) ? (reach ? 18 : 4) : -12);
        }, 0);
      }
    }
  ];
  Arena.Spells.add(list);
})();
