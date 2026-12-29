import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { marketPrice, productFor, doubts } from '../docs/pricing.js';
import { variantKey, variantLabel, variantsOf } from '../docs/variants.js';
import { prepare, search } from '../docs/catalog.js';

const tcg = o => ({ tcgplayer: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { marketPrice: v }])) });
const v = (type, id, prices, more = {}) => ({ type, size: 'standard', thirdParty: { tcgplayer: id }, pricing: tcg(prices), ...more });
const eggP = { normal: 0.06, 'reverse-holofoil': 0.13 };
const egg = { variants_detailed: [v('normal', 1, eggP), v('reverse', 1, eggP), v('reverse', 2, { holofoil: 0.35 }, { foil: 'pokeball' })] };
const flP = { '1st-edition-holofoil': 338.9, 'unlimited-holofoil': 105.58 };
const flareon = { variants_detailed: [v('holo', 9, flP), v('holo', 9, flP, { subtype: 'missing-expansion-symbol' }), v('holo', 9, flP, { stamp: ['1st-edition'] })] };

test('each variant gets its own price', () => {
  assert.equal(marketPrice(egg, 'normal'), 0.06);
  assert.equal(marketPrice(egg, 'reverse'), 0.13);
  assert.equal(marketPrice(egg, 'reverse||pokeball'), 0.35);
  assert.equal(marketPrice(flareon, 'holo'), 105.58);
  assert.equal(marketPrice(flareon, 'holo|||1st-edition'), 338.9);
});
test('a special variant never borrows the plain price', () => {
  assert.equal(marketPrice(flareon, 'holo|missing-expansion-symbol'), null);
  assert.equal(productFor(flareon, 'holo|missing-expansion-symbol'), null);
  assert.equal(marketPrice(flareon, 'nonsense'), null);
});
test('a price that looks wrong is questioned before saving', () => {
  const now = { raw_usd: 100, psa_usd: 1000 };
  assert.equal(doubts({ kind: 'psa10', usd: 1200 }, now).length, 0);
  assert.equal(doubts({ kind: 'psa10', usd: 50 }, now).length, 2);
  assert.equal(doubts({ kind: 'raw', usd: 1500 }, now).length, 2);
  assert.equal(doubts({ kind: 'psa10', usd: 5 }, { raw_usd: null, psa_usd: null }).length, 0);
});
test('the binder saves on this device, and a backup restores it', async () => {
  let mem = {};
  globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const store = await import('../docs/store.js');
  assert.equal(store.addCopies('base1-4', 'holo', 2), 2);
  const p = { card: 'base1-4', variant: 'holo', kind: 'psa10', usd: 500, source: 'PriceCharting', basis: 'sales' };
  assert.equal(store.savePrice(p).psa_usd, 500);
  assert.equal(store.savePrice({ ...p, usd: 5 }).warnings.length, 1);
  assert.throws(() => store.savePrice({ ...p, basis: '' }));
  assert.throws(() => store.savePrice({ ...p, usd: NaN }));
  const file = JSON.parse(JSON.stringify(store.makeBackup()));
  mem = {};
  assert.deepEqual(store.importData(file), { items: 1, prices: 1 });
  assert.deepEqual(store.importData(file), { items: 0, prices: 0 });
  assert.equal(store.listItems()[0].psa_basis, 'sales');
  assert.equal(store.addCopies('base1-4', 'holo', -2), 0);
  assert.equal(store.listItems().length, 0);
  assert.throws(() => store.importData({ format: 'other' }));
});
test('research takes the newest PSA 10 sale only when it was really shown', async () => {
  const { readAnswer } = await import('../docs/research.js'), now = Date.parse('2026-12-28T12:00:00Z');
  const url = 'https://www.pricecharting.com/game/pokemon-base-set/charizard-4', card = { name: 'Charizard', number: '4', set: { name: 'Base Set' }, variants: ['holo'] };
  const sale = (usd, date = '2026-12-01', u = url) => ({ usd, date, url: u }), pc = (usd, shows_sales = true) => ({ usd, url, shows_sales });
  const run = (l, g, { found = url, page = null } = {}) => readAnswer([page ? { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: found, content: { source: { data: page } } } } : { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: found }] },
    { type: 'text', text: JSON.stringify({ latest_psa10_sale: l ? [l] : [], pricecharting_psa10: g ? [g] : [] }) }], now, card, 'Holo');
  let r = run(sale(500), pc(520)); assert.equal(r.best.usd, 500); assert.equal(r.best.basis, 'last'); assert.equal(new Date(r.best.sold).toISOString().slice(0, 10), '2026-12-01'); assert.deepEqual(r.odd, []);
  assert.equal(run(sale(100), pc(520)).odd.length, 1); assert.equal(run(sale(500)).odd.length, 0);
  assert.equal(run(sale(500, '2025-01-01'), pc(520)).best.basis, 'guide'); assert.equal(run(sale(500, '2025-01-01')).best.basis, 'last');
  assert.equal(run(null, pc(520)).best.usd, 520); assert.equal(run(null, pc(520, false)).best.basis, 'estimate'); assert.equal(run().best, null);
  assert.equal(run(sale(1500), null, { page: '2026-12-01 $1,500.00' }).best.usd, 1500); assert.equal(run(sale(1500), null, { page: '2026-12-01 $1,400.00' }).best, null);
  for (const [bad, found] of [[sale(500, 'recently')], [sale(500, '2027-06-01')], [sale(0)], [sale(500), 'https://www.pricecharting.com/other'], [sale(500, '2026-12-01', 'https://notpricecharting.com/x'), 'https://notpricecharting.com/x']]) assert.equal(run(bad, null, { found: found || url }).best, null);
  const other = url.replace('charizard-4', 'charizard-1st-edition-4'); assert.equal(run(sale(500, '2026-12-01', other), null, { found: other }).best.fits, false);
  assert.throws(() => readAnswer([{ type: 'text', text: 'hello' }]));
});
test('the sale date is kept, survives a backup, and odd sales are held', async () => {
  const store = await import('../docs/store.js'), sold = Date.parse('2026-12-01T12:00:00Z'), e = { card: 't-sale', variant: 'holo', kind: 'psa10', usd: 50, source: 'PriceCharting', basis: 'last', sold };
  assert.ok(store.savePrice({ ...e, odd: ['Far off.'] }).warnings); const v = store.savePrice(e); assert.equal(v.psa_usd, 50); assert.equal(v.psa_sold, sold);
  const b = store.makeBackup(), p = b.prices.find(x => x.card === 't-sale'); assert.equal(p.sold, sold); assert.throws(() => store.importData({ ...b, prices: [{ ...p, sold: 'x' }] }));
});
test('guide estimates are never shown as a value', async () => {
  let mem = {};
  globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const store = await import('../docs/store.js'), p = { card: 'base1-4', variant: 'holo', kind: 'psa10', source: 'PriceCharting' };
  store.importData({ format: 'card-binder-1', items: [{ card: 'base1-4', variant: 'holo', qty: 1 }], prices: [{ ...p, usd: 500, basis: 'sales', checked: 1000 }, { ...p, usd: 9000, basis: 'estimate', checked: 2000 }] });
  assert.equal(store.listItems()[0].psa_usd, 500);
  assert.throws(() => store.savePrice({ ...p, usd: 700, basis: 'unchecked' }));
});
test('labels read like a collector would say them', () => {
  assert.equal(variantLabel('reverse||pokeball'), 'Reverse holo, Poké Ball pattern');
  assert.equal(variantLabel(variantKey({ type: 'holo', subtype: 'shadowless', stamp: ['1st-edition'], size: 'standard' })), 'Holo, Shadowless, 1st Edition');
  assert.equal(variantsOf({ variants: { normal: true, reverse: true } }).length, 2);
});

const raw = JSON.parse(readFileSync(new URL('../docs/data/catalog.json', import.meta.url)));
const cat = prepare(raw);
test('real catalogue: every card and variant fits the saved format', () => {
  for (const c of cat.cards) {
    assert.match(c.id, /^[\w.\-!%?]{1,60}$/);
    assert.ok(c.variants.length);
  }
  for (const k of raw.variants) assert.match(k, /^[\w|+.\-]{1,160}$/);
});
test('real catalogue: search finds the card people mean', () => {
  const first = q => search(cat, q).hits[0]?.id;
  assert.equal(first('charizard 4/102'), 'base1-4');
  assert.equal(first('Exeggcute 1/131'), 'sv08.5-001');
  assert.equal(first('furret 136'), 'swsh3-136');
  assert.ok(search(cat, 'flabebe').total > 0);
  assert.ok(search(cat, 'farfetchd').total > 0);
  assert.equal(search(cat, 'zzzz').total, 0);
  const t = performance.now(); search(cat, 'pikachu 58'); assert.ok(performance.now() - t < 150);
});

const { checkDeck, compareTrade, isLegal, swapIsSound } = await import('../docs/play.js');
const card = (name, f = () => true) => cat.cards.find(c => c.name === name && f(c));
test('deck rules catch what the game does not allow', () => {
  const basic = card('Dreepy', c => c.standard), drak = card('Drakloak', c => c.standard), pult = card('Dragapult ex', c => c.standard), fire = card('Fire Energy'), old = cat.byId.get('base1-4');
  const deck = cards => checkDeck(cat, { format: 'standard', cards });
  const ok = deck({ [basic.id]: 4, [drak.id]: 4, [pult.id]: 3, [fire.id]: 49 });
  assert.deepEqual([ok.total, ok.rules, ok.tips], [60, [], []]);
  assert.match(deck({ [basic.id]: 5, [fire.id]: 55 }).rules.join(), /No more than 4/);
  assert.match(deck({ [fire.id]: 60 }).rules.join(), /Basic Pok/);
  assert.match(deck({ [basic.id]: 4, [old.id]: 1, [fire.id]: 55 }).rules.join(), /Not legal in Standard: Charizard/);
  assert.match(deck({ [basic.id]: 4, [pult.id]: 1 }).tips.join(), /evolves from Drakloak/);
  const aces = cat.cards.filter(c => c.rarity === 'ACE SPEC Rare' && c.standard).slice(0, 2);
  assert.match(deck({ [basic.id]: 4, [aces[0].id]: 1, [aces[1].id]: 1 }).rules.join(), /Only one ACE SPEC/);
  assert.equal(isLegal(cat, old, 'casual'), true);
  const d = { format: 'standard', cards: { [basic.id]: 1, [drak.id]: 1, [fire.id]: 58 } }, hilda = card('Hilda', c => c.standard);
  assert.equal(swapIsSound(cat, d, fire.id, hilda.id), true);
  for (const [o, i] of [[basic.id, hilda.id], [fire.id, old.id], [fire.id, pult.id + 'x'], ['zz', hilda.id]]) assert.equal(swapIsSound(cat, d, o, i), false);
});
test('a trade is compared on facts and never guesses a missing price', () => {
  const a = cat.byId.get('base1-4'), b = cat.byId.get('swsh3-136'), count = new Map([[a.id, 1]]);
  const line = (c, usd, qty = 1) => ({ c, variant: c.variants[0], usd, qty });
  const r = compareTrade(cat, { give: [line(a, 100)], get: [line(b, 30, 2)] }, count, [{ name: 'D', cards: { [b.id]: 1, [a.id]: 1 } }]);
  assert.deepEqual([r.give, r.get, r.diff, r.even], [100, 60, -40, false]);
  assert.deepEqual([r.lost[0].id, r.fresh[0].id], [a.id, b.id]);
  assert.deepEqual(r.sets.map(s => s.after - s.before).sort(), [-1, 1]);
  assert.equal(r.deckNotes.filter(n => /^D needs/.test(n.text)).length, 2);
  assert.equal(compareTrade(cat, { give: [line(a, 100)], get: [line(b, 95)] }, count, []).even, true);
  assert.equal(compareTrade(cat, { give: [line(a, 100)], get: [line(b, null)] }, count, []).unpriced.length, 1);
});
test('a finished trade moves the cards, and undo puts them back', async () => {
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const s = await import('../docs/store.js');
  s.addCopies('base1-4', 'holo', 2); s.setTradeLine('give', 'base1-4', 'holo', 2); s.setTradeLine('get', 'swsh3-136', 'normal', 1);
  const undo = s.finishTrade(); assert.deepEqual(s.listItems().map(i => [i.card, i.qty]), [['swsh3-136', 1]]); assert.equal(s.getTrade().give.length, 0);
  undo(); assert.deepEqual(s.listItems().map(i => [i.card, i.qty]), [['base1-4', 2]]); assert.equal(s.getTrade().give.length, 1);
  s.setTradeLine('give', 'base1-4', 'holo', 3); assert.throws(() => s.finishTrade()); assert.equal(s.listItems()[0].qty, 2);
  const id = s.newDeck(' Fire ', 'standard'); s.setDeckCard(id, 'base1-4', 1);
  const file = JSON.parse(JSON.stringify(s.makeBackup())); mem = {}; s.importData(file); s.importData(file);
  assert.deepEqual(s.listDecks().map(d => [d.name, d.cards]), [['Fire', { 'base1-4': 1 }]]);
  assert.throws(() => s.importData({ ...file, decks: [{ id: 'x', name: 'x', format: 'standard', cards: { a: -1 } }] }));
});
test('deck advice is kept only when the card really says it', async () => {
  const { readAdvice } = await import('../docs/research.js');
  const run = s => readAdvice([{ type: 'text', text: JSON.stringify({ swaps: [{ out_id: 'a', in_id: 'b', why: 'w', quote: 'Draw 3 cards.', ...s }], summary: '' }) }], new Set(['a']), new Map([['b', 'Attack Feelin’ Fine [Colorless] : Draw 3 cards.']]));
  assert.equal(run({}).swaps.length, 1);
  for (const bad of [{ quote: 'Draw 7 cards.' }, { quote: '' }, { in_id: 'zz' }, { out_id: 'zz' }]) assert.deepEqual([run(bad).swaps.length, run(bad).dropped], [0, 1]);
});
test('deck advice accepts cards with no printed text, but not cards that fail to load', async () => {
  const { deckAdvice } = await import('../docs/research.js'), old = globalThis.fetch;
  const list = [{ c: { id: 'e1', name: 'Fire Energy' }, qty: 1 }];
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  try {
    globalThis.fetch = async () => ({ ok: false }); await assert.rejects(deckAdvice({}, list, [], 'Standard'), /could not be loaded/);
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ category: 'Energy', name: 'Fire Energy' }) });
    await assert.rejects(deckAdvice({}, list, [], 'Standard'), e => !/could not be loaded/.test(e.message));
  } finally { globalThis.fetch = old; }
});
test('a trade rating is kept only when its dollar amounts are in the facts', async () => {
  const { readRating } = await import('../docs/research.js'), facts = 'give $1,047.87, get $0.24';
  const run = o => readRating([{ type: 'text', text: JSON.stringify({ rating: 'poor', verdict: 'You give $1047.87.', good_points: [], concerns: ['You get $0.24.', 'It could reach $5,000 soon.'], ...o }) }], facts);
  assert.deepEqual(run({}).bad, ['You get $0.24.']);
  assert.throws(() => run({ verdict: 'Worth $9.' })); assert.throws(() => run({ rating: 'superb' }));
});
test('changing a trade clears its rating', async () => {
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const s = await import('../docs/store.js');
  s.setTradeLine('give', 'base1-4', 'holo', 1); s.saveRating({ rating: 'fair' }); assert.equal(s.getTrade().rating.rating, 'fair');
  s.setTradeLine('get', 'swsh3-136', 'normal', 1); assert.equal(s.getTrade().rating, undefined);
});
test('rarity symbols follow the era of the card, and unknown ones are left out', async () => {
  const { marksOf } = await import('../docs/rarity.js'), m = (rarity, id) => marksOf({ rarity, set: { id } }).join();
  assert.deepEqual([m('Common', 'base1'), m('Uncommon', 'sv01'), m('Rare', 'xy6')], ['circle', 'diamond', 'black']);
  assert.deepEqual([m('Ultra Rare', 'swsh4'), m('Ultra Rare', 'sv10'), m('Ultra Rare', 'me03')], ['white', 'white,white', 'white,white']);
  assert.deepEqual([m('Shiny rare', 'sv04.5'), m('Shiny rare', 'sma'), m('Shiny rare', 'swsh4.5sv'), m('RGB Rare', '30th'), m('', 'base1')], ['goldline', 'white', '', '', '']);
  const none = {}; for (const c of cat.cards) if (c.rarity && c.rarity !== 'None' && !marksOf(c).length) none[c.rarity] = (none[c.rarity] || 0) + 1;
  console.log('NO SYMBOL', JSON.stringify(none));
});
test('attacks are read from the printed text', async () => {
  const { attackText } = await import('../scripts/attacks.mjs');
  const t = (damage, effect, cost = ['Fire']) => attackText([{ cost, damage, effect }]);
  assert.equal(t('200', "Put 6 damage counters on your opponent's Benched Pokémon in any way you like.", ['Fire', 'Psychic']), 'RP200c');
  assert.equal(t(null, "This attack does 50 damage to 1 of your opponent’s Benched Pokémon."), 'R50b');
  assert.equal(t(null, "This attack does 30 damage to 1 of your opponent's Pokémon."), 'R30x');
  assert.equal(t('20+', "This attack does 20 more damage for each of your opponent's Benched Pokémon."), 'R20a');
  assert.equal(t('90', "This attack also does 10 damage to each of your Benched Pokémon."), 'R90a');
  assert.equal(t(null, 'Draw 3 cards.'), '');
});
test('deck focus and Energy advice follow the cards and stay within 60', async () => {
  const p = await import('../docs/play.js'), std = n => card(n, c => c.standard && c.img), none = p.cleanPlan({}), count = new Map();
  const dreepy = std('Dreepy'), drak = std('Drakloak'), pult = std('Dragapult ex');
  const plan = p.cleanPlan({ types: ['Fire', 'Dragon', 'Nonsense'], speed: 'medium', damage: '200', target: 'both' });
  assert.deepEqual(plan.types, ['Fire', 'Dragon']); assert.equal(p.fitsPlan(pult, plan), true); assert.equal(p.fitsPlan(pult, { ...plan, speed: 'fast' }), false); assert.equal(p.fitsPlan(pult, { ...plan, types: ['Water'] }), false);
  const deck = { cards: { [dreepy.id]: 4, [drak.id]: 4, [pult.id]: 3 } }, r = p.recommendEnergy(cat, deck, none);
  assert.deepEqual([r.total, r.by], [12, { Fire: 6, Psychic: 6 }]);
  assert.equal(p.recommendEnergy(cat, { cards: {} }, none), null);
  const apply = (d, ch) => { const cards = { ...d.cards, ...ch }; for (const k in cards) if (!cards[k]) delete cards[k]; return { cards }; }, size = d => Object.values(d.cards).reduce((a, b) => a + b, 0);
  let d = apply(deck, p.setEnergy(cat, deck, r.by, count)); assert.deepEqual([size(d), p.energyNow(cat, d)], [23, { Fire: 6, Psychic: 6 }]);
  d = apply(d, p.setEnergy(cat, d, { Fire: 99 }, count)); assert.equal(size(d), 60); assert.equal(p.energyNow(cat, d).Psychic, 6);
  d = apply(d, p.setEnergy(cat, d, { Fire: 0, Psychic: 3 }, count)); assert.deepEqual(p.energyNow(cat, d), { Psychic: 3 });
  const crowded = { cards: { ...deck.cards, [card('Hilda').id]: 44 } }, c = p.recommendEnergy(cat, crowded, none); assert.deepEqual([c.total, c.full], [5, 12]);
  // every Pokémon alone gives a sane recommendation
  for (const m of cat.cards) if (m.kind === 'Pokemon') { const x = p.recommendEnergy(cat, { cards: { [m.id]: 4 } }, none); if (x && !x.anyType) { const s = Object.values(x.by).reduce((a, b) => a + b, 0); assert.ok(s === x.total && s >= 6 && s <= 21 && Object.values(x.by).every(n => n >= 0), m.id); } }
});
test('a saved deck cannot be pushed over 60 cards, and its focus is backed up', async () => {
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const s = await import('../docs/store.js'), id = s.newDeck('X', 'standard'); s.setDeckCard(id, 'mee-002', 60);
  assert.throws(() => s.setDeckCard(id, 'swsh3-136', 1), /over 60/); assert.throws(() => s.setDeckCard(id, 'mee-002', 61)); s.setDeckCards(id, { 'mee-002': 59, 'swsh3-136': 1 });
  s.setDeckPlan(id, { types: ['Fire'], speed: 'fast', damage: '100', target: 'bench' }); const f = JSON.parse(JSON.stringify(s.makeBackup())); mem = {}; s.importData(f);
  assert.deepEqual(s.listDecks()[0].plan, { types: ['Fire'], speed: 'fast', damage: 100, target: 'bench' });
});
test('Trainers are matched to what the deck can really use', async () => {
  const t = await import('../docs/trainers.js'), p = await import('../docs/play.js'), { readFileSync } = await import('node:fs'), texts = JSON.parse(readFileSync(new URL('../docs/data/trainers.json', import.meta.url), 'utf8'));
  const std = n => card(n, c => c.standard && c.img), none = p.cleanPlan({});
  const names = (l, plan = none) => { const deck = { format: 'standard', cards: Object.fromEntries(l.map(n => [std(n).id, 4])) }; return new Map(t.suggestTrainers(cat, texts, deck, t.deckFacts(cat, deck, plan, p.recommendEnergy(cat, deck, plan)), new Map()).map(x => [x.c.name, x])); };
  const d = names(['Dreepy', 'Drakloak', 'Dragapult ex']), f = names(['Froakie']), h = names(["Hop's Phantump", "Hop's Trevenant"]), m = names(['Riolu', 'Mega Lucario ex']), only = names([], p.cleanPlan({ types: ['Fire'] }));
  for (const n of ['Rare Candy', 'Firebreather', 'Dragon Elixir', "Boss's Orders", 'Ultra Ball', 'Grand Tree']) assert.ok(d.has(n), n);
  for (const n of ['Wondrous Patch', "Misty's Vitality", "Team Rocket's Factory", "Hop's Bag", 'Love Ball', 'Binding Mochi', 'Mega Signal', 'Gravity Mountain', 'Haban Berry', 'Tera Orb', 'Jett']) assert.ok(!d.has(n), n);
  assert.ok(f.has("Misty's Vitality") && f.has('Surfing Beach') && !f.has('Rare Candy') && !f.has('Firebreather')); assert.ok(h.has("Hop's Bag") && h.has('Postwick')); assert.ok(m.has('Mega Signal') && m.has('Fighting Gong') && !m.has('Jett'));
  assert.ok(only.has('Firebreather') && !only.has("Misty's Vitality")); assert.match(f.get("Misty's Vitality").why, /Water Energy.*Energy/);
  for (const x of d.values()) assert.ok(isLegal(cat, x.c, 'standard'));
  assert.ok(d.has('Prime Catcher') && !names(['Dreepy', 'Hyper Aroma']).has('Prime Catcher'));
  const deck = { format: 'standard', cards: { [std('Dreepy').id]: 4, [std('Dragapult ex').id]: 3 } }, w = t.wantedPokemon(cat, deck, t.deckFacts(cat, deck, none, null), none, new Map(), p.fitsPlan).map(c => c.name);
  assert.equal(w[0], 'Drakloak'); assert.ok(!w.includes('Dragapult ex'));
});
test('the chase list saves once per deck and survives a backup', async () => {
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const s = await import('../docs/store.js'), x = { card: 'swsh3-136', deck: 'd1', qty: 1, why: 'x' };
  assert.equal(s.addChase([x]), 1); assert.equal(s.addChase([{ ...x, qty: 2 }]), 0); assert.equal(s.listChase()[0].qty, 2);
  const f = JSON.parse(JSON.stringify(s.makeBackup())); mem = {}; s.importData(f); s.importData(f); assert.equal(s.listChase().length, 1); s.dropChase('swsh3-136', 'd1'); assert.equal(s.listChase().length, 0);
  assert.throws(() => s.importData({ ...f, chase: [{ card: '<b>', deck: 'd', qty: 1 }] }));
});
test('chase advice may add a card only when there is room', async () => {
  const { readAdvice } = await import('../docs/research.js'), c = [{ type: 'text', text: JSON.stringify({ swaps: [{ out_id: 'NONE', in_id: 'b', why: 'w', quote: 'Draw 3 cards.' }], summary: '' }) }], t = new Map([['b', 'Draw 3 cards.']]);
  assert.equal(readAdvice(c, new Set(['a']), t).swaps.length, 0); assert.equal(readAdvice(c, new Set(['a']), t, true).swaps[0].out, null);
  const basic = card('Dreepy', c => c.standard).id, fire = card('Fire Energy').id, hilda = card('Hilda').id;
  assert.equal(swapIsSound(cat, { format: 'standard', cards: { [basic]: 4, [fire]: 56 } }, null, hilda), false); assert.equal(swapIsSound(cat, { format: 'standard', cards: { [basic]: 4, [fire]: 50 } }, null, hilda), true);
});
test('a spreadsheet adds only the cards it says someone has', async () => {
  const { readCards, readCsv, tally, findVariant } = await import('../docs/sheet.js'), read = (csv, name = 'cards.csv') => readCards(cat, [{ name, rows: readCsv(csv) }]), ids = l => l.map(x => x.card.id);
  let r = read('Card Name,Card Number,Set,Finish,Qty,Have?\nCharizard,4/102,Base Set,"Holo, unlimited",2,Yes\nBlastoise,2/102,Base Set,,1,No\nFurret,136/189,Darkness Ablaze,Reverse Holo,,x\nPikachu,58/102,Base Set,,,maybe\nTotal,,,,3,\n');
  assert.deepEqual(ids([...r.ready, ...r.version]).sort(), ['base1-4', 'swsh3-136']); assert.equal(r.notOwned, 1); assert.deepEqual(ids(r.unclear), ['base1-58']); assert.equal(r.unclear[0].on, false);
  assert.equal([...r.ready, ...r.version].find(x => x.card.id === 'base1-4').qty, 2); assert.equal(r.ready.find(x => x.card.id === 'swsh3-136').variant, 'reverse');
  r = read('Name;Number;Quantity\nFurret;136/189;0\nFurret;136/189;\nFurret;136/189;3'); assert.equal(r.notOwned, 1); assert.equal(r.unclear.length, 1); assert.equal([...r.ready, ...r.version][0].qty, 3);
  r = read('Name,Number,Need\nFurret,136/189,x\nCharizard,4/102,'); assert.equal(r.notOwned, 1); assert.equal(r.ready.length + r.version.length, 0); assert.equal(r.unclear.length, 1);
  r = read("Cards I have\nCard,Number\nFurret,136/189\n\nCards I don't have\nCard,Number\nCharizard,4/102"); assert.deepEqual(ids([...r.ready, ...r.version]), ['swsh3-136']); assert.equal(r.notOwned, 1);
  r = read('Furret 136/189 reverse holo\nx2,Charizard,4/102\nshopping list,milk'); assert.deepEqual(ids([...r.ready, ...r.version]).sort(), ['base1-4', 'swsh3-136']); assert.equal(r.ready[0].variant, 'reverse');
  assert.equal(read('Name,Number\nFurret,136/189', 'Wish list.csv').notOwned, 1);
});
test('a spreadsheet row that does not fit is never guessed', async () => {
  const { findCard, findVariant, readCards, readCsv, tally } = await import('../docs/sheet.js');
  assert.ok(!findCard(cat, 'Blastoise', '4/102', '').card); assert.ok(findCard(cat, 'Blastoise', '4/102', '').options.length); assert.ok(!findCard(cat, 'Pikachu', '', '').card);
  assert.ok(!findCard(cat, 'Blastoise', '4/102', 'Base Set').card); assert.ok(!findCard(cat, 'Charizard', '4/102', 'Jungle').card); assert.equal(findCard(cat, 'Charizard', '4/102', 'Base').card.id, 'base1-4');
  assert.deepEqual(findCard(cat, 'Milk', '900/901', '').options, []); assert.equal(findCard(cat, 'Charizard', '4', 'Base Set').card.id, 'base1-4'); assert.equal(findCard(cat, 'Charizard - 004/102', '', '').card.id, 'base1-4');
  const furret = cat.byId.get('swsh3-136'), zard = cat.byId.get('base1-4');
  assert.equal(findVariant(furret, '').sure, false); assert.equal(findVariant(furret, 'Reverse Holofoil').variant, 'reverse'); assert.equal(findVariant(furret, 'Master Ball').sure, false); assert.match(findVariant(zard, '1st edition').variant, /1st-edition/);
  const cel = cat.cards.find(c => c.set.name === 'Celebrations' && c.set.official === 25 && /^0*10$/.test(c.number)), m = readCards(cat, [{ name: 'a', rows: readCsv(`Name,Number\n${cel.name},25-Oct`) }]); // Excel's version of 10/25
  assert.equal([...m.ready, ...m.version][0].card, cel);
  const line = (sheet, qty) => ({ sheet, qty, card: furret, variant: 'normal' }); assert.equal(tally([line(0, 1), line(0, 1), line(1, 1)])[0].qty, 2);
});
test('every card in the database is found again from its own name, number and set', async () => {
  const { findCard } = await import('../docs/sheet.js'); let wrong = 0, unsure = 0;
  for (const c of cat.cards) { const f = findCard(cat, c.name, /^\d+$/.test(c.number) ? `${c.number}/${c.set.official}` : c.number, c.set.name); if (!f.card) unsure++; else if (f.card !== c) wrong++; }
  assert.equal(wrong, 0); assert.ok(unsure < cat.cards.length * .01, `${unsure} unsure`);
});
test('our own Excel export loads back exactly, and undo restores the binder', async () => {
  const { readSheets, readCards, tally } = await import('../docs/sheet.js'), { workbook } = await import('../docs/xlsx.js'), { variantLabel } = await import('../docs/variants.js');
  const blob = workbook([{ name: 'All cards', widths: [9], rows: [['Set', 'Card', 'Number', 'Variant', 'Copies'].map(b => ({ b })), ['Darkness Ablaze', 'Furret', '136/189', variantLabel('reverse'), 2]] }, { name: 'Chase list', widths: [9], rows: [['Card', 'Number'].map(b => ({ b })), ['Charizard', '4/102']] }]);
  const r = readCards(cat, await readSheets(new File([blob], 'x.xlsx'))), list = tally(r.ready); assert.deepEqual(list, [{ card: 'swsh3-136', variant: 'reverse', qty: 2 }]); assert.equal(r.notOwned, 1);
  await assert.rejects(readSheets(new File([Uint8Array.of(0xd0, 0xcf, 1, 1)], 'old.xls')), /older/);
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } }; const s = await import('../docs/store.js');
  s.addCopies('swsh3-136', 'reverse', 1); assert.equal(s.loadCards(list, false).added, 0); const d = s.loadCards(list, true); assert.equal(d.changed, 1); assert.equal(s.listItems()[0].qty, 2); d.undo(); assert.equal(s.listItems()[0].qty, 1);
});
test('editing a binder card fixes copies, version or card, and undo puts it back', async () => {
  let mem = {}; globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const s = await import('../docs/store.js'), a = { card: 'swsh3-136', variant: 'normal' }, b = { ...a, variant: 'reverse' }, all = () => Object.fromEntries(s.listItems().map(i => [`${i.card} ${i.variant}`, i.qty]));
  s.addCopies(a.card, a.variant, 3); s.addCopies(b.card, b.variant, 1); const start = mem['card-binder'];
  let undo = s.editItem(a, 3, b, 1); assert.deepEqual(all(), { 'swsh3-136 normal': 2, 'swsh3-136 reverse': 2 }); undo(); assert.deepEqual(JSON.parse(mem['card-binder']).items, JSON.parse(start).items);
  undo = s.editItem(a, 2, { card: 'base1-4', variant: 'holo|unlimited' }, 2); assert.deepEqual(all(), { 'swsh3-136 reverse': 1, 'base1-4 holo|unlimited': 2 }); undo(); assert.equal(all()['swsh3-136 normal'], 3);
  undo = s.editItem(a, 0); assert.equal(all()['swsh3-136 normal'], undefined); undo(); s.editItem(a, 7); assert.equal(all()['swsh3-136 normal'], 7);
  const kept = mem['card-binder']; for (const f of [() => s.editItem(a, 1000), () => s.editItem(a, 1.5), () => s.editItem(a, 2, b, 3), () => s.editItem({ card: 'x', variant: 'normal' }, 1)]) assert.throws(f); assert.equal(mem['card-binder'], kept);
});
test('every variant is explained, and no two on one card read the same', async () => {
  const { explain, variantLabel } = await import('../docs/variants.js'), same = [];
  for (const c of cat.cards) { const t = c.variants.map(v => explain(v, c.variants)); assert.ok(t.every(x => x.length > 10 && !/undefined|null/.test(x))); if (new Set(t).size < t.length) same.push(`${c.id}: ${c.variants.map(variantLabel).join(' / ')}`); }
  assert.deepEqual(same.slice(0, 5), []);
  const z = cat.byId.get('base1-4').variants, get = r => explain(z.find(v => r.test(v)), z); assert.match(get(/1st-edition/), /Edition 1.*/); assert.match(get(/unlimited/), /shadow.*no “Edition 1”/); assert.match(get(/2000/), /1999-2000/);
});
test('the research clock shows real steps and owns up to silence', async () => {
  const { clock, stepOf, statusText } = await import('../docs/progress.js'), seen = { searches: 0 }, start = b => stepOf({ type: 'content_block_start', content_block: b }, seen);
  assert.deepEqual([0, 9500, 65000, 605000].map(clock), ['0:00', '0:09', '1:05', '10:05']);
  assert.match(start({ type: 'server_tool_use', name: 'web_search' }), /search 1/); assert.match(start({ type: 'web_search_tool_result' }), /Reading/); assert.match(start({ type: 'server_tool_use', name: 'web_search' }), /search 2/); assert.equal(stepOf({ type: 'content_block_delta' }, seen), null);
  const j = { step: 'Thinking it through', heard: 0 }; assert.equal(statusText(j, 30000), j.step); assert.match(statusText(j, 70000), /No news from Claude for 1:10/);
});
test('only a busy or cut-off reply is tried again', async () => {
  const { trouble } = await import('../docs/research.js');
  for (const e of [{ status: 529 }, { status: 500 }, { message: '{"type":"error","error":{"type":"overloaded_error"}}' }]) assert.equal(trouble(e), 'busy');
  for (const e of [{ status: 401 }, { status: 400, message: 'credit balance is too low' }, { status: 429 }]) assert.equal(trouble(e), 'refused');
  assert.equal(trouble({ message: 'network error' }), 'cut');
});
test('PriceCharting prices are taken only from the right page', async () => {
  const { pageFits, likelyPage } = await import('../docs/pricing.js'), { readAnswer } = await import('../docs/research.js');
  const P = 'https://www.pricecharting.com/game/', vic = { name: 'Victini', number: '172', set: { name: 'White Flare' } }, ded = { name: 'Dedenne ex', number: '093', set: { name: 'Paldea Evolved' } };
  assert.equal(likelyPage(vic, 'Holo'), P + 'pokemon-white-flare/victini-172'); assert.equal(likelyPage(ded, 'Holo'), P + 'pokemon-paldea-evolved/dedenne-ex-93'); assert.equal(likelyPage(vic, 'Reverse holo, Master Ball pattern'), P + 'pokemon-white-flare/victini-master-ball-172'); assert.equal(likelyPage(vic, 'Holo, Cosmos'), null);
  assert.ok(pageFits(P + 'pokemon-white-flare/victini-172', vic, 'Holo')); assert.ok(pageFits(P + 'pokemon-paldea-evolved/dedenne-ex-holo-93', ded, 'Holo'));
  for (const u of ['pokemon-paldea-evolved/dedenne-ex-prize-pack-93', 'pokemon-perfect-order/dedenne-93', 'pokemon-japanese-paldea-evolved/dedenne-ex-93', 'pokemon-paldea-evolved/dedenne-ex-94']) assert.ok(!pageFits(P + u, ded, 'Holo'), u);
  const v = { name: 'Victini', number: '012', set: { name: 'Black Bolt' } }, b = P + 'pokemon-black-bolt/victini-';
  assert.ok(pageFits(b + 'reverse-holo-12', v, 'Reverse holo')); assert.ok(!pageFits(b + '12', v, 'Reverse holo')); assert.ok(!pageFits(b + 'reverse-holo-12', v, 'Holo'));
  assert.ok(pageFits(b + 'master-ball-12', v, 'Reverse holo, Master Ball pattern')); assert.ok(!pageFits(b + 'reverse-holo-12', v, 'Reverse holo, Master Ball pattern'));
  const url = P + 'pokemon-white-flare/victini-172', run = (usd, data, shows_sales = true) => readAnswer([{ type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url, content: { type: 'document', source: { type: 'text', data } } } },
    { type: 'text', text: JSON.stringify({ pricecharting_psa10: [{ usd, url, shows_sales }], latest_psa10_sale: [] }) }], Date.now(), vic, 'Holo').guide;
  assert.deepEqual(run(1135.25, 'PSA 10 $1,135.25'), { usd: 1135.25, url, source: 'PriceCharting', basis: 'guide', fits: true });
  assert.equal(run(1135.25, 'PSA 10 $1,135.25', false).basis, 'estimate'); assert.equal(run(999, 'PSA 10 $1,135.25'), null);
});
test('a bulk update picks only cards that need a PSA 10 price', async () => {
  const store = await import('../docs/store.js'), now = Date.now(), old = now - 40 * 864e5, i = (card, x) => ({ card, variant: 'holo', ...x });
  store.saveNote('t-done', 'holo', { at: now, cost: 0.2, guide: null }); store.saveNote('t-older-app', 'holo', { at: now, cost: 0.9 });
  const got = store.needPsa([i('t-none', { raw_usd: 1 }), i('t-fresh', { psa_usd: 5, psa_at: now }), i('t-stale', { psa_usd: 5, psa_at: old, raw_usd: 9 }), i('t-done'), i('t-older-app', { raw_usd: 5 })]);
  assert.deepEqual(got.map(x => x.card), ['t-stale', 't-older-app', 't-none']); assert.equal(store.usualCost(), 0.2);
});
test('gallery cards and one-version cards are looked for where PriceCharting keeps them', async () => {
  const { pageFits, likelyPage, cardPage } = await import('../docs/pricing.js'), P = 'https://www.pricecharting.com/game/', page = P + 'pokemon-astral-radiance/shadow-rider-calyrex-vmax-tg30';
  const cal = { name: 'Shadow Rider Calyrex VMAX', number: 'TG30', set: { name: 'Astral Radiance Trainer Gallery' }, variants: ['holo||gold'] };
  assert.equal(likelyPage(cal, 'Holo, Gold'), page); assert.ok(pageFits(page, cal, 'Holo, Gold')); assert.ok(!pageFits(page, { ...cal, variants: ['holo', 'holo||gold'] }, 'Holo, Gold'));
  assert.equal(likelyPage({ name: 'Charizard ex', number: '199', set: { name: '151' }, variants: ['holo'] }, 'Holo'), P + 'pokemon-scarlet-&-violet-151/charizard-ex-199');
  assert.equal(likelyPage({ name: 'Exeggcute', number: '001', set: { name: 'Prismatic Evolutions' }, variants: ['normal', 'x'] }, 'Reverse holo, Poké Ball pattern'), P + 'pokemon-prismatic-evolutions/exeggcute-poke-ball-1');
  assert.equal(cardPage(page + '?q=1#x'), page); assert.equal(cardPage('https://pricecharting.com.evil.test/game/a/b'), null); assert.equal(cardPage('javascript:alert(1)'), null);
});
test('a confirmed page is remembered for the card and its set, and doubled cards are merged', async () => {
  const store = await import('../docs/store.js'), u = 'https://www.pricecharting.com/game/pokemon-astral-radiance/a-1';
  store.savePage('swsh10-001', 'holo', u); assert.deepEqual(store.knownPage('swsh10-001', 'holo'), { page: u, folder: 'pokemon-astral-radiance' });
  assert.deepEqual(store.knownPage('swsh10-002', 'holo'), { page: null, folder: 'pokemon-astral-radiance' }); assert.equal(store.knownPage('swsh10tg-TG30', 'holo').folder, null);
  assert.throws(() => store.savePage('swsh10-001', 'holo', 'https://example.com/game/a/b'));
  store.addCopies('swsh10tg-TG30', 'holo||gold', 2); store.addCopies('swsh10tg-TG30', 'holo', 1);
  assert.equal(store.mergeVariants(i => i.variant === 'holo||gold' ? `${i.card} holo` : null), 1);
  assert.equal(store.listItems().find(i => i.card === 'swsh10tg-TG30').qty, 3); store.addCopies('swsh10tg-TG30', 'holo', -3);
});
test('search forgives typing mistakes and every picture belongs to a real version', async () => {
  const { prepare, search } = await import('../docs/catalog.js'), { readFileSync } = await import('node:fs');
  const cat = prepare(JSON.parse(readFileSync(new URL('../docs/data/catalog.json', import.meta.url), 'utf8'))), first = q => search(cat, q).hits[0]?.id;
  for (const [q, id] of [['calyrex 30', 'swsh10tg-TG30'], ['shadow rider calirex vmax tg30/tg30', 'swsh10tg-TG30'], ['charzard 4/102', 'base1-4'], ['exeggcute master ball', 'sv08.5-001'], ['dedene ex 93', 'sv02-093']]) assert.equal(first(q), id, q);
  assert.ok(search(cat, 'charizard 4/999').close); assert.equal(search(cat, 'zzzzqq').total, 0); assert.equal(search(cat, 'charizard 4/999', Infinity).total, 0); assert.ok(search(cat, 'charzi').total);
  assert.ok(cat.cards.every(c => !c.pics || c.pics.length === c.variants.length)); assert.ok(cat.cards.filter(c => !c.img && !c.pics).length < 350);
  const zard = cat.byId.get('base1-4'); zard.pics.forEach((p, i) => p === 106999 && assert.match(zard.variants[i], /1st-edition/));
});
