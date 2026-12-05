'use strict';
(() => {
const TOTAL_LEVELS = 100;
const CAPACITY = 12;
const PLAYER_SPEED = 1.6;
const BUSES = [
  { num: '985', color: '#ff6b5e', stopCount: 42, speedMul: 0.5, forceAI: true },
  { num: '139', color: '#4ec9f0', stopCount: 45, speedMul: 0.5, forceAI: true },
  { num: '141', color: '#ffd24a', stopCount: 28 },
  { num: '153', color: '#ff7ad9', stopCount: 44, speedMul: 0.5, forceAI: true },
  { num: '132', color: '#3fd0b0', stopCount: 38, speedMul: 0.5, forceAI: true },
  { num: '176', color: '#c8ff5a', stopCount: 36, speedMul: 0.5, forceAI: true },
  { num: '202', color: '#8be28b', stopCount: 30, speedMul: 0.25 },
  { num: '76',  color: '#d29bff', stopCount: 26, speedMul: 0.25 },
  { num: '88',  color: '#ff9f43', stopCount: 34, speedMul: 0.25 },
];
const HUBS = ['Choa Chu Kang', 'Toa Payoh', 'Lor 1 Geylang', 'Bukit Merah', 'Hougang Central', 'Bukit Panjang', 'Jurong East', 'Woodlands'];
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
  const busCount = level < 40 ? 6 : level < 70 ? 7 : 8;
  const W = 9;
  const H = level < 50 ? 6 : 7;
  return {
    level, busCount, W, H,
    time: 90 + Math.min(30, Math.floor(level / 3)),
    target: Math.round(6 + level * 0.2),
    aiSkill: 0.55 + 0.4 * (level / TOTAL_LEVELS),
    interchanges: Math.min(8, 6 + Math.floor(level / 20)),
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
  const man = (a, b) => Math.abs(px(a) - px(b)) + Math.abs(py(a) - py(b));
  // fixed, roughly geographic positions: Choa Chu Kang (NW), Toa Payoh (centre), Lor 1 Geylang (E), Bukit Merah (S)
  const at = (fx, fy) => Math.round(fy * (H - 1)) * W + Math.round(fx * (W - 1));
  const inter = [at(0, 0), at(0.625, 0.2), at(1, 0.6), at(0, 1), at(1, 0), at(0.25, 0.2)];
  for (const n of order) {
    if (inter.length >= cfg.interchanges) break;
    if (inter.every(m => man(n, m) >= 3)) inter.push(n);
  }
  // route generation (randomised shortest path)
  const dijkstra = (A, B, jitter, avoid) => {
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
        if (w[k] === undefined) w[k] = 1 + r() * jitter + (avoid && avoid.has(k) ? 4 : 0);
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
  // 985: Choa Chu Kang <-> Lor 1 Geylang, 139: Toa Payoh <-> Bukit Merah, 141: Toa Payoh <-> Lor 1 Geylang
  const [CCK, TP, GEY, BM, HOU, BPJ] = inter;
  const chosen = [[CCK, GEY], [TP, BM], [TP, GEY], [HOU, BM], [HOU, BM], [BPJ, BM]]; // 985, 139, 141, 153, 132, 176
  const isFixed = p => chosen.some(c => (c[0] === p[0] && c[1] === p[1]) || (c[0] === p[1] && c[1] === p[0]));
  for (const p of pairs) {
    if (chosen.length >= cfg.busCount) break;
    if (!isFixed(p) && man(p[0], p[1]) >= minLen) chosen.push(p);
  }
  for (const p of pairs) { if (chosen.length >= cfg.busCount) break; if (!chosen.includes(p)) chosen.push(p); }
  let prev153 = null;
  const routes = chosen.slice(0, cfg.busCount).map((p, i) => {
    const path = dijkstra(p[0], p[1], 0.6 + level * 0.02, i === 4 ? prev153 : null); // 132 avoids 153's roads
    const edges = new Set();
    for (let k = 0; k < path.length - 1; k++) edges.add(ekey(path[k], path[k + 1]));
    if (i === 3) prev153 = edges;
    return { idx: i, path, edges, ...BUSES[i] };
  });
  // bus stops: spread evenly along each route (stopCount includes the two terminals)
  const stopList = [], edgeStops = new Map();
  for (const rt of routes) {
    const E = rt.path.length - 1, step = E / (rt.stopCount - 1);
    rt.stops = [];
    for (let i = 1; i < rt.stopCount - 1; i++) {
      const d = i * step, k = Math.min(E - 1, Math.floor(d));
      const u = Math.min(0.8, Math.max(0.2, d - k));
      const a = rt.path[k], b = rt.path[k + 1];
      const st = { id: stopList.length, a, b, u, route: rt.idx, q: [] };
      stopList.push(st); rt.stops.push(st);
      const key = ekey(a, b);
      if (!edgeStops.has(key)) edgeStops.set(key, []);
      edgeStops.get(key).push(st);
    }
  }
  return { cfg, W, H, N, removed, neighborsOf, inter, routes, stopList, edgeStops, px, py };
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
    idx: i, num: rt.num, color: rt.color, route: rt, ai: i !== busIdx || !!rt.forceAI,
    from: rt.path[0], to: rt.path[1], t: 0, heading: 1,
    load: 0, delivered: 0, queue: null, queueT: 0, offT: 0, off: false, dwell: 0,
    speed: (i === busIdx ? PLAYER_SPEED : PLAYER_SPEED * L.cfg.aiSkill * (0.92 + Math.random() * 0.16)) * (rt.speedMul || 1),
  }));
  G = { L, buses, player: buses[busIdx], timeLeft: L.cfg.time, spawnT: 0, over: false, lost: 0, flash: 0,
        clock: 0, walkers: [], cars: [], vehicles: [], junctions: new Set(), lightOff: {} };
  const lr = rng(level * 101 + 5);
  for (let n = 0; n < L.N; n++) {
    G.lightOff[n] = lr() * 10;
    if (L.neighborsOf(n).length >= 3 && !L.inter.includes(n)) G.junctions.add(n);
  }
  G.light = (n, axis) => {
    if (!G.junctions.has(n)) return 'g';
    const ph = (G.clock + G.lightOff[n]) % 10;
    if (axis === 'h') return ph < 4 ? 'g' : ph < 5 ? 'y' : 'r';
    return ph < 5 ? 'r' : ph < 9 ? 'g' : 'y';
  };
  const carColors = ['#2f6fdb', '#f2c230', '#f4f4f4', '#d94a4a', '#b8bec7', '#2b2f36', '#3aa66b'];
  const nCars = Math.min(18, 5 + Math.floor(L.N / 3));
  for (let i = 0; i < nCars; i++) {
    const from = Math.floor(Math.random() * L.N);
    const o = L.neighborsOf(from);
    G.cars.push({ car: true, from, to: o[Math.floor(Math.random() * o.length)].n, t: Math.random() * 0.6,
      speed: 1.3 + Math.random() * 0.8, color: carColors[i % carColors.length] });
  }
  G.vehicles = [...buses, ...G.cars];
  curLevel = level;
  for (let i = 0; i < 12; i++) spawnPassenger();
  hudSetup();
  show(null);
  $('hud').classList.remove('hidden'); $('progress').classList.remove('hidden');
  $('dpad').classList.remove('hidden');
  resize();
  state = 'play';
}

function spawnPassenger() {
  const stops = G.L.stopList;
  if (!stops.length) return;
  const q = stops[Math.floor(Math.random() * stops.length)].q;
  if (q.length >= 6) return;
  q.push(Math.random() < 0.5 ? -1 : Math.floor(Math.random() * G.buses.length));
}

function pickup(b, st) {
  const q = st.q;
  let picked = 0;
  for (let i = 0; i < q.length && b.load < CAPACITY;) {
    if (q[i] === -1 || q[i] === b.idx) { q.splice(i, 1); b.load++; picked++; } else i++;
  }
  if (b.ai && picked) b.dwell += 0.15 * picked;
  for (let i = 0; i < Math.min(picked, 4); i++) G.walkers.push({ kind: 'board', stop: st, bus: b, t: -i * 0.12, dur: 0.7, color: b.color });
}

function dirOfEdge(L, a, b) { return [L.px(b) - L.px(a), L.py(b) - L.py(a)]; }

function arrive(b) {
  const L = G.L, rt = b.route, n = b.to;
  const prevFrom = b.from;
  const endNode = b.heading === 1 ? rt.path[rt.path.length - 1] : rt.path[0];
  let atEnd = false;
  if (n === endNode) {
    for (let i = 0; i < Math.min(b.load, 7); i++) G.walkers.push({ kind: 'alight', n, bus: b, t: -i * 0.1, dur: 0.9, color: ['#fff', '#ffd9a8', '#a8d8ff', '#ffb3c1'][i % 4] });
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

// shared vehicle movement: keeps a gap behind the vehicle ahead and stops at red lights
function moveVeh(v, dt, onArrive) {
  let nt = v.t + v.speed * dt;
  for (const o of G.vehicles) {
    if (o !== v && o.from === v.from && o.to === v.to && o.t > v.t) nt = Math.min(nt, Math.max(v.t, o.t - 0.3));
  }
  const L = G.L;
  const axis = L.py(v.from) === L.py(v.to) ? 'h' : 'v';
  if (v.t <= 0.8 + 1e-6 && nt > 0.8 && G.light(v.to, axis) === 'r') nt = Math.max(v.t, 0.8);
  v.t = nt;
  if (v.t >= 1) { v.t -= 1; onArrive(v); }
}
function arriveCar(c) {
  const opts = G.L.neighborsOf(c.to).filter(o => o.n !== c.to && o.n !== c.from);
  const pick = opts.length ? opts[Math.floor(Math.random() * opts.length)].n : c.from;
  c.from = c.to; c.to = pick;
}

function update(dt) {
  const L = G.L;
  G.timeLeft -= dt;
  G.flash = Math.max(0, G.flash - dt);
  G.spawnT += dt;
  const interval = 1 / (L.cfg.spawn * G.buses.length);
  while (G.spawnT > interval) { G.spawnT -= interval; spawnPassenger(); }
  G.clock += dt;
  for (const w of G.walkers) w.t += dt / w.dur;
  G.walkers = G.walkers.filter(w => w.t < 1);
  for (const c of G.cars) moveVeh(c, dt, arriveCar);
  for (const b of G.buses) {
    if (b.dwell > 0) { b.dwell -= dt; continue; }
    if (!b.ai && b.queue) { b.queueT -= dt; if (b.queueT <= 0) b.queue = null; }
    const f = b.from, to = b.to, t0 = b.t;
    moveVeh(b, dt, v => { arrive(v); if (v.dwell > 0) v.t = 0; });
    const list = G.L.edgeStops.get(ekey(f, to));
    if (list) {
      const t1 = (b.from === f && b.to === to) ? b.t : 1;
      for (const st of list) {
        const ud = st.a === f ? st.u : 1 - st.u;
        if (ud > t0 && ud <= t1) pickup(b, st);
      }
    }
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

// ---------- rendering (see render.js) ----------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  if (!G) return;
  const touch = matchMedia('(pointer:coarse)').matches;
  MPTRender.resize(G, $('hud').offsetHeight + 20, touch ? 170 : 24, dpr);
}
addEventListener('resize', resize);
function draw() {
  if (!G) { MPTRender.clear(ctx, canvas); return; }
  MPTRender.draw(ctx, G);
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
    if (rt.forceAI) return; // 985 and 139 are driven by the computer
    const b = el('button', { className: 'busopt' },
      el('span', { className: 'badge', textContent: rt.num, style: { background: rt.color } }),
      el('span', { className: 'info', textContent: `${HUBS[L.inter.indexOf(rt.path[0])]} ⇄ ${HUBS[L.inter.indexOf(rt.path[rt.path.length - 1])]}.  stops. Deliver ${cfg.target} and beat the other buses in ${cfg.time}s` }));
    b.onclick = () => startGame(level, i);
    list.append(b);
  });
  const mine = L.routes.findIndex(rt => !rt.forceAI);
  if (list.children.length === 1 && mine >= 0) { startGame(level, mine); return; } // only 141 is playable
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
