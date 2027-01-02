/* The two model providers behind one interface.
   Gemini (Google AI Studio, free tier) answers first; Workers AI is the backup. Both stream chat answers as
   plain text chunks and return job matches as JSON. Errors are classified so the caller can fall back:
   ProviderError.retry = true means "try the other provider". */

export class ProviderError extends Error {
  constructor(message, retry = true, status = 0) { super(message); this.retry = retry; this.status = status; }
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';
const TIMEOUT = 25000;

const toGemini = messages => messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));

async function geminiRequest(env, model, action, body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(`${GEMINI}${encodeURIComponent(model)}:${action}`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(body)
    });
    if (r.ok) return { r, clear: () => clearTimeout(t) };
    clearTimeout(t);
    await r.body?.cancel();
    throw new ProviderError(`gemini ${r.status}`, true, r.status);
  } catch (e) {
    clearTimeout(t);
    if (e instanceof ProviderError) throw e;
    throw new ProviderError(`gemini ${e.name === 'AbortError' ? 'timeout' : 'network'}`);
  }
}

/* Tries each configured model in order. Each free-tier model has its own quota, so a 429 (over its per-minute or
   per-day limit) moves to the next one, like a 404 (retired model) or 400 (rejected request). Anything else stops. */
async function geminiTry(env, action, body) {
  if (!env.GEMINI_API_KEY) throw new ProviderError('gemini not configured');
  const models = String(env.GEMINI_MODELS || 'gemini-3.5-flash-lite').split(',').map(s => s.trim()).filter(Boolean);
  let last;
  for (const model of models) {
    try { return await geminiRequest(env, model, action, body); }
    catch (e) { last = e; if (e.status !== 404 && e.status !== 400 && e.status !== 429) throw e; }
  }
  throw last;
}

/* Reads an SSE body and yields each `data:` payload (parsed JSON), skipping [DONE]. */
async function* sse(body) {
  const reader = body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try { yield JSON.parse(data); } catch { /* partial or malformed line: skip */ }
    }
  }
}

/* ---------- chat: async generator of text chunks ---------- */
export async function* geminiChat(env, system, messages, maxTokens = 800) {
  const { r, clear } = await geminiTry(env, 'streamGenerateContent?alt=sse', {
    systemInstruction: { parts: [{ text: system }] },
    contents: toGemini(messages),
    generationConfig: { maxOutputTokens: maxTokens }
  });
  try {
    for await (const j of sse(r.body)) {
      const c = j.candidates?.[0];
      const text = (c?.content?.parts || []).map(p => p.thought ? '' : p.text || '').join('');
      if (text) yield text;
      if (j.promptFeedback?.blockReason) throw new ProviderError('gemini blocked', false);
    }
  } finally { clear(); }
}

export async function* workersAiChat(env, system, messages, maxTokens = 800) {
  if (!env.AI) throw new ProviderError('workers ai not configured', false);
  let stream;
  try {
    stream = await env.AI.run(env.WORKERS_AI_MODEL, {
      messages: [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text }))],
      max_tokens: maxTokens, stream: true
    });
  } catch { throw new ProviderError('workers ai failed', false); }
  for await (const j of sse(stream)) if (typeof j.response === 'string' && j.response) yield j.response;
}

/* ---------- job match: parsed JSON ---------- */
export async function geminiJson(env, system, user, schema, maxTokens = 8192) {
  const call = async withSchema => {
    // temperature 0 and a fixed seed: the same posting gets the same reading as far as the model allows
    const generationConfig = { maxOutputTokens: maxTokens, responseMimeType: 'application/json', temperature: 0, seed: 7 };
    if (withSchema) generationConfig.responseJsonSchema = schema;
    const sys = withSchema ? system : `${system}\n\nAnswer with one JSON object only, matching this JSON Schema:\n${JSON.stringify(schema)}`;
    const { r, clear } = await geminiTry(env, 'generateContent', {
      systemInstruction: { parts: [{ text: sys }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig
    });
    let j;
    try { j = await r.json(); } catch { throw new ProviderError('gemini bad json'); } finally { clear(); }
    const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.thought ? '' : p.text || '').join('');
    const reason = j.candidates?.[0]?.finishReason;
    try { return JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '').trim()); }
    catch { throw new ProviderError('gemini unparsable' + (reason ? ' ' + reason : '')); }
  };
  // Structured output first; if a model rejects the schema (400), ask for the same JSON in the instructions.
  try { return await call(true); }
  catch (e) { if (e.status === 400) return call(false); throw e; }
}

export async function workersAiJson(env, system, user, schema, maxTokens = 4000) {
  if (!env.AI) throw new ProviderError('workers ai not configured', false);
  let out;
  try {
    out = await env.AI.run(env.WORKERS_AI_MODEL, {
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: maxTokens, temperature: 0, seed: 7, response_format: { type: 'json_schema', json_schema: schema }
    });
  } catch { throw new ProviderError('workers ai failed', false); }
  const res = out?.response;
  if (res && typeof res === 'object') return res;
  try { return JSON.parse(String(res || '').replace(/^```(?:json)?|```$/g, '').trim()); } catch { throw new ProviderError('workers ai unparsable', false); }
}
