// Menu portraits rendered from the same 3D figures used in the fights, so the briefing, the results and
// the arena show one design. One small offscreen renderer draws every portrait once and caches it.
import * as THREE from 'three';
import { Fighter3D } from './fighter3d';
import { BOT_TYPES } from '../config';

let R = null;
const cache = new Map();

function renderer() {
  if (R) return R;
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#f4fbff', '#55607a', 1.7));
  const key = new THREE.DirectionalLight('#fff3e0', 2.2);
  key.position.set(-300, 500, 600);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(26, 1, 10, 5000);
  R = { r, scene, cam };
  return R;
}

// kind: recruit | grunt | bomber | ninja | boss. pose: idle | windup | victory | defeat.
export function portraitURL(kind, pose = 'idle', size = 256) {
  const id = `${kind}:${pose}:${size}`;
  if (cache.has(id)) return cache.get(id);
  let url = null;
  try {
    const { r, scene, cam } = renderer();
    r.setPixelRatio(1);
    r.setSize(size, size, false);
    const rad = kind === 'recruit' ? 22 : BOT_TYPES[kind]?.r || 22;
    const f = new Fighter3D(kind, rad);
    scene.add(f.root);
    const u = f.u;
    const turn = kind === 'recruit' ? 0.5 : -0.5;
    const p = {
      x: 0, y: 0, lift: 0, anim: 1, t: 0.4, reduced: false, snap: true,
      face: { x: Math.sin(turn), y: Math.cos(turn) },
      move: { x: 0, y: 0 }, vel: { x: 0, y: 0 },
      windup: pose === 'windup' ? 1 : 0, hold: pose === 'windup' && (kind === 'bomber' || kind === 'boss'),
      flail: pose === 'victory', hitK: pose === 'defeat' ? 0.6 : 0, recoil: { x: 0, y: -1 },
    };
    f.update(p);
    f.update({ ...p, anim: 1.05 });
    const top = f.topH + 0.1 * u;
    const cy = top * 0.52;
    const dist = (top * 0.62) / Math.tan((13 * Math.PI) / 180);
    cam.position.set(0, cy + dist * 0.22, dist);
    cam.lookAt(0, cy, 0);
    cam.updateProjectionMatrix();
    r.render(scene, cam);
    url = r.domElement.toDataURL('image/png');
    scene.remove(f.root);
    f.dispose();
  } catch {
    url = null;
  }
  cache.set(id, url);
  return url;
}
