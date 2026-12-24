/* Step 3: read each detected plugin's readme.txt ("Stable tag") and each theme's style.css ("Version")
   to fingerprint versions. These files ship with every plugin and theme, so they are not "exposure"
   findings; a version read from them is high confidence but still not proof the component is active. */
import { safeFetch, pool } from './net.js';
import { looksLikeVersion } from './version.js';

export const MAX_COMPONENTS = 16;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/;

export function parseReadme(text) {
  const name = (text.match(/^===\s*(.+?)\s*===/m) || [])[1] || null;
  const tag = (text.match(/^\s*Stable tag:\s*([^\s]+)/im) || [])[1] || null;
  return { name, version: tag && tag.toLowerCase() !== 'trunk' && looksLikeVersion(tag) ? tag : null };
}
export function parseStyle(text) {
  const head = text.slice(0, 8192);
  const name = (head.match(/^[ \t/*#@]*Theme Name:\s*(.+)$/im) || [])[1] || null;
  const ver = (head.match(/^[ \t/*#@]*Version:\s*([^\s]+)/im) || [])[1] || null;
  const parent = (head.match(/^[ \t/*#@]*Template:\s*([a-z0-9._-]+)/im) || [])[1] || null;
  return { name: name && name.trim(), version: ver && looksLikeVersion(ver) ? ver : null, parent: parent && parent.toLowerCase() };
}

export async function components(ctx, t, list) {
  const comps = (Array.isArray(list) ? list : []).filter(c => c && SLUG.test(c.slug) && (c.type === 'plugin' || c.type === 'theme')).slice(0, MAX_COMPONENTS);
  const base = t.base;
  const out = await pool(comps, 6, async c => {
    const r = { ...c };
    const url = `${base}wp-content/${c.type}s/${c.slug}/${c.type === 'plugin' ? 'readme.txt' : 'style.css'}`;
    try {
      const res = await safeFetch(ctx, url, { follow: 1, sameSite: true, maxBytes: 12 * 1024, headers: { range: 'bytes=0-12287' }, accept: 'text/plain,text/css,*/*' });
      if (res.status === 200 || res.status === 206) {
        const p = c.type === 'plugin' ? parseReadme(res.text) : parseStyle(res.text);
        if (p.name) r.name = p.name;
        if (p.version) {
          if (r.version && r.version !== p.version) r.evidence = [...(r.evidence || []), `?ver= said ${r.version}`];
          r.version = p.version; r.versionSource = c.type === 'plugin' ? 'readme.txt Stable tag' : 'style.css Version header'; r.versionConfidence = 'high';
        }
        if (p.name || p.version) r.evidence = [...(r.evidence || []), `${c.type === 'plugin' ? 'readme.txt' : 'style.css'} found`];
        if (p.parent && p.parent !== c.slug) r.parent = p.parent;
      }
    } catch (e) { r.fingerprintError = e.message; }
    return r;
  });
  /* a child theme's parent is a component too */
  for (const c of out) {
    if (c.parent && !out.some(x => x.type === 'theme' && x.slug === c.parent)) {
      out.push({ type: 'theme', slug: c.parent, version: null, detection: 'high', evidence: [`Parent of child theme ${c.slug}`] });
    }
  }
  return { components: out };
}
