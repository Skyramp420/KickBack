// KickBack — od WheresTheApp
// Couch-mode launcher: console-style game library and a control-center overlay instead of Game Bar.
const { app, BrowserWindow, ipcMain, screen, shell, globalShortcut, Tray, Menu, nativeImage, protocol, net, desktopCapturer, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const { Helper } = require('./src/main/helper');
const { Store } = require('./src/main/store');
const { Library } = require('./src/main/library');
const { Spotify } = require('./src/main/spotify');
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
let watchTimer = null;
let launchWatch = null;
let launchBlurFallback = false; // games we cannot watch (no folder): hide when something takes focus
let steamActive = null;         // the account signed in to Steam, refreshed now and then
let mouseMode = false;
let quitting = false;
const bootAt = Date.now();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (win, ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------------------------------------------------------------- helpers
function artUrl(p) {
  if (!p) return undefined;
  return /^https?:/i.test(p) ? p : 'kbimg://f/' + encodeURIComponent(p);
}

function forRenderer(games) {
  return games.map((g) => ({
    ...g,
    otherAccount: g.steamOwner && steamActive && g.steamOwner.id !== steamActive.id ? (g.steamOwner.name || 'iný účet') : null,
    art: Object.fromEntries(Object.entries(g.art || {}).map(([k, v]) => [k, artUrl(v)]))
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
  launcher.on('blur', () => {
    // Only for games we cannot watch: something took focus, so it is probably the game.
    if (launching && launchBlurFallback) setTimeout(() => { if (launching && launcher && !launcher.isFocused()) finishLaunch(); }, 1500);
  });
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
  if (mode === 'full' && mouseMode) { mouseMode = false; helper.call('pad.mouse', { on: false }).catch(() => {}); }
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
  return { game: currentGame, micMuted, battery, media, mouseMode, spotify: spotify.status() };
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
const gameDirs = (g) => [...new Set([g.installDir, g.exe ? path.dirname(g.exe) : null].filter((d) => d && d.length > 3))];

async function launchGame(id) {
  const g = library.find(id);
  if (!g) throw new Error('Hra sa nenašla');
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
  if (g.launch.type === 'url') shell.openExternal(g.launch.url);
  else if (g.launch.type === 'appx') spawn('explorer.exe', ['shell:AppsFolder\\' + g.launch.aumid], { detached: true, stdio: 'ignore' }).unref();
  watchGame(g);
  watchLaunch(g, note);
  return { note };
}

function finishLaunch() {
  clearInterval(launchWatch);
  launchWatch = null;
  if (!launching) return;
  send(launcher, 'launch:status', { phase: 'ready' });
  // let the light burst play, then step aside
  setTimeout(() => { if (launching && launcher) { launcher.hide(); launching = false; } }, 1100);
}

// The launch animation stays until the game's own window is really up. Pre-launchers and
// splash screens (small windows) or a Steam dialog do not count, so they can show on top.
function watchLaunch(g, note) {
  clearInterval(launchWatch);
  const dirs = gameDirs(g);
  launchBlurFallback = !dirs.length && g.source !== 'steam';
  const started = Date.now();
  let phase = 'starting', stuckAt = 0, screenSize = null, busy = false;
  send(launcher, 'launch:status', { phase, note });
  launchWatch = setInterval(async () => {
    if (busy) return;
    if (!launching) { clearInterval(launchWatch); return; }
    busy = true;
    try {
      if (!screenSize) screenSize = await helper.call('screen.size').catch(() => null);
      let wins = [];
      if (dirs.length) wins = await helper.call('proc.windows', { dirs }, 4000).catch(() => []);
      let running = wins.length > 0;
      if (!running && dirs.length) running = (await helper.call('proc.under', { dirs }, 4000).catch(() => [])).length > 0;
      if (!running && g.source === 'steam') running = String(await steam.runningAppId()) === String(g.steamAppId);
      const area = screenSize ? screenSize.w * screenSize.h : 0;
      const big = wins.some((w) => (area ? w.w * w.h >= area * 0.35 : w.w >= 1200));
      if (big) { finishLaunch(); return; }
      if (running && phase !== 'loading') { phase = 'loading'; send(launcher, 'launch:status', { phase, note }); }
      const waited = Date.now() - started;
      if (!running && waited > 25000 && (!stuckAt || waited - stuckAt > 45000)) {
        stuckAt = waited;
        send(launcher, 'launch:status', { phase: 'stuck', note });
      }
      if (waited > 5 * 60 * 1000) clearInterval(launchWatch); // stay on the animation, B goes back
    } finally { busy = false; }
  }, 700);
}

function cancelLaunch() {
  clearInterval(launchWatch);
  launchWatch = null;
  launching = false;
  return true;
}

// Is the game running? Any process started from its folder (works for Steam, Epic and Xbox),
// plus Steam's own "running app" for Steam games. When it disappears, come back.
function watchGame(g) {
  clearInterval(watchTimer);
  const dirs = [...new Set([g.installDir, g.exe ? path.dirname(g.exe) : null].filter((d) => d && d.length > 3))];
  let seenAt = 0, missing = 0;
  const started = Date.now();
  watchTimer = setInterval(async () => {
    let running = false;
    try { if (dirs.length) running = (await helper.call('proc.under', { dirs }, 5000)).length > 0; } catch { /* */ }
    if (!running && g.source === 'steam') running = String(await steam.runningAppId()) === String(g.steamAppId);

    if (running) {
      missing = 0;
      if (!seenAt) { seenAt = Date.now(); if (currentGame && currentGame.id === g.id) currentGame.seenAt = seenAt; }
      return;
    }
    if (!seenAt) {
      if (Date.now() - started > 4 * 60 * 1000) clearInterval(watchTimer); // never saw it (other launcher), give up
      return;
    }
    if (++missing < 2) return; // tolerate a short gap (e.g. a game restarting into its real exe)
    clearInterval(watchTimer);
    const minutes = Math.round((Date.now() - seenAt) / 60000);
    library.addPlaytime(g.id, minutes);
    currentGame = null;
    if (mouseMode) setMouseMode(false);
    hideOverlay({ refocusGame: false });
    showLauncher();
    pushLibrary();
    setTimeout(() => send(launcher, 'notify', { text: `${g.name} · hral si ${fmtMinutes(minutes)}`, icon: 'game' }), 700);
  }, 3000);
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
}

// ---------------------------------------------------------------- lifecycle
app.whenReady().then(async () => {
  protocol.handle('kbimg', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname.slice(1));
    return net.fetch(pathToFileURL(p).toString());
  });

  // The music visualizer listens to what the PC plays (system loopback). Only our own pages ask,
  // only while a music view is on screen, and no picker is shown.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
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
