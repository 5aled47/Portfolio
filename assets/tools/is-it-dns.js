/* Guide: is this site or email problem really DNS? Data for KTGuide (assets/tools/guide.js). */
KTGuide.start({
  start: 'scope',
  nodes: {
    scope: {
      q: 'Who is affected?',
      help: '<p>Ask a colleague on another network, or try your phone with Wi-Fi switched off. "Everyone" means it fails on every network and device you can try.</p>',
      options: [
        { label: 'Everyone, everywhere: the website is down for all', next: 'resolve', crumb: 'Everyone' },
        { label: 'Only some people, networks or devices', next: 'recent', crumb: 'Only some people' },
        { label: 'Only email is affected; the website is fine', next: 'mx', crumb: 'Only email' }
      ]
    },
    resolve: {
      q: 'Does the domain resolve to an IP address?',
      help: '<p>Look up the A and AAAA records of the exact hostname visitors use (with and without <code>www</code>) in the <a href="/tools/dns-lookup/">DNS lookup</a>. On a terminal, <code>dig +short example.com A</code> does the same.</p>',
      options: [
        { label: 'No: NXDOMAIN ("name does not exist")', next: 'r_nxdomain', crumb: 'NXDOMAIN' },
        { label: 'No: SERVFAIL, a timeout or no answer at all', next: 'r_servfail', crumb: 'SERVFAIL' },
        { label: 'Yes, it returns an IP address', next: 'ip', crumb: 'Resolves' }
      ]
    },
    recent: {
      q: 'Did you change DNS records or nameservers in the last two days?',
      help: '<p>This includes moving to a new host, switching DNS provider, turning a CDN such as Cloudflare on or off, or editing an A, CNAME or MX record.</p>',
      options: [
        { label: 'Yes, a record or the nameservers changed recently', next: 'r_propagation', crumb: 'Recent change' },
        { label: 'No, nothing changed', next: 'compare', crumb: 'No recent change' }
      ]
    },
    compare: {
      q: 'Do public resolvers agree, and does it work from mobile data?',
      help: '<p>The <a href="/tools/dns-lookup/">DNS lookup</a> asks Cloudflare and Google and shows both answers. Then try the site on a phone using mobile data, which uses a different resolver and a different network path.</p>',
      options: [
        { label: 'Resolvers give different answers', next: 'r_inconsistent', crumb: 'Resolvers disagree' },
        { label: 'Resolvers agree and it works on mobile data', next: 'r_local', crumb: 'Works elsewhere' },
        { label: 'Resolvers agree but it fails on mobile data too', next: 'ip', crumb: 'Fails elsewhere too' }
      ]
    },
    ip: {
      q: 'Is it the IP address you expect?',
      help: '<p>Compare the answer with the server IP your host gives you (in the hosting control panel), or with your CDN\u2019s addresses if the site is behind one. If the domain uses a CNAME, follow it to the final A record.</p>',
      options: [
        { label: 'Yes, it points to the right server or CDN', next: 'http', crumb: 'Correct IP' },
        { label: 'No, it is an old or unknown address', next: 'r_wrongip', crumb: 'Wrong IP' },
        { label: 'I don\u2019t know what it should be', next: 'r_whichip', crumb: 'Unsure of IP' }
      ]
    },
    http: {
      q: 'DNS looks right. What does the browser show?',
      help: '<p>Note the exact message or HTTP status code. Running <code>curl -sI https://example.com</code> shows the status line and the server that answered.</p>',
      options: [
        { label: 'An HTTP error page (403, 404, 500, 502, 503, 52x...)', next: 'r_http', crumb: 'HTTP error' },
        { label: 'Connection timed out or refused', next: 'r_conn', crumb: 'Timeout or refused' },
        { label: 'A certificate or "not secure" warning', next: 'r_ssl', crumb: 'Certificate warning' }
      ]
    },
    mx: {
      q: 'What do the domain\u2019s MX records show?',
      help: '<p>Look up the MX records of the domain in the email address (the part after @) in the <a href="/tools/dns-lookup/">DNS lookup</a>. They should name your mail provider\u2019s servers, for example Google Workspace or Microsoft 365, or your host\u2019s mail server.</p>',
      options: [
        { label: 'No MX records, or they point to an old provider', next: 'r_mx', crumb: 'MX missing or wrong' },
        { label: 'The MX records are correct', next: 'r_email', crumb: 'MX correct' }
      ]
    },

    r_nxdomain: {
      result: 'fail', title: 'It is DNS: the name does not exist',
      summary: 'Resolvers say the hostname does not exist (NXDOMAIN). Nothing reaches your server until that is fixed.',
      explain: '<p>NXDOMAIN comes from the authoritative nameservers, or from the registry when the domain is not delegated at all. The usual causes are an expired or suspended domain (the registry pulls it from the zone), a missing record for that exact hostname (for example <code>www</code> exists but the bare domain does not), or nameservers at the registrar that point to a DNS provider where the zone was never created.</p>',
      actions: [
        'Check the registration and its expiry date with the <a href="/tools/domain-lookup/">domain lookup</a>. A status such as <code>clientHold</code> or <code>serverHold</code> means the domain has been taken out of DNS, usually for non-payment or unverified contact details.',
        'Look up the NS records and confirm they are the nameservers of the DNS provider where you edit records.',
        'In that DNS zone, create the missing A/AAAA or CNAME record for the exact hostname that fails.',
        'Once fixed, the error can stay cached for up to the SOA minimum (negative caching TTL), often between a few minutes and an hour.'
      ],
      docs: [{ t: 'ICANN: EPP status codes', u: 'https://www.icann.org/resources/pages/epp-status-codes-2014-06-16-en' }, { t: 'RFC 2308: Negative caching of DNS queries', u: 'https://www.rfc-editor.org/rfc/rfc2308' }]
    },
    r_servfail: {
      result: 'fail', title: 'It is DNS: the domain\u2019s DNS is failing',
      summary: 'Resolvers can\u2019t get a valid answer (SERVFAIL or timeout). The cause is at the nameservers or in DNSSEC, not your web server.',
      explain: '<p>SERVFAIL means the resolver tried and gave up. The two common reasons are nameservers that don\u2019t answer for the zone (they were removed, the account was closed, or they are set to servers that don\u2019t host the zone) and broken DNSSEC: a DS record left at the registrar after moving to a DNS provider that doesn\u2019t sign the zone. The <a href="/tools/dns-lookup/">DNS lookup</a> lets you repeat the query with validation switched off; if it answers then, DNSSEC is the problem.</p>',
      actions: [
        'Look up the NS records and check that each nameserver belongs to the provider that actually hosts your zone.',
        'If the lookup works with DNSSEC validation switched off, remove the old DS record at the registrar, or enable DNSSEC at the new DNS provider and publish its DS record instead.',
        'If you moved DNS recently, make sure the zone still exists at the provider the nameservers point to.'
      ],
      docs: [{ t: 'Cloudflare: How DNSSEC works', u: 'https://www.cloudflare.com/learning/dns/dnssec/how-dnssec-works/' }]
    },
    r_propagation: {
      result: 'warn', title: 'Probably DNS caching after your change',
      summary: 'After a change, resolvers keep serving the old answer until its TTL runs out, so some people see the old server and others the new one.',
      explain: '<p>There is no push in DNS: each resolver caches an answer for the TTL it had when it fetched it. A record edit is fully visible once the <em>old</em> TTL has passed. A nameserver change takes longer because the delegation is cached from the parent zone; for <code>.com</code> that TTL is two days. Some ISPs\u2019 resolvers and some browsers also cache for longer than they should. While this lasts, both the old and new servers should serve the site.</p>',
      actions: [
        'Compare the answers from Cloudflare and Google in the <a href="/tools/dns-lookup/">DNS lookup</a>, and note the TTL shown.',
        'Keep the old server running, with the same content and mail, until the old TTL (or two days for a nameserver change) has passed.',
        'On an affected computer, clear the local cache: <code>ipconfig /flushdns</code> on Windows, <code>sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder</code> on macOS, then restart the browser.',
        'Next time, lower the TTL a day before the change. The <a href="/tools/ttl-planner/">TTL planner</a> works out the timing.'
      ],
      docs: [{ t: 'Cloudflare: What is DNS?', u: 'https://www.cloudflare.com/learning/dns/what-is-dns/' }, { t: 'RFC 1035: Domain names, implementation and specification', u: 'https://www.rfc-editor.org/rfc/rfc1035' }]
    },
    r_inconsistent: {
      result: 'warn', title: 'It may be DNS: resolvers disagree',
      summary: 'With no recent change, different answers from different resolvers usually mean the domain\u2019s nameservers don\u2019t all serve the same zone.',
      explain: '<p>A resolver picks one of the domain\u2019s nameservers at random. If the NS set mixes two providers (for example two from the old host and two from the new one), visitors get whichever zone they happen to hit. Less often, the difference is deliberate: a CDN or geo-DNS service answers with a nearby address, and a TTL that changed recently can still be in a cache.</p>',
      actions: [
        'Look up the NS records and make sure they all belong to one DNS provider (or to providers that are deliberately kept in sync).',
        'Query each nameserver directly, for example <code>dig @ns1.example.net example.com A</code>, and compare the answers.',
        'Fix the nameserver list at the registrar so it matches the provider where you manage the zone.'
      ],
      docs: [{ t: 'Cloudflare: What is a DNS NS record?', u: 'https://www.cloudflare.com/learning/dns/dns-records/dns-ns-record/' }]
    },
    r_local: {
      result: 'info', title: 'Not public DNS: the problem is local to some networks',
      summary: 'Public DNS is consistent and the site works elsewhere, so the fault is on the affected network or device.',
      explain: '<p>When the same answer comes back everywhere, the difference lies in what happens on the affected side: a stale local or router DNS cache, an entry in the <code>hosts</code> file left over from a migration, a corporate DNS filter or VPN, an ISP resolver that is misbehaving, or a firewall on the server that has blocked that office\u2019s IP address (common after repeated failed logins). A broken IPv6 path is another classic: the domain has an AAAA record but IPv6 to the server doesn\u2019t work, so only IPv6-capable networks fail.</p>',
      actions: [
        'On an affected device, check the <code>hosts</code> file (<code>/etc/hosts</code>, or <code>C:\\Windows\\System32\\drivers\\etc\\hosts</code>) for the domain.',
        'Flush the local DNS cache, restart the router, or switch the device to a public resolver to test.',
        'Ask your host whether the affected visitor\u2019s IP is blocked by the server firewall; get it with <a href="/tools/my-ip/">What is my IP</a>.',
        'If the domain has an AAAA record, test IPv6 to the server (<code>curl -6 -I https://example.com</code>). Fix or remove the AAAA record if it doesn\u2019t answer.'
      ],
      docs: [{ t: 'Cloudflare: What is DNS?', u: 'https://www.cloudflare.com/learning/dns/what-is-dns/' }]
    },
    r_wrongip: {
      result: 'fail', title: 'It is DNS: the domain points to the wrong server',
      summary: 'The record answers with an address that isn\u2019t your current server, so visitors are sent somewhere else.',
      explain: '<p>The most frequent version of this: the record was changed at one DNS provider, but the domain\u2019s nameservers point to a different one, so the edit has no effect. Check the NS records first; only the zone at the provider those nameservers belong to counts. Otherwise the A record was never updated after a migration, or a CNAME points to an old hostname.</p>',
      actions: [
        'Look up the NS records and log in to the DNS provider they belong to.',
        'Update the A record (and AAAA, if you use IPv6) for both the bare domain and <code>www</code> to the server or CDN address.',
        'Wait for the old TTL to expire, then check again with the <a href="/tools/dns-lookup/">DNS lookup</a>.'
      ],
      docs: [{ t: 'Cloudflare: What is a DNS A record?', u: 'https://www.cloudflare.com/learning/dns/dns-records/dns-a-record/' }]
    },
    r_whichip: {
      result: 'info', title: 'Find the right IP before going further',
      summary: 'You need the expected address to know whether DNS is right. Your host has it.',
      explain: '<p>The correct address is shown in the hosting control panel (often under the site\u2019s settings or "DNS details"), or in the welcome email from the host. If the site is behind Cloudflare or another proxy, the public answer is the CDN\u2019s address, not your server\u2019s, and that is expected. A reverse lookup of the address (enter the IP in the DNS lookup) can show who owns it.</p>',
      actions: [
        'Find the server IP in your hosting panel, or ask your host\u2019s support.',
        'Enter the IP the domain resolves to in the <a href="/tools/dns-lookup/">DNS lookup</a> to see its reverse DNS name, which often names the provider.',
        'Then come back and answer the question again.'
      ],
      docs: [{ t: 'Cloudflare: What is a DNS PTR record?', u: 'https://www.cloudflare.com/learning/dns/dns-records/dns-ptr-record/' }]
    },
    r_http: {
      result: 'ok', title: 'It is not DNS: the server or CDN is answering with an error',
      summary: 'An HTTP status code means DNS worked and a server answered. The fault is in the web server, the application or the CDN in front of it.',
      explain: '<p>To show an HTTP error the browser had to resolve the name, connect and get a response. So look at the layer that sent it: a 52x code from Cloudflare means Cloudflare could not get a good answer from your origin server, a 500 usually comes from the application (PHP, WordPress), and a 502/503/504 from a proxy, PHP-FPM or an overloaded server.</p>',
      actions: [
        'Look up what the code means on a hosting stack with the <a href="/tools/http-status-codes/">HTTP status codes</a> reference (for example <a href="/tools/http-status-codes/?code=522">522</a>).',
        'Check the web server and PHP error logs for the time of the failure.',
        'For WordPress, follow the <a href="/tools/guides/wordpress-white-screen/">white screen guide</a> or the <a href="/tools/guides/database-connection-error/">database connection guide</a>.'
      ],
      docs: [{ t: 'MDN: HTTP response status codes', u: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status' }]
    },
    r_conn: {
      result: 'warn', title: 'Not DNS: the server isn\u2019t accepting connections',
      summary: 'The name resolves to the right address, but nothing answers on port 80/443, or a firewall drops the connection.',
      explain: '<p>"Connection refused" means the server is reachable but no web server is listening on that port. "Timed out" means packets get no reply: the server is down, overloaded, or a firewall (on the server, at the host, or on your network) drops them. If it only fails for you, your IP may have been blocked by the server\u2019s firewall.</p>',
      actions: [
        'Test the port directly: <code>curl -sv https://example.com -o /dev/null</code> shows where the connection stops.',
        'Check with your host that the server is up and the web server (Apache, nginx, LiteSpeed) is running.',
        'Ask your host to check the firewall for blocks on your IP (<a href="/tools/my-ip/">What is my IP</a>).'
      ],
      docs: [{ t: 'curl: man page', u: 'https://curl.se/docs/manpage.html' }]
    },
    r_ssl: {
      result: 'ok', title: 'Not DNS: it\u2019s the certificate',
      summary: 'A certificate warning means DNS and the connection both worked; the problem is the certificate the server presents.',
      explain: '<p>The browser reached the server and started the TLS handshake before warning you. A name mismatch can still have a DNS angle, though: if the name points to a different server than expected, that server presents its own certificate.</p>',
      actions: [
        'Follow the <a href="/tools/guides/ssl-errors/">HTTPS and certificate errors guide</a> with the exact error code from the browser.',
        'See which certificates exist for the domain with the <a href="/tools/certificate-search/">certificate search</a>.'
      ],
      docs: [{ t: 'MDN: Transport Layer Security', u: 'https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Transport_Layer_Security' }]
    },
    r_mx: {
      result: 'fail', title: 'It is DNS: mail is routed to the wrong place',
      summary: 'Without correct MX records, other servers can\u2019t find where to deliver mail for the domain.',
      explain: '<p>Sending servers look up the MX records of the recipient\u2019s domain and deliver to the host with the lowest preference number. With no MX they fall back to the domain\u2019s A record, which is usually a web server that doesn\u2019t accept mail. MX records left pointing at an old provider deliver mail there, where nobody reads it. Moving the website (or the nameservers) to a new host often wipes the mail records if they weren\u2019t copied over.</p>',
      actions: [
        'Get the exact MX records from your mail provider\u2019s setup page and add them in the DNS zone that the domain\u2019s nameservers point to.',
        'Remove MX records for the old provider; don\u2019t mix providers.',
        'Re-create the SPF, DKIM and DMARC records too, then check them with the <a href="/tools/email-auth/">email authentication checker</a>.'
      ],
      docs: [{ t: 'Cloudflare: What is a DNS MX record?', u: 'https://www.cloudflare.com/learning/dns/dns-records/dns-mx-record/' }, { t: 'RFC 5321 section 5: Address resolution and mail handling', u: 'https://www.rfc-editor.org/rfc/rfc5321.html#section-5' }]
    },
    r_email: {
      result: 'ok', title: 'Probably not DNS routing: look at authentication and the bounce',
      summary: 'Mail is routed correctly. The next suspects are SPF, DKIM and DMARC (which are also DNS records) and the receiving side.',
      explain: '<p>Correct MX records mean incoming mail reaches the right provider. Outgoing mail that is rejected or lands in spam is usually an authentication or reputation problem. SPF, DKIM and DMARC are TXT records, so a mistake there is still "DNS", just not routing.</p>',
      actions: [
        'Check SPF, DKIM and DMARC with the <a href="/tools/email-auth/">email authentication checker</a>.',
        'Follow the <a href="/tools/guides/email-not-delivered/">email not delivered guide</a>, starting with any bounce message you received.'
      ],
      docs: [{ t: 'Cloudflare: What are DMARC, DKIM and SPF?', u: 'https://www.cloudflare.com/learning/email-security/dmarc-dkim-spf/' }]
    }
  }
});
