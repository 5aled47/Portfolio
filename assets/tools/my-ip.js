/* What Is My IP & IP Diagnostics.
   On load: the visitor's address from /cdn-cgi/trace on this site's own CDN (no lookup service).
   "Run diagnostics": POST /v1/ip on the toolkit API (worker/src/ip.js) for network, owner, reverse DNS,
   location, network type, Tor and (if ticked) IP blocklists, drawn by reputation.js. Another address can be given; it goes in the link.
   Map and place names come from my-ip-data.js. */
(function () {
  'use strict';
  var K = window.KT, G = window.KT_GEO || { paths: {}, c: {}, colo: {} }, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'Cloudflare: What is my IP address?', u: 'https://www.cloudflare.com/learning/network-layer/what-is-my-ip-address/' },
    { t: 'Cloudflare: Global network and data centres', u: 'https://www.cloudflare.com/network/' },
    { t: 'MDN: IP address', u: 'https://developer.mozilla.org/en-US/docs/Glossary/IP_Address' }
  ];
  var API = 'https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/ip', first = true;
  var names = window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  function countryName(cc) {
    if (!cc || cc === 'XX' || cc === 'T1') return cc === 'T1' ? 'Tor network' : 'Unknown';
    try { if (names) return names.of(cc); } catch (e) { }
    return (G.c[cc] && G.c[cc][0]) || cc;
  }
  function flag(cc) { return /^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'T1' ? String.fromCodePoint.apply(null, cc.split('').map(function (c) { return 127397 + c.charCodeAt(0); })) + ' ' : ''; }
  function xy(lon, lat) { return [(lon + 180) * 2, (90 - lat) * 2]; }

  function map(cc, pt, label) {
    var shapes = Object.keys(G.paths).map(function (k) { return '<path d="' + G.paths[k] + '"' + (k === cc ? ' class="on"' : '') + '/>'; }).join('');
    var vb = [0, 12, 720, 300];
    if (pt) { /* frame the region around the marker */
      var w = 260, h = 130, x = Math.max(0, Math.min(720 - w, pt[0] - w / 2)), y = Math.max(0, Math.min(312 - h, pt[1] - h / 2));
      vb = [x, y, w, h];
    }
    var r = vb[2] / 90;
    var marker = pt ? '<circle class="halo" cx="' + pt[0] + '" cy="' + pt[1] + '" r="' + (r * 3.2) + '"/><circle class="dot" cx="' + pt[0] + '" cy="' + pt[1] + '" r="' + r + '"/>' : '';
    return '<figure class="map ipmap"><svg viewBox="' + vb.join(' ') + '" role="img" aria-label="' + K.esc(label) + '" preserveAspectRatio="xMidYMid slice"><rect x="0" y="0" width="720" height="360" class="sea"/><g class="land" stroke-width="' + (vb[2] / 720 * 0.9).toFixed(2) + '">' + shapes + '</g>' + marker + '</svg>'
      + '<figcaption>' + K.esc(label) + '</figcaption></figure>';
  }

  /* ---------- sources ---------- */
  function trace() {
    return fetch('/cdn-cgi/trace', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      var d = {}; t.split('\n').forEach(function (l) { var i = l.indexOf('='); if (i > 0) d[l.slice(0, i)] = l.slice(i + 1).trim(); });
      if (!d.ip) throw new Error('no ip');
      return d;
    });
  }
  function diagnose(ip, rep) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 30000);
    return fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ip: ip || '', reputation: !!rep }), credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error((j.error && j.error.message) || 'HTTP ' + r.status); e.code = j.error && j.error.code; e.status = r.status; throw e; }
          return j;
        });
      }).finally(function () { clearTimeout(timer); });
  }

  /* ---------- wording ---------- */
  var TYPE = {
    cdn: ['Content delivery network (CDN)', 'Traffic from a CDN usually comes from its edge servers on behalf of a website, not from a person browsing.'],
    cloud: ['Cloud provider', 'A data-centre network. Servers, VPNs, proxies and bots run here; home users rarely do.'],
    hosting: ['Hosting or data-centre network', 'A data-centre network. Servers, VPNs, proxies and bots run here; home users rarely do.'],
    isp: ['Home or business internet provider', 'Looks like an ordinary internet connection (cable, DSL or fibre).'],
    mobile: ['Mobile network', 'Mobile carriers share addresses between many users (carrier-grade NAT), so one address can be many people.'],
    education: ['University or research network', ''],
    tor: ['Tor exit node', 'Traffic from this address comes from the Tor anonymity network: the person behind it can be anyone.'],
    unknown: ['Not determined', 'The address isn\u2019t on any published provider list and its names give no clear clue.']
  };
  var CONF = { confirmed: 'confirmed', high: 'high confidence', possible: 'educated guess', unknown: 'unknown' };

  function placeOf(l) {
    if (!l) return '';
    var parts = [l.city, l.region && l.region !== l.city ? l.region : '', l.country ? countryName(l.country) : ''].filter(Boolean);
    return parts.join(', ');
  }
  function mapFor(l, cc) {
    if (l && l.lat != null && l.lon != null && (l.lat || l.lon)) return map(l.country || cc, xy(l.lon, l.lat), 'Approximate location: ' + (placeOf(l) || 'unknown') + '. Geolocation is often off by a city or more.');
    var c = (l && l.country) || cc;
    if (c && G.c[c]) return map(c, xy(G.c[c][1], G.c[c][2]), 'Approximate area: ' + countryName(c) + ' (centre of the country).');
    return '';
  }

  /* ---------- rendering ---------- */
  function ipBlock(ip) {
    return '<div class="ipv"><p class="big mono" id="ip-value">' + K.esc(ip) + '</p>'
      + '<button type="button" class="btn" data-copy="#ip-value">Copy IP address</button></div>';
  }
  function traceChecks(d) {
    var cc = (d.loc || '').toUpperCase(), colo = G.colo[d.colo], v6 = d.ip.indexOf(':') > -1, out = [];
    out.push({ status: 'info', title: 'IP version: ' + (v6 ? 'IPv6' : 'IPv4'), detail: v6 ? 'Your network supports IPv6 and your browser used it. Your IPv4 address, if you have one, may differ.' : 'Your connection reached this site over IPv4. If your network also has IPv6, that address isn\u2019t shown here.' });
    if (d.warp === 'on' || d.warp === 'plus') out.push({ status: 'info', title: 'Cloudflare WARP is on', detail: 'You are connected through Cloudflare\u2019s WARP service, so the address shown is WARP\u2019s, not your provider\u2019s.' });
    if (cc === 'T1') out.push({ status: 'info', title: 'You are using Tor', detail: 'The address shown belongs to a Tor exit node.' });
    if (d.tls || d.http) out.push({ status: d.tls === 'TLSv1.3' || d.tls === 'TLSv1.2' ? 'ok' : 'warn', title: 'Connection: ' + K.esc(d.http || '') + (d.tls ? ' over ' + K.esc(d.tls) : ''), detail: 'The protocol your browser negotiated with this site.' });
    return out;
  }
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }

  /* the instant view: own address, no lookups */
  function renderBasic(d, note) {
    var cc = (d.loc || '').toUpperCase(), colo = G.colo[d.colo], pt = null, where;
    if (colo) { pt = xy(colo[1], colo[2]); where = 'Approximate area: near ' + colo[0] + ', where the data centre serving you is.'; }
    else if (G.c[cc]) { pt = xy(G.c[cc][1], G.c[cc][2]); where = 'Approximate area: ' + countryName(cc) + ' (centre of the country).'; }
    else where = 'No map position available for this connection.';
    var checks = traceChecks(d);
    checks.splice(1, 0, { status: 'info', title: 'Country: ' + flag(cc) + K.esc(countryName(cc)), detail: 'The country this site\u2019s network associates with your address.' });
    K.report(out, {
      status: 'info', badge: 'Your IP', title: 'Your public IP address', focus: !first,
      summary: 'This is the address websites see when you connect from this network. Press <em>Run diagnostics</em> for its network, owner, reverse DNS and type.',
      body: ipBlock(d.ip) + (note || '') + K.checks(checks) + map(cc, pt, where)
        + K.kv([['Country', flag(cc) + K.esc(countryName(cc)) + (cc ? ' (' + K.esc(cc) + ')' : '')], ['Data centre', d.colo ? K.esc((colo ? colo[0] + ', ' : '') + d.colo) : ''], ['Your browser\u2019s time zone', K.esc(tz())], ['Checked', K.esc(K.fmtDate(d.ts ? new Date(+d.ts * 1000) : new Date(), true))]]),
      share: false
    });
  }

  function renderFull(r, d) {
    var checks = [], self = r.self, cls = r.classification || {}, t = TYPE[cls.type] || TYPE.unknown;
    if (r.scope === 'private') {
      K.report(out, {
        status: 'info', badge: 'Private', title: 'Private or reserved address',
        summary: K.esc(r.ip) + ' is a private, local or reserved address (such as 192.168.x.x, 10.x.x.x or a documentation range). It only means something inside one network, so there is no public owner, location or reputation to look up.',
        body: ipBlock(r.ip), share: !self
      });
      return;
    }
    if (self && d) checks = checks.concat(traceChecks(d));
    else checks.push({ status: 'info', title: 'IP version: IPv' + r.version });

    checks.push({ status: cls.type === 'tor' ? 'warn' : 'info', title: 'Network type: ' + K.esc(t[0] + (cls.provider && cls.type !== 'tor' ? ' (' + cls.provider + ')' : '')),
      detail: K.esc((cls.basis || '') + (CONF[cls.confidence] ? ' \u00b7 ' + CONF[cls.confidence] : '') + '.') + (t[1] ? ' ' + K.esc(t[1]) : '') });

    var rv = r.reverse;
    if (rv && rv.names && rv.names.length) {
      checks.push(rv.forwardConfirmed
        ? { status: 'ok', title: 'Reverse DNS: <span class="mono">' + K.esc(rv.names[0]) + '</span>', detail: 'Forward-confirmed: that name points back to this address, so the name is genuine.' }
        : { status: 'info', title: 'Reverse DNS: <span class="mono">' + K.esc(rv.names[0]) + '</span>', detail: 'Not forward-confirmed: the name doesn\u2019t point back to this address. Anyone controlling the address can set any reverse name, so don\u2019t treat it as proof. Mail servers need a confirmed name.' });
    } else if (rv) checks.push({ status: 'info', title: 'No reverse DNS name', detail: 'Normal for many home and cloud addresses. A mail server needs one, or receiving servers may reject its mail.' });

    if (r.tor && !r.tor.error && cls.type !== 'tor') checks.push({ status: 'ok', title: 'Not a Tor exit node', detail: 'Checked against the Tor Project\u2019s current list of ' + r.tor.size + ' exit addresses.' });
    var bl = r.blocklists, blc = bl && window.KT_REP ? KT_REP.count(bl.results) : null;
    if (blc) {
      if (blc.listed) checks.push({ status: 'fail', title: 'Listed on ' + blc.listed + ' IP blocklist' + (blc.listed > 1 ? 's' : ''), detail: 'Mail from this address is likely to be rejected or junked. Details and removal links are below.' });
      else if (blc.minor) checks.push({ status: 'warn', title: 'Listed on ' + blc.minor + ' minor blocklist' + (blc.minor > 1 ? 's' : ''), detail: 'Smaller or aggressive lists that few large providers use. Details below.' });
      else if (blc.clean) checks.push({ status: 'ok', title: 'Not on the ' + blc.clean + ' IP blocklists checked', detail: blc.unknown ? blc.unknown + ' couldn\u2019t be checked. ' : 'See the list below.' });
      else checks.push({ status: 'info', title: 'IP blocklists: not applicable or unable to check', detail: r.version === 6 ? 'The free blocklists only cover IPv4 addresses.' : 'None of the lists gave a usable answer.' });
    }
    if (r.errors && r.errors.length) checks.push({ status: 'info', title: 'Some sources didn\u2019t answer', detail: 'Missing: ' + K.esc(r.errors.join(', ')) + '. The rest of the report is complete.' });

    var n = r.network || {}, o = r.owner || {}, l = r.location, cn = r.connection || {};
    var colo = cn.colo && G.colo[cn.colo];
    var rows = [
      ['Network (ASN)', n.asn ? 'AS' + n.asn + (n.name ? ' \u00b7 ' + K.esc(n.name) : '') + (n.otherAsns && n.otherAsns.length ? ' <span class="muted">(also announced by AS' + n.otherAsns.join(', AS') + ')</span>' : '') : ''],
      ['Announced prefix', n.prefix ? '<span class="mono">' + K.esc(n.prefix) + '</span>' : ''],
      ['Registry', n.registry ? K.esc(n.registry) + (n.allocated ? ' \u00b7 allocated ' + K.esc(n.allocated) : '') : ''],
      ['Registered owner', o.holder ? K.esc(o.holder) : ''],
      ['Network name', o.name ? '<span class="mono">' + K.esc(o.name) + '</span>' : ''],
      ['Registered range', o.range ? '<span class="mono">' + K.esc(o.cidr || o.range) + '</span>' : ''],
      ['Abuse contact', o.abuse && o.abuse.length ? o.abuse.map(function (e) { return '<a href="mailto:' + K.esc(e) + '">' + K.esc(e) + '</a>'; }).join(', ') : ''],
      ['Approximate location', l ? flag(l.country || '') + K.esc(placeOf(l)) : ''],
      ['Time zone', l && l.timezone ? K.esc(l.timezone) : (self ? K.esc(tz()) : '')],
      ['Data centre', cn.colo ? K.esc((colo ? colo[0] + ', ' : '') + cn.colo) : ''],
      ['Reverse DNS names', rv && rv.names && rv.names.length > 1 ? rv.names.map(function (x) { return '<span class="mono">' + K.esc(x) + '</span>'; }).join('<br>') : '']
    ];
    var srcs = ['Team Cymru (network)', 'RDAP' + (o.source && o.source !== 'RDAP' ? ' via ' + o.source.replace(/^RDAP \(|\)$/g, '') : '') + ' (owner)', self ? 'this site\u2019s network (location)' : 'MaxMind GeoLite2 via RIPEstat (location)', 'published provider address lists', 'Tor Project exit list'];
    if (bl) srcs.push('IP blocklists listed below');
    var limits = '<div class="ipnote"><h3>What this can and can\u2019t tell you</h3><ul>'
      + '<li><strong>Reputation:</strong> only the Tor exit list' + (bl ? ' and the IP blocklists below are' : ' is (tick the blocklist option for spam lists)') + ' checked. Spamhaus and commercial reputation databases aren\u2019t, so an address that looks clean here can still be blocked elsewhere.</li>'
      + '<li><strong>VPNs:</strong> no free source can say for sure whether an address is a VPN. A cloud or hosting network is where most VPNs and proxies run, but servers do too.</li>'
      + '<li><strong>Location:</strong> from geolocation databases, often a city or more off, and usually where the provider registered the address rather than where the person is.</li>'
      + '<li><strong>Network type:</strong> reliable when the address is on a provider\u2019s published list; otherwise an educated guess from the network and reverse DNS names.</li>'
      + '</ul><p class="muted">Sources: ' + K.esc(srcs.join(', ')) + '.</p></div>';

    K.report(out, {
      status: blc && blc.listed ? 'warn' : 'info', badge: self ? 'Your IP' : 'IP diagnostics',
      title: self ? 'Your public IP address' : 'IP address ' + K.esc(r.ip),
      summary: (n.name || o.holder ? 'Belongs to ' + K.esc(o.holder || n.name) + (n.asn ? ' (AS' + n.asn + ')' : '') + '. ' : '') + (l && placeOf(l) ? 'Approximately in ' + K.esc(placeOf(l)) + '.' : ''),
      body: ipBlock(r.ip) + K.checks(checks) + mapFor(l, d && (d.loc || '').toUpperCase()) + K.kv(rows)
        + (bl && window.KT_REP ? '<section class="bl" aria-labelledby="bl-ip"><h3 id="bl-ip">Blacklist &amp; reputation</h3>' + KT_REP.ipRows(bl.results) + KT_REP.notChecked(bl.notChecked) + '</section>' : '') + limits,
      share: !self
    });
  }

  function failMsg(e) {
    if (e && e.status === 429) return K.esc(e.message);
    if (e && e.code === 'invalid_ip') return K.esc(e.message);
    if (e && e.name === 'AbortError') return 'The lookup took too long. Try again in a moment.';
    return 'The diagnostics service didn\u2019t answer. Check your connection and try again in a moment.';
  }

  function run(v) {
    var ip = (v.ip || '').trim().replace(/^\[|\]$/g, ''), rep = v.rep === '1';
    if (ip && !K.isIP(ip)) { K.fieldError(form, 'Enter a valid IPv4 or IPv6 address, or leave the field empty for your own.', 'ip'); return; }
    K.fieldError(form, '');
    var isFirst = first; first = false;
    if (!ip && isFirst && !rep) {
      /* page load: the instant, lookup-free view */
      K.busy(out, 'Reading your connection\u2026');
      return trace().then(function (d) { renderBasic(d); }).catch(function () {
        K.error(out, 'Your connection details couldn\u2019t be read here (some privacy extensions block it). Press <em>Run diagnostics</em> to look up your address another way.');
      });
    }
    K.busy(out, ip ? 'Looking up ' + ip + '\u2026' : 'Diagnosing your address\u2026');
    var tr = ip ? Promise.resolve(null) : trace().catch(function () { return null; });
    return Promise.all([tr, diagnose(ip, rep)]).then(function (x) { renderFull(x[1], x[0]); })
      .catch(function (e) {
        return tr.then(function (d) {
          var note = '<div class="alert" role="alert"><strong>Diagnostics didn\u2019t work.</strong> ' + failMsg(e) + '</div>';
          if (d && !ip) renderBasic(d, note); else K.error(out, failMsg(e));
        });
      });
  }
  K.bindForm(form, run, { runOnLoad: true });
})();
