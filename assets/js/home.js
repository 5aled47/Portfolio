/* Moved out of index.html so the Content-Security-Policy can forbid inline scripts. */
(function(){
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var onHome = true;
  var navObj = null;

  /* reveal-on-scroll */
  var io = new IntersectionObserver(function(es){
    es.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
  }, {threshold:.08});
  document.querySelectorAll('.reveal').forEach(function(el){ io.observe(el); });


  var sections = [].slice.call(document.querySelectorAll('main > section[id]'));
  function navLinkFor(id){ return document.querySelector('.nav a[href="#' + id + '"]'); }

  /* nav-item scroll-progress fill + subtle hero parallax */
  var ticking = false;
  var heroArt = document.querySelector('.hero__art');
  var totop = document.getElementById('totop');
  function updateNav(){
    var vh = window.innerHeight;
    if(heroArt && !reduce){
      if(window.innerWidth > 900){
        var py = Math.min(window.scrollY || 0, vh * 0.6) * 0.18;
        heroArt.style.transform = 'translate3d(0,' + py.toFixed(1) + 'px,0)';
      } else {
        heroArt.style.transform = '';
      }
    }
    sections.forEach(function(sec){
      var link = navLinkFor(sec.id);
      if(!link) return;
      var r = sec.getBoundingClientRect();
      var p = (vh * 0.82 - r.top) / Math.max(1, r.height * 0.6);
      p = p < 0 ? 0 : (p > 1 ? 1 : p);
      link.style.setProperty('--p', (p * 100).toFixed(1) + '%');
    });
    if(totop){ totop.classList.toggle('is-shown', (window.scrollY || 0) > vh * 0.9); }
    ticking = false;
  }
  function onScroll(){ if(!ticking){ ticking = true; requestAnimationFrame(updateNav); } }
  updateNav();
  window.addEventListener('scroll', onScroll, {passive:true});
  window.addEventListener('resize', onScroll);

  /* scroll-spy: active nav item + per-section background color shift */
  var scenes = {
    home:'#0b0b0d', about:'#0c0d12', experience:'#0b0c11', work:'#0a0e10',
    toolkit:'#0e0d0a', expertise:'#0d0c12', projects:'#0e0d0a', latest:'#0c0d12', 'how-i-work':'#0b0e0d', says:'#0d0c0f', beyond:'#0e0b10'
  };
  var pops = {
    home:'#5b84ff', about:'#ff5e3a', experience:'#5b84ff', work:'#2bb8d6',
    toolkit:'#f2b13c', expertise:'#a876ff', projects:'#f2b13c', latest:'#5b84ff', 'how-i-work':'#28e08c', says:'#e8c873', beyond:'#ff4f87'
  };
  var vivid = ['#5b84ff','#2bb8d6','#a876ff','#28e08c','#ff5e3a'];
  var vIdx = 0;
  function nextColor(){
    vIdx = (vIdx + 1) % vivid.length;
    document.documentElement.style.setProperty('--pop', vivid[vIdx]);
  }
  var spy = new IntersectionObserver(function(es){
    es.forEach(function(e){
      if(e.isIntersecting){
        document.querySelectorAll('.nav a').forEach(function(a){ a.removeAttribute('aria-current'); });
        var link = navLinkFor(e.target.id);
        if(link) link.setAttribute('aria-current', 'true');
        var sc = scenes[e.target.id];
        if(sc) document.documentElement.style.setProperty('--scene', sc);
        if(e.target.id === 'home'){
          document.documentElement.style.setProperty('--pop', vivid[vIdx]);
        } else {
          var pc = pops[e.target.id];
          if(pc) document.documentElement.style.setProperty('--pop', pc);
        }
        onHome = (e.target.id === 'home');
        if(onHome && navObj) navObj.resetTo("Open to remote and hybrid roles across Canada.");
      }
    });
  }, {rootMargin:'-45% 0px -50% 0px'});
  sections.forEach(function(s){ spy.observe(s); });

  /* mobile hamburger menu */
  var toggle = document.querySelector('.navtoggle');
  var sidebar = document.getElementById('primary-nav');
  if(toggle && sidebar){
    function setMenu(open){
      sidebar.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if(open){
        var first = sidebar.querySelector('a');
        if(first) first.focus();
      }
    }
    toggle.addEventListener('click', function(){
      setMenu(toggle.getAttribute('aria-expanded') !== 'true');
    });
    sidebar.querySelectorAll('a').forEach(function(a){
      a.addEventListener('click', function(){ setMenu(false); });
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true'){
        setMenu(false);
        toggle.focus();
      }
    });
  }

  /* ---- technical expertise explorer: tabs + employer filter ---- */
  (function(){
    var xp = document.getElementById('xp');
    if(!xp) return;
    var tablist = xp.querySelector('.xp__tabs');
    var panels = [].slice.call(xp.querySelectorAll('.xp__panel'));
    var status = document.getElementById('xp-status');
    var filters = document.getElementById('xp-filters');
    var current = 'all';
    var names = {all:'all employers', d4a:'Decide4Action', kinsta:'Kinsta', oxabox:'Oxabox', whc:'WHC'};
    var tabs = panels.map(function(p, i){
      var h = p.querySelector('h3');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'xtab';
      b.id = 'tab-' + p.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', p.id);
      var lbl = document.createElement('span'); lbl.textContent = h.getAttribute('data-tab');   /* DOM API, not innerHTML */
      var num = document.createElement('span'); num.className = 'xtab__n'; num.setAttribute('aria-hidden', 'true');
      b.appendChild(lbl); b.appendChild(num);
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', b.id);
      p.setAttribute('tabindex', '0');
      b.addEventListener('click', function(){ select(i, false, true); });
      b.addEventListener('keydown', function(e){
        var k = e.key, n = null;
        if(k === 'ArrowDown' || k === 'ArrowRight') n = (i + 1) % panels.length;
        else if(k === 'ArrowUp' || k === 'ArrowLeft') n = (i - 1 + panels.length) % panels.length;
        else if(k === 'Home') n = 0;
        else if(k === 'End') n = panels.length - 1;
        if(n !== null){ e.preventDefault(); select(n, true, true); }
      });
      tablist.appendChild(b);
      return b;
    });
    function mq(){ return window.matchMedia('(max-width:1200px)').matches; }
    function syncOrientation(){ tablist.setAttribute('aria-orientation', mq() ? 'horizontal' : 'vertical'); }
    syncOrientation();
    window.addEventListener('resize', syncOrientation);
    function select(i, focus, user){
      tabs.forEach(function(t, j){
        var on = (i === j);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        panels[j].classList.toggle('is-active', on);
      });
      if(focus){ tabs[i].focus({preventScroll:true}); }
      /* on narrow layouts the tab strip scrolls sideways: bring the chosen tab into view
         by scrolling the strip only (never the page, so loading the page doesn't jump here) */
      if(mq() && user){
        var tr = tabs[i].getBoundingClientRect(), lr = tablist.getBoundingClientRect();
        tablist.scrollLeft += (tr.left - lr.left) - (lr.width - tr.width) / 2;
      }
    }
    function applyFilter(key){
      current = key;
      var total = 0;
      panels.forEach(function(p, j){
        var shown = 0;
        p.querySelectorAll('.skill').forEach(function(s){
          var ok = key === 'all' || (' ' + s.getAttribute('data-where') + ' ').indexOf(' ' + key + ' ') > -1;
          s.hidden = !ok;
          if(ok) shown++;
        });
        total += shown;
        /* the message is written only when a filter really leaves this category empty */
        var empty = p.querySelector('.xp__empty');
        empty.textContent = shown > 0 ? '' : 'No ' + p.querySelector('h3').textContent + ' skills for ' + names[key] + '. Choose another employer or All.';
        empty.hidden = shown > 0;
        var cnt = tabs[j].querySelector('.xtab__n');
        cnt.textContent = shown;
        tabs[j].classList.toggle('is-empty', shown === 0);
        tabs[j].setAttribute('aria-label', tabs[j].firstChild.textContent + ', ' + shown + (shown === 1 ? ' skill' : ' skills'));
      });
      if(filters){
        filters.querySelectorAll('.fchip').forEach(function(c){
          c.setAttribute('aria-pressed', c.getAttribute('data-filter') === key ? 'true' : 'false');
        });
      }
      if(status){ status.textContent = 'Showing ' + total + ' skills for ' + names[key] + '.'; }
    }
    if(filters){
      filters.hidden = false;
      filters.addEventListener('click', function(e){
        var c = e.target.closest('.fchip');
        if(c) applyFilter(c.getAttribute('data-filter'));
      });
    }
    select(0, false);
    applyFilter('all');
    if(status){ status.textContent = ''; }
  })();

  /* clipped-roll on a shared timer. The headline word rotates continuously;
     the nav status stays static on Home and only rotates off-Home. */
  function makeRoll(rollEl, words){
    if(!rollEl) return null;
    var track = rollEl.querySelector('.roll__track');
    var items = track.children;
    var i = 0;
    function paint(){
      items[0].textContent = words[i];
      items[1].textContent = words[(i + 1) % words.length];
    }
    paint();
    return {
      advance: function(){
        track.style.transition = 'transform .42s cubic-bezier(.16,.86,.26,1)';
        track.style.transform = 'translateY(-50%)';
        setTimeout(function(){
          i = (i + 1) % words.length;
          track.style.transition = 'none';
          track.style.transform = 'translateY(0)';
          paint();
          void track.offsetWidth;
        }, 460);
      },
      resetTo: function(word){
        var idx = words.indexOf(word);
        if(idx >= 0){ i = idx; }
        track.style.transition = 'none';
        track.style.transform = 'translateY(0)';
        paint();
        void track.offsetWidth;
      }
    };
  }
  navObj = makeRoll(document.getElementById('navroll'), [
    "Open to remote and hybrid roles across Canada.",
    "Level 2 support at Decide4Action.",
    "Working in English and French.",
    "PMP certified."
  ]);
  var wordObj = makeRoll(document.getElementById('wordroll'), [
    "infrastructure","cloud hosting","databases","operations"
  ]);
  var rollTimer = null;
  function startRolls(){
    if(!reduce && !rollTimer){
      rollTimer = setInterval(function(){
        if(wordObj) wordObj.advance();
        if(navObj && !onHome) navObj.advance();
        if(onHome) nextColor();
      }, 3600);
    }
  }
  function stopRolls(){ if(rollTimer){ clearInterval(rollTimer); rollTimer = null; } }
  if(!reduce){ setTimeout(startRolls, 2400); }
  if(sidebar){
    sidebar.addEventListener('mouseenter', stopRolls);
    sidebar.addEventListener('mouseleave', startRolls);
    sidebar.addEventListener('focusin', stopRolls);
    sidebar.addEventListener('focusout', startRolls);
  }
})();
