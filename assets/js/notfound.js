/* Moved out of 404.html so the Content-Security-Policy can forbid inline scripts. */
(function(){
  var ask = document.getElementById('ask'), answer = document.getElementById('answer'),
      verdict = document.getElementById('verdict'), dismiss = document.getElementById('dismiss'),
      bot = document.getElementById('bot'), bubble = document.getElementById('bubble');
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var timer = null;
  var IDLE = bubble.textContent;
  function replay(el, cls){ el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  ask.addEventListener('click', function(){
    clearTimeout(timer);
    answer.hidden = false; verdict.hidden = true;
    ask.setAttribute('aria-expanded', 'true');
    bubble.textContent = 'Turn left, then right, then\u2026 wait.';
    replay(answer, 'in'); replay(bot, 'react');
    /* The verdict follows a beat later, so the joke lands; at once when motion is reduced. */
    timer = setTimeout(function(){ verdict.hidden = false; replay(verdict, 'in'); }, calm ? 0 : 1100);
  });
  dismiss.addEventListener('click', function(){
    clearTimeout(timer);
    answer.hidden = true; verdict.hidden = true;
    ask.setAttribute('aria-expanded', 'false');
    bubble.textContent = IDLE;
    bot.classList.remove('react');
    ask.focus();
  });
})();
