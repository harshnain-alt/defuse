// Shared character art. The same drawing is used in fights, practice, briefing portraits,
// the landing page hero and the results screen, so a fighter always looks the same.
// Everything is drawn around the fighter's centre and scaled by its hitbox radius r,
// and the lead glove always points along the facing direction used by punches and throws.
import { BOT_TYPES, PLAYER } from './config';

const INK = '#14151c';

export const CHARACTERS = {
  // The teal recruit: split visor, short academy jacket, light gloves.
  recruit: { label: PLAYER.label, color: PLAYER.color, dark: '#08765c', glove: '#f2f5fa', cuff: '#08765c', rx: 0.9, ry: 0.98, stance: 0.4, gloveR: 0.33, art: 1.3 },
  // Rusty and Bolt: broad stance, square shoulder guard, oversized padded gloves.
  grunt: { label: BOT_TYPES.grunt.label, color: BOT_TYPES.grunt.color, dark: '#a35f05', glove: '#c8401a', cuff: '#fff3d6', rx: 1.24, ry: 0.9, stance: 0.62, gloveR: 0.42, leadK: 1.45, rearK: 0.8, art: 1.36 },
  // Pinky, Sparky and Fuse: narrow body, rounded bomb pack, long throwing arm, goggles.
  bomber: { label: BOT_TYPES.bomber.label, color: BOT_TYPES.bomber.color, dark: '#9c1f5f', glove: '#ffd6ea', cuff: '#9c1f5f', rx: 0.72, ry: 1.08, stance: 0.3, gloveR: 0.27, art: 1.32 },
  // Shadow and Ghost: slim and quick, mask and headband tails that stream behind.
  ninja: { label: BOT_TYPES.ninja.label, color: BOT_TYPES.ninja.color, dark: '#3b2f9e', glove: '#262634', cuff: '#3b2f9e', rx: 0.84, ry: 0.96, stance: 0.5, gloveR: 0.27, art: 1.3 },
  // Big Boom: heavy body, gold crest helmet, bandolier of three bombs, huge gloves.
  boss: { label: BOT_TYPES.boss.label, color: BOT_TYPES.boss.color, dark: '#7d1414', glove: '#3a3a44', cuff: '#ffd32a', rx: 1.1, ry: 1, stance: 0.56, gloveR: 0.43, art: 1.3 },
  dummy: { label: 'Dummy', color: '#e0b872' },
};

export const kindOf = (f) => (f.team === 'player' ? 'recruit' : f.type);
// How much bigger than its hitbox a fighter is drawn. The floor shadow keeps the true hitbox size,
// and the art is lifted so its feet stand on that shadow.
export const artScale = (kind) => CHARACTERS[kind]?.art || 1;

const norm = (x, y) => {
  const l = Math.hypot(x, y);
  return l > 1e-4 ? { x: x / l, y: y / l } : { x: 0, y: 1 };
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// p: { face, t, move, swing, windup, hold, throwK, hitK, recoil, frozen, shield, reduced, flail, marker }
export function drawCharacter(ctx, kind, r, p = {}) {
  if (kind === 'dummy') { drawDummy(ctx, r); return; }
  const c = CHARACTERS[kind] || CHARACTERS.recruit;
  const face = norm(p.face?.x ?? 0, p.face?.y ?? 1);
  const fx = face.x;
  const fy = face.y;
  const sx = -fy; // the fighter's right-hand side
  const sy = fx;
  const t = p.t || 0;
  const mv = p.move || { x: 0, y: 0 };
  const speed = clamp01(Math.hypot(mv.x, mv.y));
  const moving = speed > 0.15;
  const still = p.reduced;
  const bob = still ? 0 : Math.sin(t * (moving ? 14 : 3)) * r * (moving ? 0.05 : 0.03);
  const hk = clamp01(p.hitK || 0);
  const rec = p.recoil || { x: 0, y: 0 };
  const ox = mv.x * r * 0.12 + rec.x * r * 0.4 * hk;
  const oy = mv.y * r * 0.07 + rec.y * r * 0.4 * hk + bob;

  if (p.marker) drawMarker(ctx, r, t, still);

  // Feet: a broad grunt plants wide, a bomber stands narrow.
  // Before a punch the feet plant wider and the body sinks; after a hit one foot steps back to recover.
  // p.plant: a bot setting its feet after a reposition (Pinky's sidestep, plant and turn).
  const plant = Math.max(!p.hold && p.windup ? clamp01(p.windup) : 0, clamp01(p.plant || 0));
  const rk = clamp01(p.recoverK || 0);
  const stance = c.stance + 0.2 * plant;
  const step = moving && !still ? Math.sin(t * 14) * r * 0.22 : 0;
  ctx.fillStyle = '#23252e';
  ctx.beginPath();
  ctx.ellipse(-r * stance + ox * 0.3 + rec.x * r * 0.35 * rk, r * 0.82 + step + rec.y * r * 0.25 * rk, r * (0.3 + 0.05 * plant), r * 0.17, 0, 0, Math.PI * 2);
  ctx.ellipse(r * stance + ox * 0.3, r * 0.82 - step, r * (0.3 + 0.05 * plant), r * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  // Lead side: the side the punching glove is on (screen left or right).
  const leadSide = Math.abs(sx) > 0.3 ? Math.sign(sx) : 1;
  if (kind === 'grunt') {
    // Rusty's planted lead boot: bigger, with a steel toe cap.
    const bx = leadSide * r * stance + ox * 0.3;
    const by = r * 0.84 - leadSide * step;
    ctx.fillStyle = '#2b2d36';
    ctx.beginPath();
    ctx.ellipse(bx, by, r * (0.42 + 0.06 * plant), r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9aa6b2';
    ctx.beginPath();
    ctx.ellipse(bx + fx * r * 0.18, by + Math.max(0, fy) * r * 0.08, r * 0.2, r * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'recruit' && !still && Math.abs(p.lean || 0) > 0.35) {
    // Quick pivot on the lead foot: a small scuff arc round it while changing direction.
    const bx = leadSide * r * stance;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = r * 0.08;
    ctx.beginPath();
    ctx.ellipse(bx, r * 0.84, r * 0.42, r * 0.2, 0, Math.PI * (p.lean > 0 ? 0.1 : 0.9), Math.PI * (p.lean > 0 ? 0.8 : 1.6));
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(ox, oy + r * 0.08 * plant);
  // Lean into a change of direction; shoulders turn into a throw.
  // Pinky turns fully side-on to throw; Rusty dips the lead shoulder before he swings.
  const holdK = p.hold ? clamp01(p.windup || 0) : 0;
  const dip = kind === 'grunt' && !p.hold ? clamp01(p.windup || 0) : 0;
  const lean = (still ? 0 : clamp(p.lean || 0, -1, 1) * 0.16) - holdK * (kind === 'bomber' ? 0.42 : 0.22) * leadSide + dip * 0.3 * leadSide;
  if (dip) ctx.translate(leadSide * r * 0.12 * dip, r * 0.1 * dip);
  if (lean) ctx.rotate(lean);
  if (hk > 0) ctx.scale(1 + 0.14 * hk, 1 - 0.12 * hk);

  // Glove positions follow the facing direction.
  const G = gloves(c, r, fx, fy, sx, sy, p);
  const behind = (g) => g.y < -r * 0.25; // above the body centre = behind it in this 3/4 view

  const backFirst = fy > -0.25; // the back faces away from the camera, so back items go behind
  if (backFirst) drawBackItems(ctx, kind, c, r, fx, fy, sx, sy, t, mv, still);
  for (const g of G) if (behind(g)) drawGlove(ctx, c, r, g, kind);

  // Body (outline never thinner than ~1.6 screen pixels, so the silhouette survives a small phone)
  ctx.lineWidth = Math.max(1.5, r * 0.12, (p.px || 0) * 1.6);
  ctx.strokeStyle = INK;
  ctx.fillStyle = c.color;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * c.rx, r * c.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(r * 0.3, r * 0.45, r * 1.05, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.35, -r * 0.45, r * 0.42, r * 0.26, -0.5, 0, Math.PI * 2);
  ctx.fill();
  drawBodyDetails(ctx, kind, c, r, fx, fy, sx, sy, t);
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(0, 0, r * c.rx, r * c.ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  drawFace(ctx, kind, c, r, fx, fy, sx, sy, t, mv, still);
  if (kind === 'grunt') drawShoulderGuard(ctx, r, fx);
  if (!backFirst) drawBackItems(ctx, kind, c, r, fx, fy, sx, sy, t, mv, still);
  if (kind === 'bomber') drawThrowArm(ctx, c, r, G[1], sx, sy, fy);
  for (const g of G) if (!behind(g)) drawGlove(ctx, c, r, g, kind);

  // Hit flash
  if (hk > 0) {
    ctx.fillStyle = `rgba(255,255,255,${0.6 * hk})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * c.rx, r * c.ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (p.frozen) {
    ctx.fillStyle = 'rgba(168,230,255,0.6)';
    ctx.strokeStyle = '#e8fbff';
    ctx.lineWidth = r * 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (p.shield) {
    ctx.strokeStyle = '#74b9ff';
    ctx.lineWidth = r * 0.14;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.38, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function gloves(c, r, fx, fy, sx, sy, p) {
  const ext = p.swing >= 0 && p.swing !== undefined && p.swing !== null
    ? (p.swing < 0.35 ? p.swing / 0.35 : 1 - (p.swing - 0.35) / 0.65)
    : 0;
  const w = p.hold ? 0 : clamp01(p.windup || 0) * (1 - ext);
  // Lead glove (punching hand, right side).
  let lead = {
    x: fx * r * (0.92 + 0.8 * ext - 0.95 * w) + sx * r * (0.58 - 0.5 * ext + 0.25 * w),
    y: fy * r * (0.92 + 0.8 * ext - 0.95 * w) + sy * r * (0.58 - 0.5 * ext + 0.25 * w) - r * 0.32 * w,
    size: c.gloveR * (c.leadK || 1) * (1 + 0.15 * ext), glow: w > 0.55 && !p.hold ? w : 0, lead: true,
  };
  // Rear glove (throwing hand, left side).
  let rear = { x: fx * r * 0.9 - sx * r * 0.58, y: fy * r * 0.9 - sy * r * 0.58, size: c.gloveR * (c.rearK || 1), bomb: false };
  if (p.hold) {
    const hw = clamp01(p.windup || 0);
    const long = c.rx < 0.8 ? 1.5 : 1.15; // Pinky's long side-on reach-back
    rear = {
      x: fx * r * (0.6 - long * hw) - sx * r * (0.7 + 0.15 * hw),
      y: fy * r * (0.6 - long * hw) - sy * r * (0.7 + 0.15 * hw) - r * 0.55 * hw,
      size: c.gloveR, bomb: true, glow: hw > 0.55 ? hw : 0,
    };
  }
  if (p.throwK >= 0 && p.throwK !== undefined && p.throwK !== null && p.throwK < 1) {
    // Follow-through: at the moment of release the hand is where the bomb spawns.
    const k = p.throwK;
    const reach = 1.25 - 0.4 * k;
    rear = { x: fx * r * reach - sx * r * 0.25, y: fy * r * reach - sy * r * 0.25, size: c.gloveR * 1.1, bomb: false };
  }
  if (p.flail) {
    lead = { x: sx * r * 0.95, y: sy * r * 0.95 - r * 0.95, size: c.gloveR };
    rear = { x: -sx * r * 0.95, y: -sy * r * 0.95 - r * 0.95, size: c.gloveR };
  }
  return [lead, rear];
}

function drawGlove(ctx, c, r, g, kind) {
  const gr = r * g.size;
  if (g.glow) {
    ctx.strokeStyle = `rgba(255,220,90,${0.9 * g.glow})`;
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.arc(g.x, g.y, gr * 1.55, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1.2, r * 0.1);
  ctx.strokeStyle = INK;
  ctx.fillStyle = c.glove;
  ctx.beginPath();
  if (kind === 'grunt' || kind === 'boss') {
    // Padded boxing glove: chunky rounded square with a cuff.
    roundRect(ctx, g.x - gr, g.y - gr, gr * 2, gr * 2, gr * 0.7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(g.x - gr * 0.85, g.y - gr * 0.2, gr * 0.38, 0, Math.PI * 2); // thumb
  } else {
    ctx.arc(g.x, g.y, gr, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = c.cuff;
  ctx.fillRect(g.x - gr * 0.7, g.y + gr * 0.45, gr * 1.4, gr * 0.42);
  if (kind === 'grunt' && g.lead) {
    // Rusty's rebuilt punching glove: a riveted steel plate stitched over the padding.
    ctx.fillStyle = '#8d99a6';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1, r * 0.06);
    roundRect(ctx, g.x - gr * 0.55, g.y - gr * 0.75, gr * 1.1, gr * 0.75, gr * 0.15);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    for (const bx of [-0.32, 0.32]) { ctx.beginPath(); ctx.arc(g.x + gr * bx, g.y - gr * 0.38, gr * 0.1, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = Math.max(0.8, r * 0.035);
    ctx.setLineDash([gr * 0.12, gr * 0.1]);
    ctx.beginPath(); ctx.moveTo(g.x - gr * 0.62, g.y + gr * 0.08); ctx.lineTo(g.x + gr * 0.62, g.y + gr * 0.08); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (g.bomb) drawHeldBomb(ctx, g.x, g.y - gr * 0.9, r * 0.32);
}

function drawHeldBomb(ctx, x, y, br) {
  ctx.fillStyle = '#1c1c22';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = br * 0.25;
  ctx.beginPath();
  ctx.arc(x, y, br, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(x + br * 0.55, y - br * 1.05, br * 0.38, 0, Math.PI * 2);
  ctx.fill();
}

function drawThrowArm(ctx, c, r, rear, sx, sy, fy) {
  // Pinky's long throwing arm: a visible limb from the left shoulder to the throwing hand.
  const shx = -sx * r * 0.62;
  const shy = -sy * r * 0.62 - r * 0.15;
  ctx.strokeStyle = INK;
  ctx.lineWidth = r * 0.36;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shx, shy);
  ctx.lineTo(rear.x, rear.y);
  ctx.stroke();
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = r * 0.22;
  ctx.beginPath();
  ctx.moveTo(shx, shy);
  ctx.lineTo(rear.x, rear.y);
  ctx.stroke();
  // Asymmetric throwing sleeve: white bands on the throwing arm only.
  ctx.strokeStyle = '#fff4fa';
  ctx.setLineDash([r * 0.12, r * 0.16]);
  ctx.beginPath();
  ctx.moveTo(shx, shy);
  ctx.lineTo(rear.x, rear.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = 'butt';
}

function drawBodyDetails(ctx, kind, c, r, fx, fy, sx, sy, t) {
  if (kind === 'recruit') {
    // Cropped academy jacket: a dark band that stops above the belt, lighter collar, gold badge.
    ctx.fillStyle = c.dark;
    ctx.fillRect(-r * 1.2, r * 0.18, r * 2.4, r * 0.4);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-r * 1.2, r * 0.56, r * 2.4, r * 0.05); // jacket hem
    ctx.fillStyle = '#5ff2cf';
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, r * 0.18);
    ctx.lineTo(0, r * 0.52);
    ctx.lineTo(r * 0.42, r * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(-r * 1.2, r * 0.7, r * 2.4, r * 0.1); // belt line
    if (fy > -0.4) {
      ctx.fillStyle = '#ffd32a';
      ctx.beginPath();
      ctx.arc(r * 0.45 + fx * r * 0.15, r * 0.42, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'grunt') {
    // Heavy upper body: scuffed enamel chest plate over a dark lower half.
    ctx.fillStyle = c.dark;
    ctx.fillRect(-r * 1.3, r * 0.45, r * 2.6, r * 0.9);
    ctx.fillStyle = 'rgba(255,240,200,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.2, r * 0.8, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,0,0.55)';
    ctx.lineWidth = r * 0.05;
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.35); ctx.lineTo(-r * 0.2, -r * 0.1); ctx.moveTo(r * 0.3, -r * 0.45); ctx.lineTo(r * 0.45, -r * 0.2); ctx.stroke(); // scuffs
  } else if (kind === 'bomber') {
    // Pack straps across the chest.
    ctx.strokeStyle = '#5c0f39';
    ctx.lineWidth = r * 0.14;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.7);
    ctx.lineTo(-r * 0.35, r * 0.9);
    ctx.moveTo(r * 0.55, -r * 0.7);
    ctx.lineTo(r * 0.35, r * 0.9);
    ctx.stroke();
  } else if (kind === 'ninja') {
    ctx.fillStyle = c.dark;
    ctx.fillRect(-r * 1.2, r * 0.35, r * 2.4, r * 0.12); // sash
  } else if (kind === 'boss') {
    // Bandolier with three bombs (he throws three at once).
    ctx.strokeStyle = '#5b3a1a';
    ctx.lineWidth = r * 0.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, -r * 0.5);
    ctx.lineTo(r * 0.8, r * 0.75);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const k = 0.25 + i * 0.25;
      const bx = -r * 0.9 + (r * 1.7) * k;
      const by = -r * 0.5 + (r * 1.25) * k;
      ctx.fillStyle = '#1c1c22';
      ctx.beginPath();
      ctx.arc(bx, by, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFace(ctx, kind, c, r, fx, fy, sx, sy, t, mv, still) {
  const awayK = fy < -0.55; // facing away: we see the back of the head
  const cx = fx * r * 0.36;
  const cy = fy * r * 0.28 - r * 0.22;
  if (kind === 'recruit') {
    if (awayK) {
      ctx.fillStyle = '#0d5e4b';
      roundRect(ctx, -r * 0.6, -r * 0.75, r * 1.2, r * 0.3, r * 0.15);
      ctx.fill();
      return;
    }
    // Split visor: two dark lenses with a centre split and cyan glints.
    const w = r * (1.25 - Math.abs(fx) * 0.3);
    const h = r * 0.42;
    ctx.fillStyle = '#13233d';
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.08;
    roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h * 0.45);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = c.color;
    ctx.lineWidth = r * 0.09;
    ctx.beginPath();
    ctx.moveTo(cx, cy - h / 2);
    ctx.lineTo(cx, cy + h / 2);
    ctx.stroke();
    ctx.fillStyle = '#7ff7ff';
    ctx.fillRect(cx - w * 0.36 + fx * r * 0.06, cy - h * 0.22, w * 0.14, h * 0.28);
    ctx.fillRect(cx + w * 0.14 + fx * r * 0.06, cy - h * 0.22, w * 0.14, h * 0.28);
    return;
  }
  if (awayK) return;
  if (kind === 'ninja') {
    ctx.fillStyle = '#111';
    ctx.fillRect(-r * c.rx * 0.95, cy - r * 0.42, r * c.rx * 1.9, r * 0.2); // headband
    ctx.fillStyle = '#211a52';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.28, r * 0.62, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'bomber') {
    // Goggles strap
    ctx.fillStyle = '#3a0d26';
    ctx.fillRect(-r * c.rx, cy - r * 0.09, r * c.rx * 2, r * 0.18);
  }
  for (const side of [-1, 1]) {
    const ex = cx + sx * side * r * 0.3;
    const ey = cy + sy * side * r * 0.3 * 0.4;
    const er = kind === 'bomber' ? r * 0.24 : kind === 'ninja' ? r * 0.16 : r * 0.21;
    ctx.fillStyle = kind === 'bomber' ? '#ffe3f1' : '#fff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.06;
    ctx.beginPath();
    if (kind === 'ninja') ctx.ellipse(ex, ey, er * 1.4, er * 0.6, 0, 0, Math.PI * 2);
    else ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    if (kind === 'bomber') ctx.stroke();
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(ex + fx * er * 0.35, ey + fy * er * 0.35, er * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'grunt' || kind === 'boss') {
    // Angry brows
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * (kind === 'boss' ? 0.13 : 0.1);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.5, cy - r * 0.32);
    ctx.lineTo(cx - r * 0.12, cy - r * 0.2);
    ctx.moveTo(cx + r * 0.5, cy - r * 0.32);
    ctx.lineTo(cx + r * 0.12, cy - r * 0.2);
    ctx.stroke();
  }
  if (kind === 'boss') {
    // Gold crest helmet
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.78);
    ctx.lineTo(-r * 0.4, -r * 1.25);
    ctx.lineTo(-r * 0.15, -r * 0.88);
    ctx.lineTo(0, -r * 1.38);
    ctx.lineTo(r * 0.15, -r * 0.88);
    ctx.lineTo(r * 0.4, -r * 1.25);
    ctx.lineTo(r * 0.6, -r * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

// Rusty's square shoulder guard sits on the rear shoulder (the side away from where he faces).
function drawShoulderGuard(ctx, r, fx) {
  const side = fx > 0.15 ? -1 : 1;
  const gx = side * r * 0.9;
  const gy = -r * 0.42;
  ctx.fillStyle = '#b9770e';
  ctx.strokeStyle = INK;
  ctx.lineWidth = r * 0.1;
  ctx.beginPath();
  ctx.rect(gx - r * 0.4, gy - r * 0.34, r * 0.8, r * 0.68);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffe1a6';
  ctx.beginPath();
  ctx.arc(gx - r * 0.2, gy - r * 0.12, r * 0.08, 0, Math.PI * 2);
  ctx.arc(gx + r * 0.2, gy - r * 0.12, r * 0.08, 0, Math.PI * 2);
  ctx.fill();
}

function drawBackItems(ctx, kind, c, r, fx, fy, sx, sy, t, mv, still) {
  if (kind === 'bomber') {
    // Tall equipment pack riding high on the back, with a lit fuse above it.
    const px = -fx * r * 0.62;
    const py = -fy * r * 0.5 - r * 0.62;
    ctx.fillStyle = '#7a1449';
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.1;
    ctx.beginPath();
    roundRect(ctx, px - r * 0.48, py - r * 0.62, r * 0.96, r * 1.2, r * 0.32);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd6ea';
    ctx.fillRect(px - r * 0.48, py - r * 0.05, r * 0.96, r * 0.12); // pack strap
    ctx.fillStyle = '#2a2a30';
    ctx.beginPath();
    ctx.arc(px - r * 0.18, py - r * 0.18, r * 0.2, 0, Math.PI * 2);
    ctx.arc(px + r * 0.2, py - r * 0.05, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = still || Math.sin(t * 20) > 0 ? '#ffd166' : '#ff6b35';
    ctx.beginPath();
    ctx.arc(px + r * 0.15, py - r * 0.82, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'ninja') {
    // Headband tails stream away from the direction of travel.
    const d = Math.hypot(mv.x, mv.y) > 0.15 ? norm(-mv.x, -mv.y) : norm(-fx, -fy * 0.5 + 0.4);
    const hx = -fx * r * 0.5;
    const hy = -r * 0.62;
    ctx.strokeStyle = '#111';
    ctx.lineWidth = r * 0.14;
    ctx.lineCap = 'round';
    for (const off of [-0.18, 0.18]) {
      const w = still ? 0 : Math.sin(t * 12 + off * 10) * r * 0.15;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.quadraticCurveTo(hx + d.x * r * 0.6 - d.y * w, hy + d.y * r * 0.6 + d.x * w + off * r, hx + d.x * r * 1.2, hy + d.y * r * 1.2 + off * r * 1.6);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#111';
    ctx.fillRect(-r * c.rx, -r * 0.62, r * c.rx * 2, r * 0.2);
  }
}

// Player marker: a ring under the feet (the arrow above the head is drawn with the name label).
function drawMarker(ctx, r, t, still) {
  const k = still ? 1 : 1 + Math.sin(t * 4) * 0.06;
  ctx.strokeStyle = '#55efc4';
  ctx.lineWidth = r * 0.16;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.86, r * 1.25 * k, r * 0.5 * k, 0, 0, Math.PI * 2);
  ctx.stroke();
}

// Down-pointing arrow above the player's head, drawn at a fixed screen size.
export function drawPlayerArrow(ctx, x, y, size) {
  ctx.fillStyle = '#55efc4';
  ctx.strokeStyle = INK;
  ctx.lineWidth = size * 0.18;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.6, y - size);
  ctx.lineTo(x + size * 0.6, y - size);
  ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function drawDummy(ctx, r) {
  ctx.fillStyle = '#6b4f1d';
  ctx.fillRect(-r * 0.15, 0, r * 0.3, r * 1.1);
  ctx.beginPath();
  ctx.ellipse(0, r * 1.1, r * 0.6, r * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4a3410';
  ctx.lineWidth = 3;
  for (const [rr, col] of [[1, '#e0b872'], [0.66, '#d63031'], [0.42, '#f5e6c4'], [0.2, '#d63031']]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, r * rr, 0, Math.PI * 2);
    ctx.fill();
    if (rr === 1) ctx.stroke();
  }
}

function roundRect(ctx, x, y, w, h, rr) {
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// A portrait for menus: the same art, larger, on a soft badge.
export function drawPortrait(canvas, kind, { pose = 'idle', t = 0, face = { x: 0.35, y: 1 }, reduced = true } = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const c = CHARACTERS[kind];
  const g = ctx.createRadialGradient(w / 2, h * 0.45, 2, w / 2, h / 2, w * 0.6);
  g.addColorStop(0, `${c.color}66`);
  g.addColorStop(1, `${c.color}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const r = Math.min(w, h) * (kind === 'boss' ? 0.27 : 0.24);
  ctx.save();
  ctx.translate(w / 2, h * 0.46);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(r * 0.1, r * 0.95, r * 0.95, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  drawCharacter(ctx, kind, r, {
    face, t, reduced,
    windup: pose === 'windup' ? 1 : pose === 'victory' ? 0.6 : 0,
    hold: pose === 'windup' && (kind === 'bomber' || kind === 'boss'),
    flail: pose === 'victory',
    hitK: pose === 'defeat' ? 0.5 : 0,
    recoil: { x: 0, y: 1 },
  });
  ctx.restore();
}
