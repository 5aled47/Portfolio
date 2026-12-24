/* WordPress Security Check: front end for the Cloudflare Worker in worker/ (see worker/README.md).
   The browser cannot read other sites' files (CORS), so the checks run on the Worker; this page only
   sends the address, shows progress, scores the findings and renders the report.
   Everything that came from the scanned site or an API is escaped before it is put in the page. */
(function () {
  'use strict';
  var KT = window.KT, esc = KT.esc, $ = KT.$;
  var API = 'https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/scan/';
  var form = $('#tool-form'), out = $('#out'), prog = $('#wps-progress'), live = $('#wps-live');
  var SEV = ['critical', 'high', 'medium', 'low', 'info'];
  var SEV_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational' };
  var WEIGHT = { critical: 35, high: 15, medium: 6, low: 2, info: 0 };
  var CAT = { wordpress: 'WordPress core', components: 'Plugins and themes', vulnerabilities: 'Known vulnerabilities', exposure: 'Exposed files', rest: 'REST API and users',
    login: 'Login', endpoints: 'XML-RPC and endpoints', https: 'HTTPS', headers: 'Security headers', javascript: 'Scripts and libraries', disclosure: 'Information disclosure', dns: 'DNS', email: 'Email domain (separate from WordPress)' };
  var STEPS = [['start', 'Find WordPress, its version, plugins and themes'], ['exposure', 'Check exposed files, users, login and XML-RPC'],
    ['components', 'Read plugin and theme versions'], ['intel', 'Match versions against known vulnerabilities'], ['dns', 'Check DNS and the email domain']];
  var running = false, last = null;

  /* ---------- network ---------- */
  function post(step, body) {
    return fetch(API + step, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error((j.error && j.error.message) || ('The scanner answered HTTP ' + r.status + '.')); e.code = j.error && j.error.code; e.status = r.status; throw e; }
          return j;
        });
      }, function () { var e = new Error('The scanner could not be reached. Check your connection and try again.'); e.code = 'network'; throw e; });
  }

  /* ---------- progress ---------- */
  function setStep(id, state, note) {
    var li = prog.querySelector('[data-step="' + id + '"]'); if (!li) return;
    li.className = 'wps-step wps-step--' + state;
    li.querySelector('.wps-step__s').textContent = { wait: 'Waiting', run: 'Running\u2026', done: 'Done', skip: 'Skipped', fail: 'Could not finish' }[state] + (note ? ' \u00b7 ' + note : '');
    if (state !== 'wait') live.textContent = li.querySelector('.wps-step__t').textContent + ': ' + li.querySelector('.wps-step__s').textContent;
  }
  function resetSteps() {
    prog.hidden = false;
    prog.querySelector('.wps-steps').innerHTML = STEPS.map(function (s) {
      return '<li class="wps-step wps-step--wait" data-step="' + s[0] + '"><span class="wps-step__i" aria-hidden="true"></span><span class="wps-step__t">' + esc(s[1]) + '</span><span class="wps-step__s">Waiting</span></li>';
    }).join('');
  }

  /* ---------- scan ---------- */
  function scan(url) {
    var res = { started: new Date().toISOString(), url: url, checks: [], components: [], steps: {} };
    resetSteps(); out.innerHTML = '';
    setStep('start', 'run');
    return post('start', { url: url, consent: true }).then(function (s) {
      res.target = s.target; res.wordpress = s.wordpress; res.components = s.components || []; add(res, s.checks);
      setStep('start', 'done', s.wordpress.detected ? 'WordPress found' : 'WordPress not detected');
      var token = s.token, wp = s.wordpress.detected;
      var dnsP = post('dns', { token: token }).then(function (d) { add(res, d.checks); setStep('dns', 'done'); }, function (e) { stepFail(res, 'dns', e); });
      if (!wp) {
        ['exposure', 'components'].forEach(function (id) { setStep(id, 'skip', 'not WordPress'); });
        setStep('intel', 'skip', 'not WordPress');
        return dnsP;
      }
      setStep('exposure', 'run'); setStep('dns', 'run');
      var expP = post('exposure', { token: token }).then(function (d) { add(res, d.checks); setStep('exposure', 'done'); }, function (e) { stepFail(res, 'exposure', e); });
      setStep('components', 'run');
      var compP = (res.components.length ? post('components', { token: token, components: res.components.slice(0, 16) }) : Promise.resolve({ components: [] }))
        .then(function (d) { if (d.components.length) res.components = merge(res.components, d.components); setStep('components', 'done', res.components.length + ' found'); },
          function (e) { stepFail(res, 'components', e); });
      return compP.then(function () {
        setStep('intel', 'run');
        var list = res.components.map(function (c) { return { type: c.type, slug: c.slug, version: c.version, name: c.name }; });
        var batches = []; for (var i = 0; i < Math.max(1, list.length); i += 20) batches.push(list.slice(i, i + 20));
        return batches.reduce(function (p, b, n) {
          return p.then(function () {
            return post('intel', { token: token, wordpress: { version: res.wordpress.version }, components: b, includeCore: n === 0 }).then(function (d) {
              add(res, d.checks); res.provider = d.provider; if (d.core) res.core = d.core;
              res.components = merge(res.components, d.components || []);
            });
          });
        }, Promise.resolve()).then(function () { setStep('intel', 'done', res.provider && !res.provider.available ? 'database partly unavailable' : ''); }, function (e) { stepFail(res, 'intel', e); });
      }).then(function () { return Promise.all([expP, dnsP]); });
    }, function (e) { setStep('start', 'fail'); throw e; }).then(function () { res.finished = new Date().toISOString(); return res; });
  }
  function add(res, checks) { (checks || []).forEach(function (c) { if (!res.checks.some(function (x) { return x.id === c.id; })) res.checks.push(c); }); }
  function merge(a, b) {
    var out = a.slice();
    b.forEach(function (c) {
      var i = out.findIndex(function (x) { return x.type === c.type && x.slug === c.slug; });
      if (i < 0) out.push(c); else out[i] = Object.assign({}, out[i], c);
    });
    return out;
  }
  function stepFail(res, id, e) {
    setStep(id, 'fail');
    res.checks.push({ id: 'step-' + id, category: id === 'dns' ? 'dns' : id === 'intel' ? 'vulnerabilities' : id === 'components' ? 'components' : 'exposure',
      title: 'This part of the scan could not finish', status: 'error', description: e.message });
  }

  /* ---------- scoring ---------- */
  function summarise(res) {
    var c = { pass: 0, issue: 0, not_verified: 0, na: 0, error: 0 }, sev = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    res.checks.forEach(function (k) { c[k.status] = (c[k.status] || 0) + 1; if (k.status === 'issue') sev[k.severity] = (sev[k.severity] || 0) + 1; });
    var score = 100;
    SEV.forEach(function (s) { score -= WEIGHT[s] * sev[s]; });
    /* one serious finding must dominate the score, however many checks passed */
    if (sev.critical) score = Math.min(score, 39); else if (sev.high) score = Math.min(score, 69); else if (sev.medium) score = Math.min(score, 89);
    score = Math.max(0, Math.round(score));
    var verifiable = c.pass + c.issue + c.not_verified + c.error;
    return { counts: c, sev: sev, score: score, completeness: verifiable ? Math.round(100 * (c.pass + c.issue) / verifiable) : 0, toFix: sev.critical + sev.high + sev.medium + sev.low };
  }

  /* ---------- rendering ---------- */
  function safeUrl(u) { return /^https:\/\//i.test(String(u || '')) ? String(u) : null; }
  function link(u, t) { var s = safeUrl(u); return s ? '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(t || s) + '<span class="sr-only"> (opens in a new tab)</span></a>' : esc(t || u || ''); }
  function list(items) { return items && items.length ? '<ul>' + items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' : ''; }
  function sevBadge(s) { return '<span class="wps-sev wps-sev--' + esc(s) + '">' + esc(SEV_LABEL[s] || s) + '</span>'; }

  function finding(f) {
    var meta = [];
    if (f.component) meta.push('Component: ' + f.component);
    if (f.confidence) meta.push('Confidence: ' + f.confidence + (f.suspected ? ' (suspected, needs confirming)' : ''));
    if (f.method) meta.push('Detected by: ' + f.method);
    return '<details class="wps-f wps-f--' + esc(f.severity || f.status) + '"><summary>' + (f.status === 'issue' ? sevBadge(f.severity) : '') + '<span class="wps-f__t">' + esc(f.title) + '</span></summary><div class="wps-f__b">'
      + (f.description ? '<p>' + esc(f.description) + '</p>' : '')
      + (f.url ? '<p class="wps-f__u"><span class="lbl">Where:</span> <code>' + esc(f.url) + '</code></p>' : '')
      + (f.evidence && f.evidence.length ? '<h4>Evidence</h4>' + list(f.evidence) : '')
      + (f.vulnerabilities && f.vulnerabilities.length > 1 ? '<h4>Vulnerabilities (' + f.vulnerabilities.length + ')</h4><ul class="wps-vl">' + f.vulnerabilities.slice(0, 40).map(function (v) {
          var r = v.references && v.references[0];
          return '<li>' + sevBadge(v.severity) + ' ' + (r ? link(r.u, v.title) : esc(v.title)) + ' <span class="wps-dim">' + esc([v.affected, v.fixed ? 'fixed in ' + v.fixed : v.unfixed ? 'no fix yet' : '', (v.cves || []).join(', '), v.cvss ? 'CVSS ' + v.cvss : ''].filter(Boolean).join(' \u00b7 ')) + '</span></li>';
        }).join('') + '</ul>' + (f.vulnerabilities.length > 40 ? '<p class="wps-dim">And ' + (f.vulnerabilities.length - 40) + ' more in the JSON report.</p>' : '') : '')
      + (f.why ? '<h4>Why it matters</h4><p>' + esc(f.why) + '</p>' : '')
      + (f.remediation ? '<h4>How to fix it</h4><p>' + esc(f.remediation) + '</p>' : '')
      + (f.fixedVersion ? '<p><span class="lbl">Fixed in:</span> ' + esc(f.fixedVersion) + '</p>' : '')
      + (meta.length ? '<p class="wps-f__m">' + meta.map(esc).join(' \u00b7 ') + '</p>' : '')
      + (f.references && f.references.length ? '<h4>References</h4><ul>' + f.references.map(function (r) { return '<li>' + link(r.u, r.t) + '</li>'; }).join('') + '</ul>' : '')
      + '</div></details>';
  }

  function render(res) {
    var s = summarise(res), wp = res.wordpress || {}, t = res.target || {};
    var issues = res.checks.filter(function (c) { return c.status === 'issue'; }).sort(function (a, b) { return SEV.indexOf(a.severity) - SEV.indexOf(b.severity); });
    var headline = s.toFix ? s.toFix + ' issue' + (s.toFix > 1 ? 's' : '') + ' to fix' : 'No issues to fix in ' + (s.counts.pass + s.counts.issue) + ' checks';
    var parts = SEV.slice(0, 4).filter(function (k) { return s.sev[k]; }).map(function (k) { return s.sev[k] + ' ' + SEV_LABEL[k].toLowerCase(); });
    var status = s.sev.critical || s.sev.high ? 'fail' : s.toFix ? 'warn' : 'ok';
    var vulns = vulnCount(issues.filter(function (c) { return c.category === 'vulnerabilities'; }));

    var h = '<section class="rep wps" aria-labelledby="wps-h">'
      + '<div class="rep__sum rep__sum--' + status + ' wps-sum"><div class="wps-score" aria-label="Security score ' + s.score + ' out of 100"><b>' + s.score + '</b><span>/100</span></div>'
      + '<div><h2 id="wps-h" tabindex="-1">' + esc(headline) + '</h2><p>' + (parts.length ? esc(parts.join(', ')) + '. ' : '') + esc(s.counts.pass + ' passed, ' + s.counts.not_verified + ' not verified, ' + s.counts.na + ' not applicable' + (s.counts.error ? ', ' + s.counts.error + ' errors' : '') + '.') + '</p>'
      + '<p class="wps-sum__n">Scan completeness: ' + s.completeness + '% of the checks could be verified. The score reflects what an outside scan can see; a high score does not mean the site is secure.</p></div></div>'
      + '<div class="rep__b">'
      + '<ul class="wps-chips" aria-label="Findings by severity">' + SEV.map(function (k) { return '<li class="wps-chip wps-chip--' + k + '"><b>' + s.sev[k] + '</b> ' + esc(SEV_LABEL[k]) + '</li>'; }).join('')
      + '<li class="wps-chip wps-chip--pass"><b>' + s.counts.pass + '</b> Passed</li><li class="wps-chip"><b>' + s.counts.not_verified + '</b> Not verified</li><li class="wps-chip"><b>' + s.counts.na + '</b> Not applicable</li></ul>'
      + '<h3>Site</h3>' + KT.kv([
        ['Scanned', esc(t.finalUrl || res.url)],
        ['Redirects', t.redirects && t.redirects.length ? esc(t.redirects.join(' ; ')) : ''],
        ['WordPress', wp.detected ? 'Detected (' + esc(wp.confidence) + ': ' + esc((wp.signals || []).join(', ')) + ')' : 'Not detected' + (wp.signals && wp.signals.length ? ' (weak signs: ' + esc(wp.signals.join(', ')) + ')' : '')],
        ['Version', wp.detected ? (wp.version ? esc(wp.version) + ' <span class="wps-dim">(' + esc(wp.versionConfidence) + ' confidence, from the ' + esc(wp.versionSource) + ')</span>' : 'Hidden') : ''],
        ['Latest WordPress', res.core && res.core.latest ? esc(res.core.latest) : ''],
        ['Install path', wp.detected && t.base ? esc(t.base) : ''],
        ['Multisite', wp.multisite ? 'Signs of a multisite network' : '']
      ]);
    if (wp.detected) h += components(res);
    if (wp.detected) h += '<h3>Known vulnerabilities</h3><p>' + (vulns ? esc(vulns + ' known vulnerabilit' + (vulns > 1 ? 'ies match' : 'y matches') + ' the detected versions.') : 'No known vulnerability matches the detected versions.')
      + (res.provider && !res.provider.available ? ' <strong>The vulnerability database could not be reached for part of the scan, so these results are incomplete.</strong>' : '')
      + ' Components whose version could not be detected are listed under "Not verified", never as vulnerable.</p>';
    if (!wp.detected) h += '<p class="wps-dim">WordPress was not detected, so only the HTTPS, header, DNS and email checks ran.</p>';

    h += '<h3>Findings</h3>';
    if (!issues.length) h += '<p>No findings.</p>';
    SEV.forEach(function (k) {
      var g = issues.filter(function (c) { return c.severity === k; });
      if (g.length) h += '<h4 class="wps-g">' + sevBadge(k) + ' ' + g.length + ' finding' + (g.length > 1 ? 's' : '') + '</h4>' + g.map(finding).join('');
    });
    var groups = [['pass', 'Passed checks'], ['not_verified', 'Not verified'], ['na', 'Not applicable'], ['error', 'Scan errors']];
    groups.forEach(function (g) {
      var items = res.checks.filter(function (c) { return c.status === g[0]; });
      if (!items.length) return;
      h += '<details class="wps-more"><summary><h3>' + esc(g[1]) + ' (' + items.length + ')</h3></summary><ul class="wps-plain">' + items.map(function (c) {
        return '<li><strong>' + esc(c.title) + '</strong> <span class="wps-dim">' + esc(CAT[c.category] || c.category) + '</span>' + (c.description && g[0] !== 'pass' ? '<br><span class="wps-dim">' + esc(c.description) + '</span>' : '') + '</li>';
      }).join('') + '</ul></details>';
    });
    h += '<p class="wps-attr">Vulnerability data from ' + link('https://www.wpvulnerability.com/', 'WPVulnerability') + ' (public domain, CC0), which compiles CVE, Wordfence, Patchstack, WPScan and other advisories; each finding links to the original advisories. Plugin and theme status from WordPress.org. Scanned '
      + esc(new Date(res.finished || Date.now()).toUTCString()) + '.</p></div>'
      + '<div class="rep__share"><span class="lbl">Save this report:</span><button type="button" class="btn" data-wps="json">Download JSON</button><button type="button" class="btn" data-wps="text">Copy summary</button><button type="button" class="btn" data-wps="print">Print or save as PDF</button><span class="st" role="status" aria-live="polite"></span></div>'
      + '</section>';
    out.innerHTML = h;
    var head = $('#wps-h'); if (head) { head.focus({ preventScroll: true }); head.scrollIntoView({ block: 'nearest', behavior: KT.reduce ? 'auto' : 'smooth' }); }
  }

  function components(res) {
    var c = res.components || [];
    if (!c.length) return '<h3>Plugins and themes</h3><p>None could be seen from outside. Many plugins leave no public trace, so this does not mean none are installed.</p>';
    var DET = { confirmed: 'Seen in the page', high: 'Likely (API trace)', possible: 'Possible' };
    var rows = c.map(function (x) {
      var v = x.version ? esc(x.version) + '<br><span class="wps-dim">' + esc(x.versionConfidence || '') + (x.versionSource ? ', ' + esc(x.versionSource) : '') + '</span>' : '<span class="wps-dim">Unknown</span>';
      var st = [];
      if (x.closed) st.push('<span class="wps-sev wps-sev--high">Closed</span>');
      var n = vulnCount(res.checks.filter(function (k) { return k.category === 'vulnerabilities' && k.component === x.slug; }));
      if (n) st.push('<span class="wps-sev wps-sev--high">' + n + ' vulnerabilit' + (n > 1 ? 'ies' : 'y') + '</span>');
      if (x.latest && x.version && x.latest !== x.version) st.push('Update to ' + esc(x.latest));
      return [(x.wporg ? link(x.wporg, x.name || x.slug) : esc(x.name || x.slug)) + '<br><span class="wps-dim">' + esc(x.slug) + '</span>', esc(x.type === 'plugin' ? 'Plugin' : 'Theme'), esc(DET[x.detection] || x.detection || ''), v, x.latest ? esc(x.latest) : '<span class="wps-dim">n/a</span>', st.join(' ') || '<span class="wps-dim">' + (x.version ? 'No known issue' : 'Not checked: version unknown') + '</span>'];
    });
    return '<h3>Plugins and themes (' + c.length + ')</h3><p class="wps-dim">Detected from public traces. A file in the page strongly suggests a component is active, but no outside scan can prove it, and many plugins leave no trace.</p>'
      + KT.table(['Component', 'Type', 'Detection', 'Detected version', 'Latest', 'Status'], rows, { label: 'Detected plugins and themes' });
  }

  /* each vulnerable component is one finding that lists its vulnerabilities */
  function vulnCount(list) { return list.reduce(function (n, k) { return n + (k.status !== 'issue' ? 0 : k.vulnerabilities ? k.vulnerabilities.length : 1); }, 0); }

  function textSummary(res) {
    var s = summarise(res), L = ['WordPress Security Check: ' + (res.target && res.target.finalUrl || res.url), 'Score ' + s.score + '/100, completeness ' + s.completeness + '%',
      SEV.map(function (k) { return SEV_LABEL[k] + ' ' + s.sev[k]; }).join(', ') + '; passed ' + s.counts.pass + ', not verified ' + s.counts.not_verified, ''];
    res.checks.filter(function (c) { return c.status === 'issue'; }).sort(function (a, b) { return SEV.indexOf(a.severity) - SEV.indexOf(b.severity); })
      .forEach(function (c) { L.push('[' + SEV_LABEL[c.severity] + '] ' + c.title + (c.remediation ? ' - ' + c.remediation : '')); });
    L.push('', 'Scanned with https://khaledbarbar.me/tools/wp-security-check/ on ' + (res.finished || ''));
    return L.join('\n');
  }

  out.addEventListener('click', function (e) {
    var b = e.target.closest('[data-wps]'); if (!b || !last) return;
    var st = out.querySelector('.rep__share .st');
    var a = b.getAttribute('data-wps');
    if (a === 'json') {
      var blob = new Blob([JSON.stringify({ tool: 'https://khaledbarbar.me/tools/wp-security-check/', summary: summarise(last), result: last }, null, 2)], { type: 'application/json' });
      var u = URL.createObjectURL(blob), el = document.createElement('a');
      el.href = u; el.download = 'wp-security-check-' + ((last.target && last.target.host) || 'site').replace(/[^a-z0-9.-]/gi, '') + '.json';
      document.body.appendChild(el); el.click(); el.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
      if (st) st.textContent = 'Downloaded.';
    } else if (a === 'text') KT.copyText(textSummary(last)).then(function () { if (st) st.textContent = 'Copied.'; }, function () { if (st) st.textContent = 'Copy failed.'; });
    else if (a === 'print') { [].forEach.call(out.querySelectorAll('details'), function (d) { d.open = true; }); window.print(); }
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (running) return;
    var url = form.url.value.trim();
    if (!url) return KT.fieldError(form, 'Enter the address of a WordPress site.', 'url');
    if (!form.consent.checked) return KT.fieldError(form, 'Please confirm you own this site or have permission to test it.', 'consent');
    KT.fieldError(form, '');
    KT.setParams({ url: url });
    running = true; var btn = form.querySelector('button[type="submit"]'); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Scanning\u2026';
    scan(url).then(function (res) { last = res; render(res); }, function (err) {
      KT.error(out, esc(err.message));
    }).then(function () { running = false; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = 'Scan site'; });
  });

  /* a shared link pre-fills the address but never starts a scan: the visitor must confirm permission */
  var p = KT.params();
  if (p.url) form.url.value = String(p.url).slice(0, 300);
})();
