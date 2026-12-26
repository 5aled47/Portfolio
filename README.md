# Khaled Barbar · Professional portfolio

Technical Support &amp; Customer Success · Cloud &amp; Hosting Infrastructure · Technical Operations &amp; Team Leadership.

![Homepage](screenshots/home.jpg)

A personal portfolio site: a single-page homepage plus three public case studies. Every page is
hand-written static HTML with its own CSS and JavaScript. There is no build step, no framework
and no runtime dependency. It started from the MIT-licensed Portfolio Starter template (see [LICENSE](LICENSE)).

Live site: https://khaledbarbar.me/

## What's inside

```
.
├── index.html                          # Home: hero + Impact at a glance, About (Where I add value,
│                                       #   career thread), Experience, Case Studies, Technical Expertise
│                                       #   (interactive explorer), Projects & Experiments, How I Work,
│                                       #   What People Say, Beyond Work
├── work/
│   ├── kinsta-customer-experience.html # Case study: Kinsta (Support Engineer)
│   ├── whc-support-operations.html     # Case study: WHC (Specialist → Team Lead → CX Manager)
│   └── oxabox-whmcs-centralization.html# Case study: Oxabox (Operations Manager)
├── projects/
│   ├── criterion.html                  # Personal project page: Criterion assessment framework
│   └── hosting-toolkit.html            # Personal project page: the story behind the Hosting Toolkit
├── resume-source/khaled-barbar-resume.html # HTML source of the résumé PDF (not indexed)
├── blog/                               # GENERATED blog: archive, page/N/, one folder per article, search index, RSS
├── blog-src/                           # blog source: posts.json (metadata) + posts/<slug>.html (bodies)
├── mascot-src/                     ← Bolt the mascot: character, scenes, placements (npm run mascot)
├── scripts/build-blog.mjs                # blog generator: `npm run blog` (Node, no dependencies)
├── BLOG-PUBLISHING.md                  # how to publish an article
├── tools/                              # GENERATED Hosting Toolkit: dashboard, sections, one folder per tool
├── tools-src/                          # toolkit source: sections.json + tools/<id>.json and <id>.html
├── scripts/build-tools.mjs             # toolkit generator: `npm run tools`
├── 404.html                            # branded not-found page (Bolt the robot), served by _redirects
├── _redirects                          # Sevalla rules: 404 for missing URLs and the blog sources
├── robots.txt · sitemap.xml · llms.txt # discovery files, on https://khaledbarbar.me/
├── package.json                        # for Sevalla's static-site build only; no dependencies
├── assets/
│   ├── favicon.svg                     # KB monogram
│   ├── Khaled Barbar - Resume.pdf      # résumé, generated from resume-source/
│   ├── blog/                           # blog CSS/JS, and per-article images
│   └── og/                             # 1200 x 630 share images, one per page
├── screenshots/                        # images for this README only
├── GIVE-THIS-TO-YOUR-AI.md             # operating manual for AI assistants (CLAUDE.md / AGENTS.md point here)
└── DEPLOYMENT-NOTES.md                 # Sevalla, SEO set-up, Search Console, résumé PDF
```

<table>
  <tr>
    <td width="50%"><img src="screenshots/expertise.jpg" alt="Technical Expertise explorer with category tabs, employer filter and expandable skill cards"><br><sub><b>Technical Expertise</b>: category tabs, an employer filter and expandable skill cards.</sub></td>
    <td width="50%"><img src="screenshots/case-study.jpg" alt="Kinsta case study cover with customer satisfaction figures"><br><sub><b>Case studies</b>: public, scrolling slide-style pages with a section rail.</sub></td>
  </tr>
</table>

<img src="screenshots/mobile-home.jpg" alt="Homepage on a phone" width="240">

## Run it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Serve the site rather than opening the files directly,
because the pages use root-absolute paths such as `/assets/favicon.svg`.

## Deploy

The site is connected to Sevalla and deploys on every push to `main`. `package.json` is there
only so Sevalla's build can find one; `npm run build` has nothing to build. SEO set-up and the
remaining manual steps (Google Search Console, share-card refresh) are in [DEPLOYMENT-NOTES.md](DEPLOYMENT-NOTES.md).

## Editing with an AI assistant

Read (or paste) [`GIVE-THIS-TO-YOUR-AI.md`](GIVE-THIS-TO-YOUR-AI.md) first. It describes how each
page is wired, the content rules (no invented metrics, no confidential details) and the checks to run
before a change is done.

## Accessibility and performance

Skip links, visible focus rings, `aria-current` in the navigation, keyboard-operable tabs and
expandable cards, a polite live region for the expertise filter, and `prefers-reduced-motion`
support are built in. On screens under 900px the fixed background and `backdrop-filter`
blur are switched off, because both can freeze scrolling on some Android devices.

## Credits and licence

- Template: Portfolio Starter, MIT licensed. The original copyright notice is kept in [LICENSE](LICENSE).
- Fonts: [Archivo](https://fonts.google.com/specimen/Archivo) and [Inter](https://fonts.google.com/specimen/Inter) via Google Fonts (Open Font License).
- [MIT](LICENSE).
