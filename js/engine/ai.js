(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry;
  const isValid = (...a) => Arena.Actions.isValidTarget(...a) === true;

  const knownEnemies = (battle, c) => battle.enemiesOf(c).filter(e => !R().effectDefs(e).some(x => x.def.appearsDead) && (!Arena.Hiding.isHidden(e) ||
    battle.alliesOf(c, true).some(a => R().isActive(a) && Arena.Vision.canSee(battle, a, e))));

  function prefersRange(c) {
    if (c.spellcasting?.ability === "int") return true;
    const hasRanged = c.actions.some(a => a.tags?.includes("ranged") && a.tags?.includes("weapon"));
    return hasRanged && c.abilities.dex >= c.abilities.str;
  }

  function threatened(battle, c, pos) {
    return battle.enemiesOf(c).some(e => R().isActive(e) && !R().isIncapacitated(e) && battle.distance(pos, e) <= 5);
  }

  function riskOfMoving(battle, c, pos) {
    c = battle.mover(c);
    if (c.turn?.disengaged || (pos.x === c.x && pos.y === c.y && (pos.z ?? c.z) === c.z)) return 0;
    const target = { x: pos.x, y: pos.y, z: pos.z ?? c.z, size: c.size };
    return battle.enemiesOf(c).filter(e =>
      R().canReact(e) && battle.distance(e, c) <= battle.reachOf(e) && battle.distance(e, target) > battle.reachOf(e)
    ).length * 6;
  }

  function targetWeight(battle, c, t) {
    if (!battle.hostile(c, t)) return 1;
    if (t.hp <= 0) return 0.15;
    return 1 + (1 - t.hp / t.maxHp) * 0.5;
  }

  function score(battle, c, action, sel, pos) {
    if (!action.estimate) return -Infinity;
    let value = action.estimate(battle, c, sel, pos);
    if (!(value > 0)) return -Infinity;

    const targets = sel.targets || [];
    if (targets.length && targets.every(t => battle.hostile(c, t)) && !action.tags?.includes("heal")) {
      const perTarget = new Map();
      for (const t of targets) {
        const one = targets.length === 1 ? value : action.estimate(battle, c, { ...sel, targets: [t] }, pos);
        perTarget.set(t, (perTarget.get(t) || 0) + one);
      }
      value = 0;
      for (const [t, dmg] of perTarget) {
        value += Math.min(dmg, t.hp + 3) * targetWeight(battle, c, t);
        if (dmg >= t.hp && t.hp > 0) value += 3;
      }
    }
    if (action.level > 0) value -= action.level * 1.5;
    value -= riskOfMoving(battle, c, pos);
    value -= (pos.cost || 0) * 0.02;
    if (prefersRange(c) && threatened(battle, c, pos)) value -= 2;
    if (prefersRange(c) && R().flySpeed(c) > 0 && aboveTheFray(battle, c, pos)) value += 1.5;
    return value;
  }

  function aboveTheFray(battle, c, pos) {
    const p = { x: pos.x, y: pos.y, z: pos.z ?? c.z, size: c.size };
    const grounded = battle.enemiesOf(c).filter(e => R().isActive(e) && !(R().flySpeed(e) > 0));

    return grounded.length > 0 && grounded.every(e => (p.z || 0) > (e.z || 0) && battle.distance({ ...p, x: e.x, y: e.y }, e) > battle.reachOf(e));
  }

  function candidateSpaces(battle, c, map) {
    const spaces = map.spaces().filter(p => (p.x !== c.x || p.y !== c.y || p.z !== c.z) && map.canStop(p.x, p.y, p.z));
    if (!(R().flySpeed(c) > 0)) return spaces;
    const heights = new Set([c.z || 0, 0]);
    for (const e of knownEnemies(battle, c)) {
      if (!R().isActive(e)) continue;
      const top = (e.z || 0) + e.size * 5;
      heights.add(e.z || 0).add(top).add(top + battle.reachOf(e));
    }
    return spaces.filter(p => heights.has(p.z) || p.z === battle.grid.standZ(p.x, p.y, c.size));
  }

  function pickMulti(battle, c, action, pos, slot) {
    const count = action.target.count(c, slot);
    const candidates = battle.combatants.filter(t => !t.dead && isValid(battle, c, action, t, pos));
    if (!candidates.length) return null;
    if (action.target.who === "ally") {
      const sorted = candidates.filter(t => R().isActive(t) || action.id === "aid")
        .sort((a, b) => battle.distance(pos, a) - battle.distance(pos, b));
      const picks = [];
      for (const t of sorted) if (picks.length < count && (action.target.validWith?.(battle, c, t, picks) ?? true) === true) picks.push(t);
      return picks;
    }
    const remaining = new Map(candidates.map(t => [t, t.hp]));
    const picks = [];
    for (let i = 0; i < count; i++) {
      let best = null, bestVal = -1;
      for (const t of candidates) {
        if (action.target.distinct && picks.includes(t)) continue;
        if ((action.target.validWith?.(battle, c, t, picks) ?? true) !== true) continue;
        const per = action.estimate(battle, c, { targets: [t], slotLevel: slot }, pos);
        const left = remaining.get(t);
        const val = Math.min(per, Math.max(0, left)) * targetWeight(battle, c, t) + (left > 0 && per >= left ? 2 : 0);
        if (val > bestVal) { bestVal = val; best = t; }
      }
      if (!best) break;
      picks.push(best);
      remaining.set(best, remaining.get(best) - action.estimate(battle, c, { targets: [best], slotLevel: slot }, pos));
    }
    return picks;
  }

  function bestPlan(battle, c) {
    const map = battle.movementMapFor(c);
    const here = { x: c.x, y: c.y, z: c.z, cost: 0 };
    const positions = [here, ...candidateSpaces(battle, c, map)];

    let best = null;
    const consider = (action, sel, pos) => {
      const s = score(battle, c, action, sel, pos);
      if (s > (best?.score ?? 0.5)) best = { action, sel, pos, score: s };
    };
    const skyward = prefersRange(c) && R().flySpeed(c) > 0 && !aboveTheFray(battle, c, here);

    for (const action of battle.actionsOf(c)) {
      if (action.cost === "reaction" || action.noArena || ["dash", "disengage", "dodge", "stand"].includes(action.id)) continue;

      let slot, free;
      if (action.level > 0) {
        slot = action.slotless ? null : R().lowestSlot(c, action.level);
        free = !slot;
      }
      const useOpts = { slotLevel: slot || undefined, free };
      if (battle.canUse(c, action, useOpts) !== true) continue;
      const sel0 = { slotLevel: slot || undefined, free };
      const type = action.target?.type || "none";

      if (type === "none" || type === "self") {
        consider(action, { ...sel0, targets: [c] }, here);
      } else if (type === "creature") {
        for (const t of battle.combatants) {
          if (t.dead && !action.targetDead) continue;

          const fromHere = isValid(battle, c, action, t, here);
          const tryAll = !fromHere || (action.tags?.includes("ranged") && threatened(battle, c, here)) || action.tags?.includes("melee")
            || (skyward && action.tags?.includes("ranged"));
          for (const pos of tryAll ? positions : [here]) {
            if (isValid(battle, c, action, t, pos)) consider(action, { ...sel0, targets: [t] }, pos);
          }
        }
      } else if (type === "multi") {
        const picks = pickMulti(battle, c, action, here, slot || action.level);
        if (picks?.length) consider(action, { ...sel0, targets: picks }, here);
      } else if (type === "cone" || type === "line" || type === "cube") {

        for (const e of knownEnemies(battle, c)) {
          if (battle.distance(c, e) > action.target.size + 5) continue;
          consider(action, { ...sel0, targets: [], point: { x: e.x, y: e.y, z: e.z } }, here);
        }
      } else if (type === "sphere" || type === "square") {

        for (const e of knownEnemies(battle, c)) {
          const p = { x: e.x, y: e.y, z: e.z };
          for (const pos of action.anyPosition ? positions : [here]) if (action.validPoint(battle, c, p, pos) === true) consider(action, { ...sel0, targets: [], point: p }, pos);
        }
      } else if (type === "point" && action.candidatePoints) {

        for (const p of action.candidatePoints(battle, c)) {
          for (const pos of action.anyPosition ? positions : [here]) if (action.validPoint(battle, c, p, pos) === true) consider(action, { ...sel0, targets: [], point: p }, pos);
        }
      }

    }
    return best;
  }

  function bestTargetFor(battle, c, action, sel0 = {}, pos = { x: c.x, y: c.y, z: c.z, cost: 0 }) {
    let best = null;
    const consider = sel => { const s = score(battle, c, action, sel, pos); if (s > (best?.score ?? 0.5)) best = { sel, score: s }; };
    const type = action.target?.type || "none";
    const from = { x: pos.x, y: pos.y, z: pos.z ?? c.z };
    if (type === "none" || type === "self") consider({ ...sel0, targets: [c] });
    else if (type === "creature") {
      for (const t of battle.combatants) if (!t.dead && isValid(battle, c, action, t, from)) consider({ ...sel0, targets: [t] });
    } else if (type === "multi") {
      const picks = pickMulti(battle, c, action, from, sel0.slotLevel || action.level);
      if (picks?.length) consider({ ...sel0, targets: picks });
    } else if (["cone", "line", "cube"].includes(type)) {
      for (const e of knownEnemies(battle, c)) if (battle.distance(pos, e) <= action.target.size + 5) consider({ ...sel0, targets: [], point: { x: e.x, y: e.y, z: e.z } });
    } else if (type === "sphere" || type === "square") {
      for (const e of knownEnemies(battle, c)) { const p = { x: e.x, y: e.y, z: e.z }; if (action.validPoint(battle, c, p, from) === true) consider({ ...sel0, targets: [], point: p }); }
    }
    return best;
  }

  function legendaryPlans(battle, m) {
    const plans = [];
    for (const o of m.template.legendary.options) {
      if (o.oncePerRound && m._legendaryUsed?.[o.name] === battle.round) continue;
      let action = null, sel0 = {};
      if (o.kind === "attack" || o.kind === "action") action = m.actions.find(a => a.id === o.actionId);
      else if (o.kind === "save") action = o.action;
      else if (o.kind === "spell") {
        action = Object.create(Arena.Spells.get(o.entry.spell));
        action.castWith = o.entry.castWith;
        if (o.entry.castLevel) action.castLevel = o.entry.castLevel;
        sel0 = { slotLevel: o.entry.castLevel || action.level, free: true };
      }
      if (!action || (action.resource && !(m.resources[action.resource]?.left > 0))) continue;
      let best = bestTargetFor(battle, m, action, sel0), move = null;
      if (o.move) {

        const map = battle.movementMapFor(m, Math.floor(R().speed(m) / 2));
        for (const p of candidateSpaces(battle, m, map)) {
          const b = bestTargetFor(battle, m, action, sel0, p);
          if (b && b.score > (best?.score ?? 0.5) + 0.5) { best = b; move = map.pathTo(p.x, p.y, p.z); }
        }
      }
      if (!best) continue;
      const t = best.sel.targets?.[0];
      plans.push({ option: o, action, sel: best.sel, score: best.score * (o.count || 1), count: o.count || 1, move, label: `${o.name}${t && t !== m ? ` → ${t.name}` : ""}` });
    }
    return plans.sort((a, b) => b.score - a.score);
  }

  async function advance(battle, c) {
    let enemies = knownEnemies(battle, c).filter(R().isActive);

    if (!enemies.length) enemies = battle.enemiesOf(c).filter(e => R().isActive(e) && battle.lastSeen?.[e.id]).map(e => ({ ...battle.lastSeen[e.id] }));
    if (!enemies.length || battle.movementLeft(c) <= 0) return;
    const size = c.spaceSize || c.size || 1;
    const gap = (x, y, z) => Math.min(...enemies.map(e => battle.distance({ x, y, z, size }, e)));

    const top = Math.max(c.z || 0, ...enemies.map(e => (e.z || 0) + G().heightFt(e)));
    const far = battle.movementMapFor(c, 999, {
      maxZ: Math.min(battle.grid.maxZ(size), top),
      goal: (x, y, z) => gap(x, y, z) <= 5,
      heuristic: (x, y, z) => Math.max(0, gap(x, y, z) - 5)
    });

    const dashFor = () => (battle.controlledMount(c) ? battle.actionsOf(c).find(a => a.id === "mount-dash" && battle.canUse(c, a) === true) || null : null)
      || battle.actionsOf(c).find(a => (a.id === "cunning-dash" || a.tags?.includes("bonus-dash")) && battle.canUse(c, a) === true)
      || battle.actionsOf(c).find(a => a.id === "dash" && battle.canUse(c, a) === true);
    if (far.reached) {
      const goal = far.reached;
      const path = far.pathTo(goal.x, goal.y, goal.z);
      if (goal.cost > battle.movementLeft(c)) {

        const dash = dashFor();
        if (dash) await battle.perform(c, dash, {});
      }

      await battle.moveAlong(c, path);
      return;
    }

    if (battle.grid.doors?.size && !c._breakingIn) {
      const through = battle.movementMapFor(c, 999, {
        maxZ: Math.min(battle.grid.maxZ(size), top),
        goal: (x, y, z) => gap(x, y, z) <= 5,
        heuristic: (x, y, z) => Math.max(0, gap(x, y, z) - 5),
        passDoor: d => Arena.Objects.opensOnTheWay(battle, battle.doorOpener(c), d) ? 0 : 20
      });
      if (through.reached) {
        const path = through.pathTo(through.reached.x, through.reached.y, through.reached.z);
        await battle.moveAlong(c, path);
        if (!R().isActive(c) || battle.over) return;
        const at = path.findIndex(p => p.x === c.x && p.y === c.y);
        const next = path[at + 1] || (at < 0 ? path[0] : null);
        const door = next && G().footprint(next.x, next.y, c.size).map(k => battle.grid.doorAt(k.x, k.y)).find(d => d && !d.open);
        if (door && Arena.Objects.reaches(battle, c, door) && c.turn.actionsLeft > 0) {
          await Arena.Objects.aiBreakThrough(battle, c, door);

          if (!battle.grid.isClosedDoor(door.x, door.y) && battle.movementLeft(c) > 0 && R().isActive(c) && !battle.over) {
            c._breakingIn = true;
            try { await advance(battle, c); } finally { c._breakingIn = false; }
          }
        }
        return;
      }
    }

    if ([...(battle.grid.spellObjects?.values() || [])].some(o => o.solid && o.hp > 0) && !c._breakingIn) {
      const route = battle.movementMapFor(c, 999, {
        maxZ: Math.min(battle.grid.maxZ(size), top),
        goal: (x, y, z) => gap(x, y, z) <= 5 && !G().footprint(x, y, size).some(k => battle.grid.get(k.x, k.y) === "wall"),
        heuristic: (x, y, z) => Math.max(0, gap(x, y, z) - 5),
        ...(battle.grid.doors?.size ? { passDoor: d => Arena.Objects.opensOnTheWay(battle, battle.doorOpener(c), d) ? 0 : 20 } : {}),
        passObject: o => Arena.Objects.smashCost(battle, c, o)
      });
      if (route.reached) {
        const path = route.pathTo(route.reached.x, route.reached.y, route.reached.z);

        const stop = path.findIndex(p => G().footprint(p.x, p.y, size).some(k => battle.grid.get(k.x, k.y) === "wall"));
        await battle.moveAlong(c, stop < 0 ? path : path.slice(0, stop));
        if (!R().isActive(c) || battle.over) return;
        const at = path.findIndex(p => p.x === c.x && p.y === c.y);
        const next = path[at + 1] || (at < 0 ? path[0] : null);
        const o = next && G().footprint(next.x, next.y, size).map(k => battle.grid.get(k.x, k.y) === "wall" ? Arena.Objects.spellAt(battle.grid, k.x, k.y) : null).find(Boolean);
        if (o && c.turn.actionsLeft > 0) {
          await Arena.Objects.aiSmash(battle, c, o);
          if (battle.grid.get(next.x, next.y) !== "wall" && battle.movementLeft(c) > 0 && R().isActive(c) && !battle.over) {
            c._breakingIn = true;
            try { await advance(battle, c); } finally { c._breakingIn = false; }
          }
        }
        return;
      }
    }

    const closest = () => {
      const map = battle.movementMapFor(c);
      let best = null;
      for (const p of map.spaces()) {
        if (!map.canStop(p.x, p.y, p.z)) continue;
        const d = gap(p.x, p.y, p.z);
        if (!best || d < best.d || (d === best.d && p.cost < best.cost)) best = { ...p, d };
      }
      return best && best.d < gap(c.x, c.y, c.z || 0) ? { path: map.pathTo(best.x, best.y, best.z) } : null;
    };
    let step = closest();
    if (!step) return;
    const dash = dashFor();
    if (dash) { await battle.perform(c, dash, {}); step = closest() || step; }
    if (R().isActive(c) && !battle.over) await battle.moveAlong(c, step.path);
  }

  async function kite(battle, c) {
    if (!prefersRange(c) || !threatened(battle, c, c) || battle.movementLeft(c) <= 0) return;
    if (!battle.mover(c).turn.disengaged) {

      const steering = !!battle.controlledMount(c);
      const dis = battle.actionsOf(c).find(a => a.tags?.includes("disengage") && (a.id === "mount-disengage") === steering && battle.canUse(c, a) === true);
      if (!dis) return;
      await battle.perform(c, dis, {});
    }
    const map = battle.movementMapFor(c);
    const enemies = knownEnemies(battle, c).filter(R().isActive);
    let best = null;
    for (const { x, y, z } of candidateSpaces(battle, c, map)) {
      const pos = { x, y, z, size: c.size };

      if (!enemies.some(e => G().lineOfSight(battle.grid, pos, e))) continue;
      const d = Math.min(...enemies.map(e => battle.distance(pos, e)));
      if (!best || d > best.d) best = { x, y, z, d };
    }
    if (best) await battle.moveAlong(c, map.pathTo(best.x, best.y, best.z));
  }

  async function takeTurn(battle, c) {

    if (c.companionOf && !c.turn.commanded) {

      for (const action of battle.actionsOf(c).filter(a => a.companionFree && a.cost === "action")) {
        if (battle.canUse(c, action, {}) !== true || c.turn.actionsLeft <= 0) continue;
        const plan = bestTargetFor(battle, c, action);
        if (plan && plan.score > 1) { await battle.perform(c, action, plan.sel); break; }
      }
      const dodge = battle.actionsOf(c).find(a => a.id === "dodge");
      if (threatened(battle, c, c) && dodge && battle.canUse(c, dodge) === true) await battle.perform(c, dodge, {});
      return;
    }
    const stand = battle.actionsOf(c).find(a => a.id === "stand");
    if (R().hasEffect(c, "prone") && battle.canUse(c, stand) === true) await battle.perform(c, stand, {});

    const old = !battle.mountOf(c) && c._lastMount && battle.byId(c._lastMount);
    const up = old && battle.actionsOf(c).find(a => a.id === "mount-up");
    if (up && battle.canUse(c, up) === true && Arena.Actions.isValidTarget(battle, c, up, old) === true) await battle.perform(c, up, { targets: [old] });

    if (prefersRange(c) && threatened(battle, c, c)) await kite(battle, c);

    let acted = await planLoop(battle, c);
    if (!battle.over && R().isActive(c) && !acted && c.turn.actionsLeft > 0) {

      await advance(battle, c);
      acted = await planLoop(battle, c);
    }

    if (!battle.over && R().isActive(c) && !acted && c.turn.actionsLeft > 0) await readyIfUseful(battle, c);
    if (!battle.over && R().isActive(c)) await kite(battle, c);

    const steed = battle.controlledMount(c);
    if (steed?.turn?.actionsLeft > 0 && !battle.over && R().isActive(c) && threatened(battle, steed, steed)) {
      const dodge = battle.actionsOf(c).find(a => a.id === "mount-dodge");
      if (dodge && battle.canUse(c, dodge) === true) await battle.perform(c, dodge, {});
    }
  }

  async function incapacitatedTurn(battle, c) {
    const stand = battle.actionsOf(c).find(a => a.id === "stand");
    if (R().hasEffect(c, "prone") && stand && battle.canUse(c, stand) === true) await battle.perform(c, stand, {});
    const turned = c.effects.find(e => e.key === "turned");
    const from = turned && battle.byId(turned.sourceId);
    if (!from || from.dead || battle.over) return;
    const map = battle.movementMapFor(c);
    let best = null, bestD = battle.distance(c, from);
    for (const p of candidateSpaces(battle, c, map)) {
      const d = battle.distance({ ...c, x: p.x, y: p.y, z: p.z ?? c.z }, from);
      if (d > bestD) { best = p; bestD = d; }
    }
    if (best) await battle.moveAlong(c, map.pathTo(best.x, best.y, best.z ?? c.z));
  }

  async function readyIfUseful(battle, c) {
    const Rd = Arena.Ready;
    const act = Rd && battle.actionsOf(c).find(a => a.id === "ready");
    if (!act || battle.canUse(c, act) !== true || Rd.readiedOf(c)) return;
    const foes = knownEnemies(battle, c).filter(e => R().isActive(e));
    if (!foes.length) return;
    const near = foes.reduce((x, y) => (battle.distance(c, y) < battle.distance(c, x) ? y : x));
    const attacks = Rd.attacksOf(battle, c);
    if (!attacks.length) return;
    const reachOf = a => a.target?.range || 5;

    if (battle.distance(c, near) > R().speed(near) * 2 + Math.max(...attacks.map(reachOf))) return;
    const est = a => (a.estimate ? a.estimate(battle, c, { targets: [near] }) || 0 : 0);
    const best = attacks.reduce((x, y) => (est(y) > est(x) ? y : x));
    c.turn.actionsLeft--;
    Rd.ready(battle, c, { action: best });
  }

  async function planLoop(battle, c) {
    let acted = false;
    for (let i = 0; i < 12 && !battle.over && !battle.aborted && R().isActive(c); i++) {
      const plan = bestPlan(battle, c);
      if (!plan) break;
      if (plan.pos.x !== c.x || plan.pos.y !== c.y || (plan.pos.z ?? c.z) !== c.z) {
        await battle.moveAlong(c, battle.movementMapFor(c).pathTo(plan.pos.x, plan.pos.y, plan.pos.z ?? c.z));
        if (!R().isActive(c) || battle.over) break;
      }

      const sel = plan.sel;
      if (sel.targets.length && plan.action.target?.type === "creature" && !isValid(battle, c, plan.action, sel.targets[0])) break;
      await battle.perform(c, plan.action, sel);
      if (sel.paidCost === "action" || sel.paidCost === "attack") acted = true;
      await battle.wait(350);
    }
    return acted;
  }

  Arena.AI = { takeTurn, incapacitatedTurn, bestPlan, prefersRange, bestTargetFor, legendaryPlans };
})();
