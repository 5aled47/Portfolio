/* Guide: browser HTTPS and certificate errors. Data for KTGuide (assets/tools/guide.js). */
(function () {
  var OPENSSL_TXT = 'openssl s_client -connect example.com:443 -servername example.com -showcerts </dev/null';
  var OPENSSL = '<pre>' + KT.esc(OPENSSL_TXT) + '</pre>';
  var OPENSSL_CODE = KT.code(OPENSSL_TXT, { label: 'openssl command' });
  var SEARCH = 'See every certificate issued for the domain with the <a href="/tools/certificate-search/">certificate search</a>.';
  var DECODE = 'Paste the installed certificate into the <a href="/tools/certificate-decoder/">certificate decoder</a> to read its names, dates and issuer.';
  var DOCS_LE = { t: 'Let\u2019s Encrypt: Chains of trust', u: 'https://letsencrypt.org/certificates/' };
  var DOCS_CF5 = { t: 'Cloudflare: 5xx errors (520 to 527)', u: 'https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/' };
  var DOCS_MODES = { t: 'Cloudflare: Encryption modes', u: 'https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/' };
  KTGuide.start({
    start: 'which',
    nodes: {
      which: {
        q: 'Which error does the browser show?',
        help: '<p>The code is in small print on the warning page (Chrome and Edge show <code>NET::ERR_...</code>; Firefox shows codes such as <code>SSL_ERROR_BAD_CERT_DOMAIN</code> under Advanced).</p>',
        options: [
          { label: 'NET::ERR_CERT_COMMON_NAME_INVALID or SSL_ERROR_BAD_CERT_DOMAIN (name mismatch)', next: 'name', crumb: 'Name mismatch' },
          { label: 'NET::ERR_CERT_DATE_INVALID or SEC_ERROR_EXPIRED_CERTIFICATE', next: 'date', crumb: 'Date invalid' },
          { label: 'NET::ERR_CERT_AUTHORITY_INVALID or SEC_ERROR_UNKNOWN_ISSUER', next: 'authority', crumb: 'Authority invalid' },
          { label: 'ERR_SSL_PROTOCOL_ERROR or ERR_SSL_VERSION_OR_CIPHER_MISMATCH', next: 'r_protocol', crumb: 'Protocol error' },
          { label: 'Cloudflare error 525 or 526', next: 'r_cf', crumb: 'Cloudflare 525/526' },
          { label: 'No error page, but "Not secure" or no padlock', next: 'r_mixed', crumb: 'Not secure' },
          { label: 'The page says I can\u2019t proceed because the site uses HSTS', next: 'r_hsts', crumb: 'HSTS' }
        ]
      },
      name: {
        q: 'Which names does the certificate cover?',
        help: '<p>Click "Not secure", then the certificate details, and read the Subject Alternative Names. A wildcard such as <code>*.example.com</code> covers <code>www.example.com</code> but not <code>example.com</code> itself or <code>a.b.example.com</code>. From a terminal:</p>' + OPENSSL,
        options: [
          { label: 'The domain, but not this variant (www, non-www or a subdomain)', next: 'r_www', crumb: 'Missing variant' },
          { label: 'A different domain entirely (the host\u2019s or server\u2019s own name)', next: 'r_default', crumb: 'Different domain' }
        ]
      },
      date: {
        q: 'Has the certificate really expired?',
        help: '<p>Look at "Valid from" and "Valid to" in the certificate details, and at the date and time on the device that shows the error.</p>',
        options: [
          { label: 'Yes, the "Valid to" date has passed', next: 'r_expired', crumb: 'Expired' },
          { label: 'No, but the device\u2019s clock is wrong', next: 'r_clock', crumb: 'Wrong clock' },
          { label: 'No, and it only fails on older devices', next: 'r_chain', crumb: 'Only old devices' }
        ]
      },
      authority: {
        q: 'Who issued the certificate?',
        help: '<p>The issuer is in the certificate details ("Issued by").</p>',
        options: [
          { label: 'The server itself (self-signed, or the control panel\u2019s default)', next: 'r_selfsigned', crumb: 'Self-signed' },
          { label: 'A public CA (Let\u2019s Encrypt, Sectigo, DigiCert...), but some browsers or tools complain', next: 'r_chain', crumb: 'Public CA' },
          { label: 'An antivirus, firewall or company name', next: 'r_intercept', crumb: 'Interception' }
        ]
      },

      r_www: {
        result: 'fail', title: 'The certificate doesn\u2019t cover this hostname',
        summary: 'The certificate is valid, but it was issued for a different set of names. Re-issue it with every hostname visitors use.',
        explain: '<p>Browsers only check the Subject Alternative Name list. A certificate for <code>example.com</code> doesn\u2019t cover <code>www.example.com</code> unless both are listed. A common cause is issuing the certificate before the <code>www</code> record pointed at the server, so the CA couldn\u2019t validate it and left it out.</p>',
        actions: [
          'Make sure every name (with and without www, and any subdomains) resolves to this server, using the <a href="/tools/dns-lookup/">DNS lookup</a>.',
          'Re-issue the certificate including all the names (with certbot: <code>-d example.com -d www.example.com</code>), or use the host\u2019s "issue SSL" button again.',
          'Redirect the variant you don\u2019t use to the main one, after it has a certificate.',
          SEARCH
        ],
        docs: [{ t: 'MDN: Transport Layer Security', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Transport_Layer_Security' }, DOCS_LE]
      },
      r_default: {
        result: 'fail', title: 'The server is presenting someone else\u2019s certificate',
        summary: 'A certificate for an unrelated name means no certificate is set up for your domain on that server, or the domain points to the wrong server.',
        explain: '<p>A server hosting many sites picks the certificate by the name the browser sends (SNI). When none matches, it falls back to a default certificate, usually the server\u2019s own host name. Either the certificate for your domain was never installed, or DNS points to a server that doesn\u2019t host the site (for example the old host after a migration).</p>',
        actions: [
          'Check that the domain resolves to your current server with the <a href="/tools/dns-lookup/">DNS lookup</a>; if not, follow the <a href="/tools/guides/is-it-dns/">Is it DNS? guide</a>.',
          'Issue or install a certificate for the domain in the hosting panel, and check the site is bound to it.',
          SEARCH
        ],
        docs: [{ t: 'Cloudflare: What is SNI?', u: 'https://www.cloudflare.com/learning/ssl/what-is-sni/' }]
      },
      r_expired: {
        result: 'fail', title: 'The certificate has expired',
        summary: 'The certificate on the server is past its end date. Renew it and make sure renewal is automatic.',
        explain: '<p>Most certificates are now short-lived and renewed automatically, so an expiry usually means the renewal failed: the domain no longer pointed at the server, a redirect or firewall blocked the validation request to <code>/.well-known/acme-challenge/</code>, a DNS API token expired, or the certificate was renewed but the web server wasn\u2019t reloaded to use it.</p>',
        actions: [
          'Renew now: in the hosting panel, or with <code>certbot renew</code> and a web server reload.',
          'If renewal fails, read the error: it names the validation step that failed. Check DNS and that <code>/.well-known/acme-challenge/</code> is reachable over HTTP.',
          'Check the timer or cron job that runs renewal: <code>certbot renew --dry-run</code>.',
          DECODE
        ],
        docs: [{ t: 'Let\u2019s Encrypt: Challenge types', u: 'https://letsencrypt.org/docs/challenge-types/' }, { t: 'Certbot documentation', u: 'https://eff-certbot.readthedocs.io/en/stable/' }]
      },
      r_clock: {
        result: 'info', title: 'The device\u2019s date or time is wrong',
        summary: 'The certificate is fine. The device thinks it\u2019s a different date, so every certificate looks expired or not yet valid.',
        explain: '<p>Browsers check the certificate\u2019s validity period against the device clock. A dead motherboard battery, a computer that was off for a long time, or a manually set time zone can put the clock days or years out, and then many HTTPS sites fail at once.</p>',
        actions: [
          'Turn on automatic date and time in the device\u2019s settings, and check the time zone.',
          'Restart the browser and try again.'
        ],
        docs: [{ t: 'MDN: Transport Layer Security', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Transport_Layer_Security' }]
      },
      r_chain: {
        result: 'fail', title: 'The certificate chain is incomplete, or the device is too old',
        summary: 'Browsers that already know the intermediate certificate work, others don\u2019t: the server must send the full chain.',
        explain: '<p>A server should send its own certificate plus the intermediate certificate(s) that link it to a trusted root. Desktop browsers often fill in a missing intermediate on their own, so the site looks fine there while phones, older devices and tools like <code>curl</code> fail. With certbot, installing <code>cert.pem</code> instead of <code>fullchain.pem</code> is the classic cause. Very old devices can also fail because they don\u2019t trust the root the chain leads to, and only a device update fixes that.</p>',
        actions: [
          'Check what the server sends: the command below should list your certificate followed by at least one intermediate.' + OPENSSL_CODE,
          'Install the full chain: <code>fullchain.pem</code> with certbot, or the "CA bundle" from your certificate provider pasted after your certificate.',
          'Reload the web server and test again on the failing device.',
          DECODE
        ],
        docs: [DOCS_LE, { t: 'nginx: Configuring HTTPS servers (certificate chains)', u: 'https://nginx.org/en/docs/http/configuring_https_servers.html#chains' }]
      },
      r_selfsigned: {
        result: 'fail', title: 'A self-signed or default certificate',
        summary: 'No browser trusts a certificate the server signed itself. Install one from a public CA; free ones work everywhere.',
        explain: '<p>Control panels and web servers ship with a self-signed certificate so HTTPS works at all. It encrypts but proves nothing about who you are talking to, so browsers warn. Seeing it on your domain means the real certificate isn\u2019t installed or isn\u2019t attached to this site.</p>',
        actions: [
          'Issue a free certificate in the hosting panel (often called AutoSSL or Let\u2019s Encrypt), or with certbot.',
          'Check that the domain points to this server, because issuance needs it.',
          SEARCH
        ],
        docs: [{ t: 'Let\u2019s Encrypt: Getting started', u: 'https://letsencrypt.org/getting-started/' }]
      },
      r_intercept: {
        result: 'info', title: 'Your network or security software is intercepting HTTPS',
        summary: 'Something on your side is replacing the site\u2019s certificate with its own. The site itself is probably fine.',
        explain: '<p>Some antivirus programs, corporate firewalls and parental-control filters decrypt HTTPS to inspect it, re-signing each site with their own certificate. If that certificate isn\u2019t trusted by the browser, every site shows this error. Public Wi-Fi login pages can cause a similar warning until you sign in.</p>',
        actions: [
          'Test from another network, such as mobile data. If it works there, the site is fine.',
          'Turn off HTTPS scanning in the antivirus, or ask your IT team about the inspection certificate.',
          'On public Wi-Fi, open any plain http:// page to reach the sign-in page first.'
        ],
        docs: [{ t: 'Cloudflare: What is an SSL certificate?', u: 'https://www.cloudflare.com/learning/ssl/what-is-an-ssl-certificate/' }]
      },
      r_protocol: {
        result: 'fail', title: 'The browser and the server can\u2019t agree on a secure connection',
        summary: 'The TLS handshake fails before any certificate check: an old protocol, no shared cipher, no certificate for this name, or not HTTPS on port 443 at all.',
        explain: '<p>Current browsers only accept TLS 1.2 and 1.3. A server limited to older versions or weak ciphers fails with a version or cipher mismatch. The same error appears when the server has no certificate configured for the name requested, or when port 443 answers with plain HTTP (a common nginx mistake: <code>listen 443</code> without <code>ssl</code>).</p>',
        actions: [
          'Run the <code>openssl s_client</code> command against the server; add <code>-tls1_2</code> or <code>-tls1_3</code> to test each version.' + OPENSSL_CODE,
          'Enable TLS 1.2 and 1.3 with modern ciphers. In nginx, check the server block has <code>listen 443 ssl;</code> and certificate lines.',
          'Make sure a certificate is installed for this exact hostname.',
          'If it only fails on one network, a firewall or proxy may be interfering.'
        ],
        docs: [{ t: 'nginx: Configuring HTTPS servers', u: 'https://nginx.org/en/docs/http/configuring_https_servers.html' }, { t: 'Mozilla: Server Side TLS recommendations', u: 'https://wiki.mozilla.org/Security/Server_Side_TLS' }]
      },
      r_cf: {
        result: 'fail', title: 'Cloudflare can\u2019t make a valid HTTPS connection to your server',
        summary: '525 means the TLS handshake between Cloudflare and your server failed; 526 means your server\u2019s certificate isn\u2019t valid while the mode is Full (strict).',
        explain: '<p>With Full or Full (strict), Cloudflare connects to your server over HTTPS. A 525 happens when the server doesn\u2019t answer TLS on port 443 or the handshake fails. A 526 happens in Full (strict) when the origin certificate is expired, self-signed or for another name. Visitors see a valid Cloudflare certificate; the problem is between Cloudflare and you.</p>',
        actions: [
          'Look up what the code means on the <a href="/tools/http-status-codes/?code=526">HTTP status codes</a> reference.',
          'Install a valid certificate on the server: a public one, or a free Cloudflare Origin CA certificate (trusted by Cloudflare only).',
          'Check that the server listens on port 443 with TLS and supports SNI.',
          'Keep the mode on Full (strict) once the origin certificate is valid; don\u2019t switch to Flexible to hide it.'
        ],
        docs: [DOCS_CF5, DOCS_MODES]
      },
      r_mixed: {
        result: 'warn', title: 'Mixed content: the page loads some files over HTTP',
        summary: 'The page itself is HTTPS, but images, scripts or styles are requested with http:// links, so the browser doesn\u2019t show a secure padlock.',
        explain: '<p>Browsers block insecure scripts, stylesheets and frames on HTTPS pages (which can break layout or features), and either upgrade or flag insecure images and media. The links usually come from content saved before the site moved to HTTPS, hard-coded theme URLs, or a WordPress Site Address still set to http.</p>',
        actions: [
          'Open the browser console (F12): each mixed-content warning names the http:// URL.',
          'In WordPress, set both URLs in Settings, General to https, then update stored links: <code>wp search-replace \'http://example.com\' \'https://example.com\' --skip-columns=guid</code>.',
          'Fix hard-coded http:// links in the theme and in external embeds.',
          'As a safety net, send <code>Content-Security-Policy: upgrade-insecure-requests</code>; the <a href="/tools/header-analyzer/">header analyzer</a> shows what the site sends.'
        ],
        docs: [{ t: 'MDN: Mixed content', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content' }]
      },
      r_hsts: {
        result: 'info', title: 'HSTS removes the "proceed anyway" button',
        summary: 'HSTS isn\u2019t the error itself. The site told browsers to require valid HTTPS, so a certificate problem can\u2019t be bypassed. Find the underlying error.',
        explain: '<p>A site that sends <code>Strict-Transport-Security</code> (or is on the browser\u2019s preload list) must always be reached over valid HTTPS for the duration of <code>max-age</code>. Any certificate problem then becomes a hard stop. The page still names the real error, such as <code>NET::ERR_CERT_DATE_INVALID</code>; fix that and the warning disappears.</p>',
        actions: [
          'Read the error code on the page and start this guide again with that code.',
          'Don\u2019t try to remove HSTS to get around it: browsers keep the policy until <code>max-age</code> runs out.',
          'Check the header the site sends with the <a href="/tools/header-analyzer/">header analyzer</a>.'
        ],
        docs: [{ t: 'MDN: Strict-Transport-Security', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security' }]
      }
    }
  });
})();
