'use client';

// Small UI pieces shared by the menus and the game screen.
import { useEffect, useRef, useState } from 'react';
import { drawCharacter, drawPortrait } from '@/lib/game/art';
import { THEMES, drawBackdrop, drawArena } from '@/lib/game/arenas';
import { audio } from '@/lib/game/audio';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Character portrait drawn with the same art as the fight.
export function Portrait({ kind, pose = 'idle', face }) {
  const ref = useRef(null);
  useEffect(() => {
    const draw = () => ref.current && drawPortrait(ref.current, kind, { pose, face: face || (kind === 'recruit' ? { x: 0.45, y: 1 } : { x: -0.45, y: 1 }) });
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [kind, pose, face]);
  return <canvas ref={ref} className="portrait" aria-hidden="true" />;
}

// Landing page hero: the teal recruit faces Rusty and Pinky on the front edge of the Training Yard.
// A 3.6 s loop: Rusty raises a glove, Pinky winds up a throw, the recruit settles into a ready stance.
export function HeroScene({ name = 'YOU' }) {
  const ref = useRef(null);
  const nameRef = useRef(name);
  const frameRef = useRef(null);
  nameRef.current = name;
  // Live preview of the chosen name on the recruit's nameplate (redrawn at once when motion is reduced).
  useEffect(() => {
    frameRef.current?.();
  }, [name]);
  useEffect(() => {
    const c = ref.current;
    const ctx = c.getContext('2d');
    const reduced = reducedMotion();
    const t0 = performance.now();
    const plat = { w: 470, h: 170, r: 40 };
    let raf;
    const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
    const ease = (k) => k * k * (3 - 2 * k);
    const LOOP = 3.2;
    // A close-cropped action loop with the real fighter art. Frame 0 is the poster: Rusty fully wound up,
    // shoulder dipped; the recruit planted near the lip; Pinky's bomb already in the air behind them.
    // Then Rusty commits, the recruit pivots out on the lead foot, the swing whiffs, and Rusty winds up again.
    const frame = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      if (!cw || !ch) { raf = requestAnimationFrame(frame); return; }
      if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
        c.width = Math.round(cw * dpr);
        c.height = Math.round(ch * dpr);
      }
      const T = reduced ? 0 : ((performance.now() - t0) / 1000) % LOOP;
      const clock = reduced ? 0 : (performance.now() - t0) / 1000;
      drawBackdrop(ctx, THEMES.yard, 'yard', cw, ch, dpr, clock, reduced);
      // Camera: tight on the left lip of the court, fighters big in frame.
      const s = Math.min(cw / 330, ch / 175);
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * cw * 0.5 + dpr * s * 110, dpr * ch * 0.62);
      drawArena(ctx, THEMES.yard, 'yard', plat, clock, s, 1, reduced);

      const swing = ease(ramp(T, 0.55, 0.75)); // Rusty commits
      const wind = T < 0.55 ? 1 : 1 - ease(ramp(T, 0.55, 0.62)) + ease(ramp(T, 1.9, LOOP)); // and winds up again
      const pivot = ease(ramp(T, 0.5, 0.8)) * (1 - ease(ramp(T, 2.2, LOOP))); // recruit's sidestep
      const r = 22;
      // Pinky's bomb: one arc across the back of the court each loop, from her hand toward the far side.
      const bk = ((T + 0.9) % LOOP) / LOOP;
      const bx = -20 - 190 * bk;
      const by = -62 + 10 * bk - Math.sin(Math.PI * bk) * 70;
      const recX = -200 + pivot * 22;
      const recY = 8 - pivot * 20;
      const cast = [
        { kind: 'bomber', x: -10, y: -56, draw: () => drawCharacter(ctx, 'bomber', r * 1.32, { face: { x: -1, y: 0.1 }, t: clock + 6, throwK: bk < 0.2 ? bk / 0.2 : null, windup: bk > 0.75 ? (bk - 0.75) * 4 : 0, hold: bk > 0.75, reduced, px: 1 / s }) },
        { kind: 'grunt', x: -95, y: 0, draw: () => drawCharacter(ctx, 'grunt', r * 1.36, { face: { x: -1, y: 0.08 }, t: clock + 3, windup: swing > 0 && swing < 1 ? 0 : wind, swing: swing > 0 && T < 1.2 ? 0.35 + 0.65 * swing : null, reduced, px: 1 / s }) },
        { kind: 'recruit', x: recX, y: recY, draw: () => drawCharacter(ctx, 'recruit', r * 1.3, { face: { x: 1, y: 0.1 }, t: clock, lean: pivot > 0.05 && pivot < 0.95 ? -0.9 : 0, plant: Math.sin(Math.PI * pivot), move: { x: 0, y: -pivot * 0.6 }, marker: true, reduced, px: 1 / s }) },
      ].sort((a, b) => a.y - b.y);
      // Bomb shadow on the floor and the bomb itself, behind the front pair.
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(bx, -62 + 10 * bk + 8, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
      for (const f of cast) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(f.x + 3, f.y + r * 0.9, r * 1.05, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(f.x, f.y - (r * 0.3 * 0.8));
        f.draw();
        ctx.restore();
        if (f.kind === 'bomber') {
          ctx.fillStyle = '#1b1b1b';
          ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffb347';
          ctx.beginPath(); ctx.arc(bx + 4, by - 7, 2.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      // The whiff: an air swish where the recruit was standing.
      if (swing > 0 && T < 1.0) {
        ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - ramp(T, 0.7, 1.0))})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-95, -4, 52, Math.PI - 0.6, Math.PI + 0.5);
        ctx.stroke();
      }
      // Name tags: small, above the heads.
      ctx.textAlign = 'center';
      ctx.font = `800 ${11 / s}px system-ui, sans-serif`;
      ctx.lineWidth = 3 / s;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      for (const [t, x, y, col] of [[nameRef.current, recX, recY - 44, '#55efc4'], ['Rusty', -95, -46, '#fff'], ['Pinky', -10, -104, '#fff']]) {
        ctx.strokeText(t, x, y);
        ctx.fillStyle = col;
        ctx.fillText(t, x, y);
      }
      if (!reduced) raf = requestAnimationFrame(frame);
    };
    frame();
    frameRef.current = () => { if (reduced) frame(); };
    const onResize = () => { if (reduced) frame(); };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return <canvas ref={ref} className="herocanvas" aria-hidden="true" />;
}

export function MuteButton({ className = '' }) {
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    setMuted(audio.muted);
    return audio.subscribe(setMuted);
  }, []);
  return (
    <button
      className={`iconbtn ${className}`}
      aria-pressed={muted}
      aria-label={muted ? 'Sound off. Turn sound on' : 'Sound on. Turn sound off'}
      title={muted ? 'Sound off (M)' : 'Sound on (M)'}
      onClick={(e) => {
        e.stopPropagation();
        audio.unlock();
        audio.setMuted(!audio.muted);
      }}
    >
      {muted ? '🔇' : '🔊'}
    </button>
  );
}

function canFullscreen() {
  return typeof document !== 'undefined' && !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
}

export async function goLandscapeFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch {
    // Not supported here (for example iPhone Safari): sideways play still works without it.
  }
}

// Shown on touch devices only, when fullscreen is available and not already on.
export function FullscreenButton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const upd = () => setShow(canFullscreen() && window.matchMedia('(pointer: coarse)').matches && !document.fullscreenElement);
    upd();
    document.addEventListener('fullscreenchange', upd);
    return () => document.removeEventListener('fullscreenchange', upd);
  }, []);
  if (!show) return null;
  return (
    <button className="iconbtn" aria-label="Full screen, landscape" title="Full screen" onClick={goLandscapeFullscreen}>⛶</button>
  );
}

// Upright touch device: suggest turning it. "Continue" keeps portrait for the rest of the visit.
export function useLandscapePrompt() {
  const [st, setSt] = useState({ portrait: false, coarse: false, dismissed: false });
  useEffect(() => {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    let dismissed = false;
    try { dismissed = sessionStorage.getItem('blast-rotate-ok') === '1'; } catch { /* ignore */ }
    const upd = () => setSt((s) => ({ ...s, coarse, dismissed: s.dismissed || dismissed, portrait: window.innerHeight > window.innerWidth }));
    upd();
    window.addEventListener('resize', upd);
    window.addEventListener('orientationchange', upd);
    return () => {
      window.removeEventListener('resize', upd);
      window.removeEventListener('orientationchange', upd);
    };
  }, []);
  return {
    show: st.coarse && st.portrait && !st.dismissed,
    dismiss: () => {
      try { sessionStorage.setItem('blast-rotate-ok', '1'); } catch { /* ignore */ }
      setSt((s) => ({ ...s, dismissed: true }));
    },
  };
}

export function RotatePrompt({ onContinue }) {
  const fs = canFullscreen();
  return (
    <div className="rotate" role="dialog" aria-modal="true" aria-labelledby="rotate-title">
      <div className="rotatecard">
        <div className="rotateicon" aria-hidden="true">📱</div>
        <p id="rotate-title"><b>Rotate for a wider arena</b></p>
        <p className="muted small">Turn your phone sideways. Everything carries on where you left it.</p>
        {fs && <button className="btn" onClick={goLandscapeFullscreen}>Full screen, sideways</button>}
        <button className={fs ? 'btn secondary' : 'btn'} autoFocus onClick={onContinue}>Continue</button>
      </div>
    </div>
  );
}
