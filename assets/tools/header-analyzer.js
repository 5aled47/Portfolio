/* HTTP Header Analyzer: parses pasted response headers (with redirects) and grades security, cookies and caching. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var DOCS = [
    { t: 'MDN: HTTP headers reference', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers' },
    { t: 'MDN: Strict-Transport-Security', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security' },
    { t: 'MDN: Set-Cookie', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie' },
    { t: 'RFC 9111: HTTP caching', u: 'https://www.rfc-editor.org/rfc/rfc9111' }
  ];
  var SAMPLE = [
    'HTTP/1.1 301 Moved Permanently', 'Server: nginx/1.18.0 (Ubuntu)', 'Date: Mon, 21 Dec 2026 10:00:00 GMT', 'Content-Type: text/html', 'Location: https://www.example.com/', '',
    'HTTP/2 200', 'server: nginx/1.18.0 (Ubuntu)', 'date: Mon, 21 Dec 2026 10:00:00 GMT', 'content-type: text/html; charset=UTF-8', 'x-powered-by: PHP/8.1.2',
    'cache-control: max-age=0, no-cache', 'set-cookie: session_id=abc123; path=/; HttpOnly', 'set-cookie: prefs=dark; path=/; Secure; SameSite=Lax',
    'strict-transport-security: max-age=31536000', 'x-frame-options: SAMEORIGIN', 'x-xss-protection: 1; mode=block',
    "content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.com", 'x-cache: MISS', 'content-encoding: br', 'vary: Accept-Encoding'
  ].join('\n');
  var CACHE = ['cache-control', 'cdn-cache-control', 'surrogate-control', 'expires', 'pragma', 'etag', 'last-modified', 'age', 'vary', 'cf-cache-status', 'x-cache', 'x-cache-status', 'x-cache-hits', 'x-proxy-cache', 'x-served-by', 'x-vercel-cache', 'x-nf-request-id', 'x-kinsta-cache', 'x-litespeed-cache', 'x-fastcgi-cache', 'x-varnish', 'via', 'cache-status'];

  function parse(text) {
    var res = [], cur = null;
    String(text).replace(/\r/g, '').split('\n').forEach(function (line) {
      var st = /^\s*HTTP\/[\d.]+\s+(\d{3})\s*(.*)$/i.exec(line);
      if (st) { cur = { status: +st[1], reason: st[2].trim(), h: [] }; res.push(cur); return; }
      var ps = /^\s*:status:?\s*(\d{3})/.exec(line);
      if (ps) { cur = { status: +ps[1], reason: '', h: [] }; res.push(cur); return; }
      if (/^[ \t]+\S/.test(line) && cur && cur.h.length) { cur.h[cur.h.length - 1][1] += ' ' + line.trim(); return; }
      var m = /^\s*([A-Za-z0-9!#$%&'*+.^_`|~-]+)\s*:\s?(.*)$/.exec(line);
      if (!m) return;
      if (!cur) { cur = { status: 0, reason: '', h: [] }; res.push(cur); }
      cur.h.push([m[1].toLowerCase(), m[2].trim()]);
    });
    res.forEach(function (r) { r.get = function (n) { return r.h.filter(function (x) { return x[0] === n; }).map(function (x) { return x[1]; }); }; r.one = function (n) { return r.get(n)[0]; }; });
    return res.filter(function (r) { return r.h.length || r.status; });
  }
  function cspDirs(v) { var o = {}; String(v || '').split(';').forEach(function (d) { var p = d.trim().split(/\s+/); if (p[0]) o[p[0].toLowerCase()] = p.slice(1); }); return o; }

  K.$('#f-sample').addEventListener('click', function () { form.elements.h.value = SAMPLE; form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); });

  K.bindForm(form, function (v) {
    var list = parse(v.h || '');
    if (!list.length || !list.some(function (r) { return r.h.length; })) { K.fieldError(form, 'No headers found. Paste lines like "content-type: text/html", for example the output of curl -sIL https://example.com/.', 'h'); return; }
    K.fieldError(form, '');
    analyse(list);
  });

  function analyse(list) {
    var r = list[list.length - 1], checks = [], actions = [], score = 0, body = '';
    var ok = function (t, d) { checks.push({ status: 'ok', title: t, detail: d }); }, warn = function (t, d) { checks.push({ status: 'warn', title: t, detail: d }); },
      fail = function (t, d) { checks.push({ status: 'fail', title: t, detail: d }); }, info = function (t, d) { checks.push({ status: 'info', title: t, detail: d }); };
    var ctype = (r.one('content-type') || '').toLowerCase(), html = !ctype || ctype.indexOf('text/html') > -1;

    /* redirect chain */
    if (list.length > 1 || (r.status >= 300 && r.status < 400)) {
      body += '<h3>Redirect chain</h3>' + K.table(['#', 'Status', 'Location'], list.map(function (x, i) {
        return [String(i + 1), String(x.status || '?') + (x.reason ? ' ' + esc(x.reason) : ''), { cls: 'mono', html: esc(x.one('location') || (i === list.length - 1 ? '(final response)' : '')) }];
      }), { label: 'Redirect chain' });
      var hops = list.filter(function (x) { return x.status >= 300 && x.status < 400; }).length;
      if (r.status >= 300 && r.status < 400) warn('The last response is a ' + r.status + ' redirect', 'The checks below are for the redirect, not the page. Add <code>-L</code> to curl so it follows redirects, and paste again.');
      else if (hops > 1) warn(hops + ' redirects before the page', 'Each one costs a round trip. Point the first redirect straight at the final URL.');
      else if (hops === 1) info('One redirect before the page', esc(list[0].one('location') || ''));
      if (list.some(function (x) { return x.status === 302 || x.status === 307; }) && hops) info('Temporary redirect (302 or 307) in the chain', 'For a permanent move (HTTP to HTTPS, www to non-www) use 301 or 308 so search engines and browsers remember it.');
    }
    if (r.status >= 400) fail('The final response is an error: ' + r.status + (r.reason ? ' ' + esc(r.reason) : ''), 'Headers on error pages are often different from normal pages.');

    /* HSTS */
    var hsts = r.get('strict-transport-security');
    if (!hsts.length) { fail('No Strict-Transport-Security (HSTS)', 'Browsers may still try plain HTTP first, which can be intercepted. Only sent over HTTPS, so if you pasted an http:// response this is expected.'); actions.push('Add <code>Strict-Transport-Security: max-age=31536000</code> on the HTTPS site (start with a short max-age while testing).'); }
    else {
      var ma = /max-age\s*=\s*"?(\d+)/i.exec(hsts[0]), age = ma ? +ma[1] : -1;
      if (hsts.length > 1) warn('HSTS is sent ' + hsts.length + ' times', 'Browsers use only the first. Remove the duplicate (often a CDN and the server both add it).');
      if (age >= 15552000) { score++; ok('HSTS is set (max-age ' + K.fmtDuration(age) + ')', esc(hsts[0])); }
      else if (age > 0) { score += 0.5; warn('HSTS max-age is short (' + K.fmtDuration(age) + ')', 'Fine while testing; raise it to at least 15552000 (180 days), ideally a year.'); }
      else { warn('HSTS has max-age=0 or none', 'max-age=0 tells browsers to forget HSTS. ' + esc(hsts[0])); }
    }

    /* CSP */
    var csp = r.get('content-security-policy'), cspRO = r.get('content-security-policy-report-only'), dirs = cspDirs(csp.join(';'));
    if (csp.length) {
      var src = dirs['script-src'] || dirs['default-src'], issues = [];
      if (!src) issues.push('it has no script-src or default-src, so scripts are not restricted');
      else {
        if (src.indexOf("'unsafe-inline'") > -1 && !src.some(function (s) { return /^'(nonce|sha\d+)-/.test(s) || s === "'strict-dynamic'"; })) issues.push("scripts allow 'unsafe-inline', which leaves XSS protection weak");
        if (src.indexOf("'unsafe-eval'") > -1) issues.push("scripts allow 'unsafe-eval'");
        if (src.some(function (s) { return s === '*' || s === 'https:' || s === 'http:' || s === 'data:'; })) issues.push('scripts may load from any host (' + esc(src.filter(function (s) { return /^(\*|https?:|data:)$/.test(s); }).join(' ')) + ')');
      }
      if (issues.length) { score += 0.5; warn('Content-Security-Policy is set, but ' + issues[0], issues.slice(1).join('; ') || 'Move inline scripts to files, or use nonces or hashes, then remove the unsafe keywords.'); }
      else { score++; ok('Content-Security-Policy restricts scripts'); }
    } else if (cspRO.length) { score += 0.25; info('Content-Security-Policy is in Report-Only mode', 'It reports violations but blocks nothing. Switch to the enforcing header once reports are clean.'); dirs = cspDirs(cspRO.join(';')); }
    else { warn('No Content-Security-Policy', 'A CSP limits where scripts can load from, which contains the damage from injected code.'); actions.push('Build a CSP with the <a href="/tools/security-headers/">Security Headers Generator</a> and deploy it as Report-Only first.'); }

    /* nosniff */
    var xcto = r.one('x-content-type-options');
    if (xcto && /nosniff/i.test(xcto)) { score++; ok('X-Content-Type-Options: nosniff'); }
    else { warn('No X-Content-Type-Options: nosniff', 'Browsers may guess a file\u2019s type and run it as a script.'); actions.push('Add <code>X-Content-Type-Options: nosniff</code>.'); }

    /* framing */
    var xfo = (r.one('x-frame-options') || '').toUpperCase(), fa = csp.length && dirs['frame-ancestors'];
    if (fa) { score++; ok('Framing controlled by CSP frame-ancestors', esc(fa.join(' '))); }
    else if (/^(DENY|SAMEORIGIN)$/.test(xfo.trim())) { score++; ok('X-Frame-Options: ' + esc(xfo)); }
    else if (xfo) { score += 0.5; warn('X-Frame-Options value "' + esc(xfo) + '" is not supported', 'ALLOW-FROM is ignored by current browsers. Use CSP frame-ancestors to allow specific sites.'); }
    else if (html) { warn('No clickjacking protection', 'Other sites can show your pages in a frame.'); actions.push('Add <code>X-Frame-Options: SAMEORIGIN</code>, or <code>frame-ancestors \'self\'</code> in the CSP.'); }

    /* referrer */
    var ref = (r.one('referrer-policy') || '').toLowerCase();
    if (!ref) { score += 0.5; info('No Referrer-Policy', 'Browsers default to strict-origin-when-cross-origin, which is reasonable. Setting it makes the choice explicit.'); }
    else if (/unsafe-url|no-referrer-when-downgrade/.test(ref)) { warn('Referrer-Policy: ' + esc(ref), 'Sends full URLs (including paths and query strings) to other sites. Use strict-origin-when-cross-origin.'); }
    else { score++; ok('Referrer-Policy: ' + esc(ref)); }

    /* permissions */
    if (r.one('permissions-policy')) { score++; ok('Permissions-Policy is set', esc(r.one('permissions-policy'))); }
    else { info('No Permissions-Policy', 'Optional. It switches off browser features (camera, microphone, location) your site doesn\u2019t use.'); }
    if (r.one('feature-policy')) info('Feature-Policy is the old name', 'Replace it with Permissions-Policy, which uses a different syntax.');

    /* deprecated */
    var xxss = r.one('x-xss-protection');
    if (xxss && !/^0/.test(xxss.trim())) { warn('X-XSS-Protection: ' + esc(xxss), 'Deprecated: current browsers ignore it, and the old filter it enabled could be abused. Remove it, or send "0", and rely on a CSP.'); actions.push('Remove X-XSS-Protection (or set it to 0).'); }
    if (r.one('expect-ct')) info('Expect-CT is obsolete', 'Certificate Transparency is now enforced by browsers anyway. It can be removed.');

    /* cookies */
    var cookies = r.get('set-cookie');
    if (cookies.length) {
      var rows = cookies.map(function (c) {
        var parts = c.split(';').map(function (s) { return s.trim(); }), nm = parts[0].split('=')[0], at = parts.slice(1).map(function (s) { return s.toLowerCase(); });
        var sec = at.indexOf('secure') > -1, ho = at.indexOf('httponly') > -1, ss = (at.filter(function (a) { return a.indexOf('samesite=') === 0; })[0] || '').split('=')[1] || '';
        if (!sec) warn('Cookie <code>' + esc(nm) + '</code> has no Secure flag', 'It can be sent over plain HTTP.');
        if (!ho) warn('Cookie <code>' + esc(nm) + '</code> has no HttpOnly flag', 'Scripts on the page can read it. Fine only if your own JavaScript needs it; session cookies should be HttpOnly.');
        if (ss === 'none' && !sec) fail('Cookie <code>' + esc(nm) + '</code> is SameSite=None without Secure', 'Browsers reject it.');
        return [{ cls: 'mono', html: esc(nm) }, sec ? 'Yes' : '<strong>No</strong>', ho ? 'Yes' : '<strong>No</strong>', ss ? esc(ss) : 'not set (Lax by default in most browsers)'];
      });
      if (cookies.some(function (c) { return !/;\s*secure/i.test(c) || !/;\s*httponly/i.test(c); })) actions.push('Set cookies with <code>Secure; HttpOnly; SameSite=Lax</code> unless a script needs to read them (then leave out HttpOnly).');
      body += '<h3>Cookies</h3>' + K.table(['Cookie (value hidden)', 'Secure', 'HttpOnly', 'SameSite'], rows, { label: 'Cookies' });
    }

    /* version disclosure */
    ['server', 'x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version', 'x-generator'].forEach(function (n) {
      var val = r.one(n); if (!val) return;
      if (/\d+\.\d+/.test(val)) { warn(n.replace(/(^|-)\w/g, function (s) { return s.toUpperCase(); }) + ' reveals a version: ' + esc(val), 'Version numbers help attackers match known vulnerabilities. Hide them (and keep the software updated).'); }
      else if (n !== 'server') info(n + ': ' + esc(val), 'Not needed by browsers; it can be removed.');
    });
    if (checks.some(function (c) { return /reveals a version/.test(c.title); })) actions.push('Hide versions: <code>server_tokens off;</code> (Nginx), <code>ServerTokens Prod</code> and <code>ServerSignature Off</code> (Apache), <code>expose_php = Off</code> (PHP).');

    /* caching and delivery */
    var cacheRows = CACHE.filter(function (n) { return r.get(n).length; }).map(function (n) { return [{ cls: 'mono', html: esc(n) }, { cls: 'mono', html: r.get(n).map(esc).join('<br>') }, cacheNote(n, r.one(n))]; });
    var cc = r.one('cache-control');
    if (!cc && !r.one('expires')) info('No Cache-Control or Expires', 'Browsers and CDNs will guess how long to cache (heuristic caching), often from Last-Modified.');
    else if (cc) {
      var c = cc.toLowerCase(), mx = /(?:^|,)\s*max-age=(\d+)/.exec(c);
      if (html && mx && +mx[1] > 3600 && !/no-cache|no-store|private/.test(c)) warn('This HTML page is cacheable for ' + K.fmtDuration(+mx[1]), 'Visitors may not see updates for that long. HTML is usually given a short max-age or no-cache.');
      info('Cache-Control: ' + esc(cc), '<a href="/tools/cache-control/?mode=explain&amp;cc=' + encodeURIComponent(cc) + '">Explain this value</a>.');
    }
    var enc = (r.one('content-encoding') || '').toLowerCase();
    if (enc) ok('Compressed with ' + esc(enc));
    else if (html && r.status < 300) info('No Content-Encoding', 'curl only gets a compressed response when it asks for one. Paste the output of <code>curl -sIL --compressed</code>; if it is still missing, turn on gzip or Brotli on the server.');
    if (cacheRows.length) body += '<h3>Caching and CDN headers</h3>' + K.table(['Header', 'Value', 'Meaning'], cacheRows, { label: 'Caching headers' });

    body += '<h3>All headers of the final response</h3>' + K.table(['Header', 'Value'], r.h.map(function (h) { return [{ cls: 'mono', html: esc(h[0]) }, { cls: 'mono', html: h[0] === 'set-cookie' ? esc(h[1].split('=')[0]) + '=<em>(hidden)</em>' + esc(h[1].indexOf(';') > -1 ? h[1].slice(h[1].indexOf(';')) : '') : esc(h[1]) }]; }), { label: 'All headers' });

    var grade = score >= 5.5 ? 'A' : score >= 4.5 ? 'B' : score >= 3.5 ? 'C' : score >= 2 ? 'D' : 'F';
    var status = grade === 'A' ? 'ok' : grade === 'B' || grade === 'C' ? 'warn' : 'fail';
    K.report(out, {
      status: status, badge: 'Grade ' + grade,
      title: 'Security headers: grade ' + grade + ' (' + score + ' of 6)',
      summary: (r.status ? 'Final response ' + r.status + (r.reason ? ' ' + esc(r.reason) : '') + ', ' : '') + r.h.length + ' header' + (r.h.length === 1 ? '' : 's') + (list.length > 1 ? ' after ' + (list.length - 1) + ' redirect' + (list.length > 2 ? 's' : '') : '') + '. The grade counts HSTS, CSP, nosniff, frame protection, Referrer-Policy and Permissions-Policy.',
      checks: checks, body: body,
      explain: '<p>Security headers tell the browser how strictly to treat your pages: HTTPS only (HSTS), where scripts may come from (CSP), no type guessing (nosniff), no framing by other sites, and how much of the URL to share with other sites. They do not fix vulnerabilities in the site itself; they limit the damage and close easy attacks.</p><p>Caching headers decide how long browsers and CDNs keep a copy. Status headers such as <code>cf-cache-status</code> or <code>x-cache</code> show whether this particular response came from the CDN cache (HIT) or from your server (MISS, BYPASS, DYNAMIC).</p>',
      actions: actions.length ? actions.concat(['Generate a complete set with the <a href="/tools/security-headers/">Security Headers Generator</a>, deploy it, and paste the new headers here to confirm.']) : ['Nothing urgent. Re-check after server, CDN or plugin changes, since they can add or drop headers.'],
      docs: DOCS, share: true
    });
  }

  function cacheNote(n, v) {
    var s = String(v || '').toUpperCase();
    var hit = /HIT/.test(s) ? 'Served from the cache.' : /MISS|EXPIRED/.test(s) ? 'Not in the cache (or expired): fetched from your server.' : /BYPASS|DYNAMIC/.test(s) ? 'The CDN did not cache this response (by rule, or because of a cookie or Cache-Control).' : /STALE|UPDATING|REVALIDATED/.test(s) ? 'A cached copy was served while it is refreshed or checked.' : '';
    return ({
      'cache-control': 'How long browsers and shared caches may keep this response.', 'cdn-cache-control': 'Like Cache-Control, but only for CDNs.', 'surrogate-control': 'Caching instructions for a CDN or reverse proxy.',
      'expires': 'Older absolute expiry date. Ignored when Cache-Control has max-age.', 'pragma': 'HTTP/1.0 leftover. Ignored by modern caches when Cache-Control is present.',
      'etag': 'Version tag. The browser sends it back (If-None-Match) to get a quick 304 Not Modified.', 'last-modified': 'Used for If-Modified-Since revalidation, and for guessing freshness when nothing else is set.',
      'age': 'Seconds this copy has been in a shared cache. Above 0 means it came from a cache.', 'vary': 'Request headers that make the cache store separate copies.',
      'via': 'Proxies or CDNs the response passed through.', 'x-served-by': 'Which cache server answered.', 'cache-status': 'Standard cache status (RFC 9211).'
    }[n]) || hit || 'CDN or server cache status.';
  }
})();
