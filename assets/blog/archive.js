/* Blog archive: local search, suggestions, category/tag filters and filtered pagination.
   Runs entirely in the browser against /blog/search-index.json (metadata, headings and topic terms; no
   article bodies). Fetched once, on first use. No server calls while typing.
   The unfiltered archive is pre-rendered HTML (/blog/, /blog/page/N/); this script only takes over when a
   search, category or tag is active, and those views use ?q=&category=&tag=&page= URLs, which are
   noindex and canonical to /blog/. */
(function () {
  'use strict';
  var PER = 8, MIN = 2, WAIT = 475, MAX_SUGG = 5;
  var $ = function (id) { return document.getElementById(id); };
  var input = $('q'); if (!input) return;
  var form = $('search-form'), box = $('sugg-box'), list = $('sugg'), none = $('sugg-none'), status = $('sugg-status'),
      clearBtn = $('q-clear'), cards = $('cards'), count = $('count'), active = $('active'), noresults = $('noresults'),
      pagerBox = $('pager'), heading = $('archive-h');
  var serverCards = cards.innerHTML, serverCount = count.textContent, serverPager = pagerBox.innerHTML, serverPath = location.pathname;
  var data = null, loading = null, timer = null, opts = [], cur = -1;
  var state = { q: '', category: '', tag: '', page: 1 };

  /* ---------- text helpers ---------- */
  var STOP = { a: 1, an: 1, and: 1, the: 1, of: 1, to: 1, in: 1, on: 1, for: 1, is: 1, it: 1, at: 1, by: 1, or: 1, with: 1 };
  function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function norm(s) { return fold(s).replace(/[^a-z0-9+#]+/g, ' ').trim(); }
  function toks(s) { var n = norm(s); return n ? n.split(' ') : []; }
  /* article links from the index must stay on this site: a path such as /blog/slug/, never //host or javascript: */
  function localUrl(u) { u = String(u || ''); return /^\/(?![\/\\])/.test(u) ? u : '/blog/'; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) loading = fetch('/blog/search-index.json', { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('index ' + r.status); return r.json();
    }).then(function (j) {
      j.posts.forEach(function (p) {
        p._title = norm(p.title); p._tt = toks(p.title);
        p._tags = toks(p.tags.join(' ')); p._cat = toks(p.categoryName);
        p._kw = toks(p.keywords.join(' ')); p._hd = toks(p.headings.join(' '));
        p._desc = toks(p.excerpt + ' ' + p.subtitle); p._terms = p.terms;
      });
      data = j; return j;
    });
    return loading;
  }

  /* ---------- relevance ---------- */
  var FIELDS = [
    ['_tt', 40, 'Matched in title'], ['_tags', 25, 'Matched in tags'], ['_cat', 15, 'Matched in category'],
    ['_kw', 10, 'Matched in keywords'], ['_hd', 9, 'Matched in headings'], ['_desc', 5, 'Matched in description'],
    ['_terms', 2, 'Discussed in article topics']
  ];
  function hit(words, t) {
    for (var i = 0; i < words.length; i++) { var w = words[i]; if (w.indexOf(t) === 0 || (t.length >= 4 && w.indexOf(t) > -1)) return true; }
    return false;
  }
  function score(p, qn, terms) {
    var s = 0, best = null;
    if (p._title === qn) { s += 1000; best = FIELDS[0]; }
    else if (qn.length >= 3 && p._title.indexOf(qn) > -1) { s += 300; best = FIELDS[0]; }
    for (var i = 0; i < terms.length; i++) {
      var got = null;
      for (var f = 0; f < FIELDS.length; f++) if (hit(p[FIELDS[f][0]], terms[i])) { got = FIELDS[f]; break; }
      if (!got) return null;                       /* every term must match somewhere */
      s += got[1]; if (!best || got[1] > best[1]) best = got;
    }
    return { p: p, s: s, why: best[2] };
  }
  function search(q) {
    var qn = norm(q), terms = qn.split(' ').filter(function (t) { return t && !(STOP[t] && t.length < 4); });
    if (!terms.length) terms = qn.split(' ').filter(Boolean);
    var out = [];
    data.posts.forEach(function (p) { var r = score(p, qn, terms); if (r) out.push(r); });
    return out.sort(function (a, b) { return b.s - a.s || (a.p.published < b.p.published ? 1 : -1); });
  }

  /* ---------- the archive ---------- */
  function filtered() {
    var pool = data.posts.filter(function (p) {
      return (!state.category || p.category === state.category) && (!state.tag || p.tagSlugs.indexOf(state.tag) > -1);
    });
    if (!state.q) return pool;                     /* newest first, as the index is */
    var ids = {}; pool.forEach(function (p) { ids[p.id] = 1; });
    return search(state.q).filter(function (r) { return ids[r.p.id]; }).map(function (r) { return r.p; });
  }
  function isFiltered() { return !!(state.q || state.category || state.tag); }
  function qs(o) {
    var u = new URLSearchParams();
    if (o.q) u.set('q', o.q); if (o.category) u.set('category', o.category); if (o.tag) u.set('tag', o.tag);
    if (o.page > 1) u.set('page', o.page);
    var s = u.toString(); return '/blog/' + (s ? '?' + s : '');
  }
  function catName(id) { for (var i = 0; i < data.categories.length; i++) if (data.categories[i].id === id) return data.categories[i].name; return id; }
  function tagName(slug) { for (var i = 0; i < data.posts.length; i++) { var k = data.posts[i].tagSlugs.indexOf(slug); if (k > -1) return data.posts[i].tags[k]; } return slug; }

  /* Keep in step with card() in tools/build-blog.mjs. */
  function card(p) {
    var tags = p.tags.length ? '<ul class="tags">' + p.tags.map(function (t, i) { return '<li><a href="/blog/?tag=' + esc(p.tagSlugs[i]) + '">' + esc(t) + '</a></li>'; }).join('') + '</ul>' : '';
    var img = p.cover ? '<img class="card__img" src="' + esc(p.cover.src) + '" alt="' + esc(p.cover.alt) + '" width="' + esc(p.cover.width) + '" height="' + esc(p.cover.height) + '" loading="lazy" decoding="async">' : '';
    return '<li><article class="card' + (p.cover ? ' card--img' : '') + '">' + img + '<div class="card__body">'
      + '<p class="meta"><a class="cat" href="/blog/?category=' + esc(p.category) + '">' + esc(p.categoryName) + '</a><span class="sep" aria-hidden="true">&middot;</span>'
      + '<time datetime="' + esc(p.published) + '">' + esc(p.date) + '</time><span class="sep" aria-hidden="true">&middot;</span><span>' + esc(p.readingTime) + ' min read</span></p>'
      + '<h3 class="card__t"><a href="' + esc(localUrl(p.url)) + '">' + esc(p.title) + '</a></h3><p class="card__x">' + esc(p.excerpt) + '</p>' + tags + '</div></article></li>';
  }
  function pager(cur, total) {
    if (total <= 1) return '';
    var nums = [], n, h = '';
    for (n = 1; n <= total; n++) if (n === 1 || n === total || Math.abs(n - cur) <= 1) nums.push(n); else if (nums[nums.length - 1] !== 0) nums.push(0);
    var href = function (k) { return qs({ q: state.q, category: state.category, tag: state.tag, page: k }); };
    h += cur > 1 ? '<a class="pager__step" href="' + href(cur - 1) + '" data-page="' + (cur - 1) + '"><span aria-hidden="true">&#8592;</span> Previous<span class="sr-only"> page</span></a>' : '<span class="pager__step is-off" aria-hidden="true">&#8592; Previous</span>';
    h += '<ol class="pager__nums">' + nums.map(function (k) {
      return k === 0 ? '<li class="pager__gap" aria-hidden="true">&hellip;</li>' : '<li><a href="' + href(k) + '" data-page="' + k + '"' + (k === cur ? ' aria-current="page"' : '') + '><span class="sr-only">Page </span>' + k + '</a></li>';
    }).join('') + '</ol>';
    h += cur < total ? '<a class="pager__step" href="' + href(cur + 1) + '" data-page="' + (cur + 1) + '">Next<span class="sr-only"> page</span> <span aria-hidden="true">&#8594;</span></a>' : '<span class="pager__step is-off" aria-hidden="true">Next &#8594;</span>';
    return '<nav class="pager" aria-label="Pagination">' + h + '</nav>';
  }
  function markCurrent() {
    [].forEach.call(document.querySelectorAll('.cats a'), function (a) {
      var on = a.getAttribute('data-cat') === state.category && (state.category || !isFiltered());
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    [].forEach.call(document.querySelectorAll('.poptags a'), function (a) {
      if (state.tag && a.getAttribute('data-tag') === state.tag) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }
  function robots(on) {
    var m = document.querySelector('meta[name="robots"][data-filter]');
    if (on && !m) { m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; m.setAttribute('data-filter', ''); document.head.appendChild(m); }
    if (!on && m) m.remove();
  }
  function render() {
    markCurrent(); robots(isFiltered());
    if (!isFiltered()) {                           /* back to the pre-rendered page */
      cards.innerHTML = serverCards; count.textContent = serverCount; pagerBox.innerHTML = serverPager;
      cards.hidden = false; noresults.hidden = true; active.hidden = true; heading.textContent = 'All articles';
      return;
    }
    var all = filtered(), total = Math.max(1, Math.ceil(all.length / PER));
    if (state.page > total) state.page = total;
    var from = (state.page - 1) * PER, slice = all.slice(from, from + PER);
    heading.textContent = state.q ? 'Search results' : 'Filtered articles';
    cards.innerHTML = slice.map(card).join(''); cards.hidden = !slice.length;
    noresults.hidden = !!slice.length;
    count.textContent = all.length === 1 ? '1 matching article.' : all.length ? 'Showing articles ' + (from + 1) + '\u2013' + (from + slice.length) + ' of ' + all.length + ' matching articles.' : 'No matching articles.';
    pagerBox.innerHTML = pager(state.page, total);
    var chips = [];
    if (state.q) chips.push('<button class="chip" type="button" data-drop="q">Search: \u201c' + esc(state.q) + '\u201d <span class="x" aria-hidden="true">&times;</span><span class="sr-only">, remove</span></button>');
    if (state.category) chips.push('<button class="chip" type="button" data-drop="category">Category: ' + esc(catName(state.category)) + ' <span class="x" aria-hidden="true">&times;</span><span class="sr-only">, remove</span></button>');
    if (state.tag) chips.push('<button class="chip" type="button" data-drop="tag">Tag: ' + esc(tagName(state.tag)) + ' <span class="x" aria-hidden="true">&times;</span><span class="sr-only">, remove</span></button>');
    active.innerHTML = '<span class="active__lbl">Active filters:</span>' + chips.join('') + '<button class="linkbtn" type="button" data-clear-all>Clear all</button>';
    active.hidden = false;
  }
  function announce(msg) { status.textContent = ''; setTimeout(function () { status.textContent = msg; }, 30); }
  function go(next, opt) {
    opt = opt || {};
    state = { q: next.q || '', category: next.category || '', tag: next.tag || '', page: next.page || 1 };
    if (!isFiltered()) {
      if (location.pathname === serverPath && !location.search) { render(); return; }   /* back on the pre-rendered page */
      if (serverPath !== '/blog/') { location.href = '/blog/'; return; }              /* this page pre-renders another page's list */
    }
    load().then(function () {
      render();
      var url = isFiltered() ? qs(state) : '/blog/';
      if (opt.replace) history.replaceState(state, '', url); else if (url !== location.pathname + location.search) history.pushState(state, '', url);
      announce(count.textContent);
      if (opt.focus) { $('archive').scrollIntoView({ block: 'start' }); heading.focus({ preventScroll: true }); }
    }).catch(function () { location.href = qs(state); });
  }
  function readUrl() {
    var u = new URLSearchParams(location.search);
    return { q: (u.get('q') || '').slice(0, 120), category: u.get('category') || '', tag: u.get('tag') || '', page: Math.max(1, parseInt(u.get('page'), 10) || 1) };
  }

  /* ---------- suggestions (ARIA 1.2 combobox with a listbox popup) ---------- */
  function open(on) { box.hidden = !on; input.setAttribute('aria-expanded', on && !list.hidden ? 'true' : 'false'); if (!on) setActive(-1); }
  function setActive(i) {
    cur = i;
    opts.forEach(function (o, k) { o.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
    if (i > -1) { input.setAttribute('aria-activedescendant', opts[i].id); opts[i].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  function suggest() {
    var q = input.value.trim();
    if (q.length < MIN) { open(false); return; }
    load().then(function () {
      if (input.value.trim() !== q) return;          /* the visitor kept typing: a newer run will follow */
      var res = search(q).filter(function (r) {   /* within the active category and tag, like the full results */
        return (!state.category || r.p.category === state.category) && (!state.tag || r.p.tagSlugs.indexOf(state.tag) > -1);
      }), top = res.slice(0, MAX_SUGG);
      list.innerHTML = top.map(function (r, i) {
        return '<li class="sugg__opt" role="option" id="sugg-' + i + '" data-url="' + esc(localUrl(r.p.url)) + '" aria-selected="false">'
          + '<span class="sugg__t">' + esc(r.p.title) + '</span>'
          + '<span class="sugg__m">' + esc(r.p.categoryName) + ' &middot; ' + esc(r.p.date) + ' &middot; <span class="sugg__why">' + r.why + '</span></span></li>';
      }).join('') + (res.length ? '<li class="sugg__opt sugg__all" role="option" id="sugg-all" data-all="1" aria-selected="false">View all results (' + res.length + ')</li>' : '');
      opts = [].slice.call(list.querySelectorAll('[role="option"]'));
      list.hidden = !res.length; none.hidden = !!res.length;
      open(true); setActive(-1);
      announce(res.length ? res.length + (res.length === 1 ? ' article matches.' : ' articles match.') + ' Use the arrow keys to browse suggestions.' : 'No articles found.');
    });
  }
  function submitQuery() {
    clearTimeout(timer); open(false);
    go({ q: input.value.trim(), category: state.category, tag: state.tag, page: 1 }, { focus: false });
    $('archive').scrollIntoView({ block: 'start' });
  }
  function choose(o) {
    if (!o) return;
    if (o.getAttribute('data-all')) submitQuery(); else location.href = localUrl(o.getAttribute('data-url'));
  }
  function clearSearch() {
    clearTimeout(timer); input.value = ''; clearBtn.hidden = true; open(false);
    if (state.q) go({ category: state.category, tag: state.tag, page: 1 });
    input.focus();
  }

  input.addEventListener('focus', load, { once: true });
  input.addEventListener('input', function () {
    clearBtn.hidden = !input.value;
    clearTimeout(timer);
    if (input.value.trim().length < MIN) { open(false); return; }
    timer = setTimeout(suggest, WAIT);             /* match only after the visitor pauses */
  });
  input.addEventListener('keydown', function (e) {
    var shown = !box.hidden && opts.length && !list.hidden;
    if (e.key === 'ArrowDown') { if (!shown) { clearTimeout(timer); suggest(); } else setActive(cur < opts.length - 1 ? cur + 1 : 0); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && shown) { setActive(cur > 0 ? cur - 1 : opts.length - 1); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown && cur > -1) choose(opts[cur]); else submitQuery(); }
    else if (e.key === 'Escape') { if (!box.hidden) { open(false); e.preventDefault(); } else if (input.value) { clearSearch(); e.preventDefault(); } }
    else if (e.key === 'Tab') open(false);
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); submitQuery(); });
  list.addEventListener('mousedown', function (e) { e.preventDefault(); });   /* keep focus in the input */
  list.addEventListener('click', function (e) { choose(e.target.closest('[role="option"]')); });
  clearBtn.addEventListener('click', clearSearch);
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.combo')) open(false);
    if (e.target.closest('[data-clear-search]')) { clearSearch(); return; }
    if (e.target.closest('[data-clear-all]')) { input.value = ''; clearBtn.hidden = true; open(false); go({}); input.focus(); return; }
    var drop = e.target.closest('[data-drop]');
    if (drop) { var n = { q: state.q, category: state.category, tag: state.tag, page: 1 }; n[drop.getAttribute('data-drop')] = ''; if (drop.getAttribute('data-drop') === 'q') { input.value = ''; clearBtn.hidden = true; } go(n); return; }
    /* category, tag and filtered-pagination links: real hrefs, handled here without a reload */
    var a = e.target.closest('a[href^="/blog/?"], .cats a[href="/blog/"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    var u = new URLSearchParams(a.getAttribute('href').split('?')[1] || '');
    if (a.hasAttribute('data-page')) go({ q: state.q, category: state.category, tag: state.tag, page: +a.getAttribute('data-page') }, { focus: true });
    else if (a.closest('.cats')) go({ q: state.q, tag: state.tag, category: u.get('category') || '', page: 1 });
    else if (u.get('tag')) go({ q: state.q, category: state.category, tag: state.tag === u.get('tag') && a.closest('.poptags') ? '' : u.get('tag'), page: 1 });
    else if (u.get('category')) go({ q: state.q, tag: state.tag, category: u.get('category'), page: 1 });
  });
  window.addEventListener('popstate', function () {
    var s = readUrl();
    input.value = s.q; clearBtn.hidden = !s.q; go(s, { replace: true });
  });

  /* arriving with filters in the URL (from an article's tag, a shared link or the no-JS search form) */
  var start = readUrl();
  if (start.q || start.category || start.tag) { input.value = start.q; clearBtn.hidden = !start.q; go(start, { replace: true }); }
})();
