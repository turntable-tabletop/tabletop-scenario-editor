(function () {
  "use strict";
  const R = Arena.Rules;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const ORD = Arena.Spells.ORD;
  const cache = {};

  function put(id, html) {
    if (cache[id] === html) return;
    cache[id] = html;
    $(id).innerHTML = html;
  }

  function init(app) {
    const onClick = e => {
      const b = e.target.closest("button, [data-select]");
      if (!b || b.disabled) return;
      const d = b.dataset;
      if (d.team) { app.team = d.team; app.render(); }
      if (d.add) {
        const [kind, id] = d.add.split(":");
        const list = kind === "hero" ? Arena.Heroes : kind === "char" ? app.myCharacters() : Arena.Monsters;
        app.addToRoster(list.find(t => t.id === id), app.team);
      }
      if (d.cmd === "builder") app.showView("builder");
      if (d.cmd === "more-teams") { app.extraTeams = true; app.render(); }
      if (d.remove) app.removeFromRoster(d.remove);
      if (d.control) app.toggleController(d.control);
      if (d.lair) app.toggleLair(d.lair);
      if (d.region) app.toggleRegion(d.region);
      if (d.tool) { app.tool = d.tool; app.pickedUpId = null; app.render(); }
      if (d.select) { app.selectedId = d.select; showTab("details"); app.render(); }
      if (d.act !== undefined) {
        const c = app.playerCreature();
        const action = c && app.battle.actionsOf(c)[Number(d.act)];
        if (action) app.beginAction(action, d.slot ? Number(d.slot) : undefined, d.free ? true : undefined, d.mm ? d.mm.split(",") : undefined);
      }
      if (d.acttab) { const c = app.playerCreature(); if (c) { (app.actTabs ||= {})[c.id] = d.acttab; app.render(); } }
      if (d.cmd === "cancel") app.cancelMode();
      if (d.cmd === "confirm") app.isWallMode() ? app.finishWall() : app.confirmPicks();
      if (d.cmd === "undo") app.isWallMode() ? app.undoWall() : app.undoPick();
      if (d.wallshape) app.setWallShape(d.wallshape);
      if (d.wallside) app.setWallSide(d.wallside);
      if (d.cmd === "end") app.endTurn();
      if (d.gridshape) app.setHexMap(d.gridshape === "hex");
      if (d.cmd === "resize-map") app.resizeMap($("mapW").value, $("mapH").value);
      if (d.cmd === "realign-picture") app.realignPicture();
      if (d.cmd === "remove-picture") app.removePicture();
      if (d.cmd === "save-map") app.saveMap($("mapName").value);
      if (d.cmd === "delete-map" && app.savedMapId) app.deleteSavedMap(app.savedMapId);
      if (d.cmd === "export-map") app.exportMap();
      if (d.cmd === "save-enc") app.saveEncounter($("encName").value);
      if (d.cmd === "export-enc") app.exportEncounter();
      if (d.loadEnc) app.loadEncounter(d.loadEnc);

      if (d.delEnc) { if (app.pendingDelEnc === d.delEnc) { app.pendingDelEnc = null; app.deleteEncounter(d.delEnc); } else { app.pendingDelEnc = d.delEnc; app.render(); } }
      if (d.cmd === "suggest") app.suggestTerrain();
      if (d.cmd === "suggest-keep") app.endSuggestion(true);
      if (d.cmd === "suggest-undo") app.endSuggestion(false);

      const step = e.shiftKey || e.ctrlKey || e.metaKey ? 10 : 1;
      if (d.cmd === "fly-up") app.changeFlyTarget(step);
      if (d.cmd === "fly-down") app.changeFlyTarget(-step);
      if (d.height) app.changeStartHeight(d.height, Number(d.dir) * step);
      if (d.mpage) { app.monsterPage = Math.max(0, (app.monsterPage || 0) + Number(d.mpage)); $("monList").innerHTML = monsterListHtml(app); }
    };
    const onKey = e => {
      if (e.key === "Enter" && (e.target.id === "mapW" || e.target.id === "mapH")) app.resizeMap($("mapW").value, $("mapH").value);
      if (e.key === "Enter" && e.target.id === "mapName") app.saveMap(e.target.value);
      if (e.key === "Enter" && e.target.id === "encName") app.saveEncounter(e.target.value);
    };
    const onInput = e => {
      if (e.target.id === "monSearch") { app.monsterQuery = e.target.value; app.monsterPage = 0; $("monList").innerHTML = monsterListHtml(app); }
    };
    const onChange = e => {
      if (e.target.id === "monCr") { app.monsterCr = Number(e.target.value); app.monsterPage = 0; $("monList").innerHTML = monsterListHtml(app); }
      if (e.target.id === "mapSelect") app.setMap(e.target.value);
      if (e.target.id === "themeSelect") app.setTheme(e.target.value);
      if (e.target.id === "lookSelect") app.setLook(e.target.value);
      if (e.target.dataset?.door) app.setDoorOption(e.target.dataset.door, e.target.value);
      if (e.target.id === "siegeType") app.setSiegeType(e.target.value);
      if (e.target.id === "siegeFacing") app.setSiegeFacing(e.target.value);
      if (e.target.id === "lightType") app.setLightType(e.target.value);
      if ((e.target.id === "mapW" || e.target.id === "mapH") && e.target.value === "") e.target.value = e.target.id === "mapW" ? app.grid.width : app.grid.height;
      if (e.target.id === "ceilingSelect") app.setCeiling(e.target.value === "sky" ? null : Number(e.target.value));
      if (e.target.id === "lightSelect") app.setLight(e.target.value);
      if (e.target.id === "mapFile") { app.importMapFile(e.target.files[0]); e.target.value = ""; }
      if (e.target.id === "mapName") app.mapName = e.target.value.trim();
      if (e.target.id === "encName") app.encounterName = e.target.value.trim();
      if (e.target.id === "encFile") { app.importMapFile(e.target.files[0]); e.target.value = ""; }
      if (e.target.id === "keepHeroes") app.keepHeroes = e.target.checked;
      if (e.target.dataset?.suggest !== undefined) app.setSuggestType(Number(e.target.dataset.suggest), e.target.value);
      if (e.target.id === "bgLines") app.setPictureOption("lines", e.target.checked);
      if (e.target.id === "bgOverlay") app.setPictureOption("overlay", e.target.value);
      if (e.target.dataset?.ride) app.setRide(e.target.dataset.ride, e.target.value);
    };

    for (const id of ["leftPanel", "encounterPane"]) {
      $(id).addEventListener("click", onClick);
      $(id).addEventListener("keydown", onKey);
      $(id).addEventListener("input", onInput);
      $(id).addEventListener("change", onChange);
    }

    $("boardWrap").addEventListener("dragover", e => { if (app.phase === "setup" && e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
    $("boardWrap").addEventListener("drop", e => {
      if (app.phase !== "setup" || !e.dataTransfer?.files?.length) return;
      e.preventDefault();
      app.importMapFile(e.dataTransfer.files[0]);
    });
    $("logToggle").addEventListener("click", () => setLogOpen(!logOpen));
    $("logHide").addEventListener("click", () => setLogHidden(true, app));
    $("logShow").addEventListener("click", () => setLogHidden(false, app));

    document.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey || app.view === "builder" || app.phase !== "battle" || app.pendingAsk) return;
      if (e.target.closest?.("input, select, textarea")) return;
      if (e.key.toLowerCase() === "l") { e.preventDefault(); setLogHidden(!logHidden, app); return; }
      if (!app.playerCreature()) return;
      const k = e.key.toLowerCase();
      const panel = $("leftPanel");
      let b = null;
      if (/^[1-9]$/.test(k)) b = panel.querySelector(`[data-key="${k}"]`);
      else if (k === "q" || k === "w" || k === "e") b = panel.querySelector(`[data-acttab="${{ q: "attacks", w: "spells", e: "other" }[k]}"]`);
      else if (k === "n") b = panel.querySelector('[data-cmd="end"]');
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    });
    $("initiative").addEventListener("click", e => {
      const b = e.target.closest("[data-id]");
      if (b) { app.selectedId = b.dataset.id; showTab("details"); app.render(); }
    });
    $("banner").addEventListener("click", e => {
      const b = e.target.closest("button");
      if (b?.dataset.cmd === "rematch") app.startBattle();
      if (b?.dataset.cmd === "setup") app.resetToSetup();

      if (b?.dataset.cmd === "showlog") {
        app.battle.bannerSmall = true;
        if (logHidden) setLogHidden(false, app);
        setLogOpen(true);
        render(app);
      }
      if (b?.dataset.cmd === "showresult") { app.battle.bannerSmall = false; render(app); }
    });
    document.querySelectorAll("[data-tab]").forEach(t => t.addEventListener("click", () => showTab(t.dataset.tab)));
  }

  function showTab(name) {
    document.querySelectorAll("[data-tab]").forEach(t => t.setAttribute("aria-selected", t.dataset.tab === name));
    $("encounterPane").hidden = name !== "encounter";
    $("detailsPane").hidden = name !== "details";
  }

  let logOpen = false;
  function setLogOpen(open) {
    logOpen = open;
    $("logDock").classList.toggle("open", open);
    $("logToggle").setAttribute("aria-expanded", open);
    const pane = $("logPane");
    pane.scrollTop = pane.scrollHeight;
  }

  let logHidden = false;
  try { logHidden = localStorage.getItem("arena.logHidden") === "1"; } catch (e) {   }
  function setLogHidden(hidden, app) {
    logHidden = hidden;
    try { localStorage.setItem("arena.logHidden", hidden ? "1" : "0"); } catch (e) {   }
    render(app);
    if (!hidden) { const pane = $("logPane"); pane.scrollTop = pane.scrollHeight; $("logToggle").focus(); }
    else $("logShow").focus();
  }

  function render(app) {
    const setup = app.phase === "setup";
    $("phaseLabel").textContent = setup ? "Setup" : app.battle.over ? "Battle over" : `Round ${app.battle.round || 1}`;
    $("startBtn").hidden = !setup;
    $("resetBtn").hidden = setup;

    const encTab = document.querySelector('[data-tab="encounter"]');
    $("logDock").hidden = setup || logHidden;
    $("logShow").hidden = setup || !logHidden;
    if (encTab.hidden !== !setup) {
      encTab.hidden = !setup;
      showTab(setup ? "encounter" : "details");
      requestAnimationFrame(() => {
        $("leftPanel").scrollTop = 0;
        $("logPane").scrollTop = $("logPane").scrollHeight;
      });
    }
    put("leftPanel", setup ? setupPanel(app) : turnPanel(app));
    if (setup) put("encounterPane", encounterPanel(app));
    put("initiative", initiative(app));
    put("detailsPane", details(app));
    renderHint(app);
    renderBanner(app);
  }

  const CR_BANDS = [["Any CR", 0, 99], ["CR 0–1", 0, 1], ["CR 2–4", 2, 4], ["CR 5–10", 5, 10], ["CR 11–16", 11, 16], ["CR 17+", 17, 99]];
  const PAGE = 20;

  function filteredMonsters(app) {
    const q = (app.monsterQuery || "").trim().toLowerCase();
    const [, lo, hi] = CR_BANDS[app.monsterCr || 0];
    return Arena.Monsters
      .filter(m => { const cr = Arena.crValue(m.cr); return cr >= lo && cr <= hi; })
      .filter(m => !q || m.name.toLowerCase().includes(q) || m.type.toLowerCase().includes(q))
      .sort((a, b) => Arena.crValue(a.cr) - Arena.crValue(b.cr) || a.name.localeCompare(b.name));
  }
  function pickButton(app, kind, t) {
    return `
      <button type="button" class="pick" data-add="${kind}:${t.id}" title="Add to the ${Arena.Teams.name(app.team).toLowerCase()} team">
        ${Arena.Board.swatch(t)}
        <span class="pick-name">${esc(t.name)}</span>
        <span class="pick-sub">${esc(kind === "monster" ? `CR ${t.cr} · ${t.type}${t.source ? ` · ${t.source}` : ""}` : t.subtitle)}${t.hasErrors ? " · has build problems" : ""}</span>
        <span class="pick-stats">HP ${t.hp} · AC ${t.ac}</span>
      </button>`;
  }
  function monsterListHtml(app) {
    const list = filteredMonsters(app);
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    const page = app.monsterPage = Math.min(app.monsterPage || 0, pages - 1);
    const from = page * PAGE, shown = list.slice(from, from + PAGE);
    const pager = list.length > PAGE ? `
      <div class="pager">
        <button type="button" class="btn small" data-mpage="-1" ${page === 0 ? "disabled" : ""} aria-label="Previous monsters">‹ Prev</button>
        <span>${from + 1}–${from + shown.length} of ${list.length}</span>
        <button type="button" class="btn small" data-mpage="1" ${page >= pages - 1 ? "disabled" : ""} aria-label="Next monsters">Next ›</button>
      </div>` : "";
    return `${shown.map(m => pickButton(app, "monster", m)).join("") || `<p class="empty">No monster matches.</p>`}${pager}`;
  }

  function setupPanel(app) {
    const pick = (kind, t) => `
      <button type="button" class="pick" data-add="${kind}:${t.id}" title="Add to the ${Arena.Teams.name(app.team).toLowerCase()} team">
        ${Arena.Board.swatch(t)}
        <span class="pick-name">${esc(t.name)}</span>
        <span class="pick-sub">${esc(kind === "monster" ? `CR ${t.cr} · ${t.type}${t.source ? ` · ${t.source}` : ""}` : t.subtitle)}${t.hasErrors ? " · has build problems" : ""}</span>
        <span class="pick-stats">HP ${t.hp} · AC ${t.ac}</span>
      </button>`;
    const mine = app.myCharacters();

    return `
      <section class="block">
        <h2>Build the encounter</h2>
        <div class="seg" role="group" aria-label="Team for new creatures">
          <button type="button" data-team="blue" aria-pressed="${app.team === "blue"}" class="t-blue">Blue team</button>
          <button type="button" data-team="red" aria-pressed="${app.team === "red"}" class="t-red">Red team</button>
        </div>
        ${app.showExtraTeams()
          ? `<div class="seg extra-teams" role="group" aria-label="More teams">${Arena.Teams.PLAYABLE.filter(t => t.extra).map(t =>
              `<button type="button" data-team="${t.id}" aria-pressed="${app.team === t.id}" class="t-${t.id}">${t.name} team</button>`).join("")}</div>`
          : `<button type="button" class="linklike more-teams" data-cmd="more-teams">+ more teams</button>`}
        <h3>Your characters</h3>
        ${mine.length ? `<div class="pick-list">${mine.map(h => pick("char", h)).join("")}</div>`
          : `<p class="empty">None yet. <button type="button" class="linklike" data-cmd="builder">Build one on the Characters screen.</button></p>`}
        <h3>Sample heroes</h3>
        <div class="pick-list">${Arena.Heroes.map(h => pick("hero", h)).join("")}</div>
        <h3>Monsters <span class="count">${Arena.Monsters.filter(m => !m.source).length} from the SRD${[...new Set(Arena.Monsters.map(m => m.source).filter(Boolean))].map(src => `, ${Arena.Monsters.filter(m => m.source === src).length} from ${Arena.SourceNames?.[src] || src}`).join("")}</span></h3>
        <div class="mon-filter">
          <input id="monSearch" type="search" placeholder="Search by name or type (dragon, undead…)" value="${esc(app.monsterQuery || "")}" aria-label="Search monsters">
          <select id="monCr" aria-label="Challenge rating">${CR_BANDS.map(([label], i) => `<option value="${i}" ${Number(app.monsterCr || 0) === i ? "selected" : ""}>${label}</option>`).join("")}</select>
        </div>
        <div class="pick-list" id="monList">${monsterListHtml(app)}</div>
      </section>
`;
  }

  function rideSelect(app, c) {
    const choices = app.mountChoices(c);
    const cur = c.mountId && app.byId(c.mountId);
    if (!choices.length && !cur) return "";
    const opts = [`<option value="">On foot</option>`];
    for (const m of [...new Set([...(cur ? [cur] : []), ...choices])]) {
      if (Arena.Mounts.trained(m)) opts.push(`<option value="${m.id}:controlled" ${cur === m && c.mountControl === "controlled" ? "selected" : ""}>Riding ${esc(m.name)} (controlled)</option>`);
      opts.push(`<option value="${m.id}:independent" ${cur === m && c.mountControl !== "controlled" ? "selected" : ""}>Riding ${esc(m.name)} (acts on its own)</option>`);
    }
    return `<label class="ride-ctl" title="A controlled mount moves on its rider's turn and can only Dash, Disengage or Dodge. An independent one keeps its own turn and carries the rider.">
<select data-ride="${c.id}" aria-label="Mount for ${esc(c.name)}">${opts.join("")}</select></label>`;
  }

  function encounterPanel(app) {
    const teamList = team => {
      const members = app.roster.filter(c => c.team === team);
      if (!members.length) return `<p class="empty">Nobody yet.</p>`;
      return members.map(c => `
        <div class="member${c.id === app.pickedUpId ? " picked" : ""}">
          ${Arena.Board.swatch(c.template)}
          <button type="button" class="member-name" data-select="${c.id}">${esc(c.name)}</button>
          ${c.template.lair ? `<button type="button" class="control lair${c.inLair ? " on" : ""}" data-lair="${c.id}" title="${c.inLair ? "Fighting in its lair" : "Not in its lair"}: ${c.template.lair.uses ? `${c.template.lair.uses} legendary actions` : ""}${c.template.lair.uses && c.template.lair.resistance ? ", " : ""}${c.template.lair.resistance ? `${c.template.lair.resistance} Legendary Resistances` : ""} in its lair" aria-pressed="${!!c.inLair}">Lair</button>` : ""}
          ${c.template.regional ? `<button type="button" class="control lair${c.regional !== false ? " on" : ""}" data-region="${c.id}" title="${c.regional !== false ? `Regional effects of ${esc(c.template.regional.place)} on` : "Regional effects off"}: ${esc(c.template.regional.text)}" aria-pressed="${c.regional !== false}">${esc(c.template.regional.place)}</button>` : ""}
          ${R.canFly(c) ? `<span class="height-ctl" title="Starting height (it can fly). Shift or Ctrl: 50 ft a click"><button type="button" class="control" data-height="${c.id}" data-dir="-1" aria-label="Lower ${esc(c.name)}">▼</button><span>${c.z || 0} ft</span><button type="button" class="control" data-height="${c.id}" data-dir="1" aria-label="Raise ${esc(c.name)}">▲</button></span>` : ""}
          <button type="button" class="control ${c.controller}" data-control="${c.id}" title="Switch between you and the computer">${c.controller === "player" ? "You" : "AI"}</button>
          <button type="button" class="remove" data-remove="${c.id}" aria-label="Remove ${esc(c.name)}">×</button>
          ${rideSelect(app, c)}
        </div>`).join("");
    };
    const tools = [["move", "Move tokens"], ["wall", "Wall"], ["low", "Low wall"], ["difficult", "Difficult"], ["water", "Water"], ["pit", "Impassable"], ["door", "Door"], ["siege", "Siege weapon"], ["light", "Light"], ["floor", "Floor"]];
    const ceilings = [10, 15, 20, 30, 40, 60, 100, 150, 200];
    const g = app.grid, G = Arena.Grid;
    return `
      ${savedEncounters(app)}
      <section class="block">
        <h2>On the field</h2>
        ${difficultyBox(app)}
        ${Arena.Teams.PLAYABLE.filter(t => !t.extra || app.roster.some(c => c.team === t.id) || app.team === t.id)
          .map(t => `<h3 class="t-${t.id}-text">${t.name} team</h3>${teamList(t.id)}`).join("")}
        <p class="note">“You” means you choose that creature's moves. Switch anyone to AI to let the computer play them.</p>
      </section>
      <section class="block">
        <h2>Map</h2>
        <label class="field">Preset
          <select id="mapSelect">
            ${Arena.Maps.map(m => `<option value="${m.id}" ${m.id === app.mapId ? "selected" : ""}>${esc(m.name)}</option>`).join("")}
            ${app.savedMaps.length ? `<optgroup label="Your maps">${app.savedMaps.map(m => `<option value="user:${esc(m.id)}" ${app.mapId === "user:" + m.id ? "selected" : ""}>${esc(m.name)}${m.hasImage ? " 🖼" : ""}</option>`).join("")}</optgroup>` : ""}
            ${app.mapId === "custom" ? `<option value="custom" selected disabled>Custom${app.mapName ? `: ${esc(app.mapName)}` : ""}</option>` : ""}
          </select>
        </label>
        ${mapFiles(app)}
        <div class="field">Grid
          <div class="seg" role="group" aria-label="Grid shape">
            <button type="button" data-gridshape="square" aria-pressed="${!g.hex}" ${g.bg ? "disabled" : ""}>Squares</button>
            <button type="button" data-gridshape="hex" aria-pressed="${!!g.hex}" ${g.bg ? "disabled" : ""}>Hexes</button>
          </div>
          ${g.bg ? `<span class="note">Set by the picture: use “Line up the grid” to change it.</span>` : ""}
        </div>
        <div class="field map-size">Size
          <span class="map-size-row">
            <input id="mapW" type="number" min="${G.MIN_SIDE}" max="${G.MAX_SIDE}" step="1" value="${g.width}" aria-label="Map width in ${g.hex ? "hexes" : "squares"}">
            <span>×</span>
            <input id="mapH" type="number" min="${G.MIN_SIDE}" max="${G.MAX_SIDE}" step="1" value="${g.height}" aria-label="Map height in ${g.hex ? "hexes" : "squares"}">
            <button type="button" class="btn" data-cmd="resize-map">Resize</button>
          </span>
          <span class="note">${g.width} × ${g.height} ${g.hex ? "hexes" : "squares"} (${(g.width * 5).toLocaleString()} × ${(g.height * 5).toLocaleString()} ft). Up to ${G.MAX_SIDE} a side; the terrain stays centred.</span>
        </div>
        <label class="field">Ceiling
          <select id="ceilingSelect">
            <option value="sky" ${app.grid.ceiling == null ? "selected" : ""}>Open sky (fly up to ${Arena.Geometry.OPEN_SKY_FT} ft)</option>
            ${ceilings.map(ft => `<option value="${ft}" ${app.grid.ceiling === ft ? "selected" : ""}>${ft} ft</option>`).join("")}
          </select>
        </label>
        <label class="field">Light
          <select id="lightSelect">
            ${[["bright", "Bright Light (a lit hall, an overcast day)"], ["sunlight", "Sunlight (a clear day: Sunlight Sensitivity applies)"], ["dim", "Dim Light (moonlight, twilight)"], ["dark", "Darkness (a cave, a moonless night)"]]
              .map(([v, label]) => `<option value="${v}" ${(app.grid.light || "bright") === v ? "selected" : ""}>${label}</option>`).join("")}
          </select>
        </label>
        ${g.bg ? "" : `<label class="field">Theme
          <select id="themeSelect">
            ${Arena.TileArt.THEMES.map(t => `<option value="${t.id}" ${(g.theme || "plain") === t.id ? "selected" : ""}>${t.name}</option>`).join("")}
          </select>
        </label>`}
        <div class="seg tools" role="group" aria-label="Board tool">
          ${tools.map(([id, label]) => `<button type="button" data-tool="${id}" aria-pressed="${app.tool === id}">${label}</button>`).join("")}
        </div>
        ${lookPicker(app)}
        ${doorPicker(app)}
        ${siegePicker(app)}
        ${lightPicker(app)}
        <p class="note">Walls reach the ceiling. Low walls are 5 ft tall: difficult to climb over, and they give cover.
          Water: swimmers move through it at their Swim Speed (and only there); for anyone else it's difficult terrain.
          Impassable ground (a chasm, a bottomless pit) can't be walked into, but doesn't block sight and can be flown over.
          In Darkness only creatures with Darkvision (or a light nearby) can see: attacks against a creature that can't see you have Advantage.</p>
      </section>`;
  }

  function difficultyBox(app) {
    const d = Arena.Encounters.difficulty(app.roster);
    if (!d) return app.roster.length ? `<p class="note">Add heroes to see how hard this fight is.</p>` : "";
    const n = x => x.toLocaleString();
    const LABEL = { none: "No opposition", low: "Low", moderate: "Moderate", high: "High", beyond: "Beyond High" };
    const lv = [...new Set(d.levels)];
    const party = `${d.heroes} hero${d.heroes === 1 ? "" : "es"}, level ${lv.length === 1 ? lv[0] : lv.sort((a, b) => a - b).join("/")}`;
    const max = Math.max(d.budget[2] * 1.25, d.xp * 1.05) || 1;
    const pct = x => Math.min(100, x / max * 100).toFixed(1) + "%";
    return `
        <div class="difficulty d-${d.rating}" title="Add up the XP of the creatures the heroes face and compare it with the party's budget. Low: a few tense moments. Moderate: some heroes may need healing. High: could be deadly for some of them.">
          <div class="diff-head"><b>${LABEL[d.rating]}</b><span>${n(d.xp)} XP${d.team !== "blue" ? ` against the ${esc(Arena.Teams.name(d.team))} team` : ""}</span></div>
          <div class="diff-bar" role="img" aria-label="${n(d.xp)} XP against budgets Low ${n(d.budget[0])}, Moderate ${n(d.budget[1])}, High ${n(d.budget[2])}">
            <span class="diff-fill" style="width:${pct(d.xp)}"></span>
            ${d.budget.map((b, i) => `<span class="diff-mark" style="left:${pct(b)}" title="${["Low", "Moderate", "High"][i]}: ${n(b)} XP"></span>`).join("")}
          </div>
          <span class="note">Budget for ${party}: Low ${n(d.budget[0])} · Moderate ${n(d.budget[1])} · High ${n(d.budget[2])}.</span>
          ${d.notes.map(t => `<span class="note">${esc(t)}</span>`).join("")}
        </div>`;
  }

  function savedEncounters(app) {
    const list = app.savedEncounters || [];
    const when = ms => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    const rows = list.map(m => `
        <div class="enc-row${m.id === app.savedEncounterId ? " current" : ""}">
          <span class="enc-info">
            <b>${esc(m.name)}</b>
            <span class="enc-sub">${esc([m.summary || "No creatures", `${m.mapName ? m.mapName + ", " : ""}${m.width} × ${m.height}${m.hasImage ? " 🖼" : ""}`, when(m.saved)].join(" · "))}</span>
          </span>
          <button type="button" class="btn small" data-load-enc="${esc(m.id)}" title="Set up “${esc(m.name)}”: its map and creatures replace the ones on the field">Load</button>
          ${app.pendingDelEnc === m.id
            ? `<button type="button" class="remove confirm" data-del-enc="${esc(m.id)}" title="Click again to delete “${esc(m.name)}” for good">Delete?</button>`
            : `<button type="button" class="remove" data-del-enc="${esc(m.id)}" aria-label="Delete “${esc(m.name)}”" title="Delete “${esc(m.name)}”">×</button>`}
        </div>`).join("");
    const same = app.savedEncounterId && list.find(m => m.id === app.savedEncounterId);
    return `
      <section class="block encounters">
        <h2>Saved encounters</h2>
        ${list.length ? `<div class="enc-list">${rows}</div>
          <label class="check" title="Load only the map and the monsters; your heroes on the field take the saved heroes' places"><input type="checkbox" id="keepHeroes" ${app.keepHeroes ? "checked" : ""}> Keep my current heroes when loading</label>`
          : `<p class="empty">None yet. Set up a map and its creatures, then save it here to play it again later.</p>`}
        <div class="field">Save this setup
          <span class="map-files-row">
            <input id="encName" type="text" maxlength="80" placeholder="Encounter name" value="${esc(app.encounterName || "")}" aria-label="Encounter name">
            <button type="button" class="btn small" data-cmd="save-enc">Save</button>
          </span>
          <span class="note">Saves the map (terrain, doors, picture, light) and every creature with its team, square and controller.${same ? ` The same name replaces “${esc(same.name)}”.` : ""}</span>
        </div>
        <span class="map-files-row">
          <button type="button" class="btn small" data-cmd="export-enc" title="Download this setup as a file (picture included), to keep or share">Export</button>
          <label class="btn small file-btn" title="Open an encounter file you exported">Import…<input type="file" id="encFile" accept=".json,application/json"></label>
        </span>
      </section>`;
  }

  function mapFiles(app) {
    const g = app.grid, bg = g.bg;
    const saved = app.savedMapId && app.savedMaps.find(m => m.id === app.savedMapId);
    const picture = bg ? `
        <div class="map-picture">
          <span class="map-files-row">
            <button type="button" class="btn small" data-cmd="realign-picture" ${Arena.MapImage.get(bg.key) ? "" : "disabled"}>Line up the grid</button>
            <button type="button" class="btn small quiet" data-cmd="remove-picture" title="Remove the picture and keep the terrain you painted">Remove picture</button>
          </span>
          <label class="check"><input type="checkbox" id="bgLines" ${bg.lines !== false ? "checked" : ""}> Arena grid lines on top</label>
          <label class="field">Terrain shading in battle
            <select id="bgOverlay">
              ${[["faint", "Faint"], ["strong", "Strong (as in setup)"], ["off", "Hidden: just the picture"]].map(([v, l]) => `<option value="${v}" ${(bg.overlay || "faint") === v ? "selected" : ""}>${l}</option>`).join("")}
            </select>
          </label>
          <span class="note">The picture is only the look. Paint what matters with the tools below: walls, low walls, difficult ground, water, pits.</span>
          ${suggestBox(app)}
        </div>` : "";
    return `
        <div class="field">Battlemap
          <span class="map-files-row">
            <label class="btn small file-btn" title="A battlemap picture (PNG, JPG, WebP), a VTT export (.dd2vtt, .uvtt, .df2vtt) with walls and doors, or a map file you exported">Import picture…<input type="file" id="mapFile" accept="image/*,.json,application/json,.dd2vtt,.uvtt,.df2vtt"></label>
            <button type="button" class="btn small" data-cmd="export-map" title="Download this map as a file (picture included), to keep or share">Export</button>
          </span>
          ${bg ? "" : `<span class="note">Turn any battlemap picture into an arena: you line up the grid, then paint the walls and water. You can also drop a picture on the map.</span>`}
        </div>
        ${picture}
        <div class="field">Save in this browser
          <span class="map-files-row">
            <input id="mapName" type="text" maxlength="80" placeholder="Map name" value="${esc(app.mapName || "")}" aria-label="Map name">
            <button type="button" class="btn small" data-cmd="save-map">Save</button>
            ${saved ? `<button type="button" class="btn small quiet" data-cmd="delete-map" title="Delete “${esc(saved.name)}” from your maps">Delete</button>` : ""}
          </span>
          ${saved ? `<span class="note">Saving under the same name replaces “${esc(saved.name)}”.</span>` : ""}
        </div>`;
  }

  function suggestBox(app) {
    const s = app.suggestion;
    if (!s || s.grid !== app.grid) {
      return `<button type="button" class="btn small" data-cmd="suggest" title="Guess walls, water and difficult ground from the picture's colours. You can fix whole groups of squares at once, or undo.">Suggest terrain</button>`;
    }
    const total = s.groups.reduce((t, g) => t + g.count, 0) || 1;
    const types = [["floor", "Floor"], ["wall", "Wall"], ["low", "Low wall"], ["difficult", "Difficult"], ["water", "Water"], ["pit", "Impassable"]];
    return `<div class="suggest">
        <span class="note">Squares that look alike are grouped. Change a group's type to change all its squares (painted doors stay).</span>
        ${s.groups.map((g, i) => `<label class="suggest-row"><span class="suggest-swatch" style="background:${g.color}"></span>
          <span class="suggest-pct">${Math.round(g.count / total * 100)}%</span>
          <select data-suggest="${i}">${types.map(([v, l]) => `<option value="${v}" ${s.types[i] === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`).join("")}
        <span class="map-files-row">
          <button type="button" class="btn small primary" data-cmd="suggest-keep">Keep</button>
          <button type="button" class="btn small" data-cmd="suggest-undo">Undo</button>
        </span>
      </div>`;
  }

  function doorPicker(app) {
    if (app.tool !== "door") return "";
    const o = app.doorOptions(), O = Arena.Objects;
    const sel = (key, opts, label) => `<label class="field">${label}
        <select data-door="${key}">${opts.map(([v, l]) => `<option value="${v}" ${o[key] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    const gate = o.material.startsWith("portcullis-");

    if (gate !== /^(down|raised)/.test(o.state)) o.state = gate ? "down-a" : "closed";
    return sel("material", [...Object.entries(O.MATERIALS).map(([id, m]) => [id, `${m.name} (AC ${m.ac}, ${m.hp} HP, DC ${m.dc} to force)`]),
        ...Object.entries(O.GATES).map(([id, m]) => [`portcullis-${id}`, `${m.name} (AC ${m.ac}, ${m.hp} HP, DC ${m.dc} to lift)`])], "Door") +
      sel("state", gate ? [["down-a", "Down, winch on the north/west side"], ["down-b", "Down, winch on the south/east side"], ["raised-a", "Raised, winch on the north/west side"], ["raised-b", "Raised, winch on the south/east side"]]
        : [["closed", "Closed"], ["open", "Open"], ["locked", "Locked"], ["barred-a", "Barred on the north/west side"], ["barred-b", "Barred on the south/east side"], ["locked-barred-a", "Locked, barred north/west"], ["locked-barred-b", "Locked, barred south/east"]], "State") +
      (!gate && o.state.startsWith("locked") ? sel("lock", Object.entries(O.LOCKS).map(([id, l]) => [id, `${l.name} lock (DC ${l.dc} to pick)`]), "Lock") : "") +
      `<p class="note">Put doors in gaps in walls. A closed door blocks movement and sight like a wall; a lowered portcullis blocks movement but not sight, and only creatures within 5 ft of it can shoot or cast through it. In a fight, click a closed door next to you to open, unlock or force it; attack it to break it. Floor or another terrain painted over a door removes it.</p>`;
  }

  function lightPicker(app) {
    if (app.tool !== "light") return "";
    const T = Arena.Lights.TYPES, cur = app.lightType();
    return `<label class="field">Light
        <select id="lightType">${Object.entries(T).filter(([id]) => id !== "fireplace").map(([id, t]) => `<option value="${id}" ${cur === id ? "selected" : ""}>${esc(`${t.name} (${t.bright} ft bright, ${t.dim} ft dim)`)}</option>`).join("")}</select></label>
      <p class="note">Click a floor square, or a wall square for a sconce; click it again to take it away. Lights only matter on a dim or dark map (Light, above). In a fight, anyone next to one can put it out (the free object interaction) or light a torch, lamp, lantern or candles again with a Bonus Action. Lamps and lanterns can be smashed. A fireplace (an Indoors wall look) burns like a brazier.</p>`;
  }

  function siegePicker(app) {
    if (app.tool !== "siege") return "";
    const T = Arena.Siege.TYPES, cur = app.siegeType();
    const sizeName = n => ({ 1: "Medium", 2: "Large", 3: "Huge" })[n];
    return `<label class="field">Weapon
        <select id="siegeType">${Object.entries(T).map(([id, t]) => `<option value="${id}" ${cur === id ? "selected" : ""}>${esc(`${t.name} (${sizeName(t.size)}, AC ${t.ac}, ${t.hp} HP)`)}</option>`).join("")}</select></label>
      <label class="field">Facing
        <select id="siegeFacing">${[["n", "North"], ["e", "East"], ["s", "South"], ["w", "West"]].map(([v, n]) => `<option value="${v}" ${app.siegeFacing() === v ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <p class="note">${esc(T[cur].text)} A click puts its top-left corner on that ${Arena.Geometry.isHex() ? "hex" : "square"}. Its squares can't be walked through (a cauldron hangs over its square instead) but don't block sight, and give Half Cover. In a fight, anyone next to it can crew it: each load, aim, position or fill step is a Utilize action; then a crew member fires it with its own action. Floor painted over it removes it.</p>`;
  }

  function lookPicker(app) {
    const g = app.grid, theme = Arena.TileArt.themeOf(g), looks = Arena.TileArt.LOOKS[app.tool];
    if (theme.id === "plain" || !looks) return "";
    const def = looks.find(([id]) => id === theme[app.tool])?.[1] || "";
    const cur = app.looks?.[app.tool] || "";
    return `<label class="field">Look
        <select id="lookSelect">
          <option value="" ${!cur ? "selected" : ""}>Theme default${def ? ` (${esc(def)})` : ""}</option>
          ${looks.map(([id, label]) => `<option value="${id}" ${cur === id ? "selected" : ""}>${esc(label)}</option>`).join("")}
        </select>
        <span class="note">Only how it's drawn: a fence, a table or bushes all play as a low wall.</span>
      </label>`;
  }

  function turnPanel(app) {
    const b = app.battle;
    const c = app.playerCreature();
    const cur = b.current();
    if (b.over) return `<section class="block"><h2>Battle over</h2><p>${esc(b.entries[b.entries.length - 1]?.text || "")}</p></section>`;
    if (!cur) return `<section class="block"><p class="empty">Rolling initiative…</p></section>`;
    if (!c) {

      const stuck = cur.controller === "player" && b._endPlayerTurn && !b.busy;
      if (stuck) {
        return `<section class="block">${creatureHeader(b, cur)}<p class="waiting">${esc(cur.name)} ${cur.hp <= 0 ? "dropped to 0 hit points" : "can't act any more"} this turn.</p>
          <button type="button" class="btn primary end-turn" data-cmd="end">End turn</button></section>`;
      }
      const why = cur.hp <= 0 ? "is down and rolling a death save." : cur.controller === "ai" ? "is taking its turn." : "can't act this turn.";
      return `<section class="block">${creatureHeader(b, cur)}<p class="waiting">${esc(cur.name)} ${why}</p></section>`;
    }

    const t = c.turn;
    const busy = !app.canInteract();
    const pill = (label, n, title) => `<span class="pill ${n > 0 ? "on" : "off"}" title="${title}">${label}${n > 1 ? " ×" + n : ""}</span>`;

    const mount = b.mountOf(c), mv = b.mover(c), mt = mv.turn || t;
    const moveLeft = b.movementLeft(c), moveMax = mount && mv === c ? 0 : R.speed(mv) + mt.dashFeet;
    const flying = R.canRise(mv);
    const riding = !mount ? "" : mv !== c
      ? `<p class="note">Riding ${esc(mount.name)}: clicking the board moves it. Its action this turn (Dash, Disengage or Dodge) is under Other${mt.actionsLeft > 0 ? "" : " (used)"}. Dismount costs ${b.mountCost(c)} ft of your own movement.</p>`
      : `<p class="note">Riding ${esc(mount.name)}, which moves on its own turn. Dismount costs ${b.mountCost(c)} ft of your movement.</p>`;
    const flight = flying ? `
        <div class="flight" title="Flying: pick the height your next move ends at, then click a square (or your own square to go straight up or down)">
          <span>Height</span><b>${c.z || 0} ft</b>
          <span class="muted">move to</span>
          <button type="button" class="btn small" data-cmd="fly-down" ${busy ? "disabled" : ""} aria-label="Lower" title="Lower 5 ft (Shift or Ctrl: 50 ft)">▼</button>
          <b>${app.moveHeight(c)} ft</b>
          <button type="button" class="btn small" data-cmd="fly-up" ${busy ? "disabled" : ""} aria-label="Higher" title="Higher 5 ft (Shift or Ctrl: 50 ft)">▲</button>
          <span class="muted">${R.flySpeed(mv) > 0 ? `(fly ${b.flyLeft(mv)} ft left${R.canHover(mv) ? ", hovers" : ""})` : `${R.climbing(mv) && !R.levitation(mv) ? (R.climbing(mv) === "walls" ? "(climbing: up and down walls)" : "(climbing: up and down walls and along the ceiling)") : `(levitating: 20 ft up or down from ${mt.startZ ?? 0} ft this turn; across only along a wall)`}`}</span>
        </div>` : (c.z > 0 ? `<p class="note">${c.z} ft up.</p>` : "");

    let targeting = "";
    if (app.mode) {
      const m = app.mode, type = m.action.target.type;
      const need = app.picksNeeded();
      const r0 = m.action.rangeFor?.(b, c) ?? m.action.target.range, range = Arena.Spells.distantRange(m.metamagic?.includes("distant") && (m.metamagic.includes("crystal") ? "crystal" : true), r0);
      const ws = m.wall && app.wallShape(), wsq = Arena.Geometry.isHex() ? "hex" : "square";
      const what = ws ? (ws.kind === "line" ? (m.wall.anchor ? `Click where the wall ends (up to ${ws.squares * 5} ft).` : `Click the ${wsq} where the wall starts (within ${range} ft).`)
          : ws.kind === "ring" ? `Click the centre of the ring: hover to preview.`
          : `Click ${wsq}s one at a time, each ${ws.kind === "path" ? "next to the last" : "touching one already chosen"}: ${m.wall.cells.length} of ${ws.squares}. Click the last one again to take it back, then Done.`)
        : ["cone", "line", "cube"].includes(type) ? `Aim the ${type}: hover to preview, click to use.`
        : type === "sphere" || type === "square" ? `Choose the centre (within ${range} ft): hover to preview, click to cast.`
        : type === "point" ? `Choose an empty ${Arena.Geometry.isHex() ? "hex" : "square"} within ${range} ft.`
        : type === "multi" ? `Choose targets: ${m.picks.length} of ${need}${m.action.target.distinct ? " (click again to remove)" : " (the same creature can be picked repeatedly)"}.`
        : m.action.targetDead ? "Choose a body on the board."
        : "Choose a target on the board.";
      targeting = `
        <div class="targeting">
          <div><b>${esc(m.action.name)}</b>${m.free ? " · free cast" : m.slotLevel ? ` · ${ORD[m.slotLevel]} level` : ""}${m.metamagic?.includes("distant") ? (m.metamagic.includes("crystal") ? " · Distant crystal" : " · Distant Spell") : ""}</div>
          <div>${what}</div>
          ${ws ? `<div class="targeting-actions">${m.action.wall.shapes.length > 1 ? m.action.wall.shapes.map(sh => `<button type="button" class="btn small${sh.id === ws.id ? " primary" : ""}" data-wallshape="${sh.id}">${esc(sh.name)}</button>`).join("") : ""}${m.action.wall.sides ? (ws.kind === "ring" ? ["inside", "outside"] : ["far", "near"]).map((sd, i) => `<button type="button" class="btn small${(m.wall.side || (i ? null : sd)) === sd ? " primary" : ""}" data-wallside="${sd}">Burns ${sd === "far" ? "away from you" : sd === "near" ? "toward you" : sd}</button>`).join("") : ""}</div>` : ""}
          <div class="targeting-actions">
            ${ws && (m.wall.anchor || m.wall.cells.length) ? `<button type="button" class="btn small" data-cmd="undo">Undo</button>` : ""}
            ${ws && m.wall.cells.length && ws.kind !== "line" && ws.kind !== "ring" ? `<button type="button" class="btn small primary" data-cmd="confirm">Done (${m.wall.cells.length * 5} ft)</button>` : ""}
            ${type === "multi" && m.picks.length ? `<button type="button" class="btn small" data-cmd="undo">Undo</button><button type="button" class="btn small primary" data-cmd="confirm">Cast with ${m.picks.length}</button>` : ""}
            <button type="button" class="btn small" data-cmd="cancel">Cancel (Esc)</button>
          </div>
        </div>`;
    }

    const tabs = { attacks: [], spells: [], other: [] }, reactionActs = [];
    b.actionsOf(c).forEach((a, i) => {
      if (a.noArena) return;
      if (a.id === "stand" && !R.hasEffect(c, "prone")) return;
      if (a.hideUnusable && a.usable?.(b, c) !== true) return;
      const cost = b.costOf(c, a);
      if (cost === "reaction") return reactionActs.push(a);
      const tab = a.tags?.includes("spell") ? "spells" : a.tags?.includes("weapon") || a.unarmed || a.tags?.includes("unarmed") || a.siegeWeapon ? "attacks" : "other";
      tabs[tab].push({ a, i, cost: cost === "attack" ? "action" : cost });
    });
    const costOrder = { action: 0, bonus: 1, free: 2 };
    const order = a => a.tags?.includes("weapon") ? 0 : a.tags?.includes("spell") ? 1 + (a.level || 0) : a.tags?.includes("feature") ? 20 : 30;
    for (const list of Object.values(tabs)) list.sort((x, y) => (costOrder[x.cost] ?? 9) - (costOrder[y.cost] ?? 9) || order(x.a) - order(y.a));

    app.actTabs ||= {};
    let tab = app.actTabs[c.id];
    if (!tab || !tabs[tab].length) tab = app.actTabs[c.id] = ["attacks", "spells", "other"].find(k => tabs[k].length) || "attacks";
    let keyNo = 0;

    const button = ({ a, i }) => {
      const key = ++keyNo <= 9 ? keyNo : null;
      const ok = b.canUse(c, a);
      const disabled = busy || ok !== true;
      const sub = (a.summary ? a.summary(c) : a.level ? "" : (a.text || "")) + (a.sourceLabel ? ` · from ${a.sourceLabel}` : "");
      let costNote = "";
      const cost = b.costOf(c, a);
      if (a.cost === "attack") costNote = t.attacksLeft > 0 ? `Attack ${(t.attackTotal || c.attacksPerAction) - t.attacksLeft + 1} of ${t.attackTotal || c.attacksPerAction}` : c.attacksPerAction > 1 ? `Attack action: ${c.attacksPerAction} attacks` : "";
      if (a.tags?.includes("offhand")) costNote = cost === "free" ? "Nick: part of the Attack action" : "Light: extra attack";
      if (a.resource && c.resources[a.resource]) costNote = `${c.resources[a.resource].left}/${c.resources[a.resource].max} ${a.resourceCost > 1 ? `(costs ${a.resourceCost})` : "uses"}`;
      if (a.level > 0) costNote = `${ORD[a.level]} level`;
      if (a.tags?.includes("concentration")) costNote += " · concentration";

      let chips = [];
      if (a.level > 0 && !busy) {
        const lowest = a.slotless ? null : R.lowestSlot(c, a.level);
        if (lowest && b.canUse(c, a, { slotLevel: lowest, free: false }) === true) {
          const higher = Object.keys(c.spellcasting.slots).map(Number).filter(l => l > lowest && c.spellcasting.slots[l].left > 0);
          chips.push(...higher.map(l => `<button type="button" class="chip" data-act="${i}" data-slot="${l}" title="Cast with a ${ORD[l]}-level slot">at ${ORD[l]}</button>`));
        }
        const fr = a.freeResource && c.resources[a.freeResource];
        if (fr && lowest && fr.left > 0 && b.canUse(c, a, { free: true }) === true) {
          chips.push(`<button type="button" class="chip free" data-act="${i}" data-free="1" title="Cast without a spell slot (once per rest)">free cast</button>`);
        }
        if (fr && !lowest) costNote += fr.left > 0 ? " · free cast" : " · free cast used";
      }

      if (a.tags?.includes("spell") && !busy && Arena.Metamagic?.preTarget) {
        for (const id of Arena.Metamagic.preTarget(c, a)) {
          if (b.canUse(c, a, { metamagic: [id] }) !== true) continue;
          const o = Arena.Metamagic.options[id];
          chips.push(`<button type="button" class="chip mm" data-act="${i}" data-mm="${id}" title="${esc(`${o.name} (${o.cost} Sorcery Point${o.cost > 1 ? "s" : ""}): ${o.text}`)}">${esc(o.name.replace(/ Spell$/, "").toLowerCase())}</button>`);
        }
      }

      if (a.tags?.includes("spell") && !busy && Arena.MindCrystal) {
        for (const id of Arena.MindCrystal.preTarget(c, a)) {
          if (b.canUse(c, a, { metamagic: [id, "crystal"] }) !== true) continue;
          chips.push(`<button type="button" class="chip mm" data-act="${i}" data-mm="${id},crystal" title="${esc(`${Arena.MindCrystal.label} (${Arena.MindCrystal.kinds.find(k => k.id === id).name}): ${Arena.MindCrystal.kinds.find(k => k.id === id).text}`)}">${esc(id)} crystal</button>`);
        }
      }

      if (a.tags?.includes("spell") && cost === "action" && t.actionsLeft < 1 && ok === true) costNote += " · needs Quickened Spell";
      const upcast = chips.length ? `<div class="upcast">${chips.join("")}</div>` : "";
      const active = app.mode?.action === a ? " current" : "";
      return `
        <div class="act${active}">
          <button type="button" data-act="${i}" ${key ? `data-key="${key}"` : ""} ${disabled ? "disabled" : ""} title="${esc([a.text, ok === true ? "" : ok, key ? `Key ${key}` : ""].filter(Boolean).join("\n"))}">
            ${key ? `<kbd class="act-key">${key}</kbd>` : ""}
            <span class="act-name">${esc(a.name)}</span>
            ${costNote ? `<span class="act-cost">${esc(costNote)}</span>` : ""}
            ${sub ? `<span class="act-sub">${esc(sub)}</span>` : ""}
            ${ok !== true && !busy ? `<span class="act-why">${esc(ok)}</span>` : ""}
          </button>
          ${upcast}
        </div>`;
    };
    const COST_TITLES = { action: "Action", bonus: "Bonus action", free: "Free" };
    const open = tabs[tab];
    const body = Object.keys(COST_TITLES).map(cost => {
      const list = open.filter(x => x.cost === cost);
      return list.length ? `<h3>${COST_TITLES[cost]}</h3><div class="acts">${list.map(button).join("")}</div>` : "";
    }).join("") || `<p class="empty">Nothing here.</p>`;
    const TAB_NAMES = { attacks: ["Attacks", "Q"], spells: ["Spells", "W"], other: ["Other", "E"] };
    const tabBar = `
      <div class="act-tabs" role="tablist" aria-label="Kinds of action">
        ${Object.entries(TAB_NAMES).map(([k, [label, keyName]]) => `<button type="button" role="tab" data-acttab="${k}" aria-selected="${k === tab}" ${tabs[k].length ? "" : "disabled"} title="Key ${keyName}">${label}<span class="act-count">${tabs[k].length}</span></button>`).join("")}
      </div>`;
    const reactions = [
      "Opportunity Attack: you'll be asked when an enemy leaves your reach.",
      ...reactionActs.map(a => `${a.name}: you'll be asked when it could help.`)
    ];

    return `
      <section class="block">
        ${creatureHeader(b, c)}
        <div class="economy">
          ${pill("Action", t.actionsLeft, "Your Action this turn")}
          ${pill("Bonus", t.bonusLeft, "Your Bonus Action this turn")}
          ${pill("Reaction", R.canReact(c) ? 1 : 0, "Used on other creatures' turns")}
        </div>
        <div class="movebar" title="Movement left this turn">
          <span>Movement</span><div class="bar"><i style="width:${moveMax ? (moveLeft / moveMax) * 100 : 0}%"></i></div><b>${moveLeft} ft</b>
        </div>
        ${flight}
        ${riding}
        ${mt.disengaged ? `<p class="note good">${mv !== c ? `${esc(mv.name)} disengaged` : "Disengaged"}: moving won't provoke opportunity attacks.</p>` : ""}
        ${targeting}
      </section>
      <section class="block actions-block">
        ${tabBar}
        ${body}
        <details class="reactions-box"><summary>Reactions (${reactions.length})</summary>
          <ul class="reactions">${reactions.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        </details>
      </section>
      <div class="end-turn-bar">
        <button type="button" class="btn primary end-turn" data-cmd="end" ${busy ? "disabled" : ""} title="Key N">End turn <kbd>N</kbd></button>
      </div>`;
  }

  function creatureHeader(b, c) {
    const hpPct = Arena.HpView.frac(c) * 100;
    const slots = c.spellcasting ? Object.entries(c.spellcasting.slots).map(([l, s]) =>
      `<span class="slots" title="${ORD[l]}-level spell slots">${ORD[l]} ${"●".repeat(s.left)}${"○".repeat(s.max - s.left)}</span>`).join("") : "";

    const res = Object.entries(c.resources).filter(([k]) => resourceName(k, c.template.resourceNames)).map(([k, r]) => `<span class="slots">${esc(resourceName(k, c.template.resourceNames))} ${r.left}/${r.max}</span>`).join("");
    return `
      <div class="who team-${c.team}">
        ${Arena.Board.swatch(c.template, esc(Arena.Board.initials(c.name)), "big")}
        <div>
          <div class="who-name">${esc(c.name)}</div>
          <div class="who-sub">${esc(c.template.subtitle || c.template.type || "")}</div>
        </div>
      </div>
      <div class="hpbar ${hpPct <= 50 ? "bloodied" : ""}"><i style="width:${hpPct}%"></i><span>${Arena.HpView.text(c)}</span></div>
      ${c.ward ? `<div class="quick" title="Absorbs damage before your hit points">${esc(c.ward.name || "Ward")} <b>${c.ward.hp} / ${c.ward.max}</b></div>` : ""}
      <div class="quick">AC <b>${R.ac(c)}</b> · Speed <b>${R.speed(c)} ft</b>${c.spellcasting ? ` · Spell DC <b>${c.spellcasting.dc}</b>` : ""}</div>
      ${c.hp <= 0 && !c.dead ? `<div class="quick">Death saves: ${c.deathSaves.success} ✓ · ${c.deathSaves.fail} ✗${c.stable ? " · stable" : ""}</div>` : ""}
      ${slots || res ? `<div class="resources">${slots}${res}</div>` : ""}
      ${conditionChips(c)}`;
  }

  function resourceName(k, names) {
    const known = { relentless: "Relentless Endurance", boonOfFate: "Boon of Fate" };
    if (names?.[k]) return names[k];
    if (Arena.ResourceNames?.[k]) return Arena.ResourceNames[k];
    if (known[k]) return known[k];

    if (/^(featSpell|species-|mastery-|signature-|arcanum|feat\d|armorOfShadows|stepsOfTheFey)/.test(k)) return null;
    return k.replace(/([A-Z])/g, " $1").replace(/^./, ch => ch.toUpperCase());
  }

  function conditionChips(c) {

    const chips = [...new Set(c.effects.map(e => {
      const d = Arena.Effects.def(e.key);
      return `<span class="cond ${d.tone}" title="${esc(d.text)}">${esc(d.label?.(e) || d.name)}</span>`;
    }))];
    if (c.concentration) chips.push(`<span class="cond conc" title="Taking damage forces a Constitution save">Concentrating: ${esc(c.concentration.name)}</span>`);
    return chips.length ? `<div class="conds">${chips.join("")}</div>` : "";
  }

  function initiative(app) {
    if (app.phase === "setup") return `<span class="init-note">Initiative is rolled when the battle starts. The strip will show the turn order here.</span>`;
    const b = app.battle, cur = b.current();
    return b.order.filter(c => !c.dead).map(c => `
      <button type="button" class="init-chip team-${c.team}${c === cur ? " current" : ""}${c.hp <= 0 ? " down" : ""}" data-id="${c.id}" title="${esc(c.name)} · initiative ${c.initiative}">
        ${Arena.Board.swatch(c.template, esc(Arena.Board.initials(c.name)))}
        <span class="init-num">${c.initiative}</span>
        <span class="init-hp"><i style="width:${Arena.HpView.frac(c) * 100}%"></i></span>
      </button>`).join("");
  }

  function details(app) {
    const c = app.selectedId && app.byId(app.selectedId) || app.battle?.current();
    if (!c) return `<p class="empty">Click a creature on the board or in a list to see its stat block.</p>`;
    const T = c.template;

    const half = (list, cls) => `<div class="abil-half ${cls}"><span></span><span></span><small>MOD</small><small>SAVE</small>${list.map(a =>
      `<b>${a.toUpperCase()}</b><span class="sc">${c.abilities[a]}</span><span class="mod">${R.signed(R.abilityMod(c, a))}</span><span class="mod${c.saves.includes(a) ? " prof" : ""}">${R.signed(R.saveBonus(c, a))}</span>`).join("")}</div>`;
    const abil = half(R.ABILITIES.slice(0, 3), "phys") + half(R.ABILITIES.slice(3), "ment");
    const line = (label, value) => value ? `<p><b>${label}</b> ${esc(value)}</p>` : "";
    const acts = (app.battle ? app.battle.actionsOf(c) : c.actions).filter(a => !a.tags?.includes("basic") && !a.noButton);
    return `
      <div class="statblock">
        <h2>${esc(c.name)}</h2>
        <p class="sb-sub">${esc(T.subtitle || `${T.type || ""}${T.cr ? ` · CR ${T.cr}` : ""}`)}</p>
        <div class="sb-rule"></div>
        <p><b>AC</b> ${R.ac(c)}${T.acNote ? ` <span class="muted">(${esc(T.acNote)})</span>` : ""} · <b>HP</b> ${Arena.HpView.short(c)} · <b>Speed</b> ${R.walkSpeed(c)} ft${R.canFly(c) ? `, Fly ${R.flySpeed(c)} ft${R.canHover(c) ? " (hover)" : ""}` : ""}${R.swimSpeed(c) ? `, Swim ${R.swimSpeed(c)} ft` : ""}${R.climbing(c) ? `, Climb ${R.walkSpeed(c)} ft${R.climbing(c) === true ? " (ceilings too)" : ""}` : ""}${c.z > 0 ? ` · <b>Height</b> ${c.z} ft` : ""}</p>
        <div class="abilities">${abil}</div>
        ${line("Skills", Object.keys(R.SKILLS).filter(k => c.template.skillProf?.[k] || c.template.skillBonus?.[k]).map(k => `${R.SKILL_NAMES[k]} ${R.signed(R.checkBonus(c, R.SKILLS[k], k))}`).join(", "))}
        ${line("Proficiency bonus", R.signed(c.prof))}
        ${line("Senses", [Arena.Vision.describeSenses(c), T.senses?.passive ? `Passive Perception ${T.senses.passive}` : ""].filter(Boolean).join("; "))}
        ${line("Vulnerable", c.vuln.join(", "))}
        ${line("Resistant", c.resist.join(", "))}
        ${line("Immune", c.immune.join(", "))}
        ${c.spellcasting ? line("Spellcasting", `${R.ABILITY_NAMES[c.spellcasting.ability]}, save DC ${c.spellcasting.dc}, ${R.signed(c.spellcasting.attack)} to hit`) : ""}
        ${conditionChips(c)}
        ${c.features.length ? `<h3>Traits & features</h3>${c.features.map(f => `<p class="feat"><b>${esc(f.name)}.</b> ${esc(f.text)}</p>`).join("")}` : ""}
        ${T.notes ? `<p class="muted">${esc(T.notes)}</p>` : ""}
        ${T.speedNote ? `<p class="muted">Other speeds: ${esc(T.speedNote)} (not simulated).</p>` : ""}
        ${T.legendary ? `<h3>Legendary actions (${c.legendaryLeft ?? T.legendary.uses}/${T.legendary.uses})</h3><p>${esc(T.legendary.options.map(o => o.name + (o.oncePerRound ? " (once per round)" : "")).join(" · "))}. Used right after other creatures' turns.</p>` : ""}
        ${T.notSimulated?.length ? `<p class="muted"><b>Not simulated:</b> ${esc(T.notSimulated.join(", "))}.</p>` : ""}
        ${T.srdText?.length ? `<details class="srd-text"><summary>${T.source ? `Stat block summary (${esc(T.source)})` : "Stat block text (SRD 5.2.1)"}</summary>
          ${T.srdText.map(s => `<h4>${esc(s.section)}</h4>${s.entries.map(e => `<p class="feat"><b>${esc(e.name)}.</b> ${esc(e.text)}</p>`).join("")}`).join("")}
          <p class="muted">${T.source ? "The numbers are from the stat block; the descriptions are short summaries in our own words." : "From the System Reference Document 5.2.1 by Wizards of the Coast LLC, licensed under CC-BY-4.0."}</p>
        </details>` : ""}
        <h3>Actions</h3>
        ${acts.map(a => `<p class="act-p"><b>${esc(a.name)}.</b> ${a.level !== undefined ? `<span class="muted">${a.level ? ORD[a.level] + "-level spell" : "Cantrip"}${a.cost === "bonus" ? ", bonus action" : a.cost === "reaction" ? ", reaction" : ""}.</span> ` : ""}${esc(a.summary ? a.summary(c) + ". " : "")}${esc(a.text || "")}</p>`).join("")}
      </div>`;
  }

  const canStrikeDoors = app => !!app.battle?.grid.doors?.size && Arena.Objects.canStrike(app.mode?.action);

  const coarse = window.matchMedia?.("(pointer: coarse)");
  const phone = window.matchMedia?.("(max-width: 720px)");
  function forTouch(text) {
    if (!text || !coarse?.matches) return text;
    text = text.replace("Aim with the mouse, click to cast.", "Tap to aim, tap the same spot again to cast.")
      .replace("Hover to see your odds.", "Tap once to see your odds, again to act.")
      .replace(/Click a blue (square|hex) to move/, "Tap a blue $1 twice to move")
      .replace(/\bClick\b/g, "Tap").replace(/\bclick\b/g, "tap");
    return phone?.matches ? text.replace("on the left", "in the panel below").replace("see the panel on the left", "see the panel below") : text;
  }
  function renderHint(app) {
    let text = app.flashText;
    const sq = Arena.Geometry.isHex() ? "hex" : "square";
    if (!text) {
      if (app.phase === "setup") {
        text = app.tool === "light" ? `Placing a ${Arena.Lights.TYPES[app.lightType()].name.toLowerCase()}: click a floor or wall ${sq}; click it again to remove it.`
          : app.tool === "siege" ? `Placing a ${Arena.Siege.TYPES[app.siegeType()].name.toLowerCase()}: click where its top-left corner goes. Floor removes one.`
          : app.tool === "door" ? `Placing doors (${(Arena.Objects.MATERIALS[app.doorOptions().material] || Arena.Objects.GATES[app.doorOptions().material.slice(11)]).name.toLowerCase()}, ${app.doorOptions().state.replace(/-[ab]$/, "").replace("-", " and ")}): click a ${sq}; click a door again to swap its kind. Floor removes one.`
          : app.tool !== "move" ? `Painting ${{ low: "low wall", pit: "impassable ground", difficult: "difficult terrain" }[app.tool] || app.tool}${app.paintLook() ? ` (${(Arena.TileArt.LOOKS[app.tool].find(([id]) => id === app.paintLook()) || [, ""])[1].toLowerCase()})` : ""}: click or drag across ${sq === "hex" ? "hexes" : "squares"}.`
          : app.pickedUpId ? `Click an empty ${sq} to place the token (Esc to cancel).`
          : "Add creatures on the left. Click a token to pick it up and move it. Then press Start battle.";
      } else if (app.battle.over) {
        text = "The battle is over.";
      } else if (app.pendingPick) {
        const p = app.pendingPick;
        const html = `<b>${esc(p.creature.name)}: ${esc(p.prompt.title)}.</b> ${esc(p.prompt.text)} ${forTouch(`Click a highlighted ${sq}.`)}${p.prompt.optional !== false ? ` <button type="button" class="btn small" data-cmd="skip-pick">Skip</button>` : ""}`;

        if (cache.hint !== html) { cache.hint = html; $("hint").innerHTML = html; }
        $("hint").classList.remove("flash");
        return;
      } else if (app.pendingAsk) {
        text = "Waiting for your decision.";
      } else if (app.playerCreature()) {
        text = app.mode ? (app.isWallMode() ? "Place the wall on the board (see the panel on the left)." : app.isAreaMode() ? "Aim with the mouse, click to cast." : app.mode.action.target.type === "point" ? (app.mode.action.tags?.includes("door") || app.mode.action.pointLabel ? "Click a door." : `Click a highlighted ${sq}.`) : canStrikeDoors(app) ? "Click a highlighted creature, or a door to attack it. Hover to see your odds." : "Click a highlighted creature. Hover to see your odds.")
          : `Your turn. Click a blue ${sq} to move, or choose an action on the left.`;
      } else {
        const cur = app.battle.current();
        text = cur ? `${cur.name}'s turn…` : "";
      }
    }
    cache.hint = null;
    $("hint").textContent = forTouch(text);
    $("hint").classList.toggle("flash", !!app.flashText);
  }

  function renderBanner(app) {
    const b = app.battle;
    const show = app.phase === "battle" && b?.over;
    $("banner").hidden = !show;
    if (!show) { $("logDock").classList.remove("below-bar"); return; }
    const title = !b.winner ? "No one is left standing" : Arena.Teams.isHidden(b.winner) ? "A creature on no one's side is the last one standing" : `${Arena.Teams.name(b.winner)} team wins`;
    const small = !!b.bannerSmall;
    $("banner").classList.toggle("small", small);
    $("logDock").classList.toggle("below-bar", small);
    const html = small ? `
      <div class="banner-card banner-bar team-${b.winner || "none"}">
        <b>${title}</b>
        <div class="banner-actions">
          <button type="button" class="btn small" data-cmd="showresult">Result</button>
          <button type="button" class="btn small" data-cmd="setup">Back to setup</button>
          <button type="button" class="btn small primary" data-cmd="rematch">Rematch</button>
        </div>
      </div>` : `
      <div class="banner-card team-${b.winner || "none"}">
        <h2>${title}</h2>
        <p>${b.round} round${b.round === 1 ? "" : "s"} · ${b.combatants.filter(c => c.dead).length} fallen</p>
        <div class="banner-actions">
          <button type="button" class="btn" data-cmd="showlog">Battle log</button>
          <button type="button" class="btn" data-cmd="setup">Back to setup</button>
          <button type="button" class="btn primary" data-cmd="rematch">Rematch</button>
        </div>
      </div>`;
    if (cache.banner !== html) { cache.banner = html; $("banner").innerHTML = html; }
  }

  function appendLog(app, entry) {
    const list = $("log"), pane = $("logPane");
    const nearBottom = !logOpen || pane.scrollHeight - pane.scrollTop - pane.clientHeight < 60;
    const li = document.createElement("li");
    li.className = `entry ${entry.kind}${entry.team ? " team-" + entry.team : ""}`;
    li.innerHTML = `<span class="entry-text">${esc(entry.text)}</span>${entry.detail ? `<span class="entry-detail">${esc(entry.detail)}</span>` : ""}`;
    list.appendChild(li);
    if (nearBottom) pane.scrollTop = pane.scrollHeight;
  }

  function clearLog() { $("log").innerHTML = ""; }

  function ask(app, creature, prompt) {
    return new Promise(resolve => {
      app.pendingAsk = { resolve };
      $("modalTitle").textContent = `${creature.name}: ${prompt.title}`;
      $("modalText").textContent = prompt.text;

      const buttons = prompt.options.map(o => `<button type="button" class="btn${o.primary ? " primary" : ""}" data-choice="${o.id}"${o.shiftId ? ` data-shift="${o.shiftId}" title="${esc(o.shiftTitle || "Shift-click for more")}"` : ""}>${esc(o.label)}</button>`).join("");

      const long = prompt.options.length > 14;
      $("modalActions").classList.toggle("long", long);

      const back = prompt.canBack ? `<div class="ask-back"><button type="button" class="btn" data-choice="${Arena.Battle.BACK}" title="Choose another action or spell; nothing is spent">← Back</button></div>` : "";
      $("modalActions").innerHTML = (long ? `<input type="search" class="ask-filter" placeholder="Type to filter…" aria-label="Filter the choices"><div class="ask-list">${buttons}</div>` : buttons) + back;
      const filter = $("modalActions").querySelector(".ask-filter");
      if (filter) filter.oninput = () => {
        const q = filter.value.trim().toLowerCase();
        for (const b of $("modalActions").querySelectorAll("[data-choice]")) b.hidden = !!q && !b.textContent.toLowerCase().includes(q);
      };
      $("modal").hidden = false;
      $("modalActions").querySelector(".primary")?.focus();
      $("modalActions").onclick = e => {
        const b = e.target.closest("[data-choice]");
        if (!b) return;
        closeAsk(app, e.shiftKey && b.dataset.shift ? b.dataset.shift : b.dataset.choice);
      };
      app.render();
    });
  }

  function closeAsk(app, choice = "no") {
    const p = app.pendingAsk;
    $("modal").hidden = true;
    app.pendingAsk = null;
    p?.resolve(choice);
    app.render();
  }

  Arena.Panels = { init, render, appendLog, clearLog, ask, closeAsk, showTab };
})();
