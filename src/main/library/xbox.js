// Xbox app / Game Pass PC games are packaged apps that carry a MicrosoftGame.config.
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
# Start menu names are the real, localized titles ("Death Stranding Director's Cut", not "DSDC")
$start = @{}
try { foreach ($a in Get-StartApps) { $start[$a.AppID] = $a.Name } } catch {}
$out = @()
foreach ($p in Get-AppxPackage) {
  if ($p.IsFramework -or $p.SignatureKind -eq 'System') { continue }
  $loc = $p.InstallLocation
  if (-not $loc) { continue }
  $cfg = Join-Path $loc 'MicrosoftGame.config'
  if (-not (Test-Path $cfg)) { continue }
  try { [xml]$x = Get-Content -LiteralPath $cfg -Raw } catch { continue }
  $man = Get-AppxPackageManifest $p
  $appId = @($man.Package.Applications.Application)[0].Id
  if (-not $appId) { continue }
  $sv = $x.Game.ShellVisuals
  $out += [pscustomobject]@{
    name = $null
    startName = $start[$p.PackageFamilyName + '!' + $appId]
    configName = if ($sv.DefaultDisplayName -and $sv.DefaultDisplayName -notlike 'ms-resource*') { $sv.DefaultDisplayName } else { $null }
    manifestName = if ($man.Package.Properties.DisplayName -notlike 'ms-resource*') { $man.Package.Properties.DisplayName } else { $null }
    aumid = $p.PackageFamilyName + '!' + $appId
    family = $p.PackageFamilyName
    dir = $loc
    square = $sv.Square480x480Logo
    splash = $sv.SplashScreenImage
    store = $sv.StoreLogo
    exes = @($x.Game.ExecutableList.Executable | ForEach-Object { $_.Name })
  }
}
$out | ConvertTo-Json -Compress -Depth 3
`;

function run() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, timeout: 45000, maxBuffer: 8 * 1024 * 1024 },
      (err, out) => {
        if (err || !out.trim()) return resolve([]);
        try {
          const v = JSON.parse(out);
          resolve(Array.isArray(v) ? v : [v]);
        } catch { resolve([]); }
      });
  });
}

function existing(dir, rel) {
  if (!rel || rel.startsWith('ms-resource')) return undefined;
  const p = path.join(dir, rel);
  return fs.existsSync(p) ? p : undefined;
}

// The Start menu title wins; config / manifest names can be short codes ("DSDC").
function pickName(g) {
  const names = [g.startName, g.configName, g.manifestName].filter((n) => n && !/^ms-resource/i.test(n)).map((n) => String(n).trim());
  return names[0] || null;
}

async function scan() {
  const raw = await run();
  return raw.map((g) => ({ ...g, name: pickName(g) })).filter((g) => g && g.name && g.aumid).map((g) => ({
    id: 'xbox:' + g.family,
    source: 'xbox',
    sourceLabel: 'Xbox',
    name: g.name,
    launch: { type: 'appx', aumid: g.aumid },
    installDir: g.dir,
    // the game's own exe names (MicrosoftGame.config); the running game is matched by its package anyway
    exeNames: [].concat(g.exes || []).filter(Boolean).map((n) => path.win32.basename(String(n))),
    minutes: 0,
    lastPlayed: 0,
    art: {
      tile: existing(g.dir, g.square) || existing(g.dir, g.store),
      hero: existing(g.dir, g.splash)
    }
  }));
}

module.exports = { scan, _test: { pickName } };
