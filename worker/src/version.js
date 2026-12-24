/* Version comparison in the spirit of PHP's version_compare(), which WordPress and its plugins use:
   numeric parts compare as numbers; dev < alpha/a < beta/b < RC/rc < (release) < patch/pl/p. */
const SPECIAL = { dev: 0, alpha: 1, a: 1, beta: 2, b: 2, rc: 3, '#': 4, pl: 5, p: 5, patch: 5 };

function canon(v) {
  return String(v).trim().toLowerCase()
    .replace(/[-_+]/g, '.')
    .replace(/([^.\d]+)/g, '.$1.')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.|\.$/g, '')
    .split('.');
}
function partOrder(p) {
  if (/^\d+$/.test(p)) return null;
  return p in SPECIAL ? SPECIAL[p] : -1;
}

export function vcmp(a, b) {
  const A = canon(a), B = canon(b);
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i], y = B[i];
    if (x === undefined) return partOrder(y) === null ? -1 : (partOrder(y) < 4 ? 1 : -1);
    if (y === undefined) return partOrder(x) === null ? 1 : (partOrder(x) < 4 ? -1 : 1);
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { const d = Number(x) - Number(y); if (d) return d < 0 ? -1 : 1; continue; }
    if (nx) return 1;           // 1.0.1 > 1.0.rc
    if (ny) return -1;
    const d = partOrder(x) - partOrder(y); if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

const OPS = {
  lt: c => c < 0, le: c => c <= 0, gt: c => c > 0, ge: c => c >= 0, eq: c => c === 0,
  '<': c => c < 0, '<=': c => c <= 0, '>': c => c > 0, '>=': c => c >= 0, '=': c => c === 0
};

/* Is `version` inside an affected range { min, minOp, max, maxOp }? An absent bound is open. */
export function inRange(version, r) {
  if (!version) return null;
  if (r.min && r.minOp && OPS[r.minOp] && !OPS[r.minOp](vcmp(version, r.min))) return false;
  if (r.max && r.maxOp && OPS[r.maxOp] && !OPS[r.maxOp](vcmp(version, r.max))) return false;
  if (!r.max && !r.min) return true;
  return true;
}

export const looksLikeVersion = v => typeof v === 'string' && !/^\d{4,}$/.test(v.trim()) && /^\d{1,5}(?:\.\d+){0,4}(?:[-.]?(?:alpha|beta|rc|a|b|p|pl|patch|dev)\.?\d*)?$/i.test(v.trim()) && v.length <= 24;
