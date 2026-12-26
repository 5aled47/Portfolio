# WordPress URI dictionary: how each address is used by the scanner

The owner supplied a 270-address WordPress URI dictionary (14 categories). This file records what the
scanner does with each group and why, so later changes keep the same rules:

1. **Only public addresses.** Anything that needs a login (the dashboard, `/wp-admin/*.php`, private REST
   routes) is never requested: a logged-out visitor only gets the login form or an error, which says nothing new.
2. **One request per kind of page.** Addresses that return the same page, or run the same plugins, form a
   group. The first working member is read and the rest are skipped. A fall-back member is tried only when
   the first one fails.
3. **No guessing pages.** Content pages come only from links the site itself publishes (home page links,
   the RSS feed, `robots.txt`, the sitemap), so the scanner never requests pages that do not exist.
4. **Nothing that changes state.** No form posts, no cron runs, no cart actions, no installer or upgrade screens.
5. **Proof, not status codes.** A file only counts when its own content matches (a readme's `Stable tag`,
   a sitemap's `<urlset>`, a log's `PHP Warning:`). An HTTP 200 alone proves nothing.

Step names: **start** = `discover.js`, **surface/exposure** = `exposure.js`, **pages** = `pages.js`,
**components** = `components.js`.

## Groups that are read

| Group | Addresses from the dictionary | What the scanner does |
|---|---|---|
| Login page | `/wp-login.php`, `/wp-admin/`, `/login/` | One page. `wp-login.php` first: logged out, `/wp-admin/` and `/login/` only redirect to it (WordPress core sends `/login` and `/admin` there). Only when it shows no form, and did not refuse the scanner, are `/wp-admin/` then `/login/` followed, because a hidden-login plugin may still be reached that way. The page's plugin files (security, CAPTCHA, two-factor) are read with no extra request. (surface) |
| REST index | `/wp-json/`, `/?rest_route=/` | One index. `?rest_route=/` is the same index without pretty permalinks, so it is tried only when `/wp-json/` gives neither the index nor a WordPress refusal. (start) |
| Feed | `/feed/`, `/?feed=rss2`, `/feed/rss/`, `/feed/rss2/`, `/feed/atom/`, `/comments/feed/` | One feed: `/feed/`, with `?feed=rss2` as the fall-back. The others are the same data in another format. The feed gives the core version and a real single-post address. (start) |
| robots.txt | `/robots.txt` | Always read (one small file): it names the sitemap, so no sitemap address is guessed. Plugin folders in its rules and Yoast's signature are evidence. (pages) |
| Sitemap | `/wp-sitemap.xml`, `/sitemap_index.xml`, `/sitemap.xml`, `/post-sitemap.xml`, `/page-sitemap.xml`, `/product-sitemap.xml`, … | Read only when the home page links leave fewer than three kinds of page. The address comes from `robots.txt` first, otherwise `wp-sitemap.xml`, then `sitemap_index.xml`, then `sitemap.xml`, stopping at the first real sitemap. From an index, one child only (the pages sitemap). (pages) |
| Single post | `/hello-world/`, `/?p=1`, blog posts | The newest post from the feed: comments, sharing and related-post plugins load there. `/hello-world/` and `?p=1` are not guessed. (pages) |
| Contact | `/contact/`, `/contact-us/`, `/request-a-quote/`, `/get-a-quote/`, `/quote/`, `/contact-sales/`, `/request-demo/` | One page, if the site links to one: form plugins. (pages) |
| Shop | `/shop/`, `/store/`, `/products/`, `/product/`, `/product-category/`, `/product-tag/` | One page: e-commerce plugins and their add-ons. (pages) |
| Account | `/my-account/`, `/account/`, `/register/`, `/signup/`, `/members/`, `/membership/`, `/profile/`, `/dashboard/` | One page: membership and account plugins. Only a logged-out view is read. (pages) |
| Booking | `/book/`, `/booking/`, `/appointments/`, `/schedule/`, `/reservations/` | One page: booking plugins. (pages) |
| Cart | `/cart/`, `/basket/`, `/checkout/` | Read only if the first four kinds are not all found (four pages per scan at most): payment plugins. A plain GET; nothing is added to the cart. (pages) |
| Events, community, donations | `/events/`, `/webinars/`, `/forum/`, `/forums/`, `/community/`, `/tickets/`, `/donate/` | Same rule, lower priority. (pages) |
| Back-end plugins | `/wp-content/plugins/{wordfence, better-wp-security, updraftplus, duplicator, wp-mail-smtp, advanced-custom-fields, redirection, akismet}/` | These rarely load on public pages, so their `readme.txt` is read (a folder address proves nothing: most servers answer 403 or an empty page whether or not it exists). Skipped when the plugin is already found, and, when the REST index is public, for plugins that would have shown their REST namespace. Probing stops when the first three are all refused. A readme read here is not read again by the components step. The dictionary's `ithemes-security` is not a real plugin folder; that plugin lives in `better-wp-security`. (pages) |
| Front-end plugins | `/wp-content/plugins/{woocommerce, elementor, wordpress-seo, all-in-one-seo-pack, wp-rocket, contact-form-7, jetpack, litespeed-cache, wpforms-lite}/` | Not probed blindly: when active, they load files or print their own marker on the pages above, which is stronger evidence than a readme. |
| Sensitive files already checked | `/.env`, `/.git/config`, `/wp-config.php.bak`, `.old`, `.save`, `/wp-config.txt`, `/debug.log`, `/error_log`, `/phpinfo.php`, `/info.php`, `/wp-content/debug.log`, `/database.sql`, `/dump.sql`, `/backup.sql`, `/wp-admin/install.php`, `/wp-content/uploads/`, `/wp-content/plugins/`, `/readme.html`, `/xmlrpc.php`, `/wp-json/wp/v2/users`, `/settings`, `/plugins` | Unchanged (exposure and surface). |
| Sensitive files added | `/installer.php` (Duplicator leftover), `/error.log`, `/.htpasswd`, `/.DS_Store`, `/wp-content/backups/`, `/wp-content/backup/`, `/backups/`, `/backup/` | Added to exposure, each with its own content signature (Duplicator page text, PHP log lines, password-hash format, the `.DS_Store` magic bytes, an "Index of" listing). |

## Addresses that are not requested

| Addresses | Reason |
|---|---|
| `/wp-admin/options-general.php`, `plugins.php`, `themes.php`, `users.php`, `tools.php`, `network/`, `user/`, `async-upload.php` | Need a login. Logged out they redirect to the login page, which is read once already. |
| `/wp-cron.php` | Runs the site's scheduled tasks. Reported as "not requested on purpose". |
| `/wp-mail.php` | Makes WordPress check the post-by-email mailbox (changes state). |
| `/wp-comments-post.php`, `/wp-admin/admin-post.php` | Form endpoints. A GET does nothing useful, and they are built for POST. |
| `/wp-admin/admin-ajax.php` | Answers `0` to logged-out GETs: no information. |
| `/wp-admin/load-scripts.php`, `load-styles.php` | Concatenate core files on demand and have a known denial-of-service history (CVE-2018-6389). Not worth the load on the site. |
| `/wp-admin/upgrade.php`, `/install.php` (root) | The database upgrade screen, and a guessed installer name. The real installer (`/wp-admin/install.php`) is already checked. |
| `/wp-signup.php`, `/wp-activate.php` | Multisite-only, and redirect elsewhere on single sites. Multisite is detected from the home page and REST index. |
| `/wp-links-opml.php` | Lists the old Links Manager blogroll; nothing security-related. |
| `/wp-config.php`, `/wp-config-backup.php`, `/wp-includes/version.php` | Run as PHP, so they return an empty page. A `.php` backup can't leak its source. |
| `/wp-content/`, `/wp-content/themes/`, `/wp-content/mu-plugins/`, `/wp-includes/`, `/wp-includes/js/`, `/wp-includes/css/` | Folder addresses: an empty page or 403 on almost every site. The plugins and uploads listings already show whether listings are on. |
| `/license.txt`, `/wp-emoji-release.min.js` | No version or plugin information (the emoji script also lives under `/wp-includes/js/`, not the root). |
| `/wp-json/wp/v2/posts`, `pages`, `media`, `comments`, `categories`, `tags`, `types`, `taxonomies`, `statuses`, `search`, `block-types`, `themes`, `oembed/1.0/embed`, `wp-site-health/v1` | Public content or routes that need a login. Plugins appear as namespaces in the index, which is already read. |
| `/?s=test` | Search results use the same templates as the pages already read. |
| `/feed/rss/`, `/feed/rss2/`, `/feed/atom/`, `/comments/feed/` | Same data as `/feed/`. |
| `/post-sitemap.xml`, `/category-sitemap.xml`, `/tag-sitemap.xml`, `/author-sitemap.xml`, `/product_cat-sitemap.xml` | Children of the sitemap index; only the pages child is read. |
| About, services, pricing, FAQ, team, careers, legal pages and the other content addresses | Content pages that load the theme and site-wide plugins, already seen on the home page. They are never guessed: a page is read only when the site links to it and it belongs to a kind not yet read. |
| `/sample-page/`, `/uncategorized/`, `/category/uncategorized/`, `/?page_id=2`, `/category/`, `/tag/`, `/author/` | Default or archive content. No plugin information, and author archives are already checked through `?author=1`. |
| `/logout/`, `/log-out/`, `/forgot-password/`, `/lost-password/`, `/reset-password/`, `/change-password/` | Account actions. Logging out or password flows are not a scanner's business. |
| `/.git/` (folder), `/.htaccess`, `/web.config` | `.git/HEAD` and `.git/config` already prove an exposed repository. Apache and IIS refuse `.htaccess` and `web.config` by default, and their content would only show rewrite rules. |
| `/composer.json`, `/composer.lock`, `/package.json`, `/package-lock.json`, `/wp-content/uploads/debug.log` | Rarely in a WordPress web root (Bedrock-style setups keep them outside it). Low return for a request on every scan. |
| `/api/`, `/api/v1/`, `/graphql/`, `/health/`, `/status/`, `/staging/`, `/test/`, `/dev/`, `/old/`, `/archive/`, `/maintenance/`, `/coming-soon/` | Guessed addresses, not WordPress-specific. A staging copy would be a separate site to scan on its own. |
| `/manifest.json`, `/browserconfig.xml`, `/humans.txt`, `/ads.txt`, `/security.txt`, `/.well-known/security.txt` | Site-wide files with no plugin or WordPress security information. |

## Request cost

The pages step makes 1 request for `robots.txt`, 0–3 for the sitemap, up to 4 pages (redirects count) and
0–8 readme probes. On a typical site that is about 6–12 requests, against a budget of 46. The login
fall-back adds requests only when `wp-login.php` has no form. The REST and feed fall-backs add one each,
and only when the usual address fails.
