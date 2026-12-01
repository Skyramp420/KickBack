// KickBack — od WheresTheApp
// Couch-mode launcher: console-style game library, one-button projector mode, overlay instead of Game Bar.
const { app, BrowserWindow, ipcMain, screen, shell, globalShortcut, Tray, Menu, nativeImage, protocol, net } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const { Helper } = require('./src/main/helper');
const { Store } = require('./src/main/store');
const { Modes } = require('./src/main/modes');
const { Library } = require('./src/main/library');
const steam = require('./src/main/library/steam');
const stats = require('./src/main/stats');

protocol.registerSchemesAsPrivileged([
  { scheme: 'kbimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('com.wherestheapp.kickback');

let launcher = null;
let overlay = null;
let tray = null;
let helper, store, modes, library;
let launching = false;
let currentGame = null;      // { id, name, startedAt, fg? }
let steamWatch = null;
let quitting = false;

// ---------------------------------------------------------------- helpers
const send = (win, ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

function artUrl(p) {
  if (!p) return undefined;
  return /^https?:/i.test(p) ? p : 'kbimg://f/' + encodeURIComponent(p);
}

function forRenderer(games) {
  return games.map((g) => ({
    ...g,
    art: Object.fromEntries(Object.entries(g.art || {}).map(([k, v]) => [k, artUrl(v)]))
  }));
}

function placeLauncher() {
  // A hidden launcher must stay hidden (e.g. switching modes from the overlay mid-game);
  // showLauncher() places it again anyway.
  if (!launcher || !launcher.isVisible()) return;
  const d = screen.getPrimaryDisplay();
  launcher.setFullScreen(false);
  launcher.setBounds(d.bounds);
  launcher.setFullScreen(true);
}

function showLauncher() {
  if (!launcher) return;
  if (overlayVisible()) hideOverlay();
  launcher.show();
  placeLauncher();
  launcher.focus();
  send(launcher, 'launcher:shown');
}

function modeChanged() {
  const s = modes.state();
  send(launcher, 'mode:changed', s);
  send(overlay, 'mode:changed', s);
  rebuildTray();
}

// ---------------------------------------------------------------- windows
function createLauncher() {
  launcher = new BrowserWindow({
    show: false,
    frame: false,
    backgroundColor: '#08080a',
    title: 'KickBack',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: true
    }
  });
  launcher.loadFile(path.join(__dirname, 'src', 'renderer', 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => showLauncher());
  launcher.on('blur', () => {
    // A game took focus while the launch animation was running: get out of its way.
    if (launching) setTimeout(() => { if (launching && launcher && !launcher.isFocused()) { launcher.hide(); launching = false; } }, 600);
  });
  launcher.on('close', (e) => {
    if (!quitting) { e.preventDefault(); launcher.hide(); }
  });
}

function createOverlay() {
  const d = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    fullscreenable: false,
    hasShadow: false,
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: true
    }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true);
  overlay.loadFile(path.join(__dirname, 'src', 'renderer', 'overlay', 'index.html'));
  overlay.on('close', (e) => { if (!quitting) { e.preventDefault(); hideOverlay(); } });
}

function overlayVisible() { return overlay && !overlay.isDestroyed() && overlay.isVisible(); }

async function showOverlay() {
  if (!overlay || overlay.isDestroyed()) createOverlay();
  // Remember which window had focus (usually the game) for "Ukončiť hru".
  try {
    const fg = await helper.call('window.foreground', {}, 1500);
    if (fg && fg.exe && !/kickback|electron/i.test(fg.exe)) currentGame = { ...(currentGame || { name: fg.title }), fg };
  } catch { /* helper missing */ }
  const d = screen.getPrimaryDisplay();
  overlay.setBounds(d.bounds);
  overlay.showInactive();
  overlay.focus();
  send(overlay, 'overlay:show', await overlayContext());
}

function hideOverlay() {
  if (!overlayVisible()) return;
  send(overlay, 'overlay:hide');
  setTimeout(() => { if (overlay && !overlay.isDestroyed()) overlay.hide(); }, 260); // let the exit animation play
}

function toggleOverlay() { return overlayVisible() ? hideOverlay() : showOverlay(); }

async function overlayContext() {
  let micMuted = null, battery = null;
  try { micMuted = await helper.call('mic.muted', {}, 1500); } catch { /* */ }
  try { battery = await helper.call('pad.battery', {}, 1500); } catch { /* */ }
  return { game: currentGame, micMuted, battery, mode: modes.state() };
}

// ---------------------------------------------------------------- launching games
function launchGame(id) {
  const g = library.find(id);
  if (!g) throw new Error('Hra sa nenašla');
  library.recordPlay(id);
  currentGame = { id: g.id, name: g.name, startedAt: Date.now() };
  launching = true;
  if (g.launch.type === 'url') shell.openExternal(g.launch.url);
  else if (g.launch.type === 'appx') spawn('explorer.exe', ['shell:AppsFolder\\' + g.launch.aumid], { detached: true, stdio: 'ignore' }).unref();
  if (g.source === 'steam') watchSteam(g.steamAppId);
  // Safety net: if nothing steals focus (slow launcher), hide anyway after a while.
  setTimeout(() => { if (launching && launcher) { launcher.hide(); launching = false; } }, 20000);
  return true;
}

// Steam tells us when its game is running, so we can come back by ourselves when it closes.
function watchSteam(appid) {
  clearInterval(steamWatch);
  let seen = false;
  const started = Date.now();
  steamWatch = setInterval(async () => {
    const running = await steam.runningAppId();
    if (String(running) === String(appid)) seen = true;
    else if (seen && running === 0) {
      clearInterval(steamWatch);
      currentGame = null;
      showLauncher();
    } else if (!seen && Date.now() - started > 5 * 60 * 1000) clearInterval(steamWatch);
  }, 4000);
}

async function quitGame() {
  const fg = currentGame && currentGame.fg;
  if (!fg || !fg.pid) throw new Error('Neviem, ktorá hra beží');
  try { process.kill(fg.pid); } catch (e) { throw new Error('Hru sa nepodarilo ukončiť'); }
  currentGame = null;
  hideOverlay();
  setTimeout(showLauncher, 700);
}

// ---------------------------------------------------------------- tray
function rebuildTray() {
  if (!tray) return;
  const active = modes.state().active === 'projector';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Otvoriť KickBack', click: showLauncher },
    { label: active ? 'Vrátiť stôl' : 'Režim projektora', click: () => modes.toggle().catch(() => {}).then(() => active || showLauncher()) },
    { label: 'Overlay', click: toggleOverlay },
    { type: 'separator' },
    { label: 'Ukončiť', click: () => app.quit() }
  ]));
  tray.setToolTip(active ? 'KickBack · režim projektora' : 'KickBack');
}

// ---------------------------------------------------------------- IPC
const SETTABLE = new Set(['steamGridDbKey', 'idleSeconds', 'sounds', 'reduceMotion']);

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
    try { return { ok: true, data: await fn(...a) }; }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  });

  h('library:list', () => forRenderer(library.list()));
  h('library:refresh', () => library.refresh((list) => send(launcher, 'library:update', forRenderer(list))).then(forRenderer));
  h('library:favorite', (id) => library.toggleFavorite(id));
  h('library:resetArtwork', () => { library.artwork.clear(); return library.refresh((list) => send(launcher, 'library:update', forRenderer(list))).then(forRenderer); });
  h('game:launch', (id) => launchGame(id));
  h('game:quit', () => quitGame());

  h('mode:state', () => modes.state());
  h('mode:toggle', async () => { const s = await modes.toggle(); placeLauncher(); return s; });
  h('mode:enter', async () => { const s = await modes.enterProjector(); placeLauncher(); return s; });
  h('mode:exit', async () => { const s = await modes.exitProjector(); placeLauncher(); return s; });
  h('mode:saveProjector', () => modes.saveProjectorProfile());
  h('displays:list', () => modes.displays());
  h('audio:list', () => helper.call('audio.list', { flow: 0 }));
  h('audio:setProjectorOutput', (id) => { store.set('audio', { ...(store.get('audio') || {}), projectorOutput: id || null }); return true; });
  h('mic:toggle', () => helper.call('mic.toggle'));

  h('settings:get', () => ({
    steamGridDbKey: store.get('steamGridDbKey'),
    idleSeconds: store.get('idleSeconds'),
    sounds: store.get('sounds'),
    reduceMotion: store.get('reduceMotion'),
    audio: store.get('audio'),
    version: app.getVersion()
  }));
  h('settings:set', (key, value) => {
    if (!SETTABLE.has(key)) throw new Error('Toto sa nedá zmeniť');
    return store.set(key, value);
  });

  h('launcher:show', () => showLauncher());
  h('launcher:hide', () => { launching = false; launcher.hide(); });
  h('launcher:launchDone', () => { /* animation finished; blur handler or timeout hides us */ });
  h('app:quit', () => app.quit());

  h('overlay:hide', () => hideOverlay());
  h('overlay:context', () => overlayContext());
  h('stats:read', () => stats.read());
}

// ---------------------------------------------------------------- lifecycle
app.whenReady().then(async () => {
  protocol.handle('kbimg', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname.slice(1));
    return net.fetch(pathToFileURL(p).toString());
  });

  const dir = app.getPath('userData');
  store = new Store(dir);
  helper = new Helper(app);
  helper.start();
  modes = new Modes(helper, store, modeChanged);
  library = new Library(dir, store);

  helper.on('pad', (ev) => {
    if (ev.type !== 'guide' && ev.type !== 'combo') return;
    if (launcher && launcher.isVisible() && launcher.isFocused()) send(launcher, 'pad:guide');
    else toggleOverlay();
  });

  registerIpc();
  createLauncher();
  createOverlay();

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 }));
  tray.on('click', showLauncher);
  rebuildTray();

  globalShortcut.register('Control+Alt+K', showLauncher);
  globalShortcut.register('Control+Alt+O', toggleOverlay);
  globalShortcut.register('Control+Alt+P', () => modes.toggle().then(placeLauncher).catch((e) => send(launcher, 'toast', e.message)));

  screen.on('display-metrics-changed', () => { if (launcher && launcher.isVisible()) placeLauncher(); });
  screen.on('display-added', () => { if (launcher && launcher.isVisible()) placeLauncher(); });
  screen.on('display-removed', () => { if (launcher && launcher.isVisible()) placeLauncher(); });

  // "KickBack.exe --projector" (e.g. a desktop shortcut): straight into couch mode.
  if (process.argv.includes('--projector')) {
    setTimeout(() => modes.enterProjector().then(placeLauncher).catch((e) => send(launcher, 'toast', e.message)), 800);
  }

  library.refresh((list) => send(launcher, 'library:update', forRenderer(list))).catch((e) => console.warn(e));
});

app.on('second-instance', (_e, argv) => {
  showLauncher();
  if (argv.includes('--projector')) modes.enterProjector().then(placeLauncher).catch(() => {});
});

app.on('before-quit', async (e) => {
  if (quitting) return;
  // Never leave the user stuck on the projector: put the desk back first.
  if (store && store.get('session')) {
    e.preventDefault();
    quitting = true;
    try { await modes.exitProjector(); } catch (err) { console.warn(err); }
    store.flush();
    app.quit();
    return;
  }
  quitting = true;
  if (store) store.flush();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (helper) helper.stop();
});

app.on('window-all-closed', (e) => e.preventDefault());
