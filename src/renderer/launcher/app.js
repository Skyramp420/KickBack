import sounds from '../shared/sounds.js';
import { createInput, moveFocus } from '../shared/input.js';
import { focusRing, jelly, morphFrom, morphInto, stretchTo } from '../shared/motion.js';
import { Visualizer } from '../shared/visualizer.js';

const api = window.kb || (await import('./mock.js')).default;
const $ = (id) => document.getElementById(id);
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
const ring = focusRing();

const S = {
  games: [],
  screen: 'home',
  sel: null,
  filter: 'all',
  sort: 'recent',
  query: '',
  settings: { idleSeconds: 45, sounds: true, reduceMotion: false, vibration: true },
  spotify: { loggedIn: false },
  launching: false,
  modal: null,          // 'qm' | 'osk' | null
  lastInput: Date.now()
};

const SCREENS = ['home', 'library', 'settings'];
const SORTS = [['recent', 'Naposledy hrané'], ['az', 'Podľa názvu'], ['most', 'Najviac hrané']];
const IDLE_STEPS = [20, 45, 60, 120, 300, 0];
const OVERLAY_BUTTONS = [
  ['guide', 'Xbox tlačidlo', 'môže sa biť so Steam overlayom a Game Barom'],
  ['guideHold', 'Podržať Xbox tlačidlo', 'krátke stlačenie ostáva Steamu a Game Baru'],
  ['combo', 'Iba View + Menu', 'Xbox tlačidlo nechá úplne na pokoji']
];

// ---------------------------------------------------------------- icons
const IC = {
  play: '<path d="M4 2.5v11l9.5-5.5z" fill="currentColor"/>',
  star: '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  starFill: '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="currentColor"/>',
  folder: '<path d="M1.8 4.2c0-.6.5-1 1-1h3.4l1.5 1.6h5.5c.6 0 1 .4 1 1v6.4c0 .6-.4 1-1 1H2.8c-.5 0-1-.4-1-1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  hide: '<path d="M2 8s2.2-4.2 6-4.2S14 8 14 8s-2.2 4.2-6 4.2S2 8 2 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  info: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6M8 5v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  pad: '<path d="M4.5 4.5h7a3 3 0 0 1 3 3v1.5a2 2 0 0 1-3.6 1.2L10 9H6l-.9 1.2A2 2 0 0 1 1.5 9V7.5a3 3 0 0 1 3-3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  battery: '<rect x="1.8" y="5" width="10.5" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M14 7v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="3.4" y="6.6" width="2.4" height="2.8" rx=".5" fill="currentColor"/>',
  update: '<path d="M8 2.5v7.5M4.8 7l3.2 3.2L11.2 7M3 13h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  music: '<path d="M6 12.2V3.4l7-1.4v8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="4.3" cy="12.2" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="11.3" cy="10.6" r="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  camera: '<rect x="1.8" y="4.4" width="12.4" height="8.6" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8.7" r="2.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.6 4.4l.9-1.6h3l.9 1.6" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  clip: '<rect x="1.8" y="3.5" width="12.4" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6.6 6.2v3.6L9.8 8z" fill="currentColor"/>',
  game: '<path d="M4 2.5v11l9.5-5.5z" fill="currentColor"/>',
  warn: '<path d="M8 2.2l6.2 11H1.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.4v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'
};
const svg = (name) => `<svg viewBox="0 0 16 16" aria-hidden="true">${IC[name] || IC.info}</svg>`;
const NOTE_CLASS = { game: 'mint', update: 'accent', battery: 'warn', warn: 'warn', music: 'mint', clip: 'accent' };

// ---------------------------------------------------------------- small utils
function hue(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

function mono(name) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 3).map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').toUpperCase().slice(0, 3);
}

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function ago(ms) {
  if (!ms) return 'Ešte nehrané';
  const d = Math.floor((Date.now() - ms) / 86400000);
  if (d <= 0) return 'Dnes';
  if (d === 1) return 'Včera';
  if (d < 7) return `Pred ${d} dňami`;
  if (d < 14) return 'Minulý týždeň';
  if (d < 31) return `Pred ${Math.floor(d / 7)} týždňami`;
  if (d < 60) return 'Pred mesiacom';
  if (d < 365) return `Pred ${Math.floor(d / 30)} mesiacmi`;
  return 'Pred viac ako rokom';
}

function playtime(min) {
  if (!min) return '';
  if (min < 60) return `${min} min`;
  return `${Math.round(min / 60).toLocaleString('sk-SK')} h`;
}

function clockText() {
  const n = new Date();
  return String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Dobrú noc' : h < 10 ? 'Dobré ráno' : h < 18 ? 'Pekný deň' : h < 22 ? 'Dobrý večer' : 'Dobrú noc';
}

// Console-style notification, top right.
function notify(text, icon = 'info') {
  const wrap = $('notes');
  const n = document.createElement('div');
  n.className = 'note';
  n.innerHTML = `<span class="ni ${NOTE_CLASS[icon] || ''}">${svg(icon)}</span><span></span>`;
  n.lastChild.textContent = text;
  wrap.prepend(n);
  while (wrap.children.length > 3) wrap.lastChild.remove();
  sounds.notify();
  setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 360); }, 3800);
}

// Decoded images we keep a reference to, so the browser keeps them ready.
const warm = new Map();
// Try a list of image urls in order; resolve with the first that loads.
function loadFirst(urls) {
  const list = urls.filter(Boolean);
  return new Promise((resolve) => {
    const next = () => {
      const u = list.shift();
      if (!u) return resolve(null);
      const img = new Image();
      img.decoding = 'async';
      // decode off the main thread before anyone paints it (big artwork used to hitch the row)
      img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => { warm.set(u, img); if (warm.size > 40) warm.delete(warm.keys().next().value); resolve(u); });
      img.onerror = next;
      img.src = u;
    };
    next();
  });
}

const byId = (id) => S.games.find((g) => g.id === id);

// ---------------------------------------------------------------- tiles
function buildTile(g, tag = 'button') {
  const el = document.createElement(tag);
  el.className = 'tile';
  const h = hue(g.name);
  el.style.setProperty('--hue', `hsl(${h} 85% 55%)`);
  el.innerHTML = '<span class="glow"></span><span class="face"><img alt=""><span class="mono"></span><span class="sheen"></span></span><span class="name"></span>';
  el.querySelector('.face').style.setProperty('--tint', `hsla(${h}, 50%, 34%, .78)`);
  el.querySelector('.mono').textContent = mono(g.name);
  el.querySelector('.name').textContent = g.name;
  const img = el.querySelector('img');
  loadFirst([g.art && g.art.tile, g.art && g.art.fallback]).then((u) => {
    if (!u) return;
    img.src = u;
    img.classList.add('ok');
    el.querySelector('.mono').style.opacity = 0;
  });
  return el;
}

// ---------------------------------------------------------------- home
function homeGames() {
  const list = [...S.games].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.favorite - a.favorite) || a.name.localeCompare(b.name, 'sk'));
  return list.slice(0, 11);
}

function renderRow({ animate = false } = {}) {
  const row = $('row');
  row.innerHTML = '';
  const games = homeGames();
  if (!S.sel || !games.find((g) => g.id === S.sel)) S.sel = games[0] ? games[0].id : null;
  games.forEach((g, i) => {
    const t = buildTile(g);
    t.classList.add('focusable');
    t.dataset.id = g.id;
    t.style.setProperty('--i', i);
    t.setAttribute('aria-label', g.name);
    if (g.id === S.sel) t.classList.add('sel');
    t.addEventListener('focus', () => select(g.id));
    t.addEventListener('click', () => launch(g.id, t));
    row.appendChild(t);
  });
  const more = document.createElement('button');
  more.className = 'tile more focusable';
  more.style.setProperty('--i', games.length);
  more.setAttribute('aria-label', 'Celá knižnica');
  more.innerHTML = `<span class="face"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/></svg></span><span class="name">Celá knižnica · ${S.games.length}</span>`;
  more.addEventListener('focus', () => { row.querySelectorAll('.tile.sel').forEach((t) => t.classList.remove('sel')); more.classList.add('sel'); scrollRow(more); });
  more.addEventListener('click', () => setScreen('library'));
  row.appendChild(more);
  if (animate) replay(row, 'enter', 1400);
  const g = byId(S.sel);
  if (g) updateHero(g, true);
  else showEmptyHero();
}

function replay(el, cls, ms) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}

function scrollRow(tile) {
  const step = 9.4 * rem();
  const x = Math.max(0, tile.offsetLeft - 4 * step);
  $('row').style.transform = `translateX(${-x}px)`;
  ring.kick(40);
}

function select(id) {
  if (S.sel === id && document.querySelector(`.row .tile.sel[data-id="${CSS.escape(id)}"]`)) return;
  S.sel = id;
  sounds.move();
  const row = $('row');
  row.querySelectorAll('.tile').forEach((t) => t.classList.toggle('sel', t.dataset.id === id));
  const tile = row.querySelector(`.tile[data-id="${CSS.escape(id)}"]`);
  if (tile) scrollRow(tile);
  const g = byId(id);
  if (g) updateHero(g);
}

let heroTimer, bgFlip = false, bgToken = 0;
function updateHero(g, instant = false) {
  const hero = $('hero');
  replay(hero, 'swap', 700);
  $('heroSource').textContent = g.sourceLabel || g.source;
  $('heroFav').hidden = !g.favorite;
  const name = $('heroName');
  name.textContent = g.name;
  name.classList.toggle('long', g.name.length > 22);
  const title = hero.querySelector('.hero-title');
  title.classList.remove('has-logo');
  const logo = $('heroLogo');
  logo.removeAttribute('src');
  loadFirst([g.art && g.art.logo]).then((u) => {
    if (!u || S.sel !== g.id) return;
    logo.src = u;
    title.classList.add('has-logo');
  });
  $('heroLast').textContent = ago(g.lastPlayed);
  $('heroTime').textContent = playtime(g.minutes);
  $('heroTimeWrap').hidden = !g.minutes;
  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => {
    setBackground(g);
    // get the neighbours' artwork ready while you look, so the next move is instant
    (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => prefetchAround(g.id), { timeout: 900 });
  }, instant ? 0 : 160);
}

function prefetchAround(id) {
  const tiles = [...document.querySelectorAll('.row .tile[data-id]')];
  const i = tiles.findIndex((t) => t.dataset.id === id);
  if (i < 0) return;
  for (const j of [i + 1, i - 1, i + 2]) {
    const g = tiles[j] && byId(tiles[j].dataset.id);
    if (!g || !g.art) continue;
    loadFirst([g.art.hero, g.art.hero2, g.art.tile]).then((u) => { if (u) artTint(u, hue(g.name)); });
    if (g.art.logo) loadFirst([g.art.logo]);
  }
}

function showEmptyHero() {
  $('heroSource').textContent = 'Knižnica je prázdna';
  $('heroName').textContent = 'Žiadne hry';
  $('heroLast').textContent = 'Steam, Epic ani Xbox hry sa nenašli';
  $('heroTimeWrap').hidden = true;
}

// Average colour of the artwork, favouring saturated pixels, lifted to a pleasant brightness.
const tintCache = new Map();
function artTint(url, fallbackHue) {
  if (tintCache.has(url)) return Promise.resolve(tintCache.get(url));
  const fallback = () => {
    const c = `hsl(${fallbackHue} 60% 45%)`;
    const el = document.createElement('i');
    el.style.color = c;
    document.body.appendChild(el);
    const m = getComputedStyle(el).color.match(/\d+/g).map(Number);
    el.remove();
    return m.slice(0, 3);
  };
  if (!url) return Promise.resolve(fallback());
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        // shrink while decoding, off the main thread: drawing the full 4K image here used to stall a frame
        const small = window.createImageBitmap ? await createImageBitmap(img, { resizeWidth: 24, resizeHeight: 24, resizeQuality: 'low' }) : img;
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(small, 0, 0, 24, 24);
        if (small.close) small.close();
        const d = x.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = max ? (max - min) / max : 0;
          const weight = 0.15 + sat * sat * 2 + (max > 40 ? 0.2 : 0);
          r += d[i] * weight; g += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
        }
        let rgb = [r / w, g / w, b / w];
        const peak = Math.max(...rgb) || 1;
        const lift = Math.min(2.2, 190 / peak);                 // bright enough to tint, never neon
        rgb = rgb.map((v) => Math.round(Math.min(255, v * lift)));
        tintCache.set(url, rgb);
        resolve(rgb);
      } catch { resolve(fallback()); } // canvas tainted (no CORS)
    };
    img.onerror = () => resolve(fallback());
    img.src = url;
  });
}

function setTint(rgb) {
  const st = document.body.style;
  st.setProperty('--tr', rgb[0]);
  st.setProperty('--tg', rgb[1]);
  st.setProperty('--tb', rgb[2]);
}

function setBackground(g) {
  const h = hue(g.name);
  const st = document.body.style;
  st.setProperty('--c1', `hsl(${h} 70% 42%)`);
  st.setProperty('--c2', `hsl(${(h + 40) % 360} 72% 46%)`);
  st.setProperty('--c3', `hsl(${(h + 320) % 360} 60% 38%)`);
  const token = ++bgToken;
  const hero = g.art && g.art.hero, hero2 = g.art && g.art.hero2;
  loadFirst([hero, hero2, g.art && g.art.tile, g.art && g.art.fallback]).then((u) => {
    if (token !== bgToken) return;
    const a = $('heroA'), b = $('heroB');
    const [show, hide] = bgFlip ? [a, b] : [b, a];
    bgFlip = !bgFlip;
    hide.classList.remove('on');
    artTint(u || (g.art && g.art.tile), h).then((rgb) => { if (token === bgToken) setTint(rgb); });
    document.body.classList.toggle('has-art', !!u);
    if (!u) { show.classList.remove('on'); return; }
    show.style.backgroundImage = `url("${u}")`;
    show.classList.toggle('soft', u !== hero && u !== hero2);
    requestAnimationFrame(() => show.classList.add('on'));
  });
}

// ---------------------------------------------------------------- now playing on home
let lastTrack = null;
async function pollMedia() {
  if (S.screen !== 'home' || document.hidden || !api.media) return;
  let m = null;
  try { m = await api.media.info(); } catch { /* helper missing */ }
  const np = $('np');
  const linked = !!(S.spotify && S.spotify.loggedIn);
  if (!m || !m.running) {
    np.hidden = !linked;
    if (linked) { $('npTitle').textContent = 'Spotify'; $('npArtist').textContent = 'Otvoriť ovládanie hudby'; $('npState').textContent = 'Nehrá'; np.classList.add('paused'); }
    return;
  }
  if (m.title) lastTrack = { title: m.title, artist: m.artist || '' };
  const t = lastTrack || { title: 'Spotify', artist: 'Nič nehrá' };
  np.hidden = false;
  $('npTitle').textContent = t.title;
  $('npArtist').textContent = t.artist;
  $('npState').textContent = m.playing ? 'Hrá' : 'Pozastavené';
  np.classList.toggle('paused', !m.playing);
  // album cover from the Web API, fetched once per song
  if (linked && api.spotify.player && npCover.title !== t.title) {
    npCover.title = t.title;
    api.spotify.player().then((p) => {
      const art = np.querySelector('.np-art');
      const img = p && p.image;
      art.classList.toggle('has-img', !!img);
      art.style.backgroundImage = img ? `url("${img}")` : '';
    }).catch(() => { npCover.title = null; });
  }
}
const npCover = { title: null };

async function mediaToggle() {
  if (!api.media) return;
  try { await api.media.key('playpause'); sounds.toggle(); setTimeout(pollMedia, 450); } catch (e) { notify(e.message, 'warn'); }
}

// ---------------------------------------------------------------- library
function filters() {
  const sources = [...new Set(S.games.map((g) => g.source))];
  const labels = { steam: 'Steam', epic: 'Epic', xbox: 'Xbox' };
  return [['all', 'Všetko'], ['fav', 'Obľúbené'], ['recent', 'Nedávno hrané'], ...sources.map((s) => [s, labels[s] || s])];
}

function libGames() {
  let list = [...S.games];
  const f = S.filter;
  if (f === 'fav') list = list.filter((g) => g.favorite);
  else if (f === 'recent') list = list.filter((g) => g.lastPlayed && Date.now() - g.lastPlayed < 30 * 86400000);
  else if (f !== 'all') list = list.filter((g) => g.source === f);
  if (S.query.trim()) {
    const q = fold(S.query.trim());
    list = list.filter((g) => fold(g.name).includes(q) || fold(mono(g.name)) === q);
  }
  const az = (a, b) => a.name.localeCompare(b.name, 'sk');
  if (S.sort === 'az') list.sort(az);
  else if (S.sort === 'most') list.sort((a, b) => (b.minutes || 0) - (a.minutes || 0) || az(a, b));
  else list.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || az(a, b));
  return list;
}

function renderFilters() {
  const wrap = $('filters');
  wrap.innerHTML = '';
  for (const [key, label] of filters()) {
    const b = document.createElement('button');
    b.className = 'chip focusable' + (S.filter === key ? ' on' : '');
    b.textContent = label;
    b.dataset.key = key;
    b.addEventListener('click', () => setFilter(key));
    wrap.appendChild(b);
  }
}

function setFilter(key, { focusChip = true } = {}) {
  if (S.filter === key) return;
  S.filter = key;
  sounds.toggle();
  renderFilters();
  renderGrid();
  if (focusChip) $('filters').querySelector('.chip.on').focus({ preventScroll: true });
}

// LB/RB: previous/next category. Focus stays in the grid if it was there.
function cycleFilter(dir) {
  const keys = filters().map((f) => f[0]);
  const i = keys.indexOf(S.filter);
  const next = keys[(i + dir + keys.length) % keys.length];
  const onCard = document.activeElement && document.activeElement.classList.contains('gcard');
  setFilter(next, { focusChip: !onCard });
  if (onCard) {
    const first = $('grid').querySelector('.gcard');
    (first || $('filters').querySelector('.chip.on')).focus({ preventScroll: true });
  }
}

function renderGrid(keepFocusId) {
  const grid = $('grid');
  grid.innerHTML = '';
  const list = libGames();
  $('libCount').textContent = `${list.length} ${list.length === 1 ? 'hra' : list.length < 5 && list.length > 0 ? 'hry' : 'hier'}`;
  $('libEmpty').hidden = list.length > 0;
  $('emptyTitle').textContent = S.query ? `Nič pre „${S.query}“` : 'Tu zatiaľ nič nie je';
  $('emptyText').textContent = S.query ? 'Skús iné slovo alebo stlač B pre zrušenie hľadania.' : 'Skús iný filter, alebo v Nastaveniach znova načítaj knižnicu.';
  $('sortLabel').textContent = SORTS.find((s) => s[0] === S.sort)[1];
  $('searchLabel').textContent = S.query ? `„${S.query}“` : 'Hľadať';
  $('searchBtn').classList.toggle('on', !!S.query);
  list.forEach((g, i) => {
    const card = document.createElement('button');
    card.className = 'gcard focusable';
    card.dataset.id = g.id;
    card.style.setProperty('--i', Math.min(i, 40));
    card.setAttribute('aria-label', g.name);
    const tile = buildTile(g, 'span');
    tile.querySelector('.name').remove();
    if (g.favorite) tile.insertAdjacentHTML('beforeend', `<svg class="star" viewBox="0 0 16 16" aria-hidden="true">${IC.starFill}</svg>`);
    card.appendChild(tile);
    const n = document.createElement('span');
    n.className = 'gname';
    n.textContent = g.name;
    const sub = document.createElement('span');
    sub.className = 'gsub';
    sub.textContent = [g.sourceLabel, g.minutes ? playtime(g.minutes) : null].filter(Boolean).join(' · ');
    card.append(n, sub);
    card.addEventListener('focus', () => {
      S.sel = g.id;
      sounds.move();
      card.scrollIntoView({ block: 'nearest', behavior: S.settings.reduceMotion ? 'auto' : 'smooth' });
    });
    card.addEventListener('click', () => launch(g.id, tile));
    grid.appendChild(card);
  });
  if (keepFocusId) {
    const c = grid.querySelector(`.gcard[data-id="${CSS.escape(keepFocusId)}"]`);
    if (c) c.focus({ preventScroll: true });
  }
}

// Grid navigation by rows and columns, so Up always means "the game above".
function gridMove(dir, active) {
  const grid = $('grid');
  const cards = [...grid.querySelectorAll('.gcard')];
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
  const i = cards.indexOf(active);
  let to = null;
  if (dir === 'left' && i % cols !== 0) to = cards[i - 1];
  else if (dir === 'right' && (i + 1) % cols !== 0) to = cards[i + 1];
  else if (dir === 'up') to = i - cols >= 0 ? cards[i - cols] : ($('filters').querySelector('.chip.on') || $('filters').querySelector('.chip'));
  else if (dir === 'down') {
    const lastRow = Math.floor((cards.length - 1) / cols);
    if (Math.floor(i / cols) < lastRow) to = cards[Math.min(i + cols, cards.length - 1)];
  }
  if (to) { to.focus({ preventScroll: true }); if (!to.classList.contains('gcard')) sounds.move(); }
}

// ---------------------------------------------------------------- search with on-screen keyboard
const OSK_ROWS = [
  '1234567890'.split(''),
  'qwertyuiop'.split(''),
  [...'asdfghjkl'.split(''), '-'],
  [...'zxcvbnm'.split(''), ':', "'", '.'],
  [['space', 'Medzera'], ['back', '⌫'], ['clear', 'Vymazať'], ['done', 'Hotovo']]
];

function buildOsk() {
  const wrap = $('oskKeys');
  wrap.innerHTML = '';
  for (const row of OSK_ROWS) {
    for (const k of row) {
      const b = document.createElement('button');
      b.className = 'key focusable';
      if (Array.isArray(k)) {
        b.dataset.act = k[0];
        b.textContent = k[1];
        b.classList.add(k[0] === 'space' ? 'space' : 'wide');
        if (k[0] === 'done') b.classList.add('done');
      } else {
        b.dataset.ch = k;
        b.textContent = k.toUpperCase();
      }
      b.addEventListener('click', () => oskPress(b));
      wrap.appendChild(b);
    }
  }
}

function countText(n) { return `${n} ${n === 1 ? 'hra' : n < 5 && n > 0 ? 'hry' : 'hier'}`; }

function setQuery(q) {
  if ($('searchInput').value !== q) $('searchInput').value = q;
  if (S.oskFor === 'music') { S.mquery = q; musicSearchSoon(q); return; }
  S.query = q;
  renderGrid();
  $('oskCount').textContent = q ? countText(libGames().length) : '';
}

function oskPress(b) {
  b.classList.add('tap');
  setTimeout(() => b.classList.remove('tap'), 140);
  sounds.type();
  const cur = S.oskFor === 'music' ? (S.mquery || '') : S.query;
  if (b.dataset.ch) setQuery(cur + b.dataset.ch);
  else if (b.dataset.act === 'space') setQuery(cur + ' ');
  else if (b.dataset.act === 'back') setQuery(cur.slice(0, -1));
  else if (b.dataset.act === 'clear') setQuery('');
  else if (b.dataset.act === 'done') closeSearch(true);
}

// One keyboard for both: game search in the library, music search in the Spotify center.
function openSearch(forWhat = 'library') {
  if (forWhat === 'music' && !(S.spotify && S.spotify.loggedIn)) {
    sounds.error();
    notify('Hľadanie hudby potrebuje prepojený Spotify účet (Nastavenia › Spotify)', 'music');
    return;
  }
  S.oskFor = forWhat;
  $('musicHub').classList.toggle('msearch', forWhat === 'music');
  if (forWhat === 'library' && S.screen !== 'library') setScreen('library', { focus: false });
  S.modal = 'osk';
  $('osk').hidden = false;
  document.body.classList.toggle('searching', forWhat === 'library');
  $('searchInput').placeholder = forWhat === 'music' ? 'Skladba, interpret alebo playlist' : 'Názov hry';
  sounds.open();
  setQuery(forWhat === 'music' ? (S.mquery || '') : S.query);
  morphFrom($('osk'), forWhat === 'music' ? $('mhSearchBtn') : $('searchBtn'), { radius: '1.3rem', duration: 680 });
  $('oskKeys').querySelector('.key[data-ch="a"]').focus({ preventScroll: true });
}

function closeSearch(keep) {
  const forWhat = S.oskFor || 'library';
  S.modal = forWhat === 'music' ? 'music' : null;
  const from = forWhat === 'music' ? $('mhSearchBtn') : $('searchBtn');
  morphInto($('osk'), from).then(() => { if (S.modal !== 'osk') $('osk').hidden = true; });
  sounds.close();
  if (forWhat === 'music') {
    $('musicHub').classList.remove('msearch');
    if (!keep) { S.mquery = ''; paintShelf(); }
    const first = $('mhStrip').querySelector('.mi');
    (first || $('mhSearchBtn')).focus({ preventScroll: true });
    return;
  }
  document.body.classList.remove('searching');
  if (!keep) setQuery('');
  const first = $('grid').querySelector('.gcard');
  (first || $('searchBtn')).focus({ preventScroll: true });
}

// ---------------------------------------------------------------- Spotify center
const MH = { viz: null, timer: 0, tick: 0, state: null, playlists: null, vol: null, searchTimer: 0, searchToken: 0 };
const fmtTime = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

async function openMusic() {
  if (S.modal) return;
  S.modal = 'music';
  const hub = $('musicHub');
  hub.hidden = false;
  hub.classList.remove('out');
  sounds.open();
  morphFrom($('mhWrap'), $('np'), { radius: '1.4rem', duration: 720 });
  if (!MH.viz) {
    MH.viz = new Visualizer($('mhViz'), api);
    MH.viz.onFrame = (lv) => hub.style.setProperty('--beat', lv.bass.toFixed(3));
  }
  MH.viz.start();
  const linked = !!(S.spotify && S.spotify.loggedIn);
  $('mhShuffle').hidden = !linked;
  $('mhRepeat').hidden = !linked;
  $('mhProg').classList.toggle('off', !linked);
  $('mhProg').classList.toggle('focusable', linked);
  $('mhPlay').focus({ preventScroll: true });
  MH.tick = 0;
  clearInterval(MH.timer);
  MH.timer = setInterval(() => { if (++MH.tick % 4 === 0) refreshMusic(); paintProgress(); }, 250);
  refreshMusic(true);
  loadVolume();
  if (!S.mquery) loadShelf();
}

function closeMusic() {
  if (S.modal !== 'music') return;
  S.modal = null;
  clearInterval(MH.timer);
  if (MH.viz) MH.viz.stop();
  const hub = $('musicHub');
  hub.classList.add('out');
  morphInto($('mhWrap'), $('np'));
  setTimeout(() => { if (S.modal !== 'music') { hub.hidden = true; hub.classList.remove('out'); } }, 360);
  sounds.close();
  $('np').focus({ preventScroll: true });
  pollMedia();
}

async function refreshMusic(first = false) {
  let st = null, local = null;
  if (S.spotify && S.spotify.loggedIn) { try { st = await api.spotify.player(); } catch { /* not premium / offline */ } }
  try { local = await api.media.info(); } catch { /* */ }
  if (S.modal !== 'music' && S.modal !== 'osk') return;
  if (local && local.title) lastTrack = { title: local.title, artist: local.artist || '' };
  const title = (st && st.title) || (lastTrack && lastTrack.title) || (local && local.running ? 'Spotify' : 'Spotify nebeží');
  const artist = (st && st.artists) || (lastTrack && lastTrack.artist) || (local && local.running ? '' : 'Spusti Spotify na PC');
  const playing = st && st.title ? st.isPlaying : !!(local && local.playing);
  const prev = MH.state;
  MH.state = { ...(st || {}), title, artist, playing, fetchedAt: Date.now() };
  const hub = $('musicHub');
  hub.classList.toggle('paused', !playing);
  $('mhState').textContent = playing ? 'Hrá' : 'Pozastavené';
  const dev = $('mhDevice');
  dev.hidden = !(st && st.device);
  dev.textContent = st && st.device ? `na ${st.device}` : '';
  // playing on the phone or a speaker: one press moves it to this PC
  $('mhHere').hidden = !(st && st.deviceType && st.deviceType !== 'Computer');
  if (!prev || prev.title !== title) {
    for (const id of ['mhTitle', 'mhArtist']) replay($(id), 'swap', 700);
  }
  $('mhTitle').textContent = title;
  $('mhArtist').textContent = artist;
  const album = (st && st.album) || '';
  $('mhAlbum').textContent = album && album.toLowerCase() !== String(title).toLowerCase() ? album : '';
  $('mhShuffle').classList.toggle('on', !!(st && st.shuffle));
  const rep = $('mhRepeat');
  rep.classList.toggle('on', !!(st && st.repeat && st.repeat !== 'off'));
  rep.classList.toggle('track', !!(st && st.repeat === 'track'));
  const img = st && st.image;
  if (first || !prev || prev.image !== img) {
    const art = $('mhArt');
    art.classList.toggle('has-img', !!img);
    art.style.backgroundImage = img ? `url("${img}")` : '';
    if (!first && prev && prev.title !== title) art.animate([{ transform: 'scale(.94)', opacity: .4 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.32,1.25,.5,1)' });
    // the cover, huge and blurred, is the backdrop (cheap: it never changes between songs)
    $('mhBackdrop').style.backgroundImage = img ? `url("${img}")` : '';
    if (!first && prev && prev.title !== title && S.spotify && S.spotify.loggedIn) loadQueueSoon();
    artTint(img, 140).then((rgb) => {
      hub.style.setProperty('--mr', rgb[0]); hub.style.setProperty('--mg', rgb[1]); hub.style.setProperty('--mb', rgb[2]);
      if (MH.viz) MH.viz.setColors(img ? rgb : [30, 215, 96]);
    });
  }
  paintProgress();
}

function paintProgress() {
  const st = MH.state;
  if (!st || !st.duration) { $('mhBar').style.width = '0%'; $('mhPos').textContent = '–'; $('mhDur').textContent = '–'; return; }
  const pos = Math.min(st.duration, (st.progress || 0) + (st.playing ? Date.now() - st.fetchedAt : 0));
  $('mhBar').style.width = (100 * pos / st.duration).toFixed(2) + '%';
  $('mhPos').textContent = fmtTime(pos);
  $('mhDur').textContent = fmtTime(st.duration);
}

async function musicKey(key, btn) {
  if (btn) jelly(btn);
  sounds.toggle();
  try { await api.media.key(key); } catch (e) { notify(e.message, 'warn'); }
  setTimeout(() => refreshMusic(), 450);
}

async function seekBy(ms) {
  const st = MH.state;
  if (!st || !st.duration || !(S.spotify && S.spotify.loggedIn)) return;
  const pos = Math.min(st.duration - 1000, Math.max(0, (st.progress || 0) + (st.playing ? Date.now() - st.fetchedAt : 0) + ms));
  Object.assign(st, { progress: pos, fetchedAt: Date.now() });
  paintProgress();
  sounds.move();
  clearTimeout(MH.seekTimer);
  MH.seekTimer = setTimeout(() => api.spotify.seek(pos).catch((e) => notify(e.message, 'warn')), 250);
}

async function loadVolume() {
  const sl = $('mhVol');
  try {
    const mx = await api.mixer.list();
    const sp = mx.apps.find((a) => a.name.toLowerCase() === 'spotify');
    MH.vol = sp ? { name: sp.name, v: sp.volume, muted: sp.muted } : null;
  } catch { MH.vol = null; }
  sl.hidden = !MH.vol;
  paintVolume();
}

function paintVolume() {
  if (!MH.vol) return;
  const sl = $('mhVol');
  sl.querySelector('.sl-fill').style.width = Math.round(MH.vol.v * 100) + '%';
  sl.querySelector('.sl-val').textContent = MH.vol.muted ? 'Ticho' : Math.round(MH.vol.v * 100) + ' %';
  sl.classList.toggle('muted', MH.vol.muted);
}

function volAdjust(d) {
  if (!MH.vol) return;
  MH.vol.v = Math.max(0, Math.min(1, Math.round((MH.vol.v + d) * 20) / 20));
  paintVolume();
  sounds.move();
  clearTimeout(MH.volTimer);
  MH.volTimer = setTimeout(() => api.mixer.setApp(MH.vol.name, { volume: MH.vol.v }).catch((e) => notify(e.message, 'warn')), 70);
}

// The item in a row closest (horizontally) to where you come from.
function nearestIn(row, from) {
  const fx = from.getBoundingClientRect();
  const cx = fx.left + fx.width / 2;
  let best = null, bd = Infinity;
  for (const el of row.querySelectorAll('.mi')) {
    const r = el.getBoundingClientRect();
    const d = Math.abs(r.left + r.width / 2 - cx);
    if (d < bd) { bd = d; best = el; }
  }
  return best;
}

// The shelf under the player: a few rows (next up, your playlists, recently played, search results).
function musicItem(it, i, rowItems) {
  const b = document.createElement('button');
  b.className = 'mi focusable' + (it.round ? ' round' : '');
  b.style.setProperty('--i', Math.min(i, 14));
  b.innerHTML = '<span class="mi-cover"></span><b></b><small></small>';
  const cover = b.querySelector('.mi-cover');
  if (it.image) cover.style.backgroundImage = `url("${it.image}")`;
  else cover.textContent = (it.name || '?').slice(0, 1).toUpperCase();
  b.querySelector('b').textContent = it.name;
  b.querySelector('small').textContent = it.sub || '';
  b.addEventListener('focus', () => { sounds.move(); b.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
  b.addEventListener('click', async () => {
    try {
      // from the queue: play from that song on, keeping the rest of the queue after it
      await api.spotify.play(it.queue ? rowItems.slice(i).map((x) => x.uri) : it.uri);
      sounds.select();
      notify(`Hrá ${it.name}`, 'music');
      setTimeout(() => { refreshMusic(); loadQueueSoon(); }, 900);
    } catch (e) { sounds.error(); notify(e.message, 'warn'); }
  });
  return b;
}

function renderShelf(rows) {
  const shelf = $('mhStrip');
  const keep = document.activeElement && document.activeElement.closest('#mhStrip') ? document.activeElement.closest('.mh-row') : null;
  const keepKey = keep && keep.dataset.key;
  shelf.innerHTML = '';
  for (const row of rows) {
    const sec = document.createElement('section');
    sec.className = 'mh-row';
    sec.dataset.key = row.key;
    const h = document.createElement('h3');
    h.textContent = row.title;
    sec.appendChild(h);
    const strip = document.createElement('div');
    strip.className = 'mh-strip';
    if (row.note) {
      const p = document.createElement('p');
      p.className = 'mh-note';
      p.textContent = row.note;
      strip.appendChild(p);
    } else row.items.forEach((it, i) => strip.appendChild(musicItem(it, i, row.items)));
    sec.appendChild(strip);
    shelf.appendChild(sec);
  }
  if (keepKey) { const again = shelf.querySelector(`.mh-row[data-key="${keepKey}"] .mi`); if (again) again.focus({ preventScroll: true }); }
}

const MUSIC_ROWS = { queue: null, playlists: null, recent: null };
function paintShelf() {
  if (S.mquery) return;
  if (!(S.spotify && S.spotify.loggedIn)) {
    renderShelf([{ key: 'info', title: 'Playlisty a hľadanie', note: 'Prepoj Spotify v Nastaveniach (Premium) a uvidíš tu ďalšie skladby v poradí, svoje playlisty aj hľadanie hudby. Prehrávanie a hlasitosť fungujú aj bez toho.' }]);
    return;
  }
  const rows = [];
  const q = MUSIC_ROWS.queue;
  if (q && q.items && q.items.length) rows.push({ key: 'queue', title: 'Ďalej v poradí', items: q.items.map((t) => ({ ...t, sub: t.artists, queue: true })) });
  const pl = MUSIC_ROWS.playlists;
  if (pl) rows.push(pl.error ? { key: 'pl', title: 'Tvoje playlisty', note: pl.error }
    : pl.items.length ? { key: 'pl', title: 'Tvoje playlisty', items: pl.items.map((p) => ({ uri: p.uri, name: p.name, image: p.image, sub: p.count ? `${p.count} skladieb` : 'Playlist' })) }
    : { key: 'pl', title: 'Tvoje playlisty', note: 'Nemáš žiadne playlisty.' });
  else rows.push({ key: 'pl', title: 'Tvoje playlisty', note: 'Načítavam…' });
  // when the queue is empty, recently played fills the first row
  const rc = MUSIC_ROWS.recent;
  if ((!q || !q.items || !q.items.length) && rc && rc.items && rc.items.length) rows.unshift({ key: 'recent', title: 'Naposledy počúvané', items: rc.items.map((t) => ({ ...t, sub: t.artists })) });
  if (S.spotify.relink) rows.push({ key: 'relink', title: 'Nové funkcie', note: 'Na zobrazenie poradia a naposledy počúvaných prepoj Spotify znova v Nastaveniach.' });
  renderShelf(rows.slice(0, 2));
}

async function loadShelf() {
  paintShelf();
  if (!(S.spotify && S.spotify.loggedIn)) return;
  const jobs = [];
  if (!MUSIC_ROWS.playlists || MUSIC_ROWS.playlists.error) {
    jobs.push(api.spotify.playlists().then((items) => { MUSIC_ROWS.playlists = { items }; }, (e) => { MUSIC_ROWS.playlists = { error: e.message }; }));
  }
  jobs.push(loadQueue());
  if (!MUSIC_ROWS.recent && api.spotify.recent) jobs.push(api.spotify.recent().then((items) => { MUSIC_ROWS.recent = { items }; }, () => { MUSIC_ROWS.recent = { items: [] }; }));
  await Promise.all(jobs);
  if (S.modal === 'music' || S.modal === 'osk') paintShelf();
}

async function loadQueue() {
  if (!api.spotify.queue) return;
  try { MUSIC_ROWS.queue = { items: await api.spotify.queue() }; } catch { MUSIC_ROWS.queue = { items: [] }; }
}
function loadQueueSoon() {
  clearTimeout(MH.queueTimer);
  MH.queueTimer = setTimeout(async () => { await loadQueue(); if (S.modal === 'music') paintShelf(); }, 700);
}

function musicSearchSoon(q) {
  clearTimeout(MH.searchTimer);
  $('oskCount').textContent = q.trim() ? 'Hľadám…' : '';
  if (!q.trim()) { paintShelf(); return; }
  MH.searchTimer = setTimeout(async () => {
    const token = ++MH.searchToken;
    try {
      const r = await api.spotify.search(q);
      if (token !== MH.searchToken) return;
      const tracks = r.tracks.map((t) => ({ uri: t.uri, name: t.name, image: t.image, sub: t.artists }));
      const other = [
        ...r.artists.map((a) => ({ uri: a.uri, name: a.name, image: a.image, sub: 'Interpret', round: true })),
        ...r.playlists.map((p) => ({ uri: p.uri, name: p.name, image: p.image, sub: 'Playlist' }))
      ];
      const n = tracks.length + other.length;
      $('oskCount').textContent = `${n} výsledkov`;
      const rows = [];
      if (tracks.length) rows.push({ key: 's-tracks', title: `Skladby · „${q.trim()}“`, items: tracks });
      if (other.length) rows.push({ key: 's-other', title: 'Interpreti a playlisty', items: other });
      renderShelf(rows.length ? rows : [{ key: 's-none', title: `„${q.trim()}“`, note: 'Nič sa nenašlo.' }]);
    } catch (e) { $('oskCount').textContent = ''; notify(e.message, 'warn'); }
  }, 380);
}

// ---------------------------------------------------------------- quick menu
function openQuick(id) {
  const g = byId(id);
  if (!g) return;
  S.modal = 'qm';
  const h = hue(g.name);
  const tile = $('qmTile');
  tile.style.setProperty('--tint', `hsl(${h} 50% 34%)`);
  tile.style.backgroundImage = '';
  tile.textContent = mono(g.name);
  loadFirst([g.art && g.art.tile, g.art && g.art.fallback]).then((u) => { if (u) { tile.textContent = ''; tile.style.backgroundImage = `url("${u}")`; } });
  $('qmSource').textContent = [g.sourceLabel, g.minutes ? playtime(g.minutes) : null, ago(g.lastPlayed)].filter(Boolean).join(' · ');
  $('qmName').textContent = g.name;
  const items = [
    ['play', 'Hrať', () => {
      closeQuick();
      const t = document.querySelector(`.row .tile[data-id="${CSS.escape(id)}"]`) || document.querySelector(`.gcard[data-id="${CSS.escape(id)}"] .tile`);
      launch(id, t);
    }],
    [g.favorite ? 'starFill' : 'star', g.favorite ? 'Odobrať z obľúbených' : 'Pridať medzi obľúbené', () => { closeQuick(); toggleFavorite(id); }],
    ['folder', 'Otvoriť priečinok hry', async () => { closeQuick(); try { await api.library.openFolder(id); } catch (e) { notify(e.message, 'warn'); } }],
    ['hide', 'Skryť z knižnice', () => { closeQuick(); hideGame(id); }, 'danger']
  ];
  const list = $('qmList');
  list.innerHTML = '';
  for (const [icon, label, fn, cls] of items) {
    const b = document.createElement('button');
    b.className = 'qm-item focusable' + (cls ? ' ' + cls : '');
    b.innerHTML = svg(icon) + '<span></span>';
    b.lastChild.textContent = label;
    b.addEventListener('click', fn);
    list.appendChild(b);
  }
  S.qmReturn = document.activeElement;
  const from = S.qmReturn && S.qmReturn.classList && S.qmReturn.classList.contains('focusable')
    ? (S.qmReturn.querySelector('.face') || S.qmReturn) : null;
  S.qmFrom = from;
  const scrim = $('qmScrim');
  scrim.classList.remove('out');
  scrim.hidden = false;
  sounds.open();
  morphFrom($('qm'), from, { radius: '1.9rem' });
  list.firstChild.focus({ preventScroll: true });
}

function closeQuick() {
  if (S.modal !== 'qm') return;
  S.modal = null;
  const scrim = $('qmScrim');
  scrim.classList.add('out');
  const from = S.qmFrom && S.qmFrom.isConnected ? S.qmFrom : null;
  morphInto($('qm'), from).then(() => { if (S.modal !== 'qm') { scrim.hidden = true; scrim.classList.remove('out'); } });
  if (!from) setTimeout(() => { if (S.modal !== 'qm') { scrim.hidden = true; scrim.classList.remove('out'); } }, 240);
  const back = S.qmReturn;
  if (back && document.contains(back)) back.focus({ preventScroll: true });
}

async function toggleFavorite(id) {
  if (!id) return;
  try {
    const on = await api.library.favorite(id);
    const g = byId(id);
    if (g) g.favorite = on;
    sounds.toggle();
    notify(on ? `${g.name} je medzi obľúbenými` : `${g.name} už nie je obľúbená`, 'star');
    if (S.screen === 'library') renderGrid(id);
    if (S.screen === 'home' && g && S.sel === id) $('heroFav').hidden = !on;
  } catch (e) { notify(e.message, 'warn'); }
}

async function hideGame(id) {
  const g = byId(id);
  if (!g) return;
  const cards = [...$('grid').querySelectorAll('.gcard')];
  const idx = cards.findIndex((c) => c.dataset.id === id);
  try {
    await api.library.hide(id);
    S.games = S.games.filter((x) => x.id !== id);
    S.settings.hiddenCount = (S.settings.hiddenCount || 0) + 1;
    sounds.back();
    notify(`${g.name} je skrytá. Vrátiš ju v Nastaveniach.`, 'hide');
    if (S.screen === 'library') {
      renderGrid();
      const next = $('grid').querySelectorAll('.gcard')[Math.max(0, Math.min(idx, cards.length - 2))];
      if (next) next.focus({ preventScroll: true });
    } else {
      if (S.sel === id) S.sel = null;
      renderRow();
      focusSelectedTile();
    }
  } catch (e) { notify(e.message, 'warn'); }
}

// ---------------------------------------------------------------- settings
async function loadSettings() {
  try { S.settings = { ...S.settings, ...(await api.settings.get()) }; } catch { /* */ }
  try { S.spotify = await api.spotify.status(); } catch { /* */ }
  sounds.setEnabled(S.settings.sounds);
  document.body.classList.toggle('reduce-motion', !!S.settings.reduceMotion);
  renderSettings();
}

function renderSettings() {
  const st = S.settings;
  $('soundsSw').classList.toggle('on', !!st.sounds);
  $('vibrationSw').classList.toggle('on', st.vibration !== false);
  $('motionSw').classList.toggle('on', !!st.reduceMotion);
  $('idleLabel').textContent = st.idleSeconds ? (st.idleSeconds < 60 ? `${st.idleSeconds} s` : `${st.idleSeconds / 60} min`) : 'Nikdy';
  $('version').textContent = st.version ? 'verzia ' + st.version : '';
  const ov = OVERLAY_BUTTONS.find((o) => o[0] === st.overlayButton) || OVERLAY_BUTTONS[1];
  $('ovLabel').textContent = ov[1];
  $('ovHelp').textContent = ov[2];
  $('ovGlyph').innerHTML = ov[0] === 'combo' ? '<span class="btn-glyph g-n">View</span>+<span class="btn-glyph g-n">Menu</span>' : `<span class="btn-glyph g-n">${ov[0] === 'guideHold' ? 'Podržať Xbox' : 'Xbox'}</span>`;
  const hc = st.hiddenCount || 0;
  $('unhideLabel').textContent = hc ? `${hc} · zobraziť všetky` : 'Žiadne';
  if (document.activeElement !== $('sgdbKey')) $('sgdbKey').value = st.steamGridDbKey || '';
  const sp = S.spotify || {};
  if (document.activeElement !== $('spClient')) $('spClient').value = sp.clientId || '';
  if (sp.redirect) $('spRedirect').textContent = sp.redirect;
  $('spLoginLabel').textContent = sp.loggedIn ? (sp.relink ? 'Prepojiť Spotify znova' : 'Odpojiť Spotify') : 'Prepojiť Spotify';
  $('spState').textContent = sp.loggedIn ? (sp.relink ? 'kvôli poradiu skladieb' : `Prepojené${sp.user ? ' · ' + sp.user : ''}`) : sp.clientId ? 'Neprepojené' : 'Najprv vlož Client ID';
  renderUpdate();
}

function toggleSetting(key, after) {
  return async () => {
    const cur = key === 'vibration' ? S.settings[key] !== false : !!S.settings[key];
    S.settings[key] = !cur;
    if (after) after(S.settings[key]);
    try { await api.settings.set(key, S.settings[key]); } catch (e) { notify(e.message, 'warn'); }
    sounds.toggle();
    renderSettings();
  };
}

function wireSettings() {
  $('sgdbKey').addEventListener('change', async (e) => {
    await api.settings.set('steamGridDbKey', e.target.value.trim());
    S.settings.steamGridDbKey = e.target.value.trim();
    notify('Kľúč uložený, artworky sa doťahujú', 'update');
    api.library.refresh().catch(() => {});
  });
  $('rescan').addEventListener('click', async () => {
    $('rescanState').textContent = 'Načítavam…';
    try { setGames(await api.library.refresh()); $('rescanState').textContent = `${S.games.length} hier`; sounds.select(); }
    catch (e) { $('rescanState').textContent = ''; notify(e.message, 'warn'); }
  });
  $('reart').addEventListener('click', async () => {
    try { setGames(await api.library.resetArtwork()); notify('Artworky sa sťahujú znova', 'update'); } catch (e) { notify(e.message, 'warn'); }
  });
  $('unhide').addEventListener('click', async () => {
    if (!S.settings.hiddenCount) return;
    try {
      await api.library.unhideAll();
      S.settings.hiddenCount = 0;
      sounds.select();
      renderSettings();
      notify('Všetky skryté hry sú späť', 'info');
    } catch (e) { notify(e.message, 'warn'); }
  });
  $('spClient').addEventListener('change', async (e) => {
    try { S.spotify = await api.spotify.setClientId(e.target.value); renderSettings(); notify('Client ID uložené, teraz prepoj Spotify', 'music'); }
    catch (err) { sounds.error(); notify(err.message, 'warn'); }
  });
  $('spLogin').addEventListener('click', async () => {
    try {
      if (S.spotify.loggedIn && !S.spotify.relink) { S.spotify = await api.spotify.logout(); notify('Spotify odpojený', 'music'); }
      else {
        notify('Dokonči prihlásenie v prehliadači', 'music');
        $('spState').textContent = 'Čakám na prehliadač…';
        S.spotify = await api.spotify.login();
        MUSIC_ROWS.playlists = null; MUSIC_ROWS.queue = null; MUSIC_ROWS.recent = null;
        notify(`Spotify prepojený${S.spotify.user ? ' · ' + S.spotify.user : ''}`, 'music');
      }
    } catch (e) { sounds.error(); notify(e.message, 'warn'); }
    renderSettings();
  });
  $('sounds').addEventListener('click', toggleSetting('sounds', (v) => sounds.setEnabled(v)));
  $('vibration').addEventListener('click', toggleSetting('vibration'));
  $('motion').addEventListener('click', toggleSetting('reduceMotion', (v) => document.body.classList.toggle('reduce-motion', v)));
  $('idle').addEventListener('click', async () => {
    const i = IDLE_STEPS.indexOf(S.settings.idleSeconds);
    S.settings.idleSeconds = IDLE_STEPS[(i + 1) % IDLE_STEPS.length];
    await api.settings.set('idleSeconds', S.settings.idleSeconds);
    sounds.toggle();
    renderSettings();
  });
  $('ovBtn').addEventListener('click', async () => {
    const i = OVERLAY_BUTTONS.findIndex((o) => o[0] === S.settings.overlayButton);
    S.settings.overlayButton = OVERLAY_BUTTONS[(i + 1) % OVERLAY_BUTTONS.length][0];
    await api.settings.set('overlayButton', S.settings.overlayButton);
    sounds.toggle();
    renderSettings();
  });
  $('update').addEventListener('click', async () => {
    try {
      if (update.state === 'ready') { notify('Inštalujem aktualizáciu…', 'update'); await api.update.install(); }
      else onUpdateStatus(await api.update.check());
    } catch (e) { sounds.error(); notify(e.message, 'warn'); }
  });
  $('quit').addEventListener('click', () => api.quit());
}

// ---------------------------------------------------------------- updates
let update = { state: 'idle' };
function renderUpdate() {
  const u = update;
  $('updateLabel').textContent = {
    dev: 'Vývojová verzia',
    idle: 'Skontrolovať',
    checking: 'Kontrolujem…',
    none: 'Máš najnovšiu verziu',
    downloading: `Sťahujem ${u.version || ''} · ${u.percent || 0} %`,
    ready: `Nainštalovať ${u.version} teraz`,
    error: u.message || 'Kontrola zlyhala'
  }[u.state] || '';
  $('updateHelp').textContent = u.state === 'ready' ? 'inak sa nainštaluje sama pri zatvorení KickBacku' : 'sťahujú sa samé z GitHubu';
  $('update').classList.toggle('ready', u.state === 'ready');
}

function onUpdateStatus(u) {
  update = u || update;
  renderUpdate();
}

// ---------------------------------------------------------------- screens & tabs
let tabPrev = null;
function moveTabIndicator(animate = true) {
  const on = document.querySelector(`.tab[data-screen="${S.screen}"]`);
  const next = { left: on.offsetLeft, width: on.offsetWidth };
  stretchTo($('tabInd'), next.left, next.width, animate ? tabPrev : null);
  tabPrev = next;
}

const HINTS = {
  home: [['g-a', 'A', 'Hrať'], ['g-y', 'Y', 'Možnosti'], ['g-x', 'X', 'Hudba ⏯'], ['g-n', 'RT', 'Knižnica']],
  library: [['g-a', 'A', 'Hrať'], ['g-x', 'X', 'Hľadať'], ['g-y', 'Y', 'Možnosti'], ['g-n', 'LB RB', 'Kategórie'], ['g-n', '≡', 'Zoradiť'], ['g-b', 'B', 'Späť']],
  settings: [['g-a', 'A', 'Vybrať'], ['g-b', 'B', 'Späť']]
};

function renderHints() {
  $('hints').innerHTML = HINTS[S.screen].map(([c, k, t]) => `<span class="hint"><span class="btn-glyph ${c}">${k}</span>${t}</span>`).join('');
}

function setScreen(name, { focus = true } = {}) {
  const from = SCREENS.indexOf(S.screen), to = SCREENS.indexOf(name);
  if (S.screen !== name) sounds.open();
  if (S.modal === 'osk' && name !== 'library') closeSearch(true);
  S.screen = name;
  document.body.dataset.screen = name;
  document.querySelectorAll('.screen').forEach((s) => {
    const on = s.dataset.screen === name;
    s.hidden = !on;
    if (on && from !== to) { s.classList.remove('from-left', 'from-right'); void s.offsetWidth; s.classList.add(to > from ? 'from-right' : 'from-left'); }
  });
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.screen === name));
  moveTabIndicator();
  renderHints();
  if (name === 'library') { renderFilters(); renderGrid(); }
  if (name === 'settings') renderSettings();
  if (name === 'home') pollMedia();
  if (!focus) return;
  requestAnimationFrame(() => {
    if (name === 'home') focusSelectedTile();
    else if (name === 'library') {
      const first = $('grid').querySelector(`.gcard[data-id="${CSS.escape(S.sel || '')}"]`) || $('grid').querySelector('.gcard') || $('filters').querySelector('.chip');
      if (first) first.focus({ preventScroll: true });
    } else $('rescan').focus({ preventScroll: true });
  });
}

function focusSelectedTile() {
  const t = $('row').querySelector(`.tile[data-id="${CSS.escape(S.sel || '')}"]`) || $('row').querySelector('.tile');
  if (t) t.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- launch animation
let launchTimers = [];
async function launch(id, sourceEl) {
  const g = byId(id);
  if (!g || S.launching) return;
  S.launching = true;
  S.sel = id;
  sounds.launch();

  const h = hue(g.name);
  const stage = $('launch');
  $('lName').textContent = g.name;
  $('lNote').textContent = '';
  renderLaunchActions(null);
  document.body.classList.remove('launch-loading', 'launch-ready');
  const lText = stage.querySelector('.l-text');
  lText.classList.remove('has-logo');
  const lStatus = $('lStatus');
  lStatus.textContent = 'Spúšťam…';
  loadFirst([g.art && g.art.logo]).then((u) => { if (u && S.launching) { $('lLogo').src = u; lText.classList.add('has-logo'); } });

  // the tile's own picture, where the tile is…
  const lt = $('lTile');
  lt.style.setProperty('--tint', `hsl(${h} 50% 34%)`);
  const srcImg = sourceEl && sourceEl.querySelector('img.ok');
  lt.textContent = srcImg ? '' : mono(g.name);
  lt.style.backgroundImage = srcImg ? `url("${srcImg.src}")` : '';
  // …and the game's wide artwork, already decoded if you looked at the game on the home screen
  const art = $('lArt');
  const heroUrl = await Promise.race([loadFirst([g.art && g.art.hero, g.art && g.art.hero2]), new Promise((r) => setTimeout(() => r(null), 180))]);
  art.classList.toggle('soft', !heroUrl);
  art.style.backgroundImage = heroUrl ? `url("${heroUrl}")` : (srcImg ? `url("${srcImg.src}")` : '');
  if (!heroUrl) loadFirst([g.art && g.art.hero, g.art && g.art.hero2]).then((u) => { if (u && S.launching) { art.classList.remove('soft'); art.style.backgroundImage = `url("${u}")`; } });

  // The tile opens: the stage is clipped to the tile's rounded rectangle and grows to full screen.
  const face = sourceEl && (sourceEl.querySelector('.face') || sourceEl);
  const from = face ? face.getBoundingClientRect() : null;
  const W = innerWidth, H = innerHeight;
  const r = from && from.width ? from : { left: W / 2 - 120, top: H / 2 - 120, width: 240, height: 240, right: W / 2 + 120, bottom: H / 2 + 120 };
  const radius = face ? parseFloat(getComputedStyle(face).borderTopLeftRadius) || 24 : 24;
  Object.assign(lt.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: radius + 'px' });
  document.body.classList.remove('returning', 'launch-out', 'idle');
  document.body.classList.add('launching');
  const ease = 'cubic-bezier(.22, .9, .24, 1)';
  const reduced = document.body.classList.contains('reduce-motion');
  $('lStage').animate([
    { clipPath: `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round ${radius}px)` },
    { clipPath: 'inset(0px 0px 0px 0px round 0px)' }
  ], { duration: reduced ? 1 : 820, easing: ease, fill: 'both' });
  // the tile picture grows with the opening and dissolves into the artwork
  const sx = W / r.width, sy = H / r.height, s = Math.max(sx, sy);
  const dx = W / 2 - (r.left + r.width / 2), dy = H / 2 - (r.top + r.height / 2);
  lt.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.55}px) scale(${1 + (s - 1) * 0.45})`, opacity: 0.9, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 }
  ], { duration: reduced ? 1 : 900, easing: ease, fill: 'both' });

  const swapStatus = (text) => {
    lStatus.classList.remove('swap');
    void lStatus.offsetWidth;
    lStatus.textContent = text;
    lStatus.classList.add('swap');
  };
  S.swapStatus = swapStatus;
  launchTimers.forEach(clearTimeout);
  launchTimers = [];

  try {
    const r = await api.game.launch(id);
    if (r && r.note) $('lNote').textContent = r.note;
  } catch (e) { sounds.error(); notify(e.message, 'warn'); endLaunch(); }
}

// Phases from main (src/main/tracker.js): starting → loading → (splash) → ready, or stuck / quiet
// with buttons. When a launcher or a store dialog wants a click, main hides this screen itself.
const LAUNCH_TEXT = {
  starting: 'Spúšťam…',
  loading: 'Hra sa načítava…',
  splash: 'Hra otvára svoje okno…',
  quiet: 'Hra beží, ale zatiaľ neukázala okno',
  stuck: 'Hra sa zatiaľ nespustila',
  ready: 'Príjemnú zábavu'
};
const ACTION_LABEL = { show: 'Ukázať okno hry', wait: 'Čakať ďalej', retry: 'Skúsiť znova', back: 'Späť do menu' };

function renderLaunchActions(actions, showLabel) {
  const box = $('lActions');
  box.innerHTML = '';
  box.hidden = !actions || !actions.length;
  if (box.hidden) return;
  for (const id of actions) {
    const b = document.createElement('button');
    b.className = 'chip focusable';
    b.dataset.act = id;
    b.textContent = id === 'show' && showLabel ? showLabel : ACTION_LABEL[id] || id;
    b.addEventListener('click', () => launchAction(id));
    box.appendChild(b);
  }
  box.firstElementChild.focus({ preventScroll: true });
}

async function launchAction(id) {
  if (id === 'back') { cancelLaunch(); return; }
  sounds.select();
  if (id === 'wait') { renderLaunchActions(null); setLaunchText('Čakám na hru…'); document.body.classList.remove('launch-wait'); }
  if (id === 'retry') { renderLaunchActions(null); setLaunchText('Skúšam to znova…'); document.body.classList.remove('launch-wait'); }
  try { await api.game.action(id); } catch (e) { sounds.error(); notify(e.message, 'warn'); }
}

function setLaunchText(t) { (S.swapStatus || ((x) => { $('lStatus').textContent = x; }))(t); }

function onLaunchStatus(st) {
  if (!S.launching || !st) return;
  if (st.note) $('lNote').textContent = st.note;
  if (!LAUNCH_TEXT[st.phase]) return;
  document.body.classList.toggle('launch-loading', st.phase !== 'starting' && st.phase !== 'stuck');
  if (st.phase === 'ready') {
    renderLaunchActions(null);
    document.body.classList.add('launch-ready');
    setLaunchText(LAUNCH_TEXT.ready);
    sounds.select();
    setTimeout(() => document.body.classList.add('launch-out'), 380);
    return;
  }
  setLaunchText(LAUNCH_TEXT[st.phase]);
  renderLaunchActions(st.actions, st.showLabel);
  document.body.classList.toggle('launch-wait', !!(st.actions && st.actions.length));
  if (st.phase === 'stuck' || st.phase === 'quiet') sounds.notify();
}

async function cancelLaunch() {
  try { await api.game.cancel(); } catch { /* */ }
  sounds.back();
  endLaunch();
  renderRow({ animate: true });
  focusSelectedTile();
}

function endLaunch() {
  launchTimers.forEach(clearTimeout);
  S.launching = false;
  document.body.classList.remove('launching', 'launch-out', 'launch-loading', 'launch-ready', 'launch-wait');
  document.body.classList.add('returning');
  setTimeout(() => document.body.classList.remove('returning'), 1000);
}

// While launching, focus may go to a pre-launcher or a Steam dialog: keep animating then.
window.addEventListener('blur', () => { if (!S.launching) document.body.classList.add('paused'); });
window.addEventListener('focus', () => document.body.classList.remove('paused'));
document.addEventListener('visibilitychange', () => document.body.classList.toggle('paused', document.hidden));

// ---------------------------------------------------------------- idle
function tickIdle() {
  const clk = clockText();
  $('clock').textContent = clk;
  $('idleClock').textContent = clk;
  const limit = (S.settings.idleSeconds || 0) * 1000;
  const shouldIdle = limit > 0 && !S.launching && !S.modal && S.screen === 'home' && document.hasFocus() && Date.now() - S.lastInput > limit;
  if (shouldIdle && !document.body.classList.contains('idle')) {
    const g = byId(S.sel);
    $('idleLine').textContent = g ? `${g.name} čaká. Stlač ľubovoľné tlačidlo.` : 'Stlač ľubovoľné tlačidlo.';
    document.body.classList.add('idle');
  }
}

function wake() {
  S.lastInput = Date.now();
  if (document.body.classList.contains('idle')) {
    document.body.classList.remove('idle');
    sounds.wake();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- input
let swallowed = false;
let booting = true;

function cycleScreen(dir) {
  const i = SCREENS.indexOf(S.screen);
  setScreen(SCREENS[(i + dir + SCREENS.length) % SCREENS.length]);
}

function onAction(a) {
  if (swallowed) { swallowed = false; return; } // the press that woke us from idle does nothing else
  if (booting) { finishBoot(); return; }
  if (S.launching) {
    const actions = !$('lActions').hidden;
    if (a === 'back') { cancelLaunch(); return; }
    if (actions && (a === 'left' || a === 'right')) { if (moveFocus(a, $('lActions'))) sounds.move(); return; }
    if (actions && a === 'ok' && document.activeElement && document.activeElement.closest('#lActions')) { jelly(document.activeElement); document.activeElement.click(); }
    return;
  }
  const active = document.activeElement;
  const typing = active && active.tagName === 'INPUT';
  const dirs = ['up', 'down', 'left', 'right'];

  // ---- modals first
  if (S.modal === 'qm') {
    if (dirs.includes(a)) { if (moveFocus(a, $('qmList'))) sounds.move(); }
    else if (a === 'ok' && active && active.classList.contains('qm-item')) { sounds.select(); jelly(active); active.click(); }
    else if (a === 'back' || a === 'y') { sounds.back(); closeQuick(); }
    return;
  }
  if (S.modal === 'music') {
    if (a === 'back') { sounds.back(); closeMusic(); return; }
    if (a === 'x') { musicKey('playpause', $('mhPlay')); return; }
    if (a === 'lb' || a === 'rb') { musicKey(a === 'rb' ? 'next' : 'prev'); return; }
    if (a === 'lt' || a === 'rt') { volAdjust(a === 'rt' ? 0.05 : -0.05); return; }
    if (a === 'y') { openSearch('music'); return; }
    if ((a === 'left' || a === 'right') && active === $('mhProg')) { seekBy(a === 'right' ? 10000 : -10000); return; }
    if ((a === 'left' || a === 'right') && active === $('mhVol')) { volAdjust(a === 'right' ? 0.05 : -0.05); return; }
    if (dirs.includes(a)) {
      const strip = $('mhStrip');
      // full-width rows (progress, volume) return to the button you came from, like on a console
      if (active && active.classList.contains('mc') && (a === 'up' || a === 'down')) MH.lastCtrl = active;
      const back = MH.lastCtrl && !MH.lastCtrl.hidden ? MH.lastCtrl : $('mhPlay');
      if ((a === 'down' && active === $('mhProg')) || (a === 'up' && active === $('mhVol'))) { back.focus({ preventScroll: true }); sounds.move(); return; }
      if (a === 'down' && active && !active.closest('#mhStrip')) {
        // fall through the player first; from the last row jump to the shelf
        if (moveFocus('down', $('mhWrap'))) { sounds.move(); return; }
        const firstRow = [...strip.querySelectorAll('.mh-row')].find((r) => r.querySelector('.mi'));
        if (firstRow) { nearestIn(firstRow, active).focus({ preventScroll: true }); sounds.move(); }
        return;
      }
      const row = active && active.closest('.mh-row');
      if (row && (a === 'left' || a === 'right')) { if (moveFocus(a, row)) sounds.move(); return; }
      if (row && a === 'up') {
        const prevRow = row.previousElementSibling;
        const target = prevRow && prevRow.querySelector('.mi');
        if (target) { nearestIn(prevRow, active).focus({ preventScroll: true }); sounds.move(); return; }
        ($('mhVol').hidden ? back : $('mhVol')).focus({ preventScroll: true }); sounds.move(); return;
      }
      if (row && a === 'down') {
        const nextRow = row.nextElementSibling;
        if (nextRow && nextRow.querySelector('.mi')) { nearestIn(nextRow, active).focus({ preventScroll: true }); sounds.move(); }
        return;
      }
      if (moveFocus(a, $('mhWrap'))) sounds.move();
      return;
    }
    if (a === 'ok' && active && active.classList.contains('focusable')) {
      if (active === $('mhVol')) { if (MH.vol) { MH.vol.muted = !MH.vol.muted; paintVolume(); api.mixer.setApp(MH.vol.name, { muted: MH.vol.muted }).catch(() => {}); sounds.toggle(); } return; }
      jelly(active);
      active.click();
    }
    return;
  }
  if (S.modal === 'osk') {
    if (typing) {
      if (a === 'ok' || a === 'down') { $('oskKeys').querySelector('.key').focus(); return; }
      if (a === 'back') closeSearch(false);
      return;
    }
    if (dirs.includes(a)) { if (moveFocus(a, $('oskKeys'))) sounds.move(); else if (a === 'up') $('searchInput').focus(); return; }
    if (a === 'ok' && active && active.classList.contains('key')) { jelly(active); oskPress(active); return; }
    const cur = S.oskFor === 'music' ? (S.mquery || '') : S.query;
    if (a === 'x') { setQuery(cur.slice(0, -1)); sounds.type(); return; }
    if (a === 'y') { setQuery(cur + ' '); sounds.type(); return; }
    if (a === 'menu' || a === 'rt') { closeSearch(true); return; }
    if (a === 'back') closeSearch(false);
    return;
  }

  // ---- sections: LT/RT always, LB/RB too except in the library (there they switch categories)
  if (a === 'lt' || a === 'rt') { cycleScreen(a === 'rt' ? 1 : -1); return; }
  if (a === 'lb' || a === 'rb') {
    if (S.screen === 'library') cycleFilter(a === 'rb' ? 1 : -1);
    else cycleScreen(a === 'rb' ? 1 : -1);
    return;
  }

  if (dirs.includes(a)) {
    if (typing && (a === 'left' || a === 'right')) return;
    if (S.screen === 'home') {
      const inRow = active && active.closest('.row');
      if (inRow && a === 'down') { $('playBtn').focus(); sounds.move(); return; }
      if (!inRow && a === 'up') { focusSelectedTile(); return; }
    }
    if (S.screen === 'library' && active && active.classList.contains('gcard')) { gridMove(a, active); return; }
    if (S.screen === 'library' && a === 'down' && active && active.closest('.lib-head')) {
      const first = $('grid').querySelector(`.gcard[data-id="${CSS.escape(S.sel || '')}"]`) || $('grid').querySelector('.gcard');
      if (first) { first.focus({ preventScroll: true }); return; }
    }
    const scope = document.querySelector(`.screen[data-screen="${S.screen}"]`);
    const moved = moveFocus(a, scope);
    if (moved && !moved.closest('.row') && !moved.classList.contains('gcard')) sounds.move();
    return;
  }

  if (a === 'ok') {
    if (typing) { active.blur(); active.dispatchEvent(new Event('change')); return; }
    if (active && active.classList.contains('focusable')) {
      if (!active.closest('.row') && !active.classList.contains('gcard')) sounds.select();
      jelly(active);
      active.click();
    }
    return;
  }

  if (a === 'back') {
    sounds.back();
    if (typing) { active.blur(); return; }
    if (S.screen === 'library' && S.query) { S.oskFor = 'library'; setQuery(''); return; }
    if (S.screen !== 'home') setScreen('home');
    else focusSelectedTile();
    return;
  }

  if (a === 'y') {
    const id = S.screen === 'library' ? active && active.dataset.id : S.screen === 'home' ? S.sel : null;
    if (id && byId(id)) openQuick(id);
    return;
  }
  if (a === 'x') {
    if (S.screen === 'library') openSearch('library');
    else if (S.screen === 'home') mediaToggle();
    return;
  }
  if (a === 'view' && S.screen === 'library' && active && active.classList.contains('gcard')) { hideGame(active.dataset.id); return; }
  if (a === 'menu') {
    if (S.screen === 'library') {
      const i = SORTS.findIndex((s) => s[0] === S.sort);
      S.sort = SORTS[(i + 1) % SORTS.length][0];
      sounds.toggle();
      renderGrid(active && active.dataset.id);
    } else setScreen(S.screen === 'settings' ? 'home' : 'settings');
  }
}

createInput(onAction, () => { if (wake()) swallowed = true; });

// Keyboard: "/" or Ctrl+F searches; typing in the search box filters live.
window.addEventListener('keydown', (e) => {
  if ((e.key === '/' || (e.ctrlKey && e.key.toLowerCase() === 'f')) && S.modal !== 'osk' && !S.launching) {
    e.preventDefault();
    openSearch(S.modal === 'music' ? 'music' : 'library');
    requestAnimationFrame(() => $('searchInput').focus());
  }
});
$('searchInput').addEventListener('input', (e) => setQuery(e.target.value));

// ---------------------------------------------------------------- boot intro
const bootStarted = Date.now();
function finishBoot() {
  if (!booting) return;
  booting = false;
  document.body.classList.replace('booting', 'booted');
  replay($('row'), 'enter', 1400);
  replay($('hero'), 'enter', 1000);
  requestAnimationFrame(() => { moveTabIndicator(false); focusSelectedTile(); });
  setTimeout(() => document.body.classList.remove('booted'), 900);
}

// ---------------------------------------------------------------- wiring
function setGames(list) {
  S.games = list || [];
  if (S.screen === 'home') {
    const focusedTile = document.activeElement && document.activeElement.closest('.row');
    renderRow();
    if (focusedTile) focusSelectedTile();
  } else if (S.screen === 'library' && S.modal !== 'osk') {
    renderFilters();
    renderGrid(document.activeElement && document.activeElement.dataset.id);
  }
}

$('playBtn').addEventListener('click', () => {
  const tile = $('row').querySelector(`.tile[data-id="${CSS.escape(S.sel || '')}"]`);
  launch(S.sel, tile);
});
$('moreBtn').addEventListener('click', () => openQuick(S.sel));
if (api.game.onStatus) api.game.onStatus(onLaunchStatus);
$('searchBtn').addEventListener('click', () => openSearch('library'));
$('np').addEventListener('click', openMusic);
document.querySelectorAll('#musicHub .mc').forEach((b) => b.addEventListener('click', async () => {
  const act = b.dataset.act;
  if (act === 'play') return musicKey('playpause', b);
  if (act === 'prev' || act === 'next') return musicKey(act, b);
  if (act === 'search') return openSearch('music');
  const st = MH.state || {};
  try {
    if (act === 'shuffle') { await api.spotify.shuffle(!st.shuffle); st.shuffle = !st.shuffle; b.classList.toggle('on', st.shuffle); }
    if (act === 'repeat') {
      const next = { off: 'context', context: 'track', track: 'off' }[st.repeat || 'off'];
      await api.spotify.repeat(next); st.repeat = next;
      b.classList.toggle('on', next !== 'off'); b.classList.toggle('track', next === 'track');
    }
    sounds.toggle();
  } catch (e) { sounds.error(); notify(e.message, 'warn'); }
}));
$('mhProg').addEventListener('click', () => musicKey('playpause', $('mhPlay')));
$('mhHere').addEventListener('click', async () => {
  try { const name = await api.spotify.transfer(); sounds.select(); notify(`Hudba hrá na ${name}`, 'music'); setTimeout(() => refreshMusic(), 800); }
  catch (e) { sounds.error(); notify(e.message, 'warn'); }
});
$('sortBtn').addEventListener('click', () => onAction('menu'));
$('qmScrim').addEventListener('click', (e) => { if (e.target === $('qmScrim')) closeQuick(); });
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setScreen(t.dataset.screen)));
wireSettings();
buildOsk();

api.library.onUpdate((list) => setGames(list));
api.launcher.onShown(async () => {
  if (S.launching) endLaunch();
  S.lastInput = Date.now();
  try { S.games = await api.library.list(); } catch { /* */ }
  if (S.screen !== 'home') setScreen('home', { focus: false });
  renderRow({ animate: true });
  focusSelectedTile();
});
api.launcher.onGuide(() => { wake(); if (api.overlay && api.overlay.open) api.overlay.open(); });
if (api.onNotify) api.onNotify((n) => notify(n.text, n.icon));
if (api.update) {
  api.update.onStatus(onUpdateStatus);
  api.update.get().then(onUpdateStatus).catch(() => {});
}

// dust motes
const dust = $('dust');
for (let i = 0; i < 18; i++) {
  const d = document.createElement('i');
  d.style.left = 40 + ((i * 37) % 58) + '%';
  d.style.top = 38 + ((i * 53) % 55) + '%';
  d.style.animationDelay = -((i * 0.73) % 12) + 's';
  const s = 0.12 + (i % 3) * 0.06;
  d.style.width = d.style.height = s + 'rem';
  dust.appendChild(d);
}

// boot
$('bootGreet').textContent = `${greeting()}, vitaj späť`;
await loadSettings();
sounds.boot();
try { S.games = await api.library.list(); } catch { S.games = []; }
setScreen('home', { focus: false });
renderRow();
window.addEventListener('resize', () => moveTabIndicator(false));
tickIdle();
setInterval(tickIdle, 1000);
setInterval(pollMedia, 3000);
pollMedia();
setTimeout(finishBoot, Math.max(0, 1900 - (Date.now() - bootStarted)));
