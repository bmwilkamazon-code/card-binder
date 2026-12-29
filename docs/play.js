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
  if (isBasicEnergy(c)) return energyCards(cat, energyType(c)).reduce((n, x) => n + (count.get(x.id) || 0), 0);
  return sameName(cat, c).reduce((n, x) => n + (x.kind === c.kind ? count.get(x.id) || 0 : 0), 0);
}

// ---------- deck focus ----------
export const TYPES = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y', Dragon: '', Colorless: '' }; // Dragon and Colorless have no basic Energy
export const SPEEDS = { any: 'Any speed', fast: 'Fast: 1 Energy or less', medium: 'Medium: 2 Energy', slow: 'Slow: 3 Energy or more' };
export const DAMAGE = { 0: 'Any damage', 50: '50 or more', 100: '100 or more', 150: '150 or more', 200: '200 or more', 250: '250 or more' };
export const TARGETS = { any: 'Any target', active: 'Active Pokémon', both: 'Active and Bench together', bench: 'Bench Pokémon' };
/** Tidy a saved focus, and drop anything unknown. */
export const cleanPlan = p => ({ types: Object.keys(TYPES).filter(t => Array.isArray(p?.types) && p.types.includes(t)), speed: Object.hasOwn(SPEEDS, p?.speed) ? p.speed : 'any', damage: Object.hasOwn(DAMAGE, p?.damage) ? Number(p.damage) : 0, target: Object.hasOwn(TARGETS, p?.target) ? p.target : 'any' });
export const hasPlan = p => p.types.length > 0 || p.speed !== 'any' || p.damage > 0 || p.target !== 'any';
/** Attacks that damage the opponent, from the printed card. hit: a Active, b Bench only, c both, x any one Pokémon. */
export const attacksOf = c => (c.attacks ||= (c.attackText || '').split(',').filter(Boolean).map(t => { const [, cost, dmg, hit] = /^([A-Z]*)(\d+)([abcx])$/.exec(t); return { cost, damage: Number(dmg), hit }; }));
const attackFits = (a, p) => (p.speed === 'any' || (p.speed === 'fast' ? a.cost.length <= 1 : p.speed === 'medium' ? a.cost.length === 2 : a.cost.length >= 3)) && a.damage >= p.damage
  && (p.target === 'any' || (p.target === 'active' ? a.hit !== 'b' : p.target === 'both' ? a.hit === 'c' : a.hit !== 'a'));
/** The strongest attack that suits the focus, or undefined. One attack must meet every choice. */
export const fittingAttack = (c, p) => attacksOf(c).filter(a => attackFits(a, p)).sort((x, y) => y.damage - x.damage)[0];
export const fitsPlan = (c, p) => c.kind === 'Pokemon' && (!p.types.length || c.types.some(t => p.types.includes(t))) && !!fittingAttack(c, p);
export const describeAttack = a => `${a.cost.length} Energy, ${a.damage || 'varying'} damage, ${{ a: 'Active', b: 'Bench', c: 'Active and Bench', x: 'any one Pokémon' }[a.hit]}`;

// ---------- basic Energy ----------
export const energyType = c => { const t = /(\w+) energy$/i.exec(c.name)[1]; return t[0].toUpperCase() + t.slice(1).toLowerCase(); };
const energyCards = (cat, type) => ((cat.energy ||= cat.cards.filter(isBasicEnergy).reduce((m, c) => { const t = energyType(c); return (m[t] ||= []).push(c), m; }, {}))[type] || []);
export const energyTypes = (cat, format) => Object.keys(TYPES).filter(t => TYPES[t] && energyCards(cat, t).some(c => format === 'casual' || c[format]));
/** Basic Energy in the deck now, by type. */
export function energyNow(cat, deck) {
  const by = {}; for (const [id, q] of Object.entries(deck.cards)) { const c = cat.byId.get(id); if (c && isBasicEnergy(c)) by[energyType(c)] = (by[energyType(c)] || 0) + q; }
  return by;
}
/** Card changes that set basic Energy to these amounts: { id: copies }. Never takes the deck above 60. */
export function setEnergy(cat, deck, want, count) {
  const now = energyNow(cat, deck), changes = {}; let room = 60 - Object.values(deck.cards).reduce((a, b) => a + b, 0);
  for (const t of Object.keys(want)) room += Math.max(0, (now[t] || 0) - want[t]);
  for (const [t, n] of Object.entries(want)) {
    const add = Math.min(Math.max(0, n - (now[t] || 0)), room), goal = n > (now[t] || 0) ? (now[t] || 0) + add : n; room -= add;
    const all = energyCards(cat, t), used = all.filter(c => deck.cards[c.id]);
    const keep = used[0] || [...all].sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || !!b.img - !!a.img || b.set.i - a.set.i)[0];
    if (!keep) continue;
    for (const c of used) changes[c.id] = 0;
    changes[keep.id] = Math.max(0, goal);
  }
  return changes;
}
/** How much basic Energy this deck should start with. Total: 6, plus 3 for each Energy its main attacks cost on average, less any Special Energy.
 *  That gives 12 for two-Energy attacks (a common one-fifth guideline) and 15 for three (Pokémon's own beginner guide). Types follow the attack costs. */
export function recommendEnergy(cat, deck, plan) {
  const list = Object.entries(deck.cards).map(([id, qty]) => ({ c: cat.byId.get(id), qty })).filter(x => x.c), mons = list.filter(x => x.c.kind === 'Pokemon');
  const below = new Set(mons.map(x => x.c.from).filter(Boolean)), others = list.reduce((n, x) => n + (isBasicEnergy(x.c) ? 0 : x.qty), 0);
  const main = mons.filter(x => !below.has(x.c.name) && attacksOf(x.c).length).map(x => ({ ...x, a: (fitsPlan(x.c, plan) && fittingAttack(x.c, plan)) || [...attacksOf(x.c)].sort((p, q) => q.damage - p.damage)[0] }));
  if (!main.length) return null;
  const copies = main.reduce((n, x) => n + x.qty, 0), avg = main.reduce((n, x) => n + x.a.cost.length * x.qty, 0) / copies;
  const special = list.reduce((n, x) => n + (x.c.kind === 'Energy' && !isBasicEnergy(x.c) ? x.qty : 0), 0), room = Math.max(0, 60 - others);
  const weight = {}, least = {};
  for (const [t, l] of Object.entries(TYPES)) if (l) for (const x of main) { const n = x.a.cost.split(l).length - 1; if (n) { weight[t] = (weight[t] || 0) + n * x.qty; least[t] = Math.max(least[t] || 0, n); } }
  if (!Object.keys(weight).length) for (const t of plan.types.filter(t => TYPES[t]).length ? plan.types.filter(t => TYPES[t]) : [...new Set(main.flatMap(x => x.c.types))].filter(t => TYPES[t])) { weight[t] = 1; least[t] = 1; }
  const types = Object.keys(weight), full = Math.max(Object.values(least).reduce((a, b) => a + b, 0), Math.round(6 + 3 * avg) - special), total = Math.min(room, full), by = {};
  if (!types.length) return { total, full, avg, special, by, anyType: true };
  const sum = types.reduce((n, t) => n + weight[t], 0); // share out by need, largest remainder first
  for (const t of types) by[t] = Math.floor(total * weight[t] / sum);
  for (const t of [...types].sort((a, b) => (total * weight[b] / sum) % 1 - (total * weight[a] / sum) % 1)) if (Object.values(by).reduce((a, b) => a + b, 0) < total) by[t]++;
  for (const t of types) while (by[t] < least[t]) { const rich = types.filter(u => by[u] > least[u]).sort((a, b) => by[b] - by[a])[0]; if (!rich) break; by[rich]--; by[t]++; }
  return { total, full, avg, special, by };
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
export function swapIsSound(cat, deck, out, into) { // no `out` means simply adding a card, which needs room
  if (out ? !deck.cards[out] : Object.values(deck.cards).reduce((x, y) => x + y, 0) >= 60) return false;
  const cards = { ...deck.cards, [into]: (deck.cards[into] || 0) + 1 }; if (out && !--cards[out]) delete cards[out];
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
