#!/usr/bin/env node
/* Site checker: SEO, discoverability and wiring, for every public page. No dependencies.
 *
 *   npm run check            report, exit 1 on any error (warnings don't fail)
 *
 * What it checks (errors unless marked "warn"):
 *   pages      <html lang>, one <h1>, <title> and meta description present and unique (length: warn),
 *              canonical = the page's own URL on https://khaledbarbar.me, og:title/description/url/image/type,
 *              twitter:card, og:image file exists, JSON-LD parses and its URLs point at real pages,
 *              CSP meta present, the site assistant (Bolt) script, stylesheet and API origin present
 *   discovery  every indexable page is in sitemap.xml and every sitemap URL is a real indexable page;
 *              noindex pages are not in the sitemap; robots.txt names the sitemap; llms.txt links resolve and
 *              mention every case study, project page, published article and toolkit section
 *   links      internal href/src resolve to a file (and #anchors to an id on that page); external links that
 *              open a new tab have rel="noopener"; images have alt, width and height
 *   freshness  assets/assistant/knowledge.json matches what npm run assistant would build now
 *
 * "Public page" = every .html file except internal folders (the ones _redirects hides), the Search Console
 * verification file and the résumé source. A page is indexable unless it has <meta name="robots" content="noindex…">.
 * Run it before every push (CI runs it too: .github/workflows/check.yml). */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://khaledbarbar.me';
const ASSISTANT_API = 'https://mute-haze-4263.khaled-barbar-8f7.workers.dev';
const SKIP_DIRS = new Set(['.git', 'node_modules', 'blog-src', 'tools-src', 'mascot-src', 'scripts', 'worker',
  'assistant-worker', 'assistant-src', 'resume-source', 'screenshots', '.wrangler']);
const SKIP_FILES = new Set(['google873842c6958424a5.html']);

const errors = [], warns = [];
const err = (f, m) => errors.push(`${f}: ${m}`);
const warn = (f, m) => warns.push(`${f}: ${m}`);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = f => { try { return fs.statSync(path.join(ROOT, f)).isFile(); } catch { return false; } };

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(rel, out); }
    else if (e.name.endsWith('.html') && !SKIP_FILES.has(e.name)) out.push(rel.replace(/^\.\//, ''));
  }
  return out;
}
const urlOf = f => '/' + f.replace(/(^|\/)index\.html$/, '$1');           // file -> path the host serves
const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&middot;/g, '·').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&eacute;/g, 'é').replace(/&nbsp;/g, ' ');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')); return m ? decode(m[2] ?? m[3]) : null; };
const meta = (html, key, val) => {
  for (const t of html.match(/<meta\b[^>]*>/gi) || []) if ((attr(t, key) || '').toLowerCase() === val) return attr(t, 'content');
  return null;
};
const linkRel = (html, rel) => { for (const t of html.match(/<link\b[^>]*>/gi) || []) if ((attr(t, 'rel') || '').toLowerCase() === rel) return attr(t, 'href'); return null; };
const strip = h => decode(h.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/* Resolve a URL path on this site to a file, the way Sevalla serves it. */
function fileFor(p) {
  p = decodeURIComponent(p.split('#')[0].split('?')[0]);
  if (!p || p === '/') return 'index.html';
  const clean = p.replace(/^\//, '');
  if (p.endsWith('/')) return exists(clean + 'index.html') ? clean + 'index.html' : null;
  if (exists(clean)) return clean;
  if (exists(clean + '/index.html')) return clean + '/index.html';
  return null;
}

/* ---------------- collect pages ---------------- */
const files = walk('.').sort();
const pages = files.map(f => {
  const html = read(f);
  const robots = (meta(html, 'name', 'robots') || '').toLowerCase();
  const refresh = /http-equiv=["']refresh/i.test(html);
  return { f, url: urlOf(f), html, noindex: robots.includes('noindex') || refresh, refresh,
    ids: new Set([...html.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)].map(m => m[1])) };
});
const byFile = new Map(pages.map(p => [p.f, p]));
const indexable = pages.filter(p => !p.noindex && p.f !== '404.html');

/* ---------------- per-page SEO ---------------- */
const titles = new Map(), descs = new Map();
for (const p of pages) {
  const { f, html } = p;
  if (p.refresh) continue;                                  // moved-tool stubs: tiny redirect pages
  if (!/<html[^>]*\slang="[a-z]{2}/i.test(html)) err(f, 'missing <html lang>');
  if (!/<meta http-equiv="Content-Security-Policy"/i.test(html)) err(f, 'missing Content-Security-Policy meta');
  // the site assistant is on every page
  if (!html.includes('/assets/assistant/assistant.js')) err(f, 'missing the assistant script (assets/assistant/assistant.js)');
  if (!html.includes('/assets/assistant/assistant.css')) err(f, 'missing the assistant stylesheet');
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const connect = (csp.match(/connect-src ([^;]+)/) || [])[1] || '';
  if (!connect.includes(ASSISTANT_API) && !/\shttps:(\s|$)/.test(' ' + connect + ' ')) err(f, 'CSP connect-src does not allow the assistant API');

  const h1 = (html.match(/<h1\b/gi) || []).length;
  if (h1 !== 1) err(f, `${h1} <h1> elements (want exactly 1)`);
  if (p.noindex) continue;                                  // 404 and noindex pages: no SEO requirements beyond this

  const title = strip((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const desc = meta(html, 'name', 'description');
  if (!title) err(f, 'missing <title>');
  else {
    if (title.length < 20 || title.length > 70) warn(f, `title is ${title.length} characters (aim for 30–65): "${title}"`);
    if (titles.has(title)) err(f, `duplicate title with ${titles.get(title)}`); else titles.set(title, f);
  }
  if (!desc) err(f, 'missing meta description');
  else {
    if (desc.length < 70 || desc.length > 170) warn(f, `description is ${desc.length} characters (aim for 110–160)`);
    if (descs.has(desc)) err(f, `duplicate description with ${descs.get(desc)}`); else descs.set(desc, f);
  }
  const canonical = linkRel(html, 'canonical');
  if (!canonical) err(f, 'missing canonical');
  else if (canonical !== SITE + p.url) err(f, `canonical ${canonical} is not this page (${SITE + p.url})`);
  for (const k of ['og:title', 'og:description', 'og:type', 'og:url', 'og:image']) if (!meta(html, 'property', k)) err(f, `missing ${k}`);
  if (meta(html, 'property', 'og:url') && canonical && meta(html, 'property', 'og:url') !== canonical) err(f, 'og:url differs from canonical');
  const img = meta(html, 'property', 'og:image');
  if (img) {
    if (!img.startsWith(SITE + '/')) err(f, `og:image is not on ${SITE}`);
    else if (!fileFor(img.slice(SITE.length))) err(f, `og:image file missing: ${img}`);
  }
  if (!meta(html, 'name', 'twitter:card')) err(f, 'missing twitter:card');

  // JSON-LD
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (!blocks.length) warn(f, 'no JSON-LD structured data');
  for (const b of blocks) {
    let j; try { j = JSON.parse(b); } catch (e) { err(f, `JSON-LD does not parse: ${e.message}`); continue; }
    const walkLd = o => {
      if (Array.isArray(o)) return o.forEach(walkLd);
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && ['url', 'item', 'mainEntityOfPage', 'image', 'logo'].includes(k) && v.startsWith(SITE) && !fileFor(v.slice(SITE.length))) err(f, `JSON-LD ${k} points at a missing page: ${v}`);
        else walkLd(v);
      }
    };
    walkLd(j);
  }
}

/* ---------------- links, images ---------------- */
for (const p of pages) {
  const { f, html } = p;
  const base = '/' + f.replace(/[^/]*$/, '');
  for (const m of html.matchAll(/<(a|link|script|img|source)\b[^>]*>/gi)) {
    const tag = m[0];
    const ref = attr(tag, m[1].toLowerCase() === 'a' || m[1].toLowerCase() === 'link' ? 'href' : 'src');
    if (m[1].toLowerCase() === 'img') {
      if (attr(tag, 'alt') === null) err(f, `image without alt: ${attr(tag, 'src')}`);
      if (!attr(tag, 'width') || !attr(tag, 'height')) warn(f, `image without width/height (layout shift): ${attr(tag, 'src')}`);
    }
    if (m[1].toLowerCase() === 'a' && attr(tag, 'target') === '_blank' && !/noopener|noreferrer/.test(attr(tag, 'rel') || '')) err(f, `target="_blank" without rel="noopener": ${ref}`);
    if (!ref || /^(https?:|mailto:|tel:|data:|javascript:)/i.test(ref) && !ref.startsWith(SITE)) continue;
    if (ref.includes('${')) continue;                        // a template string in an inline example
    let u = ref.startsWith(SITE) ? ref.slice(SITE.length) || '/' : ref;
    if (u.startsWith('#')) { const id = u.slice(1); if (id && !p.ids.has(id)) err(f, `link to missing anchor ${u}`); continue; }
    if (!u.startsWith('/')) u = path.posix.normalize(base + u);
    const target = fileFor(u);
    if (!target) { err(f, `broken link: ${ref}`); continue; }
    const hash = ref.split('#')[1];
    if (hash && target.endsWith('.html') && byFile.has(target) && !byFile.get(target).ids.has(hash)) err(f, `link to missing anchor: ${ref}`);
  }
}

/* ---------------- sitemap, robots ---------------- */
const sitemap = read('sitemap.xml');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
const seen = new Set();
for (const loc of locs) {
  if (seen.has(loc)) err('sitemap.xml', `duplicate ${loc}`); seen.add(loc);
  if (!loc.startsWith(SITE + '/')) { err('sitemap.xml', `not on ${SITE}: ${loc}`); continue; }
  const file = fileFor(loc.slice(SITE.length));
  if (!file) err('sitemap.xml', `URL with no page: ${loc}`);
  else if (byFile.get(file)?.noindex) err('sitemap.xml', `noindex page listed: ${loc}`);
  else if (file && SITE + urlOf(file) !== loc) err('sitemap.xml', `${loc} is not the canonical form (${SITE + urlOf(file)})`);
}
for (const p of indexable) if (!seen.has(SITE + p.url)) err('sitemap.xml', `indexable page missing: ${SITE + p.url}`);
const robots = read('robots.txt');
if (!robots.includes(`Sitemap: ${SITE}/sitemap.xml`)) err('robots.txt', 'does not name the sitemap');
if (/Disallow:\s*\/\s*$/m.test(robots)) err('robots.txt', 'blocks the whole site');

/* ---------------- extensionless redirects ----------------
   Every indexable page served as name.html (not a folder index) has a "/name  /name.html  301" line in _redirects. */
{
  const rules = read('_redirects');
  for (const p of indexable) if (p.url.endsWith('.html')) {
    const from = p.url.slice(0, -5);
    if (!new RegExp(`^${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${p.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+301`, 'm').test(rules)) err('_redirects', `no 301 from ${from} to ${p.url}`);
  }
}

/* ---------------- llms.txt ---------------- */
const llms = read('llms.txt');
for (const m of llms.matchAll(/https:\/\/khaledbarbar\.me(\/[^\s)>]*)?/g)) {
  const u = (m[1] || '/').replace(/[.,;:]+$/, '');
  if (!fileFor(u)) err('llms.txt', `link to a missing page: ${m[0]}`);
}
const mustMention = indexable.filter(p => /^(work|projects|assistant)\/|^blog\/(?!index|page\/)[^/]+\/index\.html$|^tools\/[^/]+\/index\.html$/.test(p.f) || p.f === 'contact.html' || p.f === 'tools/index.html');
for (const p of mustMention) if (!llms.includes(SITE + p.url)) err('llms.txt', `does not mention ${SITE + p.url}`);

/* ---------------- sitemap freshness ---------------- */
try { execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-sitemap.mjs'), '--check'], { stdio: 'pipe' }); }
catch (e) { err('sitemap.xml', String(e.stdout || e.message).trim().split('\n')[0]); }

/* ---------------- Hosting Toolkit counts quoted outside /tools/ ----------------
   The story pages quote the hosting tools only: every toolkit section except Misc (non-hosting tools). */
{
  const secs = [].concat(JSON.parse(read('tools-src/sections.json'))).flatMap(x => x.sections || [x]).filter(x => x.tools && x.tools.length);
  const all = secs.reduce((n, x) => n + x.tools.length, 0);
  const hosting = secs.filter(x => x.id !== 'misc');
  const ht = hosting.reduce((n, x) => n + x.tools.length, 0), hs = hosting.length;
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const num = w => /^\d+$/.test(w) ? +w : words.indexOf(w.toLowerCase());
  const expect = (f, re, want, what) => {
    const html = read(f); let n = 0;
    for (const m of html.matchAll(re)) { n++; if (num(m[1]) !== want) err(f, `says ${m[1]} ${what}, the toolkit has ${want}`); }
    if (!n) err(f, `no ${what} count found to check (update scripts/check-site.mjs if the wording changed)`);
  };
  expect('index.html', /<b>(\d+)<\/b><span>Practical tools/g, ht, 'hosting tools');
  expect('index.html', /<b>(\d+)<\/b><span>Technical categories/g, hs, 'hosting categories');
  expect('projects/hosting-toolkit.html', /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:practical |diagnostic )*tools\b/gi, ht, 'hosting tools');
  expect('projects/hosting-toolkit.html', /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:technical categories|areas|categories)\b/gi, hs, 'hosting categories');
  const l = read('llms.txt').match(/\((\d+) tools in (\d+) sections: (\d+) hosting tools in (\d+) sections/);
  if (!l) err('llms.txt', 'toolkit count sentence not found');
  else if (+l[1] !== all || +l[2] !== secs.length || +l[3] !== ht || +l[4] !== hs) err('llms.txt', `toolkit counts ${l.slice(1).join('/')} should be ${all}/${secs.length}/${ht}/${hs}`);
}

/* ---------------- assistant knowledge freshness ---------------- */
try {
  const before = read('assets/assistant/knowledge.json');
  const tmp = path.join(ROOT, 'assets/assistant/.knowledge.check.json');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-assistant.mjs'), '--out', tmp], { stdio: 'pipe' });
  const norm = s => { const j = JSON.parse(s); delete j.built; return JSON.stringify(j); };
  const fresh = fs.readFileSync(tmp, 'utf8'); fs.unlinkSync(tmp);
  if (norm(before) !== norm(fresh)) err('assets/assistant/knowledge.json', 'out of date with the pages: run npm run assistant');
} catch (e) { err('assets/assistant/knowledge.json', `could not rebuild to compare (${String(e.message).split('\n')[0]})`); }

/* ---------------- footer year ---------------- */
{
  const y = new Date().getFullYear(), m = read('index.html').match(/Khaled Barbar &nbsp;\/&nbsp; (\d{4})/);
  if (m && +m[1] !== y) warn('index.html', `footer year is ${m[1]}, it is now ${y}`);
}

/* ---------------- report ---------------- */
console.log(`Checked ${pages.length} pages (${indexable.length} indexable), ${locs.length} sitemap URLs.`);
for (const w of warns) console.log('  warn  ' + w);
for (const e of errors) console.log('  ERROR ' + e);
console.log(errors.length ? `${errors.length} error(s), ${warns.length} warning(s).` : `No errors. ${warns.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
