// Everything a person saves stays in this browser. The only outside request made here is looking up a card's public price.
import { marketPrice, doubts, SOURCES, BASES, SOLD } from './pricing.js';

const NAME = 'card-binder', DAY = 864e5, KEEP = 20, KINDS = ['raw', 'psa10'];
const keyOf = (card, variant) => `${card} ${variant}`;
const split = k => { const i = k.indexOf(' '); return { card: k.slice(0, i), variant: k.slice(i + 1) }; };

const read = () => ({ items: {}, prices: {}, looked: {}, notes: {}, backup: null, ...JSON.parse(localStorage.getItem(NAME) || '{}') });
/** Re-reads before every change, so two open tabs cannot undo each other. */
function change(fn) {
  const s = read(), out = fn(s);
  try { localStorage.setItem(NAME, JSON.stringify(s)); }
  catch { throw new Error('This device would not save that. Its storage may be full or blocked.'); }
  return out;
}

function view(s, key) {
  // Guide estimates from an older list stay in the history but are never shown as a value.
  const r = s.prices[key]?.raw?.at(-1) || {}, p = s.prices[key]?.psa10?.findLast(e => SOLD.includes(e.basis)) || {};
  return { raw_usd: r.usd ?? null, raw_source: r.source ?? null, raw_at: r.at ?? null,
    psa_usd: p.usd ?? null, psa_source: p.source ?? null, psa_at: p.at ?? null, psa_basis: p.basis ?? null, looked: s.looked[key] ?? null };
}
function record(s, key, kind, entry) {
  const list = (s.prices[key] ||= {})[kind] ||= [];
  if (list.some(e => e.at === entry.at)) return 0;
  list.push(entry); list.sort((a, b) => a.at - b.at); list.splice(0, list.length - KEEP);
  return 1;
}

export function listItems() {
  const s = read();
  return Object.entries(s.items).map(([k, i]) => ({ ...split(k), ...i, ...view(s, k) }));
}
export const listPrices = () => { const s = read(); return Object.keys(s.prices).map(k => ({ ...split(k), ...view(s, k) })); };
/** What Claude found for a card, kept so it is not paid for twice. */
export const getNote = (card, variant) => read().notes[keyOf(card, variant)] || null;
export const saveNote = (card, variant, note) => change(s => { s.notes[keyOf(card, variant)] = note; });
export const lastBackup = () => read().backup;

/** Add or remove copies. Returns how many are left. */
export const addCopies = (card, variant, delta) => change(s => {
  const k = keyOf(card, variant), qty = Math.max(0, (s.items[k]?.qty || 0) + delta);
  if (qty) s.items[k] = { qty, updated: Date.now() }; else delete s.items[k];
  return qty;
});

/** Saved prices. Once a day the ungraded price is checked against TCGplayer's market price. */
export async function getPrice(card, variant) {
  const k = keyOf(card, variant), now = view(read(), k);
  if (now.looked > Date.now() - DAY) return now;
  let usd;
  try {
    const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(card)}`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok && r.status !== 404) return now;
    usd = r.ok ? marketPrice(await r.json(), variant) : null;
  } catch { return now; }
  return change(s => {
    s.looked[k] = Date.now();
    const last = s.prices[k]?.raw?.at(-1);
    if (usd != null) { if (last?.usd === usd && last.source === 'TCGplayer') last.at = Date.now(); else record(s, k, 'raw', { usd, source: 'TCGplayer', at: Date.now() }); }
    return view(s, k);
  });
}

/** Save a typed-in price, or return { warnings } when it looks wrong and has not been confirmed. */
export function savePrice({ card, variant, kind, usd, source, basis, confirmed }) {
  usd = Math.round(usd * 100) / 100;
  if (!SOURCES.includes(source)) throw new Error('Choose where the price came from.');
  if (!(usd > 0 && usd < 1e7)) throw new Error('Enter a price in dollars.');
  if (kind === 'psa10' && !SOLD.includes(basis)) throw new Error('Say how many sales the price is based on.');
  const k = keyOf(card, variant), warnings = confirmed ? [] : doubts({ kind, usd }, view(read(), k));
  if (warnings.length) return { warnings };
  return change(s => { record(s, k, kind, { usd, source, at: Date.now(), ...(kind === 'psa10' && { basis }) }); return view(s, k); });
}

/** Load a card list or backup. Cards already in the binder and prices already saved are left alone. */
export function importData(d) {
  const bad = () => { throw new Error('That is not a card list file for this app.'); };
  if (d?.format !== 'card-binder-1' || !Array.isArray(d.items) || !Array.isArray(d.prices)) bad();
  const ok = o => /^[\w.\-!%?]{1,60}$/.test(o?.card) && /^[\w|+.\-]{1,160}$/.test(o.variant);
  if (!d.items.every(i => ok(i) && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 1000)) bad();
  if (!d.prices.every(p => ok(p) && KINDS.includes(p.kind) && SOURCES.includes(p.source) && p.usd > 0 && p.usd < 1e7 && p.checked > 0 && p.checked <= Date.now() + DAY && (p.basis == null || BASES.includes(p.basis)))) bad();
  return change(s => {
    let items = 0, prices = 0;
    for (const i of d.items) { const k = keyOf(i.card, i.variant); if (!Object.hasOwn(s.items, k)) { s.items[k] = { qty: i.qty, updated: Number(i.updated) || Date.now() }; items++; } }
    for (const p of d.prices) prices += record(s, keyOf(p.card, p.variant), p.kind, { usd: p.usd, source: p.source, at: p.checked, ...(p.basis && { basis: p.basis }) });
    return { items, prices };
  });
}

export function makeBackup() {
  const s = read();
  return { format: 'card-binder-1', made: new Date().toISOString(),
    items: Object.entries(s.items).map(([k, i]) => ({ ...split(k), ...i })),
    prices: Object.entries(s.prices).flatMap(([k, p]) => KINDS.flatMap(kind => (p[kind] || []).map(e => ({ ...split(k), kind, usd: e.usd, source: e.source, basis: e.basis ?? null, checked: e.at })))) };
}
export const markBackup = () => change(s => { s.backup = Date.now(); });
