// The three arenas of the Bomb Squad academy. Same academy, three places:
//  1 Training Yard: sunlit practice mat on a wooden stage in the academy yard (sun from the top-left).
//  2 Rooftop: steel deck on the academy roof at sunset, hazard-striped edge, city skyline (sun from the right).
//  3 Volcano: the final-exam arena, basalt floor over a lava lake at night, academy banners (light from below).
// Decorations sit outside the playable surface; only the platform itself has collision.
import { TILT, LIP_S, upright } from './view';

export const THEMES = {
  yard: {
    name: 'Training Yard',
    shadow: { x: 7, y: 9, a: 0.28 },
    lip: '#7a4f26', lipLine: '#5c3a19', edge: '#ffffff', edgeGlow: null,
    bomRing: '#d63031',
    ambience: 'breeze',
    reveal: 'unroll',
  },
  rooftop: {
    name: 'Rooftop',
    shadow: { x: -9, y: 6, a: 0.32 },
    lip: '#59606b', lipLine: '#3d434c', edge: '#ffd32a', edgeGlow: null,
    bomRing: '#ff3b3b',
    ambience: 'wind',
    reveal: 'rise',
  },
  volcano: {
    name: 'Volcano',
    shadow: { x: 0, y: 5, a: 0.45 },
    lip: '#262c36', lipLine: '#0d1016', edge: '#e6f7ff', edgeGlow: '#ff5a1f',
    bomRing: '#ffffff',
    ambience: 'lava',
    reveal: 'ignite',
  },
};

export const themeFor = (level) => THEMES[level.theme] || THEMES.yard;

// ---------- floor patterns (one small tile each, repeated by the canvas) ----------
const patternCache = {};
function makeTile(id) {
  const c = document.createElement('canvas');
  const S = id === 'rooftop' ? 80 : id === 'volcano' ? 84 : 64;
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (id === 'yard') {
    // Painted canvas mat: warm sand with a soft weave.
    g.fillStyle = '#e7d7b1';
    g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(120,90,40,0.10)';
    g.lineWidth = 1;
    for (let i = 0; i < S; i += 4) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
      g.beginPath(); g.moveTo(0, i + 2); g.lineTo(S, i + 2); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(6, 10, 20, 3);
    g.fillRect(36, 40, 16, 2);
  } else if (id === 'rooftop') {
    // Steel deck plate with seams, rivets and a diamond tread.
    g.fillStyle = '#7f8b98';
    g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    g.lineWidth = 2;
    for (let y = 8; y < S; y += 16) {
      for (let x = (y / 16) % 2 ? 8 : 16; x < S; x += 16) {
        g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y - 3); g.stroke();
      }
    }
    g.strokeStyle = '#4f5965';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, S - 3, S - 3);
    g.fillStyle = '#c3ccd6';
    for (const [x, y] of [[7, 7], [S - 7, 7], [7, S - 7], [S - 7, S - 7]]) { g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill(); }
  } else {
    // Suspended steel deck: tread-plate panels with welded seams and bolts.
    g.fillStyle = '#3d4450';
    g.fillRect(0, 0, S, S);
    g.strokeStyle = '#232830';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, S - 3, S - 3);
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.lineWidth = 2;
    for (let y = 8; y < S - 4; y += 10) {
      for (let x = 8 + ((y / 10) % 2) * 6; x < S - 6; x += 12) {
        g.beginPath(); g.moveTo(x - 3, y + 2); g.lineTo(x + 3, y - 2); g.stroke(); // tread bumps
      }
    }
    g.fillStyle = '#20252d';
    for (const [x, y] of [[6, 6], [S - 6, 6], [6, S - 6], [S - 6, S - 6]]) { g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill(); }
  }
  return c;
}
function floorPattern(ctx, id) {
  if (!patternCache[id]) patternCache[id] = makeTile(id);
  return ctx.createPattern(patternCache[id], 'repeat');
}

// ---------- backdrop (screen space, cached per size) ----------
const backCache = { key: '', canvas: null };
function backdropCanvas(id, cw, ch, dpr) {
  const key = `${id}:${cw}:${ch}:${dpr}`;
  if (backCache.key === key) return backCache.canvas;
  const c = backCache.canvas || document.createElement('canvas');
  c.width = Math.round(cw * dpr);
  c.height = Math.round(ch * dpr);
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rng = mulberry(id.length * 97 + 13);
  // In a wide fight view the arena covers the middle, so the landmark moves to the right-hand column.
  const wide = cw / ch > 1.5;
  const LX = landmarkX(id, cw, ch);
  if (id === 'yard') {
    let sky = g.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#8fd3ff');
    sky.addColorStop(0.35, '#cfeeff');
    sky.addColorStop(0.36, '#7cc463');
    sky.addColorStop(1, '#4f9a45');
    g.fillStyle = sky;
    g.fillRect(0, 0, cw, ch);
    // Sun (top-left)
    const sun = g.createRadialGradient(cw * 0.12, ch * 0.08, 4, cw * 0.12, ch * 0.08, ch * 0.5);
    sun.addColorStop(0, 'rgba(255,250,210,0.95)');
    sun.addColorStop(0.12, 'rgba(255,240,170,0.6)');
    sun.addColorStop(1, 'rgba(255,240,170,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, cw, ch);
    // Mown grass stripes
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 12; i++) g.fillRect((i * cw) / 6, ch * 0.36, cw / 12, ch);
    // Terraced bleachers on both sides of the court, close enough to react, and a scoreboard gantry
    // at the top right that frames the in-game flip board.
    const heads = [];
    const tiers = 6;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 0 : cw * 0.5;
      const x1 = side < 0 ? cw * 0.5 : cw;
      for (let i = 0; i < tiers; i++) {
        const y = ch * 0.3 + i * ch * 0.11;
        g.fillStyle = i % 2 ? '#5d6675' : '#6e7888';
        g.fillRect(x0, y, x1 - x0, ch * 0.11);
        g.fillStyle = '#3c434f';
        g.fillRect(x0, y + ch * 0.11 - 4, x1 - x0, 4); // riser
        for (let x = x0 + 6 + rng() * 10; x < x1 - 6; x += 15 + rng() * 9) {
          if (rng() < 0.18) continue;
          const shirt = ['#00d2a0', '#f39c12', '#e84393', '#ffd32a', '#ffffff', '#3d7be0'][Math.floor(rng() * 6)];
          heads.push({ x, y: y + ch * 0.11 - 10, side, shirt });
        }
      }
    }
    for (const hd of heads) {
      g.fillStyle = hd.shirt;
      g.fillRect(hd.x - 5, hd.y - 2, 10, 8);
      g.fillStyle = '#2b2622';
      g.beginPath(); g.arc(hd.x, hd.y - 6, 4, 0, Math.PI * 2); g.fill();
    }
    backCache.heads = heads;
    // Floodlight towers over each stand: tall lattice silhouettes that only the yard has.
    for (const fx of [cw * 0.17, cw * 0.83]) {
      g.fillStyle = '#39404c';
      g.fillRect(fx - 3, ch * 0.04, 6, ch * 0.3);
      g.fillStyle = '#2b2f38';
      g.fillRect(fx - 22, ch * 0.02, 44, 16);
      g.fillStyle = '#fff7d6';
      for (let i = 0; i < 4; i++) g.fillRect(fx - 19 + i * 10, ch * 0.02 + 3, 8, 10);
    }
    // Court-side banner rail along the bottom of the stands
    g.fillStyle = '#1f3a8a';
    g.fillRect(0, ch * 0.96, cw, ch * 0.04);
  } else if (id === 'rooftop') {
    const sky = g.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#2b2459');
    sky.addColorStop(0.45, '#c2577a');
    sky.addColorStop(0.62, '#ff9d5c');
    sky.addColorStop(0.63, '#2a2b3a');
    sky.addColorStop(1, '#16171f');
    g.fillStyle = sky;
    g.fillRect(0, 0, cw, ch);
    // Setting sun (right)
    const sun = g.createRadialGradient(cw * 0.88, ch * 0.58, 4, cw * 0.88, ch * 0.58, ch * 0.6);
    sun.addColorStop(0, 'rgba(255,220,150,0.95)');
    sun.addColorStop(0.1, 'rgba(255,170,90,0.6)');
    sun.addColorStop(1, 'rgba(255,140,80,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, cw, ch);
    // Far skyline: pale, tall and hazy, so the roof reads as high above the city.
    let fx2 = -10;
    while (fx2 < cw + 10) {
      const w = 20 + rng() * 40;
      const h = ch * (0.18 + rng() * 0.25);
      g.fillStyle = 'rgba(122,92,140,0.55)';
      g.fillRect(fx2, ch * 0.63 - h, w, h + 4);
      if (rng() < 0.2) { g.fillRect(fx2 + w / 2 - 1, ch * 0.63 - h - 18, 2, 18); }
      fx2 += w + 2;
    }
    // City skyline with lit windows
    let x = -10;
    while (x < cw + 10) {
      const w = 28 + rng() * 50;
      const h = ch * (0.12 + rng() * 0.2);
      g.fillStyle = '#1f2030';
      g.fillRect(x, ch * 0.63 - h, w, h + 4);
      g.fillStyle = 'rgba(255,214,120,0.75)';
      for (let wy = ch * 0.63 - h + 8; wy < ch * 0.62; wy += 11) {
        for (let wx = x + 5; wx < x + w - 6; wx += 9) if (rng() < 0.35) g.fillRect(wx, wy, 4, 5);
      }
      x += w + 4;
    }
    // Landmark: academy water tower (left)
    const tx = LX;
    const ty = ch * 0.63;
    g.strokeStyle = '#111'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(tx - 20, ty); g.lineTo(tx - 12, ty - 60); g.moveTo(tx + 20, ty); g.lineTo(tx + 12, ty - 60); g.stroke();
    g.fillStyle = '#3a3346';
    g.fillRect(tx - 28, ty - 104, 56, 46);
    g.beginPath(); g.moveTo(tx - 32, ty - 104); g.lineTo(tx, ty - 124); g.lineTo(tx + 32, ty - 104); g.fill();
    g.fillStyle = '#ffd32a';
    g.font = 'bold 13px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('BSA', tx, ty - 76);
    // Near neighbour roofs at the bottom: parapets, AC boxes and antennas, darker and lower than our deck.
    g.fillStyle = '#121219';
    g.fillRect(0, ch * 0.86, cw, ch * 0.14);
    for (let nx = 10; nx < cw; nx += 70 + rng() * 60) {
      g.fillRect(nx, ch * 0.86 - 14, 26 + rng() * 20, 14);
      g.fillRect(nx + 40, ch * 0.86 - 34, 2, 34);
      g.fillRect(nx + 34, ch * 0.86 - 34, 14, 2);
    }
  } else {
    const sky = g.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#07060d');
    sky.addColorStop(0.5, '#2a0d10');
    sky.addColorStop(1, '#5a1608');
    g.fillStyle = sky;
    g.fillRect(0, 0, cw, ch);
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 70; i++) g.fillRect(rng() * cw, rng() * ch * 0.4, 1.4, 1.4);
    // Suspension chains: the deck hangs from a gantry above the frame.
    g.strokeStyle = '#1c1f26';
    g.lineWidth = 5;
    for (const cx of [cw * 0.14, cw * 0.86]) { g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx + (cx < cw / 2 ? 26 : -26), ch * 0.6); g.stroke(); }
    g.fillStyle = '#1c1f26';
    g.fillRect(0, 0, cw, 10);
    // Landmark: the volcano (top centre)
    const vx = LX;
    const vy = ch * 0.5;
    const half = wide ? Math.min(cw * 0.16, 170) : cw * 0.42;
    g.fillStyle = '#1a0f10';
    g.beginPath();
    g.moveTo(vx - half, vy + 20);
    g.lineTo(vx - 30, vy - ch * 0.32);
    g.lineTo(vx + 30, vy - ch * 0.32);
    g.lineTo(vx + half, vy + 20);
    g.closePath();
    g.fill();
    const crater = g.createRadialGradient(vx, vy - ch * 0.32, 2, vx, vy - ch * 0.32, 90);
    crater.addColorStop(0, 'rgba(255,140,40,0.9)');
    crater.addColorStop(1, 'rgba(255,60,20,0)');
    g.fillStyle = crater;
    g.fillRect(vx - 100, vy - ch * 0.32 - 90, 200, 180);
    g.strokeStyle = 'rgba(255,90,30,0.7)';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(vx - 20, vy - ch * 0.32); g.lineTo(vx - 40, vy - ch * 0.15); g.lineTo(vx - 30, vy); g.stroke();
  }
  backCache.key = key;
  backCache.canvas = c;
  return c;
}

// Static backdrop plus a few cheap moving details.
export function drawBackdrop(ctx, theme, id, cw, ch, dpr, t, reduced, crowd) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backdropCanvas(id, cw, ch, dpr), 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const tt = reduced ? 0 : t;
  if (id === 'yard') {
    // Two drifting clouds and the academy flag
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 2; i++) {
      const x = ((tt * (8 + i * 5) + i * cw * 0.55) % (cw + 200)) - 100;
      const y = ch * (0.08 + i * 0.1);
      ctx.beginPath();
      ctx.ellipse(x, y, 46, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 26, y - 7, 26, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // The crowd: a small idle sway, and after a ring-out the stand on that side jumps up and waves.
    const heads = backCache.heads || [];
    const cr = crowd || { side: 0, t: 9 };
    const wake = cr.t < 2.2 ? 1 - cr.t / 2.2 : 0;
    if (wake > 0 && !reduced) {
      for (const hd of heads) {
        if (hd.side !== cr.side) continue;
        const jump = Math.abs(Math.sin(t * 14 + hd.x * 0.3)) * 7 * wake;
        ctx.fillStyle = hd.shirt;
        ctx.fillRect(hd.x - 5, hd.y - 2 - jump, 10, 8);
        ctx.fillStyle = '#2b2622';
        ctx.beginPath(); ctx.arc(hd.x, hd.y - 6 - jump, 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = hd.shirt;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(hd.x - 4, hd.y - jump); ctx.lineTo(hd.x - 7, hd.y - 14 - jump); ctx.moveTo(hd.x + 4, hd.y - jump); ctx.lineTo(hd.x + 7, hd.y - 14 - jump); ctx.stroke();
      }
    } else if (wake > 0) {
      // Reduced motion: the stand lights up instead of jumping.
      ctx.fillStyle = `rgba(255,224,102,${0.25 * wake})`;
      ctx.fillRect(cr.side < 0 ? 0 : cw / 2, ch * 0.3, cw / 2, ch * 0.66);
    }
  } else if (id === 'rooftop') {
    // Blinking aircraft-warning light on the water tower
    if (Math.floor(tt * 1.5) % 2 === 0 || reduced) {
      ctx.fillStyle = '#ff3b3b';
      ctx.beginPath();
      ctx.arc(landmarkX(id, cw, ch), ch * 0.63 - 126, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Smoke plume from the crater
    for (let i = 0; i < 4; i++) {
      const k = ((tt * 0.12 + i / 4) % 1);
      const y = ch * 0.18 - k * ch * 0.25;
      ctx.fillStyle = `rgba(60,40,40,${0.45 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(landmarkX(id, cw, ch) + Math.sin(k * 6 + i) * 14, y, 18 + k * 34, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ---------- the arena itself (world space) ----------
// s = current world-to-screen scale, used to keep the edge line a readable screen width.
export function drawArena(ctx, theme, id, plat, t, s, reveal = 1, reduced = false) {
  const { w, h, r } = plat;
  const tt = reduced ? 0 : t;
  const px = (n) => n / Math.max(0.2, s); // n screen pixels in world units

  // Surroundings below the platform
  if (id === 'volcano') {
    const pulse = 0.75 + 0.25 * Math.sin(tt * 1.8);
    const g = ctx.createRadialGradient(0, 40, w * 0.3, 0, 40, w * 1.1);
    g.addColorStop(0, `rgba(255,120,30,${0.85 * pulse})`);
    g.addColorStop(0.5, `rgba(200,40,10,${0.55 * pulse})`);
    g.addColorStop(1, 'rgba(60,10,5,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-w * 1.2, -h * 1.1, w * 2.4, h * 2.4);
  } else if (id === 'rooftop') {
    ctx.fillStyle = 'rgba(10,10,20,0.35)';
    ctx.fillRect(-w * 0.75, h * 0.5 + 40, w * 1.5, h * 0.8); // street drop shadow below
  } else {
    ctx.fillStyle = 'rgba(40,80,30,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.5 + 30, w * 0.62, 40, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Decorations outside the playable surface (no collision)
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  if (id === 'yard') {
    // Padded posts at the four corners, just outside the stage
    for (const [cx, cy] of corners) {
      // The far pair is tucked in over the corners so it stays clear of the HUD in the tilted view.
      const x = cx * (cy < 0 ? w / 2 - 22 : w / 2 + 34);
      const y = cy * (h / 2 + 30);
      upright(ctx, x, y + 20, () => {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(x + 8, y + 22, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2f6fd6';
        ctx.fillRect(x - 13, y - 34, 26, 54);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 13, y - 14, 26, 8);
        ctx.fillStyle = '#d63031';
        ctx.beginPath(); ctx.ellipse(x, y - 34, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
      });
    }
  } else if (id === 'rooftop') {
    // Nothing floats beside the deck: off-deck equipment sits on the lower neighbour roofs in the backdrop,
    // so everything drawn at deck height is something you can actually reach or bump into.
  } else {
    // Academy banners on poles beside the arena
    for (const [cx, cy] of corners) {
      const x = cx * (cy < 0 ? w / 2 - 40 : w / 2 + 48); // far pair tucked in, clear of the HUD
      const y = cy * (h / 2 + 10) - 30;
      upright(ctx, x, y + 60, () => {
        ctx.strokeStyle = '#111'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x, y + 60); ctx.lineTo(x, y - 60); ctx.stroke();
        ctx.fillStyle = '#1e2a6b';
        ctx.beginPath();
        const sway = Math.sin(tt * 2 + cx) * 4;
        ctx.moveTo(x, y - 56); ctx.lineTo(x + 36 * -cx, y - 56 + sway); ctx.lineTo(x + 36 * -cx, y + 4 + sway); ctx.lineTo(x + 18 * -cx, y - 8 + sway); ctx.lineTo(x, y + 4);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffd32a';
        ctx.beginPath(); ctx.arc(x + 18 * -cx, y - 32 + sway, 7, 0, Math.PI * 2); ctx.fill();
      });
    }
  }

  // Entrance reveal (stage rises, fades in)
  const k = easeOut(reveal);
  ctx.save();
  if (k < 1) {
    ctx.globalAlpha = Math.max(0.05, k);
    if (!reduced && theme.reveal === 'rise') ctx.translate(0, (1 - k) * 140);
    if (!reduced && theme.reveal === 'unroll') {
      ctx.beginPath();
      ctx.rect(-w / 2 - 10, -h / 2 - 60, (w + 20) * k, h + 140);
      ctx.clip();
    }
  }

  // Underside: the platform is a raised slab, so its base drops away below the side face.
  const lipD = LIP_S / TILT; // side face, in floor units (comes out LIP_S on screen)
  {
    const top = h / 2 + lipD - 4;
    const depth = (id === 'rooftop' ? 170 : 110) / TILT;
    const g = ctx.createLinearGradient(0, top, 0, top + depth);
    g.addColorStop(0, theme.lipLine);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    const inset = id === 'rooftop' ? 0 : w * 0.14;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + r * 0.6, top);
    ctx.lineTo(w / 2 - r * 0.6, top);
    ctx.lineTo(w / 2 - r * 0.6 - inset, top + depth);
    ctx.lineTo(-w / 2 + r * 0.6 + inset, top + depth);
    ctx.closePath();
    ctx.fill();
    if (id === 'rooftop') {
      // The academy building continues below the roof deck: rows of lit windows fading into the dusk.
      for (let row = 0; row < 3; row++) {
        const wy = top + (26 + row * 46) / TILT;
        ctx.fillStyle = `rgba(255,214,140,${0.45 - row * 0.13})`;
        for (let wx = -w / 2 + 50; wx < w / 2 - 50; wx += 64) ctx.fillRect(wx, wy, 26, 18 / TILT);
      }
    }
  }

  // Platform lip (side face) so the drop is visible
  ctx.fillStyle = theme.lip;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2 + lipD, w, h, r);
  ctx.fill();
  ctx.strokeStyle = theme.lipLine;
  ctx.lineWidth = 3;
  for (let x = -w / 2 + 40; x < w / 2; x += id === 'yard' ? 70 : 110) {
    ctx.beginPath(); ctx.moveTo(x, h / 2 + 2); ctx.lineTo(x, h / 2 + lipD - 2); ctx.stroke();
  }
  if (theme.edgeGlow) {
    ctx.fillStyle = `rgba(255,90,30,${0.55 + 0.2 * Math.sin(tt * 3)})`;
    ctx.fillRect(-w / 2 + r, h / 2 + lipD - 8 / TILT, w - 2 * r, 8 / TILT);
  }

  paintFloor(ctx, theme, id, plat, s, tt);
  ctx.restore();
}

// The playable surface on its own (pattern, light, markings, perimeter and edge line), in flat arena
// units. The 2D view draws it on the tilted floor; the 3D view paints it once into the floor texture.
export function paintFloor(ctx, theme, id, plat, s = 1, tt = 0) {
  const { w, h, r } = plat;
  const px = (n) => n / Math.max(0.2, s);
  // Floor surface
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.clip();
  ctx.fillStyle = floorPattern(ctx, id);
  ctx.fillRect(-w / 2, -h / 2, w, h);
  // Lighting direction across the floor
  const lg = id === 'yard'
    ? ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2)
    : id === 'rooftop'
      ? ctx.createLinearGradient(w / 2, 0, -w / 2, 0)
      : ctx.createRadialGradient(0, 0, 40, 0, 0, w * 0.6);
  if (id === 'volcano') {
    lg.addColorStop(0, 'rgba(0,0,0,0)');
    lg.addColorStop(1, 'rgba(255,80,20,0.22)');
  } else {
    lg.addColorStop(0, 'rgba(255,245,200,0.28)');
    lg.addColorStop(1, 'rgba(0,0,20,0.22)');
  }
  ctx.fillStyle = lg;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  drawMarkings(ctx, id, w, h, tt);
  ctx.restore();

  // Perimeter treatment, then a bright edge line of constant screen width
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.clip();
  if (id === 'yard') {
    ctx.strokeStyle = '#2f6fd6';
    ctx.lineWidth = 34;
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (let x = -w / 2 + 60; x < w / 2; x += 60) {
      ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, -h / 2 + 17); ctx.moveTo(x, h / 2); ctx.lineTo(x, h / 2 - 17); ctx.stroke();
    }
  } else if (id === 'rooftop') {
    ctx.lineWidth = 30;
    ctx.strokeStyle = '#ffd32a';
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.stroke();
    ctx.strokeStyle = '#1b1b1b';
    ctx.setLineDash([22, 22]);
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Steel kerb with a cool rim light: the safe floor ends exactly at the bright line.
    ctx.strokeStyle = '#59636f';
    ctx.lineWidth = 30;
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(160,230,255,0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.roundRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, Math.max(0, r - 6)); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = theme.edge;
  ctx.lineWidth = px(3);
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.stroke();
}

function drawMarkings(ctx, id, w, h, t) {
  if (id === 'yard') {
    // Worn painted training markings: centre rings, start lines, a faded crest.
    ctx.strokeStyle = 'rgba(63,111,181,0.55)';
    ctx.lineWidth = 8;
    ctx.setLineDash([60, 10, 30, 14]);
    ctx.beginPath(); ctx.arc(0, 0, 150, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(214,48,49,0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(63,111,181,0.4)';
    ctx.lineWidth = 6;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * w * 0.3, -h * 0.28); ctx.lineTo(sx * w * 0.3, h * 0.28); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(120,80,30,0.12)';
    ctx.font = 'bold 90px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BSA', 0, h * 0.4);
  } else if (id === 'rooftop') {
    // Helipad
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(0, 0, 160, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,211,42,0.8)';
    ctx.fillRect(-60, -70, 24, 140);
    ctx.fillRect(36, -70, 24, 140);
    ctx.fillRect(-36, -12, 72, 24);
  } else {
    // Night match markings: a white crest ring and cross beams painted on the steel. No hot colours on
    // the floor, so orange and red stay reserved for the lava below and for attack warnings.
    ctx.strokeStyle = 'rgba(230,247,255,0.3)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 130, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(20,24,30,0.55)';
    ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(-w / 2, -h * 0.25); ctx.lineTo(w / 2, -h * 0.25); ctx.moveTo(-w / 2, h * 0.25); ctx.lineTo(w / 2, h * 0.25); ctx.stroke();
  }
}

function landmarkX(id, cw, ch) {
  if (cw / ch > 1.5) return cw - Math.min(cw * 0.11, 120);
  return id === 'yard' ? cw * 0.62 : id === 'rooftop' ? cw * 0.18 : cw * 0.5;
}

const easeOut = (k) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
