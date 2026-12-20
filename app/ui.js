'use client';

// Small UI pieces shared by the menus and the game screen.
import { useEffect, useRef, useState } from 'react';
import { drawPortrait } from '@/lib/game/art';
import { audio } from '@/lib/game/audio';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Character portrait: the same 3D figure as in the fight (rendered once and cached); the 2D art is the
// fallback when WebGL is not available.
export function Portrait({ kind, pose = 'idle', face }) {
  const ref = useRef(null);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    if (new URLSearchParams(window.location.search).get('view') !== '2d') {
      import('@/lib/game/three/portraits').then((m) => { if (live) setSrc(m.portraitURL(kind, pose) || 'none'); }).catch(() => live && setSrc('none'));
    } else setSrc('none');
    return () => { live = false; };
  }, [kind, pose]);
  useEffect(() => {
    if (src !== 'none') return undefined;
    const draw = () => ref.current && drawPortrait(ref.current, kind, { pose, face: face || (kind === 'recruit' ? { x: 0.45, y: 1 } : { x: -0.45, y: 1 }) });
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [src, kind, pose, face]);
  if (src && src !== 'none') return <img src={src} className="portrait" alt="" aria-hidden="true" />;
  return <canvas ref={ref} className="portrait" aria-hidden="true" />;
}

// Title screen backdrop: the real Training Yard in the 3D view, with Rusty, Pinky and the recruit
// running a short staged loop (lib/game/three/title3d.js). Its first frame is composed as a poster:
// with reduced motion that frame is all that is drawn. Without WebGL the saved poster image shows.
export function TitleScene() {
  const ref = useRef(null);
  const [state, setState] = useState('loading'); // loading | live | still | poster
  useEffect(() => {
    let scene = null;
    let gone = false;
    const still = reducedMotion();
    const onResize = () => scene?.still();
    import('@/lib/game/three/title3d').then(({ createTitleScene }) => {
      if (gone || !ref.current) return;
      scene = createTitleScene(ref.current);
      if (!scene) { setState('poster'); return; }
      if (process.env.NODE_ENV !== 'production' || new URLSearchParams(window.location.search).has('capture')) window.__title = scene;
      if (still) {
        scene.still();
        window.addEventListener('resize', onResize);
        setState('still');
      } else {
        scene.still();
        scene.start();
        setState('live');
      }
      // Warm the briefing's fighter portraits while the title is up, so they are there when it opens.
      import('@/lib/game/three/portraits').catch(() => {});
    }).catch(() => !gone && setState('poster'));
    return () => {
      gone = true;
      window.removeEventListener('resize', onResize);
      scene?.dispose();
      if (window.__title === scene) window.__title = null;
    };
  }, []);
  return (
    <div className={`titlescene ${state}`} aria-hidden="true">
      <img src="/hero-poster.jpg" alt="" className="titleposter" />
      <canvas ref={ref} className="titlecanvas" />
    </div>
  );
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
