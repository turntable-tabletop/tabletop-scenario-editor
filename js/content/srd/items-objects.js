/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry;
  const I = Arena.Items;
  const active = c => !c.dead && R().isActive(c) && !R().isRemoved(c);

  Arena.Effects.add({
    mirrorTrapped: {
      name: "Trapped in a mirror", tone: "bad", untargetable: true, incapacitated: true, speedZero: true, sharesSpace: true,
      text: "Trapped in one of a Mirror of Life Trapping's extradimensional cells: out of the fight until freed or the mirror shatters.",
      onRemove(b, c, e) {
        const m = mirrorOf(b, e.data.mirror);
        const at = m ? { x: m.standX, y: m.standY } : { x: c.x, y: c.y };
        c.x = at.x; c.y = at.y;
        const spot = b.canStandAt(c, c.x, c.y, 0) ? { x: c.x, y: c.y } : b.nearestFreeSquare(c);
        if (spot) { c.x = spot.x; c.y = spot.y; c.z = 0; }
        b.log(`${c.name} is freed from the mirror.`, { actor: c });
        b.changed();
      }
    }
  });

  const mirrorOf = (b, uid) => [...(b.grid.spellObjects?.values() || [])].find(o => o.mirrorUid === uid) || null;
  const trapped = (b, uid) => b.combatants.filter(c => c.effects.some(e => e.key === "mirrorTrapped" && e.data.mirror === uid));

  function wallSpot(b, a) {
    for (const p of G().ring(a.x, a.y, 1)) if (b.grid.inBounds(p.x, p.y) && b.grid.get(p.x, p.y) === "wall" && !b.grid.spellObjects?.get(p.y * b.grid.width + p.x)) return p;
    return null;
  }
  const near = (b, a, m) => m && b.distance(a, { x: m.x, y: m.y, size: 1 }) <= 5;

  async function look(b, owner, c) {
    for (const m of [...(b.grid.spellObjects?.values() || [])].filter(o => o.mirrorUid && o.ownerId === owner.id && o.activeMirror)) {
      if (c === owner || !active(c) || c.effects.some(e => e.key === "mirrorTrapped")) continue;
      const spot = { x: m.standX, y: m.standY, z: 0, size: 1 };
      if (b.distance(spot, c) > 30 || !G().lineOfSight(b.grid, spot, c)) continue;
      if (/construct/i.test(c.template?.type || "") || c.effects.some(e => e.key === "blinded")) continue;
      const s = await b.savingThrow(c, "cha", 15, { label: "Mirror of Life Trapping", by: owner });
      if (s.success || c.dead) continue;
      const inside = trapped(b, m.mirrorUid);
      if (inside.length >= 12) {
        const out = inside[Math.floor(Math.random() * inside.length)];
        for (const e of out.effects.filter(e => e.key === "mirrorTrapped")) b.removeEffect(out, e);
      }
      b.endConcentration(c, "trapped in the mirror");
      b.addEffect(c, "mirrorTrapped", { source: owner, data: { mirror: m.mirrorUid } });
      b.log(`${c.name} sees its reflection and is pulled into the mirror!`, { actor: c });
      b.checkVictory?.();
    }
  }

  const features = [{
    id: "item-mirror-of-life-trapping", name: "Mirror of Life Trapping",
    text: "While its mirror is active, creatures that start their turn within 30 ft of it and can see it make a Charisma save (DC 15) or are trapped inside.",
    async allyTurnStart(b, c, me) { await look(b, me, c); },
    async enemyTurnStart(b, c, me) { await look(b, me, c); }
  }];

  const RULES = {
    "mirror-of-life-trapping": {
      arena: "full", missing: "",
      compile(ctx, inst, api) {
        api.feature("item-mirror-of-life-trapping");
        const uid = inst.uid;
        api.action({
          id: `mirror-hang-${uid}`, name: "Mirror of Life Trapping: hang and activate", cost: "action", tags: ["item", "magic"], target: { type: "none" }, itemUid: uid,
          text: "Magic action: hang the mirror on a wall next to you and speak its command word. While it's active, any creature other than you that starts its turn within 30 ft of it and can see it makes a DC 15 Charisma save (Constructs succeed) or is trapped inside.",
          usable: (b, a) => mirrorOf(b, uid) ? "It's already hanging" : !wallSpot(b, a) ? "No wall next to you" : true,
          async run(b, a) {
            const p = wallSpot(b, a);
            if (!p) return;
            Arena.Objects.addSpellObject(b, {
              name: "Mirror of Life Trapping", cells: [{ x: p.x, y: p.y }], ac: 11, hp: 10, maxHp: 10, immune: ["poison", "psychic"], vulnerable: ["bludgeoning"],
              text: "A Mirror of Life Trapping hangs here (AC 11, HP 10; Vulnerability to Bludgeoning).", mirrorUid: uid, ownerId: a.id, activeMirror: true, standX: a.x, standY: a.y,
              onBreak(bb) {
                bb.log("The Mirror of Life Trapping shatters!", { actor: a });
                for (const c of trapped(bb, uid)) for (const e of c.effects.filter(e => e.key === "mirrorTrapped")) bb.removeEffect(c, e);
              }
            });
            b.log(`${a.name} hangs a mirror on the wall and speaks its command word.`, { actor: a });
          },
          estimate: (b, a) => b.enemiesOf(a).filter(e => active(e) && b.distance(a, e) <= 30).length * 6
        });
        api.action({
          id: `mirror-toggle-${uid}`, name: "Mirror of Life Trapping: command word", cost: "action", tags: ["item", "magic"], target: { type: "none" }, itemUid: uid,
          text: "Magic action within 5 ft of the hanging mirror: turn it on or off.",
          usable: (b, a) => !mirrorOf(b, uid) ? "It isn't hanging" : !near(b, a, mirrorOf(b, uid)) ? "Not within 5 ft of it" : true,
          async run(b, a) { const m = mirrorOf(b, uid); m.activeMirror = !m.activeMirror; b.log(`${a.name} ${m.activeMirror ? "activates" : "deactivates"} the mirror.`, { actor: a }); },
          estimate: () => 0
        });
        api.action({
          id: `mirror-free-${uid}`, name: "Mirror of Life Trapping: free a creature", cost: "action", tags: ["item", "magic"], target: { type: "none" }, itemUid: uid,
          text: "Magic action within 5 ft of the mirror: the second command word frees one creature trapped in it, in the space nearest the mirror.",
          usable: (b, a) => !mirrorOf(b, uid) ? "It isn't hanging" : !near(b, a, mirrorOf(b, uid)) ? "Not within 5 ft of it" : !trapped(b, uid).length ? "Nobody is trapped in it" : true,
          async run(b, a) {
            const list = trapped(b, uid);
            const best = list.find(c => !b.hostile(a, c)) || list[0];
            const id = list.length > 1 ? await b.ask(a, { title: "Mirror of Life Trapping", text: "Free whom?", options: list.map(c => ({ id: c.id, label: c.name, primary: c === best })), ai: () => best.id }) : best.id;
            const c = b.byId(id) || best;
            for (const e of c.effects.filter(e => e.key === "mirrorTrapped")) b.removeEffect(c, e);
          },
          estimate: (b, a) => trapped(b, uid).some(c => !b.hostile(a, c)) ? 20 : 0
        });
      }
    }
  };

  const BPS = ["bludgeoning", "piercing", "slashing"];
  const fortresses = b => (b._fortress ||= {});

  function footprint(a, p) {
    const x0 = p.x > a.x ? p.x : p.x < a.x ? p.x - 3 : p.x - 1;
    const y0 = p.y > a.y ? p.y : p.y < a.y ? p.y - 3 : p.y - 1;
    const cells = [];
    for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) cells.push({ x, y, edge: x === x0 || x === x0 + 3 || y === y0 || y === y0 + 3 });
    return { x0, y0, cells };
  }
  function fits(b, a, p) {
    const f = footprint(a, p);
    for (const c of f.cells) {
      if (!b.grid.inBounds(c.x, c.y)) return "The tower doesn't fit on the map";
      const t = b.grid.get(c.x, c.y);
      if (t === "wall" || t === "water" || t === "pit" || b.grid.doorAt(c.x, c.y) || b.grid.spellObjects?.get(c.y * b.grid.width + c.x)) return "Needs 20 ft of open ground";
    }
    return true;
  }

  function doorSquare(a, f) {
    const sides = [
      { cells: [{ x: f.x0 + 1, y: f.y0 }, { x: f.x0 + 2, y: f.y0 }], d: f.y0 - a.y },
      { cells: [{ x: f.x0 + 1, y: f.y0 + 3 }, { x: f.x0 + 2, y: f.y0 + 3 }], d: a.y - (f.y0 + 3) },
      { cells: [{ x: f.x0, y: f.y0 + 1 }, { x: f.x0, y: f.y0 + 2 }], d: f.x0 - a.x },
      { cells: [{ x: f.x0 + 3, y: f.y0 + 1 }, { x: f.x0 + 3, y: f.y0 + 2 }], d: a.x - (f.x0 + 3) }
    ];
    const side = sides.reduce((m, s) => s.d > m.d ? s : m, sides[0]);
    return side.cells.reduce((m, c) => G().distanceFt(a, { x: c.x, y: c.y, size: 1 }) < G().distanceFt(a, { x: m.x, y: m.y, size: 1 }) ? c : m, side.cells[0]);
  }

  function pushClear(b, f) {
    const inside = (x, y) => x >= f.x0 && x < f.x0 + 4 && y >= f.y0 && y < f.y0 + 4;
    const around = [];
    for (let y = f.y0 - 1; y <= f.y0 + 4; y++) for (let x = f.x0 - 1; x <= f.x0 + 4; x++) if (!inside(x, y) && b.grid.inBounds(x, y)) around.push({ x, y });
    for (const c of b.combatants.filter(o => !o.dead && !R().isRemoved(o) && f.cells.some(k => b.covers(o, k.x, k.y)))) {
      const spots = around.filter(p => b.canStandAt(c, p.x, p.y, 0)).sort((p, q) => G().distanceFt(c, { ...p, size: 1 }) - G().distanceFt(c, { ...q, size: 1 }));
      const spot = spots[0] || b.nearestFreeSquare(c);
      if (!spot) continue;
      c.x = spot.x; c.y = spot.y; c.z = 0;
      b.log(`${c.name} is pushed clear of the growing tower.`, { actor: c });
    }
  }
  const towerStats = { ac: 20, immuneUnlessSiege: BPS, resist: "all" };
  function raise(b, a, uid, p) {
    const f = footprint(a, p), g = b.grid, keep = fortresses(b)[uid]?.hp || {};
    const ds = doorSquare(a, f);
    const old = f.cells.map(c => ({ i: c.y * g.width + c.x, type: g.tiles[c.y * g.width + c.x], look: g.lookAt?.(c.x, c.y) ?? null }));
    pushClear(b, f);
    for (const c of f.cells) g.set(c.x, c.y, c.edge ? "wall" : "floor");
    const door = g.addDoor(ds.x, ds.y, Object.assign(Arena.Objects.door({ material: "metal" }), { name: "Fortress door", ...towerStats, hp: keep.door ?? 100, maxHp: 100, commandOnly: a.id }));
    const walls = [];
    const sides = {
      north: f.cells.filter(c => c.y === f.y0), south: f.cells.filter(c => c.y === f.y0 + 3),
      west: f.cells.filter(c => c.x === f.x0 && c.y > f.y0 && c.y < f.y0 + 3), east: f.cells.filter(c => c.x === f.x0 + 3 && c.y > f.y0 && c.y < f.y0 + 3)
    };
    for (const [side, cs] of Object.entries(sides)) {
      const cells = cs.filter(c => !(c.x === ds.x && c.y === ds.y)).map(c => ({ x: c.x, y: c.y }));
      if ((keep[side] ?? 100) <= 0) { for (const c of cells) g.set(c.x, c.y, "floor"); continue; }
      const obj = Arena.Objects.addSpellObject(b, {
        name: `Instant Fortress (${side} wall)`, cells, ...towerStats, hp: keep[side] ?? 100, maxHp: 100, solid: true, side, height: 30,
        text: "Adamantine tower wall: AC 20, 100 HP, Immunity to Bludgeoning, Piercing and Slashing damage except from siege equipment, Resistance to all other damage.",
        onBreak(bb) { for (const c of cells) if (bb.grid.get(c.x, c.y) === "wall") bb.grid.set(c.x, c.y, "floor"); bb.changed(); }
      });
      walls.push(obj);
    }
    fortresses(b)[uid] = { owner: a.id, f, old, door, walls, hp: keep, up: true };
    b.changed();
    b.log(`${a.name} sets down a tiny statuette and speaks a command word: an adamantine tower grows in an instant!`, { actor: a });
  }
  function lower(b, a, uid) {
    const t = fortresses(b)[uid], g = b.grid;
    t.hp = { door: g.doorAt(t.door.x, t.door.y) === t.door ? t.door.hp : 0 };
    for (const side of ["north", "south", "west", "east"]) t.hp[side] = Math.max(0, t.walls.find(o => o.side === side)?.hp ?? 0);
    for (const w of t.walls) Arena.Objects.removeSpellObject(b, w);
    g.removeDoor(t.door.x, t.door.y);
    for (const o of t.old) { const x = o.i % g.width, y = Math.floor(o.i / g.width); g.set(x, y, o.type, o.look); }
    t.up = false;
    b.changed();
    b.log(`${a.name} speaks the command word again: the tower shrinks back into a statuette.`, { actor: a });
  }
  const towerEmpty = (b, t) => !b.combatants.some(o => !o.dead && !R().isRemoved(o) && t.f.cells.some(k => b.covers(o, k.x, k.y)));

  RULES["instant-fortress"] = {
    arena: "partial", missing: "The tower is one storey on the map: its upper floor, roof and battlement, and shooting out through the arrow slits, aren't simulated. Wish repairing it isn't either.",
    compile(ctx, inst, api) {
      const uid = inst.uid;
      const up = b => fortresses(b)[uid]?.up;
      api.action({
        id: `fortress-grow-${uid}`, name: "Instant Fortress: grow the tower", cost: "action", tags: ["item", "magic"], target: { type: "point", range: 5 }, itemUid: uid,
        text: "Magic action: set the statuette on the ground next to you and speak the command word. It grows into a 20-foot-square, 30-foot-high adamantine tower with a door facing you; creatures in the area are pushed to a free space next to it.",
        usable: b => up(b) ? "The tower is already up" : true,
        validPoint: (b, a, p) => b.distance(a, { x: p.x, y: p.y, size: 1 }) > 5 ? "Within 5 ft" : (p.x === a.x && p.y === a.y) ? "Next to you" : fits(b, a, p),
        async run(b, a, sel) { raise(b, a, uid, sel.point); },
        estimate: () => 0
      });
      api.action({
        id: `fortress-door-${uid}`, name: "Instant Fortress: command the door", cost: "bonus", tags: ["item", "magic"], target: { type: "none" }, itemUid: uid,
        text: "Bonus Action: the tower's door opens, or closes, at your command.",
        usable: b => {
          const t = fortresses(b)[uid];
          if (!t?.up || b.grid.doorAt(t.door.x, t.door.y) !== t.door) return "No tower door";
          return t.door.open && b.combatants.some(o => !o.dead && b.covers(o, t.door.x, t.door.y)) ? "Someone is in the doorway" : true;
        },
        async run(b, a) { const d = fortresses(b)[uid].door; d.open = !d.open; b.grid.rev++; b.changed(); b.log(`At ${a.name}'s command the tower door ${d.open ? "opens" : "closes"}.`, { actor: a }); },
        estimate: () => 0
      });
      api.action({
        id: `fortress-shrink-${uid}`, name: "Instant Fortress: shrink the tower", cost: "action", tags: ["item", "magic"], target: { type: "none" }, itemUid: uid,
        text: "Magic action: repeat the command word and the tower shrinks back into a statuette (only if it's empty). Damage to it isn't repaired.",
        usable: b => !up(b) ? "The tower isn't up" : !towerEmpty(b, fortresses(b)[uid]) ? "Someone is inside" : true,
        async run(b, a) { lower(b, a, uid); },
        estimate: () => 0
      });
    }
  };

  for (const [id, r] of Object.entries(RULES)) if (I.byId[id]) Object.assign(I.byId[id], r);
  Arena.Features.add(features);
})();
