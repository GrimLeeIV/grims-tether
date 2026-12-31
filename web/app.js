'use strict';
/* Grim's Tether web client: trackpad, keyboard, remote, files, cast, screen, host panel. */

// =====================================================================================
// Helpers
// =====================================================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const q = (o) => new URLSearchParams(o).toString();
const join = (a, b) => (a ? a + '/' + b : b);
const isTouch = matchMedia('(pointer: coarse)').matches;
const isAndroid = /Android/i.test(navigator.userAgent);
// iPads say they are Macs; only the touch screen gives them away.
const isIPad = /iPad/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isIOS = isIPad || /iPhone|iPod/i.test(navigator.userAgent);
const MEDIA = ['image', 'video', 'audio'];

const ICONS = {
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  remote: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="8" r="2"/><path d="M10 14h.01M14 14h.01M10 17h.01M14 17h.01"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  folderUp: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 16v-5M9.5 13.5L12 11l2.5 2.5"/>',
  folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
  cast: '<path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4M2 20h.01"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  settings: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  upload: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 9a4 4 0 0 1 0 8"/><path d="M12 12v9M8 15l4-4 4 4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  select: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12l3 3 5-6"/>',
  external: '<path d="M14 3h7v7M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  next: '<path d="M5 4l10 8-10 8zM19 5v14"/>',
  prev: '<path d="M19 20L9 12l10-8zM5 19V5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  volUp: '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  volDown: '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  video: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  text: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  archive: '<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  radar: '<path d="M5 12.5a7 7 0 0 1 14 0M8.5 12.5a3.5 3.5 0 0 1 7 0"/><circle cx="12" cy="17" r="2"/>',
  tv: '<rect x="2" y="7" width="20" height="13" rx="2"/><path d="M17 2l-5 5-5-5"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  sort: '<path d="M3 6h18M6 12h12M10 18h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  win: '<path d="M3 5.5l7.5-1v7H3zM12.5 4.2L21 3v8.5h-8.5zM3 12.5h7.5v7L3 18.5zM12.5 12.5H21V21l-8.5-1.2z"/>',
  alttab: '<rect x="3" y="5" width="13" height="10" rx="2"/><path d="M8 19h11a2 2 0 0 0 2-2V9"/>',
  enter: '<path d="M20 4v7a4 4 0 0 1-4 4H4M9 10l-5 5 5 5"/>',
  backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM18 9l-6 6M12 9l6 6"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  chevUp: '<path d="M18 15l-6-6-6 6"/>',
  chevDown: '<path d="M6 9l6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  slideshow: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M10 8.5v5l4-2.5zM8 21h8"/>',
  fullscreen: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const kindIcon = (k) => ({ image: 'image', video: 'video', audio: 'audio', text: 'text', pdf: 'text', archive: 'archive', dir: 'folder' }[k] || 'file');

function fmtSize(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  const d = i > 0 && n < 10 ? 1 : 0;
  return n.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }) + ' ' + u[i];
}
const fmtDate = (ms) => new Date(ms).toLocaleDateString(LOCALE, { year: 'numeric', month: 'short', day: 'numeric' });
function fmtTime(s) {
  s = Math.max(0, Math.floor(s || 0));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
}

function guessName() {
  const ua = navigator.userAgent;
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (m && m[1].trim() !== 'K') return m[1].trim();
  if (/Android/i.test(ua)) return 'Android device';
  if (isIPad) return 'iPad';
  if (isIOS) return 'iPhone';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/CrOS/i.test(ua)) return 'Chromebook';
  if (/TV|Tizen|Web0S/i.test(ua)) return 'TV';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'My device';
}

// =====================================================================================
// State, settings, API
// =====================================================================================
const DEFAULTS = {
  name: '', lang: '', sens: 1.6, accel: 1, scroll: 1, scrollBar: false, natural: true, tapClick: true, haptics: true,
  startScreen: false, view: 'grid', sort: 'name', accent: '#8B5CF6', surface: 'Midnight', typeface: 'Studio', castTarget: '',
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem('tether-settings') || '{}') || {}; } catch (e) { saved = {}; }
const S = {
  set: Object.assign({}, DEFAULTS, saved),
  me: null, ws: null, myId: '', clients: [], started: false,
  root: '', path: '', items: [], loaded: false, sel: new Set(), selecting: false,
  view: '', castState: {}, mods: new Set(),
};
function saveSet() { localStorage.setItem('tether-settings', JSON.stringify(S.set)); window.TETHER_THEME.apply(S.set); }

async function api(path, { json, method } = {}) {
  const o = { method: method || (json !== undefined ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
  if (json !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(json); }
  if (o.method !== 'GET') o.headers['X-Tether'] = '1';
  let r;
  try { r = await fetch(path, o); } catch (e) { throw new Error(L("Can't reach the PC. Is Grim's Tether running?")); }
  let data = null;
  try { data = await r.json(); } catch (e) { /* empty body */ }
  if (!r.ok) {
    if (r.status === 401 && S.started) showPair();
    const err = new Error((data && data.error && trPc(data.error)) || `${r.status} ${r.statusText}`);
    err.status = r.status;
    throw err;
  }
  return data;
}

function toast(msg, { err = false, actions = [], ms = 3200 } = {}) {
  const el = h(`<div class="toast ${err ? 'err' : ''}"><div class="grow">${esc(msg)}</div><div class="acts"></div></div>`);
  for (const a of actions) {
    const b = h(`<button class="btn">${esc(a.label)}</button>`);
    b.onclick = () => { el.remove(); a.fn(); };
    $('.acts', el).append(b);
  }
  $('#toasts').append(el);
  setTimeout(() => el.remove(), actions.length ? 20000 : ms);
  while ($('#toasts').children.length > 4) $('#toasts').firstElementChild.remove();
}
const fail = (e) => toast((e && e.message) || String(e), { err: true, ms: 5000 });
const buzz = (ms) => { if (S.set.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } };

// =====================================================================================
// Overlays + history (Android back button closes the top overlay / goes up a folder)
// =====================================================================================
const Overlay = {
  stack: [], after: null,
  push(close) { this.stack.push(close); history.pushState(Object.assign({}, history.state, { overlay: this.stack.length }), ''); },
  pop(after) {
    if (!this.stack.length) { if (after) after(); return; }
    this.after = after || null;
    history.back();
  },
};
window.addEventListener('popstate', (e) => {
  if (Overlay.stack.length) {
    const close = Overlay.stack.pop();
    close();
    const a = Overlay.after; Overlay.after = null;
    if (a) a();
    return;
  }
  const st = e.state || {};
  if (st.view === 'files' && st.r != null && (st.r !== S.root || st.p !== S.path)) loadDir(st.r, st.p, false);
  if (st.view && st.view !== S.view) show(st.view);
});

// =====================================================================================
// Boot & pairing
// =====================================================================================
async function boot() {
  let r, d = {};
  try {
    r = await fetch('/api/me', { credentials: 'same-origin' });
    d = await r.json().catch(() => ({}));
  } catch (e) {
    document.body.innerHTML = `<p style="padding:24px;color:#8A90A6">${L("Can't reach the PC. Retrying…")}</p>`;
    setTimeout(() => location.reload(), 3000);
    return;
  }
  if (r.status === 401) { showPair(d.host); return; }
  if (!r.ok) { setTimeout(boot, 3000); return; }
  S.me = d;
  startApp();
}

// Plain http straight over the local network. Tailscale encrypts by itself, whichever address is used.
function plainLan() {
  const n = location.hostname;
  return location.protocol === 'http:' && /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n);
}

function showPair(host) {
  if (S.ws) { S.ws.onclose = null; try { S.ws.close(); } catch (e) { /* ignore */ } S.ws = null; }
  $('#app').hidden = true;
  $('#screen').hidden = true;
  $('#pair').hidden = false;
  if (host) $('#pair-host').textContent = host;
  $('#pair-plain').hidden = !plainLan();
  const m = location.hash.match(/pair=(\d{6})/);
  if (m) $('#pair-code').value = m[1];
  if (!$('#pair-name').value) $('#pair-name').value = S.set.name || guessName();
  if (!m) setTimeout(() => $('#pair-code').focus(), 50);
}

async function doPair() {
  const code = $('#pair-code').value.replace(/\D/g, '');
  const name = $('#pair-name').value.trim() || guessName();
  const err = $('#pair-err');
  err.hidden = true;
  if (code.length !== 6) { err.textContent = L('The code has 6 digits.'); err.hidden = false; return; }
  $('#pair-go').disabled = true;
  try {
    const me = await api('/api/pair', { json: { code, name } });
    S.set.name = name; saveSet();
    history.replaceState(null, '', location.pathname + location.search);
    if (S.started) { location.reload(); return; }
    S.me = me;
    startApp();
  } catch (e) {
    err.textContent = e.message; err.hidden = false;
  } finally { $('#pair-go').disabled = false; }
}
$('#pair-go').onclick = doPair;
$('#pair-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') doPair(); });
$('#pair-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') doPair(); });

function startApp() {
  if (S.started) return;
  S.started = true;
  $('#pair').hidden = true;
  $('#app').hidden = false;
  document.body.classList.toggle('admin', !!S.me.device.admin);
  if (!S.set.name) { S.set.name = S.me.device.name; saveSet(); }
  document.title = "Grim's Tether · " + S.me.host;

  buildTabs();
  buildMouse();
  buildKeyboard();
  buildRemote();
  setupFiles();
  connect();

  const hash = location.hash.slice(1);
  const views = ['mouse', 'remote', 'files', 'cast', 'capture', 'host', 'settings'];
  const first = views.includes(hash) ? hash : (isTouch ? 'mouse' : 'files');
  show(first);
  if (hash === 'screen' || S.set.startScreen) Screen.enter(false);
  if (S.me.input === false) padWarn(S.me.inputProblem);

  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function padWarn(msg) {
  const w = $('#pad-warn');
  w.textContent = L('Mouse control is off on the PC: {why}', { why: msg ? trPc(msg) : L('unknown reason') });
  w.hidden = false;
}

// =====================================================================================
// Tabs & views
// =====================================================================================
const TABS = { mouse: ['mouse', 'Mouse'], kbd: ['keyboard', 'Keys'], remote: ['remote', 'Remote'], files: ['folder', 'Files'], cast: ['cast', 'Cast'], capture: ['camera', 'Capture'], host: ['monitor', 'This PC'], settings: ['settings', ''] };

function buildTabs() {
  for (const b of $$('#tabs button')) {
    const key = b.dataset.view || b.dataset.toggle;
    const [icon, label] = TABS[key];
    b.innerHTML = ic(icon) + (label ? `<span class="lbl">${L(label)}</span>` : '');
    if (b.dataset.view) b.onclick = () => show(b.dataset.view);
    else {
      // keep the hidden input focused when tapping the toggle
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.onclick = () => { if (S.view !== 'mouse') show('mouse'); setKbd($('#kbd').hidden); };
    }
  }
}

function show(v) {
  if (v === 'host' && !S.me.device.admin) v = 'files';
  const prev = S.view;
  S.view = v;
  for (const x of $$('.view')) x.classList.toggle('on', x.id === 'v-' + v);
  for (const b of $$('#tabs [data-view]')) b.classList.toggle('on', b.dataset.view === v);
  if (v !== 'mouse') setKbd(false);
  history.replaceState(Object.assign({}, history.state, { view: v, r: S.root, p: S.path }), '', '#' + v);
  if (v === 'files' && !S.loaded) loadDir(S.root || S.me.roots[0], '', false);
  if (v === 'cast') Cast.render(); else Cast.leave();
  if (v === 'capture') Capture.render(); else Capture.leave();
  if (v === 'host') Host.open(); else if (prev === 'host') Host.close();
  if (v === 'settings') renderSettings();
}

// =====================================================================================
// Live connection
// =====================================================================================
let backoff = 500;
function connect() {
  if (S.ws && S.ws.readyState <= 1) return;
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  S.ws = ws;
  setDot('');
  ws.onopen = () => { backoff = 500; setDot('ok'); hello(); };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
  ws.onclose = async () => {
    if (S.ws !== ws) return;
    S.ws = null;
    setDot('bad');
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin' });
      if (r.status === 401) { showPair(); return; }
    } catch (e) { /* PC unreachable; retry below */ }
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 8000);
  };
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.started && (!S.ws || S.ws.readyState > 1)) { backoff = 500; connect(); }
});
function setDot(st) {
  const d = $('#dot');
  d.className = 'dot ' + st;
  d.title = st === 'ok' ? L('Connected to {name}', { name: S.me.host }) : st === 'bad' ? L('Disconnected, retrying…') : L('Connecting…');
}
function send(m) {
  if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(m)); return true; }
  return false;
}
function hello() { send({ t: 'hello', name: S.set.name || S.me.device.name, screen: Screen.on, kind: isTouch ? 'phone' : 'pc' }); }

function onMsg(m) {
  switch (m.t) {
    case 'welcome': S.myId = m.id; if (!m.input) padWarn(m.inputProblem); else $('#pad-warn').hidden = true; break;
    case 'clients': S.clients = m.list || []; Cast.onClients(); Host.onClients(); Capture.onClients(); break;
    case 'cam': Capture.onCmd(m); break;
    case 'camstate': Capture.onState(m); break;
    case 'camframe': Capture.onFrame(m); break;
    case 'toast': toast(trPc(m.msg)); break;
    case 'err': fail(trPc(m.msg)); break;
    case 'play': Screen.play(m); break;
    case 'ctl': Screen.ctl(m); break;
    case 'state': S.castState[m.id] = m; Cast.updateNp(); break;
    case 'dlnaState': S.castState[m.id] = m.state; Cast.updateNp(); break;
    case 'offer': onOffer(m); break;
  }
}

// Pressable: fires on release (or repeats while held), never steals focus from the keyboard.
function pressable(el, fire, { repeat = false } = {}) {
  let timer = 0, rep = 0, fired = false;
  const stop = () => { clearTimeout(timer); clearInterval(rep); timer = rep = 0; el.classList.remove('down'); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    fired = false;
    el.classList.add('down');
    if (repeat) timer = setTimeout(() => { fired = true; fire(); rep = setInterval(fire, 70); }, 380);
  });
  el.addEventListener('pointerup', () => { const was = fired; stop(); if (!was) fire(); fired = false; });
  el.addEventListener('pointercancel', () => { stop(); fired = false; });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { stop(); fired = true; } });
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

// =====================================================================================
// Trackpad
// =====================================================================================
function buildMouse() {
  const pad = $('#pad'), hint = $('#pad-hint');
  if (localStorage.getItem('tether-pad-used')) hint.classList.add('gone');
  const ptrs = new Map();
  const acc = { x: 0, y: 0, sx: 0, sy: 0 };
  let g = null, raf = 0, inert = 0;

  const open = () => S.ws && S.ws.readyState === 1;
  function flush() {
    raf = 0;
    if (!open()) { acc.x = acc.y = acc.sx = acc.sy = 0; return; }
    if (S.ws.bufferedAmount > 32768) { queue(); return; } // slow link: send one bigger step later
    const mx = Math.trunc(acc.x), my = Math.trunc(acc.y);
    if (mx || my) { send({ t: 'm', x: mx, y: my }); acc.x -= mx; acc.y -= my; }
    const sx = Math.trunc(acc.sx), sy = Math.trunc(acc.sy);
    if (sx || sy) { send({ t: 's', x: sx, y: sy }); acc.sx -= sx; acc.sy -= sy; }
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(flush); };
  const gain = (dist, dt) => {
    const v = dist / Math.max(dt, 1); // px per ms
    return S.set.sens * (1 + S.set.accel * Math.min(Math.max(v - 0.15, 0) * 1.4, 3));
  };
  function addScroll(dx, dy) {
    const k = 3 * S.set.scroll, nat = S.set.natural ? 1 : -1;
    if (Math.abs(dx) > Math.abs(dy) * 1.5) acc.sx += -dx * k * nat;
    else acc.sy += dy * k * nat;
  }
  function stopInertia() { if (inert) cancelAnimationFrame(inert); inert = 0; }
  function startInertia(vx, vy) {
    let fx = vx, fy = vy;
    const step = () => {
      fx *= 0.93; fy *= 0.93;
      if (Math.abs(fx) < 0.6 && Math.abs(fy) < 0.6) { inert = 0; return; }
      acc.sx += fx; acc.sy += fy; flush();
      inert = requestAnimationFrame(step);
    };
    inert = requestAnimationFrame(step);
  }

  pad.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  pad.addEventListener('mousedown', (e) => e.preventDefault());
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    stopInertia();
    if (!hint.classList.contains('gone')) { hint.classList.add('gone'); localStorage.setItem('tether-pad-used', '1'); }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    pad.classList.add('active');
    if (ptrs.size === 1 || !g) {
      g = { n: 1, max: 1, t0: e.timeStamp, moved: 0, drag: false, vx: 0, vy: 0, last: e.timeStamp };
      g.hold = setTimeout(() => {
        if (g && g.max === 1 && g.moved < 10 && !g.drag) { g.drag = true; send({ t: 'b', b: 'l', d: true }); pad.classList.add('grab'); buzz(25); }
      }, 420);
    } else {
      g.n = ptrs.size; g.max = Math.max(g.max, g.n); clearTimeout(g.hold);
    }
  });

  pad.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p || !g) return;
    let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    if (!evs.length) evs = [e];
    for (const ev of evs) {
      const dx = ev.clientX - p.x, dy = ev.clientY - p.y, dt = ev.timeStamp - p.t;
      p.x = ev.clientX; p.y = ev.clientY; p.t = ev.timeStamp;
      const dist = Math.hypot(dx, dy);
      if (!dist) continue;
      g.moved += dist;
      if (g.moved > 10) clearTimeout(g.hold);
      if ((ptrs.size === 1 && g.max === 1) || g.drag) {
        const k = gain(dist, dt);
        acc.x += dx * k; acc.y += dy * k;
      } else if (ptrs.size >= 2) {
        const share = 1 / ptrs.size;
        const bx = acc.sx, by = acc.sy;
        addScroll(dx * share, dy * share);
        const span = Math.max(dt, 1);
        g.vx = 0.7 * g.vx + 0.3 * ((acc.sx - bx) / span);
        g.vy = 0.7 * g.vy + 0.3 * ((acc.sy - by) / span);
        g.last = ev.timeStamp;
      }
    }
    queue();
  });

  function up(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (!g) return;
    g.n = ptrs.size;
    if (ptrs.size > 0) return;
    clearTimeout(g.hold);
    const dur = e.timeStamp - g.t0;
    if (g.drag) { send({ t: 'b', b: 'l', d: false }); pad.classList.remove('grab'); }
    else if (e.type !== 'pointercancel') {
      if (g.max === 1 && dur < 260 && g.moved < 12) { if (S.set.tapClick) { send({ t: 'c', b: 'l' }); buzz(8); } }
      else if (g.max === 2 && dur < 320 && g.moved < 24) { send({ t: 'c', b: 'r' }); buzz(14); }
      else if (g.max >= 3 && dur < 420 && g.moved < 40) { send({ t: 'c', b: 'm' }); buzz(14); }
      else if (g.max >= 2 && e.timeStamp - g.last < 80 && Math.hypot(g.vx, g.vy) > 0.08) startInertia(g.vx * 16, g.vy * 16);
    }
    g = null;
    pad.classList.remove('active');
  }
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);

  // L / R buttons: real press-and-hold, so you can hold L and drag on the pad.
  for (const [id, b] of [['#btn-l', 'l'], ['#btn-r', 'r']]) {
    const el = $(id);
    let held = false;
    const release = () => { if (held) { held = false; send({ t: 'b', b, d: false }); el.classList.remove('down'); } };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } held = true; send({ t: 'b', b, d: true }); el.classList.add('down'); buzz(8); });
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // Scroll bar down the right side (optional, replaces the wheel). A flick keeps rolling.
  const bar = $('#vscroll'), ridges = $('i', bar);
  let by = null, bv = 0, bLast = 0, bOffset = 0;
  bar.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  bar.addEventListener('contextmenu', (e) => e.preventDefault());
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (by) return; // one finger drives it
    try { bar.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    stopInertia(); by = { id: e.pointerId, y: e.clientY }; bv = 0; bLast = e.timeStamp; bar.classList.add('active');
  });
  bar.addEventListener('pointermove', (e) => {
    if (!by || e.pointerId !== by.id) return;
    const dy = e.clientY - by.y; by.y = e.clientY;
    if (!dy) return;
    const before = acc.sy;
    addScroll(0, dy * 1.4);
    bv = 0.7 * bv + 0.3 * ((acc.sy - before) / Math.max(e.timeStamp - bLast, 1));
    bLast = e.timeStamp;
    bOffset = (bOffset + dy) % 14;
    ridges.style.backgroundPositionY = bOffset + 'px';
    queue();
  });
  const barEnd = (e) => {
    if (!by || e.pointerId !== by.id) return;
    by = null; bar.classList.remove('active');
    if (e.type === 'pointerup' && e.timeStamp - bLast < 80 && Math.abs(bv) > 0.08) startInertia(0, bv * 16);
  };
  bar.addEventListener('pointerup', barEnd);
  bar.addEventListener('pointercancel', barEnd);
  applyMouseLayout();

  // Scroll wheel strip
  const wheel = $('#wheel');
  let wy = null, wOffset = 0;
  wheel.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); try { wheel.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } wy = e.clientY; stopInertia(); wheel.classList.add('active'); });
  wheel.addEventListener('pointermove', (e) => {
    if (wy == null) return;
    const dy = e.clientY - wy; wy = e.clientY;
    addScroll(0, dy * 1.4);
    wOffset = (wOffset + dy) % 12;
    for (const i of $$('i', wheel)) i.style.transform = `translateY(${wOffset}px)`;
    queue();
  });
  const wEnd = () => { wy = null; wheel.classList.remove('active'); };
  wheel.addEventListener('pointerup', wEnd);
  wheel.addEventListener('pointercancel', wEnd);
}

function applyMouseLayout() { $('#v-mouse').classList.toggle('sidebar', !!S.set.scrollBar); }

// =====================================================================================
// Keyboard
// =====================================================================================
const SENT = '\u00b7\u00b7'; // sentinel text so Backspace on an "empty" field still reaches the PC
let kbLast = SENT, composing = false;

function buildKeyboard() {
  const row = $('#krow'), kbin = $('#kbin');
  const keys = [
    ['type', ic('keyboard'), 'typing'], ['Esc'], ['Tab'], ['Ctrl', 'Ctrl', 'mod'], ['Alt', 'Alt', 'mod'], ['Shift', 'Shift', 'mod'], ['Win', ic('win'), 'mod'],
    ['Enter', ic('enter'), 'wide'], ['Backspace', ic('backspace'), 'wide'],
    ['Left', '←'], ['Up', '↑'], ['Down', '↓'], ['Right', '→'],
    ['Home'], ['End'], ['PageUp', 'PgUp'], ['PageDown', 'PgDn'], ['Delete', 'Del'], ['Insert', 'Ins'], ['PrintScreen', 'PrtSc'],
    ...Array.from({ length: 12 }, (_, i) => ['F' + (i + 1)]),
  ];
  const repeatable = new Set(['Backspace', 'Left', 'Up', 'Down', 'Right', 'Delete', 'PageUp', 'PageDown']);
  for (const [k, label, cls] of keys) {
    const el = h(`<div class="key ${cls || ''}" role="button" data-k="${k}">${label || k}</div>`);
    row.append(el);
    if (k === 'type') pressable(el, () => { kbin.focus({ preventScroll: true }); kbReset(); });
    else if (cls === 'mod') pressable(el, () => { S.mods.has(k) ? S.mods.delete(k) : S.mods.add(k); el.classList.toggle('on', S.mods.has(k)); buzz(6); });
    else pressable(el, () => { sendKey(k); buzz(6); }, { repeat: repeatable.has(k) });
  }

  kbin.addEventListener('compositionstart', () => { composing = true; });
  kbin.addEventListener('compositionend', () => { composing = false; setTimeout(() => { if (!composing) kbMaybeReset(); }, 0); });
  kbin.addEventListener('input', onKbInput);
  kbin.addEventListener('keydown', (e) => {
    const map = { Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
      Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete', Insert: 'Insert' };
    let k = map[e.key] || (/^F\d{1,2}$/.test(e.key) ? e.key : null);
    if (!k && (e.ctrlKey || e.altKey || e.metaKey) && e.key.length === 1) k = e.key.toLowerCase();
    if (!k) return;
    e.preventDefault();
    const mods = new Set(S.mods);
    if (e.ctrlKey) mods.add('Ctrl');
    if (e.altKey) mods.add('Alt');
    if (e.metaKey) mods.add('Win');
    if (e.shiftKey && k.length > 1) mods.add('Shift');
    send({ t: 'k', k, m: [...mods] });
    clearMods();
    if (k === 'Enter') kbReset();
  });
  kbin.addEventListener('blur', () => $$('#krow .typing').forEach((x) => x.classList.remove('on')));
}

function setKbd(open) {
  const panel = $('#kbd'), kbin = $('#kbin');
  panel.hidden = !open;
  const t = $('#tabs [data-toggle=kbd]');
  if (t) t.classList.toggle('on', open);
  if (open) { kbReset(); kbin.focus({ preventScroll: true }); }
  else { kbin.blur(); clearMods(); }
}
function kbReset() {
  const kbin = $('#kbin');
  kbin.value = SENT; kbLast = SENT;
  try { kbin.setSelectionRange(SENT.length, SENT.length); } catch (e) { /* ignore */ }
}
function kbMaybeReset() {
  const v = $('#kbin').value;
  if (!v.startsWith(SENT) || v.length > 30 || /\s$/.test(v)) kbReset();
}
function onKbInput() {
  const v = $('#kbin').value;
  if (v === kbLast) return;
  // What changed since last time: anything removed becomes Backspace, anything added is typed.
  let i = 0;
  const n = Math.min(v.length, kbLast.length);
  while (i < n && v.charCodeAt(i) === kbLast.charCodeAt(i)) i++;
  if (i > 0) { const c = kbLast.charCodeAt(i - 1); if (c >= 0xd800 && c <= 0xdbff) i--; }
  const removed = [...kbLast.slice(i)].length;
  const added = v.slice(i).split('\u00b7').join('');
  for (let k = 0; k < removed; k++) send({ t: 'k', k: 'Backspace', m: [] });
  if (added) typeText(added);
  kbLast = v;
  if (!composing) kbMaybeReset();
}
function typeText(s) {
  if (S.mods.size) {
    for (const ch of s) send({ t: 'k', k: ch.toLowerCase(), m: [...S.mods] });
    clearMods();
  } else send({ t: 'txt', s });
}
function sendKey(k) { send({ t: 'k', k, m: [...S.mods] }); clearMods(); }
function clearMods() { S.mods.clear(); $$('#krow .mod').forEach((x) => x.classList.remove('on')); }

// =====================================================================================
// Remote
// =====================================================================================
function buildRemote() {
  const v = $('#v-remote');
  const btn = (attrs, icon, label) => `<div class="rbtn" role="button" ${attrs}>${ic(icon)}<span>${label}</span></div>`;
  v.innerHTML = `<div class="panel">
    <div class="card"><h3>${ic('audio')} ${L('Media')}</h3><div class="rgrid">
      ${btn('data-k="Prev"', 'prev', L('Previous'))}${btn('data-k="PlayPause"', 'play', L('Play / pause'))}${btn('data-k="Next"', 'next', L('Next'))}
      ${btn('data-k="Stop"', 'stop', L('Stop'))}${btn('data-k="VolumeDown" data-rep', 'volDown', L('Vol −'))}${btn('data-k="Mute"', 'mute', L('Mute'))}${btn('data-k="VolumeUp" data-rep', 'volUp', L('Vol +'))}
    </div></div>
    <div class="split">
      <div class="card"><h3>${ic('remote')} ${L('Navigate')}</h3>
        <div class="dpad">
          <div></div>${btn('data-k="Up" data-rep', 'chevUp', '')}<div></div>
          ${btn('data-k="Left" data-rep', 'left', '')}<div class="rbtn ok" role="button" data-k="Enter">OK</div>${btn('data-k="Right" data-rep', 'right', '')}
          <div></div>${btn('data-k="Down" data-rep', 'chevDown', '')}<div></div>
        </div>
        <div class="rgrid" style="margin-top:10px">
          ${btn('data-k="Esc"', 'x', 'Esc')}${btn('data-k="Space"', 'pause', L('Space'))}${btn('data-k="Backspace" data-rep', 'backspace', L('Back'))}
          ${btn('data-k="F11"', 'fullscreen', 'F11')}${btn('data-k="F5"', 'refresh', 'F5')}${btn('data-k="Tab"', 'right', 'Tab')}
        </div>
      </div>
      <div class="card"><h3>${ic('win')} Windows</h3><div class="rgrid">
        ${btn('data-alttab', 'alttab', 'Alt+Tab')}${btn('data-alttab="back"', 'alttab', L('Back'))}${btn('data-k="Win"', 'win', L('Start'))}
        ${btn('data-k="d" data-m="Win"', 'monitor', L('Desktop'))}${btn('data-k="Tab" data-m="Win"', 'grid', L('All windows'))}${btn('data-k="F4" data-m="Alt"', 'x', L('Close app'))}
        ${btn('data-k="z" data-m="Ctrl"', 'refresh', L('Undo'))}${btn('data-k="c" data-m="Ctrl"', 'clipboard', L('Copy'))}${btn('data-k="v" data-m="Ctrl"', 'clipboard', L('Paste'))}
        ${btn('data-act="lock"', 'lock', L('Lock PC'))}
      </div></div>
    </div>
    <div class="card"><h3>${ic('clipboard')} ${L('Clipboard')}</h3>
      <textarea class="inp" id="clip" placeholder="${L("Text to send to the PC, or tap Get to fetch the PC's clipboard")}"></textarea>
      <div class="row" style="margin-top:8px">
        <button class="btn primary" id="clip-paste">${ic('send')} ${L('Send &amp; paste')}</button>
        <button class="btn" id="clip-set">${ic('clipboard')} ${L('Copy to PC')}</button>
        <button class="btn" id="clip-get">${ic('download')} ${L('Get from PC')}</button>
      </div>
    </div>
  </div>`;

  for (const el of $$('.rbtn', v)) {
    if (el.dataset.k) {
      const k = el.dataset.k, m = el.dataset.m ? el.dataset.m.split('+') : [];
      pressable(el, () => { send({ t: 'k', k, m }); buzz(8); }, { repeat: el.hasAttribute('data-rep') });
    } else if (el.hasAttribute('data-alttab')) {
      pressable(el, () => { send({ t: 'alttab', back: el.dataset.alttab === 'back' }); buzz(8); });
    } else if (el.dataset.act === 'lock') {
      pressable(el, () => api('/api/lock', { json: {} }).then(() => toast(L('PC locked'))).catch(fail));
    }
  }
  const clip = $('#clip');
  $('#clip-set').onclick = () => api('/api/clipboard', { json: { text: clip.value } }).then(() => toast(L('Copied to the PC clipboard'))).catch(fail);
  $('#clip-paste').onclick = () => api('/api/clipboard', { json: { text: clip.value, paste: true } }).then(() => toast(L('Pasted on the PC'))).catch(fail);
  $('#clip-get').onclick = async () => {
    try {
      const r = await api('/api/clipboard');
      clip.value = r.text || '';
      if (navigator.clipboard && window.isSecureContext && r.text) {
        try { await navigator.clipboard.writeText(r.text); toast(L('Copied to this device too')); return; } catch (e) { /* fall through */ }
      }
      toast(r.text ? L('Got the PC clipboard') : L('The PC clipboard has no text'));
    } catch (e) { fail(e); }
  };
}

// =====================================================================================
// Files
// =====================================================================================
let thumbObserver = null;

function setupFiles() {
  $('#up-files').onchange = (e) => { uploadFiles(e.target.files); e.target.value = ''; };
  $('#up-dir').onchange = (e) => { uploadFiles(e.target.files); e.target.value = ''; };
  const list = $('#flist');
  list.addEventListener('click', (e) => {
    const el = e.target.closest('.fi');
    if (!el) return;
    const it = S.items[+el.dataset.i];
    if (S.selecting) { toggleSel(it, el); return; }
    openItem(it);
  });
  list.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.fi');
    if (!el) return;
    e.preventDefault();
    buzz(15);
    itemSheet(S.items[+el.dataset.i]);
  });
  if (isIOS) longPress(list, '.fi', (el) => itemSheet(S.items[+el.dataset.i]));
  const v = $('#v-files');
  v.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  v.addEventListener('drop', (e) => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); uploadFiles(e.dataTransfer.files); });
}

// iPhones and iPads never send "contextmenu" for a long press, so time it here.
function longPress(box, sel, fn) {
  let timer = 0, x = 0, y = 0, fired = false;
  const stop = () => { clearTimeout(timer); timer = 0; };
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(sel);
    stop(); fired = false; x = e.clientX; y = e.clientY;
    if (el && e.isPrimary) timer = setTimeout(() => { fired = true; fn(el); }, 500);
  });
  box.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) box.addEventListener(ev, stop);
  // The finger lifting after a long press must not also open the item.
  box.addEventListener('click', (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

async function loadDir(r, p, push = true) {
  try {
    const d = await api('/api/list?' + q({ r, p: p || '' }));
    S.root = d.root; S.path = d.path; S.items = d.items; S.loaded = true;
    S.sel.clear(); S.selecting = false;
    renderFiles();
    const st = Object.assign({}, history.state, { view: 'files', r: S.root, p: S.path, overlay: 0 });
    if (push) history.pushState(st, '', '#files'); else history.replaceState(st, '', '#files');
  } catch (e) {
    fail(e);
    if (e.status === 404 && p) loadDir(r, p.split('/').slice(0, -1).join('/'), false);
  }
}
const reload = () => loadDir(S.root, S.path, false);

function sortedItems() {
  const by = S.set.sort;
  const cmp = new Intl.Collator(LOCALE, { numeric: true, sensitivity: 'base' });
  return S.items.map((it, i) => ({ it, i })).sort((a, b) => {
    if (a.it.dir !== b.it.dir) return a.it.dir ? -1 : 1;
    if (by === 'date') return b.it.mtime - a.it.mtime;
    if (by === 'size') return b.it.size - a.it.size;
    return cmp.compare(a.it.name, b.it.name);
  });
}

function renderFiles() {
  // shared folder, then the path inside it (on phones the path gets its own row)
  const cr = $('#crumbs'), top = $('#froot');
  cr.innerHTML = ''; top.innerHTML = '';
  cr.hidden = !S.path;
  if (S.me.roots.length > 1) {
    const sel = h(`<select aria-label="${L('Shared folder')}">${S.me.roots.map((r) => `<option ${r === S.root ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>`);
    sel.onchange = () => loadDir(sel.value, '');
    top.append(sel);
  } else {
    const b = h(`<button>${esc(S.root)}</button>`);
    b.onclick = () => loadDir(S.root, '');
    top.append(b);
  }
  const parts = S.path ? S.path.split('/') : [];
  if (parts.length) {
    const up = h(`<button class="btn icon" title="${L('Up')}">${ic('up')}</button>`);
    up.onclick = () => loadDir(S.root, parts.slice(0, -1).join('/'));
    cr.append(up);
  }
  parts.forEach((part, i) => {
    if (i) cr.append(h('<span class="sep">/</span>'));
    const b = h(`<button>${esc(part)}</button>`);
    b.onclick = () => loadDir(S.root, parts.slice(0, i + 1).join('/'));
    cr.append(b);
  });
  requestAnimationFrame(() => { cr.scrollLeft = cr.scrollWidth; });

  // toolbar
  const t = $('#ftools');
  const sortLabel = { name: L('Name'), date: L('Newest'), size: L('Largest') }[S.set.sort];
  t.innerHTML = `
    <button class="btn icon wideonly" data-a="refresh" title="${L('Refresh')}">${ic('refresh')}</button>
    <button class="btn" data-a="sort" title="${L('Sort')}">${ic('sort')}<span class="small">${sortLabel}</span></button>
    <button class="btn icon" data-a="view" title="${L('Grid / list')}">${ic(S.set.view === 'grid' ? 'list' : 'grid')}</button>
    <button class="btn icon ${S.selecting ? 'on' : ''}" data-a="select" title="${L('Select')}">${ic('select')}</button>
    <button class="btn icon" data-a="more" title="${L('This folder')}">${ic('more')}</button>
    <button class="btn primary" data-a="add" title="${L('Upload')}">${ic('upload')}<span class="small wideonly">${L('Send here')}</span></button>`;
  t.onclick = (e) => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    switch (a.dataset.a) {
      case 'refresh': reload(); break;
      case 'sort': S.set.sort = { name: 'date', date: 'size', size: 'name' }[S.set.sort]; saveSet(); renderFiles(); break;
      case 'view': S.set.view = S.set.view === 'grid' ? 'rows' : 'grid'; saveSet(); renderFiles(); break;
      case 'select': S.selecting = !S.selecting; S.sel.clear(); renderFiles(); break;
      case 'more': folderSheet(); break;
      case 'add': addSheet(); break;
    }
  };

  // selection bar
  const sb = $('#selbar');
  sb.hidden = !S.selecting;
  if (S.selecting) renderSelbar();

  // items
  const list = $('#flist');
  list.className = 'flist ' + (S.set.view === 'grid' ? 'grid' : 'rows') + (S.selecting ? ' selecting' : '');
  list.innerHTML = '';
  if (thumbObserver) thumbObserver.disconnect();
  thumbObserver = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      thumbObserver.unobserve(en.target);
      loadThumb(en.target);
    }
  }, { root: list, rootMargin: '300px' });

  if (!S.items.length) {
    list.innerHTML = `<div class="empty">${ic('upload')}<p>${L('This folder is empty.<br>Tap <b>Send here</b> to put files in it.')}</p></div>`;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const { it, i } of sortedItems()) {
    const el = h(`<div class="fi ${it.dir ? 'dir' : ''} ${S.sel.has(it.name) ? 'sel' : ''}" data-i="${i}">
      <span class="tick"></span>
      <div class="th">${it.dir ? '<div class="fold"><u></u></div>' : ic(kindIcon(it.kind))}${it.kind === 'video' ? `<span class="badge">${ic('play')}</span>` : ''}</div>
      <div class="nm" title="${esc(it.name)}">${esc(it.name)}</div>
      <div class="meta">${it.dir ? '' : fmtSize(it.size) + ' · '}${fmtDate(it.mtime)}</div></div>`);
    frag.append(el);
    if (S.me.thumbs && (it.dir || it.kind === 'image' || it.kind === 'video')) thumbObserver.observe(el);
  }
  list.append(frag);
}

function loadThumb(el) {
  const it = S.items[+el.dataset.i];
  if (!it) return;
  if (it.dir) { loadFolderPreview(el, S.root, join(S.path, it.name)); return; }
  const img = new Image();
  img.decoding = 'async';
  img.alt = '';
  img.onload = () => {
    const th = $('.th', el);
    const badge = $('.badge', th);
    th.innerHTML = '';
    th.append(img);
    if (badge) th.append(badge);
  };
  img.src = '/api/thumb?' + q({ r: S.root, p: join(S.path, it.name) });
}

// Two pictures peeking out of the folder, like Windows does it.
async function loadFolderPreview(el, root, path) {
  let items;
  try { items = (await api('/api/peek?' + q({ r: root, p: path }))).items; } catch (e) { return; } // plain folder then
  const fold = $('.fold', el);
  const front = $('u', fold);
  let shown = 0;
  for (const p of items) {
    if (shown === 2 || !el.isConnected) return;
    const img = new Image();
    img.alt = '';
    const ok = await new Promise((done) => {
      img.onload = () => done(true);
      img.onerror = () => done(false); // no preview for this one: try the next
      img.src = '/api/thumb?' + q({ r: root, p });
    });
    if (ok) { fold.insertBefore(img, front); shown++; }
  }
}

function toggleSel(it, el) {
  if (S.sel.has(it.name)) S.sel.delete(it.name); else S.sel.add(it.name);
  el.classList.toggle('sel', S.sel.has(it.name));
  renderSelbar();
}

function renderSelbar() {
  const sb = $('#selbar');
  const n = S.sel.size;
  sb.innerHTML = `<span class="grow">${L('{n} selected', { n })}</span>
    <button class="btn" data-s="all">${L('All')}</button>
    <button class="btn" data-s="dl" ${n ? '' : 'disabled'}>${ic('download')}</button>
    <button class="btn" data-s="cast" ${n ? '' : 'disabled'}>${ic('cast')}</button>
    <button class="btn danger" data-s="trash" ${n ? '' : 'disabled'}>${ic('trash')}</button>
    <button class="btn icon" data-s="x">${ic('x')}</button>`;
  sb.onclick = (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const names = S.items.filter((x) => S.sel.has(x.name));
    switch (b.dataset.s) {
      case 'all': S.items.forEach((x) => S.sel.add(x.name)); renderFiles(); break;
      case 'x': S.selecting = false; S.sel.clear(); renderFiles(); break;
      case 'dl': downloadMany(names); break;
      case 'cast': {
        const media = names.filter((x) => !x.dir && MEDIA.includes(x.kind));
        if (!media.length) { toast(L('Pick photos, videos or music to cast.')); break; }
        Cast.pick((target) => Cast.send(target, S.root, media.map((x) => join(S.path, x.name)), 0));
        break;
      }
      case 'trash': confirmTrash(names.map((x) => join(S.path, x.name))); break;
    }
  };
}

function openItem(it) {
  const p = join(S.path, it.name);
  if (it.dir) { loadDir(S.root, p); return; }
  if (MEDIA.includes(it.kind)) { Viewer.openFolder(it); return; }
  itemSheet(it);
}

const fileUrl = (r, p, dl) => '/api/file?' + q({ r, p }) + (dl ? '&dl=1' : '');
function download(url) {
  const a = document.createElement('a');
  a.href = url; a.download = ''; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
}
async function downloadMany(items) {
  for (const it of items) {
    const p = join(S.path, it.name);
    download(it.dir ? '/api/zip?' + q({ r: S.root, p }) : fileUrl(S.root, p, true));
    await new Promise((r) => setTimeout(r, 600));
  }
}

/** Opens a file in another app on this device (Android: the system "Open with" chooser). */
async function openExternal(root, path) {
  try {
    const s = await api('/api/sign?' + q({ r: root, p: path }));
    openSigned(s.url, s.mime);
  } catch (e) { fail(e); }
}
function openSigned(url, mime) {
  const abs = location.origin + url;
  if (isAndroid) {
    location.href = `intent://${location.host}${url}#Intent;scheme=${location.protocol.slice(0, -1)};action=android.intent.action.VIEW;type=${mime};S.browser_fallback_url=${encodeURIComponent(abs)};end`;
  } else window.open(abs, '_blank', 'noopener');
}
const openOnPc = (root, p, reveal = false) => api('/api/open', { json: { r: root, p, reveal } })
  .then(() => toast(reveal ? L('Shown on the PC') : L('Opened on {name}', { name: S.me.host }))).catch(fail);
const winHost = () => S.me.os === 'Windows'; // Recycle Bin there, Trash elsewhere

// ---------------------------------------------------------------- sheets
const Sheet = {
  open({ title = '', sub = '', icon = '', items = [], body = null }) {
    const panel = $('#sheet-panel');
    panel.innerHTML = '';
    if (title) panel.append(h(`<div class="sheet-head">${icon ? ic(icon) : ''}<div class="grow"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`));
    for (const it of items) {
      const b = h(`<button class="sheet-item ${it.danger ? 'danger' : ''}">${ic(it.icon)}<span>${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`);
      b.onclick = () => { if (it.keep) it.fn(); else Sheet.close(it.fn); };
      panel.append(b);
    }
    if (body) panel.append(body);
    if ($('#sheet').hidden) {
      $('#sheet').hidden = false;
      Overlay.push(() => { $('#sheet').hidden = true; $('#sheet-panel').innerHTML = ''; });
    }
  },
  close(after) { if ($('#sheet').hidden) { if (after) after(); return; } Overlay.pop(after); },
};
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') Sheet.close(); });

function itemSheet(it) {
  const p = join(S.path, it.name), root = S.root;
  const items = [];
  if (it.dir) {
    items.push({ icon: 'folder', label: L('Open'), fn: () => loadDir(root, p) });
    items.push({ icon: 'download', label: L('Download as .zip'), sub: L('Keeps folders and dates'), fn: () => download('/api/zip?' + q({ r: root, p })) });
    items.push({ icon: 'slideshow', label: L('Slideshow to…'), keep: true, fn: () => castFolder(root, p) });
    items.push({ icon: 'monitor', label: L('Open on {name}', { name: S.me.host }), fn: () => openOnPc(root, p) });
  } else {
    if (MEDIA.includes(it.kind)) items.push({ icon: 'eye', label: L('View here'), fn: () => Viewer.openFolder(it) });
    items.push({ icon: 'external', label: isAndroid ? L('Open with app…') : L('Open in new tab'), sub: isAndroid ? L('Your phone’s own player, gallery or viewer') : '', fn: () => openExternal(root, p) });
    items.push({ icon: 'download', label: L('Download'), sub: L('Original file, untouched'), fn: () => download(fileUrl(root, p, true)) });
    if (MEDIA.includes(it.kind)) items.push({ icon: 'cast', label: L('Play on…'), keep: true, fn: () => Cast.pick((t) => Cast.sendFromFolder(t, it)) });
    items.push({ icon: 'send', label: L('Send to device…'), keep: true, fn: () => sendSheet(root, p) });
    items.push({ icon: 'monitor', label: L('Open on {name}', { name: S.me.host }), fn: () => openOnPc(root, p) });
    items.push({ icon: 'folder', label: L('Show in folder on {name}', { name: S.me.host }), fn: () => openOnPc(root, p, true) });
  }
  items.push({ icon: 'edit', label: L('Rename'), keep: true, fn: () => renameSheet(it, root, p) });
  items.push({ icon: 'trash', label: winHost() ? L('Move to Recycle Bin') : L('Move to Trash'), danger: true, keep: true, fn: () => confirmTrash([p]) });
  Sheet.open({ title: it.name, sub: it.dir ? L('Folder') : `${fmtSize(it.size)} · ${fmtDate(it.mtime)}`, icon: kindIcon(it.kind), items });
}

function folderSheet() {
  const root = S.root, p = S.path;
  const items = [
    { icon: 'refresh', label: L('Refresh'), fn: reload },
    { icon: 'slideshow', label: L('Slideshow this folder to…'), keep: true, fn: () => castFolder(root, p) },
    { icon: 'download', label: L('Download folder as .zip'), sub: L('Keeps folders and dates'), fn: () => download('/api/zip?' + q({ r: root, p })) },
    { icon: 'monitor', label: L('Open on {name}', { name: S.me.host }), fn: () => openOnPc(root, p) },
  ];
  Sheet.open({ title: p ? p.split('/').pop() : root, sub: L('This folder'), icon: 'folder', items });
}

function addSheet() {
  Sheet.open({
    title: L('Send to this folder'), sub: (S.root + (S.path ? '/' + S.path : '')), icon: 'upload',
    items: [
      { icon: 'upload', label: L('Files…'), sub: L('Photos keep their original data'), fn: () => $('#up-files').click() },
      ...('webkitdirectory' in $('#up-dir') ? [{ icon: 'folderUp', label: L('A whole folder…'), sub: L('Keeps the folder structure'), fn: () => $('#up-dir').click() }] : []),
      { icon: 'folderPlus', label: L('New folder'), keep: true, fn: () => nameSheet(L('New folder'), '', async (name) => { await api('/api/mkdir', { json: { r: S.root, p: S.path, name } }); reload(); }) },
    ],
  });
}

function nameSheet(title, value, save) {
  const body = h(`<div class="sheet-form"><input class="inp" maxlength="240"><div class="row end" style="margin-top:10px">
    <button class="btn" data-x>${L('Cancel')}</button><button class="btn primary" data-ok>${L('Save')}</button></div></div>`);
  const inp = $('input', body);
  inp.value = value;
  const go = async () => {
    const v = inp.value.trim();
    if (!v) return;
    try { await save(v); Sheet.close(); } catch (e) { fail(e); }
  };
  $('[data-ok]', body).onclick = go;
  $('[data-x]', body).onclick = () => Sheet.close();
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  Sheet.open({ title, icon: 'edit', body });
  setTimeout(() => { inp.focus(); const dot = value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : value.length); }, 60);
}
const renameSheet = (it, root, p) => nameSheet(L('Rename'), it.name, async (name) => { await api('/api/rename', { json: { r: root, p, name } }); reload(); });

function confirmTrash(paths) {
  const bin = winHost() ? L('Recycle Bin') : L('Trash');
  const body = h(`<div class="sheet-form"><p class="muted">${paths.length === 1
    ? L("{name} will go to the PC's {bin}. You can restore it from there.", { name: esc(paths[0].split('/').pop()), bin })
    : L("{n} items will go to the PC's {bin}. You can restore them from there.", { n: paths.length, bin })}</p>
    <div class="row end"><button class="btn" data-x>${L('Cancel')}</button><button class="btn danger" data-ok>${ic('trash')} ${L('Move')}</button></div></div>`);
  $('[data-x]', body).onclick = () => Sheet.close();
  $('[data-ok]', body).onclick = async () => {
    try {
      const r = await api('/api/delete', { json: { r: S.root, paths } });
      Sheet.close();
      toast(r.trashed === 1 ? L('Moved 1 item to the {bin}', { bin }) : L('Moved {n} items to the {bin}', { n: r.trashed, bin }));
      S.selecting = false;
      reload();
    } catch (e) { fail(e); }
  };
  Sheet.open({ title: winHost() ? L('Move to Recycle Bin?') : L('Move to Trash?'), icon: 'trash', body });
}

function sendSheet(root, p) {
  const others = S.clients.filter((c) => c.id !== S.myId);
  if (!others.length) {
    Sheet.open({ title: L('Send to device'), icon: 'send', body: h(`<div class="sheet-form"><p class="muted">${L("No other device is connected right now. Open Grim's Tether on it first.")}</p></div>`) });
    return;
  }
  Sheet.open({
    title: L('Send to device'), sub: L('They get a notification to open or save it'), icon: 'send',
    items: others.map((c) => ({ icon: c.kind === 'phone' ? 'phone' : 'monitor', label: c.name, sub: c.screen ? L('Screen') : '', fn: () => send({ t: 'offer', target: c.id, r: root, p }) })),
  });
}

async function castFolder(root, p) {
  try {
    const d = await api('/api/list?' + q({ r: root, p }));
    const media = d.items.filter((x) => !x.dir && MEDIA.includes(x.kind)).sort((a, b) => a.name.localeCompare(b.name, LOCALE, { numeric: true }));
    if (!media.length) { Sheet.close(); toast(L('No photos, videos or music in that folder.')); return; }
    Cast.pick((t) => Cast.send(t, root, media.map((x) => join(p, x.name)), 0));
  } catch (e) { fail(e); }
}

// ---------------------------------------------------------------- uploads
async function uploadFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const root = S.root, dir = S.path;
  const total = files.reduce((a, f) => a + f.size, 0) || 1;
  let base = 0, ok = 0;
  const box = $('#uploads');
  box.hidden = false;
  const draw = (name, loaded) => {
    box.innerHTML = `<div class="row"><b class="grow" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(name)}</b><span class="muted">${ok + 1}/${files.length}</span></div>
      <div class="bar"><i style="width:${(((base + loaded) / total) * 100).toFixed(1)}%"></i></div>`;
  };
  for (const f of files) {
    const name = f.webkitRelativePath || f.name;
    draw(name, 0);
    try {
      await new Promise((res, rej) => {
        const x = new XMLHttpRequest();
        x.open('PUT', '/api/upload?' + q({ r: root, p: dir, name, mtime: f.lastModified || 0 }));
        x.setRequestHeader('X-Tether', '1');
        x.upload.onprogress = (e) => draw(name, e.loaded);
        x.onload = () => {
          if (x.status < 300) res();
          else { let m = x.statusText; try { m = trPc(JSON.parse(x.responseText).error || m); } catch (e) { /* ignore */ } rej(new Error(m)); }
        };
        x.onerror = () => rej(new Error(L('Upload failed: the connection dropped.')));
        x.send(f);
      });
      ok++;
    } catch (e) { fail(`${f.name}: ${e.message}`); }
    base += f.size;
  }
  box.hidden = true;
  const where = root + (dir ? '/' + dir : '');
  toast(files.length === 1 && ok ? L('Sent 1 file to {where}', { where }) : L('Sent {ok} of {n} files to {where}', { ok, n: files.length, where }));
  if (S.root === root && S.path === dir) reload();
}

function onOffer(m) {
  const it = m.item;
  const actions = [];
  if (MEDIA.includes(it.kind)) actions.push({ label: L('View'), fn: () => Viewer.open([{ name: it.name, kind: it.kind, src: it.url, mime: it.mime }], 0) });
  actions.push({ label: isAndroid ? L('Open with…') : L('Open'), fn: () => openSigned(it.url, it.mime) });
  actions.push({ label: L('Save'), fn: () => download(it.url + '?dl=1') });
  toast(L('{from} sent you {name} ({size})', { from: m.from, name: it.name, size: fmtSize(it.size) }), { actions });
  buzz([20, 60, 20]);
}

/**
 * Double tap / double click zooms in on that spot (and back out), pinch or wheel zooms freely, one
 * finger drags the picture about. `swipe(±1)` is a sideways flick while not zoomed.
 */
function zoomable(box, el, swipe) {
  const video = el.tagName === 'VIDEO', MAX = 8;
  const ptrs = new Map();
  let s = 1, x = 0, y = 0;         // current zoom and offset from the middle
  let from = null, moved = false, many = false, lastTap = null, eat = false, playTimer = 0, wasPaused = true;

  const place = (glide) => {
    const r = box.getBoundingClientRect();
    const nw = el.naturalWidth || el.videoWidth || r.width, nh = el.naturalHeight || el.videoHeight || r.height;
    const fit = Math.min(r.width / nw, r.height / nh);
    const mx = Math.max(0, (nw * fit * s - r.width) / 2), my = Math.max(0, (nh * fit * s - r.height) / 2);
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
    el.style.transition = glide ? 'transform .2s' : 'none';
    el.style.transform = s === 1 ? '' : `translate(${x}px, ${y}px) scale(${s})`;
    box.classList.toggle('zoomed', s > 1);
    if (video) el.controls = s === 1; // the controls would be magnified off the screen
  };
  const at = (cx, cy) => { const r = box.getBoundingClientRect(); return [cx - r.left - r.width / 2, cy - r.top - r.height / 2]; };
  const zoomTo = (ns, cx, cy, glide) => {
    const [px, py] = at(cx, cy);
    ns = ns <= 1 || (ns < s && ns < 1.05) ? 1 : Math.min(MAX, ns); // snap shut only on the way out
    x = px - (px - x) * (ns / s); y = py - (py - y) * (ns / s); s = ns;
    place(glide);
  };
  const mid = () => {
    const [a, b] = [...ptrs.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  const lastTapFresh = (e) => lastTap && e.timeStamp - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40;

  box.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    // Leave the video's own buttons and timeline alone.
    if (video && s === 1 && e.clientY > box.getBoundingClientRect().bottom - 90) return;
    if (e.isPrimary) ptrs.clear(); // a mouse let go over the arrows never told us
    if (video && s === 1 && !lastTapFresh(e)) wasPaused = el.paused;
    if (!ptrs.size) { moved = many = false; from = { x: e.clientX, y: e.clientY }; }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size > 1) many = true;
    if (s > 1 || many) try { box.setPointerCapture(e.pointerId); } catch (x2) { /* ignore */ }
  });
  box.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    if (e.pointerType === 'mouse' && !e.buttons) { ptrs.delete(e.pointerId); return; }
    const was = ptrs.size === 2 ? mid() : null;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (from && Math.hypot(p.x - from.x, p.y - from.y) > 8) moved = true;
    if (was) {
      const now = mid();
      x += now.x - was.x; y += now.y - was.y;
      zoomTo(Math.max(1, s * (now.d / was.d)), now.x, now.y);
    } else if (s > 1 && ptrs.size === 1 && moved) { x += dx; y += dy; place(); }
  });
  const up = (e) => {
    if (!ptrs.delete(e.pointerId) || ptrs.size) return;
    if (e.type === 'pointercancel') { lastTap = null; return; }
    if (moved || many) {
      lastTap = null;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (s === 1 && !many && swipe && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) swipe(dx < 0 ? 1 : -1);
      return;
    }
    const t = e.timeStamp;
    if (lastTapFresh(e)) {
      lastTap = null; eat = true;
      clearTimeout(playTimer);
      // The first click of a double click already reached the player: put it back how it was.
      if (video && s === 1 && el.paused !== wasPaused) { if (wasPaused) el.pause(); else el.play().catch(() => {}); }
      zoomTo(s > 1 ? 1 : 2.5, e.clientX, e.clientY, true);
      setTimeout(() => { eat = false; }, 60);
      return;
    }
    lastTap = { t, x: e.clientX, y: e.clientY };
    // Zoomed video has no controls, so one tap plays or pauses it.
    if (video && s > 1) playTimer = setTimeout(() => { if (el.paused) el.play().catch(() => {}); else el.pause(); }, 330);
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  // The second tap is ours: keep the video player from also skipping, pausing or going full-screen.
  for (const ev of ['touchend', 'click', 'dblclick']) {
    box.addEventListener(ev, (e) => { if (eat || (video && ev === 'dblclick')) { if (e.cancelable) e.preventDefault(); if (video) e.stopPropagation(); } }, { capture: true, passive: false });
  }
  box.addEventListener('wheel', (e) => { e.preventDefault(); zoomTo(s * Math.exp(-e.deltaY / 400), e.clientX, e.clientY); }, { passive: false });
  el.draggable = false;
}

// =====================================================================================
// Viewer (look at media on this device)
// =====================================================================================
const Viewer = {
  list: [], i: 0, idleTimer: 0,
  openFolder(it) {
    const media = sortedItems().map((x) => x.it).filter((x) => !x.dir && MEDIA.includes(x.kind));
    const root = S.root, dir = S.path;
    const list = media.map((x) => ({
      name: x.name, kind: x.kind, root, path: join(dir, x.name),
      src: fileUrl(root, join(dir, x.name)),
      thumb: S.me.thumbs && (x.kind === 'image') ? '/api/thumb?' + q({ r: root, p: join(dir, x.name) }) : '',
    }));
    this.open(list, Math.max(0, media.indexOf(it)));
  },
  open(list, i) {
    this.list = list; this.i = i;
    const el = $('#viewer');
    if (el.hidden) {
      el.hidden = false;
      Overlay.push(() => this.teardown());
      this.keys = (e) => {
        if (e.key === 'ArrowRight') this.step(1);
        else if (e.key === 'ArrowLeft') this.step(-1);
        else if (e.key === 'Escape') Overlay.pop();
      };
      document.addEventListener('keydown', this.keys);
    }
    this.render();
  },
  teardown() {
    const el = $('#viewer');
    $$('video,audio', el).forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); });
    el.innerHTML = ''; el.hidden = true;
    document.removeEventListener('keydown', this.keys);
    clearTimeout(this.idleTimer);
  },
  step(d) {
    if (this.list.length < 2) return;
    this.i = (this.i + d + this.list.length) % this.list.length;
    this.render();
  },
  poke() {
    const el = $('#viewer');
    el.classList.remove('idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => el.classList.add('idle'), 3500);
  },
  render() {
    const it = this.list[this.i], el = $('#viewer');
    $$('video,audio', el).forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); });
    const many = this.list.length > 1;
    el.innerHTML = `<div class="media"></div>
      <div class="vbar">
        <button class="btn icon" data-v="x" title="${L('Close')}">${ic('x')}</button>
        <div class="grow">${esc(it.name)} ${many ? `<span class="muted small">${this.i + 1} / ${this.list.length}</span>` : ''}</div>
        <button class="btn icon" data-v="ext" title="${isAndroid ? L('Open with app') : L('Open in new tab')}">${ic('external')}</button>
        ${it.path ? `<button class="btn icon" data-v="dl" title="${L('Download')}">${ic('download')}</button>
        <button class="btn icon" data-v="cast" title="${L('Play on…')}">${ic('cast')}</button>` : ''}
      </div>
      ${many ? `<button class="vnav prev" data-v="prev">${ic('left')}</button><button class="vnav next" data-v="next">${ic('right')}</button>` : ''}`;
    const media = $('.media', el);
    if (it.kind === 'image') {
      const img = new Image();
      img.alt = it.name;
      if (it.thumb) {
        img.src = it.thumb;
        const full = new Image();
        full.onload = () => { if (img.isConnected) img.src = full.src; };
        full.src = it.src;
      } else img.src = it.src;
      media.append(img);
      zoomable(media, img, many ? (d) => this.step(d) : null);
    } else if (it.kind === 'video') {
      media.append(h(`<video controls autoplay playsinline preload="metadata" src="${esc(it.src)}"></video>`));
      zoomable(media, $('video', media), null);
    } else {
      media.append(h(`<div class="vmsg"><div style="margin-bottom:12px">${ic('audio')}</div><b>${esc(it.name)}</b><br><br><audio controls autoplay src="${esc(it.src)}"></audio></div>`));
    }
    const ended = $('video,audio', media);
    if (ended && many) ended.addEventListener('ended', () => this.step(1));

    el.onclick = (e) => {
      const b = e.target.closest('[data-v]');
      this.poke();
      if (!b) return;
      switch (b.dataset.v) {
        case 'x': Overlay.pop(); break;
        case 'prev': this.step(-1); break;
        case 'next': this.step(1); break;
        case 'ext': if (it.path) openExternal(it.root, it.path); else openSigned(it.src, it.mime || '*/*'); break;
        case 'dl': download(fileUrl(it.root, it.path, true)); break;
        case 'cast': {
          const list = this.list.filter((x) => x.path);
          Cast.pick((t) => Cast.send(t, it.root, list.map((x) => x.path), list.indexOf(it)));
          break;
        }
      }
    };
    this.poke();
  },
};

// =====================================================================================
// Screen: this device plays what others cast to it (projector, TV browser, spare tablet…)
// =====================================================================================
const Screen = {
  on: false, temp: false, items: [], i: 0, root: '', from: '', paused: false,
  slideTimer: 0, stateTimer: 0, idleTimer: 0, wake: null,
  enter(temp) {
    const el = $('#screen');
    this.temp = !!temp;
    if (!temp) this.on = true;
    if (el.hidden) {
      el.hidden = false;
      if (temp) Overlay.push(() => this.teardown());
      el.addEventListener('pointerdown', this.firstTap = () => { this.fullscreen(); this.poke(); });
    }
    this.fullscreen();
    this.keepAwake();
    if (!temp) hello();
    if (!this.items.length) this.idle();
  },
  exit() {
    if (this.temp) { Overlay.pop(); return; }
    this.teardown();
  },
  teardown() {
    const el = $('#screen');
    this.clearMedia();
    el.hidden = true; el.innerHTML = '';
    el.removeEventListener('pointerdown', this.firstTap);
    const wasOn = this.on;
    this.on = false; this.temp = false; this.items = [];
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (this.wake) { this.wake.release().catch(() => {}); this.wake = null; }
    if (wasOn) hello();
    this.report();
  },
  fullscreen() {
    const el = document.documentElement;
    const go = el.requestFullscreen || el.webkitRequestFullscreen; // older TV browsers and Safari
    if (document.fullscreenElement || document.webkitFullscreenElement || !go) return;
    try { const p = go.call(el, { navigationUI: 'hide' }); if (p) p.catch(() => {}); } catch (e) { /* not allowed right now */ }
  },
  async keepAwake() {
    try { if ('wakeLock' in navigator && !this.wake) { this.wake = await navigator.wakeLock.request('screen'); this.wake.addEventListener('release', () => { this.wake = null; }); } } catch (e) { /* needs HTTPS */ }
  },
  poke() {
    const el = $('#screen');
    el.classList.remove('idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => el.classList.add('idle'), 3000);
  },
  bar(title) {
    return `<div class="vbar"><button class="btn icon" data-s="x" title="${this.temp ? L('Close') : L('Stop being a screen')}">${ic('x')}</button>
      <div class="grow">${esc(title)}</div>
      ${this.items.length > 1 ? `<button class="btn icon" data-s="prev">${ic('prev')}</button><button class="btn icon" data-s="next">${ic('next')}</button>` : ''}
      ${this.items.length ? `<button class="btn icon" data-s="stop" title="${L('Stop')}">${ic('stop')}</button>` : ''}</div>`;
  },
  wire() {
    $('#screen').onclick = (e) => {
      const b = e.target.closest('[data-s]');
      if (!b) return;
      switch (b.dataset.s) {
        case 'x': this.exit(); break;
        case 'prev': this.step(-1); break;
        case 'next': this.step(1); break;
        case 'stop': this.stop(); break;
        case 'unmute': { const m = $('#screen video'); if (m) { m.muted = false; m.play().catch(() => {}); } b.remove(); break; }
      }
    };
  },
  idle() {
    this.clearMedia();
    const el = $('#screen');
    el.innerHTML = `<div class="ready"><div class="brand"><span class="mark"></span></div><h2>${esc(S.set.name || S.me.device.name)}</h2>
      <p>${L('Ready. Cast photos, videos or music here from <b>Files</b> on any of your devices.')}</p></div>${this.bar(L('Screen'))}`;
    this.wire();
    this.poke();
    this.report();
  },
  clearMedia() {
    clearTimeout(this.slideTimer); clearInterval(this.stateTimer);
    $$('#screen video, #screen audio').forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); });
  },
  play(m) {
    if (!m.items || !m.items.length) return;
    if ($('#screen').hidden) this.enter(!this.on);
    this.items = m.items; this.i = m.i || 0; this.from = m.from || ''; this.paused = false;
    this.show();
  },
  show() {
    this.clearMedia();
    const it = this.items[this.i], el = $('#screen');
    el.innerHTML = `<div class="media"></div>${this.bar(it.name + (this.from ? ' · ' + L('from {name}', { name: this.from }) : ''))}`;
    const media = $('.media', el);
    if (it.kind === 'image') {
      media.append(h(`<img alt="" src="${esc(it.url)}">`));
      if (this.items.length > 1 && !this.paused) this.slideTimer = setTimeout(() => this.step(1), 7000);
    } else if (it.kind === 'video' || it.kind === 'audio') {
      const v = h(it.kind === 'video' ? `<video autoplay playsinline src="${esc(it.url)}"></video>` : `<audio autoplay controls src="${esc(it.url)}"></audio>`);
      media.append(v);
      v.addEventListener('ended', () => { if (this.items.length > 1) this.step(1); else this.report(); });
      ['play', 'pause', 'loadedmetadata', 'seeked'].forEach((ev) => v.addEventListener(ev, () => this.report()));
      v.addEventListener('error', () => { media.innerHTML = `<div class="vmsg">${L("This device can't play <b>{name}</b>.<br>Try casting to the PC or a TV (DLNA) instead.", { name: esc(it.name) })}</div>`; this.report(); });
      v.play().catch(() => {
        v.muted = true;
        v.play().catch(() => {});
        el.append(h(`<button class="btn primary unmute" data-s="unmute">${ic('volUp')} ${L('Tap for sound')}</button>`));
      });
      this.stateTimer = setInterval(() => this.report(), 1000);
    } else {
      media.innerHTML = `<div class="vmsg">${ic('file')}<br><b>${esc(it.name)}</b><br>${L('Only photos, videos and music can be shown here.')}</div>`;
    }
    this.wire();
    this.poke();
    this.report();
  },
  step(d) {
    if (!this.items.length) return;
    this.i = (this.i + d + this.items.length) % this.items.length;
    this.show();
  },
  stop() {
    this.items = [];
    if (this.temp) this.exit(); else this.idle();
  },
  ctl(m) {
    const media = $('#screen video, #screen audio');
    switch (m.a) {
      case 'pause': this.paused = true; clearTimeout(this.slideTimer); if (media) media.pause(); break;
      case 'play':
        this.paused = false;
        if (media) media.play().catch(() => {});
        else if (this.items.length > 1) { clearTimeout(this.slideTimer); this.slideTimer = setTimeout(() => this.step(1), 7000); }
        break;
      case 'stop': this.stop(); return;
      case 'next': this.step(1); return;
      case 'prev': this.step(-1); return;
      case 'seek': if (media && isFinite(m.v)) media.currentTime = m.v; break;
      case 'vol': if (media && isFinite(m.v)) media.volume = Math.min(1, Math.max(0, m.v)); break;
    }
    this.report();
  },
  report() {
    const it = this.items[this.i];
    const media = $('#screen video, #screen audio');
    send({
      t: 'state', idle: !it, name: it ? it.name : '', kind: it ? it.kind : '', i: this.i, n: this.items.length,
      paused: media ? media.paused : this.paused, time: media ? media.currentTime : 0, duration: media && isFinite(media.duration) ? media.duration : 0,
    });
  },
};

// =====================================================================================
// Cast
// =====================================================================================
const Cast = {
  dlna: [], pollTimer: 0,
  targets() {
    const list = [{ id: 'pc', name: S.me.host, sub: L('Opens in the PC’s own default app'), icon: 'monitor' }];
    const others = S.clients.filter((c) => c.id !== S.myId).sort((a, b) => (b.screen - a.screen));
    for (const c of others) list.push({ id: c.id, name: c.name, sub: c.screen ? L('Screen · plays the original file full-screen') : L('Plays in its browser'), icon: c.screen ? 'tv' : (c.kind === 'phone' ? 'phone' : 'monitor') });
    for (const d of this.dlna) list.push({ id: d.id, name: d.name, sub: L('TV / projector (DLNA)') + ' · ' + d.address, icon: 'tv' });
    return list;
  },
  /** Shows a L('Play on…') chooser, then calls back with the target id. */
  pick(cb) {
    const items = this.targets().map((t) => ({ icon: t.icon, label: t.name, sub: t.sub, fn: () => { S.set.castTarget = t.id; saveSet(); cb(t.id); } }));
    items.push({ icon: 'radar', label: L('Look for TVs & projectors'), sub: L('DLNA renderers on your network'), keep: true, fn: async () => { await this.scan(); this.pick(cb); } });
    Sheet.open({ title: L('Play on…'), icon: 'cast', items });
  },
  send(target, root, paths, i) { send({ t: 'cast', target, r: root, list: paths, i }); },
  sendFromFolder(target, it) {
    const media = sortedItems().map((x) => x.it).filter((x) => !x.dir && MEDIA.includes(x.kind));
    this.send(target, S.root, media.map((x) => join(S.path, x.name)), Math.max(0, media.indexOf(it)));
  },
  async scan() {
    toast(L('Looking for TVs and projectors…'), { ms: 2500 });
    try {
      this.dlna = await api('/api/dlna?scan=1');
      toast(this.dlna.length ? L('Found {n}', { n: this.dlna.length }) : L('None found. The TV/projector needs a DLNA or "media receiver" option turned on.'), { ms: 4500 });
    } catch (e) { fail(e); }
    if (S.view === 'cast') this.renderTargets();
  },
  render() {
    const v = $('#v-cast');
    v.innerHTML = `<div class="panel">
      <div class="card"><h3>${ic('cast')} ${L('Play on')}</h3><div class="list" id="targets"></div></div>
      <div class="card" id="np-card"><h3>${ic('play')} ${L('Remote for')} <span id="np-name" class="grow"></span></h3><div class="np" id="np"></div></div>
      <div class="card"><h3>${ic('tv')} ${L('TVs &amp; projectors')} <span class="grow"></span><button class="btn" id="dlna-scan">${ic('radar')} ${L('Scan')}</button></h3>
        <p class="muted small">${L('Two ways to play on a TV or projector at full quality: open this page in its browser and use it as a screen (below), or turn on its DLNA / "media receiver" option and tap Scan. Either way it pulls the original file from the PC, so photos and videos keep their real size and orientation.')}</p>
      </div>
      <div class="card"><h3>${ic('tv')} ${L('Use this device as a screen')}</h3>
        <p class="muted small">${L('Full-screen player that anything you cast lands on. Turn on <i>Start as a screen</i> in Settings to have it open straight into this.')}</p>
        <button class="btn primary" id="be-screen">${ic('tv')} ${L('Use as screen')}</button>
      </div></div>`;
    $('#dlna-scan').onclick = () => this.scan();
    $('#be-screen').onclick = () => Screen.enter(false);
    api('/api/dlna').then((d) => { this.dlna = d; this.renderTargets(); }).catch(() => {});
    this.renderTargets();
  },
  leave() { clearInterval(this.pollTimer); this.pollTimer = 0; },
  onClients() { if (S.view === 'cast') this.renderTargets(); },
  renderTargets() {
    const box = $('#targets');
    if (!box) return;
    const ts = this.targets();
    if (!ts.some((t) => t.id === S.set.castTarget)) S.set.castTarget = 'pc';
    box.innerHTML = '';
    for (const t of ts) {
      const el = h(`<div class="target ${t.id === S.set.castTarget ? 'sel' : ''}">${ic(t.icon)}<div class="grow"><b>${esc(t.name)}</b><small>${esc(t.sub)}</small></div></div>`);
      el.onclick = () => { S.set.castTarget = t.id; saveSet(); this.renderTargets(); };
      box.append(el);
    }
    this.renderNp();
  },
  renderNp() {
    const np = $('#np');
    if (!np) return;
    const t = this.targets().find((x) => x.id === S.set.castTarget);
    $('#np-name').textContent = t ? t.name : '';
    const isPc = S.set.castTarget === 'pc';
    np.innerHTML = `<div class="title" id="np-title">${isPc ? L('Media keys for whatever is playing on the PC') : L('Nothing playing')}</div>
      ${isPc ? '' : `<input type="range" id="np-seek" min="0" max="1" step="0.1" value="0"><div class="times"><span id="np-t">0:00</span><span id="np-d">0:00</span></div>`}
      <div class="ctl">
        <button class="btn" data-c="prev">${ic('prev')}</button>
        <button class="btn primary" data-c="toggle" id="np-toggle">${ic('play')}</button>
        <button class="btn" data-c="next">${ic('next')}</button>
        <button class="btn" data-c="stop">${ic('stop')}</button>
      </div>`;
    np.onclick = (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      const target = S.set.castTarget;
      let a = b.dataset.c;
      if (a === 'toggle') {
        const st = S.castState[target];
        a = isPc ? 'play' : (st && (st.paused === false || st.state === 'PLAYING') ? 'pause' : 'play');
      }
      send({ t: 'ctl', target, a });
      if (target.startsWith('dlna:')) setTimeout(() => send({ t: 'ctl', target, a: 'status' }), 600);
      buzz(8);
    };
    const seek = $('#np-seek');
    if (seek) seek.onchange = () => send({ t: 'ctl', target: S.set.castTarget, a: 'seek', v: +seek.value });
    clearInterval(this.pollTimer);
    if (S.set.castTarget.startsWith('dlna:')) {
      const poll = () => send({ t: 'ctl', target: S.set.castTarget, a: 'status' });
      poll();
      this.pollTimer = setInterval(poll, 2000);
    }
    this.updateNp();
  },
  updateNp() {
    const target = S.set.castTarget;
    if (S.view !== 'cast' || !$('#np-title') || target === 'pc') return;
    const st = S.castState[target];
    if (!st) return;
    const dlna = target.startsWith('dlna:');
    const playing = dlna ? st.state === 'PLAYING' : !st.paused && !st.idle;
    $('#np-title').textContent = dlna ? L((st.state || '').replace(/_/g, ' ').toLowerCase()) : (st.idle ? L('Nothing playing') : `${st.name}${st.n > 1 ? `  (${st.i + 1} / ${st.n})` : ''}`);
    $('#np-toggle').innerHTML = ic(playing ? 'pause' : 'play');
    const seek = $('#np-seek');
    if (seek && document.activeElement !== seek) {
      seek.max = st.duration || 1;
      seek.value = st.time || 0;
      $('#np-t').textContent = fmtTime(st.time);
      $('#np-d').textContent = fmtTime(st.duration);
    }
  },
};

// =====================================================================================
// Host panel (only on the PC itself)
// =====================================================================================
const Host = {
  timer: 0, data: null, url: '', code: '', left: 0, built: false,
  async open() {
    this.built = false;
    await this.refresh();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 1000);
  },
  close() { clearInterval(this.timer); this.timer = 0; },
  onClients() { if (S.view === 'host' && this.data) this.refresh(); },
  tick() {
    this.left--;
    if (this.left <= 0 || this.left % 10 === 0) { this.refresh(); return; }
    this.drawTimer();
  },
  async refresh() {
    try { this.data = await api('/api/host'); } catch (e) { fail(e); return; }
    const d = this.data;
    this.left = d.secondsLeft;
    if (!this.built) this.build();
    if (d.code !== this.code || !$('#h-qr').src) { this.code = d.code; this.drawQr(); }
    $('#h-code').textContent = d.lockedFor > 0 ? L('locked') : d.code.slice(0, 3) + ' ' + d.code.slice(3);
    this.drawTimer();
    this.drawDevices();
  },
  drawTimer() { const t = $('#h-timer'); if (t) t.style.width = Math.max(0, (this.left / 300) * 100) + '%'; },
  drawQr() {
    const img = $('#h-qr');
    if (!img || !this.url) return;
    img.src = '/api/host/qr?' + q({ u: this.url + '/#pair=' + this.code });
  },
  build() {
    const d = this.data;
    this.built = true;
    if (!d.urls.some((u) => u.url === this.url)) this.url = (d.urls[0] || { url: location.origin }).url;
    const v = $('#v-host');
    v.innerHTML = `<div class="panel">
      <div class="card"><h3>${ic('phone')} ${L('Pair a device')}</h3>
        <div class="pairbox">
          <div class="qr"><img id="h-qr" alt="QR code"></div>
          <div>
            <p class="muted small">${L("Scan with the phone's camera, or open one of these addresses on it and type the code. The phone needs Tailscale on, or to be on the same Wi-Fi. Tailscale addresses are encrypted, home network ones are not.")}</p>
            <div class="code" id="h-code">——————</div>
            <div class="timer"><i id="h-timer"></i></div>
            <div class="urls" id="h-urls"></div>
          </div>
        </div>
      </div>
      <div class="card"><h3>${ic('shield')} ${L('Paired devices')}</h3><div class="list" id="h-devs"></div>
        <p class="muted small">${L("Only these can connect. Revoke anything you don't recognise; it's cut off immediately.")}</p></div>
      <div class="card"><h3>${ic('folder')} ${L('Shared folders')}</h3><div id="h-roots"></div>
        <div class="row"><button class="btn" id="h-add-root">${ic('plus')} ${L('Add folder')}</button><span style="flex:1"></span><button class="btn primary" id="h-save-roots">${L('Save')}</button></div>
        <p class="muted small">${L('Devices can browse, download, upload, rename and recycle inside these folders, and nothing outside them.')}</p></div>
      <div class="card"><h3>${ic('link')} ${L('Install on phones (HTTPS)')}</h3><div id="h-ts"></div></div>
      <div class="card"><h3>${ic('monitor')} ${esc(S.me.host)}</h3><div id="h-pc"></div></div>
    </div>`;

    const urls = $('#h-urls');
    for (const u of d.urls) {
      const el = h(`<button class="url ${u.url === this.url ? 'on' : ''}"><span><small>${esc(trPc(u.label))}</small><code>${esc(u.url)}</code></span></button>`);
      el.onclick = () => { this.url = u.url; $$('.url', urls).forEach((x) => x.classList.remove('on')); el.classList.add('on'); this.drawQr(); };
      urls.append(el);
    }
    if (!d.urls.length) urls.innerHTML = `<p class="err">${L('No network found. Connect to Wi-Fi or start Tailscale.')}</p>`;

    // roots editor
    const roots = $('#h-roots');
    const addRow = (r) => {
      const row = h(`<div class="rootrow"><input class="inp" placeholder="${L('Name')}" value="${esc(r.name)}"><input class="inp" placeholder="${S.me.os === 'Windows' ? 'C:\\\\Shared' : '/home/you/SHARED'}" value="${esc(r.path)}"><button class="btn icon danger" title="${L('Remove')}">${ic('x')}</button></div>`);
      $('button', row).onclick = () => row.remove();
      roots.append(row);
    };
    d.roots.forEach(addRow);
    $('#h-add-root').onclick = () => addRow({ name: '', path: '' });
    $('#h-save-roots').onclick = async () => {
      const list = $$('.rootrow', roots).map((row) => { const [n, p] = $$('input', row); return { name: n.value.trim(), path: p.value.trim() }; }).filter((r) => r.path);
      try {
        await api('/api/host/roots', { json: { roots: list } });
        S.me = await api('/api/me');
        S.loaded = false; S.root = '';
        toast(L('Shared folders saved'));
      } catch (e) { fail(e); }
    };

    // tailscale
    const ts = $('#h-ts');
    if (!d.tailscale.installed) {
      ts.innerHTML = `<p class="muted small">${L("Tailscale isn't installed here. Phones on the same Wi-Fi can still connect with the plain address above.")}</p>`;
    } else if (d.tailscale.https) {
      ts.innerHTML = `<p class="small">${L("On. Open <code>{url}</code> on the phone, pair, then use the browser's menu → <b>Install app</b> / <b>Add to Home screen</b>. It opens straight to the trackpad like a normal app. Only your tailnet can reach it.", { url: 'https://' + esc(d.tailscale.dns) })}</p>`;
    } else {
      ts.innerHTML = `<p class="muted small">${L('Plain addresses work fine. For a proper installable app (and copy-to-phone clipboard, keep-screen-on), give it an HTTPS address that only your tailnet can reach. If this asks you to, turn on <b>HTTPS certificates</b> in the Tailscale admin console (DNS page), then press it again.')}</p>
        <button class="btn primary" id="h-ts-go">${ic('shield')} ${L('Turn on HTTPS through Tailscale')}</button><pre class="out" id="h-ts-out" hidden></pre>`;
      $('#h-ts-go').onclick = async (e) => {
        e.target.disabled = true;
        try {
          const r = await api('/api/host/tailscale-https', { json: {} });
          const out = $('#h-ts-out'); out.hidden = false; out.textContent = r.output ? trPc(r.output) : L('Done.');
          this.built = false; setTimeout(() => this.refresh(), 1500);
        } catch (x) { fail(x); } finally { e.target.disabled = false; }
      };
    }

    // pc
    const pc = $('#h-pc');
    pc.innerHTML = `
      ${d.os === 'Windows' ? `<div class="set"><div>${L('Start with Windows')}<small>${L('Runs quietly in the tray after you sign in')}</small></div><label class="switch"><input type="checkbox" id="h-startup" ${d.startup ? 'checked' : ''}><span></span></label></div>` : ''}
      ${d.firewall === false ? `<div class="set"><div>Windows Firewall<small>${L("Phones can't reach this PC yet. Allow it once (Windows asks for permission); only Tailscale and networks set to <b>Private</b> in Windows get in, so public Wi-Fi stays out.")}</small></div><button class="btn primary" id="h-fw">${ic('shield')} ${L('Allow')}</button></div>`
        : d.firewallWide ? `<div class="set"><div>Windows Firewall<small>${L('Allowed on every network, public Wi-Fi included. Tighten limits it to Tailscale and networks set to <b>Private</b> in Windows, so set your home network to Private first.')}</small></div><button class="btn" id="h-fw">${L('Tighten')}</button></div>`
        : d.firewall ? `<div class="set"><div>Windows Firewall<small>${L('Allowed for Tailscale and networks set to Private in Windows')}</small></div><span class="online on"></span></div>` : ''}
      <div class="set"><div>${L('Mouse &amp; keyboard control')}<small>${S.me.input ? L('Working') : esc(S.me.inputProblem ? trPc(S.me.inputProblem) : L('Unavailable'))}</small></div><span class="online ${S.me.input ? 'on' : ''}"></span></div>
      <div class="set"><div>${L('Thumbnails')}<small>${d.ffmpeg ? 'ffmpeg: ' + esc(d.ffmpeg) : L('Install ffmpeg to see photo and video previews')}</small></div><span class="online ${d.ffmpeg ? 'on' : ''}"></span></div>
      <div class="set"><div>${L('Port')}<small>${d.port} · ${L('version {v}', { v: esc(S.me.version) })}</small></div></div>`;
    const fw = $('#h-fw');
    if (fw) fw.onclick = async () => {
      fw.disabled = true;
      try {
        const r = await api('/api/host/firewall', { json: {} });
        toast(r.ok ? L('Firewall rule added. Phones can connect now.') : L("The rule wasn't added."), { err: !r.ok });
        this.built = false; this.refresh();
      } catch (x) { fail(x); fw.disabled = false; }
    };
    const su = $('#h-startup');
    if (su) su.onchange = () => api('/api/host/startup', { json: { on: su.checked } }).catch(fail);
  },
  drawDevices() {
    const box = $('#h-devs');
    if (!box) return;
    const online = new Set(this.data.online.map((c) => c.device));
    box.innerHTML = '';
    for (const dv of this.data.devices) {
      const me = dv.id === S.me.device.id;
      const el = h(`<div class="li"><span class="online ${online.has(dv.id) ? 'on' : ''}"></span>
        <div class="grow"><b>${esc(dv.name)}${me ? ` (${L('this browser')})` : ''}</b><small>${dv.admin ? L('Host') + ' · ' : ''}${L('last seen {when}', { when: new Date(dv.lastSeen).toLocaleString(LOCALE) })}</small></div>
        <button class="btn icon" data-a="ren" title="${L('Rename')}">${ic('edit')}</button>
        ${me ? '' : `<button class="btn danger" data-a="rev">${L('Revoke')}</button>`}</div>`);
      el.onclick = async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        if (b.dataset.a === 'rev') {
          try { await api('/api/host/revoke', { json: { id: dv.id } }); toast(L('{name} revoked', { name: dv.name })); this.refresh(); } catch (x) { fail(x); }
        } else nameSheet(L('Rename device'), dv.name, async (name) => { await api('/api/host/rename', { json: { id: dv.id, name } }); this.refresh(); });
      };
      box.append(el);
    }
  },
};

// =====================================================================================
// Settings
// =====================================================================================
function renderSettings() {
  const T = window.TETHER_THEME, st = S.set;
  const v = $('#v-settings');
  const range = (key, label, sub, min, max, step) =>
    `<div class="set"><div>${label}<small>${sub}</small></div><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${st[key]}"></div>`;
  const sw = (key, label, sub) =>
    `<div class="set"><div>${label}<small>${sub}</small></div><label class="switch"><input type="checkbox" data-k="${key}" ${st[key] ? 'checked' : ''}><span></span></label></div>`;
  v.innerHTML = `<div class="panel">
    <div class="card"><h3>${ic('phone')} ${L('This device')}</h3>
      <label class="field"><span>${L('Name (shown to your other devices)')}</span><input class="inp" id="s-name" maxlength="40" value="${esc(st.name)}"></label>
      <label class="field"><span>${L('Language')}${LANG ? ' / Language' : ''}</span><select class="inp" id="s-lang"><option value="">${L('Automatic')}</option>${Object.entries(LANGS).map(([c, n]) => `<option value="${c}" lang="${c}" ${c === st.lang ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <div class="card"><h3>${ic('mouse')} ${L('Trackpad')}</h3>
      ${range('sens', L('Pointer speed'), L('How far the cursor moves'), 0.4, 5, 0.1)}
      ${range('accel', L('Acceleration'), L('Fast flicks travel further'), 0, 2.5, 0.1)}
      ${range('scroll', L('Scroll speed'), L('Two fingers, wheel and scroll bar'), 0.2, 3, 0.1)}
      ${sw('scrollBar', L('Scroll bar on the right'), L('Instead of the wheel between the L and R buttons'))}
      ${sw('natural', L('Natural scrolling'), L('Content follows your fingers, like on a phone'))}
      ${sw('tapClick', L('Tap to click'), L('Off: use the L button to click'))}
      ${sw('haptics', L('Vibration'), L('Little buzz on clicks and grabs'))}</div>
    <div class="card"><h3>${ic('tv')} ${L('Screen')}</h3>
      ${sw('startScreen', L('Start as a screen'), L('For a projector or TV: open straight into the full-screen player'))}</div>
    <div class="card"><h3>${ic('settings')} ${L('Look')}</h3>
      <div class="field"><span>${L('Accent')}</span><div class="swatches">${Object.entries(T.accents).map(([n, c]) => `<button class="sw ${c === st.accent ? 'on' : ''}" data-accent="${c}" title="${n}" style="background:${c}"></button>`).join('')}</div></div>
      <div class="field"><span>${L('Surface')}</span><div class="chips">${Object.keys(T.surfaces).map((n) => `<button class="chip ${n === st.surface ? 'on' : ''}" data-surface="${n}">${n}</button>`).join('')}</div></div>
      <div class="field"><span>${L('Typeface')}</span><div class="chips">${Object.keys(T.typefaces).map((n) => `<button class="chip ${n === st.typeface ? 'on' : ''}" data-typeface="${n}">${n}</button>`).join('')}</div></div></div>
    <div class="card"><h3>${ic('shield')} ${L('Connection')}</h3>
      <p class="small">${L('Connected to {name}', { name: `<b>${esc(S.me.host)}</b>` })} (${esc(S.me.os)}) · <code>${location.protocol}//${esc(location.host)}</code>${plainLan() ? '<br>' + L('Not encrypted: only use this address on a network you trust.') : ''}</p>
      <p class="muted small">${location.protocol === 'https:' ? L('Install it: browser menu → Install app / Add to Home screen.') : L("Add to Home screen from the browser menu to open it like an app. The PC's \"This PC\" page can switch on HTTPS through Tailscale for a fully installable app.")}</p>
      <button class="btn danger" id="s-unpair">${L('Unpair this device')}</button></div>
  </div>`;
  $('#s-lang').onchange = async (e) => {
    st.lang = e.target.value; saveSet();
    // Chosen on the PC itself, it also goes for the tray menu and notifications.
    if (S.me.device.admin) { try { await api('/api/host/language', { json: { lang: st.lang } }); } catch (x) { /* the page still changes */ } }
    location.reload();
  };
  $('#s-name').onchange = async (e) => {
    st.name = e.target.value.trim() || guessName(); saveSet(); hello();
    try { await api('/api/rename-me', { json: { name: st.name } }); } catch (x) { fail(x); }
  };
  for (const inp of $$('[data-k]', v)) {
    inp.oninput = () => { st[inp.dataset.k] = inp.type === 'checkbox' ? inp.checked : +inp.value; saveSet(); applyMouseLayout(); };
  }
  v.onclick = (e) => {
    const t = e.target;
    if (t.dataset.accent) { st.accent = t.dataset.accent; saveSet(); renderSettings(); }
    else if (t.dataset.surface) { st.surface = t.dataset.surface; saveSet(); renderSettings(); }
    else if (t.dataset.typeface) { st.typeface = t.dataset.typeface; saveSet(); renderSettings(); }
  };
  $('#s-unpair').onclick = () => {
    const body = h(`<div class="sheet-form"><p class="muted">${L('This device will need a new pairing code to connect again.')}</p>
      <div class="row end"><button class="btn" data-x>${L('Cancel')}</button><button class="btn danger" data-ok>${L('Unpair')}</button></div></div>`);
    $('[data-x]', body).onclick = () => Sheet.close();
    $('[data-ok]', body).onclick = async () => { try { await api('/api/unpair', { json: {} }); } catch (x) { /* already gone */ } location.reload(); };
    Sheet.open({ title: L('Unpair this device?'), icon: 'shield', body });
  };
}

// Start once every script on the page (capture.js too) has loaded.
const begin = () => loadLang(S.set.lang).then(boot);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin); else begin();
