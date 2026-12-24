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
