const fs = require('fs');
const path = require('path');
const steam = require('./steam');
const epic = require('./epic');
const xbox = require('./xbox');
const { Artwork } = require('./artwork');

class Library {
  constructor(dir, store) {
    this.store = store;
    this.cacheFile = path.join(dir, 'library-cache.json');
    this.artwork = new Artwork(dir, () => store.get('steamGridDbKey'));
    try { this.games = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch { this.games = []; }
  }

  // Merge what KickBack itself knows (favorites, its own launch history) into the scanned list.
  decorate(games) {
    const favs = new Set(this.store.get('favorites') || []);
    const plays = this.store.get('plays') || {};
    const hidden = new Set(this.store.get('hidden') || []);
    return games
      .filter((g) => !hidden.has(g.id))
      .map((g) => {
        const p = plays[g.id];
        return {
          ...g,
          favorite: favs.has(g.id),
          lastPlayed: Math.max(g.lastPlayed || 0, p ? p.last : 0),
          // Steam counts its own playtime; for Epic/Xbox KickBack counts while the game runs.
          minutes: g.source === 'steam' ? g.minutes : Math.max(g.minutes || 0, (p && p.minutes) || 0)
        };
      });
  }

  list() { return this.decorate(this.games); }

  async refresh(onUpdate) {
    const results = await Promise.allSettled([steam.scan(), Promise.resolve(epic.scan()), xbox.scan()]);
    const games = [];
    const seen = new Set();
    for (const r of results) {
      if (r.status !== 'fulfilled') { console.warn('[library]', r.reason); continue; }
      for (const g of r.value) {
        const key = g.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        if (seen.has(key)) continue; // same game in two stores: keep the first (Steam has the best data)
        seen.add(key);
        games.push(g);
      }
    }
    games.sort((a, b) => a.name.localeCompare(b.name, 'sk'));
    this.games = games;
    this.persist();
    if (onUpdate) onUpdate(this.list());
    // Artwork can take a while on the first run, so it streams in afterwards.
    this.artwork.enrich(this.games, () => { /* progress */ }).then(() => {
      this.persist();
      if (onUpdate) onUpdate(this.list());
    });
    return this.list();
  }

  persist() {
    try { fs.writeFileSync(this.cacheFile, JSON.stringify(this.games)); } catch { /* ignore */ }
  }

  find(id) { return this.games.find((g) => g.id === id); }

  toggleFavorite(id) {
    const favs = new Set(this.store.get('favorites') || []);
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    this.store.set('favorites', [...favs]);
    return favs.has(id);
  }

  hide(id) {
    const hidden = new Set(this.store.get('hidden') || []);
    hidden.add(id);
    this.store.set('hidden', [...hidden]);
  }

  unhideAll() { this.store.set('hidden', []); }

  recordPlay(id) {
    const plays = { ...(this.store.get('plays') || {}) };
    const p = plays[id] || { last: 0, count: 0, minutes: 0 };
    plays[id] = { ...p, last: Date.now(), count: (p.count || 0) + 1 };
    this.store.set('plays', plays);
  }

  addPlaytime(id, minutes) {
    if (!minutes) return;
    const plays = { ...(this.store.get('plays') || {}) };
    const p = plays[id] || { last: Date.now(), count: 1, minutes: 0 };
    plays[id] = { ...p, minutes: (p.minutes || 0) + minutes, last: Date.now() };
    this.store.set('plays', plays);
  }
}

module.exports = { Library };
