/* LinkedIn Learning course link (POST /v1/linkedin {url}).
   LinkedIn lets members watch a course that is shared in the feed free for 24 hours. The shared-post
   address is https://www.linkedin.com/feed/update/urn:li:lyndaCourse:<id>/, where <id> is the course's
   numeric ID, which only appears in the course page's HTML. This reads the public course page, once, and
   returns the ID and that link. It never logs in, never sends cookies and only reads www.linkedin.com/learning/.

   Where the ID comes from, most reliable first:
   1. <code id="trackingData"><!--{"urn":"urn:li:lyndaCourse:<id>"}--></code>: the logged-out page's own tracking
      record for the course being viewed.
   2. "trackingUrn":"urn:li:lyndaCourse:<id>" (HTML-escaped in the logged-in page): appears once, next to the
      course title. The six "other courses you might be interested in" never appear in this form.
   3. Otherwise the course in most lyndaVideo:(urn:li:lyndaCourse:<id>,<video>) entries: the course's own videos
      outnumber each recommended course's entries, so it must clearly lead (at least 3, and twice the next).
   Results are cached for 24 hours per course, so LinkedIn is asked about a course at most once a day. */
import { safeFetch, ScanError } from './net.js';

const UA = 'Mozilla/5.0 (compatible; KhaledBarbar-Toolkit/1.0; +https://khaledbarbar.me/tools/)';
const RESERVED = new Set(['search', 'topics', 'topic', 'browse', 'me', 'paths', 'path', 'collections', 'instructors', 'subscription', 'certificates',
  'learning-paths', 'login', 'signup', 'settings', 'content', 'history', 'saved', 'skills', 'tools', 'software', 'business', 'creative', 'technology']);
const SLUG = /^[a-z0-9][a-z0-9-]{1,160}$/;

export function unlockUrl(id) { return `https://www.linkedin.com/feed/update/urn:li:lyndaCourse:${id}/`; }

/* Accepts a course address (with or without a video part, query or trailing slash) or an unlock link. */
export function parseCourseInput(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw || raw.length > 600) throw new ScanError('invalid_url', 'Paste the address of a LinkedIn Learning course.');
  const direct = raw.match(/urn:li:lyndaCourse:(\d{1,12})/);
  if (direct && /linkedin\.com\/feed\/update\//i.test(raw)) return { id: direct[1] };
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { throw new ScanError('invalid_url', 'That is not a valid address. Paste the address of a LinkedIn Learning course.'); }
  const host = u.hostname.toLowerCase();
  if (!/^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/.test(host)) throw new ScanError('invalid_url', 'Only LinkedIn Learning course addresses (linkedin.com/learning/...) are accepted.');
  const segs = u.pathname.split('/').filter(Boolean).map(s => decodeURIComponent(s).toLowerCase());
  if (segs[0] !== 'learning' || !segs[1]) throw new ScanError('invalid_url', 'Paste the address of a single course: it looks like linkedin.com/learning/course-name.');
  if (RESERVED.has(segs[1]) || !SLUG.test(segs[1])) throw new ScanError('invalid_url', 'That page is not a single course (learning paths, topics and searches are not supported). Open the course itself and paste its address.');
  return { slug: segs[1] };
}

const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/* Pure: course ID and title from a course page's HTML (exported for tests and used in the browser fallback). */
export function extractCourse(html) {
  const s = String(html || '');
  let id = null, how = null;
  const td = s.match(/id=["']trackingData["'][^>]*>\s*<!--\s*(\{[\s\S]{0,4000}?\})\s*-->/);
  if (td) { try { const m = String(JSON.parse(td[1]).urn || '').match(/^urn:li:lyndaCourse:(\d{1,12})$/); if (m) { id = m[1]; how = 'trackingData'; } } catch { /* next */ } }
  if (!id) { const m = s.match(/trackingUrn(?:&quot;|\\?")\s*:\s*(?:&quot;|\\?")urn:li:lyndaCourse:(\d{1,12})(?:&quot;|\\?")/); if (m) { id = m[1]; how = 'trackingUrn'; } }
  if (!id) {
    const counts = {};
    for (const m of s.matchAll(/lyndaVideo:\(urn:li:lyndaCourse:(\d{1,12}),\d+\)/g)) counts[m[1]] = (counts[m[1]] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (top[0] && top[0][1] >= 3 && (!top[1] || top[0][1] >= 2 * top[1][1])) { id = top[0][0]; how = 'videos'; }
  }
  let title = null;
  const og = s.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{1,300})/i) || s.match(/<meta[^>]+content=["']([^"']{1,300})["'][^>]+property=["']og:title["']/i);
  const tt = s.match(/<title>([^<]{1,300})<\/title>/i);
  const tu = id && s.match(new RegExp('trackingUrn(?:&quot;|\\\\?")\\s*:\\s*(?:&quot;|\\\\?")urn:li:lyndaCourse:' + id + '(?:&quot;|\\\\?"),(?:&quot;|\\\\?")title(?:&quot;|\\\\?")\\s*:\\s*(?:&quot;|\\\\?")([^&"\\\\]{1,300})'));
  title = tu ? tu[1] : og ? og[1] : tt ? tt[1] : null;
  if (title) title = decode(title).replace(/\s*(?:Online Class|Online Course)?\s*\|\s*LinkedIn Learning.*$/i, '').trim() || null;
  return { id, title, how };
}

export async function courseLink(ctx, input) {
  const p = parseCourseInput(input);
  if (p.id) return { id: p.id, unlockUrl: unlockUrl(p.id), title: null, courseUrl: null, redirected: false, how: 'link' };

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const key = `https://cache.khaledbarbar.me/linkedin-course/${p.slug}`;
  if (cache) { try { const hit = await cache.match(key); if (hit) return { ...(await hit.json()), cached: true }; } catch { /* ignore */ } }

  const start = `https://www.linkedin.com/learning/${p.slug}`;
  const r = await safeFetch(ctx, start, { follow: 3, sameSite: true, maxBytes: 1536 * 1024, timeout: 10000,
    headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.8' }, accept: 'text/html' });
  const final = new URL(r.offsite || r.url);
  if (r.offsite || final.hostname !== 'www.linkedin.com' || !final.pathname.startsWith('/learning/') || /authwall|login|checkpoint/.test(final.pathname))
    throw new ScanError('unavailable', 'LinkedIn asked for a sign-in instead of showing the course page. Try again later, or use "Paste the page source" below.');
  if (r.status === 404 || r.status === 410) throw new ScanError('not_found', 'LinkedIn has no course at that address. Check the link and try again.');
  if (r.status !== 200) throw new ScanError('unavailable', `LinkedIn did not show the course page (HTTP ${r.status}). Try again in a few minutes, or use "Paste the page source" below.`);
  const c = extractCourse(r.text);
  if (!c.id) throw new ScanError('no_id', 'The course page loaded, but its course ID could not be found. Use "Paste the page source" below, from a browser where the course opens.');
  const finalSlug = final.pathname.split('/').filter(Boolean)[1] || p.slug;
  const out = { id: c.id, title: c.title, unlockUrl: unlockUrl(c.id), courseUrl: `https://www.linkedin.com/learning/${finalSlug}`, redirected: finalSlug !== p.slug, requested: p.slug, how: c.how };
  if (cache) { try { await cache.put(key, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=86400' } })); } catch { /* ignore */ } }
  return out;
}
