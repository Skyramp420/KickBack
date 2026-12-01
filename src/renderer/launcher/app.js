import sounds from '../shared/sounds.js';
import { createInput, moveFocus } from '../shared/input.js';

const api = window.kb || (await import('./mock.js')).default;
const $ = (id) => document.getElementById(id);
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

const S = {
  games: [],
  screen: 'home',
  sel: null,
  filter: 'all',
  sort: 'recent',
  settings: { idleSeconds: 45, sounds: true, reduceMotion: false },
  mode: { active: 'desk', hasProjectorProfile: false, projectorDisplays: [], busy: false, helper: false },
  audioOutputs: [],
  launching: false,
  lastInput: Date.now()
};

const SORTS = [
  ['recent', 'Naposledy hrané'],
  ['az', 'Podľa názvu'],
  ['most', 'Najviac hrané']
];
const IDLE_STEPS = [20, 45, 60, 120, 300, 0];
const OVERLAY_BUTTONS = [
  ['guide', 'Xbox tlačidlo', 'môže sa biť so Steam overlayom a Game Barom'],
  ['guideHold', 'Podržať Xbox tlačidlo', 'krátke stlačenie ostáva Steamu a Game Baru'],
  ['combo', 'Iba View + Menu', 'Xbox tlačidlo nechá úplne na pokoji']
];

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

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// Try a list of image urls in order; resolve with the first that loads.
function loadFirst(urls) {
  const list = urls.filter(Boolean);
  return new Promise((resolve) => {
    const next = () => {
      const u = list.shift();
      if (!u) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(u);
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
  el.innerHTML = `<span class="glow"></span><span class="face"><img alt=""><span class="mono"></span><span class="sheen"></span></span><span class="name"></span>`;
  const face = el.querySelector('.face');
  face.style.setProperty('--tint', `hsla(${h}, 50%, 34%, .78)`);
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

function renderRow() {
  const row = $('row');
  row.innerHTML = '';
  const games = homeGames();
  if (!S.sel || !games.find((g) => g.id === S.sel)) S.sel = games[0] ? games[0].id : null;
  for (const g of games) {
    const t = buildTile(g);
    t.classList.add('focusable');
    t.dataset.id = g.id;
    t.setAttribute('aria-label', g.name);
    if (g.id === S.sel) t.classList.add('sel');
    t.addEventListener('focus', () => select(g.id));
    t.addEventListener('click', () => launch(g.id, t));
    row.appendChild(t);
  }
  const more = document.createElement('button');
  more.className = 'tile more focusable';
  more.setAttribute('aria-label', 'Celá knižnica');
  more.innerHTML = `<span class="face"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/></svg></span><span class="name">Celá knižnica · ${S.games.length}</span>`;
  more.addEventListener('focus', () => { row.querySelectorAll('.tile.sel').forEach((t) => t.classList.remove('sel')); more.classList.add('sel'); scrollRow(more); });
  more.addEventListener('click', () => setScreen('library'));
  row.appendChild(more);
  const g = byId(S.sel);
  if (g) updateHero(g, true);
  else showEmptyHero();
}

function scrollRow(tile) {
  const step = 9.4 * rem();
  const x = Math.max(0, tile.offsetLeft - 4 * step);
  $('row').style.transform = `translateX(${-x}px)`;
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
  hero.classList.remove('swap');
  void hero.offsetWidth;
  hero.classList.add('swap');

  $('heroSource').textContent = g.sourceLabel || g.source;
  $('heroFav').hidden = !g.favorite;
  const name = $('heroName');
  name.textContent = g.name;
  name.classList.toggle('long', g.name.length > 22);
  const title = hero.querySelector('.hero-title');
  title.classList.remove('has-logo');
  const logo = $('heroLogo');
  logo.removeAttribute('src');
  const myLogo = g.id;
  loadFirst([g.art && g.art.logo]).then((u) => {
    if (!u || S.sel !== myLogo) return;
    logo.src = u;
    title.classList.add('has-logo');
  });
  $('heroLast').textContent = ago(g.lastPlayed);
  $('heroTime').textContent = playtime(g.minutes);
  $('heroTimeWrap').hidden = !g.minutes;
  $('favBtn').classList.toggle('on', !!g.favorite);
  $('favBtn').setAttribute('aria-label', g.favorite ? 'Odobrať z obľúbených' : 'Pridať medzi obľúbené');

  clearTimeout(heroTimer);
  heroTimer = setTimeout(() => setBackground(g), instant ? 0 : 160);
}

function showEmptyHero() {
  $('heroSource').textContent = 'Knižnica je prázdna';
  $('heroName').textContent = 'Žiadne hry';
  $('heroLast').textContent = 'Steam, Epic ani Xbox hry sa nenašli';
  $('heroTimeWrap').hidden = true;
}

function setBackground(g) {
  const h = hue(g.name);
  const root = document.body.style;
  root.setProperty('--c1', `hsl(${h} 70% 42%)`);
  root.setProperty('--c2', `hsl(${(h + 40) % 360} 72% 46%)`);
  root.setProperty('--c3', `hsl(${(h + 320) % 360} 60% 38%)`);
  const token = ++bgToken;
  const hero = g.art && g.art.hero, hero2 = g.art && g.art.hero2;
  loadFirst([hero, hero2, g.art && g.art.tile, g.art && g.art.fallback]).then((u) => {
    if (token !== bgToken) return;
    const a = $('heroA'), b = $('heroB');
    const [show, hide] = bgFlip ? [a, b] : [b, a];
    bgFlip = !bgFlip;
    hide.classList.remove('on');
    if (!u) { show.classList.remove('on'); return; }
    show.style.backgroundImage = `url("${u}")`;
    show.classList.toggle('soft', u !== hero && u !== hero2);
    requestAnimationFrame(() => show.classList.add('on'));
  });
}

// ---------------------------------------------------------------- projector mode card
function audioName(id) {
  const d = S.audioOutputs.find((o) => o.id === id);
  return d ? d.name : null;
}

function renderMode() {
  const m = S.mode;
  const on = m.active === 'projector';
  const chip = $('modeChip');
  chip.classList.toggle('on', on);
  chip.classList.toggle('busy', m.busy);
  chip.querySelector('span').textContent = m.busy ? 'Prepínam…' : on ? 'Projektor' : 'Stôl';

  $('mcDot').className = 'dot' + (m.busy ? ' busy' : on ? ' on' : '');
  $('mcTitle').textContent = m.busy ? 'Prepínam obraz…' : on ? 'Režim projektora je zapnutý' : 'Režim projektora je vypnutý';
  $('mcBtn').textContent = !m.hasProjectorProfile ? 'Nastaviť' : on ? 'Vrátiť stôl · Y' : 'Zapnúť · Y';

  const disp = (m.projectorDisplays || [])[0];
  const picture = disp ? `${disp.name} · ${disp.width >= 3800 ? '4K' : disp.height + 'p'} ${Math.round(disp.hz)} Hz` : 'Nenastavené';
  const audio = audioName(S.settings.audio && S.settings.audio.projectorOutput) || 'Nemení sa';
  $('mcGrid').innerHTML = '';
  for (const [k, v] of [['Obraz', picture], ['Stôl', on ? 'Uložený, vráti sa' : 'Práve aktívny'], ['Zvuk', audio]]) {
    const d = document.createElement('div');
    d.innerHTML = '<small></small><span></span>';
    d.querySelector('small').textContent = k;
    d.querySelector('span').textContent = v;
    d.querySelector('span').title = v;
    $('mcGrid').appendChild(d);
  }

  $('toggleProjLabel').textContent = on ? 'Vrátiť stôl' : 'Zapnúť režim projektora';
  $('saveProjState').textContent = m.hasProjectorProfile ? 'Uložené' : 'Zatiaľ neuložené';
}

async function toggleMode() {
  if (S.mode.busy) return;
  if (!S.mode.hasProjectorProfile) {
    sounds.error();
    toast('Najprv si v Nastaveniach ulož rozloženie pre projektor');
    setScreen('settings');
    return;
  }
  sounds.toggle();
  try {
    S.mode = await api.mode.toggle();
    renderMode();
    toast(S.mode.active === 'projector' ? 'Obraz je na projektore' : 'Stôl je späť, presne ako bol');
  } catch (e) {
    sounds.error();
    toast(e.message);
  }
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
    b.addEventListener('click', () => {
      if (S.filter === key) return;
      S.filter = key;
      sounds.select();
      renderFilters();
      renderGrid();
      wrap.querySelector('.chip.on').focus({ preventScroll: true });
    });
    wrap.appendChild(b);
  }
}

function renderGrid(keepFocusId) {
  const grid = $('grid');
  grid.innerHTML = '';
  const list = libGames();
  $('libCount').textContent = `${list.length} ${list.length === 1 ? 'hra' : list.length < 5 && list.length > 0 ? 'hry' : 'hier'}`;
  $('libEmpty').hidden = list.length > 0;
  $('sortLabel').textContent = SORTS.find((s) => s[0] === S.sort)[1];
  list.forEach((g, i) => {
    const card = document.createElement('button');
    card.className = 'gcard focusable';
    card.dataset.id = g.id;
    card.style.setProperty('--i', Math.min(i, 40));
    card.setAttribute('aria-label', g.name);
    const tile = buildTile(g, 'span');
    tile.querySelector('.name').remove();
    if (g.favorite) tile.insertAdjacentHTML('beforeend', '<svg class="star" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="currentColor"/></svg>');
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

async function toggleFavorite(id) {
  if (!id) return;
  try {
    const on = await api.library.favorite(id);
    const g = byId(id);
    if (g) g.favorite = on;
    sounds.toggle();
    toast(on ? 'Pridané medzi obľúbené' : 'Odobrané z obľúbených');
    if (S.screen === 'library') renderGrid(id);
    if (S.screen === 'home' && g) { $('favBtn').classList.toggle('on', on); $('heroFav').hidden = !on; }
  } catch (e) { toast(e.message); }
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
    toast(`${g.name} je skrytá. Vrátiš ju v Nastaveniach.`);
    renderGrid();
    const next = $('grid').querySelectorAll('.gcard')[Math.min(idx, cards.length - 2)];
    if (next) next.focus({ preventScroll: true });
  } catch (e) { toast(e.message); }
}

// Grid navigation by rows and columns (not by distance), so Up always means "the game above".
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
  return true;
}

// ---------------------------------------------------------------- settings
async function loadSettings() {
  try { S.settings = { ...S.settings, ...(await api.settings.get()) }; } catch { /* */ }
  sounds.setEnabled(S.settings.sounds);
  document.body.classList.toggle('reduce-motion', !!S.settings.reduceMotion);
  try { S.audioOutputs = await api.audio.list(); } catch { S.audioOutputs = []; }
  renderSettings();
}

function renderSettings() {
  $('soundsSw').classList.toggle('on', !!S.settings.sounds);
  $('motionSw').classList.toggle('on', !!S.settings.reduceMotion);
  $('idleLabel').textContent = S.settings.idleSeconds ? (S.settings.idleSeconds < 60 ? `${S.settings.idleSeconds} s` : `${S.settings.idleSeconds / 60} min`) : 'Nikdy';
  $('audioOutLabel').textContent = audioName(S.settings.audio && S.settings.audio.projectorOutput) || 'Nemeniť';
  $('version').textContent = S.settings.version ? 'verzia ' + S.settings.version : '';
  const ov = OVERLAY_BUTTONS.find((o) => o[0] === S.settings.overlayButton) || OVERLAY_BUTTONS[1];
  $('ovLabel').textContent = ov[1];
  $('ovHelp').textContent = ov[2];
  $('ovGlyph').innerHTML = ov[0] === 'combo' ? '<span class="btn-glyph g-n">View</span>+<span class="btn-glyph g-n">Menu</span>' : `<span class="btn-glyph g-n">${ov[0] === 'guideHold' ? 'Podržať Xbox' : 'Xbox'}</span>`;
  const hc = S.settings.hiddenCount || 0;
  $('unhideLabel').textContent = hc ? `${hc} · zobraziť všetky` : 'Žiadne';
  if (document.activeElement !== $('sgdbKey')) $('sgdbKey').value = S.settings.steamGridDbKey || '';
}

async function renderDisplays() {
  const wrap = $('curDisplays');
  wrap.innerHTML = '';
  let list = [];
  try { list = await api.displays.list(); } catch (e) {
    wrap.innerHTML = '<span></span>';
    wrap.firstChild.textContent = S.mode.helper === false ? 'Natívna časť nebeží, prepínanie obrazu nie je dostupné' : e.message;
    return;
  }
  for (const d of list) {
    const s = document.createElement('span');
    s.innerHTML = '<b></b> ';
    s.querySelector('b').textContent = d.name;
    s.append(`${d.width}×${d.height} · ${Math.round(d.hz)} Hz${d.primary ? ' · hlavný' : ''}`);
    wrap.appendChild(s);
  }
}

function wireSettings() {
  $('saveProj').addEventListener('click', async () => {
    try {
      const displays = await api.mode.saveProjector();
      sounds.select();
      S.mode = await api.mode.state();
      renderMode();
      toast(`Uložené: ${displays.map((d) => d.name).join(', ')}`);
    } catch (e) { sounds.error(); toast(e.message); }
  });
  $('toggleProj').addEventListener('click', toggleMode);
  $('audioOut').addEventListener('click', async () => {
    const ids = [null, ...S.audioOutputs.map((o) => o.id)];
    const cur = (S.settings.audio && S.settings.audio.projectorOutput) || null;
    const next = ids[(ids.indexOf(cur) + 1) % ids.length];
    try {
      await api.audio.setProjectorOutput(next);
      S.settings.audio = { ...(S.settings.audio || {}), projectorOutput: next };
      sounds.toggle();
      renderSettings();
      renderMode();
    } catch (e) { toast(e.message); }
  });
  $('sgdbKey').addEventListener('change', async (e) => {
    await api.settings.set('steamGridDbKey', e.target.value.trim());
    S.settings.steamGridDbKey = e.target.value.trim();
    toast('Kľúč uložený, artworky sa doťahujú');
    api.library.refresh().catch(() => {});
  });
  $('rescan').addEventListener('click', async () => {
    $('rescanState').textContent = 'Načítavam…';
    try { setGames(await api.library.refresh()); $('rescanState').textContent = `${S.games.length} hier`; sounds.select(); }
    catch (e) { $('rescanState').textContent = ''; toast(e.message); }
  });
  $('reart').addEventListener('click', async () => {
    try { setGames(await api.library.resetArtwork()); toast('Artworky sa sťahujú znova'); } catch (e) { toast(e.message); }
  });
  $('sounds').addEventListener('click', async () => {
    S.settings.sounds = !S.settings.sounds;
    sounds.setEnabled(S.settings.sounds);
    await api.settings.set('sounds', S.settings.sounds);
    sounds.toggle();
    renderSettings();
  });
  $('motion').addEventListener('click', async () => {
    S.settings.reduceMotion = !S.settings.reduceMotion;
    document.body.classList.toggle('reduce-motion', S.settings.reduceMotion);
    await api.settings.set('reduceMotion', S.settings.reduceMotion);
    sounds.toggle();
    renderSettings();
  });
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
  $('unhide').addEventListener('click', async () => {
    if (!S.settings.hiddenCount) return;
    try {
      await api.library.unhideAll();
      S.settings.hiddenCount = 0;
      sounds.select();
      renderSettings();
      toast('Všetky skryté hry sú späť');
    } catch (e) { toast(e.message); }
  });
  $('update').addEventListener('click', async () => {
    try {
      if (update.state === 'ready') { toast('Inštalujem aktualizáciu…'); await api.update.install(); }
      else onUpdateStatus(await api.update.check());
    } catch (e) { sounds.error(); toast(e.message); }
  });
  $('quit').addEventListener('click', () => api.quit());
}

// ---------------------------------------------------------------- updates
let update = { state: 'idle' };
function renderUpdate() {
  const u = update;
  const label = {
    dev: 'Vývojová verzia',
    idle: 'Skontrolovať',
    checking: 'Kontrolujem…',
    none: 'Máš najnovšiu verziu',
    downloading: `Sťahujem ${u.version || ''} · ${u.percent || 0} %`,
    ready: `Nainštalovať ${u.version} teraz`,
    error: u.message || 'Kontrola zlyhala'
  }[u.state] || '';
  $('updateLabel').textContent = label;
  $('updateHelp').textContent = u.state === 'ready'
    ? 'inak sa nainštaluje sama pri zatvorení KickBacku'
    : 'sťahujú sa samé z GitHubu';
  $('update').classList.toggle('ready', u.state === 'ready');
}

function onUpdateStatus(u) {
  const wasReady = update.state === 'ready';
  update = u || update;
  renderUpdate();
  if (update.state === 'ready' && !wasReady) toast(`Verzia ${update.version} je pripravená. Nainštaluje sa pri zatvorení, alebo hneď v Nastaveniach.`);
}

// ---------------------------------------------------------------- screens & tabs
function moveTabIndicator() {
  const on = document.querySelector(`.tab[data-screen="${S.screen}"]`);
  const ind = $('tabInd');
  ind.style.width = on.offsetWidth + 'px';
  ind.style.transform = `translateX(${on.offsetLeft}px)`;
}

const HINTS = {
  home: [['g-a', 'A', 'Hrať'], ['g-y', 'Y', 'Projektor / stôl'], ['g-n', 'RB', 'Knižnica']],
  library: [['g-a', 'A', 'Hrať'], ['g-b', 'B', 'Späť'], ['g-x', 'X', 'Zoradiť'], ['g-y', 'Y', 'Obľúbená'], ['g-n', 'View', 'Skryť']],
  settings: [['g-a', 'A', 'Vybrať'], ['g-b', 'B', 'Späť']]
};

function renderHints() {
  $('hints').innerHTML = HINTS[S.screen].map(([c, k, t]) => `<span class="hint"><span class="btn-glyph ${c}">${k}</span>${t}</span>`).join('');
}

function setScreen(name, { focus = true } = {}) {
  if (S.screen !== name) sounds.open();
  S.screen = name;
  document.querySelectorAll('.screen').forEach((s) => { s.hidden = s.dataset.screen !== name; });
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.screen === name));
  moveTabIndicator();
  renderHints();
  if (name === 'library') { renderFilters(); renderGrid(); }
  if (name === 'settings') { renderSettings(); renderDisplays(); }
  if (!focus) return;
  requestAnimationFrame(() => {
    if (name === 'home') focusSelectedTile();
    else if (name === 'library') {
      const first = $('grid').querySelector(`.gcard[data-id="${CSS.escape(S.sel || '')}"]`) || $('grid').querySelector('.gcard') || $('filters').querySelector('.chip');
      if (first) first.focus({ preventScroll: true });
    } else $('saveProj').focus({ preventScroll: true });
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
  stage.style.setProperty('--hue', `hsl(${h} 85% 60%)`);
  const lt = $('lTile');
  lt.style.setProperty('--tint', `hsl(${h} 50% 34%)`);
  lt.textContent = mono(g.name);
  const srcImg = sourceEl && sourceEl.querySelector('img.ok');
  if (srcImg) { lt.textContent = ''; const im = new Image(); im.src = srcImg.src; lt.appendChild(im); }

  $('lName').textContent = g.name;
  const lText = stage.querySelector('.l-text');
  lText.classList.remove('has-logo');
  const lStatus = $('lStatus');
  lStatus.textContent = 'Spúšťam…';
  loadFirst([g.art && g.art.logo]).then((u) => { if (u) { $('lLogo').src = u; lText.classList.add('has-logo'); } });

  // FLIP: start exactly where the tile is, spring to the center.
  const face = sourceEl && (sourceEl.querySelector('.face') || sourceEl);
  const from = face ? face.getBoundingClientRect() : null;
  const center = stage.querySelector('.l-center');
  lt.style.transition = 'none';
  if (from) {
    const to = center.getBoundingClientRect();
    const sx = from.width / to.width, sy = from.height / to.height;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    lt.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
  }
  document.body.classList.remove('returning', 'launch-out', 'idle');
  document.body.classList.add('launching');
  void lt.offsetWidth;
  lt.style.transition = 'transform .9s cubic-bezier(.32, 1.18, .45, 1)';
  lt.style.transform = 'none';

  const swapStatus = (text) => {
    lStatus.classList.remove('swap');
    void lStatus.offsetWidth;
    lStatus.textContent = text;
    lStatus.classList.add('swap');
  };
  launchTimers.forEach(clearTimeout);
  launchTimers = [
    setTimeout(() => swapStatus('Príjemnú zábavu'), 2600),
    setTimeout(() => swapStatus('Hra sa ešte načítava…'), 9000)
  ];

  try {
    await api.game.launch(id);
  } catch (e) {
    sounds.error();
    toast(e.message);
    endLaunch();
  }
}

function endLaunch() {
  launchTimers.forEach(clearTimeout);
  S.launching = false;
  document.body.classList.remove('launching', 'launch-out');
  document.body.classList.add('returning');
  setTimeout(() => document.body.classList.remove('returning'), 1000);
}

// The game took focus: finish with the light burst, main hides the window right after.
window.addEventListener('blur', () => {
  if (S.launching) document.body.classList.add('launch-out');
  else document.body.classList.add('paused');
});
window.addEventListener('focus', () => document.body.classList.remove('paused'));
document.addEventListener('visibilitychange', () => document.body.classList.toggle('paused', document.hidden));

// ---------------------------------------------------------------- idle
function tickIdle() {
  const clk = clockText();
  $('clock').textContent = clk;
  $('idleClock').textContent = clk;
  const limit = (S.settings.idleSeconds || 0) * 1000;
  const shouldIdle = limit > 0 && !S.launching && S.screen === 'home' && document.hasFocus() && Date.now() - S.lastInput > limit;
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
const SCREENS = ['home', 'library', 'settings'];
let swallowed = false;

function onAction(a) {
  if (swallowed) { swallowed = false; return; } // the press that woke us from idle does nothing else
  if (S.launching) return;
  const active = document.activeElement;
  const typing = active && active.tagName === 'INPUT';

  if (a === 'lb' || a === 'rb') {
    const i = SCREENS.indexOf(S.screen);
    setScreen(SCREENS[(i + (a === 'rb' ? 1 : SCREENS.length - 1)) % SCREENS.length]);
    return;
  }

  if (['up', 'down', 'left', 'right'].includes(a)) {
    if (typing && (a === 'left' || a === 'right')) return;
    if (S.screen === 'home') {
      const inRow = active && active.closest('.row');
      if (inRow && a === 'down') { $('playBtn').focus(); sounds.move(); return; }
      if (!inRow && a === 'up' && (active === $('playBtn') || active === $('favBtn'))) { focusSelectedTile(); return; }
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
      active.click();
    }
    return;
  }

  if (a === 'back') {
    sounds.back();
    if (typing) { active.blur(); return; }
    if (S.screen !== 'home') setScreen('home');
    else focusSelectedTile();
    return;
  }

  if (a === 'y') {
    if (S.screen === 'library') toggleFavorite(active && active.dataset.id);
    else toggleMode();
    return;
  }
  if (a === 'x' && S.screen === 'library') {
    const i = SORTS.findIndex((s) => s[0] === S.sort);
    S.sort = SORTS[(i + 1) % SORTS.length][0];
    sounds.toggle();
    renderGrid(active && active.dataset.id);
    return;
  }
  if (a === 'view' && S.screen === 'library' && active && active.classList.contains('gcard')) { hideGame(active.dataset.id); return; }
  if (a === 'menu') setScreen(S.screen === 'settings' ? 'home' : 'settings');
}

createInput(onAction, () => { if (wake()) swallowed = true; });

// ---------------------------------------------------------------- wiring
function setGames(list) {
  S.games = list || [];
  if (S.screen === 'home') {
    const focusedTile = document.activeElement && document.activeElement.closest('.row');
    renderRow();
    if (focusedTile) focusSelectedTile();
  } else if (S.screen === 'library') {
    renderFilters();
    renderGrid(document.activeElement && document.activeElement.dataset.id);
  }
}

$('playBtn').addEventListener('click', () => {
  const tile = $('row').querySelector(`.tile[data-id="${CSS.escape(S.sel || '')}"]`);
  launch(S.sel, tile);
});
$('favBtn').addEventListener('click', () => toggleFavorite(S.sel));
$('mcBtn').addEventListener('click', toggleMode);
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setScreen(t.dataset.screen)));
wireSettings();

api.library.onUpdate((list) => setGames(list));
api.mode.onChange((m) => { S.mode = m; renderMode(); });
api.launcher.onShown(async () => {
  if (S.launching) endLaunch();
  S.lastInput = Date.now();
  try { setGames(await api.library.list()); } catch { /* */ }
  if (S.screen !== 'home') setScreen('home');
  else focusSelectedTile();
});
api.launcher.onGuide(() => { wake(); setScreen('home'); });
api.launcher.onToast((m) => toast(m));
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
try { S.mode = await api.mode.state(); } catch { /* */ }
await loadSettings();
renderMode();
try { S.games = await api.library.list(); } catch { S.games = []; }
setScreen('home', { focus: false });
renderRow();
requestAnimationFrame(() => { moveTabIndicator(); focusSelectedTile(); });
window.addEventListener('resize', moveTabIndicator);
tickIdle();
setInterval(tickIdle, 1000);
