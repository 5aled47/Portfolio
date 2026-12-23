#!/usr/bin/env node
/* Blog generator for Khaled Barbar's portfolio. No dependencies; Node 18+.
 *
 *   node scripts/build-blog.mjs            (or: npm run blog)
 *
 * Reads the single source of truth, blog-src/posts.json, plus one body file per article in
 * blog-src/posts/<slug>.html, and writes everything the public blog needs:
 *
 *   blog/index.html, blog/page/N/index.html   archive, 8 articles a page, pre-rendered HTML
 *   blog/<slug>/index.html                     one page per published article
 *   blog/search-index.json                     the local search index (metadata, headings, topic terms)
 *   blog/feed.xml                              RSS 2.0
 *   sitemap.xml, llms.txt, index.html          only the parts between their "blog" markers
 *
 * The whole blog/ folder is generated: never edit it by hand, it is wiped on every run.
 * Only articles with "status": "published" appear anywhere public. Drafts are skipped entirely.
 * See BLOG-PUBLISHING.md for the step-by-step guide.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { figure as bolt } from '../mascot-src/placements.mjs';

const ROOT = path.resolve(process.argv.includes('--root') ? process.argv[process.argv.indexOf('--root') + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const SRC = path.join(ROOT, 'blog-src');
const OUT = path.join(ROOT, 'blog');
const PER_PAGE = 8;
const WPM = 220;

const cfg = JSON.parse(fs.readFileSync(path.join(SRC, 'posts.json'), 'utf8'));
const SITE = cfg.site.replace(/\/$/, '');
const AUTHOR = cfg.author;
const CATS = new Map(cfg.categories.map(c => [c.id, c]));

/* ---------------- helpers ---------------- */
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const slugify = s => fold(s).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const stripTags = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
const decode = s => s.replace(/&amp;/g, '&').replace(/&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;|&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&[a-z#0-9]+;/gi, '');
const words = t => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const fmtDate = d => { const [y, m, day] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${day}, ${y}`; };
const rfc822 = d => new Date(d + 'T12:00:00Z').toUTCString();
const abs = u => SITE + u;
const ensureDir = d => fs.mkdirSync(d, { recursive: true });
const write = (f, s) => { ensureDir(path.dirname(f)); fs.writeFileSync(f, s); };
const pageUrl = n => n === 1 ? '/blog/' : `/blog/page/${n}/`;
const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have how i if in into is it its just '
  + 'like may me might more most my no not of on one or our out so some such than that the their them then there these they '
  + 'this those to too up us was we were what when where which while who why will with would you your also about after '
  + 'again all any because before being between both each few here only other over own same should very through under until '
  + 'down off once during above below further against get got make made much many every even still well way use used using').split(' '));

const errors = [], warnings = [];
const fail = m => errors.push(m), warn = m => warnings.push(m);

/* ---------------- load and validate posts ---------------- */
const seen = new Set();
const all = (cfg.posts || []).map(p => ({ ...p }));
for (const p of all) {
  const where = `post "${p.slug || p.id || '?'}"`;
  for (const k of ['id', 'slug', 'status', 'title', 'excerpt', 'category', 'published']) if (!p[k]) fail(`${where}: missing "${k}"`);
  if (p.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) fail(`${where}: slug must be lowercase words joined by hyphens`);
  if (seen.has(p.slug)) fail(`${where}: duplicate slug`); seen.add(p.slug);
  if (!['published', 'draft'].includes(p.status)) fail(`${where}: status must be "published" or "draft"`);
  if (p.category && !CATS.has(p.category)) fail(`${where}: unknown category "${p.category}" (use one of: ${[...CATS.keys()].join(', ')})`);
  for (const k of ['published', 'updated']) if (p[k] && !/^\d{4}-\d{2}-\d{2}$/.test(p[k])) fail(`${where}: ${k} must be YYYY-MM-DD`);
  if (p.updated && p.updated < p.published) fail(`${where}: updated is earlier than published`);
  p.tags = p.tags || []; p.keywords = p.keywords || []; p.related = p.related || [];
  if (p.status === 'published' && (p.tags.length < 2 || p.tags.length > 5)) warn(`${where}: ${p.tags.length} tags (2 to 5 is the guideline)`);
  if (p.cover && (!p.cover.src || !p.cover.alt || !p.cover.width || !p.cover.height)) fail(`${where}: cover needs src, alt, width and height`);
  if (p.cover && !(Number.isInteger(p.cover.width) && Number.isInteger(p.cover.height) && p.cover.width > 0 && p.cover.height > 0)) fail(`${where}: cover width and height must be positive whole numbers`);
  const bodyFile = path.join(SRC, 'posts', `${p.slug}.html`);
  if (p.status === 'published') {
    if (!fs.existsSync(bodyFile)) fail(`${where}: body file blog-src/posts/${p.slug}.html is missing`);
    if (p.published > new Date().toISOString().slice(0, 10)) warn(`${where}: publication date ${p.published} is in the future`);
  }
  p._bodyFile = bodyFile;
}
if (errors.length) { console.error('Blog build stopped:\n - ' + errors.join('\n - ')); process.exit(1); }

/* Only published articles exist from here on. Newest first; ties broken by title for a stable order. */
const posts = all.filter(p => p.status === 'published')
  .sort((a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title));

/* ---------------- process each article body ---------------- */
for (const p of posts) {
  let body = fs.readFileSync(p._bodyFile, 'utf8').replace(/^\uFEFF/, '');
  body = body.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (/<h1[\s>]/i.test(body)) fail(`post "${p.slug}": the body must not contain an <h1> (the template adds it)`);

  /* ids on H2/H3 (kept if the author set one), collected for the table of contents and the search index */
  const used = new Set(); p.h2 = []; p.headings = [];
  body = body.replace(/<h([23])([^>]*)>([\s\S]*?)<\/h\1>/gi, (m, lvl, attrs, inner) => {
    const text = decode(stripTags(inner)).replace(/\s+/g, ' ').trim();
    let id = (attrs.match(/\sid="([^"]+)"/) || [])[1];
    if (!id) { id = slugify(text) || `section-${used.size + 1}`; let n = 2, base = id; while (used.has(id)) id = `${base}-${n++}`; attrs += ` id="${id}"`; }
    used.add(id);
    p.headings.push(text);
    if (lvl === '2') p.h2.push({ id, text });
    return `<h${lvl}${attrs}>${inner}</h${lvl}>`;
  });
  /* tables scroll sideways on narrow screens instead of breaking the layout */
  body = body.replace(/(<table[\s\S]*?<\/table>)/gi, (m, t, off, s) =>
    /class="table-wrap"[^>]*>\s*$/.test(s.slice(Math.max(0, off - 120), off)) ? m
      : `<div class="table-wrap" role="region" aria-label="Table, scrolls sideways" tabindex="0">${t}</div>`);
  /* images: lazy unless the author says otherwise */
  body = body.replace(/<img(?![^>]*\sloading=)([^>]*)>/gi, '<img loading="lazy" decoding="async"$1>');
  /* external links open in a new tab and say so */
  body = body.replace(/<a([^>]*?)href="(https?:\/\/[^"]+)"([^>]*)>([\s\S]*?)<\/a>/gi, (m, a1, href, a2, inner) => {
    if (href.startsWith(SITE)) return m;
    const attrs = (a1 + a2).replace(/\s(target|rel)="[^"]*"/g, '');
    return `<a${attrs} href="${href}" class="ext" target="_blank" rel="noopener">${inner}<span class="ext__i" aria-hidden="true">&#8599;</span><span class="sr-only"> (opens in a new tab)</span></a>`;
  });
  p.body = body;

  const text = decode(stripTags(body));
  const w = words(text);
  p.wordCount = w.length;
  p.readingTime = Math.max(1, Math.ceil(w.length / WPM));
  p.url = `/blog/${p.slug}/`;
  p.categoryName = CATS.get(p.category).name;
  p.tagSlugs = p.tags.map(slugify);
  p.showToc = p.h2.length >= 3 && p.wordCount >= 600;
  /* topic terms: the most frequent meaningful words, so search can find what an article discusses
     without downloading it. Capped to keep the index small. */
  const freq = new Map();
  for (const raw of w) { const t = fold(raw).replace(/[^a-z0-9+#]/g, ''); if (t.length < 4 || STOP.has(t) || /^\d+$/.test(t)) continue; freq.set(t, (freq.get(t) || 0) + 1); }
  p.terms = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40).map(([t]) => t);
}
if (errors.length) { console.error('Blog build stopped:\n - ' + errors.join('\n - ')); process.exit(1); }
for (const p of posts) for (const r of p.related) if (!posts.some(q => q.slug === r)) warn(`post "${p.slug}": related "${r}" is not a published article (ignored)`);

/* ---------------- related articles: manual first, then shared category, tags and keywords ---------------- */
for (const p of posts) {
  const manual = p.related.map(s => posts.find(q => q.slug === s)).filter(q => q && q !== p);
  const kw = new Set(p.keywords.map(fold));
  const scored = posts.filter(q => q !== p && !manual.includes(q)).map(q => {
    let s = 0;
    if (q.category === p.category) s += 3;
    s += 2 * q.tagSlugs.filter(t => p.tagSlugs.includes(t)).length;
    s += q.keywords.map(fold).filter(k => kw.has(k)).length;
    return { q, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s || b.q.published.localeCompare(a.q.published));
  p.relatedPosts = [...manual, ...scored.map(x => x.q)].slice(0, 3);
}

/* ---------------- shared page parts ---------------- */
const FONTS = `<link rel="preload" href="/assets/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
<link rel="stylesheet" href="/assets/blog/blog.css">
<link rel="stylesheet" href="/assets/sitenav.css">
<link rel="alternate" type="application/rss+xml" title="Khaled Barbar · Blog" href="/blog/feed.xml">`;
/* Content-Security-Policy (meta): same policy as the hand-written pages. Keep in sync with _headers. */
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests">`;
const GENERATED = '<!-- Generated by scripts/build-blog.mjs from blog-src/. Do not edit: changes are overwritten. -->';
const NEWTAB = '<span aria-hidden="true">&#8599;</span><span class="sr-only"> (opens in a new tab)</span>';
const topbar = current => `<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <a class="home" href="/"><span class="ar" aria-hidden="true">&#8592;</span> Khaled Barbar</a>
</header>
<nav class="sitenav" aria-label="Site">
  <a href="/#about">About</a>
  ${current === 'page' ? '<span aria-current="page"><span class="led" aria-hidden="true"></span>Blog</span>'
    : '<a href="/blog/" aria-current="true"><span class="led" aria-hidden="true"></span>Blog</a>'}
  <a href="/tools/">Tools</a>
  <a href="/contact.html">Contact</a>
</nav>`;
const jsonld = o => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n</script>`;
const PERSON = { '@type': 'Person', '@id': `${SITE}/#person`, name: AUTHOR.name, url: `${SITE}/` };
const BLOG_ID = `${SITE}/blog/#blog`;
const tagLinks = (p, cls = 'tags') => p.tags.length ? `<ul class="${cls}">${p.tags.map((t, i) => `<li><a href="/blog/?tag=${esc(p.tagSlugs[i])}">${esc(t)}</a></li>`).join('')}</ul>` : '';
const metaLine = p => `<a class="cat" href="/blog/?category=${esc(p.category)}">${esc(p.categoryName)}</a><span class="sep" aria-hidden="true">&middot;</span><time datetime="${esc(p.published)}">${fmtDate(p.published)}</time><span class="sep" aria-hidden="true">&middot;</span><span>${p.readingTime} min read</span>`;
const cover = (p, eager) => p.cover ? `<img class="card__img" src="${esc(p.cover.src)}" alt="${esc(p.cover.alt)}" width="${p.cover.width}" height="${p.cover.height}"${eager ? '' : ' loading="lazy"'} decoding="async">` : '';
/* Keep in step with card() in assets/blog/archive.js, which draws the same card for filtered views. */
const card = (p, i) => `<li><article class="card${p.cover ? ' card--img' : ''}">
  ${cover(p, i < 2)}
  <div class="card__body">
    <p class="meta">${metaLine(p)}</p>
    <h3 class="card__t"><a href="${p.url}">${esc(p.title)}</a></h3>
    <p class="card__x">${esc(p.excerpt)}</p>
    ${tagLinks(p)}
  </div>
</article></li>`;

function pager(cur, total, href = pageUrl) {
  if (total <= 1) return '';
  const nums = [];
  for (let n = 1; n <= total; n++) if (n === 1 || n === total || Math.abs(n - cur) <= 1) nums.push(n); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return `<nav class="pager" aria-label="Pagination">
  ${cur > 1 ? `<a class="pager__step" href="${href(cur - 1)}" rel="prev"><span aria-hidden="true">&#8592;</span> Previous<span class="sr-only"> page</span></a>` : '<span class="pager__step is-off" aria-hidden="true">&#8592; Previous</span>'}
  <ol class="pager__nums">${nums.map(n => n === '…' ? '<li class="pager__gap" aria-hidden="true">&hellip;</li>'
    : `<li><a href="${href(n)}"${n === cur ? ' aria-current="page"' : ''}><span class="sr-only">Page </span>${n}</a></li>`).join('')}</ol>
  ${cur < total ? `<a class="pager__step" href="${href(cur + 1)}" rel="next">Next<span class="sr-only"> page</span> <span aria-hidden="true">&#8594;</span></a>` : '<span class="pager__step is-off" aria-hidden="true">Next &#8594;</span>'}
</nav>`;
}

const authorBlock = `<section class="author" aria-labelledby="author-h">
    <div class="author__mark" aria-hidden="true">K<span>B</span></div>
    <div>
      <h2 id="author-h">About the author</h2>
      <p>Written by Khaled Barbar. I work at the intersection of technical support, hosting infrastructure, customer experience and business operations. Here I share technical investigations, practical observations, experiments and ideas worth exploring.</p>
      <p class="author__links">
        <a href="/#about">About me</a>
        <a href="https://www.linkedin.com/in/kh-barbar/" target="_blank" rel="noopener">LinkedIn ${NEWTAB}</a>
        <a href="/contact.html">Contact</a>
      </p>
    </div>
  </section>`;
const blogFooter = `<footer class="bfoot">
  <p>Found something useful or have a different perspective? <a href="/contact.html">I&rsquo;d be happy to hear from you.</a></p>
  <p class="bfoot__small"><a href="/blog/feed.xml">RSS feed</a><span aria-hidden="true">&middot;</span><a href="/">Portfolio</a><span aria-hidden="true">&middot;</span>Khaled Barbar</p>
</footer>`;

/* ---------------- archive pages ---------------- */
const pages = Math.max(1, Math.ceil(posts.length / PER_PAGE));
const catCounts = cfg.categories.map(c => ({ ...c, n: posts.filter(p => p.category === c.id).length })).filter(c => c.n);
const tagCount = new Map();
for (const p of posts) p.tags.forEach((t, i) => { const s = p.tagSlugs[i]; const e = tagCount.get(s) || { label: t, n: 0 }; e.n++; tagCount.set(s, e); });
const popular = [...tagCount.entries()].sort((a, b) => b[1].n - a[1].n || a[1].label.localeCompare(b[1].label)).slice(0, 12);
const INTRO_TITLE = 'Notes from the intersection of technology, people and ideas.';
const INTRO = 'A collection of thoughts, investigations and experiments covering technology, infrastructure, customer experience, AI, operations and the occasional rabbit hole worth exploring.';

function archivePage(n) {
  const slice = posts.slice((n - 1) * PER_PAGE, n * PER_PAGE);
  const from = (n - 1) * PER_PAGE + 1, to = from + slice.length - 1;
  const empty = posts.length === 0;
  const title = n === 1 ? 'Blog · Khaled Barbar' : `Blog, page ${n} of ${pages} · Khaled Barbar`;
  const desc = n === 1 ? `Articles by Khaled Barbar on technology, infrastructure, customer experience, AI and operations: technical investigations, practical observations and experiments.`
    : `Page ${n} of the blog archive by Khaled Barbar: articles ${from} to ${to} of ${posts.length}, newest first.`;
  const canonical = abs(pageUrl(n));
  return `<!doctype html>
${GENERATED}
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${CSP}
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${empty ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${canonical}">
${n > 1 ? `<link rel="prev" href="${abs(pageUrl(n - 1))}">\n` : ''}${n < pages ? `<link rel="next" href="${abs(pageUrl(n + 1))}">\n` : ''}<meta property="og:title" content="${esc(n === 1 ? 'Blog · Khaled Barbar' : title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Khaled Barbar">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/assets/og/blog.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Share card: Khaled Barbar's blog. Notes from the intersection of technology, people and ideas.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(n === 1 ? 'Blog · Khaled Barbar' : title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/assets/og/blog.jpg">

<!-- ===== Analytics: drop your snippet here (same snippet as every other page). ===== -->

${jsonld({ '@context': 'https://schema.org', '@type': n === 1 ? 'Blog' : 'CollectionPage', '@id': n === 1 ? BLOG_ID : `${canonical}#page`, url: canonical, name: n === 1 ? "Khaled Barbar's blog" : title, description: desc, inLanguage: 'en', author: PERSON, publisher: PERSON, isPartOf: n === 1 ? { '@id': `${SITE}/#website` } : { '@id': BLOG_ID } })}
${FONTS}${empty ? '' : '\n<link rel="stylesheet" href="/assets/mascot.css">'}
</head>
<body class="blog-archive">
${topbar(n === 1 ? 'page' : 'true')}

<main id="main" class="wrap">
  <header class="bhead${empty ? '' : ' bhead--bolt'}">
    <div class="bhead__t">
    <p class="eyebrow">Blog${n > 1 ? ` &middot; Page ${n} of ${pages}` : ''}</p>
    <h1>${esc(INTRO_TITLE)}</h1>
    <p class="lead">${esc(INTRO)}</p>
    </div>${empty ? '' : '\n    ' + bolt('blog-intro', { eager: true })}
  </header>
${empty ? `
  <section class="empty" aria-labelledby="empty-h">
    <img class="empty__bot" src="/assets/illustrations/bolt-delivered.svg" width="385" height="435" alt="Bolt, the site's robot mascot, giving a thumbs-up and holding an envelope with a green check mark.">
    <div>
      <h2 id="empty-h">Something worth reading is on its way.</h2>
      <p>I&rsquo;m working on the first batch of articles. In the meantime, feel free to explore my projects, technical experience and professional background.</p>
      <p class="empty__links">
        <a class="btn btn--main" href="/#projects">Projects &amp; Experiments</a>
        <a class="btn" href="/#experience">Experience</a>
        <a class="btn" href="/#about">About me</a>
      </p>
    </div>
  </section>
` : `
  <section class="finder" aria-label="Search and filter articles">
    <form class="search" role="search" action="/blog/" method="get" id="search-form">
      <label class="search__label" for="q">Search articles</label>
      <div class="combo">
        <svg class="combo__icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5 21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <input id="q" name="q" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" spellcheck="false" maxlength="120"
          placeholder="Search articles by topic, technology, keyword or idea..."
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="sugg" aria-describedby="q-hint">
        <button class="combo__clear" type="button" id="q-clear" hidden>Clear<span class="sr-only"> search</span></button>
        <button class="combo__go" type="submit">Search</button>
        <div class="sugg" id="sugg-box" hidden>
          <ul class="sugg__list" id="sugg" role="listbox" aria-label="Suggested articles"></ul>
          <div class="sugg__none" id="sugg-none" hidden>
            <img src="/assets/illustrations/bolt-failed.svg" width="385" height="435" alt="">
            <p>No articles found. Our robot searched the archive, double-checked the tags and still couldn&rsquo;t find a match.</p>
            <button class="btn" type="button" data-clear-search>Clear search</button>
          </div>
        </div>
      </div>
      <p class="search__hint" id="q-hint">Type at least 2 characters. Suggestions appear when you pause; press Enter to see every result.</p>
      <p class="sr-only" id="sugg-status" role="status" aria-live="polite"></p>
    </form>

    <nav class="cats" aria-label="Categories">
      <a href="/blog/" data-cat=""${n === 1 ? ' aria-current="true"' : ''}>All <span class="n">${posts.length}</span></a>
      ${catCounts.map(c => `<a href="/blog/?category=${c.id}" data-cat="${c.id}">${esc(c.name)} <span class="n">${c.n}</span></a>`).join('\n      ')}
    </nav>
    ${popular.length ? `<div class="poptags">
      <h2 class="poptags__h">Popular tags</h2>
      <ul class="tags">${popular.map(([s, e]) => `<li><a href="/blog/?tag=${s}" data-tag="${s}">${esc(e.label)} <span class="n">${e.n}</span></a></li>`).join('')}</ul>
    </div>` : ''}
  </section>

  <section class="archive" aria-labelledby="archive-h" id="archive">
    <div class="archive__head">
      <h2 id="archive-h" tabindex="-1">All articles</h2>
      <p class="count" id="count">${posts.length === 1 ? 'Showing 1 article.' : `Showing articles ${from}&ndash;${to} of ${posts.length}.`}</p>
    </div>
    <div class="active" id="active" hidden></div>
    <ol class="cards" id="cards">
${slice.map(card).join('\n')}
    </ol>
    <div class="noresults" id="noresults" hidden>
      <img src="/assets/illustrations/bolt-failed.svg" width="385" height="435" alt="Bolt, the site's robot mascot, pressing a hand to its visor in confusion.">
      <div>
        <h3>No articles found.</h3>
        <p>Our robot searched the archive, double-checked the tags and still couldn&rsquo;t find a match.</p>
        <button class="btn btn--main" type="button" data-clear-all>Clear search and filters</button>
      </div>
    </div>
    <div id="pager">${pager(n, pages)}</div>
  </section>
`}
  ${authorBlock}
</main>
${blogFooter}
${empty ? '' : '<script src="/assets/blog/archive.js" defer></script>'}
</body>
</html>
`;
}

/* ---------------- article pages ---------------- */
function articlePage(p, i) {
  const canonical = abs(p.url);
  const newer = posts[i - 1], older = posts[i + 1];
  const img = p.cover ? (p.cover.src.startsWith('http') ? p.cover.src : abs(p.cover.src)) : `${SITE}/assets/og/blog.jpg`;
  const ogImg = p.og ? abs(p.og) : img;
  const share = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(canonical)}`;
  const toc = p.showToc ? `<aside class="toc" aria-label="Table of contents">
      <details class="toc__d" id="toc" open>
        <summary>On this page</summary>
        <ol>${p.h2.map(h => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ol>
      </details>
    </aside>` : '';
  return `<!doctype html>
${GENERATED}
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${CSP}
<title>${esc(p.title)} · Khaled Barbar</title>
<meta name="description" content="${esc(p.excerpt)}">
<meta name="author" content="${esc(AUTHOR.name)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.excerpt)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Khaled Barbar">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${ogImg}">
${p.og || !p.cover ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' : ''}<meta property="og:image:alt" content="${esc(p.cover && !p.og ? p.cover.alt : 'Share card for ' + p.title)}">
<meta property="article:published_time" content="${p.published}">
${p.updated ? `<meta property="article:modified_time" content="${p.updated}">\n` : ''}<meta property="article:author" content="${SITE}/">
<meta property="article:section" content="${esc(p.categoryName)}">
${p.tags.map(t => `<meta property="article:tag" content="${esc(t)}">`).join('\n')}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.excerpt)}">
<meta name="twitter:image" content="${ogImg}">

<!-- ===== Analytics: drop your snippet here (same snippet as every other page). ===== -->

${jsonld({ '@context': 'https://schema.org', '@type': 'BlogPosting', '@id': `${canonical}#article`, mainEntityOfPage: canonical, url: canonical,
    headline: p.title, description: p.excerpt, ...(p.subtitle ? { alternativeHeadline: p.subtitle } : {}), image: img,
    datePublished: p.published, dateModified: p.updated || p.published, author: PERSON, publisher: PERSON,
    articleSection: p.categoryName, keywords: [...p.tags, ...p.keywords].join(', '), wordCount: p.wordCount, timeRequired: `PT${p.readingTime}M`,
    inLanguage: 'en', isPartOf: { '@type': 'Blog', '@id': BLOG_ID, url: `${SITE}/blog/` } })}
${jsonld({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog/` },
    { '@type': 'ListItem', position: 3, name: p.categoryName, item: `${SITE}/blog/?category=${p.category}` },
    { '@type': 'ListItem', position: 4, name: p.title, item: canonical }] })}
${FONTS}
</head>
<body class="blog-post">
<div class="progress" aria-hidden="true"><span id="progress"></span></div>
${topbar('true')}

<main id="main" class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb">
    <ol>
      <li><a href="/">Home</a></li>
      <li><a href="/blog/">Blog</a></li>
      <li><a href="/blog/?category=${esc(p.category)}">${esc(p.categoryName)}</a></li>
      <li><a href="${p.url}" aria-current="page">${esc(p.title)}</a></li>
    </ol>
  </nav>

  <article class="post" aria-labelledby="post-title">
    <header class="post__head">
      <p class="eyebrow"><a href="/blog/?category=${esc(p.category)}">${esc(p.categoryName)}</a></p>
      <h1 id="post-title">${esc(p.title)}</h1>
      ${p.subtitle ? `<p class="post__sub">${esc(p.subtitle)}</p>` : ''}
      <p class="post__meta">
        <span>By <a href="/#about">${esc(AUTHOR.name)}</a></span>
        <span>Published <time datetime="${esc(p.published)}">${fmtDate(p.published)}</time></span>
        ${p.updated ? `<span>Updated <time datetime="${p.updated}">${fmtDate(p.updated)}</time></span>` : ''}
        <span>${p.readingTime} min read</span>
      </p>
      ${p.cover ? `<figure class="post__cover"><img src="${esc(p.cover.src)}" alt="${esc(p.cover.alt)}" width="${p.cover.width}" height="${p.cover.height}" fetchpriority="high" decoding="async">${p.cover.caption ? `<figcaption>${esc(p.cover.caption)}</figcaption>` : ''}</figure>` : ''}
    </header>

    <div class="post__layout${p.showToc ? ' has-toc' : ''}">
    ${toc}
      <div class="prose" id="prose">
${p.body}
      </div>
    </div>

    <footer class="post__foot">
      ${p.tags.length ? `<h2 class="sr-only">Tags</h2>${tagLinks(p, 'tags tags--post')}` : ''}
      <div class="share" aria-label="Share this article" role="group">
        <a class="btn" href="${share}" target="_blank" rel="noopener">Share on LinkedIn ${NEWTAB}</a>
        <button class="btn" type="button" id="copy-link" data-url="${canonical}">Copy article link</button>
        <a class="btn" href="/blog/"><span aria-hidden="true">&#8592;</span> Back to Blog</a>
        <span class="share__status" id="copy-status" role="status" aria-live="polite"></span>
      </div>
    </footer>
  </article>

  <section class="author author--post" aria-labelledby="author-h">
    <div class="author__mark" aria-hidden="true">K<span>B</span></div>
    <div>
      <h2 id="author-h">Khaled Barbar</h2>
      <p>Technical support, hosting infrastructure, customer experience and operations.</p>
      <p class="author__links">
        <a href="/#about">About me</a>
        <a href="https://www.linkedin.com/in/kh-barbar/" target="_blank" rel="noopener">LinkedIn ${NEWTAB}</a>
      </p>
    </div>
  </section>

  ${p.relatedPosts.length ? `<section class="related" aria-labelledby="related-h">
    <h2 id="related-h">Related articles</h2>
    <ol class="cards cards--related">
${p.relatedPosts.map((q, k) => card(q, 9)).join('\n')}
    </ol>
  </section>` : ''}

  ${newer || older ? `<nav class="prevnext" aria-label="More articles">
    ${older ? `<a class="prevnext__a" href="${older.url}" rel="prev"><span class="k"><span aria-hidden="true">&#8592;</span> Previous article</span><span class="t">${esc(older.title)}</span></a>` : '<span></span>'}
    ${newer ? `<a class="prevnext__a prevnext__a--next" href="${newer.url}" rel="next"><span class="k">Next article <span aria-hidden="true">&#8594;</span></span><span class="t">${esc(newer.title)}</span></a>` : ''}
  </nav>` : ''}
</main>
${blogFooter}
<script src="/assets/blog/article.js" defer></script>
</body>
</html>
`;
}

/* ---------------- write everything ---------------- */
fs.rmSync(OUT, { recursive: true, force: true });
ensureDir(OUT);
for (let n = 1; n <= pages; n++) write(path.join(OUT, n === 1 ? 'index.html' : `page/${n}/index.html`), archivePage(n));
posts.forEach((p, i) => write(path.join(OUT, p.slug, 'index.html'), articlePage(p, i)));

/* search index: metadata, headings and topic terms only, never article bodies */
const index = {
  generated: 'scripts/build-blog.mjs', perPage: PER_PAGE,
  categories: catCounts.map(c => ({ id: c.id, name: c.name })),
  posts: posts.map(p => ({ id: p.id, slug: p.slug, url: p.url, title: p.title, subtitle: p.subtitle || '', excerpt: p.excerpt,
    category: p.category, categoryName: p.categoryName, tags: p.tags, tagSlugs: p.tagSlugs, published: p.published, updated: p.updated || null,
    date: fmtDate(p.published), readingTime: p.readingTime, cover: p.cover || null, keywords: p.keywords, headings: p.headings, terms: p.terms }))
};
write(path.join(OUT, 'search-index.json'), JSON.stringify(index));

/* RSS 2.0 */
const xesc = s => esc(s).replace(/'/g, '&apos;');
write(path.join(OUT, 'feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Khaled Barbar · Blog</title>
    <link>${SITE}/blog/</link>
    <description>${xesc(INTRO)}</description>
    <language>en</language>
    <atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>
${posts.length ? `    <lastBuildDate>${rfc822(posts.map(p => p.updated || p.published).sort().pop())}</lastBuildDate>\n` : ''}${posts.map(p => `    <item>
      <title>${xesc(p.title)}</title>
      <link>${abs(p.url)}</link>
      <guid isPermaLink="true">${abs(p.url)}</guid>
      <description>${xesc(p.excerpt)}</description>
      <pubDate>${rfc822(p.published)}</pubDate>
      <category>${xesc(p.categoryName)}</category>
      <dc:creator>${xesc(AUTHOR.name)}</dc:creator>
    </item>
`).join('')}  </channel>
</rss>
`);

/* replace the text between two markers in a file that lives outside blog/ */
function splice(file, start, end, content) {
  const f = path.join(ROOT, file); const s = fs.readFileSync(f, 'utf8');
  const a = s.indexOf(start), b = s.indexOf(end);
  if (a < 0 || b < a) { fail(`${file}: markers ${start} / ${end} not found`); return; }
  fs.writeFileSync(f, s.slice(0, a + start.length) + content + s.slice(b));
}
const lastmod = p => p.updated || p.published;
splice('sitemap.xml', '<!-- blog:start -->', '<!-- blog:end -->', posts.length ? '\n' + [
  `  <url><loc>${SITE}/blog/</loc><lastmod>${lastmod(posts[0])}</lastmod></url>`,
  ...Array.from({ length: pages - 1 }, (_, k) => `  <url><loc>${SITE}/blog/page/${k + 2}/</loc></url>`),
  ...posts.map(p => `  <url><loc>${abs(p.url)}</loc><lastmod>${lastmod(p)}</lastmod></url>`)].join('\n') + '\n  ' : '');
splice('llms.txt', '<!-- blog:start -->', '<!-- blog:end -->', '\n' + (posts.length
  ? `- Blog: ${SITE}/blog/ (RSS: ${SITE}/blog/feed.xml), newest first:\n` + posts.map(p => `  - ${p.title} (${p.published}, ${p.categoryName}): ${abs(p.url)}`).join('\n')
  : `- Blog: ${SITE}/blog/ (no articles published yet)`) + '\n');
splice('index.html', '<!-- blog-latest:start -->', '<!-- blog-latest:end -->', posts.length ? `
  <!-- ====== latest from the blog (generated by scripts/build-blog.mjs; edit blog-src/, not this) ====== -->
  <section id="latest" aria-labelledby="latest-h">
    <div class="inner">
      <div class="sec-head reveal">
        <div>
          <p class="eyebrow">Writing</p>
          <h2 class="sec-title" id="latest-h">Latest from the Blog</h2>
        </div>
      </div>
      <ol class="latest reveal">
${posts.slice(0, 3).map(p => `        <li><article class="lpost">
          <p class="lpost__meta"><span>${esc(p.categoryName)}</span><span aria-hidden="true">&middot;</span><time datetime="${esc(p.published)}">${fmtDate(p.published)}</time><span aria-hidden="true">&middot;</span><span>${p.readingTime} min read</span></p>
          <h3><a href="${p.url}">${esc(p.title)}</a></h3>
          <p>${esc(p.excerpt)}</p>
        </article></li>`).join('\n')}
      </ol>
      <p class="latest__all reveal"><a href="/blog/">View all articles <span aria-hidden="true">&#8594;</span></a></p>
    </div>
  </section>
  ` : '\n  ');
if (errors.length) { console.error('Blog build stopped:\n - ' + errors.join('\n - ')); process.exit(1); }

const drafts = all.length - posts.length;
console.log(`Blog built: ${posts.length} published article(s), ${drafts} draft(s) skipped, ${pages} archive page(s).`);
for (const p of posts) console.log(`  ${p.published}  ${p.slug}  ${p.readingTime} min  ${p.wordCount} words  toc:${p.showToc ? 'yes' : 'no'}  related:${p.relatedPosts.map(q => q.slug).join(',') || '-'}`);
if (warnings.length) console.log('Warnings:\n - ' + warnings.join('\n - '));
