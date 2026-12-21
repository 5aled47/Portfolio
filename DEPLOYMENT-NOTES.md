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

## SEO set-up (done in the repository)

- Every indexable page has a canonical URL, `og:url`, a 1200 x 630 `og:image`
  (`/assets/og/*.jpg`) and a `summary_large_image` Twitter/X card, all on the URL above.
- JSON-LD uses absolute `@id`s (`https://khaledbarbar.me/#person`, `#website`).
  The homepage has `ProfilePage`, `Person` (linked to LinkedIn through `sameAs`) and `WebSite`;
  each case study has an `Article`.
- `sitemap.xml` lists the homepage, the three case studies, the Criterion project page and the Contact page. Update `<lastmod>` when a page changes.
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
2. **Share cards.** Paste the homepage URL and one case-study URL into LinkedIn Post Inspector to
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

## Contact form: one-time activation (manual step)

The Contact page (`/contact.html`) sends messages through FormSubmit (formsubmit.co), because Sevalla static
hosting has no server code. Before it can deliver anything, FormSubmit must be activated once:

1. Open https://khaledbarbar.me/contact.html and send yourself a test message.
   The page will show the "Oops" state: that is expected before activation.
2. FormSubmit emails an activation link to Barbar.Kh@outlook.com (check junk mail). Click it.
3. Send a second test message. It should now show "Message delivered!" and arrive in the inbox.
4. Optional: FormSubmit's confirmation email offers a random alias string. Replace the email address in the
   `ENDPOINT` line of `contact.html` with it, so the address isn't part of the form's code.
