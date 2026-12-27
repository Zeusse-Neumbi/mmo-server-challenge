// Small WebAudio synth for the Bureau's cues. No assets, no network, starts
// only after an accepted user gesture. Ambient is a filtered-noise sea bed.

const CUES = {
  tick: ['sine', 1200, 0.03, 0.025],
  tick2: ['sine', 1500, 0.035, 0.03],
  bell: ['bell', 440, 0.9, 0.16],
  cast: ['noise', 0, 0.24, 0.12, 1800],
  nibble: ['triangle', 720, 0.05, 0.04],
  bite: ['sine', 670, 0.16, 0.13, 980],
  hook: ['triangle', 180, 0.13, 0.16, 110],
  land: ['chime', 0, 0.4, 0.11],
  slip: ['triangle', 220, 0.09, 0.14, 150],
  lock: ['triangle', 130, 0.16, 0.15, 90],
  win: ['chime', 0, 0.55, 0.12],
  lose: ['triangle', 210, 0.22, 0.09, 150],
  tag: ['stamp', 0, 0.26, 0.2],
  tagReady: ['chime2', 0, 0.28, 0.09],
  crate: ['chime', 0, 0.6, 0.1],
  error: ['triangle', 150, 0.14, 0.12, 120],
  soft: ['sine', 880, 0.03, 0.018],
  phase: ['bell', 520, 0.5, 0.11],
};

const HAPTICS = {
  bite: [20, 40, 20], turn: [25, 50, 50, 50, 25], hook: [30], tag: [45], slip: [20, 30, 20],
  win: [25, 40, 25], error: [60, 40, 60], tick: [15], tick2: [20], land: [15, 25, 15], phase: [30, 50, 30],
};

const HUSH_CUES = new Set(['lock', 'tick', 'tick2', 'bell']);

export function createSound() {
  let ctx = null, master = null, sfxGain = null, ambGain = null, ambSrc = null, unlocked = false, hush = false;
  let sfxLevel = 0, ambLevel = 0;
  let prefs = { sound: true, ambient: true, haptics: true, captions: true };

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0;
      sfxGain.connect(master);
      startAmbient();
      return true;
    } catch (e) { ctx = null; return false; }
  }

  function startAmbient() {
    try {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      let seed = 1234567;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const white = seed / 2147483648 - 1;
        last = last * 0.985 + white * 0.015;
        data[i] = last * 2.2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 480; lp.Q.value = 0.4;
      ambGain = ctx.createGain(); ambGain.gain.value = 0;
      src.connect(lp); lp.connect(ambGain); ambGain.connect(master);
      src.start(); ambSrc = src;
    } catch (e) { ambGain = null; }
  }

  function ramp(param, from, to, now, dur) {
    if (!param) return to;
    if (param.cancelScheduledValues) param.cancelScheduledValues(now); if (param.setValueAtTime) param.setValueAtTime(from, now);
    param.linearRampToValueAtTime(to, now + dur); return to;
  }

  function apply() {
    if (!ctx) return;
    const now = ctx.currentTime, sfxTarget = unlocked && prefs.sound ? 0.85 : 0, ambTarget = unlocked && prefs.ambient && !hush ? 0.11 : 0;
    sfxLevel = ramp(sfxGain && sfxGain.gain, sfxLevel, sfxTarget, now, 0.12);
    if (ambGain) ambLevel = ramp(ambGain.gain, ambLevel, ambTarget, now, hush ? 0.12 : 0.3);
  }

  function env(gain, t0, attack, dur, peak) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.connect(sfxGain);
    return g;
  }

  function tone(type, f0, dur, peak, f1, delay = 0) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type === 'triangle' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f0, t0);
    if (f1) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const g = env(null, t0, Math.min(0.025, dur * 0.25), dur, peak);
    osc.connect(g); osc.start(t0); osc.stop(t0 + dur + 0.03);
  }

  function noise(dur, peak, cutoff, delay = 0) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let s = 987654321;
    for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; const w = s / 2147483648 - 1; d[i] = w * Math.pow(1 - i / len, 2.2); }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff || 1600;
    const g = env(null, t0, 0.02, dur, peak);
    src.connect(lp); lp.connect(g); src.start(t0);
  }

  function bell(delay = 0) {
    if (!ctx) return;
    for (let i = 0; i < 2; i++) {
      const d = delay + i * 0.26;
      tone('sine', 392, 0.75, 0.15, 388, d);
      tone('sine', 587, 0.55, 0.06, 584, d);
      tone('sine', 1170, 0.28, 0.03, 1166, d);
    }
  }
  function chime(up = true, delay = 0) {
    const notes = up ? [523.25, 659.25] : [659.25, 523.25];
    notes.forEach((f, i) => tone('sine', f, 0.34, 0.1, f, delay + i * 0.11));
  }
  function stamp(delay = 0) {
    tone('triangle', 120, 0.18, 0.22, 62, delay);
    noise(0.09, 0.18, 900, delay);
    tone('sine', 880, 0.12, 0.04, 880, delay + 0.02);
  }

  function play(name) {
    if (!prefs.sound) return;
    if (hush && !HUSH_CUES.has(name)) return;
    if (!ctx || !unlocked) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      const c = CUES[name];
      if (!c) return;
      switch (c[0]) {
        case 'sine': tone('sine', c[1], c[2], c[3], c[4]); break;
        case 'triangle': tone('triangle', c[1], c[2], c[3], c[4]); break;
        case 'noise': noise(c[2], c[3], c[4]); break;
        case 'bell': bell(); break;
        case 'chime': chime(true); break;
        case 'chime2': chime(true); break;
        case 'stamp': stamp(); break;
        default: break;
      }
    } catch (e) { /* audio must never break play */ }
  }

  function unlock() {
    if (!ensure()) return;
    unlocked = true;
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* noop */ }
    apply();
  }
  function setPrefs(p) { prefs = { ...prefs, ...p }; apply(); }
  function setHush(on) { const next = !!on; if (hush === next) return; hush = next; apply(); }
  function setCaptions(on) { prefs.captions = !!on; }
  function suspend() { if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (e) { /* noop */ } } }
  function resume() { if (ctx && unlocked) { try { ctx.resume(); } catch (e) { /* noop */ } } }
  function haptic(name) {
    if (!prefs.haptics || typeof navigator === 'undefined' || !navigator.vibrate) return;
    const pat = HAPTICS[name]; if (!pat) return;
    try { navigator.vibrate(pat); } catch (e) { /* noop */ }
  }
  return { unlock, setPrefs, setHush, setCaptions, suspend, resume, play, haptic, get unlocked() { return unlocked; } };
}
