/* Stick fight: a side-on fighting game played across the mapped surfaces of Wall Mapper.
   Lives on top of the mapper through window.__wm (geometry helpers, hooks, canvas sources).
   - World space is projector pixels, so the level wraps over every seam you mapped.
   - Sizes and speeds are real centimetres, using each surface's "grid square" size, so a fighter is the
     same height on every wall. Gravity is "down" on the projector image.
   - Surfaces have a game role: play area, scoreboard or not used. The scoreboard surface is drawn into a
     canvas source that the mapper maps onto it in perspective. Some things send a fighter up there
     (KOs, launch pads, a fully charged punch); they tumble across the scoreboard and come back with a
     fixed falling animation. */
(() => {
'use strict';
const W = window.__wm; if (!W) return;
const {sq2quad, inv3, toUV, uvToScr, shapeScr, ptInPoly, centroid, jac, inv2, validCell, polyDist} = W.geo;
const $ = s => document.querySelector(s);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- settings (stored in the mapper's layout as state.game) ---------- */
const DEF = {on:false, roles:{}, level:0, p2:'bot', bg:'black', target:3};
function cfg(){
  const st = W.state;
  if (!st.game || typeof st.game !== 'object') st.game = {};
  for (const k in DEF) if (st.game[k] === undefined) st.game[k] = k === 'roles' ? {} : DEF[k];
  return st.game;
}
const roleOf = s => cfg().roles[s.id] || 'play';

/* ---------- tuning, in cm and seconds ---------- */
const T = {
  size:0.72, height:25, halfW:3.6, grav:1500, run:150, accG:1400, accA:800, jump:390, jump2:350, maxFall:950,
  punchReach:12, punchR:7, light:10, heavyMax:34, chargeMax:0.8, skyV:-950,
  hp:100, inv:1.2, fallTime:0.9, skyTime:1.5, koTime:1.2, step:5, lw:1.7, headR:3.3, mid:11.5
};
const COLORS = ['#4cc9f0', '#ff4d6d', '#ffd166', '#7bf1a8'];
const LEVELS = [
  {name:'Warm up', plats:[
    {s:'main', a:.06, b:.30, h:.56}, {s:'main', a:.38, b:.62, h:.36}, {s:'main', a:.70, b:.94, h:.58},
    {s:'side', a:.12, b:.88, h:.50}, {s:'top', a:.25, b:.80, h:.62}]},
  {name:'Launch pads', plats:[
    {s:'main', a:.06, b:.28, h:.52}, {s:'main', a:.40, b:.58, h:.40, move:{dx:.22, dy:0, period:4.5}}, {s:'main', a:.74, b:.94, h:.52},
    {s:'side', a:.10, b:.90, h:.45}],
    pads:[{s:'main', a:.44, b:.54}, {s:'side', a:.35, b:.65}]},
  {name:'Spikes', plats:[
    {s:'main', a:.04, b:.24, h:.55}, {s:'main', a:.38, b:.62, h:.30}, {s:'main', a:.76, b:.96, h:.55},
    {s:'side', a:.20, b:.80, h:.55}, {s:'top', a:.30, b:.75, h:.65, move:{dx:0, dy:.12, period:3.5}}],
    spikes:[{s:'main', a:.28, b:.40}, {s:'main', a:.60, b:.72}], blocks:true}
];

/* ---------- world: surfaces, scales, region tests ---------- */
let world = null, levelKey = '';
const PW = () => W.state.outW, PH = () => W.state.outH;
function surfaceList(){
  const st = W.state, out = [];
  for (const s of st.surfaces) {
    const Hm = sq2quad(s.pts), Hi = inv3(Hm); if (!Hi) continue;
    const poly = shapeScr(s).map(p => [p[0]*st.outW, p[1]*st.outH]);
    let area = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i+1) % poly.length]; area += a[0]*b[1] - b[0]*a[1]; }
    out.push({s, Hm, Hi, poly, area:Math.abs(area / 2), cell:validCell(s.cell) ? s.cell : null, role:roleOf(s)});
  }
  return out;
}
// the part of a surface's own (u, v) square that is actually lit: inside its shape and inside the projector frame
function visBox(g){
  let u0 = 1, u1 = 0, v0 = 1, v1 = 0, n = 0;
  for (let i = 0; i <= 30; i++) for (let j = 0; j <= 30; j++) {
    const u = i / 30, v = j / 30;
    if (g.s.mask && !ptInPoly(g.s.mask, u, v)) continue;
    const p = uvToScr(g.Hm, u, v); if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) continue;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); n++;
  }
  return n > 3 ? {u0, u1, v0, v1} : {u0:0, u1:1, v0:0, v1:1};
}
// largest-ish rectangle of (u, v) that is lit everywhere: so scoreboard text never falls off a slanted edge
function innerBox(g){
  const vb = visBox(g), du = vb.u1 - vb.u0; let top = vb.v0, bot = vb.v1;
  const lit = (u, v) => { if (g.s.mask && !ptInPoly(g.s.mask, u, v)) return false; const p = uvToScr(g.Hm, u, v); return p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1; };
  const u0 = vb.u0 + du * 0.06, u1 = vb.u1 - du * 0.06;
  for (let i = 0; i <= 12; i++) {
    const u = lerp(u0, u1, i / 12); let lo = null, hi = null;
    for (let j = 0; j <= 60; j++) { const v = lerp(vb.v0, vb.v1, j / 60); if (lit(u, v)) { if (lo == null) lo = v; hi = v; } }
    if (lo != null) { top = Math.max(top, lo); bot = Math.min(bot, hi); }
  }
  return bot > top ? {u0, u1, v0:top, v1:bot} : vb;
}
function buildWorld(){
  const surfs = surfaceList();
  const play = surfs.filter(g => g.role === 'play'), score = surfs.find(g => g.role === 'score') || null;
  // px per cm for surfaces without a measured grid square (median of the measured ones), shared with the ball code
  const ks = surfs.filter(g => g.cell).map(g => { const c = centroid(g.poly), J = jac(g, c[0], c[1]); return Math.sqrt(Math.abs(J[0]*J[3] - J[1]*J[2])); }).sort((a, b) => a - b);
  W.ball.k0 = ks.length ? ks[ks.length >> 1] : PH() / 200;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of play) for (const p of g.poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(PW(), x1); y1 = Math.min(PH(), y1);
  world = {surfs, play, score, box:{x0, y0, x1, y1}};
  const bySize = [...play].sort((a, b) => b.area - a.area);
  world.named = {main:bySize[0], side:bySize[1] || bySize[0], top:bySize[2] || bySize[1] || bySize[0]};
  for (const g of play) g.vis = visBox(g);
}
function inPlay(x, y){
  if (!world) return false;
  const gap = W.state.ball ? W.state.ball.gap : 16; let near = 0;
  for (const g of world.play) {
    if (ptInPoly(g.poly, x, y)) return true;
    if (gap > 0 && polyDist(g.poly, x, y) <= gap && ++near >= 2) return true;
  }
  return false;
}
function surfAt(x, y){ if (!world) return null; for (let i = world.play.length - 1; i >= 0; i--) if (ptInPoly(world.play[i].poly, x, y)) return world.play[i]; return null; }
// px per cm along the projector's x and y at a point (from the surface's measured perspective)
function scale(x, y, prev){
  let g = surfAt(x, y) || prev || (world && world.named.main);
  if (!g) return {kx:1, ky:1, g:null};
  const Ji = inv2(jac(g, x, y));
  return {kx:1 / Math.hypot(Ji[0], Ji[2]), ky:1 / Math.hypot(Ji[1], Ji[3]), g};
}
function topAt(x){ const b = world.box; for (let y = b.y0; y < b.y1; y += 2) if (inPlay(x, y)) return y; return null; }
function floorBelow(x, y){ const b = world.box; let yy = y; while (yy < b.y1 + 2 && inPlay(x, yy + 2)) yy += 2; return yy; }

/* ---------- level geometry, resolved onto the current mapping ---------- */
let level = null;
function uvPx(g, u, v){ const p = uvToScr(g.Hm, u, v); return [p[0]*PW(), p[1]*PH()]; }
function lvlPt(spec, frac, h){
  const g = world.named[spec.s] || world.named.main, b = g.vis;
  return uvPx(g, lerp(b.u0, b.u1, frac), lerp(b.v0, b.v1, h));
}
// keep the longest stretch of a segment that sits inside the play area
function clipSeg(a, b){
  const N = 32; let best = null, cur = null;
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
    if (inPlay(p[0], p[1] - 3)) { if (!cur) cur = [t, t]; else cur[1] = t; if (!best || cur[1] - cur[0] > best[1] - best[0]) best = cur.slice(); }
    else cur = null;
  }
  if (!best || best[1] - best[0] < 0.15) return null;
  return [[lerp(a[0], b[0], best[0]), lerp(a[1], b[1], best[0])], [lerp(a[0], b[0], best[1]), lerp(a[1], b[1], best[1])]];
}
function floorStrip(spec){ // points along the floor under a stretch of a surface
  const pts = [];
  for (let i = 0; i <= 10; i++) { const p = lvlPt(spec, lerp(spec.a, spec.b, i / 10), .5); if (!inPlay(p[0], p[1])) continue; pts.push([p[0], floorBelow(p[0], p[1])]); }
  return pts.length >= 2 ? pts : null;
}
function buildLevel(){
  const L = LEVELS[cfg().level % LEVELS.length];
  level = {def:L, plats:[], spikes:[], pads:[], blocks:!!L.blocks};
  for (const p of L.plats) {
    const a = lvlPt(p, p.a, p.h), b = lvlPt(p, p.b, p.h), seg = clipSeg(a, b); if (!seg) continue;
    const pl = {a:seg[0], b:seg[1], base:[seg[0], seg[1]], move:null, dx:0, dy:0};
    if (p.move) {
      const g = world.named[p.s] || world.named.main, vb = g.vis;
      const m = (q, frac, h) => uvPx(g, lerp(vb.u0, vb.u1, frac), lerp(vb.v0, vb.v1, h));
      // offset in px between the platform's centre and where it travels to
      const c0 = m(0, (p.a + p.b) / 2, p.h), c1 = m(0, (p.a + p.b) / 2 + p.move.dx, p.h + p.move.dy);
      pl.move = {off:[c1[0] - c0[0], c1[1] - c0[1]], period:p.move.period};
    }
    level.plats.push(pl);
  }
  for (const s of L.spikes || []) { const pts = floorStrip(s); if (pts) level.spikes.push(pts); }
  for (const s of L.pads || []) { const pts = floorStrip(s); if (pts) level.pads.push(pts); }
}
function platY(pl, x, pad){
  const [a, b] = [pl.a, pl.b], lo = Math.min(a[0], b[0]) - pad, hi = Math.max(a[0], b[0]) + pad;
  if (x < lo || x > hi || a[0] === b[0]) return null;
  return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]), 0, 1));
}
function stripAt(pts, x){ // floor height of a spike / pad strip at x, or null if x isn't over it
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i+1]; if (x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0])) return lerp(a[1], b[1], (x - a[0]) / ((b[0] - a[0]) || 1)); }
  return null;
}

/* ---------- fighters ---------- */
const players = [];
function mkFighter(i){ return {i, color:COLORS[i % 4], x:0, y:0, vx:0, vy:0, face:i % 2 ? -1 : 1, ground:false, plat:null, jumps:1, hp:T.hp,
  score:0, wins:0, st:'fall', t:0, punch:-1, heavy:0, charge:-1, hurt:0, inv:0, phase:0, rag:null, sky:null, fall:null, drop:0, last:null, sc:null,
  key:{}, ctl:{}, prev:{}, bot:{cd:0, hold:0, jumpCd:0}}; }
function ensurePlayers(n){ while (players.length < n) { const f = mkFighter(players.length); players.push(f); respawn(f, true); } while (players.length > n) players.pop(); }
function spawnX(f){
  const main = world.named.main; if (!main) return PW() / 2;
  const fr = [.25, .75, .45, .6][f.i % 4];
  return lvlPt({s:'main'}, fr, .1)[0];
}
function respawn(f, quiet){
  f.hp = T.hp; f.vx = f.vy = 0; f.rag = null; f.charge = -1; f.punch = -1; f.hurt = 0;
  if (!world) { f.st = 'wait'; return; }
  startFall(f, spawnX(f), quiet ? 0 : 0.2);
}
// fixed falling animation: from the top of the play area down onto whatever is below, spinning, then control returns
function startFall(f, x, delay){
  x = clamp(x, world.box.x0 + 20, world.box.x1 - 20);
  let top = topAt(x); if (top == null) { x = spawnX(f); top = topAt(x) ?? world.box.y0; }
  let land = floorBelow(x, top + 4), plat = null;
  for (const pl of level.plats) { const py = platY(pl, x, 0); if (py != null && py > top + 30 && py < land) { land = py; plat = pl; } }
  f.st = 'fall'; f.fall = {x, top, land, plat, t:-(delay || 0), spin:(Math.random() < .5 ? -1 : 1)};
  f.x = x; f.y = top;
}
function sendSky(f, why){
  if (f.st === 'sky') return;
  const s = world.score;
  if (!s) { // no scoreboard surface: just drop back in
    if (why === 'ko') respawn(f); else startFall(f, f.x, 0.3);
    return;
  }
  const q = toUV(s.Hi, f.x / PW(), f.y / PH()), u = q ? clamp(q[0], 0.05, 0.95) : 0.5;
  f.st = 'sky'; f.sky = {t:0, u, ko:why === 'ko', spin:(f.vx >= 0 ? 1 : -1) * (2 + Math.random()), x:f.x};
  burst(f.x, f.y, f.color, 14);
}

/* ---------- input: keyboard + gamepads ---------- */
const KEYMAP = [
  {left:['a'], right:['d'], up:['w'], down:['s'], hit:['c', ' ', 'v']},
  {left:['arrowleft'], right:['arrowright'], up:['arrowup'], down:['arrowdown'], hit:['/', '.', 'enter', '0', 'm']}
];
const held = new Set();
function gameKey(k){ for (const m of KEYMAP) for (const a in m) if (m[a].includes(k)) return true; return false; }
W.hooks.key = e => {
  const g = cfg(); if (!g.on) return false;
  const k = e.key.toLowerCase();
  if (k === 'escape') { setOn(false); return true; }
  if (!gameKey(k)) return false;
  e.preventDefault(); held.add(k); return true;
};
W.hooks.keyup = e => { held.delete(e.key.toLowerCase()); };
W.hooks.blur = () => held.clear();
function readInput(){
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : [];
  const g = cfg(), n = Math.max(2, Math.min(4, pads.length));
  ensurePlayers(n);
  players.forEach((f, i) => {
    const c = {left:false, right:false, up:false, down:false, hit:false};
    const m = KEYMAP[i];
    if (m) for (const a in m) c[a] = m[a].some(k => held.has(k));
    const p = pads[i];
    if (p) {
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0, b = j => !!(p.buttons[j] && p.buttons[j].pressed);
      c.left ||= ax < -0.35 || b(14); c.right ||= ax > 0.35 || b(15); c.down ||= ay > 0.6 || b(13);
      c.up ||= b(0) || b(12); c.hit ||= b(2) || b(1) || b(5) || b(7);
    }
    f.isBot = i === 1 && g.p2 === 'bot' && !p;
    if (f.isBot) botInput(f, c);
    f.prev = f.ctl; f.ctl = c;
  });
}
function botInput(f, c){
  const b = f.bot, dt = lastDt;
  b.cd -= dt; b.jumpCd -= dt;
  if (f.st !== 'play') { b.hold = 0; return; }
  const foes = players.filter(o => o !== f && o.st === 'play');
  if (!foes.length) return;
  const o = foes.reduce((a, q) => Math.abs(q.x - f.x) < Math.abs(a.x - f.x) ? q : a);
  const sc = f.sc || {kx:1, ky:1};
  const dx = (o.x - f.x) / sc.kx, dy = (o.y - f.y) / sc.ky;
  const want = Math.abs(dx) > 13 ? Math.sign(dx) : Math.abs(dx) < 5 ? -Math.sign(dx || 1) : 0;
  if (want < 0) c.left = true; else if (want > 0) c.right = true;
  if (!want || Math.abs(dx) < 14) f.face = Math.sign(dx) || f.face;
  // hop over spikes and away from falling blocks, chase upwards, jump when stuck
  const ahead = f.x + Math.sign(want || f.face) * 20 * sc.kx;
  const danger = level.spikes.some(pts => stripAt(pts, ahead) != null) || blocks.some(k => k.st === 'warn' && Math.abs(k.x - f.x) < 18 * sc.kx);
  if (b.jumpCd <= 0 && ((dy < -25 && Math.abs(dx) < 60) || danger || (want && Math.abs(f.vx) < 20 && f.ground))) { c.up = true; b.jumpCd = 0.45 + Math.random() * 0.4; }
  if (dy > 30 && f.plat && Math.abs(dx) < 40) c.down = true;
  // punches: mostly quick, sometimes a held heavy one
  if (b.hold > 0) { b.hold -= dt; c.hit = b.hold > 0; return; }
  if (Math.abs(dx) < 17 && Math.abs(dy) < 14 && b.cd <= 0) {
    if (Math.random() < 0.25) b.hold = 0.35 + Math.random() * 0.5; else b.hold = 0.05;
    b.cd = 0.35 + Math.random() * 0.5; c.hit = true;
  }
}

/* ---------- simulation ---------- */
let lastT = 0, lastDt = 0, clock = 0, hitStop = 0, banner = null, blocks = [], blockT = 2, parts = [];
function edge(f, a){ return f.ctl[a] && !f.prev[a]; }
function bodyBlocked(x, y, sc){
  for (const hy of [2.5, 12, 22]) for (const sx of [-T.halfW, T.halfW]) if (!inPlay(x + sx*sc.kx, y - hy*sc.ky)) return true;
  return false;
}
function feetBlocked(x, y, sc){ for (const sx of [-3, 0, 3]) if (!inPlay(x + sx*sc.kx, y)) return true; return false; }
function headBlocked(x, y, sc){ for (const sx of [-2, 2]) if (!inPlay(x + sx*sc.kx, y - T.height*sc.ky)) return true; return false; }
function stepPlay(f, dt){
  const sc = f.sc = scale(f.x, f.y, f.sc && f.sc.g);
  const c = f.ctl, stun = f.hurt > 0;
  f.hurt = Math.max(0, f.hurt - dt); f.inv = Math.max(0, f.inv - dt); f.drop = Math.max(0, f.drop - dt);
  // run
  const dir = (c.right ? 1 : 0) - (c.left ? 1 : 0);
  if (!stun) {
    const acc = f.ground ? T.accG : T.accA, tv = dir * T.run * (f.charge >= 0 ? 0.45 : 1);
    f.vx += clamp(tv - f.vx, -acc*dt, acc*dt);
    if (dir && f.punch < 0) f.face = dir;
  } else f.vx *= Math.exp(-2 * dt);
  // jump / double jump / drop through
  if (!stun && edge(f, 'up')) {
    if (f.ground) { f.vy = -T.jump; f.ground = false; f.plat = null; f.jumps = 1; puff(f, sc); }
    else if (f.jumps > 0) { f.vy = -T.jump2; f.jumps--; puff(f, sc); }
  }
  if (!stun && c.down && f.ground && f.plat) { f.drop = 0.25; f.ground = false; f.plat = null; f.y += 2; }
  // punch: tap for a jab, hold to charge a heavy one
  if (!stun) {
    if (c.hit && f.charge < 0 && f.punch < 0) f.charge = 0;
    if (f.charge >= 0) { f.charge += dt; if (!c.hit) { f.heavy = clamp((f.charge - 0.18) / (T.chargeMax - 0.18), 0, 1); f.charge = -1; f.punch = 0; f.hitDone = false; } }
  } else f.charge = -1;
  if (f.punch >= 0) { f.punch += dt; if (f.punch > 0.06 && f.punch < 0.17 && !f.hitDone) tryHit(f, sc); if (f.punch > 0.3) f.punch = -1; }
  // gravity
  f.vy = Math.min(T.maxFall, f.vy + T.grav * dt);
  // ride moving platforms
  if (f.ground && f.plat) { f.x += f.plat.dx; f.y += f.plat.dy; }
  // integrate in small steps so nothing tunnels
  const n = clamp(Math.ceil(Math.max(Math.abs(f.vx*sc.kx), Math.abs(f.vy*sc.ky)) * dt / 3), 1, 30);
  for (let i = 0; i < n; i++) { moveX(f, dt / n, sc); moveY(f, dt / n, sc); if (f.st !== 'play') return; }
  // stay grounded on gentle slopes, otherwise start falling
  if (f.ground) {
    if (f.plat) { const py = platY(f.plat, f.x, 4*sc.kx); if (py == null) { f.ground = false; f.plat = null; } else f.y = py; }
    else if (!feetBlocked(f.x, f.y + 2, sc)) {
      let snapped = false;
      for (let d = 2; d <= T.step*sc.ky; d += 2) if (feetBlocked(f.x, f.y + d + 2, sc)) { f.y += d; snapped = true; break; }
      if (!snapped) f.ground = false;
    }
  }
  if (!f.ground) f.plat = null;
  if (f.ground && Math.abs(f.vx) > 5) f.phase += Math.abs(f.vx) * dt / 9;
  hazards(f, sc);
}
function moveX(f, h, sc){
  const nx = f.x + f.vx * sc.kx * h;
  if (!bodyBlocked(nx, f.y, sc)) { f.x = nx; return; }
  for (let up = 2; up <= T.step * sc.ky; up += 2) if (!bodyBlocked(nx, f.y - up, sc)) { f.x = nx; f.y -= up; return; } // step up slopes
  f.vx = f.hurt > 0 ? -f.vx * 0.4 : 0;
}
function moveY(f, h, sc){
  const ny = f.y + f.vy * sc.ky * h;
  if (f.vy > 0) {
    if (f.drop <= 0) for (const pl of level.plats) {
      const py = platY(pl, f.x, 4*sc.kx);
      if (py != null && f.y <= py + 1.5 && ny >= py) { f.y = py; land(f, pl); return; }
    }
    if (feetBlocked(f.x, ny, sc)) { let y = f.y; while (y + 1 < ny && !feetBlocked(f.x, y + 1, sc)) y += 1; f.y = y; land(f, null); return; }
    f.y = ny; f.ground = false;
  } else if (f.vy < 0) {
    if (headBlocked(f.x, ny, sc)) {
      // hit the ceiling fast enough and you go through to the scoreboard
      if (f.vy < T.skyV) return sendSky(f, 'launch');
      f.vy = 0; return;
    }
    f.y = ny;
  }
}
function land(f, pl){ if (f.vy > 500) puff(f, f.sc); f.vy = 0; f.ground = true; f.plat = pl; f.jumps = 1; }
function tryHit(f, sc){
  const hx = f.x + f.face * T.punchReach * sc.kx, hy = f.y - 16 * sc.ky;
  for (const o of players) {
    if (o === f || o.st !== 'play' || o.inv > 0) continue;
    // in cm, relative to the puncher's chest: along = how far in front, up = height difference of the bodies' middles
    const along = (o.x - f.x) / sc.kx * f.face, up = (o.y - f.y) / sc.ky;
    if (along < -3 || along > T.punchReach + T.punchR || Math.abs(up) > 16) continue;
    f.hitDone = true;
    const h = f.heavy, dmg = Math.round(lerp(T.light, T.heavyMax, h));
    o.hp -= dmg; o.last = f; o.hurt = 0.22 + 0.35 * h;
    o.vx = f.face * lerp(240, 900, h); o.vy = -lerp(180, 1100, h); o.ground = false; o.plat = null;
    hitStop = 0.05 + 0.08 * h;
    burst(hx, hy, h > 0.5 ? '#ffffff' : f.color, 6 + 14 * h);
    if (o.hp <= 0) ko(o);
    break;
  }
}
function hazards(f, sc){
  if (f.inv > 0) return;
  for (const pts of level.spikes) {
    const y = stripAt(pts, f.x); if (y == null) continue;
    if (f.y >= y - 5 * sc.ky) { f.hp -= 34; f.vy = -560; f.vx = -f.face * 120; f.hurt = 0.35; f.ground = false; f.plat = null; f.inv = 0.6; burst(f.x, f.y, '#ff3355', 10); if (f.hp <= 0) ko(f); return; }
  }
  for (const pts of level.pads) {
    const y = stripAt(pts, f.x); if (y == null) continue;
    if (f.ground && !f.plat && f.y >= y - 3 * sc.ky) { f.vy = -1700; f.ground = false; burst(f.x, f.y, '#ffd166', 12); return; }
  }
}
function ko(f){
  const killer = f.last && f.last !== f ? f.last : players.find(o => o !== f);
  if (killer) killer.score++;
  f.st = 'ko'; f.t = 0; f.rag = ragdoll(f); burst(f.x, f.y - 16 * (f.sc ? f.sc.ky : 1), f.color, 18);
  const g = cfg();
  if (killer && killer.score >= g.target && !banner) {
    killer.wins++;
    banner = {text:`P${killer.i + 1} wins ${LEVELS[g.level % LEVELS.length].name}!`, color:killer.color, t:3.2, next:true};
  }
}
/* ragdoll: verlet points from the current pose, flung by the last hit */
function ragdoll(f){
  const sc = f.sc || scale(f.x, f.y), J = joints(f);
  const pts = {}; for (const k in J) { const p = [f.x + J[k][0]*sc.kx, f.y + J[k][1]*sc.ky]; pts[k] = {p, o:[p[0] - f.vx*sc.kx/60, p[1] - f.vy*sc.ky/60]}; }
  const L = (a, b) => Math.hypot(pts[a].p[0] - pts[b].p[0], pts[a].p[1] - pts[b].p[1]);
  const sticks = [['head','neck'],['neck','hip'],['neck','elbL'],['elbL','handL'],['neck','elbR'],['elbR','handR'],['hip','kneeL'],['kneeL','footL'],['hip','kneeR'],['kneeR','footR']].map(([a, b]) => [a, b, L(a, b)]);
  return {pts, sticks, ky:sc.ky};
}
function stepRag(f, dt){
  const r = f.rag; if (!r) return;
  const g = T.grav * r.ky * dt * dt;
  for (const k in r.pts) {
    const q = r.pts[k], vx = (q.p[0] - q.o[0]) * 0.99, vy = (q.p[1] - q.o[1]) * 0.99 + g;
    q.o = q.p.slice(); const n = [q.p[0] + vx, q.p[1] + vy];
    if (inPlay(n[0], n[1])) q.p = n;
    else if (inPlay(n[0], q.p[1])) { q.p = [n[0], q.p[1]]; q.o[1] = q.p[1] + vy * 0.35; q.o[0] = q.p[0] - vx * 0.7; }
    else if (inPlay(q.p[0], n[1])) { q.p = [q.p[0], n[1]]; q.o[0] = q.p[0] + vx * 0.35; }
    else { q.o = [q.p[0] + vx * 0.3, q.p[1] + vy * 0.3]; }
  }
  for (let it = 0; it < 4; it++) for (const [a, b, len] of r.sticks) {
    const A = r.pts[a].p, B = r.pts[b].p, dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy) || 1, k = (d - len) / d / 2;
    const nA = [A[0] + dx*k, A[1] + dy*k], nB = [B[0] - dx*k, B[1] - dy*k];
    if (inPlay(nA[0], nA[1])) r.pts[a].p = nA;
    if (inPlay(nB[0], nB[1])) r.pts[b].p = nB;
  }
}
/* falling blocks (Spikes level) */
function stepBlocks(dt){
  if (!level.blocks) { blocks = []; return; }
  blockT -= dt;
  if (blockT <= 0) {
    blockT = 1.8 + Math.random() * 1.6;
    const m = world.named.main, x = lvlPt({s:'main'}, 0.06 + Math.random() * 0.88, 0)[0], top = topAt(x);
    if (top != null && m) blocks.push({x, y:top, vy:0, st:'warn', t:0.9});
  }
  for (const k of blocks) {
    const sc = scale(k.x, k.y);
    if (k.st === 'warn') { k.t -= dt; if (k.t <= 0) k.st = 'fall'; continue; }
    k.vy = Math.min(900, k.vy + T.grav * dt); const ny = k.y + k.vy * sc.ky * dt;
    if (!inPlay(k.x, ny + 6 * sc.ky)) { k.st = 'dead'; burst(k.x, k.y, '#ffffff', 10); continue; }
    k.y = ny;
    for (const f of players) {
      if (f.st !== 'play' || f.inv > 0) continue;
      if (Math.abs(f.x - k.x) < 8 * sc.kx && k.y > f.y - T.height * sc.ky && k.y < f.y + 2) {
        f.hp -= 22; f.hurt = 0.4; f.vx = Math.sign(f.x - k.x || 1) * 300; f.vy = 120; f.last = null; f.inv = 0.5;
        k.st = 'dead'; burst(k.x, k.y, '#ffffff', 12); if (f.hp <= 0) ko(f);
      }
    }
  }
  blocks = blocks.filter(k => k.st !== 'dead');
}
/* particles */
function burst(x, y, color, n){ for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = 60 + Math.random() * 260; parts.push({x, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v - 80, t:0.35 + Math.random()*0.35, color}); } }
function puff(f, sc){ for (let i = 0; i < 6; i++) parts.push({x:f.x + (Math.random() - .5) * 10 * (sc ? sc.kx : 1), y:f.y, vx:(Math.random() - .5) * 140, vy:-Math.random() * 60, t:0.3, color:'rgba(255,255,255,.7)'}); }
function stepParts(dt){
  for (const p of parts) { const sc = scale(p.x, p.y); p.vy += 600 * dt; p.x += p.vx * sc.kx * dt; p.y += p.vy * sc.ky * dt; p.t -= dt; }
  parts = parts.filter(p => p.t > 0); if (parts.length > 400) parts.splice(0, parts.length - 400);
}
function stepFighter(f, dt){
  if (f.st === 'wait') { if (world) respawn(f, true); return; }
  if (f.st === 'play') return stepPlay(f, dt);
  if (f.st === 'ko') { f.t += dt; stepRag(f, dt); if (f.t > T.koTime) { f.rag = null; f.x = clamp(f.x, world.box.x0, world.box.x1); sendSky(f, 'ko'); } return; }
  if (f.st === 'sky') { f.sky.t += dt; if (f.sky.t >= T.skyTime) { if (f.sky.ko) { f.hp = T.hp; startFall(f, spawnX(f), 0); } else startFall(f, f.sky.x, 0); } return; }
  if (f.st === 'fall') {
    const F = f.fall; F.t += dt; if (F.t < 0) return;
    const u = clamp(F.t / T.fallTime, 0, 1);
    f.x = F.x; f.y = lerp(F.top, F.land, u * u);
    if (u >= 1) { f.st = 'play'; f.ground = true; f.plat = F.plat; f.vx = f.vy = 0; f.inv = T.inv; f.jumps = 1; puff(f, scale(f.x, f.y)); }
  }
}
function step(){
  const now = performance.now(), dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now; lastDt = dt;
  const g = cfg(); if (!g.on) return;
  buildWorld();
  if (!world.play.length) return;
  const key = JSON.stringify([W.state.outW, W.state.outH, g.level, g.roles, W.state.surfaces.map(s => [s.pts, s.mask, s.cell])]);
  if (key !== levelKey) { levelKey = key; buildLevel(); blocks = []; players.forEach(f => respawn(f, true)); }
  readInput();
  if (hitStop > 0) { hitStop -= dt; drawScore(dt); return; }
  clock += dt;
  for (const pl of level.plats) {
    if (!pl.move) continue;
    const s = 0.5 - 0.5 * Math.cos(clock / pl.move.period * TAU), ox = pl.move.off[0] * s, oy = pl.move.off[1] * s;
    const na = [pl.base[0][0] + ox, pl.base[0][1] + oy], nb = [pl.base[1][0] + ox, pl.base[1][1] + oy];
    pl.dx = na[0] - pl.a[0]; pl.dy = na[1] - pl.a[1]; pl.a = na; pl.b = nb;
  }
  for (const f of players) stepFighter(f, dt);
  stepBlocks(dt); stepParts(dt);
  if (banner) {
    banner.t -= dt;
    if (banner.t <= 0) {
      if (banner.next) { g.level = (g.level + 1) % LEVELS.length; players.forEach(f => { f.score = 0; }); W.save(); syncUI(); }
      banner = null;
    }
  }
  drawScore(dt);
}

/* ---------- drawing ---------- */
// joints of the stick figure in cm, relative to the feet (y up is negative), already mirrored for facing
function joints(f){
  const air = !f.ground && f.st === 'play', run = f.ground && Math.abs(f.vx) > 20, ph = f.phase, face = f.face;
  const charging = f.charge >= 0, ch = charging ? clamp(f.charge / T.chargeMax, 0, 1) : 0;
  const crouch = charging ? 3 * ch : 0, bob = run ? Math.abs(Math.sin(ph)) * 1.2 : Math.sin(clock * 3 + f.i) * 0.4;
  const lean = f.hurt > 0 ? -5 : run ? 3 : 0;
  const hip = [0, -15 + crouch - bob], neck = [lean * 0.6, -27 + crouch - bob], head = [lean * 0.8, -31.5 + crouch - bob];
  const leg = (s) => {
    let a1, a2;
    if (air) { a1 = s * 0.35 + 0.25; a2 = -0.9; }
    else if (run) { const q = Math.sin(ph + (s > 0 ? 0 : Math.PI)); a1 = q * 0.7; a2 = -Math.max(0, -Math.cos(ph + (s > 0 ? 0 : Math.PI))) * 1.1; }
    else { a1 = s * 0.14 + (charging ? s * 0.15 : 0); a2 = charging ? -0.3 : 0; }
    const knee = [hip[0] + Math.sin(a1) * 8, hip[1] + Math.cos(a1) * 8];
    const foot = [knee[0] + Math.sin(a1 + a2) * 8, knee[1] + Math.cos(a1 + a2) * 8];
    return [knee, foot];
  };
  const sh = [neck[0], neck[1] + 1.5];
  const arm = (front) => {
    const p = f.punch >= 0 ? clamp(Math.sin(clamp(f.punch / 0.17, 0, 1) * Math.PI), 0, 1) : 0;
    if (front && p > 0) return [[sh[0] + 6, sh[1] + 1], [sh[0] + 6 + 8 * p, sh[1] + 0.5]];
    if (front && charging) return [[sh[0] - 5, sh[1] + 3], [sh[0] - 2 - 4 * ch, sh[1] - 1]];
    if (f.hurt > 0) { const w = Math.sin(clock * 25 + (front ? 0 : 2)); return [[sh[0] - 4, sh[1] - 4 + w], [sh[0] - 7, sh[1] - 9 + w * 2]]; }
    if (air) return [[sh[0] + (front ? 5 : -5), sh[1] - 3], [sh[0] + (front ? 9 : -9), sh[1] - 6]];
    if (run) { const q = Math.sin(ph + (front ? Math.PI : 0)); return [[sh[0] + q * 4, sh[1] + 6], [sh[0] + q * 8 + 2, sh[1] + 10]]; }
    return front ? [[sh[0] + 4, sh[1] + 5], [sh[0] + 7, sh[1] + 1]] : [[sh[0] - 3, sh[1] + 6], [sh[0] + 1, sh[1] + 9]]; // guard up
  };
  const [kneeL, footL] = leg(1), [kneeR, footR] = leg(-1), [elbR, handR] = arm(true), [elbL, handL] = arm(false);
  const J = {head, neck, hip, kneeL, footL, kneeR, footR, elbR, handR, elbL, handL};
  for (const k in J) J[k] = [J[k][0] * face * T.size, J[k][1] * T.size];
  return J;
}
const BONES = [['neck','hip'],['hip','kneeL'],['kneeL','footL'],['hip','kneeR'],['kneeR','footR'],['neck','elbL'],['elbL','handL'],['neck','elbR'],['elbR','handR']];
function strokeFigure(ctx, P, color, lw, headR, glow){
  ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.shadowColor = color; ctx.shadowBlur = glow;
  ctx.beginPath(); for (const [a, b] of BONES) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); } ctx.stroke();
  ctx.beginPath(); ctx.arc(P.head[0], P.head[1], headR, 0, TAU); ctx.stroke();
  ctx.shadowBlur = 0;
}
function drawFighter(ctx, f){
  if (f.st === 'sky' || f.st === 'wait' || (f.st === 'fall' && f.fall.t < 0)) return;
  const sc = scale(f.x, f.y, f.sc && f.sc.g), k = (sc.kx + sc.ky) / 2;
  if (f.st === 'ko' && f.rag) {
    const P = {}; for (const n in f.rag.pts) P[n] = f.rag.pts[n].p;
    ctx.globalAlpha = clamp(1.4 - f.t / T.koTime, 0, 1); strokeFigure(ctx, P, f.color, T.lw * k, T.headR * k, 6 * k); ctx.globalAlpha = 1; return;
  }
  const J = joints(f), P = {};
  let rot = 0;
  if (f.st === 'fall') { const u = clamp(f.fall.t / T.fallTime, 0, 1); rot = f.fall.spin * (1 - u) * (1 - u) * TAU * 1.25; }
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const n in J) { let [x, y] = J[n]; if (rot) { const yy = y + T.mid; [x, y] = [x * c - yy * s, x * s + yy * c - T.mid]; } P[n] = [f.x + x * sc.kx, f.y + y * sc.ky]; }
  if (f.inv > 0 && f.st === 'play' && Math.floor(f.inv * 12) % 2) ctx.globalAlpha = 0.35;
  const charge = f.charge >= 0 ? clamp(f.charge / T.chargeMax, 0, 1) : 0;
  strokeFigure(ctx, P, f.hurt > 0 && Math.floor(clock * 30) % 2 ? '#ffffff' : f.color, T.lw * k, T.headR * k, (5 + 14 * charge) * k);
  if (charge > 0.2) { ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.6 * charge})`; ctx.beginPath(); ctx.arc(P.handR[0], P.handR[1], (1.2 + 2 * charge) * k, 0, TAU); ctx.fill(); }
  ctx.globalAlpha = 1;
  // health bar over the head
  if (f.st === 'play') {
    const w = 12 * sc.kx, h = 1.3 * sc.ky, x = f.x - w / 2, y = f.y - 30 * sc.ky;
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = f.color; ctx.fillRect(x, y, w * clamp(f.hp / T.hp, 0, 1), h);
  }
}
function drawLevel(ctx){
  for (const pl of level.plats) {
    const sc = scale((pl.a[0] + pl.b[0]) / 2, (pl.a[1] + pl.b[1]) / 2), k = (sc.kx + sc.ky) / 2;
    ctx.lineCap = 'round'; ctx.strokeStyle = pl.move ? '#7ee8fa' : '#e9ecf5'; ctx.lineWidth = 2.4 * k;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 8 * k;
    ctx.beginPath(); ctx.moveTo(pl.a[0], pl.a[1]); ctx.lineTo(pl.b[0], pl.b[1]); ctx.stroke(); ctx.shadowBlur = 0;
  }
  for (const pts of level.spikes) {
    ctx.fillStyle = '#ff3355'; ctx.shadowColor = '#ff3355';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i+1], sc = scale(a[0], a[1]), n = Math.max(1, Math.round(Math.abs(b[0] - a[0]) / (3.5 * sc.kx)));
      ctx.shadowBlur = 6 * sc.ky; ctx.beginPath();
      for (let j = 0; j < n; j++) {
        const t0 = j / n, t1 = (j + 1) / n, tm = (t0 + t1) / 2;
        const p0 = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)], p1 = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)], pm = [lerp(a[0], b[0], tm), lerp(a[1], b[1], tm) - 5 * sc.ky];
        ctx.moveTo(p0[0], p0[1]); ctx.lineTo(pm[0], pm[1]); ctx.lineTo(p1[0], p1[1]);
      }
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }
  for (const pts of level.pads) {
    const a = pts[0], b = pts[pts.length - 1], sc = scale(a[0], a[1]), k = (sc.kx + sc.ky) / 2;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2 * k; ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 8 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a[0], a[1] - 1.5 * sc.ky); ctx.lineTo(b[0], b[1] - 1.5 * sc.ky); ctx.stroke();
    // chevrons rising off the pad
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    for (let i = 0; i < 3; i++) {
      const t = (clock * 1.5 + i / 3) % 1, y = my - (4 + 22 * t) * sc.ky, w = 6 * sc.kx;
      ctx.globalAlpha = 1 - t; ctx.beginPath(); ctx.moveTo(mx - w, y + 3 * sc.ky); ctx.lineTo(mx, y); ctx.lineTo(mx + w, y + 3 * sc.ky); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }
  for (const b of blocks) {
    const sc = scale(b.x, b.y);
    if (b.st === 'warn') {
      if (Math.floor(b.t * 8) % 2) continue;
      ctx.strokeStyle = '#ff3355'; ctx.lineWidth = 1.5 * sc.kx; ctx.setLineDash([4 * sc.ky, 4 * sc.ky]);
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, floorBelow(b.x, b.y)); ctx.stroke(); ctx.setLineDash([]);
      continue;
    }
    const w = 8 * sc.kx, h = 8 * sc.ky;
    ctx.fillStyle = '#f2f4ff'; ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 8 * sc.kx; ctx.fillRect(b.x - w / 2, b.y - h, w, h); ctx.shadowBlur = 0;
  }
}
function draw(ctx, Wc, Hc){
  const g = cfg(); if (!g.on || !world || !level) return;
  ctx.save(); ctx.scale(Wc / PW(), Hc / PH());
  drawLevel(ctx);
  for (const f of players) drawFighter(ctx, f);
  for (const p of parts) { const sc = scale(p.x, p.y); ctx.globalAlpha = clamp(p.t * 2.5, 0, 1); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 0.9 * sc.kx, 0, TAU); ctx.fill(); }
  ctx.globalAlpha = 1;
  // falling-in hint while someone is in the sky
  for (const f of players) if (f.st === 'fall' && f.fall.t < 0) { const sc = scale(f.fall.x, f.fall.top); ctx.fillStyle = f.color; ctx.globalAlpha = 0.5 + 0.5 * Math.sin(clock * 20); ctx.beginPath(); ctx.arc(f.fall.x, f.fall.top + 3 * sc.ky, 2 * sc.kx, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.restore();
}

/* ---------- scoreboard: a canvas mapped onto the scoreboard surface ---------- */
const sbCan = document.createElement('canvas'), sbCtx = sbCan.getContext('2d');
let sbSrc = null, sbT = 0;
function drawScore(dt){
  if (!world || !world.score) return;
  sbT += dt; if (sbT < 1 / 30) return; sbT = 0;
  const s = world.score, cell = s.cell || [18, 16], pxcm = 7;
  const Wc = Math.round(8 * cell[0] * pxcm), Hc = Math.round(8 * cell[1] * pxcm);
  if (sbCan.width !== Wc || sbCan.height !== Hc) { sbCan.width = Wc; sbCan.height = Hc; }
  if (!sbSrc) sbSrc = W.addCanvasSource('Stick fight scoreboard', sbCan);
  const b = innerBox(s);
  const X0 = b.u0 * Wc, X1 = b.u1 * Wc, Y0 = b.v0 * Hc, Y1 = b.v1 * Hc, w = X1 - X0, h = Y1 - Y0, cx = (X0 + X1) / 2;
  const c = sbCtx; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, Wc, Hc);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const g = cfg(), L = LEVELS[g.level % LEVELS.length], fs = Math.min(h * 0.42, w / (players.length * 2.6));
  // scores
  const n = players.length;
  players.forEach((f, i) => {
    const x = X0 + w * (i + 0.5) / n;
    c.fillStyle = f.color; c.shadowColor = f.color; c.shadowBlur = fs * 0.25;
    c.font = `900 ${fs}px Inter, -apple-system, system-ui, sans-serif`; c.fillText(String(f.score), x, Y0 + h * 0.5);
    c.shadowBlur = 0; c.font = `600 ${fs * 0.22}px Inter, -apple-system, system-ui, sans-serif`;
    c.fillText(`P${i + 1}${f.isBot ? ' · bot' : ''}${f.wins ? '  ★' + f.wins : ''}`, x, Y0 + h * 0.2);
    const bw = w / n * 0.55, bh = fs * 0.07; c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(x - bw / 2, Y0 + h * 0.78, bw, bh);
    c.fillStyle = f.color; c.fillRect(x - bw / 2, Y0 + h * 0.78, bw * clamp(f.hp / T.hp, 0, 1), bh);
  });
  c.fillStyle = 'rgba(255,255,255,.55)'; c.font = `500 ${fs * 0.17}px Inter, -apple-system, system-ui, sans-serif`;
  c.fillText(`${L.name} · first to ${g.target}`, cx, Y0 + h * 0.92);
  if (banner) { c.fillStyle = banner.color; c.shadowColor = banner.color; c.shadowBlur = 20; c.font = `900 ${fs * 0.35}px Inter, -apple-system, system-ui, sans-serif`; c.fillText(banner.text, cx, Y0 + h * 0.5); c.shadowBlur = 0; }
  // fighters sent up here tumble across the board and drop back out of the bottom edge
  for (const f of players) {
    if (f.st !== 'sky') continue;
    const t = clamp(f.sky.t / T.skyTime, 0, 1), x = lerp(X0, X1, f.sky.u) + (f.sky.spin > 0 ? 1 : -1) * w * 0.15 * t;
    const y = Y1 + 40 * pxcm * 0.6 - Math.sin(t * Math.PI) * h * 0.85;
    const rot = f.sky.spin * t * TAU, co = Math.cos(rot), si = Math.sin(rot), J = joints(Object.assign({}, f, {ground:false, st:'play', punch:-1, charge:-1, hurt:0})), P = {};
    for (const k in J) { const jx = J[k][0], jy = J[k][1] + T.mid; P[k] = [x + (jx * co - jy * si) * pxcm, y + (jx * si + jy * co) * pxcm]; }
    strokeFigure(c, P, f.color, T.lw * pxcm, T.headR * pxcm, 8 * pxcm);
  }
  sbSrc.dirty = true;
}
W.hooks.surface = s => {
  const g = cfg(); if (!g.on) return null;
  const r = roleOf(s);
  if (r === 'score') return sbSrc && sbSrc.ready ? {src:sbSrc.id, bg:'content'} : {bg:'black'};
  if (r === 'off') return {bg:'black'};
  return {bg:g.bg};
};
W.hooks.step = step;
W.hooks.draw = draw;

/* ---------- panel ---------- */
const sec = document.createElement('section');
sec.innerHTML = `
  <h3>Stick fight</h3>
  <label class="chk"><input type="checkbox" id="sfOn"> Play stick fight on the walls</label>
  <div id="sfOpts">
    <div class="field"><label for="sfLevel">Level</label><select id="sfLevel">${LEVELS.map((l, i) => `<option value="${i}">${i + 1}. ${l.name}</option>`).join('')}</select></div>
    <div class="field"><label for="sfP2">Player 2</label><select id="sfP2"><option value="bot">Bot</option><option value="human">Human (keyboard or pad)</option></select></div>
    <div class="field"><label for="sfTarget">Win at</label><select id="sfTarget"><option value="3">3 KOs</option><option value="5">5 KOs</option><option value="10">10 KOs</option></select></div>
    <div class="field"><label for="sfBg">Surfaces</label><select id="sfBg"><option value="black">Black, game only</option><option value="dim">Dimmed content</option><option value="content">Show your content</option></select></div>
    <div class="row" style="margin-top:6px"><button id="sfReset">Reset scores</button><button id="sfNext">Next level</button></div>
    <div class="sub">What each surface does in the game</div>
    <div id="sfRoles"></div>
    <p class="help" style="margin:8px 0 0"><b>P1:</b> <kbd>A</kbd><kbd>D</kbd> run · <kbd>W</kbd> jump (twice for double) · <kbd>S</kbd> drop through · <kbd>C</kbd> or <kbd>Space</kbd> punch, hold to charge.<br>
    <b>P2:</b> arrows · <kbd>/</kbd> or <kbd>Enter</kbd> punch. Game controllers work too (one per player, up to 4).<br>
    A fully charged punch, a launch pad or a KO sends you up to the scoreboard. <kbd>Esc</kbd> stops the game.</p>
  </div>`;
const layoutSec = [...document.querySelectorAll('#panel section')].find(x => /Layout/.test(x.querySelector('h3') ? x.querySelector('h3').textContent : ''));
if (layoutSec) layoutSec.parentNode.insertBefore(sec, layoutSec); else $('#panel .pbody').appendChild(sec);
function syncUI(){
  const g = cfg();
  $('#sfOn').checked = g.on; $('#sfOpts').hidden = !g.on;
  $('#sfLevel').value = String(g.level % LEVELS.length); $('#sfP2').value = g.p2; $('#sfTarget').value = String(g.target); $('#sfBg').value = g.bg;
  const box = $('#sfRoles'), sig = JSON.stringify(W.state.surfaces.map(s => [s.id, s.name, roleOf(s)]));
  if (box.dataset.sig === sig) return; box.dataset.sig = sig; box.innerHTML = '';
  W.state.surfaces.forEach((s, i) => {
    const row = document.createElement('div'); row.className = 'field';
    row.innerHTML = `<label></label><select><option value="play">Play area</option><option value="score">Scoreboard</option><option value="off">Not used</option></select>`;
    row.querySelector('label').textContent = `${i + 1}. ${s.name}`; row.querySelector('label').title = s.name;
    const sel = row.querySelector('select'); sel.value = roleOf(s);
    sel.addEventListener('change', () => {
      const r = cfg().roles;
      if (sel.value === 'score') for (const id in r) if (r[id] === 'score') r[id] = 'play'; // one scoreboard
      r[s.id] = sel.value; W.save(); box.dataset.sig = ''; syncUI(); sel.blur();
    });
    box.appendChild(row);
  });
}
function setOn(on){
  const g = cfg(); g.on = on;
  if (on && W.state.ball && W.state.ball.on) W.setBall(false);
  held.clear(); levelKey = ''; banner = null; W.save(); syncUI();
  W.toast(on ? 'Stick fight on: P1 WASD + C, P2 arrows + / (or the bot). Click the projector window first.' : 'Stick fight off');
}
$('#sfOn').addEventListener('change', e => { setOn(e.target.checked); e.target.blur(); });
$('#sfLevel').addEventListener('change', e => { cfg().level = +e.target.value; players.forEach(f => f.score = 0); banner = null; W.save(); e.target.blur(); });
$('#sfP2').addEventListener('change', e => { cfg().p2 = e.target.value; W.save(); e.target.blur(); });
$('#sfTarget').addEventListener('change', e => { cfg().target = +e.target.value; W.save(); e.target.blur(); });
$('#sfBg').addEventListener('change', e => { cfg().bg = e.target.value; W.save(); e.target.blur(); });
$('#sfReset').addEventListener('click', e => { players.forEach(f => { f.score = 0; f.wins = 0; respawn(f, true); }); banner = null; e.target.blur(); });
$('#sfNext').addEventListener('click', e => { const g = cfg(); g.level = (g.level + 1) % LEVELS.length; players.forEach(f => f.score = 0); banner = null; W.save(); syncUI(); e.target.blur(); });
// ball mode and the game take turns
$('#bOn') && $('#bOn').addEventListener('change', () => { if (W.state.ball.on && cfg().on) setOn(false); });
setInterval(syncUI, 1000);
syncUI();
window.__stickfight = {players, get level(){ return level; }, get world(){ return world; }, T};
})();
