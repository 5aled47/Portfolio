/* Cache-Control Builder: builds a Cache-Control header for a content type, or explains a pasted one directive by directive. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var DOCS = [
    { t: 'MDN: Cache-Control', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control' },
    { t: 'MDN: HTTP caching', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching' },
    { t: 'RFC 9111: HTTP caching', u: 'https://www.rfc-editor.org/rfc/rfc9111' },
    { t: 'RFC 9213: Targeted cache control (CDN-Cache-Control)', u: 'https://www.rfc-editor.org/rfc/rfc9213' }
  ];
  var IMG = 'png|jpe?g|gif|webp|avif|svg|ico';
  var P = {
    html: { name: 'HTML pages', browser: 'check', shared: true, cdn: 300, swr: 60, nginx: 'location ~* \\.html?$', apache: '<FilesMatch "\\.html?$">', path: '/*',
      why: 'The URL stays the same when the page changes, so browsers check for a new version on every visit. The check is cheap when the server sends an ETag or Last-Modified: an unchanged page comes back as a short 304.' },
    hashed: { name: 'versioned assets', browser: 31536000, immutable: true, shared: true, nginx: 'location ~* \\.[0-9a-f]{8,}\\.(?:css|js|mjs|woff2?|' + IMG + ')$', apache: '<FilesMatch "\\.[0-9a-f]{8,}\\.(css|js|mjs|woff2?|' + IMG + ')$">', path: '/assets/*',
      why: 'The file name changes whenever the content does, so a copy can be kept for a year and never re-checked (immutable). Only use this for files that really are versioned, or visitors will be stuck with old copies.' },
    images: { name: 'unversioned files', browser: 86400, shared: true, cdn: 604800, swr: 86400, nginx: 'location ~* \\.(?:' + IMG + '|woff2?|pdf)$', apache: '<FilesMatch "\\.(' + IMG + '|woff2?|pdf)$">', path: '/images/*',
      why: 'These keep their URL when replaced, so a moderate time is a trade-off: a replaced image can take up to a day to show for returning visitors. Give files a version in the name if you need instant updates.' },
    api: { name: 'public API responses', browser: 'check', shared: true, cdn: 60, swr: 30, nginx: 'location /api/', apache: '<If "%{REQUEST_URI} =~ m#^/api/#">', path: '/api/*',
      why: 'Clients check for fresh data every time; a CDN may hold a copy for a short time to absorb traffic. APIs usually set this in the application code rather than the web server, per endpoint.' },
    private: { name: 'private pages', browser: 'check', shared: false, nginx: 'location /account/', apache: '<If "%{REQUEST_URI} =~ m#^/account/#">', path: '/account/*',
      why: 'private stops CDNs and proxies from storing the page, so one visitor never gets another\u2019s. The browser may keep a copy but checks it first, so logging out or changing the cart shows straight away.' },
    nostore: { name: 'sensitive data', browser: 'nostore', nginx: 'location /account/', apache: '<If "%{REQUEST_URI} =~ m#^/account/#">', path: '/account/*',
      why: 'no-store means no cache, browser or shared, keeps a copy at all, so nothing is left on disk or shown again with the back button on a shared computer. Every visit hits the server.' }
  };

  function syncMode() { var m = (form.querySelector('[name=mode]:checked') || {}).value; K.$('#m-build').hidden = m === 'explain'; K.$('#m-explain').hidden = m !== 'explain'; }
  form.addEventListener('change', syncMode);
  var pr = K.params(); if (Object.keys(pr).length) K.$$('input[type="checkbox"]', form).forEach(function (c) { if (!(c.name in pr)) c.checked = false; });


  function build(v) {
    var p = P[v.type] || P.html, d = [], checks = [], cdnSep = p.shared && v.cdn !== 'same' && !p.immutable;
    var browser = v.age !== '' && v.age != null && p.browser !== 'nostore' ? +v.age : p.browser;
    var cdnAge = v.cdnage ? +v.cdnage : (p.cdn || (typeof browser === 'number' ? browser : 300));
    if (p.browser === 'nostore') d.push('no-store');
    else {
      if (!p.shared) d.push('private');
      if (browser === 'check') d.push.apply(d, cdnSep && v.cdn === 'smaxage' ? (v.swr ? ['max-age=0'] : ['max-age=0', 'must-revalidate']) : ['no-cache']);
      else d.push('max-age=' + browser);
      if (p.immutable && browser >= 86400) d.push('immutable');
      if (cdnSep && v.cdn === 'smaxage') d.push('s-maxage=' + cdnAge);
      if (v.swr && browser !== 'check' && !p.immutable) d.push('stale-while-revalidate=' + (p.swr || 60));
      else if (v.swr && cdnSep && v.cdn === 'smaxage') d.push('stale-while-revalidate=' + (p.swr || 60));
    }
    var H = [['Cache-Control', d.join(', ')]];
    if (cdnSep && v.cdn === 'header') H.push(['CDN-Cache-Control', 'max-age=' + cdnAge + (v.swr ? ', stale-while-revalidate=' + (p.swr || 60) : '')]);

    if (p.immutable && v.age && +v.age < 86400) checks.push({ status: 'warn', title: 'immutable needs a long max-age', detail: 'It was left out: immutable only makes sense with a long cache time.' });
    if (v.type === 'private' && v.age && +v.age > 0) checks.push({ status: 'warn', title: 'Private page reused for ' + K.fmtDuration(+v.age) + ' without checking', detail: 'After logging out, or on a shared computer, the old page can show again. "Always check" is safer for per-user pages.' });
    if (v.type === 'html' && typeof browser === 'number' && browser > 3600) checks.push({ status: 'warn', title: 'HTML cached for ' + K.fmtDuration(browser), detail: 'Returning visitors will not see changes for that long, and you cannot clear their browser cache.' });
    if (!p.shared && v.cdn !== 'same' || p.browser === 'nostore' && v.cdn !== 'same') checks.push({ status: 'info', title: 'No CDN caching for this content', detail: 'Per-user and sensitive responses must not be stored by a CDN, so the CDN setting is ignored.' });
    if (v.swr && !/stale-while/.test(H.map(function (h) { return h[1]; }).join())) checks.push({ status: 'info', title: 'stale-while-revalidate left out', detail: 'It only helps when a copy may be reused for a while: choose a browser cache time, or a separate CDN time.' });
    if (v.cdn === 'header') checks.push({ status: 'info', title: 'CDN-Cache-Control is not supported by every CDN', detail: 'Check your CDN\u2019s documentation. Where it is not supported, the CDN follows Cache-Control.' });

    var text, fmt = v.fmt || 'nginx';
    if (fmt === 'apache') text = '# needs mod_headers\n' + p.apache + '\n' + H.map(function (h) { return '    Header set ' + h[0] + ' "' + h[1] + '"'; }).join('\n') + '\n' + (/^<If/.test(p.apache) ? '</If>' : '</FilesMatch>');
    else if (fmt === 'headers') text = p.path + '\n' + H.map(function (h) { return '  ' + h[0] + ': ' + h[1]; }).join('\n');
    else text = p.nginx + ' {\n' + H.map(function (h) { return '    add_header ' + h[0] + ' "' + h[1] + '" always;'; }).join('\n') + (/^location ~/.test(p.nginx) ? '' : '\n    # ... your existing directives for this location') + '\n}';
    var note = fmt === 'nginx' ? 'Adjust the location to match your site. An add_header inside a location replaces all add_header lines inherited from the server block, so repeat your security headers here.' :
      fmt === 'apache' ? 'Works in the virtual host or .htaccess. Adjust the pattern to match your files.' : 'Adjust the path. Check how your host combines several rules that match the same path.';

    K.report(out, {
      status: checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok', badge: 'Generated',
      title: 'Cache-Control: ' + esc(d.join(', ')),
      summary: 'For ' + esc(p.name) + '. ' + summarise(parse(d.join(','))).join(' '),
      checks: checks,
      body: K.code(text, { label: 'Server configuration' }) + '<p class="note">' + esc(note) + '</p>',
      explain: '<p>' + esc(p.why) + '</p>' + (cdnSep ? '<p>The CDN keeps its copy for ' + K.fmtDuration(cdnAge) + '. After a deploy, purge the CDN cache if changes must show immediately.</p>' : ''),
      actions: ['Add the snippet, reload the server, and check with <code>curl -sI https://your-site/path</code> or paste the result into the <a href="/tools/header-analyzer/">HTTP Header Analyzer</a>.', 'Make sure the server also sends an ETag or Last-Modified, so revalidation returns a quick 304.'],
      docs: DOCS, focus: false, text: H.map(function (h) { return h[0] + ': ' + h[1]; }).join('\n')
    });
  }

  function parse(s) {
    var o = { list: [], map: {} };
    String(s || '').split(',').forEach(function (part) {
      var m = /^\s*([A-Za-z-]+)\s*(?:=\s*"?([^"]*)"?)?\s*$/.exec(part);
      if (!part.trim()) return;
      var d = m ? { name: m[1].toLowerCase(), value: m[2], raw: part.trim() } : { name: part.trim().toLowerCase(), bad: true, raw: part.trim() };
      if (o.map[d.name]) d.dup = true; else o.map[d.name] = d;
      o.list.push(d);
    });
    return o;
  }
  var num = function (o, n) { var d = o.map[n]; return d && /^\d+$/.test(d.value || '') ? +d.value : null; };
  function summarise(o) {
    var m = o.map, ma = num(o, 'max-age'), sm = num(o, 's-maxage'), s = [];
    if (m['no-store']) return ['Nothing is stored by browsers or CDNs.'];
    if (m['no-cache'] || ma === 0) s.push('Browsers may store it but check with the server before each use.');
    else if (ma != null) s.push('Browsers reuse it for ' + K.fmtDuration(ma) + ' without asking the server' + (m.immutable ? ', and won\u2019t re-check even on reload' : '') + '.');
    else s.push('No browser lifetime is set, so browsers guess one (heuristic caching).');
    if (m['private']) s.push('CDNs and proxies must not store it.');
    else if (m['no-cache'] && !sm) s.push('CDNs may store it but must check before each use.');
    else if (sm != null) s.push('CDNs reuse it for ' + K.fmtDuration(sm) + '.');
    else if (ma != null) s.push('CDNs may reuse it for ' + K.fmtDuration(ma) + ' too.');
    return s;
  }

  var DIR = {
    'max-age': ['Seconds a copy stays fresh in any cache, counted from when the response was generated.', 'num'],
    's-maxage': ['Freshness for shared caches (CDNs, proxies) only. Overrides max-age there; browsers ignore it.', 'num'],
    'no-cache': ['Caches may store the response but must check with the server (revalidate) before every use. It does not mean "don\u2019t cache".'],
    'no-store': ['No cache may keep a copy at all. Use for sensitive or per-request data.'],
    'private': ['Only the user\u2019s browser may store it, not CDNs or proxies. For per-user content.'],
    'public': ['Shared caches may store it even when it would normally be private, such as responses to requests with an Authorization header. Not needed otherwise.'],
    'must-revalidate': ['Once stale, a cache must not use it without checking with the server, even when the server is unreachable (it returns an error instead).'],
    'proxy-revalidate': ['Like must-revalidate, for shared caches only.'],
    'immutable': ['The response will never change while fresh, so browsers skip re-checking even when the user reloads.'],
    'stale-while-revalidate': ['After it goes stale, a cache may serve the old copy for this many seconds while it fetches a new one in the background.', 'num'],
    'stale-if-error': ['If the server fails (5xx or unreachable), a cache may serve a stale copy for this many seconds.', 'num'],
    'no-transform': ['Proxies must not change the body (for example recompress images).'],
    'must-understand': ['Store only if the cache understands the status code\u2019s caching rules. Used together with no-store.']
  };

  function explain(raw) {
    var s = String(raw || '').replace(/^\s*cache-control\s*:/i, '').trim();
    if (!s) { K.fieldError(form, 'Paste a Cache-Control value, for example: public, max-age=3600.', 'cc'); out.innerHTML = ''; return; }
    K.fieldError(form, '');
    var o = parse(s), m = o.map, checks = [], ma = num(o, 'max-age'), rows;
    rows = o.list.map(function (d) {
      var def = DIR[d.name], note = def ? def[0] : 'Not a standard Cache-Control directive. Check the spelling; caches ignore directives they don\u2019t know.';
      if (!def) checks.push({ status: 'warn', title: 'Unknown directive <code>' + esc(d.raw) + '</code>', detail: 'Caches ignore it. Typo? (common ones: max-age, no-cache, no-store, s-maxage)' });
      else if (def[1] === 'num' && !/^\d+$/.test(d.value || '')) checks.push({ status: 'fail', title: '<code>' + esc(d.raw) + '</code> needs a number of seconds', detail: 'For example ' + esc(d.name) + '=3600. Caches may ignore an invalid value or treat it as 0.' });
      else if (def[1] === 'num') note += ' Here: ' + K.fmtDuration(+d.value) + '.';
      if (d.dup) checks.push({ status: 'warn', title: '<code>' + esc(d.name) + '</code> appears more than once', detail: 'Caches may use either value. Keep one.' });
      return [{ cls: 'mono', html: esc(d.raw) }, note];
    });
    if (m['no-store'] && (m['no-cache'] || ma != null || m['s-maxage'] || m['must-revalidate'])) checks.push({ status: 'warn', title: 'no-store overrides everything else here', detail: 'Nothing is stored, so the other directives have no effect. If you meant "check before use", remove no-store and keep no-cache.' });
    else if (m['no-cache']) {
      checks.push({ status: 'info', title: 'no-cache still lets caches store the response', detail: 'It forces a check before every use. If the data must never be stored (personal or sensitive), use no-store instead.' });
      if (ma > 0) checks.push({ status: 'warn', title: 'max-age has no practical effect with no-cache', detail: 'no-cache requires a check before each use anyway.' });
    }
    if (m['private'] && m['public']) checks.push({ status: 'fail', title: 'Both public and private', detail: 'They contradict each other. Caches treat this unpredictably; pick one.' });
    if (m['private'] && m['s-maxage']) checks.push({ status: 'warn', title: 's-maxage with private', detail: 'private forbids shared caches from storing the response, so s-maxage does nothing.' });
    if (m['private'] && ma > 300 && !m['no-cache']) checks.push({ status: 'warn', title: 'Private content reused for ' + K.fmtDuration(ma) + ' without checking', detail: 'The browser will show this per-user response without asking the server, so changes or a log-out may not show for that long.' });
    if (m['immutable'] && (ma == null || ma < 86400)) checks.push({ status: 'warn', title: 'immutable without a long max-age', detail: 'immutable only stops re-checks while the copy is fresh. Pair it with a long max-age (e.g. 31536000) and only on versioned file names.' });
    if (m['immutable'] && m['no-cache']) checks.push({ status: 'fail', title: 'immutable with no-cache', detail: 'They contradict each other.' });
    if (ma === 0 && !m['must-revalidate'] && !m['no-cache'] && !m['no-store']) checks.push({ status: 'info', title: 'max-age=0 without must-revalidate', detail: 'Caches may still serve the stale copy in some cases (for example when the server is unreachable). Use no-cache if every use must be checked.' });
    if (ma > 31536000) checks.push({ status: 'info', title: 'max-age is over a year', detail: 'Longer values give no real benefit.' });
    if (m['public'] && !m['max-age'] && !m['s-maxage'] && !m['no-cache']) checks.push({ status: 'info', title: 'public without a lifetime', detail: 'Caches will guess how long to keep it. Add max-age.' });
    if (!checks.length) checks.push({ status: 'ok', title: 'No problems found in this value' });

    var status = checks.some(function (c) { return c.status === 'fail'; }) ? 'fail' : checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok';
    K.report(out, {
      status: status, title: 'Cache-Control: ' + esc(s), summary: summarise(o).join(' '), checks: checks,
      body: '<h3>Directive by directive</h3>' + K.table(['Directive', 'Meaning'], rows, { label: 'Directives' }),
      explain: '<p>A response is fresh while its age is under max-age (or s-maxage for CDNs); a fresh copy is used without contacting the server. Once stale, the cache revalidates: it asks the server whether its copy is still current (If-None-Match with the ETag, or If-Modified-Since), and gets a short 304 if so. Remember the CDN may have its own rules that override these headers.</p>',
      actions: status === 'ok' ? ['Confirm the header is actually sent: <code>curl -sI https://your-site/path</code>.', 'Use the builder (above) to compare with the recommended value for this kind of content.'] : ['Fix the items above, then check the live header with <code>curl -sI https://your-site/path</code>.', 'Switch to "Build a header" for a recommended value for this kind of content.'],
      docs: DOCS, focus: false
    });
  }

  K.bindForm(form, function (v) {
    syncMode();
    if (v.mode === 'explain') return explain(v.cc);
    K.fieldError(form, '');
    build(v);
  }, { live: true, runOnLoad: true });
})();
