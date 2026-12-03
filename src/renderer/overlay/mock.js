// Browser-only stand-in for window.kb (overlay). Never loaded inside the app.
const noop = () => () => {};
let muted = false;
const cover = (h) => {
  const c = document.createElement('canvas'); c.width = c.height = 300;
  const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 300, 300);
  g.addColorStop(0, `hsl(${h} 70% 45%)`); g.addColorStop(1, `hsl(${(h + 60) % 360} 70% 25%)`);
  x.fillStyle = g; x.fillRect(0, 0, 300, 300); return c.toDataURL();
};
const apps = [
  { name: 'ForzaHorizon5', volume: 0.8, muted: false },
  { name: 'Spotify', volume: 0.45, muted: false },
  { name: 'Discord', volume: 0.7, muted: false },
  { name: 'chrome', volume: 1, muted: true },
  { name: 'System', volume: 0.5, muted: false }
];
export default {
  overlay: {
    hide: async () => {},
    context: async () => ({
      game: { name: 'Forza Horizon 5', startedAt: Date.now() - 72 * 60000, fg: { pid: 1, exe: 'ForzaHorizon5' } },
      micMuted: muted,
      battery: { wired: false, level: 2 },
      media: { running: true, playing: true, artist: 'Daft Punk', title: 'Instant Crush', image: cover(20) },
      spotify: { loggedIn: true, user: 'aurax' }
    }),
    onShow: noop, onHide: noop, onPad: noop
  },
  stats: { read: async () => ({ cpu: 38 + Math.round(Math.random() * 8), ramUsed: 17.4, ramTotal: 32, gpu: { name: 'RTX 5080', util: 92 + Math.round(Math.random() * 6), temp: 71, vramUsed: 11200, vramTotal: 16303 } }) },
  mic: { toggle: async () => (muted = !muted) },
  media: { info: async () => ({ running: true, playing: true, artist: 'Daft Punk', title: 'Instant Crush' }), key: async () => true },
  mixer: { list: async () => ({ master: { volume: 0.62, muted: false }, apps }), setApp: async () => 1, master: async () => ({ volume: 0.62, muted: false }) },
  viz: { request: async () => true },
  spotify: { search: async (q) => ({ tracks: [0,1,2,3].map((i) => ({ uri: 't'+i, name: q + ' ' + i, artists: 'Interpret', image: cover(i*50) })), artists: [{ uri: 'a', name: q, image: cover(90) }], playlists: [] }), player: async () => ({ title: 'Instant Crush', artists: 'Daft Punk', image: cover(20), isPlaying: true, progress: 90000, duration: 337000 }), playlists: async () => ['Chill večer', 'Gaming mix', 'Liked Songs', 'Drive', 'Lo-fi', 'Throwbacks', 'Synthwave', 'Focus'].map((n, i) => ({ id: String(i), uri: 'x', name: n, image: cover(i * 47) })), play: async () => true },
  clips: { status: async () => ({ installed: true, running: true, actions: { clip: true, record: true, short: true, mark: false }, hotkeys: { clip: 'Alt+F10', record: 'Alt+F9', short: 'Alt+F8', mark: '' } }), fire: async () => true },
  screenshot: async () => true,
  mouse: { set: async () => true },
  power: async () => true,
  game: { quit: async () => true },
  launcher: { show: async () => {} }
};
