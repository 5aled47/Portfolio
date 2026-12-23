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
  { id: 'guide', vb: [0, 0, 600, 425], alt: 'Bolt, the site\u2019s robot mascot, waving and pointing at a signpost with three arrows.',
    svg: () => shadow(200, 110) + shadow(480, 70)
      + R(466, 92, 18, 304, 6, C.mid, { w: 4 })
      + P('M392 104 L548 104 L574 128 L548 152 L392 152 Z', { fill: C.white }) + O(416, 128, 11, C.site, { w: 3.5 }) + P('M438 122 L520 122 M438 136 L498 136', { stroke: C.mid, w: 5 })
      + P('M560 172 L404 172 L378 196 L404 220 L560 220 Z', { fill: C.white }) + O(420, 196, 11, C.amber, { w: 3.5 }) + P('M442 190 L536 190 M442 204 L510 204', { stroke: C.mid, w: 5 })
      + P('M392 240 L548 240 L574 264 L548 288 L392 288 Z', { fill: C.white }) + O(416, 264, 11, C.green, { w: 3.5 }) + P('M438 258 L520 258 M438 272 L490 272', { stroke: C.mid, w: 5 })
      + bolt({ face: 'happy', look: [8, 0], tilt: 4, armL: { to: [92, 156], via: [96, 236] }, armR: { to: [362, 196] } }) },

  { id: 'explorer', vb: [40, 0, 330, 425], alt: 'Bolt studying an unfolded map with three milestones joined by a dotted path.',
    svg: () => shadow(200, 110)
      + bolt({ face: 'curious', look: [2, 7], tilt: 8, ...mapArms, held: mapPanels()
        + P('M126 330 Q156 282 200 312 T280 280', { stroke: C.site, w: 4, dash: '2 10' })
        + O(126, 330, 9, C.amber, { w: 3.5 }) + O(200, 312, 9, C.site, { w: 3.5 }) + O(280, 280, 11, C.green, { w: 3.5 }) }) },

  { id: 'operator', vb: [-30, 0, 620, 425], alt: 'Bolt at a desk, typing on a laptop with a terminal open, next to a server rack.',
    svg: () => shadow(270, 280)
      + R(-14, 178, 74, 214, 10, C.soft) + [0, 1, 2, 3].map(i => R(-4, 192 + i * 48, 54, 34, 6, C.white, { w: 3.5 }) + O(36, 209 + i * 48, 4.5, [C.green, C.amber, C.site, C.green][i], { stroke: null })
        + P(`M6 ${203 + i * 48} L24 ${203 + i * 48} M6 ${215 + i * 48} L20 ${215 + i * 48}`, { stroke: C.grey, w: 3 })).join('')
      + bolt({ face: 'focused', look: [10, 4], tilt: 3, armL: { to: [196, 308] }, armR: { to: [350, 300], via: [300, 304] },
        held: desk(130, 460) + laptop(334, 160, 206, 128, P('M362 196 L372 202 L362 208 M380 208 L430 208', { stroke: C.cyan, w: 4 })
          + P('M362 228 L470 228 M362 246 L446 246', { stroke: C.slate, w: 5 }) + R(362, 256, 12, 14, 2, C.cyan, { stroke: null })) }) },

  { id: 'troubleshooter', vb: [0, 0, 600, 425], alt: 'Bolt holding a magnifying glass over a network of technology icons: DNS, Linux, cloud, databases, websites and networking.',
    svg: () => {
      const n = { dns: [440, 70], cloud: [542, 132], term: [380, 172], db: [500, 228], net: [556, 330], page: [428, 318] };
      const edge = (a, b) => `M${n[a][0]} ${n[a][1]} L${n[b][0]} ${n[b][1]}`;
      return shadow(200, 110) + P([edge('dns', 'term'), edge('dns', 'cloud'), edge('term', 'db'), edge('cloud', 'db'), edge('db', 'net'), edge('db', 'page'), edge('term', 'page')].join(' '), { stroke: C.siteL, w: 3.5, op: 0.8 })
        + node(...n.dns, 28, ICON.globe(...n.dns)) + node(...n.cloud, 28, ICON.cloud(...n.cloud)) + node(...n.term, 28, ICON.terminal(...n.term))
        + node(...n.db, 28, ICON.db(...n.db)) + node(...n.net, 28, ICON.net(...n.net)) + node(...n.page, 28, ICON.page(...n.page))
        + bolt({ face: 'curious', look: [10, 0], tilt: -3, armR: { to: [304, 238], via: [290, 268] }, held: magnifier(304, 238, 380, 172, 40) });
    } },

  { id: 'inventor', vb: [30, 0, 570, 425], alt: 'Bolt holding up a building block next to a stack of blocks and a laptop showing a bar chart.',
    svg: () => shadow(330, 260)
      + desk(300, 280)
      + R(318, 266, 52, 52, 8, C.site, { w: 4 }) + R(376, 266, 52, 52, 8, C.amber, { w: 4 }) + R(346, 214, 52, 52, 8, C.green, { w: 4 })
      + laptop(452, 200, 116, 92, R(476, 252, 14, 26, 2, C.cyan, { stroke: null }) + R(500, 238, 14, 40, 2, C.amber, { stroke: null }) + R(524, 224, 14, 54, 2, C.green, { stroke: null }))
      + spark(430, 190, 0.8) + spark(300, 150, 0.6, C.cyan)
      + bolt({ face: 'excited', look: [4, -2], tilt: -4, armL: { to: [86, 176], via: [96, 244] }, armR: { to: [308, 292], via: [286, 290] },
        over: G('rotate(-12 82 136)', R(56, 108, 52, 52, 8, C.amber, { w: 4 })) }) },

  { id: 'teammate', vb: [10, 0, 400, 425], alt: 'Bolt calmly holding a compass, with two linked rings, a key and a check mark around him.',
    svg: () => shadow(210, 110)
      + node(66, 100, 30, O(57, 100, 11, 'none', { stroke: C.site, w: 5 }) + O(75, 100, 11, 'none', { stroke: C.amber, w: 5 }))
      + node(352, 84, 30, ICON.key(352, 84)) + node(366, 190, 30, ICON.check(366, 190))
      + bolt({ face: 'calm', look: [0, 2], tilt: -4, armL: { to: [170, 316], via: [140, 300], front: true }, armR: { to: [250, 316], via: [262, 300], front: true },
        held: O(210, 300, 44) + O(210, 300, 34, C.soft, { w: 3 }) + P('M210 262 L210 270 M210 330 L210 338 M172 300 L180 300 M240 300 L248 300', { stroke: C.grey, w: 3 })
          + P('M210 268 L219 300 L201 300 Z', { fill: C.red, w: 3 }) + P('M210 332 L219 300 L201 300 Z', { fill: C.site, w: 3 }) + O(210, 300, 5, C.ink, { stroke: null }) }) },

  { id: 'stargazer', vb: [0, 0, 560, 425], alt: 'Bolt looking through a telescope at the stars, next to a speech bubble of characters from different languages.',
    svg: () => shadow(290, 230)
      + R(28, 36, 104, 60, 20, C.white, { w: 4 }) + P('M56 96 L50 114 L76 96', { fill: C.white, w: 4 })
      + P('M46 58 L62 58 M54 58 L54 78 M72 56 Q84 68 74 80 M92 60 L112 60 M102 60 Q100 72 92 80 M104 70 L112 80', { stroke: C.slate, w: 3.5 })
      + spark(150, 36, 0.7, C.cyan) + spark(470, 36) + spark(540, 92, 0.6, C.cyan) + O(530, 200, 12, C.site, { w: 3.5 }) + E(530, 200, 22, 6, 'none', { stroke: C.amber, w: 3.5 })
      + P('M400 136 L346 392 M400 136 L404 392 M400 136 L462 392', { w: 15 }) + P('M400 136 L346 392 M400 136 L404 392 M400 136 L462 392', { stroke: C.mid, w: 8 })
      + bolt({ face: 'wink', look: [10, -2], tilt: 12, armR: { to: [324, 190], via: [292, 222] },
        held: G('rotate(-18 400 130)', R(286, 116, 40, 28, 8, C.soft, { w: 4 }) + R(320, 108, 180, 44, 16) + R(350, 108, 12, 44, 0, C.site, { w: 4 }) + R(468, 98, 46, 64, 14)) }) },

  /* ---------------- case studies (same idea: Bolt investigating a diagram) ---------------- */
  { id: 'case-kinsta', vb: [0, 0, 600, 425], alt: 'Bolt inspecting a stack of six layers, from the customer down through DNS, the web server, the application and the database to the cloud, with a magnifying glass.',
    svg: () => {
      const icons = [ICON.person, ICON.globe, ICON.server, ICON.code, ICON.db, ICON.cloud];
      return shadow(200, 110) + P('M352 70 L352 350', { stroke: C.siteL, w: 3, dash: '2 9' })
        + icons.map((ic, i) => { const y = 48 + i * 56; return O(352, y + 20, 5, C.site, { stroke: null }) + R(370, y, 184, 40, 12, C.white, { stroke: i === 4 ? C.site : C.ink, w: 4 })
          + ic(396, y + 20) + P(`M424 ${y + 14} L528 ${y + 14} M424 ${y + 27} L494 ${y + 27}`, { stroke: C.mid, w: 5 }); }).join('')
        + bolt({ face: 'focused', look: [10, 4], tilt: -2, armR: { to: [306, 300], via: [290, 290] }, held: magnifier(306, 300, 410, 292, 38) });
    } },

  { id: 'case-whc', vb: [0, 0, 600, 425], alt: 'Bolt inspecting a team workflow with a magnifying glass: three people feed into two process steps that end in a check mark.',
    svg: () => shadow(200, 110)
      + P('M408 112 L444 166 M470 112 L470 166 M532 112 L496 166 M470 210 L470 246 M470 290 L470 320', { stroke: C.siteL, w: 4 })
      + node(408, 86, 26, ICON.person(408, 86, C.site)) + node(470, 86, 26, ICON.person(470, 86, C.amber)) + node(532, 86, 26, ICON.person(532, 86, C.green))
      + R(406, 166, 128, 44, 12) + P('M426 182 L508 182 M426 194 L482 194', { stroke: C.mid, w: 5 })
      + R(406, 246, 128, 44, 12) + P('M426 262 L508 262 M426 274 L490 274', { stroke: C.mid, w: 5 })
      + ICON.check(470, 340)
      + bolt({ face: 'focused', look: [10, 2], tilt: -2, armR: { to: [306, 296], via: [290, 288] }, held: magnifier(306, 296, 400, 252, 38) }) },

  { id: 'case-oxabox', vb: [0, 0, 600, 425], alt: 'Bolt plugging the last cable into one central hub that already joins several separate systems.',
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
  { id: 'researcher', vb: [30, 0, 360, 425], alt: 'Bolt reading an open book, with a small stack of notes and a pencil beside him.',
    svg: () => shadow(220, 140)
      + R(300, 372, 80, 14, 4, C.soft, { w: 4 }) + R(306, 358, 74, 14, 4, C.white, { w: 4 }) + P('M312 344 L372 330', { w: 12 }) + P('M312 344 L372 330', { stroke: C.amber, w: 6 })
      + bolt({ face: 'focused', look: [0, 9], tilt: 6, armL: { to: [128, 304], via: [126, 270], front: true }, armR: { to: [272, 304], via: [276, 270], front: true },
        held: P('M200 300 Q162 284 124 290 L124 350 Q162 344 200 358 Z', { fill: C.white }) + P('M200 300 Q238 284 276 290 L276 350 Q238 344 200 358 Z', { fill: C.white })
          + P('M140 306 Q162 302 186 310 M140 320 Q162 316 186 324 M140 334 Q158 330 176 336 M214 310 Q238 302 260 306 M214 324 Q238 316 260 320', { stroke: C.mid, w: 4 }) }) },

  /* ---------------- 404 ---------------- */
  { id: 'lost', vb: [40, 0, 400, 425], alt: 'Bolt, confused, holding a folded map whose dotted route stops in the middle, with a fallen map pin and a question mark nearby.',
    svg: () => shadow(230, 150)
      + P('M330 54 Q330 34 350 34 Q370 34 370 52 Q370 66 352 72 L352 86', { stroke: C.amber, w: 9 }) + O(352, 104, 6, C.amber, { stroke: null })
      + G('rotate(72 372 372)', P('M372 330 Q396 330 396 352 Q396 372 372 398 Q348 372 348 352 Q348 330 372 330 Z', { fill: C.red }) + O(372, 352, 8, C.white, { w: 3 }) + P('M362 336 L372 348 L366 360', { stroke: C.white, w: 3 }))
      + bolt({ face: 'confused', look: [-4, 5], tilt: -10, ...mapArms, held: mapPanels()
        + P('M126 330 Q152 296 184 318 T236 300', { stroke: C.amber, w: 4, dash: '2 10' }) + O(126, 330, 9, C.site, { w: 3.5 })
        + P('M254 290 L266 302 M266 290 L254 302', { stroke: C.slate, w: 4 }) }) },

  /* ---------------- Hosting Toolkit: one per section landing page ---------------- */
  { id: 'tools-dashboard', vb: [40, 0, 480, 425], alt: 'Bolt resting a hand on an open toolbox full of tools.',
    svg: () => shadow(310, 210)
      + wrench(340, 292, 356, 222) + P('M452 292 L470 236', { w: 18 }) + P('M452 292 L470 236', { stroke: C.amber, w: 10 }) + P('M470 236 L478 208', { w: 7 })
      + R(300, 300, 192, 92, 12, C.site) + R(292, 284, 208, 26, 8, C.blue) + R(332, 322, 18, 12, 3, C.amber, { w: 3.5 }) + R(442, 322, 18, 12, 3, C.amber, { w: 3.5 })
      + bolt({ face: 'happy', look: [6, 0], tilt: 3, armR: { to: [304, 282], via: [284, 270] } }) },

  { id: 'tools-dns', vb: [0, 0, 600, 425], alt: 'Bolt pointing at a map of connected domain nodes.',
    svg: () => {
      const n = [[372, 80], [480, 112], [410, 196], [520, 236], [392, 300], [540, 340]];
      return shadow(200, 110) + P('M372 80 L480 112 L410 196 L372 80 M480 112 L520 236 L410 196 L392 300 L540 340 L520 236', { stroke: C.siteL, w: 3.5, op: 0.8 })
        + n.map(([x, y], i) => node(x, y, i === 2 ? 30 : 24, ICON.globe(x, y), i === 2 ? C.site : C.ink)).join('')
        + bolt({ face: 'curious', look: [10, 0], tilt: -3, armR: { to: [350, 206] } });
    } },

  { id: 'tools-email', vb: [0, 0, 560, 425], alt: 'Bolt holding up an envelope, with a check mark, a key and a shield floating above it for SPF, DKIM and DMARC.',
    svg: () => shadow(220, 120)
      + P('M344 104 L338 170 M420 82 L360 170 M496 116 L380 176', { stroke: C.siteL, w: 3, dash: '2 9' })
      + node(344, 80, 26, ICON.check(344, 80)) + node(420, 58, 26, ICON.key(420, 58)) + node(496, 92, 26, ICON.shield(496, 92))
      + bolt({ face: 'focused', look: [8, -4], tilt: -4, armR: { to: [300, 234] },
        over: G('rotate(-10 335 212)', R(282, 174, 110, 76, 6) + P('M285 178 L337 216 L389 178', { w: 4 }) + O(337, 222, 21, C.site, { w: 4 }) + O(337, 222, 7, 'none', { stroke: C.white, w: 3.5 }) + P('M344 222 Q346 232 353 227', { stroke: C.white, w: 3.5 }))
          + O(300, 234, 18) }) },

  { id: 'tools-ssl', vb: [20, 0, 440, 425], alt: 'Bolt holding a blue shield with a check mark and a certificate with a gold seal.',
    svg: () => shadow(210, 130)
      + bolt({ face: 'happy', look: [6, -2], tilt: 3, armL: { to: [146, 292], via: [134, 270], front: true }, armR: { to: [296, 236] },
        held: P('M120 240 L168 258 L168 298 Q168 338 120 360 Q72 338 72 298 L72 258 Z', { fill: C.site }) + P('M98 300 L114 316 L144 284', { stroke: C.white, w: 9 }),
        over: G('rotate(8 350 210)', R(288, 160, 124, 92, 8) + P('M306 184 L392 184 M306 200 L380 200 M306 216 L360 216', { stroke: C.mid, w: 5 })
          + P('M380 232 L372 262 L384 256 L392 266 L396 236', { fill: C.amber, w: 3 }) + O(388, 228, 15, C.amber, { w: 4 })) + O(296, 236, 18) }) },

  { id: 'tools-performance', vb: [0, 0, 540, 425], alt: 'Bolt pointing excitedly at a speedometer whose needle is in the green.',
    svg: () => shadow(300, 230)
      + R(410, 262, 20, 124, 6, C.mid, { w: 4 }) + R(368, 380, 104, 14, 6, C.mid, { w: 4 })
      + P('M330 262 A90 90 0 0 1 510 262 Z', { fill: C.white })
      + P('M350 258 A70 70 0 0 1 385 197.4', { stroke: C.red, w: 12 }) + P('M385 197.4 A70 70 0 0 1 455 197.4', { stroke: C.amber, w: 12 }) + P('M455 197.4 A70 70 0 0 1 490 258', { stroke: C.green, w: 12 })
      + P('M420 256 L464 218', { w: 7 }) + O(420, 256, 10, C.ink, { stroke: null })
      + bolt({ face: 'excited', look: [8, -2], tilt: 4, armR: { to: [330, 212], via: [300, 232] } }) },

  { id: 'tools-wordpress', vb: [0, 0, 540, 425], alt: 'Bolt adjusting a small website dashboard on an easel with a wrench.',
    svg: () => shadow(300, 230)
      + P('M384 290 L352 394 M450 290 L482 394', { w: 15 }) + P('M384 290 L352 394 M450 290 L482 394', { stroke: C.mid, w: 8 })
      + R(326, 104, 196, 196, 14) + P('M326 140 L522 140', { w: 4 }) + O(344, 122, 5, C.red, { stroke: null }) + O(360, 122, 5, C.amber, { stroke: null }) + O(376, 122, 5, C.green, { stroke: null })
      + R(338, 152, 44, 136, 6, C.panel, { w: 3 }) + P('M348 170 L372 170 M348 186 L366 186 M348 202 L370 202', { stroke: C.siteL, w: 4 })
      + R(392, 152, 118, 40, 6, C.soft, { w: 3 }) + R(392, 200, 54, 88, 6, C.blueL, { w: 3 }) + R(456, 200, 54, 88, 6, C.soft, { w: 3 })
      + bolt({ face: 'focused', look: [10, 0], tilt: -3, armR: { to: [312, 250], via: [290, 268] }, held: wrench(312, 250, 352, 214) }) },

  { id: 'tools-server', vb: [0, 0, 500, 425], alt: 'Bolt turning a dial on a server rack fitted with sliders and status lights.',
    svg: () => shadow(270, 200)
      + R(330, 60, 150, 334, 14, C.soft)
      + [0, 1, 2, 3, 4].map(i => { const y = 76 + i * 62, k = [384, 410, 368, 398, 420][i];
        return R(344, y, 122, 48, 8, C.white, { w: 4 }) + P(`M358 ${y + 24} L428 ${y + 24}`, { stroke: C.mid, w: 6 }) + R(k - 6, y + 15, 12, 18, 3, C.site, { w: 3 })
          + O(448, y + 24, 9, C.amber, { w: 3.5 }) + O(452, y + 12, 3, i === 3 ? C.amber : C.green, { stroke: null }); }).join('')
      + bolt({ face: 'focused', look: [10, 0], tilt: -2, armR: { to: [344, 210], via: [300, 236] } }) },

  { id: 'tools-guides', vb: [0, 0, 540, 425], alt: 'Bolt examining a warning sign through a large magnifying glass.',
    svg: () => shadow(200, 110)
      + P('M432 112 L496 222 L368 222 Z', { fill: C.amber }) + P('M432 146 L432 186', { w: 9 }) + O(432, 204, 5.5, C.ink, { stroke: null })
      + bolt({ face: 'curious', look: [10, -2], tilt: -3, armR: { to: [306, 250], via: [292, 270] }, held: magnifier(306, 250, 414, 184, 48) }) },

  { id: 'tools-utilities', vb: [20, 0, 480, 425], alt: 'Bolt holding up a handful of tools: a wrench, a screwdriver and a ruler.',
    svg: () => shadow(210, 120)
      + bolt({ face: 'happy', look: [6, -4], tilt: 3, armR: { to: [322, 178], via: [300, 236] },
        held: G('rotate(-22 322 178)', R(322, 164, 128, 26, 4, C.amber, { w: 4 }) + P('M346 164 L346 176 M368 164 L368 171 M390 164 L390 176 M412 164 L412 171 M434 164 L434 176', { w: 3 }))
          + wrench(322, 178, 300, 72) + P('M322 178 L372 104', { w: 18 }) + P('M322 178 L372 104', { stroke: C.amber, w: 10 }) + P('M372 104 L398 68', { w: 8 }) + P('M372 104 L398 68', { stroke: C.mid, w: 3 }) }) }
];
