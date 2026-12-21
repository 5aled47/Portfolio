/* chmod calculator: numeric, symbolic and checkbox views of a Unix mode, kept in sync, with safety notes. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var numF = K.$('#f-mode'), symF = K.$('#f-sym'), boxes = K.$$('input[data-bit]', form), symErr = '';
  var DOCS = [
    { t: 'chmod(1) manual', u: 'https://man7.org/linux/man-pages/man1/chmod.1.html' },
    { t: 'WordPress: Changing file permissions', u: 'https://developer.wordpress.org/advanced-administration/server/file-permissions/' },
    { t: 'WordPress: Hardening WordPress', u: 'https://developer.wordpress.org/advanced-administration/security/hardening/' }
  ];
  var submitting = false;
  form.addEventListener('submit', function () { submitting = true; setTimeout(function () { submitting = false; }, 0); });

  function parseNum(s) { s = String(s).trim(); return /^(0?[0-7]{4}|[0-7]{3})$/.test(s) ? parseInt(s, 8) : null; }
  function parseSym(s) {
    s = String(s).trim();
    if (s.length === 10) s = /^[-dlcbps]/.test(s) ? s.slice(1) : '!';
    var m = /^([r-])([w-])([xsS-])([r-])([w-])([xsS-])([r-])([w-])([xtT-])$/.exec(s);
    if (!m) return null;
    var n = 0, c = m.slice(1);
    if (c[0] === 'r') n |= 256; if (c[1] === 'w') n |= 128; if (/[xs]/.test(c[2])) n |= 64; if (/[sS]/.test(c[2])) n |= 2048;
    if (c[3] === 'r') n |= 32; if (c[4] === 'w') n |= 16; if (/[xs]/.test(c[5])) n |= 8; if (/[sS]/.test(c[5])) n |= 1024;
    if (c[6] === 'r') n |= 4; if (c[7] === 'w') n |= 2; if (/[xt]/.test(c[8])) n |= 1; if (/[tT]/.test(c[8])) n |= 512;
    return n;
  }
  function toSym(n) {
    var t = function (r, w, x, sp, on, off) { return (n & r ? 'r' : '-') + (n & w ? 'w' : '-') + (n & sp ? (n & x ? on : off) : (n & x ? 'x' : '-')); };
    return t(256, 128, 64, 2048, 's', 'S') + t(32, 16, 8, 1024, 's', 'S') + t(4, 2, 1, 512, 't', 'T');
  }
  function toOct(n) { var s = n.toString(8); while (s.length < 3) s = '0' + s; return s; }
  function symbolicCmd(n) {
    var g = function (r, w, x) { return (n & r ? 'r' : '') + (n & w ? 'w' : '') + (n & x ? 'x' : ''); };
    var s = 'u=' + g(256, 128, 64) + ',g=' + g(32, 16, 8) + ',o=' + g(4, 2, 1);
    if (n & 2048) s += ',u+s'; if (n & 1024) s += ',g+s'; if (n & 512) s += ',+t';
    return s;
  }
  function setBoxes(n) { boxes.forEach(function (b) { b.checked = !!(n & +b.getAttribute('data-bit')); }); }
  function fromBoxes() { return boxes.reduce(function (a, b) { return a | (b.checked ? +b.getAttribute('data-bit') : 0); }, 0); }

  numF.addEventListener('input', function () { var n = parseNum(numF.value); symErr = ''; if (n !== null) { setBoxes(n); symF.value = toSym(n); } });
  symF.addEventListener('input', function () {
    var n = parseSym(symF.value);
    if (n === null) { symErr = 'Letters must be 9 characters like rwxr-xr-x (r, w, x or -; s/S and t/T for the special bits).'; return; }
    symErr = ''; setBoxes(n); numF.value = toOct(n);
  });
  boxes.forEach(function (b) { b.addEventListener('change', function () { var n = fromBoxes(); symErr = ''; numF.value = toOct(n); symF.value = toSym(n); }); });

  K.bindForm(form, function (v) {
    if (symErr) { K.fieldError(form, symErr, submitting ? symF : null); symF.setAttribute('aria-invalid', 'true'); return; }
    var n = parseNum(v.mode);
    if (n === null) { K.fieldError(form, 'Enter 3 or 4 octal digits (0 to 7), for example 755, 0644 or 2775.', submitting ? 'mode' : null); numF.setAttribute('aria-invalid', 'true'); return; }
    K.fieldError(form, '');
    setBoxes(n); if (document.activeElement !== symF) symF.value = toSym(n);
    var dir = v.kind === 'dir', oct = toOct(n), base = n & 511, sym = toSym(n), checks = [], st = 'ok';
    var add = function (s, t, d) { checks.push({ status: s, title: t, detail: d }); if (s === 'fail' || (s === 'warn' && st === 'ok')) st = s; };
    if (base === 511 || base === 438) add('fail', (base === 511 ? '777' : '666') + ': anyone on the server can change this ' + (dir ? 'folder' : 'file'), 'Every account and every process (including a compromised plugin on another site) can modify it. Fix the ownership with <code>chown</code> instead and use ' + (dir ? '755' : '644') + '.');
    else if (n & 2) add(dir && (n & 512) ? 'info' : 'fail', 'World-writable', dir && (n & 512) ? 'With the sticky bit, users can only delete their own files here (like /tmp). Unusual for website folders.' : 'Others can write here. Web files should never be writable by "others".');
    if (n & 16 && !(n & 2)) add('info', 'Group can write', 'Fine when the group is deliberately shared (for example a deploy user and the web server). Otherwise prefer ' + (dir ? '755' : '644') + '.');
    if (n & 2048) add(dir ? 'info' : 'warn', 'setuid is set', dir ? 'setuid has no effect on folders on Linux.' : 'The program runs with the file owner\u2019s privileges. Never use it on web files or scripts.');
    if (n & 1024) add('info', 'setgid is set', dir ? 'New files and folders created inside inherit this folder\u2019s group. Useful for folders shared by a team or a deploy user and the web server.' : 'On a program, it runs with the file\u2019s group. Not needed for web files.');
    if (n & 512 && !dir) add('info', 'Sticky bit on a file', 'Linux ignores it on files. It only matters on folders.');
    if (dir && !(n & 64)) add('warn', 'The owner cannot enter this folder', 'Folders need x (execute) to open them. Use 7 or 5 for the owner.');
    if (dir && ((n & 32 && !(n & 8)) || (n & 4 && !(n & 1)))) add('warn', 'Read without execute on a folder', 'r lets someone list names, but without x they cannot open any file inside. Usually r and x go together on folders (5 or 7).');
    if (!dir && !(n & 256)) add('warn', 'The owner cannot read this file', 'Even the owner (and PHP running as the owner) cannot open it.');
    if (!dir && n & 73) add('info', 'Execute is set on a file', 'Only programs and shell scripts need it. PHP, HTML, CSS and images are read, not executed, so 644 is enough for them.');
    if (((n >> 6) & 7) < ((n >> 3) & 7) || ((n >> 6) & 7) < (n & 7)) add('info', 'Others have more rights than the owner', 'Unusual, and often a typo.');
    var good = dir ? [493] : [420, 416, 384, 288, 256];
    if (!checks.length || (good.indexOf(n) > -1 && st === 'ok')) add('ok', good.indexOf(n) > -1 ? 'A standard, safe value for a ' + (dir ? 'folder' : 'file') : 'No problems found', dir ? (n === 493 ? 'The usual permission for website folders.' : '') : n === 420 ? 'The usual permission for website files.' : 'Good for files holding secrets, such as wp-config.php, if PHP can still read it (see below).');

    var who = [['Owner', 6], ['Group', 3], ['Others', 0]];
    var yes = function (b) { return b ? '<span aria-hidden="true">\u2713</span> yes' : '<span aria-hidden="true">\u2013</span> no'; };
    var rows = who.map(function (w) { var d = (n >> w[1]) & 7; return [w[0], yes(d & 4), yes(d & 2), yes(d & 1), String(d)]; });
    var title = oct.length > 3 && oct.charAt(0) === '0' ? oct.slice(1) : oct;
    K.report(out, {
      status: st, focus: false, title: K.esc(title) + ' = ' + K.esc(sym),
      summary: dir ? 'For a folder: ' + (n & 4 ? 'everyone can list it' : 'others cannot list it') + ', ' + (n & 2 ? 'others can add and delete files' : 'only the owner' + (n & 16 ? ' and group' : '') + ' can add or delete files') + '.' : 'For a file: ' + (n & 4 ? 'everyone can read it' : n & 32 ? 'the owner and group can read it' : 'only the owner can read it') + ', ' + (n & 2 ? 'anyone can change it' : n & 16 ? 'the owner and group can change it' : n & 128 ? 'only the owner can change it' : 'nobody can change it') + '.',
      checks: checks,
      body: K.table(['Who', 'Read', 'Write', 'Execute', 'Digit'], rows, { label: 'Permission breakdown' }) +
        '<h3>Commands</h3>' + K.code('chmod ' + title + ' ' + (dir ? 'folder-name' : 'file-name') + '\nchmod ' + symbolicCmd(n) + ' ' + (dir ? 'folder-name' : 'file-name'), { label: 'chmod commands' }) +
        '<h3>WordPress defaults, applied recursively</h3>' + K.code('find /var/www/site -type d -exec chmod 755 {} +\nfind /var/www/site -type f -exec chmod 644 {} +\nchmod 640 /var/www/site/wp-config.php', { label: 'WordPress permission commands' }) +
        '<p>Replace <code>/var/www/site</code> with the site\u2019s folder. Never use <code>chmod -R 755</code> on a whole site: it makes every file executable.</p>',
      explain: '<p>' + (dir ? 'On a folder, r lists the names inside, w creates, renames and deletes entries, and x allows entering the folder and opening what is inside.' : 'On a file, r reads it, w changes it, and x runs it as a program.') + ' Each digit is the sum of r=4, w=2 and x=1, for the owner, the group and everyone else.' + (n & 3584 ? ' The leading digit ' + ((n >> 9) & 7) + ' holds the special bits: setuid 4, setgid 2, sticky 1.' : '') + '</p>' +
        (dir && !(n & 3072) ? '<p>On folders, GNU chmod keeps an existing setuid or setgid bit when you give only 3 or 4 digits. Use <code>chmod 00' + toOct(base) + '</code> or <code>chmod g-s</code> to clear it.</p>' : '') +
        '<p>For <code>wp-config.php</code>, 640 suits a server where PHP runs as a different user in the file\u2019s group; 600 (or 400) suits PHP running as the file owner. WordPress\u2019s hardening guide suggests 440 or 400 to stop other users on the server reading it. If the site breaks after the change, PHP cannot read the file: step back to 640 or 644 and check the ownership.</p>',
      actions: st === 'ok' ? ['Check ownership as well as permissions: <code>ls -l</code> shows both. Files should belong to the site\u2019s own user, not root.'] :
        ['Use ' + (dir ? '755' : '644') + ' for normal website ' + (dir ? 'folders' : 'files') + ', and fix "permission denied" errors by correcting the owner (<code>chown -R siteuser:siteuser /var/www/site</code>) rather than opening permissions up.',
          'Check ownership with <code>ls -l</code>: files owned by root or another account are the usual cause of update and upload failures.'],
      docs: DOCS
    });
  }, { live: true, runOnLoad: true });
})();
