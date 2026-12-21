/* Guide: ERR_TOO_MANY_REDIRECTS. Data for KTGuide (assets/tools/guide.js). */
(function () {
  var TRACE = '<pre>curl -sIL https://example.com/ | grep -iE "^(HTTP|location)"</pre>';
  var DOCS_MDN = { t: 'MDN: Redirections in HTTP', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Redirections' };
  var DOCS_WPHTTPS = { t: 'WordPress: HTTPS (Advanced Administration)', u: 'https://developer.wordpress.org/advanced-administration/security/https/' };
  var DOCS_SR = { t: 'WP-CLI: wp search-replace', u: 'https://developer.wordpress.org/cli/commands/search-replace/' };
  var TOOLS = 'Watch each hop with the <a href="/tools/header-analyzer/">header analyzer</a>, or with <code>curl -sIL</code>.';
  KTGuide.start({
    start: 'cdn',
    nodes: {
      cdn: {
        q: 'Is the site behind Cloudflare or another proxy?',
        help: '<p>If the domain\u2019s nameservers are Cloudflare\u2019s and the record shows an orange cloud, traffic goes through Cloudflare. Other proxies include CDNs, load balancers and some managed hosts\u2019 front ends.</p>',
        options: [
          { label: 'Yes, Cloudflare (proxied, orange cloud)', next: 'cfmode', crumb: 'Cloudflare' },
          { label: 'Yes, another CDN, load balancer or reverse proxy', next: 'r_proxy', crumb: 'Other proxy' },
          { label: 'No, visitors connect to the server directly', next: 'trace', crumb: 'No proxy' }
        ]
      },
      cfmode: {
        q: 'Which SSL/TLS encryption mode is set in Cloudflare?',
        help: '<p>In the Cloudflare dashboard: the domain, then SSL/TLS, Overview.</p>',
        options: [
          { label: 'Flexible', next: 'r_flexible', crumb: 'Flexible' },
          { label: 'Full or Full (strict)', next: 'trace', crumb: 'Full' },
          { label: 'I can\u2019t check', next: 'trace', crumb: 'Mode unknown' }
        ]
      },
      trace: {
        q: 'Follow the redirects. What does the chain look like?',
        help: '<p>Open the URL in a private window. Then list each hop with the <a href="/tools/header-analyzer/">header analyzer</a>, or in a terminal:</p>' + TRACE,
        options: [
          { label: 'It bounces between http:// and https://', next: 'wpurls', crumb: 'http \u2194 https' },
          { label: 'It bounces between www and non-www', next: 'r_www', crumb: 'www \u2194 non-www' },
          { label: 'Only /wp-admin or the login page loops', next: 'r_admin', crumb: 'Only wp-admin' },
          { label: 'curl or a private window works; my browser doesn\u2019t', next: 'r_cookies', crumb: 'Only my browser' }
        ]
      },
      wpurls: {
        q: 'Is it WordPress, and what are its two URLs?',
        help: '<p>In Settings, General: "WordPress Address (URL)" and "Site Address (URL)". If you can\u2019t log in, run <code>wp option get home</code> and <code>wp option get siteurl</code>, or look in the <code>wp_options</code> table.</p>',
        options: [
          { label: 'WordPress, and they start with http:// while the site forces https', next: 'r_siteurl', crumb: 'URLs are http' },
          { label: 'WordPress, and both are already https://', next: 'r_double', crumb: 'URLs are https' },
          { label: 'It isn\u2019t WordPress', next: 'r_rules', crumb: 'Not WordPress' }
        ]
      },

      r_flexible: {
        result: 'fail', title: 'Cloudflare Flexible SSL plus an HTTPS redirect on the server',
        summary: 'This is the classic loop: Cloudflare talks to your server over plain HTTP, and your server redirects every HTTP request to HTTPS.',
        explain: '<p>In Flexible mode the visitor\u2019s connection to Cloudflare is HTTPS, but Cloudflare fetches the page from your server over HTTP. The server (or a WordPress plugin) sees an HTTP request and redirects to <code>https://</code>. The browser follows it to Cloudflare, Cloudflare fetches over HTTP again, and so on until the browser gives up. Flexible mode is only safe on a server that has no certificate and no HTTPS redirect; the right fix is to install a certificate on the server and use Full (strict).</p>',
        actions: [
          'Make sure the server has a valid certificate: a free one from your host, or a Cloudflare Origin CA certificate.',
          'In Cloudflare, set SSL/TLS encryption mode to <strong>Full (strict)</strong>. Use Full only if the origin certificate can\u2019t be validated yet.',
          'Purge the Cloudflare cache, then test in a private window.',
          TOOLS
        ],
        docs: [{ t: 'Cloudflare: ERR_TOO_MANY_REDIRECTS', u: 'https://developers.cloudflare.com/ssl/troubleshooting/too-many-redirects/' }, { t: 'Cloudflare: Encryption modes', u: 'https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/' }]
      },
      r_proxy: {
        result: 'warn', title: 'The server doesn\u2019t know the visitor is on HTTPS',
        summary: 'Behind a proxy that ends HTTPS and forwards plain HTTP, the application thinks every request is HTTP and keeps redirecting to HTTPS.',
        explain: '<p>A load balancer or CDN that terminates TLS passes the original scheme in a header, normally <code>X-Forwarded-Proto: https</code>. If the application or the web server checks the connection itself instead of that header, every request looks like HTTP. WordPress’s <code>is_ssl()</code> checks <code>$_SERVER[\'HTTPS\']</code> and port 443, not proxy headers, so it needs to be told.</p>',
        actions: [
          'Configure the proxy to connect to the origin over HTTPS if it can; then the origin sees HTTPS directly.',
          'Otherwise, for WordPress, add this near the top of <code>wp-config.php</code>: <code>if ( isset( $_SERVER[\'HTTP_X_FORWARDED_PROTO\'] ) &amp;&amp; $_SERVER[\'HTTP_X_FORWARDED_PROTO\'] === \'https\' ) { $_SERVER[\'HTTPS\'] = \'on\'; }</code>',
          'Make server-level HTTPS redirects check <code>X-Forwarded-Proto</code> rather than the connection; the <a href="/tools/redirect-rules/">redirect rules generator</a> shows the patterns.',
          'Only trust that header when requests really come through your proxy.'
        ],
        docs: [DOCS_WPHTTPS, { t: 'MDN: X-Forwarded-Proto', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-Proto' }]
      },
      r_siteurl: {
        result: 'fail', title: 'WordPress URLs say http while the server forces https',
        summary: 'The server redirects to https://, and WordPress redirects back to the http:// address it has stored. Make them agree.',
        explain: '<p>WordPress redirects requests to match its stored Site Address. If that is <code>http://</code> and a server rule, host setting or plugin forces <code>https://</code>, the two send the browser back and forth. Changing the two URLs to https fixes the loop; replacing the old http links in content fixes mixed-content warnings afterwards.</p>',
        actions: [
          'Set both URLs to https: <code>wp option update home \'https://example.com\'</code> and <code>wp option update siteurl \'https://example.com\'</code>.',
          'Or, without admin access, add <code>define( \'WP_HOME\', \'https://example.com\' );</code> and <code>define( \'WP_SITEURL\', \'https://example.com\' );</code> to <code>wp-config.php</code>.',
          'Update old links in content: <code>wp search-replace \'http://example.com\' \'https://example.com\' --skip-columns=guid --dry-run</code>, then run it without <code>--dry-run</code>.',
          'Clear any page cache and test in a private window.'
        ],
        docs: [DOCS_WPHTTPS, DOCS_SR]
      },
      r_double: {
        result: 'warn', title: 'Two layers are redirecting and disagree',
        summary: 'The WordPress URLs are right, so a plugin and a server rule (or the host\u2019s setting) are likely both forcing HTTPS in ways that conflict.',
        explain: '<p>An HTTPS or redirect plugin, a caching plugin\u2019s rewrite rules, <code>.htaccess</code> rules and the host\u2019s "force HTTPS" switch can all redirect. One layer checking the connection while another checks a proxy header, or a cached redirect from before the change, makes them disagree. HTTPS should be forced in exactly one place, preferably the server or CDN.</p>',
        actions: [
          'Deactivate HTTPS/redirect plugins and purge the cache plugin: <code>wp plugin deactivate plugin-name</code>.',
          'Read <code>.htaccess</code> (or the nginx server block) for <code>RewriteRule</code> or <code>return 301</code> lines that touch the scheme or host; keep one clean rule. The <a href="/tools/redirect-rules/">redirect rules generator</a> writes one.',
          'Check the hosting panel and CDN for a "force HTTPS" or "always use HTTPS" switch, and keep only one.',
          TOOLS
        ],
        docs: [DOCS_MDN, { t: 'Apache: mod_rewrite', u: 'https://httpd.apache.org/docs/current/mod/mod_rewrite.html' }]
      },
      r_rules: {
        result: 'warn', title: 'Conflicting server redirect rules',
        summary: 'Without WordPress in the picture, the loop is in the web server or application rules: two rules send each other\u2019s targets back.',
        explain: '<p>Typical pairs: an HTTPS rule that doesn\u2019t check whether the request is already HTTPS (or checks the wrong thing behind a proxy), a rule redirecting to the same URL it matched, or an application-level redirect fighting a server-level one.</p>',
        actions: [
          'List every hop with <code>curl -sIL</code> and note which server header and URL each redirect comes from.',
          'In Apache, make sure HTTPS rules have a condition such as <code>RewriteCond %{HTTPS} off</code>; in nginx, put the redirect in the port 80 server block only.',
          'Rebuild the rules from a known-good pattern with the <a href="/tools/redirect-rules/">redirect rules generator</a>.'
        ],
        docs: [DOCS_MDN, { t: 'nginx: Converting rewrite rules', u: 'https://nginx.org/en/docs/http/converting_rewrite_rules.html' }]
      },
      r_www: {
        result: 'fail', title: 'www and non-www are redirecting to each other',
        summary: 'One layer sends visitors to www, another sends them to the bare domain. Pick one and make every layer agree.',
        explain: '<p>WordPress redirects to the host in its Site Address. If that is <code>www.example.com</code> but a server rule, CDN page rule or the host\u2019s setting forces <code>example.com</code> (or the other way round), the browser bounces between them.</p>',
        actions: [
          'Decide which form is the main one.',
          'Set both WordPress URLs to it (<code>wp option update home</code> and <code>siteurl</code>), or the application\u2019s base URL if not WordPress.',
          'Make the server, CDN and host settings redirect only towards that form; the <a href="/tools/redirect-rules/">redirect rules generator</a> writes the rule.',
          'Make sure the certificate covers both names so the redirect itself doesn\u2019t trigger a warning.'
        ],
        docs: [DOCS_MDN]
      },
      r_admin: {
        result: 'warn', title: 'The login loop: HTTPS detection or cookies in wp-admin',
        summary: 'When only /wp-admin loops, WordPress usually thinks the request isn\u2019t secure (behind a proxy) or can\u2019t set its login cookie for the right domain.',
        explain: '<p><code>FORCE_SSL_ADMIN</code> makes WordPress redirect admin requests to HTTPS. Behind a proxy that forwards plain HTTP, it never sees HTTPS and keeps redirecting. A login that "succeeds" and returns to the login page is a cookie problem: a <code>COOKIE_DOMAIN</code> setting that doesn\u2019t match, a www mismatch between the URLs, or a cache serving the login page.</p>',
        actions: [
          'Behind a proxy or Cloudflare Flexible, apply the <code>X-Forwarded-Proto</code> fix in <code>wp-config.php</code>, or switch Cloudflare to Full (strict).',
          'Check that <code>home</code> and <code>siteurl</code> use the same host and scheme, and remove a wrong <code>COOKIE_DOMAIN</code> line.',
          'Exclude <code>/wp-admin/</code> and <code>/wp-login.php</code> from page and CDN caching.',
          'Clear cookies for the site and try again in a private window.'
        ],
        docs: [DOCS_WPHTTPS]
      },
      r_cookies: {
        result: 'info', title: 'Stale cookies or a cached redirect in your browser',
        summary: 'If the site works in a private window and with curl, the server is fine now; your browser is holding on to an old redirect or cookie.',
        explain: '<p>Browsers cache permanent (301 and 308) redirects, sometimes for a long time, and HSTS makes them switch to HTTPS on their own. A loop that existed earlier, or a cookie set during it, can survive the fix in that one browser.</p>',
        actions: [
          'Clear cookies and cached files for the site (in Chrome: the padlock icon, then Site settings, then Delete data).',
          'Test again in a private window and in a second browser.',
          'If other visitors still report it, purge the CDN and page cache: they may hold the old redirect too.'
        ],
        docs: [DOCS_MDN]
      }
    }
  });
})();
