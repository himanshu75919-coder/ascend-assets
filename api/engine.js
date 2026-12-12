/* /api/engine - login detection, batch import, and the editable site copy.
   Public ops: login, courses, import, sync, getSite
   Owner-only: saveSite (needs the admin token from /api/admin)
*/
import crypto from 'node:crypto';

const BASE = 'https://parmaracademyapi.classx.co.in';
const IMP = 'onyx:v7:imported';
const SITE_KEY = 'onyx:v8:site';
const ADM = 'onyx:v7:admin';
const LI_KEY = Buffer.from('638udh3829162018', 'utf8');
const OFF_HEAD = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', source: 'website', Accept: 'application/json' };

const env = (n) => process.env[n] || '';
const strip = (s) => { let x = String(s || ''); while (x.length && x[x.length - 1] === '/') x = x.slice(0, -1); return x; };
const kvBase = () => strip(env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL'));
const kvTok = () => env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_READ_ONLY_TOKEN');
const kv = (p, b) => fetch(kvBase() + p, {
  method: b === undefined ? 'GET' : 'POST',
  headers: { Authorization: 'Bearer ' + kvTok(), 'Content-Type': 'text/plain' },
  body: b,
  signal: AbortSignal.timeout(20000),
}).then((r) => { if (!r.ok) throw new Error('kv ' + r.status); return r.json(); });
const kvGet = (k) => kv('/get/' + encodeURIComponent(k)).then((r) => r.result);
const kvSet = (k, v) => kv('/set/' + encodeURIComponent(k), v);

const b64u = (b) => { let x = Buffer.from(b).toString('base64'); x = x.split('+').join('-').split('/').join('_'); while (x.length && x[x.length - 1] === '=') x = x.slice(0, -1); return x; };
const unb64 = (s) => Buffer.from(String(s).split('-').join('+').split('_').join('/'), 'base64');
const secret = () => env('SYNC_SECRET') || 'dev';
function adminOk(t) {
  if (!t || typeof t !== 'string' || t.indexOf('.') < 0) return false;
  const parts = t.split('.');
  if (parts.length !== 2) return false;
  const raw = unb64(parts[0]);
  const want = b64u(crypto.createHmac('sha256', secret()).update(raw.toString('utf8')).digest());
  if (parts[1] !== want) return false;
  try { const j = JSON.parse(raw.toString('utf8')); return !!(j && j.x && j.x > Date.now()); } catch (e) { return false; }
}

function decLink(v) {
  if (!v || typeof v !== 'string' || v.indexOf(':') < 0) return '';
  const p = v.split(':');
  try {
    const iv = Buffer.from(p[1], 'base64');
    if (iv.length !== 16) return '';
    const d = crypto.createDecipheriv('aes-128-cbc', LI_KEY, iv);
    return Buffer.concat([d.update(Buffer.from(p[0], 'base64')), d.final()]).toString('utf8').split('').filter((c) => c.charCodeAt(0) > 31).join('').trim();
  } catch (e) { return ''; }
}

function extOf(u) {
  try {
    const p = new URL(u).pathname.toLowerCase();
    const m = /\.([a-z0-9]{2,5})$/i.exec(p);
    return m ? m[1].toLowerCase() : '';
  } catch (e) { return ''; }
}

const pick = (o, keys) => { for (const k of keys) { const v = o[k]; if (typeof v === 'string' && v.trim()) return v.trim(); } return ''; };

function toItem(r, titles, cid) {
  const parent = String(r.parent_id || '');
  let chapter = pick(r, ['filter_name', 'chapter_name', 'folder_name', 'subject_name']);
  if (!chapter && parent && parent !== '0' && parent !== '-1') chapter = titles[parent] || '';
  if (!chapter) chapter = 'All classes';
  const id = String(r.id || '');
  const vids = [];
  const pdfs = [];
  const push = (arr, u, k) => {
    if (!u || !/^https?:/i.test(u)) return;
    if (arr.some((f) => f.u === u)) return;
    arr.push({ u: u, i: id, c: cid, k: k });
  };
  /* one lecture can arrive as a direct file, an HLS playlist or a YouTube id */
  const ytId = (v) => {
    const s = String(v || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  };
  const addVideo = (raw) => {
    const u = decLink(raw) || (/^https?:/i.test(String(raw || '')) ? String(raw) : '');
    if (!u) return;
    const yt = ytId(u);
    if (yt) { push(vids, 'https://www.youtube.com/watch?v=' + yt, 'video'); return; }
    if (['m3u8', 'mp4', 'webm', 'mov', 'mkv'].includes(extOf(u))) push(vids, u, 'video');
  };
  [r.download_link, r.video_player_url, r.file_link, r.download_url_higher_version, r.download_url_lower_version].forEach(addVideo);
  [decLink(r.pdf_link), decLink(r.lecture_summary_url), decLink(r.pdf_summary_link), decLink(r.study_material_link)].forEach((u) => {
    const clean = u && /^https?:/i.test(u) ? u : '';
    if (clean && extOf(clean) === 'pdf') push(pdfs, clean, 'pdf');
  });
  if (Array.isArray(r.livestream_links)) {
    r.livestream_links.forEach((l) => {
      const u = decLink((l && (l.path || l.url)) || '') || String((l && (l.path || l.url)) || '');
      if (/^https?:/i.test(u) && ['m3u8', 'mp4'].includes(extOf(u))) push(vids, u, 'video');
    });
  }
  if (!vids.length && !pdfs.length) return null;
  /* HLS streams start in a fraction of a second and seek by segment, so they
     always go first - the plain MP4 stays as the download / fallback copy. */
  const rank = (f) => {
    const u = String(f.u || '');
    if (/m3u8/i.test(u)) return 0;
    if (/youtube\.com|youtu\.be/i.test(u)) return 1;
    return 2;
  };
  vids.sort((a, b) => rank(a) - rank(b));
  const item = {
    id: id,
    title: pick(r, ['Title', 'title', 'lecture_name', 'name']) || 'Lesson ' + id,
    chapter: chapter,
    videos: vids,
    pdfs: pdfs,
    tests: [],
    officialId: id,
  };
  if (r.thumbnail) item.thumb = String(r.thumbnail);
  if (r.duration) item.dur = Number(r.duration) || 0;
  if (r.date_and_time) item.date = String(r.date_and_time);
  return item;
}

function offHeaders(token, userId) {
  return token ? Object.assign({}, OFF_HEAD, { Authorization: token, 'User-ID': String(userId || '') }) : OFF_HEAD;
}

async function offGet(path, token, userId) {
  const r = await fetch(BASE + path, { headers: offHeaders(token, userId), signal: AbortSignal.timeout(25000) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) { j = { raw: text.slice(0, 200) }; }
  return { http: r.status, json: j };
}

async function offLogin(email, password) {
  const form = new URLSearchParams();
  form.append('email', email);
  form.append('password', password);
  const r = await fetch(BASE + '/post/userLogin', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, OFF_HEAD),
    body: form.toString(),
    signal: AbortSignal.timeout(25000),
  });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) { j = null; }
  return { http: r.status, json: j, text: text.slice(0, 200) };
}

async function contentRows(cid, token, userId) {
  const rows = new Map();
  for (const fw of ['1', '0']) {
    let got = 0;
    for (let start = 0; start <= 900; start += 10) {
      const out = await offGet('/get/course_class_freecontentv2?courseid=' + encodeURIComponent(cid) + '&start=' + start + '&folder_wise_course=' + fw, token, userId);
      if (out.http === 429) throw new Error('official API rate limit (429) — try again in a few minutes');
      const arr = Array.isArray(out.json) ? out.json : (out.json && out.json.data) || [];
      if (!Array.isArray(arr) || !arr.length) break;
      got += arr.length;
      let fresh = 0;
      arr.forEach((r) => { const id = String(r.id || ''); if (id && !rows.has(id)) { rows.set(id, r); fresh++; } });
      if (!fresh) break;
    }
    if (got) break;
  }
  return [...rows.values()];
}

function shapeBatch(cid, name, cover, rows) {
  const titles = {};
  rows.forEach((r) => { if (r && r.id) titles[String(r.id)] = String(r.Title || r.title || '').trim(); });
  const items = [];
  const seen = new Set();
  rows.forEach((r) => {
    const it = toItem(r, titles, String(cid));
    if (!it || seen.has(it.id)) return;
    seen.add(it.id);
    items.push(it);
  });
  const chapters = [];
  items.forEach((i) => { if (chapters.indexOf(i.chapter) < 0) chapters.push(i.chapter); });
  return {
    id: 'off-' + cid,
    name: name || 'Official batch ' + cid,
    cover: cover || '',
    chapters: chapters,
    items: items,
    officialId: String(cid),
    importedAt: new Date().toISOString(),
  };
}

async function saveBatch(batch) {
  let imp = [];
  try { const raw = await kvGet(IMP); imp = raw ? JSON.parse(raw) : []; } catch (e) { imp = []; }
  if (!Array.isArray(imp)) imp = [];
  const at = imp.findIndex((x) => x.id === batch.id);
  if (at >= 0) imp[at] = batch; else imp.push(batch);
  await kvSet(IMP, JSON.stringify(imp));
  return imp.length;
}

/* ---------- admin guard: password + authenticator + device checks ---------- */
const AUTH_KEY = 'onyx:v9:auth';
const THROTTLE = 'onyx:v9:throttle';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32decode(str) {
  const s = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of s) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpAt(secretB32, ms) {
  const key = b32decode(secretB32);
  const step = Math.floor((ms || Date.now()) / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(step / 4294967296), 0);
  buf.writeUInt32BE(step % 4294967296, 4);
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const code = (((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000;
  return String(code).padStart(6, '0');
}
function totpOk(secretB32, code) {
  const c = String(code || '').replace(/[^0-9]/g, '');
  if (c.length !== 6 || !secretB32) return false;
  for (const d of [-1, 0, 1]) if (totpAt(secretB32, Date.now() + d * 30000) === c) return true;
  return false;
}
function mint(payload, ms) {
  const p = JSON.stringify(Object.assign({}, payload, { i: Date.now(), x: Date.now() + (ms || 300000) }));
  return b64u(p) + '.' + b64u(crypto.createHmac('sha256', secret()).update(p).digest());
}
function readToken(t) {
  if (!adminOk(t)) return null;
  try { return JSON.parse(unb64(t.split('.')[0]).toString('utf8')); } catch (e) { return null; }
}
/* "sign out everywhere" writes a kick stamp; every token minted before it dies at once */
async function kickedAt() {
  try { const a = await readAuth(); return Number(a.kickAt || 0); } catch (e) { return 0; }
}
async function sessionFresh(p) {
  if (!p) return false;
  const k = await kickedAt();
  return !(k && Number(p.i || 0) < k);
}
async function ownerOk(t) {
  const p = readToken(t);
  if (!p || !p.e) return null;
  return (await sessionFresh(p)) ? p : null;
}
async function readAuth() {
  try { const raw = await kvGet(AUTH_KEY); if (raw) { const j = JSON.parse(raw); if (j && typeof j === 'object') return j; } } catch (e) {}
  return { login: '', secret: '', pending: '', devices: [], pendingDevices: [] };
}
const saveAuth = (a) => kvSet(AUTH_KEY, JSON.stringify(a));
async function adminCred() {
  try { const raw = await kvGet(ADM); if (raw) { const j = JSON.parse(raw); if (j && j.hash && j.salt) return j; } } catch (e) {}
  return null;
}
const shaPass = (salt, pass) => crypto.createHash('sha256').update(salt + ':' + pass).digest('hex');
const ipOf = (req) => String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket && req.socket.remoteAddress || '').trim().slice(0, 45);
const uaOf = (req) => String(req.headers['user-agent'] || '').slice(0, 160);

const LOCK_MS = 15 * 60 * 1000;
const LOCK_TRIES = 5;
/* one shared counter for the single admin account + one per IP: rotating the
   alias (admin / owner / email) or the letter case cannot buy extra attempts,
   and a spent lock really expires after 15 minutes instead of lasting forever. */
function throttleKey(kind, val) {
  return THROTTLE + ':' + kind + ':' + crypto.createHash('sha1').update(String(val)).digest('hex').slice(0, 12);
}
async function readThrottle(key) {
  let th = { n: 0, at: 0 };
  try { const raw = await kvGet(key); if (raw) th = JSON.parse(raw) || th; } catch (e) {}
  if (th.n >= LOCK_TRIES && Date.now() - Number(th.at || 0) > LOCK_MS) th = { n: 0, at: 0 };
  return th;
}
async function bumpThrottle(keys) {
  let worst = { n: 0, at: Date.now() };
  for (const key of keys) {
    const th = await readThrottle(key);
    const next = { n: (th.n || 0) + 1, at: Date.now() };
    await kvSet(key, JSON.stringify(next)).catch(() => {});
    if (next.n > worst.n) worst = next;
  }
  return worst;
}
const clearThrottle = (keys) => Promise.all(keys.map((k) => kvSet(k, JSON.stringify({ n: 0, at: Date.now() })).catch(() => {})));

async function guardOp(op, body, req, res) {
  if (op === 'authUnlock') {
    /* owner escape hatch: SYNC_SECRET or an already valid owner token clears every lock */
    const key = String(body.key || '');
    const viaKey = key && key === String(process.env.SYNC_SECRET || '-');
    if (!viaKey && !adminOk(String(body.auth || ''))) { res.status(401).json({ ok: false, error: 'not allowed' }); return; }
    const ip = ipOf(req);
    const keys = [throttleKey('admin', 'onyx'), throttleKey('ip', ip || 'n/a')];
    await clearThrottle(keys);
    res.status(200).json({ ok: true, cleared: keys.length, at: new Date().toISOString() });
    return;
  }
  if (op === 'authReset2fa' && String(body.key || '')) {
    /* lost authenticator / lost only device: reset with the Vercel SYNC_SECRET + password */
    const keyOk = String(body.key) === String(process.env.SYNC_SECRET || '-');
    if (!keyOk) { res.status(401).json({ ok: false, error: 'not allowed' }); return; }
    const cred0 = await adminCred();
    if (!cred0) { res.status(500).json({ ok: false, error: 'admin credential missing' }); return; }
    if (shaPass(cred0.salt, String(body.password || '')) !== cred0.hash) { res.status(401).json({ ok: false, error: 'Password is wrong' }); return; }
    const a0 = await readAuth();
    a0.secret = ''; a0.pending = ''; a0.activatedAt = ''; a0.devices = []; a0.pendingDevices = [];
    await saveAuth(a0);
    await clearThrottle([throttleKey('admin', 'onyx'), throttleKey('ip', ipOf(req) || 'n/a')]);
    res.status(200).json({ ok: true, reset: true, via: 'sync-key', at: new Date().toISOString() });
    return;
  }
  if (op === 'authInit') {
    const user = String(body.user || body.email || '').trim().toLowerCase();
    const pass = String(body.password || '');
    const cred = await adminCred();
    if (!cred) { res.status(500).json({ ok: false, error: 'admin credential missing' }); return; }
    const ip = ipOf(req);
    const tk = throttleKey('admin', 'onyx');
    const ipk = throttleKey('ip', ip || 'n/a');
    const th = await readThrottle(tk);
    const thIp = await readThrottle(ipk);
    const lockedFor = Math.max(th.n >= LOCK_TRIES ? LOCK_MS - (Date.now() - Number(th.at || 0)) : 0, thIp.n >= LOCK_TRIES * 3 ? LOCK_MS - (Date.now() - Number(thIp.at || 0)) : 0);
    if (lockedFor > 0) {
      res.status(429).json({ ok: false, error: 'Too many wrong attempts. Try again in ' + Math.ceil(lockedFor / 60000) + ' min.', locked: Math.ceil(lockedFor / 1000) });
      return;
    }
    const aliases = [String(cred.email).toLowerCase(), 'himanshu', 'admin', 'owner'];
    const passOk = aliases.indexOf(user) >= 0 && shaPass(cred.salt, pass) === cred.hash;
    if (!passOk) {
      const worst = await bumpThrottle([tk, ipk]);
      if (worst.n >= LOCK_TRIES) {
        res.status(429).json({ ok: false, error: 'Too many wrong attempts. Locked for 15 minutes.', locked: 900 });
        return;
      }
      res.status(401).json({ ok: false, error: 'Wrong username or password', attempts: worst.n, left: Math.max(0, LOCK_TRIES - worst.n) });
      return;
    }
    await clearThrottle([tk, ipk]);
    const a = await readAuth();
    if (!a.login) { a.login = cred.email; await saveAuth(a); }
    res.status(200).json({ ok: true, stage: a.secret ? 'totp' : 'setup', ticket: mint({ u: cred.email, s: 'totp' }, 600000), email: cred.email, devices: (a.devices || []).length });
    return;
  }
  if (op === 'authSetup') {
    const t = readToken(String(body.ticket || ''));
    if (!t || t.s !== 'totp') { res.status(401).json({ ok: false, error: 'session expired — sign in again' }); return; }
    const a = await readAuth();
    if (a.secret) { res.status(200).json({ ok: true, already: true }); return; }
    if (!a.pending) { a.pending = b32encode(crypto.randomBytes(20)); await saveAuth(a); }
    const label = 'AscendOnyx Admin (' + t.u + ')';
    const uri = 'otpauth://totp/' + encodeURIComponent(label) + '?secret=' + a.pending + '&issuer=AscendOnyx&algorithm=SHA1&digits=6&period=30';
    res.status(200).json({ ok: true, secret: a.pending, otpauth: uri });
    return;
  }
  if (op === 'authTotp') {
    const t = readToken(String(body.ticket || ''));
    if (!t || t.s !== 'totp') { res.status(401).json({ ok: false, error: 'session expired — sign in again' }); return; }
    const did = String(body.deviceId || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64);
    if (!did) { res.status(400).json({ ok: false, error: 'device id missing' }); return; }
    const a = await readAuth();
    const sec = a.secret || a.pending;
    if (!sec) { res.status(400).json({ ok: false, error: 'Authenticator is not set up yet' }); return; }
    if (!totpOk(sec, body.code)) { res.status(401).json({ ok: false, error: 'That 6-digit code is not valid — check your authenticator app' }); return; }
    if (!a.secret) { a.secret = a.pending; a.pending = ''; a.activatedAt = new Date().toISOString(); }
    if (!Array.isArray(a.devices)) a.devices = [];
    if (!Array.isArray(a.pendingDevices)) a.pendingDevices = [];
    const known = a.devices.find((d) => d.id === did);
    if (!a.devices.length) {
      a.devices.push({ id: did, ua: uaOf(req), ip: ipOf(req), first: Date.now(), last: Date.now(), label: 'Primary device' });
      await saveAuth(a);
      res.status(200).json({ ok: true, token: mint({ e: t.u }, 30 * 86400000), email: t.u, device: 'primary', devices: a.devices.length });
      return;
    }
    if (known) {
      known.last = Date.now(); known.ip = ipOf(req); known.ua = uaOf(req);
      a.pendingDevices = a.pendingDevices.filter((p) => p.id !== did);
      await saveAuth(a);
      res.status(200).json({ ok: true, token: mint({ e: t.u }, 30 * 86400000), email: t.u, device: 'known', devices: a.devices.length });
      return;
    }
    a.pendingDevices = a.pendingDevices.filter((p) => p.id !== did);
    a.pendingDevices.push({ id: did, ua: uaOf(req), ip: ipOf(req), at: Date.now() });
    a.pendingDevices = a.pendingDevices.slice(-8);
    await saveAuth(a);
    res.status(403).json({ ok: false, needsApproval: true, error: 'New device blocked. Approve it from Security → Devices on an approved device.' });
    return;
  }
  /* everything below needs a full owner session */
  const t = await ownerOk(String(body.auth || ''));
  if (!t || !t.e) { res.status(401).json({ ok: false, error: 'admin sign in required' }); return; }
  if (op === 'authWho') {
    const a = await readAuth();
    res.status(200).json({ ok: true, email: t.e, twoFactor: !!a.secret, devices: a.devices || [], pendingDevices: a.pendingDevices || [], since: a.createdAt || null });
    return;
  }
  if (op === 'authDevices') {
    const a = await readAuth();
    if (!Array.isArray(a.devices)) a.devices = [];
    if (!Array.isArray(a.pendingDevices)) a.pendingDevices = [];
    const cmd = String(body.cmd || '');
    const id = String(body.deviceId || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64);
    if (cmd === 'approve') {
      const p = a.pendingDevices.find((x) => x.id === id);
      if (!p) throw new Error('pending device not found');
      if (a.devices.length >= 5) throw new Error('device limit reached — remove one first');
      a.devices.push({ id: id, ua: p.ua, ip: p.ip, first: p.at || Date.now(), last: Date.now(), label: String(body.label || 'Approved device').slice(0, 40) });
      a.pendingDevices = a.pendingDevices.filter((x) => x.id !== id);
      await saveAuth(a);
    } else if (cmd === 'revoke') {
      a.devices = a.devices.filter((x) => x.id !== id);
      a.pendingDevices = a.pendingDevices.filter((x) => x.id !== id);
      await saveAuth(a);
    } else if (cmd === 'label') {
      const d = a.devices.find((x) => x.id === id);
      if (d) { d.label = String(body.label || d.label).slice(0, 40); await saveAuth(a); }
    } else if (cmd === 'clearPending') {
      a.pendingDevices = [];
      await saveAuth(a);
    }
    res.status(200).json({ ok: true, devices: a.devices, pendingDevices: a.pendingDevices });
    return;
  }
  if (op === 'authPass') {
    const cred = await adminCred();
    if (!cred) throw new Error('admin credential missing');
    if (shaPass(cred.salt, String(body.current || '')) !== cred.hash) throw new Error('Current password is wrong');
    const next = String(body.next || '');
    if (next.length < 8) throw new Error('New password must be at least 8 characters');
    const salt = crypto.randomBytes(8).toString('hex');
    await kvSet(ADM, JSON.stringify({ email: cred.email, salt: salt, hash: shaPass(salt, next) }));
    res.status(200).json({ ok: true, email: cred.email, changedAt: new Date().toISOString() });
    return;
  }
  if (op === 'authReset2fa') {
    /* owner recovery path: works without a session when the SYNC_SECRET is given
       (useful after losing the authenticator or the only approved device). */
    const viaKey = String(body.key || '') && String(body.key || '') === String(process.env.SYNC_SECRET || '-');
    const cred = await adminCred();
    if (!cred) throw new Error('admin credential missing');
    if (shaPass(cred.salt, String(body.password || '')) !== cred.hash) throw new Error('Password is wrong');
    const a = await readAuth();
    a.secret = ''; a.pending = ''; a.activatedAt = '';
    await saveAuth(a);
    res.status(200).json({ ok: true, reset: true });
    return;
  }
  if (op === 'authKickAll') {
    const a = await readAuth();
    a.devices = []; a.pendingDevices = [];
    a.kickAt = Date.now();
    await saveAuth(a);
    res.status(200).json({ ok: true, devices: 0, sessionsRevoked: true, at: new Date(a.kickAt).toISOString() });
    return;
  }
  res.status(400).json({ ok: false, error: 'unknown guard op' });
}

const COPY_META = {"defaults":{"brand":"ascend","brandSub":"ONYX EDITION","navTitle":"YOUR STUDY SPACE","navHome":"Home","navNew":"Nayi classes","navBatches":"My batches","navNotes":"PDF library","navTests":"Quizzes & tests","navSaved":"Saved lessons","quickTitle":"QUICK ACCESS","supportTitle":"HERE TO HELP","supportHead":"Stuck on something?","supportText":"Report a file or get support.","supportBtn":"Message @StudyOnyx ↗","devTitle":"DESIGNED & POWERED BY","devName":"ĦƗMȺNSĦᵾ乂","devHandle":"@StudyOnyx","topLabel":"Your library. Uninterrupted.","searchPlaceholder":"Search chapters, lectures, PDFs…","helpLink":"Support ↗","footerBy":"Powered by","footerHelp":"Support & help:","adminLink":"Update classes","heroEyebrow":"LESS WAITING. MORE LEARNING.","heroTitle":"Your entire batch. One clear space.","heroText":"Lectures, PDFs and instant practice, arranged chapter by chapter.","heroBtn":"Explore my batches ↗","batchTitle":"Your batches. Your next level.","batchSub":"Choose your subject, open a chapter and start studying.","newTitle":"Nayi classes.","newSub":"Har din apne aap — jab bhi naya lecture, PDF ya test aata hai, yahan sabse pehle dikhta hai.","notesTitle":"Your PDF library.","testsTitle":"Practice, without the wait.","savedTitle":"Saved for your next session.","searchTitle":"Find your next lesson.","libSub":"All material stays connected to its original batch and chapter.","testsSub":"Original questions in a lightweight, built-in practice player.","libSearchLabel":"SEARCH YOUR MATERIAL","libSearchPlaceholder":"Search titles or chapters…","gateTitle":"Sign in with your Parmar ID","gateSub":"Aapke purchased batches khud detect ho jayenge. Naya batch aaya to apne aap add ho jayega.","gateBtn":"Sign in & sync my batches","gateSkip":"Skip for now →","gateNote":"Password sirf official API ko jaata hai — hamare server par save nahi hota.","accountSignIn":"Sign in","accountSignOut":"Sign out","syncChecking":"Checking your batches…"},"groups":[{"title":"Brand & shell","keys":[["brand","Brand name"],["brandSub","Brand sub-line"],["topLabel","Top bar text"],["searchPlaceholder","Search box placeholder"],["helpLink","Top bar help link"]]},{"title":"Sidebar navigation","keys":[["navTitle","Section label"],["navHome","Home"],["navNew","New classes"],["navBatches","My batches"],["navNotes","PDF library"],["navTests","Quizzes & tests"],["navSaved","Saved lessons"],["quickTitle","Second section label"]]},{"title":"Home hero","keys":[["heroEyebrow","Eyebrow"],["heroTitle","Big headline"],["heroText","Sub text"],["heroBtn","Button text"]]},{"title":"Page headings","keys":[["batchTitle","Batches page title"],["batchSub","Batches page sub"],["newTitle","New classes title"],["newSub","New classes sub"],["notesTitle","PDF library title"],["testsTitle","Quizzes title"],["savedTitle","Saved title"],["searchTitle","Search title"],["libSub","Library sub text"],["testsSub","Quizzes sub text"],["libSearchLabel","Library search label"],["libSearchPlaceholder","Library search placeholder"]]},{"title":"Login screen","keys":[["gateTitle","Login title"],["gateSub","Login sub text"],["gateBtn","Login button"],["gateSkip","Skip link"],["gateNote","Login note"],["syncChecking","Sync toast"],["accountSignIn","Account: sign in"],["accountSignOut","Account: sign out"]]},{"title":"Support & footer","keys":[["supportTitle","Support eyebrow"],["supportHead","Support heading"],["supportText","Support text"],["supportBtn","Support button"],["devTitle","Designer label"],["devName","Designer name"],["devHandle","Designer handle"],["footerBy","Footer prefix"],["footerHelp","Footer help label"],["adminLink","Admin link text"]]}]};

const SET_KEY = 'onyx:v9:settings';

/* ---------------------------------------------------------------- Supabase --
   Analytics + student reports live in Postgres (project ascend-core schema in
   studyking-vidyagram). Keys stay on the server: the browser only ever talks to
   this endpoint, which validates the origin first. */
const SB_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = String(process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SECRET_KEY || '');
const sbReady = () => !!(SB_URL && SB_KEY);
const SYNC = String(process.env.SYNC_SECRET || '-');
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
async function sbFetch(path, init) {
  if (!sbReady()) throw new Error('supabase not configured');
  const r = await fetch(SB_URL + path, Object.assign({
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(9000),
  }, init || {}));
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  if (!r.ok) throw new Error('supabase ' + r.status + ' ' + String(text).slice(0, 120));
  return json;
}
const sbInsert = (table, row) => sbFetch('/rest/v1/' + table, { method: 'POST', body: JSON.stringify(row), headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' } });

const SET_DEFAULT = {
  maintenance: { on: false, title: 'Thodi der ka break.', text: 'Site par maintenance chal raha hai. Kuch hi minute me wapas aa jayega.' },
  login: { required: true, allowSkip: false },
  joinGate: { on: true, link1: 'https://t.me/+Jlp6eWIQqDU4NzM1', link2: 'https://t.me/RAJNISHPRIME', label1: 'Study updates', label2: 'RAJNISH PRIME' },
  features: { notes: true, tests: true, saved: true, search: true, newPage: true, autosync: true, pdfLibrary: true },
  links: { supportHandle: 'StudyOnyx' },
  banner: { on: false, text: '', link: '' },
  batches: { hidden: [], order: [] },
  updatedAt: null,
};
const HOST_OK = ['ascend-toppers.vercel.app', 'ascend-toppers-himanshu75919-coder.vercel.app'];
function originOk(req) {
  const o = String(req.headers.origin || req.headers.referer || '');
  if (!o) return true;
  try {
    const h = new URL(o).hostname;
    if (HOST_OK.indexOf(h) >= 0) return true;
    if (/^ascend-toppers[a-z0-9-]*\.vercel\.app$/.test(h)) return true;
    if (h === 'localhost' || h === '127.0.0.1') return true;
    return false;
  } catch (e) { return false; }
}
function mergeSettings(stored) {
  const out = JSON.parse(JSON.stringify(SET_DEFAULT));
  if (stored && typeof stored === 'object') Object.keys(stored).forEach((k) => {
    if (k && typeof stored[k] === 'object' && stored[k] && !Array.isArray(stored[k])) out[k] = Object.assign({}, out[k] || {}, stored[k]);
    else out[k] = stored[k];
  });
  return out;
}
const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';
function cleanSettings(body) {
  const d = mergeSettings(body && body.settings);
  return {
    maintenance: { on: bool(d.maintenance.on), title: String(d.maintenance.title || '').slice(0, 120), text: String(d.maintenance.text || '').slice(0, 400) },
    login: { required: bool(d.login.required), allowSkip: bool(d.login.allowSkip) },
    joinGate: {
      on: bool(d.joinGate.on),
      link1: String(d.joinGate.link1 || '').slice(0, 300),
      link2: String(d.joinGate.link2 || '').slice(0, 300),
      label1: String(d.joinGate.label1 || '').slice(0, 60),
      label2: String(d.joinGate.label2 || '').slice(0, 60),
    },
    features: {
      notes: bool(d.features.notes), tests: bool(d.features.tests), saved: bool(d.features.saved),
      search: bool(d.features.search), newPage: bool(d.features.newPage), autosync: bool(d.features.autosync), pdfLibrary: bool(d.features.pdfLibrary),
    },
    links: { supportHandle: String(d.links.supportHandle || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40) },
    banner: { on: bool(d.banner.on), text: String(d.banner.text || '').slice(0, 200), link: String(d.banner.link || '').slice(0, 300) },
    batches: {
      hidden: (Array.isArray(d.batches && d.batches.hidden) ? d.batches.hidden : []).map((x) => String(x).slice(0, 40)).slice(0, 80),
      order: (Array.isArray(d.batches && d.batches.order) ? d.batches.order : []).map((x) => String(x).slice(0, 40)).slice(0, 80),
    },
    updatedAt: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  if (String(req.method || '').toUpperCase() === 'OPTIONS') { res.status(204).end(); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  res.setHeader('cache-control', 'no-store');
  const op = String(body.op || 'getSite');
  if (!originOk(req)) { res.status(403).json({ ok: false, error: 'This copy of the site is not authorised (origin blocked).' }); return; }

  try {
    if (/^auth/.test(op)) { await guardOp(op, body, req, res); return; }

    /* -------------------------------------------------- analytics + reports */
    if (op === 'track') {
      const kind = String(body.kind || 'view');
      const OK = ['view', 'video', 'pdf', 'search', 'login', 'share'];
      if (!sbReady()) { res.status(200).json({ ok: false, error: 'analytics off' }); return; }
      if (OK.indexOf(kind) < 0) { res.status(200).json({ ok: false, error: 'bad kind' }); return; }
      try {
        await sbInsert('ascend_events', {
          kind,
          course_id: clip(body.courseId, 40) || null,
          item_id: clip(body.itemId, 120) || null,
          label: clip(body.label, 160) || null,
          ms: Math.max(0, Math.min(86400000, Number(body.ms) || 0)) || null,
          device: clip(body.device, 24) || null,
          session: clip(body.session, 40) || null,
          ua: uaOf(req),
        });
        res.status(200).json({ ok: true });
      } catch (e) { res.status(200).json({ ok: false, error: String((e && e.message) || e).slice(0, 120) }); }
      return;
    }
    if (op === 'report') {
      if (!sbReady()) { res.status(200).json({ ok: false, error: 'reports off' }); return; }
      const msg = clip(body.message, 600);
      if (msg.length < 4) { res.status(200).json({ ok: false, error: 'message too short' }); return; }
      try {
        await sbInsert('ascend_reports', {
          course_id: clip(body.courseId, 40) || null,
          item_id: clip(body.itemId, 120) || null,
          kind: clip(body.reportKind, 24) || 'broken',
          message: msg,
          contact: clip(body.contact, 80) || null,
          ua: uaOf(req),
        });
        res.status(200).json({ ok: true });
      } catch (e) { res.status(200).json({ ok: false, error: String((e && e.message) || e).slice(0, 120) }); }
      return;
    }
    if (op === 'syncLog') {
      if (String(body.key || '') !== SYNC) { res.status(401).json({ ok: false, error: 'bad key' }); return; }
      try {
        await sbInsert('ascend_sync_runs', {
          source: clip(body.source, 40) || 'github-actions',
          ok: body.ok === true,
          batches: Math.max(0, Number(body.batches) || 0),
          rows: Math.max(0, Number(body.rows) || 0),
          duration_ms: Math.max(0, Number(body.durationMs) || 0) || null,
          detail: body.detail && typeof body.detail === 'object' ? body.detail : null,
          run_url: clip(body.runUrl, 300) || null,
        });
        res.status(200).json({ ok: true });
      } catch (e) { res.status(200).json({ ok: false, error: String((e && e.message) || e).slice(0, 120) }); }
      return;
    }
    if (op === 'stats') {
      const owner = await ownerOk(String(body.auth || ''));
      if (!owner && String(body.key || '') !== SYNC) { res.status(401).json({ ok: false, error: 'admin sign in required' }); return; }
      if (!sbReady()) { res.status(200).json({ ok: false, error: 'analytics off' }); return; }
      try {
        const data = await sbFetch('/rest/v1/rpc/ascend_stats', { method: 'POST', body: '{}' });
        res.status(200).json({ ok: true, stats: data });
      } catch (e) { res.status(200).json({ ok: false, error: String((e && e.message) || e).slice(0, 160) }); }
      return;
    }
    if (op === 'copyMeta') { res.status(200).json({ ok: true, defaults: COPY_META.defaults, groups: COPY_META.groups }); return; }
    if (op === 'getSettings') {
      let st = null;
      try { const raw = await kvGet(SET_KEY); st = raw ? JSON.parse(raw) : null; } catch (e) { st = null; }
      res.status(200).json({ ok: true, settings: mergeSettings(st) });
      return;
    }
    if (op === 'saveSettings') {
      if (!(await ownerOk(String(body.auth || '')))) { res.status(401).json({ ok: false, error: 'admin sign in required' }); return; }
      const clean = cleanSettings(body);
      await kvSet(SET_KEY, JSON.stringify(clean));
      res.status(200).json({ ok: true, settings: clean });
      return;
    }
    if (op === 'getSite') {
      let copy = null;
      try { const raw = await kvGet(SITE_KEY); copy = raw ? JSON.parse(raw) : null; } catch (e) { copy = null; }
      res.status(200).json({ ok: true, copy: copy || {} });
      return;
    }

    if (op === 'saveSite') {
      if (!(await ownerOk(body.auth || ''))) { res.status(401).json({ ok: false, error: 'Admin login required' }); return; }
      const copy = body.copy && typeof body.copy === 'object' ? body.copy : null;
      if (!copy) throw new Error('copy object required');
      const text = JSON.stringify(copy);
      if (text.length > 240000) throw new Error('too much text (max 240 KB)');
      await kvSet(SITE_KEY, text);
      res.status(200).json({ ok: true, keys: Object.keys(copy).length, savedAt: new Date().toISOString() });
      return;
    }

    if (op === 'probe') {
      const url = String(body.url || '');
      if (!/^https?:\/\//i.test(url)) throw new Error('url required');
      let status = 0;
      let type = '';
      try {
        const ph = { Range: 'bytes=0-1' };
        if (/appx\.co\.in|kaxa\.in|classx\.co\.in/i.test(url)) { ph.referer = 'https://parmaracademy.classx.co.in/'; ph.origin = 'https://parmaracademy.classx.co.in'; }
        const r = await fetch(url, { method: 'GET', headers: ph, signal: AbortSignal.timeout(9000) });
        status = r.status;
        type = String(r.headers.get('content-type') || '');
      } catch (e) {
        status = 0;
      }
      res.status(200).json({ ok: true, status: status, type: type, alive: status >= 200 && status < 400 });
      return;
    }

    if (op === 'login') {
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      if (!email || !password) throw new Error('id and password required');
      const out = await offLogin(email, password);
      const d = (out.json && out.json.data) || {};
      const token = d.token || d.access_token || '';
      if (!token) {
        res.status(401).json({ ok: false, error: (out.json && (out.json.message || out.json.msg)) || 'login failed', http: out.http });
        return;
      }
      res.status(200).json({ ok: true, token: token, userId: String(d.userid || d.user_id || ''), name: d.name || '', email: email, paid: String(d.is_paid_user || '') });
      return;
    }

    if (op === 'courses') {
      const token = String(body.token || '');
      const userId = String(body.userId || '');
      if (!token || !userId) throw new Error('login first');
      const mine = await offGet('/get/mycoursev2?userid=' + encodeURIComponent(userId), token, userId);
      if (mine.http === 429) throw new Error('official API rate limit (429) — try again in a few minutes');
      const arrA = Array.isArray(mine.json) ? mine.json : (mine.json && mine.json.data) || [];
      const rows = [];
      const seen = {};
      (Array.isArray(arrA) ? arrA : []).forEach((b) => {
        const id = String(b.id || b.course_id || '');
        if (!id || seen[id]) return;
        seen[id] = 1;
        rows.push({
          id: id,
          name: String(b.title || b.name || b.course_name || 'Batch ' + id),
          cover: String(b.image || b.thumbnail || b.image_url || b.course_image || ''),
          paid: true,
        });
      });
      const pur = await offGet('/get/get_all_purchasesv2?userid=' + encodeURIComponent(userId), token, userId);
      const arrB = Array.isArray(pur.json) ? pur.json : (pur.json && pur.json.data) || [];
      (Array.isArray(arrB) ? arrB : []).forEach((p) => {
        if (!/course/i.test(String(p.itemtype || 'course'))) return;
        const c = (p.coursedt || [])[0] || {};
        const id = String(c.id || p.itemid || '');
        if (!id || seen[id]) return;
        seen[id] = 1;
        rows.push({
          id: id,
          name: String(c.course_name || c.title || 'Course ' + id),
          cover: String(c.course_thumbnail || c.course_image || ''),
          paid: Number(p.price || 0) > 0,
        });
      });
      res.status(200).json({ ok: true, count: rows.length, courses: rows, http: mine.http });
      return;
    }

    if (op === 'cronInfo') {
      const raw = await kvGet('onyx:v9:cron');
      let last = null;
      try { last = raw ? JSON.parse(raw) : null; } catch (e) { last = null; }
      res.setHeader('cache-control', 'no-store');
      res.status(200).json({ ok: true, last: last });
      return;
    }

    if (op === 'import') {
      const token = String(body.token || '');
      const userId = String(body.userId || '');
      /* a batch import must come from a signed-in student, the owner, or the daily cron */
      const wants = Boolean(String(body.key || '') && String(body.key || '') === String(process.env.SYNC_SECRET || '-'));
      if (!wants && !(await ownerOk(String(body.auth || '')))) {
        if (!token || !userId) { res.status(401).json({ ok: false, error: 'import needs a signed-in account' }); return; }
        /* a token on its own is not enough - the upstream must still accept it, so a
           made-up token cannot overwrite a batch with an empty/paywalled version. */
        let live = false;
        try {
          const chk = await offGet('/get/mycoursev2?userid=' + encodeURIComponent(userId), token, userId);
          live = chk.http > 0 && chk.http < 400;
        } catch (e) { live = false; }
        if (!live) { res.status(401).json({ ok: false, error: 'session expired — sign in again' }); return; }
      }
      const cid = String(body.courseId || '').replace(/[^0-9]/g, '');
      if (!cid) throw new Error('courseId required');
      const rows = Array.isArray(body.rows) && body.rows.length ? body.rows.slice(0, 3000) : await contentRows(cid, token, userId);
      if (!rows.length) throw new Error('no content rows for this batch');
      const batch = shapeBatch(cid, String(body.name || ''), String(body.cover || ''), rows);
      if (!batch.items.length) throw new Error('rows found but nothing playable');
      const total = await saveBatch(batch);
      res.status(200).json({ ok: true, batch: { id: batch.id, name: batch.name, items: batch.items.length, chapters: batch.chapters.length, videos: batch.items.reduce((n, i) => n + i.videos.length, 0), pdfs: batch.items.reduce((n, i) => n + i.pdfs.length, 0) }, stored: total });
      return;
    }

    throw new Error('unknown op');
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
}
