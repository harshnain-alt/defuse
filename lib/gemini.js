// Small server-side helper around the Gemini API.
// If GEMINI_API_KEY is missing, hasKey() is false and callers use their rule-based fallback.
import { GoogleGenAI } from '@google/genai';

export const CHAT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
export const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-2';

let ai = null;
export function hasKey() {
  return Boolean(process.env.GEMINI_API_KEY);
}
function client() {
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return ai;
}

export async function generate({ system, prompt, json = false, schema, temperature = 0.4 }) {
  const config = { systemInstruction: system, temperature, thinkingConfig: { thinkingLevel: 'LOW' } };
  if (json) {
    config.responseMimeType = 'application/json';
    if (schema) config.responseSchema = schema;
  }
  let res;
  try {
    res = await client().models.generateContent({ model: CHAT_MODEL, contents: prompt, config });
  } catch (err) {
    console.error('Retrying without thinking config:', err?.message);
    delete config.thinkingConfig;
    res = await client().models.generateContent({ model: CHAT_MODEL, contents: prompt, config });
  }
  const text = (res.text || '').trim();
  return json ? JSON.parse(text) : text;
}

export async function embed(texts) {
  const res = await client().models.embedContent({ model: EMBED_MODEL, contents: texts });
  return res.embeddings.map((e) => e.values);
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
