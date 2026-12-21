/* DNS Lookup: queries Cloudflare and Google DNS-over-HTTPS, compares them, reports DNSSEC. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var COMMON = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'CAA', 'SOA'];
  var DOCS = [
    { t: 'Cloudflare: DNS record types', u: 'https://www.cloudflare.com/learning/dns/dns-records/' },
    { t: 'Cloudflare: What is DNSSEC?', u: 'https://www.cloudflare.com/learning/dns/dnssec/how-dnssec-works/' },
    { t: 'RFC 8659: CAA records', u: 'https://www.rfc-editor.org/rfc/rfc8659' }
  ];
  var norm = function (a) { return a.map(function (x) { return x.data.replace(/\.$/, '').toLowerCase(); }).sort().join('|'); };

  K.bindForm(form, function (v) {
    var n = K.normalizeHost(v.q, { allowIP: true });
    if (n.error) { K.fieldError(form, n.error, 'q'); return; }
    K.fieldError(form, '');
    var name = n.host, types = v.type === 'common' ? COMMON : [v.type];
    if (n.ip) { name = K.ptrName(n.host); types = ['PTR']; }
    else if (v.type === 'PTR') { K.fieldError(form, 'PTR lookups need an IP address.', 'q'); return; }
    K.busy(out, 'Asking Cloudflare and Google about ' + n.host + '\u2026');

    var jobs = types.map(function (t) {
      return Promise.all([K.dns(name, t, { resolver: 'cloudflare', dnssec: true }), K.dns(name, t, { resolver: 'google', dnssec: true })])
        .then(function (r) { return { type: t, cf: r[0], gg: r[1] }; });
    });
    return Promise.all(jobs).then(function (res) {
      var checks = [], rows = [], actions = [], first = res[0];
      if (!first.cf.ok && !first.gg.ok) { K.error(out, 'Neither DNS service could be reached. Check your connection and try again. ' + K.esc(first.cf.error)); return; }
      var base = first.cf.ok ? first.cf : first.gg;
      var nx = base.rcodeName === 'NXDOMAIN', servfail = base.rcodeName === 'SERVFAIL';
      var status = 'ok', title, summary;

      if (servfail) {
        /* is it DNSSEC? retry with checking disabled */
        return K.dns(name, types[0], { resolver: 'cloudflare', cd: true }).then(function (cd) {
          var dnssec = cd.ok && cd.rcodeName === 'NOERROR';
          K.report(out, {
            status: 'fail', title: n.host + ': the resolvers returned SERVFAIL',
            summary: dnssec ? 'The domain answers when DNSSEC validation is switched off, so its DNSSEC is broken. Validating resolvers (most of the internet) can\u2019t reach it.' : 'The resolvers could not get an answer from the domain\u2019s name servers.',
            checks: [{ status: 'fail', title: 'SERVFAIL from ' + base.resolver }, dnssec ? { status: 'fail', title: 'DNSSEC validation fails', detail: 'Without validation the lookup succeeds.' } : { status: 'warn', title: 'Name servers not answering', detail: 'The authoritative name servers may be down, unreachable or misconfigured.' }],
            explain: dnssec ? '<p>DNSSEC links the domain\u2019s signing keys to a DS record held by the registry. When the DNS provider changes but the old DS record stays at the registrar, every validating resolver rejects the answers.</p>' : '<p>SERVFAIL means the resolver tried and failed. It is a problem on the domain\u2019s side (name servers, delegation or DNSSEC), not with your connection.</p>',
            actions: dnssec ? ['At the registrar, remove the DS record, or replace it with the one your current DNS provider shows.', 'Wait for the parent zone\u2019s TTL (often 1 to 24 hours) and look up the domain again.'] : ['Check the name servers listed at the registrar are the ones hosting the zone.', 'Ask the DNS provider whether the zone exists and is published.'],
            docs: DOCS
          });
        });
      }
      if (nx) {
        K.report(out, {
          status: 'fail', title: n.host + ' does not exist in DNS', summary: 'Both resolvers answered NXDOMAIN: there is no such name.',
          checks: [{ status: 'fail', title: 'NXDOMAIN', detail: 'The name has no records of any type.' }],
          explain: '<p>NXDOMAIN comes from the domain\u2019s own name servers (or the registry, if the domain isn\u2019t registered). A typo, an expired registration or a subdomain that was never created are the usual causes.</p>',
          actions: ['Check the spelling.', 'If it\u2019s a subdomain, create the record at your DNS provider.', 'If it\u2019s the main domain, check its registration with the <a href="/tools/domain-lookup/?q=' + encodeURIComponent(K.apexGuess(n.host)) + '">Domain Registration Lookup</a>.'],
          docs: DOCS
        });
        return;
      }

      var mismatch = [], validated = res.some(function (r) { return r.cf.ad || r.gg.ad; });
      res.forEach(function (r) {
        var a = K.only(r.cf, r.type), b = K.only(r.gg, r.type);
        var cname = r.cf.answers.filter(function (x) { return x.type === 'CNAME' && r.type !== 'CNAME'; });
        if (!a.length && !b.length) { rows.push([r.type, { html: '<span class="mono">' + (cname.length ? 'via CNAME ' + K.esc(cname[cname.length - 1].data) + ': none' : 'none') + '</span>' }, '', '']); return; }
        var same = norm(a) === norm(b);
        if (!same && r.cf.ok && r.gg.ok) mismatch.push(r.type);
        var vals = (a.length ? a : b).map(function (x) { return K.esc(r.type === 'TXT' ? K.txt(x.data) : x.data); }).join('<br>');
        rows.push([r.type, { cls: 'mono', html: vals }, { cls: 'num', html: K.fmtDuration((a[0] || b[0]).ttl) }, same ? 'Same on both' : '<strong>Differs</strong>: Google has ' + (b.length ? '<span class="mono">' + b.map(function (x) { return K.esc(r.type === 'TXT' ? K.txt(x.data) : x.data); }).join(', ') + '</span>' : 'none')]);
      });

      var has = function (t) { return res.some(function (r) { return r.type === t && (K.only(r.cf, t).length || K.only(r.gg, t).length); }); };
      if (types.length > 1 || n.ip) {
        if (!n.ip) {
          if (has('A') || has('AAAA')) checks.push({ status: 'ok', title: 'The name resolves to an address' + (has('AAAA') ? ', including IPv6' : '') });
          else if (has('CNAME')) checks.push({ status: 'ok', title: 'The name is an alias (CNAME)' });
          else checks.push({ status: 'warn', title: 'No A or AAAA record', detail: 'Browsers can\u2019t reach a website on this exact name.' });
          if (has('MX')) checks.push({ status: 'ok', title: 'Mail servers (MX) are published' });
          else if (types.indexOf('MX') > -1) checks.push({ status: 'info', title: 'No MX record', detail: 'Fine if this name doesn\u2019t receive email.' });
          if (types.indexOf('CAA') > -1) checks.push(has('CAA') ? { status: 'ok', title: 'CAA limits which authorities may issue certificates' } : { status: 'info', title: 'No CAA record', detail: 'Any certificate authority may issue for this name. Optional, but a cheap safeguard.' });
        }
      }
      checks.push(mismatch.length ? { status: 'warn', title: 'The resolvers disagree on ' + mismatch.join(', '), detail: 'Usually a recent change still cached on one side, or location-based answers.' } : { status: 'ok', title: 'Cloudflare and Google return the same answers' });
      checks.push(validated ? { status: 'ok', title: 'DNSSEC validated', detail: 'The answers are signed and the signatures checked out.' } : { status: 'info', title: 'Not DNSSEC-signed', detail: 'Common, and not an error. DNSSEC protects against forged answers.' });

      if (n.ip) { title = 'Reverse DNS for ' + n.host; summary = has('PTR') ? 'This address points back to a name.' : 'This address has no reverse DNS name.'; status = has('PTR') ? 'ok' : 'warn'; if (!has('PTR')) actions.push('Reverse DNS is set by whoever owns the IP address (your host or ISP), not in your domain\u2019s DNS. Mail servers need it; ask your host to set it.'); }
      else {
        status = mismatch.length ? 'warn' : 'ok';
        title = n.host + (v.type === 'common' ? ': DNS records' : ': ' + v.type + ' records');
        summary = mismatch.length ? 'The two resolvers don\u2019t agree yet. If you changed DNS recently, wait for the old TTL to expire.' : 'Both resolvers agree' + (validated ? ' and the answers are DNSSEC-validated.' : '.');
        if (mismatch.length) actions.push('Compare with the records at your DNS provider. If those are right, the difference will clear within the TTL shown.');
        if (types.length > 1 && !has('A') && !has('AAAA') && !has('CNAME')) actions.push('Add an A record (IPv4 address) or CNAME at your DNS provider if this name should load a website.');
        if (types.indexOf('CAA') > -1 && !has('CAA')) actions.push('Optional: add a CAA record naming the certificate authority you use, for example <code>0 issue "letsencrypt.org"</code>.');
      }

      K.report(out, {
        status: status, title: K.esc(title), summary: summary, checks: checks,
        body: '<h3>Records</h3>' + K.table(['Type', 'Value (Cloudflare)', 'TTL', 'Google'], rows, { label: 'DNS records' }),
        explain: '<p>The TTL is how long resolvers may keep an answer before asking again. A change at your DNS provider is visible everywhere only after the old TTL has passed.</p>' + (types.indexOf('TXT') > -1 ? '<p>TXT records hold verification codes and email policies (SPF starts with <code>v=spf1</code>). Check those with the <a href="/tools/email-auth/?q=' + encodeURIComponent(n.host) + '">Email Authentication Checker</a>.</p>' : ''),
        actions: actions, docs: DOCS
      });
    });
  });
})();
