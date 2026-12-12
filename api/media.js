/* /api/media - one route for every file the site needs.
   ?id=<hex>&start=&end=   exact byte chunk
   ?id=<hex>               whole file (range pass-through)
   ?meta=<hex>             {length,type}
   ?quiz=<hex>             quiz JSON built from the test file itself
   Every byte comes from the live Ascend file server. */
export const config = { runtime: 'nodejs' };

const LIVE = 'https://fs1icy-violet-46552000-43c2065b6d0c.herokuapp.com/dl/';
const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
const STREAM_OVER = 20 * 1024 * 1024;
const OK_HOSTS = ['classx.co.in', 'appx.co.in', 'appx-content', 'akamai.net.in', 'parmaracademy', 'cloudfront.net', 'amazonaws.com', 'googleapis.com', 'googleusercontent.com', 'herokuapp.com', 'ytimg.com'];

function allowed(u) {
  try {
    const p = new URL(u);
    if (p.protocol !== 'https:' && p.protocol !== 'http:') return false;
    const h = p.hostname.toLowerCase();
    return OK_HOSTS.some(function (k) { return h.indexOf(k) >= 0; });
  } catch (e) {
    return false;
  }
}
const DQ = String.fromCharCode(34);

function isHex(id) {
  const s = String(id || '');
  if (s.length !== 24) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
  }
  return true;
}

function stripStyle(html) {
  let out = String(html || '');
  const tags = ['style', 'script'];
  for (const tag of tags) {
    let guard = 0;
    for (;;) {
      const open = out.toLowerCase().indexOf('<' + tag);
      if (open < 0 || guard > 40) break;
      const close = out.toLowerCase().indexOf('</' + tag + '>', open);
      if (close < 0) { out = out.slice(0, open); break; }
      out = out.slice(0, open) + out.slice(close + tag.length + 3);
      guard++;
    }
  }
  return out;
}

function findQuizJson(html) {
  const marks = ['quiz-data', 'qd'];
  for (const m of marks) {
    const at = html.indexOf(m);
    if (at < 0) continue;
    const gt = html.indexOf('>', at);
    if (gt < 0) continue;
    const end = html.indexOf('</' + 'script>', gt);
    if (end < 0) continue;
    const slice = html.slice(gt + 1, end).trim();
    if (slice.charAt(0) === '{' || slice.charAt(0) === '[') return slice;
  }
  return null;
}

function quizFromHtml(html) {
  const slice = findQuizJson(html);
  if (!slice) return null;
  let raw;
  try {
    raw = JSON.parse(slice);
  } catch (e) {
    return null;
  }
  if (!raw || !Array.isArray(raw.sections)) return null;
  const questions = [];
  raw.sections.forEach(function (sec) {
    (sec.questions || []).forEach(function (q) {
      const opts = (q.options || []).map(function (o) { return stripStyle(o.text_html || ''); });
      if (!q.question_text_html || opts.length < 2) return;
      const correct = [];
      (q.correct_indexes || []).forEach(function (ci) {
        const zero = Number(ci) - 1;
        if (zero >= 0 && zero < opts.length) correct.push(zero);
      });
      if (!correct.length) {
        (q.options || []).forEach(function (o, i) {
          if (o && o.is_correct) correct.push(i);
        });
      }
      questions.push({
        html: stripStyle(q.question_text_html),
        options: opts,
        correct: correct,
        explanation: stripStyle(q.explanation_html || ''),
        marks: Number(q.marks || 1),
        negative: Number(q.negative_marks || 0),
        section: sec.name || 'Section 0',
      });
    });
  });
  if (!questions.length) return null;
  return { id: '', title: raw.title || 'Test', questions: questions };
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const absU = url.searchParams.get('u');

  /* ?u=<absolute url> - proxy an official-site file (allowlisted hosts only) */
  if (absU) {
    if (!allowed(absU)) {
      res.status(403).send('Host not allowed');
      return;
    }
    const h2 = {};
    /* signed appx files answer 403/404 without the official-site referer */
    if (/appx\.co\.in|kaxa\.in|classx\.co\.in/i.test(absU)) {
      h2.referer = 'https://parmaracademy.classx.co.in/';
      h2.origin = 'https://parmaracademy.classx.co.in';
    }
    const r0 = url.searchParams.get('start');
    const r1 = url.searchParams.get('end');
    if (r0 !== null && r1 !== null) {
      h2.range = 'bytes=' + Number(r0) + '-' + (Number(r1) - 1);
    } else if (req.headers && req.headers.range) {
      h2.range = req.headers.range;
    }
    let up0;
    try {
      up0 = await fetch(absU, { headers: h2, signal: AbortSignal.timeout(120000) });
    } catch (e) {
      res.status(502).send('Original host unavailable');
      return;
    }
    if (!up0.ok && up0.status !== 206) {
      res.status(up0.status).send('Host returned ' + up0.status);
      return;
    }
    res.status(up0.status);
    PASS.forEach(function (h) {
      const v = up0.headers.get(h);
      if (v) res.setHeader(h, v);
    });
    if (!res.getHeader('content-type')) res.setHeader('content-type', 'application/octet-stream');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('content-disposition', 'inline');
    res.setHeader('cache-control', 'public, max-age=600');
    if (up0.body) {
      const ns = await import('node:stream');
      ns.Readable.fromWeb(up0.body).pipe(res);
      return;
    }
    res.send(Buffer.from(await up0.arrayBuffer()));
    return;
  }

  const quizId = url.searchParams.get('quiz');
  const metaId = url.searchParams.get('meta');
  const id = quizId || metaId || url.searchParams.get('id') || '';

  if (!isHex(id)) {
    res.status(400).send('Invalid file id');
    return;
  }

  if (quizId) {
    try {
      const up = await fetch(LIVE + id);
      if (!up.ok) {
        res.status(up.status).json({ error: 'test file unavailable' });
        return;
      }
      const quiz = quizFromHtml(await up.text());
      if (!quiz) {
        res.status(404).json({ error: 'no questions in this file' });
        return;
      }
      quiz.id = id;
      res.setHeader('cache-control', 'public, max-age=600, s-maxage=86400');
      res.status(200).json(quiz);
    } catch (e) {
      res.status(502).json({ error: 'quiz build failed' });
    }
    return;
  }

  if (metaId) {
    try {
      const probe = await fetch(LIVE + id, { headers: { Range: 'bytes=0-0' } });
      const cr = probe.headers.get('content-range') || '';
      const total = Number(cr.split('/')[1] || probe.headers.get('content-length') || 0);
      res.setHeader('cache-control', 'public, max-age=3600');
      res.status(200).json({ length: total, type: probe.headers.get('content-type') || '' });
    } catch (e) {
      res.status(502).json({ error: 'metadata unavailable' });
    }
    return;
  }

  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  const headers = {};
  if (start !== null && end !== null) {
    const s = Number(start);
    const e = Number(end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
      res.status(416).send('Invalid range');
      return;
    }
    headers.range = 'bytes=' + s + '-' + (e - 1);
  } else if (req.headers && req.headers.range) {
    headers.range = req.headers.range;
  }

  let up;
  try {
    up = await fetch(LIVE + id, { headers: headers });
  } catch (e) {
    res.status(502).send('Original provider unavailable');
    return;
  }
  if (!up.ok && up.status !== 206) {
    res.status(up.status).send('Provider returned ' + up.status);
    return;
  }

  res.status(up.status);
  PASS.forEach(function (h) {
    const v = up.headers.get(h);
    if (v) res.setHeader(h, v);
  });
  res.setHeader('content-disposition', 'inline');
  /* playback speed: byte chunks never change, so let the edge keep them -
     replay, seek-back and every other student reuse the cached copy. */
  if (start !== null && end !== null) {
    res.setHeader('cache-control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  } else if (headers.range) {
    res.setHeader('cache-control', 'public, max-age=86400, s-maxage=604800');
  } else {
    res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600');
  }

  const size = Number(up.headers.get('content-length') || 0);
  if (size > STREAM_OVER && up.body) {
    const nodeStream = await import('node:stream');
    nodeStream.Readable.fromWeb(up.body).pipe(res);
    return;
  }
  res.send(Buffer.from(await up.arrayBuffer()));
}
