import sounds from '../shared/sounds.js';
import { createInput, moveFocus } from '../shared/input.js';

const api = window.kb || (await import('./mock.js')).default;
const $ = (id) => document.getElementById(id);

let ctx = { game: null, micMuted: null, battery: null, mode: null };
let statsTimer = null;
let armedQuit = false;
let visible = false;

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
  document.body.classList.remove('paused');
  document.body.classList.add('show');
  sounds.open();
  requestAnimationFrame(() => document.querySelector('.act').focus({ preventScroll: true }));
  refreshStats();
  clearInterval(statsTimer);
  statsTimer = setInterval(() => { refreshStats(); clock(); session(); }, 1000);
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
document.querySelectorAll('.act').forEach((b) => b.addEventListener('focus', () => { if (visible) sounds.move(); if (b.dataset.act !== 'quit') disarm(); }));
$('center').addEventListener('click', (e) => e.stopPropagation());
document.querySelector('.scrim').addEventListener('click', close);

createInput((a) => {
  if (!visible) return;
  if (a === 'back') return close();
  if (a === 'ok') { const el = document.activeElement; if (el && el.classList.contains('act')) el.click(); return; }
  if (['left', 'right', 'up', 'down'].includes(a)) moveFocus(a, $('actions'));
});

api.overlay.onShow((data) => show(data));
api.overlay.onHide(() => hideLocal());
api.mode.onChange((m) => { ctx.mode = m; renderContext(); });
document.body.classList.add('paused');

// In a plain browser (mock), open immediately so the overlay can be looked at.
if (!window.kb) show(await api.overlay.context());
