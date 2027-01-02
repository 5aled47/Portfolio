/* Criterion Career Fit: the job-description assessment behind Bolt's "Match a job description".
   Split of work:
     - the model extracts the employer's requirements (with a short excerpt), proposes a category, an
       importance and an evidence classification for each, cites the sources, and writes the summary,
       strengths, points to verify and recruiter questions;
     - this file checks all of it (excerpts must appear in the job description, cited sources must exist and
       actually contain the claim, a positive classification or a confirmed gap needs valid evidence) and then
       calculates every number in the report: category scores, the overall score, evidence coverage,
       extraction coverage, the must-have summary, the critical-requirement status, the recommendation and
       the separate role alignment. The model never produces a number.
   Same requirements + same classifications + same weights = same result, always (no randomness, no dates). */

export const SCORE_VERSION = '2.0';

/* Baseline weights, fixed (they total 100). A category the job doesn't ask about is N/A: its weight is
   shared out proportionally among the categories that can be scored. */
export const CATEGORIES = {
  technical: { label: 'Core technical and functional capabilities', weight: 30 },
  experience: { label: 'Relevant experience, seniority and scope', weight: 25 },
  leadership: { label: 'Ownership, leadership and measurable outcomes', weight: 20 },
  industry: { label: 'Industry and domain relevance', weight: 10 },
  education: { label: 'Education, certifications and formal qualifications', weight: 10 },
  practical: { label: 'Languages, work authorization and practical requirements', weight: 5 }
};
/* older category names still accepted from the model */
const CATEGORY_ALIASES = { languages: 'practical', other: 'practical', language: 'practical', certifications: 'education', domain: 'industry', skills: 'technical' };

/* Evidence classification -> rating. unknown ("not evidenced") and na are never scored. */
export const RATING = { direct: 100, transferable: 75, partial: 50, limited: 25, gap: 0 };
export const MATCHES = ['direct', 'transferable', 'partial', 'limited', 'gap', 'unknown', 'na'];
const MATCH_ALIASES = { strong: 'direct', good: 'transferable', weak: 'limited', none: 'gap', not_evidenced: 'unknown', 'n/a': 'na' };

export const IMPORTANCE = { critical: 3, required: 2, preferred: 1 };

export const BANDS = [
  { min: 85, id: 'strong', label: 'Strong alignment' },
  { min: 75, id: 'good', label: 'Good potential; worth serious consideration' },
  { min: 60, id: 'stretch', label: 'Stretch opportunity' },
  { min: 0, id: 'limited', label: 'Limited documented alignment' }
];
export const PROVISIONAL_BELOW = 60;   // evidence coverage (%) under which the score is called provisional

export const JOB_SCHEMA = {
  type: 'object',
  properties: {
    job: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Job title as written, or empty' },
        company: { type: 'string', description: 'Hiring company as written, or empty' },
        arrangement: { type: 'string', enum: ['remote', 'hybrid', 'onsite', 'unknown'] },
        location: { type: 'string', description: 'Work location as written, or empty' },
        country: { type: 'string', description: 'ISO 3166 two-letter country of the job if stated, or empty' },
        remoteRegion: { type: 'string', description: 'For remote roles, where the employee must live, as written, or empty' },
        roleType: { type: 'string', enum: ['individual_contributor', 'people_manager', 'mixed', 'unknown'] },
        family: { type: 'string', enum: ['technical_support', 'customer_success', 'hosting_infrastructure', 'technical_operations', 'support_management', 'software_development', 'devops_sre', 'sales', 'other', 'unknown'] }
      },
      required: ['title', 'company', 'arrangement', 'family']
    },
    requirements: {
      type: 'array',
      maxItems: 25,
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The requirement, shortened' },
          excerpt: { type: 'string', description: 'The employer\'s exact words it comes from (max ~20 words)' },
          category: { type: 'string', enum: Object.keys(CATEGORIES) },
          importance: { type: 'string', enum: Object.keys(IMPORTANCE) },
          match: { type: 'string', enum: MATCHES },
          evidence: {
            type: 'array', maxItems: 2,
            items: { type: 'object', properties: { source: { type: 'string' }, claim: { type: 'string' } }, required: ['source', 'claim'] }
          },
          note: { type: 'string', description: 'Interpretation, uncertainty or what to verify' }
        },
        required: ['text', 'excerpt', 'category', 'importance', 'match', 'evidence']
      }
    },
    omitted: { type: 'integer', description: 'Requirements in the text that were left out because of the 25 limit' },
    strengths: { type: 'array', maxItems: 4, items: { type: 'string' } },
    gaps: { type: 'array', maxItems: 4, items: { type: 'string' } },
    questions: { type: 'array', maxItems: 5, items: { type: 'string' } },
    summary: { type: 'string' }
  },
  required: ['job', 'requirements', 'strengths', 'gaps', 'questions', 'summary']
};

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fold = s => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘`]/g, "'");
const words = s => fold(s).split(/[^a-z0-9%+#.]+/).map(w => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
const STOP = new Set('a an the and or of to in on for with at by from as is are was were be been his her he she it its this that these those their has have had over into across than more about khaled barbar who which what through while also per'.split(' '));
const NEGATION = /\b(not|no|never|none|lacks?|isn'?t|doesn'?t|don'?t|cannot|can'?t|only)\b/i;
const stem = w => w.length > 5 ? w.slice(0, 5) : w;

/* Is the claim actually supported by the source text? Every number in the claim must appear in the source,
   and most of its content words must too. Catches invented metrics and claims pinned on the wrong source;
   paraphrases pass. */
export function claimSupported(claim, sourceText) {
  const src = fold(sourceText);
  const nums = fold(claim).match(/\d+(?:[.,]\d+)?/g) || [];
  if (nums.some(n => !src.includes(n))) return false;
  const have = new Set(words(sourceText).map(stem));
  const content = [...new Set(words(claim).filter(w => !STOP.has(w) && !/^\d/.test(w)).map(stem))];
  if (!content.length) return true;
  return content.filter(w => have.has(w)).length / content.length >= 0.5;
}

/* Does the excerpt appear in the job description? (case, accents, punctuation and spacing ignored; a long
   excerpt may be trimmed or lightly cut, so 80% of its words in one window counts) */
export function excerptFound(excerpt, jd) {
  const e = words(excerpt), j = words(jd);
  if (!e.length) return false;
  if (` ${j.join(' ')} `.includes(` ${e.join(' ')} `)) return true;
  const need = Math.ceil(e.length * 0.8), win = e.length + 4, es = new Set(e);
  for (let i = 0; i < j.length; i++) {
    let hit = 0; const seen = new Set();
    for (let k = i; k < Math.min(j.length, i + win); k++) if (es.has(j[k]) && !seen.has(j[k])) { seen.add(j[k]); hit++; }
    if (hit >= need) return true;
  }
  return false;
}

/* Cleans the model's answer. Evidence records are shared: the same source + claim used for several
   requirements is one record (E1, E2...) referenced from each. */
export function validate(raw, pack, jd = '') {
  const ids = new Map(pack.sections.map(s => [s.id, s]));
  const evidence = []; const evKey = new Map();
  const addEvidence = (source, claim, title, url) => {
    const k = `${source}|${fold(claim)}`;
    if (!evKey.has(k)) { evKey.set(k, `E${evidence.length + 1}`); evidence.push({ id: `E${evidence.length + 1}`, source, claim, title, url }); }
    return evKey.get(k);
  };
  const reqs = []; const seenReq = new Set(); let dropped = 0;
  for (const item of Array.isArray(raw?.requirements) ? raw.requirements.slice(0, 25) : []) {
    const r = typeof item === 'string' ? { text: item } : item || {};
    const text = str(r.text ?? r.requirement ?? r.name ?? r.description, 240); if (!text) continue;
    const key = words(text).filter(w => !STOP.has(w)).map(stem).sort().join(' ');
    if (seenReq.has(key)) { dropped++; continue; }   // exact duplicate (same words): counted once
    seenReq.add(key);
    let cat = String(r.category ?? '').toLowerCase(); cat = CATEGORY_ALIASES[cat] || cat;
    const category = CATEGORIES[cat] ? cat : 'practical';
    let imp = String(r.importance ?? '').toLowerCase();
    if (!IMPORTANCE[imp]) imp = (r.mandatory === true || r.required === true) ? 'required' : 'preferred';
    let m = String(r.match ?? r.level ?? r.match_level ?? '').toLowerCase(); m = MATCH_ALIASES[m] || m;
    let match = MATCHES.includes(m) ? m : 'unknown';
    const excerpt = str(r.excerpt, 200);
    const refs = []; const rejected = [];
    for (const e of Array.isArray(r?.evidence) ? r.evidence.slice(0, 2) : []) {
      const src = str(e?.source, 20).replace(/[[\]]/g, '').toUpperCase();
      const claim = str(e?.claim, 280); if (!claim) continue;
      if (src === 'PROFILE') { if (claimSupported(claim, pack.profile)) refs.push(addEvidence('PROFILE', claim, 'Verified profile supplied by Khaled', '')); else rejected.push(claim); }
      else if (ids.has(src)) { const s = ids.get(src); if (claimSupported(claim, s.text)) refs.push(addEvidence(src, claim, s.title, s.url)); else rejected.push(claim); }
    }
    let note = str(r?.note, 280);
    // A confirmed gap needs a published statement that the requirement isn't met. Positive facts and stated
    // preferences ("open to remote or hybrid roles across Canada", "authorized to work in Canada") never
    // establish one: they belong to the role-alignment check, not to capability.
    if (match === 'gap' && refs.length && !refs.some(id => NEGATION.test(evidence.find(e => e.id === id).claim.replace(/without sponsorship/gi, '')))) {
      refs.length = 0; match = 'unknown';
      note = (note ? note + ' ' : '') + 'A stated preference or a positive fact doesn\u2019t prove this is missing, so it is treated as not evidenced (see role alignment).';
    }
    if (match === 'na') refs.length = 0;
    else if (match === 'unknown') refs.length = 0;
    else if (!refs.length) {
      // a match, or a confirmed gap, needs a source that establishes it; otherwise it is not evidenced
      note = match === 'gap' ? (note ? note + ' ' : '') + 'No published source establishes that this is missing, so it is treated as not evidenced.'
        : rejected.length ? 'The cited evidence couldn\u2019t be found in the published sources.' : (note || 'No published source supports this.');
      match = 'unknown';
    }
    reqs.push({ text, excerpt, excerptFound: jd ? excerptFound(excerpt, jd) : null, category, importance: imp, match, evidence: refs, note });
  }
  const j = raw?.job || {};
  const en = (v, list) => list.includes(String(v ?? '').toLowerCase()) ? String(v).toLowerCase() : 'unknown';
  return {
    job: {
      title: str(j.title ?? raw?.role, 120), company: str(j.company, 80),
      arrangement: en(j.arrangement, ['remote', 'hybrid', 'onsite']), location: str(j.location, 120),
      country: /^[a-z]{2}$/i.test(str(j.country, 2)) ? str(j.country, 2).toUpperCase() : '',
      remoteRegion: str(j.remoteRegion, 120),
      roleType: en(j.roleType, ['individual_contributor', 'people_manager', 'mixed']),
      family: en(j.family, ['technical_support', 'customer_success', 'hosting_infrastructure', 'technical_operations', 'support_management', 'software_development', 'devops_sre', 'sales', 'other'])
    },
    requirements: reqs,
    evidence,
    omitted: Math.max(0, Math.min(200, Number.isInteger(raw?.omitted) ? raw.omitted : 0)),
    duplicates: dropped,
    strengths: (Array.isArray(raw?.strengths) ? raw.strengths : []).map(s => str(s, 300)).filter(Boolean).slice(0, 4),
    gaps: (Array.isArray(raw?.gaps) ? raw.gaps : []).map(s => str(s, 300)).filter(Boolean).slice(0, 4),
    questions: (Array.isArray(raw?.questions) ? raw.questions : []).map(s => str(s, 240)).filter(Boolean).slice(0, 5),
    summary: str(raw?.summary, 600)
  };
}

const round1 = x => Math.round(x * 10) / 10;

/* All numbers in the report. */
export function score(result) {
  const reqs = result.requirements;
  const applicable = reqs.filter(r => r.match !== 'na');
  const assessable = applicable.filter(r => r.match !== 'unknown');
  const imp = r => IMPORTANCE[r.importance];

  // category scores
  const categories = []; let total = 0, wScored = 0;
  for (const [id, def] of Object.entries(CATEGORIES)) {
    const inCat = applicable.filter(r => r.category === id);
    if (!inCat.length) { categories.push({ id, label: def.label, weight: def.weight, status: 'na', score: null, effectiveWeight: 0, assessed: 0, requirements: 0 }); continue; }
    const rated = inCat.filter(r => r.match !== 'unknown');
    if (!rated.length) { categories.push({ id, label: def.label, weight: def.weight, status: 'unverified', score: null, effectiveWeight: 0, assessed: 0, requirements: inCat.length }); continue; }
    const s = rated.reduce((a, r) => a + imp(r) * RATING[r.match], 0) / rated.reduce((a, r) => a + imp(r), 0);
    categories.push({ id, label: def.label, weight: def.weight, status: 'scored', score: round1(s), effectiveWeight: 0, assessed: rated.length, requirements: inCat.length });
    total += def.weight * s; wScored += def.weight;
  }
  for (const c of categories) if (c.status === 'scored') c.effectiveWeight = round1(100 * c.weight / wScored);
  const overall = wScored ? Math.round(total / wScored) : null;

  // coverage
  const wApplicable = applicable.reduce((a, r) => a + imp(r), 0);
  const wAssessable = assessable.reduce((a, r) => a + imp(r), 0);
  const evidenceCoverage = wApplicable ? Math.round(100 * wAssessable / wApplicable) : 0;
  const extracted = reqs.length;
  const extractionCoverage = extracted ? Math.round(100 * extracted / (extracted + result.omitted)) : 0;
  const grounded = reqs.filter(r => r.excerptFound === true).length;

  // must-haves (critical + required)
  const must = applicable.filter(r => r.importance !== 'preferred');
  const cnt = (list, m) => list.filter(r => r.match === m).length;
  const mustHaves = { total: must.length, direct: cnt(must, 'direct'), transferable: cnt(must, 'transferable'), partial: cnt(must, 'partial') + cnt(must, 'limited'), unverified: cnt(must, 'unknown'), gaps: cnt(must, 'gap') };

  // must-haves the published profile doesn't cover, most important first: listed in "points to verify"
  const toVerify = must.filter(r => r.match === 'unknown').sort((a, b) => imp(b) - imp(a)).map(r => ({ text: r.text, importance: r.importance }));

  // critical requirements
  const crit = applicable.filter(r => r.importance === 'critical');
  const critical = {
    total: crit.length,
    blockers: crit.filter(r => r.match === 'gap').map(r => r.text),
    unverified: crit.filter(r => r.match === 'unknown').map(r => r.text),
    partial: crit.filter(r => r.match === 'partial' || r.match === 'limited').map(r => r.text),
    demonstrated: crit.filter(r => r.match === 'direct' || r.match === 'transferable').map(r => r.text)
  };

  // recommendation
  const band = overall === null ? null : BANDS.find(b => overall >= b.min);
  const flags = [];
  if (critical.blockers.length) flags.push({ id: 'blocker', text: `Confirmed blocker: ${critical.blockers.join('; ')}. The published evidence shows this critical requirement isn\u2019t met, whatever the score.` });
  if (critical.unverified.length) flags.push({ id: 'critical_unverified', text: `Verify first: ${critical.unverified.join('; ')}. This critical requirement isn\u2019t covered by the published profile.` });
  if (overall !== null && evidenceCoverage < PROVISIONAL_BELOW) flags.push({ id: 'provisional', text: `Provisional: only ${evidenceCoverage}% of the weighted requirements could be assessed from published information.` });
  const recommendation = overall === null
    ? { band: 'none', label: 'Not enough published evidence to score this role', flags }
    : critical.blockers.length
      ? { band: 'blocked', label: 'Blocked by a critical requirement', scoreBand: band.label, flags }
      : { band: band.id, label: band.label, provisional: evidenceCoverage < PROVISIONAL_BELOW, flags };

  return {
    score: overall,
    scoreVersion: SCORE_VERSION,
    recommendation,
    evidenceCoverage,
    extraction: { coverage: extractionCoverage, extracted, omitted: result.omitted, duplicates: result.duplicates || 0, excerptsFound: grounded },
    categories,
    mustHaves,
    toVerify,
    critical
  };
}

/* B. Is this role a good next step? Uses only the approved public preferences in the knowledge pack
   (pack.preferences); anything they don't cover is unknown. Never part of the capability score. */
export function alignment(job, prefs) {
  if (!prefs) return { level: 'unknown', factors: [], note: 'No approved preferences are published.' };
  const factors = [];
  const add = (id, label, level, text) => factors.push({ id, label, level, text });
  const canada = job.country === 'CA' || /\bcanad|\bquebec|\bqu[eé]bec|\bontario|\btoronto|\bmontr[eé]al|\bvancouver|\bottawa|\bcalgary|\bbritish columbia|\balberta/i.test(`${job.location} ${job.remoteRegion}`);
  const elsewhere = (job.country && job.country !== 'CA') || (!canada && /\b(usa?|united states|u\.s\.|europe|uk|united kingdom|emea|apac|germany|france|india)\b/i.test(`${job.location} ${job.remoteRegion}`));
  const arr = prefs.arrangements || [];
  if (job.arrangement === 'unknown') add('arrangement', 'Work arrangement', 'unknown', 'The posting doesn\u2019t say whether the role is remote, hybrid or on-site.');
  else if (arr.includes(job.arrangement)) add('arrangement', 'Work arrangement', 'high', `${job.arrangement[0].toUpperCase() + job.arrangement.slice(1)} fits Khaled\u2019s stated preference (${arr.join(' or ')}).`);
  else add('arrangement', 'Work arrangement', 'low', `The role is ${job.arrangement}; Khaled\u2019s stated preference is ${arr.join(' or ')}.`);
  if (canada) add('location', 'Location and eligibility', 'high', `The role is in Canada, where Khaled is ${prefs.authorization ? 'authorized to work without sponsorship' : 'based'}.`);
  else if (elsewhere) add('location', 'Location and eligibility', 'low', `The role appears to be outside Canada (${job.location || job.remoteRegion || job.country}); Khaled\u2019s stated preference is roles across Canada. Work eligibility there isn\u2019t published.`);
  else add('location', 'Location and eligibility', 'unknown', 'The posting doesn\u2019t say where the role is based.');
  const fam = job.family;
  if (fam === 'unknown' || fam === 'other') add('direction', 'Career direction', 'unknown', 'The role\u2019s field isn\u2019t clear enough to compare with Khaled\u2019s stated direction.');
  else if ((prefs.directions || []).includes(fam)) add('direction', 'Career direction', 'high', 'The role is in a field Khaled positions himself in (technical support, hosting, customer experience or technical operations).');
  else if ((prefs.notDirections || []).includes(fam)) add('direction', 'Career direction', 'low', 'Khaled states he is not positioning himself as a software developer or DevOps specialist.');
  else add('direction', 'Career direction', 'unknown', 'Khaled\u2019s published profile doesn\u2019t say whether this field is a direction he wants.');
  add('compensation', 'Salary and seniority preferences', 'unknown', 'Not published: ask Khaled directly.');
  const known = factors.filter(f => f.level !== 'unknown');
  const level = known.some(f => f.level === 'low') ? 'low' : !known.length ? 'unknown' : known.length >= 2 && known.every(f => f.level === 'high') ? 'high' : 'medium';
  return { level, factors };
}
