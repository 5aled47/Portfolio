/* Spamhaus Intelligence API (SIA), optional. Switched on by two Worker secrets:
     SPAMHAUS_SIA_USERNAME   the e-mail address of the Spamhaus account
     SPAMHAUS_SIA_PASSWORD   its password
   API reference: https://docs.spamhaus.com/sia/docs/source/10-API-Interface/110-API.html

   Authentication: POST /api/v1/login {username, password, realm: "intel"} returns a bearer token and its
   expiry (Unix seconds, usually 24 hours). Spamhaus penalises logging in for every request, so:
     - one token is shared by the whole Worker: the LIMITER Durable Object logs in, keeps the token in its
       storage (it survives the object being evicted) and hands it to every isolate;
     - isolates keep a copy in memory until an hour before it expires;
     - a new token is requested only when less than an hour is left, or when the API rejects the current one
       (at most once every 15 minutes);
     - after a failed login no new attempt is made for an hour (wrong credentials) or 5 minutes (other errors).
   The credentials and the token never leave the Worker and are never logged or returned to a browser.

   Queries:
     IP      GET /api/intel/v1/byobject/cidr/ALL/listed/live/<ip>   XBL, CSS and BCL. 404 = not listed.
             (SBL and PBL are not part of the Intelligence API.)
     Domain  GET /api/intel/v2/byobject/domain/<domain>/listing      the DBL listing. When listed, the domain's
             tags are read too (one more query) to tell malware or phishing from spam.
   Each query counts against the account's monthly quota, so results are cached in memory for an hour and
   the Worker stops at SIA_DAILY queries a day (counted by the Durable Object). */
import { ScanError } from './net.js';

const API = 'https://api.spamhaus.org';
export const SIA_DAILY = 45;               // about 1,350 a month; raise it if your plan allows more
const REFRESH_BEFORE = 3600;               // seconds: renew a token with less than an hour left
const TTL_RESULT = 60 * 60 * 1000;
const memo = new Map();
const now = () => Math.floor(Date.now() / 1000);

export const siaEnabled = env => !!(env && env.SPAMHAUS_SIA_USERNAME && env.SPAMHAUS_SIA_PASSWORD);

/* ---------- login (used by the Durable Object, or directly when there is none, as in tests) ---------- */
export async function siaLogin(env, fetchImpl = fetch) {
  let r;
  try {
    r = await fetchImpl(API + '/api/v1/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ username: env.SPAMHAUS_SIA_USERNAME, password: env.SPAMHAUS_SIA_PASSWORD, realm: 'intel' })
    });
  } catch { return { error: 'login_failed', retryAfter: 300 }; }
  if (r.status === 401 || r.status === 403) return { error: 'login_rejected', retryAfter: 3600 };
  if (!r.ok) return { error: 'login_failed', retryAfter: 300 };
  let j; try { j = await r.json(); } catch { return { error: 'login_failed', retryAfter: 300 }; }
  if (!j || typeof j.token !== 'string' || !j.token) return { error: j && j.code === 401 ? 'login_rejected' : 'login_failed', retryAfter: j && j.code === 401 ? 3600 : 300 };
  return { token: j.token, expires: Number(j.expires) || now() + 23 * 3600 };
}

/* Token keeper, run inside the Durable Object (one instance, so one login for the whole Worker).
   req body: {} to get a token, {invalidate: token} when the API rejected that token. */
export class SiaTokenKeeper {
  constructor(state, env, fetchImpl) { this.state = state; this.env = env; this.fetchImpl = fetchImpl || ((...a) => fetch(...a)); this.cur = null; this.loginP = null; }
  async load() {
    if (!this.cur) this.cur = (this.state && this.state.storage && await this.state.storage.get('sia')) || {};
    return this.cur;
  }
  async save() { if (this.state && this.state.storage) await this.state.storage.put('sia', this.cur); }
  async get(body = {}) {
    if (!siaEnabled(this.env)) return { error: 'not_configured' };
    const c = await this.load(), t = now();
    if (body.invalidate && body.invalidate === c.token && !(c.forcedAt > t - 900)) { c.token = null; c.forcedAt = t; await this.save(); }
    if (c.token && c.expires - t > REFRESH_BEFORE) return { token: c.token, expires: c.expires };
    if (c.failedUntil > t) return c.token && c.expires > t ? { token: c.token, expires: c.expires } : { error: c.error || 'login_failed' };
    if (!this.loginP) this.loginP = (async () => {
      const r = await siaLogin(this.env, this.fetchImpl);
      if (r.token) Object.assign(this.cur, { token: r.token, expires: r.expires, failedUntil: 0, error: null });
      else Object.assign(this.cur, { failedUntil: now() + r.retryAfter, error: r.error });
      await this.save();
    })().finally(() => { this.loginP = null; });
    await this.loginP;
    const d = this.cur;
    return d.token && d.expires > now() ? { token: d.token, expires: d.expires } : { error: d.error || 'login_failed' };
  }
}

/* ---------- token, as seen from a request ---------- */
let local = null;            // this isolate's copy
let direct = null;           // keeper used when there is no Durable Object (tests, local runs)
export function _resetSia() { local = null; direct = null; memo.clear(); }

async function keeper(env, body, fetchImpl) {
  if (env.LIMITER) {
    const stub = env.LIMITER.get(env.LIMITER.idFromName('global'));
    const r = await stub.fetch('https://limiter/sia-token', { method: 'POST', body: JSON.stringify(body) });
    return r.json();
  }
  if (!direct) direct = new SiaTokenKeeper(null, env, fetchImpl);
  return direct.get(body);
}
async function token(env, fetchImpl) {
  if (local && local.expires - now() > REFRESH_BEFORE) return local.token;
  const r = await keeper(env, {}, fetchImpl).catch(() => ({ error: 'login_failed' }));
  if (!r.token) throw new SiaError(r.error === 'login_rejected' ? 'Spamhaus didn\u2019t accept the account credentials' : r.error === 'not_configured' ? 'not configured' : 'couldn\u2019t sign in to Spamhaus');
  local = { token: r.token, expires: r.expires };
  return r.token;
}
class SiaError extends Error {}

async function daily(env) {
  if (!env.LIMITER) return true;
  try {
    const stub = env.LIMITER.get(env.LIMITER.idFromName('global'));
    const r = await stub.fetch('https://limiter/check', { method: 'POST', body: JSON.stringify({ checks: [{ rule: 'siaDaily', key: 'all' }] }) });
    return (await r.json()).ok;
  } catch { return true; }
}

/* GET with the bearer token; a rejected token is reported to the keeper and the request retried once. */
async function call(ctx, env, path) {
  if (!await daily(env)) throw new SiaError('the daily Spamhaus query allowance for this tool is used up');
  for (let attempt = 0; attempt < 2; attempt++) {
    const tk = await token(env, ctx.fetchImpl);
    ctx.spend(1);
    const r = await ctx.fetchImpl(API + path, { headers: { authorization: 'Bearer ' + tk, accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
    if ((r.status === 401 || r.status === 403) && attempt === 0) {
      local = null;
      await keeper(env, { invalidate: tk }, ctx.fetchImpl).catch(() => null);
      continue;
    }
    if (r.status === 401 || r.status === 403) throw new SiaError('Spamhaus refused the request (HTTP ' + r.status + ')');
    if (r.status === 429) throw new SiaError('the Spamhaus account\u2019s query quota or rate limit was reached');
    if (r.status === 404) return { status: 404, body: null };
    if (!r.ok) throw new SiaError('Spamhaus answered HTTP ' + r.status);
    let body; try { body = await r.json(); } catch { throw new SiaError('Spamhaus sent an unreadable answer'); }
    if (body && Number(body.code) === 404) return { status: 404, body };
    return { status: 200, body };
  }
  throw new SiaError('Spamhaus refused the request');
}
function remember(key, fn) {
  const m = memo.get(key);
  if (m && Date.now() - m.at < TTL_RESULT) return m.p;
  if (memo.size > 3000) memo.clear();
  const p = Promise.resolve().then(fn);
  memo.set(key, { at: Date.now(), p });
  p.catch(() => { if (memo.get(key) && memo.get(key).p === p) memo.delete(key); });
  return p;
}
const unavailable = (base, e) => {
  if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e;
  return { ...base, state: 'unavailable', detail: 'Unable to check: ' + (e instanceof SiaError ? e.message : 'the request failed') + '.' };
};
const DATASETS = { XBL: 'XBL: compromised or infected machine', CSS: 'CSS: snowshoe spam', BCL: 'BCL: botnet command and control server' };

/* ---------- IP ---------- */
export async function siaIP(ctx, p, env) {
  const base = { id: 'spamhaus-sia', name: 'Spamhaus (XBL, CSS, BCL)', major: true,
    about: 'Spamhaus\u2019s lists of compromised machines, snowshoe spam sources and botnet controllers, from the Intelligence API. Widely used by mail providers.',
    delist: 'https://check.spamhaus.org/results/?query=' + encodeURIComponent(p.ip), query: 'GET /api/intel/v1/byobject/cidr/ALL/listed/live/' + p.ip };
  if (p.version !== 4) return { ...base, state: 'na', detail: 'Only checked for IPv4 addresses here.' };
  try {
    const r = await remember('ip:' + p.ip, () => call(ctx, env, '/api/intel/v1/byobject/cidr/ALL/listed/live/' + p.ip));
    const res = r.status === 200 && r.body && Array.isArray(r.body.results) ? r.body.results : [];
    if (!res.length) return { ...base, state: 'clean', detail: 'Not listed.' };
    const sets = [...new Set(res.map(x => String(x.dataset || '').toUpperCase()).filter(Boolean))];
    const extra = [...new Set(res.map(x => x.botname || x.detection).filter(Boolean).map(String))].slice(0, 3);
    return { ...base, state: 'listed', codes: sets, detail: (sets.map(s => DATASETS[s] || s).join('; ') || 'Listed') + (extra.length ? ' (' + extra.join(', ') + ')' : '') + '.' };
  } catch (e) { return unavailable(base, e); }
}

/* ---------- domain ---------- */
const THREAT = /phish|malware|botnet|c2|c&c|command|ransom|exploit|scam|fraud/i;
export async function siaDomain(ctx, apex, env) {
  const base = { id: 'spamhaus-dbl', name: 'Spamhaus DBL', kind: 'spam', major: true,
    about: 'Domains found in spam, phishing and malware, the most widely used domain blocklist (Intelligence API).',
    delist: 'https://check.spamhaus.org/', info: 'https://check.spamhaus.org/results/?query=' + encodeURIComponent(apex), query: 'GET /api/intel/v2/byobject/domain/' + apex + '/listing' };
  try {
    const r = await remember('dom:' + apex, () => call(ctx, env, '/api/intel/v2/byobject/domain/' + encodeURIComponent(apex) + '/listing'));
    const b = r.body || {};
    const listed = b['is-listed'] ?? b.is_listed ?? b.listed;
    if (r.status === 404 || listed === false) return { ...base, state: 'clean', detail: 'Not listed.' };
    if (listed !== true) return { ...base, state: 'unavailable', detail: 'Unable to check: Spamhaus sent an answer this tool doesn\u2019t recognise.' };
    let tags = [];
    try {
      const g = await remember('tags:' + apex, () => call(ctx, env, '/api/intel/v2/byobject/domain/' + encodeURIComponent(apex)));
      tags = Array.isArray(g.body && g.body.tags) ? g.body.tags.map(String) : [];
    } catch (e) { if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e; }
    const until = Number(b['listed-until'] || b.listed_until);
    return { ...base, kind: tags.some(t => THREAT.test(t)) ? 'threat' : 'spam', state: 'listed', codes: tags,
      detail: 'Listed' + (tags.length ? ': ' + tags.slice(0, 4).join(', ') : '') + (until ? ' (until ' + new Date(until * 1000).toISOString().slice(0, 10) + ')' : '') + '.' };
  } catch (e) { return unavailable(base, e); }
}
