import sounds from '../shared/sounds.js';
import { createInput, moveFocus } from '../shared/input.js';

const api = window.kb || (await import('./mock.js')).default;
const $ = (id) => document.getElementById(id);

let ctx = { game: null, micMuted: null, battery: null, mode: null };
let statsTimer = null;
let armedQuit = false;
let visible = false;
let lastTrack = null;   // Spotify hides the track name while paused, so keep the last one

function clock() {
  const n = new Date();
  $('oClock').textContent = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
}

function session() {
  const g = ctx.game;
  $('oGame').textContent = g && g.name ? g.name : 'KickBack';
  if (!g || !g.startedAt) { $('oSession').textContent = 'Žiadna hra zo KickBacku'; return; }
  const min = Math.max(1, Math.round((Date.now() - g.startedAt) / 60000));
  $('oSession').textContent = min < 60 ? `Hráš ${min} min` : `Hráš ${Math.floor(min / 60)} h ${min % 60} min`;
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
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
    const tl = gpu.temp >= 83 ? 2 : gpu.temp >= 74 ? 1 : 0;
    setStat('stGpu', gpu.util + ' %', gpu.util, gpu.temp + ' °C', tl);
    const vp = (100 * gpu.vramUsed) / gpu.vramTotal;
    setStat('stVram', (gpu.vramUsed / 1024).toFixed(1) + ' GB', vp, 'z ' + Math.round(gpu.vramTotal / 1024), vp > 90 ? 2 : vp > 75 ? 1 : 0);
  } else {
    setStat('stGpu', null);
    setStat('stVram', null);
  }
  if (s.cpu != null) setStat('stCpu', s.cpu + ' %', s.cpu, '', s.cpu > 90 ? 2 : s.cpu > 75 ? 1 : 0);
  if (s.ramTotal) {
    const rp = (100 * s.ramUsed) / s.ramTotal;
    setStat('stRam', s.ramUsed.toFixed(1) + ' GB', rp, 'z ' + Math.round(s.ramTotal), rp > 90 ? 2 : rp > 80 ? 1 : 0);
  }
}

function renderContext() {
  session();
  const mic = $('actMic');
  mic.classList.toggle('muted', ctx.micMuted === true);
  $('micState').textContent = ctx.micMuted == null ? 'Nedostupný' : ctx.micMuted ? 'Stlmený' : 'Zapnutý';
  const m = ctx.mode || {};
  const projector = m.active === 'projector';
  $('modeLabel').textContent = projector ? 'Vrátiť stôl' : 'Projektor';
  $('modeSub').textContent = projector ? 'Monitory sa vrátia' : m.hasProjectorProfile ? 'Prepnúť obraz' : 'Najprv nastav v KickBacku';
  const quitOk = !!(ctx.game && ctx.game.fg);
  $('actQuit').disabled = !quitOk;
  $('actQuit').style.opacity = quitOk ? '' : '.45';
  const b = ctx.battery;
  $('padBattery').textContent = !b ? '' : b.wired ? 'Ovládač na kábli' : `Batéria ovládača: ${['takmer prázdna', 'nízka', 'stredná', 'plná'][b.level] || '?'}`;
}

function renderMedia(m) {
  const card = $('media');
  if (!m || !m.running) { card.hidden = true; return; }
  card.hidden = false;
  if (m.title) lastTrack = { title: m.title, artist: m.artist || '' };
  const t = lastTrack || { title: 'Spotify', artist: 'Nič nehrá' };
  const text = card.querySelector('.m-text');
  if ($('mTitle').textContent !== t.title) {
    text.classList.remove('swap');
    void text.offsetWidth;
    text.classList.add('swap');
  }
  $('mTitle').textContent = t.title;
  $('mArtist').textContent = t.artist;
  $('mState').textContent = m.playing ? 'Hrá' : 'Pozastavené';
  card.classList.toggle('paused', !m.playing);
}

async function refreshMedia() {
  try { ctx.media = await api.media.info(); } catch { ctx.media = null; }
  renderMedia(ctx.media);
}

async function mediaKey(btn) {
  btn.classList.add('tap');
  setTimeout(() => btn.classList.remove('tap'), 160);
  sounds.toggle();
  try { await api.media.key(btn.dataset.key); } catch (e) { toast(e.message); }
  setTimeout(refreshMedia, 450); // Spotify updates its title a moment later
}

function disarm() {
  armedQuit = false;
  $('actQuit').classList.remove('armed');
  $('quitLabel').textContent = 'Ukončiť hru';
  $('quitSub').textContent = 'Bez uloženia';
}

function show(data) {
  ctx = { ...ctx, ...(data || {}) };
  visible = true;
  disarm();
  clock();
  renderContext();
  renderMedia(ctx.media);
  document.body.classList.remove('paused');
  document.body.classList.add('show');
  sounds.open();
  requestAnimationFrame(() => document.querySelector('.act').focus({ preventScroll: true }));
  refreshStats();
  clearInterval(statsTimer);
  let tick = 0;
  statsTimer = setInterval(() => { refreshStats(); clock(); session(); if (++tick % 2 === 0) refreshMedia(); }, 1000);
}

function hideLocal() {
  visible = false;
  document.body.classList.remove('show');
  clearInterval(statsTimer);
  statsTimer = null;
  setTimeout(() => { if (!visible) document.body.classList.add('paused'); }, 400);
}

async function close() {
  sounds.close();
  hideLocal();
  try { await api.overlay.hide(); } catch { /* */ }
}

async function act(name) {
  if (name !== 'quit') disarm();
  switch (name) {
    case 'resume': return close();
    case 'home':
      sounds.select();
      hideLocal();
      return api.launcher.show();
    case 'mic':
      try {
        ctx.micMuted = await api.mic.toggle();
        sounds.toggle();
        renderContext();
        toast(ctx.micMuted ? 'Mikrofón je stlmený' : 'Mikrofón je zapnutý');
      } catch (e) { sounds.error(); toast(e.message); }
      return;
    case 'mode':
      try {
        sounds.toggle();
        toast('Prepínam obraz…');
        ctx.mode = await api.mode.toggle();
        renderContext();
      } catch (e) { sounds.error(); toast(e.message); }
      return;
    case 'quit':
      if (!armedQuit) {
        armedQuit = true;
        sounds.error();
        $('actQuit').classList.add('armed');
        $('quitLabel').textContent = 'Naozaj ukončiť?';
        $('quitSub').textContent = 'Stlač A ešte raz';
        return;
      }
      try { await api.game.quit(); sounds.select(); hideLocal(); } catch (e) { sounds.error(); toast(e.message); disarm(); }
      return;
  }
}

document.querySelectorAll('.act').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
document.querySelectorAll('.mbtn').forEach((b) => b.addEventListener('click', () => mediaKey(b)));
document.querySelectorAll('.mbtn').forEach((b) => b.addEventListener('focus', () => { if (visible) sounds.move(); disarm(); }));
$('media').addEventListener('click', (e) => e.stopPropagation());
document.querySelectorAll('.act').forEach((b) => b.addEventListener('focus', () => { if (visible) sounds.move(); if (b.dataset.act !== 'quit') disarm(); }));
$('center').addEventListener('click', (e) => e.stopPropagation());
document.querySelector('.scrim').addEventListener('click', close);

// The controller comes from the helper (XInput) via main, which works even without focus.
// The keyboard still works when the overlay does have focus.
function onAction(a) {
  if (!visible) return;
  if (a === 'back') return close();
  if (a === 'ok') { const el = document.activeElement; if (el && el.classList.contains('focusable')) el.click(); return; }
  if (a === 'x') { const p = $('mPlay'); if (!$('media').hidden) mediaKey(p); return; }
  if (a === 'lb' || a === 'rb') { if (!$('media').hidden) mediaKey(document.querySelector(`.mbtn[data-key="${a === 'lb' ? 'prev' : 'next'}"]`)); return; }
  if (['left', 'right', 'up', 'down'].includes(a)) {
    const el = document.activeElement;
    if (!el || !el.classList.contains('focusable')) { document.querySelector('.act').focus({ preventScroll: true }); return; }
    moveFocus(a, document);
  }
}
createInput(onAction, null, { gamepad: false });
api.overlay.onPad((button) => onAction(button));

api.overlay.onShow((data) => show(data));
api.overlay.onHide(() => hideLocal());
api.mode.onChange((m) => { ctx.mode = m; renderContext(); });
document.body.classList.add('paused');

// In a plain browser (mock), open immediately so the overlay can be looked at.
if (!window.kb) show(await api.overlay.context());
