/* Certificate and CSR Decoder: a small DER/ASN.1 reader for PEM certificates, chains and CSRs, all in the browser. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var DOCS = [
    { t: 'RFC 5280: X.509 certificate profile', u: 'https://www.rfc-editor.org/rfc/rfc5280' },
    { t: 'RFC 2986: PKCS #10 certificate requests', u: 'https://www.rfc-editor.org/rfc/rfc2986' },
    { t: 'MDN: Transport Layer Security', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Transport_Layer_Security' }
  ];
  /* Self-signed test certificate made with openssl for this page (CN=example.com). Not issued by any CA. */
  var SAMPLE = '-----BEGIN CERTIFICATE-----\nMIIDNjCCAh6gAwIBAgIUGCfnCoBhsslgz8lra/Lzb3iiaukwDQYJKoZIhvcNAQEL\nBQAwFjEUMBIGA1UEAwwLZXhhbXBsZS5jb20wHhcNMjYxMjIxMjE1NzE0WhcNMjcx\nMjIxMjE1NzE0WjAWMRQwEgYDVQQDDAtleGFtcGxlLmNvbTCCASIwDQYJKoZIhvcN\nAQEBBQADggEPADCCAQoCggEBANMV2dSxyB0aDsgs5Ld9BihjI3ZXmC6Gv7WDdnGL\no1CtXj9oxs7EfFotUy3zxlqMSAGxjKCejueBzF/Z5vVuL7dztWQFlAJhlgsutYOr\nrcgxFFtT4evWSeZvJTYmcwl3AENLQB+RLWMZDw/sydYgs+G3c0PEJmZ6K1ijThlh\nBGlgP8PWc6u+UkyJSAGL1jBgysSzCM9ZwebLa8Cr71f4s0gF9uxqYayqAONCTVta\nuaRfS1R47E3xfaIkqVnM115ZrkIBIawMs6ZxPfauOc56l9sH2iDrN/L6V355M9Rn\nalaXXrOf9TNDS+vBd8kbMTKF5V8pRxZlI113b1meR1sVvoUCAwEAAaN8MHowHQYD\nVR0OBBYEFEGy3m9pm2+dIaZnUg5P0zifagjDMB8GA1UdIwQYMBaAFEGy3m9pm2+d\nIaZnUg5P0zifagjDMA8GA1UdEwEB/wQFMAMBAf8wJwYDVR0RBCAwHoILZXhhbXBs\nZS5jb22CD3d3dy5leGFtcGxlLmNvbTANBgkqhkiG9w0BAQsFAAOCAQEAR1CIAuAT\n6rMGBPDheYCkQhjxXQxGDQBT0EaskFIQlTd2HL7skzfopVmQIcp+osQilvm4lCvT\nMwHTpskHQ/x3/zoNm1aVbSuicA3PPKamxplm4Xxq0Z6SnvlUxXVsgjZn4Z/7HM6s\nM5gNaBvI9RKLkmWH8hak2ZiFi/RfPMaOgC6p99cqxjQ/dNlRLFaTKbNys+rsFddf\nxRKeC5t1xbr3vSZYAZ0YcHDAZ/ON4C2Ws5qeKUNLZliJ70h1xUqm30USpE8XX7HT\ndE4yg4kB7ZMV1575+v1nf1HrF71S4JTyBdmhy1Ss55iHSHohbFBcswSZgVxeZ7FL\nSuwXloOrzfW60A==\n-----END CERTIFICATE-----';

  var OID = {
    '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.5': 'serialNumber',
    '2.5.4.15': 'businessCategory', '2.5.4.97': 'organizationIdentifier', '1.2.840.113549.1.9.1': 'emailAddress',
    '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC', '2.5.4.9': 'street', '2.5.4.17': 'postalCode',
    '1.2.840.113549.1.1.1': 'RSA', '1.2.840.10045.2.1': 'EC', '1.3.101.112': 'Ed25519', '1.3.101.113': 'Ed448',
    '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521',
    '1.2.840.113549.1.1.4': 'md5WithRSAEncryption', '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption', '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
    '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption', '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption', '1.2.840.113549.1.1.10': 'RSASSA-PSS',
    '1.2.840.10045.4.1': 'ecdsa-with-SHA1', '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256', '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384', '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
    '1.3.6.1.5.5.7.3.1': 'TLS server', '1.3.6.1.5.5.7.3.2': 'TLS client', '1.3.6.1.5.5.7.3.3': 'Code signing', '1.3.6.1.5.5.7.3.4': 'Email protection',
    '1.3.6.1.5.5.7.3.8': 'Time stamping', '1.3.6.1.5.5.7.3.9': 'OCSP signing', '2.5.29.37.0': 'Any'
  };
  var KU = ['Digital signature', 'Non-repudiation', 'Key encipherment', 'Data encipherment', 'Key agreement', 'Certificate signing', 'CRL signing', 'Encipher only', 'Decipher only'];

  /* ---------- DER reader ---------- */
  function node(b, p) {
    var start = p, tag = b[p++], len = b[p++];
    if (tag === undefined || len === undefined) throw new Error('truncated data');
    if (len & 0x80) { var n = len & 0x7f; if (!n || n > 4) throw new Error('unsupported length'); len = 0; while (n--) len = len * 256 + b[p++]; }
    var end = p + len; if (end > b.length) throw new Error('truncated data');
    var o = { tag: tag, start: start, hs: p, end: end, b: b };
    if (tag & 0x20) { o.kids = []; var q = p; while (q < end) { var c = node(b, q); o.kids.push(c); q = c.end; } }
    return o;
  }
  var body = function (n) { return n.b.subarray(n.hs, n.end); };
  var raw = function (n) { return n.b.subarray(n.start, n.end); };
  function oid(n) {
    var d = body(n), parts = [Math.floor(d[0] / 40), d[0] % 40], v = 0;
    if (d[0] >= 80) parts = [2, d[0] - 80];
    for (var i = 1; i < d.length; i++) { v = v * 128 + (d[i] & 0x7f); if (!(d[i] & 0x80)) { parts.push(v); v = 0; } }
    return parts.join('.');
  }
  var hex = function (d, sep) { return Array.prototype.map.call(d, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(sep || ''); };
  function str(n) {
    var d = body(n);
    if (n.tag === 0x0c) return new TextDecoder().decode(d);
    if (n.tag === 0x1e) { var s = ''; for (var i = 0; i + 1 < d.length; i += 2) s += String.fromCharCode(d[i] << 8 | d[i + 1]); return s; }
    return String.fromCharCode.apply(null, d);
  }
  function time(n) {
    var s = str(n), m = n.tag === 0x17 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/.exec(s) : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?Z$/.exec(s);
    if (!m) return null;
    var y = +m[1]; if (n.tag === 0x17) y += y < 50 ? 2000 : 1900;
    return new Date(Date.UTC(y, m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
  }
  function name(n) {
    return n.kids.map(function (set) { return set.kids.map(function (atv) { return (OID[oid(atv.kids[0])] || oid(atv.kids[0])) + '=' + str(atv.kids[1]); }).join(' + '); }).join(', ');
  }
  function cnOf(n) { var m = /(?:^|, )CN=([^,]+)/.exec(name(n)); return m ? m[1] : name(n); }
  function ipText(d) {
    if (d.length === 4) return Array.prototype.join.call(d, '.');
    var w = []; for (var i = 0; i < d.length; i += 2) w.push((d[i] << 8 | d[i + 1]).toString(16)); return w.join(':');
  }
  function uris(n, acc) { acc = acc || []; if (n.tag === 0x86) acc.push(str(n)); (n.kids || []).forEach(function (k) { uris(k, acc); }); return acc; }

  function spki(n) {
    var alg = oid(n.kids[0].kids[0]), k = { alg: OID[alg] || alg };
    if (k.alg === 'RSA') {
      var bits = body(n.kids[1]).subarray(1), seq = node(bits, 0), mod = body(seq.kids[0]), i = 0;
      while (i < mod.length && mod[i] === 0) i++;
      k.bits = (mod.length - i) * 8 - (Math.clz32(mod[i]) - 24);
      k.text = 'RSA ' + k.bits + ' bit';
    } else if (k.alg === 'EC') {
      var p = n.kids[0].kids[1]; k.curve = p && p.tag === 6 ? (OID[oid(p)] || oid(p)) : 'explicit parameters';
      k.text = 'EC ' + k.curve;
    } else k.text = k.alg;
    return k;
  }
  function exts(seq, c) {
    seq.kids.forEach(function (e) {
      var id = oid(e.kids[0]), crit = e.kids[1].tag === 1 && body(e.kids[1])[0] !== 0, v = node(body(e.kids[e.kids.length - 1]), 0);
      try {
        if (id === '2.5.29.17') v.kids.forEach(function (g) {
          if (g.tag === 0x82) c.dns.push(str(g)); else if (g.tag === 0x87) c.ips.push(ipText(body(g)));
          else if (g.tag === 0x81) c.other.push('email:' + str(g)); else if (g.tag === 0x86) c.other.push('URI:' + str(g));
        });
        else if (id === '2.5.29.19') { c.ca = !!(v.kids[0] && v.kids[0].tag === 1 && body(v.kids[0])[0]); var pl = v.kids.filter(function (x) { return x.tag === 2; })[0]; if (pl) c.pathLen = body(pl)[0]; }
        else if (id === '2.5.29.15') { var d = body(v), unused = d[0], u = []; for (var i = 0; i < (d.length - 1) * 8 - unused; i++) if (d[1 + (i >> 3)] & (0x80 >> (i & 7))) u.push(KU[i]); c.ku = u; }
        else if (id === '2.5.29.37') c.eku = v.kids.map(function (o) { var s = oid(o); return OID[s] || s; });
        else if (id === '1.3.6.1.5.5.7.1.1') v.kids.forEach(function (ad) { var t = oid(ad.kids[0]); if (ad.kids[1].tag === 0x86) (t === '1.3.6.1.5.5.7.48.1' ? c.ocsp : c.caIssuers).push(str(ad.kids[1])); });
        else if (id === '2.5.29.31') c.crl = uris(v);
        else if (id === '1.3.6.1.4.1.11129.2.4.2') c.sct = true;
      } catch (err) { c.other.push('Could not read extension ' + id); }
      if (crit) c.critical.push(id);
    });
  }
  function parse(der, kind) {
    var root = node(der, 0), c = { kind: kind, der: der, dns: [], ips: [], other: [], ocsp: [], caIssuers: [], crl: [], critical: [] };
    if (kind === 'csr') {
      var info = root.kids[0];
      c.subject = name(info.kids[1]); c.subjectCN = cnOf(info.kids[1]); c.subjectRaw = hex(raw(info.kids[1])); c.key = spki(info.kids[2]);
      (info.kids[3] && info.kids[3].kids || []).forEach(function (attr) { if (oid(attr.kids[0]) === '1.2.840.113549.1.9.14') exts(attr.kids[1].kids[0], c); });
    } else {
      var t = root.kids[0], k = t.kids, i = k[0].tag === 0xa0 ? 1 : 0;
      c.version = i ? body(k[0].kids[0])[0] + 1 : 1;
      c.serial = hex(body(k[i]), ':').replace(/^00:/, '');
      c.issuer = name(k[i + 2]); c.issuerRaw = hex(raw(k[i + 2])); c.issuerCN = cnOf(k[i + 2]);
      c.notBefore = time(k[i + 3].kids[0]); c.notAfter = time(k[i + 3].kids[1]);
      c.subject = name(k[i + 4]); c.subjectRaw = hex(raw(k[i + 4])); c.subjectCN = cnOf(k[i + 4]);
      c.key = spki(k[i + 5]);
      k.slice(i + 6).forEach(function (x) { if (x.tag === 0xa3) exts(x.kids[0], c); });
    }
    var sa = oid(root.kids[1].kids[0]); c.sigAlg = OID[sa] || sa;
    return c;
  }

  function b64(s) { var bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, '')), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function fp(alg, der) { return crypto.subtle ? crypto.subtle.digest(alg, der).then(function (h) { return hex(new Uint8Array(h), ':').toUpperCase(); }) : Promise.resolve('(needs a secure https page)'); }

  K.$('#f-sample').addEventListener('click', function () { form.elements.pem.value = SAMPLE; form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); });

  K.bindForm(form, function (v) {
    var text = v.pem.trim(), blocks = [], re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g, m, hasKey = /PRIVATE KEY-----/.test(text);
    if (!text) { K.fieldError(form, 'Paste a certificate or CSR in PEM format (it starts with -----BEGIN).', 'pem'); return; }
    while ((m = re.exec(text))) {
      var label = m[1];
      if (/^(TRUSTED )?CERTIFICATE$/.test(label)) blocks.push({ kind: 'cert', b: m[2] });
      else if (/^(NEW )?CERTIFICATE REQUEST$/.test(label)) blocks.push({ kind: 'csr', b: m[2] });
    }
    if (!blocks.length && /^[A-Za-z0-9+/=\s]+$/.test(text) && text.length > 100) blocks.push({ kind: text.replace(/\s/g, '').indexOf('MII') === 0 ? 'guess' : 'cert', b: text });
    if (!blocks.length) {
      K.fieldError(form, hasKey ? 'That is a private key, not a certificate. Do not paste private keys into websites; it was not read.' : 'No certificate or CSR found. Paste the whole block, including the -----BEGIN and -----END lines.', 'pem');
      return;
    }
    K.fieldError(form, '');
    var certs = [], bad = [];
    blocks.forEach(function (bl, i) {
      try {
        var der = b64(bl.b);
        if (bl.kind === 'guess') { try { certs.push(parse(der, 'cert')); } catch (e) { certs.push(parse(der, 'csr')); } }
        else certs.push(parse(der, bl.kind));
      } catch (e) { bad.push(i + 1); }
    });
    if (!certs.length) { K.error(out, 'The block could not be decoded (' + esc(bad.length > 1 ? 'all blocks' : 'it') + ' may be damaged or cut short). Copy it again from the original file.'); return; }
    return Promise.all(certs.map(function (c) { return Promise.all([fp('SHA-256', c.der), fp('SHA-1', c.der)]).then(function (f) { c.sha256 = f[0]; c.sha1 = f[1]; }); })).then(function () { render(certs, bad, hasKey); });
  });

  function render(list, bad, hasKey) {
    var now = Date.now(), checks = [], actions = [], html = '', isChain = list.filter(function (c) { return c.kind === 'cert'; }).length > 1;
    if (hasKey) { checks.push({ status: 'fail', title: 'A private key was pasted too', detail: 'It was ignored and not sent anywhere, but treat it as exposed if you have pasted it anywhere else online.' }); actions.push('Never share the private key. If it has been sent or pasted somewhere public, generate a new key and CSR and have the certificate reissued.'); }
    if (bad.length) checks.push({ status: 'warn', title: 'Block ' + bad.join(', ') + ' could not be decoded', detail: 'It may be damaged or incomplete.' });

    list.forEach(function (c, i) {
      var label = list.length > 1 ? (c.kind === 'csr' ? 'CSR ' : 'Certificate ') + (i + 1) + ': ' : '';
      var who = esc(c.subjectCN || c.subject || '(no subject)');
      if (c.kind === 'cert') {
        var left = (c.notAfter - now) / 86400000;
        if (c.notAfter < now) { checks.push({ status: 'fail', title: label + who + ' expired on ' + K.fmtDate(c.notAfter), detail: 'Browsers reject expired certificates.' }); if (i === 0) actions.push('Renew the certificate and install the new one on the server.'); }
        else if (c.notBefore > now) checks.push({ status: 'fail', title: label + who + ' is not valid until ' + K.fmtDate(c.notBefore, true), detail: 'Check the server clock, or wait until then.' });
        else if (left < 30) { checks.push({ status: 'warn', title: label + who + ' expires in ' + Math.floor(left) + ' days', detail: 'On ' + K.fmtDate(c.notAfter) + '.' }); if (i === 0) actions.push('Renew soon. If renewal is automatic (Let\u2019s Encrypt and most hosts), check that it is actually running.'); }
        else checks.push({ status: 'ok', title: label + who + ' is valid until ' + K.fmtDate(c.notAfter), detail: Math.floor(left) + ' days left.' });
        if (c.issuerRaw === c.subjectRaw) checks.push({ status: c.ca && isChain ? 'info' : 'warn', title: label + 'Self-signed', detail: c.ca && isChain ? 'A root certificate. Browsers already have their trusted roots, so the server does not need to send it.' : 'Browsers will not trust it unless it is installed as a trusted root. Fine for testing, not for a public site.' });
      }
      if (c.key.alg === 'RSA' && c.key.bits < 2048) { checks.push({ status: 'fail', title: label + 'Weak key: RSA ' + c.key.bits + ' bit', detail: 'CAs and browsers require at least 2048 bits.' }); actions.push('Generate a new key of at least RSA 2048 bit (or EC P-256) and a new CSR.'); }
      if (/sha1|md5/i.test(c.sigAlg) && !(c.kind === 'cert' && c.issuerRaw === c.subjectRaw && c.ca)) { checks.push({ status: 'fail', title: label + 'Signed with ' + esc(c.sigAlg), detail: 'SHA-1 and MD5 signatures are no longer trusted by browsers.' }); actions.push('Reissue with a SHA-256 signature.'); }
      if (c.kind === 'csr' && !c.dns.length && !c.ips.length) checks.push({ status: 'info', title: label + 'No alternative names requested', detail: 'Most CAs add the common name as a SAN, and some take the names from the order form instead of the CSR.' });
      html += section(c, i, list.length);
    });

    var certs = list.filter(function (c) { return c.kind === 'cert'; });
    if (certs.length > 1) {
      var broken = [];
      for (var j = 0; j + 1 < certs.length; j++) if (certs[j].issuerRaw !== certs[j + 1].subjectRaw) broken.push(j + 1);
      if (broken.length) { checks.push({ status: 'warn', title: 'Chain order: certificate ' + broken.join(', ') + ' is not followed by its issuer', detail: 'Each certificate should be followed by the one that signed it: your certificate first, then the intermediate(s).' }); actions.push('Reorder the file: server certificate first, then each intermediate in order. Leave out the root.'); }
      else checks.push({ status: 'ok', title: 'Chain order is correct', detail: 'Each certificate is followed by the one that issued it.' });
    } else if (certs.length === 1 && certs[0].issuerRaw !== certs[0].subjectRaw) {
      checks.push({ status: 'info', title: 'Single certificate', detail: 'When installing, add the intermediate certificate(s) your CA provides after it, or some clients will fail with "unable to verify".' });
    }
    var worst = checks.some(function (c) { return c.status === 'fail'; }) ? 'fail' : checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok';
    var first = list[0];
    K.report(out, {
      status: worst,
      title: list.length > 1 ? list.length + ' blocks decoded' : (first.kind === 'csr' ? 'CSR for ' : 'Certificate for ') + esc(first.subjectCN || first.subject),
      summary: first.kind === 'cert' ? 'Issued by ' + esc(first.issuerCN) + ', valid ' + K.fmtDate(first.notBefore) + ' to ' + K.fmtDate(first.notAfter) + '. Key: ' + esc(first.key.text) + '.' : 'Requested key: ' + esc(first.key.text) + '.',
      checks: checks, body: html,
      explain: '<p>A certificate binds a public key to names (the Subject Alternative Names; browsers ignore the common name) for a fixed period, and is signed by its issuer. A chain file lists your certificate, then the intermediate that signed it, and so on toward a root the browser already trusts. A CSR holds the public key and the names you are asking for; the CA decides what actually goes in the certificate.</p><p>The fingerprints are hashes of the whole certificate: compare them to confirm two copies are the same file.</p>',
      actions: actions.length ? actions : ['Nothing urgent. Before installing, check the names cover every hostname you serve, and that the certificate matches your private key (the CA or your host can confirm this).'],
      docs: DOCS, share: true,
      text: [K.strip(first.subject)].concat(checks.map(function (c) { return '- ' + K.strip(c.title) + (c.detail ? ': ' + K.strip(c.detail) : ''); })).join('\n')
    });
  }

  function section(c, i, n) {
    var list = function (a) { return a.length ? a.map(esc).join('<br>') : ''; };
    var rows = [
      ['Subject', '<span class="mono">' + esc(c.subject || '(empty)') + '</span>'],
      ['DNS names', list(c.dns) ? '<span class="mono">' + list(c.dns) + '</span>' : (c.kind === 'cert' ? 'none' : '')],
      ['IP addresses', list(c.ips) && '<span class="mono">' + list(c.ips) + '</span>'],
      ['Other names', list(c.other)]
    ];
    if (c.kind === 'cert') rows = rows.concat([
      ['Issuer', '<span class="mono">' + esc(c.issuer) + '</span>'],
      ['Valid from', K.fmtDate(c.notBefore, true) + ' <span class="mono">(' + esc(c.notBefore.toISOString()) + ')</span>'],
      ['Valid until', K.fmtDate(c.notAfter, true) + ' <span class="mono">(' + esc(c.notAfter.toISOString()) + ')</span>'],
      ['Serial number', '<span class="mono">' + esc(c.serial) + '</span>']
    ]);
    rows = rows.concat([
      ['Public key', esc(c.key.text)],
      ['Signature', esc(c.sigAlg)],
      c.kind === 'cert' ? ['Certificate authority', c.ca ? 'Yes (CA:TRUE' + (c.pathLen != null ? ', path length ' + c.pathLen : '') + ')' : 'No'] : null,
      ['Key usage', c.ku ? esc(c.ku.join(', ')) : ''],
      ['Extended key usage', c.eku ? esc(c.eku.join(', ')) : ''],
      ['OCSP', list(c.ocsp)], ['CA issuer URL', list(c.caIssuers)], ['CRL', list(c.crl)],
      c.kind === 'cert' ? ['CT proof (SCTs)', c.sct ? 'Embedded' : 'None embedded'] : null,
      ['SHA-256 fingerprint', '<span class="mono">' + esc(c.sha256) + '</span>'],
      ['SHA-1 fingerprint', '<span class="mono">' + esc(c.sha1) + '</span>']
    ]);
    return '<h3>' + (n > 1 ? (i + 1) + '. ' : '') + (c.kind === 'csr' ? 'Certificate request' : c.ca ? 'CA certificate' : 'Certificate') + ': ' + esc(c.subjectCN || c.subject) + '</h3>' + K.kv(rows.filter(Boolean));
  }
})();
