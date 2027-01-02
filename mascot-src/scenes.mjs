/* Every Bolt illustration: the drawing (Bolt from bolt.mjs plus props) and its alt text.
 * `npm run mascot` writes each one to assets/illustrations/bolt/<id>.svg (production, minified) and
 * mascot-src/originals/<id>.svg (readable master copy). Where each one is shown: placements.mjs. */
import { C, P, R, O, E, G, bolt, shadow, magnifier, spark, node, ICON } from './bolt.mjs';

/* the folded map Bolt holds in front of him (about + 404) */
const mapPanels = () => P('M104 262 L170 252 L170 348 L104 358 Z', { fill: C.white }) + P('M170 252 L236 262 L236 358 L170 348 Z', { fill: C.soft })
  + P('M236 262 L302 252 L302 348 L236 358 Z', { fill: C.white });
const mapArms = { armL: { to: [106, 304], via: [112, 262], front: true }, armR: { to: [298, 304], via: [290, 262], front: true } };
const desk = (x, w, y = 318) => R(x, y, w, 16, 6, C.mid, { w: 4 }) + R(x + 18, y + 16, 12, 392 - y - 16, 4, C.mid, { w: 4 }) + R(x + w - 30, y + 16, 12, 392 - y - 16, 4, C.mid, { w: 4 });
const laptop = (x, y, w, h, screen) => R(x, y, w, h, 12) + R(x + 12, y + 12, w - 24, h - 22, 6, C.visor, { w: 3 }) + screen
  + P(`M${x - 12} ${y + h + 12} L${x + w + 12} ${y + h + 12} L${x + w} ${y + h} L${x} ${y + h} Z`, { fill: C.soft, w: 4 });
const wrench = (x1, y1, x2, y2) => P(`M${x1} ${y1} L${x2} ${y2}`, { w: 16 }) + P(`M${x1} ${y1} L${x2} ${y2}`, { stroke: C.mid, w: 8 }) + O(x2, y2, 14, C.mid, { w: 4 }) + O(x2 + (x2 - x1) * 0.12, y2 + (y2 - y1) * 0.12, 6, C.ink, { stroke: null });

export const SCENES = [
  /* ---------------- homepage ---------------- */
  { id: 'guide', vb: [59, 0, 529, 425], alt: 'Bolt, the site\u2019s robot mascot, waving and pointing at a signpost with three arrows.',
    svg: () => shadow(200, 110) + shadow(480, 70)
      + R(466, 92, 18, 304, 6, C.mid, { w: 4 })
      + P('M392 104 L548 104 L574 128 L548 152 L392 152 Z', { fill: C.white }) + O(416, 128, 11, C.site, { w: 3.5 }) + P('M438 122 L520 122 M438 136 L498 136', { stroke: C.mid, w: 5 })
      + P('M560 172 L404 172 L378 196 L404 220 L560 220 Z', { fill: C.white }) + O(420, 196, 11, C.amber, { w: 3.5 }) + P('M442 190 L536 190 M442 204 L510 204', { stroke: C.mid, w: 5 })
      + P('M392 240 L548 240 L574 264 L548 288 L392 288 Z', { fill: C.white }) + O(416, 264, 11, C.green, { w: 3.5 }) + P('M438 258 L520 258 M438 272 L490 272', { stroke: C.mid, w: 5 })
      + bolt({ face: 'happy', look: [8, 0], tilt: 4, armL: { to: [92, 156], via: [96, 236] }, armR: { to: [362, 196] } }) },

  /* the Hosting Toolkit feature (homepage + project page): five familiar checks flow into one organized
     dashboard, and Bolt presents the result. Drawn in page coordinates; Bolt is moved right by 400. */
  { id: 'automation', vb: [32, 0, 699, 425], alt: 'Bolt presenting an organized diagnostic dashboard. Five familiar checks, DNS, email, a certificate, WordPress and a server, flow into it along dotted lines and come out as a tidy list of results.',
    svg: () => {
      const ins = [[70, 74], [70, 148], [70, 222], [70, 296], [70, 370]];
      const env = (x, y) => R(x - 15, y - 11, 30, 22, 4, C.white, { w: 3.5 }) + P(`M${x - 13} ${y - 8} L${x} ${y + 2} L${x + 13} ${y - 8}`, { w: 3 });
      const wp = (x, y) => O(x, y, 15, C.blueL, { w: 3.5 }) + P(`M${x - 10} ${y - 6} L${x - 5} ${y + 8} L${x} ${y - 2} L${x + 5} ${y + 8} L${x + 10} ${y - 6}`, { w: 3 });
      const icons = [ICON.globe, env, ICON.lock, wp, ICON.server];
      /* where each flow line meets the dashboard */
      const ends = [[196, 168], [196, 194], [196, 220], [196, 246], [196, 272]];
      const flows = ins.map(([x, y], i) => P(`M${x + 28} ${y} C${x + 82} ${y} ${ends[i][0] - 60} ${ends[i][1]} ${ends[i][0]} ${ends[i][1]}`, { stroke: C.siteL, w: 3.5, dash: '2 9' })).join('');
      const rows = [C.green, C.green, C.amber, C.green, C.green].map((c, i) => {
        const y = 162 + i * 28;
        return O(226, y, 9, c, { w: 3 }) + P(`M246 ${y} L${[318, 300, 330, 292, 312][i]} ${y}`, { stroke: C.mid, w: 6 });
      }).join('');
      const tiles = [[352, 154, C.site], [398, 154, C.blueL], [352, 200, C.soft], [398, 200, C.site], [352, 246, C.blueL], [398, 246, C.soft]]
        .map(([x, y, c]) => R(x, y, 36, 36, 8, c, { w: 3.5 })).join('');
      const dash = R(310, 336, 26, 44, 6, C.mid, { w: 4 }) + E(323, 386, 58, 10, C.mid, { w: 4 })
        + R(190, 106, 266, 236, 18) + R(190, 106, 266, 34, 14, C.soft, { w: 4 }) + P('M193 138 L453 138', { w: 4 })
        + O(212, 123, 5, C.red, { stroke: null }) + O(228, 123, 5, C.amber, { stroke: null }) + O(244, 123, 5, C.green, { stroke: null })
        + rows + P('M338 150 L338 286', { stroke: C.soft, w: 3 }) + tiles
        + R(206, 300, 234, 26, 8, C.visor, { w: 3.5 }) + P('M220 313 L226 319 L236 307', { stroke: C.green, w: 3.5 }) + P('M246 313 L330 313', { stroke: C.cyan, w: 4, op: 0.8 });
      return shadow(323, 150) + shadow(600, 110) + flows
        + ins.map(([x, y], i) => node(x, y, 24, icons[i](x, y))).join('')
        + dash + spark(474, 96, 0.9) + spark(500, 132, 0.55, C.cyan)
        + G('translate(400 0)', bolt({ face: 'happy', look: [-8, 0], tilt: -4, armL: { to: [58, 196], via: [92, 236] } }));
    } },

  { id: 'explorer', vb: [69, -5, 290, 430], alt: 'Bolt studying an unfolded map with three milestones joined by a dotted path.',
    svg: () => shadow(200, 110)
      + bolt({ face: 'curious', look: [2, 7], tilt: 8, ...mapArms, held: mapPanels()
        + P('M126 330 Q156 282 200 312 T280 280', { stroke: C.site, w: 4, dash: '2 10' })
        + O(126, 330, 9, C.amber, { w: 3.5 }) + O(200, 312, 9, C.site, { w: 3.5 }) + O(280, 280, 11, C.green, { w: 3.5 }) }) },

  { id: 'operator', vb: [-28, 0, 632, 425], alt: 'Bolt at a desk, typing on a laptop with a terminal open, next to a server rack.',
    svg: () => shadow(270, 280)
      + R(-14, 178, 74, 214, 10, C.soft) + [0, 1, 2, 3].map(i => R(-4, 192 + i * 48, 54, 34, 6, C.white, { w: 3.5 }) + O(36, 209 + i * 48, 4.5, [C.green, C.amber, C.site, C.green][i], { stroke: null })
        + P(`M6 ${203 + i * 48} L24 ${203 + i * 48} M6 ${215 + i * 48} L20 ${215 + i * 48}`, { stroke: C.grey, w: 3 })).join('')
      + bolt({ face: 'focused', look: [10, 4], tilt: 3, armL: { to: [196, 308] }, armR: { to: [350, 300], via: [300, 304] },
        held: desk(130, 460) + laptop(334, 160, 206, 128, P('M362 196 L372 202 L362 208 M380 208 L430 208', { stroke: C.cyan, w: 4 })
          + P('M362 228 L470 228 M362 246 L446 246', { stroke: C.slate, w: 5 }) + R(362, 256, 12, 14, 2, C.cyan, { stroke: null })) }) },

  { id: 'troubleshooter', vb: [57, 0, 541, 425], alt: 'Bolt holding a magnifying glass over a network of technology icons: DNS, Linux, cloud, databases, websites and networking.',
    svg: () => {
      const n = { dns: [440, 70], cloud: [542, 132], term: [380, 172], db: [500, 228], net: [556, 330], page: [428, 318] };
      const edge = (a, b) => `M${n[a][0]} ${n[a][1]} L${n[b][0]} ${n[b][1]}`;
      return shadow(200, 110) + P([edge('dns', 'term'), edge('dns', 'cloud'), edge('term', 'db'), edge('cloud', 'db'), edge('db', 'net'), edge('db', 'page'), edge('term', 'page')].join(' '), { stroke: C.siteL, w: 3.5, op: 0.8 })
        + node(...n.dns, 28, ICON.globe(...n.dns)) + node(...n.cloud, 28, ICON.cloud(...n.cloud)) + node(...n.term, 28, ICON.terminal(...n.term))
        + node(...n.db, 28, ICON.db(...n.db)) + node(...n.net, 28, ICON.net(...n.net)) + node(...n.page, 28, ICON.page(...n.page))
        + bolt({ face: 'curious', look: [10, 0], tilt: -3, armR: { to: [304, 238], via: [290, 268] }, held: magnifier(304, 238, 380, 172, 40) });
    } },

  { id: 'inventor', vb: [36, 0, 568, 425], alt: 'Bolt holding up a building block next to a stack of blocks and a laptop showing a bar chart.',
    svg: () => shadow(330, 260)
      + desk(300, 280)
      + R(318, 266, 52, 52, 8, C.site, { w: 4 }) + R(376, 266, 52, 52, 8, C.amber, { w: 4 }) + R(346, 214, 52, 52, 8, C.green, { w: 4 })
      + laptop(452, 200, 116, 92, R(476, 252, 14, 26, 2, C.cyan, { stroke: null }) + R(500, 238, 14, 40, 2, C.amber, { stroke: null }) + R(524, 224, 14, 54, 2, C.green, { stroke: null }))
      + spark(430, 190, 0.8) + spark(300, 150, 0.6, C.cyan)
      + bolt({ face: 'excited', look: [4, -2], tilt: -4, armL: { to: [86, 176], via: [96, 244] }, armR: { to: [308, 292], via: [286, 290] },
        over: G('rotate(-12 82 136)', R(56, 108, 52, 52, 8, C.amber, { w: 4 })) }) },

  /* ---------------- case studies (same idea: Bolt investigating a diagram) ---------------- */
  { id: 'case-kinsta', vb: [61, 0, 508, 425], alt: 'Bolt inspecting a stack of six layers, from the customer down through DNS, the web server, the application and the database to the cloud, with a magnifying glass.',
    svg: () => {
      const icons = [ICON.person, ICON.globe, ICON.server, ICON.code, ICON.db, ICON.cloud];
      return shadow(200, 110) + P('M352 70 L352 350', { stroke: C.siteL, w: 3, dash: '2 9' })
        + icons.map((ic, i) => { const y = 48 + i * 56; return O(352, y + 20, 5, C.site, { stroke: null }) + R(370, y, 184, 40, 12, C.white, { stroke: i === 4 ? C.site : C.ink, w: 4 })
          + ic(396, y + 20) + P(`M424 ${y + 14} L528 ${y + 14} M424 ${y + 27} L494 ${y + 27}`, { stroke: C.mid, w: 5 }); }).join('')
        + bolt({ face: 'focused', look: [10, 4], tilt: -2, armR: { to: [306, 300], via: [290, 290] }, held: magnifier(306, 300, 410, 292, 38) });
    } },

  { id: 'case-whc', vb: [61, 0, 512, 425], alt: 'Bolt inspecting a team workflow with a magnifying glass: three people feed into two process steps that end in a check mark.',
    svg: () => shadow(200, 110)
      + P('M408 112 L444 166 M470 112 L470 166 M532 112 L496 166 M470 210 L470 246 M470 290 L470 320', { stroke: C.siteL, w: 4 })
      + node(408, 86, 26, ICON.person(408, 86, C.site)) + node(470, 86, 26, ICON.person(470, 86, C.amber)) + node(532, 86, 26, ICON.person(532, 86, C.green))
      + R(406, 166, 128, 44, 12) + P('M426 182 L508 182 M426 194 L482 194', { stroke: C.mid, w: 5 })
      + R(406, 246, 128, 44, 12) + P('M426 262 L508 262 M426 274 L490 274', { stroke: C.mid, w: 5 })
      + ICON.check(470, 340)
      + bolt({ face: 'focused', look: [10, 2], tilt: -2, armR: { to: [306, 296], via: [290, 288] }, held: magnifier(306, 296, 400, 252, 38) }) },

  { id: 'case-oxabox', vb: [26, 0, 558, 425], alt: 'Bolt plugging the last cable into one central hub that already joins several separate systems.',
    svg: () => {
      const boxes = [[400, 66, -8, C.site], [470, 46, 6, C.amber], [546, 74, -5, C.green], [420, 136, 9, C.blueL], [520, 150, -7, C.amber], [360, 190, 5, C.site]];
      return shadow(300, 260)
        + boxes.slice(0, 5).map(([x, y]) => P(`M${x} ${y + 16} Q${x} 260 470 300`, { stroke: C.siteL, w: 3.5 })).join('')
        + boxes.map(([x, y, r, c]) => R(x - 22, y - 16, 44, 32, 8, c, { w: 4, t: `rotate(${r} ${x} ${y})` })).join('')
        + R(410, 300, 128, 66, 16) + ICON.check(474, 333)
        + bolt({ face: 'focused', look: [10, 4], armR: { to: [330, 290], via: [300, 296] },
          held: P('M360 206 Q340 250 330 290', { stroke: C.amber, w: 5 }) + P('M330 290 Q372 336 410 330', { stroke: C.amber, w: 5 }) + R(396, 322, 16, 16, 3, C.amber, { w: 3.5 }) });
    } },

  /* ---------------- blog ---------------- */
  { id: 'researcher', vb: [26, 0, 483, 425], alt: 'Bolt sitting at a small desk, reading an open notebook next to a laptop, with a few research notes pinned up beside him.',
    svg: () => shadow(250, 210)
      /* chair back behind him, notes pinned to the wall */
      + R(132, 196, 136, 130, 30, C.mid, { w: 4 })
      + G('rotate(-6 404 92)', R(370, 60, 68, 62, 4, C.amber, { w: 3.5 }) + P('M382 80 L426 80 M382 94 L420 94 M382 108 L410 108', { stroke: C.ink, w: 3 }))
      + G('rotate(5 458 168)', R(426, 136, 66, 60, 4, C.white, { w: 3.5 }) + P('M438 154 L480 154 M438 168 L474 168 M438 182 L462 182', { stroke: C.mid, w: 3.5 }))
      + G('rotate(-3 344 160)', R(316, 140, 56, 50, 4, C.blueL, { w: 3.5 }) + O(344, 165, 11, 'none', { stroke: C.ink, w: 3 }) + P('M352 173 L362 183', { w: 3.5 }))
      + O(404, 58, 5, C.red, { w: 2.5 }) + O(458, 134, 5, C.site, { w: 2.5 })
      + bolt({ face: 'curious', look: [-2, 9], tilt: 5, legs: 'none',
        armL: { to: [96, 306], via: [104, 268], front: true }, armR: { to: [330, 300], via: [300, 270], front: true },
        held: desk(60, 400, 318)
          /* open notebook on the desk */
          + P('M200 316 L108 316 L122 272 Q162 266 200 278 Z', { fill: C.white, w: 4 }) + P('M200 316 L292 316 L278 272 Q238 266 200 278 Z', { fill: C.white, w: 4 })
          + P('M134 288 L184 290 M130 300 L184 302 M218 290 L266 288 M218 302 L262 300', { stroke: C.mid, w: 3.5 })
          /* laptop to his right */
          + R(318, 218, 118, 84, 10) + R(328, 228, 98, 66, 5, C.visor, { w: 3 }) + P('M340 246 L392 246 M340 260 L410 260 M340 274 L376 274', { stroke: C.cyan, w: 4 })
          + P('M306 318 L448 318 L436 302 L318 302 Z', { fill: C.soft, w: 4 })
          /* pencil */
          + P('M228 312 L272 296', { w: 10 }) + P('M228 312 L272 296', { stroke: C.amber, w: 5 }) }) },

  /* ---------------- 404 ---------------- */
  { id: 'lost', vb: [35, -8, 399, 433], alt: 'Bolt, confused, holding a folded map whose dotted route stops in the middle, with a fallen map pin and a question mark nearby.',
    svg: () => shadow(230, 150)
      + P('M330 54 Q330 34 350 34 Q370 34 370 52 Q370 66 352 72 L352 86', { stroke: C.amber, w: 9 }) + O(352, 104, 6, C.amber, { stroke: null })
      + G('rotate(72 372 372)', P('M372 330 Q396 330 396 352 Q396 372 372 398 Q348 372 348 352 Q348 330 372 330 Z', { fill: C.red }) + O(372, 352, 8, C.white, { w: 3 }) + P('M362 336 L372 348 L366 360', { stroke: C.white, w: 3 }))
      + bolt({ face: 'confused', look: [-4, 5], tilt: -10, ...mapArms, held: mapPanels()
        + P('M126 330 Q152 296 184 318 T236 300', { stroke: C.amber, w: 4, dash: '2 10' }) + O(126, 330, 9, C.site, { w: 3.5 })
        + P('M254 290 L266 302 M266 290 L254 302', { stroke: C.slate, w: 4 }) }) },

  /* ---------------- Hosting Toolkit: one per section landing page ---------------- */
  { id: 'tools-dashboard', vb: [68, 0, 466, 425], alt: 'Bolt resting a hand on an open toolbox full of tools.',
    svg: () => shadow(310, 210)
      + wrench(340, 292, 356, 222) + P('M452 292 L470 236', { w: 18 }) + P('M452 292 L470 236', { stroke: C.amber, w: 10 }) + P('M470 236 L478 208', { w: 7 })
      + R(300, 300, 192, 92, 12, C.site) + R(292, 284, 208, 26, 8, C.blue) + R(332, 322, 18, 12, 3, C.amber, { w: 3.5 }) + R(442, 322, 18, 12, 3, C.amber, { w: 3.5 })
      + bolt({ face: 'happy', look: [6, 0], tilt: 3, armR: { to: [304, 282], via: [284, 270] } }) },

  { id: 'tools-dns', vb: [57, 0, 521, 425], alt: 'Bolt pointing at a map of connected domain nodes.',
    svg: () => {
      const n = [[372, 80], [480, 112], [410, 196], [520, 236], [392, 300], [540, 340]];
      return shadow(200, 110) + P('M372 80 L480 112 L410 196 L372 80 M480 112 L520 236 L410 196 L392 300 L540 340 L520 236', { stroke: C.siteL, w: 3.5, op: 0.8 })
        + n.map(([x, y], i) => node(x, y, i === 2 ? 30 : 24, ICON.globe(x, y), i === 2 ? C.site : C.ink)).join('')
        + bolt({ face: 'curious', look: [10, 0], tilt: -3, armR: { to: [350, 206] } });
    } },

  { id: 'tools-email', vb: [54, 0, 483, 425], alt: 'Bolt holding up an envelope, with a check mark, a key and a shield floating above it for SPF, DKIM and DMARC.',
    svg: () => shadow(220, 120)
      + P('M344 104 L338 170 M420 82 L360 170 M496 116 L380 176', { stroke: C.siteL, w: 3, dash: '2 9' })
      + node(344, 80, 26, ICON.check(344, 80)) + node(420, 58, 26, ICON.key(420, 58)) + node(496, 92, 26, ICON.shield(496, 92))
      + bolt({ face: 'focused', look: [8, -4], tilt: -4, armR: { to: [300, 234] },
        over: G('rotate(-10 335 212)', R(282, 174, 110, 76, 6) + P('M285 178 L337 216 L389 178', { w: 4 }) + O(337, 222, 21, C.site, { w: 4 }) + O(337, 222, 7, 'none', { stroke: C.white, w: 3.5 }) + P('M344 222 Q346 232 353 227', { stroke: C.white, w: 3.5 }))
          + O(300, 234, 18) }) },

  { id: 'tools-ssl', vb: [58, 0, 375, 425], alt: 'Bolt holding a blue shield with a check mark and a certificate with a gold seal.',
    svg: () => shadow(210, 130)
      + bolt({ face: 'happy', look: [6, -2], tilt: 3, armL: { to: [146, 292], via: [134, 270], front: true }, armR: { to: [296, 236] },
        held: P('M120 240 L168 258 L168 298 Q168 338 120 360 Q72 338 72 298 L72 258 Z', { fill: C.site }) + P('M98 300 L114 316 L144 284', { stroke: C.white, w: 9 }),
        over: G('rotate(8 350 210)', R(288, 160, 124, 92, 8) + P('M306 184 L392 184 M306 200 L380 200 M306 216 L360 216', { stroke: C.mid, w: 5 })
          + P('M380 232 L372 262 L384 256 L392 266 L396 236', { fill: C.amber, w: 3 }) + O(388, 228, 15, C.amber, { w: 4 })) + O(296, 236, 18) }) },

  { id: 'tools-ip', vb: [54, 0, 545, 425], alt: 'Bolt studying a network map through a magnifying glass: connected address nodes, the paths between them and a subnet grid with one block highlighted.',
    svg: () => {
      const n = [[392, 240], [478, 206], [566, 252], [428, 334], [532, 338]];
      /* subnet grid: 6 x 3 address blocks, a 2 x 2 range highlighted */
      const grid = R(352, 46, 232, 118, 12, C.white) + [0, 1, 2].map(r => [0, 1, 2, 3, 4, 5].map(c => {
        const on = c >= 1 && c <= 2 && r <= 1;
        return R(366 + c * 36, 58 + r * 34, 28, 26, 5, on ? C.site : C.soft, { w: 3 }); }).join('')).join('');
      return shadow(220, 140) + grid
        + P('M478 164 L478 206', { stroke: C.siteL, w: 3.5, dash: '3 8' })
        + P('M392 240 L478 206 L566 252 L532 338 L428 334 L392 240 M478 206 L428 334 M478 206 L532 338', { stroke: C.siteL, w: 4, op: 0.85 })
        + n.map(([x, y], i) => node(x, y, i === 1 ? 26 : 21, ICON.net(x, y + 1), i === 1 ? C.site : C.ink)).join('')
        + bolt({ face: 'curious', look: [10, -2], tilt: -4, armR: { to: [296, 276], via: [280, 290] }, held: magnifier(296, 276, 392, 240, 40) });
    } },

  { id: 'tools-wordpress', vb: [56, 0, 488, 425], alt: 'Bolt adjusting a small website dashboard on an easel with a wrench.',
    svg: () => shadow(300, 230)
      + P('M384 290 L352 394 M450 290 L482 394', { w: 15 }) + P('M384 290 L352 394 M450 290 L482 394', { stroke: C.mid, w: 8 })
      + R(326, 104, 196, 196, 14) + P('M326 140 L522 140', { w: 4 }) + O(344, 122, 5, C.red, { stroke: null }) + O(360, 122, 5, C.amber, { stroke: null }) + O(376, 122, 5, C.green, { stroke: null })
      + R(338, 152, 44, 136, 6, C.panel, { w: 3 }) + P('M348 170 L372 170 M348 186 L366 186 M348 202 L370 202', { stroke: C.siteL, w: 4 })
      + R(392, 152, 118, 40, 6, C.soft, { w: 3 }) + R(392, 200, 54, 88, 6, C.blueL, { w: 3 }) + R(456, 200, 54, 88, 6, C.soft, { w: 3 })
      + bolt({ face: 'focused', look: [10, 0], tilt: -3, armR: { to: [312, 250], via: [290, 268] }, held: wrench(312, 250, 352, 214) }) },

  { id: 'tools-server', vb: [56, 0, 438, 425], alt: 'Bolt turning a dial on a server rack fitted with sliders and status lights.',
    svg: () => shadow(270, 200)
      + R(330, 60, 150, 334, 14, C.soft)
      + [0, 1, 2, 3, 4].map(i => { const y = 76 + i * 62, k = [384, 410, 368, 398, 420][i];
        return R(344, y, 122, 48, 8, C.white, { w: 4 }) + P(`M358 ${y + 24} L428 ${y + 24}`, { stroke: C.mid, w: 6 }) + R(k - 6, y + 15, 12, 18, 3, C.site, { w: 3 })
          + O(448, y + 24, 9, C.amber, { w: 3.5 }) + O(452, y + 12, 3, i === 3 ? C.amber : C.green, { stroke: null }); }).join('')
      + bolt({ face: 'focused', look: [10, 0], tilt: -2, armR: { to: [344, 210], via: [300, 236] } }) },

  { id: 'tools-guides', vb: [57, 0, 453, 425], alt: 'Bolt examining a warning sign through a large magnifying glass.',
    svg: () => shadow(200, 110)
      + P('M432 112 L496 222 L368 222 Z', { fill: C.amber }) + P('M432 146 L432 186', { w: 9 }) + O(432, 204, 5.5, C.ink, { stroke: null })
      + bolt({ face: 'curious', look: [10, -2], tilt: -3, armR: { to: [306, 250], via: [292, 270] }, held: magnifier(306, 250, 414, 184, 48) }) },

  { id: 'tools-utilities', vb: [57, 0, 483, 425], alt: 'Bolt holding up a small digital toolkit with four tiles: encoded text, a clock, a padlocked password and a data token.',
    svg: () => shadow(240, 150)
      + bolt({ face: 'happy', look: [8, -2], tilt: -3, armL: { to: [150, 306], via: [128, 272] }, armR: { to: [322, 250], via: [298, 262] },
        over: R(316, 92, 210, 184, 20, C.white, { w: 5 }) + R(316, 92, 210, 30, 14, C.soft, { w: 4 }) + O(336, 107, 5, C.red, { stroke: null }) + O(352, 107, 5, C.amber, { stroke: null }) + O(368, 107, 5, C.green, { stroke: null })
          /* encoded text: bits */
          + R(330, 134, 88, 62, 10, C.visor, { w: 3.5 }) + [0, 1, 2].map(r => [0, 1, 2, 3, 4].map(c => (r * 5 + c) % 3 === 0
            ? O(346 + c * 14, 150 + r * 15, 4.5, C.cyan, { stroke: null }) : R(341 + c * 14, 147 + r * 15, 10, 6, 2, C.siteL, { stroke: null })).join('')).join('')
          /* clock */
          + R(426, 134, 88, 62, 10, C.soft, { w: 3.5 }) + O(470, 165, 22, C.white, { w: 4 }) + P('M470 165 L470 151 M470 165 L481 171', { w: 4 })
          /* password: padlock + masked dots */
          + R(330, 204, 88, 62, 10, C.soft, { w: 3.5 }) + P('M352 228 L352 220 Q352 210 362 210 Q372 210 372 220 L372 228', { w: 4 }) + R(344, 227, 36, 26, 5, C.amber, { w: 3.5 })
          + O(392, 236, 4, C.ink, { stroke: null }) + O(404, 236, 4, C.ink, { stroke: null }) + O(392, 248, 4, C.ink, { stroke: null }) + O(404, 248, 4, C.ink, { stroke: null })
          /* token: three joined segments */
          + R(426, 204, 88, 62, 10, C.soft, { w: 3.5 }) + R(436, 226, 20, 18, 4, C.red, { w: 3 }) + R(462, 226, 20, 18, 4, C.site, { w: 3 }) + R(488, 226, 18, 18, 4, C.green, { w: 3 })
          + O(459, 235, 2.5, C.ink, { stroke: null }) + O(485, 235, 2.5, C.ink, { stroke: null })
          + O(322, 250, 18) }) },

  /* Misc: the section for handy tools that don't fit elsewhere. Bolt rests a hand on an open box of odds and ends:
     a course card with a play button and a graduation cap (the LinkedIn Learning tool), a lightbulb and a puzzle piece. */
  { id: 'tools-misc', vb: [57, 0, 505, 425], alt: 'Bolt resting a hand on an open box of odds and ends. Out of it rise a course card with a play button and a graduation cap, a lightbulb and a puzzle piece.',
    svg: () => {
      const back = P('M344 262 L372 236 L532 236 L504 262 Z', { fill: C.mid, w: 4 });
      const card = R(354, 78, 112, 78, 12, C.white, { w: 4 }) + R(366, 90, 88, 46, 8, C.visor, { w: 3 }) + P('M402 101 L402 125 L422 113 Z', { fill: C.cyan, stroke: C.cyan, w: 3 })
        + P('M366 146 L414 146', { stroke: C.mid, w: 5 }) + P('M422 146 L440 146', { stroke: C.siteL, w: 5 })
        /* graduation cap on the card's corner */
        + P('M470 88 L470 102 Q488 112 506 102 L506 88', { fill: C.site, w: 3.5 }) + P('M448 80 L488 64 L528 80 L488 96 Z', { fill: C.site, w: 3.5 })
        + P('M528 80 L528 104', { stroke: C.amber, w: 3.5 }) + O(528, 108, 5, C.amber, { w: 2.5 });
      const bulb = P('M380 234 Q358 226 358 204 Q358 178 384 178 Q410 178 410 204 Q410 226 388 234 Z', { fill: C.amber, w: 4 }) + R(372, 232, 24, 18, 4, C.soft, { w: 3.5 })
        + P('M376 208 Q384 196 392 208', { w: 3 }) + P('M342 186 L332 180 M426 186 L436 180', { stroke: C.amber, w: 4 });
      const puzzle = P('M446 180 L466 180 Q466 168 476 168 Q486 168 486 180 L506 180 L506 198 Q518 198 518 208 Q518 218 506 218 L506 246 L446 246 Z', { fill: C.site, w: 4 });
      const front = P('M344 262 L504 262 L504 392 L344 392 Z', { fill: C.white, w: 4 }) + P('M504 262 L532 236 L532 366 L504 392 Z', { fill: C.soft, w: 4 })
        + R(398, 300, 52, 26, 6, C.soft, { w: 3.5 }) + P('M410 313 L438 313', { stroke: C.mid, w: 4 });
      return shadow(220, 140) + shadow(440, 110) + back + card + bulb + puzzle + front
        + spark(326, 112, 0.8) + spark(548, 160, 0.55, C.cyan)
        + bolt({ face: 'happy', look: [8, -4], tilt: -3, armR: { to: [350, 262], via: [300, 266] } });
    } },

  /* the site assistant: Bolt's head as the chat avatar (the widget button and every answer), and Bolt waving
     next to a speech bubble on the assistant page. */
  { id: 'assistant-avatar', vb: [76, 6, 248, 208], alt: 'Bolt, the site\u2019s robot assistant.',
    svg: () => bolt({ face: 'happy' }) },
  { id: 'assistant', vb: [40, 0, 470, 425], alt: 'Bolt waving hello next to a speech bubble with three dots.',
    svg: () => shadow(200, 110)
      + P('M322 70 Q322 44 348 44 L468 44 Q494 44 494 70 L494 134 Q494 160 468 160 L384 160 L352 190 L356 160 L348 160 Q322 160 322 134 Z', { fill: C.white })
      + O(368, 102, 9, C.site, { stroke: null }) + O(408, 102, 9, C.siteL, { stroke: null }) + O(448, 102, 9, C.cyan, { stroke: null })
      + spark(300, 40, 0.6, C.cyan)
      + bolt({ face: 'happy', look: [6, -2], tilt: 4, armL: { to: [92, 156], via: [96, 236] }, armR: { to: [300, 300], via: [280, 280] } }) }
];
