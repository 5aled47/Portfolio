/* IP diagnostics for https://khaledbarbar.me/tools/my-ip/
     POST /v1/ip  {ip?: "8.8.8.8", reputation?: true}
   Without "ip" the visitor's own address (CF-Connecting-IP) is used, with what Cloudflare already knows
   about the connection (request.cf: location, network, data centre).
   Sources, all free and public:
     - Team Cymru IP-to-ASN, over DNS (origin.asn.cymru.com / origin6 / AS<n>.asn.cymru.com)
     - reverse DNS (PTR) and the forward check, over DNS-over-HTTPS
     - RDAP via rdap.org (network name, range, holder, abuse contact)
     - RIPEstat maxmind-geo-lite (approximate location of other addresses)
     - published address lists of Cloudflare, Fastly, Amazon CloudFront and Google Cloud
     - the Tor Project exit list (downloaded whole, so the address is not sent anywhere)
     - only when asked (reputation: true): the SpamCop blocklist, over DNS
   Private and reserved addresses get no outside lookups at all. Nothing is stored or logged. */
import { v4ToInt, expand6, isPublicIPv4, isPublicIPv6, doh, ScanError } from './net.js';

const UA = 'KhaledBarbar-IPDiagnostics/1.0 (+https://khaledbarbar.me/tools/my-ip/)';
const TTL_LISTS = 12 * 3600 * 1000, TTL_TOR = 3600 * 1000;
const memo = new Map();             /* isolate-level cache of the public lists: { at, data } */

/* ---------- parsing ---------- */
const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;   /* no leading zeros: "010" is ambiguous */
function compress6(words) {           /* RFC 5952 text form */
  let best = -1, bestLen = 0;
  for (let i = 0; i < 8;) {
    if (words[i] !== 0) { i++; continue; }
    let j = i; while (j < 8 && words[j] === 0) j++;
    if (j - i > bestLen && j - i > 1) { best = i; bestLen = j - i; }
    i = j;
  }
  const hex = words.map(w => w.toString(16));
  if (best < 0) return hex.join(':');
  return hex.slice(0, best).join(':') + '::' + hex.slice(best + bestLen).join(':');
}
export function parseIP(input) {
  const s = String(input || '').trim().replace(/^\[|\]$/g, '');
  if (!s || s.length > 64) throw new ScanError('invalid_ip', 'Enter an IPv4 or IPv6 address, for example 8.8.8.8.');
  if (V4.test(s)) return { ip: s, version: 4, public: isPublicIPv4(s) };
  if (s.includes(':') && !s.includes('%')) {
    const e = expand6(s);
    if (e) { const ip = compress6(e.words); return { ip, version: 6, words: e.words, public: isPublicIPv6(ip) }; }
  }
  throw new ScanError('invalid_ip', `"${s.slice(0, 64)}" is not a valid IPv4 or IPv6 address.`);
}

/* ---------- ranges ---------- */
const toBig6 = words => words.reduce((a, w) => (a << 16n) | BigInt(w), 0n);
function inCidr(p, cidr) {
  const [base, bitsS] = String(cidr).trim().split('/'); const bits = Number(bitsS);
  if (p.version === 4 && V4.test(base)) {
    if (!(bits >= 0 && bits <= 32)) return false;
    const n = v4ToInt(p.ip), b = v4ToInt(base), size = 2 ** (32 - bits);
    return n >= b - (b % size) && n < b - (b % size) + size;
  }
  if (p.version === 6 && base.includes(':')) {
    const e = expand6(base); if (!e || !(bits >= 0 && bits <= 128)) return false;
    const shift = BigInt(128 - bits);
    return (toBig6(p.words) >> shift) === (toBig6(e.words) >> shift);
  }
  return false;
}

async function cached(ctx, key, ttl, load) {
  const m = memo.get(key);
  if (m && Date.now() - m.at < ttl) return m.data;
  try { const data = await load(); memo.set(key, { at: Date.now(), data }); return data; }
  catch { return m ? m.data : null; }        /* a stale copy beats none; null = unavailable */
}
async function getText(ctx, url, max = 400000) {
  ctx.spend(1);
  const r = await ctx.fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/rdap+json, application/json, text/plain' }, redirect: 'follow', signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const t = await r.text();
  if (t.length > max) throw new Error('too large');
  return t;
}
const getJSON = async (ctx, url, max) => JSON.parse(await getText(ctx, url, max));

const LISTS = {
  cloudflare: ctx => cached(ctx, 'cloudflare', TTL_LISTS, async () => {
    const [a, b] = await Promise.all([getText(ctx, 'https://www.cloudflare.com/ips-v4'), getText(ctx, 'https://www.cloudflare.com/ips-v6')]);
    return (a + '\n' + b).split(/\s+/).filter(x => x.includes('/')).map(c => ({ c }));
  }),
  fastly: ctx => cached(ctx, 'fastly', TTL_LISTS, async () => {
    const j = await getJSON(ctx, 'https://api.fastly.com/public-ip-list');
    return [...(j.addresses || []), ...(j.ipv6_addresses || [])].map(c => ({ c }));
  }),
  cloudfront: ctx => cached(ctx, 'cloudfront', TTL_LISTS, async () => {
    const j = await getJSON(ctx, 'https://d7uri8nf7uskq.cloudfront.net/tools/list-cloudfront-ips');
    return [...(j.CLOUDFRONT_GLOBAL_IP_LIST || []), ...(j.CLOUDFRONT_REGIONAL_EDGE_IP_LIST || [])].map(c => ({ c }));
  }),
  gcp: ctx => cached(ctx, 'gcp', TTL_LISTS, async () => {
    const j = await getJSON(ctx, 'https://www.gstatic.com/ipranges/cloud.json', 600000);
    return (j.prefixes || []).map(p => ({ c: p.ipv4Prefix || p.ipv6Prefix, scope: p.scope })).filter(x => x.c);
  })
};
const LIST_INFO = {
  cloudflare: { type: 'cdn', provider: 'Cloudflare', what: 'Cloudflare\u2019s published address list' },
  fastly: { type: 'cdn', provider: 'Fastly', what: 'Fastly\u2019s published address list' },
  cloudfront: { type: 'cdn', provider: 'Amazon CloudFront', what: 'Amazon\u2019s published CloudFront list' },
  gcp: { type: 'cloud', provider: 'Google Cloud', what: 'Google Cloud\u2019s published address list' }
};

/* Well-known networks by AS number. A match says who runs the network, not what the address is used for. */
const ASN = {
  cdn: { 13335: 'Cloudflare', 209242: 'Cloudflare', 54113: 'Fastly', 20940: 'Akamai', 16625: 'Akamai', 60068: 'CDN77', 22822: 'Edgio', 15133: 'Edgecast' },
  cloud: { 16509: 'Amazon Web Services', 14618: 'Amazon Web Services', 15169: 'Google', 396982: 'Google Cloud', 19527: 'Google', 8075: 'Microsoft (Azure)', 8068: 'Microsoft', 31898: 'Oracle Cloud', 45102: 'Alibaba Cloud', 37963: 'Alibaba Cloud', 132203: 'Tencent Cloud', 45090: 'Tencent Cloud', 36351: 'IBM Cloud' },
  hosting: { 14061: 'DigitalOcean', 16276: 'OVHcloud', 24940: 'Hetzner', 213230: 'Hetzner', 63949: 'Akamai Cloud (Linode)', 20473: 'Vultr', 12876: 'Scaleway', 51167: 'Contabo', 60781: 'Leaseweb', 16265: 'Leaseweb', 26496: 'GoDaddy', 47583: 'Hostinger', 8560: 'IONOS', 46606: 'Newfold Digital (Bluehost)', 22612: 'Namecheap', 32244: 'Liquid Web', 36352: 'ColoCrossing', 9009: 'M247', 212238: 'Datacamp', 197540: 'netcup', 62240: 'Clouvider' }
};
const NAME_HINTS = [
  ['hosting', /\b(hosting|host|cloud|servers?|data ?cent(?:er|re)|datacenter|vps|colo(?:cation)?|dedicated)\b/i],
  ['mobile', /\b(mobile|wireless|cellular|lte|5g)\b/i],
  ['education', /\b(universit\w*|college|school|education|research network|academic)\b/i],
  ['isp', /\b(telecom\w*|telekom|telefonica|broadband|cable|fib(?:er|re)|communications?|internet service|isp|dsl|net(?:work)?s? (?:inc|ltd|llc))\b/i]
];
/* reverse-DNS names that providers give to customer lines or to servers */
const PTR_HINTS = [
  ['isp', /(^|[.-])(modemcable|cable|dsl|adsl|vdsl|xdsl|ftth|fttx|fibre|fiber|dynamic|dyn|dhcp|pool|ppp|pppoe|cpe|cust(omer)?|subscriber|residential|res|home|broadband|bb|user|client)[0-9.-]/i],
  ['mobile', /(^|[.-])(mobile|mob|lte|5g|4g|3g|gprs|wap|cell)[0-9.-]/i],
  ['hosting', /(^|[.-])(static|server|srv|host|hosted|vps|cloud|dedi(cated)?|colo|dc[0-9])[0-9.-]|\.(compute|cloudapp|googleusercontent|linodeusercontent|vultrusercontent|your-server|contaboserver|ovh|hetzner|amazonaws|digitalocean)\./i]
];
export async function classify(ctx, p, net, ptrNames) {
  for (const k of Object.keys(LISTS)) {
    const list = await LISTS[k](ctx);
    const hit = list && list.find(x => inCidr(p, x.c));
    if (hit) return { type: LIST_INFO[k].type, provider: LIST_INFO[k].provider, basis: LIST_INFO[k].what + (hit.scope ? ' (region ' + hit.scope + ')' : ''), range: hit.c, confidence: 'confirmed' };
  }
  const asn = net && net.asn;
  for (const type of ['cdn', 'cloud', 'hosting']) if (asn && ASN[type][asn]) return { type, provider: ASN[type][asn], basis: `The network (AS${asn}) belongs to ${ASN[type][asn]}`, confidence: 'high' };
  const name = (net && net.name) || '';
  const ptr = (ptrNames || [])[0] || '';
  if (ptr) for (const [type, re] of PTR_HINTS) if (re.test(ptr)) return { type, provider: null, basis: 'Guessed from the reverse DNS name \u201c' + ptr + '\u201d', confidence: 'possible' };
  for (const [type, re] of NAME_HINTS) if (re.test(name)) return { type, provider: null, basis: 'Guessed from the network name \u201c' + name + '\u201d', confidence: 'possible' };
  return { type: 'unknown', provider: null, basis: name ? 'The network name gives no clear clue' : 'No network information', confidence: 'unknown' };
}

/* ---------- lookups ---------- */
function reverseName(p) {
  if (p.version === 4) return p.ip.split('.').reverse().join('.') + '.in-addr.arpa';
  return p.words.map(w => w.toString(16).padStart(4, '0')).join('').split('').reverse().join('.') + '.ip6.arpa';
}
const txt = a => a.data.replace(/^"|"$/g, '').replace(/"\s*"/g, '');

export async function network(ctx, p) {
  const q = p.version === 4 ? p.ip.split('.').reverse().join('.') + '.origin.asn.cymru.com' : reverseName(p).replace(/\.ip6\.arpa$/, '.origin6.asn.cymru.com');
  const r = await doh(ctx, q, 'TXT');
  const rows = r.answers.filter(a => a.type === 16).map(txt).map(s => s.split('|').map(x => x.trim()));
  if (!rows.length) return null;
  rows.sort((a, b) => Number(String(b[1]).split('/')[1] || 0) - Number(String(a[1]).split('/')[1] || 0));  /* most specific prefix first */
  const [asns, prefix, country, registry, allocated] = rows[0];
  const asn = Number(String(asns).split(/\s+/)[0]);
  let name = null;
  if (asn) {
    try {
      const n = await doh(ctx, `AS${asn}.asn.cymru.com`, 'TXT');
      const row = n.answers.filter(a => a.type === 16).map(txt)[0];
      if (row) name = row.split('|').slice(4).join('|').trim().replace(/,\s*[A-Z]{2}$/, '') || null;
    } catch { /* name is optional */ }
  }
  return { asn: asn || null, otherAsns: String(asns).split(/\s+/).slice(1).map(Number).filter(Boolean), name, prefix: prefix || null, country: country || null, registry: registry ? registry.toUpperCase() : null, allocated: allocated || null, source: 'Team Cymru IP-to-ASN' };
}

export async function reverse(ctx, p) {
  const r = await doh(ctx, reverseName(p), 'PTR');
  const names = r.answers.filter(a => a.type === 12).map(a => a.data.replace(/\.$/, '').toLowerCase()).slice(0, 4);
  if (!names.length) return { names: [], forwardConfirmed: null, status: r.status === 3 ? 'none' : 'empty' };
  let confirmed = false;
  for (const n of names.slice(0, 2)) {
    try {
      const f = await doh(ctx, n, p.version === 4 ? 'A' : 'AAAA');
      const addrs = f.answers.filter(a => a.type === (p.version === 4 ? 1 : 28)).map(a => { try { return parseIP(a.data).ip; } catch { return a.data; } });
      if (addrs.includes(p.ip)) { confirmed = true; break; }
    } catch { /* unconfirmed */ }
  }
  return { names, forwardConfirmed: confirmed, status: 'ok' };
}

function vcardName(ent) {
  const v = ent && ent.vcardArray && ent.vcardArray[1];
  if (!Array.isArray(v)) return null;
  const fn = v.find(x => x[0] === 'fn'); return fn ? String(fn[3]).trim() : null;
}
const RDAP = ['https://rdap.arin.net/registry/ip/', 'https://rdap.db.ripe.net/ip/', 'https://rdap.apnic.net/ip/', 'https://rdap.org/ip/', 'https://rdap.lacnic.net/rdap/ip/'];
function vcardKind(ent) {
  const v = ent && ent.vcardArray && ent.vcardArray[1];
  const k = Array.isArray(v) && v.find(x => x[0] === 'kind'); return k ? String(k[3]).toLowerCase() : '';
}
function vcardEmail(ent) {
  const v = ent && ent.vcardArray && ent.vcardArray[1];
  if (!Array.isArray(v)) return null;
  const e = v.find(x => x[0] === 'email'); return e ? String(e[3]).trim().toLowerCase() : null;
}
export async function owner(ctx, p) {
  /* Every regional registry redirects to the one that holds the address. Requests from shared cloud addresses
     are sometimes throttled, so each registry is tried in turn (and rdap.org, the public bootstrap service). */
  let j, last;
  for (const base of RDAP) {
    try { j = await getJSON(ctx, base + encodeURIComponent(p.ip), 300000); if (j && (j.startAddress || j.handle)) break; j = null; }
    catch (e) { if (e instanceof ScanError) throw e; last = e; }
  }
  if (!j) throw last || new Error('no RDAP answer');
  const ents = []; (function walk(list) { (list || []).forEach(e => { ents.push(e); walk(e.entities); }); })(j.entities);
  /* the organisation that holds the range; individual contacts (people's names, maintainer handles) are never shown */
  const regs = ents.filter(e => (e.roles || []).includes('registrant'));
  const holder = regs.find(e => vcardKind(e) === 'org') || regs.find(e => !vcardKind(e) && !/-MNT$/i.test(vcardName(e) || ''));
  const abuse = [...new Set(ents.filter(e => (e.roles || []).includes('abuse')).map(vcardEmail).filter(e => e && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)))].slice(0, 2);
  const cidr = (j.cidr0_cidrs || []).map(c => (c.v4prefix || c.v6prefix) + '/' + c.length)[0] || null;
  return {
    name: j.name || null, handle: j.handle || null, range: j.startAddress && j.endAddress ? j.startAddress + ' \u2013 ' + j.endAddress : null, cidr,
    holder: vcardName(holder), country: j.country || null, type: j.type || null, abuse, source: 'RDAP' + (j.port43 ? ' (' + String(j.port43).replace(/^whois\./, '').toUpperCase() + ')' : '')
  };
}

export async function geoOther(ctx, p) {
  const url = 'https://stat.ripe.net/data/maxmind-geo-lite/data.json?sourceapp=khaledbarbar-toolkit&resource=' + encodeURIComponent(p.ip);
  let j;
  try { j = await getJSON(ctx, url, 100000); } catch (e) { if (e instanceof ScanError) throw e; j = await getJSON(ctx, url, 100000); }   /* one retry */
  const loc = (((j.data || {}).located_resources || [])[0] || {}).locations || [];
  const best = loc.sort((a, b) => (b.covered_percentage || 0) - (a.covered_percentage || 0))[0];
  if (!best) return null;
  const clean = v => (v && v !== '?' ? v : null);
  if (!clean(best.country)) return null;
  return { city: clean(best.city), region: null, country: best.country, lat: num(best.latitude), lon: num(best.longitude), source: 'MaxMind GeoLite2 (via RIPEstat)' };
}
const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);

/* ---------- reputation (only on request) ---------- */
/* Tor: the whole exit list is downloaded and cached, so the address being checked is not sent anywhere. */
export async function torExit(ctx, p) {
  const tor = await cached(ctx, 'tor', TTL_TOR, async () => new Set((await getText(ctx, 'https://check.torproject.org/torbulkexitlist', 200000)).split(/\s+/).filter(Boolean).map(x => { try { return parseIP(x).ip; } catch { return x; } })));
  return tor ? { listed: tor.has(p.ip), size: tor.size } : { error: true };
}
/* SpamCop: a DNS query that contains the address, so it is only made when the visitor asks for it. */
export async function reputation(ctx, p) {
  const out = { spamcop: null };
  if (p.version === 4) {
    try {
      const r = await doh(ctx, p.ip.split('.').reverse().join('.') + '.bl.spamcop.net', 'A');
      const a = r.answers.filter(x => x.type === 1).map(x => x.data);
      out.spamcop = r.status === 3 || !a.length ? { listed: false } : a.includes('127.0.0.2') ? { listed: true } : { error: true };
    } catch { out.spamcop = { error: true }; }
  } else out.spamcop = { notApplicable: true };
  return out;
}

/* ---------- the whole diagnosis ---------- */
const settle = async (fn, errors, label) => { try { return await fn(); } catch { errors.push(label); return null; } };

export async function diagnose(ctx, { ip, self, cf, wantReputation }) {
  const p = parseIP(ip);
  const res = { ip: p.ip, version: p.version, self: !!self, scope: p.public ? 'public' : 'private', errors: [] };
  if (!p.public) return res;              /* private, reserved, documentation...: nothing to look up */
  const E = res.errors;
  const [net, rev, own, geo] = await Promise.all([
    settle(() => network(ctx, p), E, 'network (ASN)'),
    settle(() => reverse(ctx, p), E, 'reverse DNS'),
    settle(() => owner(ctx, p), E, 'registration (RDAP)'),
    self ? Promise.resolve(null) : settle(() => geoOther(ctx, p), E, 'location')
  ]);
  res.network = net;
  if (self && cf && cf.asn && (!net || !net.asn)) res.network = { asn: Number(cf.asn), name: cf.asOrganization || null, source: 'Cloudflare' };
  res.reverse = rev;
  res.owner = own;
  res.location = self && cf ? (cf.country ? { city: cf.city || null, region: cf.region || null, country: cf.country, lat: num(cf.latitude), lon: num(cf.longitude), timezone: cf.timezone || null, source: 'Cloudflare' } : null) : geo;
  if (self && cf) res.connection = { colo: cf.colo || null, http: cf.httpProtocol || null, tls: cf.tlsVersion || null };
  res.tor = await settle(() => torExit(ctx, p), E, 'Tor exit list');
  res.classification = (res.tor && res.tor.listed) ? { type: 'tor', provider: 'Tor network', basis: 'Listed on the Tor Project\u2019s current exit-node list', confidence: 'confirmed' }
    : await settle(() => classify(ctx, p, res.network, rev && rev.names), E, 'network type') || { type: 'unknown', confidence: 'unknown', basis: 'Could not be determined' };
  if (wantReputation) res.reputation = await settle(() => reputation(ctx, p), E, 'reputation');
  return res;
}
