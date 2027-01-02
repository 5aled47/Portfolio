/* Rate limiting with one Durable Object (the same design as the security scanner's Worker).
   A single object handles requests one at a time, so its fixed-window counters are exact. Counts live in
   memory only: nothing about visitors is written anywhere. If Cloudflare evicts the idle object the windows
   restart, which only ever errs towards allowing a request. Keys are "<rule>:<ip hash or 'all'>:<window>";
   IPs are hashed before they get here. */

export class Limiter {
  constructor(state) { this.state = state; this.counts = new Map(); }
  async fetch(req) {
    const { checks, peek } = await req.json();
    const now = Date.now();
    const keys = [];
    for (const c of checks) {
      if (!(c.limit > 0) || !(c.period > 0)) continue;
      const k = `${c.rule}:${c.key}:${c.period}:${Math.floor(now / (c.period * 1000))}`;
      if ((this.counts.get(k) || 0) >= c.limit) return Response.json({ ok: false, rule: c.rule });
      keys.push(k);
    }
    if (!peek) for (const k of keys) this.counts.set(k, (this.counts.get(k) || 0) + 1);
    if (this.counts.size > 20000) {   // drop windows that have ended
      for (const k of this.counts.keys()) {
        const p = k.split(':'); const period = Number(p[p.length - 2]) * 1000;
        if ((Number(p[p.length - 1]) + 1) * period < now) this.counts.delete(k);
      }
    }
    return Response.json({ ok: true });
  }
}

/* checks: [{rule, key, limit, period}] counted together: all or nothing. Returns the rule that refused,
   or null. If the limiter itself fails, the request is allowed (fail open) so an outage never blocks the chat;
   the provider's own quota still applies. */
export async function overLimit(env, checks) {
  if (!env.LIMITER) return null;
  try {
    const stub = env.LIMITER.get(env.LIMITER.idFromName('global'));
    const r = await stub.fetch('https://limiter/check', { method: 'POST', body: JSON.stringify({ checks }) });
    const j = await r.json();
    return j.ok ? null : j.rule;
  } catch { return null; }
}
