// The three arenas as places, for the 3D view. Everything here is drawing only: the platform outline,
// the obstacles' footprints and heights all come from the engine (obstacles.js), so what you see
// blocking is exactly what blocks. Scenery is kept outside the playable perimeter (past the lip, below
// the deck, or far off), and in a different finish from the fighting surface.
//
//  - Training Yard: a raised coastal rescue-training deck over a tidal basin. Sun-bleached timber,
//    painted safety lines, a padded rescue barrier open at both ends, water moving far below.
//  - Rooftop: a dusk relay station on top of a tower, a layered city skyline around and below it.
//  - Volcano: a cooled basalt test slab hanging inside a crater, warm light far below the drop.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { kit, toon } from './fighter3d';

export const LOOK = {
  // Late afternoon: a low warm sun from the front left (long shadows falling back and to the right,
  // gold on the timber and on the fighters' faces and left sides), a cooler sky fill from above, warm
  // haze where the basin meets the sky. The title shot sees the same sun from the side.
  yard: {
    bg: '#efd2a4', fog: ['#ecd0a6', 2600, 7400], sky: ['#86b4d2', '#d9d6c4', '#f4cf98'],
    hemi: ['#c4d8e8', '#4b7f8e', 1.15], sun: ['#ffc684', 3.1, [-0.55, 0.6, 0.62]],
    fallD: 300, dust: '#efe3c8', lip: 30,
  },
  rooftop: {
    bg: '#2f2a4a', fog: ['#3d3560', 2200, 6500], sky: ['#1c1838', '#4a3560', '#e98a62'],
    hemi: ['#b3a6e6', '#2a2340', 1.3], sun: ['#ffb27a', 2.4, [0.95, 0.6, 0.22]],
    fallD: 640, dust: '#c3bfcf', lip: 24,
  },
  volcano: {
    bg: '#1a1620', fog: ['#2a1c1c', 2000, 6200],
    // Cool moonlit tops, warm ember light from the lava on everything that faces sideways or down.
    hemi: ['#9aa9d0', '#7a3418', 1.25], sun: ['#d4defc', 1.5, [-0.4, 1, 0.28]], under: ['#ff7a2a', 2.1],
    fallD: 480, dust: '#a9b1bf', lip: 64,
  },
};

const rbox = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
export const RIPPLE_V = 240; // ring-out ripple: how fast the wave front runs across the basin (units/s)
export const RIPPLE_LIFE = 2.2;
// Seeded scenery randomness (cosmetic, never touches the game's own random numbers).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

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
function rrCtx(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mesh(geo, mat, pos, scale, { cast = true, receive = false } = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (scale) m.scale.set(...scale);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}
// Inked silhouette for props that sit next to fighters (same outline language as the figures).
function inked(m, t = 2) {
  const o = new THREE.Mesh(m.geometry, kit().ink);
  o.scale.set(1 + t / m.scale.x, 1 + t / m.scale.y, 1 + t / m.scale.z);
  m.add(o);
  return m;
}

// ---------------------------------------------------------------------------------------------
export function buildEnvironment(world, e) {
  const id = e.themeId in LOOK ? e.themeId : 'yard';
  const L = LOOK[id];
  const { w, h, r } = e.plat;
  const env = { id, look: L, group: new THREE.Group(), anim: [], obs: [], waterY: null, ripples: [], detail: [] };
  const g = env.group;

  // Floor texture: painted per arena in arena units (so markings line up with the game's geometry).
  const res = Math.min(1.5, 2048 / Math.max(w, h));
  const floorTex = canvasTex(Math.ceil(w * res), Math.ceil(h * res), (ctx) => {
    ctx.setTransform(res, 0, 0, res, (w / 2) * res, (h / 2) * res);
    rrCtx(ctx, -w / 2, -h / 2, w, h, r);
    ctx.clip();
    if (id === 'yard') paintYard(ctx, e);
    else if (id === 'rooftop') paintRoof(ctx, e);
    else paintBasalt(ctx, e);
  });
  floorTex.flipY = false;
  floorTex.anisotropy = world.renderer.capabilities.getMaxAnisotropy();
  floorTex.repeat.set(1 / w, 1 / h);
  floorTex.offset.set(0.5, 0.5);

  // The fighting surface: a slab with a visible lip, so the drop reads as a real height.
  const T = L.lip;
  const shape = new THREE.Shape();
  roundRectPath(shape, -w / 2, -h / 2, w, h, r);
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 12 });
  slabGeo.rotateX(Math.PI / 2);
  const sideTex = sideTexture(id, T);
  const slab = mesh(slabGeo, [new THREE.MeshLambertMaterial({ map: floorTex }), new THREE.MeshLambertMaterial({ map: sideTex })], null, null, { cast: true, receive: true });
  g.add(slab);
  // A dark ink line along the top edge, so the lip stays crisp at phone size.
  const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getSpacedPoints(160).map((p) => new THREE.Vector3(p.x, 0.6, p.y))), new THREE.LineBasicMaterial({ color: 0x14151c }));
  g.add(edge);

  if (id === 'yard') yardWorld(env, e, T);
  else if (id === 'rooftop') roofWorld(env, e, T);
  else volcanoWorld(env, e, T);

  for (const o of e.obstacles) env.obs.push(buildObstacle(id, o));
  for (const ob of env.obs) g.add(ob.g);
  return env;
}

// ---------- floor painting ----------
function paintYard(ctx, e) {
  const { w, h, r } = e.plat;
  const R = rng(7);
  // Sun-bleached planks running along the deck, staggered joints, nail pairs at the ends.
  const bw = 34;
  for (let y = -h / 2; y < h / 2; y += bw) {
    let x = -w / 2 - R() * 200;
    while (x < w / 2) {
      const len = 180 + R() * 260;
      const l = 74 + R() * 8;
      ctx.fillStyle = `hsl(${34 + R() * 8}, ${16 + R() * 10}%, ${l}%)`;
      ctx.fillRect(x, y, len, bw);
      ctx.strokeStyle = `rgba(120,98,70,${0.12 + R() * 0.1})`;
      ctx.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const gy = y + 6 + R() * (bw - 12);
        ctx.beginPath(); ctx.moveTo(x + 6, gy); ctx.bezierCurveTo(x + len * 0.3, gy + 3, x + len * 0.6, gy - 3, x + len - 6, gy + R() * 2); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(70,58,46,0.55)';
      for (const nx of [x + 7, x + len - 7]) for (const ny of [y + 9, y + bw - 9]) { ctx.beginPath(); ctx.arc(nx, ny, 1.8, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = 'rgba(60,46,34,0.7)';
      ctx.fillRect(x + len - 1, y, 2, bw);
      x += len;
    }
    ctx.fillStyle = 'rgba(60,46,34,0.6)';
    ctx.fillRect(-w / 2, y + bw - 1.5, w, 2.5);
  }
  // Weathering: salt-bleached patches.
  for (let i = 0; i < 26; i++) {
    const x = (R() - 0.5) * w;
    const y = (R() - 0.5) * h;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, 60 + R() * 90);
    gr.addColorStop(0, 'rgba(255,255,248,0.16)');
    gr.addColorStop(1, 'rgba(255,255,248,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - 160, y - 160, 320, 160 * 2);
  }
  // Painted safety lines: a yellow band inside the lip and a white working line.
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(246,196,40,0.95)';
  rrCtx(ctx, -w / 2 + 22, -h / 2 + 22, w - 44, h - 44, Math.max(10, r - 22));
  ctx.stroke();
  ctx.setLineDash([26, 18]);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  rrCtx(ctx, -w / 2 + 44, -h / 2 + 44, w - 88, h - 88, Math.max(8, r - 44));
  ctx.stroke();
  ctx.setLineDash([]);
  // Centre: a navy rescue-ring mark, and the deck number stencilled near the far side.
  ctx.strokeStyle = 'rgba(30,62,110,0.3)';
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.arc(0, -h * 0.12, 92, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, -h * 0.12, 64, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 66, -h * 0.12 + Math.sin(a) * 66); ctx.lineTo(Math.cos(a) * 90, -h * 0.12 + Math.sin(a) * 90); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DECK 1 · RESCUE DRILL', 0, -h / 2 + 96);
  // The way round the barrier: arrows painted past each open end.
  const o = e.obstacles.find((q) => q.kind === 'hurdle');
  if (o) {
    ctx.fillStyle = 'rgba(246,196,40,0.9)';
    for (const sgn of [-1, 1]) {
      const ax = o.x + sgn * (o.w / 2 + 40);
      const ay = o.y;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 30); ctx.lineTo(ax + 14, ay - 10); ctx.lineTo(ax + 5, ay - 10); ctx.lineTo(ax + 5, ay + 10); ctx.lineTo(ax + 14, ay + 10);
      ctx.lineTo(ax, ay + 30); ctx.lineTo(ax - 14, ay + 10); ctx.lineTo(ax - 5, ay + 10); ctx.lineTo(ax - 5, ay - 10); ctx.lineTo(ax - 14, ay - 10);
      ctx.closePath();
      ctx.fill();
    }
    // A painted footprint under the barrier, so its base reads as planted.
    ctx.fillStyle = 'rgba(40,40,52,0.35)';
    ctx.fillRect(o.x - o.w / 2 - 6, o.y - o.h / 2 - 6, o.w + 12, o.h + 12);
  }
}

function paintRoof(ctx, e) {
  const { w, h } = e.plat;
  const R = rng(11);
  // Tar-and-gravel roof in cool greys with patched membrane sheets.
  ctx.fillStyle = '#6c6f7d';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(${R() < 0.5 ? '40,42,54' : '160,162,176'},${0.06 + R() * 0.08})`;
    ctx.fillRect((R() - 0.5) * w, (R() - 0.5) * h, 120 + R() * 220, 80 + R() * 160);
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${R() < 0.5 ? '30,30,40' : '210,210,220'},${0.25 + R() * 0.3})`;
    ctx.fillRect((R() - 0.5) * w, (R() - 0.5) * h, 2 + R() * 2, 2 + R() * 2);
  }
  // Seams.
  ctx.strokeStyle = 'rgba(30,30,44,0.45)';
  ctx.lineWidth = 3;
  for (let x = -w / 2 + 150; x < w / 2; x += 150) { ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, h / 2); ctx.stroke(); }
  // Painted relay-station markings: white border, a teal service circle in the open middle.
  ctx.strokeStyle = 'rgba(240,240,250,0.8)';
  ctx.lineWidth = 8;
  rrCtx(ctx, -w / 2 + 24, -h / 2 + 24, w - 48, h - 48, 40);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(85,239,196,0.55)';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(60, 40, 110, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(85,239,196,0.5)';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('R7', 60, 44);
  // The covered flank lane: steel grating along the stairwell housing, with chevrons at both mouths.
  for (const z of e.zones) {
    if (z.kind === 'walkway') {
      ctx.fillStyle = '#3e4350';
      ctx.fillRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
      ctx.strokeStyle = 'rgba(150,160,176,0.55)';
      ctx.lineWidth = 2;
      for (let x = z.x - z.w / 2; x <= z.x + z.w / 2; x += 12) { ctx.beginPath(); ctx.moveTo(x, z.y - z.h / 2); ctx.lineTo(x, z.y + z.h / 2); ctx.stroke(); }
      for (let y = z.y - z.h / 2; y <= z.y + z.h / 2; y += 36) { ctx.beginPath(); ctx.moveTo(z.x - z.w / 2, y); ctx.lineTo(z.x + z.w / 2, y); ctx.stroke(); }
    } else if (z.kind === 'stairs') {
      ctx.fillStyle = 'rgba(85,239,196,0.75)';
      const dir = z.up;
      for (let k = -1; k <= 1; k++) {
        const cy = z.y + k * 18;
        ctx.beginPath();
        ctx.moveTo(z.x - 34, cy + dir * 10); ctx.lineTo(z.x, cy - dir * 12); ctx.lineTo(z.x + 34, cy + dir * 10);
        ctx.lineTo(z.x + 34, cy + dir * 20); ctx.lineTo(z.x, cy - dir * 2); ctx.lineTo(z.x - 34, cy + dir * 20);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function paintBasalt(ctx, e) {
  const { w, h } = e.plat;
  const R = rng(19);
  // Cut basalt slabs in cool slate, dark joints. No warm colours on the fighting surface.
  ctx.fillStyle = '#4b5361';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  const s = 92;
  for (let y = -h / 2; y < h / 2; y += s) {
    const off = (Math.round((y + h) / s) % 2) * s * 0.5;
    for (let x = -w / 2 - off; x < w / 2; x += s) {
      const l = 30 + R() * 9;
      ctx.fillStyle = `hsl(${212 + R() * 14}, ${8 + R() * 7}%, ${l}%)`;
      ctx.fillRect(x + 2, y + 2, s - 4, s - 4);
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = `rgba(${R() < 0.5 ? '20,24,32' : '160,170,190'},${0.08 + R() * 0.1})`;
        ctx.beginPath(); ctx.arc(x + R() * s, y + R() * s, 2 + R() * 6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // Test-slab markings in cold white.
  ctx.strokeStyle = 'rgba(220,230,250,0.55)';
  ctx.lineWidth = 6;
  rrCtx(ctx, -w / 2 + 26, -h / 2 + 26, w - 52, h - 52, 40);
  ctx.stroke();
  for (const z of e.zones) {
    if (z.kind === 'lane') {
      ctx.setLineDash([24, 18]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(210,225,255,0.55)';
      ctx.strokeRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
      ctx.setLineDash([]);
    } else if (z.kind === 'walkway' || z.kind === 'stairs') {
      ctx.fillStyle = '#2e333d';
      ctx.fillRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
      ctx.strokeStyle = 'rgba(150,165,190,0.5)';
      ctx.lineWidth = 2;
      for (let x = z.x - z.w / 2; x <= z.x + z.w / 2; x += 13) { ctx.beginPath(); ctx.moveTo(x, z.y - z.h / 2); ctx.lineTo(x, z.y + z.h / 2); ctx.stroke(); }
    }
  }
}

function sideTexture(id, T) {
  if (id === 'yard') {
    // Timber fascia: two boards with bolts.
    return canvasTex(256, 64, (g) => {
      g.fillStyle = '#9c7b55'; g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#86663f'; g.fillRect(0, 30, 256, 34);
      g.fillStyle = 'rgba(40,28,18,0.7)'; g.fillRect(0, 28, 256, 3); g.fillRect(254, 0, 2, 64);
      g.fillStyle = '#d8d2c4';
      for (const x of [40, 216]) for (const y of [14, 46]) { g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill(); }
    }, { repeat: [1 / 220, 1 / T] });
  }
  if (id === 'rooftop') {
    return canvasTex(128, 32, (g) => {
      g.fillStyle = '#b7b3c4'; g.fillRect(0, 0, 128, 32);
      g.fillStyle = 'rgba(40,36,60,0.6)'; g.fillRect(126, 0, 2, 32); g.fillRect(0, 30, 128, 2);
    }, { repeat: [1 / 120, 1 / T] });
  }
  return canvasTex(128, 128, (g) => {
    const R = rng(5);
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#3a404c');
    gr.addColorStop(1, '#5a3a2e');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 16) { g.fillStyle = `rgba(10,12,18,${0.3 + R() * 0.3})`; g.fillRect(x, 0, 2, 128); }
  }, { repeat: [1 / 140, 1 / T] });
}

// ---------- Training Yard: coastal rescue deck over a tidal basin ----------
function yardWorld(env, e, T) {
  const g = env.group;
  const { w, h, r } = e.plat;
  const K = kit();
  const waterY = -270;
  env.waterY = waterY;
  // Under-deck frame, set back from the lip so the edge still overhangs.
  const under = mesh(rbox, toon('#5e4a36'), [0, -T - 22, 0], [w - 70, 44, h - 70], { cast: true });
  g.add(under);
  // Pilings round the perimeter, wet and dark near the water line, with cross bracing on the near side.
  const wet = canvasTex(16, 128, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#6a5440'); gr.addColorStop(0.7, '#4a3a2c'); gr.addColorStop(0.86, '#2c3a2c'); gr.addColorStop(1, '#1d2a24');
    c.fillStyle = gr; c.fillRect(0, 0, 16, 128);
  });
  const pileMat = new THREE.MeshLambertMaterial({ map: wet });
  const pileH = -T - 44 - (waterY - 40);
  const pts = [];
  const ix = w / 2 - 60;
  const iz = h / 2 - 60;
  for (let x = -ix; x <= ix + 1; x += (2 * ix) / Math.round((2 * ix) / 190)) pts.push([x, -iz], [x, iz]);
  for (let z = -iz + 190; z < iz - 60; z += 190) pts.push([-ix, z], [ix, z]);
  for (const [x, z] of pts) {
    const p = mesh(K.cyl, pileMat, [x, -T - 44 - pileH / 2, z], [15, pileH, 15]);
    g.add(p);
    // Foam where the piling meets the water.
    const foam = new THREE.Mesh(K.torus, new THREE.MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0.6, depthWrite: false }));
    foam.rotation.x = Math.PI / 2;
    foam.position.set(x, waterY + 2, z);
    foam.scale.set(22, 22, 8);
    g.add(foam);
    env.anim.push((t) => { const k = 1 + 0.18 * Math.sin(t * 2.2 + x * 0.01 + z * 0.02); foam.scale.set(22 * k, 22 * k, 8); });
  }
  const brace = toon('#4b3a2a');
  const nearPts = pts.filter(([, z]) => z === iz).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < nearPts.length - 1; i++) {
    const [x0] = nearPts[i];
    const [x1] = nearPts[i + 1];
    const b = mesh(K.box, brace, [(x0 + x1) / 2, -T - 44 - pileH * 0.35, iz + 2], [Math.hypot(x1 - x0, pileH * 0.5), 9, 7]);
    b.rotation.z = (i % 2 ? 1 : -1) * Math.atan2(pileH * 0.5, x1 - x0);
    g.add(b);
  }
  // A boarding ladder down the near side into the water (scenery: it is past the lip).
  const lad = new THREE.Group();
  lad.position.set(w * 0.28, 0, h / 2 + 6);
  const steel = toon('#c9ced6');
  for (const sx of [-16, 16]) lad.add(mesh(K.box, steel, [sx, (waterY + 30) / 2, 0], [4, -waterY + 30, 4]));
  for (let y = -20; y > waterY; y -= 26) lad.add(mesh(K.box, steel, [0, y, 0], [32, 3, 4]));
  g.add(lad);

  // Water: a deep basin colour that receives the deck's shadow, wavelets drifting over it.
  const water = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshLambertMaterial({ color: '#2b8ea8' }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = waterY;
  water.receiveShadow = true;
  g.add(water);
  const waveTex = canvasTex(256, 256, (c) => {
    const R = rng(3);
    c.clearRect(0, 0, 256, 256);
    c.strokeStyle = 'rgba(235,252,255,0.55)';
    c.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const x = R() * 256;
      const y = R() * 256;
      const l = 10 + R() * 26;
      c.lineWidth = 1.5 + R() * 2;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l / 2, y - 4, x + l, y); c.stroke();
    }
  }, { repeat: [12000 / 260, 12000 / 260] });
  const waves = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshBasicMaterial({ map: waveTex, transparent: true, depthWrite: false, opacity: 0.8 }));
  waves.rotation.x = -Math.PI / 2;
  waves.position.y = waterY + 1;
  g.add(waves);
  const waveTex2 = waveTex.clone();
  waveTex2.repeat.set(12000 / 410, 12000 / 410);
  const waves2 = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshBasicMaterial({ map: waveTex2, transparent: true, depthWrite: false, opacity: 0.45 }));
  waves2.rotation.x = -Math.PI / 2;
  waves2.rotation.z = 0.7;
  waves2.position.y = waterY + 1.5;
  g.add(waves2);
  env.anim.push((t, reduced) => {
    if (reduced) return;
    waveTex.offset.set(t * 0.018, t * 0.03);
    waveTex2.offset.set(-t * 0.012, t * 0.02);
  });

  // Scenery out on the basin: a rescue launch, a raft with rings, channel buoys, a breakwater.
  const boat = new THREE.Group();
  boat.position.set(w / 2 + 330, waterY, -h / 2 - 60);
  boat.rotation.y = 0.5;
  boat.add(inked(mesh(rbox, toon('#f4f6fa'), [0, 14, 0], [250, 44, 92]), 2.5));
  boat.add(mesh(K.box, toon('#18a689'), [0, 22, 46.5], [240, 10, 2], { cast: false }));
  boat.add(mesh(K.box, toon('#18a689'), [0, 22, -46.5], [240, 10, 2], { cast: false }));
  boat.add(inked(mesh(rbox, toon('#2f3d52'), [-30, 52, 0], [80, 40, 64]), 2));
  boat.add(mesh(K.box, toon('#9fe3ff'), [-30, 58, 32.5], [64, 16, 1], { cast: false }));
  g.add(boat);
  env.anim.push((t, reduced) => { if (!reduced) { boat.position.y = waterY + Math.sin(t * 1.4) * 4; boat.rotation.z = Math.sin(t * 1.1) * 0.03; } });

  const raft = new THREE.Group();
  raft.position.set(-w / 2 - 300, waterY, 140);
  raft.add(inked(mesh(rbox, toon('#a38a62'), [0, 6, 0], [170, 16, 170]), 2));
  for (const [x, z] of [[-45, -40], [40, 35]]) {
    const ring = mesh(K.torus, toon('#ff8a3d'), [x, 18, z], [28, 28, 40]);
    ring.rotation.x = Math.PI / 2;
    raft.add(ring);
  }
  g.add(raft);
  env.anim.push((t, reduced) => { if (!reduced) raft.position.y = waterY + Math.sin(t * 1.2 + 2) * 3; });

  for (let i = 0; i < 7; i++) {
    const b = new THREE.Group();
    env.detail.push(b);
    const x = -900 + i * 300;
    b.position.set(x, waterY, -h / 2 - 520 - (i % 2) * 80);
    b.add(inked(mesh(K.cyl, toon(i % 2 ? '#f4f6fa' : '#2f6fd6'), [0, 18, 0], [18, 40, 18]), 1.5));
    b.add(mesh(K.sphere, toon('#f6c428'), [0, 44, 0], [9, 9, 9]));
    g.add(b);
    env.anim.push((t, reduced) => { if (!reduced) { b.position.y = waterY + Math.sin(t * 1.6 + i) * 4; b.rotation.z = Math.sin(t * 1.3 + i) * 0.08; } });
  }
  const R = rng(23);
  for (let i = 0; i < 18; i++) {
    const s = 60 + R() * 80;
    const rock = mesh(K.sphere, toon('#8b8f96'), [-1800 + i * 210 + R() * 60, waterY - 10, -h / 2 - 1150 - R() * 80], [s, 30 + R() * 40, s * 0.8], { cast: false });
    g.add(rock);
    env.detail.push(rock);
  }
  // Marker buoys moored close round the deck. A ring-out's ripple runs out across the basin and lifts
  // and tips each buoy as the wave front reaches it (env.ripples is filled by the 3D view's splash).
  const near = [];
  const gap = 120; // past the lip
  for (let x = -w / 2 + 200; x <= w / 2 - 199; x += (w - 400) / 3) near.push([x, -h / 2 - gap], [x, h / 2 + gap + 30]);
  for (const z of [-h * 0.22, h * 0.22]) near.push([-w / 2 - gap, z], [w / 2 + gap, z]);
  near.forEach(([x, z], i) => {
    const b = new THREE.Group();
    b.position.set(x, waterY, z);
    b.add(inked(mesh(K.cyl, toon(i % 2 ? '#ff8a3d' : '#f4f6fa'), [0, 10, 0], [12, 26, 12]), 1.5));
    b.add(mesh(K.cyl, toon('#2f6fd6'), [0, 4, 0], [14, 7, 14], { cast: false }));
    b.add(mesh(K.sphere, toon('#f6c428'), [0, 27, 0], [6, 6, 6], { cast: false }));
    g.add(b);
    env.anim.push((t, reduced) => {
      let lift = reduced ? 0 : Math.sin(t * 1.7 + i * 1.3) * 2.5;
      let tx = 0;
      let tz = 0;
      for (const rp of env.ripples) {
        const age = t - rp.t;
        const dx = x - rp.x;
        const dz = z - rp.z;
        const d = Math.hypot(dx, dz) || 1;
        const off = d - RIPPLE_V * age; // where this buoy sits relative to the wave front
        if (age < 0 || age > RIPPLE_LIFE || Math.abs(off) > 90) continue;
        const a = (1 - age / RIPPLE_LIFE) * Math.cos((off / 90) * (Math.PI / 2));
        lift += 16 * a * Math.sin(-off / 22);
        const tip = 0.35 * a * Math.cos(-off / 22);
        tx += (dz / d) * tip;
        tz -= (dx / d) * tip;
      }
      b.position.y = waterY + lift;
      b.rotation.set(tx, 0, tz);
    });
  });
  env.anim.push((t) => { env.ripples = env.ripples.filter((rp) => t - rp.t < RIPPLE_LIFE); });

  // Life-ring posts at the four corners, just outside the rounded corners.
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const p = new THREE.Group();
    const k = 0.29; // corner offset past the rounded corner
    p.position.set(cx * (w / 2 - r * k), -T, cz * (h / 2 - r * k));
    p.position.x += cx * 26;
    p.position.z += cz * 26;
    p.add(inked(mesh(K.cyl, toon('#f4f6fa'), [0, 40, 0], [7, 120, 7]), 1.5));
    const ring = mesh(K.torus, toon('#ff8a3d'), [0, 70, 9 * cz], [22, 22, 34]);
    p.add(ring);
    g.add(p);
  }
}

// ---------- Rooftop: dusk relay station above the city ----------
function roofWorld(env, e, T) {
  const g = env.group;
  const { w, h } = e.plat;
  const K = kit();
  const R = rng(31);
  // The tower under the roof, with a lit window grid on its faces.
  const winTex = (seed, lit) => canvasTex(128, 256, (c) => {
    const Q = rng(seed);
    c.fillStyle = '#2c2843'; c.fillRect(0, 0, 128, 256);
    for (let y = 8; y < 256; y += 28) for (let x = 8; x < 128; x += 24) {
      const on = Q() < lit;
      c.fillStyle = on ? `rgba(255,${190 + Q() * 50},${110 + Q() * 60},0.95)` : 'rgba(70,66,100,0.9)';
      c.fillRect(x, y, 14, 16);
    }
  }, { repeat: [1, 1] });
  const towerH = 1400;
  const tw = winTex(2, 0.35);
  tw.repeat.set(w / 128, towerH / 256);
  // The lit windows glow on their own (emissive), so the floors below the edge read as lit rooms at dusk.
  const glowMap = (seed, lit) => canvasTex(128, 256, (c) => {
    const Q = rng(seed);
    c.fillStyle = '#000'; c.fillRect(0, 0, 128, 256);
    for (let y = 8; y < 256; y += 28) for (let x = 8; x < 128; x += 24) {
      const on = Q() < lit;
      const gg = 190 + Q() * 50;
      const bb = 110 + Q() * 60;
      if (on) { c.fillStyle = `rgb(255,${gg},${bb})`; c.fillRect(x, y, 14, 16); }
    }
  });
  const tg = glowMap(2, 0.35);
  tg.repeat.copy(tw.repeat);
  tg.wrapS = tg.wrapT = THREE.RepeatWrapping;
  const tower = mesh(K.box, new THREE.MeshLambertMaterial({ map: tw, emissive: '#ffffff', emissiveMap: tg, emissiveIntensity: 0.85 }), [0, -T - towerH / 2, 0], [w - 10, towerH, h - 10], { cast: false, receive: true });
  g.add(tower);
  // Warm light from the windows just below the edge, washing up the tower face to the lip.
  const spill = new THREE.MeshBasicMaterial({ map: canvasTex(8, 128, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,190,120,0.55)'); gr.addColorStop(0.5, 'rgba(255,170,100,0.18)'); gr.addColorStop(1, 'rgba(255,150,80,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 8, 128);
  }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const [x, z, ry, len] of [[0, h / 2 - 3, 0, w], [0, -h / 2 + 3, 0, w], [-w / 2 + 3, 0, Math.PI / 2, h], [w / 2 - 3, 0, Math.PI / 2, h]]) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(len - 20, 260), spill);
    q.position.set(x, -T - 135, z);
    q.rotation.y = ry;
    g.add(q);
  }
  env.anim.push((t, reduced) => { if (!reduced) tower.material.emissiveIntensity = 0.8 + 0.06 * Math.sin(t * 0.7); });
  // External fire-escape stairs on the near-left face: real stairs, but past the edge (scenery only).
  const fe = new THREE.Group();
  fe.position.set(-w / 2 + 150, -T, h / 2 - 2);
  const iron = toon('#2b2a35');
  for (let i = 0; i < 4; i++) {
    const y = -60 - i * 120;
    fe.add(mesh(K.box, iron, [0, y, 22], [180, 6, 44]));
    const flight = mesh(K.box, iron, [0, y - 60, 22], [8, 140, 40]);
    flight.rotation.z = i % 2 ? 0.95 : -0.95;
    fe.add(flight);
    fe.add(mesh(K.box, iron, [0, y + 20, 44], [180, 3, 3]));
  }
  g.add(fe);
  // Layered skyline: lower roofs in front and to the sides, taller towers far behind for a silhouette.
  const skyMats = [winTex(5, 0.25), winTex(6, 0.4), winTex(7, 0.15)].map((t) => new THREE.MeshLambertMaterial({ map: t }));
  const roofMat = toon('#3a3552');
  const place = (x, z, bw, bd, top) => {
    const hh = top + 2400;
    const m = skyMats[Math.floor(R() * 3)];
    const b = mesh(K.box, m, [x, top - hh / 2, z], [bw, hh, bd], { cast: false });
    g.add(b);
    if (z < -h / 2 - 1500) env.detail.push(b); // the far silhouette row goes first when frames run long
    g.add(mesh(K.box, roofMat, [x, top + 3, z], [bw + 6, 6, bd + 6], { cast: false }));
    return b;
  };
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const dist = 1050 + R() * 500;
    const x = Math.cos(a) * dist * 1.3;
    const z = Math.sin(a) * dist;
    const far = z < -h / 2 - 300;
    const top = far ? -260 + R() * 420 : -380 - R() * 520; // near ones stay well below the camera's line
    place(x, z, 220 + R() * 220, 200 + R() * 200, top);
  }
  for (let i = 0; i < 9; i++) place(-1600 + i * 400 + R() * 120, -2300 - R() * 300, 300, 260, 50 + R() * 380);
  // Street glow far below.
  const street = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshBasicMaterial({ color: '#1b1830' }));
  street.rotation.x = -Math.PI / 2;
  street.position.y = -2200;
  g.add(street);
  // Relay hardware beyond the perimeter: a lattice mast at the back corner and a dish on a lower roof.
  const mast = new THREE.Group();
  mast.position.set(w / 2 + 120, -T - 40, -h / 2 - 80);
  const lat = toon('#cfd3e0');
  for (let i = 0; i < 9; i++) {
    const y = i * 70;
    mast.add(mesh(K.box, lat, [0, y + 35, 0], [6, 70, 6]));
    const cross = mesh(K.box, lat, [0, y + 35, 0], [60, 4, 4]);
    cross.rotation.z = i % 2 ? 0.9 : -0.9;
    mast.add(cross);
  }
  const strobe = mesh(K.sphere, new THREE.MeshBasicMaterial({ color: '#ffffff' }), [0, 650, 0], [10, 10, 10], { cast: false });
  mast.add(strobe);
  g.add(mast);
  env.anim.push((t) => { strobe.visible = Math.floor(t * 1.6) % 2 === 0; });
  // A loose crew banner on a pole past the near-left corner, worked by the wind off the city: a cloth
  // wave runs from the pole to the free end, stronger toward the end, with the odd harder gust.
  const pole = new THREE.Group();
  pole.position.set(-w / 2 - 40, -T, h / 2 - 90);
  pole.add(inked(mesh(K.cyl, toon('#cfd3e0'), [0, 60, 0], [5, 240, 5]), 1.2));
  pole.add(mesh(K.sphere, toon('#ffb27a'), [0, 182, 0], [8, 8, 8], { cast: false }));
  const BL = 210;
  const BH = 64;
  const clothGeo = new THREE.PlaneGeometry(BL, BH, 24, 3);
  clothGeo.translate(BL / 2, 0, 0);
  const base = clothGeo.attributes.position.array.slice();
  const cloth = new THREE.Mesh(clothGeo, new THREE.MeshLambertMaterial({ map: canvasTex(256, 80, (c) => {
    c.fillStyle = '#1f8a8a'; c.fillRect(0, 0, 256, 80);
    c.fillStyle = '#ff9e4f'; c.fillRect(0, 0, 256, 12); c.fillRect(0, 68, 256, 12);
    c.fillStyle = '#fff4e0'; c.font = 'bold 34px sans-serif'; c.textBaseline = 'middle'; c.fillText('RELAY 7 CREW', 18, 41);
  }), side: THREE.DoubleSide }));
  cloth.position.set(4, 140, 0);
  cloth.rotation.y = Math.PI * 0.58; // streams back along the roof's left side, just past the lip
  cloth.castShadow = true;
  pole.add(cloth);
  g.add(pole);
  env.anim.push((t, reduced) => {
    const p = clothGeo.attributes.position.array;
    const gust = reduced ? 0.25 : 0.75 + 0.35 * Math.max(0, Math.sin(t * 0.7)) ** 3;
    for (let i = 0; i < p.length; i += 3) {
      const x = base[i];
      const k = x / BL;
      const ph = reduced ? 0 : t;
      p[i + 2] = (Math.sin(x * 0.045 - ph * 7.5) * 16 + Math.sin(x * 0.021 - ph * 3.3) * 9) * k * gust;
      p[i + 1] = base[i + 1] - k * k * 10 * (1.2 - gust) + Math.sin(x * 0.05 - ph * 6) * 3 * k;
      p[i] = x * (1 - 0.04 * k * gust);
    }
    clothGeo.attributes.position.needsUpdate = true;
    clothGeo.computeVertexNormals();
  });
  const dish = new THREE.Group();
  dish.position.set(-w / 2 - 330, -300, -120);
  dish.add(mesh(K.cyl, lat, [0, 40, 0], [10, 80, 10]));
  const bowl = mesh(new THREE.SphereGeometry(70, 16, 8, 0, Math.PI * 2, 0, 1.1), toon('#e6e8f0', { side: THREE.DoubleSide }), [0, 110, 0]);
  bowl.rotation.x = -1.1;
  dish.add(bowl);
  g.add(dish);
}

// ---------- Volcano: basalt test slab suspended in a crater ----------
function volcanoWorld(env, e, T) {
  const g = env.group;
  const { w, h } = e.plat;
  const K = kit();
  const R = rng(41);
  // The slab's rocky underside, tapering down: it hangs, it does not stand on anything.
  const rock = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.35, 1, 9, 2), toon('#2f333d', { flatShading: true }));
  rock.scale.set(w * 0.52, 320, h * 0.5);
  rock.position.y = -T - 160;
  g.add(rock);
  // Steel hangers from the far corners up into the dark, and struts from the sides down to the walls.
  const steel = toon('#7d8696');
  for (const cx of [-1, 1]) {
    const a = new THREE.Vector3(cx * (w / 2 - 30), -T * 0.5, -h / 2 + 10);
    const b = new THREE.Vector3(cx * (w / 2 + 500), 900, -h / 2 - 900);
    g.add(beam(a, b, 6, steel));
    const c = new THREE.Vector3(cx * (w / 2 - 10), -T, 0);
    const d = new THREE.Vector3(cx * (w / 2 + 900), -700, 100);
    g.add(beam(c, d, 14, steel));
  }
  // Crater walls: dark basalt, lit warm from far below.
  const wallTex = canvasTex(64, 256, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#15151c'); gr.addColorStop(0.55, '#2a2128'); gr.addColorStop(0.85, '#6b2c18'); gr.addColorStop(1, '#c4521c');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 256);
    for (let x = 0; x < 64; x += 8) { c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x, 0, 2, 256); }
  });
  wallTex.wrapS = THREE.RepeatWrapping;
  wallTex.repeat.set(40, 1);
  const crater = new THREE.Mesh(new THREE.CylinderGeometry(2700, 2100, 2600, 40, 1, true), new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide }));
  crater.position.y = -700;
  g.add(crater);
  // Lava far below: an animated glow.
  const lavaTex = canvasTex(256, 256, (c) => {
    c.fillStyle = '#3a0f08'; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = R() * 256;
      const y = R() * 256;
      const gr = c.createRadialGradient(x, y, 0, x, y, 10 + R() * 30);
      gr.addColorStop(0, 'rgba(230,120,50,0.55)');
      gr.addColorStop(1, 'rgba(200,60,20,0)');
      c.fillStyle = gr; c.fillRect(x - 40, y - 40, 80, 80);
    }
  }, { repeat: [8, 8] });
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshBasicMaterial({ map: lavaTex }));
  lava.rotation.x = -Math.PI / 2;
  lava.position.y = -1700;
  g.add(lava);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 3, h * 3), new THREE.MeshBasicMaterial({ map: canvasTex(128, 128, (c) => {
    const gr = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(230,110,50,0.45)'); gr.addColorStop(1, 'rgba(200,60,20,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
  }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -620;
  g.add(glow);
  // Heat rising past the slab's edges: a curtain of orange light from far below that fades out just
  // under the lip, so the drop glows while the basalt underfoot stays cool.
  const heat = new THREE.MeshBasicMaterial({ map: canvasTex(8, 128, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,120,40,0)'); gr.addColorStop(0.35, 'rgba(255,120,40,0.08)'); gr.addColorStop(1, 'rgba(255,110,30,0.6)');
    c.fillStyle = gr; c.fillRect(0, 0, 8, 128);
  }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const heatH = 560;
  for (const [x, z, ry, len] of [[0, h / 2 + 70, 0, w + 260], [0, -h / 2 - 70, 0, w + 260], [-w / 2 - 70, 0, Math.PI / 2, h + 140], [w / 2 + 70, 0, Math.PI / 2, h + 140]]) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(len, heatH), heat);
    q.position.set(x, -T - 40 - heatH / 2, z);
    q.rotation.y = ry;
    g.add(q);
  }
  env.anim.push((t, reduced) => {
    if (reduced) return;
    lavaTex.offset.set(t * 0.004, t * 0.006);
    glow.material.opacity = 0.75 + 0.25 * Math.sin(t * 1.7);
    heat.opacity = 0.85 + 0.15 * Math.sin(t * 1.3);
  });
  // The broken observation gantry: a truss reaching out from the far wall, snapped off, one piece hanging.
  const gan = new THREE.Group();
  env.detail.push(gan);
  gan.position.set(-350, 120, -h / 2 - 1500);
  const truss = toon('#3c4250');
  for (let i = 0; i < 7; i++) {
    const x = i * 110;
    gan.add(mesh(K.box, truss, [x, 0, 0], [112, 10, 10]));
    gan.add(mesh(K.box, truss, [x, 70, 0], [112, 10, 10]));
    const d = mesh(K.box, truss, [x, 35, 0], [10, 90, 10]);
    d.rotation.z = i % 2 ? 0.9 : -0.9;
    gan.add(d);
  }
  gan.add(mesh(rbox, toon('#2a2f3a'), [-90, 60, 0], [160, 140, 120]));
  gan.add(mesh(K.box, new THREE.MeshBasicMaterial({ color: '#8fb8ff' }), [-90, 80, 61], [110, 26, 2], { cast: false }));
  const hang = new THREE.Group();
  hang.position.set(760, 30, 0);
  hang.rotation.z = -1.1;
  hang.add(mesh(K.box, truss, [0, -80, 0], [12, 170, 12]));
  hang.add(mesh(K.box, truss, [30, -80, 0], [12, 170, 12]));
  gan.add(hang);
  g.add(gan);
  env.anim.push((t, reduced) => { if (!reduced) hang.rotation.z = -1.1 + Math.sin(t * 0.8) * 0.04; });
  // Rising embers (scenery; they stay below and around the slab).
  const emb = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffb35c' }), 40);
  emb.frustumCulled = false;
  env.embers = emb;
  const seeds = Array.from({ length: 40 }, () => [R() * 2 - 1, R() * 2 - 1, R()]);
  const m4 = new THREE.Matrix4();
  g.add(emb);
  env.anim.push((t, reduced) => {
    seeds.forEach(([sx, sz, ph], i) => {
      const k = reduced ? ph : (t * 0.08 + ph) % 1;
      const x = sx * (w * 0.9) + Math.sin(t + i) * 20;
      const z = sz * (h * 0.9);
      const onDeck = Math.abs(x) < w / 2 + 30 && Math.abs(z) < h / 2 + 30;
      const y = -900 + k * (onDeck ? 820 : 1100);
      const s = 3 * (1 - k) + 1;
      m4.makeScale(s, s, s).setPosition(x, y, z);
      emb.setMatrixAt(i, m4);
    });
    emb.instanceMatrix.needsUpdate = true;
  });
}

function beam(a, b, r, mat) {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(kit().cyl, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.scale.set(r, d.length(), r);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

// ---------- obstacles: one shape per footprint, at the obstacle's real height ----------
function buildObstacle(id, o) {
  const K = kit();
  const og = new THREE.Group();
  og.position.set(o.x, 0, o.y);
  const mats = [];
  const M = (m) => { m.transparent = true; mats.push(m); return m; };
  const add = (geo, mat, pos, scale, ink = 0) => {
    const m = mesh(geo, mat, pos, scale, { cast: true, receive: true });
    if (ink) inked(m, ink);
    og.add(m);
    return m;
  };
  const H = o.height;
  if (o.kind === 'hurdle') {
    // Padded rescue barrier: foam pads on a low steel rail, bright end bumpers marking the open ends.
    const rail = M(toon('#3b4150'));
    const pad = M(toon('#f39a1e'));
    const strap = M(toon('#1f3d6e'));
    const cap = M(toon('#f4f6fa'));
    add(K.box, rail, [0, 4, 0], [o.w - 20, 8, o.h - 6]);
    const n = Math.max(3, Math.round((o.w - 40) / 64));
    const segW = (o.w - 40) / n;
    for (let i = 0; i < n; i++) {
      const x = -o.w / 2 + 20 + segW * (i + 0.5);
      add(rbox, pad, [x, 8 + (H - 8) / 2, 0], [segW - 4, H - 8, o.h - 2], 2);
      add(K.box, strap, [x, 8 + (H - 8) * 0.55, 0], [7, H - 6, o.h + 1]);
    }
    for (const s of [-1, 1]) {
      const b = add(K.cyl, cap, [s * (o.w / 2 - 10), H / 2, 0], [10, H, o.h / 2], 2);
      b.scale.set(10, H, o.h / 2);
      add(K.box, M(toon('#18a689')), [s * (o.w / 2 - 10), H * 0.6, 0], [21, 6, o.h + 1]);
    }
  } else if (o.kind === 'rail') {
    const steel = M(toon(id === 'volcano' ? '#8e98aa' : '#cfd3e0'));
    add(K.box, steel, [0, H - 3, 0], [o.w, 6, o.h], 1.5);
    add(K.box, steel, [0, H * 0.5, 0], [o.w * 0.6, 4, o.h * 0.98]);
    const n = Math.max(2, Math.round(Math.max(o.w, o.h) / 45));
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1) - 0.5;
      add(K.box, steel, [o.w > o.h ? k * (o.w - 8) : 0, H / 2, o.h >= o.w ? k * (o.h - 8) : 0], [Math.min(o.w, 8), H, Math.min(o.h, 8)], 1.2);
    }
  } else if (o.kind === 'stairwell') {
    // Stairwell housing: a concrete box with a door on its open-side face and a roof lip.
    const wall = M(toon('#a8a3b8'));
    add(rbox, wall, [0, H / 2, 0], [o.w, H, o.h], 2);
    add(K.box, M(toon('#8d87a0')), [0, H - 3, 0], [o.w - 4, 6, o.h - 4]);
    add(K.box, M(toon('#3a3f52')), [o.w / 2 + 0.6, H * 0.36, o.h * 0.25], [1.5, H * 0.66, 34]);
    add(K.box, M(new THREE.MeshBasicMaterial({ color: '#55efc4' })), [o.w / 2 + 0.8, H * 0.78, o.h * 0.25], [1.5, 8, 24]);
    for (let y = 18; y < H - 12; y += 22) add(K.box, M(toon('#948fa6')), [0, y, o.h / 2 + 0.6], [o.w - 12, 2, 1.2]);
  } else if (id === 'rooftop') {
    // Relay cabinets and vent boxes: steel, vents on the front, a status light.
    const body = M(toon('#8890a6'));
    add(rbox, body, [0, H / 2, 0], [o.w, H, o.h], 2);
    const ink = M(toon('#3a3f52'));
    for (let y = 14; y < H - 12; y += 12) add(K.box, ink, [0, y, o.h / 2 + 0.7], [o.w - 18, 4, 1.4]);
    add(K.box, M(toon('#6d7590')), [0, H + 3, 0], [o.w - 10, 6, o.h - 10]);
    const led = add(K.sphere, M(new THREE.MeshBasicMaterial({ color: '#55efc4' })), [o.w / 2 - 10, H - 8, o.h / 2 + 1], [4, 4, 2]);
    led.castShadow = false;
  } else if (id === 'volcano') {
    // Basalt: dark cool stone with column fluting, braced with steel.
    const stone = M(toon('#3e4552', { flatShading: true }));
    add(rbox, stone, [0, H / 2, 0], [o.w, H, o.h], 2);
    const n = Math.max(2, Math.round(o.w / 26));
    const flute = M(toon('#323843'));
    for (let i = 0; i < n; i++) add(K.box, flute, [-o.w / 2 + (i + 0.5) * (o.w / n), H / 2, o.h / 2 + 0.6], [2, H - 10, 1.2]);
    add(K.box, M(toon('#7d8696')), [0, H - 8, 0], [o.w + 1, 6, o.h + 1]);
    if (o.kind === 'wall') for (const z of [-o.h * 0.3, 0, o.h * 0.3]) add(K.box, M(toon('#7d8696')), [0, H * 0.45, z], [o.w + 2, 10, 14]);
  } else {
    add(rbox, M(toon('#9aa3b5')), [0, H / 2, 0], [o.w, H, o.h], 2);
  }
  return { o, g: og, mats };
}
