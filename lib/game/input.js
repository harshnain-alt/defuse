// Input: one place that turns keyboard, touch and gamepad into the same game actions.
// The engine only asks move() and take('bomb' | 'punch'), so practice and the real fight
// behave the same whatever the player is holding.
// The "device" is whatever the player used last on purpose; prompts are written for it.

const KEY_MOVE = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const KEY_BOMB = ['Space', 'KeyJ'];
const KEY_PUNCH = ['KeyK', 'ShiftLeft', 'ShiftRight'];
const KEY_PAUSE = ['KeyP', 'Escape'];

// Standard gamepad layout (positions, so they work on any controller brand).
export const PAD = { BOTTOM: 0, RIGHT: 1, LEFT: 2, TOP: 3, START: 9, UP: 12, DOWN: 13, DLEFT: 14, DRIGHT: 15 };
const DEADZONE = 0.25; // stick values below this are drift and are ignored
const DELIBERATE = 0.5; // the stick must pass this before it counts as the player picking up the pad
const SWITCH_GUARD_MS = 400;

export function padFamily(id = '') {
  const s = id.toLowerCase();
  if (/xbox|xinput|045e/.test(s)) return 'xbox';
  if (/playstation|dualshock|dualsense|054c|wireless controller/.test(s)) return 'playstation';
  if (/nintendo|057e|pro controller|joy-con/.test(s)) return 'nintendo';
  return 'generic';
}

// The words shown to the player for each action, for the active device.
export function controls(device, family = 'generic') {
  if (device === 'touch') {
    return { move: 'the joystick (left thumb)', punch: '👊 (right thumb)', bomb: '💣 (right thumb)', pause: '⏸ (top right)', confirm: 'tap' };
  }
  if (device === 'gamepad') {
    const names = {
      xbox: { bottom: 'A', left: 'X', start: 'Menu' },
      playstation: { bottom: '✕', left: '□', start: 'Options' },
      nintendo: { bottom: 'B', left: 'Y', start: '+' },
    }[family];
    const b = (name, pos) => (name ? `${name} (${pos})` : `the ${pos}`);
    return {
      move: 'the left stick or D-pad',
      punch: b(names?.left, 'left face button'),
      bomb: b(names?.bottom, 'bottom face button'),
      pause: names ? `${names.start} (Start)` : 'Start',
      confirm: b(names?.bottom, 'bottom face button'),
    };
  }
  return { move: 'W A S D or the arrow keys', punch: 'K (or Shift)', bomb: 'Space (or J)', pause: 'P or Esc', confirm: 'Enter' };
}

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.presses = { bomb: false, punch: false };
    this.touch = { x: 0, y: 0 };
    this.pad = { x: 0, y: 0, index: null, id: '', family: 'generic', connected: false };
    this.prevButtons = {};
    this.navHold = { dir: 0, next: 0 };
    this.mode = 'menu'; // 'menu' (screens, pause, overlays) or 'game' (fighting)
    this.onPause = null; // set by the game view while a fight or practice is running
    this.onPadLost = null;
    this.notice = null;
    this.listeners = new Set();
    this.switchedAt = 0;
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    this.device = coarse ? 'touch' : 'keyboard';
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onBlur = this.onBlur.bind(this);
    this.onPadConnect = this.onPadConnect.bind(this);
    this.onPadDisconnect = this.onPadDisconnect.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('gamepadconnected', this.onPadConnect);
    window.addEventListener('gamepaddisconnected', this.onPadDisconnect);
    const loop = () => {
      this.poll();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDown, true);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('gamepadconnected', this.onPadConnect);
    window.removeEventListener('gamepaddisconnected', this.onPadDisconnect);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot() {
    return { device: this.device, family: this.pad.family, padConnected: this.pad.connected, notice: this.notice };
  }

  emit() {
    const s = this.snapshot();
    for (const fn of this.listeners) fn(s);
  }

  setDevice(d) {
    if (d === this.device) return false;
    if (this.device === 'touch') this.clearTouch();
    if (this.device === 'gamepad') { this.pad.x = 0; this.pad.y = 0; }
    this.device = d;
    this.switchedAt = performance.now();
    if (d !== 'gamepad') this.notice = null;
    this.emit();
    return true;
  }

  // True for a moment after the device changes, so the press that switched devices
  // doesn't also skip past a "try the practice with this device" offer.
  justSwitched() {
    return performance.now() - this.switchedAt < SWITCH_GUARD_MS;
  }

  setMode(m) {
    if (m === this.mode) return;
    this.mode = m;
    if (m === 'game') {
      this.clearPresses();
      document.activeElement?.blur?.();
    }
  }

  clearPresses() {
    this.presses.bomb = false;
    this.presses.punch = false;
  }

  clearTouch() {
    this.touch.x = 0;
    this.touch.y = 0;
  }

  // Touch buttons and joystick call these.
  press(action) {
    this.setDevice('touch');
    if (this.mode === 'game') this.presses[action] = true;
  }

  setTouchMove(x, y) {
    if (x || y) this.setDevice('touch');
    this.touch.x = x;
    this.touch.y = y;
  }

  take(action) {
    const v = this.presses[action];
    this.presses[action] = false;
    return v;
  }

  move() {
    let x = 0;
    let y = 0;
    for (const k of this.keys) {
      const v = KEY_MOVE[k];
      if (v) { x += v[0]; y += v[1]; }
    }
    x += this.touch.x;
    y += this.touch.y;
    if (this.device === 'gamepad') { x += this.pad.x; y += this.pad.y; }
    const l = Math.hypot(x, y);
    return l > 1 ? { x: x / l, y: y / l } : { x, y };
  }

  // ---------- keyboard / pointer ----------
  onKeyDown(e) {
    const code = e.code;
    const switched = this.setDevice('keyboard');
    // Typing in a text field (the name box): leave every key to the field, except Up/Down to leave it.
    const t = e.target;
    if (this.mode !== 'game' && t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
      if (code === 'ArrowUp' || code === 'ArrowDown') { e.preventDefault(); this.nav(code === 'ArrowUp' ? -1 : 1); }
      return;
    }
    if (KEY_PAUSE.includes(code) && this.onPause) {
      e.preventDefault();
      if (!e.repeat) this.onPause();
      return;
    }
    if (this.mode === 'game') {
      if (KEY_MOVE[code] || code === 'Space') e.preventDefault();
      this.keys.add(code);
      if (e.repeat) return;
      if (KEY_BOMB.includes(code)) this.presses.bomb = true;
      if (KEY_PUNCH.includes(code)) this.presses.punch = true;
      return;
    }
    this.keys.add(code);
    // Menus: arrow keys move between buttons; Enter/Space press the focused one (browser default).
    if (['ArrowUp', 'ArrowLeft'].includes(code)) { e.preventDefault(); this.nav(-1); }
    if (['ArrowDown', 'ArrowRight'].includes(code)) { e.preventDefault(); this.nav(1); }
    // The key that switched to the keyboard only wakes it up; it doesn't press a button.
    if (switched && (code === 'Enter' || code === 'Space')) e.preventDefault();
  }

  onKeyUp(e) {
    this.keys.delete(e.code);
  }

  onPointerDown(e) {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') this.setDevice('touch');
    else if (e.pointerType === 'mouse') this.setDevice('keyboard');
  }

  onBlur() {
    this.keys.clear();
    this.clearTouch();
    this.clearPresses();
  }

  // ---------- gamepad ----------
  onPadConnect(e) {
    this.notice = null;
    if (this.pad.index === null || this.pad.index === e.gamepad.index) {
      this.pad.connected = true;
      this.pad.id = e.gamepad.id;
      this.pad.family = padFamily(e.gamepad.id);
    }
    this.emit();
  }

  onPadDisconnect(e) {
    delete this.prevButtons[e.gamepad.index];
    if (this.pad.index !== null && e.gamepad.index !== this.pad.index) return;
    this.pad.x = 0;
    this.pad.y = 0;
    this.pad.connected = false;
    this.pad.index = null;
    this.clearPresses();
    if (this.device === 'gamepad') {
      this.notice = 'disconnected';
      this.onPadLost?.();
    }
    this.emit();
  }

  poll() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = [...navigator.getGamepads()].filter((p) => p && p.connected !== false);
    let active = pads.find((p) => p.index === this.pad.index) || null;
    let activeRising = null;
    let wokeUp = false;

    for (const p of pads) {
      const prev = this.prevButtons[p.index] || [];
      const now = p.buttons.map((b) => b.pressed || b.value > 0.5);
      const rising = now.map((v, i) => v && !prev[i]);
      this.prevButtons[p.index] = now;
      const stick = Math.hypot(p.axes[0] || 0, p.axes[1] || 0);
      const deliberate = rising.some(Boolean) || stick > DELIBERATE;
      if (deliberate) {
        if (this.pad.index !== p.index || !this.pad.connected) {
          this.pad.index = p.index;
          this.pad.id = p.id;
          this.pad.family = padFamily(p.id);
          this.pad.connected = true;
          this.notice = null;
          this.emit();
        }
        active = p;
        if (this.setDevice('gamepad')) wokeUp = true;
      }
      if (p === active) activeRising = rising;
    }

    if (!active) {
      this.pad.x = 0;
      this.pad.y = 0;
      return;
    }

    // Movement: left stick with a dead zone (so drift does nothing), plus the D-pad.
    const ax = active.axes[0] || 0;
    const ay = active.axes[1] || 0;
    const mag = Math.hypot(ax, ay);
    let x = 0;
    let y = 0;
    if (mag > DEADZONE) {
      const k = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE)) / mag;
      x = ax * k;
      y = ay * k;
    }
    const held = this.prevButtons[active.index] || [];
    if (held[PAD.DLEFT]) x -= 1;
    if (held[PAD.DRIGHT]) x += 1;
    if (held[PAD.UP]) y -= 1;
    if (held[PAD.DOWN]) y += 1;
    this.pad.x = x;
    this.pad.y = y;

    if (activeRising) this.padButtons(activeRising, wokeUp, ay);
  }

  padButtons(rising, wokeUp, stickY) {
    if (this.mode === 'game') {
      if (rising[PAD.START] && this.onPause) this.onPause();
      if (rising[PAD.BOTTOM]) this.presses.bomb = true;
      if (rising[PAD.LEFT]) this.presses.punch = true;
      return;
    }
    // Menus. The press that switched to the controller only wakes it up.
    if (wokeUp) return;
    if (rising[PAD.START] && this.onPause) { this.onPause(); return; }
    if (rising[PAD.BOTTOM] || rising[PAD.START]) this.menuConfirm();
    if (rising[PAD.UP] || rising[PAD.DLEFT]) this.nav(-1);
    if (rising[PAD.DOWN] || rising[PAD.DRIGHT]) this.nav(1);
    const dir = stickY < -0.6 ? -1 : stickY > 0.6 ? 1 : 0;
    const t = performance.now();
    if (dir === 0) this.navHold.dir = 0;
    else if (dir !== this.navHold.dir || t > this.navHold.next) {
      this.nav(dir);
      this.navHold = { dir, next: t + (dir !== this.navHold.dir ? 350 : 180) };
    }
  }

  // ---------- menu helpers ----------
  menuButtons() {
    return [...document.querySelectorAll('.btn')].filter((b) => b.offsetParent !== null && !b.disabled);
  }

  nav(dir) {
    const list = this.menuButtons();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const next = i < 0 ? 0 : (i + dir + list.length) % list.length;
    list[next].focus();
  }

  menuConfirm() {
    const a = document.activeElement;
    const list = this.menuButtons();
    if (a && list.includes(a)) a.click();
    else if (list[0]) { list[0].focus(); list[0].click(); }
  }
}
