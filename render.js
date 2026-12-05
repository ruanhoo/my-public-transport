'use strict';
// Visuals: a Singapore-flavoured street map (HDB blocks, parks, condos, malls, road names),
// junction traffic lights, bus shelters with people, bus interchange hubs, cars and walkers.
window.MPTRender = (() => {
  const HUB_NAMES = ['Choa Chu Kang', 'Toa Payoh', 'Lor 1 Geylang', 'Bukit Merah', 'Hougang Central', 'Bukit Panjang', 'Jurong East', 'Woodlands'];
  const ROAD_NAMES = ['Orchard Rd', 'Bukit Timah Rd', 'Thomson Rd', 'Serangoon Ave 2', 'Ang Mo Kio Ave 3', 'Upper Paya Lebar Rd',
    'Jurong Gateway Rd', 'Bedok North Ave 1', 'Woodlands Dr 14', 'Tampines St 11', 'Pasir Ris Dr 3', 'Clementi Ave 4',
    'Toa Payoh Lor 1', 'Yishun Ave 9', 'Marine Parade Rd', 'Havelock Rd', 'Kallang Bahru', 'Geylang Rd'];
  const HDB = ['#f3e2a9', '#f0c2c2', '#bcd7ee', '#f4f1e8', '#d6e6b8', '#f6d6a5'];
  let bg = null, L = { s: 60, ox: 0, oy: 0, rw: 20 }, W0 = 0, H0 = 0;

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const P = (G, n) => ({ x: L.ox + G.L.px(n) * L.s, y: L.oy + G.L.py(n) * L.s });
  const hubSize = () => Math.min(L.s * 0.8, Math.max(L.rw * 2.2, L.s * 0.5));
  const stopSpot = (G, st) => {
    const A = P(G, st.a), B = P(G, st.b), dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1, off = L.rw / 2 + 8;
    return { x: A.x + dx * st.u - dy / len * off, y: A.y + dy * st.u + dx / len * off, ang: Math.atan2(dy, dx) };
  };

  function vehPos(G, v) {
    const a = P(G, v.from), c = P(G, v.to);
    const dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy) || 1, lane = L.rw * 0.2;
    return { x: a.x + dx * v.t + dy / len * lane, y: a.y + dy * v.t - dx / len * lane, ang: Math.atan2(dy, dx) };
  }

  // ----- sprites -----
  function tree(c, x, y, r) {
    c.fillStyle = '#0003'; c.beginPath(); c.arc(x + 1.5, y + 2, r, 0, 7); c.fill();
    c.fillStyle = '#3b8a47'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.fillStyle = '#5bb263'; c.beginPath(); c.arc(x - r * 0.25, y - r * 0.25, r * 0.6, 0, 7); c.fill();
  }
  function slab(c, x, y, w, h, color) {
    c.fillStyle = '#0003'; c.fillRect(x + 3, y + 3, w, h);
    c.fillStyle = color; c.fillRect(x, y, w, h);
    c.strokeStyle = '#0004'; c.lineWidth = 1; c.strokeRect(x, y, w, h);
    c.save(); c.strokeStyle = '#6a86a8aa'; c.lineWidth = 2; c.setLineDash([3, 3]);
    if (w >= h) for (let yy = y + 5; yy < y + h - 3; yy += 6) { c.beginPath(); c.moveTo(x + 3, yy); c.lineTo(x + w - 3, yy); c.stroke(); }
    else for (let xx = x + 5; xx < x + w - 3; xx += 6) { c.beginPath(); c.moveTo(xx, y + 3); c.lineTo(xx, y + h - 3); c.stroke(); }
    c.restore();
  }
  function person(c, x, y, color, sc = 1, alpha = 1) {
    c.save(); c.globalAlpha = alpha; c.translate(x, y); c.scale(sc, sc);
    c.fillStyle = '#0003'; c.beginPath(); c.ellipse(0, 4, 3, 1.4, 0, 0, 7); c.fill();
    c.fillStyle = color; c.beginPath(); c.roundRect(-2.2, -3, 4.4, 7, 2); c.fill();
    c.strokeStyle = '#0006'; c.lineWidth = 0.7; c.stroke();
    c.fillStyle = '#e8b890'; c.beginPath(); c.arc(0, -5, 2.2, 0, 7); c.fill();
    c.restore();
  }

  function block(c, r, x, y, w, h) {
    if (w < 12 || h < 12) return;
    const t = r();
    if (t < 0.42) { // HDB estate
      c.fillStyle = '#d9d7ca'; c.fillRect(x, y, w, h);
      const horiz = w >= h, n = Math.max(2, Math.floor((horiz ? h : w) / 26));
      for (let i = 0; i < n; i++) {
        const col = HDB[Math.floor(r() * HDB.length)];
        if (horiz) slab(c, x + 6, y + 6 + i * (h - 12) / n, w - 12 - r() * w * 0.25, (h - 12) / n - 7, col);
        else slab(c, x + 6 + i * (w - 12) / n, y + 6, (w - 12) / n - 7, h - 12 - r() * h * 0.25, col);
      }
      for (let i = 0; i < 4; i++) tree(c, x + 8 + r() * (w - 16), y + h - 6 - r() * 6, 3 + r() * 2);
    } else if (t < 0.62) { // park
      c.fillStyle = '#a5d38c'; c.fillRect(x, y, w, h);
      c.fillStyle = '#7fc7e6'; c.beginPath(); c.ellipse(x + w * 0.65, y + h * 0.35, w * 0.22, h * 0.16, 0, 0, 7); c.fill();
      c.strokeStyle = '#e9dfc2'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y + h * 0.7); c.quadraticCurveTo(x + w / 2, y + h * 0.4, x + w, y + h * 0.75); c.stroke();
      for (let i = 0; i < Math.floor(w * h / 500) + 3; i++) tree(c, x + 6 + r() * (w - 12), y + 6 + r() * (h - 12), 4 + r() * 4);
    } else if (t < 0.8) { // condo towers + pool
      c.fillStyle = '#cfd9c3'; c.fillRect(x, y, w, h);
      c.fillStyle = '#6fd0d8'; c.fillRect(x + w * 0.1, y + h * 0.62, w * 0.35, h * 0.2);
      const k = 2 + Math.floor(r() * 2);
      for (let i = 0; i < k; i++) {
        const cx = x + w * (0.25 + 0.5 * (i / Math.max(1, k - 1))) , cy = y + h * (0.3 + 0.1 * (i % 2)), rr = Math.min(w, h) * 0.17;
        c.fillStyle = '#0003'; c.beginPath(); c.arc(cx + 3, cy + 3, rr, 0, 7); c.fill();
        c.fillStyle = '#eceff2'; c.beginPath(); c.arc(cx, cy, rr, 0, 7); c.fill();
        c.fillStyle = '#c64d3f'; c.beginPath(); c.arc(cx, cy, rr * 0.55, 0, 7); c.fill();
      }
      for (let i = 0; i < 4; i++) tree(c, x + 6 + r() * (w - 12), y + h - 7, 3 + r() * 2);
    } else { // mall + car park
      c.fillStyle = '#9aa0a8'; c.fillRect(x, y, w, h);
      c.strokeStyle = '#ffffff88'; c.lineWidth = 1;
      for (let xx = x + 6; xx < x + w - 4; xx += 7) { c.beginPath(); c.moveTo(xx, y + h * 0.62); c.lineTo(xx, y + h - 4); c.stroke(); }
      slab(c, x + 6, y + 6, w - 12, h * 0.5, '#e8e1d5');
      c.fillStyle = HDB[Math.floor(r() * 3) + 1]; c.fillRect(x + 6, y + 6, w - 12, 5);
    }
  }

  function buildBg(G) {
    const dpr = window.devicePixelRatio || 1;
    bg = document.createElement('canvas'); bg.width = W0 * dpr; bg.height = H0 * dpr;
    const c = bg.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const Lg = G.L, s = L.s, rw = L.rw, r = rng(G.L.cfg.level * 977 + 3);
    c.fillStyle = '#c8dcb2'; c.fillRect(0, 0, W0, H0);
    // land blocks
    const gx0 = Math.floor(-L.ox / s) - 1, gx1 = Math.ceil((W0 - L.ox) / s) + 1;
    const gy0 = Math.floor(-L.oy / s) - 1, gy1 = Math.ceil((H0 - L.oy) / s) + 1;
    const inset = rw / 2 + 7;
    for (let gy = gy0; gy < gy1; gy++) for (let gx = gx0; gx < gx1; gx++) {
      block(c, r, L.ox + gx * s + inset, L.oy + gy * s + inset, s - inset * 2, s - inset * 2);
    }
    // roads: sidewalk, asphalt, centre dashes
    const edges = [];
    for (let y = 0; y < Lg.H; y++) for (let x = 0; x < Lg.W; x++) {
      const n = y * Lg.W + x;
      if (x + 1 < Lg.W && !Lg.removed.has(n + '_' + (n + 1))) edges.push([n, n + 1]);
      if (y + 1 < Lg.H && !Lg.removed.has(n + '_' + (n + Lg.W))) edges.push([n, n + Lg.W]);
    }
    const pt = n => P(G, n);
    const stroke = (col, w, dash) => {
      c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'butt'; c.setLineDash(dash || []);
      for (const [a, b] of edges) { const A = pt(a), B = pt(b); c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke(); }
      c.setLineDash([]);
    };
    stroke('#d6d1c4', rw + 8);
    c.fillStyle = '#d6d1c4';
    for (let n = 0; n < Lg.N; n++) { const p = pt(n); c.fillRect(p.x - rw / 2 - 4, p.y - rw / 2 - 4, rw + 8, rw + 8); }
    stroke('#474c55', rw);
    c.fillStyle = '#474c55';
    for (let n = 0; n < Lg.N; n++) { const p = pt(n); c.fillRect(p.x - rw / 2, p.y - rw / 2, rw, rw); }
    // centre line (dashed white), drawn between junction boxes
    c.strokeStyle = '#f1f1f1'; c.lineWidth = 1.5; c.setLineDash([6, 6]);
    for (const [a, b] of edges) {
      const A = pt(a), B = pt(b), dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, m = rw / 2 + 6;
      c.beginPath(); c.moveTo(A.x + ux * m, A.y + uy * m); c.lineTo(B.x - ux * m, B.y - uy * m); c.stroke();
    }
    c.setLineDash([]);
    // zebra crossings at junctions
    for (const n of G.junctions) {
      const p = pt(n);
      for (const o of Lg.neighborsOf(n)) {
        const q = pt(o.n), ux = Math.sign(q.x - p.x), uy = Math.sign(q.y - p.y), d = rw / 2 + 6;
        c.save(); c.translate(p.x + ux * d, p.y + uy * d); c.rotate(Math.atan2(uy, ux));
        c.strokeStyle = '#f4f4f4cc'; c.lineWidth = 8; c.setLineDash([3.5, 3.5]);
        c.beginPath(); c.moveTo(0, -rw / 2 + 1); c.lineTo(0, rw / 2 - 1); c.stroke(); c.restore();
      }
    }
    // road names
    c.font = '600 10px system-ui'; c.fillStyle = '#ffffffaa'; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (s >= 55) {
      const names = ROAD_NAMES.slice().sort(() => r() - 0.5);
      let k = 0;
      for (let y = 0; y < Lg.H; y++) { const n = y * Lg.W; const A = pt(n), B = pt(n + 1); if (Lg.W > 1 && !Lg.removed.has(n + '_' + (n + 1))) c.fillText(names[k++ % names.length], (A.x + B.x) / 2, A.y - rw * 0.02); }
      for (let x = 0; x < Lg.W; x++) {
        if (Lg.removed.has(x + '_' + (x + Lg.W))) continue;
        const A = pt(x), B = pt(x + Lg.W); c.save(); c.translate((A.x + B.x) / 2, (A.y + B.y) / 2); c.rotate(-Math.PI / 2);
        c.fillText(names[k++ % names.length], 0, 0); c.restore();
      }
    }
  }

  function resize(G, top, bottom, dpr) {
    W0 = innerWidth; H0 = innerHeight;
    const side = 40, { W, H } = G.L;
    const s = Math.min((W0 - side * 2) / (W - 1), (H0 - top - bottom) / (H - 1), 130);
    L = { s, ox: (W0 - s * (W - 1)) / 2, oy: top + (H0 - top - bottom - s * (H - 1)) / 2, rw: Math.max(18, s * 0.34) };
    buildBg(G);
  }
  function clear(ctx) { ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0); ctx.fillStyle = '#10151d'; ctx.fillRect(0, 0, innerWidth, innerHeight); }

  // ----- vehicles -----
  function drawBus(ctx, G, b, isPlayer) {
    const { x, y, ang } = vehPos(G, b);
    const len = Math.max(28, L.s * 0.4), wid = Math.max(12, L.rw * 0.4);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.shadowColor = '#0006'; ctx.shadowBlur = 5;
    ctx.fillStyle = '#f4f5f7'; ctx.beginPath(); ctx.roundRect(-len / 2, -wid / 2, len, wid, 4); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = b.color; ctx.fillRect(-len / 2 + 2, -wid / 2 + 2, len - 4, wid * 0.28); ctx.fillRect(-len / 2 + 2, wid / 2 - 2 - wid * 0.28, len - 4, wid * 0.28);
    ctx.fillStyle = '#2a3b55'; ctx.fillRect(len / 2 - 6, -wid / 2 + 2, 4, wid - 4); // windscreen
    ctx.fillStyle = '#ffe9a0'; ctx.fillRect(len / 2 - 1.5, -wid / 2 + 1.5, 1.5, 2.5); ctx.fillRect(len / 2 - 1.5, wid / 2 - 4, 1.5, 2.5);
    if (isPlayer) { ctx.strokeStyle = '#ff2d55'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(-len / 2, -wid / 2, len, wid, 4); ctx.stroke(); }
    ctx.restore();
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = b.color; ctx.beginPath(); ctx.roundRect(x - 14, y - wid / 2 - 17, 28, 13, 4); ctx.fill();
    ctx.fillStyle = '#000'; ctx.fillText(b.num, x, y - wid / 2 - 10.5);
    if (b.load) { ctx.font = '10px system-ui'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText('\u{1F464}' + b.load, x, y + wid / 2 + 9); ctx.fillText('\u{1F464}' + b.load, x, y + wid / 2 + 9); }
  }
  function drawCar(ctx, G, c) {
    const { x, y, ang } = vehPos(G, c);
    const len = Math.max(15, L.s * 0.22), wid = Math.max(8, L.rw * 0.26);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.shadowColor = '#0005'; ctx.shadowBlur = 3;
    ctx.fillStyle = c.color; ctx.beginPath(); ctx.roundRect(-len / 2, -wid / 2, len, wid, 3); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#1d2a3a'; ctx.fillRect(-len * 0.12, -wid / 2 + 1.5, len * 0.4, wid - 3);
    ctx.fillStyle = c.color; ctx.fillRect(-len * 0.02, -wid / 2 + 1.5, len * 0.14, wid - 3);
    ctx.fillStyle = '#ffe9a0'; ctx.fillRect(len / 2 - 1.5, -wid / 2 + 1, 1.5, 2); ctx.fillRect(len / 2 - 1.5, wid / 2 - 3, 1.5, 2);
    ctx.restore();
  }

  function drawHub(ctx, G, n, idx) {
    const p = P(G, n), T = hubSize(), r = 6;
    const ends = G.buses.filter(b => b.route.path[0] === n || b.route.path[b.route.path.length - 1] === n);
    ctx.fillStyle = '#0003'; ctx.beginPath(); ctx.roundRect(p.x - T / 2 + 3, p.y - T / 2 + 4, T, T, r); ctx.fill();
    ctx.fillStyle = '#aeb4bd'; ctx.beginPath(); ctx.roundRect(p.x - T / 2, p.y - T / 2, T, T, r); ctx.fill();
    ctx.strokeStyle = '#6c7480'; ctx.lineWidth = 2; ctx.stroke();
    // bay lines
    ctx.strokeStyle = '#f2f2f2'; ctx.lineWidth = 1.2;
    for (let i = 1; i < 4; i++) { const xx = p.x - T / 2 + i * T / 4; ctx.beginPath(); ctx.moveTo(xx, p.y + T / 2 - 2); ctx.lineTo(xx, p.y + T / 2 - T * 0.2); ctx.stroke(); }
    // canopy roof
    ctx.fillStyle = 'rgba(236,246,255,0.62)'; ctx.beginPath(); ctx.roundRect(p.x - T / 2 + 3, p.y - T / 2 + 3, T - 6, T * 0.5, 4); ctx.fill();
    ctx.fillStyle = ends[0] ? ends[0].color : '#e8433c'; ctx.fillRect(p.x - T / 2 + 3, p.y - T / 2 + 3, T - 6, 3.5);
    ctx.fillStyle = '#8a929e';
    for (let i = 0; i < 4; i++) ctx.fillRect(p.x - T / 2 + 5 + i * (T - 14) / 3, p.y - T / 2 + T * 0.5 - 2, 3, 3);
    // waiting people
    const cols = ['#e86a6a', '#5fa8e8', '#f1c84b', '#7ccf8d'];
    for (let i = 0; i < 4; i++) person(ctx, p.x - T * 0.3 + i * T * 0.2, p.y - T * 0.12, cols[(i + idx) % 4], 0.8);
    // bay chips
    ends.forEach((b, i) => {
      const cx = p.x - T / 2 + (i + 0.5) * T / Math.max(ends.length, 1) * 0.999;
      ctx.fillStyle = b.color; ctx.beginPath(); ctx.roundRect(cx - 9, p.y + T / 2 - 12, 18, 9, 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.font = 'bold 7px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.num, cx, p.y + T / 2 - 7.5);
    });
    // name sign
    const name = HUB_NAMES[idx % HUB_NAMES.length] + ' Int';
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(name).width + 12;
    ctx.fillStyle = '#12335c'; ctx.beginPath(); ctx.roundRect(p.x - tw / 2, p.y - T / 2 - 16, tw, 13, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(name, p.x, p.y - T / 2 - 9.5);
  }

  function drawStop(ctx, G, st) {
    const sp = stopSpot(G, st), sc = Math.max(0.7, Math.min(1, L.s / 90));
    ctx.save(); ctx.translate(sp.x, sp.y); ctx.rotate(sp.ang); ctx.scale(sc, sc);
    ctx.fillStyle = '#0003'; ctx.fillRect(-6, -2.5, 13, 7);
    ctx.fillStyle = '#2d6cb5'; ctx.beginPath(); ctx.roundRect(-7, -4, 14, 7, 1.5); ctx.fill();
    ctx.fillStyle = '#ffffff66'; ctx.fillRect(-6, -3, 12, 1.6);
    ctx.fillStyle = '#e8433c'; ctx.fillRect(8, -6, 4, 4); // bus stop sign
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, -2); ctx.lineTo(10, 4); ctx.stroke();
    ctx.restore();
    st.q.slice(0, 4).forEach((c, i) => person(ctx, sp.x + Math.cos(sp.ang) * (i * 3.6 - 5) - Math.sin(sp.ang) * 6 * sc, sp.y + Math.sin(sp.ang) * (i * 3.6 - 5) + Math.cos(sp.ang) * 6 * sc, c === -1 ? '#eeeeee' : G.buses[c].color, 0.75 * sc + 0.1));
  }

  function drawLight(ctx, G, n) {
    const p = P(G, n), d = L.rw / 2 + 3;
    const col = s => s === 'g' ? '#38e06c' : s === 'y' ? '#ffd23f' : '#ff3b3b';
    const h = G.light(n, 'h'), v = G.light(n, 'v');
    for (const [dx, dy, st] of [[-d, -d, h], [d, d, h], [d, -d, v], [-d, d, v]]) {
      ctx.fillStyle = '#15181d'; ctx.beginPath(); ctx.roundRect(p.x + dx - 3.5, p.y + dy - 3.5, 7, 7, 2); ctx.fill();
      ctx.fillStyle = col(st); ctx.shadowColor = col(st); ctx.shadowBlur = 6; ctx.beginPath(); ctx.arc(p.x + dx, p.y + dy, 2.4, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    }
  }

  function draw(ctx, G) {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!bg) return;
    ctx.drawImage(bg, 0, 0, W0, H0);
    const pl = G.player, s = L.s;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // route overlays
    const route = (rt, alpha, width, glow, dash) => {
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = rt.color; ctx.lineWidth = width; if (dash) ctx.setLineDash(dash);
      if (glow) { ctx.shadowColor = rt.color; ctx.shadowBlur = 12; }
      ctx.beginPath(); rt.path.forEach((n, i) => { const q = P(G, n); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke(); ctx.restore();
    };
    for (const b of G.buses) if (b !== pl) route(b.route, 0.5, 3, false, [2, 7]);
    route(pl.route, 0.5, L.rw * 0.55, true);
    // direction chevrons on the player's route
    const pp = pl.route.path;
    ctx.fillStyle = '#ffffffcc';
    for (let i = 0; i < pp.length - 1; i++) {
      const a = P(G, pp[i]), b = P(G, pp[i + 1]);
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + (pl.heading === 1 ? 0 : Math.PI);
      ctx.save(); ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.rotate(ang);
      ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -5); ctx.lineTo(-4, 5); ctx.fill(); ctx.restore();
    }
    G.L.inter.forEach((n, i) => drawHub(ctx, G, n, i));
    for (const st of G.L.stopList) drawStop(ctx, G, st);
    for (const n of G.junctions) drawLight(ctx, G, n);
    for (const c of G.cars) drawCar(ctx, G, c);
    for (const b of G.buses) drawBus(ctx, G, b, b === pl);
    // boarding / alighting people
    for (const w of G.walkers) {
      if (w.t < 0) continue;
      const bp = vehPos(G, w.bus);
      if (w.kind === 'board') {
        const a = stopSpot(G, w.stop), k = Math.min(1, w.t);
        person(ctx, a.x + (bp.x - a.x) * k, a.y + (bp.y - a.y) * k, w.color, 1.15 - 0.5 * k, k > 0.75 ? 1 - (k - 0.75) * 4 : 1);
      } else {
        if (w.sx === undefined) { w.sx = bp.x; w.sy = bp.y; }
        const hp = P(G, w.n), T = hubSize(), ex = hp.x + (w.color.length * 3 % 9 - 4) * 2, ey = hp.y - T * 0.12, k = Math.min(1, w.t);
        person(ctx, w.sx + (ex - w.sx) * k, w.sy + (ey - w.sy) * k, w.color, 0.7 + 0.45 * Math.min(1, k * 3), k < 0.15 ? k / 0.15 : k > 0.8 ? 1 - (k - 0.8) * 5 : 1);
      }
    }
    if (G.flash > 0) { ctx.fillStyle = `rgba(76,195,138,${G.flash * 0.25})`; ctx.fillRect(0, 0, W0, H0); }
  }

  return { resize, draw, clear };
})();
