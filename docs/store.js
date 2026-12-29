// Everything a person saves stays in this browser. The only outside request made here is looking up a card's public price.
import { cleanPlan } from './play.js';
import { marketPrice, doubts, SOURCES, BASES, SOLD, cardPage } from './pricing.js';

const NAME = 'card-binder', DAY = 864e5, KEEP = 20, KINDS = ['raw', 'psa10'];
const keyOf = (card, variant) => `${card} ${variant}`;
const split = k => { const i = k.indexOf(' '); return { card: k.slice(0, i), variant: k.slice(i + 1) }; };

const read = () => ({ items: {}, prices: {}, looked: {}, notes: {}, pages: {}, trade: { give: [], get: [] }, decks: [], chase: [], backup: null, ...JSON.parse(localStorage.getItem(NAME) || '{}') });
/** Re-reads before every change, so two open tabs cannot undo each other. */
function change(fn) {
  const s = read(), out = fn(s);
  try { localStorage.setItem(NAME, JSON.stringify(s)); }
  catch { throw new Error('This device would not save that. Its storage may be full or blocked.'); }
  return out;
}

function view(s, key) {
  // A price with sales behind it comes first. Without one, an estimate is passed on separately so it is never counted as a value.
  const r = s.prices[key]?.raw?.at(-1) || {}, p = s.prices[key]?.psa10?.findLast(e => SOLD.includes(e.basis)) || {}, g = p.usd == null && s.prices[key]?.psa10?.at(-1) || {};
  return { raw_usd: r.usd ?? null, raw_source: r.source ?? null, raw_at: r.at ?? null,
    psa_usd: p.usd ?? null, psa_source: p.source ?? null, psa_at: p.at ?? null, psa_basis: p.basis ?? null, psa_sold: p.sold ?? null, est_usd: g.usd ?? null, est_source: g.source ?? null, est_at: g.at ?? null, est_basis: g.basis ?? null, looked: s.looked[key] ?? null };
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

/** Correct a card in the binder: `qty` copies in all (0 removes it), `move` of them really being the `to` card or version.
 *  Keeps its place in the list. Returns a function that undoes it. */
export function editItem(from, qty, to = from, move = 0) {
  const a = keyOf(from.card, from.variant), b = keyOf(to.card, to.variant), was = {};
  if (!Number.isInteger(qty) || qty < 0 || qty > 999) throw new Error('Enter a number of copies from 1 to 999.');
  if (a !== b && (!Number.isInteger(move) || move < 1 || move > qty)) throw new Error('Choose how many copies to change.');
  change(s => {
    const old = s.items[a]; if (!old) throw new Error('That card is no longer in your binder.');
    was[a] = old; const stay = a === b ? qty : qty - move;
    if (a !== b) { was[b] = s.items[b]; s.items[b] = { qty: (was[b]?.qty || 0) + move, updated: was[b]?.updated ?? old.updated }; }
    if (stay) s.items[a] = { ...old, qty: stay }; else delete s.items[a];
  });
  return () => change(s => { for (const [k, i] of Object.entries(was)) if (i) s.items[k] = i; else delete s.items[k]; });
}

/** Put a list of cards in the binder in one save. Cards already there keep their count unless `replace`. Returns { added, changed, undo }. */
export function loadCards(list, replace) {
  const before = new Map(); let added = 0, changed = 0;
  change(s => { for (const x of list) {
    const k = keyOf(x.card, x.variant), old = s.items[k]; if (old && (!replace || old.qty === x.qty)) continue;
    before.set(k, old); if (old) changed++; else added++; s.items[k] = { qty: x.qty, updated: Date.now() };
  } });
  return { added, changed, undo: () => change(s => { for (const [k, old] of before) if (old) s.items[k] = old; else delete s.items[k]; }) };
}

// ---------- trade on the table ----------
export const getTrade = () => read().trade;
export const clearTrade = () => change(s => { s.trade = { give: [], get: [] }; });
export const setTradeLine = (side, card, variant, qty) => change(s => {
  delete s.trade.rating;
  const l = s.trade[side], i = l.findIndex(x => x.card === card && x.variant === variant);
  if (qty > 0) { if (i < 0) l.push({ card, variant, qty }); else l[i].qty = qty; } else if (i >= 0) l.splice(i, 1);
});
export const saveRating = rating => change(s => { s.trade.rating = rating; });
/** Move the cards in and out of the binder in one save. Returns a function that undoes it. */
export function finishTrade() {
  const move = (s, t, sign) => { for (const [side, dir] of [['give', -sign], ['get', sign]]) for (const x of t[side]) {
    const k = keyOf(x.card, x.variant), qty = (s.items[k]?.qty || 0) + dir * x.qty;
    if (qty < 0) throw new Error('Your binder no longer has all of those cards.');
    if (qty) s.items[k] = { qty, updated: Date.now() }; else delete s.items[k];
  } };
  const done = change(s => { const t = s.trade; move(s, t, 1); s.trade = { give: [], get: [] }; return t; });
  return () => change(s => { move(s, done, -1); s.trade = done; });
}

// ---------- decks ----------
export const listDecks = () => read().decks;
const onDeck = (id, fn) => change(s => { const d = s.decks.find(x => x.id === id); if (!d) throw new Error('That deck is gone.'); fn(d); });
export const newDeck = (name, format) => change(s => {
  name = name.trim().slice(0, 40); if (!name) throw new Error('Give the deck a name.');
  const id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; s.decks.push({ id, name, format, cards: {} }); return id;
});
/** Change several cards at once. A change that adds cards can never take the deck above 60. */
export const setDeckCards = (id, changes) => onDeck(id, d => {
  const size = o => Object.values(o).reduce((a, b) => a + b, 0), before = size(d.cards), next = { ...d.cards };
  for (const [card, qty] of Object.entries(changes)) if (qty > 0) next[card] = qty; else delete next[card];
  if (size(next) > 60 && size(next) > before) throw new Error('That would go over 60 cards. Take something out first.');
  d.cards = next;
});
export const setDeckCard = (id, card, qty) => setDeckCards(id, { [card]: qty });
export const setDeckPlan = (id, plan) => onDeck(id, d => { d.plan = cleanPlan(plan); });
export const setDeckFormat = (id, format) => onDeck(id, d => { d.format = format; delete d.advice; delete d.chase; });
export const saveAdvice = (id, advice, key = 'advice') => onDeck(id, d => { d[key] = advice; });

// ---------- chase list: cards wanted, and which deck they are for ----------
export const listChase = () => read().chase;
export const addChase = list => change(s => { let n = 0; for (const x of list) {
  const old = s.chase.find(y => y.card === x.card && y.deck === x.deck);
  if (old) { old.qty = x.qty; old.why ||= x.why || ''; } else { s.chase.push({ card: x.card, deck: x.deck, qty: x.qty, why: String(x.why || '').slice(0, 600), added: Date.now() }); n++; }
} return n; });
export const dropChase = (card, deck) => change(s => { s.chase = s.chase.filter(x => x.card !== card || x.deck !== deck); });

export const swapCard = (id, swap) => onDeck(id, d => {
  if (!d.cards[swap.out]) throw new Error('That card is no longer in the deck.');
  if (!--d.cards[swap.out]) delete d.cards[swap.out];
  d.cards[swap.in] = (d.cards[swap.in] || 0) + 1; d.advice.swaps = d.advice.swaps.filter(x => x.out !== swap.out || x.in !== swap.in);
});
export const deleteDeck = id => change(s => { s.decks = s.decks.filter(d => d.id !== id); });
export const restoreDeck = deck => change(s => { if (!s.decks.some(d => d.id === deck.id)) s.decks.push(deck); });

/** Saved prices. Once a day the ungraded price is checked against TCGplayer's market price. */
export async function getPrice(card, variant, force = false) {
  const k = keyOf(card, variant), now = view(read(), k);
  if (!force && now.looked > Date.now() - DAY) return now;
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
export function savePrice({ card, variant, kind, usd, source, basis, sold, odd = [], confirmed }) {
  usd = Math.round(usd * 100) / 100;
  if (!SOURCES.includes(source)) throw new Error('Choose where the price came from.');
  if (!(usd > 0 && usd < 1e7)) throw new Error('Enter a price in dollars.');
  if (kind === 'psa10' && (!BASES.includes(basis) || basis === 'unchecked')) throw new Error('Say what the price is based on.');
  const k = keyOf(card, variant), warnings = confirmed ? [] : [...odd, ...doubts({ kind, usd }, view(read(), k))];
  if (warnings.length) return { warnings };
  return change(s => { record(s, k, kind, { usd, source, at: Date.now(), ...(kind === 'psa10' && { basis, ...(sold && { sold }) }) }); return view(s, k); });
}

/** Load a card list or backup. Cards already in the binder and prices already saved are left alone. */
export function importData(d) {
  const bad = () => { throw new Error('That is not a card list file for this app.'); };
  if (d?.format !== 'card-binder-1' || !Array.isArray(d.items) || !Array.isArray(d.prices)) bad();
  const ok = o => /^[\w.\-!%?]{1,60}$/.test(o?.card) && /^[\w|+.\-]{1,160}$/.test(o.variant);
  if (!d.items.every(i => ok(i) && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 1000)) bad();
  if (!d.prices.every(p => ok(p) && KINDS.includes(p.kind) && SOURCES.includes(p.source) && p.usd > 0 && p.usd < 1e7 && p.checked > 0 && p.checked <= Date.now() + DAY && (p.basis == null || BASES.includes(p.basis)) && (p.sold == null || (p.sold > 0 && p.sold <= Date.now() + DAY)))) bad();
  const decks = d.decks ?? [];
  if (!Array.isArray(decks) || !decks.every(x => /^\w{1,40}$/.test(x?.id) && typeof x.name === 'string' && ['standard', 'expanded', 'casual'].includes(x.format) && x.cards && typeof x.cards === 'object'
    && Object.entries(x.cards).every(([c, q]) => /^[\w.\-!%?]{1,60}$/.test(c) && Number.isInteger(q) && q > 0 && q <= 60))) bad();
  const chase = d.chase ?? [];
  if (!Array.isArray(chase) || !chase.every(x => /^[\w.\-!%?]{1,60}$/.test(x?.card) && /^\w{1,40}$/.test(x.deck) && Number.isInteger(x.qty) && x.qty > 0 && x.qty <= 60)) bad();
  return change(s => {
    let items = 0, prices = 0;
    for (const x of chase) if (!s.chase.some(y => y.card === x.card && y.deck === x.deck)) s.chase.push({ card: x.card, deck: x.deck, qty: x.qty, why: String(x.why || '').slice(0, 600), added: Number(x.added) || Date.now() });
    for (const x of decks) if (!s.decks.some(y => y.id === x.id)) s.decks.push({ id: x.id, name: x.name.slice(0, 40), format: x.format, cards: x.cards, plan: cleanPlan(x.plan) });
    for (const i of d.items) { const k = keyOf(i.card, i.variant); if (!Object.hasOwn(s.items, k)) { s.items[k] = { qty: i.qty, updated: Number(i.updated) || Date.now() }; items++; } }
    for (const p of d.prices) prices += record(s, keyOf(p.card, p.variant), p.kind, { usd: p.usd, source: p.source, at: p.checked, ...(p.basis && { basis: p.basis }), ...(p.sold && { sold: p.sold }) });
    return { items, prices };
  });
}

export function makeBackup() {
  const s = read();
  return { format: 'card-binder-1', made: new Date().toISOString(), chase: s.chase, decks: s.decks.map(({ id, name, format, cards, plan }) => ({ id, name, format, cards, plan })),
    items: Object.entries(s.items).map(([k, i]) => ({ ...split(k), ...i })),
    prices: Object.entries(s.prices).flatMap(([k, p]) => KINDS.flatMap(kind => (p[kind] || []).map(e => ({ ...split(k), kind, usd: e.usd, source: e.source, basis: e.basis ?? null, ...(e.sold && { sold: e.sold }), checked: e.at })))) };
}
export const markBackup = () => change(s => { s.backup = Date.now(); });

/** Cards whose PSA 10 price is missing, only an estimate, or over a month old, and not looked up lately. Most valuable first. */
export function needPsa(list, now = Date.now()) {
  const fresh = t => t > now - 30 * DAY, notes = read().notes;
  return list.filter(i => { const n = notes[keyOf(i.card, i.variant)]; return !(n && 'guide' in n && fresh(n.at)) && !(i.psa_usd != null && fresh(i.psa_at)); })
    .sort((a, b) => (b.raw_usd || 0) - (a.raw_usd || 0));
}
/** What a look-up has cost lately on this device, or null before the first one. */
export function usualCost() {
  const l = Object.values(read().notes).filter(n => 'guide' in n && n.cost > 0).sort((a, b) => b.at - a.at).slice(0, 20);
  return l.length ? l.reduce((s, n) => s + n.cost, 0) / l.length : null;
}

/** The PriceCharting page confirmed for a card, and where its set is kept, learned from pages already confirmed. */
export function knownPage(card, variant) {
  const p = read().pages, set = card.replace(/-[^-]*$/, '-'), near = Object.keys(p).find(k => k.startsWith(set) && !k.slice(set.length).split(' ')[0].includes('-'));
  return { page: p[keyOf(card, variant)] || null, folder: near ? p[near].split('/')[4] : null };
}
export function savePage(card, variant, url) {
  const page = cardPage(url); if (!page) throw new Error('That is not a PriceCharting card page. Open the card there and copy its address.');
  change(s => { s.pages[keyOf(card, variant)] = page; }); return page;
}
/** Some cards were once listed twice. Copies saved under the version that is gone move to the one that stays. */
export function mergeVariants(where) {
  const s = read(), moves = Object.keys(s.items).map(k => [k, where(split(k))]).filter(x => x[1] && x[1] !== x[0]);
  if (moves.length) change(s => { for (const [from, to] of moves) {
    if (s.items[to]) s.items[to].qty = Math.min(999, s.items[to].qty + s.items[from].qty); else s.items[to] = s.items[from];
    for (const [kind, list] of Object.entries(s.prices[from] || {})) for (const e of list) record(s, to, kind, e);
    delete s.items[from]; delete s.prices[from];
  } });
  return moves.length;
}
