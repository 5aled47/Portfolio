/* Tools dashboard search: hides cards (and empty sections) that don't match; Enter opens the best match.
   Without JavaScript the form submits to /tools/ and every tool stays listed. External file so the
   Content-Security-Policy can forbid inline scripts. Only DOM text and URL-encoded values are written. */
(function () {
  'use strict';
  var form = document.getElementById('tk-find'), q = document.getElementById('tk-q'), x = document.getElementById('tk-clear'),
    n = document.getElementById('tk-none'), c = document.getElementById('tk-count'), t;
  if (!form || !q) return;
  var initial = c.textContent;                         /* "34 tools in 8 sections." written by the generator */
  function f(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function words() { return f(q.value).split(/[\s,]+/).filter(Boolean); }
  function run() {
    clearTimeout(t);
    var w = words(), shown = 0;
    document.querySelectorAll('.tk-sec').forEach(function (sec) {
      var k = 0;
      sec.querySelectorAll('.tk-card').forEach(function (el) {
        var ok = w.every(function (s) { return el.getAttribute('data-q').indexOf(s) > -1; });
        el.hidden = !ok; if (ok) k++;
      });
      sec.hidden = !k; shown += k;
    });
    var feat = document.getElementById('featured'); if (feat) feat.hidden = !!w.length;   /* featured cards repeat section cards: hidden while searching */
    n.hidden = !!shown; x.hidden = !q.value;
    c.textContent = w.length ? (shown ? shown + (shown === 1 ? ' tool matches.' : ' tools match.') : 'No tool matches.') : initial;
    history.replaceState(null, '', location.pathname + (q.value.trim() ? '?q=' + encodeURIComponent(q.value.trim()) : '') + location.hash);
    return w;
  }
  /* best match: a tool whose title contains every word, else the first visible card. Only same-site card links are followed. */
  function best(w) {
    var cards = [].slice.call(document.querySelectorAll('.tk-card')).filter(function (el) { return !el.hidden; });
    var top = cards.filter(function (el) { var h = f(el.querySelector('h3').textContent); return w.every(function (s) { return h.indexOf(s) > -1; }); })[0] || cards[0];
    return top && top.querySelector('h3 a');
  }
  q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 150); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var w = run(); if (!w.length) return;
    var a = best(w);
    if (a && a.origin === location.origin) location.href = a.href;
  });
  x.addEventListener('click', function () { q.value = ''; run(); q.focus(); });
  var p = new URLSearchParams(location.search).get('q');
  if (p) { q.value = p.slice(0, 200); run(); }
})();
