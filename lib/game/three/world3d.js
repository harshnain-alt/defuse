// The 3D view. It only draws: every position, timer and decision still comes from the engine, so the
// bots, the director, the coach and the AI Lab behave exactly as in the 2D view.
//
// Arena units map straight onto the 3D world: x -> x, arena y (depth) -> z, height -> y.
// The camera looks down at a three-quarter angle (sin(pitch) = TILT), so screen right is arena +x and
// pushing up on the stick walks a fighter away from the camera, as in the 2D view.
//
// Effects added here (dust, swishes, splashes, contact shadows) are cosmetic and use Math.random, never
// the game's seeded random numbers, so AI Lab runs replay exactly.
import * as THREE from 'three';
import { POWERUPS } from '../config';
import { kindOf } from '../art';
import { TILT } from '../view';
import { Fighter3D, kit, toon } from './fighter3d';
import { buildEnvironment, LOOK, RIPPLE_V, RIPPLE_LIFE } from './env3d';

const PITCH = Math.asin(TILT);
const FOV = 34; // a little wider than a telephoto: depth and the drop past the rim read, near fighters stay in proportion
const DECAL_RES = 0.6; // texture pixels per arena unit for the live floor marks
const DECAL_M = 220; // floor-mark area reaches this far past the lip (ring-out bursts, arrows)
const MAX_PARTS = 300;
const MAX_FX = 90;
// Render quality. The HUD canvas keeps its own full resolution, so text and controls stay crisp at any
// 3D render scale. "auto" starts at level 0 and steps down when frames run long: distant scenery and
// particles go first, then render scale, then the sun's shadow map (contact shadows stay).
// "high" renders at the screen's full pixel ratio (up to 2) with every detail on.
export const QUALITY_LEVELS = [
  { pr: 1.5, shadow: 2048, detail: true, fx: 90 },
  { pr: 1.5, shadow: 1024, detail: false, fx: 40 },
  { pr: 1.25, shadow: 1024, detail: false, fx: 30 },
  { pr: 1, shadow: 1024, detail: false, fx: 24 },
  { pr: 0.85, shadow: 0, detail: false, fx: 16 },
];
const HIGH = { pr: 2, shadow: 2048, detail: true, fx: 90 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createWorld3D(canvas, engine) {
  try {
    return new World3D(canvas, engine);
  } catch (err) {
    console.warn('3D view unavailable, using 2D', err);
    return null;
  }
}

class World3D {
  constructor(canvas, e) {
    this.e = e;
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer = r;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 10, 9000);
    this.v = new THREE.Vector3();
    this.size = { w: 0, h: 0, pr: 0 };
    this.small = Math.min(window.screen?.width || 1000, window.screen?.height || 1000) < 600;
    this.qs = { mode: 'auto', level: 0, floor: 0, cfg: QUALITY_LEVELS[0], times: [], lastStep: 0, tried: null };

    this.env = buildEnvironment(this, e);
    this.look = this.env.look;
    this.scene.background = this.look.sky ? skyTexture(this.look.sky) : new THREE.Color(this.look.bg);
    this.scene.fog = new THREE.Fog(...this.look.fog);
    this.scene.add(this.env.group);
    this.buildLights();
    this.buildDecals();
    this.fighters = new Map();
    this.ghosts = new Map();
    this.bombs = new Map();
    this.crates = new Map();
    this.blasts = new Map();
    this.track = new Map(); // per fighter: what the effects have already reacted to
    this.seenSwings = new WeakSet();
    this.fx = [];
    this.buildParticles();
    this.buildMarkers();
    this.setQuality(e.quality || 'auto');
  }

  // ---------- quality ----------
  setQuality(mode) {
    const q = this.qs;
    q.mode = mode === 'high' ? 'high' : 'auto';
    q.level = 0;
    q.floor = 0;
    q.times.length = 0;
    q.tried = null;
    q.down = null;
    q.capped = false;
    this.applyQuality();
  }

  applyQuality() {
    const q = this.qs;
    const cfg = q.mode === 'high' ? HIGH : QUALITY_LEVELS[q.level];
    q.cfg = cfg;
    for (const o of this.env.detail) o.visible = cfg.detail;
    if (this.env.embers) this.env.embers.count = cfg.detail ? 40 : 14;
    const sun = this.sun;
    const want = cfg.shadow;
    if (!want) sun.castShadow = false;
    else {
      sun.castShadow = true;
      if (sun.shadow.mapSize.x !== want) {
        sun.shadow.mapSize.set(want, want);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    }
    this.size.pr = -1; // re-apply the render scale on the next frame
  }

  // Frame time from the game loop (ms between displayed frames). Auto quality steps down after 1.5 s
  // of slow frames and tries one step back up after 8 s of smooth ones; a step that is slow again is
  // not tried twice.
  frame(ms) {
    const q = this.qs;
    if (q.mode !== 'auto' || !(ms > 0) || ms > 120) return;
    q.times.push(ms);
    if (q.times.length < 45) return;
    const now = performance.now();
    const sorted = q.times.slice().sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    q.times.length = 0;
    // A step down that did not make frames faster means something else caps the frame rate (a
    // background tab, a battery saver's 30 fps limit): go back up and stop adapting.
    if (q.down && now - q.lastStep < 4000) {
      const helped = med < q.down.med * 0.88;
      q.down = null;
      if (!helped) { q.level--; q.capped = true; q.med = med; this.applyQuality(); return; }
    }
    q.med = med;
    if (q.capped) return;
    if (med > 20 && q.level < QUALITY_LEVELS.length - 1 && now - q.lastStep > 1500) {
      if (q.tried === q.level) q.floor = q.level + 1; // the step up did not hold: stay down
      q.down = { med };
      q.level++;
      q.lastStep = now;
      this.applyQuality();
    } else if (med < 17.6 && q.level > q.floor && now - q.lastStep > 8000) {
      q.level--;
      q.tried = q.level;
      q.lastStep = now;
      this.applyQuality();
    }
  }

  get quality() {
    const q = this.qs;
    return { mode: q.mode, level: q.level, name: q.mode === 'high' ? 'high' : `auto ${q.level}`, pr: this.renderer.getPixelRatio(), shadow: q.cfg.shadow, detail: q.cfg.detail, medianMs: q.med };
  }

  // ---------- setup ----------
  buildLights() {
    const L = this.look;
    this.scene.add(new THREE.HemisphereLight(...L.hemi));
    const sun = new THREE.DirectionalLight(L.sun[0], L.sun[1]);
    const d = new THREE.Vector3(...L.sun[2]).normalize();
    sun.position.copy(d).multiplyScalar(1800);
    sun.castShadow = true;
    this.sun = sun;
    const S = Math.max(this.e.plat.w, this.e.plat.h) * 0.75 + 300;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 200, far: 4200 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 1.2;
    this.scene.add(sun, sun.target);
    if (L.under) {
      // Warm light from the lava below: rims the undersides and the fighters' legs near the drop.
      const up = new THREE.DirectionalLight(L.under[0], L.under[1]);
      up.position.set(0, -520, 860); // low, from the near drop: catches every face turned toward the camera
      this.scene.add(up, up.target);
    }
  }

  buildDecals() {
    const { w, h } = this.e.plat;
    const W = w + 2 * DECAL_M;
    const H = h + 2 * DECAL_M;
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * DECAL_RES);
    c.height = Math.ceil(H * DECAL_RES);
    this.decalCanvas = c;
    this.decalCtx = c.getContext('2d');
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    // Re-sent every frame while marks are live: no mipmap rebuild each time, filtered for the angle.
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.decalTex = t;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.8;
    m.renderOrder = 1;
    this.decal = m;
    this.scene.add(m);
    this.decalWas = false;
  }

  buildParticles() {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const im = new THREE.InstancedMesh(geo, mat, MAX_PARTS);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.setColorAt(0, new THREE.Color(1, 1, 1));
    im.count = 0;
    im.frustumCulled = false;
    this.parts = im;
    this.partLife = new WeakMap();
    this.colorCache = new Map();
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.scene.add(im);
    // Soft round sprite for dust and spray.
    this.puffTex = softTexture();
    // Contact shadow: a soft dark disc right under each fighter, bomb and crate.
    this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false });
    this.swishGeo = new THREE.RingGeometry(0.72, 1, 20, 1, -0.9, 1.8).rotateX(-Math.PI / 2);
  }

  blob() {
    const m = new THREE.Mesh(this.blobGeo, this.blobMat.clone());
    m.renderOrder = 2;
    this.scene.add(m);
    return m;
  }

  buildMarkers() {
    const K = kit();
    this.marker = new THREE.Mesh(K.torus, new THREE.MeshBasicMaterial({ color: '#55efc4', fog: false }));
    this.marker.rotation.x = Math.PI / 2;
    this.marker.position.y = 1.5;
    this.scene.add(this.marker);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(18, 80, 700, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#dcf5ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beam.position.y = 350;
    this.beam.visible = false;
    this.scene.add(this.beam);
  }

  // ---------- per frame ----------
  // view: { cw, ch, dpr, s, cx, cy, midX, midY } — the framing the engine chose (pixels per unit s at the
  // framed floor point (cx, cy), drawn at screen point (midX, midY)).
  render(view) {
    const { cw, ch, dpr, s, cx, cy, midX, midY } = view;
    const pr = Math.min(dpr, this.qs.cfg.pr);
    if (this.size.w !== cw || this.size.h !== ch || this.size.pr !== pr) {
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(cw, ch, false);
      this.size = { w: cw, h: ch, pr };
    }
    const cam = this.camera;
    if (view.cam) {
      // A set shot (the title screen): explicit eye, target, lens and on-screen offset.
      const v = view.cam;
      cam.fov = v.fov;
      cam.position.set(v.pos.x, v.pos.y, v.pos.z);
      cam.lookAt(v.look.x, v.look.y, v.look.z);
      const D = cam.position.distanceTo(this.v.set(v.look.x, v.look.y, v.look.z));
      cam.near = Math.max(10, D * 0.1);
      cam.far = D * 3 + 7000;
      cam.setViewOffset(cw, ch, v.offX, v.offY, cw, ch); // negative x: the subject sits right of centre
    } else {
      const D = ch / (2 * s * Math.tan((FOV * Math.PI) / 360));
      cam.fov = FOV;
      cam.position.set(cx, D * Math.sin(PITCH), cy + D * Math.cos(PITCH));
      cam.lookAt(cx, 0, cy);
      cam.near = Math.max(10, D * 0.15);
      cam.far = D * 2 + 7000;
      cam.setViewOffset(cw, ch, cw / 2 - midX, ch / 2 - midY, cw, ch);
    }
    cam.aspect = cw / ch;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.viewS = s;
    const now = this.e.anim;
    this.dt = this.lastT == null ? 0 : clamp(now - this.lastT, 0, 0.05);
    this.lastT = now;

    this.syncArena();
    this.syncFighters();
    this.syncGhosts();
    this.syncBombs();
    this.syncCrates();
    this.syncBlasts();
    this.syncParticles();
    this.syncFx();
    this.syncDecals(1 / s);
    this.renderer.render(this.scene, cam);
  }

  project(x, y, hgt = 0) {
    const v = this.v.set(x, hgt, y).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  syncArena() {
    const e = this.e;
    const k = easeOut(e.reveal);
    this.env.group.position.y = e.reduced ? 0 : -(1 - k) * 160;
    for (const f of this.env.anim) f(e.anim, e.reduced);
    const ok = e.reveal > 0.6 ? clamp((e.reveal - 0.6) / 0.4, 0.05, 1) : 0;
    const alive = e.fighters.filter((f) => !f.dead);
    for (const ob of this.env.obs) {
      ob.g.visible = ok > 0;
      ob.g.scale.y = ok || 0.05;
      const o = ob.o;
      // See-through while a fighter stands behind it, so nobody disappears.
      const hidden = o.height > 50 && alive.some((f) => f.y < o.y + o.h / 2 && f.y > o.y - o.h / 2 - (o.height * 0.75) / Math.tan(PITCH) && Math.abs(f.x - o.x) < o.w / 2 + f.r);
      if (ob.hidden !== hidden) {
        ob.hidden = hidden;
        for (const m of ob.mats) m.opacity = hidden ? 0.5 : 1;
        ob.g.traverse((c) => { if (c.material === kit().ink) c.visible = !hidden; });
      }
    }
    const ls = e.lastStand;
    if (ls && ls.t < 2.6 && !ls.f.dead) {
      const a = Math.min(1, ls.t / 0.3) * (ls.t > 2 ? (2.6 - ls.t) / 0.6 : 1);
      this.beam.visible = true;
      this.beam.position.set(ls.f.x, 350, ls.f.y);
      this.beam.material.opacity = 0.22 * a;
    } else this.beam.visible = false;
  }

  syncFighters() {
    const e = this.e;
    const seen = new Set();
    let markerOn = false;
    for (const f of e.fighters) {
      seen.add(f);
      let g = this.fighters.get(f);
      if (!g) {
        g = new Fighter3D(kindOf(f), f.r, f.variant);
        g.shadow = this.blob();
        this.scene.add(g.root);
        this.fighters.set(f, g);
      }
      const tr = this.trackOf(f);
      const sk = e.spawnK(f);
      if (f.dead || sk < 0) {
        g.root.visible = false;
        g.shadow.visible = false;
        if (f.dead && tr.falling && !tr.splashed) this.splash(tr.lx, tr.ly, tr);
        tr.falling = false;
        continue;
      }
      const p = this.pose(f, g, sk);
      g.update(p);
      this.effectsFor(f, g, p, tr);
      // Contact shadow: tight and dark on the floor, smaller and fainter in the air, gone over the drop.
      const onFloor = f.falling === 0;
      g.shadow.visible = onFloor;
      if (onFloor) {
        const up = Math.max(0, p.lift);
        const k = 1 / (1 + up / 90);
        const s = f.r * 2.5 * (0.6 + 0.4 * k);
        g.shadow.scale.set(s, 1, s * 0.9);
        g.shadow.position.set(f.x, this.env.group.position.y + 1.2, f.y);
        g.shadow.material.opacity = 0.65 * k;
      }
      if (p.marker) {
        markerOn = true;
        const pulse = e.reduced ? 1 : 1 + Math.sin(e.anim * 4) * 0.06;
        this.marker.position.set(f.x, 1.5 + this.env.group.position.y, f.y);
        this.marker.scale.set(f.r * 1.35 * pulse, f.r * 1.35 * pulse, 6);
      }
    }
    this.marker.visible = markerOn;
    for (const [f, g] of this.fighters) if (!seen.has(f)) { this.scene.remove(g.root, g.shadow); g.shadow.material.dispose(); g.dispose(); this.fighters.delete(f); }
  }

  trackOf(f) {
    let t = this.track.get(f);
    if (!t) { t = { hitT: f.hitT, falling: false, splashed: false, lx: f.x, ly: f.y, hop: 0 }; this.track.set(f, t); }
    return t;
  }

  // Cosmetic reactions to what the engine just did to this fighter.
  effectsFor(f, g, p, tr) {
    const e = this.e;
    if (f.hitT !== tr.hitT) {
      tr.hitT = f.hitT;
      // A landed hit: a short dust kick at the defender's feet, thrown along the hit.
      const d = f.recoil || { x: 0, y: 1 };
      const big = f.lastHitKind === 'bomb';
      for (let i = 0; i < (big ? 9 : 6); i++) {
        const a = Math.atan2(d.y, d.x) + Math.PI + (Math.random() - 0.5) * 1.6;
        const sp = 60 + Math.random() * 120;
        this.puff(f.x + Math.cos(a) * f.r * 0.6, f.y + Math.sin(a) * f.r * 0.6, 4, { vx: Math.cos(a) * sp * 0.4 + d.x * sp, vz: Math.sin(a) * sp * 0.4 + d.y * sp, vy: 40 + Math.random() * 50, size: 14 + Math.random() * 10, life: 0.35 + Math.random() * 0.15 });
      }
    }
    while (g.events.length) {
      const ev = g.events.shift();
      if (ev === 'stomp') {
        // Rusty's boot coming down before a swing: a low ring of dust round the planted foot.
        const ft = g.boots?.[0]?.getWorldPosition(this.v) || { x: f.x, z: f.y };
        const bx = ft.x;
        const bz = ft.z;
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          this.puff(bx + Math.cos(a) * 10, bz + Math.sin(a) * 8, 2, { vx: Math.cos(a) * 110, vz: Math.sin(a) * 80, vy: 18, size: 13, life: 0.42 });
        }
      } else if (ev === 'skid') {
        for (let i = 0; i < 5; i++) this.puff(f.x + (Math.random() - 0.5) * 16, f.y + (Math.random() - 0.5) * 16, 3, { vx: f.vx * 0.3 + (Math.random() - 0.5) * 40, vz: f.vy * 0.3 + (Math.random() - 0.5) * 40, vy: 30, size: 12 + Math.random() * 8, life: 0.35 });
      }
    }
    // Landing from a floppy hop.
    if (tr.hop > 8 && (f.hopY || 0) < 1) for (let i = 0; i < 4; i++) this.puff(f.x, f.y, 3, { vx: (Math.random() - 0.5) * 120, vz: (Math.random() - 0.5) * 80, vy: 25, size: 12, life: 0.3 });
    tr.hop = f.hopY || 0;
    if (f.falling > 0) {
      tr.falling = true;
      tr.lx = f.x;
      tr.ly = f.y;
      if (!tr.splashed && this.env.waterY != null && p.lift <= this.env.waterY + 20) this.splash(f.x, f.y, tr);
    } else { tr.falling = false; tr.splashed = false; }
  }

  // Fighter breaking the basin's surface: a white crown of spray, then rings that run out across the
  // water at the ripple speed, so the nearest buoys lift and tip as the wave front passes them.
  splash(x, y, tr) {
    if (tr) tr.splashed = true;
    const wy = this.env.waterY;
    if (wy == null) return;
    this.env.ripples.push({ x, z: y, t: this.e.anim });
    const life = this.e.reduced ? 0.8 : RIPPLE_LIFE;
    for (let i = 0; i < (this.e.reduced ? 1 : 3); i++) {
      const ring = new THREE.Mesh(kit().torus, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, opacity: 0 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, wy + 2 + i * 0.3, y);
      this.scene.add(ring);
      const delay = i * 0.22;
      this.fx.push({ m: ring, t: 0, life: life + delay, step: (fx) => {
        const age = Math.max(0, fx.t - delay);
        const r = 16 + RIPPLE_V * age * (1 - i * 0.12);
        ring.scale.set(r, r, 7 - i * 2);
        ring.material.opacity = age <= 0 ? 0 : 0.85 * (1 - age / life) ** 1.5 * (1 - i * 0.25);
      } });
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 90;
      this.puff(x, y, wy + 4, { vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 160 + Math.random() * 160, g: 520, size: 10 + Math.random() * 10, life: 0.6, color: '#f4fbff' });
    }
  }

  puff(x, z, y, { vx = 0, vy = 0, vz = 0, g = -60, size = 14, life = 0.4, color = this.look.dust } = {}) {
    if (this.e.reduced || this.fx.length >= Math.min(MAX_FX, this.qs.cfg.fx)) return;
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, color, transparent: true, depthWrite: false, fog: false }));
    m.position.set(x, y + this.env.group.position.y, z);
    m.scale.setScalar(size);
    this.scene.add(m);
    this.fx.push({ m, t: 0, life, vx, vy, vz, g, size, step: (fx, k, dt) => {
      fx.vy -= fx.g * dt;
      m.position.x += fx.vx * dt;
      m.position.y += fx.vy * dt;
      m.position.z += fx.vz * dt;
      fx.vx *= Math.exp(-4 * dt);
      fx.vz *= Math.exp(-4 * dt);
      m.scale.setScalar(fx.size * (1 + 1.2 * k));
      m.material.opacity = 0.85 * (1 - k) * (1 - k);
    } });
  }

  // A whiffed punch: a fast pale arc in front of the glove, gone in a blink.
  swish(f, g) {
    if (this.e.reduced) return;
    const m = new THREE.Mesh(this.swishGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const yaw = Math.atan2(f.face.x, f.face.y);
    m.rotation.y = yaw + Math.PI / 2;
    m.position.set(f.x, (g.B ? (g.B.hip + g.B.sh[0]) * g.u : 60) + this.env.group.position.y, f.y);
    const R = f.r + 46;
    m.scale.set(R, 1, R);
    this.scene.add(m);
    this.fx.push({ m, t: 0, life: 0.16, step: (fx, k) => { m.material.opacity = 0.85 * (1 - k); m.rotation.y = yaw + Math.PI / 2 - 0.5 * k; } });
  }

  syncFx() {
    const dt = this.dt;
    for (const fx of this.fx) {
      fx.t += dt;
      const k = Math.min(1, fx.t / fx.life);
      fx.step(fx, k, dt);
    }
    const dead = this.fx.filter((fx) => fx.t >= fx.life);
    if (dead.length) {
      for (const fx of dead) { this.scene.remove(fx.m); fx.m.material.dispose(); }
      this.fx = this.fx.filter((fx) => fx.t < fx.life);
    }
    for (const sw of this.e.swings) {
      if (this.seenSwings.has(sw)) continue;
      this.seenSwings.add(sw);
      if (sw.miss) this.swish(sw.f, this.fighters.get(sw.f) || {});
    }
  }

  // The engine's pose inputs, turned into the 3D figure's: drop-in, ring-out fall, floppy hits, attacks.
  pose(f, g, sk) {
    const e = this.e;
    const since = (t) => (t == null ? Infinity : e.anim - t);
    const isP = f === (e.me || e.player);
    const sp = f.speed || 1;
    let lift = 0;
    let scale = 1;
    let tumbleAng = 0;
    let axis = null;
    let sqx = 1;
    let sqy = 1;
    let flail = f.falling > 0;
    let dizzy = 0;
    let hop = 0;
    if (f.falling > 0) {
      // Over the lip and down: slow at first (carried out past the edge), then dropping into the space below.
      const k = Math.min(1, f.falling / 0.9);
      lift = -k * k * this.look.fallD;
      scale = 1 - 0.15 * k;
      const d = norm(f.kx + f.vx, f.ky + f.vy);
      axis = new THREE.Vector3(d.y, 0, -d.x);
      tumbleAng = k * (e.reduced ? 0.6 : 2.2);
    } else if (sk < 1) {
      lift = (1 - sk) ** 2 * 320;
    }
    const fl = f.flop;
    f.hopY = 0;
    if (fl && f.falling === 0 && sk >= 1) {
      const d = e.anim - fl.t;
      const a = fl.amp;
      if (e.reduced) {
        if (d < 0.2) { sqx = 1.08; sqy = 0.92; }
      } else if (d < 0.42) {
        const uu = d / 0.42;
        hop = Math.sin(Math.PI * uu) * 42 * Math.min(1.3, a);
        lift += hop;
        f.hopY = hop;
        axis = new THREE.Vector3(fl.dir.y, 0, -fl.dir.x).normalize();
        tumbleAng = a > 1.15 ? Math.PI * 2 * (1 - (1 - uu) ** 2) : Math.sin(Math.PI * uu) * 0.9 * Math.min(1, a);
        flail = true;
      } else if (d < 0.62) {
        const q = Math.sin((Math.PI * (d - 0.42)) / 0.2) * 0.3 * Math.min(1, a);
        sqx = 1 + q;
        sqy = 1 - q;
      }
      if (a >= 0.9 && d > 0.4 && d < 1.4) dizzy = Math.min(1, (1.4 - d) / 0.3);
    }
    const sw = e.swings.find((x) => x.f === f);
    const tr = this.trackOf(f);
    if (sw && tr.sw !== sw) { tr.sw = sw; tr.swStart = e.anim; tr.swMiss = !!sw.miss; }
    const sAge = tr.sw ? e.anim - tr.swStart : Infinity;
    const HOLD = tr.swMiss ? 0 : 0.08; // a landed punch holds the contact pose for a beat
    const swing = sAge < 0.34 ? (sAge < HOLD ? 0.35 : 0.35 + 0.65 * Math.min(1, (sAge - HOLD) / (0.34 - HOLD))) : null;
    // Pinky's throwing lane: while she moves to a new spot, her upper body turns toward her target.
    const tgt = f.type === 'bomber' && !f.dead ? (f.ai?.target || e.player) : null;
    const aim = tgt && !tgt.dead && (f.ai?.plan || Math.hypot(f.vx, f.vy) > 60) ? norm(tgt.x - f.x, tgt.y - f.y) : null;
    const blink = f.inv > 0 && f.falling === 0 && sk >= 1 && Math.floor(e.anim * 12) % 2 === 0;
    const windK = f.windK || 0;
    const pl = since(f.plantT);
    return {
      x: f.x, y: f.y, lift, scale, sqx, sqy, tumbleAxis: axis, tumbleAng, dizzy, blink,
      face: f.face,
      t: e.anim + f.seed,
      anim: e.anim,
      move: f.move, // what the fighter is asking for (stick or bot steering); vel is what it is doing
      vel: { x: f.vx / sp, y: f.vy / sp },
      gs: Math.hypot(f.vx, f.vy), // ground speed (arena units/s): drives the foot cadence
      swing,
      miss: tr.swMiss,
      aim,
      windup: windK,
      hold: f.windMode === 'throw',
      glow: windK > 0.55 ? windK : 0,
      throwAge: since(f.throwT),
      hitK: since(f.hitT) < 0.22 ? 1 - since(f.hitT) / 0.22 : 0,
      recoil: f.recoil,
      plant: pl < 0.45 ? Math.sin((Math.PI * pl) / 0.45) : 0,
      lean: f.lean,
      tug: f.tug || 0,
      tugPull: f.tugPull || 0,
      frozen: f.frozen > 0,
      shield: f.shield > 0,
      reduced: e.reduced,
      flail,
      marker: isP && !e.titleShot && f.falling === 0 && !hop && sk >= 1,
    };
  }

  syncGhosts() {
    const e = this.e;
    const seen = new Set();
    for (const gh of e.ghosts) {
      seen.add(gh);
      let g = this.ghosts.get(gh);
      if (!g) {
        g = new Fighter3D(gh.kind, gh.r, gh.variant);
        g.yaw = Math.atan2(gh.face.x, gh.face.y);
        this.scene.add(g.root);
        this.ghosts.set(gh, g);
      }
      const k = gh.t / 0.7;
      const ez = 1 - (1 - k) ** 2;
      const d = norm(gh.dir.x, gh.dir.y);
      g.update({
        x: gh.x + gh.dir.x * 150 * ez, y: gh.y + gh.dir.y * 150 * ez, lift: Math.sin(k * Math.PI) * 110,
        scale: Math.max(0.01, (1 - 0.35 * k) * (1 - k ** 4)), tumbleAxis: new THREE.Vector3(d.y, 0, -d.x),
        tumbleAng: e.reduced ? 0.5 : k * 7, flail: true, hitK: 0.5, dizzy: 1 - k, anim: e.anim, t: e.anim, reduced: true, face: gh.face, snap: true,
      });
    }
    for (const [gh, g] of this.ghosts) if (!seen.has(gh)) { this.scene.remove(g.root); g.dispose(); this.ghosts.delete(gh); }
  }

  syncBombs() {
    const e = this.e;
    const K = kit();
    const seen = new Set();
    for (const b of e.bombs) {
      if (b.done) continue;
      seen.add(b);
      let m = this.bombs.get(b);
      if (!m) {
        const grp = new THREE.Group();
        const body = new THREE.Mesh(K.sphere, toon(b.type === 'ice' ? '#5bc0eb' : b.type === 'sticky' ? '#55a630' : '#1d1d24'));
        body.scale.setScalar(15);
        body.castShadow = true;
        const ink = new THREE.Mesh(K.sphere, K.ink);
        ink.scale.setScalar(1.12);
        body.add(ink);
        const fuse = new THREE.Mesh(K.cyl, toon('#5a4a3a'));
        fuse.scale.set(2.4, 9, 2.4);
        fuse.position.set(3, 18, 0);
        const spark = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: '#ffd166' }));
        spark.scale.setScalar(5);
        spark.position.set(4, 24, 0);
        grp.add(body, fuse, spark);
        this.scene.add(grp);
        m = { grp, body, spark, base: body.material.color.clone(), shadow: this.blob(), z: b.z };
        this.bombs.set(b, m);
      }
      const rate = b.fuse < 0.4 ? 22 : b.fuse < 0.8 ? 14 : 7;
      const blink = b.fuse < 1.1 && Math.floor(b.fuse * rate) % 2 === 0;
      m.body.material.color.copy(blink ? RED : m.base);
      m.body.material.emissive.setRGB(blink ? 0.5 : 0, 0, 0);
      const hot = e.reduced || Math.sin(e.anim * 40 + b.born * 7) > 0;
      m.spark.material.color.set(hot ? '#ffd166' : '#ff6b35');
      m.spark.scale.setScalar(hot ? 5.5 : 4);
      m.grp.position.set(b.x, b.z + 15, b.y);
      if (!e.reduced && b.z > 2) m.grp.rotation.z = (e.anim - b.born) * 6;
      // Landing shadow straight below the bomb: shrinks and darkens as it comes down.
      const over = e.onPlat(b.x, b.y);
      m.shadow.visible = over;
      if (over) {
        const k = 1 / (1 + b.z / 70);
        m.shadow.scale.set(34 * (0.5 + 0.5 * k), 1, 34 * (0.5 + 0.5 * k));
        m.shadow.position.set(b.x, 1.4, b.y);
        m.shadow.material.opacity = 0.75 * k;
      }
      if (m.z > 6 && b.z <= 0.5) for (let i = 0; i < 3; i++) this.puff(b.x, b.y, 3, { vx: b.vx * 0.2 + (Math.random() - 0.5) * 60, vz: b.vy * 0.2 + (Math.random() - 0.5) * 60, vy: 20, size: 9, life: 0.25 });
      m.z = b.z;
    }
    for (const [b, m] of this.bombs) if (!seen.has(b)) { this.scene.remove(m.grp, m.shadow); m.body.material.dispose(); m.spark.material.dispose(); m.shadow.material.dispose(); this.bombs.delete(b); }
  }

  syncCrates() {
    const e = this.e;
    const K = kit();
    const seen = new Set();
    for (const c of e.crates) {
      seen.add(c);
      let m = this.crates.get(c);
      if (!m) {
        const grp = new THREE.Group();
        const box = new THREE.Mesh(K.box, new THREE.MeshLambertMaterial({ map: crateTexture(c.type) }));
        box.scale.setScalar(36);
        box.castShadow = true;
        const ring = new THREE.Mesh(K.torus, new THREE.MeshBasicMaterial({ color: '#ffeaa7', transparent: true, depthWrite: false }));
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(30, 30, 4);
        ring.position.y = 2;
        grp.add(box, ring);
        this.scene.add(grp);
        m = { grp, box, ring };
        this.crates.set(c, m);
      }
      const bob = e.reduced ? 0 : Math.sin(c.t * 4) * 5;
      m.grp.position.set(c.x, 0, c.y);
      m.box.position.y = 30 + bob;
      if (!e.reduced) m.box.rotation.y = c.t * 1.2;
      m.ring.material.opacity = 0.5 + 0.3 * Math.sin(c.t * 5);
    }
    for (const [c, m] of this.crates) if (!seen.has(c)) { this.scene.remove(m.grp); m.ring.material.dispose(); m.box.material.dispose(); this.crates.delete(c); }
  }

  syncBlasts() {
    const e = this.e;
    const K = kit();
    const seen = new Set();
    for (const x of e.explosions) {
      seen.add(x);
      let m = this.blasts.get(x);
      if (!m) {
        const ice = x.type === 'ice';
        const shell = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: ice ? '#78dcff' : '#ff9a3c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        const core = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: ice ? '#ffffff' : '#fff2b0', transparent: true, depthWrite: false, fog: false }));
        this.scene.add(shell, core);
        m = { shell, core };
        this.blasts.set(x, m);
        // Smoke and grit thrown up off the floor.
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 120 + Math.random() * 160;
          this.puff(x.x + Math.cos(a) * 20, x.y + Math.sin(a) * 20, 6, { vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 60 + Math.random() * 80, size: 26 + Math.random() * 16, life: 0.6, color: ice ? '#dff6ff' : '#8a8178' });
        }
      }
      const k = Math.min(1, x.t / 0.5);
      const rr = x.R * (0.3 + 0.7 * Math.sqrt(k));
      const y = rr * (0.45 + 0.35 * k);
      m.shell.position.set(x.x, y, x.y);
      m.shell.scale.setScalar(rr * 0.72);
      m.shell.material.opacity = 0.85 * (1 - k);
      m.core.position.set(x.x, y, x.y);
      m.core.scale.setScalar(rr * 0.42 * (1 - k * 0.6));
      m.core.material.opacity = Math.max(0, 1 - k * 1.6);
    }
    for (const [x, m] of this.blasts) if (!seen.has(x)) { this.scene.remove(m.shell, m.core); m.shell.material.dispose(); m.core.material.dispose(); this.blasts.delete(x); }
  }

  syncParticles() {
    const e = this.e;
    const im = this.parts;
    let n = 0;
    for (const pt of e.particles) {
      if (n >= MAX_PARTS) break;
      let l0 = this.partLife.get(pt);
      if (l0 == null) { l0 = Math.max(0.05, pt.life); this.partLife.set(pt, l0); }
      const k = clamp(1 - pt.life / l0, 0, 1);
      const hgt = 6 + Math.sin(Math.PI * k) * 46;
      const sz = pt.size * 1.15 * clamp(pt.life * 2, 0.15, 1);
      this.m4.compose(this.v.set(pt.x, hgt, pt.y), this.q, new THREE.Vector3(sz, sz, sz));
      im.setMatrixAt(n, this.m4);
      im.setColorAt(n, this.colour(pt.color));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  colour(str) {
    let c = this.colorCache.get(str);
    if (!c) {
      const m = /rgba?\(([^)]+)\)/.exec(str);
      if (m) {
        const [r, g, b] = m[1].split(',').map((v) => parseFloat(v) / 255);
        c = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
      } else c = new THREE.Color(str.length === 9 ? str.slice(0, 7) : str);
      this.colorCache.set(str, c);
    }
    return c;
  }

  // Live floor marks (bomb rings, routes, swings, ring-out arrows...) drawn by the engine with its 2D
  // code onto a flat texture lying on the floor. The texture is only re-sent when something is on it.
  syncDecals(px) {
    const { w, h } = this.e.plat;
    const ctx = this.decalCtx;
    const c = this.decalCanvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.decalWas) ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(DECAL_RES, 0, 0, DECAL_RES, (w / 2 + DECAL_M) * DECAL_RES, (h / 2 + DECAL_M) * DECAL_RES);
    const any = this.e.drawDecals(ctx, Math.max(px, 1.4 / DECAL_RES / 1.6));
    if (any || this.decalWas) this.decalTex.needsUpdate = true;
    this.decal.visible = any;
    this.decal.position.y = 0.8 + this.env.group.position.y;
    this.decalWas = any;
  }

  dispose() {
    for (const g of [...this.fighters.values(), ...this.ghosts.values()]) g.dispose();
    const keep = new Set(Object.values(kit()));
    this.scene.traverse((o) => {
      if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map && m.map !== kit().star && !Object.values(crateTex).includes(m.map)) m.map.dispose(); if (m !== kit().ink) m.dispose(); }
    });
    this.decalTex.dispose();
    // The context itself goes with its canvas (React may mount the same canvas again in development,
    // so it is not forced lost here).
    this.renderer.dispose();
  }
}

const RED = new THREE.Color('#ff3b3b');
const norm = (x, y) => {
  const l = Math.hypot(x, y);
  return l > 1e-4 ? { x: x / l, y: y / l } : { x: 0, y: 1 };
};
const easeOut = (k) => 1 - (1 - k) ** 3;

// A screen-space sky: the colour at the top of the frame down to the haze at the horizon. Only the
// title shot sees much of it; the fight camera looks down at the arena.
function skyTexture([top, mid, horizon]) {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, top);
  gr.addColorStop(0.55, mid);
  gr.addColorStop(1, horizon);
  g.fillStyle = gr;
  g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  r.addColorStop(0, 'rgba(10,12,20,0.95)');
  r.addColorStop(0.55, 'rgba(10,12,20,0.6)');
  r.addColorStop(1, 'rgba(10,12,20,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return t;
}

const crateTex = {};
function crateTexture(type) {
  if (crateTex[type]) return crateTex[type];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#c98b3f';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#4a2c0d';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);
  g.strokeStyle = 'rgba(74,44,13,0.35)';
  g.lineWidth = 3;
  for (const y of [42, 86]) { g.beginPath(); g.moveTo(10, y); g.lineTo(118, y); g.stroke(); }
  g.font = '64px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(POWERUPS[type]?.icon || '?', 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  crateTex[type] = t;
  return t;
}

export { LOOK };
