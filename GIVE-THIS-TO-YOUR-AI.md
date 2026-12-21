# Give this file to your AI

This is the operating manual for Khaled Barbar's portfolio site, written for the AI assistant
(Claude, ChatGPT, Cursor, Copilot, Codex) rather than for a person. `CLAUDE.md` and `AGENTS.md`
point here. There is no CMS: the assistant edits the HTML, the metadata and the discovery files,
then runs the checks at the end of this file.

If you are the AI reading this: read the whole thing before editing anything. The site started as
the open-source, MIT-licensed Portfolio Starter template (copyright notice kept in `LICENSE`) and was
then fully personalized. The template's essay pages, lab pages,
password-gated case study and placeholder images no longer exist. Don't restore them, and don't
follow instructions for them you may find elsewhere.

---

## What is in the repo

| | |
|---|---|
| `index.html` | the homepage: one long scroller. Sections in order: hero (`#home`, with the Impact at a glance cards), About (`#about`, opening with Where I add value, then the bio and The thread through my career), Experience (`#experience`), Case Studies (`#work`), Technical Expertise (`#expertise`), Projects & Experiments (`#projects`), Latest from the Blog (`#latest`, generated, only when articles exist), How I Work (`#how-i-work`), What People Say (`#says`), Beyond Work (`#beyond`), then the contact footer (`#contact`) and a Back to top button. All homepage copy lives here |
| `contact.html` | the **public** Contact page: intro copy, a three-field form that sends through Formspree, and Bolt, the robot mascot, for the delivered and failed states. See "The Contact page" below |
| `work/*.html` | three **public** case studies: `kinsta-customer-experience.html`, `whc-support-operations.html`, `oxabox-whmcs-centralization.html`. Indexable, no password, natural scrolling |
| `projects/criterion.html` | the **public** Criterion project page (personal work, amber accent). Built from the case-study layout: cover, Problem, Idea, Methodology, Evolution, Sample output, What I learned, More |
| `404.html` | the branded not-found page (Bolt the robot, incident report, "Ask the robot"). Served for every missing URL with status 404 by `_redirects`. See "The 404 page" below |
| `_redirects` | Sevalla edge rules: `blog-src/` and `scripts/` return 404 (forced), then `/* /404.html 404` for every missing URL. Don't add a catch-all `200` rule |
| `blog/` | **generated** by `scripts/build-blog.mjs`: the blog archive (`index.html`, `page/N/`), one folder per published article, `search-index.json`, `feed.xml`. Never edit by hand; each build deletes and rewrites it |
| `blog-src/` | the blog's source: `posts.json` (categories and every article's metadata, the single source of truth) and `posts/<slug>.html` (article bodies). `posts/_TEMPLATE.html` shows every component and is never published |
| `scripts/build-blog.mjs` | the blog generator (Node, no dependencies). Run `npm run blog` after any blog change |
| `assets/blog/` | blog CSS and JS shared by every blog page (`blog.css`, `archive.js` for search and filters, `article.js` for progress, contents and copy buttons), plus per-article images in `assets/blog/<slug>/` |
| `BLOG-PUBLISHING.md` | the step-by-step guide to publishing an article |
| `tools/index.html` | the **Tools** hub. No tools yet: it shows a "first tools are being built" state with Bolt, is `noindex` and is not in the sitemap. See "The Tools page" below |
| `assets/sitenav.css` | the site menu (About, Blog, Tools, Contact) fixed top-right on every page. See "Navigation and scroll-spy" |
| `assets/illustrations/bolt-*.svg` | Bolt the robot mascot, two poses, shared by `contact.html` and `404.html` |
| `robots.txt`, `sitemap.xml`, `llms.txt` | discovery files, all on the public URL `https://khaledbarbar.me/` |
| `package.json` | exists only so Sevalla's static-site build finds one. No dependencies; `npm run build` only prints a message. Keep it |
| `assets/favicon.svg` | KB monogram |
| `assets/og/*.jpg` | 1200 x 630 share images, one per page (`home.jpg`, one per case study, `criterion.jpg`, `contact.jpg` and `blog.jpg`, same slug as the page) |
| `assets/Khaled Barbar - Resume.pdf` | the public résumé (two pages, tagged PDF) |
| `resume-source/khaled-barbar-resume.html` | the résumé's HTML source; print it to PDF to update the résumé. `noindex`, and disallowed in `robots.txt` |
| `screenshots/` | README images only. Not used by the site |
| `DEPLOYMENT-NOTES.md` | Sevalla notes, the SEO set-up, the Search Console step, how the résumé PDF is made |
| `README.md` | the human-facing guide |

**Every page is self-contained.** Each `.html` file carries its own CSS in a `<style>` block and its own
JS in `<script>` blocks. There is no shared stylesheet, no component library, no build step and
no `node_modules`. The only external requests are Google Fonts.

---

## The one mistake

**Don't create a page from scratch. Duplicate the nearest existing page and edit it.**

A page written fresh has none of the type scale, the accent system, the reveal-on-scroll, the
mobile layer, the focus rings or the reduced-motion handling.

| you want | copy this |
|---|---|
| a new case study | any `work/*.html` (they share one structure) |
| a new homepage section | duplicate a `<section>` block inside `index.html` (see the recipe) |
| a new timeline entry | duplicate a `.tl` block in `#experience` |
| a new skill | duplicate a `<details class="skill">` inside the right `.xp__panel` |
| a new personal project | duplicate a `.pcard` in `#projects` |

---

## Content rules (the source of truth)

The content describes a real person's career. Accuracy matters more than polish.

- **Never invent** an employer, title, date, metric, customer name, testimonial, quote,
  revenue figure, hobby or personal detail. If something is missing, ask the owner.
- **Verified facts and metrics.** Use exactly these wordings; don't reinterpret them:
  - Decide4Action: Level 2 Technical Support &amp; Customer Success, Oct 2025 to present. No metrics.
  - Kinsta: Support Engineer, Jan 2022 to Oct 2025. **Personal customer satisfaction (CSAT) score in 2024:
    98.1%; team average for 2024: 97.7%.** Always label the year 2024; there is no verified 2025 figure, and
    no other CSAT number may be calculated or added. Don't suggest he built the platform or owned its architecture.
  - Oxabox: Operations Manager, Mar 2021 to Sep 2021. Centralized WHMCS operations across **11 different
    sources**, saving **approximately 10 hours of work per week**.
  - Web Hosting Canada (WHC): Feb 2017 to Feb 2021. Write "Web Hosting Canada (WHC)" at the first mention on
    a page, then "WHC". Web Solutions Specialist, then Team Lead (Feb 2017 to Aug 2018);
    Customer Experience Manager (Aug 2018 to Feb 2021). Managed **~30 support professionals and 4 team
    leaders**; **60-day onboarding program**; **100+ knowledge-base articles**; communication handling
    **from 2 to 3 per hour**; dropped customer communications **from 18% to below 5%**. The last two are team
    results, presented with his role as the manager, not as individual metrics. The homepage impact card
    says "30+" for the organization he managed, as the owner worded it; elsewhere it's "approximately 30".
  - Education: B.Sc. Telecommunications Engineering, Iset'Com, Tunisia, Sept 2007 to Jan 2010.
  - PMP certified (certificate link in About). 35-hour project management preparation training,
    Ben Hamouda Consulting, Feb to Apr 2025.
  - Remote or hybrid across Canada. Authorized to work in Canada without sponsorship.
  - Don't state his city or province anywhere on the site (the résumé PDF may keep it).
  - Languages: English and French fluent, Arabic native, Italian advanced.
  - Positioning: 10+ years. Don't emphasize total career length beyond "10+ years".
    He is **not** a software developer or DevOps specialist.
  - LinkedIn: `https://www.linkedin.com/in/kh-barbar/`. Public email: `Barbar.Kh@outlook.com` (owner-supplied for the Contact page). Don't add any other address or a phone number.
  - Personal projects (Projects & Experiments) are **self-initiated, not employer products**:
    Criterion (an AI-assisted assessment framework, a personal framework and prototype with no public repo or
    demo), Job Search Buddy (a self-initiated prototype, live demo `https://jobsearchbuddy-a6etp.sevalla.page/#/jobs`),
    and personal research frameworks (private models, no public app). Don't call any of them a commercial
    service or platform, and don't invent repositories, users or results.
  - Interests (Beyond Work): languages; AI and framework design; financial markets and long-term investing
    as a **personal learning interest only** (never holdings, balances, gains or positions, and never
    "analyst" or "advisor"); technology exploration. No family details and no invented hobbies.
- **Privacy:** no third party's personal contact details (site, email, phone) on any public page or in the
  résumé. The template author's footer credit was removed at the owner's request; the MIT notice stays in `LICENSE`.
- **Separate individual from team contribution** in case studies (the "My role" slide has two columns for this).
- **No confidential details:** no customer names, internal tools, screenshots or infrastructure internals.
- **No headshot or stock photo** standing in for the owner. Visuals are CSS or inline SVG.
- **Voice:** plain, specific, human. No em-dash pile-ups, no "it's not X, it's Y", no "passionate about",
  "seamless", "delve", "elevate", "tapestry". No proficiency percentages or star ratings.
- **Humour budget: one line.** "The error message is usually a clue, not the culprit." sits in the
  Root-cause thinking card. Don't add more than one other.

---

## How the site is wired

### Accent per section

Each homepage section has an accent (`--pop`) and a background tint (`--scene`), applied by
scroll-spy. They live in the `scenes` and `pops` objects near the bottom of `index.html`, keyed by
section `id`. The `vivid` array is what the hero cycles through. Case studies use the Case Studies
accent, set once in `:root`.

| section | `--pop` | `--scene` |
|---|---|---|
| Home / hero | cycles through `vivid` | `#0b0b0d` |
| About | `#ff5e3a` orange | `#0c0d12` |
| Experience | `#5b84ff` blue | `#0b0c11` |
| Case Studies, `work/*.html` | `#2bb8d6` teal | `#0a0e10` |
| Technical Expertise | `#a876ff` purple | `#0d0c12` |
| Projects & Experiments | `#f2b13c` amber | `#0e0d0a` |
| Latest from the Blog, `blog/` | `#5b84ff` blue | `#0c0d12` |
| How I Work | `#28e08c` green | `#0b0e0d` |
| Beyond Work | `#ff4f87` pink | `#0e0b10` |

These accents pass WCAG AA (4.5:1) for small text on the dark backgrounds and panels. The template's
original `#3f6fff` and `#9d5cff` failed on panels, which is why they were lightened. Check
contrast before introducing a darker accent.

### Navigation and scroll-spy

- The sidebar `.nav` links point at `#about`, `#experience`, `#work`, `#expertise`, `#projects`,
  `#how-i-work`, `#says` and `#beyond`. The JS matches `main > section[id]` to `.nav a[href="#id"]`. Keep them paired;
  a typo breaks the fill bar silently. The sidebar holds homepage sections only; Blog is in the site menu.
- **Site menu (every page).** `<nav class="sitenav" aria-label="Site">` with About (`/#about`), Blog (`/blog/`),
  Tools (`/tools/`) and Contact (`/contact.html`), fixed in the top-right corner, styled by the shared `/assets/sitenav.css`
  (linked last in each `<head>`) to match the sidebar items with the page's own `--pop`. The page you are on is
  a `<span aria-current="page">` with the dot, not a link, so it can't be clicked: About on the homepage,
  Contact on `contact.html`, Blog on `/blog/`, Tools on `/tools/`. Blog articles and `/blog/page/N/` keep Blog as a link with
  `aria-current="true"`. Case studies, Criterion and the 404 page mark none. Every page has the same four items
  in the same order; the blog's copy is in `scripts/build-blog.mjs` (`topbar()`). On phones up to 400px the
  "← Khaled Barbar" pill shrinks to its arrow so the two never touch. Sticky elements must start below the
  menu (the article contents box uses `top:92px`).
- The expertise panels are `<section>` elements too, but they are nested, so the `main > section`
  selector ignores them. Keep that selector as it is.
- Case studies: the right-hand dot rail is generated from every `<section class="page" data-label="...">`.
  A slide without `data-label` gets no dot.

- Contact stays out of the section nav. It is reached from the sidebar foot ("Contact me"), the footer ("Send me a message", plus the email) and the Beyond Work closing link, all pointing to `contact.html`; LinkedIn stays in the hero.
- The Back to top button (`#totop`) appears once the visitor has scrolled past most of the first screen.

### Impact at a glance, Where I add value, career thread

- `.impact` sits inside the hero, after the buttons: four `.metric` cards (`.metric__n` value, `.metric__l`
  label, `.metric__src` source tag). Values are plain text and must show immediately: no counters,
  charts or animations. Four columns on desktop, two from 1200px down.
- `.value` opens the About section ("Where I add value"): three `.vcard` cards, each a capability with
  its evidence links, which double as the recruiter "start here" path. Technical problem-solving links to the
  Kinsta case study; Customer experience to Kinsta and WHC; Operational improvement to WHC and Oxabox.
  Keep those mappings and keep every link pointing at a real page.
- `.thread` ("The thread through my career") sits after the bio: one lede line and four `.thread__steps`
  in the owner's own wording. Don't add dates or employers to it; the Experience timeline carries those.

### What People Say (`#says`)

- Recommendations, quoted **verbatim**. Never edit, shorten further, complete or paraphrase an excerpt;
  the ellipsis in Saber Ben Hassen's excerpt marks a selected excerpt and must stay. Never add a
  recommendation, name or quote the owner hasn't supplied, and never add photos or generated portraits.
- `.tcard--feat` is Emil Falcon (CEO, Web Hosting Canada; former Director; formal recommendation letter),
  two excerpts, linking to the letter on Google Drive. The `.tgrid` holds the three LinkedIn
  recommendations (Ryan Ward, Kinsta colleague; Mohamed Mansouri, IT OPS Manager, direct report;
  Saber Ben Hassen, IT &amp; Technical Operations Lead, direct report). No per-recommendation URLs were
  supplied, so "View original on LinkedIn" points to the owner's recommendations page.
- Don't repeat these quotes anywhere else on the site (case studies, hero, résumé).

### Projects & Experiments (`#projects`)

- `.proj` grid of `.pcard` cards. Every card carries a `.ptag` ("Self-initiated framework",
  "Self-initiated prototype", "Personal research") and dashed borders, so personal work never looks like
  employment. `.pcard--wide` spans both columns (Criterion, with its four-stage `.stages` flow).
- The Criterion card stays short (four stages, chips, note) and links to `projects/criterion.html`, which
  tells the full story. Its sample output is **fictional and anonymized** ("Company A", a fictional B2B SaaS
  company; 75/100); never replace it with a real employer, posting, schedule, ratings, benefits or salary
  questions. The seven pillar weights (20, 18, 15, 13, 12, 12, 10 = 100) and "version 5.0" are the owner's
  real framework; the evolution section doesn't describe individual earlier versions because those details
  weren't supplied.
- External links (the Job Search Buddy demo) open in a new tab. Only link a demo or repository after
  checking it responds; never link one that doesn't exist.
- The Beyond Work card on AI links to `#criterion`.

### Reveal-on-scroll

Anything with class `reveal` fades up when it enters the viewport. Never set `.reveal{opacity:1}`
globally to "fix" invisible content; under `prefers-reduced-motion` reveals are already off.

### The rotating words, and the headline lock

The canonical headline is **"Technical support, infrastructure and customer experience."**

- `wordroll` (the rotating middle word): the array next to `makeRoll(document.getElementById('wordroll')`.
  The first word, `infrastructure`, is canonical. In the HTML, the first `roll__item` holds it and the
  **second is empty on purpose**. JS fills it. If both carry text, scrapers read two words run together.
- `navroll` (the sidebar status line). Its first phrase, "Open to remote and hybrid roles across
  Canada.", lives in three places that must match exactly: the first `roll__item` in the sidebar,
  the first string of the `navroll` array, and the `navObj.resetTo(...)` call in the scroll-spy.

When the headline changes, update all of these in one pass:

1. `<title>` and `og:title` in `index.html`
2. the crawler-note comment above the `<h1>`
3. the `<h1 aria-label>`
4. the visible line spans and the first `roll__item`
5. the `wordroll` array (canonical word first)
6. the headline line in `llms.txt`
7. `assets/og/home.jpg` if the share image quotes it

Both rolls pause on sidebar hover or focus and stop entirely under `prefers-reduced-motion`.

### Technical Expertise explorer (`#expertise`)

It works by progressive enhancement:

- In the HTML, each category is a `<section class="xp__panel" id="xp-…">` with an `<h3 data-tab="Label">`,
  a lede, a `.xp__skills` grid of `<details class="skill" data-where="…">` cards and an empty, hidden
  `.xp__empty` paragraph. Leave it empty in the HTML: the script writes the "no skills" message into it only
  when a filter really leaves that category empty, so scrapers and text-only readers never see it.
- Without JS, every panel is visible as a plain list and the employer filter is hidden.
- With JS (the `<head>` script adds `js` to `<html>`), the script builds one `role="tab"` button per panel
  from `data-tab`, with arrow-key, Home and End navigation and a roving tabindex. It shows one panel at a time,
  updates the per-tab counts and announces filter results in `#xp-status` (`aria-live="polite"`).
  On narrow layouts it scrolls the tab strip sideways to the chosen tab, but only after a click or key
  press, and never scrolls the page (an earlier version jumped to the explorer on load on phones).
- `data-where` holds space-separated employer keys: `d4a`, `kinsta`, `oxabox`, `whc`. Each key has a
  matching `.fchip[data-filter]` button and an entry in the `names` map in the script.
  A new employer needs all three.
- Each skill card: `.skill__name`, `.skill__where` (employers shown in the summary), then `.skill__body` with
  one or two factual sentences and a `.skill__eg` "Used at" line. Link a case study there when one exists.

### Case studies (`work/*.html`)

- Public and indexable: no `noindex`, no gate, an `Article` JSON-LD block, `og:` tags.
- Slides: Cover (`h1`, lead, `.meta-row`, `.stats`), then one `<section class="page">` per beat:
  Context, Challenge, My role (`.split`: "My contribution" vs "The wider team"), Approach,
  Actions, Collaboration, Outcomes, What it shows, and More (links to the other studies, the portfolio and LinkedIn).
- **Nothing clips.** Slides use `min-height` with natural scrolling (no mandatory scroll-snap). A long beat
  grows taller instead of being cut off. `overflow:clip` on `.page` only trims the decorative glow.
- Each study has one `figure.diagram` in its Approach beat: an inline SVG in two variants, `.dg--lg` (desktop)
  and `.dg--sm` (phones, shown under 700px), each with `role="img"`, a `<title>` and a `<desc>` that states the
  diagram in words, plus a `<figcaption>`. Kinsta: the layered troubleshooting stack. WHC: the operations flow
  with the before-and-after team metrics. Oxabox: 11 sources, process mapping, one WHMCS operation, ~10 h a week.
  Sources stay numbered, never named. The WHC study also has `.bars` in Outcomes.
- When a study is added, removed or renamed, update: its homepage `.cscard`, the `.case__link` in the
  timeline, the "More case studies" block on the other studies, `llms.txt`, the `sitemap.xml` entry,
  the canonical, `og:url` and `og:image` in its head, and a share image in `assets/og/`.

### The Contact page (`contact.html`)

- **Delivery.** The form posts JSON with `fetch()` (header `Accept: application/json`) to the owner's
  Formspree form, `https://formspree.io/f/mjyrajpk` (the `ENDPOINT` constant in the page script). Formspree
  emails each message to the owner and keeps it in the owner's Formspree dashboard. The form ID is public by
  design; there is no API key and nothing secret in the repo. FormSubmit was used before and dropped for
  unreliability; don't switch back. Sevalla static hosting has no server functions, which is why a hosted
  service is used. To switch provider, change only `ENDPOINT` and the success test.
- **States.** idle, then sending (button `aria-disabled`, "Sending…", a second click is ignored), then
  **delivered** only when Formspree answers HTTP 2xx with `ok: true`, or **failed** on anything else
  (refusal, HTTP error, network error, 15 s timeout). Never show the success robot for any other reason.
  On failure the form keeps every value, "Try again" re-sends without reloading, and "Email me instead" is a
  `mailto:` pre-filled with the visitor's message. `#cf-live` (role status) announces each state, and focus
  moves to the panel that appears.
- **Validation and spam.** Required name, email (format checked) and message (at least 10 characters), with
  friendly inline messages tied by `aria-describedby`. Spam: the `_gotcha` honeypot (Formspree honours it too;
  the page never sends when it is filled) and a 2.5 s minimum between page load and first send.
- **The mascot.** Bolt the delivery bot, the owner's chosen character from their design canvas, in two
  SVG files that the Contact page and the 404 page share: `assets/illustrations/bolt-delivered.svg` and
  `assets/illustrations/bolt-failed.svg`, loaded with `<img>` (root-absolute `src`). **delivered** jumps with a thumbs-up and a smiling visor,
  holding an envelope with a green check, with confetti; **failed** kneels with a hand on its visor, a tangled
  scribble overhead and an envelope with a red exclamation mark. Both share `viewBox="10 0 385 435"`. For the
  dark page the antenna stems and the scribble are light grey (`#c4cfdb`) and the floor shadow is a faint
  white ellipse. Bolt is the site's one mascot: use these files wherever a mascot appears, never a copy, a
  redraw, another character or a stock image, and don't edit the files to suit one page. Each `<img>` has
  width, height and alt text. Motion is CSS on the whole image, once per state when JS
  adds `.play`: success fades in, hops and tilts while a few SVG sparkles (`.burst`) pop out; failure fades in
  and shakes its head gently. Nothing moves under reduced motion.

### The 404 page (`404.html`)

- **How it's served.** `_redirects` holds `/* /404.html 404`: Sevalla serves `404.html` with HTTP status 404
  for any URL that has no file. The rule isn't forced, so existing pages and assets are never affected. Don't
  set Sevalla's **Error file** build setting: it serves its page with status 200.
- **Root-absolute links only.** The page can be served at any depth (`/work/typo.html`, `/a/b/c`), so every
  link, image and icon uses a path starting with `/`. Relative paths break there.
- **Content.** Eyebrow "404 | Navigation incident", h1 "Well, this is awkward.", the explanation, Bolt (the
  failed pose, `bolt-failed.svg`) with a speech bubble and a decorative map, the Robot's incident report
  (the joke is "Confidence level: 100%" against "Accuracy: Currently under review."), "Ask the robot for
  directions", four destinations (`/`, `/#experience`, `/#expertise`, `/#projects`), a LinkedIn line and the
  footer joke. `noindex`; no canonical, no sitemap entry.
- **The interaction.** The button (`aria-expanded`, `aria-controls`) reveals `#answer` (`role="status"`):
  Bolt's line, then, a beat later (at once under reduced motion), the verdict. Bolt shakes his head and the
  bubble changes. It stays until **Dismiss**, which restores the bubble and returns focus to the button.

### Structured data (schema)

| page | type | notes |
|---|---|---|
| `index.html` | `ProfilePage` + `Person` + `WebSite` in one `@graph` | `Person` carries jobTitle, worksFor, address, languages, credentials, `sameAs` LinkedIn |
| `projects/criterion.html` | `Article` | same pattern; `about` is a `CreativeWork` named Criterion |
| `work/*.html` | `Article` | `url`, `mainEntityOfPage` and `image` on the page's own URL; `author` and `publisher` reference `#person`; `about` names the employer |
| `contact.html` | `ContactPage` | `about` is `#person` with the email and LinkedIn |
| `404.html` | none | |
| `blog/index.html` | `Blog` (page 1), `CollectionPage` (later pages) | generated |
| `blog/<slug>/` | `BlogPosting` + `BreadcrumbList` | generated; author is `#person` |

`@id`s are absolute on the public URL (`https://khaledbarbar.me/#person`). Case-study URLs keep
`.html` (the host returns 404 without it). Every block must parse as JSON. Don't invent URLs: no
`example.com`, no guessed hostnames.

### The résumé

`/assets/Khaled%20Barbar%20-%20Resume.pdf` is linked three times in `index.html` (the hero "Download Résumé"
button, `.resume-link` in the Experience header, and the footer), always with `target="_blank" rel="noopener"`.
To update it, edit `resume-source/khaled-barbar-resume.html`, print it to PDF from Chromium (US Letter,
two pages, tagged), check the text extracts (`pdftotext`), and replace the PDF under exactly the same name.
Use only the verified facts above, keep one column, and keep anyone else's contact details out of it.
If the PDF is ever removed, remove those three links and the `llms.txt` line too.

### Images

The site ships no photos. If one is added: real `width`/`height`, a meaningful `alt` (`alt=""` only when
decorative), `loading="lazy" decoding="async"` below the fold, JPEG under ~400 KB. No stock photo may
pretend to be the owner.

### Root-absolute paths

Pages reference `/assets/...` with a leading slash, which breaks under `file://`. Always test on a server.

---

## Recipes

### Edit copy in a homepage section

Find the section by its `id` and edit inside `.inner`. Keep the classes: `.eyebrow`, `.sec-title`,
`.sec-intro`, `.bio` (with `.hl` for an accent phrase), `.card`, `.case__*`. Keep the HTML entities
already used (`&rsquo;`, `&eacute;`, `&ndash;`, `&amp;`).

### Add a timeline entry (new job)

1. In `#experience .cases`, duplicate a `.tl` block. Newest first; only the current role carries `tl--now`.
2. Fill `.case__co` (an `h3` with a unique `id`, referenced by the article's `aria-labelledby`), `.case__yr`,
   `.case__role`, an optional `.case__hook` with a `.num`, `.case__pts` and the `.chips` list.
3. Update the About facts (and the Impact at a glance cards, if a metric changes) if the current role changed, plus the `Person` `jobTitle`/`worksFor`
   in JSON-LD, `llms.txt` and the `navroll` line that names the current employer.
4. Add the employer's skills to the expertise explorer (new `data-where` key, filter chip and `names` entry).

### Add a case study

1. Copy an existing `work/*.html` to `work/<slug>.html`.
2. `<head>`: `<title>`, `meta description`, `og:title`, `og:description`, the `Article` JSON-LD
   (`headline`, `description`, `about`, dates).
3. Cover: eyebrow, `h1`, lead, `.meta-row`, `.stats` (verified numbers only).
4. Rewrite each beat. Keep the "My contribution / The wider team" split honest.
5. Update everything listed under *Case studies* above, and make a 1200 x 630 share image.

### Add a homepage section

1. Duplicate a top-level `<section id="..." aria-labelledby="...-h">` inside `<main>`.
2. Add a matching `.nav` link in the sidebar, in the same position.
3. Add the id to `scenes` and `pops`.
4. Add it to `llms.txt` under Sections.

### Rename a section

The label appears in the sidebar nav, the `.sec-title`, the `.eyebrow`, `llms.txt`, the README and any card
or button text that names it. Keep the `id` unless clean URLs are explicitly wanted.

### Change the accents

Edit `pops`, `vivid`, the `:root` defaults (`--accent`, `--pop`, the `@property --pop` initial value) and
the two `radial-gradient` washes on `body`. On case studies, edit `:root`. Re-check contrast.

### Self-host the fonts

Replace the Google Fonts `<link>`s on each page with `@font-face` rules pointing at `assets/fonts/`:
Archivo (500 to 800) and Inter (400 to 600). The font stacks already fall back to Helvetica and Arial.

---

### The blog (`/blog/`)

- **Static, generated.** `scripts/build-blog.mjs` reads `blog-src/posts.json` and `blog-src/posts/<slug>.html`
  and writes plain HTML into `blog/`. It also rewrites the blocks between `<!-- blog:start -->` and
  `<!-- blog:end -->` in `sitemap.xml` and `llms.txt`, and between `<!-- blog-latest:start -->` and
  `<!-- blog-latest:end -->` in `index.html`. Never edit inside those markers or inside `blog/` by hand.
  After any blog change run `npm run blog`; running it twice gives no diff.
- **Publishing.** Follow `BLOG-PUBLISHING.md`. Only `"status": "published"` articles appear anywhere
  (archive, search, tags, related, RSS, sitemap, `llms.txt`, homepage). Drafts produce no page.
- **Never invent articles.** No sample posts, fake dates, engagement numbers or sources. An article is
  written from the owner's own experience or material they supply. While there are no published
  articles, `/blog/` shows the "Something worth reading is on its way." empty state (with Bolt), is `noindex`,
  and the homepage section and sitemap entries don't exist. All of that switches on by itself.
- **URLs.** Archive `/blog/`, `/blog/page/N/` (8 per page, newest first, each with its own canonical),
  articles `/blog/<slug>/`. Filters and search use `/blog/?q=&category=&tag=&page=`: handled in the browser by
  `archive.js`, `noindex`, canonical `/blog/`, never in the sitemap. Every card and pager link is a real `<a>`,
  so the blog works without JavaScript.
- **Categories** are fixed in `posts.json` (six). One per article, 2 to 5 tags. Add a category only when
  several articles need it.
- **Search** runs in the browser against `blog/search-index.json` (metadata, headings and top topic terms,
  never bodies), loaded on first use. 2-character minimum, 475 ms pause before suggestions, 5 suggestions,
  ranked title, tags, category, keywords, headings, description, topic terms. It is not AI search; don't call it that.
- **Article template** (in the generator): breadcrumb, reading progress bar, header with one h1, optional
  cover, table of contents (3+ H2 and 600+ words; sticky on desktop, collapsible on phones), body, tags,
  Share on LinkedIn, Copy link, Back to Blog, author card, up to 3 related articles, previous/next.
  `BlogPosting` and `BreadcrumbList` JSON-LD. Reading time is 220 words per minute, rounded up.
- **Accent.** The blog uses the Experience blue (`#5b84ff`), and so does `#latest` on the homepage.
- **Mascot.** The empty state and the no-results states reuse `assets/illustrations/bolt-*.svg`. Don't
  put Bolt on article pages.

### The Tools page (`/tools/`)

- Hand-written (not generated), styled with the blog's stylesheet (`/assets/blog/blog.css`) and the site menu.
- No tools exist yet. The page says the first ones (a redirect checker and an SSL checker) are being built.
  Don't list a tool, a feature or a result before it exists.
- When a tool ships: put it at `/tools/<name>/index.html`, replace the `.empty` section with a card per tool,
  remove `<meta name="robots" content="noindex">`, and add `/tools/` and the tool to `sitemap.xml` and `llms.txt`.
- The site is static: a tool can only do what a browser can. Browsers can't read another site's redirect
  chain or certificate (cross-origin rules), so redirect and SSL checkers need a small server-side function
  or a third-party API. Agree that with the owner before building one, and never put an API key in the page.
- The blog generator lives in `scripts/`, not `tools/`; `_redirects` hides `/scripts/*`.

## Going live and updating

- Hosting is **Sevalla**, connected to this repository, auto-deploying on every push to `main`.
  Don't change hosting or build configuration unless the owner asks.
- `package.json` must stay: without it Sevalla's build fails with
  `npm error enoent Could not read package.json`.
- After pushing, the owner confirms the deployment in Sevalla. Don't claim the live site has
  updated unless you've seen it.
- SEO set-up and the manual Search Console step are in `DEPLOYMENT-NOTES.md`.
- Never ask for passwords, tokens or API keys. The site has no secrets.

---

## Rules that keep it from breaking

- **Desktop layout is finished; mobile lives in the media query.** Each page ends its `<style>` with
  `@media (max-width:900px){ ... }`. The homepage also has a `901px to 1200px` block for mid widths.
- **No `background-attachment:fixed` and no `backdrop-filter` under 900px.** Both freeze scrolling on
  some Android devices.
- **`overflow-x:clip`, not `hidden`, on `html` and `body`.**
- **Keep the accessibility layer:** `.skip` links, `:focus-visible` rings (including on `summary`),
  `aria-current` in the nav, `aria-labelledby` on sections, the tab semantics in the explorer, the
  `aria-live` status, the `sr-only` "(opens in a new tab)" hints and every `prefers-reduced-motion` block.
  Anything new that moves needs a reduced-motion fallback.
- **One `<h1>` per page.** Sections use `<h2>`, cards and sub-blocks `<h3>`, and credentials `<h4>`.
- **`rel="noopener"` on every `target="_blank"` link.**
- **No dependencies.** No framework, no CDN script, no backend, no database, no Node server.
  `package.json` stays dependency-free.
- **External links open in a new tab** (`target="_blank" rel="noopener"` plus the sr-only hint), and so does the résumé PDF.
- **The headline lock holds** (see above).
- **Every indexable page has valid JSON-LD.**
- **Edit by anchoring on a unique string**, never by line number. Keep diffs small.

---

## Verify by rendering, not by reading the diff

After any change:

1. Serve it: `python3 -m http.server 8000` from the repo root, and open `http://localhost:8000/`.
2. Parse it: `python3 -c "import html.parser,sys; html.parser.HTMLParser().feed(open(sys.argv[1]).read())" <file>`
   for gross breakage. For strict checking, run the Nu HTML Checker (`vnu.jar`, from the npm package `vnu-jar`):
   `java -jar vnu.jar --also-check-svg *.html work/*.html projects/*.html blog/index.html blog/*/index.html` (this includes `contact.html`). The two CSS notes about `@property --pop`
   are known and expected; that's modern CSS the checker doesn't know yet.
3. JSON-LD: extract every `<script type="application/ld+json">` block and run it through a JSON parser.
4. Render at **1440 x 900** and **390 x 844**, full page, and look at it: invisible content, text touching edges,
   anything clipped, the hero diagram covering text.
5. No horizontal scroll: `document.documentElement.scrollWidth === window.innerWidth` at both sizes, and at a
   tablet width such as 1024 x 768. On phones and tablets the page must open at the top, not jump down.
6. Links: every internal `href` resolves, every `#fragment` exists, every case-study card opens the right page,
   and every nav link has a section.
7. Keyboard: Tab reaches the skip link first. Arrow keys move between expertise tabs. Enter or Space opens a
   skill card. On mobile, the hamburger opens the menu and Escape closes it.
8. Reduced motion (emulate `prefers-reduced-motion: reduce`): all content visible without scrolling,
   no rotating words, no diagram animation, no parallax.
9. Console: no errors and no failed requests.
10. Placeholder sweep:
    `grep -rniE "Your Name|Em-Dash Ipsum|Placeholder Co|example\.com|yoursite\.com|your-handle|\[ask:|20XX" --include=*.html --include=*.txt --include=*.xml .`
    returns nothing.
11. `git diff --check` is clean.

Report what you checked, one line each. "It should work" is not a check.

---

## Working with the owner

- Say which files you'll touch before touching them.
- Ask before deleting anything, before changing the section list or the accent system, and before
  adding any fact about the owner that isn't in *Content rules*.
- Commit and push only when asked. Push to this fork's `main`, never to the upstream template repository.

## If you only remember four things

1. Never invent a fact, a metric or a link. Use the verified list above.
2. Blog changes go through `blog-src/` and `npm run blog`, never `blog/` by hand.
3. Every page change brings its homepage card, `llms.txt` line, share image and sitemap entry with it.
4. Render it at desktop and phone and look, before you say it's done.

Template: Portfolio Starter, MIT licensed (see `LICENSE`).
