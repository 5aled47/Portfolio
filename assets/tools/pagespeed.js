/* PageSpeed and Core Web Vitals: calls Google's PageSpeed Insights API and summarises field data, scores and opportunities. */
(function () {
  'use strict';
  /* Google allows keyless calls to the PageSpeed Insights API but rate-limits them hard (HTTP 429 was seen in testing).
     The site owner can create an API key in the Google Cloud console, restrict it to the PageSpeed Insights API and to
     HTTP referrers on khaledbarbar.me, and paste it here. A referrer-restricted browser key is designed to be public. */
  var API_KEY = '';

  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var API = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
  var DOCS = [
    { t: 'Google: About PageSpeed Insights', u: 'https://developers.google.com/speed/docs/insights/v5/about' },
    { t: 'web.dev: Web Vitals', u: 'https://web.dev/articles/vitals' },
    { t: 'web.dev: Optimize Time to First Byte', u: 'https://web.dev/articles/optimize-ttfb' }
  ];
  var FIELD = [
    ['LARGEST_CONTENTFUL_PAINT_MS', 'Largest Contentful Paint (LCP)', 'ms', true],
    ['INTERACTION_TO_NEXT_PAINT', 'Interaction to Next Paint (INP)', 'ms', true],
    ['CUMULATIVE_LAYOUT_SHIFT_SCORE', 'Cumulative Layout Shift (CLS)', 'cls', true],
    ['FIRST_CONTENTFUL_PAINT_MS', 'First Contentful Paint (FCP)', 'ms'],
    ['EXPERIMENTAL_TIME_TO_FIRST_BYTE', 'Time to First Byte (TTFB)', 'ms']
  ];
  var CAT = { FAST: ['ok', 'Good'], AVERAGE: ['warn', 'Needs improvement'], SLOW: ['fail', 'Poor'] };
  var LAB = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index', 'server-response-time'];

  function md(s) { /* Lighthouse descriptions use [text](url) links */
    return esc(s || '').replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, function (m, t, u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + t + '<span class="sr-only"> (opens in a new tab)</span></a>'; });
  }
  var fmtMs = function (v) { return v >= 1000 ? (v / 1000).toFixed(1) + ' s' : Math.round(v) + ' ms'; };
  var stat = function (score) { return score == null ? 'info' : score >= 0.9 ? 'ok' : score >= 0.5 ? 'warn' : 'fail'; };

  K.bindForm(form, function (v) {
    var s = String(v.url || '').trim(), u;
    if (!s) { K.fieldError(form, 'Enter the address of a page, for example https://example.com/.', 'url'); return; }
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
    try { u = new URL(s); } catch (e) { u = null; }
    if (!u || !/^https?:$/.test(u.protocol) || u.hostname.indexOf('.') < 0 || /^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) { K.fieldError(form, 'Enter a public web address, for example https://example.com/.', 'url'); return; }
    K.fieldError(form, '');
    var strategy = v.strategy === 'desktop' ? 'desktop' : 'mobile';
    var q = API + '?url=' + encodeURIComponent(u.href) + '&strategy=' + strategy + '&category=performance&category=accessibility&category=best-practices&category=seo' + (API_KEY ? '&key=' + encodeURIComponent(API_KEY) : '');
    var web = 'https://pagespeed.web.dev/analysis?url=' + encodeURIComponent(u.href) + '&form_factor=' + strategy;
    K.busy(out, 'Google is loading and testing ' + u.href + ' (' + strategy + '). This usually takes 20 to 60 seconds\u2026');
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 90000);
    return fetch(q, { signal: ctrl.signal }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, ok: r.ok, j: j }; });
    }).then(function (res) {
      if (res.status === 429) return fail('Google\u2019s free test limit has been reached', 'PageSpeed Insights limits how many tests can run without an API key, and this page shares that limit with everyone using it. Try again later, or run the same test on Google\u2019s own site:', web);
      if (!res.ok || !res.j.lighthouseResult) {
        var msg = res.j.error && res.j.error.message || 'HTTP ' + res.status;
        return fail('Google could not test this page', esc(msg.replace(/^Lighthouse returned error:\s*/, 'Lighthouse error: ').replace(/\.\s*$/, '')) + '. This usually means the page did not load for Google (blocked, password-protected, redirecting in a loop, or very slow). Check it opens in a private window, or try it on Google\u2019s site:', web);
      }
      render(res.j, u.href, strategy, web);
    }, function (e) {
      fail(e.name === 'AbortError' ? 'The test took longer than 90 seconds' : 'PageSpeed Insights could not be reached', e.name === 'AbortError' ? 'Very slow pages can time out. Try again, or run it on Google\u2019s site:' : 'Check your connection, or run the test on Google\u2019s site:', web);
    }).finally(function () { clearTimeout(timer); });
  });

  function fail(title, text, web) {
    K.error(out, '<strong>' + title + '.</strong> ' + text + ' <a href="' + esc(web) + '" target="_blank" rel="noopener">open this test on pagespeed.web.dev<span class="sr-only"> (opens in a new tab)</span></a>.');
  }

  function fieldBlock(le, label) {
    if (!le || !le.metrics || !Object.keys(le.metrics).length) return null;
    var rows = [], checks = [];
    FIELD.forEach(function (f) {
      var m = le.metrics[f[0]]; if (!m) return;
      var val = f[2] === 'cls' ? (m.percentile / 100).toFixed(2) : fmtMs(m.percentile), c = Object.prototype.hasOwnProperty.call(CAT, m.category) ? CAT[m.category] : ['info', String(m.category || '')];
      rows.push([f[1] + (f[3] ? ' <span class="badge badge--info">Core Web Vital</span>' : ''), { cls: 'num', html: val }, K.badge(c[0], c[1])]);
      if (f[3]) checks.push({ status: c[0], title: label + ' ' + f[1].replace(/ \(.*/, '') + ': ' + esc(val) + ' (' + esc(c[1].toLowerCase()) + ')' });
    });
    return { rows: rows, checks: checks, overall: le.overall_category };
  }

  function render(j, url, strategy, web) {
    var lh = j.lighthouseResult, A = lh.audits || {}, C = lh.categories || {}, checks = [], body = '', actions = [];
    /* field data: the URL itself, else the whole origin */
    var page = fieldBlock(j.loadingExperience && !j.loadingExperience.origin_fallback ? j.loadingExperience : null, 'Page');
    var origin = fieldBlock(j.originLoadingExperience, 'Site');
    var field = page || origin;
    if (field) {
      checks = checks.concat(field.checks);
      body += '<h3>Real users, last 28 days (' + (page ? 'this page' : 'whole site: not enough data for this page alone') + ')</h3>' + K.table(['Metric (75th percentile)', 'Value', 'Rating'], field.rows, { label: 'Field data' });
      if (field.overall) checks.unshift({ status: field.overall === 'FAST' ? 'ok' : field.overall === 'AVERAGE' ? 'warn' : 'fail', title: 'Core Web Vitals assessment: ' + (field.overall === 'FAST' ? 'passed' : 'failed'), detail: 'Based on real Chrome users of ' + (page ? 'this page' : 'this site') + '.' });
    } else {
      checks.push({ status: 'info', title: 'No real-user data', detail: 'Google has no Chrome User Experience Report data for this URL or its site, usually because it gets too little traffic. The Lighthouse results below are a lab test only.' });
    }

    /* scores */
    var cats = ['performance', 'accessibility', 'best-practices', 'seo'].filter(function (k) { return C[k]; });
    body += '<h3>Lighthouse scores (' + strategy + ')</h3>' + K.kv(cats.map(function (k) {
      var s = C[k].score; return [esc(C[k].title), s == null ? 'n/a' : K.badge(stat(s), String(Math.round(s * 100)))];
    }));
    var perf = C.performance && C.performance.score;
    if (perf != null) checks.push({ status: stat(perf), title: 'Lighthouse performance score: ' + Math.round(perf * 100), detail: 'A lab test on a simulated ' + (strategy === 'mobile' ? 'mid-range phone on a slow 4G connection' : 'desktop') + '. Scores vary a few points between runs.' });

    /* lab metrics */
    var labRows = LAB.filter(function (k) { return A[k] && A[k].displayValue; }).map(function (k) { return [esc(A[k].title), { cls: 'num', html: esc(A[k].displayValue) }, K.badge(stat(A[k].score), A[k].score == null ? 'Info' : A[k].score >= 0.9 ? 'Good' : A[k].score >= 0.5 ? 'Average' : 'Poor')]; });
    if (labRows.length) body += '<h3>Lab metrics</h3>' + K.table(['Metric', 'Value', 'Rating'], labRows, { label: 'Lab metrics' });
    var srt = A['server-response-time'];
    if (srt && srt.score != null && srt.score < 0.9) { checks.push({ status: 'warn', title: 'Slow server response: ' + esc(srt.displayValue || ''), detail: 'The server took long to send the first byte of the page. This one is usually about the hosting: page caching, PHP and database speed, or server location.' }); actions.push('Speed up the server response: turn on full-page caching (or a CDN that caches HTML), check slow plugins or queries, and consider a server closer to your visitors.'); }

    /* opportunities */
    var savings = function (a) { var d = a.details || {}; if (d.overallSavingsMs) return d.overallSavingsMs; var m = a.metricSavings || {}; return (m.LCP || 0) + (m.FCP || 0) + (m.TBT || 0); };
    var opps = Object.keys(A).map(function (k) { return A[k]; }).filter(function (a) {
      return a.score != null && a.score < 0.9 && ((a.details && a.details.type === 'opportunity') || savings(a) > 0);
    }).sort(function (a, b) { return savings(b) - savings(a); }).slice(0, 5);
    if (opps.length) {
      body += '<h3>Top opportunities</h3><ol>' + opps.map(function (a) {
        var s = savings(a), bytes = a.details && a.details.overallSavingsBytes;
        return '<li><strong>' + esc(a.title) + '</strong>' + (s ? ' (could save about ' + fmtMs(s) + (bytes ? ', ' + Math.round(bytes / 1024) + ' KiB' : '') + ')' : a.displayValue ? ' (' + esc(a.displayValue) + ')' : '') + '<br><span class="d">' + md(a.description) + '</span></li>';
      }).join('') + '</ol>';
      actions.push('Start with the top opportunity: "' + esc(opps[0].title) + '".');
    }
    /* failing diagnostics from the performance category */
    var seen = opps.map(function (a) { return a.id; });
    var diag = ((C.performance && C.performance.auditRefs) || []).filter(function (r) { return r.group === 'diagnostics'; }).map(function (r) { return A[r.id]; })
      .filter(function (a) { return a && a.score != null && a.score < 0.9 && seen.indexOf(a.id) < 0 && a.scoreDisplayMode !== 'informative' && a.scoreDisplayMode !== 'notApplicable'; }).slice(0, 8);
    if (diag.length) body += '<h3>Diagnostics to look at</h3>' + K.table(['Check', 'Result'], diag.map(function (a) { return [esc(a.title), esc(a.displayValue || '')]; }), { label: 'Diagnostics' });

    if (lh.runWarnings && lh.runWarnings.length) checks.push({ status: 'warn', title: 'Lighthouse warnings', detail: lh.runWarnings.map(esc).join('<br>') });
    var final = lh.finalDisplayedUrl || lh.finalUrl;
    if (final && final !== url) checks.push({ status: 'info', title: 'The page redirected to ' + esc(final), detail: 'Results are for the final page. Test that URL directly to skip the redirect.' });
    body += '<p class="note">Full report with screenshots and every audit: <a href="' + esc(web) + '" target="_blank" rel="noopener">open on pagespeed.web.dev<span class="sr-only"> (opens in a new tab)</span></a>.' + (lh.lighthouseVersion ? ' Lighthouse ' + esc(lh.lighthouseVersion) + '.' : '') + '</p>';

    var status = field && field.overall ? (field.overall === 'FAST' ? 'ok' : field.overall === 'AVERAGE' ? 'warn' : 'fail') : stat(perf);
    if (!actions.length) actions.push('Nothing stands out. Re-test after big changes (new theme, plugins, third-party scripts).');
    actions.push('Re-test a few times: lab scores move between runs. Real-user data updates daily and covers the last 28 days, so fixes take up to four weeks to show fully.');
    K.report(out, {
      status: status,
      title: (perf != null ? 'Performance ' + Math.round(perf * 100) + ', ' : '') + (field && field.overall ? 'Core Web Vitals ' + (field.overall === 'FAST' ? 'passed' : 'failed') : 'no real-user data'),
      summary: esc(url) + ' tested on ' + strategy + '.' + (cats.length > 1 ? ' ' + cats.filter(function (k) { return k !== 'performance'; }).map(function (k) { return esc(C[k].title) + ' ' + (C[k].score == null ? 'n/a' : Math.round(C[k].score * 100)); }).join(', ') + '.' : ''),
      checks: checks, body: body,
      explain: '<p>Real-user data (from the Chrome User Experience Report) is what Google uses to judge Core Web Vitals: the 75th percentile of visits over the last 28 days. A page passes when LCP, INP and CLS are all good. Lighthouse is a single lab run on a simulated device; use it to find what to fix, and the real-user data to see whether visitors notice.</p>',
      actions: actions, docs: DOCS
    });
  }
})();
