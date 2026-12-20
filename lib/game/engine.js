// Game engine: runs the arena on a <canvas>.
// Everything here is plain code: movement, bombs, explosions, punches, power-ups and the bot AI.
import { BOT_TYPES, POWERUPS, BLAST_R, ARENA_SCALE } from './config';
import { Practice } from './practice';
import { drawCharacter, drawPlayerArrow, kindOf, artScale } from './art';
import { drawImpactMark, drawKnockChevrons, drawMissPuff, drawExit, drawRespawnCue, drawFlipBoard, IMPACT_LIFE, KNOCK_LIFE, EXIT_LIFE } from './fx';
import { themeFor, drawBackdrop, drawArena } from './arenas';
import { arenaLayout, buildNav, pushOut, insideAny, firstBlocker, findPath, drawZones, drawObstacle, obstacleSortY } from './obstacles';
import { TacticsMixin } from './tactics';
import { MirrorMixin, recordEvents } from './coop';
import { TILT, LIP_S, RISE, upright, depthScale, setFlat } from './view';
import { createWorld3D } from './three/world3d';

// Seeded randomness: the AI Lab replays an encounter with the same seed; normal fights use a random one.
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let RNG = Math.random;
const rnd = (a, b) => a + RNG() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (x, y) => {
  const l = Math.hypot(x, y);
  return l > 0.0001 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
};
const newStats = () => ({
  bombsThrown: 0, bombHits: 0, punches: 0, punchHits: 0, damageDealt: 0, damageTaken: 0,
  falls: 0, deathsByBomb: 0, deathsByPunch: 0, selfHits: 0, kos: 0, powerups: 0, livesLost: 0,
});
const newFacts = () => ({
  pressureTime: 0, edgeLossAfterThrow: 0, playerBombsBlocked: 0, coverSaves: 0, rushes: 0, retreats: 0,
  repositions: 0, angles: 0, flanks: 0, stairsVisits: 0, laneTime: 0, flankTime: 0, botBombHits: 0, botPunchHits: 0,
});
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const GRAVITY = 1100;
const FUSE = 2.0;
const WARN_AT = 0.8; // fuse time left when a bomb starts its warning beep
const MAX_PARTICLES = 260;
const TAG_LIFE = 1.1; // seconds a bot decision tag and its route stay on screen
const INTRO = 1.1; // seconds of arena reveal before the clock starts (the clock is not running)
const CAM_ZOOM = 1.5; // the landscape camera zooms in at most this much past the whole-arena view
const CAM_ZOOM_3D = 2.0;

export class Engine {
  // input: the shared InputManager (keyboard, touch and gamepad).
  // practice: run the hands-on tutorial instead of a timed fight.
  // onEvent(name, data): gameplay events for sound (throw, punchHit, punchMiss, warn, blast, pickup, hurt, ringout, ko, respawn, fight, win, lose).
  // lab: { seed, label } runs the AI Lab encounter (no score, no progression, endless lives).
  // playerName: shown on the player's nameplate only (never sent anywhere).
  // onAI(entry): every line written to the AI log (what bots saw, chose, and what happened).
  // layers: { back, gl } extra canvases under this one for the 3D view (omit for the 2D view).
  constructor(canvas, { level, settings, lives, onEnd, input, practice = false, onPractice, onEvent, lab = null, playerName = 'YOU', onAI, seed, hideNames = false, layers = null, quality = 'auto', coop = null }) {
    this.hideNames = hideNames; // review mode: fighters must read without their names
    this.seed = lab?.seed ?? seed ?? Math.floor(Math.random() * 1e9);
    this.rng = mulberry32(this.seed);
    RNG = this.rng;
    this.lab = lab;
    this.onAI = onAI;
    this.aiLog = [];
    // Co-op: { players: [{ pid, name, slot }], me: pid, role: 'host' | 'guest' | 'demo', inputs: { pid: input } }.
    // Solo is the same engine with one player.
    this.coop = coop;
    this.mirror = coop?.role === 'guest'; // a guest draws the host's fight; it does not simulate it
    this.vid = 0; // ids for things a guest has to match (bombs, crates, effects, events)
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.level = level;
    this.settings = settings;
    this.lives = lives;
    this.maxLives = lives;
    this.onEnd = onEnd;
    this.input = input;
    this.onEvent = onEvent;
    this.themeId = level.theme || 'yard';
    this.theme = themeFor(level);
    this.reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.insets = { l: 0, r: 0, t: 0, b: 0 };
    this.reserve = { l: 0, r: 0 }; // screen width taken by on-screen thumb controls (set by the page)
    this.anim = 0; // animation clock (stops while paused)
    this.intro = practice ? 0 : INTRO;
    this.reveal = practice ? 1 : 0;
    this.ghosts = [];
    this.impacts = [];
    const K = practice ? 1 : ARENA_SCALE;
    this.plat = { w: level.platform[0] * K, h: level.platform[1] * K, r: 70 * K };
    this.arena = arenaLayout(level, { practice, k: K });
    this.obstacles = this.arena.obstacles;
    this.zones = this.arena.zones;
    this.nav = buildNav(this.obstacles, (x, y, m = 0) => this.onPlat(x, y) && this.edgeDist(x, y) > m);
    this.layers = layers;
    this.quality = quality; // 'auto' | 'high' (3D render scale and detail; the HUD is always full resolution)
    this.w3d = layers?.gl ? createWorld3D(layers.gl, this) : null; // null: WebGL missing, draw in 2D
    if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') window.__eng = this; // dev inspection only
    this.fighters = [];
    this.bombs = [];
    this.explosions = [];
    this.particles = [];
    this.crates = [];
    this.texts = [];
    this.swings = [];
    this.knocks = []; // knockback chevrons following a fighter that was hit hard
    this.exits = []; // ring-out callouts at the lip
    this.board = { n: 0, prev: 0, t: 9 }; // mechanical scoreboard of opponents put out
    this.crowd = { side: 0, t: 9, big: false }; // which side of the stands is reacting
    this.time = lab ? lab.time || 40 : level.time;
    this.elapsed = 0;
    this.crateTimer = settings.powerupEvery * 0.6;
    this.shake = 0;
    this.cam = { x: 0, y: 0 };
    this.over = false;
    this.paused = false;

    this.score = 0;
    this.noise = (1 - settings.botAccuracy) * 150;
    this.kos = 0; // opponents knocked out by the team

    // Players: P1 (solo, or the co-op host) and, in co-op, P2 beside them.
    const slots = coop ? coop.players : [{ pid: 'p1', name: playerName, slot: 'P1' }];
    this.players = slots.map((sl, i) => {
      const n = slots.length;
      const p = this.addFighter({ name: sl.name || playerName || 'YOU', color: i ? '#ffb020' : '#00d2a0', team: 'player', x: n > 1 ? (i ? 95 : -95) : 0, y: this.plat.h * 0.27, speed: 250, hp: 100, r: 22, punchDmg: 12 });
      Object.assign(p, { pid: sl.pid, slot: sl.slot || `P${i + 1}`, variant: i ? 'p2' : null, inv: 1.5, face: { x: 0, y: -1 }, bombCd: 0, spawnT: practice ? null : 0.15 });
      p.stats = newStats();
      p.facts = newFacts();
      p.hist = [];
      p.lastOwnThrowT = -99;
      p.respawnTimer = 0;
      p.input = coop ? coop.inputs?.[sl.pid] || null : input;
      return p;
    });
    this.player = this.players[0];
    this.me = (coop && this.players.find((p) => p.pid === coop.me)) || this.player; // the fighter this device controls and frames
    // Solo keeps its familiar fields: the one player's stats and facts.
    this.stats = this.player.stats;
    this.facts = this.player.facts;
    if (practice) {
      this.practice = new Practice(this, onPractice);
      return;
    }
    const n = level.bots.length;
    level.bots.forEach((b, i) => {
      const t = BOT_TYPES[b.type];
      const ang = -Math.PI / 2 + (i - (n - 1) / 2) * 0.85;
      const x = Math.cos(ang) * this.plat.w * 0.3;
      const y = Math.sin(ang) * this.plat.h * 0.3;
      const bot = this.addFighter({ ...t, name: b.name, team: 'bot', type: b.type, x, y, speed: t.speed * settings.botSpeed });
      bot.home = { x, y };
    });
    // AI Lab: start beside the hurdle with a clear line to both bots, so the first choices come from how you play.
    if (lab) { this.player.x = -280; this.player.y = 160; }
    if (lab && this.players[1]) { this.players[1].x = 200; this.players[1].y = 175; } // co-op demo: P2 starts by the barrier
    for (const p of this.players) p.home = { x: p.x, y: p.y };
    if (coop) {
      for (const p of this.players) p.input?.bind?.(this, p); // the Lab's scripted teammate needs to see the fight
      if (coop.role === 'host') recordEvents(this);
      if (this.mirror) this.initMirror();
    }
  }

  addFighter(o) {
    const f = {
      id: `f${this.fighters.length}`, // same order on host and guest, so ids match
      ...o, vx: 0, vy: 0, kx: 0, ky: 0, hp: o.hp, maxHp: o.hp, r: o.r || 22,
      face: { x: 0, y: 1 }, move: { x: 0, y: 0 }, punchCd: 0, bombCd: rnd(0.5, 1.5), maxBombs: o.maxBombs || 1,
      frozen: 0, shield: 0, tripleT: 0, sticky: 0, ice: 0, falling: 0, dead: false, inv: 0,
      ai: {
        think: rnd(0, 0.4), move: { x: 0, y: 0 }, strafe: RNG() < 0.5 ? 1 : -1, path: null, plan: null, wind: null,
        rushes: [], retreats: [], blocked: [], lastFlankT: -99, lastSpaceT: -99, lastAngleT: -99, flankSeen: 0, spaceSeen: 0,
        obsBy: {}, target: null, // per player: what this bot has seen each of them do
      },
    };
    f.seed = RNG() * 10;
    f.lean = 0;
    f.windK = 0;
    f.spawnT = (o.team === 'bot' && o.type !== 'dummy') ? 0.3 + this.fighters.length * 0.12 : null;
    this.fighters.push(f);
    return f;
  }

  // ---------- loop ----------
  start() {
    this.running = true;
    this.last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      const raw = t - this.last;
      const dt = Math.min(0.033, raw / 1000);
      this.last = t;
      if (!this.paused && !this.over) this.w3d?.frame(raw);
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
  }

  // Release the 3D view's GPU resources (the page calls this when the fight view goes away).
  destroy() {
    this.stop();
    this.w3d?.dispose();
    this.w3d = null;
  }

  setPaused(p) {
    this.paused = p;
  }

  emit(name, data) {
    this.onEvent?.(name, data);
  }

  addParticle(p) {
    if (this.particles.length < (this.reduced ? MAX_PARTICLES / 2 : MAX_PARTICLES)) this.particles.push(p);
  }

  // ---------- update ----------
  rnd(a, b) {
    return a + this.rng() * (b - a);
  }

  update(dt) {
    if (this.mirror) { this.mirrorUpdate(dt); return; }
    if (this.hold) { this.updateEffects(dt); return; } // co-op: waiting for a teammate to reconnect
    RNG = this.rng;
    this.anim += dt;
    this.reveal = Math.min(1, this.reveal + dt / 0.8);
    if (this.intro > 0) {
      // Arena reveal before the fight: nothing moves and the clock does not run.
      this.intro -= dt;
      for (const p of this.players) p.input?.clearPresses();
      this.updateEffects(dt);
      if (this.intro <= 0) this.emit('fight');
      return;
    }
    this.elapsed += dt;
    if (!this.practice) {
      this.time -= dt;
      if (this.time <= 0) {
        this.time = 0;
        this.finish(false, this.lab ? 'Lab run finished.' : 'Time ran out.');
        return;
      }
    }

    this.recordHistory();
    this.updatePlayerInput();
    for (const f of this.fighters) if (f.team === 'bot' && f.type !== 'dummy' && !f.dead) this.botAI(f, dt);
    this.updateFighters(dt);
    this.updateBombs(dt);
    if (!this.practice && !this.lab) this.updateCrates(dt);
    this.updateEffects(dt);
    this.measure(dt);
    if (this.lab) {
      // AI Lab: knocked-out bots drop back in at their start, so the encounter keeps going.
      for (const f of this.fighters) {
        if (f.team === 'bot' && f.dead && f.reviveAt != null && this.elapsed >= f.reviveAt) {
          Object.assign(f, { dead: false, hp: f.maxHp, x: f.home.x, y: f.home.y, vx: 0, vy: 0, kx: 0, ky: 0, falling: 0, frozen: 0, inv: 1, reviveAt: null });
          f.ai.wind = null; f.ai.plan = null; f.ai.path = null;
          f.spawnT = this.anim;
        }
      }
    }
    if (this.practice) {
      // Practice: clock frozen, no respawn timer, no win/lose. Practice resets the exercise itself.
      this.practice.update(dt);
      return;
    }

    for (const p of this.players) {
      if (!p.dead || p.out || !(p.respawnTimer > 0)) continue;
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0) this.respawnPlayer(p);
    }
    if (!this.over && !this.lab && this.fighters.every((f) => f.team === 'player' || f.dead)) {
      this.finish(true, 'All bots knocked out!');
    }
  }

  // Round facts for the director and the coach. Every number is counted from what happened.
  measure(dt) {
    if (this.practice) return;
    for (const p of this.players) this.measureOne(p, dt);
  }

  measureOne(p, dt) {
    if (p.dead || p.falling > 0) return;
    const facts = p.facts;
    const pressured = this.fighters.some((f) => f.team === 'bot' && !f.dead && Math.hypot(f.x - p.x, f.y - p.y) < 140)
      || this.bombs.some((b) => !b.done && b.owner !== p && b.fuse < 1.1 && Math.hypot(b.x - p.x, b.y - p.y) < BLAST_R + p.r);
    if (pressured) facts.pressureTime += dt;
    let inStairs = false;
    for (const z of this.zones) {
      const inside = Math.abs(p.x - z.x) < z.w / 2 && Math.abs(p.y - z.y) < z.h / 2;
      if (!inside) continue;
      if (z.kind === 'stairs') inStairs = true;
      if (z.kind === 'lane') facts.laneTime += dt;
      if (z.kind === 'walkway') facts.flankTime += dt;
    }
    if (inStairs && !p.wasOnStairs) facts.stairsVisits++;
    p.wasOnStairs = inStairs;
  }

  // Same handlers for keyboard, touch and gamepad: the InputManager merges them.
  updatePlayerInput() {
    for (const p of this.players) {
      const inp = p.input;
      if (!inp || this.practice?.locked || p.out) {
        p.move = { x: 0, y: 0 };
        inp?.clearPresses();
        continue;
      }
      const m = inp.move();
      p.move = m;
      if (Math.hypot(m.x, m.y) > 0.2) p.face = norm(m.x, m.y);
      if (inp.take('bomb')) this.throwBomb(p);
      if (inp.take('punch')) this.punch(p);
    }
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
      // Lean: how far the wanted sideways speed differs from the current one (a change of direction).
      // A bot running a flank route leans hard into it, so the route shows in how it moves.
      const flank = f.ai?.plan?.kind === 'flank' ? Math.sign(mx || f.vx) * 0.8 : 0;
      const want = flank || (mx * f.speed - f.vx) / (f.speed || 1);
      f.lean += (clamp(want, -1, 1) - f.lean) * (1 - Math.exp(-10 * dt));
      // Substeps so a hard knock can't carry a fighter through a thin railing in one frame.
      const sx = (f.vx + f.kx) * dt;
      const sy = (f.vy + f.ky) * dt;
      const n = this.obstacles.length ? Math.max(1, Math.ceil(Math.hypot(sx, sy) / 4)) : 1;
      for (let k = 0; k < n; k++) {
        f.x += sx / n;
        f.y += sy / n;
        this.collideObstacles(f);
      }
      // Dust kicks up behind a fighter sliding from a big hit, so the recoil reads at a glance.
      if (Math.hypot(f.kx, f.ky) > 260 && RNG() < 0.5) {
        this.addParticle({ x: f.x + rnd(-6, 6), y: f.y + f.r * 0.8, vx: -f.kx * 0.1, vy: -f.ky * 0.1, life: 0.35, color: 'rgba(240,230,210,0.7)', size: rnd(3, 6) });
      }
      if (!this.onPlat(f.x, f.y)) {
        f.falling = 0.001;
        this.ringOut(f);
        this.emit('ringout', { player: f === this.me, fid: f.id, x: f.x, y: f.y });
        if (f.team === 'player' && !this.practice) f.stats.falls++;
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
          // Practice dummies can't be shoved by walking into them, only by hits.
          const wa = a.type === 'dummy' ? 0 : b.type === 'dummy' ? 1 : 0.5;
          const push = min - d;
          a.x -= n.x * push * wa; a.y -= n.y * push * wa;
          b.x += n.x * push * (1 - wa); b.y += n.y * push * (1 - wa);
        }
      }
    }
    for (const f of alive) this.collideObstacles(f);
  }

  // Solid objects stop fighters (no jumping in this game). Velocity into the object is removed,
  // so a fighter knocked into a blocker stops against it instead of sliding through.
  collideObstacles(f) {
    for (const o of this.obstacles) {
      const h = pushOut(f.x, f.y, f.r, o);
      if (!h) continue;
      f.x += h.nx * h.pen;
      f.y += h.ny * h.pen;
      const vn = f.vx * h.nx + f.vy * h.ny;
      if (vn < 0) { f.vx -= vn * h.nx; f.vy -= vn * h.ny; }
      const kn = f.kx * h.nx + f.ky * h.ny;
      if (kn < 0) { f.kx -= kn * h.nx * 1.3; f.ky -= kn * h.ny * 1.3; }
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
        // A bomb lower than an object's top bounces off it (tall blockers catch every throw).
        for (const o of this.obstacles) {
          if (b.z >= o.height) continue;
          const h = pushOut(b.x, b.y, 10, o);
          if (!h) continue;
          b.x += h.nx * h.pen;
          b.y += h.ny * h.pen;
          const vn = b.vx * h.nx + b.vy * h.ny;
          if (vn < 0) { b.vx -= 1.45 * vn * h.nx; b.vy -= 1.45 * vn * h.ny; }
          if (!b.blockedBy) {
            b.blockedBy = o;
            if (b.owner?.team === 'player' && !this.practice) b.owner.facts.playerBombsBlocked++;
            if (b.owner && b.owner.team === 'bot' && (b.owner.type === 'grunt' || b.owner.type === 'bomber')) {
              this.aiNote(b.owner, 'result', `${b.owner.name}'s bomb bounced off ${o.label}.`, { action: 'bomb-blocked', obstacle: o.id });
            }
          }
        }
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
          this.practice?.onBombLost(b);
          continue;
        }
      }
      const before = b.fuse;
      b.fuse -= dt;
      if (before > WARN_AT && b.fuse <= WARN_AT) this.emit('warn', { x: b.x, y: b.y });
      if (b.fuse <= 0) this.explode(b);
    }
    this.bombs = this.bombs.filter((b) => !b.done);
  }

  updateCrates(dt) {
    this.crateTimer -= dt;
    if (this.crateTimer <= 0 && this.crates.length < 3) {
      this.crateTimer = this.settings.powerupEvery * rnd(0.8, 1.3);
      const types = Object.keys(POWERUPS);
      // Never inside or against an object, and always reachable on foot from the respawn point.
      for (let i = 0; i < 12; i++) {
        const x = rnd(-0.38, 0.38) * this.plat.w;
        const y = rnd(-0.36, 0.36) * this.plat.h;
        if (insideAny(x, y, this.obstacles, 36) || !findPath(this.nav, this.arena.respawn, { x, y })) continue;
        this.crates.push({ id: ++this.vid, x, y, type: types[Math.floor(RNG() * types.length)], t: 0 });
        break;
      }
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
    for (const im of this.impacts) im.t += dt;
    this.impacts = this.impacts.filter((im) => im.t < IMPACT_LIFE);
    for (const g of this.ghosts) g.t += dt;
    this.ghosts = this.ghosts.filter((g) => g.t < 0.7);
    for (const s of this.swings) { if (s.hold > 0) s.hold -= dt; else s.t += dt; }
    for (const k of this.knocks) k.t += dt;
    this.knocks = this.knocks.filter((k) => k.t < KNOCK_LIFE && !k.f.dead);
    for (const e of this.exits) e.t += dt;
    this.exits = this.exits.filter((e) => e.t < EXIT_LIFE);
    this.board.t += dt;
    if (this.lastStand) this.lastStand.t += dt;
    this.crowd.t += dt;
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
      id: ++this.vid,
      x: f.x + f.face.x * (f.r + 6), y: f.y + f.face.y * (f.r + 6), z: 24,
      vx: f.face.x * speed + f.vx * 0.3, vy: f.face.y * speed + f.vy * 0.3, vz: 300,
      fuse: FUSE, owner: f, type, stuck: null, born: this.elapsed,
    });
    f.bombCd = 0.3;
    f.throwT = this.anim; // the throwing hand is drawn at the spawn point on this frame
    this.emit('throw', { player: f === this.me, fid: f.id });
    if (f.team === 'player' && !this.practice) f.stats.bombsThrown++;
    if (f.team === 'player') f.lastOwnThrowT = this.elapsed;
    return true;
  }

  punch(f) {
    if (f.dead || f.falling > 0 || f.frozen > 0 || f.punchCd > 0) return;
    f.punchCd = 0.42;
    const sw = { id: ++this.vid, f, t: 0, hold: 0 };
    this.swings.push(sw);
    if (f.team === 'player' && !this.practice) f.stats.punches++;
    const range = f.r + 40;
    let landed = false;
    const struck = [];
    for (const g of this.fighters) {
      if (g === f || g.dead || g.falling > 0 || g.team === f.team) continue;
      const dx = g.x - f.x;
      const dy = g.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d < range + g.r * 0.5) {
        const dot = (dx * f.face.x + dy * f.face.y) / (d || 1);
        if (dot > 0.2 && !firstBlocker(f, g, this.obstacles)) { // a punch needs a clear line
          landed = true;
          struck.push(g);
          // Impact star where the glove meets the target, on the same frame as the hit.
          this.impacts.push({ id: ++this.vid, x: g.x - (dx / (d || 1)) * g.r * 0.8, y: g.y - (dy / (d || 1)) * g.r * 0.8, t: 0, big: f.type === 'boss', dir: norm(dx, dy) });
          this.hit(g, f, f.punchDmg || 11, norm(dx, dy), f.punchForce || 480, 'punch');
        }
      }
    }
    // Contact pose: on a landed punch the attacker holds full reach for a beat; a miss swishes and recovers.
    sw.miss = !landed;
    if (landed) { sw.t = 0.17; sw.hold = 0.08; } // snap to full reach and hold the contact pose
    this.emit(landed ? 'punchHit' : 'punchMiss', { player: f === this.me, fid: f.id });
    if (f === this.player) this.practice?.onPunch(landed);
    if (f.team === 'bot' && (f.type === 'grunt' || f.type === 'bomber') && !this.practice) {
      const hitP = struck.find((g) => g.team === 'player');
      const aimed = hitP || f.ai?.target || this.player;
      if (hitP) hitP.facts.botPunchHits++;
      this.aiNote(f, 'result', hitP ? `${f.name}'s punch landed on ${this.who(hitP)}.` : `${f.name}'s punch missed: ${this.who(aimed)} ${this.coop ? 'was' : 'were'} out of reach.`, { action: hitP ? 'punch-hit' : 'punch-miss', ...this.pidOf(aimed) });
    }
  }

  explode(b) {
    b.done = true;
    const R = b.type === 'ice' ? BLAST_R + 15 : BLAST_R;
    this.explosions.push({ id: ++this.vid, x: b.x, y: b.y, t: 0, R, type: b.type });
    this.emit('blast', { x: b.x, y: b.y });
    const col = b.type === 'ice' ? ['#bdf4ff', '#5bc0eb'] : ['#ffd166', '#ff6b35', '#ef476f'];
    const n = this.explosions.length > 2 ? 10 : 20; // fewer sparks when blasts pile up
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2);
      const s = rnd(80, 420);
      this.addParticle({ x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.3, 0.7), color: col[i % col.length], size: rnd(3, 7) });
    }
    if (!this.reduced) this.shake = Math.max(this.shake, 12);
    const hitList = [];
    const botBomb = b.owner && b.owner.team === 'bot' && (b.owner.type === 'grunt' || b.owner.type === 'bomber') && !this.practice;
    let note = null;
    let noteP = null;
    for (const f of this.fighters) {
      if (f.dead || f.falling > 0) continue;
      const d = dist(f, b);
      if (d < R + f.r) {
        // Cover: a blocker between the blast and the fighter takes the blast.
        const cover = firstBlocker(b, f, this.obstacles, { only: (o) => o.cover });
        if (cover) {
          if (f.team === 'player') {
            this.text(f.x, f.y - f.r - 26, 'COVER!', '#74b9ff');
            if (b.owner?.team !== 'player' && !this.practice) f.facts.coverSaves++;
            if (botBomb && !note) { note = `${cover.label[0].toUpperCase() + cover.label.slice(1)} blocked ${b.owner.name}'s blast${this.coop ? ` at ${this.who(f)}` : ''}.`; noteP = f; }
          }
          continue;
        }
        if (f.team === 'player' && botBomb && f.inv <= 0) { f.facts.botBombHits++; note = `${b.owner.name}'s bomb hit ${this.who(f)}.`; noteP = f; }
        const k = 1 - d / (R + f.r);
        const dir = d > 1 ? norm(f.x - b.x, f.y - b.y) : norm(rnd(-1, 1), rnd(-1, 1));
        hitList.push(f);
        this.hit(f, b.owner, 44 * k + 8, dir, 720 * k + 160, 'bomb');
        if (b.type === 'ice' && !f.dead) f.frozen = Math.max(f.frozen, 1.2 + 2 * k);
      }
    }
    for (const o of this.bombs) if (!o.done && o !== b && dist(o, b) < R) o.fuse = Math.min(o.fuse, 0.1);
    this.practice?.onExplode(b, hitList);
    if (botBomb) {
      const aimed = noteP || b.owner.ai?.target || this.player;
      this.aiNote(b.owner, 'result', note || `${b.owner.name}'s bomb missed ${this.who(aimed)}.`, { action: note?.includes('bomb hit') ? 'bomb-hit' : note ? 'bomb-covered' : 'bomb-miss', ...this.pidOf(aimed) });
    }
  }

  hit(f, by, dmg, dir, force, kind) {
    if (f.inv > 0 || f.dead) return;
    if (f.shield > 0) {
      const ab = Math.min(f.shield, dmg);
      f.shield -= ab;
      dmg -= ab;
    }
    f.hp -= dmg;
    if (this.practice && f.type === 'dummy') f.hp = Math.max(1, f.hp); // dummies only leave by ring-out
    if (!f.anchored) {
      f.kx += dir.x * force;
      f.ky += dir.y * force;
    }
    f.lastHitKind = kind;
    f.hitT = this.anim;
    f.recoil = dir;
    if (by && by !== f) { f.lastHitBy = by; f.lastHitAt = this.elapsed; } // credit for a ring-out
    if (!f.anchored && force >= 150) {
      // Floppy reaction (drawing only): popped off the floor, tumbling with the hit; a big blast flips them.
      f.flop = { t: this.anim, amp: Math.min(1.8, force / 480), dir };
      this.emit('oof', { type: f.type, player: f === this.me, big: force >= 600 });
    }
    if (!f.anchored && force >= 300) {
      this.knocks = this.knocks.filter((k) => k.f !== f);
      this.knocks.push({ id: ++this.vid, f, dir, t: 0, color: kind === 'bomb' ? '#ffb347' : '#ffffff' });
    }
    if (f === this.me && dmg > 0) this.emit('hurt');
    if (dmg > 0) this.text(f.x, f.y - f.r - 20, `-${Math.round(dmg)}`, '#ff7675');
    this.practice?.onHit(f, by, kind);
    if (this.practice) {
      if (f.hp <= 0) this.ko(f, kind);
      return; // practice never awards points or records stats
    }
    if (by?.team === 'player' && f.team !== 'player') {
      by.stats.damageDealt += dmg;
      if (kind === 'bomb') by.stats.bombHits++;
      else by.stats.punchHits++;
      this.score += Math.round(dmg);
    }
    if (f.team === 'player') {
      f.stats.damageTaken += dmg;
      if (by === f) f.stats.selfHits++;
    }
    if (f.hp <= 0) this.ko(f, kind);
  }

  ko(f, cause) {
    if (f.dead) return;
    f.dead = true;
    if (cause !== 'fall') {
      // Knockout: the fighter tumbles away in the direction of the last hit, then pops.
      this.emit('ko', { player: f === this.me, fid: f.id });
      this.ghosts.push({ id: ++this.vid, variant: f.variant, kind: kindOf(f), x: f.x, y: f.y, r: f.r, face: { ...f.face }, dir: f.recoil || { x: 0, y: 1 }, t: 0, color: f.color });
    }
    // A ring-out already had its burst and callout at the lip (ringOut), so it gets no second pop here.
    if (cause !== 'fall') for (let i = 0; i < 14; i++) {
      const a = rnd(0, Math.PI * 2);
      this.addParticle({ x: f.x, y: f.y, vx: Math.cos(a) * rnd(60, 260), vy: Math.sin(a) * rnd(60, 260), life: 0.6, color: f.color, size: 5 });
    }
    if (this.practice) {
      this.practice.onOut(f, cause); // no lives lost, no points
      return;
    }
    if (this.lab) {
      // AI Lab: nothing is lost or scored; everyone comes back so the encounter continues.
      if (f.team === 'player') { f.respawnTimer = 1; this.text(f.x, f.y - 30, cause === 'fall' ? 'FELL OFF!' : 'KO!', '#ff7675'); }
      else { f.reviveAt = this.elapsed + 1.2; this.aiNote(f, 'result', `${f.name} was ${cause === 'fall' ? 'rung out' : 'knocked out'} and drops back in.`, { action: 'out' }); }
      return;
    }
    if (f.team === 'player') {
      f.stats.livesLost++;
      if (cause === 'fall' && this.elapsed - f.lastOwnThrowT < 2.5) f.facts.edgeLossAfterThrow++;
      if (cause === 'bomb') f.stats.deathsByBomb++;
      if (cause === 'punch') f.stats.deathsByPunch++;
      if (cause !== 'fall') this.text(f.x, f.y - 30, 'KO!', '#ff7675');
      if (!this.coop) {
        // Solo: three lives, the one you are on included.
        this.lives--;
        if (this.lives <= 0) this.finish(false, cause === 'fall' ? 'You fell off the arena on your last life.' : 'You were knocked out on your last life.');
        else f.respawnTimer = 1.2;
      } else {
        // Co-op: the team shares a pool of respawns. With none left, a knocked-out player sits out;
        // the round is lost when both players are out.
        if (this.lives > 0) { this.lives--; f.respawnTimer = 1.2; } else { f.out = true; this.text(f.x, f.y - 50, `${f.slot} OUT`, '#ff7675'); }
        if (this.players.every((p) => p.out || (p.dead && !(p.respawnTimer > 0)))) this.finish(false, 'Both players were knocked out with no team lives left.');
      }
    } else {
      this.kos++;
      const by = f.lastHitBy?.team === 'player' && this.elapsed - (f.lastHitAt ?? -99) < 4 ? f.lastHitBy : this.coop ? null : this.player;
      if (by) by.stats.kos++;
      const pts = 150 * this.level.n;
      this.score += pts;
      this.board = { n: this.kos, prev: this.kos - 1, t: 0 };
      this.emit('flip');
      const ex = cause === 'fall' && this.exits.find((e) => e.f === f);
      if (ex) this.text(ex.x - ex.dir.x * 30, ex.y - ex.dir.y * 30 - 50, `+${pts}`, '#ffeaa7'); // over the lip they went off
      else if (cause === 'fall') this.text(f.x, f.y - 30, `+${pts}`, '#ffeaa7');
      else this.text(f.x, f.y - 30, `KO +${pts}`, '#ffeaa7');
      // Volcano: the last opponent standing gets a white spotlight and a low horn as they step up.
      const standing = this.fighters.filter((b) => b.team === 'bot' && !b.dead);
      if (this.themeId === 'volcano' && standing.length === 1 && !this.lab) {
        this.lastStand = { f: standing[0], t: 0 };
        this.emit('lastStand');
      }
    }
  }

  // The moment a fighter goes over the lip: burst at the exit point, a callout with the direction and
  // who knocked them off (the last fighter to hit them in the past 3 s), and the near side of the stands reacts.
  ringOut(f) {
    const sp = Math.hypot(f.vx + f.kx, f.vy + f.ky);
    const dir = sp > 30 ? norm(f.vx + f.kx, f.vy + f.ky) : norm(f.x, f.y);
    const by = f.lastHitBy && f.lastHitBy !== f && this.elapsed - f.lastHitAt < 3 ? f.lastHitBy : null;
    const ex = { id: ++this.vid, f, x: f.x, y: f.y, dir, t: 0, name: f.name, byName: by ? by.name : null, byColor: by ? by.color : null, player: f.team === 'player', color: f.color };
    ex.tx = f.x - dir.x * 122; ex.ty = f.y - dir.y * 84;
    this.exits.push(ex);
    if (f.team === 'player') f.lastExit = { x: f.x, y: f.y };
    const cols = f.team === 'player' ? ['#ff5d5d', '#ffffff'] : ['#ffe066', '#ffffff', f.color];
    for (let i = 0; i < 16; i++) {
      const a = Math.atan2(dir.y, dir.x) + rnd(-1.1, 1.1);
      const s = rnd(140, 420);
      this.addParticle({ x: f.x, y: f.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.25, 0.55), color: cols[i % cols.length], size: rnd(2.5, 5) });
    }
    if (!this.reduced) this.shake = Math.max(this.shake, f.team === 'player' ? 6 : 9);
    this.crowd = { side: f.x < 0 ? -1 : 1, t: 0, big: f.team !== 'player' };
    this.emit(f.team === 'player' ? 'crowdOoh' : 'crowdCheer');
  }

  respawnPlayer(p = this.player) {
    p.lastExit = null;
    const at = this.spawnPointFor(p);
    Object.assign(p, {
      dead: false, hp: p.maxHp, x: at.x, y: at.y, vx: 0, vy: 0, kx: 0, ky: 0, falling: 0, frozen: 0, inv: 2,
      shield: 0, tripleT: 0, sticky: 0, ice: 0,
    });
    p.spawnT = this.anim;
    this.emit('respawn', { player: p === this.me, fid: p.id });
    this.text(at.x, at.y - 40, 'RESPAWN', '#55efc4');
  }

  applyPowerup(f, type) {
    if (type === 'triple') f.tripleT = 12;
    if (type === 'sticky') { f.sticky = 3; f.ice = 0; }
    if (type === 'ice') { f.ice = 3; f.sticky = 0; }
    if (type === 'health') f.hp = Math.min(f.maxHp, f.hp + 50);
    if (type === 'shield') f.shield = 50;
    this.text(f.x, f.y - 40, POWERUPS[type].label, '#ffeaa7');
    this.emit('pickup', { player: f === this.me, fid: f.id });
    if (f.team === 'player' && !this.practice) {
      f.stats.powerups++;
      this.score += 25;
    }
  }

  finish(won, reason) {
    if (this.over) return;
    this.over = true;
    const timeBonus = won ? Math.round(this.time * 3 * this.level.n) : 0;
    const livesBonus = won ? this.lives * 100 : 0;
    this.score += timeBonus + livesBonus;
    const roundFacts = (fa) => ({ ...fa, elapsed: Math.round(this.elapsed * 10) / 10, pressureTime: Math.round(fa.pressureTime * 10) / 10, laneTime: Math.round(fa.laneTime), flankTime: Math.round(fa.flankTime) });
    const roundStats = (st) => ({ ...st, timeLeft: Math.round(this.time), timeUsed: Math.round(this.level.time - this.time), damageDealt: Math.round(st.damageDealt), damageTaken: Math.round(st.damageTaken) });
    // Team numbers: counts add up; time under pressure is the players' average, so it stays a share of the round.
    const sum = (key, pick) => this.players.reduce((a, p) => a + (pick(p)[key] || 0), 0);
    const teamStats = Object.fromEntries(Object.keys(this.stats).map((k) => [k, sum(k, (p) => p.stats)]));
    teamStats.kos = this.kos;
    const teamFacts = Object.fromEntries(Object.keys(this.facts).map((k) => [k, sum(k, (p) => p.facts)]));
    teamFacts.pressureTime /= this.players.length;
    const result = {
      won, reason, score: this.score, timeBonus, livesBonus, lives: this.lives, lab: !!this.lab, seed: this.seed,
      stats: roundStats(teamStats), facts: roundFacts(teamFacts), aiLog: this.aiLog.slice(),
    };
    if (this.coop) result.players = this.players.map((p) => ({ pid: p.pid, slot: p.slot, name: p.name, stats: roundStats({ ...p.stats }), facts: roundFacts({ ...p.facts }) }));
    if (this.lab) {
      this.emit('win');
      this.endTimer = setTimeout(() => this.onEnd(result), 300);
      return;
    }
    this.emit(won ? 'win' : 'lose');
    this.endTimer = setTimeout(() => this.onEnd(result), 1300);
  }

  // ---------- bot AI: see tactics.js (mixed in below) ----------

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
    this.texts.push({ id: ++this.vid, x, y, t, color, life: 1 });
  }

  // ---------- drawing ----------
  // Landscape: the whole arena is fitted between the HUD columns, so every edge stays on screen.
  // Portrait: the camera follows the player (the page also suggests turning the phone).
  layout(cw, ch) {
    const { w, h } = this.plat;
    const ins = this.insets;
    if (cw < ch) return { portrait: true, s: Math.min(cw, ch) / 620 };
    const top = ins.t + (this.practice ? 74 : 10);
    const bottom = ins.b + 8;
    const availH = ch - top - bottom;
    // Keep the arena between the HUD columns and, on touch, between the thumb controls.
    const L = Math.max(ins.l, this.reserve.l);
    const R = Math.max(ins.r, this.reserve.r);
    const availW = Math.min((cw - ins.l - ins.r) * 0.74, cw - L - R);
    // Tilted camera: the floor takes h * TILT of screen height, plus the side face below and headroom
    // above the far edge for fighters standing there.
    // 3D: leave room under the near edge for the lip and the drop below it.
    const head = 44;
    const lip = this.w3d ? 120 : LIP_S;
    const s = Math.min(availH / (h * TILT + lip + head), availW / (w + 30), 1.3);
    return { portrait: false, s, availW, availH, midX: L + (cw - L - R) / 2, midY: top + availH / 2, wholeY: (lip - head) / 2 / TILT };
  }

  spawnPointFor(f) {
    if (this.lab) return f.home;
    const r = this.arena.respawn;
    return f.slot === 'P2' ? { x: r.x + 70, y: r.y } : r;
  }

  // Co-op: a player who left (or did not come back in time) sits out the rest of the round.
  dropPlayer(p, why) {
    if (!p || p.out || this.over) return;
    p.out = true;
    p.input = null;
    p.move = { x: 0, y: 0 };
    if (!p.dead) { p.dead = true; this.text(p.x, p.y - 40, `${p.slot} LEFT`, '#ff7675'); }
    p.respawnTimer = 0;
    this.aiNote(null, 'result', why, { action: 'left', ...this.pidOf(p) });
    if (this.players.every((q) => q.out || (q.dead && !(q.respawnTimer > 0)))) this.finish(false, why);
  }

  // How the AI log names a player: "you" solo, "Name (P1)" in co-op (both players read the same log).
  who(p, cap = false) {
    if (!p) return cap ? 'Someone' : 'someone';
    if (!this.coop) return cap ? 'You' : 'you';
    return `${p.name} (${p.slot})`;
  }

  pidOf(p) {
    return p?.pid ? { pid: p.pid, slot: p.slot } : {};
  }

  // The most pressing danger to fighter f: a bomb about to go off near them, then a bot winding up on
  // them, then the nearest bot within reach. Sticky, so the camera does not flick between two bots.
  threatTo(f) {
    if (!f || f.dead) return null;
    let best = null;
    let bs = Infinity;
    for (const b of this.bombs) {
      if (b.done || b.fuse > 1.6) continue;
      const d = Math.hypot(b.x - f.x, b.y - f.y);
      if (d < BLAST_R + 170 && d < bs) { bs = d; best = { x: b.x, y: b.y, bomb: b }; }
    }
    if (best) return best;
    const cur = this.camThreat?.of === f ? this.camThreat.f : null;
    for (const g of this.fighters) {
      if (g.team === f.team || g.dead || g.falling > 0 || this.spawnK(g) < 0) continue;
      let d = Math.hypot(g.x - f.x, g.y - f.y);
      if (g.windK > 0.1 && d < 520) d *= 0.4; // winding up on you: that is the threat
      if (g === cur) d *= 0.8; // keep the current one unless another is clearly closer
      if (d < 640 && d < bs) { bs = d; best = g; }
    }
    this.camThreat = best && !best.bomb ? { of: f, f: best } : null;
    return best;
  }

  // 3D framing points: me (or where I respawn), the threat, and the drop beside either if they are near the rim.
  camPoints() {
    const me = this.me || this.player;
    const pts = [];
    const live = !me.dead && me.falling === 0 && this.spawnK(me) >= 0;
    pts.push(live ? me : this.spawnPointFor(me));
    const th = live ? this.threatTo(me) : null;
    if (th) pts.push(th);
    for (const f of [live ? me : null, th && !th.bomb ? th : null]) {
      if (!f) continue;
      const e = this.nearEdge(f.x, f.y);
      if (e.d > 230) continue;
      // Reveal the lip, the platform side and the water below it: further past a near edge (the drop
      // shows under it), less past the far edge (the water already shows above it).
      const past = e.n.y > 0.5 ? 170 : e.n.y < -0.5 ? 50 : 115;
      pts.push({ x: f.x + e.n.x * (e.d + past), y: f.y + e.n.y * (e.d + past) });
    }
    return pts;
  }

  // Nearest platform edge from (x, y): distance and the outward direction.
  nearEdge(x, y) {
    const hw = this.plat.w / 2;
    const hh = this.plat.h / 2;
    const c = [[hw - x, 1, 0], [hw + x, -1, 0], [hh - y, 0, 1], [hh + y, 0, -1]].sort((a, b) => a[0] - b[0])[0];
    return { d: c[0], n: { x: c[1], y: c[2] } };
  }

  // Landscape camera: frames the action (every fighter still in play, fresh ring-outs, the respawn spot)
  // and zooms out as far as the whole arena, so fighters stay big on a phone and no opponent is off screen.
  frameCam(Lo) {
    const { w, h } = this.plat;
    const whole = Lo.s;
    let tx = 0;
    let ty = Lo.wholeY;
    let ts = whole;
    let box = null;
    // 2D frames every fighter. 3D frames what this device's player needs to read: their own fighter,
    // the immediate threat and the nearest dangerous edge (other fighters get an arrow at the screen edge).
    const pts = this.w3d ? this.camPoints() : this.fighters.filter((f) => !f.dead && f.falling === 0 && this.spawnK(f) >= 0);
    const me = this.me || this.player;
    if (!this.w3d && (me.dead || me.falling > 0)) pts.push(this.spawnPointFor(me));
    for (const ex of this.exits) {
      if (ex.t >= (this.w3d ? 1.6 : 1.2)) continue; // 3D: hold the drop in frame until the ripple reaches the buoys
      if (this.w3d && !me.dead && Math.hypot(ex.x - me.x, ex.y - me.y) > 800 && ex.f !== me) continue; // far away: its arrow is enough
      pts.push(ex);
      // 3D: keep the drop below the lip in frame (down to the water), except over the far edge.
      if (this.w3d && ex.dir.y > -0.5) pts.push({ x: ex.x + ex.dir.x * 60, y: ex.y + 150 });
    }
    const focus = this.practice?.focus();
    if (focus) pts.push(focus);
    if (this.intro <= 0 && pts.length) {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      // 3D: perspective makes near fighters bigger, so keep more room below them.
      const up = (this.w3d ? 125 : 115) / TILT; // room above for bodies, labels and tags
      const down = (this.w3d ? 110 : 75) / TILT; // room below for feet, shadows and the lip
      const mx = this.w3d ? 120 : 160;
      const x0 = Math.min(...xs) - mx;
      const x1 = Math.max(...xs) + mx;
      const y0 = Math.min(...ys) - up;
      const y1 = Math.max(...ys) + down;
      // The 3D view zooms in further: perspective already shows the arena around the action.
      ts = Math.max(whole, Math.min(Lo.availW / (x1 - x0), Lo.availH / ((y1 - y0) * TILT), whole * (this.w3d ? CAM_ZOOM_3D : CAM_ZOOM), 1.3));
      tx = (x0 + x1) / 2;
      ty = (y0 + y1) / 2;
      box = { x0, x1, y0, y1 };
      // Don't drift past the arena: keep the view inside its edges (with the lip) when it is smaller.
      const hw = Lo.availW / (2 * ts);
      const hh = Lo.availH / (2 * ts * TILT);
      const X = w / 2 + 40;
      const Y0 = -h / 2 - 90 / TILT;
      const Y1 = h / 2 + (this.w3d ? 330 : (LIP_S + 30) / TILT);
      tx = hw >= X ? 0 : Math.max(-X + hw, Math.min(X - hw, tx));
      ty = 2 * hh >= Y1 - Y0 ? Lo.wholeY : Math.max(Y0 + hh, Math.min(Y1 - hh, ty));
    }
    const c = this.camL || (this.camL = { x: tx, y: ty, s: ts, hold: 0 });
    if (!this.w3d) {
      const k = this.reduced ? 0.25 : 0.07;
      c.x += (tx - c.x) * k;
      c.y += (ty - c.y) * k;
      c.s += (ts - c.s) * k;
      return c;
    }
    // 3D: a steady camera. It does not chase small moves: it holds still while the player lines up a
    // punch or throw, pulls back promptly when fighters separate (so nobody leaves the frame), and only
    // pushes back in slowly once they have stayed close for a moment.
    const p = this.me || this.player;
    const aiming = (p.throwT != null && this.anim - p.throwT < 0.45) || this.swings.some((sw) => sw.f === p) || this.bombs.some((b) => b.owner === p && !b.done && b.z > 0);
    const dtc = Math.min(0.1, Math.max(0, this.anim - (c.t ?? this.anim)));
    c.t = this.anim;
    const rate = (r) => (this.reduced ? 0.25 : 1 - Math.exp(-r * dtc));
    if (ts < c.s * 0.995) {
      c.hold = 0;
      c.s += (ts - c.s) * rate(5.5); // pull back: fighters are separating
    } else if (ts > c.s * 1.08) {
      c.hold += dtc;
      if (c.hold > 0.7 && !aiming) c.s += (ts - c.s) * rate(1.4); // push in, gently
    } else c.hold = 0;
    // Pan only as far as needed to keep everything framed (the centre may sit anywhere that still fits
    // the action), then drift back toward the middle of the action slowly, and not at all while aiming.
    const hwv = Lo.availW / (2 * c.s);
    const hhv = Lo.availH / (2 * c.s * TILT);
    let wx = tx;
    let wy = ty;
    if (box) {
      // Allowed centres: everything still fits, and the centre stays within a small dead zone of the
      // action's middle (so the action never drifts to one side of the screen).
      const zx = hwv * 0.18;
      const zy = hhv * 0.18;
      const fit = (v, lo, hi, mid) => (lo > hi ? mid : Math.max(lo, Math.min(hi, v)));
      wx = fit(c.x, Math.max(box.x1 - hwv, tx - zx), Math.min(box.x0 + hwv, tx + zx), tx);
      wy = fit(c.y, Math.max(box.y1 - hhv, ty - zy), Math.min(box.y0 + hhv, ty + zy), ty);
    }
    c.x += (wx - c.x) * rate(7);
    c.y += (wy - c.y) * rate(7);
    // Then settle on the middle: slowly, and slower still while the player lines up a punch or throw.
    const settle = rate(aiming ? 0.25 : 0.8);
    c.x += (tx - c.x) * settle;
    c.y += (ty - c.y) * settle;
    return c;
  }

  spawnK(f) {
    if (f.spawnT == null) return 1;
    return (this.anim - f.spawnT) / 0.4; // < 0: not arrived yet, 0..1: dropping in
  }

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
    if (this.w3d) { this.render3d(cw, ch, dpr); return; }
    const L = this.layout(cw, ch);
    let s = L.s;
    let ox;
    let oy;
    if (L.portrait) {
      const p = this.me || this.player;
      let tx = p.dead ? 0 : p.x * 0.7;
      let ty = p.dead ? 0 : p.y * 0.7;
      const focus = this.practice?.focus();
      if (focus) {
        tx = ((p.dead ? focus.x : p.x) + focus.x) / 2;
        ty = ((p.dead ? focus.y : p.y) + focus.y) / 2;
      }
      this.cam.x += (tx - this.cam.x) * 0.08;
      this.cam.y += (ty - this.cam.y) * 0.08;
      ox = cw / 2 - this.cam.x * s;
      oy = ch / 2 + (this.practice ? Math.min(36, ch * 0.05) : 0) - this.cam.y * s * TILT;
    } else {
      const c = this.frameCam(L);
      s = c.s;
      ox = L.midX - c.x * s;
      oy = L.midY - c.y * s * TILT;
    }
    this.viewS = s;
    const shake = this.reduced ? 0 : this.shake;
    ox += (Math.random() * 2 - 1) * shake; // cosmetic: kept out of the seeded gameplay randomness
    oy += (Math.random() * 2 - 1) * shake;

    drawBackdrop(ctx, this.theme, this.themeId, cw, ch, dpr, this.anim, this.reduced, this.crowd);
    // Floor space: y is foreshortened so the camera looks down at an angle (see view.js).
    ctx.setTransform(dpr * s, 0, 0, dpr * s * TILT, dpr * ox, dpr * oy);

    const alive = this.fighters.filter((f) => !f.dead);
    // Fighters falling off the back edge drop behind the platform.
    const behind = alive.filter((f) => f.falling > 0 && f.y < -this.plat.h / 2 + 4);
    for (const f of behind) this.drawFighter(ctx, f);
    drawArena(ctx, this.theme, this.themeId, this.plat, this.anim, s, this.reveal, this.reduced);
    this.practice?.drawFloor(ctx);
    if (this.reveal > 0.6) drawZones(ctx, this.themeId, this.zones, 1 / s, this.anim);
    for (const cr of this.crates) this.drawCrate(ctx, cr);
    if (this.lastStand && this.lastStand.t < 2.6 && !this.lastStand.f.dead) {
      // A cool white spotlight pool under the final opponent (never red or orange, those mean danger).
      const ls = this.lastStand;
      const a = Math.min(1, ls.t / 0.3) * (ls.t > 2 ? (2.6 - ls.t) / 0.6 : 1);
      const g = ctx.createRadialGradient(ls.f.x, ls.f.y, 4, ls.f.x, ls.f.y, 90);
      g.addColorStop(0, `rgba(220,245,255,${0.8 * a})`);
      g.addColorStop(1, 'rgba(220,245,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(ls.f.x, ls.f.y, 90, 60, 0, 0, Math.PI * 2); ctx.fill();
      // The beam itself, falling from above the frame.
      upright(ctx, ls.f.x, ls.f.y, () => {
        ctx.fillStyle = `rgba(220,245,255,${0.16 * a})`;
        ctx.beginPath();
        ctx.moveTo(ls.f.x - 18, ls.f.y - 700); ctx.lineTo(ls.f.x + 18, ls.f.y - 700);
        ctx.lineTo(ls.f.x + 80, ls.f.y); ctx.lineTo(ls.f.x - 80, ls.f.y);
        ctx.closePath(); ctx.fill();
      });
    }
    // First seconds of a fight: pulse the ways round the hurdle (its two open ends).
    if (this.elapsed < 4 && !this.practice) {
      const hd = this.obstacles.find((o) => o.kind === 'hurdle');
      if (hd) {
        const pk = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.anim * 8);
        const fade = this.elapsed < 3 ? 1 : 4 - this.elapsed;
        ctx.strokeStyle = `rgba(255,211,42,${0.9 * fade})`;
        ctx.lineWidth = 4 / s;
        for (const sg of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(hd.x + sg * (hd.w / 2 + 34), hd.y, 26 + 10 * pk, 18 + 6 * pk, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    for (const b of this.bombs) this.drawBombGround(ctx, b);
    this.drawPlans(ctx, alive);

    const things = [
      ...this.bombs.map((b) => ({ y: b.y, draw: () => this.drawBomb(ctx, b) })),
      ...alive.filter((f) => !behind.includes(f)).map((f) => ({ y: f.y, draw: () => this.drawFighter(ctx, f) })),
      ...this.ghosts.map((g) => ({ y: g.y, draw: () => this.drawGhost(ctx, g) })),
      ...(this.reveal > 0.6 ? this.obstacles : []).map((o) => ({ y: obstacleSortY(o), draw: () => {
        // See-through while a fighter stands behind it, so nobody disappears.
        const hidden = alive.some((f) => f.y < o.y + o.h / 2 && f.y > o.y - o.h / 2 - (o.height * RISE + f.r * 1.6) / TILT && Math.abs(f.x - o.x) < o.w / 2 + f.r);
        ctx.globalAlpha = hidden ? 0.55 : 1;
        drawObstacle(ctx, this.themeId, o, 1 / s);
        ctx.globalAlpha = 1;
      } })),
    ].sort((a, b) => a.y - b.y);
    for (const t of things) t.draw();

    for (const sw of this.swings) { this.drawSwing(ctx, sw); if (sw.miss) drawMissPuff(ctx, sw, 1 / s); }
    for (const im of this.impacts) upright(ctx, im.x, im.y, () => { ctx.translate(0, -12); drawImpactMark(ctx, im, 1 / s); }); // at body height
    for (const kn of this.knocks) if (kn.f.falling === 0) drawKnockChevrons(ctx, kn.f, kn, 1 / s);
    for (const e of this.explosions) this.drawExplosion(ctx, e);
    this.practice?.drawOver(ctx);
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 2));
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, pt.size, pt.size / TILT, 0, 0, Math.PI * 2); // round on screen
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const ex of this.exits) drawExit(ctx, ex, 1 / s, { hideNames: this.hideNames, reduced: this.reduced, avoid: ex.player ? null : this.me });
    if (this.me.dead && this.me.respawnTimer > 0 && !this.me.out && !this.practice) {
      drawRespawnCue(ctx, this.me.lastExit, this.spawnPointFor(this.me), this.me.respawnTimer, this.anim, 1 / s);
    }
    // Upright space for labels and floating text: positions are projected onto the tilted floor.
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    // Labels last so health bars are never hidden behind another fighter.
    this.drawLabels(ctx, alive);
    this.drawTexts(ctx);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawHud(ctx, cw, ch, L);
  }

  // 3D view: backdrop on the bottom canvas, the world in WebGL, then labels and HUD on this canvas.
  // The camera is framed exactly as in the 2D view (frameCam / portrait follow), so the HUD and the
  // AI cues sit where players expect them.
  render3d(cw, ch, dpr) {
    const c = this.canvas;
    const ctx = this.ctx;
    const L = this.layout(cw, ch);
    let s = L.s;
    let cx;
    let cy;
    let midX;
    let midY;
    if (L.portrait) {
      const p = this.me || this.player;
      let tx = p.dead ? 0 : p.x * 0.7;
      let ty = p.dead ? 0 : p.y * 0.7;
      const focus = this.practice?.focus();
      if (focus) {
        tx = ((p.dead ? focus.x : p.x) + focus.x) / 2;
        ty = ((p.dead ? focus.y : p.y) + focus.y) / 2;
      }
      this.cam.x += (tx - this.cam.x) * 0.08;
      this.cam.y += (ty - this.cam.y) * 0.08;
      cx = this.cam.x;
      cy = this.cam.y;
      midX = cw / 2;
      midY = ch / 2 + (this.practice ? Math.min(36, ch * 0.05) : 0);
    } else {
      const fc = this.frameCam(L);
      s = fc.s;
      cx = fc.x;
      cy = fc.y;
      midX = L.midX;
      midY = L.midY;
    }
    this.viewS = s;
    const shake = this.reduced ? 0 : this.shake;
    const jx = (Math.random() * 2 - 1) * shake;
    const jy = (Math.random() * 2 - 1) * shake;
    // The 3D scene draws its own surroundings (water, skyline, crater), so the 2D backdrop layer stays empty.
    const back = this.layers.back;
    if (back && back.width) { back.width = 0; back.height = 0; }
    setFlat(true); // upright() draws as-is: floor marks are flat, overlay text is placed by projection
    try {
      this.w3d.render({ cw, ch, dpr, s, cx, cy, midX: midX + jx, midY: midY + jy });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      // Draw something made for arena point (ax, ay) at the projected 3D point (wx, wy, h).
      const anchor = (wx, wy, h, ax, ay) => {
        const p = this.w3d.project(wx, wy, h);
        ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (p.x - s * ax), dpr * (p.y - s * ay));
      };
      for (const im of this.impacts) { anchor(im.x, im.y, 34, im.x, im.y); drawImpactMark(ctx, im, 1 / s); }
      for (const ex of this.exits) drawExit(ctx, ex, 1 / s, { hideNames: this.hideNames, reduced: this.reduced, part: 'text', anchor: (tx, ty) => anchor(tx, ty, 8, tx, ty) });
      const pb = this.practice?.circle && this.bombs.find((x) => x.practice && !x.done);
      if (pb) { anchor(pb.x, pb.y, pb.z + 60, pb.x, pb.y - pb.z - 30); this.practice.drawOver(ctx); }
      ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
      this.drawLabels(ctx, this.fighters.filter((f) => !f.dead));
      this.drawTexts(ctx);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!L.portrait && !this.practice) this.drawOffscreen(ctx, cw, ch, L);
    } finally {
      setFlat(false);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawHud(ctx, cw, ch, L);
  }

  // 3D view: a fighter outside the frame gets a chip at the edge of the play area, pointing at them.
  // Bots show their face (a "!" ring while winding up); a teammate shows P1 or P2 in a diamond, so it
  // reads without colour.
  drawOffscreen(ctx, cw, ch, L) {
    const me = this.me || this.player;
    const ins = this.insets;
    const m = 24;
    const x0 = ins.l + m;
    const x1 = cw - ins.r - m;
    const y0 = ins.t + m;
    const y1 = ch - ins.b - m;
    for (const f of this.fighters) {
      if (f === me || f.dead || f.falling > 0 || this.spawnK(f) < 1 || f.type === 'dummy') continue;
      const p = this.w3d.project(f.x, f.y, 40);
      if (p.x > x0 - m + 8 && p.x < x1 + m - 8 && p.y > y0 - m + 8 && p.y < y1 + m + 30) continue; // still on screen
      const dx = p.x - L.midX;
      const dy = p.y - L.midY;
      const k = Math.min((dx > 0 ? x1 - L.midX : L.midX - x0) / Math.abs(dx || 1e-6), (dy > 0 ? y1 - L.midY : L.midY - y0) / Math.abs(dy || 1e-6));
      const cx = L.midX + dx * k;
      const cy = L.midY + dy * k;
      const a = Math.atan2(dy, dx);
      const mate = f.team === me.team;
      const warn = !mate && f.windK > 0.2;
      ctx.save();
      ctx.translate(cx, cy);
      // Pointer toward the fighter.
      ctx.fillStyle = warn ? '#ffd32a' : mate ? '#ffffff' : 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 21, Math.sin(a) * 21);
      ctx.lineTo(Math.cos(a + 0.5) * 13, Math.sin(a + 0.5) * 13);
      ctx.lineTo(Math.cos(a - 0.5) * 13, Math.sin(a - 0.5) * 13);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = warn ? '#ffd32a' : '#ffffff';
      ctx.fillStyle = 'rgba(12,16,28,0.85)';
      ctx.beginPath();
      // Teammate: the same shape as their slot marker (P1 circle, P2 diamond), with the slot written in it.
      if (mate && f.slot === 'P2') { ctx.moveTo(0, -14); ctx.lineTo(14, 0); ctx.lineTo(0, 14); ctx.lineTo(-14, 0); ctx.closePath(); } else ctx.arc(0, 0, mate ? 13 : 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (mate) {
        ctx.fillStyle = '#fff';
        ctx.font = '900 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.slot || 'P2', 0, 0.5);
        ctx.textBaseline = 'alphabetic';
      } else {
        ctx.translate(0, 3);
        drawCharacter(ctx, kindOf(f), 6.5, { face: { x: 0, y: 1 }, reduced: true });
      }
      ctx.restore();
    }
  }

  // 3D view: the live floor marks, painted flat in arena units onto the floor texture (px = arena units
  // per screen pixel). Returns whether anything was drawn, so an empty texture is not re-sent.
  drawDecals(ctx, px) {
    let any = false;
    if (this.practice) { this.practice.drawFloor(ctx); any = true; }
    const ls = this.lastStand;
    if (ls && ls.t < 2.6 && !ls.f.dead) {
      const a = Math.min(1, ls.t / 0.3) * (ls.t > 2 ? (2.6 - ls.t) / 0.6 : 1);
      const g = ctx.createRadialGradient(ls.f.x, ls.f.y, 4, ls.f.x, ls.f.y, 90);
      g.addColorStop(0, `rgba(220,245,255,${0.8 * a})`);
      g.addColorStop(1, 'rgba(220,245,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ls.f.x, ls.f.y, 90, 0, Math.PI * 2); ctx.fill();
      any = true;
    }
    const hd = this.elapsed < 4 && !this.practice && this.obstacles.find((o) => o.kind === 'hurdle');
    if (hd) {
      // First seconds of a fight: pulse the ways round the hurdle (its two open ends).
      const pk = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.anim * 8);
      const fade = this.elapsed < 3 ? 1 : 4 - this.elapsed;
      ctx.strokeStyle = `rgba(255,211,42,${0.9 * fade})`;
      ctx.lineWidth = 4 * px;
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(hd.x + sg * (hd.w / 2 + 34), hd.y, 26 + 10 * pk, 0, Math.PI * 2);
        ctx.stroke();
      }
      any = true;
    }
    for (const b of this.bombs) { this.drawBombGround(ctx, b); any = true; }
    const alive = this.fighters.filter((f) => !f.dead);
    if (alive.some((f) => f.ai?.plan && f.tag && this.anim - f.tag.t <= TAG_LIFE)) { this.drawPlans(ctx, alive); any = true; }
    for (const sw of this.swings) { this.drawSwing(ctx, sw); if (sw.miss) drawMissPuff(ctx, sw, px); any = true; }
    for (const kn of this.knocks) if (kn.f.falling === 0) { drawKnockChevrons(ctx, kn.f, kn, px); any = true; }
    for (const e of this.explosions) { this.drawExplosion(ctx, e); any = true; }
    for (const ex of this.exits) { drawExit(ctx, ex, px, { reduced: this.reduced, part: 'floor' }); any = true; }
    if (this.me.dead && this.me.respawnTimer > 0 && !this.me.out && !this.practice) {
      drawRespawnCue(ctx, this.me.lastExit, this.spawnPointFor(this.me), this.me.respawnTimer, this.anim, px);
      any = true;
    }
    for (const f of alive) {
      const sk = this.spawnK(f);
      if (sk < 0 || sk >= 1 || f.falling > 0) continue;
      ctx.strokeStyle = `rgba(255,255,255,${1 - sk})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * (2 - sk) * 1.2, 0, Math.PI * 2);
      ctx.stroke();
      any = true;
    }
    return any;
  }

  // Floating score text, in upright label space (see toView).
  drawTexts(ctx) {
    const px = 1 / (this.viewS || 1);
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      const v = this.toView(t.x, t.y, 18);
      ctx.globalAlpha = Math.min(1, t.life * 1.5);
      ctx.font = `800 ${Math.max(22, 15 * px)}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(4, 3 * px);
      ctx.strokeStyle = '#000';
      ctx.strokeText(t.t, v.x, v.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.t, v.x, v.y);
    }
    ctx.globalAlpha = 1;
  }

  // Label space: upright units where 1 unit = viewS screen pixels. In 2D it is the arena with the floor
  // foreshortened; in 3D it is the screen divided by viewS, so the same label code serves both views.
  toView(x, y, h = 0) {
    if (!this.w3d) return { x, y: y * TILT - h };
    const p = this.w3d.project(x, y, h);
    return { x: p.x / this.viewS, y: p.y / this.viewS };
  }

  // Where a fighter's label sits: centre x, and the top of the head (label space).
  labelAt(f) {
    if (this.w3d) {
      const g = this.w3d.fighters.get(f);
      const v = this.toView(f.x, f.y, (g ? g.topH : f.r * 3) + (f.hopY || 0) + 4);
      return { x: v.x, top: v.y };
    }
    const A = artScale(kindOf(f));
    return { x: f.x, top: this.projY(f) - f.r * A * (f.type === 'boss' ? 1.35 : 1.08) - (A - 1) * f.r * 0.8 };
  }

  // A bot's committed plan (flank, make space, new angle) shows as a short dashed route for its first second.
  drawPlans(ctx, alive) {
    const px = 1 / (this.viewS || 1);
    for (const f of alive) {
      const pl = f.ai?.plan;
      if (!pl || !f.tag || this.anim - f.tag.t > TAG_LIFE) continue;
      const pts = [{ x: f.x, y: f.y }, ...(f.ai.path || [pl.goal])];
      ctx.strokeStyle = f.tag.color;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = Math.max(2.5, 2.5 * px);
      ctx.setLineDash([8 * px, 6 * px]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y + f.r * 0.8);
      for (const q of pts.slice(1)) ctx.lineTo(q.x, q.y + f.r * 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
      const g = pts[pts.length - 1];
      ctx.beginPath();
      ctx.ellipse(g.x, g.y + f.r * 0.8, 14, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  drawCrate(ctx, c) {
    upright(ctx, c.x, c.y + 18, () => this.drawCrateBody(ctx, c), depthScale(c.y, this.plat.h / 2));
  }

  drawCrateBody(ctx, c) {
    const bob = this.reduced ? 0 : Math.sin(c.t * 4) * 4;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 18, 20, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    // Soft pulsing ring so pickups stand out on every floor.
    ctx.strokeStyle = `rgba(255,234,167,${0.5 + 0.3 * Math.sin(c.t * 5)})`;
    ctx.lineWidth = Math.max(3, 2 / (this.viewS || 1));
    ctx.beginPath();
    ctx.arc(c.x, c.y + bob, 27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#c98b3f';
    ctx.strokeStyle = '#4a2c0d';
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

  // Ground layer for a bomb: shadow under it, landing marker while airborne, blast circle near the end.
  drawBombGround(ctx, b) {
    const px = 1 / (this.viewS || 1);
    const flat = !!this.w3d; // 3D view: real shadows, and the flight is seen in 3D
    if (!b.stuck) {
      const hk = clamp(1 - b.z / 170, 0.35, 1);
      if (!flat) {
        ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.2 * hk})`;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y + 6, 13 * hk, 5.5 * hk, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (b.z > 6) {
        const t = (b.vz + Math.sqrt(b.vz * b.vz + 2 * GRAVITY * b.z)) / GRAVITY;
        const lx = b.x + b.vx * t;
        const ly = b.y + b.vy * t;
        // Landing spot: a cross on the floor, and a faint ring of the blast area it will cover.
        ctx.strokeStyle = this.theme.bomRing;
        ctx.lineWidth = Math.max(2, 2 * px);
        ctx.beginPath();
        ctx.moveTo(lx - 9, ly - 4); ctx.lineTo(lx + 9, ly + 4); ctx.moveTo(lx + 9, ly - 4); ctx.lineTo(lx - 9, ly + 4);
        ctx.stroke();
        ctx.globalAlpha = 0.45;
        ctx.setLineDash([5 * px, 5 * px]);
        ctx.beginPath();
        ctx.arc(lx, ly, b.type === 'ice' ? BLAST_R + 15 : BLAST_R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        // Travel arc: the rest of the flight as dots, so a lob reads as a lob.
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        for (let i = 1; i <= (flat ? 0 : 4); i++) {
          const tt = (t * i) / 5;
          const z = b.z + b.vz * tt - 0.5 * GRAVITY * tt * tt;
          ctx.beginPath();
          ctx.arc(b.x + b.vx * tt, b.y + b.vy * tt - Math.max(0, z) / TILT, Math.max(1.5, 1.4 * px), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    if (b.fuse < 1.1) {
      const R = b.type === 'ice' ? BLAST_R + 15 : BLAST_R;
      const a = (1.1 - b.fuse) / 1.1;
      const gx = b.x;
      const gy = flat ? b.y : b.y + (b.stuck ? b.stuck.r * 0.8 : 4);
      ctx.fillStyle = `rgba(255,60,40,${0.08 + 0.1 * a})`;
      ctx.beginPath();
      ctx.arc(gx, gy, R, 0, Math.PI * 2); // the real blast area: a fighter whose shadow touches this ring is hit
      ctx.fill();
      ctx.strokeStyle = `rgba(255,70,50,${0.45 + 0.5 * a})`;
      ctx.lineWidth = Math.max(2, 2.2 * px);
      ctx.beginPath();
      ctx.arc(gx, gy, R, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  drawBomb(ctx, b) {
    upright(ctx, b.x, b.y, () => this.drawBombBody(ctx, b), depthScale(b.y, this.plat.h / 2));
  }

  drawBombBody(ctx, b) {
    const y = b.y - b.z;
    const rate = b.fuse < 0.4 ? 22 : b.fuse < 0.8 ? 14 : 7;
    const blink = b.fuse < 1.1 && Math.floor(b.fuse * rate) % 2 === 0;
    const R = 13;
    ctx.fillStyle = blink ? '#ff3b3b' : b.type === 'ice' ? '#5bc0eb' : b.type === 'sticky' ? '#55a630' : '#1d1d24';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.x, y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.arc(b.x - 4, y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a4a3a';
    ctx.fillRect(b.x + 2, y - R - 5, 4, 7);
    ctx.fillStyle = this.reduced || Math.sin(this.anim * 40 + b.born * 7) > 0 ? '#ffd166' : '#ff6b35';
    ctx.beginPath();
    ctx.arc(b.x + 5, y - R - 6, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Each fighter stands upright on its spot on the tilted floor (feet at the hitbox shadow).
  drawFighter(ctx, f) {
    if (this.spawnK(f) < 0) return;
    upright(ctx, f.x, f.y + f.r * 0.9, () => this.drawFighterBody(ctx, f), depthScale(f.y, this.plat.h / 2));
  }

  // Where a fighter's body centre lands on screen, in upright arena units (for labels).
  projY(f) {
    return (f.y + f.r * 0.9) * TILT - f.r * 0.9 * depthScale(f.y, this.plat.h / 2) - (f.hopY || 0);
  }

  drawFighterBody(ctx, f) {
    const sk = this.spawnK(f);
    const kind = kindOf(f);
    const r = f.r;
    const px = 1 / (this.viewS || 1);
    let yOff = 0;
    let scale = 1;
    let rot = 0;
    if (f.falling > 0) {
      // Ring-out: keep drifting outward past the lip, tumble and drop away.
      const k = Math.min(1, f.falling / 0.9);
      yOff = k * k * 300;
      scale = 1 - 0.4 * k;
      rot = (f.kx + f.vx >= 0 ? 1 : -1) * k * (this.reduced ? 0.6 : 2.4);
    } else if (sk < 1) {
      yOff = -((1 - sk) ** 2) * 280; // drops in from above
    }
    // Floppy hit: hop, tumble (a full flip for a big blast), then a squash on landing and dizzy stars.
    let sqx = 1;
    let sqy = 1;
    let flail = f.falling > 0;
    let dizzy = 0;
    let hop = 0;
    const fl = f.flop;
    f.hopY = 0;
    if (fl && f.falling === 0 && sk >= 1) {
      const d = this.anim - fl.t;
      const a = fl.amp;
      const side = fl.dir.x >= 0 ? 1 : -1;
      if (this.reduced) {
        if (d < 0.2) { sqx = 1.08; sqy = 0.92; }
      } else if (d < 0.42) {
        const u = d / 0.42;
        hop = Math.sin(Math.PI * u) * 30 * Math.min(1.3, a);
        yOff -= hop;
        f.hopY = hop; // labels ride up with the hop
        rot = side * (a > 1.15 ? Math.PI * 2 * (1 - (1 - u) ** 2) : Math.sin(Math.PI * u) * 0.9 * Math.min(1, a));
        flail = true;
      } else if (d < 0.62) {
        const q = Math.sin((Math.PI * (d - 0.42)) / 0.2) * 0.3 * Math.min(1, a);
        sqx = 1 + q;
        sqy = 1 - q;
      }
      if (a >= 0.9 && d > 0.4 && d < 1.4) dizzy = Math.min(1, (1.4 - d) / 0.3);
    }
    if (f.falling === 0) {
      const sh = this.theme.shadow;
      const hk = (sk < 1 ? 0.4 + 0.6 * sk : 1) * (1 - Math.min(0.45, hop / 70));
      ctx.fillStyle = `rgba(0,0,0,${sh.a})`;
      ctx.beginPath();
      ctx.ellipse(f.x + sh.x * 0.5, f.y + r * 0.9, r * 1.05 * hk, r * 0.42 * hk, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(f.x, f.y + yOff);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    if (sqx !== 1 || sqy !== 1) {
      ctx.translate(0, r * 0.9); // squash from the feet
      ctx.scale(sqx, sqy);
      ctx.translate(0, -r * 0.9);
    }
    const A = artScale(kind);
    if (A !== 1) ctx.translate(0, -(A - 1) * r * 0.8); // feet on the hitbox shadow
    if (f.inv > 0 && f.falling === 0 && sk >= 1 && Math.floor(this.anim * 12) % 2 === 0) ctx.globalAlpha = 0.45;
    if (kind === 'dummy') {
      drawCharacter(ctx, 'dummy', r);
    } else {
      const sw = this.swings.find((x) => x.f === f);
      const isP = f === this.me;
      const since = (t) => (t == null ? Infinity : this.anim - t);
      const sp = f.speed || 1;
      drawCharacter(ctx, kind, r * A, {
        face: f.face,
        plant: since(f.plantT) < 0.45 ? Math.sin(Math.PI * since(f.plantT) / 0.45) : 0, // feet set after a reposition
        t: this.anim + f.seed,
        move: isP ? f.move : { x: f.vx / sp, y: f.vy / sp }, // the player's pose follows the stick on the same frame
        swing: sw ? 0.35 + 0.65 * Math.min(1, sw.t / 0.18) : null, // full reach on the frame the hit lands
        windup: f.windK || 0,
        hold: f.windMode === 'throw',
        throwK: since(f.throwT) < 0.25 ? since(f.throwT) / 0.25 : null,
        hitK: since(f.hitT) < 0.22 ? 1 - since(f.hitT) / 0.22 : 0,
        recoverK: since(f.hitT) < 0.6 ? Math.sin(Math.PI * Math.min(1, since(f.hitT) / 0.6)) : 0, // recovery step after a hit
        lean: f.lean,
        recoil: f.recoil,
        frozen: f.frozen > 0,
        shield: f.shield > 0,
        reduced: this.reduced,
        flail,
        marker: isP && f.falling === 0 && !hop,
        px,
      });
    }
    ctx.restore();
    if (dizzy > 0) {
      const hy = f.y - r * artScale(kind) * 1.25;
      ctx.fillStyle = `rgba(255,234,120,${dizzy})`;
      for (let i = 0; i < 3; i++) {
        const an = this.anim * 7 + (i * Math.PI * 2) / 3;
        star(ctx, f.x + Math.cos(an) * r * 0.9, hy + Math.sin(an) * r * 0.3, 5);
      }
    }
    if (sk >= 0 && sk < 1 && f.falling === 0) {
      ctx.strokeStyle = `rgba(255,255,255,${1 - sk})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y + r * 0.9, r * (2 - sk), r * 0.6 * (2 - sk), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Knockout: the fighter tumbles away from the hit and pops.
  drawGhost(ctx, g) {
    const k = g.t / 0.7;
    const e = 1 - (1 - k) ** 2;
    const gy = g.y + g.dir.y * 150 * e;
    upright(ctx, g.x + g.dir.x * 150 * e, gy, () => this.drawGhostBody(ctx, g, k, e, gy));
  }

  drawGhostBody(ctx, g, k, e, gy) {
    const x = g.x + g.dir.x * 150 * e;
    const y = gy - Math.sin(k * Math.PI) * 70;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    ctx.translate(x, y);
    if (!this.reduced) ctx.rotate(k * 7 * (g.dir.x >= 0 ? 1 : -1));
    ctx.scale(1 - 0.35 * k, 1 - 0.35 * k);
    drawCharacter(ctx, g.kind, g.r * artScale(g.kind), { face: g.face, flail: true, hitK: 0.5, recoil: g.dir, reduced: true });
    ctx.restore();
    ctx.fillStyle = `rgba(255,234,167,${1 - k})`;
    for (let i = 0; i < 3; i++) {
      const a = this.anim * 6 + (i * Math.PI * 2) / 3;
      star(ctx, x + Math.cos(a) * g.r * 1.2, y - g.r * 1.3 + Math.sin(a) * g.r * 0.4, 6);
    }
  }

  // Labels for everyone at once, so they can be laid out without overlapping. The player's label is
  // placed first and never moves; a bot label that would collide moves up a row, and if that still
  // collides its name is dropped and only the health bar stays.
  drawLabels(ctx, alive) {
    const px = 1 / (this.viewS || 1);
    const placed = [];
    const hit = (b) => placed.some((q) => b.x0 < q.x1 + 2 * px && b.x1 > q.x0 - 2 * px && b.y0 < q.y1 + 2 * px && b.y1 > q.y0 - 2 * px);
    const me = this.me;
    const order = alive.filter((f) => f.falling === 0 && this.spawnK(f) >= 1).sort((a, b) => (a === me ? -1 : b === me ? 1 : 0));
    for (const f of order) {
      const isP = f === me;
      // Co-op: both players carry their slot in the name (P1 / P2), so the label reads without colour.
      const label = this.coop && f.team === 'player' ? `${f.slot} ${f.name}` : f.name;
      const at = this.labelAt(f);
      const fx = at.x;
      const top = at.top;
      const bw = Math.max(f.r * 1.5, 22 * px);
      const bh = 3 * px;
      const fs = (isP ? 10 : 9) * px;
      ctx.font = `800 ${fs}px system-ui, sans-serif`;
      const showName = !this.hideNames;
      const tw = showName ? ctx.measureText(label).width : 0;
      let barY = top - 4 * px - bh;
      const box = () => ({ x0: fx - Math.max(bw, tw) / 2, x1: fx + Math.max(bw, tw) / 2, y0: barY - (showName ? fs + 3 * px : 0) - (isP ? 14 * px : 0), y1: barY + bh });
      let b = box();
      let named = showName;
      if (!isP) {
        for (let i = 0; i < 2 && hit(b); i++) { barY -= b.y1 - b.y0 + 2 * px; b = box(); }
        if (hit(b)) { barY = top - 4 * px - bh; named = false; b = { x0: fx - bw / 2, x1: fx + bw / 2, y0: barY, y1: barY + bh }; }
      }
      placed.push(b);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(fx - bw / 2 - px, barY - px, bw + 2 * px, bh + 2 * px);
      const k = Math.max(0, f.hp) / f.maxHp;
      ctx.fillStyle = k > 0.5 ? '#2ecc71' : k > 0.25 ? '#f1c40f' : '#e74c3c';
      ctx.fillRect(fx - bw / 2, barY, bw * k, bh);
      const nameY = barY - 2 * px;
      ctx.textAlign = 'center';
      if (named) {
        ctx.lineWidth = 2.5 * px;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText(label, fx, nameY);
        ctx.fillStyle = f.team === 'player' ? (f.slot === 'P2' ? '#ffcf6b' : '#55efc4') : '#fff';
        ctx.fillText(label, fx, nameY);
      }
      if (isP) drawPlayerArrow(ctx, fx, (named ? nameY - fs : nameY) - 4 * px, 6 * px);
      if (f.windK > 0.2) {
        // "!" bubble beside the bar: this bot is about to punch or throw.
        const bx = fx + bw / 2 + 7 * px;
        const by = barY + bh / 2;
        ctx.fillStyle = f.windMode === 'throw' ? '#ff7a2f' : '#ffd32a';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.5 * px;
        ctx.beginPath();
        ctx.arc(bx, by, 6 * px, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.font = `900 ${10 * px}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText('!', bx, by + 0.5 * px);
        ctx.textBaseline = 'alphabetic';
      }
      // Decision tag (FLANK, BACK OFF, COVER, NEW ANGLE): short-lived, and hidden while it would sit
      // on top of an incoming attack (this bot winding up, or a bomb in the air under the tag).
      const age = f.tag ? this.anim - f.tag.t : Infinity;
      if (age < TAG_LIFE && !(f.windK > 0)) {
        ctx.font = `900 ${9 * px}px system-ui, sans-serif`;
        const tagW = ctx.measureText(f.tag.text).width + 8 * px;
        const ty = b.y0 - 8 * px;
        const covers = this.bombs.some((q) => !q.done && Math.abs(this.toView(q.x, q.y, q.z).x - fx) < tagW / 2 + 16 && Math.abs(this.toView(q.x, q.y, q.z).y - ty) < 24);
        if (!covers) {
          ctx.globalAlpha = Math.min(1, (TAG_LIFE - age) / 0.25);
          ctx.fillStyle = f.tag.color;
          ctx.strokeStyle = '#111';
          ctx.lineWidth = 1.5 * px;
          ctx.beginPath();
          ctx.roundRect(fx - tagW / 2, ty - 6.5 * px, tagW, 13 * px, 3 * px);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#111';
          ctx.textBaseline = 'middle';
          ctx.fillText(f.tag.text, fx, ty);
          ctx.textBaseline = 'alphabetic';
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // Every punch shows a short arc (a miss looks like a swish; a hit also gets an impact star).
  drawSwing(ctx, sw) {
    const f = sw.f;
    const a = Math.atan2(f.face.y, f.face.x);
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, 0.7 - sw.t * 4)})`;
    ctx.lineWidth = Math.max(3, 2.5 / (this.viewS || 1));
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r + 30, a - 0.6, a + 0.6);
    ctx.stroke();
  }

  drawImpact(ctx, im) {
    const k = im.t / 0.2;
    const R = (im.big ? 30 : 22) * (0.6 + 0.8 * k);
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#fff6c2';
    ctx.strokeStyle = '#ff9f1a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const rr = i % 2 ? R * 0.45 : R;
      const ang = (i / 16) * Math.PI * 2 + 0.2;
      const x = im.x + Math.cos(ang) * rr;
      const y = im.y + Math.sin(ang) * rr;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawExplosion(ctx, e) {
    const k = e.t / 0.5;
    const rr = e.R * (0.3 + 0.7 * Math.sqrt(k));
    const fill = (cx, cy, rad) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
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
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    };
    fill(e.x, e.y, rr); // scorch glow on the floor
    // The fireball itself stands up off the floor and rises a little as it fades (3D: a real fireball).
    if (!this.w3d) upright(ctx, e.x, e.y, () => fill(e.x, e.y - rr * (0.35 + 0.25 * k), rr * 0.75));
    // Shock ring shows the real blast radius for a moment.
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
    ctx.lineWidth = Math.max(3, 3 / (this.viewS || 1)) * (1 - k);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.R * Math.min(1, 0.5 + k * 1.2), 0, Math.PI * 2);
    ctx.stroke();
  }

  // HUD. Landscape keeps it in the side columns beside the arena; portrait uses a top row.
  drawHud(ctx, cw, ch, L) {
    const ins = this.insets;
    if (this.practice) {
      this.drawPaused(ctx, cw, ch, 1);
      return;
    }
    const u = L.portrait ? clamp(Math.min(cw, ch) / 600, 0.75, 1.2) : clamp(ch / 420, 0.85, 1.35);
    const x0 = ins.l + 12 * u;
    const y0 = ins.t + 10 * u;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    if (this.lab) {
      ctx.font = `900 ${13 * u}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffd166';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(`AI LAB · ${this.lab.label}`, x0, y0 + 4 * u);
      ctx.fillText(`AI LAB · ${this.lab.label}`, x0, y0 + 4 * u);
    } else {
      // Solo: your three lives. Co-op: the team's shared respawns.
      for (let i = 0; i < this.maxLives; i++) heart(ctx, x0 + 10 * u + i * 24 * u, y0 + 10 * u, 9.5 * u, i < this.lives);
      if (this.coop) {
        ctx.font = `800 ${10 * u}px system-ui, sans-serif`;
        ctx.fillStyle = '#ffffffcc';
        ctx.fillText('TEAM', x0 + this.maxLives * 24 * u + 4 * u, y0 + 4 * u);
      }
    }
    const shadowText = (t, x, y) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(t, x, y);
      ctx.fillText(t, x, y);
    };
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${15 * u}px system-ui, sans-serif`;
    shadowText(`Score ${this.score}`, x0, y0 + 26 * u);

    // Timer: left column in landscape, top centre in portrait.
    const tx = L.portrait ? cw / 2 : x0;
    const ty = L.portrait ? y0 : y0 + 48 * u;
    ctx.textAlign = L.portrait ? 'center' : 'left';
    ctx.font = `800 ${24 * u}px "Courier New", monospace`;
    ctx.fillStyle = this.time < 20 ? '#ff6b6b' : '#fff';
    shadowText(fmt(this.time), tx, ty);
    ctx.font = `700 ${11 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffffffcc';
    shadowText(`LV ${this.level.n} · ${this.level.name}`, tx, ty + 26 * u);

    // Power-ups
    const p = this.me || this.player;
    const pu = [];
    if (p.tripleT > 0) pu.push(`💣×3 ${Math.ceil(p.tripleT)}s`);
    if (p.sticky > 0) pu.push(`🟢 sticky ×${p.sticky}`);
    if (p.ice > 0) pu.push(`❄️ ice ×${p.ice}`);
    if (p.shield > 0) pu.push(`🛡️ ${Math.ceil(p.shield)}`);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffeaa7';
    ctx.font = `700 ${13 * u}px system-ui, "Segoe UI Emoji", sans-serif`;
    const py = L.portrait ? y0 + 48 * u : y0 + 92 * u;
    pu.forEach((t, i) => shadowText(t, x0, py + i * 18 * u));

    // Co-op: each player's own health, marked by slot and shape (circle P1, diamond P2) as well as colour.
    if (this.coop) {
      let ty2 = py + pu.length * 18 * u + 6 * u;
      for (const q of this.players) {
        const mine = q === this.me;
        ctx.save();
        ctx.translate(x0 + 7 * u, ty2 + 7 * u);
        ctx.fillStyle = q.slot === 'P2' ? '#ffb020' : '#00d2a0';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (q.slot === 'P2') { ctx.moveTo(0, -7 * u); ctx.lineTo(7 * u, 0); ctx.lineTo(0, 7 * u); ctx.lineTo(-7 * u, 0); ctx.closePath(); } else ctx.arc(0, 0, 6.5 * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        ctx.font = `800 ${11 * u}px system-ui, sans-serif`;
        ctx.fillStyle = mine ? '#fff' : '#ffffffcc';
        const nm = `${q.slot} ${q.name.slice(0, 10)}${mine ? ' (you)' : ''}`;
        shadowText(nm, x0 + 18 * u, ty2 + 1 * u);
        const bw = 70 * u;
        const bx = x0 + 18 * u;
        const by = ty2 + 15 * u;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(bx, by, bw, 5 * u);
        const k = q.out ? 0 : q.dead ? 0 : clamp(q.hp / q.maxHp, 0, 1);
        ctx.fillStyle = k > 0.5 ? '#55efc4' : k > 0.25 ? '#ffd166' : '#ff6b6b';
        ctx.fillRect(bx, by, bw * k, 5 * u);
        if (q.out || (q.dead && q.respawnTimer > 0)) {
          ctx.font = `900 ${9 * u}px system-ui, sans-serif`;
          ctx.fillStyle = q.out ? '#ff7675' : '#55efc4';
          shadowText(q.out ? 'OUT' : 'RESPAWNING', bx + bw + 5 * u, by - 3 * u);
        }
        ty2 += 26 * u;
      }
    }
    // Connection trouble (co-op): said plainly, at the top of the screen.
    const net = this.hold ? `Waiting for ${this.hold.who} to reconnect · ${Math.ceil(this.hold.left)} s` : this.netLate ? 'Slow connection: catching up with the host' : this.netSlow ? `Slow connection (${this.netSlow} ms)` : null;
    if (net) {
      ctx.textAlign = 'center';
      ctx.font = `800 ${12 * u}px system-ui, sans-serif`;
      const w = ctx.measureText(net).width + 24 * u;
      ctx.fillStyle = 'rgba(20,10,0,0.75)';
      ctx.fillRect(cw / 2 - w / 2, ins.t + 6 * u, w, 22 * u);
      ctx.fillStyle = this.hold ? '#ffd166' : '#ffb020';
      ctx.fillText(net, cw / 2, ins.t + 11 * u);
      ctx.textAlign = 'left';
    }

    // Opponents remaining: right column, under the pause button.
    const bots = this.fighters.filter((f) => f.team === 'bot');
    const left = bots.filter((f) => !f.dead).length;
    const rx = cw - ins.r - 12 * u;
    const ry = ins.t + 62;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${13 * u}px system-ui, sans-serif`;
    shadowText(`${left} LEFT`, rx, ry);
    if (!this.lab) drawFlipBoard(ctx, rx, ry + 50 * u, u, this.board, this.reduced);
    bots.forEach((f, i) => {
      const hx = rx - 10 * u - i * 24 * u;
      const hy = ry + 30 * u;
      ctx.save();
      ctx.translate(hx, hy);
      if (f.dead) ctx.globalAlpha = 0.3;
      drawCharacter(ctx, kindOf(f), 8.5 * u, { face: { x: 0, y: 1 }, reduced: true });
      ctx.restore();
      if (f.dead) {
        ctx.strokeStyle = '#ff4d4d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(hx - 8 * u, hy - 8 * u); ctx.lineTo(hx + 8 * u, hy + 8 * u);
        ctx.moveTo(hx + 8 * u, hy - 8 * u); ctx.lineTo(hx - 8 * u, hy + 8 * u);
        ctx.stroke();
      }
    });
    ctx.textBaseline = 'alphabetic';

    if (this.intro > 0) this.drawIntro(ctx, cw, ch, u);
    this.drawPaused(ctx, cw, ch, u);
  }

  drawIntro(ctx, cw, ch, u) {
    const fight = this.intro < 0.35;
    const k = this.reduced ? 1 : clamp((INTRO - this.intro) / 0.25, 0, 1);
    ctx.fillStyle = `rgba(5,8,20,${0.55 * k})`;
    ctx.fillRect(0, ch / 2 - 40 * u, cw, 80 * u);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#000';
    const t = fight ? 'FIGHT!' : `LEVEL ${this.level.n} · ${this.level.name.toUpperCase()}`;
    ctx.font = `900 ${(fight ? 40 : 26) * u}px system-ui, sans-serif`;
    ctx.globalAlpha = k;
    ctx.strokeText(t, cw / 2, ch / 2);
    ctx.fillStyle = fight ? '#ffd166' : '#fff';
    ctx.fillText(t, cw / 2, ch / 2);
    const ft = this.arena.feature;
    if (ft && !fight) {
      // Just the feature's name; the arena itself shows how it works (cues on the floor), and the
      // full rule is on the level card and in pause.
      ctx.font = `800 ${14 * u}px system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeText(ft.title, cw / 2, ch / 2 + 26 * u);
      ctx.fillStyle = '#ffeaa7';
      ctx.fillText(ft.title, cw / 2, ch / 2 + 26 * u);
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
  }

  drawPaused(ctx, cw, ch, u) {
    if (this.paused) {
      ctx.fillStyle = '#000a';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = `bold ${36 * u}px system-ui, sans-serif`;
      ctx.fillText('PAUSED', cw / 2, ch * 0.3);
    }
  }
}

Object.assign(Engine.prototype, TacticsMixin, MirrorMixin);

function heart(ctx, x, y, r, full) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.3, x, y - r * 0.45);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  ctx.closePath();
  ctx.fillStyle = full ? '#ff4d6d' : 'rgba(30,30,40,0.8)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = full ? '#fff' : '#666';
  ctx.stroke();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
