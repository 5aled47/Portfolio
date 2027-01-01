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
| `start` `{url, consent:true}` | Validates the address, finds WordPress, its version, plugins, themes, front-end libraries, HTTPS, headers, cookies, CORS, information disclosure. Falls back to `?feed=rss2` and `?rest_route=/` only when `/feed/` or `/wp-json/` fails. Returns a signed token and `crawl` (home page links, newest posts) for the pages step. | about 5 |
| `exposure` `{token}` | One baseline request for a random address, then 39 sensitive paths (wp-config backups and editor copies, `.env` variants, `.git`, `.svn`, `debug.log` in two places, `error_log`, `error.log`, `phpinfo`, SQL dumps, ZIP/TAR archives including `<domain>.zip`, `server-status`, phpMyAdmin, Adminer, `install.php`, the Duplicator `installer.php`, `.htpasswd`, `.DS_Store`), directory listings (uploads, plugins, four backup folders). | about 40 |
| `surface` `{token}` | Baseline, REST and `?author=` user enumeration, anonymous access to settings and plugin endpoints, login page (observations only, plus the plugins it loads; `/wp-admin/` then `/login/` only when `wp-login.php` has no form), registration, XML-RPC, readme. Returns `components` from the login page. | about 10 |
| `pages` `{token, links, posts, restPublic, known}` | Plugins that only load on inner pages: `robots.txt`, the sitemap only when needed, at most 4 pages (one per kind: post, contact, shop, account, booking, cart…) chosen from links the site publishes, never guessed, and the `readme.txt` of up to 8 back-end-only plugins. Rules and the full URI classification: [`URI-CLASSIFICATION.md`](URI-CLASSIFICATION.md). | about 6–12 |
| `components` `{token, components}` | Reads `readme.txt` / `style.css` of up to 24 detected plugins and themes for their version (skips readmes the pages step already read). Runs after `surface` and `pages`. | up to 24 |
| `intel` `{token, wordpress, components, includeCore}` | WordPress.org status (latest, closed, last update) and known vulnerabilities, matched to the affected version range. Up to 20 components per call. | none |
| `dns` `{token}` | A/AAAA, CAA, DNSSEC, www/non-www, and (separately) MX, SPF, DMARC, DKIM. | 1 or 2 |

Every check returns `{id, category, title, status, severity, confidence, url, method, evidence, description,
why, remediation, fixedVersion, references}` (see `src/findings.js`):

- **status:** `pass` (verified), `issue` (evidence confirms a problem), `warning` (risky configuration,
  missing hardening, maintenance, or an unconfirmed vulnerability match), `info` (neutral observation, never
  scored), `not_verified` (blocked, challenged, rate-limited, version unknown), `na`, `error`.
- **confidence:** `confirmed`, `high`, `possible`, `unknown`, `not_detected`. Component detection: `high` when
  its files load from the site or it prints its own marker, `confirmed` when its `readme.txt`/`style.css` is
  also read, `possible` for a REST namespace or files on another host. Component version: `possible` from a
  single `?ver=`, `unknown` when `?ver=` values disagree, `high` from its own file or marker, `confirmed` when
  two sources agree. Core version: generator tag `high`, plus the RSS feed `confirmed`, `?ver=` only `possible`.
- **Refusals are never passes.** 429, a firewall or bot-challenge page, or a 401/403 that the random baseline
  address also gets, all give `not_verified`. A 401/403 on a sensitive path while the baseline gets a normal
  404 is a deliberate denial: `pass` ("access refused"). A challenge on the home page stops the scan
  (`target_blocked`, HTTP 422).

The page computes the scores (`assets/tools/wp-security-score.js`, tested by `test/score.test.mjs`): external
posture, known-vulnerability exposure, scan coverage, and a separate DNS and email score.

Classification rules: a default login page, XML-RPC availability, the REST index and a disclosed version are
observations; MFA, password policy and login limits are never reported as missing (they can't be seen from
outside); outdated or closed components are warnings, not vulnerabilities; an unknown version is "not
verified"; a vulnerability is an `issue` only when a `high`/`confirmed` version is inside its affected range;
with a `possible` version it is a `warning` ("possibly affected"), and no match is `not_verified`, never
`pass`; "no known matching vulnerability" is never phrased as "secure"; missing headers are warnings rated
by context (HSTS medium, CSP and framing low, Referrer-Policy and Permissions-Policy observations).
Exposed files are judged by content signature or magic bytes (a `wp-config` backup must start with `<?php`, not be
HTML, and define two database constants; a soft 404 page never counts). Bodies are read with small ranged requests
(24 KB, or 4 bytes for archives) and never returned or stored.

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
  24 components read, 20 looked up per call, 4 inner pages of at most 192 KB.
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
node --test worker/test/scanner.test.mjs          # 34 tests, no network: fixtures in test/fixtures.mjs
cd worker
npx wrangler@4 deploy                              # needs CLOUDFLARE_API_TOKEN (Workers Scripts: Edit)
openssl rand -hex 32 | npx wrangler@4 secret put SCAN_TOKEN_KEY   # once; signs tokens, hashes IPs
curl https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/health   # "ready": true
```

`SCAN_TOKEN_KEY` is the only secret (at least 32 characters). Without it, every scan answers 503
"not configured". `TEST_HOSTS` (a comma-separated list of workers.dev hosts allowed as targets) exists only
for testing against a fixture Worker; it is not set in production.

## IP diagnostics (`POST /v1/ip`)

Used by https://khaledbarbar.me/tools/my-ip/. Body `{ "ip": "8.8.8.8", "reputation": true }`; an empty `ip`
diagnoses the caller's own address (`CF-Connecting-IP`, with `request.cf` for location and network).
Code in `src/ip.js`, tests in `test/ip.test.mjs`. Private and reserved addresses get no outside lookups.
Sources: Team Cymru IP-to-ASN (DNS), RDAP (rdap.arin.net, then rdap.org), RIPEstat maxmind-geo-lite, reverse DNS,
the published Cloudflare/Fastly/CloudFront/Google Cloud range lists and the Tor exit list (cached in memory for
12 h / 1 h), and SpamCop over DNS only when `reputation` is true. At most 30 subrequests per call.
Rate limits: 20 lookups per visitor per minute, 20,000 a day in total. Nothing is stored or logged.

## LinkedIn Learning course link (`POST /v1/linkedin`)

Used by https://khaledbarbar.me/tools/linkedin-course-link/. Body `{ "url": "https://www.linkedin.com/learning/<course>" }`.
Code in `src/linkedin.js`, tests in `test/linkedin.test.mjs`. Only `linkedin.com/learning/<slug>` addresses are accepted
(paths, topics and searches are refused); the page is read once, logged out, without cookies, following at most 3
redirects and never off www.linkedin.com. The course ID comes from the page's `trackingData` record, else the
`trackingUrn` next to the course title, else the course with clearly the most `lyndaVideo:(urn:li:lyndaCourse:...)`
entries; the six recommended courses never win. Returns `{ id, title, unlockUrl, courseUrl, redirected }`, where
`unlockUrl` is `https://www.linkedin.com/feed/update/urn:li:lyndaCourse:<id>/`. An unlock link pasted as input is
answered without any request. Results are cached for 24 h per course (Cache API). Rate limits: 6 lookups per
visitor per minute, 800 a day in total. Nothing is stored or logged. LinkedIn redirects retired course versions to
the newest one, so the logged-out page gives the newest version's ID; the page says so, and its "Paste the page
source" option reads an older version's ID in the browser (the same extraction, in `assets/tools/linkedin-course-link.js`).

## Blacklist and reputation (`POST /v1/reputation`, scan step `reputation`)

Body `{ "domain": "example.com", "mode": "web" | "mail" }`. Code in `src/blacklist.js`, tests in
`test/blacklist.test.mjs`; the same module powers IP Diagnostics' blocklist option and the scanner's
`/v1/scan/reputation` step. Domain checks: Cloudflare's malware and phishing resolver and NordSpam DBL. IP checks
(the site's addresses, or the MX hosts plus single `ip4:` addresses from SPF): SpamCop, PSBL, Mailspike,
UCEPROTECT Level 1, GBUdb Truncate, DroneBL, NordSpam. All queries go to Cloudflare's DoH only (no fallback: a
resolver a list refuses can answer NXDOMAIN), each list must pass its own test entry first, and refusals or
failures are reported as "unavailable". Results and self-tests are cached in memory for 15 and 30 minutes.
At most 48 subrequests per call (about 37 for a cold mail check, 12 warm). Rate limits: 15 per visitor per
minute, 10,000 a day.

Optional secrets (read each provider's terms before enabling):
    npx wrangler@4 secret put SPAMHAUS_SIA_USERNAME   # Spamhaus Intelligence API account e-mail
    npx wrangler@4 secret put SPAMHAUS_SIA_PASSWORD   # and its password: adds XBL/CSS/BCL (IP) and DBL (domain)
    npx wrangler@4 secret put SPAMHAUS_DQS_KEY        # or a Data Query Service key: adds ZEN (IP) and DBL (domain)
    npx wrangler@4 secret put GSB_API_KEY             # Google Safe Browsing Lookup API v4

Spamhaus Intelligence API (`src/spamhaus.js`, tests in `test/spamhaus.test.mjs`): the Worker exchanges the
username and password for a bearer token (`POST /api/v1/login`, realm `intel`, valid about 24 hours). The
LIMITER Durable Object does the login, keeps the token in its storage and hands it to every isolate, so the
whole Worker logs in about once a day. It renews the token when under an hour is left, or once (at most every
15 minutes) when the API rejects it; after a failed login it waits an hour (wrong credentials) or 5 minutes.
Each IP or domain costs one query of the account's monthly quota (a listed domain costs one more, for its
tags); results are cached for an hour and the Worker stops at 45 queries a day (`SIA_DAILY` in
`src/spamhaus.js`), after which Spamhaus shows as "unable to check". If both a DQS key and the SIA account are
set, DQS is used.
Not used: SURBL and URIBL (refuse public resolvers), Barracuda (requires registering your own DNS servers).
