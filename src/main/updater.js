// Auto-updates from GitHub Releases (Skyramp420/KickBack). Downloads in the background,
// installs when KickBack closes, or right away from Settings.
const { app } = require('electron');

let autoUpdater = null;
let status = { state: 'idle' };
let notify = () => {};

function set(next) {
  status = { ...next, current: app.getVersion() };
  notify(status);
}

function init(onStatus) {
  notify = onStatus || notify;
  if (!app.isPackaged) { set({ state: 'dev' }); return; }
  try { ({ autoUpdater } = require('electron-updater')); } catch { set({ state: 'error', message: 'Aktualizácie nie sú dostupné' }); return; }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => set({ state: 'checking' }));
  autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => set({ state: 'none', checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', version: status.version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => set({ state: 'error', message: friendly(e) }));

  setTimeout(check, 10000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

function friendly(e) {
  const m = String((e && e.message) || e);
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::/i.test(m)) return 'Bez internetu';
  if (/404|latest\.yml/i.test(m)) return 'Na GitHube zatiaľ nie je vydaná verzia';
  return 'Kontrola zlyhala';
}

function check() {
  if (!autoUpdater) return status;
  if (status.state === 'downloading' || status.state === 'ready') return status;
  autoUpdater.checkForUpdates().catch((e) => set({ state: 'error', message: friendly(e) }));
  return status;
}

function install() {
  if (!autoUpdater || status.state !== 'ready') throw new Error('Žiadna stiahnutá aktualizácia');
  autoUpdater.quitAndInstall(true, true); // silent, start KickBack again afterwards
}

module.exports = { init, check, install, get: () => ({ ...status, current: app.getVersion() }) };
