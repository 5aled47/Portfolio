/* Blacklist & reputation section, shared by the Domain Registration Lookup, the Email Authentication
   Checker and IP Diagnostics. Data comes from the toolkit API (worker/src/blacklist.js):
     KT_REP.attach(section, {domain, mode})  appends the section to a K.report() result and fills it
     KT_REP.ipRows(results)                  rows for one address's IP lists (used by IP Diagnostics)
     KT_REP.notChecked(list)                 the "not checked" note
   States: listed (red), policy or a minor list's listing (yellow), clean (green), unavailable / n.a. (grey).
   A failure here never touches the rest of the report. */
(function () {
  'use strict';
  var K = window.KT, esc = K.esc;
  var API = 'https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/reputation';
  var LABEL = { listed: 'Listed', clean: 'Not listed', unavailable: 'Unable to check', na: 'Not applicable', policy: 'Policy listing' };
  var n = 0;

  function link(u, t) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + '<span class="sr-only"> (opens in a new tab)</span></a>'; }
  function tone(r) {
    if (r.state === 'listed') return r.major || r.kind === 'threat' ? 'bad' : 'warn';
    if (r.state === 'policy') return 'warn';
    if (r.state === 'clean') return 'ok';
    return 'na';
  }
  function row(r) {
    var t = tone(r), hit = r.state === 'listed' || r.state === 'policy';
    var label = r.state === 'listed' && t === 'warn' ? 'Listed (minor list)' : LABEL[r.state] || r.state;
    var more = hit ? '<span class="bl-about">' + esc(r.about || '') + '</span>' + (r.delist ? '<span class="bl-links">' + link(r.delist, 'Details and removal') + (r.info && r.info !== r.delist ? ' \u00b7 ' + link(r.info, 'Lookup page') : '') + '</span>' : '') : '';
    return '<li class="bl-row bl-row--' + t + '"><span class="bl-pill">' + esc(label) + '</span><span class="bl-main"><strong>' + esc(r.name) + '</strong>'
      + '<span class="bl-d">' + esc(r.detail || '') + '</span>' + more + '</span></li>';
  }
  function rows(results) { return '<ul class="bl-list">' + results.map(row).join('') + '</ul>'; }
  function count(results) {
    var c = { listed: 0, minor: 0, clean: 0, unknown: 0 };
    results.forEach(function (r) { var t = tone(r); if (t === 'bad') c.listed++; else if (t === 'warn') c.minor++; else if (t === 'ok') c.clean++; else if (r.state === 'unavailable') c.unknown++; });
    return c;
  }
  function sumText(c, total) {
    if (c.listed) return 'Listed on ' + c.listed + ' of ' + total;
    if (c.minor) return 'Listed on ' + c.minor + ' minor list' + (c.minor > 1 ? 's' : '');
    if (c.clean) return 'Not listed on ' + c.clean + ' of ' + total + (c.unknown ? ' (' + c.unknown + ' unable to check)' : '');
    return 'Unable to check';
  }
  function toneOf(c) { return c.listed ? 'bad' : c.minor ? 'warn' : c.clean ? 'ok' : 'na'; }
  function notChecked(list) {
    if (!list || !list.length) return '';
    return '<p class="bl-note"><strong>Not checked:</strong> ' + list.map(function (x) { return esc(x.name) + ' (' + esc(x.why) + ')'; }).join('; ')
      + '. These lists cover part of the picture only: a clean result here doesn\u2019t guarantee delivery or a clean reputation everywhere.</p>';
  }
  function tech(d) {
    var lines = [];
    (d.domain ? d.domain.results : []).forEach(function (r) { lines.push([r.query || '', r.name, LABEL[r.state] || r.state, (r.codes || []).join(', ')]); });
    (d.ips || []).forEach(function (x) { (x.results || []).forEach(function (r) { lines.push([r.query || '', r.name, LABEL[r.state] || r.state, (r.codes || []).join(', ')]); }); });
    return '<details class="bl-tech"><summary>Technical details</summary>'
      + K.table(['Query', 'List', 'Result', 'Answer'], lines.map(function (l) { return ['<span class="mono">' + esc(l[0]) + '</span>', esc(l[1]), esc(l[2]), '<span class="mono">' + esc(l[3]) + '</span>']; }))
      + '<p class="bl-note">Every list is asked through Cloudflare\u2019s DNS resolver only, and must first return its own published test entry. A refusal, a failed lookup or an unexpected answer is shown as \u201cunable to check\u201d, never as clean. Checked ' + esc(K.fmtDate(new Date(d.checkedAt), true)) + '.</p></details>';
  }

  var ROLE = { web: 'website', mail: 'mail server', spf: 'sending address in SPF' };
  function ipSection(x) {
    var c = count(x.results), t = toneOf(c);
    return '<details class="bl-ip bl-ip--' + t + '"' + (c.listed || c.minor ? ' open' : '') + '><summary><span class="mono">' + esc(x.ip) + '</span>'
      + '<span class="bl-ip__h">' + esc((x.host && x.host !== 'SPF record' ? x.host + ' \u00b7 ' : '') + (ROLE[x.role] || '')) + '</span>'
      + '<span class="bl-pill">' + esc(sumText(c, x.results.length)) + '</span></summary>' + rows(x.results) + '</details>';
  }
  function skippedLine(ips) {
    var s = ips.filter(function (x) { return x.skipped; }), parts = [];
    var cdn = s.filter(function (x) { return x.skipped === 'cdn'; }), lim = s.filter(function (x) { return x.skipped === 'limit'; }), v6 = s.filter(function (x) { return x.skipped === 'ipv6'; }), pr = s.filter(function (x) { return x.skipped === 'private'; });
    if (cdn.length) parts.push(cdn.length + ' address' + (cdn.length > 1 ? 'es belong' : ' belongs') + ' to ' + esc(cdn[0].provider) + ', a CDN shared by many sites, so ' + (cdn.length > 1 ? 'their' : 'its') + ' reputation says nothing about this domain (' + cdn.map(function (x) { return '<span class="mono">' + esc(x.ip) + '</span>'; }).join(', ') + ')');
    if (lim.length) parts.push(lim.length + ' more address' + (lim.length > 1 ? 'es' : '') + ' not checked, to keep the check quick');
    if (v6.length) parts.push(v6.length + ' IPv6 address' + (v6.length > 1 ? 'es' : '') + ' skipped: the free lists only cover IPv4');
    if (pr.length) parts.push(pr.length + ' private address' + (pr.length > 1 ? 'es' : '') + ' skipped');
    return parts.length ? '<p class="bl-note">' + parts.join('. ') + '.</p>' : '';
  }

  function render(d) {
    var dom = d.domain, dc = count(dom.results), checked = (d.ips || []).filter(function (x) { return !x.skipped; });
    var ipc = { listed: 0, minor: 0 }; checked.forEach(function (x) { var c = count(x.results); ipc.listed += c.listed ? 1 : 0; ipc.minor += c.minor ? 1 : 0; });
    var head = dc.listed ? 'The domain is listed' : ipc.listed ? ipc.listed + ' address' + (ipc.listed > 1 ? 'es are' : ' is') + ' listed' : dc.minor || ipc.minor ? 'Listed on a minor list only' : 'No listings found on the lists checked';
    var t = dc.listed || ipc.listed ? 'bad' : dc.minor || ipc.minor ? 'warn' : 'ok';
    var ipHead = d.mode === 'mail' ? 'Mail server reputation' : 'Website IP reputation';
    var ipBody = checked.length ? checked.map(ipSection).join('') : '<p class="bl-note">' + (d.ipError ? esc(d.ipError) : d.noMx ? 'The domain has no MX record, so there are no mail servers to check.' : 'No address could be checked.') + '</p>';
    return '<p class="bl-head bl-head--' + t + '">' + esc(head) + '.</p>'
      + '<h4>Domain reputation <span class="bl-sub">' + esc(dom.name) + ' \u00b7 ' + esc(sumText(dc, dom.results.length).toLowerCase()) + '</span></h4>' + rows(dom.results)
      + '<h4>' + esc(ipHead) + '</h4>' + ipBody + skippedLine(d.ips || [])
      + (dc.listed || ipc.listed ? '<p class="bl-why">' + (d.mode === 'mail' ? 'A listed mail server or domain makes receiving servers reject or junk mail. Find the cause first (a compromised account, form or script, or a bad list), stop it, then use each list\u2019s removal link.' : 'A domain flagged for malware or phishing is blocked by browsers, filters and security products, and usually means the site has been compromised. Clean it, then ask each list to review it.') + '</p>' : '')
      + notChecked(d.notChecked) + tech(d);
  }

  function attach(sec, opts) {
    if (!sec) return;
    var host = sec.querySelector('.rep__b') || sec, id = 'bl-' + (++n);
    var box = document.createElement('section');
    box.className = 'bl'; box.setAttribute('aria-labelledby', id);
    box.innerHTML = '<h3 id="' + id + '">Blacklist &amp; reputation</h3><p class="busy" role="status">Checking blocklists\u2026</p>';
    host.appendChild(box);
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 30000);
    return fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domain: opts.domain, mode: opts.mode }), credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); return j; }); })
      .then(function (d) {
        if (!box.isConnected) return;
        box.innerHTML = '<h3 id="' + id + '">Blacklist &amp; reputation</h3>' + render(d);
        if (sec._ktText) sec._ktText += '\n\n' + textOf(d);
      })
      .catch(function (e) {
        if (!box.isConnected) return;
        box.innerHTML = '<h3 id="' + id + '">Blacklist &amp; reputation</h3><p class="bl-head bl-head--na">Blacklist checks couldn\u2019t run: ' + esc(e && e.name === 'AbortError' ? 'the check took too long.' : (e && e.message) || 'the service didn\u2019t answer.') + ' The rest of this report is unaffected.</p>';
      })
      .finally(function () { clearTimeout(timer); });
  }
  function textOf(d) {
    var L = ['Blacklist & reputation'];
    d.domain.results.forEach(function (r) { L.push('[' + (LABEL[r.state] || r.state) + '] ' + r.name + ' (domain ' + d.domain.name + ')'); });
    (d.ips || []).forEach(function (x) { if (x.skipped) return; x.results.forEach(function (r) { L.push('[' + (LABEL[r.state] || r.state) + '] ' + r.name + ' (' + x.ip + ')'); }); });
    return L.join('\n');
  }

  window.KT_REP = { attach: attach, ipRows: rows, count: count, notChecked: notChecked };
})();
