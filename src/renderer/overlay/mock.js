// Browser-only stand-in for window.kb (overlay). Never loaded inside the app.
const noop = () => () => {};
let muted = false;
let mode = { active: 'projector', hasProjectorProfile: true };
export default {
  overlay: {
    hide: async () => {},
    context: async () => ({
      game: { name: 'Forza Horizon 5', startedAt: Date.now() - 72 * 60000, fg: { pid: 1 } },
      micMuted: muted,
      battery: { wired: false, level: 2 },
      media: { running: true, playing: true, artist: 'Daft Punk', title: 'Instant Crush' },
      mode
    }),
    onShow: noop,
    onHide: noop,
    onPad: noop
  },
  stats: {
    read: async () => ({
      cpu: 38 + Math.round(Math.random() * 8),
      ramUsed: 17.4,
      ramTotal: 32,
      gpu: { name: 'RTX 5080', util: 92 + Math.round(Math.random() * 6), temp: 71, vramUsed: 11200, vramTotal: 16303 }
    })
  },
  mic: { toggle: async () => (muted = !muted) },
  media: { info: async () => ({ running: true, playing: true, artist: 'Daft Punk', title: 'Instant Crush' }), key: async () => true },
  mode: { toggle: async () => (mode = { ...mode, active: mode.active === 'projector' ? 'desk' : 'projector' }), onChange: noop },
  game: { quit: async () => true },
  launcher: { show: async () => {} }
};
