/* Serves the owner's live catalog from the KV store, decrypting it on the fly.
   The encrypted blob layout is auto detected (AES-256-GCM). */
import crypto from 'node:crypto';

const PREFIX = 'onyx:v5:';
const KEY_NAME = PREFIX + 'site';

function env(name) {
  return process.env[name] || '';
}

async function redis(path) {
  const url = env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL');
  const token =
    env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN') || env('KV_REST_API_READ_ONLY_TOKEN');
  if (!url || !token) throw new Error('kv env missing');
  const base = url.split('/').filter(Boolean).join('/');
  const res = await fetch(base + path, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error('kv ' + res.status);
  return res.json();
}

function keyCandidates(secret) {
  const out = [];
  if (!secret) return out;
  const s = secret.trim();
  out.push({ name: 'sha256', key: crypto.createHash('sha256').update(s).digest() });
  if (s.length === 64 && /^[0-9a-fA-F]+$/.test(s)) {
    out.push({ name: 'hex', key: Buffer.from(s, 'hex') });
  }
  try {
    const b = Buffer.from(s, 'base64');
    if (b.length === 32) out.push({ name: 'base64', key: b });
  } catch (e) {
    /* ignore */
  }
  out.push({ name: 'sha256x2', key: crypto.createHash('sha256').update(crypto.createHash('sha256').update(s).digest()).digest() });
  out.push({
    name: 'pbkdf2',
    key: crypto.pbkdf2Sync(s, 'onyx', 100000, 32, 'sha256'),
  });
  return out;
}

function layouts(raw) {
  return [
    { name: 'iv12-tag16-ct', iv: raw.subarray(0, 12), tag: raw.subarray(12, 28), ct: raw.subarray(28) },
    { name: 'iv12-ct-tag16', iv: raw.subarray(0, 12), tag: raw.subarray(raw.length - 16), ct: raw.subarray(12, raw.length - 16) },
    { name: 'tag16-iv12-ct', iv: raw.subarray(16, 28), tag: raw.subarray(0, 16), ct: raw.subarray(28) },
    { name: 'iv16-tag16-ct', iv: raw.subarray(0, 16), tag: raw.subarray(16, 32), ct: raw.subarray(32) },
  ];
}

function tryDecrypt(secret, b64) {
  const raw = Buffer.from(b64, 'base64');
  const keys = keyCandidates(secret);
  const report = [];
  for (const k of keys) {
    if (k.key.length !== 32) {
      report.push({ key: k.name, skip: 'len ' + k.key.length });
      continue;
    }
    for (const l of layouts(raw)) {
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', k.key, l.iv, { authTagLength: 16 });
        d.setAuthTag(l.tag);
        const buf = Buffer.concat([d.update(l.ct), d.final()]);
        const text = buf.toString('utf8');
        const c = text.charAt(0);
        if (c === '{' || c === '[') return { text: text, how: k.name + ':' + l.name };
        report.push({ key: k.name, layout: l.name, bad: text.slice(0, 24) });
      } catch (e) {
        report.push({ key: k.name, layout: l.name, err: e.message });
      }
    }
  }
  return { text: null, report: report };
}

const EXTRA_KEY = 'onyx:v6:extra';
const META_KEY = 'onyx:v6:meta';
const IMP_KEY = 'onyx:v7:imported';

/* classes added through /api/sync live in their own key and are merged here */
async function extra() {
  const out = { addedAt: {}, lastSync: null };
  try {
    const a = await redis('/get/' + encodeURIComponent(EXTRA_KEY));
    out.rows = a.result ? JSON.parse(a.result) || [] : [];
  } catch (e) {
    out.rows = [];
  }
  try {
    const m = await redis('/get/' + encodeURIComponent(META_KEY));
    if (m.result) {
      const meta = JSON.parse(m.result) || {};
      out.lastSync = meta.lastRun || null;
    }
  } catch (e) {}
  return out;
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const debug = url.searchParams.get('debug') === '1';

  try {
    const r = await redis('/get/' + encodeURIComponent(KEY_NAME));
    const blob = r.result;
    if (!blob) throw new Error('no site key');
    const secret = env('ONYX_ENCRYPTION_KEY');
    const out = tryDecrypt(secret, blob);

    if (!out.text) {
      res.status(500).json({
        error: 'decrypt failed',
        secretPresent: secret ? secret.length : 0,
        report: (out.report || []).slice(0, 14),
      });
      return;
    }

    const data = JSON.parse(out.text);
    const courses = Array.isArray(data) ? data : data.courses || [];

    const ex0 = await extra();
    const addedAt = {};
    (ex0.rows || []).forEach(function (row, n) {
      const c = courses.find(function (x) { return x.id === row.batch; });
      if (!c) return;
      c.items = c.items || [];
      const id = 'x' + n;
      c.items.push({
        id: id,
        title: row.title,
        chapter: row.chapter || 'General',
        videos: (row.videos || []).map(function (i) { return { i: i }; }),
        pdfs: (row.pdfs || []).map(function (i) { return { i: i }; }),
        tests: (row.tests || []).map(function (i) { return { i: i }; }),
      });
      c.chapters = c.chapters && c.chapters.length ? c.chapters : [...new Set((c.items || []).map(function (i) { return i.chapter; }))];
      if (!c.chapters.includes(row.chapter || 'General')) c.chapters.push(row.chapter || 'General');
      addedAt[c.id + ':' + id] = row.ts || new Date().toISOString();
    });
    /* batches imported from the official site (login based) */
    let imported = [];
    try {
      const ir = await redis('/get/' + encodeURIComponent(IMP_KEY));
      if (ir.result) imported = JSON.parse(ir.result) || [];
    } catch (e) { imported = []; }
    imported.forEach(function (b) {
      if (!b || !b.id) return;
      if (courses.some(function (c) { return c.id === b.id; })) return;
      courses.push({
        id: b.id,
        name: b.name || 'Official batch',
        cover: b.cover || '',
        official: 1,
        chapters: b.chapters || [],
        items: b.items || [],
      });
    });

    const body = {
      settings: (data && data.settings) || {},
      courses: courses,
      how: out.how,
      updatedAt: new Date().toISOString(),
    };

    if (debug) {
      body.size = out.text.length;
      body.lessonCount = courses.reduce(function (n, c) { return n + (c.items || []).length; }, 0);
      body.sample = JSON.stringify(courses[0] || {}).slice(0, 600);
    }

    body.addedAt = addedAt;
    body.lastSync = ex0.lastSync;
    body.extraClasses = (ex0.rows || []).length;
    body.importedBatches = imported.length;

    res.setHeader('cache-control', 'public, max-age=15, s-maxage=60');
    res.status(200).json(body);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
