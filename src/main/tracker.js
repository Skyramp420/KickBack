// KickBack game tracker: decides, from helper snapshots ("game.scan"), what a starting game is
// doing and what KickBack should do about it, so you need the mouse and keyboard as little as possible.
//
//   starting  nothing of the game runs yet (store is starting it)
//   loading   a game process runs, no window yet
//   splash    the game shows a small window (pre-launcher, splash, EULA) → after a while step aside
//   aside     KickBack stepped aside so you can click that window with the controller (mouse mode)
//   quiet     the game runs but never showed a window
//   stuck     nothing started at all
//   ready     the game's real window is up → KickBack hides and gives the game focus
//   play      game running; ends when all its processes are gone
//
// Pure logic, no Electron: main.js feeds snapshots in and acts on the events that come out.
const path = require('path');

// Store / platform clients. Their *new* windows during a launch are prompts that may need a click
// (cloud conflict, sign-in, EULA, update, "game is running elsewhere"…).
const STORES = {
  'steam.exe': 'Steam', 'steamwebhelper.exe': 'Steam',
  'xboxpcapp.exe': 'Xbox', 'xboxpcappft.exe': 'Xbox', 'xboxapp.exe': 'Xbox', 'gamingservicesui.exe': 'Xbox',
  'xboxpctray.exe': 'Xbox', 'gamingservices.exe': 'Xbox', 'xboxidp.exe': 'Xbox',
  'microsoft.aad.brokerplugin.exe': 'Microsoft účet',
  'epicgameslauncher.exe': 'Epic', 'eadesktop.exe': 'EA app', 'ealauncher.exe': 'EA app',
  'ubisoftconnect.exe': 'Ubisoft Connect', 'upc.exe': 'Ubisoft Connect',
  'battle.net.exe': 'Battle.net', 'rockstarlauncher.exe': 'Rockstar', 'socialclubhelper.exe': 'Rockstar',
  'riotclientux.exe': 'Riot', 'riotclientservices.exe': 'Riot', 'galaxyclient.exe': 'GOG Galaxy',
  'dxsetup.exe': 'Inštalácia', 'vc_redist.x64.exe': 'Inštalácia', 'vc_redist.x86.exe': 'Inštalácia'
};

// Never "the game", even when they take focus right after the launch.
const NOT_GAMES = new Set([
  'kickback.exe', 'electron.exe', 'explorer.exe', 'shellexperiencehost.exe', 'searchhost.exe', 'searchapp.exe',
  'startmenuexperiencehost.exe', 'applicationframehost.exe', 'textinputhost.exe', 'lockapp.exe', 'systemsettings.exe',
  'discord.exe', 'spotify.exe', 'obs64.exe', 'nvidia overlay.exe', 'gamebar.exe', 'gamebarftserver.exe',
  'taskmgr.exe', 'consent.exe', 'werfault.exe', 'conhost.exe', 'windowsterminal.exe', 'mixitup.exe', 'lookatthis.exe'
].concat(Object.keys(STORES)));

// Exe names too generic to identify a game on their own.
const GENERIC = new Set(['game.exe', 'launcher.exe', 'start.exe', 'play.exe', 'gamelaunchhelper.exe', 'bootstrapper.exe',
  'unitycrashhandler64.exe', 'unitycrashhandler32.exe', 'crashreportclient.exe', 'crashpad_handler.exe', 'setup.exe']);

const T = {
  stuck: 30000,       // nothing started
  stuckAgain: 45000,  // after "wait"
  quiet: 75000,       // process but no window
  splashAside: 8000,  // small game window this long, no real window → step aside so you can click it
  promptAside: 5000,  // store dialog this long → step aside
  windowedStable: 4000,
  minimizedStable: 3000,
  goneLaunch: 12000,  // everything vanished during the launch (pre-launcher closed, crash)
  gonePlay: 8000      // after playing
};

function fingerprint(g, learned) {
  const dirs = new Set();
  const add = (d) => { if (d && String(d).length > 3) dirs.add(String(d)); };
  add(g.installDir);
  if (g.exe) add(path.win32.dirname(g.exe));
  const names = new Set();
  for (const n of g.exeNames || []) names.add(String(n).toLowerCase());
  if (g.exe) names.add(path.win32.basename(g.exe).toLowerCase());
  const families = [];
  if (g.source === 'xbox' && g.id.startsWith('xbox:')) families.push(g.id.slice(5));
  // ignore a learned spot that is really a store / system helper (older versions could learn those)
  if (learned && (NOT_GAMES.has(String(learned.name || '').toLowerCase()) || !learnableDir(learned.dir))) learned = null;
  if (learned) {
    if (learned.dir) add(learned.dir);
    if (learned.name) names.add(String(learned.name).toLowerCase());
  }
  for (const n of [...names]) if (GENERIC.has(n)) names.delete(n);
  return { dirs: [...dirs], families, names: [...names] };
}

// A folder worth remembering as "where this game lives" (not Windows, not a bare Program Files).
function learnableDir(dir) {
  if (!dir) return false;
  const low = dir.toLowerCase().replace(/\//g, '\\').replace(/\\+$/, '');
  const parts = low.split('\\').filter(Boolean);
  if (parts.length < 3) return false;
  if (/^[a-z]:\\windows(\\|$)/.test(low)) return false;
  if (low.includes('\\windowsapps\\')) return false; // packaged apps are matched by their package instead
  if (/\\(program files|program files \(x86\)|windowsapps|steamapps\\common|xboxgames|epic games)$/.test(low)) return false;
  return true;
}

class GameSession {
  constructor(game, opts = {}) {
    this.game = game;
    this.fp = fingerprint(game, opts.learned);
    this.blind = !this.fp.dirs.length && !this.fp.families.length && !this.fp.names.length;
    this.pids = new Set();
    this.mode = 'launch';
    this.start(opts.now ?? Date.now());
  }

  start(t) {
    this.since = t;
    this.phase = null;
    this.firstProcAt = 0;
    this.lastProcAt = 0;
    this.stuckAt = 0;
    this.waited = false;
    this.stuckWaitFrom = t;
    this.quietWaitFrom = 0;
    this.quietShown = false;
    this.seen = new Map();      // hwnd → first seen
    this.asideFor = new Set();  // hwnds we already stepped aside for
    this.aside = false;
    this.baseline = this.baseline || new Set();
  }

  // Store windows already open before the launch are not prompts.
  setBaseline(snap) {
    this.baseline = new Set((snap.wins || []).filter((w) => w.owner === 'store').map((w) => w.hwnd));
  }

  scanArgs() {
    return {
      dirs: this.fp.dirs, families: this.fp.families, names: this.fp.names,
      stores: Object.keys(STORES), pids: [...this.pids], since: this.since
    };
  }

  // user actions on the launch screen
  wait(t = Date.now()) { this.stuckWaitFrom = t; this.waited = true; this.quietWaitFrom = t; this.quietShown = false; this.phase = null; }
  retry(t = Date.now()) { this.start(t); }

  classify(snap, t) {
    const wins = snap.wins || [];
    for (const w of wins) if (!this.seen.has(w.hwnd)) this.seen.set(w.hwnd, t);
    for (const h of [...this.seen.keys()]) if (!wins.some((w) => w.hwnd === h)) this.seen.delete(h);
    const age = (w) => t - (this.seen.get(w.hwnd) || t);
    // Windows of store / system helpers that the game started (Xbox Gaming Services splash, sign-in…)
    // are never the game: captioned ones are dialogs (prompts), borderless ones are splashes.
    const helperWin = (w) => w.owner === 'game' && NOT_GAMES.has(String(w.proc).toLowerCase());
    const game = wins.filter((w) => w.owner === 'game' && !helperWin(w));
    const helperSplash = wins.filter((w) => helperWin(w) && !w.min && !w.cap);
    const shown = game.filter((w) => !w.min);
    const isMain = (w) => !w.min && !w.owned && (
      w.cover >= 0.55 ||
      (w.cover >= 0.25 && w.w >= 1600 && w.h >= 850 && age(w) >= T.windowedStable)
    );
    let main = shown.filter(isMain).sort((a, b) => b.cover - a.cover)[0] || null;
    if (!main) {
      // a game window that came up minimized (it lost the race for focus) → bring it up
      const m = game.find((w) => w.min && !w.owned && age(w) >= T.minimizedStable);
      if (m && !shown.length) main = m;
    }
    const aux = shown.filter((w) => w !== main).concat(helperSplash).sort((a, b) => (b.w * b.h) - (a.w * a.h));
    const prompts = wins.filter((w) => (w.owner === 'store' || (helperWin(w) && w.cap)) && !w.min && !this.baseline.has(w.hwnd) && w.w >= 280 && w.h >= 140);
    const storeAny = wins.filter((w) => w.owner === 'store' && !w.min).sort((a, b) => (b.fg - a.fg) || ((b.w * b.h) - (a.w * a.h)))[0] || null;
    return { game, shown, main, aux, prompts, storeAny, age };
  }

  status(phase, extra = {}) {
    return { type: 'phase', phase, ...extra };
  }

  step(snap, t = Date.now(), extra = {}) {
    if (this.mode === 'ended') return [];
    const ev = [];
    // fingerprint-less games (custom shortcuts…): the first new app that takes the screen is the game
    if (this.blind && this.mode === 'launch' && snap.fg && !this.pids.has(snap.fg.pid)) {
      const f = snap.fg;
      const name = String(f.name || '').toLowerCase();
      const big = (snap.wins || []).some((w) => w.pid === f.pid && w.cover >= 0.5);
      if (big && f.start >= this.since - 2000 && !NOT_GAMES.has(name)) this.pids.add(f.pid);
    }
    // a learned pid that is gone stays gone (Windows reuses pids quickly)
    for (const pid of [...this.pids]) if (!(snap.procs || []).some((p) => p.pid === pid) && !(snap.fg && snap.fg.pid === pid)) this.pids.delete(pid);
    const procs = (snap.procs || []).filter((p) => !NOT_GAMES.has(String(p.name).toLowerCase()) || p.why === 'pkg');
    const running = procs.length > 0 || !!extra.steamRunning;
    if (running) { this.lastProcAt = t; if (!this.firstProcAt) this.firstProcAt = t; }
    const c = this.classify(snap, t);
    this.lastMain = c.main;

    if (this.mode === 'play') {
      const fgWin = c.shown.find((w) => w.fg) || c.main || c.shown[0];
      if (fgWin && (!this.fg || this.fg.hwnd !== fgWin.hwnd)) { this.fg = { pid: fgWin.pid, hwnd: fgWin.hwnd }; ev.push({ type: 'fg', ...this.fg }); }
      if (!running && t - this.lastProcAt >= T.gonePlay) {
        this.mode = 'ended';
        ev.push({ type: 'ended', minutes: Math.round((this.lastProcAt - (this.firstProcAt || this.lastProcAt)) / 60000), reason: 'exit' });
      }
      return ev;
    }

    // ---- launch
    if (c.main) {
      const proc = (snap.procs || []).find((p) => p.pid === c.main.pid) || {};
      this.mode = 'play';
      this.fg = { pid: c.main.pid, hwnd: c.main.hwnd };
      ev.push({ type: 'ready', hwnd: c.main.hwnd, pid: c.main.pid, path: proc.path || null, wasAside: this.aside, title: c.main.title });
      return ev;
    }

    // the game came and went before showing its real window (closed pre-launcher, crash)
    if (this.firstProcAt && !running && !c.prompts.length && t - this.lastProcAt >= T.goneLaunch) {
      this.mode = 'ended';
      const ran = this.lastProcAt - this.firstProcAt;
      ev.push({ type: 'ended', minutes: Math.round(ran / 60000), reason: ran > 60000 ? 'exit' : 'closed' });
      return ev;
    }

    // a store prompt that stays → it wants something from you
    const prompt = c.prompts.find((w) => c.age(w) >= T.promptAside && (!running || w.fg));
    if (prompt && !this.asideFor.has(prompt.hwnd)) {
      this.asideFor.add(prompt.hwnd);
      this.aside = true;
      ev.push({ type: 'aside', hwnd: prompt.hwnd, why: 'prompt', label: STORES[String(prompt.proc).toLowerCase()] || prompt.proc, title: prompt.title });
      return ev;
    }

    if (c.aux.length) {
      const a = c.aux[0];
      if (!this.aside && this.phase !== 'splash') { this.phase = 'splash'; ev.push(this.status('splash', { actions: ['show', 'back'] })); }
      if (c.age(a) >= T.splashAside && !this.asideFor.has(a.hwnd)) {
        this.asideFor.add(a.hwnd);
        this.aside = true;
        ev.push({ type: 'aside', hwnd: a.hwnd, why: 'window', title: a.title });
      }
      return ev;
    }
    if (this.aside) return ev; // stepped aside: keep quiet until the real window or the end

    if (running) {
      if (this.phase !== 'loading' && this.phase !== 'quiet') { this.phase = 'loading'; ev.push(this.status('loading')); }
      const from = Math.max(this.firstProcAt, this.quietWaitFrom);
      if (!this.quietShown && t - from >= T.quiet) {
        this.quietShown = true;
        this.phase = 'quiet';
        ev.push(this.status('quiet', { actions: c.game.length ? ['show', 'wait', 'back'] : ['wait', 'back'] }));
      }
      return ev;
    }

    if (!this.phase) { this.phase = 'starting'; ev.push(this.status('starting')); }
    const limit = this.waited ? T.stuckAgain : T.stuck;
    if (t - this.stuckWaitFrom >= limit && this.phase !== 'stuck') {
      this.stuckAt = t;
      this.phase = 'stuck';
      const s = c.storeAny;
      ev.push(this.status('stuck', s
        ? { actions: ['show', 'retry', 'back'], showLabel: `Ukázať ${STORES[String(s.proc).toLowerCase()] || s.proc}` }
        : { actions: ['retry', 'wait', 'back'] }));
    }
    return ev;
  }

  // What "show" on the launch screen should bring up: the game's own window, else a store window.
  showTarget(snap) {
    const c = this.classify(snap, Date.now());
    const w = c.main || c.aux[0] || c.game[0] || c.prompts[0] || c.storeAny;
    if (!w) return null;
    this.aside = true;
    this.asideFor.add(w.hwnd);
    return w;
  }
}

module.exports = { GameSession, fingerprint, learnableDir, STORES, NOT_GAMES, T };
