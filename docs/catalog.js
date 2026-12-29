// The card database on the phone: loading and instant search.
export const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
const num = s => norm(s).replace(/^([a-z]*)0+(?=\d)/, '$1');

export function prepare(raw) {
  const sets = raw.sets.map(([id, name, serieId, serie, date, official], i) => ({ id, name, serieId, serie, date, official, i, cards: [] }));
  const cards = raw.cards.map(([id, number, name, s, r, img, v, p, a]) => {
    const set = sets[s];
    const [kind, stage, from, types, legal] = (raw.play?.[p] || '||||').split('|');
    const c = { id, kind, stage, from, types: types ? types.split('+') : [], standard: legal.includes('S'), expanded: legal.includes('E'), attackText: raw.attacks?.[a] || '', number: number.replace('%3F', '?'), name, set, rarity: raw.rarities[r] || '', variants: v.map(x => raw.variants[x]),
      img: img === 1 ? `https://assets.tcgdex.net/en/${set.serieId}/${set.id}/${number}` : img || null,
      n: norm(name), num: num(number), s: norm(set.name + ' ' + set.serie) };
    set.cards.push(c);
    return c;
  });
  const key = c => (/\d+/.exec(c.number) || [1e9])[0] * 1;
  for (const s of sets) s.cards.sort((a, b) => /^\d/.test(b.number) - /^\d/.test(a.number) || key(a) - key(b) || a.number.localeCompare(b.number));
  return { built: raw.built, sets, cards, byId: new Map(cards.map(c => [c.id, c])) };
}

/** "charizard 4/102", "pikachu 58", "base set 4", "TG12" */
export function search(cat, text, limit = 60) {
  const words = norm(text).replace(/#/g, ' ').replace(/\s*\/\s*/g, '/').split(/\s+/).filter(Boolean);
  if (!words.length) return { hits: [], total: 0 };
  const hits = [];
  for (const c of cat.cards) {
    let score = 0, ok = true;
    for (const w of words) {
      const [a, b] = w.split('/');
      if (b !== undefined) {
        const total = parseInt(b.replace(/^\D+/, ''), 10);
        if (num(a) === c.num && (!total || !/^\d/.test(b) || c.set.official === total)) { score += 60; continue; }
      } else {
        if (/\d/.test(w) && num(w) === c.num) { score += 40; continue; }
        if (c.n === w) { score += 30; continue; }
        if (c.n.startsWith(w)) { score += 20; continue; }
        if (c.n.includes(w)) { score += 10; continue; }
        if (c.s.includes(w)) { score += 5; continue; }
      }
      ok = false; break;
    }
    if (ok) hits.push([score, c]);
  }
  hits.sort((a, b) => b[0] - a[0] || b[1].set.i - a[1].set.i);
  return { hits: hits.slice(0, limit).map(h => h[1]), total: hits.length };
}
