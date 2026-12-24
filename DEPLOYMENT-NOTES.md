# Deployment notes

The site is static HTML, CSS and JavaScript. There is no build step, no framework and no
runtime server. It is hosted on Sevalla Static Site Hosting, which deploys automatically when
`main` is pushed.

Public URL: **https://khaledbarbar.me/**

## Sevalla

- `package.json` exists only so Sevalla's Node-based static-site build can find one
  (it previously failed with `npm error enoent Could not read package.json`).
  It has no dependencies. `npm run build` just prints a message; there is nothing to build.
- Publish directory: the repository root (where `index.html` is).
- Hosting and build settings in Sevalla have not been changed by the portfolio updates.
- After a push, check the deployment in the Sevalla dashboard before assuming the live
  site has changed. A deployment that is still running shows the old content.
- The host does **not** serve pages without their extension: `/work/kinsta-customer-experience`
  returns 404, `/work/kinsta-customer-experience.html` works. Every canonical URL, sitemap entry,
  `og:url` and internal link therefore uses the `.html` form.
- **404 page.** `_redirects` (one rule, `/* /404.html 404`) makes Sevalla serve the branded `404.html` with
  status 404 for any missing URL. Sevalla reads the file at each deployment; the deployment log should say
  `Redirects processed successfully!`. Leave the **Error file** build setting empty: it would serve the page
  with status 200, which search engines treat as a real page.
- **Blog.** The blog is plain HTML in `blog/`, generated in the repository by `npm run blog`
  (`scripts/build-blog.mjs`) **before** pushing. Sevalla does not run it, so the build settings stay as they are.
  Blog URLs are folders (`/blog/`, `/blog/page/2/`, `/blog/<slug>/`), served from their `index.html`.
  `_redirects` also returns 404 for `/blog-src/*` and `/scripts/*` (draft sources and the generator; forced with `!`)
- **Hosting Toolkit.** `/tools/` is generated the same way, by `npm run tools` (`scripts/build-tools.mjs`) before
  pushing; it also updates the toolkit lines in `sitemap.xml` and `llms.txt`. `_redirects` hides `/tools-src/*`.
  What Is My IP reads `/cdn-cgi/trace`, which Cloudflare (Sevalla's edge) serves on the live domain only.
  `/blog` without the slash is served the same page by Sevalla; its canonical tag points to `/blog/`. The full publishing steps are in `BLOG-PUBLISHING.md`.

## SEO set-up (done in the repository)

- Every indexable page has a canonical URL, `og:url`, a 1200 x 630 `og:image`
  (`/assets/og/*.jpg`) and a `summary_large_image` Twitter/X card, all on the URL above.
- JSON-LD uses absolute `@id`s (`https://khaledbarbar.me/#person`, `#website`).
  The homepage has `ProfilePage`, `Person` (linked to LinkedIn through `sameAs`) and `WebSite`;
  each case study has an `Article`.
- `sitemap.xml` lists the homepage, the three case studies, the Criterion project page and the Contact page. Update `<lastmod>` when a page changes.
  Blog URLs (archive pages and published articles) are added between `<!-- blog:start -->` and `<!-- blog:end -->` by `npm run blog`;
  there are none while no article is published. Filtered and search views (`/blog/?...`) are `noindex` and never listed.
- Each blog article has its own canonical URL, Open Graph and Twitter tags, and `BlogPosting` JSON-LD. The blog has an RSS 2.0 feed at
  `https://khaledbarbar.me/blog/feed.xml`.
- `robots.txt` allows everything except `/resume-source/` and points to the sitemap.

The site uses the custom domain `khaledbarbar.me` (pointed to Sevalla). Every canonical URL, `og:url`,
`og:image`, JSON-LD `@id`, sitemap entry and the résumé use `https://khaledbarbar.me/`. The default Sevalla
hostname (`portfolio-ifxkv.sevalla.page`) still serves the site but appears nowhere in the repo; keep it that
way (`grep -rn "portfolio-ifxkv" .` should find nothing). `www.khaledbarbar.me` also serves the site without
redirecting; the canonical tags point search engines to the bare domain, and a www → bare-domain redirect in
Sevalla's domain settings would tidy that up. If the domain ever changes, replace `https://khaledbarbar.me`
everywhere and redo the two steps below.

## To do by hand (needs your Google and LinkedIn accounts)

1. **Google Search Console.** If it hasn't been done yet, add the property
   `https://khaledbarbar.me/` (URL-prefix property), verify ownership (the HTML-tag
   method works on a static site: paste the `<meta name="google-site-verification" ...>` tag into the
   `<head>` of `index.html` and push), then submit `https://khaledbarbar.me/sitemap.xml`
   under **Sitemaps**. Indexing is up to Google and can take days to weeks; nothing here guarantees it.
2. **Share cards.** Paste the homepage URL (its share image changed) and one case-study URL into LinkedIn Post Inspector to
   refresh LinkedIn's cached preview.

## Résumé PDF

- Public file: `/assets/Khaled Barbar - Resume.pdf` (URL-encoded as
  `/assets/Khaled%20Barbar%20-%20Resume.pdf`). It is linked from the hero ("Download Résumé"), the
  Experience section and the footer, and opens in a new tab. If it is ever renamed or removed,
  update or remove those three links in `index.html` and the line in `llms.txt`.
- Source: `resume-source/khaled-barbar-resume.html`. To update the résumé, edit that file, serve the
  site locally, open the page in Chrome or Chromium and print it to PDF (US Letter, default margins,
  background graphics off), then replace the PDF under the same name. The current PDF was produced
  this way (two pages, tagged, selectable text). Keep it free of anyone else's contact details.

## Analytics

No analytics snippet is installed. To add one, paste it at the `<!-- ===== Analytics` marker
in the `<head>` of every page (`index.html`, the three case studies, `404.html`).

## Contact form (Formspree)

The Contact page (`/contact.html`) sends messages through the owner's Formspree form
(`https://formspree.io/f/mjyrajpk`), because Sevalla static hosting has no server code. Formspree emails
each message to Barbar.Kh@outlook.com and keeps a copy in the Formspree dashboard. The form ID is public by
design; nothing secret is in the repo. The free plan allows 50 messages a month.

- If messages stop arriving, check the Formspree dashboard first (submissions, spam folder, monthly limit).
- Formspree may ask the owner to confirm the form or the email address once; it emails a link to do so.
- To change provider, change only `ENDPOINT` and the success test in `contact.html`.

## Security follow-ups (from the December 2026 security audit)

Done in the repo: per-page Content-Security-Policy, `_headers` (HSTS, frame-ancestors, nosniff, Referrer-Policy,
Permissions-Policy, COOP, CORP), self-hosted fonts, no inline scripts, escaped API data in the toolkit,
internal files hidden by `_redirects`, `/.well-known/security.txt`. Still to do by hand:

1. **Check the headers after each deploy:** `curl -sI https://khaledbarbar.me/` must show
   `strict-transport-security`, `content-security-policy`, `x-frame-options`, `x-content-type-options`,
   `referrer-policy`, `permissions-policy` and `cross-origin-opener-policy`. If they are missing, Sevalla is not
   reading `_headers`: add them as a Cloudflare **Response Header Transform Rule** on the khaledbarbar.me zone
   (Rules → Transform Rules → Modify Response Header), with the values in `_headers`.
2. **Fix www:** `https://www.khaledbarbar.me` returns Cloudflare error 1000. In Cloudflare DNS, replace the www
   A/AAAA records with `CNAME www → khaledbarbar.me` (proxied), then add a Redirect Rule
   `www.khaledbarbar.me/*` → `https://khaledbarbar.me/${1}` (301). Or add www as a domain in Sevalla.
3. **GitHub (Settings → Code security):** turn on Dependabot alerts and security updates (secret scanning and
   push protection are already on). Settings → Branches: protect `main` against force-pushes and deletion.
4. **Renew `/.well-known/security.txt`** before its `Expires` date (2027-12-31).
5. **HSTS preload** is deliberately not requested. Only add `preload` once every subdomain serves HTTPS.

## WordPress Security Check (Cloudflare Worker)

The scanner at `/tools/wp-security-check/` calls a Cloudflare Worker that Sevalla does not deploy. Code,
tests and full notes: `worker/README.md`.

- **Live:** `https://wp-security-check.khaled-barbar-8f7.workers.dev` (Cloudflare account
  "Khaled.barbar@hotmail.fr's Account", Workers Free plan). `GET /v1/health` must show `"ready": true`.
- **Secret:** `SCAN_TOKEN_KEY` (random, set with `wrangler secret put`; never commit it). To rotate it:
  `openssl rand -hex 32 | npx wrangler@4 secret put SCAN_TOKEN_KEY` from `worker/`. Scans in progress then
  have to be restarted; nothing else changes.
- **Deploy after editing `worker/`:** run `node --test worker/test/scanner.test.mjs worker/test/score.test.mjs`, then
  `npx wrangler@4 deploy` from `worker/` with a Cloudflare API token that has **Workers Scripts: Edit**.
- **Staging:** `wp-security-check-staging` (same code, its own `SCAN_TOKEN_KEY`, also allows
  `http://127.0.0.1:8790` and two test-fixture Workers) is for end-to-end tests before production. It can be
  deleted when not needed (Workers & Pages → wp-security-check-staging → Settings → Delete).
- **Release order (page and Worker change together):** deploy the Worker first
  (`npx wrangler@4 deploy` from `worker/`, then check `/v1/health` shows the new version), then merge to `main`
  so Sevalla publishes the page. Scanner 2.0 added a `surface` step: a 2.0 page against a 1.x Worker loses the
  login, REST and XML-RPC checks, so never publish the page first.
- **Unused secret:** the Worker still holds `WPSCAN_API_TOKEN` from the first set-up. WPScan's free API is
  non-commercial and is not used; delete it in Cloudflare (Workers & Pages → wp-security-check → Settings →
  Variables and Secrets) and, if you no longer need it, revoke the token at wpscan.com.
- **Optional:** a custom domain such as `scan.khaledbarbar.me` (Worker → Settings → Domains & Routes). If you add
  one, update `API` in `assets/tools/wp-security-check.js` and `connect-src` stays as is (`https:` is allowed).
- **Usage to watch:** Workers & Pages → wp-security-check → Metrics. The Worker stops new scans at 3,000 a day.
  If WPVulnerability ever asks for it, its sponsorship threshold is 5,000 calls a day.
