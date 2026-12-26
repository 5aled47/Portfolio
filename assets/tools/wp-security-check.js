/* WordPress Security Check: sends the address to the scanning service (worker/ in the repository),
   shows progress, scores the findings and renders the report.
   Everything that came from the scanned site or an API is escaped before it is put in the page. */
(function () {
  'use strict';
  var KT = window.KT, esc = KT.esc, $ = KT.$;
  var API = 'https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/scan/';
  var form = $('#tool-form'), out = $('#out'), prog = $('#wps-progress'), live = $('#wps-live');
  var W = window.WPSScore;
  var SEV = W.SEV;
  var SEV_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational' };
  var STATUS_LABEL = { issue: 'Issue detected', warning: 'Warning', info: 'Observation', pass: 'Passed', not_verified: 'Not verified', na: 'Not applicable', error: 'Scan error' };
  var CONF_LABEL = { confirmed: 'Confirmed', high: 'High confidence', possible: 'Possible', unknown: 'Unknown', not_detected: 'Not detected' };
  var CAT = { wordpress: 'WordPress core', components: 'Plugins and themes', vulnerabilities: 'Known vulnerabilities', exposure: 'Exposed files', rest: 'REST API and users',
    login: 'Login', endpoints: 'XML-RPC and endpoints', https: 'HTTPS', headers: 'Security headers', javascript: 'Scripts and libraries', disclosure: 'Information disclosure', dns: 'DNS', email: 'Email domain', reputation: 'Blacklist and reputation' };
  var STEPS = [['start', 'Find WordPress, its version, plugins and themes'], ['exposure', 'Check for exposed sensitive files'], ['surface', 'Check users, login page and XML-RPC'],
    ['pages', 'Look for plugins on other public pages'], ['components', 'Read plugin and theme versions'], ['intel', 'Match versions against known vulnerabilities'], ['dns', 'Check DNS and the email domain'], ['reputation', 'Check domain and IP blacklists']];
  var running = false, last = null, lastUrl = null;
  var WPORG_MSG = 'WordPress.org could not be reached for some components, so update status is incomplete.';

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
    var res = { started: new Date().toISOString(), url: url, checks: [], components: [], requests: 0, limits: [] };
    var count = function (d) { res.requests += Number(d && d.requests) || 0; return d; };
    resetSteps(); out.innerHTML = '';
    setStep('start', 'run');
    return post('start', { url: url, consent: true }).then(count).then(function (s) {
      res.scanner = s.scanner || null; res.target = s.target; res.wordpress = s.wordpress; res.components = s.components || []; add(res, s.checks);
      setStep('start', 'done', s.wordpress.detected ? 'WordPress found' : 'WordPress not detected');
      var token = s.token, wp = s.wordpress.detected;
      var dnsP = post('dns', { token: token }).then(count).then(function (d) { add(res, d.checks); setStep('dns', 'done'); }, function (e) { stepFail(res, 'dns', e); });
      setStep('reputation', 'run');
      var repP = post('reputation', { token: token }).then(count).then(function (d) { add(res, d.checks); setStep('reputation', 'done'); }, function (e) { stepFail(res, 'reputation', e); });
      dnsP = Promise.all([dnsP, repP]);
      if (!wp) {
        ['exposure', 'surface', 'pages', 'components'].forEach(function (id) { setStep(id, 'skip', 'not WordPress'); });
        setStep('intel', 'skip', 'not WordPress');
        return dnsP;
      }
      setStep('exposure', 'run'); setStep('dns', 'run');
      var expP = post('exposure', { token: token }).then(count).then(function (d) { add(res, d.checks); setStep('exposure', 'done'); }, function (e) { stepFail(res, 'exposure', e); });
      setStep('surface', 'run');
      var surP = post('surface', { token: token }).then(count).then(function (d) { add(res, d.checks); found(res, d.components); setStep('surface', 'done'); }, function (e) { stepFail(res, 'surface', e); });
      /* plugins that only load on inner pages: links the site publishes, one page per kind (worker/src/pages.js) */
      setStep('pages', 'run');
      var crawl = s.crawl || {};
      var pagesP = post('pages', { token: token, links: (crawl.links || []).slice(0, 60), posts: (crawl.posts || []).slice(0, 2), restPublic: crawl.restPublic === true,
        known: res.components.map(function (c) { return { type: c.type, slug: c.slug }; }).slice(0, 60) }).then(count)
        .then(function (d) { add(res, d.checks); var n = found(res, d.components); setStep('pages', 'done', n ? n + ' more found' : 'nothing new'); }, function (e) { stepFail(res, 'pages', e); });
      setStep('components', 'run');
      /* versions are read once both the login page and the other pages have been seen */
      var compP = Promise.all([surP, pagesP]).then(function () {
        return res.components.length ? post('components', { token: token, components: res.components.slice(0, 24) }).then(count) : { components: [] };
      })
        .then(function (d) { if (d.components.length) res.components = merge(res.components, d.components); setStep('components', 'done', res.components.length + ' found'); },
          function (e) { stepFail(res, 'components', e); });
      return compP.then(function () {
        setStep('intel', 'run');
        var list = res.components.map(function (c) { return { type: c.type, slug: c.slug, version: c.version, name: c.name, versionConfidence: c.versionConfidence, versionSource: c.versionSource }; });
        var batches = []; for (var i = 0; i < Math.max(1, list.length); i += 20) batches.push(list.slice(i, i + 20));
        return batches.reduce(function (p, b, n) {
          return p.then(function () {
            return post('intel', { token: token, wordpress: { version: res.wordpress.version, versionConfidence: res.wordpress.versionConfidence, versionSource: res.wordpress.versionSource }, components: b, includeCore: n === 0 }).then(count).then(function (d) {
              add(res, d.checks); if (d.core) res.core = d.core;
              res.provider = Object.assign({}, d.provider, { available: (!res.provider || res.provider.available) && d.provider.available, updated: (res.provider && res.provider.updated) || d.provider.updated });
              if (d.wporgAvailable === false && res.limits.indexOf(WPORG_MSG) < 0) res.limits.push(WPORG_MSG);
              res.components = merge(res.components, d.components || []);
            });
          });
        }, Promise.resolve()).then(function () { setStep('intel', 'done', res.provider && !res.provider.available ? 'database partly unavailable' : ''); }, function (e) { stepFail(res, 'intel', e); });
      }).then(function () { return Promise.all([expP, surP, dnsP]); });
    }, function (e) { setStep('start', 'fail'); throw e; }).then(function () {
      res.finished = new Date().toISOString();
      if (res.provider && !res.provider.available) res.limits.push('The vulnerability database could not be reached for part of the scan, so vulnerability results are incomplete.');
      return res;
    });
  }
  function add(res, checks) { (checks || []).forEach(function (c) { if (!res.checks.some(function (x) { return x.id === c.id; })) res.checks.push(c); }); }
  /* components found by the surface and pages steps: new ones are added; for ones already known only the
     extra evidence is kept, so a weaker source never replaces a stronger detection or version */
  function found(res, list) {
    var n = 0;
    (list || []).forEach(function (c) {
      if (!c || !c.slug) return;
      var k = res.components.filter(function (x) { return x.type === c.type && x.slug === c.slug; })[0];
      var extra = c.alsoSeen || c.sources || [];
      if (k) { k.sources = (k.sources || []).concat(extra.filter(function (x) { return (k.sources || []).indexOf(x) < 0; })).slice(0, 8); k.evidence = k.sources; return; }
      if (c.alsoSeen) return;
      res.components.push(c); n++;
    });
    return n;
  }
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
    var name = (STEPS.filter(function (s) { return s[0] === id; })[0] || [id, id])[1];
    res.checks.push({ id: 'step-' + id, category: id === 'dns' ? 'dns' : id === 'reputation' ? 'reputation' : id === 'intel' ? 'vulnerabilities' : id === 'components' || id === 'pages' ? 'components' : id === 'surface' ? 'login' : 'exposure',
      title: name + ': could not finish', status: 'error', description: e.message });
    res.limits.push(name + ': ' + e.message);
  }

  /* ---------- scoring (wp-security-score.js) ---------- */
  function summarise(res) { return W.summarise(res); }

  /* ---------- rendering ---------- */
  function safeUrl(u) { return /^https:\/\//i.test(String(u || '')) ? String(u) : null; }
  function link(u, t) { var s = safeUrl(u); return s ? '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(t || s) + '<span class="sr-only"> (opens in a new tab)</span></a>' : esc(t || u || ''); }
  function list(items) { return items && items.length ? '<ul>' + items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' : ''; }
  function sevBadge(s) { return '<span class="wps-sev wps-sev--' + esc(s) + '">' + esc(SEV_LABEL[s] || s) + '</span>'; }
  function stBadge(st) { return '<span class="wps-st wps-st--' + esc(st) + '">' + esc(STATUS_LABEL[st] || st) + '</span>'; }

  function vulnList(f) {
    var v = f.vulnerabilities || [];
    if (!v.length) return '';
    return '<h5>Advisories (' + v.length + ')</h5><ul class="wps-vl">' + v.slice(0, 40).map(function (x) {
      var r = x.references && x.references[0];
      return '<li>' + sevBadge(x.severity) + ' ' + (r ? link(r.u, x.title) : esc(x.title))
        + '<br><span class="wps-dim">' + esc([x.id, 'affected: ' + x.affected, x.fixed ? 'first fixed: ' + x.fixed : x.unfixed ? 'no fix yet' : 'fixed version not stated',
          x.cvss ? 'CVSS ' + x.cvss : 'no CVSS score', x.published ? 'published ' + x.published : ''].filter(Boolean).join(' \u00b7 ')) + '</span></li>';
    }).join('') + '</ul>' + (v.length > 40 ? '<p class="wps-dim">And ' + (v.length - 40) + ' more in the JSON report.</p>' : '');
  }

  function finding(f) {
    var tech = [];
    if (f.url) tech.push('<p><span class="lbl">Where:</span> <code>' + esc(f.url) + '</code></p>');
    if (f.method) tech.push('<p><span class="lbl">Detected by:</span> ' + esc(f.method) + '</p>');
    if (f.component) tech.push('<p><span class="lbl">Component:</span> ' + esc(f.component) + '</p>');
    if (f.evidence && f.evidence.length) tech.push('<h5>Evidence</h5>' + list(f.evidence));
    tech.push(vulnList(f));
    if (f.source) tech.push('<p class="wps-dim">Source: ' + esc(f.source.db) + (f.source.dbUpdated ? ', data updated ' + esc(f.source.dbUpdated) : '') + '.</p>');
    var techHtml = tech.join('');
    return '<details class="wps-f wps-f--' + esc(f.severity || f.status) + '"><summary>' + (f.severity && f.status !== 'info' ? sevBadge(f.severity) : '') + '<span class="wps-f__t">' + esc(f.title) + '</span>' + (f.status === 'warning' ? '<span class="wps-f__k">Warning</span>' : '') + '</summary><div class="wps-f__b">'
      + '<p class="wps-f__m">' + stBadge(f.status) + (f.confidence ? ' <span class="wps-conf">' + esc(CONF_LABEL[f.confidence] || f.confidence) + '</span>' : '') + ' <span class="wps-dim">' + esc(CAT[f.category] || f.category || '') + '</span></p>'
      + (f.description ? '<h4>What was detected</h4><p>' + esc(f.description) + '</p>' : '')
      + (f.why ? '<h4>Why it matters</h4><p>' + esc(f.why) + '</p>' : '')
      + (f.remediation ? '<h4>Recommended fix</h4><p>' + esc(f.remediation) + '</p>' : '')
      + (f.fixedVersion ? '<p><span class="lbl">First fixed version:</span> ' + esc(f.fixedVersion) + '</p>' : '')
      + (techHtml ? '<details class="wps-tech"><summary>Technical evidence</summary>' + techHtml + '</details>' : '')
      + (f.references && f.references.length ? '<h4>Documentation and advisories</h4><ul>' + f.references.map(function (r) { return '<li>' + link(r.u, r.t) + '</li>'; }).join('') + '</ul>' : '')
      + '</div></details>';
  }

  /* ---------- Security Snapshot: the overview at the top of the report (data: WPSScore.snapshot) ---------- */
  var VSTATE = {
    current: ['ok', 'Up to date'], update: ['warn', 'Update available'], unidentified: ['muted', 'Version not identified'],
    unconfirmed: ['muted', 'Version not confirmed'], latest_unavailable: ['muted', 'Latest version unavailable'], not_wordpress: ['muted', 'WordPress not detected']
  };
  function snapScore(d) {
    if (d.score == null) return '<span class="wps-sn__na">\u2013</span>';
    return '<b>' + d.score + '</b><span>/100</span>';
  }
  function compCell(label, c, tip) {
    var v = c == null ? '<b class="wps-sn__na">\u2013</b>' : '<b>' + c.detected + '</b>';
    var sub = c == null ? 'Not applicable' : 'Publicly detected' + (c.possible ? ' \u00b7 ' + c.possible + ' more possible' : '');
    return '<div class="wps-sn__cell"><p class="wps-sn__l">' + esc(label) + '</p><p class="wps-sn__v">' + v + '</p><p class="wps-sn__n">' + esc(sub) + '</p>'
      + '<p class="sr-only">' + esc(tip) + '</p></div>';
  }
  function snapshotHtml(res) {
    var n = W.snapshot(res), A = n.assessment, V = n.version, st = VSTATE[V.state];
    var sc = n.score;
    var scoreNote = sc.score == null ? ({ insufficient: 'Not enough checks could be completed for a score.', not_applicable: 'Nothing to assess.' }[sc.reason] || '')
      : sc.limitedBy === 'coverage' ? 'Limited by scan coverage.' : '';
    var sev = ['critical', 'high', 'medium', 'low'].map(function (k) {
      var c = n.severity[k], inner = '<b>' + c + '</b><span>' + SEV_LABEL[k] + '</span>';
      var label = c + ' ' + SEV_LABEL[k].toLowerCase() + ' finding' + (c === 1 ? '' : 's');
      return '<li class="wps-sn__sev wps-sn__sev--' + k + (c ? '' : ' is-zero') + '">' + (c ? '<a href="#wps-g-' + k + '" data-wps-jump="wps-g-' + k + '" aria-label="' + esc(label + ', go to them') + '">' + inner + '</a>' : '<span aria-label="' + esc(label) + '">' + inner + '</span>') + '</li>';
    }).join('');
    var ver;
    if (V.state === 'not_wordpress') ver = '<p class="wps-sn__vline">Not a WordPress site</p>';
    else if (V.state === 'unidentified') ver = '<p class="wps-sn__vline">Installed version hidden</p><p class="wps-sn__n">' + esc(V.latest ? 'Latest stable release: ' + V.latest + '. Cannot verify update status.' : 'Latest stable release unavailable. Cannot verify update status.') + '</p>';
    else if (V.state === 'unconfirmed') ver = '<p class="wps-sn__vline">WordPress ' + esc(V.detected) + ' <span class="wps-dim">(hint only)</span>' + (V.latest ? ' <span aria-hidden="true">\u2192</span><span class="sr-only">, latest</span> Latest ' + esc(V.latest) : '') + '</p><p class="wps-sn__n">The version comes from a file parameter, not a reliable source. Cannot verify update status.</p>';
    else if (V.state === 'latest_unavailable') ver = '<p class="wps-sn__vline">WordPress ' + esc(V.detected) + '</p><p class="wps-sn__n">The latest release could not be retrieved, so the update status is unknown.</p>';
    else ver = '<p class="wps-sn__vline">WordPress ' + esc(V.detected) + ' <span aria-hidden="true">\u2192</span><span class="sr-only">, latest release is</span> Latest ' + esc(V.latest) + '</p>';
    var cv = n.coverage, pct = Math.max(0, Math.min(100, cv.percent));
    return '<div class="wps-sn rep__sum--' + esc(A.level) + '" role="group" aria-labelledby="wps-h">'
      + '<div class="wps-sn__top">'
      + '<div class="wps-sn__score" aria-label="' + esc('External security score: ' + (sc.score == null ? 'no score. ' + scoreNote : sc.score + ' out of 100')) + '"><p class="wps-sn__l">External security score</p><p class="wps-sn__big">' + snapScore(sc) + '</p>' + (scoreNote ? '<p class="wps-sn__n">' + esc(scoreNote) + '</p>' : '') + '</div>'
      + '<div class="wps-sn__head"><p class="wps-eyebrow">Security snapshot</p><h2 id="wps-h" tabindex="-1">' + esc(A.label) + '</h2>'
      + '<p class="wps-sn__sub">' + esc('Vulnerability exposure: ' + (n.vulnerabilities.score == null ? 'no score' : n.vulnerabilities.score + '/100') + ' \u00b7 DNS and email: ' + (n.dnsEmail.score == null ? 'no score' : n.dnsEmail.score + '/100')) + '</p>'
      + '<ul class="wps-sn__sevs" aria-label="Findings by severity">' + sev + '</ul>'
      + '<p class="wps-sn__n">' + esc(n.info + ' informational observation' + (n.info === 1 ? '' : 's') + ', not counted above.') + '</p></div>'
      + '</div>'
      + (A.limitedCoverage ? '<p class="wps-sn__warn">Coverage is limited: only ' + n.coverage.percent + '% of the checks produced a reliable answer, so treat this result with caution.</p>' : '')
      + (n.partial ? '<p class="wps-sn__warn" role="note">Partial scan: some parts could not finish, so these figures may be incomplete. ' + esc(n.limits.join(' ')) + '</p>' : '')
      + '<div class="wps-sn__mid">'
      + '<div class="wps-sn__cell wps-sn__ver"><p class="wps-sn__l">WordPress version</p>' + ver + '<p class="wps-sn__st wps-sn__st--' + st[0] + '"><span class="sr-only">Update status: </span>' + esc(st[1]) + '</p></div>'
      + compCell('Plugins', n.plugins, 'Only plugins that leave public traces can be detected from outside, so the real number may be higher.')
      + compCell('Themes', n.themes, 'Only themes that leave public traces can be detected from outside.')
      + '</div>'
      + '<div class="wps-sn__cov"><div class="wps-sn__covh"><p class="wps-sn__l">Scan coverage</p><p class="wps-sn__covv"><b>' + pct + '%</b></p></div>'
      + '<div class="wps-sn__bar" role="progressbar" aria-label="Scan coverage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span data-w="' + pct + '"></span></div>'
      + '<ul class="wps-sn__cnt"><li><b>' + cv.pass + '</b> Passed</li><li><b>' + cv.notVerified + '</b> Not verified</li><li><b>' + cv.na + '</b> Not applicable</li>' + (cv.errors ? '<li><b>' + cv.errors + '</b> Errors</li>' : '') + '</ul></div>'
      + '<p class="wps-sn__more"><a href="#wps-findings" data-wps-jump="wps-findings">View detailed findings</a> <span class="wps-dim">Scores describe what an outside scan can see; a high score is not proof that a site is secure.</span></p>'
      + '</div>';
  }

  function render(res) {
    var s = summarise(res), wp = res.wordpress || {}, t = res.target || {};
    var issues = s.findings;
    var vulns = vulnCount(issues.filter(function (c) { return c.category === 'vulnerabilities' && c.status === 'issue'; }));
    var possible = vulnCount(issues.filter(function (c) { return c.category === 'vulnerabilities' && c.status === 'warning'; }));

    var h = '<section class="rep wps" aria-labelledby="wps-h">' + snapshotHtml(res) + '<div class="rep__b">';
    if (s.top.length) h += '<h3>Most important to look at</h3><ol class="wps-top">' + s.top.map(function (c) {
      return '<li>' + sevBadge(c.severity) + ' <strong>' + esc(c.title) + '</strong> <span class="wps-dim">' + esc(STATUS_LABEL[c.status] + (c.confidence ? ', ' + (CONF_LABEL[c.confidence] || c.confidence).toLowerCase() : '')) + '</span>' + (c.remediation ? '<br><span class="wps-dim">' + esc(c.remediation) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';

    h += '<h3>Site</h3>' + KT.kv([
        ['Scanned', esc(t.finalUrl || res.url)],
        ['Redirects', t.redirects && t.redirects.length ? esc(t.redirects.join(' ; ')) : ''],
        ['WordPress', wp.detected ? 'Detected (' + esc(CONF_LABEL[wp.confidence] || wp.confidence) + ': ' + esc((wp.signals || []).join(', ')) + ')' : 'Not detected' + (wp.signals && wp.signals.length ? ' (weak signs: ' + esc(wp.signals.join(', ')) + ')' : '')],
        ['Version', wp.detected ? (wp.version ? esc(wp.version) + ' <span class="wps-dim">(' + esc((CONF_LABEL[wp.versionConfidence] || wp.versionConfidence || '').toLowerCase()) + ', from the ' + esc(wp.versionSource) + ')</span>' : 'Hidden' + (wp.versionSource ? ' <span class="wps-dim">(' + esc(wp.versionSource) + ')</span>' : '')) : ''],
        ['Latest WordPress', res.core && res.core.latest ? esc(res.core.latest) : ''],
        ['Install path', wp.detected && t.base ? esc(t.base) : ''],
        ['Multisite', wp.multisite ? 'Signs of a multisite network' : '']
      ]);
    if (wp.detected) h += components(res);
    if (wp.detected) h += '<h3>Known vulnerabilities</h3><p>' + esc(vulns ? vulns + ' published vulnerabilit' + (vulns > 1 ? 'ies match' : 'y matches') + ' versions detected with high confidence.' : 'No published vulnerability matches a version detected with high confidence.')
      + (possible ? ' ' + esc(possible + ' more may apply, but the version behind them is only a hint, so they are listed as warnings.') : '')
      + (res.provider && !res.provider.available ? ' <strong>The vulnerability database could not be reached for part of the scan, so these results are incomplete.</strong>' : '')
      + ' ' + esc('"No known matching vulnerability" means none is on record for that version, not that none exists. Components whose version could not be established are listed under "Not verified", never as safe or vulnerable.') + '</p>';
    if (!wp.detected) h += '<p class="wps-dim">WordPress was not detected, so only the HTTPS, header, DNS and email checks ran.</p>';

    h += '<h3 id="wps-findings" tabindex="-1">Findings</h3>';
    if (!issues.length) h += '<p>No issues or warnings.</p>';
    SEV.slice(0, 4).forEach(function (k) {
      var g = issues.filter(function (c) { return c.severity === k; });
      if (g.length) h += '<h4 class="wps-g" id="wps-g-' + k + '" tabindex="-1">' + sevBadge(k) + ' ' + g.length + ' finding' + (g.length > 1 ? 's' : '') + '</h4>' + g.map(finding).join('');
    });
    var obs = res.checks.filter(function (c) { return c.status === 'info'; });
    if (obs.length) h += '<details class="wps-more"><summary><h3>Observations (' + obs.length + ')</h3></summary><p class="wps-dim">Facts about the site that are not weaknesses by themselves. They do not affect the score.</p>' + obs.map(finding).join('') + '</details>';
    [['pass', 'Passed checks'], ['not_verified', 'Not verified'], ['na', 'Not applicable'], ['error', 'Scan errors']].forEach(function (g) {
      var items = res.checks.filter(function (c) { return c.status === g[0]; });
      if (!items.length) return;
      h += '<details class="wps-more"><summary><h3>' + esc(g[1]) + ' (' + items.length + ')</h3></summary>' + (g[0] === 'not_verified' ? '<p class="wps-dim">These checks could not produce a reliable answer (blocked, rate-limited, challenged, or the version is unknown). They are never counted as passed.</p>' : '') + '<ul class="wps-plain">' + items.map(function (c) {
        return '<li><strong>' + esc(c.title) + '</strong> <span class="wps-dim">' + esc(CAT[c.category] || c.category) + '</span>'
          + (c.description && g[0] !== 'pass' ? '<br><span class="wps-dim">' + esc(c.description) + '</span>' : '')
          + (c.evidence && c.evidence.length ? '<br><span class="wps-dim">' + esc(c.evidence.join(' \u00b7 ')) + '</span>' : '') + '</li>';
      }).join('') + '</ul></details>';
    });

    h += '<details class="wps-more"><summary><h3>How the scores are calculated</h3></summary><div class="wps-prose">'
      + '<p>Each score starts at 100. A confirmed issue costs 40 (critical), 20 (high), 8 (medium) or 3 (low) points; a warning costs 10, 4 or 1.5. Observations, passed and not-applicable checks cost nothing.</p>'
      + '<p>One serious finding dominates: any critical issue caps the score at 39, any high issue at 69, any medium issue at 89, a high-severity warning at 79.</p>'
      + '<p>Checks that could not be verified never add points, and coverage limits the score: the cap is 40 + 0.6 \u00d7 coverage, so a scan where half the checks were blocked cannot score above 70. Below 30% coverage there is no score.</p>'
      + '<p>External posture covers HTTPS, headers, exposed files, public endpoints, the login page, information disclosure, scripts and update status. Vulnerability exposure covers WordPress, plugin and theme vulnerabilities only. DNS and email are scored separately and do not affect the WordPress scores.</p></div></details>';
    h += '<details class="wps-more"><summary><h3>Limitations of an external scan</h3></summary><div class="wps-prose"><ul>'
      + '<li>It sees only what the site shows anonymous visitors. Plugins that leave no public trace, admin settings, file permissions, user accounts and server configuration are invisible to it.</li>'
      + '<li>Two-factor login, password policies, failed-login limits and application passwords cannot be checked without logging in, so they are never reported as missing.</li>'
      + '<li>Versions come from public files. A version read only from a <code>?ver=</code> parameter may not be the real version, so matches based on it are warnings, not confirmed issues.</li>'
      + '<li>Firewalls and bot protection can block the scanner. Blocked checks are marked "not verified".</li>'
      + '<li>Vulnerability matching depends on published advisories. Unpublished or unlisted flaws cannot be found.</li></ul></div></details>';

    h += '<h3>Scan details</h3>' + KT.kv([
      ['Target', esc(t.finalUrl || res.url)],
      ['Started', esc(new Date(res.started).toUTCString())],
      ['Finished', esc(new Date(res.finished || Date.now()).toUTCString())],
      ['Scanner version', esc(res.scanner || 'n/a')],
      ['Requests', esc(String(res.requests)) + ' <span class="wps-dim">(to the site, DNS and data sources)</span>'],
      ['Checks', esc(s.coverage.answered + ' answered, ' + s.coverage.inconclusive + ' not verified, ' + s.counts.na + ' not applicable, ' + s.counts.error + ' errors')],
      ['Vulnerability data', 'WPVulnerability' + (res.provider && res.provider.updated ? ', updated ' + esc(res.provider.updated) : '') + (res.provider && !res.provider.available ? ' <strong>(partly unavailable)</strong>' : '')],
      ['Limitations', res.limits && res.limits.length ? esc(res.limits.join(' ')) : '']
    ]);
    h += '<p class="wps-attr">Vulnerability data from ' + link('https://www.wpvulnerability.com/', 'WPVulnerability') + ' (public domain, CC0), which compiles CVE, Wordfence, Patchstack, WPScan and other advisories; each finding links to the original advisories. Plugin and theme status from WordPress.org.</p></div>'
      + '<div class="rep__share"><span class="lbl">This report:</span><button type="button" class="btn btn--main" data-wps="rescan">Scan again</button><button type="button" class="btn" data-wps="json">Download JSON</button><button type="button" class="btn" data-wps="text">Copy summary</button><button type="button" class="btn" data-wps="print">Print or save as PDF</button><span class="st" role="status" aria-live="polite"></span></div>'
      + '</section>';
    out.innerHTML = h;
    var bar = out.querySelector('.wps-sn__bar span'); if (bar) bar.style.width = bar.getAttribute('data-w') + '%';
    var head = $('#wps-h'); if (head) { head.focus({ preventScroll: true }); head.scrollIntoView({ block: 'nearest', behavior: KT.reduce ? 'auto' : 'smooth' }); }
  }

  function components(res) {
    var c = res.components || [];
    if (!c.length) return '<h3>Plugins and themes</h3><p>None could be seen from outside. Many plugins leave no public trace, so this does not mean none are installed.</p>';
    var rows = c.map(function (x) {
      var v = x.version ? esc(x.version) + '<br><span class="wps-dim">' + esc((CONF_LABEL[x.versionConfidence] || x.versionConfidence || '')) + (x.versionSource ? ': ' + esc(x.versionSource) : '') + '</span>'
        : '<span class="wps-dim">Unknown' + (x.versionSource ? ' (' + esc(x.versionSource) + ')' : '') + '</span>';
      var det = esc(CONF_LABEL[x.detection] || x.detection || '') + (x.sources && x.sources.length ? '<br><span class="wps-dim">' + esc(x.sources.join('; ')) + '</span>' : '');
      var st = [];
      if (x.closed) st.push('<span class="wps-sev wps-sev--high">Closed</span>');
      var chk = res.checks.filter(function (k) { return k.category === 'vulnerabilities' && k.component === x.slug; })[0];
      var n = chk && chk.vulnerabilities ? chk.vulnerabilities.length : 0;
      if (chk && chk.status === 'issue') st.push('<span class="wps-sev wps-sev--' + esc(chk.severity) + '">' + n + ' vulnerabilit' + (n > 1 ? 'ies' : 'y') + '</span>');
      else if (chk && chk.status === 'warning') st.push('<span class="wps-sev wps-sev--medium">Possibly ' + n + ' vulnerabilit' + (n > 1 ? 'ies' : 'y') + '</span>');
      else if (chk && chk.status === 'pass') st.push('<span class="wps-dim">No known matching vulnerability</span>');
      else if (chk) st.push('<span class="wps-dim">Not verified</span>');
      if (x.latest && x.version && x.latest !== x.version) st.push('Update to ' + esc(x.latest));
      return [(x.wporg ? link(x.wporg, x.name || x.slug) : esc(x.name || x.slug)) + '<br><span class="wps-dim">' + esc(x.slug) + '</span>', esc(x.type === 'plugin' ? 'Plugin' : 'Theme'), det, v, x.latest ? esc(x.latest) : '<span class="wps-dim">n/a</span>', st.join(' ') || '<span class="wps-dim">Not checked</span>'];
    });
    return '<h3>Plugins and themes (' + c.length + ')</h3><p class="wps-dim">Detected from public traces. "Confirmed" means the component\u2019s own files were read from the site; no outside scan can prove a component is active, and many plugins leave no trace.</p>'
      + KT.table(['Component', 'Type', 'Detection', 'Detected version', 'Latest', 'Status'], rows, { label: 'Detected plugins and themes' });
  }

  /* each vulnerable component is one finding that lists its vulnerabilities */
  function vulnCount(list) { return list.reduce(function (n, k) { return n + (k.vulnerabilities ? k.vulnerabilities.length : 1); }, 0); }

  function textSummary(res) {
    var s = summarise(res), sc = function (d) { return d.score == null ? 'n/a' : d.score + '/100'; };
    var L = ['WordPress Security Check: ' + (res.target && res.target.finalUrl || res.url), s.assessment.label,
      'External posture ' + sc(s.posture) + ', vulnerability exposure ' + sc(s.vulnerabilities) + ', coverage ' + s.coverage.percent + '%, DNS and email ' + sc(s.dnsEmail),
      SEV.map(function (k) { return SEV_LABEL[k] + ' ' + s.severity[k]; }).join(', ') + '; passed ' + s.counts.pass + ', not verified ' + s.counts.not_verified, ''];
    s.findings.forEach(function (c) { L.push('[' + SEV_LABEL[c.severity] + ', ' + STATUS_LABEL[c.status].toLowerCase() + '] ' + c.title + (c.remediation ? ' - ' + c.remediation : '')); });
    L.push('', 'Scanned with https://khaledbarbar.me/tools/wp-security-check/ on ' + (res.finished || ''));
    return L.join('\n');
  }

  out.addEventListener('click', function (e) {
    var j = e.target.closest('[data-wps-jump]');
    if (j) {
      var tgt = document.getElementById(j.getAttribute('data-wps-jump'));
      if (tgt) { e.preventDefault(); tgt.scrollIntoView({ block: 'start', behavior: KT.reduce ? 'auto' : 'smooth' }); tgt.focus({ preventScroll: true }); }
      return;
    }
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
    else if (a === 'rescan' && lastUrl && !running) run(lastUrl);
  });

  function run(url) {
    running = true; lastUrl = url;
    var btn = form.querySelector('button[type="submit"]'); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Scanning\u2026';
    scan(url).then(function (res) { last = res; render(res); }, function (err) {
      KT.error(out, esc(err.message));
    }).then(function () { running = false; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = 'Scan site'; });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (running) return;
    var url = form.url.value.trim();
    if (!url) return KT.fieldError(form, 'Enter the address of a WordPress site.', 'url');
    if (!form.consent.checked) return KT.fieldError(form, 'Please confirm you own this site or have permission to test it.', 'consent');
    KT.fieldError(form, '');
    /* the target is sent in the request body only: it is never written to this page's address,
       so it stays out of browser history, this site's logs and the Referer header */
    run(url);
  });

  /* an old shared link (?url=) pre-fills the address but never starts a scan: the visitor must confirm
     permission. The parameter is then removed from the address bar. */
  var p = KT.params();
  if (p.url) {
    form.url.value = String(p.url).slice(0, 300);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
  }
})();
