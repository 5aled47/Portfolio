/* Tests for the report's scoring (assets/tools/wp-security-score.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const W = createRequire(import.meta.url)('../../assets/tools/wp-security-score.js');

const c = (status, category, severity, extra = {}) => ({ id: Math.random().toString(36), status, category, severity, ...extra });
const passes = (n, cat = 'headers') => Array.from({ length: n }, () => c('pass', cat));
const res = (checks, wp = true) => ({ wordpress: { detected: wp }, checks });

test('a clean, fully covered scan scores 100 but is never called secure', () => {
  const s = W.summarise(res([...passes(20), ...passes(5, 'vulnerabilities'), ...passes(4, 'dns')]));
  assert.equal(s.posture.score, 100); assert.equal(s.vulnerabilities.score, 100);
  assert.doesNotMatch(s.assessment.label, /secure/i);
});

test('one confirmed critical issue dominates however many checks pass', () => {
  const s = W.summarise(res([...passes(60), c('issue', 'exposure', 'critical'), ...passes(5, 'vulnerabilities')]));
  assert.ok(s.posture.score <= 39); assert.equal(s.assessment.level, 'fail');
});

test('caps: high issue <= 69, medium issue <= 89, high warning <= 79', () => {
  assert.ok(W.scoreOf([...passes(30), c('issue', 'headers', 'high')]).score <= 69);
  assert.ok(W.scoreOf([...passes(30), c('issue', 'headers', 'medium')]).score <= 89);
  assert.equal(W.scoreOf([...passes(30), c('warning', 'vulnerabilities', 'high')]).score, 79);
});

test('observations never cost points; warnings cost less than issues', () => {
  assert.equal(W.scoreOf([...passes(10), c('info', 'login', 'info'), c('info', 'rest', 'info')]).score, 100);
  assert.ok(W.scoreOf([...passes(10), c('warning', 'headers', 'low')]).score > W.scoreOf([...passes(10), c('issue', 'headers', 'low')]).score);
});

test('unverified checks never raise the score, and low coverage caps it', () => {
  const full = W.scoreOf(passes(10)).score;
  const half = W.scoreOf([...passes(10), ...Array.from({ length: 10 }, () => c('not_verified', 'exposure'))]);
  assert.equal(full, 100); assert.equal(half.score, 70); assert.equal(half.limitedBy, 'coverage');
  const blocked = W.scoreOf([...passes(2), ...Array.from({ length: 20 }, () => c('not_verified', 'exposure'))]);
  assert.equal(blocked.score, null); assert.equal(blocked.reason, 'insufficient');
});

test('DNS and email findings stay out of the WordPress scores and the top 3', () => {
  const s = W.summarise(res([...passes(10), ...passes(5, 'vulnerabilities'), c('issue', 'email', 'medium'), ...passes(3, 'dns')]));
  assert.equal(s.posture.score, 100); assert.ok(s.dnsEmail.score <= 89);
  assert.equal(s.top.length, 0); assert.equal(s.assessment.level, 'ok');
});

test('top 3 puts confirmed issues before warnings of the same severity', () => {
  const s = W.summarise(res([...passes(10), c('warning', 'headers', 'medium', { title: 'w' }), c('issue', 'exposure', 'medium', { title: 'i' }), c('issue', 'headers', 'low', { title: 'l' }), c('issue', 'exposure', 'high', { title: 'h' })]));
  assert.deepEqual(s.top.map(x => x.title), ['h', 'i', 'w']);
});

test('no vulnerability score when WordPress is not detected', () => {
  const s = W.summarise(res(passes(10), false));
  assert.equal(s.vulnerabilities.score, null); assert.equal(s.vulnerabilities.reason, 'not_wordpress');
});

test('a mostly blocked scan says so instead of reassuring', () => {
  const s = W.summarise(res([...passes(3), c('warning', 'headers', 'low'), ...Array.from({ length: 30 }, () => c('not_verified', 'exposure'))]));
  assert.match(s.assessment.label, /Too little/); assert.equal(s.posture.score, null);
});

/* ---------------- Security Snapshot ---------------- */
const comp = (type, slug, detection) => ({ type, slug, detection });
const snapRes = (o = {}) => ({ wordpress: { detected: true, version: null, versionConfidence: 'unknown', ...(o.wp || {}) }, core: 'core' in o ? o.core : { latest: '7.2' },
  components: o.components || [], checks: o.checks || [...passes(20), ...passes(5, 'vulnerabilities')], limits: o.limits || [] });

test('snapshot 1: identified and current', () => {
  const n = W.snapshot(snapRes({ wp: { version: '7.2', versionConfidence: 'confirmed' } }));
  assert.equal(n.version.state, 'current'); assert.equal(n.version.latest, '7.2');
});
test('snapshot 2: identified and outdated (incl. 7.10 vs 7.9 and prereleases)', () => {
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.1', versionConfidence: 'high' } })).version.state, 'update');
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.2-RC1', versionConfidence: 'high' } })).version.state, 'update');
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.10', versionConfidence: 'high' }, core: { latest: '7.9.1' } })).version.state, 'current');
});
test('snapshot 3: hidden version is never "up to date" or "outdated"', () => {
  const n = W.snapshot(snapRes());
  assert.equal(n.version.state, 'unidentified'); assert.equal(n.version.latest, '7.2');
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.1', versionConfidence: 'possible' } })).version.state, 'unconfirmed');
});
test('snapshot 4 and 5: component counts, once each, themes apart from plugins, "possible" apart', () => {
  const none = W.snapshot(snapRes());
  assert.deepEqual(none.plugins, { detected: 0, possible: 0 }); assert.deepEqual(none.themes, { detected: 0, possible: 0 });
  const many = W.snapshot(snapRes({ components: [comp('plugin', 'a', 'confirmed'), comp('plugin', 'a', 'confirmed'), comp('plugin', 'b', 'high'), comp('plugin', 'c', 'possible'), comp('theme', 't', 'confirmed'), comp('theme', 'u', 'high')] }));
  assert.deepEqual(many.plugins, { detected: 2, possible: 1 }); assert.deepEqual(many.themes, { detected: 2, possible: 0 });
  assert.equal(W.snapshot({ wordpress: { detected: false }, checks: passes(10) }).plugins, null, 'unknown, not zero, on a non-WordPress site');
});
test('snapshot 6: severity counters exclude informational, use the report\'s own counts', () => {
  const checks = [...passes(30), c('issue', 'exposure', 'critical'), c('issue', 'headers', 'high'), c('warning', 'headers', 'medium'), c('warning', 'headers', 'low'), c('issue', 'login', 'low'), c('info', 'login', 'info'), c('info', 'rest', 'info'), ...passes(5, 'vulnerabilities')];
  const n = W.snapshot(snapRes({ checks }));
  assert.deepEqual(n.severity, { critical: 1, high: 1, medium: 1, low: 2 }); assert.equal(n.info, 2);
  assert.equal(n.score.score, W.summarise(snapRes({ checks })).posture.score, 'same score as the report');
});
test('snapshot 7: partial scan with not-verified results', () => {
  const checks = [...passes(10), ...Array.from({ length: 8 }, () => c('not_verified', 'exposure')), { id: 'step-surface', category: 'login', status: 'error', title: 'x' }, ...passes(3, 'vulnerabilities')];
  const n = W.snapshot(snapRes({ checks, limits: ['Check users, login page and XML-RPC: failed'] }));
  assert.equal(n.partial, true); assert.equal(n.coverage.notVerified, 8); assert.equal(n.coverage.errors, 1);
  assert.equal(n.coverage.pass, 13); assert.equal(n.coverage.percent, W.summarise(snapRes({ checks })).coverage.percent);
});
test('snapshot 8: latest release unavailable', () => {
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.1', versionConfidence: 'high' }, core: { latest: null } })).version.state, 'latest_unavailable');
  assert.equal(W.snapshot(snapRes({ wp: { version: '7.1', versionConfidence: 'high' }, core: undefined })).version.state, 'latest_unavailable');
  assert.equal(W.snapshot(snapRes({ core: null })).version.latest, null);
});
test('browser version comparison matches the Worker\'s', async () => {
  const { vcmp } = await import('../src/version.js');
  const pairs = [['7.1', '7.2'], ['7.2', '7.2.0'], ['7.2-RC1', '7.2'], ['7.2-beta2', '7.2-RC1'], ['7.10', '7.9'], ['6.9.1', '6.9'], ['1.0rc1', '1.0'], ['1.0.0-beta', '1.0.0']];
  for (const [a, b] of pairs) assert.equal(W.vcmp(a, b), vcmp(a, b), `${a} vs ${b}`);
});
