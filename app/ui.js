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
    const frame = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      if (!cw || !ch) { raf = requestAnimationFrame(frame); return; }
      if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
        c.width = Math.round(cw * dpr);
        c.height = Math.round(ch * dpr);
      }
      const T = reduced ? 1.9 : ((performance.now() - t0) / 1000) % 3.6;
      const clock = reduced ? 0 : (performance.now() - t0) / 1000;
      drawBackdrop(ctx, THEMES.yard, 'yard', cw, ch, dpr, clock, reduced);
      const s = Math.min(cw / 480, ch / 255);
      ctx.setTransform(dpr * s, 0, 0, dpr * s, (dpr * cw) / 2, dpr * ch * 0.64);
      drawArena(ctx, THEMES.yard, 'yard', plat, clock, s, 1, reduced);

      // Poses
      const rustyUp = ease(ramp(T, 0.5, 1.1)) * (1 - ease(ramp(T, 2.3, 2.8)));
      const pinkyUp = ease(ramp(T, 1.1, 1.9)) * (1 - ease(ramp(T, 3.0, 3.5)));
      const ready = ease(ramp(T, 0.2, 0.7));
      const cast = [
        { kind: 'pinky', x: 150, y: 28 },
        { kind: 'rusty', x: 40, y: -18 },
        { kind: 'recruit', x: -145, y: 12 },
      ].sort((a, b) => a.y - b.y);
      for (const f of cast) {
        const r = 22;
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.ellipse(f.x + 4, f.y + r * 0.9, r * 1.05, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(f.x, f.y);
        if (f.kind === 'recruit') {
          // Ready stance: a small step forward and a lean toward the opponents.
          ctx.translate(ready * 8, 0);
          drawCharacter(ctx, 'recruit', r, { face: { x: 1, y: 0.25 }, t: clock, move: { x: 0.35 * ready * (T < 0.7 ? 1 : 0.4), y: 0 }, marker: true, reduced, px: 1 / s });
        } else if (f.kind === 'rusty') {
          drawCharacter(ctx, 'grunt', r, { face: { x: -1, y: 0.15 }, t: clock + 3, windup: rustyUp, reduced, px: 1 / s });
        } else {
          drawCharacter(ctx, 'bomber', 20, { face: { x: -1, y: -0.1 }, t: clock + 6, windup: pinkyUp, hold: pinkyUp > 0.05, reduced, px: 1 / s });
        }
        ctx.restore();
      }
      // Name tags
      ctx.textAlign = 'center';
      ctx.font = `800 ${12 / s}px system-ui, sans-serif`;
      ctx.lineWidth = 3 / s;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      for (const [t, x, y, col] of [[nameRef.current, -145 + ready * 8, -32, '#55efc4'], ['Rusty', 40, -58, '#fff'], ['Pinky', 150, -14, '#fff']]) {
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
