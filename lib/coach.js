// AI coach pipeline (shared by the API route and the tests):
// 1. facts: counted round events (no player name, no free text).
// 2. retrieve: score every playbook entry against the facts, arena and opponents; keep the best 2–3.
// 3. generate (optional): the model gets only the facts and those passages and must return
//    { observation, tip, sourceId }.
// 4. validate: the source must be retrieved, the tip at most 30 words, every number must come from
//    the facts or the passage, controls must be placeholders, and the tip must use the passage's action.
// 5. fallback: anything missing or invalid → the top passage's own verified observation and practice move.
import { PLAYBOOK, PLAYBOOK_VERSION } from './playbook';

const NUM_FIELDS = [
  'level', 'elapsed', 'livesLost', 'lostAtEdge', 'lostToBlasts', 'lostToPunches', 'edgeLossAfterThrow', 'throws', 'throwHits',
  'playerBombsBlocked', 'coverSaves', 'rushes', 'retreats', 'repositions', 'angles', 'flanks', 'stairsVisits', 'laneTime',
  'flankTime', 'pickups', 'punches', 'punchHits', 'botBombHits', 'botPunchHits', 'pressureTime',
];
const THEMES = ['yard', 'rooftop', 'volcano'];
const TYPES = ['grunt', 'bomber', 'ninja', 'boss'];

// Checks and normalises the request. Returns { facts } or { error }.
export function parseFacts(body) {
  const f = body && typeof body === 'object' ? body.facts : null;
  if (!f || typeof f !== 'object') return { error: 'Body must be JSON with a "facts" object.' };
  const out = {};
  for (const k of NUM_FIELDS) {
    const v = f[k] === undefined ? 0 : Number(f[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100000) return { error: `facts.${k} must be a non-negative number.` };
    out[k] = v;
  }
  if (!THEMES.includes(f.theme)) return { error: `facts.theme must be one of ${THEMES.join(', ')}.` };
  out.theme = f.theme;
  out.opponents = Array.isArray(f.opponents) ? f.opponents.filter((t) => TYPES.includes(t)) : [];
  out.won = !!f.won;
  out.lab = !!f.lab;
  out.hasCover = f.theme !== undefined; // every fight arena has cover; the tutorial never reaches the coach
  return { facts: out };
}

export function retrieve(facts, k = 3) {
  const scored = PLAYBOOK.map((p) => ({ p, score: Math.round(p.when(facts) * 100) / 100 })).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score);
  const strong = scored.filter((x) => x.p.id !== 'basics');
  // Thin evidence (a very short round, or nothing measured stands out): the modest basic tip leads.
  const thin = facts.elapsed < 20 || strong.length === 0;
  const list = thin ? scored.filter((x) => x.p.id === 'basics').concat(strong).slice(0, Math.min(k, 2)) : strong.slice(0, k);
  return {
    thin,
    entries: list.map(({ p, score }) => ({ id: p.id, title: p.title, excerpt: p.text, score, observation: p.observe(facts), practice: p.practice(facts) })),
  };
}

export function fallbackAnswer(facts, retrieved, reason) {
  const top = retrieved.entries[0];
  return { observation: top.observation, tip: top.practice, sourceId: top.id, mode: 'fallback', reason };
}

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const RAW_CONTROLS = /\b(space ?bar|space|shift|wasd|arrow keys?|left stick|right trigger|button [abxy]|tap|joystick|key [a-z])\b/i;

export function validate(out, facts, retrieved) {
  const problems = [];
  if (!out || typeof out !== 'object') return ['not an object'];
  const entry = retrieved.entries.find((e) => e.id === out.sourceId);
  if (!entry) problems.push(`sourceId "${out.sourceId}" was not retrieved`);
  if (!out.observation || words(out.observation) > 30) problems.push('observation missing or over 30 words');
  if (!out.tip || words(out.tip) > 30) problems.push('tip missing or over 30 words');
  // A number is allowed if it is a fact as given (15.3) or rounded (15).
  const nums = Object.values(facts).filter((v) => typeof v === 'number');
  const allowed = new Set([...nums.map((v) => String(Math.round(v))), ...nums.map((v) => String(v))]);
  for (const e of retrieved.entries) for (const n of `${e.excerpt} ${e.observation} ${e.practice}`.match(/\d+/g) || []) allowed.add(n);
  for (const n of `${out.observation} ${out.tip}`.match(/\d+(\.\d+)?/g) || []) if (!allowed.has(n)) problems.push(`number ${n} is not in the facts`);
  if (RAW_CONTROLS.test(`${out.observation} ${out.tip}`)) problems.push('names a control directly instead of [BOMB]/[PUNCH]/[MOVE]');
  if (entry) {
    const tip = out.tip.toLowerCase();
    const pt = entry.practice.toLowerCase();
    const acts = PLAYBOOK.find((p) => p.id === entry.id).actions;
    if (!acts.some((a) => tip.includes(a) && (pt.includes(a) || entry.excerpt.toLowerCase().includes(a)))) problems.push('tip does not use the passage\'s action');
  }
  return problems;
}

export const COACH_SYSTEM = `You are the coach in an arcade arena game. You get measured round facts and 2-3 playbook passages.
Write JSON with:
- observation: one sentence (max 25 words) stating what happened, using only numbers that appear in the facts.
- tip: one actionable sentence (max 30 words) the player can practise next round, taken from ONE passage. Controls are nouns: "throw with [BOMB]", "walk with [MOVE]".
- sourceId: the id of that passage.
Rules: do not invent mechanics. Write controls only as [BOMB], [PUNCH] or [MOVE]. No markdown. Do not address the player by name.`;

export const COACH_SCHEMA = {
  type: 'OBJECT',
  properties: { observation: { type: 'STRING' }, tip: { type: 'STRING' }, sourceId: { type: 'STRING' } },
  required: ['observation', 'tip', 'sourceId'],
};

export function coachPrompt(facts, retrieved) {
  const shown = { ...facts };
  delete shown.hasCover;
  return `FACTS (counted by the game):\n${JSON.stringify(shown)}\n\nPASSAGES:\n${retrieved.entries
    .map((e) => `[${e.id}] ${e.excerpt}\nSupported observation: ${e.observation}\nPractice move: ${e.practice}`)
    .join('\n\n')}`;
}

export { PLAYBOOK_VERSION };
