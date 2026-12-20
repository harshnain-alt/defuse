// Bot tactics: how each opponent reads the player and picks an action.
//
// Every bot sees the player through a short reaction delay (a history of past positions), never the
// player's input. It keeps small counters of what it has actually observed (rushes, retreats behind
// cover, throws blocked by cover) and turns them into a few scored choices:
//   Grunt (Rusty, Bolt): close the distance. After repeated retreats behind the same object, sometimes take the open flank.
//   Bomber (Pinky, Sparky, Fuse): hold throwing range. After repeated rushes, sometimes make space or duck behind cover.
//     When cover blocks her throw, look for a clear angle.
//   Ninja and Boss: their original roles, with the same paths, line of sight and wind-ups.
// Attacks are committed: the bot plants and winds up for `settings.windup` seconds (the director tunes this),
// then the punch or throw happens even if you've moved. Each meaningful choice is written to engine.aiLog
// with the counts that caused it.
import { BLAST_R } from './config';
import { firstBlocker, findPath, pathLength, insideAny, clearPath } from './obstacles';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (x, y) => {
  const l = Math.hypot(x, y);
  return l > 0.0001 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
};

export const SEE_DELAY = 0.15; // seconds between something happening and a bot reacting to it
const RUSH_WINDOW = 12;
const RETREAT_WINDOW = 20;
const GRAVITY = 1100;
const FUSE = 2.0;
const solid = () => true;
const coverOnly = (o) => o.cover;

export const TacticsMixin = {
  // ---------- perception ----------
  recordHistory() {
    for (const p of this.players) {
      p.hist.push({ t: this.elapsed, x: p.x, y: p.y, vx: p.vx, vy: p.vy, ok: !p.dead && p.falling === 0 && !p.out, p });
      while (p.hist.length > 2 && p.hist[1].t < this.elapsed - 1.2) p.hist.shift();
    }
  },

  // Where player p was SEE_DELAY seconds ago (bots never read anyone's current input).
  seen(p = this.player, delay = SEE_DELAY) {
    const want = this.elapsed - delay;
    let s = p.hist[0];
    for (const h of p.hist) { if (h.t <= want) s = h; else break; }
    return s || { x: p.x, y: p.y, vx: 0, vy: 0, ok: false, p };
  },

  // Co-op: each bot picks the player it is fighting, the nearest one it can see, and keeps them
  // unless the other comes clearly closer. Solo: always the player.
  pickTarget(f) {
    if (this.players.length === 1) return this.player;
    const cur = f.ai.target;
    let best = null;
    let bd = Infinity;
    for (const p of this.players) {
      const s = this.seen(p);
      if (!s.ok) continue;
      const d = dist(f, s) * (p === cur ? 0.75 : 1);
      if (d < bd) { bd = d; best = p; }
    }
    return best || cur || this.player;
  },

  aiNote(f, kind, text, data = {}) {
    const e = { t: Math.round(this.elapsed * 10) / 10, bot: f?.name || null, type: f?.type || null, kind, text, data };
    this.aiLog.push(e);
    if (this.aiLog.length > 240) this.aiLog.shift();
    this.onAI?.(e);
    return e;
  },

  // Counts what each bot actually observed this frame. Role decides what a bot pays attention to.
  observe(f) {
    for (const p of this.players) this.observeOne(f, p);
  },

  observeOne(f, p) {
    const ai = f.ai;
    const o = ai.obsBy[p.id] || (ai.obsBy[p.id] = { samples: [], lastRush: -99, blockedBy: null });
    const s = this.seen(p);
    if (!s.ok || f.falling > 0 || this.spawnK(f) < 1) { o.samples.length = 0; o.blockedBy = null; return; }
    if (this.elapsed - (o.lastSample ?? -1) < 0.1) return;
    o.lastSample = this.elapsed;
    const d = dist(f, s);
    o.samples.push({ t: this.elapsed, d });
    while (o.samples.length && o.samples[0].t < this.elapsed - 0.6) o.samples.shift();
    const old = o.samples[0];
    const closing = old && this.elapsed - old.t > 0.35 ? (old.d - d) / (this.elapsed - old.t) : 0;
    // A rush is the player's own movement toward this bot (not the bot walking toward the player).
    const toward = d > 1 ? (s.vx * (f.x - s.x) + s.vy * (f.y - s.y)) / d : 0;
    o.towardRun = toward > 150 ? (o.towardRun || 0) + 1 : 0;

    if (f.type === 'bomber' && d < 320 && o.towardRun >= 4 && closing > 100 && this.elapsed - o.lastRush > 1.4) {
      o.lastRush = this.elapsed;
      ai.rushes.push({ t: this.elapsed, pid: p.id });
      p.facts.rushes++;
      const n = ai.rushes.filter((r) => r.pid === p.id && this.elapsed - r.t < RUSH_WINDOW).length;
      this.aiNote(f, 'saw', `${this.who(p, true)} rushed ${f.name} (running at her ${Math.round(toward)} units/s), rush ${n} in ${RUSH_WINDOW} s.`, { rushes: n, closing: Math.round(closing), ...this.pidOf(p) });
    }
    if (f.type === 'grunt' && this.obstacles.length) {
      const b = firstBlocker(f, s, this.obstacles, { only: solid });
      const away = d > 1 ? ((s.x - f.x) * s.vx + (s.y - f.y) * s.vy) / d : 0;
      if (b && o.blockedBy !== b.id && away > 40) {
        ai.retreats.push({ t: this.elapsed, id: b.id, pid: p.id });
        p.facts.retreats++;
        const n = ai.retreats.filter((r) => r.id === b.id && r.pid === p.id && this.elapsed - r.t < RETREAT_WINDOW).length;
        this.aiNote(f, 'saw', `${this.who(p, true)} retreated behind ${b.label} from ${f.name}, ${n} time${n === 1 ? '' : 's'} in ${RETREAT_WINDOW} s.`, { retreats: n, obstacle: b.id, ...this.pidOf(p) });
      }
      o.blockedBy = b ? b.id : null;
    }
  },

  // ---------- each frame ----------
  botAI(f, dt) {
    const ai = f.ai;
    this.observe(f);
    if (f.falling > 0) return;
    if (ai.wind) { this.tickWind(f, dt); return; }
    f.windK += (0 - f.windK) * (1 - Math.exp(-12 * dt));
    if (f.windK < 0.02) f.windMode = null;
    ai.think -= dt;
    if (ai.think <= 0) {
      ai.think = this.settings.reaction * this.rnd(0.7, 1.3) * (f.type === 'ninja' ? 0.7 : 1);
      this.think(f);
      if (ai.wind) return;
    }
    this.steer(f);
  },

  // Follow the current path; edges pull a bot back toward the middle.
  steer(f) {
    const ai = f.ai;
    let mv = ai.move;
    if (ai.path?.length) {
      while (ai.path.length > 1 && dist(f, ai.path[0]) < 22) ai.path.shift();
      const wp = ai.path[0];
      const d = dist(f, wp);
      mv = d < 10 ? { x: 0, y: 0 } : norm(wp.x - f.x, wp.y - f.y);
      if (ai.slow) mv = { x: mv.x * ai.slow, y: mv.y * ai.slow };
    }
    const ed = this.edgeDist(f.x, f.y);
    if (ed < 110 && !(ai.plan && ai.plan.edgeOk)) {
      const toC = norm(-f.x, -f.y);
      const w = ((110 - ed) / 110) * 2;
      mv = { x: mv.x + toC.x * w, y: mv.y + toC.y * w };
    }
    const l = Math.hypot(mv.x, mv.y);
    f.move = l > 1 ? { x: mv.x / l, y: mv.y / l } : mv;
    if (l > 0.2) f.face = norm(mv.x, mv.y);
  },

  goTo(f, goal, slow = 0) {
    const path = findPath(this.nav, f, goal, { r: Math.min(f.r, 30) });
    f.ai.path = path || [{ x: goal.x, y: goal.y }];
    f.ai.slow = slow;
  },

  moveDir(f, v) {
    f.ai.path = null;
    f.ai.move = v;
  },

  // ---------- decisions ----------
  think(f) {
    const ai = f.ai;
    const p = this.pickTarget(f);
    ai.target = p;
    const s = this.seen(p);
    const targetOk = s.ok && !p.dead && p.falling === 0;
    ai.slow = 0;

    // 1. A visible hazard: a bomb near the end of its fuse that would reach this bot (cover counts).
    let danger = null;
    let dd = Infinity;
    for (const b of this.bombs) {
      if (b.done || b.stuck === f) continue;
      const bx = b.x + b.vx * 0.25;
      const by = b.y + b.vy * 0.25;
      const d = Math.hypot(f.x - bx, f.y - by);
      if (d < BLAST_R + 50 && b.fuse < 1.7 && d < dd && !firstBlocker({ x: bx, y: by }, f, this.obstacles, { only: coverOnly })) { danger = { x: bx, y: by }; dd = d; }
    }
    if (danger && this.rng() < f.dodge) {
      const away = norm(f.x - danger.x, f.y - danger.y);
      const toC = norm(-f.x, -f.y);
      this.moveDir(f, norm(away.x + toC.x * 0.6, away.y + toC.y * 0.6));
      return;
    }

    // 2. A committed plan (make space, new angle, flank) runs until it arrives or times out.
    if (ai.plan) {
      const pl = ai.plan;
      if (dist(f, pl.goal) < 28 || this.elapsed > pl.until) {
        ai.plan = null;
        if ((pl.kind === 'angle' || pl.kind === 'space') && targetOk) {
          // Arrived at the new spot: plant the feet and turn square to the target before throwing.
          f.plantT = this.anim;
          const d = Math.hypot(s.x - f.x, s.y - f.y) || 1;
          f.face = { x: (s.x - f.x) / d, y: (s.y - f.y) / d };
          f.vx *= 0.3; f.vy *= 0.3;
        }
        if (pl.after === 'throw' && targetOk && this.tryThrow(f, s, { quiet: true })) return;
      } else {
        this.goTo(f, pl.goal);
        return;
      }
    }

    // 3. Loot a crate that is closer than the player.
    const pd = targetOk ? dist(f, s) : Infinity;
    let crate = null;
    let cd = Infinity;
    for (const c of this.crates) {
      const d = dist(f, c);
      if (d < cd) { cd = d; crate = c; }
    }
    if (crate && cd < 240 && cd < pd * 0.8) { this.goTo(f, crate); return; }

    if (!targetOk) { this.goTo(f, { x: 0, y: 0 }); return; }
    if (f.type === 'grunt') this.brawler(f, s, pd);
    else if (f.type === 'bomber') this.thrower(f, s, pd);
    else this.original(f, s, pd);
  },

  canPunch(f, s, pd) {
    return pd < f.r + (s.p || this.player).r + 28 && f.punchCd <= 0 && !firstBlocker(f, s, this.obstacles, { only: solid });
  },

  // Rusty: close the distance. Repeated retreats behind the same object → sometimes the open flank.
  brawler(f, s, pd) {
    const ai = f.ai;
    if (this.canPunch(f, s, pd)) { this.startWind(f, 'punch', s); return; }
    if (pd > 130 && pd < 480 && this.rng() < f.throwChance * this.settings.botAggression && this.tryThrow(f, s, { quiet: true })) return;
    const blocker = this.obstacles.length ? firstBlocker(f, s, this.obstacles, { only: solid }) : null;
    if (blocker) {
      const tp = s.p || this.player;
      const same = ai.retreats.filter((r) => r.id === blocker.id && r.pid === tp.id && this.elapsed - r.t < RETREAT_WINDOW).length;
      if (same >= 2 && this.elapsed - ai.lastFlankT > 5 && ai.flankSeen !== same) {
        ai.flankSeen = same;
        const roll = this.rng();
        const route = roll < 0.65 ? this.flankRoute(f, s) : null;
        if (route) {
          ai.lastFlankT = this.elapsed;
          ai.plan = { kind: 'flank', goal: route.via, until: this.elapsed + 2.6 };
          tp.facts.flanks++;
          this.tag(f, 'FLANK', '#ffb020');
          this.aiNote(f, 'chose', `${f.name} took the open flank around ${blocker.label}: ${this.who(tp)} retreated behind it ${same} times in ${RETREAT_WINDOW} s.`, { action: 'flank', retreats: same, obstacle: blocker.id, extra: Math.round(route.extra), ...this.pidOf(tp) });
          this.goTo(f, route.via);
          return;
        }
        this.aiNote(f, 'chose', `${f.name} kept the short way round ${blocker.label} (${this.who(tp)} retreated behind it ${same} times; flanks are a 65% choice).`, { action: 'direct', retreats: same, obstacle: blocker.id, ...this.pidOf(tp) });
      }
    }
    this.goTo(f, s);
  },

  // The open flank: the shortest route that avoids the corners the direct route would use.
  flankRoute(f, s) {
    const direct = findPath(this.nav, f, s, { r: Math.min(f.r, 30) });
    if (!direct) return null;
    const used = new Set(direct.filter((q) => q.node !== undefined).map((q) => q.node));
    if (!used.size) return null;
    const other = findPath(this.nav, f, s, { r: Math.min(f.r, 30), avoidNodes: used });
    if (!other || other.length < 2) return null;
    return { via: other[0], extra: pathLength(f, other) - pathLength(f, direct) };
  },

  // Pinky: hold throwing range. Rushed repeatedly → sometimes make space or duck behind cover first.
  // A throw blocked by cover → move for a clear angle.
  thrower(f, s, pd) {
    const ai = f.ai;
    // Who has been rushing her: she reacts to the player she saw do it (solo: you), measured from them.
    let rusher = s.p || this.player;
    let rushes = 0;
    for (const p of this.players) {
      const n = ai.rushes.filter((r) => r.pid === p.id && this.elapsed - r.t < RUSH_WINDOW).length;
      if (n > rushes) { rushes = n; rusher = p; }
    }
    const sr = rusher === (s.p || this.player) ? s : this.seen(rusher);
    const rd = sr.ok ? dist(f, sr) : Infinity;
    if (rushes >= 2 && rd < 240 && this.elapsed - ai.lastSpaceT > 3.5 && ai.spaceSeen !== rushes) {
      ai.spaceSeen = rushes;
      ai.lastSpaceT = this.elapsed;
      if (this.rng() < 0.7) {
        const spot = this.findSpot(f, sr, { range: 300, preferCover: true, awayFromRush: true });
        if (spot) {
          ai.plan = { kind: 'space', goal: spot.p, until: this.elapsed + 1.7, after: 'throw', from: rusher.id };
          rusher.facts.repositions++;
          this.tag(f, spot.cover ? 'COVER' : 'BACK OFF', '#ff7ab8');
          this.aiNote(f, 'chose', spot.cover
            ? `${f.name} repositioned behind ${spot.cover.label}: ${this.who(rusher)} rushed her ${rushes} times in ${RUSH_WINDOW} s.`
            : `${f.name} backed off to throwing range: ${this.who(rusher)} rushed her ${rushes} times in ${RUSH_WINDOW} s.`, { action: spot.cover ? 'cover' : 'space', rushes, ...this.pidOf(rusher) });
          this.goTo(f, spot.p);
          return;
        }
      } else {
        this.aiNote(f, 'chose', `${f.name} stood her ground this time (${this.coop ? `${this.who(rusher)} ` : ''}rushed ${rushes} times; backing off is a 70% choice).`, { action: 'stand', rushes, ...this.pidOf(rusher) });
      }
    }
    if (this.canPunch(f, s, pd)) { this.startWind(f, 'punch', s); return; }
    if (pd > 130 && pd < 480 && this.rng() < f.throwChance * this.settings.botAggression) {
      const r = this.tryThrow(f, s);
      if (r === true) return;
      if (r && r.blockedBy && this.elapsed - ai.lastAngleT > 2.5) {
        ai.lastAngleT = this.elapsed;
        const tp = s.p || this.player;
        ai.blocked.push({ t: this.elapsed, id: r.blockedBy.id, pid: tp.id });
        const n = ai.blocked.filter((b) => b.id === r.blockedBy.id && this.elapsed - b.t < RUSH_WINDOW).length;
        const spot = this.findSpot(f, s, { range: 280, needClearThrow: true });
        if (spot) {
          ai.plan = { kind: 'angle', goal: spot.p, until: this.elapsed + 2.2, after: 'throw', from: tp.id };
          tp.facts.angles++;
          this.tag(f, 'NEW ANGLE', '#ff7ab8');
          this.aiNote(f, 'chose', `${f.name} moved for a clear angle${this.coop ? ` on ${this.who(tp)}` : ''}: ${r.blockedBy.label} blocked her throw ${n} time${n === 1 ? '' : 's'} in ${RUSH_WINDOW} s.`, { action: 'angle', blocked: n, obstacle: r.blockedBy.id, ...this.pidOf(tp) });
          this.goTo(f, spot.p);
          return;
        }
      }
    }
    this.keepRange(f, s, pd, f.range);
  },

  // Ninja and Boss: the original behaviour, now with paths, line of sight and committed wind-ups.
  original(f, s, pd) {
    if (this.canPunch(f, s, pd)) { this.startWind(f, 'punch', s); return; }
    if (pd > 130 && pd < 480 && this.rng() < f.throwChance * this.settings.botAggression && this.tryThrow(f, s, { quiet: true }) === true) return;
    this.keepRange(f, s, pd, f.range);
  },

  keepRange(f, s, pd, pref) {
    const ai = f.ai;
    const to = norm(s.x - f.x, s.y - f.y);
    if (pd > pref + 60) { this.goTo(f, s); return; }
    let v;
    if (pd < pref - 60) v = { x: -to.x, y: -to.y };
    else v = { x: -to.y * ai.strafe, y: to.x * ai.strafe };
    if (this.rng() < 0.12) ai.strafe *= -1;
    // Don't walk into a wall while backing off or strafing.
    const ahead = { x: f.x + v.x * 50, y: f.y + v.y * 50 };
    if (insideAny(ahead.x, ahead.y, this.obstacles, f.r)) v = { x: -to.y * -ai.strafe, y: to.x * -ai.strafe };
    this.moveDir(f, v);
  },

  // A reachable, safe spot at a given range from the player.
  findSpot(f, s, { range, preferCover = false, needClearThrow = false, awayFromRush = false }) {
    let best = null;
    const pv = norm(s.vx, s.vy);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const rr of [range, range * 0.8]) {
        const c = { x: s.x + Math.cos(a) * rr, y: s.y + Math.sin(a) * rr };
        if (!this.onPlat(c.x, c.y) || this.edgeDist(c.x, c.y) < 90) continue;
        if (insideAny(c.x, c.y, this.obstacles, f.r + 8)) continue;
        if (this.bombs.some((b) => !b.done && b.fuse < 1.7 && Math.hypot(b.x - c.x, b.y - c.y) < BLAST_R + 20)) continue;
        const path = findPath(this.nav, f, c, { r: Math.min(f.r, 30) });
        if (!path) continue;
        const len = pathLength(f, path);
        if (len > 650) continue;
        let score = len;
        const cover = preferCover ? firstBlocker(c, s, this.obstacles, { only: coverOnly }) : null;
        if (preferCover && !cover) score += 160;
        if (awayFromRush && (c.x - s.x) * pv.x + (c.y - s.y) * pv.y > 0) score += 140; // not where you're heading
        if (needClearThrow) {
          const aim = { x: s.x, y: s.y };
          if (!this.throwCheck({ x: c.x, y: c.y, r: f.r }, aim, s).clear) continue;
        }
        if (!best || score < best.score) best = { p: c, score, cover };
      }
    }
    return best;
  },

  // Aim with lead and the director's accuracy, then check the throw with the real bomb physics.
  // Returns true when a wind-up started, or { blockedBy } when cover or a wall would stop it.
  tryThrow(f, s, { quiet = false } = {}) {
    if (f.bombCd > 0) return false;
    const active = this.bombs.filter((b) => b.owner === f && !b.done).length;
    if (active >= (f.tripleT > 0 ? 3 : f.maxBombs)) return false;
    const pd = dist(f, s);
    const tt = 0.55 + pd / 900;
    const noise = (1 - this.settings.botAccuracy) * 150;
    const aim = { x: s.x + s.vx * tt * f.lead + this.rnd(-1, 1) * noise, y: s.y + s.vy * tt * f.lead + this.rnd(-1, 1) * noise };
    const chk = this.throwCheck(f, aim, s);
    if (!chk.clear) {
      if (!quiet && chk.by) return { blockedBy: chk.by };
      return false;
    }
    this.startWind(f, 'throw', aim);
    return true;
  },

  // Simulates a throw with the same numbers as throwBomb and updateBombs: flight, bounce, slide.
  throwCheck(from, aim, target) {
    const face = norm(aim.x - from.x, aim.y - from.y);
    const speed = clamp(Math.hypot(aim.x - from.x, aim.y - from.y) / 0.8, 160, 620);
    let x = from.x + face.x * (from.r + 6);
    let y = from.y + face.y * (from.r + 6);
    let z = 24;
    let vx = face.x * speed;
    let vy = face.y * speed;
    let vz = 300;
    const dt = 1 / 30;
    for (let t = 0; t < FUSE; t += dt) {
      vz -= GRAVITY * dt;
      z += vz * dt;
      if (z <= 0) { z = 0; vz = vz < -150 ? -vz * 0.3 : 0; }
      if (z === 0 && vz === 0) { const fr = Math.exp(-4 * dt); vx *= fr; vy *= fr; }
      x += vx * dt;
      y += vy * dt;
      for (const o of this.obstacles) {
        if (z < o.height && Math.abs(x - o.x) < o.w / 2 + 10 && Math.abs(y - o.y) < o.h / 2 + 10) return { clear: false, by: o };
      }
      if (z === 0 && !this.onPlat(x, y)) return { clear: false, off: true };
    }
    const cover = firstBlocker({ x, y }, target, this.obstacles, { only: coverOnly });
    if (cover) return { clear: false, by: cover };
    return { clear: true, rest: { x, y } };
  },

  // ---------- committed attacks ----------
  startWind(f, mode, target) {
    const ai = f.ai;
    const k = f.type === 'ninja' ? 0.85 : f.type === 'boss' ? 1.05 : 1;
    const dur = clamp(this.settings.windup * k, 0.22, 0.7);
    ai.wind = { mode, t: 0, dur, aim: { x: target.x, y: target.y }, face: norm(target.x - f.x, target.y - f.y), side: this.rng() < 0.5 ? 1 : -1, hitT: f.hitT };
    ai.path = null;
    f.face = ai.wind.face;
    f.windMode = mode;
  },

  tickWind(f, dt) {
    const ai = f.ai;
    const w = ai.wind;
    w.t += dt;
    f.windK = Math.min(1, w.t / w.dur);
    f.windMode = w.mode;
    f.face = w.face;
    // Hit or frozen during the wind-up: the attack is cancelled.
    if (f.hitT !== w.hitT || f.frozen > 0) {
      ai.wind = null;
      const by = f.lastHitBy?.team === 'player' ? f.lastHitBy : null;
      if (f.type === 'grunt' || f.type === 'bomber') this.aiNote(f, 'result', `${f.name}'s ${w.mode} was interrupted: ${this.coop ? (by ? this.who(by) : 'a player') : 'you'} hit first.`, { action: 'interrupted', ...this.pidOf(by) });
      return;
    }
    // Rusty plants his feet; Pinky takes a light sidestep before the release; others hold still.
    if (f.type === 'bomber' && w.mode === 'throw' && w.t < w.dur * 0.6) f.move = { x: -w.face.y * w.side * 0.45, y: w.face.x * w.side * 0.45 };
    else f.move = { x: 0, y: 0 };
    if (w.t < w.dur) return;
    ai.wind = null;
    ai.think = Math.min(ai.think, 0.12);
    if (w.mode === 'punch') {
      f.windRelease = this.anim;
      this.punch(f);
    } else {
      f.face = norm(w.aim.x - f.x, w.aim.y - f.y);
      const speed = clamp(Math.hypot(w.aim.x - f.x, w.aim.y - f.y) / 0.8, 160, 620);
      this.throwBomb(f, speed);
    }
  },

  tag(f, text, color) {
    f.tag = { text, color, t: this.anim };
  },
};

// Keeps unused-import linting quiet in environments that check it.
export const _nav = { clearPath };
