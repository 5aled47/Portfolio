/* Cron Expression Generator: builds or parses a 5-field cron expression, describes it and lists the next runs in any time zone. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MONTH_NAME = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var SPEC = [
    { name: 'minute', min: 0, max: 59 }, { name: 'hour', min: 0, max: 23 }, { name: 'day of month', min: 1, max: 31 },
    { name: 'month', min: 1, max: 12, names: MON, offset: 1 }, { name: 'day of week', min: 0, max: 7, names: DOW, offset: 0 }
  ];
  var MACRO = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
  var DOCS = [
    { t: 'crontab(5) manual', u: 'https://man7.org/linux/man-pages/man5/crontab.5.html' },
    { t: 'WordPress: Hooking WP-Cron into the system task scheduler', u: 'https://developer.wordpress.org/plugins/cron/hooking-wp-cron-into-the-system-task-scheduler/' }
  ];

  /* ---------- parser ---------- */
  function token(s, spec) {
    if (/^\d+$/.test(s)) return +s;
    var i = spec.names ? spec.names.indexOf(s.toUpperCase()) : -1;
    if (i < 0) throw new Error('"' + s + '" is not a valid ' + spec.name + (spec.names ? ' (use a number or a name such as ' + spec.names[1] + ')' : ' (use a number)') + '.');
    return i + spec.offset;
  }
  function parseField(raw, spec) {
    var set = {}, parts = [], warns = [];
    if (raw === '') throw new Error('The ' + spec.name + ' field is empty.');
    raw.split(',').forEach(function (p) {
      var m = /^(\*|[A-Za-z0-9]+)(?:-([A-Za-z0-9]+))?(?:\/(\d+))?$/.exec(p);
      if (!m) throw new Error('"' + p + '" in the ' + spec.name + ' field is not valid cron syntax' + (/[?LW#]/.test(p) ? ' (?, L, W and # belong to Quartz-style schedulers, not standard cron)' : '') + '.');
      var a, b, step = m[3] !== undefined ? +m[3] : 1, kind;
      if (m[1] === '*') { if (m[2]) throw new Error('"' + p + '" is not valid: * cannot start a range.'); a = spec.min; b = spec.max === 7 ? 6 : spec.max; kind = 'star'; }
      else {
        a = token(m[1], spec); b = m[2] !== undefined ? token(m[2], spec) : a; kind = m[2] !== undefined ? 'range' : 'single';
        if (kind === 'single' && m[3] !== undefined) { b = spec.max === 7 ? 6 : spec.max; kind = 'from'; warns.push('"' + p + '" (a start value with a step) is accepted by some cron versions as ' + m[1] + '-' + b + '/' + step + ', but classic Vixie cron rejects it. Write ' + m[1] + '-' + b + '/' + step + ' to be safe.'); }
      }
      [a, b].forEach(function (x) { if (x < spec.min || x > spec.max) throw new Error(x + ' is out of range for the ' + spec.name + ' field (' + spec.min + '-' + spec.max + ').'); });
      if (a > b) throw new Error('The range ' + p + ' runs backwards. Standard cron has no wrap-around ranges; write it as two parts, for example 22-23,0-2.');
      if (step === 0) throw new Error('A step of 0 in "' + p + '" is not allowed.');
      for (var i = a; i <= b; i += step) set[spec.max === 7 && i === 7 ? 0 : i] = true;
      parts.push({ kind: kind, a: a, b: b, step: step, raw: p });
    });
    var values = Object.keys(set).map(Number).sort(function (x, y) { return x - y; });
    return { raw: raw, values: values, has: set, parts: parts, star: raw.charAt(0) === '*', any: raw === '*', warns: warns };
  }
  function parse(expr) {
    var s = String(expr || '').trim().replace(/\s+/g, ' ');
    if (!s) throw new Error('Enter a cron expression, for example */15 * * * *.');
    if (/^@reboot$/i.test(s)) return { reboot: true, expr: '@reboot' };
    if (s.charAt(0) === '@') { var mac = MACRO[s.toLowerCase()]; if (!mac) throw new Error(s + ' is not a cron shortcut. Use @hourly, @daily, @weekly, @monthly, @yearly or @reboot.'); return Object.assign(parse(mac), { macro: s.toLowerCase(), expr: s.toLowerCase() }); }
    var f = s.split(' ');
    if (f.length === 6 || f.length === 7) throw new Error('That has ' + f.length + ' fields. A crontab schedule has exactly 5 (minute hour day-of-month month day-of-week); 6 or 7 fields (seconds or years) are used by Quartz, Spring and some cloud schedulers. If the 6th part is the command, enter only the first 5.');
    if (f.length !== 5) throw new Error('A cron expression has 5 fields separated by spaces; that has ' + f.length + '.');
    var r = { expr: s, f: f.map(function (x, i) { return parseField(x, SPEC[i]); }) };
    r.warns = [].concat.apply([], r.f.map(function (x) { return x.warns; }));
    return r;
  }
  function dayMatches(p, dom, mon, dow) {
    var F = p.f;
    if (!F[3].has[mon]) return false;
    var a = !!F[2].has[dom], b = !!F[4].has[dow];
    return F[2].star || F[4].star ? a && b : a || b;
  }

  /* ---------- time zones ---------- */
  var fmts = {};
  function partsIn(ms, tz) {
    var f = fmts[tz] || (fmts[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { if (p.type !== 'literal') o[p.type] = +p.value; });
    if (o.hour === 24) o.hour = 0;
    return o;
  }
  function offset(ms, tz) { var o = partsIn(ms, tz); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - Math.floor(ms / 1000) * 1000; }
  /* wall-clock time in tz -> epoch ms, or null when that time does not exist (DST gap) */
  function toInstant(y, mo, d, h, mi, tz) {
    var guess = Date.UTC(y, mo - 1, d, h, mi), o1 = offset(guess, tz), t = guess - o1, o2 = offset(t, tz);
    if (o2 !== o1) t = guess - o2;
    var c = partsIn(t, tz);
    return c.hour === h && c.minute === mi && c.day === d ? t : null;
  }
  function nextRuns(p, tz, count, from) {
    var now = from || Date.now(), runs = [], np = partsIn(now, tz), day = new Date(Date.UTC(np.year, np.month - 1, np.day));
    for (var i = 0; i < 366 * 8 && runs.length < count; i++, day.setUTCDate(day.getUTCDate() + 1)) {
      var y = day.getUTCFullYear(), mo = day.getUTCMonth() + 1, d = day.getUTCDate();
      if (!dayMatches(p, d, mo, day.getUTCDay())) continue;
      for (var hi = 0; hi < p.f[1].values.length && runs.length < count; hi++) {
        for (var mi = 0; mi < p.f[0].values.length && runs.length < count; mi++) {
          var t = toInstant(y, mo, d, p.f[1].values[hi], p.f[0].values[mi], tz);
          if (t !== null && t > now) runs.push(t);
        }
      }
    }
    return runs;
  }

  /* ---------- plain English ---------- */
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var ord = function (n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  function joinAnd(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function listText(field, name, unit, ordStep) {
    return joinAnd(field.parts.map(function (p) {
      if (p.kind === 'star') return p.step > 1 ? 'every ' + (ordStep ? ord(p.step) + ' ' + unit : p.step + ' ' + unit + 's') : 'every ' + unit;
      if (p.kind === 'single') return name(p.a);
      var r = name(p.a) + ' through ' + name(p.b);
      return p.step > 1 ? 'every ' + p.step + ' ' + unit + 's from ' + r : r;
    }));
  }
  function describe(p) {
    if (p.reboot) return 'Once, each time the server (or the cron service) starts.';
    var F = p.f, m = F[0], h = F[1], time;
    var simple = function (f) { return f.parts.every(function (x) { return x.kind === 'single'; }); };
    if (m.any && h.any) time = 'every minute';
    else if (m.parts.length === 1 && m.parts[0].kind === 'star' && h.any) time = 'every ' + m.parts[0].step + ' minutes';
    else if (simple(m) && m.values.length === 1 && h.any) time = m.values[0] === 0 ? 'at the start of every hour' : 'at ' + m.values[0] + ' minutes past every hour';
    else if (simple(m) && simple(h) && m.values.length * h.values.length <= 8) time = 'at ' + joinAnd([].concat.apply([], h.values.map(function (hh) { return m.values.map(function (mm) { return pad(hh) + ':' + pad(mm); }); })));
    else {
      var mt = listText(m, String, 'minute');
      time = m.any ? 'every minute' : simple(m) ? 'at minute' + (m.values.length > 1 ? 's ' : ' ') + mt : /^every/.test(mt) ? mt : 'at minutes ' + mt;
      if (h.parts.length === 1 && h.parts[0].kind === 'star') time += ', every ' + (h.parts[0].step > 1 ? h.parts[0].step + ' hours' : 'hour');
      else if (!h.any) {
        var hp = h.parts[0], ht = listText(h, function (x) { return pad(x) + ':00'; }, 'hour');
        if (h.parts.length === 1 && hp.step === 1 && (hp.kind === 'range' || hp.kind === 'single')) time += ', between ' + pad(hp.a) + ':00 and ' + pad(hp.b) + ':59';
        else time += /^every/.test(ht) ? ', ' + ht : ', during the hours starting ' + ht;
      }
    }
    var dom = F[2], dow = F[4], mon = F[3], day;
    var dt = listText(dom, ord, 'day', true), domT = (/^every/.test(dt) ? 'on ' : 'on the ') + dt + ' of the month', wt = listText(dow, function (x) { return DAY_NAME[x]; }, 'day', true), dowT = 'on ' + wt + (/^every/.test(wt) ? ' of the week (counting from Sunday)' : '');
    if (dom.any && dow.any) day = 'every day';
    else if (dow.any) day = domT;
    else if (dom.any) day = dowT;
    else if (dom.star || dow.star) day = domT + ', but only when that day is also ' + dowT.replace(/^on /, 'a ');
    else day = domT + ', and also ' + dowT + ' (either one is enough)';
    var month = mon.any ? '' : ', in ' + listText(mon, function (x) { return MONTH_NAME[x - 1]; }, 'month', true);
    var s = time + ', ' + day + month + '.';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* ---------- form ---------- */
  var visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  (function () {
    var sel = K.$('#f-tz');
    if (!K.$$('option', sel).some(function (o) { return o.value === visitorTz; })) { var o = document.createElement('option'); o.textContent = visitorTz; sel.insertBefore(o, sel.options[1]); }
  })();
  if (location.search) K.$$('input[type="checkbox"]', form).forEach(function (c) { c.checked = false; });
  function toggle() {
    var mode = (K.$('input[name="mode"]:checked', form) || {}).value || 'build', freq = K.$('#f-freq').value;
    K.$$('[data-mode],[data-freq]', form).forEach(function (el) {
      var md = el.getAttribute('data-mode'), fq = el.getAttribute('data-freq');
      var inBuild = md === 'build' || el.closest('[data-mode="build"]');
      var on = (!md || md === mode) && (!fq || (mode === 'build' && fq.split(' ').indexOf(freq) > -1)) && (!inBuild || mode === 'build');
      el.hidden = !on; K.$$('input,select', el).forEach(function (i) { if (!(i.closest('[hidden]'))) i.disabled = false; else i.disabled = true; });
    });
  }
  K.fillForm(form, K.params()); toggle();
  form.addEventListener('change', toggle);

  function int(v, lo, hi, name, field) {
    if (!/^\d+$/.test(String(v).trim()) || +v < lo || +v > hi) { fe(name + ' must be a whole number from ' + lo + ' to ' + hi + '.', field); return null; }
    return +v;
  }
  function compress(days) {          /* [1,2,3,5] -> "1-3,5" */
    var out = [], i = 0;
    while (i < days.length) { var j = i; while (j + 1 < days.length && days[j + 1] === days[j] + 1) j++; out.push(j - i >= 2 ? days[i] + '-' + days[j] : days.slice(i, j + 1).join(',')); i = j + 1; }
    return out.join(',');
  }
  function buildExpr(v) {
    var mi, h;
    if (v.freq === 'minutes') return v.every === '1' ? '* * * * *' : '*/' + v.every + ' * * * *';
    if (v.freq === 'custom') return [v.c1, v.c2, v.c3, v.c4, v.c5].map(function (x) { return String(x).trim() || '*'; }).join(' ');
    if ((mi = int(v.min, 0, 59, 'The minute', 'min')) === null) return null;
    if (v.freq === 'hourly') return mi + ' * * * *';
    if ((h = int(v.hour, 0, 23, 'The hour', 'hour')) === null) return null;
    if (v.freq === 'daily') return mi + ' ' + h + ' * * *';
    if (v.freq === 'weekly') {
      var days = (v.days || '').split(',').filter(Boolean).map(Number).sort();
      if (!days.length) { need('Pick at least one day of the week.', 'days'); return null; }
      return mi + ' ' + h + ' * * ' + (days.length === 7 ? '*' : compress(days));
    }
    var d = int(v.dom, 1, 31, 'The day of the month', 'dom'); if (d === null) return null;
    return mi + ' ' + h + ' ' + d + ' * *';
  }

  /* errors move focus only after an explicit submit, never while typing or on page load */
  var submitting = false;
  form.addEventListener('submit', function () { submitting = true; setTimeout(function () { submitting = false; }, 0); });
  function fe(msg, name) {
    K.fieldError(form, msg, submitting ? name : null);
    var f = name && !submitting && form.querySelector('[name="' + name + '"]'); if (f) f.setAttribute('aria-invalid', 'true');
    return false;
  }
  /* a required field is still empty: on a live run just say what is needed, without an error */
  function need(msg, name) {
    if (submitting) return fe(msg, name);
    K.fieldError(form, ''); out.innerHTML = '<p class="note">' + msg + '</p>'; return false;
  }

  K.bindForm(form, function (v) {
    var expr = v.mode === 'parse' ? v.expr : buildExpr(v);
    if (expr === null) return;
    var p;
    if (v.mode === 'parse' && !String(expr).trim()) return need('Enter a cron expression to check, for example <code>*/15 * * * *</code>.', 'expr');
    try { p = parse(expr); } catch (e) { fe(e.message, v.mode === 'parse' ? 'expr' : v.freq === 'custom' ? 'c1' : null); out.innerHTML = ''; return; }
    K.fieldError(form, '');
    var tz = v.tz || 'UTC', checks = [], st = 'ok', runs = [];
    var cmd = (v.cmd || '').trim() || '/path/to/command';
    var escCmd = cmd.replace(/(^|[^\\])%/g, '$1\\%').replace(/(^|[^\\])%/g, '$1\\%');
    var line = (p.macro || p.expr) + ' ' + escCmd;

    (p.warns || []).forEach(function (w) { checks.push({ status: 'warn', title: 'Non-portable syntax', detail: K.esc(w) }); st = 'warn'; });
    if (!p.reboot) {
      runs = nextRuns(p, tz, 10);
      var F = p.f;
      if (!runs.length) { checks.push({ status: 'fail', title: 'This schedule never runs', detail: 'No matching date exists in the next 8 years, for example the 30th or 31st of February. Check the day-of-month and month fields.' }); st = 'fail'; }
      if (!F[2].any && !F[4].any) {
        if (F[2].star || F[4].star) checks.push({ status: 'warn', title: 'Day of month AND day of week', detail: 'Because one of the two day fields starts with *, cron requires both to match. Many people expect this; others are surprised, so check the run list below.' });
        else checks.push({ status: 'warn', title: 'Day of month OR day of week', detail: 'Both day fields are set, so cron runs on days matching <em>either</em> one, not only days matching both. To run on, say, the first Monday of the month, schedule every Monday and test the date in the command: <code>[ "$(date +\\%d)" -le 07 ] &amp;&amp; command</code>.' });
        if (st === 'ok') st = 'warn';
      }
      if (F[4].parts.some(function (x) { return x.kind !== 'star' && (x.a === 7 || x.b === 7); })) checks.push({ status: 'info', title: '7 means Sunday', detail: 'Both 0 and 7 are Sunday in standard cron. 0 is the more portable choice.' });
      [[0, 60, 'minute', 'hour'], [1, 24, 'hour', 'day']].forEach(function (x) {
        var f = F[x[0]];
        f.parts.forEach(function (pt) { if ((pt.kind === 'star' || pt.kind === 'from') && pt.step > 1 && x[1] % pt.step) { checks.push({ status: 'warn', title: 'Uneven step: ' + K.esc(pt.raw), detail: x[1] + ' is not a multiple of ' + pt.step + ', so the gap between the last run of each ' + x[3] + ' and the first run of the next one is shorter than ' + pt.step + ' ' + x[2] + 's.' }); if (st === 'ok') st = 'warn'; } });
      });
      if (F[0].any && F[1].any) checks.push({ status: 'info', title: 'Runs every minute', detail: '1,440 times a day. Make sure one run finishes before the next starts, or use a lock (<code>flock -n /tmp/job.lock command</code>).' });
      if (!F[2].any && F[2].values.some(function (d) { return d > 28; }) && runs.length) checks.push({ status: 'info', title: 'Not every month has day ' + F[2].values.filter(function (d) { return d > 28; }).join(', '), detail: 'Months without that day are skipped; cron does not move the run to the last day. Run on the 28th, or test for the last day inside the command.' });
      if (runs.length && F[1].values.some(function (hh) { return hh >= 1 && hh <= 3; }) && !F[1].any && tz !== 'UTC') checks.push({ status: 'info', title: 'Inside the usual daylight saving change window', detail: 'In ' + K.esc(tz) + ', a job between 01:00 and 03:59 may be skipped or run twice on the nights the clocks change, depending on the cron implementation.' });
    } else checks.push({ status: 'info', title: '@reboot runs when cron starts', detail: 'That is usually at boot, but restarting the cron service can also trigger it on some systems. Not every cron implementation supports @reboot.' });
    if (/(^|[^\\])%/.test(cmd)) { checks.push({ status: 'warn', title: 'The command contains %', detail: 'In a crontab, an unescaped % ends the command and the rest becomes its input. The line below escapes it as \\%.' }); if (st === 'ok') st = 'warn'; }
    if (!/^(\/|cd |[A-Z_]+=)/.test(cmd) && !/^\/path/.test(cmd)) checks.push({ status: 'info', title: 'Command without a full path', detail: 'Cron runs with a minimal PATH. Use the full path to the program (find it with <code>which php</code> or <code>which wp</code>).' });

    var dfmt = function (z) { return new Intl.DateTimeFormat(undefined, { timeZone: z, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); };
    var fs = dfmt(tz), fv = dfmt(visitorTz), same = tz === visitorTz || runs.every(function (t) { return fs.format(t) === fv.format(t); });
    var rows = runs.map(function (t, i) { var r = [String(i + 1), { html: K.esc(fs.format(t)), cls: 'num' }]; if (!same) r.push({ html: K.esc(fv.format(t)), cls: 'num' }); r.push(K.fmtDuration((t - Date.now()) / 1000)); return r; });
    var head = ['#', 'Server time (' + K.esc(tz) + ')'].concat(same ? [] : ['Your time (' + K.esc(visitorTz) + ')'], ['From now']);

    K.report(out, {
      status: st, focus: false, title: describe(p),
      summary: p.macro ? K.esc(p.macro) + ' is shorthand for <code>' + K.esc(MACRO[p.macro]) + '</code>.' : (st === 'ok' ? 'Valid standard cron expression.' : 'Valid, with points to check below.'),
      checks: checks,
      body: '<p class="cron-expr">' + K.esc(p.macro || p.expr) + '</p>' +
        '<h3>Crontab line</h3>' + K.code(line, { label: 'Crontab line' }) +
        '<p>Add it with <code>crontab -e</code> as the user that owns the site files (not root, unless the job needs it).</p>' +
        (runs.length ? '<h3>Next ' + runs.length + ' runs</h3>' + K.table(head, rows, { label: 'Next run times' }) : ''),
      explain: p.reboot ? '<p>@reboot is not a time schedule, so there are no run times to list.</p>' :
        '<p>Fields: minute <code>' + K.esc(p.f[0].raw) + '</code>, hour <code>' + K.esc(p.f[1].raw) + '</code>, day of month <code>' + K.esc(p.f[2].raw) + '</code>, month <code>' + K.esc(p.f[3].raw) + '</code>, day of week <code>' + K.esc(p.f[4].raw) + '</code>.</p>' +
        '<p>Times are worked out for the server time zone you picked (' + K.esc(tz) + '), because cron uses the server\u2019s clock' + (same ? '' : ', and shown in your own time zone alongside') + '. Daylight saving changes are taken into account.</p>',
      actions: ['Check the server\u2019s time zone with <code>timedatectl</code> (or <code>date</code>) and pick it above if it is not UTC.',
        'Test the command by hand first, as the same user, with the same full paths.',
        'While testing, log output to a file instead of <code>/dev/null</code> so errors are visible.'],
      docs: DOCS
    });
  }, { live: true, runOnLoad: true });

  window.cronTool = { parse: parse, nextRuns: nextRuns, describe: describe };   /* exposed for testing in the console */
})();
