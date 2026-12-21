/* Email Header Analyzer: parses pasted headers locally (hops, delays, SPF/DKIM/DMARC, ARC, alignment, spam scores). */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc, ta = K.$('#f-h');
  var DOCS = [
    { t: 'RFC 5322: Internet Message Format', u: 'https://www.rfc-editor.org/rfc/rfc5322' },
    { t: 'RFC 8601: Authentication-Results header', u: 'https://www.rfc-editor.org/rfc/rfc8601' },
    { t: 'RFC 8617: Authenticated Received Chain (ARC)', u: 'https://www.rfc-editor.org/rfc/rfc8617' },
    { t: 'Gmail Help: Trace an email with its full headers', u: 'https://support.google.com/mail/answer/29436' }
  ];
  var SLOW = 300, VERY_SLOW = 3600;   /* seconds */

  /* Fictional message: example.* domains and RFC 5737 documentation addresses only. */
  var SAMPLE = [
    'Delivered-To: alex@example.org',
    'Received: from mx1.example.org (mx1.example.org [203.0.113.5])',
    '\tby mailstore.example.org (Dovecot) with LMTP id Qx7fXk2RDmd1AQAA;',
    '\tTue, 15 Oct 2024 18:14:42 +0200',
    'Authentication-Results: mx1.example.org;',
    '\tspf=pass (mx1.example.org: domain of bounces@mail.example.net designates 198.51.100.21 as permitted sender) smtp.mailfrom=bounces@mail.example.net;',
    '\tdkim=pass header.d=example.net header.s=s1 header.b=AbCdEf12;',
    '\tdmarc=pass (p=quarantine dis=none) header.from=example.net',
    'ARC-Seal: i=1; a=rsa-sha256; t=1729008881; cv=none; d=example.org; s=arc1;',
    '\tb=Zm9yIGlsbHVzdHJhdGlvbiBvbmx5',
    'ARC-Authentication-Results: i=1; mx1.example.org; spf=pass smtp.mailfrom=bounces@mail.example.net;',
    '\tdkim=pass header.d=example.net; dmarc=pass header.from=example.net',
    'Received: from relay.example.net (relay.example.net [198.51.100.21])',
    '\tby mx1.example.org (Postfix) with ESMTPS id 77C0D2',
    '\tfor <alex@example.org>; Tue, 15 Oct 2024 18:14:41 +0200 (CEST)',
    'Received: from smtp-out.example.net (smtp-out.example.net [198.51.100.20])',
    '\tby relay.example.net (Postfix) with ESMTPS id 9F3E1A',
    '\tfor <alex@example.org>; Tue, 15 Oct 2024 16:02:12 +0000 (UTC)',
    'Received: from [192.0.2.25] (unknown [192.0.2.25])',
    '\tby smtp-out.example.net (Postfix) with ESMTPSA id 4AB12C;',
    '\tTue, 15 Oct 2024 16:02:10 +0000 (UTC)',
    'DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=example.net; s=s1;',
    '\th=from:to:subject:date:message-id; bh=c2FtcGxlIGJvZHkgaGFzaA==;',
    '\tb=c2FtcGxlIHNpZ25hdHVyZSwgbm90IHJlYWw=',
    'X-Spam-Status: No, score=-0.1 required=5.0 tests=DKIM_SIGNED,DKIM_VALID,SPF_PASS',
    'X-Spam-Score: -0.1',
    'Return-Path: <bounces@mail.example.net>',
    'Message-ID: <20241015160210.4AB12C@smtp-out.example.net>',
    'Date: Tue, 15 Oct 2024 16:02:09 +0000',
    'From: Example Newsletter <newsletter@example.net>',
    'To: alex@example.org',
    'Subject: Your October update (sample message)',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8'
  ].join('\n');

  K.$('#sample').addEventListener('click', function () { ta.value = SAMPLE; form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); });

  /* ---------- parsing ---------- */
  function parse(raw) {
    var text = raw.replace(/\r\n?/g, '\n').replace(/^\s+/, '');
    var blank = text.search(/\n[ \t]*\n/); if (blank > -1) text = text.slice(0, blank);   /* drop a pasted body */
    var list = [];
    text.split('\n').forEach(function (line) {
      if (/^[ \t]/.test(line) && list.length) { list[list.length - 1].value += ' ' + line.trim(); return; }   /* unfold */
      var m = /^([!-9;-~]+):\s?(.*)$/.exec(line);
      if (m) list.push({ name: m[1], key: m[1].toLowerCase(), value: m[2].trim() });
    });
    return list;
  }
  var all = function (h, k) { return h.filter(function (x) { return x.key === k; }).map(function (x) { return x.value; }); };
  var first = function (h, k) { return all(h, k)[0]; };
  function stripComments(s) { var prev; do { prev = s; s = s.replace(/\([^()]*\)/g, ' '); } while (s !== prev); return s.replace(/\s+/g, ' ').trim(); }
  function parseDate(s) {
    if (!s) return null;
    var d = new Date(stripComments(s).replace(/^[A-Za-z]{3},\s*/, ''));
    return isNaN(d) ? null : d;
  }
  function domainOf(addr) { var m = /@([a-z0-9.-]+)/i.exec(addr || ''); return m ? m[1].toLowerCase().replace(/\.$/, '') : ''; }
  function addrIn(v) { if (!v) return ''; var m = /<([^>]*)>/.exec(v); return (m ? m[1] : stripComments(v)).trim(); }
  function fmtTime(d) { return d ? d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : 'unreadable'; }

  function parseReceived(v) {
    var semi = v.lastIndexOf(';'), when = semi > -1 ? parseDate(v.slice(semi + 1)) : null, body = semi > -1 ? v.slice(0, semi) : v;
    var bare = stripComments(body);
    var g = function (re) { var m = re.exec(bare); return m ? m[1] : ''; };
    var ip = /\[((?:\d{1,3}\.){3}\d{1,3}|(?:IPv6:)?[0-9a-f:]*:[0-9a-f:.]+)\]/i.exec(body) || /[(\s]((?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{1,4}:[0-9a-f:.]*:[0-9a-f:.]+)\)/i.exec(body);
    var withv = g(/\bwith\s+([A-Za-z0-9-]+)/i);
    return { from: g(/^from\s+(\S+)/i), by: g(/\bby\s+(\S+)/i), with: withv, ip: ip ? ip[1].replace(/^IPv6:/i, '') : '', when: when,
      tls: /^(ESMTPS|ESMTPSA|LMTPS|UTF8SMTPS|UTF8SMTPSA)$/i.test(withv) || /version=TLS|TLS1_|using TLS/i.test(body) };
  }
  /* "id; spf=pass (c) smtp.mailfrom=x; dkim=pass header.d=y" -> {id, results:[{method,result,props}]} */
  function parseAR(v) {
    var parts = stripComments(v).split(';').map(function (x) { return x.trim(); }).filter(Boolean), o = { id: '', results: [] };
    parts.forEach(function (p, i) {
      var m = /^([a-z][a-z0-9_.-]*)\s*=\s*([a-z]+)\b(.*)$/i.exec(p);
      if (!m || (i === 0 && !/^(spf|dkim|dmarc|arc|auth|iprev|dkim-atps|bimi|sender-id|domainkey|x-[\w-]+)$/i.test(m[1]))) { if (i === 0) o.id = p.split(/\s/)[0]; return; }
      if (/^i$/i.test(m[1])) return;   /* ARC-Authentication-Results instance tag */
      var props = {}, re = /([a-z][a-z0-9_-]*\.[a-z0-9_.-]+)\s*=\s*("[^"]*"|[^\s;]+)/gi, x;
      while ((x = re.exec(m[3]))) props[x[1].toLowerCase()] = x[2].replace(/^"|"$/g, '');
      o.results.push({ method: m[1].toLowerCase(), result: m[2].toLowerCase(), props: props });
    });
    return o;
  }
  function tagList(v) { var o = {}; stripComments(v).split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim(); }); return o; }
  var aligned = function (a, b) { return a && b && (a === b || K.apexGuess(a) === K.apexGuess(b)); };
  var RES_STATUS = { pass: 'ok', fail: 'fail', softfail: 'warn', neutral: 'warn', none: 'warn', temperror: 'warn', permerror: 'fail', policy: 'warn', hardfail: 'fail' };

  /* ---------- the run ---------- */
  K.bindForm(form, function (v) {
    var raw = String(v.h || '');
    if (!raw.trim()) { K.fieldError(form, 'Paste the message headers first, or load the sample.', 'h'); return; }
    var h = parse(raw);
    if (h.length < 2) { K.fieldError(form, 'That doesn\u2019t look like email headers: expected lines such as "Received: ..." and "From: ...".', 'h'); return; }
    K.fieldError(form, '');
    var checks = [], actions = [], body = '';

    /* hops, oldest first */
    var hops = all(h, 'received').map(parseReceived).reverse();
    var dateHdr = parseDate(first(h, 'date')), slow = [], maxDelay = 0;
    var rows = hops.map(function (r, i) {
      var prev = i ? hops[i - 1].when : dateHdr, delay = r.when && prev ? (r.when - prev) / 1000 : null, flag = '';
      if (delay !== null) {
        if (delay >= SLOW) { slow.push({ i: i + 1, s: delay, by: r.by, held: i ? hops[i - 1].by : 'the sender' }); flag = ' <span class="badge badge--' + (delay >= VERY_SLOW ? 'fail' : 'warn') + '">slow</span>'; }
        if (delay < -60) flag = ' <span class="badge badge--info">clock skew</span>';
        if (delay > maxDelay) maxDelay = delay;
      }
      return [{ cls: 'num', html: String(i + 1) }, { cls: 'mono', html: esc(r.from || '?') + (r.ip ? '<br>[' + esc(r.ip) + ']' : '') }, { cls: 'mono', html: esc(r.by || '?') },
        esc(r.with || '') + (r.tls ? ' (TLS)' : ''), { cls: 'mono', html: esc(fmtTime(r.when)) },
        { cls: 'num', html: delay === null ? (i ? '?' : '') : (delay < 0 ? '\u2212' + K.fmtDuration(-delay) : K.fmtDuration(delay)) + flag }];
    });
    var t0 = dateHdr || (hops[0] && hops[0].when), tN = hops.length && hops[hops.length - 1].when, total = t0 && tN ? (tN - t0) / 1000 : null;
    if (!hops.length) checks.push({ status: 'info', title: 'No Received headers', detail: 'The path can\u2019t be shown. Make sure you copied the full headers, not just From, To and Subject.' });
    else if (slow.length) {
      checks.push({ status: maxDelay >= VERY_SLOW ? 'fail' : 'warn', title: 'Delayed ' + K.fmtDuration(maxDelay) + ' at one hop' + (slow.length > 1 ? ' (' + slow.length + ' slow hops)' : ''),
        detail: slow.map(function (s) { return 'Hop ' + s.i + ': the message waited ' + K.fmtDuration(s.s) + ' at ' + esc(s.held || '?') + ' before ' + esc(s.by || '?') + ' accepted it'; }).join('; ') + '.' });
      actions.push('Look at the logs or queue of the server where the message waited (' + esc(slow.map(function (s) { return s.held || '?'; }).join(', ')) + '). Common causes: the next server greylisted it or refused connections, a full queue, or slow spam or virus scanning. A wait before hop 1 is measured from the Date header, so it can also be the sender’s mail program or a scheduled send.');
    } else checks.push({ status: 'ok', title: hops.length + ' hop' + (hops.length > 1 ? 's' : '') + (total !== null ? ', delivered in ' + K.fmtDuration(Math.max(0, total)) : ''), detail: 'No hop held the message longer than 5 minutes.' });
    if (hops.some(function (r) { return !r.when; })) checks.push({ status: 'info', title: 'Some Received dates could not be read', detail: 'Delays next to those hops are unknown.' });
    if (hops.length) body += '<h3>Path (oldest first)</h3>' + K.table(['#', 'From', 'By', 'With', 'Time', 'Delay'], rows, { label: 'Received hops' });

    /* authentication results: the topmost header was added by the final receiver */
    var ars = all(h, 'authentication-results').map(parseAR), top = ars[0], res = {};
    if (top) top.results.forEach(function (r) { if (!res[r.method] || r.result === 'pass') res[r.method] = r; });
    var fromAddr = addrIn(first(h, 'from')), fromDom = domainOf(fromAddr), rp = addrIn(first(h, 'return-path')), rpDom = domainOf(rp);
    if (!top) {
      var rspf = first(h, 'received-spf');
      checks.push({ status: 'info', title: 'No Authentication-Results header', detail: 'Some providers strip it or use their own headers.' + (rspf ? ' Received-SPF says: ' + esc(rspf.split(/\s/)[0]) + '.' : '') });
    } else {
      ['spf', 'dkim', 'dmarc'].forEach(function (m) {
        var r = res[m];
        if (!r) { checks.push({ status: m === 'dmarc' ? 'warn' : 'info', title: m.toUpperCase() + ': not reported', detail: 'The receiver (' + esc(top.id) + ') did not record a ' + m.toUpperCase() + ' result.' }); return; }
        var d = m === 'spf' ? (r.props['smtp.mailfrom'] || r.props['smtp.helo'] || '') : m === 'dkim' ? (r.props['header.d'] || r.props['header.i'] || '') : (r.props['header.from'] || '');
        checks.push({ status: RES_STATUS[r.result] || 'info', title: m.toUpperCase() + ': ' + esc(r.result), detail: (d ? esc(d) + '. ' : '') + 'Reported by ' + esc(top.id || 'the receiving server') + '.' });
      });
      var dm = res.dmarc && res.dmarc.result;
      if (dm === 'fail') actions.push('DMARC failed: neither SPF nor DKIM passed with a domain matching ' + esc(fromDom || 'the From domain') + '. If this is your own mail, check the sending service signs DKIM with your domain (<a href="/tools/email-auth/' + (fromDom ? '?q=' + encodeURIComponent(fromDom) : '') + '">check the domain\u2019s records</a>).');
      if (res.spf && /fail/.test(res.spf.result)) actions.push('SPF failed: the sending IP is not in the SPF record of ' + esc(domainOf(res.spf.props['smtp.mailfrom']) || res.spf.props['smtp.mailfrom'] || rpDom || 'the envelope domain') + '. Add the sending service to SPF (<a href="/tools/spf-builder/">SPF Record Builder</a>), unless the message was forwarded, which breaks SPF by design.');
      if (res.dkim && res.dkim.result === 'fail') actions.push('DKIM failed: the message changed after signing (a forwarder, mailing list footer or security gateway), or the published key doesn\u2019t match the signing key.');
      var arRows = [];
      ars.forEach(function (a, i) { a.results.forEach(function (r) { arRows.push([i === 0 ? '<strong>' + esc(a.id || '?') + '</strong>' : esc(a.id || '?'), { cls: 'mono', html: esc(r.method) }, '<span class="badge badge--' + (RES_STATUS[r.result] || 'info') + '">' + esc(r.result) + '</span>', { cls: 'mono', html: esc(Object.keys(r.props).map(function (k) { return k + '=' + r.props[k]; }).join(' ')) }]); }); });
      body += '<h3>Authentication results</h3>' + K.table(['Added by', 'Check', 'Result', 'Details'], arRows, { label: 'Authentication results' })
        + (ars.length > 1 ? '<p>The first ' + esc(top.id) + ' rows come from the topmost header, added last. Results added by earlier servers are shown for context.</p>' : '');
    }

    /* alignment */
    var sigs = all(h, 'dkim-signature').map(tagList);
    var dkimDoms = sigs.map(function (s) { return (s.d || '').toLowerCase(); }).filter(Boolean);
    if (fromDom) {
      if (rpDom) checks.push({ status: aligned(rpDom, fromDom) ? 'ok' : 'info', title: 'Return-Path ' + (aligned(rpDom, fromDom) ? 'aligns' : 'does not align') + ' with From', detail: esc(rpDom) + ' vs ' + esc(fromDom) + (aligned(rpDom, fromDom) ? ' (relaxed alignment).' : '. SPF can\u2019t count toward DMARC; DKIM has to.') });
      if (sigs.length) checks.push({ status: dkimDoms.some(function (d) { return aligned(d, fromDom); }) ? 'ok' : 'warn', title: 'DKIM ' + (dkimDoms.some(function (d) { return aligned(d, fromDom); }) ? 'signature aligns' : 'signatures don\u2019t align') + ' with From', detail: 'Signed by ' + esc(dkimDoms.join(', ')) + '; From is ' + esc(fromDom) + '.' });
      else checks.push({ status: 'warn', title: 'No DKIM-Signature header', detail: 'The message isn\u2019t DKIM-signed, or a server removed the signature.' });
    }
    if (sigs.length) body += '<h3>DKIM signatures</h3>' + K.table(['Domain (d=)', 'Selector (s=)', 'Algorithm', 'Signed headers'], sigs.map(function (s) {
      return [{ cls: 'mono', html: esc(s.d || '?') }, { cls: 'mono', html: s.d && s.s ? '<a href="/tools/email-auth/?q=' + encodeURIComponent(s.d) + '&amp;sel=' + encodeURIComponent(s.s) + '">' + esc(s.s) + '</a>' : esc(s.s || '?') }, esc(s.a || '?'), { cls: 'mono', html: esc((s.h || '').replace(/\s+/g, '')) }];
    }), { label: 'DKIM signatures' });

    /* ARC */
    var seals = all(h, 'arc-seal').map(tagList);
    if (seals.length) {
      seals.sort(function (a, b) { return +a.i - +b.i; });
      var last = seals[seals.length - 1];
      checks.push({ status: last.cv === 'fail' ? 'warn' : 'info', title: 'ARC chain: ' + seals.length + ' set' + (seals.length > 1 ? 's' : '') + ', last cv=' + esc(last.cv || '?'), detail: 'ARC records authentication results across forwarders and mailing lists. Sealed by: ' + esc(seals.map(function (s) { return 'i=' + s.i + ' ' + (s.d || '?'); }).join(', ')) + '.' });
    }

    /* spam headers */
    var spam = h.filter(function (x) { return /spam|^x-ms-exchange-organization-scl$/i.test(x.key); });
    if (spam.length) {
      body += '<h3>Spam filter headers</h3>' + K.table(['Header', 'Value'], spam.map(function (x) { return [{ cls: 'mono', html: esc(x.name) }, { cls: 'mono', html: esc(x.value) }]; }), { label: 'Spam headers' });
      var flagged = spam.some(function (x) { return (/^x-spam-(flag|status)$/.test(x.key) && /^yes/i.test(x.value)); });
      checks.push({ status: flagged ? 'warn' : 'info', title: flagged ? 'A spam filter marked this message as spam' : spam.length + ' spam filter header' + (spam.length > 1 ? 's' : ''), detail: 'See the table below.' });
    }

    /* message basics */
    var mid = first(h, 'message-id');
    if (!mid) checks.push({ status: 'warn', title: 'No Message-ID', detail: 'RFC 5322 says messages should have one; spam filters score its absence.' });
    if (!first(h, 'date')) checks.push({ status: 'warn', title: 'No Date header', detail: 'It is required by RFC 5322.' });
    body = '<h3>Message</h3>' + K.kv([['From', esc(first(h, 'from') || '')], ['To', esc(first(h, 'to') || '')], ['Subject', esc(first(h, 'subject') || '')], ['Date', esc(first(h, 'date') || 'missing') + (dateHdr ? ' <span class="mono">(' + esc(fmtTime(dateHdr)) + ')</span>' : '')],
      ['Return-Path', esc(rp || '')], ['Reply-To', esc(first(h, 'reply-to') || '')], ['Message-ID', mid ? '<span class="mono">' + esc(mid) + '</span>' : 'missing'], ['Headers read', String(h.length)]]) + body;

    var rank = { fail: 3, warn: 2, ok: 1, info: 0 };
    var worst = checks.reduce(function (w, c) { return rank[c.status] > rank[w] ? c.status : w; }, 'ok');
    var dmr = res.dmarc ? res.dmarc.result : null;
    K.report(out, {
      status: worst,
      title: (dmr ? 'DMARC ' + esc(dmr) : 'Headers analysed') + (hops.length ? ', ' + hops.length + ' hop' + (hops.length > 1 ? 's' : '') : '') + (total !== null ? ', ' + K.fmtDuration(Math.max(0, total)) + ' in transit' : ''),
      summary: (fromDom ? 'From ' + esc(fromDom) + '. ' : '') + (slow.length ? 'Slowest hop: ' + K.fmtDuration(maxDelay) + '.' : hops.length ? 'No significant delays.' : ''),
      checks: checks, body: body,
      explain: '<p>Times are converted to UTC from each server\u2019s own timestamp; the first delay is measured from the Date header, which the sender\u2019s mail program sets. "TLS" means the server recorded an encrypted connection (ESMTPS) for that hop. Alignment uses the relaxed rule (same organisational domain), estimated from the last two labels of each domain.</p>',
      actions: actions.length ? actions : ['Nothing stands out. If the message still went to spam, the reason is usually reputation or content rather than authentication.'],
      docs: DOCS
    });
  });
})();
