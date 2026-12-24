/* SSL / TLS Checker: a live check of the certificate and TLS setup a site serves, run by the free
   SSLtest API (api.ssltest.com, CORS-enabled, no key). A new scan answers 202 and is polled until the
   report (200) arrives; reports are cached by SSLtest for 24 hours. Nothing is stored by this site.
   Only the report's own fields are shown: no grade or verdict is invented when a field is missing. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var API = 'https://api.ssltest.com/v1/check?host=';
  var MAX_WAIT = 8 * 60 * 1000, DAY = 86400000;
  var run = 0;                        /* a new check cancels the polling of the previous one */

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function plural(n, w) { return n + ' ' + (n === 1 ? w : /(s|ss)$/.test(w) ? w + 'es' : w + 's'); }
  function fmt(d) { return d ? K.fmtDate(new Date(d)) : 'unknown'; }
  function list(a, max) {
    a = (a || []).filter(Boolean); max = max || 6;
    if (!a.length) return '';
    var shown = a.slice(0, max).map(esc).join(', ');
    return a.length > max ? shown + ' and ' + (a.length - max) + ' more' : shown;
  }

  /* "https://Example.com:8443/path" -> { host: "example.com", port: 8443, target: "example.com:8443" } */
  function parseTarget(input) {
    var s = String(input || '').trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@/]*@/, '').split(/[/?#]/)[0];
    var port = 443, m = /^([^:\[\]]+):(\d{1,5})$/.exec(s);
    if (m) { port = Number(m[2]); s = m[1]; if (port < 1 || port > 65535) return { error: 'The port must be between 1 and 65535.' }; }
    var n = K.normalizeHost(s);
    if (n.error) return n;
    return { host: n.host, port: port, target: n.host + (port === 443 ? '' : ':' + port) };
  }

  function getOnce(target) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 25000);
    return fetch(API + encodeURIComponent(target), { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) { /* not JSON */ }
        return { status: r.status, retry: Number(r.headers.get('Retry-After')) || 0, json: j };
      });
    }, function (e) {
      throw new Error(e.name === 'AbortError' ? 'The SSL test service did not answer in time' : 'The SSL test service could not be reached');
    }).finally(function () { clearTimeout(timer); });
  }

  /* poll until a terminal answer: a report, a failed scan, or an error */
  function check(target, me, onWait) {
    var start = Date.now(), retried = false;
    function step() {
      if (me !== run) return Promise.reject(new Error('cancelled'));
      return getOnce(target).then(function (r) {
        if (me !== run) throw new Error('cancelled');
        var j = r.json || {};
        if (r.status === 200 && r.json) return j;
        if (r.status === 202) {
          if (Date.now() - start > MAX_WAIT) throw new Error('The scan is taking longer than eight minutes. Try again later: the finished result will be ready then');
          onWait(j, Math.round((Date.now() - start) / 1000));
          var eta = Number(j.eta_seconds) || 15;
          return sleep(Math.max(4000, Math.min(10000, eta * 1000 / 3))).then(step);
        }
        if (r.status === 403) throw new Error('The owner of this host has opted out of SSLtest scans, so it cannot be checked here');
        if (r.status === 422) throw new Error('SSLtest did not accept this host name');
        if ((r.status === 429 || r.status === 503) && !retried && r.retry && r.retry <= 30) {
          retried = true; onWait({ waiting: r.retry }, Math.round((Date.now() - start) / 1000));
          return sleep(r.retry * 1000).then(step);
        }
        if (r.status === 429) throw new Error('Too many checks from your connection right now. Wait ' + (r.retry ? K.fmtDuration(r.retry) : 'a few minutes') + ' and try again');
        if (r.status === 503) throw new Error('SSLtest could not start the scan just now. Try again in a minute');
        throw new Error('The SSL test service answered with an error (HTTP ' + r.status + ')');
      });
    }
    return step();
  }

  K.bindForm(form, function (v) {
    var t = parseTarget(v.host);
    if (t.error) { K.fieldError(form, t.error, 'host'); return; }
    K.fieldError(form, '');
    var me = ++run;
    K.busy(out, 'Connecting to ' + t.target + ' and checking its certificate\u2026');
    return check(t.target, me, function (j, secs) {
      var bits = ['Scanning ' + t.target + ': this usually takes under a minute, sometimes a few'];
      if (j.waiting) bits.push('waiting ' + j.waiting + ' s for a free slot');
      else if (j.queue_position) bits.push('position ' + j.queue_position + ' in the queue');
      if (secs) bits.push(secs + ' s so far');
      var p = K.$('.busy', out); if (p) p.textContent = bits.join(' \u00b7 ') + '\u2026';
    }).then(function (rep) { render(t, rep); }, function (e) {
      if (e.message === 'cancelled') return;
      K.error(out, esc(e.message) + '.');
    });
  });

  /* ---------------- interpretation ---------------- */
  var SELF = { 18: 1, 19: 1 }, UNKNOWN_CA = { 2: 1, 20: 1 };

  function diagnose(t, rep) {
    var r = rep.primary_result || {}, certs = r.certificates || [], leaf = certs[0] || {}, checks = [], now = Date.now();
    var vr = (r.connection && r.connection.verify_result) || {}, ex = vr.explanation || {};
    var trust = r.platform_trust || {}, tv = r.tls_versions || {}, vers = tv.versions || {};
    var sim = r.client_simulation || {}, rev = r.revocation || {};
    var days = typeof rep.days_until_expiry === 'number' ? rep.days_until_expiry : r.days_until_expiry;
    var notBefore = leaf.not_before ? new Date(leaf.not_before) : null;

    /* 1. served */
    checks.push({ key: 'served', status: 'ok', title: 'A certificate is installed and served',
      detail: 'The server at ' + esc(rep.primary_ip || t.host) + ' completed a TLS handshake on port ' + t.port + ' and presented a certificate for ' + esc((leaf.subject && leaf.subject.common_name) || 'this host') + '.' });

    /* 2. hostname */
    if (r.hostname_match === false) checks.push({ key: 'host', status: 'fail', sev: 3, short: 'Hostname mismatch', title: 'The certificate does not cover ' + esc(t.host),
      detail: 'It covers: ' + (list(leaf.san, 8) || esc((leaf.subject && leaf.subject.common_name) || 'no names')) + '. Browsers show a "not private" warning. Likely causes: the certificate was issued without this name (often www versus the bare domain), the server or CDN serves another site\u2019s certificate (virtual host or SNI setup), or the DNS points to the wrong server. Fix: issue a certificate that lists ' + esc(t.host) + ', or point the name at the server that has one.' });
    else if (r.hostname_match === true) checks.push({ key: 'host', status: 'ok', title: 'The certificate covers ' + esc(t.host), detail: 'Names on the certificate: ' + list(leaf.san, 8) + '.' });

    /* 3. chain and trust */
    var platforms = Object.keys(trust).map(function (k) { return trust[k]; });
    var untrustedBy = platforms.filter(function (p) { return p && p.trusted === false && !p.unknown; }).map(function (p) { return p.name; });
    var expired = typeof days === 'number' && days < 0;
    if (ex.missing_intermediate) checks.push({ key: 'chain', status: 'fail', sev: 2, short: 'Intermediate certificate missing', impact: 'most browsers still connect, but apps, APIs, command-line tools and some devices fail.', title: 'The certificate chain is incomplete',
      detail: 'The server sends its own certificate without the intermediate that links it to a trusted root. Browsers usually recover by downloading it, but curl, apps, APIs, payment gateways and some phones fail with "unable to verify the first certificate". Likely cause: only the site certificate was installed, not the full chain (bundle). Fix: install the full-chain file your CA or host provides (for Let\u2019s Encrypt, fullchain.pem) and test again.' });
    else if (rev.revoked) checks.push({ key: 'chain', status: 'fail', sev: 3, short: 'Certificate revoked', title: 'The certificate has been revoked',
      detail: 'The CA has withdrawn it, usually after a key compromise or a reissue. Fix: install a newly issued certificate.' });
    else if (SELF[vr.code]) checks.push({ key: 'chain', status: 'fail', sev: 3, short: 'Self-signed certificate', title: 'The certificate is self-signed or from a private CA',
      detail: 'No browser trusts it. Likely causes: the server still uses the default or test certificate its software generated, or the real certificate was installed for a different site. Fix: install a certificate from a public CA (Let\u2019s Encrypt is free).' });
    else if (r.chain_valid === false && !expired) checks.push({ key: 'chain', status: 'fail', sev: 3, short: ex.short || 'Chain not trusted', title: 'The certificate chain is not trusted',
      detail: esc(ex.detail || vr.message || 'The chain does not lead to a trusted root.') + (UNKNOWN_CA[vr.code] ? ' Fix: install the full chain from a public CA.' : '') + (untrustedBy.length ? ' Not trusted by: ' + esc(untrustedBy.join(', ')) + '.' : '') });
    else if (r.chain_valid === true) {
      var trustedBy = platforms.filter(function (p) { return p && p.trusted; }).map(function (p) { return p.name; });
      checks.push({ key: 'chain', status: untrustedBy.length ? 'warn' : 'ok', sev: 1, short: 'Not trusted everywhere', title: untrustedBy.length ? 'The chain is trusted, but not by every platform' : 'The certificate chain is complete and trusted',
        detail: (trustedBy.length ? 'Trusted by ' + esc(trustedBy.join(', ')) + '.' : 'The chain validates against public roots.') + (untrustedBy.length ? ' Not trusted by ' + esc(untrustedBy.join(', ')) + ': visitors there see a warning.' : '') });
    }

    /* 4. validity dates */
    if (expired) checks.push({ key: 'dates', status: 'fail', sev: 3, short: 'Certificate expired', title: 'The certificate expired ' + plural(-days, 'day') + ' ago',
      detail: 'It was valid until ' + fmt(leaf.not_after) + '. Likely causes: automatic renewal failed (often a validation problem after a DNS or hosting change), or a renewed certificate exists but the server or CDN still serves the old one. Fix: renew it, then reload or redeploy so the new certificate is served, and test again.' });
    else if (notBefore && notBefore > now) checks.push({ key: 'dates', status: 'fail', sev: 3, short: 'Not valid yet', title: 'The certificate is not valid yet',
      detail: 'It starts on ' + fmt(leaf.not_before) + '. Check the server clock and the certificate that was installed.' });
    else if (typeof days === 'number') checks.push({ key: 'dates', status: days <= 14 ? 'fail' : days <= 30 ? 'warn' : 'ok', sev: days <= 14 ? 2 : 1, short: 'Expires in ' + plural(days, 'day'),
      title: days <= 30 ? 'The certificate expires in ' + plural(days, 'day') : 'The certificate is valid for ' + plural(days, 'more day'),
      detail: 'Valid from ' + fmt(leaf.not_before) + ' to ' + fmt(leaf.not_after) + '.' + (days <= 30 ? ' Automatic renewal normally happens about 30 days before expiry, so check that it is working.' : '') });

    /* 5. protocols and compatibility */
    var modern = vers['TLSv1.3'] || vers['TLSv1.2'];
    var legacy = ['SSLv3', 'TLSv1.0', 'TLSv1.1'].filter(function (k) { return vers[k]; }).map(function (k) { return k.replace('TLSv', 'TLS ').replace('SSLv', 'SSL '); });
    var mf = sim.modern_failures || [];
    if (tv.versions && !modern) checks.push({ key: 'tls', status: 'fail', sev: 3, short: 'No modern TLS', title: 'Current browsers cannot connect',
      detail: 'The server offers only ' + esc(legacy.join(', ') || 'outdated protocols') + '. Fix: enable TLS 1.2 and TLS 1.3 in the web server or load balancer.' });
    else if (mf.length) checks.push({ key: 'tls', status: 'fail', sev: 2, short: 'Modern clients fail', title: 'Some current clients cannot connect',
      detail: 'Failed: ' + list(mf, 8) + '. Likely causes: no cipher suite or key exchange in common, or a chain one platform rejects. Compare the server\u2019s TLS settings with a current recommended configuration.' });
    else if (tv.versions) checks.push({ key: 'tls', status: legacy.length ? 'warn' : 'ok', sev: 1, short: 'Old TLS versions on', title: legacy.length ? 'Modern TLS works, but old versions are still on' : 'Modern TLS only',
      detail: 'Offered: ' + esc(['TLSv1.3', 'TLSv1.2'].filter(function (k) { return vers[k]; }).map(function (k) { return k.replace('TLSv', 'TLS '); }).concat(legacy).join(', ')) + '.' + (legacy.length ? ' ' + esc(legacy.join(' and ')) + ' are deprecated (RFC 8996) and should be turned off.' : '') });

    /* extras */
    if (rep.consistent === false || rep.all_addresses_agree === false) {
      var n = Object.keys(rep.ips || {}).length;
      checks.push({ key: 'ips', status: 'warn', sev: 2, short: 'Addresses differ', title: 'Not every address serves the same certificate',
        detail: 'The name resolves to ' + plural(n, 'address') + ' and they do not agree' + ((rep.differences || []).length ? ': ' + list((rep.differences || []).map(function (d) { return typeof d === 'string' ? d : (d.ip ? d.ip + (d.reason ? ' (' + d.reason + ')' : '') : JSON.stringify(d)); }), 4) : '') + '. Visitors get different results depending on which server they reach. Likely causes: an outdated certificate on one server, CDN edge or load-balancer node, or DNS records still pointing at an old host. Fix: install the same certificate everywhere, or remove the stale records.' });
    } else if (rep.consistent === true && Object.keys(rep.ips || {}).length > 1) checks.push({ key: 'ips', status: 'ok', title: 'Every address serves the same certificate', detail: plural(Object.keys(rep.ips).length, 'address') + ' checked.' });

    var hr = r.http_redirect || {};
    if (t.port === 443 && hr.checked) {
      if (hr.listens === false) checks.push({ key: 'redirect', status: 'info', title: 'Port 80 is closed', detail: 'Visitors who type http:// get no answer instead of a redirect.' });
      else if (hr.redirects_to_https) checks.push({ key: 'redirect', status: 'ok', title: 'HTTP redirects to HTTPS', detail: 'http:// answers ' + esc(hr.status) + ' to ' + esc(hr.location || 'https://') + '.' });
      else checks.push({ key: 'redirect', status: 'warn', sev: 1, short: 'No HTTPS redirect', title: 'HTTP does not redirect to HTTPS', detail: 'http:// answers ' + esc(hr.status || 'without a redirect') + '. Fix: add a permanent (301) redirect to https://.' });
    }
    var hs = r.hsts || {};
    if (hs.checked && t.port === 443) checks.push(hs.enabled
      ? { key: 'hsts', status: 'ok', title: 'HSTS is on', detail: 'max-age ' + esc(hs.max_age) + ' s (' + Math.round((hs.max_age || 0) / 86400) + ' days)' + (hs.include_subdomains ? ', includeSubDomains' : '') + (hs.preload ? ', preload' : '') + '.' }
      : { key: 'hsts', status: 'warn', sev: 1, short: 'No HSTS', title: 'HSTS is not set', detail: 'Without Strict-Transport-Security, a first visit over http:// can be intercepted before the redirect. Add the header once HTTPS works everywhere.' });

    if (rev.status === 'good' && !rev.revoked) checks.push({ key: 'rev', status: 'ok', title: 'Not revoked', detail: 'The CA\u2019s revocation list does not list this certificate.' });

    var vc = (r.vulnerabilities && r.vulnerabilities.checks) || {}, vk = Object.keys(vc);
    /* vulnerable: critical/high = problem, lower = warning. "potential" means an outside scan cannot tell
       whether the stack is patched: a warning only when it would matter (medium or worse), else a note. */
    var SEVN = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
    var vuln = vk.filter(function (k) { return vc[k].vulnerable; });
    var hard = vuln.filter(function (k) { return (SEVN[vc[k].severity] || 0) >= 3; }), soft = vuln.filter(function (k) { return (SEVN[vc[k].severity] || 0) < 3; });
    var maybe = vk.filter(function (k) { return !vc[k].vulnerable && vc[k].potential; });
    var maybeHi = maybe.filter(function (k) { return (SEVN[vc[k].severity] || 0) >= 2; }), maybeLo = maybe.filter(function (k) { return (SEVN[vc[k].severity] || 0) < 2; });
    var vline = function (k) { return '<b>' + esc(vc[k].title || k) + '</b>: ' + esc(vc[k].reason || vc[k].explain || ''); };
    if (hard.length) checks.push({ key: 'vuln', status: 'fail', sev: 2, short: 'Known TLS weakness', title: 'Known TLS weaknesses found', detail: hard.concat(soft).map(vline).join(' ') + ' Fix: update the TLS library and server, and turn off the affected protocol or cipher.' });
    else if (soft.length || maybeHi.length) checks.push({ key: 'vuln', status: 'warn', sev: 1, short: 'Minor TLS weakness', title: 'Minor TLS weaknesses', detail: soft.concat(maybeHi).map(vline).join(' ') });
    else if (vk.length) checks.push({ key: 'vuln', status: 'ok', title: 'No known TLS vulnerability found', detail: plural(vk.length, 'check') + ', including Heartbleed and ROBOT.' + (maybeLo.length ? ' Not confirmable from outside, and harmless on an up-to-date server: ' + maybeLo.map(function (k) { return esc(vc[k].title || k); }).join(', ') + '.' : '') });

    if (r.alt_chains && r.alt_chains.problem) checks.push({ key: 'alt', status: 'warn', sev: 1, short: 'Other certificate has problems', title: 'The server\u2019s other certificate has problems', detail: 'The server also holds a second certificate (for example RSA next to ECDSA) that some clients receive, and that one does not validate. Fix it or remove it.' });
    return checks;
  }

  /* ---------------- rendering ---------------- */
  function role(c, i, all) {
    if (i === 0) return 'Website certificate';
    var self = c.subject && c.issuer && c.subject.common_name === c.issuer.common_name && c.subject.organization === c.issuer.organization;
    return self || c.is_public_root ? 'Root CA' : 'Intermediate CA';
  }
  function cn(x) { return (x && (x.common_name || x.organization)) || 'unknown'; }

  function chainHtml(r) {
    var certs = r.certificates || [], vr = (r.connection && r.connection.verify_result) || {}, missing = vr.explanation && vr.explanation.missing_intermediate, now = Date.now();
    var items = certs.map(function (c, i) {
      var exp = c.not_after && new Date(c.not_after) < now;
      return '<li class="ssl-chain__c' + (exp ? ' is-bad' : '') + '"><p class="ssl-chain__r">' + role(c, i, certs) + '</p><p class="ssl-chain__n">' + esc(cn(c.subject)) + '</p>'
        + '<p class="ssl-chain__m">Issued by ' + esc(cn(c.issuer)) + (c.issuer && c.issuer.organization && c.issuer.organization !== cn(c.issuer) ? ' (' + esc(c.issuer.organization) + ')' : '') + ' \u00b7 ' + (exp ? '<b>expired ' : 'valid until ') + esc(fmt(c.not_after)) + (exp ? '</b>' : '')
        + (c.public_key ? ' \u00b7 ' + esc((c.public_key.algorithm || '').replace('id-ecPublicKey', 'ECDSA').replace('rsaEncryption', 'RSA') + ' ' + (c.public_key.size || '')) : '') + '</p></li>';
    });
    if (missing && certs[0]) items.splice(1, 0, '<li class="ssl-chain__c is-missing"><p class="ssl-chain__r">Intermediate CA, not sent</p><p class="ssl-chain__n">' + esc(cn(certs[0].issuer)) + '</p><p class="ssl-chain__m">The server should send this certificate after its own.</p></li>');
    var last = certs[certs.length - 1];
    if (last && r.chain_valid && role(last, certs.length - 1) !== 'Root CA') items.push('<li class="ssl-chain__c is-store"><p class="ssl-chain__r">Root CA, from the client\u2019s trust store</p><p class="ssl-chain__n">' + esc(cn(last.issuer)) + '</p></li>');
    return '<h3>Certificate chain</h3><ol class="ssl-chain">' + items.join('') + '</ol>';
  }

  function facts(t, rep) {
    var r = rep.primary_result || {}, leaf = (r.certificates || [])[0] || {}, g = r.grade || {}, c = r.connection || {};
    var days = typeof rep.days_until_expiry === 'number' ? rep.days_until_expiry : r.days_until_expiry;
    function box(l, v, n) { return '<div class="ssl-fact"><p class="ssl-fact__l">' + l + '</p><p class="ssl-fact__v">' + v + '</p>' + (n ? '<p class="ssl-fact__n">' + n + '</p>' : '') + '</div>'; }
    var gcls = !g.grade ? '' : /^A/.test(g.grade) ? 'ok' : /^B/.test(g.grade) ? 'warn' : 'fail';
    return '<div class="ssl-facts">'
      + box('SSLtest grade', g.grade ? '<b class="ssl-grade ssl-grade--' + gcls + '">' + esc(g.grade) + '</b>' : '<b>\u2013</b>', g.grade ? (g.cap_reason ? 'Capped: ' + esc(g.cap_reason) : 'Score ' + esc(g.score) + '/100') : esc(rep.reason || 'Not graded'))
      + box('Certificate expires', typeof days === 'number' ? '<b>' + (days < 0 ? 'Expired' : esc(days) + ' days') + '</b>' : '<b>\u2013</b>', esc(fmt(leaf.not_after)))
      + box('Issued by', '<b>' + esc((leaf.issuer && leaf.issuer.organization) || cn(leaf.issuer)) + '</b>', esc(cn(leaf.issuer)) + (leaf.validation_type ? ' \u00b7 ' + esc(leaf.validation_type) : ''))
      + box('Connection', '<b>' + esc((c.protocol || '\u2013').replace(/^TLSv1$/, 'TLS 1.0').replace('TLSv', 'TLS ')) + '</b>', esc(c.cipher || '') + (c.post_quantum ? ' \u00b7 post-quantum key exchange' : ''))
      + '</div>';
  }

  function details(t, rep) {
    var r = rep.primary_result || {}, leaf = (r.certificates || [])[0] || {}, h = '';
    var vers = (r.tls_versions && r.tls_versions.versions) || {};
    if (leaf.san && leaf.san.length) h += '<h3>Names on the certificate</h3><p class="ssl-names">' + leaf.san.slice(0, 60).map(function (n) { return '<code>' + esc(n) + '</code>'; }).join(' ') + (leaf.san.length > 60 ? ' and ' + (leaf.san.length - 60) + ' more' : '') + '</p>';
    if (r.tls_versions) h += '<h3>Protocols</h3>' + K.table(['Protocol', 'Offered', 'Should be'], [['TLS 1.3', 'TLSv1.3', 1], ['TLS 1.2', 'TLSv1.2', 1], ['TLS 1.1', 'TLSv1.1', 0], ['TLS 1.0', 'TLSv1.0', 0], ['SSL 3', 'SSLv3', 0]].map(function (p) {
      var on = !!vers[p[1]], good = on === !!p[2];
      return [p[0], (good ? '' : '<b>') + (on ? 'Yes' : 'No') + (good ? '' : '</b>'), p[2] ? 'On' : 'Off'];
    }));
    var sim = r.client_simulation;
    if (sim && sim.profile_count) {
      var failedOld = (sim.results || []).filter(function (x) { return !x.connected && !x.modern && !x.bot; }).map(function (x) { return x.name + ' ' + x.version; });
      h += '<h3>Client compatibility</h3><p>' + esc(sim.connected) + ' of ' + esc(sim.profile_count) + ' simulated browsers, apps and crawlers connected.'
        + ((sim.modern_failures || []).length ? ' <b>Current clients that failed:</b> ' + list(sim.modern_failures, 10) + '.' : ' Every current browser connected.')
        + (failedOld.length ? ' Older clients that failed (expected with a modern setup): ' + list(failedOld, 6) + '.' : '') + '</p>';
    }
    var ips = rep.ips || {}, keys = Object.keys(ips);
    if (keys.length) {
      var fp = (leaf.fingerprint_sha256 || '').toUpperCase();
      h += '<h3>Addresses tested</h3>' + K.table(['Address', 'Grade', 'Certificate'], keys.map(function (k) {
        var x = ips[k] || {}, sr = x.ssl_result || {}, c0 = (sr.certificates || [])[0] || {}, same = c0.fingerprint_sha256 && c0.fingerprint_sha256.toUpperCase() === fp;
        return ['<code>' + esc(x.ip || k) + '</code>' + (x.ip === rep.primary_ip ? ' (primary)' : ''), esc((x.grade && x.grade.grade) || '\u2013'),
          sr.success === false ? 'No handshake' + (sr.error ? ': ' + esc(sr.error) : '') : c0.fingerprint_sha256 ? (same ? 'Same certificate' : '<b>Different certificate</b> (' + esc(cn(c0.subject)) + ', until ' + esc(fmt(c0.not_after)) + ')') : '\u2013'];
      }));
    }
    return h;
  }

  function render(t, rep) {
    var when = rep.scanned_at ? new Date(rep.scanned_at * 1000) : null;
    var stamp = when ? 'Tested ' + K.fmtDate(when, true) + (rep.cached ? ' (a result from the last 24 hours)' : '') : '';
    var credit = 'Live test by <a href="https://ssltest.com/" target="_blank" rel="noopener">SSLtest<span class="sr-only"> (opens in a new tab)</span></a>, from scanners in the EU. ';

    if (rep.status === 'failed' || rep.status === 'no_connection' || !rep.primary_result || rep.primary_result.success === false) {
      var err = rep.error || (rep.primary_result && rep.primary_result.error) || 'No TLS connection could be made';
      var dnsFail = /does not resolve/i.test(err);
      K.report(out, { status: 'fail', title: dnsFail ? esc(t.host) + ' does not resolve' : 'No certificate could be read from ' + esc(t.target),
        summary: esc(err) + '.',
        checks: [{ status: 'fail', title: dnsFail ? 'The name has no address' : 'No TLS handshake on port ' + t.port,
          detail: dnsFail ? 'Check the spelling, and that the domain has an A or AAAA record (the DNS lookup tool shows it).' : 'Likely causes: nothing listens on port ' + t.port + ', a firewall blocks it, or the server answers without TLS (for example plain HTTP on 443). Check that HTTPS is set up on the server or CDN for this name.' }],
        body: '<p class="ssl-credit">' + credit + (rep.retry_after ? 'A new attempt is possible in ' + esc(K.fmtDuration(rep.retry_after)) + '.' : '') + '</p>' });
      return;
    }

    var checks = diagnose(t, rep);
    var bad = checks.filter(function (c) { return c.status === 'fail'; }).sort(function (a, b) { return (b.sev || 0) - (a.sev || 0); });
    var warn = checks.filter(function (c) { return c.status === 'warn'; });
    var core = checks.filter(function (c) { return /^(served|host|chain|dates)$/.test(c.key); });
    var certOk = core.every(function (c) { return c.status !== 'fail'; });
    var status = bad.length ? 'fail' : warn.length ? 'warn' : 'ok';
    var title = bad.length ? (bad.length === 1 ? bad[0].short : bad[0].short + ' and ' + plural(bad.length - 1, 'other problem'))
      : warn.length ? 'Certificate valid, with ' + plural(warn.length, 'warning') : 'Certificate valid and trusted';
    var summary = esc(t.target) + (bad.length && bad[0].impact ? ': ' + esc(bad[0].impact) : bad.length && certOk ? ': the certificate itself is valid, but the TLS setup has a problem.' : bad.length ? ': visitors are likely to see a security warning or fail to connect.' : warn.length ? ': browsers connect without a warning; ' + esc(warn.map(function (w) { return w.short.toLowerCase(); }).join(', ')) + '.' : ': browsers connect without a warning.');

    var list2 = checks.map(function (c) { return { status: c.status, title: c.title, detail: c.detail }; });
    var LBL = { ok: 'Pass', warn: 'Warning', fail: 'Problem', info: 'Info' };
    K.report(out, { status: status, title: esc(title), summary: summary,
      text: [title, K.strip(summary)].concat(list2.map(function (c) { return '[' + LBL[c.status] + '] ' + K.strip(c.title) + ' - ' + K.strip(c.detail || ''); }), ['', 'Report: ' + location.href]).join('\n'),
      body: facts(t, rep) + K.checks(list2) + chainHtml(rep.primary_result) + details(t, rep)
        + '<p class="ssl-credit">' + credit + esc(stamp) + '. A test from one place cannot promise that every network, proxy or old device will connect.</p>' });
  }
})();
