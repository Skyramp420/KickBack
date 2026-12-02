// Interface sounds, synthesized with Web Audio (no files): soft, short, console-like.
let ctx = null;
let enabled = true;
let idleTimer = null;

// The audio device is only held open while a sound plays: an always-running AudioContext keeps
// a stream open on the output, which some drivers (and mixers like Sonar) don't like.
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
  if (ctx.state === 'suspended') ctx.resume();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (ctx && ctx.state === 'running') ctx.suspend(); }, 2500);
  return ctx;
}

document.addEventListener('visibilitychange', () => { if (document.hidden && ctx && ctx.state === 'running') ctx.suspend(); });

function tone({ freq = 880, to = null, dur = 0.06, type = 'sine', gain = 0.05, delay = 0 }) {
  const a = ac();
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise({ dur = 0.6, gain = 0.06, from = 400, to = 4000, delay = 0 }) {
  const a = ac();
  const t = a.currentTime + delay;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const S = {
  setEnabled(v) { enabled = !!v; },
  move() { if (enabled) tone({ freq: 1320, dur: 0.035, gain: 0.025, type: 'triangle' }); },
  select() {
    if (!enabled) return;
    tone({ freq: 880, dur: 0.07, gain: 0.04 });
    tone({ freq: 1320, dur: 0.09, gain: 0.035, delay: 0.05 });
  },
  back() { if (enabled) tone({ freq: 660, to: 440, dur: 0.09, gain: 0.035 }); },
  toggle() { if (enabled) tone({ freq: 1040, dur: 0.05, gain: 0.03, type: 'triangle' }); },
  error() {
    if (!enabled) return;
    tone({ freq: 300, dur: 0.12, gain: 0.04, type: 'square' });
    tone({ freq: 240, dur: 0.16, gain: 0.04, type: 'square', delay: 0.1 });
  },
  launch() {
    if (!enabled) return;
    noise({ dur: 1.1, gain: 0.05, from: 300, to: 5000 });
    tone({ freq: 220, to: 880, dur: 0.9, gain: 0.03, type: 'sine' });
    tone({ freq: 1760, dur: 0.5, gain: 0.025, delay: 0.85 });
  },
  wake() { if (enabled) tone({ freq: 660, to: 990, dur: 0.18, gain: 0.03 }); },
  open() { if (enabled) noise({ dur: 0.35, gain: 0.035, from: 800, to: 3000 }); },
  boot() {
    if (!enabled) return;
    noise({ dur: 1.4, gain: 0.03, from: 200, to: 2400 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, dur: 1.2 - i * 0.15, gain: 0.022, delay: 0.25 + i * 0.09 }));
  },
  notify() {
    if (!enabled) return;
    tone({ freq: 1174.66, dur: 0.12, gain: 0.03 });
    tone({ freq: 1567.98, dur: 0.18, gain: 0.03, delay: 0.09 });
  },
  type() { if (enabled) tone({ freq: 1800, dur: 0.02, gain: 0.018, type: 'triangle' }); },
  close() { if (enabled) noise({ dur: 0.3, gain: 0.03, from: 3000, to: 700 }); }
};

export default S;
