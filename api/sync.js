/* /api/sync - daily class update engine.
   New classes live in their own KV key (onyx:v6:extra) and /api/data merges them,
   so the base catalog is never rewritten. Ops (POST JSON, ?key= or body.key):
     {op:"status"}
     {op:"add", batch, chapter, title, video, pdfs:[], tests:[]}
     {op:"addMany", batch, chapter, lectures:[{title,video,pdfs,tests}]}
     {op:"remove", batch, title}
     {op:"pull", url}      -> merge newest classes from any catalogue JSON
     {op:"clear", batch}   -> wipe the extra classes of one batch */
const EXTRA = 'onyx:v6:extra';
const META = 'onyx:v6:meta';

const env = (n) => process.env[n] || '';
const base = () => (env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL')).replace(/\/+$/, '');
const tok = () => env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_READ_ONLY_TOKEN');

function kv(path, body) {
  return fetch(base() + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + tok(), 'Content-Type': 'text/plain' },
    body: body === undefined ? undefined : body,
    signal: AbortSignal.timeout(20000),
  }).then((r) => {
    if (!r.ok) throw new Error('kv ' + r.status);
    return r.json();
  });
}
const get = (k) => kv('/get/' + encodeURIComponent(k)).then((r) => r.result);
const set = (k, v) => kv('/set/' + encodeURIComponent(k), v);

const HEX24 = /^[0-9a-f]{24}$/;
function fileId(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (HEX24.test(s)) return s;
  const m = s.match(/([0-9a-f]{24})/);
  return m ? m[1] : '';
}
const ids = (a) => (Array.isArray(a) ? a : a ? [a] : []).map(fileId).filter(Boolean);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const secret = () => env('SYNC_SECRET') || 'dev';

async function readExtra() {
  try {
    const raw = await get(EXTRA);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function addOne(extra, baseCatalog, spec, now) {
  const batch = String(spec.batch || '').trim();
  if (!batch) throw new Error('batch required');
  const chapter = String(spec.chapter || 'General').trim();
  const title = String(spec.title || '').trim();
  if (!title) throw new Error('title required');
  const videos = ids(spec.video || spec.videos);
  const pdfs = ids(spec.pdfs);
  const tests = ids(spec.tests);
  if (!videos.length && !pdfs.length && !tests.length) throw new Error('no file ids for: ' + title);

  const baseCourse = (baseCatalog || []).find((c) => c.id === batch);
  const inBase = baseCourse && (baseCourse.items || []).some((x) => norm(x.title) === norm(title) && norm(x.chapter) === norm(chapter));
  const inExtra = extra.some((x) => x.batch === batch && norm(x.title) === norm(title) && norm(x.chapter) === norm(chapter));
  if (inBase || inExtra) return null;

  const rec = { batch: batch, chapter: chapter, title: title, videos: videos, pdfs: pdfs, tests: tests, ts: now };
  extra.push(rec);
  return rec;
}

async function baseCatalogList() {
  try {
    const r = await fetch('https://ascend-toppers.vercel.app/api/data', { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    return j.courses || [];
  } catch (e) {
    return [];
  }
}

async function pullFrom(url, extra, baseCatalog, now) {
  const r = await fetch(url, { signal: AbortSignal.timeout(25000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('source ' + r.status);
  const remote = await r.json();
  const courses = Array.isArray(remote) ? remote : remote.courses || [];
  let n = 0;
  const seen = [];
  courses.forEach((rc) => {
    (rc.items || []).forEach((ri) => {
      if (!(rc.items || []).length) return;
      const got = addOne(extra, baseCatalog, {
        batch: rc.id,
        chapter: ri.chapter,
        title: ri.title,
        videos: (ri.videos || []).map((v) => (v && v.i) || v),
        pdfs: (ri.pdfs || []).map((v) => (v && v.i) || v),
        tests: (ri.tests || []).map((v) => (v && v.i) || v),
      }, now);
      if (got) { n++; seen.push(rc.id + ' · ' + ri.title); }
    });
  });
  return { added: n, titles: seen.slice(0, 25) };
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const key = url.searchParams.get('key') || body.key || '';
  const op = String(body.op || url.searchParams.get('op') || 'status');

  if (key !== secret()) {
    res.status(401).json({ ok: false, error: 'wrong key' });
    return;
  }

  try {
    const now = new Date().toISOString();
    const extra = await readExtra();
    const out = {};

    if (op === 'add' || op === 'addMany') {
      const baseCatalog = await baseCatalogList();
      const list = op === 'add' ? [body] : Array.isArray(body.lectures) ? body.lectures : [];
      const done = [];
      list.forEach((l) => {
        const got = addOne(extra, baseCatalog, {
          batch: body.batch,
          chapter: body.chapter,
          title: l.title,
          video: l.video || l.videos,
          pdfs: l.pdfs,
          tests: l.tests,
        }, now);
        if (got) done.push(got.title);
      });
      out.added = done.length;
      out.duplicate = list.length - done.length;
      out.titles = done;
    } else if (op === 'remove') {
      const before = extra.length;
      for (let i = extra.length - 1; i >= 0; i--) {
        if (extra[i].batch === body.batch && norm(extra[i].title) === norm(body.title)) extra.splice(i, 1);
      }
      out.removed = before - extra.length;
    } else if (op === 'clear') {
      const before = extra.length;
      for (let i = extra.length - 1; i >= 0; i--) if (extra[i].batch === body.batch) extra.splice(i, 1);
      out.removed = before - extra.length;
    } else if (op === 'pull') {
      const src = body.url || env('CATALOG_SOURCE_URL');
      if (!src) throw new Error('no source url (body.url or CATALOG_SOURCE_URL)');
      const baseCatalog = await baseCatalogList();
      Object.assign(out, await pullFrom(src, extra, baseCatalog, now));
      out.source = src;
    } else {
      const byBatch = {};
      extra.forEach((x) => { byBatch[x.batch] = (byBatch[x.batch] || 0) + 1; });
      out = {
        extraClasses: extra.length,
        byBatch: byBatch,
        lastAdded: extra.length ? extra[extra.length - 1].title : null,
        ops: ['status', 'add', 'addMany', 'remove', 'clear', 'pull'],
      };
    }

    if (op !== 'status') {
      await set(EXTRA, JSON.stringify(extra));
      try { await set(META, JSON.stringify({ lastRun: now, lastOp: op, result: out })); } catch (e) {}
    }
    res.setHeader('cache-control', 'no-store');
    res.status(200).json(Object.assign({ ok: true, op: op, at: now }, out));
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
}
