/* WP-CLI Command Builder: assembles WP-CLI commands for common support tasks, with notes and cautions. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  var DOCS = { t: 'WP-CLI commands reference', u: 'https://developer.wordpress.org/cli/commands/' };
  var TITLES = {
    domain: 'Change the domain', https: 'Switch to https://', reset: 'Reset a password', admin: 'Create an administrator',
    'plugins-all': 'Deactivate all plugins', 'plugin-one': 'Deactivate one plugin', theme: 'Switch to a default theme',
    flush: 'Flush caches', cron: 'Check cron', verify: 'Verify file checksums', export: 'Export the database',
    import: 'Import a database', dbmaint: 'Check and optimise tables', update: 'Update WordPress'
  };
  if (location.search) K.$$('input[type="checkbox"]', form).forEach(function (c) { c.checked = false; });
  /* show only the fields the chosen task uses; hidden ones are disabled so they stay out of the link */
  function toggle() {
    var t = K.$('#f-task').value;
    K.$$('[data-show]', form).forEach(function (el) {
      var on = el.getAttribute('data-show').split(' ').indexOf(t) > -1;
      el.hidden = !on; K.$$('input,select', el).forEach(function (i) { i.disabled = !on; });
    });
  }
  K.fillForm(form, K.params()); toggle();
  K.$('#f-task').addEventListener('change', toggle);

  function sq(s) { s = String(s); return /^[A-Za-z0-9_@%+=:,.\/-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'"; }
  function cleanUrl(s) { return String(s || '').trim().replace(/\/+$/, ''); }
  var isUrl = function (s) { return /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(s); };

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
    var g = '';                                   /* global flags */
    if (v.path) { v.path = v.path.trim(); if (!/^(\/|~)/.test(v.path)) return fe('The WordPress path should be absolute, for example /var/www/example.com/public.', 'path'); g += ' --path=' + sq(v.path); }
    if (v.url) { v.url = cleanUrl(v.url); if (!isUrl(v.url)) return fe('The site URL should start with http:// or https://.', 'url'); g += ' --url=' + sq(v.url); }
    var skip = v.broken ? ' --skip-plugins --skip-themes' : '';
    if (v.root) g += ' --allow-root';
    var wp = function (c, noSkip) { return 'wp ' + c + (noSkip ? '' : skip) + g; };
    var steps = [], notes = [], cautions = [], t = v.task, f;

    if (t === 'domain' || t === 'https') {
      var o = cleanUrl(v.old), n;
      if (!o) return need('Enter the old URL' + (t === 'domain' ? ' and the new URL' : '') + ' to build the commands.', 'old');
      if (t === 'domain' && !cleanUrl(v['new'])) return need('Enter the new URL too.', 'new');
      if (!isUrl(o)) return fe('Enter the old URL with its scheme, for example https://old-domain.com.', 'old');
      if (t === 'https') { if (!/^http:/i.test(o)) return fe('For the https switch, enter the old address starting with http://.', 'old'); n = o.replace(/^http:/i, 'https:'); }
      else { n = cleanUrl(v['new']); if (!isUrl(n)) return fe('Enter the new URL with its scheme, for example https://new-domain.com.', 'new'); if (n.toLowerCase() === o.toLowerCase()) return fe('The old and new URLs are the same.', 'new'); }
      f = ' --skip-columns=guid --precise --report-changed-only' + (v.allprefix ? ' --all-tables-with-prefix' : '') + (v.network ? ' --network' : '');
      steps.push(['Back up the database', wp('db export before-search-replace.sql')]);
      steps.push(['Dry run: see what would change, without changing it', wp('search-replace ' + sq(o) + ' ' + sq(n) + f + ' --dry-run')]);
      steps.push(['Run it for real', wp('search-replace ' + sq(o) + ' ' + sq(n) + f)]);
      if (t === 'domain') {
        var alt = /^https:/i.test(o) ? o.replace(/^https:/i, 'http:') : null;
        if (alt) steps.push(['Older content may still use http:// for the old domain; dry-run that too', wp('search-replace ' + sq(alt) + ' ' + sq(n) + f + ' --dry-run')]);
      }
      steps.push(['Check the result and clear caches', wp('option get home', true) + '\n' + wp('option get siteurl', true) + '\n' + wp('cache flush', true)]);
      notes.push('<code>--skip-columns=guid</code> leaves post GUIDs alone: they are permanent IDs that feed readers use, not links, and WordPress says not to change them.');
      notes.push('<code>--precise</code> forces the slower PHP replacement for every row, which is more thorough. <code>--report-changed-only</code> keeps the table list short.');
      notes.push('Serialized data (widgets, theme and plugin settings) is handled safely, which a plain SQL UPDATE would break.');
      if (!v.allprefix) notes.push('By default only the tables WordPress registers are searched. Plugins with their own tables (forms, SEO, page builders) may store URLs too: tick "every table with the prefix" to include them.');
      if (v.network) notes.push('<code>--network</code> searches the tables of every site in the network. Changing a multisite\u2019s main domain also needs <code>DOMAIN_CURRENT_SITE</code> in wp-config.php and the <code>wp_site</code> and <code>wp_blogs</code> tables updated.');
      cautions.push('Include the scheme (https://) in both URLs. Replacing a bare domain also rewrites email addresses and any text that happens to contain it.');
      if (t === 'https') cautions.push('Install a working certificate first. Switching URLs to https:// without one makes the site and the admin area unreachable.');
      cautions.push('Page caches and a CDN may keep serving old pages; purge them after the change.');
    } else if (t === 'reset' || t === 'admin') {
      var u = (v.user || '').trim();
      if (!u) return need(t === 'admin' ? 'Enter a username for the new administrator.' : 'Enter the username, email address or ID of the user.', 'user');
      if (t === 'reset') {
        steps.push(['Find the user if you are not sure of the login', wp('user list --role=administrator --fields=ID,user_login,user_email')]);
        steps.push(['Send the user a password reset email (recommended)', wp('user reset-password ' + sq(u))]);
        steps.push(['Or set a new password directly (a random one is filled in)', wp('user update ' + sq(u) + ' --user_pass=' + sq(K.randomString(20)) + ' --skip-email')]);
        notes.push('<code>wp user reset-password</code> changes the password and emails the user a link, so no password passes through your terminal. Recent WP-CLI versions also accept <code>--skip-email --show-password</code> to print the new password instead.');
        cautions.push('A password typed on the command line is saved in the shell history (<code>~/.bash_history</code>). Clear that line afterwards, or ask the user to change the password once they are in.');
        cautions.push('If the email never arrives, the site\u2019s mail sending is the problem, not the reset: use the direct method, then look at mail delivery.');
      } else {
        if (!/^[A-Za-z0-9 _.@-]+$/.test(u)) return fe('Usernames can contain letters, numbers, spaces and _ . @ - only.', 'user');
        var em = (v.email || '').trim();
        if (!em) return need('Enter an email address for the new user.', 'email');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return fe('Enter a valid email address for the new user.', 'email');
        steps.push(['Create the user (WP-CLI generates and prints a strong password)', wp('user create ' + sq(u) + ' ' + sq(em) + ' --role=administrator')]);
        steps.push(['Confirm it exists', wp('user list --role=administrator --fields=ID,user_login,user_email')]);
        notes.push('Without <code>--user_pass</code>, WP-CLI generates a random password and prints it once. Copy it straight into a password manager.');
        cautions.push('A new administrator account is the first thing to look for after a hack. Delete temporary accounts when the job is done: <code>wp user delete ' + K.esc(sq(u)) + ' --reassign=1</code> (replace 1 with the ID that should own the posts).');
      }
    } else if (t === 'plugins-all') {
      steps.push(['Save the list of active plugins so you can restore it', wp('plugin list --status=active --field=name') + ' > active-plugins.txt']);
      steps.push(['Deactivate every plugin', wp('plugin deactivate --all')]);
      steps.push(['Later: reactivate them all, or one at a time to find the culprit', wp('plugin activate $(cat active-plugins.txt)') + '\n' + wp('plugin activate plugin-slug')]);
      notes.push('Deactivating does not delete anything; settings stay in the database.');
      cautions.push('Must-use plugins (wp-content/mu-plugins) and drop-ins such as object-cache.php are not plugins in this sense and stay active.');
      if (!v.broken) cautions.push('If WP-CLI itself fails with the same fatal error as the site, tick "Site has a fatal error".');
    } else if (t === 'plugin-one') {
      var p = (v.plugin || '').trim();
      if (!p) return need('Enter the plugin\u2019s slug, for example <code>woocommerce</code>.', 'plugin');
      if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(p)) return fe('Enter the plugin\u2019s slug, the name of its folder in wp-content/plugins (for example woocommerce).', 'plugin');
      steps.push(['Check the slug and status', wp('plugin list --fields=name,status,version')]);
      steps.push(['Deactivate it', wp('plugin deactivate ' + sq(p))]);
      notes.push('The slug is the folder name in <code>wp-content/plugins</code>, which is not always the plugin\u2019s display name.');
      cautions.push('If WP-CLI cannot even load because of this plugin, rename its folder (for example to ' + K.esc(p) + '.off) as a last resort; WordPress then treats it as missing and deactivates it.');
    } else if (t === 'theme') {
      steps.push(['See which themes are installed', wp('theme list')]);
      steps.push(['Activate the default theme (installs it if it is missing)', wp('theme install ' + v.theme + ' --activate')]);
      notes.push('If the theme is already installed, <code>wp theme activate ' + v.theme + '</code> is enough. The old theme and its settings stay; switch back with <code>wp theme activate</code>.');
      cautions.push('Widgets and menus are tied to the theme. A classic theme\u2019s widgets may need reassigning after switching back.');
    } else if (t === 'flush') {
      steps.push(['Flush the object cache', wp('cache flush')]);
      steps.push(['Regenerate the permalink rewrite rules', wp('rewrite flush')]);
      steps.push(['Delete all transients', wp('transient delete --all')]);
      notes.push('<code>wp cache flush</code> empties the object cache (Redis or Memcached if a persistent object cache is installed). Page-cache plugins and the CDN keep their own caches and need purging separately.');
      notes.push('<code>wp rewrite flush</code> fixes posts returning 404 after a migration, the same as re-saving Settings, Permalinks.');
      cautions.push('If several sites share one Redis or Memcached instance without separate prefixes or databases, a cache flush can empty the other sites\u2019 caches too.');
    } else if (t === 'cron') {
      steps.push(['List scheduled events and when they are due', wp('cron event list')]);
      steps.push(['Run every event that is due now', wp('cron event run --due-now')]);
      steps.push(['Test whether WP-Cron can spawn itself', wp('cron test')]);
      notes.push('WP-Cron only runs when someone visits the site. On quiet sites, or with <code>DISABLE_WP_CRON</code> set, schedule <code>wp cron event run --due-now</code> in the system crontab: the <a href="/tools/cron-generator/">Cron Expression Generator</a> builds the line.');
      cautions.push('Events with a "next run" far in the past mean cron is not running at all.');
    } else if (t === 'verify') {
      steps.push(['Compare WordPress core files with the official release', wp('core verify-checksums')]);
      steps.push(['Compare plugin files with the WordPress.org versions', wp('plugin verify-checksums --all')]);
      notes.push('Any modified or added core file is reported. Core should never be edited, so a mismatch usually means a hack or a broken update.');
      cautions.push('Plugins not hosted on WordPress.org (premium plugins) cannot be checked and are reported as such; that alone is not a problem.');
      cautions.push('To replace core files with clean copies of the same version: <code>wp core download --force --skip-content --version=$(wp core version)</code>. It leaves wp-content and wp-config.php alone. Back up first.');
    } else if (t === 'export' || t === 'import') {
      f = (v.file || '').trim() || 'backup.sql';
      if (!/^[A-Za-z0-9_.\/~-]+$/.test(f)) return fe('Use a file name with letters, numbers, dots, dashes, underscores or slashes.', 'file');
      if (t === 'export') {
        steps.push(['Export the whole database to a file', wp('db export ' + sq(f))]);
        steps.push(['Optionally compress it', 'gzip ' + sq(f)]);
        notes.push('WP-CLI runs <code>mysqldump</code> with the credentials from wp-config.php.');
        cautions.push('Do not leave the file inside the web root, where it could be downloaded: it contains password hashes and customer data. Move it out, or delete it when done.');
      } else {
        steps.push(['Back up the current database first', wp('db export before-import.sql')]);
        steps.push(['Import the file', wp('db import ' + sq(f))]);
        steps.push(['If it came from another domain, then run a search-replace and flush caches', wp('cache flush', true)]);
        cautions.push('Importing replaces tables with the same names: the current content is overwritten.');
        cautions.push('The table prefix in the file must match <code>$table_prefix</code> in wp-config.php, or WordPress shows the installer.');
      }
    } else if (t === 'dbmaint') {
      steps.push(['Check all tables for errors', wp('db check')]);
      steps.push(['Optimise tables (reclaims space after large deletes)', wp('db optimize')]);
      steps.push(['Repair tables, only if the check reported errors', wp('db repair')]);
      notes.push('These run <code>mysqlcheck</code> with the credentials in wp-config.php. Repair mainly helps MyISAM tables; InnoDB tables rarely need it.');
      cautions.push('Optimising large tables locks or rebuilds them and can take a while; run it at a quiet time, after a backup.');
    } else if (t === 'update') {
      steps.push(['Back up the database', wp('db export before-update.sql')]);
      steps.push(['See which plugins would be updated', wp('plugin update --all --dry-run')]);
      steps.push(['Update core and the database schema', wp('core update') + '\n' + wp('core update-db')]);
      steps.push(['Update plugins and themes', wp('plugin update --all') + '\n' + wp('theme update --all')]);
      cautions.push('Back up files as well as the database: an update replaces the plugin\u2019s files and can\u2019t be undone from WP-CLI.');
      cautions.push('Premium plugins update through their own licence system and may not update this way.');
    }
    K.fieldError(form, '');
    if (v.root) cautions.push('<code>--allow-root</code>: files created by these commands will belong to root. Prefer <code>sudo -u <em>site-user</em> wp \u2026</code> where possible.');
    if (v.broken) notes.push('<code>--skip-plugins --skip-themes</code> loads WordPress without plugins and the theme, so a fatal error in them does not stop the command.');

    var body = steps.map(function (s, i) { return '<h3>' + (i + 1) + '. ' + K.esc(s[0]) + '</h3>' + K.code(s[1], { label: s[0] }); }).join('');
    K.report(out, {
      status: 'info', badge: 'Commands', focus: false,
      title: TITLES[t], summary: 'Run these over SSH, in order' + (v.path ? '' : ', from the WordPress folder') + '.',
      body: body + (cautions.length ? '<h3>Before you run them</h3><ul>' + cautions.map(function (c) { return '<li>' + c + '</li>'; }).join('') + '</ul>' : ''),
      explain: notes.map(function (x) { return '<p>' + x + '</p>'; }).join(''),
      actions: [], docs: [DOCS, { t: 'WP-CLI handbook', u: 'https://make.wordpress.org/cli/handbook/' }].concat(t === 'domain' || t === 'https' ? [{ t: 'WP-CLI: wp search-replace', u: 'https://developer.wordpress.org/cli/commands/search-replace/' }] : []),
      text: TITLES[t] + '\n\n' + steps.map(function (s, i) { return (i + 1) + '. ' + s[0] + '\n' + s[1]; }).join('\n\n') + '\n\nReport: ' + location.href
    });
  }, { live: true, runOnLoad: true });
})();
