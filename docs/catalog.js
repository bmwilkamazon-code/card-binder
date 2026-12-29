// The card database on the phone: loading and instant search.
import { variantLabel } from './variants.js';
export const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
const num = s => norm(s).replace(/^([a-z]*)0+(?=\d)/, '$1');

export function prepare(raw) {
  const sets = raw.sets.map(([id, name, serieId, serie, date, official, codes], i) => ({ id, name, serieId, serie, date, official, codes: (codes || '').split(' ').filter(Boolean), i, cards: [] }));
  const told = raw.variants.map(v => norm(variantLabel(v)));
  const cards = raw.cards.map(([id, number, name, s, r, img, v, p, a, pics]) => {
    const set = sets[s];
    const [kind, stage, from, types, legal] = (raw.play?.[p] || '||||').split('|');
    const c = { id, kind, stage, from, types: types ? types.split('+') : [], standard: legal.includes('S'), expanded: legal.includes('E'), attackText: raw.attacks?.[a] || '', number: number.replace('%3F', '?'), name, set, rarity: raw.rarities[r] || '', variants: v.map(x => raw.variants[x]),
      img: img === 1 ? `https://assets.tcgdex.net/en/${set.serieId}/${set.id}/${number}` : img || null, pics: pics || null,
      n: norm(name), num: num(number), s: norm(set.name + ' ' + set.serie), x: `${norm(raw.rarities[r] || '')} ${v.map(i => told[i]).join(' ')}` };
    set.cards.push(c);
    return c;
  });
  const key = c => (/\d+/.exec(c.number) || [1e9])[0] * 1;
  for (const s of sets) s.cards.sort((a, b) => /^\d/.test(b.number) - /^\d/.test(a.number) || key(a) - key(b) || a.number.localeCompare(b.number));
  return { built: raw.built, sets, cards, byId: new Map(cards.map(c => [c.id, c])) };
}

const splitWords = s => s.split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/\d/.test(w));
/** Letters to add, drop, change or swap to get from one word to the other, giving up past `max`. */
function apart(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let two = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, two[j - 2] + 1);
      row.push(n); if (n < low) low = n;
    }
    if (low > max) return max + 1;
    two = one; one = row;
  }
  return one[b.length];
}
/** The nearest real words to a misspelt one. Half-typed words count too. */
function nearest(cat, w) {
  cat.words ||= [...new Set(cat.cards.flatMap(c => splitWords(c.n)).concat(cat.sets.flatMap(s => splitWords(norm(s.name)))))];
  const max = w.length < 4 ? 0 : w.length < 7 ? 1 : 2; if (!max) return [];
  let best = max + 1, out = [];
  for (const x of cat.words) {
    const d = Math.min(apart(w, x, max), x.length > w.length ? apart(w, x.slice(0, w.length), max) + 0.5 : 99);
    if (d < best) { best = d; out = [x]; } else if (d === best && Math.floor(d) <= max) out.push(x);
  }
  return Math.floor(best) <= max ? out.slice(0, 6) : [];
}
/** How well one typed word fits a card, or 0. */
function fit(c, w) {
  const [a, b] = w.split('/');
  if (b !== undefined) {
    const total = parseInt(b.replace(/^\D+/, ''), 10);
    return num(a) === c.num && (!total || !/^\d/.test(b) || c.set.official === total) ? 60 : 0;
  }
  if (/\d/.test(w)) { if (num(w) === c.num) return 40; if (/^\d+$/.test(w) && /^[a-z]+\d+$/.test(c.num) && c.num.replace(/^[a-z]+/, '') === num(w)) return 15; }
  if (c.n === w) return 30;
  if (c.n.startsWith(w)) return c.n[w.length] === ' ' ? 25 : 20;
  if (c.n.includes(w)) return 10;
  if (c.set.codes.includes(w)) return 8;
  if (c.s.includes(w)) return 5;
  return c.x.includes(w) ? 3 : 0;
}

/**
 * "charizard 4/102", "pikachu 58", "base set 4", "TG12", "ASR 30", "exeggcute master ball".
 * Misspelt words are corrected. If nothing fits every word, the closest cards come back with `close` set.
 */
export function search(cat, text, limit = 60) {
  const words = norm(text).replace(/[#&,()]/g, ' ').replace(/\s*\/\s*/g, '/').split(/\s+/).filter(w => w && w !== '/');
  if (!words.length) return { hits: [], total: 0, close: false };
  const run = (tries, least) => {
    const hits = [];
    for (const c of cat.cards) {
      let score = 0, met = 0, lost = 0, named = false;
      for (const t of tries) { let top = 0; for (const w of t) top = Math.max(top, fit(c, w)); if (top) { score += top; met++; named ||= top >= 10; } else if (++lost > tries.length - least) break; }
      if (met >= least && named) hits.push([met * 1000 + score, c]); else if (met === tries.length) hits.push([met * 1000 + score, c]);
    }
    return hits.sort((a, b) => b[0] - a[0] || b[1].set.i - a[1].set.i);
  };
  let tries = words.map(w => [w]), hits = run(tries, words.length), close = false;
  if (!hits.length) {
    tries = words.map(w => /\d/.test(w) || cat.cards.some(c => fit(c, w)) ? [w] : [w, ...nearest(cat, w)]);
    if (tries.some(t => t.length > 1)) hits = run(tries, words.length);
    // Only a list to choose from may show partial matches. A filter must not.
    if (!hits.length && limit < Infinity && words.length > 1) {
      tries = tries.map(t => t[0].includes('/') ? [...t, t[0].split('/')[0]] : t);
      hits = run(tries, words.length); if (!hits.length) for (let n = words.length - 1; n >= Math.ceil(words.length / 2) && !hits.length; n--) hits = run(tries, n);
      close = hits.length > 0;
    }
  }
  return { hits: hits.slice(0, limit).map(h => h[1]), total: hits.length, close };
}
