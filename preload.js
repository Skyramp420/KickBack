const { contextBridge, ipcRenderer } = require('electron');

// Every call resolves to the data or throws with a friendly Slovak message.
const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

const on = (ch) => (fn) => {
  const handler = (_e, data) => fn(data);
  ipcRenderer.on(ch, handler);
  return () => ipcRenderer.removeListener(ch, handler);
};

contextBridge.exposeInMainWorld('kb', {
  library: {
    list: () => call('library:list'),
    refresh: () => call('library:refresh'),
    favorite: (id) => call('library:favorite', id),
    hide: (id) => call('library:hide', id),
    unhideAll: () => call('library:unhideAll'),
    resetArtwork: () => call('library:resetArtwork'),
    openFolder: (id) => call('library:openFolder', id),
    onUpdate: on('library:update')
  },
  game: {
    launch: (id) => call('game:launch', id),
    cancel: () => call('launch:cancel'),
    action: (id) => call('launch:action', id),
    onStatus: on('launch:status'),
    quit: () => call('game:quit')
  },
  settings: {
    get: () => call('settings:get'),
    set: (k, v) => call('settings:set', k, v)
  },
  update: {
    get: () => call('update:get'),
    check: () => call('update:check'),
    install: () => call('update:install'),
    onStatus: on('update:status')
  },
  launcher: {
    show: () => call('launcher:show'),
    hide: () => call('launcher:hide'),
    onShown: on('launcher:shown'),
    onGuide: on('pad:guide')
  },
  overlay: {
    open: () => call('overlay:open'),
    hide: () => call('overlay:hide'),
    context: () => call('overlay:context'),
    onShow: on('overlay:show'),
    onHide: on('overlay:hide'),
    onPad: on('pad:button')
  },
  onNotify: on('notify'),
  mouse: { set: (on) => call('mouse:set', on) },
  screenshot: () => call('screenshot:take'),
  clips: {
    status: () => call('clips:status'),
    fire: (action) => call('clips:fire', action)
  },
  power: (kind) => call('power:do', kind),
  stats: { read: () => call('stats:read') },
  mic: { toggle: () => call('mic:toggle') },
  media: {
    info: () => call('media:info'),
    key: (k) => call('media:key', k)
  },
  mixer: {
    list: () => call('mixer:list'),
    setApp: (name, patch) => call('mixer:setApp', name, patch),
    master: (patch) => call('mixer:master', patch)
  },
  spotify: {
    status: () => call('spotify:status'),
    setClientId: (id) => call('spotify:setClientId', id),
    login: () => call('spotify:login'),
    logout: () => call('spotify:logout'),
    playlists: () => call('spotify:playlists'),
    play: (uri) => call('spotify:play', uri),
    player: () => call('spotify:player'),
    shuffle: (on) => call('spotify:shuffle', on),
    repeat: (mode) => call('spotify:repeat', mode),
    seek: (ms) => call('spotify:seek', ms),
    search: (q) => call('spotify:search', q),
    queue: () => call('spotify:queue'),
    recent: () => call('spotify:recent'),
    transfer: () => call('spotify:transfer')
  },
  viz: { request: () => call('viz:gesture') },
  quit: () => call('app:quit')
});
