/* Certificate Search: lists certificates for a domain from crt.sh (Certificate Transparency), merged and summarised. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var MAX = 200, DAY = 86400000;
  var DOCS = [
    { t: 'MDN: Certificate Transparency', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Certificate_Transparency' },
    { t: 'RFC 9162: Certificate Transparency', u: 'https://www.rfc-editor.org/rfc/rfc9162' },
    { t: 'RFC 8659: CAA records', u: 'https://www.rfc-editor.org/rfc/rfc8659' }
  ];

  /* "C=US, O=\"DigiCert, Inc.\", CN=..." -> {C, O, CN} */
  function dn(s) {
    var o = {}, re = /(?:^|,\s*)([A-Za-z0-9.]+)=("(?:[^"]|"")*"|[^,]*)/g, m;
    while ((m = re.exec(s || ''))) o[m[1]] = m[2].replace(/^"|"$/g, '').replace(/""/g, '"');
    return o;
  }
  var utc = function (s) { return new Date(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z'); };

  function fetchCrt(q, valid) {
    var url = 'https://crt.sh/?q=' + encodeURIComponent(q) + '&output=json' + (valid ? '&exclude=expired' : '');
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 30000);
    return fetch(url, { signal: ctrl.signal }).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      return r.text();
    }).then(function (t) {
      try { return JSON.parse(t); } catch (e) { throw new Error('crt.sh sent back something other than results (it does this when overloaded)'); }
    }).catch(function (e) {
      if (e.name === 'AbortError') throw new Error('crt.sh did not answer within 30 seconds');
      if (e instanceof TypeError) throw new Error('crt.sh could not be reached');
      throw e;
    }).finally(function () { clearTimeout(timer); });
  }

  K.bindForm(form, function (v) {
    var n = K.normalizeHost(v.q);
    if (n.error) { K.fieldError(form, n.error, 'q'); return; }
    K.fieldError(form, '');
    var host = n.host.replace(/^\*\./, ''), q = v.subs ? '%.' + host : host;
    var direct = 'https://crt.sh/?q=' + encodeURIComponent(q) + (v.valid ? '&exclude=expired' : '');
    K.busy(out, 'Searching Certificate Transparency logs for ' + q + ' on crt.sh. This can take up to 30 seconds\u2026');
    return fetchCrt(q, v.valid).then(function (rows) { render(host, q, rows, v, direct); }, function (e) {
      K.error(out, esc(e.message) + '. crt.sh is a free service and is often slow or overloaded, especially for large domains' + (v.subs ? ' and subdomain searches' : '') + '. Try again in a minute' + (v.valid ? '' : ', tick "Only certificates that have not expired" to make the search lighter,') + ' or <a href="' + esc(direct) + '" target="_blank" rel="noopener">open this search on crt.sh<span class="sr-only"> (opens in a new tab)</span></a>.');
    });
  });

  function render(host, q, rows, v, direct) {
    var now = Date.now(), seen = {}, certs = [];
    (rows || []).forEach(function (r) {
      var key = r.serial_number ? r.issuer_ca_id + '/' + r.serial_number : 'id' + r.id;
      if (seen[key]) { seen[key].ids.push(r.id); return; }
      var c = { id: r.id, ids: [r.id], issuer: dn(r.issuer_name), names: String(r.name_value || r.common_name || '').split(/\n/).map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean),
        from: utc(r.not_before), to: utc(r.not_after) };
      c.names = c.names.filter(function (x, i, a) { return a.indexOf(x) === i; });
      c.vmc = /verified mark|\bVMC\b|mark certificate/i.test(r.issuer_name || '');
      c.left = Math.floor((c.to - now) / DAY); c.valid = c.from <= now && c.to > now;
      seen[key] = c; certs.push(c);
    });
    certs.sort(function (a, b) { return b.from - a.from; });
    var link = '<a href="' + esc(direct) + '" target="_blank" rel="noopener">crt.sh<span class="sr-only"> (opens in a new tab)</span></a>';
    if (!certs.length) {
      K.report(out, {
        status: 'info', title: 'No certificates found for ' + esc(q),
        summary: v.valid ? 'No unexpired certificates are logged for this name.' : 'The CT logs have no certificate for this name.',
        checks: [{ status: 'info', title: 'Nothing logged', detail: 'Either no public CA has issued a certificate for exactly this name, or it is covered by a wildcard on the parent domain' + (v.subs ? '' : ' (try "Include subdomains" on the parent)') + '.' }],
        explain: '<p>Public CAs must log every certificate they issue. No results usually means the site has no HTTPS certificate yet, uses a wildcard such as <code>*.' + esc(K.apexGuess(host)) + '</code>, or uses a certificate from a private CA.</p><p>crt.sh can also be behind or incomplete, especially when it is busy or the certificate is recent. If the site loads over HTTPS without a warning, it does have a valid certificate: an empty result here is then crt.sh\u2019s gap, not a problem with the site.</p>',
        actions: ['Check the spelling.', 'Open the site over HTTPS: if the padlock shows a valid certificate, crt.sh hasn\u2019t indexed it yet. Try again later.', 'Search the parent domain with "Include subdomains" to find wildcard certificates.', 'Compare with ' + link + ' directly.'],
        docs: DOCS
      });
      return;
    }
    var valid = certs.filter(function (c) { return c.valid; });
    var soon = valid.filter(function (c) { return !c.vmc && c.left < 30; });
    var wild = certs.filter(function (c) { return c.names.some(function (x) { return x.indexOf('*.') === 0; }); });
    var issuers = {};
    certs.forEach(function (c) {
      var k = c.issuer.O || c.issuer.CN || 'Unknown';
      var e = issuers[k] || (issuers[k] = { n: 0, valid: 0, last: c.from, cns: {} });
      e.n++; if (c.valid) e.valid++; if (c.from > e.last) e.last = c.from; if (c.issuer.CN) e.cns[c.issuer.CN] = 1;
    });
    var orgs = Object.keys(issuers).sort(function (a, b) { return issuers[b].n - issuers[a].n; });

    /* names the host itself is covered by, right now */
    var covers = function (c) { return !c.vmc && c.names.some(function (x) { return x === host || (x.indexOf('*.') === 0 && host.split('.').slice(1).join('.') === x.slice(2)); }); };
    var hostValid = valid.filter(covers).sort(function (a, b) { return b.to - a.to; });

    var checks = [];
    if (hostValid.length) {
      var best = hostValid[0];
      checks.push({ status: best.left < 30 ? 'warn' : 'ok', title: 'A valid certificate covers ' + esc(host), detail: 'The latest one expires ' + K.fmtDate(best.to) + ' (' + best.left + ' days), issued by ' + esc((best.issuer.O || best.issuer.CN || '').replace(/\.$/, '')) + '. CT shows issuance only, so confirm the server is actually using it.' });
    } else if (!v.subs || valid.length === 0) (function (all) {
      checks.push({ status: 'warn', title: 'No unexpired certificate for ' + esc(host) + ' is listed', detail: (all.length ? 'The latest one for this name expired ' + K.fmtDate(all[0].to) + '. ' : 'None of the certificates listed names ' + esc(host) + ' directly. ') + 'crt.sh can lag behind the logs by a few hours, so if you renewed very recently, check the site itself.' });
    })(certs.filter(covers).sort(function (a, b) { return b.to - a.to; }));
    checks.push({ status: 'info', title: valid.length + ' of ' + certs.length + ' certificates are currently valid' });
    if (soon.length) checks.push({ status: hostValid.length && hostValid[0].left >= 30 ? 'info' : 'warn', title: soon.length + ' valid certificate' + (soon.length > 1 ? 's expire' : ' expires') + ' within 30 days', detail: 'Normal for 90-day certificates near renewal, as long as a newer one has been issued. Check the newest ones in the table.' });
    if (orgs.length > 1) checks.push({ status: 'warn', title: orgs.length + ' different CAs have issued certificates', detail: esc(orgs.join(', ')) + '. If you don\u2019t recognise one, find out who requested it (a CDN, an email or marketing service, an old host) and compare with your CAA records.' });
    else checks.push({ status: 'ok', title: 'One CA seen: ' + esc(orgs[0]) });
    var vmcs = certs.filter(function (c) { return c.vmc; });
    if (vmcs.length) checks.push({ status: 'info', title: vmcs.length + ' Verified Mark Certificate' + (vmcs.length > 1 ? 's' : '') + ' (BIMI logo)', detail: 'These prove ownership of a logo for email (BIMI). They are not used for HTTPS, so they are left out of the checks above.' });
    if (wild.length) checks.push({ status: 'info', title: wild.length + ' wildcard certificate' + (wild.length > 1 ? 's' : ''), detail: 'A wildcard covers one level only: *.example.com covers www.example.com, not example.com or a.b.example.com.' });

    var shown = certs.slice(0, MAX);
    var table = K.table(['Issuer', 'Names', 'Valid from', 'Valid until', 'Days left', 'crt.sh'], shown.map(function (c) {
      var nm = c.names.slice(0, 8).map(esc).join('<br>') + (c.names.length > 8 ? '<br>+ ' + (c.names.length - 8) + ' more' : '');
      var left = c.to < now ? 'expired' : c.from > now ? 'not yet' : String(c.left);
      return [esc(c.issuer.O || '') + (c.vmc ? ' (BIMI logo, not HTTPS)' : '') + (c.issuer.CN ? '<br><span class="mono">' + esc(c.issuer.CN) + '</span>' : ''), { cls: 'mono', html: nm }, K.fmtDate(c.from), K.fmtDate(c.to),
        { cls: 'num', html: c.valid && c.left < 30 ? '<strong>' + left + '</strong>' : left },
        '<a href="https://crt.sh/?id=' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener" aria-label="Certificate ' + esc(c.id) + ' on crt.sh (opens in a new tab)">' + esc(c.id) + '</a>'];
    }), { label: 'Certificates found' });
    var issuerTable = K.table(['CA (organisation)', 'Intermediates', 'Certificates', 'Valid now', 'Latest issued'], orgs.map(function (o) {
      var e = issuers[o]; return [esc(o), { cls: 'mono', html: Object.keys(e.cns).map(esc).join('<br>') }, { cls: 'num', html: String(e.n) }, { cls: 'num', html: String(e.valid) }, K.fmtDate(e.last)];
    }), { label: 'Issuers' });

    var status = checks.some(function (c) { return c.status === 'fail'; }) ? 'fail' : checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok';
    var caa = '/tools/dns-lookup/?q=' + encodeURIComponent(K.apexGuess(host)) + '&type=CAA';
    K.report(out, {
      status: status,
      title: certs.length + ' certificate' + (certs.length > 1 ? 's' : '') + ' logged for ' + esc(q),
      summary: valid.length + ' currently valid, ' + soon.length + ' expiring within 30 days, issued by ' + orgs.length + ' CA' + (orgs.length > 1 ? 's' : '') + '.',
      checks: checks,
      body: '<h3>Issuers</h3>' + issuerTable + '<h3>Certificates, newest first</h3>' + (certs.length > MAX ? '<p class="note">Showing the newest ' + MAX + ' of ' + certs.length + '. See the full list on ' + link + '.</p>' : '') + table,
      explain: '<p>These are certificates public CAs have logged for this name. Precertificates and final certificates with the same serial number are merged. "Days left" counts from now to the certificate\u2019s expiry. A list of many overlapping certificates is normal with automatic renewal, especially with several servers or a CDN each getting their own.</p><p>The issuer list is the useful part for security: every CA on it was able to issue for your domain. A CAA record in DNS limits which CAs may issue in future; it does not affect certificates already issued.</p>',
      actions: [
        hostValid.length ? 'Confirm the server is serving the newest certificate: open the site and view the certificate, or paste it into the <a href="/tools/certificate-decoder/">Certificate Decoder</a>.' : 'Issue a new certificate for ' + esc(host) + ' (most hosts do this from their SSL settings, often with Let\u2019s Encrypt).',
        'Compare the CAs above with your <a href="' + esc(caa) + '">CAA records</a>. If there are none, consider adding one for each CA you actually use.',
        'Look through the names for subdomains you no longer use, and remove their DNS records so they cannot be taken over.'
      ],
      docs: DOCS,
      text: 'Certificates for ' + q + ': ' + certs.length + ' logged, ' + valid.length + ' valid, ' + soon.length + ' expiring within 30 days. CAs: ' + orgs.join(', ') + '\n' + checks.map(function (c) { return '- ' + K.strip(c.title); }).join('\n') + '\nReport: ' + location.href
    });
  }
})();
