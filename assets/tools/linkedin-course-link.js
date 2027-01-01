/* LinkedIn Learning Free Course Link: turns a course address into the shared-course link
   https://www.linkedin.com/feed/update/urn:li:lyndaCourse:<id>/ . The course ID is read from the public course
   page by the toolkit API (POST /v1/linkedin, worker/src/linkedin.js), or, with "Paste the page source", from the
   pasted HTML right here in the browser. extractCourse() below mirrors the one in worker/src/linkedin.js:
   keep the two in step. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  var API = 'https://wp-security-check.khaled-barbar-8f7.workers.dev/v1/linkedin';

  function unlockUrl(id) { return 'https://www.linkedin.com/feed/update/urn:li:lyndaCourse:' + id + '/'; }
  function decode(s) { return s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }

  /* course ID, most reliable source first; the six recommended courses never match 1 or 2, and lose 3 */
  function extractCourse(s) {
    var id = null, how = null, m;
    var td = /id=["']trackingData["'][^>]*>\s*<!--\s*(\{[\s\S]{0,4000}?\})\s*-->/.exec(s);
    if (td) { try { m = /^urn:li:lyndaCourse:(\d{1,12})$/.exec(String(JSON.parse(td[1]).urn || '')); if (m) { id = m[1]; how = 'trackingData'; } } catch (e) { /* next */ } }
    if (!id) { m = /trackingUrn(?:&quot;|\\?")\s*:\s*(?:&quot;|\\?")urn:li:lyndaCourse:(\d{1,12})(?:&quot;|\\?")/.exec(s); if (m) { id = m[1]; how = 'trackingUrn'; } }
    if (!id) {
      var counts = {}, re = /lyndaVideo:\(urn:li:lyndaCourse:(\d{1,12}),\d+\)/g;
      while ((m = re.exec(s))) counts[m[1]] = (counts[m[1]] || 0) + 1;
      var top = Object.keys(counts).map(function (k) { return [k, counts[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      if (top[0] && top[0][1] >= 3 && (!top[1] || top[0][1] >= 2 * top[1][1])) { id = top[0][0]; how = 'videos'; }
    }
    var title = null;
    if (id) { m = new RegExp('trackingUrn(?:&quot;|\\\\?")\\s*:\\s*(?:&quot;|\\\\?")urn:li:lyndaCourse:' + id + '(?:&quot;|\\\\?"),(?:&quot;|\\\\?")title(?:&quot;|\\\\?")\\s*:\\s*(?:&quot;|\\\\?")([^&"\\\\]{1,300})').exec(s); if (m) title = m[1]; }
    if (!title) { m = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{1,300})/i.exec(s) || /<title>([^<]{1,300})<\/title>/i.exec(s); if (m) title = m[1]; }
    if (title) title = decode(title).replace(/\s*(?:Online Class|Online Course)?\s*\|\s*LinkedIn Learning.*$/i, '').trim() || null;
    var canon = /<link[^>]+rel=["']canonical["'][^>]+href=["'](https:\/\/www\.linkedin\.com\/learning\/[a-z0-9-]+)/i.exec(s);
    return { id: id, title: title, how: how, courseUrl: canon ? canon[1] : null };
  }

  function render(r, fromSource) {
    var link = unlockUrl(r.id);
    var html = '<div class="li-res"><p class="li-res__k">Free 24-hour link</p>'
      + '<h3>' + esc(r.title || 'LinkedIn Learning course') + '</h3>'
      + '<div class="li-link"><input id="li-out" type="text" readonly value="' + esc(link) + '" aria-label="Free 24-hour link">'
      + '<button class="btn" type="button" data-copy="#li-out">Copy</button>'
      + '<a class="btn btn--main li-open" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">Open on LinkedIn<span class="sr-only"> (opens in a new tab)</span> <span aria-hidden="true">&#8599;</span></a></div>'
      + K.kv([['Course ID', esc(r.id)], ['Course page', r.courseUrl ? '<a href="' + esc(r.courseUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(r.courseUrl.replace('https://www.', '')) + '<span class="sr-only"> (opens in a new tab)</span></a>' : ''],
        ['Found from', fromSource ? 'the page source you pasted' : r.how === 'link' ? 'the link you pasted' : 'the public course page']]);
    if (r.redirected) html += '<p class="li-redir"><strong>LinkedIn now shows a newer version of this course.</strong> The address you pasted redirects to <a href="' + esc(r.courseUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(r.courseUrl.replace('https://www.', '')) + '<span class="sr-only"> (opens in a new tab)</span></a>, so this link opens that version. For the older version, use &ldquo;Paste the page source instead&rdquo; below, from a browser where the older course still opens.</p>';
    html += '</div>';
    out.innerHTML = html;
  }

  K.bindForm(form, function (v) {
    var url = String(v.url || '').trim();
    if (!url) { K.fieldError(form, 'Paste the address of a LinkedIn Learning course.', 'url'); return; }
    if (!/linkedin\.com\/(learning|feed\/update)\//i.test(url)) { K.fieldError(form, 'That is not a LinkedIn Learning course address. It looks like linkedin.com/learning/course-name.', 'url'); return; }
    K.fieldError(form, '');
    K.busy(out, 'Reading the course page on LinkedIn\u2026');
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 25000);
    return fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: url }), credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.id) throw new Error((j && j.error && j.error.message) || (j && j.message) || 'The lookup did not work. Try again in a minute'); return j; }); },
        function (e) { throw new Error(e.name === 'AbortError' ? 'The lookup took too long. Try again, or paste the page source below' : 'The lookup service could not be reached. Try again, or paste the page source below'); })
      .then(function (j) { render(j, false); }, function (e) { K.error(out, esc(String(e.message).replace(/\.$/, '')) + '.'); })
      .finally(function () { clearTimeout(timer); });
  });

  K.$('#li-src-go').addEventListener('click', function () {
    var src = K.$('#f-src').value;
    if (!src.trim()) { K.error(out, 'Paste the course page&rsquo;s source into the box first.'); return; }
    var r = extractCourse(src);
    if (!r.id) { K.error(out, 'No course ID was found in that text. Make sure you copied the whole source of a course page (linkedin.com/learning/course-name), not a learning path or search page.'); return; }
    render(r, true);
    out.scrollIntoView({ block: 'nearest', behavior: K.reduce ? 'auto' : 'smooth' });
  });
})();
