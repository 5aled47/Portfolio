/* DMARC Record Generator: builds the _dmarc TXT record from the form and explains each tag. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var DOCS = [
    { t: 'RFC 7489: DMARC', u: 'https://www.rfc-editor.org/rfc/rfc7489' },
    { t: 'Google Workspace: About DMARC', u: 'https://support.google.com/a/answer/2466580' },
    { t: 'dmarc.org: Overview', u: 'https://dmarc.org/overview/' }
  ];
  var EMAIL = /^[^@\s,;!]+@[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i;
  var addrs = function (s) { return String(s || '').split(/[\s,;]+/).map(function (x) { return x.replace(/^mailto:/i, '').trim(); }).filter(Boolean); };
  var STEP = { none: 1, quarantine: 2, reject: 3 };

  K.bindForm(form, function (v) {
    var host = '', checks = [], actions = [];
    if (v.d) { var n = K.normalizeHost(v.d); if (n.error) { K.fieldError(form, n.error, 'd'); return; } host = n.host; }
    var rua = addrs(v.rua), ruf = addrs(v.ruf);
    var badR = rua.filter(function (a) { return !EMAIL.test(a); }); if (badR.length) { K.fieldError(form, '"' + badR[0] + '" is not an email address.', 'rua'); return; }
    var badF = ruf.filter(function (a) { return !EMAIL.test(a); }); if (badF.length) { K.fieldError(form, '"' + badF[0] + '" is not an email address.', 'ruf'); return; }
    var pct = String(v.pct || '').trim();
    if (pct && !(/^\d{1,3}$/.test(pct) && +pct <= 100)) { K.fieldError(form, 'The percentage must be a whole number from 0 to 100.', 'pct'); return; }
    K.fieldError(form, '');

    var p = STEP[v.p] ? v.p : 'none', sp = STEP[v.sp] ? v.sp : '', fo = String(v.fo || '').split(',').filter(Boolean);
    var tags = ['v=DMARC1', 'p=' + p];
    if (sp && sp !== p) tags.push('sp=' + sp);
    if (pct && +pct !== 100 && p !== 'none') tags.push('pct=' + +pct);
    if (rua.length) tags.push('rua=' + rua.map(function (a) { return 'mailto:' + a; }).join(','));
    if (ruf.length) tags.push('ruf=' + ruf.map(function (a) { return 'mailto:' + a; }).join(','));
    if (v.adkim === 's') tags.push('adkim=s');
    if (v.aspf === 's') tags.push('aspf=s');
    if (ruf.length && fo.length && fo.join(':') !== '0') tags.push('fo=' + fo.join(':'));
    var rec = tags.join('; '), name = '_dmarc.' + (host || 'example.com'), status = 'ok';

    /* checks */
    if (!host) checks.push({ status: 'info', title: 'No domain entered', detail: 'The record name below uses example.com; enter your domain to get the exact name.' });
    if (p === 'none') checks.push({ status: 'info', title: 'Monitoring only (<code>p=none</code>)', detail: 'The right first step. Spoofed mail is reported but still delivered.' });
    else checks.push({ status: 'ok', title: 'Enforcing: <code>p=' + p + '</code>', detail: p === 'reject' ? 'Mail that fails DMARC is refused.' : 'Mail that fails DMARC goes to spam.' });
    if (!rua.length) { status = 'warn'; checks.push({ status: 'warn', title: 'No aggregate report address', detail: 'Without <code>rua</code> you can\u2019t see who is sending as your domain, so you can\u2019t safely move beyond <code>p=none</code>.' }); }
    if (p !== 'none' && !rua.length) actions.push('Add an aggregate report address before enforcing, so you notice legitimate mail that starts failing.');
    if (pct && +pct < 100 && p !== 'none') checks.push({ status: 'info', title: 'Applies to ' + +pct + '% of failing mail', detail: 'The rest is treated one step softer (quarantine becomes none, reject becomes quarantine). Raise it to 100 as you gain confidence.' });
    if (pct && +pct !== 100 && p === 'none') checks.push({ status: 'info', title: '<code>pct</code> has no effect with <code>p=none</code>', detail: 'It was left out of the record.' });
    if (sp === 'none' && p !== 'none') { status = 'warn'; checks.push({ status: 'warn', title: 'Subdomains are not protected (<code>sp=none</code>)', detail: 'Anyone can send as made-up subdomains such as billing.' + esc(host || 'example.com') + '. Leave sp empty unless a subdomain really needs it.' }); }
    if (ruf.length) checks.push({ status: 'info', title: 'Failure reports requested', detail: 'Few large mailbox providers send them, and those that do may include message content and personal data. Make sure the mailbox is handled accordingly.' });
    if (!ruf.length && fo.length) checks.push({ status: 'info', title: 'fo was left out', detail: 'Failure options only matter when a ruf address is set.' });
    if (v.adkim === 's' || v.aspf === 's') checks.push({ status: 'info', title: 'Strict alignment', detail: 'Mail signed or sent with a subdomain (for example mail.' + esc(host || 'example.com') + ') will no longer align. Check your reports first.' });

    /* outside report addresses need the receiving domain's authorisation */
    var ext = [];
    rua.concat(ruf).forEach(function (a) { var d = a.split('@')[1].toLowerCase(); if (host && K.apexGuess(d) !== K.apexGuess(host) && ext.indexOf(d) < 0) ext.push(d); });
    var extHtml = ext.length ? '<h3>Authorisation for outside report addresses</h3><p>Reports go to another domain, so each of these TXT records must exist (reporting services usually publish them for their customers):</p>'
      + K.code(ext.map(function (d) { return host + '._report._dmarc.' + d + '.  TXT  "v=DMARC1"'; }).join('\n'), { wrap: true, label: 'Authorisation records' }) : '';
    if (ext.length) checks.push({ status: 'info', title: 'Reports go to ' + ext.length + ' outside domain' + (ext.length > 1 ? 's' : ''), detail: esc(ext.join(', ')) + ' must authorise them; see below.' });

    var cur = STEP[p];
    var steps = [['p=none', 'Monitor: collect reports, find every service that sends as you.'], ['p=quarantine', 'Failing mail goes to spam. Optionally start with pct=25 and raise it.'], ['p=reject', 'Failing mail is refused. The end goal.']];
    actions.unshift('Create a TXT record named <code>' + esc(name) + '</code> with the value above. If one exists, replace it: a domain can have only one DMARC record.');
    if (cur < 3) actions.push('Next step: when the reports show all your legitimate mail passing DMARC, move to <code>' + steps[cur][0] + '</code>.');
    actions.push((host ? '<a href="/tools/email-auth/?q=' + encodeURIComponent(host) + '">Check the published record</a>' : 'Check the published record with the <a href="/tools/email-auth/">Email Authentication Checker</a>') + ' once DNS has updated.');

    var rows = tags.map(function (t) {
      var k = t.split('=')[0], val = t.slice(k.length + 1);
      var what = {
        v: 'Version. Must be first and exactly DMARC1.',
        p: { none: 'Take no action; just report.', quarantine: 'Treat failing mail as suspicious (usually the spam folder).', reject: 'Refuse failing mail during the SMTP conversation.' }[p],
        sp: 'Policy for subdomains (defaults to p).',
        pct: 'Percentage of failing mail the policy applies to.',
        rua: 'Where receivers send daily aggregate (XML) reports.',
        ruf: 'Where receivers send per-message failure reports.',
        adkim: 'DKIM alignment: s means the DKIM domain must equal the From domain exactly.',
        aspf: 'SPF alignment: s means the Return-Path domain must equal the From domain exactly.',
        fo: 'When to send failure reports: 0 both fail, 1 either fails, d DKIM fails, s SPF fails.'
      }[k];
      return [{ cls: 'mono', html: esc(k) }, { cls: 'mono', html: esc(val) }, esc(what)];
    });

    K.report(out, {
      status: status, focus: false,
      title: 'DMARC record' + (host ? ' for ' + esc(host) : '') + ': <code>p=' + p + '</code>',
      summary: 'Step ' + cur + ' of 3 on the way to enforcement. ' + rec.length + ' characters.',
      checks: checks,
      body: '<h3>TXT record</h3>' + K.kv([['Type', 'TXT'], ['Name / host', '<code>' + esc(name) + '</code>']]) + '<p>Some DNS panels add the domain themselves: there, enter just <code>_dmarc</code> as the name.</p>'
        + K.code(rec, { wrap: true, label: 'DMARC record value' })
        + '<h3>Each tag</h3>' + K.table(['Tag', 'Value', 'Meaning'], rows, { label: 'DMARC tags' })
        + '<h3>Rollout</h3><ol>' + steps.map(function (s, i) { return '<li>' + (i + 1 === cur ? '<strong>You are here: <code>' + s[0] + '</code></strong> ' : '<code>' + s[0] + '</code> ') + esc(s[1]) + '</li>'; }).join('') + '</ol>'
        + extHtml,
      explain: '<p>DMARC tells receivers what to do with mail whose From domain is yours but which passes neither SPF nor DKIM with an aligned domain. Tags left at their default value (sp equal to p, pct=100, relaxed alignment, fo=0) are omitted to keep the record short; receivers apply the defaults anyway.</p>',
      actions: actions, docs: DOCS
    });
  }, { live: true, runOnLoad: true });
})();
