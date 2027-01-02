/* The job-match scoring as it was up to version 1.0 (copied unchanged from src/job.js before 2.0), kept only
   so the regression test can show the old and new calculations side by side. Not used by the Worker. */
const SCORE_VERSION = '1.0';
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
