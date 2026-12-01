// Talks to KickBackHelper.exe (native Windows bits) over stdin/stdout, one JSON per line.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const readline = require('readline');

class Helper extends EventEmitter {
  constructor(app) {
    super();
    this.app = app;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.available = false;
  }

  exePath() {
    const candidates = [
      path.join(process.resourcesPath || '', 'KickBackHelper.exe'),
      path.join(__dirname, '..', '..', 'native', 'bin', 'KickBackHelper.exe')
    ];
    return candidates.find((p) => p && fs.existsSync(p)) || null;
  }

  start() {
    if (process.platform !== 'win32') return false;
    const exe = this.exePath();
    if (!exe) {
      console.warn('[helper] KickBackHelper.exe chýba, spusti "npm run build:native"');
      return false;
    }
    this.proc = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.available = true;
    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => this.onLine(line));
    this.proc.stderr.on('data', (d) => console.warn('[helper]', d.toString()));
    this.proc.on('exit', (code) => {
      this.available = false;
      for (const { reject } of this.pending.values()) reject(new Error('Helper skončil'));
      this.pending.clear();
      if (!this.stopping) {
        console.warn('[helper] skončil s kódom', code, '— reštartujem o 2 s');
        setTimeout(() => this.start(), 2000);
      }
    });
    return true;
  }

  onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.event) { this.emit(msg.event, msg); return; }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.data);
    else p.reject(new Error(msg.error || 'Neznáma chyba'));
  }

  call(cmd, args = {}, timeoutMs = 15000) {
    if (!this.available) return Promise.reject(new Error('Natívny helper nie je dostupný'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Helper neodpovedal: ' + cmd));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
    });
  }

  stop() {
    this.stopping = true;
    if (this.proc) this.proc.kill();
  }
}

module.exports = { Helper };
