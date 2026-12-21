/* WordPress .htaccess Generator: default WordPress rewrite block plus optional redirects, protection and caching. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'WordPress: Apache HTTPD / .htaccess', u: 'https://developer.wordpress.org/advanced-administration/server/web-server/httpd/' },
    { t: 'Apache: mod_rewrite', u: 'https://httpd.apache.org/docs/2.4/mod/mod_rewrite.html' },
    { t: 'Apache: .htaccess files', u: 'https://httpd.apache.org/docs/2.4/howto/htaccess.html' }
  ];
  var MARK = ['# The directives (lines) between "BEGIN WordPress" and "END WordPress" are',
    '# dynamically generated, and should only be modified via WordPress filters.',
    '# Any changes to the directives between these markers will be overwritten.'];
  if (location.search) K.$$('input[type="checkbox"]', form).forEach(function (c) { c.checked = false; });

  function wpBlock(type, base) {
    var head = ['RewriteEngine On', 'RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]', 'RewriteBase ' + base, 'RewriteRule ^index\\.php$ - [L]'];
    if (type === 'single') return ['# BEGIN WordPress'].concat(MARK, ['<IfModule mod_rewrite.c>'], head, [
      'RewriteCond %{REQUEST_FILENAME} !-f', 'RewriteCond %{REQUEST_FILENAME} !-d', 'RewriteRule . ' + base + 'index.php [L]', '</IfModule>', '', '# END WordPress']);
    var dir = type === 'ms-dir';
    return ['# BEGIN WordPress Multisite', '# Using ' + (dir ? 'subfolder' : 'subdomain') + ' network type: https://wordpress.org/documentation/article/htaccess/#multisite', ''].concat(head, ['',
      '# add a trailing slash to /wp-admin',
      dir ? 'RewriteRule ^([_0-9a-zA-Z-]+/)?wp-admin$ $1wp-admin/ [R=301,L]' : 'RewriteRule ^wp-admin$ wp-admin/ [R=301,L]', '',
      'RewriteCond %{REQUEST_FILENAME} -f [OR]', 'RewriteCond %{REQUEST_FILENAME} -d', 'RewriteRule ^ - [L]',
      dir ? 'RewriteRule ^([_0-9a-zA-Z-]+/)?(wp-(content|admin|includes).*) $2 [L]' : 'RewriteRule ^(wp-(content|admin|includes).*) $1 [L]',
      dir ? 'RewriteRule ^([_0-9a-zA-Z-]+/)?(.*\\.php)$ $2 [L]' : 'RewriteRule ^(.*\\.php)$ $1 [L]',
      'RewriteRule . index.php [L]', '', '# END WordPress Multisite']);
  }

  function extras(v) {
    var B = [], scheme = v.https ? 'https' : '%{REQUEST_SCHEME}';
    if (v.www || v.https) {
      var r = ['# BEGIN Redirects', '<IfModule mod_rewrite.c>', 'RewriteEngine On'];
      if (v.www === 'www') r.push('RewriteCond %{HTTP_HOST} !^www\\. [NC]', 'RewriteRule ^ ' + scheme + '://www.%{HTTP_HOST}%{REQUEST_URI} [L,R=301]');
      if (v.www === 'non') r.push('RewriteCond %{HTTP_HOST} ^www\\.(.+)$ [NC]', 'RewriteRule ^ ' + scheme + '://%1%{REQUEST_URI} [L,R=301]');
      if (v.https) {
        r.push('RewriteCond %{HTTPS} off');
        if (v.proxy) r.push('# the CDN or proxy talks to this server over HTTP; trust its header to avoid a redirect loop', 'RewriteCond %{HTTP:X-Forwarded-Proto} !https');
        r.push('RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]');
      }
      r.push('</IfModule>', '# END Redirects');
      B.push(r.join('\n'));
    }
    if (v.cfg) B.push(['# BEGIN Protect wp-config.php', '<Files wp-config.php>', '  Require all denied', '</Files>', '# END Protect wp-config.php'].join('\n'));
    if (v.xmlrpc) B.push(['# BEGIN Block xmlrpc.php', '<Files xmlrpc.php>', '  Require all denied', '</Files>', '# END Block xmlrpc.php'].join('\n'));
    if (v.idx) B.push(['# BEGIN Disable directory listing', 'Options -Indexes', '# END Disable directory listing'].join('\n'));
    if (v.exp) B.push(['# BEGIN Browser caching', '<IfModule mod_expires.c>', '  ExpiresActive On',
      '  ExpiresByType image/jpeg "access plus 1 year"', '  ExpiresByType image/png "access plus 1 year"', '  ExpiresByType image/gif "access plus 1 year"',
      '  ExpiresByType image/webp "access plus 1 year"', '  ExpiresByType image/avif "access plus 1 year"', '  ExpiresByType image/svg+xml "access plus 1 year"',
      '  ExpiresByType image/x-icon "access plus 1 year"', '  ExpiresByType font/woff2 "access plus 1 year"', '  ExpiresByType font/woff "access plus 1 year"',
      '  ExpiresByType text/css "access plus 1 month"', '  ExpiresByType text/javascript "access plus 1 month"', '  ExpiresByType application/javascript "access plus 1 month"',
      '</IfModule>', '# END Browser caching'].join('\n'));
    if (v.gz) B.push(['# BEGIN Compression', '<IfModule mod_deflate.c>',
      '  AddOutputFilterByType DEFLATE text/html text/plain text/css text/xml text/javascript',
      '  AddOutputFilterByType DEFLATE application/javascript application/json application/xml application/rss+xml image/svg+xml',
      '</IfModule>', '# END Compression'].join('\n'));
    return B;
  }

  K.bindForm(form, function (v) {
    var base = v.base.trim() || '/';
    if (!/^\/([A-Za-z0-9._~-]+\/)*$/.test(base.replace(/([^/])$/, '$1/'))) return K.fieldError(form, 'Enter the folder as a path such as / or /blog/, using letters, numbers, dots, dashes or underscores.', 'base');
    base = base.replace(/([^/])$/, '$1/');
    K.fieldError(form, '');
    var blocks = extras(v), file = blocks.concat([wpBlock(v.type, base).join('\n')]).join('\n\n') + '\n';
    var checks = [], actions = [], st = 'ok';
    checks.push({ status: 'ok', title: v.type === 'single' ? 'Default WordPress rules' + (base !== '/' ? ' for ' + K.esc(base) : '') : 'WordPress Multisite rules (' + (v.type === 'ms-dir' ? 'subdirectories' : 'subdomains') + ')', detail: 'The block WordPress itself writes, including the line that passes the Authorization header through to PHP for the REST API and application passwords.' });
    if (v.type !== 'single' && base !== '/') { checks.push({ status: 'warn', title: 'Multisite in a subfolder', detail: 'Only RewriteBase was changed. If WordPress core sits in a different folder from the network\u2019s address, copy the exact rules shown in Network Admin, Settings, Network Setup.' }); st = 'warn'; }
    if (v.https) checks.push({ status: v.proxy ? 'ok' : 'info', title: 'HTTPS redirect', detail: v.proxy ? 'Checks X-Forwarded-Proto too, so a proxy that connects over HTTP does not cause an endless redirect.' : 'If the site is behind Cloudflare (Flexible SSL) or a load balancer that connects to this server over HTTP, this rule loops forever ("too many redirects"). Tick the proxy option in that case.' });
    if (v.https && v.proxy) checks.push({ status: 'info', title: 'Only trust X-Forwarded-Proto from your proxy', detail: 'Any client can send that header. Here it can only prevent a redirect, so the risk is small.' });
    if (v.www && !v.https) checks.push({ status: 'info', title: 'www redirect keeps the current scheme', detail: 'Uses %{REQUEST_SCHEME} (Apache 2.4). Tick Force HTTPS to send everything to https:// in one hop.' });
    if (v.idx) checks.push({ status: 'info', title: 'Options -Indexes', detail: 'Some hosts do not allow Options in .htaccess (AllowOverride). If the site shows a 500 error, remove this block; directory listing is often already off.' });
    if (v.xmlrpc) { checks.push({ status: 'warn', title: 'xmlrpc.php blocked', detail: 'Jetpack, the WordPress mobile apps and some publishing tools use XML-RPC. Leave it open if you use any of them.' }); st = 'warn'; }
    if (v.cfg || v.xmlrpc) checks.push({ status: 'info', title: 'Apache 2.4 syntax', detail: '<code>Require all denied</code> needs Apache 2.4 or LiteSpeed. Apache 2.2 used <code>Order allow,deny</code> and <code>Deny from all</code>.' });
    if (v.exp) checks.push({ status: 'info', title: 'Long browser caching', detail: 'Safe for files whose names change when their content changes (WordPress adds ?ver= to theme and plugin files). Plugins that cache pages may add their own rules; avoid duplicating them.' });
    actions.push('Back up the current <code>.htaccess</code> before replacing it, so you can restore it if the site shows an error.');
    if (v.https) actions.push('Make sure the site has a valid certificate first, and that <strong>Settings, General</strong> uses https:// addresses.');
    actions.push('After uploading, open the home page, a post and <code>/wp-admin/</code>. If posts return 404, re-save <strong>Settings, Permalinks</strong>.');
    actions.push('On Nginx this file is ignored: use the <a href="/tools/redirect-rules/">Redirect Rule Generator</a> for the server block instead.');
    K.report(out, {
      status: st, focus: false, title: 'Your .htaccess', summary: 'Paste this into the <code>.htaccess</code> file in your WordPress folder' + (blocks.length ? ', replacing any older copies of these blocks.' : '.'),
      checks: checks, body: '<h3>.htaccess</h3>' + K.code(file, { label: '.htaccess' }),
      explain: '<p>The WordPress block sends every request that is not a real file (<code>!-f</code>) or folder (<code>!-d</code>) to <code>index.php</code>, which is how pretty permalinks work. ' + (blocks.length ? 'Your extra blocks come first: redirects must happen before WordPress handles the request, and keeping them outside the WordPress markers means WordPress will not overwrite them.' : '') + '</p>' +
        (v.www && v.https ? '<p>The www rule already targets https://, so http://example.com reaches https://www.example.com in one redirect rather than two.</p>' : ''),
      actions: actions, docs: DOCS
    });
  }, { live: true, runOnLoad: true });
})();
