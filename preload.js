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
    onUpdate: on('library:update')
  },
  game: {
    launch: (id) => call('game:launch', id),
    quit: () => call('game:quit')
  },
  mode: {
    state: () => call('mode:state'),
    toggle: () => call('mode:toggle'),
    enter: () => call('mode:enter'),
    exit: () => call('mode:exit'),
    saveProjector: () => call('mode:saveProjector'),
    onChange: on('mode:changed')
  },
  displays: { list: () => call('displays:list') },
  audio: {
    list: () => call('audio:list'),
    setProjectorOutput: (id) => call('audio:setProjectorOutput', id)
  },
  mic: { toggle: () => call('mic:toggle') },
  media: {
    info: () => call('media:info'),
    key: (k) => call('media:key', k)
  },
  settings: {
    get: () => call('settings:get'),
    set: (k, v) => call('settings:set', k, v)
  },
  launcher: {
    show: () => call('launcher:show'),
    hide: () => call('launcher:hide'),
    launchDone: () => call('launcher:launchDone'),
    onShown: on('launcher:shown'),
    onGuide: on('pad:guide'),
    onToast: on('toast')
  },
  overlay: {
    hide: () => call('overlay:hide'),
    context: () => call('overlay:context'),
    onShow: on('overlay:show'),
    onHide: on('overlay:hide'),
    onPad: on('pad:button')
  },
  stats: { read: () => call('stats:read') },
  update: {
    get: () => call('update:get'),
    check: () => call('update:check'),
    install: () => call('update:install'),
    onStatus: on('update:status')
  },
  quit: () => call('app:quit')
});
