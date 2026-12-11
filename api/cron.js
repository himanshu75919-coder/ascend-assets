/* /api/cron - runs daily from vercel.json crons.
   If CATALOG_SOURCE_URL is set it pulls the newest classes automatically;
   otherwise it just refreshes the "last checked" stamp (and keeps the site warm). */
export const config = { runtime: 'nodejs' };

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const key = url.searchParams.get('key') || '';
  const isCron = String(req.headers['x-vercel-cron'] || '') !== '';
  const src = process.env.CATALOG_SOURCE_URL || '';
  const secret = process.env.SYNC_SECRET || '';

  if (!isCron && key !== secret) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  const origin = 'https://' + (req.headers['x-forwarded-host'] || req.headers.host || 'ascend-toppers.vercel.app');
  try {
    if (!src) {
      res.status(200).json({ ok: true, skipped: true, reason: 'CATALOG_SOURCE_URL not set', checkedAt: new Date().toISOString() });
      return;
    }
    const r = await fetch(origin + '/api/sync?key=' + encodeURIComponent(secret), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'pull', url: src }),
      signal: AbortSignal.timeout(120000),
    });
    const out = await r.json();
    res.status(200).json({ ok: r.ok, source: src, result: out, checkedAt: new Date().toISOString() });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
}
