// AI director: fair, bounded difficulty between rounds.
// Each level has its own base settings, so the three levels stay distinct and get harder in order.
// After a round the director reads a few reliable signals and moves at most two settings by one step,
// inside that level's allowed range. In-fight tactics (what a bot decides mid-fight) live in the engine.

// windup: seconds a bot visibly winds up (planted feet, raised glove or held bomb) before a punch or throw lands.
// botAccuracy: 1 = perfect aim; lower adds aim error.
// The windup ranges do not overlap, so a later level is always at least as fast as an earlier one,
// and the shortest windup anywhere (0.24 s) still leaves a human reaction window.
export const LEVEL_BASE = [
  { windup: 0.46, botAccuracy: 0.5, botAggression: 0.6, botSpeed: 1, reaction: 0.3, powerupEvery: 7 },
  { windup: 0.36, botAccuracy: 0.6, botAggression: 0.7, botSpeed: 1.05, reaction: 0.27, powerupEvery: 8 },
  { windup: 0.28, botAccuracy: 0.7, botAggression: 0.8, botSpeed: 1.1, reaction: 0.24, powerupEvery: 9 },
];
export const LEVEL_RANGE = [
  { windup: [0.4, 0.56], botAccuracy: [0.4, 0.6] },
  { windup: [0.32, 0.4], botAccuracy: [0.5, 0.7] },
  { windup: [0.24, 0.32], botAccuracy: [0.6, 0.8] },
];
export const STEP = { windup: 0.04, botAccuracy: 0.05 };
export const MIN_ROUND = 20; // seconds: shorter rounds are too little evidence to change anything
export const ZERO = { windup: 0, botAccuracy: 0 };

const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));

export function settingsFor(levelIdx, offsets = ZERO) {
  const i = Math.max(0, Math.min(LEVEL_BASE.length - 1, levelIdx));
  const s = { ...LEVEL_BASE[i] };
  for (const k of Object.keys(LEVEL_RANGE[i])) s[k] = r2(clamp(s[k] + (offsets[k] || 0), LEVEL_RANGE[i][k]));
  return s;
}

// The signals the director trusts. Each comes from counted game events, never from guesses.
export function signals(result) {
  const st = result?.stats || {};
  const f = result?.facts || {};
  const elapsed = Number(f.elapsed ?? st.timeUsed ?? 0);
  const throws = Number(st.bombsThrown || 0);
  return {
    won: !!result?.won,
    elapsed: Math.round(elapsed),
    livesLost: Number(st.livesLost || 0),
    lostAtEdge: Number(st.falls || 0),
    lostToBlasts: Number(st.deathsByBomb || 0),
    lostToPunches: Number(st.deathsByPunch || 0),
    pressureShare: elapsed > 0 ? Math.round((Number(f.pressureTime || 0) / elapsed) * 100) / 100 : 0,
    throws,
    throwAccuracy: throws >= 3 ? Math.round((Number(st.bombHits || 0) / throws) * 100) / 100 : null, // too few throws = no signal
    clearTime: result?.won ? Math.round(elapsed) : null,
  };
}

// Verdict and the one or two steps that follow from it.
export function decide(sig) {
  if (!sig.won && sig.elapsed < MIN_ROUND) {
    return { verdict: 'neutral', why: `Round lasted ${sig.elapsed} s, under ${MIN_ROUND} s: too little evidence to change anything.`, delta: {} };
  }
  if (!sig.won || sig.livesLost >= 2) {
    const delta = { windup: +STEP.windup };
    const causes = [];
    if (sig.lostAtEdge) causes.push(`${sig.lostAtEdge} at the edge`);
    if (sig.lostToBlasts) causes.push(`${sig.lostToBlasts} to blasts`);
    if (sig.lostToPunches) causes.push(`${sig.lostToPunches} to punches`);
    let why = `${sig.won ? 'Won but lost' : 'Lost the round and'} ${sig.livesLost} ${sig.livesLost === 1 ? 'life' : 'lives'}${causes.length ? ` (${causes.join(', ')})` : ''}.`;
    if (sig.lostToBlasts >= 2) {
      delta.botAccuracy = -STEP.botAccuracy;
      why += ' Two or more lives went to blasts, so bombs also aim a little worse.';
    }
    return { verdict: 'struggled', why, delta };
  }
  if (sig.won && sig.livesLost === 0 && sig.pressureShare < 0.6) {
    const delta = { windup: -STEP.windup };
    let why = `Clean win: no lives lost, cleared in ${sig.clearTime} s, under pressure ${Math.round(sig.pressureShare * 100)}% of the time.`;
    if (sig.throwAccuracy !== null && sig.throwAccuracy >= 0.4) {
      delta.botAccuracy = +STEP.botAccuracy;
      why += ` Bomb accuracy ${Math.round(sig.throwAccuracy * 100)}%, so bot aim sharpens too.`;
    }
    return { verdict: 'clean', why, delta };
  }
  return {
    verdict: 'neutral',
    why: sig.won
      ? `Won with ${sig.livesLost} life lost and pressure ${Math.round(sig.pressureShare * 100)}% of the time: a fair fight, so nothing changes.`
      : 'Mixed round: nothing changes.',
    delta: {},
  };
}

const LABEL = { windup: 'Enemy wind-up', botAccuracy: 'Bot aim' };
const fmt = (k, v) => (k === 'windup' ? `${v.toFixed(2)} s` : `${Math.round(v * 100)}%`);

// Applies one finished round. Idempotent: the same roundId never applies twice, so opening
// results again, a re-render or a retry cannot stack the adjustment.
// state: { offsets, log: [records] }  →  { state, record }
export function applyRound(state, { roundId, roundNumber, levelIdx, result, levels }) {
  const prev = state.log.find((r) => r.roundId === roundId);
  if (prev) return { state, record: prev, repeated: true };
  const sig = signals(result);
  const d = decide(sig);
  const target = sig.won ? Math.min(levels.length - 1, levelIdx + 1) : levelIdx; // the next round you play
  const offsets = { ...state.offsets };
  for (const [k, v] of Object.entries(d.delta)) offsets[k] = r2((offsets[k] || 0) + v);
  // Keep offsets inside what any level can use, so a long losing streak can't bank extra help.
  offsets.windup = Math.max(-0.16, Math.min(0.16, offsets.windup || 0));
  offsets.botAccuracy = Math.max(-0.2, Math.min(0.2, offsets.botAccuracy || 0));
  const before = settingsFor(target, state.offsets);
  const after = settingsFor(target, offsets);
  const changes = Object.keys(LABEL).map((k) => ({
    param: k, label: LABEL[k], old: before[k], new: after[k], oldText: fmt(k, before[k]), newText: fmt(k, after[k]),
    requested: d.delta[k] || 0,
    atLimit: !!d.delta[k] && before[k] === after[k],
  })).filter((c) => c.requested || c.old !== c.new);
  const record = {
    roundId, roundNumber, levelIdx, level: levels[levelIdx].name, at: Date.now(),
    signals: sig, verdict: d.verdict, why: d.why, changes,
    takesEffect: { roundNumber: roundNumber + 1, levelIdx: target, level: levels[target].name, how: sig.won ? 'next level' : 'retry' },
  };
  return { state: { offsets, log: [...state.log, record] }, record, repeated: false };
}

export function describeRecord(rec) {
  if (!rec) return '';
  const moved = rec.changes.filter((c) => c.old !== c.new);
  if (!moved.length) {
    const lim = rec.changes.find((c) => c.atLimit);
    return lim ? `${lim.label} stays ${lim.oldText}: already at the limit for ${rec.takesEffect.level}.` : 'No change for the next round.';
  }
  return moved.map((c) => `${c.label} ${c.oldText} → ${c.newText}`).join(' · ');
}
