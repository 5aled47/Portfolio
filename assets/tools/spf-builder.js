/* SPF Record Builder: assembles a v=spf1 record from known senders and your own servers, counts lookups, splits long strings. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  /* include values as documented by each provider */
  var SENDERS = [
    { id: 'google', name: 'Google Workspace', inc: '_spf.google.com' },
    { id: 'm365', name: 'Microsoft 365', inc: 'spf.protection.outlook.com' },
    { id: 'zoho', name: 'Zoho Mail', inc: 'zohomail.com', note: 'Zoho accounts hosted in other regions (EU, India and others) use a regional value; check the SPF page in your Zoho admin console.' },
    { id: 'fastmail', name: 'Fastmail', inc: 'spf.messagingengine.com' },
    { id: 'proton', name: 'Proton Mail', inc: '_spf.protonmail.ch' },
    { id: 'ses', esp: true, name: 'Amazon SES', inc: 'amazonses.com', note: 'Amazon SES only checks SPF on your domain if you set up a custom MAIL FROM domain; the include goes on that MAIL FROM domain.' },
    { id: 'sendgrid', esp: true, name: 'SendGrid', inc: 'sendgrid.net' },
    { id: 'mailgun', esp: true, name: 'Mailgun', inc: 'mailgun.org' },
    { id: 'mandrill', esp: true, name: 'Mailchimp Transactional (Mandrill)', inc: 'spf.mandrillapp.com' },
    { id: 'brevo', esp: true, name: 'Brevo', inc: 'spf.brevo.com' },
    { id: 'postmark', esp: true, name: 'Postmark', inc: 'spf.mtasv.net', note: 'Postmark normally sends with its own Return-Path domain, so SPF passes without this include; add it only if Postmark\u2019s setup page asks for it.' },
    { id: 'mailjet', esp: true, name: 'Mailjet', inc: 'spf.mailjet.com' }
  ];
  var DOCS = [
    { t: 'RFC 7208: Sender Policy Framework (SPF)', u: 'https://www.rfc-editor.org/rfc/rfc7208' },
    { t: 'Google Workspace: Set up SPF', u: 'https://support.google.com/a/answer/33786' },
    { t: 'Microsoft: Set up SPF for your domain', u: 'https://learn.microsoft.com/en-us/defender-office-365/email-authentication-spf-configure' }
  ];

  K.$('#svc-list').innerHTML = SENDERS.map(function (s) {
    return '<label class="opt"><input type="checkbox" name="svc" value="' + s.id + '"> <span>' + esc(s.name) + '</span></label>';
  }).join('');

  var list = function (s) { return String(s || '').split(/[\s,;]+/).map(function (x) { return x.trim(); }).filter(Boolean); };
  function cidrOk(v, v6) {
    var m = /^([^/]+)(?:\/(\d{1,3}))?$/.exec(v);
    if (!m) return false;
    return (v6 ? K.isIPv6(m[1]) : K.isIPv4(m[1])) && (m[2] === undefined || +m[2] <= (v6 ? 128 : 32));
  }
  /* split into <=255-character strings for DNS */
  function chunks(rec) {
    var o = [];
    while (rec.length > 255) {
      var cut = rec.lastIndexOf(' ', 255); if (cut < 1) cut = 255;   /* break before a space; the space starts the next string */
      o.push(rec.slice(0, cut)); rec = rec.slice(cut);
    }
    o.push(rec); return o;
  }

  K.bindForm(form, function (v) {
    var host = '', checks = [], actions = [], notes = [];
    if (v.d) { var n = K.normalizeHost(v.d); if (n.error) { K.fieldError(form, n.error, 'd'); return; } host = n.host; }
    var ip4 = list(v.ip4), ip6 = list(v.ip6), inc = list(v.inc).map(function (x) { return x.replace(/^include:/i, '').replace(/\.$/, '').toLowerCase(); });
    var bad4 = ip4.filter(function (x) { return !cidrOk(x, false); }); if (bad4.length) { K.fieldError(form, 'Not a valid IPv4 address or range: ' + bad4[0], 'ip4'); return; }
    var bad6 = ip6.filter(function (x) { return !cidrOk(x, true); }); if (bad6.length) { K.fieldError(form, 'Not a valid IPv6 address or range: ' + bad6[0], 'ip6'); return; }
    var badInc = inc.filter(function (x) { return K.normalizeHost(x).error; }); if (badInc.length) { K.fieldError(form, '"' + badInc[0] + '" is not a valid domain to include.', 'inc'); return; }
    K.fieldError(form, '');

    var picked = SENDERS.filter(function (s) { return list(v.svc).indexOf(s.id) > -1; });
    var includes = [];
    picked.forEach(function (s) { if (includes.indexOf(s.inc) < 0) includes.push(s.inc); if (s.note) notes.push('<strong>' + esc(s.name) + ':</strong> ' + esc(s.note)); });
    inc.forEach(function (x) { if (includes.indexOf(x) < 0) includes.push(x); });
    var all = v.all === '-all' ? '-all' : '~all';
    var terms = ['v=spf1'];
    if (v.mx) terms.push('mx');
    if (v.a) terms.push('a');
    ip4.forEach(function (x) { terms.push('ip4:' + x); });
    ip6.forEach(function (x) { terms.push('ip6:' + x); });
    includes.forEach(function (x) { terms.push('include:' + x); });
    terms.push(all);
    var rec = terms.join(' '), lookups = includes.length + (v.mx ? 1 : 0) + (v.a ? 1 : 0), parts = chunks(rec);
    var nothing = terms.length === 2, status = 'ok';

    if (nothing) {
      checks.push({ status: 'info', title: 'No senders selected', detail: 'This record says no server may send email for the domain. That is right for a domain that never sends mail (use <code>-all</code> then).' });
      status = 'info';
    }
    if (lookups > 10) { status = 'fail'; checks.push({ status: 'fail', title: lookups + ' DNS lookups in your record alone: over the limit of 10', detail: 'Receivers will return a permanent error and SPF will fail for every message.' }); actions.push('Remove services you no longer use, replace <code>a</code>/<code>mx</code> with <code>ip4:</code> addresses, or move bulk senders to a subdomain (for example news.' + esc(host || 'example.com') + ') with its own SPF record.'); }
    else checks.push({ status: includes.length ? (lookups >= 8 ? 'warn' : 'info') : 'ok', title: lookups + ' DNS lookup' + (lookups === 1 ? '' : 's') + ' counted in this record', detail: includes.length ? 'Included records can contain their own includes, which also count and can\u2019t be counted offline. Check the real total after publishing.' : 'No includes, so this is the full count.' });
    if (status !== 'fail' && lookups >= 8 && includes.length) status = 'warn';
    if (rec.length > 255) checks.push({ status: 'info', title: 'Longer than 255 characters (' + rec.length + ')', detail: 'It has to be published as ' + parts.length + ' quoted strings in one TXT record. The zone-file version below does that.' });
    if (rec.length > 450) { checks.push({ status: 'warn', title: 'A very long record', detail: 'RFC 7208 advises keeping SPF answers small enough for a 512-byte DNS reply. Prefer includes or ranges over many single addresses.' }); if (status === 'ok') status = 'warn'; }
    if (v.a && v.mx) checks.push({ status: 'info', title: 'Both <code>a</code> and <code>mx</code> are on', detail: 'Keep them only if those servers really send mail; each costs a lookup.' });
    if (!nothing) checks.push({ status: 'ok', title: 'Ends with <code>' + all + '</code>', detail: all === '-all' ? 'Unlisted servers fail SPF.' : 'Unlisted servers soft-fail SPF.' });

    var name = host || '@', zone = (host ? host + '.' : '@') + ' 3600 IN TXT ' + parts.map(function (p) { return '"' + p + '"'; }).join(' ');
    actions.unshift('Publish this as a TXT record at ' + (host ? '<code>' + esc(host) + '</code>' : 'the root of the domain (<code>@</code>)') + '. If an SPF record already exists, replace it: two SPF records make SPF fail.');
    actions.push('Allow time for DNS caches to expire (the old record\u2019s TTL), then ' + (host ? '<a href="/tools/email-auth/?q=' + encodeURIComponent(host) + '">check the live record and its full lookup count</a>.' : 'check the live record with the <a href="/tools/email-auth/">Email Authentication Checker</a>.'));
    if (picked.some(function (s) { return s.esp; })) actions.push('SPF alone doesn\u2019t make bulk mail pass DMARC: also turn on DKIM signing with your domain in each sending service.');

    K.report(out, {
      status: status, focus: false,
      title: nothing ? 'SPF record for a domain that sends no email' : 'Your SPF record' + (host ? ' for ' + esc(host) : ''),
      summary: lookups + '/10 lookups counted, ' + rec.length + ' characters' + (parts.length > 1 ? ', ' + parts.length + ' strings' : '') + '.',
      checks: checks,
      body: '<h3>TXT record</h3>' + K.kv([['Type', 'TXT'], ['Name / host', '<code>' + esc(name) + '</code>'], ['Value', parts.length > 1 ? 'see below (split into ' + parts.length + ' strings)' : 'see below']])
        + K.code(parts.length > 1 ? parts.map(function (p) { return '"' + p + '"'; }).join(' ') : rec, { wrap: true, label: 'SPF record value' })
        + '<h3>Zone file line</h3>' + K.code(zone, { wrap: true, label: 'Zone file line' })
        + (notes.length ? '<h3>Notes on the services you picked</h3><ul>' + notes.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' : ''),
      explain: '<p><code>v=spf1</code> marks the record. <code>mx</code> and <code>a</code> authorise the servers named in your MX and A records, <code>ip4:</code>/<code>ip6:</code> authorise addresses directly, and each <code>include:</code> pulls in the list a provider publishes. Receivers read left to right and stop at the first match; the final <code>' + all + '</code> covers everything else.</p>',
      actions: actions, docs: DOCS
    });
  }, { live: true, runOnLoad: true });
})();
