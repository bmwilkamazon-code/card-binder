import { variantKey, variantsOf } from './variants.js';

const FIRST = '1st-edition';
const isFirst = v => (v.stamp || []).includes(FIRST);
const extras = v => [v.subtype === 'unlimited' ? '' : v.subtype || '', v.foil || '',
  (v.stamp || []).filter(s => s !== FIRST).sort().join('+'),
  v.size && v.size !== 'standard' ? v.size : ''].join('|');
const PLAIN = '|||';

/**
 * TCGplayer product id for a variant, or null when that product really belongs
 * to a plainer version of the card (its price would be wrong for this one).
 */
export function productFor(card, key) {
  const all = variantsOf(card);
  const v = all.find(x => variantKey(x) === key);
  const id = v?.thirdParty?.tcgplayer;
  if (!id) return null;
  if (extras(v) !== PLAIN && all.some(o => o.thirdParty?.tcgplayer === id && extras(o) === PLAIN)) return null;
  return { id, variant: v };
}

/** Ungraded market price in USD for exactly this variant, or null. */
export function marketPrice(card, key) {
  const p = productFor(card, key);
  const t = p?.variant.pricing?.tcgplayer;
  if (!t) return null;
  const { type, foil } = p.variant;
  const base = type === 'holo' ? 'holofoil' : 'normal';
  const names = isFirst(p.variant) ? [`1st-edition-${base}`, '1st-edition']
    : type === 'reverse' ? ['reverse-holofoil', ...(foil ? ['holofoil'] : [])]
    : [base, `unlimited-${base}`, 'unlimited'];
  for (const n of names) if (t[n]?.marketPrice > 0) return t[n].marketPrice;
  return null;
}

/** Where a typed-in price may come from. */
export const SOURCES = ['PriceCharting', 'PSA', 'Card Ladder', 'eBay sold listings', 'TCGplayer'];

/** Reasons a typed-in price looks wrong, so the person can double-check before it is saved. */
export function doubts({ kind, usd }, now) {
  const out = [], money = n => '$' + n.toFixed(2);
  if (kind === 'psa10' && now.raw_usd != null && usd < now.raw_usd) out.push(`That is less than the ungraded value (${money(now.raw_usd)}).`);
  if (kind === 'raw' && now.psa_usd != null && usd > now.psa_usd) out.push(`That is more than the PSA 10 value (${money(now.psa_usd)}).`);
  const before = kind === 'raw' ? now.raw_usd : now.psa_usd;
  if (before != null && (usd > before * 3 || usd < before / 3)) out.push(`That is very different from the last price saved (${money(before)}).`);
  return out;
}

/** How solid a PSA 10 price is: many guide prices are formulas with no sale behind them. */
export const BASES = ['sales', 'thin', 'estimate', 'unchecked'];
/** The only ones that count as a value: at least one real sale. */
export const SOLD = ['sales', 'thin'];

/** A value worked out from real sales: the middle price of the ten newest from the past year. Null without any. */
export function fromSales(sales, now = Date.now()) {
  const list = sales.filter(s => s.usd > 0 && s.at <= now + 864e5 && s.at > now - 365 * 864e5).sort((a, b) => b.at - a.at).slice(0, 10);
  if (!list.length) return null;
  const by = list.map(s => s.usd).sort((a, b) => a - b), m = by.length >> 1;
  return { usd: Math.round((by.length % 2 ? by[m] : (by[m - 1] + by[m]) / 2) * 100) / 100, basis: list.length >= 3 ? 'sales' : 'thin', sales: list };
}
