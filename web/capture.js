'use strict';
/* Grim's Tether · Capture.
   Turns a device into a camera with locked settings for Gaussian-splat photo sets and mocap video.
   Shots and takes upload straight into SHARED/Captures/<session>/ on the PC. Any other paired
   device (or a Bluetooth gamepad / shutter button) can trigger it through the live connection. */

Object.assign(ICONS, {
  camera: '<path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.5"/>',
  rec: '<circle cx="12" cy="12" r="7"/>',
  interval: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  gamepad: '<path d="M6 8h12a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6L14 15h-4l-1 .6A4 4 0 0 1 2 13v-1a4 4 0 0 1 4-4z"/><path d="M7 11v3M5.5 12.5h3M16 12h.01M18 13.5h.01"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1"/>',
  newFolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
});

const CAP_DEFAULTS = { mode: 'splat', every: 1, photoSrc: 'photo', splatRes: '4k', mocapRes: '1080p60', deviceId: '' };
const CAP_PROFILES = {
  splat: { '4k': [3840, 2160, 30], '1080p': [1920, 1080, 30] },
  mocap: { '1080p60': [1920, 1080, 60], '1080p30': [1920, 1080, 30], '4k30': [3840, 2160, 30] },
};
const CAP_KEYS = ['Enter', ' ', 'AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown', 'MediaPlayPause', 'Camera', 'MediaTrackNext'];
// Standard gamepad layout: A, B, X, Y, LB, RB, …, Start(9), d-pad up(12).
const PAD_MAP = { 0: 'primary', 1: 'interval', 2: 'lock', 3: 'session', 4: 'mode:splat', 5: 'mode:mocap', 9: 'rec', 12: 'dim' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const Capture = {
  set: (() => { try { return Object.assign({}, CAP_DEFAULTS, JSON.parse(localStorage.getItem('tether-capture') || '{}')); } catch (e) { return Object.assign({}, CAP_DEFAULTS); } })(),

  // ---- camera side
  on: false, stream: null, track: null, imgCap: null, caps: {}, photoCaps: null,
  lockAdv: null, lockInfo: null, busy: false, timer: 0,
  session: '', shots: 0, takes: 0, rec: null, recStart: 0, chunks: [], recExt: 'webm',
  queue: [], uploading: false, sent: 0, sentBytes: 0, failed: 0, upPct: 0, lastErr: '',
  wake: null, battery: null, stateTimer: 0, dimmed: false, note: '',

  // ---- remote side
  cams: {}, sel: '', cardIds: '',

  // ---- triggers
  padTimer: 0, padPrev: {}, lastInput: '',
  // viewfinder: cameras this device is watching (remote side) / devices watching this camera (camera side)
  viewing: {}, viewBeat: 0, frameAt: {}, watchers: {}, prevTimer: 0, prevCv: null,

  photos: (n) => (n === 1 ? L('1 photo') : L('{n} photos', { n })),
  takeCount: (n) => (n === 1 ? L('1 take') : L('{n} takes', { n })),
  save() { localStorage.setItem('tether-capture', JSON.stringify(this.set)); },
  root() { return (S.me && S.me.roots && S.me.roots[0]) || 'SHARED'; },
  profile(mode = this.set.mode) {
    const table = CAP_PROFILES[mode];
    const key = mode === 'splat' ? this.set.splatRes : this.set.mocapRes;
    return table[key] || Object.values(table)[0];
  },

  // =================================================================== Capture tab (any device)
  render() {
    const v = $('#v-capture');
    const secure = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    v.innerHTML = `<div class="panel">
      <div class="card"><h3>${ic('camera')} ${L('Use this device as a camera')}</h3>
        ${secure ? `<p class="muted small">${L('Locks focus, exposure and white balance, then sends every shot or take to <b>{folder}</b> on {name}. Your other devices get remote buttons below.', { folder: esc(this.root()) + '/Captures', name: esc(S.me.host) })}</p>
          <div class="row"><button class="btn primary" data-start="splat">${ic('camera')} ${L('Splat camera')}</button>
          <button class="btn primary" data-start="mocap">${ic('rec')} ${L('Mocap camera')}</button></div>
          <p class="muted small">${L('<b>Splat:</b> full-size photos, by hand or on a timer while you walk around the object.<br><b>Mocap:</b> video takes, started and stopped from anywhere in the room.')}</p>`
        : `<p class="small">${L('The camera only works on a secure address. On the PC open <b>This PC → Turn on HTTPS through Tailscale</b>, then open the <code>https://…ts.net</code> address on this device and pair it there.')}</p>
          <p class="muted small">${L('Opening Tether on the PC itself (localhost) also works, for example with a USB webcam.')}</p>`}
      </div>
      <div class="card"><h3>${ic('remote')} ${L('Cameras')} <span class="grow"></span></h3><div id="cam-list" class="camlist"></div></div>
      <div class="card"><h3>${ic('gamepad')} ${L('Remote buttons')}</h3>
        <p class="small" id="pad-status"></p>
        <p class="muted small">${L('Bluetooth gamepad (pair it to the camera phone, or to the device you hold): <b>A</b> shoot or record · <b>B</b> timer on/off · <b>X</b> lock · <b>Y</b> new session · <b>LB/RB</b> splat/mocap · <b>Start</b> record · <b>D-pad up</b> dim.')}
        ${L('A selfie-stick shutter works only if this browser receives its key; press it here to test.')}</p>
        <p class="small">${L('Last button seen:')} <b id="last-input">${esc(this.lastInput || L('none yet'))}</b></p></div>
      <div class="card"><h3>${ic('folder')} ${L('Where captures go')}</h3>
        <p class="muted small"><code>${esc(this.root())}/Captures/&lt;date_time_mode&gt;/</code>: ${L('<code>splat_0001.jpg…</code> for photo sets, <code>take_01.mp4/.webm</code> for mocap.')}</p>
        <button class="btn" id="cap-open">${ic('folder')} ${L('Open Captures')}</button></div>
    </div>`;
    for (const b of $$('[data-start]', v)) b.onclick = () => this.start(b.dataset.start);
    $('#cap-open').onclick = () => { show('files'); loadDir(this.root(), 'Captures', true).catch(() => toast(L('Nothing captured yet.'))); };
    this.cardIds = '';
    this.renderCams();
    this.padStart();
    this.beatStart();
    document.addEventListener('keydown', this.testKey);
  },
  leave() {
    document.removeEventListener('keydown', this.testKey);
    this.beatStop(true);
    if (!this.on) this.padStop();
  },
  testKey: (e) => { if (CAP_KEYS.includes(e.key)) Capture.seen('key ' + (e.key === ' ' ? L('Space') : e.key)); },

  seen(what) {
    this.lastInput = what;
    const el = $('#last-input');
    if (el) el.textContent = what;
  },

  onClients() {
    const live = new Set(S.clients.map((c) => c.id));
    for (const id of Object.keys(this.cams)) if (!live.has(id)) delete this.cams[id];
    if (S.view === 'capture') this.renderCams();
  },
  onState(m) {
    if (m.on === false) delete this.cams[m.id];
    else this.cams[m.id] = Object.assign({}, m, { at: Date.now() });
    if (S.view === 'capture') this.renderCams();
  },
  camList() {
    const names = Object.fromEntries(S.clients.map((c) => [c.id, c.name]));
    return Object.values(this.cams).filter((c) => names[c.id] && Date.now() - c.at < 8000).map((c) => Object.assign({ name: names[c.id] }, c));
  },
  remote(id, a, v) { if (!send({ t: 'cam', target: id, a, v })) toast(L('Not connected to the PC.'), { err: true }); buzz(10); },

  renderCams() {
    const box = $('#cam-list');
    if (!box) return;
    const cams = this.camList();
    if (!cams.some((c) => c.id === this.sel)) this.sel = cams.length ? cams[0].id : '';
    const ids = cams.map((c) => c.id + ':' + c.mode).join(',') + '|' + this.sel;
    if (ids !== this.cardIds) {
      this.cardIds = ids;
      box.innerHTML = cams.length ? '' : `<p class="muted small">${L('No cameras yet. On the camera phone, open Capture and tap <b>Splat camera</b> or <b>Mocap camera</b>.')}</p>`;
      for (const c of cams) {
        const el = h(`<div class="camcard ${c.id === this.sel ? 'sel' : ''}" data-id="${esc(c.id)}">
          <div class="row"><b class="grow">${ic('camera')} ${esc(c.name)}</b>
            <div class="chips"><button class="chip ${c.mode === 'splat' ? 'on' : ''}" data-a="mode" data-v="splat">Splat</button><button class="chip ${c.mode === 'mocap' ? 'on' : ''}" data-a="mode" data-v="mocap">Mocap</button></div></div>
          <div class="cam-view" data-stale="${L('No new picture')}" hidden><img alt="${L('Live view')}"><span class="cam-view-msg">${L('Waiting for the picture…')}</span></div>
          <p class="small cam-line"></p><p class="muted small cam-line2"></p>
          <div class="row">
            <button class="btn primary big-act" data-a="primary"></button>
            ${c.mode === 'splat' ? '<button class="btn" data-a="interval"></button>' : ''}
            <button class="btn" data-a="lock"></button>
            <button class="btn icon" data-a="session" title="${L('New session')}">${ic('newFolder')}</button>
            <button class="btn icon" data-a="view" title="${L('Viewfinder')}">${ic('eye')}</button>
            <button class="btn icon" data-a="dim" title="${L('Dim its screen')}">${ic('moon')}</button>
          </div></div>`);
        el.onclick = (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) { this.sel = c.id; this.cardIds = ''; this.renderCams(); return; }
          if (b.dataset.a === 'view') { this.toggleView(c.id); return; }
          this.remote(c.id, b.dataset.a, b.dataset.v);
        };
        box.append(el);
      }
    }
    for (const c of cams) {
      const el = $(`.camcard[data-id="${CSS.escape(c.id)}"]`, box);
      if (!el) continue;
      const prim = $('[data-a=primary]', el);
      prim.innerHTML = c.mode === 'splat' ? `${ic('camera')} ${L('Shoot')}` : (c.rec ? `${ic('stop')} ${L('Stop')} ${fmtTime(c.recSecs)}` : `${ic('rec')} ${L('Record')}`);
      prim.classList.toggle('recording', !!c.rec);
      const iv = $('[data-a=interval]', el);
      if (iv) { iv.innerHTML = `${ic('interval')} ${c.interval ? L('Stop timer') : L('Timer {n}s', { n: +c.every })}`; iv.classList.toggle('on', !!c.interval); }
      const vw = $('[data-a=view]', el);
      vw.classList.toggle('on', !!this.viewing[c.id]);
      const pv = $('.cam-view', el);
      pv.hidden = !this.viewing[c.id];
      pv.classList.toggle('stale', !!this.viewing[c.id] && Date.now() - (this.frameAt[c.id] || 0) > 3000);
      const lk = $('[data-a=lock]', el);
      lk.innerHTML = c.locked ? `${ic('lock')} ${L('Locked')}` : `${ic('unlock')} ${L('Lock')}`;
      lk.classList.toggle('on', !!c.locked);
      $('.cam-line', el).textContent = `${c.mode === 'splat' ? this.photos(c.shots) : this.takeCount(c.takes)} · ${c.res} · ` +
        (c.queue ? `${L('sending {n}', { n: c.queue })} (${c.upPct}%)` : L('all sent')) + (c.failed ? ' · ' + L('{n} failed', { n: c.failed }) : '');
      $('.cam-line2', el).textContent = `${c.session}` + (c.bat != null ? ` · ${L('battery {n}%', { n: Math.round(c.bat * 100) })}${c.charging ? ' ⚡' : ''}` : '') +
        (c.lockNote ? ` · ${c.lockNote}` : '') + (c.lastErr ? ` · ${c.lastErr}` : '');
    }
  },

  // ---- viewfinder (remote side): ask the camera for small preview frames while this tab is open
  toggleView(id) {
    if (this.viewing[id]) { delete this.viewing[id]; send({ t: 'cam', target: id, a: 'view', v: 0 }); }
    else { this.viewing[id] = 1; delete this.frameAt[id]; send({ t: 'cam', target: id, a: 'view', v: 1 }); }
    buzz(10);
    this.beatStart();
    this.renderCams();
  },
  beatStart() {
    if (this.viewBeat || !Object.keys(this.viewing).length) return;
    // The camera stops sending if it doesn't hear from us for a few seconds (tab closed, phone asleep).
    this.viewBeat = setInterval(() => {
      if (document.hidden) return;
      const live = new Set(this.camList().map((c) => c.id));
      for (const id of Object.keys(this.viewing)) if (live.has(id)) send({ t: 'cam', target: id, a: 'view', v: 1 });
      if (S.view === 'capture') this.renderCams();
    }, 2000);
  },
  beatStop(tell) {
    clearInterval(this.viewBeat); this.viewBeat = 0;
    if (tell) for (const id of Object.keys(this.viewing)) send({ t: 'cam', target: id, a: 'view', v: 0 });
  },
  onFrame(m) {
    if (!this.viewing[m.id] || S.view !== 'capture') return;
    const el = $(`.camcard[data-id="${CSS.escape(m.id)}"] .cam-view`);
    if (!el) return;
    $('img', el).src = 'data:image/jpeg;base64,' + m.d;
    el.classList.add('has');
    el.classList.remove('stale');
    this.frameAt[m.id] = Date.now();
  },

  // =================================================================== camera side
  async start(mode) {
    if (this.on) { this.setMode(mode); return; }
    this.set.mode = mode; this.save();
    const ui = $('#camui');
    ui.innerHTML = `<video id="cam-v" playsinline muted autoplay></video>
      <div class="cam-flash" id="cam-flash"></div>
      <div class="cam-top">
        <button class="btn icon ghost" id="cam-x" title="${L('Close camera')}">${ic('x')}</button>
        <div class="chips"><button class="chip" data-mode="splat">Splat</button><button class="chip" data-mode="mocap">Mocap</button></div>
        <span class="grow"></span><span class="small" id="cam-bat"></span>
      </div>
      <div class="cam-info small" id="cam-info"></div>
      <div class="cam-bottom">
        <button class="cbtn" id="cam-lock" title="${L('Lock focus, exposure and white balance')}"></button>
        <button class="cbtn" id="cam-iv" title="${L('Shoot on a timer')}"></button>
        <button class="shutter" id="cam-go" title="${L('Shoot / record')}"><span></span></button>
        <button class="cbtn" id="cam-dim" title="${L('Dim the screen to save battery')}">${ic('moon')}</button>
        <button class="cbtn" id="cam-set" title="${L('Camera settings')}">${ic('settings')}</button>
      </div>
      <div class="cam-dimmer" id="cam-dimmer" hidden><div class="small" id="cam-dimtxt"></div><div class="muted small">${L('Tap to wake')}</div></div>`;
    ui.hidden = false;
    this.on = true;
    Overlay.push(() => this.stop());
    $('#cam-x').onclick = () => Overlay.pop();
    for (const c of $$('[data-mode]', ui)) c.onclick = () => this.setMode(c.dataset.mode);
    $('#cam-go').onclick = () => this.act('primary');
    $('#cam-lock').onclick = () => this.act('lock');
    $('#cam-iv').onclick = () => this.act('interval');
    $('#cam-dim').onclick = () => this.act('dim');
    $('#cam-set').onclick = () => this.settingsSheet();
    $('#cam-dimmer').onclick = () => this.setDim(false);
    document.addEventListener('keydown', this.onKey, true);
    window.addEventListener('beforeunload', this.onUnload);
    document.addEventListener('visibilitychange', this.onVis);
    try {
      await this.openStream();
    } catch (e) {
      fail(new Error(e.name === 'NotAllowedError' ? L("The camera was refused. Allow it for this site in the browser's settings.") : L('Camera') + ': ' + (e.message || e.name)));
      Overlay.pop();
      return;
    }
    this.newSession();
    this.keepAwake();
    if (navigator.getBattery) navigator.getBattery().then((b) => { this.battery = b; }).catch(() => {});
    this.stateTimer = setInterval(() => { this.sendState(); this.hud(); }, 1000);
    this.padStart();
    this.hud();
  },

  stop() {
    if (!this.on) return;
    if (this.rec) this.stopRec();
    this.stopInterval();
    clearInterval(this.stateTimer); this.stateTimer = 0;
    clearInterval(this.prevTimer); this.prevTimer = 0; this.watchers = {};
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = this.track = this.imgCap = null;
    if (this.wake) { this.wake.release().catch(() => {}); this.wake = null; }
    document.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('visibilitychange', this.onVis);
    this.on = false;
    this.setDim(false);
    $('#camui').hidden = true; $('#camui').innerHTML = '';
    send({ t: 'camstate', on: false });
    if (S.view !== 'capture') this.padStop();
    if (this.queue.length) toast(L("Still sending files to the PC in the background ({n} left). Keep Tether open until it's done.", { n: this.queue.length }), { ms: 6000 });
    else window.removeEventListener('beforeunload', this.onUnload);
  },

  onUnload: (e) => { if (Capture.queue.length || Capture.rec) { e.preventDefault(); e.returnValue = ''; } },
  onVis: () => { if (!document.hidden && Capture.on) Capture.keepAwake(); },
  onKey: (e) => {
    if (!Capture.on || !$('#sheet').hidden) return;
    if (!CAP_KEYS.includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    Capture.seen('key ' + (e.key === ' ' ? L('Space') : e.key));
    Capture.act('primary', null, 'button');
  },

  async keepAwake() {
    try { if ('wakeLock' in navigator && !this.wake) { this.wake = await navigator.wakeLock.request('screen'); this.wake.addEventListener('release', () => { this.wake = null; }); } } catch (e) { /* not allowed right now */ }
  },

  async openStream() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    const [w, hgt, fps] = this.profile();
    const video = { width: { ideal: w }, height: { ideal: hgt }, frameRate: { ideal: fps } };
    if (this.set.deviceId) video.deviceId = { exact: this.set.deviceId };
    else video.facingMode = { ideal: 'environment' };
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video }); }
    catch (e) {
      if (!this.set.deviceId || e.name !== 'OverconstrainedError') throw e;
      this.set.deviceId = ''; this.save();                   // that lens is gone; fall back to the default back camera
      delete video.deviceId; video.facingMode = { ideal: 'environment' };
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
    }
    this.stream = stream;
    this.track = stream.getVideoTracks()[0];
    this.caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    this.imgCap = 'ImageCapture' in window ? new ImageCapture(this.track) : null;
    this.photoCaps = this.imgCap ? await this.imgCap.getPhotoCapabilities().catch(() => null) : null;
    this.lockAdv = null; this.lockInfo = null;
    const v = $('#cam-v');
    v.srcObject = stream;
    await v.play().catch(() => {});
    this.hud();
  },

  basic() {
    const [w, hgt, fps] = this.profile();
    return { width: { ideal: w }, height: { ideal: hgt }, frameRate: { ideal: fps } };
  },

  async setMode(mode) {
    if (mode !== 'splat' && mode !== 'mocap') return;
    if (mode === this.set.mode && this.on) return;
    if (this.rec) this.stopRec();
    this.stopInterval();
    this.set.mode = mode; this.save();
    if (this.on) {
      try { await this.openStream(); } catch (e) { fail(e); }
      this.newSession();
    }
  },

  newSession() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    this.session = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}_${this.set.mode}`;
    this.shots = 0; this.takes = 0;
    this.say(L('New session') + ': ' + this.session);
    this.sendState();
  },

  say(msg) { this.note = msg; this.hud(); clearTimeout(this.noteT); this.noteT = setTimeout(() => { this.note = ''; this.hud(); }, 4000); },

  // ---- actions (local buttons, remote devices, gamepad, shutter key)
  act(a, v, from) {
    if (!this.on) return;
    if (from && from !== 'button') this.say(L('Remote') + ': ' + from);
    switch (a) {
      case 'primary': if (this.set.mode === 'splat') this.shoot(); else this.toggleRec(); break;
      case 'shoot': this.shoot(); break;
      case 'rec': if (this.set.mode === 'mocap') this.toggleRec(); else this.shoot(); break;
      case 'interval': if (this.set.mode === 'splat') this.toggleInterval(); break;
      case 'lock': this.toggleLock(); break;
      case 'session': this.newSession(); break;
      case 'mode': this.setMode(v); break;
      case 'mode:splat': this.setMode('splat'); break;
      case 'mode:mocap': this.setMode('mocap'); break;
      case 'dim': this.setDim(!this.dimmed); break;
    }
    this.sendState();
  },
  onCmd(m) {
    if (!this.on) return;
    if (m.a === 'view') { this.watch(m.from, m.v); return; }
    this.act(m.a, m.v, m.fromName || L('another device'));
  },

  // ---- viewfinder (camera side): ~5 small JPEGs a second to whoever is watching; costs nothing when nobody is
  watch(id, on) {
    if (!id) return;
    const had = !!this.watchers[id];
    if (on) this.watchers[id] = Date.now(); else delete this.watchers[id];
    if (!had && on) { const n = (S.clients.find((c) => c.id === id) || {}).name; this.say(L('{name} is watching', { name: n || L('Another device') })); }
    if (Object.keys(this.watchers).length && !this.prevTimer) this.prevTimer = setInterval(() => this.sendPreview(), 200);
  },
  sendPreview() {
    const now = Date.now();
    for (const [id, t] of Object.entries(this.watchers)) if (now - t > 7000) delete this.watchers[id];
    const to = Object.keys(this.watchers);
    if (!to.length || !this.on) { clearInterval(this.prevTimer); this.prevTimer = 0; return; }
    const v = $('#cam-v');
    if (!v || !v.videoWidth || !S.ws || S.ws.readyState !== 1 || S.ws.bufferedAmount > 150000) return;
    const k = 400 / Math.max(v.videoWidth, v.videoHeight);
    const cv = this.prevCv || (this.prevCv = document.createElement('canvas'));
    cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    const d = cv.toDataURL('image/jpeg', 0.55);
    send({ t: 'camframe', to, d: d.slice(d.indexOf(',') + 1) });
  },

  setDim(on) {
    this.dimmed = on;
    const d = $('#cam-dimmer');
    if (d) d.hidden = !on;
    this.hud();
  },

  // ---- locking
  async apply(adv) {
    await this.track.applyConstraints(Object.assign(this.basic(), { advanced: [adv] }));
  },
  async toggleLock() {
    if (!this.track) return;
    if (this.lockAdv) return this.unlock();
    const c = this.caps, s = this.track.getSettings();
    const want = {};
    const has = (k, mode) => Array.isArray(c[k]) && c[k].includes(mode);
    if (has('focusMode', 'manual') && s.focusDistance != null) Object.assign(want, { focusMode: 'manual', focusDistance: s.focusDistance });
    else if (has('focusMode', 'single-shot')) want.focusMode = 'single-shot';
    if (has('exposureMode', 'manual') && s.exposureTime != null) {
      Object.assign(want, { exposureMode: 'manual', exposureTime: s.exposureTime });
      if (s.iso != null && c.iso) want.iso = s.iso;
    } else if (has('exposureMode', 'single-shot')) want.exposureMode = 'single-shot';
    if (has('whiteBalanceMode', 'manual') && s.colorTemperature) Object.assign(want, { whiteBalanceMode: 'manual', colorTemperature: s.colorTemperature });
    else if (has('whiteBalanceMode', 'single-shot')) want.whiteBalanceMode = 'single-shot';
    if (!Object.keys(want).length) {
      this.lockInfo = { ok: [], miss: [L('focus'), L('exposure'), L('white balance')] };
      this.say(L("This browser doesn't let web pages lock this camera."));
      return;
    }
    try { await this.apply(want); } catch (e) { this.say(L('Lock failed') + ': ' + e.message); return; }
    this.lockAdv = want;
    this.checkLock();
    this.say(this.lockNote());
  },
  checkLock() {
    const s = this.track.getSettings(), w = this.lockAdv || {}, ok = [], miss = [];
    const one = (label, key) => { if (!w[key]) miss.push(label); else if (s[key] === undefined || s[key] === w[key]) ok.push(label); else miss.push(label); };
    one(L('focus'), 'focusMode'); one(L('exposure'), 'exposureMode'); one(L('white balance'), 'whiteBalanceMode');
    this.lockInfo = { ok, miss };
  },
  lockNote() {
    const i = this.lockInfo;
    if (!i) return '';
    if (!i.miss.length) return L('Focus, exposure & white balance locked');
    if (!i.ok.length) return L("Couldn't lock: {what}", { what: i.miss.join(', ') });
    return L('Locked: {ok} · not: {miss}', { ok: i.ok.join(', '), miss: i.miss.join(', ') });
  },
  async unlock() {
    const c = this.caps, adv = {};
    for (const k of ['focusMode', 'exposureMode', 'whiteBalanceMode']) if (Array.isArray(c[k]) && c[k].includes('continuous')) adv[k] = 'continuous';
    this.lockAdv = null; this.lockInfo = null;
    try { await this.apply(adv); } catch (e) { /* stays as it was */ }
    this.say(L('Auto focus & exposure'));
  },
  async reapplyLock() {
    if (!this.lockAdv || !this.track) return;
    const s = this.track.getSettings();
    const drifted = ['focusMode', 'exposureMode', 'whiteBalanceMode'].some((k) => this.lockAdv[k] && s[k] !== undefined && s[k] !== this.lockAdv[k]);
    if (drifted) { try { await this.apply(this.lockAdv); } catch (e) { /* ignore */ } }
  },
  async setManual(key, value) {
    const adv = Object.assign({}, this.lockAdv || {});
    adv[key] = value;
    if (key === 'exposureTime' || key === 'iso') adv.exposureMode = 'manual';
    if (key === 'focusDistance') adv.focusMode = 'manual';
    if (key === 'colorTemperature') adv.whiteBalanceMode = 'manual';
    try { await this.apply(adv); this.lockAdv = adv; this.checkLock(); } catch (e) { this.say(e.message); }
    this.hud();
  },

  // ---- photos (splat)
  async shoot() {
    if (!this.track || this.busy) return;
    this.busy = true;
    try {
      let blob = null;
      if (this.set.photoSrc === 'photo' && this.imgCap) {
        try {
          const o = {}, pc = this.photoCaps;
          if (pc && pc.imageWidth && pc.imageWidth.max) { o.imageWidth = pc.imageWidth.max; o.imageHeight = pc.imageHeight.max; }
          if (pc && Array.isArray(pc.fillLightMode) && pc.fillLightMode.includes('off')) o.fillLightMode = 'off';
          blob = await this.imgCap.takePhoto(o);
        } catch (e) { this.say(L('Full-size photo failed ({why}), used a video frame', { why: e.message || e.name })); }
        await this.reapplyLock();
      }
      if (!blob) blob = await this.grabFrame();
      if (!blob) throw new Error(L('No image from the camera.'));
      this.shots++;
      this.enqueue(`${this.session}/splat_${String(this.shots).padStart(4, '0')}.jpg`, blob);
      const f = $('#cam-flash');
      if (f) { f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
      buzz(12);
    } catch (e) { this.say(e.message); }
    finally { this.busy = false; this.hud(); this.sendState(); }
  },
  grabFrame() {
    const v = $('#cam-v');
    if (!v || !v.videoWidth) return Promise.resolve(null);
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth; cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0);
    return new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.95));
  },
  toggleInterval() { if (this.timer) this.stopInterval(); else this.startInterval(); },
  startInterval() {
    this.stopInterval();
    this.timer = setInterval(() => { if (!this.busy) this.shoot(); }, Math.max(300, this.set.every * 1000));
    this.shoot();
    this.hud();
  },
  stopInterval() { if (this.timer) clearInterval(this.timer); this.timer = 0; this.hud(); },

  // ---- video (mocap)
  recType() {
    const list = [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=h264', 'webm'], ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm']];
    for (const [t, ext] of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return [t, ext];
    return ['', 'webm'];
  },
  toggleRec() { if (this.rec) this.stopRec(); else this.startRec(); },
  startRec() {
    if (!this.stream || !window.MediaRecorder) { this.say(L("This browser can't record video.")); return; }
    const [type, ext] = this.recType();
    const s = this.track.getSettings();
    const bps = (s.width || 0) * (s.height || 0) >= 3840 * 2000 ? 40e6 : (s.frameRate || 30) >= 50 ? 20e6 : 12e6;
    let rec;
    try { rec = new MediaRecorder(this.stream, type ? { mimeType: type, videoBitsPerSecond: bps } : { videoBitsPerSecond: bps }); }
    catch (e) { this.say(L('Recording failed') + ': ' + e.message); return; }
    const chunks = [];
    const take = ++this.takes, session = this.session;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType || type || 'video/webm' });
      this.enqueue(`${session}/take_${String(take).padStart(2, '0')}.${ext}`, blob);
      this.hud(); this.sendState();
    };
    rec.start(1000);
    this.rec = rec; this.recExt = ext; this.recStart = Date.now();
    buzz(30);
    this.hud();
  },
  stopRec() {
    if (!this.rec) return;
    try { this.rec.stop(); } catch (e) { /* already stopped */ }
    this.rec = null;
    buzz([20, 60, 20]);
    this.hud();
  },

  // ---- uploads to the PC
  enqueue(name, blob) {
    this.queue.push({ name, blob, tries: 0 });
    window.addEventListener('beforeunload', this.onUnload);
    if (this.queue.length === 150) toast(L("The PC isn't keeping up or can't be reached: 150 files waiting on this phone."), { err: true, ms: 6000 });
    this.pump();
  },
  async pump() {
    if (this.uploading) return;
    this.uploading = true;
    while (this.queue.length) {
      const job = this.queue[0];
      try {
        await this.put(job);
        this.queue.shift();
        this.sent++; this.sentBytes += job.blob.size; this.lastErr = '';
      } catch (e) {
        job.tries++;
        this.lastErr = e.message;
        if (job.tries >= 40) { this.queue.shift(); this.failed++; }
        else await sleep(Math.min(30000, 1000 * 2 ** Math.min(job.tries, 5)));
      }
      this.upPct = 0;
      this.hud();
    }
    this.uploading = false;
    if (!this.on && !this.rec) window.removeEventListener('beforeunload', this.onUnload);
    this.sendState();
  },
  put(job) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', '/api/upload?' + q({ r: this.root(), p: 'Captures', name: job.name, mtime: Date.now() }));
      x.setRequestHeader('X-Tether', '1');
      x.upload.onprogress = (e) => { if (e.lengthComputable) { this.upPct = Math.round((e.loaded / e.total) * 100); } };
      x.onload = () => {
        if (x.status >= 200 && x.status < 300) resolve();
        else { let m = ''; try { m = trPc(JSON.parse(x.responseText).error); } catch (e) { /* not json */ } reject(new Error(m || 'HTTP ' + x.status)); }
      };
      x.onerror = () => reject(new Error(L("Can't reach the PC")));
      x.send(job.blob);
    });
  },

  // ---- status
  state() {
    const s = this.track ? this.track.getSettings() : {};
    return {
      t: 'camstate', on: true, mode: this.set.mode, session: this.session, shots: this.shots, takes: this.takes,
      rec: !!this.rec, recSecs: this.rec ? (Date.now() - this.recStart) / 1000 : 0,
      interval: !!this.timer, every: this.set.every, queue: this.queue.length, upPct: this.upPct, sent: this.sent, failed: this.failed,
      locked: !!this.lockAdv, lockNote: this.lockNote(),
      res: s.width ? `${s.width}×${s.height} @ ${Math.round(s.frameRate || 0)}fps` : '',
      bat: this.battery ? this.battery.level : null, charging: this.battery ? this.battery.charging : false,
      lastErr: this.lastErr,
    };
  },
  sendState() { if (this.on) send(this.state()); },

  hud() {
    if (!this.on) return;
    const st = this.state();
    for (const c of $$('#camui [data-mode]')) c.classList.toggle('on', c.dataset.mode === st.mode);
    const go = $('#cam-go');
    if (go) { go.classList.toggle('video', st.mode === 'mocap'); go.classList.toggle('recording', st.rec); }
    const iv = $('#cam-iv');
    if (iv) { iv.hidden = st.mode !== 'splat'; iv.innerHTML = ic('interval') + `<small>${this.timer ? L('Stop') : st.every + 's'}</small>`; iv.classList.toggle('on', !!this.timer); }
    const lk = $('#cam-lock');
    if (lk) { lk.innerHTML = ic(this.lockAdv ? 'lock' : 'unlock') + `<small>${this.lockAdv ? L('locked') : L('auto')}</small>`; lk.classList.toggle('on', !!this.lockAdv); }
    const bat = $('#cam-bat');
    if (bat) bat.textContent = st.bat != null ? `${Math.round(st.bat * 100)}%${st.charging ? ' ⚡' : ''}` : '';
    const count = st.mode === 'splat' ? this.photos(st.shots) : (st.rec ? `● REC ${fmtTime(st.recSecs)} · #${st.takes}` : this.takeCount(st.takes));
    const up = st.queue ? `${L('sending {n}', { n: st.queue })}${st.upPct ? ` (${st.upPct}%)` : ''}` : `${L('sent {n}', { n: this.sent })} (${fmtSize(this.sentBytes)})`;
    const lines = [`${count} · ${up}${st.failed ? ' · ' + L('{n} failed', { n: st.failed }) : ''}`, `${st.res}${st.lockNote ? ' · ' + st.lockNote : ''}`, this.session];
    const nw = Object.keys(this.watchers).length;
    if (nw) lines[2] += ` · ${L('Viewfinder')} (${nw})`;
    if (this.note) lines.push(this.note);
    else if (st.lastErr && st.queue) lines.push(L('Waiting for the PC') + ': ' + st.lastErr);
    const info = $('#cam-info');
    if (info) info.innerHTML = lines.map((l) => `<div>${esc(l)}</div>`).join('');
    const dt = $('#cam-dimtxt');
    if (dt) dt.innerHTML = lines.slice(0, 2).map((l) => `<div>${esc(l)}</div>`).join('');
  },

  // ---- settings sheet
  async settingsSheet() {
    const c = this.caps, s = this.track ? this.track.getSettings() : {}, st = this.set, pc = this.photoCaps;
    let lenses = [];
    try { lenses = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch (e) { /* none */ }
    const opt = (val, label, cur) => `<option value="${esc(val)}" ${val === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const resOpts = st.mode === 'splat'
      ? opt('4k', L('Up to 4K'), st.splatRes) + opt('1080p', '1080p', st.splatRes)
      : opt('1080p60', '1080p, 60 fps', st.mocapRes) + opt('1080p30', '1080p, 30 fps', st.mocapRes) + opt('4k30', '4K, 30 fps', st.mocapRes);
    const slider = (key, label, fmt) => {
      const r = c[key];
      if (!r || r.max == null || r.min == null || r.max <= r.min) return '';
      const val = s[key] != null ? s[key] : r.min;
      return `<div class="set"><div>${label}<small data-out="${key}">${fmt(val)}</small></div>
        <input type="range" data-m="${key}" min="${r.min}" max="${r.max}" step="${r.step || (r.max - r.min) / 100}" value="${val}"></div>`;
    };
    const shutter = (v) => (v > 0 ? `1/${Math.round(10000 / v)} s` : '—');   // exposureTime is in 100 µs units
    const yes = (b) => (b ? '✓' : '✗');
    const sliders = slider('exposureTime', L('Shutter'), shutter) + slider('iso', 'ISO', (v) => Math.round(v)) +
      slider('focusDistance', L('Focus distance'), (v) => (+v).toFixed(2)) + slider('colorTemperature', L('White balance'), (v) => Math.round(v) + ' K') +
      slider('exposureCompensation', L('Brightness'), (v) => (+v).toFixed(1) + ' EV');
    const modes = (k) => (Array.isArray(c[k]) ? c[k].join(', ') : '✗');
    const body = h(`<div class="sheet-form">
      ${lenses.length > 1 ? `<label class="field"><span>${L('Lens')}</span><select class="inp" id="cs-lens">${opt('', L('Default back camera'), st.deviceId)}${lenses.map((d, i) => opt(d.deviceId, d.label || L('Camera') + ' ' + (i + 1), st.deviceId)).join('')}</select></label>` : ''}
      <label class="field"><span>${st.mode === 'splat' ? L('Preview / frame size') : L('Video size')}</span><select class="inp" id="cs-res">${resOpts}</select></label>
      ${st.mode === 'splat' ? `<label class="field"><span>${L('Photo source')}</span><select class="inp" id="cs-src">${opt('photo', L('Full-size photo (best)'), st.photoSrc)}${opt('frame', L('Video frame (faster, smaller)'), st.photoSrc)}</select></label>
      <label class="field"><span>${L('Timer: one photo every')}</span><select class="inp" id="cs-every">${[0.5, 1, 1.5, 2, 3, 5].map((n) => opt(String(n), n + ' s', String(st.every))).join('')}</select></label>` : ''}
      <div class="card"><b class="small">${L('Manual (moving one also locks it)')}</b>
        ${sliders || `<p class="muted small">${L('This browser gives no manual sliders for this camera. The lock button still works if it says “locked”.')}</p>`}
        <p class="muted small">${L('Mocap tip: a faster shutter (1/250 s or quicker) stops motion blur on hands and feet, but needs more light.')}</p></div>
      <details class="small"><summary>${L('What this camera allows')}</summary>
        <p class="muted">${esc(s.width + '×' + s.height)} @ ${Math.round(s.frameRate || 0)} fps · max ${c.width ? c.width.max + '×' + c.height.max : '?'} @ ${c.frameRate ? Math.round(c.frameRate.max) : '?'} fps<br>
        ${L('Full-size photos')}: ${yes(this.imgCap)} ${pc && pc.imageWidth ? `(${pc.imageWidth.max}×${pc.imageHeight.max})` : ''}<br>
        ${L('focus')}: ${esc(modes('focusMode'))} · ${L('exposure')}: ${esc(modes('exposureMode'))} · ${L('white balance')}: ${esc(modes('whiteBalanceMode'))}<br>
        ${L('Shutter')} ${yes(c.exposureTime)} · ISO ${yes(c.iso)} · ${L('Focus distance')} ${yes(c.focusDistance)} · ${L('White balance')} ${yes(c.colorTemperature)}<br>
        ${L('Record')}: ${esc(this.recType()[0] || '?')}</p></details>
      <div class="row end"><button class="btn" id="cs-session">${ic('newFolder')} ${L('New session')}</button><button class="btn primary" data-x>${L('Done')}</button></div>
    </div>`);
    const reopen = async () => { this.save(); try { await this.openStream(); } catch (e) { fail(e); } this.settingsSheet(); };
    const lens = $('#cs-lens', body); if (lens) lens.onchange = () => { st.deviceId = lens.value; reopen(); };
    $('#cs-res', body).onchange = (e) => { if (st.mode === 'splat') st.splatRes = e.target.value; else st.mocapRes = e.target.value; reopen(); };
    const src = $('#cs-src', body); if (src) src.onchange = () => { st.photoSrc = src.value; this.save(); };
    const ev = $('#cs-every', body); if (ev) ev.onchange = () => { st.every = +ev.value; this.save(); if (this.timer) this.startInterval(); this.hud(); };
    for (const r of $$('[data-m]', body)) {
      const key = r.dataset.m, out = $(`[data-out="${key}"]`, body);
      const fmt = key === 'exposureTime' ? shutter : key === 'colorTemperature' ? (v) => Math.round(v) + ' K' : key === 'exposureCompensation' ? (v) => (+v).toFixed(1) + ' EV' : key === 'focusDistance' ? (v) => (+v).toFixed(2) : (v) => Math.round(v);
      r.oninput = () => { out.textContent = fmt(+r.value); };
      r.onchange = () => this.setManual(key, +r.value);
    }
    $('#cs-session', body).onclick = () => { this.newSession(); Sheet.close(); };
    $('[data-x]', body).onclick = () => Sheet.close();
    Sheet.open({ title: L('Camera settings'), sub: st.mode === 'splat' ? L('Splat photos') : L('Mocap video'), icon: 'camera', body });
  },

  // =================================================================== gamepad
  padStart() { if (!this.padTimer && navigator.getGamepads) this.padTimer = setInterval(() => this.padTick(), 40); },
  padStop() { clearInterval(this.padTimer); this.padTimer = 0; },
  padTick() {
    let pads = [];
    try { pads = [...navigator.getGamepads()].filter(Boolean); } catch (e) { return; }
    const st = $('#pad-status');
    if (st) st.textContent = pads.length ? L('Gamepad connected') + ': ' + pads.map((p) => p.id.replace(/\(.*?\)/g, '').trim()).join(', ') : L('No gamepad seen yet. Pair one over Bluetooth, then press any button.');
    for (const p of pads) {
      const prev = this.padPrev[p.index] || [];
      const now = p.buttons.map((b) => b.pressed);
      now.forEach((down, i) => { if (down && !prev[i]) this.padPress(i); });
      this.padPrev[p.index] = now;
    }
  },
  padPress(i) {
    const a = PAD_MAP[i];
    this.seen(L('Gamepad button {n}', { n: i }) + (a ? ' → ' + a : ''));
    if (!a) return;
    if (this.on) { this.act(a, null, 'button'); return; }
    if (this.sel) {
      if (a.startsWith('mode:')) this.remote(this.sel, 'mode', a.slice(5));
      else this.remote(this.sel, a);
    }
  },
};
