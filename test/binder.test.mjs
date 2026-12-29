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
test('research counts only dated sales from trusted pages the search returned', async () => {
  const { readAnswer } = await import('../docs/research.js');
  const now = Date.parse('2026-12-28T12:00:00Z'), url = 'https://www.pricecharting.com/game/pokemon-base-set/charizard-4';
  const sale = (usd, date = '2026-12-01', u = url) => ({ usd, date, url: u });
  const run = (psa, found = url) => readAnswer([{ type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: found }] }, { type: 'text', text: '{}' },
    { type: 'text', text: JSON.stringify({ psa10_sales: psa, ungraded_sales: [], summary: 'Sold.' }) }], now);
  const r = run([sale(500), sale(900), sale(520)]);
  assert.equal(r.psa.usd, 520); assert.equal(r.psa.basis, 'sales'); assert.equal(r.psa.source, 'PriceCharting'); assert.equal(r.raw, null);
  assert.equal(run([sale(500), sale(600)]).psa.usd, 550);
  assert.equal(run([sale(500)]).psa.basis, 'thin');
  assert.equal(run([]).psa, null);
  for (const [bad, found] of [[sale(500, '2024-01-01')], [sale(500, 'recently')], [sale(500, '2027-06-01')], [sale(0)], [sale(500), 'https://www.pricecharting.com/other'],
    [sale(500, '2026-12-01', 'https://notpricecharting.com/x'), 'https://notpricecharting.com/x']]) { const b = run([bad], found); assert.equal(b.psa, null); assert.equal(b.dropped, 1); }
  assert.throws(() => readAnswer([{ type: 'text', text: 'hello' }]));
});
test('guide estimates are never shown as a value', async () => {
  let mem = {};
  globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const store = await import('../docs/store.js'), p = { card: 'base1-4', variant: 'holo', kind: 'psa10', source: 'PriceCharting' };
  store.importData({ format: 'card-binder-1', items: [{ card: 'base1-4', variant: 'holo', qty: 1 }], prices: [{ ...p, usd: 500, basis: 'sales', checked: 1000 }, { ...p, usd: 9000, basis: 'estimate', checked: 2000 }] });
  assert.equal(store.listItems()[0].psa_usd, 500);
  assert.throws(() => store.savePrice({ ...p, usd: 700, basis: 'estimate' }));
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
