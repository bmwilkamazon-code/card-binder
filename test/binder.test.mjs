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
