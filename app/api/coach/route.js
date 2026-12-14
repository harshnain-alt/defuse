// /api/coach: the AI coach, using RAG over the strategy playbook.
// 1) turn the player's stats into a description of their problems
// 2) retrieve the closest playbook entries (Gemini embeddings, or keyword match without a key)
// 3) Gemini writes a short tip using ONLY those entries (or we show the top entry directly).
import { hasKey, generate, embed, cosine } from '@/lib/gemini';
import { PLAYBOOK } from '@/lib/playbook';

export const runtime = 'nodejs';
const TOP_K = 3;
let playbookVectors = null;

// Describe what went wrong in words, so retrieval can match it to playbook entries.
function describe(stats, won, level) {
  const s = stats;
  const notes = [];
  if (s.falls > 0) notes.push(`fell off the edge ${s.falls} times (ring out)`);
  if (s.deathsByBomb > 0) notes.push(`knocked out by bomb blasts ${s.deathsByBomb} times, needs to dodge bombs`);
  if (s.deathsByPunch > 0) notes.push(`knocked out by punches ${s.deathsByPunch} times`);
  if (s.selfHits > 0) notes.push(`hurt by own bomb ${s.selfHits} times (self damage)`);
  if (s.bombsThrown >= 4 && s.bombHits / s.bombsThrown < 0.35) notes.push(`bomb aim is poor: ${s.bombHits} hits from ${s.bombsThrown} thrown, misses moving targets`);
  if (s.bombsThrown < 3) notes.push('hardly threw any bombs, mostly punch');
  if (s.punches < 3) notes.push('hardly used punch');
  if (s.powerups === 0) notes.push('did not pick up any power-up crates');
  if (s.timeLeft !== undefined && s.timeLeft < 20) notes.push('almost ran out of time, too slow');
  if (!won && s.timeLeft === 0) notes.push('timer ran out');
  if (s.livesLost >= 2) notes.push('lost many lives, low health');
  if (level === 3) notes.push('fighting the boss Big Boom and a ninja');
  if (level === 2) notes.push('fighting a fast ninja on the rooftop');
  if (won && notes.length === 0) notes.push('won cleanly; wants tips for faster ring outs and more points');
  return notes.join('; ');
}

function keywordRetrieve(query) {
  const words = (query.toLowerCase().match(/[a-z]+/g) || []).filter((w) => w.length > 3);
  return PLAYBOOK.map((p) => {
    const hay = `${p.title} ${p.tags} ${p.text}`.toLowerCase();
    const tags = p.tags.toLowerCase();
    let score = 0;
    for (const w of words) if (hay.includes(w)) score += tags.includes(w) ? 2 : 1;
    return { ...p, score };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_K);
}

async function retrieve(query) {
  if (!hasKey()) return keywordRetrieve(query);
  try {
    if (!playbookVectors) playbookVectors = await embed(PLAYBOOK.map((p) => `${p.title}. ${p.text}`));
    const [q] = await embed([query]);
    return PLAYBOOK.map((p, i) => ({ ...p, score: cosine(q, playbookVectors[i]) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_K);
  } catch (err) {
    console.error('Embedding failed, keyword retrieval instead:', err?.message);
    return keywordRetrieve(query);
  }
}

export async function POST(req) {
  const { stats = {}, won = false, level = 1 } = await req.json();
  const problems = describe(stats, won, level);
  const tips = await retrieve(problems);
  const sources = tips.map((t) => t.title);

  if (hasKey()) {
    try {
      const tip = await generate({
        system:
          'You are a friendly arcade coach. Using ONLY the playbook entries given, write 2 short sentences of advice for this player, ' +
          'aimed at their biggest problem. Mention one number from their stats. Plain text, no markdown, max 45 words.',
        prompt: `Player ${won ? 'won' : 'lost'} level ${level}.\nProblems: ${problems}\nStats: ${JSON.stringify(stats)}\n\nPLAYBOOK:\n` +
          tips.map((t) => `[${t.title}] ${t.text}`).join('\n'),
        temperature: 0.5,
      });
      if (tip) return Response.json({ tip, sources, source: 'gemini' });
    } catch (err) {
      console.error('Coach Gemini error, using playbook text:', err?.message);
    }
  }
  return Response.json({ tip: `${tips[0].title}: ${tips[0].text}`, sources, source: 'playbook' });
}
