'use client';

import { useEffect, useRef, useState } from 'react';
import { Engine } from '@/lib/game/engine';
import { InputManager, controls } from '@/lib/game/input';
import { PRACTICE_STEPS } from '@/lib/game/practice';
import { LEVELS, BOT_TYPES, POWERUPS } from '@/lib/game/config';
import { settingsFor, applyRound, describeRecord, ZERO } from '@/lib/game/director';
import { cleanName, loadName, saveName, DEFAULT_NAME, NAME_MAX, graphemes } from '@/lib/game/name';
import { AIReport, LabCompare } from './ai-panels';
import { audio } from '@/lib/game/audio';
import { themeFor } from '@/lib/game/arenas';
import { Portrait, TitleScene, MuteButton, FullscreenButton, RotatePrompt, useLandscapePrompt } from './ui';
import { CoopFlow, wireNet } from './coop-flow';
import { RemoteInput, CoverPartner } from '@/lib/game/coop';
import { TitleMenu } from './title-menu';

const START_LIVES = 3;
const LAB = { seed: 4242, time: 30 };

function readJSON(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

// Round facts for the coach: counted events only. The player's name is never included.
function coachFacts(r, level) {
  const st = r.stats;
  const f = r.facts;
  return {
    level: level.n, theme: level.theme, opponents: [...new Set(level.bots.map((b) => b.type))], won: r.won,
    elapsed: f.elapsed, livesLost: st.livesLost, lostAtEdge: st.falls, lostToBlasts: st.deathsByBomb, lostToPunches: st.deathsByPunch,
    edgeLossAfterThrow: f.edgeLossAfterThrow, throws: st.bombsThrown, throwHits: st.bombHits, playerBombsBlocked: f.playerBombsBlocked,
    coverSaves: f.coverSaves, rushes: f.rushes, retreats: f.retreats, repositions: f.repositions, angles: f.angles, flanks: f.flanks,
    stairsVisits: f.stairsVisits, laneTime: f.laneTime, flankTime: f.flankTime, pickups: st.powerups, punches: st.punches,
    punchHits: st.punchHits, botBombHits: f.botBombHits, botPunchHits: f.botPunchHits, pressureTime: f.pressureTime,
  };
}

// [BOMB] [PUNCH] [MOVE] in a coach tip become the player's own controls.
function tipRenderer(c) {
  return (tip) => String(tip || '').split(/(\[BOMB\]|\[PUNCH\]|\[MOVE\])/).map((part, i) => {
    const k = { '[BOMB]': c.bomb, '[PUNCH]': c.punch, '[MOVE]': c.move }[part];
    return k ? <kbd key={i}>{k}</kbd> : part;
  });
}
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
  const [dir, setDir] = useState({ offsets: ZERO, log: [] });
  const [lastDirector, setLastDirector] = useState(null); // { record, earlier }
  const [name, setName] = useState(DEFAULT_NAME);
  const [nameDraft, setNameDraft] = useState('');
  const [round, setRound] = useState({ key: 'r0', n: 0 });
  const [labTraces, setLabTraces] = useState({});
  const [labRun, setLabRun] = useState(null); // 'A' | 'B'
  const [aiOpen, setAiOpen] = useState(false);
  const applied = useRef(new Set());
  const [result, setResult] = useState(null);
  const [coach, setCoach] = useState(null);
  const [best, setBest] = useState(0);
  const [unlocked, setUnlocked] = useState(1);
  const [runId, setRunId] = useState(0);
  const [practiceDone, setPracticeDone] = useState({});
  const [dev, setDev] = useState({ device: 'keyboard', family: 'generic', padConnected: false, notice: null });
  const [roomCode, setRoomCode] = useState(''); // from an invite link (?room=CODE)
  const [choose, setChoose] = useState(false); // title: Play pressed, showing Solo / Play with a Friend
  const [menu, setMenu] = useState(null); // title menu: null | 'main' | 'how' | 'settings'
  const inputRef = useRef(null);
  const level = LEVELS[levelIdx];

  useEffect(() => {
    setBest(Number(localStorage.getItem('blast-best') || 0));
    setUnlocked(Number(localStorage.getItem('blast-unlocked') || 1));
    // Dev builds only: ?practiced=1 marks practice done, so an automated two-browser test can reach Ready.
    if (process.env.NODE_ENV !== 'production' && new URLSearchParams(window.location.search).get('practiced') === '1') {
      localStorage.setItem('blast-practice', JSON.stringify({ keyboard: true, touch: true, gamepad: true }));
    }
    setPracticeDone(readPractice());
    const n = loadName();
    setName(n);
    setNameDraft(n === DEFAULT_NAME ? '' : n);
    setLabTraces(readJSON('blast-lab', {}));
    const ld = readJSON('blast-director-last', null);
    if (ld) setLastDirector({ record: ld, earlier: true });
    const lc = readJSON('blast-coach-last', null);
    if (lc) setCoach({ ...lc, earlier: true });
    const rc = new URLSearchParams(window.location.search).get('room');
    if (rc) { setRoomCode(rc.toUpperCase().slice(0, 5)); setScreen('coop'); }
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
      const typing = e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA';
      if (e.type === 'keydown' && e.code === 'KeyM' && !e.repeat && !typing) audio.setMuted(!audio.muted);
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

  // Soundtrack: the title piece on the menus, each arena's own piece from its briefing on. The fight
  // view adds the arena's fight layer when the round starts. The title piece is rendered ahead of the
  // first tap so it starts as soon as sound is allowed.
  useEffect(() => {
    const t = setTimeout(() => audio.prepare('title'), 1500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const inLevel = screen === 'briefing' || screen === 'result' || screen === 'playing' || screen === 'practice';
    if (screen === 'labrun') audio.music('yard');
    else if (inLevel) audio.music(LEVELS[levelIdx].theme || 'yard');
    else if (screen !== 'coop') audio.music('title');
  }, [screen, levelIdx]);

  const settings = settingsFor(levelIdx, dir.offsets);

  // The name box: whatever is typed is cleaned as you go; an empty box plays as Recruit.
  function commitName(raw = nameDraft) {
    const n = saveName(raw);
    setName(n);
    setNameDraft(n === DEFAULT_NAME ? '' : n);
    return n;
  }

  function startRun(i = 0) {
    commitName();
    setChoose(false);
    setLevelIdx(i);
    setLives(START_LIVES);
    setTotal(0);
    setDir({ offsets: ZERO, log: [] });
    setRound({ key: `run${Date.now().toString(36)}`, n: 0 });
    setScreen('briefing');
  }

  function startLab(which) {
    commitName();
    setLabRun(which);
    setRunId((n) => n + 1);
    setScreen('labrun');
  }

  async function labEnd(r) {
    const tr = { recordedAt: Date.now(), seed: r.seed, facts: r.facts, stats: r.stats, log: r.aiLog, players: r.players || null };
    const next = { ...labTraces, [labRun]: tr };
    setLabTraces(next);
    localStorage.setItem('blast-lab', JSON.stringify(next));
    setScreen('lab');
    if (labRun !== 'C' || !r.players) return;
    // Co-op demo: the coach reads P1's own numbers, so the tip and its evidence can be opened from the Lab.
    const p1 = r.players[0];
    const facts = coachFacts({ stats: p1.stats, facts: p1.facts, won: r.won }, LEVELS[0]);
    setCoach({ loading: true, facts });
    try {
      const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts }) }).then((x) => x.json());
      setCoach({ facts, res, at: Date.now() });
    } catch {
      setCoach({ facts, res: null, failed: true });
    }
  }

  function play() {
    commitName();
    setScoreBefore(total);
    setRunId((n) => n + 1);
    setScreen('playing');
  }

  function startPractice() {
    commitName();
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
    const roundNumber = round.n + 1;
    const roundId = `${round.key}:${roundNumber}`;
    setRound((x) => ({ ...x, n: roundNumber }));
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
    // Director: applied here, once per round id, so re-renders or reopening results can't stack it.
    if (!applied.current.has(roundId)) {
      applied.current.add(roundId);
      const out = applyRound(dir, { roundId, roundNumber, levelIdx, result: r, levels: LEVELS });
      setDir(out.state);
      setLastDirector({ record: out.record, earlier: false });
      localStorage.setItem('blast-director-last', JSON.stringify(out.record));
    }
    // Coach: counted facts only. The buttons stay usable while it loads.
    const facts = coachFacts(r, level);
    setCoach({ loading: true, facts });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts }), signal: ctl.signal }).then((x) => x.json());
      const entry = { facts, res, at: Date.now() };
      setCoach(entry);
      localStorage.setItem('blast-coach-last', JSON.stringify(entry));
    } catch {
      setCoach({ facts, res: null, failed: true });
    } finally {
      clearTimeout(timer);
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

  const c = controls(dev.device, dev.family);
  const renderTip = tipRenderer(c);
  const report = (log, onClose = () => setAiOpen(false)) => (
    <AIReport
      log={log}
      director={lastDirector?.record}
      directorEarlier={lastDirector?.earlier}
      coach={coach}
      renderTip={renderTip}
      onClose={onClose}
    />
  );

  if (screen === 'coop') {
    return (
      <main className="menu theme-home">
        <div className="topbar"><FullscreenButton /><MuteButton /></div>
        <CoopFlow
          View={GameView}
          nameDraft={nameDraft}
          setNameDraft={setNameDraft}
          commitName={commitName}
          input={inputRef.current}
          dev={dev}
          practiceDone={practiceDone}
          onPracticeDone={practiceFinished}
          rotate={rotate}
          renderTip={renderTip}
          coachFacts={coachFacts}
          initialCode={roomCode}
          onHome={() => { setRoomCode(''); setScreen('welcome'); }}
        />
      </main>
    );
  }

  if (screen === 'labrun') {
    // Run C: the same encounter with a scripted teammate (P2) who keeps the barrier between itself and Rusty.
    const demo = labRun === 'C' ? { demo: { players: [{ pid: 'p1', name, slot: 'P1' }, { pid: 'p2', name: 'Partner', slot: 'P2' }], me: 'p1', role: 'demo', inputs: { p1: inputRef.current, p2: new CoverPartner() } } } : null;
    return (
      <GameView
        key={runId}
        coop={demo}
        level={LEVELS[0]}
        settings={settingsFor(0)}
        lives={START_LIVES}
        input={inputRef.current}
        dev={dev}
        lab={{ ...LAB, label: `RUN ${labRun}` }}
        playerName={name}
        onEnd={labEnd}
        onQuit={() => setScreen('lab')}
        onRestart={() => setRunId((n) => n + 1)}
        report={report}
        rotate={rotate}
      />
    );
  }

  if (screen === 'playing' || screen === 'practice') {
    return (
      <GameView
        key={runId}
        practice={screen === 'practice'}
        level={level}
        playerName={name}
        report={report}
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

  const anyPractice = Object.keys(practiceDone).length > 0;
  const needPractice = !practiceDone[dev.device];
  const returning = anyPractice || best > 0;
  const chip = (
    <p className="devchip">
      Playing with: <b>{DEVICE_CHIP[dev.device]}{dev.device === 'gamepad' && FAMILY_NAME[dev.family] ? ` (${FAMILY_NAME[dev.family]})` : ''}</b>
      <span className="muted small"> · switches to whatever you use</span>
    </p>
  );
  const howTo = (
    <div className="howto">
      <p className="objective">Clear three arenas to graduate.{best > 0 ? <span className="muted small"> · Best score <b>{best}</b></span> : null}</p>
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
          <li>You're a recruit at Blast Academy. Beat the AI bots in <b>3 arenas</b>: Training Yard, Rooftop and Volcano.</li>
          <li>Knock bots out by draining their health, or <b>knock them off the edge</b> (ring-out).</li>
          <li>Clear every bot before the <b>timer</b> runs out.</li>
          <li>Watch for the <b>!</b> above a bot: it's about to punch or throw. A red circle on the floor shows where a bomb will blow.</li>
          <li>Crates give power-ups: {Object.values(POWERUPS).map((p) => `${p.icon} ${p.label}`).join(', ')}.</li>
          <li><b>3 lives</b> for the whole run; falling off or running out of health costs one. <b>Co-op:</b> 4 team lives shared by both players.</li>
          <li>Points for damage, knockouts, ring-outs, power-ups, time left and lives left.</li>
        </ul>
      </div>
      <div className="card ai">
        <h3>🤖 The AI in this game</h3>
        <ul>
          <li><b>AI bots</b> watch what you do and react. Rush Pinky and she backs off or ducks behind cover. Hide behind the same cover from Rusty and he walks round the far end.</li>
          <li><b>AI director</b> reads each finished round and moves the enemy wind-up or aim by one small step, inside that level's limits.</li>
          <li><b>AI coach</b> picks the matching passages from a strategy playbook (RAG) and gives one tip with the source it came from.</li>
          <li><b>Co-op:</b> the bots watch each player separately; the log names the player.</li>
          <li>Open <b>How the AI reacted</b> from the pause menu or the results to see the evidence.</li>
        </ul>
      </div>
      {chip}
    </div>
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
      {screen !== 'welcome' && topbar}
      {prompt}
      {aiOpen && screen !== 'welcome' && screen !== 'lab' && report(result?.aiLog || [])}
      {screen === 'welcome' && (
        <div className="title">
          <TitleScene />
          <div className="titleshade" aria-hidden="true" />
          <div className="titleui">
            <h1 className="logo">BLAST<span>ARENA</span></h1>
            {!choose ? (
              <button key="play" className="btn play titleplay" autoFocus onClick={() => setChoose(true)}>Play</button>
            ) : (
              <div className="choose" role="group" aria-label="Choose how to play">
                <button key="solo" className="btn play" autoFocus onClick={() => startRun(0)}>Solo</button>
                <button className="btn secondary" onClick={() => setScreen('coop')}>Play with a Friend</button>
                {unlocked > 1 && (
                  <div className="row levels">
                    {LEVELS.slice(1, unlocked).map((l, i) => (
                      <button key={l.name} className="btn secondary small" onClick={() => startRun(i + 1)}>Level {i + 2}: {l.name}</button>
                    ))}
                  </div>
                )}
                <button className="btn ghost small" onClick={() => setChoose(false)}>Back</button>
              </div>
            )}
          </div>
          <div className="titlecorner">
            <MuteButton />
            <button className="iconbtn" aria-label="Menu" aria-haspopup="dialog" aria-expanded={!!menu} onClick={() => setMenu('main')}>☰</button>
          </div>
          {menu && (
            <TitleMenu
              view={menu}
              setView={setMenu}
              onLab={() => { setMenu(null); setScreen('lab'); }}
              onPractice={() => { setMenu(null); startRun(0); startPractice(); }}
              practiceLabel={returning ? 'Replay practice' : 'Practice (40 s)'}
              how={howTo}
            />
          )}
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
                <label className="namefield inline" htmlFor="pname">
                  <span className="muted small">Your name</span>
                  <input
                    id="pname"
                    value={nameDraft}
                    placeholder={DEFAULT_NAME}
                    autoComplete="nickname"
                    enterKeyHint="done"
                    spellCheck={false}
                    maxLength={24}
                    onChange={(e) => setNameDraft(cleanName(e.target.value, { forDisplay: false }))}
                    onBlur={() => commitName()}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitName(); e.currentTarget.blur(); } }}
                    aria-describedby="pnamehint"
                  />
                  <span id="pnamehint" className="muted small">{graphemes(cleanName(nameDraft)).length}/{NAME_MAX} · optional, stays on this device</span>
                </label>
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
            <p className="muted small arenafeature"><b>{['Padded rescue barrier', 'Covered flank', 'Shortcut or covered flank'][levelIdx]}</b>: {['walk round either open end; it stops low bombs and soaks blasts.', 'the open middle is the fast way across; the lane behind the stairwell housing on the left is longer, covered from throws and blasts, and railed against ring-outs.', 'the middle lane is fast but open; the walled flank on the right is longer and blocks throws and blasts.'][levelIdx]}</p>
            <div className="card ai">
              <h3>🎚️ AI director</h3>
              <p className="small">This round: enemy wind-up <b>{settings.windup.toFixed(2)} s</b> · bot aim <b>{Math.round(settings.botAccuracy * 100)}%</b></p>
              {lastDirector && !lastDirector.earlier && lastDirector.record.takesEffect.levelIdx === levelIdx && lastDirector.record.takesEffect.roundNumber === round.n + 1 ? (
                <p className="muted small">From round {lastDirector.record.roundNumber}: {describeRecord(lastDirector.record)}. {lastDirector.record.why}</p>
              ) : <p className="muted small">Level {level.n} base settings. The director adjusts them after each finished round.</p>}
            </div>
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

      {screen === 'lab' && (
        <div className="panel lab">
          <div className="labhead">
            <div>
              <h2>🧪 AI Lab: same fight, two play styles</h2>
              <p className="muted small">Training Yard, Rusty and Pinky, same start positions and seed ({LAB.seed}), real bot logic, {LAB.time} s each. Nothing here is scored or changes your progress.</p>
            </div>
            <div className="labbtns">
              <button className="btn" autoFocus onClick={() => startLab('A')}>▶ Run A: rush Pinky</button>
              <button className="btn" onClick={() => startLab('B')}>▶ Run B: hold behind the barrier</button>
              <button className="btn" onClick={() => startLab('C')}>▶ Run C co-op: you rush Pinky, a scripted P2 holds the barrier</button>
              <button className="btn secondary small" onClick={() => { setLabTraces({}); localStorage.removeItem('blast-lab'); }}>Clear traces</button>
              <button className="btn secondary small" onClick={() => setScreen('welcome')}>Home</button>
            </div>
          </div>
          <p className="small"><b>A:</b> run straight at Pinky again and again, punching when you reach her. <b>B:</b> stay behind the barrier and keep it between you and Rusty, switching sides as he comes round. Watch for tags over the bots: <span className="chip">BACK OFF</span> <span className="chip">COVER</span> <span className="chip">NEW ANGLE</span> <span className="chip">FLANK</span>.</p>
          <LabCompare traces={labTraces} />
          {labTraces.C && (
            <div className="card ai">
              <h3>🧠 Coach on run C (P1&apos;s own numbers)</h3>
              {coach?.loading ? <p className="muted">Reading the run…</p> : coach?.res ? (
                <>
                  <p className="small">{coach.res.observation}</p>
                  <p><b>{renderTip(coach.res.tip)}</b></p>
                  <p className="muted small">Passage <code>{coach.res.sourceId}</code> · {coach.res.mode === 'live' ? 'live model' : `playbook fallback (${coach.res.reason})`}</p>
                </>
              ) : <p className="muted">Finish run C to get a tip.</p>}
              <button className="btn secondary small" onClick={() => setAiOpen(true)}>How the AI reacted in run C (with the coach&apos;s evidence)</button>
            </div>
          )}
          {aiOpen && labTraces.C && <AIReport log={labTraces.C.log} director={null} coach={coach} renderTip={renderTip} onClose={() => setAiOpen(false)} />}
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
                  <p className="tag">{victory ? `You beat every arena, ${name}. You graduate from Blast Academy.` : result.won ? `Well fought, ${name}. ${result.reason}` : `${result.reason} Shake it off, ${name}.`}</p>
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
                {coach?.loading ? <p className="muted">Reading your round…</p> : coach?.res ? (
                  <>
                    <p className="small">{coach.res.observation}</p>
                    <p><b>{renderTip(coach.res.tip)}</b></p>
                    <p className="muted small">Source <code>{coach.res.sourceId}</code> · {coach.res.mode === 'live' ? 'live model, checked against your stats' : `playbook tip (fallback: ${coach.res.reason === 'no-key' ? 'no model key' : coach.res.reason})`}</p>
                  </>
                ) : <p className="muted">Coach unavailable. Stay near the middle and keep moving.</p>}
              </div>
              {lastDirector && !lastDirector.earlier && (
                <div className="card ai">
                  <h3>🎚️ AI director</h3>
                  <p className="small">{describeRecord(lastDirector.record)}</p>
                  <p className="muted small">{lastDirector.record.why} Applies to round {lastDirector.record.takesEffect.roundNumber} ({lastDirector.record.takesEffect.level}).</p>
                </div>
              )}
              <button className="btn secondary small" onClick={() => setAiOpen(true)}>How the AI reacted</button>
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

function GameView({ practice, level, settings, lives, input, dev, onEnd, onQuit, onPracticeDone, onReady, onReplay, rotate, lab = null, playerName, onRestart, report, coop = null, readyLabel = 'Ready to Fight' }) {
  const online = !!coop?.room; // a shared fight never pauses: the menu opens over it
  const canvasRef = useRef(null);
  const backRef = useRef(null); // 3D view: backdrop under the WebGL canvas
  const glRef = useRef(null); // 3D view: the arena in WebGL
  const engRef = useRef(null);
  const knobRef = useRef(null);
  const baseRef = useRef(null);
  const joyPointer = useRef(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [quality, setQuality] = useState('auto');
  const [prac, setPrac] = useState(null);
  const [showAI, setShowAI] = useState(false);
  // The corner key guide fades once you have moved, thrown and punched; the full list stays in pause.
  const [keysDone, setKeysDone] = useState(false);
  useEffect(() => {
    if (practice) return undefined;
    const seen = new Set();
    const kinds = { KeyW: 'move', KeyA: 'move', KeyS: 'move', KeyD: 'move', ArrowUp: 'move', ArrowDown: 'move', ArrowLeft: 'move', ArrowRight: 'move', Space: 'bomb', KeyJ: 'bomb', KeyK: 'punch', ShiftLeft: 'punch', ShiftRight: 'punch' };
    const onKey = (e) => {
      const k = kinds[e.code];
      if (!k) return;
      seen.add(k);
      if (seen.size === 3) { setKeysDone(true); window.removeEventListener('keydown', onKey); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [practice]);
  const reported = useRef(false);
  const probeRef = useRef(null);
  const promptPaused = useRef(false);

  function setPause(p) {
    const e = engRef.current;
    if (!e || e.over || e.practice?.done) return;
    if (online) { setPaused(p); input.setMode(p ? 'menu' : 'game'); return; }
    if (e.paused === p) return;
    e.setPaused(p);
    setPaused(p);
    audio.setGamePaused(p);
    input.setMode(p ? 'menu' : 'game');
  }
  function togglePause() {
    const e = engRef.current;
    if (e) setPause(online ? !pausedRef.current : !e.paused);
  }

  useEffect(() => {
    const lv = practice ? LEVELS[0] : level;
    const q0 = localStorage.getItem('blast-quality') === 'high' ? 'high' : 'auto';
    setQuality(q0);
    // Co-op: the host's engine runs both players (the guest's controls arrive over the network);
    // the guest's engine mirrors the host's snapshots and moves its own player at once.
    let remote = null;
    let cfg = null;
    const local = coop?.pilot || input;
    if (online) {
      const [a, b] = coop.players;
      if (coop.role === 'host') {
        remote = new RemoteInput();
        cfg = { players: coop.players, me: coop.me, role: 'host', inputs: { [a.pid]: local, [b.pid]: remote } };
      } else cfg = { players: coop.players, me: coop.me, role: 'guest', inputs: { [coop.me]: local } };
    } else if (coop?.demo) cfg = coop.demo;
    const eng = new Engine(canvasRef.current, {
      quality: q0, coop: cfg, seed: coop?.seed,
      level: lv, settings, lives, onEnd, input: online ? local : input, practice, onPractice: setPrac, lab, playerName,
      hideNames: new URLSearchParams(window.location.search).get('names') === 'off', // review: ?names=off
      // 3D view unless ?view=2d (or WebGL is missing, then the engine falls back to 2D by itself).
      layers: new URLSearchParams(window.location.search).get('view') === '2d' ? null : { back: backRef.current, gl: glRef.current },
      onEvent: (name, data) => {
        if (name === 'fight') audio.setLayer(true); // the arena's fight layer joins the music
        audio.play(name, data);
      },
    });
    engRef.current = eng;
    if (process.env.NODE_ENV !== 'production') window.__eng = eng; // dev-only handle for automated checks
    audio.setGamePaused(false);
    audio.ambience(themeFor(lv).ambience);
    audio.music(lv.theme || 'yard');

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
      if (document.hidden && !online) setPause(true); // backgrounded: pause the fight (a shared fight carries on)
    };
    document.addEventListener('visibilitychange', vis);
    input.onPause = togglePause;
    input.onPadLost = () => {
      if (!eng.paused && !eng.over && !eng.practice?.done) togglePause();
    };
    input.setMode('game');
    eng.start();
    const unNet = online ? wireNet(eng, coop, remote) : null;
    return () => {
      unNet?.();
      eng.destroy();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      document.removeEventListener('visibilitychange', vis);
      audio.ambience(null);
      audio.setGamePaused(false);
      audio.setLayer(false);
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
    if (online) return; // a shared fight is not paused by turning the phone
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
      <canvas ref={backRef} className="canvas layer" aria-hidden="true" />
      <canvas ref={glRef} className="canvas layer" aria-hidden="true" />
      <canvas ref={canvasRef} className="canvas top" />
      <div ref={probeRef} className="safeprobe" aria-hidden="true" />
      <button className="pausebtn" tabIndex={-1} onClick={togglePause} aria-label="pause">{paused ? '▶' : '⏸'}</button>
      <MuteButton className="gamemute" />
      {lab && <button className="labreset" tabIndex={-1} onClick={onRestart} aria-label="Restart this lab run">↺</button>}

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
          <button className="btn" autoFocus onClick={onReady}>{readyLabel}</button>
          <button className="btn secondary" onClick={onReplay}>Replay Practice</button>
        </div>
      )}

      {rotate.show && <RotatePrompt onContinue={rotate.dismiss} />}

      {paused && !rotate.show && showAI && report && (
        <div className="pauseai">{report(engRef.current?.aiLog || [], () => setShowAI(false))}</div>
      )}

      {paused && !rotate.show && !showAI && (
        <div className="pausemenu">
          {padLost && <p className="padnotice">🎮 Controller disconnected. Reconnect it, or carry on with keyboard or touch.</p>}
          <button className="btn" autoFocus onClick={togglePause}>Resume</button>
          {!practice && report && <button className="btn secondary" onClick={() => setShowAI(true)}>How the AI reacted</button>}
          {lab && <button className="btn secondary" onClick={onRestart}>Restart this run</button>}
          {engRef.current?.w3d && (
            <button className="btn secondary small" onClick={() => {
              const n = quality === 'high' ? 'auto' : 'high';
              setQuality(n);
              localStorage.setItem('blast-quality', n);
              engRef.current?.w3d?.setQuality(n);
            }}>Graphics: {quality === 'high' ? 'High (full resolution)' : 'Auto (smooth first)'}</button>
          )}
          {lab && <button className="btn secondary" onClick={() => { const e = engRef.current; setPause(false); e?.finish(false, 'Ended early.'); }}>End run, compare</button>}
          {online && <p className="muted small">The fight carries on while this menu is open.</p>}
          <button className="btn secondary" onClick={onQuit}>{lab ? 'Back to AI Lab' : online ? 'Leave the match' : 'Quit to menu'}</button>
          <div className="pausecontrols"><ControlsFor device={dev.device} c={c} /></div>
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
          <div className={`keyhint${keysDone ? ' used' : ''}`}>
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
