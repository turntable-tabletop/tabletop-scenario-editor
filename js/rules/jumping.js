(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry;

  const hasFeature = (c, id) => c.features.some(f => f.id === id) || (c.template?.features || []).includes(id);

  const boostReady = c => !c.turn?.used?.jumpBoost && R().hookSources(c).some(({ owner }) => owner.jumpBoost);

  const Jumping = {

    distance(battle, c) {
      const score = hasFeature(c, "second-story-work") ? Math.max(c.abilities.str, c.abilities.dex) : c.abilities.str;
      const running = (c.turn?.runUp || 0) >= (hasFeature(c, "athlete") ? 5 : 10);
      let feet = running ? score : Math.floor(score / 2);
      if (R().hasEffect(c, "peerlessAthlete")) feet += 10;

      if (running) feet += R().hookSources(c).reduce((s, { owner }) => s + (owner.runningLongJump || 0), 0);
      if (c.turn?.jumpDoubled) feet *= 2;
      feet = Math.floor(feet / 5) * 5;
      const boost = boostReady(c);
      return { feet: boost ? Math.max(feet, 30) : feet, normal: feet, running, boost };
    },

    path(c, p) {
      return G().cellsOnLine({ x: c.x, y: c.y, size: 1 }, { x: p.x, y: p.y, size: 1 }).slice(1);
    },

    cost(battle, c, feet) {
      const d = this.distance(battle, c);
      return d.boost && feet <= 30 && feet > 10 ? 10 : feet;
    },

    check(battle, c, p) {
      if (c.kind !== "hero") return "Only player characters jump";
      if (Arena.Geometry.aloft(c)) return "You're in the air";
      if (R().levitation(c)) return "You're levitating";
      if (R().hasEffect(c, "prone")) return "Stand up first";
      if (!(R().walkSpeed(c) > 0)) return "Your Speed is 0";
      if (p.x === c.x && p.y === c.y) return "Pick another square";
      const feet = G().distanceFt({ x: c.x, y: c.y, size: c.size }, { x: p.x, y: p.y, size: c.size });
      const d = this.distance(battle, c);
      if (feet > d.feet) return `Too far: you can jump ${d.feet} ft${d.running ? "" : " standing (move 10 ft first for a running jump)"}`;
      if (this.cost(battle, c, feet) > battle.walkLeft(c)) return "Not enough movement left";
      return this.lineCheck(battle, c, p, feet);
    },

    lineCheck(battle, c, p, feet) {
      for (const s of this.path(c, p)) {
        for (const cell of G().footprint(s.x, s.y, c.size)) {
          if (!battle.grid.inBounds(cell.x, cell.y) || battle.grid.isWall(cell.x, cell.y)) return "A wall is in the way";
        }
        if (battle.combatants.some(o => o !== c && !o.dead && battle.hostile(c, o) && !R().isIncapacitated(o) && !battle.sharesSpace(c, o) && battle.occupies(o, { x: s.x, y: s.y, z: 0, h: G().heightFt(c) })))
          return "An enemy is in the way";
      }
      if (battle.grid.isPit(p.x, p.y) || !battle.canStandAt(c, p.x, p.y, 0)) return "You can't land there";
      if (battle.grid.heights && (this.path(c, p).some(s => battle.grid.standZ(s.x, s.y, c.size) !== (c.z || 0)))) return "The ground isn't level on the way (raised ground or stairs)";
      if (this.path(c, p).some(s => battle.grid.isLowWall(s.x, s.y) && !(s.x === p.x && s.y === p.y)) && feet < 20) return "Too short a jump to clear the low wall (20 ft or more)";
      return true;
    },

    async jump(battle, c, p, leap = null) {
      const feet = G().distanceFt({ x: c.x, y: c.y, size: c.size }, { x: p.x, y: p.y, size: c.size });
      const cost = leap ? Math.min(feet, leap.cost) : this.cost(battle, c, feet);
      if (leap) battle.log(`${c.name} leaps ${feet} ft (${leap.label || "Leap"}, for ${cost} ft of movement).`, { actor: c });
      else {
        if (cost < feet) c.turn.used.jumpBoost = true;
        const d = this.distance(battle, c);
        battle.log(`${c.name} makes a ${d.running ? "running" : "standing"} long jump (${feet} ft${cost < feet ? `, for ${cost} ft of movement` : ""}).`, { actor: c });
      }

      const steps = this.path(c, p);
      let path = [];
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];

        if (battle.grid.isLowWall(s.x, s.y) && i < steps.length - 1) {
          const r = await battle.abilityCheck(c, "str", 10, { skill: "athletics", label: "Clear the low wall" });
          if (!r.success) { battle.log(`${c.name} hits the low wall and stops.`, { actor: c }); break; }
        }
        path.push({ x: s.x, y: s.y, z: 0, cost: Math.round(cost * (i + 1) / steps.length) });
      }

      while (path.length && !battle.canStandAt(c, path[path.length - 1].x, path[path.length - 1].y, 0)) path.pop();
      c._jumping = true;
      try { await battle.moveAlong(c, path); } finally { c._jumping = false; }
      c.turn.runUp = 0; c.turn.runFrom = Math.max(0, (c.turn.visited?.length || 1) - 1);

      if (R().isActive(c) && !Arena.Geometry.aloft(c) && G().footprint(c.x, c.y, c.size).some(q => battle.grid.isDifficult(q.x, q.y) || (battle.grid.isWater(q.x, q.y) && !(R().swimSpeed(c) > 0) && !R().effectDefs(c).some(x => x.def.waterWalk)))) {
        const r = await battle.abilityCheck(c, "dex", 10, { skill: "acrobatics", label: "Land the jump" });
        if (!r.success) { battle.addEffect(c, "prone", { source: c }); battle.log(`${c.name} lands badly and falls Prone.`, { actor: c }); }
      }

      if (!leap && R().isActive(c)) await battle.runHooks("afterLongJump", c);
      battle.changed();
    }
  };

  Jumping.leapAction = function ({ feet, cost, label = "Leap" }) {
    const ready = (b, c) => Arena.Geometry.aloft(c) ? "It's in the air" : R().hasEffect(c, "prone") ? "Stand up first"
      : !(R().walkSpeed(c) > 0) ? "Its Speed is 0" : b.walkLeft(c) < cost ? `Needs ${cost} ft of movement` : true;
    const valid = (b, c, p) => {
      const r = ready(b, c);
      if (r !== true) return r;
      if (p.x === c.x && p.y === c.y) return "Pick another square";
      if (G().distanceFt({ x: c.x, y: c.y, size: c.size }, { x: p.x, y: p.y, size: c.size }) > feet) return `Too far: it leaps up to ${feet} ft`;
      return Jumping.lineCheck(b, c, p, feet);
    };
    const reach = c => Math.max(5, ...c.actions.filter(a => a.weapon && a.tags?.includes("melee")).map(a => a.weapon.reach || 5));
    return {
      id: "leap", name: label, cost: "bonus", tags: ["feature", "movement"], target: { type: "point", range: feet },
      text: `Jumps up to ${feet} feet in a straight line for ${cost} feet of movement (over difficult terrain, water and pits, not over enemies; leaving an enemy's reach still provokes).`,
      usable: ready,
      validPoint: (b, c, p) => valid(b, c, p),
      async run(b, c, sel) { await Jumping.jump(b, c, sel.point, { cost, label }); },

      candidatePoints(b, c) {
        const out = [], r = reach(c), walk = b.walkLeft(c) - cost;
        for (const e of b.enemiesOf(c)) {
          if (!R().isActive(e) || b.distance(c, e) <= r + walk || b.distance(c, e) > feet + r) continue;
          for (let y = e.y - c.size; y <= e.y + e.size; y++) for (let x = e.x - c.size; x <= e.x + e.size; x++) {
            if (!battleIn(b, x, y) || b.distance({ x, y, z: 0, size: c.size }, e) > r) continue;
            if (!out.some(q => q.x === x && q.y === y)) out.push({ x, y, z: 0 });
          }
        }
        return out;
      },
      estimate(b, c, sel) {
        const p = sel.point;
        if (!p || b.enemiesOf(c).some(e => R().isActive(e) && b.distance(c, e) <= reach(c))) return 0;
        return b.enemiesOf(c).some(e => R().isActive(e) && b.distance({ x: p.x, y: p.y, z: 0, size: c.size }, e) <= reach(c)) ? 6 : 0;
      }
    };
  };
  const battleIn = (b, x, y) => b.grid.inBounds(x, y);

  Jumping.parseLeap = text => {
    const m = String(text || "").match(/(?:jumps? up to (\d+) feet|A (\d+)-foot jump)[^.]*?(\d+) feet of movement/i);
    return m ? { feet: Number(m[1] || m[2]), cost: Number(m[3]) } : null;
  };
  Arena.Jumping = Jumping;

  Arena.Features.add([{ id: "jump-boost", name: "Springing", jumpBoost: true, text: "Once on each of your turns, you can jump up to 30 feet by spending only 10 feet of movement." }]);
})();
