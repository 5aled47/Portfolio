/* Unix Timestamp Converter: timestamp <-> date in UTC, local and any IANA time zone; shows the current time. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), from = K.$('#f-from'), tzSel = K.$('#f-tz');
  var DOCS = [
    { t: 'RFC 3339: Date and time on the internet', u: 'https://www.rfc-editor.org/rfc/rfc3339' },
    { t: 'MDN: Date', u: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date' },
    { t: 'MDN: Intl.DateTimeFormat', u: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat' }
  ];
  var INT32 = 2147483647, MAXMS = 8.64e15;
  var UNITS = { s: ['seconds', 1000], ms: ['milliseconds', 1], us: ['microseconds', 0.001], ns: ['nanoseconds', 0.000001] };
  var local = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  /* time zone list */
  var zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Africa/Cairo', 'Asia/Dubai', 'Asia/Beirut', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland']; }
  if (zones.indexOf('UTC') < 0) zones.unshift('UTC');
  if (zones.indexOf(local) < 0) zones.unshift(local);
  tzSel.innerHTML = zones.map(function (z) { return '<option value="' + K.esc(z) + '"' + (z === local ? ' selected' : '') + '>' + K.esc(z.replace(/_/g, ' ')) + (z === local ? ' (yours)' : '') + '</option>'; }).join('');

  /* the ticking clock: text update once per second, no animation */
  var nowEl = K.$('#ts-now'), nowMs = K.$('#ts-now-ms');
  function tick() { var n = Date.now(); nowEl.textContent = Math.floor(n / 1000); nowMs.textContent = '(' + n + ' ms)'; }
  tick(); setInterval(tick, 1000);

  var binder;
  K.$('#ts-use').addEventListener('click', function () { form.ts.value = Math.floor(Date.now() / 1000); from.value = 'ts'; binder.run(); });
  form.ts.addEventListener('input', function () { from.value = 'ts'; });
  form.dt.addEventListener('input', function () { from.value = 'dt'; });

  /* offset of a time zone at a given instant, in ms */
  function offset(ms, tz) {
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  }
  function zonedToMs(s, tz) {
    var m = s.match(/^(\d{4,})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?$/);
    if (!m) return NaN;
    var guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0), +((m[7] || '0') + '00').slice(0, 3));
    var t = guess - offset(guess, tz);
    return guess - offset(t, tz);
  }
  var fmt = function (d, tz) { return d.toLocaleString(undefined, { timeZone: tz, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }); };
  function span(s) { var days = s / 86400; return days >= 730 ? 'about ' + (days / 365.25).toFixed(1) + ' years' : days >= 3 ? Math.round(days).toLocaleString() + ' days' : K.fmtDuration(s); }
  function relative(ms) { var d = (ms - Date.now()) / 1000; return Math.abs(d) < 1 ? 'now' : d > 0 ? 'in ' + span(d) : span(-d) + ' ago'; }

  binder = K.bindForm(form, function (v) {
    var tz = zones.indexOf(v.tz) > -1 ? v.tz : local, ts = String(v.ts || '').trim().replace(/[,_\s]/g, ''), ms, checks = [], unit;
    var useDt = v.from === 'dt' ? !!v.dt : !ts && !!v.dt;
    if (!ts && !v.dt) { K.fieldError(form, ''); out.innerHTML = ''; return; }
    if (useDt) {
      ms = zonedToMs(v.dt, tz);
      if (isNaN(ms)) { K.fieldError(form, 'That date and time is not valid.', 'dt'); return; }
      checks.push({ status: 'info', title: 'Read ' + K.esc(v.dt.replace('T', ' ')) + ' as ' + K.esc(tz) + ' time' });
    } else {
      if (!/^-?\d+(\.\d+)?$/.test(ts)) { K.fieldError(form, 'A Unix timestamp is a whole number, like 1700000000 (a decimal part is allowed for seconds).', 'ts'); return; }
      var digits = ts.replace(/^-/, '').split('.')[0].replace(/^0+(?=\d)/, '').length;
      unit = v.unit && UNITS[v.unit] ? v.unit : digits <= 11 ? 's' : digits <= 14 ? 'ms' : digits <= 17 ? 'us' : 'ns';
      ms = parseFloat(ts) * UNITS[unit][1];
      checks.push({ status: 'info', title: (v.unit === 'auto' || !v.unit ? 'Detected ' : 'Read as ') + UNITS[unit][0], detail: v.unit === 'auto' || !v.unit ? digits + ' digits. Choose the unit yourself if this is wrong.' : '' });
    }
    if (!isFinite(ms) || Math.abs(ms) > MAXMS) { K.fieldError(form, 'That is outside the range a date can represent (about 275,000 years either side of 1970).', useDt ? 'dt' : 'ts'); return; }
    K.fieldError(form, '');
    var d = new Date(ms), sec = Math.floor(ms / 1000);
    if (sec > INT32) checks.push({ status: 'warn', title: 'Past 19 January 2038: too big for a signed 32-bit integer', detail: 'Systems that store time in 32 bits (old devices, some file formats and database columns) can\u2019t hold this value.' });
    else if (sec < -INT32 - 1) checks.push({ status: 'warn', title: 'Before December 1901: too small for a signed 32-bit integer' });
    else if (sec < 0) checks.push({ status: 'info', title: 'Before 1970: a negative timestamp', detail: 'Valid, but some systems don\u2019t accept negative values.' });
    else checks.push({ status: 'ok', title: 'Fits in a signed 32-bit integer', detail: 'Safe for systems affected by the year 2038 problem.' });

    var body = K.kv([
      ['UTC (ISO 8601)', '<span class="mono">' + d.toISOString() + '</span>'],
      ['HTTP date (RFC 7231)', '<span class="mono">' + d.toUTCString() + '</span>'],
      ['Your time (' + K.esc(local) + ')', K.esc(fmt(d, local))],
      tz !== local ? [K.esc(tz), K.esc(fmt(d, tz))] : null,
      ['Relative', relative(ms)],
      ['Unix seconds', '<span class="mono">' + sec + '</span>'],
      ['Milliseconds', '<span class="mono">' + Math.round(ms) + '</span>']
    ]) + K.code(String(sec), { label: 'Unix timestamp in seconds' });
    K.report(out, {
      status: checks.some(function (c) { return c.status === 'warn'; }) ? 'warn' : 'ok', badge: 'Converted', focus: false,
      title: d.toISOString().replace('.000Z', 'Z'), summary: K.esc(fmt(d, tz)) + ', ' + relative(ms) + '.',
      checks: checks, body: body,
      explain: '<p>A Unix timestamp has no time zone: it is a count of seconds since 1970-01-01 00:00:00 UTC. Time zones only matter when it is shown as a calendar date, which is why the same timestamp reads differently in each zone above. Leap seconds are not counted.</p>',
      docs: DOCS
    });
  }, { live: true });
})();
