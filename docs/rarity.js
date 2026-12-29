// Rarity symbols, drawn to match the ones printed on cards. The same rarity name can have a different symbol in a different era.
// A rarity whose printed symbol could not be checked on a real card has none here, and only its name is shown.
const star = (cx = 10, cy = 10, r = 8.5, k = 0.42) => Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * k : r; return `${(cx + q * Math.cos(a)).toFixed(2)},${(cy + q * Math.sin(a)).toFixed(2)}`; }).join(' ');
const INK = '#15141f', GOLD = '#f5a800';
const S = { // one drawing for each kind of mark, in a 20 by 20 box
  circle: [['circle', { cx: 10, cy: 10, r: 6.5, fill: INK }]],
  diamond: [['polygon', { points: '10,2.5 17.5,10 10,17.5 2.5,10', fill: INK }]],
  black: [['polygon', { points: star(), fill: INK }]],
  white: [['polygon', { points: star(), fill: '#fff', stroke: INK, 'stroke-width': 1.3 }]],
  gold: [['polygon', { points: star(), fill: GOLD, stroke: '#7a5200', 'stroke-width': 0.8 }]],
  goldline: [['polygon', { points: star(10, 10.5, 7.6), fill: '#fff', stroke: '#d99200', 'stroke-width': 2.2 }]],
  pink: [['polygon', { points: star(), fill: '#ee2a94', stroke: INK, 'stroke-width': 0.6 }]],
  green: [['polygon', { points: star(), fill: '#35b36a', stroke: INK, 'stroke-width': 0.6 }]],
  teal: [['polygon', { points: star(), fill: '#0f9f83', stroke: INK, 'stroke-width': 0.6 }]],
  outline: [['polygon', { points: star(10, 10.5, 7.8), fill: 'none', stroke: INK, 'stroke-width': 1.5 }]],
  four: [['polygon', { points: '10,1 12.6,7.4 19,10 12.6,12.6 10,19 7.4,12.6 1,10 7.4,7.4', fill: '#ffd75a', stroke: INK, 'stroke-width': 1.6 }]],
  amazing: [...['#e4312b', '#f5a800', '#35b36a', '#2b7de0', '#8a4bd0', '#ee2a94'].map((fill, i) => ['circle', { cx: 10 + 5.2 * Math.cos(i * Math.PI / 3), cy: 10 + 5.2 * Math.sin(i * Math.PI / 3), r: 4, fill }]), ['text', { x: 10, y: 14, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 900, fill: '#fff' }, 'A']],
  promo: [['polygon', { points: star(10, 10, 9.5), fill: INK }], ['rect', { x: 0, y: 8.4, width: 20, height: 5.4, rx: 1, fill: '#fff', stroke: INK, 'stroke-width': 0.8 }], ['text', { x: 10, y: 12.8, 'text-anchor': 'middle', 'font-size': 4.9, 'font-weight': 900, fill: INK }, 'PROMO']],
  pikachu: [['rect', { x: 0.5, y: 4, width: 19, height: 12, rx: 6, fill: '#ffe13a', stroke: INK, 'stroke-width': 1 }], ['text', { x: 10, y: 12.8, 'text-anchor': 'middle', 'font-size': 7.5, 'font-weight': 900, fill: INK }, '/30']],
};
const SAME = { Common: ['circle'], Uncommon: ['diamond'], Rare: ['black'], 'Holo Rare': ['black'], 'Rare Holo': ['black'], 'Double rare': ['black', 'black'],
  'Holo Rare V': ['white'], 'Holo Rare VMAX': ['white'], 'Holo Rare VSTAR': ['white'], 'Radiant Rare': ['white'], 'Rare PRIME': ['white'], 'Secret Rare': ['white'],
  'Illustration rare': ['gold'], 'Special illustration rare': ['gold', 'gold'], 'Hyper rare': ['gold', 'gold', 'gold'], 'Shiny Ultra Rare': ['goldline', 'goldline'],
  'ACE SPEC Rare': ['pink'], 'Amazing Rare': ['amazing'], 'Black White Rare': ['black', 'outline'], 'Mega Attack Rare': ['pink', 'green'], 'Mega Hyper Rare': ['four'],
  'Futuristic Rare': ['teal'], 'Pikachu Rare': ['pikachu'], Promo: ['promo'] };

/** Which marks a card has, for example ['gold', 'gold']. Empty when it is not known. */
export function marksOf(c) {
  const modern = /^(sv|me)/.test(c.set.id) || c.set.id === '30th';
  if (c.rarity === 'Ultra Rare') return modern ? ['white', 'white'] : ['white'];
  if (c.rarity === 'Shiny rare') return modern ? ['goldline'] : c.set.id === 'sma' ? ['white'] : [];
  return Object.hasOwn(SAME, c.rarity) ? SAME[c.rarity] : [];
}
/** The symbol as a picture. The rarity name is always written beside it, so screen readers skip this. */
export function raritySymbol(c) {
  const marks = marksOf(c); if (!marks.length) return null;
  const el = (tag, attrs, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const span = document.createElement('span'), svg = el('svg', { viewBox: `0 0 ${marks.length * 20} 20`, width: marks.length * 16, height: 16 });
  marks.forEach((m, i) => { const g = el('g', { transform: `translate(${i * 20} 0)` }); g.append(...S[m].map(x => el(...x))); svg.append(g); });
  span.className = 'rarity'; span.setAttribute('aria-hidden', 'true'); span.append(svg); return span;
}
