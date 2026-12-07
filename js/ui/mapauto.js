(function () {
  "use strict";

  const isVtt = d => !!(d && d.resolution && d.resolution.map_size && d.resolution.pixels_per_grid && typeof d.image === "string");

  function fromVtt(data, key) {
    const res = data.resolution, G = Arena.Geometry;
    const W = Math.max(G.MIN_SIDE, Math.min(G.MAX_SIDE, Math.round(res.map_size.x)));
    const H = Math.max(G.MIN_SIDE, Math.min(G.MAX_SIDE, Math.round(res.map_size.y)));
    const ox = res.map_origin?.x || 0, oy = res.map_origin?.y || 0, ppg = res.pixels_per_grid;
    const N = W * H, idx = (x, y) => y * W + x;

    const vEdge = new Uint8Array((W + 1) * H), hEdge = new Uint8Array(W * (H + 1));
    const vDoor = new Map(), hDoor = new Map();
    const solid = new Uint8Array(N);
    const solidDoor = new Map();

    const NEAR = 0.12;
    function trace(points, kind, portal = null) {
      for (let k = 0; k + 1 < points.length; k++) {
        const p = points[k], q = points[k + 1];
        const ax = p.x - ox, ay = p.y - oy, bx = q.x - ox, by = q.y - oy;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.05));
        for (let s = 0; s <= steps; s++) {
          const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
          const nx = Math.round(x), ny = Math.round(y);
          const nearV = Math.abs(x - nx) < NEAR, nearH = Math.abs(y - ny) < NEAR;
          if (nearV && nearH) continue;
          if (nearV) {
            const row = Math.floor(y);
            if (row < 0 || row >= H || nx <= 0 || nx >= W) continue;
            const e = row * (W + 1) + nx;
            if (kind > vEdge[e]) vEdge[e] = kind;
            if (portal) vDoor.set(e, portal);
          } else if (nearH) {
            const col = Math.floor(x);
            if (col < 0 || col >= W || ny <= 0 || ny >= H) continue;
            const e = ny * W + col;
            if (kind > hEdge[e]) hEdge[e] = kind;
            if (portal) hDoor.set(e, portal);
          } else {
            const cx = Math.floor(x), cy = Math.floor(y);
            if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
            if (portal) solidDoor.set(idx(cx, cy), portal); else solid[idx(cx, cy)] = 1;
          }
        }
      }
    }
    for (const line of data.line_of_sight || []) trace(line, 1);
    for (const line of data.objects_line_of_sight || []) trace(line, 1);
    for (const p of data.portals || []) if (p.bounds?.length >= 2) trace(p.bounds, 2, p);

    const region = new Int32Array(N).fill(-1), size = [], outside = [];
    const open = (a, b, e, horizontal) => !(horizontal ? hEdge[e] : vEdge[e]) && !solid[a] && !solid[b];
    for (let start = 0; start < N; start++) {
      if (region[start] >= 0 || solid[start]) continue;
      const id = size.length, stack = [start];
      let n = 0, border = false;
      region[start] = id;
      while (stack.length) {
        const c = stack.pop(), x = c % W, y = (c - x) / W;
        n++;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
        const step = (nx, ny, e, horizontal) => {
          const d = idx(nx, ny);
          if (region[d] < 0 && open(c, d, e, horizontal)) { region[d] = id; stack.push(d); }
        };
        if (x > 0) step(x - 1, y, y * (W + 1) + x, false);
        if (x < W - 1) step(x + 1, y, y * (W + 1) + x + 1, false);
        if (y > 0) step(x, y - 1, y * W + x, true);
        if (y < H - 1) step(x, y + 1, (y + 1) * W + x, true);
      }
      size.push(n); outside.push(border);
    }

    const victim = (a, b) => {
      const ra = region[a], rb = region[b];
      if (ra < 0) return a; if (rb < 0) return b;
      if (outside[ra] !== outside[rb]) return outside[ra] ? a : b;
      return size[ra] > size[rb] ? a : b;
    };

    const tiles = new Uint8Array(N);
    const doorAt = new Map();
    for (let i = 0; i < N; i++) if (solid[i]) tiles[i] = 1;
    for (const [i, p] of solidDoor) { tiles[i] = 2; doorAt.set(i, p); }
    const place = (a, b, kind, portal) => {
      if (tiles[a] === 1 && kind === 1 || tiles[b] === 1 && kind === 1) return;
      const v = victim(a, b);
      if (kind === 2) { tiles[v] = 2; doorAt.set(v, portal); }
      else if (tiles[v] !== 2) tiles[v] = 1;
    };
    for (let y = 0; y < H; y++) for (let i = 1; i < W; i++) {
      const e = y * (W + 1) + i;
      if (vEdge[e]) place(idx(i - 1, y), idx(i, y), vEdge[e], vDoor.get(e));
    }
    for (let j = 1; j < H; j++) for (let x = 0; x < W; x++) {
      const e = j * W + x;
      if (hEdge[e]) place(idx(x, j - 1), idx(x, j), hEdge[e], hDoor.get(e));
    }

    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = idx(x, y);
      if (tiles[c]) continue;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const d = idx(X, Y);
        if (tiles[d] || tiles[idx(X, y)] !== 1 || tiles[idx(x, Y)] !== 1 || region[c] === region[d]) continue;
        tiles[victim(c, d)] = 1;
        break;
      }
    }

    const g = new Arena.Grid(W, H);
    let walls = 0, doors = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = tiles[idx(x, y)];
      if (t === 1) { g.set(x, y, "wall"); walls++; }
      else if (t === 2) {
        const p = doorAt.get(idx(x, y));
        g.addDoor(x, y, Arena.Objects.door({ open: p && p.closed === false }));
        doors++;
      }
    }
    if (key) g.bg = { key, cell: ppg, offX: ox * ppg, offY: oy * ppg, lines: false, overlay: "faint" };

    if (data.environment && data.environment.baked_lighting === false && (data.lights || []).length) g.light = "dim";
    return { grid: g, walls, doors };
  }

  function suggest(grid, k = 8) {
    const bg = grid.bg, img = bg && Arena.MapImage.get(bg.key);
    if (!img) return null;
    const W = grid.width, H = grid.height, G = Arena.Geometry;

    const per = W * H > 200000 ? 3 : W * H > 40000 ? 5 : 8;
    const scale = Math.min(1, per / bg.cell);
    const size = G.boardSize(grid);
    const cw = Math.max(1, Math.ceil(size.w * bg.cell * scale)), ch = Math.max(1, Math.ceil(size.h * bg.cell * scale));
    const cv = document.createElement("canvas");
    cv.width = cw; cv.height = ch;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, -bg.offX * scale, -bg.offY * scale, img.naturalWidth * scale, img.naturalHeight * scale);
    const px = cx.getImageData(0, 0, cw, ch).data;
    const S = bg.cell * scale;

    const feats = new Float32Array(W * H * 5), rgb = new Float32Array(W * H * 3), on = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = G.cellCenter(x, y), r = S * (grid.hex ? 0.36 : 0.4);
      const x0 = Math.max(0, Math.floor(c.x * S - r)), x1 = Math.min(cw - 1, Math.ceil(c.x * S + r));
      const y0 = Math.max(0, Math.floor(c.y * S - r)), y1 = Math.min(ch - 1, Math.ceil(c.y * S + r));
      let n = 0, sr = 0, sg = 0, sb = 0, sl = 0, sl2 = 0, edge = 0;
      for (let py = y0; py <= y1; py++) for (let qx = x0; qx <= x1; qx++) {
        const i = (py * cw + qx) * 4;
        if (px[i + 3] < 128) continue;
        const R = px[i], Gc = px[i + 1], B = px[i + 2], L = 0.299 * R + 0.587 * Gc + 0.114 * B;
        sr += R; sg += Gc; sb += B; sl += L; sl2 += L * L; n++;
        if (qx < x1) { const j = i + 4; edge += Math.abs(L - (0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2])); }
      }
      const k5 = (y * W + x) * 5;
      if (n < 4) continue;
      on[y * W + x] = 1;
      const mr = sr / n, mg = sg / n, mb = sb / n, ml = sl / n;
      rgb.set([mr, mg, mb], (y * W + x) * 3);
      const lab = toLab(mr, mg, mb);
      feats[k5] = lab[0]; feats[k5 + 1] = lab[1]; feats[k5 + 2] = lab[2];
      feats[k5 + 3] = Math.sqrt(Math.max(0, sl2 / n - ml * ml)) * 0.6;
      feats[k5 + 4] = edge / n * 0.8;
    }
    const { assign, centers } = kmeans(feats, on, 5, k);

    const groups = centers.map(() => ({ r: 0, g: 0, b: 0, count: 0 }));
    for (let i = 0; i < W * H; i++) if (assign[i] >= 0) {
      const gr = groups[assign[i]];
      gr.r += rgb[i * 3]; gr.g += rgb[i * 3 + 1]; gr.b += rgb[i * 3 + 2]; gr.count++;
    }
    const out = groups.map((gr, i) => {
      const n = Math.max(1, gr.count), r = gr.r / n, g = gr.g / n, b = gr.b / n, c = centers[i];
      return { color: "#" + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, "0")).join(""), count: gr.count,
        L: c[0], a: c[1], bb: c[2], busy: c[3] + c[4], rgb: [r, g, b] };
    }).filter(Boolean);
    guessTypes(out);

    const order = out.map((g, i) => i).filter(i => out[i].count).sort((a, b) => out[b].count - out[a].count);
    const remap = new Int16Array(out.length).fill(-1);
    order.forEach((old, i) => { remap[old] = i; });
    const cluster = new Int16Array(W * H).fill(-1);
    for (let i = 0; i < W * H; i++) if (assign[i] >= 0) cluster[i] = remap[assign[i]];
    return { cluster, groups: order.map(i => ({ color: out[i].color, count: out[i].count, guess: out[i].guess })) };
  }

  function guessTypes(groups) {
    const live = groups.filter(g => g.count);
    const total = live.reduce((t, g) => t + g.count, 0);
    const biggest = live.reduce((m, g) => (g.count > (m?.count || 0) ? g : m), null);
    const busyMed = median(live.map(g => g.busy));
    for (const g of live) {
      const [r, gg, b] = g.rgb, hue = hueOf(r, gg, b), chroma = Math.hypot(g.a, g.bb);
      if (g.L < 22) g.guess = "wall";
      else if (hue >= 150 && hue <= 250 && chroma > 10 && b > r * 1.15) g.guess = "water";
      else if (g !== biggest && g.busy > busyMed * 1.35 && g.count < total * 0.4) g.guess = "difficult";
      else g.guess = "floor";
    }
    if (biggest && biggest.guess !== "water") biggest.guess = "floor";
  }

  function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }
  function hueOf(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  }
  function toLab(r, g, b) {
    const lin = v => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
    const R = lin(r), Gc = lin(g), B = lin(b);
    const X = (0.4124 * R + 0.3576 * Gc + 0.1805 * B) / 0.9505, Y = 0.2126 * R + 0.7152 * Gc + 0.0722 * B, Z = (0.0193 * R + 0.1192 * Gc + 0.9505 * B) / 1.089;
    const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  }

  function kmeans(feats, on, dim, k) {
    const idx = []; for (let i = 0; i < on.length; i++) if (on[i]) idx.push(i);
    const assign = new Int16Array(on.length).fill(-1);
    if (!idx.length) return { assign, centers: [] };
    k = Math.min(k, idx.length);
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pt = i => feats.subarray(i * dim, i * dim + dim);
    const dist = (a, b) => { let s = 0; for (let d = 0; d < dim; d++) { const t = a[d] - b[d]; s += t * t; } return s; };

    const sample = idx.length > 20000 ? Array.from({ length: 20000 }, () => idx[Math.floor(rand() * idx.length)]) : idx;
    const centers = [Array.from(pt(sample[Math.floor(rand() * sample.length)]))];
    const dmin = new Float64Array(sample.length).fill(Infinity);
    while (centers.length < k) {
      let sum = 0;
      sample.forEach((i, j) => { dmin[j] = Math.min(dmin[j], dist(pt(i), centers[centers.length - 1])); sum += dmin[j]; });
      let t = rand() * sum, pick = sample[0];
      for (let j = 0; j < sample.length; j++) { t -= dmin[j]; if (t <= 0) { pick = sample[j]; break; } }
      centers.push(Array.from(pt(pick)));
    }
    const nearest = i => { let best = 0, bd = Infinity; centers.forEach((c, j) => { const d = dist(pt(i), c); if (d < bd) { bd = d; best = j; } }); return best; };
    for (let it = 0; it < 15; it++) {
      const sums = centers.map(() => new Float64Array(dim)), counts = new Array(k).fill(0);
      for (const i of sample) { const j = nearest(i); counts[j]++; const p = pt(i); for (let d = 0; d < dim; d++) sums[j][d] += p[d]; }
      centers.forEach((c, j) => { if (counts[j]) for (let d = 0; d < dim; d++) c[d] = sums[j][d] / counts[j]; });
    }
    for (const i of idx) assign[i] = nearest(i);
    return { assign, centers };
  }

  Arena.MapAuto = { isVtt, fromVtt, suggest };
})();
