/* Accounts, boards and files for riday.space/moodboard. Cloudflare Worker "moodboard" (routes: /moodboard/api/*) + D1 database "moodboard".
   This file isn't published on the site and isn't deployed by the site's build: upload it to the Worker by hand after changing it. */
const BASE = '/moodboard/api', DAY = 864e5, CHUNK = 750000, MAX_FILE = 20 * 1024 * 1024, MAX_DOC = 300000, MAX_ALL = 330e6;
const quota = u => u.role === 'owner' ? 200e6 : 40e6;
const TYPES = /^(image\/(png|jpeg|gif|webp|svg\+xml)|video\/(mp4|webm)|application\/json|text\/plain)$/;
class Fail extends Error { constructor(status, code, msg) { super(msg || code); this.status = status; this.code = code; } }
const json = (d, status = 200, h = {}) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...h } });
const hex = b => Buffer.from(b).toString('hex');
const rand = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const cookie = (v, age) => `mb_s=${v}; Path=/moodboard; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const isId = s => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
const body = async (req, max = 4000) => { const t = await req.text(); if (t.length > max) throw new Fail(413, 'too_big'); let j; try { j = JSON.parse(t); } catch (e) { } if (!j || typeof j !== 'object') throw new Fail(400, 'bad_request'); return j; };

/* the browser already stretches the password (PBKDF2, 600k rounds), so only a random-looking 256-bit key arrives here */
const needKey = k => { if (typeof k !== 'string' || !/^[0-9a-f]{64}$/.test(k)) throw new Fail(400, 'bad_request'); return k; };
const passFields = async key => { const salt = rand(16); return [salt, await sha(salt + needKey(key))]; };

export default {
  async fetch(req, env) {
    try { return await route(req, env, env.DB); }
    catch (e) {
      if (e instanceof Fail) return json({ code: e.code, message: e.message }, e.status);
      console.error(e && e.stack || e);
      return json({ code: 'unavailable' }, 500);
    }
  }
};

async function route(req, env, db) {
  const url = new URL(req.url), p = url.pathname.slice(BASE.length).split('/').filter(Boolean), m = req.method, now = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const q = (s, ...a) => db.prepare(s).bind(...a);
  /* only our own page may change things */
  const svc = req.headers.get('x-mb-key');
  if (m !== 'GET' && !svc) {
    const o = req.headers.get('origin');
    if (req.headers.get('x-mb') !== '1' || (o && o !== url.origin)) throw new Fail(403, 'forbidden');
  }
  const limit = async (k, max, ms) => { const r = await q('SELECT count(*) c FROM tries WHERE k=? AND at>?', k, now - ms).first(); if (r.c >= max) throw new Fail(429, 'slow_down'); };
  const mark = (...ks) => db.batch([q('DELETE FROM tries WHERE at<?', now - DAY), ...ks.map(k => q('INSERT INTO tries(k,at) VALUES(?,?)', k, now))]);
  const session = async uid => { const t = rand(32); await db.batch([q('DELETE FROM sessions WHERE expires<?', now), q('INSERT INTO sessions(id,uid,expires) VALUES(?,?,?)', await sha(t), uid, now + 60 * DAY)]); return cookie(t, 60 * 86400); };
  const pub = async u => ({ id: u.id, name: u.name, role: u.role, status: u.status, ...(u.role === 'owner' ? { pending: (await q("SELECT count(*) c FROM users WHERE status='pending'").first()).c } : {}) });

  const serve = async f => {
    let a = 0, z = f.size - 1, status = 200;
    const h = { 'content-type': f.type, 'cache-control': 'private, max-age=31536000, immutable', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", 'cross-origin-resource-policy': 'same-origin' };
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (r && (r[1] || r[2])) {
      if (r[1]) { a = +r[1]; if (r[2]) z = Math.min(z, +r[2]); } else a = Math.max(0, f.size - +r[2]);
      if (a > z) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${f.size}` } });
      z = Math.min(z, a + 4 * CHUNK - 1); status = 206; h['content-range'] = `bytes ${a}-${z}/${f.size}`;
    }
    h['content-length'] = String(z - a + 1);
    let n = Math.floor(a / CHUNK);
    const last = Math.floor(z / CHUNK);
    const piece = async i => { const c = await q('SELECT data FROM chunks WHERE file=? AND n=?', f.id, i).first(); if (!c) throw new Fail(404, 'not_found'); const b = Buffer.from(c.data, 'base64'), s = i * CHUNK; return new Uint8Array(b.subarray(Math.max(0, a - s), Math.min(b.length, z - s + 1))); };
    const first = await piece(n);
    const { readable, writable } = new FixedLengthStream(z - a + 1), w = writable.getWriter();
    (async () => { await w.write(first); while (++n <= last) await w.write(await piece(n)); await w.close(); })().catch(e => w.abort(e).catch(() => { }));
    return new Response(readable, { status, headers: h });
  };

  /* ---- signed out ---- */
  if (p[0] === 'signup' && m === 'POST') {
    const b = await body(req), name = String(b.name || '').trim();
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(name)) throw new Fail(400, 'bad_name');
    await limit('new:' + ip, 5, DAY);
    if ((await q("SELECT count(*) c FROM users WHERE status='pending'").first()).c >= 50) throw new Fail(429, 'full');
    if (await q('SELECT 1 FROM users WHERE uname=?', name.toLowerCase()).first()) throw new Fail(409, 'taken');
    const id = rand(8), [salt, hash] = await passFields(b.key);
    await q("INSERT INTO users(id,uname,name,salt,hash,role,status,created) VALUES(?,?,?,?,?,'user','pending',?)", id, name.toLowerCase(), name, salt, hash, now).run();
    await mark('new:' + ip);
    return json(await pub({ id, name, role: 'user', status: 'pending' }), 200, { 'set-cookie': await session(id) });
  }
  if (p[0] === 'login' && m === 'POST') {
    const b = await body(req), un = String(b.name || '').trim().toLowerCase().slice(0, 40), key = needKey(b.key), kA = 'in:' + ip, kB = 'in:' + un + ':' + ip, kC = 'in:' + un;
    await limit(kB, 8, 15 * 6e4); await limit(kA, 30, 15 * 6e4); await limit(kC, 60, 15 * 6e4);
    const u = await q('SELECT * FROM users WHERE uname=?', un).first();
    const ok = same(await sha((u && u.salt || 'x') + key), u && u.hash || '-'.repeat(64));
    if (!u || !u.hash || !ok) { await mark(kA, kB, kC); throw new Fail(401, 'wrong'); }
    if (u.status === 'off') throw new Fail(403, 'blocked');
    return json(await pub(u), 200, { 'set-cookie': await session(u.id) });
  }
  if (p[0] === 'setpass' && m === 'POST') {   // one-time link: choose a password
    const b = await body(req);
    await limit('set:' + ip, 20, 15 * 6e4);
    const h = await sha(String(b.token || '')), l = await q('SELECT u.*, l.expires FROM links l JOIN users u ON u.id=l.uid WHERE l.id=?', h).first();
    if (!l || l.expires < now) { await mark('set:' + ip); throw new Fail(410, 'expired'); }
    if (!b.key) return json({ name: l.name });
    const [salt, hash] = await passFields(b.key);
    await db.batch([q('UPDATE users SET salt=?,hash=? WHERE id=?', salt, hash, l.id), q('DELETE FROM links WHERE uid=?', l.id), q('DELETE FROM sessions WHERE uid=?', l.id)]);
    return json(await pub(l), 200, { 'set-cookie': await session(l.id) });
  }

  /* ---- view-only links: this one board and the files on it, nothing else, no account needed ---- */
  if (p[0] === 'shared' && m === 'GET') {
    const s = /^[0-9a-f]{32}$/.test(p[1] || '') && await q("SELECT b.uid,b.ver,b.updated,b.doc FROM shares s JOIN boards b ON b.uid=s.uid AND b.id=s.board JOIN users u ON u.id=s.uid WHERE s.id=? AND u.status='ok'", p[1]).first();
    if (!s) throw new Fail(404, 'not_found');
    if (!p[2]) return json(+url.searchParams.get('ver') === s.ver ? { ver: s.ver } : { ver: s.ver, data: { ...JSON.parse(s.doc), updated: s.updated } });
    const f = /^[0-9a-f]{32}$/.test(p[2]) && s.doc.includes(p[2]) && await q('SELECT * FROM files WHERE id=? AND uid=?', p[2], s.uid).first();
    if (!f) throw new Fail(404, 'not_found');
    return serve(f);
  }

  /* ---- who is this ---- */
  let me, sid;
  if (svc) {
    if (!env.SERVICE_KEY || !same(await sha(svc), await sha(env.SERVICE_KEY))) throw new Fail(401, 'signed_out');
    me = await q("SELECT * FROM users WHERE role='owner'").first();
    if (!['boards', 'files', 'file'].includes(p[0])) throw new Fail(403, 'forbidden');
  } else {
    const c = /(?:^|;\s*)mb_s=([0-9a-f]{64})/.exec(req.headers.get('cookie') || '');
    sid = c && await sha(c[1]);
    me = sid && await q('SELECT u.*, s.expires sx FROM sessions s JOIN users u ON u.id=s.uid WHERE s.id=? AND s.expires>?', sid, now).first();
    if (p[0] === 'me' && m === 'GET') {
      if (!me) return json({ status: 'out' });
      const h = {};
      if (me.sx < now + 50 * DAY) { await q('UPDATE sessions SET expires=? WHERE id=?', now + 60 * DAY, sid).run(); h['set-cookie'] = cookie(c[1], 60 * 86400); }
      return json(await pub(me), 200, h);
    }
    if (p[0] === 'logout' && m === 'POST') { if (sid) await q('DELETE FROM sessions WHERE id=?', sid).run(); return json({ ok: 1 }, 200, { 'set-cookie': cookie('', 0) }); }
  }
  if (!me) throw new Fail(401, 'signed_out');
  if (me.status !== 'ok') throw new Fail(403, 'pending');

  /* ---- owner: people ---- */
  if (p[0] === 'users') {
    if (me.role !== 'owner') throw new Fail(403, 'forbidden');
    if (m === 'GET') return json({ users: (await q("SELECT id,name,role,status,created,(SELECT count(*) FROM boards b WHERE b.uid=users.id) boards,(SELECT coalesce(sum(size),0) FROM files f WHERE f.uid=users.id) bytes FROM users ORDER BY status='pending' DESC, role='owner' DESC, created").all()).results });
    const { do: act } = await body(req), t = isId(p[1]) && await q('SELECT * FROM users WHERE id=?', p[1]).first();
    if (!t) throw new Fail(404, 'not_found');
    if (t.role === 'owner') throw new Fail(403, 'forbidden');
    if (act === 'approve') await q("UPDATE users SET status='ok' WHERE id=?", t.id).run();
    else if (act === 'block' && t.status === 'ok') await db.batch([q("UPDATE users SET status='off' WHERE id=?", t.id), q('DELETE FROM sessions WHERE uid=?', t.id), q('DELETE FROM links WHERE uid=?', t.id)]);
    else if (act === 'link' && t.status === 'ok') { const k = rand(24); await db.batch([q('DELETE FROM links WHERE uid=?', t.id), q('INSERT INTO links(id,uid,expires) VALUES(?,?,?)', await sha(k), t.id, now + 2 * DAY)]); return json({ link: `${url.origin}/moodboard/#set=${k}` }); }
    else if (act === 'delete' && t.status !== 'ok') await db.batch(['DELETE FROM chunks WHERE uid=?', 'DELETE FROM files WHERE uid=?', 'DELETE FROM shares WHERE uid=?', 'DELETE FROM boards WHERE uid=?', 'DELETE FROM sessions WHERE uid=?', 'DELETE FROM links WHERE uid=?', 'DELETE FROM users WHERE id=?'].map(s => q(s, t.id)));
    else throw new Fail(400, 'bad_request');
    return json({ ok: 1 });
  }

  /* ---- light check for changes made elsewhere ---- */
  if (p[0] === 'poll' && m === 'GET') {
    const r = await q('SELECT ver FROM boards WHERE uid=? AND id=?', me.id, url.searchParams.get('b') || '').first();
    return json({ ver: r ? r.ver : 0, pending: (await pub(me)).pending });
  }

  /* ---- boards ---- */
  if (p[0] === 'boards') {
    const id = p[1];
    if (!id && m === 'GET') return json({ boards: (await q('SELECT id,name,updated,count FROM boards WHERE uid=? ORDER BY updated DESC', me.id).all()).results });
    if (!isId(id)) throw new Fail(404, 'not_found');
    if (p[2] === 'share') {
      if (m === 'POST') await q('INSERT INTO shares(id,uid,board,created) SELECT ?,uid,id,? FROM boards WHERE uid=? AND id=? ON CONFLICT DO NOTHING', rand(16), now, me.id, id).run();
      if (m === 'DELETE') await q('DELETE FROM shares WHERE uid=? AND board=?', me.id, id).run();
      const s = await q('SELECT id FROM shares WHERE uid=? AND board=?', me.id, id).first();
      return json({ link: s ? `${url.origin}/moodboard/#view=${s.id}` : null });
    }
    if (m === 'GET') {
      const r = await q('SELECT ver,updated,doc,view FROM boards WHERE uid=? AND id=?', me.id, id).first();
      return json(r ? { ver: r.ver, data: { ...JSON.parse(r.doc), updated: r.updated, view: JSON.parse(r.view || 'null') || undefined } } : { ver: 0 });
    }
    if (m === 'PUT') {
      const { ver = 0, data } = await body(req, MAX_DOC + 500);
      if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) throw new Fail(400, 'invalid_argument');
      const name = String(data.name || 'Untitled board').slice(0, 200), a = [name, now, data.nodes.length, JSON.stringify({ name, nodes: data.nodes, edges: data.edges, ...(data.look && typeof data.look === 'object' ? { look: data.look } : {}) }), JSON.stringify(data.view || null)];
      if (ver) {
        const r = await q('UPDATE boards SET name=?,updated=?,count=?,doc=?,view=?,ver=ver+1 WHERE uid=? AND id=? AND ver=? RETURNING ver', ...a, me.id, id, ver).first();
        if (r) return json({ ver: r.ver });
        if (await q('SELECT 1 FROM boards WHERE uid=? AND id=?', me.id, id).first()) throw new Fail(409, 'conflict');
      }
      if ((await q('SELECT count(*) c FROM boards WHERE uid=?', me.id).first()).c >= 200) throw new Fail(413, 'too_many');
      const r = await q('INSERT INTO boards(name,updated,count,doc,view,uid,id,ver) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT DO NOTHING RETURNING ver', ...a, me.id, id).first();
      if (!r) throw new Fail(409, 'conflict');
      return json({ ver: r.ver });
    }
    if (m === 'PATCH') { const { view: v } = await body(req); await q('UPDATE boards SET view=? WHERE uid=? AND id=?', JSON.stringify({ x: +v.x || 0, y: +v.y || 0, z: +v.z || 1 }), me.id, id).run(); return json({ ok: 1 }); }
    if (m === 'DELETE') { await db.batch([q('DELETE FROM shares WHERE uid=? AND board=?', me.id, id), q('DELETE FROM boards WHERE uid=? AND id=?', me.id, id)]); return json({ ok: 1 }); }
  }

  /* ---- files: announced first, then sent in pieces ---- */
  if (p[0] === 'files' && m === 'POST') {
    const b = await body(req), size = Math.floor(+b.size), type = String(b.type || '').split(';')[0].toLowerCase();
    if (!TYPES.test(type)) throw new Fail(415, 'unsupported_type');
    if (!(size > 0) || size > MAX_FILE) throw new Fail(413, 'too_large');
    const used = async () => q('SELECT coalesce(sum(CASE WHEN uid=? THEN size END),0) mine, coalesce(sum(size),0) every FROM files', me.id).first();
    let u = await used();
    if (u.mine + size > quota(me) || u.every + size > MAX_ALL) {   // make room: drop files no board uses any more
      const old = "SELECT id FROM files WHERE uid=?1 AND created<?2 AND NOT EXISTS (SELECT 1 FROM boards b WHERE b.uid=?1 AND instr(b.doc, files.id)>0)";
      await db.batch([q(`DELETE FROM chunks WHERE file IN (${old})`, me.id, now - DAY), q(`DELETE FROM files WHERE id IN (${old})`, me.id, now - DAY)]);
      u = await used();
      if (u.mine + size > quota(me) || u.every + size > MAX_ALL) throw new Fail(413, 'quota_or_state');
    }
    const id = svc && /^[0-9a-f]{32}$/.test(b.id || '') ? b.id : rand(16);
    await q('INSERT INTO files(id,uid,type,size,created) VALUES(?,?,?,?,?)', id, me.id, type, size, now).run();
    return json({ id, chunk: CHUNK });
  }
  if (p[0] === 'file' && /^[0-9a-f]{32}$/.test(p[1] || '')) {
    const f = await q('SELECT * FROM files WHERE id=? AND uid=?', p[1], me.id).first();
    if (!f) throw new Fail(404, 'not_found');
    const parts = Math.ceil(f.size / CHUNK), lenOf = n => n === parts - 1 ? f.size - n * CHUNK : CHUNK;
    if (m === 'PUT') {
      const n = +p[2]; if (!Number.isInteger(n) || n < 0 || n >= parts) throw new Fail(400, 'bad_request');
      if (+req.headers.get('content-length') > CHUNK) throw new Fail(413, 'too_large');
      const d = await req.arrayBuffer(); if (d.byteLength !== lenOf(n)) throw new Fail(400, 'bad_request');
      await q('INSERT OR REPLACE INTO chunks(file,n,uid,data) VALUES(?,?,?,?)', f.id, n, me.id, Buffer.from(d).toString('base64')).run();
      return json({ ok: 1 });
    }
    if (m === 'GET') return serve(f);
  }
  throw new Fail(404, 'not_found');
}
