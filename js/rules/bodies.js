(function () {
  "use strict";
  const REVIVIFY_ROUNDS = 10;

  const Bodies = {
    REVIVIFY_ROUNDS,

    isBody(c) { return !!c && c.dead && !c.lost && !c.departed && !c.dust && !c.noBody; },

    at(battle, x, y) {
      return battle.combatants.filter(c => Bodies.isBody(c) && battle.covers(c, x, y)).sort((a, b) => (b.diedRound || 0) - (a.diedRound || 0));
    },

    leavesBody(c) {
      if (c.lost || c.departed || c.dust || c.ownerOfDouble || c.template?.illusory) return false;
      if (c.template?.vanishes) return false;
      if (c.effects?.some(e => e.key === "summoned")) return false;
      return true;
    },

    wasUndead(c) { return /undead/i.test(c.template?.type || ""); },

    roundsLeft(battle, c) {
      if (!Bodies.isBody(c)) return 0;
      if (c.repose != null) return c.repose;
      return Math.max(0, (c.diedRound ?? battle.round) + REVIVIFY_ROUNDS - battle.round);
    },

    canRevive(battle, actor, t, opts = {}) {
      if (!Bodies.isBody(t)) return t.dust ? "Turned to dust" : "No body to revive";
      if (battle.hostile(actor, t)) return "Its spirit refuses you";
      if (opts.minute && Bodies.roundsLeft(battle, t) <= 0) return "Dead for more than a minute";
      if (opts.notUndead && Bodies.wasUndead(t)) return "It was Undead";
      return true;
    },

    describe(battle, c) {
      if (c.dust) return "Turned to dust";
      const left = Bodies.roundsLeft(battle, c);
      const clock = c.repose != null ? `Gentle Repose: Revivify still works (${left} round${left === 1 ? "" : "s"} left)`
        : left > 0 ? `Revivify: ${left} round${left === 1 ? "" : "s"} left` : "Too long dead for Revivify";
      return `Dead · ${clock}`;
    },

    worth(c) {
      const cr = String(c.template.cr ?? "0"), frac = cr.split("/");
      const level = c.kind === "hero" ? (c.template.level || 1) : frac.length === 2 ? frac[0] / frac[1] : Number(cr) || 0;
      return 12 + Math.min(40, c.maxHp / 4) + Math.min(30, level * 2);
    }
  };

  Arena.Bodies = Bodies;
})();
