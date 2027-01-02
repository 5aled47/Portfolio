/* Network safety layer, copied from the toolkit API (worker/src/net.js; keep the two in step). Here it guards the
   job match's "paste a job posting address" mode. Every request to a visitor-supplied address goes through safeFetch(),
   which refuses anything that is not a public HTTP(S) website on a default port:
     - only http: and https:, no credentials in the URL, no explicit port
     - no IP literals, no single-label or internal names (localhost, .local, .internal, ...)
     - the name is resolved over DNS-over-HTTPS first, and every A/AAAA answer must be a public address
       (private, loopback, link-local, CGNAT, metadata, multicast, documentation and reserved ranges refused,
       including IPv4 hidden inside IPv6 forms such as ::ffff:a.b.c.d, 64:ff9b::/96 and 2002::/16)
     - redirects are never followed automatically: each hop's Location is validated the same way
     - every response is cut off at a byte limit and every request has a timeout
     - every request counts against a per-invocation budget, below Cloudflare's subrequest limit
   DNS rebinding: Workers cannot pin the resolved address for the following fetch, so a name could in
   theory resolve differently a moment later. Cloudflare's edge has no route to private networks, which
   is the remaining safeguard; this is documented in worker/README.md. */

export const UA = 'Mozilla/5.0 (compatible; KhaledBarbar-Assistant/1.0; +https://khaledbarbar.me/assistant/)';

export class ScanError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/* Hosts allowed despite the workers.dev rule: only set (TEST_HOSTS variable) while testing against a
   fixture Worker. Empty in production. */
const testHosts = new Set();
export function setTestHosts(list) { testHosts.clear(); String(list || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).forEach(h => testHosts.add(h)); }

const BLOCKED_SUFFIXES = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'arpa',
  'test', 'invalid', 'example', 'onion', 'localdomain', 'home.arpa'];

/* ---------- target validation ---------- */
export function parseTarget(input) {
  let s = String(input || '').trim();
  if (!s) throw new ScanError('invalid_url', 'Enter the address of a WordPress site.');
  if (s.length > 300) throw new ScanError('invalid_url', 'That address is too long.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new ScanError('invalid_url', 'That is not a valid web address.'); }
  checkUrlShape(u);
  return u;
}

export function checkUrlShape(u) {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ScanError('invalid_url', 'Only http:// and https:// addresses can be scanned.');
  if (u.username || u.password) throw new ScanError('invalid_url', 'Addresses with a user name or password are not accepted.');
  if (u.port) throw new ScanError('blocked_target', 'Only the standard web ports (80 and 443) can be scanned.');
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!h || h.startsWith('[') || h.includes(':')) throw new ScanError('blocked_target', 'IP addresses cannot be scanned: enter the site\u2019s domain name.');
  if (/^[0-9.]+$/.test(h) || /^0x/i.test(h)) throw new ScanError('blocked_target', 'IP addresses cannot be scanned: enter the site\u2019s domain name.');
  const labels = h.split('.');
  if (labels.length < 2 || labels.some(l => !l || l.length > 63 || !/^[a-z0-9-]+$/.test(l) || l.startsWith('-') || l.endsWith('-'))) {
    throw new ScanError('invalid_url', 'That is not a valid public domain name.');
  }
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) throw new ScanError('invalid_url', 'That is not a valid public domain name.');
  for (const suf of BLOCKED_SUFFIXES) {
    if (h === suf || h.endsWith('.' + suf)) throw new ScanError('blocked_target', 'Internal and reserved names cannot be scanned.');
  }
  /* never let the scanner call itself or another Worker */
  if (h.endsWith('.workers.dev') && !testHosts.has(h)) throw new ScanError('blocked_target', 'That address cannot be scanned.');
  return h;
}

/* ---------- IP classification ---------- */
export function v4ToInt(ip) {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) {
    if (!/^\d{1,3}$/.test(x)) return null;
    const v = Number(x); if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}
const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].map(([a, bits]) => [v4ToInt(a), bits]);

export function isPublicIPv4(ip) {
  const n = v4ToInt(ip);
  if (n === null) return false;
  for (const [base, bits] of V4_BLOCKS) {
    const size = 2 ** (32 - bits);
    if (n >= base && n < base + size) return false;
  }
  return true;
}

export function expand6(ip) {
  let s = ip.toLowerCase().split('%')[0];
  let tail4 = null;
  const m = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (m) {
    const n = v4ToInt(m[1]); if (n === null) return null;
    tail4 = m[1];
    s = s.slice(0, -m[1].length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = parts.length === 2 ? 8 - head.length - tail.length : 0;
  const all = [...head, ...Array(Math.max(0, fill)).fill('0'), ...tail];
  if (all.length !== 8 || all.some(h => !/^[0-9a-f]{1,4}$/.test(h))) return null;
  return { words: all.map(h => parseInt(h, 16)), tail4 };
}
const wordsToV4 = (a, b) => [a >> 8, a & 255, b >> 8, b & 255].join('.');

export function isPublicIPv6(ip) {
  const e = expand6(ip);
  if (!e) return false;
  const w = e.words;
  if (w.every(x => x === 0)) return false;                                     // ::
  if (w.slice(0, 7).every(x => x === 0) && w[7] === 1) return false;           // ::1
  if (w.slice(0, 5).every(x => x === 0) && w[5] === 0xffff) return isPublicIPv4(wordsToV4(w[6], w[7])); // ::ffff:v4
  if (w.slice(0, 6).every(x => x === 0)) return false;                         // ::v4 (deprecated compatible)
  if (w[0] === 0x64 && w[1] === 0xff9b && w.slice(2, 6).every(x => x === 0)) return isPublicIPv4(wordsToV4(w[6], w[7])); // NAT64
  if (w[0] === 0x2002) return isPublicIPv4(wordsToV4(w[1], w[2]));            // 6to4
  if ((w[0] & 0xfe00) === 0xfc00) return false;                                // fc00::/7 unique local
  if ((w[0] & 0xffc0) === 0xfe80) return false;                                // fe80::/10 link-local
  if ((w[0] & 0xffc0) === 0xfec0) return false;                                // fec0::/10 site-local
  if ((w[0] & 0xff00) === 0xff00) return false;                                // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return false;                        // documentation
  if (w[0] === 0x0100 && w.slice(1, 4).every(x => x === 0)) return false;      // discard-only
  if (w[0] === 0x2001 && w[1] < 0x0200) {                                      // 2001::/23 IETF special (Teredo, ORCHID...)
    return false;
  }
  return true;
}

/* ---------- DNS over HTTPS ---------- */
const DOH = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];

export async function doh(ctx, name, type) {
  let last;
  for (const base of DOH) {
    try {
      ctx.spend(1);
      const r = await ctx.fetchImpl(`${base}?name=${encodeURIComponent(name)}&type=${type}`, {
        headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000)
      });
      if (!r.ok) { last = new Error('DNS HTTP ' + r.status); continue; }
      const j = await r.json();
      return { status: j.Status, ad: !!j.AD, answers: (j.Answer || []).map(a => ({ type: a.type, data: String(a.data), ttl: a.TTL })) };
    } catch (e) {
      if (e instanceof ScanError) throw e;
      last = e;
    }
  }
  throw new ScanError('dns_failed', 'DNS lookup failed' + (last ? ': ' + last.message : ''));
}

/* Resolves a host's A and AAAA records and refuses it unless every address is public. Cached per invocation. */
export async function assertPublicHost(ctx, host) {
  if (ctx.hostOk.has(host)) return ctx.hostOk.get(host);
  const [a, aaaa] = await Promise.all([doh(ctx, host, 'A'), doh(ctx, host, 'AAAA')]);
  const v4 = a.answers.filter(x => x.type === 1).map(x => x.data);
  const v6 = aaaa.answers.filter(x => x.type === 28).map(x => x.data);
  if (a.status === 3 && aaaa.status === 3) throw new ScanError('dns_nxdomain', `${host} does not exist in DNS.`);
  if (!v4.length && !v6.length) throw new ScanError('dns_noaddr', `${host} has no IPv4 or IPv6 address in DNS.`);
  const bad = [...v4.filter(ip => !isPublicIPv4(ip)), ...v6.filter(ip => !isPublicIPv6(ip))];
  if (bad.length) throw new ScanError('blocked_target', `${host} resolves to a private or reserved address, so it cannot be scanned.`);
  const info = { v4, v6, dnssec: a.ad || aaaa.ad };
  ctx.hostOk.set(host, info);
  return info;
}

/* ---------- context ---------- */
export function makeCtx(opts = {}) {
  const ctx = {
    fetchImpl: opts.fetch || ((...a) => fetch(...a)),
    budget: opts.budget ?? 46,           // Cloudflare Free: 50 external subrequests per invocation
    used: 0,
    hostOk: new Map(),
    deadline: Date.now() + (opts.maxMs ?? 25000),
    spend(n) {
      if (ctx.used + n > ctx.budget) throw new ScanError('budget', 'Request budget for this step reached.');
      if (Date.now() > ctx.deadline) throw new ScanError('deadline', 'Time limit for this step reached.');
      ctx.used += n;
    }
  };
  return ctx;
}

/* ---------- safe fetch ---------- */
export async function readLimited(res, maxBytes) {
  if (!res.body) return { bytes: new Uint8Array(0), truncated: false };
  const reader = res.body.getReader();
  const chunks = []; let size = 0, truncated = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - size)); size = maxBytes; truncated = true;
        break;
      }
      chunks.push(value); size += value.length;
    }
  } finally {
    if (truncated) { try { await reader.cancel(); } catch { /* ignore */ } }
  }
  const out = new Uint8Array(size); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return { bytes: out, truncated };
}

/* safeFetch(ctx, url, opts) -> { status, headers, url, text, bytes, truncated, hops: [{status,url,location}] }
   opts: method, headers, body, follow (max redirects, default 0), sameSite (only follow redirects within
   the same registrable host or its www form), maxBytes (default 256 KB), timeout (ms, default 8000), wantBytes */
export async function safeFetch(ctx, url, opts = {}) {
  let u = typeof url === 'string' ? new URL(url) : url;
  const hops = [];
  const follow = opts.follow ?? 0;
  const startHost = u.hostname;
  for (let i = 0; ; i++) {
    const host = checkUrlShape(u);
    await assertPublicHost(ctx, host);
    ctx.spend(1);
    let res;
    try {
      res = await ctx.fetchImpl(u.toString(), {
        method: opts.method || 'GET',
        headers: { 'user-agent': UA, accept: opts.accept || 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', ...(opts.headers || {}) },
        body: opts.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(opts.timeout ?? 8000)
      });
    } catch (e) {
      const msg = String(e && e.message || e);
      if (/timed? ?out|abort/i.test(msg)) throw new ScanError('timeout', `${u.origin} did not answer in time.`);
      if (/certificate|ssl|tls/i.test(msg)) throw new ScanError('tls', `The TLS/SSL connection to ${u.origin} failed: ${msg}`);
      throw new ScanError('fetch_failed', `Could not connect to ${u.origin}.`);
    }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      let next;
      try { next = new URL(loc, u); } catch { next = null; }
      hops.push({ status: res.status, url: u.toString(), location: next ? next.toString() : loc });
      if (res.body) { try { await res.body.cancel(); } catch { /* ignore */ } }
      if (next && i < follow) {
        if (opts.sameSite && !sameSite(startHost, next.hostname)) {
          return { status: res.status, headers: res.headers, url: u.toString(), text: '', bytes: new Uint8Array(0), truncated: false, hops, offsite: next.toString() };
        }
        u = next; continue;
      }
      return { status: res.status, headers: res.headers, url: u.toString(), text: '', bytes: new Uint8Array(0), truncated: false, hops };
    }
    const { bytes, truncated } = await readLimited(res, opts.maxBytes ?? 262144);
    const text = opts.wantBytes ? '' : new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { status: res.status, headers: res.headers, url: u.toString(), text, bytes, truncated, hops };
  }
}

export function sameSite(a, b) {
  const strip = h => h.toLowerCase().replace(/^www\./, '');
  return strip(a) === strip(b);
}

/* Runs fn over items with at most `limit` in flight (Cloudflare allows six simultaneous connections). */
export async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  const run = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

export function apexOf(host) {
  const p = host.split('.');
  const two = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/.test(host) || /\.(qc|on|bc|ab)\.ca$/.test(host);
  return p.slice(two ? -3 : -2).join('.');
}
