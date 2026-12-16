(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;

  const eaterOf = (b, c) => (c?._insideOf ? b.byId(c._insideOf) : null);
  const insideOf = (b, eater) => b.combatants.filter(x => !x.dead && x._insideOf === eater.id);
  const turnKey = b => `${b.round}:${b.current()?.id}`;
  const rollParts = parts => Object.fromEntries(Object.entries(parts || {}).map(([type, dice]) => [type, D().roll(dice).total]));

  function sync(b, eater) {
    for (const x of insideOf(b, eater)) { x.x = eater.x; x.y = eater.y; x.z = eater.z || 0; }
  }

  function spotOutside(b, eater, c, within = 5) {
    let best = null;
    const n = Math.ceil(Math.max(within, 30) / 5) + (eater.size || 1);
    for (let y = eater.y - n; y <= eater.y + n; y++) for (let x = eater.x - n; x <= eater.x + n; x++) {
      if (!b.grid.inBounds(x, y)) continue;
      const d = b.distance(eater, { x, y, z: 0, size: c.size || 1 });
      if (d < 5 || !b.canStandAt(c, x, y, 0)) continue;
      if (!best || d < best.d) best = { x, y, d };
    }
    return best;
  }

  function swallow(b, eater, target, cfg = {}) {
    for (const g of target.effects.filter(e => e.key === "grappled" && e.sourceId === eater.id)) b.removeEffect(target, g);
    target._insideOf = eater.id;
    target.x = eater.x; target.y = eater.y; target.z = eater.z || 0;
    const e = b.addEffect(target, cfg.engulf ? "engulfed" : "swallowed", { source: eater, ends: cfg.ends || null, data: { ...cfg } });
    if (!e) { target._insideOf = null; return false; }
    if (cfg.blind) b.addEffect(target, "blinded", { source: eater, data: { insideBlind: true } });
    b.log(`${eater.name} ${cfg.engulf ? "engulfs" : "swallows"} ${target.name}!`, { actor: eater });
    b.changed();
    return true;
  }

  function releaseAll(b, eater, why) {
    const list = insideOf(b, eater);
    if (list.length && why) b.log(why, { actor: eater });
    for (const x of list) for (const e of x.effects.filter(e => (e.key === "swallowed" || e.key === "engulfed") && e.sourceId === eater.id)) b.removeEffect(x, e);
  }

  async function digest(b, eater, x, e) {
    if (!e.data.damage || x.dead) return;
    await b.damage(x, rollParts(e.data.damage), { attacker: eater, source: { name: e.data.label || "Digestion" } });

    if (e.data.dissolve && !x.dead && x.hp <= 0) b.kill(x, `${x.name} ${e.data.dissolve}.`);
  }

  const insideDef = engulf => ({
    ...Arena.Effects.def("restrained"), conditionKey: "restrained",
    name: engulf ? "Engulfed" : "Swallowed", tone: "bad", untargetable: true, mute: engulf || undefined,
    text: engulf
      ? "Engulfed: Restrained, Total Cover against everything outside, can't cast spells with a Verbal component, and moves with the creature that engulfed it."
      : "Swallowed: Restrained, Total Cover against everything outside (it can only attack the creature that swallowed it), and it takes digestion damage.",
    pocket: e => `inside-${e.sourceId}`,

    targetMods(ctx, e) { if (e.data.eaterAdv && ctx.attacker?.id === e.sourceId) ctx.adv("inside it"); },

    grantsActions: e => e.data.breakOut ? [{
      id: "escape-inside", name: `Escape (${engulf ? "engulfed" : "swallowed"})`, cost: "action", tags: ["feature"], target: { type: "none" },
      text: `Make a DC ${e.data.breakOut.dc} Strength (Athletics) check: on a success you get out into the nearest unoccupied space.`,
      async run(b, c) {
        const r = await b.abilityCheck(c, "str", e.data.breakOut.dc, { skill: "athletics", label: "Escape" });
        if (r.success) { b.removeEffect(c, c.effects.find(x => x === e)); b.log(`${c.name} struggles free.`, { actor: c }); }
      },
      estimate: () => 20
    }] : [],
    async onTurnStart(b, c, e) {
      const eater = b.byId(e.sourceId);
      if (!eater || eater.dead) { b.removeEffect(c, e); return; }
      sync(b, eater);
      if (e.data.when === "targetStart") await digest(b, eater, c, e);

    },

    async onTurnEnd(b, c, e) {
      const eater = b.byId(e.sourceId);
      if (!eater || eater.dead || !e.data.threshold) return;
      const gut = eater._gut;
      if (!gut || gut.key !== turnKey(b) || gut.n < e.data.threshold || gut.checked) return;
      gut.checked = true;
      const s = await b.savingThrow(eater, "con", e.data.dc, { label: "Regurgitate" });
      if (!s.success) releaseAll(b, eater, `${eater.name} regurgitates what it swallowed!`);
    },
    onRemove(b, c, e) {
      const eater = b.byId(e.sourceId);
      c._insideOf = null;
      for (const x of c.effects.filter(x => x.key === "blinded" && x.sourceId === e.sourceId && x.data?.insideBlind)) b.removeEffect(c, x);
      if (c.dead || c.departed) return;
      if (eater) {
        const p = spotOutside(b, eater, c, e.data.within || 5);
        if (p) { c.x = p.x; c.y = p.y; c.z = 0; }
      }
      if (e.data.prone !== false && !c.dead) b.addEffect(c, "prone", { source: eater || c });
      b.log(`${c.name} is out of ${eater ? eater.name : "its prison"}.`, { actor: c });
      b.changed();
    }
  });
  Arena.Effects.add({ swallowed: insideDef(false), engulfed: insideDef(true) });

  Arena.Features.add([{
    id: "swallower", name: "Swallower",
    text: "Creatures it swallows or engulfs are inside it: Total Cover from outside, moving with it, taking its digestion damage.",
    async onTurnStart(b, me) {
      sync(b, me);
      for (const x of insideOf(b, me)) {
        const e = x.effects.find(e => (e.key === "swallowed" || e.key === "engulfed") && e.sourceId === me.id);
        if (e?.data.when === "eaterStart") await digest(b, me, x, e);
      }
    },
    async onTurnEnd(b, me) {
      for (const x of insideOf(b, me)) {
        const e = x.effects.find(e => (e.key === "swallowed" || e.key === "engulfed") && e.sourceId === me.id);
        if (!e || e.data.when !== "eaterEnd") continue;

        if (e.data.once && (e.data.turns = (e.data.turns || 0) + 1) < 2) continue;
        await digest(b, me, x, e);
        if (e.data.once && !x.dead && x.effects.includes(e)) { b.removeEffect(x, e); b.log(`${me.name} spits ${x.name} out.`, { actor: me }); }
      }
    },
    afterDamagedBy(b, me, attacker, dealtByType) {
      if (!attacker || attacker._insideOf !== me.id) return;
      const key = turnKey(b), n = Object.values(dealtByType || {}).reduce((s, v) => s + v, 0);
      if (me._gut?.key !== key) me._gut = { key, n: 0 };
      me._gut.n += n;
    },
    onDeath(b, me) { releaseAll(b, me, `The creatures inside ${me.name} crawl out.`); }
  }]);

  function action({ id = "swallow", name = "Swallow", cost = "action", ability = null, dc = 10, now = null, maxRank = 3, max = 1, cfg, text, grappled = true, resource }) {
    const full = (b, me) => insideOf(b, me).length >= max;
    return {
      id, name, cost, resource, tags: ["feature"], target: { type: "creature", who: "enemy", range: 5 }, text,
      validTarget(b, me, x) {
        if (x === me) return "Not itself";
        if (grappled && !x.effects.some(e => e.key === "grappled" && e.sourceId === me.id)) return "Must be grappled by it";
        if (!now && R().sizeRank(x) > maxRank) return "Too big to swallow";
        if (!now && full(b, me)) return "It can't hold any more";
        return true;
      },
      async run(b, me, sel) {
        const x = sel.targets?.[0];
        if (!x || x.dead) return;
        if (ability) {
          const s = await b.savingThrow(x, ability, dc, { label: name, by: me });
          if (s.success) { b.log(`${x.name} avoids being swallowed.`, { actor: me }); return; }
        }
        if (now) await b.damage(x, rollParts(now), { attacker: me, source: { name } });
        if (x.dead || !R().isAlive(x) || R().sizeRank(x) > maxRank || full(b, me)) return;
        swallow(b, me, x, cfg);
      },
      estimate: (b, me, sel) => sel.targets?.[0] && b.hostile(me, sel.targets[0]) ? 15 : 0
    };
  }

  Arena.Swallow = { swallow, action, releaseAll, insideOf, eaterOf, sync, spotOutside };
})();
