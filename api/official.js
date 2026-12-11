/* /api/official — admin gate + official-site imports.
 * Admin auth: KV onyx:v7:admin {email, salt, hash} with a built-in default; HMAC token (30 days).
 */
import crypto from 'node:crypto';

const BASE_DEFAULT = 'https://parmaracademyapi.classx.co.in';
const CRED = 'onyx:v7:official';
const IMP = 'onyx:v7:imported';
const ADM = 'onyx:v7:admin';

const DEFAULT_ADMIN = {
  email: 'himanshu74919@gmail.com',
  salt: '2b9519bf21bf',
  hash: '5c0f5220534b0c4831a286c723182bc0c1b434f19c9e53ae4299009e4091712d',
};

const env = (n) => process.env[n] || '';
const kvBase = () => (env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL')).replace(/\/+$/, '');
const kvTok = () => env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_READ_ONLY_TOKEN');

function kv(path, body) {
  return fetch(kvBase() + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + kvTok(), 'Content-Type': 'text/plain' },
    body: body === undefined ? undefined : body,
    signal: AbortSignal.timeout(20000),
  }).then((r) => {
    if (!r.ok) throw new Error('kv ' + r.status);
    return r.json();
  });
}
const kvGet = (k) => kv('/get/' + encodeURIComponent(k)).then((r) => r.result);
const kvSet = (k, v) => kv('/set/' + encodeURIComponent(k), v);

/* ---------------- admin auth ---------------- */
const hashPass = (salt, pass) => crypto.createHash('sha256').update(salt + ':' + pass).digest('hex');

async function readAdmin() {
  try {
    const raw = await kvGet(ADM);
    if (raw) {
      const j = JSON.parse(raw);
      if (j && j.hash && j.salt) return j;
    }
  } catch (e) {}
  return DEFAULT_ADMIN;
}

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sign = (payload) => b64u(payload) + '.' + b64u(crypto.createHmac('sha256', env('SYNC_SECRET') || 'dev').update(payload).digest());

function makeToken(email) {
  const payload = JSON.stringify({ e: email, x: Date.now() + 30 * 86400000 });
  return sign(payload);
}

function checkToken(token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  const want = b64u(crypto.createHmac('sha256', env('SYNC_SECRET') || 'dev').update(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).digest());
  if (parts[1] !== want) return null;
  try {
    const j = JSON.parse(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!j || !j.x || j.x < Date.now()) return null;
    return j;
  } catch (e) {
    return null;
  }
}

/* ---------------- official creds (legacy server-side path) ---------------- */
const keyBytes = () => crypto.createHash('sha256').update(env('ONYX_ENCRYPTION_KEY') + ':official').digest();

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv, { authTagLength: 16 });
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function decrypt(b64) {
  const raw = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', keyBytes(), raw.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
}
async function readCred() {
  try {
    const raw = await kvGet(CRED);
    return raw ? decrypt(raw) : null;
  } catch (e) {
    return null;
  }
}
async function readImported() {
  try {
    const raw = await kvGet(IMP);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function headers(cred, extra) {
  const h = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', source: 'website', Accept: 'application/json' };
  if (cred && cred.token) {
    h.Authorization = cred.token;
    h['User-ID'] = String(cred.userId || '');
  }
  return Object.assign(h, extra || {});
}

async function tryLogin(init) {
  const r = await fetch(BASE_DEFAULT + '/post/userLogin', Object.assign({}, init, { signal: AbortSignal.timeout(25000) }));
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) { j = null; }
  return { http: r.status, json: j, text: text.slice(0, 300) };
}

async function login(email, password) {
  const H = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', Accept: 'application/json' };
  const form = new URLSearchParams();
  form.append('email', email);
  form.append('password', password);
  const bodyStr = form.toString();
  const attempts = [
    { name: 'form', init: { method: 'POST', headers: Object.assign({ source: 'website', 'Content-Type': 'application/x-www-form-urlencoded' }, H), body: bodyStr } },
    { name: 'json', init: { method: 'POST', headers: Object.assign({ source: 'website', 'Content-Type': 'application/json' }, H), body: JSON.stringify({ email: email, password: password }) } },
  ];
  const tried = [];
  for (const a of attempts) {
    try {
      const out = await tryLogin(a.init);
      const d = (out.json && out.json.data) || {};
      const token = d.token || d.access_token || d.auth_token || '';
      tried.push({ via: a.name, http: out.http, msg: (out.json && out.json.message) || '' });
      if (token) {
        return {
          cred: { token, userId: String(d.userid || d.user_id || d.id || ''), name: d.name || d.username || email, email, baseUrl: BASE_DEFAULT, at: new Date().toISOString(), via: a.name },
          tried,
        };
      }
    } catch (e) {
      tried.push({ via: a.name, err: e.message });
    }
  }
  throw new Error(JSON.stringify(tried));
}

async function apiGet(cred, path) {
  const r = await fetch((cred.baseUrl || BASE_DEFAULT) + path, { headers: headers(cred), signal: AbortSignal.timeout(30000) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) { j = { raw: text.slice(0, 400) }; }
  return { status: r.status, json: j };
}

function shapeBatch(b, officialId) {
  const items = Array.isArray(b.items) ? b.items.slice(0, 4000) : [];
  const chapters = Array.isArray(b.chapters) && b.chapters.length
    ? b.chapters.map(String)
    : [...new Set(items.map((i) => String((i && i.chapter) || 'General')))];
  return {
    id: String(b.id),
    name: String(b.name || 'Official batch'),
    cover: String(b.cover || ''),
    chapters,
    items,
    officialId: String(b.officialId || officialId || String(b.id).replace(/^off-/, '')),
    importedAt: b.importedAt || new Date().toISOString(),
  };
}

async function saveBatch(b, officialId) {
  if (!b || !b.id) throw new Error('batch {id, name, items[]} required');
  if (String(b.id).indexOf('off-') !== 0) throw new Error('batch id must start with off-');
  if (!Array.isArray(b.items)) throw new Error('batch.items must be an array');
  const clean = shapeBatch(b, officialId);
  const imp = await readImported();
  const idx = imp.findIndex((x) => x.id === clean.id || (x.officialId && x.officialId === clean.officialId));
  if (idx >= 0) imp[idx] = clean; else imp.push(clean);
  await kvSet(IMP, JSON.stringify(imp));
  return { clean, total: imp.length };
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const key = url.searchParams.get('key') || body.key || '';
  const auth = url.searchParams.get('auth') || body.auth || '';
  const op = String(body.op || 'status');
  const keyOk = key === (env('SYNC_SECRET') || 'dev');
  const admin = checkToken(auth);
  res.setHeader('cache-control', 'no-store');

  try {
    /* ---- admin auth ops (no key needed) ---- */
    if (op === 'adminLogin') {
      const email = String(body.email || '').trim().toLowerCase();
      const pass = String(body.password || '');
      const cfg = await readAdmin();
      if (email !== String(cfg.email).toLowerCase() || hashPass(cfg.salt, pass) !== cfg.hash) {
        res.status(401).json({ ok: false, error: 'Wrong email or password' });
        return;
      }
      const token = makeToken(email);
      res.status(200).json({ ok: true, token, email, exp: Date.now() + 30 * 86400000 });
      return;
    }

    if (op === 'adminCheck') {
      res.status(200).json({ ok: !!admin, email: admin ? admin.e : null, exp: admin ? admin.x : null });
      return;
    }

    if (!keyOk && !admin) {
      res.status(401).json({ ok: false, error: 'admin login required' });
      return;
    }

    if (op === 'adminPass') {
      const cfg = await readAdmin();
      const cur = String(body.current || '');
      if (hashPass(cfg.salt, cur) !== cfg.hash) throw new Error('current password is wrong');
      const next = String(body.next || '');
      if (next.length < 8) throw new Error('new password must be at least 8 characters');
      const salt = crypto.randomBytes(8).toString('hex');
      const out = { email: String(body.email || cfg.email), salt, hash: hashPass(salt, next) };
      await kvSet(ADM, JSON.stringify(out));
      res.status(200).json({ ok: true, email: out.email, changedAt: new Date().toISOString() });
      return;
    }

    if (op === 'adminWho') {
      const cfg = await readAdmin();
      res.status(200).json({ ok: true, email: cfg.email });
      return;
    }

    /* ---- generic official-api proxy (fallback when the browser cannot reach it) ---- */
    if (op === 'classx') {
      const path = String(body.path || '');
      if (!/^\/(get|post|data)\//.test(path)) throw new Error('path not allowed');
      const method = String(body.method || 'GET').toUpperCase();
      const h = headers(null, body.headers || {});
      let init = { method, headers: h, signal: AbortSignal.timeout(30000) };
      if (body.form && typeof body.form === 'object') {
        const f = new URLSearchParams();
        Object.keys(body.form).forEach((k) => f.append(k, String(body.form[k])));
        init.body = f.toString();
        h['Content-Type'] = 'application/x-www-form-urlencoded';
      }
      const r = await fetch(BASE_DEFAULT + path, init);
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 300) }; }
      res.status(200).json({ ok: true, http: r.status, json });
      return;
    }

    /* ---- batch storage ---- */
    if (op === 'saveBatch' || op === 'saveBatches') {
      const list = op === 'saveBatches' ? (Array.isArray(body.batches) ? body.batches : []) : [body.batch || body];
      const saved = [];
      let total = 0;
      for (const b of list) {
        const out = await saveBatch(b, b && b.officialId);
        total = out.total;
        saved.push({ id: out.clean.id, chapters: out.clean.chapters.length, items: out.clean.items.length });
      }
      res.status(200).json({ ok: true, saved, imported: total });
      return;
    }

    if (op === 'removeBatch') {
      const id = String(body.batchId || '');
      const imp = await readImported();
      const left = imp.filter((b) => b.id !== id && b.officialId !== id);
      await kvSet(IMP, JSON.stringify(left));
      res.status(200).json({ ok: true, removed: imp.length - left.length, left: left.length });
      return;
    }

    if (op === 'login') {
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      if (!email || !password) throw new Error('email and password required');
      const out = await login(email, password);
      await kvSet(CRED, encrypt(out.cred));
      res.status(200).json({ ok: true, loggedIn: true, name: out.cred.name, userId: out.cred.userId, via: out.cred.via, tried: out.tried });
      return;
    }

    if (op === 'logout') {
      await kvSet(CRED, '');
      res.status(200).json({ ok: true, loggedIn: false });
      return;
    }

    const cred = await readCred();

    if (op === 'status') {
      const imp = await readImported();
      res.status(200).json({
        ok: true,
        loggedIn: !!cred,
        name: cred ? cred.name : null,
        userId: cred ? cred.userId : null,
        baseUrl: cred ? cred.baseUrl : BASE_DEFAULT,
        since: cred ? cred.at : null,
        importedBatches: imp.map((b) => ({ id: b.id, name: b.name, cover: b.cover || '', chapters: (b.chapters || []).length, items: (b.items || []).length, importedAt: b.importedAt || null })),
      });
      return;
    }

    if (!cred) throw new Error('not logged in — login first');

    if (op === 'batches') {
      const { status, json } = await apiGet(cred, '/get/mycoursev2?userid=' + encodeURIComponent(cred.userId));
      const arr = Array.isArray(json) ? json : json.data || [];
      const batches = (Array.isArray(arr) ? arr : []).map((b) => ({
        id: String(b.id || b.course_id || b.batch_id || ''),
        name: String(b.title || b.name || b.course_name || b.batch_name || 'Batch'),
        cover: String(b.image || b.thumbnail || b.image_url || b.course_image || ''),
        chapters: (b.chapters || b.folders || []).length || 0,
      })).filter((b) => b.id);
      res.status(200).json({ ok: true, http: status, count: batches.length, batches });
      return;
    }

    if (op === 'raw') {
      const id = String(body.batchId || '');
      if (!id) throw new Error('batchId required');
      const { status, json } = await apiGet(cred, '/get/course_class_freecontentv2?courseid=' + encodeURIComponent(id) + '&start=0&folder_wise_course=0');
      const arr = Array.isArray(json) ? json : json.data || [];
      res.status(200).json({ ok: true, http: status, count: Array.isArray(arr) ? arr.length : 0, first: (Array.isArray(arr) ? arr : []).slice(0, 2) });
      return;
    }

    throw new Error('unknown op');
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
}
