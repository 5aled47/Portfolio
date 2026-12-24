/* Step 4: vulnerability intelligence and maintenance status. No request goes to the scanned site here.
   Sources:
   - WPVulnerability (wpvulnerability.net): free, no key, data dedicated to the public domain (CC0).
     It aggregates CVE, Wordfence, Patchstack, WPScan, JVN and EUVD records per plugin, theme or core version.
   - WordPress.org APIs: latest versions, last update date, closed status and compatibility.
   Responses are cached at Cloudflare's edge for 6 hours (cf.cacheTtl) so repeat scans do not repeat lookups.
   A vulnerability is reported only when the detected version falls inside the affected range. */
import { pool } from './net.js';
import { pass, issue, notVerified, na, cvssSeverity, REF } from './findings.js';
import { inRange, vcmp, looksLikeVersion } from './version.js';

export const MAX_INTEL = 20;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const TTL = 6 * 3600;

async function getJSON(ctx, url) {
  ctx.spend(1);
  const r = await ctx.fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'KhaledBarbar-WPSecurityCheck/1.0 (+https://khaledbarbar.me/tools/wp-security-check/)' },
    cf: { cacheTtl: TTL, cacheEverything: true }, signal: AbortSignal.timeout(8000) });
  if (r.status === 429) { const e = new Error('rate limited'); e.code = 'quota'; throw e; }
  if (!r.ok && r.status !== 404) { const e = new Error('HTTP ' + r.status); e.code = 'upstream'; throw e; }
  const text = await r.text();
  if (text.length > 3 * 1024 * 1024) { const e = new Error('response too large'); e.code = 'upstream'; throw e; }
  try { return JSON.parse(text); } catch { const e = new Error('invalid JSON'); e.code = 'upstream'; throw e; }
}

export function decodeEntities(t) {
  return String(t == null ? '' : t)
    .replace(/&#(\d{1,6});/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => { const c = parseInt(n, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#039);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#039': "'" })[e]);
}
const SEV_ORDER = ['critical', 'high', 'medium', 'low'];

/* WPVulnerability record -> normalised vulnerability */
export function normaliseVuln(v) {
  const op = v.operator || {};
  const cvss = (v.impact && (v.impact.cvss || v.impact.cvss3)) || {};
  const sources = Array.isArray(v.source) ? v.source : [];
  const cves = [...new Set(sources.map(s => s.id).filter(id => /^CVE-\d{4}-\d+$/.test(id)))];
  const desc = (sources.find(s => s.description) || {}).description || null;
  const epss = v.impact && v.impact.epss && (v.impact.epss.score ?? v.impact.epss.epss);
  return {
    title: decodeEntities(v.name || 'Vulnerability'),
    description: desc ? decodeEntities(String(desc).replace(/^\[en\]\s*/, '')).slice(0, 600) : null,
    sourceTitle: decodeEntities((sources.find(s => s.name && !/^CVE-/.test(s.name)) || {}).name || ''),
    range: { min: op.min_version || null, minOp: op.min_operator || null, max: op.max_version || null, maxOp: op.max_operator || null },
    unfixed: String(op.unfixed) === '1',
    cvss: cvss.score ? Number(cvss.score) : null, vector: cvss.vector || null,
    cves,
    epss: epss != null && isFinite(Number(epss)) ? Number(epss) : null,
    references: sources.filter(s => s.link).slice(0, 6).map(s => { const n = decodeEntities(s.name || s.id); return { t: /wordfence\.com/.test(s.link) ? `Wordfence: ${n}` : /patchstack\.com/.test(s.link) ? `Patchstack: ${n}` : /wpscan\.com/.test(s.link) ? `WPScan: ${n}` : n, u: s.link }; })
  };
}

export function fixedVersionOf(n) {
  if (n.unfixed) return null;
  if (n.range.max && (n.range.maxOp === 'lt' || n.range.maxOp === '<')) return n.range.max;
  const m = String(n.description || '').match(/at least (\d+\.\d+(?:\.\d+)?)/i);   // "update ... (at least 6.2.2)"
  return m ? m[1] : null;
}

function rangeText(r) {
  const op = { lt: '<', le: '\u2264', gt: '>', ge: '\u2265', eq: '=' };
  const parts = [];
  if (r.min) parts.push(`${op[r.minOp] || '\u2265'} ${r.min}`);
  if (r.max) parts.push(`${op[r.maxOp] || '\u2264'} ${r.max}`);
  return parts.join(' and ') || 'all versions';
}

/* Turn one component's vulnerability list into checks. */
export function vulnChecks(kind, label, slug, version, vulns, compRef, opts = {}) {
  const C = [];
  const id = `vuln-${kind}-${slug}`;
  if (!vulns.length) return [pass(id, 'vulnerabilities', `${label}: no known vulnerabilities${version ? ` for ${version}` : ''}`, { component: compRef })];
  if (!version) {
    C.push(notVerified(id, 'vulnerabilities', `${label}: version unknown, so ${vulns.length} known vulnerabilit${vulns.length > 1 ? 'ies' : 'y'} could not be matched`, { component: compRef,
      description: `The vulnerability database lists ${vulns.length} issue${vulns.length > 1 ? 's' : ''} for some versions of ${label}. Without the installed version, the scanner cannot tell whether any apply, so none is reported.`,
      remediation: `Check the installed version in the WordPress dashboard and make sure it is the latest.` }));
    return C;
  }
  const all = vulns.map(normaliseVuln);
  /* the core endpoint is already filtered to the requested version and carries no ranges */
  const hits = opts.preFiltered ? all : all.filter(n => (n.range.min || n.range.max || n.unfixed) && inRange(version, n.range));
  if (!hits.length) return [pass(id, 'vulnerabilities', `${label} ${version}: none of the ${vulns.length} known vulnerabilit${vulns.length > 1 ? 'ies' : 'y'} applies`, { component: compRef })];
  /* WPVulnerability titles read "Plugin [slug] < 1.2"; the advisory's own title says what the flaw is */
  const items = hits.map(n => ({ title: n.sourceTitle || n.title, severity: cvssSeverity(n.cvss) || 'medium', cvss: n.cvss, vector: n.vector, cves: n.cves, epss: n.epss,
    affected: opts.preFiltered ? `includes ${version}` : rangeText(n.range), fixed: fixedVersionOf(n), unfixed: n.unfixed, description: n.description, references: n.references.slice(0, 3) }))
    .sort((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity) || (b.cvss || 0) - (a.cvss || 0));
  const worst = items[0].severity;
  const counts = SEV_ORDER.map(k => [k, items.filter(x => x.severity === k).length]).filter(x => x[1]).map(([k, n]) => `${n} ${k}`).join(', ');
  const fixes = items.filter(x => x.fixed).map(x => x.fixed).sort(vcmp);
  const fixed = fixes.length ? fixes[fixes.length - 1] : null;
  const unfixed = items.filter(x => x.unfixed).length;
  const conf = opts.versionConfidence === 'high' || !opts.versionConfidence ? 'confirmed' : opts.versionConfidence;
  C.push(issue(id, 'vulnerabilities', `${label} ${version}: ${items.length} known vulnerabilit${items.length > 1 ? 'ies' : 'y'}`, worst, { component: compRef, confidence: conf,
    suspected: conf !== 'confirmed' ? true : undefined,
    evidence: [`Detected version ${version}${opts.versionSource ? ' (' + opts.versionSource + ')' : ''}`, counts],
    description: items.length === 1 ? (items[0].description || items[0].title) : `${items.length} published vulnerabilities affect ${label} ${version}. The most severe: ${items[0].title}.`,
    why: unfixed ? `${unfixed} of them ha${unfixed > 1 ? 've' : 's'} no fixed version yet.` : 'Published vulnerabilities are scanned for automatically by bots soon after disclosure.',
    remediation: unfixed && !fixed ? `No fix is available: deactivate and replace ${label} if you can, or protect it with a firewall rule until a fix ships.`
      : fixed ? `Update ${label} to ${fixed} or later${unfixed ? `; ${unfixed} issue${unfixed > 1 ? 's have' : ' has'} no fix yet, so check the advisories` : ''}.` : `Update ${label} to the latest version.`,
    fixedVersion: fixed || undefined, references: items.flatMap(x => x.references).slice(0, 4) }));
  C[C.length - 1].vulnerabilities = items.slice(0, 80);
  return C;
}

function yearsSince(dateStr) {
  const m = String(dateStr).match(/^(\d{4}-\d{2}-\d{2})/);   // WordPress.org gives "2024-05-01 3:00pm GMT"
  const d = m ? new Date(m[1] + 'T00:00:00Z') : new Date(NaN);
  return isNaN(d) ? null : (Date.now() - d) / (365.25 * 86400000);
}

function maintenanceChecks(c, info, wpLatest) {
  const C = [], kind = c.type, label = c.name || info && info.name && decodeEntities(String(info.name).replace(/<[^>]+>/g, '')) || c.slug, id = `maint-${kind}-${c.slug}`;
  if (!info) return [notVerified(id, 'components', `${label}: WordPress.org status`, { description: 'WordPress.org could not be reached.' })];
  if (info.error && /closed/i.test(info.error) || info.closed) {
    const sec = /security/i.test(info.reason || info.reason_text || '');
    C.push(issue(id + '-closed', 'components', `${label} was closed on WordPress.org`, sec ? 'high' : 'medium', { component: c.slug, url: `https://wordpress.org/${kind}s/${c.slug}/`,
      evidence: [info.closed_date ? `Closed on ${info.closed_date}` : 'Closed', info.reason_text ? `Reason: ${info.reason_text}` : null].filter(Boolean),
      description: `The directory has closed this ${kind}${sec ? ' for a security issue' : ''}. A closed ${kind} gets no updates through WordPress until it is reopened.`,
      why: sec ? 'Closures for security reasons usually mean a known flaw is not yet fixed in the public release.' : 'It may stop receiving fixes. Closing alone does not mean it is vulnerable.',
      remediation: sec ? `Deactivate it and look for a maintained replacement, unless the developer has published a fixed release elsewhere.` : `Check why it was closed and plan a replacement if it is abandoned.` }));
    return C;
  }
  if (info.error) return [na(id, 'components', `${label}: not in the WordPress.org directory`, { component: c.slug, description: `Not listed on WordPress.org (premium, custom or renamed ${kind}), so update status and maintenance can\u2019t be checked here. Vulnerability data may still exist.` })];
  const latest = info.version;
  if (c.version && latest && looksLikeVersion(latest)) {
    if (vcmp(c.version, latest) < 0) C.push(issue(id + '-outdated', 'components', `${label} ${c.version} is not the latest (${latest})`, 'low', { component: c.slug, confidence: c.versionConfidence === 'high' ? 'high' : 'medium', evidence: [`Detected ${c.version} (${c.versionSource || 'version hint'})`, `Latest on WordPress.org: ${latest}`], description: 'A newer release is available. Being behind is not a vulnerability by itself; the vulnerability results above say whether known flaws apply.', why: 'Updates often include security fixes that are not announced as vulnerabilities.', remediation: `Update ${label} to ${latest} (back up first).`, references: [REF.updates] }));
    else C.push(pass(id + '-outdated', 'components', `${label} ${c.version} is the latest version`, { component: c.slug }));
  } else if (latest) C.push(notVerified(id + '-outdated', 'components', `${label}: update status`, { component: c.slug, description: `Latest version is ${latest}; the installed version could not be detected.` }));
  const age = info.last_updated ? yearsSince(info.last_updated) : null;
  if (age != null && age >= 2) C.push(issue(id + '-stale', 'components', `${label} has not been updated in ${Math.floor(age)} years`, 'medium', { component: c.slug, evidence: [`Last updated ${String(info.last_updated).slice(0, 10)}`], description: `No new release for ${Math.floor(age)} years. That does not make it vulnerable, but flaws found later may never be fixed.`, why: 'Abandoned plugins and themes are a common way into WordPress sites.', remediation: 'Look for an actively maintained alternative.' }));
  else if (age != null && age >= 1) C.push(issue(id + '-stale', 'components', `${label} has not been updated in over a year`, 'low', { component: c.slug, evidence: [`Last updated ${String(info.last_updated).slice(0, 10)}`], description: 'Slow updates can be normal for simple plugins, but check that it is still maintained.', remediation: 'Check the support forum for recent developer activity.' }));
  if (info.tested && wpLatest && vcmp(String(info.tested), wpLatest.split('.').slice(0, 2).join('.')) < 0) {
    C.push(issue(id + '-tested', 'components', `${label} is tested up to WordPress ${info.tested}`, 'info', { component: c.slug, description: `The developer has not confirmed compatibility with the current WordPress (${wpLatest}).`, remediation: 'Usually harmless, but test after updating WordPress.' }));
  }
  return C;
}

export async function intel(ctx, payload) {
  const checks = [], enriched = [];
  let core = null;
  const wpv = payload && payload.wordpress && looksLikeVersion(payload.wordpress.version || '') ? payload.wordpress.version : null;
  const comps = (payload && Array.isArray(payload.components) ? payload.components : [])
    .filter(c => c && SLUG.test(c.slug) && (c.type === 'plugin' || c.type === 'theme'))
    .map(c => ({ type: c.type, slug: c.slug, name: typeof c.name === 'string' ? c.name.slice(0, 120) : undefined, version: c.version && looksLikeVersion(String(c.version)) ? String(c.version) : null,
      versionConfidence: ['high', 'medium', 'low'].includes(c.versionConfidence) ? c.versionConfidence : null, versionSource: typeof c.versionSource === 'string' ? c.versionSource.slice(0, 60) : null }))
    .slice(0, MAX_INTEL);
  let providerDown = false, wporgDown = false;

  /* core: latest release + vulnerabilities of the detected version */
  if (payload && payload.includeCore !== false) {
    let latest = null;
    try {
      const vc = await getJSON(ctx, 'https://api.wordpress.org/core/version-check/1.7/');
      latest = vc && vc.offers && vc.offers[0] && vc.offers[0].current;
    } catch { wporgDown = true; }
    core = { detected: wpv, latest };
    if (!payload.wordpressDetected) { /* not a WordPress site: nothing to match */ }
    else if (!wpv) checks.push(notVerified('wp-core-version', 'wordpress', 'WordPress version', { description: 'The version is hidden, so core updates and core vulnerabilities could not be checked. Hiding it is fine as long as WordPress is kept updated.' + (latest ? ` The latest release is ${latest}.` : '') }));
    else {
      if (latest) {
        if (vcmp(wpv, latest) < 0) {
          const branchBehind = wpv.split('.').slice(0, 2).join('.') !== latest.split('.').slice(0, 2).join('.');
          checks.push(issue('wp-core-update', 'wordpress', `WordPress ${wpv} is out of date (latest ${latest})`, branchBehind ? 'medium' : 'low', { evidence: [`Detected ${wpv}`, `Latest ${latest}`], description: branchBehind ? 'The site runs an older major branch. Only the latest branch is guaranteed full security support.' : 'A newer minor (maintenance or security) release is available.', why: 'Minor releases are usually security fixes.', remediation: `Update WordPress to ${latest}. Turn on automatic minor updates if they are disabled.`, fixedVersion: latest, references: [REF.updates] }));
        } else checks.push(pass('wp-core-update', 'wordpress', `WordPress ${wpv} is the latest release`));
      }
      try {
        const j = await getJSON(ctx, `https://www.wpvulnerability.net/core/${encodeURIComponent(wpv)}/`);
        const list = (j && j.data && j.data.vulnerability) || [];
        checks.push(...vulnChecks('core', 'WordPress', 'core', wpv, list, 'WordPress core', { preFiltered: true, versionConfidence: payload.wordpress.versionConfidence, versionSource: payload.wordpress.versionSource }));
      } catch (e) { providerDown = true; checks.push(notVerified('vuln-core', 'vulnerabilities', 'WordPress core vulnerabilities', { description: e.code === 'quota' ? 'The vulnerability database is rate-limiting requests right now. Try again later.' : 'The vulnerability database could not be reached, so core vulnerabilities were not checked.' })); }
    }
  }

  await pool(comps, 6, async c => {
    const kind = c.type, slugQ = encodeURIComponent(c.slug);
    const [info, vuln] = await Promise.all([
      getJSON(ctx, kind === 'plugin'
        ? `https://api.wordpress.org/plugins/info/1.2/?action=plugin_information&request[slug]=${slugQ}&request[fields][sections]=0&request[fields][description]=0&request[fields][screenshots]=0&request[fields][ratings]=0&request[fields][banners]=0&request[fields][icons]=0&request[fields][contributors]=0&request[fields][versions]=0&request[fields][tags]=0`
        : `https://api.wordpress.org/themes/info/1.2/?action=theme_information&request[slug]=${slugQ}&request[fields][sections]=0&request[fields][description]=0&request[fields][screenshot_url]=0`).catch(() => { wporgDown = true; return null; }),
      getJSON(ctx, `https://www.wpvulnerability.net/${kind}/${slugQ}/`).catch(e => ({ __err: e }))
    ]);
    const label = c.name ? decodeEntities(c.name) : (info && !info.error && info.name ? decodeEntities(String(info.name).replace(/<[^>]+>/g, '')) : c.slug);
    const e = { ...c, name: label };
    if (info && !info.error) Object.assign(e, { latest: info.version || null, lastUpdated: info.last_updated || null, requiresWP: info.requires || null, requiresPHP: info.requires_php || null, tested: info.tested || null, wporg: `https://wordpress.org/${kind}s/${c.slug}/` });
    if (info && (info.closed || /closed/i.test(info.error || ''))) Object.assign(e, { closed: true, closedReason: info.reason_text || null });
    enriched.push(e);
    checks.push(...maintenanceChecks(c.name ? c : { ...c, name: label }, info, core && core.latest));
    if (vuln && vuln.__err) { providerDown = true; checks.push(notVerified(`vuln-${kind}-${c.slug}`, 'vulnerabilities', `${label}: vulnerabilities`, { component: c.slug, description: vuln.__err.code === 'quota' ? 'The vulnerability database is rate-limiting requests right now.' : 'The vulnerability database could not be reached for this component.' })); }
    else {
      const list = (vuln && vuln.data && vuln.data.vulnerability) || [];
      checks.push(...vulnChecks(kind, label, c.slug, c.version, list, c.slug, { versionConfidence: c.versionConfidence, versionSource: c.versionSource }));
    }
  });

  return { checks, components: enriched, core, provider: { name: 'WPVulnerability', url: 'https://www.wpvulnerability.com/', license: 'CC0 1.0', available: !providerDown }, wporgAvailable: !wporgDown };
}
