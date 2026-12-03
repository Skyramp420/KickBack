const test = require('node:test');
const assert = require('node:assert');
const { GameSession, fingerprint, learnableDir } = require('../src/main/tracker');

const FORZA = {
  id: 'xbox:Microsoft.ForteBaseGame_8wekyb3d8bbwe', source: 'xbox', name: 'Forza Horizon 6',
  installDir: 'C:\\Program Files\\WindowsApps\\Microsoft.ForteBaseGame_3.498.592.0_x64__8wekyb3d8bbwe',
  exeNames: ['gamelaunchhelper.exe', 'ForzaHorizon6.exe']
};
const STEAM = { id: 'steam:1', source: 'steam', name: 'Hra', installDir: 'D:\\SteamLibrary\\steamapps\\common\\Hra', steamAppId: 1 };

const win = (o) => ({ hwnd: 1, pid: 10, proc: 'game.exe', owner: 'game', title: '', w: 3840, h: 2160, mw: 3840, mh: 2160, cover: 1, fg: false, min: false, owned: false, ...o });
const proc = (o) => ({ pid: 10, ppid: 1, name: 'game.exe', path: 'C:\\x\\game.exe', start: 0, why: 'dir', ...o });

// Run a timeline: [{ at, snap, extra }] → list of [at, event]
function run(session, frames, until, every = 500) {
  const out = [];
  let i = 0, cur = { procs: [], wins: [] };
  for (let t = 0; t <= until; t += every) {
    while (i < frames.length && frames[i].at <= t) cur = frames[i++];
    for (const e of session.step(cur, t, cur.extra || {})) out.push([t, e]);
  }
  return out;
}
const kinds = (evs) => evs.map(([, e]) => (e.type === 'phase' ? e.phase : e.type));

test('fingerprint: Xbox games are found by their package, generic exe names are dropped', () => {
  const fp = fingerprint(FORZA);
  assert.deepStrictEqual(fp.families, ['Microsoft.ForteBaseGame_8wekyb3d8bbwe']);
  assert.deepStrictEqual(fp.names, ['forzahorizon6.exe']);
  const learned = fingerprint(STEAM, { dir: 'E:\\Games\\Hra\\bin', name: 'hra.exe' });
  assert.ok(learned.dirs.includes('E:\\Games\\Hra\\bin'));
});

test('learnableDir skips system and bare library folders', () => {
  assert.strictEqual(learnableDir('C:\\Windows\\System32'), false);
  assert.strictEqual(learnableDir('C:\\Program Files'), false);
  assert.strictEqual(learnableDir('D:\\SteamLibrary\\steamapps\\common'), false);
  assert.strictEqual(learnableDir('C:\\XboxGames\\Forza Horizon 6\\Content'), true);
});

test('Forza: splash from the package, then the real window → ready without stepping aside', () => {
  const s = new GameSession(FORZA, { now: 0 });
  const helperProc = proc({ pid: 20, name: 'gamelaunchhelper.exe', why: 'pkg' });
  const gameProc = proc({ pid: 21, name: 'ForzaHorizon6.exe', path: 'C:\\XboxGames\\Forza Horizon 6\\Content\\ForzaHorizon6.exe', why: 'pkg' });
  const evs = run(s, [
    { at: 1500, procs: [helperProc], wins: [] },
    { at: 2500, procs: [helperProc], wins: [win({ hwnd: 5, pid: 20, w: 620, h: 300, cover: 0.02 })] },
    { at: 6000, procs: [helperProc, gameProc], wins: [win({ hwnd: 5, pid: 20, w: 620, h: 300, cover: 0.02 }), win({ hwnd: 6, pid: 21, cover: 1 })] }
  ], 8000);
  assert.deepStrictEqual(kinds(evs), ['starting', 'loading', 'splash', 'ready']);
  const ready = evs.find(([, e]) => e.type === 'ready')[1];
  assert.strictEqual(ready.hwnd, 6);
  assert.strictEqual(ready.wasAside, false);
  assert.match(ready.path, /XboxGames/);
});

test('pre-launcher that wants a click: step aside, then ready when the game opens', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const p = proc({ pid: 30, name: 'prelauncher.exe' });
  const g = proc({ pid: 31, name: 'hra.exe' });
  const evs = run(s, [
    { at: 1000, procs: [p], wins: [win({ hwnd: 7, pid: 30, w: 900, h: 600, cover: 0.07 })] },
    { at: 20000, procs: [g], wins: [win({ hwnd: 8, pid: 31, cover: 1 })] }
  ], 22000);
  assert.deepStrictEqual(kinds(evs), ['starting', 'splash', 'aside', 'ready']);
  const aside = evs.find(([, e]) => e.type === 'aside');
  assert.ok(aside[0] >= 9000 && aside[0] <= 9500, 'steps aside after ~8 s');
  assert.strictEqual(evs.find(([, e]) => e.type === 'ready')[1].wasAside, true);
});

test('Steam dialog that stays (cloud conflict) steps aside; the window that was already open does not', () => {
  const s = new GameSession(STEAM, { now: 0 });
  s.setBaseline({ wins: [win({ hwnd: 100, pid: 2, proc: 'steamwebhelper.exe', owner: 'store', w: 1400, h: 900, cover: 0.3 })] });
  const steamMain = win({ hwnd: 100, pid: 2, proc: 'steamwebhelper.exe', owner: 'store', w: 1400, h: 900, cover: 0.3 });
  const dialog = win({ hwnd: 101, pid: 2, proc: 'steamwebhelper.exe', owner: 'store', w: 600, h: 300, cover: 0.03, title: 'Cloud Sync Conflict' });
  const evs = run(s, [
    { at: 0, procs: [], wins: [steamMain] },
    { at: 2000, procs: [], wins: [steamMain, dialog] }
  ], 9000);
  const aside = evs.filter(([, e]) => e.type === 'aside');
  assert.strictEqual(aside.length, 1);
  assert.strictEqual(aside[0][1].hwnd, 101);
  assert.strictEqual(aside[0][1].label, 'Steam');
});

test('a short Steam "launching" dialog does not interrupt', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const dialog = win({ hwnd: 101, pid: 2, proc: 'steamwebhelper.exe', owner: 'store', w: 400, h: 200, cover: 0.01 });
  const evs = run(s, [
    { at: 500, procs: [], wins: [dialog] },
    { at: 3000, procs: [proc({ pid: 40 })], wins: [] },
    { at: 9000, procs: [proc({ pid: 40 })], wins: [win({ hwnd: 9, pid: 40, cover: 1 })] }
  ], 10000);
  assert.deepStrictEqual(kinds(evs), ['starting', 'loading', 'ready']);
});

test('nothing starts → stuck after 30 s; "wait" gives it 45 s more; store window offered', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const xboxApp = win({ hwnd: 200, pid: 3, proc: 'XboxPcApp.exe', owner: 'store', w: 1600, h: 1000, cover: 0.2 });
  s.setBaseline({ wins: [xboxApp] });
  let evs = run(s, [{ at: 0, procs: [], wins: [xboxApp] }], 31000);
  const stuck = evs.find(([, e]) => e.phase === 'stuck');
  assert.ok(stuck && stuck[0] >= 30000);
  assert.deepStrictEqual(stuck[1].actions, ['show', 'retry', 'back']);
  assert.strictEqual(stuck[1].showLabel, 'Ukázať Xbox');
  s.wait(31000);
  const later = [];
  for (let t = 31500; t <= 80000; t += 500) for (const e of s.step({ procs: [], wins: [] }, t)) later.push([t, e]);
  const again = later.filter(([, e]) => e.phase === 'stuck');
  assert.strictEqual(again.length, 1);
  assert.ok(again[0][0] >= 76000);
});

test('playing: ends 8 s after the last process, with the play time', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const g = proc({ pid: 50 });
  const evs = run(s, [
    { at: 1000, procs: [g], wins: [win({ hwnd: 11, pid: 50, cover: 1 })] },
    { at: 600000, procs: [], wins: [] }
  ], 620000, 1000);
  assert.deepStrictEqual(kinds(evs), ['starting', 'ready', 'ended']);
  const end = evs[2];
  assert.ok(end[0] >= 607000 && end[0] <= 610000);
  assert.strictEqual(end[1].minutes, 10);
});

test('Steam saying the app runs keeps the session alive between processes', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const evs = run(s, [
    { at: 1000, procs: [proc({ pid: 50 })], wins: [win({ hwnd: 11, pid: 50, cover: 1 })] },
    { at: 5000, procs: [], wins: [], extra: { steamRunning: true } },
    { at: 30000, procs: [proc({ pid: 51 })], wins: [win({ hwnd: 12, pid: 51, cover: 1 })] }
  ], 40000);
  assert.ok(!kinds(evs).includes('ended'));
});

test('pre-launcher closed before the game → back to KickBack', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const evs = run(s, [
    { at: 1000, procs: [proc({ pid: 60 })], wins: [win({ hwnd: 13, pid: 60, w: 800, h: 500, cover: 0.05 })] },
    { at: 4000, procs: [], wins: [] }
  ], 20000);
  const end = evs.find(([, e]) => e.type === 'ended');
  assert.ok(end);
  assert.strictEqual(end[1].reason, 'closed');
});

test('windowed game on a 4K screen (1920×1080) counts after it stays a few seconds', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const evs = run(s, [
    { at: 1000, procs: [proc({ pid: 70 })], wins: [win({ hwnd: 14, pid: 70, w: 1936, h: 1119, cover: 0.26 })] }
  ], 8000);
  const ready = evs.find(([, e]) => e.type === 'ready');
  assert.ok(ready && ready[0] >= 5000);
});

test('game that started minimized is brought up', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const evs = run(s, [
    { at: 1000, procs: [proc({ pid: 80 })], wins: [win({ hwnd: 15, pid: 80, min: true, w: 0, h: 0, cover: 0 })] }
  ], 6000);
  assert.ok(kinds(evs).includes('ready'));
});

test('game without any fingerprint: the new app that takes the screen is the game', () => {
  const s = new GameSession({ id: 'custom:x', source: 'custom', name: 'X' }, { now: 1000 });
  assert.strictEqual(s.blind, true);
  const fgSnap = { procs: [], wins: [win({ hwnd: 16, pid: 90, owner: 'fg', proc: 'x.exe', fg: true, cover: 1 })], fg: { pid: 90, name: 'x.exe', start: 3000, hwnd: 16 } };
  assert.deepStrictEqual(s.step(fgSnap, 3500).map((e) => e.type), ['phase']);
  assert.ok(s.scanArgs().pids.includes(90));
  const evs = s.step({ procs: [proc({ pid: 90, name: 'x.exe', why: 'known' })], wins: [win({ hwnd: 16, pid: 90, fg: true, cover: 1 })] }, 4000);
  assert.strictEqual(evs[0].type, 'ready');
  // KickBack or Explorer taking focus never counts
  const s2 = new GameSession({ id: 'custom:y', source: 'custom', name: 'Y' }, { now: 1000 });
  s2.step({ procs: [], wins: [win({ hwnd: 17, pid: 91, owner: 'fg', fg: true })], fg: { pid: 91, name: 'explorer.exe', start: 5000 } }, 5500);
  assert.ok(!s2.scanArgs().pids.includes(91));
});

test('process with no window for a long time → quiet, with a way to show it', () => {
  const s = new GameSession(STEAM, { now: 0 });
  const evs = run(s, [{ at: 1000, procs: [proc({ pid: 95 })], wins: [] }], 80000);
  const quiet = evs.find(([, e]) => e.phase === 'quiet');
  assert.ok(quiet && quiet[0] >= 76000);
  assert.deepStrictEqual(quiet[1].actions, ['wait', 'back']);
});

// Real log, Pacific Drive (Game Pass), 3 Dec 2026: Gaming Services showed the splash, the game never came.
test('Xbox Gaming Services splash is not the game (real Pacific Drive log)', () => {
  const PD = { id: 'xbox:KeplerInteractive.PacificDrive_ymj30pw7xe604', source: 'xbox', name: 'Pacific Drive',
    installDir: 'C:\\Program Files\\WindowsApps\\KeplerInteractive.PacificDrive_1.15.1.0_x64__ymj30pw7xe604', exeNames: ['PenDriverPro-WinGDK-Shipping.exe'] };
  const s = new GameSession(PD, { now: 0, learned: { dir: 'C:\\Program Files\\WindowsApps\\Microsoft.GamingServices_39.118.30001.0_x64__8wekyb3d8bbwe\\GamingServicesUI', name: 'gamingservicesui.exe' } });
  assert.ok(!s.fp.dirs.some((d) => /GamingServices/.test(d)), 'a wrongly learned helper folder is ignored');
  const glh = proc({ pid: 26020, name: 'gamelaunchhelper.exe', why: 'pkg' });
  const gsu = proc({ pid: 32068, name: 'gamingservicesui.exe', why: 'child' });
  const splash = win({ hwnd: 854118, pid: 32068, proc: 'gamingservicesui.exe', w: 1296, h: 729, mw: 2560, mh: 1440, cover: 0.256, fg: true, title: 'PenDriverPro ' });
  const evs = run(s, [
    { at: 443, procs: [glh], wins: [] },
    { at: 9239, procs: [glh, gsu], wins: [splash] },
    { at: 22671, procs: [], wins: [] }
  ], 40000);
  const k = kinds(evs);
  assert.ok(!k.includes('ready'), 'never ready on the splash: ' + k.join(','));
  assert.ok(k.includes('ended'));
  assert.strictEqual(evs.find(([, e]) => e.type === 'ended')[1].reason, 'closed');
});

test('a Gaming Services dialog with a title bar is a prompt', () => {
  const s = new GameSession(FORZA, { now: 0 });
  const glh = proc({ pid: 1, name: 'gamelaunchhelper.exe', why: 'pkg' });
  const dlg = win({ hwnd: 3, pid: 2, proc: 'gamingservicesui.exe', w: 800, h: 500, cover: 0.05, cap: true, fg: true, title: 'Sign in' });
  const evs = run(s, [{ at: 500, procs: [glh, proc({ pid: 2, name: 'gamingservicesui.exe', why: 'child' })], wins: [dlg] }], 7000);
  const aside = evs.find(([, e]) => e.type === 'aside');
  assert.ok(aside && aside[1].why === 'prompt');
});
