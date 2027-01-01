/* Rate limiting with one Durable Object.
   Cloudflare's Rate Limiting binding was tried first; on this account it accepted calls but never refused
   one, so it gave no protection. A single Durable Object handles requests one at a time, so its fixed-window
   counters are exact. Counts live in memory only (no storage writes, nothing about visitors kept): if
   Cloudflare evicts the idle object the windows restart, which only ever errs towards allowing a scan.
   It also keeps the Spamhaus Intelligence API token (src/spamhaus.js): one login shared by the whole Worker,
   stored in the object's storage so an eviction doesn't cause a new login. That is the only thing stored.
   Keys are "start:<ip hash>", "target:<host>", "targetHour:<host>", "step:<ip hash>" and "tokenStep:<step>.<token signature>"; IPs are hashed before they get here. */
import { SiaTokenKeeper, SIA_DAILY } from './spamhaus.js';

export const LIMITS = {
  start: { limit: 4, period: 60 },     // new scans per visitor per minute
  target: { limit: 2, period: 60 },    // new scans of the same site per minute
  targetHour: { limit: 10, period: 3600 }, // and per hour: the scanner can't be used to hammer one site
  tokenStep: { limit: 2, period: 900 },    // each step at most twice per scan token (a retry), so a token can't be replayed as a proxy
  step: { limit: 30, period: 60 },     // follow-up steps per visitor per minute (a scan uses 4 or 5)
  daily: { limit: 3000, period: 86400 }, // all new scans per day: stays far below the Free plan's 100,000 requests
  ip: { limit: 20, period: 60 },        // IP diagnostics per visitor per minute
  ipDaily: { limit: 20000, period: 86400 }, // all IP lookups per day
  rep: { limit: 15, period: 60 },       // blacklist checks per visitor per minute
  repDaily: { limit: 10000, period: 86400 }, // all blacklist checks per day
  li: { limit: 6, period: 60 },         // LinkedIn course lookups per visitor per minute
  liDaily: { limit: 800, period: 86400 }, // all LinkedIn course lookups per day (cached results do not reach LinkedIn)
  siaDaily: { limit: SIA_DAILY, period: 86400 } // Spamhaus Intelligence API queries per day (monthly quota)
};

export class Limiter {
  constructor(state, env) { this.state = state; this.counts = new Map(); this.sia = new SiaTokenKeeper(state, env); }
  async fetch(req) {
    if (new URL(req.url).pathname === '/sia-token') return Response.json(await this.sia.get(await req.json().catch(() => ({}))));
    const { checks } = await req.json();
    const now = Date.now();
    const keys = [];
    for (const c of checks) {
      const rule = LIMITS[c.rule]; if (!rule) continue;
      const k = `${c.rule}:${c.key}:${Math.floor(now / (rule.period * 1000))}`;
      if ((this.counts.get(k) || 0) >= rule.limit) return Response.json({ ok: false, rule: c.rule });
      keys.push(k);
    }
    for (const k of keys) this.counts.set(k, (this.counts.get(k) || 0) + 1);
    if (this.counts.size > 20000) {   // drop windows that have ended
      for (const k of this.counts.keys()) {
        const [rule, , w] = k.split(':'); const p = LIMITS[rule].period * 1000;
        if ((Number(w) + 1) * p < now) this.counts.delete(k);
      }
    }
    return Response.json({ ok: true });
  }
}

/* checks: [{rule, key}] counted together: all or nothing. Returns the rule that refused, or null.
   If the limiter itself fails, the request is allowed (fail open) so an outage never blocks the tool. */
export async function overLimit(env, checks) {
  if (!env.LIMITER) return null;
  try {
    const stub = env.LIMITER.get(env.LIMITER.idFromName('global'));
    const r = await stub.fetch('https://limiter/check', { method: 'POST', body: JSON.stringify({ checks }) });
    const j = await r.json();
    return j.ok ? null : j.rule;
  } catch { return null; }
}
