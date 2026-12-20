// The title screen: the real Training Yard, drawn by the game's own 3D view, with the three fighters
// posed by a short script instead of the AI. Nothing here touches the game's rules or random numbers;
// it builds an Engine only so the 3D view sees exactly what a fight would show.
//
// The 6-second script (the loop starts at script time 0.62, Rusty's swing at full stretch: that frame
// is the poster, so a reduced-motion player still sees the whole idea in one picture):
//   0.0  the recruit is tightening a glove; Rusty is wound up with his boot planted; Pinky holds a bomb
//   0.5  Rusty commits to the swing; Pinky crosses one foot behind the other and slips out of it
//   1.3  Pinky throws back at him, he sways, and the bomb sails past him and off the deck
//   2.45 it drops into the basin beyond the lip: spray, then rings running out past the buoys
//   2.5+ Pinky crosses back to her spot, Rusty resets and winds up again, the recruit tugs the glove tight
// Every value at t = LOOP equals the value at t = 0, so the loop has no seam.
import { Engine } from '../engine';
import { LEVELS } from '../config';
import { settingsFor, ZERO } from '../director';

export const LOOP = 6;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (k) => { const c = clamp01(k); return c * c * (3 - 2 * c); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
const mix = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

// Arena positions (units). The deck's left lip is at x = -675; the basin lies beyond it.
// The camera looks along the deck toward the left lip, so the basin sits behind Rusty and Pinky.
// Placed in the camera's own terms (yaw 1.12: screen-right is (0.44, -0.9), away is (-0.9, -0.44)):
// the recruit near and left of centre, Rusty behind, Pinky further right, the splash behind them both.
const RUSTY = { x: -610, y: 55 };
const RECRUIT = { x: -451, y: 322 };
const PINKY_A = { x: -380, y: -20 }; // nearer the camera than Rusty, so he swings toward us
const PINKY_B = { x: -448, y: -131 }; // her crossover step: back and a little to the right
// Far enough past the lip that the water there shows over the deck's edge from this camera height.
const SPLASH = { x: -1480, y: -470 };
const THROW_T = 1.3;
const SPLASH_T = 2.45;
// The poster: loop time 0 is script time 0.62, with Rusty's swing at full stretch, Pinky crossing out
// of it and the recruit pulling the glove tight.
const POSTER = 0.62;

export function createTitleScene(glCanvas) {
  const scratch = document.createElement('canvas'); // the engine wants a 2D canvas; the title draws no HUD
  const prev = typeof window !== 'undefined' ? window.__eng : undefined;
  const e = new Engine(scratch, {
    level: LEVELS[0], settings: settingsFor(0, ZERO), lives: 3, input: null, hideNames: true,
    layers: { gl: glCanvas }, quality: 'auto', seed: 20261220, onEnd: () => {},
  });
  if (typeof window !== 'undefined') window.__eng = prev; // the dev inspection handle stays on the real fight
  if (!e.w3d) return null;
  e.drawDecals = () => false; // no floor marks: the title shows the place and the fighters
  e.reveal = 1;
  e.titleShot = true; // no "you" ring under the recruit
  e.intro = 0;
  const me = e.player;
  const rusty = e.fighters.find((f) => f.type === 'grunt');
  const pinky = e.fighters.find((f) => f.type === 'bomber');
  e.fighters = [me, rusty, pinky].filter(Boolean);
  for (const f of e.fighters) Object.assign(f, { spawnT: null, inv: 0, flop: null, falling: 0, dead: false, frozen: 0, shield: 0, ai: null });
  const bomb = { x: 0, y: 0, z: 0, vx: 0, vy: 0, fuse: 3, born: 0, type: 'normal', done: true, id: 'title-bomb' };
  e.bombs = [bomb];
  let swing = null;
  let lastLoop = -1;
  let splashed = -1;
  let raf = 0;
  let t0 = null;
  let view = null;

  // Pose everything for loop time t (0..LOOP). anim keeps counting up so the figures' smoothing works.
  function stage(t0l, anim, reducedStill) {
    const t = (t0l + POSTER) % LOOP;
    e.anim = anim;
    e.elapsed = anim;
    const loopN = Math.floor((anim + POSTER) / LOOP);

    // Recruit: weight settled, tightening the lead glove at the start and again at the end of the loop.
    const tug = Math.max(1 - ramp(t, 1.15, 1.75), ramp(t, 4.7, 5.6));
    Object.assign(me, { x: RECRUIT.x, y: RECRUIT.y, vx: 0, vy: 0, move: { x: 0, y: 0 }, face: norm(0.95, 0.25), lean: 0 });
    me.tug = tug;
    me.tugPull = reducedStill ? 0.6 : 0.5 + 0.5 * Math.sin(anim * 9) * (tug > 0.6 ? 1 : 0);

    // Rusty: wound up at the start, swings at 0.5, follows through, resets, plants and winds up again.
    const rewind = ramp(t, 3.9, 5.9);
    rusty.windMode = 'punch';
    rusty.windK = t < 0.5 ? 0.75 + 0.25 * ramp(t, 0, 0.45) : 0.75 * rewind;
    rusty.plantT = t >= 3.9 && t < 4.4 ? anim - (t - 3.9) : null; // the boot plant that starts the wind-up
    const sway = bump(t, 1.45, 2.1); // leans away from the bomb going past
    const toPinky = norm(PINKY_A.x - RUSTY.x, PINKY_A.y - RUSTY.y);
    Object.assign(rusty, { x: RUSTY.x - sway * 26, y: RUSTY.y + sway * 18, vx: 0, vy: 0, move: { x: 0, y: 0 }, face: toPinky, lean: 0 });
    if (t >= 0.5 && t < 0.86) {
      if (!swing || swing.loop !== loopN) { swing = { f: rusty, miss: true, loop: loopN, x: rusty.x, y: rusty.y, t: 0 }; e.swings = [swing]; }
    } else if (swing) { e.swings = []; swing = null; }

    // Pinky: crossover step back out of the swing, throw, then cross back over to her spot.
    const out = ramp(t, 0.42, 0.95);
    const back = ramp(t, 2.6, 3.6);
    const k = out * (1 - back);
    const pos = mix(PINKY_A, PINKY_B, k);
    const dk = (ramp(t + 0.02, 0.42, 0.95) * (1 - ramp(t + 0.02, 2.6, 3.6))) - k;
    const vel = { x: ((PINKY_B.x - PINKY_A.x) * dk) / 0.02, y: ((PINKY_B.y - PINKY_A.y) * dk) / 0.02 };
    const moving = Math.hypot(vel.x, vel.y) > 30;
    const toRusty = norm(RUSTY.x - pos.x, RUSTY.y - pos.y);
    Object.assign(pinky, { x: pos.x, y: pos.y, vx: moving ? vel.x : 0, vy: moving ? vel.y : 0, move: moving ? norm(vel.x, vel.y) : { x: 0, y: 0 }, face: toRusty, lean: 0 });
    pinky.ai = { target: rusty, plan: moving ? 'space' : null };
    // Bomb held from the start, thrown at THROW_T; a new one comes up from her pack as she settles.
    const hold = t < THROW_T ? 1 : ramp(t, 4.2, 5.6);
    pinky.windMode = hold > 0.02 ? 'throw' : null;
    pinky.windK = hold;
    pinky.throwT = t >= THROW_T && t < THROW_T + 0.6 ? anim - (t - THROW_T) : null;

    // The bomb's flight: from her hand, past Rusty's shoulder, over the lip and down into the basin.
    if (t >= THROW_T && t < SPLASH_T) {
      const u = (t - THROW_T) / (SPLASH_T - THROW_T);
      const from = { x: PINKY_B.x - 20, y: PINKY_B.y + 10 };
      bomb.done = false;
      bomb.x = from.x + (SPLASH.x - from.x) * u;
      bomb.y = from.y + (SPLASH.y - from.y) * u;
      bomb.z = 70 + 1184 * u - 1524 * u * u; // a high lob: hand height, ~300 at the top, down to the water
      bomb.vx = (SPLASH.x - from.x) / (SPLASH_T - THROW_T);
      bomb.vy = (SPLASH.y - from.y) / (SPLASH_T - THROW_T);
      bomb.fuse = 2.4 - u;
      bomb.born = anim - (t - THROW_T);
    } else bomb.done = true;
    if (t >= SPLASH_T && splashed !== loopN && !reducedStill) {
      splashed = loopN;
      e.w3d.splash(SPLASH.x, SPLASH.y, null);
    }
    lastLoop = loopN;
  }

  // Camera: an elevated three-quarter view over the deck toward the left lip, so the basin, the deck's
  // front face and the pilings sit behind the fighters. The subject is placed by aspect ratio: on a wide
  // screen it sits right of centre (the title and Play live on the left), on a tall one it sits high.
  function framing(cw, ch) {
    const aspect = cw / ch;
    const wide = aspect >= 1.15;
    const look = { x: -555, y: 55, z: 75 };
    const pitch = 0.3; // ~17 degrees down: still above the fighters, low enough for faces and the hazy horizon
    const yaw = 1.12; // camera out over the deck to the right, looking toward the left lip
    const fov = wide ? 32 : 40;
    // Fit a 430-unit radius group (all three fighters, hands and the bomb's arc) inside the frame.
    const vf = (fov * Math.PI) / 180;
    const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
    const lim = Math.min(vf, hf);
    const R = wide ? 240 : 320;
    const D = R / Math.sin(lim / 2);
    const pos = {
      x: look.x + Math.sin(yaw) * Math.cos(pitch) * D,
      y: look.y + Math.sin(pitch) * D,
      z: look.z + Math.cos(yaw) * Math.cos(pitch) * D,
    };
    // Shift the subject on screen with a view offset (pixels), keeping perspective centred on it.
    const offX = wide ? -cw * Math.min(0.11, (aspect - 1.15) * 0.1 + 0.04) : 0;
    const offY = wide ? ch * 0.03 : ch * 0.18;
    return { pos, look, fov, offX, offY };
  }

  function draw(anim, reducedStill = false) {
    const cw = glCanvas.clientWidth;
    const ch = glCanvas.clientHeight;
    if (!cw || !ch) return;
    stage(((anim % LOOP) + LOOP) % LOOP, anim, reducedStill);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    e.w3d.render({ cw, ch, dpr, s: 1, cx: 0, cy: 0, midX: cw / 2, midY: ch / 2, cam: framing(cw, ch) });
  }

  const api = {
    engine: e,
    // Frame 0, held: reduced motion, or before the first animation frame.
    still() { draw(0.0001, true); },
    start() {
      if (raf) return;
      const tick = (ms) => {
        if (t0 == null) t0 = ms;
        const dt = view == null ? 0 : ms - view;
        view = ms;
        e.w3d.frame(dt);
        draw((ms - t0) / 1000 + 0.0001);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    stop() { cancelAnimationFrame(raf); raf = 0; view = null; },
    // Recording: draw loop time t exactly (used by the capture scripts).
    at(anim) { draw(anim); },
    dispose() { api.stop(); e.w3d.dispose(); },
  };
  return api;
}
