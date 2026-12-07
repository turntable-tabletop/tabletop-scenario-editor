(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;

  const Kit = {

    text: (id, name, text) => ({ id, name, text }),

    byLevel(lvl, table) {
      let v;
      for (const [l, x] of Object.entries(table).sort((a, b) => a[0] - b[0])) if (lvl >= Number(l)) v = x;
      return v;
    },

    column(table) { return Array.from({ length: 20 }, (_, i) => Kit.byLevel(i + 1, table) || 0); },

    dc: (c, ability) => 8 + R().abilityMod(c, ability) + c.prof,

    lvl: (c, classId) => R().classLevel(c, classId),

    async askUse(battle, c, title, question, ai = true) {
      return (await battle.ask(c, {
        title, text: question,
        options: [{ id: "yes", label: "Use it", primary: true }, { id: "no", label: "Not now" }],
        ai: () => (typeof ai === "function" ? ai() : ai) ? "yes" : "no"
      })) === "yes";
    },

    spend(c, key, n = 1) {
      const r = c.resources[key];
      if (!r || r.left < n) return false;
      r.left -= n;
      return true;
    },
    has: (c, key, n = 1) => (c.resources[key]?.left || 0) >= n,

    validTeleport(battle, actor, p, range) {
      if (!battle.canStandAt(actor, p.x, p.y)) return "Occupied";
      if (battle.distance(actor, { x: p.x, y: p.y, size: 1 }) > range) return "Out of range";
      return Arena.Geometry.lineOfSight(battle.grid, actor, { x: p.x, y: p.y, size: 1 }) ? true : "No line of sight";
    },

    near(battle, a, b, ft) { return battle.distance(a, b) <= ft && Arena.Geometry.lineOfSight(battle.grid, a, b); },

    bestWeapon(battle, me, target, meleeOnly = false) {
      return me.actions.filter(x => x.weapon && !x.weapon.offhand && x.cost === "attack" && (!meleeOnly || x.tags?.includes("melee")) && x.validTarget(battle, me, target) === true)
        .sort((x, y) => y.estimate(battle, me, { targets: [target] }) - x.estimate(battle, me, { targets: [target] }))[0] || null;
    },

    async strike(battle, me, target, meleeOnly = false) {
      const w = Kit.bestWeapon(battle, me, target, meleeOnly);
      if (!w) return false;
      await w.run(battle, me, { targets: [target], opportunity: true });
      return true;
    },

    squareNear(battle, c, anchor, ft = 5) {
      let best = null;
      const g = battle.grid;
      const box = Arena.Geometry.boxAround(g, anchor, ft + ((c.size || 1) - 1) * 5);
      for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) {
        const p = { x, y, z: 0, size: c.size };
        if (battle.distance(p, anchor) > ft || !battle.canStandAt(c, x, y, 0)) continue;
        const d = battle.distance(p, c);
        if (!best || d < best.d) best = { x, y, d };
      }
      return best;
    },

    fightingStyles(extra = []) { return [...Arena.BuildRules.fightingStyleOptions, ...extra]; },

    roll: expr => D().roll(expr)
  };

  Arena.ClassKit = Kit;
})();
