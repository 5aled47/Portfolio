/* IMAP Migration Command Builder: builds an imapsync command (native or Docker) that reads passwords from local files. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out'), esc = K.esc;
  /* documented IMAP settings; flag = imapsync's own preset option for that service */
  var PRESETS = {
    gmail: { host: 'imap.gmail.com', port: 993, enc: 'ssl', flag: 'gmail', name: 'Gmail' },
    office: { host: 'outlook.office365.com', port: 993, enc: 'ssl', flag: 'office', name: 'Microsoft 365' },
    yahoo: { host: 'imap.mail.yahoo.com', port: 993, enc: 'ssl', name: 'Yahoo Mail' },
    icloud: { host: 'imap.mail.me.com', port: 993, enc: 'ssl', name: 'iCloud Mail' },
    fastmail: { host: 'imap.fastmail.com', port: 993, enc: 'ssl', name: 'Fastmail' },
    zoho: { host: 'imap.zoho.com', port: 993, enc: 'ssl', name: 'Zoho Mail' }
  };
  var DOCS = [
    { t: 'imapsync: official site and documentation', u: 'https://imapsync.lamiral.info/' },
    { t: 'imapsync README: every option', u: 'https://imapsync.lamiral.info/README' },
    { t: 'imapsync FAQ: Office 365 (OAuth2)', u: 'https://imapsync.lamiral.info/FAQ.d/FAQ.Office365.txt' },
    { t: 'imapsync FAQ: Gmail', u: 'https://imapsync.lamiral.info/FAQ.d/FAQ.Gmail.txt' },
    { t: 'imapsync FAQ: Docker', u: 'https://imapsync.lamiral.info/FAQ.d/FAQ.Docker.txt' },
    { t: 'Google Account Help: Sign in with app passwords', u: 'https://support.google.com/accounts/answer/185833' }
  ];

  /* choosing a provider fills in its server settings */
  K.$$('.ims-preset', form).forEach(function (sel) {
    sel.addEventListener('change', function () {
      var p = PRESETS[sel.value], n = sel.getAttribute('data-side');
      if (!p) return;
      form.elements['host' + n].value = p.host; form.elements['port' + n].value = p.port; form.elements['enc' + n].value = p.enc;
    });
  });

  /* POSIX shell quoting */
  var q = function (s) { s = String(s); return /^[A-Za-z0-9_@%+=:,.\/-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'"; };
  var reEsc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };

  function side(v, n) {
    var hn = K.normalizeHost(v['host' + n], { allowIP: true });
    if (hn.error) return { error: (n === '1' ? 'Source' : 'Destination') + ' server: ' + hn.error, field: 'host' + n };
    var user = String(v['user' + n] || '').trim();
    if (!user) return { error: 'Enter the ' + (n === '1' ? 'source' : 'destination') + ' username (usually the full email address).', field: 'user' + n };
    if (/\s/.test(user)) return { error: 'Usernames can\u2019t contain spaces.', field: 'user' + n };
    var port = String(v['port' + n] || '').trim();
    if (port && !(/^\d+$/.test(port) && +port >= 1 && +port <= 65535)) return { error: 'The port must be a number from 1 to 65535.', field: 'port' + n };
    var enc = /^(ssl|tls|none)$/.test(v['enc' + n]) ? v['enc' + n] : 'ssl', def = enc === 'ssl' ? 993 : 143, pre = PRESETS[v['pre' + n]];
    var usePreset = pre && pre.flag && hn.host === pre.host && (!port || +port === pre.port) && enc === pre.enc;
    var args = [];
    if (usePreset) args.push('--' + pre.flag + n);
    else {
      args.push('--host' + n, q(hn.host));
      if (port && +port !== def) args.push('--port' + n, port);
      if (enc === 'ssl') args.push('--ssl' + n); else if (enc === 'tls') args.push('--tls' + n); else args.push('--nossl' + n, '--notls' + n);
    }
    args.push('--user' + n, q(user));
    return { host: hn.host, user: user, enc: enc, args: args, preset: pre, flagged: usePreset, port: port || def };
  }

  /* live updates stay quiet about missing fields until the form has been submitted once */
  var tried = !!location.search, sub = false;
  form.addEventListener('submit', function () { tried = sub = true; });
  /* only a submit moves focus to the faulty field; live updates just show the message */
  function fail(msg, field, focus) { if (tried) K.fieldError(form, msg, focus ? field : null); else out.innerHTML = ''; }

  K.bindForm(form, function (v) {
    var focus = sub; sub = false;
    var a = side(v, '1'); if (a.error) { fail(a.error, a.field, focus); return; }
    var b = side(v, '2'); if (b.error) { fail(b.error, b.field, focus); return; }
    var ex = String(v.exclude || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    K.fieldError(form, '');
    var dry = v.mode !== 'real' && v.mode !== 'login', docker = v.run === 'docker', checks = [], actions = [], status = 'info';
    if (a.host === b.host && a.user.toLowerCase() === b.user.toLowerCase()) { fail('The source and destination are the same mailbox.', 'user2', focus); return; }

    var lines = [];
    lines.push((docker ? 'docker run --rm --env-file ./imapsync.env gilleslamiral/imapsync imapsync' : 'imapsync'));
    lines.push(a.args.join(' ') + (docker ? '' : ' --passfile1 secret1.txt'));
    lines.push(b.args.join(' ') + (docker ? '' : ' --passfile2 secret2.txt'));
    var opts = [];
    if (v.mode === 'login') opts.push('--justlogin');
    if (v.justfolders) opts.push('--justfolders');
    if (v.map !== 'off') opts.push('--automap');
    if (v.sid) opts.push('--syncinternaldates');
    if (v.delete2) opts.push('--delete2');
    ex.forEach(function (f) { opts.push('--exclude ' + q('^' + reEsc(f) + '$')); });
    if (dry) opts.push('--dry');
    if (opts.length) lines.push(opts.join(' '));
    var cmd = lines.join(' \\\n  ');

    var setup = docker
      ? '# Create the password file (input is hidden). Run this in the folder where you will run docker.\numask 077\nread -rsp \'Source password: \' P; printf \'IMAPSYNC_PASSWORD1=%s\\n\' "$P" > imapsync.env; unset P; echo\nread -rsp \'Destination password: \' P; printf \'IMAPSYNC_PASSWORD2=%s\\n\' "$P" >> imapsync.env; unset P; echo'
      : '# Create the password files (input is hidden). Run this in the folder where you will run imapsync.\numask 077\nread -rsp \'Source password: \' P; printf \'%s\\n\' "$P" > secret1.txt; unset P; echo\nread -rsp \'Destination password: \' P; printf \'%s\\n\' "$P" > secret2.txt; unset P; echo';
    var cleanup = docker ? 'rm -f imapsync.env' : 'rm -f secret1.txt secret2.txt';

    /* checks */
    if (v.mode === 'login') checks.push({ status: 'info', title: 'Login test only', detail: '<code>--justlogin</code> logs in to both servers and stops.' });
    if (dry) checks.push({ status: 'ok', title: 'Dry run', detail: 'Nothing is copied or changed; imapsync lists what it would do.' });
    else if (v.mode === 'real') { status = 'warn'; checks.push({ status: 'warn', title: 'This command copies mail for real', detail: 'Run a dry run first and read its output.' }); }
    if (v.delete2) { status = 'warn'; checks.push({ status: 'warn', title: '<code>--delete2</code> deletes mail on the destination', detail: 'Any message in the destination that isn\u2019t in the source is removed, including mail that arrived there directly after you switched MX. Only use it if the destination must be an exact copy.' }); }
    if (v.justfolders) checks.push({ status: 'info', title: 'Folders only', detail: 'Creates the folder structure without copying messages.' });
    [a, b].forEach(function (s, i) {
      var who = i ? 'Destination' : 'Source';
      if (s.enc === 'none') { status = 'warn'; checks.push({ status: 'warn', title: who + ': no encryption', detail: 'The password and mail would cross the network in clear text. Use SSL/TLS unless the server is on your own network.' }); }
      if (s.flagged) checks.push({ status: 'info', title: who + ': using imapsync\u2019s <code>--' + s.preset.flag + (i + 1) + '</code> preset', detail: 'It sets the ' + esc(s.preset.name) + ' server and the throttling and folder options the imapsync author recommends for it.' });
      if (s.preset && s.preset.flag === 'gmail') actions.push(who + ' is Gmail: turn on IMAP in Gmail settings and use an <a href="https://support.google.com/accounts/answer/185833" target="_blank" rel="noopener">app password</a> (needs 2-Step Verification). Google limits how much IMAP traffic an account may use per day, so big mailboxes take more than one run.');
      if (s.preset && s.preset.flag === 'office') actions.push(who + ' is Microsoft 365: work and school accounts generally need an OAuth2 access token instead of a password. Follow the <a href="https://imapsync.lamiral.info/FAQ.d/FAQ.Office365.txt" target="_blank" rel="noopener">imapsync Office 365 FAQ</a> and use <code>--oauthaccesstoken' + (i + 1) + '</code> with the token file in place of the password file.');
      if (s.preset && !s.preset.flag && s.preset !== PRESETS.zoho) actions.push(who + ' is ' + esc(s.preset.name) + ': these services normally require an app-specific password for IMAP. Create one in the account\u2019s security settings.');
      if (s.preset === PRESETS.zoho) actions.push(who + ' is Zoho Mail: accounts in other regions use a regional server (for example imap.zoho.eu); check the IMAP settings in your Zoho account.');
    });

    actions.unshift(docker ? 'Install Docker, then create the password file with the first snippet. imapsync reads it through <code>--env-file</code>, so no password appears in the command.'
      : 'Install imapsync (see the <a href="https://imapsync.lamiral.info/" target="_blank" rel="noopener">official site</a> for your system), then create the two password files with the first snippet.');
    actions.push('Run the command' + (dry ? ', read the output, then choose "Copy for real" and run the new command.' : v.mode === 'login' ? '. When both logins work, choose "Dry run".' : '.') + ' You can repeat it later to pick up new mail: messages already copied are skipped.');
    actions.push('When you are done, delete the password ' + (docker ? 'file' : 'files') + ': <code>' + cleanup + '</code>.');

    K.report(out, {
      status: status, focus: false,
      title: (v.mode === 'login' ? 'Login test: ' : dry ? 'Dry run: ' : 'Migration: ') + esc(a.user) + ' \u2192 ' + esc(b.user),
      summary: 'From ' + esc(a.host) + ' to ' + esc(b.host) + (docker ? ', with Docker.' : '.') + ' Run this on your own computer or server; this page can\u2019t connect to mail servers.',
      checks: checks,
      body: '<h3>1. Store the passwords locally</h3>' + K.code(setup, { label: 'Password file commands' })
        + '<p>Run these lines in bash on Linux or macOS (on a Mac, whose default shell is zsh, type <code>bash</code> first). The passwords never appear on screen or in the shell history, and stay on that computer.</p>'
        + '<h3>2. The command</h3>' + K.code(cmd, { label: 'imapsync command' })
        + '<h3>3. Clean up</h3>' + K.code(cleanup, { label: 'Clean-up command' }),
      explain: '<p>imapsync logs in to both servers, walks every folder on the source and copies each message that isn\u2019t already on the destination, keeping flags such as read and starred. It identifies messages by their headers, which is why a second run only copies what is new. '
        + (docker ? 'With Docker, imapsync reads the passwords from the <code>IMAPSYNC_PASSWORD1</code> and <code>IMAPSYNC_PASSWORD2</code> variables in the env file, and its log stays inside the container unless you mount a folder for it.' : 'It writes a log of each run to a <code>LOG_imapsync</code> folder in the current directory.') + '</p>',
      actions: actions, docs: DOCS
    });
  }, { live: true });
})();
