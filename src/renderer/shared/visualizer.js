// Music-reactive background: soft colour blobs that breathe with the bass and a glowing ribbon
// that follows the mids. Listens to what the PC plays (loopback) only while it is running;
// stop() releases the capture and the audio context, and it pauses whenever the page is hidden.
// Without audio (no permission, browser preview) it falls back to a gentle idle motion.

export class Visualizer {
  constructor(canvas, api) {
    this.canvas = canvas;
    this.api = api;
    this.ctx = canvas.getContext('2d');
    this.colors = [[30, 215, 96], [20, 140, 200], [160, 60, 220]];
    this.running = false;
    this.raf = 0;
    this.lv = { bass: 0, mid: 0, high: 0 };
    this.spectrum = new Float32Array(48);
    this.onVis = () => { if (document.hidden) this.pause(); else if (this.running) this.loop(); };
  }

  setColors(rgb) {
    if (!rgb) return;
    const [r, g, b] = rgb;
    // the cover's colour plus two neighbours on the colour wheel
    this.colors = [[r, g, b], [b, r, g].map((v) => Math.min(255, v * 0.9 + 30)), [g, b, r].map((v) => Math.min(255, v * 0.8 + 50))];
  }

  async start() {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.onVis);
    this.resize();
    this.loop();
    // getDisplayMedia needs a user gesture; the app grants one through main (controller presses don't count).
    window.__kbVizStart = () => this.listen();
    if (this.api && this.api.viz) this.api.viz.request().catch(() => this.listen());
    else this.listen();
  }

  async listen() {
    if (!this.running || this.analyser) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { width: 16, height: 16, frameRate: 1 } });
      // Keep the (tiny, 1 fps) video track alive but disabled: on some Chromium builds stopping it
      // also ends the loopback audio track.
      for (const t of stream.getVideoTracks()) {
        t.enabled = false;
        t.applyConstraints({ width: 16, height: 16, frameRate: 1 }).catch(() => {});
      }
      if (!this.running || !stream.getAudioTracks().length) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      this.ac = new AudioContext({ latencyHint: 'playback' });
      const src = this.ac.createMediaStreamSource(stream);
      this.analyser = this.ac.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.72;
      src.connect(this.analyser); // analysed only, never played back
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    } catch {
      this.analyser = null; // idle motion instead
    }
  }

  pause() { cancelAnimationFrame(this.raf); this.raf = 0; }

  stop() {
    this.running = false;
    this.pause();
    document.removeEventListener('visibilitychange', this.onVis);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ac) this.ac.close().catch(() => {});
    this.stream = this.ac = this.analyser = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  resize() {
    // a fifth of the resolution is plenty: it is blurred anyway, and stretching it softens it for free
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(48, Math.round(r.width / 5));
    this.canvas.height = Math.max(32, Math.round(r.height / 5));
  }

  read(t) {
    let bass, mid, high;
    let live = false;
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.bins);
      let sum = 0; for (let i = 1; i < 140; i++) sum += this.bins[i];
      // silence (paused, or the music plays on another output) → fall back to the calm idle motion
      if (sum / 139 / 255 > 0.012) { this.loudAt = t; live = true; }
      else live = this.loudAt && t - this.loudAt < 1.5;
    }
    if (live) {
      const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += this.bins[i]; return s / (b - a) / 255; };
      bass = avg(1, 7); mid = avg(7, 48); high = avg(48, 140);
      for (let i = 0; i < 48; i++) {
        const v = this.bins[2 + Math.floor(Math.pow(i / 48, 1.6) * 160)] / 255;
        this.spectrum[i] += (v - this.spectrum[i]) * 0.35;
      }
    } else {
      bass = 0.3 + 0.12 * Math.sin(t * 1.9) + 0.06 * Math.sin(t * 5.3);
      mid = 0.25 + 0.1 * Math.sin(t * 1.3 + 1);
      high = 0.15 + 0.05 * Math.sin(t * 3.1);
      for (let i = 0; i < 48; i++) this.spectrum[i] += (0.25 + 0.15 * Math.sin(t * 1.4 + i * 0.35) - this.spectrum[i]) * 0.08;
    }
    // fast attack, slow release: punchy but not jittery
    const ease = (k, v) => { const c = this.lv[k]; this.lv[k] = c + (v - c) * (v > c ? 0.5 : 0.08); };
    ease('bass', bass); ease('mid', mid); ease('high', high);
  }

  loop() {
    if (this.raf || !this.running) return;
    // capped at ~60 fps: on a 240 Hz screen there is no point drawing a blurred background 240×/s
    const frame = (now) => {
      this.raf = 0;
      if (!this.running) return;
      if (!this.last || now - this.last >= 15.5) { this.last = now; this.draw(now / 1000); }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  draw(t) {
    this.read(t);
    if (this.onFrame) this.onFrame(this.lv);
    const { ctx } = this;
    const w = this.canvas.width, h = this.canvas.height;
    const { bass, mid, high } = this.lv;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    // breathing colour blobs
    const blobs = [
      { x: 0.28 + 0.06 * Math.sin(t * 0.31), y: 0.42 + 0.08 * Math.cos(t * 0.27), r: 0.42 + bass * 0.32, c: 0, a: 0.5 + bass * 0.4 },
      { x: 0.72 + 0.07 * Math.cos(t * 0.23), y: 0.38 + 0.07 * Math.sin(t * 0.35), r: 0.36 + mid * 0.3, c: 1, a: 0.38 + mid * 0.35 },
      { x: 0.55 + 0.1 * Math.sin(t * 0.19 + 2), y: 0.78 + 0.05 * Math.sin(t * 0.41), r: 0.3 + high * 0.4, c: 2, a: 0.3 + high * 0.4 }
    ];
    for (const b of blobs) {
      const cx = b.x * w, cy = b.y * h, rad = b.r * Math.max(w, h);
      const [r, g, bl] = this.colors[b.c];
      const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grd.addColorStop(0, `rgba(${r},${g},${bl},${Math.min(0.85, b.a)})`);
      grd.addColorStop(1, `rgba(${r},${g},${bl},0)`);
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
    }

    // glowing ribbon from the spectrum
    const base = h * 0.7;
    for (let layer = 0; layer < 3; layer++) {
      const [r, g, bl] = this.colors[layer];
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const x = (i / 64) * w;
        const s = this.spectrum[Math.min(47, Math.floor((i / 64) * 47))];
        const y = base + Math.sin(i * 0.22 + t * (1.1 + layer * 0.4) + layer) * h * 0.04
          - s * h * (0.16 + layer * 0.05) * (0.6 + mid);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${r},${g},${bl},${0.35 + mid * 0.4 - layer * 0.08})`;
      ctx.lineWidth = Math.max(0.6, (3 + bass * 6 - layer) / 2.5);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
