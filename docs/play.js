// Plain rules for trades and decks. Everything here is worked out from saved cards and prices; nothing is estimated.
export const FORMATS = { standard: 'Standard', expanded: 'Expanded', casual: 'Casual, any card' };
const BASIC_ENERGY = /^(basic )?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/i;
export const isBasicEnergy = c => c.kind === 'Energy' && BASIC_ENERGY.test(c.name);
const sameName = (cat, c) => (cat.byName ||= cat.cards.reduce((m, x) => (m.has(x.name) ? m.get(x.name).push(x) : m.set(x.name, [x]), m), new Map())).get(c.name);

/** Trainers and Energy may be played from any printing if one printing is legal. Pokémon with the same name can be different cards. */
export function isLegal(cat, c, format) {
  if (format === 'casual' || isBasicEnergy(c)) return true;
  return !!c[format] || (c.kind !== 'Pokemon' && !!c.kind && sameName(cat, c).some(x => x.kind === c.kind && x[format]));
}
/** Copies owned that can fill this card's place in a deck. `count` is a Map of card id to copies. */
export function copiesFor(cat, c, count) {
  if (c.kind === 'Pokemon' || !c.kind) return count.get(c.id) || 0;
  return sameName(cat, c).reduce((n, x) => n + (x.kind === c.kind ? count.get(x.id) || 0 : 0), 0);
}

/** What is wrong with a deck. `rules` break the game's rules; `tips` are gaps in evolution lines. */
export function checkDeck(cat, deck) {
  const list = Object.entries(deck.cards).map(([id, qty]) => ({ c: cat.byId.get(id), qty })).filter(x => x.c);
  const total = list.reduce((n, x) => n + x.qty, 0), rules = [], tips = [], names = new Map(), have = new Set(list.map(x => x.c.name));
  if (total !== 60) rules.push(`A deck has exactly 60 cards. This one has ${total}.`);
  for (const { c, qty } of list) if (!isBasicEnergy(c)) names.set(c.name, (names.get(c.name) || 0) + qty);
  for (const [n, q] of names) if (q > 4) rules.push(`No more than 4 cards can be named ${n}. This deck has ${q}.`);
  if (total && !list.some(x => x.c.kind === 'Pokemon' && x.c.stage === 'Basic')) rules.push('A deck needs at least one Basic Pokémon.');
  for (const [r, label] of [['ACE SPEC Rare', 'ACE SPEC card'], ['Radiant Rare', 'Radiant Pokémon']]) {
    const q = list.reduce((n, x) => n + (x.c.rarity === r ? x.qty : 0), 0);
    if (q > 1) rules.push(`Only one ${label} is allowed. This deck has ${q}.`);
  }
  const out = list.filter(x => !isLegal(cat, x.c, deck.format)).map(x => x.c.name);
  if (out.length) rules.push(`Not legal in ${FORMATS[deck.format]}: ${[...new Set(out)].join(', ')}.`);
  for (const { c } of list) if (c.from && !have.has(c.from)) tips.push(`${c.name} evolves from ${c.from}, which is not in this deck.`);
  return { total, rules, tips: [...new Set(tips)], list };
}

/** True if swapping one card for another adds no new rule problem and no new gap in an evolution line. */
export function swapIsSound(cat, deck, out, into) {
  if (!deck.cards[out]) return false;
  const cards = { ...deck.cards, [into]: (deck.cards[into] || 0) + 1 }; if (!--cards[out]) delete cards[out];
  const a = checkDeck(cat, deck), b = checkDeck(cat, { ...deck, cards });
  return b.rules.length <= a.rules.length && b.tips.every(t => a.tips.includes(t));
}

/** Compare the two sides of a trade. Lines are { c, variant, qty, usd }. `count` is what is owned now. */
export function compareTrade(cat, { give, get }, count, decks) {
  const sum = l => Math.round(l.reduce((s, x) => s + (x.usd || 0) * x.qty, 0) * 100) / 100, unpriced = [...give, ...get].filter(x => x.usd == null);
  const after = new Map(count);
  for (const x of give) after.set(x.c.id, Math.max(0, (after.get(x.c.id) || 0) - x.qty));
  for (const x of get) after.set(x.c.id, (after.get(x.c.id) || 0) + x.qty);
  const touched = [...new Set([...give, ...get].map(x => x.c))], has = (m, c) => (m.get(c.id) || 0) > 0;
  const size = (m, s) => s.cards.filter(c => has(m, c)).length;
  const sets = [...new Set(touched.map(c => c.set))].map(s => ({ set: s, before: size(count, s), after: size(after, s), of: s.cards.length })).filter(x => x.before !== x.after);
  const deckNotes = [];
  for (const d of decks) for (const [id, need] of Object.entries(d.cards)) {
    const c = cat.byId.get(id); if (!c) continue;
    const a = Math.min(need, copiesFor(cat, c, count)), b = Math.min(need, copiesFor(cat, c, after));
    if (a !== b) deckNotes.push({ good: b > a, text: `${d.name} needs ${need} ${c.name}. You would go from ${a} to ${b}.` });
  }
  const names = new Set(cat.cards.filter(c => has(after, c)).map(c => c.name));
  for (const { c } of get) if (c.from && !has(count, c)) deckNotes.push({ good: names.has(c.from), text: names.has(c.from) ? `${c.name} evolves from ${c.from}, which you have.` : `${c.name} evolves from ${c.from}, which you do not have.` });
  const g = sum(give), t = sum(get), top = Math.max(g, t);
  return { give: g, get: t, diff: Math.round((t - g) * 100) / 100, unpriced, even: top > 0 && Math.abs(t - g) <= top * 0.1, sets, deckNotes,
    fresh: touched.filter(c => !has(count, c) && has(after, c)), lost: touched.filter(c => has(count, c) && !has(after, c)) };
}
