/* Ascend Onyx — admin console (separate app, not the public site). */
const API = '/api/engine';
const ADMIN = '/api/admin';
const TKEY = 'onyx.adm.token';
const DKEY = 'onyx.adm.device';
const root = document.getElementById('root');

let session = { token: '', email: '' };
let lockState = { step: 1, ticket: '', stage: 'totp' };
let data = { courses: [], settings: {} };
let copyState = { copy: {}, meta: null };
let tab = 'overview';
let official = { token: '', userId: '', name: '', list: [] };

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (sel) => document.querySelector(sel);

function deviceId() {
  let id = '';
  try { id = localStorage.getItem(DKEY) || ''; } catch (e) {}
  if (!id) {
    id = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(DKEY, id); } catch (e) {}
  }
  return id;
}
function token() {
  try { return session.token || localStorage.getItem(TKEY) || ''; } catch (e) { return session.token; }
}
function setToken(t) {
  session.token = t || '';
  try { if (t) localStorage.setItem(TKEY, t); else localStorage.removeItem(TKEY); } catch (e) {}
  if (t && t.indexOf('.') > 0) {
    try { session.email = JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).e || ''; } catch (e) {}
  }
}
async function api(payload) {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ auth: token() }, payload)) });
    return await r.json();
  } catch (e) { return { ok: false, error: 'network: ' + e.message }; }
}
async function adminApi(payload) {
  try {
    const r = await fetch(ADMIN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ auth: token() }, payload)) });
    return await r.json();
  } catch (e) { return { ok: false, error: 'network: ' + e.message }; }
}
const toast = (msg, kind) => {
  let t = el('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.className = 'toast ' + (kind || '') + ' show';
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.className = 'toast'; }, 3800);
};

/* ===================== LOCK SCREEN ===================== */
function stepsBar(step) {
  const labels = ['1 · Password', '2 · Authenticator', '3 · Device'];
  return `<div class="steps">${labels.map((l, i) => `<span class="${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}">${l}</span>`).join('')}</div>`;
}

function renderLock() {
  const step = lockState.step;
  root.innerHTML = `
  <div class="lock-wrap"><div class="lock-card">
    <div class="lock-brand">
      <div class="lock-mark">a↗</div>
      <div><b>Ascend Onyx · Admin</b><small>SECURE CONSOLE</small></div>
    </div>
    ${stepsBar(step)}
    ${step === 1 ? `
      <h2 style="font-size:20px;margin-bottom:6px">Sign in to the console</h2>
      <p class="lead" style="font-size:13px;color:var(--muted);margin:0 0 18px">Owner access only. Three locks: password, authenticator code, registered device.</p>
      <form id="f1">
        <label class="field"><span>Username or email</span><input class="input" id="u" autocomplete="username" placeholder="himanshu74919@gmail.com" required></label>
        <label class="field"><span>Password</span><input class="input" id="p" type="password" autocomplete="current-password" placeholder="••••••••" required></label>
        <button class="btn wide" type="submit" id="b1">Continue →</button>
      </form>
      <div class="msg" id="m1"></div>
      <p class="hint">Forgot the password? It can only be reset from an authenticated session or the server key. Wrong attempts lock the console for 15 minutes.</p>` : ''}
    ${step === 2 ? `
      <h2 style="font-size:20px;margin-bottom:6px">${lockState.stage === 'setup' ? 'Set up Google Authenticator' : 'Enter your authenticator code'}</h2>
      <p class="lead" style="font-size:13px;color:var(--muted);margin:0 0 16px">${lockState.stage === 'setup' ? 'Scan this QR with Google Authenticator / Authy, then type the 6-digit code it shows.' : 'Open Google Authenticator and enter the current 6-digit code for Ascend Onyx Admin.'}</p>
      <div id="qr"></div>
      <form id="f2">
        <label class="field"><span>6-digit code</span><input class="input code" id="c" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></label>
        <button class="btn wide" type="submit" id="b2">${lockState.stage === 'setup' ? 'Verify & activate 2FA' : 'Verify & continue →'}</button>
      </form>
      <div class="msg" id="m2"></div>
      <p class="hint">Codes rotate every 30 seconds. This step stops anyone who only has the password.</p>` : ''}
    ${step === 3 ? `
      <h2 style="font-size:20px;margin-bottom:6px">Device blocked</h2>
      <p class="lead" style="font-size:13px;color:var(--muted);margin:0 0 16px">Password and authenticator code were correct, but this browser is not an approved device. Device checks are the third lock.</p>
      <div class="item" style="margin-bottom:14px"><div><b>What to do</b><div class="meta">${esc(lockState.deviceMsg || '')}</div></div></div>
      <button class="btn wide soft" id="retry">Try again</button>
      <p class="hint">Approving happens inside the console: Security → Devices → Pending. Only an approved device can approve a new one.</p>` : ''}
  </div></div>`;

  if (step === 1) {
    el('#f1').onsubmit = async (e) => {
      e.preventDefault();
      const btn = el('#b1'); btn.disabled = true; btn.textContent = 'Checking…';
      const j = await api({ op: 'authInit', user: el('#u').value.trim(), password: el('#p').value });
      if (!j.ok) {
        el('#m1').className = 'msg err';
        el('#m1').textContent = j.error + (j.left !== undefined ? ' (' + j.left + ' attempts left)' : '');
        btn.disabled = false; btn.textContent = 'Continue →';
        return;
      }
      lockState.ticket = j.ticket;
      lockState.stage = j.stage;
      lockState.step = 2;
      renderLock();
      if (j.stage === 'setup') await showQR();
    };
  }
  if (step === 2) {
    el('#f2').onsubmit = async (e) => {
      e.preventDefault();
      const btn = el('#b2'); btn.disabled = true; btn.textContent = 'Verifying…';
      const j = await api({ op: 'authTotp', ticket: lockState.ticket, code: el('#c').value.replace(/[^0-9]/g, ''), deviceId: deviceId() });
      if (j.ok) {
        setToken(j.token);
        await bootApp();
        return;
      }
      el('#m2').className = 'msg err';
      el('#m2').textContent = j.error || 'could not verify';
      if (j.needsApproval) {
        lockState.deviceMsg = j.error;
        lockState.step = 3;
        renderLock();
        return;
      }
      btn.disabled = false; btn.textContent = lockState.stage === 'setup' ? 'Verify & activate 2FA' : 'Verify & continue →';
    };
  }
  if (step === 3) el('#retry').onclick = () => { lockState = { step: 1, ticket: '', stage: 'totp' }; renderLock(); };
}

async function showQR() {
  const j = await api({ op: 'authSetup', ticket: lockState.ticket });
  const box = el('#qr');
  if (!box) return;
  if (!j.ok) { box.innerHTML = '<div class="msg err">' + esc(j.error || 'could not start 2FA') + '</div>'; return; }
  box.innerHTML = `<div class="qr-box"><div id="qrimg"></div></div><div class="sec-code">Manual key: ${esc(j.secret)}</div>`;
  const target = el('#qrimg');
  const draw = (uri) => {
    if (window.qrcode) {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(uri);
        qr.make();
        target.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 0 });
        return;
      } catch (e) {}
    }
    target.innerHTML = '<div class="sec-code" style="background:#0a1322;color:#04101f">' + esc(uri) + '</div>';
  };
  if (window.qrcode) draw(j.otpauth);
  else {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
    s.onload = () => draw(j.otpauth);
    s.onerror = () => draw(j.otpauth);
    document.head.appendChild(s);
  }
}

/* ===================== APP SHELL ===================== */
const TABS = [
  ['overview', '◈', 'Overview'],
  ['controls', '⚙', 'Controls'],
  ['batches', '▦', 'Batches'],
  ['insights', '▲', 'Insights'],
  ['words', '✎', 'Site words'],
  ['security', '⛨', 'Security'],
];

function renderApp() {
  root.innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="side-brand"><div class="lock-mark">a↗</div><div><b>Ascend Onyx</b><small>ADMIN CONSOLE</small></div></div>
      <nav class="nav">${TABS.map(([k, i, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}"><span class="ico">${i}</span>${l}</button>`).join('')}</nav>
      <div class="side-foot">
        <div class="who">${esc(session.email || 'owner')}<br><span style="color:var(--ok)">● verified session</span></div>
        <button class="btn ghost sm" id="out">Sign out</button>
      </div>
    </aside>
    <div class="main">
      <header class="top">
        <div><h1 id="tt">Overview</h1><div class="sub" id="ts">What is live on the site right now.</div></div>
        <div class="row"><span class="pill ok" id="lockPill">2FA ON</span><a class="btn soft sm" href="/" target="_blank" rel="noopener">Open site ↗</a></div>
      </header>
      <div class="content" id="view"><div class="empty">Loading…</div></div>
    </div>
  </div>`;
  root.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => { tab = b.dataset.tab; renderApp(); };
  });
  el('#out').onclick = () => { setToken(''); lockState = { step: 1, ticket: '', stage: 'totp' }; renderLock(); };
  renderTab();
}

async function renderTab() {
  const v = el('#view');
  const t = el('#tt'); const s = el('#ts');
  const titles = { overview: ['Overview', 'What is live on the site right now.'], controls: ['Controls', 'Maintenance, logins, links and every on/off switch.'], batches: ['Batches', 'Official engine: detect purchases, import in one click.'], words: ['Site words', 'Every heading, label and button on the public site.'], security: ['Security', 'Password, authenticator and approved devices.'], insights: ['Insights', 'Live usage from Supabase, student reports and sync health.'] };
  if (t) t.textContent = titles[tab][0];
  if (s) s.textContent = titles[tab][1];
  if (tab === 'overview') return renderOverview(v);
  if (tab === 'controls') return renderControls(v);
  if (tab === 'batches') return renderBatches(v);
  if (tab === 'insights') return renderInsights(v);
  if (tab === 'words') return renderWords(v);
  if (tab === 'security') return renderSecurity(v);
}

/* ---------------- overview ---------------- */
async function loadCatalog() {
  try {
    const r = await fetch('/api/data', { cache: 'no-store' });
    if (r.ok) data = await r.json();
  } catch (e) {}
}
async function renderOverview(v) {
  v.innerHTML = '<div class="empty">Loading catalog…</div>';
  await loadCatalog();
  const courses = data.courses || [];
  const items = courses.reduce((n, c) => n + (c.items || []).length, 0);
  const videos = courses.reduce((n, c) => n + (c.items || []).reduce((m, i) => m + (i.videos || []).length, 0), 0);
  const pdfs = courses.reduce((n, c) => n + (c.items || []).reduce((m, i) => m + (i.pdfs || []).length, 0), 0);
  const site = await api({ op: 'getSite' });
  const overrides = Object.keys((site && site.copy) || {}).length;
  v.innerHTML = `
    <div class="grid k3">
      <div class="stat"><b>${courses.length}</b><span>batches live</span></div>
      <div class="stat"><b>${items}</b><span>chapters / lessons</span></div>
      <div class="stat"><b>${videos}</b><span>playable videos</span></div>
      <div class="stat"><b>${pdfs}</b><span>PDF files</span></div>
      <div class="stat"><b>${overrides}</b><span>custom site words</span></div>
    </div>
    <div class="card">
      <h2>Health check</h2>
      <p class="lead">Probes the official file server for a sample PDF from each batch, so you know what actually opens.</p>
      <div class="row"><button class="btn soft" id="probe">Run PDF health check</button><span class="pill" id="probePill">idle</span></div>
      <div id="probeOut" class="list" style="margin-top:14px"></div>
    </div>
    <div class="card">
      <h2>Recent batches</h2>
      <p class="lead">Latest imports on the public site.</p>
      <table><thead><tr><th>Batch</th><th>Chapters</th><th>Items</th><th>Videos</th><th>PDFs</th></tr></thead><tbody>
      ${courses.slice(-8).reverse().map((c) => {
        const vi = (c.items || []).reduce((m, i) => m + (i.videos || []).length, 0);
        const pi = (c.items || []).reduce((m, i) => m + (i.pdfs || []).length, 0);
        return `<tr><td>${esc(c.name || c.id)}<div class="meta" style="font-size:11.5px;color:var(--dim)">${esc(c.id)}</div></td><td class="num">${(c.chapters || []).length}</td><td class="num">${(c.items || []).length}</td><td class="num">${vi}</td><td class="num">${pi}</td></tr>`;
      }).join('') || '<tr><td colspan="5" class="empty">no batches</td></tr>'}
      </tbody></table>
    </div>`;
  el('#probe').onclick = async () => {
    const pill = el('#probePill'); pill.textContent = 'running…'; pill.className = 'pill';
    const out = el('#probeOut');
    out.innerHTML = '';
    const samples = [];
    courses.forEach((c) => {
      const it = (c.items || []).find((i) => (i.pdfs || []).length);
      if (it && it.pdfs[0]) samples.push({ name: c.name || c.id, url: it.pdfs[0].url || it.pdfs[0] });
    });
    let alive = 0;
    for (const sm of samples.slice(0, 8)) {
      const j = await api({ op: 'probe', url: sm.url });
      if (j && j.alive) alive++;
      out.insertAdjacentHTML('beforeend', `<div class="item"><div><b>${esc(sm.name)}</b><div class="meta">${esc((sm.url || '').slice(0, 70))}…</div></div><span class="tag ${j && j.alive ? 'ok' : 'bad'}">${j && j.alive ? 'opens' : 'dead ' + (j && j.status || '')}</span></div>`);
    }
    pill.textContent = alive + ' / ' + Math.min(8, samples.length) + ' open';
    pill.className = 'pill ' + (alive ? 'ok' : 'bad');
  };
}


/* ---------------- controls ---------------- */
const FEATURE_LABELS = {
  notes: 'PDF library page', tests: 'Quizzes & tests page', saved: 'Saved lessons page',
  search: 'Global search box', newPage: 'New classes page', autosync: 'Auto batch sync after login',
  pdfLibrary: 'PDF download links',
};
async function renderControls(v) {
  v.innerHTML = '<div class="empty">Loading controls…</div>';
  const j = await api({ op: 'getSettings' });
  let cat = { courses: [] };
  try { cat = await fetch('/api/data', { cache: 'no-store' }).then((r) => r.json()); } catch (e) {}
  const courseList = (cat.courses || []).map((c) => ({
    id: String(c.id),
    name: String(c.name || c.id),
    items: (c.items || []).length,
    videos: (c.items || []).reduce((n, i) => n + (i.videos || []).length, 0),
  }));
  const st = (j && j.settings) || {};
  const m = st.maintenance || {};
  const lg = st.login || {};
  const jg = st.joinGate || {};
  const f = st.features || {};
  const ln = st.links || {};
  const bn = st.banner || {};
  const sw = (id, on, label, hint) => `
    <label class="item" style="cursor:pointer">
      <div><b>${esc(label)}</b><div class="meta">${esc(hint || '')}</div></div>
      <span class="row"><input type="checkbox" data-flag="${esc(id)}" ${on ? 'checked' : ''} style="width:18px;height:18px;accent-color:#4d8dff"><span class="tag ${on ? 'ok' : ''}">${on ? 'ON' : 'OFF'}</span></span>
    </label>`;
  v.innerHTML = `
    <div class="card">
      <div class="row between"><div><h2>Emergency switches</h2><p class="lead" style="margin:0">Ye site par turant asar karte hain (refresh par).</p></div>
      <span class="pill" id="cPill">${st.updatedAt ? 'saved ' + new Date(st.updatedAt).toLocaleString() : 'not saved yet'}</span></div>
      <div class="list" style="margin-top:14px">
        ${sw('maintenance.on', m.on, 'Maintenance mode', 'Poora site band — sirf maintenance screen dikhega (admin chalta rahega).')}
        ${sw('login.required', lg.required !== false, 'Parmar login compulsory', 'Off karne par students bina login ghoom sakte hain.')}
        ${sw('login.allowSkip', lg.allowSkip === true, 'Login me "Skip" link', 'On = students bina login aage ja sakte hain. Off = login ke bina kuch nahi.')}
        ${sw('joinGate.on', jg.on !== false, 'Telegram join gate', 'On = do channel join karne ka popup.')}
      </div>
    </div>
    <div class="card">
      <h2>Maintenance screen</h2>
      <p class="lead">Jo text students ko dikhega.</p>
      <label class="field"><span>Heading</span><input class="input" data-txt="maintenance.title" value="${esc(m.title || '')}"></label>
      <label class="field"><span>Message</span><textarea class="input" data-txt="maintenance.text">${esc(m.text || '')}</textarea></label>
    </div>
    <div class="card">
      <h2>Telegram links</h2>
      <p class="lead">Join gate ke dono links, labels aur support handle.</p>
      <div class="grid k2">
        <label class="field"><span>Channel 1 link</span><input class="input" data-txt="joinGate.link1" value="${esc(jg.link1 || '')}"></label>
        <label class="field"><span>Channel 1 label</span><input class="input" data-txt="joinGate.label1" value="${esc(jg.label1 || '')}"></label>
        <label class="field"><span>Channel 2 link</span><input class="input" data-txt="joinGate.link2" value="${esc(jg.link2 || '')}"></label>
        <label class="field"><span>Channel 2 label</span><input class="input" data-txt="joinGate.label2" value="${esc(jg.label2 || '')}"></label>
        <label class="field"><span>Support handle (without @)</span><input class="input" data-txt="links.supportHandle" value="${esc(ln.supportHandle || '')}"></label>
      </div>
    </div>
    <div class="card">
      <h2>Announcement banner</h2>
      <p class="lead">Site ke top par ek patti (optional).</p>
      <div class="list">${sw('banner.on', bn.on === true, 'Banner chalu', '')}</div>
      <div class="grid k2" style="margin-top:12px">
        <label class="field"><span>Banner text</span><input class="input" data-txt="banner.text" value="${esc(bn.text || '')}"></label>
        <label class="field"><span>Banner link (optional)</span><input class="input" data-txt="banner.link" value="${esc(bn.link || '')}"></label>
      </div>
    </div>
    <div class="card">
      <h2>Feature switches</h2>
      <p class="lead">Jo band karoge wo nav se hat jayega aur route block ho jayega.</p>
      <div class="list">${Object.keys(FEATURE_LABELS).map((k) => sw('features.' + k, f[k] !== false, FEATURE_LABELS[k], '')).join('')}</div>
    </div>
    <div class="card">
      <h2>Batches on the site</h2>
      <p class="lead">Kisi bhi batch ko chhupa sakte ho — students ko nav, list aur route me nahi dikhega. Data delete nahi hota.</p>
      <div class="list" id="cBatches">
        ${courseList.map((c) => `
          <label class="item" style="cursor:pointer">
            <div><b>${esc(c.name)}</b><div class="meta">${esc(c.id)} · ${c.items} lessons · ${c.videos} videos</div></div>
            <span class="row"><input type="checkbox" data-batch="${esc(c.id)}" ${((st.batches && st.batches.hidden) || []).indexOf(c.id) < 0 ? 'checked' : ''} style="width:18px;height:18px;accent-color:#4d8dff"><span class="tag">show</span></span>
          </label>`).join('')}
      </div>
    </div>
    <div class="sticky-actions"><div class="row between"><span class="pill" id="cState">ready</span>
      <div class="row"><button class="btn soft" id="cReload">Reload</button><button class="btn" id="cSave">Save controls</button></div></div></div>`;

  const readAll = () => {
    const settings = { maintenance: {}, login: {}, joinGate: {}, features: {}, links: {}, banner: {}, batches: {} };
    v.querySelectorAll('[data-flag]').forEach((cb) => {
      const [g, k] = cb.dataset.flag.split('.');
      settings[g][k] = cb.checked;
      const tag = cb.parentElement.querySelector('.tag');
      if (tag) { tag.textContent = cb.checked ? 'ON' : 'OFF'; tag.className = 'tag ' + (cb.checked ? 'ok' : ''); }
    });
    v.querySelectorAll('[data-txt]').forEach((inp) => {
      const [g, k] = inp.dataset.txt.split('.');
      settings[g][k] = inp.value;
    });
    const hidden = [];
    v.querySelectorAll('[data-batch]').forEach((cb) => {
      const tag = cb.parentElement.querySelector('.tag');
      if (tag) tag.textContent = cb.checked ? 'show' : 'hidden';
      if (!cb.checked) hidden.push(cb.dataset.batch);
    });
    settings.batches = { hidden: hidden };
    return settings;
  };
  v.querySelectorAll('[data-flag]').forEach((cb) => { cb.onchange = readAll; });
  v.querySelectorAll('[data-batch]').forEach((cb) => { cb.onchange = readAll; });
  el('#cReload').onclick = () => renderControls(v);
  el('#cSave').onclick = async () => {
    const btn = el('#cSave'); btn.disabled = true; btn.textContent = 'Saving…';
    const settings = readAll();
    const r = await api({ op: 'saveSettings', settings });
    btn.disabled = false; btn.textContent = 'Save controls';
    const pill = el('#cPill');
    if (r && r.ok) {
      if (pill) pill.textContent = 'saved ' + new Date(r.settings.updatedAt).toLocaleString();
      toast('Controls saved — site par live', 'ok');
      el('#cState').textContent = 'live';
    } else {
      toast((r && r.error) || 'could not save', 'err');
      el('#cState').textContent = 'error';
    }
  };
}


/* ---------------- insights (Supabase) ---------------- */
async function renderInsights(v) {
  v.innerHTML = '<div class="empty">Loading insights…</div>';
  const j = await api({ op: 'stats' });
  if (!j || !j.ok) {
    v.innerHTML = `<div class="card"><h2>Insights</h2><p class="lead">Analytics is not answering yet: ${esc((j && j.error) || 'unknown error')}</p>
      <p class="lead">Check that SUPABASE_URL and SUPABASE_SERVICE_KEY are set on the Vercel project.</p></div>`;
    return;
  }
  const s = j.stats || {};
  const kinds = s.byKind || {};
  const bars = Object.keys(kinds).length ? Object.keys(kinds).map((k) => {
    const n = Number(kinds[k]) || 0;
    const max = Math.max.apply(null, Object.values(kinds).map(Number).concat([1]));
    return `<div class="item"><div><b>${esc(k)}</b><div class="bar" style="height:8px;border-radius:6px;background:linear-gradient(90deg,#4d8dff ${Math.round(n / max * 100)}%,#1b2431 0);width:180px"></div></div><span class="tag ok">${n}</span></div>`;
  }).join('') : '<div class="empty">No events yet — open the site once.</div>';
  const courses = (s.topCourses || []).map((c) => `<tr><td><b>${esc(c.course_id)}</b></td><td>${Number(c.n) || 0}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">No data yet</td></tr>';
  const reports = (s.reports || []).map((r) => `<div class="item"><div><b>${esc(String(r.message || '').slice(0, 90))}</b><div class="meta">${esc(r.course_id || '—')} · ${esc(r.kind || '')} · ${new Date(r.created_at).toLocaleString()}</div></div><span class="tag">${esc(r.status || 'open')}</span></div>`).join('') || '<div class="empty">No student reports.</div>';
  const sync = (s.sync || []).map((r) => `<div class="item"><div><b>${r.ok ? '✓ sync ok' : '✕ sync failed'} · ${r.batches} batches / ${r.rows} rows</b><div class="meta">${new Date(r.created_at).toLocaleString()}${r.duration_ms ? ' · ' + Math.round(r.duration_ms / 1000) + 's' : ''}</div></div>${r.run_url ? `<a class="btn soft sm" href="${esc(r.run_url)}" target="_blank" rel="noopener">log ↗</a>` : ''}</div>`).join('') || '<div class="empty">No sync runs recorded yet.</div>';
  v.innerHTML = `
    <div class="grid k3">
      <div class="card"><h2>${Number(s.last24) || 0}</h2><p class="lead">events in the last 24 hours</p></div>
      <div class="card"><h2>${Number(s.last7) || 0}</h2><p class="lead">events in the last 7 days</p></div>
      <div class="card"><h2>${Number(s.total) || 0}</h2><p class="lead">events all time</p></div>
    </div>
    <div class="card"><h2>What students actually open</h2><p class="lead">Last 7 days, by activity.</p><div class="list">${bars}</div></div>
    <div class="card"><h2>Most used batches</h2><table><thead><tr><th>Batch</th><th>Events</th></tr></thead><tbody>${courses}</tbody></table></div>
    <div class="card"><h2>Student reports</h2><p class="lead">Sent from the site when a file or lecture does not open.</p><div class="list">${reports}</div></div>
    <div class="card"><h2>Premium sync</h2><p class="lead">Every GitHub Actions refresh lands here.</p><div class="list">${sync}</div></div>`;
}

/* ---------------- batches ---------------- */
function renderBatches(v) {
  const courses = data.courses || [];
  v.innerHTML = `
    <div class="card">
      <h2>Official engine</h2>
      <p class="lead">Sign in with a parmaracademy.in account. The login runs in this browser (the official API blocks server IPs). Nothing is stored on the server; the password goes straight to Parmar.</p>
      <div class="grid k2">
        <label class="field"><span>Official ID / phone / email</span><input class="input" id="oe" placeholder="email or phone"></label>
        <label class="field"><span>Password</span><input class="input" id="op" type="password" placeholder="password"></label>
      </div>
      <div class="row"><button class="btn" id="ologin">Sign in &amp; detect batches</button><span class="pill" id="ostat">not signed in</span></div>
      <div id="olist" class="list" style="margin-top:16px"></div>
    </div>
    <div class="card">
      <h2>Imported batches</h2>
      <p class="lead">Everything the site serves today. Import adds or refreshes a batch from the official account.</p>
      <table><thead><tr><th>Batch</th><th>Chapters</th><th>Items</th><th>Videos</th><th>PDFs</th><th></th></tr></thead><tbody id="bt">
      ${courses.map((c) => {
        const vi = (c.items || []).reduce((m, i) => m + (i.videos || []).length, 0);
        const pi = (c.items || []).reduce((m, i) => m + (i.pdfs || []).length, 0);
        return `<tr><td>${esc(c.name || c.id)}<div style="font-size:11.5px;color:var(--dim)">${esc(c.id)}</div></td><td class="num">${(c.chapters || []).length}</td><td class="num">${(c.items || []).length}</td><td class="num">${vi}</td><td class="num">${pi}</td><td><button class="btn sm soft" data-refresh="${esc(c.id)}">Refresh</button></td></tr>`;
      }).join('') || '<tr><td colspan="6" class="empty">no batches yet</td></tr>'}
      </tbody></table>
    </div>`;

  const OFF = 'https://parmaracademyapi.classx.co.in';
  const HEAD = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', source: 'website', Accept: 'application/json' };
  async function off(path, opts) {
    opts = opts || {};
    const h = Object.assign({}, HEAD);
    if (opts.token) { h.Authorization = opts.token; h['User-ID'] = String(opts.userId || ''); }
    const init = { method: opts.form ? 'POST' : 'GET', headers: h, signal: AbortSignal.timeout(25000) };
    if (opts.form) {
      const f = new URLSearchParams();
      Object.keys(opts.form).forEach((k) => f.append(k, String(opts.form[k])));
      init.body = f.toString();
      h['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    const r = await fetch(OFF + path, init);
    const txt = await r.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { j = null; }
    return { status: r.status, json: j };
  }
  el('#ologin').onclick = async () => {
    const pill = el('#ostat'); const btn = el('#ologin');
    pill.textContent = 'signing in…'; pill.className = 'pill';
    btn.disabled = true;
    try {
      const r = await off('/post/userLogin', { form: { email: el('#oe').value.trim(), password: el('#op').value } });
      const d = (r.json && r.json.data) || {};
      if (!d.token) throw new Error((r.json && (r.json.message || r.json.msg)) || 'login failed (' + r.status + ')');
      official = { token: d.token, userId: String(d.userid || d.user_id || ''), name: d.name || '', list: [] };
      el('#op').value = '';
      pill.textContent = 'signed in · ' + (official.name || official.userId); pill.className = 'pill ok';
      const a = await off('/get/mycoursev2?userid=' + encodeURIComponent(official.userId), { token: official.token, userId: official.userId });
      const arr = Array.isArray(a.json) ? a.json : ((a.json && a.json.data) || []);
      const seen = {}; const rows = [];
      (Array.isArray(arr) ? arr : []).forEach((b) => {
        const id = String(b.id || b.course_id || ''); if (!id || seen[id]) return; seen[id] = 1;
        rows.push({ id: id, name: String(b.title || b.name || b.course_name || 'Batch ' + id), cover: String(b.image || b.thumbnail || b.image_url || '') });
      });
      if (!rows.length) {
        const p = await off('/get/get_all_purchasesv2?userid=' + encodeURIComponent(official.userId), { token: official.token, userId: official.userId });
        const pa = Array.isArray(p.json) ? p.json : ((p.json && p.json.data) || []);
        (Array.isArray(pa) ? pa : []).forEach((x) => {
          const cd = (x.coursedt || [])[0] || x.coursedt || {};
          const id = String(cd.id || x.course_id || ''); if (!id || seen[id]) return; seen[id] = 1;
          rows.push({ id: id, name: String(cd.title || cd.course_name || 'Course ' + id), cover: String(cd.image || cd.course_thumbnail || '') });
        });
      }
      official.list = rows;
      const have = {};
      courses.forEach((c) => { have[c.id] = 1; });
      el('#olist').innerHTML = rows.length ? rows.map((b) => `
        <div class="item">
          <div><b>${esc(b.name)}</b><div class="meta">id ${esc(b.id)} · ${have['off-' + b.id] ? 'already on the site' : 'not on the site yet'}</div></div>
          <div class="row"><span class="tag ${have['off-' + b.id] ? 'ok' : 'warn'}">${have['off-' + b.id] ? 'imported' : 'purchased · not imported'}</span>
          <button class="btn sm" data-import="${esc(b.id)}">Import ↗</button></div>
        </div>`).join('') : '<div class="empty">No batches returned for this account. Is this the ID that bought the batches?</div>';
      el('#olist').querySelectorAll('[data-import]').forEach((btn2) => {
        btn2.onclick = async () => {
          const b = official.list.find((x) => x.id === btn2.dataset.import);
          btn2.disabled = true; btn2.textContent = 'Importing…';
          let rows2 = null;
          try {
            const cr = await off('/get/course_class_freecontentv2?courseid=' + b.id + '&start=0&folder_wise_course=0', { token: official.token, userId: official.userId });
            const ca = Array.isArray(cr.json) ? cr.json : ((cr.json && cr.json.data) || []);
            if (Array.isArray(ca) && ca.length) rows2 = ca;
          } catch (e) {}
          const payload = { op: 'import', token: official.token, userId: official.userId, courseId: b.id, name: b.name, cover: b.cover };
          if (rows2) payload.rows = rows2;
          const j = await api(payload);
          btn2.disabled = false;
          if (j && j.ok) {
            btn2.textContent = 'Imported ✓';
            btn2.className = 'btn sm soft';
            toast(b.name + ' imported · ' + (j.batch ? j.batch.items + ' items' : ''), 'ok');
            await loadCatalog();
          } else {
            btn2.textContent = 'Retry';
            toast((j && j.error) || 'import failed', 'err');
          }
        };
      });
    } catch (e) {
      pill.textContent = 'failed'; pill.className = 'pill bad';
      toast(e.message || 'login failed', 'err');
    } finally { btn.disabled = false; }
  };
  v.querySelectorAll('[data-refresh]').forEach((b) => {
    b.onclick = async () => {
      const cid = String(b.dataset.refresh || '').replace(/[^0-9]/g, '');
      if (!cid) { toast('This batch has no official id', 'err'); return; }
      if (!official.token) { toast('Sign in to the official engine first', 'err'); return; }
      b.disabled = true; b.textContent = 'Refreshing…';
      const j = await api({ op: 'import', token: official.token, userId: official.userId, courseId: cid, name: '', cover: '' });
      b.disabled = false; b.textContent = 'Refresh';
      toast(j && j.ok ? 'Refreshed' : ((j && j.error) || 'failed'), j && j.ok ? 'ok' : 'err');
      if (j && j.ok) await renderBatches(v);
    };
  });
}

/* ---------------- site words ---------------- */
async function renderWords(v) {
  v.innerHTML = '<div class="empty">Loading words…</div>';
  if (!copyState.meta) {
    const m = await api({ op: 'copyMeta' });
    const s = await api({ op: 'getSite' });
    copyState.meta = { defaults: (m && m.defaults) || {}, groups: (m && m.groups) || [] };
    copyState.copy = (s && s.copy) || {};
  }
  const { defaults, groups } = copyState.meta;
  const copy = copyState.copy;
  v.innerHTML = `
    <div class="card">
      <div class="row between"><div><h2>Every word on the public site</h2><p class="lead" style="margin:0">Leave a field equal to its default to keep it unset. Saving writes only what you change.</p></div>
      <input class="input" id="wfilter" placeholder="Search a word…" style="max-width:280px"></div>
    </div>
    <div id="wgroups" class="grid" style="gap:18px">
      ${groups.map((g) => `
        <div class="card" data-group>
          <div class="group-title">${esc(g.title)}</div>
          <div class="wordgrid">
            ${g.keys.map(([k, label]) => {
              const val = copy[k] !== undefined ? copy[k] : defaults[k];
              const long = String(defaults[k] || '').length > 42;
              return `<label class="wordfield" data-row="${esc((k + ' ' + label + ' ' + defaults[k]).toLowerCase())}"><span>${esc(label)}</span>
                ${long ? `<textarea class="input" data-key="${esc(k)}">${esc(val)}</textarea>` : `<input class="input" data-key="${esc(k)}" value="${esc(val)}">`}
              </label>`;
            }).join('')}
          </div>
        </div>`).join('')}
    </div>
    <div class="sticky-actions"><div class="row between"><span class="pill" id="wpill">0 changed</span>
      <div class="row"><button class="btn soft" id="wreset">Reset to defaults</button><button class="btn" id="wsave">Save to site</button></div></div></div>`;
  const count = () => {
    let n = 0;
    v.querySelectorAll('[data-key]').forEach((inp) => {
      const k = inp.dataset.key;
      const val = String(inp.value || '').trim();
      if (val && val !== defaults[k]) n++;
    });
    const pill = el('#wpill'); if (pill) pill.textContent = n + ' changed';
    return n;
  };
  v.querySelectorAll('[data-key]').forEach((inp) => { inp.oninput = count; });
  el('#wfilter').oninput = () => {
    const q = el('#wfilter').value.trim().toLowerCase();
    v.querySelectorAll('[data-row]').forEach((row) => { row.hidden = !!q && row.dataset.row.indexOf(q) < 0; });
  };
  el('#wreset').onclick = () => {
    v.querySelectorAll('[data-key]').forEach((inp) => { inp.value = defaults[inp.dataset.key] || ''; });
    count();
  };
  el('#wsave').onclick = async () => {
    const btn = el('#wsave'); btn.disabled = true; btn.textContent = 'Saving…';
    const out = Object.assign({}, copy);
    v.querySelectorAll('[data-key]').forEach((inp) => {
      const k = inp.dataset.key;
      const val = String(inp.value || '').trim();
      if (val && val !== defaults[k]) out[k] = val; else delete out[k];
    });
    const j = await api({ op: 'saveSite', copy: out });
    btn.disabled = false; btn.textContent = 'Save to site';
    if (j && j.ok) { copyState.copy = out; toast('Saved · ' + (j.keys || 0) + ' custom words live', 'ok'); count(); }
    else toast((j && j.error) || 'could not save', 'err');
  };
}

/* ---------------- security ---------------- */
async function renderSecurity(v) {
  v.innerHTML = '<div class="empty">Loading security state…</div>';
  const who = await api({ op: 'authWho' });
  const devices = (who && who.devices) || [];
  const pending = (who && who.pendingDevices) || [];
  const pill = el('#lockPill');
  if (pill && who && who.ok) pill.textContent = who.twoFactor ? '2FA ON' : '2FA OFF';
  v.innerHTML = `
    <div class="grid k2">
      <div class="card">
        <h2>Password</h2>
        <p class="lead">Layer 1 of 3. Minimum 8 characters.</p>
        <label class="field"><span>Current password</span><input class="input" type="password" id="pc"></label>
        <label class="field"><span>New password</span><input class="input" type="password" id="pn"></label>
        <button class="btn" id="psave">Update password</button>
      </div>
      <div class="card">
        <h2>Google Authenticator</h2>
        <p class="lead">Layer 2 of 3. ${who && who.twoFactor ? 'Active — codes rotate every 30 seconds.' : 'Not active.'}</p>
        <div class="row"><span class="pill ${who && who.twoFactor ? 'ok' : 'bad'}">${who && who.twoFactor ? 'ACTIVE' : 'OFF'}</span></div>
        <div class="row" style="margin-top:14px"><button class="btn soft" id="r2fa">${who && who.twoFactor ? 'Re-generate secret' : 'Set up now'}</button></div>
        <p class="hint">Re-generating asks for your password, then shows a fresh QR. The old secret stops working immediately.</p>
      </div>
    </div>
    <div class="card">
      <h2>Approved devices <span class="tag">${devices.length} / 5</span></h2>
      <p class="lead">Layer 3 of 3. Only these browsers can finish sign-in. This device is <b>${esc(deviceId().slice(0, 8))}</b>…</p>
      <div class="list">
        ${devices.map((d) => `
          <div class="item">
            <div><b>${esc(d.label || 'Device')} ${d.id === deviceId() ? '<span class="tag ok">this device</span>' : ''}</b>
              <div class="meta">${esc((d.ua || '').slice(0, 70))} · ip ${esc(d.ip || '—')} · last seen ${new Date(d.last || Date.now()).toLocaleString()}</div></div>
            <button class="btn sm danger" data-revoke="${esc(d.id)}">Remove</button>
          </div>`).join('') || '<div class="empty">No device registered yet — the next full sign-in registers this browser.</div>'}
      </div>
      ${pending.length ? `<h2 style="margin-top:20px;font-size:14px">Pending requests</h2>
      <div class="list">${pending.map((p) => `
        <div class="item"><div><b>New device wants in</b><div class="meta">${esc((p.ua || '').slice(0, 70))} · ip ${esc(p.ip || '—')} · ${new Date(p.at || Date.now()).toLocaleString()}</div></div>
        <div class="row"><button class="btn sm" data-approve="${esc(p.id)}">Approve</button><button class="btn sm soft" data-revoke="${esc(p.id)}">Block</button></div></div>`).join('')}</div>` : ''}
    </div>
    <div class="card">
      <h2>Session</h2>
      <p class="lead">Signing out clears this browser. Removing all devices forces every browser through layers 1–3 again.</p>
      <div class="row"><button class="btn soft" id="kick">Remove all devices</button><button class="btn danger" id="out2">Sign out here</button></div>
    </div>`;

  el('#psave').onclick = async () => {
    const j = await api({ op: 'authPass', current: el('#pc').value, next: el('#pn').value });
    toast(j && j.ok ? 'Password updated' : ((j && j.error) || 'failed'), j && j.ok ? 'ok' : 'err');
    if (j && j.ok) { el('#pc').value = ''; el('#pn').value = ''; }
  };
  el('#r2fa').onclick = async () => {
    const p = prompt('Enter the admin password to re-generate the authenticator secret:');
    if (!p) return;
    const j = await api({ op: 'authReset2fa', password: p });
    if (!j || !j.ok) { toast((j && j.error) || 'failed', 'err'); return; }
    setToken('');
    lockState = { step: 1, ticket: '', stage: 'totp' };
    renderLock();
    toast('Sign in again to scan the new QR', 'ok');
  };
  el('#kick').onclick = async () => {
    if (!confirm('Remove every approved device? You will have to approve this browser again.')) return;
    const j = await api({ op: 'authKickAll' });
    toast(j && j.ok ? 'All devices removed' : 'failed', j && j.ok ? 'ok' : 'err');
    renderSecurity(v);
  };
  el('#out2').onclick = () => { setToken(''); lockState = { step: 1, ticket: '', stage: 'totp' }; renderLock(); };
  v.querySelectorAll('[data-revoke]').forEach((b) => {
    b.onclick = async () => {
      const j = await api({ op: 'authDevices', cmd: 'revoke', deviceId: b.dataset.revoke });
      toast(j && j.ok ? 'Device removed' : 'failed', j && j.ok ? 'ok' : 'err');
      renderSecurity(v);
    };
  });
  v.querySelectorAll('[data-approve]').forEach((b) => {
    b.onclick = async () => {
      const j = await api({ op: 'authDevices', cmd: 'approve', deviceId: b.dataset.approve, label: 'Approved device' });
      toast(j && j.ok ? 'Device approved — it can sign in now' : ((j && j.error) || 'failed'), j && j.ok ? 'ok' : 'err');
      renderSecurity(v);
    };
  });
}

/* ===================== BOOT ===================== */
async function bootApp() {
  await loadCatalog();
  renderApp();
}

(async function init() {
  // toast styles
  const st = document.createElement('style');
  st.textContent = '.toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);background:#142136;border:1px solid #1e2c44;color:#e8eefb;padding:12px 18px;border-radius:12px;font-size:13.5px;box-shadow:0 18px 50px rgba(0,0,0,.45);opacity:0;transition:.2s;z-index:99;max-width:90vw}.toast.show{opacity:1;transform:translate(-50%,0)}.toast.ok{border-color:rgba(52,211,153,.4)}.toast.err{border-color:rgba(248,113,113,.45)}';
  document.head.appendChild(st);
  const t = token();
  if (!t) { renderLock(); return; }
  const j = await api({ op: 'authWho' });
  if (j && j.ok) { setToken(t); bootApp(); }
  else { setToken(''); renderLock(); }
})();
