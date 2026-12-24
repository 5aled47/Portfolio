/* WordPress Security Check: scoring. Pure functions, no DOM, so they can be tested in Node.

   Three independent results, plus a separate DNS and email score:
   A. External security posture: HTTPS, headers, exposed files, public endpoints, login page, disclosure,
      scripts, maintenance state of WordPress, plugins and themes.
   B. Known vulnerability exposure: WordPress core, plugin and theme vulnerabilities only.
   C. Scan coverage: the share of checks that produced a reliable answer.

   Each score starts at 100 and loses points per finding:
     confirmed issue:  critical 40, high 20, medium 8, low 3
     warning:          high 10, medium 4, low 1.5   (unconfirmed or hardening)
     observation (info), passed, not applicable: 0
   Rules:
   - One serious finding dominates: any critical issue caps the score at 39, any high issue at 69,
     any medium issue at 89, a high-severity warning at 79.
   - Unverified checks never add points, and limited coverage limits the score: the cap is
     40 + 0.6 x coverage, so 50% coverage cannot score above 70. Below 30% coverage (or fewer than three
     checks with an answer) there is no score: "insufficient data".
   - The score is never presented as "secure"; 100 means "nothing found in what could be checked".
   - Below 30% overall coverage the headline says so, unless a confirmed critical or high issue was found. */
(function (root) {
  'use strict';
  var SEV = ['critical', 'high', 'medium', 'low', 'info'];
  var ISSUE_W = { critical: 40, high: 20, medium: 8, low: 3 };
  var WARN_W = { critical: 10, high: 10, medium: 4, low: 1.5 };
  var DIM = {
    posture: ['https', 'headers', 'exposure', 'rest', 'login', 'endpoints', 'javascript', 'disclosure', 'wordpress', 'components'],
    vulns: ['vulnerabilities'],
    dns: ['dns', 'email']
  };
  var CONF = ['confirmed', 'high', 'possible', 'unknown', 'not_detected'];

  function dimOf(c) { for (var k in DIM) if (DIM[k].indexOf(c.category) >= 0) return k; return 'posture'; }
  /* step failures carry no category of their own beyond the step; count them where they belong */

  function tally(checks) {
    var t = { pass: 0, issue: 0, warning: 0, info: 0, not_verified: 0, na: 0, error: 0 };
    checks.forEach(function (c) { t[c.status] = (t[c.status] || 0) + 1; });
    t.answered = t.pass + t.issue + t.warning;
    t.verifiable = t.answered + t.not_verified + t.error;
    t.coverage = t.verifiable ? Math.round(100 * t.answered / t.verifiable) : 0;
    return t;
  }

  function scoreOf(checks) {
    var t = tally(checks);
    if (!t.verifiable) return { score: null, reason: 'not_applicable', tally: t };
    if (t.answered < 3 || t.coverage < 30) return { score: null, reason: 'insufficient', tally: t };
    var s = 100, cap = 100;
    checks.forEach(function (c) {
      if (c.status === 'issue') {
        s -= ISSUE_W[c.severity] || 0;
        if (c.severity === 'critical') cap = Math.min(cap, 39);
        else if (c.severity === 'high') cap = Math.min(cap, 69);
        else if (c.severity === 'medium') cap = Math.min(cap, 89);
      } else if (c.status === 'warning') {
        s -= WARN_W[c.severity] || 0;
        if (c.severity === 'high' || c.severity === 'critical') cap = Math.min(cap, 79);
      }
    });
    var covCap = Math.round(40 + 0.6 * t.coverage);
    var limitedBy = covCap < cap && covCap < s ? 'coverage' : null;
    cap = Math.min(cap, covCap);
    return { score: Math.max(0, Math.round(Math.min(s, cap))), limitedBy: limitedBy, tally: t };
  }

  function rank(a, b) {
    return SEV.indexOf(a.severity) - SEV.indexOf(b.severity)
      || (a.status === b.status ? 0 : a.status === 'issue' ? -1 : 1)
      || CONF.indexOf(a.confidence) - CONF.indexOf(b.confidence);
  }

  function summarise(res) {
    var checks = (res && res.checks) || [];
    var by = { posture: [], vulns: [], dns: [] };
    checks.forEach(function (c) { by[dimOf(c)].push(c); });
    var wp = res && res.wordpress && res.wordpress.detected;
    var posture = scoreOf(by.posture);
    var vulns = wp ? scoreOf(by.vulns) : { score: null, reason: 'not_wordpress', tally: tally([]) };
    var dns = scoreOf(by.dns);
    var all = tally(by.posture.concat(by.vulns));
    var sev = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, conf = { critical: 0, high: 0, medium: 0, low: 0 };
    checks.forEach(function (c) {
      if (c.status === 'issue' || c.status === 'warning') { sev[c.severity] = (sev[c.severity] || 0) + 1; if (c.status === 'issue' && dimOf(c) !== 'dns') conf[c.severity] = (conf[c.severity] || 0) + 1; }
      else if (c.status === 'info') sev.info++;
    });
    var findings = checks.filter(function (c) { return c.status === 'issue' || c.status === 'warning'; }).sort(rank);
    var wpFindings = findings.filter(function (c) { return dimOf(c) !== 'dns'; });
    var level, label;
    if (conf.critical || conf.high) { level = 'fail'; label = 'Serious issues found'; }
    else if (conf.medium || wpFindings.some(function (c) { return c.status === 'warning' && (c.severity === 'high' || c.severity === 'critical'); })) { level = 'warn'; label = 'Issues to address'; }
    else if (wpFindings.length) { level = 'warn'; label = 'Minor issues and hardening suggestions'; }
    else { level = 'ok'; label = 'No significant issues found in what could be checked'; }
    var limited = all.coverage < 60;
    if (all.coverage < 30 && !(conf.critical || conf.high)) { level = 'warn'; label = 'Too little could be checked for a reliable assessment'; }
    return {
      assessment: { level: level, label: label, limitedCoverage: limited },
      posture: posture, vulnerabilities: vulns, dnsEmail: dns,
      coverage: { percent: all.coverage, answered: all.answered, inconclusive: all.not_verified, errors: all.error, verifiable: all.verifiable },
      severity: sev, confirmedIssues: findings.filter(function (c) { return c.status === 'issue'; }).length,
      warnings: findings.filter(function (c) { return c.status === 'warning'; }).length,
      counts: tally(checks), top: wpFindings.slice(0, 3), findings: findings
    };
  }

  /* ---------- version comparison: same rules as worker/src/version.js (PHP version_compare) ---------- */
  var SPECIAL = { dev: 0, alpha: 1, a: 1, beta: 2, b: 2, rc: 3, '#': 4, pl: 5, p: 5, patch: 5 };
  function canon(v) {
    return String(v).trim().toLowerCase().replace(/[-_+]/g, '.').replace(/([^.\d]+)/g, '.$1.').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '').split('.');
  }
  function partOrder(p) { if (/^\d+$/.test(p)) return null; return p in SPECIAL ? SPECIAL[p] : -1; }
  function vcmp(a, b) {
    var A = canon(a), B = canon(b), n = Math.max(A.length, B.length);
    for (var i = 0; i < n; i++) {
      var x = A[i], y = B[i];
      if (x === undefined) return partOrder(y) === null ? -1 : (partOrder(y) < 4 ? 1 : -1);
      if (y === undefined) return partOrder(x) === null ? 1 : (partOrder(x) < 4 ? -1 : 1);
      var nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      if (nx && ny) { var d = Number(x) - Number(y); if (d) return d < 0 ? -1 : 1; continue; }
      if (nx) return 1;
      if (ny) return -1;
      var e = partOrder(x) - partOrder(y); if (e) return e < 0 ? -1 : 1;
    }
    return 0;
  }
  var VERSION_RE = /^\d+(?:\.\d+){0,3}(?:[-.]?[a-z]+\d*)?$/i;

  /* ---------- the Security Snapshot: a view of the same result, no new calculation ----------
     version.state: current | update | unidentified | unconfirmed | latest_unavailable | not_wordpress
     - "current" and "update" need a version of high or confirmed confidence AND the latest release from
       WordPress.org in this scan; a ?ver= hint is "unconfirmed"; nothing is ever assumed outdated.
     components: counted once per type+slug; detection "possible" (e.g. a REST namespace only) is counted
       separately and never as detected; null (unknown) when WordPress was not detected. */
  function snapshot(res) {
    res = res || {};
    var s = summarise(res);
    var wp = res.wordpress || {};
    var latestRaw = res.core && res.core.latest;
    var latest = latestRaw && VERSION_RE.test(String(latestRaw)) ? String(latestRaw) : null;
    var detected = wp.version && VERSION_RE.test(String(wp.version)) ? String(wp.version) : null;
    var strong = wp.versionConfidence === 'confirmed' || wp.versionConfidence === 'high';
    var state;
    if (!wp.detected) state = 'not_wordpress';
    else if (!detected) state = 'unidentified';
    else if (!strong) state = 'unconfirmed';
    else if (!latest) state = 'latest_unavailable';
    else state = vcmp(detected, latest) < 0 ? 'update' : 'current';

    var comps = null;
    if (wp.detected) {
      var seen = {}, c = { plugin: { detected: 0, possible: 0 }, theme: { detected: 0, possible: 0 } };
      (res.components || []).forEach(function (x) {
        if (!x || (x.type !== 'plugin' && x.type !== 'theme') || !x.slug) return;
        var k = x.type + ':' + x.slug; if (seen[k]) return; seen[k] = 1;
        if (x.detection === 'confirmed' || x.detection === 'high') c[x.type].detected++; else c[x.type].possible++;
      });
      comps = c;
    }
    var errors = (res.checks || []).filter(function (k) { return k.status === 'error'; }).length;
    return {
      score: s.posture, vulnerabilities: s.vulnerabilities, dnsEmail: s.dnsEmail, assessment: s.assessment,
      severity: { critical: s.severity.critical, high: s.severity.high, medium: s.severity.medium, low: s.severity.low },
      info: s.severity.info,
      version: { state: state, detected: detected, confidence: wp.versionConfidence || null, latest: latest },
      plugins: comps && comps.plugin, themes: comps && comps.theme,
      coverage: { percent: s.coverage.percent, pass: s.counts.pass, notVerified: s.counts.not_verified, na: s.counts.na, errors: errors },
      partial: errors > 0 || !!(res.limits && res.limits.length), limits: (res.limits || []).slice()
    };
  }

  var api = { summarise: summarise, scoreOf: scoreOf, tally: tally, dimOf: dimOf, rank: rank, SEV: SEV, vcmp: vcmp, snapshot: snapshot };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WPSScore = api;
})(typeof window !== 'undefined' ? window : this);
