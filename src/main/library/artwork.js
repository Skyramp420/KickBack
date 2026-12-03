// Fills in missing artwork from SteamGridDB (needs a free API key) and caches the result.
const fs = require('fs');
const path = require('path');

const API = 'https://www.steamgriddb.com/api/v2';

class Artwork {
  constructor(dir, getKey) {
    this.file = path.join(dir, 'artwork-cache.json');
    this.getKey = getKey;
    try { this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.cache = {}; }
  }

  persist() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.cache)); } catch { /* ignore */ }
  }

  async api(url) {
    const res = await fetch(API + url, { headers: { Authorization: 'Bearer ' + this.getKey() } });
    if (!res.ok) throw new Error('SteamGridDB ' + res.status);
    const body = await res.json();
    return body.success ? body.data : null;
  }

  async first(url) {
    try {
      const d = await this.api(url);
      return Array.isArray(d) && d.length ? d[0].url : undefined;
    } catch { return undefined; }
  }

  async lookup(game) {
    let gid;
    if (game.steamAppId) {
      try { gid = (await this.api(`/games/steam/${game.steamAppId}`)).id; } catch { /* fall back to search */ }
    }
    if (!gid) {
      const found = await this.api(`/search/autocomplete/${encodeURIComponent(game.name)}`);
      if (!found || !found.length) return {};
      gid = found[0].id;
    }
    const [hero, logo, tile] = await Promise.all([
      this.first(`/heroes/game/${gid}?dimensions=1920x620,3840x1240&types=static`),
      this.first(`/logos/game/${gid}?types=static`),
      this.first(`/grids/game/${gid}?dimensions=512x512,1024x1024&types=static`)
    ]);
    return { hero, logo, tile };
  }

  // Merge cached/remote artwork into games. SteamGridDB square tiles look best in the row, so they win.
  async enrich(games, onProgress) {
    const key = this.getKey();
    for (const g of games) {
      const c = this.cache[g.id];
      if (c) Object.assign(g.art, Object.fromEntries(Object.entries(c).filter(([k, v]) => v && k !== 'q')));
    }
    if (!key) return games;
    // look again when an earlier lookup found nothing and the name has changed since (e.g. "DSDC" → real title)
    const empty = (c) => !c.tile && !c.hero && !c.logo;
    const todo = games.filter((g) => !this.cache[g.id] || (empty(this.cache[g.id]) && this.cache[g.id].q !== g.name));
    let changed = false;
    for (const g of todo) {
      try {
        const art = await this.lookup(g);
        this.cache[g.id] = { ...art, q: g.name };
        changed = true;
        Object.assign(g.art, Object.fromEntries(Object.entries(art).filter(([k, v]) => v && k !== 'q')));
        if (onProgress) onProgress(g);
      } catch (e) {
        if (String(e.message).includes('401')) break; // bad key, stop hammering
      }
    }
    if (changed) this.persist();
    return games;
  }

  clear() { this.cache = {}; this.persist(); }
}

module.exports = { Artwork };
