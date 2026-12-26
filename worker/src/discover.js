/* Step 1: fetch the home page (and the http:// version, the feed and the REST index) and work out
   whether the site runs WordPress, which version, which plugins and themes are visible, and what the
   home page's headers and markup reveal. Target requests: about 5. */
import { safeFetch, ScanError, sameSite } from './net.js';
import { pass, issue, warn, info, notVerified, na, mask, refusal, REF } from './findings.js';
import { vcmp, looksLikeVersion } from './version.js';

const MAX_HTML = 320 * 1024;   // keeps the analysis near 5 ms of CPU (Free plan: 10 ms per request)

/* Generators and HTML comments that name a plugin and its version. */
const GEN_PLUGINS = [
  [/WooCommerce\s+([\d.]+)/i, 'woocommerce'],
  [/Elementor\s+([\d.]+)/i, 'elementor'],
  [/Site Kit by Google\s+([\d.]+)/i, 'google-site-kit'],
  [/Powered by Slider Revolution\s+([\d.]+)/i, 'revslider'],
  [/All in One SEO \(AIOSEO\)\s+([\d.]+)/i, 'all-in-one-seo-pack'],
  [/This site is optimized with the Yoast SEO plugin v([\d.]+)/i, 'wordpress-seo'],
  [/Search Engine Optimization by Rank Math(?: PRO)? - https:\/\/rankmath\.com\//i, 'seo-by-rank-math'],
  [/Performance optimized by W3 Total Cache/i, 'w3-total-cache'],
  [/Cached by WP-Optimize/i, 'wp-optimize'],
  [/Powered by LiteSpeed Cache/i, 'litespeed-cache'],
  [/This website is like a Rocket/i, 'wp-rocket']
];

/* REST namespaces that identify a plugin. */
export const NAMESPACES = {
  'contact-form-7/v1': 'contact-form-7', 'yoast/v1': 'wordpress-seo', 'wc/v3': 'woocommerce', 'wc/store/v1': 'woocommerce',
  'jetpack/v4': 'jetpack', 'elementor/v1': 'elementor', 'wordfence/v1': 'wordfence', 'rankmath/v1': 'seo-by-rank-math',
  'litespeed/v1': 'litespeed-cache', 'redirection/v1': 'redirection', 'akismet/v1': 'akismet', 'wp-statistics/v2': 'wp-statistics',
  'wpforms/v1': 'wpforms-lite', 'aioseo/v1': 'all-in-one-seo-pack', 'google-site-kit/v1': 'google-site-kit',
  'mc4wp/v1': 'mailchimp-for-wp', 'wp-rocket/v1': 'wp-rocket', 'ithemes-security/v1': 'better-wp-security',
  'solid-security/v1': 'better-wp-security', 'wpml/v1': 'sitepress-multilingual-cms', 'gf/v2': 'gravityforms',
  'ninja-forms-submissions': 'ninja-forms', 'regenerate-thumbnails/v1': 'regenerate-thumbnails',
  'wp-smush/v1': 'wp-smushit', 'updraftplus/v1': 'updraftplus', 'complianz/v1': 'complianz-gdpr', 'sbi/v1': 'instagram-feed',
  'mailpoet/v1': 'mailpoet', 'tribe/events/v1': 'the-events-calendar', 'wpcf7': 'contact-form-7', 'oembed/1.0': null
};

/* Front-end libraries with published vulnerabilities in old versions (versions read from file names
   or ?ver= parameters, so medium confidence). */
const LIBS = [
  { name: 'jQuery', re: /\/jquery(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)|jquery[-.](\d+\.\d+\.\d+)(?:\.min)?\.js/i,
    below: '3.5.0', cve: ['CVE-2020-11022', 'CVE-2020-11023', 'CVE-2019-11358'], sev: 'medium', note: 'cross-site scripting through jQuery\u2019s HTML handling' },
  { name: 'jQuery UI', re: /jquery-ui(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)|\/jquery\/ui\/core(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)/i,
    below: '1.13.0', cve: ['CVE-2021-41182', 'CVE-2021-41183', 'CVE-2021-41184'], sev: 'medium', note: 'cross-site scripting in several widgets' },
  { name: 'Bootstrap', re: /bootstrap(?:\.bundle)?(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)|\/bootstrap\/(\d+\.\d+\.\d+)\//i,
    below: '3.4.1', cve: ['CVE-2019-8331', 'CVE-2018-14040', 'CVE-2018-14042'], sev: 'medium', note: 'cross-site scripting in tooltip and popover options', alsoBelow: ['4.0.0', '4.3.1'] },
  { name: 'Lodash', re: /lodash(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)/i,
    below: '4.17.21', cve: ['CVE-2021-23337', 'CVE-2020-8203'], sev: 'medium', note: 'command injection in template and prototype pollution' },
  { name: 'Moment.js', re: /moment(?:\.min)?\.js\?(?:[^"']*&)?ver=(\d+\.\d+(?:\.\d+)?)/i,
    below: '2.29.4', cve: ['CVE-2022-31129'], sev: 'low', note: 'inefficient parsing that can slow a page (ReDoS)' }
];

/* PHP release branches and their end of security support (php.net/supported-versions). */
const PHP_EOL = { '5': '2018-12-31', '7.0': '2019-01-10', '7.1': '2019-12-01', '7.2': '2020-11-30', '7.3': '2021-12-06', '7.4': '2022-11-28',
  '8.0': '2023-11-26', '8.1': '2025-12-31', '8.2': '2026-12-31', '8.3': '2027-12-31', '8.4': '2028-12-31' };

function cookieList(h) {
  if (typeof h.getSetCookie === 'function') return h.getSetCookie();
  if (typeof h.getAll === 'function') { try { return h.getAll('set-cookie'); } catch { /* ignore */ } }
  const one = h.get('set-cookie'); return one ? [one] : [];
}

export function restUrl(root, route) {
  if (root.includes('rest_route=')) return root.split('?')[0] + '?rest_route=/' + route;
  return root.replace(/\/?$/, '/') + route;
}

/* Plugins and themes a page references: /wp-content/plugins|themes/<slug>/ file paths (with the host that
   serves each file and any ?ver= value) and the plugins that print their own HTML marker. Shared by the home
   page, the login page and the other public pages, so every page is read by the same rules. */
export function assetRefs(flat, host, coreVersion, plugins = new Map(), themes = new Map()) {
  for (const m of flat.matchAll(/(?:(?:https?:)?\/\/([a-z0-9.-]+(?::\d+)?))?\/wp-content\/(plugins|themes)\/([a-z0-9][a-z0-9._-]{0,79})\/([^"'\s<>)]*?)(?:\?(?:[^"'\s<>)]*?&)?ver=([0-9][0-9a-z.\-]{0,23}))?["'\s<>)&]/gi)) {
    const map = m[2].toLowerCase() === 'plugins' ? plugins : themes;
    const slug = m[3].toLowerCase();
    const e = map.get(slug) || { slug, vers: {}, refs: 0, own: 0, ext: new Set(), files: [] };
    e.refs++;
    const fh = m[1] ? m[1].toLowerCase().replace(/:\d+$/, '') : host;
    if (fh === host || sameSite(fh, host)) e.own++; else e.ext.add(fh);
    if (e.files.length < 3 && m[4]) e.files.push(`/wp-content/${m[2].toLowerCase()}/${slug}/${m[4]}`.slice(0, 140));
    if (m[5] && looksLikeVersion(m[5]) && m[5] !== coreVersion) e.vers[m[5]] = (e.vers[m[5]] || 0) + 1;
    map.set(slug, e);
  }
  for (const [re, slug] of GEN_PLUGINS) {
    const m = flat.match(re);
    if (!m) continue;
    const e = plugins.get(slug) || { slug, vers: {}, refs: 0, own: 0, ext: new Set(), files: [] };
    e.marker = true;
    if (m[1] && looksLikeVersion(m[1])) { e.genVersion = m[1]; }
    plugins.set(slug, e);
  }
  return { plugins, themes };
}

/* Same-site page links from the home page, for the pages step to choose from (never assets, feeds,
   the REST API or admin addresses). Paths only, at most 60. */
const SKIP_LINK = /^\/(?:wp-(?:content|includes|admin|json)\/|wp-[a-z-]+\.php|xmlrpc\.php|feed\/|comments\/feed|cdn-cgi\/)|\.(?:jpe?g|png|gif|webp|svg|ico|css|js|pdf|zip|xml|txt|mp[34]|webm|docx?|xlsx?)$/i;
export function pageLinks(flat, pageUrl, max = 60) {
  const u = new URL(pageUrl), seen = new Set(), out = [];
  for (const m of flat.matchAll(/<a\b[^>]*?\bhref=["']([^"'#\s]{1,300})/gi)) {
    let x; try { x = new URL(m[1].replace(/&amp;/g, '&'), u); } catch { continue; }
    if (!/^https?:$/.test(x.protocol) || !(x.hostname === u.hostname || sameSite(x.hostname, u.hostname))) continue;
    if (x.search || SKIP_LINK.test(x.pathname) || x.pathname === '/' || x.pathname === u.pathname) continue;
    const path = x.pathname.replace(/\/{2,}/g, '/');
    if (seen.has(path)) continue;
    seen.add(path); out.push(path);
    if (out.length >= max) break;
  }
  return out;
}

/* ---------- pure analysis of a fetched home page (exported for tests) ---------- */
export function analyseHome(html, headers, finalUrl) {
  const u = new URL(finalUrl);
  const src = html.length > MAX_HTML ? html.slice(0, MAX_HTML) : html;
  const flat = src.replace(/\\\//g, '/');
  const link = headers.get('link') || '';
  const out = { signals: [], wp: false, wpConfidence: null, version: null, versionSource: null, versionConfidence: null,
    restRoot: null, base: null, plugins: new Map(), themes: new Map(), libs: [], multisite: false, generator: null };

  const gen = flat.match(/<meta[^>]+name=["']generator["'][^>]+content=["']WordPress\s*([\d.]+)?/i)
    || flat.match(/<meta[^>]+content=["']WordPress\s*([\d.]+)?["'][^>]+name=["']generator["']/i);
  if (gen) { out.signals.push('generator meta tag'); out.generator = gen[0]; if (gen[1]) { out.version = gen[1]; out.versionSource = 'generator meta tag'; out.versionConfidence = 'high'; out.versionSources = ['generator meta tag']; } }
  const api = link.match(/<([^>]+)>;\s*rel="https:\/\/api\.w\.org\/"/) || flat.match(/<link[^>]+rel=["']https:\/\/api\.w\.org\/["'][^>]+href=["']([^"']+)/i);
  if (api) { out.signals.push('REST API link (api.w.org)'); try { out.restRoot = new URL(api[1], u).toString(); } catch { /* ignore */ } }
  if (/\/wp-content\//.test(flat)) out.signals.push('/wp-content/ paths');
  if (/\/wp-includes\//.test(flat)) out.signals.push('/wp-includes/ paths');
  if (/\/sites\/\d+\//.test(flat) && /wp-content\/uploads\/sites\//.test(flat)) out.multisite = true;

  const strong = !!(gen || api);
  const n = out.signals.length;
  out.wp = strong || n >= 2;
  out.wpConfidence = strong ? 'confirmed' : n >= 2 ? 'high' : n === 1 ? 'possible' : null;

  /* install base: where wp-includes lives on this host */
  const inc = flat.match(new RegExp('(https?:)?//' + u.host.replace(/\./g, '\\.') + '(/[^"\'\\s<>]*?)?/wp-includes/', 'i'))
    || flat.match(/["'](\/[^"'\s<>]*?)?\/wp-includes\//);
  const basePath = inc ? (inc[2] !== undefined ? inc[2] : inc[1]) || '' : '';
  out.base = `${u.origin}${basePath && basePath.startsWith('/') ? basePath : ''}/`;
  if (!out.restRoot && out.wp) out.restRoot = out.base + 'wp-json/';

  /* core version from wp-includes asset versions (most common) */
  if (!out.version) {
    const counts = {};
    for (const m of flat.matchAll(/\/wp-includes\/(?!js\/jquery\/)[^"'\s<>?]+\?(?:[^"'\s<>]*&)?ver=(\d+\.\d+(?:\.\d+)?)(?![\d.])/g)) counts[m[1]] = (counts[m[1]] || 0) + 1;
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) { out.version = best[0]; out.versionSource = '?ver= parameter on core files'; out.versionConfidence = 'possible'; out.versionSources = ['?ver= parameter on core files']; }
  }

  assetRefs(flat, u.hostname, out.version, out.plugins, out.themes);

  /* front-end libraries */
  for (const lib of LIBS) {
    const m = flat.match(lib.re);
    if (m) { const v = m[1] || m[2]; if (v) out.libs.push({ name: lib.name, version: v, lib }); }
  }
  return out;
}

/* Detection confidence (is it there?) and version confidence (which version?) are separate.
   Detection: high = its files are loaded from this site, or it prints its own HTML marker;
              confirmed is only reached in the components step, when its own readme.txt / style.css is
              also read from the site; possible = only indirect evidence (REST namespace, files on another host).
   Version:   high = its own marker or its readme.txt / style.css (components step); confirmed = two of those
              agree; possible = one consistent ?ver= value on its files (asset versions are often, but not
              always, the plugin version); unknown = no value, or ?ver= values that disagree.
   A detected component is never called "active" or "installed": the evidence is listed instead. */
function sourcesOf(e, kind) {
  const src = [];
  if (e.own) src.push(`${e.own} file reference${e.own > 1 ? 's' : ''} on this site in the page (${e.files[0] || '/wp-content/' + kind + 's/' + e.slug + '/'})`);
  if (e.ext && e.ext.size) src.push(`files on another host: ${[...e.ext].slice(0, 2).join(', ')}`);
  if (e.marker) src.push('its own HTML marker');
  return src;
}
function versionOf(e) {
  const vers = Object.entries(e.vers).sort((x, y) => y[1] - x[1]);
  if (e.genVersion) return { version: e.genVersion, versionSource: 'its own HTML marker', versionConfidence: 'high' };
  if (vers.length === 1) return { version: vers[0][0], versionSource: `?ver= parameter on its files (${vers[0][1]}\u00d7)`, versionConfidence: 'possible' };
  if (vers.length > 1) return { version: null, versionCandidates: vers.slice(0, 4).map(v => v[0]), versionSource: `?ver= values disagree (${vers.slice(0, 4).map(v => v[0]).join(', ')})`, versionConfidence: 'unknown' };
  return { version: null, versionSource: null, versionConfidence: 'unknown' };
}
export function componentList(a, namespaces) {
  const list = [];
  for (const [slug, e] of a.plugins) {
    const src = sourcesOf(e, 'plugin');
    list.push({ type: 'plugin', slug, ...versionOf(e), detection: e.own || e.marker ? 'high' : 'possible', sources: src, evidence: src });
  }
  for (const ns of namespaces || []) {
    const slug = NAMESPACES[ns];
    if (!slug) continue;
    const c = list.find(x => x.slug === slug && x.type === 'plugin');
    if (c) { c.sources.push(`REST API namespace ${ns}`); if (c.detection === 'possible') c.detection = 'high'; continue; }
    list.push({ type: 'plugin', slug, version: null, versionSource: null, versionConfidence: 'unknown', detection: 'possible', sources: [`REST API namespace ${ns}`], evidence: [`REST API namespace ${ns}`] });
  }
  for (const [slug, e] of a.themes) {
    const src = sourcesOf(e, 'theme');
    list.push({ type: 'theme', slug, ...versionOf(e), detection: e.own ? 'high' : 'possible', sources: src, evidence: src });
  }
  for (const c of list) c.evidence = c.sources;
  return list.slice(0, 40);
}

/* ---------- header and markup checks (pure) ---------- */
export function headerChecks(res, html, https, today = new Date()) {
  const h = res.headers, C = [], url = res.url;
  const hsts = h.get('strict-transport-security');
  if (!https) C.push(na('hdr-hsts', 'headers', 'HSTS', { description: 'Not applicable: the site is not served over HTTPS.' }));
  else if (!hsts) C.push(warn('hdr-hsts', 'headers', 'HSTS header missing', 'medium', { url, method: 'Home page response headers',
    description: 'The site does not send Strict-Transport-Security.', why: 'Without HSTS, a visitor\u2019s first request can be downgraded to plain HTTP on a hostile network (for example public Wi-Fi), exposing login cookies.',
    remediation: 'Send "Strict-Transport-Security: max-age=31536000; includeSubDomains" once every subdomain works over HTTPS.', references: [REF.hsts] }));
  else {
    const age = Number((hsts.match(/max-age=(\d+)/i) || [])[1] || 0);
    if (age < 15552000) C.push(warn('hdr-hsts', 'headers', 'HSTS max-age is short', 'low', { url, evidence: [hsts], description: `max-age is ${age} seconds (under 180 days).`, why: 'A short max-age lets the protection lapse between visits.', remediation: 'Raise max-age to at least 31536000 (one year).', references: [REF.hsts] }));
    else C.push(pass('hdr-hsts', 'headers', 'HSTS is set', { evidence: [hsts] }));
  }
  const csp = h.get('content-security-policy');
  if (csp) C.push(pass('hdr-csp', 'headers', 'Content-Security-Policy is set', { evidence: [csp.slice(0, 200)] }));
  else C.push(warn('hdr-csp', 'headers', 'No Content-Security-Policy', 'low', { url, description: 'The home page has no Content-Security-Policy header.',
    why: 'A CSP limits what an injected script can do if a plugin has a cross-site scripting flaw. Many WordPress sites run without one, so this is a hardening step rather than a flaw.',
    remediation: 'Start with a report-only policy (Content-Security-Policy-Report-Only) to see what the site loads, then enforce it.', references: [REF.csp] }));
  if ((h.get('x-content-type-options') || '').toLowerCase().includes('nosniff')) C.push(pass('hdr-xcto', 'headers', 'X-Content-Type-Options: nosniff is set'));
  else C.push(warn('hdr-xcto', 'headers', 'X-Content-Type-Options missing', 'low', { url, description: 'Browsers may guess ("sniff") the type of files such as uploads.', why: 'Sniffing can let an uploaded file be run as a script or stylesheet.', remediation: 'Send "X-Content-Type-Options: nosniff".', references: [REF.mdnHeaders] }));
  const xfo = h.get('x-frame-options'), fa = /frame-ancestors/i.test(csp || '');
  if (xfo || fa) C.push(pass('hdr-frame', 'headers', 'Framing is restricted', { evidence: [xfo ? 'X-Frame-Options: ' + xfo : 'CSP frame-ancestors'] }));
  else C.push(warn('hdr-frame', 'headers', 'Pages can be framed by other sites', 'low', { url, description: 'Neither X-Frame-Options nor CSP frame-ancestors is set on the home page.',
    why: 'Another site could load these pages in a frame to trick visitors into clicking (clickjacking). WordPress already protects its login and admin screens, so the risk is mostly for pages with forms or buttons.',
    remediation: 'Send "X-Frame-Options: SAMEORIGIN" or "Content-Security-Policy: frame-ancestors \'self\'".', references: [REF.mdnHeaders] }));
  if (h.get('referrer-policy')) C.push(pass('hdr-referrer', 'headers', 'Referrer-Policy is set', { evidence: [h.get('referrer-policy')] }));
  else C.push(info('hdr-referrer', 'headers', 'No Referrer-Policy', { url, description: 'Browsers fall back to their default (strict-origin-when-cross-origin in current browsers).', why: 'An explicit policy keeps full page addresses from leaking to other sites in older browsers.', remediation: 'Send "Referrer-Policy: strict-origin-when-cross-origin".', references: [REF.mdnHeaders] }));
  if (h.get('permissions-policy')) C.push(pass('hdr-permissions', 'headers', 'Permissions-Policy is set'));
  else C.push(info('hdr-permissions', 'headers', 'No Permissions-Policy', { url, description: 'Browser features such as camera, microphone and location are not explicitly turned off.', why: 'A Permissions-Policy limits what embedded or injected content can ask for.', remediation: 'Send a policy turning off features the site never uses, e.g. "Permissions-Policy: camera=(), microphone=(), geolocation=()".', references: [REF.mdnHeaders] }));

  /* CORS: we sent Origin: https://scanner-test.invalid */
  const acao = h.get('access-control-allow-origin'), acac = (h.get('access-control-allow-credentials') || '').toLowerCase() === 'true';
  if (acao === 'https://scanner-test.invalid' && acac) C.push(issue('cors', 'headers', 'Any website can read pages with the visitor\u2019s cookies (CORS)', 'high', { url, evidence: ['Access-Control-Allow-Origin echoes any origin', 'Access-Control-Allow-Credentials: true'], description: 'The server reflects any Origin and allows credentials.', why: 'Another website could read logged-in visitors\u2019 pages, including data from the admin area.', remediation: 'Only allow the specific origins that need access, or remove the CORS headers from HTML pages.', references: [REF.cors] }));
  else if (acao === '*' && acac) C.push(warn('cors', 'headers', 'CORS allows any origin with credentials', 'medium', { url, evidence: ['Access-Control-Allow-Origin: *', 'Access-Control-Allow-Credentials: true'], description: 'Browsers refuse this combination, but it shows the CORS rules are not deliberate.', why: 'Loose CORS rules on pages often hide stricter mistakes elsewhere.', remediation: 'Remove CORS headers from HTML pages unless a specific origin needs them.', references: [REF.cors] }));
  else if (acao === 'https://scanner-test.invalid') C.push(warn('cors', 'headers', 'CORS reflects any origin', 'low', { url, evidence: ['Access-Control-Allow-Origin echoes the request\u2019s Origin'], description: 'Any website can read this page\u2019s public content from a visitor\u2019s browser (without cookies).', why: 'Usually harmless for public pages, but it should be a deliberate choice.', remediation: 'Limit CORS to the origins that need it.', references: [REF.cors] }));
  else C.push(pass('cors', 'headers', 'No permissive CORS on the home page'));

  /* cookies */
  const cookies = cookieList(h);
  if (!cookies.length) C.push(na('cookies', 'headers', 'Cookie attributes', { description: 'The home page sets no cookies.' }));
  else {
    const bad = [];
    for (const c of cookies) {
      const name = c.split('=')[0].trim();
      const lc = c.toLowerCase();
      const miss = [];
      if (https && !/;\s*secure/.test(lc)) miss.push('Secure');
      if (/sess|wordpress_logged|wp_woocommerce_session|auth|token/i.test(name) && !/;\s*httponly/.test(lc)) miss.push('HttpOnly');
      if (!/;\s*samesite=/.test(lc)) miss.push('SameSite');
      if (miss.length) bad.push(`${name}: missing ${miss.join(', ')}`);
    }
    if (bad.length) C.push(warn('cookies', 'headers', 'Cookies without recommended attributes', 'low', { url, evidence: bad.slice(0, 6), description: 'The home page sets cookies without Secure, HttpOnly or SameSite.', why: 'Secure keeps cookies off plain HTTP; HttpOnly keeps session cookies away from scripts; SameSite limits cross-site requests.', remediation: 'Set the missing attributes in the plugin or server that creates these cookies.', references: [REF.cookies] }));
    else C.push(pass('cookies', 'headers', 'Cookies set by the home page have Secure and SameSite'));
  }

  /* information disclosure in headers */
  const server = h.get('server') || '', xpb = h.get('x-powered-by') || '';
  const sv = server.match(/(apache|nginx|litespeed|openresty|microsoft-iis)\/([\d.]+)/i);
  if (sv) C.push(warn('disc-server', 'disclosure', 'Server software version disclosed', 'low', { url, evidence: ['Server: ' + server], description: `The Server header names ${sv[1]} ${sv[2]}.`, why: 'Exact versions help attackers pick exploits. Hiding them is minor hardening; keeping the software updated matters more.', remediation: 'Turn off version output (nginx: server_tokens off; Apache: ServerTokens Prod and ServerSignature Off).' }));
  else C.push(pass('disc-server', 'disclosure', 'Server header does not reveal a version', { evidence: server ? ['Server: ' + server] : [] }));
  const php = xpb.match(/PHP\/(\d+)\.(\d+)(?:\.(\d+))?/i);
  if (php) {
    const branch = php[1] === '5' ? '5' : `${php[1]}.${php[2]}`;
    const eol = PHP_EOL[branch];
    if (eol && new Date(eol) < today) C.push(issue('php-eol', 'disclosure', `PHP ${php[1]}.${php[2]} no longer receives security fixes`, 'high', { url, confidence: 'high', evidence: ['X-Powered-By: ' + xpb], description: `The X-Powered-By header reports PHP ${php[0].slice(4)}. The ${branch} branch reached end of life on ${eol}.`, why: 'Security flaws found in PHP after that date are not fixed for this version.', remediation: 'Move the site to a supported PHP version (test on a staging copy first), then hide X-Powered-By (expose_php = Off).', references: [REF.php] }));
    else C.push(warn('disc-php', 'disclosure', 'PHP version disclosed', 'low', { url, evidence: ['X-Powered-By: ' + xpb], description: 'The X-Powered-By header reveals the exact PHP version.', why: 'It tells attackers which PHP flaws might apply.', remediation: 'Set expose_php = Off in php.ini.', references: [REF.php] }));
  } else C.push(pass('disc-php', 'disclosure', 'PHP version not disclosed in headers'));

  /* markup: mixed content, PHP errors, path disclosure, development hosts, secrets */
  if (https) {
    const mixedScripts = [...html.matchAll(/<(?:script|iframe)[^>]+src=["'](http:\/\/[^"']+)/gi)].map(m => m[1]);
    const mixedCss = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*href=["'](http:\/\/[^"']+)|<link[^>]+href=["'](http:\/\/[^"']+)["'][^>]*rel=["']stylesheet/gi)].map(m => m[1] || m[2]);
    const mixedImg = [...html.matchAll(/<img[^>]+src=["'](http:\/\/[^"']+)/gi)].map(m => m[1]);
    if (mixedScripts.length || mixedCss.length) C.push(issue('mixed', 'https', 'Scripts or styles loaded over plain HTTP', 'medium', { url, evidence: [...mixedScripts, ...mixedCss].slice(0, 5), description: 'An HTTPS page loads active content over HTTP. Browsers block it, which can break the page.', why: 'If a browser allowed it, anyone on the network could change that code.', remediation: 'Load these files over https:// (for WordPress, update the URLs in Settings, the theme or with a search-replace).', references: [REF.mixed] }));
    else if (mixedImg.length) C.push(warn('mixed', 'https', 'Images loaded over plain HTTP', 'low', { url, evidence: mixedImg.slice(0, 5), description: 'Images on an HTTPS page use http:// addresses.', why: 'Browsers upgrade or block them and show the page as not fully secure.', remediation: 'Update the image URLs to https://.', references: [REF.mixed] }));
    else C.push(pass('mixed', 'https', 'No mixed content on the home page'));
  }
  const phpErr = html.match(/<b>(?:Warning|Notice|Fatal error|Deprecated|Parse error)<\/b>:\s[^<]{0,120}/i) || html.match(/(?:PHP )?(?:Warning|Fatal error|Notice|Deprecated):\s+[^<\n]{0,80} in \/[^<\n]{0,120} on line \d+/i);
  if (phpErr) C.push(issue('php-errors', 'disclosure', 'PHP errors are shown on the page', 'medium', { url, evidence: [phpErr[0].replace(/<[^>]+>/g, '').slice(0, 160)], description: 'PHP warnings or errors are printed into the page.', why: 'They reveal file paths and code details, and usually mean WP_DEBUG_DISPLAY is on in production.', remediation: "Set define('WP_DEBUG_DISPLAY', false); and log errors to a file outside the web root instead.", references: [REF.debug] }));
  else C.push(pass('php-errors', 'disclosure', 'No PHP errors shown on the home page'));
  const dbErr = /WordPress database error/i.test(html);
  if (dbErr) C.push(issue('db-errors', 'disclosure', 'Database errors are shown on the page', 'medium', { url, evidence: ['"WordPress database error" appears in the page'], description: 'A database error message is printed into the page.', why: 'It can reveal table names and query details.', remediation: 'Fix the failing query and turn off error display in production.', references: [REF.debug] }));
  const path = html.match(/(?:\/home\/[a-z0-9_.-]+\/(?:public_html|www|htdocs)|\/var\/www\/[a-z0-9_.\/-]{1,60}|[A-Z]:\\\\(?:inetpub|xampp|wamp)[^"'<\s]{0,60})/i);
  if (path) C.push(warn('path-disclosure', 'disclosure', 'Server file path visible in the page', 'low', { url, evidence: [path[0].slice(0, 80)], description: 'The page contains a full file system path.', why: 'It tells attackers the account name and directory layout.', remediation: 'Find the plugin or error message that prints it and turn that output off.' }));
  else C.push(pass('path-disclosure', 'disclosure', 'No server file paths in the home page'));
  const dev = [...new Set([...html.matchAll(/https?:\/\/((?:localhost|127\.0\.0\.1|[a-z0-9-]+\.(?:local|test|localhost)|(?:staging|stage|dev|test)[.-][a-z0-9.-]+))(?:[:/][^"'\s<>]*)?/gi)].map(m => m[1].toLowerCase()))];
  if (dev.length) C.push(warn('dev-hosts', 'disclosure', 'Links to development or staging hosts', 'low', { url, evidence: dev.slice(0, 5), confidence: 'possible', description: 'The page links to local or staging addresses.', why: 'Staging copies are often less protected and may expose the same data.', remediation: 'Replace the URLs with the live domain, and protect staging sites with a password.' }));

  const secrets = [];
  for (const [re, label, sev] of [
    [/sk_live_[0-9a-zA-Z]{20,}/g, 'Stripe secret key', 'critical'],
    [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, 'Private key block', 'critical'],
    [/\bAKIA[0-9A-Z]{16}\b/g, 'AWS access key ID', 'high'],
    [/\bxox[baprs]-[0-9A-Za-z-]{10,}/g, 'Slack token', 'high'],
    [/\bgh[pousr]_[0-9A-Za-z]{36}\b/g, 'GitHub token', 'high']
  ]) for (const m of html.matchAll(re)) { secrets.push({ label, sev, v: m[0] }); if (secrets.length > 5) break; }
  if (secrets.length) {
    const worst = secrets.some(s => s.sev === 'critical') ? 'critical' : 'high';
    C.push(warn('secrets', 'javascript', 'Possible credentials in the page source', worst, { url, confidence: 'possible', evidence: secrets.map(s => `${s.label}: ${mask(s.v, 6, 2)}`), description: 'Strings that look like secret keys appear in the home page\u2019s HTML.', why: 'Anyone can read page source. A real secret key there can be used to act on that account.', remediation: 'Revoke and replace the key with the provider immediately, then move it to server-side code.' }));
  } else C.push(pass('secrets', 'javascript', 'No secret-key patterns in the home page'));

  const googleKeys = [...new Set([...html.matchAll(/\bAIza[0-9A-Za-z_-]{35}\b/g)].map(m => m[0]))];
  if (googleKeys.length) C.push(info('google-key', 'javascript', 'Google API key in the page', { url, evidence: googleKeys.slice(0, 3).map(k => mask(k, 6, 2)), description: 'Google browser keys (Maps, Fonts and similar) are meant to be public.', why: 'An unrestricted key can be used by others against your quota.', remediation: 'In Google Cloud, restrict the key to your domain (HTTP referrers) and to the APIs it needs.' }));

  /* third-party scripts and SRI */
  const host = new URL(url).hostname;
  const ext = [];
  for (const m of html.matchAll(/<script\b([^>]*)\bsrc=["']((?:https?:)?\/\/[^"']+)["']([^>]*)>/gi)) {
    let sh; try { sh = new URL(m[2], url).hostname; } catch { continue; }
    if (sameSite(sh, host) || sh.endsWith('.' + host.replace(/^www\./, ''))) continue;
    ext.push({ host: sh, sri: /\bintegrity=/i.test(m[1] + m[3]) });
  }
  const hosts = [...new Set(ext.map(e => e.host))];
  if (hosts.length) {
    const noSri = [...new Set(ext.filter(e => !e.sri).map(e => e.host))];
    C.push(info('third-party-js', 'javascript', `${hosts.length} external script provider${hosts.length > 1 ? 's' : ''}`, { url, evidence: hosts.slice(0, 12), description: `The home page loads scripts from other domains${noSri.length ? `; ${noSri.length} of them without Subresource Integrity` : ''}.`, why: 'Each provider can run code on your pages. Integrity hashes only suit files that never change (versioned library URLs), not analytics or tag scripts.', remediation: 'Remove providers you no longer use; add integrity attributes to fixed-version library files.', references: [REF.sri] }));
  } else C.push(pass('third-party-js', 'javascript', 'No scripts from other domains on the home page'));
  return C;
}

export function libraryChecks(libs, url) {
  const C = [];
  if (!libs.length) return [na('js-libs', 'javascript', 'Front-end library versions', { description: 'No versioned jQuery, jQuery UI, Bootstrap, Lodash or Moment.js file was found on the home page.' })];
  for (const { name, version, lib } of libs) {
    const vuln = vcmp(version, lib.below) < 0 || (lib.alsoBelow && vcmp(version, lib.alsoBelow[0]) >= 0 && vcmp(version, lib.alsoBelow[1]) < 0);
    const id = 'js-' + name.toLowerCase().replace(/[^a-z]/g, '');
    if (vuln) C.push(warn(id, 'javascript', `${name} ${version} has known vulnerabilities`, lib.sev, { url, confidence: 'possible', evidence: [`${name} ${version} referenced on the home page (version read from the file name or its ?ver= parameter)`], component: name, description: `Versions before ${lib.below} have published flaws: ${lib.note}.`, why: 'Whether it is exploitable depends on how the site passes data to the library, so treat this as an upgrade to plan.', remediation: `Update ${name} (usually by updating WordPress core or the theme/plugin that bundles it).`, fixedVersion: lib.below, references: lib.cve.map(c => ({ t: c, u: `https://www.cve.org/CVERecord?id=${c}` })) }));
    else C.push(info(id, 'javascript', `${name} ${version}: no known vulnerability in this scanner\u2019s list`, { confidence: 'possible', evidence: [`${name} ${version} referenced on the home page`], description: `The scanner checks ${name} against a short list of well-known flaws (fixed in ${lib.below}). This is not a full vulnerability audit of the library.` }));
  }
  return C;
}

/* Source maps of this site's own scripts (theme and plugin files): two ranged requests at most.
   A map is reported only when the response is a real source map (JSON with "version":3 and "sources"). */
async function sourceMapCheck(ctx, html, pageUrl) {
  const host = new URL(pageUrl).hostname;
  const scripts = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+\.js)(?:\?[^"']*)?["']/gi)) {
    let u; try { u = new URL(m[1], pageUrl); } catch { continue; }
    if (u.hostname !== host || !/\/wp-content\/(?:themes|plugins)\//.test(u.pathname)) continue;
    if (!scripts.includes(u.origin + u.pathname)) scripts.push(u.origin + u.pathname);
    if (scripts.length >= 2) break;
  }
  if (!scripts.length) return na('source-maps', 'javascript', 'Source maps', { description: 'No theme or plugin script on this site was found on the home page.' });
  const found = [], refused = [];
  for (const sUrl of scripts) {
    try {
      const r = await safeFetch(ctx, sUrl + '.map', { follow: 0, maxBytes: 2048, headers: { range: 'bytes=0-2047' }, accept: 'application/json,*/*', timeout: 6000 });
      if ((r.status === 200 || r.status === 206) && /^\s*\{[\s\S]*"version"\s*:\s*3[\s\S]*"(?:sources|mappings)"/.test(r.text)) found.push(sUrl + '.map');
      else if (refusal(r)) refused.push(sUrl);
    } catch { refused.push(sUrl); }
  }
  if (found.length) return info('source-maps', 'javascript', 'Source maps are public', { url: found[0], confidence: 'confirmed', evidence: found.map(f => f.replace(/^https?:\/\/[^/]+/, '')), description: 'Source maps show the original, unminified code of these scripts. For theme and plugin code that is usually public anyway; it matters only if the maps include private code or comments.', remediation: 'Optional: do not deploy .map files to production, or block them at the server.' });
  if (refused.length === scripts.length) return notVerified('source-maps', 'javascript', 'Source maps: not verified', { description: 'The requests were refused or failed.' });
  return pass('source-maps', 'javascript', 'No public source maps for the checked scripts', { evidence: scripts.map(x => x.replace(/^https?:\/\/[^/]+/, '') + '.map') });
}

/* ---------- step runner ---------- */
export async function discover(ctx, target) {
  const checks = [];
  let home = null, https = true, tlsError = null;
  try {
    home = await safeFetch(ctx, `https://${target.hostname}${target.pathname || '/'}`, { follow: 5, maxBytes: MAX_HTML, headers: { origin: 'https://scanner-test.invalid' } });
  } catch (e) {
    if (!(e instanceof ScanError) || !['tls', 'fetch_failed', 'timeout'].includes(e.code)) throw e;
    tlsError = e; https = false;
  }
  if (!home || home.status === 525 || home.status === 526) {
    https = false;
    home = await safeFetch(ctx, `http://${target.hostname}${target.pathname || '/'}`, { follow: 5, maxBytes: MAX_HTML });
  }
  const final = new URL(home.url);
  if (final.protocol === 'http:') https = false;
  const blocked = refusal(home);
  if (blocked && blocked.kind !== 'server_error') throw new ScanError('target_blocked', `${blocked.text} The site did not let the scanner see its home page, so no reliable result is possible. Nothing was checked.`);
  if (home.status === 401 || home.status === 403) throw new ScanError('target_blocked', `${final.origin} refused the scanner (HTTP ${home.status}). Its firewall or server blocks automated requests, so no reliable result is possible.`);
  if (home.status >= 400) throw new ScanError('http_error', `${final.origin} answered with HTTP ${home.status}, so its home page could not be checked.`);

  /* HTTPS */
  if (https) checks.push(pass('https', 'https', 'Served over HTTPS with a trusted certificate', { url: final.toString(), description: 'The scanner\u2019s HTTPS connection accepted the certificate, so it is trusted and within its validity dates today.' }));
  else checks.push(issue('https', 'https', tlsError ? 'HTTPS does not work' : 'Site is not served over HTTPS', 'high', { url: final.toString(), evidence: tlsError ? [tlsError.message] : ['Final address uses http://'], description: 'Visitors reach the site over plain HTTP.', why: 'Passwords, cookies and form data travel unencrypted and can be read or changed on the network.', remediation: 'Install a certificate (most hosts offer free Let\u2019s Encrypt certificates), then redirect HTTP to HTTPS and update the WordPress Address and Site Address.', references: [REF.hardening] }));
  checks.push(notVerified('tls-details', 'https', 'Certificate expiry date and TLS versions', { description: 'This scan can tell that the certificate is trusted, but cannot read its expiry date or test which TLS versions the server accepts.', remediation: 'Use the Hosting Toolkit\u2019s SSL / TLS Checker for the full certificate and protocol report.' }));
  if (https) {
    try {
      const plain = await safeFetch(ctx, `http://${final.host}${final.pathname}`, { follow: 0, maxBytes: 1024 });
      const loc = plain.hops[0] && plain.hops[0].location;
      if (loc && loc.startsWith('https://')) checks.push(pass('http-redirect', 'https', 'HTTP redirects to HTTPS', { evidence: [`${plain.hops[0].status} \u2192 ${loc}`] }));
      else checks.push(warn('http-redirect', 'https', 'HTTP does not redirect to HTTPS', 'medium', { url: `http://${final.host}/`, evidence: [loc ? `Redirects to ${loc}` : `HTTP ${plain.status}, no redirect`], description: 'The plain-HTTP address serves the site instead of redirecting.', why: 'Visitors who type the address or follow old links stay on unencrypted HTTP.', remediation: 'Add a permanent (301) redirect from http:// to https:// at the server or CDN.' }));
    } catch (e) { checks.push(notVerified('http-redirect', 'https', 'HTTP to HTTPS redirect', { description: e.message })); }
  }

  const html = home.text.length > MAX_HTML ? home.text.slice(0, MAX_HTML) : home.text;
  const a = analyseHome(html, home.headers, home.url);
  checks.push(...headerChecks(home, html, https));
  checks.push(...libraryChecks(a.libs, home.url));
  checks.push(await sourceMapCheck(ctx, html, home.url));

  /* WordPress-only follow-ups: feed (version) and REST index (namespaces) */
  let namespaces = [], restPublic = false;
  const posts = [];
  if (a.wp) {
    /* the RSS feed's generator tag is a second, independent source of the core version */
    /* /feed/ needs pretty permalinks; ?feed=rss2 is the same feed without them, so it is only tried when /feed/
       gives no RSS. The feed's newest posts also give the pages step a real single-post address. */
    try {
      let feed = await safeFetch(ctx, a.base + 'feed/', { follow: 2, sameSite: true, maxBytes: 32 * 1024, accept: 'application/rss+xml,application/xml,text/xml' });
      if (!/<rss[\s>]|<feed[\s>]/i.test(feed.text.slice(0, 2048))) feed = await safeFetch(ctx, a.base + '?feed=rss2', { follow: 2, sameSite: true, maxBytes: 32 * 1024, accept: 'application/rss+xml,application/xml,text/xml' });
      for (const m of feed.text.matchAll(/<item>[\s\S]{0,4000}?<link>\s*([^<\s]{1,300})\s*<\/link>/g)) {
        try { const x = new URL(m[1].replace(/&amp;/g, '&')); if (sameSite(x.hostname, final.hostname) || x.hostname === final.hostname) posts.push(x.pathname + x.search); } catch { /* ignore */ }
        if (posts.length >= 2) break;
      }
      const g = feed.text.match(/<generator>https?:\/\/wordpress\.org\/\?v=([\d.]+)<\/generator>/i);
      if (g) {
        if (a.version === g[1] && a.versionSource === 'generator meta tag') { a.versionConfidence = 'confirmed'; a.versionSource = 'generator meta tag and RSS feed'; }
        else if (!a.version || a.versionConfidence === 'possible') { a.version = g[1]; a.versionSource = 'RSS feed generator tag'; a.versionConfidence = 'high'; }
        else if (a.version !== g[1]) { a.versionSource = `generator meta tag says ${a.version}, RSS feed says ${g[1]}`; a.version = null; a.versionConfidence = 'unknown'; }
      }
    } catch { /* optional */ }
    if (a.restRoot && sameSite(new URL(a.restRoot).hostname, final.hostname)) {
      try {
        let r = await safeFetch(ctx, a.restRoot, { follow: 2, sameSite: true, maxBytes: 1536 * 1024, accept: 'application/json' });
        let m = r.status === 200 && r.text.match(/"namespaces"\s*:\s*\[([^\]]{0,8000})\]/);
        /* /wp-json/ needs pretty permalinks and is sometimes blocked by path; ?rest_route=/ reaches the same index.
           Tried only when /wp-json/ answered with neither the index nor a WordPress refusal. */
        if (!m && !a.restRoot.includes('rest_route=') && !/"code"\s*:\s*"/.test(r.text.slice(0, 4096))) {
          const alt = a.base + '?rest_route=/';
          const r2 = await safeFetch(ctx, alt, { follow: 2, sameSite: true, maxBytes: 1536 * 1024, accept: 'application/json' });
          const m2 = r2.status === 200 && r2.text.match(/"namespaces"\s*:\s*\[([^\]]{0,8000})\]/);
          if (m2) { r = r2; m = m2; a.restRoot = alt; }
        }
        if (m) {
          restPublic = true;
          namespaces = [...m[1].matchAll(/"([^"]{1,80})"/g)].map(x => x[1].replace(/\\\//g, '/'));
          checks.push(info('rest-index', 'rest', 'REST API index is public', { url: a.restRoot, evidence: [`${namespaces.length} namespaces: ${namespaces.slice(0, 12).join(', ')}${namespaces.length > 12 ? '\u2026' : ''}`], description: 'The REST API answers and lists the route groups plugins have registered. This is normal WordPress behaviour.', why: 'It is not a vulnerability by itself, but it reveals some installed plugins.', remediation: 'No action needed. Plugins that restrict the REST API can hide it from logged-out visitors if you prefer.' }));
          if (/"multisite"\s*:\s*true|wp\/v2\/sites/.test(r.text)) a.multisite = true;
        } else if (/"code"\s*:\s*"[a-z_]*(?:rest|forbidden|disabled|cannot|not_logged_in)[a-z_]*"/.test(r.text) || r.status === 404) checks.push(pass('rest-index', 'rest', 'REST API index is not publicly listed', { evidence: [`HTTP ${r.status}${r.status !== 404 ? ' with a WordPress error' : ''}`] }));
        else checks.push(notVerified('rest-index', 'rest', 'REST API index: not verified', { evidence: [`HTTP ${r.status}`], description: 'The answer was neither the API index nor a WordPress refusal (possibly a firewall).' }));
      } catch (e) { checks.push(notVerified('rest-index', 'rest', 'REST API index', { description: e.message })); }
    }
    if (a.version) checks.push(info('wp-version-disclosed', 'wordpress', 'WordPress version is publicly visible', { confidence: a.versionConfidence, url: home.url, evidence: [`${a.version} (from the ${a.versionSource})`], description: 'Anyone can see which WordPress version runs here.', why: 'It does not create a weakness by itself, but it saves an attacker one step when the version is out of date.', remediation: 'Keep WordPress updated; hiding the version is optional.', references: [REF.updates] }));
  }

  const components = a.wp ? componentList(a, namespaces) : [];
  return {
    target: { input: target.toString(), host: final.hostname, finalUrl: home.url, https, base: a.base, restRoot: a.restRoot,
      redirects: home.hops.map(h => `${h.status} ${h.url} \u2192 ${h.location}`) },
    wordpress: { detected: a.wp, confidence: a.wpConfidence, signals: a.signals, version: a.version, versionSource: a.versionSource,
      versionConfidence: a.wp ? (a.versionConfidence || 'unknown') : null, multisite: a.multisite },
    components, checks,
    /* hand-off to the pages step: links the site itself publishes (never guessed addresses) */
    crawl: a.wp ? { links: pageLinks(html.replace(/\\\//g, '/'), home.url), posts, restPublic, namespaces: namespaces.filter(n => NAMESPACES[n]) } : null
  };
}
