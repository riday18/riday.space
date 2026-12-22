/* Sign-in, approval and saving for the moodboard on riday.space. board.js talks to window.claude.use(...);
   this file provides the same functions on top of /moodboard/api, so board.js is the same file in both places. */
(() => {
'use strict';
const API = '/moodboard/api/', $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let me = null, uid = null, letIn;
const ready = new Promise(r => { letIn = r; });

/* ---------- requests ---------- */
async function call(path, { method = 'GET', body, raw } = {}) {
  let r;
  try { r = await fetch(API + path, { method, credentials: 'same-origin', headers: method === 'GET' ? {} : { 'x-mb': '1', ...(raw ? {} : { 'content-type': 'application/json' }) }, body: raw || (body ? JSON.stringify(body) : undefined) }); }
  catch (e) { throw { code: 'unavailable' }; }
  let d = {}; try { d = await r.json(); } catch (e) { }
  if (r.ok) return d;
  throw { code: d.code || 'unavailable', status: r.status };
}
/* same, but if the session has ended it asks for the password and then carries on where it was */
let relogin = null;
async function authed(path, o) {
  try { return await call(path, o); }
  catch (e) {
    if (e.code !== 'signed_out' && e.code !== 'pending') throw e;
    relogin = relogin || gate('You’ve been signed out. Sign in again and your changes will be saved.').finally(() => { relogin = null; });
    await relogin; return call(path, o);
  }
}

/* the password never leaves this browser: it is stretched here and only the result is sent */
async function stretch(name, pass) {
  const te = new TextEncoder(), k = await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('riday.space/moodboard:' + name.trim().toLowerCase()), iterations: 600000 }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

/* ---------- sign in / ask for an account / waiting / choose a password ---------- */
const box = document.createElement('div');
box.id = 'gate'; box.hidden = true;
document.getElementById('app').appendChild(box);
const WHY = { wrong: 'That username or password isn’t right.', taken: 'That username is taken. Try another one.', bad_name: 'Use 3 to 24 letters, numbers, dots, dashes or underscores for the username.', slow_down: 'Too many tries. Wait 15 minutes and try again.', full: 'Too many requests are waiting right now. Try again later.', blocked: 'This account has been turned off.', expired: 'This link has expired or was already used. Ask Riday for a new one.', unavailable: 'Couldn’t reach the server. Check your connection and try again.' };
function gate(note) {
  return new Promise(done => {
    let mode = 'in', timer = 0;
    const token = (/[#&]set=([0-9a-f]+)/.exec(location.hash) || [])[1];
    const finish = u => {
      clearInterval(timer);
      if (uid && uid !== u.id) return location.reload();   // someone else signed in on this tab
      me = u; uid = u.id; box.hidden = true; box.innerHTML = ''; paint(); done();
    };
    const enter = u => u.status === 'ok' ? finish(u) : wait(u);
    const card = h => { box.innerHTML = `<div class="gc glass">${h}</div>`; box.hidden = false; $('#loading').hidden = true; const i = box.querySelector('input'); if (i) i.focus({ preventScroll: true }); };
    function wait(u) {
      card(`<h1>Waiting for approval</h1><p>You’re signed up as <b>${esc(u.name)}</b>. Riday has to approve new accounts. Leave this open and your boards appear as soon as that happens, or come back later and sign in.</p><button class="btn" id="gOut">Sign out</button>`);
      $('#gOut').onclick = async () => { clearInterval(timer); try { await call('logout', { method: 'POST' }); } catch (e) { } form(); };
      clearInterval(timer);
      timer = setInterval(async () => { if (document.hidden) return; try { const m = await call('me'); if (m.status === 'ok') finish(m); else if (m.status === 'out') { clearInterval(timer); form(); } } catch (e) { } }, 15000);
    }
    function form(err = '', name = '') {
      const up = mode === 'up', set = mode === 'set';
      card(`<h1>${set ? 'Choose a password' : up ? 'Ask for an account' : 'Moodboard'}</h1>
        <p>${set ? `For the account <b>${esc(name)}</b>.` : up ? 'Pick a username and password. Riday approves new accounts before they can make boards.' : esc(note || 'Sign in to open your boards.')}</p>
        <form id="gF"><label class="gl"${set ? ' hidden' : ''}>Username<input name="username" id="gN" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="24" required value="${esc(name)}"${set ? ' readonly' : ''}></label>
        <label class="gl">Password<input name="password" id="gP" type="password" autocomplete="${up || set ? 'new-password' : 'current-password'}" required ${up || set ? 'minlength="8"' : ''}></label>
        ${up || set ? '<small>At least 8 characters.</small>' : ''}
        <div class="ge" role="alert">${esc(err)}</div>
        <button class="btn pri" id="gGo">${set ? 'Save and open my boards' : up ? 'Ask for an account' : 'Sign in'}</button></form>
        ${set ? '' : `<button class="gs" id="gSwap">${up ? 'I already have an account' : 'I don’t have an account yet'}</button>`}`);
      if (name && !err || set) $('#gP').focus({ preventScroll: true });
      if (!set) $('#gSwap').onclick = () => { mode = up ? 'in' : 'up'; form('', $('#gN').value); };
      $('#gF').onsubmit = async e => {
        e.preventDefault();
        const n = $('#gN').value.trim(), p = $('#gP').value, b = $('#gGo'); b.disabled = true; b.textContent = 'One moment…';
        try {
          if (up && !/^[A-Za-z0-9_.-]{3,24}$/.test(n)) throw { code: 'bad_name' };
          const key = await stretch(n, p);
          const u = set ? await call('setpass', { method: 'POST', body: { token, key } }) : await call(up ? 'signup' : 'login', { method: 'POST', body: { name: n, key } });
          if (set) history.replaceState(null, '', location.pathname);
          enter(u);
        } catch (x) { form(WHY[x && x.code] || WHY.unavailable, n); }
      };
    }
    (async () => {
      if (token) {
        try { const r = await call('setpass', { method: 'POST', body: { token } }); mode = 'set'; return form('', r.name); }
        catch (e) { if (e.code === 'expired') history.replaceState(null, '', location.pathname); return form(WHY[e.code] || WHY.unavailable); }
      }
      try { const m = await call('me'); if (m.status === 'out') form(); else enter(m); }
      catch (e) { form(WHY.unavailable); }
    })();
  });
}
/* canvas shortcuts and paste must not reach the board while a panel is open */
const shut = () => !box.hidden || $('#people');
for (const t of ['keydown', 'keyup', 'paste', 'drop']) window.addEventListener(t, e => { if (!shut()) return; if (t === 'drop') e.preventDefault(); if (t === 'keydown' && e.key === 'Escape' && $('#people')) $('#people').remove(); e.stopImmediatePropagation(); }, true);

/* ---------- account button and menu ---------- */
const btn = document.createElement('button');
btn.id = 'acct'; btn.hidden = true; btn.setAttribute('aria-haspopup', 'true');
$('#top').appendChild(btn);
const pop = document.createElement('div');
pop.id = 'acctMenu'; pop.className = 'glass'; pop.hidden = true;
$('#app').appendChild(pop);
function paint() {
  btn.hidden = !me; if (!me) return;
  btn.title = 'Signed in as ' + me.name + (me.pending ? ` · ${me.pending} waiting for approval` : '');
  btn.innerHTML = `${esc(me.name[0].toUpperCase())}${me.pending ? `<i>${me.pending}</i>` : ''}`;
}
btn.onclick = e => {
  e.stopPropagation(); if (!pop.hidden) { pop.hidden = true; return; }
  const r = btn.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 228)) + 'px'; pop.style.top = r.bottom + 12 + 'px';
  pop.innerHTML = `<h4>Signed in as ${esc(me.name)}</h4>${me.role === 'owner' ? `<button class="mi" id="aP"><span>People</span>${me.pending ? `<small class="hot">${me.pending} waiting</small>` : ''}</button>` : ''}<button class="mi" id="aO"><span>Sign out</span></button>`;
  pop.hidden = false;
  if ($('#aP')) $('#aP').onclick = () => { pop.hidden = true; people(); };
  $('#aO').onclick = async () => {
    for (let i = 0; i < 25 && $('#saveState').textContent === 'Saving…'; i++) await new Promise(r => setTimeout(r, 200));
    try { await call('logout', { method: 'POST' }); location.reload(); } catch (e) { $('#aO span').textContent = 'Couldn’t sign out. Try again.'; }
  };
};
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) pop.hidden = true; });

/* ---------- people (owner only) ---------- */
async function people() {
  const w = document.createElement('div'); w.id = 'people'; $('#app').appendChild(w);
  w.onclick = e => { if (e.target === w) w.remove(); };
  let users = [], msg = '', sure = '', link = null;
  const mb = b => b > 1e5 ? (b / 1e6).toFixed(1) + ' MB' : Math.ceil(b / 1e3) + ' KB';
  const load = async () => { try { users = (await authed('users')).users; me.pending = users.filter(u => u.status === 'pending').length; paint(); } catch (e) { msg = WHY.unavailable; } draw(); };
  const act = { approve: 'Approve', link: 'New password link', block: 'Turn off', unblock: 'Turn back on', delete: 'Delete' };
  function row(u) {
    const a = u.role === 'owner' ? [] : u.status === 'pending' ? ['approve', 'delete'] : u.status === 'ok' ? ['link', 'block'] : ['unblock', 'delete'];
    const sub = u.role === 'owner' ? 'You' : u.status === 'pending' ? 'Asked ' + new Date(u.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : u.status === 'off' ? 'Turned off' : '';
    return `<li><div><b>${esc(u.name)}</b><small>${[sub, u.status === 'pending' ? '' : `${u.boards} board${u.boards === 1 ? '' : 's'}, ${mb(u.bytes)}`].filter(Boolean).join(' · ')}</small></div>${a.map(k => `<button class="btn${k === 'approve' ? ' pri' : ''}" data-u="${u.id}" data-a="${k}">${sure === u.id + k ? (u.status === 'pending' ? 'Click again to decline' : 'Click again: deletes their boards') : k === 'delete' && u.status === 'pending' ? 'Decline' : act[k]}</button>`).join('')}${link && link.u === u.id ? `<label class="lk">Send this to ${esc(u.name)}. It works once, for 2 days.<input readonly value="${esc(link.url)}"></label>` : ''}</li>`;
  }
  function draw() {
    const g = [['Waiting for you', u => u.status === 'pending'], ['Can use the moodboard', u => u.status === 'ok'], ['Turned off', u => u.status === 'off']];
    w.innerHTML = `<div class="gc glass" role="dialog" aria-label="People"><header><h1>People</h1><button class="btn" id="pX">Close</button></header>${msg ? `<div class="ge">${esc(msg)}</div>` : ''}${g.map(([t, f]) => { const l = users.filter(f); return l.length ? `<h4>${t}</h4><ul>${l.map(row).join('')}</ul>` : ''; }).join('') || (msg ? '' : '<p>Loading…</p>')}${users.length === 1 ? '<p>Send friends the link <b>riday.space/moodboard</b>. When they ask for an account, they show up here.</p>' : ''}</div>`;
    $('#pX').onclick = () => w.remove();
    const li = w.querySelector('.lk input'); if (li) { li.onclick = () => li.select(); }
    w.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const { u, a } = b.dataset;
      if (a === 'delete' && sure !== u + a) { sure = u + a; return draw(); }
      sure = ''; msg = ''; b.disabled = true;
      try { const r = await authed('users/' + u, { method: 'POST', body: { do: a === 'unblock' ? 'approve' : a } }); link = r.link ? { u, url: r.link } : null; }
      catch (e) { msg = 'That didn’t work. Try again.'; }
      load();
    });
  }
  draw(); load();
}

/* ---------- share: a link that shows one board and can't change it ---------- */
let openId = null;
const share = document.createElement('button');
share.id = 'shareBtn'; share.className = 'btn'; share.textContent = 'Share'; share.hidden = true; share.setAttribute('aria-haspopup', 'true');
$('#top').insertBefore(share, btn);
const sharePop = document.createElement('div');
sharePop.id = 'share'; sharePop.className = 'glass'; sharePop.hidden = true;
$('#app').appendChild(sharePop);
async function drawShare(method = 'GET') {
  const id = openId;
  let link, err = '';
  try { link = (await authed(`boards/${id}/share`, { method })).link; } catch (e) { err = WHY.unavailable; }
  if (id !== openId) return;
  sharePop.innerHTML = err ? `<div class="ge" role="alert">${err}</div>` : link
    ? `<p>Anyone with this link can see this board and your later changes. They can’t edit it.</p><input readonly aria-label="View-only link" value="${esc(link)}"><div class="row"><button class="btn pri" id="sC">Copy link</button><button class="btn dan" id="sX">Turn off link</button></div>`
    : '<p>Make a link that lets anyone see this board without an account. They can’t edit it or see your other boards.</p><button class="btn pri" id="sN">Create view-only link</button>';
  const on = (s, f) => { const el = sharePop.querySelector(s); if (el) el.onclick = f; };
  on('input', e => e.target.select());
  on('#sN', () => drawShare('POST'));
  on('#sX', () => drawShare('DELETE'));
  on('#sC', async e => { const b = e.target; try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; } catch (x) { sharePop.querySelector('input').select(); } });
}
share.onclick = () => {
  if (!sharePop.hidden) { sharePop.hidden = true; return; }
  const r = share.getBoundingClientRect(); sharePop.style.left = Math.max(8, Math.min(r.left, innerWidth - 308)) + 'px'; sharePop.style.top = r.bottom + 12 + 'px';
  sharePop.innerHTML = '<p>Loading…</p>'; sharePop.hidden = false; drawShare();
};
document.addEventListener('pointerdown', e => { if (!sharePop.contains(e.target) && e.target !== share) sharePop.hidden = true; });

/* ---------- boards and files, in the shape board.js expects ---------- */
const ver = new Map(), last = new Map();   // board id -> saved version this tab works from, and its content
const snap = (id, d, v) => ({ id, exists: !!d, data: () => d, stale: () => (ver.get(id) || 0) > v });
const db = {
  collection: () => ({ get: async () => ({ docs: (await authed('boards')).boards.map(b => ({ id: b.id, data: () => ({ name: b.name, updated: b.updated, nodes: { length: b.count } }) })) }) }),
  doc: path => {
    const id = path.split('/')[1];
    return {
      get: async () => { const r = await authed('boards/' + id); ver.set(id, r.ver); last.set(id, r.data); return snap(id, r.data, r.ver); },
      set: async d => {
        try { const r = await authed('boards/' + id, { method: 'PUT', body: { ver: ver.get(id) || 0, data: d } }); ver.set(id, r.ver); last.set(id, d); }
        catch (e) { throw e.code === 'conflict' ? { code: 'unavailable' } : e; }   // changed elsewhere a moment ago: board.js reads, merges and saves again
      },
      update: d => authed('boards/' + id, { method: 'PATCH', body: d }),
      delete: async () => { await authed('boards/' + id, { method: 'DELETE' }); ver.delete(id); },
      onSnapshot: cb => {
        openId = id; share.hidden = false; sharePop.hidden = true;
        let on = true, t = 0, seen = ver.get(id) || 0, going = false;
        const tick = async () => {
          clearTimeout(t); if (!on || going) return; going = true;
          try {
            if (!document.hidden && !shut()) {
              const p = await call('poll?b=' + encodeURIComponent(id));
              if (me && p.pending !== undefined && p.pending !== me.pending) { me.pending = p.pending; paint(); }
              if (on && p.ver > Math.max(seen, ver.get(id) || 0)) { const r = await call('boards/' + id); if (on && r.data) { seen = r.ver; cb(snap(id, r.data, r.ver)); } }
            }
          } catch (e) { }
          going = false; if (on) t = setTimeout(tick, document.hasFocus() ? 8000 : 25000);
        };
        const wake = () => { if (!document.hidden) tick(); };
        document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake);
        if (last.get(id)) cb(snap(id, last.get(id), seen));
        t = setTimeout(tick, 4000);
        return () => { on = false; clearTimeout(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
      }
    };
  }
};
const assets = {
  upload: async (blob, opts) => {
    const type = (opts && opts.type) || blob.type, { id, chunk } = await authed('files', { method: 'POST', body: { type, size: blob.size } });
    const n = Math.ceil(blob.size / chunk); let i = 0;
    const work = async () => { while (i < n) { const k = i++, part = blob.slice(k * chunk, (k + 1) * chunk); for (let go = 0; ; go++) { try { await authed(`file/${id}/${k}`, { method: 'PUT', raw: part }); break; } catch (e) { if (go > 2 || e.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r, 800 * (go + 1))); } } } };
    await Promise.all([work(), work(), work()]);
    return { id };
  }
};
const downloads = { save: async ({ filename, data }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); } };

/* opened from a view-only link: show that one board, no sign-in */
const token = (/[#&]view=([0-9a-f]{32})/.exec(location.hash) || [])[1];
function viewer() {
  const path = 'shared/' + token, id = 'shared', one = (d, v) => ({ id, exists: true, data: () => d, stale: () => false, v });
  const dead = () => { box.innerHTML = '<div class="gc glass"><h1>This link doesn’t work any more</h1><p>It was turned off, or the board was deleted. Ask the person who sent it for a new one.</p></div>'; box.hidden = false; };
  let first;
  const get = () => first = first || call(path).then(r => one(r.data, r.ver));
  const views = {
    collection: () => ({ get: async () => ({ docs: [await get()] }) }),
    doc: () => ({ get, onSnapshot: cb => {
      let v = 0; get().then(s => { v = s.v; });
      const t = setInterval(async () => {
        if (document.hidden) return;
        try { const r = await call(path + '?ver=' + v); if (r.data) { v = r.ver; cb(one(r.data, v)); } }
        catch (e) { if (e.status === 404) { clearInterval(t); dead(); } }
      }, 15000);
      return () => clearInterval(t);
    } })
  };
  $('#app').classList.add('shared');
  $('#loading').textContent = 'Loading the board…';
  window.MOODBOARD = { ready, files: API + path + '/' };
  window.claude = { use: async n => ({ db: views, user: { can: async () => false } })[n] || null };
  get().then(letIn, e => { if (e.status === 404) { $('#loading').hidden = true; dead(); } else { $('#loading').textContent = 'Couldn’t reach the board. Trying again…'; setTimeout(() => location.reload(), 5000); } });
}
window.addEventListener('hashchange', () => { if (/[#&]view=/.test(location.hash) || token) location.reload(); });
if (token) return viewer();

window.MOODBOARD = { ready, files: API + 'file/' };
window.claude = { use: async n => ({ db, assets, downloads, user: { can: async () => true } })[n] || null };
gate().then(() => { $('#loading').hidden = false; letIn(); });
})();
