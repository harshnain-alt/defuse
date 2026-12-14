'use client';

import { useEffect, useRef, useState } from 'react';
import { Engine } from '@/lib/game/engine';
import { LEVELS, START_SETTINGS, BOT_TYPES, POWERUPS } from '@/lib/game/config';

const START_LIVES = 3;

export default function Home() {
  const [screen, setScreen] = useState('welcome'); // welcome | briefing | playing | result
  const [levelIdx, setLevelIdx] = useState(0);
  const [lives, setLives] = useState(START_LIVES);
  const [total, setTotal] = useState(0);
  const [scoreBefore, setScoreBefore] = useState(0);
  const [settings, setSettings] = useState(START_SETTINGS);
  const [director, setDirector] = useState(null);
  const [result, setResult] = useState(null);
  const [coach, setCoach] = useState(null);
  const [best, setBest] = useState(0);
  const [unlocked, setUnlocked] = useState(1);
  const [runId, setRunId] = useState(0);
  const level = LEVELS[levelIdx];

  useEffect(() => {
    setBest(Number(localStorage.getItem('blast-best') || 0));
    setUnlocked(Number(localStorage.getItem('blast-unlocked') || 1));
  }, []);

  function startRun(i = 0) {
    setLevelIdx(i);
    setLives(START_LIVES);
    setTotal(0);
    setSettings(START_SETTINGS);
    setDirector(null);
    setScreen('briefing');
  }

  function play() {
    setScoreBefore(total);
    setRunId((n) => n + 1);
    setScreen('playing');
  }

  async function handleEnd(r) {
    const newTotal = total + r.score;
    setResult(r);
    setTotal(newTotal);
    setLives(r.lives);
    setCoach({ loading: true });
    setScreen('result');
    if (newTotal > best) {
      setBest(newTotal);
      localStorage.setItem('blast-best', String(newTotal));
    }
    if (r.won && levelIdx + 2 > unlocked) {
      const u = Math.min(LEVELS.length, levelIdx + 2);
      setUnlocked(u);
      localStorage.setItem('blast-unlocked', String(u));
    }
    const body = JSON.stringify({ stats: r.stats, won: r.won, level: level.n, settings });
    // AI coach (RAG over the playbook) and AI director (difficulty for the next attempt) run in parallel.
    const [c, d] = await Promise.allSettled([
      fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((x) => x.json()),
      fetch('/api/director', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((x) => x.json()),
    ]);
    setCoach(c.status === 'fulfilled' ? c.value : { tip: 'Coach is offline. Stay near the middle and keep moving!' });
    if (d.status === 'fulfilled' && d.value.settings) {
      setSettings(d.value.settings);
      setDirector({ message: d.value.message, source: d.value.source });
    }
  }

  function nextLevel() {
    setLevelIdx((i) => i + 1);
    setScreen('briefing');
  }

  function retryLevel() {
    setTotal(scoreBefore);
    setLives(START_LIVES);
    setScreen('briefing');
  }

  if (screen === 'playing') {
    return <GameView key={runId} level={level} settings={settings} lives={lives} onEnd={handleEnd} onQuit={() => setScreen('welcome')} />;
  }

  return (
    <main className="menu">
      {screen === 'welcome' && (
        <div className="panel">
          <h1 className="logo">BLAST<span>ARENA</span></h1>
          <p className="tag">Throw bombs. Throw punches. Knock the AI bots off the arena.</p>
          <div className="card">
            <h3>How to play</h3>
            <ul>
              <li>You're a recruit at the Bomb Squad academy. Beat the AI bots in <b>3 arenas</b> to graduate.</li>
              <li>Knock bots out by draining their health, or <b>throw them off the edge</b> (ring out).</li>
              <li>You have <b>3 lives</b> for the whole run. Falling off or running out of health costs a life.</li>
              <li>Clear every bot before the <b>timer</b> runs out.</li>
              <li>Grab crates for power-ups: {Object.values(POWERUPS).map((p) => `${p.icon} ${p.label}`).join(', ')}.</li>
              <li>Points for damage, knockouts, power-ups, time left and lives left. Beat your best score!</li>
            </ul>
          </div>
          <div className="card two">
            <div>
              <h3>💻 Keyboard</h3>
              <p><kbd>W A S D</kbd> / arrows: move<br /><kbd>Space</kbd> / <kbd>J</kbd>: throw bomb<br /><kbd>K</kbd> / <kbd>Shift</kbd>: punch<br /><kbd>P</kbd>: pause</p>
            </div>
            <div>
              <h3>📱 Phone</h3>
              <p>Left thumb: joystick to move<br />💣 button: throw bomb<br />👊 button: punch<br />Turn your phone sideways for a bigger view.</p>
            </div>
          </div>
          <div className="card">
            <h3>🤖 The AI in this game</h3>
            <ul>
              <li><b>AI bots</b> chase you, aim ahead of where you're running, dodge bombs, grab power-ups and avoid the edge.</li>
              <li><b>AI director</b> watches how you play and tunes the bots' aim, speed and aggression for the next level.</li>
              <li><b>AI coach</b> reads your stats, finds the right advice in a strategy playbook (RAG) and gives you a tip after every level.</li>
            </ul>
          </div>
          <p className="muted">Best score on this device: <b>{best}</b></p>
          <button className="btn" onClick={() => startRun(0)}>▶ Start</button>
          {unlocked > 1 && (
            <div className="row">
              {LEVELS.slice(0, unlocked).map((l, i) => (
                <button key={l.name} className="btn secondary" onClick={() => startRun(i)}>Level {i + 1}: {l.name}</button>
              ))}
            </div>
          )}
        </div>
      )}

      {screen === 'briefing' && (
        <div className="panel">
          <p className="muted">LEVEL {level.n} OF {LEVELS.length}</p>
          <h2>{level.name}</h2>
          <div className="card">{level.story}</div>
          <div className="card">
            <h3>Opponents</h3>
            <div className="bots">
              {level.bots.map((b) => (
                <div key={b.name} className="bot">
                  <span className="dot" style={{ background: BOT_TYPES[b.type].color }} />
                  <b>{b.name}</b> <span className="muted">{BOT_TYPES[b.type].label}</span>
                </div>
              ))}
            </div>
            <p className="muted">Time: {Math.floor(level.time / 60)}:{String(level.time % 60).padStart(2, '0')} · Lives: {'❤️'.repeat(lives)}</p>
          </div>
          {director && (
            <div className="card ai">
              <h3>🤖 AI director</h3>
              <p>{director.message}</p>
              <p className="muted small">
                Bot aim {Math.round(settings.botAccuracy * 100)}% · aggression {Math.round(settings.botAggression * 100)}% · speed ×{settings.botSpeed.toFixed(2)} · reaction {settings.reaction.toFixed(2)}s · crate every {Math.round(settings.powerupEvery)}s
                {director.source === 'rules' ? ' · (rule mode, Gemini offline)' : ''}
              </p>
            </div>
          )}
          <button className="btn" onClick={play}>Fight!</button>
          <button className="btn secondary" onClick={() => setScreen('welcome')}>Home</button>
        </div>
      )}

      {screen === 'result' && result && (
        <div className="panel">
          {(() => {
            const last = levelIdx === LEVELS.length - 1;
            const victory = result.won && last;
            return (
              <>
                <h1 className="logo" style={{ color: result.won ? '#2ecc71' : '#ff6b6b' }}>
                  {victory ? 'GRADUATED!' : result.won ? 'LEVEL CLEAR' : 'DEFEATED'}
                </h1>
                <p className="tag">{victory ? 'You beat every arena. Welcome to the Bomb Squad.' : result.reason}</p>
                <div className="card stats">
                  <div><span>Bots knocked out</span><b>{result.stats.kos}</b></div>
                  <div><span>Damage dealt</span><b>{result.stats.damageDealt}</b></div>
                  <div><span>Bomb hits / thrown</span><b>{result.stats.bombHits} / {result.stats.bombsThrown}</b></div>
                  <div><span>Punch hits</span><b>{result.stats.punchHits}</b></div>
                  <div><span>Falls</span><b>{result.stats.falls}</b></div>
                  <div><span>Power-ups</span><b>{result.stats.powerups}</b></div>
                  {result.won && <div><span>Time bonus</span><b>+{result.timeBonus}</b></div>}
                  {result.won && <div><span>Lives bonus</span><b>+{result.livesBonus}</b></div>}
                  <div className="totalrow"><span>Level score</span><b>{result.score}</b></div>
                  <div className="totalrow"><span>Total score</span><b>{total}</b></div>
                </div>
                <div className="card ai">
                  <h3>🧠 AI coach</h3>
                  {coach?.loading ? <p className="muted">Reading your stats…</p> : (
                    <>
                      <p>{coach?.tip}</p>
                      {coach?.sources?.length > 0 && <p className="muted small">From the playbook: {coach.sources.join(' · ')}{coach.source === 'playbook' ? ' (Gemini offline, showing playbook text)' : ''}</p>}
                    </>
                  )}
                </div>
                <p className="muted">Best score: <b>{Math.max(best, total)}</b></p>
                {result.won && !last && <button className="btn" onClick={nextLevel}>Next level →</button>}
                {!result.won && <button className="btn" onClick={retryLevel}>Retry level</button>}
                <button className={victory ? 'btn' : 'btn secondary'} onClick={() => startRun(0)}>{victory ? 'Play again' : 'Restart from level 1'}</button>
                <button className="btn secondary" onClick={() => setScreen('welcome')}>Home</button>
              </>
            );
          })()}
        </div>
      )}
    </main>
  );
}

function GameView({ level, settings, lives, onEnd, onQuit }) {
  const canvasRef = useRef(null);
  const engRef = useRef(null);
  const knobRef = useRef(null);
  const baseRef = useRef(null);
  const joyPointer = useRef(null);
  const [paused, setPaused] = useState(false);
  const [touch, setTouch] = useState(false);

  function togglePause() {
    const e = engRef.current;
    if (!e || e.over) return;
    e.setPaused(!e.paused);
    setPaused(e.paused);
  }

  useEffect(() => {
    setTouch(window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const eng = new Engine(canvasRef.current, { level, settings, lives, onEnd, onPause: togglePause });
    engRef.current = eng;
    eng.start();
    return () => eng.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function joyMove(e) {
    if (joyPointer.current !== e.pointerId) return;
    const rect = baseRef.current.getBoundingClientRect();
    const R = rect.width / 2;
    let dx = e.clientX - (rect.left + R);
    let dy = e.clientY - (rect.top + R);
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
    knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    const eng = engRef.current;
    eng.input.mx = dx / R;
    eng.input.my = dy / R;
  }
  function joyDown(e) {
    joyPointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    joyMove(e);
  }
  function joyUp(e) {
    if (joyPointer.current !== e.pointerId) return;
    joyPointer.current = null;
    knobRef.current.style.transform = 'translate(0,0)';
    engRef.current.input.mx = 0;
    engRef.current.input.my = 0;
  }
  const press = (key) => (e) => {
    e.preventDefault();
    engRef.current.input[key] = true;
  };

  return (
    <main className="game">
      <canvas ref={canvasRef} className="canvas" />
      <button className="pausebtn" onClick={togglePause} aria-label="pause">{paused ? '▶' : '⏸'}</button>
      {paused && (
        <div className="pausemenu">
          <button className="btn" onClick={togglePause}>Resume</button>
          <button className="btn secondary" onClick={onQuit}>Quit to menu</button>
        </div>
      )}
      {touch ? (
        <>
          <div className="joy" ref={baseRef} onPointerDown={joyDown} onPointerMove={joyMove} onPointerUp={joyUp} onPointerCancel={joyUp}>
            <div className="knob" ref={knobRef} />
          </div>
          <div className="actions">
            <button className="act punch" onPointerDown={press('punch')}>👊</button>
            <button className="act bomb" onPointerDown={press('bomb')}>💣</button>
          </div>
        </>
      ) : (
        <div className="keyhint">Move: WASD / arrows · Bomb: Space or J · Punch: K or Shift · Pause: P</div>
      )}
    </main>
  );
}
