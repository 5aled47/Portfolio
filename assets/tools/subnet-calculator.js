/* Subnet Calculator: IPv4 CIDR maths (network, broadcast, usable range, masks, ranges, splitting) and basic IPv6 prefixes. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'RFC 4632: Classless Inter-domain Routing (CIDR)', u: 'https://www.rfc-editor.org/rfc/rfc4632' },
    { t: 'RFC 1918: Address allocation for private internets', u: 'https://www.rfc-editor.org/rfc/rfc1918' },
    { t: 'RFC 3021: Using 31-bit prefixes on point-to-point links', u: 'https://www.rfc-editor.org/rfc/rfc3021' },
    { t: 'RFC 6890: Special-purpose IP address registries', u: 'https://www.rfc-editor.org/rfc/rfc6890' }
  ];
  var SPLIT_MAX = 64;
  var toInt = function (ip) { return ip.split('.').reduce(function (a, o) { return (a * 256) + (+o); }, 0) >>> 0; };
  var toIp = function (n) { return [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.'); };
  var maskOf = function (p) { return p === 0 ? 0 : (0xFFFFFFFF << (32 - p)) >>> 0; };
  var bin = function (n) { return ('00000000000000000000000000000000' + n.toString(2)).slice(-32).match(/.{8}/g).join('.'); };
  /* special-purpose ranges (RFC 6890 and the RFCs it lists) */
  var RANGES = [
    ['0.0.0.0/8', '"This network" (RFC 1122)', 'Not a usable host address.'],
    ['10.0.0.0/8', 'Private (RFC 1918)', 'Not routed on the internet; use behind NAT.'],
    ['100.64.0.0/10', 'Carrier-grade NAT (RFC 6598)', 'Shared address space used by ISPs. A router WAN address here means you are behind CGNAT: no inbound port forwarding.'],
    ['127.0.0.0/8', 'Loopback (RFC 1122)', 'Always the local machine.'],
    ['169.254.0.0/16', 'Link-local (RFC 3927)', 'Self-assigned when DHCP fails. Also used for cloud metadata services (169.254.169.254).'],
    ['172.16.0.0/12', 'Private (RFC 1918)', 'Not routed on the internet; use behind NAT.'],
    ['192.0.0.0/24', 'IETF protocol assignments (RFC 6890)', 'Reserved for specific protocols.'],
    ['192.0.2.0/24', 'Documentation, TEST-NET-1 (RFC 5737)', 'For examples only; never in real use.'],
    ['192.88.99.0/24', 'Former 6to4 relay anycast (RFC 7526)', 'Deprecated.'],
    ['192.168.0.0/16', 'Private (RFC 1918)', 'Not routed on the internet; use behind NAT.'],
    ['198.18.0.0/15', 'Benchmarking (RFC 2544)', 'For network device testing.'],
    ['198.51.100.0/24', 'Documentation, TEST-NET-2 (RFC 5737)', 'For examples only; never in real use.'],
    ['203.0.113.0/24', 'Documentation, TEST-NET-3 (RFC 5737)', 'For examples only; never in real use.'],
    ['224.0.0.0/4', 'Multicast (RFC 5771)', 'Group addresses, not assignable to a single host.'],
    ['240.0.0.0/4', 'Reserved (RFC 1112)', 'Not usable on the internet.'],
    ['255.255.255.255/32', 'Limited broadcast (RFC 919)', 'Reaches every host on the local link.']
  ].map(function (r) { var p = r[0].split('/'); return { cidr: r[0], net: toInt(p[0]), pre: +p[1], name: r[1], note: r[2] }; });

  function parseMask(s) {
    s = String(s || '').trim().replace(/^\//, '');
    if (/^\d{1,2}$/.test(s)) return +s <= 32 ? +s : null;
    if (!K.isIPv4(s)) return null;
    var m = toInt(s), p = 0;
    while (p < 32 && (m & (0x80000000 >>> p))) p++;
    return maskOf(p) === m ? p : null;
  }
  function inRange(n, r) { return ((n & maskOf(r.pre)) >>> 0) === r.net; }
  function cls(n) { var o = n >>> 24; return o < 128 ? 'A' : o < 192 ? 'B' : o < 224 ? 'C' : o < 240 ? 'D (multicast)' : 'E (reserved)'; }

  K.bindForm(form, function (v) {
    var q = String(v.q || '').trim();
    if (!q) { K.fieldError(form, 'Enter an address with a prefix, for example 192.168.1.10/24.', 'q'); return; }
    if (q.indexOf(':') > -1) return ipv6(q, v);
    var parts = q.split(/\s*\/\s*|\s+/), ip = parts[0], maskIn = parts[1] || v.mask;
    if (!K.isIPv4(ip)) { K.fieldError(form, '"' + ip + '" is not a valid IPv4 address.', 'q'); return; }
    if (!maskIn) { K.fieldError(form, 'Add a prefix length (/24) or a mask (255.255.255.0).', 'mask'); return; }
    var pre = parseMask(maskIn);
    if (pre === null) { K.fieldError(form, '"' + maskIn + '" is not a valid prefix or netmask. Netmasks must be contiguous ones, like 255.255.255.0.', parts[1] ? 'q' : 'mask'); return; }
    var test = String(v.ip || '').trim(), split = String(v.split || '').trim();
    if (test && !K.isIPv4(test)) { K.fieldError(form, '"' + test + '" is not a valid IPv4 address.', 'ip'); return; }
    if (split && (!/^\d+$/.test(split) || +split <= pre || +split > 32)) { K.fieldError(form, 'The split prefix must be longer than /' + pre + ' and at most /32.', 'split'); return; }
    K.fieldError(form, '');

    var a = toInt(ip), mask = maskOf(pre), net = (a & mask) >>> 0, bc = (net | ~mask) >>> 0, size = Math.pow(2, 32 - pre);
    var first, last, usable;
    if (pre === 32) { first = last = net; usable = 1; }
    else if (pre === 31) { first = net; last = bc; usable = 2; }
    else { first = net + 1; last = bc - 1; usable = size - 2; }
    var checks = [], hit = RANGES.filter(function (r) { return inRange(a, r); }).pop();
    var partial = RANGES.filter(function (r) { return r.pre > pre && inRange(r.net, { net: net, pre: pre }); });
    if (hit) checks.push({ status: /Private|NAT/.test(hit.name) ? 'info' : 'warn', title: K.esc(ip) + ' is in ' + hit.cidr + ': ' + K.esc(hit.name), detail: K.esc(hit.note) });
    else checks.push({ status: 'ok', title: K.esc(ip) + ' is a public (globally routable) address' });
    if (hit && hit.pre > pre) checks.push({ status: 'info', title: 'The block /' + pre + ' is larger than ' + hit.cidr, detail: 'Only part of ' + toIp(net) + '/' + pre + ' falls in that range.' });
    else if (!hit && partial.length) checks.push({ status: 'info', title: 'This block contains special-purpose ranges', detail: partial.map(function (r) { return r.cidr + ' (' + K.esc(r.name) + ')'; }).join(', ') });
    if (net !== a && pre < 31) checks.push({ status: 'info', title: K.esc(ip) + ' is a host address in the network ' + toIp(net) + '/' + pre });

    if (pre < 31 && a === bc) checks.push({ status: 'warn', title: K.esc(ip) + ' is the broadcast address', detail: 'Packets to it reach every host in the subnet; don\u2019t assign it to a device.' });
    if (pre === 31) checks.push({ status: 'info', title: '/31: both addresses are usable (RFC 3021)', detail: 'Only on point-to-point links; there is no network or broadcast address.' });
    if (test) {
      var t = toInt(test), inside = ((t & mask) >>> 0) === net;
      checks.push(inside ? { status: 'ok', title: K.esc(test) + ' is inside ' + toIp(net) + '/' + pre + (pre < 31 && (t === net || t === bc) ? ', but it is the ' + (t === net ? 'network' : 'broadcast') + ' address' : '') }
        : { status: 'warn', title: K.esc(test) + ' is not inside ' + toIp(net) + '/' + pre, detail: 'It belongs to ' + toIp((t & mask) >>> 0) + '/' + pre + '.' });
    }

    var body = '<h3>Subnet</h3>' + K.kv([
      ['Network', '<span class="mono">' + toIp(net) + '/' + pre + '</span>'],
      ['Netmask', '<span class="mono">' + toIp(mask) + '</span>'],
      ['Wildcard mask', '<span class="mono">' + toIp((~mask) >>> 0) + '</span>'],
      ['Broadcast', pre >= 31 ? 'none' : '<span class="mono">' + toIp(bc) + '</span>'],
      ['Usable range', '<span class="mono">' + toIp(first) + (first !== last ? ' \u2013 ' + toIp(last) : '') + '</span>'],
      ['Usable hosts', usable.toLocaleString()],
      ['Total addresses', size.toLocaleString()],
      ['Class (historical)', cls(a)],
      ['Integer / hex', '<span class="mono">' + a + ' / 0x' + ('0000000' + a.toString(16)).slice(-8) + '</span>']
    ]);
    body += '<h3>Binary</h3>' + K.code(['Address   ' + bin(a), 'Netmask   ' + bin(mask), 'Network   ' + bin(net), 'Broadcast ' + bin(bc), '', 'Prefix: the first ' + pre + ' bits are the network part.'].join('\n'), { label: 'Binary view' });
    if (split) {
      var sp = +split, count = Math.pow(2, sp - pre), step = Math.pow(2, 32 - sp), rows = [];
      for (var i = 0; i < Math.min(count, SPLIT_MAX); i++) {
        var sn = net + i * step, sb = sn + step - 1;
        var u = sp === 32 ? toIp(sn) : sp === 31 ? toIp(sn) + ' \u2013 ' + toIp(sb) : toIp(sn + 1) + ' \u2013 ' + toIp(sb - 1);
        rows.push([{ cls: 'mono sn', html: toIp(sn) + '/' + sp }, { cls: 'mono sn', html: u }, { cls: 'mono sn', html: sp >= 31 ? 'none' : toIp(sb) }]);
      }
      body += '<h3>Split into /' + sp + ' (' + count.toLocaleString() + ' subnets of ' + step.toLocaleString() + ' addresses)</h3>' + K.table(['Subnet', 'Usable range', 'Broadcast'], rows, { label: 'Subnets' }) + (count > SPLIT_MAX ? '<p>Showing the first ' + SPLIT_MAX + ' of ' + count.toLocaleString() + '.</p>' : '');
    }
    K.report(out, {
      status: 'ok', badge: 'Result', title: toIp(net) + '/' + pre + ': ' + usable.toLocaleString() + ' usable address' + (usable === 1 ? '' : 'es'),
      summary: 'Netmask ' + toIp(mask) + (pre < 31 ? ', hosts ' + toIp(first) + ' to ' + toIp(last) + ', broadcast ' + toIp(bc) + '.' : '.'),
      checks: checks, body: body,
      explain: '<p>The network address is the input with its host bits (the last ' + (32 - pre) + ') set to 0, and the broadcast address has them all set to 1. ' + (pre < 31 ? 'Everything between is usable by devices; the router usually takes the first or last one.' : pre === 31 ? 'A /31 has no room for network and broadcast addresses, so RFC 3021 lets both be used on point-to-point links.' : 'A /32 is exactly one address.') + '</p>',
      actions: hit && /Documentation/.test(hit.name) ? ['This is a documentation range: replace it with a real address before you use the configuration.'] : [],
      docs: DOCS
    });
  });

  /* ---- IPv6: prefix information with BigInt ---- */
  function v6big(s) { var f = K.expandIPv6(s); return f ? BigInt('0x' + f.replace(/:/g, '')) : null; }
  function v6str(n) {
    var h = n.toString(16).padStart(32, '0').match(/.{4}/g).map(function (x) { return x.replace(/^0+(?=.)/, ''); });
    var best = -1, len = 0;
    for (var i = 0; i < 8; i++) { if (h[i] !== '0') continue; var j = i; while (j < 8 && h[j] === '0') j++; if (j - i > len && j - i > 1) { best = i; len = j - i; } i = j; }
    if (best < 0) return h.join(':');
    return h.slice(0, best).join(':') + '::' + h.slice(best + len).join(':');
  }
  function ipv6(q, v) {
    if (typeof BigInt === 'undefined') { K.fieldError(form, 'Your browser is too old for IPv6 maths here.', 'q'); return; }
    var p = q.split('/'), pre = p[1] === undefined ? (String(v.mask || '').replace(/^\//, '') || '128') : p[1];
    var a = v6big(p[0].trim());
    if (a === null) { K.fieldError(form, '"' + p[0] + '" is not a valid IPv6 address.', 'q'); return; }
    if (!/^\d{1,3}$/.test(pre) || +pre > 128) { K.fieldError(form, 'An IPv6 prefix length is a number from 0 to 128.', 'q'); return; }
    var test = String(v.ip || '').trim(), t = test ? v6big(test) : null;
    if (test && t === null) { K.fieldError(form, '"' + test + '" is not a valid IPv6 address.', 'ip'); return; }
    K.fieldError(form, '');
    pre = +pre;
    var ALL = (BigInt(1) << BigInt(128)) - BigInt(1), host = (BigInt(1) << BigInt(128 - pre)) - BigInt(1), mask = ALL ^ host, net = a & mask, last = net | host;
    var size = BigInt(1) << BigInt(128 - pre), n64 = pre <= 64 ? (BigInt(1) << BigInt(64 - pre)) : null;
    var checks = [], top = a >> BigInt(112);
    if (pre > 64 && pre < 127) checks.push({ status: 'warn', title: 'Longer than /64', detail: 'SLAAC and most LANs need a /64. Longer prefixes suit point-to-point links (/127) and single addresses (/128).' });
    if ((top & BigInt(0xfe00)) === BigInt(0xfc00)) checks.push({ status: 'info', title: 'Unique local address (fc00::/7, RFC 4193)', detail: 'The IPv6 equivalent of private space; not routed on the internet.' });
    else if ((top & BigInt(0xffc0)) === BigInt(0xfe80)) checks.push({ status: 'info', title: 'Link-local (fe80::/10)', detail: 'Valid only on one link; every interface has one.' });
    else if ((a >> BigInt(96)) === BigInt(0x20010db8)) checks.push({ status: 'warn', title: 'Documentation prefix (2001:db8::/32, RFC 3849)', detail: 'For examples only.' });
    else if ((top & BigInt(0xe000)) === BigInt(0x2000)) checks.push({ status: 'ok', title: 'Global unicast (2000::/3)' });
    else if ((top & BigInt(0xff00)) === BigInt(0xff00)) checks.push({ status: 'info', title: 'Multicast (ff00::/8)' });
    if (test) { var inside = (t & mask) === net; checks.push(inside ? { status: 'ok', title: K.esc(test) + ' is inside ' + v6str(net) + '/' + pre } : { status: 'warn', title: K.esc(test) + ' is not inside ' + v6str(net) + '/' + pre }); }
    if (v.split) checks.push({ status: 'info', title: 'Splitting is available for IPv4 only' });
    K.report(out, {
      status: 'ok', badge: 'Result', title: v6str(net) + '/' + pre,
      summary: 'An IPv6 /' + pre + (n64 !== null ? ' holds ' + n64.toLocaleString() + ' /64 subnet' + (n64 === BigInt(1) ? '' : 's') + '.' : ' is smaller than a /64.'),
      checks: checks,
      body: '<h3>Prefix</h3>' + K.kv([
        ['Network', '<span class="mono">' + v6str(net) + '/' + pre + '</span>'],
        ['First address', '<span class="mono">' + v6str(net) + '</span>'],
        ['Last address', '<span class="mono">' + v6str(last) + '</span>'],
        ['Expanded', '<span class="mono">' + K.expandIPv6(v6str(net)) + '</span>'],
        ['Addresses', pre >= 64 ? size.toLocaleString() : '2^' + (128 - pre)],
        ['/64 subnets', n64 !== null ? n64.toLocaleString() : 'none (prefix is longer than /64)']
      ]),
      explain: '<p>IPv6 has no broadcast address, and subnets are normally /64: the first 64 bits are the network and the last 64 the interface identifier. ISPs usually delegate a /48 or /56 to a site, which gives 65,536 or 256 /64s.</p>',
      actions: [], docs: [{ t: 'RFC 4291: IPv6 addressing architecture', u: 'https://www.rfc-editor.org/rfc/rfc4291' }, { t: 'RFC 6177: IPv6 address assignment to end sites', u: 'https://www.rfc-editor.org/rfc/rfc6177' }]
    });
  }
})();
