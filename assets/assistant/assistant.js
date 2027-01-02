/* Bolt, the site assistant.
   On every page: a "Ask Bolt" button that opens a chat panel. On /assistant/ (an element #bolt-app): the
   full page, with the chat and the job-description match. Both share one conversation, kept in this browser
   tab only (sessionStorage): it follows the visitor from page to page and disappears when the tab closes.
   Answers come from the assistant API (ASSISTANT_API below) as a stream of server-sent events.
   Everything from the API or the visitor goes into the page as text or through esc(): never raw HTML. */
(function () {
  'use strict';
  var API = 'https://mute-haze-4263.khaled-barbar-8f7.workers.dev';
  var STORE = 'bolt.chat.v1';
  var MAX_LEN = 1000, JOB_MAX = 12000, KEEP = 30;
  var AVATAR = '/assets/illustrations/bolt/assistant-avatar.svg';
  var SITE = 'https://khaledbarbar.me';

  var app = document.getElementById('bolt-app');
  var path = location.pathname;

  /* ---------- state (this tab only) ---------- */
  function load() { try { return JSON.parse(sessionStorage.getItem(STORE)) || {}; } catch (e) { return {}; } }
  var state = load();
  if (!Array.isArray(state.messages)) state.messages = [];
  function save() {
    state.messages = state.messages.slice(-KEEP);
    try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage full or blocked: keep going in memory */ }
  }

  /* ---------- helpers ---------- */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var ICONS = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-8 8M10 20H4v-6M4 20l8-8"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M12 5l7 7-7 7"/></svg>'
  };
  function safeUrl(u) {
    try { var x = new URL(u, SITE); return /^https?:$/.test(x.protocol) ? x : null; } catch (e) { return null; }
  }
  function linkAttrs(u) {
    var x = safeUrl(u); if (!x) return null;
    var same = x.origin === location.origin || x.origin === SITE;
    var href = same ? x.pathname + x.search + x.hash : x.href;
    return same ? 'href="' + esc(href) + '"' : 'href="' + esc(href) + '" target="_blank" rel="noopener"';
  }

  /* A small, safe Markdown subset: paragraphs, bullet and numbered lists, **bold**, `code`, [S12] citations
     (linked to the sources the API sent) and bare https links. The text is escaped first. */
  function md(text, sources) {
    var used = [];
    function inline(s) {
      s = esc(s);
      s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (m, label, u) {
        var a = linkAttrs(u.replace(/&amp;/g, '&')); return a ? '<a ' + a + '>' + label + '</a>' : label;
      });
      s = s.replace(/\[((?:S\d+)(?:\s*,\s*S\d+)*)\]/g, function (m, ids) {
        return ids.split(/\s*,\s*/).map(function (id) {
          var src = sources && sources[id]; if (!src) return '';
          var a = linkAttrs(src.u); if (!a) return '';
          if (used.indexOf(id) < 0) used.push(id);
          return '<a class="bchat-cite" ' + a + ' title="' + esc(src.t) + '">' + (used.indexOf(id) + 1) + '</a>';
        }).join('');
      });
      s = s.replace(/(^|[\s(])(https:\/\/[^\s<)]+[^\s<).,;:!?])/g, function (m, pre, u) {
        var a = linkAttrs(u.replace(/&amp;/g, '&')); return a ? pre + '<a ' + a + '>' + u + '</a>' : m;
      });
      return s;
    }
    var out = [], list = null;
    String(text).split('\n').forEach(function (line) {
      var b = line.match(/^\s*[-*•]\s+(.*)$/), o = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (b || o) {
        var type = b ? 'ul' : 'ol';
        if (!list || list.type !== type) { if (list) out.push('</' + list.type + '>'); list = { type: type }; out.push('<' + type + '>'); }
        out.push('<li>' + inline((b || o)[1]) + '</li>');
        return;
      }
      if (list) { out.push('</' + list.type + '>'); list = null; }
      var t = line.replace(/^#+\s*/, '').trim();
      if (t) out.push('<p>' + inline(t) + '</p>');
    });
    if (list) out.push('</' + list.type + '>');
    return { html: out.join(''), used: used };
  }

  /* ---------- suggestions for the current page ---------- */
  function suggestions() {
    var s;
    if (/\/work\/kinsta/.test(path)) s = ['What was Khaled’s role at Kinsta?', 'How does he approach troubleshooting?', 'What was his customer satisfaction score?'];
    else if (/\/work\/whc/.test(path)) s = ['How large was the team he managed?', 'What did he change at WHC?', 'How did he onboard new agents?'];
    else if (/\/work\/oxabox/.test(path)) s = ['What did he centralize at Oxabox?', 'How much time did it save?'];
    else if (/criterion/.test(path)) s = ['What is Criterion?', 'How does Criterion weigh a job assessment?'];
    else if (/hosting-toolkit|^\/tools\//.test(path)) s = ['Why did Khaled build the Hosting Toolkit?', 'Which tool checks email authentication?', 'What can the WordPress Security Check find?'];
    else if (/^\/blog\//.test(path)) s = ['What does Khaled write about?', 'What are his main areas of expertise?'];
    else if (/contact/.test(path)) s = ['How can I contact Khaled?', 'Is he authorized to work in Canada?', 'Is he open to remote work?'];
    else s = ['What does Khaled do today?', 'What did he achieve at Kinsta?', 'Has he led support teams?', 'Is he open to remote work?'];
    return s;
  }

  /* ---------- the chat (shared by the widget and the full page) ---------- */
  function Chat(root, opts) {
    var self = this;
    this.busy = false;
    this.log = el('div', { class: 'bchat-log', role: 'log', 'aria-live': 'off', 'aria-label': 'Conversation with Bolt' });
    this.live = el('div', { class: 'sr-only', 'aria-live': 'polite' });
    this.input = el('textarea', { rows: '1', maxlength: String(MAX_LEN), placeholder: 'Ask about Khaled’s experience, skills or projects…', 'aria-label': 'Your question' });
    this.sendBtn = el('button', { type: 'submit', class: 'bchat-send', 'aria-label': 'Send', html: ICONS.send });
    var note = el('p', { class: 'bchat-note', html: 'AI answers from this site’s content; they can be wrong. A third-party AI service generates them and may use these conversations to improve its AI models. Don’t share personal information. <a href="/assistant/#privacy">More</a>' });
    this.form = el('form', { class: 'bchat-form', novalidate: '' }, [el('div', { class: 'bchat-row' }, [this.input, this.sendBtn]), note]);
    root.appendChild(this.log); root.appendChild(this.form); root.appendChild(this.live);

    this.form.addEventListener('submit', function (e) { e.preventDefault(); self.ask(self.input.value); });
    this.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); self.ask(self.input.value); }
    });
    this.input.addEventListener('input', function () { self.grow(); self.sendBtn.disabled = self.busy || !self.input.value.trim(); });
    this.sendBtn.disabled = true;
    this.opts = opts || {};
    this.render();
  }
  Chat.prototype.grow = function () { this.input.style.height = 'auto'; this.input.style.height = Math.min(this.input.scrollHeight, 140) + 'px'; };
  Chat.prototype.scroll = function () { this.log.scrollTop = this.log.scrollHeight; };
  Chat.prototype.bubble = function (m) {
    if (m.role === 'user') return el('div', { class: 'bchat-msg bchat-msg--user' }, [el('div', { class: 'bchat-bub', text: m.text })]);
    var bub = el('div', { class: 'bchat-bub' });
    this.fill(bub, m);
    return el('div', { class: 'bchat-msg' + (m.error ? ' bchat-err' : '') }, [el('img', { src: AVATAR, alt: '', width: '30', height: '25' }), bub]);
  };
  Chat.prototype.fill = function (bub, m) {
    var self = this;
    if (m.error) {
      bub.textContent = m.text;
      var r = el('button', { type: 'button', class: 'bchat-retry', text: 'Try again' });
      r.addEventListener('click', function () { self.retry(); });
      bub.appendChild(el('div', null, [r]));
      return;
    }
    if (!m.text) { bub.innerHTML = '<span class="bchat-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr-only">Bolt is typing</span>'; return; }
    var r2 = md(m.text, m.sources);
    bub.innerHTML = r2.html;
    if (m.done && r2.used.length) {
      var list = el('div', { class: 'bchat-src' });
      r2.used.forEach(function (id, i) {
        var s = m.sources[id]; var x = safeUrl(s.u); if (!x) return;
        var same = x.origin === location.origin || x.origin === SITE;
        var a = el('a', { href: same ? x.pathname + x.hash : x.href, text: (i + 1) + '. ' + s.t });
        list.appendChild(a);
      });
      bub.appendChild(list);
    }
  };
  Chat.prototype.render = function () {
    var self = this;
    this.log.textContent = '';
    this.log.appendChild(this.bubble({ role: 'assistant', done: true, text: 'Hi, I’m **Bolt**, the assistant on Khaled’s site. Ask me about his experience, skills, projects or how to reach him. I answer from what’s published here and link to the sources.' }));
    if (!state.messages.length) {
      var box = el('div', { class: 'bchat-sugg' });
      suggestions().forEach(function (q) {
        var b = el('button', { type: 'button', text: q });
        b.addEventListener('click', function () { self.ask(q); });
        box.appendChild(b);
      });
      if (!app) box.appendChild(el('a', { href: '/assistant/#job', text: 'Match a job description →' }));
      this.log.appendChild(box);
    }
    state.messages.forEach(function (m) { self.log.appendChild(self.bubble(m)); });
    this.scroll();
  };
  Chat.prototype.retry = function () {
    var last = state.messages[state.messages.length - 1];
    if (last && last.error) state.messages.pop();
    var u = state.messages.pop();
    save(); this.render();
    if (u && u.role === 'user') this.ask(u.text);
  };
  Chat.prototype.ask = function (q) {
    var self = this;
    q = String(q || '').trim();
    if (!q || this.busy) return;
    if (q.length > MAX_LEN) q = q.slice(0, MAX_LEN);
    this.input.value = ''; this.grow();
    state.messages = state.messages.filter(function (m) { return !m.error; });
    state.messages.push({ role: 'user', text: q });
    var reply = { role: 'assistant', text: '', sources: {}, done: false };
    state.messages.push(reply);
    save(); this.render();
    var bub = this.log.lastChild.querySelector('.bchat-bub');
    this.busy = true; this.sendBtn.disabled = true; this.log.setAttribute('aria-busy', 'true');
    var history = state.messages.slice(0, -1).filter(function (m) { return !m.error && m.text; }).slice(-10).map(function (m) { return { role: m.role, text: m.text }; });
    var frame = 0;
    function paint() { frame = 0; self.fill(bub, reply); self.scroll(); }
    function finish(err) {
      self.busy = false; self.log.removeAttribute('aria-busy');
      self.sendBtn.disabled = !self.input.value.trim();
      if (err) {
        state.messages.pop();
        state.messages.push({ role: 'assistant', error: true, text: err });
        save(); self.render();
        self.live.textContent = err;
      } else {
        reply.done = true; save(); paint();
        self.live.textContent = 'Bolt replied: ' + reply.text.replace(/\[S\d+(?:\s*,\s*S\d+)*\]/g, '').replace(/\*\*/g, '');
      }
    }
    fetch(API + '/v1/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer',
      body: JSON.stringify({ messages: history, page: path })
    }).then(function (res) {
      if (!res.ok || !res.body) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          finish((j && j.error && j.error.message) || 'Bolt couldn’t answer just now. Please try again in a moment.');
        });
      }
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = '', failed = null;
      function handle(block) {
        var ev = 'message', data = '';
        block.split('\n').forEach(function (l) {
          if (l.indexOf('event:') === 0) ev = l.slice(6).trim();
          else if (l.indexOf('data:') === 0) data += l.slice(5).trim();
        });
        if (!data) return;
        var j; try { j = JSON.parse(data); } catch (e) { return; }
        if (ev === 'meta') reply.sources = j.sources || {};
        else if (ev === 'error') failed = j.message || 'Bolt couldn’t answer just now.';
        else if (ev === 'message' && typeof j.t === 'string') { reply.text += j.t; if (!frame) frame = requestAnimationFrame(paint); }
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            if (buf.trim()) handle(buf);
            if (failed && !reply.text) return finish(failed);
            if (!reply.text) return finish('Bolt couldn’t answer just now. Please try again in a moment.');
            return finish(null);
          }
          buf += dec.decode(r.value, { stream: true });
          var i;
          while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
          return pump();
        });
      }
      return pump();
    }).catch(function () { finish('Bolt couldn’t be reached. Check your connection and try again.'); });
  };
  Chat.prototype.reset = function () { state.messages = []; save(); this.render(); this.input.focus(); };

  /* ---------- the floating widget ---------- */
  function widget() {
    var root = el('div', { class: 'bchat' });
    var launch = el('button', { type: 'button', class: 'bchat-launch', 'aria-expanded': 'false', 'aria-controls': 'bchat-panel', 'aria-label': 'Ask Bolt, the site assistant' },
      [el('img', { src: AVATAR, alt: '', width: '44', height: '37' }), el('span', { text: 'Ask Bolt' })]);
    var panel = el('div', { class: 'bchat-panel', id: 'bchat-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'bchat-title', hidden: '' });
    var reset = el('button', { type: 'button', class: 'bchat-icon', 'aria-label': 'Start a new conversation', title: 'New conversation', html: ICONS.reset });
    var full = el('a', { class: 'bchat-icon', href: '/assistant/', 'aria-label': 'Open the full assistant page', title: 'Open full page', html: ICONS.expand });
    var close = el('button', { type: 'button', class: 'bchat-icon', 'aria-label': 'Close the assistant', title: 'Close', html: ICONS.close });
    panel.appendChild(el('div', { class: 'bchat-head' }, [
      el('img', { src: AVATAR, alt: '', width: '40', height: '34' }),
      el('div', { class: 'bchat-title' }, [el('strong', { id: 'bchat-title', text: 'Bolt' }), el('span', { text: 'AI assistant · answers from this site' })]),
      reset, full, close
    ]));
    root.appendChild(launch); root.appendChild(panel);
    document.body.appendChild(root);
    document.documentElement.classList.add('has-bchat');
    var chat = null;
    function open(focus) {
      if (!chat) chat = new Chat(panel);
      panel.hidden = false; launch.setAttribute('aria-expanded', 'true');
      state.open = true; save();
      chat.scroll();
      if (focus !== false) chat.input.focus();
    }
    function shut() {
      panel.hidden = true; launch.setAttribute('aria-expanded', 'false');
      state.open = false; save();
      launch.focus();
    }
    launch.addEventListener('click', function () { open(); });
    close.addEventListener('click', shut);
    reset.addEventListener('click', function () { if (chat) chat.reset(); });
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); shut(); } });
    // Reopen on the next page only if the visitor left it open in this tab (never on first visit).
    if (state.open && window.innerWidth > 560) open(false);
  }

  /* ---------- the full page ---------- */
  function page() {
    var root = el('div', { class: 'bchat bchat--page' });
    var tabChat = el('button', { type: 'button', role: 'tab', id: 'btab-chat', 'aria-controls': 'bpane-chat', 'aria-selected': 'true', text: 'Chat' });
    var tabJob = el('button', { type: 'button', role: 'tab', id: 'btab-job', 'aria-controls': 'bpane-job', 'aria-selected': 'false', tabindex: '-1', text: 'Match a job description' });
    var tabs = el('div', { class: 'bchat-tabs', role: 'tablist', 'aria-label': 'Assistant modes' }, [tabChat, tabJob]);
    var paneChat = el('div', { class: 'bchat-pane', id: 'bpane-chat', role: 'tabpanel', 'aria-labelledby': 'btab-chat' });
    var inner = el('div', { class: 'bchat-chat' });
    paneChat.appendChild(inner);
    var paneJob = el('div', { class: 'bchat-pane', id: 'bpane-job', role: 'tabpanel', 'aria-labelledby': 'btab-job', hidden: '' });
    root.appendChild(tabs); root.appendChild(paneChat); root.appendChild(paneJob);
    app.appendChild(root);
    var chat = new Chat(inner);
    var reset = document.getElementById('bolt-reset');
    if (reset) reset.addEventListener('click', function () { chat.reset(); });
    jobUi(paneJob);
    function show(which, focus) {
      var j = which === 'job';
      tabChat.setAttribute('aria-selected', String(!j)); tabJob.setAttribute('aria-selected', String(j));
      tabChat.tabIndex = j ? -1 : 0; tabJob.tabIndex = j ? 0 : -1;
      paneChat.hidden = j; paneJob.hidden = !j;
      if (focus) (j ? tabJob : tabChat).focus();
      if (history.replaceState) history.replaceState(null, '', j ? '#job' : location.pathname);
    }
    tabChat.addEventListener('click', function () { show('chat'); });
    tabJob.addEventListener('click', function () { show('job'); });
    tabs.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show(tabJob.getAttribute('aria-selected') === 'true' ? 'chat' : 'job', true); }
    });
    if (location.hash === '#job') show('job');
  }

  /* ---------- job description match ---------- */
  var LEVEL = { direct: 'Direct match', transferable: 'Strong transferable', partial: 'Partial match', limited: 'Limited match', gap: 'Confirmed gap', unknown: 'Not evidenced', na: 'N/A' };
  var IMP = { critical: 'Critical must-have', required: 'Required', preferred: 'Preferred' };
  var IMP_ORDER = { critical: 0, required: 1, preferred: 2 };
  var ALIGN = { high: 'High', medium: 'Medium', low: 'Low', unknown: 'Unknown' };
  function jobUi(pane) {
    var box = el('div', { class: 'bjob' });
    var ta = el('textarea', { id: 'bjob-text', maxlength: String(JOB_MAX), 'aria-describedby': 'bjob-hint', placeholder: 'https://… or the full job description' });
    var go = el('button', { type: 'submit', class: 'bjob-go', text: 'Analyse the match' });
    var hint = el('span', { class: 'bjob-hint', id: 'bjob-hint' });
    var out = el('div', { class: 'bjob-out', 'aria-live': 'polite' });
    var form = el('form', { novalidate: '' }, [
      el('label', { for: 'bjob-text', text: 'Paste a job posting link or the job description' }), ta,
      el('div', { class: 'bjob-bar' }, [hint, go])
    ]);
    box.appendChild(el('p', { style: 'margin:0 0 14px;color:#c9cdd6;', text: 'Paste the address of a public job posting, or the text of the job description. Bolt extracts the requirements and checks each one against Khaled’s published experience. The score is calculated from those classifications by a fixed formula, not invented by the AI, and every match links to its source.' }));
    box.appendChild(form); box.appendChild(out);
    pane.appendChild(box);
    function count() {
      var n = ta.value.trim().length;
      hint.textContent = !n ? 'A link or text. Nothing is stored.' : isLink(ta.value) ? 'Job posting link. Nothing is stored.' : n.toLocaleString('en') + ' / ' + JOB_MAX.toLocaleString('en') + ' characters. Nothing is stored.';
      go.disabled = !n || busy;
    }
    var busy = false;
    ta.addEventListener('input', count); count();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = ta.value.trim();
      if (!text || busy) return;
      var link = isLink(text);
      busy = true; go.disabled = true; go.textContent = 'Analysing…';
      out.textContent = '';
      out.appendChild(el('p', { class: 'bjob-hint', text: (link ? 'Opening the job posting, reading' : 'Reading') + ' the job description and checking each requirement against the portfolio. This takes about 10 to 30 seconds.' }));
      fetch(API + '/v1/job', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', body: JSON.stringify(link ? { url: text } : { text: text }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (x) {
          out.textContent = '';
          if (!x.ok) out.appendChild(el('p', { class: 'bjob-err', text: (x.j.error && x.j.error.message) || 'The analysis couldn’t be completed. Please try again.' }));
          else report(out, x.j);
        })
        .catch(function () { out.textContent = ''; out.appendChild(el('p', { class: 'bjob-err', text: 'The assistant couldn’t be reached. Check your connection and try again.' })); })
        .then(function () { busy = false; go.textContent = 'Analyse the match'; count(); });
    });
  }
  /* one address and nothing else: read it as a job posting link (the server checks it again) */
  function isLink(v) { return /^(?:https?:\/\/)?[^\s/]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(String(v).trim()); }
  function sourceLink(ev) {
    if (ev.source === 'PROFILE') return el('span', { text: ' (verified profile supplied by Khaled)' });
    var x = safeUrl(ev.url); if (!x) return null;
    return el('span', null, [' (', el('a', { href: x.pathname + x.hash, text: ev.title.replace(/^(.{50}).+$/, '$1…') }), ')']);
  }
  function report(out, r) {
    var J = r.job || {}, rec = r.recommendation || {}, m = r.mustHaves || {}, ev = {};
    (r.evidence || []).forEach(function (e) { ev[e.id] = e; });
    var src = r.source && safeUrl(r.source.url);
    if (src) out.appendChild(el('p', { class: 'bjob-src' }, ['Read from: ', el('a', { href: src.href, target: '_blank', rel: 'noopener nofollow', text: (r.source.title || src.hostname).replace(/^(.{90}).+$/, '$1…') }), el('span', { class: 'sr-only', text: ' (opens in a new tab)' })]));

    // 1–3. job, score, recommendation, summary
    var top = el('div', { class: 'bjob-top' });
    var ring = el('div', { class: 'bjob-score', role: 'img', 'aria-label': r.score === null ? 'Score not available' : 'Career fit score ' + r.score + ' out of 100' },
      [el('b', { text: r.score === null ? '–' : String(r.score) }), el('small', { text: 'out of 100' })]);
    ring.style.setProperty('--v', r.score || 0);
    top.appendChild(ring);
    var head = el('div');
    head.appendChild(el('h3', { text: (J.title || 'This role') + (J.company ? ' · ' + J.company : '') }));
    head.appendChild(el('p', { class: 'bjob-rec bjob-rec--' + (rec.band || 'none') }, [el('strong', { text: rec.label || '' }), rec.provisional ? el('span', { text: ' (provisional)' }) : null, rec.scoreBand ? el('span', { text: ' · score band: ' + rec.scoreBand }) : null]));
    if (r.summary) head.appendChild(el('p', { text: r.summary }));
    // 4–5. coverage
    var ex = r.extraction || {};
    head.appendChild(el('div', { class: 'bjob-kpis' }, [
      el('span', { title: 'Share of the requirements, weighted by importance, that the published profile lets Bolt assess.', text: 'Evidence coverage ' + r.evidenceCoverage + '%' }),
      el('span', { title: 'Requirements extracted from the posting, against those left out because of the 25-requirement limit.', text: 'Requirements extracted: ' + ex.extracted + (ex.omitted ? ' of ' + (ex.extracted + ex.omitted) + ' (' + ex.coverage + '%)' : ' (all)') })
    ]));
    top.appendChild(head);
    out.appendChild(top);
    (rec.flags || []).forEach(function (f) { out.appendChild(el('p', { class: 'bjob-flag bjob-flag--' + f.id, text: f.text })); });

    // 6. must-haves
    if (m.total) {
      out.appendChild(el('h4', { text: 'Must-haves (' + m.total + ')' }));
      var mh = el('div', { class: 'bjob-must' });
      [['direct', m.direct, 'Direct'], ['transferable', m.transferable, 'Transferable'], ['partial', m.partial, 'Partial or limited'], ['unknown', m.unverified, 'To verify'], ['gap', m.gaps, 'Confirmed gaps']].forEach(function (x) {
        mh.appendChild(el('div', { class: 'bjob-must-i bjob-must-i--' + x[0] }, [el('b', { text: String(x[1]) }), el('span', { text: x[2] })]));
      });
      out.appendChild(mh);
    }

    // 7. categories
    if (r.categories && r.categories.length) {
      out.appendChild(el('h4', { text: 'By category' }));
      var cats = el('div', { class: 'bjob-cats' });
      r.categories.forEach(function (c) {
        var bar = el('i', null, [el('b')]); bar.firstChild.style.width = (c.score || 0) + '%';
        var w = c.status === 'scored' ? c.weight + '% → ' + c.effectiveWeight + '%' : c.weight + '%';
        var val = c.status === 'scored' ? String(Math.round(c.score)) : c.status === 'na' ? 'N/A' : 'Not evidenced';
        cats.appendChild(el('div', { class: 'bjob-cat' + (c.status === 'scored' ? '' : ' bjob-cat--off') }, [el('span', null, [c.label, el('small', { text: ' ' + w })]), bar, el('em', { text: val })]));
      });
      out.appendChild(cats);
      if (r.categories.some(function (c) { return c.status !== 'scored'; }))
        out.appendChild(el('p', { class: 'bjob-fine', text: 'Baseline weight → weight used. Categories the role doesn’t ask about (N/A) or that the profile can’t evidence are left out, and their weight is shared proportionally among the scored ones.' }));
    }

    // 8. requirement cards
    out.appendChild(el('h4', { text: 'Requirement by requirement' }));
    var ul = el('ul', { class: 'bjob-reqs' }), shown = {};
    (r.requirements || []).slice().sort(function (a, b) { return IMP_ORDER[a.importance] - IMP_ORDER[b.importance]; }).forEach(function (q) {
      var li = el('li', { class: 'bjob-req' });
      li.appendChild(el('div', { class: 'bjob-req-h' }, [
        el('div', null, [el('strong', { text: q.text }), el('small', { text: IMP[q.importance] || '' })]),
        el('span', { class: 'bjob-tag bjob-tag--' + q.match, text: LEVEL[q.match] || q.match })
      ]));
      if (q.excerpt) li.appendChild(el('p', { class: 'bjob-quote' }, [el('span', { class: 'bjob-lbl', text: 'Employer asks: ' }), '“' + q.excerpt + '”']));
      if (q.evidence && q.evidence.length) {
        var evl = el('ul', { class: 'bjob-ev' });
        q.evidence.forEach(function (id) {
          var e = ev[id]; if (!e) return;
          evl.appendChild(el('li', null, shown[id] ? [el('span', { class: 'bjob-lbl', text: 'Evidence: ' }), 'same as above', sourceLink(e)] : [el('span', { class: 'bjob-lbl', text: 'Evidence: ' }), e.claim, sourceLink(e)]));
          shown[id] = true;
        });
        li.appendChild(evl);
      }
      if (q.note) li.appendChild(el('p', { class: 'bjob-ev' }, [el('span', { class: 'bjob-lbl', text: 'Bolt’s reading: ' }), q.note]));
      ul.appendChild(li);
    });
    out.appendChild(ul);

    // 9–11. strengths, gaps and points to verify, questions
    var verify = (r.toVerify || []).map(function (x) { return 'Not covered by the profile: ' + x.text + ' (' + (IMP[x.importance] || '').toLowerCase() + ').'; }).concat(r.gaps || []);
    var two = el('div', { class: 'bjob-two' });
    two.appendChild(el('div', null, [el('h4', { text: 'Key strengths' }), el('ul', null, (r.strengths || []).map(function (s) { return el('li', { text: s }); }))]));
    two.appendChild(el('div', null, [el('h4', { text: 'Gaps and points to verify' }), el('ul', null, verify.map(function (s) { return el('li', { text: s }); }))]));
    out.appendChild(two);
    if (r.questions && r.questions.length) {
      out.appendChild(el('h4', { text: 'Questions to ask Khaled' }));
      out.appendChild(el('ol', { class: 'bjob-qs' }, r.questions.map(function (s) { return el('li', { text: s }); })));
    }

    // 12. role alignment (separate from the score)
    var al = r.alignment;
    if (al && al.factors && al.factors.length) {
      out.appendChild(el('h4', { text: 'Role alignment: ' + (ALIGN[al.level] || 'Unknown') }));
      out.appendChild(el('p', { class: 'bjob-fine', style: 'margin-top:0', text: 'Is this a good next step for Khaled? Based only on his published preferences, and not part of the score.' }));
      out.appendChild(el('ul', { class: 'bjob-align' }, al.factors.map(function (f) {
        return el('li', null, [el('span', { class: 'bjob-tag bjob-tag--al-' + f.level, text: ALIGN[f.level] }), el('strong', { text: f.label + ': ' }), f.text]);
      })));
    }

    // 13–14. method and disclaimer
    out.appendChild(el('p', { class: 'bjob-fine', text: 'Criterion Career Fit, scoring method v' + r.scoreVersion + ': evidence ratings (direct 100, transferable 75, partial 50, limited 25, confirmed gap 0) weighted by importance (critical ×3, required ×2, preferred ×1) within each category, then by category weight. “Not evidenced” requirements are left out of the score and lower the evidence coverage. Knowledge updated ' + (r.knowledge || '–') + '.' }));
    out.appendChild(el('p', { class: 'bjob-fine', text: 'An AI-assisted assessment of published information, not an assessment made by Khaled. It evaluates documented fit only and is not a hiring decision. For anything decisive, ask Khaled directly.' }));
    out.querySelector('h3').setAttribute('tabindex', '-1');
    out.querySelector('h3').focus();
  }


  if (app) page(); else widget();
})();
