// Practice: a short hands-on tutorial that runs inside the real Training Yard engine.
// Same renderer, player, movement, punches, bombs and collisions as a real fight.
// The clock is frozen, there are no bots or crates, and nothing here touches lives,
// score, best score or the AI coach/director (the engine never calls onEnd in practice).
import { BLAST_R } from './config';
import { upright } from './view';

export const PRACTICE_STEPS = ['move', 'punch', 'throw', 'dodge', 'ringout'];

// A bomb thrown from a standstill flies, bounces and slides about this far before it
// explodes (measured with the real physics), so the dummy stands there in the throw step.
export const THROW_DIST = 510;
const DODGE_FUSE = 3.5;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class Practice {
  constructor(engine, onChange) {
    this.e = engine;
    this.onChange = onChange || (() => {});
    this.step = 0;
    this.status = 'active'; // active | success | reset | done
    this.hint = null;
    this.done = false;
    this.locked = false;
    this.wait = 0;
    this.next = null;
    this.resets = 0;
    this.dummy = engine.addFighter({
      name: 'DUMMY', team: 'bot', type: 'dummy', color: '#e0b872', hp: 100, r: 24, speed: 0, punchDmg: 0,
    });
    this.setup();
  }

  get id() {
    return PRACTICE_STEPS[this.step];
  }

  emit() {
    this.onChange({
      step: this.step, total: PRACTICE_STEPS.length, id: this.id, status: this.status,
      hint: this.hint, done: this.done, resets: this.resets,
    });
  }

  place(f, x, y, face) {
    Object.assign(f, {
      x, y, vx: 0, vy: 0, kx: 0, ky: 0, falling: 0, dead: false, frozen: 0, inv: 0, shield: 0,
      tripleT: 0, sticky: 0, ice: 0, bombCd: 0, punchCd: 0, hp: f.maxHp, move: { x: 0, y: 0 },
    });
    if (face) f.face = face;
  }

  // Put the player, dummy and floor markings where this exercise needs them.
  setup() {
    const e = this.e;
    const p = e.player;
    const d = this.dummy;
    const W = e.plat.w / 2;
    e.bombs = [];
    this.marker = null;
    this.spot = null;
    this.circle = null;
    this.edge = null;
    d.anchored = true;
    const right = { x: 1, y: 0 };
    if (this.id === 'move') {
      this.place(p, -200, 50, right);
      d.dead = true;
      this.marker = { x: 170, y: -40, r: 46 };
    } else if (this.id === 'punch') {
      this.place(p, -140, 0, right);
      this.place(d, 110, 0);
    } else if (this.id === 'throw') {
      this.place(p, -THROW_DIST / 2, 30, right);
      this.place(d, THROW_DIST / 2, 30);
      this.spot = { x: p.x, y: p.y, r: 32 };
    } else if (this.id === 'dodge') {
      this.place(p, 0, 45, { x: 0, y: 1 }); // just below the bomb, so the bomb stays visible
      d.dead = true;
      this.circle = { x: 0, y: 0, r: BLAST_R + p.r };
      e.bombs.push({
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fuse: DODGE_FUSE, owner: null, type: 'normal',
        stuck: null, born: e.elapsed, practice: true,
      });
    } else if (this.id === 'ringout') {
      this.place(p, W - 215, 0, right);
      this.place(d, W - 80, 0);
      d.anchored = false;
      d.hp = 22; // weakened: the health bar shows red
      this.edge = { x: W, y0: -130, y1: 130 };
    }
    this.status = 'active';
    this.emit();
  }

  after(s, fn) {
    this.wait = s;
    this.next = fn;
  }

  success(text = 'NICE!') {
    this.status = 'success';
    this.hint = null;
    this.e.text(this.e.player.x, this.e.player.y - 50, text, '#55efc4');
    this.emit();
    this.after(0.9, () => {
      if (this.step === PRACTICE_STEPS.length - 1) {
        this.done = true;
        this.locked = true;
        this.status = 'done';
        this.emit();
      } else {
        this.step++;
        this.setup();
      }
    });
  }

  // Reset the exercise straight away (or after a short beat so the blast is visible) with one hint.
  fail(hint, delay = 0) {
    this.status = 'reset';
    this.hint = hint;
    this.resets++;
    this.emit();
    if (delay > 0) this.after(delay, () => this.setup());
    else this.setup();
  }

  update(dt) {
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) this.next?.();
      return;
    }
    if (this.status !== 'active') return;
    const p = this.e.player;
    const d = this.dummy;
    if (this.id === 'move' && !p.dead && dist(p, this.marker) < this.marker.r - 8) this.success();
    if (this.id === 'ringout' && !d.dead && d.falling === 0 && this.e.edgeDist(d.x, d.y) > 180) {
      this.fail('Get between the dummy and the middle of the arena, then punch toward the striped edge.');
    }
  }

  // ---------- events from the engine ----------
  onPunch(landed) {
    if (this.status !== 'active' || this.id !== 'punch' || landed) return;
    if (this.hint) return;
    this.hint = 'Get closer and face the dummy: a punch only reaches just in front of you.';
    this.emit();
  }

  onHit(f, by, kind) {
    if (this.status !== 'active') return;
    const p = this.e.player;
    if (this.id === 'punch' && f === this.dummy && by === p && kind === 'punch') this.success();
    else if (this.id === 'throw' && f === this.dummy && by === p && kind === 'bomb') this.success('BULLSEYE!');
    else if (this.id === 'dodge' && f === p && kind === 'bomb') {
      this.fail('Caught in the blast. Start moving as soon as the circle appears and run straight out of it.', 0.7);
    }
  }

  onExplode(b, hitList) {
    if (this.status !== 'active') return;
    const p = this.e.player;
    if (this.id === 'throw' && b.owner === p && !hitList.includes(this.dummy)) this.fail(this.throwHint(b));
    else if (this.id === 'dodge' && b.practice && !hitList.includes(p)) this.success('DODGED!');
  }

  onBombLost(b) {
    if (this.status !== 'active' || this.id !== 'throw' || b.owner !== this.e.player) return;
    this.fail('That bomb rolled off the arena. Stand on the yellow spot, facing the dummy, and throw without moving.');
  }

  onOut(f, cause) {
    const p = this.e.player;
    if (f === this.dummy) {
      if (this.status === 'active' && this.id === 'ringout' && cause === 'fall') this.success('RING OUT!');
      return;
    }
    if (f !== p || this.status === 'done') return;
    if (this.status === 'success') return; // the next exercise puts the player back
    this.fail(cause === 'fall'
      ? 'You fell off! Stay inside the white edge line.'
      : 'Ouch, your own bombs hurt you too. Keep away from where they land.');
  }

  // Where the bomb exploded compared with the dummy, said as one useful hint.
  throwHint(b) {
    const from = this.spot;
    const d = this.dummy;
    const dx = d.x - from.x;
    const dy = d.y - from.y;
    const len = Math.hypot(dx, dy);
    const along = ((b.x - from.x) * dx + (b.y - from.y) * dy) / len;
    const side = (-(b.x - from.x) * dy + (b.y - from.y) * dx) / len;
    if (Math.abs(side) > 110) return 'Missed to the side. Face the dummy before you throw: one short step toward it turns you.';
    if (along < len - 100) return 'Too short. Throw from the yellow spot: bombs fly about five steps.';
    return 'Too far. Stay on the yellow spot and stand still: bombs fly about five steps, so you don\'t need to get closer.';
  }

  // Where the camera should look (halfway between the player and this point).
  focus() {
    if (this.marker) return this.marker;
    if (this.circle) return this.circle;
    if (!this.dummy.dead) return this.dummy;
    return null;
  }

  // ---------- drawing (arena coordinates) ----------
  drawFloor(ctx) {
    const t = this.e.elapsed;
    ctx.save();
    if (this.marker) {
      const m = this.marker;
      const pulse = 1 + Math.sin(t * 5) * 0.08;
      ctx.fillStyle = '#ffd16655';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      this.label(ctx, 'STAND HERE', m.x, m.y + m.r + 26, '#ffd166');
    }
    if (this.spot) {
      const s = this.spot;
      ctx.fillStyle = '#ffd16644';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y + 10, s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      this.label(ctx, 'THROW FROM HERE', s.x, s.y + s.r + 40, '#ffd166');
      // dotted line from the spot to the dummy
      ctx.setLineDash([10, 14]);
      ctx.strokeStyle = '#ffffff66';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x + s.r + 8, s.y + 10);
      ctx.lineTo(this.dummy.x - 40, this.dummy.y + 10);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.circle) {
      const c = this.circle;
      ctx.fillStyle = `rgba(255,60,60,${0.18 + 0.08 * Math.sin(t * 10)})`;
      ctx.strokeStyle = '#ff4d4d';
      ctx.lineWidth = 6;
      ctx.setLineDash([18, 12]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      this.label(ctx, 'DANGER ZONE', c.x, c.y + c.r + 28, '#ff7675');
    }
    if (this.edge) {
      const g = this.edge;
      const w = 22;
      ctx.beginPath();
      ctx.rect(g.x - w, g.y0, w, g.y1 - g.y0);
      ctx.fillStyle = '#222';
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = '#ffd32a';
      for (let y = g.y0 - w; y < g.y1 + w; y += 28) {
        ctx.beginPath();
        ctx.moveTo(g.x - w, y);
        ctx.lineTo(g.x, y - w);
        ctx.lineTo(g.x, y - w + 14);
        ctx.lineTo(g.x - w, y + 14);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    if (this.edge && !this.dummy.dead) {
      // chevrons pointing from the dummy to the edge
      const d = this.dummy;
      ctx.strokeStyle = '#ffd32acc';
      ctx.lineWidth = 5;
      for (let i = 0; i < 2; i++) {
        const x = d.x - 70 - i * 26;
        ctx.beginPath();
        ctx.moveTo(x - 8, d.y + 40);
        ctx.lineTo(x + 4, d.y + 52);
        ctx.lineTo(x - 8, d.y + 64);
        ctx.stroke();
      }
      this.label(ctx, 'PUSH OFF HERE', this.edge.x - 60, this.edge.y0 - 18, '#ffd32a');
    }
  }

  drawOver(ctx) {
    if (!this.circle) return;
    const b = this.e.bombs.find((x) => x.practice && !x.done);
    if (!b) return;
    upright(ctx, b.x, b.y, () => {
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#000';
      ctx.strokeText(String(Math.ceil(b.fuse)), b.x, b.y - b.z - 30);
      ctx.fillStyle = '#ff4d4d';
      ctx.fillText(String(Math.ceil(b.fuse)), b.x, b.y - b.z - 30);
    });
  }

  label(ctx, text, x, y, color) {
    upright(ctx, x, y, () => {
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    });
  }
}
