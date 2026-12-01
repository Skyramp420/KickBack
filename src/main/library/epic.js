const fs = require('fs');
const path = require('path');

function manifestDir() {
  const base = process.env.ProgramData || 'C:\\ProgramData';
  return path.join(base, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
}

function scan(dir = manifestDir()) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.item')); } catch { return []; }
  const games = [];
  for (const f of files) {
    let m;
    try { m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    const cats = (m.AppCategories || []).map((c) => String(c).toLowerCase());
    if (m.bIsIncompleteInstall) continue;
    if (cats.length && !cats.includes('games')) continue;
    if (m.bIsApplication === false && !cats.includes('games')) continue;
    if (m.MainGameAppName && m.MainGameAppName !== m.AppName) continue; // DLC
    const ns = m.CatalogNamespace || m.MainGameCatalogNamespace;
    const item = m.CatalogItemId || m.MainGameCatalogItemId;
    const launchId = ns && item ? `${ns}%3A${item}%3A${m.AppName}` : m.AppName;
    games.push({
      id: 'epic:' + m.AppName,
      source: 'epic',
      sourceLabel: 'Epic',
      name: m.DisplayName || m.AppName,
      launch: { type: 'url', url: `com.epicgames.launcher://apps/${launchId}?action=launch&silent=true` },
      installDir: m.InstallLocation || '',
      exe: m.LaunchExecutable ? path.join(m.InstallLocation || '', m.LaunchExecutable) : '',
      minutes: 0,
      lastPlayed: 0,
      art: {}
    });
  }
  return games;
}

module.exports = { scan };
