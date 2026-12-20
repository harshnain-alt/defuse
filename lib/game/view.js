// Camera tilt for the arena view. Gameplay lives on a flat floor (x, y in arena units); only drawing
// changes. The floor is drawn foreshortened by TILT, so the camera looks down at an angle. Things that
// stand up (fighters, bombs, crates, text) are drawn upright on top of their spot on the tilted floor.
export const TILT = 0.68; // screen height of one unit of floor depth
export const RISE = 0.72; // screen height of one unit of an obstacle's height
export const LIP_S = 40; // thickness of the platform's side face, in screen-sized arena units
export const DEPTH = 0.07; // near things a touch bigger, far things a touch smaller (cosmetic only)

// Draw fn upright at the floor point (x, y): inside it, offsets from that point are not foreshortened,
// so a figure drawn there looks exactly as it did from straight above. sc scales around the point.
// In the 3D view the floor marks are painted flat onto a texture lying on the 3D floor, so there is no
// foreshortening to undo: setFlat(true) makes upright() draw as-is.
let FLAT = false;
export function setFlat(v) { FLAT = v; }
export function upright(ctx, x, y, fn, sc = 1) {
  if (FLAT) { fn(); return; }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sc, sc / TILT);
  ctx.translate(-x, -y);
  fn();
  ctx.restore();
}

// Size by depth: plat half-depth hh; y = -hh is the far edge, y = +hh the near edge.
export function depthScale(y, hh) {
  return 1 + DEPTH * Math.max(-1.2, Math.min(1.2, y / (hh || 1)));
}
