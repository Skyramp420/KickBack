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

let mode = { active: 'desk', hasProjectorProfile: true, projectorDisplays: [{ name: 'EPSON EF-62', width: 3840, height: 2160, hz: 60 }], busy: false, helper: true };
let settings = { steamGridDbKey: '', overlayButton: 'guideHold', hiddenCount: 2, idleSeconds: 45, sounds: true, reduceMotion: false, audio: { projectorOutput: 'b' }, version: '0.1.0' };
const noop = () => () => {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default {
  library: {
    list: async () => games,
    refresh: async () => games,
    favorite: async (id) => { const g = games.find((x) => x.id === id); g.favorite = !g.favorite; return g.favorite; },
    hide: async () => true,
    unhideAll: async () => true,
    resetArtwork: async () => games,
    onUpdate: noop
  },
  game: { launch: async () => true, quit: async () => true },
  mode: {
    state: async () => mode,
    toggle: async () => { await wait(900); mode = { ...mode, active: mode.active === 'desk' ? 'projector' : 'desk' }; return mode; },
    enter: async () => mode,
    exit: async () => mode,
    saveProjector: async () => mode.projectorDisplays,
    onChange: noop
  },
  displays: {
    list: async () => [
      { name: 'LG ULTRAGEAR', width: 2560, height: 1440, hz: 165, primary: true },
      { name: 'DELL P2422H', width: 1920, height: 1080, hz: 60, primary: false }
    ]
  },
  audio: {
    list: async () => [
      { id: 'a', name: 'Arctis Nova 7', isDefault: true },
      { id: 'b', name: 'EPSON EF-62 (HDMI)', isDefault: false },
      { id: 'c', name: 'Reproduktory', isDefault: false }
    ],
    setProjectorOutput: async () => true
  },
  mic: { toggle: async () => true },
  settings: { get: async () => settings, set: async (k, v) => { settings[k] = v; return v; } },
  launcher: { show: async () => {}, hide: async () => {}, launchDone: async () => {}, onShown: noop, onGuide: noop, onToast: noop },
  overlay: { hide: async () => {}, context: async () => ({}), onShow: noop, onHide: noop },
  stats: { read: async () => ({}) },
  update: { get: async () => ({ state: 'ready', version: '0.3.0', current: '0.2.0' }), check: async () => ({ state: 'checking' }), install: async () => true, onStatus: noop },
  quit: async () => {}
};
