const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const vdf = require('./vdf');

// Things Steam installs that are not games.
const NOT_GAMES = new Set([
  '228980', '1070560', '1391110', '1628350', '1493710', '1826330', '2180100', '250820', '1007',
  '404790',  // Godot Engine
  '431960',  // Wallpaper Engine
  '365670',  // Blender
  '1905180', // OBS Studio
  '431730',  // Aseprite
  '280680',  // Krita
  '629520'   // Soundpad
]);
const NOT_GAME_NAME = /redistributable|steamworks|proton|steam linux runtime|steamvr|dedicated server|soundtrack|sdk$|workshop tools|benchmark$/i;

function regQuery(key, value) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const m = out.match(new RegExp(value + '\\s+REG_\\w+\\s+(.+)'));
      resolve(m ? m[1].trim() : null);
    });
  });
}

async function findSteamRoot() {
  const fromReg = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  const candidates = [
    fromReg && fromReg.replace(/\//g, path.sep),
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    process.env.STEAM_ROOT
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(path.join(p, 'steamapps'))) || null;
}

function readVdf(file) {
  try { return vdf.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function libraryFolders(root) {
  const data = readVdf(path.join(root, 'steamapps', 'libraryfolders.vdf'));
  // The registry gives "c:/program files (x86)/steam", libraryfolders.vdf "C:\\Program Files (x86)\\Steam":
  // the same folder, so compare normalized paths or every game in it shows up twice.
  const norm = (p) => path.resolve(p.replace(/[\\/]+/g, path.sep)).toLowerCase();
  const folders = new Map([[norm(root), root]]);
  const lf = data && vdf.get(data, 'libraryfolders');
  if (lf) {
    for (const v of Object.values(lf)) {
      const p = typeof v === 'string' ? v : v && vdf.get(v, 'path');
      if (p && !folders.has(norm(p))) folders.set(norm(p), p);
    }
  }
  return [...folders.values()].filter((f) => fs.existsSync(path.join(f, 'steamapps')));
}

// Playtime and last-played live in the most recently used Steam user's localconfig.vdf.
function playStats(root) {
  const userdata = path.join(root, 'userdata');
  let best = null;
  try {
    for (const id of fs.readdirSync(userdata)) {
      const f = path.join(userdata, id, 'config', 'localconfig.vdf');
      try {
        const m = fs.statSync(f).mtimeMs;
        if (!best || m > best.m) best = { f, m };
      } catch { /* no config for this user */ }
    }
  } catch { return {}; }
  if (!best) return {};
  const data = readVdf(best.f);
  const apps = vdf.get(data, 'UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps') || {};
  const stats = {};
  for (const [appid, v] of Object.entries(apps)) {
    stats[appid] = {
      minutes: parseInt(vdf.get(v, 'Playtime') || '0', 10) || 0,
      lastPlayed: (parseInt(vdf.get(v, 'LastPlayed') || '0', 10) || 0) * 1000
    };
  }
  return stats;
}

// Steam accounts on this PC (loginusers.vdf): steamid64 -> name.
function accounts(root) {
  const data = readVdf(path.join(root, 'config', 'loginusers.vdf'));
  const users = vdf.get(data, 'users') || {};
  const out = {};
  for (const [id, u] of Object.entries(users)) {
    out[id] = { id, name: vdf.get(u, 'PersonaName') || vdf.get(u, 'AccountName') || id, account: vdf.get(u, 'AccountName') || '' };
  }
  return out;
}

const STEAMID64_BASE = 76561197960265728n;

// Who is signed in to Steam right now (null when Steam is not running).
async function activeUser() {
  const root = await findSteamRoot();
  const v = await regQuery('HKCU\\Software\\Valve\\Steam\\ActiveProcess', 'ActiveUser');
  const n = v ? parseInt(v, 16) || parseInt(v, 10) || 0 : 0;
  if (!n) return null;
  const id = String(STEAMID64_BASE + BigInt(n));
  const acc = root ? accounts(root)[id] : null;
  return acc || { id, name: '' };
}

// Steam keeps artwork locally. Old layout: librarycache/<id>_library_hero.jpg,
// new layout (2024+): librarycache/<id>/<hash>/library_hero.jpg.
function localArt(root, appid) {
  const dir = path.join(root, 'appcache', 'librarycache');
  const want = { hero: 'library_hero.jpg', logo: 'logo.png', portrait: 'library_600x900.jpg', header: 'header.jpg' };
  const found = {};
  for (const [k, file] of Object.entries(want)) {
    const flat = path.join(dir, `${appid}_${file}`);
    if (fs.existsSync(flat)) found[k] = flat;
  }
  const sub = path.join(dir, String(appid));
  if (fs.existsSync(sub)) {
    const walk = (d, depth) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && depth < 2) walk(p, depth + 1);
        else for (const [k, file] of Object.entries(want)) if (!found[k] && e.name === file) found[k] = p;
      }
    };
    try { walk(sub, 0); } catch { /* ignore */ }
  }
  return found;
}

async function scan() {
  const root = await findSteamRoot();
  if (!root) return [];
  const stats = playStats(root);
  const users = accounts(root);
  const byApp = new Map(); // one entry per appid, even if an old manifest is left in another library
  for (const lib of libraryFolders(root)) {
    const apps = path.join(lib, 'steamapps');
    let files = [];
    try { files = fs.readdirSync(apps).filter((f) => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      const st = vdf.get(readVdf(path.join(apps, f)), 'AppState');
      if (!st) continue;
      const appid = String(vdf.get(st, 'appid'));
      const name = vdf.get(st, 'name') || '';
      if (NOT_GAMES.has(appid) || NOT_GAME_NAME.test(name)) continue;
      const flags = parseInt(vdf.get(st, 'StateFlags') || '4', 10);
      if (!(flags & 4)) continue; // not fully installed
      const s = stats[appid] || {};
      const local = localArt(root, appid);
      const cdn = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}`;
      const installDir = path.join(apps, 'common', vdf.get(st, 'installdir') || '');
      const prev = byApp.get(appid);
      if (prev && fs.existsSync(prev.installDir) && !fs.existsSync(installDir)) continue;
      byApp.set(appid, {
        id: 'steam:' + appid,
        source: 'steam',
        sourceLabel: 'Steam',
        name,
        steamAppId: appid,
        launch: { type: 'url', url: `steam://rungameid/${appid}` },
        installDir,
        // the account that installed / owns it; another account may not be able to start it
        steamOwner: (() => {
          const o = String(vdf.get(st, 'LastOwner') || '');
          if (!/^\d{17}$/.test(o)) return null;
          return users[o] || { id: o, name: '' };
        })(),
        minutes: s.minutes || 0,
        lastPlayed: s.lastPlayed || parseInt(vdf.get(st, 'LastPlayed') || '0', 10) * 1000 || 0,
        art: {
          // 3840×1240 hero looks sharp on a 4K projector; fall back to the local 1920×620 one.
          hero: `${cdn}/library_hero_2x.jpg`,
          hero2: local.hero || `${cdn}/library_hero.jpg`,
          logo: local.logo || `${cdn}/logo.png`,
          tile: local.portrait || `${cdn}/library_600x900.jpg`,
          fallback: local.header || `${cdn}/header.jpg`
        }
      });
    }
  }
  return [...byApp.values()];
}

// Which Steam game is running right now (0 = none). Used to come back when the game closes.
async function runningAppId() {
  const v = await regQuery('HKCU\\Software\\Valve\\Steam', 'RunningAppID');
  return v ? parseInt(v, 16) || parseInt(v, 10) || 0 : 0;
}

module.exports = { scan, runningAppId, activeUser, _test: { libraryFolders, playStats, localArt, accounts } };
