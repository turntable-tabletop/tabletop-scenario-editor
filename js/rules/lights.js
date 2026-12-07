(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry;

  const TYPES = {
    torch:     { name: "Torch", bright: 20, dim: 20, relight: true, text: "A torch in a sconce or on a stand." },
    lamp:      { name: "Lamp", bright: 15, dim: 30, relight: true, ac: 13, hp: 2, text: "An oil lamp." },
    lantern:   { name: "Hooded lantern", bright: 30, dim: 30, relight: true, ac: 13, hp: 2, text: "A hooded lantern." },
    candles:   { name: "Candles", bright: 5, dim: 5, relight: true, text: "A few candles." },
    brazier:   { name: "Brazier", bright: 20, dim: 20, text: "A brazier of burning coals." },
    campfire:  { name: "Campfire", bright: 20, dim: 20, text: "A campfire." },
    magic:     { name: "Continual Flame", bright: 20, dim: 20, magical: true, fixed: true, text: "A flame that gives no heat and never goes out (Continual Flame)." },
    fireplace: { name: "Fireplace", bright: 20, dim: 20, text: "A fire in the hearth." }
  };

  function light(o = {}) {
    const type = TYPES[o.type] ? o.type : "torch", t = TYPES[type];
    const l = { kind: "light", type, lit: o.lit !== false };
    if (t.hp) { l.hp = o.hp ?? t.hp; l.maxHp = t.hp; }
    return l;
  }
  const def = l => TYPES[l.type];
  const name = l => def(l).name;

  function all(grid) {
    if (!grid) return [];
    if (grid._lightsCache?.rev === grid.rev) return grid._lightsCache.list;
    const list = [...(grid.lights?.values() || [])];
    if (grid.looks) {
      grid._hearths ||= new Map();
      for (let i = 0; i < grid.looks.length; i++) {
        if (grid.looks[i] !== "fireplace" || grid.lights?.has(i)) continue;
        let h = grid._hearths.get(i);
        if (!h) { h = light({ type: "fireplace" }); h.x = i % grid.width; h.y = (i - h.x) / grid.width; grid._hearths.set(i, h); }
        list.push(h);
      }
    }
    grid._lightsCache = { rev: grid.rev, list };
    return list;
  }

  function at(grid, x, y) {
    if (!grid?.inBounds(x, y)) return null;
    const i = y * grid.width + x;
    return grid.lights?.get(i) || (grid.looks?.[i] === "fireplace" ? all(grid).find(l => l.x === x && l.y === y) || null : null);
  }

  function sources(grid) {
    const out = [];
    for (const l of all(grid)) {
      if (!l.lit) continue;
      const t = def(l), src = at => ({ at: { x: at.x, y: at.y, z: 0, size: 1 }, bright: t.bright, dim: t.dim, magical: !!t.magical });

      if (grid.isWall(l.x, l.y)) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (grid.inBounds(l.x + dx, l.y + dy) && !grid.isWall(l.x + dx, l.y + dy)) out.push(src({ x: l.x + dx, y: l.y + dy }));
      } else out.push(src(l));
    }
    return out;
  }
  const reaches = (c, l) => G().distanceFt(c, { x: l.x, y: l.y, size: 1 }) <= 5;
  const handles = c => (c.abilities?.int ?? 10) >= 4 && !R().isIncapacitated(c);
  function changed(battle) { battle.grid.rev++; battle.changed?.(); }

  const lightIn = (battle, p) => p ? at(battle.grid, p.x, p.y) : null;
  const near = (battle, c, ok) => all(battle.grid).filter(l => reaches(c, l) && ok(l) === true);

  function prefersDark(battle, c) {
    if (Arena.Vision.ambient(battle.grid) === 2) return false;
    const dv = x => (Arena.Vision.senses(x).darkvision || 0) > 0;
    const allies = battle.alliesOf(c, true).filter(a => R().isActive(a)), foes = battle.enemiesOf(c).filter(e => R().isActive(e));
    return allies.every(dv) && foes.some(e => !dv(e));
  }
  function prefersLight(battle, c) {
    if (Arena.Vision.ambient(battle.grid) === 2) return false;
    const dv = x => (Arena.Vision.senses(x).darkvision || 0) > 0;
    return battle.alliesOf(c, true).some(a => R().isActive(a) && !dv(a));
  }

  const pointAction = o => ({
    target: { type: "point", range: 5 }, hideUnusable: true, tags: ["basic", "light"], ...o,
    usable(battle, actor) {
      if (!all(battle.grid).length) return "No lights on this map";
      return near(battle, actor, l => o.check(battle, actor, l)).length ? true : "No light within 5 feet";
    },
    validPoint(battle, actor, p) {
      const l = lightIn(battle, p);
      if (!l) return "No light there";
      if (!reaches(actor, l)) return "Not within 5 feet";
      return o.check(battle, actor, l);
    },
    candidatePoints: battle => all(battle.grid).map(l => ({ x: l.x, y: l.y }))
  });

  const DOUSE = pointAction({
    id: "light-douse", name: "Put Out a Light", cost: "action",
    text: "Put out a light within 5 feet (a torch, lamp, candles, a brazier or campfire). The first object you handle on a turn is free; after that it takes the Utilize action. Continual Flame can't be put out.",
    pointLabel: l => l?.kind === "light" ? `Put out the ${name(l).toLowerCase()}` : "Put out a light",
    costFor: (battle, actor) => actor.turn?.used.interact ? "action" : "free",
    check(battle, actor, l) {
      if (!l.lit) return "Not lit";
      if (def(l).fixed) return "Magical: it can't be put out";
      return handles(actor) ? true : "Can't do that";
    },
    async run(battle, actor, sel) {
      const l = lightIn(battle, sel.point);
      if (!l || this.validPoint(battle, actor, sel.point) !== true) return;
      if (sel.paidCost === "free") actor.turn.used.interact = true;
      l.lit = false;
      changed(battle);
      battle.log(`${actor.name} puts out the ${name(l).toLowerCase()}.`, { actor });
    },
    estimate: (battle, actor) => prefersDark(battle, actor) ? 2.5 : 0
  });

  const KINDLE = pointAction({
    id: "light-kindle", name: "Light a Light", cost: "bonus",
    text: "Bonus Action: light a torch, lamp, lantern or candles within 5 feet again. Braziers, campfires and fireplaces take a minute to get going, too long in a fight.",
    pointLabel: l => l?.kind === "light" ? `Light the ${name(l).toLowerCase()}` : "Light a light",
    check(battle, actor, l) {
      if (l.lit) return "Already lit";
      if (!def(l).relight) return "Takes a minute to light";
      return handles(actor) ? true : "Can't do that";
    },
    async run(battle, actor, sel) {
      const l = lightIn(battle, sel.point);
      if (!l || this.validPoint(battle, actor, sel.point) !== true) return;
      l.lit = true;
      changed(battle);
      battle.log(`${actor.name} lights the ${name(l).toLowerCase()}.`, { actor });
    },
    estimate: (battle, actor) => prefersLight(battle, actor) && !prefersDark(battle, actor) ? 2 : 0
  });

  const ACTIONS = [DOUSE, KINDLE];

  function actionsFor(battle) { return all(battle.grid).length ? ACTIONS : []; }

  Arena.Lights = { TYPES, ACTIONS, light, name, all, at, sources, actionsFor, prefersDark };
})();
