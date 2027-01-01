/* Where Bolt appears, and the one function that writes his markup (the "mascot component").
 * Hand-written pages carry a marker pair, <!-- bolt:NAME --><!-- /bolt -->, that `npm run mascot` fills in;
 * scripts/build-blog.mjs and scripts/build-tools.mjs call figure() directly.
 *
 * Options per placement:
 *   scene    illustration id in scenes.mjs (assets/illustrations/bolt/<scene>.svg)
 *   caption  short line shown beside or under him (optional)
 *   links    [[href, label], ...] small links under the caption (optional)
 *   size     xs | sm | md | lg       (illustration height: 120 / 160 / 200 / 300 px, smaller on phones; lg is for a featured project)
 *   layout   row (picture beside caption) | stack (caption under picture)
 *   align    start | center | end
 *   place    flow (in the text flow) | head (right of a section title) | float (floats right of a short block)
 *   hide     '' | 'phone' (not shown under 640px) | 'desktop'
 *   eager    true only when he is visible without scrolling (otherwise the image is lazy-loaded)
 * Bolt is a supporting picture: never in the menu, header, footer, skill cards, testimonials, individual
 * tools or every blog article. Read "Bolt, the mascot" in GIVE-THIS-TO-YOUR-AI.md before adding one. */
import { SCENES } from './scenes.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

/* ?v=<content hash> so a redrawn scene reaches visitors at once (Sevalla caches assets for 30 days) */
const ver = id => { try { return '?v=' + crypto.createHash('sha256').update(fs.readFileSync(fileURLToPath(new URL(`../assets/illustrations/bolt/${id}.svg`, import.meta.url)))).digest('hex').slice(0, 10); } catch { return ''; } };

export const PLACEMENTS = {
  'home-guide': { page: 'index.html', scene: 'guide', size: 'sm', layout: 'row', align: 'center', place: 'flow',
    caption: 'Looking for something? I can point you in the right direction.',
    links: [['#experience', 'Experience'], ['#work', 'Case Studies'], ['#expertise', 'Technical Expertise']] },
  'about-thread': { page: 'index.html', scene: 'explorer', size: 'xs', layout: 'stack', align: 'end', place: 'float', hide: 'phone',
    caption: 'Every experience adds another piece to the picture.' },
  'experience-end': { page: 'index.html', scene: 'operator', size: 'sm', layout: 'row', align: 'end', place: 'flow',
    caption: 'Different environments. One consistent approach: follow the evidence.' },
  'expertise-intro': { page: 'index.html', scene: 'troubleshooter', size: 'sm', layout: 'row', align: 'end', place: 'head',
    caption: 'Let\u2019s find the right tool for the problem.' },
  'projects-intro': { page: 'index.html', scene: 'inventor', size: 'sm', layout: 'row', align: 'start', place: 'flow',
    caption: 'A few ideas are too interesting not to build.' },
  'home-toolkit': { page: 'index.html', scene: 'automation', size: 'lg', layout: 'stack', align: 'center', place: 'flow' },
  'toolkit-cover': { page: 'projects/hosting-toolkit.html', scene: 'automation', size: 'lg', layout: 'stack', align: 'center', place: 'flow', eager: true },
  'case-kinsta': { page: 'work/kinsta-customer-experience.html', scene: 'case-kinsta', size: 'sm', layout: 'row', align: 'start', place: 'flow',
    caption: 'The symptom is where we start, not where we stop.' },
  'case-whc': { page: 'work/whc-support-operations.html', scene: 'case-whc', size: 'sm', layout: 'row', align: 'start', place: 'flow',
    caption: 'Good support should not depend on who answers the conversation.' },
  'case-oxabox': { page: 'work/oxabox-whmcs-centralization.html', scene: 'case-oxabox', size: 'sm', layout: 'row', align: 'start', place: 'flow',
    caption: 'Map, standardize, centralize.' },
  /* generated pages (no `page`): the builders call figure() */
  'blog-empty': { scene: 'researcher', size: 'md', layout: 'stack', align: 'center', place: 'flow',
    caption: 'Good ideas take a little research.' },
  'tools-dashboard': { scene: 'tools-dashboard', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-dns': { scene: 'tools-dns', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-email': { scene: 'tools-email', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-ssl': { scene: 'tools-ssl', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-ip': { scene: 'tools-ip', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-wordpress': { scene: 'tools-wordpress', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-server': { scene: 'tools-server', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-guides': { scene: 'tools-guides', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-utilities': { scene: 'tools-utilities', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true },
  'tools-misc': { scene: 'tools-misc', size: 'xs', layout: 'stack', align: 'end', place: 'head', eager: true }
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function figure(name, extra = {}) {
  const p = { size: 'sm', layout: 'row', align: 'start', place: 'flow', ...PLACEMENTS[name], ...extra };
  const s = SCENES.find(x => x.id === p.scene);
  if (!s) throw new Error(`Bolt placement "${name}": no scene "${p.scene}"`);
  const [, , w, h] = s.vb;
  const cls = ['bolt', `bolt--${p.size}`, `bolt--${p.layout}`, `bolt--${p.align}`, `bolt--${p.place}`, p.hide ? `bolt--hide-${p.hide}` : ''].filter(Boolean).join(' ');
  const cap = p.caption || p.links ? `<figcaption>${p.caption ? `<span class="bolt__cap">${esc(p.caption)}</span>` : ''}${p.links ? `<span class="bolt__links">${p.links.map(([u, l]) => `<a href="${esc(u)}">${esc(l)}</a>`).join('')}</span>` : ''}</figcaption>` : '';
  return `<figure class="${cls}"><img src="/assets/illustrations/bolt/${s.id}.svg${ver(s.id)}" width="${w}" height="${h}" alt="${esc(s.alt)}"${p.eager ? '' : ' loading="lazy"'} decoding="async">${cap}</figure>`;
}
