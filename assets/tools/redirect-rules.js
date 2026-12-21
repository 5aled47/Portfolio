/* Redirect Rule Generator: page lists or domain moves -> Nginx, Apache and _redirects rules, with chain/loop checks. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'nginx: ngx_http_rewrite_module', u: 'https://nginx.org/en/docs/http/ngx_http_rewrite_module.html' },
    { t: 'Apache: mod_alias', u: 'https://httpd.apache.org/docs/2.4/mod/mod_alias.html' },
    { t: 'Apache: mod_rewrite', u: 'https://httpd.apache.org/docs/2.4/mod/mod_rewrite.html' },
    { t: 'Netlify: Redirects and rewrites', u: 'https://docs.netlify.com/routing/redirects/' }
  ];
  function toggle() {
    var mode = (K.$('input[name="mode"]:checked', form) || {}).value || 'list';
    K.$$('[data-mode]', form).forEach(function (el) {
      var on = el.getAttribute('data-mode') === mode;
      el.hidden = !on; K.$$('input,select,textarea', el).forEach(function (i) { i.disabled = !on; });
    });
  }
  K.fillForm(form, K.params()); toggle();
  form.addEventListener('change', toggle);

  var reEsc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var ngq = function (s) { return /[\s;{}"'#]/.test(s) ? '"' + s.replace(/(["\\])/g, '\\$1') + '"' : s; };
  var apq = function (s) { return /\s/.test(s) ? '"' + s + '"' : s; };
  function dec(p) { try { return decodeURIComponent(p); } catch (e) { return p; } }

  /* one "old new [code]" line -> entry or error */
  function parseLine(line, n) {
    var t = line.split(/\s+/), e = { n: n, line: line };
    if (t.length === 3 && /^(301|302|307|308)$/.test(t[2])) e.code = t.pop();
    if (t.length !== 2) return { error: 'Line ' + n + ': expected an old and a new address separated by a space' + (t.length > 2 ? ' (encode spaces inside a URL as %20)' : '') + '.' };
    var o = t[0], dest = t[1];
    if (/^https?:\/\//i.test(o)) { try { var u = new URL(o); e.host = u.hostname; e.path = u.pathname; e.query = u.search.slice(1); } catch (x) { return { error: 'Line ' + n + ': "' + o + '" is not a valid URL.' }; } }
    else if (o.charAt(0) === '/') { var qi = o.indexOf('?'); e.path = qi < 0 ? o : o.slice(0, qi); e.query = qi < 0 ? '' : o.slice(qi + 1); }
    else return { error: 'Line ' + n + ': the old address "' + o + '" should start with / or http(s)://.' };
    if (/^https?:\/\//i.test(dest)) { try { var d = new URL(dest); e.toHost = d.hostname; e.toPath = d.pathname + d.search; } catch (x) { return { error: 'Line ' + n + ': "' + dest + '" is not a valid URL.' }; } }
    else if (dest.charAt(0) === '/') e.toPath = dest;
    else return { error: 'Line ' + n + ': the new address "' + dest + '" should start with / or http(s)://.' };
    if (o.indexOf('#') > -1) return { error: 'Line ' + n + ': the part after # is never sent to the server, so it cannot be redirected.' };
    e.to = dest; e.key = e.path + (e.query ? '?' + e.query : '');
    return e;
  }

  function listRules(v) {
    var lines = v.lines.split(/\r?\n/), list = [], errs = [];
    lines.forEach(function (l, i) { l = l.trim(); if (!l || l.charAt(0) === '#') return; var e = parseLine(l, i + 1); if (e.error) errs.push(e.error); else list.push(e); });
    if (errs.length) return { error: errs.slice(0, 3).join(' ') + (errs.length > 3 ? ' (and ' + (errs.length - 3) + ' more)' : '') };
    if (!list.length) return { need: 'Enter at least one line, for example: <code>/old-page /new-page</code>' };
    if (list.length > 2000) return { error: 'That is more than 2,000 lines. Split the list, or use an Nginx map for very large sets.' };
    var checks = [], byKey = {}, hosts = {}, st = 'ok';
    var add = function (s, t, d) { checks.push({ status: s, title: t, detail: d }); if (s === 'fail' || (s === 'warn' && st === 'ok')) st = s; };
    list.forEach(function (e) {
      if (e.host) hosts[e.host] = 1;
      var prev = byKey[e.key];
      if (prev) { if (prev.to !== e.to) add('fail', 'Conflicting rules for ' + K.esc(e.key), 'Lines ' + prev.n + ' and ' + e.n + ' send it to different places; only the first would ever apply.'); else add('warn', 'Duplicate line for ' + K.esc(e.key), 'Lines ' + prev.n + ' and ' + e.n + ' are the same.'); e.dup = true; }
      else byKey[e.key] = e;
    });
    /* where does an entry's target land in this list? (only same-site targets) */
    var next = function (e) { if (e.toHost && !(e.host && e.host === e.toHost) && !hosts[e.toHost]) return null; return byKey[e.toPath] || null; };
    var loops = {}, chains = 0;
    list.forEach(function (e) {
      if (e.dup) return;
      var seen = [e.key], cur = e, nx;
      while ((nx = next(cur))) {
        if (seen.indexOf(nx.key) > -1) { var sig = seen.slice().sort().join('|'); if (!loops[sig]) { loops[sig] = 1; add('fail', 'Redirect loop: ' + K.esc(seen.concat(nx.key).join(' \u2192 ')), 'Browsers stop with "too many redirects". Remove or change one of these lines.'); } return; }
        seen.push(nx.key); cur = nx;
      }
      if (seen.length > 1) { chains++; if (chains <= 5) add('warn', 'Chain: ' + K.esc(seen.join(' \u2192 ') + ' \u2192 ' + cur.to), 'Point line ' + e.n + ' straight at ' + K.esc(cur.to) + ' so it takes one hop.'); }
    });
    if (chains > 5) add('warn', (chains - 5) + ' more chains', 'Fix the ones above and re-check.');
    if (Object.keys(hosts).length > 1) add('warn', 'Old URLs on more than one domain', 'These rules match the path only. Put each domain\u2019s lines in that domain\u2019s server block or .htaccess.');
    var q = list.filter(function (e) { return e.query && !e.dup; });
    if (q.length) add('info', q.length + ' old address' + (q.length > 1 ? 'es have' : ' has') + ' a query string', 'Location blocks and Redirect lines ignore query strings, so these use <code>$request_uri</code> (Nginx) and <code>RewriteCond %{QUERY_STRING}</code> (Apache) instead. The match is exact: parameters in a different order will not match.');
    if (list.some(function (e) { return /%/.test(e.path); })) add('info', 'Encoded characters in old paths', 'Nginx and Apache compare the decoded path, so the rules use the decoded form (for example a space instead of %20).');
    if (list.some(function (e) { return !e.toHost && e.toPath === e.path && !e.query; })) add('fail', 'A line redirects to itself', 'That is an instant loop.');

    var rows = list.filter(function (e) { return !e.dup; }), ng = [], ap = [], nf = [], code = function (e) { return e.code || v.code; };
    var needRewrite = rows.some(function (e) { return e.query || v.match === 'exact'; });
    if (needRewrite) ap.push('RewriteEngine On');
    rows.forEach(function (e) {
      var p = dec(e.path), c = code(e), keepArgs = e.to.indexOf('?') < 0;
      if (e.query) {
        ng.push('if ($request_uri = ' + ngq(e.path + '?' + e.query) + ') { return ' + c + ' ' + ngq(e.to) + '; }');
        ap.push('RewriteCond %{QUERY_STRING} ^' + reEsc(e.query) + '$', 'RewriteRule ' + apq('^' + reEsc(p.slice(1)) + '$') + ' ' + apq(e.to) + ' [R=' + c + ',L,QSD]');
        nf.push('# ' + e.key + ' -> ' + e.to + '  (not converted: query-string matching works differently on each host)');
        return;
      }
      if (v.match === 'prefix' && p !== '/') {
        var base = p.replace(/\/$/, '');
        ng.push('rewrite ' + ngq('^' + reEsc(base) + '(/.*)?$') + ' ' + ngq(e.to.replace(/\/$/, '') + '$1') + ' ' + (c === '301' ? 'permanent' : 'redirect') + ';');
        ap.push('Redirect ' + c + ' ' + apq(base) + ' ' + apq(e.to.replace(/\/$/, '')));
        nf.push(base + ' ' + e.to + ' ' + c, base + '/* ' + e.to.replace(/\/$/, '') + '/:splat ' + c);
      } else {
        ng.push('location = ' + ngq(p) + ' { return ' + c + ' ' + ngq(e.to + (keepArgs ? '$is_args$args' : '')) + '; }');
        ap.push('RewriteRule ' + apq('^' + reEsc(p.slice(1)) + '$') + ' ' + apq(e.to) + ' [R=' + c + ',L]');
        nf.push(e.path + ' ' + e.to + ' ' + c);
      }
    });
    if (v.match === 'prefix' && rows.some(function (e) { return e.toPath && e.toPath.indexOf(e.path.replace(/\/$/, '') + '/') === 0 && !e.toHost; })) add('fail', 'A prefix rule points inside itself', 'With "everything under it", /a to /a/b redirects /a/b again, forever. Use exact matching for that line.');
    return { checks: checks, st: st, count: rows.length, ng: ng.join('\n'), ap: ap.join('\n'), nf: nf.join('\n') };
  }

  function domainRules(v) {
    if (!v.from.trim() || !v.to.trim()) return { need: 'Enter the old and the new domain.', field: v.from.trim() ? 'to' : 'from' };
    var a = K.normalizeHost(v.from), b = K.normalizeHost(v.to);
    if (a.error) return { error: 'Old domain: ' + a.error, field: 'from' };
    if (b.error) return { error: 'New domain: ' + b.error, field: 'to' };
    var oldBase = a.host.replace(/^www\./, ''), nu = b.host, c = v.code;
    if (oldBase === nu.replace(/^www\./, '')) return { error: 'The old and new domains are the same site. For www or HTTPS redirects on one domain, use the WordPress .htaccess Generator or your server\u2019s canonical-host rule.', field: 'to' };
    var target = v.scheme + '://' + nu, keep = v.paths === 'keep';
    var ret = 'return ' + c + ' ' + target + (keep ? '$request_uri' : '/') + ';';
    var ng = ['server {', '    listen 80;', '    listen [::]:80;', '    server_name ' + oldBase + ' www.' + oldBase + ';', '    ' + ret, '}', '',
      'server {', '    listen 443 ssl;', '    listen [::]:443 ssl;', '    server_name ' + oldBase + ' www.' + oldBase + ';',
      '    # the old domain still needs a valid certificate, or HTTPS visitors see an error before the redirect',
      '    ssl_certificate     /etc/letsencrypt/live/' + oldBase + '/fullchain.pem;', '    ssl_certificate_key /etc/letsencrypt/live/' + oldBase + '/privkey.pem;', '    ' + ret, '}'].join('\n');
    var ap = ['RewriteEngine On', 'RewriteCond %{HTTP_HOST} ^(www\\.)?' + reEsc(oldBase) + '$ [NC]', keep ? 'RewriteRule ^(.*)$ ' + target + '/$1 [R=' + c + ',L]' : 'RewriteRule ^ ' + target + '/ [R=' + c + ',L,QSD]'].join('\n');
    var nf = ['http', 'https'].map(function (s) { return [oldBase, 'www.' + oldBase].map(function (h) { return s + '://' + h + '/* ' + target + (keep ? '/:splat' : '/') + ' ' + c + '!'; }).join('\n'); }).join('\n');
    var checks = [
      { status: 'ok', title: K.esc(oldBase) + ' and www.' + K.esc(oldBase) + ' \u2192 ' + K.esc(target) + (keep ? '/(same path)' : '/'), detail: keep ? 'Paths and query strings are kept, so old links land on the same page.' : 'Every old address goes to the home page. Search engines may treat that as a "soft 404" for pages that had their own content.' },
      { status: 'info', title: 'The old domain must keep working', detail: 'Its DNS has to point to this server, it needs a valid HTTPS certificate, and the registration must be renewed for as long as the redirect matters (usually at least a year).' }
    ];
    if (c === '302') checks.push({ status: 'warn', title: '302 for a domain move', detail: 'Search engines keep the old domain indexed while the redirect is temporary. Switch to 301 once the move is final.' });
    return { checks: checks, st: c === '302' ? 'warn' : 'ok', count: 1, ng: ng, ap: ap, nf: nf, domain: true, target: target };
  }

  /* errors move focus only after an explicit submit, never while typing or on page load */
  var submitting = false;
  form.addEventListener('submit', function () { submitting = true; setTimeout(function () { submitting = false; }, 0); });
  function fe(msg, name) {
    K.fieldError(form, msg, submitting ? name : null);
    var f = name && !submitting && form.querySelector('[name="' + name + '"]'); if (f) f.setAttribute('aria-invalid', 'true');
    return false;
  }
  /* a required field is still empty: on a live run just say what is needed, without an error */
  function need(msg, name) {
    if (submitting) return fe(msg, name);
    K.fieldError(form, ''); out.innerHTML = '<p class="note">' + msg + '</p>'; return false;
  }

  K.bindForm(form, function (v) {
    var r = v.mode === 'domain' ? domainRules(v) : listRules(v);
    if (r.need) return need(r.need, r.field || 'lines');
    if (r.error) { fe(r.error, r.field || 'lines'); out.innerHTML = ''; return; }
    K.fieldError(form, '');
    var actions = r.domain ? [
      'Test with <code>curl -sI http://' + K.esc(K.normalizeHost(v.from).host) + '/some-page</code>: expect ' + v.code + ' and a Location header on the new domain, in one hop.',
      'In Google Search Console, use the Change of Address tool on the old domain\u2019s property.',
      'Update links you control (social profiles, email signatures, ads) to the new domain rather than relying on the redirect.'
    ] : [
      'Test a few lines with <code>curl -sI https://your-site/old-page</code>: expect ' + v.code + ' and the new address in the Location header.',
      'Fix any chains and loops listed above before going live.',
      'Keep the rules for at least a year; old links and bookmarks keep arriving long after a move.'
    ];
    K.report(out, {
      status: r.st, focus: false,
      title: r.domain ? 'Domain move rules' : r.count + ' redirect' + (r.count === 1 ? '' : 's'),
      summary: r.st === 'fail' ? 'Rules generated, but fix the problems below before using them.' : r.st === 'warn' ? 'Rules generated, with points to check.' : 'Rules generated for all three server types.',
      checks: r.checks,
      body: '<h3>Nginx</h3>' + (r.domain ? '<p>Separate server blocks for the old domain (the new domain keeps its own).</p>' : '<p>Inside the site\u2019s <code>server { }</code> block.</p>') + K.code(r.ng, { label: 'Nginx rules' }) +
        '<h3>Apache or LiteSpeed (.htaccess)</h3><p>' + (r.domain ? 'In the old domain\u2019s document root, or above the WordPress block if both domains share one.' : 'At the top of .htaccess, above the WordPress block.') + '</p>' + K.code(r.ap, { label: 'Apache rules' }) +
        '<h3>_redirects file</h3>' + (r.domain ? '<p>Only works if the old domain is attached to the same site on the static host. The <code>!</code> forces the redirect even when a file exists at that path.</p>' : '<p>Netlify-style format. Static hosts apply these only when no real file exists at the old path.</p>') + K.code(r.nf, { label: '_redirects rules' }),
      explain: r.domain ? '<p><code>$request_uri</code> (Nginx) is the original path with its query string, and the Apache rule passes the query string on automatically, so <code>old/page?x=1</code> lands on <code>new/page?x=1</code>.</p>' :
        '<p>Nginx: <code>location =</code> matches one exact path; <code>$is_args$args</code> keeps any query string the visitor had.' + (v.match === 'prefix' ? ' <code>rewrite \u2026 permanent</code> (301) or <code>redirect</code> (302) handles a path and everything under it.' : '') + '</p>' +
        '<p>Apache: ' + (v.match === 'prefix' ? '<code>Redirect</code> matches the path and everything below it, carrying the rest over: <code>/old/x</code> goes to <code>/new/x</code>. ' : '') + '<code>RewriteRule</code> patterns in .htaccess have no leading slash and match the exact path; the query string is passed on unless the rule says otherwise. Exact rules do not match a trailing-slash variant (<code>/old/</code>); add a line for it if both forms were in use.</p>',
      actions: actions, docs: DOCS
    });
  }, { live: true, wait: 400 });
})();
