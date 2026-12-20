// Co-op play: the host's engine is the only authority. It runs the bots, hits, pickups, lives, score and
// the round. The guest sends its stick and button presses; the host sends snapshots of the fight about
// 15 times a second. The guest draws other fighters a little in the past, between two snapshots, and
// moves its own fighter at once from its own input (corrected toward the host's position).
//
// Everything a guest must match carries a stable id from the host (fighters, bombs, crates, effects,
// sound events, AI log lines), so a snapshot that arrives twice, or a press sent three times, counts once.
import { BLAST_R } from './config';

const r0 = (v) => Math.round(v);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const SNAP_HZ = 15;

// ---------- host side ----------

// The guest's controller as the host's engine sees it: same shape as the InputManager.
export class RemoteInput {
  constructor() {
    this.mv = { x: 0, y: 0 };
    this.seq = -1;
    this.seen = new Set(); // press ids already applied (a resent press is applied once)
    this.queue = [];
    this.lastRecv = 0;
    this.echo = 0;
  }

  receive(msg, now = performance.now()) {
    this.lastRecv = now;
    this.echo = msg.t;
    if (msg.s > this.seq) {
      this.seq = msg.s;
      this.mv = { x: clamp(+msg.mx || 0, -1, 1), y: clamp(+msg.my || 0, -1, 1) };
    }
    for (const p of msg.pr || []) {
      if (this.seen.has(p.id)) continue;
      this.seen.add(p.id);
      if (p.a === 'punch' || p.a === 'bomb') this.queue.push(p.a);
    }
    if (this.seen.size > 400) this.seen = new Set([...this.seen].slice(-200));
  }

  // A guest that has gone quiet stops walking instead of running on with its last stick position.
  move() {
    return performance.now() - this.lastRecv > 600 ? { x: 0, y: 0 } : this.mv;
  }

  take(action) {
    const i = this.queue.indexOf(action);
    if (i < 0) return false;
    this.queue.splice(i, 1);
    return true;
  }

  clearPresses() {
    this.queue.length = 0;
  }
}

// AI Lab co-op demo: a scripted teammate (P2) that keeps the barrier between itself and Rusty and
// punches him if he arrives. The same encounter every time, so a judge can run it alone.
export class CoverPartner {
  constructor() {
    this.e = null;
    this.f = null;
    this.side = 1;
    this.cd = 0;
    this.pressQ = [];
    this.last = 0;
  }

  bind(e, f) { this.e = e; this.f = f; }

  move() {
    const e = this.e;
    const p = this.f;
    if (!e || !p || p.dead) return { x: 0, y: 0 };
    const bar = e.obstacles.find((o) => o.kind === 'hurdle');
    if (!bar) return { x: 0, y: 0 };
    const now = e.elapsed;
    const dt = Math.max(0, now - this.last);
    this.last = now;
    this.cd -= dt;
    const r = e.fighters.find((f) => f.type === 'grunt' && !f.dead && !f.falling);
    const hy = bar.y + bar.h / 2 + 45;
    const ex = bar.w / 2 - 60;
    if (r) {
      if (r.y > bar.y - 10 && Math.abs(r.x - p.x) < 140) this.side = r.x < p.x ? 1 : -1;
      else if (r.y <= bar.y) this.side = r.x < 0 ? 1 : -1;
      if (Math.hypot(r.x - p.x, r.y - p.y) < p.r + r.r + 28 && this.cd <= 0) { this.pressQ.push('punch'); this.cd = 0.45; }
    }
    const dx = this.side * ex - p.x;
    const dy = hy - p.y;
    const d = Math.hypot(dx, dy);
    return d < 10 ? { x: 0, y: 0 } : { x: (dx / d) * 0.9, y: (dy / d) * 0.9 };
  }

  take(a) {
    const i = this.pressQ.indexOf(a);
    if (i < 0) return false;
    this.pressQ.splice(i, 1);
    return true;
  }

  clearPresses() { this.pressQ.length = 0; }
}

// Test pilot (dev only, ?autopilot=rush): runs at Pinky and punches when in reach, so a two-browser
// test can play the "P1 rushes Pinky" side without a person at the keys.
export class RushPilot {
  constructor() { this.e = null; this.f = null; this.cd = 0; this.pressQ = []; this.last = 0; }
  bind(e, f) { this.e = e; this.f = f; }
  move() {
    const e = this.e;
    const p = this.f;
    if (!e || !p || p.dead) return { x: 0, y: 0 };
    const now = e.anim;
    this.cd -= Math.max(0, now - this.last);
    this.last = now;
    // A crate close by comes first (tests that both players see the same pickup).
    const c = e.crates.map((k) => ({ k, d: Math.hypot(k.x - p.x, k.y - p.y) })).filter((q) => q.d < 320).sort((a, b) => a.d - b.d)[0];
    if (c) return { x: (c.k.x - p.x) / (c.d || 1), y: (c.k.y - p.y) / (c.d || 1) };
    const t = e.fighters.find((f) => f.type === 'bomber' && !f.dead && !f.falling) || e.fighters.find((f) => f.team === 'bot' && !f.dead && !f.falling);
    if (!t) return { x: 0, y: 0 };
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < p.r + t.r + 30 && this.cd <= 0) { this.pressQ.push('punch'); this.cd = 0.45; }
    return { x: dx / d, y: dy / d };
  }
  take(a) { const i = this.pressQ.indexOf(a); if (i < 0) return false; this.pressQ.splice(i, 1); return true; }
  clearPresses() { this.pressQ.length = 0; }
}

// Sound events, recorded with ids so a guest plays each once.
export function recordEvents(e) {
  e.netEvents = [];
  const emit = e.emit.bind(e);
  e.emit = (name, data) => {
    e.netEvents.push({ i: ++e.vid, n: name, d: data ? { ...data, player: undefined } : null, at: e.anim });
    if (e.netEvents.length > 80) e.netEvents.splice(0, e.netEvents.length - 80);
    emit(name, data);
  };
}

const fid = (f) => f?.id ?? null;

export function makeSnapshot(e, { seq, echo = 0, hold = null }) {
  const now = e.anim;
  // at: the host's wall clock (for timing playback); an: the host's game clock (for animation times).
  return {
    n: seq, at: Math.round(performance.now()) / 1000, an: r2(now), echo, hold,
    el: r2(e.elapsed), time: r2(e.time), score: e.score, lives: e.lives, kos: e.kos, intro: r2(e.intro), over: e.over,
    shake: r1(e.shake), board: e.board, crowd: e.crowd, ls: e.lastStand ? { f: fid(e.lastStand.f), t: r2(e.lastStand.t) } : null,
    F: e.fighters.map((f) => ({
      i: f.id, x: r1(f.x), y: r1(f.y), vx: r0(f.vx), vy: r0(f.vy), kx: r0(f.kx), ky: r0(f.ky),
      fx: r2(f.face.x), fy: r2(f.face.y), mx: r2(f.move.x), my: r2(f.move.y), hp: r1(f.hp), d: f.dead ? 1 : 0, fa: r2(f.falling),
      w: r2(f.windK || 0), wm: f.windMode || null, ht: f.hitT ?? null, lk: f.lastHitKind || null, tt: f.throwT ?? null,
      pt: f.plantT ?? null, st: f.spawnT ?? null, fl: f.flop ? [f.flop.t, r2(f.flop.amp), r2(f.flop.dir.x), r2(f.flop.dir.y)] : null,
      rc: f.recoil ? [r2(f.recoil.x), r2(f.recoil.y)] : null, ln: r2(f.lean || 0), fr: r2(f.frozen), sh: r0(f.shield), iv: r2(f.inv),
      tg: f.tag ? [f.tag.text, f.tag.color, f.tag.t] : null, out: f.out ? 1 : 0, rt: r2(f.respawnTimer || 0),
      tri: r1(f.tripleT || 0), sk: f.sticky || 0, ic: f.ice || 0, tgt: fid(f.ai?.target),
      pl: f.ai?.plan ? { k: f.ai.plan.kind, g: [r0(f.ai.plan.goal.x), r0(f.ai.plan.goal.y)], p: (f.ai.path || []).slice(0, 5).map((q) => [r0(q.x), r0(q.y)]) } : null,
    })),
    B: e.bombs.filter((b) => !b.done).map((b) => ({ i: b.id, x: r1(b.x), y: r1(b.y), z: r1(b.z), vx: r0(b.vx), vy: r0(b.vy), fu: r2(b.fuse), ty: b.type, o: fid(b.owner), bn: r2(b.born), sk: fid(b.stuck) })),
    C: e.crates.map((c) => ({ i: c.id, x: r0(c.x), y: r0(c.y), ty: c.type, t: r2(c.t) })),
    X: e.explosions.map((x) => ({ i: x.id, x: r0(x.x), y: r0(x.y), R: x.R, ty: x.type, t: r2(x.t) })),
    EX: e.exits.map((x) => ({ i: x.id, f: fid(x.f), x: r0(x.x), y: r0(x.y), dir: { x: r2(x.dir.x), y: r2(x.dir.y) }, t: r2(x.t), name: x.name, byName: x.byName, byColor: x.byColor, player: x.player, color: x.color, tx: r0(x.tx), ty: r0(x.ty) })),
    T: e.texts.map((t) => ({ i: t.id, x: r0(t.x), y: r0(t.y), t: t.t, c: t.color, l: r2(t.life) })),
    IM: e.impacts.map((m) => ({ i: m.id, x: r0(m.x), y: r0(m.y), t: r2(m.t), big: m.big, dir: { x: r2(m.dir.x), y: r2(m.dir.y) } })),
    KN: e.knocks.map((k) => ({ i: k.id, f: fid(k.f), dir: { x: r2(k.dir.x), y: r2(k.dir.y) }, t: r2(k.t), c: k.color })),
    SW: e.swings.map((s) => ({ i: s.id, f: fid(s.f), t: r2(s.t), h: r2(s.hold), m: !!s.miss })),
    GH: e.ghosts.map((g) => ({ i: g.id, kind: g.kind, v: g.variant || null, x: r0(g.x), y: r0(g.y), r: g.r, face: { x: r2(g.face.x), y: r2(g.face.y) }, dir: { x: r2(g.dir.x), y: r2(g.dir.y) }, t: r2(g.t), color: g.color })),
    EV: (e.netEvents || []).filter((v) => now - v.at < 1.2),
    AI: e.aiLog.slice(-8),
  };
}

// ---------- guest side ----------
// Mixed into the engine: with e.mirror set, update() calls mirrorUpdate() instead of simulating.
export const MirrorMixin = {
  initMirror() {
    this.net = { buf: [], offset: null, jitter: 0.02, delay: 0.12, localT: 0, rtt: 0.12, done: new Set(), lastRecvAt: 0, presses: [], pseq: 0, sseq: 0, lastAuthHit: null };
    this.byId = new Map(this.fighters.map((f) => [f.id, f]));
  },

  // A snapshot from the host. Older-than-newest ones are dropped; the buffer keeps about a second.
  receiveSnapshot(s, now = performance.now() / 1000) {
    const n = this.net;
    const last = n.buf[n.buf.length - 1];
    if (last && s.n <= last.n) return;
    n.lastRecvAt = now;
    const sample = s.at - n.localT;
    if (n.offset == null) n.offset = sample;
    else {
      const dev = sample - n.offset;
      n.jitter += (Math.abs(dev) - n.jitter) * 0.1;
      // Follow the host's clock; never jump backwards by more than the jitter allows.
      n.offset += dev * (dev > 0 ? 0.05 : 0.2);
    }
    n.delay = clamp(1.6 / SNAP_HZ + 2.5 * n.jitter, 0.1, 0.45);
    if (s.echo) n.rtt += (clamp(now - s.echo / 1000, 0, 2) - n.rtt) * 0.2;
    n.buf.push(s);
    while (n.buf.length > 2 && n.buf[1].at < s.at - 1.2) n.buf.shift();
  },

  mirrorUpdate(dt) {
    const n = this.net;
    n.localT += dt;
    if (!n.buf.length) { this.updateEffects(dt); return; }
    const rt = n.localT + n.offset - n.delay;
    const buf = n.buf;
    let i0 = 0;
    while (i0 + 1 < buf.length && buf[i0 + 1].at <= rt) i0++;
    const s0 = buf[i0];
    const s1 = buf[i0 + 1] || null;
    const k = s1 ? clamp((rt - s0.at) / Math.max(0.001, s1.at - s0.at), 0, 1) : 0;
    const ext = s1 ? 0 : clamp(rt - s0.at, 0, 0.25); // starved: extrapolate briefly from velocity
    // Animation times (hits, throws, spawns) are on the host's game clock: follow it between snapshots.
    this.anim = s1 ? lerp(s0.an, s1.an, k) : s0.an + ext;
    this.netLate = performance.now() / 1000 - n.lastRecvAt > 0.6;
    this.netSlow = n.rtt > 0.25 ? Math.round(n.rtt * 1000) : 0;
    // Effects, sounds and AI lines from every snapshot that has come due, once each.
    for (let i = 0; i <= i0; i++) if (!buf[i].applied) { this.applyOnce(buf[i], rt); buf[i].applied = true; }
    const latest = buf[buf.length - 1];
    // Fighters other than mine: between the two snapshots around the render time.
    const m1 = s1 ? new Map(s1.F.map((q) => [q.i, q])) : null;
    for (const a of s0.F) {
      const f = this.byId.get(a.i);
      if (!f || f === this.me) continue;
      const b = m1?.get(a.i);
      f.x = b ? lerp(a.x, b.x, k) : a.x + (a.vx + a.kx) * ext;
      f.y = b ? lerp(a.y, b.y, k) : a.y + (a.vy + a.ky) * ext;
      this.adoptFighter(f, a);
    }
    // Mine: moved here from my own input, then eased toward the host's latest word.
    const auth = latest.F.find((q) => q.i === this.me.id);
    if (auth) this.predictMe(dt, auth);
    // Bombs between snapshots, by id.
    const b1 = s1 ? new Map(s1.B.map((q) => [q.i, q])) : null;
    const keep = new Map(this.bombs.map((b) => [b.id, b]));
    this.bombs = s0.B.map((a) => {
      const b = keep.get(a.i) || { id: a.i, done: false, born: a.bn };
      const c = b1?.get(a.i);
      b.x = c ? lerp(a.x, c.x, k) : a.x + a.vx * ext;
      b.y = c ? lerp(a.y, c.y, k) : a.y + a.vy * ext;
      b.z = c ? lerp(a.z, c.z, k) : a.z;
      b.vx = a.vx; b.vy = a.vy; b.fuse = c ? lerp(a.fu, c.fu, k) : a.fu - ext; b.type = a.ty;
      b.owner = this.byId.get(a.o) || null; b.stuck = this.byId.get(a.sk) || null;
      return b;
    });
    const ck = new Map(this.crates.map((c) => [c.id, c]));
    this.crates = latest.C.map((c) => Object.assign(ck.get(c.i) || { id: c.i }, { x: c.x, y: c.y, type: c.ty, t: c.t }));
    Object.assign(this, { time: s0.time, elapsed: s0.el, score: latest.score, lives: latest.lives, kos: latest.kos, intro: s0.intro, board: s0.board, crowd: s0.crowd });
    this.hold = latest.hold || null;
    this.lastStand = s0.ls ? { f: this.byId.get(s0.ls.f), t: s0.ls.t } : null;
    this.shake = Math.max(this.shake, s0.shake || 0);
    this.reveal = Math.min(1, this.reveal + dt / 0.8);
    this.updateEffects(dt);
  },

  adoptFighter(f, a) {
    Object.assign(f, {
      vx: a.vx, vy: a.vy, kx: a.kx, ky: a.ky, hp: a.hp, dead: !!a.d, falling: a.fa, windK: a.w, windMode: a.wm,
      hitT: a.ht, lastHitKind: a.lk, throwT: a.tt, plantT: a.pt, spawnT: a.st, lean: a.ln, frozen: a.fr, shield: a.sh, inv: a.iv,
      out: !!a.out, respawnTimer: a.rt, tripleT: a.tri, sticky: a.sk, ice: a.ic,
    });
    f.face = { x: a.fx, y: a.fy };
    f.move = { x: a.mx, y: a.my };
    f.flop = a.fl ? { t: a.fl[0], amp: a.fl[1], dir: { x: a.fl[2], y: a.fl[3] } } : null;
    f.recoil = a.rc ? { x: a.rc[0], y: a.rc[1] } : f.recoil;
    f.tag = a.tg ? { text: a.tg[0], color: a.tg[1], t: a.tg[2] } : null;
    if (f.ai) {
      f.ai.target = this.byId.get(a.tgt) || null;
      f.ai.plan = a.pl ? { kind: a.pl.k, goal: { x: a.pl.g[0], y: a.pl.g[1] } } : null;
      f.ai.path = a.pl ? a.pl.p.map(([x, y]) => ({ x, y })) : null;
    }
  },

  // Client-side prediction for my fighter: the same acceleration and collision as the host, so the
  // stick feels immediate. Knockback, falls and knockouts are the host's call and are taken as they come.
  predictMe(dt, auth) {
    const p = this.me;
    const n = this.net;
    const inp = this.input;
    const wasHit = auth.ht !== n.lastAuthHit;
    n.lastAuthHit = auth.ht;
    const hostOwns = auth.d || auth.fa > 0 || auth.fr > 0 || auth.out;
    // Fields only the host knows.
    const keep = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, kx: p.kx, ky: p.ky, face: p.face, move: p.move, throwT: p.throwT };
    this.adoptFighter(p, auth);
    if (hostOwns || wasHit || p.spawnT == null || this.spawnK(p) < 1) {
      p.x = auth.x; p.y = auth.y; // knocked, falling, frozen, respawning: show exactly what the host says
      return;
    }
    Object.assign(p, keep);
    const m = inp && !this.hold ? inp.move() : { x: 0, y: 0 };
    p.move = m;
    if (Math.hypot(m.x, m.y) > 0.2) p.face = { x: m.x / Math.hypot(m.x, m.y), y: m.y / Math.hypot(m.x, m.y) };
    for (const a of ['punch', 'bomb']) {
      if (!inp?.take(a)) continue;
      const id = `${this.coop.me}-${++n.pseq}`;
      n.presses.push({ id, a, at: performance.now() });
      // Show my own swing or throw at once; the host decides what it hits.
      if (a === 'punch' && !(p.punchCd > 0)) { this.swings.push({ id: `local-${id}`, f: p, t: 0, hold: 0, miss: true, local: true }); p.punchCd = 0.42; }
      if (a === 'bomb') p.throwT = this.anim;
    }
    p.punchCd = (p.punchCd || 0) - dt;
    const acc = 1 - Math.exp(-12 * dt);
    p.vx += (m.x * p.speed - p.vx) * acc;
    p.vy += (m.y * p.speed - p.vy) * acc;
    const kd = Math.exp(-3.2 * dt);
    p.kx *= kd;
    p.ky *= kd;
    const sx = (p.vx + p.kx) * dt;
    const sy = (p.vy + p.ky) * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(sx, sy) / 4));
    for (let i = 0; i < steps; i++) { p.x += sx / steps; p.y += sy / steps; this.collideObstacles(p); }
    // Toward where the host will have me by now (its latest position plus the trip back).
    const lead = clamp(n.rtt, 0, 0.5);
    const tx = auth.x + auth.vx * lead;
    const ty = auth.y + auth.vy * lead;
    const ex = tx - p.x;
    const ey = ty - p.y;
    if (Math.hypot(ex, ey) > 150) { p.x = tx; p.y = ty; } else {
      const c = 1 - Math.exp(-4 * dt);
      p.x += ex * c;
      p.y += ey * c;
    }
    this.collideObstacles(p);
  },

  // Round over: take every event still waiting in the buffer, so nothing the host decided is left unplayed.
  flushNet() {
    const n = this.net;
    for (const s of n.buf) if (!s.applied) { this.applyOnce(s, s.at); s.applied = true; }
  },

  // The guest's input message: stick position plus every press of the last second (the host applies
  // each press id once, so resending them is safe on a lossy connection).
  inputMessage() {
    const n = this.net;
    const nowMs = performance.now();
    n.presses = n.presses.filter((q) => nowMs - q.at < 1000);
    const m = this.input?.move?.() || { x: 0, y: 0 };
    return { s: ++n.sseq, t: Math.round(nowMs), mx: r2(this.hold ? 0 : m.x), my: r2(this.hold ? 0 : m.y), pr: n.presses.map(({ id, a }) => ({ id, a })) };
  },

  // Effects, sound events and AI log lines: each id once, aged to the render time.
  applyOnce(s, rt) {
    const n = this.net;
    const age = Math.max(0, Math.min(0.5, rt - s.at));
    const fresh = (i) => { const key = `v${i}`; if (n.done.has(key)) return false; n.done.add(key); return true; };
    for (const x of s.X) if (fresh(x.i)) this.explosions.push({ id: x.i, x: x.x, y: x.y, R: x.R, type: x.ty, t: x.t + age });
    for (const x of s.EX) if (fresh(x.i)) this.exits.push({ ...x, f: this.byId.get(x.f), t: x.t + age });
    for (const t of s.T) if (fresh(t.i)) this.texts.push({ id: t.i, x: t.x, y: t.y, t: t.t, color: t.c, life: t.l - age });
    for (const m of s.IM) if (fresh(m.i)) this.impacts.push({ ...m, t: m.t + age });
    for (const k of s.KN) if (fresh(k.i)) { const f = this.byId.get(k.f); if (f) this.knocks.push({ id: k.i, f, dir: k.dir, t: k.t + age, color: k.c }); }
    for (const w of s.SW) {
      if (!fresh(w.i)) continue;
      const f = this.byId.get(w.f);
      if (!f) continue;
      // My own punch already showed locally; take only whether it landed.
      const mine = f === this.me && this.swings.find((q) => q.local && q.f === f);
      if (mine) { mine.miss = w.m; continue; }
      this.swings.push({ id: w.i, f, t: w.t, hold: w.h, miss: w.m });
    }
    for (const g of s.GH) if (fresh(g.i)) this.ghosts.push({ ...g, variant: g.v, t: g.t + age });
    for (const v of s.EV) {
      if (!fresh(v.i)) continue;
      if (v.n === 'pickup' || v.n === 'ringout' || v.n === 'ko') (this.netSeen ||= []).push([v.i, `${v.n}:${v.d?.fid}`]); // dev agreement check
      const d = v.d ? { ...v.d, player: v.d.fid != null && v.d.fid === this.me.id } : { player: false };
      if (v.n === 'hurt' || v.n === 'oof') { if (v.n === 'hurt') continue; }
      this.onEvent?.(v.n, d);
      // Cosmetic sparks for blasts and ring-outs (the host's particles are not sent).
      if (v.n === 'blast' && v.d) for (let i = 0; i < 16; i++) { const a = Math.random() * Math.PI * 2; const sp = 80 + Math.random() * 340; this.addParticle({ x: v.d.x, y: v.d.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.3 + Math.random() * 0.4, color: ['#ffd166', '#ff6b35', '#ef476f'][i % 3], size: 3 + Math.random() * 4 }); }
      if (v.n === 'blast' && !this.reduced) this.shake = Math.max(this.shake, 12 * Math.max(0, 1 - Math.hypot(v.d.x - this.me.x, v.d.y - this.me.y) / (BLAST_R * 6)));
    }
    for (const a of s.AI) {
      if (n.done.has(`ai${a.n}`)) continue;
      n.done.add(`ai${a.n}`);
      this.aiLog.push(a);
      this.onAI?.(a);
    }
    if (n.done.size > 3000) n.done = new Set([...n.done].slice(-1500));
    // The host's "hurt" sound for me is replaced by a local one when my health drops.
    const me = s.F.find((q) => q.i === this.me.id);
    if (me && n.lastHp != null && me.hp < n.lastHp - 0.5) this.onEvent?.('hurt');
    if (me) n.lastHp = me.hp;
  },
};
