/* Security Headers Generator: builds HSTS, CSP and related headers for Nginx, Apache or a _headers file. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var DOCS = [
    { t: 'MDN: Strict-Transport-Security', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security' },
    { t: 'MDN: Content Security Policy (CSP)', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP' },
    { t: 'nginx: add_header directive', u: 'https://nginx.org/en/docs/http/ngx_http_headers_module.html#add_header' },
    { t: 'Apache: mod_headers', u: 'https://httpd.apache.org/docs/2.4/mod/mod_headers.html' }
  ];
  var KEYWORDS = ["'self'", "'none'", "'unsafe-inline'", "'unsafe-eval'", "'strict-dynamic'", "'wasm-unsafe-eval'", "'unsafe-hashes'"];
  /* default-checked boxes: a shared link that leaves one out means it was unticked */
  var p = K.params();
  if (Object.keys(p).length) K.$$('input[type="checkbox"]', form).forEach(function (c) { if (!(c.name in p)) c.checked = false; });

  function sources(s, bad) {
    return String(s || '').split(/[\s,]+/).filter(Boolean).filter(function (t) {
      var ok = KEYWORDS.indexOf(t.toLowerCase()) > -1 || /^'(nonce|sha256|sha384|sha512)-[A-Za-z0-9+/=_-]+'$/.test(t) || /^(https?:|wss?:|data:|blob:|\*)$/.test(t) ||
        /^((https?|wss?):\/\/)?(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+|:\*)?(\/[^\s;,'"]*)?$/i.test(t);
      if (!ok) bad.push(t);
      return ok;
    });
  }

  K.bindForm(form, function (v) {
    var H = [], notes = [], checks = [], bad = [];
    if (v.hsts) {
      var age = +v.hsts_age, hv = 'max-age=' + age + (v.hsts_sub ? '; includeSubDomains' : '') + (v.hsts_pre ? '; preload' : '');
      H.push(['Strict-Transport-Security', hv, 'Tells browsers to use HTTPS only for this host for max-age seconds, even if someone types http://. Only browsers that have already seen it over HTTPS apply it.']);
      if (v.hsts_pre) {
        if (age < 31536000 || !v.hsts_sub) checks.push({ status: 'fail', title: 'preload needs max-age of at least 1 year and includeSubDomains', detail: 'hstspreload.org will refuse the domain otherwise.' });
        checks.push({ status: 'warn', title: 'preload is hard to undo', detail: 'Once your domain is in the browsers\u2019 built-in list, every subdomain must work over HTTPS. Removal takes months to reach users. Only add it when you are sure, then submit the domain at hstspreload.org.' });
      }
      if (v.hsts_sub) checks.push({ status: 'warn', title: 'includeSubDomains covers every subdomain', detail: 'Any subdomain still on plain HTTP (an old intranet page, a mail web interface, a device) will stop loading for visitors who have seen this header.' });
      if (age < 15552000) checks.push({ status: 'info', title: 'Short HSTS max-age', detail: 'Fine while testing. Raise it to at least 180 days (15552000) once everything works over HTTPS.' });
    }
    if (v.csp) {
      var fa = v.frame === 'none' ? "'none'" : v.frame === 'self' ? "'self'" : '*';
      var dir = [
        "default-src 'self'",
        ['script-src', "'self'"].concat(sources(v.script, bad)).join(' '),
        ['style-src', "'self'"].concat(v.csp_inline ? ["'unsafe-inline'"] : [], sources(v.style, bad)).join(' '),
        ['img-src', "'self'", 'data:'].concat(sources(v.img, bad)).join(' '),
        ['font-src', "'self'"].concat(sources(v.font, bad)).join(' '),
        ['connect-src', "'self'"].concat(sources(v.connect, bad)).join(' '),
        "object-src 'none'", "base-uri 'self'", "form-action 'self'",
        'frame-ancestors ' + fa
      ];
      if (v.csp_upgrade) dir.push('upgrade-insecure-requests');
      var name = v.csp_ro ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
      H.push([name, dir.join('; '), 'Lists where scripts, styles, images, fonts and connections may come from. Anything else is blocked' + (v.csp_ro ? ' (in Report-Only mode, only reported in the browser console)' : '') + '. frame-ancestors controls who may frame the page; object-src \'none\' blocks plugins; base-uri and form-action stop injected markup from redirecting links and forms.']);
      if (v.csp_ro) checks.push({ status: 'info', title: 'CSP is in Report-Only mode', detail: 'Nothing is blocked yet. Browse your site with the console open, add the sources it reports, then untick Report-Only.' });
      else checks.push({ status: 'warn', title: 'CSP is enforced', detail: 'Anything not listed will be blocked. Test every page type (checkout, forms, embeds, admin) before deploying.' });
      if (v.csp_inline) checks.push({ status: 'info', title: "'unsafe-inline' allowed for styles", detail: 'Common and lower risk than inline scripts, but it does weaken the policy.' });
      if (bad.length) checks.push({ status: 'warn', title: 'Ignored ' + bad.length + ' source' + (bad.length > 1 ? 's' : '') + ' that did not look valid: ' + bad.map(function (b) { return '<code>' + esc(b) + '</code>'; }).join(', '), detail: 'Use host names like https://cdn.example.com or *.example.com, or quoted keywords like \'self\'.' });
    }
    if (v.xfo && v.frame !== 'any') H.push(['X-Frame-Options', v.frame === 'none' ? 'DENY' : 'SAMEORIGIN', 'The older way to stop other sites framing yours (clickjacking). Modern browsers use frame-ancestors from the CSP instead; send both for older ones.']);
    if (v.frame === 'any') checks.push({ status: 'warn', title: 'Framing is allowed for any site', detail: 'Other sites can load your pages in a frame and overlay them (clickjacking). Only choose this if the site is meant to be embedded.' });
    else if (!v.csp && !v.xfo) checks.push({ status: 'warn', title: 'No frame protection is sent', detail: 'Turn on the CSP (frame-ancestors) or X-Frame-Options.' });
    if (v.nosniff) H.push(['X-Content-Type-Options', 'nosniff', 'Stops browsers guessing a file\u2019s type, so an uploaded text file can\u2019t be run as a script. Make sure your server sends correct Content-Type headers.']);
    if (v.ref && v.ref !== 'off') H.push(['Referrer-Policy', v.ref, {
      'strict-origin-when-cross-origin': 'Full URL for links within your site, only the domain for other sites, nothing from HTTPS to HTTP. The browser default; sending it makes it explicit.',
      'no-referrer': 'Never sends a Referer. Most private, but your own analytics lose internal referrers.',
      'same-origin': 'Full URL within your site, nothing to other sites.',
      'strict-origin': 'Only the domain, and nothing from HTTPS to HTTP.',
      'no-referrer-when-downgrade': 'Sends the full URL to other sites over HTTPS, which can leak private paths and query strings. Not recommended.'
    }[v.ref]]);
    if (v.perm) H.push(['Permissions-Policy', 'camera=(), microphone=(), geolocation=()', 'Turns off access to the camera, microphone and location for this page and any frames in it. Remove one if your site needs it, or write e.g. geolocation=(self).']);
    if (v.coop && v.coop !== 'off') H.push(['Cross-Origin-Opener-Policy', v.coop, v.coop === 'same-origin' ? 'Puts the page in its own browsing context group, so a window it opens on another site (or one that opened it) cannot script it. It can break sign-in or payment pop-ups that talk back to the opener.' : 'Isolates the page from other sites\u2019 windows, but still lets pop-ups it opens (sign-in, payment) talk back to it.']);

    if (!H.length) { K.report(out, { status: 'info', title: 'No headers selected', summary: 'Tick at least one protection above.', focus: false, share: false }); return; }

    var text;
    if (v.fmt === 'apache') text = '<IfModule mod_headers.c>\n' + H.map(function (h) { return '    Header always set ' + h[0] + ' "' + h[1] + '"'; }).join('\n') + '\n</IfModule>';
    else if (v.fmt === 'headers') text = '/*\n' + H.map(function (h) { return '  ' + h[0] + ': ' + h[1]; }).join('\n');
    else text = '# inside the server { } block for the HTTPS site\n' + H.map(function (h) { return 'add_header ' + h[0] + ' "' + h[1] + '" always;'; }).join('\n');
    if (v.hsts && v.fmt !== 'headers') notes.push('Send HSTS over HTTPS only. On Nginx put it in the HTTPS server block; on Apache in the :443 virtual host (browsers ignore it over HTTP anyway).');
    if (v.fmt === 'headers') notes.push('Check your host supports a _headers file and where it must live (usually the root of the published folder).');

    var expl = K.table(['Header', 'What it does'], H.map(function (h) { return ['<span class="mono">' + esc(h[0]) + '</span>', h[2]]; }), { label: 'What each header does' });
    K.report(out, {
      status: checks.some(function (c) { return c.status === 'fail'; }) ? 'fail' : checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok',
      badge: 'Generated',
      title: H.length + ' header' + (H.length > 1 ? 's' : '') + ' for ' + { nginx: 'Nginx', apache: 'Apache', headers: 'a _headers file' }[v.fmt || 'nginx'],
      summary: 'Copy these into your configuration, reload, then check them with the <a href="/tools/header-analyzer/">HTTP Header Analyzer</a>.',
      checks: checks,
      body: K.code(text, { label: 'Generated header configuration' }) + (notes.length ? '<p class="note">' + notes.map(esc).join(' ') + '</p>' : '') + '<h3>What each header does</h3>' + expl,
      actions: [
        'Add the lines, then test the configuration (' + (v.fmt === 'apache' ? '<code>apachectl configtest</code>' : v.fmt === 'headers' ? 'deploy to a preview first if your host offers one' : '<code>nginx -t</code>') + ') before reloading.',
        'Run <code>curl -sI https://your-site/</code> and confirm each header appears once, not twice (a CDN or plugin may add some already).',
        v.csp && v.csp_ro ? 'Watch the browser console for CSP reports for a few days, then switch to the enforcing header.' : 'Re-check after adding new third-party scripts, fonts or embeds; each needs a CSP source.'
      ],
      docs: DOCS, focus: false, text: text
    });
  }, { live: true, runOnLoad: true });
})();
