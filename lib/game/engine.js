// Game engine: runs the arena on a <canvas>.
// Everything here is plain code: movement, bombs, explosions, punches, power-ups and the bot AI.
import { BOT_TYPES, POWERUPS } from './config';

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (x, y) => {
  const l = Math.hypot(x, y);
  return l > 0.0001 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
};
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const GRAVITY = 1100;
const FUSE = 2.0;
const BLAST_R = 125;

export class Engine {
  constructor(canvas, { level, settings, lives, onEnd, onPause }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.level = level;
    this.settings = settings;
    this.lives = lives;
    this.onEnd = onEnd;
    this.onPause = onPause;
    this.plat = { w: level.platform[0], h: level.platform[1], r: 70 };
    this.input = { mx: 0, my: 0, bomb: false, punch: false };
    this.keys = new Set();
    this.fighters = [];
    this.bombs = [];
    this.explosions = [];
    this.particles = [];
    this.crates = [];
    this.texts = [];
    this.swings = [];
    this.time = level.time;
    this.elapsed = 0;
    this.crateTimer = settings.powerupEvery * 0.6;
    this.shake = 0;
    this.cam = { x: 0, y: 0 };
    this.over = false;
    this.paused = false;
    this.respawnTimer = 0;
    this.score = 0;
    this.noise = (1 - settings.botAccuracy) * 150;
    this.stats = {
      bombsThrown: 0, bombHits: 0, punches: 0, punchHits: 0, damageDealt: 0, damageTaken: 0,
      falls: 0, deathsByBomb: 0, deathsByPunch: 0, selfHits: 0, kos: 0, powerups: 0, livesLost: 0,
    };

    this.player = this.addFighter({ name: 'YOU', color: '#00d2a0', team: 'player', x: 0, y: this.plat.h * 0.27, speed: 250, hp: 100, r: 22, punchDmg: 12 });
    this.player.inv = 1.5;
    this.player.face = { x: 0, y: -1 };
    const n = level.bots.length;
    level.bots.forEach((b, i) => {
      const t = BOT_TYPES[b.type];
      const ang = -Math.PI / 2 + (i - (n - 1) / 2) * 0.85;
      this.addFighter({
        ...t, name: b.name, team: 'bot', type: b.type,
        x: Math.cos(ang) * this.plat.w * 0.3, y: Math.sin(ang) * this.plat.h * 0.3,
        speed: t.speed * settings.botSpeed,
      });
    });

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
  }

  addFighter(o) {
    const f = {
      ...o, vx: 0, vy: 0, kx: 0, ky: 0, hp: o.hp, maxHp: o.hp, r: o.r || 22,
      face: { x: 0, y: 1 }, move: { x: 0, y: 0 }, punchCd: 0, bombCd: rnd(0.5, 1.5), maxBombs: o.maxBombs || 1,
      frozen: 0, shield: 0, tripleT: 0, sticky: 0, ice: 0, falling: 0, dead: false, inv: 0,
      ai: { think: rnd(0, 0.4), move: { x: 0, y: 0 }, strafe: Math.random() < 0.5 ? 1 : -1 },
    };
    this.fighters.push(f);
    return f;
  }

  // ---------- loop ----------
  start() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.running = true;
    this.last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      const dt = Math.min(0.033, (t - this.last) / 1000);
      this.last = t;
      if (!this.paused && !this.over) this.update(dt);
      else if (this.over) this.updateEffects(dt);
      this.render();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.endTimer);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  setPaused(p) {
    this.paused = p;
  }

  onKeyDown(e) {
    const k = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    if (k === 'Space' || k === 'KeyJ') this.input.bomb = true;
    if (k === 'KeyK' || k === 'ShiftLeft' || k === 'ShiftRight') this.input.punch = true;
    if (k === 'KeyP' || k === 'Escape') this.onPause?.();
  }

  onKeyUp(e) {
    this.keys.delete(e.code);
  }

  // ---------- update ----------
  update(dt) {
    this.elapsed += dt;
    this.time -= dt;
    if (this.time <= 0) {
      this.time = 0;
      this.finish(false, 'Time ran out.');
      return;
    }

    this.updatePlayerInput();
    for (const f of this.fighters) if (f.team === 'bot' && !f.dead) this.botAI(f, dt);
    this.updateFighters(dt);
    this.updateBombs(dt);
    this.updateCrates(dt);
    this.updateEffects(dt);

    if (this.player.dead && this.lives > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawnPlayer();
    }
    if (!this.over && this.fighters.every((f) => f.team === 'player' || f.dead)) {
      this.finish(true, 'All bots knocked out!');
    }
  }

  updatePlayerInput() {
    const p = this.player;
    let mx = this.input.mx;
    let my = this.input.my;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    p.move = { x: mx, y: my };
    if (l > 0.2) p.face = norm(mx, my);
    if (this.input.bomb) { this.throwBomb(p); this.input.bomb = false; }
    if (this.input.punch) { this.punch(p); this.input.punch = false; }
  }

  updateFighters(dt) {
    for (const f of this.fighters) {
      if (f.dead) continue;
      f.punchCd -= dt;
      f.bombCd -= dt;
      f.inv -= dt;
      f.tripleT = Math.max(0, f.tripleT - dt);
      if (f.falling > 0) {
        f.falling += dt;
        f.x += (f.vx + f.kx) * dt * 0.5;
        f.y += (f.vy + f.ky) * dt * 0.5;
        if (f.falling > 0.9) this.ko(f, 'fall');
        continue;
      }
      let mx = f.move.x;
      let my = f.move.y;
      if (f.frozen > 0) { f.frozen -= dt; mx = 0; my = 0; }
      const a = 1 - Math.exp(-12 * dt);
      f.vx += (mx * f.speed - f.vx) * a;
      f.vy += (my * f.speed - f.vy) * a;
      const kd = Math.exp(-3.2 * dt);
      f.kx *= kd;
      f.ky *= kd;
      f.x += (f.vx + f.kx) * dt;
      f.y += (f.vy + f.ky) * dt;
      if (!this.onPlat(f.x, f.y)) {
        f.falling = 0.001;
        if (f === this.player) this.stats.falls++;
      }
    }
    // Push overlapping fighters apart.
    const alive = this.fighters.filter((f) => !f.dead && f.falling === 0);
    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i];
        const b = alive[j];
        const d = dist(a, b);
        const min = a.r + b.r;
        if (d < min && d > 0.01) {
          const n = norm(b.x - a.x, b.y - a.y);
          const push = (min - d) / 2;
          a.x -= n.x * push; a.y -= n.y * push;
          b.x += n.x * push; b.y += n.y * push;
        }
      }
    }
  }

  updateBombs(dt) {
    for (const b of this.bombs) {
      if (b.done) continue;
      if (b.stuck) {
        if (b.stuck.dead) b.stuck = null;
        else { b.x = b.stuck.x; b.y = b.stuck.y; b.z = b.stuck.r; }
      }
      if (!b.stuck) {
        b.vz -= GRAVITY * dt;
        b.z += b.vz * dt;
        if (b.z <= 0) {
          b.z = 0;
          b.vz = b.vz < -150 ? -b.vz * 0.3 : 0;
        }
        if (b.z === 0 && b.vz === 0) {
          const fr = Math.exp(-4 * dt);
          b.vx *= fr;
          b.vy *= fr;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.type === 'sticky' && this.elapsed - b.born > 0.15) {
          for (const f of this.fighters) {
            if (!f.dead && f.falling === 0 && f !== b.owner && dist(f, b) < f.r + 10) {
              b.stuck = f;
              this.text(f.x, f.y - 40, 'STUCK!', '#7bed9f');
              break;
            }
          }
        }
        if (b.z === 0 && !this.onPlat(b.x, b.y)) {
          b.done = true; // fell off the arena
          continue;
        }
      }
      b.fuse -= dt;
      if (b.fuse <= 0) this.explode(b);
    }
    this.bombs = this.bombs.filter((b) => !b.done);
  }

  updateCrates(dt) {
    this.crateTimer -= dt;
    if (this.crateTimer <= 0 && this.crates.length < 3) {
      this.crateTimer = this.settings.powerupEvery * rnd(0.8, 1.3);
      const types = Object.keys(POWERUPS);
      this.crates.push({
        x: rnd(-0.38, 0.38) * this.plat.w, y: rnd(-0.36, 0.36) * this.plat.h,
        type: types[Math.floor(Math.random() * types.length)], t: 0,
      });
    }
    for (const c of this.crates) {
      c.t += dt;
      for (const f of this.fighters) {
        if (f.dead || f.falling > 0 || c.taken) continue;
        if (dist(f, c) < f.r + 20) {
          c.taken = true;
          this.applyPowerup(f, c.type);
        }
      }
    }
    this.crates = this.crates.filter((c) => !c.taken);
  }

  updateEffects(dt) {
    for (const e of this.explosions) e.t += dt;
    this.explosions = this.explosions.filter((e) => e.t < 0.5);
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-2 * dt); p.vy *= Math.exp(-2 * dt);
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) { t.y -= 40 * dt; t.life -= dt; }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const s of this.swings) s.t += dt;
    this.swings = this.swings.filter((s) => s.t < 0.18);
    this.shake = Math.max(0, this.shake - 40 * dt);
  }

  // ---------- actions ----------
  throwBomb(f, speed = 470) {
    if (f.dead || f.falling > 0 || f.frozen > 0 || f.bombCd > 0) return false;
    const active = this.bombs.filter((b) => b.owner === f && !b.done).length;
    const max = f.tripleT > 0 ? 3 : f.maxBombs;
    if (active >= max) return false;
    let type = 'normal';
    if (f.sticky > 0) { type = 'sticky'; f.sticky--; } else if (f.ice > 0) { type = 'ice'; f.ice--; }
    this.bombs.push({
      x: f.x + f.face.x * (f.r + 6), y: f.y + f.face.y * (f.r + 6), z: 24,
      vx: f.face.x * speed + f.vx * 0.3, vy: f.face.y * speed + f.vy * 0.3, vz: 300,
      fuse: FUSE, owner: f, type, stuck: null, born: this.elapsed,
    });
    f.bombCd = 0.3;
    if (f === this.player) this.stats.bombsThrown++;
    return true;
  }

  punch(f) {
    if (f.dead || f.falling > 0 || f.frozen > 0 || f.punchCd > 0) return;
    f.punchCd = 0.42;
    this.swings.push({ f, t: 0 });
    if (f === this.player) this.stats.punches++;
    const range = f.r + 40;
    for (const g of this.fighters) {
      if (g === f || g.dead || g.falling > 0 || g.team === f.team) continue;
      const dx = g.x - f.x;
      const dy = g.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d < range + g.r * 0.5) {
        const dot = (dx * f.face.x + dy * f.face.y) / (d || 1);
        if (dot > 0.2) this.hit(g, f, f.punchDmg || 11, norm(dx, dy), f.punchForce || 480, 'punch');
      }
    }
  }

  explode(b) {
    b.done = true;
    const R = b.type === 'ice' ? BLAST_R + 15 : BLAST_R;
    this.explosions.push({ x: b.x, y: b.y, t: 0, R, type: b.type });
    const col = b.type === 'ice' ? ['#bdf4ff', '#5bc0eb'] : ['#ffd166', '#ff6b35', '#ef476f'];
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, Math.PI * 2);
      const s = rnd(80, 420);
      this.particles.push({ x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.3, 0.7), color: col[i % col.length], size: rnd(3, 7) });
    }
    this.shake = Math.max(this.shake, 14);
    for (const f of this.fighters) {
      if (f.dead || f.falling > 0) continue;
      const d = dist(f, b);
      if (d < R + f.r) {
        const k = 1 - d / (R + f.r);
        const dir = d > 1 ? norm(f.x - b.x, f.y - b.y) : norm(rnd(-1, 1), rnd(-1, 1));
        this.hit(f, b.owner, 44 * k + 8, dir, 720 * k + 160, 'bomb');
        if (b.type === 'ice' && !f.dead) f.frozen = Math.max(f.frozen, 1.2 + 2 * k);
      }
    }
    for (const o of this.bombs) if (!o.done && o !== b && dist(o, b) < R) o.fuse = Math.min(o.fuse, 0.1);
  }

  hit(f, by, dmg, dir, force, kind) {
    if (f.inv > 0 || f.dead) return;
    if (f.shield > 0) {
      const ab = Math.min(f.shield, dmg);
      f.shield -= ab;
      dmg -= ab;
    }
    f.hp -= dmg;
    f.kx += dir.x * force;
    f.ky += dir.y * force;
    f.lastHitKind = kind;
    if (dmg > 0) this.text(f.x, f.y - f.r - 20, `-${Math.round(dmg)}`, '#ff7675');
    if (by === this.player && f !== this.player) {
      this.stats.damageDealt += dmg;
      if (kind === 'bomb') this.stats.bombHits++;
      else this.stats.punchHits++;
      this.score += Math.round(dmg);
    }
    if (f === this.player) {
      this.stats.damageTaken += dmg;
      if (by === this.player) this.stats.selfHits++;
    }
    if (f.hp <= 0) this.ko(f, kind);
  }

  ko(f, cause) {
    if (f.dead) return;
    f.dead = true;
    for (let i = 0; i < 18; i++) {
      const a = rnd(0, Math.PI * 2);
      this.particles.push({ x: f.x, y: f.y, vx: Math.cos(a) * rnd(60, 260), vy: Math.sin(a) * rnd(60, 260), life: 0.6, color: f.color, size: 5 });
    }
    if (f === this.player) {
      this.stats.livesLost++;
      if (cause === 'bomb') this.stats.deathsByBomb++;
      if (cause === 'punch') this.stats.deathsByPunch++;
      this.lives--;
      this.text(f.x, f.y - 30, cause === 'fall' ? 'FELL OFF!' : 'KO!', '#ff7675');
      if (this.lives <= 0) this.finish(false, cause === 'fall' ? 'You fell off the arena on your last life.' : 'You were knocked out on your last life.');
      else this.respawnTimer = 1.2;
    } else {
      this.stats.kos++;
      const pts = 150 * this.level.n;
      this.score += pts;
      this.text(f.x, f.y - 30, `${cause === 'fall' ? 'RING OUT' : 'KO'} +${pts}`, '#ffeaa7');
    }
  }

  respawnPlayer() {
    const p = this.player;
    Object.assign(p, {
      dead: false, hp: p.maxHp, x: 0, y: 0, vx: 0, vy: 0, kx: 0, ky: 0, falling: 0, frozen: 0, inv: 2,
      shield: 0, tripleT: 0, sticky: 0, ice: 0,
    });
    this.text(0, -40, 'RESPAWN', '#55efc4');
  }

  applyPowerup(f, type) {
    if (type === 'triple') f.tripleT = 12;
    if (type === 'sticky') { f.sticky = 3; f.ice = 0; }
    if (type === 'ice') { f.ice = 3; f.sticky = 0; }
    if (type === 'health') f.hp = Math.min(f.maxHp, f.hp + 50);
    if (type === 'shield') f.shield = 50;
    this.text(f.x, f.y - 40, POWERUPS[type].label, '#ffeaa7');
    if (f === this.player) {
      this.stats.powerups++;
      this.score += 25;
    }
  }

  finish(won, reason) {
    if (this.over) return;
    this.over = true;
    const timeBonus = won ? Math.round(this.time * 3 * this.level.n) : 0;
    const livesBonus = won ? this.lives * 100 : 0;
    this.score += timeBonus + livesBonus;
    const result = {
      won, reason, score: this.score, timeBonus, livesBonus, lives: this.lives,
      stats: { ...this.stats, timeLeft: Math.round(this.time), timeUsed: Math.round(this.level.time - this.time), damageDealt: Math.round(this.stats.damageDealt), damageTaken: Math.round(this.stats.damageTaken) },
    };
    this.endTimer = setTimeout(() => this.onEnd(result), 1300);
  }

  // ---------- bot AI ----------
  // A small "think" step every ~0.3s picks a goal (dodge, loot, punch, throw, keep distance),
  // and steering keeps the bot away from the edge. Director settings change accuracy, aggression and reaction time.
  botAI(f, dt) {
    const ai = f.ai;
    ai.think -= dt;
    if (ai.think > 0 || f.falling > 0) { f.move = ai.move; return; }
    ai.think = this.settings.reaction * rnd(0.7, 1.3) * (f.type === 'ninja' ? 0.7 : 1);

    const p = this.player;
    const targetOk = !p.dead && p.falling === 0;
    let mv = { x: 0, y: 0 };
    let acting = false;

    // 1. Danger: a bomb close by that is about to go off.
    let danger = null;
    let dd = Infinity;
    for (const b of this.bombs) {
      if (b.done || b.stuck === f) continue;
      const px = b.x + b.vx * 0.25;
      const py = b.y + b.vy * 0.25;
      const d = Math.hypot(f.x - px, f.y - py);
      if (d < 175 && b.fuse < 1.7 && d < dd) { danger = { x: px, y: py }; dd = d; }
    }
    if (danger && Math.random() < f.dodge) {
      const away = norm(f.x - danger.x, f.y - danger.y);
      const toC = norm(-f.x, -f.y);
      mv = { x: away.x + toC.x * 0.6, y: away.y + toC.y * 0.6 };
    } else {
      // 2. Loot: grab a power-up if it's closer than the player.
      const pd = targetOk ? dist(f, p) : Infinity;
      let crate = null;
      let cd = Infinity;
      for (const c of this.crates) {
        const d = dist(f, c);
        if (d < cd) { cd = d; crate = c; }
      }
      if (crate && cd < 240 && cd < pd * 0.8) {
        mv = norm(crate.x - f.x, crate.y - f.y);
      } else if (targetOk) {
        const to = norm(p.x - f.x, p.y - f.y);
        if (pd < f.r + p.r + 28) {
          // 3. Close enough to punch.
          f.face = to;
          this.punch(f);
          mv = { x: to.x * 0.3, y: to.y * 0.3 };
          acting = true;
        } else {
          // 4. Throw a bomb, aiming where the player will be (lead) plus some error.
          if (pd > 130 && pd < 480 && Math.random() < f.throwChance * this.settings.botAggression) {
            const tt = 0.55 + pd / 900;
            const ax = p.x + p.vx * tt * f.lead + rnd(-1, 1) * this.noise;
            const ay = p.y + p.vy * tt * f.lead + rnd(-1, 1) * this.noise;
            const prevFace = f.face;
            f.face = norm(ax - f.x, ay - f.y);
            if (this.throwBomb(f, clamp(Math.hypot(ax - f.x, ay - f.y) / 0.8, 160, 620))) acting = true;
            else f.face = prevFace;
          }
          // 5. Keep a preferred distance; strafe when in range.
          const pref = f.range;
          if (pd > pref + 60) mv = to;
          else if (pd < pref - 60) mv = { x: -to.x, y: -to.y };
          else mv = { x: -to.y * ai.strafe, y: to.x * ai.strafe };
          if (Math.random() < 0.12) ai.strafe *= -1;
        }
      } else {
        mv = { x: -f.x * 0.002, y: -f.y * 0.002 };
      }
    }

    // Edge avoidance: the closer to the edge, the harder it steers back to the middle.
    const ed = this.edgeDist(f.x, f.y);
    if (ed < 120) {
      const toC = norm(-f.x, -f.y);
      const w = ((120 - ed) / 120) * 2.2;
      mv = { x: mv.x + toC.x * w, y: mv.y + toC.y * w };
    }
    const l = Math.hypot(mv.x, mv.y);
    ai.move = l > 1 ? { x: mv.x / l, y: mv.y / l } : mv;
    if (!acting && l > 0.2) f.face = norm(mv.x, mv.y);
    f.move = ai.move;
  }

  // ---------- geometry ----------
  onPlat(x, y) {
    const { w, h, r } = this.plat;
    const hw = w / 2;
    const hh = h / 2;
    if (Math.abs(x) > hw || Math.abs(y) > hh) return false;
    const qx = Math.abs(x) - (hw - r);
    const qy = Math.abs(y) - (hh - r);
    if (qx <= 0 || qy <= 0) return true;
    return Math.hypot(qx, qy) <= r;
  }

  edgeDist(x, y) {
    return Math.min(this.plat.w / 2 - Math.abs(x), this.plat.h / 2 - Math.abs(y));
  }

  text(x, y, t, color) {
    this.texts.push({ x, y, t, color, life: 1 });
  }

  // ---------- drawing ----------
  render() {
    const c = this.canvas;
    const ctx = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = c.clientWidth;
    const ch = c.clientHeight;
    if (!cw || !ch) return;
    if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
      c.width = Math.round(cw * dpr);
      c.height = Math.round(ch * dpr);
    }
    const portrait = cw < ch;
    const view = portrait ? 620 : 780;
    const s = Math.min(cw, ch) / view;

    const p = this.player;
    const tx = p.dead ? 0 : p.x * 0.7;
    const ty = p.dead ? 0 : p.y * 0.7;
    this.cam.x += (tx - this.cam.x) * 0.08;
    this.cam.y += (ty - this.cam.y) * 0.08;
    const sx = rnd(-1, 1) * this.shake;
    const sy = rnd(-1, 1) * this.shake;

    // Background
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, '#1b2a4e');
    g.addColorStop(1, '#0a0f1f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);

    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cw / 2 - this.cam.x * s + sx), dpr * (ch / 2 - this.cam.y * s + sy));
    this.drawPlatform(ctx);
    for (const cr of this.crates) this.drawCrate(ctx, cr);

    // Shadows, then bombs and fighters sorted by y so nearer things draw on top.
    const things = [
      ...this.bombs.map((b) => ({ y: b.y, draw: () => this.drawBomb(ctx, b) })),
      ...this.fighters.filter((f) => !f.dead).map((f) => ({ y: f.y, draw: () => this.drawFighter(ctx, f) })),
    ].sort((a, b) => a.y - b.y);
    for (const t of things) t.draw();

    for (const sw of this.swings) this.drawSwing(ctx, sw);
    for (const e of this.explosions) this.drawExplosion(ctx, e);
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2));
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      ctx.globalAlpha = Math.min(1, t.life * 1.5);
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.strokeText(t.t, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.t, t.x, t.y);
    }
    ctx.globalAlpha = 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawHud(ctx, cw, ch);
  }

  drawPlatform(ctx) {
    const { w, h, r } = this.plat;
    ctx.fillStyle = '#2d2340';
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2 + 26, w, h, r);
    ctx.fill();
    const lv = this.level.n;
    const top = lv === 3 ? '#7a4b3a' : lv === 2 ? '#5d6d7e' : '#5f8f4e';
    const line = lv === 3 ? '#8d5a47' : lv === 2 ? '#6c7d8e' : '#6ea35b';
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    for (let x = -w / 2; x < w / 2; x += 60) { ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, h / 2); ctx.stroke(); }
    for (let y = -h / 2; y < h / 2; y += 60) { ctx.beginPath(); ctx.moveTo(-w / 2, y); ctx.lineTo(w / 2, y); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = '#ffffff55';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
    ctx.stroke();
  }

  drawCrate(ctx, c) {
    const bob = Math.sin(c.t * 4) * 4;
    ctx.fillStyle = '#00000044';
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 16, 18, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c98b3f';
    ctx.strokeStyle = '#7a4f1d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(c.x - 18, c.y - 18 + bob, 36, 36, 6);
    ctx.fill();
    ctx.stroke();
    ctx.font = '22px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(POWERUPS[c.type].icon, c.x, c.y + bob + 1);
    ctx.textBaseline = 'alphabetic';
  }

  drawBomb(ctx, b) {
    if (!b.stuck) {
      ctx.fillStyle = '#00000055';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 8, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const y = b.y - b.z;
    const blink = b.fuse < 0.6 && Math.floor(b.fuse * 12) % 2 === 0;
    ctx.fillStyle = blink ? '#ff4d4d' : b.type === 'ice' ? '#5bc0eb' : b.type === 'sticky' ? '#55a630' : '#222';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(b.x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff55';
    ctx.beginPath();
    ctx.arc(b.x - 4, y - 4, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = Math.random() < 0.5 ? '#ffd166' : '#ff6b35';
    ctx.beginPath();
    ctx.arc(b.x + 5, y - 13, rnd(2.5, 4.5), 0, Math.PI * 2);
    ctx.fill();
  }

  drawFighter(ctx, f) {
    const fallK = f.falling > 0 ? Math.max(0, 1 - f.falling / 0.9) : 1;
    if (f.falling === 0) {
      ctx.fillStyle = '#00000055';
      ctx.beginPath();
      ctx.ellipse(f.x, f.y + f.r * 0.85, f.r * 0.9, f.r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(f.x, f.y + (f.falling > 0 ? f.falling * 80 : 0));
    ctx.scale(fallK, fallK);
    if (f.inv > 0 && Math.floor(this.elapsed * 12) % 2 === 0) ctx.globalAlpha = 0.4;
    const r = f.r;
    // feet
    const step = Math.sin(this.elapsed * 14) * (Math.hypot(f.vx, f.vy) > 30 ? 5 : 0);
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.ellipse(-r * 0.45, r * 0.8 + step, r * 0.3, r * 0.18, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.45, r * 0.8 - step, r * 0.3, r * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    // body
    ctx.fillStyle = f.color;
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // fists
    const fx = f.face.x;
    const fy = f.face.y;
    const swing = this.swings.find((s) => s.f === f);
    const reach = swing ? r * 1.5 : r * 0.95;
    ctx.fillStyle = f.color;
    for (const [hx, hy] of [
      [fx * reach - fy * r * 0.55, fy * reach + fx * r * 0.55],
      [fx * r * 0.95 + fy * r * 0.55, fy * r * 0.95 - fx * r * 0.55],
    ]) {
      ctx.beginPath();
      ctx.arc(hx, hy, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // type marks
    if (f.type === 'ninja') {
      ctx.fillStyle = '#111';
      ctx.fillRect(-r, -r * 0.45, r * 2, r * 0.3);
    }
    if (f.type === 'boss') {
      ctx.fillStyle = '#ffd32a';
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, -r * 0.75); ctx.lineTo(-r * 0.4, -r * 1.25); ctx.lineTo(-r * 0.15, -r * 0.85);
      ctx.lineTo(0, -r * 1.35); ctx.lineTo(r * 0.15, -r * 0.85); ctx.lineTo(r * 0.4, -r * 1.25); ctx.lineTo(r * 0.6, -r * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // eyes look where the fighter faces
    for (const side of [-1, 1]) {
      const ex = fx * r * 0.35 - fy * side * r * 0.32;
      const ey = fy * r * 0.35 + fx * side * r * 0.32 - r * 0.15;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = f.team === 'bot' ? '#c0392b' : '#111';
      ctx.beginPath();
      ctx.arc(ex + fx * r * 0.08, ey + fy * r * 0.08, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    if (f.frozen > 0) {
      ctx.fillStyle = '#a8e6ffaa';
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (f.shield > 0) {
      ctx.strokeStyle = '#74b9ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (f.falling > 0) return;
    // health bar + name
    const bw = Math.max(44, f.r * 2);
    const by = f.y - f.r - (f.type === 'boss' ? 36 : 18);
    ctx.fillStyle = '#000a';
    ctx.fillRect(f.x - bw / 2, by, bw, 6);
    ctx.fillStyle = f.hp / f.maxHp > 0.5 ? '#2ecc71' : f.hp / f.maxHp > 0.25 ? '#f1c40f' : '#e74c3c';
    ctx.fillRect(f.x - bw / 2, by, (bw * Math.max(0, f.hp)) / f.maxHp, 6);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = f === this.player ? '#55efc4' : '#fff';
    ctx.fillText(f.name, f.x, by - 5);
  }

  drawSwing(ctx, sw) {
    const f = sw.f;
    const a = Math.atan2(f.face.y, f.face.x);
    ctx.strokeStyle = `rgba(255,255,255,${0.8 - sw.t * 4})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r + 28, a - 0.7, a + 0.7);
    ctx.stroke();
  }

  drawExplosion(ctx, e) {
    const k = e.t / 0.5;
    const rr = e.R * (0.3 + 0.7 * Math.sqrt(k));
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, rr);
    if (e.type === 'ice') {
      g.addColorStop(0, `rgba(255,255,255,${1 - k})`);
      g.addColorStop(0.5, `rgba(120,220,255,${0.8 - k * 0.8})`);
    } else {
      g.addColorStop(0, `rgba(255,255,220,${1 - k})`);
      g.addColorStop(0.4, `rgba(255,170,60,${0.9 - k * 0.9})`);
    }
    g.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(e.x, e.y, rr, 0, Math.PI * 2);
    ctx.fill();
  }

  drawHud(ctx, cw, ch) {
    const u = clamp(Math.min(cw, ch) / 600, 0.75, 1.3);
    const pad = 12 * u;
    ctx.textBaseline = 'top';
    ctx.font = `${20 * u}px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('❤️'.repeat(Math.max(0, this.lives)) + '🖤'.repeat(Math.max(0, 3 - this.lives)), pad, pad);
    ctx.font = `bold ${17 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.fillText(`Score ${this.score}`, pad, pad + 28 * u);

    // power-ups
    const p = this.player;
    const pu = [];
    if (p.tripleT > 0) pu.push(`💣×3 ${Math.ceil(p.tripleT)}s`);
    if (p.sticky > 0) pu.push(`🟢 sticky ×${p.sticky}`);
    if (p.ice > 0) pu.push(`❄️ ice ×${p.ice}`);
    if (p.shield > 0) pu.push(`🛡️ ${Math.ceil(p.shield)}`);
    ctx.font = `${14 * u}px system-ui, "Segoe UI Emoji", sans-serif`;
    pu.forEach((t, i) => ctx.fillText(t, pad, pad + (52 + i * 20) * u));

    ctx.textAlign = 'center';
    ctx.font = `bold ${26 * u}px "Courier New", monospace`;
    ctx.fillStyle = this.time < 20 ? '#ff6b6b' : '#fff';
    ctx.fillText(fmt(this.time), cw / 2, pad);
    ctx.font = `${13 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffffffaa';
    ctx.fillText(`Level ${this.level.n} · ${this.level.name}`, cw / 2, pad + 30 * u);

    ctx.textAlign = 'right';
    ctx.font = `bold ${16 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#fff';
    const left = this.fighters.filter((f) => f.team === 'bot' && !f.dead).length;
    ctx.fillText(`Bots left: ${left}`, cw - pad - 44 * u, pad + 4 * u);
    ctx.textBaseline = 'alphabetic';

    if (this.paused) {
      ctx.fillStyle = '#000a';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = `bold ${36 * u}px system-ui, sans-serif`;
      ctx.fillText('PAUSED', cw / 2, ch / 2);
    }
  }
}
