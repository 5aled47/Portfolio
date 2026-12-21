/* Guide: WordPress white screen / "There has been a critical error". Data for KTGuide (assets/tools/guide.js). */
(function () {
  var DEBUG = '<pre>define( \'WP_DEBUG\', true );\ndefine( \'WP_DEBUG_LOG\', true );\ndefine( \'WP_DEBUG_DISPLAY\', false );</pre>';
  var DOCS_DEBUG = { t: 'WordPress: Debugging in WordPress', u: 'https://developer.wordpress.org/advanced-administration/debug/debug-wordpress/' };
  var DOCS_CLI = { t: 'WP-CLI: wp plugin deactivate', u: 'https://developer.wordpress.org/cli/commands/plugin/deactivate/' };
  var OFF = 'Remember to set <code>WP_DEBUG</code> back to <code>false</code> once the site works; the log can grow and may expose paths.';
  KTGuide.start({
    start: 'see',
    nodes: {
      see: {
        q: 'What do you see?',
        help: '<p>Check both the front of the site and <code>/wp-admin/</code>.</p>',
        options: [
          { label: '"There has been a critical error on this website"', next: 'recovery', crumb: 'Critical error' },
          { label: 'A completely blank white page', next: 'debug', crumb: 'Blank page' },
          { label: 'A message about "Allowed memory size ... exhausted"', next: 'r_memory', crumb: 'Memory exhausted' }
        ]
      },
      recovery: {
        q: 'Did the site\u2019s admin email receive "Your Site is Experiencing a Technical Issue"?',
        help: '<p>Since WordPress 5.2, a fatal error triggers an email to the address in Settings, General. It names the plugin or theme that crashed and includes a recovery mode link that lets you log in with that extension paused. Check the spam folder too.</p>',
        options: [
          { label: 'Yes, and it names a plugin', next: 'r_plugin', crumb: 'Email names a plugin' },
          { label: 'Yes, and it names the theme', next: 'r_theme', crumb: 'Email names the theme' },
          { label: 'No email arrived', next: 'debug', crumb: 'No email' }
        ]
      },
      debug: {
        q: 'Turn on the debug log. What does it say?',
        help: '<p>Edit <code>wp-config.php</code> and add these lines above <code>/* That\u2019s all, stop editing! */</code>, then load the broken page once:</p>' + DEBUG +
          '<p>The error is written to <code>wp-content/debug.log</code>. Look at the last "PHP Fatal error" line. If there is no such file, check the PHP error log in your hosting panel.</p>',
        options: [
          { label: 'Fatal error in a file under wp-content/plugins/', next: 'r_plugin', crumb: 'Error in a plugin' },
          { label: 'Fatal error in a file under wp-content/themes/', next: 'r_theme', crumb: 'Error in the theme' },
          { label: '"Allowed memory size of ... bytes exhausted"', next: 'r_memory', crumb: 'Memory exhausted' },
          { label: '"Call to undefined function" or a syntax error after a PHP version change', next: 'r_php', crumb: 'PHP version' },
          { label: 'Error in wp-includes or wp-admin, or "failed to open stream"', next: 'r_core', crumb: 'Core files' },
          { label: 'Nothing is logged', next: 'change', crumb: 'Nothing logged' }
        ]
      },
      change: {
        q: 'What changed just before it broke?',
        help: '<p>Think about the last few hours: updates (including automatic ones), a new plugin, a migration, a restore from backup, or a change made by the host.</p>',
        options: [
          { label: 'Plugins, a theme or WordPress were updated or installed', next: 'r_plugin', crumb: 'After updates' },
          { label: 'The PHP version was changed', next: 'r_php', crumb: 'PHP changed' },
          { label: 'Files were moved, restored or uploaded', next: 'r_perms', crumb: 'Files moved' },
          { label: 'Nothing I know of', next: 'r_nolog', crumb: 'Nothing known' }
        ]
      },

      r_plugin: {
        result: 'fail', title: 'A plugin is crashing the site',
        summary: 'A PHP fatal error in a plugin stops WordPress from rendering the page. Deactivate that plugin (or all of them) to get the site back, then fix or replace it.',
        explain: '<p>Plugins run on every request, so one fatal error, often from an update that needs a newer PHP or WordPress, or that conflicts with another plugin, takes the whole site down. Deactivating a plugin doesn\u2019t delete its settings. If the error names the plugin, deal with that one. If not, deactivate everything and re-enable plugins one at a time until it breaks again.</p>',
        actions: [
          'If you have the recovery mode link from the email, use it to log in and deactivate the plugin from the Plugins screen.',
          'With WP-CLI: <code>wp plugin deactivate plugin-name --skip-plugins --skip-themes</code>, or <code>wp plugin deactivate --all --skip-plugins</code> when you don\u2019t know which. The <a href="/tools/wp-cli-builder/">WP-CLI builder</a> helps with the flags.',
          'Without WP-CLI: in SFTP or the file manager, rename <code>wp-content/plugins/plugin-name</code> to <code>plugin-name.off</code>. Renaming the whole <code>plugins</code> folder disables all of them; rename it back and reactivate them one by one.',
          'Once the site loads, check for a newer version of the plugin, roll back to the previous version, or replace it. Read the plugin\u2019s support forum for the same error.'
        ],
        docs: [DOCS_CLI, DOCS_DEBUG]
      },
      r_theme: {
        result: 'fail', title: 'The active theme is crashing the site',
        summary: 'A fatal error in the theme (or a child theme\u2019s functions.php) breaks every page. Switch to a default theme to confirm and recover.',
        explain: '<p>The theme\u2019s <code>functions.php</code> runs on every request, front end and admin alike. Common causes are a theme update that needs a newer PHP, a snippet pasted into <code>functions.php</code> with a typo, or a theme that depends on a plugin that is now missing.</p>',
        actions: [
          'With WP-CLI: <code>wp theme activate twentytwentyfive --skip-themes --skip-plugins</code> (use any default theme that is installed; <code>wp theme list</code> shows them).',
          'Without WP-CLI: rename the active theme\u2019s folder in <code>wp-content/themes/</code>. WordPress then falls back to a default theme if one is installed.',
          'If you edited <code>functions.php</code> recently, undo that change; the debug log gives the exact line.',
          'Update the theme, or ask its developer; switch back once it is fixed.'
        ],
        docs: [{ t: 'WP-CLI: wp theme activate', u: 'https://developer.wordpress.org/cli/commands/theme/activate/' }, DOCS_DEBUG]
      },
      r_memory: {
        result: 'fail', title: 'PHP ran out of memory',
        summary: 'The request used more memory than PHP allows. Raise the limit a little, and find out what is using it.',
        explain: '<p>"Allowed memory size of N bytes exhausted" means PHP hit its <code>memory_limit</code>. WordPress raises the limit to <code>WP_MEMORY_LIMIT</code> on the front end (40M by default, 64M on multisite) and to <code>WP_MAX_MEMORY_LIMIT</code> in the admin (256M by default), but it can\u2019t go above what the host allows. If the error says it tried to allocate a small amount while the limit is already large (512M or more), more memory won\u2019t fix it: a plugin is in a loop or loading far too much data.</p>',
        actions: [
          'In <code>wp-config.php</code>, above the "stop editing" line, add <code>define( \'WP_MEMORY_LIMIT\', \'256M\' );</code>. The <a href="/tools/wp-config-generator/">wp-config generator</a> includes this setting.',
          'Raise PHP\u2019s own <code>memory_limit</code> in the hosting panel (PHP settings) if it is lower than that.',
          'Read the full error in <code>wp-content/debug.log</code>: the file path in it usually points to the plugin or theme using the memory.',
          'If raising the limit only moves the error, deactivate plugins one by one to find the cause.'
        ],
        docs: [{ t: 'WordPress: Editing wp-config.php', u: 'https://developer.wordpress.org/advanced-administration/wordpress/wp-config/' }, { t: 'PHP: memory_limit', u: 'https://www.php.net/manual/en/ini.core.php#ini.memory-limit' }]
      },
      r_php: {
        result: 'fail', title: 'Code that doesn\u2019t work with this PHP version',
        summary: 'A plugin, theme or old WordPress core uses PHP features that were removed (or not yet added) in the version the site now runs.',
        explain: '<p>PHP 8 removed functions and behaviour that older code relied on, for example <code>create_function()</code> and <code>each()</code>, and turned many warnings into errors. Going the other way, current plugins may need a newer PHP than an old server offers. The fatal error names the file, which tells you what to update.</p>',
        actions: [
          'As a quick fix, switch the site back to the previous PHP version in your hosting panel.',
          'Update WordPress, the theme and all plugins, then try the newer PHP version again.',
          'Replace any plugin or theme that is no longer maintained and still fails on the current PHP version.',
          'Check the minimum PHP version on each plugin\u2019s page on wordpress.org.'
        ],
        docs: [{ t: 'WordPress: Server environment requirements', u: 'https://wordpress.org/about/requirements/' }, { t: 'PHP: Migrating from PHP 7.4 to PHP 8.0', u: 'https://www.php.net/manual/en/migration80.php' }]
      },
      r_core: {
        result: 'fail', title: 'WordPress core files are damaged or incomplete',
        summary: 'An error inside wp-includes or wp-admin usually means a failed update or a partial upload left core files missing or modified.',
        explain: '<p>WordPress core files should match the official release byte for byte. An update that timed out, a disk that filled up mid-update, or malware can leave them broken. A leftover <code>.maintenance</code> file in the site root also keeps the site in maintenance mode after an interrupted update.</p>',
        actions: [
          'Run <code>wp core verify-checksums</code> to list files that differ from the official release.',
          'Replace core files without touching your content: <code>wp core download --skip-content --force</code> (same version), or upload fresh <code>wp-admin</code> and <code>wp-includes</code> folders from wordpress.org.',
          'Delete a leftover <code>.maintenance</code> file from the site root if there is one.',
          'If files were modified that you didn\u2019t change, treat it as a possible compromise: scan the site and change passwords.'
        ],
        docs: [{ t: 'WP-CLI: wp core verify-checksums', u: 'https://developer.wordpress.org/cli/commands/core/verify-checksums/' }, { t: 'WP-CLI: wp core download', u: 'https://developer.wordpress.org/cli/commands/core/download/' }]
      },
      r_perms: {
        result: 'warn', title: 'Likely file ownership or permissions after a move',
        summary: 'After a migration or restore, files can end up owned by the wrong user or with permissions PHP can\u2019t read, or a file is missing.',
        explain: '<p>PHP must be able to read every WordPress file and write to <code>wp-content/uploads</code>. Files copied as root, or extracted from an archive with odd permissions, can be unreadable to the site user, which often gives a blank page with the error only in the server log. A missing <code>wp-config.php</code> or an incomplete upload does the same.</p>',
        actions: [
          'Set the usual permissions: folders <code>755</code>, files <code>644</code>, <code>wp-config.php</code> <code>640</code> or <code>600</code>. The <a href="/tools/chmod-calculator/">chmod calculator</a> explains the numbers.',
          'Make sure the files are owned by the site\u2019s user, not root (your host can fix ownership).',
          'Compare the file count with the source and re-upload anything missing; run <code>wp core verify-checksums</code>.',
          'Check that the disk or account quota isn\u2019t full.'
        ],
        docs: [{ t: 'WordPress: Changing file permissions', u: 'https://developer.wordpress.org/advanced-administration/server/file-permissions/' }]
      },
      r_nolog: {
        result: 'info', title: 'No error logged yet: look one level down',
        summary: 'When WordPress logs nothing, the error is either written elsewhere, or happens before WordPress loads.',
        explain: '<p>The debug constants only take effect if they are placed above the line that loads <code>wp-settings.php</code>, and only if PHP can write to <code>wp-content</code>. Errors in PHP itself, a full disk, or the web server (for example a broken <code>.htaccess</code>) are written to the server\u2019s logs instead. A page cache can also keep serving a blank page after the cause is gone.</p>',
        actions: [
          'Check the constants are above the "stop editing" line and that <code>wp-content</code> is writable.',
          'Read the PHP and web server error logs in the hosting panel at the time you loaded the page.',
          'Test without plugins and themes: <code>wp --skip-plugins --skip-themes option get home</code>. If that works, the problem is in a plugin or theme; deactivate them to find it.',
          'Rename <code>.htaccess</code> temporarily, purge any page cache or CDN cache, and check disk space.',
          OFF
        ],
        docs: [DOCS_DEBUG]
      }
    }
  });
})();
