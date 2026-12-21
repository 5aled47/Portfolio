/* Troubleshooting guide engine: one question at a time, answers kept in the URL (?path=0.2.1), result via KT.report. */
(function () {
  'use strict';
  function start(cfg) {
    var KT = window.KT, esc = KT.esc;
    var box = document.getElementById('guide'), out = document.getElementById('out');
    if (!box || !out) return;
    var nodes = cfg.nodes, path = [];
    Object.keys(nodes).forEach(function (k) {
      (nodes[k].options || []).forEach(function (o) { if (!nodes[o.next]) console.warn('guide: node "' + k + '" points to missing "' + o.next + '"'); });
    });

    /* walk the answers from the start; stops at the first index that doesn't fit */
    function walk(p) {
      var id = cfg.start, steps = [], clean = [];
      for (var i = 0; i < p.length; i++) {
        var n = nodes[id], o = n && n.options && n.options[p[i]];
        if (!o || !nodes[o.next]) break;
        steps.push({ q: n.q, a: o.label, crumb: o.crumb || o.label });
        clean.push(p[i]); id = o.next;
      }
      return { id: id, node: nodes[id], steps: steps, path: clean };
    }

    function render(focusQ, focusReport) {
      var w = walk(path), n = w.node;
      path = w.path;
      KT.setParams({ path: path.join('.') });
      var trail = w.steps.length ? '<ol class="guide__trail" aria-label="Your answers so far">' + w.steps.map(function (s) { return '<li>' + esc(s.crumb) + '</li>'; }).join('') + '</ol>' : '';
      var nav = w.steps.length ? '<div class="guide__nav"><button type="button" class="btn" data-g="back">&#8592; Back</button><button type="button" class="btn" data-g="restart">Start over</button></div>' : '';
      var html;
      if (n.result) {
        html = trail + '<h2 class="guide__q" id="guide-q" tabindex="-1">Diagnosis: ' + esc(n.title) + '</h2>'
          + '<div class="guide__help"><p>The diagnosis, the reasoning and the fix are below. Use Back to change an answer.</p></div>' + nav;
      } else {
        html = trail + '<h2 class="guide__q" id="guide-q" tabindex="-1">' + esc(n.q) + '</h2>'
          + (n.help ? '<div class="guide__help">' + n.help + '</div>' : '')
          + '<div class="guide__opts" role="group" aria-labelledby="guide-q">' + n.options.map(function (o, i) {
            return '<button type="button" class="btn" data-g="opt" data-i="' + i + '">' + esc(o.label) + '</button>';
          }).join('') + '</div>' + nav;
      }
      box.innerHTML = html;
      if (n.result) showResult(n, w.steps, focusReport);
      else { out.innerHTML = ''; if (focusQ) document.getElementById('guide-q').focus(); }
    }

    function showResult(n, steps, focus) {
      var answers = '<h3>Your answers</h3><ol class="guide__answers">' + steps.map(function (s) { return '<li>' + esc(s.q) + ' <strong>' + esc(s.a) + '</strong></li>'; }).join('') + '</ol>';
      var text = [n.title, KT.strip(n.summary || ''), '', 'Answers:'].concat(steps.map(function (s, i) { return (i + 1) + '. ' + s.q + ' ' + s.a; }));
      if (n.actions && n.actions.length) { text.push('', 'Recommended actions:'); n.actions.forEach(function (a, i) { text.push((i + 1) + '. ' + KT.strip(a)); }); }
      text.push('', 'Report: ' + location.href);
      KT.report(out, {
        status: n.result, badge: n.badge, title: esc(n.title), summary: n.summary, checks: n.checks,
        body: (n.body || '') + answers, explain: n.explain, actions: n.actions, docs: n.docs,
        text: text.join('\n'), focus: !!focus
      });
    }

    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-g]');
      if (!b) return;
      var g = b.getAttribute('data-g');
      if (g === 'opt') path.push(+b.getAttribute('data-i'));
      else if (g === 'back') path.pop();
      else if (g === 'restart') path = [];
      render(true, true);
    });

    var p = (KT.params().path || '').split('.').filter(function (x) { return /^\d+$/.test(x); }).map(Number);
    path = p;
    render(false, false);
  }
  window.KTGuide = { start: start };
})();
