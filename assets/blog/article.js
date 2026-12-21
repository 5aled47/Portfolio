/* Article pages: reading progress, table of contents, copy-link and code copy buttons. No dependencies. */
(function () {
  'use strict';
  var prose = document.getElementById('prose');
  if (!prose) return;

  /* reading progress: how far the article body has been read (passive scroll listener, one frame at a time) */
  var bar = document.getElementById('progress'), ticking = false;
  function progress() {
    var r = prose.getBoundingClientRect(), vh = window.innerHeight;
    var p = (vh - r.top) / Math.max(1, r.height);
    bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, p)).toFixed(4) + ')';
    ticking = false;
  }
  if (bar) {
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(progress); } }, { passive: true });
    window.addEventListener('resize', progress);
    progress();
  }

  /* table of contents: open beside the article on wide screens, collapsed above it on narrow ones;
     the section being read is marked */
  var toc = document.getElementById('toc');
  if (toc) {
    var wide = window.matchMedia('(min-width: 1001px)');
    var sync = function () { toc.open = wide.matches; };
    sync(); if (wide.addEventListener) wide.addEventListener('change', sync);
    var links = [].slice.call(toc.querySelectorAll('a'));
    var heads = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); }).filter(Boolean);
    if ('IntersectionObserver' in window && heads.length) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          links.forEach(function (a) { if (a.getAttribute('href') === '#' + e.target.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
        });
      }, { rootMargin: '0px 0px -70% 0px' });
      heads.forEach(function (h) { io.observe(h); });
    }
    links.forEach(function (a) { a.addEventListener('click', function () { if (!wide.matches) toc.open = false; }); });
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (ok, no) {
      var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy') ? ok() : no(); } catch (e) { no(e); } finally { t.remove(); }
    });
  }

  /* copy the article's link */
  var btn = document.getElementById('copy-link'), st = document.getElementById('copy-status'), clear = null;
  if (btn) btn.addEventListener('click', function () {
    copy(btn.getAttribute('data-url')).then(function () { st.textContent = 'Link copied.'; btn.textContent = 'Link copied'; },
      function () { st.textContent = 'Copy failed. The link is ' + btn.getAttribute('data-url'); });
    clearTimeout(clear);
    clear = setTimeout(function () { st.textContent = ''; btn.textContent = 'Copy article link'; }, 2500);
  });

  /* code blocks: a copy button and the language label from class="language-x" */
  [].forEach.call(prose.querySelectorAll('pre > code'), function (code) {
    var pre = code.parentNode, m = (code.className || '').match(/language-([\w+-]+)/);
    if (m && !pre.hasAttribute('data-lang')) pre.setAttribute('data-lang', m[1]);
    if (pre.hasAttribute('data-nocopy')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'copy'; b.textContent = 'Copy';
    b.addEventListener('click', function () {
      copy(code.textContent).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Press Ctrl+C'; });
      setTimeout(function () { b.textContent = 'Copy'; }, 2000);
    });
    var wrap = document.createElement('div'); wrap.className = 'codeblock';   /* the button stays put when the code scrolls */
    pre.parentNode.insertBefore(wrap, pre); wrap.appendChild(pre); wrap.appendChild(b);
    if (pre.scrollWidth > pre.clientWidth) pre.setAttribute('tabindex', '0');   /* scrollable code is reachable by keyboard */
  });
})();
