(function () {
  "use strict";
  const R = Arena.Rules, G = Arena.Geometry;

  let boardEl, scrollEl, wrapEl, tooltipEl, canvas, ctx;
  const tokenEls = new Map();
  let cellPx = 40;
  let painting = false;
  let lastTurnId = null;
  const MIN_CELL = 4, MAX_CELL = 96;

  const REACH = 1, RANGE = 2, PATH = 4, CONE = 8, ZONE_BLUE = 16, ZONE_RED = 32, ZONE_HAZARD = 64;

  function initials(name) {
    const num = (name.match(/\d+$/) || [""])[0];

    const words = name.replace(/\d+$/, "").replace(/\(.*?\)/g, "").replace(/[^\p{L}\s'-]/gu, "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "?" + num;
    const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
    return letters + num;
  }

  const SNOW = `<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>`;
  const BOLT = `<path d="M13 2 5 14h6l-1 8 8-12h-6z"/>`;
  const SHIELD = `<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>`;
  const FEAR = `<path d="M12 4v10"/><circle cx="12" cy="19.5" r="1.4" fill="currentColor" stroke="none"/>`;
  const ICONS = {
    Prone: `<path d="M12 3v11M7 9.5l5 5 5-5M4 20h16"/>`,
    Poisoned: `<path d="M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z"/>`,
    Frightened: FEAR, Turned: FEAR,
    Charmed: `<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>`,
    Stunned: `<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5l-5.3 2.9 1.2-6-4.5-4.1 6-.7z"/>`,
    Paralyzed: BOLT, Jolted: BOLT,
    Restrained: `<rect x="2.5" y="9" width="11" height="6" rx="3" transform="rotate(-35 8 12)"/><rect x="10.5" y="9" width="11" height="6" rx="3" transform="rotate(-35 16 12)"/>`,
    Grappled: `<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5m0 0V4.5a1.5 1.5 0 0 1 3 0V11m0 0V6a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-3-4a1.5 1.5 0 0 1 2.3-2L8 13"/>`,
    Blinded: `<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>`,
    Invisible: `<circle cx="12" cy="12" r="8" stroke-dasharray="3.2 2.8"/>`,
    Deafened: `<path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M16 9l5 6M21 9l-5 6"/>`,
    Incapacitated: `<circle cx="12" cy="12" r="8.5"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>`,
    Unconscious: `<path d="M4 5h7l-7 7h7M13 12h7l-7 7h7"/>`,
    Concentrating: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/>`,
    Dodging: `<path d="M3 19c7 0 4-13 11-13h6M16.5 2.5 20 6l-3.5 3.5"/>`,
    Blessed: `<path d="M12 2.5l2.2 7.3 7.3 2.2-7.3 2.2-2.2 7.3-2.2-7.3L2.5 12l7.3-2.2z"/>`,
    Petrified: `<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>`,
    Burning: `<path d="M12 2.5c1 4 6.5 6 6.5 11.5a6.5 6.5 0 0 1-13 0c0-3 2-4.5 2-7.5 2 1 3.5 3 3.5 5.5 1-2 1-6.5 1-9.5z"/>`,
    Shield: SHIELD, "Shield of Faith": SHIELD,
    Slowed: `<path d="M6 3h12M6 21h12M7.5 3 16.5 21M16.5 3 7.5 21"/>`,
    Chilled: SNOW, "Grave Chill": SNOW, "Frost's Chill": SNOW
  };
  function badgeGlyph(name) {
    const icon = ICONS[name];
    return icon ? `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>` : esc(name.replace(/[^A-Za-z]/g, "").slice(0, 1).toUpperCase() || "•");
  }

  const DEFAULT_TOKENS = false;
  const CLASS_ICONS = ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"];
  const TYPE_RE = /\b(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)s?\b/i;
  const tokenPath = p => "assets/tokens/" + p.split("/").map(encodeURIComponent).join("/");

  function artPath(t) {
    if (!t || t.art?.startsWith("data:image/")) return null;
    const A = Arena.TokenArt;
    return t.art || A?.monsters?.[t.id] || A?.classes?.[t.mainClass] || null;
  }
  function artUrl(t) {
    if (!t) return null;
    if (t.art?.startsWith("data:image/")) return t.art;
    const path = artPath(t);
    if (path) return tokenPath(path);
    if (!DEFAULT_TOKENS) return null;
    if (CLASS_ICONS.includes(t.mainClass) || Arena.Classes?.get(t.mainClass)?.tokenIcon) return `assets/default-tokens/classes/${t.mainClass}.webp`;
    const type = t.kind === "monster" && TYPE_RE.exec(t.type || "");
    return type ? `assets/default-tokens/types/${type[1].toLowerCase()}.webp` : null;
  }

  function framedArt(t) {
    const path = artPath(t), size = path && Arena.TokenFrames?.[path];
    return size ? { art: tokenPath("framed/" + path), size } : null;
  }

  function swatch(t, label = "", cls = "") {
    const url = artUrl(t);
    return `<span class="swatch${cls ? " " + cls : ""}${url ? " art" : ""}" style="--tok:${t?.color || "#777"}${url ? `;background-image:url('${url}')` : ""}">${url ? "" : label}</span>`;
  }

  function cellFromEvent(app, e) {
    const rect = boardEl.getBoundingClientRect();
    const { x, y } = G.cellAt((e.clientX - rect.left) / cellPx, (e.clientY - rect.top) / cellPx);
    return app.grid.inBounds(x, y) ? { x, y } : null;
  }

  const tokenSpan = c => G.isHex() && c.size >= 4 ? 2 * Math.floor(c.size / 2) + 1 : c.size;

  function init(app) {
    boardEl = document.getElementById("board");
    scrollEl = document.getElementById("boardScroll");
    wrapEl = document.getElementById("boardWrap");
    tooltipEl = document.getElementById("tooltip");
    canvas = document.createElement("canvas");
    canvas.className = "board-canvas";
    boardEl.prepend(canvas);
    ctx = canvas.getContext("2d");

    initTouch(app);
    boardEl.addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      const cell = cellFromEvent(app, e);
      const changed = cell?.x !== app.hoverCell?.x || cell?.y !== app.hoverCell?.y;
      app.hoverCell = cell;
      if (painting && cell && app.phase === "setup" && app.tool !== "move") app.paint(cell.x, cell.y, false);
      if (changed) app.render();
      positionTooltip(e);
    });
    boardEl.addEventListener("pointerleave", e => { if (e.pointerType === "touch") return; app.hoverCell = null; tooltipEl.hidden = true; app.render(); });
    boardEl.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch") return;
      const cell = cellFromEvent(app, e);
      if (!cell) return;
      if (app.phase === "setup") {
        painting = app.tool !== "move";
        app.setupClick(cell.x, cell.y);
      } else {
        app.battleClick(cell.x, cell.y);
      }
    });
    window.addEventListener("pointerup", () => { painting = false; });

    scrollEl.addEventListener("scroll", () => app.render(), { passive: true });

    scrollEl.addEventListener("wheel", e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(app, e.deltaY < 0 ? 1.25 : 0.8, e);
    }, { passive: false });
    wrapEl.addEventListener("click", e => {
      const b = e.target.closest("[data-zoom]");
      if (!b) return;
      if (b.dataset.zoom === "fit") { app.zoom = null; app.render(); }
      else zoomBy(app, b.dataset.zoom === "in" ? 1.25 : 0.8);
    });
  }

  function initTouch(app) {
    const pts = new Map();
    let start = null;
    let pinch = null;
    let lastTap = null;
    const SLOP = 8;
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const mid = () => { const [a, b] = [...pts.values()]; return { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }; };
    const paintTool = () => app.phase === "setup" && app.tool !== "move";

    boardEl.addEventListener("pointerdown", e => {
      if (e.pointerType !== "touch") return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) {   }
      if (pts.size === 1) {
        start = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: scrollEl.scrollLeft, st: scrollEl.scrollTop, moved: false };
        if (paintTool()) {
          const cell = cellFromEvent(app, e);
          if (cell) { painting = true; app.setupClick(cell.x, cell.y); }
        }
      } else if (pts.size === 2) {
        painting = false;
        if (start) start.moved = true;
        const m = mid(), br = boardEl.getBoundingClientRect();
        pinch = { dist: dist(), px: cellPx, gx: (m.clientX - br.left) / cellPx, gy: (m.clientY - br.top) / cellPx, sl: scrollEl.scrollLeft, st: scrollEl.scrollTop, mx: m.clientX, my: m.clientY };
      }
    });
    boardEl.addEventListener("pointermove", e => {
      if (e.pointerType !== "touch" || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {

        const m = mid();
        const next = Math.max(MIN_CELL, Math.min(MAX_CELL, Math.round(pinch.px * dist() / pinch.dist)));
        if (next !== cellPx) { app.zoom = next; layout(app); }
        const br = boardEl.getBoundingClientRect();
        scrollEl.scrollLeft += br.left + pinch.gx * cellPx - m.clientX;
        scrollEl.scrollTop += br.top + pinch.gy * cellPx - m.clientY;
        app.render();
        return;
      }
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) > SLOP) start.moved = true;
      if (painting) {
        const cell = cellFromEvent(app, e);
        if (cell && (cell.x !== app.hoverCell?.x || cell.y !== app.hoverCell?.y)) { app.hoverCell = cell; app.paint(cell.x, cell.y, false); app.render(); }
      } else if (start.moved) {
        scrollEl.scrollLeft = start.sl - dx;
        scrollEl.scrollTop = start.st - dy;
      }
    });
    const end = e => {
      if (e.pointerType !== "touch" || !pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!start || e.pointerId !== start.id) return;
      const tap = e.type === "pointerup" && !start.moved && !painting;
      painting = false;
      start = null;
      if (!tap) return;
      const cell = cellFromEvent(app, e);
      if (!cell) return;
      if (app.phase === "setup") { app.setupClick(cell.x, cell.y); return; }

      const prev = app.hoverCell, near = lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 14;
      const same = prev && ((prev.x === cell.x && prev.y === cell.y) || near);
      lastTap = { x: e.clientX, y: e.clientY };
      if (same) { app.hoverCell = null; lastTap = null; tooltipEl.hidden = true; app.battleClick(prev.x, prev.y); return; }
      app.hoverCell = cell;
      positionTooltip(e);
      app.render();
    };
    boardEl.addEventListener("pointerup", end);
    boardEl.addEventListener("pointercancel", end);
  }

  function fitCell(app) {
    const g = app.grid;
    const availW = scrollEl.clientWidth - 16, availH = scrollEl.clientHeight - 16, size = G.boardSize(g);
    return Math.max(MIN_CELL, Math.min(64, Math.floor(Math.min(availW / size.w, availH / size.h))));
  }

  function zoomBy(app, factor, e = null) {
    const old = cellPx;
    const next = Math.max(MIN_CELL, Math.min(MAX_CELL, Math.round(old * factor) === old ? old + Math.sign(factor - 1) : Math.round(old * factor)));
    if (next === old) return;
    const sr = scrollEl.getBoundingClientRect(), br = boardEl.getBoundingClientRect();
    const ax = e ? e.clientX : sr.left + sr.width / 2, ay = e ? e.clientY : sr.top + sr.height / 2;
    const gx = (ax - br.left) / old, gy = (ay - br.top) / old;
    app.zoom = next;
    layout(app);
    const br2 = boardEl.getBoundingClientRect();
    scrollEl.scrollLeft += br2.left + gx * next - ax;
    scrollEl.scrollTop += br2.top + gy * next - ay;
    app.render();
  }

  function layout(app) {
    const g = app.grid;
    cellPx = app.zoom ? Math.max(MIN_CELL, Math.min(MAX_CELL, app.zoom)) : fitCell(app);
    boardEl.style.setProperty("--cell", cellPx + "px");
    const size = G.boardSize(g);
    boardEl.style.width = Math.ceil(size.w * cellPx) + "px";
    boardEl.style.height = Math.ceil(size.h * cellPx) + "px";
    boardEl.classList.toggle("hex", !!g.hex);
    boardEl.classList.toggle("tiny", cellPx < 18);
  }

  function viewport(app) {
    const g = app.grid;
    const sr = scrollEl.getBoundingClientRect(), br = boardEl.getBoundingClientRect();
    const left = Math.max(0, sr.left - br.left), top = Math.max(0, sr.top - br.top);
    const right = Math.min(br.width, sr.right - br.left), bottom = Math.min(br.height, sr.bottom - br.top);
    const px = { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    return { px, ...G.cellsInRect(g, left / cellPx, top / cellPx, right / cellPx, bottom / cellPx) };
  }

  function intersect(a, b) {
    const r = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
    return r.x0 <= r.x1 && r.y0 <= r.y1 ? r : null;
  }
  function eachIn(box, fn) { if (box) for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) fn(x, y); }

  let moveCache = { key: "", map: null };
  function moveMap(app, c) {
    const b = app.battle;
    const key = [c.id, c.x, c.y, c.z || 0, b.walkLeft(c), b.flyLeft(c), b.movementLeft(c), b.mover(c).id, b.round, b.zones.length,
      ...b.combatants.map(o => `${o.x},${o.y},${o.z || 0},${o.size},${o.dead ? 1 : 0},${o.effects.length}`)].join("|");
    if (moveCache.key !== key || moveCache.battle !== b) moveCache = { key, battle: b, map: b.movementMapFor(c) };
    return moveCache.map;
  }

  function highlights(app, view) {
    const g = app.grid;
    const h = new Map();
    const add = (x, y, flag) => { if (x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1) { const k = y * g.width + x; h.set(k, (h.get(k) || 0) | flag); } };

    if (app.battle) for (const z of app.battle.zones) {
      const owner = app.battle.byId(z.ownerId);
      const flag = z.hazard ? ZONE_HAZARD : owner?.team === "blue" ? ZONE_BLUE : ZONE_RED;
      for (const cell of app.battle.zoneCells(z)) add(cell.x, cell.y, flag);
    }

    if (app.pendingPick) {
      const pr = app.pendingPick.prompt;
      eachIn(view, (x, y) => { if (pr.valid(x, y) === true) add(x, y, REACH); });
      const hc = app.hoverCell;
      if (hc && pr.valid(hc.x, hc.y) === true) {
        if (pr.path) for (const step of pr.path.pathTo(hc.x, hc.y) || []) add(step.x, step.y, PATH);
        else add(hc.x, hc.y, PATH);
      }
      return h;
    }
    const c = app.playerCreature();
    if (!c || !app.canInteract()) return h;
    const m = app.mode;

    const near = ft => intersect(view, G.boxAround(g, c, ft));

    if (!m) {

      const map = moveMap(app, c);
      const z = app.moveHeight(c);
      for (const p of map.spaces()) {
        if (p.z === map.floorZ(p.x, p.y, z) && map.canStop(p.x, p.y, z) && (p.x !== c.x || p.y !== c.y || p.z !== c.z)) add(p.x, p.y, REACH);
      }
      const hc = app.hoverCell;
      if (hc && map.canStop(hc.x, hc.y, z) && (app.battle.creaturesAt(hc.x, hc.y).every(o => o === c || app.battle.sharesSpace(c, o)) || (hc.x === c.x && hc.y === c.y))) {
        for (const step of map.pathTo(hc.x, hc.y, z) || []) add(step.x, step.y, PATH);
      }
    } else if (m.wall) {

      eachIn(near(m.action.wall.range + (app.wallShape().radius || 0)), (x, y) => { if (m.action.validPoint(app.battle, c, { x, y }) === true) add(x, y, RANGE); });
      const p = app.wallPlacement();
      const shown = p && !p.error ? p.cells : (m.wall.anchor ? [m.wall.anchor] : m.wall.cells);
      for (const cell of shown || []) add(cell.x, cell.y, CONE);
      if (m.wall.anchor) add(m.wall.anchor.x, m.wall.anchor.y, PATH);
    } else if (app.isAreaMode()) {

      if (m.action.target.type === "sphere" || m.action.target.type === "square") {
        eachIn(near(m.action.target.range), (x, y) => { if (m.action.validPoint(app.battle, c, { x, y }) === true) add(x, y, RANGE); });
      }
      const hc = app.hoverCell;
      if (hc && (!m.action.validPoint || m.action.validPoint(app.battle, c, hc) === true)) {
        for (const cell of m.action.areaCells(app.battle, c, hc)) add(cell.x, cell.y, CONE);
      }
    } else if (m.action.target.type === "point") {
      eachIn(near(m.action.rangeFor?.(app.battle, c) ?? m.action.target.range), (x, y) => { if (m.action.validPoint(app.battle, c, { x, y }) === true) add(x, y, REACH); });
      if (app.hoverCell && m.action.validPoint(app.battle, c, app.hoverCell) === true) add(app.hoverCell.x, app.hoverCell.y, PATH);
    } else {

      const range = m.action.target.range || 5;
      eachIn(near(range), (x, y) => { if (G.distanceFt(c, { x, y, size: 1 }) <= range && !g.isWall(x, y)) add(x, y, RANGE); });

      if (Arena.Objects.canStrike(m.action) && m.action.target.type === "creature") {
        const O = Arena.Objects;
        for (const d of g.doors?.values() || []) if (O.validStrike(app.battle, c, m.action, d) === true) add(d.x, d.y, REACH);
        eachIn(near(range), (x, y) => { const p = g.get(x, y) === "low" ? O.propAt(g, x, y) : g.looks || g.lights ? O.objectAt(g, x, y) : null; if (p && p.kind !== "door" && p.kind !== "portcullis" && p.kind !== "siege" && !app.battle.creatureAt(x, y) && O.validStrike(app.battle, c, m.action, p) === true) add(x, y, REACH); });
        for (const w of g.siege || []) if (O.validStrike(app.battle, c, m.action, w) === true) for (const p of G.footprint(w.x, w.y, w.size)) if (!app.battle.creatureAt(p.x, p.y)) add(p.x, p.y, REACH);
      }
    }
    return h;
  }

  let stripe = { key: "", pattern: null, size: 0 };

  function stripes(colors, dpr, clear = false) {
    const T = Math.max(6, Math.round(14 * dpr));
    const key = `${T}|${colors.floor}|${colors.difficult}|${clear}`;
    if (stripe.key === key) return stripe;
    const tile = document.createElement("canvas");
    tile.width = tile.height = T;
    const t = tile.getContext("2d");

    if (!clear) { t.fillStyle = colors.floor; t.fillRect(0, 0, T, T); }
    t.fillStyle = colors.difficult;

    for (let k = -1; k <= 1; k++) {
      t.beginPath();
      t.moveTo(k * T, 0); t.lineTo(k * T + 0.6 * T, 0); t.lineTo(k * T + 0.6 * T - T, T); t.lineTo(k * T - T, T);
      t.closePath(); t.fill();
    }
    stripe = { key, pattern: ctx.createPattern(tile, "repeat"), size: T };
    return stripe;
  }

  function palette() {
    const cs = getComputedStyle(boardEl);
    const v = n => cs.getPropertyValue(n).trim();
    return { floor: v("--floor"), line: v("--floor-line"), wall: v("--wall"), difficult: v("--difficult"),
      water: v("--water"), waterLine: v("--water-line"), pit: v("--pit"), pitDeep: v("--pit-deep"),
      reach: v("--reach"), range: v("--range"), path: v("--path"), cone: v("--cone"), blue: v("--blue") };
  }

  function waves(cx, cy, S, color) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, S / 22); ctx.lineCap = "round";
    for (const [dx, dy] of [[-0.12, -0.1], [0.1, 0.14]]) {
      const x = cx + dx * S - S * 0.16, y = cy + dy * S;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + S * 0.08, y - S * 0.08, x + S * 0.16, y);
      ctx.quadraticCurveTo(x + S * 0.24, y + S * 0.08, x + S * 0.32, y);
      ctx.stroke();
    }
  }

  function drawPicture(g, px, S) {
    const bg = g.bg, img = Arena.MapImage?.get(bg.key);
    if (!img) return;
    const k = S / bg.cell, W = img.naturalWidth, H = img.naturalHeight;
    const sx = px.left / k + bg.offX, sy = px.top / k + bg.offY;
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(W, sx + px.width / k), y1 = Math.min(H, sy + px.height / k);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, (x0 - bg.offX) * k, (y0 - bg.offY) * k, (x1 - x0) * k, (y1 - y0) * k);
  }

  function pictureShade(app, g) {
    if (app.phase === "setup") return 0.55;
    return { off: 0, strong: 0.55 }[g.bg.overlay] ?? 0.3;
  }

  function drawSquares(app, view, hl) {
    const g = app.grid, px = view.px;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(px.width * dpr)), hgt = Math.max(1, Math.round(px.height * dpr));
    if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
    canvas.style.left = px.left + "px";
    canvas.style.top = px.top + "px";
    canvas.style.width = px.width + "px";
    canvas.style.height = px.height + "px";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    if (!px.width || !px.height) return;

    ctx.setTransform(dpr, 0, 0, dpr, -px.left * dpr, -px.top * dpr);
    const col = palette();
    const pic = !!g.bg, shade = pic ? pictureShade(app, g) : 1;
    const S = cellPx, lines = S >= 6 && !(pic && g.bg.lines === false);
    const st = stripes(col, dpr, pic);

    st.pattern.setTransform?.(new DOMMatrix().scale(1 / dpr));
    const hover = app.phase === "setup" ? app.hoverCell : null;

    const themed = !pic && (g.theme || "plain") !== "plain" && Arena.TileArt;
    if (themed) Arena.TileArt.begin(S, dpr);
    if (pic) {
      ctx.fillStyle = col.floor;
      ctx.fillRect(px.left, px.top, px.width, px.height);
      drawPicture(g, px, S);
    }
    if (g.hex) return drawHexes(app, view, hl, col, st, hover, themed, dpr, pic, shade, lines);
    const strokeInset = (x, y, width, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.strokeRect(x * S + width / 2, y * S + width / 2, S - width, S - width);
    };

    if (pic) ctx.globalAlpha = shade;
    for (let y = view.y0; y <= view.y1 && shade > 0; y++) {
      if (!pic) {
        ctx.fillStyle = col.floor;
        ctx.fillRect(view.x0 * S, y * S, (view.x1 - view.x0 + 1) * S, S);
      }
      for (let x = view.x0; x <= view.x1; x++) {
        const t = g.get(x, y);
        if (themed && Arena.TileArt.drawCell(ctx, g, x, y, S, dpr, x * S, y * S) !== false) continue;
        if (t === "wall") {
          ctx.fillStyle = col.wall; ctx.fillRect(x * S, y * S, S, S);
          if (S >= 12) { ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.fillRect(x * S, y * S + S - 3, S, 3); }
        } else if (t === "difficult") {
          ctx.fillStyle = st.pattern; ctx.fillRect(x * S, y * S, S, S);
        } else if (t === "low") {
          ctx.fillStyle = col.wall; ctx.fillRect(x * S, y * S + S * 0.3, S, S * 0.4);
        } else if (t === "water") {
          ctx.fillStyle = col.water; ctx.fillRect(x * S, y * S, S, S);
          if (S >= 14) waves(x * S + S / 2, y * S + S / 2, S, col.waterLine);
        } else if (t === "pit") {
          ctx.fillStyle = col.pit; ctx.fillRect(x * S, y * S, S, S);
          if (S >= 12) { ctx.fillStyle = col.pitDeep; ctx.fillRect(x * S + S * 0.18, y * S + S * 0.18, S * 0.64, S * 0.64); }
        }
      }
    }
    ctx.globalAlpha = 1;
    if (themed) Arena.TileArt.drawPieces(ctx, g, view, S, (x, y) => ({ x: x * S, y: y * S }));
    drawDoors(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));

    if (lines) {
      ctx.fillStyle = col.line;
      for (let x = view.x0; x <= view.x1; x++) ctx.fillRect(x * S + S - 1, view.y0 * S, 1, (view.y1 - view.y0 + 1) * S);
      for (let y = view.y0; y <= view.y1; y++) ctx.fillRect(view.x0 * S, y * S + S - 1, (view.x1 - view.x0 + 1) * S, 1);
    }

    drawSiege(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));
    drawLights(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));
    drawLight(app, view, S);

    for (const [k, f] of hl) {
      const x = k % g.width, y = (k - x) / g.width;
      const tint = f & CONE ? col.cone : f & PATH ? col.path : f & RANGE ? col.range : f & REACH ? col.reach : null;
      if (tint) { ctx.fillStyle = tint; ctx.fillRect(x * S, y * S, S, S); }
      if (f & ZONE_HAZARD) strokeInset(x, y, 3, "rgba(190, 140, 30, .8)");
      else if (f & ZONE_BLUE) strokeInset(x, y, 2, "rgba(46, 102, 176, .55)");
      else if (f & ZONE_RED) strokeInset(x, y, 2, "rgba(176, 60, 60, .55)");
    }
    if (hover && g.inBounds(hover.x, hover.y)) strokeInset(hover.x, hover.y, 2, col.blue);
  }

  const DOOR_COLOURS = { wood: "#8a5a2c", glass: "rgba(150, 205, 225, .9)", stone: "#9b9a92", metal: "#5c6773" };
  function drawDoors(g, view, S, at) {

    if (g.propHp?.size && S >= 14) for (const [i, hp] of g.propHp) {
      const x = i % g.width, y = (i - x) / g.width;
      if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
      const p = Arena.Objects.propAt(g, x, y) || Arena.Objects.bridgeAt(g, x, y);
      if (p) hpBar(at(x, y), S, hp / p.maxHp);
    }
    if (!g.doors?.size) return;
    const O = Arena.Objects;
    for (const d of g.doors.values()) {
      if (d.x < view.x0 || d.x > view.x1 || d.y < view.y0 || d.y > view.y1) continue;
      const p = at(d.x, d.y);
      ctx.save();
      ctx.translate(p.x, p.y);
      if (O.axis(g, d) === "x") ctx.rotate(-Math.PI / 2);
      const t = Math.max(2, S * 0.2), lw = Math.max(1, S / 28);

      ctx.fillStyle = "rgba(40, 32, 26, .85)";
      ctx.fillRect(-S / 2, -t * 0.7, S * 0.1, t * 1.4);
      ctx.fillRect(S * 0.4, -t * 0.7, S * 0.1, t * 1.4);
      ctx.strokeStyle = "rgba(20, 16, 12, .75)"; ctx.lineWidth = lw;
      ctx.fillStyle = DOOR_COLOURS[d.material] || DOOR_COLOURS.wood;
      if (d.kind === "portcullis") {
        const bar = d.material === "wood" ? "#6e4a26" : "#4a525c";

        const ws = d.winch === "a" ? -1 : 1;
        ctx.fillStyle = "#3a3f46"; ctx.beginPath(); ctx.arc(-S * 0.34, ws * S * 0.3, Math.max(2, S * 0.08), 0, Math.PI * 2); ctx.fill();
        if (d.open) {

          ctx.strokeStyle = bar; ctx.lineWidth = Math.max(1, lw * 1.5); ctx.setLineDash([lw * 3, lw * 2]);
          ctx.beginPath(); ctx.moveTo(-S * 0.4, 0); ctx.lineTo(S * 0.4, 0); ctx.stroke(); ctx.setLineDash([]);
        } else {

          ctx.fillStyle = bar;
          ctx.fillRect(-S * 0.42, -t * 0.12, S * 0.84, t * 0.24);
          const n = 6;
          for (let i = 0; i <= n; i++) ctx.fillRect(-S * 0.4 + i * S * 0.8 / n - lw, -t * 0.7, lw * 2, t * 1.4);
        }
      } else if (d.open) {

        ctx.fillRect(-S * 0.4, t * 0.1, t * 0.6, S * 0.72);
        ctx.strokeRect(-S * 0.4, t * 0.1, t * 0.6, S * 0.72);
        if (S >= 14) { ctx.setLineDash([lw * 2, lw * 2]); ctx.beginPath(); ctx.arc(-S * 0.4, 0, S * 0.8, 0, Math.PI / 2); ctx.stroke(); ctx.setLineDash([]); }
      } else {
        ctx.fillRect(-S * 0.4, -t / 2, S * 0.8, t);
        ctx.strokeRect(-S * 0.4, -t / 2, S * 0.8, t);
        if (d.material === "wood" && S >= 18) { ctx.beginPath(); ctx.moveTo(-S * 0.4, 0); ctx.lineTo(S * 0.4, 0); ctx.strokeStyle = "rgba(40, 24, 10, .35)"; ctx.stroke(); }
        if (d.arcaneLock && !d.suppressed) { ctx.strokeStyle = "rgba(160, 90, 230, .9)"; ctx.lineWidth = lw * 2; ctx.strokeRect(-S * 0.42, -t / 2 - lw, S * 0.84, t + lw * 2); }
        if (d.barred) {
          const side = d.barred === "a" ? -1 : 1;

          const by = side * (t / 2 + t * 0.45), bh = Math.max(2, t * 0.55);
          ctx.fillStyle = "#2b1d10";
          ctx.fillRect(-S * 0.44, by - bh / 2, S * 0.88, bh);
          ctx.fillStyle = "#6b6f75";
          for (const bx of [-S * 0.28, S * 0.2]) ctx.fillRect(bx, by - bh * 0.8, S * 0.08, bh * 1.6);
        }
        if (d.locked && S >= 10) {
          const r = Math.max(1.5, t * 0.32);
          ctx.fillStyle = "#e0b03a"; ctx.beginPath(); ctx.arc(S * 0.22, 0, r, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#2a1d0c"; ctx.beginPath(); ctx.arc(S * 0.22, 0, r * 0.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
      if (d.hp < d.maxHp && S >= 14) hpBar(p, S, d.hp / d.maxHp);
    }
  }

  function drawSiege(g, view, S, at) {
    if (!g.siege?.length) return;
    const Sg = Arena.Siege;
    for (const w of g.siege) {
      if (w.x + w.size - 1 < view.x0 - 1 || w.x > view.x1 + 1 || w.y + w.size - 1 < view.y0 - 1 || w.y > view.y1 + 1) continue;
      const cells = G.footprint(w.x, w.y, w.size).map(c => at(c.x, c.y));
      const cx = cells.reduce((s, c) => s + c.x, 0) / cells.length, cy = cells.reduce((s, c) => s + c.y, 0) / cells.length;
      const D = w.size * S, h = D * 0.44, lw = Math.max(1, S / 24);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate({ n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 }[w.facing] || 0);
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      const wood = "#a87a4a", dark = "rgba(28, 20, 14, .9)", iron = "#4b5560";
      const wheels = (dx, dy, r) => { ctx.fillStyle = "#2c2118"; for (const sx of [-1, 1]) for (const sy of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * dx, sy * dy, r * 0.45, r, 0, 0, Math.PI * 2); ctx.fill(); } };
      const bed = (bw, bh) => { ctx.fillStyle = wood; ctx.strokeStyle = dark; ctx.lineWidth = lw; ctx.beginPath(); ctx.rect(-bw, -bh, bw * 2, bh * 2); ctx.fill(); ctx.stroke(); };
      const line = (x1, y1, x2, y2, colour, width) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
      const disc = (x, y, r, fill, stroke) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); } };
      switch (w.type) {
        case "ballista":
          wheels(h * 0.8, h * 0.62, h * 0.2); bed(h * 0.68, h * 0.82);
          line(0, h * 0.7, 0, -h * 0.85, "#3b2614", lw * 3.5);
          ctx.strokeStyle = "#3b2a1a"; ctx.lineWidth = lw * 2.5;
          ctx.beginPath(); ctx.moveTo(-h * 0.85, -h * 0.25); ctx.quadraticCurveTo(0, -h * 0.95, h * 0.85, -h * 0.25); ctx.stroke();
          line(-h * 0.85, -h * 0.25, 0, Sg.ready(w) ? h * 0.35 : -h * 0.55, "#d8d0bc", lw);
          line(h * 0.85, -h * 0.25, 0, Sg.ready(w) ? h * 0.35 : -h * 0.55, "#d8d0bc", lw);
          if (w.prep >= 1) line(0, h * 0.3, 0, -h * 1.0, "#c9c1ad", lw * 1.6);
          break;
        case "cannon":
          wheels(h * 0.72, h * 0.45, h * 0.28); bed(h * 0.56, h * 0.82);
          ctx.fillStyle = "#2f353c"; ctx.strokeStyle = "#15181c"; ctx.lineWidth = lw;
          ctx.beginPath(); ctx.moveTo(-h * 0.26, h * 0.55); ctx.lineTo(-h * 0.18, -h * 0.95); ctx.lineTo(h * 0.18, -h * 0.95); ctx.lineTo(h * 0.26, h * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
          disc(0, h * 0.6, h * 0.24, "#2f353c", "#15181c");
          disc(0, -h * 0.95, h * 0.12, "#0c0e10");
          break;
        case "lightning":
          for (const a of [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6]) line(0, 0, Math.cos(a) * h * 0.95, Math.sin(a) * h * 0.95, "#3a2c1c", lw * 2.2);
          ctx.fillStyle = "#b07a32"; ctx.strokeStyle = "#5a3c14"; ctx.lineWidth = lw;
          ctx.beginPath(); ctx.rect(-h * 0.18, -h * 0.9, h * 0.36, h * 1.2); ctx.fill(); ctx.stroke();
          disc(0, -h * 0.9, h * 0.2, Sg.ready(w) ? "rgba(140, 200, 255, .95)" : "rgba(90, 130, 170, .7)", "#2b4a6a");
          if (Sg.ready(w)) { ctx.globalAlpha = 0.35; disc(0, -h * 0.9, h * 0.42, "#8fd0ff"); ctx.globalAlpha = 1; }
          break;
        case "keg":
        case "mangonel": {
          wheels(h * 0.8, h * 0.62, h * 0.2); bed(h * 0.68, h * 0.82);
          line(-h * 0.68, -h * 0.05, h * 0.68, -h * 0.05, "#3b2614", lw * 3);
          const cocked = w.prep >= 1, tipY = cocked ? h * 0.75 : -h * 0.6;
          line(0, h * 0.45, 0, tipY, "#3b2614", lw * 3.6);
          if (w.type === "keg") {
            disc(0, tipY, h * 0.24, "#7a5230", "#2a1c10");
            if (cocked) line(-h * 0.2, tipY, h * 0.2, tipY, "#6fb04a", lw * 2);
          } else {
            disc(0, tipY, h * 0.22, "#4a3420", "#2a1c10");
            if (cocked) disc(0, tipY, h * 0.13, "#9a978e");
          }
          break;
        }
        case "trebuchet": {
          bed(h * 0.85, h * 0.85);
          line(-h * 0.85, -h * 0.85, h * 0.85, h * 0.85, "#5c3d20", lw * 2);
          line(h * 0.85, -h * 0.85, -h * 0.85, h * 0.85, "#5c3d20", lw * 2);
          line(-h * 0.3, -h * 0.75, -h * 0.3, h * 0.75, "#3d2814", lw * 3.5);
          line(h * 0.3, -h * 0.75, h * 0.3, h * 0.75, "#3d2814", lw * 3.5);
          const cocked = w.prep >= 1;
          const ay = cocked ? h * 0.95 : -h * 0.95;
          line(0, -ay * 0.35, 0, ay, "#6b4626", lw * 3);
          ctx.fillStyle = "#3e434a"; ctx.strokeStyle = dark; ctx.lineWidth = lw;
          ctx.beginPath(); ctx.rect(-h * 0.22, -ay * 0.35 - h * 0.16, h * 0.44, h * 0.32); ctx.fill(); ctx.stroke();
          if (cocked) disc(0, ay, h * 0.12, "#9a978e", "#55524a");
          break;
        }
        case "ram": {
          ctx.fillStyle = "#5e3f24"; ctx.strokeStyle = dark; ctx.lineWidth = lw;
          ctx.beginPath(); ctx.rect(-h * 0.8, -h * 0.55, h * 1.6, h * 1.45); ctx.fill(); ctx.stroke();
          for (let i = 1; i < 6; i++) line(-h * 0.8, -h * 0.55 + i * h * 1.45 / 6, h * 0.8, -h * 0.55 + i * h * 1.45 / 6, "rgba(30, 18, 8, .45)", lw);
          line(0, -h * 0.55, 0, h * 0.9, "rgba(30, 18, 8, .7)", lw * 1.5);
          const out = Sg.ready(w) ? h * 1.0 : h * 0.75;
          line(0, -h * 0.4, 0, -out, "#6b4a2a", lw * 4.5);
          disc(0, -out, lw * 2.6, iron);
          break;
        }
        case "cauldron": {

          ctx.setLineDash([lw * 2, lw * 1.5]);
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) line(sx * h * 0.9, sy * h * 0.9, sx * h * 0.42, sy * h * 0.42, "rgba(60, 64, 70, .85)", lw * 1.3);
          ctx.setLineDash([]);
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) disc(sx * h * 0.9, sy * h * 0.9, lw * 2, iron);
          disc(0, 0, h * 0.62, "rgba(30, 30, 32, .9)", "#0d0d0e");
          if (Sg.ready(w)) disc(0, 0, h * 0.48, "rgba(214, 130, 40, .9)");
          else if (w.prep) disc(0, 0, h * 0.48 * w.prep / Sg.need(w), "rgba(214, 130, 40, .6)");
          break;
        }
      }
      ctx.restore();

      const n = Sg.need(w);
      if (S >= 12 && n > 0) {
        const r = Math.max(1.5, S * 0.06), gap = r * 2.8, y = cy + D / 2 - r * 1.8;
        for (let i = 0; i < n; i++) {
          ctx.beginPath(); ctx.arc(cx + (i - (n - 1) / 2) * gap, y, r, 0, Math.PI * 2);
          ctx.fillStyle = Sg.ready(w) ? "#e8b93a" : i < w.prep ? "#cfc7b2" : "rgba(0, 0, 0, .45)"; ctx.fill();
          ctx.strokeStyle = "rgba(0, 0, 0, .6)"; ctx.lineWidth = 1; ctx.stroke();
        }
      }
      if (w.hp < w.maxHp && S >= 14) hpBar({ x: cx, y: cy - D / 2 + S * 0.05 }, S, w.hp / w.maxHp);
    }
  }

  function drawLights(g, view, S, at) {
    if (!g.lights?.size) return;
    for (const l of g.lights.values()) {
      if (l.x < view.x0 - 1 || l.x > view.x1 + 1 || l.y < view.y0 - 1 || l.y > view.y1 + 1) continue;
      const p = at(l.x, l.y), r = S * 0.5, lw = Math.max(1, S / 28), onWall = g.isWall(l.x, l.y);
      const magic = l.type === "magic";
      ctx.save();
      ctx.translate(p.x, p.y);
      if (l.lit) {
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
        glow.addColorStop(0, magic ? "rgba(170, 210, 255, .55)" : "rgba(255, 196, 90, .55)");
        glow.addColorStop(1, "rgba(255, 196, 90, 0)");
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2); ctx.fill();
      }
      const flame = (x, y, s) => {
        if (!l.lit) { ctx.fillStyle = "#2a2018"; ctx.beginPath(); ctx.arc(x, y, s * 0.25, 0, Math.PI * 2); ctx.fill(); return; }
        ctx.fillStyle = magic ? "#9cc8ff" : "#f08a24";
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x + s * 0.7, y - s * 0.1, x, y + s * 0.4); ctx.quadraticCurveTo(x - s * 0.7, y - s * 0.1, x, y - s); ctx.fill();
        ctx.fillStyle = magic ? "#f2f8ff" : "#ffe27a";
        ctx.beginPath(); ctx.arc(x, y, s * 0.28, 0, Math.PI * 2); ctx.fill();
      };
      const disc = (x, y, rad, fill, stroke) => { ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); } };
      switch (l.type) {
        case "torch": case "magic":
          if (onWall) { ctx.fillStyle = "#3d3a36"; ctx.fillRect(-r * 0.1, -r * 0.05, r * 0.2, r * 0.45); }
          else disc(0, r * 0.25, r * 0.16, "#3b2a1a");
          ctx.fillStyle = "#6b4a2a"; ctx.fillRect(-r * 0.07, -r * 0.2, r * 0.14, r * 0.45);
          flame(0, -r * 0.3, r * 0.32);
          break;
        case "lamp":
          disc(0, r * 0.05, r * 0.26, "#b8862e", "#5a3e10");
          flame(0, -r * 0.15, r * 0.22);
          break;
        case "lantern":
          ctx.fillStyle = "#2f2a24"; ctx.fillRect(-r * 0.28, -r * 0.34, r * 0.56, r * 0.62);
          ctx.fillStyle = l.lit ? "rgba(255, 214, 120, .9)" : "#4a443c"; ctx.fillRect(-r * 0.18, -r * 0.24, r * 0.36, r * 0.42);
          if (l.lit) flame(0, -r * 0.02, r * 0.15);
          break;
        case "candles":
          for (const [dx, dy] of [[-0.22, 0.05], [0.18, -0.08], [0.02, 0.22]]) {
            ctx.fillStyle = "#efe6cf"; ctx.fillRect(dx * r - r * 0.05, dy * r - r * 0.02, r * 0.1, r * 0.22);
            flame(dx * r, dy * r - r * 0.1, r * 0.11);
          }
          break;
        case "brazier":
          disc(0, 0, r * 0.42, "#2b2724", "#141210");
          for (const [dx, dy] of [[-0.15, -0.1], [0.12, 0.05], [0, 0.18], [0.18, -0.16], [-0.18, 0.14]]) disc(dx * r, dy * r, r * 0.09, l.lit ? "#e8642a" : "#3a3430");
          if (l.lit) flame(0, -r * 0.08, r * 0.3);
          break;
        case "campfire":
          for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; disc(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.11, "#8a857c", "#4a4640"); }
          ctx.strokeStyle = "#5a3a1e"; ctx.lineWidth = r * 0.12; ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(-r * 0.28, -r * 0.2); ctx.lineTo(r * 0.28, r * 0.2); ctx.moveTo(r * 0.28, -r * 0.2); ctx.lineTo(-r * 0.28, r * 0.2); ctx.stroke();
          if (l.lit) flame(0, -r * 0.05, r * 0.32);
          break;
      }
      ctx.restore();
      if (l.hp < l.maxHp && S >= 14) hpBar(p, S, l.hp / l.maxHp);
    }
  }
  function hpBar(p, S, f) {
    const w = S * 0.7;
    ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(p.x - w / 2, p.y + S * 0.34, w, Math.max(2, S * 0.07));
    ctx.fillStyle = f > 0.5 ? "#6fbf5a" : f > 0.25 ? "#d9a53a" : "#d0503c";
    ctx.fillRect(p.x - w / 2, p.y + S * 0.34, w * f, Math.max(2, S * 0.07));
  }

  let lightCache = { key: "", cells: null };
  function drawLight(app, view, S, fillCell = (x, y) => ctx.fillRect(x * S, y * S, S, S)) {
    const V = Arena.Vision, g = app.grid, b = app.battle;
    const amb = V.ambient(g);
    const zones = b ? b.zones.filter(z => z.obscures || z.darkness) : [];
    if (amb === 2 && !zones.length) return;
    const sources = b && amb < 2 ? V.lightSources(b) : [];
    const key = [amb, view.x0, view.y0, view.x1, view.y1, g.width, g.doors?.size ? g.rev : 0, ...zones.map(z => z.id + ":" + JSON.stringify(b.zoneCenter(z))),
      ...sources.map(s => `${s.at.x},${s.at.y},${s.at.z || 0},${s.bright},${s.dim}`)].join("|");
    if (lightCache.key !== key || lightCache.grid !== g) {
      const cells = [];
      for (let y = view.y0; y <= view.y1; y++) for (let x = view.x0; x <= view.x1; x++) {
        if (g.isWall(x, y)) continue;
        const l = b ? V.lightAt(b, { x, y, z: 0 }, sources) : { level: amb, magical: false };
        const fog = zones.some(z => z.obscures && b.inZone(z, { x, y, z: 0, size: 1 }));
        const shade = l.magical ? 0.62 : l.level === 0 ? 0.42 : l.level === 1 ? 0.18 : 0;
        if (shade || fog) cells.push([x, y, shade, fog]);
      }
      lightCache = { key, grid: g, cells };
    }
    for (const [x, y, shade, fog] of lightCache.cells) {
      if (shade) { ctx.fillStyle = `rgba(8, 10, 28, ${shade})`; fillCell(x, y); }
      if (fog) { ctx.fillStyle = "rgba(205, 208, 215, .45)"; fillCell(x, y); }
    }
  }

  function drawHexes(app, view, hl, col, st, hover, themed, dpr, pic = false, shade = 1, lines = cellPx >= 6) {
    const g = app.grid, S = cellPx;
    const corners = G.cellCorners(0, 0).map(p => ({ x: p.x - 0.5, y: p.y - G.cellCenter(0, 0).y }));
    const path = (x, y, inset = 0) => {
      const c = G.cellCenter(x, y), k = 1 - inset / (S * 0.5);
      ctx.beginPath();
      corners.forEach((p, i) => { const px = (c.x + p.x * k) * S, py = (c.y + p.y * k) * S; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.closePath();
    };
    const each = fn => { for (let y = view.y0; y <= view.y1; y++) for (let x = view.x0; x <= view.x1; x++) fn(x, y); };

    if (pic) ctx.globalAlpha = shade;
    if (shade > 0) each((x, y) => {
      const t = g.get(x, y);
      if (pic && t === "floor") return;
      if (themed && t !== "water" && t !== "pit") {
        const c = G.cellCenter(x, y), size = S * 1.16;
        ctx.save(); path(x, y); ctx.clip();
        Arena.TileArt.drawCell(ctx, g, x, y, S, dpr, c.x * S - size / 2, c.y * S - size / 2, size);
        ctx.restore();
        return;
      }
      if (!(pic && t === "low")) {
        path(x, y);
        ctx.fillStyle = t === "wall" ? col.wall : t === "difficult" ? st.pattern : t === "water" ? col.water : t === "pit" ? col.pit : col.floor;
        ctx.fill();
      }
      if (t === "water" && S >= 14) { const c = G.cellCenter(x, y); waves(c.x * S, c.y * S, S, col.waterLine); }
      if (t === "pit" && S >= 12) { path(x, y, S * 0.2); ctx.fillStyle = col.pitDeep; ctx.fill(); }
      if (t === "low") {
        const c = G.cellCenter(x, y);
        ctx.fillStyle = col.wall; ctx.fillRect((c.x - 0.45) * S, (c.y - 0.18) * S, 0.9 * S, 0.36 * S);
      }
    });
    ctx.globalAlpha = 1;
    if (themed) Arena.TileArt.drawPieces(ctx, g, view, S, (x, y) => { const c = G.cellCenter(x, y); return { x: (c.x - 0.5) * S, y: (c.y - 0.5) * S }; });
    drawDoors(g, view, S, (x, y) => { const c = G.cellCenter(x, y); return { x: c.x * S, y: c.y * S }; });
    drawSiege(g, view, S, (x, y) => { const c = G.cellCenter(x, y); return { x: c.x * S, y: c.y * S }; });
    drawLights(g, view, S, (x, y) => { const c = G.cellCenter(x, y); return { x: c.x * S, y: c.y * S }; });

    if (lines) {
      ctx.strokeStyle = col.line; ctx.lineWidth = 1;
      each((x, y) => { path(x, y); ctx.stroke(); });
    }
    drawLight(app, view, S, (x, y) => { path(x, y); ctx.fill(); });

    const outline = (x, y, width, color) => { path(x, y, width / 2 + 0.5); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
    for (const [k, f] of hl) {
      const x = k % g.width, y = (k - x) / g.width;
      const tint = f & CONE ? col.cone : f & PATH ? col.path : f & RANGE ? col.range : f & REACH ? col.reach : null;
      if (tint) { path(x, y); ctx.fillStyle = tint; ctx.fill(); }
      if (f & ZONE_HAZARD) outline(x, y, 3, "rgba(190, 140, 30, .8)");
      else if (f & ZONE_BLUE) outline(x, y, 2, "rgba(46, 102, 176, .55)");
      else if (f & ZONE_RED) outline(x, y, 2, "rgba(176, 60, 60, .55)");
    }
    if (hover && g.inBounds(hover.x, hover.y)) outline(hover.x, hover.y, 2, col.blue);
  }

  function followTurn(app) {
    const cur = app.battle && !app.battle.over ? app.battle.current() : null;
    if (!cur || cur.id === lastTurnId) return;
    lastTurnId = cur.id;
    const v = viewport(app).px;
    const m = G.center(cur), s = tokenSpan(cur) * cellPx;
    const x0 = m.x * cellPx - s / 2, y0 = m.y * cellPx - s / 2;
    if (x0 >= v.left && y0 >= v.top && x0 + s <= v.left + v.width && y0 + s <= v.top + v.height) return;
    scrollEl.scrollLeft += x0 + s / 2 - (v.left + v.width / 2);
    scrollEl.scrollTop += y0 + s / 2 - (v.top + v.height / 2);
  }

  function centerOnTokens(app) {
    app.centerView = false;
    const list = app.creatures().filter(c => !c.dead);
    const g = app.grid;
    const mids = list.map(c => G.center(c)), size = G.boardSize(g);
    const x = list.length ? (Math.min(...mids.map(p => p.x)) + Math.max(...mids.map(p => p.x))) / 2 : size.w / 2;
    const y = list.length ? (Math.min(...mids.map(p => p.y)) + Math.max(...mids.map(p => p.y))) / 2 : size.h / 2;
    const v = viewport(app).px;
    scrollEl.scrollLeft += x * cellPx - (v.left + v.width / 2);
    scrollEl.scrollTop += y * cellPx - (v.top + v.height / 2);
  }

  function render(app) {
    layout(app);
    if (app.centerView) centerOnTokens(app);
    if (app.phase !== "battle") lastTurnId = null;
    else followTurn(app);
    const view = viewport(app);
    drawSquares(app, view, highlights(app, view));
    renderTokens(app);
    renderTooltip(app);
  }

  function hiddenFromPlayer(app, c) {
    const b = app.battle;
    if (!b || !Arena.Hiding.isHidden(c)) return false;
    const mine = b.combatants.filter(o => o.controller === "player" && !o.dead);
    if (!mine.length || mine.some(o => o.team === c.team)) return false;
    return !b.combatants.some(o => !o.dead && o.team === mine[0].team && R.isActive(o) && Arena.Vision.canSee(b, o, c));
  }

  function renderTokens(app) {
    const list = app.creatures();
    const current = app.battle?.current();
    const m = app.mode, actor = app.playerCreature();
    const seen = new Set();

    for (const c of list) {

      if (c.dead && !Arena.Bodies.isBody(c)) continue;

      if (hiddenFromPlayer(app, c)) {
        const at = app.battle.lastSeen?.[c.id];
        if (!at) continue;
        const key = "ls-" + c.id;
        seen.add(key);
        let q = tokenEls.get(key);
        if (!q) { q = document.createElement("div"); q.innerHTML = `<div class="tok-face"><span>?</span></div>`; boardEl.appendChild(q); tokenEls.set(key, q); }
        q.className = "token last-seen team-" + c.team;
        q.title = "Last seen here (hidden)";
        const qm = G.center({ ...c, x: at.x, y: at.y, size: at.size }), qs = tokenSpan({ ...c, size: at.size }) * cellPx;
        q.style.left = qm.x * cellPx - qs / 2 + "px"; q.style.top = qm.y * cellPx - qs / 2 + "px";
        q.style.width = q.style.height = qs + "px";
        continue;
      }
      seen.add(c.id);
      let el = tokenEls.get(c.id);
      if (!el) {
        el = document.createElement("div");
        el.innerHTML = `<div class="tok-face"><span></span></div><div class="tok-tag"><b></b><span></span></div><div class="tok-badges"></div><div class="tok-picks"></div><div class="tok-alt"></div>`;
        boardEl.appendChild(el);
        tokenEls.set(c.id, el);
      }
      const classes = ["token", "team-" + c.team];
      if (c === current) classes.push("active");
      if (c.hp <= 0) classes.push("down");
      if (c.dead) classes.push("dead", "body");
      if (c.id === app.selectedId) classes.push("selected");
      if (c.id === app.pickedUpId) classes.push("picked");
      if (c.controller === "player") classes.push("mine");
      if (Arena.Geometry.aloft(c)) classes.push("aloft");
      if (c.features?.some(f => f.sharesSpace)) classes.push("swarm");
      if (c._insideOf) classes.push("inside");
      const riding = app.phase === "setup" ? !!c.mountId : !!c.mountedOn;
      if (riding) classes.push("riding");
      if (m && actor && !app.isAreaMode() && m.action.target.type !== "point") {
        classes.push(Arena.Actions.isValidTarget(app.battle, actor, m.action, c) === true ? "targetable" : "untargetable");
      }
      el.className = classes.join(" ");

      const mid = G.center(c), span = tokenSpan(c) * cellPx * (riding && (c.spaceSize || 1) <= (c.size || 1) ? 0.68 : 1);
      el.style.left = mid.x * cellPx - span / 2 + "px";
      el.style.top = mid.y * cellPx - span / 2 + "px";
      el.style.width = el.style.height = span + "px";

      el.style.zIndex = c.dead ? 1 : 2 + Math.round((c.z || 0) / 5) + (riding ? 1 : 0);

      let clock = el.querySelector(".tok-clock");
      const left = c.dead ? Arena.Bodies.roundsLeft(app.battle, c) : 0;
      if (left > 0 && !clock) { clock = document.createElement("div"); clock.className = "tok-clock"; el.appendChild(clock); }
      if (clock) {
        clock.hidden = !(left > 0);
        clock.textContent = left > 0 ? String(left) : "";
        clock.classList.toggle("repose", c.repose != null);
        clock.title = left > 0 ? `${left} round${left === 1 ? "" : "s"} left for Revivify${c.repose != null ? " (Gentle Repose)" : ""}` : "";
      }
      const alt = el.querySelector(".tok-alt");
      alt.textContent = c.z > 0 ? `↑${c.z}` : "";
      alt.hidden = !(c.z > 0);
      el.style.setProperty("--tok", c.template.color || "#777");
      const label = initials(c.name);
      el.querySelector(".tok-face span").textContent = label;

      const framed = framedArt(c.template), art = framed ? framed.art : artUrl(c.template), face = el.querySelector(".tok-face");
      const artKey = (framed ? framed.size + ":" : "") + (art || "");
      if (face.dataset.art !== artKey) {
        face.dataset.art = artKey;
        face.classList.toggle("art", !!art);
        face.classList.toggle("framed", !!framed);
        face.classList.toggle("tiny-frame", framed?.size === "tiny");
        face.style.backgroundImage = art && !framed ? `url("${art}")` : "";
        face.innerHTML = framed
          ? `<i class="tf-ring" style="-webkit-mask-image:url('assets/tokens/frames/${framed.size}-ring.png');mask-image:url('assets/tokens/frames/${framed.size}-ring.png')"></i><i class="tf-shade" style="background-image:url('assets/tokens/frames/${framed.size}-shade.png')"></i><i class="tf-art" style="background-image:url('${art}')"></i><span>${esc(label)}</span>`
          : `<span>${esc(label)}</span>`;
      }

      const HV = Arena.HpView, hc = app.hoverCell;
      const hovered = !!hc && G.covers(c, hc.x, hc.y);
      const showHp = app.phase !== "setup" && (c.hp < c.maxHp || !!c.tempHp || c === current || c.id === app.selectedId || hovered);
      const frac = HV.frac(c);
      const tag = el.querySelector(".tok-tag");
      tag.classList.toggle("hp", showHp);
      tag.classList.toggle("bloodied", frac <= 0.5);
      tag.classList.toggle("critical", frac <= 0.25);
      tag.classList.toggle("text", !!art);
      tag.style.setProperty("--hp", frac.toFixed(3));
      tag.querySelector("span").textContent = art ? label : "";
      el.classList.toggle("bloodied", R.isBloodied(c));

      const badges = [...new Set(c.effects.map(e => Arena.Effects.def(e.key)))].filter(d => d.name);
      if (c.concentration) badges.unshift({ name: "Concentrating", tone: "conc" });
      const html = badges.slice(0, 4).map(d => `<i class="${d.tone || ""}">${badgeGlyph(d.name)}</i>`).join("") + (badges.length > 4 ? `<i class="more">+${badges.length - 4}</i>` : "");
      const bEl = el.querySelector(".tok-badges");
      if (bEl.innerHTML !== html) bEl.innerHTML = html;
      const picks = m ? m.picks.filter(p => p === c).length : 0;
      const pk = el.querySelector(".tok-picks");
      pk.textContent = picks ? (m.action.target.distinct ? "✓" : "×" + picks) : "";
      pk.hidden = !picks;
    }
    for (const [id, el] of tokenEls) {
      if (!seen.has(id)) { el.remove(); tokenEls.delete(id); }
    }
  }

  function positionTooltip(e) {
    tooltipEl.style.left = Math.min(window.innerWidth - 260, e.clientX + 16) + "px";
    tooltipEl.style.top = Math.min(window.innerHeight - 120, e.clientY + 16) + "px";
  }

  const pct = p => Math.round(p * 100) + "%";
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  function targetingLine(app, actor, action, t) {
    const ok = Arena.Actions.isValidTarget(app.battle, actor, action, t);
    if (ok !== true) return `<div class="tt-bad">${esc(ok)}</div>`;
    if (action.attackBonus) {
      const p = app.battle.previewAttack(actor, t, action);
      const why = [...p.reasons.adv.map(r => "adv: " + r), ...p.reasons.dis.map(r => "dis: " + r)].join("; ");
      const cover = p.cover?.extra ? `<div class="tt-stats">${p.cover.degree === "half" ? "Half" : "Three-quarters"} cover: +${p.cover.extra} AC</div>` : "";
      return `<div class="tt-odds"><b>${pct(p.chance)}</b> to hit${why ? ` <span>(${esc(why)})</span>` : ""}</div>${cover}`;
    }
    if (action.saveAbility) {
      const dc = action.casting ? action.casting(actor).dc : actor.spellcasting.dc;
      const fail = app.battle.failChance(t, action.saveAbility, dc);
      return `<div class="tt-odds"><b>${pct(fail)}</b> chance it fails the ${action.saveAbility.toUpperCase()} save</div>`;
    }
    return "";
  }

  function renderTooltip(app) {
    const hc = app.hoverCell;
    let t = hc && (app.phase === "setup"
      ? app.roster.find(c => G.covers(c, hc.x, hc.y))
      : app.mode?.action.targetDead ? app.battle.corpseAt(hc.x, hc.y) || app.battle.creatureAt(hc.x, hc.y)
      : app.battle.creatureAt(hc.x, hc.y) || app.battle.corpseAt(hc.x, hc.y));
    if (t && app.phase !== "setup" && hiddenFromPlayer(app, t)) t = null;
    const actor = app.playerCreature();

    if (t && t === actor && !app.mode && app.canInteract() && app.moveHeight(actor) !== actor.z) t = null;
    let html = "";

    if (app.isWallMode() && hc && actor) {
      const p = app.wallPlacement();
      html = p?.error && p.error !== true ? `<div class="tt-bad">${esc(p.error)}</div>` : `<div class="tt-name">${esc(app.mode.action.name)}</div><div class="tt-stats">${esc(app.wallShape().name)}${p?.cells?.length ? ` · ${p.cells.length} squares` : ""}</div>`;
    } else if (app.isAreaMode() && hc && actor) {

      const a = app.mode.action;
      const bad = a.validPoint ? a.validPoint(app.battle, actor, hc) : true;
      if (bad !== true) html = `<div class="tt-bad">${esc(bad)}</div>`;
      else {
        const caught = a.affected(app.battle, actor, { point: hc });
        html = `<div class="tt-name">${esc(a.name)}</div><div class="tt-stats">${caught.length ? esc(caught.map(c => c.name).join(", ")) : "No creatures caught"}</div>`;
        if (caught.some(c => !app.battle.hostile(actor, c))) html += `<div class="tt-bad">Hits your side too!</div>`;
      }
    } else if (app.mode?.action.target.type === "point" && hc && actor) {
      const ok = app.mode.action.validPoint(app.battle, actor, hc);
      const label = () => app.mode.action.pointLabel ? app.mode.action.pointLabel(Arena.Objects.objectAt(app.grid, hc.x, hc.y) || {}) : "Teleport here";
      html = ok === true ? `<div class="tt-name">${esc(label())}</div>` : `<div class="tt-bad">${esc(ok)}</div>`;
    } else if (!t && hc && Arena.Lights.at(app.grid, hc.x, hc.y) && !(app.mode && Arena.Objects.canStrike(app.mode.action) && Arena.Objects.objectAt(app.grid, hc.x, hc.y))) {

      const l = Arena.Lights.at(app.grid, hc.x, hc.y), tp = Arena.Lights.TYPES[l.type];
      html = `<div class="tt-name">${esc(tp.name)}</div><div class="tt-stats">${l.lit ? `lit · ${tp.bright} ft bright, ${tp.dim} ft dim` : "out"}${tp.magical ? " · magical" : ""}${l.hp ? ` · AC ${tp.ac} · HP ${l.hp}/${l.maxHp}` : ""}</div>`;
      if (app.phase === "battle" && actor && !app.mode && Arena.Geometry.distanceFt(actor, { x: l.x, y: l.y, size: 1 }) <= 5) html += `<div class="tt-odds">${l.lit ? "Put it out from the Other tab (free object interaction)." : tp.relight ? "Light it again from the Other tab (Bonus Action)." : "Takes a minute to light."}</div>`;
    } else if (!t && hc && (app.grid.doorAt(hc.x, hc.y) || app.grid.siegeAt(hc.x, hc.y) || ((app.phase === "setup" || app.mode) && (Arena.Objects.propAt(app.grid, hc.x, hc.y) || Arena.Objects.objectAt(app.grid, hc.x, hc.y))))) {

      const O = Arena.Objects, d = O.objectAt(app.grid, hc.x, hc.y), st = O.stats(d);
      html = `<div class="tt-name">${esc(st.name)}</div><div class="tt-stats">${esc(O.stateText(d, app.grid))} · AC ${st.ac} · HP ${st.hp}/${st.maxHp}</div>`;
      if (app.phase === "battle" && actor && app.mode && O.canStrike(app.mode.action)) {
        const ok = O.validStrike(app.battle, actor, app.mode.action, d);
        html += ok === true ? `<div class="tt-odds"><b>${Math.round(100 * Arena.Dice.chanceToMeet({ bonus: app.mode.action.attackBonus(actor), needed: st.ac, isAttack: true }))}%</b> to hit · ${esc(app.mode.action.damageExpr(actor))} damage</div>` : `<div class="tt-bad">${esc(ok)}</div>`;
      } else if (d.kind === "siege") {
        const tp = Arena.Siege.TYPES[d.type];
        html += `<div class="tt-odds">${esc(tp.text)}${app.phase === "battle" && actor && !app.mode ? ` ${Arena.Siege.crewCheck(app.battle, actor, d) === true ? "Click to crew or fire it." : "Stand next to it to crew it."}` : ""}</div>`;
      } else if (app.phase === "battle" && actor && !app.mode && !d.open) html += `<div class="tt-odds">${O.reaches(app.battle, actor, d) ? (d.kind === "portcullis" ? "Click to raise or lift it" : "Click to open, unlock or force it") : "Move next to it first"}. Attack it to break it.</div>`;
    } else if (t && !(t.dead && hc && actor && app.canInteract() && !app.mode)) {
      const conds = [...new Set(t.effects.map(e => { const d = Arena.Effects.def(e.key); return d.label?.(e) || d.name; }))];
      html = t.dead ? bodyLine(app, hc) : `<div class="tt-name">${esc(t.name)}</div>
        <div class="tt-stats">HP ${Arena.HpView.short(t)} · AC ${R.ac(t)}${t.z > 0 ? ` · ${t.z} ft up` : ""}${conds.length ? " · " + esc(conds.join(", ")) : ""}</div>`;
      if (app.mode && actor) html += targetingLine(app, actor, app.mode.action, t);
    } else if (hc && actor && app.canInteract() && !app.mode) {

      if (t) html = bodyLine(app, hc);

      const map = moveMap(app, actor);
      const z = map.floorZ(hc.x, hc.y, app.moveHeight(actor));
      if (map.canStop(hc.x, hc.y, z) && (hc.x !== actor.x || hc.y !== actor.y || z !== actor.z)) {
        const path = map.pathTo(hc.x, hc.y, z);
        const provokers = provokersAlong(app.battle, actor, path);
        const climb = z > (actor.z || 0) ? `, up to ${z} ft` : z < (actor.z || 0) ? (z ? `, down to ${z} ft` : ", landing") : "";
        const opens = app.grid.doors?.size && path.some(s => G.footprint(s.x, s.y, actor.size).some(k => app.grid.isClosedDoor(k.x, k.y)));
        html += `<div class="tt-name">Move ${path[path.length - 1].cost} ft${climb}${opens ? ", opening the door" : ""}</div>` +
          (provokers.length ? `<div class="tt-bad">Provokes an opportunity attack from ${esc(provokers.map(p => p.name).join(", "))}</div>` : "");
      }
    }
    tooltipEl.innerHTML = html;
    tooltipEl.hidden = !html;
  }

  function bodyLine(app, hc) {
    return app.battle.bodiesAt(hc.x, hc.y).map(b => `<div class="tt-name">${esc(b.name)}'s body</div><div class="tt-stats">${esc(Arena.Bodies.describe(app.battle, b))}</div>`).join("");
  }

  function provokersAlong(battle, c, path) {
    c = battle.mover(c);
    if (c.turn?.disengaged) return [];
    const result = new Set();
    let pos = { x: c.x, y: c.y, z: c.z, size: c.size };
    for (const step of path) {
      const next = { x: step.x, y: step.y, z: step.z, size: c.size };
      for (const e of battle.enemiesOf(c)) {
        if (R.isActive(e) && R.canReact(e) && battle.distance(e, pos) <= battle.reachOf(e) && battle.distance(e, next) > battle.reachOf(e)) result.add(e);
      }
      pos = next;
    }
    return [...result];
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  let fxLayer = null;
  const floatsAt = new Map();

  function centre(c) { const m = G.center(c); return { x: m.x * cellPx, y: m.y * cellPx }; }

  function fx(app, ev) {
    if (!boardEl || app.phase !== "battle" || matchMedia("(prefers-reduced-motion: reduce)").matches && ev.type === "attack") return;
    if (!fxLayer || !fxLayer.isConnected) {
      fxLayer = document.createElement("div");
      fxLayer.className = "fx-layer";
      boardEl.appendChild(fxLayer);
    }
    const dur = Math.max(450, 1100 / Math.max(1, app.speed || 1));
    if (ev.type === "attack") {
      const a = centre(ev.attacker), t = centre(ev.target);
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("class", `fx-line ${ev.crit ? "crit" : ev.hit ? "hit" : "miss"}`);
      svg.setAttribute("width", boardEl.offsetWidth); svg.setAttribute("height", boardEl.offsetHeight);
      const line = document.createElementNS(SVGNS, "line");

      const dx = t.x - a.x, dy = t.y - a.y, len = Math.hypot(dx, dy) || 1;
      const ra = tokenSpan(ev.attacker) * cellPx * .45, rt = tokenSpan(ev.target) * cellPx * .45;
      line.setAttribute("x1", a.x + dx / len * ra); line.setAttribute("y1", a.y + dy / len * ra);
      line.setAttribute("x2", t.x - dx / len * rt); line.setAttribute("y2", t.y - dy / len * rt);
      line.style.setProperty("--len", Math.max(1, len - ra - rt));
      svg.appendChild(line);
      svg.style.animationDuration = dur + "ms";
      fxLayer.appendChild(svg);
      setTimeout(() => svg.remove(), dur);
      if (!ev.hit) float(ev.target, "Miss", "miss", dur);
      if (ev.crit) float(ev.target, "Critical!", "crit", dur);
    } else if (ev.type === "damage") {
      float(ev.target, `−${ev.amount}`, ev.crit ? "dmg big" : "dmg", dur);
      const el = tokenEls.get(ev.target.id);
      if (el) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); setTimeout(() => el.classList.remove("shake"), 400); }
    } else if (ev.type === "heal") {
      float(ev.target, `+${ev.amount}${ev.temp ? " temp" : ""}`, "heal", dur);
    } else if (ev.type === "save") {
      float(ev.creature, ev.success ? "Saved" : "Failed", ev.success ? "save-ok" : "save-fail", dur);
    }
  }

  function float(c, text, kind, dur) {
    if (!c) return;
    const now = performance.now(), prev = floatsAt.get(c.id);
    const stack = prev && now - prev.t < 500 ? prev.n + 1 : 0;
    floatsAt.set(c.id, { t: now, n: stack });
    const p = centre(c);
    const el = document.createElement("div");
    el.className = "fx-float " + kind;
    el.textContent = text;
    el.style.left = p.x + "px";
    el.style.top = (p.y - tokenSpan(c) * cellPx * .35 - stack * Math.max(14, cellPx * .32)) + "px";
    el.style.animationDuration = (dur * 1.3) + "ms";
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), dur * 1.3);
  }

  Arena.Board = { init, render, initials, provokersAlong, fx, artUrl, framedArt, swatch, hiddenFromPlayer };
})();
