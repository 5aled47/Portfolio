/* Domain and IP blacklist (reputation) checks, shared by:
     POST /v1/reputation {domain, mode: 'web'|'mail'}   Domain Registration Lookup, Email Authentication Checker
     the WordPress scanner's "reputation" step            (findings built by reputationFindings below)
     POST /v1/ip                                           IP Diagnostics (checkIPs on one address)
   Everything is a DNS question asked over Cloudflare's DNS-over-HTTPS; no site is fetched.

   Providers were chosen because they answer queries sent through a public resolver and allow free,
   low-volume use (checked December 2026):
     IP lists     SpamCop, PSBL, Mailspike, UCEPROTECT Level 1, GBUdb Truncate, DroneBL, NordSpam
     Domain       Cloudflare's malware and phishing filter (security.cloudflare-dns.com, answers 0.0.0.0
                  for blocked names), NordSpam DBL
     Optional     Spamhaus ZEN and DBL through Data Query Service (secret SPAMHAUS_DQS_KEY, free account,
                  non-commercial terms), or Spamhaus XBL/CSS/BCL and DBL through the Intelligence API (secrets
                  SPAMHAUS_SIA_USERNAME and SPAMHAUS_SIA_PASSWORD, see spamhaus.js); Google Safe Browsing (secret GSB_API_KEY, non-commercial terms)
   Not used: Spamhaus without a DQS key, SURBL and URIBL (they refuse public resolvers and say so with
   special answers: a naive check reads those as "listed" or, through Google's resolver, as "clean"),
   Barracuda (its terms require registering your own DNS servers), SORBS (shut down).

   Safety rules:
     - DNSBL queries go to one resolver only, never falling back to another: a resolver a list refuses can
       answer "does not exist", which would look clean.
     - Each list must pass its own published test entry before its answers count (cached per isolate).
     - Answers outside 127.0.0.0/8, refusal codes (127.255.255.x) and failures are "unavailable", never clean.
     - Private and reserved addresses are never sent to a list. Addresses of CDNs are skipped: a CDN edge
       address is shared by thousands of sites, so its reputation says nothing about this one. */
import { isPublicIPv4, isPublicIPv6, ScanError, parseTarget, apexOf } from './net.js';
import { classify, parseIP } from './ip.js';
import { pass, issue, warn, notVerified, na } from './findings.js';
import { siaEnabled, siaIP, siaDomain } from './spamhaus.js';

const CF_DOH = 'https://cloudflare-dns.com/dns-query';
const CF_SECURITY = 'https://security.cloudflare-dns.com/dns-query';
const TTL_RESULT = 15 * 60 * 1000, TTL_SELFTEST = 30 * 60 * 1000;
const memo = new Map();

/* ---------- providers ---------- */
/* major: a listing on its own is likely to cause delivery problems. minor: smaller or aggressive lists,
   shown as warnings. {ip} in links is replaced by the address. */
export const IP_LISTS = [
  { id: 'spamcop', name: 'SpamCop', zone: 'bl.spamcop.net', major: true, about: 'Addresses reported by recipients as sending spam. Listings expire on their own about 24 hours after the reports stop.', delist: 'https://www.spamcop.net/w3m?action=checkblock&ip={ip}' },
  { id: 'psbl', name: 'PSBL', zone: 'psbl.surriel.com', major: false, about: 'Passive Spam Block List: addresses seen sending to spam traps. Self-service removal.', delist: 'https://psbl.org/listing?ip={ip}' },
  { id: 'mailspike', name: 'Mailspike', zone: 'bl.mailspike.net', major: true, about: 'Reputation built from live mail traffic. Listings fade as the address sends clean mail again.', delist: 'https://mailspike.org/iplookup.html' },
  { id: 'uceprotect1', name: 'UCEPROTECT Level 1', zone: 'dnsbl-1.uceprotect.net', major: false, about: 'An aggressive list of single addresses seen at spam traps. Few large providers use it; listings expire after 7 days without new hits.', delist: 'https://www.uceprotect.net/en/rblcheck.php' },
  { id: 'gbudb', name: 'GBUdb Truncate', zone: 'truncate.gbudb.net', major: false, about: 'Addresses with a sustained bad record across the GBUdb sensor network.', delist: 'https://www.gbudb.com/truncate/' },
  { id: 'dronebl', name: 'DroneBL', zone: 'dnsbl.dronebl.org', major: true, about: 'Compromised machines, open proxies and botnet drones rather than spam.', delist: 'https://dronebl.org/lookup?ip={ip}', codes: { 3: 'IRC drone', 5: 'bottler', 6: 'unknown spambot or drone', 7: 'DDoS drone', 8: 'SOCKS proxy', 9: 'HTTP proxy', 10: 'proxy chain', 11: 'web page proxy', 13: 'brute-force attacker', 14: 'open Wingate proxy', 15: 'compromised router or gateway', 16: 'autorooting worm', 17: 'botnet IP', 18: 'DNS or MX on IRC', 19: 'abused VPN service' } },
  { id: 'nordspam', name: 'NordSpam', zone: 'bl.nordspam.com', major: false, about: 'Addresses seen sending spam, run by a Nordic anti-spam group.', delist: 'https://www.nordspam.com/' }
];
const ZEN_CODES = { 2: 'SBL: spam source or spam operation', 3: 'CSS: snowshoe spam', 4: 'XBL: compromised or infected machine', 5: 'XBL: compromised or infected machine', 6: 'XBL: compromised or infected machine', 7: 'XBL: compromised or infected machine', 9: 'DROP: hijacked or criminal network', 10: 'PBL: end-user address that should not send mail directly', 11: 'PBL: end-user address that should not send mail directly' };
const DBL_CODES = { 2: 'spam domain', 4: 'phishing domain', 5: 'malware domain', 6: 'botnet command and control domain', 102: 'abused legitimate domain (spam)', 103: 'abused legitimate domain (redirector or URL shortener)', 104: 'abused legitimate domain (phishing)', 105: 'abused legitimate domain (malware)', 106: 'abused legitimate domain (botnet C&C)' };

function spamhausZen(key) {
  return { id: 'spamhaus-zen', name: 'Spamhaus ZEN', zone: key + '.zen.dq.spamhaus.net', label: 'zen.dq.spamhaus.net', major: true, v6: true,
    about: 'Spamhaus SBL, CSS, XBL and PBL combined, the most widely used email blocklist.', delist: 'https://check.spamhaus.org/', codes: ZEN_CODES };
}

/* ---------- DNS (one resolver, no fallback) ---------- */
async function ask(ctx, base, name, type = 'A') {
  ctx.spend(1);
  const r = await ctx.fetchImpl(`${base}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('DNS HTTP ' + r.status);
  const j = await r.json();
  return { status: j.Status, answers: (j.Answer || []).map(a => ({ type: a.type, data: String(a.data) })), comments: (j.Comment || []).map(String) };
}
/* caches the promise, so parallel callers share one request; a failed request is not kept */
function remember(key, ttl, fn) {
  const m = memo.get(key);
  if (m && Date.now() - m.at < ttl) return m.p;
  if (memo.size > 5000) memo.clear();
  const p = Promise.resolve().then(fn);
  memo.set(key, { at: Date.now(), p });
  p.catch(() => { if (memo.get(key) && memo.get(key).p === p) memo.delete(key); });
  return p;
}

/* reads a DNSBL answer: listed (127.x codes), clean (NXDOMAIN, or no address), or unavailable */
function readAnswer(r) {
  if (r.status === 3) return { state: 'clean' };
  if (r.status !== 0) return { state: 'unavailable', why: 'the list\u2019s servers didn\u2019t answer (DNS status ' + r.status + ')' };
  const a = r.answers.filter(x => x.type === 1).map(x => x.data);
  if (!a.length) return { state: 'clean' };
  if (a.some(x => /^127\.255\.255\.\d+$/.test(x))) return { state: 'unavailable', why: 'the list refused the query (it blocks public DNS resolvers)' };
  if (!a.every(x => /^127\.\d+\.\d+\.\d+$/.test(x))) return { state: 'unavailable', why: 'the answer wasn\u2019t a blocklist code' };
  return { state: 'listed', codes: a };
}

/* A list only counts if its published test entry (127.0.0.2, or a test domain) comes back listed. */
function selfTest(ctx, zone, testName) {
  return remember('selftest:' + zone, TTL_SELFTEST, async () => {
    try { return readAnswer(await ask(ctx, CF_DOH, testName + '.' + zone)).state === 'listed'; }
    catch (e) { if (e instanceof ScanError) throw e; return false; }
  });
}

const rev4 = ip => ip.split('.').reverse().join('.');
function rev6(words) { return words.map(w => w.toString(16).padStart(4, '0')).join('').split('').reverse().join('.'); }

async function queryList(ctx, list, p) {
  const name = (p.version === 4 ? rev4(p.ip) : rev6(p.words)) + '.' + list.zone;
  const shown = (p.version === 4 ? rev4(p.ip) : '\u2026') + '.' + (list.label || list.zone);
  const base = { id: list.id, name: list.name, major: !!list.major, about: list.about, delist: list.delist && list.delist.replace('{ip}', encodeURIComponent(p.ip)), query: shown };
  if (p.version === 6 && !list.v6) return { ...base, state: 'na', detail: 'Only lists IPv4 addresses.' };
  try {
    if (!await selfTest(ctx, list.zone, '2.0.0.127')) return { ...base, state: 'unavailable', detail: 'The list didn\u2019t pass its own test query, so its answers can\u2019t be trusted right now.' };
    const r = await remember('q:' + name, TTL_RESULT, async () => readAnswer(await ask(ctx, CF_DOH, name)));
    if (r.state === 'listed') {
      const reasons = [...new Set(r.codes.map(c => list.codes && list.codes[Number(c.split('.')[3])]).filter(Boolean))];
      const pblOnly = list.id === 'spamhaus-zen' && r.codes.every(c => /\.1[01]$/.test(c));
      return { ...base, state: pblOnly ? 'policy' : 'listed', codes: r.codes, detail: reasons.length ? reasons.join('; ') : 'Listed (' + r.codes.join(', ') + ').' };
    }
    return { ...base, state: r.state, detail: r.state === 'clean' ? 'Not listed.' : 'Unable to check: ' + r.why + '.' };
  } catch (e) {
    if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e;
    return { ...base, state: 'unavailable', detail: 'Unable to check: the lookup failed.' };
  }
}

/* ---------- IP reputation ---------- */
export async function checkIP(ctx, ip, env = {}) {
  const p = typeof ip === 'string' ? parseIP(ip) : ip;
  if (!p.public) return { ip: p.ip, version: p.version, skipped: 'private', results: [] };
  const lists = [...(env.SPAMHAUS_DQS_KEY ? [spamhausZen(env.SPAMHAUS_DQS_KEY)] : []), ...IP_LISTS];
  const jobs = lists.map(l => queryList(ctx, l, p));
  if (!env.SPAMHAUS_DQS_KEY && siaEnabled(env)) jobs.unshift(siaIP(ctx, p, env));
  const results = await Promise.all(jobs);
  return { ip: p.ip, version: p.version, results };
}

/* ---------- domain reputation ---------- */
async function cloudflareFilter(ctx, host) {
  const base = { id: 'cloudflare-security', name: 'Cloudflare malware & phishing filter', kind: 'threat', major: true,
    about: 'The 1.1.1.2 resolver refuses names Cloudflare\u2019s threat intelligence classes as malware or phishing.', delist: 'https://radar.cloudflare.com/domains/feedback/' + encodeURIComponent(host), info: 'https://radar.cloudflare.com/domains/domain/' + encodeURIComponent(host), query: host + ' A @ security.cloudflare-dns.com' };
  try {
    const [f, plain] = await Promise.all([
      remember('cfsec:' + host, TTL_RESULT, () => ask(ctx, CF_SECURITY, host)),
      remember('cfplain:' + host, TTL_RESULT, () => ask(ctx, CF_DOH, host))
    ]);
    const a = f.answers.filter(x => x.type === 1).map(x => x.data);
    const ede = f.comments.find(c => /EDE\((15|16|17)\)/.test(c));
    if (a.includes('0.0.0.0') || ede) return { ...base, state: 'listed', detail: 'Blocked as malware or phishing' + (ede ? ' (' + ede + ')' : '') + '.', codes: a };
    if (f.status === 3 && plain.status === 3) return { ...base, state: 'na', detail: 'The name doesn\u2019t resolve, so there is nothing to filter.' };
    if (f.status !== 0 && f.status !== 3) return { ...base, state: 'unavailable', detail: 'Unable to check: DNS status ' + f.status + '.' };
    return { ...base, state: 'clean', detail: 'Not blocked.' };
  } catch (e) {
    if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e;
    return { ...base, state: 'unavailable', detail: 'Unable to check: the lookup failed.' };
  }
}
async function domainList(ctx, list, apex) {
  const base = { id: list.id, name: list.name, kind: list.kind, major: !!list.major, about: list.about, delist: list.delist, info: list.info && list.info.replace('{d}', encodeURIComponent(apex)), query: apex + '.' + (list.label || list.zone) };
  try {
    if (!await selfTest(ctx, list.zone, list.test)) return { ...base, state: 'unavailable', detail: 'The list didn\u2019t pass its own test query, so its answers can\u2019t be trusted right now.' };
    const r = await remember('q:' + apex + '.' + list.zone, TTL_RESULT, async () => readAnswer(await ask(ctx, CF_DOH, apex + '.' + list.zone)));
    if (r.state !== 'listed') return { ...base, state: r.state, detail: r.state === 'clean' ? 'Not listed.' : 'Unable to check: ' + r.why + '.' };
    const nums = r.codes.map(c => Number(c.split('.')[3]));
    const reasons = [...new Set(nums.map(n => list.codes && list.codes[n]).filter(Boolean))];
    const threat = list.id === 'spamhaus-dbl' && nums.some(n => [4, 5, 6, 104, 105, 106].includes(n));
    return { ...base, kind: threat ? 'threat' : base.kind, state: 'listed', codes: r.codes, detail: reasons.length ? reasons.join('; ') : 'Listed (' + r.codes.join(', ') + ').' };
  } catch (e) {
    if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e;
    return { ...base, state: 'unavailable', detail: 'Unable to check: the lookup failed.' };
  }
}
async function safeBrowsing(ctx, host, key) {
  const base = { id: 'google-safe-browsing', name: 'Google Safe Browsing', kind: 'threat', major: true, about: 'Google\u2019s list of unsafe web resources. Advisory provided by Google.',
    info: 'https://transparencyreport.google.com/safe-browsing/search?url=' + encodeURIComponent(host), delist: 'https://developers.google.com/search/docs/monitor-debug/security/malware', query: 'threatMatches:find http(s)://' + host + '/' };
  try {
    ctx.spend(1);
    const r = await ctx.fetchImpl('https://safebrowsing.googleapis.com/v4/threatMatches:find?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ client: { clientId: 'khaledbarbar-toolkit', clientVersion: '1.0' }, threatInfo: { threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'], platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url: 'http://' + host + '/' }, { url: 'https://' + host + '/' }] } })
    });
    if (!r.ok) return { ...base, state: 'unavailable', detail: 'Unable to check: the service answered HTTP ' + r.status + '.' };
    const j = await r.json();
    const types = [...new Set((j.matches || []).map(m => String(m.threatType).toLowerCase().replace(/_/g, ' ')))];
    return types.length ? { ...base, state: 'listed', detail: 'Flagged: ' + types.join(', ') + '.' } : { ...base, state: 'clean', detail: 'Not flagged.' };
  } catch (e) {
    if (e instanceof ScanError && !['budget', 'deadline'].includes(e.code)) throw e;
    return { ...base, state: 'unavailable', detail: 'Unable to check: the request failed.' };
  }
}

export async function checkDomain(ctx, host, env = {}) {
  const apex = apexOf(host);
  const lists = [{ id: 'nordspam-dbl', name: 'NordSpam DBL', kind: 'spam', zone: 'dbl.nordspam.com', test: 'test', about: 'Domains seen in spam messages.', delist: 'https://www.nordspam.com/' }];
  if (env.SPAMHAUS_DQS_KEY) lists.unshift({ id: 'spamhaus-dbl', name: 'Spamhaus DBL', kind: 'spam', major: true, zone: env.SPAMHAUS_DQS_KEY + '.dbl.dq.spamhaus.net', label: 'dbl.dq.spamhaus.net', test: 'dbltest.com', codes: DBL_CODES,
    about: 'Domains found in spam, phishing and malware, the most widely used domain blocklist.', delist: 'https://check.spamhaus.org/', info: 'https://check.spamhaus.org/results/?query={d}' });
  const jobs = [cloudflareFilter(ctx, host), ...lists.map(l => domainList(ctx, l, apex))];
  if (!env.SPAMHAUS_DQS_KEY && siaEnabled(env)) jobs.splice(1, 0, siaDomain(ctx, apex, env));
  if (env.GSB_API_KEY) jobs.push(safeBrowsing(ctx, host, env.GSB_API_KEY));
  return { name: host, apex, results: await Promise.all(jobs) };
}

/* What wasn't checked and why: shown with every result, so nobody reads the report as complete coverage. */
export function notChecked(env = {}) {
  const out = [];
  if (!env.SPAMHAUS_DQS_KEY && siaEnabled(env)) out.push({ name: 'Spamhaus SBL and PBL', why: 'not part of the Spamhaus Intelligence API' });
  else if (!env.SPAMHAUS_DQS_KEY) out.push({ name: 'Spamhaus (ZEN, DBL)', why: 'refuses queries from public DNS resolvers; needs a Spamhaus account' });
  out.push({ name: 'SURBL and URIBL', why: 'refuse queries from public DNS resolvers' });
  if (!env.GSB_API_KEY) out.push({ name: 'Google Safe Browsing', why: 'needs an API key' });
  out.push({ name: 'Barracuda (BRBL)', why: 'its terms require registering your own DNS servers' });
  out.push({ name: 'Microsoft, Gmail and Yahoo', why: 'keep their own private reputation data' });
  return out;
}

/* ---------- full check for a domain ---------- */
const MAX_IPS = { web: 2, mail: 3 };

async function addrs(ctx, host, want6 = true) {
  const [a, aaaa] = await Promise.all([ask(ctx, CF_DOH, host, 'A').catch(() => null), want6 ? ask(ctx, CF_DOH, host, 'AAAA').catch(() => null) : null]);
  return { v4: a ? a.answers.filter(x => x.type === 1).map(x => x.data) : [], v6: aaaa ? aaaa.answers.filter(x => x.type === 28).map(x => x.data) : [], ok: !!(a || aaaa) };
}

export async function reputation(ctx, { domain, mode }, env = {}) {
  const host = parseTarget(domain).hostname;
  mode = mode === 'mail' ? 'mail' : 'web';
  const out = { domain: null, mode, ips: [], notChecked: notChecked(env), checkedAt: new Date().toISOString() };
  const domainP = checkDomain(ctx, host, env);

  /* which addresses: the site's own (web) or its mail servers' (mail) */
  const targets = [];   /* {ip, host, role} */
  if (mode === 'mail') {
    const [mx, txt] = await Promise.all([ask(ctx, CF_DOH, host, 'MX').catch(() => null), ask(ctx, CF_DOH, host, 'TXT').catch(() => null)]);
    /* single sending addresses named in SPF (ip4:a.b.c.d or /32); ranges and includes are not expanded */
    const spf = txt ? txt.answers.filter(x => x.type === 16).map(x => x.data.replace(/^"|"$/g, '').replace(/"\s*"/g, '')).find(t => /^v=spf1\b/i.test(t)) : null;
    if (spf) for (const m of spf.matchAll(/\bip4:(\d{1,3}(?:\.\d{1,3}){3})(?:\/32)?(?=\s|$)/gi)) targets.push({ ip: m[1], host: 'SPF record', role: 'spf' });
    const hosts = mx ? mx.answers.filter(x => x.type === 15).map(x => x.data.split(/\s+/)).sort((x, y) => Number(x[0]) - Number(y[0])).map(x => (x[1] || '').replace(/\.$/, '').toLowerCase()).filter(h => h && h !== '.' && h.length < 254).slice(0, 3) : [];
    out.mxHosts = hosts;
    if (!mx) out.ipError = 'The MX lookup failed.';
    else if (!hosts.length) out.noMx = true;
    /* IPv6 is only looked up when a list can check it (Spamhaus through DQS) */
    const resolved = await Promise.all(hosts.map(h => addrs(ctx, h, !!env.SPAMHAUS_DQS_KEY).then(r => ({ h, r }))));
    /* round-robin: the first address of each mail server, then the SPF addresses, then the rest */
    const queues = [...resolved.map(({ h, r }) => [...r.v4, ...r.v6.slice(0, 1)].map(ip => ({ ip, host: h, role: 'mail' }))), targets.splice(0)];
    while (queues.some(q => q.length)) for (const q of queues) if (q.length) targets.push(q.shift());
  } else {
    const r = await addrs(ctx, host);
    if (!r.ok) out.ipError = 'The address lookup failed.';
    for (const ip of [...r.v4, ...r.v6.slice(0, 1)]) targets.push({ ip, host, role: 'web' });
  }

  /* de-duplicate, skip private and CDN addresses, cap the number checked */
  const seen = new Set(); let checked = 0;
  const jobs = [];
  for (const t of targets) {
    let p; try { p = parseIP(t.ip); } catch { continue; }
    if (seen.has(p.ip)) continue; seen.add(p.ip);
    if (!p.public) { out.ips.push({ ip: p.ip, version: p.version, host: t.host, role: t.role, skipped: 'private', results: [] }); continue; }
    const cls = mode === 'web' ? await classify(ctx, p, null).catch(() => null) : null;   /* mail servers don't sit behind CDNs */
    if (cls && cls.type === 'cdn' && cls.confidence === 'confirmed') { out.ips.push({ ip: p.ip, version: p.version, host: t.host, role: t.role, skipped: 'cdn', provider: cls.provider, results: [] }); continue; }
    if (p.version === 6 && !env.SPAMHAUS_DQS_KEY) { out.ips.push({ ip: p.ip, version: 6, host: t.host, role: t.role, skipped: 'ipv6', results: [] }); continue; }
    if (checked >= MAX_IPS[mode]) { out.ips.push({ ip: p.ip, version: p.version, host: t.host, role: t.role, skipped: 'limit', results: [] }); continue; }
    checked++;
    jobs.push(checkIP(ctx, p, env).then(r => ({ ...r, host: t.host, role: t.role })));
  }
  out.ips.push(...await Promise.all(jobs));
  out.ips.sort((a, b) => (a.skipped ? 1 : 0) - (b.skipped ? 1 : 0));
  out.domain = await domainP;
  return out;
}

/* ---------- WordPress scanner findings ---------- */
const listedOn = rs => rs.filter(r => r.state === 'listed');
const ev = rs => rs.map(r => `${r.name}: ${r.state === 'clean' ? 'not listed' : r.state === 'na' ? 'not applicable' : r.state === 'unavailable' ? 'unable to check' : r.state === 'policy' ? 'policy listing' : 'LISTED'}${r.state === 'listed' || r.state === 'policy' ? ' (' + r.detail.replace(/\.$/, '') + ')' : ''}`);

export function reputationFindings(rep) {
  const checks = [], d = rep.domain;
  const answered = d.results.filter(r => r.state === 'listed' || r.state === 'clean');
  const threats = listedOn(d.results).filter(r => r.kind === 'threat'), spam = listedOn(d.results).filter(r => r.kind !== 'threat');
  const refs = rs => rs.filter(r => r.delist).map(r => ({ t: r.name + ': details and removal', u: r.delist }));
  if (threats.length) checks.push(issue('rep-domain-threat', 'reputation', `${d.name} is flagged as malware or phishing`, 'high', { confidence: 'confirmed', evidence: ev(d.results),
    description: `Flagged by ${threats.map(r => r.name).join(' and ')}: ${threats.map(r => r.detail).join(' ')}`,
    why: 'Browsers, DNS filters and security products block flagged sites, and a flag usually means the site was compromised and is serving malicious content right now.',
    remediation: 'Look for injected code, unknown admin users, recently changed files and malicious redirects; clean the site and update everything; then ask each list to review the site.', references: refs(threats) }));
  if (spam.length) checks.push(issue('rep-domain-spam', 'reputation', `${d.name} is on a spam domain blocklist`, 'medium', { confidence: 'confirmed', evidence: ev(d.results),
    description: `Listed on ${spam.map(r => r.name).join(' and ')}.`, why: 'Mail that mentions or comes from a listed domain is likely to be filtered as spam.',
    remediation: 'Find out what was sent (a compromised form, account or newsletter list), stop it, then request removal.', references: refs(spam) }));
  if (!threats.length && !spam.length) {
    if (answered.length) checks.push(pass('rep-domain', 'reputation', `${d.name} is not on the domain blocklists checked`, { evidence: ev(d.results), description: `Checked: ${answered.map(r => r.name).join(', ')}. Other lists exist; see "not checked".` }));
    else checks.push(notVerified('rep-domain', 'reputation', 'Domain blocklists', { evidence: ev(d.results), description: 'None of the domain blocklists could be checked.' }));
  }
  for (const x of rep.ips) {
    if (x.skipped === 'cdn') { checks.push(na('rep-ip-' + x.ip, 'reputation', `${x.ip} (${x.provider})`, { description: `This address belongs to ${x.provider}, a CDN shared by many sites, so its reputation says nothing about this site.` })); continue; }
    if (x.skipped) continue;
    const L = listedOn(x.results), major = L.filter(r => r.major), ok = x.results.filter(r => r.state === 'clean' || r.state === 'listed' || r.state === 'policy');
    if (L.length) checks.push(warn('rep-ip-' + x.ip, 'reputation', `The site\u2019s address ${x.ip} is on ${L.length} IP blocklist${L.length > 1 ? 's' : ''}`, major.length ? 'medium' : 'low', { confidence: 'confirmed', evidence: ev(x.results),
      description: `Listed on ${L.map(r => r.name).join(', ')}. ${L.map(r => r.detail).join(' ')}`,
      why: 'IP blocklists mostly affect email: mail sent from this server (contact forms, password resets, WooCommerce receipts) may be rejected. On shared hosting another customer may have caused the listing.',
      remediation: 'Send site mail through an authenticated mail service (SMTP relay) instead of the web server, check the server for spam-sending scripts, and ask your host about the listing.', references: refs(L) }));
    else if (ok.length) checks.push(pass('rep-ip-' + x.ip, 'reputation', `The site\u2019s address ${x.ip} is not on the IP blocklists checked`, { evidence: ev(x.results) }));
    else checks.push(notVerified('rep-ip-' + x.ip, 'reputation', `IP blocklists for ${x.ip}`, { evidence: ev(x.results), description: 'None of the IP blocklists could be checked.' }));
  }
  return checks;
}
