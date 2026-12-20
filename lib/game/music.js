// BLAST ARENA's soundtrack, composed in code and rendered in the browser with an OfflineAudioContext.
// Nothing is downloaded and nothing is sampled: every note below is written here, so the music is
// original to this game and needs no licence.
//
// All pieces share one tempo (90 BPM, swung eighths) and one length (16 bars = 42.7 s), so a level
// change can crossfade at the same point in the bar. They also share a four-note motif (a falling
// 3-2-1-5 figure: F#-E-D-A on the title), so the levels sound like one game.
//
//   title    warm electric piano, soft round bass, brushes, quiet water against the dock
//   yard     the title bed, plus a light percussion layer that fades in when the fight begins
//   rooftop  a spacious night arrangement: slow pad, sparse piano through a long echo, the motif on a bell
//   volcano  the same motif in a darker key over a deeper pulse; the fight adds low toms
//
// Each stem is rendered a few seconds longer than the loop and the overhang (reverb and ringing notes)
// is folded back onto the start, so the loop point has no gap and no click.

export const BPM = 90;
export const BEAT = 60 / BPM;
export const BARS = 16;
export const LOOP_S = BARS * 4 * BEAT; // 42.67 s
const TAIL = 4;
const RATE = 24000;
const SWING = 0.6; // the "and" lands 60% through the beat

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Beat position (in beats from the loop start, eighths swung) to seconds.
const at = (bar, beat) => {
  const whole = Math.floor(beat);
  const frac = beat - whole;
  const sw = frac === 0.5 ? SWING : frac;
  return (bar * 4 + whole + sw) * BEAT;
};

// ---------- instruments ----------
function noiseBuffer(c, seed = 7) {
  const R = rng(seed);
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1;
  return b;
}

function reverb(c, seconds = 2.4, seed = 3) {
  const R = rng(seed);
  const len = Math.floor(c.sampleRate * seconds);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (R() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  const cv = c.createConvolver();
  cv.buffer = b;
  return cv;
}

// Electric piano: two slightly detuned FM tines (a soft bark that mellows), plus a faint bell partial.
function ep(c, out, t, m, dur, vel = 0.7, pan = 0) {
  const f = mtof(m);
  const g = c.createGain();
  const p = c.createStereoPanner();
  p.pan.value = pan;
  g.connect(p).connect(out);
  const peak = 0.11 * vel;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.008);
  g.gain.setTargetAtTime(peak * 0.3, t + 0.01, 0.55);
  g.gain.setTargetAtTime(0, t + dur, 0.2);
  const end = t + dur + 1.3;
  for (const det of [-5, 5]) {
    const car = c.createOscillator();
    car.frequency.value = f;
    car.detune.value = det;
    const mod = c.createOscillator();
    mod.frequency.value = f;
    const mg = c.createGain();
    mg.gain.setValueAtTime(f * (0.6 + vel * 0.9), t);
    mg.gain.setTargetAtTime(f * 0.12, t, 0.13);
    mod.connect(mg).connect(car.frequency);
    const cg = c.createGain();
    cg.gain.value = 0.5;
    car.connect(cg).connect(g);
    car.start(t); mod.start(t); car.stop(end); mod.stop(end);
  }
  const tine = c.createOscillator();
  tine.frequency.value = f * 4;
  const tg = c.createGain();
  tg.gain.setValueAtTime(0.012 * vel, t);
  tg.gain.setTargetAtTime(0, t, 0.06);
  tine.connect(tg).connect(p);
  tine.start(t); tine.stop(t + 0.5);
}

// Round bass: triangle (its upper harmonics keep the line audible on small speakers) under a sine.
function bass(c, out, t, m, dur, vel = 0.8) {
  const f = mtof(m);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.2 * vel, t + 0.015);
  g.gain.setTargetAtTime(0.12 * vel, t + 0.02, 0.3);
  g.gain.setTargetAtTime(0, t + dur, 0.07);
  lp.connect(g).connect(out);
  for (const [type, k] of [['triangle', 0.8], ['sine', 0.7]]) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = k;
    o.connect(og).connect(lp);
    o.start(t); o.stop(t + dur + 0.5);
  }
}

// A plucked low synth for the volcano's pulse: a filter that snaps shut on each note.
function pluck(c, out, t, m, dur, vel = 0.8) {
  const o = c.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = mtof(m);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 3;
  lp.frequency.setValueAtTime(1300, t);
  lp.frequency.setTargetAtTime(180, t, 0.07);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.16 * vel, t + 0.005);
  g.gain.setTargetAtTime(0, t + 0.02, dur * 0.5);
  o.connect(lp).connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.4);
}

// Slow pad: two detuned saws through a low filter, swelling in and out over a bar.
function pad(c, out, t, notes, dur, vel = 0.5) {
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 750;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.03 * vel, t + dur * 0.45);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
  lp.connect(g).connect(out);
  for (const m of notes) for (const det of [-9, 8]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = mtof(m);
    o.detune.value = det;
    o.connect(lp);
    o.start(t); o.stop(t + dur + 0.7);
  }
}

// Bell for the rooftop motif: a sine with an inharmonic shimmer partial.
function bell(c, out, t, m, dur, vel = 0.6) {
  const f = mtof(m);
  for (const [k, a, d] of [[1, 0.09, 1.1], [2.76, 0.025, 0.35], [5.4, 0.008, 0.15]]) {
    const o = c.createOscillator();
    o.frequency.value = f * k;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(a * vel, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.01, d);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + d * 5);
  }
}

function hit(c, out, noise, t, { type = 'bandpass', f = 3500, q = 0.8, a = 0.004, d = 0.08, gain = 0.05, pan = 0 }) {
  const s = c.createBufferSource();
  s.buffer = noise;
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.frequency.value = f;
  fl.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + a);
  g.gain.setTargetAtTime(0, t + a, d);
  const p = c.createStereoPanner();
  p.pan.value = pan;
  s.connect(fl).connect(g).connect(p).connect(out);
  s.start(t, (t * 7.3) % 1.5);
  s.stop(t + a + d * 6);
}

function kick(c, out, t, vel = 0.6, low = 52) {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(low * 2.2, t);
  o.frequency.exponentialRampToValueAtTime(low, t + 0.09);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.32 * vel, t + 0.004);
  g.gain.setTargetAtTime(0, t + 0.01, 0.12);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.7);
}

function tom(c, out, t, m, vel = 0.6) {
  const o = c.createOscillator();
  const f = mtof(m);
  o.frequency.setValueAtTime(f * 1.5, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.22 * vel, t + 0.004);
  g.gain.setTargetAtTime(0, t + 0.01, 0.18);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 1);
}

// ---------- shared material ----------
// The motif: a falling 3-2-1-5, dotted-eighth / sixteenth / quarter / half.
// Notes are given per key (3-2-1-5 of that key), the rhythm is shared.
const RHYTHM = [[0, 0.75], [0.75, 0.25], [1, 1], [2, 1.75]];
const M = { title: [78, 76, 74, 69], titleHigh: [81, 79, 78, 74], rooftop: [74, 73, 71, 66], volcano: [65, 64, 62, 57], volcanoHigh: [77, 76, 74, 69] };
function motif(play, bar, notes, { stretch = 1, vel = 0.75, from = 0 } = {}) {
  RHYTHM.forEach(([b, d], i) => play(at(bar, from + b * stretch), notes[i], d * stretch * BEAT, vel));
}

const KEYS = {
  // [bass, voicing] per bar of the four-bar cycle
  title: [[50, [54, 57, 61, 64]], [47, [57, 61, 62, 66]], [43, [54, 57, 59, 62]], [45, [55, 59, 62, 66]]],
  rooftop: [[47, [57, 61, 62, 66]], [43, [54, 57, 59, 61]], [40, [55, 59, 62, 66]], [42, [52, 57, 59, 61]]],
  volcano: [[38, [53, 57, 60, 64]], [46, [53, 57, 62, 65]], [43, [53, 58, 62, 69]], [45, [55, 60, 62, 64]]],
};

// ---------- pieces ----------
const PIECES = {
  title(c, bus) {
    const { mix, room, noise, R } = bus;
    const epBus = c.createGain();
    // Gentle tremolo at 4.5 Hz: exactly 192 cycles per loop, so it lines up at the seam.
    const trem = c.createOscillator();
    trem.frequency.value = 192 / LOOP_S;
    const tg = c.createGain();
    tg.gain.value = 0.12;
    trem.connect(tg).connect(epBus.gain);
    trem.start(0);
    const warm = c.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 2600;
    epBus.connect(warm).connect(mix);
    warm.connect(room);
    for (let bar = 0; bar < BARS; bar++) {
      const [b, v] = KEYS.title[bar % 4];
      const sec = Math.floor(bar / 4);
      const hum = () => (R() - 0.5) * 0.012;
      // Comping: long chord on 1 (rolled a touch), lighter answers later in the bar from the second phrase on.
      v.forEach((m, i) => ep(c, epBus, at(bar, 0) + i * 0.012 + hum(), m, BEAT * 1.8, 0.55 + R() * 0.1, -0.3 + i * 0.2));
      if (sec >= 1 && bar % 2 === 1) v.slice(1).forEach((m) => ep(c, epBus, at(bar, 2.5) + hum(), m, BEAT * 0.45, 0.4, 0.15));
      if (sec === 2) v.slice(2).forEach((m) => ep(c, epBus, at(bar, 3.5) + hum(), m + 12, BEAT * 0.4, 0.32, 0.3));
      // Bass: root on 1, a pickup to the next root.
      bass(c, mix, at(bar, 0), b, BEAT * 1.6);
      if (bar % 2 === 0) bass(c, mix, at(bar, 2.5), b + 7, BEAT * 0.5, 0.55);
      else bass(c, mix, at(bar, 3.5), KEYS.title[(bar + 1) % 4][0] + 2, BEAT * 0.4, 0.5);
      // Brushes: a swish on 2 and 4, soft sweeps on the eighths, a felt kick on 1.
      for (const beat of [1, 3]) hit(c, mix, noise, at(bar, beat), { f: 2600, q: 0.6, a: 0.03, d: 0.11, gain: 0.05, pan: 0.2 });
      for (let e = 0; e < 8; e++) hit(c, mix, noise, at(bar, e / 2), { type: 'highpass', f: 5000, a: 0.02, d: 0.05, gain: e % 2 ? 0.012 : 0.018, pan: -0.25 });
      kick(c, mix, at(bar, 0), 0.45);
    }
    // The motif, with space between the phrases: bars 4, 8 and 12, answered once in bar 10.
    const lead = (t, m, d, vel) => ep(c, epBus, t, m, d, vel, 0.1);
    motif(lead, 4, M.title);
    motif(lead, 8, M.title, { vel: 0.7 });
    for (const [b, m, d] of [[0, 71, 0.5], [0.5, 74, 0.5], [1, 76, 1], [2.5, 78, 1.25]]) lead(at(10, b), m, d * BEAT, 0.6);
    motif(lead, 12, M.titleHigh, { vel: 0.65 }); // higher the last time, then the bed breathes
    // Water against the dock: slow swells of filtered noise and the odd lap.
    const w = c.createBufferSource();
    w.buffer = noise;
    w.loop = true;
    const wl = c.createBiquadFilter();
    wl.type = 'lowpass';
    wl.frequency.value = 420;
    const wg = c.createGain();
    const swell = new Float32Array(256);
    for (let i = 0; i < 256; i++) swell[i] = 0.035 + 0.03 * (0.5 - 0.5 * Math.cos((i / 255) * Math.PI * 2 * 8));
    wg.gain.setValueCurveAtTime(swell, 0, LOOP_S);
    w.connect(wl).connect(wg).connect(mix);
    w.start(0);
    w.stop(LOOP_S + TAIL);
    for (let i = 0; i < 22; i++) {
      const t = R() * LOOP_S;
      hit(c, mix, noise, t, { f: 520 + R() * 380, q: 2.2, a: 0.06, d: 0.09, gain: 0.03 + R() * 0.02, pan: R() - 0.5 });
    }
  },

  // Fight layer for the Training Yard: shaker sixteenths, a rim click on 2 and 4, kick pushes.
  yardPerc(c, bus) {
    const { mix, noise } = bus;
    for (let bar = 0; bar < BARS; bar++) {
      for (let s = 0; s < 16; s++) {
        const beat = s / 4;
        const t = (bar * 4 + beat + (s % 2 ? 0.04 : 0)) * BEAT;
        hit(c, mix, noise, t, { type: 'highpass', f: 6500, a: 0.008, d: 0.03, gain: s % 4 === 2 ? 0.05 : 0.028 });
      }
      for (const beat of [1, 3]) hit(c, mix, noise, at(bar, beat), { f: 1800, q: 3, a: 0.002, d: 0.025, gain: 0.08 });
      for (const beat of [0, 1.5, 2]) kick(c, mix, at(bar, beat), beat === 0 ? 0.7 : 0.45);
    }
  },

  rooftop(c, bus) {
    const { mix, room, noise, R } = bus;
    // A long dotted-eighth echo, panned left and right, for the sparse piano.
    const echo = c.createDelay(2);
    echo.delayTime.value = BEAT * 0.75;
    const fb = c.createGain();
    fb.gain.value = 0.38;
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1800;
    echo.connect(tone).connect(fb).connect(echo);
    const wide = c.createStereoPanner();
    wide.pan.value = 0.6;
    tone.connect(wide).connect(room);
    const epBus = c.createGain();
    epBus.gain.value = 0.9;
    epBus.connect(mix);
    epBus.connect(echo);
    epBus.connect(room);
    for (let bar = 0; bar < BARS; bar++) {
      const [b, v] = KEYS.rooftop[bar % 4];
      pad(c, mix, at(bar, 0), v, BEAT * 4, 0.7);
      if (bar % 2 === 0) v.forEach((m, i) => ep(c, epBus, at(bar, 0) + i * 0.03, m, BEAT * 2.5, 0.42, -0.4 + i * 0.25));
      else ep(c, epBus, at(bar, 2.5), v[3] + 12, BEAT, 0.3, 0.4);
      bass(c, mix, at(bar, 0), b, BEAT * 3.6, 0.7);
      hit(c, mix, noise, at(bar, 2), { f: 1500, q: 2.5, a: 0.002, d: 0.03, gain: 0.04, pan: -0.3 });
      hit(c, mix, noise, at(bar, 1) + 0.02, { f: 3000, q: 0.5, a: 0.12, d: 0.25, gain: 0.018, pan: 0.3 });
    }
    // The motif, half time, on a bell high over the city.
    const lead = (t, m, d, vel) => bell(c, room, t, m, d, vel);
    const lead2 = (t, m, d, vel) => bell(c, mix, t, m, d, vel * 0.8);
    for (const bar of [2, 6, 10]) { motif(lead, bar, M.rooftop, { stretch: 2 }); motif(lead2, bar, M.rooftop, { stretch: 2 }); }
    for (let i = 0; i < 6; i++) bell(c, room, R() * LOOP_S, 86 + Math.floor(R() * 3) * 2, 1, 0.12);
  },

  rooftopPerc(c, bus) {
    const { mix, noise } = bus;
    for (let bar = 0; bar < BARS; bar++) {
      for (let e = 0; e < 8; e++) hit(c, mix, noise, at(bar, e / 2), { type: 'highpass', f: 7000, a: 0.006, d: 0.035, gain: e % 2 ? 0.02 : 0.035, pan: 0.3 });
      hit(c, mix, noise, at(bar, 3), { f: 1700, q: 3, a: 0.002, d: 0.03, gain: 0.07 });
      kick(c, mix, at(bar, 0), 0.6);
      if (bar % 2) kick(c, mix, at(bar, 2.5), 0.4);
    }
  },

  volcano(c, bus) {
    const { mix, room, noise, R } = bus;
    const epBus = c.createGain();
    const dark = c.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 1700;
    epBus.connect(dark).connect(mix);
    dark.connect(room);
    for (let bar = 0; bar < BARS; bar++) {
      const [b, v] = KEYS.volcano[bar % 4];
      // The pulse: an eighth-note ostinato on the root, octave on the off-beats of 2 and 4.
      for (let e = 0; e < 8; e++) {
        const m = (e === 3 || e === 7 ? b + 12 : b) - 12 + (b < 40 ? 12 : 0);
        pluck(c, mix, at(bar, e / 2), m, BEAT * 0.45, e % 2 ? 0.55 : 0.8);
      }
      v.forEach((m, i) => ep(c, epBus, at(bar, 0) + i * 0.015, m, BEAT * 3, 0.5, -0.3 + i * 0.2));
      bass(c, mix, at(bar, 0), b, BEAT * 3.8, 0.6);
      kick(c, mix, at(bar, 0), 0.6, 46);
      kick(c, mix, at(bar, 2), 0.45, 46);
      hit(c, mix, noise, at(bar, 3), { f: 900, q: 1.2, a: 0.004, d: 0.06, gain: 0.05 });
    }
    const lead = (t, m, d, vel) => ep(c, epBus, t, m, d, vel, 0);
    motif(lead, 4, M.volcano);
    motif(lead, 8, M.volcano, { vel: 0.7 });
    motif(lead, 12, M.volcanoHigh, { vel: 0.7 });
    // Deep rumble under it all.
    const rum = c.createBufferSource();
    rum.buffer = noise;
    rum.loop = true;
    const rl = c.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 110;
    const rg = c.createGain();
    rg.gain.value = 0.06;
    rum.connect(rl).connect(rg).connect(mix);
    rum.start(0);
    rum.stop(LOOP_S + TAIL);
    void R;
  },

  volcanoPerc(c, bus) {
    const { mix, noise } = bus;
    for (let bar = 0; bar < BARS; bar++) {
      for (const [beat, m] of [[1.5, 45], [2.5, 41], [3.5, 38]]) tom(c, mix, at(bar, beat), m, beat === 3.5 ? 0.8 : 0.6);
      kick(c, mix, at(bar, 1), 0.5, 44);
      kick(c, mix, at(bar, 3), 0.5, 44);
      for (let e = 0; e < 8; e++) hit(c, mix, noise, at(bar, e / 2), { type: 'highpass', f: 5500, a: 0.004, d: 0.03, gain: 0.02 });
    }
  },
};

export const STEMS = Object.keys(PIECES);

// Render one stem to an AudioBuffer of exactly LOOP_S seconds (stereo, 24 kHz), its tail folded onto
// the start, and matched in loudness (RMS) so no arena's piece is louder than another; peaks are kept
// below -1 dBFS.
export async function renderStem(name, rmsTarget = 0.1) {
  const OAC = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
  if (!OAC || !PIECES[name]) return null;
  const len = Math.ceil((LOOP_S + TAIL) * RATE);
  const c = new OAC(2, len, RATE);
  const mix = c.createGain();
  mix.connect(c.destination);
  const room = reverb(c, name === 'rooftop' ? 3.2 : 2.2, name.length);
  const roomG = c.createGain();
  roomG.gain.value = name === 'rooftop' ? 0.5 : 0.28;
  room.connect(roomG).connect(mix);
  PIECES[name](c, { mix, room, noise: noiseBuffer(c, name.length * 13), R: rng(name.length * 977) });
  const out = await c.startRendering();
  const L = Math.round(LOOP_S * RATE);
  const buf = new AudioBuffer({ numberOfChannels: 2, length: L, sampleRate: RATE });
  let peak = 0;
  let sq = 0;
  const chans = [0, 1].map((ch) => {
    const src = out.getChannelData(ch);
    const d = new Float32Array(L);
    d.set(src.subarray(0, L));
    for (let i = L; i < src.length; i++) d[i - L] += src[i]; // fold the overhang onto the start
    for (let i = 0; i < L; i++) { peak = Math.max(peak, Math.abs(d[i])); sq += d[i] * d[i]; }
    return d;
  });
  const rms = Math.sqrt(sq / (2 * L));
  const k = rms > 0 ? Math.min(rmsTarget / rms, 0.89 / peak) : 1;
  chans.forEach((d, ch) => { for (let i = 0; i < L; i++) d[i] *= k; buf.copyToChannel(d, ch); });
  return buf;
}

// Which stems play where: a bed per arena and a layer that joins when the fight begins.
export const TRACKS = {
  title: { bed: 'title', layer: null },
  yard: { bed: 'title', layer: 'yardPerc' },
  rooftop: { bed: 'rooftop', layer: 'rooftopPerc' },
  volcano: { bed: 'volcano', layer: 'volcanoPerc' },
};
