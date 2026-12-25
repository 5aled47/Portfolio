/* Blacklist checks (src/blacklist.js) with every DNS answer simulated. Each test uses fresh names, because
   results and list self-tests are cached for the life of the module. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkIP, checkDomain, reputation, reputationFindings, notChecked, IP_LISTS } from '../src/blacklist.js';
import { makeCtx } from '../src/net.js';

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const A = ip => ({ type: 1, data: ip, TTL: 60 });
/* zones: { zone: fn(name) -> {Status, Answer, Comment} | 'fail' } ; default: self-tests pass, everything else NXDOMAIN */
function dns(opts = {}) {
  const seen = [];
  const f = async (url, init) => {
    url = String(url); seen.push(url);
    if (url.includes('safebrowsing')) return opts.gsb ? opts.gsb(JSON.parse(init.body)) : J({});
    if (url.includes('www.cloudflare.com/ips-v4')) return new Response('104.16.0.0/13');
    if (url.includes('www.cloudflare.com/ips-v6')) return new Response('2606:4700::/32');
    if (url.includes('fastly')) return J({ addresses: [], ipv6_addresses: [] });
    if (url.includes('cloudfront')) return J({ CLOUDFRONT_GLOBAL_IP_LIST: [] });
    if (url.includes('gstatic')) return J({ prefixes: [] });
    const u = new URL(url), name = u.searchParams.get('name'), type = u.searchParams.get('type');
    const sec = u.hostname === 'security.cloudflare-dns.com';
    if (opts.custom) { const r = opts.custom(name, type, sec); if (r === 'fail') return J({}, 500); if (r) return J(r); }
    if (/^(2\.0\.0\.127\.|test\.dbl\.nordspam\.com$|dbltest\.com\.)/.test(name)) return J({ Status: 0, Answer: [A('127.0.0.2')] });
    if (type === 'A' && !/\.(spamcop|surriel|mailspike|uceprotect|gbudb|dronebl|nordspam|spamhaus)\./.test(name)) return J({ Status: 0, Answer: [A('203.0.0.9')] });
    return J({ Status: 3 });
  };
  f.seen = seen; return f;
}
const ctxOf = (f, budget = 48) => makeCtx({ fetch: f, budget });
const by = (rs, id) => rs.find(r => r.id === id);

test('clean IPv4 address: every list answers "not listed" after passing its self-test', async () => {
  const r = await checkIP(ctxOf(dns()), '203.0.1.1');
  assert.equal(r.results.length, IP_LISTS.length);
  assert.ok(r.results.every(x => x.state === 'clean'), JSON.stringify(r.results.map(x => x.state)));
});

test('a listing is read with its reason codes', async () => {
  const f = dns({ custom: n => n === '2.1.0.203.dnsbl.dronebl.org' ? { Status: 0, Answer: [A('127.0.0.8')] } : n === '2.1.0.203.bl.spamcop.net' ? { Status: 0, Answer: [A('127.0.0.2')] } : null });
  const r = await checkIP(ctxOf(f), '203.0.1.2');
  assert.equal(by(r.results, 'dronebl').state, 'listed'); assert.match(by(r.results, 'dronebl').detail, /SOCKS proxy/);
  assert.equal(by(r.results, 'spamcop').state, 'listed'); assert.equal(by(r.results, 'psbl').state, 'clean');
  assert.match(by(r.results, 'psbl').delist, /203\.0\.1\.2/);
});

test('refusal codes, odd answers and failures are "unavailable", never clean', async () => {
  const f = dns({ custom: n => n === '3.1.0.203.psbl.surriel.com' ? { Status: 0, Answer: [A('127.255.255.254')] } : n === '3.1.0.203.bl.mailspike.net' ? { Status: 0, Answer: [A('8.8.8.8')] } : n === '3.1.0.203.bl.nordspam.com' ? 'fail' : n === '3.1.0.203.truncate.gbudb.net' ? { Status: 2 } : null });
  const r = await checkIP(ctxOf(f), '203.0.1.3');
  for (const id of ['psbl', 'mailspike', 'nordspam', 'gbudb']) assert.equal(by(r.results, id).state, 'unavailable', id);
  assert.equal(by(r.results, 'spamcop').state, 'clean');
});

test('a list that fails its self-test is unavailable (a resolver it refuses can answer NXDOMAIN)', async () => {
  /* a new DQS key makes a zone no other test has cached */
  const f = dns({ custom: n => n === 'dbltest.com.fresh1.dbl.dq.spamhaus.net' || n === '2.0.0.127.fresh1.zen.dq.spamhaus.net' ? { Status: 3 } : null });
  const d = await checkDomain(ctxOf(f), 'anysite.com', { SPAMHAUS_DQS_KEY: 'fresh1' });
  assert.equal(by(d.results, 'spamhaus-dbl').state, 'unavailable');
  const r = await checkIP(ctxOf(f), '203.0.1.9', { SPAMHAUS_DQS_KEY: 'fresh1' });
  assert.equal(by(r.results, 'spamhaus-zen').state, 'unavailable');
  assert.equal(by(r.results, 'spamcop').state, 'clean');
});

test('private addresses are never sent to a list; IPv6 is not applicable without Spamhaus', async () => {
  const f = dns();
  const p = await checkIP(ctxOf(f), '192.168.1.5');
  assert.equal(p.skipped, 'private'); assert.equal(f.seen.length, 0);
  const v6 = await checkIP(ctxOf(f), '2001:4860::1');
  assert.ok(v6.results.every(x => x.state === 'na'));
});

test('running out of request budget marks lists unavailable instead of failing', async () => {
  const r = await checkIP(ctxOf(dns(), 2), '203.0.1.5');
  assert.ok(r.results.some(x => x.state === 'unavailable'));
});

test('domain: Cloudflare filter (0.0.0.0 / EDE) and NordSpam DBL', async () => {
  const f = dns({ custom: (n, t, sec) => sec && n === 'bad-site.example-tld.com' ? { Status: 0, Answer: [A('0.0.0.0')], Comment: ['EDE(16): Censored'] }
    : n === 'example-tld.com.dbl.nordspam.com' ? { Status: 0, Answer: [A('127.0.0.2')] } : null });
  const d = await checkDomain(ctxOf(f), 'bad-site.example-tld.com');
  assert.equal(by(d.results, 'cloudflare-security').state, 'listed');
  assert.equal(by(d.results, 'nordspam-dbl').state, 'listed');
  const ok = await checkDomain(ctxOf(dns()), 'fine-site.org');
  assert.ok(ok.results.every(x => x.state === 'clean'));
});

test('optional providers only with their keys; Spamhaus DBL codes', async () => {
  assert.ok(notChecked({}).some(x => /Spamhaus/.test(x.name)));
  assert.ok(!notChecked({ SPAMHAUS_DQS_KEY: 'k', GSB_API_KEY: 'g' }).some(x => /Spamhaus|Safe Browsing/.test(x.name)));
  const f = dns({ custom: n => n === 'phish-site.com.k.dbl.dq.spamhaus.net' ? { Status: 0, Answer: [A('127.0.1.4')] } : null,
    gsb: b => J({ matches: b.threatInfo.threatEntries[0].url.includes('phish-site') ? [{ threatType: 'SOCIAL_ENGINEERING' }] : [] }) });
  const d = await checkDomain(ctxOf(f), 'phish-site.com', { SPAMHAUS_DQS_KEY: 'k', GSB_API_KEY: 'g' });
  const dbl = by(d.results, 'spamhaus-dbl');
  assert.equal(dbl.state, 'listed'); assert.equal(dbl.kind, 'threat'); assert.match(dbl.detail, /phishing/);
  assert.ok(!dbl.query.includes('k.dbl'), 'the DQS key is never shown');
  assert.equal(by(d.results, 'google-safe-browsing').state, 'listed');
});

test('mail mode: MX hosts round-robin with SPF addresses; web mode skips CDN addresses', async () => {
  const f = dns({ custom: (n, t) => {
    if (n === 'mailco.com' && t === 'MX') return { Status: 0, Answer: [{ type: 15, data: '10 mx1.mailco.com.' }, { type: 15, data: '20 mx2.mailco.com.' }] };
    if (n === 'mailco.com' && t === 'TXT') return { Status: 0, Answer: [{ type: 16, data: '"v=spf1 ip4:198.51.0.7 ip4:198.51.0.0/24 include:x.com -all"' }] };
    if (n === 'mx1.mailco.com' && t === 'A') return { Status: 0, Answer: [A('203.0.2.1'), A('203.0.2.2')] };
    if (n === 'mx2.mailco.com' && t === 'A') return { Status: 0, Answer: [A('203.0.2.3')] };
    if (n === 'cdnsite.com' && t === 'A') return { Status: 0, Answer: [A('104.16.5.5')] };
    return null;
  } });
  const r = await reputation(ctxOf(f), { domain: 'mailco.com', mode: 'mail' });
  assert.deepEqual(r.mxHosts, ['mx1.mailco.com', 'mx2.mailco.com']);
  const checked = r.ips.filter(x => !x.skipped).map(x => x.ip);
  assert.deepEqual(checked, ['203.0.2.1', '203.0.2.3', '198.51.0.7'], 'one per MX host, then the single SPF address (ranges ignored)');
  assert.equal(r.ips.find(x => x.ip === '203.0.2.2').skipped, 'limit');
  const w = await reputation(ctxOf(f), { domain: 'cdnsite.com', mode: 'web' });
  assert.equal(w.ips[0].skipped, 'cdn'); assert.equal(w.ips[0].provider, 'Cloudflare');
});

test('invalid and internal names are refused', async () => {
  for (const d of ['', 'localhost', '10.0.0.1', 'x.internal', 'http://user:pw@a.com']) await assert.rejects(reputation(ctxOf(dns()), { domain: d, mode: 'web' }), d);
});

test('scanner findings: threat is a high issue, IP listing a warning, CDN not applicable', () => {
  const rep = { domain: { name: 'site.com', results: [{ id: 'cloudflare-security', name: 'Cloudflare malware & phishing filter', kind: 'threat', state: 'listed', detail: 'Blocked as malware or phishing.', delist: 'https://radar.cloudflare.com/x' }, { id: 'nordspam-dbl', name: 'NordSpam DBL', kind: 'spam', state: 'clean', detail: 'Not listed.' }] },
    ips: [{ ip: '203.0.3.1', results: [{ name: 'SpamCop', major: true, state: 'listed', detail: 'Listed (127.0.0.2).' }, { name: 'PSBL', state: 'clean', detail: 'Not listed.' }] }, { ip: '104.16.1.1', skipped: 'cdn', provider: 'Cloudflare', results: [] }] };
  const c = reputationFindings(rep);
  const t = c.find(x => x.id === 'rep-domain-threat');
  assert.equal(t.status, 'issue'); assert.equal(t.severity, 'high'); assert.equal(t.category, 'reputation');
  const ip = c.find(x => x.id === 'rep-ip-203.0.3.1'); assert.equal(ip.status, 'warning'); assert.equal(ip.severity, 'medium');
  assert.equal(c.find(x => x.id === 'rep-ip-104.16.1.1').status, 'na');
  const none = reputationFindings({ domain: { name: 's.com', results: [{ name: 'X', state: 'unavailable', detail: '' }] }, ips: [] });
  assert.equal(none[0].status, 'not_verified', 'nothing answered: not verified, never passed');
});
