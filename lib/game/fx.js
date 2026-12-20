// Combat feedback drawing: the rhythm of a miss, a landed punch and a ring-out.
// Everything here is cosmetic and local to where it happened; gameplay never waits for it.
// px = world units per screen pixel, so marks keep a readable screen size at any zoom.

import { upright, TILT } from './view';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const IMPACT_LIFE = 0.24;
export const KNOCK_LIFE = 0.38;
export const EXIT_LIFE = 1.7;
export const FLIP_TIME = 0.32;

// A landed punch: white contact flash at the glove plus three short streaks along the knockback.
export function drawImpactMark(ctx, im, px) {
  const k = clamp01(im.t / IMPACT_LIFE);
  const d = im.dir;
  const n = { x: -d.y, y: d.x };
  ctx.save();
  ctx.globalAlpha = 1 - k;
  const R = (im.big ? 16 : 12) * (1 - 0.5 * k);
  ctx.fillStyle = '#fffbe0';
  ctx.strokeStyle = '#ff9f1a';
  ctx.lineWidth = Math.max(2, 1.5 * px);
  ctx.beginPath();
  // A flattened diamond pointing along the hit: reads as a directional "pow", not a star.
  ctx.moveTo(im.x + d.x * R * 1.6, im.y + d.y * R * 1.6);
  ctx.lineTo(im.x + n.x * R * 0.7, im.y + n.y * R * 0.7);
  ctx.lineTo(im.x - d.x * R * 0.6, im.y - d.y * R * 0.6);
  ctx.lineTo(im.x - n.x * R * 0.7, im.y - n.y * R * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2.5, 2 * px);
  for (const o of [-1, 0, 1]) {
    const s0 = 14 + 26 * k;
    const s1 = s0 + 18 - 8 * Math.abs(o);
    const ox = n.x * o * 9;
    const oy = n.y * o * 9;
    ctx.beginPath();
    ctx.moveTo(im.x + d.x * s0 + ox, im.y + d.y * s0 + oy);
    ctx.lineTo(im.x + d.x * s1 + ox, im.y + d.y * s1 + oy);
    ctx.stroke();
  }
  ctx.restore();
}

// Knockback direction: chevrons racing ahead of the fighter that was hit, the way it is sliding.
export function drawKnockChevrons(ctx, f, kn, px) {
  const k = clamp01(kn.t / KNOCK_LIFE);
  const d = kn.dir;
  const n = { x: -d.y, y: d.x };
  ctx.save();
  ctx.strokeStyle = kn.color;
  ctx.lineWidth = Math.max(3, 2.4 * px);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const a = clamp01(1 - k * 1.2 - i * 0.15);
    if (a <= 0) continue;
    ctx.globalAlpha = a;
    const dd = f.r * 1.6 + i * 15 + 20 * k;
    const cx = f.x + d.x * dd;
    const cy = f.y + d.y * dd;
    const w = 9;
    ctx.beginPath();
    ctx.moveTo(cx - d.x * w + n.x * w, cy - d.y * w + n.y * w);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx - d.x * w - n.x * w, cy - d.y * w - n.y * w);
    ctx.stroke();
  }
  ctx.restore();
}

// A missed punch: a puff of air at the end of the reach.
export function drawMissPuff(ctx, sw, px) {
  const f = sw.f;
  const k = clamp01(sw.t / 0.18);
  const x = f.x + f.face.x * (f.r + 34);
  const y = f.y + f.face.y * (f.r + 34);
  ctx.save();
  ctx.globalAlpha = 0.55 * (1 - k);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(2, 1.6 * px);
  for (const o of [-0.5, 0.5]) {
    ctx.beginPath();
    ctx.arc(x + f.face.y * o * 10, y - f.face.x * o * 10, 4 + 10 * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// Confirmed ring-out at the lip: a local burst, an arrow pointing the way they went, and who did it.
// part: 'floor' (burst and arrow only) or 'text' (callout only; anchor(x, y) places it), for the 3D view.
export function drawExit(ctx, ex, px, { hideNames = false, reduced = false, avoid = null, part = null, anchor = null } = {}) {
  const k = clamp01(ex.t / EXIT_LIFE);
  const d = ex.dir;
  const fade = k < 0.8 ? 1 : 1 - (k - 0.8) / 0.2;
  const ix = ex.x - d.x * 40;
  const iy = ex.y - d.y * 40;
  const col = ex.player ? '#ff5d5d' : ex.color || '#ffe066';
  ctx.save();
  if (part !== 'text') drawExitFloor(ctx, ex, px, reduced, d, fade, ix, iy, col);
  if (part === 'floor') { ctx.restore(); return; }
  ctx.globalAlpha = fade;
  const main = ex.player ? 'YOU FELL' : hideNames ? 'RING OUT' : `${ex.name.toUpperCase()} OUT`;
  // With names hidden the credit is a dot in the striker's colour, so "who did it" still reads.
  const sub = ex.player ? (ex.byName ? (hideNames ? 'knocked off by' : `knocked off by ${ex.byName}`) : 'walked off') : ex.byName ? (hideNames ? 'by' : `by ${ex.byName}`) : 'walked off';
  // Keep the text on the floor side of the arrow, never over the drop, and lift it clear of the
  // player if they are standing at the lip, so the callout never hides the fighter you control.
  const tx = ix - d.x * 62 - (Math.abs(d.x) > 0.6 ? d.x * 20 : 0);
  let ty = iy - d.y * 44 + (Math.abs(d.x) > 0.6 ? 4 : 0);
  if (avoid) {
    // Compare on screen (the floor is foreshortened): the callout spans about 24 units above and 16 below
    // its floor point; the player and their name tag stand about 105 units tall above their feet.
    const feet = (avoid.y + avoid.r * 0.9) * TILT;
    const cy = ty * TILT;
    if (Math.abs(avoid.x - tx) < 90 && cy - 24 < feet && cy + 16 > feet - 105) ty = (feet - 128) / TILT;
  }
  if (anchor) anchor(tx, ty);
  upright(ctx, tx, ty, () => callout(ctx, ex, px, main, sub, tx, ty, col, hideNames));
  ctx.restore();
}

function drawExitFloor(ctx, ex, px, reduced, d, fade, ix, iy, col) {
  // Burst: expanding ring and rays fanning outward from the exit point (first 0.45 s).
  const bk = clamp01(ex.t / 0.45);
  if (bk < 1) {
    ctx.globalAlpha = 1 - bk;
    ctx.strokeStyle = ex.player ? '#ff5d5d' : '#ffe066';
    ctx.lineWidth = Math.max(4, 3 * px) * (1 - bk);
    ctx.beginPath();
    ctx.arc(ex.x, ex.y, 18 + (reduced ? 30 : 70) * bk, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(3, 2.5 * px);
    const base = Math.atan2(d.y, d.x);
    for (let i = -2; i <= 2; i++) {
      const a = base + i * 0.32;
      const r0 = 20 + 40 * bk;
      const r1 = r0 + 34 * (1 - bk);
      ctx.beginPath();
      ctx.moveTo(ex.x + Math.cos(a) * r0, ex.y + Math.sin(a) * r0);
      ctx.lineTo(ex.x + Math.cos(a) * r1, ex.y + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  // Arrow on the floor just inside the lip, pointing toward the drop.
  ctx.globalAlpha = fade;
  ctx.fillStyle = col;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = Math.max(2, 1.5 * px);
  const n = { x: -d.y, y: d.x };
  const L = 34; // arrow head length; the shaft runs back toward the text
  ctx.beginPath();
  ctx.moveTo(ix + d.x * L, iy + d.y * L);
  ctx.lineTo(ix + n.x * 18, iy + n.y * 18);
  ctx.lineTo(ix + n.x * 7, iy + n.y * 7);
  ctx.lineTo(ix + n.x * 7 - d.x * 22, iy + n.y * 7 - d.y * 22);
  ctx.lineTo(ix - n.x * 7 - d.x * 22, iy - n.y * 7 - d.y * 22);
  ctx.lineTo(ix - n.x * 7, iy - n.y * 7);
  ctx.lineTo(ix - n.x * 18, iy - n.y * 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// The callout text, drawn upright (not foreshortened) on its floor spot.
function callout(ctx, ex, px, main, sub, tx, ty, col, hideNames) {
  ctx.textAlign = 'center';
  ctx.font = `900 ${13 * px}px system-ui, sans-serif`;
  ctx.lineWidth = 3.5 * px;
  ctx.strokeStyle = '#111';
  ctx.strokeText(main, tx, ty);
  ctx.fillStyle = col;
  ctx.fillText(main, tx, ty);
  if (sub) {
    ctx.font = `800 ${9.5 * px}px system-ui, sans-serif`;
    ctx.lineWidth = 3 * px;
    const dot = hideNames && ex.byName && ex.byColor;
    const sx = dot ? tx - 6 * px : tx;
    ctx.strokeText(sub, sx, ty + 12 * px);
    ctx.fillStyle = '#fff';
    ctx.fillText(sub, sx, ty + 12 * px);
    if (dot) {
      const w = ctx.measureText(sub).width;
      ctx.fillStyle = ex.byColor;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath(); ctx.arc(sx + w / 2 + 8 * px, ty + 9 * px, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
}

// Where the player comes back: a pulsing ring and a dashed line from where they went out.
export function drawRespawnCue(ctx, from, at, k, t, px) {
  ctx.save();
  ctx.strokeStyle = '#55efc4';
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = Math.max(2, 2 * px);
  if (from) {
    ctx.setLineDash([6 * px, 6 * px]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const pulse = 1 + 0.12 * Math.sin(t * 10);
  ctx.lineWidth = Math.max(3, 2.5 * px);
  ctx.beginPath();
  ctx.ellipse(at.x, at.y + 18, 30 * pulse, 13 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  upright(ctx, at.x, at.y, () => {
    ctx.textAlign = 'center';
    ctx.font = `900 ${10 * px}px system-ui, sans-serif`;
    ctx.lineWidth = 3 * px;
    ctx.strokeStyle = '#111';
    const label = `BACK IN ${Math.max(0, k).toFixed(1)}`;
    ctx.strokeText(label, at.x, at.y - 22);
    ctx.fillStyle = '#55efc4';
    ctx.fillText(label, at.x, at.y - 22);
  });
  ctx.restore();
}

// Mechanical scoreboard: two flip digits for opponents put out. Drawn in screen space (u = HUD unit).
export function drawFlipBoard(ctx, x, y, u, board, reduced) {
  const w = 17 * u;
  const h = 24 * u;
  const gap = 3 * u;
  ctx.save();
  ctx.fillStyle = '#20232c';
  ctx.strokeStyle = '#0b0c10';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - 2 * w - gap - 8 * u, y - 4 * u, 2 * w + gap + 12 * u, h + 18 * u, 5 * u);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.font = `900 ${8 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('OUT', x - w - gap / 2 - 2 * u, y + h + 11 * u);
  const k = reduced ? 1 : clamp01(board.t / FLIP_TIME);
  const now = String(board.n).padStart(2, '0');
  const was = String(board.prev).padStart(2, '0');
  for (let i = 0; i < 2; i++) {
    const cx = x - 2 * u - (1 - i) * (w + gap) - w / 2;
    const changed = now[i] !== was[i];
    const top = changed && k < 0.5 ? was[i] : now[i];
    const bottom = changed && k < 1 ? was[i] : now[i];
    digitCard(ctx, cx, y, w, h, u, top, bottom);
    if (changed && k < 1) {
      // The flap: the old top half folding down (k < 0.5), then the new bottom half landing.
      const half = k < 0.5 ? 1 - k * 2 : (k - 0.5) * 2;
      ctx.save();
      ctx.beginPath();
      if (k < 0.5) ctx.rect(cx - w / 2, y + h / 2 - (h / 2) * half, w, (h / 2) * half);
      else ctx.rect(cx - w / 2, y + h / 2, w, (h / 2) * half);
      ctx.clip();
      digitCard(ctx, cx, y, w, h, u, k < 0.5 ? was[i] : now[i], k < 0.5 ? was[i] : now[i]);
      ctx.restore();
    }
  }
  ctx.restore();
}

function digitCard(ctx, cx, y, w, h, u, top, bottom) {
  ctx.fillStyle = '#f4efe1';
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y, w, h, 2.5 * u);
  ctx.fill();
  ctx.font = `900 ${19 * u}px ui-monospace, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#16181f';
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - w / 2, y, w, h / 2);
  ctx.clip();
  ctx.fillText(top, cx, y + h / 2 + u);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - w / 2, y + h / 2, w, h / 2);
  ctx.clip();
  ctx.fillText(bottom, cx, y + h / 2 + u);
  ctx.restore();
  ctx.fillStyle = '#16181f';
  ctx.fillRect(cx - w / 2, y + h / 2 - 0.6 * u, w, 1.2 * u); // the hinge
  ctx.textBaseline = 'alphabetic';
}
