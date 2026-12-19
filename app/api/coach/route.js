// /api/coach: one grounded tip per round (RAG over the playbook).
// Retrieval and validation live in lib/coach.js; the model call is in lib/llm.js. The model only rephrases a retrieved passage for these
// facts; if there is no key, the call times out, or the answer fails validation, the verified playbook
// tip is returned at once and labelled as a fallback. The request never contains the player's name.
import { hasKey, generate, CHAT_MODEL } from '@/lib/llm';
import { parseFacts, retrieve, fallbackAnswer, validate, COACH_SYSTEM, COACH_SCHEMA, coachPrompt, PLAYBOOK_VERSION } from '@/lib/coach';

export const runtime = 'nodejs';
const TIMEOUT_MS = 4500;

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Request body is not valid JSON.' }, { status: 400 });
  }
  const { facts, error } = parseFacts(body);
  if (error) return Response.json({ error }, { status: 400 });

  const retrieved = retrieve(facts);
  const base = { retrieved: retrieved.entries.map(({ id, title, excerpt, score }) => ({ id, title, excerpt, score })), thin: retrieved.thin, playbookVersion: PLAYBOOK_VERSION };
  if (!hasKey()) return Response.json({ ...base, ...fallbackAnswer(facts, retrieved, 'no-key') });

  const t0 = Date.now();
  try {
    const out = await Promise.race([
      generate({ system: COACH_SYSTEM, prompt: coachPrompt(facts, retrieved), json: true, schema: COACH_SCHEMA, temperature: 0.3 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
    ]);
    const problems = validate(out, facts, retrieved);
    if (problems.length) return Response.json({ ...base, ...fallbackAnswer(facts, retrieved, `invalid: ${problems.join('; ')}`), rejected: out });
    return Response.json({ ...base, observation: out.observation, tip: out.tip, sourceId: out.sourceId, mode: 'live', model: CHAT_MODEL, ms: Date.now() - t0 });
  } catch (err) {
    const reason = err?.message === 'timeout' ? 'timeout' : 'error';
    console.error('Coach model call failed, serving the playbook tip:', err?.message);
    return Response.json({ ...base, ...fallbackAnswer(facts, retrieved, reason) });
  }
}
