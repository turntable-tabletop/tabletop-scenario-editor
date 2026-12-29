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

  function drawnFt(g, x, y) {
    const h = standFt(g, x, y), look = g.inBounds(x, y) && (g.theme || "plain") !== "plain" ? Arena.TileArt?.lookAt(g, x, y) : null;
    if (view3.walls === "low" && look !== "tree" && look !== "dead-tree") return look === "merlons" ? h : h + 1;
    if (look === "tree" || look === "dead-tree") return (g.floorFt?.(x, y) || 0) + (view3.walls === "low" ? 13 : 25);
    if (look === "roof") return h + roofRise(standPieces(g).map.get(y * g.width + x));
    if (look === "fireplace" || look === "merlons") return h + 3;
    if (look === "stall" || look === "well") return h + 6;
    return h;
  }

  const heads = { grid: null, rev: -1, key: "", room: [], tallest: 0 };
  function measure(g) {
    const key = view3.walls + (g.theme || "");
    if (heads.grid === g && heads.rev === g.rev && heads.key === key && heads.siege === (g.siege?.length || 0)) return heads;
    const W = g.width, H = g.height, room = [2, 2, 2, 2];
    let tall = 12;
    const add = (x, y, ft) => {
      if (ft <= 0) return;
      tall = Math.max(tall, ft);

      [x + y, H - 1 - y + x, W - 1 - x + H - 1 - y, y + W - 1 - x].forEach((d, r) => { room[r] = Math.max(room[r], ft * ISO_FT - d / 2); });
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) add(x, y, drawnFt(g, x, y));
    for (const w of g.siege || []) add(w.x, w.y, (g.floorFt?.(w.x, w.y) || 0) + (w.type === "trebuchet" ? 18 : 7));
    return Object.assign(heads, { grid: g, rev: g.rev, key, siege: g.siege?.length || 0, room, tallest: tall });
  }
  const headroom = (g, rot) => measure(g).room[rot];
  const tallest = g => measure(g).tallest;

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
      return Math.max(MIN_CELL, Math.min(64, Math.floor(Math.min(availW / (n * ISO_K), availH / (n * ISO_K / 2 + headroom(g, view3.rot % 4) * ISO_K)))));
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
      iso = { W, H, rot, RW: odd ? H : W, RH: odd ? W : H, S: cellPx, k: ISO_K, top: 0 };
      iso.top = Math.ceil(headroom(g, rot) * cellPx * ISO_K);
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

      const rise = tallest(g) * ISO_FT * cellPx * ISO_K;
      const cs = [[left, top], [right, top], [left, bottom + rise], [right, bottom + rise]].map(([a, b]) => fromPx(a, b));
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
        if (iso && themed && S >= 10 && t === "wall" && Arena.TileArt.lookAt(g, x, y) === "cave") { Arena.TileArt.bareFloor(ctx, g, x, y, S, dpr, x * S, y * S); continue; }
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

          const dep = g.pitDepth?.(x, y);
          if (dep && S >= 18) { ctx.fillStyle = col.floor; ctx.font = `${Math.round(S * 0.3)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(`${dep}`, x * S + S / 2, y * S + S / 2); }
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
    if (!(iso && themed && S >= 10)) drawLights(g, view, S, (x, y) => ({ x: (x + 0.5) * S, y: (y + 0.5) * S }));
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

  const PITCH = { thatch: 4.6, slate: 3.6, terracotta: 3.8, shingle: 4.2 };

  const roofRise = b => b?.kind === "roof" ? roofShape(b).rise : 0;

  function roofShape(b) {
    if (b.shape) return b.shape;
    const has = (x, y) => b.cells.has(y * 100000 + x), rect = b.cells.size === b.w * b.h;
    const seed = ((b.x0 * 73856093) ^ (b.y0 * 19349663)) >>> 0;
    const gable = rect && b.material !== "slate" && b.w !== b.h ? (b.w > b.h ? "x" : "y") : null;
    const list = [...b.cells].map(k => [k % 100000, Math.floor(k / 100000)]);
    const outside = [];
    for (const [x, y] of list) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!has(x + dx, y + dy)) outside.push([x + dx, y + dy]);
    const dist = (x, y) => {
      if (gable === "x") return Math.min(y - b.y0, b.y0 + b.h - y);
      if (gable === "y") return Math.min(x - b.x0, b.x0 + b.w - x);
      let best = Infinity;
      for (const [ox, oy] of outside) best = Math.min(best, Math.max(ox - x, x - ox - 1, oy - y, y - oy - 1, 0));
      return best;
    };
    const memo = new Map(), at = (x, y) => { const k = x * 4 + "," + y * 4; let v = memo.get(k); if (v === undefined) memo.set(k, v = dist(x, y)); return v; };
    let far = 0;
    const cells = new Map(), edges = new Map();
    for (const [x, y] of list) {
      const planes = new Map();
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const X = x + i / 2, Y = y + j / 2, mid = [X + 0.25, Y + 0.25], q = [[X, Y], [X + 0.5, Y], [X + 0.5, Y + 0.5], [X, Y + 0.5]];
        for (let k = 0; k < 4; k++) {
          const p0 = q[k], p1 = q[(k + 1) % 4], d0 = at(...p0), d1 = at(...p1), dm = at(...mid);
          far = Math.max(far, d0, d1, dm);

          const ax = p1[0] - p0[0], ay = p1[1] - p0[1], bx = mid[0] - p0[0], by = mid[1] - p0[1], det = ax * by - ay * bx;
          const gx = Math.round(((d1 - d0) * by - (dm - d0) * ay) / det), gy = Math.round(((dm - d0) * ax - (d1 - d0) * bx) / det);
          const c = Math.round((d0 - gx * p0[0] - gy * p0[1]) * 4) / 4, key = `${gx},${gy},${c}`;
          if (!planes.has(key)) planes.set(key, { gx, gy, c, tris: [] });
          planes.get(key).tris.push([p0, p1, mid]);
          for (const [s, t] of [[p0, p1], [p1, mid], [mid, p0]]) {
            const flip = s[0] > t[0] || (s[0] === t[0] && s[1] > t[1]), [m, n] = flip ? [t, s] : [s, t], ek = m.join() + "|" + n.join();
            const e = edges.get(ek);
            if (!e) edges.set(ek, { m, n, key, cells: [[x, y]] }); else { e.other = key; e.cells.push([x, y]); }
          }
        }
      }
      cells.set(y * 100000 + x, { planes: [...planes.values()], lines: [] });
    }

    for (const e of edges.values()) {
      if (!e.other || e.other === e.key) continue;
      const mx = (e.m[0] + e.n[0]) / 2, my = (e.m[1] + e.n[1]) / 2, nx = (e.n[1] - e.m[1]) * 0.2, ny = (e.m[0] - e.n[0]) * 0.2;
      const valley = dist(mx + nx, my + ny) + dist(mx - nx, my - ny) > 2 * dist(mx, my) + 0.001;
      for (const [x, y] of e.cells) cells.get(y * 100000 + x).lines.push([e.m, e.n, valley]);
    }
    const k = Math.min(PITCH[b.material] || 4, 13 / far);
    return (b.shape = { seed, gable, dist: at, cells, k, rise: far * k, front: frontage(b, has, seed), wall: gable || b.material === "thatch" ? "timber" : ["stone", "timber", "stone"][seed % 3],
      trim: ["#7d3b32", "#3f6b74", "#51683a", "#8a6a2c"][(seed >> 3) % 4] });
  }

  function frontage(b, has, seed) {
    const sides = [];
    for (const k of b.cells) {
      const x = k % 100000, y = (k - x) / 100000;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) if (!has(x + dx, y + dy)) sides.push({ x, y, dx, dy, edge: !has(x + dy, y + dx) + !has(x - dy, y - dx) });
    }
    const out = new Map();
    for (const s of sides) out.set(`${s.x},${s.y},${s.dx},${s.dy}`, ((s.x * 7 + s.y * 13 + seed) % 5) === 0 ? "wall" : "window");
    out.sides = sides;
    return out;
  }

  const LEAF = { tree: ["#9fb965", "#6e8c42", "#4a662e", "#2e4220"], bush: ["#a3b86a", "#728a45", "#506733", "#334726"] };

  const THIN = new Set(["fence", "crumbled", "merlons", "brick"]);
  function isThinWall(g, x, y) {
    if (g.get(x, y) !== "low") return false;
    const look = Arena.TileArt && (g.theme || "plain") !== "plain" ? Arena.TileArt.lookAt(g, x, y) : null;
    return !look || THIN.has(look);
  }

  function shade(hex, f) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex), q = m ? null : /^rgb\((\d+),(\d+),(\d+)\)$/.exec(hex);
    if (!m && !q) return hex;
    const n = m ? parseInt(m[1], 16) : 0, parts = m ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [+q[1], +q[2], +q[3]];
    return `rgb(${parts.map(v => Math.max(0, Math.min(255, Math.round(v * f)))).join(",")})`;
  }
  let pieceIdx = { list: null, walls: "", map: new Map(), flat: [] };
  function standPieces(g) {
    const list = Arena.TileArt.pieces(g);
    if (pieceIdx.list === list && pieceIdx.walls === view3.walls) return pieceIdx;
    const map = new Map(), flat = [];
    for (const p of list) {
      let up = false;
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!(p.cells && !p.cells.has(y * 100000 + x)) && standFt(g, x, y) > 0) { map.set(y * g.width + x, p); up = true; }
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

    if (themed) {
      ctx.beginPath();
      const [r0, r1] = rotBack(1, 0), [z0, z1] = rotBack(0, 0), sx = r0 - z0, sy = r1 - z1;
      for (let y = view.y0; y <= view.y1; y++) for (let x = view.x0; x <= view.x1; x++) {
        const nx = x + sx, ny = y + sy;
        if (!g.inBounds(nx, ny) || standFt(g, nx, ny) > 0) continue;
        const h = standFt(g, x, y);
        if (h < 2.5 || Arena.TileArt.lookAt(g, x, y) === "cave" || SHAPED.has(Arena.TileArt.lookAt(g, x, y)) || isThinWall(g, x, y) && !(g.floorFt?.(x, y) > 0)) continue;
        const w = Math.min(0.85, 0.2 + h * 0.035);
        if (g.roundCorners && Arena.TileArt.isRoundable(g, x, y) && Arena.TileArt.roundedCorners(g, x, y)) ctx.rect(x * S, y * S, S, S);
        ctx.rect((sx < 0 ? nx + 1 - w : nx) * S, (sy < 0 ? ny + 1 - w : ny) * S, (sx ? w : 1) * S, (sy ? w : 1) * S);
      }
      ctx.fillStyle = "rgba(20,16,40,.2)"; ctx.fill();
    }

    const looks = [];
    if (app.hoverCell) looks.push(app.hoverCell);
    for (const c of app.creatures()) if (!c.dead && !hiddenFromPlayer(app, c)) for (const f of G.footprint(c.x, c.y, c.size)) looks.push(f);
    const reach = Math.min(8, Math.ceil(tallest(g) * ISO_FT * 2));
    const clear = new Set();
    for (const f of looks) {
      const [u, v] = rotFwd(f.x + 0.5, f.y + 0.5);
      for (let i = 0; i <= reach; i++) for (let j = 0; j <= reach; j++) {
        if (!(i + j) || Math.abs(i - j) > 1 || i + j > reach) continue;
        const [x, y] = rotBack(u + i, v + j).map(Math.floor);
        if (i + j <= Math.ceil(drawnFt(g, x, y) * ISO_FT * 2)) clear.add(y * g.width + x);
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
      const h = standFt(g, x, y), look = SP ? Arena.TileArt.lookAt(g, x, y) : null, add = draw => items.push({ d: depthOf(x + 0.5, y + 0.5), see: clear.has(y * g.width + x), draw });
      if (look && Arena.TileArt.BRIDGES.has(look) && h <= 0) add(() => railings(x, y));
      if (h <= 0) continue;
      const low = view3.walls === "low", wall = g.get(x, y) === "wall";
      if (pc?.kind === "roof" && !low) {
        add(() => house(x, y, pc));
        if (pc.chimney && pc.chimney[0] === x && pc.chimney[1] === y) items.push({ d: depthOf(x + 0.5, y + 0.5) + 0.01, see: clear.has(y * g.width + x), draw: () => chimney(pc) });
      } else if (pc?.kind === "fireplace") add(() => { woodOrBlock(x, y, h); fireplace(x, y, h, pc); });
      else if (look === "counter") add(() => counter3(x, y));
      else if (look === "stairs") add(() => stairs(x, y, h));
      else if (look === "cave" && wall) add(() => rock(x, y, h));
      else if (look === "wood" && wall) add(() => woodWall(x, y, h));
      else if (look === "battlement" || (look && !pc && !wall && g.get(x, y) !== "low")) add(() => masonry(x, y, h));
      else add(() => block(x, y, h, 0, pc));
    }
    if (SP && g.lights?.size) for (const l of g.lights.values()) {
      if (l.x < view.x0 || l.x > view.x1 || l.y < view.y0 || l.y > view.y1) continue;
      items.push({ d: depthOf(l.x + 0.5, l.y + 0.5) + (g.isWall(l.x, l.y) ? 1.02 : 0.005), see: false, draw: () => lamp(l) });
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
      if (SP && Arena.TileArt.lookAt(g, ax, ay) === "wood" && g.get(ax, ay) === "wall") return woodWall(x, y, h, zb);
      const up = (a, b) => isoPt(a, b, h), dn = (a, b) => isoPt(a, b, zb);

      const stone = themed && (Arena.TileArt.lookAt(g, ax, ay) === "battlement" || (g.floorFt?.(x, y) || 0) > 0);
      const sideArt = () => {
        if (pc?.kind === "roof") { ctx.fillStyle = "#b7ae9d"; ctx.fillRect(0, 0, S, S); return; }

        ctx.fillStyle = (themed && Arena.TileArt.flat(Arena.TileArt.lookAt(g, ax, ay))) || col.wall; ctx.fillRect(-0.7, 0, S + 1.4, S);
        if (!stone) return art(ax, ay);
        ctx.fillStyle = "#9a958c"; ctx.fillRect(0, 0, S, S);
        ctx.fillStyle = "rgba(40,36,30,.22)";
        const rows = Math.max(1, Math.round((h - zb) / 2.5));
        for (let i = 1; i < rows; i++) ctx.fillRect(0, i * S / rows - 0.5, S, 1);
        for (let i = 0; i < rows; i++) ctx.fillRect(((i % 2) * 0.5 + 0.25) * S, i * S / rows, 1, S / rows);
      };
      if (hAt(u + 1, v) < h) { onto(up(u + 1, v), up(u + 1, v + 1), dn(u + 1, v)); sideArt(); ctx.fillStyle = "rgba(10,8,20,.46)"; ctx.fillRect(-0.7, 0, S + 1.4, S); }
      if (hAt(u, v + 1) < h) { onto(up(u, v + 1), up(u + 1, v + 1), dn(u, v + 1)); sideArt(); ctx.fillStyle = "rgba(10,8,20,.24)"; ctx.fillRect(-0.7, 0, S + 1.4, S); }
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
      poly([P(u1, v0, zb), P(u1, v1, zb), P(u1, v1, zt), P(u1, v0, zt)], shade(colour, 0.62));
      poly([P(u0, v1, zb), P(u1, v1, zb), P(u1, v1, zt), P(u0, v1, zt)], shade(colour, 0.84));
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
      const lbox = (a0, a1, b0, b1, zb, zt, colour, top) => { const p = L(a0, b0), q = L(a1, b1); return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), base + zb, base + zt, colour, top]; };
      const wood = "#a5784a", dark = "#6a4728", iron = "#4b5560", rope = "#cdb98c";
      const near = facesUs(...r) ? 1 : -1;
      const front = facesUs(...f) ? 1 : -1;
      const wheels = (a, bs, rad, side) => bs.slice().sort((p, q) => (p - q) * front).forEach(b => wheel(L(side * a, b, rad * 5), ...r, rad));
      const shadow = (a, b) => { ctx.setTransform(D); ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.strokeStyle = "transparent"; poly([L(-a, -b), L(a, -b), L(a, b), L(-a, b)].map(p => P3(...p)), "rgba(0,0,0,.2)"); };
      const ready = Sg?.ready ? Sg.ready(w) : false;
      switch (w.type) {
        case "ballista": {
          shadow(0.62, 0.85);
          wheels(0.52, [0.3], 0.33, -near);

          tube(L(0, 0.95, 0.4), L(0, -0.15, 1.9), 0.07, 0.09, dark);
          tube(L(-0.5, 0.1, 1.65), L(0.5, 0.1, 1.65), 0.05, 0.05, dark);
          for (const a of [-0.2 * near, 0.2 * near]) beam3(L(a, 0.1, 1.7), L(a, -0.45, 3), 0.07, dark);
          const stock = () => { tube(L(0, 0.9, 3), L(0, -0.75, 4.3), 0.085, 0.085, wood, "#c79a66"); line3(L(0, 0.85, 3.5), L(0, -0.72, 4.75), 0.03, shade(wood, 0.5)); };
          const frame = () => {
            for (const a of [-0.3 * near, 0.3 * near]) drum(...L(a, -0.45).slice(0, 2), 0.085, base + 3.1, base + 6, rope, "#8f7d55");
            boxes([lbox(-0.44, 0.44, -0.54, -0.36, 2.7, 3.15, wood)]); boxes([lbox(-0.44, 0.44, -0.54, -0.36, 5.9, 6.35, wood)]);
          };
          const tips = [-1, 1].map(k => L(k * 1.12, ready ? -0.2 : -0.6, 4.7)), nock = L(0, ready ? 0.5 : -0.5, ready ? 3.6 : 4.4);
          const arm = k => { const t = tips[k < 0 ? 0 : 1], m = L(k * 0.74, -0.62, 4.75); beam3(L(k * 0.3, -0.45, 4.6), m, 0.11, "#c08d55"); beam3(m, t, 0.075, "#c08d55"); };
          arm(-near);
          const parts = [stock, frame]; if (front > 0) parts.reverse();
          parts[0](); parts[1]();
          if (w.prep >= 1) {
            beam3(L(0, ready ? 0.5 : 0.1, ready ? 3.9 : 4.2), L(0, -1.02, 5.05), 0.035, "#d8c7a0");
            const h0 = L(0, -1.24, 5.2), h1 = L(-0.08, -0.98, 5), h2 = L(0.08, -0.98, 5); face([h0, h1, L(0, -0.94, 5), h2], "#5b646e");
          }
          wheels(0.52, [0.3], 0.33, near);
          arm(near);
          for (const t of tips) line3(t, nock, 0.022, "#efe6cc");
          return;
        }
        case "cannon": {
          shadow(0.55, 0.85);
          wheels(0.42, [-0.05], 0.36, -near);
          boxes([lbox(-0.24, 0.24, -0.3, 0.5, 1.3, 2, wood)]);
          tube(L(0, 0.95, 0.4), L(0, 0.2, 1.7), 0.08, 0.1, dark);
          const muzzle = tube(L(0, 0.5, 2.6), L(0, -0.95, 3.3), 0.2, 0.14, "#4a4f57", front < 0 ? "#565c65" : "#3f444b");
          for (const b of [0.3, -0.25]) line3(L(-0.2, b, 2.7 - b * 0.5), L(0.2, b, 2.7 - b * 0.5), 0.04, "#7d6a3a");
          if (front < 0) { ctx.setTransform(D); ctx.strokeStyle = "transparent"; poly(ring(muzzle.b, muzzle.dx, muzzle.dy, 0.085), "#15171a"); }
          return void wheels(0.42, [-0.05], 0.36, near);
        }
        case "lightning": {
          const [x, y] = L(0, 0);
          for (const [a, b] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) beam3(L(a, b, 0), L(0, 0, 1.6), 0.06, iron);
          drum(x, y, 0.2, base + 1.4, base + 1.8, iron, "#6a7480"); drum(x, y, 0.1, base + 1.8, base + 3.6, "#8a5a2c", "#d4955a");
          for (const z of [2.1, 2.6, 3.1]) drum(x, y, 0.15, base + z, base + z + 0.22, "#c9803f", "#e0a060");
          const p = P3(x, y, base + 4.5), q = 0.14 * s * 1.4; ctx.setTransform(D);
          const o = ctx.createRadialGradient(p.x - q * 0.3, p.y - q * 0.3, 0, p.x, p.y, q); o.addColorStop(0, "#f2fbff"); o.addColorStop(0.5, "#8cc8f5"); o.addColorStop(1, "#3a78b8");
          ctx.fillStyle = o; ctx.beginPath(); ctx.arc(p.x, p.y, q, 0, Math.PI * 2); ctx.fill();
          return;
        }
        case "mangonel": case "keg": {
          shadow(0.65, 0.9);
          wheels(0.6, [-0.55, 0.55], 0.22, -near);

          const sideTimber = a => tube(L(a, -0.85, 1.5), L(a, 0.85, 1.5), 0.085, 0.085, wood, "#c79a66");
          sideTimber(-0.42 * near);
          const cross = [-0.75, 0.75, 0.3].sort((p, q) => (p - q) * front); for (const b of cross) tube(L(-0.42, b, 1.5), L(0.42, b, 1.5), b === 0.3 ? 0.11 : 0.06, b === 0.3 ? 0.11 : 0.06, b === 0.3 ? rope : dark);
          const uprights = () => {
            for (const a of [-0.42 * near, 0.42 * near]) { beam3(L(a, 0.35, 1.7), L(a, -0.22, 6.6), 0.055, dark); boxes([lbox(a - 0.06, a + 0.06, -0.31, -0.19, 1.6, 7, wood)]); }
            tube(L(-0.52, -0.25, 6.8), L(0.52, -0.25, 6.8), 0.07, 0.07, dark); tube(L(-0.2, -0.17, 6.8), L(0.2, -0.17, 6.8), 0.1, 0.1, "#b5a07a");
          };
          const pivot = L(0, 0.3, 1.6), tip = ready ? L(0, 1.08, 2.4) : L(0, -0.02, 8.6), arm = () => {
            beam3(pivot, tip, 0.1, "#8a5f38"); const [x, y, z] = tip;
            if (w.type === "keg" && w.prep >= 1) drum(x, y, 0.15, z, z + 1.1, "#7d5330", "#6d9a4a");
            else { drum(x, y, 0.17, z - 0.2, z + 0.3, dark, "#3a2a1c"); if (w.prep >= 1) { const p = P3(x, y, z + 0.75), q = 0.15 * s * 1.4; ctx.setTransform(D); const o = ctx.createRadialGradient(p.x - q * 0.4, p.y - q * 0.4, 0, p.x, p.y, q); o.addColorStop(0, "#c2bdb3"); o.addColorStop(1, "#67635b"); ctx.fillStyle = o; ctx.beginPath(); ctx.arc(p.x, p.y, q, 0, Math.PI * 2); ctx.fill(); } }
          };
          if (front > 0) { uprights(); arm(); } else { arm(); uprights(); }
          sideTimber(0.42 * near);
          return void wheels(0.6, [-0.55, 0.55], 0.22, near);
        }
        case "trebuchet": {
          shadow(0.95, 1.4);
          const sill = a => tube(L(a, -1.4, 0.45), L(a, 1.4, 0.45), 0.1, 0.1, wood, "#c79a66"), legs = a => {
            for (const b of [-1.05, 1.05]) beam3(L(a, b, 0.6), L(a, 0, 9.2), 0.11, wood);
            beam3(L(a, 0, 0.6), L(a, 0, 9.2), 0.08, dark); beam3(L(a, -0.62, 4.1), L(a, 0.62, 4.1), 0.07, dark);
          };
          sill(-0.7 * near);
          for (const b of [-1.2, 0, 1.2].sort((p, q) => (p - q) * front)) tube(L(-0.85, b, 0.4), L(0.85, b, 0.4), 0.075, 0.075, dark);
          legs(-0.7 * near);

          const tip = ready ? L(0, 1.4, 1.4) : L(0, -1.15, 16), hang = ready ? L(0, -0.5, 12) : L(0, 0.4, 6.8), cw = [hang[0], hang[1], hang[2] - 0.6];
          tube(L(-0.8, 0, 9.2), L(0.8, 0, 9.2), 0.06, 0.06, iron);
          line3(hang, tip, 0.135, shade(dark, 0.55)); line3(hang, L(0, 0, 9.4), 0.11, "#8a5f38"); line3(L(0, 0, 9.4), tip, 0.085, "#8a5f38");
          for (const t of [0.3, 0.5, 0.7]) { const q = [0, 1, 2].map(i => hang[i] + (tip[i] - hang[i]) * t); line3([q[0], q[1], q[2] - 0.35], [q[0], q[1], q[2] + 0.35], 0.05, rope); }
          prism([[cw[0] - 0.33, cw[1] - 0.33], [cw[0] + 0.33, cw[1] - 0.33], [cw[0] + 0.33, cw[1] + 0.33], [cw[0] - 0.33, cw[1] + 0.33]], cw[2] - 2.8, cw[2], wood, { top: "#6b665e", side: len => { bar(0, 0, len, 2.8, wood); for (const z of [0.7, 1.4, 2.1]) bar(0, z, len, hairZ, "rgba(30,16,6,.5)"); bar(0, 0, 0.07, 2.8, iron); bar(len - 0.07, 0, 0.07, 2.8, iron); } });

          const stone = ready ? L(0, 0.75, 0.9) : L(0, -1.45, 13.4);
          line3(tip, stone, 0.025, rope);
          if (w.prep >= 1) { const p = P3(...stone), q = 0.16 * s * 1.4; ctx.setTransform(D); const o = ctx.createRadialGradient(p.x - q * 0.4, p.y - q * 0.4, 0, p.x, p.y, q); o.addColorStop(0, "#c2bdb3"); o.addColorStop(1, "#67635b"); ctx.fillStyle = o; ctx.beginPath(); ctx.arc(p.x, p.y, q, 0, Math.PI * 2); ctx.fill(); }
          legs(0.7 * near);
          return void sill(0.7 * near);
        }
        case "ram": {
          shadow(0.7, 0.95);
          wheels(0.62, [-0.55, 0.55], 0.24, -near);
          boxes([lbox(-0.55, 0.55, -0.85, 0.85, 1, 1.4, wood)]);
          const post = a => { for (const b of [-0.78, 0.78]) boxes([lbox(a - 0.05, a + 0.05, b - 0.05, b + 0.05, 1.4, 4.6, dark)]); };
          post(-0.52 * near);
          const log = tube(L(0, 0.75, 2.7), L(0, -1.0, 2.7), 0.13, 0.13, "#8a5f38", "#c79a66");
          void log; tube(L(0, -0.92, 2.7), L(0, -1.25, 2.7), 0.16, 0.09, iron, "#6a7480");
          for (const b of [-0.5, 0.4]) { line3(L(-0.13, b, 2.9), L(0, b, 5.4), 0.025, rope); line3(L(0.13, b, 2.9), L(0, b, 5.4), 0.025, rope); }
          post(0.52 * near);

          const hide = "#9a7650";
          for (const k of [-near, near]) {
            const n = 5, c = shade(hide, sun(r[0] * k, r[1] * k) * 1.05);
            for (let i = 0; i < n; i++) { const j = front > 0 ? i : n - 1 - i, b0 = -0.95 + j * 1.9 / n, b1 = b0 + 1.9 / n; face([L(k * 0.7, b0, 4.1), L(0, b0, 6.4), L(0, b1, 6.4), L(k * 0.7, b1, 4.1)], shade(c, 0.94 + 0.12 * hash(j, k))); }
          }
          line3(L(0, -0.97, 6.4), L(0, 0.97, 6.4), 0.05, dark);
          face([L(-0.68, 0.95 * front, 4.1), L(0, 0.95 * front, 6.4), L(0.68, 0.95 * front, 4.1), L(0, 0.95 * front, 5.6)], shade(dark, 0.9));
          return void wheels(0.62, [-0.55, 0.55], 0.24, near);
        }
        case "cauldron": {
          shadow(0.75, 0.4);
          for (const a of [-0.65 * near, 0.65 * near]) for (const b of [-0.35 * front, 0.35 * front]) beam3(L(a, b, 0), L(a, 0, 6.4), 0.08, dark);
          tube(L(-0.78, 0, 6.4), L(0.78, 0, 6.4), 0.06, 0.06, wood);
          const [x, y] = L(0, 0), hot = w.prep > 0;
          for (const a of [-0.32, 0.32]) line3(L(a, 0, 4.4), L(a * 0.3, 0, 6.2), 0.03, "#3c3d40");
          drum(x, y, 0.24, base + 2, base + 2.6, "#2b2b2f"); drum(x, y, 0.36, base + 2.5, base + 4.2, "#36363b"); drum(x, y, 0.4, base + 4.2, base + 4.5, "#45464c", "#45464c");
          const p = P3(x, y, base + 4.5), q = 0.33 * s * Math.SQRT2; ctx.setTransform(D); ctx.fillStyle = hot ? "#e07a2e" : "#17171a"; ctx.beginPath(); ctx.ellipse(p.x, p.y, q, q / 2, 0, 0, Math.PI * 2); ctx.fill();
          if (hot) { ctx.fillStyle = "#ffd27a"; for (const [a, b, m] of [[-0.3, 0.1, 0.1], [0.2, -0.2, 0.13], [0.35, 0.2, 0.08]]) { ctx.beginPath(); ctx.ellipse(p.x + a * q, p.y + b * q, m * q, m * q * 0.6, 0, 0, Math.PI * 2); ctx.fill(); } }
          return;
        }
        default:
          return boxes([lbox(-hs * 0.8, hs * 0.8, -hs * 0.8, hs * 0.8, 0, 2, wood)]);
      }
    }

    function shapedPiece(pc) {
      const cx = pc.x + pc.w / 2, cy = pc.y + pc.h / 2, base = g.floorFt?.(pc.x, pc.y) || 0, low = view3.walls === "low";
      const big = pc.w >= 2, seed = pc.x * 31 + pc.y * 17 + (pc.v || 0);

      const basin = (r, h, water, drop) => {
        groundShadow(cx, cy, base, r * 1.06);
        const d = drum(cx, cy, r, base, base + h, STONE, shade(STONE, 1.16));
        ctx.save(); ctx.beginPath(); ctx.ellipse(d.b.x, d.b.y, d.rx * 0.8, d.ry * 0.8, 0, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = shade(STONE, 0.6); ctx.fillRect(d.b.x - d.rx, d.b.y - d.ry, d.rx * 2, d.ry * 2);
        const y = d.b.y + drop * ISO_FT * s; ctx.fillStyle = water; ctx.beginPath(); ctx.ellipse(d.b.x, y, d.rx * 0.8, d.ry * 0.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(230,244,250,.5)"; for (const f of [0.35, 0.6]) { ctx.beginPath(); ctx.ellipse(d.b.x, y, d.rx * f, d.ry * f, 0, 0.3, 2.2); ctx.stroke(); }
        ctx.restore(); ctx.strokeStyle = "rgba(20,14,8,.35)"; ctx.beginPath(); ctx.ellipse(d.b.x, d.b.y, d.rx * 0.8, d.ry * 0.8, 0, 0, Math.PI * 2); ctx.stroke();

        ctx.strokeStyle = "rgba(50,44,36,.35)"; const mid = (d.a.y + d.b.y) / 2; ctx.beginPath(); ctx.ellipse(d.a.x, mid, d.rx, d.ry, 0, 0, Math.PI); ctx.stroke();
        for (let i = 1; i < 12; i++) { const a = i / 12 * Math.PI, X = d.a.x + Math.cos(a) * d.rx, Y = Math.sin(a) * d.ry; ctx.beginPath(); ctx.moveTo(X, Y + (i % 2 ? d.b.y : mid)); ctx.lineTo(X, Y + (i % 2 ? mid : d.a.y)); ctx.stroke(); }
      };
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

          groundShadow(cx + 0.03, cy + 0.03, base, 0.4);
          for (let k = 0; k < 5; k++) { const a = (k + hash(seed, k) * 0.6) / 5 * Math.PI * 2; tube([cx + Math.cos(a) * 0.2, cy + Math.sin(a) * 0.2, base + 0.5], [cx + Math.cos(a) * 0.42, cy + Math.sin(a) * 0.42, base + 0.1], 0.08, 0.035, "#6e4b2c"); }
          const d = drum(cx, cy, 0.27, base, base + 1.7, "#7a5636", "#cfa56d");
          ctx.strokeStyle = "rgba(35,18,8,.45)"; for (let k = 1; k < 9; k++) { const a = (k + hash(k, seed) * 0.5) / 9 * Math.PI, X = d.a.x + Math.cos(a) * d.rx, Y = Math.sin(a) * d.ry; ctx.beginPath(); ctx.moveTo(X, d.b.y + Y); ctx.lineTo(X, d.b.y + Y + (d.a.y - d.b.y) * (0.5 + 0.5 * hash(seed, k, 2))); ctx.stroke(); }
          ctx.strokeStyle = "rgba(110,70,34,.65)"; for (const f of [0.8, 0.55, 0.28]) { ctx.beginPath(); ctx.ellipse(d.b.x + d.rx * 0.04, d.b.y, d.rx * f, d.ry * f, 0, 0, Math.PI * 2); ctx.stroke(); }
          return;
        }
        case "barrel": {
          const H = 3.2, r = 0.25, a = P3(cx, cy, base), b = P3(cx, cy, base + H), rx = r * s * Math.SQRT2, bulge = rx * 1.24, my = (a.y + b.y) / 2, wood = tone("#93643a");
          groundShadow(cx, cy, base, 0.32);
          ctx.setTransform(D);
          const gr = ctx.createLinearGradient(a.x - bulge, 0, a.x + bulge, 0); gr.addColorStop(0, shade(wood, 1.12)); gr.addColorStop(0.4, wood); gr.addColorStop(1, shade(wood, 0.55));
          ctx.beginPath(); ctx.moveTo(b.x - rx, b.y); ctx.quadraticCurveTo(a.x - bulge * 1.06, my, a.x - rx, a.y); ctx.ellipse(a.x, a.y, rx, rx / 2, 0, Math.PI, 0, true); ctx.quadraticCurveTo(a.x + bulge * 1.06, my, b.x + rx, b.y); ctx.closePath();
          ctx.fillStyle = gr; ctx.fill(); ctx.strokeStyle = "rgba(20,14,8,.5)"; ctx.lineWidth = Math.max(0.5, s / 60); ctx.stroke();
          ctx.strokeStyle = "rgba(40,20,8,.35)";
          for (const k of [-0.62, -0.25, 0.12, 0.48, 0.78]) { const e = Math.sqrt(1 - k * k) / 2; ctx.beginPath(); ctx.moveTo(b.x + rx * k, b.y + rx * e); ctx.quadraticCurveTo(a.x + bulge * 1.06 * k, my + rx * e, a.x + rx * k, a.y + rx * e); ctx.stroke(); }
          ctx.strokeStyle = "#474c53"; ctx.lineWidth = Math.max(1, s * 0.045);
          for (const [k, w] of [[0.16, 1.1], [0.84, 1.1], [0.38, 1.2], [0.62, 1.2]]) { ctx.beginPath(); ctx.ellipse(a.x, a.y + (b.y - a.y) * k, rx * w * 0.985, rx * w / 2, 0, 0.02, Math.PI - 0.02); ctx.stroke(); }
          ctx.lineWidth = Math.max(0.5, s / 60); ctx.strokeStyle = "rgba(20,14,8,.5)"; ctx.fillStyle = shade(wood, 0.72); ctx.beginPath(); ctx.ellipse(b.x, b.y, rx, rx / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#b98a58"; ctx.beginPath(); ctx.ellipse(b.x, b.y + rx * 0.05, rx * 0.84, rx * 0.4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "rgba(40,20,8,.4)"; for (const k of [-0.4, 0, 0.4]) { const e = Math.sqrt(1 - k * k) * rx * 0.38; ctx.beginPath(); ctx.moveTo(b.x - e * 1.5, b.y + k * rx * 0.4 - 0); ctx.lineTo(b.x + e * 1.5, b.y + k * rx * 0.4); ctx.stroke(); }
          return;
        }
        case "crate":
          {
            const wood = tone("#b98a54"), q = 0.15 + hash(seed) * 0.05, pts = [[pc.x + q, pc.y + q], [pc.x + 1 - q, pc.y + q], [pc.x + 1 - q, pc.y + 1 - q], [pc.x + q, pc.y + 1 - q]];
            prism(pts, base, base + 2.8, wood, { side: len => {
              bar(0, 0, len, 2.8, wood);
              for (const z of [0.95, 1.85]) bar(0, z, len, hairZ, "rgba(40,20,8,.5)");
              ctx.strokeStyle = shade(wood, 1.12); ctx.fillStyle = shade(wood, 1.12); ctx.beginPath(); ctx.moveTo(0.05, 0.3); ctx.lineTo(0.15, 0.3); ctx.lineTo(len - 0.05, 2.5); ctx.lineTo(len - 0.15, 2.5); ctx.fill();
              for (const r of [[0, 0, len, 0.4], [0, 2.4, len, 0.4], [0, 0, 0.09, 2.8], [len - 0.09, 0, 0.09, 2.8]]) bar(...r, shade(wood, 1.18));
            } });
            for (const f of [0.33, 0.66]) line3([pc.x + q, pc.y + q + (1 - 2 * q) * f, base + 2.8], [pc.x + 1 - q, pc.y + q + (1 - 2 * q) * f, base + 2.8], 0.012, "rgba(40,20,8,.5)");
            return;
          }
        case "well": {
          basin(0.42, 2.6, "#2b4552", 1.6);
          const post = k => boxes([[cx + k * 0.38 - 0.04, cy - 0.05, cx + k * 0.38 + 0.04, cy + 0.05, base + 2.6, base + 7, "#6b4a2c"]]), far = facesUs(1, 0) ? -1 : 1;
          post(far);
          tube([cx - 0.38, cy, base + 5.6], [cx + 0.38, cy, base + 5.6], 0.05, 0.05, "#8a5f38");
          line3([cx, cy, base + 5.6], [cx, cy, base + 3.6], 0.025, "#cdb98c"); drum(cx, cy, 0.09, base + 2.8, base + 3.7, "#7d5330", "#4a6a78");
          post(-far);
          const roof = Arena.TileArt.roofPaint("shingle").base.replace(/\s/g, "");
          const e = facesUs(1, 0) ? 0.5 : -0.5; face([[cx + e, cy - 0.42, base + 6.6], [cx + e, cy, base + 8.8], [cx + e, cy + 0.42, base + 6.6]], "#6b4a2c");
          for (const k of [facesUs(0, 1) ? 1 : -1]) for (let i = 0; i < 3; i++) {
            const lo = i / 3, hi = (i + 1) / 3, at = t => [cy + k * 0.42 * (1 - t), base + 6.6 + 2.2 * t];
            const [y0, z0] = at(lo), [y1, z1] = at(hi); face([[cx - 0.55, y0, z0], [cx + 0.55, y0, z0], [cx + 0.55, y1, z1], [cx - 0.55, y1, z1]], shade(roof, (sun(0, k) + 0.1) * (1 + i * 0.05)));
          }
          return;
        }
        case "fountain": {
          const r = big ? 0.92 : 0.46, tall = big ? 5.2 : 3.4;
          const water = "#6fa9c9"; basin(r, 1.9, water, 0.5);
          drum(cx, cy, r * 0.16, base + 1.4, base + tall, STONE);

          const p = P3(cx, cy, base + tall), q = P3(cx, cy, base + tall - 1.1), w = r * 0.42 * s * Math.SQRT2; ctx.setTransform(D);
          ctx.beginPath(); ctx.moveTo(p.x - w, p.y); ctx.quadraticCurveTo(p.x - w * 0.8, q.y + w * 0.35, q.x, q.y + w * 0.42); ctx.quadraticCurveTo(p.x + w * 0.8, q.y + w * 0.35, p.x + w, p.y); ctx.closePath();
          const gr = ctx.createLinearGradient(p.x - w, 0, p.x + w, 0); gr.addColorStop(0, shade(STONE, 1.1)); gr.addColorStop(1, shade(STONE, 0.6)); ctx.fillStyle = gr; ctx.fill(); ctx.strokeStyle = "rgba(20,14,8,.35)"; ctx.lineWidth = Math.max(0.5, s / 60); ctx.stroke();
          ctx.fillStyle = shade(STONE, 1.18); ctx.beginPath(); ctx.ellipse(p.x, p.y, w, w / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = water; ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.82, w * 0.4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "rgba(225,242,250,.75)"; ctx.lineCap = "round"; const f = P3(cx, cy, base + 1.4), jet = tall * 0.34 * ISO_FT * s;
          for (const [k, e] of [[-0.95, 0.1], [-0.55, 0.45], [0, 0.55], [0.55, 0.45], [0.95, 0.1]]) { ctx.lineWidth = Math.max(0.8, s * 0.035); ctx.beginPath(); ctx.moveTo(p.x + k * w * 0.95, p.y + e * w * 0.9); ctx.quadraticCurveTo(p.x + k * w * 1.4, p.y + e * w * 0.9, f.x + k * w * 1.5, f.y + e * w * 1.1); ctx.stroke(); }
          ctx.lineWidth = Math.max(1, s * 0.05); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - jet); ctx.stroke();
          for (const k of [-1, 1]) { ctx.beginPath(); ctx.moveTo(p.x, p.y - jet); ctx.quadraticCurveTo(p.x + k * w * 0.4, p.y - jet, p.x + k * w * 0.5, p.y); ctx.lineWidth = Math.max(0.7, s * 0.03); ctx.stroke(); }
          return;
        }
        case "table": {
          const x0 = pc.x + 0.1, y0 = pc.y + 0.1, x1 = pc.x + pc.w - 0.1, y1 = pc.y + pc.h - 0.1, wood = "#9b6a3a";
          const leg = (x, y) => [x, y, x + 0.09, y + 0.09, base, base + 2.4, "#5c3c20"];
          boxes([leg(x0 + 0.04, y0 + 0.04), leg(x1 - 0.13, y0 + 0.04), leg(x0 + 0.04, y1 - 0.13), leg(x1 - 0.13, y1 - 0.13)]);
          box(x0, y0, x1, y1, base + 2.4, base + 2.75, wood);
          const z = base + 2.75, wide = pc.w >= pc.h;
          for (const f of [0.25, 0.5, 0.75]) wide ? line3([x0, y0 + (y1 - y0) * f, z], [x1, y0 + (y1 - y0) * f, z], 0.012, "rgba(50,26,10,.4)") : line3([x0 + (x1 - x0) * f, y0, z], [x0 + (x1 - x0) * f, y1, z], 0.012, "rgba(50,26,10,.4)");

          const spot = k => [x0 + (x1 - x0) * (0.2 + 0.6 * hash(seed, k)), y0 + (y1 - y0) * (0.25 + 0.5 * hash(k, seed))];
          const put = [p => drum(...p, 0.1, z, z + 0.1, "#d8d2c4", "#eee9dc"), p => drum(...p, 0.055, z, z + 0.65, "#a9793f", "#f3ead0"), p => { drum(...p, 0.03, z, z + 0.7, "#efe6cf", "#fff7e0"); flame3([...p, z + 0.7], 0.7); }];
          [1, 2, 3].slice(0, pc.w * pc.h > 1 ? 3 : 2).map(k => [spot(k), put[(k + seed) % 3]]).sort((p, q) => depthOf(...p[0]) - depthOf(...q[0])).forEach(([p, f]) => f(p));
          return;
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

          const v = pc.dir === "v", bark = "#7a5636", r0 = 0.27, r1 = 0.21, z = base + r0 * 5 * 0.92, P = (t, a = 0, h = 0) => v ? [cx + a, pc.y + 0.08 + t * (pc.h - 0.16), z + h] : [pc.x + 0.08 + t * (pc.w - 0.16), cy + a, z + h];
          ctx.setTransform(D); ctx.strokeStyle = "transparent"; poly([P(0, -0.3), P(1, -0.3), P(1, 0.36), P(0, 0.36)].map(p => P3(p[0], p[1], base)), "rgba(0,0,0,.2)");
          const nearA = facesUs(v ? 1 : 0, v ? 0 : 1) ? 1 : -1;
          tube(P(0.62, -nearA * 0.1, 0.6), P(0.72, -nearA * 0.42, 2.6), 0.07, 0.045, bark, "#c9a26b");
          const T = tube(P(0), P(1), r0, r1, bark, "#d0a870"), endT = facesUs(v ? 0 : 1, v ? 1 : 0) ? 1 : 0, len = v ? pc.h : pc.w;

          const on = (t, a) => { const q = r0 + (r1 - r0) * t; return P(t, nearA * Math.cos(a) * q, Math.sin(a) * q * 5); };
          for (let i = 0; i < 8; i++) { const a = -0.5 + i * 0.36; for (let k = 0; k < len * 2; k++) { const t0 = (k + hash(seed, i, k) * 0.6) / (len * 2), t1 = Math.min(0.985, t0 + (0.25 + 0.3 * hash(k, i, seed)) / (len * 2) * 1.6); if (t0 < 0.97) line3(on(t0, a), on(t1, a), 0.022, i > 4 ? "rgba(255,220,170,.22)" : "rgba(35,18,8,.42)"); } }
          for (let i = 0; i < 3 * len; i++) {
            const t = 0.08 + 0.84 * hash(seed, i, 1), a = 0.9 + 1.1 * hash(seed, i, 2), p = P3(...on(t, a)), q = s * (0.07 + 0.09 * hash(seed, i, 3));
            ctx.setTransform(D); ctx.fillStyle = ["#6f8c3f", "#86a34e", "#5d7836"][i % 3]; ctx.beginPath();
            for (let k = 0; k < 4; k++) { const dx = (k - 1.5) * q * 0.7, dy = dx * (v ? -0.5 : 0.5); ctx.moveTo(p.x + dx + q * 0.6, p.y + dy); ctx.ellipse(p.x + dx, p.y + dy, q * 0.6, q * 0.36, 0, 0, Math.PI * 2); } ctx.fill();
          }
          tube(P(0.34, nearA * 0.12, 0.7), P(0.27, nearA * 0.46, 2.3), 0.075, 0.05, bark, "#d0a870");
          tube(P(0.8, 0, 0.9), P(0.86, 0, 3), 0.05, 0.035, bark, "#c9a26b");

          ctx.setTransform(D); ctx.strokeStyle = "rgba(110,70,34,.7)"; ctx.lineWidth = Math.max(0.6, s * 0.018);
          for (const f of [0.78, 0.54, 0.3]) { const R = ring(P(endT), T.dx, T.dy, T.rb * f); ctx.beginPath(); R.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.stroke(); }
          return;
        }
      }
    }

    function thinWall(x, y) {
      const look = themed ? Arena.TileArt.lookAt(g, x, y) : null, base = g.floorFt?.(x, y) || 0, low = view3.walls === "low";
      if (look === "merlons" && base > 0) {
        const nb = Arena.TileArt.joins(g, x, y, look);
        if (!nb.n || !nb.e || !nb.s || !nb.w) return masonry(x, y, base);
      }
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
        const stone = STONE;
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

    const hash = (...v) => { let h = 2166136261; for (const n of v) h = Math.imul(h ^ (Math.round(n * 16) + 7919), 16777619); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

    const turned = (dx, dy) => { const [a, b] = rotFwd(dx, dy), [c, d] = rotFwd(0, 0); return [a - c, b - d]; };
    const facesUs = (nx, ny) => { const [u, v] = turned(nx, ny); return u + v > 0.001; };

    const sun = (nx, ny) => { const [u, v] = turned(nx, ny), l = Math.hypot(u, v) || 1; return 0.84 - 0.22 * u / l + 0.05 * v / l; };
    const hairX = 0.9 / s, hairZ = 0.9 / (ISO_FT * s);

    function facet(a, b, zb) {
      let p = P3(a[0], a[1], zb), q = P3(b[0], b[1], zb);
      if (p.x > q.x) [p, q] = [q, p];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      ctx.setTransform(D.multiply(new DOMMatrix([(q.x - p.x) / len, (q.y - p.y) / len, 0, -ISO_FT * s, p.x, p.y])));
      return len;
    }
    const bar = (x, z, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x, z, w, h); };

    const shadeOver = (nx, ny) => `rgba(16,12,30,${Math.max(0, 0.98 - sun(nx, ny)).toFixed(3)})`;

    function courses(len, z0, z1, stone, salt = 0, row = 1.667) {
      bar(-0.012, 0, len + 0.024, z1 - z0, stone);
      if (S < 14) return;
      const first = Math.floor(z0 / row), last = Math.ceil(z1 / row), step = 0.5;
      for (let r = first; r < last; r++) {
        const lo = Math.max(z0, r * row) - z0, hi = Math.min(z1, (r + 1) * row) - z0;
        if (hi - lo < 0.05) continue;
        for (let k = -1; k * step < len; k++) {
          const xa = Math.max(0, k * step + (r % 2 ? step / 2 : 0)), xb = Math.min(len, (k + 1) * step + (r % 2 ? step / 2 : 0));
          if (xb <= xa) continue;
          const t = hash(r, k, salt);
          if (t > 0.72) bar(xa, lo, xb - xa, hi - lo, "rgba(255,250,235,.13)"); else if (t < 0.22) bar(xa, lo, xb - xa, hi - lo, "rgba(40,34,28,.11)");
          if (xa > 0.001) bar(xa, lo, hairX, hi - lo, "rgba(50,44,36,.3)");
        }
        if (lo > 0) bar(0, lo, len, hairZ, "rgba(50,44,36,.34)");
      }
    }

    function prism(pts, zb, zt, colour, { top = null, side = null, open = null, line = true } = {}) {
      const n = pts.length;
      let area = 0;
      for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
      const w = area > 0 ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n], nx = (q[1] - p[1]) * w, ny = (p[0] - q[0]) * w;
        if (!facesUs(nx, ny) || (open && !open(i))) continue;
        if (side) { const len = facet(p, q, zb); side(len, i); bar(-0.012, 0, len + 0.024, zt - zb, shadeOver(nx, ny)); }
        else { const c = shade(colour, sun(nx, ny)); ctx.setTransform(D); ctx.strokeStyle = line ? "rgba(20,14,8,.4)" : c; ctx.lineWidth = Math.max(0.5, s / 60); ctx.lineJoin = "round"; poly([P3(...p, zb), P3(...q, zb), P3(...q, zt), P3(...p, zt)], c); }
      }
      const c = top || shade(colour, 1.1);
      ctx.setTransform(D); ctx.strokeStyle = line ? "rgba(20,14,8,.4)" : c; ctx.lineWidth = Math.max(0.5, s / 60);
      poly(pts.map(p => P3(...p, zt)), c);
    }

    function rim(x, y, h, colour = "rgba(30,24,18,.45)") {
      for (const [dx, dy] of DIRS) {
        const lower = !g.inBounds(x + dx, y + dy) || (standFt(g, x + dx, y + dy) < h - 0.01 && !g.doorAt?.(x + dx, y + dy));
        if (!lower) continue;
        const a = [x + (dx > 0 ? 1 : 0), y + (dy > 0 ? 1 : 0)], b = dx ? [a[0], a[1] + 1] : [a[0] + 1, a[1]];
        line3([...a, h], [...b, h], 0.02, colour);
      }
    }
    const lowerAt = (x, y, h) => !g.inBounds(x, y) || standFt(g, x, y) < h - 0.01;

    const sideOf = (x, y, dx, dy) => dx ? [[x + (dx > 0), y], [x + (dx > 0), y + 1]] : [[x, y + (dy > 0)], [x + 1, y + (dy > 0)]];

    const night = themed && Arena.TileArt.isDark(), tone = c => night ? shade(c, 0.7) : c;
    const STONE = tone("#aaa498");
    const CORNERS = [[1, 1, 1, Math.PI, 1.5 * Math.PI], [2, 0, 1, 1.5 * Math.PI, 2 * Math.PI], [4, 0, 0, 0, Math.PI / 2], [8, 1, 0, Math.PI / 2, Math.PI]];
    const ARC = 8;

    function roundOf(x, y) {
      if (!g.roundCorners || !Arena.TileArt.isRoundable(g, x, y)) return null;
      const mask = Arena.TileArt.roundedCorners(g, x, y), c = CORNERS.find(k => k[0] === mask);
      return c ? { cx: x + c[1], cy: y + c[2], a0: c[3] } : null;
    }
    const arcAt = (r, f, rad) => { const a = r.a0 + f * Math.PI / 2; return [r.cx + Math.cos(a) * rad, r.cy + Math.sin(a) * rad]; };

    function masonry(x, y, h) {
      const look = Arena.TileArt.lookAt(g, x, y), round = roundOf(x, y), side = (len, z0 = 0) => courses(len, z0, h, STONE, x * 3 + y * 7);
      if (round) {
        for (let i = 0; i < ARC; i++) {
          const a = arcAt(round, i / ARC, 1), b = arcAt(round, (i + 1) / ARC, 1), m = arcAt(round, (i + 0.5) / ARC, 1), n = [m[0] - round.cx, m[1] - round.cy];
          if (!facesUs(...n)) continue;
          const len = facet(a, b, 0); courses(len, 0, h, STONE, i); bar(-0.012, 0, len + 0.024, h, shadeOver(...n));
        }
      } else for (const [dx, dy] of DIRS) if (facesUs(dx, dy) && lowerAt(x + dx, y + dy, h)) { const len = facet(...sideOf(x, y, dx, dy), 0); side(len); bar(-0.012, 0, len + 0.024, h, shadeOver(dx, dy)); }

      let from = [x, y];
      if (look === "merlons") {
        from = null;
        for (const [dx, dy] of [...DIRS, [1, 1], [-1, 1], [1, -1], [-1, -1]]) if (!from && g.inBounds(x + dx, y + dy) && g.get(x + dx, y + dy) === "floor" && (g.floorFt(x + dx, y + dy) || 0) >= h - 0.01) from = [x + dx, y + dy];
      } else if (look === "battlement") from = null;
      ctx.setTransform(lift(h)); ctx.save(); ctx.translate(x * S, y * S);
      if (round) { ctx.beginPath(); ctx.moveTo((round.cx - x) * S, (round.cy - y) * S); ctx.arc((round.cx - x) * S, (round.cy - y) * S, S, round.a0, round.a0 + Math.PI / 2); ctx.closePath(); ctx.clip(); }
      ctx.fillStyle = Arena.TileArt.flat(from ? Arena.TileArt.lookAt(g, ...from) : "wall-walk") || STONE; ctx.fillRect(-0.7, -0.7, S + 1.4, S + 1.4);
      if (from) art(...from);
      else { ctx.fillStyle = "rgba(60,50,40,.3)"; for (const f of [0, 0.5]) { ctx.fillRect(0, f * S, S, 1); ctx.fillRect((f + 0.25) * S, f * S, 1, S / 2); } }
      ctx.restore();
      if (look === "merlons" || look === "battlement") parapet(x, y, h, round);
      else rim(x, y, h);
    }

    function parapet(x, y, z, round) {
      const low = view3.walls === "low", T = 0.26, sill = z + (low ? 1.2 : 2), top = z + (low ? 2 : 4.2), list = [];
      const add = (pts, tooth) => {
        const d = depthOf(pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length);
        list.push({ d, z: tooth ? 1 : 0, pts, tooth });
      };
      if (round) {
        const quad = (f0, f1) => [arcAt(round, f0, 1), arcAt(round, f1, 1), arcAt(round, f1, 1 - T), arcAt(round, f0, 1 - T)];
        for (let i = 0; i < 9; i++) add(quad(i / 9, (i + 1) / 9), false);
        for (let i = 0; i < 3; i++) add([arcAt(round, (i + 0.16) / 3, 1), arcAt(round, (i + 0.5) / 3, 1), arcAt(round, (i + 0.84) / 3, 1), arcAt(round, (i + 0.84) / 3, 1 - T), arcAt(round, (i + 0.5) / 3, 1 - T), arcAt(round, (i + 0.16) / 3, 1 - T)], true);
      } else {
        const nb = Arena.TileArt.joins(g, x, y, Arena.TileArt.lookAt(g, x, y)), open = { "0,-1": !nb.n, "1,0": !nb.e, "0,1": !nb.s, "-1,0": !nb.w };
        for (const [dx, dy] of DIRS) {
          if (!open[`${dx},${dy}`]) continue;

          const before = open[dx ? "0,-1" : "-1,0"], after = open[dx ? "0,1" : "1,0"];
          const quad = (a, b) => { const lo = dx > 0 || dy > 0 ? 1 - T : 0, hi = lo + T; return dx ? [[x + lo, y + a], [x + hi, y + a], [x + hi, y + b], [x + lo, y + b]] : [[x + a, y + lo], [x + b, y + lo], [x + b, y + hi], [x + a, y + hi]]; };
          for (const k of [0, 1]) {

            const a = k * 0.5 + (dx && !k && before ? T : 0), b = (k + 1) * 0.5 - (dx && k && after ? T : 0);
            add(quad(a, b), false);
            const ta = !k && before ? a : k * 0.5 + 0.075, tb = k && after ? b : k * 0.5 + 0.425;
            if (tb > ta) add(quad(ta, tb), true);
          }
        }
      }
      list.sort((p, q) => p.d - q.d || p.z - q.z);
      for (const it of list) {
        if (!it.tooth) { prism(it.pts, z, sill, STONE, { line: false, top: shade(STONE, 0.97) }); continue; }
        prism(it.pts, sill, top - 0.3, STONE);
        const mx = it.pts.reduce((a, p) => a + p[0], 0) / it.pts.length, my = it.pts.reduce((a, p) => a + p[1], 0) / it.pts.length;
        prism(it.pts.map(p => [mx + (p[0] - mx) * 1.08, my + (p[1] - my) * 1.08]), top - 0.3, top, shade(STONE, 1.08), { top: shade(STONE, 1.2) });
      }
    }

    function stairs(x, y, h) {
      const down = Arena.TileArt.joins(g, x, y, "stairs").down || "s", dir = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[down], list = [];
      for (let i = 0; i < 4; i++) {
        const a = i / 4, b = (i + 1) / 4, z = h - i * 1.25;
        const q = dir[0] ? [dir[0] > 0 ? x + a : x + 1 - b, y, dir[0] > 0 ? x + b : x + 1 - a, y + 1] : [x, dir[1] > 0 ? y + a : y + 1 - b, x + 1, dir[1] > 0 ? y + b : y + 1 - a];
        list.push({ d: depthOf((q[0] + q[2]) / 2, (q[1] + q[3]) / 2), q, z });
      }
      list.sort((p, q) => p.d - q.d);
      for (const { q, z } of list) prism([[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]], 0, z, STONE, { side: len => courses(len, 0, z, STONE, x + y), top: shade(STONE, 1.16) });
    }

    function rock(x, y, h) {
      const same = (nx, ny) => g.inBounds(nx, ny) && g.get(nx, ny) === "wall" && standFt(g, nx, ny) >= h - 0.01;
      const base = Arena.TileArt.flat("cave") || STONE, rings = [[], [], []], sides = [];

      const C = [[0, 0], [1, 0], [1, 1], [0, 1]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = C[i], [bx, by] = C[(i + 1) % 4], [nx, ny] = N[i], ex = bx - ax, ey = by - ay;
        if (!g.inBounds(x + nx, y + ny) || same(x + nx, y + ny)) { for (const r of rings) r.push([x + ax, y + ay]); sides.push(g.inBounds(x + nx, y + ny) ? null : [nx, ny]); continue; }
        const prevOpen = !same(x - ex, y - ey) && g.inBounds(x - ex, y - ey), nextOpen = !same(x + ex, y + ey) && g.inBounds(x + ex, y + ey);
        const inset = (px, py, lvl) => (0.02 + 0.13 * hash(px, py, lvl)) + lvl * 0.035;
        const steps = [prevOpen ? 0.2 : 0, 0.36, 0.68, nextOpen ? 0.8 : null].filter(t => t != null);
        for (const t of steps) {
          const px = x + ax + ex * t, py = y + ay + ey * t;

          const inside = t === 0 && same(x - ex + nx, y - ey + ny);
          rings.forEach((r, lvl) => { const d = inside ? 0 : inset(px, py, lvl); r.push([px - nx * d, py - ny * d]); });
          sides.push([nx, ny]);
        }

        if (!nextOpen) {
          const px = x + bx, py = y + by, inside = same(x + ex + nx, y + ey + ny);
          rings.forEach((r, lvl) => { const d = inside || !g.inBounds(x + ex, y + ey) ? 0 : inset(px, py, lvl); r.push([px - nx * d, py - ny * d]); });
          sides.push(null);
        }
      }
      const n = rings[0].length, Z = [0, h * (0.42 + 0.2 * hash(x, y, 9)), h];
      ctx.lineJoin = "round";
      for (let lvl = 0; lvl < 2; lvl++) for (let i = 0; i < n; i++) {
        if (!sides[i]) continue;
        const j = (i + 1) % n, a = rings[lvl][i], b = rings[lvl][j], c = rings[lvl + 1][j], d = rings[lvl + 1][i], nx = b[1] - a[1], ny = a[0] - b[0];
        if (Math.hypot(nx, ny) < 0.001 || !facesUs(...sides[i]) && !facesUs(nx, ny)) continue;
        const col2 = shade(base, sun(nx, ny) * (g.inBounds(x + sides[i][0], y + sides[i][1]) ? (0.86 + 0.2 * hash(a[0], a[1], lvl)) * (lvl ? 1.04 : 0.88) : 0.9 + 0.05 * hash(x, y, lvl) - (lvl ? 0 : 0.07)));
        ctx.setTransform(D); ctx.strokeStyle = shade(base, sun(nx, ny) * 0.72); ctx.lineWidth = Math.max(0.5, s / 70);
        poly([P3(...a, Z[lvl]), P3(...b, Z[lvl]), P3(...c, Z[lvl + 1]), P3(...d, Z[lvl + 1])], col2);
      }
      ctx.save(); ctx.setTransform(lift(h));
      ctx.beginPath(); rings[2].forEach(([px, py], i) => i ? ctx.lineTo(px * S, py * S) : ctx.moveTo(px * S, py * S)); ctx.closePath();
      ctx.fillStyle = base; ctx.fill(); ctx.strokeStyle = base; ctx.lineWidth = 1.2; ctx.stroke(); ctx.clip();
      ctx.translate(x * S, y * S); Arena.TileArt.rockTop(ctx, x, y, S, dpr);
      ctx.restore();
      for (let i = 0; i < n; i++) if (sides[i]) line3([...rings[2][i], h], [...rings[2][(i + 1) % n], h], 0.02, shade(base, 1.22));
    }

    function woodWall(x, y, h, zb = 0) {
      const wood = tone("#8a6644"), post = tone("#543a26");
      const isWall = (nx, ny) => g.inBounds(nx, ny) && (g.get(nx, ny) === "wall" || g.doorAt?.(nx, ny));
      for (const [dx, dy] of DIRS) {
        if (!facesUs(dx, dy) || !lowerAt(x + dx, y + dy, h)) continue;
        const ends = sideOf(x, y, dx, dy); facet(...ends, zb);
        bar(-0.012, 0, 1.024, h - zb, wood);
        for (let r = 0; r * 1.6 < h - zb; r++) {
          const lo = r * 1.6, hi = Math.min(h - zb, lo + 1.6), t = hash(r, dx ? y >> 1 : x >> 1, dx * 3 + dy);
          bar(-0.012, lo, 1.024, hi - lo, t > 0.5 ? `rgba(255,225,180,${(t - 0.5) * 0.22})` : `rgba(30,14,4,${(0.5 - t) * 0.3})`);
          bar(0, lo, 1, hairZ, "rgba(30,16,6,.45)");
          if (hash(r, x, y) > 0.72) bar(0.2 + hash(r, y, x) * 0.6, lo, hairX, hi - lo, "rgba(30,16,6,.45)");
        }

        const [a, b] = ends, flip = P3(...a, 0).x > P3(...b, 0).x, along = dx ? [0, 1] : [1, 0];
        const endA = !isWall(x - along[0], y - along[1]), endB = !isWall(x + along[0], y + along[1]), beat = ((dx ? y : x) % 3) === 0;
        if (flip ? endB : endA) bar(-0.01, 0, 0.12, h - zb, post);
        if (flip ? endA : endB) bar(0.89, 0, 0.12, h - zb, post);
        if (beat && !endA && !endB) bar(0.44, 0, 0.12, h - zb, post);
        if (!zb) { bar(-0.012, 0, 1.024, 0.55, post); bar(-0.012, 0.55, 1.024, hairZ, "rgba(255,230,190,.25)"); }
        if (h - zb > 1) bar(-0.012, h - zb - 0.7, 1.024, 0.7, post);
        const outer = !g.inBounds(x - dx, y - dy);
        if (outer && !zb && h >= 10 && ((dx ? y : x) % 3) === 1 && !endA && !endB && g.inBounds(x + dx, y + dy) && S >= 14) glazing(0.27, 3.6, 0.46, 3.8, post);
        bar(-0.012, 0, 1.024, h - zb, shadeOver(dx, dy));
      }
      ctx.setTransform(lift(h)); ctx.fillStyle = tone("#6b4c33"); ctx.fillRect(x * S - 0.7, y * S - 0.7, S + 1.4, S + 1.4);
      ctx.fillStyle = "rgba(255,225,180,.09)"; const lengthways = isWall(x - 1, y) || isWall(x + 1, y);
      for (const f of [0.2, 0.55, 0.8]) lengthways ? ctx.fillRect(x * S, (y + f) * S, S, S * 0.06) : ctx.fillRect((x + f) * S, y * S, S * 0.06, S);
      rim(x, y, h, tone("#a98660"));
    }

    function glazing(x, z, w, h, frame) {
      bar(x - 0.04, z - 0.35, w + 0.08, h + 0.7, frame);
      bar(x, z, w, h, night ? "#f0c873" : "#5d7d8c");
      ctx.fillStyle = night ? "rgba(255,245,210,.4)" : "rgba(225,240,245,.4)";
      ctx.beginPath(); ctx.moveTo(x, z + h * 0.45); ctx.lineTo(x + w * 0.55, z + h); ctx.lineTo(x + w * 0.9, z + h); ctx.lineTo(x, z + h * 0.1); ctx.fill();
      bar(x + w / 2 - 0.012, z, 0.024, h, frame); bar(x, z + h * 0.55, w, 0.2, frame);
      bar(x - 0.07, z - 0.55, w + 0.14, 0.4, shade(frame, 1.5));
    }

    const tiles = new Map();

    function covering(material, f) {
      const N = Math.max(12, Math.min(128, Math.round(s * dpr * 1.3))), key = `${material}|${f.toFixed(2)}|${N}`;
      let cv = tiles.get(key);
      if (cv) return [cv, N];
      const C = Arena.TileArt.roofPaint(material), c0 = shade(C.base.replace(/\s/g, ""), f * 1.12), ln = shade(C.line.replace(/\s/g, ""), f * 1.1), hi = shade(C.ridge.replace(/\s/g, ""), f * 1.05);
      cv = document.createElement("canvas"); cv.width = cv.height = N;
      const c = cv.getContext("2d"), rows = material === "thatch" ? 3 : 4, cols = material === "thatch" ? 0 : 4, px = Math.max(1, N / 40);
      c.fillStyle = c0; c.fillRect(0, 0, N, N);
      for (let r = 0; r < rows; r++) {
        const y0 = r * N / rows, rh = N / rows;
        if (cols) for (let k = -1; k <= cols; k++) {
          const x0 = (k + (r % 2) * 0.5) * N / cols, t = hash(r, (k + cols) % cols, material.length);
          c.fillStyle = t > 0.6 ? hi : ln; c.globalAlpha = t > 0.6 ? (t - 0.6) * 0.7 : t < 0.3 ? (0.3 - t) * 0.6 : 0; c.fillRect(x0, y0, N / cols, rh); c.globalAlpha = 0.75;
          c.fillStyle = ln;
          if (material === "terracotta") { c.beginPath(); c.arc(x0 + N / cols / 2, y0 + rh - N / cols * 0.42, N / cols / 2, 0, Math.PI); c.strokeStyle = ln; c.lineWidth = px; c.stroke(); c.fillRect(x0, y0, px * 0.8, rh * 0.6); }
          else c.fillRect(x0, y0, px, rh);
          c.globalAlpha = 1;
        } else {
          c.strokeStyle = ln; c.lineWidth = px * 0.8; c.globalAlpha = 0.5;
          for (let k = 0; k < 16; k++) { const x0 = (k + hash(k, r) * 0.7) * N / 16, l = rh * (0.4 + 0.5 * hash(r, k, 3)); c.beginPath(); c.moveTo(x0, y0 + rh - l); c.lineTo(x0 + px, y0 + rh); c.stroke(); }
          c.globalAlpha = 1;
        }
        if (material !== "terracotta") { c.fillStyle = ln; c.globalAlpha = material === "thatch" ? 0.55 : 0.9; c.fillRect(0, y0 + rh - px * 1.2, N, px * 1.2); c.globalAlpha = 1; }
      }
      tiles.set(key, cv);
      return [cv, N];
    }

    function doorOf(b, sh) {
      if (sh.doorSet) return sh.front;
      sh.doorSet = true;
      let best = null, score = -1;
      for (const q of sh.front.sides) {
        if (!g.inBounds(q.x + q.dx, q.y + q.dy) || !["floor", "difficult"].includes(g.get(q.x + q.dx, q.y + q.dy))) continue;
        let room = 0;
        for (let k = 1; k <= 5; k++) { const X = q.x + q.dx * k, Y = q.y + q.dy * k; if (!g.inBounds(X, Y) || g.get(X, Y) === "wall") break; room++; }
        const sc = room * 2 + (q.edge ? 0 : 1) + (q.dy > 0 || q.dx > 0 ? 0.5 : 0) + hash(q.x, q.y, 5) * 0.4;
        if (sc > score) { score = sc; best = q; }
      }
      if (best) sh.front.set(`${best.x},${best.y},${best.dx},${best.dy}`, "door");
      return sh.front;
    }

    function house(x, y, b) {
      const sh = roofShape(b), H = standFt(g, x, y), Z = (px, py) => H + sh.k * sh.dist(px, py), front = doorOf(b, sh);
      const has = (nx, ny) => b.cells.has(ny * 100000 + nx), beam = tone("#5b4330"), plaster = tone("#e9dfc8"), fancy = S >= 14;
      for (const [dx, dy] of DIRS) {
        if (has(x + dx, y + dy) || !facesUs(dx, dy)) continue;
        const ends = sideOf(x, y, dx, dy), mid = [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2];
        const isGable = sh.gable && (sh.gable === "x" ? dx : dy) !== 0;
        const left = P3(...ends[0], 0).x < P3(...ends[1], 0).x ? ends : [ends[1], ends[0]];
        facet(...ends, 0);
        const kind = front.get(`${x},${y},${dx},${dy}`);
        const zl = Z(...left[0]), zm = Z(...mid), zr = Z(...left[1]);
        const outline = () => { ctx.beginPath(); ctx.moveTo(-0.01, 0); ctx.lineTo(1.01, 0); ctx.lineTo(1.01, zr); ctx.lineTo(0.5, zm); ctx.lineTo(-0.01, zl); ctx.closePath(); };
        ctx.save();
        if (isGable) { outline(); ctx.clip(); }
        const full = isGable ? Math.max(zl, zm, zr) : H;

        const along = [left[1][0] - left[0][0], left[1][1] - left[0][1]], cl = !has(x - along[0], y - along[1]), cr = !has(x + along[0], y + along[1]);
        if (sh.wall === "stone") {
          courses(1, 0, full, tone("#b7ae9d"), x * 5 + y * 3);
          if (fancy) for (let r = 0; r < H / 1.667; r++) { const w = r % 2 ? 0.12 : 0.2; if (cl) bar(-0.01, r * 1.667, w, 1.55, shade(STONE, 1.18)); if (cr) bar(1.01 - w, r * 1.667, w, 1.55, shade(STONE, 1.18)); }
        } else {
          bar(-0.012, 0, 1.024, full, plaster);
          courses(1, 0, 1.6, STONE, x + y);
          bar(-0.012, 1.6, 1.024, 0.5, beam); bar(-0.012, H - 0.8, 1.024, 0.8, beam);
          bar(-0.012, 1.6, cl ? 0.13 : 0.05, H - 1.6, beam); bar(cr ? 0.88 : 0.962, 1.6, cr ? 0.13 : 0.05, H - 1.6, beam);
          const brace = (x0, z0, x1, z1, w = 0.07) => { ctx.fillStyle = beam; ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x0 + w, z0); ctx.lineTo(x1 + w, z1); ctx.lineTo(x1, z1); ctx.fill(); };
          if (kind === "wall") { brace(0.05, 2, 0.45, H - 0.8); brace(0.88, 2, 0.48, H - 0.8); }
          if (isGable) {
            if (Math.abs(zl - zr) > 0.1) { const up = zr > zl; brace(up ? 0.55 : 0.4, H, up ? 0.93 : 0.02, H + 2.2, 0.06); bar(up ? 0.93 : 0, H, 0.07, 9, beam); }
            else bar(0.465, H, 0.07, 9, beam);
            bar(-0.012, H + 3.6, 1.024, 0.45, beam);
          }
        }
        if (fancy && kind === "window") {
          const W = 0.34, X = 0.5 - W / 2;
          for (const sx of [X - 0.17, X + W + 0.035]) { bar(sx, 3.7, 0.135, 3.7, tone(sh.trim)); for (let q = 0; q < 5; q++) bar(sx + 0.02, 4.1 + q * 0.65, 0.095, 0.16, "rgba(0,0,0,.28)"); }
          glazing(X, 3.8, W, 3.4, beam);
          if (hash(x, y, dx, dy) > 0.5) {
            bar(X - 0.05, 2.3, W + 0.1, 0.95, "#6b4a2c");
            for (let q = 0; q < 6; q++) { bar(X - 0.04 + q * 0.07, 3.1, 0.065, 0.55, "#5f8a3f"); bar(X - 0.03 + q * 0.07, 3.45 + (q % 2) * 0.25, 0.04, 0.35, tone(["#d9536b", "#f1c84b", "#f3eee2"][q % 3])); }
          }
        } else if (fancy && kind === "door") {
          const wd = tone(sh.trim);
          bar(0.24, 0, 0.52, 7.6, sh.wall === "stone" ? shade(STONE, 0.8) : beam); bar(0.29, 0.3, 0.42, 6.7, wd);
          for (const q of [0.375, 0.455, 0.54, 0.62]) bar(q, 0.3, hairX, 6.7, "rgba(0,0,0,.35)");
          for (const q of [1.6, 5.2]) bar(0.29, q, 0.3, 0.4, "#2f3135");
          bar(0.63, 3.2, 0.04, 0.6, "#d9b04c"); bar(0.2, 0, 0.6, 0.45, shade(STONE, 1.15));
          bar(0.2, 7.6, 0.6, 0.5, shade(beam, 1.4));
          bar(0.835, 5, 0.05, 1.5, "#2f3135"); bar(0.845, 5.25, 0.03, 0.9, "#ffd873");
        }
        if (!isGable) bar(-0.012, H - 1.5, 1.024, 1.5, "rgba(10,8,20,.22)");
        bar(-0.012, 0, 1.024, full, shadeOver(dx, dy));
        ctx.restore();
      }

      const cell = sh.cells.get(y * 100000 + x), E = 0.15, V = 0.1;
      const planes = cell.planes.map(p => ({ ...p, d: turned(p.gx, p.gy).reduce((a, q) => a + q, 0) })).sort((p, q) => q.d - p.d);
      for (const p of planes) {
        const O = P3(0, 0, H + sh.k * p.c), X = P3(1, 0, H + sh.k * (p.gx + p.c)), Y = P3(0, 1, H + sh.k * (p.gy + p.c));
        ctx.setTransform(D.multiply(new DOMMatrix([X.x - O.x, X.y - O.y, Y.x - O.x, Y.y - O.y, O.x, O.y])));
        const [cv, N] = covering(b.material, sun(-p.gx, -p.gy) + 0.12), pat = ctx.createPattern(cv, "repeat");
        pat.setTransform(new DOMMatrix([-p.gy / N, p.gx / N, -p.gx / N, -p.gy / N, 0, 0]));
        ctx.beginPath();
        const add = pts => { pts.forEach((q, i) => i ? ctx.lineTo(...q) : ctx.moveTo(...q)); ctx.closePath(); };
        for (const t of p.tris) {
          add(t);
          if (!sh.gable) continue;

          const [gx, gy] = sh.gable === "x" ? [1, 0] : [0, 1];
          for (const k of [-1, 1]) if (!has(x + gx * k, y + gy * k)) { const at = gx ? x + (k > 0) : y + (k > 0), e = t.filter(q => q[gx ? 0 : 1] === at); if (e.length === 2) add([e[0], e[1], [e[1][0] + gx * k * V, e[1][1] + gy * k * V], [e[0][0] + gx * k * V, e[0][1] + gy * k * V]]); }
        }
        const nx = -p.gx, ny = -p.gy;
        let eave = null;
        if (!has(x + nx, y + ny) && Math.abs(p.gx * (x + 0.5 + nx * 0.5) + p.gy * (y + 0.5 + ny * 0.5) + p.c) < 0.01) {
          const [a, c] = sideOf(x, y, nx, ny), ux = Math.abs(ny), uy = Math.abs(nx), over = sh.gable ? V : E;
          const ea = has(x - ux, y - uy) || has(x - ux + nx, y - uy + ny) ? 0 : over, ec = has(x + ux, y + uy) || has(x + ux + nx, y + uy + ny) ? 0 : over;
          const o0 = [a[0] + nx * E - ux * ea, a[1] + ny * E - uy * ea], o1 = [c[0] + nx * E + ux * ec, c[1] + ny * E + uy * ec];
          add([a, c, o1, o0]); eave = [o0, o1];
          if (sh.gable) { if (ea) add([a, o0, [a[0] - ux * ea, a[1] - uy * ea]]); if (ec) add([c, o1, [c[0] + ux * ec, c[1] + uy * ec]]); }
        }
        ctx.fillStyle = pat; ctx.fill(); ctx.strokeStyle = pat; ctx.lineWidth = 0.02; ctx.stroke();
        if (eave && facesUs(nx, ny)) {
          const z = H - sh.k * E, c = shade(Arena.TileArt.roofPaint(b.material).line.replace(/\s/g, ""), sun(nx, ny)); ctx.setTransform(D); ctx.strokeStyle = c; ctx.lineWidth = 0.5;
          poly([P3(...eave[0], z), P3(...eave[1], z), P3(...eave[1], z - (b.material === "thatch" ? 0.9 : 0.4)), P3(...eave[0], z - (b.material === "thatch" ? 0.9 : 0.4))], c);
        }

        if (sh.gable) {
          const [gx, gy] = sh.gable === "x" ? [1, 0] : [0, 1];
          for (const k of [-1, 1]) {
            if (has(x + gx * k, y + gy * k) || !facesUs(gx * k, gy * k)) continue;
            const off = (k > 0 ? 1 : 0) + V * k, at = t => gx ? [x + off, y + t] : [x + t, y + off];
            for (const [t0, t1] of [[0, 0.5], [0.5, 1]]) {
              const q0 = at(t0), q1 = at(t1), m = [(q0[0] + q1[0]) / 2 - gx * k * 0.2, (q0[1] + q1[1]) / 2 - gy * k * 0.2];
              const inHere = p.tris.some(t => { const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3; return Math.abs((gx ? cy : cx) - (gx ? m[1] : m[0])) < 0.26; });
              if (!inHere) continue;
              const zz = q => H + sh.k * (p.gx * q[0] + p.gy * q[1] + p.c), lo = t => { const e = t === 0 || t === 1; return e && !has(...(gx ? [x, y + (t ? 1 : -1)] : [x + (t ? 1 : -1), y])) ? (t ? E : -E) : 0; };
              const e0 = gx ? [q0[0], q0[1] + lo(t0)] : [q0[0] + lo(t0), q0[1]], e1 = gx ? [q1[0], q1[1] + lo(t1)] : [q1[0] + lo(t1), q1[1]];
              const c = shade(beam, 1.25 * sun(gx * k, gy * k)); ctx.setTransform(D); ctx.strokeStyle = c; ctx.lineWidth = 0.5;
              poly([P3(...e0, zz(e0)), P3(...e1, zz(e1)), P3(...e1, zz(e1) - 0.8), P3(...e0, zz(e0) - 0.8)], c);
            }
          }
        }
      }
      const paint = Arena.TileArt.roofPaint(b.material);
      for (const [m, n, valley] of cell.lines) line3([...m, Z(...m)], [...n, Z(...n)], valley ? 0.03 : 0.055, valley ? paint.line : paint.ridge);
    }

    function chimney(b) {
      const sh = roofShape(b), [x, y] = b.chimney, H = standFt(g, x, y), r = 0.17, cx = x + 0.5, cy = y + 0.5, top = H + sh.k * sh.dist(cx, cy) + 2.8, brick = tone("#9a6b58");
      const pts = [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]];
      for (let i = 0; i < 4; i++) {
        const p = pts[i], q = pts[(i + 1) % 4], nx = q[1] - p[1], ny = p[0] - q[0];
        if (!facesUs(nx, ny)) continue;
        const zp = H + sh.k * sh.dist(...p), zq = H + sh.k * sh.dist(...q); ctx.setTransform(D); ctx.strokeStyle = "rgba(20,14,8,.4)"; ctx.lineWidth = Math.max(0.5, s / 60);
        poly([P3(...p, zp), P3(...q, zq), P3(...q, top), P3(...p, top)], shade(brick, sun(nx, ny)));
        for (let z = Math.max(zp, zq) + 0.7; z < top; z += 0.7) line3([...p, z], [...q, z], 0.01, "rgba(40,20,14,.35)");
      }
      const e = 0.05; prism(pts.map(([a, c]) => [a + Math.sign(a - cx) * e, c + Math.sign(c - cy) * e]), top, top + 0.6, shade(STONE, 0.95));
      prism(pts.map(([a, c]) => [cx + (a - cx) * 0.6, cy + (c - cy) * 0.6]), top + 0.6, top + 0.65, "#2a2320", { top: "#2a2320" });
    }

    const ring = (c, dx, dy, r, n = 18) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, q = Math.cos(a) * r; return P3(c[0] - dy * q, c[1] + dx * q, c[2] + Math.sin(a) * r * 5); });

    function tube(a, b, ra, rb, colour, cap = null) {
      if (depthOf(a[0], a[1]) > depthOf(b[0], b[1])) { [a, b] = [b, a]; [ra, rb] = [rb, ra]; }
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
      const A = ring(a, dx, dy, ra), B = ring(b, dx, dy, rb), pa = P3(...a), pb = P3(...b), l = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1, nx = -(pb.y - pa.y) / l, ny = (pb.x - pa.x) / l;
      const ext = (R, k) => R.reduce((m, q) => (q.x * nx + q.y * ny) * k > (m.x * nx + m.y * ny) * k ? q : m), a0 = ext(A, 1), a1 = ext(A, -1), b0 = ext(B, 1), b1 = ext(B, -1);
      ctx.setTransform(D); ctx.strokeStyle = "rgba(20,14,8,.5)"; ctx.lineWidth = Math.max(0.5, s / 60); ctx.lineJoin = "round";
      poly(A, shade(colour, 0.7));
      const w = Math.max(ra, rb) * s * 1.3, up = ny < 0 ? 1 : -1, gr = ctx.createLinearGradient(pa.x + nx * w * up, pa.y + ny * w * up, pa.x - nx * w * up, pa.y - ny * w * up);
      gr.addColorStop(0, shade(colour, 1.15)); gr.addColorStop(0.35, shade(colour, 1.05)); gr.addColorStop(1, shade(colour, 0.55));
      poly([a0, b0, b1, a1], gr);
      poly(B, cap || shade(colour, 0.85));
      return { A, B, b, rb, dx, dy };
    }

    const beam3 = (a, b, w, colour) => { line3(a, b, w + 0.035, shade(colour, 0.45)); line3(a, b, w, colour); };

    function wheel(c, dx, dy, r, wood = "#7a5230") {
      const k = facesUs(dx, dy) ? 1 : -1, back = ring([c[0] - dx * 0.05 * k, c[1] - dy * 0.05 * k, c[2]], dx, dy, r, 22), out = ring([c[0] + dx * 0.05 * k, c[1] + dy * 0.05 * k, c[2]], dx, dy, r, 22), f = [c[0] + dx * 0.05 * k, c[1] + dy * 0.05 * k, c[2]];
      const inner = ring(f, dx, dy, r * 0.74, 22), path = R => { R.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); };
      ctx.setTransform(D); ctx.lineWidth = Math.max(0.5, s / 60); ctx.strokeStyle = "rgba(20,14,8,.6)";
      ctx.fillStyle = "#33383f"; ctx.beginPath(); path(back); path([...inner].reverse()); ctx.fill("evenodd");
      ctx.fillStyle = wood; ctx.beginPath(); path(out); path(inner); ctx.fill("evenodd"); ctx.stroke();
      const hub = P3(...f); ctx.strokeStyle = shade(wood, 0.8); ctx.lineWidth = Math.max(0.8, s * 0.045);
      for (let i = 0; i < 22; i += 22 / 8) { const q = inner[Math.floor(i)]; ctx.beginPath(); ctx.moveTo(hub.x, hub.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
      ctx.strokeStyle = "rgba(20,14,8,.6)"; ctx.lineWidth = Math.max(0.5, s / 60); poly(ring(f, dx, dy, r * 0.22, 10), "#4b5560");
    }

    function flame3(c, h, magic = false) {
      const p = P3(...c), t = h * ISO_FT * s, w = t * 0.42; ctx.setTransform(D);
      const glow = ctx.createRadialGradient(p.x, p.y - t * 0.4, 0, p.x, p.y - t * 0.4, t * 1.8); glow.addColorStop(0, magic ? "rgba(170,210,255,.5)" : "rgba(255,190,90,.5)"); glow.addColorStop(1, "rgba(255,190,90,0)");
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y - t * 0.4, t * 1.8, 0, Math.PI * 2); ctx.fill();
      for (const [f, c2] of magic ? [[1, "#6fa8f0"], [0.66, "#b9dbff"], [0.34, "#f6fbff"]] : [[1, "#e4611f"], [0.7, "#f79a2c"], [0.38, "#ffe58a"]]) {
        ctx.fillStyle = c2; ctx.beginPath(); ctx.moveTo(p.x + w * 0.1 * f, p.y - t * f);
        ctx.bezierCurveTo(p.x + w * 0.35 * f, p.y - t * 0.6 * f, p.x + w * f, p.y - t * 0.35 * f, p.x + w * 0.45 * f, p.y); ctx.lineTo(p.x - w * 0.45 * f, p.y);
        ctx.bezierCurveTo(p.x - w * 1.05 * f, p.y - t * 0.3 * f, p.x - w * 0.2 * f, p.y - t * 0.55 * f, p.x + w * 0.1 * f, p.y - t * f); ctx.fill();
      }
    }

    function lamp(l) {
      const cx = l.x + 0.5, cy = l.y + 0.5, z = g.floorFt?.(l.x, l.y) || 0, magic = l.type === "magic", iron = "#3b3f45";
      if (g.isWall(l.x, l.y)) {
        const d = DIRS.find(([dx, dy]) => facesUs(dx, dy) && g.inBounds(l.x + dx, l.y + dy) && !g.isWall(l.x + dx, l.y + dy)), h = standFt(g, l.x, l.y);
        const at = d && h >= 8 ? [cx + d[0] * 0.62, cy + d[1] * 0.62, 6] : [cx, cy, h + 1.4];
        if (d && h >= 8) beam3([cx + d[0] * 0.48, cy + d[1] * 0.48, 4.6], at, 0.04, iron);
        beam3([at[0], at[1], at[2] - 1.4], at, 0.05, "#6b4a2a");
        return void (l.lit && flame3(at, 1.9, magic));
      }
      switch (l.type) {
        case "campfire": {
          const stones = Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2; return [cx + Math.cos(a) * 0.36, cy + Math.sin(a) * 0.36]; }).sort((p, q) => depthOf(...p) - depthOf(...q)), mid = depthOf(cx, cy);
          for (const q of stones) if (depthOf(...q) < mid) drum(...q, 0.075, z, z + 0.55, "#8a857c", "#a39e94");
          for (const a of [0.4, 1.5, 2.6]) tube([cx - Math.cos(a) * 0.24, cy - Math.sin(a) * 0.24, z + 0.25], [cx + Math.cos(a) * 0.24, cy + Math.sin(a) * 0.24, z + 0.45], 0.05, 0.05, "#5a3a1e", "#b8925f");
          if (l.lit) flame3([cx, cy, z + 0.4], 3.2);
          for (const q of stones) if (depthOf(...q) >= mid) drum(...q, 0.075, z, z + 0.55, "#8a857c", "#a39e94");
          return;
        }
        case "brazier":
          drum(cx, cy, 0.1, z, z + 1.6, iron); drum(cx, cy, 0.27, z + 1.6, z + 2.5, "#33363b", l.lit ? "#e8642a" : "#26221f");
          return void (l.lit && flame3([cx, cy, z + 2.4], 2.6));
        case "candles":
          for (const [dx, dy, h] of [[-0.18, 0.02, 1], [0.12, -0.1, 1.4], [0.05, 0.16, 0.8]]) { drum(cx + dx, cy + dy, 0.045, z, z + h, "#efe6cf", "#fff7e0"); if (l.lit) flame3([cx + dx, cy + dy, z + h], 0.8); }
          return;
        case "lantern": case "lamp":
          drum(cx, cy, 0.16, z, z + 0.3, iron, iron); drum(cx, cy, 0.12, z + 0.3, z + 1.3, l.lit ? "#ffd977" : "#5a564e"); drum(cx, cy, 0.16, z + 1.3, z + 1.6, iron, iron);
          return void (l.lit && flame3([cx, cy, z + 0.4], 0.9));
        default:
          drum(cx, cy, 0.12, z, z + 0.3, "#5a3a1e", "#7a5230"); beam3([cx, cy, z + 0.2], [cx, cy, z + 3.6], 0.06, "#6b4a2a");
          return void (l.lit && flame3([cx, cy, z + 3.5], 2, magic));
      }
    }

    function railings(x, y) {
      const look = Arena.TileArt.lookAt(g, x, y), alongX = Arena.TileArt.bridgeAxis(g, x, y) === "x", wood = tone("#8b6740");
      const isBridge = (nx, ny) => g.inBounds(nx, ny) && Arena.TileArt.BRIDGES.has(Arena.TileArt.lookAt(g, nx, ny));
      for (const k of facesUs(alongX ? 0 : 1, alongX ? 1 : 0) ? [-1, 1] : [1, -1]) {
        if (alongX ? isBridge(x, y + k) : isBridge(x + k, y)) continue;
        const off = k < 0 ? 0.07 : 0.93, at = t => alongX ? [x + t, y + off] : [x + off, y + t];
        const slab = (t0, t1, w, z0, z1, c, top) => { const p = at(t0), q = at(t1); return alongX ? [p[0], p[1] - w, q[0], q[1] + w, z0, z1, c, top] : [p[0] - w, p[1], q[0] + w, q[1], z0, z1, c, top]; };
        if (look === "bridge-stone") { box(...slab(0, 1, 0.07, 0, 1.9, STONE)); box(...slab(0, 1, 0.095, 1.9, 2.3, shade(STONE, 1.08))); continue; }
        const first = !(alongX ? isBridge(x - 1, y) : isBridge(x, y - 1)), last = !(alongX ? isBridge(x + 1, y) : isBridge(x, y + 1)), broken = look === "bridge-broken";
        const posts = [first ? 0.06 : 0, ...(last ? [0.94] : [])];
        if (look === "bridge-rope") { for (const z of [1.3, 2.7]) { const n = 6; for (let i = 0; i < n; i++) { const f = t => z - 0.5 * Math.sin(t * Math.PI); line3([...at(i / n), f(i / n)], [...at((i + 1) / n), f((i + 1) / n)], 0.03, "#b59a68"); } } }
        else if (broken) { line3([...at(0), 2.3], [...at(0.35), 1.9], 0.05, wood); line3([...at(0.75), 1.5], [...at(1), 2.3], 0.05, wood); }
        else for (const z of [1.1, 2.3]) box(...slab(0, 1, 0.025, z, z + 0.3, wood));
        for (const t of posts) box(...slab(Math.max(0, t - 0.05), Math.min(1, t + 0.05), 0.05, 0, 2.9, shade(wood, 0.9)));
      }
    }

    function fireplace(x, y, h, pc) {
      const d = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[pc.facing || "s"], cx = x + 0.5, cy = y + 0.5, low = view3.walls === "low";
      const sq = (a0, a1, b0, b1) => { const f = (a, b) => [cx - d[1] * a + d[0] * b, cy + d[0] * a + d[1] * b]; return [f(a0, b0), f(a1, b0), f(a1, b1), f(a0, b1)]; };
      if (facesUs(...d)) {
        const H = h;
        prism(sq(-0.48, 0.48, 0.45, 0.62), 0, H, STONE, { side: len => courses(len, 0, H, STONE, 3, 1.2) });
        const ends = sq(-0.3, 0.3, 0.62, 0.62); facet(ends[0], ends[1], 0);
        const o = Math.min(3.8, H - 0.6);
        ctx.fillStyle = "#1d1613"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, o * 0.75); ctx.quadraticCurveTo(0.3, o * 1.25, 0.6, o * 0.75); ctx.lineTo(0.6, 0); ctx.fill();
        const f = [cx + d[0] * 0.63, cy + d[1] * 0.63];
        tube([f[0] - d[1] * 0.2, f[1] + d[0] * 0.2, 0.35], [f[0] + d[1] * 0.2, f[1] - d[0] * 0.2, 0.35], 0.05, 0.05, "#5a3a1e", "#b8925f");
        flame3([f[0], f[1], 0.5], Math.min(2.8, o * 0.7));
        prism(sq(-0.44, 0.44, 0.62, 0.86), 0, 0.3, shade(STONE, 0.95));
        if (!low) prism(sq(-0.54, 0.54, 0.45, 0.7), 5, 5.5, tone("#6b4c33"));
      }
      if (!low) { prism(sq(-0.4, 0.4, -0.3, 0.6), h, h + 2.2, STONE, { side: len => courses(len, h, h + 2.2, STONE, 1, 1.1) }); prism(sq(-0.46, 0.46, -0.36, 0.66), h + 2.2, h + 2.7, shade(STONE, 1.05)); prism(sq(-0.22, 0.22, -0.1, 0.36), h + 2.7, h + 2.72, "#241c18", { top: "#241c18" }); }
    }

    function counter3(x, y) {
      const base = g.floorFt?.(x, y) || 0, h = base + (view3.walls === "low" ? 1.5 : 3.2), wood = tone("#8a5c34"), isC = (nx, ny) => g.inBounds(nx, ny) && Arena.TileArt.lookAt(g, nx, ny) === "counter" && g.get(nx, ny) === "low";
      const wallish = (nx, ny) => isC(nx, ny) || (g.inBounds(nx, ny) && g.get(nx, ny) === "wall"), i = 0.08;
      const x0 = x + (wallish(x - 1, y) ? 0 : i), x1 = x + 1 - (wallish(x + 1, y) ? 0 : i), y0 = y + (wallish(x, y - 1) ? 0 : i), y1 = y + 1 - (wallish(x, y + 1) ? 0 : i);
      const edges = [!isC(x, y - 1), !isC(x + 1, y), !isC(x, y + 1), !isC(x - 1, y)];
      prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], base, h - 0.35, wood, { open: k => edges[k], side: len => {
        bar(-0.012, 0, len + 0.024, h - base, wood); bar(0, 0, len, 0.4, "rgba(0,0,0,.35)");
        const z = 0.7, H = h - base - 1.4; if (H > 0.4) { bar(0.1, z, len - 0.2, H, "rgba(0,0,0,.22)"); bar(0.14, z + 0.2, len - 0.28, H - 0.3, "rgba(255,220,170,.14)"); }
      } });
      const o = 0.07;
      prism([[x0 - (x0 > x ? o : 0), y0 - (y0 > y ? o : 0)], [x1 + (x1 < x + 1 ? o : 0), y0 - (y0 > y ? o : 0)], [x1 + (x1 < x + 1 ? o : 0), y1 + (y1 < y + 1 ? o : 0)], [x0 - (x0 > x ? o : 0), y1 + (y1 < y + 1 ? o : 0)]], h - 0.35, h, tone("#a8713f"), { open: k => edges[k], line: false });
      const t = hash(x, y, 2), mx = x + 0.3 + t * 0.4, my = y + 0.3 + hash(y, x, 4) * 0.4;
      if (t > 0.5) { drum(mx, my, 0.07, h, h + 0.8, "#b98a4e", "#f1e6c8"); } else { drum(mx, my, 0.05, h, h + 0.9, "#3f6b4a"); drum(mx, my, 0.02, h + 0.9, h + 1.4, "#3f6b4a", "#c9a06a"); }
    }

    function doorFace(dr, along, cx, cy, h, colour) {
      if (S < 14) return;
      let a, b, n;
      if (dr.open) {
        n = along === "x" ? [1, 0] : [0, 1];
        const k = facesUs(...n) ? -0.28 : -0.4;
        [a, b] = along === "x" ? [[cx + k, cy + 0.02], [cx + k, cy + 0.74]] : [[cx + 0.02, cy + k], [cx + 0.74, cy + k]];
      } else {
        n = along === "x" ? [0, 1] : [1, 0];
        const k = facesUs(...n) ? 0.07 : -0.07;
        [a, b] = along === "x" ? [[cx - 0.4, cy + k], [cx + 0.4, cy + k]] : [[cx + k, cy - 0.4], [cx + k, cy + 0.4]];
      }
      if (!facesUs(...n)) n = [-n[0], -n[1]];
      const len = facet(a, b, 0), iron = "#30343a";
      switch (dr.material) {
        case "glass":
          for (const f of [0, 0.31, 0.63, 0.94]) bar(len * f, 0, len * 0.06, h, "#5b4330");
          for (const f of [0, 0.33, 0.64, 0.95]) bar(0, h * f, len, 0.32, "#5b4330");
          return;
        case "stone":
          bar(len * 0.14, h * 0.1, len * 0.72, h * 0.8, "rgba(0,0,0,.2)"); bar(len * 0.19, h * 0.13, len * 0.62, h * 0.74, "rgba(255,255,255,.16)"); bar(len * 0.44, h * 0.42, len * 0.12, 0.7, "rgba(0,0,0,.4)");
          return;
        case "metal":
          for (const f of [0.06, 0.48, 0.9]) { bar(0, h * f, len, 0.45, "#3d454f"); for (let i = 0; i < 6; i++) bar(len * (0.06 + i * 0.17), h * f + 0.12, 0.03, 0.2, "#aab4bf"); }
          break;
        default:
          for (let i = 0; i < 5; i++) { if (i) bar(len * i / 5, 0, hairX, h, "rgba(30,14,4,.55)"); if (i % 2) bar(len * i / 5, 0, len / 5, h, "rgba(255,220,170,.08)"); }
          for (const f of [0.14, 0.76]) { bar(0, h * f, len * 0.78, 0.42, iron); bar(len * 0.7, h * f - 0.15, 0.05, 0.72, iron); }
      }
      bar(len * 0.84, h * 0.45, 0.05, 0.75, "#d1a94c");
      bar(0, 0, len, h, `rgba(16,12,30,${Math.max(0, 0.8 - sun(...n)).toFixed(3)})`);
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
      if (dr.kind !== "portcullis") doorFace(dr, along, cx, cy, top * 0.97, colour);

      if (wh > top) block(dr.x, dr.y, wh, top, null, wallNb);
    }
    const woodOrBlock = (x, y, h) => (Arena.TileArt.lookAt(g, x, y) === "fireplace" && Arena.TileArt.themeOf(g).wall === "wood") ? woodWall(x, y, h) : block(x, y, h);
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
    const key = [amb, !!iso, g.theme, view.x0, view.y0, view.x1, view.y1, g.width, g.doors?.size ? g.rev : 0, ...zones.map(z => z.id + ":" + JSON.stringify(b.zoneCenter(z))),
      ...sources.map(s => `${s.at.x},${s.at.y},${s.at.z || 0},${s.bright},${s.dim}`)].join("|");
    if (lightCache.key !== key || lightCache.grid !== g) {
      const cells = [];
      for (let y = view.y0; y <= view.y1; y++) for (let x = view.x0; x <= view.x1; x++) {

        if (g.isWall(x, y) && !(iso && (g.theme || "plain") !== "plain" && Arena.TileArt.lookAt(g, x, y) === "cave")) continue;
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
      if (t === "pit" && S >= 18 && app.grid.pitDepth?.(x, y)) { const c = G.cellCenter(x, y); ctx.fillStyle = col.floor; ctx.font = `${Math.round(S * 0.3)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(`${app.grid.pitDepth(x, y)}`, c.x * S, c.y * S); }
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
