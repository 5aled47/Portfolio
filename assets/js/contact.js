/* Moved out of contact.html so the Content-Security-Policy can forbid inline scripts. */
(function(){
  /* Where messages go: the owner's Formspree form, which emails them to the owner's inbox.
     The form ID is public by design (it only lets people send to this one form); no API key or
     secret is involved. Messages also appear in the Formspree dashboard. */
  var ENDPOINT = 'https://formspree.io/f/mjyrajpk';
  var EMAIL = 'Barbar.Kh@outlook.com';
  var TIMEOUT_MS = 15000;
  var MIN_FILL_MS = 2500;           /* faster than this is almost certainly a bot */

  var form = document.getElementById('cf');
  var send = document.getElementById('cf-send');
  var sendT = send.querySelector('.send__t');
  var live = document.getElementById('cf-live');
  var ok = document.getElementById('fb-ok');
  var bad = document.getElementById('fb-err');
  var retry = document.getElementById('cf-retry');
  var again = document.getElementById('cf-again');
  var mail = document.getElementById('cf-mail');
  var hp = document.getElementById('cf-hp');
  var fields = {
    name: document.getElementById('cf-name'),
    email: document.getElementById('cf-email'),
    message: document.getElementById('cf-msg')
  };
  var started = Date.now();
  var busy = false;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function check(key){
    var el = fields[key], v = el.value.trim(), msg = '';
    if(key === 'name' && !v) msg = 'Please tell me your name, so I know who I’m talking to.';
    if(key === 'email'){
      if(!v) msg = 'I’ll need your email address to reply.';
      else if(!EMAIL_RE.test(v)) msg = 'That email address doesn’t look quite right. Could you check it?';
    }
    if(key === 'message'){
      if(!v) msg = 'Your message is empty. A line or two is plenty.';
      else if(v.length < 10) msg = 'A few more words would help me reply properly.';
    }
    document.getElementById(el.getAttribute('aria-describedby')).textContent = msg;
    if(msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    return !msg;
  }
  Object.keys(fields).forEach(function(k){
    fields[k].addEventListener('blur', function(){ if(fields[k].value.trim() || fields[k].hasAttribute('aria-invalid')) check(k); });
    fields[k].addEventListener('input', function(){ if(fields[k].hasAttribute('aria-invalid')) check(k); });
  });

  function play(panel){
    panel.classList.remove('play'); void panel.offsetWidth; panel.classList.add('play');
  }
  function setBusy(on){
    busy = on;
    [send, retry].forEach(function(b){ if(on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); });
    sendT.textContent = on ? 'Sending…' : 'Send me a message';
    retry.textContent = on ? 'Sending…' : 'Try again';
    form.setAttribute('aria-busy', on ? 'true' : 'false');
  }
  function mailtoFromForm(){
    var body = fields.message.value.trim();
    if(fields.name.value.trim()) body += '\n\n' + fields.name.value.trim();
    return 'mailto:' + EMAIL + '?subject=' + encodeURIComponent('Hello from your portfolio') + '&body=' + encodeURIComponent(body);
  }
  function showSuccess(){
    bad.hidden = true;
    form.hidden = true;
    ok.hidden = false;
    live.textContent = 'Message delivered. Thanks for reaching out. I’ll get back to you as soon as I can.';
    play(ok);
    ok.focus();
  }
  function showFailure(){
    ok.hidden = true;
    bad.hidden = false;
    mail.href = mailtoFromForm();
    live.textContent = 'Your message hasn’t been delivered. Something went wrong on my side. Please try again, or email me directly.';
    play(bad);
    bad.focus();
  }

  function submit(){
    if(busy) return;                                   /* no duplicate submissions */
    var valid = ['name', 'email', 'message'].map(check);
    if(valid.indexOf(false) !== -1){
      var first = ['name', 'email', 'message'][valid.indexOf(false)];
      fields[first].focus();
      live.textContent = 'Please check the highlighted fields.';
      return;
    }
    if(hp.value){ showFailure(); return; }             /* honeypot filled: a bot, never sent */
    if(Date.now() - started < MIN_FILL_MS){
      document.getElementById('cf-msg-err').textContent = 'That was quick! Give it a second and press send again.';
      return;
    }
    setBusy(true);
    live.textContent = 'Sending your message…';
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function(){ if(ctrl) ctrl.abort(); }, TIMEOUT_MS);
    fetch(ENDPOINT, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
      body: JSON.stringify({
        name: fields.name.value.trim(),
        email: fields.email.value.trim(),
        message: fields.message.value.trim(),
        _subject: 'Portfolio message from ' + fields.name.value.trim(),
        _gotcha: hp.value
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function(res){
      return res.json().catch(function(){ return {}; }).then(function(data){
        /* Success only when the service explicitly confirms it accepted the message. */
        var accepted = res.ok && data.ok === true;
        if(!accepted) throw new Error((data.errors && data.errors[0] && data.errors[0].message) || ('HTTP ' + res.status));
      });
    }).then(function(){
      clearTimeout(timer); setBusy(false); showSuccess();
    }, function(){
      clearTimeout(timer); setBusy(false); showFailure();
    });
  }

  form.addEventListener('submit', function(e){ e.preventDefault(); submit(); });
  retry.addEventListener('click', submit);
  again.addEventListener('click', function(){
    form.reset();
    Object.keys(fields).forEach(function(k){ fields[k].removeAttribute('aria-invalid'); document.getElementById(fields[k].getAttribute('aria-describedby')).textContent = ''; });
    ok.hidden = true; form.hidden = false; live.textContent = '';
    started = Date.now() - MIN_FILL_MS;                /* a returning human, not a bot */
    fields.name.focus();
  });
})();
