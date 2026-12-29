import { prepare, search } from './catalog.js';
import { variantLabel, explain } from './variants.js';
import { workbook } from './xlsx.js';
import { readSheets, readCards, tally, findVariant } from './sheet.js';
import { SOURCES } from './pricing.js';
import * as store from './store.js';
import { raritySymbol } from './rarity.js';
import { track, ticker } from './progress.js';
import { extras } from './extra.js';
import { research, settings, saveSettings } from './research.js';

const $ = id => document.getElementById(id), app = $('app'), sheet = $('sheet');
const DAY = 864e5;
const BASES = { last: 'Most recent sale', sales: '3 or more sales', thin: 'Only 1 or 2 sales', guide: 'PriceCharting price, with sales', estimate: 'Estimate, no sales seen', unchecked: 'Older list, sales not checked' };
let cat, items = new Map(), tab = 'add', query = '', filter = 'all', sort = 'recent', find = '', openSet = null, setQuery = '', editing = false, worthBy = localStorage.getItem('card-binder-value') === 'psa' ? 'psa' : 'raw';

/** Build an element. Text is always inserted as text, never as markup. */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return e;
}
const usd = n => n == null ? '–' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const day = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
// PriceCharting names printings in its own words, so the search carries the ones that matter.
function priceChartingUrl(c, variant) {
  const extra = [/1st-edition/.test(variant) && '1st edition', /shadowless/.test(variant) && 'shadowless', /^reverse/.test(variant) && !/ball/.test(variant) && 'reverse',
    /pokeball/.test(variant) && 'poke ball', /masterball/.test(variant) && 'master ball'].filter(Boolean).join(' ');
  return 'https://www.pricecharting.com/search-products?type=prices&q=' + encodeURIComponent(`pokemon ${c.set.name} ${c.name} ${extra} #${c.number.replace(/^0+(?=\d)/, '')}`.replace(/ +/g, ' '));
}
const officialUrl = c => 'https://www.pokemon.com/us/pokemon-tcg/pokemon-cards?cardName=' + encodeURIComponent(c.name);
const keyOf = (card, variant) => `${card} ${variant}`;
const numberText = c => /^\d+$/.test(c.number) && c.set.official ? `${c.number}/${c.set.official}` : c.number;

let toastTimer;
function toast(text, label, action) {
  $('toast').replaceChildren(h('span', null, text), label ? h('button', { onclick: () => { $('toast').className = ''; action(); } }, label) : '');
  $('toast').className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').className = '', 6000);
}
const fail = e => toast(e.message);

/** Pictures to try, best first. `exact` means it shows this very version, not just the card. */
function pictures(card, variant, big) {
  const id = card.pics?.[Math.max(0, card.variants.indexOf(variant))], out = [], plain = !variant || /^(normal|holo)$/.test(variant) || card.variants.length === 1;
  if (id) for (const _ of [1, 2]) out.push({ exact: true, src: `https://tcgplayer-cdn.tcgplayer.com/product/${id}${big ? '_in_1000x1000' : '_200w'}.jpg` });
  if (card.img) out.push({ exact: plain, src: /pokemontcg/.test(card.img) ? `${card.img}${big ? '_hires' : ''}.png` : `${card.img}/${big ? 'high' : 'low'}.webp` });
  else { const any = card.pics?.find(Boolean); if (any && any !== id) out.push({ exact: false, src: `https://tcgplayer-cdn.tcgplayer.com/product/${any}${big ? '_in_1000x1000' : '_200w'}.jpg` }); }
  return out;
}
function picture(card, variant, big, tell) {
  const [type, , foil] = (variant || '').split('|'), list = pictures(card, variant, big), box = h('span', { class: 'pic' });
  const next = again => {
    const p = list.shift(); if (!p) { box.className = 'pic'; box.replaceChildren(h('span', { class: 'none' }, 'No picture')); return tell?.(null); }
    // The shine is drawn on only when the picture is not of this version.
    box.className = 'pic' + (!p.exact && (type === 'reverse' || type === 'holo') ? ` foil ${type}` : '') + (!p.exact && /ball/.test(foil || '') ? ' ball' : '') + (!p.exact && foil === 'masterball' ? ' master' : '');
    const put = () => box.replaceChildren(h('img', { src: p.src, alt: big ? `${card.name}, ${card.set.name} ${numberText(card)}` : '', loading: big ? null : 'lazy', referrerpolicy: 'no-referrer', onerror: () => next(p.src === list[0]?.src) }));
    if (again) setTimeout(put, 700); else put();
    tell?.(p.exact);
  };
  next(); return box;
}

// ---------- research by Claude ----------
const working = new Map(), MONTH = 30 * DAY;
const basisText = (basis, sold) => (BASES[basis] || '') + (basis === 'last' && sold ? `, ${day(sold)}` : '');
/** Cards worth a paid look-up by themselves. Any other card can still be researched from its own page. */
const isRare = c => !!c.rarity && !/^(common|uncommon)$/i.test(c.rarity);
/** One look-up at a time per card. It finishes and saves even if the card is closed. */
function investigate(card, variant) {
  const k = keyOf(card.id, variant);
  if (!working.has(k)) working.set(k, (async () => {
    const r = await track(k, `Claude is researching ${card.name}`, `Research on ${card.name}`, on => research(card, variantLabel(variant), on, store.knownPage(card.id, variant))), held = [];
    if (r.guide?.fits) try { store.savePage(card.id, variant, r.guide.url); } catch { /* an odd address is just not remembered */ }
    if (r.best) {
      const entry = { card: card.id, variant, kind: 'psa10', usd: r.best.usd, source: r.best.source, basis: r.best.basis, sold: r.best.sold };
      const { warnings } = r.best.fits ? store.savePrice({ ...entry, odd: r.odd }) : { warnings: ['The page it came from may be for a different version of this card.'] };
      if (warnings) held.push({ entry, warnings });
    }
    const note = { at: r.at, cost: r.cost, guide: r.guide, sale: r.sale, held };
    store.saveNote(card.id, variant, note);
    const it = items.get(k); if (it) Object.assign(it, await store.getPrice(card.id, variant));
    return note;
  })().finally(() => working.delete(k)));
  return working.get(k);
}

// ---------- update many values at once ----------
let bulk = null; // { kind, total, done, found, check, cost, stop, over, error }
async function runBulk(kind, list, size, one) {
  const b = bulk = { kind, total: list.length, done: 0, found: 0, check: [], cost: 0, stop: false, over: false, error: null, failed: 0 }, left = [...list]; let bad = 0;
  updateSheet(true);
  await Promise.all(Array.from({ length: size }, async () => {
    for (let i; !b.stop && (i = left.shift());) {
      try { await one(i, b); bad = 0; } catch (e) { b.failed++; b.error = e.message; if (e.stop || ++bad >= 3) b.stop = true; }
      b.done++; updateSheet(true);
    }
  }));
  b.over = true; updateSheet(true);
  if (tab === 'binder' && !/INPUT|SELECT/.test(document.activeElement?.tagName)) { const y = scrollY; show(); scrollTo(0, y); }
  if (!sheet.open) toast(b.error ? `Update stopped early. ${b.error}` : 'Your values are updated.');
}
const updateRaw = () => runBulk('raw', owned(), 4, async (i, b) => {
  const p = await store.getPrice(i.card, i.variant, true), it = items.get(keyOf(i.card, i.variant)); if (it) Object.assign(it, p);
  if (p.looked > Date.now() - 6e4 && p.raw_usd != null) b.found++; else if (!(p.looked > Date.now() - 6e4)) throw new Error('Some prices could not be reached. Check your internet.');
});
const updatePsa = list => runBulk('psa', list, 2, async (i, b) => {
  const n = await investigate(i.c, i.variant); b.cost += n.cost || 0;
  if (n.held.some(x => x.entry.kind === 'psa10')) b.check.push(i); else if (n.guide || n.sale) b.found++;
});
function updateSheet(onlyIfOpen) {
  if (onlyIfOpen && !(sheet.open && sheet.firstChild?.dataset?.update)) return;
  const b = bulk, going = b && !b.over, all = owned(), rare = all.filter(i => isRare(i.c)), need = store.needPsa(rare), each = store.usualCost(), key = settings().key;
  const about = n => usd(n * (each ?? 0.31)), sizes = [...new Set([10, 25, need.length].map(n => Math.min(n, need.length)))];
  const status = b && h('div', { class: 'note' }, h('p', { role: 'status' }, h('b', null, going ? (b.stop ? 'Stopping after the cards in progress…' : `Updating: ${b.done} of ${b.total}`) : `${b.stop ? 'Stopped' : 'Finished'}: ${b.done} of ${plural(b.total, 'card')}`)),
    h('p', null, `${plural(b.found, b.kind === 'raw' ? 'ungraded price' : 'PSA 10 price')} found.${b.kind === 'psa' ? ` Cost so far about ${usd(b.cost)}.` : ''}${b.failed ? ` ${plural(b.failed, 'card')} could not be checked.` : ''}`),
    b.error && h('p', { class: 'bad', role: 'alert' }, b.error),
    b.check.length > 0 && [h('p', null, 'Check these before they are saved:'), b.check.map(i => h('p', null, h('button', { class: 'link', onclick: () => openCard(i.c, i.variant) }, `${i.c.name} ${numberText(i.c)}`)))],
    going && !b.stop && h('button', { onclick: () => { b.stop = true; updateSheet(true); } }, 'Stop'));
  const top = sheet.scrollTop;
  sheet.replaceChildren(h('div', { class: 'sheet', 'data-update': '1' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Update values'), h('button', { onclick: () => sheet.close() }, 'Close')), status,
    going ? h('p', { class: 'soft' }, 'You can close this and keep using the app, but keep the app open on screen until it finishes.') : [
      h('h3', null, 'Ungraded values'), h('p', { class: 'soft' }, 'Today’s TCGplayer prices for every card in your binder. Free.'),
      h('button', { class: 'go wide', onclick: updateRaw }, `Update ${plural(all.length, 'card')}`),
      h('h3', null, 'PSA 10 values'),
      !key ? h('p', { class: 'soft' }, 'Claude looks these up. Add your key under More first.')
        : !need.length ? h('p', null, rare.length ? 'Every rare card has been looked up in the last 30 days.' : 'There are no rare cards in your binder yet.')
        : [h('p', { class: 'soft' }, `${plural(need.length, 'rare card')} without a PSA 10 price from the last 30 days, most valuable first. Commons and uncommons are left out. To look one up, open the card. Claude finds the most recent PSA 10 sale of each, and it uses your Claude Console credit. ${each == null ? 'The cost is a guess until your first look-up.' : 'The cost is based on your recent look-ups.'}`),
          sizes.map(n => h('button', { class: 'wide', onclick: () => updatePsa(need.slice(0, n)) }, `${n === need.length ? (n === 1 ? 'Look up 1 card' : `Look up all ${n}`) : `Look up the top ${n}`}, about ${about(n)}`))]]));
  if (!sheet.open) sheet.showModal(); sheet.scrollTop = top;
}

// ---------- card sheet: picture, variant, values, confirm ----------
function openCard(card, preset) {
  let variant = preset || (card.variants.length === 1 ? card.variants[0] : null), qty = 1, val = null, run = 0, form = null, note = null, noteError = null, page = null, pageUrl = null, pageError = null;
  // Prices and research arrive late. They may only redraw this card while it is still the one on screen.
  const onScreen = () => sheet.open && !!page && sheet.firstChild === page;
  const owned = v => items.get(keyOf(card.id, v))?.qty || 0;

  function got(p) {
    const it = items.get(keyOf(card.id, variant)); if (it) Object.assign(it, p);
    val = p;
  }
  async function load() {
    const mine = ++run;
    val = null; form = null; noteError = null; pageUrl = null; pageError = null; note = store.getNote(card.id, variant); draw();
    try { const p = await store.getPrice(card.id, variant); if (mine === run) { got(p); if (onScreen()) draw(); } }
    catch (e) { if (mine === run) { val = { error: e.message }; if (onScreen()) draw(); } }
  }
  async function look() {
    const mine = run, v = variant;
    noteError = null; const job = investigate(card, v); if (onScreen()) draw();
    try { const n = await job; if (mine === run && onScreen()) { note = n; got(await store.getPrice(card.id, v)); } } catch (e) { noteError = e.message; }
    if (mine === run && onScreen()) draw();
    if (tab === 'binder' && !sheet.open && !/INPUT|SELECT/.test(document.activeElement?.tagName)) { const y = scrollY; show(); scrollTo(0, y); }
  }
  function findings() {
    const { key } = settings();
    if (working.has(keyOf(card.id, variant))) return h('div', { class: 'note' }, h('p', null, 'Claude is looking for the most recent PSA 10 sale. This can take a few minutes. You can carry on adding cards, but keep the app open.'), ticker(h, keyOf(card.id, variant)));
    if (!key && !note) return h('p', { class: 'soft' }, 'Claude can look up the PSA 10 price of this card for you. Add your key under More.');
    return h('div', { class: 'note' }, note && [h('strong', null, 'What Claude found'),
        note.sale && h('p', null, h('b', null, `Most recent PSA 10 sale: ${usd(note.sale.usd)}, ${day(note.sale.sold)}. `), link(note.sale.url, note.sale.source)),
        note.guide ? h('p', null, `PriceCharting’s own PSA 10 price: ${usd(note.guide.usd)}. `, link(note.guide.url, 'See the page')) : !note.sale && !note.psa?.length && h('p', null, 'No PSA 10 sale or price was found.'),
        note.psa?.length > 0 && [h('p', null, h('b', null, 'PSA 10 sales')), h('ul', { class: 'sales' }, note.psa.map(s => h('li', null, `${usd(s.usd)}, ${day(s.at)}, `, link(s.url, s.source))))],
        note.held.map((x, i) => h('p', { class: 'bad' }, `Claude found ${usd(x.entry.usd)} (${x.entry.kind === 'raw' ? 'ungraded' : 'PSA 10'}), but it was not saved. ${x.warnings.join(' ')} `,
          h('button', { onclick: () => { try { got(store.savePrice({ ...x.entry, confirmed: true })); note = { ...note, held: note.held.filter((_, j) => j !== i) }; store.saveNote(card.id, variant, note); draw(); if (preset) show(); } catch (e) { fail(e); } } }, 'Save it anyway'))),
        h('p', { class: 'soft' }, `${day(note.at)}, cost about ${usd(note.cost)}`)],
      noteError && h('p', { class: 'bad', role: 'alert' }, noteError),
      key && h('button', { onclick: look }, note ? 'Research PSA 10 price again' : 'Research PSA 10 price'));
  }
  function savePrice(confirmed) {
    const f = form, usd = parseFloat(String(f.usd).replace(/[$,\s]/g, ''));
    f.error = null; f.warnings = null;
    try {
      const p = store.savePrice({ card: card.id, variant, kind: f.kind, usd, source: f.source, basis: f.basis, confirmed });
      if (p.warnings) f.warnings = p.warnings; else { got(p); form = null; if (preset) show(); }
    } catch (e) { f.error = e.message; }
    draw();
  }
  function choose(v) {
    variant = v; const mine = run + 1;
    load().then(() => { // research what was just entered, unless there is a recent answer
      const s = settings(), fresh = t => t > Date.now() - MONTH;
      if (mine === run && (onScreen() || owned(v)) && s.key && s.auto && isRare(card) && !(fresh(note?.at) && 'guide' in note) && !(['last', 'sales', 'guide'].includes(val?.psa_basis) && fresh(val.psa_at))) look();
    });
  }

  function change(delta) {
    const v = variant;
    try { setQty(card, v, delta, val); } catch (e) { return fail(e); }
    if (preset) { if (owned(v)) draw(); else { sheet.close(); toast(`Removed ${card.name}.`, 'Undo', () => { try { setQty(card, v, -delta); show(); } catch (e) { fail(e); } }); } return show(); }
    sheet.close(); query = ''; show(); app.querySelector('input')?.focus();
    toast(`Added ${card.name}. You have ${owned(v)}.`, 'Undo', () => { try { setQty(card, v, -delta); show(); } catch (e) { fail(e); } });
  }

  function values() {
    if (!variant) return h('p', { class: 'soft' }, 'Pick the variant that matches your card to see its value.');
    const box = (kind, title, usdValue, source, at, basis, sold) => h('div', null, h('span', { class: 'soft' }, title),
      h('strong', null, !val ? '…' : usdValue == null ? 'No price' : usd(usdValue)),
      source && h('span', { class: 'soft' }, `${source}, ${day(at)}`), source && h('br'), basis && h('span', { class: ['last', 'sales', 'guide'].includes(basis) ? 'soft' : 'soft bad' }, basisText(basis, sold)), basis && h('br'),
      val && !val.error && h('button', { class: 'link', onclick: () => { form = { kind, usd: '', source: 'PriceCharting', basis: '' }; draw(); $('usd').focus(); } }, usdValue == null ? 'Add price' : 'Update'));
    return [h('div', { class: 'vals' }, box('raw', 'Pack-fresh, ungraded', val?.raw_usd, val?.raw_source, val?.raw_at), box('psa10', 'Graded PSA 10', val?.psa_usd ?? val?.est_usd, val?.psa_source ?? val?.est_source, val?.psa_at ?? val?.est_at, val?.psa_basis ?? val?.est_basis, val?.psa_sold)),
      val?.error && h('p', { class: 'bad' }, val.error), form && priceForm(), findings(),
      h('p', null, 'Check on ', link(store.knownPage(card.id, variant).page || priceChartingUrl(card, variant), 'PriceCharting'), ' or ', link(officialUrl(card), 'Pokemon.com')), pageForm()];
  }

  /** The person can point to the right PriceCharting page. It is remembered and read first from then on. */
  function pageForm() {
    if (pageUrl == null) return h('button', { class: 'link', onclick: () => { pageUrl = ''; draw(); $('pcpage').focus(); } }, 'Set the right PriceCharting page');
    return h('form', { class: 'entry', onsubmit: e => { e.preventDefault(); try { store.savePage(card.id, variant, pageUrl); pageUrl = null; pageError = null; if (settings().key) return look(); toast('Page saved.'); } catch (x) { pageError = x.message; } draw(); } },
      h('label', { for: 'pcpage' }, 'Paste the address of this card’s page on PriceCharting'),
      h('input', { id: 'pcpage', type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://www.pricecharting.com/game/…', value: pageUrl, oninput: e => { pageUrl = e.target.value; } }),
      pageError && h('p', { class: 'bad', role: 'alert' }, pageError),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { pageUrl = null; pageError = null; draw(); } }, 'Cancel'), h('button', { class: 'go grow' }, settings().key ? 'Save and research' : 'Save page')));
  }

  function priceForm() {
    const f = form;
    return h('form', { class: 'entry', onsubmit: e => { e.preventDefault(); savePrice(false); } },
      h('strong', null, f.kind === 'raw' ? 'Ungraded price' : 'PSA 10 price'),
      h('div', { class: 'row' },
        h('input', { id: 'usd', class: 'grow', inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Price in dollars', autocomplete: 'off', value: f.usd, oninput: e => { f.usd = e.target.value; f.warnings = null; } }),
        h('select', { class: 'grow', 'aria-label': 'Where the price came from', onchange: e => f.source = e.target.value }, SOURCES.map(x => h('option', { selected: x === f.source }, x)))),
      f.kind === 'psa10' && h('select', { 'aria-label': 'What the price is based on', onchange: e => f.basis = e.target.value }, h('option', { value: '', selected: !f.basis }, 'What is it based on?'), Object.entries(BASES).filter(([v]) => v !== 'unchecked').map(([v, t]) => h('option', { value: v, selected: v === f.basis }, t))),
      f.error && h('p', { class: 'bad', role: 'alert' }, f.error),
      f.warnings && h('p', { class: 'bad', role: 'alert' }, f.warnings.join(' '), ' Is it right?'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { form = null; draw(); } }, 'Cancel'),
        f.warnings ? h('button', { type: 'button', class: 'go grow', onclick: () => savePrice(true) }, 'Yes, save it') : h('button', { class: 'go grow' }, 'Save price')));
  }

  function draw() {
    const top = sheet.scrollTop, have = variant ? owned(variant) : 0;
    const step = (out, less, more) => h('div', { class: 'step' }, h('button', { 'aria-label': 'One fewer', onclick: less }, '−'), h('output', null, out), h('button', { 'aria-label': 'One more', onclick: more }, '+'));
    const said = h('p', { class: 'soft said' });
    sheet.replaceChildren(page = h('div', { class: 'sheet' },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', null, card.name),
        h('span', { class: 'soft' }, `${card.set.name} · ${numberText(card)}${card.rarity ? ' · ' : ''}`, raritySymbol(card), card.rarity)),
        h('button', { onclick: () => sheet.close() }, 'Close')),
      picture(card, variant, true, exact => { said.textContent = exact === null ? '' : exact ? (/\|/.test(variant || '') && card.variants.length > 1 ? `This is the ${variantLabel(variant)} version.` : '') : `This is the regular picture. There is none of the ${variantLabel(variant)} version, so any shine is drawn on.`; }), said,
      !preset && h('strong', null, card.variants.length > 1 ? 'Which one do you have?' : 'Variant'),
      preset ? h('div', { class: 'row' }, h('strong', { class: 'grow' }, variantLabel(variant)), have > 0 && h('button', { onclick: () => editCard({ card: card.id, variant }) }, 'Edit')) : h('div', { class: 'chips explain' }, card.variants.map(v =>
        h('button', { 'aria-pressed': String(v === variant), onclick: () => choose(v) }, h('b', null, variantLabel(v) + (owned(v) ? ` (have ${owned(v)})` : '')), h('span', null, explain(v, card.variants))))),
      values(),
      h('div', { class: 'foot row' }, preset
        ? [h('span', { class: 'grow' }, 'Copies you have'), step(have, () => change(-1), () => change(1))]
        : [step(qty, () => { qty = Math.max(1, qty - 1); draw(); }, () => { qty = Math.min(99, qty + 1); draw(); }),
           h('button', { class: 'go grow', disabled: !variant, onclick: () => change(qty) }, variant ? 'Yes, this is my card' : 'Choose a variant')])));
    sheet.scrollTop = top;
  }
  draw(); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
  if (variant) preset ? load() : choose(variant);
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

function setQty(card, variant, delta, val) {
  const qty = store.addCopies(card.id, variant, delta);
  const k = keyOf(card.id, variant);
  if (qty) items.set(k, { ...(items.get(k) || val || {}), card: card.id, variant, qty, updated: Date.now() }); else items.delete(k);
}

// ---------- edit a card already in the binder ----------
/** Save a correction, redraw where the person was, and offer to undo it. */
function applyEdit(text, from, qty, to, move) {
  const y = scrollY, undo = store.editItem(from, qty, to, move), again = () => { readItems(); show(); scrollTo(0, y); refreshPrices(); };
  if (sheet.open) sheet.close(); again();
  toast(text, 'Undo', () => { try { undo(); again(); } catch (e) { fail(e); } });
}
const removeCard = i => { try { applyEdit(`Removed ${cat.byId.get(i.card).name}.`, i, 0); } catch (e) { fail(e); } };
function editCard(from, d = {}) {
  const now = items.get(keyOf(from.card, from.variant)), was = cat.byId.get(from.card); if (!now) return fail(new Error('That card is no longer in your binder.'));
  let qty = d.qty ?? String(now.qty), card = d.card || was, variant = d.variant || from.variant, move = null, error = null;
  const typed = () => /^\d{1,3}$/.test(qty.trim()) ? +qty : 0; // read again on every tap, as typing does not always redraw
  function draw() {
    const n = typed(), moved = card !== was || variant !== from.variant, m = Math.min(move ?? n, n), there = moved ? items.get(keyOf(card.id, variant))?.qty || 0 : 0;
    const save = e => { e.preventDefault(); const n = typed(); try {
      if (!n) throw new Error('Enter a number of copies from 1 to 999. To take the card out, use Remove.');
      applyEdit(`Saved ${card.name}.`, from, n, { card: card.id, variant }, Math.min(move ?? n, n));
    } catch (x) { error = x.message; draw(); } };
    const set = x => { qty = String(Math.max(1, Math.min(999, x))); error = null; draw(); };
    sheet.replaceChildren(h('form', { class: 'sheet edit', onsubmit: save },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Edit card'), h('button', { type: 'button', onclick: () => sheet.close() }, 'Cancel')),
      picture(card, variant, true),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', null, card.name), h('div', { class: 'soft' }, `${card.set.name} · ${numberText(card)}`)),
        h('button', { type: 'button', onclick: () => { sheet.close(); more.pick('Choose the right card', {}, (c, v) => editCard(from, { qty, card: c, variant: v })); } }, 'Wrong card?')),
      h('label', { class: 'field' }, 'Version', h('select', { id: 'ver', onchange: e => { variant = e.target.value; error = null; draw(); } }, [...new Set([...card.variants, variant])].map(v => h('option', { value: v, selected: v === variant }, variantLabel(v))))),
      h('p', { class: 'soft' }, explain(variant, card.variants)),
      h('div', { class: 'field' }, h('label', { for: 'copies' }, 'Copies'), h('div', { class: 'step' }, h('button', { type: 'button', 'aria-label': 'One fewer', onclick: () => set(typed() - 1) }, '−'),
        h('input', { id: 'copies', inputmode: 'numeric', autocomplete: 'off', value: qty, oninput: e => { qty = e.target.value; error = null; if (card !== was || variant !== from.variant) { const at = e.target.selectionStart; draw(); $('copies').focus(); $('copies').setSelectionRange(at, at); } } }), h('button', { type: 'button', 'aria-label': 'One more', onclick: () => set(typed() + 1) }, '+'))),
      moved && n > 1 && h('label', { class: 'field' }, 'Change', h('select', { id: 'move', onchange: e => { move = +e.target.value; draw(); } }, Array.from({ length: n }, (_, i) => n - i).map(x => h('option', { value: x, selected: x === m }, x === n ? `All ${n} copies` : `${x} of ${n} copies`)))),
      moved && h('p', { class: 'note' }, `Was: ${was.name}, ${was.set.name} ${numberText(was)}, ${variantLabel(from.variant)}.`, m < n && ` ${n - m} will stay as that.`, there > 0 && ` You already have ${there} of the new one, so you will have ${there + m}.`),
      error && h('p', { class: 'bad', role: 'alert' }, error),
      h('div', { class: 'foot row' }, h('button', { type: 'button', onclick: () => removeCard(from) }, 'Remove from binder'), h('button', { class: 'go grow' }, 'Save'))));
  }
  draw(); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
}
function editRow(i) {
  const name = i.c.name, step = d => { try { applyEdit(d + i.qty ? `${name}: ${plural(i.qty + d, 'copy').replace('copys', 'copies')}.` : `Removed ${name}.`, i, i.qty + d); } catch (e) { fail(e); } };
  return h('li', null, picture(i.c, i.variant), h('div', null, h('b', null, name), h('div', { class: 'soft' }, `${i.c.set.name} · ${numberText(i.c)}`), h('div', { class: 'soft' }, variantLabel(i.variant)),
    h('div', { class: 'row tools' }, h('div', { class: 'step' }, h('button', { 'aria-label': `One fewer ${name}`, onclick: () => step(-1) }, '−'), h('output', null, i.qty), h('button', { 'aria-label': `One more ${name}`, onclick: () => step(1) }, '+')),
      h('button', { 'aria-label': `Edit ${name}`, onclick: () => editCard(i) }, 'Edit'), h('button', { 'aria-label': `Remove ${name}`, onclick: () => removeCard(i) }, 'Remove'))));
}

// ---------- screens ----------
const owned = () => [...items.values()].map(i => ({ ...i, c: cat.byId.get(i.card) })).filter(i => i.c);

function cardRow(c, variant, right, click) {
  return h('li', null, h('button', { onclick: click }, picture(c, variant),
    h('span', null, h('b', null, c.name), h('span', { class: 'soft' }, `${c.set.name} · ${numberText(c)}`), variant && h('span', { class: 'soft' }, h('br'), variantLabel(variant))),
    h('span', { class: 'num' }, right)));
}

function addScreen() {
  const out = h('div', { class: 'body' });
  const results = () => {
    const { hits, total, close } = search(cat, query);
    const have = new Map(); for (const i of items.values()) have.set(i.card, (have.get(i.card) || 0) + i.qty);
    out.replaceChildren(...!query.trim()
      ? [h('p', { class: 'empty' }, 'Type a name, a number, or both. Try “charizard 4/102”. The number is at the bottom of the card.'), installCard() || '']
      : !total ? [h('p', { class: 'empty' }, 'No card matches. Check the spelling, or try just the name or just the number.')]
      : [h('p', { class: 'soft' }, close ? 'Nothing matches all of that. These are the closest cards.' : total > hits.length ? `Showing ${hits.length} of ${total.toLocaleString()}. Add the card number to narrow it down.` : plural(total, 'match').replace('matchs', 'matches')),
         h('ul', { class: 'list' }, hits.map(c => cardRow(c, null, have.get(c.id) ? `Have ${have.get(c.id)}` : '', () => openCard(c))))]);
  };
  results();
  return [h('header', { class: 'top' }, h('h1', null, 'Add a card'),
    h('input', { id: 'q', type: 'search', value: query, placeholder: 'Name and number', 'aria-label': 'Card name and number', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', oninput: e => { query = e.target.value; results(); } })), out];
}

function binderScreen() {
  const all = owned(), total = all.reduce((s, i) => s + i.qty, 0), worth = all.reduce((s, i) => s + (i.raw_usd || 0) * i.qty, 0);
  const real = all.reduce((s, i) => s + ((i.psa_usd || 0) * i.qty), 0);
  const guess = all.reduce((s, i) => s + (i.est_usd || 0) * i.qty, 0), guesses = all.reduce((s, i) => s + (i.est_usd != null ? i.qty : 0), 0);
  const psa = worthBy === 'psa', sold = all.reduce((s, i) => s + (i.psa_usd != null ? i.qty : 0), 0), missing = all.filter(i => i.raw_usd == null).length, out = h('div', { class: 'body' });
  const list = () => {
    const f = find.trim() && new Set(search(cat, find, Infinity).hits.map(c => c.id));
    const shown = all.filter(i => (filter === 'dupes' ? i.qty > 1 : filter === 'top' ? i.psa_usd != null : true) && (!f || f.has(i.card)));
    shown.sort({ recent: (a, b) => b.updated - a.updated, value: (a, b) => psa ? (b.psa_usd || 0) - (a.psa_usd || 0) || (b.est_usd || 0) - (a.est_usd || 0) : (b.raw_usd || 0) - (a.raw_usd || 0), psa: (a, b) => (b.psa_usd || 0) - (a.psa_usd || 0),
      name: (a, b) => a.c.name.localeCompare(b.c.name), set: (a, b) => a.c.set.i - b.c.set.i || a.c.set.cards.indexOf(a.c) - b.c.set.cards.indexOf(b.c) }[filter === 'top' ? 'psa' : sort]);
    if (filter === 'top') shown.splice(10);
    out.replaceChildren(editing && shown.length ? h('ul', { class: 'lines chase' }, shown.map(editRow)) : shown.length
      ? h('ul', { class: 'list' }, shown.map(i => cardRow(i.c, i.variant, [psa || filter === 'top' ? [h('b', null, usd(i.psa_usd ?? i.est_usd)), h('span', { class: 'soft' }, i.psa_usd != null ? 'PSA 10' : i.est_usd != null ? 'PSA 10 estimate' : 'No PSA 10 price', h('br'))] : [h('b', null, usd(i.raw_usd)), h('span', { class: 'soft' }, 'Ungraded', h('br'))],
          h('span', { class: 'soft' }, filter === 'dupes' ? `${i.qty - 1} to trade` : `× ${i.qty}`)], () => openCard(i.c, i.variant))))
      : h('p', { class: 'empty' }, !all.length ? 'Your binder is empty. Add your first card.' : filter === 'dupes' && !f ? 'No duplicates yet. Extra copies of the same card and variant show up here.' : 'Nothing matches.'));
  };
  list();
  const pick = (value, set, opts, label) => h('select', { 'aria-label': label, onchange: e => { set(e.target.value); list(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  return [h('header', { class: 'top' },
    h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', null, usd(psa ? real : worth)), h('span', { class: 'soft' }, psa ? `If graded PSA 10. ${sold} of ${plural(total, 'card')} ${sold === 1 ? 'has' : 'have'} a price with sales behind it${guesses ? `. Not counted: ${usd(guess)} in estimates for ${guesses} more` : ''}` : `${plural(total, 'card')}, ungraded value${missing ? `. ${missing} without a price` : ''}`)),
      (all.length > 0 || editing) && h('button', { 'aria-pressed': String(editing), onclick: () => { editing = !editing; show(); } }, editing ? 'Done' : 'Edit'),
      !editing && h('button', { disabled: !all.length, onclick: async e => { const b = e.target; b.disabled = true; try { await exportExcel(); } catch (x) { fail(x); } b.disabled = false; } }, 'Excel')),
    all.length > 0 && !editing && h('button', { class: 'wide', onclick: () => updateSheet() }, bulk && !bulk.over ? `Updating values: ${bulk.done} of ${bulk.total}` : 'Update values'),
    h('div', { class: 'toggle', role: 'group', 'aria-label': 'Value to show' }, [['raw', 'Ungraded value'], ['psa', 'PSA 10 value']].map(([v, t]) => h('button', { 'aria-pressed': String(v === worthBy), onclick: () => { worthBy = v; try { localStorage.setItem('card-binder-value', v); } catch {} show(); } }, t))),
    h('input', { id: 'find', type: 'search', value: find, placeholder: 'Find in my binder', 'aria-label': 'Find in my binder', oninput: e => { find = e.target.value; list(); } }),
    h('div', { class: 'row', style: 'margin-top:8px' },
      pick(filter, v => filter = v, [['all', 'All cards'], ['dupes', 'Duplicates to trade'], ['top', 'Top 10 by PSA 10']], 'Show'),
      pick(sort, v => sort = v, [['recent', 'Newest'], ['value', 'Highest value'], ['name', 'Name'], ['set', 'Set order']], 'Sort by'))), out];
}

function progress() {
  const m = new Map(); for (const i of owned()) (m.get(i.c.set) || m.set(i.c.set, new Set()).get(i.c.set)).add(i.card);
  return m;
}
function setsScreen() {
  const mine = progress();
  if (openSet) {
    const got = mine.get(openSet) || new Set(), all = openSet.cards;
    return [h('header', { class: 'top' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', null, openSet.name), h('span', { class: 'soft' }, `${openSet.serie} · ${got.size} of ${all.length} cards`)),
      h('button', { onclick: () => { openSet = null; show(); } }, 'All sets'))),
      h('div', { class: 'body grid' }, all.map(c => h('button', { class: got.has(c.id) ? '' : 'no', 'aria-label': `${c.name} ${c.number}, ${got.has(c.id) ? 'owned' : 'missing'}`, onclick: () => openCard(c) }, picture(c), `${c.number} ${c.name}`)))];
  }
  const out = h('div', { class: 'body' });
  const list = () => {
    const w = setQuery.trim().toLowerCase();
    const l = cat.sets.filter(s => s.cards.length && (!w || `${s.name} ${s.serie}`.toLowerCase().includes(w))).reverse().sort((a, b) => mine.has(b) - mine.has(a));
    out.replaceChildren(h('ul', { class: 'list sets' }, l.map(s => { const n = mine.get(s)?.size || 0;
      return h('li', null, h('button', { onclick: () => { openSet = s; show(); scrollTo(0, 0); } }, h('span', null, h('b', null, s.name), h('span', { class: 'soft' }, `${s.serie} · ${s.date.slice(0, 4)}`), n > 0 && h('div', { class: 'bar' }, h('i', { style: `width:${n / s.cards.length * 100}%` }))), h('span', { class: 'num' }, `${n}/${s.cards.length}`))); })));
  };
  list();
  return [h('header', { class: 'top' }, h('h1', null, 'Sets'), h('input', { id: 'sq', type: 'search', value: setQuery, placeholder: 'Find a set', 'aria-label': 'Find a set', oninput: e => { setQuery = e.target.value; list(); } })), out];
}

// ---------- installing as an app ----------
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (cat && !sheet.open && (tab === 'more' || (tab === 'add' && !query))) show(); });
addEventListener('appinstalled', () => { installPrompt = null; if (cat && !sheet.open) show(); });
function installCard() {
  if (installed()) return null;
  const canAsk = !!installPrompt;
  return h('div', { class: 'install' }, h('strong', null, 'Install Card Binder as an app'),
    h('p', { class: 'soft' }, canAsk ? 'It gets its own icon with your other apps and opens full screen.'
      : apple ? 'In Safari, tap Share, then Add to Home Screen. Open it from that icon before you add cards, because the app and Safari save separately.'
      : 'On a phone or tablet, open your browser’s menu and choose Install app or Add to Home screen.'),
    canAsk && h('button', { class: 'go', onclick: async () => { const p = installPrompt; installPrompt = null; await p.prompt(); show(); } }, 'Install'));
}

function claudeSettings() {
  const s = settings(), info = h('p', { class: 'soft' }, s.key
    ? 'Your key is saved on this phone only, and is not in backups. Each card researched is charged to your Claude Console account.'
    : 'Claude can look up the most recent PSA 10 sale of a card. This uses your own Claude Console key and is charged to that account, usually about 10 to 35 cents a card.');
  return [h('h3', null, 'Research by Claude'), info, s.key
    ? h('div', null, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.auto, onchange: e => saveSettings({ ...s, auto: e.target.checked }) }), 'Research each rare card as I enter it'),
        h('button', { onclick: () => { saveSettings({ key: '' }); show(); } }, 'Remove my key'))
    : h('form', { class: 'row', onsubmit: e => { e.preventDefault(); const key = e.target.key.value.trim(); if (!/^sk-ant-\S{20,}$/.test(key)) return toast('That does not look like a Claude key. It starts with sk-ant-.'); saveSettings({ key, auto: true }); show(); toast('Key saved on this phone.'); } },
        h('input', { name: 'key', type: 'password', autocomplete: 'off', placeholder: 'sk-ant-…', 'aria-label': 'Claude Console key', required: true }), h('button', { class: 'go' }, 'Save'))];
}

function moreScreen() {
  if (loaded) return reviewScreen();
  const last = store.lastBackup();
  return [h('header', { class: 'top' }, h('h1', null, 'More')), h('div', { class: 'body' }, installCard() || '',
    ...claudeSettings(),
    h('h3', null, 'Back up'), h('p', { class: 'soft' }, `Your cards are saved only on this phone, in this app. Keep a backup file in case the phone is lost or its browser data is cleared. ${last ? `Last backup ${day(last)}.` : 'No backup yet.'}`),
    h('button', { class: 'go', disabled: !items.size, onclick: async () => { try { if (await giveFile(new Blob([JSON.stringify(store.makeBackup())], { type: 'application/json' }), 'json')) { store.markBackup(); show(); } } catch (e) { fail(e); } } }, 'Save a backup'),
    h('h3', null, 'Load a file'), h('p', { class: 'soft' }, 'Load an Excel (.xlsx) or CSV list of your cards, or a Card Binder backup. With a spreadsheet you check the cards before anything is added. The file is read on this device and is not sent anywhere.'),
    h('input', { id: 'file', type: 'file', accept: '.xlsx,.xlsm,.csv,.tsv,.txt,.json,application/json,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'aria-label': 'Spreadsheet, backup or card list file', onchange: e => importFile(e.target.files[0]) }),
    h('h3', null, 'About'), h('p', { class: 'soft' }, `${cat.cards.length.toLocaleString()} cards in ${cat.sets.length} sets, updated ${cat.built}. Card data and pictures from TCGdex. Not affiliated with Nintendo or The Pokémon Company.`))];
}

// ---------- check a spreadsheet before it goes in the binder ----------
let loaded = null;
function reviewScreen() {
  const L = loaded, close = () => { loaded = null; show(); scrollTo(0, 0); }, picked = L.choose.filter(l => l.card), list = tally([...L.ready, ...L.version, ...picked, ...L.unclear.filter(l => l.on)]);
  const left = [...L.missing, ...L.choose.filter(l => !l.card)], copies = list.reduce((s, x) => s + x.qty, 0), have = list.filter(x => items.has(keyOf(x.card, x.variant))), fresh = list.length - have.length, differ = have.filter(x => items.get(keyOf(x.card, x.variant)).qty !== x.qty);
  const about = l => h('div', { class: 'soft' }, `${l.card.set.name} · ${numberText(l.card)}${l.qty > 1 ? ` · ${l.qty} copies` : ''}`), from = l => h('div', { class: 'soft' }, `${l.where}: ${l.text}`);
  const versions = l => l.card.variants.length > 1 ? h('select', { 'aria-label': `Version of ${l.card.name}`, onchange: e => { l.variant = e.target.value; keep(); } }, l.card.variants.map(v => h('option', { value: v, selected: v === l.variant }, variantLabel(v)))) : h('div', null, variantLabel(l.variant));
  const keep = () => { const y = scrollY; show(); scrollTo(0, y); };
  const group = (title, note, l, row, shut) => l.length > 0 && h('details', { class: 'note', open: !(L[`shut${title}`] ?? shut), ontoggle: e => { L[`shut${title}`] = !e.target.open; } }, h('summary', null, `${title} (${l.length.toLocaleString()})`), note && h('p', { class: 'soft' }, note), h('ul', { class: 'lines chase' }, l.map(row)));
  const finder = l => h('li', { class: 'plain' }, h('div', null, l.text, h('div', { class: 'soft' }, l.where)), h('button', { onclick: () => { query = l.find.replace(/\s+/g, ' '); tab = 'add'; show(); scrollTo(0, 0); } }, 'Find it'));
  if (L.done) return [h('header', { class: 'top' }, h('h1', null, 'Still to add')), h('div', { class: 'body' }, h('p', null, 'These rows were not added. Find each one by hand, or skip them. This list stays under More until you finish or close the app.'), h('ul', { class: 'lines' }, left.map(finder)), h('button', { class: 'go wide', onclick: close }, 'Finish'))];
  return [h('header', { class: 'top' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', null, 'Check your cards'), h('span', { class: 'soft' }, L.name)), h('button', { onclick: close }, 'Cancel'))),
    h('div', { class: 'body' }, h('p', null, `${plural(copies, 'card')} ready to add, ${list.length.toLocaleString()} different. Nothing is in your binder yet.`),
      L.notOwned > 0 && h('p', { class: 'soft' }, `${plural(L.notOwned, 'row')} left out because the sheet says you do not have them.`),
      L.skipped.length > 0 && h('p', { class: 'soft' }, `Sheets not read: ${L.skipped.join(', ')}.`),
      group('Pick the card', 'The sheet fits more than one card, or does not quite fit any. Rows you leave alone are not added.', L.choose, l => h('li', null, l.card ? picture(l.card, l.variant) : h('span'), h('div', null, from(l),
        h('select', { 'aria-label': `Card for ${l.text}`, onchange: e => { const c = cat.byId.get(e.target.value); if (c) Object.assign(l, { card: c }, findVariant(c, l.hint)); else delete l.card; keep(); } }, h('option', { value: '' }, 'Do not add'), l.options.map(c => h('option', { value: c.id, selected: c === l.card }, `${c.name}, ${c.set.name} ${numberText(c)}`))), l.card && versions(l)))),
      group('Check the version', 'The sheet does not say which version you have, or it does not match a known one. The plainest version is filled in, so change any that are wrong.', L.version, l => h('li', null, picture(l.card, l.variant), h('div', null, h('b', null, l.card.name), about(l), l.told && h('div', { class: 'soft' }, `Sheet says: ${l.told}`), versions(l)))),
      group('Do you have these?', 'The sheet does not clearly say. Tick the ones you have.', L.unclear, l => h('li', null, picture(l.card, l.variant), h('div', null, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: l.on, onchange: e => { l.on = e.target.checked; keep(); } }), h('b', null, l.card.name)), about(l), l.on && versions(l)))),
      group('Not found', 'You can add these by hand afterward.', L.missing, l => h('li', { class: 'plain' }, from(l))),
      group('Ready', null, L.ready, l => h('li', null, picture(l.card, l.variant), h('div', null, h('b', null, l.card.name), about(l), h('div', null, variantLabel(l.variant)))), L.ready.length > 20),
      differ.length > 0 && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: L.replace, onchange: e => { L.replace = e.target.checked; keep(); } }), `Change the count of ${plural(differ.length, 'card')} already in your binder to match the sheet`),
      have.length > 0 && !(L.replace && differ.length) && h('p', { class: 'soft' }, `${plural(have.length, 'card')} already in your binder will stay as ${have.length === 1 ? 'it is' : 'they are'}.`),
      h('button', { class: 'go wide', disabled: !fresh && !(L.replace && differ.length), onclick: () => { try {
        const r = store.loadCards(list, L.replace); navigator.storage?.persist?.(); readItems();
        if (left.length) L.done = true; else { loaded = null; tab = 'binder'; }
        show(); scrollTo(0, 0); refreshPrices();
        toast(`Added ${plural(r.added, 'different card')}${r.changed ? ` and changed ${r.changed}` : ''}.`, 'Undo', () => { try { r.undo(); loaded = L; L.done = false; tab = 'more'; readItems(); show(); } catch (e) { fail(e); } });
      } catch (e) { fail(e); } } }, !fresh && !(L.replace && differ.length) ? 'Nothing new to add' : fresh ? `Add ${plural(fresh, 'different card')} to my binder` : 'Update my binder'))];
}

const readItems = () => {
  store.mergeVariants(({ card, variant }) => { const c = cat.byId.get(card); return variant === 'holo||gold' && c && !c.variants.includes(variant) && c.variants.includes('holo') ? keyOf(card, 'holo') : null; });
  items = new Map(store.listItems().map(i => [keyOf(i.card, i.variant), i])); };
async function importFile(file) {
  if (!file) return;
  try {
    if (!/\.json$/i.test(file.name) && !/json/.test(file.type)) {
      const found = readCards(cat, await readSheets(file)), n = ['ready', 'version', 'choose', 'unclear', 'missing'].reduce((s, k) => s + found[k].length, 0);
      if (!n) throw new Error(found.notOwned ? 'Every card in that file is marked as one you do not have.' : 'No cards were found in that file. It needs a card name and number on each row.');
      loaded = { ...found, name: file.name, replace: false }; tab = 'more'; show(); scrollTo(0, 0); return;
    }
    const { items: added } = store.importData(await file.text().then(JSON.parse).catch(() => null));
    navigator.storage?.persist?.();
    readItems(); tab = 'binder'; show(); toast(`Added ${plural(added, 'different card')} to your binder.`); refreshPrices();
  } catch (e) { fail(e); }
}

/** Hand a file to the phone's share sheet, or download it. False if the person cancelled. */
async function giveFile(blob, ext) {
  const file = new File([blob], `Card Binder ${new Date().toLocaleDateString('en-CA')}.${ext}`, { type: blob.type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: file.name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

const more = extras({ h, usd, plural, day, link, picture, cardRow, numberText, sheet, toast, fail, openCard, getCat: () => cat, getItems: () => items, reload: () => readItems(),
  show: only => { if (!only || (only === tab && !sheet.open && !/INPUT|SELECT/.test(document.activeElement?.tagName))) show(); } });
const TABS = { add: ['Add', addScreen], binder: ['Binder', binderScreen], sets: ['Sets', setsScreen], trade: ['Trade', more.tradeScreen], decks: ['Decks', more.decksScreen], more: ['More', moreScreen] };
function show() {
  app.replaceChildren(...TABS[tab][1]());
  $('tabs').hidden = false;
  $('tabs').replaceChildren(...Object.entries(TABS).map(([k, [label]]) => h('button', { 'aria-current': k === tab ? 'page' : null, onclick: () => { if (k === tab) { openSet = null; more.home(); } editing = false; tab = k; show(); scrollTo(0, 0); } }, label)));
}

// ---------- Excel: a summary, then one tab per set split into have and don't have ----------
async function exportExcel() {
  const saved = new Map(store.listPrices().map(p => [keyOf(p.card, p.variant), p]));
  const all = owned(), mine = progress(), when = t => t ? new Date(t).toLocaleDateString('en-CA') : '';
  const byPsa = (a, b) => (b.psa_usd || 0) - (a.psa_usd || 0) || (b.est_usd || 0) - (a.est_usd || 0) || (b.raw_usd || 0) - (a.raw_usd || 0);
  const COLS = ['Card', 'Number', 'Variant', 'Ungraded value', 'PSA 10 value', 'PSA 10 basis', 'Copies', 'Spare to trade', 'Rarity', 'Ungraded source', 'Ungraded checked', 'PSA 10 source', 'PSA 10 checked', 'Link'];
  const W = [28, 10, 30, 15, 14, 24, 8, 14, 22, 17, 17, 15, 15, 8], bold = a => a.map(b => ({ b }));
  const line = (c, v, p, qty) => [c.name, numberText(c), variantLabel(v), { usd: p?.raw_usd }, { usd: p?.psa_usd ?? p?.est_usd }, basisText(p?.psa_basis ?? p?.est_basis, p?.psa_sold), qty || '', qty > 1 ? qty - 1 : '', c.rarity,
    p?.raw_source, when(p?.raw_at), p?.psa_source ?? p?.est_source, when(p?.psa_at ?? p?.est_at), { url: priceChartingUrl(c, v), text: 'View' }];
  const sum = (l, f) => ({ usd: l.reduce((s, i) => s + (f(i) || 0) * i.qty, 0) }), count = l => l.reduce((s, i) => s + i.qty, 0);
  const last = all.filter(i => i.psa_basis === 'last'), real = all.filter(i => i.psa_basis === 'sales'), few = all.filter(i => i.psa_basis === 'thin'), listed = all.filter(i => i.psa_basis === 'guide'), guessed = all.filter(i => i.est_usd != null), spare = all.filter(i => i.qty > 1).map(i => ({ ...i, qty: i.qty - 1 }));
  const used = new Set(['summary', 'all cards']);
  const tabName = n => { const base = n.replace(/[\[\]:*?\/\\']/g, '').slice(0, 27); let t = base, k = 2; while (used.has(t.toLowerCase())) t = `${base} ${k++}`; used.add(t.toLowerCase()); return t; };
  const sets = cat.sets.filter(s => mine.has(s)).reverse();
  const blob = workbook([
    { name: 'Summary', widths: [44, 24, 16, 16, 26], rows: [
      bold(['My collection', 'Value', 'Copies']),
      ['Ungraded value today', sum(all, i => i.raw_usd), count(all)],
      ['PSA 10 value from the most recent sale', sum(last, i => i.psa_usd), count(last)],
      ['PSA 10 value backed by 3 or more sales', sum(real, i => i.psa_usd), count(real)],
      ['PSA 10 value backed by only 1 or 2 sales', sum(few, i => i.psa_usd), count(few)],
      ['PriceCharting PSA 10 price, with sales on its page', sum(listed, i => i.psa_usd), count(listed)],
      ['PSA 10 estimates, no sales seen or not checked', sum(guessed, i => i.est_usd), count(guessed)],
      ['Spares to trade, ungraded', sum(spare, i => i.raw_usd), count(spare)], [],
      bold(['Top 10 by PSA 10 value', 'Set', 'PSA 10', 'Ungraded', 'PSA 10 basis']),
      ...all.filter(i => i.psa_usd != null).sort(byPsa).slice(0, 10).map(i => [`${i.c.name} ${numberText(i.c)}, ${variantLabel(i.variant)}`, i.c.set.name, { usd: i.psa_usd }, { usd: i.raw_usd }, basisText(i.psa_basis, i.psa_sold)]), [],
      bold(['Set progress', 'Series', 'Have', 'Cards', 'Complete %']),
      ...sets.map(s => [s.name, s.serie, mine.get(s).size, s.cards.length, Math.round(mine.get(s).size / s.cards.length * 1000) / 10]), [],
      ['PSA 10 values only apply if a card is graded and comes back a 10. Blank means no price was found.']] },
    ...(store.listChase().length ? [{ name: tabName('Chase list'), widths: [30, 24, 14, 20, 12, 14, 22, 60], rows: [bold(['Card', 'Set', 'Number', 'Rarity', 'Wanted', 'Ungraded', 'For deck', 'Why']), ...store.listChase().map(x => ({ ...x, c: cat.byId.get(x.card) })).filter(x => x.c)
      .map(x => [x.c.name, x.c.set.name, numberText(x.c), x.c.rarity, x.qty, { usd: saved.get(keyOf(x.card, x.c.variants[0]))?.raw_usd }, store.listDecks().find(d => d.id === x.deck)?.name || '', x.why || ''])] }] : []),
    { name: 'All cards', widths: [24, ...W], filter: true, rows: [bold(['Set', ...COLS]), ...all.sort(byPsa).map(i => [i.c.set.name, ...line(i.c, i.variant, i, i.qty)])] },
    ...sets.map(s => {
      const have = all.filter(i => i.c.set === s).sort(byPsa);
      const need = s.cards.filter(c => !mine.get(s).has(c.id)).map(c => ({ c, p: saved.get(keyOf(c.id, c.variants[0])) })).sort((a, b) => byPsa(a.p || {}, b.p || {}));
      return { name: tabName(s.name), widths: W, rows: [bold(['Cards I have']), bold(COLS), ...have.map(i => line(i.c, i.variant, i, i.qty)), [], bold(["Cards I don't have"]), bold(COLS), ...need.map(({ c, p }) => line(c, c.variants[0], p, 0))] };
    }),
  ]);
  await giveFile(blob, 'xlsx');
}

/** Refresh day-old ungraded prices in the background, a few at a time. */
async function refreshPrices() {
  const old = [...items.values()].filter(i => !(i.looked > Date.now() - DAY)).slice(0, 200);
  if (!old.length) return;
  await Promise.all([0, 1, 2, 3].map(async () => { for (let i; (i = old.pop());) try {
    const p = await store.getPrice(i.card, i.variant); Object.assign(i, p);
  } catch { return; } }));
  if (tab === 'binder' && !sheet.open && document.activeElement?.tagName !== 'INPUT') show();
}

/** Another tab changed the binder. Never redraw under someone's fingers. */
function refresh() {
  if (!cat) return;
  readItems();
  if (!sheet.open && !/INPUT|SELECT/.test(document.activeElement?.tagName)) show();
}

async function start() {
  try {
    const r = await fetch('data/catalog.json').catch(() => null);
    if (!r?.ok) throw new Error('The card list did not load. Check your internet and try again.');
    cat = prepare(await r.json());
    readItems();
    show(); refreshPrices();
  } catch (e) { app.replaceChildren(h('div', { class: 'empty' }, h('p', null, e.message), h('button', { class: 'go', onclick: start }, 'Try again'))); }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
addEventListener('storage', refresh);
start();
