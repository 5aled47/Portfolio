/* Picks the knowledge-pack sections that match a question (BM25 over title + text). The pack is small
   (about a hundred sections), so this runs in well under a millisecond and needs no vector database. */

const STOP = new Set(('a an and are as at be by can do does for from has have he his how i in is it its me my of on or our ' +
  'she that the their them they this to was what when where which who why will with you your about tell khaled barbar ' +
  'le la les de des du un une et est il en que qui pour sur avec dans son ses au aux').split(' '));

export const tokens = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9+#.]+/).map(w => w.replace(/^\.+|\.+$/g, '')).filter(w => w.length > 1 && !STOP.has(w));

const cache = new WeakMap();
function index(pack) {
  if (cache.has(pack)) return cache.get(pack);
  const docs = pack.sections.map(s => {
    const tf = new Map();
    const words = [...tokens(s.title), ...tokens(s.title), ...tokens(s.page), ...tokens(s.text)];
    for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
    return { s, tf, len: words.length };
  });
  const df = new Map();
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) || 0) + 1);
  const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
  const idx = { docs, df, avg, N: docs.length };
  cache.set(pack, idx);
  return idx;
}

/* Returns sections ordered by relevance, within a character budget. `page` (the visitor's current path)
   gives a small boost to sections from that page, so "what's this project about?" works. */
export function retrieve(pack, query, { page = '', max = 8, budget = 9000 } = {}) {
  const { docs, df, avg, N } = index(pack);
  const q = [...new Set(tokens(query))];
  const k1 = 1.4, b = 0.75;
  const path = String(page || '').replace(/^https?:\/\/[^/]+/, '').split('#')[0];
  const scored = docs.map(d => {
    let score = 0;
    for (const w of q) {
      const f = d.tf.get(w); if (!f) continue;
      const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / avg));
    }
    if (score > 0 && path && path !== '/' && d.s.url.replace(/^https?:\/\/[^/]+/, '').split('#')[0] === path) score *= 1.5;
    return { s: d.s, score };
  }).filter(x => x.score > 0).sort((a, b2) => b2.score - a.score);
  const out = []; let used = 0;
  for (const { s } of scored) {
    if (out.length >= max) break;
    if (used + s.text.length > budget) continue;
    out.push(s); used += s.text.length;
  }
  // Nothing matched (a greeting, a vague question): give the introduction and the current page's first section.
  if (!out.length) {
    const intro = pack.sections[0]; if (intro) out.push(intro);
    const here = path && path !== '/' && pack.sections.find(s => s.url.replace(/^https?:\/\/[^/]+/, '').split('#')[0] === path);
    if (here && here !== intro) out.push(here);
  }
  return out;
}
