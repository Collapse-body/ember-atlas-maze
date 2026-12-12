// All sound is synthesised with WebAudio — no audio files, no network.
// A soft plucked-note scale gives the lantern garden its voice.
let ctx = null;
let muted = false;

export function ensureAudio() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function toggleMute() {
  muted = !muted;
  return muted;
}
export function isMuted() { return muted; }

function tone(freq, { at = 0, dur = 0.25, type = 'sine', gain = 0.12, slide = 0 } = {}) {
  if (muted || !ensureAudio()) return;
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];

export const sfx = {
  step() { tone(180 + Math.random() * 40, { dur: 0.07, type: 'triangle', gain: 0.025 }); },
  bump() { tone(110, { dur: 0.1, type: 'triangle', gain: 0.05, slide: -40 }); },
  seed(n) {
    tone(SCALE[2 + n] || 880, { dur: 0.5, gain: 0.14 });
    tone((SCALE[2 + n] || 880) * 2, { at: 0.06, dur: 0.4, gain: 0.05 });
  },
  unlock() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.55, gain: 0.12 })); },
  hurt() { tone(220, { dur: 0.35, type: 'sawtooth', gain: 0.06, slide: -140 }); },
  locked() { tone(196, { dur: 0.18, type: 'square', gain: 0.04 }); tone(185, { at: 0.12, dur: 0.22, type: 'square', gain: 0.04 }); },
  level() { [392, 523.25, 659.25].forEach((f, i) => tone(f, { at: i * 0.1, dur: 0.5, gain: 0.11 })); },
  win() { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, { at: i * 0.13, dur: 0.8, gain: 0.13 })); },
  lose() { [392, 349.23, 311.13, 261.63].forEach((f, i) => tone(f, { at: i * 0.16, dur: 0.6, type: 'triangle', gain: 0.1 })); },
  click() { tone(740, { dur: 0.08, type: 'triangle', gain: 0.05 }); },
};
