/* PHP-FPM Calculator: pm.max_children and related pool settings from available memory and average process size. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = [
    { t: 'PHP manual: FPM configuration', u: 'https://www.php.net/manual/en/install.fpm.configuration.php' },
    { t: 'nginx: ngx_http_fastcgi_module', u: 'https://nginx.org/en/docs/http/ngx_http_fastcgi_module.html' }
  ];
  var submitting = false;
  form.addEventListener('submit', function () { submitting = true; setTimeout(function () { submitting = false; }, 0); });
  function fe(msg, name) {
    K.fieldError(form, msg, submitting ? name : null);
    var f = name && !submitting && form.querySelector('[name="' + name + '"]'); if (f) f.setAttribute('aria-invalid', 'true');
    out.innerHTML = ''; return false;
  }
  var num = function (s) { s = String(s).trim().replace(',', '.'); return s === '' || isNaN(+s) ? NaN : +s; };

  K.bindForm(form, function (v) {
    var ram = num(v.ram), res = num(v.res), avg = num(v.avg), pools = num(v.pools);
    if (!(ram > 0)) return fe('Enter the server\u2019s total memory in GB, for example 4.', 'ram');
    if (!(res >= 0)) return fe('Enter the memory to keep for everything else, in GB (0 or more).', 'res');
    if (res >= ram) return fe('The memory kept for everything else must be less than the total.', 'res');
    if (!(avg >= 5)) return fe('Enter the average PHP process size in MB (at least 5).', 'avg');
    if (!(pools >= 1) || pools % 1) return fe('Enter the number of pools as a whole number, 1 or more.', 'pools');
    K.fieldError(form, '');
    var availMB = (ram - res) * 1024, perPool = availMB / pools, max = Math.floor(perPool / avg);
    var checks = [], st = 'ok', lines = ['pm = ' + v.pm, 'pm.max_children = ' + Math.max(max, 1)];
    var warn = function (s, t, d) { checks.push({ status: s, title: t, detail: d }); if (s === 'fail' || (s === 'warn' && st === 'ok')) st = s; };
    var minS, maxS, start;
    if (v.pm === 'dynamic') {
      /* heuristics: spare servers around 20% and 40% of the limit; start = PHP's own default, (min + max) / 2 */
      minS = Math.max(1, Math.floor(max * 0.2)); maxS = Math.min(Math.max(minS + 1, Math.floor(max * 0.4)), Math.max(max, 1)); if (maxS < minS) maxS = minS;
      start = Math.floor((minS + maxS) / 2); if (start < minS) start = minS;
      lines.push('pm.start_servers = ' + start, 'pm.min_spare_servers = ' + minS, 'pm.max_spare_servers = ' + maxS);
    }
    if (v.pm === 'ondemand') lines.push('pm.process_idle_timeout = 10s');
    lines.push('pm.max_requests = 500');
    lines.push('', '; optional: log scripts that take longer than 5 seconds', ';request_slowlog_timeout = 5s', ';slowlog = /var/log/php-fpm/$pool-slow.log');
    var conf = '; in the pool file, e.g. /etc/php/8.3/fpm/pool.d/www.conf (Debian/Ubuntu)\n; or /etc/php-fpm.d/www.conf (RHEL-style); the path depends on the PHP version\n[www]\n' + lines.join('\n');

    if (max < 1) warn('fail', 'Not enough memory for even one PHP process per pool', 'There is ' + Math.round(perPool) + ' MB per pool and each process needs about ' + avg + ' MB. Add memory, reserve less, or put fewer pools on this server.');
    else if (max < 2) warn('warn', 'Only one PHP process per pool', 'One slow request blocks every other visitor of that site. Aim for at least 2 to 4.');
    else if (max < 5) warn('warn', 'Only ' + max + ' PHP processes per pool', 'Enough for a quiet site; a traffic spike will queue requests. More memory, or a page cache in front of PHP, gives headroom.');
    else checks.push({ status: 'ok', title: 'pm.max_children = ' + max + (pools > 1 ? ' per pool' : ''), detail: Math.round(perPool) + ' MB available' + (pools > 1 ? ' per pool' : '') + ' \u00f7 ' + avg + ' MB per process.' });
    if (max > 200) warn('warn', 'A very high limit (' + max + ')', 'Memory allows it, but CPU may not: PHP work is usually CPU-bound, and far more workers than CPU cores mostly adds contention. Double-check the average process size too; a low figure measured on an idle server is common.');
    if (avg < 25) warn('info', 'A small average process size', avg + ' MB is low for a CMS like WordPress. Make sure it was measured under real traffic.');
    if (res / ram < 0.15 && ram >= 2) warn('warn', 'Little memory kept for the rest of the server', 'If MySQL or MariaDB runs here, it usually needs a good share of memory (its InnoDB buffer pool). When memory runs out, the kernel\u2019s OOM killer stops a process, often the database.');
    if (pools > 1) checks.push({ status: 'info', title: 'Split evenly across ' + pools + ' pools', detail: 'If all pools could be busy at once, the even split is the safe choice. With ondemand, quiet pools use almost nothing, so busy ones could have more, at the risk of running out of memory if all peak together.' });
    if (v.pm === 'dynamic') checks.push({ status: 'info', title: 'Spare-server values are rules of thumb', detail: 'min_spare about 20% and max_spare about 40% of max_children, with start_servers halfway between (PHP\u2019s own default formula). Adjust after watching real traffic.' });

    K.report(out, {
      status: st, focus: false,
      title: max >= 1 ? 'pm.max_children = ' + max + (pools > 1 ? ' per pool' : '') : 'Not enough memory for PHP',
      summary: K.esc((ram - res).toFixed(2).replace(/\.?0+$/, '')) + ' GB for PHP' + (pools > 1 ? ', ' + Math.round(perPool) + ' MB per pool' : '') + ', about ' + avg + ' MB per process.',
      checks: checks,
      body: '<h3>Pool settings</h3>' + K.code(conf, { label: 'PHP-FPM pool settings' }) +
        '<h3>Measure the real process size</h3>' + K.code("ps --no-headers -o rss -C php-fpm8.3 | awk '{ sum += $1; n++ } END { if (n) printf \"%d processes, average %.0f MB\\n\", n, sum / n / 1024 }'", { label: 'Command to measure PHP-FPM memory' }) +
        '<p>Replace <code>php-fpm8.3</code> with the process name on your server (<code>ps aux | grep php-fpm</code> shows it).</p>',
      explain: '<p><code>pm.max_children</code> is the most PHP requests a pool handles at the same time: available memory divided by the size of one process, rounded down. Each extra request waits in a queue until a worker is free.</p>' +
        '<p><code>pm.max_requests = 500</code> restarts each worker after 500 requests, which keeps slow memory leaks in plugins or extensions from building up; the exact number is not critical.' + (v.pm === 'ondemand' ? ' <code>pm.process_idle_timeout</code> is how long an idle worker lives before ondemand stops it (10s is PHP\u2019s default).' : '') + (v.pm === 'static' ? ' With static, all ' + max + ' workers run all the time, so their memory is always in use.' : '') + '</p>',
      actions: [
        'Measure the average process size on the server under normal traffic and recalculate with that figure.',
        'Edit the pool file, then test and reload: <code>php-fpm8.3 -t</code> (or <code>php-fpm -t</code>) and <code>systemctl reload php8.3-fpm</code>; service names vary by distribution.',
        'Watch memory for a day with <code>free -m</code> and the PHP-FPM log. If you see "server reached pm.max_children setting" while memory is still free, raise the limit a little; if swap is being used, lower it.'
      ],
      docs: DOCS
    });
  }, { live: true, runOnLoad: true });
})();
