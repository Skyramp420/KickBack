// Bridge to LookAtThis (Alex's clipping app): reads its hotkeys from its settings and presses them.
// LookAtThis polls the key state, so keys sent by KickBack's helper count as a real press.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { execFile } = require('child_process');

const VK_NAMES = {
  space: 0x20, enter: 0x0d, return: 0x0d, tab: 0x09, escape: 0x1b, esc: 0x1b, backspace: 0x08, delete: 0x2e,
  insert: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  printscreen: 0x2c, '-': 0xbd, '=': 0xbb, plus: 0xbb, ',': 0xbc, '.': 0xbe, '/': 0xbf, ';': 0xba, "'": 0xde,
  '[': 0xdb, ']': 0xdd, '\\': 0xdc, '`': 0xc0, numadd: 0x6b, numsub: 0x6d, nummult: 0x6a, numdiv: 0x6f, numdec: 0x6e
};

// Electron accelerator ("Alt+F10", "CommandOrControl+Shift+R") -> { mask, vk }
function parseAccel(accel) {
  if (!accel) return null;
  let mask = 0, vk = 0;
  for (const raw of String(accel).split('+')) {
    const k = raw.trim().toLowerCase();
    if (['ctrl', 'control', 'commandorcontrol', 'cmdorctrl', 'command', 'cmd'].includes(k)) mask |= 1;
    else if (['alt', 'option', 'altgr'].includes(k)) mask |= 2;
    else if (k === 'shift') mask |= 4;
    else if (['super', 'meta', 'win'].includes(k)) mask |= 8;
    else if (/^f([1-9]|1\d|2[0-4])$/.test(k)) vk = 111 + Number(k.slice(1));
    else if (/^[a-z]$/.test(k)) vk = k.toUpperCase().charCodeAt(0);
    else if (/^[0-9]$/.test(k)) vk = k.charCodeAt(0);
    else if (/^num[0-9]$/.test(k)) vk = 96 + Number(k[3]);
    else if (VK_NAMES[k]) vk = VK_NAMES[k];
  }
  return vk ? { mask, vk } : null;
}

function settingsFile() {
  const base = app.getPath('appData');
  return ['LookAtThis', 'lookatthis'].map((d) => path.join(base, d, 'settings.json')).find((f) => fs.existsSync(f)) || null;
}

function hotkeys() {
  const defaults = { clip: 'Alt+F10', record: 'Alt+F9', short: '', mark: '' };
  const f = settingsFile();
  if (!f) return { installed: false, hotkeys: defaults };
  try {
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { installed: true, hotkeys: { ...defaults, ...(s.hotkeys || {}) } };
  } catch { return { installed: true, hotkeys: defaults }; }
}

function running() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    execFile('tasklist', ['/FI', 'IMAGENAME eq LookAtThis.exe', '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 4000 }, (err, out) => {
      resolve(!err && /LookAtThis\.exe/i.test(out || ''));
    });
  });
}

async function status() {
  const h = hotkeys();
  return {
    installed: h.installed,
    running: await running(),
    actions: Object.fromEntries(Object.entries(h.hotkeys).map(([k, v]) => [k, !!parseAccel(v)])),
    hotkeys: h.hotkeys
  };
}

async function fire(helper, action) {
  const h = hotkeys();
  const key = parseAccel(h.hotkeys[action]);
  if (!key) throw new Error(`V LookAtThis nemáš nastavenú skratku pre ${action === 'short' ? 'krátky klip' : action === 'mark' ? 'značku' : action}`);
  if (!(await running())) throw new Error('LookAtThis nebeží');
  await helper.call('key.send', key);
  return true;
}

module.exports = { status, fire, parseAccel };
