/* Run: node --test worker/test/   (Node 20+; uses the same fetch/crypto/streams APIs as Workers) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFetch } from './fixtures.mjs';
import { parseTarget, isPublicIPv4, isPublicIPv6, makeCtx, safeFetch, assertPublicHost, ScanError } from '../src/net.js';
import { vcmp, inRange } from '../src/version.js';
import { discover } from '../src/discover.js';
import { exposure, surface } from '../src/exposure.js';
import { components, parseReadme, parseStyle } from '../src/components.js';
import { pages, choosePages, groupOf, parseRobots, parseSitemap } from '../src/pages.js';
import { intel } from '../src/intel.js';
import { dnsChecks } from '../src/dns.js';
import worker, { signToken } from '../src/index.js';

const ctxWith = (f, budget = 46) => makeCtx({ fetch: f, budget });
const byId = (checks, id) => checks.find(c => c.id === id);
const ENV = { SCAN_TOKEN_KEY: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://khaledbarbar.me' };

/* ---------------- input validation and SSRF ---------------- */
test('rejects invalid, internal and non-standard targets', () => {
  const bad = ['', 'ftp://example.com', 'javascript:alert(1)', 'http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/',
    'http://[::1]/', 'https://intranet/', 'https://site.local/', 'https://x.internal/', 'https://example.com:8080/', 'https://user:pw@example.com/',
    'https://something.workers.dev/', 'https://a..b.com/', 'https://router.home.arpa/', 'https://exa_mple.com/', 'https://example.123/'];
  for (const b of bad) assert.throws(() => parseTarget(b), ScanError, b);
  assert.equal(parseTarget('wp.example-site.com').toString(), 'https://wp.example-site.com/');
  assert.equal(parseTarget('HTTPS://WP.Example-Site.com/blog/').hostname, 'wp.example-site.com');
});

test('classifies private and public IPs', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.0.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1'])
    assert.equal(isPublicIPv4(ip), false, ip);
  for (const ip of ['93.184.216.34', '1.1.1.1', '172.32.0.1', '8.8.8.8']) assert.equal(isPublicIPv4(ip), true, ip);
  for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:c0a8:101::1', 'ff02::1', '2001:db8::1'])
    assert.equal(isPublicIPv6(ip), false, ip);
  for (const ip of ['2606:4700:4700::1111', '2a00:1450:4001:80e::200e', '::ffff:8.8.8.8']) assert.equal(isPublicIPv6(ip), true, ip);
});

test('refuses hosts that resolve to private, metadata or mixed addresses', async () => {
  const f = makeFetch();
  for (const h of ['internal.example-site.com', 'mixed-records.example-site.com', 'v6private.example-site.com', 'metadata.example-site.com'])
    await assert.rejects(assertPublicHost(ctxWith(f), h), e => e.code === 'blocked_target', h);
  await assert.rejects(assertPublicHost(ctxWith(f), 'nope.invalid-domain-xyz.com'), e => e.code === 'dns_nxdomain' || e.code === 'dns_noaddr');
});

test('re-validates every redirect hop and refuses a redirect to a private host', async () => {
  const f = makeFetch();
  await assert.rejects(safeFetch(ctxWith(f), 'https://evil-redirect.example-site.com/', { follow: 3 }), e => e.code === 'blocked_target');
  assert.ok(!f.calls.some(c => c.url.startsWith('https://internal.example-site.com')), 'never contacted the internal host');
});

test('timeouts and oversized responses are bounded', async () => {
  const f = makeFetch();
  await assert.rejects(safeFetch(ctxWith(f), 'https://slow.example-site.com/', { timeout: 200 }), e => e.code === 'timeout');
  const r = await safeFetch(ctxWith(f), 'https://huge.example-site.com/', { maxBytes: 100000 });
  assert.equal(r.bytes.length, 100000); assert.equal(r.truncated, true);
});

test('request budget stops a step before the platform limit', async () => {
  const f = makeFetch();
  const ctx = ctxWith(f, 3);
  await safeFetch(ctx, 'https://static.example-site.com/');           // 2 DNS + 1 fetch
  await assert.rejects(safeFetch(ctx, 'https://static.example-site.com/x'), e => e.code === 'budget');
});

/* ---------------- versions ---------------- */
test('version comparison and ranges', () => {
  assert.equal(vcmp('5.7.6', '5.8.4'), -1); assert.equal(vcmp('6.2', '6.2.0'), -1); assert.equal(vcmp('6.2.1', '6.2.1'), 0);
  assert.equal(vcmp('1.0.0-beta', '1.0.0'), -1); assert.equal(vcmp('1.0rc1', '1.0'), -1); assert.equal(vcmp('10.0', '9.9.9'), 1);
  assert.equal(inRange('5.7.6', { max: '5.8.4', maxOp: 'lt' }), true);
  assert.equal(inRange('5.8.4', { max: '5.8.4', maxOp: 'lt' }), false);
  assert.equal(inRange('5.3.1', { max: '5.3.1', maxOp: 'le' }), true);
  assert.equal(inRange('2.0', { min: '2.1', minOp: 'ge', max: '3', maxOp: 'lt' }), false);
});

/* ---------------- discovery ---------------- */
test('detects WordPress, version, plugins, theme and header issues', async () => {
  const r = await discover(ctxWith(makeFetch()), parseTarget('wp.example-site.com'));
  assert.equal(r.wordpress.detected, true); assert.equal(r.wordpress.confidence, 'confirmed');
  assert.equal(r.wordpress.version, '6.2.1'); assert.equal(r.wordpress.versionConfidence, 'confirmed');   // generator tag + RSS feed agree
  const slugs = r.components.map(c => c.slug);
  for (const s of ['contact-form-7', 'wordpress-seo', 'woocommerce', 'astra']) assert.ok(slugs.includes(s), s);
  assert.equal(r.components.find(c => c.slug === 'woocommerce').detection, 'possible');   // REST namespace only
  assert.equal(r.components.find(c => c.slug === 'contact-form-7').detection, 'high');    // its files load from the site
  assert.equal(r.components.find(c => c.slug === 'contact-form-7').versionConfidence, 'possible');   // ?ver= only
  assert.equal(r.components.find(c => c.slug === 'wordpress-seo').versionConfidence, 'high');        // its own marker
  assert.equal(r.components.find(c => c.slug === 'woocommerce').version, null);
  assert.equal(r.components.find(c => c.slug === 'wordpress-seo').version, '20.1');
  const C = r.checks;
  assert.equal(byId(C, 'http-redirect').status, 'warning');         // http serves the site
  assert.equal(byId(C, 'hdr-hsts').severity, 'medium');
  assert.equal(byId(C, 'php-eol').severity, 'high');                // PHP 7.4
  assert.equal(byId(C, 'disc-server').severity, 'low');
  assert.equal(byId(C, 'hdr-csp').status, 'warning'); assert.notEqual(byId(C, 'hdr-csp').severity, 'high');
  assert.equal(byId(C, 'php-errors').status, 'issue');
  assert.equal(byId(C, 'path-disclosure').status, 'warning');
  assert.equal(byId(C, 'mixed').severity, 'low');                   // image only
  assert.equal(byId(C, 'js-jquery').status, 'warning');             // jQuery 3.4.1, version from ?ver=
  assert.equal(byId(C, 'cookies').status, 'warning');
  assert.equal(byId(C, 'third-party-js').status, 'info');
  assert.equal(byId(C, 'wp-version-disclosed').status, 'info');
  assert.equal(byId(C, 'tls-details').status, 'not_verified');
  for (const c of C) {
    assert.ok(['pass', 'issue', 'warning', 'info', 'not_verified', 'na', 'error'].includes(c.status), c.id);
    if (c.status === 'issue' || c.status === 'warning') { assert.ok(['critical', 'high', 'medium', 'low'].includes(c.severity), c.id); assert.ok(['confirmed', 'high', 'possible'].includes(c.confidence), c.id); }
  }
});

test('non-WordPress static site: no WordPress findings, good headers pass', async () => {
  const r = await discover(ctxWith(makeFetch()), parseTarget('static.example-site.com'));
  assert.equal(r.wordpress.detected, false); assert.equal(r.components.length, 0);
  for (const id of ['hdr-hsts', 'hdr-csp', 'hdr-xcto', 'hdr-frame', 'hdr-referrer', 'hdr-permissions']) assert.equal(byId(r.checks, id).status, 'pass', id);
  assert.ok(!r.checks.some(c => c.category === 'wordpress'));
});

test('hidden version: WordPress detected, version unknown, components found', async () => {
  const r = await discover(ctxWith(makeFetch()), parseTarget('hidden.example-site.com'));
  assert.equal(r.wordpress.detected, true); assert.equal(r.wordpress.version, null);
  assert.deepEqual(r.components.map(c => c.slug).sort(), ['elementor', 'hello-elementor']);
  assert.equal(byId(r.checks, 'http-redirect').status, 'pass');
  const comp = await components(ctxWith(makeFetch()), { base: r.target.base }, r.components);
  const el = comp.components.find(c => c.slug === 'elementor');
  assert.equal(el.version, '3.13.0'); assert.equal(el.versionConfidence, 'high'); assert.equal(el.detection, 'confirmed');
  assert.equal(comp.components.find(c => c.slug === 'hello-elementor').version, '2.7.1');
});

test('redirect to a private host during discovery is refused', async () => {
  await assert.rejects(discover(ctxWith(makeFetch()), parseTarget('evil-redirect.example-site.com')), e => e.code === 'blocked_target');
});

/* ---------------- exposure ---------------- */
test('exposure finds real signatures and stays under the request budget', async () => {
  const f = makeFetch();
  const ctx = ctxWith(f);
  const tgt = { host: 'wp.example-site.com', base: 'https://wp.example-site.com/', restRoot: 'https://wp.example-site.com/wp-json/' };
  const C = (await exposure(ctx, tgt)).checks;
  assert.equal(byId(C, 'wpconfig-bak').severity, 'critical'); assert.equal(byId(C, 'wpconfig-bak').confidence, 'confirmed');
  assert.ok(!JSON.stringify(byId(C, 'wpconfig-bak')).includes("'x'"), 'file content never returned');
  assert.equal(byId(C, 'wpconfig-old').status, 'pass');
  assert.equal(byId(C, 'git-head').severity, 'high');
  assert.equal(byId(C, 'debug-log').severity, 'high');
  assert.equal(byId(C, 'zip-backup').severity, 'critical');
  assert.equal(byId(C, 'installer').status, 'pass');                 // "already installed"
  assert.equal(byId(C, 'env').status, 'pass');
  assert.equal(byId(C, 'ds-store').severity, 'low');                 // magic bytes \0\0\0\1Bud1
  assert.equal(byId(C, 'htpasswd').severity, 'high');
  assert.equal(byId(C, 'dup-installer').status, 'pass');            // an ordinary page is not a Duplicator installer
  assert.ok(ctx.used <= 46, `exposure used ${ctx.used}`);
  const f2 = makeFetch(), ctx2 = ctxWith(f2);
  const S = (await surface(ctx2, tgt)).checks;
  assert.equal(byId(S, 'rest-users').status, 'warning'); assert.equal(byId(S, 'rest-users').severity, 'low');
  assert.ok(!JSON.stringify(byId(S, 'rest-users')).includes('siteadmin'), 'slugs are masked');
  assert.equal(byId(S, 'author-enum').severity, 'low');
  assert.equal(byId(S, 'rest-settings').status, 'pass');
  assert.equal(byId(S, 'login-default').status, 'info');             // default login is an observation
  assert.equal(byId(S, 'login-mfa').status, 'not_verified');         // never "missing"
  assert.equal(byId(S, 'registration').severity, 'low');
  assert.equal(byId(S, 'xmlrpc').status, 'info');                    // availability, not a vulnerability
  assert.equal(byId(S, 'pingback').status, 'warning');
  assert.equal(byId(S, 'readme').status, 'info');
  assert.equal(byId(S, 'wp-cron').status, 'na');
  assert.ok(ctx2.used <= 46, `surface used ${ctx2.used}`);
  assert.ok(![...f.calls, ...f2.calls].some(c => /wp-cron\.php/.test(c.url)), 'wp-cron is never requested');
  assert.equal([...f.calls, ...f2.calls].filter(c => c.method === 'POST').length, 1, 'only the read-only XML-RPC listMethods call is a POST');
});

test('a firewall that blocks everything: nothing is passed, everything is "not verified"', async () => {
  const tgt = { host: 'waf.example-site.com', base: 'https://waf.example-site.com/', restRoot: null };
  const E = (await exposure(ctxWith(makeFetch()), tgt)).checks;
  assert.equal(byId(E, 'scanner-refused').status, 'info');
  for (const c of E.filter(c => c.category === 'exposure' && c.id !== 'scanner-refused')) assert.equal(c.status, 'not_verified', c.id);
  const S = (await surface(ctxWith(makeFetch()), tgt)).checks;
  assert.equal(byId(S, 'xmlrpc').status, 'not_verified');
  assert.equal(byId(S, 'author-enum').status, 'not_verified');
  assert.ok(!S.some(c => c.status === 'pass' && /xmlrpc|readme|author/.test(c.id)));
  const D = (await discover(ctxWith(makeFetch()), parseTarget('waf.example-site.com'))).checks;
  assert.equal(byId(D, 'rest-index').status, 'not_verified');
});

test('a server that denies only sensitive paths: those pass as "access refused"', async () => {
  const tgt = { host: 'denyonly.example-site.com', base: 'https://denyonly.example-site.com/', restRoot: null };
  const E = (await exposure(ctxWith(makeFetch()), tgt)).checks;
  assert.equal(byId(E, 'env').status, 'pass'); assert.match(byId(E, 'env').title, /access refused/);
  assert.equal(byId(E, 'phpinfo').status, 'pass'); assert.match(byId(E, 'phpinfo').title, /not found/);
  const S = (await surface(ctxWith(makeFetch()), tgt)).checks;
  assert.equal(byId(S, 'xmlrpc').status, 'pass');
});

test('HTTP 429 is never a pass', async () => {
  const tgt = { host: 'ratelimit.example-site.com', base: 'https://ratelimit.example-site.com/', restRoot: null };
  const E = (await exposure(ctxWith(makeFetch()), tgt)).checks;
  assert.ok(!E.some(c => c.status === 'pass'));
  const S = (await surface(ctxWith(makeFetch()), tgt)).checks;
  assert.equal(byId(S, 'xmlrpc').status, 'not_verified');
  assert.equal(byId(S, 'author-enum').status, 'not_verified');
});

test('a bot challenge on the home page stops the scan with a clear error', async () => {
  await assert.rejects(discover(ctxWith(makeFetch()), parseTarget('challenge.example-site.com')), e => e.code === 'target_blocked');
});

test('a site that answers 200 to everything produces no exposure findings', async () => {
  const r = await exposure(ctxWith(makeFetch()), { host: 'soft404.example-site.com', base: 'https://soft404.example-site.com/', restRoot: 'https://soft404.example-site.com/wp-json/' });
  const issues = r.checks.filter(c => c.status === 'issue' && c.category === 'exposure');
  assert.deepEqual(issues.map(i => i.id), []);
});

/* ---------------- components and intel ---------------- */
test('readme and style.css parsing', () => {
  assert.deepEqual(parseReadme('=== Foo ===\nStable tag: 1.2.3\n'), { name: 'Foo', version: '1.2.3' });
  assert.equal(parseReadme('=== Foo ===\nStable tag: trunk\n').version, null);
  assert.deepEqual(parseStyle('/*\nTheme Name: Kid\nTemplate: astra\nVersion: 1.0\n*/'), { name: 'Kid', version: '1.0', parent: 'astra' });
});

test('vulnerabilities are reported only when the version is in range', async () => {
  const r = await intel(ctxWith(makeFetch()), { wordpressDetected: true, wordpress: { version: '6.2.1' }, components: [
    { type: 'plugin', slug: 'contact-form-7', version: '5.7.6', versionConfidence: 'high' },
    { type: 'plugin', slug: 'woocommerce', version: null },
    { type: 'plugin', slug: 'abandoned-plugin', version: '1.0' },
    { type: 'plugin', slug: 'old-plugin', version: '1.0' },
    { type: 'plugin', slug: 'no-fix-plugin', version: '2.0' },
    { type: 'plugin', slug: '../../etc/passwd', version: '1' }
  ] });
  const C = r.checks;
  const cf7 = byId(C, 'vuln-plugin-contact-form-7');
  assert.equal(cf7.vulnerabilities.length, 1, 'only the 5.8.4 issue applies to 5.7.6 (the <=5.3.1 one does not)');
  assert.equal(cf7.status, 'issue'); assert.equal(cf7.severity, 'high'); assert.equal(cf7.fixedVersion, '5.8.4'); assert.equal(cf7.confidence, 'high');
  assert.equal(cf7.vulnerabilities[0].id, 'CVE-2023-6449'); assert.equal(cf7.vulnerabilities[0].affected, '< 5.8.4');
  assert.ok(cf7.vulnerabilities[0].cves.includes('CVE-2023-6449'));
  assert.equal(byId(C, 'vuln-plugin-woocommerce').status, 'not_verified');  // version unknown: never "passed"
  assert.equal(byId(C, 'vuln-plugin-old-plugin').status, 'not_verified');   // no confidence given = weak hint
  assert.match(byId(C, 'vuln-plugin-old-plugin').title, /only a hint/);
  assert.equal(byId(C, 'maint-plugin-abandoned-plugin-closed').status, 'warning'); assert.equal(byId(C, 'maint-plugin-abandoned-plugin-closed').severity, 'high');
  assert.equal(byId(C, 'maint-plugin-old-plugin-stale').severity, 'medium');
  assert.equal(byId(C, 'maint-plugin-old-plugin-tested').status, 'info');
  assert.equal(byId(C, 'vuln-plugin-no-fix-plugin').remediation.startsWith('No fix'), true);
  assert.equal(byId(C, 'wp-core-update').severity, 'medium');                // 6.2 branch vs 6.9
  assert.equal(byId(C, 'wp-core-update').status, 'warning');                 // maintenance, not proof of a flaw
  assert.equal(byId(C, 'vuln-core-core').vulnerabilities.length, 1);
  assert.ok(!C.some(c => String(c.id).includes('passwd')), 'invalid slugs dropped');
});

test('core results without ranges count (endpoint is version-specific); entities decoded; weak versions only "possibly affected"', async () => {
  const extra = { 'https://www.wpvulnerability.net/core/6.2.1/': async () => new Response(JSON.stringify({ error: 0, data: { vulnerability: [
    { name: '6.2.1', operator: null, source: [{ id: 'x1', name: 'WordPress &lt;= 6.2.1 &#8211; Content Injection', link: 'https://patchstack.com/x', description: 'Update to the latest available version (at least 6.2.2).' }], impact: { cvss: { score: '6.5' } } },
    { name: '6.2.1', operator: null, source: [{ id: 'CVE-2023-2745', name: 'CVE-2023-2745', link: 'https://www.cve.org/CVERecord?id=CVE-2023-2745' }], impact: {} }] } })) };
  const r = await intel(ctxWith(makeFetch(extra)), { wordpressDetected: true, wordpress: { version: '6.2.1', versionConfidence: 'high' }, components: [{ type: 'plugin', slug: 'contact-form-7', version: '5.7.6', versionConfidence: 'possible' }] });
  const core = byId(r.checks, 'vuln-core-core');
  assert.equal(core.status, 'issue'); assert.equal(core.vulnerabilities.length, 2); assert.equal(core.fixedVersion, '6.2.2');
  assert.equal(core.vulnerabilities[0].title, 'WordPress <= 6.2.1 \u2013 Content Injection');
  const cf7 = byId(r.checks, 'vuln-plugin-contact-form-7');
  assert.equal(cf7.status, 'warning'); assert.equal(cf7.confidence, 'possible'); assert.match(cf7.title, /possibly affected/);
});

test('unknown versions are never treated as vulnerable', async () => {
  const r = await intel(ctxWith(makeFetch()), { wordpressDetected: true, wordpress: {}, components: [{ type: 'plugin', slug: 'contact-form-7', version: null }] });
  assert.equal(byId(r.checks, 'vuln-plugin-contact-form-7').status, 'not_verified');
  assert.equal(byId(r.checks, 'wp-core-version').status, 'not_verified');
  assert.ok(!r.checks.some(c => c.status === 'issue' && c.category === 'vulnerabilities'));
});

test('provider outage and quota exhaustion become "not verified", never fake results', async () => {
  for (const flag of ['__vulnDown', '__vulnQuota']) {
    const r = await intel(ctxWith(makeFetch({ [flag]: true })), { wordpressDetected: true, wordpress: { version: '6.2.1' }, components: [{ type: 'plugin', slug: 'contact-form-7', version: '5.7.6', versionConfidence: 'high' }] });
    assert.equal(r.provider.available, false);
    assert.equal(byId(r.checks, 'vuln-plugin-contact-form-7').status, 'not_verified');
    assert.ok(!r.checks.some(c => c.category === 'vulnerabilities' && c.status === 'issue'));
  }
});

test('DNS and email checks', async () => {
  const r = await dnsChecks(ctxWith(makeFetch()), { host: 'wp.example-site.com' });
  const C = r.checks;
  assert.equal(byId(C, 'caa').severity, 'low');
  assert.equal(byId(C, 'dnssec').severity, 'low');
  assert.equal(byId(C, 'spf').severity, 'low');                       // ?all
  assert.equal(byId(C, 'dmarc').severity, 'medium');
  assert.equal(byId(C, 'dkim').status, 'not_verified');
  assert.equal(byId(C, 'www-redirect').status, 'warning');
  assert.equal(byId(C, 'mx').status, 'info');
});

/* ---------------- HTTP API ---------------- */
const call = (path, body, opts = {}) => worker.fetch(new Request('https://api.test' + path, { method: opts.method || 'POST', headers: { origin: opts.origin ?? 'https://khaledbarbar.me', 'content-type': 'application/json', 'cf-connecting-ip': opts.ip || '203.0.113.9' }, body: opts.method === 'GET' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }), opts.env || ENV, {});

test('API: origin, consent, JSON, unknown routes, misconfiguration', async () => {
  assert.equal((await call('/v1/scan/start', { url: 'x.com', consent: true }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('/v1/scan/start', { url: 'x.com' })).status, 400);
  assert.equal((await call('/v1/scan/start', '{bad json')).status, 400);
  assert.equal((await call('/v1/scan/start', 'x'.repeat(40000))).status, 413);
  assert.equal((await call('/v1/scan/nope', { token: 'a.b' })).status, 404);
  const r = await call('/v1/scan/start', { url: 'http://127.0.0.1', consent: true });
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, 'blocked_target');
  const pre = await worker.fetch(new Request('https://api.test/v1/scan/start', { method: 'OPTIONS', headers: { origin: 'https://khaledbarbar.me' } }), ENV, {});
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), 'https://khaledbarbar.me');
  const noKey = await call('/v1/scan/exposure', { token: 'a.b' }, { env: { ALLOWED_ORIGINS: 'https://khaledbarbar.me' } });
  assert.equal(noKey.status, 503);
});

test('API: tokens are signed and expire', async () => {
  const good = await signToken(ENV, { h: 'static.example-site.com', b: 'https://static.example-site.com/', r: null, w: false, e: Date.now() / 1000 + 60 });
  const tampered = good.replace(/^[^.]+/, btoa(JSON.stringify({ h: 'internal.example-site.com', b: 'https://internal.example-site.com/', w: true, e: 9e9 })).replace(/=+$/, ''));
  assert.equal((await call('/v1/scan/exposure', { token: tampered })).status, 400);
  assert.equal((await call('/v1/scan/exposure', { token: 'garbage' })).status, 400);
  const expired = await signToken(ENV, { h: 'a.com', b: 'https://a.com/', e: 1 });
  assert.equal((await call('/v1/scan/exposure', { token: expired })).status, 400);
  const other = await signToken({ SCAN_TOKEN_KEY: 'y'.repeat(40) }, { h: 'a.com', b: 'https://a.com/', w: true, e: 9e9 });
  assert.equal((await call('/v1/scan/exposure', { token: other })).status, 400, 'signed with another key');
  const ok = await call('/v1/scan/exposure', { token: good }, { ip: '198.51.100.7' });   // a different IP is fine
  assert.equal(ok.status, 200); assert.deepEqual((await ok.json()).checks, []);
});

test('API: rate limits (Durable Object) refuse the 5th scan per visitor and the 3rd of a site', async () => {
  const { Limiter } = await import('../src/limiter.js');
  const obj = new Limiter({});
  const LIMITER = { idFromName: () => 'x', get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) };
  const env = { ...ENV, LIMITER };
  const realFetch = globalThis.fetch; globalThis.fetch = makeFetch();
  try {
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await call('/v1/scan/start', { url: 'static.example-site.com', consent: true }, { env })).status);
  assert.deepEqual(codes, [200, 200, 429], 'third scan of the same site within a minute');
  const r = await call('/v1/scan/start', { url: 'static.example-site.com', consent: true }, { env });
  assert.equal(r.headers.get('retry-after'), '60');
  // other sites: the visitor has used 2 of 4 (refused attempts are not counted)
  const more = [];
  for (const h of ['wp.example-site.com', 'hidden.example-site.com', 'soft404.example-site.com']) more.push((await call('/v1/scan/start', { url: h, consent: true }, { env })).status);
  assert.deepEqual(more, [200, 200, 429], 'fifth scan from the same visitor within a minute');
  const other = await call('/v1/scan/start', { url: 'soft404.example-site.com', consent: true }, { env, ip: '198.51.100.9' });
  assert.equal(other.status, 200, 'another visitor is not affected');
  // a scan token can run each step at most twice (one retry), so it can't be replayed as a proxy
  const tok = await signToken(env, { h: 'static.example-site.com', b: 'https://static.example-site.com/', r: null, w: false, e: Date.now() / 1000 + 60 });
  const steps = [];
  for (let i = 0; i < 3; i++) steps.push((await call('/v1/scan/dns', { token: tok }, { env, ip: '198.51.100.20' })).status);
  assert.deepEqual(steps, [200, 200, 429]);
  // a broken limiter fails open
  const broken = { idFromName: () => 'x', get: () => ({ fetch: async () => { throw new Error('down'); } }) };
  assert.equal((await call('/v1/scan/start', { url: 'static.example-site.com', consent: true }, { env: { ...ENV, LIMITER: broken } })).status, 200);
  } finally { globalThis.fetch = realFetch; }
});

/* ---------------- pages step: plugins beyond the home page ---------------- */
test('page groups: one page per kind, posts first, nothing guessed', () => {
  assert.equal(groupOf('/contact-us/'), 'contact'); assert.equal(groupOf('/fr/contactez-nous/'), 'contact');
  assert.equal(groupOf('/shop/'), 'shop'); assert.equal(groupOf('/about/'), null); assert.equal(groupOf('/'), null);
  const c = choosePages(['/hello/'], ['/about/', '/contact/', '/contact-us/', '/shop/', '/cart/', '/booking/', '/events/']);
  assert.deepEqual(c.map(x => x.group), ['post', 'contact', 'shop', 'booking']);            // capped at 4, one per group
  assert.equal(c[1].path, '/contact/');                                                    // the first contact link wins
  const r = parseRobots('Sitemap: https://evil.example/s.xml\nSitemap: https://a.example.com/wp-sitemap.xml\nDisallow: /wp-content/plugins/foo-bar/\n', 'a.example.com');
  assert.deepEqual(r.sitemaps, ['https://a.example.com/wp-sitemap.xml']);                   // other hosts ignored
  assert.deepEqual(r.hidden, [{ type: 'plugin', slug: 'foo-bar' }]);
  assert.equal(parseSitemap('<html>soft 404</html>'), null);
});

test('start hands the pages step real links and a post from the feed', async () => {
  const r = await discover(ctxWith(makeFetch()), parseTarget('pages.example-site.com'));
  assert.deepEqual(r.crawl.links, ['/contact-us/', '/contact/', '/about/', '/shop/']);     // no uploads, no other hosts, no duplicates
  assert.deepEqual(r.crawl.posts, ['/hello-world/']);
  assert.equal(r.crawl.restPublic, true);
});

test('pages step reads one page per kind, skips redirects to pages already read, and probes back-end plugins', async () => {
  const f = makeFetch(), ctx = ctxWith(f);
  const t = { host: 'pages.example-site.com', base: 'https://pages.example-site.com/', restRoot: 'https://pages.example-site.com/wp-json/' };
  const r = await pages(ctx, t, { links: ['/contact-us/', '/contact/', '/about/', '/shop/', 'https://other.example/x/'], posts: ['/hello-world/'], restPublic: true, known: [{ type: 'theme', slug: 'twentytwentyfour' }] });
  const got = s => r.components.find(c => c.slug === s);
  assert.equal(got('wpforms-lite').detection, 'high'); assert.equal(got('wpforms-lite').version, '1.8.5');
  assert.ok(got('social-warfare'), 'plugin from the single post');
  assert.equal(got('hidden-plugin').detection, 'possible');                               // named in robots.txt only
  assert.equal(got('wordpress-seo').detection, 'high');                                   // Yoast's robots.txt block
  assert.ok(got('twentytwentyfour').alsoSeen, 'known theme only gets extra sources');
  const urls = f.calls.map(c => new URL(c.url)).filter(u => u.hostname === t.host).map(u => u.pathname);
  assert.ok(!urls.includes('/contact/'), 'second contact page not fetched');
  assert.ok(!urls.includes('/about/'), 'pages that load nothing special are not fetched');
  assert.ok(!urls.some(u => /sitemap/.test(u)), 'sitemap skipped: the links already filled three kinds');
  assert.ok(!f.calls.some(c => c.url.includes('other.example')), 'other hosts are never fetched');
  /* REST index public: probes skip plugins that would have shown a namespace (wordfence, updraftplus...) */
  const probed = urls.filter(u => u.endsWith('/readme.txt')).map(u => u.split('/')[3]);
  assert.deepEqual(probed.sort(), ['advanced-custom-fields', 'duplicator', 'wp-mail-smtp']);
  assert.ok(ctx.used <= 12, `pages used ${ctx.used}`);
});

test('pages step: readme probes find back-end plugins and the components step does not read them twice', async () => {
  const f = makeFetch(), ctx = ctxWith(f);
  const t = { host: 'pages.example-site.com', base: 'https://pages.example-site.com/' };
  const r = await pages(ctx, t, { links: [], posts: [], restPublic: false, known: [] });
  const wf = r.components.find(c => c.slug === 'wordfence');
  assert.equal(wf.detection, 'confirmed'); assert.equal(wf.version, '7.10.0'); assert.equal(wf.read, true);
  const f2 = makeFetch();
  const c = await components(ctxWith(f2), t, [wf]);
  assert.equal(f2.calls.length, 0, 'no second request for the same readme.txt');
  assert.equal(c.components[0].version, '7.10.0');
});

test('pages step falls back to the sitemap (robots first, then wp-sitemap.xml) when the home page has few links', async () => {
  const f = makeFetch(), ctx = ctxWith(f);
  const t = { host: 'pages2.example-site.com', base: 'https://pages2.example-site.com/' };
  const r = await pages(ctx, t, { links: ['/about/'], posts: [], restPublic: false, known: [{ type: 'theme', slug: 'astra' }] });
  const paths = f.calls.map(c => new URL(c.url).pathname);
  assert.ok(paths.includes('/wp-sitemap.xml') && !paths.includes('/sitemap_index.xml') && !paths.includes('/sitemap.xml'), 'stops at the first sitemap that answers');
  assert.ok(paths.includes('/wp-sitemap-posts-page-1.xml') && !paths.includes('/wp-sitemap-posts-post-1.xml'), 'one child sitemap: the pages one');
  assert.ok(r.components.some(c => c.slug === 'restaurant-reservations'));
  assert.ok(r.components.some(c => c.slug === 'contact-form-7'));
  assert.equal(paths.filter(p => /booking/.test(p)).length, 1, 'one booking page, not two');
});

test('pages step stops probing when the server refuses the first batch', async () => {
  const f = makeFetch(), ctx = ctxWith(f);
  const t = { host: 'waf.example-site.com', base: 'https://waf.example-site.com/' };
  await pages(ctx, t, { links: [], posts: [], restPublic: false, known: [] });
  assert.equal(f.calls.filter(c => c.url.endsWith('/readme.txt')).length, 3);
});

test('surface: login form behind a custom address is found through /wp-admin/, and its plugins are read', async () => {
  const f = makeFetch();
  const t = { host: 'pages.example-site.com', base: 'https://pages.example-site.com/', restRoot: 'https://pages.example-site.com/wp-json/' };
  const s = await surface(ctxWith(f), t);
  const login = byId(s.checks, 'login-default');
  assert.match(login.title, /custom address/);
  assert.ok(s.components.some(c => c.slug === 'wordfence' && c.detection === 'high'));
  assert.ok(s.components.some(c => c.slug === 'wps-hide-login'));
  assert.ok(!f.calls.some(c => c.url.endsWith('/login/')), '/login/ not tried once /wp-admin/ led to the form');
});

test('surface: when wp-login.php works, /wp-admin/ and /login/ are not requested', async () => {
  const f = makeFetch();
  await surface(ctxWith(f), { host: 'wp.example-site.com', base: 'https://wp.example-site.com/', restRoot: 'https://wp.example-site.com/wp-json/' });
  assert.ok(!f.calls.some(c => /\/wp-admin\/$|\/login\/$/.test(c.url)));
});
