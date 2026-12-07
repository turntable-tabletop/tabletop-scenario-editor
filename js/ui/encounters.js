(function () {
  "use strict";
  const STORE = "encounters";
  const tx = (mode, fn) => Arena.MapImage.storeTx(STORE, mode, fn);

  function kindOf(c) {
    if (c.kind !== "hero") return "monster";
    return String(c.templateId).startsWith("char-") ? "char" : "hero";
  }

  function summary(roster) {
    const counts = Arena.Teams.PLAYABLE.map(t => [t, roster.filter(e => e.team === t.id).length]).filter(([, n]) => n);
    return counts.map(([t, n]) => `${n} ${t.name}`).join(" vs ");
  }

  const Encounters = {

    list: () => tx("readonly", st => st.getAll()).then(all => (all || []).map(r => ({
      id: r.id, name: r.name, saved: r.saved, summary: summary(r.roster || []), count: (r.roster || []).length,
      width: r.grid?.width, height: r.grid?.height, hex: !!r.grid?.hex, hasImage: !!r.image, mapName: r.map?.name || ""
    })).sort((a, b) => b.saved - a.saved)),
    get: id => tx("readonly", st => st.get(id)),
    put: rec => tx("readwrite", st => st.put(rec)),
    del: id => tx("readwrite", st => st.delete(id)),
    newId: () => "enc-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),

    snapshot(app, id, name) {
      const builds = Arena.Storage.load();
      const index = new Map(app.roster.map((c, i) => [c.id, i]));
      const roster = app.roster.map(c => {
        const kind = kindOf(c);
        const e = { kind, id: c.templateId, name: c.name, team: c.team, controller: c.controller, x: c.x, y: c.y, z: c.z || 0 };
        if (c.inLair) e.inLair = true;
        if (c.regional === false) e.regional = false;
        if (c.mountId && index.has(c.mountId)) { e.mount = index.get(c.mountId); e.mountControl = c.mountControl; }
        if (kind === "char") { const b = builds.find(b => "char-" + b.id === c.templateId); if (b) e.build = b; }
        return e;
      });
      const g = app.grid;
      const mapName = app.mapName || Arena.Maps.find(m => m.id === app.mapId)?.name || "";
      return { id, name, saved: Date.now(), map: { id: app.mapId, name: mapName }, grid: g.toJSON(),
        image: g.bg ? Arena.MapImage.blobOf(g.bg.key) : null, extraTeams: !!app.extraTeams, roster };
    },

    creatures(rec, app, skip = () => false) {
      const mine = new Map(app.myCharacters().map(t => [t.id, t]));
      const missing = [], list = [], entries = [], made = new Map();
      (rec.roster || []).forEach((e, i) => {
        if (skip(e)) return;
        let tpl = e.kind === "char" ? mine.get(e.id) : e.kind === "hero" ? Arena.Heroes.find(h => h.id === e.id) : Arena.Monsters.find(m => m.id === e.id);

        if (!tpl && e.kind === "char" && e.build) { try { tpl = Arena.compileBuild(e.build).template; } catch (err) { tpl = null; } }
        if (!tpl) return missing.push(e.name || e.id);
        const c = Arena.createCombatant(tpl, { team: e.team, controller: e.controller === "player" ? "player" : "ai", x: e.x, y: e.y, z: e.z || 0 });
        c.name = e.name || tpl.name;
        if (e.inLair && tpl.lair) c.inLair = true;
        if (e.regional === false) c.regional = false;
        made.set(i, c);
        list.push(c); entries.push(e);
      });

      (rec.roster || []).forEach((e, i) => {
        const c = made.get(i), m = e.mount != null && made.get(e.mount);
        if (c && m) { c.mountId = m.id; c.mountControl = e.mountControl === "controlled" ? "controlled" : "independent"; }
      });
      return { list, missing, entries };
    },

    async exportFile(rec) {
      const data = { format: "trial-arena-encounter", version: 1, ...rec,
        image: rec.image ? await Arena.MapImage.blobToDataUrl(rec.image) : null };
      Arena.MapImage.download(data, Arena.MapImage.fileSlug(rec.name || "encounter") + ".arena-encounter.json");
    },

    async fromFile(data) {
      if (data?.format !== "trial-arena-encounter" || !data.grid?.rows || !Array.isArray(data.roster)) throw new Error("That file isn't a saved encounter from this app.");
      const image = data.image ? await (await fetch(data.image)).blob() : null;
      const { format, version, ...rec } = data;
      return { ...rec, image, id: null };
    }
  };

  const BUDGET = [null,
    [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
    [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
    [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
    [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000]];

  const XP_BY_CR = { "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900,
    8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000,
    19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000,
    29: 135000, 30: 155000 };
  const xpOf = t => t.xp ?? XP_BY_CR[String(t.cr)] ?? 0;

  function difficulty(roster) {
    const heroes = roster.filter(c => c.kind === "hero");
    if (!heroes.length) return null;
    const byTeam = new Map();
    for (const h of heroes) byTeam.set(h.team, (byTeam.get(h.team) || 0) + 1);
    const team = [...byTeam].sort((a, b) => b[1] - a[1] || (a[0] === "blue" ? -1 : b[0] === "blue" ? 1 : 0))[0][0];
    const party = heroes.filter(c => c.team === team);
    const budget = [0, 0, 0];
    for (const h of party) {
      const row = BUDGET[Math.max(1, Math.min(20, h.template.level || 1))];
      for (let i = 0; i < 3; i++) budget[i] += row[i];
    }
    const foes = roster.filter(c => c.team !== team);
    const monsters = foes.filter(c => c.kind !== "hero");

    const xp = monsters.reduce((t, c) => t + xpOf(c.template), 0);
    const notes = [];
    const foeHeroes = foes.length - monsters.length;
    if (foeHeroes) notes.push(`${foeHeroes} hero${foeHeroes === 1 ? "" : "es"} on the other side ${foeHeroes === 1 ? "isn't" : "aren't"} counted (heroes have no XP value).`);
    const allies = roster.filter(c => c.team === team && c.kind !== "hero").length;
    if (allies) notes.push(`${allies} allied monster${allies === 1 ? "" : "s"} on the heroes' side ${allies === 1 ? "isn't" : "aren't"} counted and make${allies === 1 ? "s" : ""} the fight easier.`);
    const top = Math.max(...party.map(h => h.template.level || 1));
    const big = monsters.filter(c => Arena.crValue(c.template.cr) > top);
    if (big.length) notes.push(`${[...new Set(big.map(c => c.template.name))].join(", ")} ${big.length === 1 ? "has" : "have"} a CR above the party's highest level: expect big hits.`);
    const rating = !xp ? "none" : xp <= budget[0] ? "low" : xp <= budget[1] ? "moderate" : xp <= budget[2] ? "high" : "beyond";
    return { team, heroes: party.length, levels: party.map(h => h.template.level || 1), budget, xp, rating, notes };
  }
  Encounters.difficulty = difficulty;
  Encounters.xpOf = xpOf;

  Arena.Encounters = Encounters;
})();
