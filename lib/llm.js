// Small server-side helper for the coach's model call.
// OPENROUTER_API_KEY (the key Mesa hands out) is used first, then GEMINI_API_KEY for Google's API directly.
// With neither key, hasKey() is false and the coach serves its verified playbook tip instead.
import { GoogleGenAI } from '@google/genai';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const PROVIDER = process.env.OPENROUTER_API_KEY ? 'openrouter' : process.env.GEMINI_API_KEY ? 'gemini' : null;

export const CHAT_MODEL =
  PROVIDER === 'openrouter'
    ? process.env.OPENROUTER_MODEL || 'google/gemini-3.8-flash'
    : process.env.GEMINI_MODEL || 'gemini-3.8-flash';

export function hasKey() {
  return PROVIDER !== null;
}

export async function generate(opts) {
  if (PROVIDER === 'openrouter') return viaOpenRouter(opts);
  return viaGemini(opts);
}

// Gemini-style schemas use upper-case type names; OpenRouter takes plain JSON Schema.
function toJsonSchema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = { ...s, type: String(s.type).toLowerCase() };
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toJsonSchema(v)]));
    out.additionalProperties = false;
  }
  if (s.items) out.items = toJsonSchema(s.items);
  return out;
}

function parseJson(text) {
  const clean = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  return JSON.parse(clean);
}

async function openRouterCall(body) {
  const res = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'X-Title': 'BLAST ARENA',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new Error(`OpenRouter ${res.status}: ${detail}`);
  }
  const data = await res.json();
  return (data.choices?.[0]?.message?.content || '').trim();
}

async function viaOpenRouter({ system, prompt, json = false, schema, temperature = 0.4 }) {
  const body = {
    model: CHAT_MODEL,
    temperature,
    max_tokens: 400,
    reasoning: { effort: 'low', exclude: true },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
  };
  if (json) {
    body.response_format = schema
      ? { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: toJsonSchema(schema) } }
      : { type: 'json_object' };
  }
  let text;
  try {
    text = await openRouterCall(body);
  } catch (err) {
    if (!/OpenRouter 4\d\d/.test(err?.message) || /OpenRouter 40[13]/.test(err?.message)) throw err;
    console.error('Retrying without schema or reasoning settings:', err.message);
    delete body.reasoning;
    if (json) body.response_format = { type: 'json_object' };
    text = await openRouterCall(body);
  }
  return json ? parseJson(text) : text;
}

let ai = null;
async function viaGemini({ system, prompt, json = false, schema, temperature = 0.4 }) {
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const config = { systemInstruction: system, temperature, thinkingConfig: { thinkingLevel: 'LOW' } };
  if (json) {
    config.responseMimeType = 'application/json';
    if (schema) config.responseSchema = schema;
  }
  let res;
  try {
    res = await ai.models.generateContent({ model: CHAT_MODEL, contents: prompt, config });
  } catch (err) {
    console.error('Retrying without thinking config:', err?.message);
    delete config.thinkingConfig;
    res = await ai.models.generateContent({ model: CHAT_MODEL, contents: prompt, config });
  }
  const text = (res.text || '').trim();
  return json ? parseJson(text) : text;
}
