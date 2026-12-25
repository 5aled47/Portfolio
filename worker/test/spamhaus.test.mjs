/* Spamhaus Intelligence API client (src/spamhaus.js) against a simulated API. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { siaIP, siaDomain, SiaTokenKeeper, _resetSia, siaEnabled } from '../src/spamhaus.js';
import { checkIP, checkDomain, notChecked } from '../src/blacklist.js';
import { parseIP } from '../src/ip.js';
import { makeCtx } from '../src/net.js';

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const ENV = { SPAMHAUS_SIA_USERNAME: 'me@example.com', SPAMHAUS_SIA_PASSWORD: 'secret' };

/* api: { login: fn(body) -> Response, get: fn(path, token) -> Response }. Counts logins and queries. */
function sia(api = {}) {
  const f = async (url, init = {}) => {
    url = String(url);
    if (url.endsWith('/api/v1/login')) { f.logins++; f.loginBodies.push(JSON.parse(init.body)); return api.login ? api.login(JSON.parse(init.body)) : J({ code: 200, token: 'tok' + f.logins, expires: Math.floor(Date.now() / 1000) + 86400 }); }
    if (url.startsWith('https://api.spamhaus.org/')) { f.queries++; const tk = (init.headers.authorization || '').replace('Bearer ', ''); f.tokens.push(tk); return api.get ? api.get(new URL(url).pathname, tk) : J({ code: 404 }, 404); }
    return J({ Status: 3 });
  };
  f.logins = 0; f.queries = 0; f.tokens = []; f.loginBodies = []; return f;
}
const ctxOf = f => makeCtx({ fetch: f, budget: 48 });
const p4 = ip => parseIP(ip);

test('switched on only when both secrets are set', () => {
  assert.equal(siaEnabled({}), false);
  assert.equal(siaEnabled({ SPAMHAUS_SIA_USERNAME: 'a' }), false);
  assert.equal(siaEnabled(ENV), true);
});

test('logs in once with realm "intel" and reuses the token for many queries', async () => {
  _resetSia();
  const f = sia();
  const rs = await Promise.all(['203.0.113.1', '203.0.113.2', '203.0.113.3'].map(ip => siaIP(ctxOf(f), p4(ip), ENV)));
  assert.ok(rs.every(r => r.state === 'clean'), JSON.stringify(rs));
  assert.equal(f.logins, 1);
  assert.deepEqual(f.loginBodies[0], { username: 'me@example.com', password: 'secret', realm: 'intel' });
  assert.equal(f.queries, 3);
  assert.ok(f.tokens.every(t => t === 'tok1'));
  await siaIP(ctxOf(f), p4('203.0.113.4'), ENV);
  assert.equal(f.logins, 1, 'still one login');
});

test('a listing names the datasets; the token and credentials never appear in results', async () => {
  _resetSia();
  const f = sia({ get: p => p.endsWith('/203.0.113.9') ? J({ code: 200, results: [{ dataset: 'XBL', botname: 'mirai', ipaddress: '203.0.113.9' }, { dataset: 'CSS' }] }) : J({ code: 404 }, 404) });
  const r = await siaIP(ctxOf(f), p4('203.0.113.9'), ENV);
  assert.equal(r.state, 'listed');
  assert.deepEqual(r.codes, ['XBL', 'CSS']);
  assert.match(r.detail, /compromised.*snowshoe.*mirai/);
  const text = JSON.stringify(r);
  assert.ok(!text.includes('tok1') && !text.includes('secret') && !text.includes('me@example.com'));
});

test('a rejected token is renewed once, then the query is retried', async () => {
  _resetSia();
  const f = sia({ get: (p, tk) => tk === 'tok1' ? J({ code: 403 }, 403) : J({ code: 404 }, 404) });
  const r = await siaIP(ctxOf(f), p4('203.0.113.20'), ENV);
  assert.equal(r.state, 'clean');
  assert.equal(f.logins, 2);
  assert.deepEqual(f.tokens, ['tok1', 'tok2']);
});

test('a token that keeps being refused gives "unable to check", without a login storm', async () => {
  _resetSia();
  const f = sia({ get: () => J({ code: 401 }, 401) });
  const a = await siaIP(ctxOf(f), p4('203.0.113.30'), ENV);
  const b = await siaIP(ctxOf(f), p4('203.0.113.31'), ENV);
  assert.equal(a.state, 'unavailable'); assert.equal(b.state, 'unavailable');
  assert.ok(f.logins <= 2, 'logins: ' + f.logins);
});

test('wrong credentials: unable to check, and no new login attempt for an hour', async () => {
  _resetSia();
  const f = sia({ login: () => J({ code: 401, message: 'Authentication failed' }, 401) });
  const a = await siaIP(ctxOf(f), p4('203.0.113.40'), ENV);
  const b = await siaDomain(ctxOf(f), 'example.org', ENV);
  assert.equal(a.state, 'unavailable'); assert.match(a.detail, /didn.t accept the account credentials/);
  assert.equal(b.state, 'unavailable');
  assert.equal(f.logins, 1);
  assert.equal(f.queries, 0);
});

test('quota reached (HTTP 429) is "unable to check", never clean', async () => {
  _resetSia();
  const f = sia({ get: () => J({ code: 429 }, 429) });
  const r = await siaIP(ctxOf(f), p4('203.0.113.50'), ENV);
  assert.equal(r.state, 'unavailable'); assert.match(r.detail, /quota/);
});

test('IPv6 is not sent', async () => {
  _resetSia();
  const f = sia();
  const r = await siaIP(ctxOf(f), parseIP('2001:4860:4860::8888'), ENV);
  assert.equal(r.state, 'na'); assert.equal(f.queries, 0);
});

test('domain listing: both spellings of the flag, tags tell malware from spam, odd answers are unavailable', async () => {
  _resetSia();
  const f = sia({ get: p => {
    if (p.endsWith('/bad.example/listing')) return J({ ts: 1, 'is-listed': true, 'listed-until': 1893456000 });
    if (p.endsWith('/bad.example')) return J({ domain: 'bad.example', tags: ['phishing', 'spam'] });
    if (p.endsWith('/spammy.example/listing')) return J({ is_listed: true });
    if (p.endsWith('/spammy.example')) return J({ tags: ['spam'] });
    if (p.endsWith('/ok.example/listing')) return J({ is_listed: false });
    if (p.endsWith('/odd.example/listing')) return J({ hello: 1 });
    return J({ code: 404 }, 404);
  } });
  const bad = await siaDomain(ctxOf(f), 'bad.example', ENV);
  assert.equal(bad.state, 'listed'); assert.equal(bad.kind, 'threat'); assert.match(bad.detail, /phishing.*2030-01-01/);
  const spam = await siaDomain(ctxOf(f), 'spammy.example', ENV);
  assert.equal(spam.state, 'listed'); assert.equal(spam.kind, 'spam');
  assert.equal((await siaDomain(ctxOf(f), 'ok.example', ENV)).state, 'clean');
  assert.equal((await siaDomain(ctxOf(f), 'unknown.example', ENV)).state, 'clean');
  assert.equal((await siaDomain(ctxOf(f), 'odd.example', ENV)).state, 'unavailable');
});

test('results are cached: the same address twice costs one query', async () => {
  _resetSia();
  const f = sia();
  await siaIP(ctxOf(f), p4('203.0.113.60'), ENV);
  await siaIP(ctxOf(f), p4('203.0.113.60'), ENV);
  assert.equal(f.queries, 1);
});

test('token keeper: stored token survives a restart, renewed when under an hour is left', async () => {
  const store = new Map();
  const state = { storage: { get: async k => store.get(k), put: async (k, v) => { store.set(k, structuredClone(v)); } } };
  const f = sia();
  const k1 = new SiaTokenKeeper(state, ENV, f);
  const [a, b] = await Promise.all([k1.get(), k1.get()]);
  assert.equal(a.token, 'tok1'); assert.equal(b.token, 'tok1'); assert.equal(f.logins, 1, 'parallel callers share one login');
  const k2 = new SiaTokenKeeper(state, ENV, f);       // the object was evicted and started again
  assert.equal((await k2.get()).token, 'tok1'); assert.equal(f.logins, 1);
  store.get('sia').expires = Math.floor(Date.now() / 1000) + 1200;
  const k3 = new SiaTokenKeeper(state, ENV, f);
  assert.equal((await k3.get()).token, 'tok2'); assert.equal(f.logins, 2);
  assert.equal((await k3.get({ invalidate: 'tok2' })).token, 'tok3');
  assert.equal((await k3.get({ invalidate: 'tok3' })).token, 'tok3', 'a second forced renewal within 15 minutes is refused');
  assert.equal(f.logins, 3);
  assert.deepEqual((await new SiaTokenKeeper(state, {}, f).get()), { error: 'not_configured' });
});

test('blacklist module: Spamhaus joins the IP and domain checks, and the not-checked note changes', async () => {
  _resetSia();
  const f = sia();
  const ip = await checkIP(ctxOf(f), '81.2.69.70', ENV);
  assert.equal(ip.results[0].id, 'spamhaus-sia');
  const d = await checkDomain(ctxOf(f), 'fine.example', ENV);
  assert.ok(d.results.some(r => r.id === 'spamhaus-dbl' && r.state === 'clean'));
  assert.ok(notChecked(ENV).some(n => /SBL and PBL/.test(n.name)));
  assert.ok(notChecked({}).some(n => /Spamhaus \(ZEN, DBL\)/.test(n.name)));
  assert.ok(!(await checkIP(ctxOf(sia()), '81.2.69.71', {})).results.some(r => r.id === 'spamhaus-sia'));
});
