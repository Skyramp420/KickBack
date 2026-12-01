// Projector mode: remember the desk exactly as it is (displays, desktop icons, sound), switch to the
// saved projector layout, and put everything back afterwards.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Modes {
  constructor(helper, store, onChange) {
    this.helper = helper;
    this.store = store;
    this.onChange = onChange || (() => {});
    this.busy = false;
  }

  state() {
    const profiles = this.store.get('profiles') || {};
    return {
      active: this.store.get('session') ? 'projector' : 'desk',
      hasProjectorProfile: !!profiles.projector,
      projectorDisplays: profiles.projector ? profiles.projector.displays : [],
      busy: this.busy,
      helper: this.helper.available
    };
  }

  async displays() {
    return this.helper.call('display.list');
  }

  // The user arranges Windows the way the projector should look (projector only, 4K, primary), then saves.
  async saveProjectorProfile() {
    const snap = await this.helper.call('display.capture');
    const profiles = { ...(this.store.get('profiles') || {}), projector: snap };
    this.store.set('profiles', profiles);
    this.onChange();
    return snap.displays;
  }

  async run(fn) {
    if (this.busy) throw new Error('Prepínanie už prebieha');
    this.busy = true;
    this.onChange();
    try { return await fn(); } finally { this.busy = false; this.onChange(); }
  }

  enterProjector() {
    return this.run(async () => {
      const profiles = this.store.get('profiles') || {};
      if (!profiles.projector) throw new Error('Najprv ulož rozloženie pre projektor v Nastaveniach');
      if (this.store.get('session')) return this.state();

      // 1) remember the desk as it is right now
      const session = { startedAt: Date.now(), display: null, icons: null, audioOutput: null };
      session.display = await this.helper.call('display.capture');
      try { session.icons = await this.helper.call('icons.save'); } catch (e) { console.warn('[modes] ikony', e.message); }
      try {
        const outs = await this.helper.call('audio.list', { flow: 0 });
        const def = outs.find((o) => o.isDefault);
        session.audioOutput = def ? def.id : null;
      } catch (e) { console.warn('[modes] zvuk', e.message); }
      this.store.set('session', session);
      this.store.flush();

      // 2) switch
      await this.helper.call('display.apply', { snapshot: profiles.projector }, 20000);
      const audio = this.store.get('audio') || {};
      if (audio.projectorOutput) {
        try { await this.helper.call('audio.setDefault', { id: audio.projectorOutput }); } catch (e) { console.warn('[modes] zvuk', e.message); }
      }
      await sleep(1200); // let Windows settle before windows get moved
      return this.state();
    });
  }

  exitProjector() {
    return this.run(async () => {
      const session = this.store.get('session');
      if (!session) return this.state();
      if (session.display) await this.helper.call('display.apply', { snapshot: session.display }, 20000);
      if (session.audioOutput) {
        try { await this.helper.call('audio.setDefault', { id: session.audioOutput }); } catch (e) { console.warn('[modes] zvuk', e.message); }
      }
      if (session.icons && session.icons.length) {
        // Explorer re-lays out icons for a moment after a display change, so restore twice.
        await sleep(1800);
        try { await this.helper.call('icons.restore', { icons: session.icons }); } catch (e) { console.warn('[modes] ikony', e.message); }
        await sleep(1500);
        try { await this.helper.call('icons.restore', { icons: session.icons }); } catch { /* best effort */ }
      }
      this.store.set('session', null);
      this.store.flush();
      return this.state();
    });
  }

  toggle() {
    return this.store.get('session') ? this.exitProjector() : this.enterProjector();
  }
}

module.exports = { Modes };
