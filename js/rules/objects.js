(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice;

  const MATERIALS = {
    wood:  { name: "Wooden door", ac: 15, hp: 18, dc: 15 },
    glass: { name: "Glass door",  ac: 13, hp: 4,  dc: 10 },
    stone: { name: "Stone door",  ac: 17, hp: 40, dc: 20 },
    metal: { name: "Metal door",  ac: 19, hp: 72, dc: 25 }
  };

  const LOCKS = { inferior: { name: "Inferior", dc: 10 }, good: { name: "Good", dc: 15 }, superior: { name: "Superior", dc: 20 } };

  const GATES = {
    iron: { name: "Iron portcullis", ac: 19, hp: 72, dc: 20 },
    wood: { name: "Wooden portcullis", ac: 15, hp: 18, dc: 15 }
  };

  const PROPS = {
    fence:  { name: "Fence",  ac: 15, hp: 18 },
    table:  { name: "Table",  ac: 15, hp: 18 },
    chair:  { name: "Chair",  ac: 15, hp: 10 },
    barrel: { name: "Barrel", ac: 15, hp: 18 },
    crate:  { name: "Crate",  ac: 15, hp: 18 },
    stall:  { name: "Market stall", ac: 15, hp: 18 },
    counter: { name: "Bar counter", ac: 15, hp: 18 }
  };

  const IMMUNE = ["poison", "psychic"];

  function door(o = {}) {
    const material = MATERIALS[o.material] ? o.material : "wood";
    const m = MATERIALS[material];
    return {
      kind: "door", material, open: !!o.open, locked: !!o.locked, lock: LOCKS[o.lock] ? o.lock : "good",
      barred: o.barred === "a" || o.barred === "b" ? o.barred : null,
      hp: o.hp ?? m.hp, maxHp: m.hp, arcaneLock: o.arcaneLock || null, suppressed: false
    };
  }

  function portcullis(o = {}) {
    const material = GATES[o.material] ? o.material : "iron";
    return { kind: "portcullis", material, open: !!o.open, winch: o.winch === "b" ? "b" : "a", hp: o.hp ?? GATES[material].hp, maxHp: GATES[material].hp };
  }

  function propAt(grid, x, y) {
    if (grid.get(x, y) !== "low") return null;
    const look = grid.lookAt(x, y) || themeLow(grid);
    const p = PROPS[look];
    if (!p) return null;
    const i = y * grid.width + x;
    return { kind: "prop", look, x, y, name: p.name, ac: p.ac, maxHp: p.hp, hp: grid.propHp?.get(i) ?? p.hp, open: true };
  }

  const THEME_LOW = { wilderness: "bush", urban: "crumbled", indoors: "table", underground: "crumbled" };
  const themeLow = grid => Arena.TileArt ? ((grid.theme || "plain") !== "plain" ? Arena.TileArt.themeOf(grid).low : null) : THEME_LOW[grid.theme] || null;

  const BRIDGES = {
    "bridge":        { name: "Plank bridge", ac: 15, hp: 18 },
    "bridge-rope":   { name: "Rope bridge", ac: 11, hp: 5 },
    "bridge-broken": { name: "Rickety bridge", ac: 15, hp: 4 }
  };

  function bridgeAt(grid, x, y) {
    const b = BRIDGES[grid.lookAt(x, y)];
    if (!b || !["floor", "difficult"].includes(grid.get(x, y))) return null;
    const i = y * grid.width + x;
    return { kind: "bridge", look: grid.lookAt(x, y), x, y, name: b.name, ac: b.ac, maxHp: b.hp, hp: grid.propHp?.get(i) ?? b.hp, open: true };
  }

  function underBridge(grid, x, y) {
    const n = { water: 0, pit: 0 };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let k = 1; k <= 30; k++) {
        const t = grid.get(x + dx * k, y + dy * k);
        if (t === "water" || t === "pit") { n[t]++; break; }
        if (!BRIDGES[grid.lookAt(x + dx * k, y + dy * k)] && grid.lookAt(x + dx * k, y + dy * k) !== "bridge-stone") break;
      }
    }
    return n.water > n.pit ? "water" : n.pit ? "pit" : "difficult";
  }

  const lightAt = (grid, x, y) => { const l = Arena.Lights?.at(grid, x, y); return l?.hp ? l : null; };

  const spellAt = (grid, x, y) => grid.spellObjects?.get(y * grid.width + x) || null;
  function addSpellObject(battle, o) {
    const g = battle.grid;
    Object.assign(o, { kind: "spell", x: o.cells[0].x, y: o.cells[0].y, size: o.size || 1, open: true });
    g.spellObjects = g.spellObjects || new Map();
    for (const c of o.cells) g.spellObjects.set(c.y * g.width + c.x, o);
    changed(battle);
    return o;
  }
  function removeSpellObject(battle, o) {
    const g = battle.grid;
    if (!g.spellObjects) return;
    for (const [i, v] of [...g.spellObjects]) if (v === o) g.spellObjects.delete(i);
    changed(battle);
  }
  function moveSpellObject(battle, o, cells) {
    removeSpellObject(battle, o);
    o.cells = cells;
    addSpellObject(battle, o);
  }

  const objectAt = (grid, x, y) => spellAt(grid, x, y) || grid.doorAt(x, y) || propAt(grid, x, y) || grid.siegeAt?.(x, y) || bridgeAt(grid, x, y) || lightAt(grid, x, y) || null;

  const name = d => d.kind === "spell" || (d.kind === "door" && d.name) ? d.name : d.kind === "light" ? Arena.Lights.name(d) : d.kind === "bridge" ? d.name : d.kind === "siege" ? Arena.Siege.name(d) : d.kind === "prop" ? d.name : d.kind === "portcullis" ? GATES[d.material].name : MATERIALS[d.material].name;
  const arcane = d => !!d.arcaneLock && !d.suppressed;
  const pseudo = d => ({ x: d.x, y: d.y, z: 0, size: d.size || 1, name: name(d).toLowerCase() });

  function stats(d) {
    if (d.kind === "prop" || d.kind === "bridge" || d.kind === "spell") return { name: d.name, ac: d.ac, hp: d.hp, maxHp: d.maxHp };
    if (d.kind === "light") return { name: name(d), ac: Arena.Lights.TYPES[d.type].ac, hp: d.hp, maxHp: d.maxHp };
    if (d.kind === "siege") return { name: name(d), ac: Arena.Siege.TYPES[d.type].ac, hp: d.hp, maxHp: d.maxHp };
    if (d.kind === "portcullis") { const m = GATES[d.material]; return { name: m.name, ac: m.ac, hp: d.hp, maxHp: d.maxHp, liftDc: m.dc }; }
    const m = MATERIALS[d.material];
    return { name: d.name || m.name, ac: d.ac ?? m.ac, hp: d.hp, maxHp: d.maxHp, forceDc: Math.max(m.dc, d.immovable?.dc || 0), pickDc: LOCKS[d.lock].dc };
  }

  function stateText(d, grid) {
    if (d.kind === "prop") return "low wall: difficult terrain, Half Cover";
    if (d.kind === "spell") return d.text || "made by a spell";
    if (d.kind === "bridge") return `bridge over ${underBridge(grid, d.x, d.y) === "water" ? "water" : "a pit"}`;
    if (d.kind === "light") return d.lit ? "lit" : "out";
    if (d.kind === "siege") return `siege weapon, ${Arena.Siege.stateText(d)}`;
    if (d.kind === "portcullis") return `${d.open ? "raised" : "down"}, winch on the ${sideName(grid, d, d.winch)} side`;
    const parts = [d.open ? "open" : "closed"];
    if (d.locked) parts.push(`locked (${LOCKS[d.lock].name.toLowerCase()} lock)`);
    if (d.barred) parts.push(`barred on the ${sideName(grid, d, d.barred)} side`);
    if (arcane(d)) parts.push("Arcane Lock");
    if (d.immovable) parts.push(`held fast (${d.immovable.name || "magic"})`);
    return parts.join(", ");
  }

  function axis(grid, d) {
    const solid = (x, y) => grid.get(x, y) === "wall" || grid.isClosedDoor(x, y) && !(x === d.x && y === d.y);
    if (solid(d.x - 1, d.y) || solid(d.x + 1, d.y)) return "y";
    if (solid(d.x, d.y - 1) || solid(d.x, d.y + 1)) return "x";
    return "y";
  }
  function sideName(grid, d, side) {
    return axis(grid, d) === "y" ? (side === "a" ? "north" : "south") : (side === "a" ? "west" : "east");
  }

  function sideOf(grid, d, c) {
    const ax = axis(grid, d), dc = G().cellCenter(d.x, d.y), cc = G().center(c);
    const diff = ax === "y" ? cc.y - dc.y : cc.x - dc.x;
    return Math.abs(diff) < 0.01 ? null : diff < 0 ? "a" : "b";
  }

  const arcaneFriend = (battle, c, d) => !arcane(d) || (d.arcaneLock.team && c.team === d.arcaneLock.team) || d.arcaneLock.by === c.id;

  const shutTo = (battle, c, d) => !!d.commandOnly || d.locked || !!d.barred || !arcaneFriend(battle, c, d) || !heldFriend(c, d);

  const heldFriend = (c, d) => !d.immovable || (d.immovable.team && c.team === d.immovable.team) || d.immovable.by === c.id;

  const handles = c => (c.abilities?.int ?? 10) >= 4 && !R().isIncapacitated(c);
  const reaches = (battle, c, d) => G().distanceFt(c, pseudo(d)) <= 5;
  const occupied = (battle, d) => battle.combatants.some(o => !o.dead && !R().isRemoved?.(o) && battle.covers(o, d.x, d.y));
  const proficientTools = c => (c.template?.tools || []).includes("thieves-tools");

  function canOpen(battle, c, d) { return d.kind === "door" && !d.open && handles(c) && !shutTo(battle, c, d); }

  function opensOnTheWay(battle, c, d) { return canOpen(battle, c, d) && !!c.turn && !c.turn.used.interact; }

  function changed(battle) { battle.grid.rev++; battle.changed?.(); }

  function setOpen(battle, c, d, open, how = "") {
    d.open = open;
    changed(battle);
    battle.log(`${c ? c.name + " " : ""}${open ? "opens" : "closes"} the ${name(d).toLowerCase()}${how}.`, c ? { actor: c } : {});
  }

  function openOnTheWay(battle, c, d) {
    if (!opensOnTheWay(battle, c, d)) return false;
    c.turn.used.interact = true;
    setOpen(battle, c, d, true);
    return true;
  }

  function damage(battle, d, parts, { by = null, detail = "", siege = false } = {}) {
    const g = battle.grid;
    const there = { spell: () => spellAt(g, d.x, d.y) === d, siege: () => g.siege?.includes(d), prop: () => propAt(g, d.x, d.y), bridge: () => bridgeAt(g, d.x, d.y), light: () => lightAt(g, d.x, d.y) === d }[d.kind];
    if (there ? !there() : !g.doorAt(d.x, d.y)) return 0;
    let total = 0;
    const immune = [], vuln = [];
    if (d.kind === "spell" && d.absorb) return d.absorb(battle, d, parts, by, detail);
    for (const [type, amount] of Object.entries(parts)) {
      if (!(amount > 0)) continue;
      if ((d.immune || IMMUNE).includes(type) || (!siege && d.immuneUnlessSiege?.includes(type))) { immune.push(type); continue; }

      if (d.resist === "all" || d.resist?.includes?.(type)) { total += Math.floor(amount / 2); continue; }

      if (d.vulnerable?.includes(type)) { vuln.push(type); total += amount * 2; continue; }
      total += amount;
    }
    if (vuln.length) detail = `${detail ? detail + "; " : ""}Vulnerable to ${vuln.join(" and ")}: doubled`;
    if (immune.length && !total) { battle.log(`The ${name(d).toLowerCase()} is immune to ${immune.join(" and ")} damage.`, by ? { actor: by } : {}); return 0; }
    if (!total) return 0;
    d.hp = Math.max(0, d.hp - total);
    const wreck = g.theme === "indoors" || Arena.TileArt?.themeOf(g).floor === "boards" ? "cracked-boards" : "junk";
    if (d.kind === "prop" || d.kind === "bridge") {
      const i = d.y * g.width + d.x;
      if (d.hp > 0) (g.propHp = g.propHp || new Map()).set(i, d.hp);

      else if (d.kind === "prop") g.set(d.x, d.y, "difficult", wreck);
      else {

        const u = underBridge(g, d.x, d.y);
        g.set(d.x, d.y, u, u === "difficult" ? "junk" : null);
        (battle._collapses ||= []).push({ x: d.x, y: d.y, under: u, by });
      }
    }
    if (d.hp <= 0 && d.kind === "light") g.removeLight(d.x, d.y);
    if (d.hp <= 0 && d.kind === "spell") removeSpellObject(battle, d);
    if (d.hp <= 0 && d.kind === "siege") {

      g.removeSiege(d);
      for (const c of G().footprint(d.x, d.y, d.size)) if (g.get(c.x, c.y) === "floor") g.set(c.x, c.y, "difficult", wreck);
    }
    if (d.hp <= 0) {
      if (d.kind === "door" || d.kind === "portcullis") g.removeDoor(d.x, d.y);
      if (d.kind === "bridge") battle.log(`The ${name(d).toLowerCase()} takes ${total} damage and gives way!`, { ...(by ? { actor: by } : {}), detail });
      else if (d.kind === "light") battle.log(`The ${name(d).toLowerCase()} takes ${total} damage and shatters: its light goes out.`, { ...(by ? { actor: by } : {}), detail });
      else if (d.kind === "spell") battle.log(`The ${name(d)} takes ${total} damage and is destroyed!`, { ...(by ? { actor: by } : {}), detail });
      else battle.log(`The ${name(d).toLowerCase()} takes ${total} damage and is smashed to pieces!`, { ...(by ? { actor: by } : {}), detail });
    } else battle.log(`The ${d.kind === "spell" ? name(d) : name(d).toLowerCase()} takes ${total} damage (${d.hp}/${d.maxHp} HP left).`, { ...(by ? { actor: by } : {}), detail });
    changed(battle);
    if (d.hp <= 0 && d.kind === "spell") d.onBreak?.(battle, d, by);
    return total;
  }

  function canStrike(action) {
    if (!action?.damageExpr || !action.attackBonus) return false;
    if (action.weapon || action.siege?.attack) return true;
    return !!(action.tags?.includes("spell") && action.tags.includes("attack") && action.target?.type === "creature");
  }

  function validStrike(battle, actor, action, d, from = actor) {
    if (!canStrike(action)) return "Can't be aimed at a door";
    if (!action.validTarget) return true;

    if (d.kind === "spell" && d.cells.length > 1 && !(d.size > 1)) {
      let why = null;
      for (const c of d.cells) { const ok = action.validTarget(battle, actor, { ...pseudo(d), x: c.x, y: c.y }, from); if (ok === true) return true; why = why || ok; }
      return why;
    }
    return action.validTarget(battle, actor, pseudo(d), from);
  }

  async function strike(battle, actor, action, d, sel = {}) {
    const st = stats(d), slot = sel.slotLevel || action.level;
    const t = actor.turn;
    if (action.weapon && t && !sel.opportunity) {
      const o = action.weapon;
      if (o.offhand) t.used.offhand = true;
      else if (o.light && action.cost === "attack") t.lightAttackWith = o.name;
      if (o.loading) t.loadingFired = true;
    }
    action.beforeStrike?.(battle, actor, sel);
    if (action.tags?.includes("spell")) battle.log(`${actor.name} casts ${action.name}${action.level ? ` (${Arena.Spells?.ORD?.[slot] || slot} level)` : ""}.`, { actor });
    const roll = battle.rollD20(actor, null);
    const bonus = action.attackBonus(actor);
    const total = roll.value + bonus;
    const crit = roll.value === 20, hit = crit || (roll.value !== 1 && total >= st.ac);
    const what = `the ${st.name.toLowerCase()}`;
    const rollText = `d20 ${roll.value} ${R().signed(bonus)} = ${total} vs AC ${st.ac}`;
    if (!hit) { battle.log(`${actor.name} attacks ${what} with ${action.name} and misses.`, { actor, detail: rollText }); return { hit: false }; }
    const expr = action.damageExpr(actor, slot);
    const dmg = D().roll(expr, { crit });
    const type = action.weapon?.type || action.damageType || "bludgeoning";
    battle.log(`${actor.name} ${crit ? "lands a critical hit on" : "hits"} ${what} with ${action.name}.`, { actor, detail: rollText });
    damage(battle, d, { [type]: dmg.total }, { by: actor, detail: dmg.text, siege: !!action.tags?.includes("siege") });
    return { hit: true, crit, damage: dmg.total };
  }

  function areaDamage(battle, action, actor, sel, parts) {
    const g = battle.grid;
    if (!action.areaCells || !sel.point && !["cone", "line", "cube", "none"].includes(action.target?.type)) return;
    const reach = (action.target?.size || 0) + (action.target?.range || 0) + 10;
    areaDamageSpellObjects(battle, action, actor, sel, parts, reach);
    areaDamageProps(battle, action, actor, sel, parts);
    if (!g.doors?.size) return;
    const near = [...g.doors.values()].filter(d => G().distanceFt(actor, pseudo(d)) <= reach + 10 || (sel.point && G().distanceFt({ ...sel.point, size: 1 }, pseudo(d)) <= reach));
    for (const d of near) {
      const was = d.open;
      d.open = true;
      let cells;
      try { cells = action.areaCells(battle, actor, sel.point, actor) || []; } finally { d.open = was; }
      if (cells.some(c => c.x === d.x && c.y === d.y)) damage(battle, d, parts, { by: actor, detail: `${action.name}: objects fail the save`, siege: !!action.tags?.includes("siege") });
    }
  }

  function areaDamageSpellObjects(battle, action, actor, sel, parts, reach) {
    const g = battle.grid;
    if (!g.spellObjects?.size) return;
    const objs = [...new Set(g.spellObjects.values())].filter(o => o.cells.some(k => G().distanceFt(actor, { x: k.x, y: k.y, size: 1 }) <= reach + 10 || (sel.point && G().distanceFt({ ...sel.point, size: 1 }, { x: k.x, y: k.y, size: 1 }) <= reach)));
    if (!objs.length) return;
    const lifted = [];
    for (const o of objs) if (o.solid) for (const k of o.cells) { const i = k.y * g.width + k.x; if (g.tiles[i] === "wall") { lifted.push(i); g.tiles[i] = "floor"; } }
    let cells;
    try { cells = action.areaCells(battle, actor, sel.point, actor) || []; } catch (e) { cells = []; } finally { for (const i of lifted) g.tiles[i] = "wall"; }
    const hit = new Set(cells.map(c => spellAt(g, c.x, c.y)).filter(o => o && objs.includes(o)));
    for (const o of hit) damage(battle, o, parts, { by: actor, detail: `${action.name}: objects fail the save`, siege: !!action.tags?.includes("siege") });
  }

  function areaDamageProps(battle, action, actor, sel, parts) {
    const g = battle.grid;
    const props = (g.theme || "plain") !== "plain" || !!g.looks;
    if (!action.areaCells || !props && !g.siege?.length) return;
    let cells;
    try { cells = action.areaCells(battle, actor, sel.point, actor) || []; } catch (e) { return; }
    const detail = `${action.name}: objects fail the save`;
    if (props) for (const c of cells) { const p = propAt(g, c.x, c.y) || bridgeAt(g, c.x, c.y) || lightAt(g, c.x, c.y); if (p) damage(battle, p, parts, { by: actor, detail }); }

    const hit = new Set(cells.map(c => g.siegeAt(c.x, c.y)).filter(Boolean));
    for (const w of hit) damage(battle, w, parts, { by: actor, detail });
  }

  async function resolveCollapses(battle) {
    const list = battle._collapses;
    if (!list?.length) return;
    battle._collapses = [];
    for (const { x, y, under, by } of list) {
      for (const c of battle.combatants.filter(c => !c.dead && !Arena.Geometry.aloft(c) && !R().isRemoved(c) && battle.covers(c, x, y))) {
        if (under === "water") { battle.log(`${c.name} plunges into the water.`, { actor: c }); continue; }
        if (under !== "pit") continue;
        if (!battle.fullyOverPit(c)) { battle.pitAfterPush(c, by); continue; }
        const save = await battle.savingThrow(c, "dex", 10, { label: "the collapsing bridge" });
        const spot = save.success && battle.nearestFreeSquare(c);
        if (spot) { c.x = spot.x; c.y = spot.y; battle.log(`${c.name} scrambles onto solid ground.`, { actor: c }); battle.changed?.(); }
        else battle.fallIntoPit(c, by);
      }
    }
  }

  const doorAt = (battle, p) => p ? battle.grid.doorAt(p.x, p.y) : null;

  const doorsInReach = (battle, c, ok) => [...(battle.grid.doors?.values() || [])].filter(d => reaches(battle, c, d) && ok(d) === true);
  const pointAction = o => ({
    cost: "action", tags: ["basic", "door"], target: { type: "point", range: 5 },
    estimate: () => 0, ...o,
    usable(battle, actor) {
      if (!battle.grid.doors?.size) return "No doors on this map";
      const all = doorsInReach(battle, actor, d => o.check(battle, actor, d));
      if (all.length) return true;
      const near = doorsInReach(battle, actor, () => true);
      return near.length ? o.check(battle, actor, near[0]) : "No door within 5 feet";
    },
    validPoint(battle, actor, p) {
      const d = doorAt(battle, p);
      if (!d) return "No door there";
      if (!reaches(battle, actor, d)) return "Not within 5 feet";
      return o.check(battle, actor, d);
    }
  });

  const ACTIONS = [
    pointAction({
      id: "door-toggle", name: "Open or Close Door", pointLabel: d => d.open ? "Close the door" : "Open the door",
      text: "Open or close a door within 5 feet. The first door (or other object) you handle on a turn is free; after that it takes the Utilize action. You can't close a door while someone stands in the doorway.",
      costFor: (battle, actor) => actor.turn?.used.interact ? "action" : "free",
      check(battle, actor, d) {
        if (d.kind !== "door") return "Not a door";
        if (!handles(actor)) return "Can't work a door";
        if (!heldFriend(actor, d)) return `Held fast (${d.immovable.name || "magic"})`;
        if (d.commandOnly) return "It opens only at its owner's command";
        if (d.open) return occupied(battle, d) ? "Someone is in the doorway" : true;
        if (d.barred) return "Barred";
        if (d.locked || !arcaneFriend(battle, actor, d)) return "Locked";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        if (sel.paidCost === "free") actor.turn.used.interact = true;
        setOpen(battle, actor, d, !d.open, sel.paidCost === "action" ? " (Utilize action)" : "");
      }
    }),
    pointAction({
      id: "door-unbar", name: "Lift the Bar", pointLabel: () => "Lift the bar",
      text: "Utilize action: lift the bar off a barred door within 5 feet. Only possible from the side the bar is on.",
      check(battle, actor, d) {
        if (d.kind !== "door") return "Not a door";
        if (!d.barred) return "Not barred";
        if (!handles(actor)) return "Can't work a door";
        if (sideOf(battle.grid, d, actor) !== d.barred) return "The bar is on the other side";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        d.barred = null;
        changed(battle);
        battle.log(`${actor.name} lifts the bar from the ${name(d).toLowerCase()}.`, { actor });
      }
    }),
    pointAction({
      id: "door-pick", name: "Pick the Lock", pointLabel: d => `Pick the lock (DC ${stats(d).pickDc})`,
      text: "Utilize action: with Thieves' Tools, make a Dexterity (Sleight of Hand) check against the lock's DC (Inferior 10, Good 15, Superior 20). On a success the door is unlocked. An Arcane Lock can't be picked: only magic (Knock, Dispel Magic) opens it.",
      summary: () => "Dex (Sleight of Hand) with Thieves' Tools",
      check(battle, actor, d) {
        if (d.kind !== "door") return "Not a door";
        if (d.commandOnly) return "It opens only at its owner's command";
        if (!d.locked && arcaneFriend(battle, actor, d)) return "Not locked";

        if (!arcaneFriend(battle, actor, d)) return "Arcane Lock: only magic opens it";
        if (!proficientTools(actor)) return "Needs Thieves' Tools proficiency";
        if (!handles(actor)) return "Can't work a door";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        const dc = stats(d).pickDc;

        const skill = R().skillProficient(actor, "sleight-of-hand") ? "sleight-of-hand" : null;
        const r = await battle.abilityCheck(actor, "dex", dc, { skill, label: "Thieves' Tools", bonus: skill ? 0 : actor.prof });
        if (!r.success) return;
        d.locked = false;
        changed(battle);
        battle.log(`${actor.name} picks the lock of the ${name(d).toLowerCase()}.`, { actor });
      }
    }),
    pointAction({
      id: "door-force", name: "Force the Door", pointLabel: d => `Force it open (DC ${stats(d).forceDc})`,
      text: "Utilize action: force open a locked or barred door within 5 feet with a Strength (Athletics) check (Glass 10, Wood 15, Stone 20, Metal 25; an Arcane Lock doesn't make it harder). On a success it bursts open.",
      summary: () => "Str (Athletics)",
      check(battle, actor, d) {
        if (d.kind !== "door") return "Not a door";
        if (d.open) return "Already open";
        if (d.commandOnly) return "It opens only at its owner's command";
        if (!shutTo(battle, actor, d)) return "Not locked or barred: just open it";
        if (R().isIncapacitated(actor)) return "Incapacitated";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        const r = await battle.abilityCheck(actor, "str", stats(d).forceDc, { skill: "athletics", label: `force the ${name(d).toLowerCase()}` });
        if (!r.success) return;
        d.locked = false; d.barred = null; d.immovable = null;
        if (arcane(d)) d.suppressed = true;
        setOpen(battle, actor, d, true, ", forcing it");
      }
    }),
    pointAction({
      id: "portcullis-winch", name: "Work the Winch", pointLabel: d => d.open ? "Lower the portcullis" : "Raise the portcullis",
      text: "Utilize action: raise or lower a portcullis within 5 feet, from the side its winch is on. It can't come down on someone standing under it.",
      check(battle, actor, d) {
        if (d.kind !== "portcullis") return "Not a portcullis";
        if (!handles(actor)) return "Can't work a winch";
        if (sideOf(battle.grid, d, actor) !== d.winch) return "The winch is on the other side";
        if (d.open && occupied(battle, d)) return "Someone is under it";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        d.open = !d.open;
        changed(battle);
        battle.log(`${actor.name} ${d.open ? "winches up" : "lowers"} the ${name(d).toLowerCase()}.`, { actor });
      }
    }),
    pointAction({
      id: "portcullis-lift", name: "Lift the Portcullis", pointLabel: d => `Lift it (DC ${stats(d).liftDc})`,
      text: "Utilize action: from the side away from its winch, heave a lowered portcullis within 5 feet up with a Strength (Athletics) check (DC 20 iron, 15 wood).",
      summary: () => "Str (Athletics)",
      check(battle, actor, d) {
        if (d.kind !== "portcullis") return "Not a portcullis";
        if (d.open) return "Already raised";
        if (sideOf(battle.grid, d, actor) === d.winch && handles(actor)) return "Use the winch";
        if (R().isIncapacitated(actor)) return "Incapacitated";
        return true;
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        const r = await battle.abilityCheck(actor, "str", stats(d).liftDc, { skill: "athletics", label: `lift the ${name(d).toLowerCase()}` });
        if (!r.success) return;
        d.open = true;
        changed(battle);
        battle.log(`${actor.name} heaves the ${name(d).toLowerCase()} up.`, { actor });
      }
    })
  ];

  function actionsFor(battle) { return battle.grid.doors?.size ? ACTIONS : []; }

  const strikeType = a => a.weapon?.type || a.damageType || "bludgeoning";

  function damageFactor(d, type, siege = false) {
    if ((d.immune || IMMUNE).includes(type) || (!siege && d.immuneUnlessSiege?.includes(type))) return 0;
    if (d.resist === "all" || d.resist?.includes?.(type)) return 0.5;
    return d.vulnerable?.includes(type) ? 2 : 1;
  }

  function bestStriker(battle, c, d, anywhere = false) {
    const st = stats(d);
    const per = a => D().chanceToMeet({ bonus: a.attackBonus(c), needed: st.ac, isAttack: true }) * D().average(a.damageExpr(c)) * damageFactor(d, strikeType(a), !!a.tags?.includes("siege")) * Math.max(1, c.attacksPerAction || 1);
    const list = battle.actionsOf(c).filter(a => canStrike(a) && !a.tags?.includes("spell") && (anywhere || battle.canUse(c, a) === true && validStrike(battle, c, a, d) === true)).map(a => ({ a, per: per(a) })).filter(x => x.per > 0);
    return list.sort((x, y) => y.per - x.per)[0] || null;
  }

  async function aiSmash(battle, c, o) {
    let did = false;
    for (let i = 0; i < 6 && o.hp > 0 && spellAt(battle.grid, o.x, o.y) === o && R().isActive(c) && !battle.over; i++) {
      const best = bestStriker(battle, c, o);
      if (!best) break;
      await battle.perform(c, best.a, { targets: [], door: o });
      did = true;
      await battle.wait(250);
    }
    return did;
  }

  function smashCost(battle, c, o) {
    const best = bestStriker(battle, c, o, true);
    return best ? 20 + 30 * Math.ceil(o.hp / Math.max(1, best.per)) : null;
  }
  async function aiBreakThrough(battle, c, d) {
    if (!d || d.open || !battle.grid.doorAt(d.x, d.y)) return false;
    const by = id => ACTIONS.find(a => a.id === id);
    const tryPoint = async a => {
      if (battle.canUse(c, a) !== true || a.validPoint(battle, c, d) !== true) return false;
      await battle.perform(c, a, { targets: [], point: { x: d.x, y: d.y } });
      return true;
    };
    if (canOpen(battle, c, d)) return tryPoint(by("door-toggle"));
    if (d.kind === "portcullis" && await tryPoint(by("portcullis-winch"))) return true;
    if (d.barred && sideOf(battle.grid, d, c) === d.barred && handles(c) && await tryPoint(by("door-unbar"))) return true;
    const st = stats(d);

    const forceChance = battle.checkChance(c, [{ ability: "str", skill: "athletics" }], st.forceDc ?? st.liftDc);
    const pickChance = d.kind === "door" && proficientTools(c) && !d.barred && arcaneFriend(battle, c, d) && handles(c) ? battle.checkChance(c, [{ ability: "dex", skill: "sleight-of-hand" }], st.pickDc) : 0;
    const weapons = battle.actionsOf(c).filter(a => canStrike(a) && !a.tags?.includes("spell") && battle.canUse(c, a) === true && validStrike(battle, c, a, d) === true);
    const hitChance = a => D().chanceToMeet({ bonus: a.attackBonus(c), needed: st.ac, isAttack: true });
    const perAction = a => hitChance(a) * D().average(a.damageExpr(c)) * damageFactor(d, strikeType(a), !!a.tags?.includes("siege")) * Math.max(1, c.attacksPerAction || 1);
    const best = weapons.sort((a, b) => perAction(b) - perAction(a))[0];
    const attackShare = best ? Math.min(1, perAction(best) / Math.max(1, d.hp)) : 0;
    const check = d.kind === "portcullis" ? "portcullis-lift" : pickChance > forceChance ? "door-pick" : "door-force";
    if (Math.max(forceChance, pickChance) >= attackShare && c.turn.actionsLeft > 0 && await tryPoint(by(check))) return true;
    if (!best) return tryPoint(by(d.kind === "portcullis" ? "portcullis-lift" : "door-force"));
    let did = false;
    for (let i = 0; i < 6 && battle.grid.doorAt(d.x, d.y) && battle.canUse(c, best) === true && R().isActive(c) && !battle.over; i++) {
      await battle.perform(c, best, { targets: [], door: d });
      did = true;
      await battle.wait(250);
    }
    return did;
  }

  Arena.Objects = {
    MATERIALS, LOCKS, GATES, PROPS, BRIDGES, IMMUNE, ACTIONS, door, portcullis, propAt, bridgeAt, spellAt, addSpellObject, moveSpellObject, removeSpellObject, underBridge, resolveCollapses, objectAt, name, stats, stateText, axis, sideOf, sideName,
    canOpen, opensOnTheWay, openOnTheWay, setOpen, shutTo, handles, reaches, occupied,
    damage, damageFactor, canStrike, validStrike, strike, areaDamage, actionsFor, aiBreakThrough, aiSmash, smashCost, bestStriker, pseudo
  };
})();
