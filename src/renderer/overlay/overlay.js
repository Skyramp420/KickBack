import sounds from '../shared/sounds.js';
import { createInput, moveFocus } from '../shared/input.js';
import { focusRing, jelly, morphFrom, morphInto } from '../shared/motion.js';
import { Visualizer } from '../shared/visualizer.js';
import { createKeyboard } from '../shared/osk.js';

const api = window.kb || (await import('./mock.js')).default;
const $ = (id) => document.getElementById(id);
const ring = focusRing({ pad: 4 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ctx = { game: null, micMuted: null, battery: null, media: null, spotify: {} };
let mode = null;            // 'full' | 'pill' | 'toast' | null
let panel = null;           // 'music' | 'sound' | 'clips' | 'power' | null
let armed = null;           // id of a card/action waiting for a second A press
let lastTrack = null;
let timers = [];
let playlists = null;

// ---------------------------------------------------------------- icons
const I = {
  play: '<path d="M4 2.5v11l9.5-5.5z" fill="currentColor"/>',
  home: '<path d="M2.5 7.2L8 2.5l5.5 4.7V13a.8.8 0 0 1-.8.8H10V9.8H6v4H3.3a.8.8 0 0 1-.8-.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  music: '<path d="M6 12.2V3.4l7-1.4v8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="4.3" cy="12.2" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="11.3" cy="10.6" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  sound: '<path d="M2.5 6.2h2.3L8 3.4v9.2L4.8 9.8H2.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.5 5.6a3.4 3.4 0 0 1 0 4.8M12.4 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  mic: '<rect x="5.5" y="1.8" width="5" height="8" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 7.8a5 5 0 0 0 10 0M8 12.8v1.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  micOff: '<rect x="5.5" y="1.8" width="5" height="8" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 7.8a5 5 0 0 0 10 0M8 12.8v1.7M2.5 2.5l11 11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  clip: '<rect x="1.8" y="3.5" width="12.4" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6.6 6.2v3.6L9.8 8z" fill="currentColor"/>',
  rec: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2.6" fill="currentColor"/>',
  bolt: '<path d="M9 1.8L3.8 9h3.6L6.8 14.2 12.2 7H8.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  flag: '<path d="M3.5 14V2.5M3.5 3h8l-1.8 3 1.8 3h-8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  camera: '<rect x="1.8" y="4.4" width="12.4" height="8.6" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8.7" r="2.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.6 4.4l.9-1.6h3l.9 1.6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  mouse: '<path d="M4 2.2l8.2 6.1-3.6.6 2.2 4.4-1.6.8-2.2-4.4L4 12.4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  power: '<path d="M8 2v5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M4.6 4.2a5.2 5.2 0 1 0 6.8 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  moon: '<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  restart: '<path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8M13.2 2.5v3.2H10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  exit: '<path d="M6.5 2.5H3.3a.8.8 0 0 0-.8.8v9.4c0 .4.4.8.8.8h3.2M10 5l3 3-3 3M13 8H6.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  info: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6M8 5v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  warn: '<path d="M8 2.2l6.2 11H1.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.4v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  pad: '<path d="M4.5 4.5h7a3 3 0 0 1 3 3v1.5a2 2 0 0 1-3.6 1.2L10 9H6l-.9 1.2A2 2 0 0 1 1.5 9V7.5a3 3 0 0 1 3-3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  battery: '<rect x="1.8" y="5" width="10.5" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M14 7v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="3.4" y="6.6" width="2.4" height="2.8" rx=".5" fill="currentColor"/>',
  update: '<path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M3 13h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  prev: '<path d="M4 3v10M13 3.5v9L6 8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  next: '<path d="M12 3v10M3 3.5v9L10 8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  pause: '<rect x="4" y="3" width="2.6" height="10" rx=".8" fill="currentColor"/><rect x="9.4" y="3" width="2.6" height="10" rx=".8" fill="currentColor"/>',
  search: '<circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'
};
const svg = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 16 16" aria-hidden="true">${I[n] || I.info}</svg>`;
const NOTE_CLASS = { game: 'mint', update: 'accent', battery: 'warn', warn: 'warn', music: 'mint', clip: 'accent', camera: 'accent' };

// ---------------------------------------------------------------- notifications
function notify(text, icon = 'info') {
  const wrap = $('notes');
  const n = document.createElement('div');
  n.className = 'note';
  n.innerHTML = `<span class="ni ${NOTE_CLASS[icon] || ''}">${svg(icon)}</span><span></span>`;
  n.lastChild.textContent = text;
  wrap.prepend(n);
  while (wrap.children.length > 3) wrap.lastChild.remove();
  sounds.notify();
  setTimeout(() => {
    n.classList.add('out');
    setTimeout(() => {
      n.remove();
      if (mode === 'toast' && !wrap.children.length) { mode = null; document.body.classList.add('paused'); api.overlay.hide(); }
    }, 360);
  }, 3800);
}

// ---------------------------------------------------------------- top status
function clock() {
  const n = new Date();
  $('oClock').textContent = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
}

function session() {
  const g = ctx.game;
  $('oGame').textContent = g && g.name ? g.name : 'KickBack';
  const since = g && (g.seenAt || g.startedAt);
  if (!since) { $('oSession').textContent = 'Ovládacie centrum'; return; }
  const min = Math.max(1, Math.round((Date.now() - since) / 60000));
  $('oSession').textContent = min < 60 ? `Hráš ${min} min` : `Hráš ${Math.floor(min / 60)} h ${min % 60} min`;
}

function setStat(id, value, pct, extra, level) {
  const el = $(id);
  el.classList.toggle('off', value == null);
  el.querySelector('b').textContent = value == null ? '–' : value;
  el.querySelector('u').style.width = (pct == null ? 0 : Math.min(100, pct)) + '%';
  el.querySelector('em').textContent = extra || '';
  el.classList.toggle('warm', level === 1);
  el.classList.toggle('hot', level === 2);
}

async function refreshStats() {
  let s;
  try { s = await api.stats.read(); } catch { return; }
  const gpu = s.gpu;
  if (gpu) {
    setStat('stGpu', gpu.util + ' %', gpu.util, gpu.temp + ' °C', gpu.temp >= 83 ? 2 : gpu.temp >= 74 ? 1 : 0);
    const vp = (100 * gpu.vramUsed) / gpu.vramTotal;
    setStat('stVram', (gpu.vramUsed / 1024).toFixed(1) + ' GB', vp, 'z ' + Math.round(gpu.vramTotal / 1024), vp > 90 ? 2 : vp > 75 ? 1 : 0);
  } else { setStat('stGpu', null); setStat('stVram', null); }
  if (s.cpu != null) setStat('stCpu', s.cpu + ' %', s.cpu, '', s.cpu > 90 ? 2 : s.cpu > 75 ? 1 : 0);
  if (s.ramTotal) {
    const rp = (100 * s.ramUsed) / s.ramTotal;
    setStat('stRam', s.ramUsed.toFixed(1) + ' GB', rp, 'z ' + Math.round(s.ramTotal), rp > 90 ? 2 : rp > 80 ? 1 : 0);
  }
}

// ---------------------------------------------------------------- control bar
const CARDS = [
  ['resume', 'play', 'Hra', 'Pokračovať'],
  ['home', 'home', 'KickBack', 'Domov'],
  ['music', 'music', 'Hudba', 'Spotify', true],
  ['sound', 'sound', 'Zvuk', 'Hlasitosť', true],
  ['mic', 'mic', 'Mikrofón', 'Zapnutý'],
  ['clips', 'clip', 'Klipy', 'LookAtThis', true],
  ['shot', 'camera', 'Snímka', 'Obrazovky'],
  ['mouse', 'mouse', 'Myš', 'Ovládačom'],
  ['quit', 'close', 'Ukončiť', 'Hru'],
  ['power', 'power', 'Napájanie', 'Vypnúť, uspať', true]
];

function renderCards() {
  const wrap = $('cards');
  wrap.innerHTML = '';
  CARDS.forEach(([id, icon, label, sub, isPanel], i) => {
    const b = document.createElement('button');
    b.className = 'card focusable';
    b.dataset.id = id;
    if (isPanel) b.dataset.panel = id;
    b.style.setProperty('--i', i);
    b.innerHTML = `${svg(icon)}<b></b><small></small>`;
    b.querySelector('b').textContent = label;
    b.querySelector('small').textContent = sub;
    b.addEventListener('click', () => cardAction(id));
    b.addEventListener('focus', () => { sounds.move(); if (armed && armed !== id) disarm(); });
    wrap.appendChild(b);
  });
}

function card(id) { return $('cards').querySelector(`.card[data-id="${id}"]`); }

function renderContext() {
  session();
  const mic = card('mic');
  mic.classList.toggle('on', ctx.micMuted === true);
  mic.querySelector('svg').innerHTML = I[ctx.micMuted ? 'micOff' : 'mic'];
  mic.querySelector('small').textContent = ctx.micMuted == null ? 'Nedostupný' : ctx.micMuted ? 'Stlmený' : 'Zapnutý';
  const quitOk = !!(ctx.game && ctx.game.fg);
  card('quit').classList.toggle('dim', !quitOk);
  const b = ctx.battery;
  $('padBattery').textContent = !b ? '' : b.wired ? 'Ovládač na kábli' : `Batéria ovládača: ${['takmer prázdna', 'nízka', 'stredná', 'plná'][b.level] || '?'}`;
  renderMini();
}

function disarm() {
  if (!armed) return;
  const c = card(armed);
  if (c) { c.classList.remove('armed'); c.querySelector('small').textContent = 'Hru'; }
  document.querySelectorAll('.act.armed').forEach((a) => { a.classList.remove('armed'); a.querySelector('span').textContent = a.dataset.sub; });
  armed = null;
}

async function cardAction(id) {
  if (CARDS.find((c) => c[0] === id)[4]) { if (panel === id) closePanel(); else openPanel(id); sounds.select(); return; }
  if (id !== 'quit') disarm();
  switch (id) {
    case 'resume': return close();
    case 'home': sounds.select(); hideLocal(); return api.launcher.show();
    case 'mic':
      try {
        ctx.micMuted = await api.mic.toggle();
        sounds.toggle();
        renderContext();
        notify(ctx.micMuted ? 'Mikrofón je stlmený' : 'Mikrofón je zapnutý', 'info');
      } catch (e) { sounds.error(); notify(e.message, 'warn'); }
      return;
    case 'shot':
      sounds.select();
      try { await api.screenshot(); } catch (e) { notify(e.message, 'warn'); }
      return;
    case 'mouse':
      sounds.select();
      try { await api.mouse.set(true); } catch (e) { notify(e.message, 'warn'); }
      return;
    case 'quit': {
      const c = card('quit');
      if (c.classList.contains('dim')) { sounds.error(); notify('Neviem, ktorá hra beží', 'warn'); return; }
      if (armed !== 'quit') {
        disarm();
        armed = 'quit';
        sounds.error();
        c.classList.add('armed');
        c.querySelector('small').textContent = 'Znova A';
        return;
      }
      try { await api.game.quit(); sounds.select(); hideLocal(); } catch (e) { sounds.error(); notify(e.message, 'warn'); disarm(); }
    }
  }
}

// ---------------------------------------------------------------- panels
let panelToken = 0;
async function openPanel(name) {
  if (name !== 'music') stopViz();
  const token = ++panelToken;
  const switching = !!panel && !$('panel').hidden;
  panel = name;
  disarm();
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('open', c.dataset.panel === name));
  document.body.classList.add('panel-open');
  const p = $('panel');
  p.hidden = false;
  p.style.opacity = '0';
  // give the panel a moment to fill in, so it grows to its real size in one motion
  const built = Promise.resolve(BUILD[name]());
  await Promise.race([built, wait(220)]);
  if (token !== panelToken) return;
  p.style.opacity = '';
  if (switching) { p.classList.remove('swap'); void p.offsetWidth; p.classList.add('swap'); }
  else morphFrom(p, card(name), { radius: '1.3rem' });
  const focusFirst = () => {
    if (token !== panelToken) return;
    const first = p.querySelector('.focusable');
    if (first && !p.contains(document.activeElement)) first.focus({ preventScroll: true });
  };
  focusFirst();
  built.then(focusFirst);
}

function closePanel() {
  stopViz();
  musicSearch = null;
  $('panel').classList.remove('searching');
  const was = panel;
  const token = ++panelToken;
  panel = null;
  disarm();
  document.querySelectorAll('.card').forEach((c) => c.classList.remove('open'));
  const p = $('panel');
  const finish = () => {
    if (token !== panelToken) return;
    p.hidden = true;
    document.body.classList.remove('panel-open');
    renderMini();
  };
  if (was && !p.hidden && mode === 'full') morphInto(p, card(was)).then(finish);
  else finish();
  if (was && mode === 'full') { const c = card(was); if (c) c.focus({ preventScroll: true }); }
}

function head(title, sub) {
  $('pTitle').textContent = title;
  $('pSub').textContent = sub || '';
  const body = $('pBody');
  body.innerHTML = '';
  return body;
}

// sliders ------------------------------------------------------
const PRETTY = { spotify: 'Spotify', discord: 'Discord', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', steam: 'Steam', steamwebhelper: 'Steam', system: 'Systémové zvuky', obs64: 'OBS', lookatthis: 'LookAtThis', vlc: 'VLC' };
const pretty = (n) => PRETTY[n.toLowerCase()] || n.charAt(0).toUpperCase() + n.slice(1);

function slider({ key, label, icon, iconClass, value, muted, onChange, onMute }) {
  const b = document.createElement('button');
  b.className = 'sl focusable' + (muted ? ' muted' : '');
  b.dataset.key = key;
  b.innerHTML = `<span class="sl-ic ${iconClass || ''}"></span><span class="sl-name"></span><span class="sl-track"><span class="sl-fill"></span></span><span class="sl-val"></span>`;
  const ic = b.querySelector('.sl-ic');
  if (icon.startsWith('<')) ic.innerHTML = icon; else ic.textContent = icon;
  b.querySelector('.sl-name').textContent = label;
  b._v = value;
  b._muted = !!muted;
  let t;
  const paint = () => {
    b.querySelector('.sl-fill').style.width = Math.round(b._v * 100) + '%';
    b.querySelector('.sl-val').textContent = b._muted ? 'Ticho' : Math.round(b._v * 100) + ' %';
    b.classList.toggle('muted', b._muted);
  };
  b.adjust = (d) => {
    b._v = Math.max(0, Math.min(1, Math.round((b._v + d) * 20) / 20));
    paint();
    sounds.move();
    clearTimeout(t);
    t = setTimeout(() => onChange(b._v).catch((e) => notify(e.message, 'warn')), 70);
  };
  b.addEventListener('click', () => {
    b._muted = !b._muted;
    paint();
    sounds.toggle();
    onMute(b._muted).catch((e) => notify(e.message, 'warn'));
  });
  b.addEventListener('focus', () => sounds.move());
  paint();
  return b;
}

async function mixer() {
  try { return await api.mixer.list(); } catch { return null; }
}

// music ----------------------------------------------------------
function npRow() {
  const row = document.createElement('div');
  row.className = 'np-row';
  row.innerHTML = `<div class="m-art" aria-hidden="true">${svg('music')}<span class="eq"><i></i><i></i><i></i></span></div>
    <div class="m-text"><small>Spotify · <span class="mState"></span></small><b class="mTitle"></b><span class="mArtist"></span><div class="m-prog" hidden><span class="mPos"></span><i><u class="mBar"></u></i><span class="mDur"></span></div></div>
    <div class="m-btns">
      <button class="mbtn focusable" data-key="prev" aria-label="Predošlá">${svg('prev')}</button>
      <button class="mbtn big focusable" data-key="playpause" aria-label="Prehrať alebo pozastaviť">${svg('pause', 'i-pause')}${svg('play', 'i-play')}</button>
      <button class="mbtn focusable" data-key="next" aria-label="Ďalšia">${svg('next')}</button>
      ${ctx.spotify && ctx.spotify.loggedIn ? `<button class="mbtn focusable" data-key="search" aria-label="Hľadať hudbu">${svg('search')}</button>` : ''}
    </div>`;
  row.querySelectorAll('.mbtn').forEach((b) => {
    b.addEventListener('click', () => (b.dataset.key === 'search' ? openMusicSearch() : mediaKey(b.dataset.key, b)));
    b.addEventListener('focus', () => sounds.move());
  });
  return row;
}

function paintMedia(scope) {
  const m = ctx.media;
  const t = lastTrack || { title: m && m.running ? 'Spotify' : 'Spotify nebeží', artist: m && m.running ? 'Nič nehrá' : 'Spusti ho na PC' };
  scope.querySelectorAll('.mTitle').forEach((e) => { e.textContent = t.title; });
  scope.querySelectorAll('.mArtist').forEach((e) => { e.textContent = t.artist; });
  scope.querySelectorAll('.mState').forEach((e) => { e.textContent = m && m.playing ? 'Hrá' : 'Pozastavené'; });
  scope.classList.toggle('paused-media', !(m && m.playing));
  // album cover (Web API), when we have it
  const img = (player && player.image) || (m && m.image) || null;
  scope.querySelectorAll('.m-art').forEach((a) => {
    a.classList.toggle('has-img', !!img);
    a.style.backgroundImage = img ? `url("${img}")` : '';
  });
}

// Visualizer + album art + progress, only while the music panel is on screen.
let viz = null, player = null, playerTimer = null;
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function artRgb(url) {
  return new Promise((res) => {
    if (!url) return res([30, 215, 96]);
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data; let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); const w = 1 + sat / 16; r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; n += w; }
        res([r / n, gg / n, b / n].map(Math.round));
      } catch { res([30, 215, 96]); }
    };
    img.onerror = () => res([30, 215, 96]);
    img.src = url;
  });
}
function startViz() {
  if (!viz) {
    viz = new Visualizer($('pViz'), api);
    viz.onFrame = (lv) => $('panel').style.setProperty('--beat', lv.bass.toFixed(3));
  }
  document.body.classList.add('viz-on');
  viz.start();
  clearInterval(playerTimer);
  let tick = 0;
  playerTimer = setInterval(() => { if (++tick % 4 === 0) refreshPlayer(); paintProgress(); }, 250);
  refreshPlayer();
}
function stopViz() {
  document.body.classList.remove('viz-on');
  clearInterval(playerTimer);
  playerTimer = null;
  if (viz) viz.stop();
}
async function refreshPlayer() {
  if (!(ctx.spotify && ctx.spotify.loggedIn) || !api.spotify.player) return;
  let st = null;
  try { st = await api.spotify.player(); } catch { return; }
  if (panel !== 'music' || !st) return;
  const prevImg = player && player.image;
  player = { ...st, fetchedAt: Date.now() };
  if (st.title) lastTrack = { title: st.title, artist: st.artists || '' };
  paintMedia($('panel'));
  const art = $('panel').querySelector('.np-row .m-art');
  if (art && st.image !== prevImg) {
    art.classList.toggle('has-img', !!st.image);
    art.style.backgroundImage = st.image ? `url("${st.image}")` : '';
    artRgb(st.image).then((rgb) => viz && viz.setColors(rgb));
  }
  paintProgress();
}
function paintProgress() {
  const pr = $('panel').querySelector('.m-prog');
  if (!pr) return;
  if (!player || !player.duration) { pr.hidden = true; return; }
  pr.hidden = false;
  const pos = Math.min(player.duration, (player.progress || 0) + (player.isPlaying ? Date.now() - player.fetchedAt : 0));
  pr.querySelector('.mBar').style.width = (100 * pos / player.duration).toFixed(2) + '%';
  pr.querySelector('.mPos').textContent = fmt(pos);
  pr.querySelector('.mDur').textContent = fmt(player.duration);
}

// music search: keyboard on the left, results under it; A plays, B goes back to the player
let musicSearch = null;
function openMusicSearch() {
  sounds.open();
  const body = head('Hľadať hudbu', 'Skladby, interpreti a playlisty');
  $('panel').classList.add('searching');
  let timer = 0, token = 0;
  const results = document.createElement('div');
  results.className = 'pl-strip results';
  const kb = createKeyboard({
    placeholder: 'Čo chceš počúvať?',
    onKey: () => sounds.type && sounds.type(),
    onDone: () => { const f = results.querySelector('.pl'); if (f) f.focus({ preventScroll: true }); },
    onInput: (q) => {
      clearTimeout(timer);
      kb.setCount(q.trim() ? 'Hľadám…' : '');
      if (!q.trim()) { results.innerHTML = ''; return; }
      timer = setTimeout(async () => {
        const my = ++token;
        try {
          const r = await api.spotify.search(q);
          if (my !== token || !musicSearch) return;
          const items = [
            ...r.tracks.map((t) => ({ uri: t.uri, name: t.name, sub: t.artists, image: t.image })),
            ...r.artists.map((a) => ({ uri: a.uri, name: a.name, sub: 'Interpret', image: a.image, round: true })),
            ...r.playlists.map((p) => ({ uri: p.uri, name: p.name, sub: 'Playlist', image: p.image }))
          ];
          kb.setCount(`${items.length} výsledkov`);
          results.innerHTML = '';
          if (!items.length) results.innerHTML = '<p class="p-note">Nič sa nenašlo.</p>';
          items.forEach((it) => results.appendChild(musicTile(it)));
        } catch (e) { kb.setCount(''); notify(e.message, 'warn'); }
      }, 380);
    }
  });
  body.append(kb.el, results);
  musicSearch = kb;
  kb.focus();
}

function closeMusicSearch() {
  musicSearch = null;
  $('panel').classList.remove('searching');
  buildMusic().then(() => { const s = $('panel').querySelector('.mbtn[data-key="search"]'); if (s) s.focus({ preventScroll: true }); });
}

function musicTile(it) {
  const b = document.createElement('button');
  b.className = 'pl focusable' + (it.round ? ' round' : '');
  b.innerHTML = '<span class="pl-cover"></span><b></b><small></small>';
  b.querySelector('b').textContent = it.name;
  b.querySelector('small').textContent = it.sub || '';
  const cover = b.querySelector('.pl-cover');
  if (it.image) cover.style.backgroundImage = `url("${it.image}")`;
  else cover.textContent = (it.name || '?').slice(0, 1).toUpperCase();
  b.addEventListener('focus', () => { sounds.move(); b.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
  b.addEventListener('click', async () => {
    try {
      await api.spotify.play(it.uri);
      sounds.select();
      notify(`Hrá ${it.name}`, 'music');
      setTimeout(refreshMedia, 900);
    } catch (e) { sounds.error(); notify(e.message, 'warn'); }
  });
  return b;
}

async function buildMusic() {
  musicSearch = null;
  $('panel').classList.remove('searching');
  startViz();
  const body = head('Hudba', ctx.spotify && ctx.spotify.user ? `Spotify · ${ctx.spotify.user}` : 'Spotify');
  body.appendChild(npRow());
  paintMedia($('panel'));
  const mx = await mixer();
  if (panel !== 'music') return;
  const sp = mx && mx.apps.find((a) => a.name.toLowerCase() === 'spotify');
  if (sp) {
    body.appendChild(slider({
      key: 'spotify', label: 'Hlasitosť Spotify', icon: svg('music'), iconClass: 'spotify', value: sp.volume, muted: sp.muted,
      onChange: (v) => api.mixer.setApp(sp.name, { volume: v }),
      onMute: (m) => api.mixer.setApp(sp.name, { muted: m })
    }));
  }
  if (!ctx.spotify || !ctx.spotify.loggedIn) {
    const n = document.createElement('p');
    n.className = 'p-note';
    n.textContent = 'Na výber playlistov prepoj Spotify v KickBacku › Nastavenia › Spotify.';
    body.appendChild(n);
    return;
  }
  const strip = document.createElement('div');
  strip.className = 'pl-strip';
  strip.innerHTML = '<p class="p-note">Načítavam playlisty…</p>';
  body.appendChild(strip);
  try {
    if (!playlists) playlists = await api.spotify.playlists();
  } catch (e) {
    strip.innerHTML = '';
    const n = document.createElement('p');
    n.className = 'p-note';
    n.textContent = e.message;
    strip.appendChild(n);
    return;
  }
  if (panel !== 'music') return;
  strip.innerHTML = '';
  if (!playlists.length) { strip.innerHTML = '<p class="p-note">Nemáš žiadne playlisty.</p>'; return; }
  for (const p of playlists) {
    const b = document.createElement('button');
    b.className = 'pl focusable';
    b.innerHTML = '<span class="pl-cover"></span><b></b>';
    b.querySelector('b').textContent = p.name;
    const cover = b.querySelector('.pl-cover');
    if (p.image) cover.style.backgroundImage = `url("${p.image}")`;
    else cover.textContent = p.name.slice(0, 1).toUpperCase();
    b.addEventListener('focus', () => { sounds.move(); b.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
    b.addEventListener('click', async () => {
      try {
        await api.spotify.play(p.uri);
        strip.querySelectorAll('.pl').forEach((x) => x.classList.toggle('playing', x === b));
        sounds.select();
        notify(`Hrá playlist ${p.name}`, 'music');
        setTimeout(refreshMedia, 900);
      } catch (e) { sounds.error(); notify(e.message, 'warn'); }
    });
    strip.appendChild(b);
  }
}

// sound ----------------------------------------------------------
async function buildSound() {
  const body = head('Zvuk', 'Hlasitosť celého PC aj jednotlivých appiek');
  const mx = await mixer();
  if (panel !== 'sound') return;
  if (!mx) { body.innerHTML = '<p class="p-note">Mixér nie je dostupný.</p>'; return; }
  const list = document.createElement('div');
  list.className = 'sl-list';
  list.appendChild(slider({
    key: 'master', label: 'Celý systém', icon: svg('sound'), value: mx.master.volume, muted: mx.master.muted,
    onChange: (v) => api.mixer.master({ volume: v }),
    onMute: (m) => api.mixer.master({ muted: m })
  }));
  const game = ctx.game && ctx.game.fg && ctx.game.fg.exe ? ctx.game.fg.exe.toLowerCase() : '';
  const apps = [...mx.apps].sort((a, b) => (b.name.toLowerCase() === game) - (a.name.toLowerCase() === game) || (a.name === 'System') - (b.name === 'System'));
  for (const a of apps) {
    const low = a.name.toLowerCase();
    const isGame = low === game;
    list.appendChild(slider({
      key: a.name,
      label: isGame && ctx.game.name ? ctx.game.name : pretty(a.name),
      icon: isGame ? svg('play') : low === 'spotify' ? svg('music') : pretty(a.name).slice(0, 1),
      iconClass: low === 'spotify' ? 'spotify' : low === 'discord' ? 'discord' : '',
      value: a.volume, muted: a.muted,
      onChange: (v) => api.mixer.setApp(a.name, { volume: v }),
      onMute: (m) => api.mixer.setApp(a.name, { muted: m })
    }));
  }
  body.appendChild(list);
  const n = document.createElement('p');
  n.className = 'p-note';
  n.textContent = '← → hlasitosť · A stlmiť';
  body.appendChild(n);
}

// actions (clips, power) ---------------------------------------------
function actGrid(items) {
  const g = document.createElement('div');
  g.className = 'acts';
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'act focusable' + (it.cls ? ' ' + it.cls : '');
    b.dataset.id = it.id;
    b.dataset.sub = it.sub;
    b.innerHTML = `${svg(it.icon)}<b></b><span></span>`;
    b.querySelector('b').textContent = it.label;
    b.querySelector('span').textContent = it.sub;
    b.addEventListener('focus', () => { sounds.move(); if (armed && armed !== it.id) disarm(); });
    b.addEventListener('click', async () => {
      if (it.confirm && armed !== it.id) {
        disarm();
        armed = it.id;
        sounds.error();
        b.classList.add('armed');
        b.querySelector('span').textContent = 'Stlač A ešte raz';
        return;
      }
      disarm();
      sounds.select();
      try { await it.run(); } catch (e) { sounds.error(); notify(e.message, 'warn'); }
    });
    g.appendChild(b);
  }
  return g;
}

async function buildClips() {
  const body = head('Klipy', 'Načítavam LookAtThis…');
  let st = null;
  try { st = await api.clips.status(); } catch { /* */ }
  if (panel !== 'clips') return;
  if (!st || !st.installed) {
    $('pSub').textContent = 'LookAtThis nie je nainštalovaný';
    body.innerHTML = '<p class="p-note">Klipy ukladá tvoja appka LookAtThis. Keď ju nainštaluješ a spustíš, ovládaš ju odtiaľto aj skratkou View + X.</p>';
    return;
  }
  $('pSub').textContent = st.running ? 'LookAtThis beží · klip kedykoľvek aj cez View + X' : 'LookAtThis nebeží, spusti ho';
  const fire = (action, msg) => async () => {
    await api.clips.fire(action);
    if (msg) notify(msg, 'clip');
  };
  const items = [{ id: 'clip', icon: 'clip', label: 'Uložiť klip', sub: st.hotkeys.clip || 'bez skratky', cls: 'accent', run: fire('clip') }];
  if (st.actions.short) items.push({ id: 'short', icon: 'bolt', label: 'Krátky klip', sub: st.hotkeys.short, run: fire('short') });
  items.push({ id: 'record', icon: 'rec', label: 'Nahrávanie', sub: 'spustiť / zastaviť', cls: 'danger', run: fire('record') });
  if (st.actions.mark) items.push({ id: 'mark', icon: 'flag', label: 'Značka', sub: st.hotkeys.mark, run: fire('mark', 'Značka pridaná') });
  body.appendChild(actGrid(items));
}

function buildPower() {
  const body = head('Napájanie', 'Hry si najprv ulož');
  body.appendChild(actGrid([
    { id: 'sleep', icon: 'moon', label: 'Uspať PC', sub: 'Režim spánku', confirm: true, run: () => api.power('sleep') },
    { id: 'restart', icon: 'restart', label: 'Reštartovať', sub: 'O 3 sekundy', confirm: true, run: () => api.power('restart') },
    { id: 'shutdown', icon: 'power', label: 'Vypnúť PC', sub: 'O 3 sekundy', cls: 'danger', confirm: true, run: () => api.power('shutdown') },
    { id: 'quitkb', icon: 'exit', label: 'Ukončiť KickBack', sub: 'Zavrie appku', confirm: true, run: () => api.power('quit') }
  ]));
}

const BUILD = { music: buildMusic, sound: buildSound, clips: buildClips, power: buildPower };

// ---------------------------------------------------------------- quick volume (LT/RT with no slider at hand)
let hudTimer = null, master = null, masterSend = null;
async function quickVolume(d) {
  if (!master) { try { master = await api.mixer.master(); } catch { return; } }
  master.volume = Math.max(0, Math.min(1, Math.round((master.volume + d) * 20) / 20));
  const hud = $('vhud');
  hud.querySelector('u').style.width = Math.round(master.volume * 100) + '%';
  hud.querySelector('b').textContent = Math.round(master.volume * 100) + ' %';
  hud.classList.add('on');
  sounds.move();
  clearTimeout(masterSend);
  masterSend = setTimeout(() => api.mixer.master({ volume: master.volume }).catch(() => {}), 60);
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => { hud.classList.remove('on'); master = null; }, 1600);
}

// ---------------------------------------------------------------- media
function renderMini() {
  const m = ctx.media;
  const mini = $('mini');
  mini.hidden = !(m && m.running);
  if (m && m.title) lastTrack = { title: m.title, artist: m.artist || '' };
  paintMedia(mini);
  if (panel === 'music') paintMedia($('panel'));
}

async function refreshMedia() {
  const before = ctx.media;
  try { ctx.media = await api.media.info(); } catch { ctx.media = null; }
  // new song: ask the Web API for its cover; same song: keep the one we have
  if (ctx.media && before && before.title === ctx.media.title && before.image) ctx.media.image = before.image;
  else if (ctx.media && ctx.media.running && ctx.spotify && ctx.spotify.loggedIn && api.spotify.player) {
    try { const p = await api.spotify.player(); if (p && p.image && ctx.media) ctx.media.image = p.image; } catch { /* */ }
  }
  renderMini();
  if (panel === 'music' && !musicSearch) paintMedia($('panel'));
}

async function mediaKey(key, btn) {
  if (btn) { btn.classList.add('tap'); setTimeout(() => btn.classList.remove('tap'), 160); }
  sounds.toggle();
  try { await api.media.key(key); } catch (e) { notify(e.message, 'warn'); }
  setTimeout(refreshMedia, 450); // Spotify updates its title a moment later
}

// ---------------------------------------------------------------- show / hide
function startTimers() {
  stopTimers();
  let tick = 0;
  timers.push(setInterval(() => { refreshStats(); clock(); session(); if (++tick % 2 === 0) refreshMedia(); }, 1000));
}
function stopTimers() { timers.forEach(clearInterval); timers = []; }

function showFull(data) {
  ctx = { ...ctx, ...(data || {}) };
  mode = 'full';
  armed = null;
  renderCards();
  panelToken++;
  stopViz();
  panel = null;
  $('panel').hidden = true;
  document.body.classList.remove('panel-open');
  clock();
  renderContext();
  document.body.classList.remove('paused', 'pill');
  document.body.classList.add('full');
  sounds.open();
  requestAnimationFrame(() => card('resume').focus({ preventScroll: true }));
  refreshStats();
  startTimers();
}

function hideLocal() {
  stopViz();
  mode = null;
  panel = null;
  document.body.classList.remove('full', 'panel-open');
  $('panel').hidden = true;
  stopTimers();
  setTimeout(() => { if (!mode) document.body.classList.add('paused'); }, 400);
}

async function close() {
  sounds.close();
  hideLocal();
  try { await api.overlay.hide(); } catch { /* */ }
}

api.overlay.onShow((data) => {
  if (data.mode === 'full') showFull(data);
  else {
    mode = data.mode;
    document.body.classList.remove('paused', 'full');
    document.body.classList.toggle('pill', data.mode === 'pill');
  }
  if (data.toast) notify(data.toast.text, data.toast.icon);
});
api.overlay.onHide(() => { document.body.classList.remove('pill'); hideLocal(); });
if (api.onNotify) api.onNotify((n) => notify(n.text, n.icon));

// ---------------------------------------------------------------- input (controller arrives from the helper)
function onAction(a) {
  if (mode !== 'full') return;
  const active = document.activeElement;
  const inPanel = active && $('panel').contains(active);
  const dirs = ['left', 'right', 'up', 'down'];

  if (musicSearch && panel === 'music') {
    if (a === 'back') { sounds.back(); closeMusicSearch(); return; }
    if (a === 'x') { musicSearch.backspace(); sounds.move(); return; }
    if (a === 'y') { musicSearch.space(); sounds.move(); return; }
    if (a === 'menu') { const f = $('panel').querySelector('.results .pl'); if (f) f.focus({ preventScroll: true }); return; }
  }
  if (a === 'back') {
    if (inPanel) { sounds.back(); card(panel).focus({ preventScroll: true }); return; }
    if (panel) { sounds.back(); closePanel(); return; }
    return close();
  }
  if (dirs.includes(a)) {
    if (!active || !active.classList.contains('focusable')) { card('resume').focus({ preventScroll: true }); return; }
    if (inPanel && active.classList.contains('sl') && (a === 'left' || a === 'right')) { active.adjust(a === 'right' ? 0.05 : -0.05); jelly(active.querySelector('.sl-ic')); return; }
    if (!inPanel) {
      if (a === 'up' && panel) { const f = $('panel').querySelector('.focusable'); if (f) f.focus({ preventScroll: true }); return; }
      moveFocus(a, $('cards'));
      return;
    }
    const moved = moveFocus(a, $('panel'));
    if (!moved && a === 'down') card(panel).focus({ preventScroll: true });
    return;
  }
  if (a === 'ok') { if (active && active.classList.contains('focusable')) { jelly(active); active.click(); } return; }
  // LT / RT: volume of the focused slider, else Spotify (music panel) or the whole PC (elsewhere)
  if (a === 'lt' || a === 'rt') {
    const d = a === 'rt' ? 0.05 : -0.05;
    const target = active && active.classList.contains('sl') ? active
      : $('panel').querySelector(panel === 'music' ? '.sl[data-key="spotify"]' : '.sl[data-key="master"]');
    if (target) target.adjust(d);
    else quickVolume(d);
    return;
  }
  if (a === 'x') return mediaKey('playpause');
  if (a === 'lb') return mediaKey('prev');
  if (a === 'rb') return mediaKey('next');
}

createInput(onAction, null, { gamepad: false });
api.overlay.onPad((button) => onAction(button));
document.querySelector('.scrim').addEventListener('click', close);

// In a plain browser (mock), open immediately so the overlay can be looked at.
if (!window.kb) showFull(await api.overlay.context());
