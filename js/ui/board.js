(function () {
  "use strict";
  const R = Arena.Rules, G = Arena.Geometry;

  let boardEl, scrollEl, wrapEl, tooltipEl, canvas, ctx;
  const tokenEls = new Map();
  let cellPx = 40;
  let painting = false;
  let lastTurnId = null;
  const MIN_CELL = 4, MAX_CELL = 96;

  const ISO_K = 0.72;
  const ISO_FT = 0.17;
  const VIEW_KEY = "arena.view";
  const view3 = (() => { try { return { iso: false, rot: 0, walls: "tall", ...JSON.parse(localStorage.getItem(VIEW_KEY) || "{}") }; } catch (e) { return { iso: false, rot: 0, walls: "tall" }; } })();
  const saveView = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(view3)); } catch (e) {   } };
  let iso = null;

  const isoFor = g => view3.iso && !g.hex;

  function rotFwd(x, y) {
    const { W, H, rot } = iso;
    return rot === 1 ? [H - y, x] : rot === 2 ? [W - x, H - y] : rot === 3 ? [y, W - x] : [x, y];
  }
  function rotBack(u, v) {
    const { W, H, rot } = iso;
    return rot === 1 ? [v, H - u] : rot === 2 ? [W - u, H - v] : rot === 3 ? [W - v, u] : [u, v];
  }

  function isoPt(u, v, ft = 0) {
    const s = iso.S * iso.k;
    return { x: (u - v + iso.RH) * s, y: (u + v) * s / 2 + iso.top - ft * ISO_FT * s };
  }

  function toPx(x, y, ft = 0) {
    if (!iso) return { x: x * cellPx, y: y * cellPx };
    const [u, v] = rotFwd(x, y);
    return isoPt(u, v, ft);
  }

  function fromPx(px, py) {
    if (!iso) return { x: px / cellPx, y: py / cellPx };
    const s = iso.S * iso.k, d = px / s - iso.RH, t = (py - iso.top) * 2 / s;
    const [x, y] = rotBack((t + d) / 2, (t - d) / 2);
    return { x, y };
  }

  function ground() {
    const { W, H, S, k, rot, RH, top } = iso;
    const R = [[1, 0, 0, 1, 0, 0], [0, 1, -1, 0, H * S, 0], [-1, 0, 0, -1, W * S, H * S], [0, -1, 1, 0, 0, W * S]][rot];
    return new DOMMatrix([k, k / 2, -k, k / 2, RH * S * k, top]).multiply(new DOMMatrix(R));
  }

  function standFt(g, x, y) {
    if (!g.inBounds(x, y)) return 0;
    const t = g.get(x, y), low = view3.walls === "low";
    if (t === "wall") {

      let top = 0;
      if (g.floorFt && !TREES.has(Arena.TileArt?.lookAt(g, x, y))) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.inBounds(x + dx, y + dy)) top = Math.max(top, g.floorFt(x + dx, y + dy) || 0);
      return low ? top + 2.5 : Math.max(10, top + 5);
    }
    if (t === "low") return (g.floorFt?.(x, y) || 0) + (low ? 1.5 : 3);
    return g.floorFt?.(x, y) || 0;
  }

  const tokenPx = c => tokenSpan(c) * cellPx * (iso ? iso.k * 1.25 : 1);

  function tokenMid(c, at = c) {
    const m = G.center({ ...c, x: at.x, y: at.y, size: at.size ?? c.size });
    if (!iso) return toPx(m.x, m.y);
    const p = toPx(m.x, m.y, c.z || 0);
    return { x: p.x, y: p.y - tokenPx(c) * 0.42 };
  }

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
    const p = fromPx(e.clientX - rect.left, e.clientY - rect.top);
    const { x, y } = iso ? { x: Math.floor(p.x), y: Math.floor(p.y) } : G.cellAt(p.x, p.y);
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
      const v = e.target.closest("[data-view]");
      if (v) {
        const what = v.dataset.view;
        if (what === "iso") view3.iso = !view3.iso;
        if (what === "turn") view3.rot = (view3.rot + 1) % 4;
        if (what === "walls") view3.walls = view3.walls === "low" ? "tall" : "low";
        saveView();

        const sr = scrollEl.getBoundingClientRect(), br = boardEl.getBoundingClientRect();
        const mid = fromPx(sr.left + sr.width / 2 - br.left, sr.top + sr.height / 2 - br.top);
        layout(app);
        const p = toPx(mid.x, mid.y), br2 = boardEl.getBoundingClientRect();
        scrollEl.scrollLeft += br2.left + p.x - (sr.left + sr.width / 2);
        scrollEl.scrollTop += br2.top + p.y - (sr.top + sr.height / 2);
        app.render();
        return;
      }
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
        const gp = fromPx(m.clientX - br.left, m.clientY - br.top);
        pinch = { dist: dist(), px: cellPx, gx: gp.x, gy: gp.y, sl: scrollEl.scrollLeft, st: scrollEl.scrollTop, mx: m.clientX, my: m.clientY };
      }
    });
    boardEl.addEventListener("pointermove", e => {
      if (e.pointerType !== "touch" || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {

        const m = mid();
        const next = Math.max(MIN_CELL, Math.min(MAX_CELL, Math.round(pinch.px * dist() / pinch.dist)));
        if (next !== cellPx) { app.zoom = next; layout(app); }
        const br = boardEl.getBoundingClientRect(), p = toPx(pinch.gx, pinch.gy);
        scrollEl.scrollLeft += br.left + p.x - m.clientX;
        scrollEl.scrollTop += br.top + p.y - m.clientY;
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
    if (isoFor(g)) {
      const n = g.width + g.height;
      return Math.max(MIN_CELL, Math.min(64, Math.floor(Math.min(availW / (n * ISO_K), availH / (n * ISO_K / 2 + 12 * ISO_FT * ISO_K)))));
    }
    return Math.max(MIN_CELL, Math.min(64, Math.floor(Math.min(availW / size.w, availH / size.h))));
  }

  function zoomBy(app, factor, e = null) {
    const old = cellPx;
    const next = Math.max(MIN_CELL, Math.min(MAX_CELL, Math.round(old * factor) === old ? old + Math.sign(factor - 1) : Math.round(old * factor)));
    if (next === old) return;
    const sr = scrollEl.getBoundingClientRect(), br = boardEl.getBoundingClientRect();
    const ax = e ? e.clientX : sr.left + sr.width / 2, ay = e ? e.clientY : sr.top + sr.height / 2;
    const gp = fromPx(ax - br.left, ay - br.top);
    app.zoom = next;
    layout(app);
    const br2 = boardEl.getBoundingClientRect(), p = toPx(gp.x, gp.y);
    scrollEl.scrollLeft += br2.left + p.x - ax;
    scrollEl.scrollTop += br2.top + p.y - ay;
    app.render();
  }

  function layout(app) {
    const g = app.grid;
    cellPx = app.zoom ? Math.max(MIN_CELL, Math.min(MAX_CELL, app.zoom)) : fitCell(app);
    iso = null;
    if (isoFor(g)) {
      const rot = view3.rot % 4, W = g.width, H = g.height, odd = rot % 2 === 1;
      iso = { W, H, rot, RW: odd ? H : W, RH: odd ? W : H, S: cellPx, k: ISO_K, top: Math.ceil(12 * ISO_FT * cellPx * ISO_K) };
    }
    boardEl.style.setProperty("--cell", (iso ? cellPx * ISO_K * 1.25 : cellPx) + "px");
    const size = G.boardSize(g);
    if (iso) {
      const n = iso.RW + iso.RH, s = cellPx * ISO_K;
      boardEl.style.width = Math.ceil(n * s) + "px";
      boardEl.style.height = Math.ceil(n * s / 2 + iso.top + s) + "px";
    } else {
      boardEl.style.width = Math.ceil(size.w * cellPx) + "px";
      boardEl.style.height = Math.ceil(size.h * cellPx) + "px";
    }
    boardEl.classList.toggle("iso", !!iso);
    wrapEl.querySelector("[data-view=iso]")?.setAttribute("aria-pressed", String(!!iso));
    const wb = wrapEl.querySelector("[data-view=walls]");
    if (wb) wb.textContent = view3.walls === "low" ? "Low walls" : "Walls";
    wrapEl.classList.toggle("iso", !!iso);
    wrapEl.classList.toggle("hexmap", !!g.hex);
    boardEl.classList.toggle("hex", !!g.hex);
    boardEl.classList.toggle("tiny", cellPx < 18);
  }

  function viewport(app) {
    const g = app.grid;
    const sr = scrollEl.getBoundingClientRect(), br = boardEl.getBoundingClientRect();
    const left = Math.max(0, sr.left - br.left), top = Math.max(0, sr.top - br.top);
    const right = Math.min(br.width, sr.right - br.left), bottom = Math.min(br.height, sr.bottom - br.top);
    const px = { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    if (iso) {

      const cs = [[left, top], [right, top], [left, bottom + 12 * ISO_FT * cellPx * ISO_K], [right, bottom + 12 * ISO_FT * cellPx * ISO_K]].map(([a, b]) => fromPx(a, b));
      const xs = cs.map(c => c.x), ys = cs.map(c => c.y);
      const box = { x0: Math.max(0, Math.floor(Math.min(...xs)) - 1), y0: Math.max(0, Math.floor(Math.min(...ys)) - 1),
        x1: Math.min(g.width - 1, Math.ceil(Math.max(...xs)) + 1), y1: Math.min(g.height - 1, Math.ceil(Math.max(...ys)) + 1) };
      if (box.x0 > box.x1 || box.y0 > box.y1) return { px, x0: 0, y0: 0, x1: -1, y1: -1 };
      return { px, ...box };
    }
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
        eachIn(near(range), (x, y) => { const p = g.get(x, y) === "low" ? O.propAt(g, x, y) : g.looks || g.lights || g.spellObjects?.size ? O.objectAt(g, x, y) : null; if (p && p.kind !== "door" && p.kind !== "portcullis" && p.kind !== "siege" && !app.battle.creatureAt(x, y) && O.validStrike(app.battle, c, m.action, p) === true) add(x, y, REACH); });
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

    const D = new DOMMatrix([dpr, 0, 0, dpr, -px.left * dpr, -px.top * dpr]);
    ctx.setTransform(iso ? D.multiply(ground()) : D);

    const fpx = iso ? { left: view.x0 * cellPx, top: view.y0 * cellPx, width: (view.x1 - view.x0 + 1) * cellPx, height: (view.y1 - view.y0 + 1) * cellPx } : px;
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
      ctx.fillRect(fpx.left, fpx.top, fpx.width, fpx.height);
      drawPicture(g, fpx, S);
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
        if (iso && isThinWall(g, x, y)) {

          const nb = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([dx, dy]) => [x + dx, y + dy]).find(([nx, ny]) => g.inBounds(nx, ny) && g.get(nx, ny) === "floor");
          if (themed && nb) Arena.TileArt.drawCell(ctx, g, nb[0], nb[1], S, dpr, x * S, y * S);
          continue;
        }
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
    if (themed && iso) {

      if (S >= 10) for (const p of standPieces(g).flat) {
        if (p.x + p.w < view.x0 - 1 || p.x > view.x1 + 1 || p.y + p.h < view.y0 - 1 || p.y > view.y1 + 1) continue;
        Arena.TileArt.drawPiece(ctx, p, p.x * S, p.y * S, S);
      }
    } else if (themed) Arena.TileArt.drawPieces(ctx, g, view, S, (x, y) => ({ x: x * S, y: y * S }));
    if (!iso) drawDoors(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));

    if (lines) {
      ctx.fillStyle = col.line;
      for (let x = view.x0; x <= view.x1; x++) ctx.fillRect(x * S + S - 1, view.y0 * S, 1, (view.y1 - view.y0 + 1) * S);
      for (let y = view.y0; y <= view.y1; y++) ctx.fillRect(view.x0 * S, y * S + S - 1, (view.x1 - view.x0 + 1) * S, 1);
    }

    if (!iso) drawSiege(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));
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
    if (iso) drawIso(app, view, D, col, themed, dpr);
  }

  const TREES = new Set(["tree", "dead-tree", "bush"]);

  const SHAPED = new Set(["tower", "tree", "dead-tree", "bush", "stump", "barrel", "crate", "well", "fountain", "table", "chair", "log", "stall"]);

  const LEAF = { tree: ["#9fb965", "#6e8c42", "#4a662e", "#2e4220"], bush: ["#a3b86a", "#728a45", "#506733", "#334726"] };

  const THIN = new Set(["fence", "crumbled", "merlons", "brick"]);
  function isThinWall(g, x, y) {
    if (g.get(x, y) !== "low") return false;
    const look = Arena.TileArt && (g.theme || "plain") !== "plain" ? Arena.TileArt.lookAt(g, x, y) : null;
    return !look || THIN.has(look);
  }

  function shade(hex, f) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16), c = k => Math.max(0, Math.min(255, Math.round(((n >> k) & 255) * f)));
    return `rgb(${c(16)},${c(8)},${c(0)})`;
  }
  let pieceIdx = { list: null, walls: "", map: new Map(), flat: [] };
  function standPieces(g) {
    const list = Arena.TileArt.pieces(g);
    if (pieceIdx.list === list && pieceIdx.walls === view3.walls) return pieceIdx;
    const map = new Map(), flat = [];
    for (const p of list) {
      let up = false;
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (standFt(g, x, y) > 0) { map.set(y * g.width + x, p); up = true; }
      if (!up) flat.push(p);
    }
    return (pieceIdx = { list, walls: view3.walls, map, flat });
  }

  function drawIso(app, view, D, col, themed, dpr) {
    const g = app.grid, S = iso.S, G0 = ground(), s = S * iso.k;
    if (view.x1 < view.x0) return;

    ctx.setTransform(D.multiply(G0));
    for (const c of app.creatures()) {
      if (c.dead || hiddenFromPlayer(app, c)) continue;
      const m = G.center(c);
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.beginPath(); ctx.arc(m.x * S, m.y * S, tokenSpan(c) * S * (c.z > 0 ? 0.3 : 0.42), 0, Math.PI * 2); ctx.fill();
    }

    const looks = [];
    if (app.hoverCell) looks.push(app.hoverCell);
    for (const c of app.creatures()) if (!c.dead && !hiddenFromPlayer(app, c)) for (const f of G.footprint(c.x, c.y, c.size)) looks.push(f);
    const reach = Math.ceil((view3.walls === "low" ? 2.5 : 10) * ISO_FT * 2);
    const clear = new Set();
    for (const f of looks) {
      const [u, v] = rotFwd(f.x + 0.5, f.y + 0.5);
      for (let i = 0; i <= reach; i++) for (let j = 0; j <= reach; j++) {
        if (!(i + j) || Math.abs(i - j) > 1 || i + j > reach) continue;
        const [x, y] = rotBack(u + i, v + j).map(Math.floor);
        clear.add(y * g.width + x);
      }
    }

    const SP = themed && S >= 10 ? standPieces(g) : null;
    const depthOf = (x, y) => { const [u, v] = rotFwd(x, y); return u + v; };
    const items = [], seenPc = new Set();
    const cellsSee = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (clear.has(y * g.width + x)) return true; return false; };
    for (let y = view.y0; y <= view.y1; y++) for (let x = view.x0; x <= view.x1; x++) {
      const pc = SP?.map.get(y * g.width + x);
      if (pc && SHAPED.has(pc.kind)) {
        if (!seenPc.has(pc)) { seenPc.add(pc); items.push({ d: depthOf(pc.x + pc.w / 2, pc.y + pc.h / 2), see: cellsSee(pc.x, pc.y, pc.w, pc.h), draw: () => shapedPiece(pc) }); }
        continue;
      }
      if (!pc && isThinWall(g, x, y)) { items.push({ d: depthOf(x + 0.5, y + 0.5), see: clear.has(y * g.width + x), draw: () => thinWall(x, y) }); continue; }
      const h = standFt(g, x, y);
      if (h > 0) items.push({ d: depthOf(x + 0.5, y + 0.5), see: clear.has(y * g.width + x), draw: () => block(x, y, h, 0, pc) });
    }
    if (g.doors?.size) for (const dr of g.doors.values()) {
      if (dr.x < view.x0 || dr.x > view.x1 || dr.y < view.y0 || dr.y > view.y1) continue;
      items.push({ d: depthOf(dr.x + 0.5, dr.y + 0.5), see: clear.has(dr.y * g.width + dr.x), draw: () => door(dr) });
    }
    if (g.siege?.length) for (const w of g.siege) {
      if (w.x + w.size - 1 < view.x0 - 1 || w.x > view.x1 + 1 || w.y + w.size - 1 < view.y0 - 1 || w.y > view.y1 + 1) continue;
      items.push({ d: depthOf(w.x + w.size / 2, w.y + w.size / 2), see: cellsSee(w.x, w.y, w.size, w.size), draw: () => siege(w) });
    }
    items.sort((p, q) => p.d - q.d);

    const hAt = (u, v) => { const [x, y] = rotBack(u + 0.5, v + 0.5).map(Math.floor); return standFt(g, x, y); };
    const art = (x, y) => {
      if (themed && S >= 10 && Arena.TileArt.drawCell(ctx, g, x, y, S, dpr, 0, 0) !== false) return;
      ctx.fillStyle = col.wall; ctx.fillRect(0, 0, S, S);
    };
    const lift = ft => D.multiply(new DOMMatrix([1, 0, 0, 1, 0, -ft * ISO_FT * s])).multiply(G0);

    const onto = (p0, p1, p2) => ctx.setTransform(D.multiply(new DOMMatrix([(p1.x - p0.x) / S, (p1.y - p0.y) / S, (p2.x - p0.x) / S, (p2.y - p0.y) / S, p0.x, p0.y])));

    function block(x, y, h, zb = 0, pc = null, from = null) {
      const [u, v] = rotFwd(x + 0.5, y + 0.5).map(Math.floor), [ax, ay] = from || [x, y];
      const up = (a, b) => isoPt(a, b, h), dn = (a, b) => isoPt(a, b, zb);

      const stone = themed && (Arena.TileArt.lookAt(g, ax, ay) === "battlement" || (g.floorFt?.(x, y) || 0) > 0);
      const sideArt = () => {
        if (!stone) return art(ax, ay);
        ctx.fillStyle = "#9a958c"; ctx.fillRect(0, 0, S, S);
        ctx.fillStyle = "rgba(40,36,30,.22)";
        const rows = Math.max(1, Math.round((h - zb) / 2.5));
        for (let i = 1; i < rows; i++) ctx.fillRect(0, i * S / rows - 0.5, S, 1);
        for (let i = 0; i < rows; i++) ctx.fillRect(((i % 2) * 0.5 + 0.25) * S, i * S / rows, 1, S / rows);
      };
      if (hAt(u + 1, v) < h) { onto(up(u + 1, v), up(u + 1, v + 1), dn(u + 1, v)); sideArt(); ctx.fillStyle = "rgba(10,8,20,.3)"; ctx.fillRect(0, 0, S, S); }
      if (hAt(u, v + 1) < h) { onto(up(u, v + 1), up(u + 1, v + 1), dn(u, v + 1)); sideArt(); ctx.fillStyle = "rgba(10,8,20,.5)"; ctx.fillRect(0, 0, S, S); }
      ctx.setTransform(lift(h));
      ctx.save(); ctx.translate(x * S, y * S); art(ax, ay);
      if (pc) { ctx.beginPath(); ctx.rect(0, 0, S, S); ctx.clip(); Arena.TileArt.drawPiece(ctx, pc, (pc.x - x) * S, (pc.y - y) * S, S); }
      ctx.restore();
      ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 1 / iso.k;
      ctx.strokeRect(x * S, y * S, S, S);
    }

    function box(x0, y0, x1, y1, zb, zt, colour, top = null) {
      const [ua, va] = rotFwd(x0, y0), [ub, vb] = rotFwd(x1, y1);
      const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), v0 = Math.min(va, vb), v1 = Math.max(va, vb);
      const P = (u, v, z) => isoPt(u, v, z);
      ctx.setTransform(D);
      ctx.strokeStyle = "rgba(20,14,8,.45)"; ctx.lineWidth = Math.max(0.5, s / 60); ctx.lineJoin = "round";
      poly([P(u1, v0, zb), P(u1, v1, zb), P(u1, v1, zt), P(u1, v0, zt)], shade(colour, 0.78));
      poly([P(u0, v1, zb), P(u1, v1, zb), P(u1, v1, zt), P(u0, v1, zt)], shade(colour, 0.6));
      poly([P(u0, v0, zt), P(u1, v0, zt), P(u1, v1, zt), P(u0, v1, zt)], top || shade(colour, 1.08));
    }
    function poly(pts, fill) {
      ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill(); ctx.stroke();
    }

    function boxes(list) {
      list.sort((p, q) => depthOf((p[0] + p[2]) / 2, (p[1] + p[3]) / 2) - depthOf((q[0] + q[2]) / 2, (q[1] + q[3]) / 2) || p[4] - q[4]);
      for (const b of list) box(...b);
    }

    function drum(cx, cy, r, zb, zt, colour, topFill = null) {
      const [cu, cv] = rotFwd(cx, cy), a = isoPt(cu, cv, zb), b = isoPt(cu, cv, zt);
      const rx = r * s * Math.SQRT2, ry = rx / 2;
      ctx.setTransform(D);
      const grad = ctx.createLinearGradient(a.x - rx, 0, a.x + rx, 0);
      grad.addColorStop(0, shade(colour, 1.1)); grad.addColorStop(0.45, colour); grad.addColorStop(1, shade(colour, 0.62));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.moveTo(b.x - rx, b.y); ctx.lineTo(a.x - rx, a.y);
      ctx.ellipse(a.x, a.y, rx, ry, 0, Math.PI, 0, true); ctx.lineTo(b.x + rx, b.y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(20,14,8,.35)"; ctx.lineWidth = Math.max(0.5, s / 60); ctx.stroke();
      if (topFill) { ctx.fillStyle = topFill; ctx.beginPath(); ctx.ellipse(b.x, b.y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      return { a, b, rx, ry };
    }

    function crown(cx, cy, z, r, seed, leaf) {
      const [cu, cv] = rotFwd(cx, cy), c = isoPt(cu, cv, z), R = r * s * 1.35;
      const rnd = k => { const t = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return t - Math.floor(t); };
      ctx.setTransform(D);
      const N = 18, pts = [];
      for (let k = 0; k < N; k++) {
        const ang = (k + rnd(k) * 0.4) / N * Math.PI * 2, lump = 0.8 + 0.2 * rnd(k + 40), sn = Math.sin(ang);
        pts.push([c.x + Math.cos(ang) * R * lump, c.y + sn * R * 0.82 * lump * (sn > 0 ? 0.75 : 1)]);
      }
      const outline = () => {
        ctx.beginPath(); ctx.moveTo((pts[0][0] + pts[N - 1][0]) / 2, (pts[0][1] + pts[N - 1][1]) / 2);
        for (let k = 0; k < N; k++) {
          const p = pts[k], q = pts[(k + 1) % N], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;

          ctx.quadraticCurveTo(p[0] + (p[0] - c.x) * 0.12, p[1] + (p[1] - c.y) * 0.12, mx, my);
        }
        ctx.closePath();
      };
      outline(); ctx.fillStyle = leaf[1]; ctx.fill();
      ctx.save(); outline(); ctx.clip();
      ctx.globalAlpha *= 0.6; ctx.fillStyle = leaf[2];
      ctx.beginPath(); ctx.ellipse(c.x + R * 0.38, c.y + R * 0.42, R * 0.95, R * 0.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha /= 0.6;

      const T = Math.max(14, Math.round(30 * r));
      for (let k = 0; k < T; k++) {
        const ang = rnd(k + 100) * Math.PI * 2, d = Math.sqrt(rnd(k + 200)) * 0.95;
        const x = c.x + Math.cos(ang) * R * d, y = c.y + Math.sin(ang) * R * 0.75 * d, t = R * (0.09 + rnd(k + 300) * 0.07);
        const light = -(Math.cos(ang) + Math.sin(ang)) * d;
        ctx.fillStyle = light > 0.35 ? leaf[0] : light < -0.35 ? leaf[2] : leaf[1];
        ctx.beginPath();
        for (let j = 0; j < 3; j++) { const ox = (j - 1) * t * 0.75, oy = (j === 1 ? -t * 0.45 : 0); ctx.moveTo(x + ox + t * 0.6, y + oy); ctx.ellipse(x + ox, y + oy, t * 0.6, t * 0.45, -0.4, 0, Math.PI * 2); }
        ctx.fill();
      }

      ctx.fillStyle = leaf[3];
      for (let k = 0; k < 3 + Math.round(r * 2); k++) {
        const ang = rnd(k + 500) * Math.PI * 2, d = 0.25 + rnd(k + 600) * 0.5;
        ctx.globalAlpha *= 0.55;
        ctx.beginPath(); ctx.ellipse(c.x + Math.cos(ang) * R * d, c.y + Math.sin(ang) * R * 0.6 * d, R * 0.07, R * 0.045, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha /= 0.55;
      }
      ctx.restore();
      outline(); ctx.strokeStyle = leaf[3]; ctx.lineWidth = Math.max(0.6, s / 50); ctx.stroke();
    }
    function trunk(cx, cy, z0, z1, w) {
      const [cu, cv] = rotFwd(cx, cy), a = isoPt(cu, cv, z0), b = isoPt(cu, cv, z1), W = s * w;
      ctx.setTransform(D);
      const gr = ctx.createLinearGradient(a.x - W / 2, 0, a.x + W / 2, 0);
      gr.addColorStop(0, "#7a5636"); gr.addColorStop(1, "#3e2a1a");
      ctx.fillStyle = gr;

      ctx.beginPath(); ctx.moveTo(a.x - W * 0.8, a.y); ctx.quadraticCurveTo(a.x - W / 2, a.y - W * 0.6, a.x - W / 2.4, a.y - W * 1.2);
      ctx.lineTo(b.x - W / 3.2, b.y); ctx.lineTo(b.x + W / 3.2, b.y); ctx.lineTo(a.x + W / 2.4, a.y - W * 1.2);
      ctx.quadraticCurveTo(a.x + W / 2, a.y - W * 0.6, a.x + W * 0.8, a.y); ctx.closePath(); ctx.fill();
      return { a, b };
    }
    function groundShadow(cx, cy, z, r) {
      const [cu, cv] = rotFwd(cx, cy), a = isoPt(cu, cv, z);
      ctx.setTransform(D); ctx.fillStyle = "rgba(0,0,0,.2)";
      ctx.beginPath(); ctx.ellipse(a.x, a.y, r * s * Math.SQRT2, r * s * Math.SQRT2 / 2, 0, 0, Math.PI * 2); ctx.fill();
    }

    const P3 = (x, y, z) => { const [u, v] = rotFwd(x, y); return isoPt(u, v, z); };
    function line3(a, b, width, colour) {
      const p = P3(...a), q = P3(...b);
      ctx.setTransform(D); ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1, s * width); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }

    function face(pts, fill) { ctx.setTransform(D); ctx.strokeStyle = "rgba(20,14,8,.45)"; ctx.lineWidth = Math.max(0.5, s / 60); poly(pts.map(p => P3(...p)), fill); }

    function siege(w) {
      const Sg = Arena.Siege, hs = w.size / 2, cx = w.x + hs, cy = w.y + hs, base = g.floorFt?.(w.x, w.y) || 0;

      const f = { n: [0, 1], e: [-1, 0], s: [0, -1], w: [1, 0] }[w.facing] || [0, 1], r = [-f[1], f[0]];
      const L = (a, b, z = 0) => [cx + r[0] * a + f[0] * b, cy + r[1] * a + f[1] * b, base + z];
      const lbox = (a0, a1, b0, b1, zb, zt, colour, top) => { const p = L(a0, b0), q = L(a1, b1); return [p[0], p[1], q[0], q[1], base + zb, base + zt, colour, top]; };
      const wood = "#a87a4a", dark = "#5c3c20", iron = "#4b5560", list = [];
      const wheels = (a, b, rad) => { for (const sa of [-1, 1]) for (const sb of [-1, 1]) list.push(lbox(sa * a - 0.06, sa * a + 0.06, sb * b - rad, sb * b + rad, 0, rad * 4.5, "#3a2a1c")); };
      const ready = Sg?.ready ? Sg.ready(w) : false;
      switch (w.type) {
        case "ballista": {
          wheels(0.62, 0.45, 0.2);
          list.push(lbox(-0.5, 0.5, -0.7, 0.7, 0.5, 1.3, wood), lbox(-0.07, 0.07, -0.85, 0.6, 1.3, 1.75, dark));
          boxes(list);

          const bow = [L(-0.8, -0.35, 2), L(-0.42, -0.68, 2), L(0, -0.78, 2), L(0.42, -0.68, 2), L(0.8, -0.35, 2)];
          for (let i = 0; i < bow.length - 1; i++) line3(bow[i], bow[i + 1], 0.06, "#3b2a1a");
          const nock = L(0, ready ? 0.35 : -0.55, 1.85);
          line3(bow[0], nock, 0.015, "#d8d0bc"); line3(bow[4], nock, 0.015, "#d8d0bc");
          if (w.prep >= 1) line3(L(0, 0.3, 1.85), L(0, -1.0, 1.85), 0.03, "#c9c1ad");
          return;
        }
        case "cannon":
          wheels(0.5, 0.35, 0.3);
          list.push(lbox(-0.35, 0.35, -0.5, 0.8, 0.8, 1.4, wood), lbox(-0.2, 0.2, -0.95, 0.55, 1.4, 2.2, "#2f353c"));
          return boxes(list);
        case "lightning": {
          boxes([lbox(-0.3, 0.3, -0.3, 0.3, 0, 1.2, iron)]);
          const [x, y] = L(0, 0); drum(x, y, 0.15, base + 1.2, base + 2.8, "#b87333", "#d4955a");
          return void drum(x, y, 0.1, base + 2.8, base + 3.3, "#6fb4e8", "#a8d8ff");
        }
        case "mangonel": case "keg": {
          wheels(0.62, 0.5, 0.2);
          list.push(lbox(-0.55, 0.55, -0.75, 0.75, 0.5, 1.2, wood));
          for (const sa of [-0.42, 0.42]) list.push(lbox(sa - 0.06, sa + 0.06, -0.2, -0.08, 1.2, 4.2, dark));
          list.push(lbox(-0.48, 0.48, -0.2, -0.08, 4, 4.4, dark));
          boxes(list);

          const pivot = L(0, 0.35, 1.5), tip = ready ? L(0, 0.95, 1.4) : L(0, -0.25, 4.2);
          line3(pivot, tip, 0.08, "#6e4a2a");
          const [x, y, z] = tip;
          if (w.type === "keg" && w.prep >= 1) drum(x, y, 0.13, z, z + 0.9, "#7d5330", "#9b7048");
          else drum(x, y, 0.14, z - 0.2, z + 0.3, "#5c3c20", w.prep >= 1 ? "#8d8a84" : "#3a2a1c");
          return;
        }
        case "trebuchet": {
          for (const sa of [-0.75, 0.75]) list.push(lbox(sa - 0.12, sa + 0.12, -1.35, 1.35, 0, 0.6, dark));
          for (const sb of [-1.1, 1.1]) list.push(lbox(-0.85, 0.85, sb - 0.1, sb + 0.1, 0, 0.5, dark));
          boxes(list);
          for (const sa of [-0.75, 0.75]) { line3(L(sa, -0.95, 0.6), L(sa, 0, 9), 0.12, "#6e4a2a"); line3(L(sa, 0.95, 0.6), L(sa, 0, 9), 0.12, "#6e4a2a"); }
          line3(L(-0.85, 0, 9), L(0.85, 0, 9), 0.08, "#3a2a1c");

          const pivot = L(0, 0, 9), tip = ready ? L(0, 1.4, 1.2) : L(0, -1.25, 16), cw = ready ? L(0, -0.55, 12.5) : L(0, 0.5, 5.8);
          line3(cw, tip, 0.1, "#6e4a2a");
          boxes([[cw[0] - 0.3, cw[1] - 0.3, cw[0] + 0.3, cw[1] + 0.3, cw[2] - 1.6, cw[2] + 0.4, "#5a5550"]]);
          if (w.prep >= 1) drum(tip[0], tip[1], 0.12, tip[2] - 0.2, tip[2] + 0.4, "#8d8a84", "#a29d93");
          return void pivot;
        }
        case "ram": {
          wheels(0.6, 0.55, 0.22);
          list.push(lbox(-0.55, 0.55, -0.8, 0.8, 0.5, 0.8, wood));
          for (const sa of [-0.55, 0.55]) for (const sb of [-0.75, 0.75]) list.push(lbox(sa - 0.05, sa + 0.05, sb - 0.05, sb + 0.05, 0.8, 3.6, dark));
          list.push(lbox(-0.12, 0.12, -1.05, 0.6, 2.2, 2.6, "#6e4a2a"), lbox(-0.17, 0.17, -1.18, -0.98, 2.05, 2.75, iron));
          boxes(list);

          const roof = "#7a5a3a", slopes = [[-1, shade(roof, 0.75)], [1, roof]].map(([k, colour]) => ({ k, colour, d: depthOf(...L(k * 0.3, 0)) }));
          slopes.sort((p, q) => p.d - q.d);
          for (const { k, colour } of slopes) face([L(k * 0.65, -0.88, 3.5), L(0, -0.88, 5.4), L(0, 0.88, 5.4), L(k * 0.65, 0.88, 3.5)], colour);
          return;
        }
        case "cauldron": {
          for (const sa of [-0.6, 0.6]) list.push(lbox(sa - 0.06, sa + 0.06, -0.06, 0.06, 0, 6, dark));
          list.push(lbox(-0.66, 0.66, -0.05, 0.05, 6, 6.35, dark));
          boxes(list);
          const [x, y] = L(0, 0);
          line3(L(-0.2, 0, 4), L(0, 0, 6), 0.015, "#3c3d40"); line3(L(0.2, 0, 4), L(0, 0, 6), 0.015, "#3c3d40");
          return void drum(x, y, 0.35, base + 2.6, base + 4, "#2f2f33", w.prep > 0 ? "#d2662a" : "#1b1b1e");
        }
        default:
          return boxes([lbox(-hs * 0.8, hs * 0.8, -hs * 0.8, hs * 0.8, 0, 2, wood)]);
      }
    }

    function shapedPiece(pc) {
      const cx = pc.x + pc.w / 2, cy = pc.y + pc.h / 2, base = g.floorFt?.(pc.x, pc.y) || 0, low = view3.walls === "low";
      const big = pc.w >= 2, seed = pc.x * 31 + pc.y * 17 + (pc.v || 0);
      switch (pc.kind) {
        case "tower": {
          let th = 0;
          for (let ty = pc.y; ty < pc.y + pc.h; ty++) for (let tx = pc.x; tx < pc.x + pc.w; tx++) th = Math.max(th, standFt(g, tx, ty));
          const d = drum(cx, cy, Math.min(pc.w, pc.h) / 2 * 0.96, 0, th, "#8a857c");
          ctx.strokeStyle = "rgba(40,36,30,.25)"; ctx.lineWidth = 1;
          for (let f = 5; f < th; f += 5) { ctx.beginPath(); ctx.ellipse(d.a.x, d.a.y - (d.a.y - d.b.y) * f / th, d.rx, d.ry, 0, 0, Math.PI); ctx.stroke(); }
          ctx.setTransform(lift(th));
          return Arena.TileArt.drawPiece(ctx, pc, pc.x * S, pc.y * S, S);
        }
        case "tree": {
          const top = low ? 6 : big ? 22 : 16;
          groundShadow(cx, cy, base, big ? 0.9 : 0.5);
          const t = trunk(cx, cy, base, base + top * 0.62, big ? 0.3 : 0.2);

          ctx.strokeStyle = "#4a3424"; ctx.lineCap = "round"; ctx.lineWidth = Math.max(1, s * (big ? 0.07 : 0.05));
          for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(t.b.x, t.b.y + s * 0.3); ctx.quadraticCurveTo(t.b.x + k * s * 0.25, t.b.y, t.b.x + k * s * (big ? 0.55 : 0.35), t.b.y - s * 0.25); ctx.stroke(); }
          return crown(cx, cy, base + top * 0.72, big ? 1.2 : 0.68, seed, LEAF.tree);
        }
        case "bush":
          groundShadow(cx, cy, base, big ? 0.8 : 0.4);
          return crown(cx, cy, base + (big ? 2.2 : 1.3), big ? 0.8 : 0.42, seed, LEAF.bush);
        case "dead-tree": {
          const top = low ? 6 : big ? 20 : 14;
          groundShadow(cx, cy, base, big ? 0.6 : 0.35);
          const t = trunk(cx, cy, base, base + top, big ? 0.2 : 0.13);
          ctx.strokeStyle = "#4a3424"; ctx.lineCap = "round";
          const rnd = k => { const v = Math.sin(seed * 7.1 + k * 3.7) * 9301.17; return v - Math.floor(v); };
          for (let k = 0; k < 6; k++) {
            const from = t.a.y + (t.b.y - t.a.y) * (0.55 + 0.45 * k / 5), side = k % 2 ? 1 : -1, len = s * (big ? 0.9 : 0.6) * (0.6 + rnd(k) * 0.5);
            const ex = t.a.x + side * len, ey = from - len * (0.5 + rnd(k + 7) * 0.5);
            ctx.lineWidth = Math.max(1, s * 0.05 * (1 - k / 8));
            ctx.beginPath(); ctx.moveTo(t.a.x, from); ctx.quadraticCurveTo(t.a.x + side * len * 0.4, from - len * 0.1, ex, ey); ctx.stroke();
            ctx.lineWidth = Math.max(0.6, s * 0.025);
            ctx.beginPath(); ctx.moveTo(ex - side * len * 0.3, ey + len * 0.12); ctx.lineTo(ex - side * len * 0.1, ey - len * 0.35); ctx.stroke();
          }
          return;
        }
        case "stump": {
          const d = drum(cx, cy, 0.3, base, base + 1.2, "#6e4b2c", "#b8925f");
          ctx.strokeStyle = "rgba(90,60,30,.6)"; ctx.beginPath(); ctx.ellipse(d.b.x, d.b.y, d.rx * 0.55, d.ry * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
          return;
        }
        case "barrel": {
          const d = drum(cx, cy, 0.3, base, base + 3, "#7d5330", "#9b7048");
          ctx.strokeStyle = "#3c3d40"; ctx.lineWidth = Math.max(1, s * 0.04);
          for (const f of [0.22, 0.78]) { const y = d.a.y + (d.b.y - d.a.y) * f; ctx.beginPath(); ctx.ellipse(d.a.x, y, d.rx, d.ry, 0, 0, Math.PI); ctx.stroke(); }
          return;
        }
        case "crate":
          return box(pc.x + 0.14, pc.y + 0.14, pc.x + 0.86, pc.y + 0.86, base, base + 2.6, "#a87b46");
        case "well": {
          drum(cx, cy, 0.42, base, base + 2.6, "#8c877e", "#2d3a44");
          const L = (dx, dy) => [pc.x + 0.5 + dx, pc.y + 0.5 + dy];
          boxes([[...L(-0.42, -0.05), ...L(-0.34, 0.05), base + 2.6, base + 6, "#6b4a2c"], [...L(0.34, -0.05), ...L(0.42, 0.05), base + 2.6, base + 6, "#6b4a2c"],
            [...L(-0.42, -0.04), ...L(0.42, 0.04), base + 6, base + 6.4, "#5a3d24"]]);
          return;
        }
        case "fountain": {
          const r = big ? 0.92 : 0.46;
          drum(cx, cy, r, base, base + 1.8, "#9c978d", "#6fa9c9");
          drum(cx, cy, r * 0.25, base + 1.8, base + (big ? 4.5 : 3), "#a29d93", "#8cc0dc");
          return;
        }
        case "table": {
          const x0 = pc.x + 0.1, y0 = pc.y + 0.1, x1 = pc.x + pc.w - 0.1, y1 = pc.y + pc.h - 0.1, wood = "#9b6a3a";
          const leg = (x, y) => [x, y, x + 0.09, y + 0.09, base, base + 2.4, "#5c3c20"];
          boxes([leg(x0 + 0.04, y0 + 0.04), leg(x1 - 0.13, y0 + 0.04), leg(x0 + 0.04, y1 - 0.13), leg(x1 - 0.13, y1 - 0.13)]);
          return box(x0, y0, x1, y1, base + 2.4, base + 2.75, wood);
        }
        case "chair": {
          const wood = "#8a5c32", x0 = pc.x + 0.28, y0 = pc.y + 0.28, x1 = pc.x + 0.72, y1 = pc.y + 0.72;

          const back = { s: [x0, y0, x1, y0 + 0.07], n: [x0, y1 - 0.07, x1, y1], e: [x0, y0, x0 + 0.07, y1], w: [x1 - 0.07, y0, x1, y1] }[pc.facing || "s"];
          return boxes([[x0, y0, x1, y1, base + 1.3, base + 1.5, wood], [...back, base + 1.5, base + 3.2, shade(wood, 0.9)]]);
        }
        case "stall": {

          const wood = "#8a5c32", x0 = pc.x + 0.08, y0 = pc.y + 0.08, x1 = pc.x + pc.w - 0.08, y1 = pc.y + pc.h - 0.08;
          const post = (x, y, zt) => [x, y, x + 0.08, y + 0.08, base, base + zt, wood];
          boxes([post(x0, y0, 7.2), post(x1 - 0.08, y0, 7.2), post(x0, y1 - 0.08, 6.2), post(x1 - 0.08, y1 - 0.08, 6.2),
            [x0 + 0.04, y1 - 0.45, x1 - 0.04, y1 - 0.08, base, base + 3, "#9b6a3a"]]);
          const fruit = ["#c0392b", "#e2a53a", "#7fa03a"];
          for (let i = 0; i < pc.w * 3; i++) { const fx = x0 + 0.15 + i * (x1 - x0 - 0.3) / (pc.w * 3 - 1); drum(fx, y1 - 0.27, 0.06, base + 3, base + 3.15, fruit[i % 3], fruit[i % 3]); }
          const A = (pc.x + pc.y) % 2 ? "#3E7E90" : "#B4483A", B = "#F1EAD8", n = Math.round(pc.w * 4);
          for (let i = 0; i < n; i++) {
            const xa = x0 - 0.05 + i * (x1 - x0 + 0.1) / n, xb = xa + (x1 - x0 + 0.1) / n;
            face([[xa, y0 - 0.05, base + 7.4], [xb, y0 - 0.05, base + 7.4], [xb, y1 + 0.12, base + 6.1], [xa, y1 + 0.12, base + 6.1]], i % 2 ? B : A);
          }
          return;
        }
        case "log": {
          const along = pc.dir === "v" ? [pc.x + 0.25, pc.y + 0.05, pc.x + 0.75, pc.y + pc.h - 0.05] : [pc.x + 0.05, pc.y + 0.25, pc.x + pc.w - 0.05, pc.y + 0.75];
          return box(...along, base, base + 1.6, "#6e4a2a", "#8a6640");
        }
      }
    }

    function thinWall(x, y) {
      const look = themed ? Arena.TileArt.lookAt(g, x, y) : null, base = g.floorFt?.(x, y) || 0, low = view3.walls === "low";
      if (base > 0) {

        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy]).find(([nx, ny]) => g.inBounds(nx, ny) && g.get(nx, ny) === "floor" && (g.floorFt(nx, ny) || 0) >= base);
        block(x, y, base, 0, null, nb || null);
      }
      const H = low ? 1.5 : 3;
      const joins = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        if (!g.inBounds(nx, ny)) return false;
        return g.get(nx, ny) === "wall" || isThinWall(g, nx, ny) || g.doorAt?.(nx, ny);
      });
      const arms = joins.length ? joins : [[1, 0], [-1, 0]];
      const cx = x + 0.5, cy = y + 0.5, list = [];
      const arm = ([dx, dy], w, zb, zt, colour) => {
        const ax0 = dx > 0 ? cx : dx < 0 ? x : cx - w / 2, ax1 = dx > 0 ? x + 1 : dx < 0 ? cx : cx + w / 2;
        const ay0 = dy > 0 ? cy : dy < 0 ? y : cy - w / 2, ay1 = dy > 0 ? y + 1 : dy < 0 ? cy : cy + w / 2;
        list.push([ax0, ay0, ax1, ay1, zb, zt, colour]);
      };
      if (look === "fence") {
        const wood = "#8b6740", post = 0.13;
        list.push([cx - post / 2, cy - post / 2, cx + post / 2, cy + post / 2, base, base + H * 1.12, shade(wood, 0.92)]);
        for (const a of arms) for (const f of [0.38, 0.78]) arm(a, 0.06, base + H * f, base + H * f + 0.35 * H / 3, wood);
      } else if (look === "merlons") {
        const stone = "#9a958c";
        list.push([cx - 0.25, cy - 0.25, cx + 0.25, cy + 0.25, base, base + 2.2, stone]);
        for (const a of arms) arm(a, 0.5, base, base + 2.2, stone);

        list.push([cx - 0.25, cy - 0.25, cx + 0.25, cy + 0.25, base + 2.2, base + (low ? 3 : 4.6), stone]);
      } else {

        const stone = look ? (look === "crumbled" ? "#8f8a80" : "#9a958c") : col.wall || "#8a8a8a";
        const rnd = ((x * 73856093) ^ (y * 19349663)) % 1000 / 1000, top = base + H * (look === "crumbled" ? 0.65 + rnd * 0.4 : 1);
        list.push([cx - 0.21, cy - 0.21, cx + 0.21, cy + 0.21, base, top, stone]);
        for (const a of arms) arm(a, 0.42, base, top - (look === "crumbled" ? rnd * 0.6 : 0), stone);
      }
      boxes(list);
    }

    function door(dr) {
      const along = Arena.Objects.axis(g, dr) === "y" ? "x" : "y";
      const nbs = along === "x" ? [[dr.x - 1, dr.y], [dr.x + 1, dr.y]] : [[dr.x, dr.y - 1], [dr.x, dr.y + 1]];
      const wallNb = nbs.find(([nx, ny]) => g.inBounds(nx, ny) && g.get(nx, ny) === "wall");
      const wh = Math.max(0, ...nbs.map(([nx, ny]) => g.inBounds(nx, ny) && g.get(nx, ny) === "wall" ? standFt(g, nx, ny) : 0));
      const top = Math.min(7, wh || 7), cx = dr.x + 0.5, cy = dr.y + 0.5;
      const slab = (a0, a1, b0, b1) => along === "x" ? [cx + a0, cy + b0, cx + a1, cy + b1] : [cx + b0, cy + a0, cx + b1, cy + a1];
      const frame = "#4a3a2c", list = [];
      list.push([...slab(-0.5, -0.4, -0.15, 0.15), 0, top, frame], [...slab(0.4, 0.5, -0.15, 0.15), 0, top, frame]);
      const colour = DOOR_COLOURS[dr.material] || DOOR_COLOURS.wood;
      if (dr.kind === "portcullis") {
        const bar = dr.material === "wood" ? "#6e4a26" : "#4a525c";
        if (!dr.open) {
          for (let i = 0; i <= 5; i++) { const a = -0.4 + i * 0.16; list.push([...slab(a - 0.025, a + 0.025, -0.03, 0.03), 0, top, bar]); }
          for (const f of [0.3, 0.65]) list.push([...slab(-0.4, 0.4, -0.04, 0.04), top * f, top * f + 0.3, bar]);
        }
      } else if (dr.open) {

        list.push([...(along === "x" ? [cx - 0.4, cy + 0.02, cx - 0.28, cy + 0.74] : [cx + 0.02, cy - 0.4, cx + 0.74, cy - 0.28]), 0, top * 0.97, colour]);
      } else {
        list.push([...slab(-0.4, 0.4, -0.07, 0.07), 0, top * 0.97, colour]);
      }
      boxes(list);

      if (wh > top) block(dr.x, dr.y, wh, top, null, wallNb);
    }
    for (const it of items) { ctx.globalAlpha = it.see ? 0.28 : 1; it.draw(); }
    ctx.globalAlpha = 1;

    const hc = app.phase === "setup" ? app.hoverCell : null;
    if (hc && g.inBounds(hc.x, hc.y)) {
      ctx.setTransform(D.multiply(new DOMMatrix([1, 0, 0, 1, 0, -standFt(g, hc.x, hc.y) * ISO_FT * s])).multiply(G0));
      ctx.strokeStyle = col.blue; ctx.lineWidth = 2 / iso.k;
      ctx.strokeRect(hc.x * S + 1, hc.y * S + 1, S - 2, S - 2);
    }

    ctx.setTransform(D);
    ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    for (const c of app.creatures()) {
      const m = G.center(c), gz = app.grid.floorFt?.(Math.floor(m.x), Math.floor(m.y)) || 0;
      if (c.dead || !(c.z > gz) || hiddenFromPlayer(app, c)) continue;
      const a = toPx(m.x, m.y, gz), b = tokenMid(c);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y + tokenPx(c) * 0.4); ctx.stroke();
    }
    ctx.setLineDash([]);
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
    const m = tokenMid(cur), s = tokenPx(cur);
    const x0 = m.x - s / 2, y0 = m.y - s / 2;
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
    const v = viewport(app).px, p = toPx(x, y);
    scrollEl.scrollLeft += p.x - (v.left + v.width / 2);
    scrollEl.scrollTop += p.y - (v.top + v.height / 2);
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
        const qm = tokenMid({ ...c, z: 0 }, at), qs = tokenPx({ ...c, size: at.size });
        q.style.left = qm.x - qs / 2 + "px"; q.style.top = qm.y - qs / 2 + "px";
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

      const mid = tokenMid(c), span = tokenPx(c) * (riding && (c.spaceSize || 1) <= (c.size || 1) ? 0.68 : 1);
      el.style.left = mid.x - span / 2 + "px";
      el.style.top = mid.y - span / 2 - (riding && iso ? span * 0.3 : 0) + "px";
      el.style.width = el.style.height = span + "px";

      const depth = iso ? Math.round(rotFwd(G.center(c).x, G.center(c).y).reduce((a, b) => a + b) * 2) : 0;
      el.style.zIndex = c.dead ? 1 : 2 + depth + Math.round((c.z || 0) / 5) + (riding ? 1 : 0);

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

      const lifted = c.z > 0 && !(iso && c.z <= (app.grid.floorFt?.(c.x, c.y) || 0));
      alt.textContent = lifted ? `↑${c.z}` : "";
      alt.hidden = !lifted;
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
      html = `<div class="tt-name">${esc(st.name)}</div><div class="tt-stats">${esc(O.stateText(d, app.grid))} · AC ${st.ac}${d.noHp ? "" : ` · HP ${st.hp}/${st.maxHp}`}</div>`;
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

  function centre(c) { return tokenMid(c); }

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
      const ra = tokenPx(ev.attacker) * .45, rt = tokenPx(ev.target) * .45;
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
    el.style.top = (p.y - tokenPx(c) * .35 - stack * Math.max(14, cellPx * .32)) + "px";
    el.style.animationDuration = (dur * 1.3) + "ms";
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), dur * 1.3);
  }

  Arena.Board = { init, render, initials, provokersAlong, fx, artUrl, framedArt, swatch, hiddenFromPlayer, toPx, fromPx };
})();
