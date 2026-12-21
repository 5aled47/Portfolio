/* wp-config.php Generator: builds a wp-config.php with locally generated keys; keys and DB password never go in the URL. */
(function () {
  'use strict';
  var K = window.KT, form = K.$('#tool-form'), out = K.$('#out');
  /* WordPress secret-key alphabet, without ' and \ which would break a single-quoted PHP string */
  var SALT_ABC = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_[]{}<>~`+=,.;:/?|';
  var KEYS = ['AUTH_KEY', 'SECURE_AUTH_KEY', 'LOGGED_IN_KEY', 'NONCE_KEY', 'AUTH_SALT', 'SECURE_AUTH_SALT', 'LOGGED_IN_SALT', 'NONCE_SALT'];
  var DOCS = [
    { t: 'WordPress: Editing wp-config.php', u: 'https://developer.wordpress.org/advanced-administration/wordpress/wp-config/' },
    { t: 'WordPress: Debugging in WordPress', u: 'https://developer.wordpress.org/advanced-administration/debug/debug-wordpress/' },
    { t: 'WordPress: Hardening WordPress', u: 'https://developer.wordpress.org/advanced-administration/security/hardening/' },
    { t: 'WordPress: Administration over HTTPS', u: 'https://developer.wordpress.org/advanced-administration/security/https/' }
  ];
  var salts;
  function newSalts() { salts = KEYS.map(function () { return K.randomString(64, SALT_ABC); }); }
  function q(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }
  function def(name, val, pad) { return 'define( ' + q(name) + ',' + ' '.repeat(Math.max(1, (pad || 0) - name.length - 2)) + val + ' );'; }

  /* a link opened with ?... must not re-tick checkboxes the sender had cleared */
  if (location.search) K.$$('input[type="checkbox"]', form).forEach(function (c) { c.checked = false; });
  if (!K.params().prefix) K.$('#f-prefix').value = 'wp_' + K.randomString(4, 'abcdefghijklmnopqrstuvwxyz0123456789') + '_';
  newSalts();

  function build(v) {
    var L = [];
    L.push('<?php', '/**', ' * The base configuration for WordPress', ' *',
      ' * This file contains the following configurations:', ' *',
      ' * * Database settings', ' * * Secret keys', ' * * Database table prefix', ' * * ABSPATH', ' *',
      ' * @link https://developer.wordpress.org/advanced-administration/wordpress/wp-config/', ' *', ' * @package WordPress', ' */', '',
      '// ** Database settings - You can get this info from your web host ** //',
      '/** The name of the database for WordPress */', def('DB_NAME', q(v.dbname || 'database_name_here')), '',
      '/** Database username */', def('DB_USER', q(v.dbuser || 'username_here')), '',
      '/** Database password */', def('DB_PASSWORD', q(v.dbpass || 'password_here')), '',
      '/** Database hostname */', def('DB_HOST', q(v.dbhost || 'localhost')), '',
      '/** Database charset to use in creating database tables. */', def('DB_CHARSET', q(v.charset)), '',
      "/** The database collate type. Don't change this if in doubt. */", def('DB_COLLATE', "''"), '',
      '/**#@+', ' * Authentication unique keys and salts.', ' *',
      ' * Generated in the browser. Change these at any point in time to invalidate all existing cookies.',
      ' * This will force all users to have to log in again.', ' *',
      ' * @since 2.6.0', ' */');
    KEYS.forEach(function (k, i) { L.push(def(k, q(salts[i]), 18)); });
    L.push('', '/**#@-*/', '', '/**', ' * WordPress database table prefix.', ' *',
      ' * You can have multiple installations in one database if you give each',
      ' * a unique prefix. Only numbers, letters, and underscores please!', ' */',
      '$table_prefix = ' + q(v.prefix) + ';', '',
      '/**', ' * For developers: WordPress debugging mode.', ' *',
      ' * @link https://developer.wordpress.org/advanced-administration/debug/debug-wordpress/', ' */');
    if (v.debug === 'off') L.push(def('WP_DEBUG', 'false'));
    else if (v.debug === 'log') L.push(def('WP_DEBUG', 'true'), def('WP_DEBUG_LOG', 'true'), def('WP_DEBUG_DISPLAY', 'false'), "@ini_set( 'display_errors', 0 );");
    else L.push(def('WP_DEBUG', 'true'), def('WP_DEBUG_LOG', 'true'), def('WP_DEBUG_DISPLAY', 'true'));
    L.push('', '/* Add any custom values between this line and the "stop editing" line. */', '');
    var extra = [];
    if (v.env) extra.push(def('WP_ENVIRONMENT_TYPE', q(v.env)));
    if (v.home) extra.push(def('WP_HOME', q(v.home)));
    if (v.siteurl) extra.push(def('WP_SITEURL', q(v.siteurl)));
    if (v.proxy) extra.push('/* The proxy or CDN terminates HTTPS: trust its X-Forwarded-Proto header. */',
      "if ( isset( $_SERVER['HTTP_X_FORWARDED_PROTO'] ) && 'https' === $_SERVER['HTTP_X_FORWARDED_PROTO'] ) {",
      "\t$_SERVER['HTTPS'] = 'on';", '}');
    if (v.sslad) extra.push(def('FORCE_SSL_ADMIN', 'true'));
    if (v.noedit) extra.push(def('DISALLOW_FILE_EDIT', 'true'));
    if (v.rev) extra.push(def('WP_POST_REVISIONS', v.rev));
    if (v.mem) extra.push(def('WP_MEMORY_LIMIT', q(v.mem)));
    if (v.core) extra.push(def('WP_AUTO_UPDATE_CORE', v.core === 'minor' ? "'minor'" : v.core));
    if (v.noupd) extra.push(def('AUTOMATIC_UPDATER_DISABLED', 'true'));
    L.push.apply(L, extra.length ? extra : ['']);
    L.push('', '', '/* That\'s all, stop editing! Happy publishing. */', '',
      '/** Absolute path to the WordPress directory. */', "if ( ! defined( 'ABSPATH' ) ) {", "\tdefine( 'ABSPATH', __DIR__ . '/' );", '}', '',
      '/** Sets up WordPress vars and included files. */', "require_once ABSPATH . 'wp-settings.php';", '');
    return L.join('\n');
  }

  function urlCheck(s, name) {
    if (!s) return '';
    if (!/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(s)) return name + ' must be a full address starting with http:// or https://, with no query string.';
    return '';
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

  var bound = K.bindForm(form, function (v) {
    v.prefix = v.prefix.trim(); v.home = v.home.trim().replace(/\/+$/, ''); v.siteurl = v.siteurl.trim().replace(/\/+$/, '');
    v.dbname = v.dbname.trim(); v.dbuser = v.dbuser.trim(); v.dbhost = v.dbhost.trim();
    if (!v.prefix) return fe('Enter a table prefix, for example wp_.', 'prefix');
    if (!/^[A-Za-z0-9_]+$/.test(v.prefix)) return fe('The table prefix can only contain letters, numbers and underscores.', 'prefix');
    var e = urlCheck(v.home, 'WP_HOME'); if (e) return fe(e, 'home');
    e = urlCheck(v.siteurl, 'WP_SITEURL'); if (e) return fe(e, 'siteurl');
    if (/\s/.test(v.dbhost)) return fe('The database host cannot contain spaces.', 'dbhost');
    K.fieldError(form, '');

    var checks = [], actions = [], st = 'ok';
    var warn = function (t, d) { checks.push({ status: 'warn', title: t, detail: d }); st = 'warn'; };
    if (!v.dbname || !v.dbuser || !v.dbpass) warn('Database details missing', 'Placeholders such as <code>password_here</code> are used for the empty fields. Replace them before uploading, or WordPress shows "Error establishing a database connection".');
    else checks.push({ status: 'ok', title: 'Database settings filled in' });
    if (v.dbpass && v.dbpass.length < 12) warn('Short database password', 'Use at least 16 random characters. The database password is only typed into this file, so it does not need to be memorable.');
    checks.push({ status: 'ok', title: 'Eight fresh 64-character keys and salts', detail: 'Made with crypto.getRandomValues in your browser. Not stored, not in the link.' });
    if (v.prefix === 'wp_') checks.push({ status: 'info', title: 'Default table prefix wp_', detail: 'Fine for an existing site that uses it. A different prefix on a new site only stops the most naive automated SQL injection attempts; it is not real protection.' });
    if (!/_$/.test(v.prefix)) warn('Prefix does not end with an underscore', 'Tables would be named like <code>' + K.esc(v.prefix) + 'posts</code>. That works, but the usual style is to end the prefix with _.');
    if (v.debug === 'display') { warn('Errors are shown on screen', 'Visitors can see file paths and error details. Use this on a development copy only.'); actions.push('Switch debug mode to "Off" or "log to file only" before this file goes to a live site.'); }
    if (v.debug !== 'off') { checks.push({ status: 'info', title: 'Errors are logged to wp-content/debug.log', detail: 'That file is publicly readable on many servers. Turn debugging off when you have what you need.' }); actions.push('After debugging, set debug mode back to "Off" and delete <code>wp-content/debug.log</code>.'); }
    if (v.sslad && v.home && /^http:/i.test(v.home)) warn('FORCE_SSL_ADMIN with an http:// site address', 'The admin area will redirect to HTTPS. Make sure the site has a working certificate, and consider an https:// address.');
    if (v.proxy && !v.sslad && !/^https:/i.test(v.home)) checks.push({ status: 'info', title: 'Proxy HTTPS detection added', detail: 'Without it, WordPress behind a TLS-terminating proxy thinks every request is plain HTTP, which can cause redirect loops and mixed content.' });
    if (v.home && v.siteurl && v.home.replace(/^https?:/, '') !== v.siteurl.replace(/^https?:/, '').slice(0, v.home.replace(/^https?:/, '').length)) warn('WP_SITEURL is not under WP_HOME', 'WP_SITEURL is where the WordPress files are; it is usually the same as WP_HOME or a subfolder of it.');
    if (v.noupd) warn('All automatic updates are off', 'That includes security releases. Only do this if updates are handled another way (WP-CLI, a managed host, a deployment pipeline).');
    if (v.core === 'false') warn('Core updates are off', 'Minor releases usually carry security fixes. Make sure someone applies them.');
    actions.push('Save the file as <code>wp-config.php</code> in the WordPress root and set its permissions so other users on the server cannot read it (see the <a href="/tools/chmod-calculator/?mode=640">chmod calculator</a>).');
    if (v.prefix !== 'wp_') actions.push('For an existing site, check the prefix matches the existing tables (for example with <code>wp db tables</code>); otherwise WordPress starts the installer.');

    K.report(out, {
      status: st, focus: false,
      title: 'Your wp-config.php',
      summary: st === 'ok' ? 'Ready to upload. Copy it below.' : 'Ready, with a few points to check first.',
      checks: checks,
      body: '<h3>wp-config.php</h3>' + K.code(build(v), { label: 'wp-config.php' }),
      explain: '<p>The file follows the layout of WordPress\u2019s own <code>wp-config-sample.php</code>: database settings, keys and salts, the table prefix, debug settings, your custom constants, then the lines that set <code>ABSPATH</code> and load <code>wp-settings.php</code>. Custom constants must stay above the "stop editing" line, because WordPress reads them while loading.</p><p>WordPress.org also offers keys at <code>api.wordpress.org/secret-key/1.1/salt/</code>; the ones here are generated locally instead, so they never cross the network. Press <strong>New keys</strong> for another set.</p>',
      actions: actions, docs: DOCS,
      text: 'wp-config.php generated (keys and password not included in this summary).\nReport: ' + location.href
    });
  }, { live: true, runOnLoad: true });

  K.$('#wpc-newkeys').addEventListener('click', function () { newSalts(); bound.run(); });
  K.$('#wpc-genpass').addEventListener('click', function () { K.$('#f-dbpass').value = K.randomString(24); bound.run(); });
  K.$('#wpc-showpass').addEventListener('click', function () {
    var f = K.$('#f-dbpass'), show = f.type === 'password';
    f.type = show ? 'text' : 'password'; this.textContent = show ? 'Hide' : 'Show'; this.setAttribute('aria-pressed', String(show));
  });
})();
