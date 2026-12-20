// All game sound is synthesised with the Web Audio API at run time, so there are no audio files
// and no licensing questions. Nothing starts until the first tap, click or key press.
//
// Mix:  music bus (soundtrack, lib/game/music.js)  ─┐
//       effects bus ─ ui (menus) + game (fight)    ─┴─ master (mute) ─ limiter ─ speakers
// Music and Effects have their own volumes (Settings), remembered with the mute in localStorage.
// Pausing mutes the fight sounds and lowers the music; hiding the tab suspends everything.
//
// One event, one sound: a ring-out is the whistle-and-splash (the crowd is folded into it), a landed
// punch is the knock (no extra grunt or hurt buzz on the same hit). At most MAX_VOICES effects ring at
// once; when the mix is full, minor sounds are dropped first. A bomb's warning briefly dips the music
// so it is heard over the melody.
import { renderStem, TRACKS, LOOP_S } from './music';

const MUTE_KEY = 'blast-mute';
const VOL_KEY = 'blast-audio';
const MAX_VOICES = 6;
// Priority: higher survives a full mix.
const PRIO = { warn: 5, ringout: 5, punchHit: 4, throw: 4, ko: 4, blast: 4, hurt: 3, pickup: 3, win: 3, lose: 3, fight: 3, oof: 1, punchMiss: 1, respawn: 2, crowdCheer: 0, crowdOoh: 0, confirm: 2, success: 2, lastStand: 2 };
const LEN = { warn: 0.2, ringout: 0.9, punchHit: 0.12, throw: 0.2, ko: 0.5, blast: 0.6, hurt: 0.16, pickup: 0.25, oof: 0.3, punchMiss: 0.14, respawn: 0.3 };

class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.gamePaused = false;
    this.ambId = null;
    this.ambNodes = [];
    this.ambTimers = [];
    this.recent = {}; // name -> [times] for rate limiting
    this.listeners = new Set();
    this.musicVol = 0.7;
    this.sfxVol = 0.9;
    this.voices = []; // end times of effects still ringing
    this.stems = {}; // name -> AudioBuffer | Promise
    this.track = null; // wanted: { id, layer }
    this.playing = { bed: null, layer: null }; // { name, src, gain }
    this.duck = 1;
    if (typeof window !== 'undefined') {
      try {
        this.muted = localStorage.getItem(MUTE_KEY) === '1';
        const v = JSON.parse(localStorage.getItem(VOL_KEY) || 'null');
        if (v) { this.musicVol = clampV(v.music, 0.7); this.sfxVol = clampV(v.sfx, 0.9); }
      } catch { /* storage blocked */ }
    }
  }

  // Render the title music ahead of the first tap (an OfflineAudioContext needs no gesture), so it can
  // start the moment sound is allowed.
  prepare(name = 'title') {
    if (this.stems[name]) return this.stems[name];
    const p = renderStem(name).then((b) => { this.stems[name] = b; return b; }).catch(() => { this.stems[name] = null; return null; });
    this.stems[name] = p;
    return p;
  }

  // Called on the first user gesture (and harmlessly on every later one).
  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      // A gentle limiter: a knockout on top of the music stays satisfying without a jump in level.
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 6;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      this.master.connect(comp).connect(c.destination);
      this.out = comp;
      this.musicBus = c.createGain();
      this.musicBus.gain.value = this.musicLevel();
      this.musicBus.connect(this.master);
      this.sfx = c.createGain();
      this.sfx.gain.value = this.sfxVol;
      this.sfx.connect(this.master);
      this.ui = c.createGain();
      this.ui.connect(this.sfx);
      this.game = c.createGain();
      this.game.gain.value = this.gamePaused ? 0 : 1;
      this.game.connect(this.sfx);
      this.ambBus = c.createGain();
      this.ambBus.gain.value = 1;
      this.ambBus.connect(this.game);
      const len = c.sampleRate;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      if (this.wantAmb) this.ambience(this.wantAmb);
      if (this.track) this.music(this.track.id, { layer: this.track.layer, force: true });
    }
    if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {});
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
    for (const fn of this.listeners) fn(m);
  }

  saveVol() {
    try { localStorage.setItem(VOL_KEY, JSON.stringify({ music: this.musicVol, sfx: this.sfxVol })); } catch { /* ignore */ }
    for (const fn of this.listeners) fn(this.muted);
  }

  // Music sits under the effects: the slider is squared (an even feel), full = 0.8 of the effects' level.
  musicLevel() { return this.musicVol * this.musicVol * 0.8 * this.duck * (this.gamePaused ? 0.45 : 1); }

  setMusicVol(v) {
    this.musicVol = clampV(v, 0.7);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicLevel(), this.ctx.currentTime, 0.05);
    this.saveVol();
  }

  setSfxVol(v) {
    this.sfxVol = clampV(v, 0.9);
    if (this.sfx) this.sfx.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.03);
    this.saveVol();
  }

  // Pause menu: gameplay sounds and ambience go quiet, menu sounds still work, the music drops back.
  setGamePaused(p) {
    this.gamePaused = p;
    if (this.game) this.game.gain.setTargetAtTime(p ? 0 : 1, this.ctx.currentTime, 0.03);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicLevel(), this.ctx.currentTime, 0.2);
  }

  // ---------- music ----------
  // track: 'title' | 'yard' | 'rooftop' | 'volcano'. layer: the arena's fight layer on or off.
  // Changing the bed crossfades over 1.6 s, entering at the same point in the bar (all pieces share
  // tempo and length), so the groove carries across the cut.
  music(id, { layer = false, force = false } = {}) {
    const tr = TRACKS[id] || TRACKS.title;
    const want = { id, layer: !!layer };
    if (!force && this.track && this.track.id === want.id && this.track.layer === want.layer) return;
    this.track = want;
    this.prepare(tr.bed);
    if (tr.layer) this.prepare(tr.layer);
    if (!this.ctx) return;
    this.swapStem('bed', tr.bed, 1, 1.6);
    this.swapStem('layer', tr.layer && want.layer ? tr.layer : null, 0.85, want.layer ? 2.5 : 1.2);
  }

  setLayer(on) {
    if (this.track) this.music(this.track.id, { layer: on });
  }

  async swapStem(slot, name, level, fade) {
    const cur = this.playing[slot];
    if (cur?.name === name && !cur.fading) return;
    const c = this.ctx;
    if (cur) {
      cur.fading = true;
      cur.gain.gain.cancelScheduledValues(c.currentTime);
      cur.gain.gain.setTargetAtTime(0, c.currentTime, fade / 4);
      const old = cur;
      setTimeout(() => { try { old.src.stop(); } catch { /* stopped */ } old.gain.disconnect(); }, fade * 1000 + 400);
      this.playing[slot] = null;
    }
    if (!name) return;
    const token = {};
    this.playing[slot] = { name, token, pending: true, gain: c.createGain() };
    const buf = await this.prepare(name);
    const slotNow = this.playing[slot];
    if (!buf || !slotNow || slotNow.token !== token) return;
    if (this.clock0 == null) this.clock0 = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopEnd = LOOP_S;
    const g = slotNow.gain;
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.setTargetAtTime(level, c.currentTime, fade / 4);
    src.connect(g).connect(this.musicBus);
    const pos = (c.currentTime - this.clock0) % LOOP_S;
    src.start(c.currentTime, pos);
    Object.assign(slotNow, { src, pending: false });
  }

  // A brief dip in the music so a warning reads over the melody.
  duckFor(sec = 0.5) {
    if (!this.musicBus) return;
    const t = this.ctx.currentTime;
    this.duck = 0.45;
    this.musicBus.gain.setTargetAtTime(this.musicLevel(), t, 0.02);
    clearTimeout(this.duckT);
    this.duckT = setTimeout(() => {
      this.duck = 1;
      if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicLevel(), this.ctx.currentTime, 0.25);
    }, sec * 1000);
  }

  // Effects voice cap: returns false when the mix is full and this sound is less important.
  voice(name) {
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > now);
    const pr = PRIO[name] ?? 2;
    if (this.voices.length >= MAX_VOICES) {
      const low = this.voices.reduce((a, b) => (a.pr <= b.pr ? a : b));
      if (low.pr >= pr) return false;
      this.voices.splice(this.voices.indexOf(low), 1);
    }
    this.voices.push({ name, pr, end: now + (LEN[name] || 0.2) });
    return true;
  }

  // Seconds since a sound last played (for folding related sounds into one).
  since(name) {
    const l = this.recent[name];
    return l?.length ? this.ctx.currentTime - l[l.length - 1] : Infinity;
  }

  // Tab hidden / app backgrounded.
  setHidden(h) {
    if (!this.ctx) return;
    if (h) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  // Allow at most `max` plays of `name` within `win` seconds.
  allow(name, max, win) {
    const now = this.ctx.currentTime;
    const list = (this.recent[name] || []).filter((t) => now - t < win);
    if (list.length >= max) { this.recent[name] = list; return false; }
    list.push(now);
    this.recent[name] = list;
    return true;
  }

  // ---------- building blocks ----------
  tone(bus, { type = 'sine', f0, f1 = f0, t = 0, dur = 0.1, gain = 0.2, attack = 0.005 }) {
    const c = this.ctx;
    const at = c.currentTime + t;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(bus);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  hiss(bus, { t = 0, dur = 0.2, gain = 0.2, type = 'lowpass', f0 = 1500, f1 = f0, q = 0.8, attack = 0.004 }) {
    const c = this.ctx;
    const at = c.currentTime + t;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(fl).connect(g).connect(bus);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.05);
  }

  // A short cartoon vocal: a buzzy pitch slide shaped by two vowel formants (an "oof" or a yelp).
  vocal(bus, { f0, f1 = f0, t = 0, dur = 0.2, gain = 0.25, vowel = [620, 1050] }) {
    const c = this.ctx;
    const at = c.currentTime + t;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    for (const fq of vowel) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 4;
      bp.frequency.setValueAtTime(fq, at);
      bp.frequency.linearRampToValueAtTime(fq * 0.75, at + dur);
      o.connect(bp).connect(g);
    }
    g.connect(bus);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  // ---------- the sound list ----------
  play(name, opts = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    // Fold the extra sounds of one event into its main one. The engine reports the knock-back grunt
    // and the crowd before the hit or ring-out they belong to, so those wait for the end of the tick.
    const minor = name === 'oof' || name === 'hurt' || name === 'crowdCheer' || name === 'crowdOoh';
    if (minor && !opts.late) { queueMicrotask(() => this.play(name, { ...opts, late: true })); return; }
    if ((name === 'oof' || name === 'hurt') && Math.min(this.since('punchHit'), this.since('blast')) < 0.12) return;
    if ((name === 'crowdCheer' || name === 'crowdOoh') && this.since('ringout') < 0.6) return;
    if (name === 'flip') return; // the scoreboard is seen, not heard: the knockout already has its sound
    if (!this.voice(name)) return;
    if (name === 'warn') this.duckFor(0.55);
    const ui = this.ui;
    const g = this.game;
    switch (name) {
      case 'confirm': // menus: a soft wooden tick, not a beep
        if (!this.allow(name, 1, 0.08)) return;
        this.tone(ui, { type: 'sine', f0: 880, f1: 620, dur: 0.05, gain: 0.08 });
        this.hiss(ui, { type: 'bandpass', f0: 2400, q: 2, dur: 0.02, gain: 0.05 });
        break;
      case 'success':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(ui, { type: 'triangle', f0: f, t: i * 0.07, dur: 0.16, gain: 0.16 }));
        break;
      case 'punchHit': // landed: a short dry knock (tight body thud and a clipped click, no ring)
        if (!this.allow(name, 3, 0.1)) return;
        this.tone(g, { type: 'sine', f0: 210, f1: 70, dur: 0.07, gain: 0.55 });
        this.hiss(g, { type: 'bandpass', f0: 1800, f1: 900, q: 0.9, dur: 0.035, gain: 0.4, attack: 0.001 });
        this.tone(g, { type: 'square', f0: 95, dur: 0.025, gain: 0.12 });
        break;
      case 'punchMiss': // missed: light airy swish, no thump
        if (!this.allow(name, 2, 0.1)) return;
        this.hiss(g, { type: 'bandpass', f0: 700, f1: 2600, q: 1.4, dur: 0.13, gain: 0.12, attack: 0.03 });
        break;
      case 'throw': // release: rising swish and a fuse click
        if (!this.allow(name, 3, 0.12)) return;
        this.hiss(g, { type: 'bandpass', f0: 400, f1: 1600, q: 1.2, dur: 0.18, gain: 0.1, attack: 0.03 });
        this.tone(g, { type: 'square', f0: 1800, dur: 0.02, gain: 0.04 });
        break;
      case 'warn': // fuse almost done: bright double beep that cuts through ambience
        if (!this.allow(name, 2, 0.25)) return;
        this.tone(g, { type: 'square', f0: 1480, dur: 0.05, gain: 0.07 });
        this.tone(g, { type: 'square', f0: 1480, t: 0.09, dur: 0.05, gain: 0.07 });
        break;
      case 'blast': { // explosion; chains are limited so rapid action stays clear
        if (!this.allow(name, 2, 0.15)) return;
        const busy = (this.recent.blast || []).length > 1 ? 0.6 : 1;
        this.tone(g, { type: 'sine', f0: 110, f1: 32, dur: 0.55, gain: 0.7 * busy });
        this.hiss(g, { type: 'lowpass', f0: 3200, f1: 180, dur: 0.6, gain: 0.55 * busy, attack: 0.003 });
        break;
      }
      case 'pickup':
        [880, 1175, 1568].forEach((f, i) => this.tone(g, { type: 'triangle', f0: f, t: i * 0.05, dur: 0.12, gain: 0.14 }));
        break;
      case 'oof': { // a fighter knocked off their feet: each one has their own voice pitch
        if (!this.allow(name, 2, 0.15)) return;
        const base = { grunt: 115, bomber: 290, ninja: 250, boss: 90, dummy: 150 }[opts.type] || 200;
        const p = base * (1 + (Math.random() - 0.5) * 0.12);
        if (opts.big) this.vocal(g, { f0: p * 1.5, f1: p * 0.55, dur: 0.34, gain: 0.5, vowel: [750, 1200] }); // yelp
        else this.vocal(g, { f0: p * 1.15, f1: p * 0.7, dur: 0.18, gain: 0.42 }); // oof
        break;
      }
      case 'hurt': // the player took damage (not from a punch or blast, which have their own sound)
        if (!this.allow(name, 1, 0.12)) return;
        this.tone(g, { type: 'triangle', f0: 240, f1: 90, dur: 0.16, gain: 0.14 });
        break;
      case 'crowdCheer': { // an opponent rung out: the near stands roar, swelling then fading
        if (!this.allow(name, 1, 0.6)) return;
        this.hiss(g, { type: 'bandpass', f0: 900, f1: 1300, q: 0.7, dur: 1.1, gain: 0.22, attack: 0.12 });
        this.hiss(g, { type: 'bandpass', f0: 2200, f1: 1800, q: 1.5, t: 0.08, dur: 0.7, gain: 0.08, attack: 0.1 });
        break;
      }
      case 'crowdOoh': // you went over: a short falling groan from the stands
        if (!this.allow(name, 1, 0.6)) return;
        this.hiss(g, { type: 'bandpass', f0: 700, f1: 380, q: 2.2, dur: 0.75, gain: 0.16, attack: 0.08 });
        break;
      case 'lastStand': // the last opponent steps into the light: a low two-note horn
        this.tone(g, { type: 'sawtooth', f0: 98, dur: 0.35, gain: 0.12, attack: 0.04 });
        this.tone(g, { type: 'sawtooth', f0: 73, t: 0.36, dur: 0.6, gain: 0.12, attack: 0.04 });
        break;
      case 'flip': // mechanical scoreboard: three quick clacks
        if (!this.allow(name, 1, 0.3)) return;
        for (let i = 0; i < 3; i++) this.hiss(g, { type: 'highpass', f0: 2500, t: i * 0.05, dur: 0.025, gain: 0.18 });
        break;
      case 'ringout': { // one sound: a falling whistle, the stands swelling under it (cheer or groan)
        this.allow(name, 9, 1);
        this.tone(g, { type: 'sine', f0: 1100, f1: 160, dur: 0.7, gain: 0.16, attack: 0.02 });
        const mine = opts.player;
        this.hiss(g, { type: 'bandpass', f0: mine ? 700 : 900, f1: mine ? 380 : 1300, q: mine ? 2.2 : 0.7, t: 0.08, dur: 0.9, gain: mine ? 0.1 : 0.13, attack: 0.15 });
        break;
      }
      case 'ko': // a knockout: a warm thump and a bright two-note bell, no louder than a punch
        this.tone(g, { type: 'sine', f0: 150, f1: 60, dur: 0.18, gain: 0.4 });
        this.tone(g, { type: 'triangle', f0: 784, dur: 0.22, gain: 0.11, t: 0.04 });
        this.tone(g, { type: 'triangle', f0: 1175, dur: 0.38, gain: 0.1, t: 0.12 });
        break;
      case 'respawn':
        this.tone(g, { type: 'triangle', f0: 300, f1: 900, dur: 0.3, gain: 0.12 });
        break;
      case 'fight':
        [392, 523, 659].forEach((f) => this.tone(ui, { type: 'triangle', f0: f, dur: 0.45, gain: 0.1 }));
        break;
      case 'win':
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(ui, { type: 'triangle', f0: f, t: i * 0.11, dur: 0.2, gain: 0.16 }));
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => this.tone(ui, { type: 'triangle', f0: f, t: i * 0.16, dur: 0.26, gain: 0.12 }));
        break;
      default:
    }
  }

  // ---------- ambience ----------
  ambience(id) {
    this.wantAmb = id;
    if (!this.ctx) return;
    if (this.ambId === id) return;
    this.stopAmbience();
    if (!id) return;
    this.ambId = id;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const fl = c.createBiquadFilter();
    const g = c.createGain();
    const lfo = c.createOscillator();
    const lfoG = c.createGain();
    if (id === 'breeze') { // Training Yard: soft breeze, the odd bird
      fl.type = 'lowpass'; fl.frequency.value = 500; g.gain.value = 0.018;
      lfo.frequency.value = 0.12; lfoG.gain.value = 0.01; lfoG.connect(g.gain);
    } else if (id === 'wind') { // Rooftop: gusty high wind, faint city hum
      fl.type = 'bandpass'; fl.frequency.value = 420; fl.Q.value = 0.7; g.gain.value = 0.03;
      lfo.frequency.value = 0.18; lfoG.gain.value = 200; lfoG.connect(fl.frequency);
    } else { // Volcano: low lava rumble with bubbling pops
      fl.type = 'lowpass'; fl.frequency.value = 140; g.gain.value = 0.06;
      lfo.frequency.value = 0.3; lfoG.gain.value = 0.02; lfoG.connect(g.gain);
    }
    lfo.connect(lfoG);
    src.connect(fl).connect(g).connect(this.ambBus);
    src.start();
    lfo.start();
    this.ambNodes = [src, lfo, g];
    const extra = () => {
      if (this.ambId !== id) return;
      if (this.ctx.state === 'running' && !this.gamePaused) {
        if (id === 'breeze') {
          const f = 2600 + Math.random() * 900;
          this.tone(this.ambBus, { type: 'sine', f0: f, f1: f * 1.25, dur: 0.08, gain: 0.012 });
          this.tone(this.ambBus, { type: 'sine', f0: f * 1.1, f1: f * 1.3, t: 0.12, dur: 0.07, gain: 0.01 });
        } else if (id === 'wind') {
          this.tone(this.ambBus, { type: 'sine', f0: 60, dur: 1.4, gain: 0.012, attack: 0.4 });
        } else {
          this.tone(this.ambBus, { type: 'sine', f0: 240 + Math.random() * 120, f1: 70, dur: 0.12, gain: 0.03 });
        }
      }
      const gap = id === 'lava' ? 600 + Math.random() * 1500 : 3500 + Math.random() * 5000;
      this.ambTimers.push(setTimeout(extra, gap));
    };
    this.ambTimers.push(setTimeout(extra, 1200));
  }

  stopAmbience() {
    this.ambId = null;
    for (const t of this.ambTimers) clearTimeout(t);
    this.ambTimers = [];
    const [src, lfo, g] = this.ambNodes;
    if (g && this.ctx) {
      g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      setTimeout(() => { try { src.stop(); lfo.stop(); } catch { /* already stopped */ } }, 600);
    }
    this.ambNodes = [];
  }
}

export const audio = new GameAudio();

function clampV(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : d;
}
