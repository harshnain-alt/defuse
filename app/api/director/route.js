// /api/director: the same bounded rules the game uses between rounds (lib/game/director.js).
// The game applies them on the device so a round can never be adjusted twice; this route returns the
// decision for a given round so it can be checked from outside the game.
import { signals, decide, settingsFor, LEVEL_RANGE } from '@/lib/game/director';

export const runtime = 'nodejs';

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Request body is not valid JSON.' }, { status: 400 });
  }
  const level = Number(body?.level);
  if (!body?.stats || typeof body.stats !== 'object' || !Number.isInteger(level) || level < 1 || level > LEVEL_RANGE.length) {
    return Response.json({ error: 'Body needs "stats" (object) and "level" (1-3).' }, { status: 400 });
  }
  const sig = signals({ won: !!body.won, stats: body.stats, facts: body.facts || {} });
  const d = decide(sig);
  return Response.json({ signals: sig, verdict: d.verdict, why: d.why, delta: d.delta, base: settingsFor(level - 1), range: LEVEL_RANGE[level - 1] });
}
