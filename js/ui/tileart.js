(function () {
  "use strict";

  const SCHEMES = {
    light: { P: {
  floor:"#E2DED4", line:"#CBC6BA", wall:"#66615A", mortar:"#8A847B", water:"#9CC3D6", waterLine:"#F4F8FA", pit:"#3A3633", pitDeep:"#1C1A19", difficult:"#CFC9BC",
  grass:"#C9D3AE", grassMark:"#8FA06A", grassLine:"#B5C098",
  cobble:"#D8D3C8", stone:"#E6E2D9", stoneEdge:"#B3AC9E",
  wood:"#D2B48C", woodLine:"#B0916A", woodHi:"#DDC29E",
  carpet:"#A65446", carpetEdge:"#D9B26A", carpetMark:"#8F4639",
  rockFloor:"#CFCAC0", rock:"#A9A398", rockEdge:"#7E786E",
  mud:"#B49A74", mudMark:"#9C8260", mudPool:"#8E7552",
  bark:"#8C6D4F", barkLine:"#6A513A", ring:"#C9AE87", ringLine:"#9A7F5C",
  canopy:"#88A26A", canopyHi:"#A2B985", canopyEdge:"#5F7748",
  fence:"#9C7B57", fenceDark:"#6E5539"
}, Q: { wet:"rgba(70,110,140,.2)", sheen:"#F2F6F8", dirt:"#A8916E", crate:"#B8925F", crateLine:"#7E6040", trash:"#9A9C86",
  wallWood:"#7A5A3C", wallWoodLine:"#553E29", wallWoodHi:"#8C6A49", deadBark:"#8E8274", deadLine:"#61584E", hole:"#3A2C1F", table:"#A57C52", tableLine:"#6E5236", tableHi:"#B88E62" } },
    dark: { P: {
  floor:"#3A3D44", line:"#2C2F35", wall:"#7C808A", mortar:"#5E626B", water:"#2D5468", waterLine:"#8FB8CC", pit:"#121316", pitDeep:"#050506", difficult:"#4F4A3E",
  grass:"#36452F", grassMark:"#577048", grassLine:"#2B3826",
  cobble:"#46474B", stone:"#55565B", stoneEdge:"#2F3034",
  wood:"#4E3E2E", woodLine:"#3A2E22", woodHi:"#5C4A37",
  carpet:"#5A2A28", carpetEdge:"#9C7A43", carpetMark:"#6E3632",
  rockFloor:"#33353A", rock:"#5D6068", rockEdge:"#24262A",
  mud:"#4A3B2B", mudMark:"#5C4A36", mudPool:"#3A2E22",
  bark:"#6A5440", barkLine:"#4A3A2C", ring:"#8A7259", ringLine:"#5E4C3A",
  canopy:"#3F5A34", canopyHi:"#557447", canopyEdge:"#2A3D24",
  fence:"#8A7259", fenceDark:"#5E4C3A"
}, Q: { wet:"rgba(120,160,190,.22)", sheen:"#7E95A6", dirt:"#3B342C", crate:"#6E5842", crateLine:"#4A3A2C", trash:"#6B6F5E",
  wallWood:"#8C6E50", wallWoodLine:"#5A4532", wallWoodHi:"#A08060", deadBark:"#A89C8E", deadLine:"#8F8478", hole:"#17130F", table:"#6E5640", tableLine:"#4A3A2C", tableHi:"#7E6550" } }
  };
  let P = SCHEMES.light.P, Q = SCHEMES.light.Q;

  function rng(seed){ let s = seed * 2654435761 >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

  function grass(c, x, y, S, v){
    c.fillStyle = P.grass; c.fillRect(x, y, S, S);
    const r = rng(11 + v);
    c.strokeStyle = P.grassMark; c.lineWidth = Math.max(1, S/28); c.lineCap = "round";
    const n = 3 + (v % 2);
    for (let i = 0; i < n; i++) {
      const cx = x + S*(0.15 + 0.7*r()), cy = y + S*(0.2 + 0.65*r()), h = S*0.09;
      c.beginPath(); c.moveTo(cx - h*0.7, cy - h); c.lineTo(cx, cy); c.lineTo(cx + h*0.7, cy - h); c.moveTo(cx, cy); c.lineTo(cx, cy - h*1.2); c.stroke();
    }
  }
  function cobble(c, x, y, S, v){
    c.fillStyle = P.cobble; c.fillRect(x, y, S, S);
    const r = rng(31 + v), rows = 3, h = S/rows;
    c.lineWidth = Math.max(1, S/40); c.strokeStyle = P.stoneEdge;
    for (let j = 0; j < rows; j++) {
      let px = -((j + v) % 2) * S*0.18;
      while (px < S) {
        const w = S*(0.26 + 0.14*r());
        const x0 = Math.max(0, px) + S*0.035, x1 = Math.min(S, px + w) - S*0.035;
        if (x1 - x0 > S*0.06) {
          c.fillStyle = r() < 0.25 ? P.cobble : P.stone;
          rr(c, x + x0, y + j*h + S*0.04, x1 - x0, h - S*0.08, S*0.06); c.fill(); c.stroke();
        }
        px += w;
      }
    }
  }
  function boards(c, x, y, S, v){
    c.fillStyle = P.wood; c.fillRect(x, y, S, S);
    const r = rng(51 + v), n = 4, h = S/n;
    c.fillStyle = P.woodLine;
    for (let j = 1; j < n; j++) c.fillRect(x, y + j*h - S/64, S, Math.max(1, S/32));
    for (let j = 0; j < n; j++) {
      const jx = S*(0.2 + 0.6*r());
      if ((j + v) % 2 === 0) c.fillRect(x + jx, y + j*h, Math.max(1, S/32), h);
      c.fillStyle = P.woodHi; c.fillRect(x + S*0.08, y + j*h + h*0.35, S*0.25*r(), Math.max(1, S/48)); c.fillStyle = P.woodLine;
    }
  }
  function carpet(c, x, y, S, v, nb = {}){

    c.fillStyle = P.carpet; c.fillRect(x, y, S, S);
    c.strokeStyle = P.carpetEdge; c.lineWidth = Math.max(1, S/26);
    const m = S*0.12;
    if (v === 0) { c.beginPath(); c.moveTo(x+S/2, y+S*0.22); c.lineTo(x+S*0.78, y+S/2); c.lineTo(x+S/2, y+S*0.78); c.lineTo(x+S*0.22, y+S/2); c.closePath(); c.stroke();
      c.fillStyle = P.carpetEdge; c.beginPath(); c.arc(x+S/2, y+S/2, S*0.05, 0, 7); c.fill(); }
    if (v === 1) { c.fillStyle = P.carpetMark; for (const [a,b] of [[.25,.25],[.75,.75],[.25,.75],[.75,.25]]) { c.beginPath(); c.arc(x+S*a, y+S*b, S*0.04, 0, 7); c.fill(); } }
    const open = v === 2 ? { n: true, w: true } : nb;
    c.beginPath();
    if (open.n) { c.moveTo(x + (open.w ? m : 0), y + m); c.lineTo(x + S - (open.e ? m : 0), y + m); }
    if (open.s) { c.moveTo(x + (open.w ? m : 0), y + S - m); c.lineTo(x + S - (open.e ? m : 0), y + S - m); }
    if (open.w) { c.moveTo(x + m, y + (open.n ? m : 0)); c.lineTo(x + m, y + S - (open.s ? m : 0)); }
    if (open.e) { c.moveTo(x + S - m, y + (open.n ? m : 0)); c.lineTo(x + S - m, y + S - (open.s ? m : 0)); }
    c.stroke();
    if (open.n || open.s || open.w || open.e) { c.fillStyle = P.floor;
      if (open.n) c.fillRect(x, y, S, m*0.35); if (open.s) c.fillRect(x, y+S-m*0.35, S, m*0.35);
      if (open.w) c.fillRect(x, y, m*0.35, S); if (open.e) c.fillRect(x+S-m*0.35, y, m*0.35, S); }
  }
  function rockFloor(c, x, y, S, v){
    c.fillStyle = P.rockFloor; c.fillRect(x, y, S, S);
    const r = rng(71 + v); c.strokeStyle = P.rockEdge; c.globalAlpha = .45; c.lineWidth = Math.max(1, S/48);
    c.beginPath(); const sx = x + S*r(), sy = y + S*(0.2+0.3*r()); c.moveTo(sx, sy); c.lineTo(sx + S*0.15, sy + S*0.12); c.lineTo(sx + S*0.1, sy + S*0.3); c.stroke(); c.globalAlpha = 1;
  }

  function rock(c, cx, cy, rad, r){
    const k = 5 + Math.floor(r()*3); c.beginPath();
    for (let i = 0; i < k; i++) { const a = i/k*Math.PI*2 + r()*0.5, d = rad*(0.7 + 0.35*r()); i ? c.lineTo(cx + Math.cos(a)*d, cy + Math.sin(a)*d) : c.moveTo(cx + Math.cos(a)*d, cy + Math.sin(a)*d); }
    c.closePath(); c.fill(); c.stroke();
  }
  function debris(c, x, y, S, v, base = rockFloor){
    base(c, x, y, S, v + 3);
    const r = rng(91 + v); c.fillStyle = P.rock; c.strokeStyle = P.rockEdge; c.lineWidth = Math.max(1, S/40);
    const big = [[.32,.36],[.68,.62],[.3,.74],[.7,.26]];
    for (let i = 0; i < 3 + (v % 2); i++) { const [a,b] = big[(i + v) % 4]; rock(c, x + S*(a + (r()-.5)*.12), y + S*(b + (r()-.5)*.12), S*(0.09 + 0.06*r()), r); }
    for (let i = 0; i < 4; i++) rock(c, x + S*(0.15 + 0.7*r()), y + S*(0.15 + 0.7*r()), S*0.035, r);
  }
  function mud(c, x, y, S, v){
    c.fillStyle = P.mud; c.fillRect(x, y, S, S);
    const r = rng(111 + v);
    c.fillStyle = P.mudPool;
    for (let i = 0; i < 2; i++) { c.beginPath(); c.ellipse(x + S*(0.25 + 0.5*r()), y + S*(0.25 + 0.5*r()), S*(0.12 + 0.08*r()), S*(0.07 + 0.04*r()), r()*0.6, 0, 7); c.fill(); }
    c.strokeStyle = P.mudMark; c.lineWidth = Math.max(1, S/30); c.lineCap = "round";
    for (let i = 0; i < 3; i++) { const cx = x + S*(0.15 + 0.7*r()), cy = y + S*(0.15 + 0.7*r()); c.beginPath(); c.arc(cx, cy, S*0.07, Math.PI*1.1, Math.PI*1.9); c.stroke(); }
  }

  function bricks(c, x, y, w, h, S, v, color = P.wall){
    c.fillStyle = color; c.fillRect(x, y, w, h);
    c.fillStyle = P.mortar; const bh = S/5, bw = S*0.4;
    for (let j = 0; j * bh < h; j++) {
      c.fillRect(x, y + j*bh, w, Math.max(1, S/48));
      const off = ((j + v) % 2) * bw/2 - (x % bw);
      for (let k = off; k < w; k += bw) if (k > 0) c.fillRect(x + k, y + j*bh, Math.max(1, S/48), Math.min(bh, h - j*bh));
    }
  }
  function brickWall(c, x, y, S, v){ bricks(c, x, y, S, S, S, v); c.fillStyle = "rgba(0,0,0,.2)"; c.fillRect(x, y + S - 3, S, 3); }

  function battlement(c, x, y, S, v, nb = {}, { merlons = true, depth = .26 } = {}){
    c.fillStyle = T.slab; c.fillRect(x, y, S, S);
    c.fillStyle = "rgba(60,50,40,.12)"; c.fillRect(x, y, S, S);
    c.fillStyle = T.slabLine; const lw = Math.max(1, S/48), off = (v % 2) * S/4;
    for (let j = 0; j < 2; j++) c.fillRect(x, y + j*S/2, S, lw);
    for (let j = 0; j < 2; j++) for (const k of [off + S/4, off + S*3/4]) if (k % S > 1) c.fillRect(x + k % S, y + j*S/2, lw, S/2);
    const t = S*depth, m = S/5;
    const band = side => side === "n" ? [x, y, S, t] : side === "s" ? [x, y + S - t, S, t] : side === "w" ? [x, y, t, S] : [x + S - t, y, t, S];
    for (const side of ["n", "e", "s", "w"]) {
      if (nb[side]) continue;
      const [bx, by, bw, bh] = band(side), horiz = side === "n" || side === "s";
      if (!merlons) {
        c.fillStyle = "rgba(0,0,0,.4)";
        c.fillRect(side === "e" ? x + S - lw*2 : x, side === "s" ? y + S - lw*2 : y, horiz ? S : lw*2, horiz ? lw*2 : S);
        continue;
      }
      c.fillStyle = T.parapet; c.fillRect(bx, by, bw, bh);
      c.fillStyle = "rgba(0,0,0,.28)"; c.fillRect(bx, by, bw, bh);
      c.fillStyle = T.parapetTop; c.strokeStyle = T.slabLine; c.lineWidth = lw;
      for (let k = 0; k < 3; k++) {
        const a = S*(1/6 + k/3) - m*.6, w = m*1.2;
        const r = horiz ? [bx + a, by, w, bh] : [bx, by + a, bw, w];
        c.fillRect(...r); c.strokeRect(r[0] + lw/2, r[1] + lw/2, r[2] - lw, r[3] - lw);
      }

      c.fillStyle = "rgba(0,0,0,.22)";
      c.fillRect(side === "w" ? x + t : side === "e" ? x + S - t - lw : x, side === "n" ? y + t : side === "s" ? y + S - t - lw : y, horiz ? S : lw, horiz ? lw : S);
      c.fillStyle = "rgba(0,0,0,.35)";
      c.fillRect(side === "e" ? x + S - lw*1.5 : x, side === "s" ? y + S - lw*1.5 : y, horiz ? S : lw*1.5, horiz ? lw*1.5 : S);
    }
  }

  function stairs(c, x, y, S, down = "s"){
    c.save(); c.translate(x + S/2, y + S/2); c.rotate({ s: 0, w: Math.PI/2, n: Math.PI, e: -Math.PI/2 }[down] || 0); c.translate(-S/2, -S/2);
    const n = 4, lw = Math.max(1, S/40);
    for (let i = 0; i < n; i++) {
      c.fillStyle = T.slab; c.fillRect(0, i*S/n, S, S/n);
      c.fillStyle = `rgba(0,0,0,${.05 + i*.07})`; c.fillRect(0, i*S/n, S, S/n);
      c.fillStyle = "rgba(0,0,0,.35)"; c.fillRect(0, (i + 1)*S/n - lw, S, lw);
      c.fillStyle = "rgba(255,255,255,.25)"; c.fillRect(0, i*S/n, S, lw*.8);
    }
    c.fillStyle = T.parapet; c.fillRect(0, 0, lw*1.5, S); c.fillRect(S - lw*1.5, 0, lw*1.5, S);
    c.restore();
  }

  function towerTop(c, x, y, w, h, S){
    const cx = x + w*S/2, cy = y + h*S/2, R = Math.min(w, h)*S/2 - S*.04, lw = Math.max(1, S/40);
    c.fillStyle = "rgba(0,0,0,.25)"; c.beginPath(); c.arc(cx + S*.1, cy + S*.14, R, 0, Math.PI*2); c.fill();
    c.fillStyle = T.parapet; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI*2); c.fill();
    c.strokeStyle = "rgba(0,0,0,.45)"; c.lineWidth = lw*1.5; c.stroke();
    const k = Math.max(8, Math.round(R*2*Math.PI/(S*.38)));
    c.fillStyle = T.parapetTop; c.strokeStyle = T.slabLine; c.lineWidth = lw;
    for (let i = 0; i < k; i++) {
      const a0 = i/k*Math.PI*2, a1 = a0 + Math.PI*2/k*.55, r0 = R*.86, r1 = R*.99;
      c.beginPath(); c.arc(cx, cy, r1, a0, a1); c.arc(cx, cy, r0, a1, a0, true); c.closePath(); c.fill(); c.stroke();
    }
    const r = R*.74, slate = scheme === "dark" ? ["#5A6470", "#3A424C"] : ["#7D8A97", "#4E5966"];
    const g = c.createRadialGradient(cx - r*.3, cy - r*.3, r*.1, cx, cy, r); g.addColorStop(0, slate[0]); g.addColorStop(1, slate[1]);
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI*2); c.fill();
    c.strokeStyle = "rgba(0,0,0,.3)"; c.lineWidth = lw;
    for (let i = 0; i < 16; i++) { const a = i/16*Math.PI*2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a)*r, cy + Math.sin(a)*r); c.stroke(); }
    for (const f of [.4, .7]) { c.beginPath(); c.arc(cx, cy, r*f, 0, Math.PI*2); c.stroke(); }
    c.fillStyle = "#3A3029"; c.beginPath(); c.arc(cx, cy, S*.07, 0, Math.PI*2); c.fill();
  }

  function dirtPath(c, x, y, S, v){
    c.fillStyle = T.path; c.fillRect(x, y, S, S);
    const r = rng(701 + v); c.fillStyle = T.pathDark;
    for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(x + S*(.1 + .8*r()), y + S*(.1 + .8*r()), S*(.02 + .02*r()), 0, 7); c.fill(); }
  }

  function bandRects(x, y, S, nb, t = 0.4){
    const a = S*(0.5 - t/2), out = [];
    const any = nb.n || nb.e || nb.s || nb.w;
    const horiz = nb.e || nb.w || !any, vert = nb.n || nb.s;
    if (horiz) out.push([x + (nb.w || !any ? 0 : a), y + a, (nb.w || !any ? a : 0) + S*t + (nb.e || !any ? a : 0), S*t]);
    if (vert) out.push([x + a, y + (nb.n ? 0 : a), S*t, (nb.n ? a : 0) + S*t + (nb.s ? a : 0)]);
    if (any && !horiz && !vert) out.push([x + a, y + a, S*t, S*t]);
    return out;
  }
  function crumbled(c, x, y, S, v, nb = {}){
    const r = rng(131 + v);
    for (const [bx, by, bw, bh] of bandRects(x, y, S, nb, 0.36)) bricks(c, bx, by, bw, bh, S, v);

    for (let i = 0; i < 4; i++) r();
    c.fillStyle = P.wall; c.strokeStyle = P.mortar; c.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const bx = x + S*(0.1 + 0.8*r()), by = y + (r() < .5 ? S*(0.08 + 0.1*r()) : S*(0.8 + 0.1*r())); c.save(); c.translate(bx, by); c.rotate(r()*1.2 - .6); c.fillRect(-S*0.07, -S*0.04, S*0.14, S*0.08); c.restore(); }
  }
  function stump(c, x, y, S, v){
    const cx = x + S/2 + (v-1)*S*0.06, cy = y + S/2, R0 = S*(0.24 + 0.04*v);
    c.fillStyle = P.barkLine; for (const a of [0.3, 2.1, 4.0]) { c.beginPath(); c.ellipse(cx + Math.cos(a+v)*R0*0.95, cy + Math.sin(a+v)*R0*0.95, R0*0.35, R0*0.18, a+v, 0, 7); c.fill(); }
    c.fillStyle = P.bark; c.beginPath(); c.arc(cx, cy, R0, 0, 7); c.fill();
    c.fillStyle = P.ring; c.beginPath(); c.arc(cx, cy, R0*0.8, 0, 7); c.fill();
    c.strokeStyle = P.ringLine; c.lineWidth = Math.max(1, S/48);
    for (const k of [0.55, 0.3]) { c.beginPath(); c.arc(cx + R0*0.05, cy, R0*k, 0, 7); c.stroke(); }
    if (v === 2) { c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + R0*0.7, cy - R0*0.3); c.stroke(); }
  }

  function fallenTree(c, x, y, S, n, dir = "h", v = 0){
    const L = n*S, w = S*0.34, r = rng(151 + v);
    c.save(); c.translate(x, y); if (dir === "v") { c.translate(S, 0); c.rotate(Math.PI/2); }
    const ty = S/2 - w/2;

    c.strokeStyle = P.barkLine; c.lineWidth = S*0.07; c.lineCap = "round";
    for (let i = 1; i < n; i++) { const bx = i*S - S*0.2 + r()*S*0.3, up = r() < .5 ? -1 : 1; c.beginPath(); c.moveTo(bx, S/2); c.lineTo(bx + S*0.22, S/2 + up*S*0.36); c.stroke(); }

    c.fillStyle = P.barkLine; c.beginPath(); c.ellipse(S*0.22, S/2, S*0.16, S*0.34, 0, 0, 7); c.fill();
    c.fillStyle = P.bark; rr(c, S*0.2, ty, L - S*0.3, w, w/2); c.fill();
    c.strokeStyle = P.barkLine; c.lineWidth = Math.max(1, S/40);
    for (let i = 0; i < n*2; i++) { const lx = S*0.4 + r()*(L - S*0.9); c.beginPath(); c.moveTo(lx, ty + w*0.3); c.lineTo(lx + S*0.18, ty + w*0.3); c.stroke(); }
    c.fillStyle = P.ring; c.beginPath(); c.ellipse(L - S*0.1, S/2, w*0.22, w/2, 0, 0, 7); c.fill();
    c.strokeStyle = P.ringLine; c.beginPath(); c.ellipse(L - S*0.1, S/2, w*0.1, w*0.26, 0, 0, 7); c.stroke();
    c.restore();
  }
  function fence(c, x, y, S, v, nb = {}){
    const any = nb.n || nb.e || nb.s || nb.w;
    const horiz = nb.e || nb.w || !any, vert = nb.n || nb.s, m = S/2;
    c.strokeStyle = P.fence; c.lineWidth = Math.max(2, S/18); c.lineCap = "butt";
    const rails = (x0, y0, x1, y1) => { for (const o of [-S*0.06, S*0.06]) { c.beginPath(); if (y0 === y1) { c.moveTo(x0, y0 + o); c.lineTo(x1, y1 + o); } else { c.moveTo(x0 + o, y0); c.lineTo(x1 + o, y1); } c.stroke(); } };
    if (horiz) rails(x + (nb.w || !any ? 0 : m), y + m, x + (nb.e || !any ? S : m), y + m);
    if (vert) rails(x + m, y + (nb.n ? 0 : m), x + m, y + (nb.s ? S : m));
    c.fillStyle = P.fenceDark; const p = S*0.13;
    c.fillRect(x + m - p/2, y + m - p/2, p, p);
    if (horiz && !vert) for (const px of [0.0, 1.0]) if ((px === 0 ? (nb.w || !any) : (nb.e || !any))) c.fillRect(x + S*px - p/2 + (px ? -1 : 1), y + m - p/2, p*0.8, p);
  }
  function tree(c, cx, cy, R0, v, S){
    const r = rng(171 + v), k = 7 + (v % 3);
    c.fillStyle = "rgba(0,0,0,.14)"; c.beginPath(); c.arc(cx + R0*0.1, cy + R0*0.14, R0, 0, 7); c.fill();
    const lobes = []; for (let i = 0; i < k; i++) { const a = i/k*Math.PI*2 + r()*0.3; lobes.push([cx + Math.cos(a)*R0*0.72, cy + Math.sin(a)*R0*0.72, R0*(0.34 + 0.08*r())]); }
    c.fillStyle = P.canopyEdge; for (const [lx, ly, lr] of lobes) { c.beginPath(); c.arc(lx, ly, lr + Math.max(1, S/40), 0, 7); c.fill(); }
    c.beginPath(); c.arc(cx, cy, R0*0.75, 0, 7); c.fill();
    c.fillStyle = P.canopy; for (const [lx, ly, lr] of lobes) { c.beginPath(); c.arc(lx, ly, lr, 0, 7); c.fill(); }
    c.beginPath(); c.arc(cx, cy, R0*0.74, 0, 7); c.fill();
    c.fillStyle = P.canopyHi; c.beginPath(); c.arc(cx - R0*0.25, cy - R0*0.25, R0*0.32, 0, 7); c.fill();
    c.strokeStyle = P.canopyEdge; c.lineWidth = Math.max(1, S/40); c.lineCap = "round";
    for (let i = 0; i < 3; i++) { const a = r()*7, d = R0*0.35; c.beginPath(); c.arc(cx + Math.cos(a)*d, cy + Math.sin(a)*d, R0*0.14, a + 1, a + 3); c.stroke(); }
  }
  function water(c, x, y, S){ c.fillStyle = P.water; c.fillRect(x, y, S, S);
    c.strokeStyle = P.waterLine; c.lineWidth = Math.max(1, S/22); c.lineCap = "round"; const cx = x + S/2, cy = y + S/2;
    for (const [dx, dy] of [[-0.12, -0.1], [0.1, 0.14]]) { const X = cx + dx*S - S*0.16, Y = cy + dy*S; c.beginPath(); c.moveTo(X, Y); c.quadraticCurveTo(X + S*0.08, Y - S*0.08, X + S*0.16, Y); c.quadraticCurveTo(X + S*0.24, Y + S*0.08, X + S*0.32, Y); c.stroke(); } }
  function pit(c, x, y, S){ c.fillStyle = P.pit; c.fillRect(x, y, S, S); c.fillStyle = P.pitDeep; c.fillRect(x + S*.18, y + S*.18, S*.64, S*.64); }
  function rr(c, x, y, w, h, r){ c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  function wetCobble(c, x, y, S, v){
    cobble(c, x, y, S, v + 5);
    const r = rng(201 + v);
    c.fillStyle = Q.wet;
    for (let i = 0; i < 2; i++) { c.beginPath(); c.ellipse(x + S*(0.3 + 0.4*r()), y + S*(0.3 + 0.4*r()), S*(0.2 + 0.08*r()), S*(0.13 + 0.05*r()), r(), 0, 7); c.fill(); }
    c.fillStyle = Q.dirt; c.globalAlpha = .55;
    for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x + S*(0.1 + 0.8*r()), y + S*(0.1 + 0.8*r()), S*0.035, 0, 7); c.fill(); }
    c.globalAlpha = 1;
    c.strokeStyle = Q.sheen; c.lineWidth = Math.max(1, S/30); c.lineCap = "round";
    for (let i = 0; i < 2; i++) { const sx = x + S*(0.22 + 0.5*r()), sy = y + S*(0.25 + 0.5*r()); c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + S*0.14, sy - S*0.05); c.stroke(); }
  }

  function junkCobble(c, x, y, S, v){
    cobble(c, x, y, S, v + 8);
    const r = rng(221 + v);
    const lw = Math.max(1, S/36);
    if (v === 0) {
      const cx = x + S*0.5, cy = y + S*0.5, R0 = S*0.3;
      c.strokeStyle = Q.crateLine; c.lineWidth = S*0.06; c.beginPath(); c.arc(cx, cy, R0, 0.4, Math.PI*2 - 0.2); c.stroke();
      c.lineWidth = lw*1.4; for (let i = 0; i < 6; i++) { const a = i*Math.PI/3 + 0.2; if (i === 4) continue; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a)*R0, cy + Math.sin(a)*R0); c.stroke(); }
      c.fillStyle = Q.crate; c.beginPath(); c.arc(cx, cy, S*0.07, 0, 7); c.fill(); c.stroke();
    } else if (v === 1) {
      const bx = x + S*0.2, by = y + S*0.22, w = S*0.5;
      c.save(); c.translate(bx + w/2, by + w/2); c.rotate(0.25);
      c.fillStyle = Q.crate; c.strokeStyle = Q.crateLine; c.lineWidth = lw;
      c.beginPath(); c.moveTo(-w/2, -w/2); c.lineTo(w/2, -w/2); c.lineTo(w/2, w*0.1); c.lineTo(w*0.15, w*0.22); c.lineTo(-w*0.05, w/2); c.lineTo(-w/2, w/2); c.closePath(); c.fill(); c.stroke();
      for (const k of [-0.17, 0.17]) { c.beginPath(); c.moveTo(-w/2, k*w); c.lineTo(w/2, k*w); c.stroke(); }
      c.beginPath(); c.moveTo(-w/2, -w/2); c.lineTo(w*0.15, w*0.22); c.stroke();
      c.restore();
      c.fillStyle = Q.crate; for (let i = 0; i < 2; i++) { c.save(); c.translate(x + S*(0.65 + 0.2*r()), y + S*(0.7 + 0.15*r())); c.rotate(r()*2); c.fillRect(-S*0.12, -S*0.025, S*0.24, S*0.05); c.restore(); }
    } else {
      c.fillStyle = Q.trash; c.strokeStyle = Q.crateLine; c.lineWidth = lw;
      c.beginPath(); c.ellipse(x + S*0.35, y + S*0.6, S*0.18, S*0.11, 0.4, 0, 7); c.fill();
      c.fillStyle = Q.crate; c.beginPath(); c.arc(x + S*0.66, y + S*0.36, S*0.15, 0, 7); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(x + S*0.55, y + S*0.36); c.lineTo(x + S*0.77, y + S*0.36); c.stroke();
      c.fillStyle = Q.sheen; c.fillRect(x + S*0.6, y + S*0.72, S*0.2, S*0.04);
    }
  }

  function brokenCobble(c, x, y, S, v){
    c.fillStyle = Q.dirt; c.fillRect(x, y, S, S);
    const r = rng(241 + v), rows = 3, h = S/rows;
    c.lineWidth = Math.max(1, S/40); c.strokeStyle = P.stoneEdge;
    let k = 0;
    for (let j = 0; j < rows; j++) {
      let px = -((j + v) % 2) * S*0.18;
      while (px < S) {
        const w = S*(0.26 + 0.14*r());
        const x0 = Math.max(0, px) + S*0.035, x1 = Math.min(S, px + w) - S*0.035;
        const missing = r() < 0.45;
        if (x1 - x0 > S*0.06 && !missing) { c.fillStyle = P.stone; rr(c, x + x0, y + j*h + S*0.04, x1 - x0, h - S*0.08, S*0.06); c.fill(); c.stroke(); }
        px += w; k++;
      }
    }
    for (let i = 0; i < 3; i++) { c.save(); c.translate(x + S*(0.15 + 0.7*r()), y + S*(0.15 + 0.7*r())); c.rotate(r()*1.6 - .8); c.fillStyle = P.stone; rr(c, -S*0.09, -S*0.06, S*0.18, S*0.12, S*0.04); c.fill(); c.stroke(); c.restore(); }
  }

  function crackedBoards(c, x, y, S, v){
    boards(c, x, y, S, v + 4);
    const r = rng(261 + v); c.strokeStyle = Q.hole; c.lineWidth = Math.max(1, S/34); c.lineCap = "round";
    for (let i = 0; i < 2; i++) { let cx = x + S*(0.1 + 0.3*r()), cy = y + S*(0.15 + 0.7*r()); c.beginPath(); c.moveTo(cx, cy); for (let s = 0; s < 4; s++) { cx += S*(0.1 + 0.06*r()); cy += S*(r() - .5)*0.12; c.lineTo(cx, cy); } c.stroke(); }
    if (v !== 1) { const hx = x + S*(0.35 + 0.25*r()), hy = y + S*(0.4 + 0.2*r());
      c.fillStyle = Q.hole; c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + S*0.2, hy - S*0.05); c.lineTo(hx + S*0.26, hy + S*0.08); c.lineTo(hx + S*0.12, hy + S*0.16); c.lineTo(hx + S*0.02, hy + S*0.12); c.closePath(); c.fill(); }
    c.fillStyle = P.woodLine; for (let i = 0; i < 3; i++) { c.save(); c.translate(x + S*(0.15 + 0.7*r()), y + S*(0.15 + 0.7*r())); c.rotate(r()*3); c.fillRect(-S*0.07, -S*0.012, S*0.14, S*0.025); c.restore(); }
  }

  function woodWall(c, x, y, S, v){
    c.fillStyle = Q.wallWood; c.fillRect(x, y, S, S);
    const r = rng(281 + v), n = 3;
    c.fillStyle = Q.wallWoodLine;
    for (let j = 1; j < n; j++) c.fillRect(x, y + j*S/n - 1, S, Math.max(2, S/28));
    for (let j = 0; j < n; j++) { const jx = S*(0.25 + 0.5*r()); c.fillRect(x + jx, y + j*S/n, Math.max(2, S/28), S/n);
      c.fillStyle = Q.wallWoodHi; c.fillRect(x + S*0.06, y + j*S/n + S*0.12, S*(0.15 + 0.15*r()), Math.max(1, S/40)); c.fillStyle = Q.wallWoodLine; }
    c.fillStyle = "rgba(0,0,0,.22)"; c.fillRect(x, y + S - 3, S, 3);
  }

  function deadTree(c, x, y, S, v, size = 1){
    const r = rng(301 + v), W = S*size, cx = x + W/2, cy = y + W/2, R0 = W*0.42;
    c.fillStyle = "rgba(0,0,0,.13)"; c.beginPath(); c.arc(cx + W*0.04, cy + W*0.05, W*0.1, 0, 7); c.fill();
    c.strokeStyle = Q.deadLine; c.lineCap = "round";
    const branch = (bx, by, a, len, w, depth) => {
      const ex = bx + Math.cos(a)*len, ey = by + Math.sin(a)*len;
      c.lineWidth = w; c.beginPath(); c.moveTo(bx, by); c.lineTo(ex, ey); c.stroke();
      if (depth > 0) { branch(ex, ey, a - 0.45 - r()*0.2, len*0.62, w*0.6, depth - 1); branch(ex, ey, a + 0.4 + r()*0.25, len*0.55, w*0.6, depth - 1); }
    };
    const k = 4 + (v % 2) + (size > 1 ? 1 : 0);
    for (let i = 0; i < k; i++) branch(cx, cy, i/k*Math.PI*2 + r()*0.6, R0*(0.45 + 0.1*r()), Math.max(1.5, W*0.05), size > 1 ? 2 : 1);
    c.fillStyle = Q.deadBark; c.beginPath(); c.arc(cx, cy, W*(size > 1 ? 0.12 : 0.13), 0, 7); c.fill();
    c.strokeStyle = Q.deadLine; c.lineWidth = Math.max(1, S/40); c.beginPath(); c.arc(cx, cy, W*0.06, 0, 7); c.stroke();
  }

  function table(c, x, y, S, n = 1, dir = "h"){
    c.fillStyle = "rgba(0,0,0,.14)"; c.strokeStyle = Q.tableLine; c.lineWidth = Math.max(1, S/36);
    if (n === 1) { const cx = x + S/2, cy = y + S/2; c.beginPath(); c.arc(cx + 2, cy + 3, S*0.36, 0, 7); c.fill();
      c.fillStyle = Q.table; c.beginPath(); c.arc(cx, cy, S*0.36, 0, 7); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(cx - S*0.34, cy); c.lineTo(cx + S*0.34, cy); c.stroke();
      c.fillStyle = Q.tableHi; c.beginPath(); c.arc(cx - S*0.12, cy - S*0.14, S*0.06, 0, 7); c.fill(); return; }
    const L = n*S, w = S*0.7; c.save(); c.translate(x, y); if (dir === "v") { c.translate(S, 0); c.rotate(Math.PI/2); }
    c.fillRect(S*0.08 + 2, S*0.15 + 3, L - S*0.16, w); c.fillStyle = Q.table; c.fillRect(S*0.08, S*0.15, L - S*0.16, w); c.strokeRect(S*0.08, S*0.15, L - S*0.16, w);
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(S*0.08, S*0.15 + i*w/4); c.lineTo(L - S*0.08, S*0.15 + i*w/4); c.stroke(); }
    c.restore();
  }

  function barrel(c, x, y, S, v){
    const cx = x + S/2 + (v - 1)*S*0.04, cy = y + S/2, R0 = S*0.34, lw = Math.max(1, S/36);
    c.fillStyle = "rgba(0,0,0,.15)"; c.beginPath(); c.arc(cx + 2, cy + 3, R0, 0, 7); c.fill();
    c.fillStyle = Q.crate; c.strokeStyle = Q.crateLine; c.lineWidth = lw*1.6;
    c.beginPath(); c.arc(cx, cy, R0, 0, 7); c.fill(); c.stroke();
    c.lineWidth = lw; c.beginPath(); c.arc(cx, cy, R0*0.78, 0, 7); c.stroke();
    for (const k of [-0.3, 0, 0.3]) { c.beginPath(); c.moveTo(cx - R0*0.74, cy + k*R0); c.lineTo(cx + R0*0.74, cy + k*R0); c.stroke(); }
    c.fillStyle = Q.crateLine; c.beginPath(); c.arc(cx + R0*0.4, cy - R0*0.45, S*0.03, 0, 7); c.fill();
  }

  function crate(c, x, y, S, v){
    const w = S*0.7, lw = Math.max(1, S/36);
    c.save(); c.translate(x + S/2, y + S/2); c.rotate((v - 1)*0.08);
    c.fillStyle = "rgba(0,0,0,.15)"; c.fillRect(-w/2 + 2, -w/2 + 3, w, w);
    c.fillStyle = Q.crate; c.strokeStyle = Q.crateLine; c.lineWidth = lw*1.6;
    c.fillRect(-w/2, -w/2, w, w); c.strokeRect(-w/2, -w/2, w, w);
    c.lineWidth = lw;
    for (const k of [-1/6, 1/6]) { c.beginPath(); c.moveTo(-w/2, k*w); c.lineTo(w/2, k*w); c.stroke(); }
    c.lineWidth = lw*2; c.beginPath(); c.moveTo(-w/2 + lw, -w/2 + lw); c.lineTo(w/2 - lw, w/2 - lw); c.stroke();
    c.restore();
  }
  function chair(c, x, y, S, facing = "s"){
    const a = { s: 0, w: Math.PI/2, n: Math.PI, e: -Math.PI/2 }[facing];
    c.save(); c.translate(x + S/2, y + S/2); c.rotate(a);
    c.fillStyle = "rgba(0,0,0,.14)"; c.fillRect(-S*0.2 + 2, -S*0.2 + 3, S*0.4, S*0.4);
    c.fillStyle = Q.table; c.strokeStyle = Q.tableLine; c.lineWidth = Math.max(1, S/36);
    c.fillRect(-S*0.2, -S*0.2, S*0.4, S*0.4); c.strokeRect(-S*0.2, -S*0.2, S*0.4, S*0.4);
    c.fillStyle = Q.tableLine; c.fillRect(-S*0.22, -S*0.26, S*0.44, S*0.1);
    c.restore();
  }

  const TS = {
    light: { sand:"#E4D3A8", wetSand:"#CDBB8E", deep:"#6FA1BA", foam:"#F7FBFC", kerb:"#B9B3A6", kerbLine:"#7D776C",
      moss:"#8FA06A", mossDark:"#6F8350", caveWater:"#7FA9BC", caveRock:"#9C968B", caveRockDark:"#8A8479", caveEdge:"#5E594F",
      soil:"#A88C66", strata1:"#8E887E", strata2:"#787268", leaf:"#5F8048", leafHi:"#7C9C60", leafEdge:"#3F5A30",
      plank:"#B08A5E", plankLine:"#7A5C3C", plankHi:"#C29C70", rope:"#8E7656", post:"#6E5236",
      slab:"#CFC9BC", slabLine:"#9E978A", parapet:"#857E72", parapetTop:"#ABA496",
      stripeA:"#B4483A", stripeB:"#F1EAD8", stripeC:"#3E7E90", valance:"#8A3125", well:"#A39D92", wellLine:"#6E685E",
      fruitA:"#C8603E", fruitB:"#E0B83C", fruitC:"#7FA048", counter:"#8A6240", counterTop:"#A57A52", counterEdge:"#5A3F28", mug:"#E8E2D2",
      hearth:"#2A211A", surround:"#8E887E", flame1:"#E8892A", flame2:"#F8D35A", glow:"rgba(245,150,50,",
      flowerA:"#FFFFFF", flowerB:"#F0C93A", flowerC:"#A784C8", grate:"#4A4844",
      path:"#C2AA80", pathDark:"#A48C64", pathEdge:"#B19A72" },
    dark: { sand:"#6B5F48", wetSand:"#574D3A", deep:"#24465A", foam:"#A9C7D6", kerb:"#6A6B70", kerbLine:"#2A2B2F",
      moss:"#3F4F30", mossDark:"#2E3A24", caveWater:"#1F3A47", caveRock:"#55575E", caveRockDark:"#45474D", caveEdge:"#1B1C1F",
      soil:"#4E3F2E", strata1:"#4A4A50", strata2:"#3C3C42", leaf:"#2F4A2A", leafHi:"#44663A", leafEdge:"#1E3019",
      plank:"#6E5640", plankLine:"#3E3024", plankHi:"#806650", rope:"#9A8A6E", post:"#4A3A2C",
      slab:"#5A5B60", slabLine:"#3A3B40", parapet:"#76777E", parapetTop:"#878891",
      stripeA:"#8E3A30", stripeB:"#C9BFA8", stripeC:"#2F5F6E", valance:"#5E241D", well:"#6E7077", wellLine:"#3C3D42",
      fruitA:"#B0553A", fruitB:"#C8A23A", fruitC:"#6E8F3A", counter:"#6A4F38", counterTop:"#7E6048", counterEdge:"#3E2E20", mug:"#B9B2A0",
      hearth:"#15110E", surround:"#85827C", flame1:"#E08A2E", flame2:"#F4C74E", glow:"rgba(240,150,60,",
      flowerA:"#D8D2C0", flowerB:"#C9B24A", flowerC:"#9A7FB8", grate:"#2A2B2F",
      path:"#5A4A36", pathDark:"#46392A", pathEdge:"#4F412F" }
  };
  let T = TS.light;

  function livingTree(c, cx, cy, R, v, S){
    const keep = [P.canopy, P.canopyHi, P.canopyEdge];
    [P.canopy, P.canopyHi, P.canopyEdge] = [T.leaf, T.leafHi, T.leafEdge];
    c.fillStyle = "rgba(0,0,0,.22)"; c.beginPath(); c.arc(cx + R*.18, cy + R*.22, R*1.02, 0, 7); c.fill();
    tree(c, cx, cy, R, v + 3, S);
    const r = rng(301 + v); c.fillStyle = T.leafHi; c.globalAlpha = .55;
    for (let i = 0; i < 4; i++) { const a = r()*7, d = R*(.2 + .35*r()); c.beginPath(); c.arc(cx + Math.cos(a)*d - R*.1, cy + Math.sin(a)*d - R*.1, R*.13, 0, 7); c.fill(); }
    c.globalAlpha = 1; [P.canopy, P.canopyHi, P.canopyEdge] = keep;
  }

  function stall(c, x, y, w, h, S, scheme = 0){
    const a = scheme ? T.stripeC : T.stripeA, m = S*.06, X = x + m, Y = y + m, Wd = w*S - 2*m, Hd = h*S - 2*m;
    c.fillStyle = "rgba(0,0,0,.2)"; c.fillRect(X + S*.06, Y + S*.08, Wd, Hd);
    const n = Math.round(w*4); for (let i = 0; i < n; i++) { c.fillStyle = i % 2 ? T.stripeB : a; c.fillRect(X + i*Wd/n, Y, Wd/n + .5, Hd - S*.12); }
    c.fillStyle = "rgba(0,0,0,.12)"; c.fillRect(X, Y + Hd*.5 - S*.12, Wd, S*.03);
    const k = w*5; c.fillStyle = T.valance;
    for (let i = 0; i < k; i++) { c.beginPath(); c.arc(X + (i + .5)*Wd/k, Y + Hd - S*.12, Wd/k/2, 0, Math.PI); c.fill(); }
    c.fillRect(X, Y + Hd - S*.15, Wd, S*.04);
    const r = rng(331 + w*7 + h + scheme), fr = [T.fruitA, T.fruitB, T.fruitC];
    for (let i = 0; i < w*4; i++) { c.fillStyle = fr[Math.floor(r()*3)]; c.beginPath(); c.arc(X + S*.1 + r()*(Wd - S*.2), Y + Hd - S*.02, S*.045, 0, 7); c.fill(); }
  }
  function stoneRing(c, cx, cy, R0, R1, k, S){
    c.lineWidth = Math.max(1, S/40);
    for (let i = 0; i < k; i++) { const a0 = i/k*Math.PI*2 + .03, a1 = (i + 1)/k*Math.PI*2 - .03;
      c.beginPath(); c.arc(cx, cy, R1, a0, a1); c.arc(cx, cy, R0, a1, a0, true); c.closePath(); c.fillStyle = T.well; c.fill(); c.strokeStyle = T.wellLine; c.stroke(); }
  }
  function well(c, x, y, S){
    const cx = x + S/2, cy = y + S/2;
    c.fillStyle = "rgba(0,0,0,.2)"; c.beginPath(); c.arc(cx + S*.05, cy + S*.07, S*.42, 0, 7); c.fill();
    c.fillStyle = T.deep; c.beginPath(); c.arc(cx, cy, S*.3, 0, 7); c.fill();
    c.fillStyle = "rgba(0,0,0,.35)"; c.beginPath(); c.arc(cx, cy, S*.2, 0, 7); c.fill();
    stoneRing(c, cx, cy, S*.28, S*.41, 10, S);
    c.fillStyle = T.post; c.fillRect(x + S*.04, cy - S*.05, S*.92, S*.1); c.fillRect(x + S*.04, cy - S*.1, S*.1, S*.2); c.fillRect(x + S*.86, cy - S*.1, S*.1, S*.2);
    c.strokeStyle = T.rope; c.lineWidth = Math.max(1, S/40); c.beginPath(); c.moveTo(cx + S*.08, cy); c.lineTo(cx + S*.08, cy + S*.12); c.stroke();
    c.fillStyle = T.plank; c.fillRect(cx + S*.02, cy + S*.11, S*.12, S*.09);
  }

  function fountain(c, x, y, S){
    const cx = x + S, cy = y + S, oct = R => { c.beginPath(); for (let i = 0; i < 8; i++) { const a = (i + .5)/8*Math.PI*2; i ? c.lineTo(cx + Math.cos(a)*R, cy + Math.sin(a)*R) : c.moveTo(cx + Math.cos(a)*R, cy + Math.sin(a)*R); } c.closePath(); };
    c.fillStyle = "rgba(0,0,0,.2)"; c.save(); c.translate(S*.06, S*.08); oct(S*.92); c.fill(); c.restore();
    c.fillStyle = T.well; oct(S*.92); c.fill(); c.strokeStyle = T.wellLine; c.lineWidth = Math.max(1, S/36); c.stroke();
    c.fillStyle = P.water; oct(S*.74); c.fill(); c.stroke();
    c.strokeStyle = P.waterLine; c.lineWidth = Math.max(1, S/30); c.globalAlpha = .8;
    for (const k of [.34, .52]) { c.beginPath(); c.arc(cx, cy, S*k, 0, 7); c.stroke(); } c.globalAlpha = 1;
    c.fillStyle = T.well; c.beginPath(); c.arc(cx, cy, S*.2, 0, 7); c.fill(); c.strokeStyle = T.wellLine; c.stroke();
    c.fillStyle = P.water; c.beginPath(); c.arc(cx, cy, S*.09, 0, 7); c.fill();
    c.fillStyle = P.waterLine; c.beginPath(); c.arc(cx, cy, S*.04, 0, 7); c.fill();
  }

  function counter(c, x, y, S, v, nb = {}){
    const any = nb.n || nb.e || nb.s || nb.w, t = S*.3, m = S/2;
    const parts = [[x + m - t, y + m - t, 2*t, 2*t]];
    if (nb.w || !any) parts.push([x, y + m - t, m, 2*t]);
    if (nb.e || !any) parts.push([x + m, y + m - t, m, 2*t]);
    if (nb.n) parts.push([x + m - t, y, 2*t, m]);
    if (nb.s) parts.push([x + m - t, y + m, 2*t, m]);
    c.fillStyle = "rgba(0,0,0,.18)"; for (const [a, b, w, h] of parts) c.fillRect(a + S*.04, b + S*.05, w, h);
    c.fillStyle = T.counter; for (const p of parts) c.fillRect(...p);
    const e = S*.04;
    c.fillStyle = T.counterTop;
    c.fillRect(x + m - t + e, y + m - t + e, 2*t - 2*e, 2*t - 2*e);
    if (nb.w || !any) c.fillRect(x, y + m - t + e, m, 2*t - 2*e);
    if (nb.e || !any) c.fillRect(x + m, y + m - t + e, m, 2*t - 2*e);
    if (nb.n) c.fillRect(x + m - t + e, y, 2*t - 2*e, m);
    if (nb.s) c.fillRect(x + m - t + e, y + m, 2*t - 2*e, m);
    const r = rng(351 + v); c.fillStyle = T.mug; c.strokeStyle = T.counterEdge; c.lineWidth = Math.max(1, S/50);
    for (let i = 0; i < 2; i++) { if (r() < .4) continue; const px = x + m + (r() - .5)*t, py = y + m + (r() - .5)*t; c.beginPath(); c.arc(px, py, S*.055, 0, 7); c.fill(); c.stroke(); }
  }

  function hearth(c, x, y, S){
    const fx = x + S*.18, fw = S*.64;
    c.fillStyle = T.surround; c.fillRect(fx - S*.06, y + S*.38, fw + S*.12, S*.62);
    c.fillStyle = T.hearth; c.fillRect(fx, y + S*.48, fw, S*.52);
    c.fillStyle = T.flame1; c.beginPath(); c.ellipse(x + S*.5, y + S*.8, S*.2, S*.13, 0, 0, 7); c.fill();
    c.fillStyle = T.flame2; c.beginPath(); c.ellipse(x + S*.47, y + S*.79, S*.1, S*.07, 0, 0, 7); c.fill();
    c.fillStyle = T.post; c.fillRect(x + S*.3, y + S*.86, S*.4, S*.06);
    const g = c.createRadialGradient(x + S/2, y + S, 0, x + S/2, y + S, S*1.5);
    g.addColorStop(0, T.glow + ".38)"); g.addColorStop(1, T.glow + "0)");
    c.fillStyle = g; c.fillRect(x - S, y + S, S*3, S*1.5);
  }

  function plankDeck(c, S, o, v, broken = false){
    const top = o.n ? 0 : S*.12, bot = o.s ? S : S*.88, k = 6, pw = S/k, r = rng(401 + v);
    if (!o.s) { c.fillStyle = "rgba(0,0,0,.22)"; c.fillRect(0, bot, S, S*.06); }
    for (let i = 0; i < k; i++) {
      if (broken && (i === (v % 3) + 1 || i === (v % 2) + 4)) continue;
      const jit = broken ? (r() - .5)*S*.05 : 0;
      c.fillStyle = (i + v) % 3 === 1 ? T.plankHi : T.plank; c.fillRect(i*pw + .5, top + jit, pw - 1.5, bot - top);
      c.fillStyle = T.plankLine; c.fillRect(i*pw + pw - 1.5, top + jit, 1, bot - top);
    }
    if (broken) { c.strokeStyle = T.plankLine; c.lineWidth = Math.max(1, S/40); const cx = S*.15 + (v % 3)*S*.2;
      c.beginPath(); c.moveTo(cx, top + (bot - top)*.3); c.lineTo(cx + pw*.6, top + (bot - top)*.55); c.lineTo(cx, top + (bot - top)*.8); c.stroke(); }
    c.fillStyle = T.post;
    if (!o.n) c.fillRect(0, top - S*.02, S, S*.06);
    if (!o.s) c.fillRect(0, bot - S*.04, S, S*.06);
    for (const [has, px] of [[o.w, 0], [o.e, S - S*.12]]) if (!has) { if (!o.n) c.fillRect(px, top - S*.06, S*.12, S*.12); if (!o.s) c.fillRect(px, bot - S*.06, S*.12, S*.12); }
  }
  function ropeDeck(c, S, o, v){
    const top = o.n ? 0 : S*.25, bot = o.s ? S : S*.75, r = rng(421 + v), k = 5, pw = S/k;
    for (let i = 0; i < k; i++) { if (r() < .18) continue; const a = (r() - .5)*.25;
      c.save(); c.translate((i + .5)*pw, (top + bot)/2); c.rotate(a); c.fillStyle = i % 2 ? T.plankHi : T.plank; c.fillRect(-pw*.32, -(bot - top)/2, pw*.64, bot - top); c.restore(); }
    c.strokeStyle = T.rope; c.lineWidth = Math.max(1.5, S/28);
    c.beginPath(); if (!o.n) { c.moveTo(0, top); c.lineTo(S, top); } if (!o.s) { c.moveTo(0, bot); c.lineTo(S, bot); } c.stroke();
    c.fillStyle = T.post;
    for (const [has, px] of [[o.w, 0], [o.e, S - S*.12]]) if (!has) { if (!o.n) c.fillRect(px, top - S*.08, S*.12, S*.12); if (!o.s) c.fillRect(px, bot - S*.04, S*.12, S*.12); }
  }
  function stoneDeck(c, S, o){
    c.fillStyle = T.slab; c.fillRect(0, 0, S, S);
    c.strokeStyle = T.slabLine; c.lineWidth = Math.max(1, S/48);
    for (let j = 0; j < 2; j++) for (let i = -1; i < 3; i++) c.strokeRect(i*S/2 + (j % 2)*S*.25, j*S/2, S/2, S/2);
    for (const [has, py] of [[o.n, 0], [o.s, S - S*.3]]) if (!has) {
      c.fillStyle = T.parapet; c.fillRect(0, py, S, S*.3);
      c.fillStyle = T.parapetTop; c.fillRect(0, py + S*.06, S, S*.18);
      c.fillStyle = T.slabLine; for (let i = 0; i < 3; i++) c.fillRect(i*S/3, py + S*.06, 1, S*.18);
      if (py) { c.fillStyle = "rgba(0,0,0,.25)"; c.fillRect(0, S - 2, S, 2); }
    }
  }

  function grassFlowers(c, x, y, S, v){ grass(c, x, y, S, v); const r = rng(501 + v), cols = [T.flowerA, T.flowerB, T.flowerC];
    for (let k = 0; k < 2; k++) { const cx = x + S*(.2 + .6*r()), cy = y + S*(.2 + .6*r()); c.fillStyle = cols[(v + k) % 3];
      for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(cx + (r() - .5)*S*.22, cy + (r() - .5)*S*.22, S*.028, 0, 7); c.fill(); } } }
  function grassStones(c, x, y, S, v){ grass(c, x, y, S, v + 1); const r = rng(521 + v); c.fillStyle = P.rock; c.strokeStyle = P.rockEdge; c.lineWidth = Math.max(1, S/48);
    rock(c, x + S*(.3 + .4*r()), y + S*(.3 + .4*r()), S*.08, r); if (v % 2) rock(c, x + S*(.2 + .6*r()), y + S*(.2 + .6*r()), S*.045, r); }
  function cobbleMoss(c, x, y, S, v){ cobble(c, x, y, S, v + 2); const r = rng(541 + v); c.fillStyle = T.moss; c.globalAlpha = .7;
    for (let i = 0; i < 6; i++) { c.beginPath(); c.ellipse(x + S*(.1 + .8*r()), y + S*(Math.floor(r()*3)/3 + (r() < .5 ? .02 : .31)), S*.06, S*.025, 0, 0, 7); c.fill(); } c.globalAlpha = 1; }
  function cobbleDrain(c, x, y, S, v){ cobble(c, x, y, S, v); c.fillStyle = T.grate; const g = S*.36, gx = x + S/2 - g/2, gy = y + S/2 - g/2; c.fillRect(gx, gy, g, g);
    c.fillStyle = P.cobble; for (let i = 1; i < 5; i++) c.fillRect(gx + i*g/5 - S*.012, gy + S*.03, S*.024, g - S*.06); }
  function boardsKnots(c, x, y, S, v){ boards(c, x, y, S, v + 1); const r = rng(561 + v); c.strokeStyle = P.woodLine; c.lineWidth = Math.max(1, S/48);
    for (let i = 0; i < 2; i++) { const cx = x + S*(.2 + .6*r()), cy = y + S*(Math.floor(r()*4) + .5)/4; c.beginPath(); c.ellipse(cx, cy, S*.06, S*.035, 0, 0, 7); c.stroke(); c.beginPath(); c.ellipse(cx, cy, S*.025, S*.014, 0, 0, 7); c.stroke(); } }
  function boardsPatch(c, x, y, S, v){ boards(c, x, y, S, v + 2); const j = 1 + v % 2, h = S/4; c.fillStyle = T.plank; c.fillRect(x + S*.18, y + j*h + 1, S*.5, h - 2);
    c.fillStyle = P.woodLine; for (const px of [.22, .64]) for (const py of [.3, .7]) { c.beginPath(); c.arc(x + S*px, y + j*h + h*py, S*.014, 0, 7); c.fill(); } }
  function rockPebbles(c, x, y, S, v){ rockFloor(c, x, y, S, v + 1); const r = rng(581 + v); c.fillStyle = P.rock; c.strokeStyle = P.rockEdge; c.lineWidth = 1;
    for (let i = 0; i < 6; i++) rock(c, x + S*(.12 + .76*r()), y + S*(.12 + .76*r()), S*(.025 + .02*r()), r); }
  function rockCracks(c, x, y, S, v){ rockFloor(c, x, y, S, v); const r = rng(601 + v); c.strokeStyle = P.rockEdge; c.lineWidth = Math.max(1, S/40); c.globalAlpha = .7;
    c.beginPath(); let px = x + S*(.1 + .2*r()), py = y + S*(.2 + .6*r()); c.moveTo(px, py); for (let i = 0; i < 4; i++) { px += S*(.12 + .1*r()); py += S*(r() - .5)*.25; c.lineTo(px, py); } c.stroke(); c.globalAlpha = 1; }

  const VARIATIONS = { grass: [grassFlowers, grassStones, grassFlowers], cobble: [cobbleMoss, cobbleMoss, cobbleDrain], boards: [boardsKnots, boardsPatch, boardsKnots], rock: [rockPebbles, rockCracks, rockPebbles] };

  function h2(i, j, s){ const v = Math.sin(i*127.1 + j*311.7 + s*74.7) * 43758.5453; return v - Math.floor(v); }

  function vnoise(x, y, s, p = 0){
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx*fx*(3 - 2*fx), uy = fy*fy*(3 - 2*fy);
    const w = k => p ? ((k % p) + p) % p : k;
    const a = h2(w(i), w(j), s), b = h2(w(i + 1), w(j), s), c = h2(w(i), w(j + 1), s), d = h2(w(i + 1), w(j + 1), s);
    return a + (b - a)*ux + (c - a)*uy + (a - b - c + d)*ux*uy;
  }
  const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0])*t, a[1] + (b[1] - a[1])*t, a[2] + (b[2] - a[2])*t];
  const cl01 = t => t < 0 ? 0 : t > 1 ? 1 : t;

  function edgeStyle(kind, style){
    if (kind === "path") {
      const D = hexRgb(T.path), Dk = hexRgb(T.pathDark), E = hexRgb(T.pathEdge);
      return { amp: .14, shade(f, u, v) {
        if (f < .4) return null;
        const n = vnoise(u*6, v*6, 31), pebble = vnoise(u*14, v*14, 32) > .8;
        const col = pebble ? Dk : mixRgb(D, Dk, n > .6 ? (n - .6)*1.6 : 0);
        if (f < .5) return [...E, 255*cl01((f - .4)/.1)*(.55 + .45*n)];
        return [...col, 255];
      } };
    }
    if (kind === "water") {
      const moss = style === "moss", W = hexRgb(moss ? T.caveWater : P.water), Dp = hexRgb(moss ? T.caveEdge : T.deep), F = hexRgb(T.foam),
        Sd = hexRgb(T.sand), Ws = hexRgb(T.wetSand), K = hexRgb(T.kerb), KL = hexRgb(T.kerbLine), M = hexRgb(T.moss), MD = hexRgb(T.mossDark);
      return { amp: { sand: .1, kerb: 0, moss: .12 }[style], shade(f, u, v) {
        if (f >= .5) {
          if (style === "kerb" && f < .52) return [...KL, 255];
          if (style === "sand" && f < .53) return [...F, 230];
          return [...mixRgb(W, Dp, cl01((f - .62)/.38)*(moss ? .35 : .45)), 255];
        }
        if (style === "sand") return f < .38 ? null : [...(f > .465 ? Ws : Sd), 255*cl01((f - .38)/.04)];
        if (style === "kerb") return f < .41 ? null : f < .42 ? [...KL, 255] : [...(Math.abs(((u + v)*2.5) % 1) < .04 ? KL : K), 255];
        if (f < .37) return null;
        const n = vnoise(u*5, v*5, 4); return [...(n > .6 ? MD : M), 255*cl01((f - .37)/.05)*(n > .35 ? 1 : .55)];
      } };
    }
    if (kind === "pit") {
      const Pt = hexRgb(P.pit), Pd = hexRgb(P.pitDeep), Rk = hexRgb(P.rock), Re = hexRgb(P.rockEdge), So = hexRgb(T.soil), S1 = hexRgb(T.strata1), S2 = hexRgb(T.strata2);
      return { amp: style === "cliff" ? .1 : .12, shade(f, u, v) {
        if (f >= .5) {
          if (f < .515) return [...Pd, 255];
          if (style === "cliff" && f < .66) { const band = Math.floor((f - .5)*55 + vnoise(u*3, v*3, 7)*1.5) % 2; return [...mixRgb(band ? S1 : S2, Pd, (f - .5)/.25), 255]; }
          return [...mixRgb(Pt, Pd, cl01((f - .55)/.3)), 255];
        }
        if (style === "cliff") return f < .43 ? null : [...So, 255*cl01((f - .43)/.03)];
        if (f < .4) return null;
        const n = vnoise(u*8, v*8, 3); if (n > .55) return [...(n > .75 ? Re : Rk), 255];
        return f > .47 ? [...Re, 90] : null;
      } };
    }
    const R = hexRgb(T.caveRock), RD = hexRgb(T.caveRockDark), E = hexRgb(T.caveEdge);
    return { amp: .13, shade(f, u, v) {
      if (f >= .5) { if (f < .525) return [...E, 255];
        const n = vnoise(u*3, v*3, 21, 9), m = vnoise(u*9, v*9, 22, 27);
        return [...(Math.abs(n - .5) < .018 && f > .6 ? E : m > .62 ? RD : R), 255]; }
      return f > .43 ? [0, 0, 0, 70*cl01((f - .43)/.07)] : null;
    } };
  }

  function edgeImage(kind, style, mask, x, y, px){
    const img = document.createElement("canvas"); img.width = img.height = px;
    const c = img.getContext("2d"), data = c.createImageData(px, px), D = data.data, st = edgeStyle(kind, style);
    const occ = (dx, dy) => (mask >> ((dx + 1) + (dy + 1)*3)) & 1;
    for (let py = 0; py < px; py++) for (let qx = 0; qx < px; qx++) {
      const a = (qx + .5)/px - .5, b = (py + .5)/px - .5, i = a < 0 ? -1 : 0, j = b < 0 ? -1 : 0, fu = a - i, fv = b - j;
      let f = occ(i, j)*(1 - fu)*(1 - fv) + occ(i + 1, j)*fu*(1 - fv) + occ(i, j + 1)*(1 - fu)*fv + occ(i + 1, j + 1)*fu*fv;
      const u = x + a, v = y + b;
      if (st.amp && f > .02 && f < .98) f += st.amp*(vnoise(u*2.3, v*2.3, 1) - .5) + st.amp*.5*(vnoise(u*7, v*7, 10) - .5);
      const col = st.shade(f, u, v);
      if (!col) continue;
      const k = (py*px + qx)*4; D[k] = col[0]; D[k + 1] = col[1]; D[k + 2] = col[2]; D[k + 3] = col[3];
    }
    c.putImageData(data, 0, 0);
    if (kind === "water" && mask === 511 && (x + 2*y) % 3 === 0) {
      const S = px; c.strokeStyle = P.waterLine; c.globalAlpha = .7; c.lineWidth = Math.max(1, S/22); c.lineCap = "round";
      const X = S*.34, Y = S*.5; c.beginPath(); c.moveTo(X, Y); c.quadraticCurveTo(X + S*.08, Y - S*.08, X + S*.16, Y); c.quadraticCurveTo(X + S*.24, Y + S*.08, X + S*.32, Y); c.stroke();
    }
    return img;
  }

  const LOOKS = {
    floor: [["grass", "Grass"], ["cobble", "Cobblestones"], ["boards", "Floorboards"], ["carpet", "Carpet"], ["rock", "Rock"],
      ["bridge", "Plank bridge"], ["bridge-stone", "Stone bridge"], ["bridge-rope", "Rope bridge"], ["path", "Dirt path"], ["wall-walk", "Wall-walk"], ["stairs", "Stairs"]],
    difficult: [["mud", "Mud"], ["wet-cobble", "Wet cobblestones"], ["junk", "Rubbish"], ["broken-pavement", "Broken pavement"], ["cracked-boards", "Cracked floorboards"], ["debris", "Rocky debris"],
      ["bridge-broken", "Damaged bridge"]],
    wall: [["roof", "Roof"], ["brick", "Brick"], ["battlement", "Battlements"], ["wood", "Wooden wall"], ["cave", "Cave wall"], ["tree", "Tree"], ["dead-tree", "Dead tree"], ["fireplace", "Fireplace"]],
    low: [["crumbled", "Crumbled wall"], ["fence", "Fence"], ["stump", "Tree stump"], ["bush", "Bushes"], ["log", "Fallen tree"], ["table", "Table"], ["chair", "Chair"], ["barrel", "Barrel"], ["crate", "Crate"],
      ["counter", "Bar counter"], ["merlons", "Merlons"], ["stall", "Market stall"], ["well", "Well"], ["fountain", "Fountain"]]
  };
  const PIECES = new Set(["tower", "stump", "bush", "log", "table", "chair", "barrel", "crate", "dead-tree", "roof", "tree", "stall", "well", "fountain", "fireplace"]);
  const BRIDGES = new Set(["bridge", "bridge-stone", "bridge-rope", "bridge-broken"]);
  const THEMES = [
    { id: "plain", name: "Plain" },

    { id: "wilderness", name: "Wilderness", floor: "grass", difficult: "mud", wall: "dead-tree", low: "bush", shore: "sand", rim: "cliff" },
    { id: "urban", name: "Urban", floor: "cobble", difficult: "wet-cobble", wall: "roof", low: "crumbled", shore: "kerb", rim: "crumble" },
    { id: "indoors", name: "Indoors", floor: "boards", difficult: "cracked-boards", wall: "wood", low: "table", shore: "kerb", rim: "crumble" },
    { id: "underground", name: "Underground", floor: "rock", difficult: "debris", wall: "cave", low: "crumbled", shore: "moss", rim: "crumble" }
  ];
  const themeOf = g => THEMES.find(t => t.id === g.theme) || THEMES[0];

  function lookAt(g, x, y) {
    const t = g.get(x, y);
    if (t === "water" || t === "pit") return t;
    return g.lookAt(x, y) || themeOf(g)[t] || null;
  }

  const variant = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 3;

  function floorVariant(x, y) {
    const h = (((x * 19349663) ^ (y * 83492791)) >>> 0) % 60;
    return h < 7 ? 3 : h < 14 ? 4 : h === 14 ? 5 : variant(x, y);
  }

  const FLOOR_FN = { grass, cobble, boards, carpet: (c, x, y, S, v) => carpet(c, x, y, S, 1), rock: rockFloor };

  function flat(look) {
    return { grass: P.grass, cobble: P.cobble, boards: P.wood, carpet: P.carpet, rock: P.rockFloor, mud: P.mud, "wet-cobble": P.cobble, junk: P.cobble,
      "broken-pavement": Q.dirt, "cracked-boards": P.wood, debris: P.rock, brick: P.wall, wood: Q.wallWood, roof: rgb(roofColours().terracotta.base),
      cave: T.caveRock, tree: T.leaf, fireplace: P.wall, bridge: T.plank, "bridge-rope": T.plank, "bridge-broken": T.plank, "bridge-stone": T.slab, battlement: T.slab, path: T.path, "wall-walk": T.slab, merlons: T.parapet, stairs: T.slab, tower: T.parapet }[look];
  }

  function drawSquare(c, look, floor, x, y, S, v, nb) {
    const base = FLOOR_FN[floor] || FLOOR_FN.rock;
    switch (look) {
      case "carpet": return carpet(c, x, y, S, v === 0 && !(nb.n || nb.s || nb.w || nb.e) ? 0 : 1, nb);
      case "mud": return mud(c, x, y, S, v);
      case "wet-cobble": return wetCobble(c, x, y, S, v);
      case "junk": return junkCobble(c, x, y, S, v);
      case "broken-pavement": return brokenCobble(c, x, y, S, v);
      case "cracked-boards": return crackedBoards(c, x, y, S, v);
      case "debris": return debris(c, x, y, S, v, base);
      case "brick": return brickWall(c, x, y, S, v);
      case "battlement": return battlement(c, x, y, S, v, nb);
      case "merlons": return battlement(c, x, y, S, v, nb, { depth: .42 });
      case "wall-walk": return battlement(c, x, y, S, v, nb, { merlons: false });
      case "stairs": return stairs(c, x, y, S, nb.down);
      case "tower": return base(c, x, y, S, v);
      case "path": return dirtPath(c, x, y, S, v);
      case "roof": return base(c, x, y, S, v);
      case "roof:terracotta": case "roof:slate": case "roof:thatch": case "roof:shingle": return roofTile(c, x, y, S, look.slice(5));
      case "wood": return woodWall(c, x, y, S, v);
      case "crumbled": base(c, x, y, S, v); return crumbled(c, x, y, S, v, nb);
      case "fence": base(c, x, y, S, v); return fence(c, x, y, S, v, nb);
      case "counter": base(c, x, y, S, v); return counter(c, x, y, S, v, nb);
      case "fireplace": return floor === "boards" ? woodWall(c, x, y, S, v) : brickWall(c, x, y, S, v);
      case "cave": {
        c.fillStyle = T.caveRock; c.fillRect(x, y, S, S);
        const r = rng(611 + v); c.fillStyle = T.caveRockDark;
        for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x + S*(.15 + .7*r()), y + S*(.15 + .7*r()), S*(.08 + .06*r()), 0, 7); c.fill(); }
        return;
      }
      default:
        if (FLOOR_FN[look]) return v >= 3 && VARIATIONS[look] ? VARIATIONS[look][v - 3](c, x, y, S, v - 3) : FLOOR_FN[look](c, x, y, S, v);
        return base(c, x, y, S, v);
    }
  }

  let hexMode = false;

  const cache = { key: "", map: new Map() };
  function squareImage(look, floor, v, nb, S, dpr) {
    const k = `${look}|${floor}|${v}|${+!!nb.n}${+!!nb.e}${+!!nb.s}${+!!nb.w}${nb.down || ""}`;
    let img = cache.map.get(k);
    if (img) return img;
    const px = Math.max(1, Math.round(S * dpr));
    img = document.createElement("canvas");
    img.width = img.height = px;
    const c = img.getContext("2d");
    c.scale(px / S, px / S);
    drawSquare(c, look, floor, 0, 0, S, v, nb);
    if (cache.map.size > 4000) cache.map.clear();
    cache.map.set(k, img);
    return img;
  }

  function joins(g, x, y, look) {
    const same = (nx, ny) => {
      const l = lookAt(g, nx, ny);
      if (look === "crumbled") return l === "crumbled" || (g.inBounds(nx, ny) && g.get(nx, ny) === "wall" && l !== "dead-tree");
      return l === look;
    };
    if (look === "carpet" && g.hex) return {};
    if (look === "battlement") {
      const wall = (nx, ny) => !g.inBounds(nx, ny) || g.get(nx, ny) === "wall";
      return { n: wall(x, y - 1), s: wall(x, y + 1), w: wall(x - 1, y), e: wall(x + 1, y) };
    }
    if (look === "merlons" || look === "wall-walk") {

      const h = g.groundAt(x, y), up = (nx, ny) => !g.inBounds(nx, ny) || g.groundAt(nx, ny) >= h - FEET ||
        (g.get(nx, ny) === "wall" && ["battlement", "tower"].includes(lookAt(g, nx, ny)));
      return { n: up(x, y - 1), s: up(x, y + 1), w: up(x - 1, y), e: up(x + 1, y) };
    }
    if (look === "stairs") {
      const h = g.groundAt(x, y), sides = [["s", 0, 1, "n"], ["n", 0, -1, "s"], ["e", 1, 0, "w"], ["w", -1, 0, "e"]]
        .filter(([, dx, dy]) => g.inBounds(x + dx, y + dy) && g.get(x + dx, y + dy) !== "wall")
        .map(([d, dx, dy, opp]) => ({ d, opp, h: g.groundAt(x + dx, y + dy), stair: lookAt(g, x + dx, y + dy) === "stairs" }));
      const lower = sides.filter(n => n.stair && n.h < h).sort((a, b) => b.h - a.h)[0];
      if (lower) return { down: lower.d };
      const top = sides.filter(n => n.h > h).sort((a, b) => b.h - a.h)[0];
      return { down: top ? top.opp : "s" };
    }
    if (look === "carpet") return { n: !same(x, y - 1), s: !same(x, y + 1), w: !same(x - 1, y), e: !same(x + 1, y) };
    if (look !== "fence" && look !== "crumbled" && look !== "counter" || g.hex) return {};
    return { n: same(x, y - 1), s: same(x, y + 1), w: same(x - 1, y), e: same(x + 1, y) };
  }

  const ROOFS = {
    light: {
      terracotta: { base: [196, 108, 80], line: [140, 70, 50], ridge: [222, 146, 116] },
      slate: { base: [118, 126, 138], line: [80, 86, 96], ridge: [160, 168, 178] },
      thatch: { base: [206, 174, 110], line: [160, 130, 76], ridge: [226, 200, 146] },
      shingle: { base: [150, 116, 84], line: [104, 78, 54], ridge: [180, 146, 112] }
    },
    dark: {
      terracotta: { base: [150, 78, 58], line: [96, 46, 33], ridge: [176, 104, 80] },
      slate: { base: [104, 110, 122], line: [66, 70, 78], ridge: [138, 144, 154] },
      thatch: { base: [150, 124, 74], line: [108, 88, 50], ridge: [170, 146, 96] },
      shingle: { base: [112, 86, 62], line: [74, 56, 40], ridge: [140, 110, 82] }
    }
  };
  const MATERIALS = ["terracotta", "slate", "thatch", "shingle"];
  let scheme = "light", curDpr = 1;
  const roofColours = () => ROOFS[scheme];
  const rgb = a => `rgb(${a.map(Math.round).join(",")})`;

  function roofTile(c, x, y, S, material) {
    const C = roofColours()[material] || roofColours().terracotta;
    c.fillStyle = rgb(C.base); c.fillRect(x, y, S, S);
    c.fillStyle = rgb(C.line);
    for (let j = 1; j < 5; j++) { c.fillRect(x, y + j * S / 5, S, Math.max(1, S / 40)); for (let k = (j % 2) * 0.13; k < 1; k += 0.26) c.fillRect(x + k * S, y + (j - 1) * S / 5, Math.max(1, S / 48), S / 5); }
  }

  function roofImage(b, res) {
    const { cells, x0, y0, w, h, material } = b, C = roofColours()[material];
    const has = (x, y) => cells.has(y * 100000 + x);
    const W = w * res, H = h * res, img = new ImageData(W, H);
    const rowH = res * (material === "thatch" ? 0.16 : material === "slate" ? 0.2 : 0.24);
    const tileW = res * (material === "thatch" ? 1 : material === "slate" ? 0.22 : 0.26);
    const shade = [1.1, 0.8, 1.0, 0.88];

    const near = new Map();
    const nearFor = (cx, cy) => {
      const k = cy * 100000 + cx;
      let list = near.get(k);
      if (list) return list;
      let r = 1;
      for (;; r++) { let found = false; for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r; dx++) if (!has(cx + dx, cy + dy)) { found = true; break; } if (found) break; }
      list = [];
      for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) if (!has(cx + dx, cy + dy)) list.push([cx + dx, cy + dy]);
      near.set(k, list);
      return list;
    };
    const FACE = new Int8Array(W * H).fill(-1), DD = new Float32Array(W * H);
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const fx = (px + 0.5) / res + x0, fy = (py + 0.5) / res + y0, cx = Math.floor(fx), cy = Math.floor(fy);
      if (!has(cx, cy)) continue;
      let best = 1e9, face = 0;
      for (const [ox, oy] of nearFor(cx, cy)) {
        const dx = Math.max(ox - fx, fx - (ox + 1), 0), dy = Math.max(oy - fy, fy - (oy + 1), 0);
        const m = Math.max(dx, dy) + Math.min(dx, dy) * 1e-3;
        if (m < best) { best = m; face = dx >= dy ? (ox < fx ? 2 : 3) : (oy < fy ? 0 : 1); }
      }
      FACE[py * W + px] = face; DD[py * W + px] = best * res;
    }
    const data = img.data;
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const i = py * W + px, fi = FACE[i];
      if (fi < 0) continue;
      const dd = DD[i], along = fi < 2 ? px + x0 * res : py + y0 * res, row = Math.floor(dd / rowH), inRow = dd - row * rowH;
      let col = C.base.map(v => v * shade[fi]);
      if (inRow < 1.2 || (material !== "thatch" && ((along + (row % 2) * tileW / 2) % tileW) < 1)) col = C.line;
      else if (material === "terracotta" && inRow > rowH * 0.55 && inRow < rowH * 0.75) col = col.map(v => v * 0.93);
      else if (material === "thatch" && ((along * 1.7 + row * 7) % 9) < 1) col = C.line;
      const r = px + 1 < W ? FACE[i + 1] : -1, bt = py + 1 < H ? FACE[i + W] : -1;
      if ((r >= 0 && r !== fi) || (bt >= 0 && bt !== fi)) col = C.ridge;
      if (dd < 1.6) col = C.line;
      const o = i * 4;
      data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
    }
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    cv.getContext("2d").putImageData(img, 0, 0);
    return cv;
  }

  function drawRoof(c, b, px, py, S) {
    c.fillStyle = "rgba(0,0,0,.18)";
    for (const k of b.cells) { const x = k % 100000, y = (k - x) / 100000; c.fillRect(px + (x - b.x0) * S + S * 0.08, py + (y - b.y0) * S + S * 0.1, S, S); }

    const res = Math.max(8, Math.min(Math.round(S * curDpr), Math.floor(Math.sqrt(4e6 / b.cells.size))));
    const key = `${scheme}|${res}`;
    if (b.imgKey !== key) { b.img = roofImage(b, res); b.imgKey = key; }
    c.drawImage(b.img, px, py, b.w * S, b.h * S);
    if (b.chimney) {
      const X = px + (b.chimney[0] - b.x0) * S + S * 0.3, Y = py + (b.chimney[1] - b.y0) * S + S * 0.3, w = S * 0.3;
      c.fillStyle = "rgba(0,0,0,.25)"; c.fillRect(X + S * 0.06, Y + S * 0.08, w, w);
      bricks(c, X, Y, w, w, S * 0.5, 0, scheme === "dark" ? "#7C808A" : "#7A6E64");
      c.fillStyle = scheme === "dark" ? "#202226" : "#2E2A27"; c.fillRect(X + w * 0.25, Y + w * 0.25, w * 0.5, w * 0.5);
    }
  }

  function buildings(cand, isRoof, W, used) {
    const out = [];
    for (const i of cand) {
      if (used.has(i) || !isRoof(i)) continue;
      const cells = new Set(), stack = [i];
      used.add(i);
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      while (stack.length) {
        const j = stack.pop(), x = j % W, y = (j - x) / W;
        cells.add(y * 100000 + x);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, k = ny * W + nx;
          if (nx < 0 || ny < 0 || nx >= W || used.has(k) || !isRoof(k)) continue;
          used.add(k); stack.push(k);
        }
      }
      const h = ((x0 * 73856093) ^ (y0 * 19349663)) >>> 0;
      const list = [...cells].map(k => [k % 100000, Math.floor(k / 100000)]);

      const inner = list.filter(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => cells.has((y + dy) * 100000 + x + dx)));
      const pool = inner.length ? inner : list;
      const chimney = cells.size >= 4 && h % 3 !== 0 ? pool[h % pool.length] : null;
      out.push({ kind: "roof", x: x0, y: y0, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cells, material: MATERIALS[h % MATERIALS.length], chimney });
    }
    return out;
  }

  const pieceCache = { grid: null, rev: -1, theme: "", hex: false, list: [], roofMaterial: new Map() };
  function pieces(g) {
    if (pieceCache.grid === g && pieceCache.rev === g.rev && pieceCache.theme === g.theme && pieceCache.hex === !!g.hex) return pieceCache.list;
    const roofMaterial = new Map();
    const list = [], used = new Set(), W = g.width;
    const key = (x, y) => y * W + x;
    const look = (x, y) => g.inBounds(x, y) ? lookAt(g, x, y) : null;
    if (themeOf(g).id !== "plain") {

      const th = themeOf(g), cand = [];
      const anyDefault = PIECES.has(th.low) || PIECES.has(th.wall);
      for (let i = 0; i < g.tiles.length; i++) {
        const l = g.looks?.[i] || (anyDefault && (g.tiles[i] === "low" || g.tiles[i] === "wall") ? th[g.tiles[i]] : null);
        if (l && PIECES.has(l)) cand.push(i);
      }
      const at = i => look(i % W, (i - i % W) / W);

      if (!g.hex) for (const b of buildings(cand, i => g.tiles[i] === "wall" && at(i) === "tower", W, used)) list.push({ ...b, kind: "tower" });
      const blds = buildings(cand, i => g.tiles[i] === "wall" && at(i) === "roof", W, used);
      if (!g.hex) list.push(...blds);
      else for (const b of blds) for (const k of b.cells) roofMaterial.set((k - k % 100000) / 100000 * W + k % 100000, b.material);

      if (!g.hex) for (const i of cand) {
        const l = at(i), x = i % W, y = (i - x) / W;
        if ((l === "bush" || l === "dead-tree" || l === "tree" || l === "fountain" || l === "stall") && !used.has(i) && [[1, 0], [0, 1], [1, 1]].every(([dx, dy]) => look(x + dx, y + dy) === l && !used.has(key(x + dx, y + dy)))) {
          [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([dx, dy]) => used.add(key(x + dx, y + dy)));
          list.push({ kind: l, x, y, w: 2, h: 2, v: variant(x, y) });
        }
      }

      for (const [kind, maxLen] of [["log", 3], ["table", 2], ["stall", 2]]) for (const dir of ["h", "v"]) {
        if (g.hex) break;
        for (const i of cand) {
          if (used.has(i) || at(i) !== kind) continue;
          const x = i % W, y = (i - x) / W, step = dir === "h" ? [1, 0] : [0, 1];
          let n = 1;
          while (n < maxLen && look(x + step[0] * n, y + step[1] * n) === kind && !used.has(key(x + step[0] * n, y + step[1] * n))) n++;
          if (n < 2) continue;
          for (let k = 0; k < n; k++) used.add(key(x + step[0] * k, y + step[1] * k));
          list.push({ kind, x, y, w: dir === "h" ? n : 1, h: dir === "h" ? 1 : n, n, dir, v: variant(x, y) });
        }
      }

      for (const i of cand) {
        if (used.has(i)) continue;
        const x = i % W, y = (i - x) / W, kind = at(i);
        let facing = "s";
        if (kind === "chair") {
          const t = [["n", 0, -1], ["s", 0, 1], ["w", -1, 0], ["e", 1, 0]].find(([, dx, dy]) => look(x + dx, y + dy) === "table");
          if (t) facing = t[0];
        }
        if (kind === "fireplace") {
          const t = [["s", 0, 1], ["n", 0, -1], ["e", 1, 0], ["w", -1, 0]].find(([, dx, dy]) => g.inBounds(x + dx, y + dy) && g.get(x + dx, y + dy) !== "wall");
          facing = t ? t[0] : "s";
        }
        list.push({ kind, x, y, w: 1, h: 1, n: 1, v: variant(x, y), facing });
      }
    }
    Object.assign(pieceCache, { grid: g, rev: g.rev, theme: g.theme, hex: !!g.hex, list, roofMaterial });
    return list;
  }

  function drawPiece(c, p, px, py, S) {
    switch (p.kind) {
      case "bush": return p.w === 2 ? tree(c, px + S, py + S, S * 0.86, p.v + 2, S) : tree(c, px + S / 2, py + S / 2, S * (p.v === 0 ? 0.3 : 0.42), p.v, S);
      case "dead-tree": return deadTree(c, px, py, S, p.v, p.w);
      case "stump": return stump(c, px, py, S, p.v);
      case "log": return p.n >= 2 ? fallenTree(c, px, py, S, p.n, p.dir, p.v) : fallenTree(c, px, py, S, 1, "h", p.v);
      case "table": return table(c, px, py, S, p.n || 1, p.dir);
      case "chair": return chair(c, px, py, S, p.facing);
      case "barrel": return barrel(c, px, py, S, p.v);
      case "crate": return crate(c, px, py, S, p.v);
      case "roof": return drawRoof(c, p, px, py, S);
      case "tower": return towerTop(c, px, py, p.w, p.h, S);
      case "tree": return p.w === 2 ? livingTree(c, px + S, py + S, S * 0.98, p.v, S) : livingTree(c, px + S / 2, py + S / 2, S * 0.5, p.v, S);
      case "stall": return stall(c, px, py, p.w, p.h, S, (p.x + p.y) % 2);
      case "well": return well(c, px, py, S);
      case "fountain":
        if (p.w === 2) return fountain(c, px, py, S);
        c.save(); c.translate(px, py); c.scale(0.5, 0.5); fountain(c, 0, 0, S); c.restore(); return;
      case "fireplace": {
        c.save(); c.translate(px + S / 2, py + S / 2); c.rotate({ s: 0, n: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[p.facing]);
        hearth(c, -S / 2, -S / 2, S); c.restore(); return;
      }
    }
  }

  const isDark = () => (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";

  function begin(S, dpr) {
    scheme = isDark() ? "dark" : "light";
    curDpr = dpr;
    ({ P, Q } = SCHEMES[scheme]);
    T = TS[scheme];
    const k = `${scheme}|${S}|${dpr}|${hexMode}`;
    if (cache.key !== k) { cache.key = k; cache.map.clear(); edges.clear(); }
  }

  const WATER = 1, PIT = 2, CAVE = 4, PATH = 8;
  const FEET = 5;
  const regionCache = { grid: null, rev: -1, theme: "", cls: null, axis: null };
  function regions(g) {
    if (regionCache.grid === g && regionCache.rev === g.rev && regionCache.theme === g.theme) return regionCache;
    const W = g.width, H = g.height, n = W * H, cls = new Uint8Array(n), axis = new Uint8Array(n), th = themeOf(g);
    const bridge = [];
    for (let i = 0; i < n; i++) {
      const t = g.tiles[i], own = g.looks?.[i];
      if (t === "water") cls[i] = WATER;
      else if (t === "pit") cls[i] = PIT;
      else if (t === "wall" && (own || th.wall) === "cave") cls[i] = CAVE;
      else if (own === "path") cls[i] = PATH;
      else if (own && BRIDGES.has(own)) bridge.push(i);
    }
    if (bridge.length) {
      const isB = new Uint8Array(n); for (const i of bridge) isB[i] = 1;
      const nb = (i, dx, dy) => { const x = i % W + dx, y = (i - i % W) / W + dy; return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x; };

      for (const bit of [WATER, PIT]) for (let pass = 0; pass < 4; pass++) for (const i of bridge) {
        if (cls[i]) continue;
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const a = nb(i, dx, dy), b = nb(i, -dx, -dy);
          if (a < 0 || b < 0) continue;
          const ha = cls[a] & bit, hb = cls[b] & bit;
          if (pass === 0 ? (ha || isB[a]) && (hb || isB[b]) && (ha || hb) && !(cls[a] & CAVE) && !(cls[b] & CAVE) : ha && hb) { cls[i] = bit; break; }
        }
      }
      for (const i of bridge) {
        const open = (dx, dy) => { const j = nb(i, dx, dy); return j >= 0 && (cls[j] & (WATER | PIT)) && !isB[j]; };
        const run = (dx, dy) => { let k = 0, j = i; while ((j = nb(j, dx, dy)) >= 0 && isB[j]) k++; return k; };
        const v = open(0, -1) || open(0, 1), h = open(-1, 0) || open(1, 0);
        axis[i] = v && !h ? 1 : h && !v ? 2 : run(1, 0) + run(-1, 0) >= run(0, 1) + run(0, -1) ? 1 : 2;
      }
    }
    return Object.assign(regionCache, { grid: g, rev: g.rev, theme: g.theme, cls, axis });
  }

  function maskAt(g, cls, x, y, bit) {
    let m = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = Math.min(g.width - 1, Math.max(0, x + dx)), Y = Math.min(g.height - 1, Math.max(0, y + dy));
      if (cls[Y * g.width + X] & bit) m |= 1 << ((dx + 1) + (dy + 1) * 3);
    }
    return m;
  }

  const edges = new Map();
  function edgeAt(kind, style, mask, x, y, size, dpr) {
    const full = mask === 511, k = full ? `${kind}|${style}|${kind === "water" ? (x + 2 * y) % 3 === 0 : `${x % 3},${y % 3}`}` : `${kind}|${style}|${x},${y}|${mask}`;
    let img = edges.get(k);
    if (img) return img;

    img = edgeImage(kind, style, mask, full ? (kind === "water" ? ((x + 2 * y) % 3 === 0 ? 0 : 1) : x % 3) : x, full ? (kind === "water" ? 0 : y % 3) : y, Math.max(1, Math.min(96, Math.round(size * dpr))));
    if (edges.size > 6000) edges.clear();
    edges.set(k, img);
    return img;
  }

  function deckImage(look, axis, nb, v, size, dpr) {
    const k = `deck|${look}|${axis}|${+!!nb.n}${+!!nb.e}${+!!nb.s}${+!!nb.w}|${v}`;
    let img = cache.map.get(k);
    if (img) return img;
    const px = Math.max(1, Math.round(size * dpr));
    img = document.createElement("canvas"); img.width = img.height = px;
    const c = img.getContext("2d"); c.scale(px / size, px / size);

    const o = axis === 2 ? { n: nb.e, s: nb.w, w: nb.n, e: nb.s } : nb;
    if (axis === 2) { c.translate(size / 2, size / 2); c.rotate(Math.PI / 2); c.translate(-size / 2, -size / 2); }
    if (look === "bridge-stone") stoneDeck(c, size, o);
    else if (look === "bridge-rope") ropeDeck(c, size, o, v);
    else plankDeck(c, size, o, v, look === "bridge-broken");
    cache.map.set(k, img);
    return img;
  }

  function heightShadows(ctx, g, x, y, px, py, S) {
    const h = g.groundAt(x, y), rounded = (nx, ny) => g.roundCorners && isRoundable(g, nx, ny) ? roundedCorners(g, nx, ny) : 0;
    const shade = rise => [S * Math.min(.55, .15 + rise / 80), Math.min(.42, .14 + rise / 100)];

    const SIDE = { "0,-1": 4 | 8, "1,0": 1 | 8, "0,1": 1 | 2, "-1,0": 2 | 4 };
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (!g.inBounds(x + dx, y + dy) || g.get(x + dx, y + dy) === "wall") continue;
      const rise = g.groundAt(x + dx, y + dy) - h;
      if (rise < 10) continue;
      const [w, a] = shade(rise), r = rounded(x + dx, y + dy);

      if (r & SIDE[`${dx},${dy}`]) continue;
      const x0 = dx > 0 ? px + S : px, y0 = dy > 0 ? py + S : py;
      const gr = dx ? ctx.createLinearGradient(x0, 0, x0 - dx * w, 0) : ctx.createLinearGradient(0, y0, 0, y0 - dy * w);
      gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gr;
      if (dx) ctx.fillRect(dx > 0 ? px + S - w : px, py, w, S); else ctx.fillRect(px, dy > 0 ? py + S - w : py, S, w);
    }
    if (!g.roundCorners) return;

    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, r = (dx || dy) && g.inBounds(nx, ny) ? rounded(nx, ny) : 0;
      if (!r) continue;
      const rise = g.groundAt(nx, ny) - h;
      if (rise < 10) continue;
      const [w, a] = shade(rise), qx = px + dx * S, qy = py + dy * S;
      for (const [bit, cx, cy, sx, sy] of [[1, qx + S, qy + S, -1, -1], [2, qx, qy + S, 1, -1], [4, qx, qy, 1, 1], [8, qx + S, qy, -1, 1]]) {
        if (!(r & bit)) continue;
        ctx.save();
        ctx.beginPath(); ctx.rect(px, py, S, S); ctx.clip();
        ctx.beginPath(); ctx.rect(sx < 0 ? cx - S - w : cx, sy < 0 ? cy - S - w : cy, S + w, S + w); ctx.clip();
        const gr = ctx.createRadialGradient(cx, cy, S, cx, cy, S + w);
        gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(cx, cy, S + w, 0, Math.PI * 2); ctx.arc(cx, cy, S, 0, Math.PI * 2, true); ctx.fill();
        ctx.restore();
      }
    }
  }

  function isRoundable(g, x, y) {
    if (!g.heights || !g.groundAt(x, y)) return false;
    const l = lookAt(g, x, y);
    return l === "merlons" || l === "battlement";
  }

  function roundedCorners(g, x, y) {
    const h = g.groundAt(x, y), low = (nx, ny) => g.inBounds(nx, ny) && g.get(nx, ny) !== "wall" && g.groundAt(nx, ny) < h;
    const n = low(x, y - 1), e = low(x + 1, y), s = low(x, y + 1), w = low(x - 1, y);
    return (n && w ? 1 : 0) | (n && e ? 2 : 0) | (s && e ? 4 : 0) | (s && w ? 8 : 0);
  }

  function drawRounded(ctx, g, x, y, img, mask, look, under, px, py, S, dpr) {
    ctx.drawImage(squareImage(under, under, variant(x, y), {}, S, dpr), px, py, S, S);

    const arcs = [[1, px + S, py + S, Math.PI, Math.PI * 1.5], [2, px, py + S, Math.PI * 1.5, Math.PI * 2], [4, px, py, 0, Math.PI / 2], [8, px + S, py, Math.PI / 2, Math.PI]];

    let low = Infinity;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) if (g.inBounds(x + dx, y + dy) && g.get(x + dx, y + dy) !== "wall") low = Math.min(low, g.groundAt(x + dx, y + dy));
    const rise = g.groundAt(x, y) - (low === Infinity ? 0 : low);
    if (rise >= 10) {
      const w = S * Math.min(.55, .15 + rise / 80), a = Math.min(.42, .14 + rise / 100);
      for (const [bit, cx, cy] of arcs) {
        if (!(mask & bit)) continue;
        ctx.save(); ctx.beginPath(); ctx.rect(px, py, S, S); ctx.clip();
        const gr = ctx.createRadialGradient(cx, cy, S, cx, cy, S + w);
        gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, S + w, 0, Math.PI * 2); ctx.arc(cx, cy, S, 0, Math.PI * 2, true); ctx.fill();
        ctx.restore();
      }
    }
    ctx.save();
    ctx.beginPath();
    const corner = arcs.find(a => mask & a[0]);
    if ((mask & (mask - 1)) === 0 && corner) { ctx.moveTo(corner[1], corner[2]); ctx.arc(corner[1], corner[2], S, corner[3], corner[4]); ctx.closePath(); }
    else ctx.arc(px + S / 2, py + S / 2, S / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, px, py, S, S);
    ctx.restore();
    if (look !== "merlons" && look !== "battlement") {
      if (corner) { ctx.strokeStyle = "rgba(0,0,0,.4)"; ctx.lineWidth = Math.max(1, S / 24); ctx.beginPath(); ctx.arc(corner[1], corner[2], S - ctx.lineWidth / 2, corner[3], corner[4]); ctx.stroke(); }
      return;
    }
    if (!corner || (mask & (mask - 1))) return;

    const t = S * (look === "merlons" ? .42 : .26), lw = Math.max(1, S / 48), [, cx, cy, a0, a1] = corner;
    ctx.lineWidth = t; ctx.strokeStyle = T.parapet;
    ctx.beginPath(); ctx.arc(cx, cy, S - t / 2, a0, a1); ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,.28)"; ctx.stroke();
    const L = (S - t / 2) * Math.PI / 2, seg = L / 5;
    ctx.setLineDash([seg * .6, seg * .4]); ctx.lineDashOffset = -seg * .2; ctx.strokeStyle = T.parapetTop; ctx.lineWidth = t * .98;
    ctx.beginPath(); ctx.arc(cx, cy, S - t / 2, a0, a1); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.lineWidth = lw * 1.5; ctx.beginPath(); ctx.arc(cx, cy, S - lw, a0, a1); ctx.stroke();
  }

  function floorNear(g, x, y, floor) {
    const n = {};
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (!g.inBounds(x + dx, y + dy)) continue;
      const l = g.lookAt(x + dx, y + dy), f = l == null ? (g.get(x + dx, y + dy) === "floor" ? floor : null) : FLOOR_FN[l] ? l : null;
      if (f) n[f] = (n[f] || 0) + 1;
    }
    let best = floor, most = n[floor] || 0;
    for (const f in n) if (n[f] > most) { best = f; most = n[f]; }
    return best;
  }

  function drawCell(ctx, g, x, y, S, dpr, px, py, size = S) {
    if (hexMode !== !!g.hex) { hexMode = !!g.hex; cache.map.clear(); }
    const t = g.get(x, y), th = themeOf(g), floor = th.floor;
    if (g.hex || S < 10) {
      if (t === "water" || t === "pit") return false;
      let look = lookAt(g, x, y);
      if (look === "roof" && g.hex) { pieces(g); look = "roof:" + (pieceCache.roofMaterial.get(y * g.width + x) || "terracotta"); }
      if (S < 10) { ctx.fillStyle = flat(look) || flat(floor) || P.floor; ctx.fillRect(px, py, size, size); return true; }
      if (BRIDGES.has(look)) {

        const nbs = Arena.Geometry.neighbors(x, y).filter(n => g.inBounds(n.x, n.y));
        const same = n => BRIDGES.has(lookAt(g, n.x, n.y));

        const over = tile => nbs.some(n => g.get(n.x, n.y) === tile) && [[n => n.y < y, n => n.y > y], [n => n.y === y && n.x < x, n => n.y === y && n.x > x]]
          .some(sides => sides.every(side => nbs.some(n => side(n) && (g.get(n.x, n.y) === tile || same(n)))));
        const under = over("water") ? ["water", th.shore] : over("pit") ? ["pit", th.rim] : null;
        if (under) ctx.drawImage(edgeAt(under[0], under[1], 511, x, y, size, dpr), px, py, size, size);
        else ctx.drawImage(squareImage(floor, floor, variant(x, y), {}, size, dpr), px, py, size, size);
        const o = { n: nbs.some(n => n.y < y && same(n)), s: nbs.some(n => n.y > y && same(n)), w: nbs.some(n => n.y === y && n.x < x && same(n)), e: nbs.some(n => n.y === y && n.x > x && same(n)) };
        ctx.drawImage(deckImage(look, 1, o, variant(x, y), size, dpr), px, py, size, size);
        return true;
      }
      ctx.drawImage(squareImage(look, floor, variant(x, y), joins(g, x, y, look), size, dpr), px, py, size, size);
      return true;
    }
    const R = regions(g), i = y * g.width + x, own = R.cls[i], look = lookAt(g, x, y), v = variant(x, y);
    const isBridge = BRIDGES.has(look), layers = [["path", PATH, "dirt"], ["water", WATER, th.shore], ["pit", PIT, th.rim], ["cave", CAVE, "cave"]];

    if (own || isBridge || look === "cave") {
      ctx.drawImage(squareImage(floor, floor, v, {}, size, dpr), px, py, size, size);
      for (const [kind, bit, style] of layers) if (own & bit) ctx.drawImage(edgeAt(kind, style, maskAt(g, R.cls, x, y, bit), x, y, size, dpr), px, py, size, size);
    } else {
      const fv = FLOOR_FN[look] ? floorVariant(x, y) : v;
      const img = squareImage(look, FLOOR_FN[look] ? floor : floorNear(g, x, y, floor), fv, joins(g, x, y, look), size, dpr);
      const round = g.roundCorners && isRoundable(g, x, y) ? roundedCorners(g, x, y) : 0;
      if (round) drawRounded(ctx, g, x, y, img, round, look, floorNear(g, x, y, floor), px, py, size, dpr);
      else ctx.drawImage(img, px, py, size, size);
    }

    if (t !== "wall") for (const [kind, bit, style] of layers) {
      if (own & bit) continue;
      const m = maskAt(g, R.cls, x, y, bit);
      if (m) ctx.drawImage(edgeAt(kind, style, m, x, y, size, dpr), px, py, size, size);
    }

    if (g.heights) heightShadows(ctx, g, x, y, px, py, size);

    if (isBridge) {
      const same = (dx, dy) => g.inBounds(x + dx, y + dy) && BRIDGES.has(lookAt(g, x + dx, y + dy));
      ctx.drawImage(deckImage(look, R.axis[i] || 1, { n: same(0, -1), e: same(1, 0), s: same(0, 1), w: same(-1, 0) }, v, size, dpr), px, py, size, size);
    }
    return true;
  }

  function drawPieces(ctx, g, view, S, toPx) {
    if (S < 10) return;
    for (const p of pieces(g)) {
      if (p.x + p.w < view.x0 - 1 || p.x > view.x1 + 1 || p.y + p.h < view.y0 - 1 || p.y > view.y1 + 1) continue;
      const { x, y } = toPx(p.x, p.y);
      drawPiece(ctx, p, x, y, S);
    }
  }

  const bridgeAxis = (g, x, y) => regions(g).axis[y * g.width + x] === 2 ? "y" : "x";

  const rockTop = (ctx, x, y, S, dpr) => ctx.drawImage(edgeAt("cave", "cave", 511, x, y, S, dpr), 0, 0, S, S);

  const bareFloor = (ctx, g, x, y, S, dpr, px, py) => ctx.drawImage(squareImage(themeOf(g).floor, themeOf(g).floor, floorVariant(x, y), {}, S, dpr), px, py, S, S);

  const roofPaint = material => { const C = roofColours()[material] || roofColours().terracotta; return { base: rgb(C.base), line: rgb(C.line), ridge: rgb(C.ridge) }; };

  Arena.TileArt = { THEMES, LOOKS, PIECES, BRIDGES, themeOf, lookAt, begin, drawCell, drawPieces, drawPiece, pieces,
    joins, roundedCorners, isRoundable, bridgeAxis, rockTop, bareFloor, roofPaint, flat, isDark };
})();
