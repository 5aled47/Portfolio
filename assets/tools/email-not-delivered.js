/* Guide: email that bounces, lands in spam or never arrives. Data for KTGuide (assets/tools/guide.js). */
(function () {
  var DOCS_CODES = { t: 'IANA: SMTP enhanced status codes', u: 'https://www.iana.org/assignments/smtp-enhanced-status-codes/smtp-enhanced-status-codes.xhtml' };
  var DOCS_3463 = { t: 'RFC 3463: Enhanced mail system status codes', u: 'https://www.rfc-editor.org/rfc/rfc3463' };
  var DOCS_GOOGLE = { t: 'Google: Email sender guidelines', u: 'https://support.google.com/mail/answer/81126' };
  var DOCS_DMARC = { t: 'Cloudflare: What are DMARC, DKIM and SPF?', u: 'https://www.cloudflare.com/learning/email-security/dmarc-dkim-spf/' };
  var HEADERS = 'Paste the full headers of a delivered copy into the <a href="/tools/email-headers/">email header analyzer</a> to see each hop and the receiver\u2019s SPF, DKIM and DMARC verdicts.';
  KTGuide.start({
    start: 'bounce',
    nodes: {
      bounce: {
        q: 'Did the sender get a bounce message back?',
        help: '<p>A bounce (non-delivery report) comes from "Mail Delivery Subsystem", "MAILER-DAEMON" or "postmaster", usually within minutes. Check the sender\u2019s inbox and spam folder.</p>',
        options: [
          { label: 'Yes, there is a bounce message', next: 'code', crumb: 'Bounced' },
          { label: 'No bounce: the message just never showed up', next: 'spam', crumb: 'No bounce' }
        ]
      },
      code: {
        q: 'What does the bounce say?',
        help: '<p>Look for a three-digit SMTP code and an enhanced code such as <code>550 5.1.1</code>. Codes starting with 5 are permanent failures; codes starting with 4 are temporary, and the sending server keeps retrying.</p>',
        options: [
          { label: '5.1.1, "user unknown", "no such user" or "address rejected"', next: 'r_user', crumb: '5.1.1 user unknown' },
          { label: '5.2.2 or 4.2.2, "mailbox full" or "over quota"', next: 'r_full', crumb: 'Mailbox full' },
          { label: '5.7.x mentioning SPF, DKIM, DMARC, "unauthenticated" or "policy"', next: 'r_auth', crumb: '5.7.x policy' },
          { label: 'It mentions a blocklist, "listed", "blocked using" or poor reputation', next: 'r_blocklist', crumb: 'Blocklisted' },
          { label: '4.x.x, "delayed", "deferred" or "will retry"', next: 'r_temp', crumb: 'Temporary 4xx' },
          { label: '"Host not found", "no MX" or another DNS error (often 5.1.2 or 5.4.4)', next: 'r_dns', crumb: 'DNS error' }
        ]
      },
      spam: {
        q: 'Is the message in the recipient\u2019s spam or junk folder?',
        help: '<p>Ask the recipient to search all folders, including spam, junk, "Other" (Outlook) or the Promotions tab (Gmail), for the sender\u2019s address. Business mail may also be held in a quarantine that only their admin sees.</p>',
        options: [
          { label: 'Yes, it is in spam or junk', next: 'auth', crumb: 'In spam' },
          { label: 'No, it isn\u2019t anywhere', next: 'source', crumb: 'Not found' }
        ]
      },
      source: {
        q: 'How was the message sent?',
        help: '<p>Website mail (contact forms, order emails, password resets) is sent very differently from mail you write yourself.</p>',
        options: [
          { label: 'By a website: WordPress, a contact form, a shop', next: 'r_phpmail', crumb: 'From a website' },
          { label: 'From a normal mailbox (Outlook, Gmail, webmail, phone)', next: 'auth', crumb: 'From a mailbox' }
        ]
      },
      auth: {
        q: 'Do SPF, DKIM and DMARC pass for the sending domain?',
        help: '<p>Check the domain\u2019s records with the <a href="/tools/email-auth/">email authentication checker</a>. For the actual verdict on a message, look at the <code>Authentication-Results</code> header of a delivered copy (for example one sent to a Gmail address) in the <a href="/tools/email-headers/">email header analyzer</a>.</p>',
        options: [
          { label: 'Something fails or is missing, or I\u2019m not sure', next: 'r_auth', crumb: 'Authentication fails' },
          { label: 'All three pass', next: 'scope', crumb: 'Authentication passes' }
        ]
      },
      scope: {
        q: 'Is it one recipient\u2019s organisation, or many?',
        help: '<p>Try sending to addresses at a few different providers (Gmail, Outlook.com, a business domain).</p>',
        options: [
          { label: 'Only one company or one domain', next: 'r_recipient', crumb: 'One recipient domain' },
          { label: 'Many recipients at different providers', next: 'r_reputation', crumb: 'Many providers' }
        ]
      },

      r_user: {
        result: 'fail', title: 'The recipient address doesn\u2019t exist',
        summary: 'The receiving server says there is no mailbox with that address. The message can\u2019t be delivered until the address is corrected.',
        explain: '<p>5.1.1 is a permanent "bad destination mailbox" error from the recipient\u2019s server. Usually the address has a typo, the person has left the organisation, or the mailbox was deleted. If it is your own domain and the mailbox does exist, the domain\u2019s MX records may point to a different provider than the one hosting the mailbox.</p>',
        actions: [
          'Check the address letter by letter, and confirm it with the recipient another way.',
          'If the address is on your own domain, make sure the mailbox exists in the mail provider the MX records point to (<a href="/tools/dns-lookup/">DNS lookup</a>, type MX).',
          'Remove addresses that bounce with 5.1.1 from mailing lists; repeated sends to them harm your reputation.'
        ],
        docs: [DOCS_CODES, DOCS_3463]
      },
      r_full: {
        result: 'warn', title: 'The recipient\u2019s mailbox is full',
        summary: 'The address is real but has no space. Only the recipient (or their admin) can fix this.',
        explain: '<p>5.2.2 means the mailbox is over its storage quota. A 4.2.2 is the temporary form: the sending server keeps retrying for a while (often several days) before giving up. Large attachments make it worse.</p>',
        actions: [
          'Tell the recipient another way that their mailbox is full.',
          'Resend once they have freed space, or send a link instead of large attachments.',
          'If it is your own mailbox, empty large folders or raise the quota with your mail provider.'
        ],
        docs: [DOCS_CODES]
      },
      r_auth: {
        result: 'fail', title: 'An authentication problem: SPF, DKIM or DMARC',
        summary: 'Receivers check that the sending server is allowed to send for your domain. When that fails, mail is rejected (5.7.x) or sent to spam.',
        explain: '<p>SPF lists the servers allowed to send for a domain, DKIM signs each message with a key published in DNS, and DMARC tells receivers what to do when neither passes in alignment with the From domain. Gmail, Yahoo and Microsoft now expect authenticated mail and reject or junk much of what isn\u2019t, for example Gmail\u2019s <code>550 5.7.26</code> for unauthenticated mail. Common gaps: a newsletter or CRM tool not included in SPF, DKIM never turned on at the provider, more than one SPF record, or SPF over its 10-DNS-lookup limit.</p>',
        actions: [
          'Check the domain with the <a href="/tools/email-auth/">email authentication checker</a> and fix every failure it shows.',
          'Add each service that sends as your domain to SPF (one record only); the <a href="/tools/spf-builder/">SPF builder</a> keeps it valid.',
          'Turn on DKIM in each sending service and publish its key.',
          'Publish a DMARC record, starting with <code>p=none</code> and reports; the <a href="/tools/dmarc-generator/">DMARC generator</a> writes it.',
          HEADERS
        ],
        docs: [DOCS_DMARC, DOCS_GOOGLE]
      },
      r_blocklist: {
        result: 'fail', title: 'The sending server\u2019s IP is blocklisted or has a poor reputation',
        summary: 'The receiver refused mail because of the reputation of the IP address (or domain) that sent it, not because of this message.',
        explain: '<p>Blocklists such as Spamhaus record IPs and domains that have sent spam. On shared hosting the sending IP is shared with other customers, so one compromised account can get it listed for everyone. Blocklist status can\u2019t be checked from a browser tool like this one; the bounce usually names the list and links to a lookup page.</p>',
        actions: [
          'Note the IP and list named in the bounce, and look it up on that list\u2019s own site (for example <a href="https://check.spamhaus.org/" target="_blank" rel="noopener">Spamhaus</a>).',
          'On shared hosting, send the bounce to your host: they control the IP and can delist it or move you.',
          'On your own server, find and stop the source first (a compromised mailbox, a hacked form or script), then request delisting.',
          'For Microsoft (Outlook.com, Hotmail) blocks, use the <a href="https://sender.office.com/" target="_blank" rel="noopener">Microsoft delist portal</a>.',
          'Long term, send website and bulk mail through a dedicated email provider instead of the web server.'
        ],
        docs: [{ t: 'Spamhaus: IP and domain reputation checker', u: 'https://check.spamhaus.org/' }, DOCS_GOOGLE]
      },
      r_temp: {
        result: 'info', title: 'A temporary delay: the server is still retrying',
        summary: 'A 4xx code isn\u2019t a final failure. The sending server keeps trying and will send a final bounce if it gives up.',
        explain: '<p>Receivers defer mail for many reasons: greylisting (rejecting the first attempt from an unknown sender, expecting a retry), rate limits, a busy or unreachable server, or a full mailbox. Senders normally retry for several days. If the delay message mentions rate limits or reputation, sending less at once helps.</p>',
        actions: [
          'Wait: most deferred messages are delivered on a later attempt.',
          'If it is still delayed after a day, read the text of the deferral: it usually names the reason.',
          'If many recipients at one provider defer your mail, check authentication and slow down bulk sending.'
        ],
        docs: [{ t: 'RFC 5321 section 4.5.4: Retry strategies', u: 'https://www.rfc-editor.org/rfc/rfc5321.html#section-4.5.4' }, DOCS_CODES]
      },
      r_dns: {
        result: 'fail', title: 'The recipient\u2019s domain can\u2019t be found in DNS',
        summary: 'The sending server couldn\u2019t find where to deliver: the domain doesn\u2019t exist, has no MX records, or its DNS isn\u2019t answering.',
        explain: '<p>Before delivering, the sending server looks up the MX records of the recipient\u2019s domain. A typo in the domain, an expired domain, or MX records lost when the domain moved to a new DNS provider all lead here.</p>',
        actions: [
          'Check the domain part of the address for typos.',
          'Look up the domain\u2019s MX records in the <a href="/tools/dns-lookup/">DNS lookup</a>.',
          'If it is your domain, follow the <a href="/tools/guides/is-it-dns/">Is it DNS? guide</a> and restore the MX records from your mail provider\u2019s setup page.'
        ],
        docs: [{ t: 'Cloudflare: What is a DNS MX record?', u: 'https://www.cloudflare.com/learning/dns/dns-records/dns-mx-record/' }]
      },
      r_phpmail: {
        result: 'fail', title: 'Website mail sent with PHP mail() is unauthenticated',
        summary: 'By default WordPress and many forms send through the web server\u2019s own mail function, which usually fails SPF, DKIM and DMARC for your domain.',
        explain: '<p>PHP\u2019s <code>mail()</code> hands the message to the web server\u2019s local mail program. It goes out from the web server\u2019s IP, which is often not in your domain\u2019s SPF record, without a DKIM signature for your domain, and sometimes with an envelope sender like <code>user@server-hostname</code>. Receivers then junk or silently drop it. Many hosts also limit or disable this function.</p>',
        actions: [
          'Install an SMTP plugin in WordPress and send through a real mailbox (your mail provider\u2019s SMTP server) or a transactional email service.',
          'Set the From address to an address on your own domain, and use the provider\u2019s SPF and DKIM records.',
          'Send a test from the plugin and check the result with the <a href="/tools/email-headers/">email header analyzer</a>.',
          'Check the domain\u2019s records with the <a href="/tools/email-auth/">email authentication checker</a>.'
        ],
        docs: [{ t: 'WordPress: wp_mail()', u: 'https://developer.wordpress.org/reference/functions/wp_mail/' }, { t: 'PHP: mail()', u: 'https://www.php.net/manual/en/function.mail.php' }]
      },
      r_recipient: {
        result: 'warn', title: 'Filtered on the recipient\u2019s side',
        summary: 'Authentication passes and other providers accept the mail, so one organisation\u2019s filtering is holding or dropping it.',
        explain: '<p>Business mail systems often quarantine messages without telling the sender: their admin sees them, the user doesn\u2019t. Mailbox rules, a blocked-senders list or a filter that dislikes certain links or attachments can also send mail to a folder nobody checks.</p>',
        actions: [
          'Ask the recipient to check spam, quarantine notifications and inbox rules, and to add you to their safe senders.',
          'Ask their IT team to run a message trace for your sending address and time; it shows exactly what happened.',
          'Try a plain message without links or attachments to see if content is the trigger.'
        ],
        docs: [{ t: 'Microsoft: Message trace in the Exchange admin center', u: 'https://learn.microsoft.com/en-us/exchange/monitoring/trace-an-email-message/message-trace-modern-eac' }]
      },
      r_reputation: {
        result: 'warn', title: 'Authentication passes; look at reputation and content',
        summary: 'When mail is authenticated but still junked across providers, the sending domain\u2019s or IP\u2019s reputation and the mail itself are the next suspects.',
        explain: '<p>Receivers decide using the history of the sending IP and domain (complaints, bounces, volume spikes), and the message (links to poorly rated domains, image-only mail, missing unsubscribe links on bulk mail). A new domain, or a sudden jump in volume, has little history and is treated with suspicion. Shared sending IPs carry other customers\u2019 reputation too.</p>',
        actions: [
          'Register with Google Postmaster Tools to see your domain\u2019s reputation and spam rate at Gmail.',
          'Ask the sending provider or host whether the IP is listed anywhere (the bounce or deferral text often names a list).',
          'Remove addresses that bounce, honour unsubscribes, and include one-click unsubscribe on bulk mail.',
          HEADERS
        ],
        docs: [DOCS_GOOGLE, { t: 'Google Postmaster Tools', u: 'https://postmaster.google.com/' }]
      }
    }
  });
})();
