/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice;
  const T = () => Arena.SpellsTravel;
  const { base, utility } = Arena.Spells.builders;
  const cell = p => ({ x: p.x, y: p.y, size: 1 });
  const zoneById = (battle, id) => battle.zones.find(z => z.id === id);

  function raiseHut(battle, c) {
    const zone = battle.addZone({
      owner: c, x: c.x, y: c.y, radius: 10, name: "Tiny Hut", affectsAll: true, enter: false, endTurn: false,
      globe: 3, globeBoth: true, barrier: true, screen: "out", allowed: [],
      blocksEntry: o => !zone.allowed.includes(o.id),
      blocksExit: o => !zone.allowed.includes(o.id)
    });
    zone.allowed = battle.combatants.filter(o => !o.dead && battle.inZone(zone, o)).map(o => o.id);
    battle.addEffect(c, "tinyHutKeeper", { source: c, data: { zoneId: zone.id } });
    battle.log(`A dome of force rises around ${c.name}: the Tiny Hut.`, { actor: c });
    return zone;
  }

  const SANCTUM_SIZES = [{ id: "30", label: "A 30-ft cube around you" }, { id: "60", label: "A 60-ft cube around you" }, { id: "100", label: "A 100-ft cube around you" }];
  function raiseSanctum(battle, c, feet = 30) {
    const n = Math.round(feet / 5), x0 = c.x - Math.floor((n - 1) / 2), y0 = c.y - Math.floor((n - 1) / 2);
    const cells = [];
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (battle.grid.inBounds(x, y)) cells.push({ x, y });
    const zone = battle.addZone({
      owner: c, name: "Private Sanctum", cells, affectsAll: true, enter: false, endTurn: false,
      screen: "both", noTeleportAcross: true, noPlanar: true
    });
    battle.log(`${c.name}'s Private Sanctum wards a ${feet}-ft cube: its edge is dark and foggy, and nothing teleports through it.`, { actor: c });
    return zone;
  }

  const STONE_GROUND = new Set(["rock", "cobble", "broken-pavement", "debris"]);
  const groundLook = (g, x, y) => g.lookAt(x, y) || ({ underground: g.get(x, y) === "difficult" ? "debris" : "rock", urban: g.get(x, y) === "difficult" ? "wet-cobble" : "cobble" })[g.theme] || null;
  const NEAR = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

  const stoneNext = (g, p) => NEAR.map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy })).find(q => T().isStone(g, q.x, q.y)) || null;

  function raiseSpot(battle, p) {
    const g = battle.grid;
    if (!g.inBounds(p.x, p.y) || !["floor", "difficult"].includes(g.get(p.x, p.y))) return "Choose stone, or open ground to raise a wall on";
    if (g.doorAt?.(p.x, p.y) || Arena.Objects?.objectAt(g, p.x, p.y)) return "Something is in the way";
    if (battle.creaturesAt(p.x, p.y).length) return "Someone is standing there";
    if (!stoneNext(g, p) && !STONE_GROUND.has(groundLook(g, p.x, p.y))) return "No stone here to shape (next to a stone wall, or on stone ground)";
    return true;
  }

  function stoneLook(g, p) {
    const n = stoneNext(g, p);
    return n ? (g.lookAt(n.x, n.y) || null) : g.theme === "underground" || g.theme === "plain" ? null : "cave";
  }

  function trench(battle, actor, p) {
    const far = { x: p.x + (p.x - actor.x) * 40, y: p.y + (p.y - actor.y) * 40 };
    return Arena.Walls.lineFrom(p, far, 20).filter(q => battle.grid.inBounds(q.x, q.y) && battle.grid.isWater(q.x, q.y));
  }
  const inWater = (battle, c) => !Arena.Geometry.aloft(c) && G().footprint(c.x, c.y, c.size || 1).some(q => battle.grid.isWater(q.x, q.y));

  Arena.Effects.add({
    tinyHutKeeper: {
      name: "Tiny Hut", tone: "good",
      text: "Your Tiny Hut stands while you're inside it: it ends if you're outside it at the end of your turn.",
      onTurnEnd(battle, c, e) {
        const z = zoneById(battle, e.data.zoneId);
        if (z && battle.inZone(z, c)) return;
        battle.removeEffect(c, e);
        if (z) { battle.removeZone(z); battle.log(`${c.name} has left the Tiny Hut, and it vanishes.`, { actor: c }); }
      },
      onRemove(battle, c, e) { const z = zoneById(battle, e.data.zoneId); if (z) battle.removeZone(z); }
    },
    waterParted: {
      name: "Control Water (Part Water)", tone: "good",
      text: "Concentration: a trench is parted through the water. The water returns when the spell ends.",
      onRemove(battle, c, e) {
        for (const q of e.data.cells) battle.grid.set(q.x, q.y, "water", q.look || null);
        battle.grid.rev++;
        battle.changed();
        battle.log(`The parted water rushes back.`, {});
      }
    }
  });

  const longCast = how => function (battle, actor) { return this.itemUid ? true : `Takes ${how} to cast: pick it before the fight`; };
  const prefightOnly = o => ({ ...base(o), tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {}, ...o.extra });

  const list = [
    {
      ...base({ name: "Tiny Hut", level: 3, text: "Cast before the fight (1 minute, or a Ritual): a 10-ft-radius dome of force around you. Creatures inside when it rises move through it freely; no one else can pass. No attacks cross it, nor spells of level 3 or lower (higher-level spells do). From outside it's opaque. It ends if you're outside it at the end of your turn." }),
      tags: ["spell"],
      target: { type: "self" },
      summary: () => "A 10-ft dome: no one else in, no attacks or low spells through",
      usable: longCast("1 minute"),
      async run(battle, actor) { raiseHut(battle, actor); },
      async prefight(battle, actor) { raiseHut(battle, actor); },
      estimate: () => 0
    },
    {
      ...base({ name: "Private Sanctum", level: 4, text: "Cast before the fight (10 minutes): a cube around you (30, 60 or 100 ft) is warded. Nobody sees through its edge, either way; nobody teleports into or out of it; and planar travel (Plane Shift, Teleport away, Word of Recall) doesn't work inside. Its sound and divination wards have no effect in a fight." }),
      tags: ["spell"],
      target: { type: "self" },
      summary: () => "A warded cube: no sight through, no teleporting in or out",
      usable: longCast("10 minutes"),
      prefightChoices: () => SANCTUM_SIZES,
      async run(battle, actor) { raiseSanctum(battle, actor, 30); },
      async prefight(battle, actor, slot, choice) { raiseSanctum(battle, actor, Number(choice) || 30); },
      estimate: () => 0
    },
    {
      ...base({ name: "Stone Shape", level: 4, text: "Touch a 5-ft section of stone and reshape it. Open a passage: a stone wall square becomes an opening. Raise a wall: an empty square next to a stone wall (or on stone ground) becomes a stone wall. Wooden walls and trees aren't stone." }),
      tags: ["spell"],
      target: { type: "point", range: 5 },
      pointLabel: () => "Shape the stone here",
      summary: () => "Open a 5-ft passage through stone, or raise a 5-ft stone wall",
      validPoint(battle, actor, p) {
        if (G().distanceFt(actor, cell(p)) > 5) return "Touch: within 5 ft";
        if (T().isStone(battle.grid, p.x, p.y)) return true;
        return raiseSpot(battle, p);
      },
      async run(battle, actor, sel) {
        const p = sel.point, g = battle.grid;
        if (T().isStone(g, p.x, p.y)) {
          g.set(p.x, p.y, "floor");
          battle.log(`${actor.name} casts Stone Shape: the stone flows aside, leaving an opening.`, { actor });
        } else {
          if (raiseSpot(battle, p) !== true) return;
          g.set(p.x, p.y, "wall", stoneLook(g, p));
          battle.log(`${actor.name} casts Stone Shape: the stone swells up into a wall.`, { actor });
        }
        g.rev++;
        battle.changed();
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Control Water", level: 4, concentration: true, text: "Concentration, up to 10 minutes. Pick a water square within 300 ft. Part Water: a 5-ft-wide, 100-ft trench straight away from you through the water, with a muddy bottom (difficult terrain), until the spell ends. Whirlpool: a 25-ft-radius vortex; a creature in the water there (not flying) that enters it or ends its turn in it is pulled 10 ft toward the centre and makes a Strength save: 2d8 Bludgeoning damage, half on a success. (Needing an action and an Athletics check to swim away isn't simulated.)" }),
      tags: ["spell", "concentration"],
      target: { type: "point", range: 300 },
      pointLabel: () => "Control the water here",
      summary(actor) { return `DC ${this.casting(actor).dc} STR whirlpool, or part the water`; },
      validPoint(battle, actor, p) {
        if (!battle.grid.inBounds(p.x, p.y) || !battle.grid.isWater(p.x, p.y)) return "Choose a water square";
        return G().distanceFt(actor, cell(p)) <= 300 ? true : "Out of range";
      },
      async run(battle, actor, sel) {
        const p = sel.point, dc = this.casting(actor).dc;
        const mode = await battle.ask(actor, {
          title: "Control Water", text: "Which effect?",
          options: [{ id: "whirlpool", label: `Whirlpool (25-ft radius, DC ${dc} Strength)`, primary: true }, { id: "part", label: "Part Water (a trench through it)" }],
          ai: () => "whirlpool"
        });
        if (mode === "part") {
          const cells = trench(battle, actor, p).map(q => ({ x: q.x, y: q.y, look: battle.grid.lookAt(q.x, q.y) }));
          for (const q of cells) battle.grid.set(q.x, q.y, "difficult", "mud");
          battle.grid.rev++;
          const e = battle.addEffect(actor, "waterParted", { source: actor, data: { cells } });
          battle.startConcentration(actor, "Control Water", [{ target: actor, effect: e }]);
          battle.log(`${actor.name} casts Control Water: the water parts, leaving a ${cells.length * 5}-ft muddy trench.`, { actor });
          battle.changed();
          return;
        }
        battle.startConcentration(actor, "Control Water", []);
        battle.addZone({
          owner: actor, x: p.x, y: p.y, radius: 25, name: "Whirlpool", concentration: true, affectsAll: true, enter: true, endTurn: true,
          async onHit(b, t, z) {
            if (!inWater(b, t)) return;
            const s = await b.savingThrow(t, "str", dc, { label: "Whirlpool", by: actor });
            const r = D().roll("2d8");
            const amount = s.success ? Math.floor(r.total / 2) : r.total;
            if (amount) await b.dealDamage(t, amount, "bludgeoning", { attacker: actor, detail: `Whirlpool: ${r.text}` });

            if (!t.dead && b.distance(t, { x: p.x, y: p.y, size: 1 }) > 0) await b.push({ x: p.x, y: p.y, size: 1 }, t, 10, true);
          }
        });
        battle.log(`${actor.name} casts Control Water: a whirlpool churns.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const p = sel.point;
        const caught = battle.enemiesOf(actor).filter(e => R().isActive(e) && inWater(battle, e) && battle.distance(e, { x: p.x, y: p.y, size: 1 }) <= 25);
        return caught.length * 6;
      }
    },
    prefightOnly({
      name: "Mirage Arcane", level: 7, text: "Cast before the fight (10 minutes), over the whole map: either every open square more than 10 ft from your side becomes difficult terrain, or every difficult square becomes clear. The illusion can be touched, so it works on everyone.",
      extra: {
        prefightChoices: () => [{ id: "rough", label: "Rough ground (difficult terrain) away from your side" }, { id: "clear", label: "Difficult terrain becomes clear" }],
        prefight(battle, c, slot, choice) {
          const g = battle.grid, side = battle.alliesOf(c, true).filter(a => !a.dead);
          let n = 0;
          for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
            const t = g.get(x, y);
            if (choice === "clear" ? t === "difficult" : t === "floor" && !g.doorAt?.(x, y) && !side.some(a => G().distanceFt(a, cell({ x, y })) <= 10)) {
              g.set(x, y, choice === "clear" ? "floor" : "difficult"); n++;
            }
          }
          g.rev++;
          battle.changed();
          battle.log(`Mirage Arcane reshapes the land: ${n} squares ${choice === "clear" ? "turn to easy going" : "become rough ground"}.`, { actor: c });
        }
      }
    }),
    utility({ name: "Hallucinatory Terrain", level: 4, text: "4th-level illusion · 10 minutes · 300 feet. Natural terrain looks, sounds and smells like another kind of terrain. No arena effect: it's only an illusion of the land itself (it can't hide structures or creatures, and walking on the ground isn't changed)." }),
    utility({ name: "Move Earth", level: 6, concentration: true, text: "6th-level transmutation · Action · 120 feet. Reshape dirt, sand or clay in a 40-ft square. No arena effect: each change takes 10 minutes to complete, longer than a fight." })
  ];

  Arena.Spells.add(list);
  Arena.SpellsShelter = { raiseHut, raiseSanctum };
})();
