// KickBack — od WheresTheApp
// Couch-mode launcher: console-style game library and a control-center overlay instead of Game Bar.
const { app, BrowserWindow, ipcMain, screen, shell, globalShortcut, Tray, Menu, nativeImage, protocol, net, desktopCapturer, session: electronSession } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const { Helper } = require('./src/main/helper');
const { Store } = require('./src/main/store');
const { Library } = require('./src/main/library');
const { Spotify } = require('./src/main/spotify');
const { GameSession, learnableDir, NOT_GAMES } = require('./src/main/tracker');
const steam = require('./src/main/library/steam');
const stats = require('./src/main/stats');
const updater = require('./src/main/updater');
const lookatthis = require('./src/main/lookatthis');

protocol.registerSchemesAsPrivileged([
  { scheme: 'kbimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('com.wherestheapp.kickback');

let launcher = null;
let overlay = null;
let overlayMode = null;   // 'full' | 'pill' | 'toast' | null
let tray = null;
let helper, store, library, spotify;
let launching = false;
let currentGame = null;   // { id, name, startedAt, seenAt, fg? }
let steamActive = null;         // the account signed in to Steam, refreshed now and then
let mouseMode = false;
let quitting = false;
const bootAt = Date.now();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (win, ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------------------------------------------------------------- helpers
// Big background art (heroes are often 3840×1240 PNGs of 5–10 MB) goes through kbimg://h/,
// which shrinks it once to a 2560 px JPEG cached on disk, so moving across tiles never stutters.
function artUrl(p, kind) {
  if (!p) return undefined;
  if (kind === 'hero' || kind === 'hero2') return 'kbimg://h/' + encodeURIComponent(p);
  return /^https?:/i.test(p) ? p : 'kbimg://f/' + encodeURIComponent(p);
}

const HERO_W = 2560;
const heroJobs = new Map();
function heroCached(src) {
  const dir = path.join(app.getPath('userData'), 'img-cache');
  const file = path.join(dir, require('crypto').createHash('sha1').update(src + '|' + HERO_W).digest('hex') + '.jpg');
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (heroJobs.has(file)) return heroJobs.get(file);
  const job = (async () => {
    const buf = /^https?:/i.test(src) ? Buffer.from(await (await net.fetch(src)).arrayBuffer()) : await fs.promises.readFile(src);
    let img = nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) throw new Error('not an image');
    const { width } = img.getSize();
    if (width > HERO_W) img = img.resize({ width: HERO_W, quality: 'good' });
    fs.mkdirSync(dir, { recursive: true });
    await fs.promises.writeFile(file, img.toJPEG(88));
    return file;
  })().finally(() => heroJobs.delete(file));
  heroJobs.set(file, job);
  return job;
}

function forRenderer(games) {
  return games.map((g) => ({
    ...g,
    otherAccount: g.steamOwner && steamActive && g.steamOwner.id !== steamActive.id ? (g.steamOwner.name || 'iný účet') : null,
    art: Object.fromEntries(Object.entries(g.art || {}).map(([k, v]) => [k, artUrl(v, k)]))
  }));
}

async function refreshSteamUser() {
  const before = steamActive && steamActive.id;
  steamActive = await steam.activeUser().catch(() => null);
  if ((steamActive && steamActive.id) !== before && library) pushLibrary();
}

function pushLibrary() { send(launcher, 'library:update', forRenderer(library.list())); }

function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return Number(b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0)));
}

function rumble(ms, strength) {
  if (store.get('vibration') === false) return;
  helper.call('pad.rumble', { ms, strength }).catch(() => {});
}

function fmtMinutes(min) {
  if (min < 1) return 'chvíľku';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

// Console-style notification: inside the launcher when it is in front, otherwise as a small
// click-through toast over whatever is running (game included), without stealing focus.
function notify(text, icon = 'info') {
  if (launcher && launcher.isVisible() && launcher.isFocused()) { send(launcher, 'notify', { text, icon }); return; }
  if (overlayMode === 'full') { send(overlay, 'notify', { text, icon }); return; }
  showOverlay(overlayMode === 'pill' ? 'pill' : 'toast', { toast: { text, icon } });
}

// ---------------------------------------------------------------- launcher window
function placeLauncher() {
  if (!launcher || !launcher.isVisible()) return;
  const d = screen.getPrimaryDisplay();
  launcher.setFullScreen(false);
  launcher.setBounds(d.bounds);
  launcher.setFullScreen(true);
}

function showLauncher() {
  if (!launcher) return;
  if (overlayMode === 'full') hideOverlay({ refocusGame: false });
  launcher.show();
  placeLauncher();
  launcher.focus();
  // Windows does not let a background app take focus; borrow it so the controller works at once
  if (helper) helper.call('window.focus', { hwnd: hwndOf(launcher) }).catch(() => {});
  send(launcher, 'launcher:shown');
}

function createLauncher() {
  launcher = new BrowserWindow({
    show: false,
    frame: false,
    backgroundColor: '#08080a',
    title: 'KickBack',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true }
  });
  launcher.loadFile(path.join(__dirname, 'src', 'renderer', 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => showLauncher());
  launcher.on('close', (e) => { if (!quitting) { e.preventDefault(); launcher.hide(); } });
}

// ---------------------------------------------------------------- overlay window
function createOverlay() {
  const d = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    show: false, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true,
    fullscreenable: false, hasShadow: false, focusable: true,
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true);
  overlay.loadFile(path.join(__dirname, 'src', 'renderer', 'overlay', 'index.html'));
  overlay.on('close', (e) => { if (!quitting) { e.preventDefault(); hideOverlay(); } });
}

async function showOverlay(mode = 'full', extra = {}) {
  if (!overlay || overlay.isDestroyed()) createOverlay();
  if (mode === 'full' && mouseMode) { mouseMode = false; autoMouse = false; helper.call('pad.mouse', { on: false }).catch(() => {}); }
  const d = screen.getPrimaryDisplay();
  overlay.setBounds(d.bounds);
  if (mode === 'full') {
    // Remember which window had focus (usually the game) for "Ukončiť hru" and to give focus back.
    try {
      const fg = await helper.call('window.foreground', {}, 1500);
      if (fg && fg.exe && !/kickback|electron/i.test(fg.exe)) currentGame = { ...(currentGame || { name: fg.title }), fg };
    } catch { /* helper missing */ }
    overlayMode = 'full';
    overlay.setIgnoreMouseEvents(false);
    overlay.setFocusable(true);
    overlay.show();
    overlay.focus();
    // The controller drives the overlay through the helper (XInput), so it works even when Windows
    // refuses to hand over focus. Taking focus anyway makes most games stop reacting to input.
    helper.call('pad.stream', { on: true }).catch(() => {});
    helper.call('window.focus', { hwnd: hwndOf(overlay) }).catch(() => {});
    rumble(60, 0.3);
    send(overlay, 'overlay:show', { mode, ...(await overlayContext()), ...extra });
  } else {
    if (overlayMode === 'full') return;
    overlayMode = mode;
    overlay.setIgnoreMouseEvents(true);
    overlay.setFocusable(false);
    overlay.showInactive();
    send(overlay, 'overlay:show', { mode, ...extra });
  }
}

function hideOverlay({ refocusGame = true } = {}) {
  if (!overlay || overlay.isDestroyed() || !overlay.isVisible()) { overlayMode = null; return; }
  const wasFull = overlayMode === 'full';
  helper.call('pad.stream', { on: false }).catch(() => {});
  overlayMode = null;
  send(overlay, 'overlay:hide');
  setTimeout(() => {
    if (overlayMode) return; // reopened meanwhile
    if (overlay && !overlay.isDestroyed()) overlay.hide();
    const fg = currentGame && currentGame.fg;
    if (wasFull && refocusGame && fg && fg.hwnd) helper.call('window.focus', { hwnd: fg.hwnd }).catch(() => {});
    if (mouseMode) showOverlay('pill');
  }, 280); // let the exit animation play
}

async function overlayContext() {
  const safe = async (p) => { try { return await p; } catch { return null; } };
  const [micMuted, battery, media] = await Promise.all([
    safe(helper.call('mic.muted', {}, 1500)),
    safe(helper.call('pad.battery', {}, 1500)),
    safe(helper.call('media.info', {}, 1500))
  ]);
  // album cover for the overlay's now playing (Web API; skipped quickly when it is slow)
  const sp = spotify.status();
  if (media && media.running && sp.loggedIn) {
    const p = await Promise.race([spotify.player().catch(() => null), sleep(1200).then(() => null)]);
    if (p && p.image) media.image = p.image;
  }
  return { game: currentGame, micMuted, battery, media, mouseMode, spotify: sp };
}

// ---------------------------------------------------------------- mouse mode
function setMouseMode(on) {
  mouseMode = on;
  helper.call('pad.mouse', { on }).catch(() => {});
  if (on) {
    hideOverlay();
    rumble(90, 0.4);
    setTimeout(() => showOverlay('pill'), 320);
  } else if (overlayMode === 'pill') {
    hideOverlay({ refocusGame: false });
    rumble(60, 0.3);
  }
  send(overlay, 'mouse:mode', mouseMode);
  return mouseMode;
}

// ---------------------------------------------------------------- games
// One GameSession per launch (src/main/tracker.js) follows the game from the click until it
// closes. Here we only act on what it decides: hide KickBack, give the game focus, step aside
// with the controller as a mouse when a launcher or a store dialog wants a click, come back after.
let session = null;
let sessionTimer = null;
let autoMouse = false;     // mouse mode we turned on ourselves (turned off again when the game is up)

function runLaunchCommand(g) {
  if (g.launch.type === 'url') shell.openExternal(g.launch.url);
  else if (g.launch.type === 'appx') spawn('explorer.exe', ['shell:AppsFolder\\' + g.launch.aumid], { detached: true, stdio: 'ignore' }).unref();
  else throw new Error('Neviem, ako túto hru spustiť');
}

// ---- launch logs: every launch writes what KickBack saw, so a wrong guess can be looked at later
const LOG_KEEP = 15;
function openLaunchLog(g) {
  const dir = path.join(app.getPath('userData'), 'launch-logs');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - LOG_KEEP + 1))) fs.unlinkSync(path.join(dir, f));
  } catch { /* */ }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const file = path.join(dir, `${stamp} ${g.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 40)}.jsonl`);
  let last = '';
  const t0 = Date.now();
  const write = (obj) => fs.appendFile(file, JSON.stringify({ t: Date.now() - t0, ...obj }) + '\n', () => {});
  write({ ev: 'launch', game: { id: g.id, name: g.name, source: g.source, installDir: g.installDir, exe: g.exe, launch: g.launch, exeNames: g.exeNames } });
  return {
    event: (ev) => write({ ev }),
    snap(snap) {
      const v = {
        procs: (snap.procs || []).map((p) => `${p.name}#${p.pid}:${p.why}${p.pkg ? ':' + p.pkg : ''}`).sort(),
        wins: (snap.wins || []).map((w) => `${w.owner}|${w.proc}|${w.hwnd}|${w.min ? 'min' : `${w.w}x${w.h}@${w.cover}`}${w.fg ? '|fg' : ''}${w.owned ? '|owned' : ''}${w.cap ? '|cap' : ''}|${w.title}`).sort(),
        fg: snap.fg ? `${snap.fg.name}#${snap.fg.pid}` : null
      };
      const sig = JSON.stringify(v);
      if (sig !== last) { last = sig; write({ snap: v, paths: (snap.procs || []).map((p) => p.path).filter(Boolean) }); }
    }
  };
}

function endSession() {
  clearTimeout(sessionTimer);
  sessionTimer = null;
  session = null;
}

async function scanFor(s, timeout = 5000) {
  return helper.call('game.scan', s.scanArgs(), timeout);
}

async function launchGame(id) {
  const g = library.find(id);
  if (!g) throw new Error('Hra sa nenašla');
  endSession();
  library.recordPlay(id);
  currentGame = { id: g.id, name: g.name, startedAt: Date.now() };
  launching = true;
  rumble(220, 0.55);
  // A Steam game installed by another account may refuse to start: say so while we wait.
  let note = null;
  if (g.source === 'steam' && g.steamOwner) {
    await refreshSteamUser();
    if (steamActive && steamActive.id !== g.steamOwner.id) {
      note = `Hra je na účte ${g.steamOwner.name || 'iný Steam účet'}${steamActive.name ? `, v Steame si prihlásený ako ${steamActive.name}` : ''}.`;
    }
  }
  const s = new GameSession(g, { learned: (store.get('learned') || {})[g.id] });
  s.g = g;
  s.note = note;
  s.ticks = 0;
  s.log = openLaunchLog(g);
  session = s;
  // what is already open before the click (Steam, Xbox app…) is not a prompt
  try { s.setBaseline(await scanFor(s, 4000)); } catch (e) { s.log.event({ type: 'scan-error', error: e.message }); }
  s.start(Date.now());
  runLaunchCommand(g);
  send(launcher, 'launch:status', { phase: 'starting', note });
  sessionTimer = setTimeout(tickSession, 400);
  return { note };
}

async function tickSession() {
  const s = session;
  if (!s) return;
  let snap = null;
  try { snap = await scanFor(s); } catch (e) { s.log.event({ type: 'scan-error', error: e.message }); }
  if (s !== session) return;
  if (snap) {
    if (s.g.source === 'steam' && s.ticks++ % (s.mode === 'play' ? 2 : 4) === 0) {
      s.steamRunning = String(await steam.runningAppId().catch(() => 0)) === String(s.g.steamAppId);
    }
    if (s !== session) return;
    s.log.snap(snap);
    const events = s.step(snap, Date.now(), { steamRunning: !!s.steamRunning });
    for (const e of events) {
      s.log.event(e);
      await onSessionEvent(s, e);
      if (s !== session) return;
    }
    // you went back to the menu and the game never came: stop looking after a while
    if (s.cancelled && s.mode === 'launch' && !s.firstProcAt && Date.now() - s.since > 3 * 60 * 1000) { endSession(); return; }
  }
  if (session === s && s.mode !== 'ended') sessionTimer = setTimeout(tickSession, s.mode === 'play' ? 2000 : 500);
}

async function focusWindow(hwnd) {
  if (!hwnd) return;
  await helper.call('window.focus', { hwnd }).catch(() => {});
}

// KickBack steps aside so a launcher / store dialog can be clicked with the controller.
async function stepAside(s, w, text) {
  if (launcher && launcher.isVisible()) launcher.hide();
  await sleep(160);
  await focusWindow(w.hwnd);
  if (!mouseMode) { autoMouse = true; setMouseMode(true); }
  setTimeout(() => notify(text, 'pad'), 450);
}

async function onSessionEvent(s, e) {
  const g = s.g;
  if (e.type === 'phase') {
    if (launching && !s.cancelled) send(launcher, 'launch:status', { ...e, note: s.note });
    return;
  }
  if (e.type === 'aside') {
    if (s.cancelled) return;
    const text = e.why === 'prompt'
      ? `${e.label || 'Obchod'} niečo potrebuje · myš máš na ovládači, A klikne`
      : `${g.name} čaká na kliknutie · myš máš na ovládači, A klikne`;
    await stepAside(s, e, text);
    return;
  }
  if (e.type === 'ready') {
    if (currentGame && currentGame.id === g.id) { currentGame.fg = { pid: e.pid, hwnd: e.hwnd }; currentGame.seenAt = s.firstProcAt || Date.now(); }
    // remember where the game really lives (Game Pass games run from a different folder than they are registered in)
    if (e.path && learnableDir(path.dirname(e.path)) && !NOT_GAMES.has(path.basename(e.path).toLowerCase())) {
      const learned = { ...(store.get('learned') || {}) };
      const prev = learned[g.id] || {};
      if (prev.dir !== path.dirname(e.path)) { learned[g.id] = { dir: path.dirname(e.path), name: path.basename(e.path) }; store.set('learned', learned); }
    }
    if (autoMouse && mouseMode) setMouseMode(false);
    autoMouse = false;
    if (s.cancelled) return;
    rumble(90, 0.35);
    if (launcher && launcher.isVisible() && launching) {
      send(launcher, 'launch:status', { phase: 'ready', note: s.note });
      await sleep(1100); // the light burst
      if (session !== s) return;
      launcher.hide();
    }
    launching = false;
    await sleep(120);
    await focusWindow(e.hwnd);
    return;
  }
  if (e.type === 'fg') {
    if (currentGame && currentGame.id === g.id) currentGame.fg = { pid: e.pid, hwnd: e.hwnd };
    return;
  }
  if (e.type === 'ended') {
    endSession();
    if (e.minutes > 0) library.addPlaytime(g.id, e.minutes);
    if (currentGame && currentGame.id === g.id) currentGame = null;
    if (mouseMode) setMouseMode(false);
    autoMouse = false;
    launching = false;
    hideOverlay({ refocusGame: false });
    showLauncher();
    pushLibrary();
    const text = e.reason === 'closed' ? `${g.name} sa zavrela skôr, ako sa spustila` : `${g.name} · hral si ${fmtMinutes(e.minutes)}`;
    setTimeout(() => send(launcher, 'notify', { text, icon: 'game' }), 700);
  }
}

// Buttons on the launch screen.
async function launchAction(id) {
  const s = session;
  if (!s) return false;
  s.log.event({ type: 'action', id });
  if (id === 'back') return cancelLaunch();
  if (id === 'wait') { s.wait(Date.now()); return true; }
  if (id === 'retry') {
    s.retry(Date.now());
    runLaunchCommand(s.g);
    send(launcher, 'launch:status', { phase: 'starting', note: s.note });
    return true;
  }
  if (id === 'show') {
    const w = s.showTarget(await scanFor(s));
    if (!w) throw new Error('Okno hry som nenašiel');
    const isStore = w.owner === 'store';
    await stepAside(s, w, isStore ? 'Myš máš na ovládači, A klikne' : `${s.g.name} · myš máš na ovládači, A klikne`);
    return true;
  }
  return false;
}

// B on the launch screen: back to the menu. If the game still comes up later, it is tracked
// (play time, coming back when it closes) but KickBack does not jump around.
function cancelLaunch() {
  launching = false;
  if (session) session.cancelled = true;
  return true;
}

async function quitGame() {
  const fg = currentGame && currentGame.fg;
  if (!fg || !fg.pid) throw new Error('Neviem, ktorá hra beží');
  try { process.kill(fg.pid); } catch (e) { throw new Error('Hru sa nepodarilo ukončiť'); }
  hideOverlay({ refocusGame: false });
}

// ---------------------------------------------------------------- screenshot
async function screenshot() {
  const wasFull = overlayMode === 'full';
  if (overlayMode) hideOverlay({ refocusGame: true });
  await sleep(wasFull ? 450 : 150);
  const d = screen.getPrimaryDisplay();
  const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
  if (!src) throw new Error('Obrazovku sa nepodarilo zachytiť');
  const dir = path.join(app.getPath('pictures'), 'KickBack');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-');
  const name = ((currentGame && currentGame.name) || 'Plocha').replace(/[\\/:*?"<>|]/g, '').trim();
  const file = path.join(dir, `${name} ${stamp}.png`);
  fs.writeFileSync(file, src.thumbnail.toPNG());
  rumble(70, 0.35);
  notify('Snímka uložená do Obrázky › KickBack', 'camera');
  return file;
}

// ---------------------------------------------------------------- clips (LookAtThis bridge)
async function clipAction(action) {
  // Get the overlay out of the way first, otherwise it ends up in the clip.
  if (overlayMode === 'full') { hideOverlay(); await sleep(420); }
  await lookatthis.fire(helper, action);
  rumble(action === 'clip' || action === 'short' ? 140 : 80, 0.45);
  return true;
}

// ---------------------------------------------------------------- power
async function power(kind) {
  if (kind === 'sleep') return helper.call('power.sleep');
  if (kind === 'restart' || kind === 'shutdown') {
    spawn('shutdown.exe', [kind === 'restart' ? '/r' : '/s', '/t', '3'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return true;
  }
  if (kind === 'quit') { app.quit(); return true; }
  throw new Error('Neznáma akcia');
}

// ---------------------------------------------------------------- tray
function rebuildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Otvoriť KickBack', click: showLauncher },
    { label: 'Ovládacie centrum', click: () => showOverlay('full') },
    { type: 'separator' },
    { label: 'Ukončiť', click: () => app.quit() }
  ]));
  tray.setToolTip('KickBack');
}

// ---------------------------------------------------------------- IPC
const SETTABLE = new Set(['steamGridDbKey', 'idleSeconds', 'sounds', 'reduceMotion', 'overlayButton', 'vibration']);

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
    try { return { ok: true, data: await fn(...a) }; }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  });

  h('library:list', () => forRenderer(library.list()));
  h('library:refresh', () => library.refresh(() => pushLibrary()).then(forRenderer));
  h('library:favorite', (id) => library.toggleFavorite(id));
  h('library:hide', (id) => { library.hide(id); pushLibrary(); return true; });
  h('library:unhideAll', () => { library.unhideAll(); pushLibrary(); return true; });
  h('library:resetArtwork', () => { library.artwork.clear(); return library.refresh(() => pushLibrary()).then(forRenderer); });
  h('library:openFolder', (id) => {
    const g = library.find(id);
    if (!g || !g.installDir || !fs.existsSync(g.installDir)) throw new Error('Priečinok hry sa nenašiel');
    return shell.openPath(g.installDir);
  });
  h('game:launch', (id) => launchGame(id));
  h('launch:cancel', () => cancelLaunch());
  h('launch:action', (id) => launchAction(id));
  h('game:quit', () => quitGame());

  h('settings:get', () => ({
    steamGridDbKey: store.get('steamGridDbKey'),
    idleSeconds: store.get('idleSeconds'),
    sounds: store.get('sounds'),
    reduceMotion: store.get('reduceMotion'),
    vibration: store.get('vibration') !== false,
    overlayButton: store.get('overlayButton') || 'guideHold',
    hiddenCount: (store.get('hidden') || []).length,
    version: app.getVersion()
  }));
  h('settings:set', (key, value) => {
    if (!SETTABLE.has(key)) throw new Error('Toto sa nedá zmeniť');
    return store.set(key, value);
  });

  h('update:get', () => updater.get());
  h('update:check', () => updater.check());
  h('update:install', () => { store.flush(); quitting = true; updater.install(); return true; });

  h('launcher:show', () => showLauncher());
  h('launcher:hide', () => { launching = false; launcher.hide(); });
  h('app:quit', () => app.quit());

  h('overlay:hide', () => hideOverlay());
  h('overlay:open', () => showOverlay('full'));
  h('overlay:context', () => overlayContext());
  h('mouse:set', (on) => setMouseMode(!!on));
  h('screenshot:take', () => screenshot());
  h('power:do', (kind) => power(kind));
  h('stats:read', () => stats.read());
  h('clips:status', () => lookatthis.status());
  h('clips:fire', (action) => clipAction(action));
  h('mic:toggle', () => helper.call('mic.toggle'));

  h('media:info', () => helper.call('media.info', {}, 2000));
  h('media:key', (key) => helper.call('media.key', { key }));
  h('mixer:list', async () => {
    const [master, apps] = await Promise.all([helper.call('mixer.master'), helper.call('mixer.list')]);
    return { master, apps: apps.filter((a) => !/^(KickBack|electron)$/i.test(a.name)) };
  });
  h('mixer:setApp', (name, patch) => helper.call('mixer.setApp', { name, ...patch }));
  h('mixer:master', (patch) => helper.call('mixer.master', patch || {}));

  // Visualizer: run its capture start with a user gesture (controller presses don't count as one).
  ipcMain.handle('viz:gesture', async (e) => {
    try { await e.sender.executeJavaScript('window.__kbVizStart && window.__kbVizStart()', true); return { ok: true, data: true }; }
    catch (err) { return { ok: false, error: err.message }; }
  });

  h('spotify:status', () => spotify.status());
  h('spotify:setClientId', (id) => spotify.setClientId(id));
  h('spotify:login', () => spotify.login());
  h('spotify:logout', () => spotify.logout());
  h('spotify:playlists', () => spotify.playlists());
  h('spotify:play', (uri) => spotify.play(uri));
  h('spotify:player', () => spotify.player());
  h('spotify:shuffle', (on) => spotify.shuffle(on));
  h('spotify:repeat', (mode) => spotify.repeat(mode));
  h('spotify:seek', (ms) => spotify.seek(ms));
  h('spotify:search', (q) => spotify.search(q));
  h('spotify:queue', () => spotify.queue());
  h('spotify:recent', () => spotify.recent());
  h('spotify:transfer', () => spotify.transfer());
}

// ---------------------------------------------------------------- lifecycle
app.whenReady().then(async () => {
  protocol.handle('kbimg', async (req) => {
    const u = new URL(req.url);
    const p = decodeURIComponent(u.pathname.slice(1));
    if (u.host === 'h') {
      try { return net.fetch(pathToFileURL(await heroCached(p)).toString()); }
      catch { return net.fetch(/^https?:/i.test(p) ? p : pathToFileURL(p).toString()); }
    }
    return net.fetch(pathToFileURL(p).toString());
  });

  // The music visualizer listens to what the PC plays (system loopback). Only our own pages ask,
  // only while a music view is on screen, and no picker is shown.
  electronSession.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
      .then((sources) => callback(sources.length ? { video: sources[0], audio: 'loopback' } : {}))
      .catch(() => callback({}));
  });

  const dir = app.getPath('userData');
  store = new Store(dir);
  if (store.get('session')) store.set('session', null); // leftover from the removed projector mode: never touch displays
  helper = new Helper(app);
  helper.start();
  library = new Library(dir, store);
  spotify = new Spotify(store);

  helper.on('pad', (ev) => {
    if (ev.type === 'button') { if (overlayMode === 'full') send(overlay, 'pad:button', ev.button); return; }
    if (ev.type === 'clip') { clipAction('clip').catch((e) => notify(e.message, 'warn')); return; }
    if (ev.type === 'connected' || ev.type === 'disconnected') {
      if (Date.now() - bootAt > 4000) notify(ev.type === 'connected' ? 'Ovládač pripojený' : 'Ovládač odpojený', 'pad');
      return;
    }
    // Which button opens the overlay is a setting, so it can stay out of Steam's / Game Bar's way.
    // View + Menu always works as a fallback.
    const trigger = store.get('overlayButton') || 'guideHold';
    if (ev.type !== trigger && ev.type !== 'combo') return;
    // In mouse mode the same button ends it and opens the control center right away.
    if (mouseMode) { setMouseMode(false); setTimeout(() => showOverlay('full'), 60); return; }
    if (overlayMode === 'full') hideOverlay();
    else if (launcher && launcher.isVisible() && launcher.isFocused()) send(launcher, 'pad:guide');
    else showOverlay('full');
  });

  // Low controller battery: tell once per level drop.
  let lastWarned = 9;
  setInterval(async () => {
    try {
      const b = await helper.call('pad.battery', {}, 2000);
      if (!b || b.wired) { lastWarned = 9; return; }
      if (b.level <= 1 && b.level < lastWarned) { lastWarned = b.level; notify(b.level === 0 ? 'Ovládač sa takmer vybil' : 'Ovládač má slabú batériu', 'battery'); }
      if (b.level >= 2) lastWarned = 9;
    } catch { /* */ }
  }, 5 * 60 * 1000);

  registerIpc();
  createLauncher();
  createOverlay();
  updater.init((st) => {
    send(launcher, 'update:status', st);
    if (st.state === 'ready') notify(`Aktualizácia ${st.version} je pripravená`, 'update');
  });

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 }));
  tray.on('click', showLauncher);
  rebuildTray();

  globalShortcut.register('Control+Alt+K', showLauncher);
  globalShortcut.register('Control+Alt+O', () => (overlayMode === 'full' ? hideOverlay() : showOverlay('full')));

  screen.on('display-metrics-changed', () => placeLauncher());

  refreshSteamUser();
  setInterval(refreshSteamUser, 60 * 1000);
  library.refresh(() => pushLibrary()).catch((e) => console.warn(e));
});

app.on('second-instance', () => showLauncher());

app.on('before-quit', () => {
  quitting = true;
  if (mouseMode && helper) helper.call('pad.mouse', { on: false }).catch(() => {});
  if (store) store.flush();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (helper) helper.stop();
});

app.on('window-all-closed', (e) => e.preventDefault());
