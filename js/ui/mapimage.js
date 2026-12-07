(function () {
  "use strict";

  const SQ3 = Math.sqrt(3), ROW = SQ3 / 2, RAD = 1 / SQ3;
  const G = () => Arena.Geometry;

  const images = new Map();
  let onReady = null;

  function newKey() { return "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }

  function add(blob, key = newKey()) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      const entry = { img, blob, ready: false };
      images.set(key, entry);
      img.onload = () => { entry.ready = true; resolve(key); onReady?.(); };
      img.onerror = () => { images.delete(key); URL.revokeObjectURL(url); reject(new Error("That file isn't a picture this browser can read.")); };
      img.src = url;
    });
  }
  function get(key) { const e = key && images.get(key); return e && e.ready ? e.img : null; }
  function blobOf(key) { return images.get(key)?.blob || null; }
  function has(key) { return images.has(key); }

  function detect(img) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const scale = Math.min(1, 2400 / Math.max(W, H));
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0, w, h);
    const px = cx.getImageData(0, 0, w, h).data;
    const colMean = new Float64Array(w), rowMean = new Float64Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      colMean[x] += v / h; rowMean[y] += v / w;
    }
    const hx = smooth(highpass(colMean)), hy = smooth(highpass(rowMean));

    const minP = Math.max(8, 12 * scale), maxP = Math.min(w, h) / 3;
    let best = null;
    if (maxP > minP) {
      const ax = autocorr(hx, minP, maxP), ay = autocorr(hy, minP, maxP);
      const score = ax.map((v, i) => v + (ay[i] || 0));
      let top = 0;
      for (let L = Math.ceil(minP); L < score.length; L++) if (score[L] > score[top] || !top) top = L;

      if (top) {
        const hit = p => Math.min(comb(hx, p).sum, comb(hy, p).sum), whole = hit(top);
        for (let k = 8; k >= 2; k--) if (top / k >= minP && hit(top / k) >= 0.8 * whole) { top = top / k; break; }
      }
      if (top) {
        const fx = comb(hx, top), fy = comb(hy, top);

        const p = Math.abs(fx.p - fy.p) < 0.5 ? (fx.p + fy.p) / 2 : (fx.strength >= fy.strength ? fx.p : fy.p);
        const ox = comb(hx, p, true).phase, oy = comb(hy, p, true).phase;
        const strength = Math.min(fx.strength, fy.strength);
        if (strength > 2.2) best = { cell: p / scale, offX: ox / scale, offY: oy / scale, found: true, strength };
      }
    }
    if (best) {
      best.offX = round2(((best.offX % best.cell) + best.cell) % best.cell);
      best.offY = round2(((best.offY % best.cell) + best.cell) % best.cell);

      if (best.cell - best.offX < 2) best.offX = 0;
      if (best.cell - best.offY < 2) best.offY = 0;

      best.cell = Math.abs(best.cell - Math.round(best.cell)) < 0.06 ? Math.round(best.cell) : round2(best.cell);
      return best;
    }
    return { ...guessFromSize(W, H), found: false };
  }
  const round2 = v => Math.round(v * 100) / 100;

  function highpass(a) {
    const n = a.length, r = 6, out = new Float64Array(n), pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + a[i];
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - r), hi = Math.min(n, i + r + 1);
      out[i] = Math.abs(a[i] - (pre[hi] - pre[lo]) / (hi - lo));
    }

    for (let i = 0; i < Math.min(3, n); i++) { out[i] = 0; out[n - 1 - i] = 0; }
    return out;
  }

  function smooth(a) {
    const n = a.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = 0.25 * (a[i - 1] ?? a[i]) + 0.5 * a[i] + 0.25 * (a[i + 1] ?? a[i]);
    return out;
  }

  function autocorr(a, minL, maxL) {
    const n = a.length;
    let mean = 0; for (const v of a) mean += v / n;
    const d = Array.from(a, v => v - mean);
    let z = 0; for (const v of d) z += v * v;
    const out = new Array(Math.floor(maxL) + 2).fill(0);
    if (!z) return out;
    for (let L = Math.floor(minL); L <= Math.floor(maxL) + 1 && L < n; L++) {
      let s = 0;
      for (let i = 0; i + L < n; i++) s += d[i] * d[i + L];
      out[L] = s / z * n / (n - L);
    }
    return out;
  }

  function comb(a, p0, fixed = false) {
    const n = a.length;
    let best = { p: p0, phase: 0, sum: -1 }, total = 0, count = 0;
    const from = fixed ? p0 : p0 - 1.5, to = fixed ? p0 : p0 + 1.5;
    for (let p = from; p <= to + 1e-9; p += 0.05) {
      for (let ph = 0; ph < p; ph += 0.5) {
        let s = 0, k = 0;
        for (let x = ph; x < n - 1; x += p) {
          const i = Math.floor(x), f = x - i;
          s += a[i] * (1 - f) + a[i + 1] * f; k++;
        }
        s /= Math.max(1, k);
        total += s; count++;
        if (s > best.sum) best = { p, phase: ph, sum: s };
      }
    }
    return { p: best.p, phase: best.phase, sum: best.sum, strength: best.sum / Math.max(1e-9, total / count) };
  }

  function guessFromSize(W, H) {
    const sizes = [70, 100, 140, 128, 150, 200, 256, 72, 64, 50, 300];
    for (const s of sizes) if (W % s === 0 && H % s === 0 && W / s >= 8 && W / s <= 120) return { cell: s, offX: 0, offY: 0 };
    for (const s of sizes) if (W % s === 0 && W / s >= 8 && W / s <= 120) return { cell: s, offX: 0, offY: 0 };
    return { cell: round2(Math.max(16, W / 30)), offX: 0, offY: 0 };
  }

  function fitCount(W, H, a) {
    const cw = Math.max(1, a.cell), cols = (W - a.offX) / cw, rows = (H - a.offY) / cw;
    let w, h;
    if (a.hex) { w = Math.floor(cols - 0.5); h = Math.floor((rows - 2 * RAD) / ROW) + 1; }
    else { w = Math.floor(cols + 0.02); h = Math.floor(rows + 0.02); }
    const S = Arena.Geometry;
    return { w: Math.max(S.MIN_SIDE, Math.min(S.MAX_SIDE, w)), h: Math.max(S.MIN_SIDE, Math.min(S.MAX_SIDE, h)) };
  }

  let aligner = null;

  function openAligner(app, opts) {
    const img = get(opts.key);
    if (!img) return;
    closeAligner();
    const W = img.naturalWidth, H = img.naturalHeight;
    const s = aligner = {
      app, img, W, H, key: opts.key, onDone: opts.onDone,
      name: opts.name || "", hex: !!opts.hex, lines: opts.lines !== false,
      cell: opts.cell || 70, offX: opts.offX || 0, offY: opts.offY || 0,
      zoom: null, status: opts.status || "", el: document.createElement("div")
    };
    s.el.className = "modal-backdrop aligner-backdrop";
    s.el.innerHTML = `
      <div class="modal aligner" role="dialog" aria-modal="true" aria-labelledby="alignTitle">
        <div class="aligner-head">
          <h2 id="alignTitle">Line up the grid</h2>
          <span class="note">${W} × ${H} px picture. Drag the picture to slide the grid; Ctrl + wheel zooms.</span>
        </div>
        <div class="aligner-body">
          <div class="aligner-view" id="alignView"><canvas id="alignCanvas"></canvas></div>
          <div class="aligner-side">
            <label class="field">Name <input id="alignName" type="text" maxlength="80" value="${esc(s.name)}" placeholder="My battlemap"></label>
            <div class="field">Grid
              <div class="seg" role="group" aria-label="Grid shape">
                <button type="button" data-ashape="square">Squares</button>
                <button type="button" data-ashape="hex">Hexes</button>
              </div>
            </div>
            <button type="button" class="btn small" data-acmd="detect">Find the grid for me</button>
            <p class="note aligner-status" id="alignStatus"></p>
            <label class="field"><span id="alignCellLabel">Square size (px)</span>
              <span class="aligner-step"><button type="button" class="btn small" data-astep="cell" data-dir="-1" aria-label="Smaller">−</button>
              <input id="alignCell" type="number" min="4" step="0.05">
              <button type="button" class="btn small" data-astep="cell" data-dir="1" aria-label="Bigger">+</button></span>
            </label>
            <label class="field"><span id="alignAcrossLabel">Squares across</span>
              <input id="alignAcross" type="number" min="1" step="1">
              <span class="note">Know how many squares wide the map is? Type it here to set the size.</span>
            </label>
            <div class="field">Offset (px)
              <span class="aligner-step">
                <span>x</span><input id="alignOffX" type="number" step="0.5">
                <span>y</span><input id="alignOffY" type="number" step="0.5">
              </span>
            </div>
            <label class="check"><input id="alignLines" type="checkbox"> Draw the arena's grid lines on top</label>
            <p class="note" id="alignCount"></p>
          </div>
        </div>
        <div class="modal-actions">
          <span class="aligner-zoom"><button type="button" class="btn small" data-azoom="out" aria-label="Zoom out">−</button>
            <button type="button" class="btn small" data-azoom="fit">Fit</button>
            <button type="button" class="btn small" data-azoom="corner">Top-left 1:1</button>
            <button type="button" class="btn small" data-azoom="in" aria-label="Zoom in">+</button></span>
          <button type="button" class="btn" data-acmd="cancel">Cancel</button>
          <button type="button" class="btn primary" data-acmd="ok">${opts.okLabel || "Use this map"}</button>
        </div>
      </div>`;
    document.body.appendChild(s.el);
    const $ = id => s.el.querySelector("#" + id);
    s.canvas = $("alignCanvas"); s.view = $("alignView");

    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    s.el.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.ashape) { s.hex = d.ashape === "hex"; sync(); }
      if (d.astep) { s.cell = Math.max(4, round2(s.cell + Number(d.dir) * (e.shiftKey ? 1 : 0.05))); sync(); }
      if (d.azoom === "fit") { s.zoom = null; draw(); }
      if (d.azoom === "in" || d.azoom === "out") zoomBy(d.azoom === "in" ? 1.5 : 1 / 1.5);
      if (d.azoom === "corner") { s.zoom = 1; draw(); s.view.scrollLeft = Math.max(0, s.offX - 20); s.view.scrollTop = Math.max(0, s.offY - 20); }
      if (d.acmd === "detect") {
        s.status = "Looking…"; sync();
        setTimeout(() => {
          const r = detect(img);
          s.cell = r.cell; s.offX = r.offX; s.offY = r.offY;
          if (r.found) { s.hex = false; s.lines = false; }
          s.status = r.found ? `Found a grid every ${r.cell} px. Check the corners, and nudge it if it drifts.`
            : `No grid lines found, so this is a guess (${r.cell} px). Set the size by hand, or type how many squares across the map is.`;
          sync();
        }, 20);
      }
      if (d.acmd === "cancel") closeAligner();
      if (d.acmd === "ok") {
        const n = fitCount(W, H, s);
        const done = s.onDone, res = { key: s.key, name: $("alignName").value.trim(), cell: s.cell, offX: s.offX, offY: s.offY, hex: s.hex, lines: s.lines, width: n.w, height: n.h };
        closeAligner();
        done?.(res);
      }
    });
    s.el.addEventListener("input", e => {
      const id = e.target.id;
      if (id === "alignCell") { s.cell = Math.max(4, num(e.target.value, s.cell)); sync("alignCell"); }
      if (id === "alignOffX") { s.offX = num(e.target.value, s.offX); sync("alignOffX"); }
      if (id === "alignOffY") { s.offY = num(e.target.value, s.offY); sync("alignOffY"); }
      if (id === "alignAcross") {
        const n = num(e.target.value, 0);
        if (n >= 1) { s.cell = round2((W - s.offX) / (s.hex ? n + 0.5 : n)); sync("alignAcross"); }
      }
      if (id === "alignLines") { s.lines = e.target.checked; draw(); }
    });
    s.el.addEventListener("keydown", e => { if (e.key === "Escape") closeAligner(); });

    let drag = null;
    s.canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, offX: s.offX, offY: s.offY }; s.canvas.setPointerCapture(e.pointerId); });
    s.canvas.addEventListener("pointermove", e => {
      if (!drag) return;
      const k = scaleOf();
      s.offX = round2(drag.offX - (e.clientX - drag.x) / k);
      s.offY = round2(drag.offY - (e.clientY - drag.y) / k);
      sync("drag");
    });
    s.canvas.addEventListener("pointerup", () => { drag = null; });
    s.view.addEventListener("wheel", e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.25 : 0.8);
    }, { passive: false });
    window.addEventListener("resize", draw);
    s.unbind = () => window.removeEventListener("resize", draw);

    function scaleOf() {
      if (s.zoom) return s.zoom;
      const vw = s.view.clientWidth - 4, vh = s.view.clientHeight - 4;
      return Math.min(vw / W, vh / H, 4);
    }
    function zoomBy(f) { s.zoom = Math.max(0.05, Math.min(8, scaleOf() * f)); draw(); }

    function sync(from) {
      if (from !== "alignCell") $("alignCell").value = s.cell;
      if (from !== "alignOffX") $("alignOffX").value = s.offX;
      if (from !== "alignOffY") $("alignOffY").value = s.offY;
      const n = fitCount(W, H, s);
      if (from !== "alignAcross") $("alignAcross").value = n.w;
      $("alignLines").checked = s.lines;
      s.el.querySelectorAll("[data-ashape]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.ashape === "hex") === s.hex)));
      $("alignCellLabel").textContent = s.hex ? "Hex width (px, flat side to flat side)" : "Square size (px)";
      $("alignAcrossLabel").textContent = s.hex ? "Hexes across" : "Squares across";
      $("alignStatus").textContent = s.status;
      $("alignCount").textContent = `The map will be ${n.w} × ${n.h} ${s.hex ? "hexes" : "squares"} (${n.w * 5} × ${n.h * 5} ft).` +
        (s.hex ? " Hexes are pointy-top with odd rows shifted right, so the picture's hexes must match that." : "");
      draw();
    }

    function draw() {
      if (aligner !== s) return;
      const k = scaleOf(), dpr = window.devicePixelRatio || 1;
      const cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k));
      s.canvas.style.width = cw + "px"; s.canvas.style.height = ch + "px";
      if (s.canvas.width !== Math.round(cw * dpr) || s.canvas.height !== Math.round(ch * dpr)) { s.canvas.width = Math.round(cw * dpr); s.canvas.height = Math.round(ch * dpr); }
      const c = s.canvas.getContext("2d");
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, cw, ch);
      c.drawImage(img, 0, 0, cw, ch);
      const n = fitCount(W, H, s), S = s.cell * k, ox = s.offX * k, oy = s.offY * k;
      const size = s.hex ? { w: n.w + 0.5, h: (n.h - 1) * ROW + 2 * RAD } : { w: n.w, h: n.h };

      c.fillStyle = "rgba(0,0,0,.45)";
      c.beginPath(); c.rect(0, 0, cw, ch); c.rect(ox, oy, size.w * S, size.h * S); c.fill("evenodd");

      if (S < 3) return;
      const path = new Path2D();
      if (s.hex) {
        for (let y = 0; y < n.h; y++) for (let x = 0; x < n.w; x++) {
          const cx = ox + (x + 0.5 + 0.5 * (y & 1)) * S, cy = oy + (y * ROW + RAD) * S;
          [-30, 30, 90, 150, 210, 270].forEach((d, i) => {
            const a = d * Math.PI / 180, px = cx + RAD * S * Math.cos(a), py = cy + RAD * S * Math.sin(a);
            i ? path.lineTo(px, py) : path.moveTo(px, py);
          });
          path.closePath();
        }
      } else {
        for (let x = 0; x <= n.w; x++) { path.moveTo(ox + x * S, oy); path.lineTo(ox + x * S, oy + n.h * S); }
        for (let y = 0; y <= n.h; y++) { path.moveTo(ox, oy + y * S); path.lineTo(ox + n.w * S, oy + y * S); }
      }
      c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.55)"; c.stroke(path);
      c.lineWidth = 1.2; c.strokeStyle = "rgba(255, 60, 200, .95)"; c.stroke(path);
    }

    sync();
    setTimeout(() => $("alignName").focus(), 0);
  }

  function closeAligner() {
    if (!aligner) return;
    aligner.unbind?.();
    aligner.el.remove();
    aligner = null;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  const DB_NAME = "trial-arena", STORE = "maps", STORES = ["maps", "encounters"];
  let dbPromise = null;
  function db() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("This browser can't store maps."));
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: "id" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("This browser can't store maps."));
      req.onblocked = () => reject(new Error("Close the arena's other tabs, then reload: the saved maps need an update."));
    });
    return dbPromise;
  }

  function storeTx(store, mode, fn) {
    return db().then(d => new Promise((resolve, reject) => {
      const t = d.transaction(store, mode), st = t.objectStore(store);
      const req = fn(st);
      t.oncomplete = () => resolve(req?.result);
      t.onerror = t.onabort = () => reject(t.error || new Error("Couldn't save (is the browser's storage full?)."));
    }));
  }
  const tx = (mode, fn) => storeTx(STORE, mode, fn);
  const MapStore = {

    list: () => tx("readonly", st => st.getAll()).then(all => (all || []).map(r => ({ id: r.id, name: r.name, saved: r.saved, hasImage: !!r.image,
      width: r.grid.width, height: r.grid.height, hex: !!r.grid.hex })).sort((a, b) => b.saved - a.saved)),
    get: id => tx("readonly", st => st.get(id)),
    put: rec => tx("readwrite", st => st.put(rec)),
    del: id => tx("readwrite", st => st.delete(id)),
    newId: () => "map-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  };

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  }
  async function exportMap(grid, name) {
    const blob = grid.bg ? blobOf(grid.bg.key) : null;
    const data = { format: "trial-arena-map", version: 1, name: name || "Battlemap", grid: grid.toJSON(), image: blob ? await blobToDataUrl(blob) : null };
    download(data, fileSlug(name || "battlemap") + ".arena-map.json");
  }

  function b64Blob(text) {
    const bin = atob(text.replace(/^data:[^,]*,/, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = bytes[0] === 0x89 ? "image/png" : bytes[0] === 0xff ? "image/jpeg" : bytes[8] === 0x57 ? "image/webp" : "";
    return new Blob([bytes], type ? { type } : {});
  }

  async function importFile(file) {
    const base = file.name.replace(/\.[^.]+$/, "").replace(/\.arena-map$/, "").replace(/[_-]+/g, " ").trim();
    if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
      const key = await add(file);
      return { kind: "image", key, name: base };
    }
    const text = await file.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error("That file isn't a picture or a map file."); }
    if (Arena.MapAuto?.isVtt(data)) {

      const key = await add(b64Blob(data.image));
      const r = Arena.MapAuto.fromVtt(data, key);
      return { kind: "map", grid: r.grid, name: base,
        note: `Read the grid (${r.grid.width} × ${r.grid.height}), ${r.walls} wall squares and ${r.doors} door${r.doors === 1 ? "" : "s"} from the file. Check the walls: the arena's walls fill whole squares.` };
    }

    if (data?.format === "trial-arena-encounter") return { kind: "encounter", data, name: data.name || base };
    if (data?.format !== "trial-arena-map" || !data.grid?.rows) throw new Error("That file isn't a saved map from this app.");
    let key = null;
    if (data.image) key = await add(await (await fetch(data.image)).blob());
    return { kind: "map", grid: Arena.Grid.fromJSON(data.grid, key), name: data.name || base };
  }

  function download(data, filename) {
    const file = new Blob([JSON.stringify(data)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const fileSlug = name => String(name).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase();

  Arena.MapImage = { add, get, has, blobOf, detect, fitCount, openAligner, closeAligner, exportMap, importFile,
    blobToDataUrl, download, fileSlug, storeTx,
    set onReady(fn) { onReady = fn; } };
  Arena.MapStore = MapStore;
})();
