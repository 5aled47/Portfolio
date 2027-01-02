#!/usr/bin/env node
/* Builds the assistant's knowledge pack from the published site.
 *   node scripts/build-assistant.mjs   (or: npm run assistant; npm run blog and npm run tools run it too)
 * Output: assets/assistant/knowledge.json
 *   profile   the verified facts in assistant-src/profile.md (sent with every question)
 *   sections  the text of every public page, cut at its headings, each with an id, title and URL
 *             (the assistant retrieves the sections that match a question and cites them)
 * Only public pages go in: the homepage, contact page, case studies, project stories, blog posts and the
 * Hosting Toolkit's tool list. Nothing from resume-source/, drafts or internal docs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://khaledbarbar.me';
const MAX = 1600;          // characters per section; longer sections are split at sentence ends
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', middot: '·', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', rarr: '→', larr: '←', times: '×', bull: '•', copy: '©' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});
const text = html => decode(html
  .replace(/<span class="sr-only">[^<]*<\/span>/g, '')
  .replace(/<span aria-hidden="true">[^<]*<\/span>/g, '')
  .replace(/<br\s*\/?>/g, ' ')
  .replace(/<\/(p|li|h\d|dt|dd|div|blockquote|figcaption|td|th|tr)>/g, '$&\n')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();

/* Remove blocks that are decoration or navigation, not content. */
function clean(html) {
  let s = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const tag of ['script', 'style', 'svg', 'nav', 'noscript', 'template', 'form', 'button']) s = s.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, 'g'), '');
  s = s.replace(/<figure class="bolt[\s\S]*?<\/figure>/g, '');          // mascot captions
  s = s.replace(/<section[^>]*\bid="more"[\s\S]*?<\/section>/g, '');   // "More case studies" link lists
  s = s.replace(/<div[^>]*\bid="fb-(?:ok|err)"[\s\S]*?<\/div>\s*<\/div>/g, '');   // contact-form result states
  return s;
}

/* Cut a page's <main> at its h2/h3 headings; each piece becomes a section. */
function sections(file, page, urlBase, { prefix = '', titleFallback }) {
  const html = read(file);
  const main = (html.match(/<main[^>]*>([\s\S]*?)<\/main>/) || [, html])[1];
  const body = clean(main);
  const parts = [];
  const re = /<h([23])\b([^>]*)>([\s\S]*?)<\/h\1>/g;
  let last = { title: titleFallback, anchor: '', start: 0 }, m;
  while ((m = re.exec(body))) {
    parts.push({ ...last, html: body.slice(last.start, m.index) });
    const id = (m[2].match(/\bid="([^"]+)"/) || [])[1] || '';
    last = { title: text(m[3]) || titleFallback, anchor: id, start: re.lastIndex };
  }
  parts.push({ ...last, html: body.slice(last.start) });
  const out = [];
  for (const p of parts) {
    const t = text(p.html);
    if (t.length < 40) continue;
    const title = prefix ? `${prefix}: ${p.title}` : p.title;
    const url = urlBase + (p.anchor ? '#' + p.anchor : '');
    for (const chunk of split(t)) out.push({ page, title, url, text: chunk });
  }
  return out;
}
function split(t) {
  if (t.length <= MAX) return [t];
  const out = []; let cur = '';
  for (const s of t.split(/(?<=[.!?])\s+|\n/)) {
    if (cur && (cur + ' ' + s).length > MAX) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

const all = [];
const title = f => decode((read(f).match(/<title>([^<]*)<\/title>/) || [, f])[1]).replace(/\s*[|·–-]\s*Khaled Barbar.*$/, '').trim();

all.push(...sections('index.html', 'Homepage', SITE + '/', { titleFallback: 'Introduction' }));
all.push(...sections('contact.html', 'Contact', SITE + '/contact.html', { titleFallback: 'Contact' }));
for (const dir of ['work', 'projects']) {
  for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(n => n.endsWith('.html')).sort()) {
    // Short page label for sources: "Kinsta case study", "Criterion"… Case studies always say "case study",
    // whatever their <title> wording (titles are tuned for search results and can change).
    let name = title(`${dir}/${f}`).split(':')[0].trim();
    if (dir === 'work' && !/case study/i.test(name)) name += ' case study';
    all.push(...sections(`${dir}/${f}`, name, `${SITE}/${dir}/${f}`, { prefix: name, titleFallback: 'Overview' }));
  }
}
/* Blog: published posts only (the blog build already leaves drafts out of blog/). */
const blog = JSON.parse(read('blog-src/posts.json'));
for (const p of blog.posts || []) {
  if (p.draft || !p.slug) continue;
  const f = `blog/${p.slug}/index.html`;
  if (!fs.existsSync(path.join(ROOT, f))) continue;
  all.push(...sections(f, `Blog: ${p.title}`, `${SITE}/blog/${p.slug}/`, { prefix: `Blog: ${p.title}`, titleFallback: 'Article' }));
}
/* Hosting Toolkit: one section per toolkit section, listing its tools. */
const secs = JSON.parse(read('tools-src/sections.json'));
for (const s of secs.sections || secs) {
  const lines = s.tools.map(id => {
    const t = JSON.parse(read(`tools-src/tools/${id}.json`));
    return `${t.title} (${SITE}/tools/${id}/): ${t.short}`;
  });
  all.push({ page: 'Hosting Toolkit', title: `Hosting Toolkit: ${s.name}`, url: `${SITE}/tools/${s.id}/`, text: `${s.lead}\n${lines.join('\n')}` });
}

/* The verified profile: drop the heading comment and build-script notes. */
const profile = read('assistant-src/profile.md').split('\n')
  .filter(l => !l.startsWith('>') && !/^Only facts the owner|^Lines starting with/.test(l))
  .join('\n').replace(/^# .*\n+/, '').trim();

const seen = new Set();
const out = all.filter(s => { const k = s.text.slice(0, 200); if (seen.has(k)) return false; seen.add(k); return true; })
  .map((s, i) => ({ id: 'S' + (i + 1), ...s }));
/* Approved public career preferences, for the job match's separate role-alignment check only. */
const { _note, ...preferences } = JSON.parse(read('assistant-src/preferences.json'));
const pack = { version: 1, built: new Date().toISOString().slice(0, 10), site: SITE, profile, preferences, sections: out };
fs.mkdirSync(path.join(ROOT, 'assets/assistant'), { recursive: true });
const json = JSON.stringify(pack);
// --out <file> writes elsewhere (scripts/check-site.mjs uses it to compare without touching the real file).
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? process.argv[outArg + 1] : path.join(ROOT, 'assets/assistant/knowledge.json');
fs.writeFileSync(OUT, json + '\n');
const chars = out.reduce((n, s) => n + s.text.length, 0);
console.log(`Assistant knowledge: ${out.length} sections from ${new Set(out.map(s => s.page)).size} pages, ${Math.round(chars / 1000)}k characters (~${Math.round((chars + profile.length) / 4000)}k tokens); profile ${profile.length} characters.`);
