// Tiny JSON store in userData. Writes are debounced and atomic (write temp, rename).
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  session: null,                               // only cleared on start (old projector mode)
  vibration: true,
  spotify: {},                                 // clientId + tokens for the Web API (playlists)
  steamGridDbKey: '',
  idleSeconds: 45,
  sounds: true,
  reduceMotion: false,
  overlayButton: 'guideHold',                 // 'guide' | 'guideHold' | 'combo'
  favorites: [],
  plays: {},                                   // gameId -> { last: ms, count }
  hidden: [],
  learned: {}                                  // gameId -> { dir, name } where the game really runs from
};

class Store {
  constructor(dir, name = 'settings.json') {
    this.file = path.join(dir, name);
    this.data = structuredClone(DEFAULTS);
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...raw };
    } catch { /* first run */ }
    this.timer = null;
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    this.data[key] = value;
    this.save();
    return value;
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 250);
  }

  flush() {
    clearTimeout(this.timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, DEFAULTS };
