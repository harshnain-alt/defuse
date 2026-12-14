// /api/director: the AI director (adaptive difficulty).
// After each level it reads how the player did and sets the bots for the next level.
// Gemini returns JSON; the code clamps every value to safe limits before the game uses it.
import { hasKey, generate } from '@/lib/gemini';
import { clampSettings, SETTING_LIMITS } from '@/lib/game/config';

export const runtime = 'nodejs';

const SYSTEM = `You are the AI director of an arcade arena game where one player fights bots with bombs and punches.
After each level you get the player's stats and the current bot settings. Pick the bot settings for the NEXT level
so the game stays challenging but fair: if the player dominated, make bots tougher; if the player struggled, ease off a bit.
Settings and allowed ranges:
- botAccuracy ${SETTING_LIMITS.botAccuracy.join('–')}: higher = bots aim better
- botAggression ${SETTING_LIMITS.botAggression.join('–')}: higher = bots throw more often
- botSpeed ${SETTING_LIMITS.botSpeed.join('–')}: movement speed multiplier
- reaction ${SETTING_LIMITS.reaction.join('–')}: seconds between bot decisions (LOWER = faster, harder)
- powerupEvery ${SETTING_LIMITS.powerupEvery.join('–')}: seconds between power-up crates (lower = more help)
Change each value by small steps (at most about 0.15, or 2 seconds for powerupEvery).
Also write "message": one short, fun sentence (max 20 words) shown to the player explaining what you changed and why.`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    botAccuracy: { type: 'NUMBER' }, botAggression: { type: 'NUMBER' }, botSpeed: { type: 'NUMBER' },
    reaction: { type: 'NUMBER' }, powerupEvery: { type: 'NUMBER' }, message: { type: 'STRING' },
  },
  required: ['botAccuracy', 'botAggression', 'botSpeed', 'reaction', 'powerupEvery', 'message'],
};

// Fallback when there is no key or Gemini fails.
function rules(stats, won, cur) {
  const s = { ...cur };
  const dominated = won && stats.livesLost === 0 && stats.damageTaken < 60;
  const struggled = !won || stats.livesLost >= 1;
  let message;
  if (dominated) {
    s.botAccuracy += 0.12; s.botAggression += 0.12; s.botSpeed += 0.06; s.reaction -= 0.05; s.powerupEvery += 1;
    message = 'You made that look easy. The bots aim better and react faster now.';
  } else if (struggled) {
    s.botAccuracy -= 0.1; s.botAggression -= 0.1; s.reaction += 0.04; s.powerupEvery -= 2;
    message = 'Tough round. The bots ease off a little and more power-ups will drop.';
  } else {
    s.botAccuracy += 0.05; s.botAggression += 0.05;
    message = 'Solid round. The bots get a little sharper.';
  }
  return { settings: clampSettings(s), message };
}

export async function POST(req) {
  const { stats = {}, won = false, level = 1, settings = {} } = await req.json();
  const cur = clampSettings(settings);
  if (hasKey()) {
    try {
      const out = await generate({
        system: SYSTEM,
        prompt: JSON.stringify({ levelJustPlayed: level, won, stats, currentSettings: cur }),
        json: true,
        schema: SCHEMA,
        temperature: 0.3,
      });
      return Response.json({ settings: clampSettings(out), message: String(out.message || '').slice(0, 160), source: 'gemini' });
    } catch (err) {
      console.error('Director Gemini error, using rules:', err?.message);
    }
  }
  return Response.json({ ...rules(stats, won, cur), source: 'rules' });
}
