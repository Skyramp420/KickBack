// Spotify Web API for playlists. Uses the user's own Development Mode Client ID
// (developer.spotify.com, needs Premium since Feb 2026) and PKCE, so no secret lives in the app.
// Redirect URI to register in the Spotify dashboard: http://127.0.0.1:43821/callback
const http = require('http');
const crypto = require('crypto');
const { shell } = require('electron');

const PORT = 43821;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class Spotify {
  constructor(store) {
    this.store = store;
    this.server = null;
  }

  get cfg() { return this.store.get('spotify') || {}; }
  save(patch) { this.store.set('spotify', { ...this.cfg, ...patch }); }

  status() {
    const c = this.cfg;
    return { clientId: c.clientId || '', loggedIn: !!c.refreshToken, user: c.user || null, redirect: REDIRECT };
  }

  setClientId(id) {
    const clean = String(id || '').trim();
    if (clean && !/^[0-9a-f]{32}$/i.test(clean)) throw new Error('Client ID má 32 znakov (0-9, a-f)');
    this.save({ clientId: clean, refreshToken: null, accessToken: null, user: null });
    return this.status();
  }

  logout() {
    this.save({ refreshToken: null, accessToken: null, expiresAt: 0, user: null });
    return this.status();
  }

  // Opens the browser, waits for Spotify to redirect back to our tiny local server.
  login() {
    const clientId = this.cfg.clientId;
    if (!clientId) return Promise.reject(new Error('Najprv vlož Spotify Client ID'));
    if (this.server) { try { this.server.close(); } catch { /* */ } }
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(12));

    return new Promise((resolve, reject) => {
      const done = (err, html) => (res) => {
        res.writeHead(err ? 400 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;background:#08080a;color:#f5f5f7;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>${html}</h2><p style="color:#a1a1a6">Toto okno môžeš zavrieť a vrátiť sa do KickBacku.</p></div>`);
      };
      const timer = setTimeout(() => { this.server && this.server.close(); reject(new Error('Prihlásenie vypršalo')); }, 5 * 60 * 1000);
      this.server = http.createServer(async (req, res) => {
        const url = new URL(req.url, REDIRECT);
        if (url.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
        clearTimeout(timer);
        this.server.close();
        this.server = null;
        if (url.searchParams.get('state') !== state || url.searchParams.get('error')) {
          done(true, 'Prihlásenie sa nepodarilo')(res);
          return reject(new Error('Spotify prihlásenie zrušené'));
        }
        try {
          await this.token({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: REDIRECT, code_verifier: verifier });
          const me = await this.api('/me');
          this.save({ user: me.display_name || me.id });
          done(false, 'Spotify je prepojený 🎵')(res);
          resolve(this.status());
        } catch (e) {
          done(true, 'Prihlásenie sa nepodarilo')(res);
          reject(e);
        }
      });
      this.server.on('error', (e) => { clearTimeout(timer); reject(new Error('Port 43821 je obsadený: ' + e.message)); });
      this.server.listen(PORT, '127.0.0.1', () => {
        const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state });
        shell.openExternal('https://accounts.spotify.com/authorize?' + q);
      });
    });
  }

  async token(params) {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.cfg.clientId, ...params })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (params.grant_type === 'refresh_token') this.logout();
      throw new Error(body.error_description || 'Spotify odmietol prihlásenie');
    }
    this.save({
      accessToken: body.access_token,
      expiresAt: Date.now() + (body.expires_in - 60) * 1000,
      refreshToken: body.refresh_token || this.cfg.refreshToken
    });
    return body.access_token;
  }

  async access() {
    const c = this.cfg;
    if (!c.refreshToken) throw new Error('Spotify nie je prepojený');
    if (c.accessToken && Date.now() < c.expiresAt) return c.accessToken;
    return this.token({ grant_type: 'refresh_token', refresh_token: c.refreshToken });
  }

  async api(path, { method = 'GET', body } = {}) {
    const res = await fetch('https://api.spotify.com/v1' + path, {
      method,
      headers: { Authorization: 'Bearer ' + (await this.access()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const reason = data && data.error && (data.error.reason || data.error.message);
      const err = new Error(reason === 'PREMIUM_REQUIRED' ? 'Ovládanie cez Spotify API vyžaduje Premium' : reason === 'NO_ACTIVE_DEVICE' ? 'Spotify nie je spustený' : (reason || 'Spotify chyba ' + res.status));
      err.reason = reason;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async playlists() {
    const data = await this.api('/me/playlists?limit=50');
    return (data.items || []).filter(Boolean).map((p) => ({
      id: p.id,
      uri: p.uri,
      name: p.name,
      image: p.images && p.images.length ? p.images[p.images.length > 1 ? 1 : 0].url : null,
      count: (p.tracks && p.tracks.total) || (p.items && p.items.total) || 0
    }));
  }

  // What is playing right now, with cover art and position (null when nothing is active).
  async player() {
    const p = await this.api('/me/player?additional_types=track,episode');
    if (!p || !p.item) return p ? { isPlaying: !!p.is_playing, shuffle: !!p.shuffle_state, repeat: p.repeat_state || 'off' } : null;
    const it = p.item;
    const images = (it.album && it.album.images) || (it.images) || [];
    return {
      isPlaying: !!p.is_playing,
      progress: p.progress_ms || 0,
      duration: it.duration_ms || 0,
      title: it.name,
      artists: (it.artists || []).map((a) => a.name).join(', ') || (it.show && it.show.name) || '',
      album: (it.album && it.album.name) || '',
      image: images.length ? images[0].url : null,
      shuffle: !!p.shuffle_state,
      repeat: p.repeat_state || 'off',
      device: p.device ? p.device.name : '',
      fetchedAt: Date.now()
    };
  }

  async shuffle(on) { await this.api('/me/player/shuffle?state=' + (on ? 'true' : 'false'), { method: 'PUT' }); return !!on; }
  async repeat(mode) { await this.api('/me/player/repeat?state=' + encodeURIComponent(mode), { method: 'PUT' }); return mode; }
  async seek(ms) { await this.api('/me/player/seek?position_ms=' + Math.max(0, Math.round(ms)), { method: 'PUT' }); return true; }

  // Search tracks, artists and playlists (Development Mode returns at most 10 of each).
  async search(q) {
    const query = String(q || '').trim();
    if (!query) return { tracks: [], artists: [], playlists: [] };
    const d = await this.api('/search?type=track,artist,playlist&limit=10&q=' + encodeURIComponent(query));
    const img = (list) => (list && list.length ? list[list.length > 1 ? 1 : 0].url : null);
    return {
      tracks: ((d.tracks && d.tracks.items) || []).filter(Boolean).map((t) => ({
        uri: t.uri, name: t.name, artists: (t.artists || []).map((a) => a.name).join(', '),
        image: img(t.album && t.album.images), duration: t.duration_ms
      })),
      artists: ((d.artists && d.artists.items) || []).filter(Boolean).map((a) => ({ uri: a.uri, name: a.name, image: img(a.images) })),
      playlists: ((d.playlists && d.playlists.items) || []).filter(Boolean).map((p) => ({ uri: p.uri, name: p.name, image: img(p.images) }))
    };
  }

  // Play a playlist / album / artist (context) or a single track, preferring this PC's Spotify.
  async play(uri) {
    const body = /^spotify:track:/.test(uri) ? { uris: [uri] } : { context_uri: uri };
    try {
      await this.api('/me/player/play', { method: 'PUT', body });
    } catch (e) {
      if (e.reason !== 'NO_ACTIVE_DEVICE' && e.status !== 404) throw e;
      const { devices = [] } = await this.api('/me/player/devices');
      const pc = devices.find((d) => d.type === 'Computer') || devices[0];
      if (!pc) throw new Error('Spusti Spotify na PC');
      await this.api('/me/player/play?device_id=' + encodeURIComponent(pc.id), { method: 'PUT', body });
    }
    return true;
  }
}

module.exports = { Spotify, REDIRECT };
