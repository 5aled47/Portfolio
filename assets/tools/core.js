/* Hosting Toolkit core: shared helpers for every tool page under /tools/.
   Loaded with `defer` before the tool's own script. Everything runs in the visitor's browser.
   Exposes window.KT. No dependencies.

   The six parts every tool page provides:
     1. a simple form (.tform)                 -> KT.bindForm()
     2. an easy-to-read result                 -> KT.report({ status, title, summary, checks })
     3. a technical explanation                -> report.explain
     4. recommended actions                    -> report.actions
     5. documentation links                    -> not shown (removed from the pages at the owner's request)
     6. a shareable report                     -> the form values live in the URL (?a=..), so a copied
                                                  link re-runs the same check; plus Copy results / Print. */
(function () {
  'use strict';

  /* ---------------- small helpers ---------------- */
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fmtDuration(sec) {
    sec = Math.round(+sec || 0);
    if (sec < 60) return sec + ' s';
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60, out = [];
    if (d) out.push(d + ' d'); if (h) out.push(h + ' h'); if (m) out.push(m + ' min'); if (s && !d) out.push(s + ' s');
    return out.slice(0, 2).join(' ');
  }
  function fmtDate(d, withTime) {
    if (!(d instanceof Date)) d = new Date(d);
    if (isNaN(d)) return '';
    var o = { year: 'numeric', month: 'short', day: 'numeric' };
    if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; }
    return d.toLocaleString(undefined, o);
  }
  function daysBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }

  /* ---------------- input normalisation ---------------- */
  var IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  function isIPv4(s) { return IPV4.test(s); }
  function isIPv6(s) {
    if (!/^[0-9a-f:.]+$/i.test(s) || s.indexOf(':') < 0) return false;
    try { new URL('http://[' + s + ']/'); return true; } catch (e) { return false; }
  }
  function isIP(s) { return isIPv4(s) || isIPv6(s); }
  /* Accepts "https://www.Example.com/path?x", "example.com.", "exämple.com" ; returns {host} or {error}. */
  function normalizeHost(input, opts) {
    opts = opts || {};
    var s = String(input || '').trim();
    if (!s) return { error: 'Enter a domain name, for example example.com.' };
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@/]*@/, '');
    s = s.split(/[/?#]/)[0];
    if (/^\[.*\]/.test(s)) s = s.slice(1, s.indexOf(']'));
    else if ((s.match(/:/g) || []).length === 1) s = s.split(':')[0];
    s = s.replace(/\.$/, '').toLowerCase();
    if (isIP(s)) return opts.allowIP ? { host: s, ip: true } : { error: 'Enter a domain name rather than an IP address.' };
    if (opts.allowUnderscore === undefined) opts.allowUnderscore = true;
    var ascii;
    try { ascii = new URL('http://' + s.replace(/_/g, 'x') + '/').hostname; } catch (e) { return { error: '"' + input + '" is not a valid domain name.' }; }
    if (s.indexOf('_') > -1) {           /* URL() refuses underscores; keep the labels that have them */
      var a = ascii.split('.'), o = s.split('.');
      ascii = a.map(function (l, i) { return /_/.test(o[i]) ? o[i] : l; }).join('.');
    }
    if (ascii.length > 253 || ascii.indexOf('.') < 0 || !/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*\.(xn--[a-z0-9-]+|[a-z]{2,63})$/.test(ascii))
      return { error: '"' + input + '" is not a valid domain name.' };
    return { host: ascii };
  }
  /* The registrable part is not knowable without the public suffix list; this is a good-enough guess
     for display only (example.co.uk handled). Never used for a check that must be exact. */
  var SLD2 = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/;
  function apexGuess(host) { var p = host.split('.'); return p.slice(SLD2.test(host) ? -3 : -2).join('.'); }

  /* ---------------- DNS over HTTPS (Cloudflare and Google JSON APIs) ---------------- */
  var TYPES = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, HINFO: 13, MX: 15, TXT: 16, AAAA: 28, SRV: 33, NAPTR: 35, DS: 43, RRSIG: 46, NSEC: 47, DNSKEY: 48, NSEC3: 50, TLSA: 52, CDS: 59, CDNSKEY: 60, SVCB: 64, HTTPS: 65, SPF: 99, CAA: 257 };
  var TYPE_NAME = {}; Object.keys(TYPES).forEach(function (k) { TYPE_NAME[TYPES[k]] = k; });
  var RCODE = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
  var RESOLVERS = {
    cloudflare: { name: 'Cloudflare (1.1.1.1)', url: 'https://cloudflare-dns.com/dns-query' },
    google: { name: 'Google (8.8.8.8)', url: 'https://dns.google/resolve' }
  };
  var dnsCache = new Map();
  /* dns('example.com','MX',{resolver:'google',dnssec:true}) ->
     { ok, rcode, rcodeName, ad, answers:[{name,type,ttl,data}], authority:[..], resolver, ms }
     ok is false only for network/HTTP failures; NXDOMAIN is ok:true with rcodeName 'NXDOMAIN'. */
  function dns(name, type, opts) {
    opts = opts || {};
    var r = RESOLVERS[opts.resolver || 'cloudflare'];
    var key = (opts.resolver || 'cloudflare') + '|' + name + '|' + type + '|' + !!opts.dnssec + '|' + !!opts.cd;
    if (!opts.fresh && dnsCache.has(key)) return dnsCache.get(key);
    var url = r.url + '?name=' + encodeURIComponent(name) + '&type=' + encodeURIComponent(type) + (opts.dnssec ? '&do=1' : '') + (opts.cd ? '&cd=1' : '');
    var t0 = performance.now();
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctrl && setTimeout(function () { ctrl.abort(); }, opts.timeout || 9000);
    var p = fetch(url, { headers: { accept: 'application/dns-json' }, signal: ctrl && ctrl.signal, cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (j) {
      var map = function (a) { return { name: (a.name || '').replace(/\.$/, ''), type: TYPE_NAME[a.type] || String(a.type), ttl: a.TTL, data: a.data }; };
      return { ok: true, rcode: j.Status, rcodeName: RCODE[j.Status] || ('RCODE ' + j.Status), ad: !!j.AD, tc: !!j.TC,
        answers: (j.Answer || []).map(map), authority: (j.Authority || []).map(map), comment: j.Comment || '',
        resolver: r.name, ms: Math.round(performance.now() - t0) };
    }).catch(function (e) {
      dnsCache.delete(key);
      return { ok: false, error: e.name === 'AbortError' ? 'The DNS service did not answer in time.' : 'The DNS service could not be reached (' + e.message + ').', answers: [], authority: [], resolver: r.name };
    }).finally(function () { if (timer) clearTimeout(timer); });
    dnsCache.set(key, p);
    return p;
  }
  /* answers of exactly this type (skips the CNAME chain lines) */
  function only(res, type) { return (res.answers || []).filter(function (a) { return a.type === type; }); }
  /* TXT data arrives as '"part one" "part two"': join the parts and unescape */
  function txt(data) {
    var parts = String(data).match(/"((?:[^"\\]|\\.)*)"/g);
    if (!parts) return String(data);
    return parts.map(function (p) { return p.slice(1, -1).replace(/\\(\d{3})/g, function (m, d) { return String.fromCharCode(+d); }).replace(/\\(.)/g, '$1'); }).join('');
  }
  function ptrName(ip) {
    if (isIPv4(ip)) return ip.split('.').reverse().join('.') + '.in-addr.arpa';
    var full = expandIPv6(ip); if (!full) return null;
    return full.replace(/:/g, '').split('').reverse().join('.') + '.ip6.arpa';
  }
  function expandIPv6(ip) {
    try { ip = new URL('http://[' + ip + ']/').hostname.slice(1, -1); } catch (e) { return null; }
    var halves = ip.split('::'), a = halves[0] ? halves[0].split(':') : [], b = halves[1] ? halves[1].split(':') : [];
    if (halves.length === 1) b = [];
    var fill = 8 - a.length - b.length; if (fill < 0) return null;
    var all = a.concat(Array(halves.length > 1 ? fill : 0).fill('0'), b);
    if (all.length !== 8) return null;
    return all.map(function (h) { return ('0000' + h).slice(-4); }).join(':');
  }

  /* ---------------- fetch JSON from a public API with a timeout ---------------- */
  function getJSON(url, opts) {
    opts = opts || {};
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctrl && setTimeout(function () { ctrl.abort(); }, opts.timeout || 15000);
    return fetch(url, { signal: ctrl && ctrl.signal, headers: opts.headers || {}, cache: opts.cache || 'default' }).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      return r.json();
    }).catch(function (e) {
      if (e.name === 'AbortError') { var t = new Error('The service did not answer in time.'); t.timeout = true; throw t; }
      throw e;
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  /* ---------------- URL state: shareable links ---------------- */
  function params() { var o = {}; new URLSearchParams(location.search).forEach(function (v, k) { o[k] = v; }); return o; }
  function setParams(obj) {
    var u = new URLSearchParams();
    Object.keys(obj).forEach(function (k) { var v = obj[k]; if (v !== '' && v != null && v !== false) u.set(k, v === true ? '1' : v); });
    var s = u.toString();
    history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
  }
  function shareUrl() { return location.href; }

  /* Collect a form's named fields into a flat object. Checkboxes: '1' when checked (or their value if
     several share a name, joined with commas). Fields with data-noshare are left out of the URL
     (use it for anything sensitive). */
  function readForm(form) {
    var o = {}, share = {};
    $$('input,select,textarea', form).forEach(function (el) {
      if (!el.name || el.disabled) return;
      var v;
      if (el.type === 'checkbox') {
        var group = $$('input[type="checkbox"][name="' + el.name + '"]', form);
        if (group.length > 1) { v = group.filter(function (g) { return g.checked; }).map(function (g) { return g.value; }).join(','); }
        else v = el.checked ? (el.value && el.value !== 'on' ? el.value : '1') : '';
      } else if (el.type === 'radio') { if (!el.checked) return; v = el.value; }
      else v = el.value;
      o[el.name] = v;
      /* a lone checkbox that is checked by default records "0" when unticked, so the link keeps that choice */
      if (!el.hasAttribute('data-noshare')) share[el.name] = (v === '' && el.type === 'checkbox' && el.defaultChecked && $$('input[type="checkbox"][name="' + el.name + '"]', form).length === 1) ? '0' : v;
    });
    return { values: o, share: share };
  }
  function fillForm(form, p) {
    var any = false;
    /* matched by comparing names (a URL key is never put inside a selector), and data-noshare fields are
       never filled from the URL: they are not in shared links, so a link that sets one was crafted */
    var fields = $$('input,select,textarea', form).filter(function (el) { return el.name && !el.hasAttribute('data-noshare'); });
    Object.keys(p).forEach(function (k) {
      var els = fields.filter(function (el) { return el.name === k; }); if (!els.length) return;
      any = true;
      els.forEach(function (el) {
        if (el.type === 'checkbox') el.checked = els.length > 1 ? p[k].split(',').indexOf(el.value) > -1 : p[k] === '1' || p[k] === el.value;
        else if (el.type === 'radio') el.checked = el.value === p[k];
        else el.value = p[k];
      });
    });
    /* a checkbox group absent from the URL means "none checked" only if other fields are present */
    return any;
  }
  /* bindForm(form, run, {auto:true, live:false})
     run(values, form) may return a promise. Submitting stores the shareable values in the URL.
     On load, if the URL carries values for this form, the form is filled and run once (auto).
     live:true re-runs on every change (for generators), debounced. */
  function bindForm(form, run, opts) {
    opts = opts || {};
    if (typeof form === 'string') form = $(form);
    var btn = $('button[type="submit"]', form), busy = false, timer;
    function go(fromUrl) {
      if (busy) return;
      var r = readForm(form);
      if (!fromUrl) setParams(r.share);
      var out = run(r.values, form);
      if (out && typeof out.then === 'function') {
        busy = true; if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
        out.catch(function (e) { console.error(e); }).finally(function () { busy = false; if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } });
      }
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); go(false); });
    if (opts.live) form.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { go(false); }, opts.wait || 250); });
    if (opts.live) form.addEventListener('change', function () { clearTimeout(timer); timer = setTimeout(function () { go(false); }, 60); });
    var p = params();
    if (fillForm(form, p) && opts.auto !== false) go(true);
    else if (opts.runOnLoad) go(true);
    return { run: function () { go(false); } };
  }
  function fieldError(form, msg, field) {
    var e = $('.err', form);
    $$('[aria-invalid]', form).forEach(function (x) { x.removeAttribute('aria-invalid'); });
    if (e) e.textContent = msg || '';
    if (msg && field) { field = typeof field === 'string' ? $('[name="' + field + '"]', form) : field; if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); } }
    return !msg;
  }

  /* ---------------- rendering ---------------- */
  var LABEL = { ok: 'Pass', warn: 'Warning', fail: 'Problem', info: 'Info' };
  var ICON = { ok: '&#10003;', warn: '!', fail: '&#10005;', info: 'i' };
  function busyMsg(el, msg) { el.innerHTML = '<p class="busy" role="status">' + esc(msg || 'Checking\u2026') + '</p>'; }
  function errorMsg(el, msg) { el.innerHTML = '<div class="alert" role="alert"><strong>That didn\u2019t work.</strong> ' + msg + '</div>'; }
  function badge(status, text) { return '<span class="badge badge--' + status + '">' + esc(text || LABEL[status]) + '</span>'; }
  function checks(list) {
    if (!list || !list.length) return '';
    return '<ul class="ck">' + list.map(function (c) {
      var s = c.status || 'info';
      return '<li class="ck--' + s + '"><span class="ck__i" aria-hidden="true">' + ICON[s] + '</span><div><strong><span class="sr-only">' + LABEL[s] + ': </span>' + c.title + '</strong>' + (c.detail ? '<span class="d">' + c.detail + '</span>' : '') + '</div></li>';
    }).join('') + '</ul>';
  }
  function table(head, rows, cls) {
    return '<div class="tbl" role="region" tabindex="0" aria-label="' + esc(cls && cls.label || 'Results table') + '"><table><thead><tr>' + head.map(function (h) { return '<th scope="col">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return typeof c === 'object' && c ? '<td class="' + (c.cls || '') + '">' + c.html + '</td>' : '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  var codeN = 0;
  function code(text, opts) {
    opts = opts || {}; var id = 'kt-code-' + (++codeN);
    return '<div class="code"><pre id="' + id + '"' + (opts.wrap ? ' class="wrap"' : '') + (opts.label ? ' aria-label="' + esc(opts.label) + '"' : '') + ' tabindex="0">' + esc(text) + '</pre><button type="button" class="copy" data-copy="#' + id + '">Copy</button></div>';
  }
  function kv(pairs) { return '<dl class="kv">' + pairs.filter(function (p) { return p && p[1] !== undefined && p[1] !== null && p[1] !== ''; }).map(function (p) { return '<dt>' + p[0] + '</dt><dd>' + p[1] + '</dd>'; }).join('') + '</dl>'; }
  function docsList(docs) {
    return '<ul>' + docs.map(function (d) { return '<li><a href="' + esc(d.u) + '" target="_blank" rel="noopener">' + esc(d.t) + '<span class="sr-only"> (opens in a new tab)</span></a> <span aria-hidden="true">&#8599;</span></li>'; }).join('') + '</ul>';
  }
  /* report(el, r): r = {
       status: 'ok'|'warn'|'fail'|'info', title, summary (html),
       checks: [{status,title(html),detail(html)}],
       body: html (data tables, generated code, ...),
       explain: html, actions: [html], docs: [{t,u}],
       text: plain-text version for "Copy results" (optional; built from checks when absent),
       share: true (default) }  */
  var repN = 0;
  function report(el, r) {
    var id = 'rep-' + (++repN), st = r.status || 'info';
    var html = '<section class="rep" aria-labelledby="' + id + '">'
      + '<div class="rep__sum rep__sum--' + st + '">' + badge(st, r.badge) + '<div><h2 id="' + id + '" tabindex="-1">' + r.title + '</h2>' + (r.summary ? '<p>' + r.summary + '</p>' : '') + '</div></div>'
      + '<div class="rep__b">'
      + checks(r.checks)
      + (r.body || '')
      /* "What this means" and "Recommended actions" were removed at the owner's request (explain is ignored).
         Only the troubleshooting guides (advice: true) still list their fix steps: there, they are the answer. */
      + (r.advice && r.actions && r.actions.length ? '<h3>What to do</h3><ol>' + r.actions.map(function (a) { return '<li>' + a + '</li>'; }).join('') + '</ol>' : '')
      + '</div>'
      + (r.share === false ? '' : '<div class="rep__share"><span class="lbl">Share this report:</span><button type="button" class="btn" data-kt="link">Copy link</button><button type="button" class="btn" data-kt="text">Copy results</button><button type="button" class="btn" data-kt="print">Print or save as PDF</button><span class="st" role="status" aria-live="polite"></span></div>')
      + '</section>';
    el.innerHTML = html;
    var sec = el.firstElementChild;
    sec._ktText = r.text || plainText(r);
    if (r.focus !== false) { var h = $('#' + id); if (h) h.focus({ preventScroll: true }); if (!reduce) sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); else sec.scrollIntoView({ block: 'nearest' }); }
    return sec;
  }
  function strip(h) { var d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
  function plainText(r) {
    var lines = [strip(r.title)];
    if (r.summary) lines.push(strip(r.summary));
    (r.checks || []).forEach(function (c) { lines.push('[' + LABEL[c.status || 'info'] + '] ' + strip(c.title) + (c.detail ? ' - ' + strip(c.detail) : '')); });
    if (r.advice && r.actions && r.actions.length) { lines.push('', 'What to do:'); r.actions.forEach(function (a, i) { lines.push((i + 1) + '. ' + strip(a)); }); }
    lines.push('', 'Report: ' + location.href);
    return lines.join('\n');
  }

  /* ---------------- clipboard ---------------- */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); } finally { t.remove(); }
    });
  }
  function flash(btn, msg) {
    var bar = btn.closest('.rep__share'), st = bar && $('.st', bar);
    if (st) { st.textContent = ''; setTimeout(function () { st.textContent = msg; }, 30); }
    else { var old = btn.textContent; btn.textContent = msg; setTimeout(function () { btn.textContent = old; }, 1600); }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (b) {
      var src = $(b.getAttribute('data-copy'));
      if (src) copyText(src.value != null && src.tagName !== 'PRE' ? src.value : src.textContent).then(function () { flash(b, 'Copied'); }, function () { flash(b, 'Press Ctrl+C'); });
      return;
    }
    var k = e.target.closest('[data-kt]');
    if (!k) return;
    var what = k.getAttribute('data-kt'), sec = k.closest('.rep');
    if (what === 'link') copyText(shareUrl()).then(function () { flash(k, 'Link copied. Opening it re-runs this check.'); }, function () { flash(k, 'Copy the address bar instead.'); });
    if (what === 'text') copyText(sec && sec._ktText || '').then(function () { flash(k, 'Results copied.'); }, function () { flash(k, 'Could not copy.'); });
    if (what === 'print') window.print();
  });

  /* ---------------- random (for generators) ---------------- */
  function randomString(len, alphabet) {
    alphabet = alphabet || 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var out = '', max = 256 - (256 % alphabet.length), buf = new Uint8Array(len * 2);
    while (out.length < len) {
      crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length && out.length < len; i++) if (buf[i] < max) out += alphabet[buf[i] % alphabet.length];
    }
    return out;
  }

  window.KT = {
    esc: esc, $: $, $$: $$, reduce: reduce,
    fmtDuration: fmtDuration, fmtDate: fmtDate, daysBetween: daysBetween,
    isIP: isIP, isIPv4: isIPv4, isIPv6: isIPv6, expandIPv6: expandIPv6, normalizeHost: normalizeHost, apexGuess: apexGuess,
    dns: dns, only: only, txt: txt, ptrName: ptrName, TYPES: TYPES, RESOLVERS: RESOLVERS,
    getJSON: getJSON,
    params: params, setParams: setParams, readForm: readForm, fillForm: fillForm, bindForm: bindForm, fieldError: fieldError,
    report: report, checks: checks, table: table, code: code, kv: kv, badge: badge, docsList: docsList, busy: busyMsg, error: errorMsg,
    copyText: copyText, randomString: randomString, strip: strip
  };
})();
