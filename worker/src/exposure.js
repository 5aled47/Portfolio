/* Step 2a ("exposure"): a fixed, short list of well-known sensitive paths, never a crawl.
   Rules:
   - A finding needs the file's own content signature (or magic bytes), never just "HTTP 200": many sites
     answer 200 for every address. Bodies are read in small ranged requests and never returned or stored:
     only which signature matched.
   - First, a baseline request for a random address that cannot exist. If the site refuses that as well
     (403, 401, 429, firewall challenge), a refusal on a sensitive path proves nothing: "not verified".
     If the baseline is a normal 404 and the sensitive path gets 401/403, the server deliberately denies
     it: "passed (access refused)".
   Step 2b ("surface"): REST users, author archives, admin REST routes, the login page, XML-RPC, readme. */
import { safeFetch, pool } from './net.js';
import { pass, issue, warn, info, notVerified, na, mask, refusal, blanketRefusal, REF } from './findings.js';
import { restUrl, assetRefs } from './discover.js';

const ROOT = 'root', BASE = 'base';
/* A wp-config copy is raw PHP: it starts with <?php, is not an HTML page, and defines at least two DB_ settings. */
const WPCONFIG = { test: t => /^\s*<\?php/.test(t) && !/<html|<body/i.test(t) && (t.match(/define\s*\(\s*['"]DB_(?:NAME|USER|PASSWORD|HOST)['"]/g) || []).length >= 2 };
const ENV = /^(?:\s*#.*\n)*\s*[A-Z][A-Z0-9_]{2,}\s*=.*\n(?:.*\n)*?\s*[A-Z][A-Z0-9_]{2,}\s*=/m;
const PHPLOG = /PHP (?:Notice|Warning|Fatal error|Deprecated|Parse error):/;
const SQL = /CREATE TABLE|INSERT INTO|-- MySQL dump|-- MariaDB dump/;
const PHPINFO = /<title>(?:PHP \d[^<]*|phpinfo\(\))<\/title>|class="e">PHP Version/i;
const MAGIC = {
  ZIP: b => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
  GZIP: b => b[0] === 0x1f && b[1] === 0x8b,
  VIMSWAP: b => b[0] === 0x62 && b[1] === 0x30 && b[2] === 0x56 && b[3] === 0x49,   // "b0VI"
  DSSTORE: b => b[0] === 0 && b[1] === 0 && b[2] === 0 && b[3] === 1 && b[4] === 0x42 && b[5] === 0x75 && b[6] === 0x64 && b[7] === 0x31   // \0\0\0\1 "Bud1"
};
const MAGIC_LEN = { DSSTORE: 8 };
/* [id, where, path, signature, severity, title] (path may be a function of the host) */
export const FILES = [
  ['wpconfig-bak', BASE, 'wp-config.php.bak', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-old', BASE, 'wp-config.php.old', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-orig', BASE, 'wp-config.php.orig', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-save', BASE, 'wp-config.php.save', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-tilde', BASE, 'wp-config.php~', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-txt', BASE, 'wp-config.txt', WPCONFIG, 'critical', 'wp-config.php copy is downloadable'],
  ['wpconfig-swp', BASE, '.wp-config.php.swp', 'VIMSWAP', 'high', 'Editor swap file of wp-config.php is downloadable'],
  ['env', ROOT, '.env', ENV, 'critical', 'Environment file (.env) is downloadable'],
  ['env-local', ROOT, '.env.local', ENV, 'critical', 'Environment file (.env.local) is downloadable'],
  ['env-production', ROOT, '.env.production', ENV, 'critical', 'Environment file (.env.production) is downloadable'],
  ['git-head', ROOT, '.git/HEAD', /^ref:\s*refs\/heads\/[\w./-]+\s*$/m, 'high', 'Git repository is exposed (.git/HEAD)'],
  ['git-config', ROOT, '.git/config', /^\[core\]/m, 'high', 'Git repository is exposed (.git/config)'],
  ['svn', ROOT, '.svn/entries', /^\d+\s*\n(?:\s*\n)?dir\s*\n/m, 'high', 'Subversion metadata is exposed (.svn)'],
  ['debug-log', BASE, 'wp-content/debug.log', PHPLOG, 'high', 'WordPress debug log is public'],
  ['debug-log-root', ROOT, 'debug.log', PHPLOG, 'high', 'Debug log is public'],
  ['error-log', ROOT, 'error_log', PHPLOG, 'medium', 'PHP error log is public'],
  ['phpinfo', ROOT, 'phpinfo.php', PHPINFO, 'high', 'phpinfo() page is public'],
  ['info-php', ROOT, 'info.php', PHPINFO, 'high', 'phpinfo() page is public'],
  ['sql-backup', ROOT, 'backup.sql', SQL, 'critical', 'Database dump is downloadable'],
  ['sql-dump', ROOT, 'dump.sql', SQL, 'critical', 'Database dump is downloadable'],
  ['sql-db', ROOT, 'database.sql', SQL, 'critical', 'Database dump is downloadable'],
  ['zip-backup', ROOT, 'backup.zip', 'ZIP', 'critical', 'Backup archive is downloadable'],
  ['zip-site', ROOT, 'wordpress.zip', 'ZIP', 'high', 'Site archive is downloadable'],
  ['zip-host', ROOT, h => h.replace(/^www\./, '') + '.zip', 'ZIP', 'critical', 'Backup archive is downloadable'],
  ['tar-backup', ROOT, 'backup.tar.gz', 'GZIP', 'critical', 'Backup archive is downloadable'],
  ['server-status', ROOT, 'server-status', /<title>Apache Status<\/title>|Apache Server Status for/i, 'medium', 'Apache server-status page is public'],
  ['phpmyadmin', ROOT, 'phpmyadmin/', /<title>phpMyAdmin|pma_username|phpMyAdmin\s*<\/title>/i, 'medium', 'phpMyAdmin login is public'],
  ['adminer', ROOT, 'adminer.php', /<title>[^<]*Adminer<\/title>|adminer\.org/i, 'medium', 'Adminer database tool is public'],
  ['installer', BASE, 'wp-admin/install.php', /id=["']setup["'][^>]*>|five-minute WordPress installation|Select a default language/i, 'critical', 'WordPress installer is open'],
  ['dirlist-uploads', BASE, 'wp-content/uploads/', /<title>Index of \/|<h1>Index of \//i, 'low', 'Directory listing is on (uploads)'],
  ['dirlist-plugins', BASE, 'wp-content/plugins/', /<title>Index of \/|<h1>Index of \//i, 'medium', 'Directory listing is on (plugins)'],
  /* added from the URI dictionary: leftovers that are both common and serious */
  ['dup-installer', ROOT, 'installer.php', { test: t => /duplicator/i.test(t) && /<form|archive|installer/i.test(t) && !/<meta[^>]+generator[^>]+WordPress/i.test(t) }, 'critical', 'Duplicator installer is left on the server'],
  ['error-log-dot', ROOT, 'error.log', PHPLOG, 'medium', 'PHP error log is public'],
  ['htpasswd', ROOT, '.htpasswd', /^[\w.@-]{1,64}:(?:\$apr1\$|\$2[aby]\$|\{SHA\}|\$[156]\$)/m, 'high', 'Password file (.htpasswd) is downloadable'],
  ['ds-store', ROOT, '.DS_Store', 'DSSTORE', 'low', 'macOS .DS_Store file is public'],
  ['dirlist-backups', BASE, 'wp-content/backups/', /<title>Index of \/|<h1>Index of \//i, 'high', 'Directory listing is on (wp-content/backups)'],
  ['dirlist-backup', BASE, 'wp-content/backup/', /<title>Index of \/|<h1>Index of \//i, 'high', 'Directory listing is on (wp-content/backup)'],
  ['dirlist-root-backups', ROOT, 'backups/', /<title>Index of \/|<h1>Index of \//i, 'high', 'Directory listing is on (/backups)'],
  ['dirlist-root-backup', ROOT, 'backup/', /<title>Index of \/|<h1>Index of \//i, 'high', 'Directory listing is on (/backup)']
];

const WHY = {
  wpconfig: ['wp-config.php holds the database name, user and password and the site\u2019s secret keys. A copy with another extension is not run as PHP, so the server sends its source code to anyone.', 'Delete the file now, then change the database password and generate new keys and salts (the session cookies of every user become invalid).'],
  swp: ['An editor swap file contains the text of the file being edited, here wp-config.php with the database password.', 'Delete the swap file, then change the database password and the keys and salts.'],
  env: ['.env files usually hold database passwords and API keys.', 'Delete it or block dotfiles at the server, then rotate every secret it contained.'],
  vcs: ['Version-control metadata can let anyone rebuild the site\u2019s source code and its history, including secrets ever committed.', 'Block access to /.git/ and /.svn/ at the server (nginx: location ~ /\\.(git|svn) { deny all; }) or remove the folders from the web root.'],
  log: ['Logs reveal file paths, plugin names and sometimes personal data or queries.', 'Delete the log, set WP_DEBUG_LOG to a path outside the web root (or turn it off) and block *.log files.'],
  phpinfo: ['phpinfo() shows the PHP version, modules, paths and environment variables, which can include secrets.', 'Delete the file.'],
  sql: ['A database dump contains every user, password hash, order and setting.', 'Delete it immediately. Treat the data as leaked: reset passwords and check whether personal data must be reported.'],
  archive: ['A backup archive contains the whole site, including wp-config.php.', 'Delete it and store backups outside the web root. Then change the database password and the keys and salts.'],
  status: ['server-status lists every request being served, including client addresses and URLs.', 'Restrict it to localhost (Require local) or turn off mod_status.'],
  dbtool: ['A public database tool is a constant target for password guessing against the database.', 'Remove it, or restrict it by IP address or VPN and use your host\u2019s panel instead.'],
  install: ['The installer lets anyone set up WordPress here and take over the site (and run code on the server).', 'Finish the installation immediately or remove the files until you are ready.'],
  dirlist: ['Directory listings show every file, including old backups and plugin versions.', 'Turn listings off (Apache: Options -Indexes; nginx: autoindex off).'],
  duplicator: ['A Duplicator installer left after a migration can let anyone run the installer again, overwrite the site or read its database settings.', 'Delete installer.php and the matching archive (Duplicator \u2192 Tools \u2192 Remove Installation Files).'],
  htpasswd: ['The file lists the usernames and password hashes that protect part of the site; hashes can be cracked offline.', 'Move it outside the web root, block dotfiles at the server (nginx serves them unless told not to) and change those passwords.'],
  dsstore: ['A .DS_Store file lists the names of the files in a folder, which can reveal backups or private files.', 'Delete it and block dotfiles at the server.']
};
const whyFor = id => id.startsWith('wpconfig-swp') ? WHY.swp : id.startsWith('wpconfig') ? WHY.wpconfig : id.startsWith('env') ? WHY.env
  : /^(git|svn)/.test(id) ? WHY.vcs : /log/.test(id) ? WHY.log : /phpinfo|info-php/.test(id) ? WHY.phpinfo : id.startsWith('sql') ? WHY.sql
  : /^(zip|tar)/.test(id) ? WHY.archive : id === 'server-status' ? WHY.status : /phpmyadmin|adminer/.test(id) ? WHY.dbtool : id === 'installer' ? WHY.install
  : id === 'dup-installer' ? WHY.duplicator : id === 'htpasswd' ? WHY.htpasswd : id === 'ds-store' ? WHY.dsstore : WHY.dirlist;

const randomPath = () => 'kb-scan-' + Math.random().toString(36).slice(2, 10) + '.txt';

/* What a refusal on this path means, given the baseline. */
function refusedResult(id, cat, title, r, baseline) {
  const ref = refusal(r);
  if (ref) return notVerified(id, cat, title, { description: ref.text + ' The result could not be established.', evidence: [`HTTP ${r.status}`, { rate_limited: 'Rate limited', challenge: 'Firewall or bot-challenge page', server_error: 'Server error' }[ref.kind]] });
  if (r.status === 401 || r.status === 403) {
    if (blanketRefusal(baseline)) return notVerified(id, cat, title, { description: `The site answered HTTP ${r.status}, but it also refuses an address that cannot exist (HTTP ${baseline ? baseline.status : '?'}), so this shows the scanner is blocked, not that this path is protected.`, evidence: [`HTTP ${r.status}`, `Baseline: HTTP ${baseline ? baseline.status : 'no answer'}`] });
    return 'denied';
  }
  return null;
}

export async function probeFile(ctx, origin, base, host, f, baseline) {
  const [id, where, p, sig, sev, title] = f;
  const path = typeof p === 'function' ? p(host) : p;
  const url = (where === ROOT ? origin + '/' : base) + path;
  const magic = typeof sig === 'string' ? MAGIC[sig] : null;
  const label = path;
  try {
    const ml = magic ? (MAGIC_LEN[sig] || 4) : 0;
    const r = await safeFetch(ctx, url, { follow: 0, maxBytes: magic ? ml : 24 * 1024, wantBytes: !!magic, headers: { range: magic ? `bytes=0-${ml - 1}` : 'bytes=0-24575' }, accept: '*/*', timeout: 7000 });
    const ok = r.status === 200 || r.status === 206;
    const hit = ok && (magic ? magic(r.bytes || []) : sig.test(r.text));
    if (id === 'installer' && ok && /already installed/i.test(r.text)) return pass(id, 'exposure', 'WordPress installer is locked', { evidence: ['install.php reports "already installed"'], method: 'Content signature' });
    if (hit) {
      const [why, fix] = whyFor(id);
      return issue(id, 'exposure', title, sev, { url, confidence: 'confirmed', method: magic ? 'First 4 bytes (ranged GET)' : 'Content signature (first 24 KB, ranged GET)',
        evidence: [magic ? `File starts with the ${sig === 'VIMSWAP' ? 'Vim swap' : sig} signature` : `Response matches the content signature of ${path}`, 'Content was not stored or shown'],
        description: `${url} is publicly readable.`, why, remediation: fix, references: [REF.hardening] });
    }
    const refused = refusedResult(id, 'exposure', `${label}: not verified`, r, baseline);
    if (refused === 'denied') return pass(id, 'exposure', `${label}: access refused`, { evidence: [`HTTP ${r.status}`, `Baseline (random address): HTTP ${baseline.status}`], description: 'The server refuses this path specifically, so it is protected whether or not the file exists.' });
    if (refused) return refused;
    if (r.status === 404 || r.status === 410) return pass(id, 'exposure', `${label}: not found`, { evidence: [`HTTP ${r.status}`] });
    if (r.status >= 300 && r.status < 400) return pass(id, 'exposure', `${label}: not served (redirects)`, { evidence: [`HTTP ${r.status}${r.hops[0] && r.hops[0].location ? ' \u2192 ' + r.hops[0].location : ''}`] });
    if (ok) return pass(id, 'exposure', `${label}: not exposed`, { evidence: [`HTTP ${r.status}, but the content is not ${id.startsWith('dirlist') ? 'a directory listing' : magic ? 'that file type' : 'this file'} (the site answers this address with another page)`] });
    return notVerified(id, 'exposure', `${label}: not verified`, { evidence: [`HTTP ${r.status}`], description: 'The answer was neither the file nor a clear refusal.' });
  } catch (e) {
    return notVerified(id, 'exposure', `${label}: not verified`, { description: e.message });
  }
}

export async function baselineFor(ctx, origin) {
  try { return await safeFetch(ctx, `${origin}/${randomPath()}`, { follow: 0, maxBytes: 8192, timeout: 7000 }); } catch { return null; }
}

export async function exposure(ctx, t) {
  const origin = new URL(t.base).origin, base = t.base;
  const baseline = await baselineFor(ctx, origin);
  const results = await pool(FILES, 6, f => probeFile(ctx, origin, base, t.host, f, baseline));
  const checks = [...results];
  if (blanketRefusal(baseline)) checks.unshift(info('scanner-refused', 'exposure', 'The site refuses some automated requests', { evidence: [baseline ? `A random address answered HTTP ${baseline.status}` : 'A random address did not answer'], description: 'A firewall or the server treats the scanner differently from a browser. Checks it refused are marked "not verified", never "passed".' }));
  return { checks };
}

/* ---------------------------------------------------------------------------------------------- */
export async function surface(ctx, t) {
  const loginComps = [], host = t.host;   // (the login task below names the page text t)
  const origin = new URL(t.base).origin, base = t.base, restRoot = t.restRoot;
  const baseline = await baselineFor(ctx, origin);
  const tasks = [];

  /* REST user list */
  tasks.push(async () => {
    const title = 'Public user list (REST API)';
    if (!restRoot) return na('rest-users', 'rest', title, { description: 'No REST API was found.' });
    const url = restUrl(restRoot, 'wp/v2/users?per_page=20&_fields=id,name,slug');
    try {
      const r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 64 * 1024, accept: 'application/json' });
      let list = null; try { list = JSON.parse(r.text); } catch { /* not JSON */ }
      if (r.status === 200 && Array.isArray(list) && list.length && list[0].slug !== undefined) {
        return warn('rest-users', 'rest', 'Author profiles are listed publicly (REST API)', 'low', { url, method: 'GET /wp/v2/users', confidence: 'confirmed',
          evidence: [`${list.length}${list.length === 20 ? '+' : ''} profile${list.length > 1 ? 's' : ''} listed`, 'Slugs (masked): ' + list.slice(0, 5).map(u => mask(u.slug || '', 2, 1)).join(', ')],
          description: 'Anyone can read the IDs, display names and URL slugs of users who have published content. WordPress does this by default. A slug is derived from the login name unless it was changed, so it may help guess login names, but it is not proof of one.',
          why: 'Likely login names make password-guessing a little easier. Strong passwords and two-factor login matter far more.',
          remediation: 'If you prefer, limit the users endpoint to logged-in users (a security plugin setting or a rest_endpoints filter), and give accounts a display slug different from the login name.',
          references: [REF.restUsers, REF.bruteForce] });
      }
      /* a WordPress JSON error ("rest_forbidden", "rest_user_cannot_view", a plugin's "rest_cannot_access"...) is the site itself refusing */
      const wpRefusal = (r.status === 401 || r.status === 403) && /"code"\s*:\s*"rest_[a-z_]+"|"code"\s*:\s*"[a-z_]*(?:forbidden|cannot|disabled|not_logged_in)[a-z_]*"/.test(r.text);
      if (wpRefusal || (r.status === 200 && Array.isArray(list) && !list.length) || r.status === 404) return pass('rest-users', 'rest', 'User list is not public in the REST API', { evidence: [`HTTP ${r.status}${wpRefusal ? ' with a WordPress permission error' : ''}`] });
      const ref = refusedResult('rest-users', 'rest', title + ': not verified', r, baseline);
      if (ref === 'denied') return pass('rest-users', 'rest', 'User list is not public in the REST API', { evidence: [`HTTP ${r.status}`, `Baseline (random address): HTTP ${baseline.status}`] });
      if (ref) return ref;
      return notVerified('rest-users', 'rest', title + ': not verified', { evidence: [`HTTP ${r.status}`], description: 'The answer was not a WordPress user list or a WordPress refusal.' });
    } catch (e) { return notVerified('rest-users', 'rest', title + ': not verified', { description: e.message }); }
  });

  /* author archive enumeration */
  tasks.push(async () => {
    const url = base + '?author=1';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 2048 });
      const loc = r.hops[0] && r.hops[0].location;
      const m = loc && loc.match(/\/author\/([^/?#]+)/);
      if (m) return warn('author-enum', 'rest', 'Author archives reveal user slugs', 'low', { url, method: 'GET /?author=1 (redirect)', confidence: 'confirmed', evidence: [`Redirects to /author/${mask(decodeURIComponent(m[1]), 2, 1)}/`], description: 'Requesting ?author=N redirects to the author\u2019s archive, revealing their slug. WordPress does this by default; the slug may or may not match a login name.', why: 'It is one more way to collect likely login names.', remediation: 'Redirect or block ?author= requests for logged-out visitors (most security plugins offer this).', references: [REF.bruteForce] });
      const ref = refusedResult('author-enum', 'rest', 'Author archive enumeration: not verified', r, baseline);
      if (ref === 'denied') return pass('author-enum', 'rest', 'Author archive requests are refused', { evidence: [`HTTP ${r.status}`, `Baseline (random address): HTTP ${baseline.status}`] });
      if (ref) return ref;
      return pass('author-enum', 'rest', 'Author IDs do not redirect to user slugs', { evidence: [loc ? `Redirects to ${loc}` : `HTTP ${r.status}`] });
    } catch (e) { return notVerified('author-enum', 'rest', 'Author archive enumeration: not verified', { description: e.message }); }
  });

  /* admin-only REST routes must refuse anonymous requests */
  for (const [id, route, title] of [['rest-settings', 'wp/v2/settings', 'Site settings'], ['rest-plugins', 'wp/v2/plugins', 'Plugin management']]) {
    tasks.push(async () => {
      if (!restRoot) return na(id, 'rest', `${title} endpoint`, { description: 'No REST API was found.' });
      const url = restUrl(restRoot, route);
      try {
        const r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 16 * 1024, accept: 'application/json' });
        const open = r.status === 200 && (id === 'rest-settings' ? /"(?:title|admin_email|default_role)"\s*:/.test(r.text) : /"plugin"\s*:\s*"[^"]+\/[^"]+"/.test(r.text));
        if (open) return issue(id, 'rest', `${title} endpoint answers without login`, id === 'rest-settings' ? 'high' : 'critical', { url, confidence: 'confirmed', evidence: [`HTTP 200 with ${id === 'rest-settings' ? 'settings fields' : 'plugin records'}`], description: `${route} returns data to anonymous visitors. It should require an administrator.`, why: 'A plugin or custom code has weakened REST API permissions, which can expose or allow changing site configuration.', remediation: 'Find the code that sets permission_callback to allow everyone (a plugin or theme function) and remove it; update all plugins.' });
        const wpRefusal = /rest_(?:forbidden|cannot|no_route)|rest_disabled/.test(r.text);
        if ((r.status === 401 || r.status === 403) && wpRefusal) return pass(id, 'rest', `${title} endpoint requires login`, { evidence: [`HTTP ${r.status} with a WordPress permission error`] });
        if (r.status === 404) return pass(id, 'rest', `${title} endpoint is not available`, { evidence: ['HTTP 404'] });
        const ref = refusedResult(id, 'rest', `${title} endpoint: not verified`, r, baseline);
        if (ref === 'denied') return pass(id, 'rest', `${title} endpoint refuses anonymous requests`, { evidence: [`HTTP ${r.status}`] });
        if (ref) return ref;
        return notVerified(id, 'rest', `${title} endpoint: not verified`, { evidence: [`HTTP ${r.status}`], description: 'The answer was neither data nor a refusal.' });
      } catch (e) { return notVerified(id, 'rest', `${title} endpoint: not verified`, { description: e.message }); }
    });
  }

  /* login page: observations only. Rate limiting, password policy, MFA enforcement and application
     passwords need a login to check, so they are never reported as missing. */
  tasks.push(async () => {
    let url = base + 'wp-login.php';
    const out = [];
    const isForm = x => x.status === 200 && /id=["']loginform["']|name=["']log["']/.test(x.text);
    try {
      let r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 128 * 1024 });
      /* /wp-admin/ and /login/ lead to the same form when wp-login.php works, so they are only tried when it
         shows no form and did not refuse the scanner: a hidden-login plugin may answer one of them. */
      let moved = null;
      if (!isForm(r) && !refusal(r) && r.status !== 401 && r.status !== 403 && r.status !== 429) {
        for (const alt of [base + 'wp-admin/', origin + '/login/']) {
          try {
            const r2 = await safeFetch(ctx, alt, { follow: 3, sameSite: true, maxBytes: 128 * 1024 });
            if (isForm(r2)) { moved = { from: r, at: r2.url }; r = r2; url = r2.url; break; }
          } catch { /* next */ }
        }
      }
      const isLogin = isForm(r);
      if (isLogin) {
        const flat = r.text.replace(/\\\//g, '/');
        const refs = assetRefs(flat, host, null);
        for (const [kind, map] of [['plugin', refs.plugins], ['theme', refs.themes]]) for (const [slug, e] of map) {
          const src = e.own ? `${e.own} file reference${e.own > 1 ? 's' : ''} on the login page` : e.marker ? 'its own HTML marker on the login page' : 'files on another host, referenced on the login page';
          const v = Object.keys(e.vers);
          loginComps.push({ type: kind, slug, detection: e.own || e.marker ? 'high' : 'possible', version: e.genVersion || (v.length === 1 ? v[0] : null),
            versionSource: e.genVersion ? 'its own HTML marker' : v.length === 1 ? '?ver= parameter on its files' : null, versionConfidence: e.genVersion ? 'high' : v.length === 1 ? 'possible' : 'unknown', sources: [src], evidence: [src] });
        }
      }
      if (moved) out.push(info('login-default', 'login', 'The login form is at a custom address', { url, evidence: [`wp-login.php: HTTP ${moved.from.status}`, `Login form found at ${new URL(url).pathname}`], description: 'wp-login.php does not show the form, but the standard /wp-admin/ or /login/ redirect still leads to it.', why: 'Moving the login address cuts automated noise, but it is easy to find this way, so it is not protection on its own.', remediation: 'Rely on strong passwords, two-factor login and failed-attempt limits.', references: [REF.bruteForce] }));
      if (!isLogin) {
        const ref = refusal(r);
        if (ref || r.status === 401 || r.status === 403) out.push(info('login-default', 'login', 'The default login page refuses the scanner', { evidence: [`HTTP ${r.status}`], description: ref ? ref.text : 'wp-login.php answered with a refusal. It may be restricted by IP address or protected by a firewall; the scanner cannot tell which.' }));
        else out.push(info('login-default', 'login', 'The login form is not at the default address', { evidence: [r.hops.length ? `Redirects to ${r.hops[r.hops.length - 1].location}` : `HTTP ${r.status}`], description: 'wp-login.php does not show the standard form (moved, renamed or protected).' }));
        out.push(notVerified('login-protection', 'login', 'Login protection', { description: 'The login form could not be inspected. Rate limiting, password policy and two-factor enforcement can\u2019t be checked without logging in in any case.' }));
        return out;
      }
      if (!moved) out.push(info('login-default', 'login', 'Default login page is reachable', { url, description: 'wp-login.php shows the standard WordPress login form. This is normal and not a weakness by itself.', why: 'Bots try passwords against this address constantly, so strong passwords, two-factor login and failed-attempt limits matter.', remediation: 'Use strong unique passwords and two-factor login; limit failed attempts. Moving the login address cuts noise but is not protection on its own.', references: [REF.bruteForce] }));
      const t = r.text;
      const challenge = /g-recaptcha|recaptcha\/api\.js|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com|captcha/i.test(t);
      const mfa = /wfls|two-factor|two_factor|wp-2fa|miniorange|duo_|itsec-2fa|google-authenticator|wordfence-ls/i.test(t);
      if (challenge) out.push(info('login-challenge', 'login', 'The login form shows a CAPTCHA or challenge', { url, confidence: 'high' }));
      else out.push(info('login-challenge', 'login', 'No CAPTCHA on the login form', { url, description: 'No visible bot challenge. That is common and not a weakness by itself: failed-attempt limits work invisibly and cannot be checked from outside.', references: [REF.bruteForce] }));
      if (mfa) out.push(info('login-mfa', 'login', 'A two-factor login plugin is detected', { url, confidence: 'possible', description: 'The login page loads a two-factor plugin. Whether it is enforced for every account can only be checked in the dashboard.' }));
      else out.push(notVerified('login-mfa', 'login', 'Two-factor login', { description: 'No two-factor plugin is visible on the login page. Two-factor prompts often appear only after the password, so its absence cannot be confirmed from outside.' }));
      if (/action=register/.test(t)) out.push(warn('registration', 'login', 'Anyone can register an account', 'low', { url, confidence: 'confirmed', evidence: ['The login page links to the registration form'], description: 'Public registration is turned on ("Anyone can register").', why: 'Fine for membership sites, but otherwise it adds accounts an attacker controls. Check that the new-user default role is Subscriber.', remediation: 'If you do not need it, turn off Settings \u2192 General \u2192 Membership.' }));
      else out.push(pass('registration', 'login', 'Public registration is off', { evidence: ['No registration link on the login page'] }));
      const cc = (r.headers.get('cache-control') || '').toLowerCase();
      const cacheHit = /hit/i.test(r.headers.get('cf-cache-status') || '') || /hit/i.test(r.headers.get('x-cache') || '');
      if (cacheHit) out.push(warn('login-cache', 'login', 'The login page was served from a cache', 'low', { url, confidence: 'confirmed', evidence: ['Cache reports a HIT', cc ? 'Cache-Control: ' + cc : ''], description: 'A shared cache served the login page.', why: 'Cached login pages can break nonces and, with some plugins, show one visitor\u2019s data to another.', remediation: 'Exclude wp-login.php and /wp-admin/ from page caching.' }));
      else if (cc && !/no-store|no-cache|private|max-age=0/.test(cc)) out.push(warn('login-cache', 'login', 'The login page allows caching', 'low', { url, confidence: 'possible', evidence: ['Cache-Control: ' + cc], description: 'The Cache-Control header lets shared caches store the login page.', remediation: 'Exclude wp-login.php and /wp-admin/ from page caching.' }));
      else out.push(pass('login-cache', 'login', 'The login page is not cacheable', { evidence: [cc ? 'Cache-Control: ' + cc : 'No caching headers'] }));
      const insecure = (typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : []).filter(c => /^wordpress_test_cookie/i.test(c) && url.startsWith('https:') && !/;\s*secure/i.test(c));
      if (insecure.length) out.push(warn('login-cookie', 'login', 'Login test cookie is not marked Secure', 'low', { url, confidence: 'confirmed', description: 'WordPress sets cookies on the login page without the Secure flag over HTTPS.', why: 'It usually means WordPress does not know it runs on HTTPS (common behind a proxy), so the login cookies may lack Secure too.', remediation: "Make sure is_ssl() is true: set the site URLs to https:// and, behind a proxy, set $_SERVER['HTTPS'] = 'on' when X-Forwarded-Proto is https.", references: [REF.cookies] }));
      return out;
    } catch (e) { return [notVerified('login-default', 'login', 'Login page: not verified', { description: e.message })]; }
  });

  /* XML-RPC: GET, then the read-only system.listMethods call (no login, no pingback is sent) */
  tasks.push(async () => {
    const url = base + 'xmlrpc.php';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 4096 });
      if (!/XML-RPC server accepts POST requests only/i.test(r.text)) {
        if (r.status === 404 || r.status === 405 || r.status === 410) return pass('xmlrpc', 'endpoints', 'XML-RPC is not available', { evidence: [`HTTP ${r.status}`] });
        const ref = refusedResult('xmlrpc', 'endpoints', 'XML-RPC: not verified', r, baseline);
        if (ref === 'denied') return pass('xmlrpc', 'endpoints', 'XML-RPC is blocked', { evidence: [`HTTP ${r.status}`, `Baseline (random address): HTTP ${baseline.status}`] });
        if (ref) return ref;
        if (r.status >= 300 && r.status < 400) return pass('xmlrpc', 'endpoints', 'XML-RPC is not served (redirects)', { evidence: [`HTTP ${r.status}`] });
        return pass('xmlrpc', 'endpoints', 'XML-RPC does not answer', { evidence: [`HTTP ${r.status} without an XML-RPC response`] });
      }
      const out = [];
      let methods = [];
      try {
        const p = await safeFetch(ctx, url, { method: 'POST', follow: 0, maxBytes: 32 * 1024, headers: { 'content-type': 'text/xml' }, accept: 'text/xml',
          body: '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>' });
        methods = [...p.text.matchAll(/<string>([\w.]+)<\/string>/g)].map(m => m[1]);
      } catch { /* listing is optional */ }
      out.push(info('xmlrpc', 'endpoints', 'XML-RPC is enabled', { url, confidence: 'confirmed', evidence: [methods.length ? `${methods.length} methods listed` : 'xmlrpc.php answers'], description: 'xmlrpc.php accepts requests. That is WordPress\u2019s default and not a vulnerability by itself; Jetpack and some apps need it.', remediation: 'If nothing uses it, block xmlrpc.php at the server or with a security plugin.', references: [REF.xmlrpc] }));
      if (methods.includes('system.multicall')) out.push(warn('xmlrpc-multicall', 'endpoints', 'XML-RPC allows several login attempts per request', 'low', { url, confidence: 'confirmed', evidence: ['system.multicall is listed'], description: 'system.multicall lets one request carry many calls, including login attempts.', why: 'It can get around simple per-request login limits. Whether the site limits attempts can\u2019t be checked from outside.', remediation: 'Block XML-RPC if unused, or remove system.multicall with the xmlrpc_methods filter.', references: [REF.xmlrpc] }));
      if (methods.includes('pingback.ping')) out.push(warn('pingback', 'endpoints', 'XML-RPC pingbacks are available', 'low', { url, confidence: 'confirmed', evidence: ['pingback.ping is listed'], description: 'The site will fetch a URL it is given in a pingback.', why: 'Attackers use pingbacks to make WordPress sites send traffic to a victim (DDoS reflection) or to probe addresses.', remediation: 'Remove the pingback.ping method (xmlrpc_methods filter) or block XML-RPC entirely.', references: [REF.xmlrpc] }));
      else if (methods.length) out.push(pass('pingback', 'endpoints', 'XML-RPC pingbacks are disabled', { evidence: ['pingback.ping is not listed'] }));
      return out;
    } catch (e) { return notVerified('xmlrpc', 'endpoints', 'XML-RPC: not verified', { description: e.message }); }
  });

  /* readme.html */
  tasks.push(async () => {
    const url = base + 'readme.html';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 8192 });
      if (r.status === 200 && /<title>WordPress[^<]*ReadMe/i.test(r.text)) return info('readme', 'wordpress', 'WordPress readme.html is public', { url, confidence: 'confirmed', description: 'The default readme file confirms the site runs WordPress. Current releases do not show the version in it.', remediation: 'Optional: delete readme.html after each update or block it at the server.' });
      const ref = refusedResult('readme', 'wordpress', 'readme.html: not verified', r, baseline);
      if (ref && ref !== 'denied') return ref;
      return pass('readme', 'wordpress', 'readme.html is not public', { evidence: [`HTTP ${r.status}`] });
    } catch (e) { return notVerified('readme', 'wordpress', 'readme.html: not verified', { description: e.message }); }
  });

  const results = await pool(tasks, 6, fn => fn());
  const checks = [];
  for (const r of results) Array.isArray(r) ? checks.push(...r) : checks.push(r);
  checks.push(na('wp-cron', 'endpoints', 'wp-cron.php (not requested)', { description: 'Not requested on purpose: loading wp-cron.php runs the site\u2019s scheduled tasks, so a scanner should not call it.' }));
  return { checks, components: loginComps };
}
