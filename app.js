/* Ascend Onyx — original layout, repaired plumbing
   ---------------------------------------------------
   Data      : /api/data        (Vercel KV, decrypted live)
   Video     : direct file server (range, fast start)
   PDF       : /api/media?id=   (same-origin proxy -> blob)
   Test      : /api/media?quiz= (quiz JSON built server side)
   Design    : same markup + classes as the original Ascend site
*/
const ASSET = 'https://cdn.jsdelivr.net/gh/himanshu75919-coder/ascend-assets@main/';
const LIVE = 'https://fs1icy-violet-46552000-43c2065b6d0c.herokuapp.com/dl/';
const STORE = 'ascend_workspace_v2';
const USER_KEY = 'onyx.user';

const COPY_DEFAULT = {
  brand: 'ascend',
  brandSub: 'ONYX EDITION',
  navTitle: 'YOUR STUDY SPACE',
  navHome: 'Home',
  navNew: 'Nayi classes',
  navBatches: 'My batches',
  navNotes: 'PDF library',
  navTests: 'Quizzes & tests',
  navSaved: 'Saved lessons',
  quickTitle: 'QUICK ACCESS',
  supportTitle: 'HERE TO HELP',
  supportHead: 'Stuck on something?',
  supportText: 'Report a file or get support.',
  supportBtn: 'Message @StudyOnyx ↗',
  devTitle: 'DESIGNED & POWERED BY',
  devName: 'ĦƗMȺNSĦᵾ乂',
  devHandle: '@StudyOnyx',
  topLabel: 'Your library. Uninterrupted.',
  searchPlaceholder: 'Search chapters, lectures, PDFs…',
  helpLink: 'Support ↗',
  footerBy: 'Powered by',
  footerHelp: 'Support & help:',
  adminLink: 'Update classes',
  heroEyebrow: 'LESS WAITING. MORE LEARNING.',
  heroTitle: 'Your entire batch. One clear space.',
  heroText: 'Lectures, PDFs and instant practice, arranged chapter by chapter.',
  heroBtn: 'Explore my batches ↗',
  batchTitle: 'Your batches. Your next level.',
  batchSub: 'Choose your subject, open a chapter and start studying.',
  newTitle: 'Nayi classes.',
  newSub: 'Har din apne aap — jab bhi naya lecture, PDF ya test aata hai, yahan sabse pehle dikhta hai.',
  notesTitle: 'Your PDF library.',
  testsTitle: 'Practice, without the wait.',
  savedTitle: 'Saved for your next session.',
  searchTitle: 'Find your next lesson.',
  libSub: 'All material stays connected to its original batch and chapter.',
  testsSub: 'Original questions in a lightweight, built-in practice player.',
  libSearchLabel: 'SEARCH YOUR MATERIAL',
  libSearchPlaceholder: 'Search titles or chapters…',
  gateTitle: 'Sign in with your Parmar ID',
  gateSub: 'Aapke purchased batches khud detect ho jayenge. Naya batch aaya to apne aap add ho jayega.',
  gateBtn: 'Sign in & sync my batches',
  gateSkip: 'Skip for now →',
  gateNote: 'Password sirf official API ko jaata hai — hamare server par save nahi hota.',
  accountSignIn: 'Sign in',
  accountSignOut: 'Sign out',
  syncChecking: 'Checking your batches…',
};
let COPY = Object.assign({}, COPY_DEFAULT);
const txt = (k) => {
  const v = COPY[k];
  return (v === undefined || v === null || v === '') ? (COPY_DEFAULT[k] || '') : v;
};
let user = null;
try { user = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { user = null; }

/* ---------- copy protection: only our own domain may run this app ---------- */
(function hostLock() {
  const host = String(location.hostname || '').toLowerCase();
  const own = /^(ascend-toppers(-[a-z0-9]+)*\.vercel\.app|localhost|127\.0\.0\.1)$/.test(host);
  if (!own) {
    document.documentElement.innerHTML = '<body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#070b14;color:#9fb0c9;font:15px/1.6 system-ui,sans-serif;text-align:center;padding:24px"><div><h2 style="color:#e8eefb;margin:0 0 8px">Unauthorised copy</h2><p>This page is running on a domain that does not own it. Open <b>ascend-toppers.vercel.app</b> instead.</p></div></body>';
    throw new Error('unauthorised host');
  }
  try {
    if (window.top && window.top !== window.self) window.top.location.href = window.location.href;
  } catch (e) {}
})();
const isUrl = (v) => typeof v === 'string' && /^https?:\/\//i.test(v);
const fileUrl = (f) => (isUrl(f && f.u) ? f.u : LIVE + (f && f.i));
const proxyUrl = (f) => (isUrl(f && f.u) ? '/api/media?u=' + encodeURIComponent(f.u) : '/api/media?id=' + encodeURIComponent(f && f.i));

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let settings = {};
let SITE = null; /* remote controls from the admin console */
let courses = [];
let items = [];
const map = {};
let support = 'https://t.me/StudyOnyx';

const labels = { videos: 'Lectures', pdfs: 'PDFs & Notes', tests: 'Quizzes & Tests' };
const symbols = { videos: '▶', pdfs: '▤', tests: '✓' };

let state = { saved: {}, notes: {}, positions: {}, gate: {}, syncKey: '', adminToken: '' };
let addedMap = {};
let lastSync = null;
let page = 'dashboard';
let activeCourse = null;
let chapter = '';
let kind = '';
let query = '';
let limit = 36;
let cleanup = () => {};

/* ---------------- helpers ---------------- */
function loadStore() {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) state = Object.assign(state, JSON.parse(raw));
  } catch (e) {}
}
function persist() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
}
const toast = (text) => {
  const t = $('#toast');
  if (!t) return;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
};
const course = (id) => courses.find((c) => c.id === id);
const cname = (c) => (!c ? '' : c.id === 'g' && c.name === 'General Knowledge' ? 'GK 5.0 · General Knowledge' : c.name);
const path = (c, ch = '', type = '') => '#course/' + c.id + (ch ? '/' + encodeURIComponent(ch) : '') + (type ? '/' + type : '');
const belongs = (item, parent) => !parent || item.chapter === parent || (item.chapter || '').startsWith(parent + ' / ');
function empty(t = 'Nothing here yet.', d = 'Try a different chapter or search.') {
  return `<div class="empty"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`;
}
function bytes(n) {
  if (!n) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v = v / 1024; i++; }
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ' + u[i];
}
function dl(x, k, i = 0, label = 'Download') {
  const f = x[k][i];
  return `<a class="download-link" href="${esc(fileUrl(f))}" download target="_blank" rel="noopener noreferrer">↓ ${label}</a>`;
}

/* ---------------- data ---------------- */
function prepare(data) {
  settings = data.settings || {};
  courses = (data.courses || []).map((c) => {
    const items2 = (c.items || []).map((x, ix) => {
      const copy = Object.assign({}, x);
      copy.uid = c.id + ':' + (x.id || x.officialId || 'i' + ix);
      copy.subject = c.id;
      copy.chapter = x.chapter || 'General';
      copy.videos = x.videos || [];
      copy.pdfs = x.pdfs || [];
      copy.tests = x.tests || [];
      return copy;
    });
    const out = Object.assign({}, c, { items: items2 });
    out.chapters = (c.chapters && c.chapters.length) ? c.chapters : [...new Set(items2.map((x) => x.chapter))];
    out.videos = items2.reduce((n, x) => n + x.videos.length, 0);
    out.pdfs = items2.reduce((n, x) => n + x.pdfs.length, 0);
    out.tests = items2.reduce((n, x) => n + x.tests.length, 0);
    return out;
  });
  items = [];
  Object.keys(map).forEach((k) => delete map[k]);
  courses.forEach((c) => c.items.forEach((x) => { items.push(x); map[x.uid] = x; }));
  support = 'https://t.me/' + (settings.supportHandle || 'StudyOnyx');
  addedMap = data.addedAt || {};
  lastSync = data.lastSync || null;
  applyBrand();
  syncSidebar();
}

/* the quick-access list is rebuilt from the live catalog, so a batch that is hidden
   or renamed in the admin console never lingers in the sidebar */
function renderQuickNav() {
  const nav = document.querySelector('.batch-nav');
  if (!nav) return;
  const top = courses.slice(0, 5);
  const icons = { g: '🔵', r: '🟣', e: '🟢', m: '🟠' };
  nav.innerHTML = top.map((c, i) => {
    const icon = icons[c.id] || ['🔵', '🟣', '🟢', '🟠', '🔴'][i % 5];
    const label = c.shortName || c.name || c.id;
    return `<a href="${esc(path(c))}">${icon} <span>${esc(String(label).slice(0, 18))}</span><b>${String(c.chapters.length).padStart(2, '0')}</b></a>`;
  }).join('');
}
/* keep the sidebar badges honest: real chapter counts from the live catalog */
function syncSidebar() {
  renderQuickNav();
  document.querySelectorAll('.batch-nav a').forEach((a) => {
    const m = /^#course\/([^/]+)/.exec(a.getAttribute('href') || '');
    if (!m) return;
    const c = course(m[1]);
    if (!c) return;
    const b = a.querySelector('b');
    if (b) b.textContent = String(c.chapters.length).padStart(2, '0');
  });
  const mine = document.querySelector('nav a[data-nav="batches"] b');
  if (mine) mine.textContent = String(courses.length).padStart(2, '0');
}

function applyBrand() {
  if (settings.siteName) document.title = settings.siteName + ' · Study, without the wait.';
  const dev = document.querySelectorAll('[data-developer]');
  dev.forEach((n) => { n.textContent = settings.developer || n.textContent; });
  const sup = document.querySelectorAll('[data-support]');
  sup.forEach((n) => { n.href = support; });
  if (settings.accent) document.documentElement.style.setProperty('--accent', settings.accent);
  if (settings.background) document.documentElement.style.setProperty('--bg', settings.background);
}

/* ---------------- cover ---------------- */
function coverSrc(c) {
  if (c.cover) return c.cover;
  const V = '-v2'; // cache-busted filenames so old covers never stick
  if (['g', 'r', 'e', 'm'].includes(c.id)) return ASSET + 'batch-' + c.id + V + '.webp';
  if (c.id === 'nirman-2026') return ASSET + 'batch-nirman' + V + '.webp';
  return ASSET + 'default-batch.svg';
}
function cover(c) {
  const desc = c.description || ({
    g: 'History, polity, economics and beyond.',
    r: 'Think clearly. Solve with confidence.',
    e: 'Grammar, vocabulary and comprehension.',
    m: 'Concepts, calculations and smarter methods.',
  }[c.id] || 'Your next chapter starts here.');
  return `<a class="course-card" href="${path(c)}">
    <img src="${esc(coverSrc(c))}" alt="${esc(cname(c))} batch thumbnail" width="1376" height="768" loading="lazy">
    <div class="course-card-content">
      <small>${c.chapters.length} CHAPTER FOLDERS · STUDY COLLECTION</small>
      <h3>${esc(cname(c))}</h3>
      <p>${esc(desc)}</p>
      <div class="course-counts"><span>▶ ${c.videos} lectures</span><span>▤ ${c.pdfs} PDFs</span><span>✓ ${c.tests} practice files</span></div>
      <div class="course-bottom"><span>Enter your batch</span><span>Explore chapters ↗</span></div>
    </div>
  </a>`;
}

function heading(title, text) {
  return `<div class="page-head"><div><span class="eyebrow">ASCEND ONYX / YOUR STUDY SPACE</span><h1>${esc(title)}</h1><p>${esc(text)}</p></div><span class="tag">✦ Powered by ${esc(settings.developer || 'Ascend')}</span></div>`;
}

/* ---------------- pages ---------------- */
function home() {
  return `<section class="hero">
    <div>
      <span class="eyebrow"><span class="live-dot"></span> ${esc(settings.heroEyebrow || txt('heroEyebrow'))}</span>
      <h1>${esc(settings.heroTitle || txt('heroTitle'))}</h1>
      <p>${esc(settings.heroText || txt('heroText'))}</p>
      <a class="primary" href="#batches">${esc(txt('heroBtn'))}</a>
    </div>
    <div class="orb-art" aria-hidden="true"><i class="orb-ring"></i><i class="orb-ring second"></i><div class="orb-core">a↗</div><span class="floating-token">▤</span><span class="floating-token bottom">▶</span></div>
  </section>
  ${newStrip()}
  <div class="section-head"><h2>${esc(settings.batchHeading || 'Pick your next chapter.')}</h2><a href="#batches">All batches ↗</a></div>
  <div class="course-grid">${courses.map(cover).join('')}</div>
  <div class="support-banner">
    <div><span class="eyebrow">YOU'RE NOT ON YOUR OWN</span><h3>A file not opening? We're here.</h3><p>Send the batch, chapter and lecture name to our support.</p></div>
    <a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Talk to @${esc(settings.supportHandle || 'StudyOnyx')} ↗</a>
  </div>`;
}

function folderPage() {
  const c = activeCourse;
  if (!c) return empty('Batch not found.', 'Go back and pick a batch.');
  const selected = c.items.filter((x) => belongs(x, chapter));
  const count = (k) => selected.reduce((n, x) => n + x[k].length, 0);
  const parts = chapter ? chapter.split(' / ') : [];
  const leaf = c.chapters.includes(chapter);
  const crumbs = parts.map((part, i) => ` / <a href="${path(c, parts.slice(0, i + 1).join(' / '))}">${esc(part)}</a>`).join('');
  const sub = `${count('videos')} lectures · ${count('pdfs')} PDFs · ${count('tests')} practice files`;
  const title = kind ? labels[kind] : parts.length ? parts[parts.length - 1] : cname(c);
  return `<div class="crumbs"><a href="#batches">My batches</a> / <a href="${path(c)}">${esc(cname(c))}</a>${crumbs}${kind ? ' / ' + labels[kind] : ''}</div>
    ${heading(title, sub)}
    <div class="toolbar">
      <span class="count">${!chapter ? 'CHAPTER DIRECTORY' : kind ? 'ORIGINAL COURSE SEQUENCE' : leaf ? 'CHAPTER CONTENTS' : 'TOPIC DIRECTORY'}</span>
      <input id="listSearch" value="${esc(query)}" placeholder="Search in this folder…" aria-label="Search this folder">
    </div>
    ${kind ? `<div class="tabs">${Object.keys(labels).filter((k) => c.id !== 'nirman-2026' || count(k)).map((k) => `<a class="${kind === k ? 'active' : ''}" href="${path(c, chapter, k)}">${symbols[k]} ${labels[k]}</a>`).join('')}</div>` : ''}
    <div id="folderResults">${folderResults()}</div>`;
}

function folderResults() {
  const c = activeCourse;
  const q = query.toLowerCase();
  if (!chapter || !c.chapters.includes(chapter)) {
    const prefix = chapter ? chapter + ' / ' : '';
    const folders = [...new Set(c.chapters.filter((ch) => ch.startsWith(prefix)).map((ch) => prefix + ch.slice(prefix.length).split(' / ')[0]))]
      .filter((ch) => !q || ch.toLowerCase().includes(q) || c.items.some((x) => belongs(x, ch) && (x.title + ' ' + x.chapter).toLowerCase().includes(q)));
    return `<div class="folder-grid">${folders.map((ch) => {
      const rows = c.items.filter((x) => belongs(x, ch));
      const children = c.chapters.filter((x) => x.startsWith(ch + ' / ')).length;
      return `<a class="folder" href="${path(c, ch)}">
        <span class="folder-icon">📂</span>
        <h3>${esc(ch.slice(prefix.length))}</h3>
        <p>${children ? children + ' topic folders · ' : ''}${rows.length} learning items</p>
        <span class="count">▶ ${rows.reduce((n, x) => n + x.videos.length, 0)} &nbsp; ▤ ${rows.reduce((n, x) => n + x.pdfs.length, 0)} &nbsp; ✓ ${rows.reduce((n, x) => n + x.tests.length, 0)} &nbsp; ↗</span>
      </a>`;
    }).join('')}</div>${folders.length ? '' : empty('No matching chapter.')}`;
  }

  const rows = c.items.filter((x) => belongs(x, chapter) && (!q || x.title.toLowerCase().includes(q)));
  if (!kind && !q) {
    return `<div class="folder-grid">${Object.keys(labels).filter((k) => c.id !== 'nirman-2026' || rows.some((x) => x[k].length)).map((k) => `
      <a class="folder" href="${path(c, chapter, k)}">
        <span class="folder-icon">${k === 'videos' ? '🎬' : k === 'pdfs' ? '📑' : '🧩'}</span>
        <h3>${labels[k]}</h3>
        <p>${k === 'videos' ? 'Watch chapter-wise lessons.' : k === 'pdfs' ? 'Read online or save offline.' : 'Instant questions. Your own pace.'}</p>
        <span class="count">${rows.reduce((n, x) => n + x[k].length, 0)} files · Open folder ↗</span>
      </a>`).join('')}</div>`;
  }
  const filtered = rows.filter((x) => !kind || x[kind].length);
  return `<p class="count">${filtered.length} learning items · ${esc(chapter)}</p>
    <div class="lesson-list">${filtered.map((x, i) => row(x, i, kind || 'all')).join('')}</div>
    ${filtered.length ? '' : empty('No files in this folder.', 'This chapter does not contain this resource type, or your search has no matches.')}`;
}

/* ---------- daily class updates ---------- */
function addedAt(x) {
  return addedMap[x.uid] || addedMap[x.subject + ':' + x.id] || '';
}
function daysOld(x) {
  const at = addedAt(x);
  if (!at) return 9999;
  return (Date.now() - new Date(at).getTime()) / 86400000;
}
const isNew = (x, d = 7) => daysOld(x) <= d;
const isToday = (x) => daysOld(x) <= 0.75;
function newBadge(x) {
  if (isToday(x)) return '<span class="new-badge today">AAJ</span>';
  if (isNew(x)) return '<span class="new-badge">NEW</span>';
  return '';
}
function freshItems(days = 7) {
  return items.filter((x) => isNew(x, days)).sort((a, b) => String(addedAt(b)).localeCompare(String(addedAt(a))));
}
function newStrip() {
  const list = freshItems(7);
  if (!list.length) return '';
  const today = list.filter(isToday).length;
  return `<section class="new-strip">
    <div class="new-strip-head">
      <div>
        <span class="eyebrow"><span class="live-dot"></span> ROZ UPDATE HOTI HAI</span>
        <h2>${today ? today + ' nayi class aaj' : list.length + ' nayi class is hafte'}</h2>
      </div>
      <a class="primary" href="#new">Sab dekho ↗</a>
    </div>
    <div class="new-list">
      ${list.slice(0, 4).map((x) => `<a class="new-chip" href="${path(course(x.subject), x.chapter)}">
        ${newBadge(x)}
        <b>${esc(x.title)}</b>
        <small>${esc(cname(course(x.subject)))} · ${esc(x.chapter)}</small>
      </a>`).join('')}
    </div>
    <small class="new-stamp">${lastSync ? 'Last checked: ' + esc(String(lastSync).slice(0, 16).replace('T', ' ')) + ' UTC' : 'Auto-check daily'}</small>
  </section>`;
}

function row(x, i, type = 'all') {
  const saved = !!state.saved[x.uid];
  return `<article class="lesson-row">
    <span class="row-number">${String(i + 1).padStart(2, '0')}</span>
    <div class="lesson-body">
      <h3>${esc(x.title)} ${newBadge(x)}</h3>
      <small>${esc(cname(course(x.subject)))} · ${esc(x.chapter)}</small>
      ${actions(x, type)}
    </div>
    <button class="bookmark ${saved ? 'saved' : ''}" data-save="${x.uid}" aria-label="${saved ? 'Unsave' : 'Save'} lesson">${saved ? '★' : '☆'}</button>
  </article>`;
}

function actions(x, type = 'all') {
  return `<div class="resource-actions">${['videos', 'pdfs', 'tests'].filter((k) => type === 'all' || k === type).map((k) => x[k].map((f, i) => `
    <button data-open="${x.uid}" data-kind="${k}" data-index="${i}">${symbols[k]} ${k === 'videos' ? 'Play lecture' : k === 'pdfs' ? 'Read PDF' : 'Start quiz'}${x[k].length > 1 ? ' ' + (i + 1) : ''}</button>
    ${dl(x, k, i, k === 'videos' ? 'Video' : k === 'pdfs' ? 'PDF' : 'Quiz')}`).join('')).join('')}</div>`;
}

function libraryResults() {
  const q = query.toLowerCase();
  if (page === 'saved' || page === 'search') {
    const rows = items.filter((x) => (page !== 'saved' || state.saved[x.uid]) && (!q || (x.title + ' ' + x.chapter + ' ' + cname(course(x.subject))).toLowerCase().includes(q)));
    return `<p class="count">${rows.length} matching lessons</p>
      <div class="lesson-list">${rows.slice(0, limit).map((x, i) => row(x, i)).join('')}</div>
      ${rows.length ? '' : empty('No matching lessons.')}
      ${rows.length > limit ? '<button id="loadMore" class="load-more">Show more lessons</button>' : ''}`;
  }
  const k = page === 'tests' ? 'tests' : 'pdfs';
  const list = [];
  items.forEach((x) => {
    if (q && !(x.title + ' ' + x.chapter + ' ' + cname(course(x.subject))).toLowerCase().includes(q)) return;
    x[k].forEach((f, i) => list.push({ x, f, i }));
  });
  return `<p class="count">${list.length} ${labels[k].toLowerCase()} in your library</p>
    <div class="resource-grid">${list.slice(0, limit).map(({ x, f, i }) => `
      <article class="resource-card">
        <small>${esc(cname(course(x.subject)))} / ${esc(x.chapter)}</small>
        <h3>${esc(x.title)}${x[k].length > 1 ? ' · ' + (i + 1) : ''}</h3>
        <div class="resource-actions">
          <button data-open="${x.uid}" data-kind="${k}" data-index="${i}">${k === 'pdfs' ? 'Read PDF ↗' : 'Start quiz ↗'}</button>
          ${dl(x, k, i)}
        </div>
      </article>`).join('')}</div>
    ${list.length > limit ? '<button id="loadMore" class="load-more">Show more files</button>' : ''}`;
}

function render() {
  if (page === 'admin' || page === 'site') { location.replace('/admin'); return; }
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === page));
  let html = '';
  if (page === 'dashboard') html = home();
  else if (page === 'new') html = newPage();
  else if (page === 'admin') html = adminPage();
  else if (page === 'site') html = siteEditor();
  else if (page === 'batches') html = heading(settings.batchPageTitle || txt('batchTitle'), txt('batchSub')) + `<div class="course-grid">${courses.map(cover).join('')}</div>`;
  else if (page === 'course') html = folderPage();
  const featOf = { new: 'newPage', notes: 'notes', tests: 'tests', saved: 'saved' };
  if (featOf[page] && !feat(featOf[page])) html = heading('Yeh section abhi off hai.', 'Owner ne ise admin console se temporarily band kiya hai. Baaki batches aur PDFs chal rahe hain.');
  else {
    const t = page === 'notes' ? txt('notesTitle') : page === 'tests' ? txt('testsTitle') : page === 'saved' ? txt('savedTitle') : txt('searchTitle');
    const d = page === 'tests' ? txt('testsSub') : txt('libSub');
    html = heading(t, d) + `<div class="toolbar"><span class="count">${esc(txt('libSearchLabel'))}</span><input id="listSearch" value="${esc(query)}" placeholder="${esc(txt('libSearchPlaceholder'))}" aria-label="Search files"></div><div id="libraryResults">${libraryResults()}</div>`;
  }
  $('#main').innerHTML = html;
  const input = $('#listSearch');
  if (input) {
    input.oninput = (e) => {
      query = e.target.value;
      limit = 36;
      const box = page === 'course' ? $('#folderResults') : $('#libraryResults');
      if (box) box.innerHTML = page === 'course' ? folderResults() : libraryResults();
      bindLoadMore();
    };
  }
  bindLoadMore();
  bindActions();
  bindAdmin();
  bindSiteEditor();
  const side = $('#sidebar');
  if (side) side.classList.remove('open');
  const shade = $('#shade');
  if (shade) shade.hidden = true;
}

function bindLoadMore() {
  const more = $('#loadMore');
  if (more) more.onclick = () => { limit += 36; render(); };
}
function bindActions() {
  document.querySelectorAll('[data-open]').forEach((b) => {
    b.onclick = () => openPlayer(b.dataset.open, b.dataset.kind, Number(b.dataset.index || 0));
  });
  document.querySelectorAll('[data-save]').forEach((b) => {
    b.onclick = () => {
      const uid = b.dataset.save;
      if (state.saved[uid]) delete state.saved[uid]; else state.saved[uid] = 1;
      persist();
      toast(state.saved[uid] ? 'Saved to your lessons' : 'Removed from saved');
      render();
    };
  });
}

/* ---------------- new classes page ---------------- */
function newPage() {
  const list = freshItems(30);
  const head = heading(txt('newTitle'), txt('newSub'));
  if (!list.length) return head + empty('Abhi koi nayi class nahi', 'Jab naya material aayega, yahan automatic aa jayega.');
  return head + `<div class="toolbar"><span class="count">${list.length} NEW IN LAST 30 DAYS</span><a class="secondary" href="#batches">All batches ↗</a></div>
    <div class="lesson-list">${list.map((x, i) => row(x, i)).join('')}</div>`;
}

/* ---------------- admin: add classes in seconds ---------------- */

/* ---------------- admin gate (owner only) ---------------- */
function adminTokenPayload() {
  const t = state.adminToken || '';
  if (!t || t.indexOf('.') < 0) return null;
  try {
    const b = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const j = JSON.parse(atob(b));
    return j && j.x && j.x > Date.now() ? j : null;
  } catch (e) {
    return null;
  }
}
function adminLocked() {
  return !adminTokenPayload();
}

function adminLockCard() {
  return `${heading('Restricted area.', 'This control panel is private. Sign in to continue.')}
  <form class="sync-form" id="adminLockForm">
    <h2 style="margin:0;font-size:17px">🔒 Admin sign in</h2>
    <small style="color:var(--muted)">Only the site owner can unlock these controls. Everything else on the site stays open for students.</small>
    <div class="sync-grid">
      <label>Email <input id="admEmail" type="email" autocomplete="username" placeholder="you@example.com" required></label>
      <label>Password <input id="admPass" type="password" autocomplete="current-password" placeholder="your password" required></label>
    </div>
    <div class="sync-actions">
      <button class="primary" type="submit">Unlock admin</button>
    </div>
    <output id="admOut" class="sync-out"></output>
  </form>`;
}

function adminBar() {
  const p = adminTokenPayload();
  return `<div class="admin-bar">
      <span>🔓 Signed in as <b>${esc(p ? p.e : '')}</b></span>
      <span class="admin-bar-actions">
        <a class="secondary" href="#admin" id="admPassToggle">Change password</a>
        <a class="secondary" href="#" id="admLock">Lock panel</a>
      </span>
    </div>
    <form class="sync-form" id="admPassForm" hidden>
      <h2 style="margin:0;font-size:17px">Change admin password</h2>
      <div class="sync-grid">
        <label>Current password <input id="admCur" type="password" autocomplete="current-password"></label>
        <label>New password <input id="admNew" type="password" autocomplete="new-password"></label>
      </div>
      <div class="sync-actions"><button class="primary" type="submit">Save new password</button></div>
      <output id="admPassOut" class="sync-out"></output>
    </form>`;
}

function adminPage() {
  if (adminLocked()) return adminLockCard();
  const opts = courses.map((c) => `<option value="${c.id}">${esc(cname(c))}</option>`).join('');
  return `${heading('Control panel.', 'Add classes, import official batches, manage everything — no redeploy needed.')}
  ${adminBar()}
  <div class="sync-form" style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between">
    <div><h2 style="margin:0;font-size:17px">Site words &amp; design</h2><small style="color:var(--muted)">Change every heading, label, button and footer line on the site.</small></div>
    <a class="primary" href="#site">✎ Open site editor ↗</a>
  </div>
  <form class="sync-form" id="syncForm">
    <label>Secret key <input type="password" id="syncKey" value="${esc(state.syncKey || '')}" placeholder="sync secret" autocomplete="off"></label>
    <div class="sync-grid">
      <label>Batch <select id="syncBatch">${opts}</select></label>
      <label>Chapter <input id="syncChapter" placeholder="Polity" required></label>
    </div>
    <label>Lecture title <input id="syncTitle" placeholder="Lecture-12 Fundamental Rights" required></label>
    <label>Video link or id <input id="syncVideo" placeholder="https://.../dl/6b059bf9794678687ed52e61" ></label>
    <div class="sync-grid">
      <label>PDF ids (comma) <input id="syncPdfs" placeholder="6b0599c5..., 6b05a6d6..."></label>
      <label>Test ids (comma) <input id="syncTests" placeholder="6b05a6c5..."></label>
    </div>
    <div class="sync-actions">
      <button class="primary" type="submit">+ Add class</button>
      <button class="secondary" type="button" id="syncStatus">Check status</button>
      <button class="secondary" type="button" id="syncPull">Pull from source URL</button>
    </div>
    <output id="syncOut" class="sync-out"></output>
  </form>

  <form class="sync-form" id="officialForm">
    <h2 style="margin:0;font-size:17px">Auto update from the official site</h2>
    <small style="color:var(--muted)">Sign in with a parmaracademy.in account. The login happens in your browser (the official site blocks server IPs). Your password goes only to the official site — it is never stored on our server. Media links are decrypted locally and played with HLS.</small>
    <div class="sync-grid">
      <label>Official email / phone <input id="offEmail" autocomplete="username" placeholder="email or phone"></label>
      <label>Password <input id="offPass" type="password" autocomplete="current-password" placeholder="password"></label>
    </div>
    <div class="sync-actions">
      <button class="primary" type="submit">Sign in &amp; load batches</button>
      <button class="secondary" type="button" id="offBatches">My batches</button>
      <button class="secondary" type="button" id="offRefresh">Refresh all</button>
      <button class="secondary" type="button" id="offStatus">Status</button>
    </div>
    <div id="offList" class="off-list"></div>
    <output id="offOut" class="sync-out"></output>
  </form>`;
}

function syncCall(payload) {
  const key = ($('#syncKey') || {}).value || state.syncKey || '';
  state.syncKey = key; persist();
  const out = $('#syncOut');
  if (out) { out.textContent = 'Working…'; out.dataset.state = ''; }
  return fetch('/api/sync?key=' + encodeURIComponent(key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
    .then((r) => r.json())
    .then((j) => {
      if (out) {
        out.textContent = JSON.stringify(j, null, 2);
        out.dataset.state = j.ok ? 'ok' : 'err';
      }
      if (j.ok && payload.op !== 'status') setTimeout(() => location.reload(), 1200);
      return j;
    })
    .catch((e) => {
      if (out) { out.textContent = 'Error: ' + e.message; out.dataset.state = 'err'; }
    });
}

function bindAdmin() {
  const lockForm = $('#adminLockForm');
  if (lockForm) {
    lockForm.onsubmit = (e) => {
      e.preventDefault();
      const out = $('#admOut');
      if (out) { out.textContent = 'Checking…'; out.dataset.state = ''; }
      adminCall({ op: 'adminLogin', email: $('#admEmail').value.trim(), password: $('#admPass').value })
        .then((j) => {
          if (!j.ok) throw new Error(j.error || 'login failed');
          state.adminToken = j.token;
          persist();
          location.reload();
        })
        .catch((err) => {
          if (out) { out.textContent = 'Error: ' + err.message; out.dataset.state = 'err'; }
        });
    };
    return;
  }

  const lockBtn = $('#admLock');
  if (lockBtn) {
    lockBtn.onclick = (e) => {
      e.preventDefault();
      state.adminToken = '';
      persist();
      location.reload();
    };
  }
  const passToggle = $('#admPassToggle');
  if (passToggle) {
    passToggle.onclick = (e) => {
      e.preventDefault();
      const f = $('#admPassForm');
      if (f) f.hidden = !f.hidden;
    };
  }
  const passForm = $('#admPassForm');
  if (passForm) {
    passForm.onsubmit = (e) => {
      e.preventDefault();
      adminCall({ op: 'adminPass', current: $('#admCur').value, next: $('#admNew').value }).then((j) => {
        const out = $('#admPassOut');
        if (out) {
          out.textContent = j.ok ? 'Password changed. Next unlock will use the new one.' : 'Error: ' + (j.error || 'failed');
          out.dataset.state = j.ok ? 'ok' : 'err';
        }
        if (j.ok) { $('#admCur').value = ''; $('#admNew').value = ''; }
      });
    };
  }

  const form = $('#syncForm');
  if (!form) return;
  form.onsubmit = (e) => {
    e.preventDefault();
    syncCall({
      op: 'add',
      batch: $('#syncBatch').value,
      chapter: $('#syncChapter').value,
      title: $('#syncTitle').value,
      video: $('#syncVideo').value,
      pdfs: $('#syncPdfs').value.split(',').map((v) => v.trim()).filter(Boolean),
      tests: $('#syncTests').value.split(',').map((v) => v.trim()).filter(Boolean),
    });
  };
  $('#syncStatus').onclick = () => syncCall({ op: 'status' });
  $('#syncPull').onclick = () => syncCall({ op: 'pull' });

  const offForm = $('#officialForm');
  if (!offForm) return;
  offForm.onsubmit = (e) => {
    e.preventDefault();
    offLog('Login ho raha hai…');
    offLogin($('#offEmail').value.trim(), $('#offPass').value)
      .then((session) => {
        $('#offPass').value = '';
        offLog('Login successful' + (session.name ? ' · ' + session.name : '') + ' — ab batches laa raha hoon…', true);
        return offBatches();
      })
      .then((list) => {
        renderBatches(list);
        offLog(list.length + ' batches mile. Jise chahiye uske aage Import ↗ dabao.', true);
      })
      .catch((err) => offLog('Error: ' + err.message, false));
  };
  $('#offBatches').onclick = () => {
    offLog('Batches laa raha hoon…');
    offBatches()
      .then((list) => { renderBatches(list); offLog(list.length + ' batches mile.', true); })
      .catch((err) => offLog('Error: ' + err.message, false));
  };
  $('#offRefresh').onclick = () => {
    offLog('Saare imported batches refresh ho rahe hain…');
    offRefreshAll(false)
      .then((done) => offLog(done.length + ' batches refresh ho gaye. Naye classes site par aa gaye.', true))
      .catch((err) => offLog('Error: ' + err.message, false));
  };
  $('#offStatus').onclick = () => {
    officialCall({ op: 'status' }).then((j) => {
      if (j && j.importedBatches) renderImported(j.importedBatches);
    });
  };
  officialCall({ op: 'status' }).then((j) => {
    if (j && j.importedBatches) renderImported(j.importedBatches);
    const s = offSession();
    if (s) offLog('Aap is device par ' + (s.name || s.userId) + ' se logged in ho.', true);
  });
}

/* ---------------- official site (browser side) ---------------- */
const OFF_BASE = 'https://parmaracademyapi.classx.co.in';
const OFF_HEAD = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', source: 'website', Accept: 'application/json' };

function offSession() {
  try { return JSON.parse(localStorage.getItem('onyx.off') || 'null'); } catch (e) { return null; }
}
function offSaveSession(s) {
  try { localStorage.setItem('onyx.off', JSON.stringify(s)); } catch (e) {}
}
function offLog(msg, ok) {
  const out = $('#offOut');
  if (!out) return;
  out.textContent = msg;
  out.dataset.state = ok === undefined ? '' : ok ? 'ok' : 'err';
}

async function offRequest(path, opts) {
  opts = opts || {};
  const init = { method: opts.method || 'GET', headers: Object.assign({}, OFF_HEAD, opts.headers || {}) };
  if (opts.form) {
    const body = new URLSearchParams();
    Object.keys(opts.form).forEach((k) => body.append(k, String(opts.form[k])));
    init.body = body.toString();
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  try {
    const r = await fetch(OFF_BASE + path, init);
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = { raw: text.slice(0, 200) }; }
    return { via: 'browser', http: r.status, json: j };
  } catch (e) {
    const res = await adminCall({ op: 'classx', path: path, method: init.method, form: opts.form || null, headers: opts.headers || {} });
    if (res && res.ok && res.json) return { via: 'server', http: res.http, json: res.json };
    throw new Error('network problem — your browser could not reach the API and the server relay failed too (' + (res && res.error ? res.error : e.message) + ')');
  }
}

async function offLogin(email, password) {
  if (!email || !password) throw new Error('email and password are both required');
  const res = await offRequest('/post/userLogin', { method: 'POST', form: { email: email, password: password } });
  const j = res.json || {};
  const d = j.data || {};
  const token = d.token || d.access_token || '';
  if (!token) throw new Error((j.message || 'login failed') + ' (http ' + res.http + ', via ' + res.via + ')');
  const session = { token: token, userId: String(d.userid || d.user_id || d.id || ''), name: d.name || email, at: Date.now() };
  offSaveSession(session);
  return session;
}

async function offGet(path) {
  const s = offSession();
  if (!s || !s.token) throw new Error('sign in to the official site first');
  const res = await offRequest(path, { headers: { Authorization: s.token, 'User-ID': s.userId } });
  const j = res.json || {};
  if (j && j.status && Number(j.status) !== 200 && !j.data) throw new Error(j.message || 'http ' + res.http);
  if (j && j.raw) throw new Error('unexpected reply from the official site');
  return j;
}

async function offBatches() {
  const s = offSession();
  if (!s) throw new Error('pehle official login karo');
  const j = await offGet('/get/mycoursev2?userid=' + encodeURIComponent(s.userId));
  const arr = Array.isArray(j) ? j : j.data || [];
  const rows = (Array.isArray(arr) ? arr : [])
    .map((b) => ({
      id: String(b.id || b.course_id || b.batch_id || ''),
      name: String(b.title || b.name || b.course_name || b.batch_name || 'Batch'),
      cover: String(b.image || b.thumbnail || b.image_url || b.course_image || ''),
      chapters: (b.chapters || b.folders || []).length || 0,
      paid: '',
    }))
    .filter((b) => b.id);
  if (rows.length) return rows;

  /* mycoursev2 empty → read the purchases list instead */
  const pj = await offGet('/get/get_all_purchasesv2?userid=' + encodeURIComponent(s.userId));
  const prs = Array.isArray(pj) ? pj : pj.data || [];
  const seen = {};
  (Array.isArray(prs) ? prs : []).forEach((p) => {
    if (!/course/i.test(String(p.itemtype || ''))) return;
    const c = (p.coursedt || [])[0] || {};
    const id = String(c.id || p.itemid || '');
    if (!id || seen[id]) return;
    seen[id] = 1;
    const price = Number(p.price || p.amount || c.price || 0);
    rows.push({
      id: id,
      name: String(c.course_name || c.title || 'Course ' + id),
      cover: String(c.course_thumbnail || c.course_image || c.image || ''),
      chapters: 0,
      paid: price > 0 ? '₹' + price : '',
    });
  });
  return rows;
}

function offKind(key, url) {
  const k = String(key || '').toLowerCase();
  const u = String(url || '').toLowerCase();
  if (/pdf|note|document|dpp|assignment|handwritten/.test(k)) return 'pdf';
  if (/video|hls|m3u8|stream|youtube|vimeo|lecture|link/.test(k)) return 'video';
  if (/\.pdf(\?|$)/.test(u)) return 'pdf';
  if (/\.(mp4|m3u8|webm|mkv|mov)(\?|$)/.test(u) || /\/video|\/hls/.test(u)) return 'video';
  if (/pdf|note/.test(u)) return 'pdf';
  return '';
}

function offPick(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    const v = obj[keys[i]];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function offWalk(node, chapterHint, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((n) => offWalk(n, chapterHint, out));
    return;
  }
  const title = offPick(node, ['title', 'Title', 'name', 'Name', 'lecture_name', 'item_title']);
  const chapter = offPick(node, ['folder_name', 'chapter', 'subject', 'folder', 'section', 'course_name']) || chapterHint || 'General';
  const videos = [];
  const pdfs = [];
  Object.keys(node).forEach((k) => {
    const v = node[k];
    if (typeof v !== 'string' || !/^https?:\/\//i.test(v)) return;
    const kind = offKind(k, v);
    if (kind === 'video' && videos.indexOf(v) < 0) videos.push(v);
    if (kind === 'pdf' && pdfs.indexOf(v) < 0) pdfs.push(v);
  });
  if (title && (videos.length || pdfs.length)) out.push({ title: title, chapter: chapter, videos: videos, pdfs: pdfs });
  Object.keys(node).forEach((k) => {
    const v = node[k];
    if (v && typeof v === 'object') {
      const hint = /folder|chapter|section|subject/i.test(k) ? offPick(node, ['title', 'name']) || chapter : chapter;
      offWalk(v, hint, out);
    }
  });
}

function offNormalize(records) {
  const out = [];
  offWalk(records, '', out);
  const seen = {};
  return out.filter((x) => {
    const k = (x.chapter + '|' + x.title).toLowerCase();
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}


/* ---- ClassX media decryption (AES-128-CBC, cracked 10 Dec 2026) ---- */
const OFF_KEY_BYTES = new Uint8Array([54,51,56,117,100,104,51,56,50,57,49,54,50,48,49,56]); /* "638udh3829162018" */
let offKeyPromise = null;

function offKey() {
  if (!offKeyPromise) {
    offKeyPromise = crypto.subtle.importKey('raw', OFF_KEY_BYTES, { name: 'AES-CBC' }, false, ['decrypt']);
  }
  return offKeyPromise;
}

async function offDecrypt(value) {
  if (!value || typeof value !== 'string') return '';
  if (value.indexOf(':') < 0) return /^https?:\/\//i.test(value) ? value : '';
  const parts = value.split(':');
  try {
    const ct = Uint8Array.from(atob(parts[0]), (c) => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(parts[1]), (c) => c.charCodeAt(0));
    if (iv.length !== 16 || !ct.length) return '';
    const out = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv }, await offKey(), ct);
    return new TextDecoder().decode(out).replace(/[\u0000-\u001f]/g, '').trim();
  } catch (e) {
    return '';
  }
}

/* Premium ClassX links are signed and expire after a while. Before opening a PDF or a
   test we quietly pull that one row again with the student's own token and use the
   fresh signed link, so nothing looks "broken" hours later. */
async function freshFileUrl(f) {
  const cur = isUrl(f && f.u) ? f.u : '';
  if (!user || !user.token || !f || !f.i) return cur;
  const cid = String(f.c || '').replace(/[^0-9]/g, '');
  if (!cid) return cur;
  const isAppx = /appx\.co\.in|kaxa\.in|classx\.co\.in/i.test(cur);
  if (cur && !isAppx) return cur;
  try {
    for (let start = 0; start <= 90; start += 10) {
      const r = await autoOff('/get/course_class_freecontentv2?courseid=' + cid + '&start=' + start + '&folder_wise_course=1', { token: user.token, userId: user.userId });
      const arr = Array.isArray(r.json) ? r.json : ((r.json && r.json.data) || []);
      if (!arr.length) break;
      const row = arr.find((x) => String(x.id) === String(f.i));
      if (row) {
        const tries = f.k === 'pdf'
          ? [row.pdf_link, row.study_material_link, row.file_link, row.lecture_summary_url]
          : [row.download_link, row.video_player_url, row.file_link];
        for (const raw of tries) {
          const u = await offDecrypt(raw);
          if (isUrl(u) && (!f.k || f.k === 'pdf' ? /\.pdf(\?|$)/i.test(u) || f.k !== 'pdf' : true)) return u;
        }
        break;
      }
      if (arr.length < 10) break;
    }
  } catch (e) {}
  return cur;
}

/* ---- HLS playback (official batches are .m3u8) ---- */
function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (window.__hlsLoading) return window.__hlsLoading;
  window.__hlsLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
    s.onload = () => resolve(window.Hls);
    s.onerror = () => reject(new Error('hls.js load failed'));
    document.head.appendChild(s);
  });
  return window.__hlsLoading;
}

function isYouTube(url) {
  return /youtube\.com|youtu\.be/i.test(String(url || ''));
}
function youtubeId(url) {
  const s = String(url || '');
  const m = s.match(/(?:watch\?v=|embed\/|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(s) ? s : '');
}
function isHls(url) {
  return /\.m3u8(\?|$)/i.test(String(url || ''));
}

async function attachVideo(video, src) {
  if (video.__hls) { try { video.__hls.destroy(); } catch (e) {} video.__hls = null; }
  if (!isHls(src)) {
    video.src = src;
    video.play().catch(() => {});
    return 'direct';
  }
  try {
    const Hls = await loadHls();
    if (Hls && Hls.isSupported()) {
      const h = new Hls({ enableWorker: true, lowLatencyMode: false });
      video.__hls = h;
      h.loadSource(src);
      h.attachMedia(video);
      h.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
      h.on(Hls.Events.ERROR, (evt, data) => {
        if (!data || !data.fatal) return;
        const st = $('#mediaStatus');
        if (st) st.textContent = 'Stream issue — trying through the proxy…';
        h.destroy();
        video.__hls = null;
        video.src = '/api/media?u=' + encodeURIComponent(src);
        video.play().catch(() => {});
      });
      return 'hls';
    }
  } catch (e) {}
  video.src = src;
  video.play().catch(() => {});
  return 'native';
}

/* ---- official course content (paginated, folder-wise then flat) ---- */
async function offFetchContent(courseId) {
  for (const fw of ['1', '0']) {
    const out = [];
    for (let start = 0; start <= 400; start += 10) {
      const j = await offGet('/get/course_class_freecontentv2?courseid=' + encodeURIComponent(courseId) + '&start=' + start + '&folder_wise_course=' + fw);
      const arr = Array.isArray(j) ? j : j.data || [];
      if (!arr.length) break;
      out.push(...arr);
      if (arr.length < 10) break;
    }
    if (out.length) return out;
  }
  return [];
}

async function offBuildItems(records) {
  const items = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i] || {};
    const mt = String(r.material_type || '').toUpperCase();
    if (mt === 'TEST') continue;
    const vids = [];
    const hls = await offDecrypt((r.livestream_links && r.livestream_links[0] && r.livestream_links[0].path) || '');
    const primary = await offDecrypt(r.file_link);
    const dl = await offDecrypt(r.download_link);
    [primary, hls, dl].forEach((u) => { if (/^https?:\/\//i.test(u) && vids.indexOf(u) < 0) vids.push(u); });
    const pdfs = [];
    for (const raw of [r.pdf_link, r.pdf_link2]) {
      const u = await offDecrypt(raw);
      if (/^https?:\/\//i.test(u) && pdfs.indexOf(u) < 0) pdfs.push(u);
    }
    if (!vids.length && !pdfs.length) continue;
    const chapter = String(r.folder_name || r.chapter_name || r.subject_name || r.subject || 'All classes').trim() || 'All classes';
    items.push({
      id: 'of' + items.length,
      title: String(r.Title || r.title || 'Class ' + (items.length + 1)).trim(),
      chapter: chapter,
      videos: vids.slice(0, 1).map((u) => ({ u: u })),
      pdfs: pdfs.slice(0, 1).map((u) => ({ u: u })),
      tests: [],
    });
  }
  return items;
}

async function offImport(officialId, name, cover) {
  const out = $('#offOut');
  const say = (m, ok) => { if (out) { out.textContent = m; out.dataset.state = ok === undefined ? '' : ok ? 'ok' : 'err'; } };
  say('Content laa raha hoon…');
  const records = await offFetchContent(officialId);
  if (!records.length) throw new Error('is batch me content nahi mila');
  say(records.length + ' records mile — links decrypt ho rahe hain…');
  const items = await offBuildItems(records);
  if (!items.length) throw new Error('is batch me playable files nahi milin (' + records.length + ' records)');
  const chapters = [];
  items.forEach((i) => { if (chapters.indexOf(i.chapter) < 0) chapters.push(i.chapter); });
  const batch = {
    id: 'off-' + officialId,
    name: name || 'Official batch ' + officialId,
    cover: cover || '',
    chapters: chapters,
    items: items,
    officialId: officialId,
    importedAt: new Date().toISOString(),
  };
  say('Save ho raha hai — ' + items.length + ' items…');
  const res = await officialCall({ op: 'saveBatch', batch: batch });
  if (!res || !res.ok) throw new Error((res && res.error) || 'server par save nahi hua');
  return batch;
}

async function offRefreshAll(loud) {
  const st = await officialCall({ op: 'status' });
  const list = (st && st.importedBatches) || [];
  const done = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    try {
      const got = await offImport(String(b.id).replace(/^off-/, ''), b.name, b.cover || '');
      done.push(got.name);
      if (loud) offLog('Refresh ' + (i + 1) + '/' + list.length + ' · ' + got.name + ' (' + (got.items || []).length + ' items)', true);
    } catch (e) {
      if (loud) offLog('Fail: ' + b.name + ' — ' + e.message, false);
    }
  }
  try { localStorage.setItem('onyx.off.refresh', String(Date.now())); } catch (e) {}
  if (done.length) renderImported(list);
  return done;
}

function renderImported(list) {
  const box = $('#offList');
  if (!box || !list || !list.length) return;
  const existing = box.querySelectorAll('[data-import]').length;
  if (existing) return;
  box.innerHTML = '<p class="empty-note">Site par ye official batches lage hue hain:</p>' + list.map((b) => `<div class="off-row">
      <span class="off-dot">✓</span>
      <div><b>${esc(b.name)}</b><small>${esc(b.id)} · ${b.chapters || 0} chapters · ${b.items || 0} items</small></div>
      <button class="secondary" data-remove="${esc(b.id)}">Remove</button>
    </div>`).join('');
  box.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.onclick = () => {
      btn.disabled = true;
      btn.textContent = 'Removing…';
      officialCall({ op: 'removeBatch', batchId: btn.dataset.remove }).then(() => location.reload());
    };
  });
}

const ADMIN_API = '/api/admin';

function adminCall(payload) {
  return fetch(ADMIN_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ auth: state.adminToken || '' }, payload)),
  })
    .then((r) => r.json())
    .catch((e) => ({ ok: false, error: e.message }));
}

async function offResolve(f) {
  if (!f || !f.c || !f.i) return f;
  /* a direct link is already the fastest route - never wait on the resolver */
  if (isUrl(f.u)) return f;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const kill = setTimeout(() => { try { ctl && ctl.abort(); } catch (e) {} }, 1200);
  try {
    const j = await fetch(ADMIN_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'resolve', courseId: f.c, itemId: f.i, kind: f.k || '' }),
      signal: ctl ? ctl.signal : undefined,
    }).then((r) => r.json());
    if (j && j.ok && j.url) return Object.assign({}, f, { u: j.url });
  } catch (e) {}
  finally { clearTimeout(kill); }
  return f;
}

function officialCall(payload) {
  const key = ($('#syncKey') || {}).value || state.syncKey || '';
  state.syncKey = key; persist();
  return fetch('/api/official?key=' + encodeURIComponent(key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ auth: state.adminToken || '' }, payload)),
  })
    .then((r) => r.json())
    .then((j) => {
      if (payload.op === 'status' || payload.op === 'saveBatch' || payload.op === 'adminPass') return j;
      const out = $('#offOut');
      if (out) { out.textContent = JSON.stringify(j, null, 2); out.dataset.state = j.ok ? 'ok' : 'err'; }
      return j;
    })
    .catch((e) => {
      const out = $('#offOut');
      if (out) { out.textContent = 'Error: ' + e.message; out.dataset.state = 'err'; }
      return { ok: false, error: e.message };
    });
}

function renderBatches(list) {
  const box = $('#offList');
  if (!box) return;
  if (!list || !list.length) {
    box.innerHTML = '<p class="empty-note">Koi batch nahi mila.</p>';
    return;
  }
  box.innerHTML = list.map((b) => `<div class="off-row">
      ${b.cover ? `<img src="${esc(b.cover)}" alt="">` : '<span class="off-dot">▦</span>'}
      <div><b>${esc(b.name)}</b><small>ID ${esc(b.id)}${b.paid ? ' · ' + esc(b.paid) : ''}${b.chapters ? ' · ' + b.chapters + ' chapters' : ''}</small></div>
      <button class="secondary" data-import="${esc(b.id)}" data-name="${esc(b.name)}" data-cover="${esc(b.cover || '')}">Import ↗</button>
    </div>`).join('');
  box.querySelectorAll('[data-import]').forEach((btn) => {
    btn.onclick = () => {
      btn.disabled = true;
      btn.textContent = 'Importing…';
      offImport(btn.dataset.import, btn.dataset.name, btn.dataset.cover)
        .then((batch) => {
          btn.textContent = 'Added ✓';
          offLog('"' + batch.name + '" import ho gaya — ' + batch.chapters.length + ' chapters, ' + batch.items.length + ' items. Home par naya batch card aa gaya.', true);
          setTimeout(() => location.reload(), 1600);
        })
        .catch((err) => {
          btn.disabled = false;
          btn.textContent = 'Import ↗';
          offLog('Import fail: ' + err.message, false);
        });
    };
  });
}

/* ---------------- router ---------------- */

/* anonymous, first-party usage signal — powers the admin insights panel.
   Fire-and-forget: it never blocks a click and it never carries a password or token. */
const hasTracked = new Set();
function track(kind, extra) {
  try {
    const body = JSON.stringify(Object.assign({
      op: 'track', kind,
      courseId: activeCourse ? activeCourse.id : '',
      device: /Mobi|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
      session: (function () {
        let s = sessionStorage.getItem('onyx.session');
        if (!s) { s = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('onyx.session', s); }
        return s;
      })(),
    }, extra || {}));
    if (navigator.sendBeacon) { navigator.sendBeacon('/api/engine', new Blob([body], { type: 'application/json' })); return; }
    fetch('/api/engine', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch (e) {}
}
function trackOnce(key, kind, extra) {
  if (hasTracked.has(key)) return;
  hasTracked.add(key);
  track(kind, extra);
}

function navigate() {
  const a = location.hash.slice(1).split('/');
  page = ['dashboard', 'batches', 'course', 'notes', 'tests', 'saved', 'search', 'new', 'admin', 'site'].includes(a[0]) ? a[0] : 'dashboard';
  activeCourse = course(a[1]);
  try { chapter = decodeURIComponent(a[2] || ''); } catch (e) { chapter = ''; }
  if (chapter && !(activeCourse && activeCourse.chapters.some((ch) => ch === chapter || ch.startsWith(chapter + ' / ')))) chapter = '';
  kind = Object.keys(labels).includes(a[3]) && activeCourse && activeCourse.chapters.includes(chapter) ? a[3] : '';
  const qs = a[0] === 'search' ? decodeURIComponent(a.slice(1).join('/') || '') : '';
  if (a[0] === 'search') query = qs;
  else if (page !== 'course') query = '';
  limit = 36;
  render();
  window.scrollTo(0, 0);
  track('view', { label: (page + (activeCourse ? ':' + activeCourse.id : '')).slice(0, 80) });
}

/* ---------------- player ---------------- */
function closePlayer() {
  cleanup();
  cleanup = () => {};
  const dlg = $('#player');
  if (dlg && dlg.open) dlg.close();
  const pc = $('#playerContent');
  if (pc) pc.replaceChildren();
}

function playerShell(x, bodyHtml, statusText, toolsHtml, extraHtml) {
  return `<div class="player-head">
      <div><small>${esc(cname(course(x.subject)).toUpperCase())} / ${esc(x.chapter.toUpperCase())}</small><h2>${esc(x.title)}</h2></div>
      <button id="closePlayer" aria-label="Close lesson">✕</button>
    </div>
    <div class="player-media" id="playerMedia">${bodyHtml}</div>
    <div class="player-status" id="mediaStatus" role="status">${statusText}</div>
    <div class="player-tools" id="playerTools">${toolsHtml}</div>
    ${extraHtml || ''}`;
}

async function openPlayer(uid, k = 'videos', index = 0) {
  const x = map[uid];
  if (!x) return;
  trackOnce(uid + ':' + k, k === 'pdfs' ? 'pdf' : k === 'tests' ? 'share' : 'video', { itemId: uid });
  if (!x[k] || !x[k].length) k = x.videos.length ? 'videos' : x.pdfs.length ? 'pdfs' : 'tests';
  let f = x[k][index] || x[k][0];
  if (!f) return;
  if (k === 'videos' && !isHls(f.u)) {
    const stream = (x.videos || []).find((v) => isHls(v.u));
    if (stream) f = stream;
  }
  if (f.c && f.i) f = await offResolve(f);
  const pdfLike = (u) => /\.pdf(\?|$)/i.test(String(u || ''));
  if (k === 'videos' && pdfLike(f.u)) {
    k = 'pdfs';
    if (x.pdfs && x.pdfs.length) f = x.pdfs[0].c && x.pdfs[0].i ? await offResolve(x.pdfs[0]) : x.pdfs[0];
  }
  if (k === 'pdfs' && !pdfLike(f.u) && x.pdfs && x.pdfs.length) {
    const alt = x.pdfs.find((q) => pdfLike(q.u)) || x.pdfs[0];
    f = alt.c && alt.i ? await offResolve(alt) : alt;
  }
  if ((k === 'pdfs' || k === 'tests') && f.u) {
    const fresh = await freshFileUrl(f);
    if (fresh && fresh !== f.u) f = Object.assign({}, f, { u: fresh });
  }
  cleanup();
  const related = `<div class="player-related"><h3>Everything for this lesson</h3>${actions(x)}<label class="note-label" for="personalNote">Personal notes · saved only in this browser</label><textarea id="personalNote" placeholder="Write a quick note…">${esc(state.notes[x.uid] || '')}</textarea></div>`;
  const dlg = $('#player');

  if (k === 'videos' && isYouTube(f.u)) {
    const yid = youtubeId(f.u);
    $('#playerContent').innerHTML = playerShell(x,
      `<div class="yt-wrap"><iframe id="lectureYt" src="https://www.youtube-nocookie.com/embed/${esc(yid)}?rel=0&modestbranding=1&playsinline=1&autoplay=1" title="${esc(x.title)}" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`,
      'Playing · official lecture stream',
      `<a class="download-link" href="https://www.youtube.com/watch?v=${esc(yid)}" target="_blank" rel="noopener">↗ Open on YouTube</a><a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Help ↗</a>`,
      related);
    if (!dlg.open) dlg.showModal();
    $('#closePlayer').onclick = closePlayer;
    $('#personalNote').oninput = (e) => { state.notes[x.uid] = e.target.value; persist(); };
    cleanup = () => {};
    return;
  }

  if (k === 'videos') {
    $('#playerContent').innerHTML = playerShell(x,
      '<video id="lectureVideo" controls playsinline preload="auto"></video>',
      'Connecting to the lecture…',
      `<a class="download-link" href="${esc(fileUrl(f))}" download target="_blank" rel="noopener">↓ Download video</a><button id="retryVideo">↻ Retry</button><a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Help ↗</a>`,
      related);
    if (!dlg.open) dlg.showModal();
    $('#closePlayer').onclick = closePlayer;
    $('#personalNote').oninput = (e) => { state.notes[x.uid] = e.target.value; persist(); };
    const video = $('#lectureVideo');
    const status = (s) => { const n = $('#mediaStatus'); if (n) n.textContent = s; };
    const startAt = state.positions[uid] || 0;
    const srcUrl = fileUrl(f);
    attachVideo(video, srcUrl);
    video.onloadedmetadata = () => {
      if (startAt && startAt < video.duration - 5) video.currentTime = startAt;
    };
    video.onplaying = () => status(isHls(srcUrl) ? 'Playing · live stream (HLS)' : 'Playing · original server');
    video.onwaiting = () => { if (video.currentTime > 0) status('Buffering the next part of this lecture…'); };
    video.onerror = () => {
      if (!video.__triedBackup) {
        video.__triedBackup = true;
        status('Stream issue — trying the direct file…');
        const fallback = async () => {
          if (f.c && f.i) {
            try {
              const j = await fetch(ADMIN_API, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ op: 'resolve', courseId: f.c, itemId: f.i, kind: 'video-mp4' }),
              }).then((r) => r.json());
              if (j && j.ok && j.url && j.url !== srcUrl) return j.url;
            } catch (e) {}
          }
          return (x.videos || []).map((q) => fileUrl(q)).find((u) => /\.mp4(\?|$)/i.test(u) && u !== srcUrl) || '';
        };
        fallback().then((u) => {
          if (u) attachVideo(video, u);
          else status('Could not start this video. Try Retry, or use Download.');
        });
        return;
      }
      status('Could not start this video. Tap Retry, or use Download.');
    };
    const save = () => { if (video.currentTime) { state.positions[uid] = video.currentTime; persist(); } };
    video.ontimeupdate = () => { if (Date.now() - (save.t || 0) > 4000) { save.t = Date.now(); save(); } };
    $('#retryVideo').onclick = () => { const t = video.currentTime || 0; attachVideo(video, srcUrl); video.currentTime = t; };
    cleanup = () => { save(); video.pause(); video.removeAttribute('src'); video.load(); };
    return;
  }

  if (k === 'tests' && isUrl(f.u)) {
    $('#playerContent').innerHTML = playerShell(x,
      `<div class="pdf-host"><iframe id="resourceFrame" title="${esc(x.title)}" src="${esc(proxyUrl(f))}" allow="fullscreen"></iframe></div>`,
      'Official test',
      `<a class="download-link" href="${esc(fileUrl(f))}" target="_blank" rel="noopener">↗ Open original test</a><a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Help ↗</a>`,
      related);
    if (!dlg.open) dlg.showModal();
    $('#closePlayer').onclick = closePlayer;
    return;
  }

  if (k === 'tests') {
    $('#playerContent').innerHTML = playerShell(x,
      '<div class="quiz-host" id="quizHost"><div class="loader"><span class="spinner"></span><p>Building your test…</p></div></div>',
      'Loading questions…',
      `<a class="download-link" href="${esc(LIVE + f.i)}" download target="_blank" rel="noopener">↓ Original test file</a><a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Help ↗</a>`,
      related);
    if (!dlg.open) dlg.showModal();
    $('#closePlayer').onclick = closePlayer;
    $('#personalNote').oninput = (e) => { state.notes[x.uid] = e.target.value; persist(); };
    try {
      const res = await fetch('/api/media?quiz=' + encodeURIComponent(f.i));
      if (!res.ok) throw new Error('test ' + res.status);
      const quiz = await res.json();
      const qs = (quiz.questions || []).filter((q) => (q.options || []).length);
      if (!qs.length) throw new Error('no questions');
      const st = $('#mediaStatus');
      if (st) st.textContent = qs.length + ' questions · your pace';
      runQuiz($('#quizHost'), qs, quiz.title || x.title);
    } catch (e) {
      const host = $('#quizHost');
      if (host) host.innerHTML = `<div class="empty"><h3>Test not available</h3><p>${esc(e.message)}. Use the original test file button above.</p></div>`;
    }
    return;
  }

  /* pdf */
  $('#playerContent').innerHTML = playerShell(x,
    '<div class="pdf-host" id="pdfHost"><div class="loader"><span class="spinner"></span><p id="pdfMsg">Connecting to your notes…</p><div class="pdf-progress"><i id="pdfBar"></i></div></div></div>',
    'Opening PDF…',
    `<a class="download-link" id="pdfDl" href="${esc(fileUrl(f))}" download target="_blank" rel="noopener">↓ Download PDF</a><button id="retryPdf">↻ Retry</button><a class="secondary" id="pdfProxy" href="#">☁ Try via server</a><a class="secondary" id="pdfFull" href="#" target="_blank">↗ Open full page</a><a class="secondary" href="${esc(support)}" target="_blank" rel="noopener">Help ↗</a>`,
    related);
  if (!dlg.open) dlg.showModal();
  $('#closePlayer').onclick = closePlayer;
  $('#personalNote').oninput = (e) => { state.notes[x.uid] = e.target.value; persist(); };

  let blobMode = false;
  const load = async () => {
    const host = $('#pdfHost');
    if (!host) return;
    if (!blobMode) {
      // signed appx files only answer with an official-site referer, which a browser
      // will not send cross-origin - those always go through our own /api/media
      const signed = /appx\.co\.in|kaxa\.in|classx\.co\.in/i.test(String(fileUrl(f)));
      const direct = signed ? proxyUrl(f) : fileUrl(f);
      const pr = !signed && f.c && f.i ? await engine({ op: 'probe', url: direct }) : { ok: true, alive: true };
      if (pr && pr.ok && pr.alive === false) {
        const off = 'https://www.parmaracademy.in/courses/' + esc(String(f.c || ''));
        host.innerHTML = `<div class="empty" style="padding:26px 18px">
          <h3>Official PDF link is down</h3>
          <p>Parmar Academy ka file server is file ke liye <b>404</b> de raha hai (<i>Google-Edge-Cache: not found</i>). Link fresh hai, file unke server par hi nahi mil rahi.</p>
          <p style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">
            <a class="primary" href="${off}" target="_blank" rel="noopener">↗ Official site par kholo</a>
            <a class="secondary" href="${esc(direct)}" target="_blank" rel="noopener">Try direct link</a>
          </p></div>`;
        const s0 = $('#mediaStatus');
        if (s0) s0.textContent = 'Official PDF is not available right now';
        cleanup = () => {};
        return;
      }
      host.innerHTML = `<iframe id="resourceFrame" title="${esc(x.title)}" src="${esc(direct)}#toolbar=1&view=FitH" allow="fullscreen"></iframe>`;
      const st = $('#mediaStatus');
      if (st) st.textContent = 'Opening your notes…';
      const full = $('#pdfFull');
      if (full) full.href = direct;
      const dl = $('#pdfDl');
      if (dl) dl.href = direct;
      const proxyBtn = $('#pdfProxy');
      if (proxyBtn) proxyBtn.onclick = (e) => {
        e.preventDefault();
        host.innerHTML = `<iframe id="resourceFrame" title="${esc(x.title)}" src="${esc(proxyUrl(f))}#toolbar=1&view=FitH" allow="fullscreen"></iframe>`;
        if (full) full.href = proxyUrl(f);
        if (st) st.textContent = 'Trying our server copy…';
      };
      cleanup = () => {};
      return;
    }
    // fallback: pull the whole file and show it as a local blob
    host.innerHTML = '<div class="loader"><span class="spinner"></span><p id="pdfMsg">Loading notes…</p><div class="pdf-progress"><i id="pdfBar"></i></div></div>';
    try {
      const res = await fetch('/api/media?id=' + encodeURIComponent(f.i));
      if (!res.ok) throw new Error('server ' + res.status);
      const total = Number(res.headers.get('content-length') || 0);
      let blob;
      const b2 = $('#pdfBar');
      const m2 = $('#pdfMsg');
      if (res.body && total) {
        const reader = res.body.getReader();
        const parts = [];
        let got = 0;
        for (;;) {
          const step = await reader.read();
          if (step.done) break;
          parts.push(step.value);
          got += step.value.length;
          const p = Math.round((got / total) * 100);
          if (b2) b2.style.width = p + '%';
          if (m2) m2.textContent = 'Loading notes… ' + p + '% of ' + bytes(total);
        }
        blob = new Blob(parts, { type: 'application/pdf' });
      } else {
        blob = new Blob([await res.arrayBuffer()], { type: 'application/pdf' });
      }
      const url = URL.createObjectURL(blob);
      host.innerHTML = `<iframe id="resourceFrame" title="${esc(x.title)}" src="${url}" allow="fullscreen"></iframe>`;
      const dlBtn = $('#pdfDl');
      if (dlBtn) { dlBtn.href = url; dlBtn.setAttribute('download', (x.title || 'notes') + '.pdf'); }
      const full = $('#pdfFull');
      if (full) full.href = url;
      const st = $('#mediaStatus');
      if (st) st.textContent = 'Ready · PDF reader (' + bytes(blob.size) + ')';
      cleanup = () => { URL.revokeObjectURL(url); };
    } catch (e) {
      host.innerHTML = `<div class="empty"><h3>PDF not loaded</h3><p>${esc(e.message)}. Tap Retry or download the file.</p></div>`;
      const st = $('#mediaStatus');
      if (st) st.textContent = 'PDF could not load.';
    }
  };
  $('#retryPdf').onclick = () => { blobMode = true; load(); };
  const origClose = closePlayer;
  cleanup = () => {};
  load();
  $('#closePlayer').onclick = () => { try { cleanup(); } catch (e) {} origClose(); };
}

/* ---------------- quiz runner ---------------- */
function runQuiz(host, qs, title) {
  const answers = {};
  let at = 0;
  const started = Date.now();
  const timer = setInterval(() => {
    const t = Math.floor((Date.now() - started) / 1000);
    const el = host.querySelector('#qzTimer');
    if (el) el.textContent = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }, 1000);

  function paint() {
    const q = qs[at];
    const picked = answers[at] || [];
    host.innerHTML = `
      <div class="qz-wrap">
        <div class="qz-top">
          <span class="count">Q${at + 1} / ${qs.length}</span>
          <div class="qz-bar"><i style="width:${Math.round(((at + 1) / qs.length) * 100)}%"></i></div>
          <span class="qz-timer" id="qzTimer">00:00</span>
        </div>
        <div class="qz-card">
          <div class="qz-meta">
            <span>${esc(q.section || 'Section')}</span>
            <span>+${q.marks || 1}${q.negative ? ' / -' + q.negative : ''}</span>
            ${(q.correct || []).length > 1 ? '<span>Multiple correct</span>' : ''}
          </div>
          <div class="qz-text">${q.html || ''}</div>
          ${(q.options || []).map((o, i) => `<button class="qz-opt${picked.indexOf(i) >= 0 ? ' sel' : ''}" data-i="${i}"><span class="qz-k">${String.fromCharCode(65 + i)}</span><span>${o}</span></button>`).join('')}
        </div>
        <div class="qz-foot">
          <button class="secondary" id="qzPrev" ${at === 0 ? 'disabled' : ''}>← Back</button>
          <button class="primary" id="qzNext">${at === qs.length - 1 ? 'Submit test ↗' : 'Next →'}</button>
        </div>
      </div>`;
    host.querySelectorAll('.qz-opt').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.i);
        const multi = (q.correct || []).length > 1;
        let cur = answers[at] || [];
        if (multi) cur = cur.indexOf(i) >= 0 ? cur.filter((v) => v !== i) : cur.concat([i]);
        else cur = [i];
        answers[at] = cur;
        paint();
      };
    });
    host.querySelector('#qzPrev').onclick = () => { if (at > 0) { at--; paint(); } };
    host.querySelector('#qzNext').onclick = () => {
      if (at < qs.length - 1) { at++; paint(); } else submit();
    };
    if (window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise([host]).catch(() => {});
  }

  function submit() {
    clearInterval(timer);
    let score = 0;
    let totalMarks = 0;
    let correct = 0;
    qs.forEach((q, i) => {
      const marks = Number(q.marks || 1);
      totalMarks += marks;
      const want = (q.correct || []).slice().sort().join(',');
      const got = (answers[i] || []).slice().sort().join(',');
      if (want && want === got) { score += marks; correct++; }
      else if (q.negative && (answers[i] || []).length) score -= Number(q.negative);
    });
    score = Math.max(0, Math.round(score * 100) / 100);
    const percent = totalMarks ? Math.round((score / totalMarks) * 100) : 0;
    const ts = Math.floor((Date.now() - started) / 1000);
    const st = $('#mediaStatus');
    if (st) st.textContent = 'Score ' + score + ' / ' + totalMarks + ' · ' + percent + '%';
    host.innerHTML = `
      <div class="qz-wrap">
        <div class="qz-card qz-result">
          <div class="qz-score">${score}<small> / ${totalMarks}</small></div>
          <p>${correct} of ${qs.length} correct · ${percent}% · ${Math.floor(ts / 60)}m ${ts % 60}s</p>
          <div class="qz-bar big"><i style="width:${percent}%"></i></div>
        </div>
        <div class="section-head"><h2>Review</h2><span>${qs.length} questions</span></div>
        <div class="qz-review">
          ${qs.map((q, i) => {
            const mine = answers[i] || [];
            const want = q.correct || [];
            const verdict = mine.length ? (want.slice().sort().join(',') === mine.slice().sort().join(',') ? 'Correct' : 'Wrong') : 'Skipped';
            return `<div class="qz-card">
              <div class="qz-meta"><span>Q${i + 1}</span><span>${verdict}</span></div>
              <div class="qz-text">${q.html || ''}</div>
              ${(q.options || []).map((o, k) => {
                const cls = want.indexOf(k) >= 0 ? ' ok' : (mine.indexOf(k) >= 0 ? ' bad' : '');
                return `<div class="qz-opt${cls}"><span class="qz-k">${String.fromCharCode(65 + k)}</span><span>${o}</span></div>`;
              }).join('')}
              ${q.explanation ? `<div class="qz-expl">${q.explanation}</div>` : ''}
            </div>`;
          }).join('')}
        </div>
        <div class="qz-foot"><button class="secondary" id="qzAgain">↻ Try again</button><button class="primary" id="qzDone">Done ✕</button></div>
      </div>`;
    host.querySelector('#qzAgain').onclick = () => { closePlayer(); openPlayer(curUid, 'tests', curIndex); };
    host.querySelector('#qzDone').onclick = closePlayer;
    if (window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise([host]).catch(() => {});
  }

  paint();
}

let curUid = '';
let curIndex = 0;

/* ---------------- gate ---------------- */
function gateDone() {
  return !!(state.gate && (state.gate.skip || state.gate.both));
}
function gateUI() {
  const gate = $('#joinGate');
  if (!gate) return;
  if (gateDone()) return;
  if (!gate.open) gate.showModal();
  const one = $('#joinOne');
  const two = $('#joinTwo');
  const unlock = $('#unlock');
  const count = $('#gateCount');
  const prog = $('#gateProgress');
  const note = $('#gateNote');
  const skip = $('#gateSkip');
  const opened = { one: false, two: false };
  const paint = () => {
    const n = (opened.one ? 1 : 0) + (opened.two ? 1 : 0);
    if (count) count.textContent = n + ' / 2 opened';
    if (prog) prog.style.width = (n / 2) * 100 + '%';
    if (one) one.classList.toggle('done', opened.one);
    if (two) two.classList.toggle('done', opened.two);
    if (unlock) unlock.disabled = n < 2;
    if (note) note.textContent = n < 2 ? 'Start with channel 1. Both links must be opened.' : 'Both opened. You can enter now.';
  };
  if (one) one.onclick = () => { opened.one = true; paint(); };
  if (two) two.onclick = () => { opened.two = true; paint(); };
  if (unlock) unlock.onclick = () => {
    state.gate.both = 1; persist();
    try { gate.close(); } catch (e) {}
  };
  if (skip) skip.onclick = () => {
    state.gate.skip = 1; persist();
    try { gate.close(); } catch (e) {}
  };
  paint();
}

/* ---------------- boot ---------------- */
function bindChrome() {
  const menu = $('#menu');
  const shade = $('#shade');
  const side = $('#sidebar');
  if (menu && side) menu.onclick = () => { side.classList.add('open'); if (shade) shade.hidden = false; };
  if (shade) shade.onclick = () => { side.classList.remove('open'); shade.hidden = true; };
  const form = $('#searchForm');
  const input = $('#globalSearch');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const q = (input && input.value || '').trim();
      location.hash = '#search/' + encodeURIComponent(q);
    };
  }
  const player = $('#player');
  if (player) {
    player.addEventListener('cancel', (e) => { e.preventDefault(); closePlayer(); });
    player.addEventListener('click', (e) => {
      if (e.target === player) {
        const r = player.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closePlayer();
      }
    });
  }
  window.addEventListener('hashchange', navigate);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('#player') && $('#player').open) closePlayer();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]');
    if (b) {
      curUid = b.dataset.open;
      curIndex = Number(b.dataset.index || 0);
    }
  }, true);
}

/* ---------------- remote controls (admin console -> website) ---------------- */
async function loadSettings() {
  try {
    const j = await engine({ op: 'getSettings' });
    if (j && j.ok && j.settings) SITE = j.settings;
  } catch (e) {}
  return SITE;
}
function feat(k) {
  return !(SITE && SITE.features && SITE.features[k] === false);
}
function showMaintenance() {
  const m = (SITE && SITE.maintenance) || {};
  const box = document.getElementById('app');
  if (!box) return;
  box.innerHTML = `<div style="min-height:100dvh;display:grid;place-items:center;padding:28px;text-align:center">
    <div style="max-width:520px">
      <div style="font-size:12px;letter-spacing:.18em;color:#8fb3a8;margin-bottom:10px">ASCEND ONYX &middot; MAINTENANCE</div>
      <h1 style="margin:0 0 12px;font-size:30px">${esc(m.title || 'Thodi der ka break.')}</h1>
      <p style="margin:0 0 20px;color:#9fb0c9">${esc(m.text || '')}</p>
      <button class="primary" onclick="location.reload()">Refresh karne ki koshish karo</button>
      <p style="margin-top:18px;font-size:12px;color:#6b7c95"><a href="/admin">Owner login</a></p>
    </div></div>`;
}
function applySettings() {
  if (!SITE) return;
  const b = SITE.banner || {};
  if (b.on && b.text) {
    const bar = document.createElement('div');
    bar.id = 'siteBanner';
    bar.setAttribute('style', 'position:fixed;left:0;right:0;top:0;z-index:9000;background:linear-gradient(90deg,#0f2a3a,#123b2e);border-bottom:1px solid #1d4a44;color:#d7f5ea;font-size:13px;padding:9px 16px;text-align:center');
    bar.innerHTML = b.link ? `<a href="${esc(b.link)}" target="_blank" rel="noopener" style="color:#96eed6">${esc(b.text)} ↗</a>` : esc(b.text);
    document.body.appendChild(bar);
    document.body.style.paddingTop = '38px';
  }
  const g = SITE.joinGate || {};
  if (g.on === false) { state.gate = state.gate || {}; state.gate.both = 1; persist(); }
  const one = $('#joinOne');
  const two = $('#joinTwo');
  if (one && g.link1) one.href = g.link1;
  if (two && g.link2) two.href = g.link2;
  if (one && g.label1) { const n = one.querySelector('b'); if (n) n.textContent = g.label1; }
  if (two && g.label2) { const n = two.querySelector('b'); if (n) n.textContent = g.label2; }
  const handle = (SITE.links && SITE.links.supportHandle) || '';
  if (handle) {
    support = 'https://t.me/' + handle;
    document.querySelectorAll('[data-support]').forEach((n) => { n.href = support; });
  }
  const navMap = { notes: 'notes', tests: 'tests', saved: 'saved', newPage: 'new' };
  Object.keys(navMap).forEach((k) => {
    const n = document.querySelector('[data-nav="' + navMap[k] + '"]');
    if (n) n.hidden = !feat(k);
  });
  const searchForm = $('#searchForm');
  if (searchForm) searchForm.hidden = !feat('search');
  const help = document.querySelector('.help-link');
  if (help) help.href = support;
}

async function boot() {
  loadStore();
  bindChrome();
  try { await loadCopy(); } catch (e) {}
  try { await loadSettings(); } catch (e) {}
  if (SITE && SITE.maintenance && SITE.maintenance.on === true) { showMaintenance(); return; }
  try {
    const res = await fetch('/api/data');
    if (!res.ok) throw new Error('catalog ' + res.status);
    const data = await res.json();
    const hidden = (SITE && SITE.batches && Array.isArray(SITE.batches.hidden)) ? SITE.batches.hidden : [];
    if (hidden.length && Array.isArray(data.courses)) {
      data.courses = data.courses.filter((c) => hidden.indexOf(String(c.id)) < 0);
    }
    prepare(data);
    const boot = $('#bootLine');
    if (boot) boot.remove();
    applySettings();
    navigate();
    gateUI();
    drawAccount();
    const needLogin = !(SITE && SITE.login && SITE.login.required === false);
    if (needLogin && !user) openUserGate();
    else if (user && feat('autosync') && Date.now() - Number(user.syncedAt || 0) > 6 * 3600 * 1000) autoSync(false);
  } catch (e) {
    const main = $('#main');
    if (main) main.innerHTML = `<div class="empty"><h3>Content could not load</h3><p>${esc(e.message)} — please refresh.</p><p><button class="primary" onclick="location.reload()">Try again</button></p></div>`;
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

/* once a day, quietly refresh imported official batches from the device session */
setTimeout(() => {
  try {
    if (!offSession()) return;
    const last = Number(localStorage.getItem('onyx.off.refresh') || 0);
    if (last && Date.now() - last < 86400000) return;
    offRefreshAll(false).catch(() => {});
  } catch (e) {}
}, 9000);


/* ================= editable site copy ================= */
const COPY_GROUPS = [
  { title: 'Brand & shell', keys: [['brand', 'Brand name'], ['brandSub', 'Brand sub-line'], ['topLabel', 'Top bar text'], ['searchPlaceholder', 'Search box placeholder'], ['helpLink', 'Top bar help link']] },
  { title: 'Sidebar navigation', keys: [['navTitle', 'Section label'], ['navHome', 'Home'], ['navNew', 'New classes'], ['navBatches', 'My batches'], ['navNotes', 'PDF library'], ['navTests', 'Quizzes & tests'], ['navSaved', 'Saved lessons'], ['quickTitle', 'Second section label']] },
  { title: 'Home hero', keys: [['heroEyebrow', 'Eyebrow'], ['heroTitle', 'Big headline'], ['heroText', 'Sub text'], ['heroBtn', 'Button text']] },
  { title: 'Page headings', keys: [['batchTitle', 'Batches page title'], ['batchSub', 'Batches page sub'], ['newTitle', 'New classes title'], ['newSub', 'New classes sub'], ['notesTitle', 'PDF library title'], ['testsTitle', 'Quizzes title'], ['savedTitle', 'Saved title'], ['searchTitle', 'Search title'], ['libSub', 'Library sub text'], ['testsSub', 'Quizzes sub text'], ['libSearchLabel', 'Library search label'], ['libSearchPlaceholder', 'Library search placeholder']] },
  { title: 'Login screen', keys: [['gateTitle', 'Login title'], ['gateSub', 'Login sub text'], ['gateBtn', 'Login button'], ['gateSkip', 'Skip link'], ['gateNote', 'Login note'], ['syncChecking', 'Sync toast'], ['accountSignIn', 'Account: sign in'], ['accountSignOut', 'Account: sign out']] },
  { title: 'Support & footer', keys: [['supportTitle', 'Support eyebrow'], ['supportHead', 'Support heading'], ['supportText', 'Support text'], ['supportBtn', 'Support button'], ['devTitle', 'Designer label'], ['devName', 'Designer name'], ['devHandle', 'Designer handle'], ['footerBy', 'Footer prefix'], ['footerHelp', 'Footer help label'], ['adminLink', 'Admin link text']] },
];

async function loadCopy() {
  try {
    const r = await fetch('/api/engine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'getSite' }),
    }).then((x) => x.json());
    if (r && r.ok && r.copy && typeof r.copy === 'object') COPY = Object.assign({}, COPY_DEFAULT, r.copy);
  } catch (e) {}
  applyCopy();
}

function applyCopy() {
  const brand = document.querySelector('.brand > span:last-child');
  if (brand) brand.innerHTML = esc(txt('brand')) + '<small>' + esc(txt('brandSub')) + '</small>';
  const labels = document.querySelectorAll('.nav-label');
  if (labels[0]) labels[0].textContent = txt('navTitle');
  if (labels[1]) labels[1].textContent = txt('quickTitle');
  const navMap = { dashboard: 'navHome', new: 'navNew', batches: 'navBatches', notes: 'navNotes', tests: 'navTests', saved: 'navSaved' };
  document.querySelectorAll('nav a[data-nav]').forEach((a) => {
    const sp = a.querySelector('span');
    const key = navMap[a.dataset.nav];
    if (sp && key) sp.textContent = txt(key);
  });
  document.querySelectorAll('.batch-nav a').forEach((a) => {
    const m = /^#course\/([^/]+)/.exec(a.getAttribute('href') || '');
    const sp = a.querySelector('span');
    const c = m ? course(m[1]) : null;
    if (sp && c) sp.textContent = c.name;
  });
  const sup = document.querySelector('.side-support');
  if (sup) {
    sup.innerHTML = '<span class="live-dot"></span> ' + esc(txt('supportTitle')) + '<h3>' + esc(txt('supportHead')) + '</h3><p>' + esc(txt('supportText')) + '</p><a href="' + esc(support || 'https://t.me/StudyOnyx') + '" target="_blank" rel="noopener">' + esc(txt('supportBtn')) + '</a>';
  }
  const dev = document.querySelector('.developer');
  if (dev) {
    dev.innerHTML = '<small>' + esc(txt('devTitle')) + '</small><b>' + esc(txt('devName')) + '</b><a href="' + esc(support || 'https://t.me/StudyOnyx') + '" target="_blank" rel="noopener">' + esc(txt('devHandle')) + '</a>';
  }
  const top = document.querySelector('.top-label');
  if (top) top.textContent = txt('topLabel');
  const search = $('#globalSearch');
  if (search) search.placeholder = txt('searchPlaceholder');
  const help = document.querySelector('.help-link');
  if (help) help.textContent = txt('helpLink');
  const foot = document.querySelector('footer');
  if (foot) {
    foot.innerHTML = esc(txt('footerBy')) + ' <b>' + esc(txt('devName')) + '</b><span>' + esc(txt('footerHelp')) + ' <a href="' + esc(support || 'https://t.me/StudyOnyx') + '" target="_blank" rel="noopener">' + esc(txt('devHandle')) + ' ↗</a> · <a href="/admin">' + esc(txt('adminLink')) + '</a></span>';
  }
}

function bindSiteEditor() {
  const form = $('#siteForm');
  if (!form) return;
  const filter = $('#siteFilter');
  if (filter) {
    filter.oninput = () => {
      const q = filter.value.trim().toLowerCase();
      document.querySelectorAll('#main [data-row]').forEach((row) => {
        const hit = !q || row.dataset.row.toLowerCase().indexOf(q) >= 0 || (row.querySelector('input,textarea') || {}).value && row.textContent.toLowerCase().indexOf(q) >= 0;
        row.hidden = !hit;
      });
    };
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const out = $('#siteOut');
    if (out) { out.textContent = 'Saving…'; out.dataset.state = ''; }
    const copy = Object.assign({}, COPY);
    document.querySelectorAll('#main [data-key]').forEach((inp) => {
      const k = inp.dataset.key;
      const v = String(inp.value || '').trim();
      if (v && v !== COPY_DEFAULT[k]) copy[k] = v;
      else delete copy[k];
    });
    const r = await fetch('/api/engine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'saveSite', auth: state.adminToken || '', copy: copy }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: 'network' }));
    if (r && r.ok) {
      COPY = Object.assign({}, COPY_DEFAULT, copy);
      applyCopy();
      render();
      if ($('#siteOut')) { $('#siteOut').textContent = 'Saved · ' + (r.keys || 0) + ' fields live on the site.'; $('#siteOut').dataset.state = 'ok'; }
      toast('Site words updated');
    } else if (out) {
      out.textContent = 'Error: ' + ((r && r.error) || 'could not save');
      out.dataset.state = 'err';
    }
  };
  const reset = $('#siteReset');
  if (reset) {
    reset.onclick = () => {
      document.querySelectorAll('#main [data-key]').forEach((inp) => { inp.value = COPY_DEFAULT[inp.dataset.key] || ''; });
    };
  }
}

function siteEditor() {
  if (adminLocked()) return adminLockCard();
  const rows = COPY_GROUPS.map((g) => `
    <div class="sync-form" style="margin-bottom:14px">
      <h2 style="margin:0 0 4px;font-size:16px">${esc(g.title)}</h2>
      <div class="sync-grid">
        ${g.keys.map(([k, label]) => {
          const long = String(COPY_DEFAULT[k] || '').length > 42;
          const key = esc(k);
          const val = esc(COPY[k] === undefined ? COPY_DEFAULT[k] : COPY[k]);
          return `<label data-row="${esc(k + ' ' + label)}">${esc(label)}<small style="opacity:.6"> · ${key}</small>
            ${long
              ? `<textarea data-key="${key}" rows="2">${val}</textarea>`
              : `<input data-key="${key}" value="${val}">`}
          </label>`;
        }).join('')}
      </div>
    </div>`).join('');
  return `${heading('Site words.', 'Har heading, label, button aur footer line yahin se badlo — save karte hi site par live.')}
  ${adminBar()}
  <form id="siteForm" class="sync-form">
    <div class="sync-actions" style="justify-content:space-between;align-items:center">
      <input id="siteFilter" placeholder="Search any word…" style="max-width:320px">
      <span style="display:flex;gap:8px"><button class="secondary" type="button" id="siteReset">Reset to defaults</button><button class="primary" type="submit">Save to site</button></span>
    </div>
    <output id="siteOut" class="sync-out"></output>
  </form>
  ${rows}
  <p class="empty-note">Tip: hero and page headings can also be overridden from the catalog settings; whatever you save here wins.</p>`;
}

/* ================= student login + auto sync ================= */
function saveUser(u) {
  user = u;
  try {
    if (u) localStorage.setItem(USER_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_KEY);
  } catch (e) {}
  drawAccount();
}

function drawAccount() {
  let box = $('#sideAccount');
  if (!box) {
    const side = $('#sidebar');
    if (!side) return;
    box = document.createElement('div');
    box.id = 'sideAccount';
    box.className = 'side-support';
    box.style.marginTop = '12px';
    side.insertBefore(box, side.querySelector('.developer'));
  }
  if (user && user.token) {
    box.innerHTML = `<span class="live-dot"></span> SIGNED IN<h3>${esc(user.name || user.email || 'Student')}</h3><p>${esc(user.email || '')}</p><a href="#" id="accSync">↻ Sync my batches now</a><a href="#" id="accOut" style="margin-top:6px">${esc(txt('accountSignOut'))}</a>`;
    const s1 = $('#accSync');
    if (s1) s1.onclick = (e) => { e.preventDefault(); autoSync(true); };
  } else {
    box.innerHTML = `<span class="live-dot"></span> NOT SIGNED IN<h3>Own your batches?</h3><p>Sign in with your Parmar ID to load your batches.</p><a href="#" id="accIn">${esc(txt('accountSignIn'))} ↗</a>`;
    const s2 = $('#accIn');
    if (s2) s2.onclick = (e) => { e.preventDefault(); openUserGate(); };
  }
  const out = $('#accOut');
  if (out) out.onclick = (e) => { e.preventDefault(); saveUser(null); toast('Signed out'); };
}

function openUserGate() {
  const old = $('#userGate');
  if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'userGate';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:9999;background:rgba(8,13,22,.94);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto');
  box.innerHTML = `<div style="width:100%;max-width:440px;background:#111a28;border:1px solid #22314a;border-radius:20px;padding:22px;color:#e6eefc;font-family:inherit">
    <div style="font-size:12px;letter-spacing:.14em;color:#8fb3a8;margin-bottom:8px">ASCEND ONYX · SIGN IN</div>
    <h2 style="margin:0 0 6px;font-size:22px">${esc(txt('gateTitle'))}</h2>
    <p style="margin:0 0 16px;color:#9fb0c9;font-size:14px">${esc(txt('gateSub'))}</p>
    <form id="userGateForm">
      <label style="display:block;font-size:12px;color:#9fb0c9;margin-bottom:10px">Parmar ID / email / phone
        <input id="ugEmail" type="text" autocomplete="username" required placeholder="email or phone" style="width:100%;margin-top:6px;padding:11px 12px;border-radius:12px;border:1px solid #27374f;background:#0b1320;color:#e6eefc;font-size:15px">
      </label>
      <label style="display:block;font-size:12px;color:#9fb0c9;margin-bottom:14px">Password
        <input id="ugPass" type="password" autocomplete="current-password" required placeholder="password" style="width:100%;margin-top:6px;padding:11px 12px;border-radius:12px;border:1px solid #27374f;background:#0b1320;color:#e6eefc;font-size:15px">
      </label>
      <button type="submit" id="ugBtn" style="width:100%;padding:13px;border-radius:12px;border:0;background:#96eed6;color:#08110d;font-weight:700;font-size:15px">${esc(txt('gateBtn'))}</button>
    </form>
    <div id="ugMsg" style="margin-top:12px;font-size:13px;color:#ffb4b4;min-height:18px"></div>
    <p style="margin:14px 0 0;color:#7e8ea6;font-size:12px">${esc(txt('gateNote'))}</p>
    ${(SITE && SITE.login && SITE.login.allowSkip === true) ? `<a href="#" id="ugSkip" style="display:block;margin-top:12px;color:#96eed6;font-size:13px;text-decoration:none">${esc(txt('gateSkip'))}</a>` : '<p style="margin:12px 0 0;color:#6b7c95;font-size:12px">Owner ne is login ko compulsory rakha hai — sirf apne Parmar ID se aage badh sakte ho.</p>'}
  </div>`;
  document.body.appendChild(box);
  const close = () => box.remove();
  const skipBtn = $('#ugSkip');
  if (skipBtn) skipBtn.onclick = (e) => { e.preventDefault(); close(); };
  $('#userGateForm').onsubmit = async (e) => {
    e.preventDefault();
    const msg = $('#ugMsg');
    const btn = $('#ugBtn');
    btn.disabled = true;
    btn.textContent = 'Checking your ID…';
    msg.textContent = '';
    const j = await studentLogin($('#ugEmail').value.trim(), $('#ugPass').value);
    if (!j.ok) {
      msg.textContent = 'Login failed: ' + (j.error || 'unknown');
      btn.disabled = false;
      btn.textContent = txt('gateBtn');
      return;
    }
    saveUser({ token: j.token, userId: j.userId, name: j.name, email: j.email, at: Date.now(), syncedAt: 0 });
    btn.textContent = 'Syncing your batches…';
    close();
    await autoSync(true);
  };
}

/* ---------- direct official API (browser, user's own IP) ---------- */
const AUTO_BASE = 'https://parmaracademyapi.classx.co.in';
const AUTO_HEAD = { 'Client-Service': 'Appx', 'Auth-Key': 'appxapi', source: 'website', Accept: 'application/json' };
function devKey(seed) {
  let h = 0x811c9dc5;
  const s = String(seed || 'onyx');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const x = h.toString(16).padStart(8, '0');
  return x + '-' + x.slice(0, 4) + '-4' + x.slice(1, 4) + '-a' + x.slice(2, 5) + '-' + x + x.slice(0, 4);
}
async function autoOff(path, opts) {
  opts = opts || {};
  const h = Object.assign({}, AUTO_HEAD);
  if (opts.token) { h.Authorization = opts.token; h['User-ID'] = String(opts.userId || ''); }
  const init = { method: opts.form ? 'POST' : 'GET', headers: h, signal: AbortSignal.timeout(22000) };
  if (opts.form) {
    const f = new URLSearchParams();
    Object.keys(opts.form).forEach(function (k) { f.append(k, String(opts.form[k])); });
    init.body = f.toString();
    h['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  const r = await fetch(AUTO_BASE + path, init);
  const txt = await r.text();
  let j = null;
  try { j = JSON.parse(txt); } catch (e) { j = null; }
  return { status: r.status, json: j, text: txt.slice(0, 160) };
}
async function studentLogin(email, password) {
  let lastErr = 'login failed';
  try {
    const r = await autoOff('/post/userLogin', { form: { email: email, password: password, device_id: devKey(email), device_type: 'web' } });
    const d = (r.json && r.json.data) || {};
    if (d.token) return { ok: true, via: 'direct', token: d.token, userId: String(d.userid || d.user_id || ''), name: d.name || '', email: email };
    lastErr = (r.json && (r.json.message || r.json.msg)) || ('official http ' + r.status);
    if (r.status === 203 || r.status === 200 || /credential|invalid|password/i.test(String(lastErr))) return { ok: false, error: lastErr };
  } catch (e) { lastErr = 'network: ' + e.message; }
  const j = await engine({ op: 'login', email: email, password: password });
  return j && j.ok ? Object.assign({ via: 'server' }, j) : { ok: false, error: (j && j.error) || lastErr };
}
async function studentCourses(token, userId) {
  const seen = {};
  const rows = [];
  try {
    const a = await autoOff('/get/mycoursev2?userid=' + encodeURIComponent(userId), { token: token, userId: userId });
    const arr = Array.isArray(a.json) ? a.json : ((a.json && a.json.data) || []);
    (Array.isArray(arr) ? arr : []).forEach(function (b) {
      const id = String(b.id || b.course_id || '');
      if (!id || seen[id]) return;
      seen[id] = 1;
      rows.push({ id: id, name: String(b.title || b.name || b.course_name || ('Batch ' + id)), cover: String(b.image || b.thumbnail || b.image_url || b.course_image || '') });
    });
    const p = await autoOff('/get/get_all_purchasesv2?userid=' + encodeURIComponent(userId), { token: token, userId: userId });
    const parr = Array.isArray(p.json) ? p.json : ((p.json && p.json.data) || []);
    (Array.isArray(parr) ? parr : []).forEach(function (x) {
      const cd = x.coursedt || {};
      const id = String(cd.id || x.course_id || '');
      if (!id || seen[id]) return;
      seen[id] = 1;
      rows.push({ id: id, name: String(cd.title || ('Batch ' + id)), cover: String(cd.image || '') });
    });
    if (rows.length) return { ok: true, via: 'direct', courses: rows };
    if (a.status === 401) return { ok: false, error: 'session expired — sign in again' };
  } catch (e) {}
  return await engine({ op: 'courses', token: token, userId: userId });
}
async function importBatch(b) {
  const cid = String(b.id || '').replace(/[^0-9]/g, '');
  let rows = null;
  try {
    const r = await autoOff('/get/course_class_freecontentv2?courseid=' + cid + '&start=0&folder_wise_course=0', { token: user.token, userId: user.userId });
    const arr = Array.isArray(r.json) ? r.json : ((r.json && r.json.data) || []);
    if (Array.isArray(arr) && arr.length) rows = arr;
  } catch (e) {}
  const payload = { op: 'import', token: user.token, userId: user.userId, courseId: cid, name: b.name, cover: b.cover };
  if (rows) payload.rows = rows;
  return await engine(payload);
}

async function engine(payload) {
  try {
    const r = await fetch('/api/engine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await r.json();
  } catch (e) {
    return { ok: false, error: 'network: ' + e.message };
  }
}

async function reloadCatalog() {
  try {
    const res = await fetch('/api/data');
    if (!res.ok) return;
    prepare(await res.json());
    render();
    applyCopy();
  } catch (e) {}
}

let syncing = false;
async function autoSync(loud) {
  if (!user || !user.token || syncing) return;
  syncing = true;
  if (loud) toast(txt('syncChecking'));
  try {
    const c = await studentCourses(user.token, user.userId);
    if (!c.ok) {
      if (loud) toast('Sync failed: ' + (c.error || 'unknown'));
      syncing = false;
      return;
    }
    const have = {};
    courses.forEach((x) => { have[x.id] = 1; });
    const list = c.courses || [];
    const missing = list.filter((b) => !have['off-' + b.id]);
    let added = 0;
    for (const b of missing.slice(0, 8)) {
      if (loud) toast('Importing ' + b.name + '…');
      const r = await importBatch(b);
      if (r && r.ok) added++;
    }
    const staleCut = Date.now() - 12 * 3600 * 1000;
    const old = list.filter((b) => have['off-' + b.id]).slice(0, 3);
    for (const b of old) {
      const imp = courses.find((x) => x.id === 'off-' + b.id);
      const stamp = imp && imp.importedAt ? Date.parse(imp.importedAt) : 0;
      if (stamp && stamp > staleCut) continue;
      if (loud) toast('Refreshing ' + b.name + '…');
      await importBatch(b);
    }
    user.syncedAt = Date.now();
    saveUser(user);
    if (added) {
      await reloadCatalog();
      toast(added + ' naya batch add ho gaya');
    } else if (loud) {
      toast(list.length + ' batches detected · website up to date');
    }
  } finally {
    syncing = false;
  }
}
