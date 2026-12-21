/* What Is My IP: reads /cdn-cgi/trace from this site's own CDN; map and place names come from my-ip-data.js. */
(function () {
  'use strict';
  var K = window.KT, G = window.KT_GEO || { paths: {}, c: {}, colo: {} }, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'Cloudflare: What is my IP address?', u: 'https://www.cloudflare.com/learning/network-layer/what-is-my-ip-address/' },
    { t: 'Cloudflare: Global network and data centres', u: 'https://www.cloudflare.com/network/' },
    { t: 'MDN: IP address', u: 'https://developer.mozilla.org/en-US/docs/Glossary/IP_Address' }
  ];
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

  function run() {
    K.busy(out, 'Reading your connection\u2026');
    return fetch('/cdn-cgi/trace', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      var d = {}; t.split('\n').forEach(function (l) { var i = l.indexOf('='); if (i > 0) d[l.slice(0, i)] = l.slice(i + 1).trim(); });
      if (!d.ip) throw new Error('no ip');
      var cc = (d.loc || '').toUpperCase(), colo = G.colo[d.colo], v6 = d.ip.indexOf(':') > -1;
      var country = countryName(cc), pt = null, where;
      if (colo) { pt = xy(colo[1], colo[2]); where = 'Approximate area: near ' + colo[0] + ', where the Cloudflare data centre serving you is.'; }
      else if (G.c[cc]) { pt = xy(G.c[cc][1], G.c[cc][2]); where = 'Approximate area: ' + country + ' (centre of the country).'; }
      else where = 'No map position available for this connection.';
      var coloCountry = colo && colo[3] && colo[3] !== cc ? countryName(colo[3]) : '';
      var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { }
      var checks = [
        { status: 'info', title: 'IP version: ' + (v6 ? 'IPv6' : 'IPv4'), detail: v6 ? 'Your network supports IPv6 and your browser used it. Your IPv4 address, if you have one, may differ.' : 'Your connection reached this site over IPv4.' },
        { status: 'info', title: 'Country: ' + flag(cc) + K.esc(country), detail: 'The country Cloudflare associates with this address.' }
      ];
      if (d.colo) checks.push({ status: 'info', title: 'Served by the ' + (colo ? K.esc(colo[0]) + ' ' : '') + 'data centre (' + K.esc(d.colo) + ')', detail: coloCountry ? 'That data centre is in ' + K.esc(coloCountry) + '. Traffic is sometimes routed across a border to a nearby data centre, so this alone isn\u2019t a sign of a VPN.' : 'Usually the data centre nearest to you on the network.' });
      if (d.warp === 'on' || d.warp === 'plus') checks.push({ status: 'info', title: 'Cloudflare WARP is on', detail: 'You are connected through Cloudflare\u2019s WARP service, so the address shown is WARP\u2019s, not your provider\u2019s.' });
      if (cc === 'T1') checks.push({ status: 'info', title: 'You are using Tor', detail: 'The address shown belongs to a Tor exit node.' });
      if (d.tls || d.http) checks.push({ status: d.tls === 'TLSv1.3' || d.tls === 'TLSv1.2' ? 'ok' : 'warn', title: 'Connection: ' + K.esc(d.http || '') + (d.tls ? ' over ' + K.esc(d.tls) : ''), detail: 'The protocol your browser negotiated with this site.' });

      var body = '<div class="ipv"><p class="big mono" id="ip-value">' + K.esc(d.ip) + '</p>'
        + '<button type="button" class="btn" data-copy="#ip-value">Copy IP address</button></div>'
        + K.checks(checks)
        + map(cc, pt, where)
        + K.kv([['Country', flag(cc) + K.esc(country) + (cc ? ' (' + K.esc(cc) + ')' : '')], ['Data centre', d.colo ? K.esc((colo ? colo[0] + ', ' : '') + d.colo) : ''], ['Your browser\u2019s time zone', K.esc(tz)], ['Checked', K.esc(K.fmtDate(d.ts ? new Date(+d.ts * 1000) : new Date(), true))]]);
      K.report(out, {
        status: 'info', badge: 'Your IP', title: 'Your public IP address', summary: 'This is the address websites see when you connect from this network.' + (tz ? ' Your browser\u2019s time zone is ' + K.esc(tz) + '. If that is far from the country shown here, you may be using a VPN or proxy.' : ''),
        body: body,
        explain: '<p>Your public IP address belongs to the network you\u2019re on (home internet, mobile data, office or VPN), not to your device. It changes when you switch networks and sometimes when your router restarts.</p><p>The map shows the approximate area of the Cloudflare data centre that answered you, not your exact location.</p>',
        actions: ['Need to allow your address in a firewall or hosting panel (SSH, database or admin allowlists)? Copy it above. If it is IPv6, check the panel accepts IPv6, or add your IPv4 address too.', 'Checking a VPN? Turn it on and press <em>Check again</em>: the address and country should change to the VPN server\u2019s.', 'Your address changes between networks, so an allowlist entry may need updating when you work from somewhere else.'],
        docs: DOCS, share: false
      });
    }).catch(function () {
      K.error(out, 'Your connection details couldn\u2019t be read. This tool reads them from the site\u2019s CDN, which only answers on khaledbarbar.me itself (not on a local copy), and some privacy extensions block it. Try reloading the page.');
    });
  }
  K.bindForm(form, run, { auto: false, runOnLoad: true });
})();
