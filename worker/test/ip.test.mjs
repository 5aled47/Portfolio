/* IP diagnostics (src/ip.js and the /v1/ip route), with every outside source simulated. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIP, diagnose, classify } from '../src/ip.js';
import { makeCtx, ScanError } from '../src/net.js';
import worker from '../src/index.js';

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const T = (t, status = 200) => new Response(t, { status });
const dns = (answers, Status = 0) => J({ Status, Answer: answers });
const TXT = d => ({ type: 16, data: '"' + d + '"', TTL: 60 });

/* a fake internet: DoH answers keyed by name+type, plus the lists and APIs */
function net(opts = {}) {
  const seen = [];
  const f = async (url) => {
    url = String(url); seen.push(url);
    const u = new URL(url);
    if (u.pathname === '/dns-query' || u.pathname === '/resolve') {
      const k = u.searchParams.get('name') + ' ' + u.searchParams.get('type');
      const a = (opts.dns || {})[k];
      return a ? dns(a) : dns([], 3);
    }
    if (url === 'https://www.cloudflare.com/ips-v4') return T('104.16.0.0/13\n172.64.0.0/13');
    if (url === 'https://www.cloudflare.com/ips-v6') return T('2606:4700::/32');
    if (url === 'https://api.fastly.com/public-ip-list') return J({ addresses: ['151.101.0.0/16'], ipv6_addresses: ['2a04:4e40::/32'] });
    if (url.includes('list-cloudfront-ips')) return J({ CLOUDFRONT_GLOBAL_IP_LIST: ['13.32.0.0/15'], CLOUDFRONT_REGIONAL_EDGE_IP_LIST: [] });
    if (url.includes('gstatic.com/ipranges/cloud.json')) return opts.gcpDown ? T('down', 503) : J({ prefixes: [{ ipv4Prefix: '34.120.0.0/16', scope: 'global' }] });
    if (url.includes('torbulkexitlist')) return T('171.25.193.25\n185.220.101.1\n');
    if (url.includes('rdap.arin.net')) return opts.rdapDown ? T('x', 500) : J({ name: 'NET-TEST', handle: 'NET-1', startAddress: '203.0.0.0', endAddress: '203.0.0.255', country: 'CA', port43: 'whois.arin.net',
      entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'Example Networks Inc.']]], entities: [{ roles: ['abuse'], vcardArray: ['vcard', [['email', {}, 'text', 'Abuse@Example.net']]] }] }] });
    if (url.includes('rdap.org') || url.includes('rdap.db.ripe.net') || url.includes('rdap.apnic.net') || url.includes('rdap.lacnic.net')) return opts.rdapRipeOk && url.includes('ripe') ? J({ name: 'RIPE-NET', startAddress: '203.0.0.0', endAddress: '203.0.0.255', entities: [] }) : T('x', 500);
    if (url.includes('stat.ripe.net')) return J({ data: { located_resources: [{ locations: [{ country: 'CA', city: 'Montreal', latitude: 45.5, longitude: -73.6, covered_percentage: 100 }] }] } });
    throw new Error('unexpected request ' + url);
  };
  f.seen = seen;
  return f;
}
const ctxOf = f => makeCtx({ fetch: f, budget: 30 });

test('parseIP: valid forms, canonical IPv6, and refusals', () => {
  assert.deepEqual([parseIP('8.8.8.8').version, parseIP('8.8.8.8').public], [4, true]);
  assert.equal(parseIP('[2606:4700:4700:0:0:0:0:1111]').ip, '2606:4700:4700::1111');
  assert.equal(parseIP('2001:0DB8::1').public, false);
  for (const ip of ['10.0.0.1', '192.168.1.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fd00::1']) assert.equal(parseIP(ip).public, false, ip);
  for (const bad of ['', '1.2.3', '1.2.3.4.5', '256.1.1.1', '010.1.1.1', 'example.com', '::1%eth0', '1:2:3', 'x'.repeat(80)]) assert.throws(() => parseIP(bad), ScanError, bad);
});

test('private addresses make no outside request', async () => {
  const f = net();
  const r = await diagnose(ctxOf(f), { ip: '192.168.1.10' });
  assert.equal(r.scope, 'private'); assert.equal(f.seen.length, 0); assert.equal(r.network, undefined);
});

test('a public address: ASN, owner, reverse DNS with forward check, location, classification', async () => {
  const f = net({ dns: {
    '10.0.0.203.origin.asn.cymru.com TXT': [TXT('64500 | 203.0.0.0/24 | CA | arin | 2001-01-01'), TXT('64500 | 203.0.0.0/16 | CA | arin | 2001-01-01')],
    'AS64500.asn.cymru.com TXT': [TXT('64500 | CA | arin | 2001-01-01 | EXAMPLE-AS - Example Networks Inc., CA')],
    '10.0.0.203.in-addr.arpa PTR': [{ type: 12, data: 'modemcable010.0-0-203.example.ca.', TTL: 60 }],
    'modemcable010.0-0-203.example.ca A': [{ type: 1, data: '203.0.0.10', TTL: 60 }]
  } });
  /* 203.0.0.10 is public (only 203.0.113.0/24 is documentation) */
  const r = await diagnose(ctxOf(f), { ip: '203.0.0.10' });
  assert.equal(r.network.asn, 64500); assert.equal(r.network.prefix, '203.0.0.0/24', 'most specific prefix'); assert.equal(r.network.name, 'EXAMPLE-AS - Example Networks Inc.');
  assert.equal(r.owner.holder, 'Example Networks Inc.'); assert.deepEqual(r.owner.abuse, ['abuse@example.net']); assert.equal(r.owner.source, 'RDAP (ARIN.NET)');
  assert.deepEqual(r.reverse.names, ['modemcable010.0-0-203.example.ca']); assert.equal(r.reverse.forwardConfirmed, true);
  assert.equal(r.location.city, 'Montreal'); assert.match(r.location.source, /GeoLite2/);
  assert.equal(r.classification.type, 'isp'); assert.equal(r.classification.confidence, 'possible');
  assert.equal(r.tor.listed, false); assert.equal(r.blocklists, undefined, 'blocklists only on request');
  assert.ok(!f.seen.some(u => u.includes('spamcop')), 'no blocklist query unless asked');
  assert.deepEqual(r.errors, []);
});

test('published lists beat ASN guesses; ASN table; Tor', async () => {
  const p = ip => parseIP(ip);
  assert.equal((await classify(ctxOf(net()), p('104.16.1.1'), { asn: 1 })).provider, 'Cloudflare');
  assert.equal((await classify(ctxOf(net()), p('2606:4700::1'), null)).confidence, 'confirmed');
  assert.equal((await classify(ctxOf(net()), p('13.33.1.1'), { asn: 16509 })).provider, 'Amazon CloudFront');
  assert.equal((await classify(ctxOf(net()), p('52.1.1.1'), { asn: 16509 })).provider, 'Amazon Web Services');
  assert.equal((await classify(ctxOf(net()), p('52.1.1.1'), { asn: 16509 })).confidence, 'high');
  const tor = await diagnose(ctxOf(net()), { ip: '185.220.101.1' });
  assert.equal(tor.classification.type, 'tor'); assert.equal(tor.tor.listed, true);
});

test('blocklists only on request; IPv6 not applicable', async () => {
  const f = net({ dns: { '1.101.220.185.bl.spamcop.net A': [{ type: 1, data: '127.0.0.2', TTL: 60 }], '2.0.0.127.bl.spamcop.net A': [{ type: 1, data: '127.0.0.2', TTL: 60 }] } });
  const r = await diagnose(ctxOf(f), { ip: '185.220.101.1', wantReputation: true });
  assert.equal(r.blocklists.results.find(x => x.id === 'spamcop').state, 'listed');
  assert.ok(r.blocklists.notChecked.length > 0);
  const r6 = await diagnose(ctxOf(net()), { ip: '2a04:4e40::1', wantReputation: true });
  assert.ok(r6.blocklists.results.every(x => x.state === 'na')); assert.equal(r6.classification.provider, 'Fastly');
});

test('a failing source is reported, not fatal; RDAP falls back', async () => {
  const r = await diagnose(ctxOf(net({ rdapDown: true, gcpDown: true })), { ip: '34.120.0.5' });
  assert.ok(r.errors.includes('registration (RDAP)'));
  assert.notEqual(r.classification, null);
});

test('RDAP falls through to the next registry when one fails', async () => {
  const f = net({ rdapDown: true, rdapRipeOk: true });
  const r = await diagnose(ctxOf(f), { ip: '203.0.0.10' });
  assert.equal(r.owner.name, 'RIPE-NET'); assert.ok(!r.errors.includes('registration (RDAP)'));
});

test('own address: Cloudflare location, connection details', async () => {
  const cf = { asn: 64500, asOrganization: 'Example', country: 'CA', city: 'Quebec', region: 'Quebec', latitude: '46.8', longitude: '-71.2', timezone: 'America/Toronto', colo: 'YUL', httpProtocol: 'HTTP/2', tlsVersion: 'TLSv1.3' };
  const f = net();
  const r = await diagnose(ctxOf(f), { ip: '203.0.0.10', self: true, cf });
  assert.equal(r.self, true); assert.equal(r.location.source, 'Cloudflare'); assert.equal(r.location.lat, 46.8);
  assert.equal(r.network.asn, 64500, 'falls back to Cloudflare\u2019s ASN'); assert.equal(r.connection.colo, 'YUL');
  assert.ok(!f.seen.some(u => u.includes('stat.ripe.net')), 'no geolocation lookup for the visitor');
});

test('/v1/ip route: origin check, invalid input, own address', async () => {
  const ENV = { SCAN_TOKEN_KEY: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://khaledbarbar.me' };
  const call = (body, origin = 'https://khaledbarbar.me', ip = '192.168.5.5') => worker.fetch(new Request('https://w/v1/ip', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), ENV);
  assert.equal((await call({ ip: '8.8.8.8' }, 'https://evil.example')).status, 403);
  const bad = await call({ ip: 'not-an-ip' }); assert.equal(bad.status, 400); assert.equal((await bad.json()).error.code, 'invalid_ip');
  const own = await call({}); assert.equal(own.status, 200);
  const j = await own.json(); assert.equal(j.ip, '192.168.5.5'); assert.equal(j.self, true); assert.equal(j.scope, 'private');
});
