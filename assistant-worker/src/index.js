/* Bolt, the site assistant: Cloudflare Worker API for the chat widget on every page of khaledbarbar.me and
   the full page at /assistant/.
     POST /v1/chat {messages:[{role:'user'|'assistant', text}], page}  -> text/event-stream
          event "meta"  {sources:{S1:{t,u}}}   the sections the answer may cite
          data          {t:"chunk"}            the answer, as it is written
          event "done"  {model:"gemini"|"backup"}
          event "error" {message}
     POST /v1/job  {text} or {url}  -> JSON (a url, or a text that is only a url, is read with src/jobpage.js): requirements classified by the model, evidence checked and score
                              calculated here (src/job.js)
   Knowledge: the pack built by scripts/build-assistant.mjs, read from the site (cached) with the copy bundled
   at deploy time as fallback. Models: Gemini free tier first, Workers AI as backup (src/llm.js).
   Privacy: nothing is stored. Conversations live in the visitor's browser tab; the Worker keeps no logs. */
import bundled from '../../assets/assistant/knowledge.json' with { type: 'json' };
import { overLimit } from './limiter.js';
import { retrieve } from './retrieve.js';
import { chatSystem, jobSystem } from './prompt.js';
import { JOB_SCHEMA, validate, score, alignment } from './job.js';
import { fetchJobPage } from './jobpage.js';
import { ScanError } from './net.js';
import { geminiChat, workersAiChat, geminiJson, workersAiJson, ProviderError } from './llm.js';
export { Limiter } from './limiter.js';

/* Models sometimes nest the answer ({response:{…}}, {result:{…}}, a JSON string) or return the
   requirements list alone. Unwrap to the object the schema describes. */
function unwrap(raw, depth = 0) {
  if (depth > 3 || raw == null) return raw;
  if (typeof raw === 'string') { try { return unwrap(JSON.parse(raw), depth + 1); } catch { return raw; } }
  if (Array.isArray(raw)) return { requirements: raw, strengths: [], gaps: [], summary: '' };
  if (Array.isArray(raw.requirements)) return raw;
  if (typeof raw.requirements === 'string') { try { return { ...raw, requirements: JSON.parse(raw.requirements) }; } catch { /* fall through */ } }
  for (const k of ['response', 'result', 'output', 'data', 'json', 'properties']) if (raw[k] && typeof raw[k] === 'object' || typeof raw[k] === 'string') { const u = unwrap(raw[k], depth + 1); if (u && Array.isArray(u.requirements)) return u; }
  return raw;
}

export const VERSION = '1.0.3';
const MAX_BODY = 24 * 1024;
const MAX_TURNS = 10;          // messages of history sent to the model
const MAX_USER = 1000;         // characters in the visitor's new message
const MAX_PREV = 2500;         // characters kept from each earlier message
const JOB_MAX = 12000;

/* Google's free tier may not serve users in the EEA, the UK or Switzerland: they get the backup model. */
const NO_FREE_GEMINI = new Set(('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE ' +
  'IS LI NO GB CH').split(' '));

const LIMIT_MSG = {
  chat: 'You’re sending messages quickly. Wait a minute and try again.',
  chatDay: 'You’ve reached today’s message limit. Come back tomorrow, or use the contact page.',
  job: 'One job analysis at a time, please. Try again in a few minutes.',
  jobDay: 'You’ve reached today’s limit for job analyses. Come back tomorrow.',
  busy: 'Bolt has answered a lot of questions today and is resting. Please try again tomorrow, or use the contact page.'
};

function corsHeaders(req, env) {
  const origin = req.headers.get('origin') || '';
  const h = { vary: 'Origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer' };
  if (allowedOrigin(origin, env)) Object.assign(h, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
  return h;
}
const allowedOrigin = (origin, env) => String(env.ALLOWED_ORIGINS || 'https://khaledbarbar.me').split(',').map(s => s.trim()).filter(Boolean).includes(origin);
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const fail = (code, message, status, headers) => json({ error: { code, message } }, status, headers);

/* ---------- knowledge pack ---------- */
let packMemo = { at: 0, pack: null };
export const validPack = p => p && typeof p.profile === 'string' && Array.isArray(p.sections) && p.sections.length > 5 &&
  p.sections.every(s => s && /^S\d+$/.test(s.id) && typeof s.text === 'string' && /^https:\/\/khaledbarbar\.me\//.test(s.url));
async function loadPack(env) {
  if (packMemo.pack && Date.now() - packMemo.at < 10 * 60 * 1000) return packMemo.pack;
  let pack = null;
  if (env.KNOWLEDGE_URL) {
    try {
      const r = await fetch(env.KNOWLEDGE_URL, { cf: { cacheTtl: 900, cacheEverything: true }, headers: { accept: 'application/json' } });
      if (r.ok) { const j = await r.json(); if (validPack(j)) pack = j; }
    } catch { /* site unreachable: use the bundled copy */ }
  }
  pack = pack || bundled;
  packMemo = { at: Date.now(), pack };
  return pack;
}
export function _setPack(p) { packMemo = { at: p ? Date.now() : 0, pack: p }; }

/* ---------- limits ---------- */
async function ipKey(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('bolt-limits:' + (env.GEMINI_API_KEY || 'dev')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
  return [...new Uint8Array(sig).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const n = (v, d) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : d; };

/* Reserves one request on a provider's daily cap. Returns 'gemini', 'backup' or null (both exhausted). */
async function pickProvider(env, req, { skipGemini = false } = {}) {
  const country = req.cf?.country || '';
  if (!skipGemini && env.GEMINI_API_KEY && !NO_FREE_GEMINI.has(country)) {
    if (!(await overLimit(env, [{ rule: 'gemini', key: 'all', limit: n(env.GEMINI_DAILY, 900), period: 86400 }]))) return 'gemini';
  }
  if (env.AI && !(await overLimit(env, [{ rule: 'backup', key: 'all', limit: n(env.WORKERS_AI_DAILY, 60), period: 86400 }]))) return 'backup';
  return null;
}

/* ---------- request validation ---------- */
export function cleanMessages(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const msgs = list.slice(-MAX_TURNS).map(m => ({
    role: m?.role === 'assistant' ? 'assistant' : 'user',
    text: String(m?.text ?? '').replace(/\u0000/g, '').trim()
  })).filter(m => m.text);
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return null;
  const last = msgs[msgs.length - 1];
  if (last.text.length > MAX_USER) return { tooLong: true };
  for (const m of msgs.slice(0, -1)) m.text = m.text.slice(0, MAX_PREV);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();   // Gemini wants the first turn from the user
  return { msgs };
}

async function readBody(req) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) return null;
  const raw = await req.text();
  if (raw.length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/* ---------- chat ---------- */
async function chat(req, env, ctx, cors) {
  const body = await readBody(req);
  if (!body) return fail('bad_request', 'The message could not be read.', 400, cors);
  const c = cleanMessages(body.messages);
  if (!c) return fail('bad_request', 'Type a question first.', 400, cors);
  if (c.tooLong) return fail('too_long', `Keep your message under ${MAX_USER} characters.`, 400, cors);
  const who = await ipKey(req, env);
  const refused = await overLimit(env, [{ rule: 'chat', key: who, limit: 6, period: 60 }, { rule: 'chatDay', key: who, limit: 60, period: 86400 }]);
  if (refused) return fail('rate_limited', LIMIT_MSG[refused], 429, cors);
  let provider = await pickProvider(env, req);
  if (!provider) return fail('busy', LIMIT_MSG.busy, 503, cors);

  const pack = await loadPack(env);
  const users = c.msgs.filter(m => m.role === 'user').map(m => m.text);
  const query = users.slice(-2).join(' ');
  const sections = retrieve(pack, query, { page: body.page, max: provider === 'backup' ? 6 : 8, budget: provider === 'backup' ? 6000 : 9000 });
  const system = chatSystem(pack, sections, body.page);

  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(); const enc = new TextEncoder();
  const send = (event, data) => w.write(enc.encode((event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(data)}\n\n`));
  ctx.waitUntil((async () => {
    try {
      await send('meta', { sources: Object.fromEntries(sections.map(s => [s.id, { t: s.title, u: s.url }])) });
      let wrote = false;
      const run = async p => {
        const gen = p === 'gemini' ? geminiChat(env, system, c.msgs) : workersAiChat(env, system, c.msgs);
        for await (const t of gen) { wrote = true; await send(null, { t }); }
      };
      try { await run(provider); }
      catch (e) {
        // Gemini refused or failed before answering: try the backup once.
        if (provider === 'gemini' && !wrote && (!(e instanceof ProviderError) || e.retry)) {
          provider = await pickProvider(env, req, { skipGemini: true });
          if (!provider) throw new ProviderError('busy', false);
          await run(provider);
        } else throw e;
      }
      if (!wrote) throw new ProviderError('empty', false);
      await send('done', { model: provider });
    } catch (e) {
      await send('error', { message: e?.message === 'busy' ? LIMIT_MSG.busy : 'Bolt couldn’t answer just now. Please try again in a moment.' }).catch(() => {});
    } finally { await w.close().catch(() => {}); }
  })());
  return new Response(readable, { headers: { ...cors, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
}

/* ---------- job match ---------- */
async function job(req, env, cors) {
  const body = await readBody(req);
  let text = String(body?.text ?? '').replace(/\u0000/g, '').trim();
  let link = String(body?.url ?? '').trim();
  if (!link && /^(?:https?:\/\/)?[^\s/]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(text)) { link = text; text = ''; }   // a text box holding only an address
  if (!link && !text) return fail('empty', 'Paste a job posting link or the job description.', 400, cors);
  if (text.length > JOB_MAX) return fail('too_long', `The job description is too long. Keep it under ${JOB_MAX.toLocaleString('en')} characters.`, 400, cors);
  const who = await ipKey(req, env);
  const refused = await overLimit(env, [{ rule: 'job', key: who, limit: 2, period: 600 }, { rule: 'jobDay', key: who, limit: 5, period: 86400 }]);
  if (refused) return fail('rate_limited', LIMIT_MSG[refused], 429, cors);
  let source = null;
  if (link) {
    try {
      const page = await fetchJobPage(link);
      text = page.text; source = { url: page.url, title: page.title };
    } catch (e) {
      const msg = e instanceof ScanError ? (['invalid_url', 'blocked_target'].includes(e.code) ? 'That link can\u2019t be read: use the public address of the job posting, or paste the text instead.' : e.message) : 'That page couldn\u2019t be read. Paste the job description text instead.';
      return fail('unreadable', msg, 422, cors);
    }
  }
  let provider = await pickProvider(env, req);
  if (!provider) return fail('busy', LIMIT_MSG.busy, 503, cors);

  const pack = await loadPack(env);
  const system = jobSystem(pack);
  const user = `<job_description>\n${text}\n</job_description>`;
  let raw, diag = '';
  try {
    raw = provider === 'gemini' ? await geminiJson(env, system, user, JOB_SCHEMA) : await workersAiJson(env, system, user, JOB_SCHEMA);
  } catch (e) {
    diag = e instanceof ProviderError ? e.message : 'error';
    if (provider === 'gemini' && (!(e instanceof ProviderError) || e.retry)) {
      provider = await pickProvider(env, req, { skipGemini: true });
      if (!provider) return fail('busy', LIMIT_MSG.busy, 503, cors);
      try { raw = await workersAiJson(env, system, user, JOB_SCHEMA); }
      catch { return fail('unavailable', 'The analysis couldn’t be completed just now. Please try again in a moment.', 502, cors); }
    } else return fail('unavailable', 'The analysis couldn’t be completed just now. Please try again in a moment.', 502, cors);
  }
  raw = unwrap(raw);
  const result = validate(raw, pack, text);
  if (!result.requirements.length) {
    // The keys of the model's answer (names only, never values) and which model answered, to diagnose a bad shape.
    const reqs = raw?.requirements;
    const first = Array.isArray(reqs) && reqs[0] && typeof reqs[0] === 'object' ? Object.keys(reqs[0]).slice(0, 6).join('+') : typeof reqs?.[0];
    const shape = raw && typeof raw === 'object' ? Object.keys(raw).slice(0, 6).join(',') : typeof raw;
    return fail('no_requirements', source ? 'No job requirements were found on that page. Paste the job description text instead.' : 'No job requirements were found in that text. Paste the full job description.', 422, { ...cors, 'x-bolt-diag': `${provider};${diag};${shape};n=${Array.isArray(reqs) ? reqs.length : '-'};${first}`.slice(0, 200), 'access-control-expose-headers': 'x-bolt-diag' });
  }
  return json({ ...result, ...score(result), alignment: alignment(result.job, pack.preferences || bundled.preferences), model: provider, knowledge: pack.built || '', source }, 200, cors);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    const known = url.pathname === '/v1/chat' || url.pathname === '/v1/job';
    if (req.method === 'OPTIONS') return new Response(null, { status: known ? 204 : 404, headers: cors });
    if (!known) return fail('not_found', 'Not found.', 404, cors);
    if (req.method !== 'POST') return fail('method', 'Use POST.', 405, cors);
    if (!allowedOrigin(req.headers.get('origin') || '', env)) return fail('forbidden', 'This API only answers the khaledbarbar.me website.', 403, cors);
    if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) return fail('bad_request', 'Send JSON.', 415, cors);
    try {
      return url.pathname === '/v1/chat' ? await chat(req, env, ctx, cors) : await job(req, env, cors);
    } catch {
      return fail('error', 'Something went wrong. Please try again.', 500, cors);
    }
  }
};
