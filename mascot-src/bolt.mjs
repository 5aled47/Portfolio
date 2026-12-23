/* Bolt, the site mascot, as code. Every illustration is built from these parts, so the character stays
 * identical everywhere: same head, visor, ears, antennae, body, legs, outlines and colours as the master
 * drawings in assets/illustrations/bolt-delivered.svg and bolt-failed.svg (from the owner's design canvas).
 * Only the pose (arms, head tilt), the face and the props change between scenes.
 * Coordinates: Bolt stands in a 400 x 435 box, centre x = 200, feet on y = 392 (as in the masters). */

export const C = {
  ink: '#1a2230', white: '#ffffff', soft: '#e3e9f1', mid: '#c4cfdb', grey: '#90a0b2', slate: '#4a5a70',
  blue: '#3d82d1', blueL: '#a8cbf6', visor: '#18233a', gloss: '#3b4a5c', cyan: '#4fd8f0',
  site: '#5b84ff', siteL: '#8aa4ff', amber: '#f5b25c', green: '#28e08c', greenD: '#2e7d32', red: '#b3261e', panel: '#243049'
};

/* ---- tiny SVG helpers (shared with the scenes) ---- */
export const P = (d, o = {}) => `<path d="${d}" fill="${o.fill || 'none'}"${o.stroke !== null ? ` stroke="${o.stroke || C.ink}" stroke-width="${o.w || 5}"` : ''} stroke-linecap="round" stroke-linejoin="round"${o.op ? ` opacity="${o.op}"` : ''}${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${o.t ? ` transform="${o.t}"` : ''}/>`;
export const R = (x, y, w, h, r, fill = C.white, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${o.stroke === null ? '' : ` stroke="${o.stroke || C.ink}" stroke-width="${o.w || 5}"`}${o.op ? ` opacity="${o.op}"` : ''}${o.t ? ` transform="${o.t}"` : ''}/>`;
export const O = (cx, cy, r, fill = C.white, o = {}) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${o.stroke === null ? '' : ` stroke="${o.stroke || C.ink}" stroke-width="${o.w || 5}"`}${o.op ? ` opacity="${o.op}"` : ''}/>`;
export const E = (cx, cy, rx, ry, fill = C.white, o = {}) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${o.stroke === null ? '' : ` stroke="${o.stroke || C.ink}" stroke-width="${o.w || 5}"`}${o.op ? ` fill-opacity="${o.op}"` : ''}/>`;
export const G = (t, inner) => `<g transform="${t}">${inner}</g>`;
/* soft floor shadow, as in the masters */
export const shadow = (cx, rx, cy = 410) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="11" fill="#ffffff" fill-opacity="0.07"/>`;

/* ---- the face (drawn on the visor; visor centre is 200,135) ---- */
const glow = d => P(d, { stroke: C.cyan, w: 16, op: 0.25 }) + P(d, { stroke: C.cyan, w: 7 });
const dot = (x, y, r) => O(x, y, r + 5, C.cyan, { stroke: null, op: 0.25 }) + O(x, y, r, C.cyan, { stroke: null });
const FACES = {
  happy: () => glow('M158 132 Q171 114 184 132 M216 132 Q229 114 242 132 M170 152 Q200 176 230 152'),
  warm: () => glow('M160 130 Q171 118 182 130 M218 130 Q229 118 240 130 M176 153 Q200 170 224 153'),
  calm: () => glow('M158 126 Q171 137 184 126 M216 126 Q229 137 242 126 M176 153 Q200 169 224 153'),
  focused: () => glow('M160 127 L184 127 M216 127 L240 127 M186 158 Q200 165 214 158'),
  curious: () => dot(171, 127, 9) + dot(229, 125, 10) + glow('M214 101 L240 95 M189 160 Q200 154 211 160'),
  confused: () => dot(172, 127, 9) + glow('M216 129 L240 123 M178 162 Q189 152 200 162 Q211 172 222 162'),
  excited: () => glow('M158 132 Q171 114 184 132 M216 132 Q229 114 242 132')
    + P('M172 150 Q200 184 228 150 Z', { fill: C.cyan, stroke: C.cyan, w: 16, op: 0.25 }) + P('M172 150 Q200 184 228 150 Z', { fill: C.cyan, stroke: C.cyan, w: 6 }),
  wink: () => glow('M158 128 Q171 138 184 128 M189 158 Q200 164 211 158') + dot(229, 124, 10)
};

/* ---- arms: a thick outlined stroke from the shoulder, ending in a round hand ---- */
const SH = { L: [152, 250], R: [248, 250] };
function armPath(side, a) {
  const [sx, sy] = SH[side], [x, y] = a.to;
  return a.via ? `M${sx} ${sy} Q${a.via[0]} ${a.via[1]} ${x} ${y}` : `M${sx} ${sy} L${x} ${y}`;
}
const armStroke = d => P(d, { stroke: C.ink, w: 36 }) + P(d, { stroke: C.white, w: 25 });
const hand = ([x, y], fist) => O(x, y, 19) + (fist ? P(`M${x - 9} ${y - 4} L${x + 9} ${y - 6} M${x - 9} ${y + 6} L${x + 9} ${y + 4}`, { stroke: C.mid, w: 3 }) : '');

/* ---- the character ----
 * opts.face   one of FACES        opts.look  [dx, dy] shifts the face on the visor (|d| <= 10)
 * opts.tilt   head tilt in degrees  opts.armL / armR  { to:[x,y], via?:[x,y], front?:true, fist?:true }
 * opts.held   SVG drawn in front of the body and behind the hands (props being held)
 * opts.legs   'stand' (default) or 'none' (hidden behind a desk) */
export function bolt(o = {}) {
  const face = (FACES[o.face] || FACES.happy)();
  const [lx, ly] = o.look || [0, 0];
  const armL = o.armL || { to: [116, 318] }, armR = o.armR || { to: [284, 318] };
  const back = [['L', armL], ['R', armR]].filter(([, a]) => !a.front).map(([s, a]) => armStroke(armPath(s, a))).join('');
  const front = [['L', armL], ['R', armR]].filter(([, a]) => a.front).map(([s, a]) => armStroke(armPath(s, a))).join('');
  const legs = o.legs === 'none' ? '' :
    P('M180 305 L170 360 M222 305 L232 360', { stroke: C.ink, w: 40 }) + P('M180 305 L170 360 M222 305 L232 360', { stroke: C.white, w: 29 })
    + O(176, 334, 10, C.blue, { w: 3 }) + O(226, 334, 10, C.blue, { w: 3 })
    + E(160, 376, 30, 17) + E(242, 376, 30, 17);
  const body = R(140, 214, 120, 104, 42) + P('M150 280 Q200 312 250 280', { stroke: C.soft, w: 8 })
    + O(200, 262, 19, C.blue, { w: 4 }) + O(194, 256, 5, C.blueL, { stroke: null });
  const head = P('M165 64 L150 30 M235 64 L250 30', { stroke: C.mid, w: 5 })
    + O(150, 26, 10, C.blue, { w: 4 }) + O(250, 26, 10, C.blue, { w: 4 })
    + O(106, 138, 24, C.blue) + O(294, 138, 24, C.blue)
    + R(106, 60, 188, 150, 60) + P('M120 170 Q200 214 280 170', { stroke: C.soft, w: 8 })
    + R(128, 84, 144, 102, 42, C.visor, { w: 4 }) + P('M146 108 Q158 94 178 92', { stroke: C.gloss, w: 6 })
    + G(`translate(${lx} ${ly})`, face);
  return legs + back + body + G(`rotate(${o.tilt || 0} 200 214)`, head) + front + (o.held || '')
    + hand(armL.to, armL.fist) + hand(armR.to, armR.fist) + (o.over || '');
}

/* ---- shared props ---- */
/* magnifying glass held at (hx,hy), lens centred at (lx,ly) */
export function magnifier(hx, hy, lx, ly, r = 34) {
  const a = Math.atan2(hy - ly, hx - lx), ex = lx + Math.cos(a) * r, ey = ly + Math.sin(a) * r;
  return P(`M${hx} ${hy} L${ex} ${ey}`, { stroke: C.ink, w: 16 }) + P(`M${hx} ${hy} L${ex} ${ey}`, { stroke: C.amber, w: 8 })
    + O(lx, ly, r, C.cyan, { w: 8, op: 0.2 }) + O(lx, ly, r, 'none', { w: 8 }) + O(lx, ly, r - 6, 'none', { stroke: C.mid, w: 3 })
    + P(`M${lx - r * 0.55} ${ly - r * 0.1} Q${lx - r * 0.5} ${ly - r * 0.5} ${lx - r * 0.1} ${ly - r * 0.58}`, { stroke: C.white, w: 4 });
}
/* small sparkle / star */
export const spark = (x, y, s = 1, fill = C.amber) => P(`M${x} ${y - 14 * s} L${x + 4 * s} ${y - 4 * s} L${x + 14 * s} ${y} L${x + 4 * s} ${y + 4 * s} L${x} ${y + 14 * s} L${x - 4 * s} ${y + 4 * s} L${x - 14 * s} ${y} L${x - 4 * s} ${y - 4 * s} Z`, { fill, stroke: null });
/* round icon node (white disc with outline) */
export const node = (cx, cy, r, inner, ring = C.ink) => O(cx, cy, r, C.white, { stroke: ring, w: 4 }) + inner;
/* line icons, centred on (x,y), about 30px */
export const ICON = {
  globe: (x, y) => O(x, y, 15, C.blueL, { w: 3.5 }) + E(x, y, 7, 15, 'none', { w: 3 }) + P(`M${x - 15} ${y} L${x + 15} ${y}`, { w: 3 }),
  terminal: (x, y) => R(x - 17, y - 13, 34, 26, 5, C.visor, { w: 3.5 }) + P(`M${x - 10} ${y - 4} L${x - 4} ${y} L${x - 10} ${y + 4} M${x} ${y + 5} L${x + 9} ${y + 5}`, { stroke: C.cyan, w: 3 }),
  db: (x, y) => R(x - 13, y - 12, 26, 24, 2, C.blueL, { w: 3.5 }) + E(x, y - 12, 13, 5, C.white, { w: 3.5 }) + P(`M${x - 13} ${y} Q${x} ${y + 8} ${x + 13} ${y}`, { w: 3 }) + P(`M${x - 13} ${y + 12} Q${x} ${y + 20} ${x + 13} ${y + 12}`, { w: 3.5 }),
  cloud: (x, y) => P(`M${x - 14} ${y + 9} Q${x - 22} ${y + 9} ${x - 20} ${y} Q${x - 18} ${y - 8} ${x - 9} ${y - 6} Q${x - 4} ${y - 16} ${x + 6} ${y - 12} Q${x + 14} ${y - 10} ${x + 13} ${y - 2} Q${x + 21} ${y} ${x + 18} ${y + 9} Z`, { fill: C.soft, w: 3.5 }),
  page: (x, y) => R(x - 12, y - 15, 24, 30, 4, C.white, { w: 3.5 }) + P(`M${x - 6} ${y - 6} L${x + 6} ${y - 6} M${x - 6} ${y + 1} L${x + 6} ${y + 1} M${x - 6} ${y + 8} L${x + 2} ${y + 8}`, { stroke: C.grey, w: 3 }),
  code: (x, y) => P(`M${x - 6} ${y - 10} L${x - 15} ${y} L${x - 6} ${y + 10} M${x + 6} ${y - 10} L${x + 15} ${y} L${x + 6} ${y + 10}`, { stroke: C.site, w: 4 }),
  server: (x, y) => R(x - 15, y - 14, 30, 12, 3, C.soft, { w: 3 }) + R(x - 15, y + 2, 30, 12, 3, C.soft, { w: 3 }) + O(x + 8, y - 8, 2.5, C.green, { stroke: null }) + O(x + 8, y + 8, 2.5, C.amber, { stroke: null }),
  lock: (x, y) => P(`M${x - 8} ${y - 2} L${x - 8} ${y - 9} Q${x} ${y - 20} ${x + 8} ${y - 9} L${x + 8} ${y - 2}`, { w: 3.5 }) + R(x - 13, y - 3, 26, 19, 4, C.amber, { w: 3.5 }),
  net: (x, y) => P(`M${x - 11} ${y + 8} L${x} ${y - 9} L${x + 11} ${y + 8} Z`, { stroke: C.grey, w: 3 }) + O(x, y - 9, 5, C.site, { w: 3 }) + O(x - 11, y + 8, 5, C.green, { w: 3 }) + O(x + 11, y + 8, 5, C.amber, { w: 3 }),
  person: (x, y, c = C.blue) => O(x, y - 7, 7, c, { w: 3.5 }) + P(`M${x - 12} ${y + 13} Q${x - 12} ${y + 1} ${x} ${y + 1} Q${x + 12} ${y + 1} ${x + 12} ${y + 13} Z`, { fill: c, w: 3.5 }),
  check: (x, y, c = C.greenD) => O(x, y, 14, c, { w: 3.5 }) + P(`M${x - 6} ${y} L${x - 2} ${y + 5} L${x + 7} ${y - 5}`, { stroke: C.white, w: 3.5 }),
  shield: (x, y, c = C.site) => P(`M${x} ${y - 16} L${x + 13} ${y - 10} L${x + 13} ${y} Q${x + 13} ${y + 11} ${x} ${y + 17} Q${x - 13} ${y + 11} ${x - 13} ${y} L${x - 13} ${y - 10} Z`, { fill: c, w: 3.5 }),
  key: (x, y) => O(x - 7, y, 7, C.amber, { w: 3.5 }) + P(`M${x} ${y} L${x + 15} ${y} M${x + 11} ${y} L${x + 11} ${y + 6} M${x + 15} ${y} L${x + 15} ${y + 5}`, { w: 3.5 })
};
