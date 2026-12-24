/* Step 2: a fixed, short list of well-known paths, checked with GET (or a small ranged GET), plus the
   REST user list, author archives, the login page and XML-RPC. Never a brute-force crawl: about 30
   target requests. A finding needs the file's own content signature, never just "HTTP 200": many sites
   answer 200 for every address. Sensitive bodies are never returned: only which signature matched. */
import { safeFetch, pool } from './net.js';
import { pass, issue, notVerified, na, mask, REF } from './findings.js';
import { restUrl } from './discover.js';

const ROOT = 'root', BASE = 'base';
/* A wp-config copy is raw PHP: it starts with <?php, is not an HTML page, and defines at least two DB_ settings. */
const WPCONFIG = { test: t => /^\s*<\?php/.test(t) && !/<html|<body/i.test(t) && (t.match(/define\s*\(\s*['"]DB_(?:NAME|USER|PASSWORD|HOST)['"]/g) || []).length >= 2 };
/* [id, where, path, signature regex, severity, title, why, remediation, opts] */
const FILES = [
  ['wpconfig-bak', BASE, 'wp-config.php.bak', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-old', BASE, 'wp-config.php.old', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-save', BASE, 'wp-config.php.save', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-tilde', BASE, 'wp-config.php~', WPCONFIG, 'critical', 'wp-config.php backup is downloadable'],
  ['wpconfig-txt', BASE, 'wp-config.txt', WPCONFIG, 'critical', 'wp-config.php copy is downloadable'],
  ['env', ROOT, '.env', /^(?:\s*#.*\n)*\s*[A-Z][A-Z0-9_]{2,}\s*=.*\n(?:.*\n)*?\s*[A-Z][A-Z0-9_]{2,}\s*=/m, 'critical', 'Environment file (.env) is downloadable'],
  ['git-head', ROOT, '.git/HEAD', /^ref:\s*refs\/heads\/[\w./-]+\s*$/m, 'high', 'Git repository is exposed (.git/HEAD)'],
  ['git-config', ROOT, '.git/config', /^\[core\]/m, 'high', 'Git repository is exposed (.git/config)'],
  ['debug-log', BASE, 'wp-content/debug.log', /PHP (?:Notice|Warning|Fatal error|Deprecated|Parse error):/, 'high', 'WordPress debug log is public'],
  ['error-log', ROOT, 'error_log', /PHP (?:Notice|Warning|Fatal error|Deprecated|Parse error):/, 'medium', 'PHP error log is public'],
  ['phpinfo', ROOT, 'phpinfo.php', /<title>(?:PHP \d[^<]*|phpinfo\(\))<\/title>|class="e">PHP Version/i, 'high', 'phpinfo() page is public'],
  ['info-php', ROOT, 'info.php', /<title>(?:PHP \d[^<]*|phpinfo\(\))<\/title>|class="e">PHP Version/i, 'high', 'phpinfo() page is public'],
  ['sql-backup', ROOT, 'backup.sql', /CREATE TABLE|INSERT INTO|-- MySQL dump|-- MariaDB dump/, 'critical', 'Database dump is downloadable'],
  ['sql-dump', ROOT, 'dump.sql', /CREATE TABLE|INSERT INTO|-- MySQL dump|-- MariaDB dump/, 'critical', 'Database dump is downloadable'],
  ['sql-db', ROOT, 'database.sql', /CREATE TABLE|INSERT INTO|-- MySQL dump|-- MariaDB dump/, 'critical', 'Database dump is downloadable'],
  ['zip-backup', ROOT, 'backup.zip', 'ZIP', 'critical', 'Backup archive is downloadable'],
  ['zip-site', ROOT, 'wordpress.zip', 'ZIP', 'high', 'Site archive is downloadable'],
  ['server-status', ROOT, 'server-status', /<title>Apache Status<\/title>|Apache Server Status for/i, 'medium', 'Apache server-status page is public'],
  ['phpmyadmin', ROOT, 'phpmyadmin/', /<title>phpMyAdmin|pma_username|phpMyAdmin\s*<\/title>/i, 'medium', 'phpMyAdmin login is public'],
  ['installer', BASE, 'wp-admin/install.php', /id=["']setup["'][^>]*>|five-minute WordPress installation|Select a default language/i, 'critical', 'WordPress installer is open'],
  ['dirlist-uploads', BASE, 'wp-content/uploads/', /<title>Index of \/|<h1>Index of \//i, 'low', 'Directory listing is on (uploads)'],
  ['dirlist-plugins', BASE, 'wp-content/plugins/', /<title>Index of \/|<h1>Index of \//i, 'medium', 'Directory listing is on (plugins)']
];

const WHY = {
  wpconfig: ['wp-config.php holds the database name, user and password and the site\u2019s secret keys. A copy with another extension is not run as PHP, so the server sends its source code to anyone.', 'Delete the file now, then change the database password and generate new keys and salts (the session cookies of every user become invalid).'],
  env: ['.env files usually hold database passwords and API keys.', 'Delete it or block dotfiles at the server, then rotate every secret it contained.'],
  git: ['The .git folder can let anyone rebuild the site\u2019s source code and its history, including secrets ever committed.', 'Block access to /.git/ at the server (nginx: location ~ /\\.git { deny all; }) or remove the folder from the web root.'],
  log: ['Logs reveal file paths, plugin names and sometimes personal data or queries.', 'Delete the log, set WP_DEBUG_LOG to a path outside the web root (or turn it off) and block *.log files.'],
  phpinfo: ['phpinfo() shows the PHP version, modules, paths and environment variables, which can include secrets.', 'Delete the file.'],
  sql: ['A database dump contains every user, password hash, order and setting.', 'Delete it immediately. Treat the data as leaked: reset passwords and check whether personal data must be reported.'],
  zip: ['A backup archive contains the whole site, including wp-config.php.', 'Delete it and store backups outside the web root. Then change the database password and the keys and salts.'],
  status: ['server-status lists every request being served, including client addresses and URLs.', 'Restrict it to localhost (Require local) or turn off mod_status.'],
  pma: ['A public phpMyAdmin is a constant target for password guessing against the database.', 'Restrict it by IP address or VPN, or remove it and use your host\u2019s panel.'],
  install: ['The installer lets anyone set up WordPress here and take over the site (and run code on the server).', 'Finish the installation immediately or remove the files until you are ready.'],
  dirlist: ['Directory listings show every file, including old backups and plugin versions.', 'Turn listings off (Apache: Options -Indexes; nginx: autoindex off).']
};
const whyFor = id => id.startsWith('wpconfig') ? WHY.wpconfig : id === 'env' ? WHY.env : id.startsWith('git') ? WHY.git : /log/.test(id) ? WHY.log
  : /php(info)?$|info-php/.test(id) ? WHY.phpinfo : id.startsWith('sql') ? WHY.sql : id.startsWith('zip') ? WHY.zip : id === 'server-status' ? WHY.status
  : id === 'phpmyadmin' ? WHY.pma : id === 'installer' ? WHY.install : WHY.dirlist;

async function probeFile(ctx, origin, base, f) {
  const [id, where, path, sig, sev, title] = f;
  const url = (where === ROOT ? origin + '/' : base) + path;
  const zip = sig === 'ZIP';
  try {
    const r = await safeFetch(ctx, url, { follow: 0, maxBytes: zip ? 4 : 24 * 1024, wantBytes: zip, headers: { range: zip ? 'bytes=0-3' : 'bytes=0-24575' }, accept: '*/*', timeout: 7000 });
    const ok = r.status === 200 || r.status === 206;
    const hit = ok && (zip ? (r.bytes[0] === 0x50 && r.bytes[1] === 0x4b && r.bytes[2] === 0x03 && r.bytes[3] === 0x04) : sig.test(r.text));
    if (id === 'installer' && ok && /already installed/i.test(r.text)) return pass(id, 'exposure', 'WordPress installer is locked', { evidence: ['install.php reports "already installed"'] });
    if (hit) {
      const [why, fix] = whyFor(id);
      return issue(id, 'exposure', title, sev, { url, method: zip ? 'First 4 bytes (ranged GET)' : 'Content signature (first 24 KB)', evidence: [zip ? 'File starts with a ZIP signature' : `Response matches the signature of ${path} (content not stored)`], description: `${url} is publicly readable.`, why, remediation: fix, references: [REF.hardening] });
    }
    return pass(id, 'exposure', `${path} is not exposed`, { evidence: [`HTTP ${r.status}${ok ? ', content does not match' : ''}`] });
  } catch (e) {
    return notVerified(id, 'exposure', `${path}`, { description: e.message });
  }
}

export async function exposure(ctx, t) {
  const origin = new URL(t.base).origin, base = t.base, restRoot = t.restRoot;
  const checks = [];
  const tasks = FILES.map(f => () => probeFile(ctx, origin, base, f));

  /* REST user list */
  tasks.push(async () => {
    if (!restRoot) return na('rest-users', 'rest', 'Public user list (REST API)', { description: 'No REST API was found.' });
    const url = restUrl(restRoot, 'wp/v2/users?per_page=20&_fields=id,name,slug');
    try {
      const r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 64 * 1024, accept: 'application/json' });
      let list = null; try { list = JSON.parse(r.text); } catch { /* not JSON */ }
      if (r.status === 200 && Array.isArray(list) && list.length && list[0].slug !== undefined) {
        return issue('rest-users', 'rest', 'User accounts are listed publicly (REST API)', 'medium', { url, method: 'GET /wp/v2/users',
          evidence: [`${list.length}${list.length === 20 ? '+' : ''} user${list.length > 1 ? 's' : ''} listed`, 'Slugs (masked): ' + list.slice(0, 5).map(u => mask(u.slug || '', 2, 1)).join(', ')],
          description: 'Anyone can read user IDs, display names and "slugs". A slug is the URL form of the login name unless it was changed, so treat it as a likely login name, not a confirmed one.',
          why: 'Knowing valid login names makes password-guessing attacks more effective.', remediation: 'Limit the users endpoint to logged-in users (a security plugin setting, or a small rest_endpoints filter), and make sure every account uses a strong password and two-factor login.',
          references: [REF.restUsers, REF.bruteForce] });
      }
      return pass('rest-users', 'rest', 'User list is not public in the REST API', { evidence: [`HTTP ${r.status}`] });
    } catch (e) { return notVerified('rest-users', 'rest', 'Public user list (REST API)', { description: e.message }); }
  });

  /* author archive enumeration */
  tasks.push(async () => {
    const url = base + '?author=1';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 2048 });
      const loc = r.hops[0] && r.hops[0].location;
      const m = loc && loc.match(/\/author\/([^/?#]+)/);
      if (m) return issue('author-enum', 'rest', 'Author archives reveal user slugs', 'low', { url, method: 'GET /?author=1 (redirect)', evidence: [`Redirects to /author/${mask(decodeURIComponent(m[1]), 2, 1)}/`], description: 'Requesting ?author=N redirects to the author\u2019s archive, revealing their slug (often the login name).', why: 'It is another way to collect likely login names.', remediation: 'Redirect or block ?author= requests for logged-out visitors (most security plugins offer this).', references: [REF.bruteForce] });
      return pass('author-enum', 'rest', 'Author IDs do not redirect to user slugs', { evidence: [loc ? `Redirects to ${loc}` : `HTTP ${r.status}`] });
    } catch (e) { return notVerified('author-enum', 'rest', 'Author archive enumeration', { description: e.message }); }
  });

  /* admin-only REST routes must refuse anonymous requests */
  for (const [id, route, title] of [['rest-settings', 'wp/v2/settings', 'Site settings'], ['rest-plugins', 'wp/v2/plugins', 'Plugin management']]) {
    tasks.push(async () => {
      if (!restRoot) return na(id, 'rest', `${title} endpoint`, { description: 'No REST API was found.' });
      const url = restUrl(restRoot, route);
      try {
        const r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 16 * 1024, accept: 'application/json' });
        const open = r.status === 200 && (id === 'rest-settings' ? /"(?:title|admin_email|default_role)"\s*:/.test(r.text) : /"plugin"\s*:\s*"[^"]+\/[^"]+"/.test(r.text));
        if (open) return issue(id, 'rest', `${title} endpoint answers without login`, id === 'rest-settings' ? 'high' : 'critical', { url, evidence: [`HTTP 200 with ${id === 'rest-settings' ? 'settings fields' : 'plugin records'}`], description: `${route} returns data to anonymous visitors. It should require an administrator.`, why: 'A plugin or custom code has weakened REST API permissions, which can expose or allow changing site configuration.', remediation: 'Find the code that sets permission_callback to allow everyone (a plugin or theme function) and remove it; update all plugins.' });
        return pass(id, 'rest', `${title} endpoint requires login`, { evidence: [`HTTP ${r.status}`] });
      } catch (e) { return notVerified(id, 'rest', `${title} endpoint`, { description: e.message }); }
    });
  }

  /* login page */
  tasks.push(async () => {
    const url = base + 'wp-login.php';
    const out = [];
    try {
      const r = await safeFetch(ctx, url, { follow: 2, sameSite: true, maxBytes: 128 * 1024 });
      const isLogin = r.status === 200 && /id=["']loginform["']|name=["']log["']/.test(r.text);
      if (!isLogin) {
        out.push(pass('login-default', 'login', 'Default login address is not in use', { evidence: [r.hops.length ? `Redirects to ${r.hops[r.hops.length - 1].location}` : `HTTP ${r.status}`], description: 'wp-login.php does not show the standard form (moved, protected or blocked).' }));
        out.push(notVerified('login-challenge', 'login', 'Login protection (CAPTCHA, two-factor, rate limiting)', { description: 'The login page could not be inspected at its default address.' }));
        return out;
      }
      out.push(issue('login-default', 'login', 'Default login page is reachable', 'info', { url, description: 'wp-login.php shows the standard WordPress login form. This is normal and not a weakness by itself.', why: 'Bots try passwords against this address constantly, so strong passwords, two-factor login and rate limiting matter.', remediation: 'Use strong unique passwords and two-factor login; limit failed attempts. Moving the login address cuts noise but is not protection on its own.', references: [REF.bruteForce] }));
      const t = r.text;
      const challenge = /g-recaptcha|recaptcha\/api\.js|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com|captcha/i.test(t);
      const mfa = /wfls|two-factor|two_factor|2fa|wp-2fa|miniorange|duo_|itsec-2fa|google-authenticator/i.test(t);
      if (challenge) out.push(pass('login-challenge', 'login', 'Login form shows a CAPTCHA or challenge'));
      else out.push(issue('login-challenge', 'login', 'No visible CAPTCHA or challenge on the login form', 'info', { url, confidence: 'medium', description: 'The form has no visible bot challenge. The server may still limit failed attempts in a way a scanner cannot see.', why: 'Without limits, bots can try passwords indefinitely.', remediation: 'Enable login attempt limiting (Wordfence, Solid Security, Limit Login Attempts Reloaded or your host\u2019s firewall).', references: [REF.bruteForce] }));
      if (mfa) out.push(pass('login-mfa', 'login', 'A two-factor login plugin is visible', { confidence: 'medium' }));
      else out.push(notVerified('login-mfa', 'login', 'Two-factor login', { description: 'No two-factor plugin is visible on the login page. Two-factor prompts often appear only after the password, so this cannot be confirmed from outside.' }));
      if (/action=register/.test(t)) out.push(issue('registration', 'login', 'Anyone can register an account', 'low', { url, evidence: ['The login page links to the registration form'], description: 'Public registration is turned on ("Anyone can register").', why: 'Fine for membership sites, but otherwise it adds accounts an attacker controls. Check that the new-user default role is Subscriber.', remediation: 'If you do not need it, turn off Settings \u2192 General \u2192 Membership.' }));
      else out.push(pass('registration', 'login', 'Public registration is off'));
      const cc = (r.headers.get('cache-control') || '').toLowerCase();
      const cfHit = /hit/i.test(r.headers.get('cf-cache-status') || '') || /hit/i.test(r.headers.get('x-cache') || '');
      if (cfHit || (cc && !/no-store|no-cache|private|max-age=0/.test(cc))) out.push(issue('login-cache', 'login', 'Login page may be cached', 'low', { url, evidence: [cc ? 'Cache-Control: ' + cc : '', cfHit ? 'Cache reports a HIT' : ''].filter(Boolean), description: 'A cache serves or may serve the login page.', why: 'Cached login pages can break nonces and, with some plugins, show one visitor\u2019s data to another.', remediation: 'Exclude wp-login.php and /wp-admin/ from page caching.' }));
      else out.push(pass('login-cache', 'login', 'Login page is not cached'));
      const insecure = (typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : []).filter(c => /^wordpress_test_cookie/i.test(c) && url.startsWith('https:') && !/;\s*secure/i.test(c));
      if (insecure.length) out.push(issue('login-cookie', 'login', 'Login test cookie is not marked Secure', 'low', { url, description: 'WordPress sets cookies on the login page without the Secure flag over HTTPS.', why: 'It usually means WordPress does not know it runs on HTTPS (common behind a proxy), so the login cookies may lack Secure too.', remediation: "Make sure is_ssl() is true: set the site URLs to https:// and, behind a proxy, set $_SERVER['HTTPS'] = 'on' when X-Forwarded-Proto is https.", references: [REF.cookies] }));
      return out;
    } catch (e) { return [notVerified('login-default', 'login', 'Login page', { description: e.message })]; }
  });

  /* XML-RPC: GET, then the read-only system.listMethods call (no login, no pingback is sent) */
  tasks.push(async () => {
    const url = base + 'xmlrpc.php';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 4096 });
      if (!/XML-RPC server accepts POST requests only/i.test(r.text)) return pass('xmlrpc', 'endpoints', 'XML-RPC is off or blocked', { evidence: [`HTTP ${r.status}`] });
      const out = [];
      let methods = [];
      try {
        const p = await safeFetch(ctx, url, { method: 'POST', follow: 0, maxBytes: 32 * 1024, headers: { 'content-type': 'text/xml' }, accept: 'text/xml',
          body: '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>' });
        methods = [...p.text.matchAll(/<string>([\w.]+)<\/string>/g)].map(m => m[1]);
      } catch { /* listing is optional */ }
      const multicall = methods.includes('system.multicall');
      out.push(issue('xmlrpc', 'endpoints', 'XML-RPC is enabled', 'low', { url, evidence: [methods.length ? `${methods.length} methods available${multicall ? ', including system.multicall' : ''}` : 'xmlrpc.php answers'], description: 'xmlrpc.php accepts requests. The Jetpack plugin and some mobile apps need it; most sites don\u2019t.', why: multicall ? 'system.multicall lets one request try many passwords, which gets around simple login-attempt limits.' : 'It is another place for password-guessing attacks.', remediation: 'If nothing uses it, block xmlrpc.php at the server or with a security plugin. If Jetpack needs it, allow only Jetpack\u2019s addresses.', references: [REF.xmlrpc] }));
      if (methods.includes('pingback.ping')) out.push(issue('pingback', 'endpoints', 'XML-RPC pingbacks are available', 'low', { url, evidence: ['pingback.ping is listed'], description: 'The site will fetch any URL it is given in a pingback.', why: 'Attackers use pingbacks to make WordPress sites send traffic to a victim (DDoS reflection) or to probe internal addresses.', remediation: 'Remove the pingback.ping method (xmlrpc_methods filter) or block XML-RPC entirely.', references: [REF.xmlrpc] }));
      else if (methods.length) out.push(pass('pingback', 'endpoints', 'XML-RPC pingbacks are disabled'));
      return out;
    } catch (e) { return notVerified('xmlrpc', 'endpoints', 'XML-RPC', { description: e.message }); }
  });

  /* readme.html */
  tasks.push(async () => {
    const url = base + 'readme.html';
    try {
      const r = await safeFetch(ctx, url, { follow: 0, maxBytes: 8192 });
      if (r.status === 200 && /<title>WordPress[^<]*ReadMe/i.test(r.text)) return issue('readme', 'wordpress', 'WordPress readme.html is public', 'info', { url, description: 'The default readme file confirms the site runs WordPress (older releases also show the version).', why: 'Minor information disclosure.', remediation: 'Delete readme.html after each update or block it at the server.' });
      return pass('readme', 'wordpress', 'readme.html is not public', { evidence: [`HTTP ${r.status}`] });
    } catch (e) { return notVerified('readme', 'wordpress', 'readme.html', { description: e.message }); }
  });

  const results = await pool(tasks, 6, fn => fn());
  for (const r of results) Array.isArray(r) ? checks.push(...r) : checks.push(r);
  checks.push(notVerified('wp-cron', 'endpoints', 'wp-cron.php', { description: 'Not requested on purpose: loading wp-cron.php runs the site\u2019s scheduled tasks, so a scanner should not call it.', remediation: 'On busy sites, set DISABLE_WP_CRON and run cron from the server instead.' }));
  return { checks };
}
