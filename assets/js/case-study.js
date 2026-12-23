/* Shared by the three case studies in work/. Moved out of the pages so the Content-Security-Policy can forbid inline scripts. */
  /* reveal-on-scroll */
  var io = new IntersectionObserver(function(es){
    es.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
  }, {threshold:.08});
  document.querySelectorAll('.reveal').forEach(function(el){ io.observe(el); });

  /* build the right-side dot rail from every .page[data-label] */
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var rail = document.querySelector('.rail');
  var slides = [].slice.call(document.querySelectorAll('.page[data-label]'));
  var dots = [];
  slides.forEach(function(sec, i){
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-label', sec.getAttribute('data-label'));
    b.setAttribute('aria-label', 'Go to ' + sec.getAttribute('data-label'));
    if(i === 0) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', function(){ sec.scrollIntoView({behavior: reduce ? 'auto' : 'smooth'}); });
    rail.appendChild(b);
    dots.push(b);
  });
  /* active slide = the one crossing the middle of the viewport (works for any slide height) */
  var spy = new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(e.isIntersecting){
        var idx = slides.indexOf(e.target);
        dots.forEach(function(d){ d.removeAttribute('aria-current'); });
        if(dots[idx]) dots[idx].setAttribute('aria-current', 'true');
      }
    });
  }, {rootMargin:'-45% 0px -50% 0px'});
  slides.forEach(function(s){ spy.observe(s); });
