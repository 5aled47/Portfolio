#!/usr/bin/env node
/* Hosting Toolkit generator. Builds every page under /tools/ from tools-src/.
 *   node scripts/build-tools.mjs            (or: npm run tools)
 *
 * Inputs
 *   tools-src/sections.json        the sections, in order, and the tool ids in each
 *   tools-src/tools/<id>.json      a tool's metadata (title, short, lead, runs, keywords, scripts; old privacy/docs fields are ignored)
 *   tools-src/tools/<id>.html      the tool's body: its form and the #out container (no explanatory text)
 *   assets/tools/<id>.js           the tool's script (loaded after assets/tools/core.js) if it exists
 * Outputs (the whole tools/ folder is deleted and rewritten on every run)
 *   tools/index.html               the dashboard
 *   tools/<section>/index.html     one page per section
 *   tools/<id>/index.html          one page per tool (guides: tools/guides/<id>/index.html)
 *   the <!-- tools:start --> ... <!-- tools:end --> block in llms.txt (the sitemap is built by scripts/build-sitemap.mjs)
 * No dependencies. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { figure as bolt } from '../mascot-src/placements.mjs';

const ROOT = path.resolve(process.argv.includes('--root') ? process.argv[process.argv.indexOf('--root') + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const SRC = path.join(ROOT, 'tools-src');
const OUT = path.join(ROOT, 'tools');
const SITE = 'https://khaledbarbar.me';
const TODAY = new Date().toISOString().slice(0, 10);

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/* Sevalla serves assets with a 30-day cache, so every toolkit asset URL carries ?v=<content hash>:
   a changed file gets a new URL and visitors fetch it at once. */
const ver = u => { const f = path.join(ROOT, u.split('?')[0]); return fs.existsSync(f) ? `${u}?v=${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10)}` : u; };
const versioned = html => html.replace(/(href|src)="(\/assets\/(?:tools|blog)\/[^"?]+\.(?:css|js)|\/assets\/sitenav\.css)"/g, (m, a, u) => `${a}="${ver(u)}"`);
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, versioned(s).replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n')); };
const errors = [], warnings = [];

const sections = JSON.parse(fs.readFileSync(path.join(SRC, 'sections.json'), 'utf8'));
const tools = [];
for (const sec of sections) {
  sec.items = [];
  for (const id of sec.tools) {
    const jf = path.join(SRC, 'tools', `${id}.json`), hf = path.join(SRC, 'tools', `${id}.html`);
    if (!fs.existsSync(jf) || !fs.existsSync(hf)) { warnings.push(`tool "${id}" skipped: ${!fs.existsSync(jf) ? id + '.json' : id + '.html'} is missing`); continue; }
    let t;
    try { t = JSON.parse(fs.readFileSync(jf, 'utf8')); } catch (e) { errors.push(`${id}.json: ${e.message}`); continue; }
    t.id = id; t.section = sec;
    for (const k of ['title', 'short', 'lead']) if (!t[k]) errors.push(`${id}.json: missing "${k}"`);
    t.docs = t.docs || []; t.runs = t.runs || 'browser';
    t.url = sec.id === 'guides' ? `/tools/guides/${id}/` : `/tools/${id}/`;
    t.body = fs.readFileSync(hf, 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim();
    if (/<h1[\s>]/i.test(t.body)) errors.push(`${id}.html: must not contain an <h1>`);
    t.scripts = t.scripts || [];
    if (fs.existsSync(path.join(ROOT, 'assets', 'tools', `${id}.js`))) t.scripts.push(`/assets/tools/${id}.js`);
    t.css = fs.existsSync(path.join(ROOT, 'assets', 'tools', `${id}.css`)) ? `/assets/tools/${id}.css` : '';
    sec.items.push(t); tools.push(t);
  }
}
const ids = new Set(tools.map(t => t.id));
if (ids.size !== tools.length) errors.push('duplicate tool id');
if (errors.length) { console.error('Toolkit build stopped:\n - ' + errors.join('\n - ')); process.exit(1); }

/* ---------------- shared pieces ---------------- */
/* Search results show about 60 characters of a title and 155 of a description. fitTitle drops the middle part of
   "Name · Kind · Khaled Barbar" when the whole would be longer than 65; pickDesc chooses the first text that fits
   110–160 characters, else the one closest to that range. scripts/check-site.mjs warns outside these ranges. */
const fitTitle = (...parts) => { const full = parts.join(' · '); return full.length <= 65 || parts.length < 3 ? full : [parts[0], parts.at(-1)].join(' · '); };
const pickDesc = (...texts) => {
  const c = texts.filter(Boolean).map(t => String(t).trim());
  const dist = t => t.length < 110 ? 110 - t.length : t.length > 160 ? t.length - 160 : 0;
  return c.slice().sort((a, b) => dist(a) - dist(b))[0] || '';
};
const NEWTAB = '<span class="sr-only"> (opens in a new tab)</span>';
/* One Bolt illustration per section landing page (mascot-src/placements.mjs); none on individual tools. */
const SECTION_BOLT = { dns: 'tools-dns', email: 'tools-email', security: 'tools-ssl', ip: 'tools-ip', wordpress: 'tools-wordpress', server: 'tools-server', guides: 'tools-guides', utilities: 'tools-utilities', misc: 'tools-misc' };
/* Content-Security-Policy (meta). Tool pages call public HTTPS APIs (DNS-over-HTTPS, every registry's RDAP
   server, crt.sh, a domain's MTA-STS host), so their connect-src allows https:. Scripts stay 'self'. */
const CSP_BASE = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://mute-haze-4263.khaled-barbar-8f7.workers.dev; form-action 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests";
const CSP_TOOL = CSP_BASE.replace(/connect-src [^;]+/, "connect-src 'self' https:");   // https: covers the assistant API too
const head = ({ title, desc, url, og = '/assets/og/tools.jpg', ld, robots, css, csp, mascot }) => `<!doctype html>
<!-- Generated by scripts/build-tools.mjs from tools-src/. Do not edit: changes are overwritten. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp || CSP_BASE}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${robots ? `<meta name="robots" content="${robots}">\n` : ''}<link rel="canonical" href="${SITE}${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Khaled Barbar">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:image" content="${SITE}${og}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Share card: Khaled Barbar's Hosting Toolkit.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}${og}">

<!-- ===== Analytics: drop your snippet here (same snippet as every other page). ===== -->

${ld.map(o => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n</script>`).join('\n')}
<link rel="preload" href="/assets/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
<link rel="stylesheet" href="/assets/blog/blog.css">
<link rel="stylesheet" href="/assets/tools/tools.css">
${css ? `<link rel="stylesheet" href="${css}">\n` : ''}${mascot ? '<link rel="stylesheet" href="/assets/mascot.css">\n' : ''}<link rel="stylesheet" href="/assets/sitenav.css">
<link rel="stylesheet" href="/assets/assistant/assistant.css">
</head>`;

const topbar = dashboard => `<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <a class="home" href="/"><span class="ar" aria-hidden="true">&#8592;</span> Khaled Barbar</a>
</header>
<nav class="sitenav" aria-label="Site">
  <a href="/#about">About</a>
  <a href="/blog/">Blog</a>
  ${dashboard ? '<span aria-current="page"><span class="led" aria-hidden="true"></span>Tools</span>' : '<a href="/tools/" aria-current="true"><span class="led" aria-hidden="true"></span>Tools</a>'}
  <a href="/contact.html">Contact</a>
</nav>`;

const tkNav = current => `<nav class="tk-nav" aria-label="Toolkit sections"><ul>
  <li>${current === 'dashboard' ? '<span aria-current="page">Dashboard</span>' : '<a href="/tools/">Dashboard</a>'}</li>
${sections.filter(s => s.items.length).map(s => `  <li>${current === s.id + ':page' ? `<span aria-current="page">${esc(s.name)}</span>` : `<a href="/tools/${s.id}/"${current === s.id ? ' aria-current="true"' : ''}>${esc(s.name)}</a>`}</li>`).join('\n')}
</ul></nav>`;

const foot = `<footer class="bfoot">
  <p>Missing a tool, or found something wrong in a result? <a href="/contact.html">Tell me about it.</a></p>
  <p class="bfoot__small"><a href="/tools/">Hosting Toolkit</a><span aria-hidden="true">&middot;</span><a href="/blog/">Blog</a><span aria-hidden="true">&middot;</span><a href="/">Portfolio</a><span aria-hidden="true">&middot;</span>Khaled Barbar</p>
</footer>`;

const card = t => `<li class="tk-card" data-q="${esc((t.title + ' ' + t.short + ' ' + (t.keywords || []).join(' ') + ' ' + t.section.name).toLowerCase())}">
  <h3><a href="${t.url}">${esc(t.title)}</a></h3>
  <p>${esc(t.short)}</p>
</li>`;

/* tools shown in the "Featured" row at the top of the dashboard (they also stay in their own section) */
const FEATURED = [
  { id: 'wp-security-check', cta: 'Scan a WordPress site', line: 'Plugins, themes and core matched against known vulnerabilities, exposed backups and logs, login and XML-RPC exposure, headers and DNS, with a score, a coverage figure and a fix for each finding.' },
  { id: 'ssl-checker', cta: 'Check a certificate', line: 'A live test of the certificate a site serves: trust on each platform, hostname, missing intermediates, expiry, TLS versions and client compatibility, with the likely cause and fix for each problem.' },
  { id: 'linkedin-course-link', cta: 'Get a free course link', line: 'Paste the address of any LinkedIn Learning course and get the shared-course link that LinkedIn opens free for 24 hours, with the course ID found for you.' },
  { id: 'my-ip', cta: 'Diagnose an IP', line: 'Your own address instantly, then the network and provider, registered owner and abuse contact, reverse DNS, approximate location, hosting or CDN classification, and Tor and blocklist status for any IPv4 or IPv6 address.' }
];
const featCard = (t, f) => `<li class="tk-fcard">
  <p class="tk-fcard__e">${esc(t.section.name)}</p>
  <h3><a href="${t.url}">${esc(t.title)}</a></h3>
  <p>${esc(f.line)}</p>
  <span class="tk-fcard__go" aria-hidden="true">${esc(f.cta)} →</span>
</li>`;

const PERSON = { '@type': 'Person', '@id': `${SITE}/#person`, name: 'Khaled Barbar', url: `${SITE}/` };
const crumbsLd = list => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], item: SITE + c[1] })) });
const crumbs = list => `<nav class="crumbs" aria-label="Breadcrumb"><ol>${list.map((c, i) => i === list.length - 1 ? `<li><span aria-current="page">${esc(c[0])}</span></li>` : `<li><a href="${c[1]}">${esc(c[0])}</a></li>`).join('')}</ol></nav>`;

/* ---------------- write ---------------- */
fs.rmSync(OUT, { recursive: true, force: true });
const live = sections.filter(s => s.items.length);

/* dashboard */
{
  const desc = `${tools.length} free hosting troubleshooting tools by Khaled Barbar: DNS lookup, SPF, DKIM and DMARC checks, a live SSL checker, WordPress security and guides.`;
  const html = `${head({ title: 'Hosting Toolkit: free DNS, email & SSL tools · Khaled Barbar', desc, url: '/tools/', mascot: true, ld: [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', '@id': `${SITE}/tools/#page`, url: `${SITE}/tools/`, name: 'Hosting Toolkit', description: desc, inLanguage: 'en',
    author: PERSON, isPartOf: { '@id': `${SITE}/#website` },
    hasPart: tools.map(t => ({ '@type': 'WebApplication', name: t.title, url: SITE + t.url }))
  }] })}
<body class="tools tools--dash">
${topbar(true)}

<main id="main" class="wrap">
  <header class="thead thead--bolt">
    <div class="thead__t">
    <p class="eyebrow">Hosting Toolkit</p>
    <h1>Hosting tools for everyday troubleshooting.</h1>
    <p class="lead">Free tools for the things that tend to break first: DNS, email authentication, certificates, WordPress and server settings.</p>
    </div>
    ${bolt('tools-dashboard')}
  </header>
  ${tkNav('dashboard')}
  <form class="tk-filter" id="tk-find" role="search" action="/tools/" method="get">
    <label class="search__label" for="tk-q">Find a tool</label>
    <div class="combo">
      <svg class="combo__icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5 21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <input id="tk-q" name="q" type="text" inputmode="search" enterkeyhint="go" autocomplete="off" spellcheck="false" placeholder="DNS, SPF, cron, WordPress, certificate..." aria-describedby="tk-count tk-hint">
      <button class="combo__clear" type="button" id="tk-clear" hidden>Clear</button>
      <button class="combo__go" type="submit">Open</button>
    </div>
    <p class="search__hint" id="tk-count" role="status" aria-live="polite">${tools.length} tools in ${live.length} sections.</p>
    <p class="search__hint" id="tk-hint">The list filters as you type. Press Enter to open the best match.</p>
  </form>
  <section class="tk-feat" id="featured" aria-labelledby="h-feat">
    <div class="tk-sec__h"><h2 id="h-feat">Featured</h2><p>Live checks that go further than a lookup.</p></div>
    <ul class="tk-fgrid">
${FEATURED.map(f => { const t = tools.find(x => x.id === f.id); if (!t) { errors.push(`featured tool ${f.id} does not exist`); return ''; } return featCard(t, f); }).join('\n')}
    </ul>
  </section>
${live.map(s => `  <section class="tk-sec" id="${s.id}" aria-labelledby="h-${s.id}">
    <div class="tk-sec__h"><h2 id="h-${s.id}"><a href="/tools/${s.id}/">${esc(s.name)}</a></h2><p>${esc(s.short)}</p></div>
    <ul class="tk-grid">
${s.items.map(card).join('\n')}
    </ul>
  </section>`).join('\n')}
  <p class="tk-none" id="tk-none" hidden>No tool matches that. Try a broader word, or <a href="/contact.html">suggest the tool you need</a>.</p>
</main>
${foot}
<script src="/assets/tools/dashboard.js" defer></script>
<script src="/assets/assistant/assistant.js" defer></script>
</body>
</html>
`;
  write(path.join(OUT, 'index.html'), html);
}

/* section pages */
for (const s of live) {
  const url = `/tools/${s.id}/`, desc = pickDesc(`${s.short} Free tools by Khaled Barbar.`, s.lead, s.short);
  const html = `${head({ title: fitTitle(`${s.name} tools`, 'Hosting Toolkit', 'Khaled Barbar'), desc, url, mascot: true, ld: [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', url: SITE + url, name: `${s.name} tools`, description: desc, inLanguage: 'en', author: PERSON,
    isPartOf: { '@id': `${SITE}/tools/#page` }, hasPart: s.items.map(t => ({ '@type': 'WebApplication', name: t.title, url: SITE + t.url }))
  }, crumbsLd([['Tools', '/tools/'], [s.name, url]])] })}
<body class="tools">
${topbar(false)}

<main id="main" class="wrap">
  ${crumbs([['Tools', '/tools/'], [s.name, url]])}
  <header class="thead thead--bolt">
    <div class="thead__t">
    <p class="eyebrow">Hosting Toolkit</p>
    <h1>${esc(s.name)}</h1>
    <p class="lead">${esc(s.lead || s.short)}</p>
    </div>
    ${bolt(SECTION_BOLT[s.id])}
  </header>
  ${tkNav(s.id + ':page')}
  <section class="tk-sec" aria-labelledby="h-list">
    <h2 class="sr-only" id="h-list">${esc(s.name)} tools</h2>
    <ul class="tk-grid">
${s.items.map(card).join('\n')}
    </ul>
  </section>
</main>
${foot}
<script src="/assets/assistant/assistant.js" defer></script>
</body>
</html>
`;
  write(path.join(ROOT, url, 'index.html'), html);
}

/* tool pages */
for (const t of tools) {
  const s = t.section;
  const title = fitTitle(t.title, s.id === 'guides' ? 'Troubleshooting guide' : 'Free tool', 'Khaled Barbar');
  const desc = t.description || pickDesc(t.short, t.lead);
  const related = (t.related || s.items.filter(x => x !== t).map(x => x.id)).map(id => tools.find(x => x.id === id)).filter(Boolean).slice(0, 3);
  const ld = s.id === 'guides'
    ? { '@context': 'https://schema.org', '@type': 'HowTo', name: t.title, description: desc, url: SITE + t.url, inLanguage: 'en', author: PERSON, isPartOf: { '@id': `${SITE}/tools/#page` } }
    : { '@context': 'https://schema.org', '@type': 'WebApplication', name: t.title, description: desc, url: SITE + t.url, applicationCategory: 'DeveloperApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, inLanguage: 'en', author: PERSON, isPartOf: { '@id': `${SITE}/tools/#page` } };
  const html = `${head({ title, desc, url: t.url, css: t.css, csp: CSP_TOOL, ld: [ld, crumbsLd([['Tools', '/tools/'], [s.name, `/tools/${s.id}/`], [t.title, t.url]])] })}
<body class="tools tool tool--${t.id}${t.reserve ? ' tool--reserve' : ''}">
${topbar(false)}

<main id="main" class="wrap">
  ${crumbs([['Tools', '/tools/'], [s.name, `/tools/${s.id}/`], [t.title, t.url]])}
  <header class="thead">
    <p class="eyebrow"><a href="/tools/${s.id}/">${esc(s.name)}</a></p>
    <h1>${esc(t.title)}</h1>
    <p class="lead">${t.lead}</p>
  </header>
  ${tkNav(s.id)}
  <noscript><p class="note">This tool needs JavaScript.</p></noscript>
  <div class="tool__body">
${t.body}
  </div>
${related.length ? `  <section class="related-tools" aria-labelledby="rel-h">
    <h2 id="rel-h">Related tools</h2>
    <ul class="tk-grid">
${related.map(card).join('\n')}
    </ul>
  </section>` : ''}
</main>
${foot}
<script src="/assets/tools/core.js" defer></script>
${t.scripts.map(src => `<script src="${src}" defer></script>`).join('\n')}
<script src="/assets/assistant/assistant.js" defer></script>
</body>
</html>
`;
  write(path.join(ROOT, t.url, 'index.html'), html);
}

/* moved tools: a small page at the old address sends visitors on (static hosting has no server redirects).
   Not in the sitemap; noindex, with a canonical pointing at the new page. */
const MOVED = { 'certificate-search': 'ssl-checker' };
for (const [from, to] of Object.entries(MOVED)) {
  const t = tools.find(x => x.id === to);
  if (!t) { errors.push(`moved: ${from} -> ${to}, but ${to} does not exist`); continue; }
  write(path.join(ROOT, 'tools', from, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'">
<meta name="robots" content="noindex, follow">
<meta http-equiv="refresh" content="0; url=${t.url}">
<title>${esc(t.title)} · Khaled Barbar</title>
<link rel="canonical" href="${SITE}${t.url}">
</head>
<body>
<p>This tool has moved to the <a href="${t.url}">${esc(t.title)}</a>.</p>
</body>
</html>
`);
}

/* ---------------- sitemap and llms.txt ---------------- */
const splice = (file, start, end, block) => {
  const f = path.join(ROOT, file), s = fs.readFileSync(f, 'utf8');
  const a = s.indexOf(start), b = s.indexOf(end);
  if (a < 0 || b < a) { errors.push(`${file}: markers ${start} / ${end} not found`); return; }
  const next = s.slice(0, a + start.length) + block + s.slice(b);
  if (next !== s) fs.writeFileSync(f, next);
};
const lastmod = TODAY;
splice('llms.txt', '<!-- tools:start -->', '<!-- tools:end -->', `\n## Hosting Toolkit\n\n- Dashboard: ${SITE}/tools/ (free hosting troubleshooting tools)\n` +
  live.map(s => `- [${s.name}](${SITE}/tools/${s.id}/): ` + s.items.map(t => `[${t.title}](${SITE}${t.url})`).join(', ')).join('\n') + '\n');
if (errors.length) { console.error('Toolkit build stopped:\n - ' + errors.join('\n - ')); process.exit(1); }

console.log(`Toolkit built: ${tools.length} tool(s) in ${live.length} section(s).`);
for (const s of live) console.log(`  ${s.name}: ${s.items.map(t => t.id).join(', ')}`);
if (warnings.length) console.log('Warnings:\n - ' + warnings.join('\n - '));
void lastmod;
