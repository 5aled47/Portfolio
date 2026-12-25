/* Domain Registration Lookup: RDAP via IANA's bootstrap list, plus live name servers from DNS-over-HTTPS. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var BOOT = 'https://data.iana.org/rdap/dns.json', BOOT_KEY = 'kt-rdap-dns-v1';
  var DOCS = [
    { t: 'ICANN: EPP status codes, what they mean', u: 'https://www.icann.org/resources/pages/epp-status-codes-2014-06-16-en' },
    { t: 'ICANN: Registration Data Access Protocol (RDAP)', u: 'https://www.icann.org/rdap' },
    { t: 'RFC 9083: RDAP JSON responses', u: 'https://www.rfc-editor.org/rfc/rfc9083' }
  ];
  /* EPP status (lower case, no spaces) -> [plain meaning, severity] ; RDAP writes them as words ("client transfer prohibited") */
  var STATUS = {
    ok: ['Normal: no pending operations or restrictions.', 'ok'],
    active: ['Normal: the domain is active.', 'ok'],
    inactive: ['No name servers are set, so the domain does not resolve.', 'warn'],
    clienttransferprohibited: ['Transfer lock set by the registrar. Prevents unauthorised transfers; switch it off at the registrar before moving the domain.', 'ok'],
    servertransferprohibited: ['Transfer lock set by the registry, often during the first 60 days after registration or a transfer, or on request.', 'info'],
    transferprohibited: ['Transfers are blocked.', 'info'],
    clientupdateprohibited: ['The registrar blocks changes (for example name servers) until it is unlocked.', 'info'],
    serverupdateprohibited: ['The registry blocks changes; usually a premium registry lock.', 'info'],
    clientdeleteprohibited: ['The registrar blocks deletion.', 'info'],
    serverdeleteprohibited: ['The registry blocks deletion.', 'info'],
    clientrenewprohibited: ['The registrar blocks renewal, often over a billing or legal issue.', 'warn'],
    serverrenewprohibited: ['The registry blocks renewal.', 'warn'],
    clienthold: ['The registrar has taken the domain out of DNS: the website and email are offline. Common causes: unpaid renewal, unverified contact email, abuse complaint.', 'fail'],
    serverhold: ['The registry has taken the domain out of DNS: the website and email are offline.', 'fail'],
    redemptionperiod: ['The domain expired and was deleted by the registrar. It can usually be restored for about 30 days, at a fee.', 'fail'],
    pendingrestore: ['A restore from the redemption period is being processed.', 'warn'],
    pendingdelete: ['The domain will be released for anyone to register within about 5 days. It can no longer be restored.', 'fail'],
    pendingtransfer: ['A transfer to another registrar is in progress.', 'info'],
    pendingrenew: ['A renewal is being processed.', 'info'],
    pendingupdate: ['A change is being processed.', 'info'],
    pendingcreate: ['The registration is being processed.', 'info'],
    addperiod: ['Newly registered: the grace period after registration (usually 5 days).', 'info'],
    autorenewperiod: ['The registry renewed the domain automatically at expiry; the registrar may still cancel it if you do not pay.', 'warn'],
    renewperiod: ['Recently renewed (grace period after renewal).', 'info'],
    transferperiod: ['Recently transferred (grace period after transfer).', 'info'],
    locked: ['The domain is locked against changes.', 'info']
  };
  var HOLD = ['clienthold', 'serverhold'], GONE = ['redemptionperiod', 'pendingdelete'];
  var norm = function (s) { return String(s).toLowerCase().replace(/[\s_-]/g, ''); };
  var host = function (s) { return String(s || '').toLowerCase().replace(/\.$/, ''); };
  var icann = function (d) { return 'https://lookup.icann.org/en/lookup?name=' + encodeURIComponent(d); };

  function bootstrap() {
    try { var c = JSON.parse(sessionStorage.getItem(BOOT_KEY)); if (c && c.services) return Promise.resolve(c); } catch (e) { /* ignore */ }
    return K.getJSON(BOOT).then(function (j) { try { sessionStorage.setItem(BOOT_KEY, JSON.stringify(j)); } catch (e) { /* full or blocked */ } return j; });
  }
  function baseFor(boot, domain) {
    var labels = domain.split('.'), best = null, bestLen = 0;
    boot.services.forEach(function (s) {
      s[0].forEach(function (tld) {
        var n = tld.split('.').length;
        if (n > bestLen && labels.slice(-n).join('.') === tld.toLowerCase()) { best = s[1].filter(function (u) { return /^https:/.test(u); })[0] || s[1][0]; bestLen = n; }
      });
    });
    return best && best.replace(/\/?$/, '/');
  }
  function vfn(ent) { var v = ent && ent.vcardArray && ent.vcardArray[1]; if (!v) return ''; for (var i = 0; i < v.length; i++) if (v[i][0] === 'fn') return v[i][3]; return ''; }
  function vfield(ent, f) { var v = ent && ent.vcardArray && ent.vcardArray[1] || []; for (var i = 0; i < v.length; i++) if (v[i][0] === f) return String(v[i][3]).replace(/^mailto:|^tel:/, ''); return ''; }
  function role(ents, r) { return (ents || []).filter(function (e) { return (e.roles || []).indexOf(r) > -1; })[0]; }
  function event(d, a) { var e = (d.events || []).filter(function (x) { return x.eventAction === a; })[0]; return e && e.eventDate; }
  function ago(date) {
    var d = K.daysBetween(new Date(), date), y = Math.floor(Math.abs(d) / 365.25);
    if (y >= 2) return d > 0 ? 'in ' + y + ' years' : y + ' years ago';
    return d === 0 ? 'today' : d > 0 ? 'in ' + d + ' day' + (d === 1 ? '' : 's') : Math.abs(d) + ' day' + (d === -1 ? '' : 's') + ' ago'; }

  K.bindForm(form, function (v) {
    var n = K.normalizeHost(v.q);
    if (n.error) { K.fieldError(form, n.error, 'q'); return; }
    K.fieldError(form, '');
    var domain = K.apexGuess(n.host), trimmed = domain !== n.host;
    K.busy(out, 'Finding the registry for ' + domain + '\u2026');
    var live = Promise.all([K.dns(domain, 'NS'), K.dns(domain, 'SOA'), K.dns(domain, 'SOA', { dnssec: true })]);

    return bootstrap().then(function (boot) {
      var base = baseFor(boot, domain);
      if (!base) return live.then(function (l) { unsupported(domain, n.host, trimmed, l); });
      K.busy(out, 'Asking the registry\u2019s RDAP service about ' + domain + '\u2026');
      return K.getJSON(base + 'domain/' + encodeURIComponent(domain), { headers: { accept: 'application/rdap+json' } }).then(function (d) {
        var rel = (d.links || []).filter(function (l) { return l.rel === 'related' && /^https:\/\//i.test(l.href || '') && /\/domain\//i.test(l.href || '') && (l.href || '').indexOf(base) !== 0; })[0];
        var reg = rel ? K.getJSON(rel.href, { timeout: 8000, headers: { accept: 'application/rdap+json' } }).then(function (r) { return { ok: true, data: r, url: rel.href }; }, function (e) { return { ok: false, url: rel.href, error: e.message }; }) : Promise.resolve(null);
        return Promise.all([reg, live]).then(function (r) { render(domain, n.host, trimmed, base, d, r[0], r[1]); });
      }, function (e) {
        if (e.status === 404) return live.then(function (l) { notFound(domain, base, l); });
        K.error(out, 'The registry\u2019s RDAP service (' + K.esc(base) + ') did not give an answer: ' + K.esc(e.message) + '. Some registries limit how often they can be asked; try again in a minute, or use <a href="' + icann(domain) + '" target="_blank" rel="noopener">ICANN Lookup</a>.');
      });
    }, function (e) {
      K.error(out, 'Could not load IANA\u2019s list of RDAP servers (' + K.esc(e.message) + '). Check your connection and try again.');
    });
  });

  function liveNS(l) { return K.only(l[0], 'NS').map(function (a) { return host(a.data); }).sort(); }

  function render(domain, input, trimmed, base, d, reg, l) {
    var checks = [], actions = [], status = 'ok';
    var bump = function (s) { var o = { ok: 0, info: 0, warn: 1, fail: 2 }; if (o[s] > o[status]) status = s; };
    var rd = reg && reg.ok ? reg.data : null;
    var registrar = role(d.entities, 'registrar') || (rd && role(rd.entities, 'registrar'));
    var regName = vfn(registrar) || (registrar && registrar.handle) || '';
    var ianaId = registrar && (registrar.publicIds || []).filter(function (p) { return /iana/i.test(p.type); })[0];
    var abuse = role(registrar && registrar.entities, 'abuse') || (rd && role((role(rd.entities, 'registrar') || {}).entities, 'abuse'));
    var created = event(d, 'registration'), expires = event(d, 'expiration') || (rd && (event(rd, 'expiration') || event(rd, 'registrar expiration'))), changed = event(d, 'last changed');
    var codes = (d.status || []).map(norm), nsReg = (d.nameservers || []).map(function (x) { return host(x.ldhName || x.unicodeName); }).sort();
    var signed = d.secureDNS && d.secureDNS.delegationSigned;

    /* expiry */
    if (expires) {
      var days = K.daysBetween(new Date(), expires);
      if (days < 0) { checks.push({ status: 'fail', title: 'Expired ' + ago(expires), detail: 'Expiry date ' + K.fmtDate(expires) + '.' }); bump('fail'); actions.push('Renew the domain at ' + (regName ? K.esc(regName) : 'the registrar') + ' now. After expiry the registrar may park or delete it.'); }
      else if (days <= 30) { checks.push({ status: 'warn', title: 'Expires ' + ago(expires), detail: K.fmtDate(expires) + '. Less than 30 days left.' }); bump('warn'); actions.push('Renew the domain, or confirm auto-renew is on and the payment card on file is valid.'); }
      else if (days <= 60) { checks.push({ status: 'warn', title: 'Expires ' + ago(expires), detail: K.fmtDate(expires) + '. Less than 60 days left.' }); bump('warn'); actions.push('Check auto-renew is on and the card on file at the registrar is still valid.'); }
      else checks.push({ status: 'ok', title: 'Registered until ' + K.fmtDate(expires), detail: 'Expires ' + ago(expires) + '.' });
    } else checks.push({ status: 'info', title: 'No expiry date published', detail: 'This registry does not include the expiry date in RDAP.' });

    /* holds and deletion */
    var holds = codes.filter(function (c) { return HOLD.indexOf(c) > -1; }), gone = codes.filter(function (c) { return GONE.indexOf(c) > -1; });
    if (holds.length) { checks.push({ status: 'fail', title: 'On hold: the domain is out of DNS', detail: 'Websites and email on this domain do not work until the hold is lifted.' }); bump('fail'); actions.push('Contact ' + (regName ? K.esc(regName) : 'the registrar') + ' to find out why the domain is on hold. Check the registrant email inbox for a verification or renewal message.'); }
    if (gone.length) { checks.push({ status: 'fail', title: gone.indexOf('pendingdelete') > -1 ? 'Pending deletion' : 'In the redemption period', detail: STATUS[gone[0]][0] }); bump('fail'); if (gone.indexOf('redemptionperiod') > -1) actions.push('Ask the registrar to restore the domain from redemption as soon as possible; there is usually a restore fee.'); }
    if (!holds.length && !gone.length && codes.length) checks.push({ status: 'ok', title: 'No hold or deletion status' });

    /* transfer lock */
    var lock = codes.some(function (c) { return /transferprohibited/.test(c); });
    checks.push(lock ? { status: 'ok', title: 'Transfer lock is on', detail: 'Protects against unauthorised transfers. Switch it off at the registrar only when you move the domain.' }
      : { status: 'info', title: 'No transfer lock', detail: 'Not every registry supports one. If yours does, turning it on at the registrar protects against hijacking.' });

    /* name servers: registry vs live */
    var live = liveNS(l);
    if (!nsReg.length) { checks.push({ status: 'warn', title: 'No name servers at the registry', detail: 'The domain is not delegated, so it does not resolve.' }); bump('warn'); actions.push('Set the name servers at the registrar.'); }
    else if (!l[0].ok) checks.push({ status: 'info', title: 'Could not compare with live DNS', detail: K.esc(l[0].error || '') });
    else if (!live.length) checks.push({ status: holds.length ? 'info' : 'warn', title: 'Live DNS returns no name servers', detail: 'Resolvers got ' + K.esc(l[0].rcodeName) + ' for the NS lookup.' });
    else {
      var same = live.join('|') === nsReg.join('|');
      checks.push(same ? { status: 'ok', title: 'Live name servers match the registry' }
        : { status: 'warn', title: 'Live name servers differ from the registry', detail: 'Registry: ' + K.esc(nsReg.join(', ')) + '. Live: ' + K.esc(live.join(', ')) + '. Normal for a day or two after changing DNS provider; otherwise update the NS records in the zone to match.' });
      if (!same) { bump('warn'); actions.push('Make the NS records inside the zone (at the DNS provider) match the name servers set at the registrar.'); }
    }

    /* DNSSEC */
    var soaV = l[2];
    if (signed) {
      if (soaV.ok && soaV.rcodeName === 'SERVFAIL') { checks.push({ status: 'fail', title: 'DNSSEC is on at the registry, but validation fails', detail: 'Validating resolvers return SERVFAIL. Usually a DS record left over from a previous DNS provider.' }); bump('fail'); actions.push('At the registrar, replace the DS record with the one your current DNS provider shows, or remove it.'); }
      else checks.push({ status: 'ok', title: 'DNSSEC signed' + (soaV.ad ? ' and validating' : ''), detail: 'The registry holds a DS record for this domain.' });
    } else checks.push({ status: 'info', title: 'DNSSEC not enabled', detail: 'Optional. Most DNS providers can turn it on with one switch, then you add the DS record at the registrar.' });

    if (reg && !reg.ok) checks.push({ status: 'info', title: 'The registrar\u2019s own RDAP server could not be read', detail: 'It may block browser requests. The registry data above is still complete for these checks. <a href="' + K.esc(reg.url) + '" target="_blank" rel="noopener">Open it directly</a>.' });

    var rows = (d.status || []).map(function (s) {
      var k = norm(s), m = STATUS[k];
      return [{ cls: '', html: K.esc(s) }, m ? K.esc(m[0]) : 'See ICANN\u2019s list of status codes.'];
    });
    var regLine = regName ? K.esc(regName) + (ianaId ? ' <span class="mono">(IANA ID ' + K.esc(ianaId.identifier) + ')</span>' : '') : '';
    var abuseEmail = vfield(abuse, 'email'), abuseTel = vfield(abuse, 'tel');
    var body = '<h3>Registration</h3>' + K.kv([
      ['Domain', '<span class="mono">' + K.esc(host(d.ldhName || domain)) + '</span>'],
      ['Registrar', regLine],
      ['Registered', created ? K.fmtDate(created) + ' (' + ago(created) + ')' : ''],
      ['Expires', expires ? K.fmtDate(expires) + ' (' + ago(expires) + ')' : ''],
      ['Last changed', changed ? K.fmtDate(changed) : ''],
      ['DNSSEC', signed ? 'Signed (DS record at the registry)' : 'Not signed'],
      ['Registrar abuse contact', [abuseEmail && K.esc(abuseEmail), abuseTel && K.esc(abuseTel)].filter(Boolean).join(', ')],
      ['RDAP server', '<span class="mono">' + K.esc(base) + '</span>' + (reg && reg.ok ? ' and the registrar\u2019s' : '')]
    ]);
    if (rows.length) body += '<h3>Status codes</h3>' + K.table(['Code', 'Meaning'], rows, { label: 'Domain status codes' });
    body += '<h3>Name servers</h3>' + K.table(['At the registry', 'In live DNS'], (function () {
      var all = nsReg.concat(live.filter(function (x) { return nsReg.indexOf(x) < 0; })), r = [];
      all.forEach(function (x) { r.push([{ cls: 'mono', html: nsReg.indexOf(x) > -1 ? K.esc(x) : '<em>not listed</em>' }, { cls: 'mono', html: live.indexOf(x) > -1 ? K.esc(x) : '<em>not returned</em>' }]); });
      return r;
    })(), { label: 'Name servers' });

    var title = domain + (holds.length ? ' is on hold' : gone.length ? ' has expired' : ' is registered');
    var summary = (regName ? 'Registrar: ' + K.esc(regName.replace(/\.$/, '')) + '. ' : '') + (expires ? 'Expires ' + K.fmtDate(expires) + ' (' + ago(expires) + ').' : '') + (trimmed ? ' Looked up the registered domain for ' + K.esc(input) + '.' : '');
    if (!actions.length) actions.push('Nothing urgent. Keep auto-renew on and the registrant email address current: registrars send renewal and verification notices there.');

    var sec = K.report(out, {
      status: status, title: K.esc(title), summary: summary, checks: checks, body: body,
      explain: '<p>This comes from the registry\u2019s RDAP service, the authoritative record of the registration. Thin registries such as .com and .net keep only the registrar, dates, status and name servers; the registrar holds the rest' + (reg ? (reg.ok ? ', and its RDAP server was read too' : '') : '') + '. Contact details are usually redacted for privacy.</p><p>Live name servers come from Cloudflare\u2019s resolver and reflect the NS records inside the zone. They should match the delegation at the registry.</p>',
      actions: actions, docs: DOCS
    });
    if (window.KT_REP && !gone.length) KT_REP.attach(sec, { domain: domain, mode: 'web' });
  }

  function dnsBody(l) {
    var ns = liveNS(l), soa = K.only(l[1], 'SOA')[0];
    return '<h3>Live DNS</h3>' + K.kv([
      ['Name servers', ns.length ? '<span class="mono">' + ns.map(K.esc).join('<br>') + '</span>' : 'none returned'],
      ['SOA', soa ? '<span class="mono">' + K.esc(soa.data) + '</span>' : ''],
      ['DNS status', l[0].ok ? K.esc(l[0].rcodeName) : 'not reachable']
    ]);
  }

  function unsupported(domain, input, trimmed, l) {
    var tld = domain.split('.').pop(), ns = liveNS(l), nx = l[0].ok && l[0].rcodeName === 'NXDOMAIN';
    var sec = K.report(out, {
      status: 'info', title: 'RDAP isn\u2019t available for .' + K.esc(tld),
      summary: 'The .' + K.esc(tld) + ' registry is not on IANA\u2019s list of RDAP services, so registration details can\u2019t be read from a browser. Live DNS below still shows whether ' + K.esc(domain) + ' is in use.',
      checks: [
        { status: 'info', title: 'No RDAP service published for .' + K.esc(tld), detail: 'The registry may offer only WHOIS, which needs a server-side lookup.' },
        nx ? { status: 'warn', title: 'The domain does not resolve (NXDOMAIN)', detail: 'It may be unregistered, expired or on hold.' }
          : ns.length ? { status: 'ok', title: 'The domain is delegated and has name servers', detail: ns.map(K.esc).join(', ') } : { status: 'info', title: 'No name servers returned', detail: l[0].ok ? K.esc(l[0].rcodeName) : K.esc(l[0].error || '') }
      ],
      body: dnsBody(l),
      explain: '<p>Since 2019 ICANN requires RDAP for generic top-level domains (.com, .org, .app and so on). Country-code registries set their own rules, and several still run only WHOIS. IANA\u2019s bootstrap file lists every registry that publishes RDAP; .' + K.esc(tld) + ' isn\u2019t in it.</p>' + (trimmed ? '<p>Looked up ' + K.esc(domain) + ' for ' + K.esc(input) + '.</p>' : ''),
      actions: ['Look the domain up on <a href="' + icann(domain) + '" target="_blank" rel="noopener">ICANN Lookup</a>, which falls back to WHOIS where it can, or on the registry\u2019s own WHOIS page.', 'For expiry and status, the registrar account where the domain is managed is the most reliable source.'],
      docs: DOCS
    });
    if (window.KT_REP && ns.length) KT_REP.attach(sec, { domain: domain, mode: 'web' });
  }

  function notFound(domain, base, l) {
    var ns = liveNS(l);
    K.report(out, {
      status: ns.length ? 'warn' : 'info', title: K.esc(domain) + ' is not in the registry',
      summary: ns.length ? 'The registry\u2019s RDAP service has no record of it, yet DNS answers for it. That is unusual; the registry data may be lagging.' : 'The registry\u2019s RDAP service has no record of this domain. It is most likely not registered, so it may be available.',
      checks: [{ status: ns.length ? 'warn' : 'info', title: 'RDAP answered 404 Not Found', detail: 'Asked ' + K.esc(base) + '.' }, ns.length ? { status: 'info', title: 'Live DNS has name servers', detail: ns.map(K.esc).join(', ') } : { status: 'info', title: 'No name servers in live DNS', detail: l[0].ok ? K.esc(l[0].rcodeName) : '' }],
      body: dnsBody(l),
      explain: '<p>A 404 from the registry means it holds no registration under that name. A domain deleted in the last few days, or one reserved by the registry, can also look like this.</p>',
      actions: ['Check the spelling.', 'If you want the domain, check its availability at any registrar.'],
      docs: DOCS
    });
  }
})();
