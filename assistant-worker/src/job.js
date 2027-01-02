/* Job-description match: the model classifies each requirement; this file checks the evidence it cites
   and calculates the score. The model never produces the number. */

export const SCORE_VERSION = '1.0';
export const CATEGORIES = {
  technical: { label: 'Technical and functional skills', weight: 30 },
  experience: { label: 'Relevant professional experience', weight: 25 },
  leadership: { label: 'Leadership and responsibilities', weight: 20 },
  education: { label: 'Education and certifications', weight: 10 },
  industry: { label: 'Industry and context', weight: 10 },
  languages: { label: 'Languages and other requirements', weight: 5 }
};
export const LEVELS = { strong: 100, good: 75, partial: 50, weak: 25, none: 0 };   // unknown: not scored
const MATCHES = ['strong', 'good', 'partial', 'weak', 'none', 'unknown'];

export const JOB_SCHEMA = {
  type: 'object',
  properties: {
    role: { type: 'string', description: 'Job title as written in the description, or empty' },
    requirements: {
      type: 'array',
      maxItems: 25,
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          category: { type: 'string', enum: [...Object.keys(CATEGORIES), 'other'] },
          mandatory: { type: 'boolean' },
          match: { type: 'string', enum: MATCHES },
          evidence: {
            type: 'array', maxItems: 2,
            items: { type: 'object', properties: { source: { type: 'string' }, claim: { type: 'string' } }, required: ['source', 'claim'] }
          },
          note: { type: 'string' }
        },
        required: ['text', 'category', 'mandatory', 'match', 'evidence']
      }
    },
    strengths: { type: 'array', maxItems: 4, items: { type: 'string' } },
    gaps: { type: 'array', maxItems: 4, items: { type: 'string' } },
    summary: { type: 'string' }
  },
  required: ['requirements', 'strengths', 'gaps', 'summary']
};

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/* Cleans the model's answer: unknown categories and levels are normalised, evidence that cites a source
   that doesn't exist is dropped, and a positive match left with no valid evidence becomes "unknown". */
export function validate(raw, pack) {
  const ids = new Map(pack.sections.map(s => [s.id, s]));
  const reqs = [];
  for (const item of Array.isArray(raw?.requirements) ? raw.requirements.slice(0, 25) : []) {
    // Some models rename fields or return bare strings: map the common variants, drop anything else.
    const r = typeof item === 'string' ? { text: item } : item || {};
    const text = str(r.text ?? r.requirement ?? r.name ?? r.description, 240); if (!text) continue;
    const cat = String(r.category ?? '').toLowerCase();
    let category = CATEGORIES[cat] ? cat : 'industry';
    const lvl = String(r.match ?? r.level ?? r.match_level ?? '').toLowerCase();
    let match = MATCHES.includes(lvl) ? lvl : 'unknown';
    if (typeof r.mandatory !== 'boolean' && typeof r.required === 'boolean') r.mandatory = r.required;
    const evidence = [];
    for (const e of Array.isArray(r?.evidence) ? r.evidence.slice(0, 2) : []) {
      const src = str(e?.source, 20).replace(/[[\]]/g, '').toUpperCase();
      const claim = str(e?.claim, 280); if (!claim) continue;
      if (src === 'PROFILE') evidence.push({ source: 'PROFILE', claim });
      else if (ids.has(src)) { const s = ids.get(src); evidence.push({ source: src, claim, title: s.title, url: s.url }); }
    }
    let note = str(r?.note, 240);
    if (match !== 'none' && match !== 'unknown' && !evidence.length) { match = 'unknown'; note = note || 'No published source supports this.'; }
    if (match === 'none' || match === 'unknown') evidence.length = 0;
    reqs.push({ text, category, mandatory: r?.mandatory === true, match, evidence, note });
  }
  return {
    role: str(raw?.role, 120),
    requirements: reqs,
    strengths: (Array.isArray(raw?.strengths) ? raw.strengths : []).map(s => str(s, 300)).filter(Boolean).slice(0, 4),
    gaps: (Array.isArray(raw?.gaps) ? raw.gaps : []).map(s => str(s, 300)).filter(Boolean).slice(0, 4),
    summary: str(raw?.summary, 600)
  };
}

/* Score = category-weighted average of requirement evidence scores (mandatory requirements count double
   inside their category). Categories with no scored requirement are left out and the weights re-normalised.
   "unknown" requirements are not scored; they are reported as unverified, and coverage says how much of the
   job could be assessed. */
export function score(result) {
  const byCat = {};
  for (const r of result.requirements) {
    if (r.match === 'unknown') continue;
    const c = byCat[r.category] ||= { sum: 0, w: 0, n: 0 };
    const w = r.mandatory ? 2 : 1;
    c.sum += w * LEVELS[r.match]; c.w += w; c.n++;
  }
  let total = 0, wsum = 0;
  const categories = [];
  for (const [id, def] of Object.entries(CATEGORIES)) {
    const c = byCat[id];
    if (!c) continue;
    const s = c.sum / c.w;
    categories.push({ id, label: def.label, weight: def.weight, score: Math.round(s), scored: c.n });
    total += def.weight * s; wsum += def.weight;
  }
  const mand = result.requirements.filter(r => r.mandatory);
  const count = m => mand.filter(r => m.includes(r.match)).length;
  const scored = result.requirements.filter(r => r.match !== 'unknown').length;
  return {
    score: wsum ? Math.round(total / wsum) : null,
    scoreVersion: SCORE_VERSION,
    coverage: result.requirements.length ? Math.round(100 * scored / result.requirements.length) : 0,
    categories,
    mandatory: { total: mand.length, met: count(['strong', 'good']), partial: count(['partial', 'weak']), notMet: count(['none']), unverified: count(['unknown']) }
  };
}
