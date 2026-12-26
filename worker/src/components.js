/* Step 3: read each detected plugin's readme.txt ("Stable tag") and each theme's style.css ("Version")
   to fingerprint versions. These files ship with every plugin and theme, so they are not "exposure"
   findings. Reading one confirms the component's files are on the server (not that it is active); its
   version is "high" confidence, "confirmed" when it agrees with the ?ver= values in the page. A readme's
   Stable tag can lag behind the installed release on badly maintained plugins, so it is never "confirmed"
   on its own. */
import { safeFetch, pool } from './net.js';
import { looksLikeVersion } from './version.js';

export const MAX_COMPONENTS = 24;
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
    const r = { ...c, sources: Array.isArray(c.sources) ? c.sources.slice(0, 6).map(String) : [] };
    /* already read by the pages step (back-end plugin probes): no second request for the same file */
    if (c.read === true && (r.sources || []).some(x => /readme\.txt read from the site/.test(x))) { r.evidence = r.sources; return r; }
    const file = c.type === 'plugin' ? 'readme.txt' : 'style.css';
    const url = `${base}wp-content/${c.type}s/${c.slug}/${file}`;
    try {
      const res = await safeFetch(ctx, url, { follow: 1, sameSite: true, maxBytes: 12 * 1024, headers: { range: 'bytes=0-12287' }, accept: 'text/plain,text/css,*/*' });
      const ok = (res.status === 200 || res.status === 206) && !/<html|<body/i.test(res.text.slice(0, 2048));
      const p = ok ? (c.type === 'plugin' ? parseReadme(res.text) : parseStyle(res.text)) : {};
      if (p.name || p.version) {
        r.sources.push(`${file} read from the site`);
        r.detection = 'confirmed';
        if (p.name) r.name = p.name;
      }
      if (p.version) {
        const hint = r.version || (r.versionCandidates && r.versionCandidates[0]) || null;
        r.versionSource = `${file} ${c.type === 'plugin' ? 'Stable tag' : 'Version header'}`;
        if (hint && hint === p.version) { r.versionConfidence = 'confirmed'; r.versionSource += ' and ?ver= on its files'; }
        else if (c.versionConfidence === 'high' && hint && hint !== p.version) {
          /* its own HTML marker and its file disagree: trust neither */
          r.versionSource = `HTML marker says ${hint}, ${file} says ${p.version}`; r.versionConfidence = 'unknown'; r.version = null;
        } else {
          r.versionConfidence = 'high';
          if (hint && hint !== p.version) r.sources.push(`?ver= on its files said ${hint}`);
        }
        if (r.versionConfidence !== 'unknown') r.version = p.version;
      }
      if (p.parent && p.parent !== c.slug) r.parent = p.parent;
    } catch (e) { r.fingerprintError = e.message; }
    r.evidence = r.sources;
    return r;
  });
  /* a child theme's parent is a component too */
  for (const c of out) {
    if (c.parent && !out.some(x => x.type === 'theme' && x.slug === c.parent)) {
      out.push({ type: 'theme', slug: c.parent, version: null, versionConfidence: 'unknown', detection: 'high', sources: [`Named as the parent theme in ${c.slug}/style.css`], evidence: [`Named as the parent theme in ${c.slug}/style.css`] });
    }
  }
  return { components: out };
}
