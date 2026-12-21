/* DNS Change Planner: builds a TTL-lowering timeline for a DNS change; optional TTL lookup via DNS-over-HTTPS. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), st = K.$('#f-lookup-st');
  var LOW = 300, DAY = 86400;
  var DOCS = [
    { t: 'Cloudflare: What is time-to-live (TTL)?', u: 'https://www.cloudflare.com/learning/cdn/glossary/time-to-live-ttl/' },
    { t: 'RFC 2308: Negative caching of DNS queries', u: 'https://www.rfc-editor.org/rfc/rfc2308' },
    { t: 'RFC 1035: Domain names, implementation and specification', u: 'https://www.rfc-editor.org/rfc/rfc1035' }
  ];
  var binder;

  /* ---- "Look up current TTL": highest TTL seen by Cloudflare and Google, plus the SOA negative-caching time ---- */
  K.$('#f-lookup').addEventListener('click', function () {
    var n = K.normalizeHost(form.dom.value), type = form.rtype.value;
    if (n.error) { K.fieldError(form, n.error, 'dom'); return; }
    K.fieldError(form, '');
    st.textContent = 'Looking up ' + type + ' for ' + n.host + '\u2026';
    var q = function (name, t) { return Promise.all([K.dns(name, t, { fresh: true }), K.dns(name, t, { resolver: 'google', fresh: true })]); };
    Promise.all([q(n.host, type), K.dns(n.host, 'SOA')]).then(function (r) {
      var ans = K.only(r[0][0], type).concat(K.only(r[0][1], type));
      var soa = K.only(r[1], 'SOA')[0] || (r[1].authority || []).filter(function (a) { return a.type === 'SOA'; })[0];
      if (soa) { var f = String(soa.data).split(/\s+/), min = +f[6]; if (min >= 0) form.neg.value = Math.min(min, soa.ttl || min); }
      if (!r[0][0].ok && !r[0][1].ok) { st.textContent = 'The DNS services could not be reached. Enter the TTL by hand.'; return; }
      if (!ans.length) { st.textContent = 'No ' + type + ' record found for ' + n.host + ' (' + (r[0][0].rcodeName || '') + '). Enter the TTL from your DNS provider, or plan for a new record.'; return; }
      var ttl = Math.max.apply(null, ans.map(function (a) { return a.ttl; }));
      form.ttl.value = ttl;
      st.textContent = 'Highest TTL seen: ' + ttl + ' s (' + K.fmtDuration(ttl) + '). Resolvers count down from the configured value, so the real setting may be a little higher; your DNS provider shows the exact one.';
      binder.run();
    });
  });

  binder = K.bindForm(form, function (v) {
    var old = String(v.ttl).trim();
    if (!/^\d+$/.test(old)) { K.fieldError(form, 'Enter the current TTL in seconds (for example 3600), or use the lookup button.', 'ttl'); return; }
    old = +old;
    var T = v.when ? new Date(v.when) : null;
    if (v.when && isNaN(T)) { K.fieldError(form, 'That date and time is not valid.', 'when'); return; }
    K.fieldError(form, '');
    var now = Date.now(), kind = v.kind || 'web', neg = v.neg !== '' && v.neg != null ? +v.neg : null;
    var low = Math.min(old, LOW), needLower = old > LOW, desc = v.desc ? ' to ' + K.esc(v.desc) : '';
    var dur = function (s) { return K.fmtDuration(Math.abs(s)); };
    var at = function (off, label) {
      var rel = off === 0 ? 'Change time' : off < 0 ? dur(off) + ' before' : dur(off) + ' after';
      return T ? '<strong>' + K.fmtDate(new Date(T.getTime() + off * 1000), true) + '</strong><br>' + (label || rel) : '<strong>' + (label || rel) + '</strong>';
    };
    var checks = [], rows = [], actions = [], status = 'ok';
    var latest = -old, suggested = -Math.max(2 * old, old + 3600);

    var isNS = kind === 'ns';
    if (isNS) checks.push({ status: 'info', title: 'The delegation TTL is set by the registry', detail: 'The parent zone (.com, .org, ...) caches which name servers you use, often for one to two days, and you can\u2019t lower that. Plan on both providers serving the same records for 48 hours.' });
    else if (!needLower) checks.push({ status: 'ok', title: 'The TTL is already ' + old + ' s', detail: 'Low enough: a change will be seen everywhere within ' + dur(old) + '. No need to lower it first.' });
    else checks.push({ status: 'info', title: 'Lower the TTL from ' + K.fmtDuration(old) + ' to ' + LOW + ' s at least ' + K.fmtDuration(old) + ' before the change', detail: 'Otherwise caches can keep the old answer for up to ' + K.fmtDuration(old) + ' after you switch.' });
    if (old > 2 * DAY) checks.push({ status: 'warn', title: 'The current TTL is unusually long', detail: 'More than two days. Start early: the lower TTL only takes over once this one expires.' });
    if (T) {
      if (T.getTime() < now) { checks.push({ status: 'warn', title: 'The planned time is in the past' }); status = 'warn'; }
      else if (needLower && !isNS && T.getTime() + latest * 1000 < now) {
        var ready = new Date(now + old * 1000);
        checks.push({ status: 'warn', title: 'Not enough time to lower the TTL fully', detail: 'If you lower it now, every cache has the short TTL by ' + K.fmtDate(ready, true) + '. Move the change to after that, or accept up to ' + K.fmtDuration(old) + ' of mixed traffic.' });
        status = 'warn';
      } else checks.push({ status: 'ok', title: 'There is time to prepare', detail: needLower && !isNS ? 'Lower the TTL by ' + K.fmtDate(new Date(T.getTime() + latest * 1000), true) + ' at the latest.' : 'Change at ' + K.fmtDate(T, true) + '.' });
    } else checks.push({ status: 'info', title: 'No date set', detail: 'Times below are relative to the change. Add a date to get calendar times.' });

    if (kind === 'ns') {
      rows.push([at(-7 * DAY, 'A few days before'), 'Copy the zone', 'Create every record at the new DNS provider: A, AAAA, CNAME, MX, TXT (SPF, DKIM, DMARC, verification codes), SRV, CAA. Check the list against the DNS Lookup tool\u2019s results for the domain, so nothing is left behind.']);
      rows.push([at(-2 * DAY, 'Two days before, if DNSSEC is on'), 'Deal with DNSSEC', 'If the domain is DNSSEC-signed, remove the DS record at the registrar (and wait for it to expire, typically one to two days) or follow the new provider\u2019s DNSSEC transfer steps. A stale DS record makes the domain fail to resolve.']);
      if (needLower) rows.push([at(suggested), 'Lower record TTLs (optional)', 'Lower the TTL of the important records to ' + LOW + ' s at the old provider. This helps if you must fix a record right after the switch.']);
      rows.push([at(0), 'Change the name servers', 'At the registrar, replace the name servers with the new provider\u2019s' + desc + '. Do not change records at either provider from now on, or change them at both.']);
      rows.push([at(2 * 3600, 'Hours later'), 'Verify', 'Use the Domain Registration Lookup to see the new name servers at the registry, and DNS Lookup to check the records resolve.']);
      rows.push([at(2 * DAY), 'Keep the old zone running', 'The parent zone (.com, .org, ...) caches the delegation with its own TTL, often one or two days (172800 s, two days, for .com and .net). Leave the old provider\u2019s zone untouched until this has passed.']);
      rows.push([at(3 * DAY), 'Finish', 'Cancel the old DNS hosting, turn DNSSEC on at the new provider and add its DS record at the registrar, and set TTLs back to normal (3600 s or more).']);
      actions.push('Copy every record before switching. Missing TXT and MX records are the usual reason email breaks after a DNS move.', 'Check that the registrar shows the new name servers, then leave the old zone running for at least 48 hours.');
    } else {
      if (kind === 'mx') rows.push([at(needLower ? suggested : -DAY, 'Before you start'), 'Prepare the new mail server', 'Create every mailbox and alias on the new server and test that it accepts mail. Copy existing mail (for example with imapsync).']);
      if (kind === 'web') rows.push([at(needLower ? suggested : -DAY, 'Before you start'), 'Prepare the new server', 'Install the site and its TLS certificate on the new server and test it by pointing your own hosts file at it.']);
      if (needLower) {
        rows.push([at(suggested), 'Lower the TTL (suggested)', 'Set the TTL of the record to ' + LOW + ' s. Doing it this early gives a margin if the change slips.']);
        rows.push([at(latest), 'Lower the TTL (latest)', 'If the TTL is lowered any later, some caches still hold the old ' + K.fmtDuration(old) + ' TTL at change time.']);
      }
      rows.push([at(0), 'Make the change', 'Update the ' + (kind === 'mx' ? 'MX records' : kind === 'web' ? 'A, AAAA or CNAME record' : 'record') + desc + '.']);
      rows.push([at(low), 'Verify', 'After ' + dur(low) + ' resolvers that respect TTLs see the new value. Check with the DNS Lookup tool, and from a phone on mobile data.']);
      if (kind === 'mx') rows.push([at(DAY), 'Keep the old mail server receiving', 'Some senders resolved the old MX earlier and keep retrying queued mail for days. Leave the old server accepting mail for at least 24 to 48 hours, then copy across anything that arrived there.']);
      if (kind === 'web') rows.push([at(DAY), 'Keep the old server running', 'A few resolvers and browsers cache longer than the TTL. Keep the old server up (or redirecting) for 24 to 48 hours and watch its access log fall to zero.']);
      rows.push([at(2 * DAY), 'Raise the TTL', 'Set the TTL back to ' + (old > LOW ? K.fmtDuration(old) + ' (' + old + ' s)' : '3600 s or more') + '. Long TTLs mean fewer lookups and better resilience if the DNS provider has an outage.']);
      if (kind === 'mx') actions.push('Lower the MX TTL ahead of time, keep the old mail server accepting mail for 48 hours after the switch, then do a final mailbox sync.');
      else actions.push('Lower the TTL ahead of time, switch, verify, and keep the old server running for 24 to 48 hours.');
    }
    if (neg !== null) checks.push({ status: 'info', title: 'Negative caching: ' + K.fmtDuration(neg), detail: 'If you are creating a record that does not exist yet, resolvers that already asked for it may remember "no such record" for up to ' + dur(neg) + ' (the zone\u2019s SOA minimum, RFC 2308). Create new records early.' });
    else checks.push({ status: 'info', title: 'New records and negative caching', detail: 'A name that did not exist can stay cached as "no such record" for the SOA minimum time. Use the lookup button to read it, or create new records early.' });

    K.report(out, {
      status: status, badge: status === 'ok' ? 'Plan' : null,
      title: (kind === 'ns' ? 'Name server change' : kind === 'mx' ? 'Email (MX) change' : kind === 'web' ? 'Website DNS change' : 'DNS change') + (T ? ' on ' + K.fmtDate(T, true) : ''),
      summary: isNS ? 'Copy every record to the new provider first, then change the name servers at the registrar and keep the old zone running for at least 48 hours.' : needLower ? 'Lower the TTL to ' + LOW + ' s ' + (T ? 'by ' + K.fmtDate(new Date(T.getTime() + latest * 1000), true) : K.fmtDuration(old) + ' before the change') + ', then switch.' : 'The TTL is already short, so you can switch when ready.',
      checks: checks,
      body: '<h3>Timeline</h3>' + K.table(['When', 'Step', 'Details'], rows, { label: 'Change timeline' }),
      explain: '<p>Resolvers cache an answer for its TTL, counted from when they fetched it. Lowering the TTL changes nothing for caches that already hold the old answer, which is why the lower value has to be in place at least one old TTL (' + K.fmtDuration(old) + ') before the switch.</p>' + (kind === 'ns' ? '<p>Name server changes are different: the delegation is cached from the parent zone run by the registry, with a TTL you can\u2019t change. Both the old and the new provider must serve identical records until it expires.</p>' : '') + '<p>Times are in your browser\u2019s time zone.</p>',
      actions: actions, docs: DOCS
    });
  });
})();
