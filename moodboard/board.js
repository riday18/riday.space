{
'use strict';
/* ============================== basics ============================== */
const $ = s => document.querySelector(s);
const vp = $('#vp'), world = $('#world'), wiresSvg = $('#wires'), nodesEl = $('#nodes');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HDR = 26;
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
const TYPES = {
  image:   { c: 'var(--media)', hex: '#c7c729', label: 'Image' },
  video:   { c: 'var(--media)', hex: '#c7c729', label: 'Video' },
  lottie:  { c: 'var(--media)', hex: '#c7c729', label: 'Animation' },
  model:   { c: 'var(--model)', hex: '#63c763', label: '3D model' },
  note:    { c: 'var(--note)',  hex: '#a1a1a1', label: 'Note' },
  text:    { c: 'var(--note)',  hex: '#a1a1a1', label: 'Text' },
  link:    { c: 'var(--link)',  hex: '#6c9cff', label: 'Link' },
  palette: { c: 'var(--color)', hex: '#e07b4f', label: 'Palette' },
  color:   { c: 'var(--color)', hex: '#e07b4f', label: 'Colour' },
  section: { c: 'var(--note)',  hex: '#a1a1a1', label: 'Section' },
  draw:    { c: 'var(--ink)',   hex: '#ecebe8', label: 'Sketch' }
};
const NOTE_TINTS = ['#3a3a37', '#4a3f2a', '#2f4433', '#2c3c52', '#4a2f3d', '#463047'];
const SECTION_TINTS = ['#8a8880', '#d97757', '#c7c729', '#63c763', '#6c9cff', '#b88cf0'];

/* colour maths */
const hexToRgb = h => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
function rgbToHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
function hsvToRgb(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; }
function rgbToHsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
const normHex = s => { const m = String(s).trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i); return m ? '#' + (m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]).toLowerCase() : null; };
const findHexes = s => (String(s).match(/#?\b[0-9a-f]{6}\b/gi) || []).map(normHex).filter(Boolean);
const lum = h => { const [r, g, b] = hexToRgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/* ============================== state ============================== */
let board = null;            // {id, name, nodes, edges, view}
let boards = [];             // [{id, name, updated, count}]
const view = { x: 0, y: 0, z: 1 };
let sel = new Set(), selEdge = null, tool = 'select';
const els = new Map();       // node id -> {el, body, sig}
let readOnly = false, canUpload = false, local = false;
let db = null, assets = null, downloads = null;
const blobUrls = new Map();  // asset id -> object url (3D models)

/* ============================== view ============================== */
function applyView() {
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  const g = 22 * view.z;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('#zPct').textContent = Math.round(view.z * 100) + '%';
  if (crop) paintCrop();
}
const toWorld = (cx, cy) => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
function zoomAt(cx, cy, z) {
  const r = vp.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
  z = clamp(z, 0.08, 4);
  view.x = px - (px - view.x) * (z / view.z);
  view.y = py - (py - view.y) * (z / view.z);
  view.z = z; applyView(); viewChanged();
}
function zoomBy(f) { const r = vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, view.z * f); }
function fitView(nodes) {
  nodes = nodes || board.nodes;
  const r = vp.getBoundingClientRect();
  if (!nodes.length) { view.x = r.width / 2; view.y = r.height / 2; view.z = 1; applyView(); return; }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  nodes.forEach(n => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); });
  const pad = 90, z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0)), 0.08, 1.5);
  view.z = z; view.x = r.width / 2 - (x0 + x1) / 2 * z; view.y = r.height / 2 - (y0 + y1) / 2 * z;
  applyView(); viewChanged();
}
let viewT = 0;
function viewChanged() { clearTimeout(viewT); viewT = setTimeout(() => { if (board) { board.view = { ...view }; saveView(); } }, 800); }

/* ============================== rendering ============================== */
const byId = id => board.nodes.find(n => n.id === id);
/* on riday.space, account.js runs first and provides sign-in and storage; as a Claude artifact, Claude does */
const SITE = window.MOODBOARD || null, FILES = SITE ? SITE.files : '/_blob/';
const mediaUrl = n => n.asset ? FILES + n.asset : (n.local || safeUrl(n.src));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

function sig(n) { const { x, y, w, h, z, title, outs, ins, collapsed, ...rest } = n; return JSON.stringify(rest); }

/* ---------- named sockets (Blender style): outputs listed under the header on the right,
   inputs along the bottom on the left. A hollow dot on each side makes a new socket when you
   drag a wire from it or drop one on it. ---------- */
const ROW = 22;
const SOCK_NAME = { image: 'Image', video: 'Video', lottie: 'Animation', model: 'Model', note: 'Text', text: 'Text', link: 'Link', palette: 'Colors', color: 'Color', draw: 'Sketch' };
/* with small-tag or hidden names, the wire rows sit on top of the picture and take no height */
const overlay = () => !!(board && board.look && board.look.head && board.look.head !== 'bar');
const outsH = n => !overlay() && n.outs && n.outs.length ? n.outs.length * ROW + 4 : 0;
const insH = n => n.ins && n.ins.length ? n.ins.length * ROW + 4 : 0;
const rowsH = n => overlay() ? 0 : outsH(n) + insH(n);
const sid6 = () => 's' + Math.random().toString(36).slice(2, 8);
function addSocket(n, side, name) {
  const key = side === 'out' ? 'outs' : 'ins', before = rowsH(n);
  n[key] = [...(n[key] || []), { id: sid6(), name: name || 'Socket' }];
  n.h += rowsH(n) - before;
  return n[key][n[key].length - 1].id;
}
function removeSocket(n, side, id) {
  const key = side === 'out' ? 'outs' : 'ins', before = rowsH(n);
  n[key] = (n[key] || []).filter(x => x.id !== id);
  board.edges = board.edges.filter(e => !(side === 'out' ? e.from === n.id && e.fs === id : e.to === n.id && e.ts === id));
  n.h = Math.max(HDR + 30, n.h - (before - rowsH(n)));
}
function sockPos(n, side, sid) {
  const x = side === 'out' ? n.x + n.w : n.x;
  if (n.collapsed) return { x, y: n.y + HDR / 2 };
  if (sid && side === 'out') { const i = (n.outs || []).findIndex(o => o.id === sid); if (i >= 0) return { x, y: n.y + HDR + 4 + i * ROW + ROW / 2 }; }
  if (sid && side === 'in') { const i = (n.ins || []).findIndex(o => o.id === sid); if (i >= 0) return { x, y: n.y + n.h - insH(n) + i * ROW + ROW / 2 }; }
  return { x, y: n.y + HDR + outsH(n) + (n.h - HDR - rowsH(n)) / 2 };
}
function syncSockets(n, rec) {
  const inCol = id => { const e = board.edges.find(ed => ed.to === n.id && ed.ts === id); const a = e && byId(e.from); return a ? TYPES[a.type].hex : '#8a8880'; };
  const ss = JSON.stringify([n.outs || [], (n.ins || []).map(x => [x.id, x.name, inCol(x.id)]), n.type]);
  if (ss !== rec.ssig) {
    rec.ssig = ss;
    rec.so.innerHTML = (n.outs || []).map(o => `<div class="srow out"><span class="sl" data-side="out" data-sid="${o.id}">${esc(o.name)}</span><span class="sock out" data-s="out" data-sid="${o.id}" style="--c:${TYPES[n.type].hex}"></span></div>`).join('');
    rec.si.innerHTML = (n.ins || []).map(o => `<div class="srow in"><span class="sock in" data-s="in" data-sid="${o.id}" style="--c:${inCol(o.id)}"></span><span class="sl" data-side="in" data-sid="${o.id}">${esc(o.name)}</span></div>`).join('');
  }
  const vt = n.collapsed ? HDR / 2 : HDR + outsH(n) + (n.h - HDR - rowsH(n)) / 2;
  rec.el.querySelectorAll('.sock.v').forEach(v => { v.style.top = vt + 'px'; });
}

function renderNode(n) {
  let rec = els.get(n.id);
  if (!rec) {
    const el = document.createElement('div');
    el.dataset.id = n.id;
    el.innerHTML = `<div class="nh"><i></i><b></b></div><div class="so"></div><div class="nb"></div><div class="si"></div>` +
      (n.type === 'section' ? '' : `<span class="sock v in" data-s="in" data-sid="" title="Drop a wire here to add an input"></span><span class="sock v out" data-s="out" data-sid="" title="Drag to connect"></span>`) + `<span class="rz"></span>`;
    nodesEl.appendChild(el);
    rec = { el, body: el.querySelector('.nb'), so: el.querySelector('.so'), si: el.querySelector('.si'), sig: null, ssig: null };
    els.set(n.id, rec);
  }
  const el = rec.el;
  el.className = 'node t-' + n.type + (sel.has(n.id) ? ' sel' : '') + (n.collapsed ? ' collapsed' : ['section', 'text', 'draw'].includes(n.type) ? '' : ' bx') + (n.pick === 1 ? ' liked' : n.pick === -1 ? ' nope' : '');
  el.style.setProperty('--so', outsH(n) + 'px');
  el.style.setProperty('--c', TYPES[n.type].c);
  el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
  el.style.width = n.w + 'px'; el.style.height = n.h + 'px';
  el.style.zIndex = n.type === 'section' ? 1 : 10 + (n.z || 0);
  if (n.tint) el.style.setProperty('--tint', n.tint); else el.style.removeProperty('--tint');
  const b = el.querySelector('.nh b'); if (b && !b.isEditing) b.textContent = n.title || TYPES[n.type].label;
  const s = sig(n);
  if (s !== rec.sig) { rec.sig = s; renderBody(n, rec); }
  if (n.type !== 'section') syncSockets(n, rec);
}

/* a crop is kept as fractions of the original picture, so it can always be changed or undone */
const cropCss = n => { const c = n.crop; return c ? ` style="position:absolute;max-width:none;object-fit:cover;width:${100 / c.w}%;height:${100 / c.h}%;left:${-100 * c.x / c.w}%;top:${-100 * c.y / c.h}%"` : ''; };
function renderBody(n, rec) {
  const body = rec.body;
  body.removeAttribute('contenteditable');
  const url = mediaUrl(n);
  const busy = n.uploading ? '<div class="busy">Uploading…</div>' : '';
  switch (n.type) {
    case 'image':
      body.innerHTML = url ? `<img alt="" draggable="false" src="${esc(url)}"${cropCss(n)}>${busy}` : '<div class="miss">Image missing</div>';
      { const im = body.querySelector('img'); if (im) im.onerror = () => { body.innerHTML = '<div class="miss">This image could not be loaded</div>'; }; }
      if (n.cap) { const c = document.createElement('div'); c.className = 'cap'; c.style.fontSize = clamp(+n.capSize || 34, 10, 240) + 'px'; c.textContent = n.cap; body.appendChild(c); }
      if (n.pick !== undefined) pickButtons(n, rec);
      break;
    case 'video':
      body.innerHTML = url ? `<video src="${esc(url)}" muted loop autoplay playsinline></video>${busy}` : '<div class="miss">Video missing</div>';
      break;
    case 'lottie':
      body.innerHTML = `<div class="lot"></div>${busy}`;
      if (url) loadScript('https://cdnjs.cloudflare.com/ajax/libs/lottie-web/5.12.2/lottie.min.js').then(() => {
        const box = body.querySelector('.lot'); if (!box || !window.lottie) return;
        window.lottie.loadAnimation({ container: box, renderer: 'svg', loop: true, autoplay: true, path: url });
      }).catch(() => { body.innerHTML = '<div class="miss">The animation player could not load</div>'; });
      break;
    case 'model':
      body.innerHTML = `<div class="miss">Loading 3D model…</div>${busy}`;
      if (url) loadModel(n).then(src => {
        body.innerHTML = '';
        const mv = document.createElement('model-viewer');
        mv.setAttribute('src', src); mv.setAttribute('camera-controls', ''); mv.setAttribute('shadow-intensity', '1');
        mv.setAttribute('environment-image', 'neutral'); mv.setAttribute('interaction-prompt', 'none');
        if (n.spin !== false) mv.setAttribute('auto-rotate', '');
        mv.addEventListener('pointerdown', e => { if (tool === 'select') e.stopPropagation(); });
        mv.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }, { passive: true });
        body.appendChild(mv);
      }).catch(() => { body.innerHTML = '<div class="miss">This model could not be loaded</div>'; });
      break;
    case 'note':
      body.textContent = n.text || '';
      if (!n.text) body.innerHTML = '<span style="color:#8d8b85">Double-click to write</span>';
      break;
    case 'text':
      body.textContent = n.text || 'Text';
      body.style.fontSize = (n.size || 40) + 'px';
      break;
    case 'link': {
      const u = safeUrl(n.url), d = domainOf(n.url);
      const thumb = n.thumb ? `<img alt="" draggable="false" src="${FILES}${esc(n.thumb)}">` : (n.thumbLocal ? `<img alt="" draggable="false" src="${esc(n.thumbLocal)}">` : `<span>${esc((d || '?').charAt(0).toUpperCase())}</span>`);
      const hue = [...(d || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
      body.innerHTML = `<div class="lk-thumb" style="background:linear-gradient(135deg,hsl(${hue} 35% 34%),hsl(${(hue + 40) % 360} 30% 20%))">${thumb}</div>
        <div class="lk-meta"><b>${esc(n.ltitle || d || 'Add a link')}</b><small>${esc(n.desc || (u ? u : 'Paste a URL in the panel on the right'))}</small>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(d)} ↗</a>` : ''}</div>`;
      const im = body.querySelector('.lk-thumb img'); if (im) im.style.cssText = 'width:100%;height:100%;object-fit:cover';
      break;
    }
    case 'palette': {
      const cols = n.colors && n.colors.length ? n.colors : ['#555555'];
      body.innerHTML = `<div class="pal-row">${cols.map((c, i) => `<div data-i="${i}" data-hex="${esc(c)}" style="background:${esc(c)}"></div>`).join('')}</div>
        <div class="pal-hex">${cols.map(c => `<span>${esc(c.replace('#', ''))}</span>`).join('')}</div>`;
      break;
    }
    case 'color': {
      const [r, g, b] = hexToRgb(n.hex || '#888888');
      body.innerHTML = `<div class="col-sw" style="background:${esc(n.hex)}"></div><div class="col-meta">${esc((n.hex || '').toUpperCase())}<small>${r} ${g} ${b}</small></div>`;
      break;
    }
    case 'section':
      body.innerHTML = '';
      break;
    case 'draw':
      body.innerHTML = `<svg viewBox="0 0 ${n.vw || 1} ${n.vh || 1}" preserveAspectRatio="xMidYMid meet">${(n.strokes || []).map(st => st.g ? shardUse(st) : `<path d="${smoothPath(st.p)}" stroke="${esc(st.c)}" stroke-width="${st.w}"/>`).join('')}</svg>`;
      break;
  }
}
/* reference options: like it or say no. A liked picture from the web is copied into your own files so it can't disappear */
function pickButtons(n, rec) {
  rec.el.classList.toggle('liked', n.pick === 1); rec.el.classList.toggle('nope', n.pick === -1);
  if (readOnly) return;
  const bar = document.createElement('div'); bar.className = 'pick';
  bar.innerHTML = `<button data-p="1" aria-pressed="${n.pick === 1}" aria-label="Like this one" title="Like this one"><svg viewBox="0 0 24 24" width="20" height="20" fill="${n.pick === 1 ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/></svg></button><button data-p="-1" aria-pressed="${n.pick === -1}" aria-label="Not this one" title="Not this one"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
  bar.querySelectorAll('button').forEach(b => { b.onpointerdown = e => e.stopPropagation(); b.ondblclick = e => e.stopPropagation(); b.onclick = e => {
    e.stopPropagation(); const v = +b.dataset.p; n.pick = n.pick === v ? 0 : v; renderNode(n); commit();
    if (n.pick === 1 && n.src && !n.asset && canUpload) keepRemote(n);
  }; });
  rec.body.appendChild(bar);
}
async function keepRemote(n) {
  try {
    const u = new URL(n.src); if (u.searchParams.has('w')) u.searchParams.set('w', '1600');
    const blob = await (await fetch(u)).blob(), r = await assets.upload(blob, { type: blob.type });
    const now = byId(n.id); if (now) { now.asset = r.id; commit(); }
  } catch (e) { /* the picture still shows from the web */ }
}
/* a smooth curve through a stroke's points (stored flat: x0,y0,x1,y1,...) */
function smoothPath(p, sx = 1, sy = 1, ox = 0, oy = 0) {
  const X = i => (p[i * 2] * sx + ox).toFixed(1), Y = i => (p[i * 2 + 1] * sy + oy).toFixed(1), n = p.length / 2;
  if (n === 1) return `M${X(0)} ${Y(0)}l0.01 0`;
  let d = `M${X(0)} ${Y(0)}`;
  for (let i = 1; i < n - 1; i++) { const mx = ((p[i * 2] + p[i * 2 + 2]) / 2 * sx + ox).toFixed(1), my = ((p[i * 2 + 1] + p[i * 2 + 3]) / 2 * sy + oy).toFixed(1); d += `Q${X(i)} ${Y(i)} ${mx} ${my}`; }
  return d + `L${X(n - 1)} ${Y(n - 1)}`;
}

/* wires: a big svg so every wire can be clicked */
/* the wire layer is sized to just cover the wires, so every wire stays clickable without a giant layer */
let OX = 0, OY = 0;
function wirePath(a, b) {
  const w = lookOf(board).wire, x1 = a.x - OX, y1 = a.y - OY, x2 = b.x - OX, y2 = b.y - OY;
  if (w === 'straight') return `M${x1} ${y1}L${x2} ${y2}`;
  if (w === 'step') { const m = (x1 + x2) / 2; return `M${x1} ${y1}H${m}V${y2}H${x2}`; }
  const dx = Math.max(50, Math.abs(b.x - a.x) * 0.5); return `M${a.x - OX} ${a.y - OY}C${a.x + dx - OX} ${a.y - OY},${b.x - dx - OX} ${b.y - OY},${b.x - OX} ${b.y - OY}`; }
let tempWire = null;
function renderWires() {
  let s = '';
  board.edges = board.edges.filter(e => { const a = byId(e.from), b = byId(e.to); return a && b && (a.outs || []).some(o => o.id === e.fs) && (b.ins || []).some(o => o.id === e.ts); });
  const pts = [];
  board.edges.forEach(e => { pts.push(sockPos(byId(e.from), 'out', e.fs), sockPos(byId(e.to), 'in', e.ts)); });
  if (tempWire) pts.push(tempWire.a, tempWire.b);
  if (pts.length) {
    const M = 400, x0 = Math.min(...pts.map(p => p.x)) - M, y0 = Math.min(...pts.map(p => p.y)) - M, x1 = Math.max(...pts.map(p => p.x)) + M, y1 = Math.max(...pts.map(p => p.y)) + M;
    OX = x0; OY = y0; wiresSvg.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
  }
  board.edges.forEach(e => {
    const a = byId(e.from), b = byId(e.to);
    const d = wirePath(sockPos(a, 'out', e.fs), sockPos(b, 'in', e.ts));
    const col = TYPES[a.type].hex;
    s += `<path d="${d}" stroke="${col}" stroke-opacity=".9" class="${selEdge === e.id ? 'sel' : ''}"/><path class="hit" data-e="${e.id}" d="${d}"/>`;
  });
  if (tempWire) s += `<path class="temp" d="${wirePath(tempWire.a, tempWire.b)}" stroke="${tempWire.col}"/>`;
  wiresSvg.innerHTML = s;
  /* faint over pictures: the front copy is see-through, this full-strength copy behind the pictures fills the gaps */
  const back = $('#wiresBack'), fade = lookOf(board).front === 'fade';
  back.style.cssText = wiresSvg.style.cssText; back.innerHTML = fade ? s.replace(/<path class="hit"[^>]*>/g, '') : '';
  board.nodes.forEach(n => { const rec = els.get(n.id); if (rec && n.type !== 'section') syncSockets(n, rec); });
}
/* old boards stored plain node-to-node wires: give each one a pair of named sockets */
function migrateEdges() {
  board.edges.forEach(e => {
    const a = byId(e.from), b = byId(e.to); if (!a || !b) return;
    if (!e.fs || !(a.outs || []).some(o => o.id === e.fs)) e.fs = addSocket(a, 'out', SOCK_NAME[a.type] || 'Output');
    if (!e.ts || !(b.ins || []).some(o => o.id === e.ts)) e.ts = addSocket(b, 'in', ((a.outs || []).find(o => o.id === e.fs) || {}).name || 'Input');
  });
}

function renderAll() {
  const ids = new Set(board.nodes.map(n => n.id));
  for (const [id, rec] of els) if (!ids.has(id)) { rec.el.remove(); els.delete(id); }
  board.nodes.forEach(renderNode);
  renderWires();
  $('#empty').hidden = !!board.nodes.length || readOnly;
  renderInspector();
}
function refresh(ids) { (ids || [...sel]).forEach(id => { const n = byId(id); if (n) renderNode(n); }); renderWires(); }

/* ============================== history ============================== */
const hist = { stack: [], i: -1 };
const snap = () => JSON.stringify({ nodes: board.nodes.map(clean), edges: board.edges });
function clean(n) { const o = { ...n }; delete o.local; delete o.thumbLocal; delete o.uploading; return o; }
function resetHistory() { hist.stack = [snap()]; hist.i = 0; paintUndo(); }
function commit() {
  const s = snap();
  if (hist.stack[hist.i] === s) return;
  hist.stack = hist.stack.slice(0, hist.i + 1); hist.stack.push(s);
  if (hist.stack.length > 150) hist.stack.shift();
  hist.i = hist.stack.length - 1;
  scheduleSave(); paintUndo();
}
function paintUndo() { document.querySelectorAll('.undo').forEach(b => { b.disabled = readOnly || hist.i <= 0; }); document.querySelectorAll('.redo').forEach(b => { b.disabled = readOnly || hist.i >= hist.stack.length - 1; }); }
function restore() {
  const s = JSON.parse(hist.stack[hist.i]);
  const locals = new Map(board.nodes.map(n => [n.id, n]));
  board.nodes = s.nodes.map(n => { const o = locals.get(n.id); return o && o.local ? { ...n, local: o.local } : n; });
  board.edges = s.edges;
  sel = new Set([...sel].filter(byId)); selEdge = null;
  renderAll(); scheduleSave(); paintUndo();
}
function undo() { if (readOnly || hist.i <= 0) return; hist.i--; restore(); }
function redo() { if (readOnly || hist.i >= hist.stack.length - 1) return; hist.i++; restore(); }

/* ============================== nodes ============================== */
let topZ = 1;
function addNode(o) {
  const n = { id: uid(), x: 0, y: 0, w: 240, h: 180, title: '', z: ++topZ, ...o };
  board.nodes.push(n); renderNode(n); $('#empty').hidden = true;
  return n;
}
function select(ids, add) {
  if (readOnly) return;   // view-only: nothing to edit, dragging anywhere moves the board
  if (!add) sel.clear();
  ids.forEach(id => sel.add(id));
  selEdge = null;
  sel.forEach(id => { const n = byId(id); if (n && n.type !== 'section') n.z = ++topZ; });
  board.nodes.forEach(renderNode); renderWires(); renderInspector();
}
function deleteSelection() {
  if (readOnly) return;
  if (selEdge) { board.edges = board.edges.filter(e => e.id !== selEdge); selEdge = null; renderWires(); commit(); return; }
  if (!sel.size) return;
  board.nodes = board.nodes.filter(n => !sel.has(n.id));
  board.edges = board.edges.filter(e => !sel.has(e.from) && !sel.has(e.to));
  sel.clear(); renderAll(); commit();
}
function duplicate(nodes, dx = 30, dy = 30) {
  const map = {};
  const copies = nodes.map(n => { const c = { ...JSON.parse(JSON.stringify(clean(n))), id: uid(), x: n.x + dx, y: n.y + dy, z: ++topZ }; map[n.id] = c.id; return c; });
  board.nodes.push(...copies);
  board.edges.filter(e => map[e.from] && map[e.to]).forEach(e => board.edges.push({ id: uid(), from: map[e.from], fs: e.fs, to: map[e.to], ts: e.ts }));
  select(copies.map(c => c.id)); renderAll(); commit();
}
/* wire output socket fs of a into input socket ts of b; a missing socket id makes a new named socket.
   An input takes one wire, as in Blender: wiring into a used input replaces its wire. */
function link(a, fs, b, ts) {
  if (!a || !b || a === b || a.type === 'section' || b.type === 'section') return null;
  if (fs && !(a.outs || []).some(o => o.id === fs)) fs = null;
  if (ts && !(b.ins || []).some(o => o.id === ts)) ts = null;
  if (ts && fs && board.edges.some(e => e.from === a.id && e.fs === fs && e.to === b.id && e.ts === ts)) return null;
  if (!fs) fs = addSocket(a, 'out', SOCK_NAME[a.type] || 'Output');
  const name = ((a.outs || []).find(o => o.id === fs) || {}).name || 'Input';
  if (ts) board.edges = board.edges.filter(e => !(e.to === b.id && e.ts === ts));
  else ts = addSocket(b, 'in', name);
  const e = { id: uid(), from: a.id, fs, to: b.id, ts };
  board.edges.push(e); renderNode(a); renderNode(b);
  return e;
}
function placeNode(type, p) {
  const defs = {
    note: { w: 240, h: 170, text: '', tint: NOTE_TINTS[0], title: 'Note' },
    text: { w: 380, h: 80, text: 'Heading', size: 44, title: 'Text' },
    link: { w: 280, h: 240, url: '', title: 'Link' },
    palette: { w: 320, h: 150, colors: ['#1f1f1d', '#4a4a45', '#8a8880', '#c9c7c1', '#f2f1ee'], title: 'Palette' },
    section: { w: 640, h: 420, tint: SECTION_TINTS[0], title: 'Section' },
    color: { w: 150, h: 150, hex: '#d97757', title: '#D97757' }
  };
  const d = defs[type];
  const n = addNode({ type, ...d, x: p.x - (type === 'section' ? 0 : d.w / 2), y: p.y - (type === 'section' ? 0 : d.h / 2) });
  if (type === 'section') { n.z = 0; renderNode(n); }
  select([n.id]); commit(); setTool('select');
  if (type === 'note' || type === 'text') setTimeout(() => editText(n), 30);
  if (type === 'link') setTimeout(() => { const f = $('#iUrl'); if (f) f.focus(); }, 30);
  return n;
}

/* inline text editing */
function editText(n) {
  if (readOnly) return;
  const rec = els.get(n.id); if (!rec) return;
  const body = rec.body;
  body.textContent = n.text || '';
  body.contentEditable = 'true'; body.focus();
  const r = document.createRange(); r.selectNodeContents(body); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const done = () => {
    body.removeEventListener('blur', done);
    body.removeAttribute('contenteditable');
    n.text = body.innerText.replace(/\n$/, '');
    if (n.type === 'text') autoSizeText(n);
    rec.sig = null; renderNode(n); renderInspector(); commit();
  };
  body.addEventListener('blur', done);
  body.onkeydown = e => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); body.blur(); } e.stopPropagation(); };
}
function editSocket(n, side, id, label) {
  const list = side === 'out' ? n.outs : n.ins, so = (list || []).find(o => o.id === id); if (!so) return;
  const inp = document.createElement('input'); inp.className = 'slin'; inp.value = so.name;
  label.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = () => { if (done) return; done = true; so.name = inp.value.trim() || so.name; els.get(n.id).ssig = null; renderNode(n); renderInspector(); commit(); };
  inp.addEventListener('blur', finish);
  inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter' || ev.key === 'Escape') inp.blur(); });
  inp.addEventListener('pointerdown', ev => ev.stopPropagation());
}
function autoSizeText(n) {
  const m = document.createElement('div');
  m.style.cssText = `position:absolute;visibility:hidden;font:700 ${n.size || 44}px Inter;letter-spacing:-.02em;line-height:1.05;white-space:pre;`;
  m.textContent = n.text || 'Text'; document.body.appendChild(m);
  n.w = Math.max(80, m.offsetWidth + 8); n.h = Math.max(30, m.offsetHeight + 6); m.remove();
}
function editTitle(n) {
  if (readOnly) return;
  const b = els.get(n.id).el.querySelector('.nh b');
  const inp = document.createElement('input'); inp.value = n.title || '';
  b.isEditing = true; b.replaceWith(inp); inp.focus(); inp.select();
  const done = () => { n.title = inp.value.trim(); inp.replaceWith(b); b.isEditing = false; renderNode(n); renderInspector(); commit(); };
  inp.addEventListener('blur', done);
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') inp.blur(); });
}

/* ============================== media: upload & load ============================== */
const scripts = {};
function loadScript(src) {
  if (!scripts[src]) scripts[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  return scripts[src];
}
async function loadModel(n) {
  await loadScript('https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer-umd.min.js');
  if (n.local) return n.local;
  if (n.fmt === 'gltf') return FILES + n.asset;
  if (blobUrls.has(n.asset)) return blobUrls.get(n.asset);
  const txt = await (await fetch(FILES + n.asset)).text();
  const bin = atob(txt.trim()); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: 'model/gltf-binary' }));
  blobUrls.set(n.asset, url); return url;
}
function toBase64(buf) { const u8 = new Uint8Array(buf); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
const mediaSize = (w, h, max = 340) => { const s = Math.min(1, max / Math.max(w, h)); return { w: Math.round(w * s), h: Math.round(h * s) + HDR }; };
function naturalSize(url, video) {
  return new Promise(ok => {
    if (video) { const v = document.createElement('video'); v.muted = true; v.onloadedmetadata = () => ok([v.videoWidth || 16, v.videoHeight || 9]); v.onerror = () => ok([16, 9]); v.src = url; }
    else { const i = new Image(); i.onload = () => ok([i.naturalWidth || 1, i.naturalHeight || 1]); i.onerror = () => ok([4, 3]); i.src = url; }
  });
}
/* ---------- HEIC / HEIF (iPhone photos) become JPEGs before upload ----------
   Safari can read HEIC itself, so it's converted there with a canvas. Other browsers load a
   decoder (heic2any, libheif) the first time a HEIC file shows up. */
const isHeic = f => /\.(heic|heif)$/i.test(f.name || '') || /^image\/hei[cf]/i.test(f.type || '');
function canvasToJpeg(src, w, h) {
  const s = Math.min(1, 6000 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('encode')), 'image/jpeg', 0.92));
}
async function heicToJpeg(f) {
  const name = (f.name || 'photo.heic').replace(/\.(heic|heif)$/i, '') + '.jpg';
  try {
    const bmp = await createImageBitmap(f);
    const b = await canvasToJpeg(bmp, bmp.width, bmp.height);
    if (bmp.close) bmp.close();
    return new File([b], name, { type: 'image/jpeg' });
  } catch (e) { /* this browser can't read HEIC itself */ }
  await loadScript('https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
  let out = await window.heic2any({ blob: f, toType: 'image/jpeg', quality: 0.92 });
  if (Array.isArray(out)) out = out[0];
  return new File([out], name, { type: 'image/jpeg' });
}
async function convertHeics(files) {
  const n = files.filter(isHeic).length;
  if (!n) return files;
  toast(n > 1 ? `Converting ${n} HEIC photos to JPEG…` : 'Converting HEIC photo to JPEG…');
  const out = [];
  for (const f of files) {
    if (!isHeic(f)) { out.push(f); continue; }
    try { out.push(await heicToJpeg(f)); }
    catch (e) { toast(`Couldn’t convert “${f.name}”. Export it from Photos as JPEG and drop it again.`); }
  }
  return out;
}

function kindOf(f) {
  const n = (f.name || '').toLowerCase(), t = f.type || '';
  if (isHeic(f)) return 'image';
  if (n.endsWith('.ase')) return 'ase';
  if (n.endsWith('.glb')) return 'glb';
  if (n.endsWith('.gltf')) return 'gltf';
  if (n.endsWith('.json') || t === 'application/json') return 'json';
  if (/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(t) || /\.(png|jpe?g|gif|webp|svg)$/.test(n)) return 'image';
  if (/^video\/(mp4|webm)$/.test(t) || /\.(mp4|webm)$/.test(n)) return 'video';
  if (/\.(mov|qt)$/.test(n) || t === 'video/quicktime') return 'mov';
  return null;
}
const imgType = f => f.type || ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' })[(f.name.split('.').pop() || '').toLowerCase()];

async function addFiles(files, at) {
  if (readOnly) return toast('This board is view-only.');
  files = await convertHeics([...files]);
  let p = at || centre(), i = 0;
  for (const f of files) {
    const k = kindOf(f);
    const title = (f.name || 'File').replace(/\.[^.]+$/, '');
    const pos = { x: p.x + (i % 4) * 30, y: p.y + (i % 4) * 30 }; i++;
    try {
      if (k === 'ase') { const cols = parseASE(await f.arrayBuffer()); if (!cols.length) throw new Error('empty'); const n = addNode({ type: 'palette', title, colors: cols.slice(0, 24), w: Math.max(240, Math.min(640, cols.length * 60)), h: 150, x: pos.x, y: pos.y }); select([n.id]); commit(); continue; }
      if (k === 'mov') { toast('.mov files can’t be stored. Export as .mp4 or .webm and drop it again.'); continue; }
      if (!k) { toast(`“${f.name}” isn’t a supported file.`); continue; }
      if (k === 'image' || k === 'video') {
        const local = URL.createObjectURL(f);
        const [w, h] = await naturalSize(local, k === 'video');
        const sz = mediaSize(w, h);
        const n = addNode({ type: k, title, local, uploading: canUpload, x: pos.x - sz.w / 2, y: pos.y - sz.h / 2, ...sz, ar: w / h });
        select([n.id]);
        upload(n, f, { type: k === 'image' ? imgType(f) : (f.type || (f.name.endsWith('.webm') ? 'video/webm' : 'video/mp4')) });
      } else if (k === 'json') {
        const txt = await f.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
        if (j && j.layers && j.v) {
          const w = j.w || 400, h = j.h || 400, sz = mediaSize(w, h, 300);
          const n = addNode({ type: 'lottie', title, local: URL.createObjectURL(new Blob([txt], { type: 'application/json' })), uploading: canUpload, x: pos.x - sz.w / 2, y: pos.y - sz.h / 2, ...sz, ar: w / h });
          select([n.id]); upload(n, new Blob([txt], { type: 'application/json' }), { type: 'application/json' });
        } else if (j && j.nodes && j.edges) { importBoard(j); }
        else toast('That JSON file isn’t a Lottie animation or an exported board.');
      } else if (k === 'glb' || k === 'gltf') {
        const local = URL.createObjectURL(f);
        const n = addNode({ type: 'model', title, local, fmt: k === 'glb' ? 'glb64' : 'gltf', uploading: canUpload, x: pos.x - 160, y: pos.y - 150, w: 320, h: 300 });
        select([n.id]);
        if (k === 'glb') { if (f.size > 14.5 * 1024 * 1024) { toast('That model is over 14.5 MB, so it can’t be saved. It will stay until you reload.'); n.uploading = false; renderNode(n); continue; } upload(n, new Blob([toBase64(await f.arrayBuffer())], { type: 'text/plain' }), { type: 'text/plain' }); }
        else upload(n, new Blob([await f.text()], { type: 'application/json' }), { type: 'application/json' });
      }
    } catch (e) { toast(`Couldn’t add “${f.name}”.`); }
  }
}
async function upload(n, blob, opts, field = 'asset') {
  if (!canUpload) { n.uploading = false; renderNode(n); commit(); toast(local ? 'Preview mode: files show now but won’t be kept.' : 'Only editors can add files that are kept.'); return; }
  try {
    const r = await assets.upload(blob, opts);
    n[field] = r.id; n.uploading = false;
    renderNode(n); renderInspector(); commit();
  } catch (e) {
    n.uploading = false; renderNode(n); commit();
    const why = { too_large: 'it’s over 20 MB', unsupported_type: 'that file type can’t be stored', quota_or_state: 'storage for this board is full', rate_limited: 'too many uploads at once, try again in a moment' }[e && e.code] || 'the upload failed';
    toast(`Not saved: ${why}.`);
  }
}
const centre = () => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); };

/* ============================== colour tools ============================== */
const pxCache = new Map();
function pixelsOf(n) {
  if (n.type === 'image' && n.crop) return pixelsOf({ ...n, crop: null }).then(c => {
    const o = document.createElement('canvas'), k = n.crop, x = k.x * c.width, y = k.y * c.height, w = Math.max(1, Math.round(k.w * c.width)), h = Math.max(1, Math.round(k.h * c.height));
    o.width = w; o.height = h; o.getContext('2d', { willReadFrequently: true }).drawImage(c, x, y, w, h, 0, 0, w, h); return o;
  });
  return new Promise((ok, no) => {
    const rec = els.get(n.id);
    if (n.type === 'video') {
      const v = rec && rec.body.querySelector('video'); if (!v || !v.videoWidth) return no();
      const c = document.createElement('canvas'), s = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * s; c.height = v.videoHeight * s;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, c.width, c.height); return ok(c);
    }
    const url = mediaUrl(n); if (!url) return no();
    if (pxCache.has(url)) return ok(pxCache.get(url));
    const im = new Image(); im.onload = () => {
      const c = document.createElement('canvas'), s = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.max(1, im.naturalWidth * s); c.height = Math.max(1, im.naturalHeight * s);
      c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height);
      pxCache.set(url, c); ok(c);
    }; im.onerror = no; if (/^https?:/.test(url)) im.crossOrigin = 'anonymous'; im.src = url;
  });
}
/* k-means++ on a downsampled copy, merged so near-identical colours don't repeat */
async function extractPalette(n, k = 6) {
  const c = await pixelsOf(n);
  const s = document.createElement('canvas'), sc = Math.min(1, 120 / Math.max(c.width, c.height));
  s.width = Math.max(1, Math.round(c.width * sc)); s.height = Math.max(1, Math.round(c.height * sc));
  const g = s.getContext('2d'); g.drawImage(c, 0, 0, s.width, s.height);
  const d = g.getImageData(0, 0, s.width, s.height).data, px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
  if (!px.length) return [];
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cent = [px[Math.floor(rnd() * px.length)].slice()];
  while (cent.length < k + 2) {
    const ds = px.map(p => Math.min(...cent.map(q => dist(p, q)))), tot = ds.reduce((a, b) => a + b, 0);
    let r = rnd() * tot, j = 0; while (j < ds.length - 1 && (r -= ds[j]) > 0) j++;
    cent.push(px[j].slice());
  }
  let cnt = [];
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0]); cnt = cent.map(() => 0);
    px.forEach(p => { let bi = 0, bd = 1e12; cent.forEach((q, i) => { const dd = dist(p, q); if (dd < bd) { bd = dd; bi = i; } }); sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; cnt[bi]++; });
    cent.forEach((q, i) => { if (cnt[i]) { q[0] = sum[i][0] / cnt[i]; q[1] = sum[i][1] / cnt[i]; q[2] = sum[i][2] / cnt[i]; } });
  }
  const list = cent.map((q, i) => ({ q, c: cnt[i] })).filter(o => o.c > px.length * 0.01).sort((a, b) => b.c - a.c);
  const out = [];
  list.forEach(o => { if (!out.some(p => dist(p.q, o.q) < 24 * 24)) out.push(o); });
  return out.slice(0, k).map(o => rgbToHex(...o.q)).sort((a, b) => lum(a) - lum(b));
}
async function paletteFromNode(n) {
  try {
    const cols = await extractPalette(n, 6);
    if (!cols.length) return toast('Couldn’t read colours from that.');
    const p = addNode({ type: 'palette', title: 'From ' + (n.title || TYPES[n.type].label), colors: cols, x: n.x + n.w + 70, y: n.y + Math.max(0, n.h / 2 - 75), w: 320, h: 150 });
    link(n, null, p, null);
    select([p.id]); renderAll(); commit();
  } catch (e) { toast(n.type === 'video' ? 'Let the video load first, then try again.' : 'Couldn’t read that image yet. Try again once it has loaded.'); }
}
/* the colour under the pointer on an image or video node */
async function sampleAt(n, cx, cy) {
  const rec = els.get(n.id); const box = rec.body.getBoundingClientRect();
  const c = await pixelsOf(n);
  const bw = box.width, bh = box.height, s = Math.max(bw / c.width, bh / c.height);
  const ox = (bw - c.width * s) / 2, oy = (bh - c.height * s) / 2;
  const x = clamp(Math.floor((cx - box.left - ox) / s), 0, c.width - 1), y = clamp(Math.floor((cy - box.top - oy) / s), 0, c.height - 1);
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
  return rgbToHex(d[0], d[1], d[2]);
}
function applyPicked(hex, src, at) {
  const one = sel.size === 1 ? byId([...sel][0]) : null;
  if (one && one.type === 'palette') { one.colors = [...(one.colors || []), hex].slice(0, 24); renderNode(one); renderInspector(); commit(); toast(`Added ${hex.toUpperCase()} to ${one.title || 'palette'}`); return; }
  if (one && one.type === 'color') { one.hex = hex; one.title = hex.toUpperCase(); renderNode(one); renderInspector(); commit(); return; }
  const n = addNode({ type: 'color', hex, title: hex.toUpperCase(), w: 150, h: 150, x: at.x + 40, y: at.y - 75 });
  if (src) link(src, null, n, null);
  renderWires(); commit(); toast(`Picked ${hex.toUpperCase()}. Select a palette first to add colours straight to it.`);
}

/* Adobe Swatch Exchange (.ase), the format Adobe Color and Illustrator use */
function parseASE(buf) {
  const v = new DataView(buf); const out = [];
  if (v.byteLength < 12 || String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)) !== 'ASEF') return out;
  let o = 12; const nb = v.getUint32(8);
  for (let b = 0; b < nb && o + 6 <= v.byteLength; b++) {
    const type = v.getUint16(o), len = v.getUint32(o + 2); let p = o + 6;
    if (type === 1) {
      const nl = v.getUint16(p); p += 2 + nl * 2;
      const model = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)).trim(); p += 4;
      const f = i => v.getFloat32(p + i * 4);
      let rgb = null;
      if (model === 'RGB') rgb = [f(0) * 255, f(1) * 255, f(2) * 255];
      else if (model === 'CMYK') { const [c, m, y, k] = [f(0), f(1), f(2), f(3)]; rgb = [255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k)]; }
      else if (model === 'Gray') rgb = [f(0) * 255, f(0) * 255, f(0) * 255];
      else if (model === 'LAB') { const L = f(0) * 100, A = f(1), B = f(2); let y = (L + 16) / 116, x = A / 500 + y, z = y - B / 200; const fn = t => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787; x = 0.95047 * fn(x); y = fn(y); z = 1.08883 * fn(z); const g = c => 255 * (c > 0.0031308 ? 1.055 * c ** (1 / 2.4) - 0.055 : 12.92 * c); rgb = [g(x * 3.2406 - y * 1.5372 - z * 0.4986), g(-x * 0.9689 + y * 1.8758 + z * 0.0415), g(x * 0.0557 - y * 0.2040 + z * 1.0570)]; }
      if (rgb) out.push(rgbToHex(...rgb));
    }
    o += 6 + len;
  }
  return out;
}
function buildASE(name, colors) {
  const parts = [];
  const enc = s => { const a = []; for (const ch of s + '\0') a.push(ch.charCodeAt(0)); return a; };
  colors.forEach((hex, i) => {
    const nm = enc(hex.toUpperCase()); const len = 2 + nm.length * 2 + 4 + 12 + 2;
    const b = new DataView(new ArrayBuffer(6 + len)); let p = 0;
    b.setUint16(p, 1); b.setUint32(p + 2, len); p = 6;
    b.setUint16(p, nm.length); p += 2; nm.forEach(c => { b.setUint16(p, c); p += 2; });
    'RGB '.split('').forEach(c => { b.setUint8(p++, c.charCodeAt(0)); });
    hexToRgb(hex).forEach(c => { b.setFloat32(p, c / 255); p += 4; });
    b.setUint16(p, 2); parts.push(b.buffer);
  });
  const head = new DataView(new ArrayBuffer(12));
  'ASEF'.split('').forEach((c, i) => head.setUint8(i, c.charCodeAt(0)));
  head.setUint16(4, 1); head.setUint16(6, 0); head.setUint32(8, colors.length);
  return new Blob([head.buffer, ...parts], { type: 'application/octet-stream' });
}
async function save(filename, data) {
  if (!downloads) return toast('Downloads aren’t available here.');
  try { await downloads.save({ filename, data }); } catch (e) { if (e && e.code !== 'declined' && e.code !== 'cancelled') toast('Couldn’t save the file.'); }
}

/* HSV colour picker popover */
const picker = $('#picker');
let pk = null;
function openPicker(hex, anchor, onChange, onRemove) {
  const [r, g, b] = hexToRgb(hex); const [h, s, v] = rgbToHsv(r, g, b);
  pk = { h, s, v, onChange };
  picker.innerHTML = `<div id="sv"><span class="k"></span></div><div id="hue"><span class="k"></span></div>
    <div class="row"><input id="pkHex" spellcheck="false" aria-label="Hex">${'EyeDropper' in window ? '<button class="btn ibtn" id="pkScreen" title="Pick from screen"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m2 22 1-1h3l9-9M3 21v-3l9-9m3-6 4 4-2.5 2.5-4-4L15 3Z"/></svg></button>' : ''}${onRemove ? '<button class="btn dan" id="pkDel">Remove</button>' : ''}<button class="btn" id="pkOk">Done</button></div>`;
  picker.hidden = false;
  const ar = anchor.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const ir = insp.hidden ? ar : insp.getBoundingClientRect();
  const left = W < 700 ? (W - 236) / 2 : ir.left - 246;
  picker.style.left = clamp(left, 8, W - 244) + 'px';
  picker.style.top = clamp(ar.top, 8, H - picker.offsetHeight - 8) + 'px';
  const sv = $('#sv'), hue = $('#hue');
  const drag = (el, fn) => el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); fn(e); const mv = ev => fn(ev); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); });
  drag(sv, e => { const r2 = sv.getBoundingClientRect(); pk.s = clamp((e.clientX - r2.left) / r2.width, 0, 1); pk.v = 1 - clamp((e.clientY - r2.top) / r2.height, 0, 1); pkUpdate(true); });
  drag(hue, e => { const r2 = hue.getBoundingClientRect(); pk.h = clamp((e.clientX - r2.left) / r2.width, 0, 1) * 359.9; pkUpdate(true); });
  $('#pkHex').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); });
  $('#pkHex').addEventListener('change', e => { const hx = normHex(e.target.value); if (hx) { [pk.h, pk.s, pk.v] = rgbToHsv(...hexToRgb(hx)); pkUpdate(true); } });
  $('#pkOk').onclick = closePicker;
  if ($('#pkDel')) $('#pkDel').onclick = () => { onRemove(); closePicker(); };
  if ($('#pkScreen')) $('#pkScreen').onclick = async () => { try { const r2 = await new window.EyeDropper().open(); [pk.h, pk.s, pk.v] = rgbToHsv(...hexToRgb(r2.sRGBHex)); pkUpdate(true); } catch (e) { } };
  pkUpdate(false);
}
function pkUpdate(fire) {
  const hex = rgbToHex(...hsvToRgb(pk.h, pk.s, pk.v));
  const sv = $('#sv');
  sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${pk.h} 100% 50%))`;
  sv.querySelector('.k').style.cssText = `left:${pk.s * 100}%;top:${(1 - pk.v) * 100}%;background:${hex}`;
  $('#hue .k').style.cssText = `left:${pk.h / 360 * 100}%;background:hsl(${pk.h} 100% 50%)`;
  if (document.activeElement !== $('#pkHex')) $('#pkHex').value = hex.toUpperCase();
  if (fire) pk.onChange(hex);
}
function closePicker() { if (picker.hidden) return; picker.hidden = true; pk = null; commit(); renderInspector(); }

/* ============================== inspector ============================== */
const insp = $('#insp');
let panelOff = false;
function renderInspector() {
  renderActs();
  if (picker && !picker.hidden && pk) return;
  const ns = [...sel].map(byId).filter(Boolean);
  if (!ns.length || panelOff) { insp.hidden = true; return; }
  insp.hidden = false;
  if (ns.length > 1) {
    insp.innerHTML = `<h3>${ns.length} selected</h3>
      <div class="f"><span>Align</span><div class="row">${[['l', 'Left'], ['cx', 'Centre'], ['r', 'Right'], ['t', 'Top'], ['cy', 'Middle'], ['b', 'Bottom']].map(([k, t]) => `<button class="btn" data-al="${k}">${t}</button>`).join('')}</div></div>
      <div class="f"><span>Distribute</span><div class="row"><button class="btn" data-ds="x">Horizontally</button><button class="btn" data-ds="y">Vertically</button></div></div>
      <div class="f"><span>Tidy</span><div class="row"><button class="btn" id="iGrid">Arrange in a grid</button></div></div>
      ${readOnly ? '' : `<div class="row"><button class="btn" id="iDup">Duplicate</button><button class="btn dan" id="iDel">Delete</button></div>`}`;
    insp.querySelectorAll('[data-al]').forEach(b => b.onclick = () => align(ns, b.dataset.al));
    insp.querySelectorAll('[data-ds]').forEach(b => b.onclick = () => distribute(ns, b.dataset.ds));
    $('#iGrid').onclick = () => arrangeGrid(ns);
    if (!readOnly) { $('#iDup').onclick = () => duplicate(ns); $('#iDel').onclick = deleteSelection; }
    return;
  }
  const n = ns[0], T = TYPES[n.type], ro = readOnly ? 'disabled' : '';
  setTimeout(() => { const t = $('#iCap'), z = $('#iCapS');
    if (t) { t.oninput = () => { if (t.value.trim()) n.cap = t.value; else delete n.cap; renderNode(n); }; t.onchange = () => { commit(); renderInspector(); }; }
    if (z) { z.oninput = () => { n.capSize = +z.value; renderNode(n); }; z.onchange = commit; }
  }, 0);
  setTimeout(() => { const c = $('#iCrop'), u = $('#iUncrop'); if (c) c.onclick = () => startCrop(n); if (u) u.onclick = () => { startCrop(n, true); }; }, 0);
  let h = `<h3 style="--c:${T.c}"><i></i>${T.label}</h3>
    <label class="f"><span>Name</span><input id="iTitle" value="${esc(n.title)}" ${ro}></label>`;
  if (n.type === 'image' || n.type === 'video') {
    h += `<div class="row"><button class="btn pri" id="iExtract">Extract palette</button><button class="btn" id="iPick">Pick a colour</button></div>
      <p class="hint">Extract makes a palette node wired to this ${n.type}. Pick lets you click anywhere on it to sample a colour.</p>`;
    if (n.type === 'image' && !readOnly) h += `<div class="row"><button class="btn" id="iCrop">Crop</button>${n.crop ? '<button class="btn" id="iUncrop">Show the whole picture</button>' : ''}</div>
      <label class="f"><span>Words on the picture</span><textarea id="iCap" rows="2">${esc(n.cap)}</textarea></label>${n.cap ? `<label class="f"><span>Size of the words</span><input type="range" id="iCapS" min="12" max="160" value="${+n.capSize || 34}"></label>` : ''}`;
    if (n.uploading) h += `<p class="hint">Uploading…</p>`;
    if (!n.asset && !n.uploading) h += `<p class="hint">This file isn’t saved to the board.</p>`;
  }
  if (n.type === 'model') h += `<label class="f"><span><input type="checkbox" id="iSpin" ${n.spin !== false ? 'checked' : ''} ${ro} style="width:auto;margin-right:6px">Turntable spin</span></label><p class="hint">Drag the model to orbit it. Drag the node by its title bar.</p>`;
  if (n.type === 'note') h += `<div class="f"><span>Colour</span><div class="tints">${NOTE_TINTS.map(c => `<button data-tint="${c}" style="background:${c}" class="${n.tint === c ? 'on' : ''}" ${ro}></button>`).join('')}</div></div><button class="btn full" id="iEdit" ${ro}>Edit text</button>`;
  if (n.type === 'text') h += `<label class="f"><span>Size</span><input type="range" id="iSize" min="14" max="160" value="${n.size || 44}" ${ro}></label><button class="btn full" id="iEdit" ${ro}>Edit text</button>`;
  if (n.type === 'section') h += `<div class="f"><span>Colour</span><div class="tints">${SECTION_TINTS.map(c => `<button data-tint="${c}" style="background:${c}" class="${n.tint === c ? 'on' : ''}" ${ro}></button>`).join('')}</div></div><p class="hint">Nodes inside a section move with it.</p>`;
  if (n.type === 'link') h += `<label class="f"><span>URL</span><input id="iUrl" value="${esc(n.url)}" placeholder="https://" spellcheck="false" ${ro}></label>
      <label class="f"><span>Title</span><input id="iLt" value="${esc(n.ltitle)}" placeholder="${esc(domainOf(n.url) || 'Page title')}" ${ro}></label>
      <label class="f"><span>Description</span><textarea id="iDesc" ${ro}>${esc(n.desc)}</textarea></label>
      <div class="row">${ro ? '' : `<button class="btn" id="iThumb">${n.thumb || n.thumbLocal ? 'Change preview image' : 'Add preview image'}</button>`}${safeUrl(n.url) ? `<a class="btn" href="${esc(safeUrl(n.url))}" target="_blank" rel="noopener" style="text-decoration:none">Open ↗</a>` : ''}</div>
      <p class="hint">Pages can’t be fetched from inside this tool, so add a screenshot as the preview. You can also drop or paste an image straight onto the link.</p>`;
  if (n.type === 'palette') {
    const cols = n.colors || [];
    h += `<div class="f"><span>Colours (click to edit)</span><div class="swl">${cols.map((c, i) => `<button data-sw="${i}" style="background:${esc(c)}" title="${esc(c.toUpperCase())}"></button>`).join('')}${ro || cols.length >= 24 ? '' : '<button class="add" id="iAddSw" title="Add colour">+</button>'}</div></div>
      ${ro ? '' : `<label class="f"><span>Paste hex codes</span><textarea id="iHexes" placeholder="e.g. from Adobe Color: #1B3A4B, #3F7CAC, F2A541…" spellcheck="false"></textarea></label>
      <div class="row"><button class="btn" id="iReplace">Replace colours</button><button class="btn" id="iAppend">Add to palette</button></div>`}
      <div class="row"><button class="btn" id="iCopy">Copy hex codes</button>${ro ? '' : '<button class="btn" id="iAse">Import .ase</button>'}<button class="btn" id="iAseOut">Export .ase</button><button class="btn" id="iSort">Sort by lightness</button></div>
      <p class="hint">.ase is Adobe’s swatch format: it works with Adobe Color libraries, Illustrator and Photoshop.</p>`;
  }
  if (n.type === 'draw') h += `<p class="hint">${(n.strokes || []).length} mark${(n.strokes || []).length === 1 ? '' : 's'}. Drag the corner to scale it.</p>${ro ? '' : '<div class="row"><button class="btn pri" id="iDraw">Keep drawing</button></div>'}`;
  if (n.type === 'color') {
    const [r, g, b] = hexToRgb(n.hex), [hh, ss, ll] = rgbToHsl(r, g, b);
    h += `<div class="big-sw" id="iBig" style="background:${esc(n.hex)};cursor:${ro ? 'default' : 'pointer'}"></div>
      <div class="vals"><span>Hex</span><b>${esc(n.hex.toUpperCase())}</b><span>RGB</span><b>${r}, ${g}, ${b}</b><span>HSL</span><b>${Math.round(hh)}°, ${Math.round(ss * 100)}%, ${Math.round(ll * 100)}%</b></div>
      <div class="row"><button class="btn" id="iCopy1">Copy hex</button></div>`;
  }
  if (n.type !== 'section') {
    const srow = (side, o) => `<div class="sockrow"><i style="background:${side === 'out' ? TYPES[n.type].hex : '#8a8880'}"></i><input data-ren="${side}:${o.id}" value="${esc(o.name)}" ${ro} aria-label="Socket name">${ro ? '' : `<button class="btn ibtn" data-rm="${side}:${o.id}" title="Remove socket and its wires">×</button>`}</div>`;
    const outs = n.outs || [], ins = n.ins || [];
    h += `<div class="sep"></div><div class="f"><span>Connections</span>
      ${outs.length ? `<small class="sub">Outputs</small>${outs.map(o => srow('out', o)).join('')}` : ''}
      ${ins.length ? `<small class="sub">Inputs</small>${ins.map(o => srow('in', o)).join('')}` : ''}
      ${outs.length || ins.length ? '' : '<p class="hint">Drag from the dot on this node’s right edge to another node to make a named connection.</p>'}
      ${!ro && (outs.some(o => !board.edges.some(e => e.from === n.id && e.fs === o.id)) || ins.some(o => !board.edges.some(e => e.to === n.id && e.ts === o.id))) ? '<button class="btn" id="iTidySock">Remove unused sockets</button>' : ''}</div>`;
  }
  if (!readOnly) h += `<div class="sep"></div><div class="row" style="margin:8px 0 0"><button class="btn" id="iDup">Duplicate</button><button class="btn dan" id="iDel">Delete</button></div>`;
  insp.innerHTML = h;
  const on = (id, ev, fn) => { const el = $('#' + id); if (el) el.addEventListener(ev, fn); };
  insp.querySelectorAll('input,textarea').forEach(el => el.addEventListener('keydown', e => e.stopPropagation()));
  on('iTitle', 'input', e => { n.title = e.target.value; renderNode(n); });
  on('iTitle', 'change', commit);
  on('iExtract', 'click', () => paletteFromNode(n));
  on('iPick', 'click', () => setTool('pick'));
  on('iSpin', 'change', e => { n.spin = e.target.checked; els.get(n.id).sig = null; renderNode(n); commit(); });
  on('iEdit', 'click', () => editText(n));
  on('iSize', 'input', e => { n.size = +e.target.value; autoSizeText(n); renderNode(n); renderWires(); });
  on('iSize', 'change', commit);
  insp.querySelectorAll('[data-tint]').forEach(b => b.onclick = () => { n.tint = b.dataset.tint; renderNode(n); renderInspector(); commit(); });
  on('iUrl', 'change', e => { let u = e.target.value.trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; n.url = u; if (!n.title || n.title === 'Link') n.title = domainOf(u) || 'Link'; renderNode(n); renderInspector(); commit(); });
  on('iLt', 'input', e => { n.ltitle = e.target.value; renderNode(n); });
  on('iLt', 'change', commit);
  on('iDesc', 'input', e => { n.desc = e.target.value; renderNode(n); });
  on('iDesc', 'change', commit);
  on('iThumb', 'click', () => { thumbFor = n; $('#thumbIn').click(); });
  insp.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => {
    const i = +b.dataset.sw;
    if (readOnly) return copyText(n.colors[i]);
    insp.querySelectorAll('[data-sw]').forEach(x => x.classList.toggle('on', x === b));
    openPicker(n.colors[i], b, hex => { n.colors[i] = hex; b.style.background = hex; renderNode(n); }, () => { n.colors.splice(i, 1); renderNode(n); setTimeout(renderInspector); });
  });
  on('iAddSw', 'click', () => { n.colors = [...(n.colors || []), n.colors && n.colors.length ? n.colors[n.colors.length - 1] : '#888888']; renderNode(n); renderInspector(); commit(); const last = insp.querySelector(`[data-sw="${n.colors.length - 1}"]`); if (last) last.click(); });
  const readHex = () => findHexes($('#iHexes').value);
  on('iReplace', 'click', () => { const hs = readHex(); if (!hs.length) return toast('No hex codes found in that text.'); n.colors = hs.slice(0, 24); renderNode(n); renderInspector(); commit(); });
  on('iAppend', 'click', () => { const hs = readHex(); if (!hs.length) return toast('No hex codes found in that text.'); n.colors = [...(n.colors || []), ...hs].slice(0, 24); renderNode(n); renderInspector(); commit(); });
  on('iCopy', 'click', () => copyText((n.colors || []).map(c => c.toUpperCase()).join(', ')));
  on('iAse', 'click', () => { aseFor = n; $('#aseIn').click(); });
  on('iAseOut', 'click', () => save((n.title || 'palette').replace(/[^\w -]+/g, '') + '.ase', buildASE(n.title || 'Palette', n.colors || [])));
  on('iSort', 'click', () => { n.colors = [...(n.colors || [])].sort((a, b) => lum(a) - lum(b)); renderNode(n); renderInspector(); commit(); });
  on('iBig', 'click', e => { if (readOnly) return; openPicker(n.hex, e.target, hex => { n.hex = hex; n.title = hex.toUpperCase(); renderNode(n); e.target.style.background = hex; }); });
  on('iCopy1', 'click', () => copyText(n.hex.toUpperCase()));
  on('iDraw', 'click', () => { pen.mode = 'pen'; setTool('draw'); sketchId = n.id; });
  on('iDup', 'click', () => duplicate(ns));
  on('iDel', 'click', deleteSelection);
  insp.querySelectorAll('[data-ren]').forEach(inp => {
    const [side, id] = inp.dataset.ren.split(':');
    inp.addEventListener('input', () => { const so = (side === 'out' ? n.outs : n.ins).find(o => o.id === id); if (so) { so.name = inp.value; renderNode(n); } });
    inp.addEventListener('change', () => { const so = (side === 'out' ? n.outs : n.ins).find(o => o.id === id); if (so && !so.name.trim()) so.name = 'Socket'; renderNode(n); commit(); });
  });
  insp.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const [side, id] = b.dataset.rm.split(':'); removeSocket(n, side, id); renderAll(); commit(); });
  on('iTidySock', 'click', () => {
    (n.outs || []).filter(o => !board.edges.some(e => e.from === n.id && e.fs === o.id)).forEach(o => removeSocket(n, 'out', o.id));
    (n.ins || []).filter(o => !board.edges.some(e => e.to === n.id && e.ts === o.id)).forEach(o => removeSocket(n, 'in', o.id));
    renderAll(); commit();
  });
}
let thumbFor = null, aseFor = null;
$('#thumbIn').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f && thumbFor) setLinkThumb(thumbFor, f); });
$('#aseIn').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f || !aseFor) return; const cols = parseASE(await f.arrayBuffer()); if (!cols.length) return toast('No colours found in that .ase file.'); aseFor.colors = cols.slice(0, 24); renderNode(aseFor); renderInspector(); commit(); });
async function setLinkThumb(n, f) { if (isHeic(f)) { const c = await convertHeics([f]); if (!c.length) return; f = c[0]; } n.thumbLocal = URL.createObjectURL(f); renderNode(n); renderInspector(); upload(n, f, { type: imgType(f) }, 'thumb'); }
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copied ' + t); } catch (e) { toast(t); } }
function align(ns, k) {
  const x0 = Math.min(...ns.map(n => n.x)), x1 = Math.max(...ns.map(n => n.x + n.w)), y0 = Math.min(...ns.map(n => n.y)), y1 = Math.max(...ns.map(n => n.y + n.h));
  ns.forEach(n => { if (k === 'l') n.x = x0; if (k === 'r') n.x = x1 - n.w; if (k === 'cx') n.x = (x0 + x1) / 2 - n.w / 2; if (k === 't') n.y = y0; if (k === 'b') n.y = y1 - n.h; if (k === 'cy') n.y = (y0 + y1) / 2 - n.h / 2; });
  refresh(ns.map(n => n.id)); commit();
}
function distribute(ns, ax) {
  if (ns.length < 3) return toast('Select three or more to distribute.');
  const P = ax === 'x' ? 'x' : 'y', S = ax === 'x' ? 'w' : 'h';
  const s = [...ns].sort((a, b) => a[P] - b[P]); const tot = s.reduce((a, n) => a + n[S], 0);
  const span = s[s.length - 1][P] + s[s.length - 1][S] - s[0][P], gap = (span - tot) / (s.length - 1);
  let at = s[0][P]; s.forEach(n => { n[P] = at; at += n[S] + gap; });
  refresh(ns.map(n => n.id)); commit();
}
function arrangeGrid(ns) {
  const cols = Math.ceil(Math.sqrt(ns.length)), gap = 30;
  const x0 = Math.min(...ns.map(n => n.x)), y0 = Math.min(...ns.map(n => n.y));
  const s = [...ns].sort((a, b) => a.y - b.y || a.x - b.x);
  let y = y0;
  for (let r = 0; r < s.length; r += cols) {
    const row = s.slice(r, r + cols); let x = x0;
    row.forEach(n => { n.x = x; n.y = y; x += n.w + gap; });
    y += Math.max(...row.map(n => n.h)) + gap;
  }
  refresh(ns.map(n => n.id)); commit();
}

/* ============================== tools ============================== */
const ICON = {
  select: '<path d="m5 3 14 8-6 2-3 7Z"/>',
  hand: '<path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-.5V6.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3 15.5a1.6 1.6 0 0 1 2.4-2.1L8 15V8.5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  note: '<path d="M5 3h10l4 4v14H5Z"/><path d="M9 11h6M9 15h6"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  palette: '<rect x="3" y="7" width="4.5" height="10" rx="1"/><rect x="9.75" y="7" width="4.5" height="10" rx="1"/><rect x="16.5" y="7" width="4.5" height="10" rx="1"/>',
  section: '<rect x="3" y="5" width="18" height="15" rx="2" stroke-dasharray="3 2.5"/><path d="M3 9h7"/>',
  pick: '<path d="m2 22 1-1h3l9-9M3 21v-3l9-9m3-6 4 4-2.5 2.5-4-4L15 3Z"/>',
  draw: '<path d="M4 20c3-1 4-5 7-9s5-6 7-5-1 4-3 7-3 6-1 6 3-2 4-3"/>',
  pen: '<path d="M4 20 15 9l3 3L7 23H4Z" transform="translate(0 -3)"/><path d="m15 6 3-3 3 3-3 3"/>',
  redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9H10a5.5 5.5 0 0 0 0 11h5"/>',
  cut: '<circle cx="6" cy="7" r="2.6"/><circle cx="6" cy="17" r="2.6"/><path d="M8.2 8.5 20 17M8.2 15.5 20 7"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  multi: '<path d="M4 8V5a1 1 0 0 1 1-1h3M12 4h2M4 12v2M4 17v2a1 1 0 0 0 1 1h2M18 4h1a1 1 0 0 1 1 1v2"/><path d="m10 15 3 3 7-7"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  shard: '<path d="M12 2 6 7l1.5 11L11 22h3l3-4 1-10Z"/><path d="m6 7 7 3 5-2M13 10l1 12"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11H9"/>',
  erase: '<path d="M8 20h12M4.5 15.5 14 6l5 5-7.5 7.5a2 2 0 0 1-2.8 0L4.5 18.3a2 2 0 0 1 0-2.8Z"/>'
};
const TOOLS = [['select', 'Move', 'V'], ['hand', 'Hand (hold Space)', ''], '|', ['upload', 'Add files', 'U'], ['note', 'Note', ''], ['text', 'Text', 'T'], ['link', 'Link', 'L'], ['palette', 'Palette', 'P'], ['section', 'Section', 'S'], ['draw', 'Draw', 'D'], '|', ['pick', 'Colour picker', 'I'], ['cut', 'Cut wires (hold K)', ''], '|', ['add', 'Add anything (Shift A)', ''], ['multi', 'Select several', ''], ['more', 'More', '']];
const TOUCH_ONLY = ['cut', 'add', 'multi', 'more'];
function renderTools() {
  $('#tools').innerHTML = TOOLS.map(t => t === '|' ? '<span class="tsep"></span>' :
    `<button class="tb ${tool === t[0] || (t[0] === 'multi' && multi) ? 'on' : ''}${TOUCH_ONLY.includes(t[0]) ? ' to' : ''}" data-tool="${t[0]}" title="${t[1]}${t[2] ? ' (' + t[2] + ')' : ''}" aria-label="${t[1]}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[t[0]]}</svg><span class="k">${t[2]}</span></button>`).join('');
  if (readOnly) $('#tools').innerHTML = ['select', 'hand'].map(k => { const t = TOOLS.find(x => x[0] === k); return `<button class="tb ${tool === k ? 'on' : ''}" data-tool="${k}" title="${t[1]}${t[2] ? ' (' + t[2] + ')' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg><span class="k">${t[2]}</span></button>`; }).join('');
}
$('#tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
function setTool(t) {
  if (t === 'upload') { $('#fileIn').click(); return; }
  if (readOnly && !['select', 'hand'].includes(t)) return;
  if (t === 'add') { openAdd(-1, -1); overTool('add'); return; }
  if (t === 'more') { openMore(); return; }
  if (t === 'multi') { multi = !multi; if (multi) toast('Tap things to select them, or drag a box around them.'); t = 'select'; } else if (t !== 'select') multi = false;
  if (tool === 'draw' && t !== 'draw') { sketchId = null; cancelInk(); }
  tool = t;
  vp.className = 'tool-' + (['note', 'text', 'link', 'palette', 'section'].includes(t) ? 'place' : t) + (t === 'draw' && pen.mode === 'erase' ? ' erasing' : '');
  if (board) applyLook();
  $('#tip').hidden = true;
  if (t === 'draw') { const one = sel.size === 1 ? byId([...sel][0]) : null; if (one && one.type === 'palette' && one.colors && one.colors.length) pen.swatches = one.colors.slice(0, 8); if (one && one.type === 'draw') sketchId = one.id; }
  renderTools(); renderDrawbar(); renderActs();
}
const FILE_ACCEPT = $('#fileIn').accept;
let addAt = null;
$('#fileIn').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; e.target.accept = FILE_ACCEPT; addFiles(fs, addAt || undefined); addAt = null; });

/* ============================== pointer interaction ============================== */
let drag = null, space = false, multi = false;
const pointers = new Map();
function nodeAt(e) { const el = e.target.closest && e.target.closest('.node'); return el ? byId(el.dataset.id) : null; }

vp.addEventListener('pointerdown', e => {
  if (!board) return;
  if (grab) { e.preventDefault(); if (e.button === 2) cancelGrab(); else endGrab(); return; }
  if (!$('#addmenu').hidden) closeAdd();
  if (!readOnly && ((e.button === 2 && e.ctrlKey) || (e.button === 0 && (knifeKey || (tool === 'cut' && !pointers.size))))) { try { vp.setPointerCapture(e.pointerId); } catch (er) { } drag = { mode: 'knife', pts: [{ x: e.clientX, y: e.clientY }] }; pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); return; }
  if (e.pointerType === 'pen') notePen();
  if (tool === 'draw' && !readOnly) { if (!picker.hidden) closePicker(); drawDown(e); return; }
  if (!picker.hidden && !picker.contains(e.target)) closePicker();
  $('#menu').hidden = true;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  /* a second finger turns whatever the first one began into pan and zoom */
  if (pointers.size === 2 && drag) { if (drag.mode === 'move') { drag.items.forEach(o => { o.m.x = o.x; o.m.y = o.y; renderNode(o.m); }); renderWires(); } if (drag.mode === 'marquee') { $('#marquee').hidden = true; sel = drag.base; renderAll(); } if (drag.mode === 'knife') inkSvg.innerHTML = ''; if (drag.mode === 'wire') { tempWire = null; vp.classList.remove('wiring'); renderWires(); } if (drag.mode === 'resize') { const { n, w, h } = drag; n.w = w; n.h = h; renderNode(n); renderWires(); } }
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, z: view.z, vx: view.x, vy: view.y }; return; }
  const editing = e.target.closest && e.target.closest('[contenteditable=true]');
  if (editing) return;
  const sock = e.target.closest && e.target.closest('.sock');
  const rz = e.target.closest && e.target.closest('.rz');
  const n = nodeAt(e);
  const hit = e.target.dataset && e.target.dataset.e;
  if (e.target.closest && e.target.closest('a[href]') && tool === 'select') return;
  try { vp.setPointerCapture(e.pointerId); } catch (er) { }
  if (e.button === 1 || space || tool === 'hand' || (e.button === 0 && e.altKey && !n)) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; vp.classList.add('panning'); return; }
  if (e.button !== 0) return;
  if (readOnly) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; vp.classList.add('panning'); return; }
  if (tool === 'pick') {
    if (n && (n.type === 'image' || n.type === 'video')) sampleAt(n, e.clientX, e.clientY).then(hex => applyPicked(hex, n, toWorld(e.clientX, e.clientY))).catch(() => toast('That image hasn’t loaded yet.'));
    else if (n && n.type === 'color') applyPicked(n.hex, null, toWorld(e.clientX, e.clientY));
    else if (n && n.type === 'palette') { const sw = e.target.closest('[data-hex]'); if (sw) applyPicked(sw.dataset.hex, null, toWorld(e.clientX, e.clientY)); }
    else toast('Click on an image or video to pick a colour from it.');
    return;
  }
  if (['note', 'text', 'link', 'palette', 'section'].includes(tool)) { drag = { mode: 'place', type: tool }; return; }   // placed on release, so a tap may open the keyboard
  if (sock && n) {
    const sid = sock.dataset.sid || null;
    if (sock.dataset.s === 'in') {
      /* pulling a wire off an input picks it up from its source, like Blender */
      const ex = sid && board.edges.find(ed => ed.to === n.id && ed.ts === sid);
      if (ex) { board.edges = board.edges.filter(ed => ed !== ex); drag = { mode: 'wire', from: byId(ex.from), fsid: ex.fs, rev: false }; }
      else drag = { mode: 'wire', from: n, fsid: sid, rev: true };
    } else drag = { mode: 'wire', from: n, fsid: sid, rev: false };
    const p = sockPos(drag.from, drag.rev ? 'in' : 'out', drag.fsid);
    vp.classList.add('wiring');
    tempWire = { a: p, b: p, col: TYPES[drag.from.type].hex }; renderWires(); return;
  }
  if (rz && n) { drag = { mode: 'resize', n, sx: e.clientX, sy: e.clientY, w: n.w, h: n.h, ar: n.ar ? n.ar : null }; return; }
  if (n) {
    const had = multi && sel.has(n.id);
    if (!sel.has(n.id)) select([n.id], e.shiftKey || multi); else if (e.shiftKey) { sel.delete(n.id); select([...sel]); return; }
    const moving = board.nodes.filter(m => sel.has(m.id));
    /* sections carry whatever sits inside them */
    moving.filter(m => m.type === 'section').forEach(s => board.nodes.forEach(m => { if (m !== s && !sel.has(m.id) && m.x >= s.x && m.y >= s.y && m.x + m.w <= s.x + s.w && m.y + m.h <= s.y + s.h && !moving.includes(m)) moving.push(m); }));
    if (e.altKey) { duplicate(moving, 0, 0); }
    drag = { mode: 'move', sx: e.clientX, sy: e.clientY, items: board.nodes.filter(m => sel.has(m.id) || moving.includes(m)).map(m => ({ m, x: m.x, y: m.y })), moved: false, drop: had && n.id };
    return;
  }
  if (hit) { selEdge = hit; sel.clear(); board.nodes.forEach(renderNode); renderWires(); renderInspector(); return; }
  if (!e.shiftKey && !multi) { sel.clear(); selEdge = null; board.nodes.forEach(renderNode); renderWires(); renderInspector(); }
  if (e.pointerType === 'touch' && !multi) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; vp.classList.add('panning'); return; }
  const p = toWorld(e.clientX, e.clientY);
  drag = { mode: 'marquee', p, base: new Set(sel) };
});

vp.addEventListener('pointermove', e => {
  if (tool === 'draw' && (ink || gest.size)) { drawMove(e); return; }
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (tool === 'pick' && !drag) pickHover(e);
  if (!drag) return;
  if (drag.mode === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const z = clamp(drag.z * d / drag.d, 0.08, 4), r = vp.getBoundingClientRect();
    view.z = z; view.x = cx - r.left - (drag.cx - r.left - drag.vx) * (z / drag.z); view.y = cy - r.top - (drag.cy - r.top - drag.vy) * (z / drag.z);
    applyView(); return;
  }
  if (drag.mode === 'pan') { view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy; applyView(); return; }
  if (drag.mode === 'knife') {
    drag.pts.push({ x: e.clientX, y: e.clientY });
    const r = vp.getBoundingClientRect();
    inkSvg.innerHTML = `<path class="knife" d="M${drag.pts.map(p => (p.x - r.left).toFixed(1) + ' ' + (p.y - r.top).toFixed(1)).join('L')}"/>`;
    return;
  }
  if (drag.mode === 'move') {
    const dx = (e.clientX - drag.sx) / view.z, dy = (e.clientY - drag.sy) / view.z;
    if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
    drag.items.forEach(o => { o.m.x = Math.round(o.x + dx); o.m.y = Math.round(o.y + dy); renderNode(o.m); });
    renderWires(); return;
  }
  if (drag.mode === 'resize') {
    const n = drag.n, dx = (e.clientX - drag.sx) / view.z, dy = (e.clientY - drag.sy) / view.z;
    n.w = Math.max(80, Math.round(drag.w + dx));
    if (drag.ar && !e.shiftKey) n.h = Math.round(n.w / drag.ar + HDR + rowsH(n)); else n.h = Math.max(n.type === 'text' ? 30 : 60, Math.round(drag.h + dy));
    if (n.type === 'text') { n.size = Math.round(clamp((n.size || 44) * (n.w / (drag.lastW || drag.w)), 12, 220)); drag.lastW = n.w; els.get(n.id).sig = null; }
    renderNode(n); renderWires(); return;
  }
  if (drag.mode === 'wire') {
    const p = toWorld(e.clientX, e.clientY);
    if (drag.rev) tempWire.a = p; else tempWire.b = p;
    nodesEl.querySelectorAll('.hover-target').forEach(x => x.classList.remove('hover-target'));
    const t = document.elementFromPoint(e.clientX, e.clientY); const tn = t && t.closest('.node');
    if (tn && tn.dataset.id !== drag.from.id && !tn.classList.contains('t-section')) tn.classList.add('hover-target');
    renderWires(); return;
  }
  if (drag.mode === 'marquee') {
    const q = toWorld(e.clientX, e.clientY), x0 = Math.min(drag.p.x, q.x), y0 = Math.min(drag.p.y, q.y), x1 = Math.max(drag.p.x, q.x), y1 = Math.max(drag.p.y, q.y);
    const m = $('#marquee'); m.hidden = false;
    m.style.left = x0 * view.z + view.x + 'px'; m.style.top = y0 * view.z + view.y + 'px'; m.style.width = (x1 - x0) * view.z + 'px'; m.style.height = (y1 - y0) * view.z + 'px';
    sel = new Set(drag.base);
    board.nodes.forEach(n => { const inside = n.type === 'section' ? (n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + n.h <= y1) : (n.x < x1 && n.x + n.w > x0 && n.y < y1 && n.y + n.h > y0); if (inside) sel.add(n.id); });
    board.nodes.forEach(n => els.get(n.id).el.classList.toggle('sel', sel.has(n.id)));
  }
});

function endDrag(e) {
  if (tool === 'draw' && (ink || gest.has(e.pointerId))) { drawUp(e); return; }
  pointers.delete(e.pointerId);
  if (!drag) return;
  const d = drag; drag = null;
  vp.classList.remove('panning');
  if (d.mode === 'pan' || d.mode === 'pinch') { viewChanged(); return; }
  if (d.mode === 'knife') { inkSvg.innerHTML = ''; cutWires(d.pts.map(p => toWorld(p.x, p.y))); return; }
  if (d.mode === 'place') { if (e.type === 'pointerup') placeNode(d.type, toWorld(e.clientX, e.clientY)); return; }
  if (d.mode === 'move') { if (d.moved) commit(); else if (d.drop) { sel.delete(d.drop); select([...sel]); } return; }
  if (d.mode === 'resize') { commit(); return; }
  if (d.mode === 'wire') {
    nodesEl.querySelectorAll('.hover-target').forEach(x => x.classList.remove('hover-target'));
    tempWire = null; vp.classList.remove('wiring');
    const t = document.elementFromPoint(e.clientX, e.clientY); const tn = t && t.closest('.node');
    if (tn) {
      const other = byId(tn.dataset.id), ts = t.closest('.sock'), osid = ts ? ts.dataset.sid || null : null, oside = ts ? ts.dataset.s : null;
      if (d.rev) link(other, oside === 'out' ? osid : null, d.from, d.fsid);
      else link(d.from, d.fsid, other, oside === 'in' ? osid : null);
    }
    renderWires(); commit(); return;
  }
  if (d.mode === 'marquee') { $('#marquee').hidden = true; select([...sel]); }
}
vp.addEventListener('pointerup', endDrag);
vp.addEventListener('contextmenu', e => e.preventDefault());
vp.addEventListener('pointercancel', endDrag);

/* Safari on the iPad doesn't reliably send double-clicks from taps, so two quick taps in one place count as one */
let tap = null, tapped = 0;
vp.addEventListener('pointerdown', e => {
  const a = document.activeElement; if (isTyping(a) && !a.contains(e.target)) a.blur();
  if (e.pointerType !== 'mouse') tap = { x: e.clientX, y: e.clientY, t: Date.now(), last: tap && tap.end ? tap : null };
}, true);
vp.addEventListener('pointerup', e => {
  if (!tap || tap.end || e.pointerType === 'mouse') return;
  const near = o => Math.hypot(e.clientX - o.x, e.clientY - o.y) < 24;
  if (pointers.size || !near(tap) || Date.now() - tap.t > 300) { tap = null; return; }
  if (tap.last && near(tap.last) && Date.now() - tap.last.end < 350) { tap = null; tapped = Date.now(); if (tool === 'select' && !multi) openAt(e); return; }
  tap.end = Date.now(); tap.last = null;
});
vp.addEventListener('dblclick', e => { if (Date.now() - tapped > 600 && tool === 'select' && !multi) openAt(e); });
function openAt(ev) {
  /* the canvas captures the pointer while dragging, so find what is really under it */
  const tg = document.elementFromPoint(ev.clientX, ev.clientY) || ev.target;
  const e = { target: tg };
  const n = nodeAt(e); if (!n || readOnly) return;
  const sl = tg.closest('.sl'); if (sl) return editSocket(n, sl.dataset.side, sl.dataset.sid, sl);
  if (tg.closest('.nh')) return editTitle(n);
  if (n.type === 'note' || n.type === 'text') return editText(n);
  if (n.type === 'palette') { const sw = e.target.closest('[data-i]'); if (sw) { select([n.id]); setTimeout(() => { const b = insp.querySelector(`[data-sw="${sw.dataset.i}"]`); if (b) b.click(); }, 20); } }
  if (n.type === 'color') { select([n.id]); setTimeout(() => { const b = $('#iBig'); if (b) b.click(); }, 20); }
  if (n.type === 'image' && !tg.closest('.pick')) startCrop(n);
}

/* ============================== crop ============================== */
let crop = null;   // {n, el, full:{x,y,w,h} in world units, r:{x,y,w,h} fractions}
function startCrop(n, whole) {
  if (readOnly || crop || n.collapsed) return;
  const im = els.get(n.id) && els.get(n.id).body.querySelector('img');
  if (!im || !im.naturalWidth) return toast('That image hasn’t loaded yet.');
  const c = n.crop || { x: 0, y: 0, w: 1, h: 1 }, top = n.y + HDR + outsH(n), bh = n.h - HDR - rowsH(n);
  /* the whole picture, at the size it has on the board now, lined up with the part that shows */
  const fw = n.w / c.w, fh = n.crop ? bh / c.h : fw * im.naturalHeight / im.naturalWidth;
  const full = { x: n.x - c.x * fw, y: top - c.y * fh, w: fw, h: fh };
  if (whole) { crop = { n, full, r: { x: 0, y: 0, w: 1, h: 1 } }; return endCrop(true); }
  setTool('select'); select([n.id]); actsEl.hidden = true;
  const el = document.createElement('div'); el.id = 'crop';
  el.style.cssText = `left:${full.x}px;top:${full.y}px;width:${fw}px;height:${fh}px`;
  el.innerHTML = `<img alt="" draggable="false" src="${esc(im.currentSrc || im.src)}"><div class="shade"><b></b></div><div class="cbox">${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(d => `<i data-d="${d}"></i>`).join('')}</div>`;
  world.appendChild(el);
  const bar = document.createElement('div'); bar.id = 'cropBar'; bar.className = 'glass';
  bar.innerHTML = '<span>Drag the edges to crop</span><button class="btn" data-c="reset">Reset</button><button class="btn" data-c="no">Cancel</button><button class="btn pri" data-c="ok">Done</button>';
  $('#app').appendChild(bar);
  crop = { n, el, bar, full, r: { ...c } };
  bar.onclick = e => { const a = e.target.dataset.c; if (a === 'ok') endCrop(true); if (a === 'no') endCrop(false); if (a === 'reset') { crop.r = { x: 0, y: 0, w: 1, h: 1 }; paintCrop(); } };
  let g = null;
  el.onpointerdown = e => {
    e.stopPropagation(); if (e.button || g) return;
    const d = e.target.dataset.d || (e.target.closest('.cbox') ? 'move' : ''); if (!d) return;
    el.setPointerCapture(e.pointerId); g = { id: e.pointerId, d, sx: e.clientX, sy: e.clientY, r: { ...crop.r } };
  };
  el.onpointermove = e => {
    if (!g || e.pointerId !== g.id) return; e.stopPropagation();
    const dx = (e.clientX - g.sx) / view.z / full.w, dy = (e.clientY - g.sy) / view.z / full.h, o = g.r, mw = Math.min(1, 24 / full.w), mh = Math.min(1, 24 / full.h), q = { ...o };
    if (g.d === 'move') { q.x = clamp(o.x + dx, 0, 1 - o.w); q.y = clamp(o.y + dy, 0, 1 - o.h); }
    else {
      if (g.d.includes('w')) { q.x = clamp(o.x + dx, 0, o.x + o.w - mw); q.w = o.x + o.w - q.x; }
      if (g.d.includes('e')) q.w = clamp(o.w + dx, mw, 1 - o.x);
      if (g.d.includes('n')) { q.y = clamp(o.y + dy, 0, o.y + o.h - mh); q.h = o.y + o.h - q.y; }
      if (g.d.includes('s')) q.h = clamp(o.h + dy, mh, 1 - o.y);
    }
    crop.r = q; paintCrop();
  };
  el.onpointerup = el.onpointercancel = e => { if (g && e.pointerId === g.id) g = null; e.stopPropagation(); };
  el.ondblclick = e => { e.stopPropagation(); endCrop(true); };
  paintCrop();
}
function paintCrop() {
  if (!crop || !crop.el) return;
  const { r, el } = crop, b = el.querySelector('.cbox');
  b.style.cssText = el.querySelector('.shade b').style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`;
  el.style.setProperty('--k', 1 / view.z);
}
function endCrop(ok) {
  if (!crop) return;
  const { n: was, el, bar, full, r } = crop; crop = null; renderActs();
  if (el) el.remove(); if (bar) bar.remove();
  const n = byId(was.id); if (!ok || !n) return;
  if (r.w > .999 && r.h > .999) delete n.crop; else n.crop = { x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4) };
  const w = r.w * full.w, h = r.h * full.h;
  n.x = Math.round(full.x + r.x * full.w); n.y = Math.round(full.y + r.y * full.h - HDR - outsH(n)); n.w = Math.round(w); n.h = Math.round(h + HDR + rowsH(n)); n.ar = w / h;
  renderNode(n); renderWires(); renderInspector(); commit();
}
vp.addEventListener('pointerdown', e => { if (crop && !e.target.closest('#crop')) endCrop(true); }, true);
vp.addEventListener('click', e => {
  const tg = document.elementFromPoint(e.clientX, e.clientY); const sw = tg && tg.closest('.pal-row [data-hex]');
  if (sw && tool === 'select' && e.detail === 1 && (e.metaKey || e.ctrlKey)) copyText(sw.dataset.hex.toUpperCase());
});

vp.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) { zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0035))); return; }
  const k = e.deltaMode ? 20 : 1;
  view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
  view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
  applyView(); viewChanged();
}, { passive: false });

let pickT = 0;
function pickHover(e) {
  const tip = $('#tip'); const n = nodeAt(e);
  if (!n || (n.type !== 'image' && n.type !== 'video')) { tip.hidden = true; return; }
  const now = performance.now(); if (now - pickT < 40) return; pickT = now;
  sampleAt(n, e.clientX, e.clientY).then(hex => {
    tip.hidden = false; tip.innerHTML = `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${hex};margin-right:6px;vertical-align:-1px;border:1px solid #fff4"></span>${hex.toUpperCase()}`;
    tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 14 + 'px';
  }).catch(() => { });
}

/* ============================== drawing ==============================
   Stylus first. Once the iPad reports a stylus (pointerType "pen": Apple Pencil and the many
   cheaper styluses that work like one), only the stylus draws: fingers and palms never leave
   marks, two fingers pan and pinch. With a plain rubber-tip stylus or a finger, touch draws, but a
   large contact (a palm), or any extra touch once a stroke is under way, is ignored. */
const pen = { color: '#ecebe8', size: 4, mode: 'pen', gem: 'emerald', lay: 'out', big: 60, swatches: ['#ecebe8', '#1f1f1d', '#d97757', '#6c9cff', '#63c763', '#c7c729'], stylusOnly: !!lsGet('moodboard-pen') };
let ink = null, sketchId = null, lastPen = 0;
const gest = new Map();
let gestStart = null;
function notePen() { lastPen = Date.now(); if (!lsGet('moodboard-pen')) { lsSet('moodboard-pen', 1); pen.stylusOnly = true; renderDrawbar(); toast('Stylus detected: only the stylus draws now. Use two fingers to pan and zoom.'); } }
const isPalm = e => e.pointerType === 'touch' && ((e.width || 0) > 34 || (e.height || 0) > 34);
const inkSvg = $('#ink');

function drawDown(e) {
  if (e.button > 0) return;
  try { vp.setPointerCapture(e.pointerId); } catch (er) { }
  if (e.pointerType === 'touch') {
    if (isPalm(e)) return;
    const penNear = Date.now() - lastPen < 600;
    if (pen.stylusOnly || penNear || (ink && ink.type !== 'touch')) { addGesture(e); return; }
    if (ink && ink.type === 'touch') {
      /* a second finger right after the first means pan/zoom, not a stroke */
      if (Date.now() - ink.t0 < 160 && ink.pts.length < 12) { const first = { pointerId: ink.id, clientX: ink.sx, clientY: ink.sy }; cancelInk(); addGesture(first); addGesture(e); }
      return;
    }
    if (gest.size) { addGesture(e); return; }
  } else if (gest.size) { gest.clear(); gestStart = null; }
  ink = { id: e.pointerId, type: e.pointerType, t0: Date.now(), sx: e.clientX, sy: e.clientY, pts: [], erased: new Set(), seed: Math.random() * 1e6 | 0 };
  addInkPoint(e);
}
function addGesture(e) {
  gest.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gest.size === 2) { const [a, b] = [...gest.values()]; gestStart = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, z: view.z, vx: view.x, vy: view.y }; }
}
function drawMove(e) {
  if (gest.has(e.pointerId)) {
    gest.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gest.size >= 2 && gestStart) {
      const [a, b] = [...gest.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = vp.getBoundingClientRect();
      const z = clamp(gestStart.z * d / gestStart.d, 0.08, 4);
      view.x = cx - r.left - (gestStart.cx - r.left - gestStart.vx) * (z / gestStart.z);
      view.y = cy - r.top - (gestStart.cy - r.top - gestStart.vy) * (z / gestStart.z);
      view.z = z; applyView();
    }
    return;
  }
  if (!ink || e.pointerId !== ink.id) return;
  if (e.pointerType === 'pen') lastPen = Date.now();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  (evs.length ? evs : [e]).forEach(addInkPoint);
}
function addInkPoint(e) {
  const w = toWorld(e.clientX, e.clientY);
  const last = ink.pts[ink.pts.length - 1];
  if (last && Math.hypot(w.x - last.x, w.y - last.y) < 0.6 / view.z) return;
  ink.pts.push(w);
  if (pen.mode === 'erase') { eraseAt(w); return; }
  if (pen.mode === 'move') { dragShard(w); return; }
  if (pen.mode === 'shard') { if (!ink.raf) ink.raf = requestAnimationFrame(showShards); return; }
  const r = vp.getBoundingClientRect();
  const flat = []; ink.pts.forEach(p => flat.push(p.x, p.y));
  inkSvg.innerHTML = `<path d="${smoothPath(flat, view.z, view.z, view.x, view.y)}" stroke="${esc(pen.color)}" stroke-width="${pen.size * view.z}"/>`;
}
function drawUp(e) {
  if (gest.has(e.pointerId)) { gest.delete(e.pointerId); if (gest.size < 2) gestStart = null; if (!gest.size) viewChanged(); return; }
  if (!ink || e.pointerId !== ink.id) return;
  if (e.pointerType === 'pen') lastPen = Date.now();
  const st = ink; ink = null; inkSvg.innerHTML = '';
  if (pen.mode === 'erase') { if (st.erased.size) { st.erased.forEach(id => { const n = byId(id); if (n) normaliseSketch(n); }); commit(); } return; }
  if (pen.mode === 'move') { if (st.held && st.pts.length > 1) { normaliseSketch(st.held.n); commit(); } return; }
  if (!st.pts.length) return;
  if (pen.mode === 'shard') { paintShards({ pts: st.pts, lay: pen.lay, big: pen.big, gem: pen.gem, seed: st.seed, flip: false }); return; }
  addStroke(simplify(st.pts, 0.7 / view.z));
}
function cancelInk() {
  if (ink && ink.held) { const h = ink.held; h.st.p = h.p; h.st.w = h.w; redrawSketch(h.n); }
  ink = null; inkSvg.innerHTML = '';
}

/* Ramer-Douglas-Peucker, to keep stored strokes small */
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = -1;
    const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i].x - dx * pts[i].y + B.x * A.y - B.y * A.x) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
const sketchScale = n => n.w / (n.vw || 1);
function addStroke(pts) { addMarks([{ c: pen.color, w: pen.size, p: pts.flatMap(p => [p.x, p.y]) }]); }
/* marks come in canvas units and are stored in the sketch's own units */
function addMarks(marks) {
  let n = sketchId && byId(sketchId);
  const bx = marks.flatMap(m => m.p.reduce((a, v, i) => (i % 2 ? a[a.length - 1].y = v : a.push({ x: v }), a), [])).reduce((m, p) => ({ x0: Math.min(m.x0, p.x), y0: Math.min(m.y0, p.y), x1: Math.max(m.x1, p.x), y1: Math.max(m.y1, p.y) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
  /* keep adding to the sketch you're working on while you stay near it; start a new one further away */
  if (n) { const m = 260; if (bx.x1 < n.x - m || bx.x0 > n.x + n.w + m || bx.y1 < n.y - m || bx.y0 > n.y + n.h + m) n = null; }
  if (!n) n = board.nodes.find(o => o.type === 'draw' && bx.x0 >= o.x && bx.x1 <= o.x + o.w && bx.y0 >= o.y && bx.y1 <= o.y + o.h);
  if (!n) { n = addNode({ type: 'draw', title: 'Sketch', strokes: [], vw: 1, vh: 1, x: bx.x0, y: bx.y0 - HDR, w: 1, h: 1 + HDR }); }
  sketchId = n.id;
  const s = sketchScale(n), ox = n.x, oy = n.y + HDR + outsH(n);
  n.strokes = [...(n.strokes || []), ...marks.map(m => ({ ...m, w: +(m.w / s).toFixed(2), p: m.p.map((v, i) => +((v - (i % 2 ? oy : ox)) / s).toFixed(1)) }))];
  normaliseSketch(n);
  commit();
}
/* fit the sketch node snugly around its strokes, keeping them where they are on the canvas */
function normaliseSketch(n) {
  if (!n.strokes || !n.strokes.length) { board.nodes = board.nodes.filter(o => o !== n); board.edges = board.edges.filter(e => e.from !== n.id && e.to !== n.id); if (sketchId === n.id) sketchId = null; renderAll(); return; }
  const s = sketchScale(n), pad = 8 / s;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  n.strokes.forEach(st => { for (let i = 0; i < st.p.length; i += 2) { const h = st.w / 2; x0 = Math.min(x0, st.p[i] - h); x1 = Math.max(x1, st.p[i] + h); y0 = Math.min(y0, st.p[i + 1] - h); y1 = Math.max(y1, st.p[i + 1] + h); } });
  const dx = pad - x0, dy = pad - y0;
  n.strokes.forEach(st => { for (let i = 0; i < st.p.length; i += 2) { st.p[i] = +(st.p[i] + dx).toFixed(1); st.p[i + 1] = +(st.p[i + 1] + dy).toFixed(1); } });
  n.x -= dx * s; n.y -= dy * s;
  n.vw = +(x1 - x0 + pad * 2).toFixed(1); n.vh = +(y1 - y0 + pad * 2).toFixed(1);
  n.w = Math.max(24, n.vw * s); n.h = Math.max(24, n.vh * s) + HDR + rowsH(n); n.ar = n.vw / n.vh;
  const rec = els.get(n.id); if (rec) rec.sig = null;
  renderNode(n); renderWires(); renderInspector();
}
function eraseAt(w) {
  const r = 9 / view.z;
  board.nodes.forEach(n => {
    if (n.type !== 'draw' || w.x < n.x - r || w.x > n.x + n.w + r || w.y < n.y - r || w.y > n.y + n.h + r) return;
    const s = sketchScale(n), lx = (w.x - n.x) / s, ly = (w.y - n.y - HDR - outsH(n)) / s, lr = r / s;
    const before = n.strokes.length;
    n.strokes = n.strokes.filter(st => {
      for (let i = 0; i < st.p.length; i += 2) {
        const ax = st.p[i], ay = st.p[i + 1], bx = st.p[i + 2] ?? ax, by = st.p[i + 3] ?? ay;
        const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1, t = clamp(((lx - ax) * vx + (ly - ay) * vy) / L2, 0, 1);
        if (Math.hypot(lx - (ax + vx * t), ly - (ay + vy * t)) < lr + st.w / 2) return false;
      }
      return true;
    });
    if (n.strokes.length !== before) { ink.erased.add(n.id); const rec = els.get(n.id); rec.sig = null; renderNode(n); }
  });
}

/* ============================== shard brush ==============================
   Paints crystals from the direction of the stroke alone: no pressure or tilt, because cheap pencils don't send any.
   A short stroke is one shard, drawn from its foot to its tip. Every run of a zigzag is one shard. A long line is a
   row of them, lying along it, standing out from it, or both. A shard is a stroke with two points (foot, tip), a
   width `w`, a crystal `g` and a mirror flag `f`, so erasing, scaling and saving treat it like any other stroke. */
const GEMS = { sunbeam: 'Sunbeam', emerald: 'Emerald', shadow: 'Shadowshard', rainbow: 'Rainbow', quartz: 'Quartz' }, GEM_W = 263, GEM_H = 560;
const gemOf = g => Object.hasOwn(GEMS, g) ? g : 'quartz';
/* each picture is loaded once and reused, so nothing flickers while painting */
function shardUse(st) {
  if (!$('#gems')) document.body.insertAdjacentHTML('beforeend', `<svg id="gems" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.keys(GEMS).map(g => `<image id="gem-${g}" href="shards/${g}.webp" x="${-GEM_W / 2}" y="${-GEM_H}" width="${GEM_W}" height="${GEM_H}" preserveAspectRatio="none"/>`).join('')}</defs></svg>`);
  const [x, y, tx, ty] = st.p, L = Math.hypot(tx - x, ty - y), a = Math.atan2(ty - y, tx - x) * 180 / Math.PI + 90;
  return `<use href="#gem-${gemOf(st.g)}" transform="translate(${+x} ${+y}) rotate(${a.toFixed(1)}) scale(${((st.f ? -1 : 1) * st.w / GEM_W).toFixed(4)} ${(L / GEM_H).toFixed(4)})"/>`;
}
/* evenly spaced points along a stroke */
function evenly(pts, step) {
  const out = [pts[0]]; let last = pts[0];
  for (const p of pts) { let d; while ((d = Math.hypot(p.x - last.x, p.y - last.y)) >= step) { last = { x: last.x + (p.x - last.x) * step / d, y: last.y + (p.y - last.y) * step / d }; out.push(last); } }
  return out;
}
/* which side of a line is outside: away from the middle of a curve, upwards for a straight one. 1 = left of the direction of travel */
function outside(q) {
  let A = 0, len = 0; const a = q[0], b = q[q.length - 1];
  q.forEach((p, i) => { const n = q[(i + 1) % q.length]; A += (p.x * n.y - n.x * p.y) / 2; if (i < q.length - 1) len += Math.hypot(n.x - p.x, n.y - p.y); });
  if (Math.abs(A) > 0.02 * len * len) return A > 0 ? 1 : -1;
  const dx = b.x - a.x, dy = b.y - a.y;
  return (Math.abs(dx) > 0.3 * Math.abs(dy) ? dx : dy) >= 0 ? 1 : -1;
}
function layShards({ pts, lay, big, gem, seed, flip }) {
  const rnd = (i, k) => { const v = Math.sin((seed % 9973) + i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const shard = (x, y, a, L, i) => ({ g: gem, f: rnd(i, 7) > .5 ? 1 : 0, w: L * (.36 + .16 * rnd(i, 8)), p: [x, y, x + Math.cos(a) * L, y + Math.sin(a) * L] });
  const from = (a, b, i) => shard(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), Math.hypot(b.x - a.x, b.y - a.y), i);
  const step = big / 10, q = evenly(pts, step), n = q.length, end = pts[pts.length - 1], far = Math.hypot(end.x - pts[0].x, end.y - pts[0].y);
  if (n < 3) return [shard(pts[0].x, pts[0].y, -Math.PI / 2 + (rnd(0, 1) - .5) * .5 + (flip ? Math.PI : 0), big * .8, 0)];   // a tap
  /* sharp turns split a scribble into runs */
  const K = 2, turn = i => { const a = q[i - K], b = q[i], c = q[i + K], v = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(v), Math.cos(v))); };
  const cuts = [0];
  for (let i = K; i < n - K; i++) { const t = turn(i); if (t > 1.7 && i - cuts[cuts.length - 1] > K && t >= (i + 1 < n - K ? turn(i + 1) : 0)) cuts.push(i); }
  cuts.push(n - 1);
  const out = [];
  if (cuts.length > 3) {
    const runs = cuts.slice(1).map((c, i) => [q[cuts[i]], q[c]]), mid = runs.map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })), side = outside(mid) * (flip ? -1 : 1);
    let was = null;
    runs.forEach(([a, b], i) => {
      const L = Math.hypot(b.x - a.x, b.y - a.y), m = mid[i], u = mid[Math.max(0, i - 2)], v = mid[Math.min(mid.length - 1, i + 2)];
      if (L < big * .2 || (was && Math.hypot(m.x - was.x, m.y - was.y) < L * .12)) return;
      was = m;
      out.push(((b.x - a.x) * (v.y - u.y) - (b.y - a.y) * (v.x - u.x)) * side > 0 ? from(a, b, i) : from(b, a, i));
    });
    return out;
  }
  if ((n - 1) * step < big * 1.8 && far > big * .2) return [flip ? from(end, pts[0], 0) : from(pts[0], end, 0)];
  const side = outside(q) * (flip ? -1 : 1), total = (n - 1) * step;
  const at = s => { const i = clamp(Math.round(s / step), 0, n - 1), a = q[Math.max(0, i - 4)], b = q[Math.min(n - 1, i + 4)]; return { ...q[i], a: Math.atan2(b.y - a.y, b.x - a.x) }; };
  const small = s => { const t = clamp(Math.min(s, total - s) / (big * 1.6), 0, 1); return .45 + .55 * t * (2 - t); };   // rows start and end small
  const lying = (size, gap, id) => { const row = []; for (let s = size * .3, i = id; s < total; i++) { const p = at(s), L = size * (.75 + .5 * rnd(i, 1)) * small(s), a = p.a + (rnd(i, 2) - .5) * .45 + (flip ? Math.PI : 0), o = (rnd(i, 3) - .5) * size * .25; row.push(shard(p.x - Math.cos(a) * L / 2 + Math.sin(p.a) * o, p.y - Math.sin(a) * L / 2 - Math.cos(p.a) * o, a, L, i)); s += size * gap * (.8 + .4 * rnd(i, 4)); } return row; };
  const standing = (size, gap, id) => { const row = []; for (let s = 0, i = id; s <= total; i++) { const p = at(s), L = size * (.6 + .7 * rnd(i, 1)) * small(s), a = p.a - side * Math.PI / 2 + (rnd(i, 2) - .5) * .55; row.push(shard(p.x - Math.cos(a) * L * .15, p.y - Math.sin(a) * L * .15, a, L, i)); s += size * gap * (.7 + .6 * rnd(i, 4)); } return row.sort((a, b) => b.w - a.w); };
  if (lay === 'along') return lying(big, .6, 0);
  if (lay === 'out') return standing(big, .26, 0);
  return [...standing(big * .8, .3, 500), ...lying(big, .75, 0)];
}
function showShards() {
  if (!ink || pen.mode !== 'shard') return;
  ink.raf = 0;
  const l = layShards({ pts: ink.pts, lay: pen.lay, big: pen.big, gem: pen.gem, seed: ink.seed, flip: false });
  inkSvg.innerHTML = `<g transform="translate(${view.x} ${view.y}) scale(${view.z})">${l.map(shardUse).join('')}</g>`;
}
let lastLay = null;
function paintShards(o) { addMarks(layShards(o)); lastLay = { o, at: hist.stack[hist.i] }; }
/* the guess was wrong: put the last stroke's shards the other way round */
function flipShards() {
  if (!lastLay || lastLay.at !== hist.stack[hist.i]) return toast('Flip works on the shards you just painted.');
  const o = { ...lastLay.o, flip: !lastLay.o.flip }; undo(); paintShards(o);
}
const redrawSketch = n => { const rec = els.get(n.id); if (rec) rec.sig = null; renderNode(n); };
/* Move: pick up the shard under the pencil; near its tip, only the tip moves, which turns and stretches it */
function dragShard(w) {
  if (!ink.held) {
    if (ink.pts.length > 1) return;
    const r = 12 / view.z; let hit = null;
    [...board.nodes].filter(n => n.type === 'draw').sort((a, b) => (b.z || 0) - (a.z || 0)).some(n => {
      const s = sketchScale(n), x = (w.x - n.x) / s, y = (w.y - n.y - HDR - outsH(n)) / s;
      const st = [...(n.strokes || [])].reverse().find(st => { if (!st.g) return false; const [ax, ay, bx, by] = st.p, vx = bx - ax, vy = by - ay, t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1); return Math.hypot(x - ax - vx * t, y - ay - vy * t) < st.w / 2 + r / s && (hit = { t }); });
      return st && (hit = { n, st, s, p: st.p, w: st.w, tip: hit.t > .75, from: w });
    });
    ink.held = hit; return;
  }
  const { n, st, s, p, w: w0, tip, from } = ink.held, dx = (w.x - from.x) / s, dy = (w.y - from.y) / s;
  st.p = p.map((v, i) => +(v + (tip && i < 2 ? 0 : i % 2 ? dy : dx)).toFixed(1));
  if (tip) st.w = +(w0 * Math.hypot(st.p[2] - p[0], st.p[3] - p[1]) / (Math.hypot(p[2] - p[0], p[3] - p[1]) || 1)).toFixed(2);
  redrawSketch(n);
}
const LAYS = [['along', 'Lying', 'Long lines lay shards along the line'], ['out', 'Standing', 'Long lines grow shards out of the line'], ['mix', 'Both', 'Big ones lying, smaller ones standing behind']];
const shardBar = () => `${Object.entries(GEMS).map(([g, t]) => `<button class="gem ${pen.gem === g ? 'on' : ''}" data-g="${g}" title="${t}" aria-label="${t}" aria-pressed="${pen.gem === g}"><img alt="" src="shards/${g}.webp"></button>`).join('')}<span class="tsep"></span>
    ${LAYS.map(([k, t, h]) => `<button class="chip ${pen.lay === k ? 'on' : ''}" data-l="${k}" title="${h}" aria-pressed="${pen.lay === k}">${t}</button>`).join('')}<button class="chip" id="dFlip" title="Point the shards you just painted the other way">Flip</button><span class="tsep"></span>
    <input type="range" id="dBig" min="12" max="200" value="${pen.big}" aria-label="Shard size" title="Shard size">`;
function wireShardBar(bar) {
  bar.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { pen.gem = b.dataset.g; renderDrawbar(); });
  bar.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { pen.lay = b.dataset.l; renderDrawbar(); });
  $('#dFlip').onclick = flipShards;
  $('#dBig').oninput = e => { pen.big = +e.target.value; };
}

/* the floating bar above the toolbar while drawing */
function renderDrawbar() {
  const bar = $('#drawbar');
  if (tool !== 'draw') { bar.hidden = true; return; }
  bar.hidden = false;
  const ic = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  bar.innerHTML = `${[['pen', 'Pen (D)'], ['shard', 'Shard brush (B)'], ['move', 'Move a shard: drag it, or drag its tip to turn and stretch it'], ['erase', 'Eraser (E)']].map(([k, t]) => `<button class="tb ${pen.mode === k ? 'on' : ''}" data-m="${k}" title="${t}" aria-label="${t}">${ic(k)}</button>`).join('')}<button class="tb undo" id="dUndo" title="Undo" aria-label="Undo">${ic('undo')}</button><button class="tb redo" id="dRedo" title="Redo" aria-label="Redo">${ic('redo')}</button><span class="tsep"></span>
    ${pen.mode === 'shard' ? shardBar() : `${pen.swatches.map(c => `<button class="dot ${c === pen.color && pen.mode === 'pen' ? 'on' : ''}" data-c="${esc(c)}" style="background:${esc(c)}" aria-label="${esc(c)}"></button>`).join('')}<button class="dot" id="dMore" title="Pick any colour" style="background:conic-gradient(red,#ff0,lime,cyan,blue,#f0f,red)"></button><span class="tsep"></span>
    ${[2, 4, 9].map(z => `<button class="sz ${pen.size === z ? 'on' : ''}" data-z="${z}" aria-label="Size ${z}"><i style="width:${z + 3}px;height:${z + 3}px"></i></button>`).join('')}`}<span class="tsep"></span>
    <button class="chip ${pen.stylusOnly ? 'on' : ''}" id="dStylus" title="When on, fingers and palms never draw">Stylus only</button>
    <button class="chip" id="dDone">Done</button>`;
  bar.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { pen.color = b.dataset.c; pen.mode = 'pen'; setTool('draw'); });
  bar.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { pen.size = +b.dataset.z; renderDrawbar(); });
  bar.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { pen.mode = b.dataset.m; setTool('draw'); if (pen.mode === 'move') toast('Drag a shard to move it. Drag its tip to turn and stretch it.'); });
  $('#dUndo').onclick = undo; $('#dRedo').onclick = redo; paintUndo();
  if (pen.mode === 'shard') wireShardBar(bar); else $('#dMore').onclick = e => openPicker(pen.color, e.target, hex => { pen.color = hex; pen.mode = 'pen'; if (!pen.swatches.includes(hex)) pen.swatches = [hex, ...pen.swatches].slice(0, 8); });
  $('#dStylus').onclick = () => { pen.stylusOnly = !pen.stylusOnly; lsSet('moodboard-pen', pen.stylusOnly ? 1 : 0); renderDrawbar(); toast(pen.stylusOnly ? 'Only a stylus draws. Two fingers pan and zoom.' : 'Touch draws too. Two fingers pan and zoom; palms are ignored.'); };
  $('#dDone').onclick = () => setTool('select');
}
document.addEventListener('gesturestart', e => e.preventDefault());

/* ============================== drop, paste, keys ============================== */
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !readOnly) { dragDepth++; $('#drop').hidden = false; } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').hidden = true; });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  if (!board || readOnly) return;
  const p = toWorld(e.clientX, e.clientY);
  const files = [...(e.dataTransfer.files || [])];
  const t = document.elementFromPoint(e.clientX, e.clientY); const tn = t && t.closest('.node'); const target = tn && byId(tn.dataset.id);
  if (files.length && target && target.type === 'link' && kindOf(files[0]) === 'image') return setLinkThumb(target, files[0]);
  if (files.length) return addFiles(files, p);
  const txt = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (txt) pasteText(txt, p);
});
let clip = null, pasteHandled = false;
function copySel() { if (!sel.size) return; const ns = board.nodes.filter(n => sel.has(n.id)).map(clean); clip = { nodes: ns, edges: board.edges.filter(ed => sel.has(ed.from) && sel.has(ed.to)), marker: '[moodboard-nodes]' }; try { navigator.clipboard.writeText(clip.marker).catch(() => { }); } catch (er) { } toast(`Copied ${ns.length} node${ns.length > 1 ? 's' : ''}`); }
/* a tapped Paste sends no paste event, so read the clipboard; the marker means nodes were copied last */
async function pasteTap() {
  const ours = () => { mouse = { x: -1, y: -1 }; pasteClip(); };
  try {
    for (const it of await navigator.clipboard.read()) {
      const im = it.types.find(t => t.startsWith('image/'));
      if (im) return addFiles([new File([await it.getType(im)], 'pasted.' + im.split('/')[1], { type: im })], centre());
      const t = it.types.includes('text/plain') ? await (await it.getType('text/plain')).text() : '';
      if (clip && t === clip.marker) return ours();
      if (t.trim()) return pasteText(t, centre());
    }
  } catch (e) { if (clip) return ours(); return toast('The browser didn’t allow pasting. Tap Paste again and allow it.'); }
  toast('There’s nothing to paste yet.');
}
document.addEventListener('paste', e => {
  if (!board || readOnly || isTyping(e.target)) return;
  const items = [...(e.clipboardData ? e.clipboardData.files : [])];
  const txt = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
  if (items.length || txt) { e.preventDefault(); pasteHandled = true; }
  const one = sel.size === 1 ? byId([...sel][0]) : null;
  if (items.length && one && one.type === 'link' && kindOf(items[0]) === 'image') return setLinkThumb(one, items[0]);
  if (items.length) return addFiles(items, mouseWorld());
  if (txt && !(clip && txt === clip.marker)) pasteText(txt, mouseWorld());
  else if (clip) pasteClip();
});
function pasteText(txt, p) {
  txt = txt.trim();
  if (/^https?:\/\/\S+$/i.test(txt)) { const n = addNode({ type: 'link', url: txt, title: domainOf(txt), w: 280, h: 240, x: p.x - 140, y: p.y - 120 }); select([n.id]); commit(); return; }
  const hs = findHexes(txt);
  if (hs.length >= 2 && txt.replace(/#?\b[0-9a-f]{6}\b|[\s,;|-]/gi, '').length < 6) { const n = addNode({ type: 'palette', colors: hs.slice(0, 24), title: 'Palette', w: Math.max(240, Math.min(640, hs.length * 64)), h: 150, x: p.x - 160, y: p.y - 75 }); select([n.id]); commit(); return; }
  if (hs.length === 1 && txt.length <= 8) { const n = addNode({ type: 'color', hex: hs[0], title: hs[0].toUpperCase(), w: 150, h: 150, x: p.x - 75, y: p.y - 75 }); select([n.id]); commit(); return; }
  const n = addNode({ type: 'note', text: txt.slice(0, 4000), tint: NOTE_TINTS[0], title: 'Note', w: 260, h: Math.min(420, 70 + Math.ceil(txt.length / 30) * 20), x: p.x - 130, y: p.y - 60 }); select([n.id]); commit();
}
function pasteClip() {
  if (!clip) return;
  const map = {}, p = mouseWorld();
  const x0 = Math.min(...clip.nodes.map(n => n.x)), y0 = Math.min(...clip.nodes.map(n => n.y));
  const copies = clip.nodes.map(n => { const c = { ...JSON.parse(JSON.stringify(n)), id: uid(), x: p.x + n.x - x0, y: p.y + n.y - y0, z: ++topZ }; map[n.id] = c.id; return c; });
  board.nodes.push(...copies);
  clip.edges.forEach(e => { if (map[e.from] && map[e.to]) board.edges.push({ id: uid(), from: map[e.from], fs: e.fs, to: map[e.to], ts: e.ts }); });
  select(copies.map(c => c.id)); renderAll(); commit();
}
let mouse = { x: 0, y: 0 };
window.addEventListener('pointermove', e => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true });
const mouseWorld = () => { const r = vp.getBoundingClientRect(); return (mouse.x > r.left && mouse.y > r.top) ? toWorld(mouse.x, mouse.y) : centre(); };
const isTyping = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

window.addEventListener('keydown', e => {
  if (!board || isTyping(e.target)) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (crop) { if (k === 'enter' || k === 'escape') { e.preventDefault(); endCrop(k === 'enter'); } if (e.key !== ' ') return; }
  if (e.key === ' ') { if (!space) { space = true; vp.classList.add('pan'); } e.preventDefault(); return; }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 'a') { e.preventDefault(); select(board.nodes.map(n => n.id)); return; }
  if (mod && k === 'd') { e.preventDefault(); if (!readOnly && sel.size) duplicate(board.nodes.filter(n => sel.has(n.id))); return; }
  if (mod && k === 'c') { copySel(); return; }
  if (mod && k === 'v') { pasteHandled = false; setTimeout(() => { if (!pasteHandled && clip && !readOnly) pasteClip(); }, 60); return; }
  if (grab) { if (k === 'enter') endGrab(); if (k === 'escape') cancelGrab(); e.preventDefault(); return; }
  /* Blender node-editor keys */
  if (e.shiftKey && k === 'a' && !mod) { e.preventDefault(); if (!readOnly) openAdd(mouse.x, mouse.y); return; }
  if (e.shiftKey && k === 'd' && !mod) { e.preventDefault(); if (!readOnly && sel.size) { duplicate(board.nodes.filter(n => sel.has(n.id)), 0, 0); startGrab(); } return; }
  if (mod && k === 'j') { e.preventDefault(); frameSelected(); return; }
  if (e.altKey && k === 'a') { e.preventDefault(); select([]); return; }
  if (!mod && !e.altKey && !e.shiftKey) {
    if (k === 'g') { startGrab(); return; }
    if (k === 'x') { deleteSelection(); return; }
    if (k === 'a') { select(board.nodes.map(n => n.id)); return; }
    if (k === 'f') { linkSelected(); return; }
    if (k === 'h') { collapseSelected(); return; }
    if (k === 'n') { panelOff = !panelOff; renderInspector(); toast(panelOff ? 'Side panel hidden. Press N to show it.' : 'Side panel shown.'); return; }
    if (k === 'home') { fitView(); return; }
    if (k === 'f2' && sel.size === 1) { e.preventDefault(); editTitle(byId([...sel][0])); return; }
    if (k === 'k') { knifeKey = true; return; }
    if (k === 'c' && sel.size === 1) { const n = byId([...sel][0]); if (n && n.type === 'image') { startCrop(n); return; } }
  }
  if (e.code === 'NumpadDecimal' || (k === '.' && !mod)) { const ns = board.nodes.filter(n => sel.has(n.id)); if (ns.length) fitView(ns); return; }
  if (e.shiftKey && e.code === 'Digit1') { fitView(); return; }
  if (e.shiftKey && e.code === 'Digit2') { const ns = board.nodes.filter(n => sel.has(n.id)); if (ns.length) fitView(ns); return; }
  if (e.shiftKey && e.code === 'Digit0') { const r = vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1); return; }
  if (k === '=' || k === '+') { zoomBy(1.2); return; }
  if (k === '-' || k === '_') { zoomBy(1 / 1.2); return; }
  if (k === 'backspace' || k === 'delete') { e.preventDefault(); deleteSelection(); return; }
  if (k === 'escape') { if (!picker.hidden) closePicker(); else if (tool !== 'select') setTool('select'); else select([]); $('#menu').hidden = true; return; }
  if (k === 'enter' && sel.size === 1) { const n = byId([...sel][0]); if (n.type === 'note' || n.type === 'text') { e.preventDefault(); editText(n); } return; }
  if (e.key.startsWith('Arrow') && sel.size && !readOnly) { e.preventDefault(); const st = e.shiftKey ? 10 : 1; board.nodes.filter(n => sel.has(n.id)).forEach(n => { if (k === 'arrowleft') n.x -= st; if (k === 'arrowright') n.x += st; if (k === 'arrowup') n.y -= st; if (k === 'arrowdown') n.y += st; }); refresh(); clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400); return; }
  if (mod) return;
  if (k === 'e') { pen.mode = 'erase'; setTool('draw'); return; }
  if (k === 'd') { pen.mode = 'pen'; setTool('draw'); return; }
  if (k === 'b') { pen.mode = 'shard'; setTool('draw'); return; }
  if ((k === '[' || k === ']') && pen.mode === 'shard') { pen.big = clamp(Math.round(pen.big * (k === ']' ? 1.2 : 1 / 1.2)), 12, 200); renderDrawbar(); return; }
  if (k === '[' || k === ']') { const zs = [2, 4, 9], i = zs.indexOf(pen.size); pen.size = zs[clamp(i + (k === ']' ? 1 : -1), 0, 2)]; renderDrawbar(); return; }
  const map = { v: 'select', t: 'text', l: 'link', p: 'palette', s: 'section', i: 'pick', u: 'upload' };
  if (map[k]) setTool(map[k]);
});
let nudgeT = 0;

/* ---------- Blender-style helpers ---------- */
let grab = null, knifeKey = false;
function startGrab() {
  if (readOnly || !sel.size) return;
  const moving = board.nodes.filter(m => sel.has(m.id));
  moving.filter(m => m.type === 'section').forEach(sc => board.nodes.forEach(m => { if (!moving.includes(m) && m.x >= sc.x && m.y >= sc.y && m.x + m.w <= sc.x + sc.w && m.y + m.h <= sc.y + sc.h) moving.push(m); }));
  grab = { sx: mouse.x, sy: mouse.y, items: moving.map(m => ({ m, x: m.x, y: m.y })) };
  vp.classList.add('panning');
}
window.addEventListener('pointermove', e => {
  if (!grab) return;
  const dx = (e.clientX - grab.sx) / view.z, dy = (e.clientY - grab.sy) / view.z;
  grab.items.forEach(o => { o.m.x = Math.round(o.x + dx); o.m.y = Math.round(o.y + dy); renderNode(o.m); });
  renderWires();
});
function endGrab() { grab = null; vp.classList.remove('panning'); commit(); }
function cancelGrab() { grab.items.forEach(o => { o.m.x = o.x; o.m.y = o.y; renderNode(o.m); }); grab = null; vp.classList.remove('panning'); renderWires(); }
function linkSelected() {
  if (readOnly) return;
  const ns = board.nodes.filter(n => sel.has(n.id) && n.type !== 'section').sort((a, b) => a.x - b.x);
  if (ns.length < 2) return toast('Select two or more nodes to link them left to right.');
  for (let i = 0; i < ns.length - 1; i++) link(ns[i], null, ns[i + 1], null);
  renderWires(); commit();
}
function collapseSelected() {
  if (readOnly) return;
  const ns = board.nodes.filter(n => sel.has(n.id) && n.type !== 'section'); if (!ns.length) return;
  const to = !ns.every(n => n.collapsed);
  ns.forEach(n => { n.collapsed = to; renderNode(n); }); renderWires(); commit();
}
function frameSelected() {
  if (readOnly) return;
  const ns = board.nodes.filter(n => sel.has(n.id)); if (!ns.length) return toast('Select some nodes to frame.');
  const pad = 40, x0 = Math.min(...ns.map(n => n.x)) - pad, y0 = Math.min(...ns.map(n => n.y)) - pad - 20, x1 = Math.max(...ns.map(n => n.x + n.w)) + pad, y1 = Math.max(...ns.map(n => n.y + n.h)) + pad;
  const f = addNode({ type: 'section', title: 'Frame', tint: SECTION_TINTS[0], x: x0, y: y0, w: x1 - x0, h: y1 - y0, z: 0 });
  select([f.id]); commit();
}
/* knife: remove every wire the drawn line crosses */
function cutWires(path) {
  if (path.length < 2) return;
  const crosses = (p1, p2, p3, p4) => { const d = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y); if (!d) return false; const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / d, ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / d; return ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1; };
  const bez = (a, b) => {
    const w = lookOf(board).wire, m = (a.x + b.x) / 2; if (w === 'straight') return [a, b]; if (w === 'step') return [a, { x: m, y: a.y }, { x: m, y: b.y }, b];
    const dx = Math.max(50, Math.abs(b.x - a.x) * 0.5), c1 = { x: a.x + dx, y: a.y }, c2 = { x: b.x - dx, y: b.y }, out = []; for (let i = 0; i <= 28; i++) { const t = i / 28, u = 1 - t; out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y }); } return out; };
  const before = board.edges.length;
  board.edges = board.edges.filter(e => {
    const pts = bez(sockPos(byId(e.from), 'out', e.fs), sockPos(byId(e.to), 'in', e.ts));
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < path.length - 1; j++) if (crosses(pts[i], pts[i + 1], path[j], path[j + 1])) return false;
    return true;
  });
  if (board.edges.length !== before) { renderWires(); commit(); toast(`Cut ${before - board.edges.length} wire${before - board.edges.length > 1 ? 's' : ''}`); }
}

/* ---------- Shift+A add menu ---------- */
const ADD = [
  ['Media', [['Image, GIF or HEIC…', 'f:image/*,.gif,.heic,.heif', 'image'], ['Video…', 'f:video/mp4,video/webm,.mp4,.webm', 'video'], ['3D model (.glb)…', 'f:.glb,.gltf', 'model'], ['Lottie animation…', 'f:.json', 'lottie'], ['Adobe swatches (.ase)…', 'f:.ase', 'palette']]],
  ['Text', [['Note', 'note', 'note'], ['Heading', 'text', 'text', 'T']]],
  ['Web', [['Link', 'link', 'link', 'L']]],
  ['Colour', [['Palette', 'palette', 'palette', 'P'], ['Colour', 'color', 'color'], ['Extract palette from selected', 'extract', 'palette']]],
  ['Layout', [['Section', 'section', 'section', 'S'], ['Frame selected', 'frame', 'section', 'Ctrl J'], ['Sketch', 'draw', 'draw', 'D']]]
];
const addEl = $('#addmenu');
let addPt = null, addSel = 0;
function openAdd(cx, cy) {
  const r = vp.getBoundingClientRect();
  if (!(cx > r.left && cy > r.top && cx < r.right && cy < r.bottom)) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
  addPt = toWorld(cx, cy); addSel = 0;
  addEl.hidden = false;
  addEl.innerHTML = `<input id="addQ" placeholder="Search" spellcheck="false" aria-label="Search things to add"><div id="addList"></div>`;
  renderAddList('');
  addEl.style.left = clamp(cx, 8, innerWidth - addEl.offsetWidth - 8) + 'px';
  addEl.style.top = clamp(cy, 8, innerHeight - addEl.offsetHeight - 8) + 'px';
  const q = $('#addQ'); if (!isTouch()) q.focus();   // on a tablet the keyboard would cover the list
  q.addEventListener('input', () => { addSel = 0; renderAddList(q.value); });
  q.addEventListener('keydown', e => {
    e.stopPropagation();
    const items = [...addEl.querySelectorAll('.am:not(:disabled)')];
    if (e.key === 'ArrowDown') { e.preventDefault(); addSel = (addSel + 1) % items.length; renderAddList(q.value); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); addSel = (addSel - 1 + items.length) % items.length; renderAddList(q.value); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[addSel]) items[addSel].click(); }
    else if (e.key === 'Escape') closeAdd();
  });
}
function renderAddList(q) {
  q = q.trim().toLowerCase();
  const media = sel.size === 1 && ['image', 'video'].includes((byId([...sel][0]) || {}).type);
  let i = 0;
  $('#addList').innerHTML = ADD.map(([g, items]) => {
    const vis = items.filter(it => !q || it[0].toLowerCase().includes(q) || g.toLowerCase().includes(q));
    if (!vis.length) return '';
    return (q ? '' : `<h5>${g}</h5>`) + vis.map(it => {
      const off = (it[1] === 'extract' && !media) || (it[1] === 'frame' && !sel.size);
      const on = !off && i++ === addSel;
      return `<button class="am ${on ? 'on' : ''}" data-act="${esc(it[1])}" ${off ? 'disabled' : ''} style="--c:${TYPES[it[2]].c}"><i></i><span>${esc(it[0])}</span>${it[3] ? `<small>${it[3]}</small>` : ''}</button>`;
    }).join('');
  }).join('') || '<p class="hint" style="margin:8px">Nothing matches.</p>';
  $('#addList').querySelectorAll('.am').forEach(b => b.onclick = () => runAdd(b.dataset.act));
}
function closeAdd() { addEl.hidden = true; }

/* ---------- touch: a button for everything that is otherwise a shortcut ---------- */
const isTouch = () => $('#app').classList.contains('touch');
if (matchMedia('(any-pointer:coarse)').matches) $('#app').classList.add('touch');
window.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') $('#app').classList.add('touch'); }, true);
const actsEl = $('#acts');
/* what you can do with the selection, above the toolbar */
function renderActs() {
  const ns = board ? board.nodes.filter(n => sel.has(n.id)) : [], n = ns.length === 1 ? ns[0] : null, wired = ns.filter(o => o.type !== 'section');
  const A = readOnly || crop || tool === 'draw' || !isTouch() ? [] : selEdge ? [['Delete wire', deleteSelection, 1]] : !ns.length ? [] : [
    n && (n.type === 'note' || n.type === 'text') && ['Edit text', () => editText(n)],
    n && n.type === 'image' && ['Crop', () => startCrop(n)],
    n && n.type === 'draw' && ['Keep drawing', () => { pen.mode = 'pen'; setTool('draw'); sketchId = n.id; }],
    ['Duplicate', () => duplicate(ns)],
    ['Copy', () => { copySel(); toast('Copied. Paste is under the three dots.'); }],
    wired.length > 1 && ['Link', linkSelected],
    ['Frame', frameSelected],
    wired.length && [wired.every(o => o.collapsed) ? 'Expand' : 'Collapse', () => { collapseSelected(); renderActs(); }],
    ['Delete', deleteSelection, 1]
  ].filter(Boolean);
  actsEl.hidden = !A.length;
  actsEl.innerHTML = A.map(a => `<button class="${a[2] ? 'dan' : ''}">${a[0]}</button>`).join('');
  actsEl.querySelectorAll('button').forEach((b, i) => { b.onclick = A[i][1]; });
}
function nudge(dx, dy) {
  if (readOnly || !sel.size) return toast('Select something to nudge first.');
  board.nodes.filter(n => sel.has(n.id)).forEach(n => { n.x += dx; n.y += dy; });
  refresh(); clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400);
}
/* put the open menu just above the button that opened it */
function overTool(t) {
  const b = $(`[data-tool=${t}]`).getBoundingClientRect(); $('#toast').hidden = true;
  addEl.style.left = clamp(b.right - addEl.offsetWidth, 8, innerWidth - addEl.offsetWidth - 8) + 'px';
  addEl.style.top = Math.max(8, b.top - addEl.offsetHeight - 12) + 'px';
}
function openMore() {
  const M = [['Paste', pasteTap], ['Select everything', () => { setTool('select'); select(board.nodes.map(n => n.id)); }], ['Select nothing', () => { selEdge = null; select([]); }],
    ['Fit everything on screen', () => fitView()], ['Zoom to the selection', () => { const ns = board.nodes.filter(n => sel.has(n.id)); if (ns.length) fitView(ns); else toast('Select something first.'); }], ['Zoom to 100%', () => $('#zPct').click()],
    [panelOff ? 'Show the side panel' : 'Hide the side panel', () => { panelOff = !panelOff; renderInspector(); }]];
  addEl.innerHTML = M.map(m => `<button class="am"><span>${m[0]}</span></button>`).join('') + `<h5>Nudge the selection</h5><div class="nudge">${[['←', 'left'], ['↑', 'up'], ['↓', 'down'], ['→', 'right']].map(([a, l]) => `<button class="btn" aria-label="Nudge ${l}">${a}</button>`).join('')}</div>`;
  addEl.hidden = false;
  overTool('more');
  addEl.querySelectorAll('.am').forEach((x, i) => { x.onclick = () => { closeAdd(); M[i][1](); }; });
  addEl.querySelectorAll('.nudge button').forEach((x, i) => { x.onclick = () => nudge([-1, 0, 0, 1][i], [0, -1, 1, 0][i]); });
}

function runAdd(act) {
  closeAdd();
  if (act.startsWith('f:')) { const fi = $('#fileIn'); fi.accept = act.slice(2); addAt = addPt; fi.click(); return; }
  if (act === 'extract') { const n = byId([...sel][0]); if (n) paletteFromNode(n); return; }
  if (act === 'frame') return frameSelected();
  if (act === 'draw') { pen.mode = 'pen'; return setTool('draw'); }
  placeNode(act, addPt);
}
document.addEventListener('pointerdown', e => { if (!addEl.hidden && !addEl.contains(e.target)) closeAdd(); }, true);
window.addEventListener('keyup', e => { if (e.key === ' ') { space = false; vp.classList.remove('pan'); } if (e.key.toLowerCase() === 'k') knifeKey = false; });
window.addEventListener('blur', () => { space = false; vp.classList.remove('pan'); });

$('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
$('#zIn').onclick = () => zoomBy(1.25);
$('#zOut').onclick = () => zoomBy(0.8);
$('#zPct').onclick = () => { const r = vp.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1); };
$('#zFit').onclick = () => fitView();
$('#emptyUpload').onclick = () => $('#fileIn').click();
$('#emptyNote').onclick = () => placeNode('note', centre());
$('#emptyPal').onclick = () => placeNode('palette', centre());

let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }

/* ============================== the look of a board (saved with that board) ============================== */
const LOOK0 = { bg: '#262624', grid: 'dots', corner: 8, head: 'bar', wire: 'curve', wirec: 'type', front: false };
const LOOK_OK = { grid: ['dots', 'lines', 'none'], corner: [0, 8, 18], head: ['bar', 'tag', 'hide'], wire: ['curve', 'straight', 'step', 'none'], wirec: ['type', 'plain'], front: [true, false, 'fade'] };
const LOOKS = [
  ['Studio', {}],
  ['Collage', { bg: '#000000', grid: 'none', corner: 0, head: 'tag', wirec: 'plain', front: true }],
  ['Wall', { bg: '#000000', grid: 'none', corner: 0, head: 'hide', wire: 'none' }],
  ['Concrete', { bg: '#a9aeaf', grid: 'lines', corner: 0, head: 'bar', wire: 'step', wirec: 'plain' }],
  ['Gallery', { bg: '#f2f3f3', grid: 'none', corner: 0, head: 'tag', wire: 'straight', wirec: 'plain' }],
  ['Paper', { bg: '#e6e9ea', grid: 'dots', corner: 18, head: 'tag' }]
];
/* only known settings are kept, and none when the look is the standard one */
function cleanLook(l) {
  if (!l || typeof l !== 'object') return undefined;
  const o = {};
  if (/^#[0-9a-f]{6}$/i.test(l.bg || '') && l.bg.toLowerCase() !== LOOK0.bg) o.bg = l.bg.toLowerCase();
  Object.keys(LOOK_OK).forEach(k => { if (LOOK_OK[k].includes(l[k]) && l[k] !== LOOK0[k]) o[k] = l[k]; });
  return Object.keys(o).length ? o : undefined;
}
function lookOf(b) { return { ...LOOK0, ...((b && b.look) || {}) }; }
const lumOf = hex => { const [r, g, b] = hexToRgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
function applyLook() {
  const l = lookOf(board), light = lumOf(l.bg) > 0.42, st = vp.style, mark = light ? 'rgba(0,0,0,.2)' : lumOf(l.bg) < .03 ? '#2b2d2e' : 'rgba(255,255,255,.13)';
  st.setProperty('--bg', l.bg); st.setProperty('--r', l.corner + 'px'); st.setProperty('--ri', Math.max(0, l.corner - 1) + 'px');
  st.setProperty('--wire', light ? '#16181a' : '#ffffff'); st.setProperty('--ink', light ? '#141617' : '#ecebe8');
  st.backgroundImage = l.grid === 'none' ? 'none' : l.grid === 'lines' ? `linear-gradient(${mark} 1px,transparent 1px),linear-gradient(90deg,${mark} 1px,transparent 1px)` : l.bg === LOOK0.bg ? '' : `radial-gradient(${mark} 1.2px,transparent 1.3px)`;
  for (const [c, on] of [['light', light], ['hd-tag', l.head === 'tag'], ['hd-hide', l.head === 'hide'], ['wc-plain', l.wirec === 'plain'], ['wr-none', l.wire === 'none'], ['wr-front', l.front], ['wr-fade', l.front === 'fade']]) vp.classList.toggle(c, on);
}
const lookEl = $('#look');
function openLook() { select([]); lookEl.hidden = false; renderLook(); }
function setLook(l) {
  const was = overlay(), h0 = new Map(board.nodes.map(n => [n.id, rowsH(n)])); board.look = cleanLook(l);
  if (overlay() !== was) board.nodes.forEach(n => { if (n.type !== 'section') { n.h += rowsH(n) - h0.get(n.id); renderNode(n); } });
  applyLook(); renderWires(); scheduleSave(); renderLook(); }
function renderLook() {
  const l = lookOf(board), seg = (k, items) => `<div class="seg" role="group">${items.map(([v, t]) => `<button data-k="${k}" data-v='${JSON.stringify(v)}' aria-pressed="${l[k] === v}">${t}</button>`).join('')}</div>`;
  const same = o => canon(cleanLook(o) || 0) === canon(cleanLook(l) || 0);
  const mini = o => { const m = { ...LOOK0, ...o }, li = lumOf(m.bg) > .42, w = li ? '#16181a' : '#fff', rr = m.corner / 3, a = m.head === 'bar' ? '<rect x="0" y="0" width="100%" height="5" fill="#2a2a28"/>' : m.head === 'tag' ? '<rect x="0" y="0" width="13" height="5" fill="#000"/>' : '';
    const box = (x, y, bw, bh, f) => `<svg x="${x}" y="${y}" width="${bw}" height="${bh}"><rect width="100%" height="100%" rx="${rr}" fill="${f}"/>${a}</svg>`;
    return `<svg viewBox="0 0 76 48" aria-hidden="true"><rect width="76" height="48" fill="${m.bg}"/>${m.grid === 'lines' ? `<path d="M0 12H76M0 24H76M0 36H76M19 0V48M38 0V48M57 0V48" stroke="${w}" stroke-opacity=".18"/>` : m.grid === 'dots' ? [12, 24, 36].map(y => [10, 24, 38, 52, 66].map(x => `<circle cx="${x}" cy="${y}" r=".8" fill="${w}" fill-opacity=".35"/>`).join('')).join('') : ''}${box(7, 9, 27, 30, li ? '#5b6366' : '#8b9599')}${box(43, 7, 26, 18, li ? '#8d979b' : '#c2c5c5')}${box(43, 28, 26, 13, li ? '#3c4244' : '#5d6568')}${m.wire === 'none' ? '' : `<path d="${m.wire === 'curve' ? 'M34 24C40 24 37 34 43 34' : m.wire === 'step' ? 'M34 24H38V34H43' : 'M34 24L43 34'}" fill="none" stroke="${m.wirec === 'plain' ? w : '#c7c729'}" stroke-width="1.5"/>`}</svg>`; };
  lookEl.innerHTML = `<header><b>Look of this board</b><button class="btn" id="lkX">Done</button></header>
    <div class="lks">${LOOKS.map(([t, o], i) => `<button data-i="${i}" aria-pressed="${same(o)}">${mini(o)}<span>${t}</span></button>`).join('')}</div>
    <div class="f"><span>Background</span><div class="lkbg">${['#000000', '#262624', '#4a4e50', '#a9aeaf', '#e6e9ea', '#ffffff'].map(c => `<button data-bg="${c}" style="background:${c}" class="${l.bg === c ? 'on' : ''}" aria-label="${c}"></button>`).join('')}<button id="lkMore" class="${['#000000', '#262624', '#4a4e50', '#a9aeaf', '#e6e9ea', '#ffffff'].includes(l.bg) ? '' : 'on'}" style="background:conic-gradient(red,#ff0,lime,cyan,blue,#f0f,red)" aria-label="Any colour" title="Any colour"></button></div></div>
    <div class="f"><span>Pattern</span>${seg('grid', [['none', 'None'], ['dots', 'Dots'], ['lines', 'Grid']])}</div>
    <div class="f"><span>Corners</span>${seg('corner', [[0, 'Square'], [8, 'Soft'], [18, 'Round']])}</div>
    <div class="f"><span>Node names</span>${seg('head', [['bar', 'Bar'], ['tag', 'Small tag'], ['hide', 'On hover']])}</div>
    <div class="f"><span>Wires</span>${seg('wire', [['curve', 'Curved'], ['straight', 'Straight'], ['step', 'Stepped'], ['none', 'Hidden']])}</div>
    ${l.wire === 'none' ? '' : `<div class="f"><span>Wire colour</span>${seg('wirec', [['type', 'By type'], ['plain', lumOf(l.bg) > .42 ? 'Black' : 'White']])}</div><div class="f"><span>Wires and pictures</span>${seg('front', [[false, 'Behind'], ['fade', 'Faint over'], [true, 'Over']])}</div>`}`;
  $('#lkX').onclick = () => { lookEl.hidden = true; };
  lookEl.querySelectorAll('[data-i]').forEach(b => b.onclick = () => setLook(LOOKS[+b.dataset.i][1]));
  lookEl.querySelectorAll('[data-k]').forEach(b => b.onclick = () => setLook({ ...l, [b.dataset.k]: JSON.parse(b.dataset.v) }));
  lookEl.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => setLook({ ...l, bg: b.dataset.bg }));
  $('#lkMore').onclick = e => openPicker(l.bg, e.target, hex => { board.look = cleanLook({ ...lookOf(board), bg: hex }); applyLook(); renderWires(); scheduleSave(); });
}
$('#lookBtn').onclick = () => { if (!lookEl.hidden) lookEl.hidden = true; else if (board && !readOnly) { menu.hidden = true; openLook(); } };

/* ============================== boards & saving ============================== */
const LS = 'moodboard-local-v1';
const status = t => { $('#saveState').textContent = t; };
let saveT = 0, saving = false, dirty = false, dirtySince = 0;
function scheduleSave(quiet) {
  if (readOnly || !board) return;
  if (!dirty) dirtySince = Date.now();
  dirty = true; if (!quiet) status('Saving…');
  clearTimeout(saveT);
  /* wait for a pause, but never hold changes for more than about 3 seconds of continuous editing */
  saveT = setTimeout(saveNow, Date.now() - dirtySince > 3000 ? 0 : quiet ? 1500 : 700);
}
/* Another tab, another device or Claude can change the same board. `base` is the content this tab last shared with
   the saved copy; comparing both sides with it tells who changed which node, so saves merge instead of overwriting. */
let base = null, unwatch = null, laterT = 0;
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join() + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}' : JSON.stringify(v === undefined ? null : v);
const content = d => ({ name: d.name || 'Untitled board', nodes: JSON.parse(JSON.stringify(d.nodes || [])), edges: JSON.parse(JSON.stringify(d.edges || [])), ...(cleanLook(d.look) ? { look: cleanLook(d.look) } : {}) });
function mergeList(was, mine, theirs) {
  const map = l => new Map(l.map(x => [x.id, x])), B = map(was), M = map(mine), T = map(theirs), c = x => x ? canon(x) : '';
  return [...new Set([...M.keys(), ...T.keys()])].map(id => c(M.get(id)) === c(B.get(id)) ? T.get(id) : M.get(id)).filter(Boolean);
}
/* bring in what changed elsewhere; returns true if this board changed */
function takeRemote(remote) {
  if (!base || canon(remote) === canon(base)) return false;
  const mine = content({ name: board.name, nodes: board.nodes.map(clean), edges: board.edges, look: board.look }), before = canon(mine);
  const nodes = mergeList(base.nodes, mine.nodes, remote.nodes), ids = new Set(nodes.map(n => n.id));
  const edges = mergeList(base.edges, mine.edges, remote.edges).filter(e => ids.has(e.from) && ids.has(e.to));
  if (mine.name === base.name && remote.name !== board.name) { board.name = remote.name; $('#boardName').textContent = board.name; document.title = board.name + ' · Moodboard'; }
  if (canon(mine.look || 0) === canon(base.look || 0) && canon(remote.look || 0) !== canon(mine.look || 0)) { board.look = remote.look; applyLook(); }
  base = remote;
  if (canon({ name: board.name, nodes, edges, ...(board.look ? { look: board.look } : {}) }) === before) return false;
  board.nodes = nodes.map(n => {
    const o = byId(n.id);
    if (!o) return n;
    if (canon(clean(o)) !== canon(n)) { const keep = o.asset === n.asset ? o.local : null; Object.keys(o).forEach(k => delete o[k]); Object.assign(o, n); if (keep) o.local = keep; }
    return o;
  });
  board.edges = edges;
  topZ = Math.max(topZ, ...board.nodes.map(n => n.z || 0));
  sel = new Set([...sel].filter(byId)); if (selEdge && !edges.some(e => e.id === selEdge)) selEdge = null;
  renderAll();
  hist.stack = hist.stack.slice(0, hist.i + 1); hist.stack.push(snap()); hist.i = hist.stack.length - 1; paintUndo();
  return true;
}
const busyNow = () => crop || dirty || saving || drag || ink || grab || pointers.size || isTyping(document.activeElement);
function watchBoard(id) {
  if (unwatch) { try { unwatch(); } catch (e) { } unwatch = null; }
  clearTimeout(laterT);
  if (local || !db) return;
  let first = true;
  const apply = (d, stale) => {
    clearTimeout(laterT);
    if (!board || board.id !== id || (stale && stale())) return;   // this tab has saved something newer meanwhile
    if (busyNow()) { laterT = setTimeout(() => apply(d, stale), 1000); return; }   // never move things under someone's hands
    if (takeRemote(d)) { if (!first) toast('Board updated.'); }
    first = false;
  };
  try { unwatch = db.doc('boards/' + id).onSnapshot(s => { if (s.exists) apply(content(s.data()), s.stale); }, () => { }); } catch (e) { }
}
async function saveView() {
  if (readOnly || !board || dirty || saving) return;   // a full save carries the view with it
  if (local) return scheduleSave(true);
  try { await db.doc('boards/' + board.id).update({ view: board.view }); } catch (e) { }
}
async function saveNow() {
  if (!dirty || !board) return;
  if (saving) { clearTimeout(saveT); saveT = setTimeout(saveNow, 400); return; }
  saving = true; dirty = false;
  const at = board;
  try {
    if (!local && base) {
      const s = await db.doc('boards/' + at.id).get();
      if (s.exists && board === at) takeRemote(content(s.data()));
    }
    const doc = { name: at.name, updated: Date.now(), nodes: at.nodes.map(clean), edges: at.edges, view: at.view || { ...view }, ...(at.look ? { look: at.look } : {}) };
    if (JSON.stringify(doc).length > 250000) throw { code: 'too_big' };
    if (local) { const all = lsGet(LS) || {}; all[at.id] = doc; lsSet(LS, all); status('Saved in this browser'); }
    else { const mine = content(doc); await db.doc('boards/' + at.id).set(doc); if (board === at) { base = mine; if (!dirty) status('Saved'); } }
    const b = boards.find(x => x.id === at.id); if (b) { b.name = at.name; b.updated = doc.updated; b.count = doc.nodes.length; }
  } catch (e) {
    status(e && e.code === 'too_big' ? 'Board too large to save' : 'Not saved');
    if (e && e.code === 'too_big') toast('This board is too big to save. Split it into two boards.');
    else if (e && e.code === 'unavailable') { dirty = true; saveT = setTimeout(saveNow, 2500); }
    else if (e && e.code === 'invalid_argument') { readOnly = true; renderTools(); toast('You can view this board but not change it.'); }
  }
  saving = false;
}
window.addEventListener('beforeunload', () => { if (dirty) saveNow(); });

async function listBoards() {
  if (local) { const all = lsGet(LS) || {}; boards = Object.entries(all).map(([id, d]) => ({ id, name: d.name, updated: d.updated, count: (d.nodes || []).length })); }
  else { const s = await db.collection('boards').get(); boards = s.docs.map(d => { const v = d.data(); return { id: d.id, name: v.name, updated: v.updated, count: (v.nodes || []).length }; }); }
  boards.sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
async function openBoard(id) {
  if (crop) endCrop(false);
  await saveNow();
  let d = null;
  if (local) d = (lsGet(LS) || {})[id];
  else { const s = await db.doc('boards/' + id).get(); d = s.exists ? s.data() : null; }
  if (!d) return toast('That board couldn’t be found.');
  setBoard({ id, ...content(d), view: d.view });
  base = content(d); watchBoard(id);
}
function setBoard(b) {
  board = b; sel.clear(); selEdge = null; applyLook();
  nodesEl.innerHTML = ''; els.clear();
  topZ = Math.max(1, ...board.nodes.map(n => n.z || 0));
  $('#boardName').textContent = board.name;
  document.title = board.name + ' · Moodboard';
  if (!readOnly) lsSet('moodboard-last', board.id);
  migrateEdges();
  if (board.view && board.view.z) { Object.assign(view, board.view); applyView(); } else fitView();
  renderAll(); resetHistory();
  status(readOnly ? 'View only' : local ? 'Saved in this browser' : 'Saved');
}
async function newBoard(name) {
  await saveNow();
  const r = vp.getBoundingClientRect();
  setBoard({ id: uid(), name: name || 'Untitled board', nodes: [], edges: [], view: { x: r.width / 2, y: r.height / 2, z: 1 } });
  boards.unshift({ id: board.id, name: board.name, updated: Date.now(), count: 0 });
  base = null; dirty = true; await saveNow(); watchBoard(board.id);
}
function importBoard(j) {
  newBoard((j.name || 'Imported board')).then(() => { board.look = cleanLook(j.look); applyLook(); board.nodes = j.nodes; board.edges = j.edges; board.nodes.forEach(n => { n.z = n.z || 1; }); migrateEdges(); renderAll(); fitView(); commit(); });
}

/* board menu */
const menu = $('#menu');
let confirmDel = false;
$('#boardBtn').onclick = async e => { e.stopPropagation(); if (!menu.hidden) { menu.hidden = true; return; } confirmDel = false; try { await listBoards(); } catch (er) { } renderMenu(); menu.hidden = false; };
function renderMenu() {
  const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
  menu.innerHTML = `<h4>Boards</h4>${boards.map(b => `<button class="mi ${board && b.id === board.id ? 'on' : ''}" data-b="${esc(b.id)}"><span>${esc(b.name || 'Untitled board')}</span><small>${b.count || 0} · ${ago(b.updated)}</small></button>`).join('')}
    <div class="sep"></div>
    ${readOnly ? '' : `<button class="mi" id="mNew"><span>New board</span></button><button class="mi" id="mLook"><span>Change this board’s look</span></button><button class="mi" id="mRename"><span>Rename this board</span></button><button class="mi" id="mDup"><span>Duplicate this board</span></button>`}
    <button class="mi" id="mExport"><span>Export as .json</span></button>
    ${readOnly ? '' : `<div class="sep"></div><button class="mi" id="mDel" style="color:#ff8a82"><span>${confirmDel ? 'Click again to delete for good' : 'Delete this board'}</span></button>`}`;
  menu.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { menu.hidden = true; if (b.dataset.b !== board.id) openBoard(b.dataset.b); });
  const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
  on('mNew', () => { menu.hidden = true; newBoard(); });
  on('mLook', () => { menu.hidden = true; openLook(); });
  on('mRename', () => {
    const btn = $('#mRename'); btn.innerHTML = `<input value="${esc(board.name)}" style="width:100%;background:#262624;border:1px solid var(--accent);border-radius:6px;padding:4px 6px;font-size:13px">`;
    const inp = btn.querySelector('input'); inp.focus(); inp.select(); inp.onclick = ev => ev.stopPropagation();
    inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') { board.name = inp.value.trim() || 'Untitled board'; $('#boardName').textContent = board.name; document.title = board.name + ' · Moodboard'; scheduleSave(); menu.hidden = true; } if (ev.key === 'Escape') menu.hidden = true; };
  });
  on('mDup', () => { menu.hidden = true; const nodes = board.nodes.map(clean), edges = board.edges, look = board.look, name = board.name + ' copy'; newBoard(name).then(() => { board.look = look; applyLook(); board.nodes = JSON.parse(JSON.stringify(nodes)); board.edges = JSON.parse(JSON.stringify(edges)); renderAll(); fitView(); commit(); }); });
  on('mExport', () => { menu.hidden = true; save((board.name || 'board').replace(/[^\w -]+/g, '') + '.json', JSON.stringify({ name: board.name, nodes: board.nodes.map(clean), edges: board.edges, look: board.look }, null, 1)); });
  on('mDel', async () => {
    if (!confirmDel) { confirmDel = true; renderMenu(); return; }
    menu.hidden = true; const id = board.id;
    try { if (local) { const all = lsGet(LS) || {}; delete all[id]; lsSet(LS, all); } else await db.doc('boards/' + id).delete(); } catch (e) { return toast('Couldn’t delete that board.'); }
    dirty = false; if (unwatch) { try { unwatch(); } catch (e) { } unwatch = null; } boards = boards.filter(b => b.id !== id);
    if (boards.length) openBoard(boards[0].id); else newBoard();
    toast('Board deleted.');
  });
}
document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !$('#boardBtn').contains(e.target)) menu.hidden = true; });

/* ============================== start ============================== */
async function start() {
  applyView(); renderTools();
  if (SITE) await SITE.ready;
  await new Promise(res => { if (window.claude) return res(); let t = 0; const iv = setInterval(() => { if (window.claude || ++t > 20) { clearInterval(iv); res(); } }, 100); });
  const use = n => (window.claude && window.claude.use) ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
  const [d, a, u, dl] = await Promise.all([use('db'), use('assets'), use('user'), use('downloads')]);
  db = d; assets = a; downloads = dl;
  local = !db;
  canUpload = !!assets;
  if (!local && u) { try { const w = await u.can('data.write'); if (w === false) readOnly = true; } catch (e) { } }
  if (local) toast('Preview mode: boards are kept in this browser only.');
  renderTools();
  try {
    await listBoards();
    const last = lsGet('moodboard-last');
    if (boards.length) await openBoard(boards.find(b => b.id === last) ? last : boards[0].id);
    else if (!readOnly) await newBoard('My first board');
    else setBoard({ id: 'none', name: 'No boards yet', nodes: [], edges: [] });
  } catch (e) {
    if (SITE) { $('#loading').textContent = 'Couldn’t reach your boards. Trying again…'; setTimeout(() => location.reload(), 5000); return; }
    toast('Couldn’t reach your saved boards. Working in this browser for now.');
    local = true; canUpload = false; await listBoards(); if (boards.length) await openBoard(boards[0].id); else await newBoard('My first board');
  }
  $('#loading').hidden = true;
}
let started = false;
const go = () => { if (!started) { started = true; start(); } };
setTimeout(go, 0);
window.addEventListener('resize', () => applyView());
}
