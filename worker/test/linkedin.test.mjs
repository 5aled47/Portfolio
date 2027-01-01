/* LinkedIn Learning course link: parsing, ID extraction and the lookup (simulated LinkedIn, no network) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFetch } from './fixtures.mjs';
import { makeCtx } from '../src/net.js';
import { parseCourseInput, extractCourse, courseLink, unlockUrl } from '../src/linkedin.js';

const GUEST = `<html><head><title>DevOps Foundations Online Class | LinkedIn Learning, formerly Lynda.com</title>
<meta property="og:title" content="DevOps Foundations Online Class | LinkedIn Learning, formerly Lynda.com"></head><body>
<a href="/learning/other">lyndaVideo:(urn:li:lyndaCourse:7701002,8076127)</a>
<code id="trackingData" style="display: none"><!--{"hashedCourseId":"abc=","urn":"urn:li:lyndaCourse:2703441"}--></code></body></html>`;
/* the logged-in page: HTML-escaped JSON; the course's own videos plus six recommended courses */
const SIGNED_IN = '<html>' + Array.from({ length: 30 }, (_, i) => `lyndaVideo:(urn:li:lyndaCourse:508618,${1000 + i})`).join(' ')
  + ['7701002,8076127', '2427567,3893339', '2823247,4484583', '7689003,27415084', '163751,185792', '661755,6096033'].map(x => `lyndaVideo:(urn:li:lyndaCourse:${x})`.repeat(6)).join(' ')
  + '&quot;trackingUrn&quot;:&quot;urn:li:lyndaCourse:508618&quot;,&quot;title&quot;:&quot;DevOps Foundations (2016)&quot;</html>';

test('accepts course addresses only', () => {
  assert.deepEqual(parseCourseInput('https://www.linkedin.com/learning/devops-foundations-2016'), { slug: 'devops-foundations-2016' });
  assert.deepEqual(parseCourseInput('linkedin.com/learning/devops-foundations-2016/welcome?autoplay=true'), { slug: 'devops-foundations-2016' });
  assert.deepEqual(parseCourseInput('https://fr.linkedin.com/learning/excel-2019/'), { slug: 'excel-2019' });
  assert.deepEqual(parseCourseInput('https://www.linkedin.com/feed/update/urn:li:lyndaCourse:508618/'), { id: '508618' });
  for (const bad of ['', 'https://evil.com/learning/x', 'https://linkedin.com.evil.com/learning/x', 'https://www.linkedin.com/in/someone',
    'https://www.linkedin.com/learning/paths/devops', 'https://www.linkedin.com/learning/search?keywords=x', 'https://www.linkedin.com/learning/'])
    assert.throws(() => parseCourseInput(bad), e => e.code === 'invalid_url', bad);
});

test('finds the course ID, not a recommended course', () => {
  assert.deepEqual(extractCourse(GUEST), { id: '2703441', title: 'DevOps Foundations', how: 'trackingData' });
  assert.deepEqual(extractCourse(SIGNED_IN), { id: '508618', title: 'DevOps Foundations (2016)', how: 'trackingUrn' });
  assert.equal(extractCourse(SIGNED_IN.replace(/trackingUrn/g, 'x')).id, '508618');               // video count: 30 vs 6 each
  assert.equal(extractCourse('<html>' + 'lyndaVideo:(urn:li:lyndaCourse:1,2)'.repeat(4) + 'lyndaVideo:(urn:li:lyndaCourse:3,4)'.repeat(3) + '</html>').id, null);  // no clear leader: no guess
  assert.equal(extractCourse('<html>nothing</html>').id, null);
  assert.equal(unlockUrl('508618'), 'https://www.linkedin.com/feed/update/urn:li:lyndaCourse:508618/');
});

test('lookup follows LinkedIn\'s redirect to a newer version and says so', async () => {
  const f = makeFetch({
    'https://www.linkedin.com/learning/devops-foundations-2016': () => new Response('', { status: 301, headers: { location: 'https://www.linkedin.com/learning/devops-foundations-23454205' } }),
    'https://www.linkedin.com/learning/devops-foundations-23454205': () => new Response(GUEST, { status: 200, headers: { 'content-type': 'text/html' } })
  });
  const r = await courseLink(makeCtx({ fetch: f, budget: 6 }), 'https://www.linkedin.com/learning/devops-foundations-2016');
  assert.equal(r.id, '2703441'); assert.equal(r.redirected, true);
  assert.equal(r.unlockUrl, 'https://www.linkedin.com/feed/update/urn:li:lyndaCourse:2703441/');
  assert.equal(r.courseUrl, 'https://www.linkedin.com/learning/devops-foundations-23454205');
  const sent = f.calls.find(c => c.url.includes('/learning/'));
  assert.match(sent.headers['user-agent'], /KhaledBarbar-Toolkit/); assert.ok(!sent.headers.cookie, 'no cookies');
});

test('lookup errors: missing course, sign-in wall, no ID, and an unlock link needs no request', async () => {
  const f = makeFetch({
    'https://www.linkedin.com/learning/missing-course': () => new Response('<html>404</html>', { status: 404 }),
    'https://www.linkedin.com/learning/walled': () => new Response('', { status: 302, headers: { location: 'https://www.linkedin.com/authwall?trk=x' } }),
    'https://www.linkedin.com/learning/odd-page': () => new Response('<html>no ids</html>', { status: 200 }),
    'https://www.linkedin.com/learning/offsite': () => new Response('', { status: 302, headers: { location: 'https://evil.example/' } })
  });
  const run = u => courseLink(makeCtx({ fetch: f, budget: 6 }), u);
  await assert.rejects(run('https://www.linkedin.com/learning/missing-course'), e => e.code === 'not_found');
  await assert.rejects(run('https://www.linkedin.com/learning/walled'), e => e.code === 'unavailable');
  await assert.rejects(run('https://www.linkedin.com/learning/odd-page'), e => e.code === 'no_id');
  await assert.rejects(run('https://www.linkedin.com/learning/offsite'), e => e.code === 'unavailable');
  assert.ok(!f.calls.some(c => c.url.includes('evil.example')), 'never follows a redirect off LinkedIn');
  const n = f.calls.length;
  const r = await run('https://www.linkedin.com/feed/update/urn:li:lyndaCourse:508618/');
  assert.equal(r.id, '508618'); assert.equal(f.calls.length, n);
});
