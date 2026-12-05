'use strict';
(() => {
const TOTAL_LEVELS = 100;
const CAPACITY = 12;
const PLAYER_SPEED = 2.6;
const BUSES = [
  { num: '985', color: '#ff6b5e' },
  { num: '139', color: '#4ec9f0' },
  { num: '141', color: '#ffd24a' },
  { num: '202', color: '#8be28b' },
  { num: '76',  color: '#d29bff' },
  { num: '88',  color: '#ff9f43' },
];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

const $ = id => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

// small DOM helper (no innerHTML)
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    if (k === 'style') Object.assign(e.style, props[k]); else e[k] = props[k];
  }
  for (const k of kids) e.append(k);
  return e;
}

// ---------- persistence ----------
let save = { unlocked: 1, stars: {} };
try { Object.assign(save, JSON.parse(localStorage.getItem('mpt_save') || '{}')); } catch (e) {}
const persist = () => { try { localStorage.setItem('mpt_save', JSON.stringify(save)); } catch (e) {} };

// ---------- helpers ----------
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ekey = (a, b) => a < b ? a + '_' + b : b + '_' + a;

// ---------- level generation ----------
function levelConfig(level) {
  const busCount = level < 15 ? 3 : level < 40 ? 4 : level < 70 ? 5 : 6;
  const W = Math.min(9, 5 + Math.floor(level / 18));
  const H = Math.min(7, 4 + Math.floor(level / 25));
  return {
    level, busCount, W, H,
    time: 90 + Math.min(30, Math.floor(level / 3)),
    target: Math.round(10 + level * 0.55),
    aiSkill: 0.55 + 0.4 * (level / TOTAL_LEVELS),
    interchanges: Math.min(8, 4 + Math.floor(level / 20)),
    removeEdges: level < 6 ? 0 : Math.min(12, Math.floor(level / 8)),
    spawn: 0.9 + level * 0.01,
  };
}

function buildLevel(level) {
  const cfg = levelConfig(level);
  const r = rng(level * 7919 + 13);
  const { W, H } = cfg;
  const N = W * H;
  const px = n => n % W, py = n => Math.floor(n / W);
  const removed = new Set();
  const allEdges = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = y * W + x;
    if (x + 1 < W) allEdges.push([n, n + 1]);
    if (y + 1 < H) allEdges.push([n, n + W]);
  }
  const neighborsOf = n => {
    const out = [];
    const x = px(n), y = py(n);
    for (const k in DIRS) {
      const nx = x + DIRS[k][0], ny = y + DIRS[k][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const m = ny * W + nx;
      if (removed.has(ekey(n, m))) continue;
      out.push({ n: m, dir: k });
    }
    return out;
  };
  const connected = () => {
    const seen = new Set([0]); const q = [0];
    while (q.length) { const c = q.pop(); for (const o of neighborsOf(c)) if (!seen.has(o.n)) { seen.add(o.n); q.push(o.n); } }
    return seen.size === N;
  };
  // remove some edges but keep the map connected and no dead ends
  let tries = 0, rem = 0;
  while (rem < cfg.removeEdges && tries++ < 200) {
    const e = allEdges[Math.floor(r() * allEdges.length)];
    const k = ekey(e[0], e[1]);
    if (removed.has(k)) continue;
    removed.add(k);
    if (!connected() || neighborsOf(e[0]).length < 2 || neighborsOf(e[1]).length < 2) removed.delete(k); else rem++;
  }
  // interchange stations
  const order = Array.from({ length: N }, (_, i) => i).sort(() => r() - 0.5);
  const inter = [];
  const man = (a, b) => Math.abs(px(a) - px(b)) + Math.abs(py(a) - py(b));
  for (const n of order) {
    if (inter.length >= cfg.interchanges) break;
    if (inter.every(m => man(n, m) >= 3)) inter.push(n);
  }
  // route generation (randomised shortest path)
  const dijkstra = (A, B, jitter) => {
    const w = {};
    const dist = new Array(N).fill(Infinity), prev = new Array(N).fill(-1), done = new Array(N).fill(false);
    dist[A] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < N; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] === Infinity) break;
      done[u] = true;
      if (u === B) break;
      for (const o of neighborsOf(u)) {
        const k = ekey(u, o.n);
        if (w[k] === undefined) w[k] = 1 + r() * jitter;
        if (dist[u] + w[k] < dist[o.n]) { dist[o.n] = dist[u] + w[k]; prev[o.n] = u; }
      }
    }
    const path = []; for (let c = B; c !== -1; c = prev[c]) path.push(c);
    return path.reverse();
  };
  const pairs = [];
  for (let i = 0; i < inter.length; i++) for (let j = i + 1; j < inter.length; j++) pairs.push([inter[i], inter[j]]);
  pairs.sort(() => r() - 0.5);
  const minLen = Math.min(W + H - 3, 4 + Math.floor(level / 12));
  const chosen = [];
  for (const p of pairs) {
    if (chosen.length >= cfg.busCount) break;
    if (man(p[0], p[1]) >= minLen) chosen.push(p);
  }
  for (const p of pairs) { if (chosen.length >= cfg.busCount) break; if (!chosen.includes(p)) chosen.push(p); }
  const routes = chosen.slice(0, cfg.busCount).map((p, i) => {
    const path = dijkstra(p[0], p[1], 0.6 + level * 0.02);
    const edges = new Set();
    for (let k = 0; k < path.length - 1; k++) edges.add(ekey(path[k], path[k + 1]));
    return { idx: i, path, edges, ...BUSES[i] };
  });
  // stops
  const stops = new Map();
  for (const rt of routes) for (let k = 1; k < rt.path.length - 1; k++) {
    if (!stops.has(rt.path[k])) stops.set(rt.path[k], []);
  }
  return { cfg, W, H, N, removed, neighborsOf, inter, routes, stops, px, py };
}

// ---------- game state ----------
let G = null;
let state = 'menu';
let curLevel = 1;
let layout = { s: 60, ox: 0, oy: 0 };

function bfsNext(L, from, target) {
  const prev = new Map([[from, -1]]); const q = [from];
  while (q.length) {
    const c = q.shift();
    if (c === target) break;
    for (const o of L.neighborsOf(c)) if (!prev.has(o.n)) { prev.set(o.n, c); q.push(o.n); }
  }
  let c = target;
  if (!prev.has(c) || c === from) return null;
  while (prev.get(c) !== from) c = prev.get(c);
  return c;
}

function startGame(level, busIdx) {
  const L = buildLevel(level);
  const buses = L.routes.map((rt, i) => ({
    idx: i, num: rt.num, color: rt.color, route: rt, ai: i !== busIdx,
    from: rt.path[0], to: rt.path[1], t: 0, heading: 1,
    load: 0, delivered: 0, queue: null, queueT: 0, offT: 0, off: false, dwell: 0,
    speed: i === busIdx ? PLAYER_SPEED : PLAYER_SPEED * L.cfg.aiSkill * (0.92 + Math.random() * 0.16),
  }));
  G = { L, buses, player: buses[busIdx], timeLeft: L.cfg.time, spawnT: 0, over: false, lost: 0, flash: 0 };
  curLevel = level;
  for (let i = 0; i < 4; i++) spawnPassenger();
  hudSetup();
  show(null);
  $('hud').classList.remove('hidden'); $('progress').classList.remove('hidden');
  $('dpad').classList.remove('hidden');
  resize();
  state = 'play';
}

function spawnPassenger() {
  const stops = [...G.L.stops.keys()];
  if (!stops.length) return;
  const n = stops[Math.floor(Math.random() * stops.length)];
  const q = G.L.stops.get(n);
  if (q.length >= 6) return;
  q.push(Math.random() < 0.5 ? -1 : Math.floor(Math.random() * G.buses.length));
}

function dirOfEdge(L, a, b) { return [L.px(b) - L.px(a), L.py(b) - L.py(a)]; }

function arrive(b) {
  const L = G.L, rt = b.route, n = b.to;
  const prevFrom = b.from;
  const q = L.stops.get(n);
  if (q && q.length) {
    let picked = 0;
    for (let i = 0; i < q.length && b.load < CAPACITY;) {
      if (q[i] === -1 || q[i] === b.idx) { q.splice(i, 1); b.load++; picked++; } else i++;
    }
    if (b.ai) b.dwell = 0.2 * picked;
  }
  const endNode = b.heading === 1 ? rt.path[rt.path.length - 1] : rt.path[0];
  let atEnd = false;
  if (n === endNode) {
    b.delivered += b.load; b.load = 0; b.heading *= -1; atEnd = true;
    if (!b.ai) G.flash = 0.4; else b.dwell += 0.4;
  }
  const target = b.heading === 1 ? rt.path[rt.path.length - 1] : rt.path[0];
  const opts = L.neighborsOf(n);
  const idx = rt.path.indexOf(n);
  const routeHop = idx >= 0 ? rt.path[idx + b.heading] : bfsNext(L, n, target);
  let next = null;
  if (b.ai) next = routeHop != null ? routeHop : bfsNext(L, n, target);
  else {
    if (b.queue) { const o = opts.find(o => o.dir === b.queue); if (o) next = o.n; }
    b.queue = null;
    if (next === null) {
      const d = dirOfEdge(L, prevFrom, n);
      const straight = atEnd ? null : opts.find(o => { const dd = dirOfEdge(L, n, o.n); return dd[0] === d[0] && dd[1] === d[1]; });
      next = straight ? straight.n : (routeHop != null ? routeHop : bfsNext(L, n, target));
    }
  }
  if (next == null) next = opts[0].n;
  b.from = n; b.to = next; b.t = 0;
}

function update(dt) {
  const L = G.L;
  G.timeLeft -= dt;
  G.flash = Math.max(0, G.flash - dt);
  G.spawnT += dt;
  const interval = 1 / (L.cfg.spawn * G.buses.length);
  while (G.spawnT > interval) { G.spawnT -= interval; spawnPassenger(); }
  for (const b of G.buses) {
    if (b.dwell > 0) { b.dwell -= dt; continue; }
    if (!b.ai && b.queue) { b.queueT -= dt; if (b.queueT <= 0) b.queue = null; }
    b.t += b.speed * dt;
    while (b.t >= 1) { b.t -= 1; arrive(b); if (b.dwell > 0) { b.t = 0; break; } }
    b.off = !b.route.edges.has(ekey(b.from, b.to));
    if (b.off) {
      b.offT += dt;
      if (b.offT >= 0.8) { b.offT = 0; if (b.load > 0) { b.load--; if (!b.ai) G.lost++; } }
    } else b.offT = 0;
  }
  if (G.timeLeft <= 0) endGame();
}

function ranking() { return [...G.buses].sort((a, b) => b.delivered - a.delivered); }

function endGame() {
  G.over = true; state = 'result';
  const rank = ranking();
  const p = G.player, cfg = G.L.cfg;
  const best = Math.max(...G.buses.filter(b => b !== p).map(b => b.delivered));
  const won = p.delivered >= cfg.target && p.delivered > best;
  let stars = 0;
  if (won) { stars = 1; if (p.delivered >= cfg.target * 1.4) stars++; if (p.delivered >= best * 1.3 && G.lost <= 2) stars++; }
  $('resTitle').textContent = won ? `Level ${curLevel} Complete!` : (p.delivered < cfg.target ? 'Not enough passengers' : 'Another bus won');
  $('resStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const box = $('resText'); box.replaceChildren();
  box.append(`Delivered ${p.delivered} / target ${cfg.target}`, el('br'));
  rank.forEach((b, i) => box.append(`${i + 1}. Bus ${b.num}${b === p ? ' (you)' : ''}: ${b.delivered}`, el('br')));
  if (G.lost) box.append(el('span', { style: { color: '#ff8a80' }, textContent: `${G.lost} passengers lost leaving the route` }));
  if (won) {
    save.stars[curLevel] = Math.max(save.stars[curLevel] || 0, stars);
    if (curLevel < TOTAL_LEVELS) save.unlocked = Math.max(save.unlocked, curLevel + 1);
    persist();
  }
  $('btnNext').classList.toggle('hidden', !won || curLevel >= TOTAL_LEVELS);
  if (won && curLevel >= TOTAL_LEVELS) $('resTitle').textContent = '🏆 You beat all 100 levels!';
  setTimeout(() => {
    if (state !== 'result') return;
    show('result');
    ['hud', 'progress', 'dpad', 'warn'].forEach(k => $(k).classList.add('hidden'));
  }, 600);
}

// ---------- rendering ----------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!G) return;
  const touch = matchMedia('(pointer:coarse)').matches;
  const top = $('hud').offsetHeight + 24, bottom = touch ? 170 : 24, side = 40;
  const { W, H } = G.L;
  const s = Math.min((innerWidth - side * 2) / (W - 1), (innerHeight - top - bottom) / (H - 1), 130);
  layout = { s, ox: (innerWidth - s * (W - 1)) / 2, oy: top + (innerHeight - top - bottom - s * (H - 1)) / 2 };
}
addEventListener('resize', resize);

const P = n => ({ x: layout.ox + G.L.px(n) * layout.s, y: layout.oy + G.L.py(n) * layout.s });

function draw() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  const g = ctx.createLinearGradient(0, 0, 0, innerHeight);
  g.addColorStop(0, '#1a2230'); g.addColorStop(1, '#10151d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (!G) return;
  const L = G.L, s = layout.s, pl = G.player;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#3a4659'; ctx.lineWidth = Math.max(8, s * 0.2);
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const n = y * L.W + x;
    for (const m of [x + 1 < L.W ? n + 1 : -1, y + 1 < L.H ? n + L.W : -1]) {
      if (m < 0 || L.removed.has(ekey(n, m))) continue;
      const a = P(n), b = P(m);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  const drawRoute = (rt, alpha, width, glow) => {
    ctx.save();
    ctx.globalAlpha = alpha; ctx.strokeStyle = rt.color; ctx.lineWidth = width;
    if (glow) { ctx.shadowColor = rt.color; ctx.shadowBlur = 14; }
    ctx.beginPath();
    rt.path.forEach((n, i) => { const p = P(n); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.stroke(); ctx.restore();
  };
  for (const b of G.buses) if (b !== pl) drawRoute(b.route, 0.35, Math.max(3, s * 0.06), false);
  drawRoute(pl.route, 0.95, Math.max(5, s * 0.1), true);
  ctx.fillStyle = '#0008';
  const pp = pl.route.path;
  for (let i = 0; i < pp.length - 1; i++) {
    const a = P(pp[i]), b = P(pp[i + 1]);
    const ang = Math.atan2(b.y - a.y, b.x - a.x) + (pl.heading === 1 ? 0 : Math.PI);
    ctx.save(); ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(-4, -5); ctx.lineTo(-4, 5); ctx.fill(); ctx.restore();
  }
  for (const [n, q] of L.stops) {
    const p = P(n);
    ctx.fillStyle = '#e9eef5'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(5, s * 0.1), 0, 7); ctx.fill();
    ctx.strokeStyle = '#222'; ctx.lineWidth = 2; ctx.stroke();
    q.forEach((c, i) => {
      ctx.fillStyle = c === -1 ? '#fff' : G.buses[c].color;
      ctx.beginPath(); ctx.arc(p.x - 12 + (i % 6) * 5, p.y - Math.max(12, s * 0.2) - Math.floor(i / 6) * 6, 2.6, 0, 7); ctx.fill();
    });
  }
  for (const n of L.inter) {
    const p = P(n), r = Math.max(11, s * 0.2);
    const ends = G.buses.filter(b => b.route.path[0] === n || b.route.path[b.route.path.length - 1] === n);
    ctx.fillStyle = '#f4f6fa'; ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(p.x - r, p.y - r, r * 2, r * 2, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#111'; ctx.font = `bold ${Math.round(r * 0.9)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('⇄', p.x, p.y - 1);
    ends.forEach((b, i) => { ctx.fillStyle = b.color; ctx.fillRect(p.x - r + i * (r * 2 / ends.length), p.y + r - 4, r * 2 / ends.length, 5); });
  }
  for (const b of G.buses) {
    const a = P(b.from), c = P(b.to);
    const x = a.x + (c.x - a.x) * b.t, y = a.y + (c.y - a.y) * b.t;
    const ang = Math.atan2(c.y - a.y, c.x - a.x);
    const len = Math.max(26, s * 0.42), wid = Math.max(15, s * 0.22);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.shadowColor = '#0008'; ctx.shadowBlur = 6;
    ctx.fillStyle = b.color; ctx.beginPath(); ctx.roundRect(-len / 2, -wid / 2, len, wid, 5); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#10213a'; ctx.fillRect(len * 0.18, -wid / 2 + 2, len * 0.22, wid - 4);
    ctx.fillStyle = '#fff8'; for (let i = -2; i < 1; i++) ctx.fillRect(i * len * 0.17 - len * 0.05, -wid / 2 + 3, len * 0.12, wid - 6);
    if (b === pl) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.roundRect(-len / 2, -wid / 2, len, wid, 5); ctx.stroke(); }
    ctx.restore();
    ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000b'; ctx.fillRect(x - 15, y - wid / 2 - 17, 30, 14);
    ctx.fillStyle = '#fff'; ctx.fillText(b.num, x, y - wid / 2 - 10);
    if (b.load) { ctx.fillStyle = '#ffe'; ctx.font = '10px system-ui'; ctx.fillText('👤' + b.load, x, y + wid / 2 + 9); }
  }
  if (G.flash > 0) { ctx.fillStyle = `rgba(76,195,138,${G.flash * 0.25})`; ctx.fillRect(0, 0, innerWidth, innerHeight); }
}

// ---------- HUD ----------
function hudSetup() {
  const b = $('hBus'); b.textContent = G.player.num; b.style.background = G.player.color;
  $('hLevel').textContent = curLevel;
}
function hudUpdate() {
  const p = G.player;
  $('hTime').textContent = Math.max(0, Math.ceil(G.timeLeft));
  $('hDel').textContent = `${p.delivered} / ${G.L.cfg.target}`;
  $('hLoad').textContent = `${p.load} / ${CAPACITY}`;
  $('hRank').replaceChildren(...ranking().map(b => el('b', {
    textContent: `${b.num}: ${b.delivered}`,
    style: { background: b.color, outline: b === p ? '2px solid #fff' : 'none' },
  })));
  $('progressFill').style.width = (G.timeLeft / G.L.cfg.time * 100) + '%';
  $('warn').classList.toggle('hidden', !p.off);
}

// ---------- loop ----------
let last = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000 || 0); last = ts;
  if (state === 'play') { update(dt); if (state === 'play') hudUpdate(); }
  draw();
  requestAnimationFrame(frame);
}

// ---------- input ----------
function steer(dir) {
  if (state !== 'play') return;
  const p = G.player, L = G.L;
  const d = DIRS[dir], e = dirOfEdge(L, p.from, p.to);
  if (d[0] === -e[0] && d[1] === -e[1]) { // U-turn mid-road
    const f = p.from; p.from = p.to; p.to = f; p.t = 1 - p.t; p.queue = null;
    if (p.route.edges.has(ekey(p.from, p.to))) p.heading *= -1;
    return;
  }
  p.queue = dir; p.queueT = 1.5;
}
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
addEventListener('keydown', e => {
  if (KEYS[e.key]) { steer(KEYS[e.key]); e.preventDefault(); }
  else if (e.key === 'p' || e.key === 'Escape') togglePause();
});
document.querySelectorAll('#dpad button').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); steer(b.dataset.dir); }));
let sw = null;
canvas.addEventListener('pointerdown', e => { sw = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', e => {
  if (!sw) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
  if (Math.hypot(dx, dy) < 25) return;
  steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
});

// ---------- menus ----------
function show(id) {
  ['menu', 'how', 'levels', 'choose', 'pause', 'result'].forEach(k => $(k).classList.toggle('hidden', k !== id));
}
function toMenu() {
  state = 'menu'; G = null; show('menu');
  ['hud', 'progress', 'dpad', 'warn'].forEach(k => $(k).classList.add('hidden'));
}
function togglePause() {
  if (state === 'play') { state = 'pause'; show('pause'); }
  else if (state === 'pause') { state = 'play'; show(null); }
}
function buildLevelGrid() {
  const grid = $('levelGrid'); grid.replaceChildren();
  for (let i = 1; i <= TOTAL_LEVELS; i++) {
    const st = save.stars[i] || 0;
    const b = el('button', null, String(i), el('small', { textContent: '★'.repeat(st) }));
    if (i > save.unlocked) b.classList.add('locked');
    if (st) b.classList.add('done');
    b.onclick = () => chooseBus(i);
    grid.append(b);
  }
}
function chooseBus(level) {
  const cfg = levelConfig(level);
  const L = buildLevel(level);
  $('chooseTitle').textContent = `Level ${level}`;
  const list = $('busList'); list.replaceChildren();
  L.routes.forEach((rt, i) => {
    const b = el('button', { className: 'busopt' },
      el('span', { className: 'badge', textContent: rt.num, style: { background: rt.color } }),
      el('span', { className: 'info', textContent: `${rt.path.length - 1} road segments, ${rt.path.length - 2} stops. Deliver ${cfg.target} and beat the other buses in ${cfg.time}s` }));
    b.onclick = () => startGame(level, i);
    list.append(b);
  });
  show('choose');
}
$('btnPlay').onclick = () => chooseBus(Math.min(save.unlocked, TOTAL_LEVELS));
$('btnLevels').onclick = () => { buildLevelGrid(); show('levels'); };
$('btnHow').onclick = () => show('how');
document.querySelectorAll('.back').forEach(b => b.onclick = () => toMenu());
$('btnPause').onclick = togglePause;
$('btnResume').onclick = togglePause;
$('btnRestart').onclick = () => chooseBus(curLevel);
$('btnQuit').onclick = toMenu;
$('btnNext').onclick = () => chooseBus(curLevel + 1);
$('btnRetry').onclick = () => chooseBus(curLevel);
$('btnMenu').onclick = toMenu;

window.__mpt = { buildLevel, levelConfig, startGame, update, TOTAL_LEVELS, get G() { return G; } };

requestAnimationFrame(frame);
})();
