'use client';

// Two-player online co-op: create or join a private room, practise, ready up, fight, see the round
// result, rematch. The host's browser runs the fight (bots, hits, pickups, lives, score, round end) and
// the director; the guest's browser sends its controls and draws what the host sends.
import { useEffect, useRef, useState } from 'react';
import { Room, netReady, newCode, cleanCode } from '@/lib/net/room';
import { RemoteInput, RushPilot, CoverPartner, makeSnapshot, SNAP_HZ } from '@/lib/game/coop';
import { LEVELS } from '@/lib/game/config';
import { settingsFor, applyRound, describeRecord, ZERO } from '@/lib/game/director';
import { cleanName, DEFAULT_NAME, NAME_MAX } from '@/lib/game/name';
import { AIReport } from './ai-panels';

export const COOP_LIVES = 4;
const HOLD_S = 30; // how long the host waits for a dropped guest
const HOST_GRACE_MS = 30000; // how long a guest waits for a host that vanished without saying goodbye (a phone in another app)
const DEVICE_NAME = { keyboard: 'keyboard', touch: 'touch controls', gamepad: 'a controller' };
const isDev = process.env.NODE_ENV !== 'production';

// Test pilots for the two-browser check (dev builds only): ?autopilot=rush or ?autopilot=cover.
export function devPilot() {
  if (!isDev || typeof window === 'undefined') return null;
  const a = new URLSearchParams(window.location.search).get('autopilot');
  return a === 'rush' ? new RushPilot() : a === 'cover' ? new CoverPartner() : null;
}

// The network side of a running co-op fight. Returns a cleanup function.
export function wireNet(eng, coop, remote) {
  const { room } = coop;
  const offs = [];
  const timers = [];
  const seen = new Map(); // dev check: pickups, ring-outs and knockouts by event id
  if (coop.role === 'host') {
    const p2 = eng.players.find((p) => p.pid !== coop.me);
    let seq = 0;
    offs.push(room.on('in', (m) => { if (m.pid === p2.pid) remote.receive(m); }));
    offs.push(room.on('leave', (m) => {
      if (m.pid === p2.pid && !eng.over && !p2.out) eng.hold = { who: `${p2.slot} ${p2.name}`, left: HOLD_S };
    }));
    offs.push(room.on('join', (m) => {
      if (m.pid !== p2.pid) return;
      eng.hold = null;
      coop.resend?.(); // send the round again so the returning guest can pick it up mid-fight
    }));
    offs.push(room.on('bye', (m) => {
      if (m.pid === p2.pid && !eng.over) { eng.hold = null; eng.dropPlayer(p2, `${p2.name} (${p2.slot}) left the match.`); }
    }));
    timers.push(setInterval(() => {
      if (eng.hold && !eng.over) {
        eng.hold.left -= 1 / SNAP_HZ;
        if (eng.hold.left <= 0) { eng.hold = null; eng.dropPlayer(p2, `${p2.name} (${p2.slot}) did not reconnect within ${HOLD_S} s.`); }
      }
      // The echo is the guest's own send time plus how long the host held it, so the guest measures pure network time.
      const echo = remote.echo ? Math.round(remote.echo + (performance.now() - remote.lastRecv)) : 0;
      room.send('snap', makeSnapshot(eng, { seq: ++seq, echo, hold: eng.hold ? { who: eng.hold.who, left: eng.hold.left } : null }));
      for (const v of eng.netEvents || []) if (['pickup', 'ringout', 'ko'].includes(v.n)) seen.set(v.i, `${v.n}:${v.d?.fid}`);
    }, 1000 / SNAP_HZ));
  } else {
    offs.push(room.on('snap', (s) => eng.receiveSnapshot(s)));
    offs.push(room.on('result', () => eng.flushNet()));
    timers.push(setInterval(() => room.send('in', { ...eng.inputMessage(), pid: coop.me }), 50));
  }
  // Dev check: report what this client agrees on to a test page that embeds both players.
  let report = null;
  if (isDev && window.parent !== window) {
    timers.push(setInterval(report = () => {
      const evs = coop.role === 'host' ? [...seen] : (eng.netSeen || []);
      window.parent.postMessage({ __blast: {
        role: coop.role, pid: coop.me, score: eng.score, lives: eng.lives, kos: eng.kos, time: Math.round(eng.time), over: !!eng.over,
        hold: eng.hold ? Math.ceil(eng.hold.left) : null, rtt: eng.net ? Math.round(eng.net.rtt * 1000) : null, delay: eng.net ? Math.round(eng.net.delay * 1000) : null,
        events: evs.map(([i, s]) => `${i}:${s}`),
      } }, '*');
    }, 500));
  }
  return () => {
    report?.(); // last word before the fight view closes
    offs.forEach((f) => f());
    timers.forEach((t) => clearInterval(t));
  };
}

const Marker = ({ slot }) => <span className={`slotchip ${slot.toLowerCase()}`} aria-label={slot}>{slot === 'P2' ? '◆' : '●'} {slot}</span>;

// What the round looks like on the result screen: the host's numbers, sent to both players.
function slimResult(r) {
  return { won: r.won, reason: r.reason, score: r.score, timeBonus: r.timeBonus, livesBonus: r.livesBonus, lives: r.lives, stats: r.stats, facts: r.facts, players: r.players, aiLog: r.aiLog.slice(-80) };
}

export function CoopFlow({ View, nameDraft, setNameDraft, commitName, input, dev, practiceDone, onPracticeDone, rotate, renderTip, coachFacts, onHome, initialCode }) {
  const [phase, setPhase] = useState('menu'); // menu | connecting | lobby | practice | fight | result | error
  const [err, setErr] = useState(null);
  const [codeDraft, setCodeDraft] = useState(initialCode || '');
  const [members, setMembers] = useState({});
  const [roster, setRoster] = useState(null); // host's word: { host, guest, levelIdx, round }
  const [fight, setFight] = useState(null);
  const [result, setResult] = useState(null);
  const [coach, setCoach] = useState(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [levelIdx, setLevelIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const roomRef = useRef(null);
  const st = useRef({}); // current values for room handlers
  const dirRef = useRef({ offsets: ZERO, log: [] });
  const applied = useRef(new Set());
  const roundRef = useRef(0);
  const room = roomRef.current;
  const practised = !!practiceDone[dev.device];
  st.current = { phase, roster, fight, result, levelIdx, members };

  // Leaving the page (or this screen) says goodbye so the other player gets a clear message.
  useEffect(() => () => { roomRef.current?.leave(false); }, []);
  useEffect(() => {
    // A reload or a closed tab is a disconnect, not a goodbye. A phone that only suspends the page
    // (persisted) keeps the room, and picks it up again when the page comes back.
    const bye = (e) => { if (!e.persisted) roomRef.current?.leave(false); };
    const back = (e) => { if (e.persisted) roomRef.current?.resume({ fresh: true }); };
    // Phones drop the connection while the game is in the background (sharing the invite link, a call,
    // the screen dimming). Back in front: reconnect straight away instead of waiting for a timeout.
    let hiddenAt = 0;
    const vis = () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      roomRef.current?.resume({ fresh: hiddenAt > 0 && Date.now() - hiddenAt > 3000 });
    };
    const online = () => roomRef.current?.resume({ fresh: true });
    window.addEventListener('pagehide', bye);
    window.addEventListener('pageshow', back);
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('pagehide', bye);
      window.removeEventListener('pageshow', back);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('online', online);
    };
  }, []);

  // A reload on a room link: rejoin as the same player straight away.
  useEffect(() => {
    if (!initialCode || !sessionStorage.getItem(`blast-pid-${initialCode}`)) return undefined;
    const t = setTimeout(() => join(initialCode), 0); // once, even when React mounts twice in development
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function fail(kind, code) {
    const text = {
      config: 'Online play is not set up on this server yet (the Supabase URL and key are missing).',
      connect: 'Could not reach the game server. Check your connection and try again.',
      nohost: `No room with code ${code} is open. Check the code, or ask your friend to create a new room.`,
      full: 'That room already has two players.',
      hostleft: 'The host left, so the match ended.',
    }[kind];
    setErr({ kind, text });
    setPhase('error');
    roomRef.current?.leave();
    roomRef.current = null;
    const u = new URL(window.location.href);
    if (u.searchParams.has('room')) { u.searchParams.delete('room'); window.history.replaceState(null, '', u); }
  }

  // ---------- host ----------
  function broadcastRoster(r = st.current.roster) {
    if (r) roomRef.current?.send('roster', r);
  }

  function hostHandlers(rm) {
    const pick = () => {
      const s = st.current;
      const m = s.members;
      let r = s.roster;
      const others = Object.values(m).filter((x) => x.pid !== rm.pid);
      // Keep the guest's seat through a fight (they may be reconnecting); between rounds a seat whose
      // player has gone is freed.
      if (r.guest && !m[r.guest.pid] && s.phase !== 'fight') r = { ...r, guest: null };
      if (!r.guest && others.length) r = { ...r, guest: { pid: others[0].pid, name: others[0].name } };
      if (r.guest && m[r.guest.pid] && m[r.guest.pid].name !== r.guest.name) r = { ...r, guest: { ...r.guest, name: m[r.guest.pid].name } };
      for (const o of others) if (o.pid !== r.guest?.pid) rm.send('full', { pid: o.pid });
      if (r !== s.roster) { setRoster(r); st.current.roster = r; }
      broadcastRoster(r);
    };
    rm.on('members', (m) => { setMembers(m); st.current.members = m; pick(); maybeStart(); });
    rm.on('bye', (m) => {
      // A guest that leaves between rounds frees the seat at once.
      const s = st.current;
      if (s.roster?.guest?.pid === m.pid && s.phase !== 'fight') { const r = { ...s.roster, guest: null }; setRoster(r); st.current.roster = r; broadcastRoster(r); }
    });
    const t = setInterval(() => { if (rm.closed) clearInterval(t); else broadcastRoster(); }, 2000);
  }

  function maybeStart() {
    const s = st.current;
    const rm = roomRef.current;
    if (!rm || rm.role !== 'host' || !s.roster?.guest) return;
    if (s.phase !== 'lobby' && s.phase !== 'result') return;
    const a = s.members[rm.pid];
    const b = s.members[s.roster.guest.pid];
    if (!a?.ready || !b?.ready) return;
    roundRef.current += 1;
    const lv = s.levelIdx;
    const payload = {
      roundId: `${rm.code}:${roundRef.current}`, round: roundRef.current, levelIdx: lv,
      settings: settingsFor(lv, dirRef.current.offsets), lives: COOP_LIVES, seed: Math.floor(Math.random() * 1e9),
      players: [{ pid: rm.pid, name: rm.name, slot: 'P1' }, { pid: s.roster.guest.pid, name: s.roster.guest.name, slot: 'P2' }],
    };
    rm.send('start', payload);
    beginFight(payload);
  }

  function resend() {
    const s = st.current;
    if (s.fight && s.phase === 'fight') roomRef.current?.send('start', { ...s.fight, resume: true });
    else if (s.result && s.phase === 'result') roomRef.current?.send('result', s.result);
  }

  function hostEnd(r) {
    const rm = roomRef.current;
    const f = st.current.fight;
    if (!rm || !f) return;
    let record = dirRef.current.log.find((x) => x.roundId === f.roundId) || null;
    if (!applied.current.has(f.roundId)) {
      applied.current.add(f.roundId);
      // One bounded change per finished team round. A rematch is the same arena, so it takes effect there.
      const out = applyRound(dirRef.current, { roundId: f.roundId, roundNumber: f.round, levelIdx: f.levelIdx, result: r, levels: LEVELS.slice(0, f.levelIdx + 1) });
      out.record.takesEffect.how = 'next co-op round';
      dirRef.current = out.state;
      record = out.record;
    }
    const payload = { roundId: f.roundId, round: f.round, levelIdx: f.levelIdx, result: slimResult(r), director: record };
    // Sent three times: a lost message cannot strand the guest, and the guest keeps the first copy only.
    rm.send('result', payload);
    setTimeout(() => rm.send('result', payload), 700);
    setTimeout(() => rm.send('result', payload), 1600);
    showResult(payload);
  }

  // ---------- both ----------
  function beginFight(payload) {
    roomRef.current?.track({ ready: false });
    setFight(payload);
    st.current.fight = payload;
    setAiOpen(false);
    setRunKey((k) => k + 1);
    setPhase('fight');
    st.current.phase = 'fight';
  }

  async function showResult(payload) {
    if (st.current.result?.roundId === payload.roundId && st.current.phase === 'result') return;
    setResult(payload);
    st.current.result = payload;
    setPhase('result');
    st.current.phase = 'result';
    const rm = roomRef.current;
    const mine = payload.result.players?.find((p) => p.pid === rm?.pid);
    const best = Number(localStorage.getItem('blast-best-coop') || 0);
    if (payload.result.score > best) localStorage.setItem('blast-best-coop', String(payload.result.score));
    if (!mine) return;
    // Coach: this player's own counted facts. The result screen and rematch never wait for it.
    const facts = coachFacts({ stats: mine.stats, facts: mine.facts, won: payload.result.won }, LEVELS[payload.levelIdx]);
    setCoach({ loading: true, facts, roundId: payload.roundId });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts }), signal: ctl.signal }).then((x) => x.json());
      setCoach((c) => (c?.roundId === payload.roundId ? { facts, res, at: Date.now(), roundId: payload.roundId } : c));
    } catch {
      setCoach((c) => (c?.roundId === payload.roundId ? { facts, res: null, failed: true, roundId: payload.roundId } : c));
    } finally {
      clearTimeout(timer);
    }
  }

  async function open(code, role) {
    if (!netReady()) { fail('config'); return; }
    const nm = commitName();
    setPhase('connecting');
    const rm = new Room({ code, role, name: nm });
    roomRef.current = rm;
    rm.on('members', (m) => { setMembers(m); st.current.members = m; });
    if (role === 'host') {
      const r = { host: { pid: rm.pid, name: nm }, guest: null, levelIdx: 0 };
      setRoster(r);
      st.current.roster = r;
      hostHandlers(rm);
    } else guestHandlers(rm);
    try {
      await rm.open();
      await rm.track({ practiced: practised, device: dev.device });
    } catch {
      if (roomRef.current === rm) fail('connect');
      return;
    }
    if (role === 'host') { setPhase('lobby'); st.current.phase = 'lobby'; }
  }

  function guestHandlers(rm) {
    let gotRoster = false;
    let hostGone = null;
    rm.on('roster', (r) => {
      gotRoster = true;
      if (r.guest && r.guest.pid !== rm.pid) { fail('full'); return; }
      setRoster(r);
      st.current.roster = r;
      setLevelIdx(r.levelIdx);
      if (st.current.phase === 'connecting') {
        setPhase('lobby');
        st.current.phase = 'lobby';
        const u = new URL(window.location.href);
        u.searchParams.set('room', rm.code);
        window.history.replaceState(null, '', u);
      }
    });
    rm.on('full', (m) => { if (m.pid === rm.pid) fail('full'); });
    rm.on('start', (p) => {
      if (!p.players.some((x) => x.pid === rm.pid)) return;
      if (st.current.phase === 'fight' && st.current.fight?.roundId === p.roundId) return; // already in this round
      beginFight(p);
    });
    rm.on('result', (p) => showResult(p));
    rm.on('bye', (m) => { if (m.role === 'host') fail('hostleft'); });
    rm.on('members', (m) => {
      const here = Object.values(m).some((x) => x.role === 'host');
      if (here) { clearTimeout(hostGone); hostGone = null; return; }
      if (gotRoster && !hostGone) hostGone = setTimeout(() => fail('hostleft'), HOST_GRACE_MS);
    });
    // No host within 5 s: the code is wrong or the room has closed.
    setTimeout(() => { if (roomRef.current === rm && !gotRoster && !rm.hostPresent()) fail('nohost', rm.code); }, 5000);
  }

  function join(code = codeDraft) {
    const c = cleanCode(code);
    if (c.length !== 5) { setErr({ kind: 'code', text: 'Room codes are 5 letters and numbers.' }); return; }
    setErr(null);
    open(c, 'guest');
  }

  function leave() {
    roomRef.current?.leave();
    roomRef.current = null;
    const u = new URL(window.location.href);
    if (u.searchParams.has('room')) { u.searchParams.delete('room'); window.history.replaceState(null, '', u); }
    onHome();
  }

  function setReady(v) {
    roomRef.current?.track({ ready: v, practiced: practised, device: dev.device });
  }

  function pickLevel(i) {
    setLevelIdx(i);
    st.current.levelIdx = i;
    const r = { ...st.current.roster, levelIdx: i };
    setRoster(r);
    st.current.roster = r;
    broadcastRoster(r);
  }

  // Host: re-check the start condition whenever presence changes (members effect handles most cases).
  useEffect(() => { maybeStart(); });

  const report = (log, onClose) => (
    <AIReport log={log} director={result?.director} directorEarlier={false} coach={coach} renderTip={renderTip} onClose={onClose} />
  );

  // ---------- screens ----------
  if (phase === 'practice') {
    return (
      <View
        key={`prac${runKey}`}
        practice
        level={LEVELS[0]}
        settings={settingsFor(0)}
        lives={3}
        input={input}
        dev={dev}
        playerName={cleanName(nameDraft) || DEFAULT_NAME}
        onEnd={() => {}}
        onQuit={() => setPhase('lobby')}
        onPracticeDone={() => { onPracticeDone(); roomRef.current?.track({ practiced: true, device: dev.device }); }}
        onReady={() => setPhase('lobby')}
        onReplay={() => setRunKey((k) => k + 1)}
        rotate={rotate}
        readyLabel="Back to the room"
      />
    );
  }

  if (phase === 'fight' && fight && room) {
    const level = LEVELS[fight.levelIdx];
    return (
      <View
        key={`fight${runKey}`}
        level={level}
        settings={fight.settings}
        lives={fight.lives}
        input={input}
        dev={dev}
        playerName={room.name}
        coop={{ role: room.role, room, players: fight.players, me: room.pid, seed: fight.seed, resend, pilot: devPilot() }}
        onEnd={room.role === 'host' ? hostEnd : () => {}}
        onQuit={leave}
        rotate={rotate}
        report={report}
      />
    );
  }

  const hostName = roster?.host?.name;
  const guest = roster?.guest;
  const meM = room && members[room.pid];
  const other = room && (room.role === 'host' ? guest && members[guest.pid] : roster?.host && members[roster.host.pid]);
  const link = room && typeof window !== 'undefined' ? `${window.location.origin}/?room=${room.code}` : '';
  const players = roster ? [
    { slot: 'P1', name: hostName, m: members[roster.host.pid], here: !!members[roster.host.pid], you: room?.role === 'host' },
    { slot: 'P2', name: guest?.name, m: guest && members[guest.pid], here: !!(guest && members[guest.pid]), you: room?.role === 'guest' },
  ] : [];

  const rules = (
    <div className="card rules">
      <h3>Co-op rules</h3>
      <ul>
        <li><b>{COOP_LIVES} team lives</b>, shared. When either of you is knocked out or falls off, the team spends a life and that player respawns in about a second.</li>
        <li>With no team lives left, a knocked-out player sits out. <b>You lose</b> when both of you are out, or when the clock runs out.</li>
        <li><b>You win</b> when every bot is out. Each of you has your own health bar.</li>
        <li>The host&apos;s device runs the bots and keeps the score. The bots watch each of you separately and react to whoever they saw do it.</li>
      </ul>
    </div>
  );

  return (
    <div className="panel coop">
      {phase === 'menu' && (
        <div className="coopmenu">
          <h2>👥 Play with a Friend</h2>
          <p className="muted small">Two players, two devices, one team against the bots. One of you creates a room; the other joins with its code or link.</p>
          <div className="namefield">
            <label htmlFor="cname">Your game name</label>
            <input id="cname" value={nameDraft} placeholder={DEFAULT_NAME} autoComplete="nickname" spellCheck={false} maxLength={NAME_MAX * 4}
              onChange={(e) => setNameDraft(cleanName(e.target.value, { forDisplay: false }))} onBlur={() => commitName()} />
          </div>
          {!netReady() && <p className="padnotice">Online play is not set up on this server yet. Solo play works as normal.</p>}
          {initialCode && <p className="small">You were invited to room <b>{initialCode}</b>. Pick a name and join.</p>}
          <div className="row">
            <button className={initialCode ? 'btn secondary' : 'btn'} autoFocus={!initialCode} onClick={() => open(newCode(), 'host')} disabled={!netReady()}>Create a room</button>
          </div>
          <div className="joinrow">
            <label htmlFor="ccode">Have a code?</label>
            <input id="ccode" className="codeinput" value={codeDraft} placeholder="ABCDE" autoCapitalize="characters" spellCheck={false} inputMode="text"
              onChange={(e) => setCodeDraft(cleanCode(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') join(); }} />
            <button className={initialCode ? 'btn' : 'btn secondary'} autoFocus={!!initialCode} onClick={() => join()} disabled={!netReady()}>Join</button>
          </div>
          {err && <p className="errnote" role="alert">{err.text}</p>}
          <button className="btn secondary small" onClick={leave}>Back</button>
        </div>
      )}

      {phase === 'connecting' && (
        <div className="coopmenu">
          <h2>Connecting…</h2>
          <p className="muted">Opening the room. This takes a second or two.</p>
          <button className="btn secondary small" onClick={leave}>Cancel</button>
        </div>
      )}

      {phase === 'error' && (
        <div className="coopmenu">
          <h2>{err?.kind === 'hostleft' ? 'Room closed' : "Couldn't join"}</h2>
          <p className="errnote" role="alert">{err?.text}</p>
          <div className="row">
            <button className="btn" autoFocus onClick={() => { setErr(null); setPhase('menu'); }}>{err?.kind === 'hostleft' ? 'Play with a Friend again' : 'Try again'}</button>
            <button className="btn secondary" onClick={leave}>Home</button>
          </div>
        </div>
      )}

      {phase === 'lobby' && room && roster && (
        <div className="lobby">
          <div className="lobbyhead">
            <div>
              <p className="muted small">ROOM CODE</p>
              <p className="roomcode" aria-label={`Room code ${room.code.split('').join(' ')}`}>{room.code}</p>
            </div>
            {room.role === 'host' && (
              <div className="share">
                <button className="btn secondary small" onClick={() => { navigator.clipboard?.writeText(link).then(() => setCopied(true)); }}>{copied ? 'Link copied ✓' : 'Copy invite link'}</button>
                <p className="muted small">{link}</p>
              </div>
            )}
          </div>
          <div className="roster">
            {players.map((p) => (
              <div key={p.slot} className={`seat ${p.slot.toLowerCase()}${p.here ? '' : ' empty'}`}>
                <Marker slot={p.slot} />
                {p.name ? <b>{p.name}{p.you ? ' (you)' : ''}</b> : <span className="muted">Waiting for a friend to join…</span>}
                {p.here && <span className="small">{p.m?.practiced ? 'Practice ✓' : 'Practice not done'} · {p.m?.ready ? <b className="ok">READY</b> : 'not ready'}</span>}
                {p.name && !p.here && <span className="muted small">Disconnected</span>}
                <span className="muted small">{p.slot === 'P1' ? 'Teal jacket, cap' : 'Amber jacket, radio pack'}</span>
              </div>
            ))}
          </div>
          <div className="arenapick">
            <span className="small">Arena:</span>
            {room.role === 'host' ? LEVELS.map((l, i) => (
              <button key={l.name} className={`btn small ${levelIdx === i ? '' : 'secondary'}`} onClick={() => pickLevel(i)}>{l.name}</button>
            )) : <b>{LEVELS[roster.levelIdx || 0].name}</b>}
          </div>
          {rules}
          <div className="readyrow">
            {!practised ? (
              <>
                <p className="small">New on this device ({DEVICE_NAME[dev.device]})? A 40-second practice with a dummy shows the controls.</p>
                {meM?.ready ? (
                  <button className="btn secondary" onClick={() => setReady(false)}>Not ready</button>
                ) : (
                  <>
                    <button className="btn" autoFocus onClick={() => { setRunKey((k) => k + 1); setPhase('practice'); }}>Start practice</button>
                    <button className="btn secondary" onClick={() => setReady(true)}>Skip practice, I'm ready</button>
                  </>
                )}
              </>
            ) : (
              <>
                <button className={`btn ${meM?.ready ? 'secondary' : ''}`} autoFocus onClick={() => setReady(!meM?.ready)}>{meM?.ready ? 'Not ready' : "I'm ready"}</button>
                <button className="btn secondary small" onClick={() => { setRunKey((k) => k + 1); setPhase('practice'); }}>Replay practice</button>
              </>
            )}
            <p className="muted small">{!other ? 'Waiting for the other player.' : meM?.ready && other?.ready ? 'Starting…' : meM?.ready ? 'Waiting for the other player to be ready.' : 'The fight starts when both players are ready.'}</p>
          </div>
          <button className="btn secondary small" onClick={leave}>Leave room</button>
        </div>
      )}

      {phase === 'result' && result && room && (() => {
        const r = result.result;
        return (
          <div className="lobby">
            {aiOpen && report(r.aiLog || [], () => setAiOpen(false))}
            <h1 className="logo result" style={{ color: r.won ? '#2ecc71' : '#ff6b6b' }}>{r.won ? 'TEAM WIN' : 'DEFEATED'}</h1>
            <p className="tag">{r.reason} Round {result.round} · {LEVELS[result.levelIdx].name}</p>
            <div className="card stats coopstats">
              <table>
                <thead><tr><th /><th>KOs</th><th>Damage</th><th>Bombs hit / thrown</th><th>Punch hits</th><th>Falls</th><th>Power-ups</th></tr></thead>
                <tbody>
                  {(r.players || []).map((p) => (
                    <tr key={p.pid}><td><Marker slot={p.slot} /> {p.name}{p.pid === room.pid ? ' (you)' : ''}</td><td>{p.stats.kos}</td><td>{p.stats.damageDealt}</td><td>{p.stats.bombHits} / {p.stats.bombsThrown}</td><td>{p.stats.punchHits}</td><td>{p.stats.falls}</td><td>{p.stats.powerups}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="totalrow"><span>Team score</span><b>{r.score}</b></div>
              <div><span>Team lives left</span><b>{r.lives}</b></div>
            </div>
            {result.director && (
              <div className="card ai">
                <h3>🎚️ AI director (one change per team round)</h3>
                <p className="small">{describeRecord(result.director)}</p>
                <p className="muted small">{result.director.why} Applies to the next co-op round.</p>
              </div>
            )}
            <div className="card ai">
              <h3>🧠 AI coach (your own numbers)</h3>
              {coach?.loading ? <p className="muted">Reading your round… you can rematch now, the tip will wait.</p> : coach?.res ? (
                <>
                  <p className="small">{coach.res.observation}</p>
                  <p><b>{renderTip(coach.res.tip)}</b></p>
                  <p className="muted small">Passage <code>{coach.res.sourceId}</code> · {coach.res.mode === 'live' ? 'live model, checked against your stats' : `playbook tip (fallback: ${coach.res.reason === 'no-key' ? 'no model key' : coach.res.reason})`}</p>
                </>
              ) : <p className="muted">Coach unavailable this round.</p>}
            </div>
            <div className="readyrow">
              <button className={`btn ${meM?.ready ? 'secondary' : ''}`} autoFocus onClick={() => setReady(!meM?.ready)}>{meM?.ready ? 'Cancel rematch' : 'Rematch'}</button>
              <button className="btn secondary small" onClick={() => setAiOpen(true)}>How the AI reacted</button>
              <button className="btn secondary small" onClick={() => { setReady(false); setPhase('lobby'); st.current.phase = 'lobby'; }}>Back to the room</button>
              <button className="btn secondary small" onClick={leave}>Leave room</button>
              <p className="muted small">{!other ? 'The other player has left the room.' : meM?.ready ? (other?.ready ? 'Starting…' : 'Waiting for the other player…') : other?.ready ? 'The other player wants a rematch.' : 'Rematch starts when both players press it.'}</p>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
