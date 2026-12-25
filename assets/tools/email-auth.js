/* Email Authentication Checker: MX, SPF (with lookup counting), DMARC, DKIM, BIMI, MTA-STS and TLS-RPT over DoH. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var SELECTORS = ['google', 'selector1', 'selector2', 'k1', 'k2', 'default', 'dkim', 'mail', 's1', 's2', 'mxvault', 'fm1', 'fm2', 'fm3', 'zoho', 'protonmail', 'protonmail2', 'protonmail3', 'mandrill', 'smtp', 'everlytickey1', 'cm'];
  var DOCS = [
    { t: 'RFC 7208: Sender Policy Framework (SPF)', u: 'https://www.rfc-editor.org/rfc/rfc7208' },
    { t: 'RFC 7489: DMARC', u: 'https://www.rfc-editor.org/rfc/rfc7489' },
    { t: 'RFC 6376: DKIM signatures', u: 'https://www.rfc-editor.org/rfc/rfc6376' },
    { t: 'RFC 8301: DKIM key sizes and algorithms', u: 'https://www.rfc-editor.org/rfc/rfc8301' },
    { t: 'RFC 8461: MTA-STS', u: 'https://www.rfc-editor.org/rfc/rfc8461' },
    { t: 'RFC 8460: SMTP TLS Reporting', u: 'https://www.rfc-editor.org/rfc/rfc8460' },
    { t: 'RFC 7505: Null MX', u: 'https://www.rfc-editor.org/rfc/rfc7505' }
  ];
  var LIMIT = 10, VOID_LIMIT = 2;

  /* ---------- small DNS helpers ---------- */
  function txtAt(name) {
    return K.dns(name, 'TXT').then(function (r) {
      return { ok: r.ok, error: r.error, rcode: r.rcodeName, recs: K.only(r, 'TXT').map(function (a) { return K.txt(a.data); }),
        cname: r.answers.filter(function (a) { return a.type === 'CNAME'; }).map(function (a) { return a.data.replace(/\.$/, ''); }) };
    });
  }
  function hasAddress(name) {
    return Promise.all([K.dns(name, 'A'), K.dns(name, 'AAAA')]).then(function (r) {
      return { ok: r[0].ok || r[1].ok, n: K.only(r[0], 'A').length + K.only(r[1], 'AAAA').length,
        cname: r[0].answers.some(function (a) { return a.type === 'CNAME'; }), nx: r[0].rcodeName === 'NXDOMAIN' };
    });
  }
  function tags(s) {
    var o = {}, bad = [];
    String(s).split(';').forEach(function (p) {
      p = p.trim(); if (!p) return;
      var i = p.indexOf('=');
      if (i < 1) { bad.push(p); return; }
      o[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim();
    });
    o._bad = bad; return o;
  }
  var isSpf = function (t) { return /^v=spf1(\s|$)/i.test(t); };
  var mono = function (s) { return '<code>' + esc(s) + '</code>'; };

  /* ---------- SPF: parse and walk the include tree ---------- */
  var MECH = /^(all|include|a|mx|ptr|ip4|ip6|exists)$/;
  function parseTerm(term) {
    var q = '+', rest = term;
    if ('+-~?'.indexOf(term[0]) > -1) { q = term[0]; rest = term.slice(1); }
    var mod = /^([a-z][a-z0-9_.-]*)=(.*)$/i.exec(rest);
    if (mod) return { mod: mod[1].toLowerCase(), value: mod[2], raw: term };
    var m = /^([a-z0-9]+)(?::([^/]*))?(\/.*)?$/i.exec(rest);
    if (!m) return { bad: true, raw: term };
    return { q: q, name: m[1].toLowerCase(), arg: m[2], cidr: m[3], raw: term, colon: rest.indexOf(':') > -1 };
  }
  function validIp(kind, arg, cidr) {
    if (!arg) return false;
    var bits = cidr ? /^\/(\d{1,3})$/.exec(cidr) : null;
    if (cidr && !bits) return false;
    if (kind === 'ip4') return K.isIPv4(arg) && (!bits || +bits[1] <= 32);
    return K.isIPv6(arg) && (!bits || +bits[1] <= 128);
  }
  function validDomainSpec(d) { return d && (/%\{/.test(d) || !K.normalizeHost(d).error); }

  /* walk(domain, record, st, path) -> node; st collects totals and problems */
  function walk(domain, record, st, path, via) {
    var node = { domain: domain, record: record, via: via, kids: [], notes: [], cost: 0, all: null };
    var terms = record.trim().split(/\s+/).slice(1), jobs = [], redirect = null, seenAll = false, exp = 0;
    terms.forEach(function (t) {
      var p = parseTerm(t);
      if (seenAll && !p.mod) { node.notes.push(['warn', mono(t) + ' comes after "all" and is never evaluated.']); }
      if (p.bad || (!p.mod && !MECH.test(p.name))) { st.perm.push(mono(t) + ' in ' + esc(domain) + ' is not a valid SPF term.'); return; }
      if (p.mod) {
        if (p.mod === 'redirect') { if (redirect) st.perm.push('More than one redirect= in ' + esc(domain) + '.'); redirect = p.value; }
        else if (p.mod === 'exp') { if (++exp > 1) st.perm.push('More than one exp= in ' + esc(domain) + '.'); }
        else node.notes.push(['info', 'Unknown modifier ' + mono(t) + ' is ignored by receivers.']);
        return;
      }
      var n = p.name;
      if (n === 'all') {
        if (p.arg !== undefined || p.cidr) { st.perm.push(mono(t) + ' takes no value.'); return; }
        seenAll = true; node.all = p.q; return;
      }
      if (n === 'ip4' || n === 'ip6') { if (!validIp(n, p.arg, p.cidr)) st.perm.push(mono(t) + ' in ' + esc(domain) + ' is not a valid address or range.'); return; }
      if ((n === 'include' || n === 'exists') && !p.arg) { st.perm.push(mono(t) + ' needs a domain after the colon.'); return; }
      if (p.colon && !validDomainSpec(p.arg)) { st.perm.push(mono(t) + ' in ' + esc(domain) + ' has an invalid domain.'); return; }
      node.cost++; st.lookups++;
      if (n === 'ptr') st.ptr.push(domain);
      var target = p.arg || domain;
      if (/%\{/.test(target)) { node.notes.push(['info', mono(t) + ' uses macros, which depend on the sending server; not expanded here.']); return; }
      if (n === 'include') jobs.push(child(target, st, path, 'include:' + target, node, true));
      else if (n === 'a' || n === 'exists') jobs.push(hasAddress(target).then(function (r) { if (r.ok && !r.n) { st.voids++; node.notes.push([n === 'exists' ? 'info' : 'warn', mono(t) + ' finds no address (a void lookup).']); } }));
      else if (n === 'mx') jobs.push(K.dns(target, 'MX').then(function (r) {
        var mx = K.only(r, 'MX');
        if (r.ok && !mx.length) { st.voids++; node.notes.push(['warn', mono(t) + ' finds no MX records (a void lookup).']); }
        if (mx.length > 10) st.perm.push(mono(t) + ' returns more than 10 MX hosts, which is a permanent error.');
      }));
    });
    if (redirect) {
      if (seenAll) node.notes.push(['info', 'redirect= is ignored because the record has an "all" mechanism.']);
      else if (/%\{/.test(redirect)) node.notes.push(['info', 'redirect= uses macros; not expanded here.']);
      else { node.cost++; st.lookups++; jobs.push(child(redirect, st, path, 'redirect=' + redirect, node, false)); }
    }
    return Promise.all(jobs).then(function () { return node; });
  }
  function child(target, st, path, via, parent, isInclude) {
    target = target.toLowerCase().replace(/\.$/, '');
    var slot = { domain: target, via: via, kids: [], notes: [], cost: 0 };   /* keeps the tree in record order */
    parent.kids.push(slot);
    if (path.indexOf(target) > -1) { st.perm.push('Loop: ' + esc(target) + ' includes itself.'); slot.error = 'loop, not followed'; return Promise.resolve(); }
    if (path.length > 10 || st.lookups > 40) { st.truncated = true; slot.error = 'not followed'; return Promise.resolve(); }
    return txtAt(target).then(function (r) {
      var recs = r.recs.filter(isSpf);
      if (!r.ok) { slot.error = 'lookup failed'; st.errors++; return; }
      if (!recs.length) {
        st.voids++; slot.error = 'no SPF record';
        st.perm.push(esc(via) + ' points to a name with no SPF record' + (isInclude ? ' (receivers treat this as a permanent error).' : '.'));
        return;
      }
      if (recs.length > 1) st.perm.push(esc(target) + ' has ' + recs.length + ' SPF records; only one is allowed.');
      return walk(target, recs[0], st, path.concat(target), via).then(function (n) {
        if (!isInclude) parent.redirectAll = finalAll(n);
        var i = parent.kids.indexOf(slot); parent.kids[i] = n;
      });
    });
  }
  function finalAll(n) { return n.all || n.redirectAll || null; }
  function treeText(n, depth) {
    var pad = new Array(depth + 1).join('    '), lines = [];
    lines.push(pad + (n.via ? n.via : n.domain) + (n.cost ? '   [' + n.cost + ' lookup' + (n.cost > 1 ? 's' : '') + ']' : ''));
    lines.push(pad + '  ' + (n.error ? '(' + n.error + ')' : n.record));
    (n.kids || []).forEach(function (k) { lines = lines.concat(treeText(k, depth + 1)); });
    return lines;
  }
  function collectNotes(n, acc) { (n.notes || []).forEach(function (x) { acc.push(x); }); (n.kids || []).forEach(function (k) { collectNotes(k, acc); }); return acc; }
  function topIncludes(record) {
    var o = { inc: [], ip4: [], ip6: [], a: false, mx: false, all: '' };
    record.trim().split(/\s+/).slice(1).forEach(function (t) {
      var p = parseTerm(t); if (p.bad || p.mod) return;
      if (p.name === 'include' && p.arg) o.inc.push(p.arg);
      if (p.name === 'ip4' && p.arg) o.ip4.push(p.arg + (p.cidr || ''));
      if (p.name === 'ip6' && p.arg) o.ip6.push(p.arg + (p.cidr || ''));
      if (p.name === 'a' && !p.arg) o.a = true;
      if (p.name === 'mx' && !p.arg) o.mx = true;
      if (p.name === 'all') o.all = p.q;
    });
    return o;
  }

  /* ---------- DKIM key size from the DER public key ---------- */
  function rsaBits(b64) {
    var b;
    try { b = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); }); } catch (e) { return { bits: 0, bad: true }; }
    var i = 0;
    function hdr() {
      if (i + 2 > b.length) throw new Error('short');
      var tag = b[i++], len = b[i++];
      if (len & 0x80) { var n = len & 0x7f; len = 0; while (n--) len = len * 256 + b[i++]; }
      return { tag: tag, len: len, start: i };
    }
    try {
      var h = hdr(); if (h.tag !== 0x30) throw 0;
      h = hdr();
      if (h.tag === 0x30) { i = h.start + h.len; h = hdr(); if (h.tag !== 0x03) throw 0; i++; h = hdr(); if (h.tag !== 0x30) throw 0; h = hdr(); }
      if (h.tag !== 0x02) throw 0;
      var s = h.start, len = h.len;
      while (len > 0 && b[s] === 0) { s++; len--; }
      if (!len || s >= b.length) throw 0;
      return { bits: (len - 1) * 8 + Math.floor(Math.log2(b[s])) + 1 };
    } catch (e) {
      /* fall back to an estimate from the size of the key blob */
      return { bits: b.length > 500 ? 4096 : b.length > 250 ? 2048 : b.length > 130 ? 1024 : b.length > 60 ? 512 : 0, est: true };
    }
  }

  /* ---------- the run ---------- */
  K.bindForm(form, function (v) {
    var n = K.normalizeHost(v.q);
    if (n.error) { K.fieldError(form, n.error, 'q'); return; }
    var sels = String(v.sel || '').split(/[\s,;]+/).map(function (s) { return s.trim().toLowerCase().replace(/\._domainkey.*$/, ''); }).filter(Boolean);
    if (sels.some(function (s) { return !/^[a-z0-9_][a-z0-9_.-]*$/.test(s); })) { K.fieldError(form, 'Selectors may only contain letters, digits, dots, dashes and underscores.', 'sel'); return; }
    K.fieldError(form, '');
    var host = n.host, apex = K.apexGuess(host), probing = !sels.length;
    if (probing) sels = SELECTORS;
    K.busy(out, 'Checking the email records of ' + host + '\u2026');

    return Promise.all([
      K.dns(host, 'MX'), txtAt(host), txtAt('_dmarc.' + host), txtAt('default._bimi.' + host),
      txtAt('_mta-sts.' + host), txtAt('_smtp._tls.' + host),
      Promise.all(sels.map(function (s) { return txtAt(s + '._domainkey.' + host).then(function (r) { r.sel = s; return r; }); }))
    ]).then(function (r) {
      var mxR = r[0], spfR = r[1];
      if (!mxR.ok && !spfR.ok) { K.error(out, 'The DNS service could not be reached. Check your connection and try again. ' + esc(mxR.error || '')); return; }
      if (mxR.rcodeName === 'NXDOMAIN') {
        K.report(out, { status: 'fail', title: host + ' does not exist in DNS', summary: 'The resolver answered NXDOMAIN, so the domain has no records at all.',
          checks: [{ status: 'fail', title: 'NXDOMAIN', detail: 'Check the spelling, or whether the domain is registered.' }],
          actions: ['Check the spelling.', 'Look up the registration with the <a href="/tools/domain-lookup/?q=' + encodeURIComponent(apex) + '">Domain Registration Lookup</a>.'], docs: DOCS });
        return;
      }
      var ctx = { host: host, apex: apex, checks: [], parts: {}, actions: [], probing: probing };
      return Promise.all([doMX(ctx, mxR), doSPF(ctx, spfR), doDMARC(ctx, r[2])]).then(function () {
        return Promise.all([doDKIM(ctx, r[6]), doBIMI(ctx, r[3]), doMTASTS(ctx, r[4], r[0]), doTLSRPT(ctx, r[5])]);
      }).then(function () { finish(ctx); });
    });
  });

  function add(ctx, area, status, title, detail) { ctx.checks.push({ area: area, status: status, title: '<span class="ea-area">' + area + '</span> ' + title, detail: detail }); }

  /* MX */
  function doMX(ctx, res) {
    var mx = K.only(res, 'MX').map(function (a) { var p = a.data.split(/\s+/); return { pref: +p[0], host: (p[1] || '').replace(/\.$/, '').toLowerCase() }; })
      .sort(function (a, b) { return a.pref - b.pref; });
    ctx.mx = mx; ctx.nullMx = mx.length === 1 && !mx[0].host;
    if (!res.ok) { add(ctx, 'MX', 'warn', 'Could not look up MX records', esc(res.error)); return; }
    if (ctx.nullMx) { add(ctx, 'MX', 'info', 'Null MX: the domain says it accepts no email', mono('0 .') + ' (RFC 7505). Fine for a domain that never receives mail.'); ctx.parts.MX = (ctx.parts.MX || '') + '<h3>MX</h3><p>Null MX record: this domain does not receive email.</p>'; return; }
    if (!mx.length) {
      return hasAddress(ctx.host).then(function (a) {
        if (a.n) add(ctx, 'MX', 'warn', 'No MX records', 'Senders fall back to the domain\u2019s A/AAAA record ("implicit MX"), which is rarely a mail server.');
        else add(ctx, 'MX', 'fail', 'No MX records', 'The domain cannot receive email.');
        ctx.actions.push('If the domain should receive email, add the MX records your email provider gives you. If it never receives email, publish a null MX: ' + mono('MX 0 .') + '.');
        ctx.parts.MX = (ctx.parts.MX || '') + '<h3>MX</h3><p>No MX records.</p>';
      });
    }
    if (mx.some(function (m) { return !m.host; })) add(ctx, 'MX', 'fail', 'A null MX is mixed with other MX records', 'A null MX (' + mono('0 .') + ') must be the only MX record.');
    var list = mx.filter(function (m) { return m.host; }).slice(0, 8);
    return Promise.all(list.map(function (m) { return K.isIP(m.host) ? Promise.resolve({ ip: true }) : hasAddress(m.host); })).then(function (rs) {
      var rows = [], bad = 0, alias = 0;
      list.forEach(function (m, i) {
        var s = rs[i], st = s.ip ? 'IP address, not a host name' : !s.n ? 'Does not resolve' : s.cname ? 'Resolves via CNAME' : 'Resolves';
        if (s.ip || !s.n) bad++; else if (s.cname) alias++;
        rows.push([{ cls: 'num', html: String(m.pref) }, { cls: 'mono', html: esc(m.host) }, esc(st)]);
      });
      if (bad) { add(ctx, 'MX', 'fail', bad + ' MX host' + (bad > 1 ? 's do' : ' does') + ' not resolve to an address', 'Senders that pick ' + (bad > 1 ? 'them' : 'it') + ' will fail or retry.'); ctx.actions.push('Fix or remove the MX hosts that don\u2019t resolve: each MX must name a host with an A or AAAA record.'); }
      else add(ctx, 'MX', 'ok', mx.length + ' MX record' + (mx.length > 1 ? 's' : '') + ', all resolving', esc(list.map(function (m) { return m.host; }).join(', ')));
      if (alias) add(ctx, 'MX', 'warn', 'An MX host is a CNAME', 'RFC 5321 requires MX targets to be host names with addresses, not aliases. Most senders cope, some don\u2019t.');
      ctx.parts.MX = (ctx.parts.MX || '') + '<h3>MX</h3>' + K.table(['Priority', 'Host', 'Status'], rows, { label: 'MX records' });
    });
  }

  /* SPF */
  function doSPF(ctx, res) {
    var recs = res.recs.filter(isSpf), link = '/tools/spf-builder/?d=' + encodeURIComponent(ctx.host);
    ctx.spf = null;
    if (!res.ok) { add(ctx, 'SPF', 'warn', 'Could not look up TXT records', esc(res.error)); return; }
    if (!recs.length) {
      add(ctx, 'SPF', 'fail', 'No SPF record', 'Receivers can\u2019t tell which servers may send for ' + esc(ctx.host) + '.');
      ctx.actions.push(ctx.nullMx ? 'This domain receives no mail; if it sends none either, publish ' + mono('v=spf1 -all') + ' as a TXT record.' : 'Publish one SPF TXT record. <a href="' + link + '">Build it in the SPF Record Builder</a>.');
      ctx.parts.SPF = '<h3>SPF</h3><p>No ' + mono('v=spf1') + ' TXT record at ' + esc(ctx.host) + '.</p>';
      return;
    }
    if (recs.length > 1) {
      add(ctx, 'SPF', 'fail', recs.length + ' SPF records found', 'Only one is allowed. With two or more, every receiver returns a permanent error and SPF fails.');
      ctx.actions.push('Merge the ' + recs.length + ' SPF records into one (combine their mechanisms, keep a single "all" at the end) and delete the others.');
    }
    var rec = recs[0], st = { lookups: 0, voids: 0, perm: [], ptr: [], errors: 0 };
    ctx.spf = rec;
    return walk(ctx.host, rec, st, [ctx.host]).then(function (root) {
      var fa = finalAll(root), notes = collectNotes(root, []);
      if (st.perm.length) { add(ctx, 'SPF', 'fail', 'SPF errors that cause a permanent error (permerror)', st.perm.join('<br>')); ctx.actions.push('Fix the SPF errors listed above: while any of them remains, receivers treat SPF as a permanent error and it never passes.'); }
      var lk = st.lookups + ' of ' + LIMIT + ' DNS lookups';
      if (st.lookups > LIMIT) {
        add(ctx, 'SPF', 'fail', 'Too many DNS lookups: ' + lk, 'Receivers stop at 10 and return a permanent error, so SPF fails even for legitimate mail.');
        ctx.actions.push('Cut SPF lookups to 10 or fewer: remove includes for services you no longer use, replace ' + mono('a') + '/' + mono('mx') + ' with ' + mono('ip4:') + ' ranges where they are stable, or move a sender to its own subdomain. <a href="' + spfLink(ctx, rec) + '">Rework it in the SPF Record Builder</a>.');
      } else add(ctx, 'SPF', st.lookups >= 9 ? 'warn' : 'ok', 'SPF record found, ' + lk, st.lookups >= 9 ? 'Close to the limit: one more include will break it.' : 'Within the limit of 10.');
      if (st.voids > VOID_LIMIT) add(ctx, 'SPF', 'fail', st.voids + ' void lookups (limit ' + VOID_LIMIT + ')', 'Names that return no answer count as void lookups; more than two is a permanent error.');
      else if (st.voids) add(ctx, 'SPF', 'warn', st.voids + ' void lookup' + (st.voids > 1 ? 's' : ''), 'A mechanism points at a name with no records. Remove it if the service is no longer used.');
      if (st.ptr.length) { add(ctx, 'SPF', 'warn', 'Uses the ' + mono('ptr') + ' mechanism', 'RFC 7208 says not to use it: it is slow and unreliable, and some receivers ignore it.'); ctx.actions.push('Replace ' + mono('ptr') + ' with ' + mono('ip4:') + '/' + mono('ip6:') + ' ranges or an ' + mono('include:') + '.'); }
      if (st.truncated) add(ctx, 'SPF', 'warn', 'The include tree is very deep and was not followed to the end', 'The count above is a minimum.');
      if (st.errors) add(ctx, 'SPF', 'warn', 'Some includes could not be looked up', 'The lookup count may be incomplete.');
      if (fa === '+') { add(ctx, 'SPF', 'fail', 'Ends with ' + mono('+all'), 'This allows every server on the internet to send as ' + esc(ctx.host) + '.'); ctx.actions.push('Change ' + mono('+all') + ' to ' + mono('~all') + ' or ' + mono('-all') + ' right away.'); }
      else if (fa === '?') add(ctx, 'SPF', 'warn', 'Ends with ' + mono('?all') + ' (neutral)', 'Unlisted servers are not marked as failing, so SPF gives little protection.');
      else if (!fa) add(ctx, 'SPF', 'warn', 'No "all" mechanism', 'Without it the default result for unlisted servers is neutral. End the record with ' + mono('~all') + ' or ' + mono('-all') + '.');
      else add(ctx, 'SPF', 'ok', 'Final qualifier: ' + mono(fa + 'all'), fa === '-' ? 'Hard fail for unlisted servers.' : 'Soft fail for unlisted servers. Common and safe while DMARC handles enforcement.');
      notes.filter(function (x) { return x[0] === 'warn'; }).forEach(function (x) { add(ctx, 'SPF', 'warn', x[1]); });
      ctx.spfLookups = st.lookups;
      ctx.parts.SPF = '<h3>SPF</h3>' + K.code(rec, { wrap: true, label: 'SPF record' })
        + '<p>Expanded tree (' + lk + ', ' + st.voids + ' void):</p>' + K.code(treeText(root, 0).join('\n'), { wrap: true, label: 'SPF include tree' });
      var info = notes.filter(function (x) { return x[0] === 'info'; });
      if (info.length) ctx.parts.SPF += '<ul>' + info.map(function (x) { return '<li>' + x[1] + '</li>'; }).join('') + '</ul>';
    });
  }
  function spfLink(ctx, rec) {
    var o = topIncludes(rec), p = new URLSearchParams();
    p.set('d', ctx.host);
    if (o.inc.length) p.set('inc', o.inc.join(', '));
    if (o.ip4.length) p.set('ip4', o.ip4.join(', '));
    if (o.ip6.length) p.set('ip6', o.ip6.join(', '));
    if (o.a) p.set('a', '1');
    if (o.mx) p.set('mx', '1');
    p.set('all', o.all === '-' ? '-all' : '~all');
    return '/tools/spf-builder/?' + p.toString();
  }

  /* DMARC */
  function doDMARC(ctx, res) {
    var where = '_dmarc.' + ctx.host;
    var pick = function (r) { return r.recs.filter(function (t) { return /^v\s*=\s*DMARC1\s*(;|$)/i.test(t); }); };
    var p = Promise.resolve(res);
    if (res.ok && !pick(res).length && ctx.apex !== ctx.host) {
      p = txtAt('_dmarc.' + ctx.apex).then(function (r2) { if (pick(r2).length) { where = '_dmarc.' + ctx.apex; ctx.dmarcInherited = true; return r2; } return res; });
    }
    return p.then(function (r) {
      var recs = pick(r), gen = '/tools/dmarc-generator/?d=' + encodeURIComponent(ctx.host);
      if (!r.ok) { add(ctx, 'DMARC', 'warn', 'Could not look up DMARC', esc(r.error)); return; }
      if (!recs.length) {
        add(ctx, 'DMARC', 'fail', 'No DMARC record', 'Without DMARC, receivers decide on their own what to do with spoofed mail, and large mailbox providers now expect bulk senders to have one.');
        ctx.actions.push('Publish a DMARC record at ' + mono('_dmarc.' + ctx.host) + ', starting with ' + mono('p=none') + ' and a report address. <a href="' + gen + '&amp;p=none">Build it in the DMARC Record Generator</a>.');
        ctx.parts.DMARC = '<h3>DMARC</h3><p>No ' + mono('v=DMARC1') + ' record at ' + esc(where) + '.</p>';
        return;
      }
      if (recs.length > 1) { add(ctx, 'DMARC', 'fail', recs.length + ' DMARC records found', 'With more than one, receivers ignore DMARC entirely.'); ctx.actions.push('Keep one DMARC record at ' + mono(where) + ' and delete the rest.'); }
      var rec = recs[0], t = tags(rec), pol = (t.p || '').toLowerCase(), sp = (t.sp || '').toLowerCase();
      ctx.dmarc = t;
      var bad = [];
      if (!/^v\s*=\s*DMARC1/i.test(rec)) bad.push('v=DMARC1 must come first.');
      if (!pol) bad.push('The required p= tag is missing.');
      else if (['none', 'quarantine', 'reject'].indexOf(pol) < 0) bad.push('p=' + esc(t.p) + ' is not a valid policy.');
      if (sp && ['none', 'quarantine', 'reject'].indexOf(sp) < 0) bad.push('sp=' + esc(t.sp) + ' is not a valid policy.');
      if (t.pct !== undefined && !(/^\d{1,3}$/.test(t.pct) && +t.pct <= 100)) bad.push('pct must be a whole number from 0 to 100.');
      ['adkim', 'aspf'].forEach(function (k) { if (t[k] !== undefined && !/^[rs]$/i.test(t[k])) bad.push(k + ' must be r or s.'); });
      if (t._bad.length) bad.push('Unreadable part: ' + esc(t._bad.join('; ')));
      if (bad.length) { add(ctx, 'DMARC', 'fail', 'The DMARC record has errors', bad.join('<br>')); ctx.actions.push('Correct the DMARC record (see the errors above). <a href="' + gen + '">The DMARC Record Generator</a> builds a valid one.'); }
      var gen2 = gen + (t.rua ? '&amp;rua=' + encodeURIComponent(t.rua.replace(/mailto:/gi, '').replace(/![^,]*/g, '')) : '');
      if (pol === 'none') {
        add(ctx, 'DMARC', 'warn', 'Policy ' + mono('p=none') + ': monitoring only', 'Spoofed mail is reported but not blocked.');
        ctx.actions.push('When the reports show all your real mail passing, move to ' + mono('p=quarantine') + ', then ' + mono('p=reject') + '. <a href="' + gen2 + '&amp;p=quarantine">Build the next step</a>.');
      } else if (pol) add(ctx, 'DMARC', 'ok', 'Policy ' + mono('p=' + pol), pol === 'reject' ? 'Mail failing DMARC is rejected.' : 'Mail failing DMARC goes to spam.');
      if (ctx.dmarcInherited) add(ctx, 'DMARC', 'info', 'Inherited from ' + esc(ctx.apex), 'No record at ' + mono('_dmarc.' + ctx.host) + ', so the organisational domain\u2019s policy applies' + (sp ? ' (its sp=' + esc(sp) + ')' : '') + '.');
      if (t.pct !== undefined && +t.pct < 100 && pol !== 'none') add(ctx, 'DMARC', 'warn', 'Applied to ' + esc(t.pct) + '% of failing mail', 'The rest is treated one policy level lower. Raise pct to 100 when you are confident.');
      if (sp === 'none' && pol !== 'none') add(ctx, 'DMARC', 'warn', 'Subdomains are not protected (' + mono('sp=none') + ')', 'Spoofed mail from made-up subdomains is not blocked.');
      var rua = uris(t.rua), ruf = uris(t.ruf);
      if (!rua.length) { add(ctx, 'DMARC', 'warn', 'No aggregate report address (rua)', 'You get no reports, so you can\u2019t see who sends as your domain.'); ctx.actions.push('Add ' + mono('rua=mailto:...') + ' to the DMARC record so you receive aggregate reports.'); }
      else add(ctx, 'DMARC', 'ok', 'Aggregate reports go to ' + esc(rua.join(', ')));
      ctx.parts.DMARC = '<h3>DMARC</h3>' + K.code(rec, { wrap: true, label: 'DMARC record' }) + K.kv([
        ['Found at', mono(where)], ['Policy (p)', esc(t.p || 'missing')], ['Subdomains (sp)', esc(t.sp || 'same as p')], ['Percentage (pct)', esc(t.pct || '100')],
        ['DKIM alignment (adkim)', t.adkim && /s/i.test(t.adkim) ? 'strict' : 'relaxed'], ['SPF alignment (aspf)', t.aspf && /s/i.test(t.aspf) ? 'strict' : 'relaxed'],
        ['Aggregate reports (rua)', esc(rua.join(', ') || 'none')], ['Failure reports (ruf)', esc(ruf.join(', ') || 'none')]
      ]);
      /* external report destinations need an authorisation record */
      var policyDomain = where.replace(/^_dmarc\./, ''), ext = [];
      rua.concat(ruf).forEach(function (u) {
        var m = /^mailto:[^@]+@([^!,\s]+)/i.exec(u); if (!m) return;
        var d = m[1].toLowerCase().replace(/\.$/, '');
        if (K.apexGuess(d) !== K.apexGuess(policyDomain) && ext.indexOf(d) < 0) ext.push(d);
      });
      return Promise.all(ext.map(function (d) {
        var name = policyDomain + '._report._dmarc.' + d;
        return txtAt(name).then(function (x) {
          if (!x.ok) return;
          if (x.recs.some(function (s) { return /^v\s*=\s*DMARC1/i.test(s); })) add(ctx, 'DMARC', 'ok', esc(d) + ' accepts reports for ' + esc(policyDomain), 'Authorisation record found at ' + mono(name) + '.');
          else {
            add(ctx, 'DMARC', 'warn', esc(d) + ' has not authorised reports for ' + esc(policyDomain), 'Receivers should not send reports to an outside domain unless ' + mono(name) + ' has a ' + mono('v=DMARC1') + ' TXT record.');
            ctx.actions.push('Ask the owner of ' + esc(d) + ' (your report service) to publish ' + mono(name) + ' TXT ' + mono('"v=DMARC1"') + ', or send reports to an address on your own domain.');
          }
        });
      }));
    });
  }
  function uris(s) { return s ? s.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : []; }

  /* DKIM */
  function doDKIM(ctx, list) {
    var found = [], rows = [];
    list.forEach(function (r) {
      var rec = r.recs.join('');
      if (!r.ok || !r.recs.length) return;
      var t = tags(rec);
      if (t.p === undefined && !/^v=DKIM1/i.test(rec)) return;
      found.push(r.sel);
      var p = (t.p || '').replace(/\s+/g, ''), k = (t.k || 'rsa').toLowerCase(), status, note;
      if (!p) { status = 'warn'; note = 'Revoked (empty p=)'; add(ctx, 'DKIM', 'info', 'Selector ' + mono(r.sel) + ' is revoked', 'The key is empty, which retires the selector. Fine if no service still signs with it.'); }
      else if (k === 'ed25519') { status = 'ok'; note = 'Ed25519 key'; add(ctx, 'DKIM', 'ok', 'Selector ' + mono(r.sel) + ': Ed25519 key', 'Not every receiver verifies Ed25519 yet, so it is usually published alongside an RSA key.'); }
      else if (k !== 'rsa') { status = 'fail'; note = 'Unknown key type ' + k; add(ctx, 'DKIM', 'fail', 'Selector ' + mono(r.sel) + ': unknown key type k=' + esc(k)); }
      else {
        var b = rsaBits(p), size = b.bits ? (b.est ? 'about ' : '') + b.bits + '-bit RSA' : 'unreadable key';
        note = size;
        if (b.bad || !b.bits) { status = 'fail'; add(ctx, 'DKIM', 'fail', 'Selector ' + mono(r.sel) + ': the key is not valid base64', 'Often caused by a key pasted with quotes or line breaks in the wrong place.'); }
        else if (b.bits < 1024) { status = 'fail'; add(ctx, 'DKIM', 'fail', 'Selector ' + mono(r.sel) + ': ' + size, 'RFC 8301 requires at least 1024 bits; receivers ignore shorter keys.'); }
        else if (b.bits < 2048) { status = 'warn'; add(ctx, 'DKIM', 'warn', 'Selector ' + mono(r.sel) + ': ' + size, 'Accepted, but 2048-bit keys are recommended (RFC 8301).'); ctx.actions.push('Rotate DKIM selector ' + mono(r.sel) + ' to a 2048-bit key in your email service, then publish the new key.'); }
        else { status = 'ok'; add(ctx, 'DKIM', 'ok', 'Selector ' + mono(r.sel) + ': ' + size); }
      }
      if (/(^|:)y(:|$)/i.test(t.t || '')) add(ctx, 'DKIM', 'info', 'Selector ' + mono(r.sel) + ' is in test mode (t=y)', 'Receivers may treat its signatures as unsigned.');
      if (t.h && !/sha256/i.test(t.h)) add(ctx, 'DKIM', 'warn', 'Selector ' + mono(r.sel) + ' allows only ' + esc(t.h), 'SHA-1 is no longer accepted for DKIM (RFC 8301).');
      rows.push([{ cls: 'mono', html: esc(r.sel) }, esc(note), r.cname.length ? { cls: 'mono', html: 'CNAME \u2192 ' + esc(r.cname[r.cname.length - 1]) } : 'TXT']);
    });
    ctx.dkimFound = found.length;
    if (!found.length) {
      add(ctx, 'DKIM', 'warn', ctx.probing ? 'No DKIM key found among ' + list.length + ' common selectors' : 'No DKIM key at the selector' + (list.length > 1 ? 's' : '') + ' you entered',
        'This does not prove DKIM is missing: each service picks its own selector name. Look for "s=" in the DKIM-Signature header of a message you sent.');
      ctx.actions.push('Find your DKIM selector in a sent message\u2019s headers (the <a href="/tools/email-headers/">Email Header Analyzer</a> shows it) and check it here. If your email service offers DKIM, switch it on and publish the key it gives you.');
      ctx.parts.DKIM = '<h3>DKIM</h3><p>Tried: ' + esc(list.map(function (r) { return r.sel; }).join(', ')) + '.</p>';
      return;
    }
    ctx.parts.DKIM = '<h3>DKIM</h3>' + K.table(['Selector', 'Key', 'Published as'], rows, { label: 'DKIM selectors' });
  }

  /* BIMI */
  function doBIMI(ctx, res) {
    var rec = res.recs.filter(function (t) { return /^v=BIMI1/i.test(t); })[0];
    if (!rec) { add(ctx, 'BIMI', 'info', 'No BIMI record', 'Optional. BIMI shows your logo in supporting inboxes once DMARC is enforced.'); return; }
    var t = tags(rec);
    if (!t.l) { add(ctx, 'BIMI', 'info', 'BIMI record with no logo', 'A record without l= declines BIMI: no logo is shown.'); return; }
    var enforced = ctx.dmarc && /^(quarantine|reject)$/i.test(ctx.dmarc.p || '') && (!ctx.dmarc.pct || +ctx.dmarc.pct === 100);
    add(ctx, 'BIMI', enforced ? 'ok' : 'warn', 'BIMI record found', 'Logo: ' + esc(t.l) + '. ' + (t.a ? 'Certificate: ' + esc(t.a) + '.' : 'No certificate (a=); some inboxes, Gmail included, require one.')
      + (enforced ? '' : ' BIMI needs DMARC at quarantine or reject (pct=100) to be used.'));
  }

  /* MTA-STS */
  function doMTASTS(ctx, res) {
    var rec = res.recs.filter(function (t) { return /^v=STSv1/i.test(t); })[0];
    if (!rec) { add(ctx, 'MTA-STS', 'info', 'No MTA-STS record', 'Optional. MTA-STS makes sending servers insist on TLS when delivering to you.'); return; }
    var t = tags(rec), url = 'https://mta-sts.' + ctx.host + '/.well-known/mta-sts.txt';
    if (!t.id) add(ctx, 'MTA-STS', 'fail', 'The MTA-STS record has no id=', 'Senders use id= to notice policy changes.');
    return hasAddress('mta-sts.' + ctx.host).then(function (a) {
      if (!a.n) { add(ctx, 'MTA-STS', 'fail', 'mta-sts.' + esc(ctx.host) + ' does not resolve', 'The TXT record exists but the policy host does not, so senders can\u2019t fetch the policy.'); ctx.actions.push('Publish the MTA-STS policy at ' + mono(url) + ' (HTTPS with a valid certificate), or remove the ' + mono('_mta-sts') + ' TXT record.'); return; }
      var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 6000);
      return fetch(url, { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (body) {
        var mode = (/^mode:\s*(\S+)/mi.exec(body) || [])[1] || '?', mx = (body.match(/^mx:\s*(\S+)/gmi) || []).map(function (l) { return l.replace(/^mx:\s*/i, '').toLowerCase(); });
        var miss = (ctx.mx || []).filter(function (m) { return m.host && !mx.some(function (p) { return p === m.host || (p.indexOf('*.') === 0 && m.host.slice(m.host.indexOf('.') + 1) === p.slice(2)); }); });
        add(ctx, 'MTA-STS', miss.length ? 'fail' : mode === 'enforce' ? 'ok' : 'info', 'MTA-STS policy: mode ' + esc(mode), miss.length ? 'These MX hosts are not in the policy: ' + esc(miss.map(function (m) { return m.host; }).join(', ')) + '. In enforce mode, senders will refuse to deliver to them.' : 'The policy lists ' + mx.length + ' MX pattern' + (mx.length === 1 ? '' : 's') + '.');
        ctx.parts.STS = '<h3>MTA-STS policy</h3>' + K.code(body.trim(), { label: 'MTA-STS policy' });
      }).catch(function () {
        /* CORS blocks reading it; an opaque request still tells us whether the server answers over HTTPS */
        var open = ' Open <a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a> to check it lists all your MX hosts.';
        return fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ctrl.signal }).then(function () {
          add(ctx, 'MTA-STS', 'info', 'MTA-STS record found (id=' + esc(t.id || '?') + ')', 'The policy server answers over HTTPS, but browsers don\u2019t let this page read the file (no CORS headers).' + open);
        }, function () {
          add(ctx, 'MTA-STS', 'warn', 'MTA-STS record found, but the policy server could not be reached over HTTPS', 'Senders need a valid certificate for mta-sts.' + esc(ctx.host) + '. This can also be a browser or network block, so check it yourself.' + open);
        });
      }).finally(function () { clearTimeout(timer); });
    });
  }

  /* TLS-RPT */
  function doTLSRPT(ctx, res) {
    var rec = res.recs.filter(function (t) { return /^v=TLSRPTv1/i.test(t); })[0];
    if (!rec) { add(ctx, 'TLS-RPT', 'info', 'No TLS-RPT record', 'Optional. It asks senders to report TLS delivery problems; useful alongside MTA-STS.'); return; }
    var t = tags(rec);
    add(ctx, 'TLS-RPT', t.rua ? 'ok' : 'fail', t.rua ? 'TLS reports go to ' + esc(t.rua) : 'TLS-RPT record has no rua=', t.rua ? '' : 'Add rua=mailto:... so reports have somewhere to go.');
  }

  /* overall */
  function finish(ctx) {
    var rank = { fail: 3, warn: 2, ok: 1, info: 0 }, core = ctx.checks.filter(function (c) { return /^(MX|SPF|DMARC|DKIM)$/.test(c.area); });
    var worst = core.reduce(function (w, c) { return rank[c.status] > rank[w] ? c.status : w; }, 'ok');
    var nFail = ctx.checks.filter(function (c) { return c.status === 'fail'; }).length, nWarn = ctx.checks.filter(function (c) { return c.status === 'warn'; }).length;
    var order = ['MX', 'SPF', 'DMARC', 'DKIM', 'BIMI', 'MTA-STS', 'TLS-RPT'];
    var checks = ctx.checks.slice().sort(function (a, b) { return order.indexOf(a.area) - order.indexOf(b.area) || rank[b.status] - rank[a.status]; });
    var title = worst === 'fail' ? ctx.host + ': email authentication has problems' : worst === 'warn' ? ctx.host + ': mostly set up, with things to improve' : ctx.host + ': SPF, DKIM and DMARC look good';
    var sec = K.report(out, {
      status: worst, title: esc(title),
      summary: nFail + ' problem' + (nFail === 1 ? '' : 's') + ' and ' + nWarn + ' warning' + (nWarn === 1 ? '' : 's') + '. SPF: ' + (ctx.spf ? ctx.spfLookups + '/10 lookups' : 'missing') + '; DMARC: ' + (ctx.dmarc ? 'p=' + esc(ctx.dmarc.p || '?') : 'missing') + '; DKIM: ' + (ctx.dkimFound ? ctx.dkimFound + ' selector' + (ctx.dkimFound > 1 ? 's' : '') + ' found' : 'none found') + '.',
      checks: checks, body: ['MX', 'SPF', 'DMARC', 'DKIM', 'STS'].map(function (k) { return ctx.parts[k] || ''; }).join(''),
      explain: '<p>SPF lists the servers allowed to send for the domain in the envelope sender (Return-Path). DKIM signs each message with a key published in DNS. DMARC passes when either one passes <em>and</em> its domain matches the visible From domain ("alignment"), and tells receivers what to do when neither does: nothing (<code>none</code>), spam folder (<code>quarantine</code>) or refuse (<code>reject</code>).</p>'
        + '<p>Results come from Cloudflare\u2019s public resolver and reflect what it has cached; a record you just changed may take up to its TTL to show.</p>',
      actions: ctx.actions.length ? ctx.actions : ['Nothing urgent. Keep an eye on DMARC aggregate reports for unknown senders, and re-check after adding a new email service.'],
      docs: DOCS
    });
    if (window.KT_REP) KT_REP.attach(sec, { domain: ctx.host, mode: 'mail' });
  }
})();
