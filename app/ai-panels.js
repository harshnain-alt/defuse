'use client';

// "How the AI reacted" and the AI Lab comparison. Everything shown here comes from logged events:
// the engine's AI log (what a bot saw, chose and what followed), the director's round record and the
// coach's response. Nothing is generated for display.
import { describeRecord } from '@/lib/game/director';

const VISIBLE = {
  flank: 'FLANK tag and a dashed route round the far end',
  direct: 'No tag: keeps to the short route',
  space: 'BACK OFF tag and a dashed route to throwing range',
  cover: 'COVER tag and a dashed route behind cover',
  angle: 'NEW ANGLE tag and a dashed route to a clear throwing spot',
  stand: 'No tag: holds position and keeps throwing',
};

// Which observation each kind of decision answers to.
const CAUSE = { space: /rushed/, cover: /rushed/, stand: /rushed/, flank: /retreated/, direct: /retreated/ };

// Pair each decision with the observation that caused it and the result after it (same bot).
// A clear-angle move has no separate observation: its cause (throws blocked by cover) is in the decision itself.
export function decisionRows(log, max = 3) {
  const rows = [];
  log.forEach((e, i) => {
    if (e.kind !== 'chose') return;
    const re = CAUSE[e.data.action];
    // Same bot, same player (co-op: the bot reacts to the player it watched).
    const seen = re && [...log.slice(0, i)].reverse().find((x) => x.bot === e.bot && x.kind === 'saw' && re.test(x.text) && e.t - x.t <= 3 && (x.data.pid || null) === (e.data.pid || null));
    const reason = e.text.split(': ').slice(1).join(': ');
    const saw = seen || (reason ? { text: reason.charAt(0).toUpperCase() + reason.slice(1) } : null);
    const after = log.slice(i + 1).find((x) => x.bot === e.bot && x.kind === 'result');
    rows.push({ t: e.t, bot: e.bot, slot: e.data.slot || null, saw: saw?.text || '(no matching observation)', chose: e.text, visible: VISIBLE[e.data.action] || '', after: after ? `${after.text} (${after.t} s)` : 'Nothing yet.' });
  });
  return rows.slice(-max).reverse();
}

const ago = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function AIReport({ log, director, directorEarlier, coach, renderTip, onClose }) {
  const rows = decisionRows(log || []);
  return (
    <div className="aireport" role="dialog" aria-label="How the AI reacted">
      <div className="aihead">
        <h2>How the AI reacted</h2>
        <button className="btn secondary small" autoFocus onClick={onClose}>Close</button>
      </div>

      <section className="airow">
        <h3>🤖 Opponents <span className="muted small">observed a player → decided → what you saw</span></h3>
        {rows.length ? rows.map((r) => (
          <div key={`${r.t}${r.bot}`} className="aichain">
            {r.slot && <span><b>Player</b> <span className={`slotchip ${r.slot.toLowerCase()}`}>{r.slot === 'P2' ? '◆' : '●'} {r.slot}</span> {r.bot} was reacting to this player</span>}
            <span><b>Saw</b> {r.saw}</span>
            <span><b>Chose</b> {r.chose}</span>
            <span><b>On screen</b> {r.visible}</span>
            <span><b>Then</b> {r.after}</span>
          </div>
        )) : <p className="muted">No tactical decisions yet. Rush a bomber, or retreat behind cover from a grunt, and watch for their tags.</p>}
      </section>

      <section className="airow">
        <h3>🎚️ Director <span className="muted small">round evidence → old and new setting → next round</span></h3>
        {director ? (
          <div className="aichain">
            {directorEarlier && <span className="earlier">Recorded earlier at {ago(director.at)}, not from this session.</span>}
            <span><b>Round {director.roundNumber}</b> ({director.level}): {director.why}</span>
            <span><b>Evidence</b> lives lost {director.signals.livesLost} (edge {director.signals.lostAtEdge}, blasts {director.signals.lostToBlasts}, punches {director.signals.lostToPunches}) · round {director.signals.elapsed} s · under pressure {Math.round(director.signals.pressureShare * 100)}% · bomb accuracy {director.signals.throwAccuracy === null ? `n/a (${director.signals.throws} thrown)` : `${Math.round(director.signals.throwAccuracy * 100)}%`}</span>
            <span><b>Change</b> {describeRecord(director)}</span>
            <span><b>Takes effect</b> round {director.takesEffect.roundNumber}: {director.takesEffect.level} ({director.takesEffect.how})</span>
          </div>
        ) : <p className="muted">No completed round yet. Finish a round to see the director's decision.</p>}
      </section>

      <section className="airow">
        <h3>🧠 Coach <span className="muted small">measured fact → playbook passage → tip</span></h3>
        {coach?.res ? (
          <div className="aichain">
            {coach.earlier && <span className="earlier">Recorded earlier at {ago(coach.at)}, not from this session.</span>}
            <span><b>Fact</b> {coach.res.observation}</span>
            <span><b>Retrieved</b> {coach.res.retrieved.map((x) => x.id).join(', ')} → used <code>{coach.res.sourceId}</code>: “{coach.res.retrieved.find((x) => x.id === coach.res.sourceId)?.excerpt}”</span>
            <span><b>Tip</b> {renderTip(coach.res.tip)}</span>
            <span><b>Source</b> {coach.res.mode === 'live' ? `Live model (${coach.res.model}), validated` : `Fallback playbook tip (${coach.res.reason})`} · {coach.res.playbookVersion}</span>
          </div>
        ) : <p className="muted">{coach?.loading ? 'Coach is reading the round…' : 'No coach tip yet. It appears after a round.'}</p>}
      </section>
    </div>
  );
}

// ---------- AI Lab comparison ----------
function summarise(tr) {
  const log = tr.log || [];
  const count = (bot, action) => log.filter((e) => e.bot === bot && e.kind === 'chose' && e.data.action === action).length;
  const res = (re) => log.filter((e) => e.kind === 'result' && re.test(e.text)).length;
  // Co-op run: the same counts per player, so it shows who each bot was reacting to.
  const by = (slot) => log.filter((e) => e.kind === 'chose' && e.data.slot === slot).length;
  const pl = tr.players || null;
  return {
    did: pl ? pl.flatMap((p) => [
      [`${p.slot} rushes at Pinky`, p.facts.rushes],
      [`${p.slot} retreats behind the barrier`, p.facts.retreats],
    ]) : [
      ['Rushes at Pinky (seen by her)', tr.facts.rushes],
      ['Retreats behind the barrier (seen by Rusty)', tr.facts.retreats],
      ['Your bombs / punches', `${tr.stats.bombsThrown} / ${tr.stats.punches}`],
    ],
    reactedTo: pl ? pl.map((p) => [`Bot decisions about ${p.slot}`, by(p.slot)]) : null,
    chose: [
      ['Pinky backed off', count('Pinky', 'space')],
      ['Pinky ducked behind cover', count('Pinky', 'cover')],
      ['Pinky stood her ground', count('Pinky', 'stand')],
      ['Pinky moved for a clear angle', count('Pinky', 'angle')],
      ['Rusty took the open flank', count('Rusty', 'flank')],
      ['Rusty kept the short way', count('Rusty', 'direct')],
    ],
    happened: [
      ['Bot bombs that hit you', res(/bomb hit/)],
      ['Bot punches that landed', res(/punch landed/)],
      ['Bot bombs stopped by the barrier', res(/bounced off|blocked .*blast/)],
    ],
    kinds: new Set(log.filter((e) => e.kind === 'chose').map((e) => `${e.bot}:${e.data.action}`)),
  };
}

const RUN_TITLE = { A: 'rush Pinky', B: 'hold behind the barrier', C: 'co-op: P1 rushes Pinky, P2 holds the barrier' };

export function LabCompare({ traces }) {
  const A = traces.A && summarise(traces.A);
  const B = traces.B && summarise(traces.B);
  const C = traces.C && summarise(traces.C);
  const same = A && B && A.kinds.size === B.kinds.size && [...A.kinds].every((k) => B.kinds.has(k));
  const col = (key, tr, S) => (
    <div className="labcol" key={key}>
      <h3>Run {key}: {RUN_TITLE[key]}</h3>
      {!tr ? <p className="muted">Not recorded yet.</p> : (
        <>
          <p className="muted small">Recorded {ago(tr.recordedAt)} · seed {tr.seed} · {Math.round(tr.facts.elapsed)} s</p>
          <h4>{S.reactedTo ? 'What each player did' : 'What you did'}</h4>
          <table><tbody>{S.did.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          {S.reactedTo && <table><tbody>{S.reactedTo.map(([k, v]) => <tr key={k} className={v ? 'hit' : ''}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>}
          <h4>What the bots chose</h4>
          <table><tbody>{S.chose.map(([k, v]) => <tr key={k} className={v ? 'hit' : ''}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          <h4>What happened</h4>
          <table><tbody>{S.happened.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          <h4>Decision trace</h4>
          <ol className="trace">
            {decisionRows(tr.log, 4).reverse().map((r) => (
              <li key={`${r.t}${r.bot}`}><b>{r.t} s</b> {r.saw} → <b>{r.chose}</b> → {r.after}</li>
            ))}
            {!decisionRows(tr.log, 1).length && <li className="muted">No tactical decision in this run.</li>}
          </ol>
        </>
      )}
    </div>
  );
  return (
    <>
      {same && <p className="samewarn">Both runs produced the same set of decisions. The play styles were not different enough to trigger different choices: rush Pinky harder in A, or keep the barrier between you and Rusty in B.</p>}
      <div className="labgrid">{col('A', traces.A, A)}{col('B', traces.B, B)}</div>
      {C ? <div className="labgrid one">{col('C', traces.C, C)}</div> : null}
    </>
  );
}
