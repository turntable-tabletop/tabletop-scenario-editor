/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice;
  const { base, inRange } = Arena.Spells.builders;

  const THEME_WALL = { wilderness: "dead-tree", urban: "roof", indoors: "wood", underground: "cave" };

  function wallLook(grid, x, y) {
    if (!grid.inBounds(x, y) || grid.get(x, y) !== "wall") return null;
    return grid.lookAt(x, y) || THEME_WALL[grid.theme] || "stone";
  }
  const isTree = (grid, x, y, living) => { const l = wallLook(grid, x, y); return l === "tree" || (!living && l === "dead-tree"); };
  const isStone = (grid, x, y) => { const l = wallLook(grid, x, y); return !!l && !["tree", "dead-tree", "wood"].includes(l); };
  const cell = p => ({ x: p.x, y: p.y, size: 1 });

  function squaresNear(battle, c, ft, test) {
    const r = Math.ceil(ft / 5), s = c.size || 1, out = [];
    for (let y = c.y - r; y < c.y + s + r; y++) for (let x = c.x - r; x < c.x + s + r; x++) {
      if (battle.grid.inBounds(x, y) && G().distanceFt(c, cell({ x, y })) <= ft && test(x, y)) out.push({ x, y });
    }
    return out;
  }

  function freeNear(battle, c, p, maxR = Math.max(battle.grid.width, battle.grid.height)) {
    for (let r = 0; r <= maxR; r++) for (const q of G().ring(p.x, p.y, r)) if (battle.canStandAt(c, q.x, q.y)) return q;
    return null;
  }

  async function moveGroup(battle, lead, others, p) {
    const spot = freeNear(battle, lead, p);
    if (!spot) { battle.log(`There's no room for ${lead.name} to arrive.`, { actor: lead }); return; }
    await battle.teleport(lead, spot.x, spot.y);
    for (const t of others) {
      if (t.dead) continue;
      const s = freeNear(battle, t, { x: lead.x, y: lead.y });
      if (s) await battle.teleport(t, s.x, s.y);
    }
  }

  function travelBlocked(battle, c) {
    if (R().pocketOf(c)) return "Not from inside an extradimensional space";
    const ward = battle.zones.find(z => z.noPlanar && battle.inZone(z, c));
    return ward ? `Not inside the ${ward.name}` : null;
  }

  const leaveAll = (battle, travelers, why) => {
    for (const t of travelers) battle.leaveBattle(t, `${t.name} ${why}`);
    battle.checkVictory();
  };

  async function teleportRoll(battle, actor, travelers, p) {
    for (let tries = 0; tries < 10; tries++) {
      const r = D().die(100);
      if (r <= 5) {
        const dmg = D().roll("3d10");
        battle.log(`Teleport mishap! The magic twists around ${travelers.map(t => t.name).join(", ")}.`, { actor, detail: `d100: ${r}` });
        for (const t of travelers.filter(t => !t.dead)) await battle.dealDamage(t, dmg.total, "force", { attacker: actor, detail: `Teleport mishap: ${dmg.text}` });
        if (actor.dead || !R().isAlive(actor)) return null;
        continue;
      }
      if (r <= 13) {

        const g = battle.grid;
        for (let i = 0; i < 40; i++) {
          const q = { x: D().die(g.width) - 1, y: D().die(g.height) - 1 };
          if (battle.canStandAt(actor, q.x, q.y)) { battle.log(`Teleport goes astray: a similar spot elsewhere.`, { actor, detail: `d100: ${r}` }); return q; }
        }
        return p;
      }
      if (r <= 24) {
        const dist = Math.round(G().distanceFt(actor, cell(p)) / 5);
        const a = D().die(10), b = D().die(10);
        const off = Math.round(dist * a * b / 100);
        if (!off) { battle.log(`Teleport is a little off, but lands close enough.`, { actor, detail: `d100: ${r}; ${a} × ${b}%` }); return p; }
        const ring = G().ring(p.x, p.y, off).filter(q => battle.grid.inBounds(q.x, q.y));
        const q = ring.length ? ring[D().die(ring.length) - 1] : p;
        battle.log(`Teleport lands off target, ${off * 5} ft from the spot.`, { actor, detail: `d100: ${r}; ${a} × ${b}% of ${dist * 5} ft` });
        return q;
      }
      battle.log(`Teleport lands on target.`, { actor, detail: `d100: ${r}` });
      return p;
    }
    return p;
  }

  Arena.Effects.add({
    teleportAiming: {
      name: "Teleport", tone: "good",
      text: "Teleport is cast: choose where on the battlefield to go (this turn).",
      grantsActions: (e, c) => [{
        id: "teleport-destination", name: "Teleport: choose the destination", cost: "free", tags: ["spell-rider"], target: { type: "point" },
        text: "Pick a free space anywhere on the map you can see. Your group arrives around you.",
        pointLabel: () => "Teleport here",
        validPoint: (battle, actor, p) => battle.canStandAt(actor, p.x, p.y) ? true : "Occupied",
        async run(battle, actor, sel) {
          battle.removeEffect(actor, e);
          const travelers = e.data.travelers.map(id => battle.byId(id)).filter(t => t && !t.dead);
          const at = await teleportRoll(battle, actor, travelers, sel.point);
          if (!at || actor.dead) return;
          await moveGroup(battle, actor, travelers.filter(t => t !== actor && !t.dead), at);
        },
        estimate: () => 0
      }]
    },

    plantLink: {
      name: "Transport via Plants", tone: "good",
      text: "Your plant link stays open until the end of your next turn.",
      onRemove(battle, c, e) { const z = battle.zones.find(z => z.id === e.data.zoneId); if (z) { battle.removeZone(z); battle.log(`The link between the plants closes.`, { actor: c }); } }
    },
    circleOpen: {
      name: "Teleportation Circle", tone: "good",
      text: "Your teleportation circle is open until the end of your turn.",
      onRemove(battle, c, e) { const z = battle.zones.find(z => z.id === e.data.zoneId); if (z) { battle.removeZone(z); battle.log(`The teleportation circle fades.`, { actor: c }); } }
    },

    treeStride: {
      name: "Tree Stride", tone: "good",
      text: "Once on each of your turns, for 5 ft of movement: step into a living tree next to you and out next to another living tree within 500 ft.",
      grantsActions: (e, c) => [{
        id: "tree-stride-step", name: "Tree Stride: step through the trees", cost: "free", tags: ["spell-rider"], target: { type: "point" },
        text: "Click a free square next to another living tree within 500 ft of a tree you're next to. Uses 5 ft of movement, once a turn.",
        pointLabel: () => "Step out of the tree here",
        validPoint(battle, actor, p) {
          if (actor.turn?.used?.treeStride) return "Already used this turn";
          if (battle.movementLeft(actor) < 5) return "Needs 5 ft of movement";
          const from = squaresNear(battle, actor, 5, (x, y) => isTree(battle.grid, x, y, true));
          if (!from.length) return "Not next to a living tree";
          if (!battle.canStandAt(actor, p.x, p.y)) return "Choose a free square";
          const key = q => `${q.x},${q.y}`, own = new Set(from.map(key));
          const to = squaresNear(battle, { x: p.x, y: p.y, size: actor.size || 1 }, 5, (x, y) => isTree(battle.grid, x, y, true) && !own.has(key({ x, y })));
          if (!to.length) return "Not next to another living tree";
          return to.some(t => from.some(f => G().distanceFt(cell(f), cell(t)) <= 500)) ? true : "That tree is more than 500 ft away";
        },
        async run(battle, actor, sel) {
          actor.turn.used.treeStride = true;
          actor.turn.moved += 5;
          battle.log(`${actor.name} steps into a tree and out of another.`, { actor });
          await battle.teleport(actor, sel.point.x, sel.point.y);
        },
        estimate: () => 0
      }]
    },

    meldedInStone: {
      name: "Melded into Stone", tone: "good", untargetable: true, noAttacks: true, selfSpellsOnly: true, speedZero: true,
      text: "Inside the stone (Meld into Stone): nothing outside can see, target or affect it. It can't attack, and it can cast spells only on itself. Stepping out is free.",
      grantsActions: (e, c) => [{
        id: "meld-step-out", name: "Step out of the stone", cost: "free", tags: ["spell-rider"], target: { type: "none" },
        text: "End Meld into Stone and step back out where you went in.",
        async run(battle, actor) { battle.removeEffect(actor, e); battle.log(`${actor.name} steps out of the stone.`, { actor }); },
        estimate: () => 0
      }],

      async onTurnStart(battle, c, e) {
        if (isStone(battle.grid, e.data.x, e.data.y)) return;
        battle.removeEffect(c, e);
        const r = D().roll("6d6");
        battle.log(`The stone around ${c.name} is gone: it's expelled!`, { actor: c });
        await battle.dealDamage(c, r.total, "force", { detail: `Meld into Stone: ${r.text}` });
        if (!c.dead) battle.addEffect(c, "prone", { source: c });
      }
    },

    inRopeTrick: {
      name: "In the Rope Trick", tone: "good", untargetable: true, noTeleport: true, noOpportunityAttacks: true,

      pocket: e => `rope-trick-${e.data.zoneId}`,
      text: "In the extradimensional space at the top of the rope: attacks and spells work only on others in the space, nothing from outside gets in, and no one teleports in or out. It can watch through the window.",
      grantsActions: (e, c) => {
        const zone = battle => battle.zones.find(z => z.id === e.data.zoneId);
        return [{
          id: "rope-trick-down", name: "Climb down the rope", cost: "free", tags: ["spell-rider"], target: { type: "none" },
          text: "Climb down out of the Rope Trick (20 ft of movement, 10 with a Fly or Climb Speed).",
          usable(battle, actor) {
            const z = zone(battle);
            if (z && battle.movementLeft(actor) < climbCost(actor)) return `Needs ${climbCost(actor)} ft of movement`;
            return true;
          },
          async run(battle, actor) {
            const z = zone(battle);
            if (z) actor.turn.moved += climbCost(actor);
            await dropOut(battle, actor, e, z ? "climbs down the rope" : "drops out of the vanished space");
          },
          estimate: () => 0
        }, {
          id: "rope-trick-rope", name: "Pull up or lower the rope", cost: "free", tags: ["spell-rider"], target: { type: "none" },
          text: "Pull the rope up into the space (nobody else can climb in) or let it down again.",
          usable: battle => zone(battle) ? true : "The space is gone",
          async run(battle, actor) {
            const z = zone(battle);
            z.rope.up = !z.rope.up;
            battle.log(`${actor.name} ${z.rope.up ? "pulls the rope up" : "lets the rope down"}.`, { actor });
            battle.changed();
          },
          estimate: () => 0
        }];
      },

      async onTurnStart(battle, c, e) { if (!battle.zones.some(z => z.id === e.data.zoneId)) await dropOut(battle, c, e, "drops out as the space vanishes"); }
    },

    windWalkCloud: {
      name: "Wind Walk (cloud)", tone: "good", flySpeed: 300, hover: true, noAttacks: true, blocksSpells: true,
      onlyActions: ["dash", "wind-walk-revert"], conditionImmune: ["prone"],
      resist: () => ["bludgeoning", "piercing", "slashing"],
      text: "A wisp of cloud (Wind Walk): Fly Speed 300 ft (hover), Resistance to Bludgeoning, Piercing and Slashing damage, can't be knocked Prone. Its only actions are Dash and a Magic action to begin turning back (1 minute, Stunned).",
      grantsActions: (e, c) => [{
        id: "wind-walk-revert", name: "Wind Walk: begin turning back", cost: "action", tags: ["spell-rider"], target: { type: "none" },
        text: "Magic action: start turning back into your normal form. It takes 1 minute (10 rounds), Stunned and unable to move.",
        async run(battle, actor) { startShift(battle, actor, e, "normal"); },
        estimate: () => 0
      }]
    },
    windWalkSolid: {
      name: "Wind Walk", tone: "good",
      text: "Wind Walk is still running: a Magic action starts turning back into a cloud (1 minute, Stunned).",
      grantsActions: (e, c) => [{
        id: "wind-walk-cloud", name: "Wind Walk: begin turning into a cloud", cost: "action", tags: ["spell-rider"], target: { type: "none" },
        text: "Magic action: start turning back into a cloud. It takes 1 minute (10 rounds), Stunned and unable to move.",
        async run(battle, actor) { startShift(battle, actor, e, "cloud"); },
        estimate: () => 0
      }]
    },
    windWalkShifting: {

      name: "Wind Walk (changing form)", tone: "bad", incapacitated: true, speedZero: true, hover: true, condition: true, conditionKey: "stunned",
      label: e => `Wind Walk: ${e.data.to === "cloud" ? "becoming a cloud" : "taking shape"} (${e.data.left} rounds)`,
      text: "Changing form (Wind Walk): Stunned (attacks against it have Advantage, it fails Strength and Dexterity saves) and can't move until it's done.",
      targetMods(ctx) { ctx.adv("target is Stunned (Wind Walk)"); },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; },
      onTurnEnd(battle, c, e) {
        if (--e.data.left > 0) { battle.changed(); return; }
        battle.removeEffect(c, e);
        if (e.data.to === "cloud") {
          battle.addEffect(c, "windWalkCloud", { source: battle.byId(e.sourceId) || c });
          battle.log(`${c.name} is a cloud again.`, { actor: c });
        } else {
          battle.addEffect(c, "windWalkSolid", { source: battle.byId(e.sourceId) || c });
          if ((c.z || 0) > 0 && !R().canFly(c)) { c.z = 0; battle.log(`${c.name} drifts down and takes shape on the ground.`, { actor: c }); }
          else battle.log(`${c.name} is back in its normal form.`, { actor: c });
        }
        battle.changed();
      }
    }
  });

  function startShift(battle, actor, e, to) {
    battle.removeEffect(actor, e);
    battle.addEffect(actor, "windWalkShifting", { source: battle.byId(e.sourceId) || actor, data: { left: 10, to } });
    battle.log(`${actor.name} begins ${to === "cloud" ? "turning into a cloud" : "turning back into its normal form"} (1 minute).`, { actor });
  }

  const climbCost = c => R().flySpeed(c) > 0 || R().climbing(c) ? 10 : 20;

  async function dropOut(battle, c, e, how) {
    const z = battle.zones.find(z => z.id === e.data.zoneId);
    if (z) z.rope.inside = z.rope.inside.filter(id => id !== c.id);
    battle.removeEffect(c, e);
    const at = z ? z.cells[0] : { x: c.x, y: c.y };
    const spot = freeNear(battle, c, at);
    battle.log(`${c.name} ${how}.`, { actor: c });
    if (spot && (spot.x !== c.x || spot.y !== c.y)) { c.x = spot.x; c.y = spot.y; c.z = 0; battle.changed(); }
  }

  function ropeZone(battle, actor, p) {
    const zone = battle.addZone({
      owner: actor, name: "Rope Trick", cells: [{ x: p.x, y: p.y }], affectsAll: true, enter: false, endTurn: false,
      rope: { up: false, inside: [] },
      actionsFor(b, c) {
        return [{
          id: `rope-trick-up-${zone.id}`, name: "Climb into the Rope Trick", cost: "free", tags: ["basic"], target: { type: "none" },
          text: "Climb the rope into the extradimensional space (20 ft of movement, 10 with a Fly or Climb Speed). Room for eight Medium or smaller creatures.",
          usable(bb, a) {
            if (!bb.zones.includes(zone)) return "The rope is gone";
            if (R().hasEffect(a, "inRopeTrick")) return "Already inside";
            if (zone.rope.up) return "The rope has been pulled up";
            if (G().distanceFt(a, cell(zone.cells[0])) > 5) return "Not next to the rope";
            if (R().sizeRank(a) > 2) return "Too big (Medium or smaller)";
            if (zone.rope.inside.length >= 8) return "The space is full";
            if (bb.movementLeft(a) < climbCost(a)) return `Needs ${climbCost(a)} ft of movement`;
            return true;
          },
          async run(bb, a) {
            a.turn.moved += climbCost(a);
            zone.rope.inside.push(a.id);
            bb.addEffect(a, "inRopeTrick", { source: actor, data: { zoneId: zone.id } });
            bb.log(`${a.name} climbs the rope and vanishes into the space above.`, { actor: a });
          },
          estimate: () => 0
        }];
      }
    });
    return zone;
  }

  const multiGroup = (range, count) => ({
    type: "multi", who: "ally", range, distinct: true, count: () => count
  });
  const prefightOnly = o => ({ ...base(o), tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {}, ...o.extra });

  const list = [
    {
      ...base({ name: "Teleport", level: 7, text: "You and up to eight willing creatures within 10 feet teleport. Far away: everyone who goes leaves the fight. Or to a spot on this battlefield (you can see it, so it's Very Familiar): after casting, pick the spot; roll d100: 01-05 Mishap (3d10 Force damage to each traveller, roll again), 06-13 a similar spot elsewhere on the map, 14-24 off target (1d10 × 1d10 percent of the distance, in a random direction), 25-00 on target." }),
      tags: ["spell"],
      usable: (battle, actor) => travelBlocked(battle, actor) || true,
      target: multiGroup(10, 9),
      summary: () => "You and up to 8 allies within 10 ft: away, or anywhere on the map",
      validTarget: (battle, actor, t, from) => !R().isAlive(t) ? "Dead" : inRange(battle, actor, t, 10, from),
      async run(battle, actor, sel) {
        const travelers = [...new Set([actor, ...sel.targets])].filter(t => !t.dead).slice(0, 9);
        const where = await battle.ask(actor, {
          title: "Teleport", text: "Where to?",
          options: [{ id: "here", label: "A spot on this battlefield", primary: true }, { id: "away", label: "Far away: everyone leaves the fight" }],
          ai: () => "here"
        });
        battle.log(`${actor.name} casts Teleport${travelers.length > 1 ? `, taking ${travelers.filter(t => t !== actor).map(t => t.name).join(", ")}` : ""}.`, { actor });
        if (where === "away") { leaveAll(battle, travelers, "teleports far away and leaves the fight."); return; }
        battle.addEffect(actor, "teleportAiming", { source: actor, ends: { id: actor.id, at: "end" }, data: { travelers: travelers.map(t => t.id) } });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Word of Recall", level: 6, text: "You and up to five willing creatures within 5 feet teleport to the sanctuary you designated earlier. In the arena, everyone who goes leaves the fight for good." }),
      tags: ["spell"],
      usable: (battle, actor) => travelBlocked(battle, actor) || true,
      target: multiGroup(5, 6),
      summary: () => "You and up to 5 allies within 5 ft leave the fight",
      validTarget: (battle, actor, t, from) => !R().isAlive(t) ? "Dead" : inRange(battle, actor, t, 5, from),
      async run(battle, actor, sel) {
        const travelers = [...new Set([actor, ...sel.targets])].filter(t => !t.dead).slice(0, 6);
        battle.log(`${actor.name} speaks the Word of Recall.`, { actor });
        leaveAll(battle, travelers, "vanishes to a distant sanctuary and leaves the fight.");
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Tree Stride", level: 5, concentration: true, text: "Concentration, up to 1 minute. Once on each of your turns, using 5 feet of movement, you step into a living tree next to you and out of another living tree within 500 feet, into a free space next to it." }),
      tags: ["spell", "concentration"],
      target: { type: "self" },
      summary: () => "Step from tree to tree (500 ft)",
      async run(battle, actor) {
        const e = battle.addEffect(actor, "treeStride", { source: actor });
        battle.startConcentration(actor, "Tree Stride", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Tree Stride.`, { actor });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Transport via Plants", level: 6, text: "The tree nearest you (within 10 feet) links to another tree anywhere on the map, which you click, until the end of your next turn. Any creature next to the first tree can step into it, using 5 feet of movement, and come out next to the other one." }),
      tags: ["spell"],
      target: { type: "point" },
      pointLabel: () => "Link to this tree",
      summary: () => "Link a tree near you to another tree",
      entry(battle, actor) {
        return squaresNear(battle, actor, 10, (x, y) => isTree(battle.grid, x, y, false))
          .sort((a, b) => G().distanceFt(actor, cell(a)) - G().distanceFt(actor, cell(b)))[0] || null;
      },
      validPoint(battle, actor, p) {
        const from = this.entry(battle, actor);
        if (!from) return "No tree within 10 ft of you";
        if (!isTree(battle.grid, p.x, p.y, false)) return "Choose a tree";
        if (p.x === from.x && p.y === from.y) return "Choose another tree";
        return true;
      },
      async run(battle, actor, sel) {
        const from = this.entry(battle, actor), to = { x: sel.point.x, y: sel.point.y };
        if (!from) return;
        const zone = battle.addZone({
          owner: actor, name: "Transport via Plants", cells: [from], affectsAll: true, enter: false, endTurn: false,
          actionsFor(b, c) {
            return [{
              id: `plants-${zone.id}`, name: "Step into the tree (Transport via Plants)", cost: "free", tags: ["basic"], target: { type: "none" },
              text: "Uses 5 ft of movement: step into the linked tree and out next to the other one.",
              usable(bb, a) {
                if (G().distanceFt(a, cell(from)) > 5) return "Not next to the linked tree";
                if (bb.movementLeft(a) < 5) return "Needs 5 ft of movement";
                return true;
              },
              async run(bb, a) {
                const spot = freeNear(bb, a, to, 1);
                if (!spot) { bb.log(`There's no room by the far tree.`, { actor: a }); return; }
                a.turn.moved += 5;
                bb.log(`${a.name} steps into the tree and out of another.`, { actor: a });
                await bb.teleport(a, spot.x, spot.y);
              },
              estimate: () => 0
            }];
          }
        });
        battle.addEffect(actor, "plantLink", { source: actor, ends: battle.untilEndOfNextTurn(actor), data: { zoneId: zone.id } });
        battle.log(`${actor.name} casts Transport via Plants: two trees are linked.`, { actor });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Meld into Stone", level: 3, text: "You step into a stone wall next to you, with all you carry. Nothing outside can see, target or affect you, and you can't attack; you can cast spells only on yourself. Stepping out is free. If the stone is broken or changed while you're in it, you're expelled: 6d6 Force damage and Prone." }),
      tags: ["spell"],
      target: { type: "self" },
      summary: () => "Hide inside a stone wall next to you",
      stone: (battle, actor) => squaresNear(battle, actor, 5, (x, y) => isStone(battle.grid, x, y))[0] || null,
      validTarget(battle, actor) { return this.stone(battle, actor) ? true : "Not next to a stone wall"; },
      usable(battle, actor) { return this.stone(battle, actor) ? true : "Not next to a stone wall"; },
      async run(battle, actor) {
        const s = this.stone(battle, actor);
        if (!s) return;
        battle.addEffect(actor, "meldedInStone", { source: actor, data: { x: s.x, y: s.y } });
        battle.log(`${actor.name} casts Meld into Stone and sinks into the wall.`, { actor });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Rope Trick", level: 2, text: "A rope within 5 feet rises, with an invisible portal 10 feet up to a space for eight Medium or smaller creatures. Climbing in or down uses 20 feet of movement (10 with a Fly or Climb Speed). It's its own little plane: attacks and spells work only between those inside, nothing crosses the window either way, and no one teleports in or out. Those inside can pull the rope up so no one else can follow. Lasts the whole fight." }),
      tags: ["spell"],
      target: { type: "point", range: 5 },
      pointLabel: () => "Rope Trick here",
      summary: () => "A hidden room up a rope (8 creatures)",
      validPoint(battle, actor, p) {
        if (!battle.grid.inBounds(p.x, p.y) || battle.grid.isWall(p.x, p.y)) return "Needs open ground";
        return G().distanceFt(actor, cell(p)) <= 5 ? true : "Touch: within 5 ft";
      },
      async run(battle, actor, sel) {
        ropeZone(battle, actor, sel.point);
        battle.log(`${actor.name} casts Rope Trick: a rope rises into the air.`, { actor });
      },
      estimate: () => 0
    },
    prefightOnly({
      name: "Wind Walk", level: 6, text: "Cast before the fight (1 minute): you and up to ten allies begin as clouds. Fly Speed 300 ft (hover), Resistance to Bludgeoning, Piercing and Slashing damage; the only actions are Dash and a Magic action to turn back, which takes 1 minute (10 rounds) Stunned and unable to move. Later a Magic action (and another minute) turns you back into a cloud.",
      extra: {
        prefightChoices: () => [{ id: "party", label: "You and up to 10 allies" }, { id: "self", label: "Just you" }],
        prefight(battle, c, slot, choice) {
          const who = choice === "self" ? [c] : [c, ...battle.alliesOf(c).filter(a => a !== c && !a.companionOf)].slice(0, 11);
          for (const a of who) battle.addEffect(a, "windWalkCloud", { source: c });
          battle.log(`${who.map(a => a.name).join(", ")} drift${who.length === 1 ? "s" : ""} onto the battlefield as clouds (Wind Walk).`, { actor: c });
        }
      }
    }),
    prefightOnly({
      name: "Teleportation Circle", level: 5, text: "Cast before the fight (1 minute): a circle under you opens a door to a permanent circle you know, until the end of your first turn. Anyone standing in it can step through and leave the fight.",
      extra: {
        prefight(battle, c) {
          const cells = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).filter(q => battle.grid.inBounds(q.x, q.y) && !battle.grid.isWall(q.x, q.y));
          const zone = battle.addZone({
            owner: c, name: "Teleportation Circle", cells, affectsAll: true, enter: false, endTurn: false,
            actionsFor(b, x) {
              return [{
                id: `teleport-circle-${zone.id}`, name: "Step through the Teleportation Circle", cost: "free", tags: ["basic"], target: { type: "none" },
                text: "Step into the circle's portal and leave the fight for good.",
                usable: (bb, a) => travelBlocked(bb, a) || (bb.inZone(zone, a) ? true : "Not in the circle"),
                async run(bb, a) { leaveAll(bb, [a], "steps through the teleportation circle and leaves the fight."); },
                estimate: () => 0
              }];
            }
          });
          battle.addEffect(c, "circleOpen", { source: c, ends: { id: c.id, at: "end" }, data: { zoneId: zone.id } });
          battle.log(`A teleportation circle glows under ${c.name}.`, { actor: c });
        }
      }
    })
  ];

  Arena.Spells.add(list);
  Arena.SpellsTravel = { wallLook, isTree, isStone, freeNear, squaresNear, travelBlocked };
})();
