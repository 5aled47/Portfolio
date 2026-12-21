/* Guide: WordPress "Error establishing a database connection". Data for KTGuide (assets/tools/guide.js). */
(function () {
  var DOCS_CONFIG = { t: 'WordPress: Editing wp-config.php (database settings)', u: 'https://developer.wordpress.org/advanced-administration/wordpress/wp-config/' };
  var DOCS_MYSQLI = { t: 'PHP: mysqli::__construct (host, port and socket)', u: 'https://www.php.net/manual/en/mysqli.construct.php' };
  KTGuide.start({
    start: 'admin',
    nodes: {
      admin: {
        q: 'What does /wp-admin/ show?',
        help: '<p>Open <code>https://your-site/wp-admin/</code>. WordPress sometimes gives a more specific message there than on the front page.</p>',
        options: [
          { label: 'The same "Error establishing a database connection"', next: 'scope', crumb: 'Same error' },
          { label: '"One or more database tables are unavailable. The database may need to be repaired."', next: 'r_repair', crumb: 'Tables unavailable' }
        ]
      },
      scope: {
        q: 'Do other sites on the same server, or phpMyAdmin, work?',
        help: '<p>If you have other WordPress sites on the same hosting account, open one. Or log in to phpMyAdmin (or Adminer) from your hosting panel.</p>',
        options: [
          { label: 'They fail too: nothing can reach a database', next: 'r_server', crumb: 'Whole server' },
          { label: 'They work; only this site fails', next: 'creds', crumb: 'Only this site' },
          { label: 'There is nothing else to compare with', next: 'creds', crumb: 'Can\u2019t compare' }
        ]
      },
      creds: {
        q: 'Do the credentials in wp-config.php actually work?',
        help: '<p>Open <code>wp-config.php</code> and note <code>DB_NAME</code>, <code>DB_USER</code>, <code>DB_PASSWORD</code> and <code>DB_HOST</code>. Compare them with the database and user in your hosting panel, then try them, for example over SSH:</p>' +
          '<pre>mysql -h DB_HOST -u DB_USER -p DB_NAME</pre><p>With WP-CLI, <code>wp db check</code> uses the same settings as the site.</p>',
        options: [
          { label: '"Access denied for user"', next: 'r_creds', crumb: 'Access denied' },
          { label: '"Unknown database"', next: 'r_dbname', crumb: 'Unknown database' },
          { label: '"Can\u2019t connect", "No such file or directory" or "Connection refused"', next: 'r_host', crumb: 'Can\u2019t connect' },
          { label: '"Too many connections", or the error comes and goes', next: 'r_resources', crumb: 'Intermittent' },
          { label: 'They work, but the site still shows the error', next: 'r_config', crumb: 'Credentials work' }
        ]
      },

      r_repair: {
        result: 'fail', title: 'Damaged database tables',
        summary: 'WordPress can connect, but one or more of its tables can\u2019t be read. They need a check and a repair, or a restore.',
        explain: '<p>This usually follows a crash: the database server was killed (often for lack of memory), the disk filled up, or the server lost power while writing. MyISAM tables are marked as crashed and can usually be repaired. InnoDB tables recover by themselves on restart, and the repair tools can\u2019t fix real InnoDB corruption; that needs your host or a backup.</p>',
        actions: [
          'Back up the database first if you can (<code>wp db export</code> or phpMyAdmin Export).',
          'Run <code>wp db check</code>, then <code>wp db repair</code> if tables are reported as crashed.',
          'Without WP-CLI: add <code>define( \'WP_ALLOW_REPAIR\', true );</code> to <code>wp-config.php</code>, open <code>/wp-admin/maint/repair.php</code> and choose Repair Database. Remove the line afterwards: that page works without logging in.',
          'If repair fails, restore the database from the latest backup and ask your host why the database server crashed.'
        ],
        docs: [{ t: 'WP-CLI: wp db repair', u: 'https://developer.wordpress.org/cli/commands/db/repair/' }, { t: 'MySQL: REPAIR TABLE', u: 'https://dev.mysql.com/doc/refman/8.0/en/repair-table.html' }]
      },
      r_server: {
        result: 'fail', title: 'The database server is down or unreachable',
        summary: 'When every site and phpMyAdmin fail, it isn\u2019t this site\u2019s settings: the MySQL or MariaDB service itself is not answering.',
        explain: '<p>The database service may have stopped, been killed by the system for using too much memory, failed to start because the disk is full, or be overloaded. On shared or managed hosting only the host can fix this; on your own server you can check the service and its log.</p>',
        actions: [
          'On shared or managed hosting, check the host\u2019s status page and open a ticket with the time it started.',
          'On your own server: <code>systemctl status mariadb</code> (or <code>mysql</code>), then <code>journalctl -u mariadb</code> and the database error log for why it stopped.',
          'Check disk space with <code>df -h</code> and look for out-of-memory kills with <code>dmesg -T | grep -i -E "killed process|out of memory"</code>.',
          'Restart the service once the cause is fixed: <code>systemctl restart mariadb</code>.'
        ],
        docs: [{ t: 'MariaDB: Error log', u: 'https://mariadb.com/docs/server/server-management/server-monitoring-logs/error-log' }]
      },
      r_creds: {
        result: 'fail', title: 'Wrong database username or password',
        summary: 'The server is reachable but rejects the login in wp-config.php. The user, its password, or its access to the database is wrong.',
        explain: '<p>"Access denied for user" means the database server answered and refused the credentials. After a migration the user often doesn\u2019t exist yet on the new server, or has a different password. On cPanel the database and user names carry the account prefix (for example <code>account_wpuser</code>), and the user must also be added to the database with privileges, which is a separate step.</p>',
        actions: [
          'In the hosting panel, reset the database user\u2019s password and put the new one in <code>DB_PASSWORD</code>.',
          'Check the exact user name, including any account prefix, in <code>DB_USER</code>.',
          'Make sure the user is assigned to the database with all privileges.',
          'Keep the values in single quotes in <code>wp-config.php</code>; the <a href="/tools/wp-config-generator/">wp-config generator</a> writes a clean database block.'
        ],
        docs: [DOCS_CONFIG]
      },
      r_dbname: {
        result: 'fail', title: 'The database name is wrong or the database is missing',
        summary: 'The login works, but the database named in DB_NAME doesn\u2019t exist, or this user can\u2019t see it.',
        explain: '<p>After a migration the database may not have been created or imported yet, or it was created with a prefixed name. The user may also lack privileges on it, which looks the same from the outside.</p>',
        actions: [
          'List the databases in your hosting panel (or <code>SHOW DATABASES;</code> as that user) and copy the exact name into <code>DB_NAME</code>.',
          'If the database doesn\u2019t exist, create it, add the user to it, and import your backup.',
          'Check the tables use the prefix in <code>$table_prefix</code> (usually <code>wp_</code>); a mismatch makes WordPress offer to install itself again.'
        ],
        docs: [DOCS_CONFIG]
      },
      r_host: {
        result: 'fail', title: 'WordPress is looking for the database in the wrong place',
        summary: 'The connection doesn\u2019t get as far as a login: DB_HOST names a server, port or socket where no database is listening.',
        explain: '<p>With PHP\u2019s mysqli, <code>localhost</code> means a local Unix socket, while <code>127.0.0.1</code> means a TCP connection to port 3306. "No such file or directory" means the socket file isn\u2019t where PHP expects it; switching to <code>127.0.0.1</code>, or giving the socket path, fixes that. "Connection refused" means nothing listens on that host and port. Many managed hosts and cloud databases use a separate host name instead, which the old <code>localhost</code> setting misses after a migration.</p>',
        actions: [
          'Get the correct database host (and port) from your hosting panel and set it in <code>DB_HOST</code>.',
          'For a local server, try <code>127.0.0.1</code> instead of <code>localhost</code>, or name the socket: <code>localhost:/var/run/mysqld/mysqld.sock</code>.',
          'For a non-standard port, use <code>host:port</code>, for example <code>127.0.0.1:3307</code>.',
          'For a remote database, check that its firewall allows the web server\u2019s IP and that the user is allowed to connect from that host.'
        ],
        docs: [DOCS_MYSQLI, DOCS_CONFIG]
      },
      r_resources: {
        result: 'warn', title: 'The database server is overloaded or out of connections',
        summary: 'An error that comes and goes, or "Too many connections", points to a server running out of connections, memory or CPU.',
        explain: '<p>MySQL and MariaDB accept up to <code>max_connections</code> clients at once. Slow queries hold connections open, so a traffic spike, a bot crawling uncached pages or a heavy plugin can use them all up. On small servers the database is also the first process the system kills when memory runs out, which gives the same error until it restarts.</p>',
        actions: [
          'Look at the web server access log for a spike or a bot at the time of the errors; block or rate-limit abusive traffic.',
          'Turn on page caching so most visits don\u2019t touch the database.',
          'Ask your host (or check yourself) for out-of-memory kills and slow queries; consider more memory or fewer PHP workers. The <a href="/tools/php-fpm-calculator/">PHP-FPM calculator</a> helps size them.',
          'Raise <code>max_connections</code> only after the cause is understood; each connection uses memory.'
        ],
        docs: [{ t: 'MySQL: Too many connections', u: 'https://dev.mysql.com/doc/refman/8.0/en/too-many-connections.html' }]
      },
      r_config: {
        result: 'warn', title: 'The credentials work, so check how wp-config.php is read',
        summary: 'If the same values work by hand, WordPress isn\u2019t using what you think it is using.',
        explain: '<p>Typical causes: a password containing <code>$</code> written in double quotes (PHP treats <code>$word</code> as a variable), curly quotes or invisible characters pasted from a document, editing a copy of <code>wp-config.php</code> that isn’t the one loaded (when the site folder has none, WordPress reads the one in the parent folder), or you tested from a different machine than the web server, so <code>DB_HOST</code> means something else there.</p>',
        actions: [
          'Re-type the four <code>DB_</code> lines in a plain text editor with straight single quotes.',
          'Make sure you edited the <code>wp-config.php</code> in the site’s own folder, or in the parent folder if the site folder has none.',
          'Test from the web server itself: <code>wp db check</code> in the site folder uses exactly the site\u2019s settings.',
          'If that still fails with an error you haven\u2019t seen above, give it to your host with the time of the test.'
        ],
        docs: [DOCS_CONFIG, { t: 'WP-CLI: wp db check', u: 'https://developer.wordpress.org/cli/commands/db/check/' }]
      }
    }
  });
})();
