#!/usr/bin/env node
/* Adds ?v=<content hash> to every local CSS/JS URL in the site's HTML pages.
 *   node scripts/stamp-assets.mjs   (or: npm run stamp; npm run blog and npm run tools run it too)
 * Sevalla serves assets with a 30-day browser cache. A changed file gets a new ?v=, so visitors fetch it
 * at once; an unchanged file keeps its URL and stays cached. Run it after editing anything in assets/. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules', 'blog-src', 'tools-src', 'scripts', 'resume-source', 'screenshots']);
const hashes = new Map();
const ver = u => {
  if (!hashes.has(u)) {
    const f = path.join(ROOT, u);
    hashes.set(u, fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10) : null);
  }
  return hashes.get(u);
};
let pages = 0, changed = 0;
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const f = path.join(dir, name);
    if (fs.statSync(f).isDirectory()) { walk(f); continue; }
    if (!name.endsWith('.html')) continue;
    pages++;
    const s = fs.readFileSync(f, 'utf8');
    const out = s.replace(/(href|src)="(\/assets\/[^"?#]+\.(?:css|js|svg))(?:\?v=[0-9a-f]+)?"/g, (m, attr, u) => {
      const h = ver(u);
      return h ? `${attr}="${u}?v=${h}"` : m;
    });
    if (out !== s) { fs.writeFileSync(f, out); changed++; }
  }
})(ROOT);
console.log(`Asset URLs stamped: ${changed} of ${pages} page(s) updated.`);
