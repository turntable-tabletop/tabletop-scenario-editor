(function () {
  "use strict";
  const G = () => Arena.Geometry, R = () => Arena.Rules;

  const LEVELS = { dark: 0, dim: 1, bright: 2, sunlight: 2 };
  const NAMES = ["Darkness", "Dim Light", "Bright Light"];
  const SENSES = ["darkvision", "blindsight", "tremorsense", "truesight", "devilsSight"];

  const ambient = grid => LEVELS[grid?.light] ?? 2;

  const val = (v, c, e) => typeof v === "function" ? v(c, e) : v;

  function senses(c) {
    const out = {};
    const merge = s => { if (s) for (const k of SENSES) if (s[k] > (out[k] || 0)) out[k] = s[k]; };
    merge(c.template?.senses);
    for (const f of c.features || []) merge(val(f.senses, c, null));
    for (const { def, effect } of R().effectDefs(c)) merge(val(def.senses, c, effect));
    return out;
  }

  const hasCondition = (c, key) => R().effectDefs(c).some(({ def, effect }) => (def.conditionKey || effect.key) === key);

  const isInvisible = (c, ignoreHidden = false) => !R().effectDefs(c).some(({ def }) => def.noInvisible) &&
    R().effectDefs(c).some(({ def, effect }) => (def.conditionKey || effect.key) === "invisible" && !(ignoreHidden && effect.key === "hidden") &&
      !(effect.key !== "hidden" && revealed(c)));

  const revealed = c => !!c._battle?.combatants.some(o => !o.dead && o.features?.some(f => f.revealsInvisible && G().distanceFt(o, c) <= f.revealsInvisible));
  const isBlinded = c => hasCondition(c, "blinded");

  const grounded = c => !Arena.Geometry.aloft(c);

  function lightSources(battle) {
    const out = [];
    for (const z of battle.zones) {
      if (!z.light) continue;
      const at = battle.zoneCenter(z);
      if (at) out.push({ at, bright: z.light.bright || 0, dim: z.light.dim || 0, sunlight: !!z.sunlight });
    }
    for (const c of battle.combatants) {
      if (c.dead || R().isRemoved(c)) continue;
      for (const { owner, effect } of R().hookSources(c)) {
        const l = owner.light && val(owner.light, c, effect);
        if (l) out.push({ at: c, bright: l.bright || 0, dim: l.dim || 0, sunlight: !!l.sunlight });
      }
    }

    if (Arena.Lights) out.push(...Arena.Lights.sources(battle.grid));
    return out;
  }

  const visionZones = battle => battle.zones.filter(z => z.obscures || z.darkness);

  const simple = battle => ambient(battle.grid) === 2 && !battle.zones.some(z => z.obscures || z.darkness);

  const spot = (x, y, z = 0) => ({ x, y, z, size: 1 });

  function lightAt(battle, cell, sources = null) {
    const here = spot(cell.x, cell.y, cell.z || 0);
    if (battle.zones.some(z => z.darkness && battle.inZone(z, here))) return { level: 0, magical: true };
    let level = ambient(battle.grid);
    if (level === 2) return { level, magical: false };
    for (const s of sources || lightSources(battle)) {
      const d = G().distanceFt(s.at, here);
      const lit = d <= s.bright ? 2 : d <= s.bright + s.dim ? 1 : 0;
      if (lit > level && G().lineOfSight(battle.grid, s.at, here)) level = lit;
      if (level === 2) break;
    }
    return { level, magical: false };
  }

  function obscurementAt(battle, cell, sources = null) {
    const here = spot(cell.x, cell.y, cell.z || 0);
    let o = 0;
    for (const z of visionZones(battle)) {
      if (!battle.inZone(z, here)) continue;
      o = Math.max(o, z.darkness || z.obscures === "heavy" ? 2 : 1);
    }
    if (o < 2) o = Math.max(o, 2 - lightAt(battle, cell, sources).level);
    return o;
  }

  function canSee(battle, viewer, target, opts = {}) {
    const res = sight(battle, viewer, target, opts);
    return opts.why ? res : res.sees;
  }

  function sight(battle, viewer, target, { viewerAt = null, targetAt = null, ignoreHidden = false } = {}) {
    const yes = why => ({ sees: true, why }), no = why => ({ sees: false, why });
    if (viewer === target) return yes("self");
    const v = { x: viewer.x, y: viewer.y, z: viewer.z || 0, size: viewer.size || 1, ...(viewerAt || {}) };
    const t = { x: target.x, y: target.y, z: target.z || 0, size: target.size || 1, ...(targetAt || {}) };
    if (target.effects && R().isRemoved(target) && target._insideOf !== viewer.id) return no("not here");

    for (const z of battle.zones) {
      if (!z.screen) continue;
      const vin = battle.inZone(z, viewer, v), tin = battle.inZone(z, target, t);
      if (vin !== tin && (z.screen === "both" || !vin)) return no(`behind the ${z.name}`);
    }
    const S = senses(viewer);
    const d = G().distanceFt(v, t);
    const los = G().lineOfSight(battle.grid, v, t);
    if (S.blindsight >= d && los) return yes("Blindsight");
    if (S.tremorsense >= d && grounded(v) && grounded(t)) return yes("Tremorsense");
    if (viewer.effects && isBlinded(viewer)) return no("Blinded");
    if (!los) return no("no line of sight");

    const known = target.effects && R().effectDefs(target).some(({ def, effect }) => def.knownToSource && effect.sourceId === viewer.id);
    if (target.effects && !known && isInvisible(target, ignoreHidden) && !(S.truesight >= d) && !R().seesInvisible(viewer, d)) return no(isInvisible(target, true) ? "Invisible" : "Hidden");
    if (simple(battle)) return yes("in plain sight");

    const zones = visionZones(battle);
    const sources = ambient(battle.grid) < 2 ? lightSources(battle) : [];
    const vz = v.z + G().heightFt(v) / 2;
    let reason = "Heavily Obscured";
    for (const sq of G().footprint(t.x, t.y, t.size)) {
      const tz = t.z + G().heightFt(t) / 2;
      let blocked = false;
      for (const p of G().cellsOnLine(v, { x: sq.x, y: sq.y, size: 1 })) {
        const z = vz + (tz - vz) * p.t;
        const here = spot(p.x, p.y, Math.max(0, Math.floor(z / 5) * 5));
        for (const zone of zones) {
          if (!battle.inZone(zone, here)) continue;
          if (zone.darkness) {
            const dd = G().distanceFt(v, here);
            if (S.truesight >= dd || S.devilsSight >= dd) continue;

            if (zone.ownerId === viewer.id && (viewer.features || []).some(f => f.seesOwnDarkness)) continue;

            if (zone.clearFor?.includes(viewer.id)) continue;
            blocked = true; reason = "magical Darkness"; break;
          }

          if (zone.illusion && (zone.illusion.seen.includes(viewer.id) || S.truesight >= G().distanceFt(v, here))) continue;

          if (zone.clearFor?.includes(viewer.id)) continue;
          if (zone.obscures === "heavy") { blocked = true; reason = zone.name ? `inside ${zone.name}` : "Heavily Obscured"; break; }
        }
        if (blocked) break;
      }
      if (blocked) continue;

      const l = lightAt(battle, { x: sq.x, y: sq.y, z: t.z }, sources);
      if (l.level >= 1) return yes(l.level === 2 ? "Bright Light" : "Dim Light");
      if (l.magical) return yes("sees through magical Darkness");
      if (S.truesight >= d) return yes("Truesight");
      if (S.devilsSight >= d) return yes("Devil's Sight");

      if (S.darkvision >= d && !(target.features || []).some(f => f.umbralSight)) return yes("Darkvision");
      reason = "in Darkness";
    }
    return no(reason);
  }

  function clarity(battle, viewer, target, opts = {}) {
    const s = sight(battle, viewer, target, opts);
    if (!s.sees) return "none";
    if (s.why === "Blindsight" || s.why === "Tremorsense" || simple(battle)) return "clear";
    const t = { ...target, ...(opts.targetAt || {}) };
    const S = senses(viewer), d = G().distanceFt({ ...viewer, ...(opts.viewerAt || {}) }, t);
    const light = lightAt(battle, t).level;
    const lit = S.devilsSight >= d || S.truesight >= d ? 2 : S.darkvision >= d ? Math.min(2, light + 1) : light;
    const fog = visionZones(battle).some(z => z.obscures === "light" && battle.inZone(z, t));
    return lit < 2 || fog ? "light" : "clear";
  }

  function inSunlight(battle, c) {
    if (!battle) return false;
    if (battle.grid?.light === "sunlight") return true;
    if (battle.zones.some(d => d.darkness && battle.inZone(d, c))) return false;
    return lightSources(battle).some(s => s.sunlight && G().distanceFt(s.at, c) <= s.bright && G().lineOfSight(battle.grid, s.at, c));
  }

  const ambientName = grid => NAMES[ambient(grid)];

  function describeSenses(c) {
    const s = senses(c);
    const label = { darkvision: "Darkvision", blindsight: "Blindsight", tremorsense: "Tremorsense", truesight: "Truesight", devilsSight: "Devil's Sight" };
    return SENSES.filter(k => s[k]).map(k => `${label[k]} ${s[k]} ft.`).join(", ");
  }

  Arena.Vision = {
    LEVELS, ambient, ambientName, senses, describeSenses, isInvisible, isBlinded,
    lightSources, lightAt, obscurementAt, canSee, sight, clarity, simple, inSunlight
  };
})();
