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

/** How solid a PSA 10 price is. 'guide' is PriceCharting's own price on a page that shows PSA 10 sales. 'estimate' has no sales behind it. */
export const BASES = ['sales', 'thin', 'guide', 'estimate', 'unchecked'];
/** The ones that count towards totals: there are sales behind them. The others are shown, but labelled and kept apart. */
export const SOLD = ['sales', 'thin', 'guide'];

const words = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map(w => w.replace(/^0+(?=\d)/, ''));
/** A card made in one version only: its page need not name the pattern. */
const only = card => card.variants?.length === 1;
/** A tidy PriceCharting card page address, or null if it is not one. */
export function cardPage(url) {
  try { const u = new URL(String(url).trim()); return /^(www\.)?pricecharting\.com$/.test(u.hostname) && /^\/game\/[^/]+\/[^/]+\/?$/.test(u.pathname) ? `https://www.pricecharting.com${u.pathname.replace(/\/$/, '')}` : null; } catch { return null; }
}
/** Where PriceCharting most likely keeps this card, or null for special patterns, whose addresses vary. */
export function likelyPage(card, label, folder) {
  const l = words(label).join(' '), ball = /(poke|master) ball/.exec(l)?.[0]; if (!only(card) && !ball && !/^(regular|holo|holo unlimited|reverse holo)$/.test(l)) return null;
  // Trainer Gallery, Shiny Vault and similar cards are kept with the main set, and promos together.
  const name = card.set.name.replace(/ (Trainer Gallery|Galarian Gallery|Shiny Vault|Unown Collection)$/i, '').replace(/^Celebrations Classic Collection$/, 'Celebrations').replace(/^151$/, 'Scarlet & Violet 151');
  const set = /black star promos/i.test(name) ? 'promo' : name.split('&').map(x => words(x).join('-')).join('-&-');
  return `https://www.pricecharting.com/game/${folder || `pokemon-${set}`}/${[...words(card.name), ...(ball && !only(card) ? ball.split(' ') : l === 'reverse holo' ? ['reverse', 'holo'] : []), ...words(card.number)].join('-')}`;
}
/** Is this PriceCharting page about exactly this card, set and version? */
export function pageFits(url, card, label) {
  let set, page; try { const u = new URL(url); if (!/(^|\.)pricecharting\.com$/.test(u.hostname)) return false; [, set, page] = decodeURIComponent(u.pathname).match(/^\/game\/([^/]+)\/([^/]+)\/?$/); } catch { return false; }
  const s = words(set), p = words(page), number = words(card.number), name = words(card.name), l = words(label);
  if (s.some(w => ['japanese', 'chinese', 'korean'].includes(w)) || !words(card.set.name).some(w => s.includes(w) || (/^promos?$/.test(w) && s.includes('promo')))) return false;
  if (!number.every(w => p.includes(w)) || !name.every(w => p.includes(w))) return false;
  const left = p.filter(w => !name.includes(w) && !number.includes(w)), plain = ['holo', 'holofoil', 'regular', 'unlimited', 'pattern', 'stamp'];
  if (!left.every(w => l.includes(w) || plain.includes(w))) return false;
  const need = only(card) ? [] : l.filter(w => !plain.includes(w)), special = need.filter(w => w !== 'reverse');
  return special.length ? special.some(w => left.includes(w)) : !need.length || left.includes('reverse');
}

/** A value worked out from real sales: the middle price of the ten newest from the past year. Null without any. */
export function fromSales(sales, now = Date.now()) {
  const list = sales.filter(s => s.usd > 0 && s.at <= now + 864e5 && s.at > now - 365 * 864e5).sort((a, b) => b.at - a.at).slice(0, 10);
  if (!list.length) return null;
  const by = list.map(s => s.usd).sort((a, b) => a - b), m = by.length >> 1;
  return { usd: Math.round((by.length % 2 ? by[m] : (by[m - 1] + by[m]) / 2) * 100) / 100, basis: list.length >= 3 ? 'sales' : 'thin', sales: list };
}
