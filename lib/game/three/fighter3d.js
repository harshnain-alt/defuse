// The fighters in the 3D view: chunky toy figures built from simple shapes (no models to load).
// Each keeps the identity of its 2D art (colour, gloves, signature gear), so the briefing cards,
// the AI Lab and the docs still match what you see in the arena.
//
// Local frame: feet on y = 0, the fighter faces +z, its right hand (the punching hand) is at -x.
// All sizes are in units of u = hitbox radius x art scale, so a boss is simply a bigger figure.
import * as THREE from 'three';
import { CHARACTERS } from '../art';

const INK = 0x14151c;
const SKIN = { recruit: '#f2c9a0', grunt: '#c98d5f', bomber: '#f6d2b5', ninja: '#f2c9a0', boss: '#b9835c', dummy: '#e0b872' };
const SIZE = 1.3; // 3D figures stand a bit bigger than their hitbox, like the 2D art (cosmetic only)
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;

let shared = null;
export function kit() {
  if (shared) return shared;
  // Three-step toon ramp: flat cartoon shading that reads at phone size.
  const grad = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
  grad.minFilter = THREE.NearestFilter;
  grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  shared = {
    grad,
    sphere: new THREE.SphereGeometry(1, 18, 12),
    dome: new THREE.SphereGeometry(1, 18, 7, 0, Math.PI * 2, 0, Math.PI / 2),
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
    torus: new THREE.TorusGeometry(1, 0.14, 8, 30),
    ink: new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }),
    star: starTexture(),
  };
  return shared;
}

export function toon(color, o = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: kit().grad, ...o });
}

function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffe878';
  g.strokeStyle = '#7a5a00';
  g.lineWidth = 4;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12 : 28;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Radius of a band that sits snugly round a head of radius R at height y above its centre.
const hug = (R, y) => Math.sqrt(Math.max(0, R * R - y * y)) * 1.04;

// A shape with a dark outline shell (inverted hull), so figures keep the inked look of the 2D art.
function part(parent, geo, mat, pos, scale, ink = 2.4) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  if (ink) {
    const o = new THREE.Mesh(geo, kit().ink);
    o.scale.setScalar(1 + ink / Math.min(scale[0], scale[1], scale[2]));
    m.add(o);
  }
  parent.add(m);
  return m;
}

export class Fighter3D {
  constructor(kind, r) {
    const K = kit();
    const c = CHARACTERS[kind] || CHARACTERS.recruit;
    this.kind = kind;
    this.c = c;
    const u = r * (c.art || 1.3) * SIZE;
    this.u = u;
    this.root = new THREE.Group();
    // Tumble pivot at the body's middle, so a flip turns the figure over in place.
    this.tumble = new THREE.Group();
    this.tumble.position.y = 1.25 * u;
    this.root.add(this.tumble);
    this.inner = new THREE.Group();
    this.inner.position.y = -1.25 * u;
    this.tumble.add(this.inner);
    this.yawG = new THREE.Group();
    this.inner.add(this.yawG);
    this.body = new THREE.Group();
    this.yawG.add(this.body);
    this.m = {
      main: toon(c.color),
      dark: toon(c.dark || c.color),
      skin: toon(SKIN[kind] || SKIN.recruit),
      glove: toon(c.glove || '#eeeeee'),
      cuff: toon(c.cuff || '#333333'),
      shoe: toon('#262833'),
      white: toon('#ffffff'),
      black: toon('#15151b'),
      steel: toon('#9aa6b2'),
      gold: toon('#ffd32a'),
      red: toon('#e74c3c'),
    };
    this.yaw = 0;
    if (kind === 'dummy') this.buildDummy(u);
    else this.buildFighter(kind, c, u);

    // Shared extras: ice block, shield bubble, dizzy stars.
    this.ice = new THREE.Mesh(K.box, new THREE.MeshToonMaterial({ color: '#bdf0ff', gradientMap: K.grad, transparent: true, opacity: 0.55, depthWrite: false }));
    this.ice.scale.set(2.1 * u, 3.4 * u, 2.1 * u);
    this.ice.position.y = 1.6 * u;
    this.ice.visible = false;
    this.inner.add(this.ice);
    this.bubble = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: '#74b9ff', transparent: true, opacity: 0.22, depthWrite: false }));
    this.bubble.scale.setScalar(1.75 * u);
    this.bubble.position.y = 1.5 * u;
    this.bubble.visible = false;
    this.inner.add(this.bubble);
    this.stars = [];
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: K.star, transparent: true, depthWrite: false }));
      s.scale.setScalar(0.5 * u);
      s.visible = false;
      this.root.add(s);
      this.stars.push(s);
    }
  }

  buildFighter(kind, c, u) {
    const K = kit();
    const m = this.m;
    const rx = c.rx || 0.9;
    const ry = c.ry || 1;
    const tx = 0.72 * rx * u;
    const ty = 0.78 * ry * u;
    const tz = 0.62 * u * (0.6 + 0.4 * rx);
    const torsoY = 1.15 * u;
    this.torso = part(this.body, K.sphere, m.main, [0, torsoY, 0], [tx, ty, tz]);
    // Belt / jacket hem band.
    part(this.body, K.cyl, m.dark, [0, torsoY - 0.32 * u, 0], [tx * 0.94, 0.2 * u, tz * 0.94], 0);
    const headR = (kind === 'boss' ? 0.6 : 0.56) * u;
    const headY = torsoY + ty + headR * 0.72;
    this.headY = headY;
    this.head = new THREE.Group();
    this.head.position.set(0, headY, 0);
    this.body.add(this.head);
    const headMat = kind === 'ninja' ? m.dark : m.skin;
    part(this.head, K.sphere, headMat, [0, 0, 0], [headR, headR, headR]);
    // Eyes
    const eyeY = kind === 'ninja' ? 0.06 * u : 0.02 * u;
    if (kind === 'ninja') part(this.head, K.box, m.skin, [0, eyeY, headR * 0.62], [headR * 1.35, 0.24 * u, headR * 0.7], 0);
    for (const sx of [-1, 1]) {
      part(this.head, K.sphere, m.white, [sx * 0.2 * u, eyeY, headR * 0.86], [0.12 * u, 0.14 * u, 0.08 * u], 0);
      part(this.head, K.sphere, m.black, [sx * 0.2 * u, eyeY, headR * 0.95], [0.065 * u, 0.08 * u, 0.04 * u], 0);
    }
    this.topH = headY + headR;
    if (kind === 'recruit') {
      // Academy helmet with a split visor and a gold chest badge.
      part(this.head, K.dome, m.main, [0, 0.04 * u, 0], [headR * 1.06, headR * 1.0, headR * 1.06]);
      for (const sx of [-1, 1]) {
        const v = part(this.head, K.box, toon('#103f3a'), [sx * 0.17 * u, 0.24 * u, headR * 0.86], [0.3 * u, 0.13 * u, 0.12 * u], 0);
        v.rotation.z = sx * 0.12;
      }
      part(this.body, K.sphere, m.gold, [-0.28 * u, torsoY + 0.25 * u, tz * 0.92], [0.09 * u, 0.09 * u, 0.05 * u], 0);
      this.topH = headY + headR * 1.04;
    } else if (kind === 'grunt') {
      // Heavy brow, a steel shoulder guard on the punching side.
      const brow = part(this.head, K.box, m.dark, [0, 0.2 * u, headR * 0.82], [0.52 * u, 0.1 * u, 0.16 * u], 0);
      brow.rotation.x = -0.2;
      part(this.body, K.box, m.steel, [-tx * 0.88, torsoY + ty * 0.62, 0], [0.5 * u, 0.26 * u, 0.62 * u]);
    } else if (kind === 'bomber') {
      // Goggles on a strap, and a round bomb pack on the back with a lit fuse.
      const sr = hug(headR, 0.2 * u);
      const strap = part(this.head, K.torus, m.dark, [0, 0.2 * u, 0], [sr, sr, sr * 0.9], 0);
      strap.rotation.x = Math.PI / 2;
      for (const sx of [-1, 1]) {
        const g = part(this.head, K.cyl, toon('#9fe3ff'), [sx * 0.19 * u, 0.22 * u, headR * 0.86], [0.13 * u, 0.1 * u, 0.13 * u], 1);
        g.rotation.x = Math.PI / 2;
      }
      part(this.body, K.sphere, m.black, [0, torsoY + 0.1 * u, -tz - 0.3 * u], [0.46 * u, 0.46 * u, 0.46 * u]);
      part(this.body, K.cyl, toon('#5a4a3a'), [0, torsoY + 0.62 * u, -tz - 0.3 * u], [0.05 * u, 0.22 * u, 0.05 * u], 0);
      this.packSpark = part(this.body, K.sphere, new THREE.MeshBasicMaterial({ color: '#ffd166' }), [0, torsoY + 0.78 * u, -tz - 0.3 * u], [0.1 * u, 0.1 * u, 0.1 * u], 0);
    } else if (kind === 'ninja') {
      // Red headband whose two tails stream behind.
      const br = hug(headR, 0.22 * u);
      const band = part(this.head, K.torus, m.red, [0, 0.22 * u, 0], [br, br, br * 0.7], 0);
      band.rotation.x = Math.PI / 2;
      this.tails = [];
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.08 * u, 0.22 * u, -br * 0.95);
        this.head.add(pivot);
        part(pivot, K.box, m.red, [0, 0, -0.32 * u], [0.12 * u, 0.06 * u, 0.62 * u], 0);
        this.tails.push({ pivot, sx });
      }
    } else if (kind === 'boss') {
      // Crest helmet in gold and a bandolier of three bombs.
      part(this.head, K.dome, m.dark, [0, 0.06 * u, 0], [headR * 1.08, headR * 1.0, headR * 1.08]);
      part(this.head, K.box, m.gold, [0, headR * 0.95, 0], [0.12 * u, 0.36 * u, headR * 1.7]);
      const brow = part(this.head, K.box, toon('#2a1010'), [0, 0.12 * u, headR * 0.84], [0.56 * u, 0.1 * u, 0.16 * u], 0);
      brow.rotation.x = -0.25;
      const bd = part(this.body, K.torus, toon('#5b3a1e'), [0, torsoY + 0.08 * u, 0], [tx * 1.0, ty * 1.0, tz * 1.12], 0);
      bd.rotation.set(Math.PI / 2, 0.5, 0);
      for (let i = -1; i <= 1; i++) {
        part(this.body, K.sphere, m.black, [i * 0.28 * u, torsoY + 0.08 * u - i * 0.16 * u, tz * 1.02], [0.15 * u, 0.15 * u, 0.15 * u], 0);
      }
      this.topH = headY + headR * 1.4;
    }

    // Gloves: lead (right, punching) and rear (left, throwing).
    const gr = (c.gloveR || 0.3) * 1.15 * u;
    const padded = kind === 'grunt' || kind === 'boss';
    const gs = (k) => (padded ? [gr * k * 1.05, gr * k * 0.92, gr * k * 1.12] : [gr * k, gr * k, gr * k]);
    this.lead = new THREE.Group();
    this.rear = new THREE.Group();
    this.yawG.add(this.lead, this.rear);
    this.leadMesh = part(this.lead, K.sphere, m.glove, [0, 0, 0], gs(c.leadK || 1));
    this.rearMesh = part(this.rear, K.sphere, m.glove, [0, 0, 0], gs(c.rearK || 1));
    for (const [g, k] of [[this.lead, c.leadK || 1], [this.rear, c.rearK || 1]]) {
      const cf = part(g, K.cyl, m.cuff, [0, 0, -gr * k * 0.75], [gr * k * 0.7, gr * k * 0.35, gr * k * 0.7], 0);
      cf.rotation.x = Math.PI / 2;
    }
    if (kind === 'grunt') part(this.lead, K.box, m.steel, [0, gr * 0.75, gr * 0.15], [gr * 1.1, gr * 0.3, gr * 1.1], 0);
    this.heldBomb = part(this.rear, K.sphere, m.black, [0, gr + 0.25 * u, 0], [0.3 * u, 0.3 * u, 0.3 * u]);
    this.heldBomb.visible = false;
    if (kind === 'bomber') {
      // Long throwing sleeve: a limb from the left shoulder to the throwing hand.
      this.arm = part(this.yawG, K.cyl, m.dark, [0, 0, 0], [0.13 * u, 1, 0.13 * u], 1);
      this.shoulder = new THREE.Vector3(0.72 * tx + 0.1 * u, torsoY + 0.35 * u, 0);
    }

    // Feet
    const st = (c.stance || 0.4) * 0.85 * u + 0.12 * u;
    this.stance = st;
    this.feet = [-1, 1].map((sx) => part(this.yawG, K.sphere, m.shoe, [sx * st, 0.13 * u, 0.06 * u], [0.25 * u, 0.15 * u, 0.36 * u]));
    if (kind === 'grunt') {
      this.feet[0].scale.set(0.32 * u, 0.18 * u, 0.44 * u);
      part(this.feet[0], K.sphere, m.steel, [0, 0.2, 0.62], [0.55, 0.55, 0.45], 0);
    }
    this.hands = { gr, tx, torsoY };
  }

  buildDummy(u) {
    const K = kit();
    const m = this.m;
    const wood = toon('#8a5a2b');
    part(this.yawG, K.cyl, wood, [0, 0.55 * u, 0], [0.13 * u, 1.1 * u, 0.13 * u]);
    part(this.yawG, K.cyl, wood, [0, 0.05 * u, 0], [0.55 * u, 0.1 * u, 0.55 * u]);
    this.torso = part(this.body, K.sphere, m.main, [0, 1.45 * u, 0], [0.78 * u, 0.82 * u, 0.7 * u]);
    const rope = part(this.body, K.torus, toon('#a0743c'), [0, 1.2 * u, 0], [0.72 * u, 0.72 * u, 0.5 * u], 0);
    rope.rotation.x = Math.PI / 2;
    this.headY = 2.6 * u;
    this.head = new THREE.Group();
    this.head.position.y = this.headY;
    this.body.add(this.head);
    part(this.head, K.sphere, m.skin, [0, 0, 0], [0.48 * u, 0.48 * u, 0.48 * u]);
    for (const sx of [-1, 1]) {
      for (const a of [-0.7, 0.7]) {
        const x = part(this.head, K.box, m.black, [sx * 0.17 * u, 0.04 * u, 0.44 * u], [0.2 * u, 0.04 * u, 0.04 * u], 0);
        x.rotation.z = a;
      }
    }
    this.topH = this.headY + 0.48 * u;
  }

  // p: { x, y, lift, face, t, move, swing, windup, hold, throwK, hitK, lean, frozen, shield, flail,
  //      tumbleAxis, tumbleAng, scale, sqx, sqy, blink, dizzy, anim, reduced, glow }
  update(p) {
    const u = this.u;
    this.root.position.set(p.x, p.lift || 0, p.y);
    this.root.visible = !p.blink;
    // Facing: turn smoothly toward the facing direction (shortest way round).
    if (p.face) {
      const target = Math.atan2(p.face.x, p.face.y);
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (p.snap ? 1 : 0.35);
      this.yawG.rotation.y = this.yaw;
    }
    // Tumble (floppy hit, ring-out) around the body's middle.
    if (p.tumbleAng) this.tumble.quaternion.setFromAxisAngle(p.tumbleAxis, p.tumbleAng);
    else this.tumble.quaternion.identity();
    const sc = p.scale || 1;
    this.inner.scale.set(sc * (p.sqx || 1), sc * (p.sqy || 1), sc * (p.sqx || 1));
    this.ice.visible = !!p.frozen;
    this.bubble.visible = !!p.shield;
    const hk = clamp01(p.hitK || 0);
    const flash = hk * 0.8;
    for (const k of ['main', 'skin', 'dark']) this.m[k].emissive.setRGB(flash, flash, flash);
    // Dizzy stars circle the head after a big hit.
    for (let i = 0; i < 3; i++) {
      const s = this.stars[i];
      s.visible = p.dizzy > 0;
      if (!s.visible) continue;
      const a = p.anim * 7 + (i * Math.PI * 2) / 3;
      s.position.set(Math.cos(a) * 0.95 * u, this.topH + 0.25 * u, Math.sin(a) * 0.95 * u);
      s.material.opacity = p.dizzy;
    }
    if (this.kind === 'dummy') {
      this.body.rotation.x = -0.35 * hk;
      return;
    }

    const t = p.t || 0;
    const still = p.reduced || p.frozen;
    const mv = p.move || { x: 0, y: 0 };
    const speed = clamp01(Math.hypot(mv.x, mv.y));
    const moving = speed > 0.15 && !still;
    const ph = t * 14;
    const step = moving ? Math.sin(ph) : 0;
    const bob = still ? 0 : moving ? Math.abs(Math.sin(ph)) * 0.08 * u : Math.sin(t * 3) * 0.025 * u;
    const ext = p.swing == null ? 0 : p.swing < 0.35 ? p.swing / 0.35 : 1 - (p.swing - 0.35) / 0.65;
    const w = p.hold ? 0 : clamp01(p.windup || 0) * (1 - ext);
    const hw = p.hold ? clamp01(p.windup || 0) : 0;

    // Body: bob, crouch before a punch, lean into turns, rock back when hit, shoulders turn to throw.
    this.body.position.y = bob - 0.1 * u * w;
    this.body.rotation.set(-0.38 * hk + 0.12 * ext, -0.35 * w + 0.45 * hw - 0.25 * ext, -(p.lean || 0) * 0.16);

    // Feet: alternate steps while walking, set wider before a punch.
    const st = this.stance * (1 + 0.25 * w);
    const [fr, fl] = this.feet;
    fr.position.set(-st, 0.13 * u + Math.max(0, step) * 0.14 * u, 0.06 * u + step * 0.3 * u);
    fl.position.set(st, 0.13 * u + Math.max(0, -step) * 0.14 * u, 0.06 * u - step * 0.3 * u);

    // Gloves
    const { tx, torsoY } = this.hands;
    const sideX = tx + 0.14 * u;
    const idle = still ? 0 : Math.sin(t * 3 + 1) * 0.04 * u;
    let L = { x: -sideX, y: torsoY - 0.05 * u + idle + bob, z: 0.48 * u - step * 0.25 * u };
    let R = { x: sideX, y: torsoY - 0.05 * u - idle + bob, z: 0.48 * u + step * 0.25 * u };
    if (w > 0) L = { x: lerp(L.x, -sideX - 0.1 * u, w), y: lerp(L.y, torsoY + 0.25 * u, w), z: lerp(L.z, -0.15 * u, w) };
    if (ext > 0) L = { x: lerp(L.x, -0.25 * u, ext), y: lerp(L.y, torsoY + 0.25 * u, ext), z: lerp(L.z, 1.55 * u, ext) };
    if (hw > 0) R = { x: lerp(R.x, sideX + 0.1 * u, hw), y: lerp(R.y, torsoY + 1.05 * u, hw), z: lerp(R.z, -0.5 * u, hw) };
    if (p.throwK != null && p.throwK < 1) {
      const k = p.throwK;
      R = { x: 0.35 * u, y: torsoY + 0.7 * u - 0.4 * u * k, z: 0.6 * u + 0.9 * u * (1 - k) };
    }
    if (p.flail) {
      const wob = still ? 0 : Math.sin(p.anim * 30) * 0.25 * u;
      L = { x: -sideX - 0.15 * u, y: this.headY + 0.25 * u + wob, z: 0.1 * u };
      R = { x: sideX + 0.15 * u, y: this.headY + 0.25 * u - wob, z: 0.1 * u };
    }
    this.lead.position.set(L.x, L.y, L.z);
    this.rear.position.set(R.x, R.y, R.z);
    this.heldBomb.visible = hw > 0.05 && !p.flail;
    const glow = p.glow || 0;
    this.m.glove.emissive.setRGB(glow * 0.55, glow * 0.42, glow * 0.05);
    if (this.arm) {
      // Stretch the sleeve between the shoulder and the throwing glove.
      const a = this.shoulder;
      const b = this.rear.position;
      const d = new THREE.Vector3().subVectors(b, a);
      const len = Math.max(0.01, d.length());
      this.arm.position.copy(a).addScaledVector(d, 0.5);
      this.arm.scale.y = len;
      this.arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    }
    if (this.tails) {
      const wave = still ? 0 : Math.sin(t * (moving ? 18 : 6));
      for (const tl of this.tails) {
        tl.pivot.rotation.set(-0.25 - (moving ? 0.35 : 0) + wave * 0.18, tl.sx * 0.25 + wave * 0.1 * tl.sx, 0);
      }
    }
    if (this.packSpark) this.packSpark.scale.setScalar((0.08 + (still ? 0.02 : Math.abs(Math.sin(p.anim * 40))) * 0.05) * u);
    if (this.head) this.head.rotation.y = still ? 0 : Math.sin(t * 1.3) * 0.08;
  }

  dispose() {
    for (const mt of Object.values(this.m)) mt.dispose();
    this.ice.material.dispose();
    this.bubble.material.dispose();
    for (const s of this.stars) s.material.dispose();
    // Accessory materials made inline are released with the scene traversal.
    this.root.traverse((o) => {
      if (o.isMesh && o.material !== kit().ink && !Object.values(this.m).includes(o.material)) o.material.dispose?.();
    });
  }
}
