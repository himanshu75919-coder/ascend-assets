/* /api/cron - the daily auto-update engine.
   Runs from vercel.json crons (x-vercel-cron header) or manually with ?key=SYNC_SECRET.

   What one run does:
     1. If CATALOG_SOURCE_URL is set, pull that catalogue JSON and merge any new classes
        (engine keeps them in onyx:v6:extra, so the base catalog is never rewritten).
     2. Refresh a rotating window of the upstream batches (off-<id>) straight from the
        ClassX/Parmar content API, so newly published lectures and PDFs appear by
        themselves. 12 batches per run, 4 at a time, pointer kept in KV.
     3. Write a small status record to onyx:v9:cron that the admin panel reads.

   Nothing in here needs a redeploy: the Vercel route is a shim that loads this file. */
export const config = { runtime: 'nodejs' };

const CRON_KEY = 'onyx:v9:cron';
const WINDOW = 12; // batches refreshed per run
const POOL = 4; // parallel imports

const env = (n) => process.env[n] || '';
const base = () => (env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL')).replace(/\/+$/, '');
const tok = () => env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_READ_ONLY_TOKEN');

function kv(path, body) {
  const b = base();
  if (!b || !tok()) return Promise.resolve(null);
  return fetch(b + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + tok(), 'Content-Type': 'text/plain' },
    body: body === undefined ? undefined : body,
    signal: AbortSignal.timeout(15000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}
const kvGet = (k) => kv('/get/' + encodeURIComponent(k)).then((r) => (r && r.result) || null);
const kvSet = (k, v) => kv('/set/' + encodeURIComponent(k), v);

async function mapPool(list, limit, fn) {
  const out = [];
  let i = 0;
  const workers = new Array(Math.min(limit, list.length)).fill(0).map(async () => {
    while (i < list.length) {
      const at = i++;
      try {
        out[at] = await fn(list[at], at);
      } catch (e) {
        out[at] = { error: String((e && e.message) || e) };
      }
    }
  });
  await Promise.all(workers);
  return out;
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const key = url.searchParams.get('key') || '';
  const isCron = String(req.headers['x-vercel-cron'] || '') !== '';
  const secret = env('SYNC_SECRET') || '';

  if (!isCron && (!secret || key !== secret)) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
    return;
  }

  const origin = 'https://' + (req.headers['x-forwarded-host'] || req.headers.host || 'ascend-toppers.vercel.app');
  const now = new Date().toISOString();
  const out = { ok: true, at: now, pulled: null, refreshed: [], failed: [], skipped: [] };

  /* ---- 1. optional catalogue pull ---- */
  const src = env('CATALOG_SOURCE_URL') || '';
  if (src) {
    try {
      const r = await fetch(origin + '/api/sync?key=' + encodeURIComponent(secret), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'pull', url: src }),
        signal: AbortSignal.timeout(45000),
      });
      out.pulled = await r.json();
    } catch (e) {
      out.pulled = { ok: false, error: String((e && e.message) || e) };
    }
  } else {
    out.skipped.push('CATALOG_SOURCE_URL not set');
  }

  /* ---- 2. upstream batch refresh (rotating window) ---- */
  try {
    const cat = await fetch(origin + '/api/data', { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30000) }).then((r) => r.json());
    const batches = (cat.courses || [])
      .filter((c) => /^off-\d+$/.test(String(c.id)))
      .map((c) => ({ id: String(c.id), name: String(c.name || '') }));
    if (!batches.length) {
      out.skipped.push('no upstream batches');
    } else {
      const ptr = Number((await kvGet(CRON_KEY + ':ptr')) || 0) || 0;
      const picks = [];
      for (let i = 0; i < Math.min(WINDOW, batches.length); i++) picks.push(batches[(ptr + i) % batches.length]);
      const results = await mapPool(picks, POOL, async (b) => {
        const num = b.id.replace(/[^0-9]/g, '');
        const r = await fetch(origin + '/api/engine', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'import', courseId: num, name: b.name, key: secret }),
          signal: AbortSignal.timeout(45000),
        });
        const j = await r.json();
        if (!j || !j.ok) throw new Error((j && (j.error || j.message)) || 'import failed');
        return { id: b.id, items: j.batch.items, videos: j.batch.videos, pdfs: j.batch.pdfs };
      });
      results.forEach((r, i) => {
        if (r && r.error) out.failed.push({ id: picks[i].id, error: r.error });
        else if (r) out.refreshed.push(r);
      });
      await kvSet(CRON_KEY + ':ptr', String((ptr + picks.length) % batches.length));
      out.pool = { total: batches.length, window: picks.length, pointer: (ptr + picks.length) % batches.length };
    }
  } catch (e) {
    out.failed.push({ id: 'catalog', error: String((e && e.message) || e) });
  }

  /* ---- 3. status record for the admin panel ---- */
  out.ok = out.failed.length === 0;
  delete out.skippedIfEmpty;
  try {
    await kvSet(CRON_KEY, JSON.stringify(out));
  } catch (e) {}

  res.setHeader('cache-control', 'no-store');
  res.status(200).json(out);
}
