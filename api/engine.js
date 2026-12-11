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
  [decLink(r.download_link), decLink(r.video_player_url), decLink(r.file_link)].forEach((u) => {
    if (['m3u8', 'mp4', 'webm', 'mov', 'mkv'].includes(extOf(u))) push(vids, u, 'video');
  });
  [decLink(r.pdf_link), decLink(r.lecture_summary_url), decLink(r.pdf_summary_link)].forEach((u) => {
    if (extOf(u) === 'pdf') push(pdfs, u, 'pdf');
  });
  if (!vids.length && !pdfs.length) return null;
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

export default async function handler(req, res) {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  res.setHeader('cache-control', 'no-store');
  const op = String(body.op || 'getSite');

  try {
    if (op === 'getSite') {
      let copy = null;
      try { const raw = await kvGet(SITE_KEY); copy = raw ? JSON.parse(raw) : null; } catch (e) { copy = null; }
      res.status(200).json({ ok: true, copy: copy || {} });
      return;
    }

    if (op === 'saveSite') {
      if (!adminOk(body.auth || '')) { res.status(401).json({ ok: false, error: 'Admin login required' }); return; }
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
        const r = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-1' }, signal: AbortSignal.timeout(9000) });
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

    if (op === 'import') {
      const token = String(body.token || '');
      const userId = String(body.userId || '');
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
