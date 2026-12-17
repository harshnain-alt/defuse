// The three arenas of the Bomb Squad academy. Same academy, three places:
//  1 Training Yard: sunlit practice mat on a wooden stage in the academy yard (sun from the top-left).
//  2 Rooftop: steel deck on the academy roof at sunset, hazard-striped edge, city skyline (sun from the right).
//  3 Volcano: the final-exam arena, basalt floor over a lava lake at night, academy banners (light from below).
// Decorations sit outside the playable surface; only the platform itself has collision.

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
    lip: '#2b1f1d', lipLine: '#140d0c', edge: '#ffb347', edgeGlow: '#ff5a1f',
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
    // Basalt hex tiles.
    g.fillStyle = '#3b3232';
    g.fillRect(0, 0, S, S);
    g.strokeStyle = '#231b1b';
    g.lineWidth = 3;
    const R = S / 3;
    const hex = (cx, cy) => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        const x = cx + Math.cos(a) * R * 0.95;
        const y = cy + Math.sin(a) * R * 0.95;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
      g.stroke();
    };
    hex(S / 4, S / 4); hex((S * 3) / 4, S / 4 + R * 0.9); hex(S / 4, (S * 3) / 4 + R * 0.4);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(10, 12, 14, 6);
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
    // Landmark: the academy hall with a clock tower and flag (top centre-right)
    const bx = LX;
    const by = ch * 0.36;
    g.fillStyle = '#b5523b';
    g.fillRect(bx - 90, by - 46, 180, 46);
    g.fillStyle = '#8e3b2a';
    g.beginPath(); g.moveTo(bx - 100, by - 46); g.lineTo(bx, by - 78); g.lineTo(bx + 100, by - 46); g.fill();
    g.fillStyle = '#c96a50';
    g.fillRect(bx - 16, by - 110, 32, 64);
    g.fillStyle = '#fff6dc';
    g.beginPath(); g.arc(bx, by - 92, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f7e6b8';
    for (let i = -3; i <= 3; i++) if (i) g.fillRect(bx + i * 24 - 6, by - 36, 12, 16);
    g.strokeStyle = '#333'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(bx, by - 110); g.lineTo(bx, by - 140); g.stroke();
    // Trees
    for (let i = 0; i < 9; i++) {
      const x = rng() * cw;
      if (Math.abs(x - bx) < 110) continue; // keep the hall clear
      const y = ch * 0.36 - 4;
      g.fillStyle = '#3f7d3a';
      g.beginPath(); g.arc(x, y - 14, 16 + rng() * 10, 0, Math.PI * 2); g.fill();
    }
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
  } else {
    const sky = g.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#07060d');
    sky.addColorStop(0.5, '#2a0d10');
    sky.addColorStop(1, '#5a1608');
    g.fillStyle = sky;
    g.fillRect(0, 0, cw, ch);
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 70; i++) g.fillRect(rng() * cw, rng() * ch * 0.4, 1.4, 1.4);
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
export function drawBackdrop(ctx, theme, id, cw, ch, dpr, t, reduced) {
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
    const fx = landmarkX(id, cw, ch);
    const fy = ch * 0.36 - 140;
    ctx.fillStyle = '#00d2a0';
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.quadraticCurveTo(fx + 12, fy + 4 + Math.sin(tt * 4) * 3, fx + 26, fy + 2);
    ctx.lineTo(fx + 26, fy + 16);
    ctx.quadraticCurveTo(fx + 12, fy + 18 + Math.sin(tt * 4 + 1) * 3, fx, fy + 14);
    ctx.fill();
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
      const x = cx * (w / 2 + 34);
      const y = cy * (h / 2 + 30);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(x + 8, y + 22, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2f6fd6';
      ctx.fillRect(x - 13, y - 34, 26, 54);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 13, y - 14, 26, 8);
      ctx.fillStyle = '#d63031';
      ctx.beginPath(); ctx.ellipse(x, y - 34, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (id === 'rooftop') {
    // Air-conditioning units and a vent stack off the deck
    for (const [x, y] of [[-w / 2 - 70, -h * 0.25], [w / 2 + 70, h * 0.2], [-w / 2 - 60, h * 0.35]]) {
      ctx.fillStyle = '#4b5260';
      ctx.fillRect(x - 34, y - 26, 68, 52);
      ctx.strokeStyle = '#2d323b';
      ctx.lineWidth = 3;
      ctx.strokeRect(x - 34, y - 26, 68, 52);
      ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.stroke();
    }
  } else {
    // Academy banners on poles beside the arena
    for (const [cx, cy] of corners) {
      const x = cx * (w / 2 + 48);
      const y = cy * (h / 2 + 10) - 30;
      ctx.strokeStyle = '#111'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x, y + 60); ctx.lineTo(x, y - 60); ctx.stroke();
      ctx.fillStyle = '#1e2a6b';
      ctx.beginPath();
      const sway = Math.sin(tt * 2 + cx) * 4;
      ctx.moveTo(x, y - 56); ctx.lineTo(x + 36 * -cx, y - 56 + sway); ctx.lineTo(x + 36 * -cx, y + 4 + sway); ctx.lineTo(x + 18 * -cx, y - 8 + sway); ctx.lineTo(x, y + 4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd32a';
      ctx.beginPath(); ctx.arc(x + 18 * -cx, y - 32 + sway, 7, 0, Math.PI * 2); ctx.fill();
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

  // Platform lip (side face) so the drop is visible
  const lipD = 30;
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
    ctx.fillRect(-w / 2 + r, h / 2 + lipD - 8, w - 2 * r, 8);
  }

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
    const glow = 0.6 + 0.3 * Math.sin(tt * 3);
    ctx.strokeStyle = `rgba(255,110,30,${glow})`;
    ctx.lineWidth = 30;
    ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = theme.edge;
  ctx.lineWidth = px(3);
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.stroke();
  ctx.restore();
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
    // Academy crest ring and glowing seams in the basalt
    ctx.strokeStyle = 'rgba(255,211,42,0.35)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 130, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(255,100,30,${0.35 + 0.15 * Math.sin(t * 2.2)})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-w * 0.42, -h * 0.1); ctx.lineTo(-w * 0.3, -h * 0.02); ctx.lineTo(-w * 0.32, h * 0.12);
    ctx.moveTo(w * 0.36, -h * 0.32); ctx.lineTo(w * 0.28, -h * 0.2); ctx.lineTo(w * 0.33, -h * 0.08);
    ctx.moveTo(w * 0.05, h * 0.3); ctx.lineTo(w * 0.12, h * 0.4);
    ctx.stroke();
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
