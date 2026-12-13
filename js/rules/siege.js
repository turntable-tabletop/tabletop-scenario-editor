(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice, O = () => Arena.Objects;

  const TYPES = {
    ballista:  { name: "Ballista", size: 2, ac: 15, hp: 50, load: 1, aim: 1, act: "Ballista Bolt", attack: { bonus: 6, range: [120, 480], damage: "3d10", type: "piercing" },
                 text: "A massive crossbow that fires heavy bolts." },
    cannon:    { name: "Cannon", size: 2, ac: 19, hp: 75, load: 1, aim: 1, act: "Cannonball", attack: { bonus: 6, range: [600, 2400], damage: "8d10", type: "bludgeoning" },
                 text: "Heavy iron balls fired with gunpowder or arcane power." },
    lightning: { name: "Lightning Cannon", size: 1, ac: 19, hp: 30, load: 0, aim: 1, act: "Lightning Ball", attack: { bonus: 6, range: [300, 1200], damage: "4d10", type: "lightning" },
                 text: "A small rune-inlaid bronze cannon on a tripod that launches balls of crackling electricity. It only needs aiming." },
    keg:       { name: "Keg Launcher", size: 2, ac: 15, hp: 30, load: 1, aim: 1, act: "Toxic Keg", arc: true, burst: { ability: "con", dc: 15, radius: 20, min: 30, range: 300, damage: "4d6", type: "poison" },
                 text: "A catapult that flings small kegs of toxic gas." },
    mangonel:  { name: "Mangonel", size: 2, ac: 15, hp: 100, load: 2, aim: 2, act: "Mangonel Stone", arc: true, attack: { bonus: 5, range: [200, 800], min: 60, damage: "5d10", type: "bludgeoning" },
                 text: "A catapult that hurls heavy stones in a high arc, so it can hit targets behind walls." },
    trebuchet: { name: "Trebuchet", size: 3, ac: 15, hp: 150, load: 2, aim: 2, act: "Trebuchet Stone", arc: true, attack: { bonus: 5, range: [300, 1200], min: 60, damage: "8d10", type: "bludgeoning" },
                 text: "A great counterweight catapult that throws its payload in a high arc, so it can hit targets behind walls." },
    ram:       { name: "Ram", size: 2, ac: 15, hp: 100, position: 3, act: "Ram", attack: { bonus: 8, reach: 5, damage: "3d10", type: "bludgeoning" },
                 text: "An iron-shod log hung in a roofed gallery, for battering through doors and barricades. Once in position it stays there." },
    cauldron:  { name: "Suspended Cauldron", size: 2, ac: 19, hp: 20, fill: 3, act: "Spill", blocks: false, spill: { ability: "dex", dc: 15, damage: "3d6", type: "fire" },
                 text: "An iron pot of boiling oil hung over a 10-foot square, tipped to spill on whoever is below. It must be refilled after each spill. Creatures can walk under it." }
  };

  function weapon(o = {}) {
    const type = TYPES[o.type] ? o.type : "ballista", t = TYPES[type];
    const facing = ["n", "e", "s", "w"].includes(o.facing) ? o.facing : "n";
    return { kind: "siege", type, size: t.size, hp: o.hp ?? t.hp, maxHp: t.hp, prep: o.prep || 0, blocks: t.blocks !== false, facing };
  }
  const def = w => TYPES[w.type];
  const name = w => def(w).name;

  const need = w => { const t = def(w); return (t.load || 0) + (t.aim || 0) + (t.position || 0) + (t.fill || 0); };
  const ready = w => w.prep >= need(w);
  const intact = (battle, w) => !!battle.grid.siege?.includes(w);

  function step(w) {
    const t = def(w);
    if (t.position) return "Position";
    if (t.fill) return "Fill";
    return w.prep < (t.load || 0) ? "Load" : "Aim";
  }

  function stateText(w) {
    const t = def(w);
    if (ready(w)) return t.position ? "in position: ready to ram" : t.fill ? "full: ready to spill" : "loaded and aimed: ready to fire";
    if (t.position) return `positioning (${w.prep}/${t.position})`;
    if (t.fill) return w.prep ? `filling (${w.prep}/${t.fill})` : "empty";
    const load = t.load || 0;
    const parts = [load ? (w.prep >= load ? "loaded" : `not loaded${load > 1 ? ` (${w.prep}/${load})` : ""}`) : null,
      w.prep > load ? `aiming (${w.prep - load}/${t.aim})` : "not aimed"];
    return parts.filter(Boolean).join(", ");
  }

  const origin = w => ({ x: w.x, y: w.y, z: 0, size: w.size, siege: true, name: name(w).toLowerCase() });

  function crewCheck(battle, c, w, from = c) {
    if (!intact(battle, w)) return "Destroyed";
    if (!O().handles(c)) return "Can't work a siege weapon";
    const pos = { ...c, x: from.x, y: from.y, z: from.z ?? c.z };
    return battle.distance(pos, origin(w)) <= 5 ? true : `Stand within 5 feet of the ${name(w).toLowerCase()}`;
  }
  const openSky = battle => battle.grid.ceiling == null;

  function spotted(battle, c, target) {
    const V = Arena.Vision;
    return battle.alliesOf(c, true).some(a => R().isActive(a) && (target.effects ? V.canSee(battle, a, target) : G().lineOfSight(battle.grid, a, { x: target.x, y: target.y, size: 1 })));
  }

  function canHit(battle, c, w, target) {
    const t = def(w), a = t.attack, o = origin(w);
    const d = battle.distance(o, target);
    if (a.reach) { if (d > a.reach) return "Out of reach"; }
    else {
      if (d > a.range[1]) return "Out of range";
      if (a.min && d < a.min) return `Too close (it can't hit within ${a.min} ft)`;
    }
    if (G().lineOfSight(battle.grid, o, target) && !G().effectBlocked(battle.grid, o, target)) return true;
    if (t.arc && openSky(battle) && spotted(battle, c, target)) return true;
    const blocked = G().effectBlocked(battle.grid, o, target);
    return blocked ? G().BLOCKED_BY[blocked] : "No line of sight";
  }

  function spend(w) { if (!def(w).position) w.prep = 0; }

  const weaponsNear = (battle, c, from = c) => (battle.grid.siege || []).filter(w => crewCheck(battle, c, w, from) === true);

  const WORK = {
    id: "siege-work", name: "Crew a Siege Weapon", cost: "action", tags: ["basic", "siege"],
    target: { type: "point", range: 5 }, hideUnusable: true, anyPosition: true,
    text: "Utilize action: load, aim, position or fill a siege weapon within 5 feet (one step). When it's ready, anyone crewing it can fire it with its own action.",
    pointLabel: w => w?.kind === "siege" ? `${step(w)} the ${name(w).toLowerCase()} (${w.prep + 1}/${need(w)})` : "Crew a siege weapon",
    summary: () => "load, aim, position or fill",
    usable(battle, actor) {
      if (!battle.grid.siege?.length) return "No siege weapons on this map";
      const near = weaponsNear(battle, actor);
      if (!near.length) return "No siege weapon within 5 feet";
      return near.some(w => !ready(w)) ? true : "It's ready: fire it";
    },
    validPoint(battle, actor, p, from = actor) {
      const w = p && battle.grid.siegeAt(p.x, p.y);
      if (!w) return "No siege weapon there";
      const ok = crewCheck(battle, actor, w, from);
      if (ok !== true) return ok;
      return ready(w) ? "It's ready: fire it" : true;
    },
    candidatePoints: battle => (battle.grid.siege || []).filter(w => !ready(w)).map(w => ({ x: w.x, y: w.y })),
    async run(battle, actor, sel) {
      const w = sel.point && battle.grid.siegeAt(sel.point.x, sel.point.y);
      if (!w || this.validPoint(battle, actor, sel.point) !== true) return;
      const s = step(w);
      w.prep++;
      battle.grid.rev++;
      battle.log(`${actor.name} works the ${name(w).toLowerCase()} (${s.toLowerCase()}): ${stateText(w)}.`, { actor });
    },

    estimate(battle, actor, sel) {
      const w = sel.point && battle.grid.siegeAt(sel.point.x, sel.point.y);
      if (!w || ready(w)) return 0;
      return value(battle, actor, w) / (need(w) - w.prep + 1) * 0.9;
    }
  };

  function fireAction(w, label) {
    const t = def(w);
    const common = {
      id: `siege-fire-${w.type}-${w.x}-${w.y}`, name: label, cost: "action", hideUnusable: true, siegeWeapon: w,
      siege: { arc: !!t.arc, attack: !!t.attack },
      text: `${t.name}: ${t.text}`,
      usable(battle, actor) {
        const ok = crewCheck(battle, actor, w);
        if (ok !== true) return ok;
        if (R().effectDefs(actor).some(x => x.def.noAttacks)) return "Can't attack right now";
        return ready(w) ? true : `Needs: ${step(w).toLowerCase()} (${w.prep}/${need(w)})`;
      }
    };
    if (t.attack) return attackAction(w, t, common);
    if (t.burst) return burstAction(w, t, common);
    return spillAction(w, t, common);
  }

  function attackAction(w, t, common) {
    const a = t.attack;
    return {
      ...common,
      tags: ["siege", a.reach ? "melee" : "ranged"],
      target: { type: "creature", who: "enemy", range: a.reach || a.range[1] },
      normalRange: a.reach ? null : a.range[0],
      attackBonus: () => a.bonus,
      damageExpr: () => a.damage,
      damageType: a.type,
      modeAgainst: () => a.reach ? "melee" : "ranged",
      attackFrom: () => origin(w),
      spottedBy: t.arc ? (battle, actor, target) => openSky(battle) && spotted(battle, actor, target) : null,
      summary: () => `+${a.bonus} to hit · ${a.damage} ${a.type}${a.reach ? " · reach 5 ft" : ` · ${a.range[0]}/${a.range[1]} ft`}${a.min ? ` · not within ${a.min} ft` : ""}`,
      validTarget(battle, actor, target, from = actor) {
        const ok = crewCheck(battle, actor, w, from);
        if (ok !== true) return ok;
        if (target === w) return "It can't hit itself";
        return canHit(battle, actor, w, target);
      },
      async run(battle, actor, sel) {
        const target = sel.targets[0];
        spend(w);
        battle.grid.rev++;
        battle.log(`${actor.name} ${a.reach ? "swings the ram at" : `fires the ${name(w).toLowerCase()} at`} ${target.name}.`, { actor });
        await battle.attack({
          attacker: actor, target, source: this, from: origin(w), mode: a.reach ? "melee" : "ranged",
          bonus: a.bonus, damage: a.damage, damageType: a.type, abilityMod: 0,
          normalRange: a.reach ? null : a.range[0], isWeapon: false, arc: !!t.arc
        });
      },

      beforeStrike(battle, actor, sel) {
        spend(w);
        battle.grid.rev++;
        battle.log(`${actor.name} ${a.reach ? "swings the ram" : `fires the ${name(w).toLowerCase()}`}.`, { actor });
      },
      estimate(battle, actor, sel) { return battle.previewAttack(actor, sel.targets[0], this).expectedDamage; }
    };
  }

  function burstAction(w, t, common) {
    const b = t.burst;
    const cellsAt = (battle, point) => G().sphereCells(battle.grid, point, b.radius);
    const action = {
      ...common,
      tags: ["siege", "save", "ranged"],
      target: { type: "sphere", size: b.radius, range: b.range },
      anyPosition: true,
      damageType: b.type,
      summary: () => `DC ${b.dc} ${b.ability.toUpperCase()} · ${b.damage} ${b.type}, half on save · ${b.radius}-ft radius, ${b.min}–${b.range} ft away`,
      areaCells: (battle, actor, point) => point ? cellsAt(battle, point) : [],
      validPoint(battle, actor, p, from = actor) {
        const ok = crewCheck(battle, actor, w, from);
        if (ok !== true) return ok;
        if (battle.grid.isWall(p.x, p.y)) return "That's a wall";
        const sq = { x: p.x, y: p.y, size: 1 }, d = battle.distance(origin(w), sq);
        if (d > b.range) return "Out of range";
        if (d < b.min) return `Too close (at least ${b.min} ft away)`;
        if (G().lineOfSight(battle.grid, origin(w), sq) && !G().effectBlocked(battle.grid, origin(w), sq)) return true;
        return openSky(battle) && spotted(battle, actor, sq) ? true : "Can't see there";
      },
      affected(battle, actor, sel) {
        if (!sel.point) return [];
        const cells = cellsAt(battle, sel.point);
        return battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && cells.some(p => battle.covers(c, p.x, p.y)));
      },
      async run(battle, actor, sel) {
        const targets = this.affected(battle, actor, sel);
        spend(w);
        battle.grid.rev++;
        battle.log(`${actor.name} launches a toxic keg from the ${name(w).toLowerCase()}, catching ${targets.length} creature${targets.length === 1 ? "" : "s"}.`, { actor });
        const roll = D().roll(b.damage);
        await saveAll(battle, actor, this, targets, b, roll, null);
        O().areaDamage(battle, this, actor, sel, { [b.type]: roll.total });
      },
      estimate(battle, actor, sel) { return expectedSave(battle, actor, this.affected(battle, actor, sel), b, null); }
    };
    return action;
  }

  function spillAction(w, t, common) {
    const s = t.spill;
    const under = battle => battle.combatants.filter(c => !c.dead && !R().isRemoved(c) && !Arena.Geometry.aloft(c) && G().footprint(w.x, w.y, w.size).some(p => battle.covers(c, p.x, p.y)));
    return {
      ...common,
      tags: ["siege", "save"],
      target: { type: "none" },
      damageType: s.type,
      summary: () => `DC ${s.dc} ${s.ability.toUpperCase()} · ${s.damage} ${s.type}, half on save · the 10-ft square below`,
      async run(battle, actor) {
        const targets = under(battle);
        spend(w);
        battle.grid.rev++;
        battle.log(`${actor.name} tips the ${name(w).toLowerCase()}: boiling oil pours down${targets.length ? ` on ${targets.map(c => c.name).join(", ")}` : " on an empty square"}.`, { actor });
        await saveAll(battle, actor, this, targets, s, D().roll(s.damage), { x: w.x, y: w.y, z: 20, point: true });
      },
      estimate(battle, actor) { return expectedSave(battle, actor, under(battle), s, null); }
    };
  }

  async function saveAll(battle, actor, source, targets, o, roll, origin) {
    for (const c of targets) {
      if (c.dead) continue;
      const save = await battle.savingThrow(c, o.ability, o.dc, { label: source.name, by: actor, origin });
      const amount = battle.saveDamage(c, roll.total, save.success, true, o.ability);
      if (amount > 0) await battle.damage(c, { [o.type]: amount }, { attacker: actor, source, detail: roll.text + (amount < roll.total ? " → halved by the save" : "") });
    }
  }

  function expectedSave(battle, actor, targets, o, origin) {
    const avg = D().average(o.damage);
    return targets.reduce((sum, c) => {
      if (c.hp <= 0) return sum;
      const fail = battle.failChance(c, o.ability, o.dc, null, actor, origin);
      const exp = Math.min(avg * (fail + (1 - fail) * 0.5) * battle.damageMultiplier(c, o.type, actor), Math.max(c.hp, 1) + 2);
      return sum + (battle.hostile(actor, c) ? exp : -exp * 1.5);
    }, 0);
  }

  function value(battle, c, w) {
    const t = def(w), fire = actionsFor(battle).find(a => a.siegeWeapon === w);
    if (!fire) return 0;
    const enemies = battle.enemiesOf(c).filter(e => R().isActive(e) && !(Arena.Hiding?.isHidden(e) && !Arena.Vision.canSee(battle, c, e)));
    if (t.attack) return Math.max(0, ...enemies.filter(e => canHit(battle, c, w, e) === true).map(e => battle.previewAttack(c, e, fire).expectedDamage));
    if (t.burst) {
      let best = 0;
      for (const e of enemies) {
        const p = { x: e.x, y: e.y };
        const sq = { ...p, size: 1 }, d = battle.distance(origin(w), sq);
        if (d < t.burst.min || d > t.burst.range) continue;
        best = Math.max(best, expectedSave(battle, c, fire.affected(battle, c, { point: p }), t.burst, null));
      }
      return best;
    }
    const near = enemies.filter(e => battle.distance(e, origin(w)) <= 15).length;
    return near * D().average(t.spill.damage) * 0.4;
  }

  function actionsFor(battle) {
    if (!battle.grid.siege?.length && !battle._siegeActions) return [];
    if (!battle._siegeActions || battle._siegeActionsGrid !== battle.grid) {
      const list = battle.grid.siege || [];
      const count = {};
      for (const w of list) count[w.type] = (count[w.type] || 0) + 1;
      const seen = {};
      battle._siegeActions = [WORK, ...list.map(w => {
        seen[w.type] = (seen[w.type] || 0) + 1;
        return fireAction(w, count[w.type] > 1 ? `${def(w).act} (${name(w)} ${seen[w.type]})` : def(w).act);
      })];
      battle._siegeActionsGrid = battle.grid;
    }
    return battle._siegeActions;
  }

  Arena.Siege = { TYPES, WORK, weapon, name, need, ready, step, stateText, origin, crewCheck, canHit, actionsFor, value };
})();
