/* Who watched what — single-page app (no build step, no dependencies). */
'use strict';

// ------------------------------------------------------------------ state
const S = {
  data: null, loadedAt: 0,
  idx: {}, users: [], userById: {},
  history: [],
  route: { path: [], params: {} }, viewKey: '',
  personCache: {},
};
const DAY = 86400000;

// ------------------------------------------------------------------ utils
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = a => a.reduce((x, y) => x + y, 0);
const by = (f, dir = 1) => (a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; };

const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  half: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/></svg>',
  dash: '<svg viewBox="0 0 24 24"><path d="M7 12h10"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="currentColor" stroke="none"/></svg>',
  inbox: '<svg viewBox="0 0 24 24"><path d="M4 13l2.5-8h11L20 13v6H4zM4 13h5l1 2h4l1-2h5"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>',
};

function fmtDur(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec}s`;
  const tm = Math.round(sec / 60), h = Math.floor(tm / 60), m = tm % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}
const fmtHours = sec => { const h = sec / 3600; return h >= 10 ? Math.round(h).toString() : h.toFixed(1).replace(/\.0$/, ''); };
function fmtSize(b) {
  if (b == null) return '—';
  if (b < 1e9) return `${Math.round(b / 1e6)} MB`;
  if (b < 1e12) return `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0)} GB`;
  return `${(b / 1e12).toFixed(2)} TB`;
}
function fmtDate(d, withYear) {
  if (!d) return '';
  d = d instanceof Date ? d : new Date(d);
  const o = { day: 'numeric', month: 'short' };
  if (withYear || d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
  return d.toLocaleDateString(undefined, o);
}
const fmtTime = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function rel(d) {
  if (!d) return 'never';
  d = d instanceof Date ? d : new Date(d);
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  const today = startOfDay(new Date());
  if (d >= today) return `${Math.floor(s / 3600)}h ago`;
  if (d >= today - DAY) return 'yesterday';
  if (s < 7 * 86400) return `${Math.ceil((today - startOfDay(d)) / DAY)} days ago`;
  return fmtDate(d);
}
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return +x; }
const dayKey = d => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
function dayLabel(ts) {
  const t = startOfDay(new Date());
  if (ts === t) return 'Today';
  if (ts === t - DAY) return 'Yesterday';
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: new Date(ts).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
const plural = (n, w, p) => `${n} ${n === 1 ? w : (p || w + 's')}`;

// ------------------------------------------------------------------ data
async function load(force) {
  const btn = $('#refreshBtn');
  btn.classList.add('spin');
  try {
    const r = await fetch('api/report' + (force ? '?refresh=1' : ''));
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.statusText);
    prepare(j);
    if (force) { S.personCache = {}; toast('Fresh data loaded from Jellyfin'); }
    render(true);
  } catch (e) {
    if (!S.data) $('#view').innerHTML = `<div class="error"><b>Could not read Jellyfin.</b><br>${esc(e.message)}<br>
      <span class="muted">Check <code>JELLYFIN_URL</code> and <code>JELLYFIN_API_KEY</code>, then reload. <a href="healthz">Health check</a></span></div>`;
    else toast('Refresh failed: ' + e.message);
  } finally {
    btn.classList.remove('spin');
    tickUpdated();
  }
}

function prepare(d) {
  S.data = d;
  S.feat = d.features || { history: true, sizes: true };
  const jf = $('#jfLink');
  if (jf && d.jellyfin_url) { jf.href = d.jellyfin_url; jf.hidden = false; }
  $('#demoBadge').hidden = !S.feat.demo;
  S.loadedAt = Date.now();
  S.users = d.users.map((u, i) => ({ ...u, slot: (i % 6) + 1, initials: initials(u.name) }));
  S.userById = Object.fromEntries(S.users.map(u => [u.id, u]));
  S.idx = {};
  for (const it of d.items) {
    S.idx[it.id] = it;
    const ws = S.users.map(u => it.watch[u.id] || { status: 'none' });
    it._fin = ws.filter(w => w.status === 'watched').length;
    it._part = ws.filter(w => w.status === 'partial').length;
    it._started = it._fin + it._part;
    it._last = ws.map(w => w.last || '').sort().pop() || '';
  }
  S.history = d.history
    .filter(h => S.userById[h.user])
    .map(h => ({ ...h, d: new Date(h.t), ts: +new Date(h.t), it: h.top ? S.idx[h.top] : null }));
  for (const h of S.history) {
    if (h.it && h.t > (h.it._histLast || '')) h.it._histLast = h.t;
  }
  for (const it of d.items) it._lastAny = [it._last, it._histLast || ''].sort().pop();
  renderPeopleNav();
}

function initials(name) {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

// ------------------------------------------------------------------ fragments
const pc = u => `--c: var(--p${u.slot})`;
function avatar(u, size, extra = '') {
  return `<span class="av p${u.slot}" style="${pc(u)};${size ? `--s:${size}px` : ''}" ${extra}>${esc(u.initials)}</span>`;
}
function watchAvatar(u, w, it) {
  if (!w || w.status === 'none') return '';
  const pct = it.type === 'show' ? (w.total ? Math.round(100 * w.seen / w.total) : 0) : (w.percent || 0);
  const label = w.status === 'watched' ? 'finished' : (it.type === 'show' ? `${w.seen}/${w.total} episodes` : `${pct}% watched`);
  const tip = `<div class="tt-h">${esc(u.name)}</div>${esc(label)}${w.last ? `<div class="faint">${esc(rel(w.last))}</div>` : ''}`;
  return `<span class="wav ${w.status === 'watched' ? 'done' : 'partial'}" style="${pc(u)};--pct:${Math.max(pct, 4)}" data-tip="${esc(tip)}">
    ${avatar(u, 24, `aria-label="${esc(u.name)}: ${esc(label)}"`)}</span>`;
}
function watchers(it) {
  const html = S.users.map(u => watchAvatar(u, it.watch[u.id], it)).join('');
  return html || '<span class="faint" style="font-size:12px">Nobody yet</span>';
}
function imgUrl(id, kind, w, tag) { return `img/${id}/${kind}?w=${w}${tag ? `&tag=${tag}` : ''}`; }
function poster(it, w = 300, fallbackName) {
  const name = it ? it.name : fallbackName;
  const img = it && it.poster
    ? `<img loading="lazy" decoding="async" alt="" src="${imgUrl(it.id, 'Primary', w, it.poster)}" onload="this.classList.add('loaded')" onerror="this.remove()">` : '';
  return `<div class="poster"><div class="ph">${esc(name || '')}</div>${img}</div>`;
}
function posterById(id, w, name) {
  const it = S.idx[id];
  if (it) return poster(it, w);
  return `<div class="poster"><div class="ph">${esc(name || '')}</div><img loading="lazy" alt="" src="${imgUrl(id, 'Primary', w)}" onload="this.classList.add('loaded')" onerror="this.remove()"></div>`;
}
function stateLabel(w, it) {
  if (!w || w.status === 'none') return `<span class="st none">${ICON.dash}Not started</span>`;
  if (w.status === 'watched') return `<span class="st done">${ICON.check}Finished</span>`;
  const t = it.type === 'show' ? `${w.seen}/${w.total}` : `${w.percent || 0}%`;
  return `<span class="st part">${ICON.half}${t}</span>`;
}
const typeLabel = it => it.type === 'show' ? 'Show' : 'Movie';
const jfLink = id => S.data.jellyfin_url ? `${S.data.jellyfin_url.replace(/\/$/, '')}/web/#/details?id=${id}` : null;
const titleHref = id => buildHash(S.route.path, { ...S.route.params, t: id });

function pageHead(title, sub, right = '') {
  return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${right}</div>`;
}
function historyNote() {
  return `<div class="note">${ICON.info}<span>${S.data.history_error === 'plugin-missing'
    ? 'Play history, watch time and devices need the <b>Playback Reporting</b> plugin. Install it from Jellyfin → Dashboard → Plugins → Catalog and restart Jellyfin. Watched / in-progress state works without it.'
    : `Play history is unavailable: ${esc(S.data.history_error || 'unknown error')}`}</span></div>`;
}
const sizeOrCount = list => S.feat.sizes ? fmtSize(sum(list.map(i => i.size || 0))) : plural(list.length, 'title');
function empty(msg) { return `<div class="empty">${ICON.inbox}<div>${msg}</div></div>`; }

// ------------------------------------------------------------------ router
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [p, q] = raw.split('?');
  return { path: p ? p.split('/').filter(Boolean).map(decodeURIComponent) : [], params: Object.fromEntries(new URLSearchParams(q || '')) };
}
function buildHash(path, params) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return '#/' + path.map(encodeURIComponent).join('/') + (q ? '?' + q : '');
}
function setParams(patch, push) {
  const params = { ...S.route.params, ...patch };
  const h = buildHash(S.route.path, params);
  if (push) location.hash = h;
  else { history.replaceState(null, '', h); S.route = parseHash(); }
}
function viewKeyOf(r) {
  const { t, ...rest } = r.params;
  return r.path.join('/') + '?' + new URLSearchParams(rest).toString();
}

const VIEWS = { '': viewOverview, library: viewLibrary, activity: viewActivity, cleanup: viewCleanup, people: viewPeople };

function render(dataChanged) {
  if (!S.data) return;
  S.route = parseHash();
  const key = viewKeyOf(S.route);
  if (dataChanged || key !== S.viewKey) {
    S.viewKey = key;
    const fn = VIEWS[S.route.path[0] || ''] || viewOverview;
    const keepScroll = dataChanged && !!$('#view').innerHTML;
    const y = window.scrollY;
    fn($('#view'), S.route);
    if (keepScroll) window.scrollTo(0, y);
    else if (!S._libraryLive) window.scrollTo(0, 0);
    S._libraryLive = false;
    markNav();
  }
  syncDrawer();
}
function markNav() {
  const r = S.route.path[0] || 'overview';
  const pid = r === 'people' ? S.route.path[1] : null;
  $$('#nav a, #tabbar a').forEach(a => a.classList.toggle('on', a.dataset.route === r || (r === 'people' && a.dataset.route === 'people')));
  $$('#peopleNav a').forEach(a => a.classList.toggle('on', a.dataset.id === pid));
  document.title = { overview: 'Overview', library: 'Library', activity: 'Activity', cleanup: 'Cleanup', people: pid ? (S.userById[pid]?.name || 'People') : 'People' }[r] + ' · Who watched what';
}

function renderPeopleNav() {
  const now = Date.now();
  $('#peopleNav').innerHTML = S.users.map(u => {
    const la = u.last_active ? new Date(u.last_active) : null;
    const live = la && now - la < 15 * 60000;
    return `<a href="#/people/${u.id}" data-id="${u.id}">${avatar(u, 24)}<span class="pn-name">${esc(u.name)}</span>
      ${live ? '<span class="dot-live" title="Active now"></span>' : `<span class="pn-when">${la ? esc(rel(la).replace(' ago', '')) : ''}</span>`}</a>`;
  }).join('');
}

// ------------------------------------------------------------------ aggregations
function secondsBetween(from, to, filter = () => true) {
  return sum(S.history.filter(h => h.ts >= from && h.ts < to && filter(h)).map(h => h.seconds));
}
function dailySeries(days, userId) {
  const end = startOfDay(new Date()) + DAY, start = end - days * DAY;
  const out = Array.from({ length: days }, (_, i) => ({ ts: start + i * DAY, by: {} }));
  for (const h of S.history) {
    if (h.ts < start || h.ts >= end || (userId && h.user !== userId)) continue;
    const i = Math.floor((startOfDay(h.d) - start) / DAY);
    if (i >= 0 && i < days) out[i].by[h.user] = (out[i].by[h.user] || 0) + h.seconds;
  }
  return out;
}
function niceStep(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// ------------------------------------------------------------------ chart: stacked daily watch time
function stackedChart(series, users) {
  const totals = series.map(d => sum(Object.values(d.by)) / 3600);
  const step = niceStep(Math.max(...totals, 0.5) / 4);
  const max = step * Math.ceil(Math.max(...totals, 0.5) / step);
  const ticks = Array.from({ length: Math.round(max / step) }, (_, i) => (i + 1) * step);
  const legend = users.length > 1 ? `<div class="chart-legend">${users.map(u => `<span><i style="${pc(u)}"></i>${esc(u.name)}</span>`).join('')}</div>` : '';
  const cols = series.map((d, i) => {
    const segs = users.filter(u => d.by[u.id]).map(u =>
      `<div class="seg-bar" style="${pc(u)};height:${(d.by[u.id] / 3600) / max * 100}%"></div>`).join('');
    const rows = users.filter(u => d.by[u.id]).map(u =>
      `<div class="tt-r"><span><i style="${pc(u)}"></i>${esc(u.name)}</span><b class="num">${fmtDur(d.by[u.id])}</b></div>`).join('');
    const tip = `<div class="tt-h">${esc(new Date(d.ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>` +
      (rows || '<span class="faint">Nothing watched</span>') +
      (users.length > 1 && totals[i] ? `<div class="tt-r" style="margin-top:4px;border-top:1px solid var(--line);padding-top:4px"><span>Total</span><b class="num">${fmtDur(totals[i] * 3600)}</b></div>` : '');
    return `<div class="col" data-tip="${esc(tip)}">${segs}</div>`;
  }).join('');
  const x = series.map((d, i) => {
    const show = i === 0 || i === series.length - 1 || i % 5 === 0;
    return `<span>${show ? esc(new Date(d.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : ''}</span>`;
  }).join('');
  const table = `<table class="data sr-only"><caption>Watch time per day</caption><thead><tr><th>Day</th>${users.map(u => `<th>${esc(u.name)}</th>`).join('')}</tr></thead><tbody>${
    series.map(d => `<tr><td>${fmtDate(d.ts)}</td>${users.map(u => `<td>${fmtDur(d.by[u.id] || 0)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return `${legend}<div class="bars" role="img" aria-label="Hours watched per day, stacked by person">
    ${ticks.map(t => `<div class="gridline" style="bottom:${t / max * 100}%"><span>${fmtHours(t * 3600)}h</span></div>`).join('')}
    <div class="baseline"></div><div class="cols">${cols}</div></div><div class="bars-x">${x}</div>${table}`;
}

function hbars(rows, color) {
  if (!rows.length) return `<div class="faint">No data yet</div>`;
  const max = Math.max(...rows.map(r => r.v));
  return rows.map(r => `<div class="hbar"><span class="lbl" title="${esc(r.label)}">${esc(r.label)}</span>
    <div class="track"><div class="fill" style="width:${r.v / max * 100}%;${color ? `--c:${color}` : ''}"></div></div>
    <span class="num muted">${esc(r.text)}</span></div>`).join('');
}

function relLong(d) {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (s < 2 * 3600) return 'an hour ago';
  return rel(d);
}
// the page answers its own name: "Charlie watched The Archivists 5 minutes ago."
function lede(recent) {
  const people = `${plural(S.users.length, 'person', 'people')}, ${plural(S.data.items.length, 'title')}`;
  if (!recent.length) return `<section class="lede"><div><p class="lede-empty">Nobody has watched anything yet.</p>
    <p class="lede-after">${people}. Plays show up here as soon as someone presses play in Jellyfin.</p></div></section>`;
  const h = recent[0], u = S.userById[h.user];
  const live = Date.now() - (h.ts + h.seconds * 1000) < 10 * 60000;
  const title = h.it ? `<a href="${titleHref(h.it.id)}">${esc(h.title)}</a>` : `<b>${esc(h.title)}</b>`;
  const ep = h.episode ? `<span class="lede-ep">${esc(h.episode)}</span>` : '';
  const verb = live ? 'is watching' : 'watched';
  const when = live ? '' : ` ${esc(relLong(h.d))}`;
  // "Zus watched A and B" rather than repeating the name
  const before = [];
  for (const x of recent.slice(1, 3)) {
    const prev = before.at(-1);
    if (prev && prev.user === x.user) prev.titles.push(x.title);
    else before.push({ user: x.user, titles: [x.title] });
  }
  const beforeText = before.map(g => `<b>${esc(S.userById[g.user].name)}</b> watched ${g.titles.map(esc).join(' and ')}`);
  // long names or titles step the headline down so it stays a few lines tall
  const len = u.name.length + h.title.length;
  const size = len > 44 ? ' xl' : len > 28 ? ' l' : '';
  return `<section class="lede"><div>
      <p class="lede-line${size}"><b class="who-name" style="${pc(u)}">${esc(u.name)}</b> ${verb} ${title}${when}.${ep}</p>
      <p class="lede-after">${beforeText.length ? `Before that, ${beforeText.join(' and ')}.` : ''}
        ${people}${S.history.length ? `, ${plural(S.history.length, 'play')} since ${fmtDate(S.history.at(-1)?.d, true)}` : ''}.</p></div>
    ${h.it ? `<a href="${titleHref(h.it.id)}" aria-hidden="true" tabindex="-1">${poster(h.it, 400)}</a>` : ''}</section>`;
}

// ------------------------------------------------------------------ view: overview
function viewOverview(el) {
  const d = S.data, now = Date.now();
  const t30 = secondsBetween(now - 30 * DAY, now), p30 = secondsBetween(now - 60 * DAY, now - 30 * DAY);
  const delta = p30 ? Math.round((t30 - p30) / p30 * 100) : null;
  const active7 = [...new Set(S.history.filter(h => h.ts > now - 7 * DAY).map(h => h.user))].map(id => S.userById[id]);
  const movies = d.items.filter(i => i.type === 'movie').length;
  const untouched = d.items.filter(i => !i._started && !i._histLast);
  const libSize = sum(d.items.map(i => i.size || 0));

  // recently watched: newest session per title, skipping 2-minute peeks
  const seen = new Set(), recent = [];
  for (const h of S.history) {
    if (h.seconds < 120) continue;
    const k = h.top || h.title;
    if (seen.has(k)) continue;
    seen.add(k); recent.push(h);
    if (recent.length >= 18) break;
  }
  // most watched in last 30 days
  const per = {};
  for (const h of S.history) if (h.ts > now - 30 * DAY && h.it) per[h.top] = (per[h.top] || 0) + h.seconds;
  const top = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 8);

  el.innerHTML = lede(recent) +
    `<div class="tiles figures">
      <div class="tile"><div class="value">${fmtHours(t30)}<small>h</small></div>
        <div class="label">watched in the last 30 days</div>
        <div class="foot">${delta == null ? 'No earlier data to compare' : `<span class="${delta >= 0 ? 'delta-up' : 'delta-down'}">${delta >= 0 ? 'Up' : 'Down'} ${Math.abs(delta)}%</span> on the 30 days before`}</div></div>
      <div class="tile"><div class="value">${active7.length}<small>of ${S.users.length}</small></div>
        <div class="label">people watched this week</div>
        <div class="foot row" style="gap:8px"><span class="av-row">${active7.map(u => avatar(u, 22, `title="${esc(u.name)}"`)).join('')}</span>${active7.length ? '' : 'Nobody yet'}</div></div>
      <div class="tile"><div class="value">${d.items.length}<small>titles</small></div>
        <div class="label">in the library</div>
        <div class="foot">${plural(movies, 'movie')}, ${plural(d.items.length - movies, 'show')}${S.feat.sizes ? ', ' + fmtSize(libSize) : ''}</div></div>
      <a class="tile" href="#/cleanup"><div class="value">${untouched.length}<small>titles</small></div>
        <div class="label">nobody has started</div>
        <div class="foot">${S.feat.sizes ? fmtSize(sum(untouched.map(i => i.size || 0))) + ' you could free up' : 'See cleanup'}</div></a>
    </div>

    <div class="section"><div class="section-head"><h2>Recently watched</h2><a class="link" href="#/activity">All activity</a></div>
      ${recent.length ? `<div class="strip">${recent.map(h => {
        const u = S.userById[h.user];
        const href = h.it ? `href="${titleHref(h.it.id)}"` : '';
        return `<a class="pcard" ${href} ${h.it ? '' : 'style="cursor:default"'}>
          ${poster(h.it, 300, h.title)}
          <div class="t">${esc(h.title)}</div>
          ${h.episode ? `<div class="m">${esc(h.episode.split(' · ')[0])}${h.it ? '' : ' · removed'}</div>` : (h.it ? '' : '<div class="m">removed from library</div>')}
          <div class="who">${avatar(u, 18)}<span>${esc(u.name)} · ${esc(rel(h.d))}</span></div></a>`;
      }).join('')}</div>` : (S.feat.history ? empty('No play history yet') : historyNote())}
    </div>

    <div class="section cols-2" id="ovHist">
      <div class="card card-pad"><div class="section-head"><h2>Watch time per day</h2><span class="muted" style="font-size:12.5px">last 30 days · hours</span></div>
        ${stackedChart(dailySeries(30), S.users)}</div>
      <div class="card card-pad"><div class="section-head"><h2>Most watched</h2><span class="muted" style="font-size:12.5px">last 30 days</span></div>
        ${top.length ? top.map(([id, sec]) => {
          const it = S.idx[id], max = top[0][1];
          return `<a class="hbar" href="${titleHref(id)}" style="text-decoration:none;grid-template-columns:28px 1fr auto">
            <div style="width:28px">${poster(it, 80)}</div>
            <div style="min-width:0"><div class="lbl" style="color:var(--text);font-weight:600">${esc(it.name)}</div>
            <div class="track mt8" style="height:6px"><div class="fill" style="width:${sec / max * 100}%"></div></div></div>
            <span class="num muted">${fmtDur(sec)}</span></a>`;
        }).join('') : '<div class="faint">Nothing watched in the last 30 days</div>'}
      </div>
    </div>

    <div class="section"><div class="section-head"><h2>People</h2></div>${peopleCards()}</div>`;
  if (!S.feat.history) $('#ovHist').remove();
}

function personStats(u) {
  const now = Date.now();
  const mine = S.history.filter(h => h.user === u.id);
  const items = S.data.items;
  return {
    t30: sum(mine.filter(h => h.ts > now - 30 * DAY).map(h => h.seconds)),
    total: sum(mine.map(h => h.seconds)),
    sessions: mine.length,
    fin: items.filter(i => i.watch[u.id]?.status === 'watched'),
    part: items.filter(i => i.watch[u.id]?.status === 'partial'),
    mine,
  };
}
function peopleCards() {
  return `<div class="people-grid">${S.users.map(u => {
    const s = personStats(u);
    const spark = dailySeries(21, u.id).map(d => d.by[u.id] || 0);
    const mx = Math.max(...spark, 1);
    const la = u.last_active ? new Date(u.last_active) : null;
    const live = la && Date.now() - la < 15 * 60000;
    return `<a class="card pcard2" href="#/people/${u.id}" style="${pc(u)}">
      <div class="top">${avatar(u)}<div><div class="nm">${esc(u.name)}</div>
        <div class="la">${live ? '<span class="dot-live"></span> Active now' : `Active ${esc(rel(la))}`}</div></div></div>
      <div class="spark" aria-label="Watch time last 3 weeks">${spark.map(v => `<div class="${v ? '' : 'zero'}" style="height:${v / mx * 100}%"></div>`).join('')}</div>
      <div class="stats"><div><b>${fmtHours(s.t30)}h</b><span>30 days</span></div>
        <div><b>${s.fin.length}</b><span>finished</span></div><div><b>${s.part.length}</b><span>in progress</span></div></div></a>`;
  }).join('')}</div>`;
}

// ------------------------------------------------------------------ view: people
function viewPeople(el, r) {
  const u = S.userById[r.path[1]];
  if (!u) { el.innerHTML = pageHead('People', `${S.users.length} people on this server`) + peopleCards(); return; }
  const s = personStats(u);
  const lib = s.mine.filter(h => h.it);
  const genre = {}, dev = {}, hours = Array(24).fill(0);
  for (const h of s.mine) {
    hours[h.d.getHours()] += h.seconds;
    const k = h.device || h.client || 'Unknown';
    dev[k] = (dev[k] || 0) + h.seconds;
  }
  for (const h of lib) for (const g of h.it.genres) genre[g] = (genre[g] || 0) + h.seconds;
  const topG = Object.entries(genre).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([g, v]) => ({ label: g, v, text: fmtDur(v) }));
  const topD = Object.entries(dev).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g, v]) => ({ label: g, v, text: fmtDur(v) }));
  const hmax = Math.max(...hours, 1);
  const la = u.last_active ? new Date(u.last_active) : null;
  const finSorted = [...s.fin].sort(by(i => i.watch[u.id].last || '', -1));
  const partSorted = [...s.part].sort(by(i => i.watch[u.id].last || '', -1));
  const color = `var(--p${u.slot})`;

  el.innerHTML = `<div class="card hero" style="${pc(u)}">${avatar(u)}
      <div style="position:relative"><h1>${esc(u.name)}</h1>
        <div class="muted">${la && Date.now() - la < 15 * 60000 ? '<span class="dot-live"></span> Active now' : `Last active ${esc(rel(la))}`}${u.is_admin ? ' · admin' : ''}</div></div>
      <div class="facts">
        <div><b>${fmtHours(s.t30)}h</b><span>last 30 days</span></div>
        <div><b>${fmtHours(s.total)}h</b><span>all time</span></div>
        <div><b>${s.fin.length}</b><span>finished</span></div>
        <div><b>${s.part.length}</b><span>in progress</span></div>
      </div></div>

    <div class="section" id="pContinue"><div class="section-head"><h2>Continue watching</h2></div>
      <div class="strip">${Array.from({ length: 6 }, () => '<div class="skel" style="aspect-ratio:2/3"></div>').join('')}</div></div>

    <div class="section cols-3" id="pHist">
      <div class="card card-pad"><div class="section-head"><h2>Favourite genres</h2></div>${hbars(topG, color)}</div>
      <div class="card card-pad"><div class="section-head"><h2>When they watch</h2></div>
        <div class="hours" role="img" aria-label="Watch time by hour of day">${hours.map((v, i) =>
          `<div style="${pc(u)};height:${v / hmax * 100}%" data-tip="${esc(`<div class="tt-h">${String(i).padStart(2, '0')}:00–${String(i + 1).padStart(2, '0')}:00</div>${fmtDur(v)}`)}"></div>`).join('')}</div>
        <div class="hours-x"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>
      <div class="card card-pad"><div class="section-head"><h2>Devices</h2></div>${hbars(topD, color)}</div>
    </div>

    ${partSorted.length ? `<div class="section"><div class="section-head"><h2>In progress</h2><a class="link" href="#/library?who=${u.id}&status=progress">See all</a></div>
      <div class="grid-posters">${partSorted.slice(0, 12).map(i => posterCard(i, u)).join('')}</div></div>` : ''}
    <div class="section"><div class="section-head"><h2>Finished</h2><a class="link" href="#/library?who=${u.id}&status=done">See all</a></div>
      ${finSorted.length ? `<div class="grid-posters">${finSorted.slice(0, 18).map(i => posterCard(i, u)).join('')}</div>` : empty('Nothing finished yet')}</div>

    <div class="section" id="pAct"><div class="section-head"><h2>Recent activity</h2><a class="link" href="#/activity?who=${u.id}">Full history</a></div>
      <div class="card" style="padding:6px 10px">${s.mine.slice(0, 10).map(eventRow).join('') || empty('No plays recorded')}</div></div>`;

  if (!S.feat.history) { $('#pHist').innerHTML = `<div style="grid-column:1/-1">${historyNote()}</div>`; $('#pAct').remove(); }
  loadPerson(u);
}

async function loadPerson(u) {
  let data = S.personCache[u.id];
  if (!data) {
    try {
      const r = await fetch(`api/person/${u.id}`);
      data = await r.json();
      if (!r.ok) throw new Error(data.error);
      S.personCache[u.id] = data;
    } catch (e) { data = { resume: [], nextup: [], error: e.message }; }
  }
  const box = $('#pContinue');
  if (!box || S.route.path[1] !== u.id) return;
  const ids = new Set();
  const cards = [...data.resume, ...data.nextup].filter(c => !ids.has(c.id) && ids.add(c.id));
  box.innerHTML = `<div class="section-head"><h2>Continue watching</h2><span class="muted" style="font-size:12.5px">resume + next up, live from Jellyfin</span></div>` +
    (cards.length ? `<div class="strip">${cards.map(c => {
      const target = S.idx[c.poster_id] ? c.poster_id : null;
      return `<a class="pcard mini-card" ${target ? `href="${titleHref(target)}"` : ''}>
        ${posterById(c.poster_id, 300, c.series || c.name)}
        ${c.percent ? `<div class="progress"><div style="width:${c.percent}%"></div></div>` : ''}
        <div class="t">${esc(c.series || c.name)}</div>
        <div class="m">${c.episode ? `${esc(c.episode)} · ${esc(c.name)}` : (c.percent ? `${c.percent}% watched` : 'Movie')}</div>
        <div><span class="chip ${c.percent ? 'warn' : 'accent'}">${c.percent ? 'Resume' : 'Up next'}</span></div></a>`;
    }).join('')}</div>` : `<div class="card">${empty(data.error ? 'Could not reach Jellyfin' : 'Nothing queued up')}</div>`);
}

// ------------------------------------------------------------------ poster card (library grid)
function posterCard(it, focusUser) {
  const meta = [it.year, it.type === 'show' ? (it.episodes ? plural(it.episodes, 'episode') : 'Show') : (it.runtime ? fmtDur(it.runtime * 60) : 'Movie')].filter(Boolean).join(' · ');
  let badge = '';
  if (focusUser) {
    const w = it.watch[focusUser.id];
    if (w?.status === 'partial') badge = `<span class="chip dark">${it.type === 'show' ? `${w.seen}/${w.total}` : `${w.percent}%`}</span>`;
  } else if (it._fin === S.users.length) badge = `<span class="chip dark">Everyone ✓</span>`;
  return `<a class="pcard" href="${titleHref(it.id)}">
    <div style="position:relative">${poster(it, 300)}${badge ? `<div class="badge" style="position:absolute;top:7px;left:7px">${badge}</div>` : ''}</div>
    <div class="t">${esc(it.name)}</div><div class="m">${esc(meta)}</div>
    ${focusUser ? '' : `<div class="watchers">${watchers(it)}</div>`}</a>`;
}

// ------------------------------------------------------------------ view: library
const SORTS = {
  name: ['Title', by(i => (i.name || '').toLowerCase())],
  added: ['Recently added', by(i => i.added || '', -1)],
  last: ['Recently watched', by(i => i._lastAny || '', -1)],
  popular: ['Most viewers', by(i => i._fin * 2 + i._part, -1)],
  size: ['Largest', by(i => i.size || 0, -1)],
  rating: ['Rating', by(i => i.rating || 0, -1)],
  year: ['Release year', by(i => i.year || 0, -1)],
};
function viewLibrary(el, r) {
  const p = r.params;
  const genres = [...new Set(S.data.items.flatMap(i => i.genres))].sort();
  const view = p.view || localStorage.getItem('ww-libview') || 'grid';
  const sorts = Object.entries(SORTS).filter(([k]) => S.feat.sizes || k !== 'size');
  el.innerHTML = pageHead('Library', 'Every movie and show, and who has seen it') +
    `<div class="toolbar">
      <label class="search"><span class="sr-only">Search</span>${ICON.search}<input type="search" id="lq" placeholder="Search titles…" value="${esc(p.q || '')}" autocomplete="off"><kbd>/</kbd></label>
      <div class="tb-row"><div class="seg" id="ltype">${[['', 'All'], ['movie', 'Movies'], ['show', 'Shows']].map(([v, l]) => `<button data-v="${v}" class="${(p.type || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select id="lwho" aria-label="Person"><option value="">Everyone</option>${S.users.map(u => `<option value="${u.id}" ${p.who === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="lstatus" aria-label="Watch state"></select>
      <select id="lgenre" aria-label="Genre"><option value="">All genres</option>${genres.map(g => `<option ${p.genre === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <select id="lsort" aria-label="Sort">${sorts.map(([k, [l]]) => `<option value="${k}" ${(p.sort || 'name') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="seg" id="lview"><button data-v="grid" class="${view === 'grid' ? 'on' : ''}" title="Posters" aria-label="Poster view">${ICON.grid}</button><button data-v="table" class="${view === 'table' ? 'on' : ''}" title="Table" aria-label="Table view">${ICON.list}</button></div>
      <span class="count" id="lcount"></span></div>
    </div><div id="lout"></div>`;

  const fillStatus = () => {
    const who = $('#lwho').value;
    const opts = who
      ? [['', 'Any state'], ['done', 'Finished'], ['progress', 'In progress'], ['none', 'Not started'], ['notdone', 'Not finished']]
      : [['', 'Any state'], ['all', 'Finished by everyone'], ['done', 'Finished by someone'], ['progress', 'Someone in progress'], ['none', 'Nobody started']];
    const cur = S.route.params.status || '';
    $('#lstatus').innerHTML = opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
  };
  fillStatus();
  const upd = patch => { setParams(patch); S.viewKey = viewKeyOf(S.route); libraryResults(); };
  let deb;
  $('#lq').oninput = e => { clearTimeout(deb); deb = setTimeout(() => upd({ q: e.target.value.trim() }), 120); };
  $('#lwho').onchange = e => { setParams({ who: e.target.value }); fillStatus(); upd({ status: $('#lstatus').value }); };
  $('#lstatus').onchange = e => upd({ status: e.target.value });
  $('#lgenre').onchange = e => upd({ genre: e.target.value });
  $('#lsort').onchange = e => upd({ sort: e.target.value === 'name' ? '' : e.target.value });
  segHandler('#ltype', v => upd({ type: v }));
  segHandler('#lview', v => { localStorage.setItem('ww-libview', v); upd({ view: v }); });
  libraryResults();
}
function segHandler(sel, fn) {
  $$(`${sel} button`).forEach(b => b.onclick = () => {
    $$(`${sel} button`).forEach(x => x.classList.toggle('on', x === b));
    fn(b.dataset.v);
  });
}
function libraryRows(p) {
  const q = (p.q || '').toLowerCase();
  const who = S.userById[p.who];
  const st = it => it.watch[who.id]?.status || 'none';
  let rows = S.data.items.filter(it => {
    if (p.type && it.type !== p.type) return false;
    if (p.genre && !it.genres.includes(p.genre)) return false;
    if (q && !(`${it.name} ${it.year || ''}`).toLowerCase().includes(q)) return false;
    if (!p.status) return true;
    if (who) {
      const s = st(it);
      return { done: s === 'watched', progress: s === 'partial', none: s === 'none', notdone: s !== 'watched' }[p.status] ?? true;
    }
    return { all: it._fin === S.users.length, done: it._fin > 0, progress: it._part > 0, none: it._started === 0 }[p.status] ?? true;
  });
  const sk = p.sort || 'name';
  if (sk.startsWith('u:')) {
    const uid = sk.slice(2), rank = { watched: 2, partial: 1, none: 0 };
    rows.sort(by(i => rank[i.watch[uid]?.status || 'none'], -1));
  } else rows.sort((SORTS[sk] || SORTS.name)[1]);
  if (p.dir === 'asc') rows.reverse();
  return rows;
}
function libraryResults() {
  const p = S.route.params;
  const rows = libraryRows(p);
  const view = p.view || localStorage.getItem('ww-libview') || 'grid';
  const who = S.userById[p.who];
  $('#lcount').textContent = `${rows.length} of ${S.data.items.length}`;
  const out = $('#lout');
  if (!rows.length) { out.innerHTML = empty('No titles match these filters'); return; }
  if (view === 'grid') { out.innerHTML = `<div class="grid-posters">${rows.map(i => posterCard(i)).join('')}</div>`; return; }

  const sk = p.sort || 'name';
  const th = (k, label, cls = '') => {
    const on = sk === k;
    const dirDefault = k === 'name' ? 'ascending' : 'descending';
    const aria = on ? (p.dir === 'asc' ? (k === 'name' ? 'descending' : 'ascending') : dirDefault) : 'none';
    return `<th class="${cls}" data-k="${k}" aria-sort="${aria}" tabindex="0">${label}</th>`;
  };
  out.innerHTML = `<div class="card table-wrap"><table class="data"><thead><tr>${th('name', 'Title')}
    ${S.users.map(u => th('u:' + u.id, `<span class="row" style="gap:6px;justify-content:center">${avatar(u, 22)}${esc(u.name)}</span>`, 'c')).join('')}
    ${S.feat.sizes ? th('size', 'Size', 'r') : ''}${th('added', 'Added')}${th('last', 'Last watched')}</tr></thead><tbody>
    ${rows.map(it => `<tr data-id="${it.id}"><td><div class="tt">${poster(it, 80)}<div><b>${esc(it.name)}</b> <span class="faint">${it.year || ''}</span><div class="faint" style="font-size:12px">${typeLabel(it)}${it.genres.length ? ' · ' + esc(it.genres.slice(0, 2).join(', ')) : ''}</div></div></div></td>
      ${S.users.map(u => { const w = it.watch[u.id]; return `<td class="c" ${who && who.id === u.id ? 'style="background:var(--accent-soft)"' : ''}>${!w || w.status === 'none' ? '<span class="st none" aria-label="Not started">·</span>' : stateLabel(w, it)}</td>`; }).join('')}
      ${S.feat.sizes ? `<td class="r num">${fmtSize(it.size)}</td>` : ''}<td class="muted">${fmtDate(it.added)}</td><td class="muted">${it._lastAny ? esc(rel(it._lastAny)) : '—'}</td></tr>`).join('')}
    </tbody></table></div>`;
  $$('#lout th[data-k]').forEach(h => {
    const go = () => {
      const k = h.dataset.k;
      const patch = k === sk ? { dir: p.dir === 'asc' ? '' : 'asc' } : { sort: k === 'name' ? '' : k, dir: '' };
      setParams(patch); S.viewKey = viewKeyOf(S.route);
      if (SORTS[k]) $('#lsort').value = k;
      libraryResults();
    };
    h.onclick = go; h.onkeydown = e => { if (e.key === 'Enter') go(); };
  });
  $$('#lout tbody tr').forEach(tr => tr.onclick = () => { location.hash = titleHref(tr.dataset.id); });
}

// ------------------------------------------------------------------ view: activity
function eventRow(h) {
  const u = S.userById[h.user];
  const short = h.seconds < 120;
  return `<div class="ev ${h.it ? 'link' : ''} ${short ? 'short' : ''}" ${h.it ? `data-go="${titleHref(h.it.id)}"` : ''}>
    <span class="time">${fmtTime(h.d)}</span>${avatar(u, 30, `title="${esc(u.name)}"`)}
    ${poster(h.it, 80, '')}
    <div style="min-width:0"><div class="ttl">${esc(h.title)}${h.it ? '' : ' <span class="chip">removed</span>'}</div>
      <div class="sub">${esc(u.name)}${h.episode ? ' · ' + esc(h.episode) : ''} · ${esc(h.device || '')}${h.client ? ' (' + esc(h.client) + ')' : ''}</div></div>
    <div class="right"><span class="dur">${fmtDur(h.seconds)}</span>
      <span class="chip ${h.method === 'transcode' ? 'warn' : ''}" title="${h.method === 'transcode' ? 'Server transcoded this stream' : 'Played without transcoding'}">${h.method === 'transcode' ? 'Transcode' : 'Direct'}</span></div></div>`;
}
function viewActivity(el, r) {
  if (!S.feat.history) { el.innerHTML = pageHead('Activity', 'Every play session') + historyNote(); return; }
  const p = r.params;
  const range = p.range || '30';
  const hideShort = p.short !== '1';
  const now = Date.now();
  let rows = S.history.filter(h =>
    (!p.who || h.user === p.who) &&
    (!p.kind || h.kind === p.kind) &&
    (range === 'all' || h.ts > now - (+range) * DAY) &&
    (!hideShort || h.seconds >= 120));
  const total = sum(rows.map(h => h.seconds));
  const limit = +(p.limit || 150);
  const groups = [];
  for (const h of rows.slice(0, limit)) {
    const k = startOfDay(h.d);
    if (!groups.length || groups.at(-1).k !== k) groups.push({ k, rows: [] });
    groups.at(-1).rows.push(h);
  }
  const dayTotals = {};
  for (const h of rows) { const k = startOfDay(h.d); dayTotals[k] = (dayTotals[k] || 0) + h.seconds; }

  el.innerHTML = pageHead('Activity', `${plural(rows.length, 'session')} · ${fmtDur(total)} watched`) +
    `<div class="toolbar">
      <div class="person-chips" id="awho"><button class="pchip ${!p.who ? 'on' : ''}" data-v="" style="padding-left:11px">Everyone</button>
        ${S.users.map(u => `<button class="pchip ${p.who === u.id ? 'on' : ''}" data-v="${u.id}">${avatar(u, 22)}${esc(u.name)}</button>`).join('')}</div>
      <div class="tb-row"><div class="seg" id="akind">${[['', 'All'], ['movie', 'Movies'], ['episode', 'Episodes']].map(([v, l]) => `<button data-v="${v}" class="${(p.kind || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg" id="arange">${[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All']].map(([v, l]) => `<button data-v="${v}" class="${range === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="row muted" style="gap:6px;cursor:pointer;font-size:13px"><input type="checkbox" id="ashort" ${hideShort ? '' : 'checked'}> Show &lt;2 min peeks</label></div>
    </div>` +
    (groups.length ? groups.map(g => `<div class="day"><div class="day-head"><h3>${esc(dayLabel(g.k))}</h3><span>${fmtDur(dayTotals[g.k])}</span></div>
      ${g.rows.map(eventRow).join('')}</div>`).join('') : empty('No plays in this range')) +
    (rows.length > limit ? `<div class="row" style="justify-content:center"><button class="btn" id="amore">Show more (${rows.length - limit} left)</button></div>` : '');

  $$('#awho .pchip').forEach(b => b.onclick = () => setParams({ who: b.dataset.v, limit: '' }, true));
  segHandler('#akind', v => setParams({ kind: v, limit: '' }, true));
  segHandler('#arange', v => setParams({ range: v === '30' ? '' : v, limit: '' }, true));
  $('#ashort').onchange = e => setParams({ short: e.target.checked ? '1' : '' }, true);
  const more = $('#amore');
  if (more) more.onclick = () => { S._libraryLive = true; setParams({ limit: limit + 150 }, true); };
}

// ------------------------------------------------------------------ view: cleanup
function viewCleanup(el, r) {
  const days = +(r.params.days || 60);
  const cutoff = new Date(Date.now() - days * DAY).toISOString();
  const items = S.data.items;
  const done = items.filter(i => i._fin > 0 && i._part === 0 && (i._lastAny || '') < cutoff);
  const never = items.filter(i => i._started === 0 && !i._histLast && (i.added || '') < cutoff);
  const stalled = items.filter(i => i._part > 0 && i._fin === 0 && (i._lastAny || '') < cutoff);
  const groups = [
    ['done', 'Everyone who started it finished', 'Somebody finished it, nobody is mid-way, and no one has played it since.', done],
    ['never', 'Never started', `In the library for more than ${days} days and nobody has pressed play.`, never],
    ['stalled', 'Abandoned', 'Started but never finished, and not touched since.', stalled],
  ];
  const row = it => {
    const fin = S.users.filter(u => it.watch[u.id]?.status === 'watched');
    return `<div class="crow" data-go="${titleHref(it.id)}">${poster(it, 100)}
      <div style="min-width:0"><div class="t">${esc(it.name)} <span class="faint">${it.year || ''}</span></div>
        <div class="m">${typeLabel(it)} · added ${esc(fmtDate(it.added, true))} · ${it._lastAny ? `last played ${esc(rel(it._lastAny))}` : 'never played'}</div></div>
      <div class="who">${fin.length ? `<span class="av-row" title="Finished by ${esc(fin.map(u => u.name).join(', '))}">${fin.map(u => avatar(u, 22)).join('')}</span>` : ''}</div>
      <div class="size">${S.feat.sizes ? fmtSize(it.size) : ''}</div></div>`;
  };
  el.innerHTML = pageHead('Cleanup', `Candidates for freeing up disk space, ${S.feat.sizes ? 'biggest' : 'oldest'} first`,
    `<div class="row"><span class="muted" style="font-size:13px">Not played in</span><div class="seg" id="cdays">${[30, 60, 90, 180].map(v => `<button data-v="${v}" class="${days === v ? 'on' : ''}">${v} days</button>`).join('')}</div></div>`) +
    `<div class="clean-sum">${groups.map(([k, t, , list]) => `<a class="card tile" href="#c-${k}" data-jump="c-${k}" style="text-decoration:none">
        <div class="label">${t}</div><div class="value">${sizeOrCount(list)}</div>
        <div class="foot">${S.feat.sizes ? plural(list.length, 'title') : '&nbsp;'}</div></a>`).join('')}</div>
    <div class="note mt16">${ICON.info}<span>This page only makes suggestions and never deletes anything. Remove titles in Jellyfin or in whatever manages your library (Radarr, Sonarr, Maintainerr, …).</span></div>` +
    groups.map(([k, t, desc, list]) => `<div class="section" id="c-${k}"><div class="section-head"><div><h2>${t}</h2><div class="muted" style="font-size:13px">${desc}</div></div>
      <span class="muted num">${sizeOrCount(list)}</span></div>
      ${list.length ? `<div class="card">${[...list].sort(S.feat.sizes ? by(i => i.size || 0, -1) : by(i => i.added || '')).map(row).join('')}</div>` : `<div class="card">${empty('Nothing to clean up here')}</div>`}</div>`).join('');
  segHandler('#cdays', v => setParams({ days: v === '60' ? '' : v }, true));
  $$('[data-jump]').forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.jump).scrollIntoView({ behavior: 'smooth' }); });
}

// ------------------------------------------------------------------ drawer
function syncDrawer() {
  const id = S.route.params.t;
  const it = id && S.idx[id];
  const dr = $('#drawer'), scrim = $('#scrim');
  if (!it) {
    if (!dr.hidden) { dr.hidden = true; scrim.hidden = true; document.body.style.overflow = ''; S._drawerReturn?.focus?.(); }
    return;
  }
  if (dr.dataset.id === id && !dr.hidden) return;
  if (dr.hidden) S._drawerReturn = document.activeElement;
  dr.dataset.id = id;
  const plays = S.history.filter(h => h.top === id);
  const watchTime = sum(plays.map(h => h.seconds));
  const link = jfLink(id);
  const meta = [it.year, typeLabel(it),
    it.type === 'show' ? (it.episodes ? plural(it.episodes, 'episode') : '') : (it.runtime ? fmtDur(it.runtime * 60) : ''),
    it.certification, it.rating ? `<span class="row" style="gap:3px;display:inline-flex;color:var(--warn-text)">${ICON.star.replace('<svg', '<svg style="width:13px;height:13px"')}${it.rating.toFixed(1)}</span>` : ''].filter(Boolean);
  dr.innerHTML = `<div class="d-hero">${it.backdrop ? `<img alt="" src="${imgUrl(it.id, 'Backdrop', 1100, it.backdrop)}" onload="this.classList.add('loaded')" onerror="this.remove()">` : ''}
      <button class="d-close" id="dclose" aria-label="Close">${ICON.close}</button></div>
    <div class="d-head">${poster(it, 300)}<div><h2 id="drawerTitle">${esc(it.name)}</h2><div class="d-meta">${meta.map(m => `<span>${m}</span>`).join('<span class="faint">·</span>')}</div></div></div>
    <div class="d-body">
      ${it.genres.length ? `<div class="genres">${it.genres.map(g => `<a class="chip" href="#/library?genre=${encodeURIComponent(g)}" style="text-decoration:none">${esc(g)}</a>`).join('')}</div>` : ''}
      ${it.overview ? `<p class="overview clamp" id="dover" title="Click to expand">${esc(it.overview)}</p>` : ''}
      <div><h3>Who has seen it</h3>${S.users.map(u => {
        const w = it.watch[u.id] || { status: 'none' };
        const pct = w.status === 'watched' ? 100 : it.type === 'show' ? (w.total ? 100 * w.seen / w.total : 0) : (w.percent || 0);
        return `<div class="who-row" style="${pc(u)}">${avatar(u, 30)}
          <div><div class="row" style="gap:10px"><a class="nm" href="#/people/${u.id}" style="text-decoration:none">${esc(u.name)}</a>${stateLabel(w, it)}</div>
            ${w.status !== 'none' ? `<div class="progress"><div style="width:${pct}%"></div></div>` : ''}</div>
          <div class="when">${w.last ? esc(rel(w.last)) : ''}</div></div>`;
      }).join('')}</div>
      ${plays.length ? `<div><h3>Play history · ${fmtDur(watchTime)} total</h3><div style="margin:0 -4px">${plays.slice(0, 15).map(h => {
        const u = S.userById[h.user];
        return `<div class="ev" style="grid-template-columns:30px 1fr auto"><span>${avatar(u, 26)}</span>
          <div style="min-width:0"><div class="ttl" style="font-weight:550">${h.episode ? esc(h.episode) : esc(u.name)}</div>
          <div class="sub">${h.episode ? esc(u.name) + ' · ' : ''}${esc(fmtDate(h.d))} ${esc(fmtTime(h.d))} · ${esc(h.device || h.client || '')}</div></div>
          <span class="dur muted">${fmtDur(h.seconds)}</span></div>`;
      }).join('')}${plays.length > 15 ? `<div class="faint" style="padding:6px 4px">+ ${plays.length - 15} older sessions</div>` : ''}</div></div>` : ''}
      <div><h3>Details</h3><dl class="facts-grid">
        ${S.feat.sizes ? `<dt>Size on disk</dt><dd>${fmtSize(it.size)}</dd>` : ''}
        <dt>Added</dt><dd>${esc(fmtDate(it.added, true))}</dd>
        <dt>Last played</dt><dd>${it._lastAny ? esc(rel(it._lastAny)) : 'never'}</dd>
        <dt>Finished by</dt><dd>${it._fin === S.users.length ? 'everyone' : `${it._fin} of ${S.users.length}`}</dd></dl></div>
      <div class="d-actions">${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">${ICON.play}Open in Jellyfin</a>` : ''}
        <button class="btn" id="dcopy">${ICON.ext}Copy link</button></div>
    </div>`;
  dr.hidden = false; scrim.hidden = false; document.body.style.overflow = 'hidden';
  dr.scrollTop = 0;
  $('#dclose').onclick = closeDrawer;
  $('#dclose').focus({ preventScroll: true });
  const ov = $('#dover'); if (ov) ov.onclick = () => ov.classList.toggle('clamp');
  $('#dcopy').onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copy failed'); }
  };
}
function closeDrawer() {
  const { t, ...rest } = S.route.params;
  location.hash = buildHash(S.route.path, rest);
}

// ------------------------------------------------------------------ tooltip / toast / chrome
let tipEl;
document.addEventListener('pointerover', e => {
  const t = e.target.closest('[data-tip]');
  if (!t) { if (tipEl) { $('#tooltip').hidden = true; tipEl = null; } return; }
  if (t === tipEl) return;
  tipEl = t;
  const tip = $('#tooltip');
  tip.innerHTML = t.dataset.tip;
  tip.hidden = false;
  placeTip(t);
});
function placeTip(t) {
  const tip = $('#tooltip'), r = t.getBoundingClientRect(), tr = tip.getBoundingClientRect();
  let x = r.left + r.width / 2 - tr.width / 2, y = r.top - tr.height - 10;
  if (y < 8) y = r.bottom + 10;
  x = Math.max(8, Math.min(x, innerWidth - tr.width - 8));
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
document.addEventListener('scroll', () => { $('#tooltip').hidden = true; tipEl = null; }, true);

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}
function tickUpdated() {
  if (!S.loadedAt || !S.data) return;
  const gen = new Date(S.data.generated);
  $('#updated').textContent = `Updated ${rel(gen)}`;
  $('#refreshBtn').title = `Data from ${gen.toLocaleString()} — click to refresh (R)`;
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem('ww-theme', t);
  $('#themeBtn').innerHTML = t === 'light' ? ICON.moon : ICON.sun;
  $('meta[name=theme-color]').content = t === 'light' ? '#e3e8ee' : '#142030';
}

// event delegation for clickable rows that aren't anchors
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g && !e.target.closest('a,button')) location.hash = g.dataset.go;
});
$('#scrim').onclick = closeDrawer;
$('#refreshBtn').onclick = () => load(true);
$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  if (e.key === 'Escape') {
    if (!$('#drawer').hidden) { closeDrawer(); return; }
    if (typing) e.target.blur();
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') {
    e.preventDefault();
    if (S.route.path[0] !== 'library') { location.hash = '#/library'; setTimeout(() => $('#lq')?.focus(), 50); }
    else $('#lq')?.focus();
  } else if (e.key === 'r') load(true);
});
window.addEventListener('hashchange', () => render(false));

// init
setTheme(document.documentElement.dataset.theme ||
  (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
$('#view').innerHTML = `<div class="skel" style="height:44px;width:240px;margin-bottom:24px"></div>
  <div class="tiles">${'<div class="skel" style="height:112px"></div>'.repeat(4)}</div>
  <div class="skel" style="height:260px;margin-top:34px"></div>`;
load(false);
setInterval(tickUpdated, 30000);
setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - S.loadedAt > 5 * 60000) load(false); }, 60000);
