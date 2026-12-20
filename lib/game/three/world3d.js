// The 3D view. It only draws: every position, timer and decision still comes from the engine, so the
// bots, the director, the coach and the AI Lab behave exactly as in the 2D view.
//
// Arena units map straight onto the 3D world: x -> x, arena y (depth) -> z, height -> y.
// The camera looks down at the same angle as the 2D tilt (sin(pitch) = TILT), so the engine's framing
// camera, the HUD and every floor cue line up the same way in both views.
import * as THREE from 'three';
import { paintFloor } from '../arenas';
import { drawZones, colours } from '../obstacles';
import { POWERUPS } from '../config';
import { kindOf } from '../art';
import { TILT } from '../view';
import { Fighter3D, kit, toon } from './fighter3d';

const PITCH = Math.asin(TILT);
const FOV = 28; // narrow lens: depth reads as 3D without near fighters ballooning
const DECAL_RES = 0.6; // texture pixels per arena unit for the live floor marks
const DECAL_M = 220; // floor-mark area reaches this far past the lip (ring-out bursts, arrows)
const MAX_PARTS = 300;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const LIGHTS = {
  yard: { sky: '#e4f3ff', ground: '#7d9b5c', hemi: 1.7, sun: '#fff3d6', sunI: 2.3, dir: [-0.5, 1, -0.55] },
  rooftop: { sky: '#ffd9bd', ground: '#3d3852', hemi: 1.5, sun: '#ffc48a', sunI: 2.5, dir: [0.85, 0.85, -0.3] },
  volcano: { sky: '#6a7cb0', ground: '#ff6a2a', hemi: 1.35, sun: '#c4d2ff', sunI: 1.5, dir: [-0.25, 1, -0.45], under: '#ff6a2a' },
};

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
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer = r;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 10, 9000);
    this.v = new THREE.Vector3();
    this.size = { w: 0, h: 0, pr: 0 };
    this.small = Math.min(window.screen?.width || 1000, window.screen?.height || 1000) < 600;

    this.buildLights();
    this.buildArena();
    this.buildDecals();
    this.fighters = new Map();
    this.ghosts = new Map();
    this.bombs = new Map();
    this.crates = new Map();
    this.blasts = new Map();
    this.buildParticles();
    this.buildMarkers();
  }

  // ---------- setup ----------
  buildLights() {
    const L = LIGHTS[this.e.themeId] || LIGHTS.yard;
    this.scene.add(new THREE.HemisphereLight(L.sky, L.ground, L.hemi));
    const sun = new THREE.DirectionalLight(L.sun, L.sunI);
    const d = new THREE.Vector3(...L.dir).normalize();
    sun.position.copy(d).multiplyScalar(1600);
    sun.castShadow = true;
    const S = Math.max(this.e.plat.w, this.e.plat.h) * 0.62 + 200;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 200, far: 3600 });
    sun.shadow.mapSize.set(this.small ? 1024 : 2048, this.small ? 1024 : 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 1.2;
    this.scene.add(sun, sun.target);
    if (L.under) {
      // Lava light from below: warm rims on fighters and the underside of the deck.
      const up = new THREE.DirectionalLight(L.under, 0.9);
      up.position.set(0, -1000, 300);
      this.scene.add(up, up.target);
    }
  }

  buildArena() {
    const e = this.e;
    const id = e.themeId;
    const { w, h, r } = e.plat;
    const g = new THREE.Group();
    this.arenaG = g;
    this.scene.add(g);

    // Floor texture: the same floor art as the 2D view, painted flat once, with the zone markings.
    const res = Math.min(1.5, 2048 / Math.max(w, h));
    const fc = document.createElement('canvas');
    fc.width = Math.ceil(w * res);
    fc.height = Math.ceil(h * res);
    const fx = fc.getContext('2d');
    fx.setTransform(res, 0, 0, res, (w / 2) * res, (h / 2) * res);
    paintFloor(fx, e.theme, id, e.plat, 1, 0);
    if (e.zones.length) drawZones(fx, id, e.zones, 1.2, 0);
    if (id === 'yard') floorArrows(fx, e.obstacles);
    const ft = new THREE.CanvasTexture(fc);
    ft.colorSpace = THREE.SRGBColorSpace;
    ft.flipY = false;
    ft.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    ft.repeat.set(1 / w, 1 / h);
    ft.offset.set(0.5, 0.5);

    // The platform: a rounded slab with the floor on top and the lip colour on its sides.
    const T = 46;
    const shape = new THREE.Shape();
    roundRectPath(shape, -w / 2, -h / 2, w, h, r);
    const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 10 });
    slabGeo.rotateX(Math.PI / 2); // shape (x, y) -> world (x, z); extrusion goes downward
    const floorMat = new THREE.MeshLambertMaterial({ map: ft });
    const lipMat = toon(e.theme.lip);
    const slab = new THREE.Mesh(slabGeo, [floorMat, lipMat]);
    slab.receiveShadow = true;
    slab.castShadow = true;
    g.add(slab);
    // Seams on the side face.
    const seamMat = toon(e.theme.lipLine);
    for (let x = -w / 2 + 40; x < w / 2 - 20; x += id === 'yard' ? 70 : 110) {
      const s = new THREE.Mesh(kit().box, seamMat);
      s.scale.set(3, T - 6, 2);
      s.position.set(x, -T / 2, h / 2 + 0.6);
      g.add(s);
    }
    // Underside: a darker base that fades away below the slab (or the building, on the rooftop).
    const baseD = id === 'rooftop' ? 420 : 160;
    const inset = id === 'rooftop' ? 0 : w * 0.1;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w - 2 * inset - r, baseD, h - 2 * inset - r * 0.5), baseMaterial(id, e.theme));
    base.position.y = -T - baseD / 2 + 1;
    g.add(base);
    if (id === 'volcano') {
      // Lava glow under the deck.
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.6, h * 2.6), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = -230;
      this.lava = glow;
      g.add(glow);
    }
    if (id === 'yard') {
      // Padded corner posts just outside the stage.
      for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = new THREE.Group();
        p.position.set(cx * (w / 2 + 30), -T, cy * (h / 2 + 26));
        const K = kit();
        const pole = new THREE.Mesh(K.cyl, toon('#2f6fd6'));
        pole.scale.set(14, 110, 14);
        pole.position.y = 55;
        const band = new THREE.Mesh(K.cyl, toon('#ffffff'));
        band.scale.set(14.5, 10, 14.5);
        band.position.y = 82;
        const cap = new THREE.Mesh(K.sphere, toon('#d63031'));
        cap.scale.set(15, 8, 15);
        cap.position.y = 110;
        for (const m of [pole, band, cap]) { m.castShadow = true; p.add(m); }
        g.add(p);
      }
    } else if (id === 'volcano') {
      // Academy banners on poles at the corners.
      for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = new THREE.Group();
        p.position.set(cx * (w / 2 + 34), -T, cy * (h / 2 + 20));
        const pole = new THREE.Mesh(kit().cyl, toon('#202020'));
        pole.scale.set(4, 190, 4);
        pole.position.y = 95;
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(56, 76), new THREE.MeshLambertMaterial({ map: bannerTexture(), side: THREE.DoubleSide }));
        flag.position.set(-cx * 30, 140, 0);
        p.add(pole, flag);
        g.add(p);
        (this.flags ||= []).push({ flag, cx });
      }
    }

    // Obstacles: one box per footprint at its real height, so what blocks is what you see.
    this.obs = e.obstacles.map((o) => {
      const og = new THREE.Group();
      og.position.set(o.x, 0, o.y);
      const pal = colours(id, o);
      const top = toon(pal.top, { transparent: true });
      const side = toon(pal.side, { transparent: true });
      const mats = [side, side, top, side, side, side];
      if (o.kind === 'rail') {
        // Railing: a top bar on posts.
        const bar = new THREE.Mesh(kit().box, top);
        bar.scale.set(o.w, 6, o.h);
        bar.position.y = o.height - 3;
        bar.castShadow = true;
        og.add(bar);
        const n = Math.max(2, Math.round(Math.max(o.w, o.h) / 45));
        for (let i = 0; i < n; i++) {
          const k = i / (n - 1) - 0.5;
          const post = new THREE.Mesh(kit().box, side);
          post.scale.set(Math.min(o.w, 8), o.height, Math.min(o.h, 8));
          post.position.set(o.w > o.h ? k * (o.w - 8) : 0, o.height / 2, o.h >= o.w ? k * (o.h - 8) : 0);
          post.castShadow = true;
          og.add(post);
        }
        const mid = new THREE.Mesh(kit().box, toon(pal.accent, { transparent: true }));
        mid.scale.set(o.w * 0.7, 4, o.h * 0.98);
        mid.position.y = o.height * 0.5;
        og.add(mid);
      } else {
        const b = new THREE.Mesh(kit().box, mats);
        b.scale.set(o.w, o.height, o.h);
        b.position.y = o.height / 2;
        b.castShadow = true;
        b.receiveShadow = true;
        og.add(b);
        obstacleDetail(og, id, o, pal);
      }
      g.add(og);
      return { o, g: og, mats: [top, side, ...og.children.filter((c) => c.material && !Array.isArray(c.material)).map((c) => c.material)] };
    });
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
    this.decalTex = t;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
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
  }

  buildMarkers() {
    const K = kit();
    // Ring under the player's feet.
    this.marker = new THREE.Mesh(K.torus, new THREE.MeshBasicMaterial({ color: '#55efc4' }));
    this.marker.rotation.x = Math.PI / 2;
    this.marker.position.y = 1.5;
    this.scene.add(this.marker);
    // The last-stand spotlight beam.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(18, 80, 700, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#dcf5ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beam.position.y = 350;
    this.beam.visible = false;
    this.scene.add(this.beam);
  }

  // ---------- per frame ----------
  // view: { cw, ch, dpr, s, cx, cy, midX, midY } — the same framing the 2D view uses.
  render(view) {
    const { cw, ch, dpr, s, cx, cy, midX, midY } = view;
    const pr = Math.min(dpr, this.small ? 1.5 : 2);
    if (this.size.w !== cw || this.size.h !== ch || this.size.pr !== pr) {
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(cw, ch, false);
      this.size = { w: cw, h: ch, pr };
    }
    // Camera: distance from the zoom (pixels per unit at the target), aimed at the framed point.
    const cam = this.camera;
    const D = ch / (2 * s * Math.tan((FOV * Math.PI) / 360));
    cam.position.set(cx, D * Math.sin(PITCH), cy + D * Math.cos(PITCH));
    cam.lookAt(cx, 0, cy);
    cam.aspect = cw / ch;
    cam.near = Math.max(10, D * 0.15);
    cam.far = D * 3 + 3000;
    cam.setViewOffset(cw, ch, cw / 2 - midX, ch / 2 - midY, cw, ch);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.viewS = s;

    this.syncArena();
    this.syncFighters();
    this.syncGhosts();
    this.syncBombs();
    this.syncCrates();
    this.syncBlasts();
    this.syncParticles();
    this.syncDecals(1 / s);
    this.renderer.render(this.scene, cam);
  }

  // Screen position (CSS pixels) of an arena point at a height.
  project(x, y, hgt = 0) {
    const v = this.v.set(x, hgt, y).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  syncArena() {
    const e = this.e;
    const k = easeOut(e.reveal);
    this.arenaG.position.y = e.reduced ? 0 : -(1 - k) * 160;
    const ok = e.reveal > 0.6 ? clamp((e.reveal - 0.6) / 0.4, 0.05, 1) : 0;
    const alive = e.fighters.filter((f) => !f.dead);
    for (const ob of this.obs) {
      ob.g.visible = ok > 0;
      ob.g.scale.y = ok || 0.05;
      const o = ob.o;
      // See-through while a fighter stands behind it, so nobody disappears.
      const hidden = alive.some((f) => f.y < o.y + o.h / 2 && f.y > o.y - o.h / 2 - (o.height + f.r * 2.4) / Math.tan(PITCH) && Math.abs(f.x - o.x) < o.w / 2 + f.r);
      const a = hidden ? 0.45 : 1;
      for (const m of ob.mats) m.opacity = a;
    }
    if (this.lava) this.lava.material.opacity = e.reduced ? 0.9 : 0.8 + 0.2 * Math.sin(e.anim * 1.8);
    if (this.flags && !e.reduced) for (const f of this.flags) f.flag.rotation.y = Math.sin(e.anim * 2 + f.cx) * 0.25;
    // Last stand spotlight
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
        g = new Fighter3D(kindOf(f), f.r);
        this.scene.add(g.root);
        this.fighters.set(f, g);
      }
      const sk = e.spawnK(f);
      if (f.dead || sk < 0) { g.root.visible = false; continue; }
      const p = this.pose(f, g, sk);
      g.update(p);
      if (p.marker) {
        markerOn = true;
        const pulse = e.reduced ? 1 : 1 + Math.sin(e.anim * 4) * 0.06;
        this.marker.position.set(f.x, 1.5, f.y);
        this.marker.scale.set(f.r * 1.35 * pulse, f.r * 1.35 * pulse, 6);
      }
    }
    this.marker.visible = markerOn;
    for (const [f, g] of this.fighters) if (!seen.has(f)) { this.scene.remove(g.root); g.dispose(); this.fighters.delete(f); }
  }

  // The same pose inputs the 2D art uses, turned into 3D: drop-in, ring-out fall, floppy hits.
  pose(f, g, sk) {
    const e = this.e;
    const since = (t) => (t == null ? Infinity : e.anim - t);
    const isP = f === e.player;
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
      const k = Math.min(1, f.falling / 0.9);
      lift = -k * k * 420;
      scale = 1 - 0.4 * k;
      const d = norm(f.kx + f.vx, f.ky + f.vy);
      axis = new THREE.Vector3(d.y, 0, -d.x);
      tumbleAng = k * (e.reduced ? 0.6 : 2.4);
    } else if (sk < 1) {
      lift = (1 - sk) ** 2 * 320; // drops in from above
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
    const blink = f.inv > 0 && f.falling === 0 && sk >= 1 && Math.floor(e.anim * 12) % 2 === 0;
    const windK = f.windK || 0;
    return {
      x: f.x, y: f.y, lift, scale, sqx, sqy, tumbleAxis: axis, tumbleAng, dizzy, blink,
      face: f.face,
      t: e.anim + f.seed,
      anim: e.anim,
      move: isP ? f.move : { x: f.vx / sp, y: f.vy / sp },
      swing: sw ? 0.35 + 0.65 * Math.min(1, sw.t / 0.18) : null,
      windup: windK,
      hold: f.windMode === 'throw',
      glow: windK > 0.55 ? windK : 0,
      throwK: since(f.throwT) < 0.25 ? since(f.throwT) / 0.25 : null,
      hitK: since(f.hitT) < 0.22 ? 1 - since(f.hitT) / 0.22 : 0,
      lean: f.lean,
      frozen: f.frozen > 0,
      shield: f.shield > 0,
      reduced: e.reduced,
      flail,
      marker: isP && f.falling === 0 && !hop && sk >= 1,
    };
  }

  // Knockouts: the fighter is thrown up and away, spinning, and pops.
  syncGhosts() {
    const e = this.e;
    const seen = new Set();
    for (const gh of e.ghosts) {
      seen.add(gh);
      let g = this.ghosts.get(gh);
      if (!g) {
        g = new Fighter3D(gh.kind, gh.r);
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
        ink.scale.setScalar(1.1);
        body.add(ink);
        const fuse = new THREE.Mesh(K.cyl, toon('#5a4a3a'));
        fuse.scale.set(2.4, 9, 2.4);
        fuse.position.set(3, 18, 0);
        const spark = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: '#ffd166' }));
        spark.scale.setScalar(5);
        spark.position.set(4, 24, 0);
        grp.add(body, fuse, spark);
        this.scene.add(grp);
        m = { grp, body, spark, base: body.material.color.clone() };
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
    }
    for (const [b, m] of this.bombs) if (!seen.has(b)) { this.scene.remove(m.grp); m.body.material.dispose(); m.spark.material.dispose(); this.bombs.delete(b); }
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

  // Fireballs: a hot core inside a fading shell, rising as it burns out.
  syncBlasts() {
    const e = this.e;
    const K = kit();
    const seen = new Set();
    for (const x of e.explosions) {
      seen.add(x);
      let m = this.blasts.get(x);
      if (!m) {
        const ice = x.type === 'ice';
        const shell = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: ice ? '#78dcff' : '#ff9a3c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        const core = new THREE.Mesh(K.sphere, new THREE.MeshBasicMaterial({ color: ice ? '#ffffff' : '#fff2b0', transparent: true, depthWrite: false }));
        this.scene.add(shell, core);
        m = { shell, core };
        this.blasts.set(x, m);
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
    this.decal.position.y = 0.8 + this.arenaG.position.y;
    this.decalWas = any;
  }

  dispose() {
    for (const g of [...this.fighters.values(), ...this.ghosts.values()]) g.dispose();
    this.scene.traverse((o) => {
      if (o.geometry && !Object.values(kit()).includes(o.geometry)) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map && m.map !== kit().star) m.map.dispose(); if (m !== kit().ink) m.dispose(); }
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

function roundRectPath(s, x, y, w, h, r) {
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
}

// Painted arrows past each open end of the yard hurdle (the way round).
function floorArrows(ctx, obstacles) {
  const o = obstacles.find((q) => q.kind === 'hurdle');
  if (!o) return;
  ctx.fillStyle = 'rgba(255,211,42,0.85)';
  for (const sgn of [-1, 1]) {
    const ax = o.x + sgn * (o.w / 2 + 34);
    const ay = o.y;
    ctx.beginPath();
    ctx.moveTo(ax, ay - 22); ctx.lineTo(ax + 10, ay - 8); ctx.lineTo(ax + 4, ay - 8); ctx.lineTo(ax + 4, ay + 8); ctx.lineTo(ax + 10, ay + 8);
    ctx.lineTo(ax, ay + 22); ctx.lineTo(ax - 10, ay + 8); ctx.lineTo(ax - 4, ay + 8); ctx.lineTo(ax - 4, ay - 8); ctx.lineTo(ax - 10, ay - 8);
    ctx.closePath();
    ctx.fill();
  }
}

// Under the slab: the lip colour fading out downward (rooftop: the building, with lit windows).
function baseMaterial(id, theme) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, theme.lipLine);
  gr.addColorStop(1, id === 'rooftop' ? 'rgba(40,36,60,0)' : 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 256);
  if (id === 'rooftop') {
    for (let row = 0; row < 4; row++) {
      g.fillStyle = `rgba(255,214,140,${0.6 - row * 0.14})`;
      g.fillRect(20, 24 + row * 56, 24, 22);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(id === 'rooftop' ? 14 : 1, 1);
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  r.addColorStop(0, 'rgba(255,140,40,0.95)');
  r.addColorStop(0.45, 'rgba(220,60,15,0.6)');
  r.addColorStop(1, 'rgba(60,10,5,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bannerTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 88;
  const g = c.getContext('2d');
  g.fillStyle = '#1e2a6b';
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(64, 0); g.lineTo(64, 88); g.lineTo(32, 70); g.lineTo(0, 88);
  g.closePath();
  g.fill();
  g.fillStyle = '#ffd32a';
  g.beginPath(); g.arc(32, 34, 12, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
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

// Small 3D details per obstacle kind (the colours and shapes of the 2D art).
function obstacleDetail(og, id, o, pal) {
  const K = kit();
  const add = (mat, pos, scale) => {
    const m = new THREE.Mesh(K.box, mat);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.castShadow = true;
    og.add(m);
    return m;
  };
  if (o.kind === 'hurdle') {
    const cap = toon('#ffd32a', { transparent: true });
    for (const s of [-1, 1]) add(cap, [s * (o.w / 2 - 8), o.height / 2 + 1, 0], [16, o.height + 2, o.h + 2]);
    add(toon('#c9c2a8', { transparent: true }), [o.w * -0.06, o.height + 0.6, 0], [26, 1.5, o.h - 2]);
  } else if (o.kind === 'stairwell') {
    add(toon('#3a3f47', { transparent: true }), [0, 22, o.h / 2 + 0.8], [24, 44, 1.5]);
    const sign = add(new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true }), [0, 54, o.h / 2 + 1], [26, 9, 1.5]);
    sign.castShadow = false;
  } else if (id === 'rooftop') {
    // Fan grille on top and vents on the front.
    const ring = new THREE.Mesh(K.torus, toon(pal.ink, { transparent: true }));
    const rr = Math.min(o.w, o.h) * 0.32;
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(rr, rr, 6);
    ring.position.y = o.height + 1;
    og.add(ring);
    const ink = toon(pal.ink, { transparent: true });
    add(ink, [0, o.height + 1, 0], [rr * 2, 2, 3]);
    add(ink, [0, o.height + 1, 0], [3, 2, rr * 2]);
    for (let y = 14; y < o.height - 10; y += 12) add(ink, [0, y, o.h / 2 + 0.8], [o.w - 18, 4, 1.5]);
  } else if (id === 'volcano') {
    const strip = add(new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true }), [0, o.height - 6, o.h / 2 + 0.8], [o.w - 8, 3, 1.5]);
    strip.castShadow = false;
    if (o.kind === 'wall') {
      const flag = toon('#1f3a8a', { transparent: true });
      for (const z of [-o.h * 0.25, o.h * 0.25]) add(flag, [0, o.height * 0.55, z], [o.w + 6, 34, 46]);
    }
  } else {
    add(toon(pal.accent, { transparent: true }), [0, o.height + 0.6, 0], [o.w - 8, 1.5, o.h - 8]);
  }
}
