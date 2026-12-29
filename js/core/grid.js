(function () {
  "use strict";

  const FEET_PER_SQUARE = 5;

  const OPEN_SKY_FT = 300;

  const MIN_SIDE = 4, MAX_SIDE = 1000;

  class Grid {
    constructor(width, height) {
      this.width = width;
      this.height = height;

      this.tiles = new Array(width * height).fill("floor");
      this.ceiling = null;
      this.light = "bright";
      this.hex = false;

      this.theme = "plain";
      this.looks = null;

      this.bg = null;
      this.doors = null;
      this.propHp = null;
      this.siege = null;
      this.lights = null;
      this.heights = null;
      this.rev = 0;
    }
    inBounds(x, y) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
    get(x, y) { return this.inBounds(x, y) ? this.tiles[y * this.width + x] : "wall"; }

    set(x, y, type, look = null, height = 0) {
      if (!this.inBounds(x, y)) return;
      const i = y * this.width + x;
      this.tiles[i] = type;
      if (height || this.heights?.[i]) (this.heights = this.heights || new Array(this.tiles.length).fill(0))[i] = type === "wall" ? 0 : height || 0;
      if (look || this.looks?.[i]) (this.looks = this.looks || new Array(this.tiles.length).fill(null))[i] = look || null;
      if (this.doors?.has(i)) this.doors.delete(i);
      if (this.propHp?.has(i)) this.propHp.delete(i);
      if (this.lights?.has(i)) this.lights.delete(i);
      const w = this.siege?.length ? this.siegeAt(x, y) : null;
      if (w) this.removeSiege(w);
      this.rev++;
    }

    siegeAt(x, y) {
      if (!this.siege?.length) return null;
      for (const w of this.siege) if (covers(w, x, y)) return w;
      return null;
    }

    addSiege(x, y, w) {
      const cells = footprint(x, y, w.size || 1);
      if (cells.some(c => !this.inBounds(c.x, c.y))) return null;
      for (const c of cells) {
        const old = this.siegeAt(c.x, c.y);
        if (old) this.removeSiege(old);
        const i = c.y * this.width + c.x;
        if (this.looks && this.tiles[i] !== "floor") this.looks[i] = null;
        this.tiles[i] = "floor";
        this.doors?.delete(i);
        this.propHp?.delete(i);
      }
      w.x = x; w.y = y;
      (this.siege = this.siege || []).push(w);
      this.rev++;
      return w;
    }

    addLight(x, y, l) {
      if (!this.inBounds(x, y)) return null;
      l.x = x; l.y = y;
      (this.lights = this.lights || new Map()).set(y * this.width + x, l);
      this.rev++;
      return l;
    }
    removeLight(x, y) { if (this.lights?.delete(y * this.width + x)) this.rev++; }
    removeSiege(w) { const i = this.siege?.indexOf(w) ?? -1; if (i >= 0) { this.siege.splice(i, 1); this.rev++; } }

    isSiegeBlock(x, y) { const w = this.siegeAt(x, y); return !!w && w.blocks !== false; }

    isLowCover(x, y) { return this.get(x, y) === "low" || (!!this.siege?.length && this.isSiegeBlock(x, y)); }

    doorAt(x, y) { return this.doors && this.inBounds(x, y) ? this.doors.get(y * this.width + x) || null : null; }

    addDoor(x, y, door) {
      if (!this.inBounds(x, y)) return null;
      const i = y * this.width + x;
      this.tiles[i] = "floor";
      door.x = x; door.y = y;
      (this.doors = this.doors || new Map()).set(i, door);
      this.rev++;
      return door;
    }
    removeDoor(x, y) { if (this.doorAt(x, y)) { this.doors.delete(y * this.width + x); this.rev++; } }

    isClosedDoor(x, y) { const d = this.doorAt(x, y); return !!d && !d.open; }

    isPortcullis(x, y) { const d = this.doorAt(x, y); return !!d && !d.open && d.kind === "portcullis"; }

    lookAt(x, y) { return this.inBounds(x, y) && this.looks ? this.looks[y * this.width + x] : null; }
    isWall(x, y) { return this.get(x, y) === "wall" || (!!this.doors && this.isClosedDoor(x, y) && this.doorAt(x, y).kind !== "portcullis"); }
    isDifficult(x, y) { const t = this.get(x, y); return t === "difficult" || t === "low"; }
    isLowWall(x, y) { return this.get(x, y) === "low"; }
    isWater(x, y) { return this.get(x, y) === "water"; }
    isPit(x, y) { return this.get(x, y) === "pit"; }

    groundAt(x, y) { return this.heights && this.inBounds(x, y) ? this.heights[y * this.width + x] || 0 : 0; }

    floorFt(x, y) { return this.groundAt(x, y); }

    setPitDepth(x, y, ft, look = null) {
      if (!this.inBounds(x, y)) return;
      this.set(x, y, "pit", look, -Math.max(FEET_PER_SQUARE, Math.round((ft || 0) / FEET_PER_SQUARE) * FEET_PER_SQUARE));
    }

    lowestFloor() {
      if (!this.heights) return 0;
      if (this._lowRev !== this.rev) { let lo = 0; for (const h of this.heights) if (h < lo) lo = h; this._low = lo; this._lowRev = this.rev; }
      return this._low;
    }

    pitDepth(x, y) { return this.get(x, y) === "pit" ? Math.max(0, -this.groundAt(x, y)) : 0; }

    isBottomless(x, y) { return this.get(x, y) === "pit" && !(this.groundAt(x, y) < 0); }

    setHeight(x, y, ft) {
      if (!this.inBounds(x, y) || (!ft && !this.heights) || this.get(x, y) === "wall") return;
      (this.heights = this.heights || new Array(this.tiles.length).fill(0))[y * this.width + x] = Math.max(0, Math.round((ft || 0) / FEET_PER_SQUARE) * FEET_PER_SQUARE);
      this.rev++;
    }

    standZ(x, y, size = 1) {
      if (!this.heights) return 0;
      let top = -Infinity;
      for (const c of footprint(x, y, size)) top = Math.max(top, this.groundAt(c.x, c.y));
      return top === -Infinity ? 0 : top;
    }

    isLevel(x, y, size = 1) {
      if (!this.heights || size <= 1) return true;
      let lo = Infinity, hi = -Infinity;
      for (const c of footprint(x, y, size)) { const h = this.groundAt(c.x, c.y); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      return hi - lo <= FEET_PER_SQUARE;
    }

    canHold(x, y, z = 0, { throughDoors = false } = {}) {
      const t = this.get(x, y);
      return t !== "wall" && !(this.heights && z < this.groundAt(x, y)) && (throughDoors || !this.isClosedDoor(x, y)) && !this.isForce(x, y) && !(t === "pit" && !(z > 0) && !(this.groundAt(x, y) < 0 && z >= this.groundAt(x, y))) && !(this.siege?.length && this.isSiegeBlock(x, y));
    }

    isForce(x, y) { return !!this.force && this.force.has(y * this.width + x); }

    maxZ(size = 1) {
      return this.ceiling == null ? OPEN_SKY_FT : Math.max(0, this.ceiling - size * FEET_PER_SQUARE);
    }

    clone() {
      const g = new Grid(this.width, this.height);
      g.tiles = this.tiles.slice();
      g.ceiling = this.ceiling;
      g.light = this.light;
      g.hex = this.hex;
      g.theme = this.theme;
      g.roundCorners = !!this.roundCorners;
      g.looks = this.looks ? this.looks.slice() : null;
      g.heights = this.heights ? this.heights.slice() : null;
      g.bg = this.bg ? { ...this.bg } : null;

      g.doors = this.doors?.size ? new Map([...this.doors].map(([i, d]) => [i, { ...d }])) : null;
      g.propHp = this.propHp?.size ? new Map(this.propHp) : null;
      g.siege = this.siege?.length ? this.siege.map(w => ({ ...w })) : null;
      g.lights = this.lights?.size ? new Map([...this.lights].map(([i, l]) => [i, { ...l }])) : null;
      return g;
    }

    resized(width, height) {
      width = clampSide(width); height = clampSide(height);
      const g = new Grid(width, height);
      g.ceiling = this.ceiling;
      g.light = this.light;
      g.hex = this.hex;
      g.theme = this.theme;
      const dx = Math.floor((width - this.width) / 2);
      let dy = Math.floor((height - this.height) / 2);

      if (this.hex && dy % 2) dy -= 1;

      if (this.bg) g.bg = { ...this.bg, offX: this.bg.offX - dx * this.bg.cell, offY: this.bg.offY - dy * (this.hex ? ROW : 1) * this.bg.cell };
      for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) g.set(x + dx, y + dy, this.get(x, y), this.lookAt(x, y), this.groundAt(x, y));
      for (const d of this.doors?.values() || []) if (g.inBounds(d.x + dx, d.y + dy)) g.addDoor(d.x + dx, d.y + dy, { ...d });
      for (const w of this.siege || []) g.addSiege(w.x + dx, w.y + dy, { ...w });
      for (const l of this.lights?.values() || []) g.addLight(l.x + dx, l.y + dy, { ...l });
      return { grid: g, dx, dy };
    }

    static fromRows(rows, ceiling = null, legend = {}) {
      const g = new Grid(rows[0].length, rows.length);
      const T = { "#": "wall", "~": "difficult", "=": "low", "w": "water", "o": "pit" };
      const sieges = [], lightsAt = [];
      rows.forEach((row, y) => [...row].forEach((ch, x) => {
        const look = legend[ch]?.[1]?.look;
        if (legend[ch]?.[0] === "door") { if (look) g.set(x, y, "floor", look); g.addDoor(x, y, Arena.Objects.door(legend[ch][1] || {})); }
        else if (legend[ch]?.[0] === "portcullis") { if (look) g.set(x, y, "floor", look); g.addDoor(x, y, Arena.Objects.portcullis(legend[ch][1] || {})); }
        else if (legend[ch]?.[0] === "light") { const o = legend[ch][1] || {}; g.set(x, y, o.on || "floor", o.look || null); lightsAt.push([x, y, o]); }
        else if (legend[ch]?.[0] === "siege") { const o = legend[ch][1] || {}; g.set(x, y, "floor", o.look || null); sieges.push([x, y, legend[ch][1] || {}]); }
        else if (legend[ch]) g.set(x, y, legend[ch][0], legend[ch][1], legend[ch][2] || 0);
        else if (ch === "+") g.addDoor(x, y, Arena.Objects.door());
        else g.set(x, y, T[ch] || "floor");
      }));
      for (const [x, y, o] of sieges) g.addSiege(x, y, Arena.Siege.weapon(o));
      for (const [x, y, o] of lightsAt) g.addLight(x, y, Arena.Lights.light(o));
      g.ceiling = ceiling;
      return g;
    }

    toJSON() {
      const C = { wall: "#", difficult: "~", low: "=", water: "w", pit: "o" };
      const rows = [];
      for (let y = 0; y < this.height; y++) {
        let row = "";
        for (let x = 0; x < this.width; x++) row += C[this.tiles[y * this.width + x]] || ".";
        rows.push(row);
      }
      const bg = this.bg ? { cell: this.bg.cell, offX: this.bg.offX, offY: this.bg.offY, lines: this.bg.lines !== false, overlay: this.bg.overlay || "faint" } : null;
      return { width: this.width, height: this.height, rows, looks: this.looks && this.looks.some(Boolean) ? this.looks.slice() : null,
        heights: this.heights && this.heights.some(Boolean) ? this.heights.slice() : null,
        ceiling: this.ceiling, light: this.light, hex: !!this.hex, theme: this.theme, roundCorners: !!this.roundCorners, bg,
        doors: this.doors?.size ? [...this.doors.values()].map(d => ({ ...d })) : null,
        siege: this.siege?.length ? this.siege.map(w => ({ ...w })) : null,
        lights: this.lights?.size ? [...this.lights.values()].map(l => ({ ...l })) : null };
    }

    static fromJSON(d, bgKey = null) {
      const g = Grid.fromRows(d.rows, d.ceiling ?? null);
      if (d.looks && d.looks.length === g.tiles.length) g.looks = d.looks.slice();
      if (d.heights && d.heights.length === g.tiles.length) g.heights = d.heights.slice();
      g.light = d.light || "bright";
      g.hex = !!d.hex;
      g.theme = d.theme || "plain";
      g.roundCorners = !!d.roundCorners;
      if (d.bg && bgKey) g.bg = { ...d.bg, key: bgKey };
      for (const door of d.doors || []) g.addDoor(door.x, door.y, { ...door });
      for (const w of d.siege || []) g.addSiege(w.x, w.y, { ...w });
      for (const l of d.lights || []) g.addLight(l.x, l.y, { ...l });
      return g;
    }
  }

  function clampSide(n) {
    n = Math.round(Number(n));
    return Number.isFinite(n) ? Math.max(MIN_SIDE, Math.min(MAX_SIDE, n)) : MIN_SIDE;
  }

  let HEX = false;

  let GRID = null;
  function useGrid(grid) { HEX = !!(grid && grid.hex); GRID = grid || null; }

  function aloft(c, grid = GRID) { return (c.z || 0) > (grid?.heights ? grid.standZ(c.x, c.y, sz(c)) : 0); }
  const isHex = () => HEX;

  const SQ3 = Math.sqrt(3), ROW = SQ3 / 2, RAD = 1 / SQ3;

  const toAxial = (x, y) => ({ q: x - (y - (y & 1)) / 2, r: y });
  const fromAxial = (q, r) => ({ x: q + (r - (r & 1)) / 2, y: r });

  const AXIAL_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

  function hexSteps(ax, ay, bx, by) {
    const a = toAxial(ax, ay), b = toAxial(bx, by);
    const dq = b.q - a.q, dr = b.r - a.r;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }

  function cellSteps(ax, ay, bx, by) {
    return HEX ? hexSteps(ax, ay, bx, by) : Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  }

  function neighbors(x, y) {
    if (!HEX) return [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
    const a = toAxial(x, y);
    return AXIAL_DIRS.map(([dq, dr]) => fromAxial(a.q + dq, a.r + dr));
  }

  function ring(x, y, r) {
    if (r <= 0) return [{ x, y }];
    const out = [];
    if (!HEX) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) out.push({ x: x + dx, y: y + dy });
      return out;
    }
    const a = toAxial(x, y);
    let q = a.q + AXIAL_DIRS[4][0] * r, rr = a.r + AXIAL_DIRS[4][1] * r;
    for (let side = 0; side < 6; side++) for (let i = 0; i < r; i++) {
      out.push(fromAxial(q, rr));
      q += AXIAL_DIRS[side][0]; rr += AXIAL_DIRS[side][1];
    }
    return out;
  }

  function cellCenter(x, y) {
    return HEX ? { x: x + 0.5 + 0.5 * (y & 1), y: y * ROW + RAD } : { x: x + 0.5, y: y + 0.5 };
  }

  function cellAt(px, py) {
    if (!HEX) return { x: Math.floor(px), y: Math.floor(py) };
    const X = px - 0.5, Y = py - RAD;
    const fq = X - Y / SQ3, fr = 2 * Y / SQ3, fs = -fq - fr;
    let q = Math.round(fq), r = Math.round(fr);
    const s = Math.round(fs);
    const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return fromAxial(q, r);
  }

  function cellCorners(x, y) {
    if (!HEX) return [{ x, y }, { x: x + 1, y }, { x: x + 1, y: y + 1 }, { x, y: y + 1 }];
    const c = cellCenter(x, y);
    return [-30, 30, 90, 150, 210, 270].map(d => ({ x: c.x + RAD * Math.cos(d * Math.PI / 180), y: c.y + RAD * Math.sin(d * Math.PI / 180) }));
  }

  function boardSize(grid) {
    if (!grid.hex) return { w: grid.width, h: grid.height };
    return { w: grid.width + (grid.height > 1 ? 0.5 : 0), h: (grid.height - 1) * ROW + 2 * RAD };
  }

  function cellsInRect(grid, left, top, right, bottom) {
    const b = HEX
      ? { x0: Math.floor(left - 1), x1: Math.ceil(right), y0: Math.floor((top - 2 * RAD) / ROW), y1: Math.ceil(bottom / ROW) }
      : { x0: Math.floor(left), x1: Math.ceil(right) - 1, y0: Math.floor(top), y1: Math.ceil(bottom) - 1 };
    return { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(grid.width - 1, b.x1), y1: Math.min(grid.height - 1, b.y1) };
  }

  function rayCells(start, vx, vy, n) {
    const out = [];
    if (!HEX) {
      const dx = Math.sign(Math.round(vx)), dy = Math.sign(Math.round(vy));
      if (!dx && !dy) return out;
      for (let i = 1; i <= n; i++) out.push({ x: start.x + dx * i, y: start.y + dy * i });
      return out;
    }
    const len = Math.hypot(vx, vy);
    if (len < 1e-9) return out;
    const ux = vx / len, uy = vy / len, o = cellCenter(start.x, start.y);
    let cur = { x: start.x, y: start.y };
    for (let i = 0; i < n; i++) {

      let best = null, bestScore = Infinity;
      for (const nb of neighbors(cur.x, cur.y)) {
        const p = cellCenter(nb.x, nb.y), along = (p.x - o.x) * ux + (p.y - o.y) * uy;
        const cp = cellCenter(cur.x, cur.y), now = (cp.x - o.x) * ux + (cp.y - o.y) * uy;
        if (along <= now + 0.3) continue;
        const score = Math.abs((p.x - o.x) * uy - (p.y - o.y) * ux) - along * 1e-3;
        if (score < bestScore) { bestScore = score; best = nb; }
      }
      if (!best) break;
      out.push(best); cur = best;
    }
    return out;
  }

  const ball = n => { const out = []; for (let q = -n; q <= n; q++) for (let r = Math.max(-n, -q - n); r <= Math.min(n, -q + n); r++) out.push([q, r]); return out; };
  const HEX_SHAPES = { 1: [[0, 0]], 2: [[0, 0], [1, 0], [0, 1]], 3: ball(1), 4: ball(2) };
  const hexShape = size => HEX_SHAPES[size] || (size < 1 ? HEX_SHAPES[1] : ball(Math.floor(size / 2)));

  function boxAround(grid, c, ft) {
    const r = Number.isFinite(ft) ? Math.ceil(ft / FEET_PER_SQUARE) + 1 : Math.max(grid.width, grid.height);
    const s = sz(c);
    if (HEX) {
      const cells = footprint(Math.floor(c.x), Math.floor(c.y), s);
      const xs = cells.map(p => p.x), ys = cells.map(p => p.y);
      return {
        x0: Math.max(0, Math.min(...xs) - r - 1), y0: Math.max(0, Math.min(...ys) - r),
        x1: Math.min(grid.width - 1, Math.max(...xs) + r + 1), y1: Math.min(grid.height - 1, Math.max(...ys) + r)
      };
    }
    return {
      x0: Math.max(0, Math.floor(c.x) - r), y0: Math.max(0, Math.floor(c.y) - r),
      x1: Math.min(grid.width - 1, Math.floor(c.x) + s - 1 + r), y1: Math.min(grid.height - 1, Math.floor(c.y) + s - 1 + r)
    };
  }

  const key = (x, y) => `${x},${y}`;

  function footprint(x, y, size = 1) {
    const cells = [];
    if (HEX) {
      if (size <= 1) return [{ x, y }];
      const a = toAxial(x, y);
      for (const [dq, dr] of hexShape(size)) cells.push(fromAxial(a.q + dq, a.r + dr));
      return cells;
    }
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) cells.push({ x: x + dx, y: y + dy });
    return cells;
  }

  function sz(c) { return c.spaceSize || c.size || 1; }

  function covers(c, x, y) {
    const s = sz(c);
    if (!HEX) return x >= c.x && y >= c.y && x < c.x + s && y < c.y + s;
    if (s <= 1) return x === c.x && y === c.y;
    return footprint(c.x, c.y, s).some(p => p.x === x && p.y === y);
  }

  const heightFt = c => sz(c) * FEET_PER_SQUARE;

  const baseZ = (grid, c) => grid?.heights ? Math.max(c.z || 0, grid.standZ(c.x, c.y, sz(c))) : (c.z || 0);

  const underFloor = (grid, x, y, z) => !!grid.heights && z < grid.groundAt(x, y);

  function planarGap(a, b) {
    const as = sz(a), bs = sz(b);
    if (HEX) {
      if (as <= 1 && bs <= 1) return hexSteps(a.x, a.y, b.x, b.y);
      let best = Infinity;
      const fa = footprint(a.x, a.y, as), fb = footprint(b.x, b.y, bs);
      for (const p of fa) for (const q of fb) { const d = hexSteps(p.x, p.y, q.x, q.y); if (d < best) best = d; }
      return best;
    }
    const gapX = Math.max(0, b.x - (a.x + as - 1), a.x - (b.x + bs - 1));
    const gapY = Math.max(0, b.y - (a.y + as - 1), a.y - (b.y + bs - 1));
    return Math.max(gapX, gapY);
  }

  function distanceFt(a, b) {
    const as = sz(a), bs = sz(b);

    const az = Math.round((a.z || 0) / FEET_PER_SQUARE), bz = Math.round((b.z || 0) / FEET_PER_SQUARE);
    const gapZ = Math.max(0, bz - (az + as - 1), az - (bz + bs - 1));
    return Math.max(planarGap(a, b), gapZ) * FEET_PER_SQUARE;
  }

  const spansOverlap = (z1, h1, z2, h2) => z1 < z2 + h2 && z2 < z1 + h1;

  function center(c) {
    const s = sz(c);
    if (HEX) {
      if (s <= 1) return cellCenter(c.x, c.y);
      const cells = footprint(c.x, c.y, s).map(p => cellCenter(p.x, p.y));
      return { x: cells.reduce((t, p) => t + p.x, 0) / cells.length, y: cells.reduce((t, p) => t + p.y, 0) / cells.length };
    }
    return { x: c.x + s / 2, y: c.y + s / 2 };
  }

  function lineOfSight(grid, a, b) {
    const p = center(a), q = center(b);
    const dist = Math.hypot(q.x - p.x, q.y - p.y);
    const steps = Math.ceil(dist * 4);
    const own = new Set([...footprint(a.x, a.y, sz(a)), ...footprint(b.x, b.y, sz(b))].map(c => key(c.x, c.y)));

    const fz = grid.heights ? baseZ(grid, a) + heightFt(a) / 2 : 0, tz = grid.heights ? baseZ(grid, b) + heightFt(b) / 2 : 0;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const { x, y } = cellAt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
      if (!own.has(key(x, y)) && (grid.isWall(x, y) || underFloor(grid, x, y, fz + (tz - fz) * t))) return false;
    }
    return true;
  }

  function lineOfEffect(grid, a, b) { return !effectBlocked(grid, a, b); }

  function effectBlocked(grid, a, b) {
    if (!lineOfSight(grid, a, b)) return "sight";
    const gates = !!grid.doors?.size && [...grid.doors.values()].some(d => !d.open && d.kind === "portcullis");
    if (!grid.force?.size && !gates) return null;
    const own = new Set([...footprint(a.x, a.y, sz(a)), ...footprint(b.x, b.y, sz(b))].map(c => key(c.x, c.y)));
    for (const p of cellsOnLine(a, b)) {
      if (own.has(key(p.x, p.y))) continue;
      if (grid.isForce(p.x, p.y)) return "force";
      if (gates && grid.isPortcullis(p.x, p.y) && distanceFt(a, { x: p.x, y: p.y, z: 0, size: 1 }) > FEET_PER_SQUARE) return "portcullis";
    }
    return null;
  }

  const BLOCKED_BY = { sight: "No line of sight", force: "A Wall of Force is in the way", portcullis: "A portcullis is in the way (get within 5 ft of it)" };

  function cellsOnLine(a, b) {
    const p = center(a), q = center(b);
    const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 4));
    const out = [], seen = new Set();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const { x, y } = cellAt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
      const k = key(x, y);
      if (!seen.has(k)) { seen.add(k); out.push({ x, y, t }); }
    }
    return out;
  }

  function coverBetween(grid, from, target, { blockers = [], point = false } = {}) {
    const NONE = { bonus: 0, degree: "none" };
    if (HEX) return coverHex(grid, from, target, blockers, point);
    const fs = point ? 0 : sz(from), ts = sz(target);
    const fz = baseZ(grid, from) + (point ? 2.5 : heightFt(from) / 2), tz = baseZ(grid, target) + heightFt(target) / 2;

    const x0 = Math.min(from.x, target.x), x1 = Math.max(from.x + Math.max(fs, 1), target.x + ts) - 1;
    const y0 = Math.min(from.y, target.y), y1 = Math.max(from.y + Math.max(fs, 1), target.y + ts) - 1;
    const inBox = c => c.x + sz(c) - 1 >= x0 && c.x <= x1 && c.y + sz(c) - 1 >= y0 && c.y <= y1;
    const near = blockers.filter(inBox);
    let terrain = false;
    for (let y = y0; y <= y1 && !terrain; y++) for (let x = x0; x <= x1; x++) if (grid.isWall(x, y) || grid.isLowCover(x, y) || grid.groundAt(x, y)) { terrain = true; break; }
    if (!terrain && !near.length) return NONE;

    const own = new Set([...(point ? [] : footprint(from.x, from.y, fs)), ...footprint(target.x, target.y, ts)].map(c => key(c.x, c.y)));
    const E = 0.02;
    const fromCorners = point ? [{ x: from.x + 0.5, y: from.y + 0.5 }]
      : [[E, E], [fs - E, E], [E, fs - E], [fs - E, fs - E]].map(([dx, dy]) => ({ x: from.x + dx, y: from.y + dy }));

    const lineState = (p, q) => {
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      const steps = Math.max(2, Math.ceil(len * 10));
      let soft = 0;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = Math.floor(p.x + (q.x - p.x) * t), y = Math.floor(p.y + (q.y - p.y) * t);
        if (own.has(key(x, y))) continue;
        const z = fz + (tz - fz) * t;
        if (grid.isWall(x, y) || underFloor(grid, x, y, z)) return 2;
        if (grid.isLowCover(x, y) && z < grid.groundAt(x, y) + FEET_PER_SQUARE) soft = 1;
        else if (near.some(c => x >= c.x && y >= c.y && x < c.x + sz(c) && y < c.y + sz(c) && z >= (c.z || 0) && z < (c.z || 0) + heightFt(c))) soft = 1;
      }
      return soft;
    };
    let best = 99;
    for (const p of fromCorners) {
      for (const sq of footprint(target.x, target.y, ts)) {
        const states = [[E, E], [1 - E, E], [E, 1 - E], [1 - E, 1 - E]].map(([dx, dy]) => lineState(p, { x: sq.x + dx, y: sq.y + dy }));
        const walls = states.filter(v => v === 2).length, any = states.filter(v => v > 0).length;
        const bonus = Math.max(walls >= 3 ? 5 : walls ? 2 : 0, any ? 2 : 0);
        if (bonus < best) best = bonus;
        if (!best) return NONE;
      }
    }
    return { bonus: best, degree: best >= 5 ? "three-quarters" : "half" };
  }

  function coverHex(grid, from, target, blockers, point) {
    const NONE = { bonus: 0, degree: "none" };
    const fs = sz(from), ts = sz(target);
    const fz = baseZ(grid, from) + (point ? 2.5 : heightFt(from) / 2), tz = baseZ(grid, target) + heightFt(target) / 2;
    const fromCells = point ? [{ x: from.x, y: from.y }] : footprint(from.x, from.y, fs);
    const targetCells = footprint(target.x, target.y, ts);
    const all = [...fromCells, ...targetCells];
    const x0 = Math.min(...all.map(c => c.x)) - 1, x1 = Math.max(...all.map(c => c.x)) + 1;
    const y0 = Math.min(...all.map(c => c.y)), y1 = Math.max(...all.map(c => c.y));
    const near = blockers.filter(c => footprint(c.x, c.y, sz(c)).some(p => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1));
    let terrain = false;
    for (let y = y0; y <= y1 && !terrain; y++) for (let x = x0; x <= x1; x++) if (grid.isWall(x, y) || grid.isLowCover(x, y) || grid.groundAt(x, y)) { terrain = true; break; }
    if (!terrain && !near.length) return NONE;

    const own = new Set([...(point ? [] : fromCells), ...targetCells].map(c => key(c.x, c.y)));
    const blockAt = new Map();
    for (const c of near) for (const p of footprint(c.x, c.y, sz(c))) { const k = key(p.x, p.y); if (!blockAt.has(k)) blockAt.set(k, []); blockAt.get(k).push(c); }

    const inner = (x, y) => { const m = cellCenter(x, y); return cellCorners(x, y).map(p => ({ x: p.x + (m.x - p.x) * 0.04, y: p.y + (m.y - p.y) * 0.04 })); };
    const fromPoints = point ? [cellCenter(from.x, from.y)] : fromCells.flatMap(c => inner(c.x, c.y));
    const lineState = (p, q) => {
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      const steps = Math.max(2, Math.ceil(len * 10));
      let soft = 0;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const { x, y } = cellAt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
        const k = key(x, y);
        if (own.has(k)) continue;
        const z = fz + (tz - fz) * t;
        if (grid.isWall(x, y) || underFloor(grid, x, y, z)) return 2;
        if (grid.isLowCover(x, y) && z < grid.groundAt(x, y) + FEET_PER_SQUARE) soft = 1;
        else if (blockAt.get(k)?.some(c => z >= (c.z || 0) && z < (c.z || 0) + heightFt(c))) soft = 1;
      }
      return soft;
    };
    let best = 99;
    for (const p of fromPoints) {
      for (const sq of targetCells) {
        const states = inner(sq.x, sq.y).map(q => lineState(p, q));
        const walls = states.filter(v => v === 2).length, any = states.filter(v => v > 0).length;
        const bonus = Math.max(walls >= 4 ? 5 : walls ? 2 : 0, any ? 2 : 0);
        if (bonus < best) best = bonus;
        if (!best) return NONE;
      }
    }
    return { bonus: best, degree: best >= 5 ? "three-quarters" : "half" };
  }

  function movementMap(grid, mover, options = {}) {
    const size = mover.size || 1, h = size * FEET_PER_SQUARE;
    const z0 = mover.z || 0;
    const blocks = options.blocks || (() => false);
    const occupied = options.occupied || (() => false);
    const extraCost = options.extraCost || (() => 0);
    const maxCost = options.maxCost ?? Infinity;
    const fly = !!options.fly;
    const lev = options.levitate || null;
    const maxAirCost = fly || lev ? (options.maxAirCost ?? maxCost) : -1;
    const swim = options.maxSwimCost != null;
    const maxSwimCost = swim ? options.maxSwimCost : -1;

    const waterBudget = swim ? Math.max(maxSwimCost, fly ? maxCost : -1) : maxCost;
    const limit = Math.max(maxCost, maxAirCost, maxSwimCost);
    const maxZ = lev ? lev.maxZ : fly ? Math.max(z0, options.maxZ ?? grid.maxZ(size)) : z0;
    const minZ = lev ? lev.minZ : 0;
    const vertical = fly || (lev && lev.maxZ > lev.minZ);

    const ceilingNear = z => grid.ceiling != null && z >= grid.maxZ(size) - FEET_PER_SQUARE;
    const nearSurface = (x, y, z) => {
      if (z === (grid.heights ? grid.standZ(x, y, size) : 0) || (!lev?.noCeiling && ceilingNear(z))) return true;

      for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) if (grid.inBounds(xx, yy) && (grid.isWall(xx, yy) || grid.groundAt(xx, yy) > z)) return true;
      return false;
    };
    const k3 = (x, y, z) => `${x},${y},${z}`;

    const passDoor = grid.doors?.size && options.passDoor ? options.passDoor : null;
    const doorOk = (x, y) => { const d = grid.doorAt(x, y); return !!d && passDoor(d) != null; };
    const passObject = grid.spellObjects?.size && options.passObject ? options.passObject : null;
    const wallObject = (x, y) => { if (!passObject || grid.get(x, y) !== "wall") return null; const o = grid.spellObjects.get(y * grid.width + x); return o && o.solid && o.hp > 0 && passObject(o) != null ? o : null; };
    const enterable = (x, y, z) => footprint(x, y, size).every(c => grid.inBounds(c.x, c.y) &&
      (grid.canHold(c.x, c.y, z) || (passDoor && grid.isClosedDoor(c.x, c.y) && grid.canHold(c.x, c.y, z, { throughDoors: true }) && doorOk(c.x, c.y)) || (z === 0 && !!wallObject(c.x, c.y))) && !blocks({ x: c.x, y: c.y, z, h }));

    const doorCost = (x, y) => (passDoor ? footprint(x, y, size).reduce((s, c) => s + (grid.isClosedDoor(c.x, c.y) ? passDoor(grid.doorAt(c.x, c.y)) || 0 : 0), 0) : 0)
      + (passObject ? [...new Set(footprint(x, y, size).map(c => wallObject(c.x, c.y)).filter(Boolean))].reduce((s, o) => s + passObject(o), 0) : 0);
    const stoppable = (x, y, z) => footprint(x, y, size).every(c => !occupied({ x: c.x, y: c.y, z, h }));

    const ww = !!options.waterWalk;
    const inWater = (x, y, z) => !ww && z === 0 && footprint(x, y, size).some(c => grid.isWater(c.x, c.y));
    const raised = !!grid.heights;
    const groundOf = (x, y) => raised ? grid.standZ(x, y, size) : 0;
    const stepCost = (x, y, z) => !options.ignoreDifficult && z === groundOf(x, y) && footprint(x, y, size).some(c => grid.isDifficult(c.x, c.y) || (!swim && !fly && !ww && grid.isWater(c.x, c.y))) ? 10 : 5;

    const startKey = k3(mover.x, mover.y, z0);
    const cost = new Map([[startKey, 0]]);
    const prev = new Map();
    const heap = new MinHeap();
    const goal = options.goal || null;
    const hOf = goal && options.heuristic ? options.heuristic : () => 0;
    let reached = null;
    heap.push({ x: mover.x, y: mover.y, z: z0, c: 0, p: hOf(mover.x, mover.y, z0) });
    const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0]];

    const pitClimb = raised && !fly && !lev && options.pitClimb ? options.pitClimb : 0;
    const pitCell = (x, y) => grid.get(x, y) === "pit" && grid.groundAt(x, y) < 0;
    const inPit = (x, y) => footprint(x, y, size).every(c => pitCell(c.x, c.y));

    const pitTop = (x, y) => { let top = -Infinity; for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) if (grid.inBounds(xx, yy) && !(xx >= x && xx < x + size && yy >= y && yy < y + size)) top = Math.max(top, grid.isWall(xx, yy) ? Infinity : grid.groundAt(xx, yy)); return top; };
    if (vertical || pitClimb) DIRS.push([0, 0, 1], [0, 0, -1]);

    const hexDirs = HEX && [0, 1].map(par => {
      const d = neighbors(0, par).map(n => [n.x, n.y - par, 0]);
      if (vertical || pitClimb) d.push([0, 0, 1], [0, 0, -1]);
      return d;
    });

    while (heap.size) {
      const cur = heap.pop();
      if (cur.c > (cost.get(k3(cur.x, cur.y, cur.z)) ?? Infinity)) continue;

      if (goal && goal(cur.x, cur.y, cur.z) && (cur.c === 0 || stoppable(cur.x, cur.y, cur.z))) { reached = { x: cur.x, y: cur.y, z: cur.z, cost: cur.c }; break; }
      const curGround = raised ? groundOf(cur.x, cur.y) : 0;
      for (const [dx, dy, dz] of HEX ? hexDirs[cur.y & 1] : DIRS) {
        const nx = cur.x + dx, ny = cur.y + dy;

        const heights = [];

        let cling = false;
        if (dz && !vertical) {

          if (!pitClimb || !inPit(cur.x, cur.y)) continue;
          const nz = cur.z + dz * FEET_PER_SQUARE;
          if (nz < curGround || nz > Math.min(0, pitTop(cur.x, cur.y))) continue;
          heights.push(nz); cling = true;
        } else if (raised && !dz && !lev && cur.z === curGround) {
          const g1 = groundOf(nx, ny);
          if (Math.abs(g1 - cur.z) <= FEET_PER_SQUARE && grid.isLevel(nx, ny, size)) heights.push(g1);
          if (vertical && g1 < cur.z && cur.z <= maxZ) heights.push(cur.z);

          else if (pitClimb && g1 < cur.z - FEET_PER_SQUARE && inPit(nx, ny) && pitTop(nx, ny) >= cur.z) { heights.push(cur.z); cling = true; }
        } else if (pitClimb && !dz && cur.z > curGround) {

          const g1 = groundOf(nx, ny);
          if (g1 >= cur.z && g1 - cur.z <= FEET_PER_SQUARE && grid.isLevel(nx, ny, size)) heights.push(g1);
          else if (inPit(nx, ny) && cur.z > groundOf(nx, ny) && pitTop(nx, ny) >= cur.z) { heights.push(cur.z); cling = true; }
        } else heights.push(cur.z + dz * FEET_PER_SQUARE);
        for (const nz of heights) {
          if (!cling && (dz || !raised ? nz < minZ || nz > maxZ : false)) continue;
          if (lev && (!dz || (lev.climb && nz > 0)) && !nearSurface(nx, ny, nz)) continue;
          if (!enterable(nx, ny, nz)) continue;

          if (!HEX && dx && dy && (!enterable(cur.x + dx, cur.y, nz) || !enterable(cur.x, cur.y + dy, nz))) continue;
          const base = cling ? pitClimb : dz ? FEET_PER_SQUARE : lev ? (lev.climb ? (nz === 0 ? stepCost(nx, ny, nz) : FEET_PER_SQUARE) : 2 * FEET_PER_SQUARE) : stepCost(nx, ny, nz);
          const nc = cur.c + base + extraCost({ x: nx, y: ny, z: nz }, base, cur) + doorCost(nx, ny);

          const inAir = !pitClimb && (nz > (raised ? groundOf(nx, ny) : 0) || cur.z > curGround);
          if (nc > (inAir ? maxAirCost : inWater(nx, ny, nz) ? waterBudget : maxCost)) continue;
          const k = k3(nx, ny, nz);
          if (nc < (cost.get(k) ?? Infinity)) {
            const h = hOf(nx, ny, nz);
            if (goal && nc + h > limit) continue;
            cost.set(k, nc);
            prev.set(k, k3(cur.x, cur.y, cur.z));
            heap.push({ x: nx, y: ny, z: nz, c: nc, p: nc + h });
          }
        }
      }
    }

    const startGrounded = raised && z0 === groundOf(mover.x, mover.y);
    const floorZ = (x, y, z) => raised && z === z0 && (startGrounded || !vertical) ? groundOf(x, y) : z;
    return {
      cost,
      prev,
      reached,

      floorZ,

      canStop(x, y, z = z0) {
        z = floorZ(x, y, z);
        const k = k3(x, y, z);
        return cost.has(k) && (k === startKey || stoppable(x, y, z));
      },

      pathTo(x, y, z = z0) {
        z = floorZ(x, y, z);
        const path = [];
        let k = k3(x, y, z);
        if (!cost.has(k)) return null;
        while (k !== startKey) {
          const [px, py, pz] = k.split(",").map(Number);
          path.unshift({ x: px, y: py, z: pz, cost: cost.get(k) });
          k = prev.get(k);
        }
        return path;
      },

      spaces() {
        return [...cost].map(([k, c]) => { const [x, y, z] = k.split(",").map(Number); return { x, y, z, cost: c }; });
      }
    };
  }

  class MinHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(v) {
      const a = this.a; a.push(v);
      let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p].p <= a[i].p) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l].p < a[m].p) m = l;
          if (r < a.length && a[r].p < a[m].p) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  function coneCells(grid, origin, aim, lengthFt) {
    const o = center(origin), ac = cellCenter(aim.x, aim.y);
    const dir = Math.atan2(ac.y - o.y, ac.x - o.x);
    const half = Math.atan(0.5);
    const reach = lengthFt / FEET_PER_SQUARE + sz(origin) / 2;
    const own = new Set(footprint(origin.x, origin.y, sz(origin)).map(c => key(c.x, c.y)));
    const cells = [], b = boxAround(grid, origin, lengthFt);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if (own.has(key(x, y))) continue;
      const cc = cellCenter(x, y), vx = cc.x - o.x, vy = cc.y - o.y;
      const len = Math.hypot(vx, vy);
      if (len > reach + (HEX ? 1 : 0)) continue;
      let diff = Math.abs(Math.atan2(vy, vx) - dir);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;

      if (HEX) { if (diff <= Math.PI / 6 + 0.01 && planarGap(origin, { x, y, size: 1 }) <= lengthFt / FEET_PER_SQUARE && lineOfEffect(grid, origin, { x, y, size: 1 })) cells.push({ x, y }); continue; }
      if (diff <= half + 0.01 && lineOfEffect(grid, origin, { x, y, size: 1 })) cells.push({ x, y });
    }
    return cells;
  }

  function sphereCells(grid, point, radiusFt) {
    const r = radiusFt / FEET_PER_SQUARE + 0.5;
    const cells = [], b = boxAround(grid, { x: point.x, y: point.y, size: 1 }, radiusFt);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if ((HEX ? hexSteps(x, y, point.x, point.y) > radiusFt / FEET_PER_SQUARE : Math.hypot(x - point.x, y - point.y) > r) || grid.isWall(x, y) || grid.isForce(x, y)) continue;
      if (lineOfEffect(grid, { x: point.x, y: point.y, size: 1 }, { x, y, size: 1 })) cells.push({ x, y });
    }
    return cells;
  }

  function lineCells(grid, origin, aim, lengthFt) {
    const o = center(origin), ac = cellCenter(aim.x, aim.y);
    const dx = ac.x - o.x, dy = ac.y - o.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const reach = lengthFt / FEET_PER_SQUARE + sz(origin) / 2;
    const own = new Set(footprint(origin.x, origin.y, sz(origin)).map(c => key(c.x, c.y)));
    const cells = [], b = boxAround(grid, origin, lengthFt);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if (own.has(key(x, y)) || grid.isWall(x, y) || grid.isForce(x, y)) continue;
      const cc = cellCenter(x, y), vx = cc.x - o.x, vy = cc.y - o.y;
      const along = vx * ux + vy * uy;
      const across = Math.abs(vx * uy - vy * ux);
      if (along > 0 && along <= reach && across <= 0.5 && lineOfEffect(grid, origin, { x, y, size: 1 })) cells.push({ x, y });
    }
    return cells;
  }

  function cubeCells(grid, origin, aim, sizeFt) {
    if (HEX) return hexCubeCells(grid, origin, aim, sizeFt);
    const n = sizeFt / FEET_PER_SQUARE, s = sz(origin);
    const o = center(origin);
    const angle = Math.atan2(aim.y + 0.5 - o.y, aim.x + 0.5 - o.x);
    const dir = Math.round(angle / (Math.PI / 4));
    const dx = Math.round(Math.cos(dir * Math.PI / 4)), dy = Math.round(Math.sin(dir * Math.PI / 4));

    const startX = dx > 0 ? origin.x + s : dx < 0 ? origin.x - n : origin.x + Math.floor((s - n) / 2);
    const startY = dy > 0 ? origin.y + s : dy < 0 ? origin.y - n : origin.y + Math.floor((s - n) / 2);
    const cells = [];
    for (let y = startY; y < startY + n; y++) for (let x = startX; x < startX + n; x++) {
      if (grid.inBounds(x, y) && !grid.isWall(x, y) && lineOfEffect(grid, origin, { x, y, size: 1 })) cells.push({ x, y });
    }
    return cells;
  }

  function hexCubeCells(grid, origin, aim, sizeFt) {
    const n = sizeFt / FEET_PER_SQUARE, o = center(origin), ac = cellCenter(aim.x, aim.y);
    const dir = Math.round(Math.atan2(ac.y - o.y, ac.x - o.x) / (Math.PI / 3)) * Math.PI / 3;
    const ux = Math.cos(dir), uy = Math.sin(dir);
    const start = sz(origin) / 2;
    const own = new Set(footprint(origin.x, origin.y, sz(origin)).map(c => key(c.x, c.y)));
    const cells = [], b = boxAround(grid, origin, sizeFt);
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if (own.has(key(x, y)) || grid.isWall(x, y) || grid.isForce(x, y)) continue;
      const cc = cellCenter(x, y), vx = cc.x - o.x, vy = cc.y - o.y;
      const along = vx * ux + vy * uy, across = Math.abs(vx * uy - vy * ux);
      if (along > start && along <= start + n + 0.01 && across <= n / 2 + 0.01 && lineOfEffect(grid, origin, { x, y, size: 1 })) cells.push({ x, y });
    }
    return cells;
  }

  function squareCells(grid, point, sizeFt) {
    const n = Math.max(1, Math.round(sizeFt / FEET_PER_SQUARE));

    if (HEX) return footprint(point.x, point.y, n).filter(c => grid.inBounds(c.x, c.y) && !grid.isWall(c.x, c.y));
    const start = { x: point.x - Math.floor((n - 1) / 2), y: point.y - Math.floor((n - 1) / 2) };
    const cells = [];
    for (let y = start.y; y < start.y + n; y++) for (let x = start.x; x < start.x + n; x++) {
      if (grid.inBounds(x, y) && !grid.isWall(x, y)) cells.push({ x, y });
    }
    return cells;
  }

  Grid.MIN_SIDE = MIN_SIDE;
  Grid.MAX_SIDE = MAX_SIDE;
  Grid.clampSide = clampSide;

  Grid.blank = (width, height, ceiling = null) => { const g = new Grid(clampSide(width), clampSide(height)); g.ceiling = ceiling; return g; };

  Arena.Grid = Grid;
  Arena.Geometry = { FEET_PER_SQUARE, OPEN_SKY_FT, MIN_SIDE, MAX_SIDE, useGrid, aloft, isHex, cellSteps, neighbors, ring, cellCenter, cellAt, cellCorners, boardSize, cellsInRect, rayCells, covers,
    boxAround, key, footprint, distanceFt, heightFt, spansOverlap, coverBetween, center, lineOfSight, lineOfEffect, effectBlocked, BLOCKED_BY, cellsOnLine, movementMap, coneCells, sphereCells, lineCells, cubeCells, squareCells };
})();
