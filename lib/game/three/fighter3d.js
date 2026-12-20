// The fighters in the 3D view: toy figures with jointed arms and legs, built from simple shapes
// (no models to load). The same figures are used in fights, the briefing portraits and the results.
//
// Local frame: feet on y = 0, the fighter faces +z, its right hand (the lead, punching hand) is at -x.
// Sizes are in units of u = hitbox radius x art scale, so a boss is simply a bigger figure.
//
// Each figure has one move that tells you who it is at phone size:
//  - the recruit leans into a sprint and skids when it stops hard;
//  - Rusty plants his back foot and drops his lead shoulder before a punch;
//  - Pinky stands side-on, shifts her weight back, steps sideways for a clear angle and follows through.
// The poses come from the engine's own state (wind-up, swing, throw time, hit time), so contact and
// release happen on the frames where the game resolves them.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CHARACTERS } from '../art';

const INK = 0x14151c;
const SIZE = 1.3; // figures stand a bit bigger than their hitbox (cosmetic only)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (k) => k * k * (3 - 2 * k);

let shared = null;
export function kit() {
  if (shared) return shared;
  // Three-step toon ramp: flat cartoon shading that reads at phone size.
  const grad = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
  grad.minFilter = THREE.NearestFilter;
  grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  shared = {
    grad,
    sphere: new THREE.SphereGeometry(1, 16, 12),
    dome: new THREE.SphereGeometry(1, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2),
    box: new THREE.BoxGeometry(1, 1, 1),
    rbox: new RoundedBoxGeometry(1, 1, 1, 2, 0.18),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.CylinderGeometry(0.75, 1, 1, 16, 1, true),
    capsule: new THREE.CapsuleGeometry(1, 2, 4, 10), // radius 1, total height 4
    torus: new THREE.TorusGeometry(1, 0.14, 8, 28),
    visor: new THREE.CylinderGeometry(1, 1, 1, 20, 1, true, -1.15, 2.3), // a wide front band
    ink: new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }),
    star: starTexture(),
  };
  return shared;
}

export function toon(color, o = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: kit().grad, ...o });
}
const shiny = (color, o = {}) => new THREE.MeshPhongMaterial({ color, shininess: 70, specular: 0x9aa4b0, ...o });

// Worn paint for Rusty's mitt: bright where the metal shows through (shines), dark where paint remains.
let scuff = null;
function scuffTexture() {
  if (scuff) return scuff;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#3a3a3a';
  g.fillRect(0, 0, 64, 64);
  let s = 11;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.6})`;
    g.beginPath();
    g.ellipse(r() * 64, r() * 64, 1 + r() * 5, 1 + r() * 2.5, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  scuff = new THREE.CanvasTexture(c);
  return scuff;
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

// A shape with a dark outline shell (inverted hull), so figures keep an inked look at phone size.
function part(parent, geo, mat, pos, scale, ink = 2.2) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  if (ink) {
    const o = new THREE.Mesh(geo, kit().ink);
    o.scale.set(1 + ink / scale[0], 1 + ink / scale[1], 1 + ink / scale[2]);
    m.add(o);
  }
  parent.add(m);
  return m;
}

// Body plans, in u. hip: pelvis height; torso: chest centre above the pelvis and its radii;
// sh: shoulders; twist: how far the torso turns side-on at rest (Pinky throws side-on).
const BUILD = {
  recruit: {
    hip: 0.8, thigh: 0.42, shin: 0.42, legR: 0.13, hipW: 0.2, boot: [0.21, 0.15, 0.34], stanceW: 0.3,
    torso: [0.52, 0.58, 0.56, 0.47], sh: [0.8, 0.55], upper: 0.38, fore: 0.37, armR: 0.12,
    head: [1.42, 0.55], glove: 0.26, leadK: 1, rearK: 1, twist: 0.22, lean: 0.38, spring: 1,
  },
  grunt: {
    hip: 0.56, thigh: 0.31, shin: 0.31, legR: 0.2, hipW: 0.33, boot: [0.29, 0.18, 0.42], stanceW: 0.44,
    torso: [0.62, 0.86, 0.68, 0.66], sh: [0.98, 0.88], upper: 0.36, fore: 0.36, armR: 0.18,
    head: [1.5, 0.47], glove: 0.3, leadK: 1.9, rearK: 0.8, twist: 0.28, lean: 0.16, spring: 0.3,
  },
  bomber: {
    hip: 1.02, thigh: 0.52, shin: 0.53, legR: 0.11, hipW: 0.15, boot: [0.16, 0.13, 0.3], stanceW: 0.3,
    torso: [0.56, 0.42, 0.62, 0.38], sh: [0.94, 0.44], upper: 0.5, fore: 0.48, armR: 0.1,
    head: [1.58, 0.48], glove: 0.22, leadK: 1, rearK: 1, twist: 0.95, lean: 0.2, spring: 0.5,
  },
  ninja: {
    hip: 0.86, thigh: 0.45, shin: 0.45, legR: 0.12, hipW: 0.18, boot: [0.16, 0.12, 0.29], stanceW: 0.36,
    torso: [0.5, 0.52, 0.54, 0.42], sh: [0.78, 0.5], upper: 0.4, fore: 0.4, armR: 0.11,
    head: [1.38, 0.5], glove: 0.22, leadK: 1, rearK: 1, twist: 0.5, lean: 0.3, spring: 0.8,
  },
  boss: {
    hip: 0.74, thigh: 0.4, shin: 0.4, legR: 0.2, hipW: 0.3, boot: [0.27, 0.18, 0.4], stanceW: 0.42,
    torso: [0.66, 0.82, 0.74, 0.66], sh: [1.04, 0.84], upper: 0.42, fore: 0.42, armR: 0.18,
    head: [1.62, 0.56], glove: 0.42, leadK: 1.1, rearK: 1, twist: 0.25, lean: 0.15, spring: 0.3,
  },
};

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

// One arm or leg: two capsules with an inked outline, posed by two-bone IK.
class Limb {
  constructor(parent, mat, r, l1, l2) {
    const K = kit();
    this.r = r;
    this.l1 = l1;
    this.l2 = l2;
    this.segs = [l1, l2].map(() => {
      const m = new THREE.Mesh(K.capsule, mat);
      m.castShadow = true;
      const ink = new THREE.Mesh(K.capsule, K.ink);
      m.add(ink);
      parent.add(m);
      return { m, ink };
    });
    this.mid = new THREE.Vector3();
  }

  // a: root joint, b: end target, pole: a point the middle joint bends toward.
  pose(a, b, pole) {
    const { l1, l2 } = this;
    const d = new THREE.Vector3().subVectors(b, a);
    let len = d.length();
    const maxL = (l1 + l2) * 0.999;
    if (len > maxL) { d.multiplyScalar(maxL / len); len = maxL; }
    len = Math.max(len, Math.abs(l1 - l2) + 1e-3);
    const dir = d.clone().divideScalar(len);
    const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const pd = new THREE.Vector3().subVectors(pole, a);
    pd.addScaledVector(dir, -pd.dot(dir));
    if (pd.lengthSq() < 1e-6) pd.set(0, -1, 0);
    pd.normalize();
    this.mid.copy(a).addScaledVector(dir, along).addScaledVector(pd, h);
    const end = a.clone().addScaledVector(dir, len);
    this.seg(this.segs[0], a, this.mid);
    this.seg(this.segs[1], this.mid, end);
    return end;
  }

  seg(s, p, q) {
    const d = new THREE.Vector3().subVectors(q, p);
    const len = Math.max(1e-3, d.length());
    const r = this.r;
    const sy = (len + 2 * r) / 4;
    s.m.position.copy(p).addScaledVector(d, 0.5);
    s.m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    s.m.scale.set(r, sy, r);
    s.ink.scale.set(1 + 2 / r, 1 + 2 / sy, 1 + 2 / r);
  }
}

export class Fighter3D {
  constructor(kind, r, variant = null) {
    const K = kit();
    // Co-op P2: the same recruit in an amber jacket, with a radio pack and antenna, so the two
    // teammates differ in shape as well as colour.
    const base = CHARACTERS[kind] || CHARACTERS.recruit;
    const c = variant === 'p2' ? { ...base, color: '#ffb020', dark: '#9a5a00', cuff: '#9a5a00' } : base;
    this.variant = variant;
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
    this.m = {
      main: toon(c.color),
      dark: toon(c.dark || c.color),
      skin: toon(kind === 'grunt' ? '#c8b89a' : kind === 'boss' ? '#b9835c' : '#f2c9a0'),
      glove: toon(c.glove || '#eeeeee'),
      cuff: toon(c.cuff || '#333333'),
      shoe: toon('#262833'),
      boot: toon('#f1ead8'),
      white: toon('#ffffff'),
      black: toon('#15151b'),
      steel: shiny('#9aa6b2'),
      gold: toon('#ffd32a'),
      red: toon('#e74c3c'),
    };
    // Materials that answer the low sun differently: Rusty's big mitt is worn red metal (a warm,
    // broken highlight where the paint has rubbed off), Pinky's jacket is soft fabric (smooth shading,
    // no shine), the recruit's visor is glossy (set where the visor is built).
    if (kind === 'grunt') this.m.glove = new THREE.MeshPhongMaterial({ color: c.glove, specular: '#ffcf96', shininess: 42, specularMap: scuffTexture() });
    if (kind === 'bomber') this.m.main = new THREE.MeshLambertMaterial({ color: c.color });
    this.yaw = 0;
    this.ph = 0;
    this.lastAnim = null;
    this.spd = 0;
    this.skid = 0;
    this.skidDir = new THREE.Vector3(0, 0, 1);
    this.brake = 0;
    this.brakeDir = new THREE.Vector3(0, 0, 1);
    this.lane = 0;
    this.events = []; // visual events for the world (dust on a skid)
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
    const variant = this.variant;
    const K = kit();
    const m = this.m;
    const B = BUILD[kind] || BUILD.recruit;
    this.B = B;
    // Torso group: origin at the pelvis. Turning, leaning and dropping a shoulder rotate it; the
    // shoulders and hips are read back from it, so the limbs follow.
    this.torso = new THREE.Group();
    this.torso.rotation.order = 'YXZ';
    this.yawG.add(this.torso);
    const [cy, rx, ry, rz] = B.torso;
    const T = this.torso;

    if (kind === 'grunt') {
      // Rusty: a heavy maintenance chassis. Boxy body, steel panels, a tool tank on the back.
      this.chest = part(T, K.rbox, m.main, [0, cy * u, 0], [rx * 2 * u, ry * 2 * u, rz * 2 * u]);
      part(T, K.rbox, m.dark, [0, (cy - ry * 0.75) * u, 0], [rx * 1.9 * u, 0.26 * u, rz * 1.9 * u], 0);
      part(T, K.box, m.steel, [0, (cy + 0.05) * u, rz * u * 0.99], [rx * 1.1 * u, ry * 0.9 * u, 0.06 * u], 0);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) part(T, K.sphere, m.steel, [sx * rx * 0.4 * u, (cy + 0.05 + sy * ry * 0.3) * u, rz * u * 1.03], [0.05 * u, 0.05 * u, 0.04 * u], 0);
      part(T, K.cyl, m.steel, [0, (cy + 0.1) * u, -rz * 1.1 * u], [0.34 * u, 0.9 * u, 0.34 * u]);
      part(T, K.cyl, m.dark, [0, (cy + 0.6) * u, -rz * 1.1 * u], [0.12 * u, 0.25 * u, 0.12 * u], 0);
      // Shoulder guard over the lead arm.
      const g = part(T, K.rbox, m.steel, [-B.sh[1] * u, (B.sh[0] + 0.12) * u, 0], [0.5 * u, 0.3 * u, 0.62 * u]);
      g.rotation.z = 0.25;
    } else if (kind === 'boss') {
      this.chest = part(T, K.sphere, m.main, [0, cy * u, 0], [rx * u, ry * u, rz * u]);
      part(T, K.cyl, m.dark, [0, (cy - ry * 0.55) * u, 0], [rx * 0.95 * u, 0.24 * u, rz * 0.95 * u], 0);
    } else {
      // A short jacket: chest plus a flared hem.
      this.chest = part(T, K.sphere, m.main, [0, cy * u, 0], [rx * u, ry * u, rz * u]);
      const hem = part(T, K.cone, m.main, [0, (cy - ry * 0.62) * u, 0], [rx * 1.02 * u, 0.32 * u, rz * 1.02 * u], 0);
      hem.material = m.main;
      part(T, K.cyl, m.dark, [0, (cy - ry * 0.82) * u, 0], [rx * 0.9 * u, 0.1 * u, rz * 0.9 * u], 0);
    }
    // Pelvis
    part(T, K.sphere, m.dark, [0, 0.02 * u, 0], [B.hipW * 1.7 * u, 0.22 * u, rz * 0.8 * u], 1.6);

    // Head
    const [hy, hr] = B.head;
    this.head = new THREE.Group();
    this.head.position.set(0, hy * u, 0);
    T.add(this.head);
    const H = this.head;
    const R = hr * u;
    this.headR = R;
    if (kind === 'grunt') {
      // A boxy maintenance head with a lamp and a single wide eye slot.
      part(H, K.rbox, m.skin, [0, 0, 0], [R * 2, R * 1.7, R * 1.8]);
      part(H, K.box, m.black, [0, 0.04 * u, R * 0.91], [R * 1.5, R * 0.38, 0.05 * u], 0);
      for (const sx of [-1, 1]) part(H, K.sphere, new THREE.MeshBasicMaterial({ color: '#ffe066' }), [sx * R * 0.38, 0.04 * u, R * 0.95], [0.09 * u, 0.09 * u, 0.04 * u], 0);
      part(H, K.cyl, m.dark, [0, R * 0.95, 0], [R * 0.9, 0.12 * u, R * 0.9], 0);
      const lamp = part(H, K.cyl, m.gold, [0, R * 1.08, R * 0.3], [0.12 * u, 0.1 * u, 0.12 * u], 1);
      lamp.rotation.x = 1.2;
    } else {
      part(H, K.sphere, kind === 'ninja' ? m.dark : m.skin, [0, 0, 0], [R, R * 0.98, R]);
      const eyeY = kind === 'ninja' ? 0.06 * u : 0;
      if (kind === 'ninja') part(H, K.box, m.skin, [0, eyeY, R * 0.62], [R * 1.35, 0.24 * u, R * 0.7], 0);
      if (kind !== 'recruit') {
        for (const sx of [-1, 1]) {
          part(H, K.sphere, m.white, [sx * 0.19 * u, eyeY, R * 0.86], [0.12 * u, 0.14 * u, 0.08 * u], 0);
          part(H, K.sphere, m.black, [sx * 0.19 * u, eyeY, R * 0.95], [0.065 * u, 0.08 * u, 0.04 * u], 0);
        }
      }
    }
    this.topH = B.hip * u + hy * u + R;

    if (kind === 'recruit') {
      // Courier: a short teal jacket with a collar, a strap across the chest to a hip pouch, and one
      // broad visor across the face under a short cap.
      part(H, K.dome, m.dark, [0, 0.12 * u, -0.02 * u], [R * 1.04, R * 0.82, R * 1.04], 1.6);
      const brim = part(H, K.cyl, m.dark, [0, 0.2 * u, R * 0.5], [R * 0.62, 0.04 * u, R * 0.45], 0);
      brim.rotation.x = 0.3;
      // The visor is tipped up toward the gameplay camera and lighter than the jacket, so it reads
      // from above as a bright band across the face.
      const visor = new THREE.Mesh(K.visor, shiny('#1f6f78', { shininess: 120, specular: 0xd8ffff }));
      visor.material.emissive = new THREE.Color('#0d4a4f');
      visor.scale.set(R * 1.08, 0.36 * u, R * 1.08);
      visor.position.set(0, -0.01 * u, 0.02 * u);
      visor.rotation.x = -0.28;
      visor.castShadow = true;
      H.add(visor);
      const glint = new THREE.Mesh(K.box, new THREE.MeshBasicMaterial({ color: '#b8fff2' }));
      glint.scale.set(R * 1.0, 0.04 * u, 0.02 * u);
      glint.position.set(0, 0.1 * u, R * 1.02);
      glint.rotation.x = -0.28;
      H.add(glint);
      const collar = part(T, K.torus, m.dark, [0, (cy + ry * 0.8) * u, 0], [rx * 0.7 * u, rz * 0.7 * u, 0.6 * u], 0);
      collar.rotation.x = Math.PI / 2;
      const strap = part(T, K.box, toon('#f2b134'), [0, cy * u, rz * 0.98 * u], [0.12 * u, ry * 2.1 * u, 0.05 * u], 0);
      strap.rotation.z = 0.75;
      part(T, K.rbox, toon(variant === 'p2' ? '#2c6fd6' : '#f2b134'), [rx * 0.95 * u, (cy - ry * 0.7) * u, 0.1 * u], [0.22 * u, 0.26 * u, 0.3 * u], 1.4);
      this.topH += 0.05 * u;
      if (variant === 'p2') {
        // Radio pack on the back and a whip antenna with a ball tip: P2 reads by outline alone.
        part(T, K.rbox, toon('#3a3f4b'), [0, (cy + 0.04) * u, -(rz + 0.14) * u], [0.5 * u, 0.62 * u, 0.26 * u], 1.4);
        const ant = part(T, K.cyl, m.dark, [0.16 * u, (cy + 0.62) * u, -(rz + 0.2) * u], [0.03 * u, 0.62 * u, 0.03 * u], 0);
        ant.rotation.x = -0.18;
        part(T, K.sphere, new THREE.MeshBasicMaterial({ color: '#ffe066' }), [0.16 * u, (cy + 0.95) * u, -(rz + 0.26) * u], [0.09 * u, 0.09 * u, 0.09 * u], 0);
        this.topH += 0.25 * u;
      }
    } else if (kind === 'bomber') {
      // Pinky: goggles pushed up on the head, a tall backpack with a counterweight on an arm.
      const sr = R * 1.02;
      const strap = part(H, K.torus, m.dark, [0, 0.26 * u, 0], [sr, sr, sr * 0.9], 0);
      strap.rotation.x = Math.PI / 2 - 0.25;
      for (const sx of [-1, 1]) {
        const g = part(H, K.cyl, shiny('#9fe3ff'), [sx * 0.18 * u, 0.34 * u, R * 0.8], [0.13 * u, 0.09 * u, 0.13 * u], 1);
        g.rotation.x = Math.PI / 2 - 0.5;
      }
      part(T, K.rbox, m.dark, [0, (cy + 0.05) * u, -(rz + 0.2) * u], [0.62 * u, 0.9 * u, 0.4 * u]);
      const arm = part(T, K.cyl, m.steel, [0, (cy + 0.62) * u, -(rz + 0.42) * u], [0.04 * u, 0.6 * u, 0.04 * u], 0);
      arm.rotation.x = -0.5;
      this.weight = part(T, K.sphere, m.black, [0, (cy + 0.92) * u, -(rz + 0.6) * u], [0.2 * u, 0.2 * u, 0.2 * u], 1.6);
      this.packSpark = part(this.weight, K.sphere, new THREE.MeshBasicMaterial({ color: '#ffd166' }), [0, 1.15, 0], [0.35, 0.35, 0.35], 0);
      this.topH = Math.max(this.topH, B.hip * u + (cy + 1.12) * u);
    } else if (kind === 'ninja') {
      const br = R * 1.03;
      const band = part(H, K.torus, m.red, [0, 0.2 * u, 0], [br, br, br * 0.7], 0);
      band.rotation.x = Math.PI / 2;
      this.tails = [];
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.08 * u, 0.2 * u, -br * 0.95);
        H.add(pivot);
        part(pivot, K.box, m.red, [0, 0, -0.32 * u], [0.12 * u, 0.06 * u, 0.62 * u], 0);
        this.tails.push({ pivot, sx });
      }
    } else if (kind === 'boss') {
      part(H, K.dome, m.dark, [0, 0.06 * u, 0], [R * 1.08, R * 1.0, R * 1.08]);
      part(H, K.box, m.gold, [0, R * 0.95, 0], [0.12 * u, 0.36 * u, R * 1.7]);
      const brow = part(H, K.box, toon('#2a1010'), [0, 0.12 * u, R * 0.84], [0.56 * u, 0.1 * u, 0.16 * u], 0);
      brow.rotation.x = -0.25;
      const bd = part(T, K.torus, toon('#5b3a1e'), [0, cy * u, 0], [rx * u, ry * u, rz * 1.12 * u], 0);
      bd.rotation.set(Math.PI / 2, 0.5, 0);
      for (let i = -1; i <= 1; i++) part(T, K.sphere, m.black, [i * 0.28 * u, (cy - i * 0.16) * u, rz * 1.02 * u], [0.15 * u, 0.15 * u, 0.15 * u], 0);
      this.topH = B.hip * u + hy * u + R * 1.4;
    } else if (kind === 'grunt') {
      this.topH += 0.12 * u;
    }

    // Limbs. Arms: the right (lead) arm is at -x. Legs end in boots.
    const sleeve = kind === 'grunt' || kind === 'boss' ? m.dark : kind === 'ninja' ? m.dark : m.main;
    this.arms = [-1, 1].map((sx) => new Limb(this.yawG, sleeve, B.armR * u, B.upper * u, B.fore * u));
    this.legs = [-1, 1].map((sx) => new Limb(this.yawG, kind === 'bomber' ? m.dark : m.dark, B.legR * u, B.thigh * u, B.shin * u));

    // Hands: gloves with a thumb and a cuff. Rusty's lead glove is a huge padded mitt; his rear hand is
    // a small steel clamp.
    const gr = B.glove * u;
    this.gloves = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      this.yawG.add(g);
      const k = sx < 0 ? B.leadK : B.rearK;
      if (kind === 'grunt' && sx > 0) {
        part(g, K.rbox, m.steel, [0, 0, 0.04 * u], [0.26 * u, 0.22 * u, 0.24 * u], 1.6);
        for (const s of [-1, 1]) part(g, K.box, m.steel, [s * 0.08 * u, 0, 0.18 * u], [0.06 * u, 0.12 * u, 0.16 * u], 0);
      } else {
        const mitt = part(g, K.sphere, m.glove, [0, 0, gr * k * 0.15], [gr * k * 1.02, gr * k * 0.92, gr * k * 1.15]);
        part(g, K.sphere, m.glove, [-sx * gr * k * 0.7, gr * k * 0.2, gr * k * 0.15], [gr * k * 0.38, gr * k * 0.38, gr * k * 0.45], 1.4);
        const cf = part(g, K.cyl, m.cuff, [0, 0, -gr * k * 0.75], [gr * k * 0.72, gr * k * 0.36, gr * k * 0.72], 0);
        cf.rotation.x = Math.PI / 2;
        if (kind === 'grunt') {
          // Padding stripes on the big mitt.
          for (const z of [-0.2, 0.25]) {
            const band = part(g, K.torus, m.cuff, [0, 0, gr * k * z], [gr * k * 0.98, gr * k * 0.88, gr * k * 0.6], 0);
            band.rotation.x = 0;
          }
          this.bigMitt = mitt;
        }
      }
      return g;
    });
    this.lead = this.gloves[0];
    this.rear = this.gloves[1];
    this.heldBomb = part(this.rear, K.sphere, m.black, [0, gr * 0.9 + 0.2 * u, 0.05 * u], [0.27 * u, 0.27 * u, 0.27 * u]);
    this.heldBomb.visible = false;
    this.boots = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      this.yawG.add(g);
      const [bx, by, bz] = B.boot;
      part(g, K.sphere, kind === 'recruit' ? m.boot : m.shoe, [0, by * 0.9 * u, bz * 0.35 * u], [bx * u, by * u, bz * u]);
      // Recruit: light boots with a dark sole, so the feet read against the deck and the jacket.
      if (kind === 'recruit') part(g, K.sphere, m.shoe, [0, by * 0.35 * u, bz * 0.35 * u], [bx * 1.06 * u, by * 0.45 * u, bz * 1.06 * u], 0);
      if (kind === 'grunt') part(g, K.sphere, m.steel, [0, by * 1.0 * u, bz * 1.0 * u], [bx * 0.8 * u, by * 0.8 * u, bz * 0.4 * u], 0);
      return g;
    });
  }

  buildDummy(u) {
    const K = kit();
    const m = this.m;
    const wood = toon('#8a5a2b');
    part(this.yawG, K.cyl, wood, [0, 0.55 * u, 0], [0.13 * u, 1.1 * u, 0.13 * u]);
    part(this.yawG, K.cyl, wood, [0, 0.05 * u, 0], [0.55 * u, 0.1 * u, 0.55 * u]);
    this.body = new THREE.Group();
    this.yawG.add(this.body);
    part(this.body, K.sphere, m.main, [0, 1.45 * u, 0], [0.78 * u, 0.82 * u, 0.7 * u]);
    const rope = part(this.body, K.torus, toon('#a0743c'), [0, 1.2 * u, 0], [0.72 * u, 0.72 * u, 0.5 * u], 0);
    rope.rotation.x = Math.PI / 2;
    const head = new THREE.Group();
    head.position.y = 2.6 * u;
    this.body.add(head);
    part(head, K.sphere, m.skin, [0, 0, 0], [0.48 * u, 0.48 * u, 0.48 * u]);
    for (const sx of [-1, 1]) {
      for (const a of [-0.7, 0.7]) {
        const x = part(head, K.box, m.black, [sx * 0.17 * u, 0.04 * u, 0.44 * u], [0.2 * u, 0.04 * u, 0.04 * u], 0);
        x.rotation.z = a;
      }
    }
    this.topH = 2.6 * u + 0.48 * u;
  }

  // World direction (arena x, y) into this figure's local frame (x: its left, z: forward).
  local(x, y) {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return { x: x * c - y * s, z: x * s + y * c };
  }

  // p: { x, y, lift, face, anim, t, move, vel, swing, miss, windup, hold, throwAge, hitK, recoil, plant,
  //      lean, frozen, shield, flail, tumbleAxis, tumbleAng, scale, sqx, sqy, blink, dizzy, reduced, snap }
  update(p) {
    const u = this.u;
    this.root.position.set(p.x, p.lift || 0, p.y);
    this.root.visible = !p.blink;
    const dt = this.lastAnim == null ? 0 : clamp(p.anim - this.lastAnim, 0, 0.05);
    this.lastAnim = p.anim;
    if (p.face) {
      const target = Math.atan2(p.face.x, p.face.y);
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (p.snap ? 1 : 1 - Math.exp(-22 * Math.max(dt, 0.016)));
      this.yawG.rotation.y = this.yaw;
    }
    if (p.tumbleAng) this.tumble.quaternion.setFromAxisAngle(p.tumbleAxis, p.tumbleAng);
    else this.tumble.quaternion.identity();
    const sc = p.scale || 1;
    this.inner.scale.set(sc * (p.sqx || 1), sc * (p.sqy || 1), sc * (p.sqx || 1));
    this.ice.visible = !!p.frozen;
    this.bubble.visible = !!p.shield;
    const hk = clamp01(p.hitK || 0);
    const flash = hk * 0.5;
    for (const k of ['main', 'skin', 'dark']) this.m[k].emissive.setRGB(flash, flash, flash);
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
    this.pose(p, dt, hk);
  }

  pose(p, dt, hk) {
    const u = this.u;
    const B = this.B;
    const kind = this.kind;
    const still = p.reduced || p.frozen;
    const t = p.t || 0;
    const mv = p.move || { x: 0, y: 0 };
    const vel = p.vel || mv;
    const inSpd = clamp01(Math.hypot(mv.x, mv.y));
    const spd = clamp(Math.hypot(vel.x, vel.y), 0, 1.3);
    const lv = this.local(vel.x, vel.y);
    const ldir = spd > 0.05 ? { x: lv.x / spd, z: lv.z / spd } : { x: 0, z: 1 };
    const moving = spd > 0.12 && !still;

    // Foot cadence follows ground speed (arena units/s), so a heavy slow fighter steps slower than a
    // sprinting recruit; at rest the feet settle.
    const gs = p.gs ?? spd * 220;
    if (moving) this.ph += dt * clamp(4.5 + gs * 0.052, 5, 19);
    const gait = moving ? Math.min(1, spd * 1.4) : 0;
    const strideK = clamp(gs / 230, 0.35, 1.15); // longer strides at speed

    // Reversing: the stick points against the current run. The fighter drops low and brakes before
    // turning (the input still acts at once: only the pose blends).
    const lm = this.local(mv.x, mv.y);
    const against = inSpd > 0.4 && this.spd > 0.42 && (lm.x * lv.x + lm.z * lv.z) / (inSpd * spd || 1) < -0.25;
    const bk = against && !still && !p.flail ? 1 : 0;
    if (bk && this.brake < 0.05) { this.brakeDir.set(ldir.x, 0, ldir.z); if (kind === 'recruit') this.events.push('skid'); }
    this.brake = lerp(this.brake, bk, 1 - Math.exp(-(bk ? 20 : 7) * dt));
    const br = kind === 'recruit' ? this.brake : this.brake * 0.5;

    // Recruit: a hard stop from a sprint turns into a short skid.
    if (kind === 'recruit' && !still && dt > 0) {
      if (this.skid <= 0 && this.spd > 0.72 && inSpd < 0.15 && !p.flail) {
        this.skid = 0.3;
        this.skidDir.set(ldir.x, 0, ldir.z);
        this.events.push('skid');
      }
      this.skid = Math.max(0, this.skid - dt);
    }
    this.spd = lerp(this.spd, spd, 1 - Math.exp(-14 * dt));
    const sk = this.skid > 0 ? Math.sin((Math.PI * this.skid) / 0.3) : 0;

    // Attack states.
    const ext = p.swing == null ? 0 : p.swing < 0.35 ? p.swing / 0.35 : 1 - (p.swing - 0.35) / 0.65;
    const punching = p.swing != null;
    const w = p.hold ? 0 : clamp01(p.windup || 0) * (punching ? 0 : 1); // punch wind-up
    const hw = p.hold ? clamp01(p.windup || 0) : 0; // throw wind-up (bomb held back)
    const ta = p.throwAge == null ? Infinity : p.throwAge; // seconds since the release
    const rel = ta < 0.45 ? ta / 0.45 : null; // release and follow-through
    const plant = clamp01(p.plant || 0);
    const rec = p.recoil ? this.local(p.recoil.x, p.recoil.y) : { x: 0, z: 0 };
    const tug = p.frozen ? 0 : clamp01(p.tug || 0); // title screen: tightening the lead glove
    // Rusty's tell: the lead boot lifts as the wind-up starts and stamps down before the swing.
    const heavy = kind === 'grunt' || kind === 'boss';
    const stompK = heavy && w > 0 && w < 0.45 ? Math.sin((Math.PI * w) / 0.45) : 0;
    if (heavy && (this.prevW || 0) < 0.45 && w >= 0.45 && !still) this.events.push('stomp');
    this.prevW = w;

    // ----- torso -----
    const bobF = kind === 'recruit' ? 2.6 : 2;
    let bob = still ? 0 : moving ? Math.abs(Math.sin(this.ph)) * 0.07 * u * gait : (Math.sin(t * bobF * 2) * 0.5 + 0.5) * 0.045 * u * B.spring;
    let crouch = 0.04 * u * B.spring;
    let pitch = 0.06;
    let roll = -(p.lean || 0) * 0.14;
    let twist = B.twist;
    let shiftZ = 0;
    // Lean into the run (the recruit leans hard into a sprint).
    pitch += B.lean * lv.z * gait;
    roll += -0.18 * lv.x * gait;
    if (kind === 'bomber') {
      // Side-on thrower: squares up a little when running forward, stays side-on when stepping sideways.
      twist = B.twist * (1 - 0.55 * Math.max(0, ldir.z) * gait);
    }
    // Rusty (and the boss): plant, drop the lead shoulder, twist the punching side back.
    if (w > 0) {
      const heavy = kind === 'grunt' || kind === 'boss' ? 1 : 0.6;
      crouch += 0.16 * u * w * heavy;
      roll += 0.24 * w * heavy;
      twist -= 0.55 * w * heavy;
      pitch += 0.12 * w;
    }
    // Follow-through after the contact frame: 0 at full reach, 1 when recovered.
    const fol = punching ? clamp01((p.swing - 0.35) / 0.65) : 0;
    const carry = punching ? Math.sin(Math.PI * Math.min(1, fol * 1.6)) : 0; // keeps turning past the target
    const heavyP = kind === 'grunt' || kind === 'boss';
    if (ext > 0) {
      twist += 0.75 * ext;
      pitch += 0.22 * ext;
      roll -= 0.1 * ext;
      shiftZ += 0.12 * u * ext;
    }
    if (heavyP && punching) {
      // Rusty's shoulders keep rotating through the punch, weight over the lead foot.
      twist += 0.5 * carry;
      roll -= 0.16 * carry;
      pitch += 0.12 * carry;
      shiftZ += 0.06 * u * carry;
    }
    if (br > 0) {
      // Braking: hips drop and the body leans back against the old direction of travel.
      crouch += 0.2 * u * br;
      pitch -= 0.5 * br * this.brakeDir.z;
      roll += 0.35 * br * this.brakeDir.x;
      shiftZ -= 0.08 * u * br * this.brakeDir.z;
    }
    if (kind === 'bomber' && p.aim && !punching && hw === 0 && rel == null) {
      // Pinky's upper body turns toward her throwing lane while her legs run the route.
      const la = this.local(p.aim.x, p.aim.y);
      const ang = clamp(Math.atan2(la.x, la.z), -1.25, 1.25);
      this.lane = lerp(this.lane, ang, 1 - Math.exp(-9 * dt));
    } else this.lane = lerp(this.lane, 0, 1 - Math.exp(-9 * dt));
    twist += this.lane * 0.65;
    if (p.miss && p.swing != null && p.swing > 0.5) pitch += 0.2 * (1 - ext); // overreach after a whiff
    // Pinky: weight back while the bomb is held, then forward through the release.
    if (hw > 0) {
      pitch -= 0.22 * hw;
      shiftZ -= 0.14 * u * hw;
      twist += 0.25 * hw;
    }
    if (rel != null) {
      const k = smooth(Math.min(1, rel / 0.45));
      const back = 1 - k;
      pitch += 0.42 * Math.sin(Math.PI * Math.min(1, rel * 1.2)) - 0.1 * back;
      twist = lerp(twist + 0.2, -0.35, k) * (1 - smooth(clamp01((rel - 0.6) / 0.4))) + B.twist * smooth(clamp01((rel - 0.6) / 0.4));
      shiftZ += 0.16 * u * Math.sin(Math.PI * rel);
    }
    if (plant > 0) crouch += 0.1 * u * plant;
    if (stompK > 0) { roll -= 0.1 * stompK; crouch -= 0.04 * u * stompK; }
    if (tug > 0) { pitch += 0.12 * tug; twist -= 0.25 * tug; crouch += 0.03 * u * tug; }
    if (sk > 0) {
      pitch -= 0.35 * sk;
      crouch += 0.12 * u * sk;
      shiftZ -= 0.08 * u * sk;
    }
    // Recoil: knocked back away from the hit.
    pitch -= 0.55 * hk * rec.z;
    roll += 0.45 * hk * rec.x;
    if (p.flail) { pitch -= 0.25; crouch -= 0.05 * u; }

    const T = this.torso;
    T.position.set(0, B.hip * u + bob - crouch, shiftZ);
    T.rotation.set(pitch, twist, roll);
    T.updateMatrix();
    // The head keeps looking where the fighter faces.
    this.head.rotation.set(-pitch * 0.5 + 0.38 * tug, -twist * 0.75 + this.lane * 0.45 - 0.3 * tug + (still ? 0 : Math.sin(t * 1.3) * 0.06), -roll * 0.5);

    // ----- legs -----
    const footY = 0.1 * u;
    const sw2 = B.stanceW * u * (1 + 0.25 * plant);
    const restTwist = kind === 'bomber' ? twist * 0.9 : twist * 0.5;
    const cT = Math.cos(restTwist);
    const sT = Math.sin(restTwist);
    const stride = (kind === 'recruit' ? 0.36 : kind === 'grunt' ? 0.22 : 0.3) * u * gait * strideK;
    // Pinky backing off or stepping sideways crosses one foot over the other instead of shuffling.
    const cross = kind === 'bomber' && moving ? gait * clamp01(Math.abs(ldir.x) + Math.max(0, -ldir.z) * 0.8) : 0;
    const feet = [-1, 1].map((sx, i) => {
      // Rest: lead (right) foot a touch forward; turned with the stance.
      const rx0 = sx * sw2;
      const rz0 = -sx * 0.06 * u;
      let fx = rx0 * cT + rz0 * sT;
      let fz = -rx0 * sT + rz0 * cT;
      let fy = footY;
      const phase = this.ph + (i ? Math.PI : 0);
      fx += ldir.x * stride * Math.sin(phase) * (1 + 0.9 * cross);
      fz += ldir.z * stride * Math.sin(phase);
      if (cross > 0) fz += sx * 0.13 * u * cross * Math.sin(phase); // the passing foot goes in front
      fy += Math.max(0, Math.cos(phase)) * 0.16 * u * gait;
      // Rusty plants the back foot before a punch.
      if (w > 0 && sx > 0) { fz -= 0.32 * u * w; fx += 0.06 * u * w; }
      // ...and keeps it planted through the punch while the lead foot takes the weight.
      if (heavyP && punching && sx > 0) fz -= 0.32 * u * (1 - fol * 0.7);
      if (heavyP && punching && sx < 0) fz += 0.1 * u * carry;
      if (w > 0 && sx < 0) fz += 0.08 * u * w;
      if (stompK > 0 && sx < 0) { fy += 0.3 * u * stompK; fz += 0.06 * u * stompK; }
      // Pinky's release: the back foot comes through.
      if (rel != null && sx > 0) {
        const k = Math.sin(Math.PI * Math.min(1, rel / 0.8));
        fz += 0.3 * u * k;
        fy += 0.14 * u * k;
      }
      if (hw > 0 && sx > 0) fz -= 0.08 * u * hw;
      // Skid: lead foot braced out in front, rear foot trailing.
      if (sk > 0) {
        const k = sx < 0 ? 0.42 : -0.2;
        fx += this.skidDir.x * k * u * sk;
        fz += this.skidDir.z * k * u * sk;
        fy = footY;
      }
      if (br > 0.05) {
        // Brake: front foot dug in ahead along the old run, the other trailing, both flat on the deck.
        const k = (sx < 0 ? 0.4 : -0.18) * br;
        fx += this.brakeDir.x * k * u;
        fz += this.brakeDir.z * k * u;
        fy = lerp(fy, footY, br);
      }
      // Recover a step after a hit.
      if (hk > 0 && sx > 0) { fx -= rec.x * 0.2 * u * hk; fz -= rec.z * 0.2 * u * hk; }
      if (p.flail) {
        const wob = still ? 0 : Math.sin(p.anim * 26 + i * 2) * 0.2 * u;
        fy = 0.35 * u + wob;
        fz += (i ? -0.25 : 0.3) * u;
      }
      return new THREE.Vector3(fx, fy, fz);
    });
    for (let i = 0; i < 2; i++) {
      const sx = i ? 1 : -1;
      const hip = new THREE.Vector3(sx * B.hipW * u, -0.02 * u, 0).applyMatrix4(T.matrix);
      const target = feet[i].clone();
      target.y += B.legR * u * 0.4;
      const pole = hip.clone().add(new THREE.Vector3(sx * 0.15 * u, 0, u));
      const end = this.legs[i].pose(hip, target, pole);
      const boot = this.boots[i];
      boot.position.set(end.x, Math.max(0, end.y - footY - B.legR * u * 0.4), end.z);
      boot.rotation.set((sk > 0 && sx < 0 ? -0.35 * sk : 0) - (sx < 0 ? 0.3 * br : 0), restTwist * 0.6, 0);
    }

    // ----- arms -----
    const [shY, shW] = B.sh;
    const torsoPt = (x, y, z) => new THREE.Vector3(x * u, y * u, z * u).applyMatrix4(T.matrix);
    const pump = moving ? Math.sin(this.ph) * (kind === 'recruit' ? 0.22 : 0.12) * gait : 0;
    const idle = still ? 0 : Math.sin(t * 3 + 1) * 0.03;
    // Guard (torso frame): gloves up in front of the chest.
    const guardY = shY + 0.08;
    let L = torsoPt(-shW * 0.6, guardY + idle, 0.48 + pump);
    let R = torsoPt(shW * 0.6, guardY - idle, 0.42 - pump);
    if (kind === 'recruit' && gait > 0.5 && lv.z > 0.3) {
      // Sprint: fists pump low and wide.
      L = torsoPt(-shW * 0.75, shY - 0.3, 0.3 + pump * 1.6);
      R = torsoPt(shW * 0.75, shY - 0.3, 0.3 - pump * 1.6);
    }
    if (kind === 'bomber' && hw === 0 && rel == null) {
      // Side-on: lead hand out toward the target, rear hand low by the hip.
      L = new THREE.Vector3(-0.25 * u, (B.hip + shY + 0.05) * u, 0.75 * u);
      R = torsoPt(shW * 0.9, shY - 0.45, -0.05);
    }
    if (tug > 0) {
      // Lead glove held up in front of the chest, the rear hand gripping its cuff and pulling it tight.
      const glove = torsoPt(-shW * 0.15, shY + 0.02, 0.62);
      const pull = (p.tugPull || 0) * 0.07;
      L.lerp(glove, tug);
      R.lerp(torsoPt(-shW * 0.02 + 0.06, shY - 0.1 - pull, 0.36 - pull), tug);
    }
    if (w > 0) {
      // Lead glove cocked back by the cheek.
      const cock = torsoPt(-shW * 0.55, shY + 0.32, 0.1);
      L.lerp(cock, w);
    }
    if (ext > 0) {
      const reach = new THREE.Vector3(-0.18 * u, (B.hip + shY + 0.05) * u, (1.15 + B.leadK * 0.25) * u);
      L.lerp(reach, ext);
    }
    if (heavyP && carry > 0) {
      // Follow-through: the big glove carries on across the body and down instead of snapping back.
      L.lerp(new THREE.Vector3(0.3 * u, (B.hip + shY - 0.2) * u, 1.0 * u), carry * 0.75);
      R.lerp(torsoPt(shW * 0.7, shY + 0.1, 0.35), carry * 0.6);
    }
    if (br > 0.05) {
      L.lerp(torsoPt(-shW - 0.4, shY + 0.2, 0.25), br * 0.8);
      R.lerp(torsoPt(shW + 0.4, shY + 0.2, -0.1), br * 0.8);
    }
    if (hw > 0) {
      // Bomb held up and back, lead hand pointing the throwing line.
      R.lerp(torsoPt(shW + 0.2, shY + 0.55, -0.45), hw);
      L.lerp(new THREE.Vector3(-0.2 * u, (B.hip + shY + 0.2) * u, 0.9 * u), hw);
    }
    if (rel != null) {
      // Over the top and through: from behind the head to low across the body.
      const k = smooth(Math.min(1, rel / 0.4));
      const back = torsoPt(shW + 0.2, shY + 0.55, -0.45);
      const top = new THREE.Vector3(0.25 * u, (B.hip + shY + 0.75) * u, 0.45 * u);
      const low = new THREE.Vector3(-0.3 * u, (B.hip + shY - 0.35) * u, 0.75 * u);
      R = k < 0.35 ? back.lerp(top, k / 0.35) : top.lerp(low, (k - 0.35) / 0.65);
      L.lerp(torsoPt(-shW * 0.9, shY - 0.3, -0.2), Math.sin(Math.PI * k) * 0.8);
    }
    if (sk > 0) {
      // Arms thrown out for balance.
      L.lerp(torsoPt(-shW - 0.45, shY + 0.1, 0.1), sk);
      R.lerp(torsoPt(shW + 0.45, shY + 0.1, 0.1), sk);
    }
    if (hk > 0) {
      L.add(new THREE.Vector3(rec.x, 0.4, rec.z).multiplyScalar(0.3 * u * hk));
      R.add(new THREE.Vector3(rec.x, 0.4, rec.z).multiplyScalar(0.3 * u * hk));
    }
    if (p.flail) {
      const wob = still ? 0 : Math.sin(p.anim * 30) * 0.25 * u;
      L = torsoPt(-shW - 0.25, shY + 0.75, 0.1).add(new THREE.Vector3(0, wob, 0));
      R = torsoPt(shW + 0.25, shY + 0.75, 0.1).add(new THREE.Vector3(0, -wob, 0));
    }
    const hands = [L, R];
    for (let i = 0; i < 2; i++) {
      const sx = i ? 1 : -1;
      const sh = torsoPt(sx * shW, shY, 0);
      const pole = sh.clone().add(new THREE.Vector3(sx * 0.6 * u, -u, -0.5 * u));
      const end = this.arms[i].pose(sh, hands[i], pole);
      const g = this.gloves[i];
      g.position.copy(end);
      // Glove points along the forearm.
      const dir = new THREE.Vector3().subVectors(end, this.arms[i].mid).normalize();
      g.quaternion.setFromUnitVectors(FWD, dir);
    }
    this.heldBomb.visible = hw > 0.05 && !p.flail;
    const glow = p.glow || 0;
    this.m.glove.emissive.setRGB(glow * 0.55, glow * 0.42, glow * 0.05);

    if (this.tails) {
      const wave = still ? 0 : Math.sin(t * (moving ? 18 : 6));
      for (const tl of this.tails) tl.pivot.rotation.set(-0.25 - (moving ? 0.35 : 0) + wave * 0.18, tl.sx * 0.25 + wave * 0.1 * tl.sx, 0);
    }
    if (this.weight) {
      // The counterweight swings against her weight shift.
      this.weight.position.z = (-(B.torso[3] + 0.6) + 0.12 * hw - 0.15 * (rel != null ? Math.sin(Math.PI * rel) : 0)) * u;
    }
    if (this.packSpark) this.packSpark.scale.setScalar(still ? 0.35 : 0.3 + Math.abs(Math.sin(p.anim * 40)) * 0.15);
  }

  dispose() {
    for (const mt of Object.values(this.m)) mt.dispose();
    this.ice.material.dispose();
    this.bubble.material.dispose();
    for (const s of this.stars) s.material.dispose();
    this.root.traverse((o) => {
      if (o.isMesh && o.material !== kit().ink && !Object.values(this.m).includes(o.material)) o.material.dispose?.();
    });
  }
}
