/* Reads a job posting from a public web address for the job match.
   Safety: the address goes through net.js (public http(s) sites only, DNS-checked, every redirect re-checked,
   no IP literals or internal names, 600 KB and 10 s limits, at most 12 requests, DNS lookups included). Only HTML or plain text is read.
   Extraction: the page's schema.org JobPosting (what job boards publish for search engines) when present,
   otherwise the visible text of the page. Nothing from the page is executed or stored. */
import { makeCtx, parseTarget, safeFetch, ScanError } from './net.js';

const MAX_TEXT = 12000;

const decode = s => s
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&rsquo;|&#8217;/gi, '\u2019')
  .replace(/&#(\d+);/g, (m, n) => { const c = +n; return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; })
  .replace(/&#x([0-9a-f]+);/gi, (m, n) => { const c = parseInt(n, 16); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; });

/* HTML fragment -> readable text, keeping line breaks at block boundaries. */
export function htmlToText(html) {
  return decode(String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|nav|header|footer|form|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul|\/ol)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v\r]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const asText = v => Array.isArray(v) ? v.map(asText).filter(Boolean).join(', ') : v && typeof v === 'object' ? (v.name || v['@value'] || '') : String(v ?? '');

/* Finds a JobPosting in the page's JSON-LD (also inside @graph or arrays). */
export function findJobPosting(html) {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [j];
    while (stack.length) {
      const o = stack.pop();
      if (Array.isArray(o)) { stack.push(...o); continue; }
      if (!o || typeof o !== 'object') continue;
      const t = [].concat(o['@type'] || []);
      if (t.includes('JobPosting')) return o;
      if (o['@graph']) stack.push(o['@graph']);
    }
  }
  return null;
}

export function extractJob(html) {
  const jp = findJobPosting(html);
  if (jp) {
    const parts = [];
    const title = asText(jp.title);
    if (title) parts.push(`Job title: ${title}`);
    const org = asText(jp.hiringOrganization);
    if (org) parts.push(`Company: ${org}`);
    if (jp.employmentType) parts.push(`Employment type: ${asText(jp.employmentType)}`);
    if (jp.jobLocationType) parts.push(`Location type: ${asText(jp.jobLocationType)}`);
    for (const k of ['description', 'responsibilities', 'qualifications', 'skills', 'experienceRequirements', 'educationRequirements']) {
      const v = jp[k]; if (!v) continue;
      const t = htmlToText(typeof v === 'string' ? v : asText(v));
      if (t) parts.push(k === 'description' ? t : `${k[0].toUpperCase() + k.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()}: ${t}`);
    }
    const text = parts.join('\n\n');
    if (text.length >= 200) return { title, text: text.slice(0, MAX_TEXT), method: 'jobposting' };
  }
  const titleTag = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
  const main = html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] || html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] || html.match(/<body\b[\s\S]*?<\/body>/i)?.[0] || html;
  const text = htmlToText(main);
  return { title: titleTag.slice(0, 160), text: text.slice(0, MAX_TEXT), method: 'page' };
}

const READ_FAIL = 'That page couldn\u2019t be read: the site may need a sign-in or block automated visits. Paste the job description text instead.';

/* -> { url, title, text } or throws ScanError with a visitor-friendly message */
export async function fetchJobPage(input, fetchImpl) {
  const u = parseTarget(input);
  const ctx = makeCtx({ budget: 12, maxMs: 15000, fetch: fetchImpl });
  const r = await safeFetch(ctx, u, { follow: 4, maxBytes: 600 * 1024, timeout: 10000, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9' });
  if (r.status >= 300 && r.status < 400) throw new ScanError('redirects', 'That address redirects too many times. Paste the job description text instead.');
  if (r.status === 401 || r.status === 403 || r.status === 429 || r.status === 999) throw new ScanError('blocked', READ_FAIL);
  if (r.status === 404 || r.status === 410) throw new ScanError('not_found', 'That job posting wasn\u2019t found (it may have been closed). Check the address or paste the text instead.');
  if (r.status >= 400) throw new ScanError('http', READ_FAIL);
  const type = (r.headers.get('content-type') || '').toLowerCase();
  if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) throw new ScanError('type', 'That address isn\u2019t a web page. Paste the job description text instead.');
  const job = /text\/plain/.test(type) ? { title: '', text: r.text.slice(0, MAX_TEXT), method: 'text' } : extractJob(r.text);
  if (job.text.length < 200) throw new ScanError('empty', READ_FAIL);
  return { url: r.url, title: job.title, text: job.text, method: job.method };
}
