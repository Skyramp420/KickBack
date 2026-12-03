// Browser-only stand-in for window.kb so the UI can be developed and checked without Electron.
// Never loaded inside the app (preload provides the real API).

function art(seed, w, h, label) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  const hue = (seed * 47) % 360;
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 55% 22%)`);
  g.addColorStop(1, `hsl(${(hue + 50) % 360} 65% 38%)`);
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    x.globalAlpha = 0.18;
    x.fillStyle = `hsl(${(hue + i * 25) % 360} 80% 60%)`;
    x.beginPath();
    x.arc(((seed * 97 + i * 211) % w), ((seed * 53 + i * 137) % h), (w / 10) * (1 + (i % 4)), 0, Math.PI * 2);
    x.fill();
  }
  x.globalAlpha = 1;
  if (label) {
    x.fillStyle = 'rgba(255,255,255,.9)';
    x.font = `800 ${Math.round(h / 4.5)}px Inter, sans-serif`;
    x.fillText(label, w * 0.08, h * 0.88);
  }
  return c.toDataURL('image/jpeg', 0.8);
}

const day = 86400000;
const raw = [
  ['THE FINALS', 'steam', 0.05 * day, 13380, false],
  ['Minecraft', 'xbox', 0.1 * day, 76800, true],
  ['Cyberpunk 2077', 'steam', 5 * day, 3780],
  ['Hollow Knight', 'steam', 9 * day, 1860],
  ['It Takes Two', 'steam', 33 * day, 840],
  ['Rocket League', 'epic', 15 * day, 12600],
  ['Baldur’s Gate 3', 'steam', 60 * day, 9100],
  ['Fortnite', 'epic', 3 * day, 0],
  ['Sea of Thieves', 'xbox', 120 * day, 600],
  ['Hades II', 'steam', 2 * day, 1320],
  ['Stardew Valley', 'steam', 200 * day, 5400],
  ['Alan Wake 2', 'epic', 0, 0],
  ['Halo Infinite', 'xbox', 400 * day, 300],
  ['Portal 2', 'steam', 700 * day, 900]
];

function logo(text) {
  const c = document.createElement('canvas');
  c.width = 520; c.height = 300;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.font = '900 130px Inter, sans-serif';
  const [a, b] = text.split(' ');
  x.fillText(a, 0, 120);
  x.fillText(b || '', 0, 270);
  return c.toDataURL('image/png');
}
for (let i = 0; i < 26; i++) raw.push([`Testovacia hra ${i + 1}`, ['steam', 'epic', 'xbox'][i % 3], (i + 3) * day, i * 37]);
const labels = { steam: 'Steam', epic: 'Epic', xbox: 'Xbox' };
const games = raw.map(([name, source, ago, minutes, fav], i) => ({
  id: `${source}:${i}`,
  name,
  source,
  sourceLabel: labels[source],
  minutes,
  lastPlayed: ago ? Date.now() - ago : 0,
  favorite: !!fav,
  art: i === 0 ? { tile: art(1, 512, 512), hero: art(3, 1920, 620), logo: logo('THE FINALS') } : i % 5 === 4 ? {} : { tile: art(i + 1, 512, 512), hero: art(i + 3, 1920, 620) }
}));

let settings = { steamGridDbKey: '', overlayButton: 'guideHold', hiddenCount: 2, idleSeconds: 45, sounds: true, reduceMotion: false, vibration: true, version: '0.4.0' };
const noop = () => () => {};
let statusCb = null;
const cover = (seed) => art(seed + 7, 300, 300);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default {
  library: {
    list: async () => games,
    refresh: async () => games,
    favorite: async (id) => { const g = games.find((x) => x.id === id); g.favorite = !g.favorite; return g.favorite; },
    hide: async () => true,
    unhideAll: async () => true,
    openFolder: async () => true,
    resetArtwork: async () => games,
    onUpdate: noop
  },
  game: {
    launch: async () => {
      const q = new URLSearchParams(location.search);
      setTimeout(() => statusCb && statusCb({ phase: 'loading' }), 1500);
      if (q.has('splash')) setTimeout(() => statusCb && statusCb({ phase: 'splash', actions: ['show', 'back'] }), 2500);
      setTimeout(() => statusCb && statusCb(q.has('stuck') ? { phase: 'stuck', actions: ['show', 'retry', 'back'], showLabel: 'Ukázať Steam' } : { phase: 'ready' }), 4000);
      return { note: q.has('owner') ? 'Hra je na účte aurax2, v Steame si prihlásený ako aurax.' : null };
    },
    action: async (id) => { if (id === 'retry') setTimeout(() => statusCb && statusCb({ phase: 'loading' }), 800); return true; },
    cancel: async () => true,
    onStatus: (cb) => { statusCb = cb; return () => {}; },
    quit: async () => true
  },
  mixer: { list: async () => ({ master: { volume: 0.6, muted: false }, apps: [{ name: 'Spotify', volume: 0.45, muted: false }] }), setApp: async () => 1 },
  viz: { request: async () => true }, // the preview has no loopback; the idle motion runs instead
  media: { info: async () => ({ running: true, playing: true, artist: 'Daft Punk', title: 'Instant Crush' }), key: async () => true },
  spotify: {
    status: async () => ({ clientId: 'abc', loggedIn: true, user: 'aurax', redirect: 'http://127.0.0.1:43821/callback' }),
    player: async () => ({ title: 'Instant Crush', artists: 'Daft Punk, Julian Casablancas', album: 'Random Access Memories', image: cover(20), isPlaying: true, progress: 74000, duration: 337000, shuffle: true, repeat: 'context', device: 'iPhone', deviceType: 'Smartphone' }),
    playlists: async () => ['Chill večer', 'Gaming mix', 'Liked Songs', 'Drive', 'Lo-fi', 'Throwbacks', 'Synthwave', 'Focus'].map((n, i) => ({ uri: 'spotify:playlist:' + i, name: n, image: cover(i * 47), count: 20 + i * 7 })),
    search: async (q) => { await wait(200); return { tracks: [0, 1, 2, 3].map((i) => ({ uri: 'spotify:track:' + i, name: `${q} ${['Remix', 'Live', '', 'Acoustic'][i]}`.trim(), artists: 'Interpret ' + (i + 1), image: cover(i * 90 + 10) })), artists: [{ uri: 'spotify:artist:1', name: q, image: cover(200) }], playlists: [{ uri: 'spotify:playlist:x', name: `To najlepšie: ${q}`, image: cover(300) }] }; },
    play: async () => true, shuffle: async () => true, repeat: async () => true, seek: async () => true,
    queue: async () => ['Around the World', 'One More Time', 'Digital Love', 'Harder, Better, Faster, Stronger', 'Something About Us', 'Veridis Quo', 'Face to Face', 'Too Long'].map((n, i) => ({ uri: 'spotify:track:q' + i, name: n, artists: 'Daft Punk', image: cover(i * 31 + 5) })),
    recent: async () => [],
    transfer: async () => 'INSANIUM', setClientId: async (id) => ({ clientId: id, loggedIn: false }), login: async () => ({ loggedIn: true, user: 'aurax' }), logout: async () => ({ loggedIn: false }) },
  overlay: { open: async () => {} },
  onNotify: noop,
  mic: { toggle: async () => true },
  settings: { get: async () => settings, set: async (k, v) => { settings[k] = v; return v; } },
  launcher: { show: async () => {}, hide: async () => {}, onShown: noop, onGuide: noop },
  stats: { read: async () => ({}) },
  update: { get: async () => ({ state: 'ready', version: '0.3.0', current: '0.2.0' }), check: async () => ({ state: 'checking' }), install: async () => true, onStatus: noop },
  quit: async () => {}
};
