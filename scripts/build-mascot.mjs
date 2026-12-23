#!/usr/bin/env node
/* Builds the Bolt illustrations and places them in the hand-written pages.
 *   npm run mascot
 * 1. Each scene in mascot-src/scenes.mjs -> assets/illustrations/bolt/<id>.svg (minified, what the site serves)
 *    and mascot-src/originals/<id>.svg (readable master copy, not published).
 * 2. In every hand-written page, the block between <!-- bolt:NAME --> and <!-- /bolt --> is rewritten from
 *    mascot-src/placements.mjs, so the markup lives in one place. The blog and toolkit builders import
 *    figure() from the same file. Then asset URLs are re-stamped (scripts/stamp-assets.mjs). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { SCENES } = await import(pathToFileURL(path.join(ROOT, 'mascot-src/scenes.mjs')));
const { PLACEMENTS, figure } = await import(pathToFileURL(path.join(ROOT, 'mascot-src/placements.mjs')));

const OUT = path.join(ROOT, 'assets/illustrations/bolt'), ORIG = path.join(ROOT, 'mascot-src/originals');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ORIG, { recursive: true });
for (const s of SCENES) {
  const [x, y, w, h] = s.vb;
  const body = s.svg();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" role="img"><title>${s.alt}</title>${body}</svg>\n`;
  fs.writeFileSync(path.join(OUT, `${s.id}.svg`), svg);
  fs.writeFileSync(path.join(ORIG, `${s.id}.svg`), `<!-- Bolt scene "${s.id}". Generated from mascot-src/scenes.mjs: edit that, then npm run mascot. -->\n`
    + svg.replace(/></g, '>\n<'));
}
console.log(`Bolt: ${SCENES.length} illustration(s) written to assets/illustrations/bolt/.`);

const pages = [...new Set(Object.values(PLACEMENTS).filter(p => p.page).map(p => p.page))];
let placed = 0;
for (const rel of pages) {
  const f = path.join(ROOT, rel);
  let s = fs.readFileSync(f, 'utf8');
  s = s.replace(/<!-- bolt:([a-z0-9-]+) -->[\s\S]*?<!-- \/bolt -->/g, (m, name) => {
    if (!PLACEMENTS[name]) throw new Error(`${rel}: unknown placement "${name}"`);
    placed++;
    return `<!-- bolt:${name} -->\n${figure(name)}\n<!-- /bolt -->`;
  });
  fs.writeFileSync(f, s);
}
console.log(`Bolt: ${placed} placement(s) updated in ${pages.length} page(s).`);
execFileSync(process.execPath, [path.join(ROOT, 'scripts/stamp-assets.mjs')], { stdio: 'inherit' });
