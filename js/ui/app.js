(function () {
  "use strict";
  const R = Arena.Rules;

  const App = {
    phase: "setup",
    grid: null,
    mapId: Arena.Maps[0].id,
    roster: [],
    team: "blue",
    extraTeams: false,
    tool: "move",
    pickedUpId: null,
    battle: null,
    selectedId: null,
    _mode: null,
    get mode() { return this._mode; },

    set mode(m) {
      for (const x of this.battle?.combatants || []) if (x._aimDistant) x._aimDistant = false;
      if (m?.metamagic?.includes("distant")) { const c = this.playerCreature(); if (c) c._aimDistant = m.metamagic.includes("crystal") ? "crystal" : true; }
      this._mode = m;
    },
    hoverCell: null,
    speed: 1,
    pendingAsk: null,
    flyTarget: null,
    zoom: null,
    hexMap: false,
    savedMaps: [],
    mapName: "",
    savedMapId: null,
    savedEncounters: [],
    encounterName: "",
    savedEncounterId: null,
    keepHeroes: false,

    init() {
      try { this.hexMap = localStorage.getItem("arena.hexMap") === "1"; } catch (e) {   }
      this.grid = this.gridFor(Arena.Maps[0]);
      Arena.Geometry.useGrid(this.grid);

      Arena.MapImage.onReady = () => this.render();
      this.refreshSavedMaps();
      this.refreshSavedEncounters();

      const H = id => Arena.Heroes.find(h => h.id === id);
      const M = id => Arena.Monsters.find(m => m.id === id);
      ["sample-fighter", "sample-rogue", "sample-cleric", "sample-wizard"].forEach(id => this.addToRoster(H(id), "blue"));
      ["goblin-boss", "goblin-warrior", "goblin-warrior", "goblin-warrior", "wolf", "wolf"].forEach(id => this.addToRoster(M(id), "red"));

      Arena.Board.init(this);
      Arena.Panels.init(this);
      Arena.BuilderUI.init(this);
      Arena.Settings.init();
      document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => this.showView(b.dataset.view)));

      document.getElementById("startBtn").addEventListener("click", () => this.startBattle());
      document.getElementById("resetBtn").addEventListener("click", () => this.resetToSetup());
      document.querySelectorAll("[data-speed]").forEach(b => b.addEventListener("click", () => {
        this.speed = Number(b.dataset.speed);
        if (this.battle) this.battle.speed = this.speed;
        document.querySelectorAll("[data-speed]").forEach(o => o.setAttribute("aria-pressed", o === b));
      }));
      document.getElementById("hint").addEventListener("click", e => { if (e.target.closest('[data-cmd="skip-pick"]')) this.resolvePick(null); });
      document.addEventListener("keydown", e => {
        if (e.key === "Escape") { if (this.pendingPick) return this.resolvePick(null); this.pickedUpId = null; this.cancelMode(); }
      });
      window.addEventListener("resize", () => this.render());
      this.initTheme();
      this.render();
    },

    initTheme() {
      const btn = document.getElementById("themeBtn");
      const dark = () => (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
      const label = () => {
        const d = dark();
        btn.textContent = d ? "☀" : "☾";
        btn.title = btn.ariaLabel = d ? "Switch to light mode" : "Switch to dark mode";
      };
      btn.addEventListener("click", () => {
        const next = dark() ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem("arena-theme", next); } catch (e) {   }
        label();
        this.render();
      });
      matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { label(); this.render(); });
      label();
    },

    showView(view) {
      this.view = view;
      document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-selected", b.dataset.view === view));
      document.getElementById("arenaView").hidden = view !== "arena";
      document.getElementById("builderView").hidden = view !== "builder";
      document.getElementById("settingsView").hidden = view !== "settings";
      document.getElementById("arenaControls").hidden = view !== "arena";
      document.getElementById("phaseLabel").hidden = view !== "arena";
      if (view === "builder") Arena.BuilderUI.render();
      this.render();
    },

    myCharacters() {
      return Arena.Storage.load().map(b => {
        const r = Arena.compileBuild(b);
        r.template.hasErrors = r.errors.length > 0;
        return r.template;
      });
    },

    creatures() { return this.phase === "setup" ? this.roster : this.battle.combatants; },
    byId(id) { return this.creatures().find(c => c.id === id) || null; },

    showExtraTeams() {
      return this.extraTeams || this.roster.some(c => Arena.Teams.get(c.team)?.extra) || !!Arena.Teams.get(this.team)?.extra;
    },

    addToRoster(template, team) {
      const cell = this.findSpawn(template, team);
      if (!cell) return this.flash("No free space on that side of the map.");

      const same = this.roster.filter(c => c.templateId === template.id).length;
      const c = Arena.createCombatant(template, { team, controller: template.kind === "hero" ? "player" : "ai", x: cell.x, y: cell.y });
      c.z = this.grid.standZ(cell.x, cell.y, c.size);
      if (same) c.name = `${template.name} ${same + 1}`;
      this.roster.push(c);
      this.render();
    },

    findSpawn(template, team, grid = this.grid) {
      const size = template.size || 1;
      if (team === "green" || team === "purple") return this.findSpawnVertical(size, team === "green", grid);
      const span = Math.min(grid.width, 24), left = Math.floor((grid.width - span) / 2);
      const order = [1, 2, 0, 3, 4];
      for (let i = 5; i < span; i++) order.push(i);

      for (let i = -1; left + i >= 0 || left + span - 1 - i < grid.width; i--) order.push(i);
      const cols = [...new Set(order.map(i => team === "blue" ? left + i : left + span - size - i))].filter(x => x >= 0 && x <= grid.width - size);
      const mid = Math.floor(grid.height / 2);
      const rows = [];
      for (let d = 0; d < grid.height; d++) { rows.push(mid + d); if (d) rows.push(mid - d); }
      for (const x of cols) for (const y of rows) {
        if (this.canPlace({ size, id: null }, x, y)) return { x, y };
      }
      return null;
    },

    findSpawnVertical(size, top, grid = this.grid) {
      const span = Math.min(grid.height, 24), upper = Math.floor((grid.height - span) / 2);
      const order = [1, 2, 0, 3, 4];
      for (let i = 5; i < span; i++) order.push(i);
      for (let i = -1; upper + i >= 0 || upper + span - 1 - i < grid.height; i--) order.push(i);
      const rows = [...new Set(order.map(i => top ? upper + i : upper + span - size - i))].filter(y => y >= 0 && y <= grid.height - size);
      const mid = Math.floor(grid.width / 2);
      const cols = [];
      for (let d = 0; d < grid.width; d++) { cols.push(mid + d); if (d) cols.push(mid - d); }
      for (const y of rows) for (const x of cols) {
        if (x >= 0 && x <= grid.width - size && this.canPlace({ size, id: null }, x, y)) return { x, y };
      }
      return null;
    },

    placeZ(c, x, y) {
      const g = this.grid, floor = g.standZ(x, y, c.size || 1);
      const above = c.x != null && c.x >= 0 && R.canFly?.(c) ? Math.max(0, (c.z || 0) - g.standZ(c.x, c.y, c.size || 1)) : 0;
      return Math.min(floor + above, Math.max(floor, g.maxZ(c.size || 1)));
    },
    canPlace(c, x, y, z = this.placeZ(c, x, y)) {
      const G = Arena.Geometry, h = G.heightFt(c);
      if (!this.grid.isLevel(x, y, c.size || 1)) return false;
      return G.footprint(x, y, c.size).every(cell =>
        this.grid.inBounds(cell.x, cell.y) && this.grid.canHold(cell.x, cell.y, z) &&
        !this.roster.some(o => o.id !== c.id && o.mountId !== c.id && c.mountId !== o.id && G.covers(o, cell.x, cell.y) &&
          G.spansOverlap(o.z || 0, G.heightFt(o), z, h)));
    },

    changeStartHeight(id, dir) {
      const c = this.byId(id);
      if (!c || !R.canFly(c)) return;
      let z = Math.max(this.grid.standZ(c.x, c.y, c.size), Math.min(this.grid.maxZ(c.size), (c.z || 0) + dir * 5));
      if (z === (c.z || 0)) return;

      while (z !== (c.z || 0) && !this.canPlace(c, c.x, c.y, z)) z -= Math.sign(dir) * 5;
      if (z === (c.z || 0)) return this.flash("Someone is in the way.");
      c.z = z;
      this.render();
    },

    setCeiling(ft) {
      this.grid.ceiling = ft;
      for (const c of this.roster) c.z = Math.min(c.z || 0, this.grid.maxZ(c.size));
      this.render();
    },

    setTheme(theme) {
      this.grid.theme = theme;
      this.grid.rev++;
      this.render();
    },

    setLook(look) {
      (this.looks = this.looks || {})[this.tool] = look || null;
      this.render();
    },

    paintLook() {
      return (this.grid.theme || "plain") !== "plain" ? this.looks?.[this.tool] || null : null;
    },

    setLight(level) {
      this.grid.light = level;
      this.render();
    },

    setRide(id, value) {
      const c = this.byId(id);
      if (!c) return;
      const [mountId, control] = String(value || "").split(":");
      const m = mountId && this.byId(mountId);
      if (!m) {
        if (c.mountId) {
          const from = this.byId(c.mountId);
          delete c.mountId; delete c.mountControl; delete c.spaceSize;

          c.x = -99; c.y = -99;
          const spot = from && this.nearSpot(c, from) || this.findSpawn(c.template, c.team);
          if (spot) { c.x = spot.x; c.y = spot.y; c.z = this.grid.standZ(spot.x, spot.y, c.size); } else this.removeFromRoster(c.id);
        }
        return this.render();
      }
      if (!this.mountChoices(c).includes(m)) return this.flash(Arena.Mounts.canRide(c, m, []) === true ? "Can't ride that one" : Arena.Mounts.canRide(c, m, []));
      c.mountId = m.id;
      c.mountControl = control === "controlled" && Arena.Mounts.trained(m) ? "controlled" : "independent";
      this.syncRoster();
      this.render();
    },

    mountChoices(c) {
      const riders = this.roster.filter(o => o.mountId);
      return this.roster.filter(m => m.id !== c.id && Arena.Mounts.canRide(c, m, []) === true &&
        !riders.some(o => o.id !== c.id && o.mountId === m.id) && !m.mountId && !riders.some(o => o.mountId === c.id));
    },

    nearSpot(c, m) {
      for (let r = 1; r <= 3; r++) for (const p of Arena.Geometry.ring(m.x, m.y, r)) if (this.canPlace(c, p.x, p.y, this.grid.standZ(p.x, p.y, c.size))) return p;
      return null;
    },

    syncRoster() {
      for (const c of this.roster) {
        if (!c.mountId) continue;
        const m = this.byId(c.mountId);
        if (!m || m.team !== c.team || Arena.Mounts.canRide(c, m, []) !== true || m.mountId) {
          delete c.mountId; delete c.mountControl; delete c.spaceSize;
          if (m) { const spot = this.nearSpot(c, m); if (spot) { c.x = spot.x; c.y = spot.y; c.z = this.grid.standZ(spot.x, spot.y, c.size); } }
          continue;
        }
        c.x = m.x; c.y = m.y; c.z = m.z || 0; c.spaceSize = m.size;
      }
    },

    removeFromRoster(id) {
      this.roster = this.roster.filter(c => c.id !== id);
      if (this.selectedId === id) this.selectedId = null;
      this.render();
    },

    toggleLair(id) {
      const c = this.byId(id);
      c.inLair = !c.inLair;
      this.render();
    },

    toggleRegion(id) {
      const c = this.byId(id);
      c.regional = c.regional === false;
      this.render();
    },

    toggleController(id) {
      const c = this.byId(id);
      c.controller = c.controller === "player" ? "ai" : "player";

      for (const o of this.roster) if (o.mountId === c.id && o.mountControl === "controlled") o.controller = c.controller;
      if (c.mountId && c.mountControl === "controlled") { const m = this.byId(c.mountId); if (m) m.controller = c.controller; }
      this.render();
    },

    gridFor(m) {
      const g = m.rows ? Arena.Grid.fromRows(m.rows, m.ceiling ?? null, m.legend || {}) : Arena.Grid.blank(m.width, m.height, m.ceiling ?? null);
      g.light = m.light || "bright";
      g.theme = m.theme || "plain";
      g.roundCorners = !!m.roundCorners;
      g.hex = !!this.hexMap;
      return g;
    },

    setHexMap(hex) {
      if (this.grid.bg) return this.flash("This map's grid comes from its picture: use “Line up the grid” to change it.");
      this.hexMap = !!hex;
      try { localStorage.setItem("arena.hexMap", this.hexMap ? "1" : "0"); } catch (e) {   }
      this.grid.hex = this.hexMap;
      Arena.Geometry.useGrid(this.grid);
      this.settleRoster();
      this.centerView = true;
      this.render();
    },

    setMap(id) {
      if (String(id).startsWith("user:")) return this.loadSavedMap(id.slice(5));
      const m = Arena.Maps.find(m => m.id === id);
      this.replaceGrid(this.gridFor(m), id);
      this.mapName = ""; this.savedMapId = null;
      this.render();
    },

    replaceGrid(grid, mapId) {
      const old = this.grid;
      this.suggestion = null;
      this.grid = grid;
      this.mapId = mapId;
      Arena.Geometry.useGrid(this.grid);

      for (const c of this.roster) {
        if (c.team === "red") c.x += this.grid.width - old.width;
        if (c.team === "purple") c.y += this.grid.height - old.height;
      }
      this.settleRoster();
      this.centerView = true;
    },

    refreshSavedMaps() {
      return Arena.MapStore.list().then(list => { this.savedMaps = list; this.render(); }).catch(() => { this.savedMaps = []; });
    },

    async importMapFile(file) {
      if (!file) return;
      let r;
      try { r = await Arena.MapImage.importFile(file); } catch (e) { return this.flash(e.message); }
      if (r.kind === "encounter") return this.importEncounter(r.data);
      if (r.kind === "map") {
        this.replaceGrid(r.grid, "custom");
        this.mapName = r.name; this.savedMapId = null;
        this.suggestion = null;
        if (r.note) this.flash(r.note);
        return this.render();
      }
      const img = Arena.MapImage.get(r.key), found = Arena.MapImage.detect(img);
      Arena.MapImage.openAligner(this, { key: r.key, name: r.name, ...found, hex: false, lines: !found.found,
        status: found.found ? `Found a grid every ${found.cell} px. Check the corners, and nudge it if it drifts.`
          : `No grid lines found, so the size is a guess (${found.cell} px). Set it by hand, or type how many squares across the map is.`,
        onDone: res => this.useMapPicture(res) });
    },

    useMapPicture(res, keep = null) {
      const g = new Arena.Grid(res.width, res.height);
      g.hex = res.hex;
      g.bg = { key: res.key, cell: res.cell, offX: res.offX, offY: res.offY, lines: res.lines, overlay: keep?.bg?.overlay || "faint" };
      if (keep) {

        g.ceiling = keep.ceiling; g.light = keep.light;
        for (let y = 0; y < Math.min(g.height, keep.height); y++) for (let x = 0; x < Math.min(g.width, keep.width); x++) g.set(x, y, keep.get(x, y));
      }
      this.replaceGrid(g, "custom");
      if (res.name) this.mapName = res.name;
      if (!keep) { this.savedMapId = null; this.tool = "wall"; }
      this.render();
    },

    realignPicture() {
      const g = this.grid, bg = g.bg;
      if (!bg || !Arena.MapImage.get(bg.key)) return;
      Arena.MapImage.openAligner(this, { key: bg.key, name: this.mapName, cell: bg.cell, offX: bg.offX, offY: bg.offY, hex: g.hex, lines: bg.lines !== false,
        okLabel: "Apply", onDone: res => this.useMapPicture(res, g) });
    },

    suggestTerrain() {
      const g = this.grid, r = Arena.MapAuto.suggest(g);
      if (!r) return this.flash("The picture is still loading.");
      this.suggestion = { ...r, types: r.groups.map(gr => gr.guess), grid: g,
        before: { tiles: g.tiles.slice(), looks: g.looks ? g.looks.slice() : null } };
      this.applySuggestion();
    },
    applySuggestion() {
      const s = this.suggestion, g = this.grid;
      if (!s || s.grid !== g) return;
      for (let i = 0; i < g.tiles.length; i++) {
        const c = s.cluster[i];
        if (c < 0) continue;
        const x = i % g.width, y = (i - x) / g.width;
        if (g.doorAt(x, y)) continue;
        if (g.tiles[i] !== s.types[c]) g.set(x, y, s.types[c]);
      }
      g.rev++;
      this.mapId = "custom";
      this.settleRoster();
      this.render();
    },
    setSuggestType(group, type) {
      if (!this.suggestion) return;
      this.suggestion.types[group] = type;
      this.applySuggestion();
    },
    endSuggestion(keep) {
      const s = this.suggestion;
      this.suggestion = null;
      if (!keep && s && s.grid === this.grid) {
        this.grid.tiles = s.before.tiles; this.grid.looks = s.before.looks; this.grid.rev++;
        this.settleRoster();
      }
      this.render();
    },

    setPictureOption(key, value) {
      if (!this.grid.bg) return;
      this.grid.bg[key] = value;
      this.grid.rev++;
      this.render();
    },

    removePicture() {
      this.grid.bg = null;
      this.grid.rev++;
      this.render();
    },

    async saveMap(name) {
      name = String(name || "").trim() || this.mapName || "My map";
      const same = this.savedMaps.find(m => m.name.toLowerCase() === name.toLowerCase());
      const id = same?.id || Arena.MapStore.newId();
      const image = this.grid.bg ? Arena.MapImage.blobOf(this.grid.bg.key) : null;
      try {
        await Arena.MapStore.put({ id, name, saved: Date.now(), grid: this.grid.toJSON(), image });
      } catch (e) { return this.flash(e.message || "Couldn't save the map."); }
      this.mapName = name; this.savedMapId = id; this.mapId = "user:" + id;
      await this.refreshSavedMaps();
      this.flash(same ? `Saved over “${name}”.` : `Saved “${name}”.`);
    },

    async loadSavedMap(id) {
      let rec;
      try { rec = await Arena.MapStore.get(id); } catch (e) { return this.flash(e.message); }
      if (!rec) return this.flash("That map is gone.");

      const key = rec.image ? "saved-" + id : null;
      if (key && !Arena.MapImage.has(key)) { try { await Arena.MapImage.add(rec.image, key); } catch (e) { this.flash(e.message); } }
      const g = Arena.Grid.fromJSON(rec.grid, key);
      this.replaceGrid(g, "user:" + id);
      this.mapName = rec.name; this.savedMapId = id;
      this.render();
    },

    async deleteSavedMap(id) {
      try { await Arena.MapStore.del(id); } catch (e) { return this.flash(e.message); }
      if (this.savedMapId === id) { this.savedMapId = null; this.mapId = "custom"; }
      await this.refreshSavedMaps();
    },

    exportMap() { Arena.MapImage.exportMap(this.grid, this.mapName || "Battlemap"); },

    refreshSavedEncounters() {
      return Arena.Encounters.list().then(list => { this.savedEncounters = list; this.render(); }).catch(() => { this.savedEncounters = []; });
    },

    async saveEncounter(name) {
      name = String(name || "").trim() || this.encounterName || (this.mapName ? `${this.mapName} encounter` : "My encounter");
      const same = this.savedEncounters.find(m => m.name.toLowerCase() === name.toLowerCase());
      const id = same?.id || Arena.Encounters.newId();
      try { await Arena.Encounters.put(Arena.Encounters.snapshot(this, id, name)); }
      catch (e) { return this.flash(e.message || "Couldn't save the encounter."); }
      this.encounterName = name; this.savedEncounterId = id;
      await this.refreshSavedEncounters();
      this.flash(same ? `Saved over “${name}”.` : `Saved “${name}”.`);
    },

    async loadEncounter(id) {
      let rec;
      try { rec = await Arena.Encounters.get(id); } catch (e) { return this.flash(e.message); }
      if (!rec) return this.flash("That encounter is gone.");
      await this.applyEncounter(rec, id);
    },

    async applyEncounter(rec, id) {
      if (this.phase !== "setup") return;

      let key = null;
      if (rec.image) {
        key = id ? "enc-" + id : null;
        if (!key || !Arena.MapImage.has(key)) {
          try { key = await Arena.MapImage.add(rec.image, ...(key ? [key] : [])); } catch (e) { this.flash(e.message); key = null; }
        }
      }
      const grid = Arena.Grid.fromJSON(rec.grid, key);
      const kept = this.keepHeroes ? this.roster.filter(c => c.kind === "hero") : [];
      const keep = kept.length > 0;
      const { list, missing } = Arena.Encounters.creatures(rec, this, e => keep && e.kind !== "monster");

      const mapId = rec.map?.id || "custom";
      const known = Arena.Maps.some(m => m.id === mapId) || (mapId.startsWith("user:") && this.savedMaps.some(m => "user:" + m.id === mapId));
      this.roster = [];
      this.replaceGrid(grid, known ? mapId : "custom");
      this.mapName = known && !mapId.startsWith("user:") ? "" : rec.map?.name || "";
      this.savedMapId = known && mapId.startsWith("user:") ? mapId.slice(5) : null;

      this.roster = list;
      if (keep) {

        const slots = (rec.roster || []).filter(e => e.kind !== "monster");
        for (const c of kept) {
          const i = slots.findIndex(e => e.team === c.team);
          const s = i >= 0 ? slots.splice(i, 1)[0] : null;
          delete c.mountId; delete c.mountControl; delete c.spaceSize;
          c.x = s ? s.x : -99; c.y = s ? s.y : -99; c.z = s ? Math.min(s.z || 0, R.canFly(c) ? Infinity : 0) : 0;
          this.roster.push(c);
        }
      }
      this.syncRoster();
      this.settleRoster();
      this.extraTeams = this.extraTeams || !!rec.extraTeams;
      this.selectedId = null; this.pickedUpId = null; this.suggestion = null;
      this.encounterName = rec.name || ""; this.savedEncounterId = id || null;
      this.flash(`Loaded “${rec.name}”.` + (missing.length ? ` Left out (not available any more): ${missing.join(", ")}.` : ""));
      this.render();
    },

    async deleteEncounter(id) {
      try { await Arena.Encounters.del(id); } catch (e) { return this.flash(e.message); }
      if (this.savedEncounterId === id) this.savedEncounterId = null;
      await this.refreshSavedEncounters();
    },

    exportEncounter() {
      const name = this.encounterName || (this.mapName ? `${this.mapName} encounter` : "Encounter");
      Arena.Encounters.exportFile(Arena.Encounters.snapshot(this, this.savedEncounterId, name)).catch(e => this.flash(e.message));
    },

    async importEncounter(data) {
      let rec;
      try { rec = await Arena.Encounters.fromFile(data); } catch (e) { return this.flash(e.message); }
      const taken = n => this.savedEncounters.some(m => m.name.toLowerCase() === n.toLowerCase());
      let name = rec.name || "Imported encounter";
      for (let i = 2; taken(name); i++) name = `${rec.name || "Imported encounter"} ${i}`;
      rec.name = name; rec.id = Arena.Encounters.newId(); rec.saved = Date.now();
      try { await Arena.Encounters.put(rec); } catch (e) { this.flash(e.message); rec.id = null; }
      await this.applyEncounter(rec, rec.id);
      await this.refreshSavedEncounters();
    },

    resizeMap(width, height) {
      const { grid, dx, dy } = this.grid.resized(width, height);
      if (grid.width === this.grid.width && grid.height === this.grid.height) return this.render();
      this.grid = grid;
      for (const c of this.roster) { c.x += dx; c.y += dy; }
      this.mapId = "custom";
      this.settleRoster();
      this.centerView = true;
      this.render();
    },

    settleRoster() {
      const misplaced = [];
      for (const c of this.roster) {
        c.z = Math.max(this.grid.standZ(c.x, c.y, c.size), Math.min(c.z || 0, this.grid.maxZ(c.size)));
        if (!this.canPlace(c, c.x, c.y, c.z)) misplaced.push(c);
      }
      for (const c of misplaced) {
        c.x = -99; c.y = -99;
        const spot = this.findSpawn(c.template, c.team);
        if (spot) { c.x = spot.x; c.y = spot.y; c.z = this.grid.standZ(spot.x, spot.y, c.size); }
      }

      const lost = this.roster.filter(c => c.x < 0);
      if (lost.length) {
        this.roster = this.roster.filter(c => c.x >= 0);
        this.flash(`No room for ${lost.map(c => c.name).join(", ")}: removed from the field.`);
      }
    },

    setupClick(x, y) {
      if (this.tool !== "move") return this.paint(x, y);

      const here = this.roster.filter(c => Arena.Geometry.covers(c, x, y)).sort((a, b) => (b.z || 0) - (a.z || 0) || (a.mountId ? 1 : 0) - (b.mountId ? 1 : 0))[0];
      if (this.pickedUpId) {
        const c = this.byId(this.pickedUpId);
        if (here && here !== c && !(c.mountId === here.id || here.mountId === c.id)) { this.pickedUpId = here.id; this.selectedId = here.id; }
        else if (this.canPlace(c, x, y)) {
          if (c.mountId) { delete c.mountId; delete c.mountControl; delete c.spaceSize; }
          c.z = this.placeZ(c, x, y); c.x = x; c.y = y; this.pickedUpId = null; this.syncRoster();
        }
        else this.flash(`That ${Arena.Geometry.isHex() ? "hex" : "square"} is blocked.`);
      } else if (here) {
        this.pickedUpId = here.id;
        this.selectedId = here.id;
      }
      this.render();
    },

    doorOptions() { return (this._doorOpts = this._doorOpts || { material: "wood", state: "closed", lock: "good" }); },
    setDoorOption(key, value) { this.doorOptions()[key] = value; this.render(); },

    newDoor() {
      const o = this.doorOptions(), st = o.state;
      if (o.material.startsWith("portcullis-")) return Arena.Objects.portcullis({ material: o.material.slice(11), open: st.startsWith("raised"), winch: st.endsWith("-b") ? "b" : "a" });
      return Arena.Objects.door({ material: o.material, open: st === "open", locked: st.startsWith("locked"), lock: o.lock, barred: st.endsWith("-a") ? "a" : st.endsWith("-b") ? "b" : null });
    },

    siegeType() { return this._siegeType || "ballista"; },
    setSiegeType(type) { this._siegeType = type; this.render(); },
    siegeFacing() { return this._siegeFacing || "n"; },
    setSiegeFacing(f) { this._siegeFacing = f; this.render(); },

    lightType() { return this._lightType || "torch"; },
    setLightType(type) { this._lightType = type; this.render(); },

    paint(x, y, first = true) {
      if (this.tool === "light") {
        const i = y * this.grid.width + x, old = this.grid.lights?.get(i);
        if (first) this._lightClick = i;
        else if (this._lightClick === i) return;
        if (old && old.type === this.lightType()) { if (first) { this.grid.removeLight(x, y); this.mapId = "custom"; this.render(); } return; }
        this.grid.addLight(x, y, Arena.Lights.light({ type: this.lightType() }));
        this.mapId = "custom";
        return this.render();
      }
      if (this.tool === "siege") {
        const w = Arena.Siege.weapon({ type: this.siegeType(), facing: this.siegeFacing() });
        const cells = Arena.Geometry.footprint(x, y, w.size);
        if (cells.some(c => !this.grid.inBounds(c.x, c.y))) return this.flash("It doesn't fit there: too close to the edge.");

        if (w.blocks && this.roster.some(c => cells.some(p => Arena.Geometry.covers(c, p.x, p.y)))) return;
        if (cells.some(p => this.grid.siegeAt(p.x, p.y)?.type === w.type)) return;
        this.grid.addSiege(x, y, w);
        this.mapId = "custom";
        return this.render();
      }
      if (this.tool === "door") {
        const d = this.newDoor(), old = this.grid.doorAt(x, y);

        if (!d.open && this.roster.some(c => Arena.Geometry.covers(c, x, y))) return;
        if (old && ["kind", "material", "open", "locked", "lock", "barred", "winch"].every(k => old[k] === d[k])) return;
        this.grid.addDoor(x, y, d);
        this.mapId = "custom";
        return this.render();
      }

      if (this.tool === "wall" && this.roster.some(c => Arena.Geometry.covers(c, x, y))) return;
      if (this.tool === "pit" && this.roster.some(c => !(c.z > 0) && Arena.Geometry.covers(c, x, y))) return;
      if (this.grid.get(x, y) === this.tool && this.grid.lookAt(x, y) === this.paintLook()) return;
      this.grid.set(x, y, this.tool, this.paintLook());
      this.mapId = "custom";
      this.render();
    },

    startBattle() {
      if (new Set(this.roster.map(c => c.team)).size < 2) {
        return this.flash("At least two teams need a creature.");
      }

      const fresh = new Map();
      const combatants = this.roster.map(r => {

        let tpl = r.inLair ? Arena.inLair(r.template) : r.template;
        if (r.regional !== false) tpl = Arena.inRegion(tpl);
        const c = Arena.createCombatant(tpl, { team: r.team, controller: r.controller, x: r.x, y: r.y, z: r.z || 0 });
        c.name = r.name;
        fresh.set(r.id, c);
        return c;
      });

      for (const r of this.roster) if (r.mountId && fresh.get(r.mountId)) { const c = fresh.get(r.id); c.mountedOn = fresh.get(r.mountId).id; c.mountControl = r.mountControl; }
      this.phase = "battle";
      this.mode = null;
      this.pickedUpId = null;
      this.selectedId = null;
      Arena.Panels.clearLog(this);
      this.battle = new Arena.Battle({ grid: this.grid.clone(), combatants, ui: this.battleCallbacks() });
      this.battle.speed = this.speed;
      this.battle.run().catch(err => { console.error(err); this.flash("Something went wrong: " + err.message); });
      this.render();
    },

    resetToSetup() {
      this.battle?.abort();
      Arena.Panels.closeAsk(this);
      this.battle = null;
      this.phase = "setup";
      this.mode = null;
      this.selectedId = null;
      Arena.Panels.clearLog(this);
      this.render();
    },

    battleCallbacks() {
      return {
        onLog: entry => Arena.Panels.appendLog(this, entry),

        onLogReset: entries => { Arena.Panels.clearLog(); for (const e of entries) Arena.Panels.appendLog(this, e); },
        onChange: () => this.render(),
        onFx: ev => Arena.Board.fx(this, ev),
        onTurnStart: c => { this.mode = null; this.selectedId = c.id; this.flyTarget = c.z || 0; this.render(); },
        playerTurn: () => this.render(),
        ask: (c, prompt) => Arena.Panels.ask(this, c, prompt),

        pickSquare: (c, prompt) => new Promise(resolve => { this.pendingPick = { creature: c, prompt, resolve }; this.render(); }),
        onEnd: () => { this.mode = null; this.render(); }
      };
    },

    playerCreature() {
      const b = this.battle;
      if (this.phase !== "battle" || !b || b.over) return null;
      const c = b.current();
      return c && c.controller === "player" && c.turn && !c.turn.ended && R.isActive(c) ? c : null;
    },
    canInteract() { return !!this.playerCreature() && !this.battle.busy && !this.pendingAsk && !this.pendingPick; },

    resolvePick(p) {
      const pick = this.pendingPick;
      if (!pick) return;
      if (!p && pick.prompt.optional === false) return this.flash(`Pick a highlighted ${Arena.Geometry.isHex() ? "hex" : "square"}.`);
      this.pendingPick = null;
      pick.resolve(p);
      this.render();
    },

    beginAction(action, slotLevel, free, metamagic) {
      const c = this.playerCreature();
      if (!c || !this.canInteract()) return;
      const ok = this.battle.canUse(c, action, { slotLevel, free, metamagic });
      if (ok !== true) return this.flash(ok);
      const type = action.target?.type || "none";
      const base = { slotLevel, free, metamagic };
      if (type === "none") return this.perform(action, { ...base, targets: [] });
      if (type === "self") return this.perform(action, { ...base, targets: [c] });
      this.mode = { action, slotLevel, free, metamagic, picks: [] };

      if (action.wall) this.mode.wall = { shape: action.wall.shapes[0].id, anchor: null, cells: [], side: null };
      this.render();
    },

    isAreaMode() { return !this.mode?.wall && ["cone", "line", "cube", "sphere", "square"].includes(this.mode?.action.target.type); },
    isWallMode() { return !!this.mode?.wall; },

    wallPlacement(hover = this.hoverCell) {
      const m = this.mode, c = this.playerCreature();
      if (!m?.wall || !c) return null;
      return Arena.Walls.placement(this.battle, c, m.action, m.wall, hover);
    },
    wallShape() { const m = this.mode; return m?.wall && (m.action.wall.shapes.find(s => s.id === m.wall.shape) || m.action.wall.shapes[0]); },
    setWallShape(id) { const w = this.mode?.wall; if (!w) return; w.shape = id; w.anchor = null; w.cells = []; w.side = null; this.render(); },
    setWallSide(side) { const w = this.mode?.wall; if (w) { w.side = side; this.render(); } },

    wallClick(x, y) {
      const w = this.mode.wall, shape = this.wallShape();
      const p = this.wallPlacement({ x, y });
      if (shape.kind === "path" || shape.kind === "panels") {
        if (w.cells.some(k => k.x === x && k.y === y)) {

          const last = w.cells[w.cells.length - 1];
          if (last.x === x && last.y === y) w.cells.pop();
          return this.render();
        }
        if (p.error) return this.flash(p.error);
        w.cells = p.cells;
        return this.render();
      }
      if (p.error && p.error !== true) return this.flash(p.error);
      if (shape.kind === "line" && !w.anchor) { w.anchor = { x, y }; return this.render(); }
      this.finishWall(p.cells, p.center);
    },

    finishWall(cells = this.mode?.wall?.cells, center = null) {
      const m = this.mode;
      if (!m?.wall || !cells?.length) return;
      const shape = this.wallShape();
      const side = m.wall.side || (shape.kind === "ring" ? "inside" : "far");
      const point = center || cells[Math.floor(cells.length / 2)];
      this.perform(m.action, { targets: [], point: { x: point.x, y: point.y }, wall: { shape: shape.id, cells: cells.map(k => ({ x: k.x, y: k.y })), center, side }, slotLevel: m.slotLevel, free: m.free, metamagic: m.metamagic });
    },
    undoWall() {
      const w = this.mode?.wall;
      if (!w) return;
      if (w.anchor) w.anchor = null; else w.cells.pop();
      this.render();
    },

    cancelMode() { this.mode = null; this.render(); },

    picksNeeded() {
      const m = this.mode;
      if (!m || m.action.target.type !== "multi") return 1;
      return m.action.target.count(this.playerCreature(), m.slotLevel || R.lowestSlot(this.playerCreature(), m.action.level));
    },

    pickTarget(t) {
      const c = this.playerCreature(), m = this.mode;
      if (!c || !m) return;
      const ok = Arena.Actions.isValidTarget(this.battle, c, m.action, t);
      if (ok !== true) return this.flash(ok);
      if (m.action.target.type === "creature") return this.perform(m.action, { targets: [t], slotLevel: m.slotLevel, free: m.free, metamagic: m.metamagic });
      if (m.action.target.distinct && m.picks.includes(t)) {
        m.picks = m.picks.filter(p => p !== t);
      } else {

        const with_ = m.action.target.validWith?.(this.battle, c, t, m.picks) ?? true;
        if (with_ !== true) return this.flash(with_);
        m.picks.push(t);
      }
      if (m.picks.length >= this.picksNeeded()) return this.perform(m.action, { targets: m.picks, slotLevel: m.slotLevel, free: m.free, metamagic: m.metamagic });
      this.render();
    },

    confirmPicks() {
      const m = this.mode;
      if (m?.picks.length) this.perform(m.action, { targets: m.picks, slotLevel: m.slotLevel, free: m.free, metamagic: m.metamagic });
    },
    undoPick() { this.mode?.picks.pop(); this.render(); },

    async perform(action, sel) {
      const c = this.playerCreature();
      this.mode = null;
      this.render();
      try { await this.battle.perform(c, action, sel); }
      catch (err) { console.error(err); this.flash("Something went wrong: " + err.message); }
      this.render();
    },

    async battleClick(x, y) {

      if (this.pendingPick) {
        const ok = this.pendingPick.prompt.valid(x, y);
        if (ok !== true) return this.flash(ok);
        return this.resolvePick({ x, y });
      }
      const m = this.mode;

      let t = m?.action.targetDead ? null : this.battle.creatureAt(x, y);
      if (m?.action.targetDead) {
        const bodies = this.battle.bodiesAt(x, y);
        const valid = bodies.filter(o => Arena.Actions.isValidTarget(this.battle, this.playerCreature(), m.action, o) === true);
        t = valid[0] || bodies[0] || null;

        if (valid.length > 1 && this.canInteract()) {
          const pick = await Arena.Panels.ask(this, this.playerCreature(), {
            title: m.action.name, text: "Several bodies lie there. Which one?",
            options: [...valid.map((o, i) => ({ id: o.id, label: o.name, primary: i === 0 })), { id: "cancel", label: "Cancel" }]
          });
          if (pick === "cancel" || pick === "no") return;
          t = this.battle.byId(pick) || t;
          if (this.mode !== m) return;
        }
      }

      const here = this.battle.creaturesAt(x, y);
      if (m && !m.action.targetDead && here.length > 1) {
        const valid = here.filter(o => Arena.Actions.isValidTarget(this.battle, this.playerCreature(), m.action, o) === true && !(m.action.target.who === "self"));
        t = valid[0] || t;

        if (valid.length > 1 && this.canInteract() && valid.some(o => o.mountedOn && valid.some(v => v.id === o.mountedOn))) {
          const pick = await Arena.Panels.ask(this, this.playerCreature(), {
            title: m.action.name, text: "A rider and its mount share that space. Which one?",
            options: [...valid.map((o, i) => ({ id: o.id, label: o.name, primary: i === 0 })), { id: "cancel", label: "Cancel" }]
          });
          if (pick === "cancel" || pick === "no") return;
          t = this.battle.byId(pick) || t;
          if (this.mode !== m) return;
        }
      }
      if (!this.canInteract()) { if (t) { this.selectedId = t.id; this.render(); } return; }
      if (m?.wall) return this.wallClick(x, y);
      const sel = { targets: [], point: { x, y }, slotLevel: m?.slotLevel, free: m?.free, metamagic: m?.metamagic };
      if (this.isAreaMode() || m?.action.target.type === "point") {
        const ok = m.action.validPoint ? m.action.validPoint(this.battle, this.playerCreature(), { x, y }) : true;
        if (ok !== true) return this.flash(ok);
        return this.perform(m.action, sel);
      }
      const door = this.battle.grid.doorAt(x, y), obj = Arena.Objects.objectAt(this.battle.grid, x, y);

      if (m && !t && obj && Arena.Objects.canStrike(m.action) && m.action.target.type === "creature") {
        const ok = Arena.Objects.validStrike(this.battle, this.playerCreature(), m.action, obj);
        if (ok !== true) return this.flash(ok);
        return this.perform(m.action, { ...sel, door: obj });
      }
      if (m) { if (t) this.pickTarget(t); return; }
      if (door && !door.open && !t) return this.doorMenu(door);
      const sw = !t && this.battle.grid.siegeAt(x, y);
      if (sw && (sw.blocks || Arena.Siege.crewCheck(this.battle, this.playerCreature(), sw) === true)) return this.siegeMenu(sw);
      const c = this.playerCreature();
      const map = this.battle.movementMapFor(c);
      const z = map.floorZ(x, y, this.moveHeight(c));

      const mv = this.battle.mover(c);

      const mine = o => o === c || o === mv;
      const canShare = t && !mine(t) && here.every(o => mine(o) || this.battle.sharesSpace(mv, o)) && map.canStop(x, y, z);
      if (t && !mine(t) && !canShare) { this.selectedId = t.id; this.render(); return; }
      if (map.canStop(x, y, z) && (x !== c.x || y !== c.y || z !== c.z)) {
        await this.battle.moveAlong(c, map.pathTo(x, y, z));
        this.render();
      }
    },

    async doorMenu(door) {
      const c = this.playerCreature(), b = this.battle, O = Arena.Objects;
      const p = { x: door.x, y: door.y };
      const st = O.stats(door);
      if (!O.reaches(b, c, door)) return this.flash(`${st.name} (${O.stateText(door, b.grid)}): move next to it first.`);
      const options = O.ACTIONS.filter(a => b.canUse(c, a) === true && a.validPoint(b, c, p) === true)
        .map((a, i) => ({ id: a.id, label: `${a.pointLabel(door)}${b.costOf(c, a) === "action" ? " · Action" : " · free"}`, primary: i === 0 }));

      for (const a of b.actionsOf(c).filter(a => a.tags?.includes("utility-door") && b.canUse(c, a) === true && a.validPoint(b, c, p) === true))
        options.push({ id: a.id, label: `Cast ${a.name}`, spell: a });
      const why = O.ACTIONS.map(a => a.validPoint(b, c, p)).find(r => r !== true);
      if (!options.length) return this.flash(`${st.name} (${O.stateText(door, b.grid)}): ${why || "nothing to do"}. Attack it to break it (AC ${st.ac}, ${st.hp}/${st.maxHp} HP).`);
      const pick = await Arena.Panels.ask(this, c, {
        title: st.name, text: `${O.stateText(door, b.grid)[0].toUpperCase()}${O.stateText(door, b.grid).slice(1)}. AC ${st.ac}, ${st.hp}/${st.maxHp} HP. Attack it with a weapon or spell to break it.`,
        options: [...options.map(({ id, label, primary }) => ({ id, label, primary })), { id: "cancel", label: "Cancel" }]
      });
      const chosen = options.find(o => o.id === pick);
      if (!chosen || !this.canInteract()) return;
      const action = chosen.spell || O.ACTIONS.find(a => a.id === pick);
      this.perform(action, { targets: [], point: p });
    },

    async siegeMenu(w) {
      const c = this.playerCreature(), b = this.battle, S = Arena.Siege, O = Arena.Objects;
      const st = O.stats(w), about = `${S.stateText(w)}. AC ${st.ac}, ${st.hp}/${st.maxHp} HP.`;
      const crew = S.crewCheck(b, c, w);
      if (crew !== true) return this.flash(`${st.name}: ${about} ${crew}.`);
      const fire = b.actionsOf(c).find(a => a.siegeWeapon === w);
      const p = { x: w.x, y: w.y };
      const options = [];
      if (b.canUse(c, S.WORK) === true && S.WORK.validPoint(b, c, p) === true) options.push({ id: "work", label: `${S.WORK.pointLabel(w)} · Action`, primary: true });
      if (fire && b.canUse(c, fire) === true) options.push({ id: "fire", label: `${fire.name} · Action`, primary: true });
      if (!options.length) return this.flash(`${st.name}: ${about} ${b.canUse(c, S.WORK) === true ? "" : "No action left."}`);
      const pick = await Arena.Panels.ask(this, c, {
        title: st.name, text: `${Arena.Siege.TYPES[w.type].text} ${about[0].toUpperCase()}${about.slice(1)}`,
        options: [...options, { id: "cancel", label: "Cancel" }]
      });
      if (!this.canInteract()) return;
      if (pick === "work") return this.perform(S.WORK, { targets: [], point: p });
      if (pick === "fire") return this.beginAction(fire);
    },

    moveHeight(c) {
      if (this.battle && this.phase === "battle") c = this.battle.mover(c);
      return R.canRise(c) && this.flyTarget !== null ? this.flyTarget : (c.z || 0);
    },

    changeFlyTarget(dir) {
      const p = this.playerCreature(), c = p && this.battle.mover(p);
      if (!c || !R.canRise(c)) return;
      this.flyTarget = Math.max(0, Math.min(this.grid.maxZ(c.size), this.moveHeight(c) + dir * 5));
      this.render();
    },

    endTurn() {

      const waiting = this.battle?._endPlayerTurn && !this.battle.busy && !this.pendingAsk;
      if (!this.canInteract() && !waiting) return;
      this.mode = null;
      this.battle.endPlayerTurn();
    },

    flash(text) {
      this.flashText = text;
      clearTimeout(this._flashTimer);
      this._flashTimer = setTimeout(() => { this.flashText = null; this.render(); }, 2600);
      this.render();
    },

    render() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = null;
        Arena.Geometry.useGrid(this.battle && this.phase === "battle" ? this.battle.grid : this.grid);
        if (this.phase === "setup") this.syncRoster();
        Arena.Board.render(this);
        Arena.Panels.render(this);
      });
    }
  };

  Arena.App = App;
  document.addEventListener("DOMContentLoaded", () => App.init());
})();
