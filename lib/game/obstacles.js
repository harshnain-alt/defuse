// Tactical geography: one layout per arena. The same rectangles are used for drawing,
// collision, line of sight, blast cover and bot navigation, so what you see is what blocks.
//
// Rules (one rule for every object, based on its height in arena units):
//  - Walking: every solid object stops fighters. There is no jump or vault in this game, so you go around.
//  - Thrown bombs: a bomb bounces off an object while the bomb is lower than the object's top.
//    Tall blockers stop every throw; a low hurdle or railing only catches bombs near the ground
//    (right after a throw, or just before landing and while sliding).
//  - Punches: need a clear line between the two fighters.
//  - Blasts: objects marked `cover` stop blast damage behind them. Railings do not.
//  - Stairs and walkways are floor: they mark a route and have no elevation advantage.
import { TILT, RISE } from './view';

// Fighter footprints never overlap these, and bots path around them.
const LAYOUTS = {
  yard: {
    feature: {
      title: 'Padded hurdle',
      rule: 'No jumping: walk around either end. Bombs bounce off it near the ground, and it soaks blasts.',
    },
    respawn: { x: 0, y: 0 },
    obstacles: [
      { id: 'hurdle', label: 'the hurdle', kind: 'hurdle', x: 0, y: 64, w: 340, h: 26, height: 34, cover: true },
    ],
    zones: [],
  },
  rooftop: {
    feature: {
      title: 'Catwalk stairs',
      rule: 'Steel blockers stop throws and blasts. The railed catwalk on the left is a longer, edge-safe way round.',
    },
    respawn: { x: 0, y: 150 },
    obstacles: [
      { id: 'vent', label: 'the vent block', kind: 'block', x: 0, y: 0, w: 140, h: 64, height: 90, cover: true },
      { id: 'unitW', label: 'the stairwell', kind: 'stairwell', x: -205, y: 100, w: 64, h: 60, height: 80, cover: true },
      { id: 'unitE', label: 'the east unit', kind: 'block', x: 215, y: -30, w: 64, h: 60, height: 80, cover: true },
      { id: 'railIn', label: 'the catwalk railing', kind: 'rail', x: -300, y: 0, w: 10, h: 300, height: 28, cover: false },
      { id: 'railOut', label: 'the outer railing', kind: 'rail', x: -410, y: 0, w: 10, h: 300, height: 28, cover: false },
    ],
    zones: [
      { kind: 'stairs', x: -355, y: 118, w: 100, h: 64, up: -1 }, // entrance at the bottom, climbing upward
      { kind: 'walkway', x: -355, y: 0, w: 100, h: 172 },
      { kind: 'stairs', x: -355, y: -118, w: 100, h: 64, up: 1 }, // exit at the top
    ],
  },
  volcano: {
    feature: {
      title: 'Shortcut or covered flank',
      rule: 'The middle lane is the fast, exposed way through. The walled flank on the right is longer but blocks throws and blasts.',
    },
    respawn: { x: 0, y: 0 },
    obstacles: [
      { id: 'rockW', label: 'the west rock', kind: 'block', x: -165, y: 0, w: 130, h: 80, height: 90, cover: true },
      { id: 'rockE', label: 'the east rock', kind: 'block', x: 165, y: 0, w: 130, h: 80, height: 90, cover: true },
      { id: 'flankWall', label: 'the flank wall', kind: 'wall', x: 315, y: 0, w: 12, h: 300, height: 90, cover: true },
      { id: 'flankRail', label: 'the flank railing', kind: 'rail', x: 430, y: 0, w: 8, h: 300, height: 28, cover: false },
    ],
    zones: [
      { kind: 'stairs', x: 373, y: 120, w: 104, h: 60, up: -1 },
      { kind: 'walkway', x: 373, y: 0, w: 104, h: 180 },
      { kind: 'stairs', x: 373, y: -120, w: 104, h: 60, up: 1 },
      { kind: 'lane', x: 0, y: 0, w: 200, h: 80 },
    ],
  },
};

const NODE_GAP = 40; // nav corner distance from an object: bigger than the boss's radius
const PATH_R = 22; // clearance used for nav-graph edges

// k scales the layout with the arena (positions and footprints; an object's height stays the same).
export function arenaLayout(level, { practice = false, k = 1 } = {}) {
  const L = LAYOUTS[level.theme] || LAYOUTS.yard;
  const sc = (o) => ({ ...o, x: o.x * k, y: o.y * k, w: o.w * k, h: o.h * k });
  // The first tutorial keeps the open yard; obstacles appear from the first real fight.
  const obstacles = practice ? [] : L.obstacles.map(sc);
  const zones = practice ? [] : L.zones.map(sc);
  const respawn = practice ? { x: 0, y: 0 } : { x: L.respawn.x * k, y: L.respawn.y * k };
  return { feature: practice ? null : L.feature, respawn, obstacles, zones };
}

// ---------- geometry ----------
const box = (o, pad = 0) => ({ x0: o.x - o.w / 2 - pad, x1: o.x + o.w / 2 + pad, y0: o.y - o.h / 2 - pad, y1: o.y + o.h / 2 + pad });

export function insideAny(x, y, obstacles, pad = 0) {
  for (const o of obstacles) {
    const b = box(o, pad);
    if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return o;
  }
  return null;
}

// Circle against rectangle: how far and which way to push the circle out (null when apart).
export function pushOut(x, y, r, o) {
  const b = box(o);
  const cx = Math.max(b.x0, Math.min(x, b.x1));
  const cy = Math.max(b.y0, Math.min(y, b.y1));
  const dx = x - cx;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, ny: dy / d, pen: r - d };
  }
  // Centre inside the box: leave by the nearest side.
  const opts = [
    { nx: -1, ny: 0, pen: x - b.x0 + r }, { nx: 1, ny: 0, pen: b.x1 - x + r },
    { nx: 0, ny: -1, pen: y - b.y0 + r }, { nx: 0, ny: 1, pen: b.y1 - y + r },
  ];
  return opts.sort((a, c) => a.pen - c.pen)[0];
}

// Does the segment a→b cross the rectangle (grown by pad)? Slab test.
export function segHits(ax, ay, bx, by, o, pad = 0) {
  const b = box(o, pad);
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [[-dx, ax - b.x0], [dx, b.x1 - ax], [-dy, ay - b.y0], [dy, b.y1 - ay]]) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return t0 <= t1;
}

export function firstBlocker(a, b, obstacles, { pad = 0, only } = {}) {
  for (const o of obstacles) {
    if (only && !only(o)) continue;
    if (segHits(a.x, a.y, b.x, b.y, o, pad)) return o;
  }
  return null;
}

// ---------- navigation ----------
// A small visibility graph: four corners around every object. Bots walk straight when the way is clear
// and otherwise take the shortest chain of corners. The graph is built from the same rectangles as collision.
export function buildNav(obstacles, onPlat) {
  const nodes = [];
  for (const o of obstacles) {
    const b = box(o, NODE_GAP);
    for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
      if (!onPlat(x, y, 30) || insideAny(x, y, obstacles, NODE_GAP - 8)) continue;
      nodes.push({ x, y, of: o.id });
    }
  }
  const edges = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (clearPath(nodes[i], nodes[j], obstacles, PATH_R)) {
        const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        edges[i].push([j, d]);
        edges[j].push([i, d]);
      }
    }
  }
  return { nodes, edges, obstacles };
}

export function clearPath(a, b, obstacles, r = PATH_R) {
  return !firstBlocker(a, b, obstacles, { pad: r - 2 });
}

// Shortest route from a to b as a list of points (the last point is b). `avoid` lets a bot
// pass a node set it does not want (for example, to take the other end of a blocker). null = unreachable.
export function findPath(nav, a, b, { r = PATH_R, avoidNodes = null } = {}) {
  if (!nav || !nav.obstacles.length || clearPath(a, b, nav.obstacles, r)) return [{ x: b.x, y: b.y }];
  const n = nav.nodes.length;
  const S = n;
  const G = n + 1;
  const dist = new Array(n + 2).fill(Infinity);
  const prev = new Array(n + 2).fill(-1);
  const done = new Array(n + 2).fill(false);
  const ok = (i) => !avoidNodes || !avoidNodes.has(i);
  const neighbours = (i) => {
    if (i === S) return nav.nodes.map((p, j) => [j, p]).filter(([j, p]) => ok(j) && clearPath(a, p, nav.obstacles, r)).map(([j, p]) => [j, Math.hypot(p.x - a.x, p.y - a.y)]);
    const list = nav.edges[i].filter(([j]) => ok(j));
    const p = nav.nodes[i];
    if (clearPath(p, b, nav.obstacles, r)) list.push([G, Math.hypot(p.x - b.x, p.y - b.y)]);
    return list;
  };
  dist[S] = 0;
  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0) return null;
    if (u === G) break;
    done[u] = true;
    for (const [v, w] of neighbours(u)) {
      if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  const out = [];
  for (let v = G; v !== S; v = prev[v]) out.unshift(v === G ? { x: b.x, y: b.y } : { ...nav.nodes[v], node: v });
  return out;
}

export const pathLength = (a, path) => {
  let d = 0;
  let p = a;
  for (const q of path) { d += Math.hypot(q.x - p.x, q.y - p.y); p = q; }
  return d;
};

// ---------- drawing ----------
// Tilted view: an object's footprint is its collision box on the foreshortened floor; its top face is
// raised by its height. Lift is in floor units, so it is divided by TILT to come out RISE * height on screen.
const LIFT = RISE / TILT;

export function obstacleSortY(o) {
  return o.y + o.h / 2;
}

// A painted floor word, readable at gameplay size.
function floorWord(ctx, word, x, y, px) {
  ctx.save();
  ctx.font = `900 ${Math.max(16, 10 * px)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(word, x, y);
  ctx.restore();
}

export function drawZones(ctx, theme, zones, px, t) {
  for (const z of zones) {
    const x0 = z.x - z.w / 2;
    const y0 = z.y - z.h / 2;
    if (z.kind === 'lane') {
      // The exposed shortcut: an open steel grate (you can see the glow through it) and a painted label.
      ctx.fillStyle = 'rgba(10,12,16,0.45)';
      ctx.fillRect(x0, y0, z.w, z.h);
      ctx.strokeStyle = 'rgba(255,140,60,0.22)';
      ctx.lineWidth = 2;
      for (let x = x0 + 8; x < x0 + z.w; x += 12) { ctx.beginPath(); ctx.moveTo(x, y0 + 3); ctx.lineTo(x, y0 + z.h - 3); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(230,247,255,0.7)';
      ctx.lineWidth = 2 * px;
      ctx.setLineDash([10 * px, 8 * px]);
      ctx.strokeRect(x0, y0, z.w, z.h);
      ctx.setLineDash([]);
      floorWord(ctx, 'SHORTCUT', z.x, y0 - 8, px);
      continue;
    }
    if (z.kind === 'walkway') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x0 + 6, y0 + 8, z.w, z.h);
      ctx.fillStyle = theme === 'volcano' ? '#4d5664' : '#8d97a6';
      ctx.fillRect(x0, y0, z.w, z.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      for (let y = y0 + 14; y < y0 + z.h; y += 18) {
        ctx.beginPath(); ctx.moveTo(x0 + 6, y); ctx.lineTo(x0 + z.w - 6, y); ctx.stroke();
      }
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.rotate(-Math.PI / 2);
      floorWord(ctx, theme === 'volcano' ? 'COVERED' : 'CATWALK', 0, 4, px);
      ctx.restore();
      continue;
    }
    // Stairs: steps across the route with a bright nosing on each, plus chevrons pointing up the climb.
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      const k = z.up < 0 ? i : steps - 1 - i; // 0 = bottom step
      const sy = y0 + (i * z.h) / steps;
      const shade = 0.55 + 0.45 * (k / (steps - 1));
      ctx.fillStyle = theme === 'volcano' ? `rgba(${Math.round(60 * shade + 20)},${Math.round(68 * shade + 20)},${Math.round(80 * shade + 22)},1)` : `rgba(${Math.round(120 * shade + 40)},${Math.round(130 * shade + 40)},${Math.round(145 * shade + 40)},1)`;
      ctx.fillRect(x0, sy, z.w, z.h / steps);
      ctx.fillStyle = '#ffd32a';
      ctx.fillRect(x0, z.up < 0 ? sy : sy + z.h / steps - 3, z.w, 3);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const cy = z.y;
    const dir = z.up; // -1: climb toward the top of the screen
    for (const cx of [z.x - z.w * 0.22, z.x + z.w * 0.22]) {
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - dir * 5);
      ctx.lineTo(cx, cy + dir * 6);
      ctx.lineTo(cx + 9, cy - dir * 5);
      ctx.lineTo(cx + 9, cy - dir * 5 - 5 * Math.sign(dir || 1) * -1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.font = `800 ${Math.max(11, 10 * px)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(z.up < 0 ? 'UP' : 'DOWN', z.x, cy + (z.up < 0 ? z.h / 2 - 4 : -z.h / 2 + 14));
  }
}

export function drawObstacle(ctx, theme, o, px) {
  const x0 = o.x - o.w / 2;
  const y0 = o.y - o.h / 2;
  const lift = o.height * LIFT;
  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x0 + 6, y0 + 6, o.w, o.h);
  const pal = colours(theme, o);
  // front face (from the top face down to the footprint's front edge)
  ctx.fillStyle = pal.side;
  ctx.fillRect(x0, y0 - lift + o.h, o.w, lift);
  // top face
  ctx.fillStyle = pal.top;
  ctx.fillRect(x0, y0 - lift, o.w, o.h);
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = Math.max(2, 1.6 * px);
  ctx.strokeRect(x0, y0 - lift, o.w, o.h + lift);
  ctx.beginPath();
  ctx.moveTo(x0, y0 - lift + o.h);
  ctx.lineTo(x0 + o.w, y0 - lift + o.h);
  ctx.stroke();
  detail(ctx, theme, o, x0, y0 - lift, lift, pal);
}

export function colours(theme, o) {
  if (o.kind === 'rail') return theme === 'volcano'
    ? { top: '#5c5450', side: '#2e2826', ink: '#140d0c', accent: '#ffb347' }
    : { top: '#ffd32a', side: '#b8940f', ink: '#3d3305', accent: '#2d323b' };
  if (theme === 'yard') return { top: '#3c74c9', side: '#24508f', ink: '#152d57', accent: '#ffffff' };
  if (o.kind === 'stairwell') return { top: '#9a9488', side: '#6d675d', ink: '#2a2722', accent: '#3ddc84' };
  if (theme === 'rooftop') return { top: '#8a93a3', side: '#5a6170', ink: '#262a33', accent: '#c7ced9' };
  // Volcano: riveted steel machinery on a suspended deck (cool colours; heat stays below the drop).
  return { top: '#4a5462', side: '#2c333d', ink: '#0d1016', accent: '#6fe3ff' };
}

function detail(ctx, theme, o, x0, top, lift, pal) {
  ctx.save();
  if (o.kind === 'hurdle') {
    // Worn academy training pad: stitched seams, scuffs, a taped repair, and yellow end caps that mark
    // the two open ends you walk round. Arrows on the floor past each end point the way through.
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    for (let x = x0 + 30; x < x0 + o.w - 10; x += 60) ctx.fillRect(x, top + 2, 14, o.h - 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x0 + 5, top + 4, o.w - 10, o.h - 8); // stitching
    ctx.beginPath(); ctx.moveTo(x0 + 5, top + o.h + lift * 0.45); ctx.lineTo(x0 + o.w - 5, top + o.h + lift * 0.45); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(20,30,60,0.35)';
    for (const [sx2, sw2] of [[0.22, 22], [0.61, 30], [0.8, 14]]) ctx.fillRect(x0 + o.w * sx2, top + 6, sw2, 5); // scuffs
    ctx.fillStyle = '#c9c2a8';
    ctx.fillRect(x0 + o.w * 0.44, top + 1, 26, o.h - 2); // taped repair
    ctx.fillStyle = '#ffd32a';
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2;
    for (const ex of [x0, x0 + o.w - 16]) { ctx.fillRect(ex, top, 16, o.h + lift); ctx.strokeRect(ex, top, 16, o.h + lift); }
    ctx.fillStyle = '#6b4a2b';
    for (const lx of [x0 + 30, x0 + o.w - 44]) ctx.fillRect(lx, top + o.h + lift - 4, 14, 4);
    // Open-end floor arrows (painted, no collision): one past each end of the pad.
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
  } else if (o.kind === 'stairwell') {
    // Rooftop stairwell housing: concrete box, a door on the front face and a green EXIT sign.
    ctx.fillStyle = '#3a3f47';
    ctx.fillRect(o.x - 12, top + o.h + lift - 44, 24, 44);
    ctx.fillStyle = '#c7ced9';
    ctx.fillRect(o.x + 6, top + o.h + lift - 24, 3, 3);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(o.x - 13, top + o.h + 4, 26, 9);
    ctx.fillStyle = '#0c2b18';
    ctx.font = '900 7px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT', o.x, top + o.h + 11);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x0 + 6, top + 6, o.w - 12, o.h - 12); // roof hatch
  } else if (o.kind === 'rail') {
    ctx.fillStyle = pal.accent;
    for (let y = top + 14; y < top + o.h; y += 34) ctx.fillRect(x0 - 2, y, o.w + 4, 4);
  } else if (theme === 'rooftop') {
    // Steel unit with a round fan grille on top and vents on the front.
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 3;
    const r = Math.min(o.w, o.h) * 0.32;
    ctx.beginPath(); ctx.arc(o.x, top + o.h / 2, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o.x - r, top + o.h / 2); ctx.lineTo(o.x + r, top + o.h / 2); ctx.moveTo(o.x, top + o.h / 2 - r); ctx.lineTo(o.x, top + o.h / 2 + r); ctx.stroke();
    ctx.fillStyle = pal.ink;
    for (let y = top + o.h + 8; y < top + o.h + lift - 6; y += 9) ctx.fillRect(x0 + 8, y, o.w - 16, 3);
  } else if (theme === 'volcano') {
    // Riveted steel machinery with a cool running light; the flank wall carries an academy banner.
    ctx.fillStyle = pal.ink;
    for (const rx of [x0 + 6, x0 + o.w - 9]) for (let ry = top + 6; ry < top + o.h + lift - 4; ry += 16) ctx.fillRect(rx, ry, 3, 3);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(x0 + 4, top + o.h + 5, o.w - 8, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x0 + 4, top + 4, o.w - 8, 4);
    if (o.kind === 'wall') {
      ctx.fillStyle = '#1f3a8a';
      for (const by of [top + 40, top + o.h - 70]) {
        ctx.fillRect(x0 - 10, by, o.w + 20, 40);
        ctx.fillStyle = '#ffd32a';
        ctx.beginPath(); ctx.arc(o.x, by + 20, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1f3a8a';
      }
    }
  } else {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(x0 + 4, top + 4, o.w - 8, 4);
  }
  ctx.restore();
}
