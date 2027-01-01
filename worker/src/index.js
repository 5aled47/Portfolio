/* WordPress Security Check: Cloudflare Worker API for https://khaledbarbar.me/tools/wp-security-check/
   A scan is seven calls, so each stays inside the Free plan's 50-subrequest and CPU limits:
     POST /v1/scan/start       {url, consent:true}      -> detection, headers, HTTPS; returns a signed token
     POST /v1/scan/exposure    {token}                  -> well-known sensitive files (content signatures + baseline)
     POST /v1/scan/surface     {token}                  -> REST users, author archives, login page, XML-RPC, readme
     POST /v1/scan/pages       {token, links, posts, restPublic, known} -> plugins on other public pages (src/pages.js)
     POST /v1/scan/components  {token, components}      -> plugin/theme version fingerprints
     POST /v1/scan/intel       {token, wordpress, components} -> vulnerabilities and maintenance (no target requests)
     POST /v1/scan/dns         {token}                  -> DNS, email domain, www redirect
   The token is an HMAC-signed record of the validated target, so later steps can only touch the site that
   passed validation in /start, and only for 15 minutes. (It is not tied to the visitor's IP address: browsers
   switch between IPv4 and IPv6 and mobile networks mid-scan.) Nothing is stored and URLs are not logged.
   Also serves POST /v1/linkedin {url} for the LinkedIn Learning course link tool (src/linkedin.js), and POST /v1/ip {ip?, reputation?} for the IP diagnostics tool (src/ip.js, own rate limits), and
   POST /v1/reputation {domain, mode: web|mail} for blacklist checks in other tools (src/blacklist.js). */
import { parseTarget, makeCtx, ScanError, setTestHosts } from './net.js';
import { overLimit } from './limiter.js';
import { discover } from './discover.js';
import { exposure, surface } from './exposure.js';
import { components } from './components.js';
import { pages } from './pages.js';
import { courseLink } from './linkedin.js';
import { intel } from './intel.js';
import { dnsChecks } from './dns.js';
import { publicError } from './findings.js';
import { diagnose } from './ip.js';
import { reputation, reputationFindings } from './blacklist.js';

const TOKEN_TTL = 15 * 60;
const MAX_BODY = 32 * 1024;
export const VERSION = '2.0.0';
export { Limiter } from './limiter.js';
const LIMIT_MSG = {
  start: 'Too many scans from your connection. Wait a minute and try again.',
  target: 'This site was scanned moments ago. Wait a minute before scanning it again.',
  targetHour: 'This site has been scanned many times in the last hour. Try again later.',
  tokenStep: 'This scan has already run that step. Start a new scan.',
  step: 'Too many requests. Wait a minute and try again.',
  daily: 'The scanner has reached its daily limit. Please try again tomorrow.',
  ip: 'Too many lookups from your connection. Wait a minute and try again.',
  ipDaily: 'The IP lookup has reached its daily limit. Please try again tomorrow.',
  rep: 'Too many blacklist checks from your connection. Wait a minute and try again.',
  repDaily: 'The blacklist check has reached its daily limit. Please try again tomorrow.'
};

function corsHeaders(req, env) {
  const origin = req.headers.get('origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || 'https://khaledbarbar.me').split(',').map(s => s.trim()).filter(Boolean);
  const h = { 'vary': 'Origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer' };
  if (allowed.includes(origin)) Object.assign(h, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
  return h;
}
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const fail = (code, message, status, headers) => json({ error: { code, message } }, status, headers);

/* ---------- signed tokens ---------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function hmacKey(env) {
  if (!env.SCAN_TOKEN_KEY || env.SCAN_TOKEN_KEY.length < 32) throw new ScanError('config', 'The scanner is not configured yet.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.SCAN_TOKEN_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signToken(env, payload) {
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), body);
  return b64u(body) + '.' + b64u(sig);
}
export async function readToken(env, token) {
  if (typeof token !== 'string' || token.length > 2048 || !token.includes('.')) throw new ScanError('bad_token', 'This scan has expired. Start a new scan.');
  const [p, s] = token.split('.');
  let body, sig;
  try { body = fromB64u(p); sig = fromB64u(s); } catch { throw new ScanError('bad_token', 'This scan has expired. Start a new scan.'); }
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), sig, body);
  if (!ok) throw new ScanError('bad_token', 'This scan has expired. Start a new scan.');
  const t = JSON.parse(new TextDecoder().decode(body));
  if (!t.e || t.e < Date.now() / 1000) throw new ScanError('bad_token', 'This scan has expired. Start a new scan.');
  return t;
}

/* ---------- rate limiting (Durable Object in limiter.js; absent in most local tests) ---------- */
/* visitor IPs are hashed with the secret key before they are used as counter names */
async function ipKey(env, ip) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SCAN_TOKEN_KEY + '|' + ip));
  return [...new Uint8Array(d).slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(req, env, execCtx) {
    setTestHosts(env.TEST_HOSTS);
    const cors = corsHeaders(req, env);
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors['access-control-allow-origin'] ? 204 : 403, headers: cors });
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/v1/health')) {
      return json({ service: 'WordPress Security Check API', version: VERSION, ready: !!(env.SCAN_TOKEN_KEY && env.SCAN_TOKEN_KEY.length >= 32), docs: 'https://khaledbarbar.me/tools/wp-security-check/' }, 200, cors);
    }
    if (req.method !== 'POST' || !(url.pathname.startsWith('/v1/scan/') || url.pathname === '/v1/ip' || url.pathname === '/v1/reputation' || url.pathname === '/v1/linkedin')) return fail('not_found', 'Not found.', 404, cors);
    if (!cors['access-control-allow-origin']) return fail('forbidden_origin', 'This API only answers the scanner on khaledbarbar.me.', 403, cors);
    if (!env.SCAN_TOKEN_KEY || env.SCAN_TOKEN_KEY.length < 32) return fail('config', 'The scanner is not configured yet.', 503, cors);
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    const step = url.pathname.slice('/v1/scan/'.length);

    let body;
    try {
      const len = Number(req.headers.get('content-length') || 0);
      if (len > MAX_BODY) return fail('too_large', 'Request too large.', 413, cors);
      const text = await req.text();
      if (text.length > MAX_BODY) return fail('too_large', 'Request too large.', 413, cors);
      body = JSON.parse(text || '{}');
    } catch { return fail('bad_request', 'The request was not valid JSON.', 400, cors); }

    if (url.pathname === '/v1/ip') {
      /* IP diagnostics (src/ip.js): no token; the visitor's own address when "ip" is empty */
      try {
        const refused = await overLimit(env, [{ rule: 'ip', key: await ipKey(env, ip) }, { rule: 'ipDaily', key: 'all' }]);
        if (refused) return fail('rate_limited', LIMIT_MSG[refused], 429, { ...cors, 'retry-after': refused === 'ipDaily' ? '3600' : '60' });
        const own = body.ip == null || String(body.ip).trim() === '';
        if (own && ip === 'local') return fail('invalid_ip', 'Your address could not be read.', 400, cors);
        const ctx = makeCtx({ budget: 40, maxMs: 15000 });
        const r = await diagnose(ctx, { ip: own ? ip : body.ip, self: own, cf: own ? req.cf : null, wantReputation: body.reputation === true, env });
        return json({ ...r, requests: ctx.used }, 200, cors);
      } catch (e) {
        const known = e instanceof ScanError;
        if (!known) console.error('ip lookup failed', e && e.name);
        return fail(known ? e.code : 'internal', known ? e.message : publicError(e), known && e.code === 'invalid_ip' ? 400 : known ? 502 : 500, cors);
      }
    }

    if (url.pathname === '/v1/linkedin') {
      /* LinkedIn Learning course link (src/linkedin.js): no token; own rate limits; results cached 24 h */
      try {
        const refused = await overLimit(env, [{ rule: 'li', key: await ipKey(env, ip) }, { rule: 'liDaily', key: 'all' }]);
        if (refused) return fail('rate_limited', refused === 'liDaily' ? 'The daily number of course lookups has been reached. Try again tomorrow, or use "Paste the page source".' : 'Too many lookups. Wait a minute and try again.', 429, { ...cors, 'retry-after': refused === 'liDaily' ? '3600' : '60' });
        const ctx = makeCtx({ budget: 6, maxMs: 15000 });
        const r = await courseLink(ctx, body.url);
        return json({ ...r, requests: ctx.used }, 200, cors);
      } catch (e) {
        const known = e instanceof ScanError;
        if (!known) console.error('linkedin lookup failed', e && e.name);
        return fail(known ? e.code : 'internal', known ? e.message : publicError(e), known && ['invalid_url', 'not_found'].includes(e.code) ? 400 : known ? 502 : 500, cors);
      }
    }

    if (url.pathname === '/v1/reputation') {
      try {
        const refused = await overLimit(env, [{ rule: 'rep', key: await ipKey(env, ip) }, { rule: 'repDaily', key: 'all' }]);
        if (refused) return fail('rate_limited', LIMIT_MSG[refused], 429, { ...cors, 'retry-after': refused === 'repDaily' ? '3600' : '60' });
        const ctx = makeCtx({ budget: 48, maxMs: 20000 });
        const r = await reputation(ctx, { domain: body.domain, mode: body.mode }, env);
        return json({ ...r, requests: ctx.used }, 200, cors);
      } catch (e) {
        const known = e instanceof ScanError;
        if (!known) console.error('reputation failed', e && e.name);
        return fail(known ? e.code : 'internal', known ? e.message : publicError(e), known && ['invalid_url', 'blocked_target'].includes(e.code) ? 400 : known ? 502 : 500, cors);
      }
    }

    try {
      if (step === 'start') {
        if (body.consent !== true) return fail('consent', 'Confirm that you own the site or have permission to test it.', 400, cors);
        const target = parseTarget(body.url);
        const refused = await overLimit(env, [{ rule: 'start', key: await ipKey(env, ip) }, { rule: 'target', key: target.hostname }, { rule: 'targetHour', key: target.hostname }, { rule: 'daily', key: 'all' }]);
        if (refused) return fail('rate_limited', LIMIT_MSG[refused], 429, { ...cors, 'retry-after': refused === 'daily' || refused === 'targetHour' ? '3600' : '60' });
        const ctx = makeCtx({ budget: 44 });
        const r = await discover(ctx, target);
        const token = await signToken(env, { h: r.target.host, b: r.target.base, r: r.target.restRoot, w: !!r.wordpress.detected, e: Math.floor(Date.now() / 1000) + TOKEN_TTL });
        return json({ ...r, token, step, requests: ctx.used, scanner: VERSION }, 200, cors);
      }
      if (!['exposure', 'surface', 'pages', 'components', 'intel', 'dns', 'reputation'].includes(step)) return fail('not_found', 'Unknown scan step.', 404, cors);
      if (await overLimit(env, [{ rule: 'step', key: await ipKey(env, ip) }])) return fail('rate_limited', LIMIT_MSG.step, 429, { ...cors, 'retry-after': '60' });
      const t = await readToken(env, body.token);
      const sig = String(body.token).split('.').pop().slice(0, 32);
      const again = await overLimit(env, [{ rule: 'tokenStep', key: step + '.' + sig }]);
      if (again) return fail('rate_limited', LIMIT_MSG.tokenStep, 429, cors);
      const tgt = { host: t.h, base: t.b, restRoot: t.r, wp: t.w };
      const ctx = makeCtx({ budget: 46 });
      let r;
      if (step === 'exposure') r = t.w ? await exposure(ctx, tgt) : { checks: [] };
      else if (step === 'surface') r = t.w ? await surface(ctx, tgt) : { checks: [] };
      else if (step === 'pages') r = t.w ? await pages(ctx, tgt, { links: body.links, posts: body.posts, restPublic: body.restPublic === true, known: body.known }) : { components: [], checks: [] };
      else if (step === 'components') r = t.w ? await components(ctx, tgt, body.components) : { components: [] };
      else if (step === 'intel') r = await intel(ctx, { wordpressDetected: t.w, wordpress: body.wordpress, components: t.w ? body.components : [], includeCore: body.includeCore !== false });
      else if (step === 'reputation') r = { checks: reputationFindings(await reputation(ctx, { domain: t.h, mode: 'web' }, env)) };
      else r = await dnsChecks(ctx, tgt);
      return json({ ...r, step, requests: ctx.used }, 200, cors);
    } catch (e) {
      const known = e instanceof ScanError;
      const status = !known ? 500 : ['invalid_url', 'blocked_target', 'consent', 'bad_token'].includes(e.code) ? 400 : e.code === 'config' ? 503 : e.code === 'target_blocked' ? 422 : 502;
      if (!known) console.error('scan step failed', step, e && e.name);   // no URL, no message body
      return fail(known ? e.code : 'internal', known ? e.message : publicError(e), status, cors);
    }
  }
};
