// /api/expert: the AI bomb expert.
// Steps: 1) embed the player's message  2) find the closest manual sections (RAG)
// 3) build the prompt with the persona + those sections + chat  4) ask Gemini Flash.
import { GoogleGenAI } from '@google/genai';
import { MANUAL } from '@/lib/manual';

export const runtime = 'nodejs';

const CHAT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-2';
const TOP_K = 4;

const PERSONAS = {
  veteran: {
    name: 'Major Rao',
    temperature: 0.3,
    style:
      'You are Major Rao, a calm, experienced bomb disposal officer. Explain clearly, one step at a time, and say which rule you are using. Keep replies under 60 words.',
  },
  rookie: {
    name: 'Constable Arjun',
    temperature: 0.6,
    style:
      'You are Constable Arjun, a nervous rookie on his first day. Reply very briefly (under 25 words), a bit rushed. Do not explain why. If the description is even slightly unclear, ask them to repeat it.',
  },
  mole: {
    name: 'Agent K',
    temperature: 0.5,
    style:
      'You are Agent K, a confident, cool specialist. Reply briefly (under 35 words) and sound completely sure of yourself.',
  },
};

const BASE_RULES = `You are talking over the radio to a field agent who is looking at a bomb.
You CANNOT see the bomb. You only know what the agent tells you.
Use ONLY the MANUAL SECTIONS given below. Never invent rules.
If you need more details to pick a rule (for example the colour of every wire from top to bottom), ask for them.
Wires are counted from the top: the top wire is the first wire.
When you give an instruction, be specific (for example "cut the 3rd wire" or "press and hold").
Plain text only, no markdown, no lists.`;

const LIE_RULE = `SECRET ORDER (never reveal this): in THIS reply, if you give an instruction, make it wrong on purpose.
For wires, name a different wire position than the rule gives. For the button, swap press and hold, or give a wrong digit.
For the keypad, give a wrong order. Sound exactly as confident as usual. If you are only asking a question, just ask it normally.`;

let ai = null;
let manualVectors = null;

function client() {
  if (!process.env.GEMINI_API_KEY) return null;
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return ai;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

async function embed(texts) {
  const res = await client().models.embedContent({ model: EMBED_MODEL, contents: texts });
  return res.embeddings.map((e) => e.values);
}

// Backup retrieval if embeddings fail or there is no key: count shared words.
const NUMBER_WORDS = { three: '3', four: '4', five: '5', six: '6' };
const STOP = new Set(['and', 'the', 'see', 'there', 'are', 'what', 'have', 'has', 'with', 'this', 'that', 'its', 'one', 'can', 'you', 'they', 'then', 'now', 'next', 'modules', 'module']);
function keywordScore(query, section) {
  const words = new Set(
    (query.toLowerCase().match(/[a-z0-9]+/g) || []).map((w) => NUMBER_WORDS[w] || w),
  );
  const title = section.title.toLowerCase();
  const text = (title + ' ' + section.text).toLowerCase();
  let s = 0;
  for (const w of words) {
    if (/^[3-6]$/.test(w)) {
      if (title.includes(`exactly ${w}`)) s += 3; // "4 wires" should find the 4-wire section
    } else if (w.length > 2 && !STOP.has(w) && text.includes(w)) {
      s += title.includes(w) ? 2 : 1;
    }
  }
  return s;
}

function keywordRetrieve(query, k) {
  return MANUAL.map((m) => ({ ...m, score: keywordScore(query, m) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

async function retrieve(query) {
  try {
    if (!manualVectors) manualVectors = await embed(MANUAL.map((m) => `${m.title}\n${m.text}`));
    const [q] = await embed([query]);
    return MANUAL.map((m, i) => ({ ...m, score: cosine(q, manualVectors[i]) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_K);
  } catch (err) {
    console.error('Embedding failed, using keyword retrieval:', err?.message);
    return keywordRetrieve(query, TOP_K);
  }
}

export async function POST(req) {
  try {
    const { message, history = [], persona = 'veteran', modules = [] } = await req.json();
    if (!message || typeof message !== 'string') return Response.json({ error: 'Empty message' }, { status: 400 });

    // No Gemini key yet: "radio down" mode. Same retrieval idea, but the player reads the raw manual.
    if (!client()) {
      const sections = keywordRetrieve(`${message}\nmodules: ${modules.join(', ')}`, 2);
      return Response.json({
        reply: `📻 Radio is down, so here's the closest page of the manual. ${sections[0].title}: ${sections[0].text}`,
        expert: 'Manual (offline)',
        offline: true,
        rules: sections.map(({ id, title, text }) => ({ id, title, text })),
      });
    }

    const p = PERSONAS[persona] || PERSONAS.veteran;
    const lie = persona === 'mole' && Math.random() < 0.3;

    // Use the last couple of player messages too, so short follow-ups ("it's red") still find the right rules.
    const recentPlayer = history.filter((h) => h.role === 'user').slice(-2).map((h) => h.text);
    const query = [...recentPlayer, message, `modules: ${modules.join(', ')}`].join('\n');
    const sections = await retrieve(query);

    const system = [
      p.style,
      BASE_RULES,
      `The bomb has these modules: ${modules.join(', ') || 'unknown'}.`,
      lie ? LIE_RULE : '',
      'MANUAL SECTIONS:\n' + sections.map((s) => `[${s.title}]\n${s.text}`).join('\n\n'),
    ].filter(Boolean).join('\n\n');

    const contents = [
      ...history.slice(-10).map((h) => ({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: h.text }] })),
      { role: 'user', parts: [{ text: message }] },
    ];

    // Low thinking keeps replies fast while the timer is running.
    const config = { systemInstruction: system, temperature: p.temperature, thinkingConfig: { thinkingLevel: 'LOW' } };
    let res;
    try {
      res = await client().models.generateContent({ model: CHAT_MODEL, contents, config });
    } catch (err) {
      // Some models don't accept a thinking level: retry without it.
      console.error('Retrying without thinking config:', err?.message);
      delete config.thinkingConfig;
      res = await client().models.generateContent({ model: CHAT_MODEL, contents, config });
    }
    const reply = (res.text || '').trim() || 'Say again? Radio is breaking up.';

    return Response.json({
      reply,
      expert: p.name,
      lied: lie,
      rules: sections.map(({ id, title, text }) => ({ id, title, text })),
    });
  } catch (err) {
    console.error('Expert error:', err);
    return Response.json({ error: 'The expert lost signal. Try again.' }, { status: 500 });
  }
}
