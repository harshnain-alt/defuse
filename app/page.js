'use client';

import { useEffect, useRef, useState } from 'react';
import { makeBomb, bombSolved, releaseDigit, SYMBOLS } from '@/lib/bomb';

const LEVELS = [
  {
    name: 'Metro Station', time: 180, persona: 'veteran', expert: 'Major Rao (Veteran)',
    modules: ['wires'], wires: [3, 4], msgLimit: null, mult: 1,
    briefing: 'Rush hour at Rajiv Chowk Metro. A suspicious bag was found on platform 2. It has a simple wires module. Major Rao is on the radio and has the manual. Describe what you see and he will guide you.',
  },
  {
    name: 'Cricket Stadium', time: 150, persona: 'rookie', expert: 'Constable Arjun (Rookie)',
    modules: ['wires', 'button'], wires: [4, 5], msgLimit: null, mult: 2,
    briefing: 'Under the stands at the stadium, 40,000 fans above you. This bomb has wires and a button. Major Rao is busy, so you get Constable Arjun. It is his first day. Be clear and patient.',
  },
  {
    name: 'Parliament', time: 120, persona: 'mole', expert: 'Agent K',
    modules: ['wires', 'button', 'keypad'], wires: [5, 6], msgLimit: 8, mult: 3,
    briefing: 'The big one. Wires, a button and a symbol keypad. Agent K is your expert, but intel says there is a mole in the squad. Some of the advice may be wrong on purpose. Use "Show rule" to check, and you only get 8 radio calls.',
  },
];

const STRIKES_MAX = 3;
const CHIPS_FULL = ['wires', 'button', 'symbols', 'red', 'blue', 'yellow', 'white', 'black', 'first', 'last', 'top', 'it says', 'what next?'];
const CHIPS_FEW = ['red', 'blue', 'yellow', 'white', 'black'];
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

export default function Game() {
  const [screen, setScreen] = useState('welcome'); // welcome | briefing | playing | levelWon | gameOver | victory
  const [levelIdx, setLevelIdx] = useState(0);
  const [bomb, setBomb] = useState(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const [score, setScore] = useState(0);
  const [scoreAtStart, setScoreAtStart] = useState(0);
  const [levelScore, setLevelScore] = useState(null);
  const [chat, setChat] = useState([]);
  const [input, setInput] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [msgsUsed, setMsgsUsed] = useState(0);
  const [lastRules, setLastRules] = useState([]);
  const [showRules, setShowRules] = useState(false);
  const [best, setBest] = useState(0);
  const [unlocked, setUnlocked] = useState(1);
  const [flash, setFlash] = useState('');
  const [endReason, setEndReason] = useState('');
  const timeRef = useRef(0);
  const msgsEnd = useRef(null);
  const level = LEVELS[levelIdx];

  useEffect(() => {
    setBest(Number(localStorage.getItem('defuse-best') || 0));
    setUnlocked(Number(localStorage.getItem('defuse-unlocked') || 1));
  }, []);

  // Countdown. Paused while waiting for the expert's reply.
  useEffect(() => {
    if (screen !== 'playing' || waiting) return;
    const id = setInterval(() => {
      setTimeLeft((t) => {
        const n = Math.max(0, t - 1);
        timeRef.current = n;
        return n;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [screen, waiting]);

  useEffect(() => {
    if (screen === 'playing' && timeLeft <= 0) lose('The timer hit 0:00. The bomb exploded.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, screen]);

  useEffect(() => {
    msgsEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat, waiting]);

  // ---------- helpers ----------
  const sys = (text) => setChat((c) => [...c, { role: 'system', text }]);
  function flashIt(kind) {
    setFlash(kind);
    setTimeout(() => setFlash(''), 450);
  }
  function saveBest(total) {
    if (total > best) {
      setBest(total);
      localStorage.setItem('defuse-best', String(total));
    }
  }
  function unlock(n) {
    if (n > unlocked) {
      setUnlocked(n);
      localStorage.setItem('defuse-unlocked', String(n));
    }
  }

  // ---------- flow ----------
  function startRun(fromLevel = 0) {
    setLevelIdx(fromLevel);
    setScore(0);
    setStrikes(0);
    setScreen('briefing');
  }
  function beginLevel() {
    const b = makeBomb(level);
    setBomb(b);
    setTimeLeft(level.time);
    timeRef.current = level.time;
    setMsgsUsed(0);
    setLastRules([]);
    setInput('');
    setScoreAtStart(score);
    setChat([{ role: 'system', text: `Radio connected to ${level.expert}. This bomb has: ${Object.keys(b).join(', ')}.` }]);
    setScreen('playing');
  }
  function nextLevel() {
    setLevelIdx((i) => i + 1);
    setScreen('briefing');
  }
  function retryLevel() {
    setScore(scoreAtStart);
    setStrikes(0);
    setScreen('briefing');
  }
  function lose(reason) {
    setEndReason(reason);
    saveBest(score);
    setScreen('gameOver');
  }
  function winLevel(finalBomb) {
    const modulePts = Object.keys(finalBomb).length * 100;
    const timePts = timeRef.current * 2;
    const msgPts = Math.max(0, 10 - msgsUsed) * 10;
    const total = (modulePts + timePts + msgPts) * level.mult;
    setLevelScore({ modulePts, timePts, msgPts, mult: level.mult, total });
    const newScore = score + total;
    setScore(newScore);
    unlock(Math.min(LEVELS.length, levelIdx + 2));
    if (levelIdx === LEVELS.length - 1) {
      saveBest(newScore);
      setScreen('victory');
    } else {
      setScreen('levelWon');
    }
  }
  function addStrike(reason) {
    const s = strikes + 1;
    setStrikes(s);
    flashIt('strike');
    sys(`STRIKE ${s}/${STRIKES_MAX}: ${reason}`);
    if (s >= STRIKES_MAX) lose('Three strikes. The bomb exploded.');
  }
  function updateModule(name, patch, doneMsg) {
    const nb = { ...bomb, [name]: { ...bomb[name], ...patch } };
    setBomb(nb);
    if (patch.solved) {
      flashIt('good');
      sys(doneMsg);
      if (bombSolved(nb)) winLevel(nb);
    }
  }

  // ---------- module actions (the rule engine in lib/bomb.js decides right or wrong) ----------
  function cutWire(i) {
    const w = bomb.wires;
    if (w.solved || w.cut.includes(i)) return;
    const cut = [...w.cut, i];
    if (i === w.solution) updateModule('wires', { cut, solved: true }, 'Wires module defused.');
    else {
      updateModule('wires', { cut });
      addStrike(`Wire ${i + 1} was the wrong wire.`);
    }
  }
  function pressButton(kind) {
    const b = bomb.button;
    if (b.solved || b.holding) return;
    if (kind !== b.solution) {
      addStrike(kind === 'hold' ? 'That button needed a quick press.' : 'That button needed to be held.');
      return;
    }
    if (kind === 'press') updateModule('button', { solved: true }, 'Button module defused.');
    else updateModule('button', { holding: true });
  }
  function releaseButton() {
    const b = bomb.button;
    if (fmt(timeRef.current).includes(releaseDigit(b.strip))) {
      updateModule('button', { holding: false, solved: true }, 'Button module defused.');
    } else {
      updateModule('button', { holding: false });
      addStrike('Released at the wrong time.');
    }
  }
  function pressSymbol(s) {
    const k = bomb.keypad;
    if (k.solved || k.pressed.includes(s)) return;
    if (s === k.solution[k.pressed.length]) {
      const pressed = [...k.pressed, s];
      updateModule('keypad', { pressed, solved: pressed.length === 4 }, 'Keypad module defused.');
    } else {
      updateModule('keypad', { pressed: [] });
      addStrike('Wrong symbol order. Keypad reset.');
    }
  }

  // ---------- talking to the AI expert ----------
  async function send() {
    const msg = input.trim();
    if (!msg || waiting) return;
    if (level.msgLimit && msgsUsed >= level.msgLimit) {
      sys('No radio calls left. You are on your own.');
      return;
    }
    const history = chat.filter((c) => c.role !== 'system').map((c) => ({ role: c.role === 'user' ? 'user' : 'model', text: c.text }));
    setChat((c) => [...c, { role: 'user', text: msg }]);
    setInput('');
    setMsgsUsed((m) => m + 1);
    setWaiting(true);
    try {
      const r = await fetch('/api/expert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, history, persona: level.persona, modules: Object.keys(bomb) }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Radio error');
      setChat((c) => [...c, { role: 'expert', text: data.reply, who: data.expert }]);
      setLastRules(data.rules || []);
    } catch (e) {
      setChat((c) => [...c, { role: 'system', text: e.message }]);
      setMsgsUsed((m) => Math.max(0, m - 1));
    } finally {
      setWaiting(false);
    }
  }
  function openRules() {
    if (!lastRules.length) {
      sys('Ask the expert something first, then you can check the rule they used.');
      return;
    }
    setTimeLeft((t) => {
      const n = Math.max(0, t - 5);
      timeRef.current = n;
      return n;
    });
    setShowRules(true);
  }
  const addChip = (w) => setInput((v) => (v ? v + ' ' : '') + w);

  // ---------- screens ----------
  if (screen === 'welcome') {
    return (
      <main className="app">
        <div className="screen">
          <h1>DEFUSE</h1>
          <p className="tag">You can see the bomb. Your AI partner has the manual.</p>
          <div className="card">
            <b>How to play</b>
            <ul>
              <li>You see the bomb but you have <b>no manual</b>.</li>
              <li>Your AI expert has the manual but <b>can't see the bomb</b>.</li>
              <li>Describe what you see in the chat (type, or tap the word chips). The expert tells you what to do.</li>
              <li>Tap wires to cut them, use the button, tap symbols in order.</li>
              <li><b>3 strikes</b> for the whole run. Timer hits 0:00 = boom.</li>
              <li>The timer pauses while the expert is replying.</li>
              <li>3 levels. Each one is harder, and your expert changes. In level 3, the expert might lie.</li>
              <li><b>Show rule</b> shows the manual text the expert used (costs 5 seconds).</li>
            </ul>
          </div>
          <div className="card">
            <b>Scoring</b>
            <ul>
              <li>100 points per module + 2 per second left + a bonus for using fewer messages.</li>
              <li>Level 2 counts double, level 3 triple.</li>
            </ul>
          </div>
          <p className="muted">Best score on this phone: {best}</p>
          <button className="btn" onClick={() => startRun(0)}>Start mission</button>
          {unlocked > 1 && (
            <div className="row">
              {LEVELS.slice(0, unlocked).map((l, i) => (
                <button key={l.name} className="btn secondary" onClick={() => startRun(i)}>Level {i + 1}</button>
              ))}
            </div>
          )}
        </div>
      </main>
    );
  }

  if (screen === 'briefing') {
    return (
      <main className="app">
        <div className="screen">
          <p className="muted">LEVEL {levelIdx + 1} OF {LEVELS.length}</p>
          <h2>{level.name}</h2>
          <div className="card">{level.briefing}</div>
          <div className="card">
            Timer: <b>{fmt(level.time)}</b><br />
            Expert: <b>{level.expert}</b><br />
            Modules: <b>{level.modules.join(', ')}</b><br />
            {level.msgLimit ? <>Radio calls: <b>{level.msgLimit}</b><br /></> : null}
            Strikes left: <b>{STRIKES_MAX - strikes}</b>
          </div>
          <button className="btn" onClick={beginLevel}>Start the clock</button>
        </div>
      </main>
    );
  }

  if (screen === 'levelWon') {
    return (
      <main className="app">
        <div className="screen">
          <h2>Bomb defused ✓</h2>
          <div className="card">
            Modules: {levelScore.modulePts}<br />
            Time bonus: {levelScore.timePts}<br />
            Message bonus: {levelScore.msgPts}<br />
            Level multiplier: ×{levelScore.mult}<br />
            <b>Level score: {levelScore.total}</b>
          </div>
          <p className="big">Total: {score}</p>
          <button className="btn" onClick={nextLevel}>Next mission</button>
        </div>
      </main>
    );
  }

  if (screen === 'gameOver' || screen === 'victory') {
    const won = screen === 'victory';
    return (
      <main className="app">
        <div className="screen">
          <h1 style={{ color: won ? '#2fbf71' : '#ff5a36' }}>{won ? 'YOU WIN' : 'BOOM'}</h1>
          <p className="tag">{won ? 'All three bombs defused. The city is safe.' : endReason}</p>
          <p className="big">Score: {score}</p>
          <p className="muted">Best on this phone: {Math.max(best, score)}</p>
          {!won && <button className="btn" onClick={retryLevel}>Retry this level</button>}
          <button className={won ? 'btn' : 'btn secondary'} onClick={() => startRun(0)}>Play again from level 1</button>
          <button className="btn secondary" onClick={() => setScreen('welcome')}>Home</button>
        </div>
      </main>
    );
  }

  // ---------- playing ----------
  const chips = levelIdx === 0 ? CHIPS_FULL : CHIPS_FEW;
  const callsLeft = level.msgLimit ? level.msgLimit - msgsUsed : null;
  return (
    <main className={`app ${flash}`}>
      <div className="hud">
        <div>
          <div className="muted">L{levelIdx + 1} · {level.name}</div>
          <div>Score {score}</div>
        </div>
        <div className={`timer ${waiting ? 'paused' : ''}`}>{fmt(timeLeft)}</div>
        <div className="strikes" title="strikes">
          {Array.from({ length: STRIKES_MAX }, (_, i) => (i < strikes ? '❌' : '⚪')).join('')}
        </div>
      </div>

      <div className="bomb">
        {bomb.wires && (
          <div className={`module ${bomb.wires.solved ? 'solved' : ''}`}>
            <h3>WIRES <span className={`led ${bomb.wires.solved ? 'on' : ''}`} /></h3>
            {bomb.wires.colors.map((c, i) => {
              const isCut = bomb.wires.cut.includes(i);
              return (
                <button key={i} className={`wire ${isCut ? 'cutwire' : ''}`} onClick={() => cutWire(i)} aria-label={`wire ${i + 1}`}>
                  <span className="num">{i + 1}</span>
                  <span className={`bar c-${c} ${isCut ? 'cut' : ''}`} />
                </button>
              );
            })}
          </div>
        )}

        {bomb.button && (
          <div className={`module ${bomb.button.solved ? 'solved' : ''}`}>
            <h3>BUTTON <span className={`led ${bomb.button.solved ? 'on' : ''}`} /></h3>
            <div className="btnmod">
              <div className={`bigbutton c-${bomb.button.color}`}>{bomb.button.label}</div>
              <div className="btnactions">
                {bomb.button.holding ? (
                  <>
                    <div className={`strip c-${bomb.button.strip}`} />
                    <span className="muted">Holding… a light strip is glowing.</span>
                    <button onClick={releaseButton}>Release</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => pressButton('press')} disabled={bomb.button.solved}>Quick press</button>
                    <button onClick={() => pressButton('hold')} disabled={bomb.button.solved}>Press &amp; hold</button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {bomb.keypad && (
          <div className={`module ${bomb.keypad.solved ? 'solved' : ''}`}>
            <h3>SYMBOLS <span className={`led ${bomb.keypad.solved ? 'on' : ''}`} /></h3>
            <div className="keypad">
              {bomb.keypad.symbols.map((s) => (
                <button key={s} className={`key ${bomb.keypad.pressed.includes(s) ? 'pressed' : ''}`} onClick={() => pressSymbol(s)}>
                  {SYMBOLS[s]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="chat">
        <div className="msgs">
          {chat.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.role === 'expert' && <b>{m.who || level.expert}</b>}
              {m.text}
            </div>
          ))}
          {waiting && <div className="msg system">📻 {level.expert} is checking the manual… (timer paused)</div>}
          <div ref={msgsEnd} />
        </div>
        <div className="chips">
          {chips.map((c) => (
            <button key={c} className="chip" onClick={() => addChip(c)}>{c}</button>
          ))}
        </div>
        <form className="inputrow" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={callsLeft !== null ? `Describe what you see (${callsLeft} calls left)` : 'Describe what you see…'}
            enterKeyHint="send"
          />
          <button type="submit" disabled={waiting}>Send</button>
          <button type="button" className="rule" onClick={openRules}>Show rule</button>
        </form>
      </div>

      {showRules && (
        <div className="overlay" onClick={() => setShowRules(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Manual sections the expert used</h3>
            <p className="muted">Straight from the manual, not from the AI. Check the expert's advice against this.</p>
            {lastRules.map((r) => (
              <div key={r.id} className="ruletext"><b>{r.title}</b><br />{r.text}</div>
            ))}
            <button className="btn" style={{ width: '100%' }} onClick={() => setShowRules(false)}>Back to the bomb</button>
          </div>
        </div>
      )}
    </main>
  );
}
