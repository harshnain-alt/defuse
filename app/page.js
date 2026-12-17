'use client';

import { useEffect, useRef, useState } from 'react';
import { Engine } from '@/lib/game/engine';
import { InputManager, controls } from '@/lib/game/input';
import { PRACTICE_STEPS } from '@/lib/game/practice';
import { LEVELS, START_SETTINGS, BOT_TYPES, POWERUPS } from '@/lib/game/config';
import { audio } from '@/lib/game/audio';
import { themeFor } from '@/lib/game/arenas';
import { Portrait, HeroScene, MuteButton, FullscreenButton, RotatePrompt, useLandscapePrompt } from './ui';

const START_LIVES = 3;
const DEVICE_NAME = { keyboard: 'keyboard', touch: 'touch controls', gamepad: 'a controller' };
const DEVICE_CHIP = { keyboard: '⌨️ Keyboard', touch: '📱 Touch', gamepad: '🎮 Controller' };
const FAMILY_NAME = { xbox: 'Xbox-style', playstation: 'PlayStation-style', nintendo: 'Nintendo-style' };

function readPractice() {
  try {
    return JSON.parse(localStorage.getItem('blast-practice') || '{}') || {};
  } catch {
    return {};
  }
}

export default function Home() {
  const [screen, setScreen] = useState('welcome'); // welcome | briefing | practice | playing | result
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
  const [practiceDone, setPracticeDone] = useState({});
  const [dev, setDev] = useState({ device: 'keyboard', family: 'generic', padConnected: false, notice: null });
  const inputRef = useRef(null);
  const level = LEVELS[levelIdx];

  useEffect(() => {
    setBest(Number(localStorage.getItem('blast-best') || 0));
    setUnlocked(Number(localStorage.getItem('blast-unlocked') || 1));
    setPracticeDone(readPractice());
    const m = new InputManager();
    inputRef.current = m;
    m.attach();
    setDev(m.snapshot());
    const off = m.subscribe(setDev);
    return () => {
      off();
      m.detach();
    };
  }, []);

  useEffect(() => {
    document.body.dataset.input = dev.device;
    if (dev.device === 'gamepad') audio.unlock();
  }, [dev.device]);

  // Sound starts on the first gesture. Every menu button gives a confirm click (its visible
  // equivalent is the screen change). A hidden tab suspends all audio.
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') window.__audio = audio; // dev-only handle for automated checks
    const unlock = (e) => {
      audio.unlock();
      if (e.type === 'keydown' && e.code === 'KeyM' && !e.repeat) audio.setMuted(!audio.muted);
    };
    const click = (e) => {
      if (e.target.closest?.('.btn')) audio.play('confirm');
    };
    const vis = () => audio.setHidden(document.hidden);
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('click', click, true);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  const rotate = useLandscapePrompt();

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

  function startPractice() {
    setRunId((n) => n + 1);
    setScreen('practice');
  }

  // Briefing buttons ignore the press that switched devices, so a new device always sees the practice offer.
  const guarded = (fn) => () => {
    if (inputRef.current?.justSwitched()) return;
    fn();
  };

  function practiceFinished() {
    const d = inputRef.current?.device || dev.device;
    const next = { ...readPractice(), [d]: true };
    localStorage.setItem('blast-practice', JSON.stringify(next));
    setPracticeDone(next);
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

  if (screen === 'playing' || screen === 'practice') {
    return (
      <GameView
        key={runId}
        practice={screen === 'practice'}
        level={level}
        settings={settings}
        lives={lives}
        input={inputRef.current}
        dev={dev}
        onEnd={handleEnd}
        onQuit={() => setScreen('welcome')}
        onPracticeDone={practiceFinished}
        onReady={play}
        onReplay={startPractice}
        rotate={rotate}
      />
    );
  }

  const c = controls(dev.device, dev.family);
  const anyPractice = Object.keys(practiceDone).length > 0;
  const needPractice = !practiceDone[dev.device];
  const returning = anyPractice || best > 0;
  const chip = (
    <p className="devchip">
      Playing with: <b>{DEVICE_CHIP[dev.device]}{dev.device === 'gamepad' && FAMILY_NAME[dev.family] ? ` (${FAMILY_NAME[dev.family]})` : ''}</b>
      <span className="muted small"> · switches to whatever you use</span>
    </p>
  );
  const topbar = (
    <div className="topbar">
      <FullscreenButton />
      <MuteButton />
    </div>
  );
  const prompt = rotate.show && <RotatePrompt onContinue={rotate.dismiss} />;

  return (
    <main className={`menu theme-${screen === 'welcome' ? 'home' : themeFor(level).ambience}`}>
      {topbar}
      {prompt}
      {screen === 'welcome' && (
        <div className="landing">
          <section className="hero">
            <div className="herostage" aria-label="The teal recruit faces Rusty and Pinky on the edge of the Training Yard">
              <HeroScene />
            </div>
            <div className="cta">
              <h1 className="logo">BLAST<span>ARENA</span></h1>
              <p className="objective">Clear three arenas to graduate.</p>
              <button className="btn play" autoFocus onClick={() => startRun(0)}>▶ Play</button>
              {returning ? (
                <button className="btn secondary" onClick={() => { startRun(0); startPractice(); }}>Replay Practice</button>
              ) : (
                <p className="muted small">First time? Play starts with a short briefing and a 40-second practice.</p>
              )}
              {unlocked > 1 && (
                <div className="row levels">
                  {LEVELS.slice(1, unlocked).map((l, i) => (
                    <button key={l.name} className="btn secondary small" onClick={() => startRun(i + 1)}>Level {i + 2}: {l.name}</button>
                  ))}
                </div>
              )}
              <p className="muted small">{best > 0 ? <>Best score <b>{best}</b> · </> : null}<a href="#info" className="morelink">How to play, scoring and the AI ↓</a></p>
            </div>
          </section>

          <section id="info" className="panel info">
            <div className="card ctl">
              <h3>Your controls: {DEVICE_CHIP[dev.device]}</h3>
              <ControlsFor device={dev.device} c={c} />
              <details>
                <summary>Other devices</summary>
                <div className="three">
                  {['keyboard', 'touch', 'gamepad'].filter((d) => d !== dev.device).map((d) => (
                    <div key={d}><h4>{DEVICE_CHIP[d]}</h4><ControlsFor device={d} c={controls(d, 'generic')} /></div>
                  ))}
                </div>
              </details>
            </div>
            <div className="card">
              <h3>Rules</h3>
              <ul>
                <li>You're a recruit at the Bomb Squad academy. Beat the AI bots in <b>3 arenas</b>: Training Yard, Rooftop and Volcano.</li>
                <li>Knock bots out by draining their health, or <b>knock them off the edge</b> (ring-out).</li>
                <li>Clear every bot before the <b>timer</b> runs out.</li>
                <li>Watch for the <b>!</b> above a bot: it's about to punch or throw. A red circle on the floor shows where a bomb will blow.</li>
                <li>Crates give power-ups: {Object.values(POWERUPS).map((p) => `${p.icon} ${p.label}`).join(', ')}.</li>
              </ul>
            </div>
            <div className="card two">
              <div>
                <h3>Lives</h3>
                <p><b>3 lives</b> for the whole run. Falling off or running out of health costs one. Lose them all and you can retry the level.</p>
              </div>
              <div>
                <h3>Scoring</h3>
                <p>Points for damage, knockouts and ring-outs, power-ups, time left and lives left. Beat your best score.</p>
              </div>
            </div>
            <div className="card ai">
              <h3>🤖 The AI in this game</h3>
              <ul>
                <li><b>AI bots</b> chase you, aim ahead of where you're running, dodge bombs, grab power-ups and avoid the edge.</li>
                <li><b>AI director</b> watches how you play and tunes the bots' aim, speed and aggression for the next level.</li>
                <li><b>AI coach</b> reads your stats, finds the right advice in a strategy playbook (RAG) and gives you a tip after every level.</li>
              </ul>
            </div>
            {chip}
          </section>
        </div>
      )}

      {screen === 'briefing' && (
        <div className="panel split">
          <div className="col">
            <p className="muted">LEVEL {level.n} OF {LEVELS.length}</p>
            <h2>{level.name}</h2>
            <p className="story">{level.story}</p>
            <div className="foes">
              <div className="foe you">
                <Portrait kind="recruit" />
                <b>You</b>
                <span className="muted small">Recruit</span>
              </div>
              <span className="vs">VS</span>
              {level.bots.map((b) => (
                <div key={b.name} className="foe" title={BOT_TYPES[b.type].blurb}>
                  <Portrait kind={b.type} pose="windup" />
                  <b>{b.name}</b>
                  <span className="muted small">{BOT_TYPES[b.type].label}</span>
                  <span className="blurb">{BOT_TYPES[b.type].blurb}</span>
                </div>
              ))}
            </div>
            <p className="muted small">Time {Math.floor(level.time / 60)}:{String(level.time % 60).padStart(2, '0')} · Lives {'❤️'.repeat(lives)}</p>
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
          </div>
          <div className="col actionscol">
            {needPractice ? (
              <>
                <div className="card practiceoffer">
                  <h3>🎯 Practice first ({DEVICE_NAME[dev.device]})</h3>
                  <p>About 40 seconds with a dummy. No clock, no lives lost, no score.</p>
                </div>
                <button key="p1" className="btn" autoFocus onClick={guarded(startPractice)}>Start Practice</button>
                <button key="p2" className="btn secondary" onClick={guarded(play)}>Skip practice, fight now</button>
              </>
            ) : (
              <>
                <button key="f1" className="btn" autoFocus onClick={guarded(play)}>Fight!</button>
                <button key="f2" className="btn secondary" onClick={guarded(startPractice)}>Replay practice</button>
              </>
            )}
            <button className="btn secondary" onClick={() => setScreen('welcome')}>Home</button>
            {chip}
            <p className="muted small">Confirm: {c.confirm}</p>
          </div>
        </div>
      )}

      {screen === 'result' && result && (() => {
        const last = levelIdx === LEVELS.length - 1;
        const victory = result.won && last;
        return (
          <div className="panel split">
            <div className="col">
              <div className="resulthead">
                <Portrait kind="recruit" pose={result.won ? 'victory' : 'defeat'} />
                <div>
                  <h1 className="logo result" style={{ color: result.won ? '#2ecc71' : '#ff6b6b' }}>
                    {victory ? 'GRADUATED!' : result.won ? 'LEVEL CLEAR' : 'DEFEATED'}
                  </h1>
                  <p className="tag">{victory ? 'You beat every arena. Welcome to the Bomb Squad.' : result.reason}</p>
                </div>
              </div>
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
            </div>
            <div className="col actionscol">
              {result.won && !last && <button className="btn" autoFocus onClick={nextLevel}>Next level →</button>}
              {!result.won && <button className="btn" autoFocus onClick={retryLevel}>Retry level</button>}
              <button className={victory ? 'btn' : 'btn secondary'} autoFocus={victory} onClick={() => startRun(0)}>{victory ? 'Play again' : 'Restart from level 1'}</button>
              <button className="btn secondary" onClick={() => setScreen('welcome')}>Home</button>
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
            </div>
          </div>
        );
      })()}
    </main>
  );
}

function ControlsFor({ device, c }) {
  if (device === 'touch') {
    return <p>Left thumb: joystick to move · <b>💣</b> bomb · <b>👊</b> punch · <b>⏸</b> pause. Hold the phone sideways.</p>;
  }
  if (device === 'gamepad') {
    return <p>Move: {c.move} · Bomb: {c.bomb} · Punch: {c.punch} · Pause: {c.pause} · Menus: D-pad + {c.confirm}</p>;
  }
  return <p><kbd>W A S D</kbd> / arrows: move · <kbd>Space</kbd> / <kbd>J</kbd>: bomb · <kbd>K</kbd> / <kbd>Shift</kbd>: punch · <kbd>P</kbd> / <kbd>Esc</kbd>: pause · Menus: <kbd>Tab</kbd>/arrows + <kbd>Enter</kbd></p>;
}

function practiceText(id, c) {
  const k = (t) => <kbd>{t}</kbd>;
  switch (id) {
    case 'move': return <>Walk onto the <b className="yel">yellow marker</b>. Move: {k(c.move)}</>;
    case 'punch': return <>Walk up to the dummy and <b>punch</b> it: {k(c.punch)}</>;
    case 'throw': return <>Stay on the yellow spot and <b>throw a bomb</b> at the dummy: {k(c.bomb)}</>;
    case 'dodge': return <>This bomb is about to blow! <b className="red">Get out of the red circle</b>: {k(c.move)}</>;
    case 'ringout': return <>The dummy is weak. <b>Punch it over the striped edge</b> for a ring-out: {k(c.punch)}</>;
    default: return null;
  }
}

function GameView({ practice, level, settings, lives, input, dev, onEnd, onQuit, onPracticeDone, onReady, onReplay, rotate }) {
  const canvasRef = useRef(null);
  const engRef = useRef(null);
  const knobRef = useRef(null);
  const baseRef = useRef(null);
  const joyPointer = useRef(null);
  const [paused, setPaused] = useState(false);
  const [prac, setPrac] = useState(null);
  const reported = useRef(false);
  const probeRef = useRef(null);
  const promptPaused = useRef(false);

  function setPause(p) {
    const e = engRef.current;
    if (!e || e.over || e.practice?.done || e.paused === p) return;
    e.setPaused(p);
    setPaused(p);
    audio.setGamePaused(p);
    input.setMode(p ? 'menu' : 'game');
  }
  function togglePause() {
    const e = engRef.current;
    if (e) setPause(!e.paused);
  }

  useEffect(() => {
    const lv = practice ? LEVELS[0] : level;
    const eng = new Engine(canvasRef.current, {
      level: lv, settings, lives, onEnd, input, practice, onPractice: setPrac,
      onEvent: (name) => audio.play(name),
    });
    engRef.current = eng;
    if (process.env.NODE_ENV !== 'production') window.__eng = eng; // dev-only handle for automated checks
    audio.setGamePaused(false);
    audio.ambience(themeFor(lv).ambience);

    // Safe areas (notch, home bar) measured from CSS env() so the canvas HUD stays clear of them.
    // A rotation lets go of every held input so the fighter does not keep walking.
    let wasLandscape = window.innerWidth > window.innerHeight;
    const measure = () => {
      const cs = probeRef.current && getComputedStyle(probeRef.current);
      if (cs) eng.insets = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
      measureControls();
      const land = window.innerWidth > window.innerHeight;
      if (land !== wasLandscape) {
        wasLandscape = land;
        input.onBlur();
        joyPointer.current = null;
        if (knobRef.current) knobRef.current.style.transform = 'translate(0,0)';
      }
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    const vis = () => {
      if (document.hidden) setPause(true); // backgrounded: pause the fight
    };
    document.addEventListener('visibilitychange', vis);
    input.onPause = togglePause;
    input.onPadLost = () => {
      if (!eng.paused && !eng.over && !eng.practice?.done) togglePause();
    };
    input.setMode('game');
    eng.start();
    return () => {
      eng.stop();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      document.removeEventListener('visibilitychange', vis);
      audio.ambience(null);
      audio.setGamePaused(false);
      input.onPause = null;
      input.onPadLost = null;
      input.clearTouch();
      input.setMode('menu');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Practice step cleared: chime (the banner's green ✓ is the visible equivalent).
  useEffect(() => {
    if (prac?.status === 'success') audio.play('success');
  }, [prac?.status, prac?.step]);

  // Upright phone mid-game: pause behind the rotate prompt, resume when it goes away.
  useEffect(() => {
    const e = engRef.current;
    if (!e) return;
    if (rotate.show && !e.paused && !e.over && !e.practice?.done) {
      promptPaused.current = true;
      setPause(true);
    } else if (!rotate.show && promptPaused.current) {
      promptPaused.current = false;
      setPause(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotate.show]);

  // Practice finished: remember it for this device and hand the controls to the menu.
  useEffect(() => {
    if (!prac?.done || reported.current) return;
    reported.current = true;
    input.onPause = null;
    input.setMode('menu');
    onPracticeDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prac?.done]);

  // If the touch controls disappear (player switched device), let go of the joystick.
  useEffect(() => {
    if (dev.device !== 'touch') {
      joyPointer.current = null;
      if (knobRef.current) knobRef.current.style.transform = 'translate(0,0)';
    }
  }, [dev.device]);

  // Tell the engine how much width the thumb controls use, so the arena edge is never under a thumb.
  function measureControls() {
    const eng = engRef.current;
    if (!eng) return;
    const j = baseRef.current?.getBoundingClientRect();
    const a = document.querySelector('.game .actions')?.getBoundingClientRect();
    eng.reserve = j && a && window.innerWidth > window.innerHeight
      ? { l: j.right + 6, r: window.innerWidth - a.left + 6 }
      : { l: 0, r: 0 };
  }
  useEffect(() => {
    measureControls();
  }, [dev.device]);

  function joyMove(e) {
    if (joyPointer.current !== e.pointerId) return;
    const rect = baseRef.current.getBoundingClientRect();
    const R = rect.width / 2;
    let dx = e.clientX - (rect.left + R);
    let dy = e.clientY - (rect.top + R);
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
    knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    input.setTouchMove(dx / R, dy / R);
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
    input.setTouchMove(0, 0);
  }
  const press = (action) => (e) => {
    e.preventDefault();
    input.press(action);
  };

  const c = controls(dev.device, dev.family);
  const touch = dev.device === 'touch';
  const padLost = dev.device === 'gamepad' && dev.notice === 'disconnected';

  return (
    <main className="game">
      <canvas ref={canvasRef} className="canvas" />
      <div ref={probeRef} className="safeprobe" aria-hidden="true" />
      <button className="pausebtn" tabIndex={-1} onClick={togglePause} aria-label="pause">{paused ? '▶' : '⏸'}</button>
      <MuteButton className="gamemute" />

      {practice && prac && !prac.done && (
        <div className={`coachbar${prac.status === 'success' ? ' ok' : ''}`} role="status" aria-live="polite">
          <p className="steprow">
            <span className="stepchip">PRACTICE {prac.step + 1}/{PRACTICE_STEPS.length}</span>
            {prac.status === 'success' && <span className="okchip">✓ Nice!</span>}
          </p>
          <p className="instr">{practiceText(prac.id, c)}</p>
          {prac.hint && <p className="hint">💡 {prac.hint}</p>}
        </div>
      )}

      {practice && prac?.done && (
        <div className="pausemenu done">
          <h2>Practice complete!</h2>
          <p className="muted">You can move, punch, throw, dodge and ring out. The real Training Yard has a 2-minute clock, 3 lives and two AI bots.</p>
          <button className="btn" autoFocus onClick={onReady}>Ready to Fight</button>
          <button className="btn secondary" onClick={onReplay}>Replay Practice</button>
        </div>
      )}

      {rotate.show && <RotatePrompt onContinue={rotate.dismiss} />}

      {paused && !rotate.show && (
        <div className="pausemenu">
          {padLost && <p className="padnotice">🎮 Controller disconnected. Reconnect it, or carry on with keyboard or touch.</p>}
          <button className="btn" autoFocus onClick={togglePause}>Resume</button>
          <button className="btn secondary" onClick={onQuit}>Quit to menu</button>
        </div>
      )}

      {touch ? (
        <>
          <div className="joy" ref={baseRef} onPointerDown={joyDown} onPointerMove={joyMove} onPointerUp={joyUp} onPointerCancel={joyUp}>
            <div className="knob" ref={knobRef} />
          </div>
          <div className="actions">
            <button className="act punch" tabIndex={-1} aria-label="punch" onPointerDown={press('punch')}>👊</button>
            <button className="act bomb" tabIndex={-1} aria-label="bomb" onPointerDown={press('bomb')}>💣</button>
          </div>
        </>
      ) : (
        !practice && (
          <div className="keyhint">
            {dev.device === 'keyboard' ? (
              <><span>Move: WASD / arrows</span><span>Bomb: Space / J</span><span>Punch: K / Shift</span><span>Pause: P · Mute: M</span></>
            ) : (
              <><span>Move: {c.move}</span><span>Bomb: {c.bomb}</span><span>Punch: {c.punch}</span><span>Pause: {c.pause}</span></>
            )}
          </div>
        )
      )}
    </main>
  );
}
