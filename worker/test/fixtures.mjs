/* Simulated internet for the tests: DNS-over-HTTPS answers and a few fake websites. No real site is contacted. */
export const DNS = {
  'wp.example-site.com': { A: ['93.184.216.34'] },
  'www.wp.example-site.com': { A: ['93.184.216.34'] },
  'hidden.example-site.com': { A: ['93.184.216.35'] },
  'static.example-site.com': { A: ['93.184.216.36'] },
  'soft404.example-site.com': { A: ['93.184.216.37'] },
  'slow.example-site.com': { A: ['93.184.216.38'] },
  'huge.example-site.com': { A: ['93.184.216.39'] },
  'evil-redirect.example-site.com': { A: ['93.184.216.40'] },
  'internal.example-site.com': { A: ['10.0.0.5'] },
  'mixed-records.example-site.com': { A: ['93.184.216.41', '127.0.0.1'] },
  'v6private.example-site.com': { AAAA: ['::ffff:192.168.1.10'] },
  'metadata.example-site.com': { A: ['169.254.169.254'] },
  'waf.example-site.com': { A: ['93.184.216.42'] },
  'denyonly.example-site.com': { A: ['93.184.216.43'] },
  'ratelimit.example-site.com': { A: ['93.184.216.44'] },
  'challenge.example-site.com': { A: ['93.184.216.45'] },
  'pages.example-site.com': { A: ['93.184.216.46'] },
  'www.linkedin.com': { A: ['13.107.42.14'] },
  'pages2.example-site.com': { A: ['93.184.216.47'] },
  'example-site.com': { MX: ['10 mx.example-site.com.'], TXT: ['"v=spf1 include:_spf.google.com ?all"'], CAA: [] }
};

const WP_HOME = `<!doctype html><html><head>
<meta name="generator" content="WordPress 6.2.1" />
<link rel="https://api.w.org/" href="https://wp.example-site.com/wp-json/" />
<link rel="stylesheet" href="https://wp.example-site.com/wp-includes/css/dist/block-library/style.min.css?ver=6.2.1" />
<script src="https://wp.example-site.com/wp-includes/js/jquery/jquery.min.js?ver=3.4.1"></script>
<link rel="stylesheet" href="https://wp.example-site.com/wp-content/plugins/contact-form-7/includes/css/styles.css?ver=5.7.6" />
<script src="https://wp.example-site.com/wp-content/plugins/contact-form-7/includes/js/index.js?ver=5.7.6"></script>
<link rel="stylesheet" href="https://wp.example-site.com/wp-content/themes/astra/style.css?ver=4.1.0" />
<script src="https://cdn.thirdparty.example/analytics.js"></script>
<img src="http://wp.example-site.com/wp-content/uploads/2023/01/logo.png">
<!-- This site is optimized with the Yoast SEO plugin v20.1 - https://yoast.com/wordpress/plugins/seo/ -->
</head><body><b>Warning</b>: Undefined variable $x in /home/demo/public_html/wp-content/themes/astra/header.php on line 12</body></html>`;

const HIDDEN_HOME = `<!doctype html><html><head><link rel="https://api.w.org/" href="https://hidden.example-site.com/wp-json/" />
<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css" /><link rel="stylesheet" href="/wp-content/themes/hello-elementor/style.css" /></head><body>hi</body></html>`;

const SOFT = `<!doctype html><html><head><title>Page</title></head><body>Everything returns 200 here. define('DB_NAME' is a phrase in a blog post about wp-config.</body></html>`;

function resp(status, body, headers = {}) {
  return new Response(body, { status, headers });
}

export function makeFetch(extra = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {} });
    const u = new URL(url);
    if (u.hostname === 'cloudflare-dns.com' || u.hostname === 'dns.google') {
      const name = u.searchParams.get('name'), type = u.searchParams.get('type');
      const rec = DNS[name];
      const code = { A: 1, AAAA: 28, MX: 15, TXT: 16, CAA: 257, DS: 43, CNAME: 5 }[type];
      if (!rec) return resp(200, JSON.stringify({ Status: name.endsWith('example-site.com') ? 0 : 3, AD: false }), { 'content-type': 'application/dns-json' });
      return resp(200, JSON.stringify({ Status: 0, AD: false, Answer: (rec[type] || []).map(d => ({ name, type: code, TTL: 300, data: d })) }), { 'content-type': 'application/dns-json' });
    }
    if (extra[u.toString()]) return extra[u.toString()](init);
    const host = u.hostname, p = u.pathname + u.search;
    if (host === 'slow.example-site.com') {
      const keep = setTimeout(() => {}, 3000); return new Promise((_, rej) => { if (init.signal) init.signal.addEventListener('abort', () => clearTimeout(keep)); if (init.signal) init.signal.addEventListener('abort', () => rej(new DOMException('The operation timed out.', 'TimeoutError'))); });
    }
    if (host === 'huge.example-site.com') {
      const chunk = new Uint8Array(65536).fill(97);
      let n = 0;
      return new Response(new ReadableStream({ pull(c) { if (n++ > 200) c.close(); else c.enqueue(chunk); } }), { status: 200, headers: { 'content-type': 'text/html' } });
    }
    /* a firewall that blocks the scanner on every path but the home page */
    if (host === 'waf.example-site.com') {
      if (p === '/') return resp(200, HIDDEN_HOME.replace(/hidden\./g, 'waf.'), { 'content-type': 'text/html' });
      return resp(403, '<html><head><title>403 Forbidden</title></head><body>nginx</body></html>', { 'content-type': 'text/html' });
    }
    /* a server that 404s unknown paths but denies dotfiles and backups */
    if (host === 'denyonly.example-site.com') {
      if (p === '/') return resp(200, HIDDEN_HOME.replace(/hidden\./g, 'denyonly.'), { 'content-type': 'text/html' });
      if (/^\/(\.|wp-config|backup|xmlrpc)/.test(u.pathname)) return resp(403, 'Forbidden');
      return resp(404, 'not found');
    }
    if (host === 'ratelimit.example-site.com') {
      if (p === '/') return resp(200, HIDDEN_HOME.replace(/hidden\./g, 'ratelimit.'), { 'content-type': 'text/html' });
      return resp(429, 'Too Many Requests', { 'retry-after': '60' });
    }
    /* a site whose plugins only load on inner pages (pages step and login fall-back) */
    if (host === 'pages.example-site.com') {
      const H = 'https://pages.example-site.com';
      const page = body => resp(200, `<!doctype html><html><head><meta name="generator" content="WordPress 6.4.2" /><link rel="https://api.w.org/" href="${H}/wp-json/" />
<link rel="stylesheet" href="/wp-includes/css/dist/block-library/style.min.css?ver=6.4.2" /><link rel="stylesheet" href="/wp-content/themes/twentytwentyfour/style.css?ver=1.0" />${body}</head><body>
<a href="/contact-us/">Contact</a><a href="/contact/">Contact again</a><a href="/about/">About</a><a href="/shop/">Shop</a><a href="${H}/wp-content/uploads/x.pdf">PDF</a><a href="https://other.example/">Out</a></body></html>`, { 'content-type': 'text/html; charset=utf-8' });
      if (p === '/') return page('');
      if (p === '/feed/') return resp(200, `<rss><channel><generator>https://wordpress.org/?v=6.4.2</generator><item><title>Hi</title><link>${H}/hello-world/</link></item></channel></rss>`);
      if (p === '/wp-json/') return resp(200, '{"namespaces":["wp/v2","oembed/1.0"]}', { 'content-type': 'application/json' });
      if (p === '/robots.txt') return resp(200, `# START YOAST BLOCK\nUser-agent: *\nDisallow: /wp-content/plugins/hidden-plugin/\nSitemap: ${H}/sitemap_index.xml\n`, { 'content-type': 'text/plain' });
      if (p === '/contact-us/') return page('<link rel="stylesheet" href="/wp-content/plugins/wpforms-lite/assets/css/wpforms-full.min.css?ver=1.8.5" /><script src="/wp-content/plugins/wpforms-lite/assets/js/wpforms.min.js?ver=1.8.5"></script>');
      if (p === '/hello-world/') return page('<script src="/wp-content/plugins/social-warfare/assets/js/script.min.js?ver=4.4.1"></script>');
      if (p === '/shop/') return resp(301, '', { location: H + '/' });
      if (p === '/wp-login.php') return resp(404, 'nope');
      if (p === '/wp-admin/') return resp(302, '', { location: H + '/secret-door/?redirect_to=x' });
      if (p === '/secret-door/?redirect_to=x') return resp(200, '<form name="loginform" id="loginform"><input name="log"></form><script src="/wp-content/plugins/wps-hide-login/x.js?ver=1.9.11"></script><script src="/wp-content/plugins/wordfence/js/login.js?ver=7.10.0"></script>', { 'content-type': 'text/html' });
      if (p === '/wp-content/plugins/wordfence/readme.txt') return resp(206, '=== Wordfence Security ===\nStable tag: 7.10.0\n');
      return resp(404, 'nope');
    }
    /* few links on the home page: the sitemap (core wp-sitemap.xml) supplies the pages */
    if (host === 'pages2.example-site.com') {
      const H = 'https://pages2.example-site.com';
      if (p === '/') return resp(200, `<!doctype html><meta name="generator" content="WordPress 6.4.2" /><link rel="stylesheet" href="/wp-content/themes/astra/style.css?ver=4.1.0" /><a href="/about/">About</a>`, { 'content-type': 'text/html' });
      if (p === '/robots.txt') return resp(200, 'User-agent: *\nDisallow:\n', { 'content-type': 'text/plain' });
      if (p === '/wp-sitemap.xml') return resp(200, `<?xml version="1.0"?><sitemapindex><sitemap><loc>${H}/wp-sitemap-posts-post-1.xml</loc></sitemap><sitemap><loc>${H}/wp-sitemap-posts-page-1.xml</loc></sitemap></sitemapindex>`);
      if (p === '/wp-sitemap-posts-page-1.xml') return resp(200, `<?xml version="1.0"?><urlset><url><loc>${H}/book-a-table/booking/</loc></url><url><loc>${H}/contact/</loc></url><url><loc>${H}/booking/</loc></url></urlset>`);
      if (p === '/book-a-table/booking/') return resp(200, '<html><script src="/wp-content/plugins/restaurant-reservations/a.js?ver=2.6.1"></script></html>', { 'content-type': 'text/html' });
      if (p === '/contact/') return resp(200, '<html><link rel="stylesheet" href="/wp-content/plugins/contact-form-7/s.css?ver=5.8"></html>', { 'content-type': 'text/html' });
      return resp(404, 'nope');
    }
    if (host === 'challenge.example-site.com') return resp(403, '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>cf-chl-</body></html>', { 'content-type': 'text/html', 'cf-mitigated': 'challenge' });
    if (host === 'evil-redirect.example-site.com') return resp(302, '', { location: 'https://internal.example-site.com/admin' });
    if (host === 'soft404.example-site.com') return resp(200, SOFT, { 'content-type': 'text/html' });
    if (host === 'static.example-site.com') return resp(200, '<!doctype html><title>Static</title><p>No CMS here</p>', { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'", 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()' });
    if (host === 'hidden.example-site.com') {
      if (u.protocol === 'http:') return resp(301, '', { location: 'https://hidden.example-site.com' + p });
      if (p === '/') return resp(200, HIDDEN_HOME, { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000' });
      if (p === '/wp-json/') return resp(401, '{"code":"rest_disabled"}');
      if (p === '/wp-content/plugins/elementor/readme.txt') return resp(200, '=== Elementor Website Builder ===\nStable tag: 3.13.0\n');
      if (p === '/wp-content/themes/hello-elementor/style.css') return resp(200, '/*\nTheme Name: Hello Elementor\nVersion: 2.7.1\n*/');
      if (p === '/wp-login.php') return resp(302, '', { location: 'https://hidden.example-site.com/' });
      return resp(404, 'not found');
    }
    if (host === 'wp.example-site.com' || host === 'www.wp.example-site.com') {
      if (host === 'www.wp.example-site.com') return resp(200, WP_HOME, { 'content-type': 'text/html' });
      if (u.protocol === 'http:') return resp(200, WP_HOME, { 'content-type': 'text/html' });
      if (p === '/') return resp(200, WP_HOME, { 'content-type': 'text/html', server: 'nginx/1.18.0', 'x-powered-by': 'PHP/7.4.33', 'set-cookie': 'PHPSESSID=abc; path=/', link: '<https://wp.example-site.com/wp-json/>; rel="https://api.w.org/"' });
      if (p === '/wp-json/') return resp(200, JSON.stringify({ name: 'Demo', namespaces: ['oembed/1.0', 'contact-form-7/v1', 'yoast/v1', 'wc/v3', 'wp/v2'] }), { 'content-type': 'application/json' });
      if (p.startsWith('/wp-json/wp/v2/users')) return resp(200, JSON.stringify([{ id: 1, name: 'Admin', slug: 'siteadmin' }, { id: 2, name: 'Editor', slug: 'janeeditor' }]), { 'content-type': 'application/json' });
      if (p === '/wp-json/wp/v2/settings' || p === '/wp-json/wp/v2/plugins') return resp(401, '{"code":"rest_forbidden"}');
      if (p === '/?author=1') return resp(301, '', { location: 'https://wp.example-site.com/author/siteadmin/' });
      if (p === '/wp-login.php') return resp(200, '<form name="loginform" id="loginform"><input name="log"></form><a href="wp-login.php?action=register">Register</a>', { 'set-cookie': 'wordpress_test_cookie=WP; path=/' });
      if (p === '/xmlrpc.php' && init.method === 'POST') return resp(200, '<methodResponse><params><param><value><array><data><value><string>system.multicall</string></value><value><string>pingback.ping</string></value></data></array></value></param></params></methodResponse>');
      if (p === '/xmlrpc.php') return resp(405, 'XML-RPC server accepts POST requests only.');
      if (p === '/wp-config.php.bak') return resp(206, "<?php\ndefine( 'DB_NAME', 'x' );\ndefine( 'DB_USER', 'y' );\n");
      if (p === '/.git/HEAD') return resp(200, 'ref: refs/heads/main\n');
      if (p === '/wp-content/debug.log') return resp(206, '[01-Jan-2024 10:00:00 UTC] PHP Warning:  Undefined array key in /home/demo/x.php on line 3\n');
      if (p === '/backup.zip') return resp(206, new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
      if (p === '/.DS_Store') return resp(206, new Uint8Array([0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31]));
      if (p === '/.htpasswd') return resp(206, 'admin:$apr1$abc$def\n');
      if (p === '/installer.php') return resp(200, '<html><title>Page</title><body>Welcome to our blog</body></html>');
      if (p === '/wp-admin/install.php') return resp(200, '<h1>Already Installed</h1><p>You appear to have already installed WordPress.</p>');
      if (p === '/readme.html') return resp(200, '<title>WordPress &#8250; ReadMe</title>');
      if (p === '/feed/') return resp(200, '<rss><channel><generator>https://wordpress.org/?v=6.2.1</generator></channel></rss>');
      if (p === '/wp-content/plugins/contact-form-7/readme.txt') return resp(206, '=== Contact Form 7 ===\nStable tag: 5.7.6\n');
      if (p === '/wp-content/themes/astra/style.css') return resp(206, '/*\nTheme Name: Astra\nVersion: 4.1.0\n*/');
      return resp(404, 'nope');
    }
    if (u.hostname === 'api.wordpress.org') {
      if (u.pathname.startsWith('/core/version-check')) return resp(200, JSON.stringify({ offers: [{ current: '6.9.1' }] }));
      const slug = u.searchParams.get('request[slug]');
      if (slug === 'contact-form-7') return resp(200, JSON.stringify({ name: 'Contact Form 7', version: '6.2.5', last_updated: '2026-11-20 3:00pm GMT', tested: '6.9', requires_php: '7.4' }));
      if (slug === 'abandoned-plugin') return resp(200, JSON.stringify({ error: 'closed', name: 'Abandoned', closed: true, closed_date: '2024-01-01', reason_text: 'Security Issue' }));
      if (slug === 'old-plugin') return resp(200, JSON.stringify({ name: 'Old', version: '1.0', last_updated: '2020-01-01 1:00pm GMT', tested: '5.4' }));
      return resp(200, JSON.stringify({ error: 'Plugin not found.' }));
    }
    if (u.hostname === 'www.wpvulnerability.net') {
      if (extra.__vulnDown) return resp(503, 'down');
      if (extra.__vulnQuota) return resp(429, 'slow down');
      if (u.pathname === '/plugin/contact-form-7/') return resp(200, JSON.stringify({ error: 0, data: { vulnerability: [
        { name: 'CF7 < 5.8.4 - Arbitrary File Upload', operator: { max_version: '5.8.4', max_operator: 'lt', unfixed: '0' }, source: [{ id: 'CVE-2023-6449', name: 'CVE-2023-6449', link: 'https://www.cve.org/CVERecord?id=CVE-2023-6449', description: 'upload' }], impact: { cvss: { score: '7.2', vector: 'CVSS:3.1/AV:N' } } },
        { name: 'CF7 <= 5.3.1 - Unrestricted Upload', operator: { max_version: '5.3.1', max_operator: 'le', unfixed: '0' }, source: [{ id: 'CVE-2020-35489', name: 'CVE-2020-35489', link: 'https://www.cve.org/CVERecord?id=CVE-2020-35489' }], impact: { cvss: { score: '10.0' } } }
      ] } }));
      if (u.pathname === '/plugin/no-fix-plugin/') return resp(200, JSON.stringify({ error: 0, data: { vulnerability: [{ name: 'All versions XSS', operator: { min_version: null, max_version: null, unfixed: '1' }, source: [], impact: {} }] } }));
      if (u.pathname.startsWith('/core/')) return resp(200, JSON.stringify({ error: 0, data: { vulnerability: [{ name: 'WP < 6.2.3 - XSS', operator: { max_version: '6.2.3', max_operator: 'lt', unfixed: '0' }, source: [{ id: 'CVE-2023-38000', name: 'CVE-2023-38000', link: 'https://www.cve.org/CVERecord?id=CVE-2023-38000' }], impact: { cvss: { score: '5.4' } } }] } }));
      return resp(200, JSON.stringify({ error: 0, data: { vulnerability: null } }));
    }
    return resp(404, 'unknown host in test');
  };
  f.calls = calls;
  return f;
}
