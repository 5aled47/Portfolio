/* Every check returns one structured result:
   { id, category, title, status, severity, confidence, suspected, url, method, evidence[], description,
     why, remediation, fixedVersion, references[{t,u}] }
   status:   pass | issue | not_verified | na | error
   severity: critical | high | medium | low | info   (only meaningful when status is "issue") */
export const STATUS = ['pass', 'issue', 'not_verified', 'na', 'error'];
export const SEVERITY = ['critical', 'high', 'medium', 'low', 'info'];

export function check(id, category, title, status, extra = {}) {
  const out = { id, category, title, status };
  if (status === 'issue') out.severity = extra.severity || 'info';
  for (const k of ['confidence', 'suspected', 'url', 'method', 'evidence', 'description', 'why', 'remediation', 'fixedVersion', 'references', 'component']) {
    if (extra[k] !== undefined && extra[k] !== null && !(Array.isArray(extra[k]) && !extra[k].length)) out[k] = extra[k];
  }
  if (status === 'issue' && !out.confidence) out.confidence = 'confirmed';
  return out;
}

export const pass = (id, cat, title, x) => check(id, cat, title, 'pass', x);
export const issue = (id, cat, title, severity, x = {}) => check(id, cat, title, 'issue', { ...x, severity });
export const notVerified = (id, cat, title, x) => check(id, cat, title, 'not_verified', x);
export const na = (id, cat, title, x) => check(id, cat, title, 'na', x);
export const scanError = (id, cat, title, err) => check(id, cat, title, 'error', { description: publicError(err) });

/* Only messages written by this Worker reach the visitor; anything else becomes a generic sentence. */
export function publicError(err) {
  if (err && err.code && typeof err.message === 'string') return err.message;
  return 'This check could not be completed.';
}

/* Masks secrets and personal data in evidence: keep a few characters so the owner can recognise it. */
export function mask(s, keepStart = 4, keepEnd = 2) {
  s = String(s);
  if (s.length <= keepStart + keepEnd + 2) return s[0] + '\u2022'.repeat(Math.max(1, s.length - 1));
  return s.slice(0, keepStart) + '\u2022'.repeat(Math.min(12, s.length - keepStart - keepEnd)) + s.slice(-keepEnd);
}

export function cvssSeverity(score) {
  const n = Number(score);
  if (!isFinite(n) || n <= 0) return null;
  if (n >= 9) return 'critical';
  if (n >= 7) return 'high';
  if (n >= 4) return 'medium';
  return 'low';
}

export const REF = {
  hardening: { t: 'WordPress: Hardening WordPress', u: 'https://developer.wordpress.org/advanced-administration/security/hardening/' },
  restUsers: { t: 'WordPress REST API: Users', u: 'https://developer.wordpress.org/rest-api/reference/users/' },
  xmlrpc: { t: 'WordPress: XML-RPC', u: 'https://developer.wordpress.org/advanced-administration/wordpress/xml-rpc/' },
  debug: { t: 'WordPress: Debugging in WordPress', u: 'https://developer.wordpress.org/advanced-administration/debug/debug-wordpress/' },
  updates: { t: 'WordPress: Updating WordPress', u: 'https://wordpress.org/documentation/article/updating-wordpress/' },
  backups: { t: 'WordPress: Backups', u: 'https://developer.wordpress.org/advanced-administration/security/backup/' },
  mdnHeaders: { t: 'MDN: HTTP security headers', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers' },
  hsts: { t: 'MDN: Strict-Transport-Security', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security' },
  csp: { t: 'MDN: Content Security Policy', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP' },
  cors: { t: 'MDN: Cross-Origin Resource Sharing', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS' },
  cookies: { t: 'MDN: Set-Cookie', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie' },
  mixed: { t: 'MDN: Mixed content', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content' },
  sri: { t: 'MDN: Subresource Integrity', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity' },
  php: { t: 'PHP: Supported versions', u: 'https://www.php.net/supported-versions.php' },
  caa: { t: 'Cloudflare: CAA records', u: 'https://developers.cloudflare.com/ssl/edge-certificates/caa-records/' },
  dnssec: { t: 'Cloudflare: How DNSSEC works', u: 'https://www.cloudflare.com/learning/dns/dnssec/how-dnssec-works/' },
  spf: { t: 'RFC 7208: SPF', u: 'https://www.rfc-editor.org/rfc/rfc7208' },
  dmarc: { t: 'RFC 7489: DMARC', u: 'https://www.rfc-editor.org/rfc/rfc7489' },
  bruteForce: { t: 'WordPress: Brute force attacks', u: 'https://developer.wordpress.org/advanced-administration/security/brute-force/' }
};
