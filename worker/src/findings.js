/* Every check returns one structured result:
   { id, category, title, status, severity, confidence, url, method, evidence[], description,
     why, remediation, fixedVersion, references[{t,u}] }

   status (the same everywhere):
     pass          the check completed and the expected protection was verified
     issue         evidence confirms a security problem
     warning       a potentially risky configuration (missing hardening, maintenance, unconfirmed match)
     info          a neutral observation, never counted against the site
     not_verified  no reliable result (blocked, challenged, rate-limited, version unknown...)
     na            the check does not apply
     error         the request or an outside service failed
   severity: critical | high | medium | low | info (issues and warnings; info for observations)
   confidence: confirmed | high | possible | unknown | not_detected
     confirmed  strong, direct evidence (or two independent indicators that include direct evidence)
     high       one strong indicator, or several consistent ones
     possible   indirect or weak evidence only
     unknown    something was found but this property (e.g. its version) could not be established
     not_detected  no publicly observable evidence */
export const STATUS = ['pass', 'issue', 'warning', 'info', 'not_verified', 'na', 'error'];
export const SEVERITY = ['critical', 'high', 'medium', 'low', 'info'];
export const CONFIDENCE = ['confirmed', 'high', 'possible', 'unknown', 'not_detected'];
const FIELDS = ['confidence', 'url', 'method', 'evidence', 'description', 'why', 'remediation', 'fixedVersion', 'references', 'component'];

export function check(id, category, title, status, extra = {}) {
  const out = { id, category, title, status };
  if (status === 'issue' || status === 'warning') out.severity = extra.severity || 'low';
  if (status === 'info') out.severity = 'info';
  for (const k of FIELDS) {
    if (extra[k] !== undefined && extra[k] !== null && !(Array.isArray(extra[k]) && !extra[k].length)) out[k] = extra[k];
  }
  if (out.evidence) out.evidence = out.evidence.filter(Boolean).map(String);
  if ((status === 'issue' || status === 'warning') && !out.confidence) out.confidence = status === 'issue' ? 'confirmed' : 'high';
  return out;
}

export const pass = (id, cat, title, x) => check(id, cat, title, 'pass', x);
export const issue = (id, cat, title, severity, x = {}) => check(id, cat, title, 'issue', { ...x, severity });
export const warn = (id, cat, title, severity, x = {}) => check(id, cat, title, 'warning', { ...x, severity });
export const info = (id, cat, title, x) => check(id, cat, title, 'info', x);
export const notVerified = (id, cat, title, x) => check(id, cat, title, 'not_verified', x);
export const na = (id, cat, title, x) => check(id, cat, title, 'na', x);
export const scanError = (id, cat, title, err) => check(id, cat, title, 'error', { description: publicError(err) });

/* Is this response the site (or its firewall) refusing the scanner rather than answering the question?
   Returns null, or { kind, text } where kind is rate_limited | challenge | blocked | server_error. */
const CHALLENGE = /<title>\s*(?:Just a moment|Attention Required|Access denied|Checking your browser|DDoS-Guard|Sucuri WebSite Firewall|One moment, please)|cf-chl-|challenges\.cloudflare\.com\/turnstile|_Incapsula_Resource|Incapsula incident|sgcaptcha|Your access to this site has been limited|Request unsuccessful\. Incapsula|captcha-delivery\.com|px-captcha/i;
export function refusal(r) {
  if (!r) return null;
  if (r.status === 429) return { kind: 'rate_limited', text: 'The site rate-limited the scanner (HTTP 429).' };
  const mitigated = r.headers && r.headers.get && r.headers.get('cf-mitigated');
  if (mitigated || ((r.status === 403 || r.status === 503 || r.status === 200) && CHALLENGE.test(r.text || ''))) return { kind: 'challenge', text: `A bot challenge or firewall page answered instead of the site (HTTP ${r.status}).` };
  if (r.status >= 500) return { kind: 'server_error', text: `The server answered with an error (HTTP ${r.status}).` };
  return null;
}
/* The baseline is a request for a random address that cannot exist. If the site refuses that too (403,
   401, challenge, 429), a refusal on a sensitive path says nothing about the path, only about the scanner. */
export function blanketRefusal(baseline) {
  if (!baseline) return true;
  return baseline.status === 401 || baseline.status === 403 || baseline.status === 429 || baseline.status >= 500 || !!refusal(baseline);
}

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
