/* Step 5: DNS and email-domain checks over DNS-over-HTTPS, plus the www / non-www redirect.
   Email results are kept in their own category, separate from WordPress findings. */
import { doh, safeFetch, apexOf } from './net.js';
import { pass, issue, notVerified, na, REF } from './findings.js';

const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 's1', 'mail', 'dkim'];
const txtOf = a => a.answers.filter(x => x.type === 16).map(x => x.data.replace(/^"|"$/g, '').replace(/"\s*"/g, ''));

export async function dnsChecks(ctx, t) {
  const host = t.host, apex = apexOf(host), checks = [];
  const q = (name, type) => doh(ctx, name, type).catch(() => null);
  const [a, aaaa, caaHost, caaApex, ds, mx, txt, dmarc] = await Promise.all([
    q(host, 'A'), q(host, 'AAAA'), q(host, 'CAA'), host !== apex ? q(apex, 'CAA') : null, q(apex, 'DS'), q(apex, 'MX'), q(apex, 'TXT'), q('_dmarc.' + apex, 'TXT')
  ]);
  const v4 = a ? a.answers.filter(x => x.type === 1).map(x => x.data) : [];
  const v6 = aaaa ? aaaa.answers.filter(x => x.type === 28).map(x => x.data) : [];
  checks.push(issue('dns-addresses', 'dns', `${host} resolves to ${v4.length} IPv4 and ${v6.length} IPv6 address${v4.length + v6.length === 1 ? '' : 'es'}`, 'info', { evidence: [...v4, ...v6].slice(0, 8), description: 'For reference: the addresses visitors connect to.' }));

  const caa = [caaHost, caaApex].filter(Boolean).flatMap(r => r.answers.filter(x => x.type === 257).map(x => x.data));
  if (!caaHost && !caaApex) checks.push(notVerified('caa', 'dns', 'CAA records', { description: 'The CAA lookup failed.' }));
  else if (caa.length) checks.push(pass('caa', 'dns', 'CAA records limit who can issue certificates', { evidence: caa.slice(0, 5) }));
  else checks.push(issue('caa', 'dns', 'No CAA record', 'low', { description: `Any certificate authority may issue certificates for ${apex}.`, why: 'CAA records reduce the chance of a mis-issued certificate for your domain.', remediation: 'Add CAA records for the authorities you use, e.g. 0 issue "letsencrypt.org".', references: [REF.caa] }));

  if (!ds) checks.push(notVerified('dnssec', 'dns', 'DNSSEC', { description: 'The DS lookup failed.' }));
  else if (ds.answers.some(x => x.type === 43)) checks.push(pass('dnssec', 'dns', 'DNSSEC is enabled', { evidence: [a && a.ad ? 'Resolver validated the answers (AD flag)' : 'DS record published'] }));
  else checks.push(issue('dnssec', 'dns', 'DNSSEC is not enabled', 'low', { description: `${apex} has no DS record at its parent zone.`, why: 'DNSSEC stops forged DNS answers from sending visitors to another server. Many domains run without it; it is hardening rather than a flaw.', remediation: 'Enable DNSSEC at your DNS provider, then add the DS record at your registrar.', references: [REF.dnssec] }));

  /* www / non-www consistency */
  const other = host.startsWith('www.') ? host.slice(4) : 'www.' + host;
  try {
    const r = await safeFetch(ctx, `https://${other}/`, { follow: 0, maxBytes: 1024, timeout: 6000 });
    const loc = r.hops[0] && r.hops[0].location;
    if (loc && new URL(loc).hostname === host) checks.push(pass('www-redirect', 'dns', `${other} redirects to ${host}`, { evidence: [`${r.hops[0].status} \u2192 ${loc}`] }));
    else if (r.status >= 200 && r.status < 300) checks.push(issue('www-redirect', 'dns', `${other} serves the site without redirecting`, 'low', { evidence: [`https://${other}/ answers HTTP ${r.status}`], description: 'Both the www and the bare domain serve pages.', why: 'Two addresses for the same site split cookies and search ranking and can confuse logins.', remediation: `Redirect ${other} to ${host} with a 301.` }));
    else checks.push(pass('www-redirect', 'dns', `${other} does not serve a separate copy`, { evidence: [loc ? `Redirects to ${loc}` : `HTTP ${r.status}`] }));
  } catch (e) {
    checks.push(na('www-redirect', 'dns', `${other}`, { description: e.code === 'dns_nxdomain' || e.code === 'dns_noaddr' ? `${other} is not set up, which is fine.` : e.message }));
  }

  /* email domain (separate section) */
  const mxs = mx ? mx.answers.filter(x => x.type === 15).map(x => x.data) : [];
  const spf = txt ? txtOf(txt).filter(s => /^v=spf1\b/i.test(s)) : [];
  const dm = dmarc ? txtOf(dmarc).filter(s => /^v=DMARC1/i.test(s)) : [];
  const nullMx = mxs.length === 1 && /^0\s+\.$/.test(mxs[0]);
  if (!mx || !txt) checks.push(notVerified('email-dns', 'email', 'Email DNS records', { description: 'The MX or TXT lookup failed.' }));
  else if (!mxs.length || nullMx) {
    if (spf.some(s => /-all\b/.test(s)) && dm.some(s => /p=reject/i.test(s))) checks.push(pass('email-spoof', 'email', `${apex} receives no mail and is protected against spoofing`, { evidence: [...spf, ...dm] }));
    else checks.push(issue('email-spoof', 'email', `${apex} receives no mail but is not locked against spoofing`, 'low', { evidence: [spf[0] || 'No SPF record', dm[0] || 'No DMARC record'], description: 'Domains that send no email should say so, so others can\u2019t send mail in their name.', remediation: 'Publish "v=spf1 -all" and "_dmarc TXT v=DMARC1; p=reject;".', references: [REF.spf, REF.dmarc] }));
  } else {
    checks.push(issue('mx', 'email', `${mxs.length} mail server${mxs.length > 1 ? 's' : ''} (MX)`, 'info', { evidence: mxs.slice(0, 5), description: 'For reference.' }));
    if (!spf.length) checks.push(issue('spf', 'email', 'No SPF record', 'medium', { description: `${apex} receives mail but publishes no SPF record.`, why: 'Without SPF, receivers can\u2019t check which servers may send as your domain; your mail is more likely to land in spam and spoofing is easier.', remediation: 'Publish one SPF record listing your mail providers, ending in ~all or -all.', references: [REF.spf] }));
    else if (spf.length > 1) checks.push(issue('spf', 'email', 'More than one SPF record', 'medium', { evidence: spf, description: 'Receivers treat multiple SPF records as an error (permerror), so SPF fails for all mail.', remediation: 'Merge them into a single record.', references: [REF.spf] }));
    else if (/[+]all\b/.test(spf[0])) checks.push(issue('spf', 'email', 'SPF allows every server (+all)', 'high', { evidence: spf, description: '+all authorises the whole internet to send as your domain.', remediation: 'Replace +all with ~all or -all.', references: [REF.spf] }));
    else if (/\?all\b/.test(spf[0]) || !/[~-]all\b|redirect=/.test(spf[0])) checks.push(issue('spf', 'email', 'SPF does not reject other senders', 'low', { evidence: spf, description: 'The record ends with ?all or has no all mechanism, so it does not tell receivers to distrust other servers.', remediation: 'End the record with ~all (soft fail) or -all (fail).', references: [REF.spf] }));
    else checks.push(pass('spf', 'email', 'SPF record is valid', { evidence: spf }));
    if (!dm.length) checks.push(issue('dmarc', 'email', 'No DMARC record', 'medium', { description: `_dmarc.${apex} has no DMARC policy.`, why: 'Without DMARC, spoofed mail from your domain is not rejected, and Gmail and Yahoo require DMARC from bulk senders.', remediation: 'Start with "v=DMARC1; p=none; rua=mailto:you@yourdomain" to collect reports, then move to quarantine or reject.', references: [REF.dmarc] }));
    else if (/p=none/i.test(dm[0])) checks.push(issue('dmarc', 'email', 'DMARC is in monitoring mode (p=none)', 'low', { evidence: dm, description: 'Failing mail is reported but still delivered.', remediation: 'Once reports show your real mail passes, move to p=quarantine, then p=reject.', references: [REF.dmarc] }));
    else checks.push(pass('dmarc', 'email', 'DMARC enforces a policy', { evidence: dm }));
    const dk = await Promise.all(DKIM_SELECTORS.map(s => q(`${s}._domainkey.${apex}`, 'TXT')));
    const found = DKIM_SELECTORS.filter((s, i) => dk[i] && txtOf(dk[i]).some(x => /p=/.test(x)) || dk[i] && dk[i].answers.some(x => x.type === 5));
    if (found.length) checks.push(pass('dkim', 'email', 'DKIM key found', { evidence: found.map(s => `${s}._domainkey`) }));
    else checks.push(notVerified('dkim', 'email', 'DKIM', { description: `No key at common selectors (${DKIM_SELECTORS.join(', ')}). DKIM may still be set up under another selector, which can\u2019t be listed from DNS.`, remediation: 'Read a message\u2019s DKIM-Signature header (s= tag) and check that selector with the Email Authentication tool.' }));
  }
  return { checks };
}
