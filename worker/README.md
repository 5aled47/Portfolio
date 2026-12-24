# WordPress Security Check: Cloudflare Worker

The back end of https://khaledbarbar.me/tools/wp-security-check/. The portfolio is a static site on Sevalla,
and a browser cannot read another site's files, headers or redirects, so the checks run here.
Sevalla does not deploy this folder (`_redirects` hides it); deploy it with Wrangler.

**Live API:** `https://wp-security-check.khaled-barbar-8f7.workers.dev` (`GET /v1/health`)

## What it does

A passive, external assessment of one public website. No logins, no password guessing, no exploits, no
uploads, nothing changed on the target. The only POST it sends to a target is one XML-RPC `system.listMethods`.

| Step (POST `/v1/scan/<step>`) | Work | Requests to the target |
|---|---|---|
| `start` `{url, consent:true}` | Validates the address, finds WordPress, its version, plugins, themes, front-end libraries, HTTPS, headers, cookies, CORS, information disclosure. Returns a signed token. | about 5 |
| `exposure` `{token}` | 18 sensitive files (wp-config backups, `.env`, `.git`, `debug.log`, `error_log`, `phpinfo`, SQL dumps, archives, `server-status`, phpMyAdmin, `install.php`), directory listings, REST and `?author=` user enumeration, anonymous access to settings and plugin endpoints, login page, registration, XML-RPC, readme. | about 40 |
| `components` `{token, components}` | Reads `readme.txt` / `style.css` of up to 16 detected plugins and themes for their exact version. | up to 16 |
| `intel` `{token, wordpress, components, includeCore}` | WordPress.org status (latest, closed, last update) and known vulnerabilities, matched to the affected version range. Up to 20 components per call. | none |
| `dns` `{token}` | A/AAAA, CAA, DNSSEC, www/non-www, and (separately) MX, SPF, DMARC, DKIM. | 1 or 2 |

Every check returns `{id, category, title, status: pass|issue|not_verified|na|error, severity:
critical|high|medium|low|info, confidence, suspected, url, method, evidence, description, why, remediation,
fixedVersion, references}`. The page computes the score and the completeness.

Classification rules: a default login page is informational; outdated is not vulnerable; a plugin closed on
WordPress.org is reported as such, not as vulnerable; a fingerprint is never called an installed plugin; an
unknown version is "not verified", never vulnerable; a vulnerability counts only when the detected version is
inside its affected range; missing headers are rated by context (HSTS medium, the rest low or informational).
Exposed files are judged by content signature (a `wp-config` backup must start with `<?php` and define two
database constants; a soft 404 page never counts). Their content is never returned or stored.

## Vulnerability data

**WPVulnerability** (https://www.wpvulnerability.com/). Per-slug API, no key, data released as CC0 1.0 and
free for commercial use. It compiles CVE, Wordfence, Patchstack, WPScan, JVN and other advisories; each finding
links to the original advisory. Attribution is shown on the page although CC0 does not require it. It asks
for caching (responses are cached 6 hours with `cf.cacheTtl`) and for sponsorship above 5,000 calls a day.
If it is down or rate-limits, the affected components are reported as "not verified" and the page says the
vulnerability results are incomplete. Nothing is invented.

Not used:
- **WPScan:** the free API allows 25 requests a day (one average site uses about 24) and is for
  non-commercial use only; a public tool needs a paid licence.
- **Wordfence Intelligence v3:** free, including commercial use with attribution, but it needs an API key and only offers
  the whole feed, at most once every 30 minutes: it would need an offline pipeline (scheduled download,
  index in KV). WPVulnerability already includes Wordfence's records. A possible later addition.
- **NVD / OSV:** poor WordPress plugin coverage and no reliable slug-to-product mapping.

## Safety (SSRF and abuse)

- Only `http`/`https`, ports 80/443, no credentials, no IP literals (including decimal and hex forms), no
  internal names (`localhost`, `.local`, `.internal`, `.lan`, `.test`, `.arpa` and others), no `*.workers.dev`.
- The host is resolved with DNS-over-HTTPS (Cloudflare, then Google) before any request, and every A/AAAA
  address must be public: private, loopback, link-local, CGNAT, metadata, multicast, documentation, NAT64,
  6to4 and IPv4-mapped ranges are refused.
- Redirects are followed by hand (`redirect: 'manual'`), at most 5, and every hop is validated again.
- `global_fetch_strictly_public` makes the Worker's own requests go out over the public internet.
- DNS rebinding cannot be fully ruled out: Workers cannot pin the address `fetch` connects to. The risk is
  low because Cloudflare's network cannot reach private networks.
- Limits: 8 s per request (7 s per file probe), response size caps (320 KB home page, 24 KB probes, 4-byte ranged
  reads for archives), at most 46 target requests per call (Free plan: 50 subrequests), concurrency 6,
  16 components read, 20 looked up per call.
- The page must be the scanner on khaledbarbar.me (CORS `ALLOWED_ORIGINS`; this is not authentication).
- Later steps need the HMAC-signed token from `start` (15 minutes), which pins the validated site.
- Rate limits in one Durable Object (`src/limiter.js`): 4 new scans per visitor per minute, 2 per site per
  minute, 30 steps per visitor per minute, 3,000 scans a day. Visitor IPs are hashed with the secret first and
  only kept in memory. (The Workers Rate Limiting binding never refused a request on this account.)
- Turnstile is not used: it needs a third-party script, which the site's Content-Security-Policy forbids;
  the limits above, the consent checkbox and the light, passive requests were judged enough.
- No logging: observability is off, errors are logged without the URL, nothing is stored.

## Free-plan usage

Per full scan: 5 Worker requests (plus 5 Durable Object requests) and about 70 to 110 outgoing requests
spread over the 5 calls. 3,000 scans a day would be about 15,000 Worker requests, against 100,000 on the Free
plan. CPU: the home page analysis takes about 5 ms on a 320 KB page (the limit is 10 ms per request; time spent
waiting on the network does not count).

## Develop, test, deploy

```bash
node --test worker/test/scanner.test.mjs          # 22 tests, no network: fixtures in test/fixtures.mjs
cd worker
npx wrangler@4 deploy                              # needs CLOUDFLARE_API_TOKEN (Workers Scripts: Edit)
openssl rand -hex 32 | npx wrangler@4 secret put SCAN_TOKEN_KEY   # once; signs tokens, hashes IPs
curl https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/health   # "ready": true
```

`SCAN_TOKEN_KEY` is the only secret (at least 32 characters). Without it, every scan answers 503
"not configured". `TEST_HOSTS` (a comma-separated list of workers.dev hosts allowed as targets) exists only
for testing against a fixture Worker; it is not set in production.
