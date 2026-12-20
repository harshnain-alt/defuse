'use client';

// The title screen's menu: How to Play, AI Lab, Settings and Practice, one tap from the title.
// Settings holds the two volume sliders (music and effects), remembered on this device.
import { useEffect, useRef, useState } from 'react';
import { audio } from '@/lib/game/audio';
import { goLandscapeFullscreen } from './ui';

function Volume({ id, label, value, onChange }) {
  return (
    <label className="vol" htmlFor={id}>
      <span>{label}</span>
      <input id={id} type="range" min="0" max="100" step="5" value={Math.round(value * 100)} onChange={(e) => onChange(Number(e.target.value) / 100)} />
      <b>{Math.round(value * 100)}%</b>
    </label>
  );
}

export function Settings() {
  const [v, setV] = useState({ music: 0.7, sfx: 0.9, muted: false });
  useEffect(() => {
    const read = () => setV({ music: audio.musicVol, sfx: audio.sfxVol, muted: audio.muted });
    read();
    return audio.subscribe(read);
  }, []);
  return (
    <div className="settings">
      <Volume id="vol-music" label="Music" value={v.music} onChange={(x) => { audio.unlock(); audio.setMusicVol(x); }} />
      <Volume id="vol-sfx" label="Effects" value={v.sfx} onChange={(x) => { audio.unlock(); audio.setSfxVol(x); audio.play('pickup'); }} />
      <label className="check">
        <input type="checkbox" checked={!v.muted} onChange={() => { audio.unlock(); audio.setMuted(!audio.muted); }} />
        <span>Sound on <span className="muted small">(M toggles it anywhere)</span></span>
      </label>
      <p className="muted small">Music and sound effects are made in the browser as you play: no downloads.</p>
    </div>
  );
}

export function TitleMenu({ view, setView, onLab, onPractice, practiceLabel, how }) {
  const box = useRef(null);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); setView(view === 'main' ? null : 'main'); } };
    window.addEventListener('keydown', key);
    box.current?.querySelector('button, input, summary')?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [view, setView]);
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches && document.fullscreenEnabled && !document.fullscreenElement;
  const title = { main: 'Menu', how: 'How to play', settings: 'Settings' }[view];
  return (
    <div className="sheetwrap" onClick={(e) => { if (e.target === e.currentTarget) setView(null); }}>
      <div className={`sheet ${view}`} role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <div className="sheethead">
          {view !== 'main' && <button className="btn ghost small" onClick={() => setView('main')}>‹ Back</button>}
          <h2>{title}</h2>
          <button className="iconbtn" aria-label="Close menu" onClick={() => setView(null)}>✕</button>
        </div>
        {view === 'main' && (
          <div className="menulist">
            <button className="btn secondary" onClick={() => setView('how')}>How to play</button>
            <button className="btn secondary" onClick={onLab}>🧪 AI Lab: see the bots adapt</button>
            <button className="btn secondary" onClick={() => setView('settings')}>Settings</button>
            <button className="btn secondary" onClick={onPractice}>{practiceLabel}</button>
            {coarse && <button className="btn secondary" onClick={goLandscapeFullscreen}>Full screen, sideways</button>}
          </div>
        )}
        {view === 'how' && <div className="sheetbody">{how}</div>}
        {view === 'settings' && <div className="sheetbody"><Settings /></div>}
      </div>
    </div>
  );
}
