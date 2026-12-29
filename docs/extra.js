// The Trade and Decks screens.
import { track, ticker } from './progress.js';
import { FORMATS, isLegal, copiesFor, checkDeck, compareTrade, swapIsSound, TYPES, SPEEDS, DAMAGE, TARGETS, cleanPlan, hasPlan, fitsPlan, fittingAttack, describeAttack, attacksOf, isBasicEnergy, energyTypes, energyNow, setEnergy, recommendEnergy } from './play.js';
import { deckAdvice, rateTrade, RATINGS, settings, saveSettings } from './research.js';
import { deckFacts, suggestTrainers, wantedPokemon } from './trainers.js';
import { search } from './catalog.js';
import { variantLabel, explain } from './variants.js';
import { raritySymbol, marksOf } from './rarity.js';
import * as store from './store.js';

export function extras({ h, usd, plural, day, link, picture, cardRow, numberText, sheet, toast, fail, show, reload, openCard, getCat, getItems }) {
  const counts = () => { const m = new Map(); for (const i of getItems().values()) m.set(i.card, (m.get(i.card) || 0) + i.qty); return m; };
  const step = (n, less, more, name) => h('div', { class: 'step' }, h('button', { 'aria-label': `One fewer ${name}`, onclick: less }, '−'), h('output', null, n), h('button', { 'aria-label': `One more ${name}`, onclick: more }, '+'));
  const attempt = fn => { try { fn(); } catch (e) { fail(e); } };

  /** Search for a card in the sheet. With `mine`, the binder is listed until something is typed. */
  function pick(title, { mine, variants = true, legal, plan }, done) {
    const cat = getCat(), have = counts(), out = h('div'), finish = (c, v) => { sheet.close(); attempt(() => done(c, v)); show(); };
    const own = [...getItems().values()].map(i => ({ ...i, c: cat.byId.get(i.card) })).filter(i => i.c);
    function choose(c) {
      if (!variants || c.variants.length === 1) return finish(c, c.variants[0]);
      out.replaceChildren(h('h2', null, c.name), picture(c, null, true), h('strong', null, 'Which one?'), h('div', { class: 'chips explain' }, c.variants.map(v => h('button', { onclick: () => finish(c, v) }, h('b', null, variantLabel(v)), h('span', null, explain(v, c.variants))))));
      box.hidden = true;
    }
    function list(q) {
      if (plan) { // only Pokémon that suit the deck focus: owned first, then the newest
        const all = (q.trim() ? search(cat, q, Infinity).hits : cat.cards).filter(c => fitsPlan(c, plan) && legal(c));
        const l = all.sort((a, b) => !!have.get(b.id) - !!have.get(a.id) || (q.trim() ? 0 : b.set.i - a.set.i)).slice(0, 60);
        return out.replaceChildren(h('p', { class: 'soft' }, `${plural(all.length, 'card')} fit${all.length === 1 ? 's' : ''}. ${all.length > l.length ? `Showing ${l.length}, with yours first.` : ''}`), h('ul', { class: 'list' }, l.map(c => h('li', null, h('button', { onclick: () => choose(c) }, picture(c),
          h('span', null, h('b', null, c.name), h('span', { class: 'soft' }, `${c.set.name} · ${numberText(c)}`, h('br'), describeAttack(fittingAttack(c, plan)))), h('span', { class: 'num' }, have.get(c.id) ? `You have ${have.get(c.id)}` : ''))))));
      }
      const hits = q.trim() ? search(cat, q, 40).hits : null;
      if (mine && !hits) {
        const l = own.sort((a, b) => (b.qty > 1) - (a.qty > 1) || b.updated - a.updated).slice(0, 60);
        return out.replaceChildren(l.length ? h('ul', { class: 'list' }, l.map(i => cardRow(i.c, i.variant, `× ${i.qty}`, () => finish(i.c, i.variant)))) : h('p', { class: 'empty' }, 'Your binder is empty. Type the name and number of the card.'));
      }
      out.replaceChildren(!hits ? h('p', { class: 'empty' }, 'Type a name and number, such as “furret 136”.') : !hits.length ? h('p', { class: 'empty' }, 'No card matches.')
        : h('ul', { class: 'list' }, hits.map(c => cardRow(c, null, legal && !legal(c) ? 'Not legal' : mine && have.get(c.id) ? `You have ${have.get(c.id)}` : '', () => choose(c)))));
    }
    const box = h('input', { type: 'search', 'aria-label': 'Card name and number', placeholder: 'Name and number', autocomplete: 'off', oninput: e => list(e.target.value) });
    sheet.replaceChildren(h('div', { class: 'sheet tall' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), h('button', { onclick: () => sheet.close() }, 'Close')), box, out));
    list(''); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; box.focus();
  }

  // ---------- trade ----------
  const busy = new Set(), tried = new Set();
  function tradeScreen() {
    const cat = getCat(), t = store.getTrade(), saved = new Map(store.listPrices().map(p => [`${p.card} ${p.variant}`, p])), items = getItems();
    const lines = side => t[side].map(x => ({ ...x, c: cat.byId.get(x.card), usd: saved.get(`${x.card} ${x.variant}`)?.raw_usd ?? null, psa: saved.get(`${x.card} ${x.variant}`)?.psa_usd ?? null })).filter(x => x.c);
    const give = lines('give'), get = lines('get');
    for (const x of [...give, ...get]) { // today's price for everything on the table
      const k = `${x.card} ${x.variant}`; if (busy.has(k) || tried.has(k)) continue;
      busy.add(k); store.getPrice(x.card, x.variant).catch(() => {}).then(() => { busy.delete(k); tried.add(k); if (!busy.size && !sheet.open) { reload(); show('trade'); } });
    }
    const set = (side, x, qty) => attempt(() => { store.setTradeLine(side, x.card, x.variant, qty); show(); });
    const side = (key, title, list, empty) => h('section', null, h('div', { class: 'row' }, h('h3', { class: 'grow' }, title), h('button', { onclick: () => pick(key === 'give' ? 'Card you are trading away' : 'Card you are receiving', { mine: key === 'give' }, (c, v) => {
        const now = t[key].find(x => x.card === c.id && x.variant === v)?.qty || 0;
        store.setTradeLine(key, c.id, v, now + 1); }) }, 'Add card')),
      list.length ? h('ul', { class: 'lines' }, list.map(x => { const own = items.get(`${x.card} ${x.variant}`)?.qty || 0; return h('li', null, picture(x.c, x.variant),
        h('div', null, h('b', null, x.c.name), h('div', { class: 'soft' }, `${x.c.set.name} · ${numberText(x.c)}`), h('div', { class: 'soft' }, `${variantLabel(x.variant)}${x.c.rarity ? ' · ' : ''}`, raritySymbol(x.c), x.c.rarity),
          h('div', null, busy.has(`${x.card} ${x.variant}`) && x.usd == null ? 'Checking price…' : x.usd == null ? h('button', { class: 'link', onclick: () => openCard(x.c, x.variant) }, 'No price. Add or research one') : `${usd(x.usd)} each`, x.psa != null && h('span', { class: 'soft' }, ` · PSA 10 ${usd(x.psa)}`)),
          key === 'give' && x.qty > own && h('div', { class: 'bad' }, own ? `You have ${own} in your binder.` : 'Not in your binder.')),
        step(x.qty, () => set(key, x, x.qty - 1), () => set(key, x, x.qty + 1), x.c.name)); })) : h('p', { class: 'soft' }, empty));
    const body = [side('give', 'You give', give, 'Add the card you are trading away.'), side('get', 'You get', get, 'Add the card you are receiving.')];
    if (give.length && get.length) {
      const r = compareTrade(cat, { give, get }, counts(), store.listDecks()), short = give.some(x => x.qty > (items.get(`${x.card} ${x.variant}`)?.qty || 0));
      const rar = l => [...l.reduce((m, x) => m.set(x.c.rarity || 'Rarity not listed', (m.get(x.c.rarity || 'Rarity not listed') || 0) + x.qty), new Map())].map(([n, q]) => `${q} ${n}`).join(', ');
      const symbols = l => [...l.reduce((m, x) => { const k = x.c.rarity + marksOf(x.c); m.set(k, { c: x.c, n: (m.get(k)?.n || 0) + x.qty }); return m; }, new Map()).values()].map(({ c, n }, i) => [i ? ', ' : ' ', `${n} `, raritySymbol(c), c.rarity || 'Rarity not listed']);
      const say = r.unpriced.length ? `The value cannot be compared yet. No price for ${[...new Set(r.unpriced.map(x => x.c.name))].join(', ')}.`
        : r.even ? 'About even on value' : r.diff > 0 ? `You gain ${usd(r.diff)} in value` : `You give up ${usd(-r.diff)} in value`;
      body.push(h('section', { class: 'note' }, h('h2', null, say), h('p', null, `You give ${usd(r.give)}, you get ${usd(r.get)}${r.unpriced.length ? ', not counting cards without a price' : ''}.`), h('p', { class: 'soft' }, 'Ungraded prices. Within 10% counts as even.'),
        h('h3', null, 'Rarity'), h('p', null, 'You give:', symbols(give)), h('p', null, 'You get:', symbols(get)),
        h('h3', null, 'Set completion'), r.sets.length ? r.sets.map(s => h('p', { class: s.after < s.before ? 'bad' : null }, `${s.set.name}: ${s.before} to ${s.after} of ${s.of}`)) : h('p', null, 'No change to any set.'),
        r.lost.length > 0 && h('p', { class: 'bad' }, `This is your last copy of ${r.lost.map(c => c.name).join(', ')}.`),
        h('h3', null, 'Your decks'), r.deckNotes.length ? r.deckNotes.map(n => h('p', { class: n.good ? null : 'bad' }, n.text)) : h('p', null, 'No effect on your decks or evolution lines.'),
        get.map(x => h('p', { class: 'soft' }, `${x.c.name}: ${isLegal(cat, x.c, 'standard') ? 'legal in Standard' : isLegal(cat, x.c, 'expanded') ? 'legal in Expanded, not Standard' : 'not listed as legal in Standard or Expanded'}`))),
        ratingPanel(t, give, get, r, rar),
        short && h('p', { class: 'soft' }, 'To update your binder with this trade, first add the cards you are giving to it.'),
        h('button', { class: 'go wide', disabled: short, onclick: () => attempt(() => { const undo = store.finishTrade(); reload(); show(); toast('Trade done. Your binder is updated.', 'Undo', () => attempt(() => { undo(); reload(); show(); })); }) }, 'We traded. Update my binder'));
    }
    if (give.length || get.length) body.push(h('button', { class: 'wide', onclick: () => attempt(() => { store.clearTrade(); show(); }) }, 'Clear this trade'));
    return [h('header', { class: 'top' }, h('h1', null, 'Trade checker')), h('div', { class: 'body' }, body)];
  }

  // ---------- Claude's rating of the trade ----------
  let rating = false, rateProblem = null;
  function ratingPanel(t, give, get, r, rar) {
    const s = settings(), cat = getCat();
    const line = x => `- ${x.qty} x ${x.c.name}, ${x.c.set.name} ${numberText(x.c)}, ${variantLabel(x.variant)}, rarity ${x.c.rarity || 'not listed'}, ungraded ${x.usd == null ? 'no price' : usd(x.usd) + ' each'}, PSA 10 ${x.psa == null ? 'no confirmed sales' : usd(x.psa)}, ${isLegal(cat, x.c, 'standard') ? 'Standard legal' : isLegal(cat, x.c, 'expanded') ? 'Expanded legal only' : 'not listed as tournament legal'}`;
    const facts = ['You give', ...give.map(line), 'You get', ...get.map(line), `Ungraded totals: give ${usd(r.give)}, get ${usd(r.get)}, difference ${usd(Math.abs(r.diff))} ${r.diff < 0 ? 'against' : r.diff > 0 ? 'in favour of' : 'for'} the collector${r.even ? ' (within 10%, about even)' : ''}`,
      `Rarity: give ${rar(give)}; get ${rar(get)}`, 'Set completion', ...(r.sets.length ? r.sets.map(x => `- ${x.set.name}: ${x.before} to ${x.after} of ${x.of}`) : ['- no change']),
      ...(r.lost.length ? [`Last copy given away: ${r.lost.map(c => c.name).join(', ')}`] : []), 'Saved decks and evolution lines', ...(r.deckNotes.length ? r.deckNotes.map(n => `- ${n.text}`) : ['- no effect'])].join('\n');
    const go = async () => {
      rating = true; rateProblem = null; show();
      try { const a = await track('trade', 'Claude is rating your trade', 'Your trade rating', on => rateTrade(facts, on)); if (JSON.stringify(store.getTrade().give) === JSON.stringify(t.give) && JSON.stringify(store.getTrade().get) === JSON.stringify(t.get)) store.saveRating(a); else rateProblem = 'The trade changed while Claude was rating it. Rate it again.'; } catch (e) { rateProblem = e.message; }
      rating = false; show('trade');
    };
    const a = t.rating, on = s.key && s.rate;
    return h('section', { class: 'note' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', role: 'switch', checked: !!on, disabled: !s.key, onchange: e => { saveSettings({ ...settings(), rate: e.target.checked }); rateProblem = null; show(); } }), 'Trade feedback from Claude'),
      !s.key ? h('p', { class: 'soft' }, 'Add your Claude key under More to use this.') : !on ? h('p', { class: 'soft' }, 'Turn this on to have Claude rate the trade.') : [
        a && [h('h2', { class: `rate ${a.rating}` }, RATINGS[a.rating]), h('p', null, a.verdict),
          a.good.length > 0 && [h('h3', null, 'Good points'), h('ul', null, a.good.map(x => h('li', null, x)))], a.bad.length > 0 && [h('h3', null, 'Concerns'), h('ul', null, a.bad.map(x => h('li', null, x)))],
          a.facts !== facts && h('p', { class: 'bad' }, 'Prices or your cards have changed since this rating.'), h('p', { class: 'soft' }, `${day(a.at)}, cost about ${usd(a.cost)}. This is Claude’s opinion, based on the prices and facts shown above.`)],
        rateProblem && h('p', { class: 'bad', role: 'alert' }, rateProblem),
        rating ? [h('p', null, 'Claude is weighing the trade…'), ticker(h, 'trade')] : r.unpriced.length ? h('p', null, 'Claude can rate this once every card has a price.')
          : [!a && h('p', { class: 'soft' }, 'Sends the facts above to Claude. Charged to your Console account.'), h('button', { onclick: go }, a ? 'Rate again' : 'Rate this trade')]]);
  }

  // ---------- decks ----------
  let open = null, working = null, problem = null, texts = null, mineOnly = false, wide = {};
  const loadTexts = () => { if (texts) return; texts = {}; fetch('data/trainers.json').then(r => r.ok ? r.json() : Promise.reject()).then(t => { texts = t; show('decks'); }).catch(() => { texts = null; }); };
  const chasing = (id, deck) => store.listChase().some(x => x.card === id && x.deck === deck);
  const chase = (list, deck) => attempt(() => { const n = store.addChase(list.map(x => ({ ...x, deck }))); show(); toast(n ? `Added ${plural(n, 'card')} to your chase list.` : 'Already on your chase list.'); });

  function chaseScreen() {
    const cat = getCat(), count = counts(), decks = new Map(store.listDecks().map(d => [d.id, d])), saved = new Map(store.listPrices().map(p => [`${p.card} ${p.variant}`, p]));
    const l = store.listChase().map(x => { const c = cat.byId.get(x.card); if (!c) return null; const v = c.variants[0], k = `${c.id} ${v}`, own = copiesFor(cat, c, count);
      if (!busy.has(k) && !tried.has(k)) { busy.add(k); store.getPrice(c.id, v).catch(() => {}).then(() => { busy.delete(k); tried.add(k); if (!busy.size && !sheet.open) show('decks'); }); }
      return { ...x, c, v, k, own, usd: saved.get(k)?.raw_usd ?? null, short: Math.max(0, x.qty - own) }; }).filter(Boolean);
    const need = l.filter(x => x.short), total = need.reduce((s, x) => s + (x.usd || 0) * x.short, 0), blank = need.filter(x => x.usd == null).length;
    return [h('header', { class: 'top' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', null, 'Chase list'), l.length > 0 && h('span', { class: 'soft' }, `${plural(need.reduce((s, x) => s + x.short, 0), 'card')} to find, about ${usd(total)}${blank ? `, ${blank} without a price` : ''}`)), h('button', { onclick: () => { open = null; show(); } }, 'All decks'))),
      h('div', { class: 'body' }, !l.length ? h('p', { class: 'empty' }, 'Nothing here yet. Open a deck and add cards from its suggestions.') : [h('p', { class: 'soft' }, 'Ungraded prices for the printing shown. For Trainers and Energy, any printing works in a deck.'),
        h('ul', { class: 'lines chase' }, l.map(x => h('li', null, picture(x.c, x.v), h('div', null, h('b', null, x.c.name), h('div', { class: 'soft' }, `${x.c.set.name} · ${numberText(x.c)}${x.c.rarity ? ' · ' : ''}`, raritySymbol(x.c), x.c.rarity),
          h('div', null, x.short ? `Need ${x.short} · ${x.usd != null ? `${usd(x.usd)} each` : busy.has(x.k) ? 'checking price…' : 'no price'}` : 'You have it now'), h('div', { class: 'soft' }, `For ${decks.get(x.deck)?.name || 'a deleted deck'}${x.why ? `. ${x.why}` : ''}`),
          h('div', { class: 'row' }, x.short > 0 && h('button', { onclick: () => openCard(x.c) }, 'I got it'), h('button', { onclick: () => attempt(() => { store.dropChase(x.card, x.deck); show(); toast(`Removed ${x.c.name}.`, 'Undo', () => attempt(() => { store.addChase([x]); show(); })); }) }, 'Remove'))))))])];
  }
  function decksScreen() {
    if (open === 'chase') return chaseScreen();
    const cat = getCat(), deck = store.listDecks().find(d => d.id === open), count = counts();
    loadTexts();
    if (!deck) {
      const l = store.listDecks();
      return [h('header', { class: 'top' }, h('h1', null, 'Decks')), h('div', { class: 'body' }, h('button', { class: 'wide', onclick: () => { open = 'chase'; show(); scrollTo(0, 0); } }, `Chase list (${store.listChase().length})`),
        l.length ? h('ul', { class: 'list sets' }, l.map(d => { const r = checkDeck(cat, d); return h('li', null, h('button', { onclick: () => { open = d.id; problem = null; show(); scrollTo(0, 0); } }, h('span', null, h('b', null, d.name), h('span', { class: r.rules.length ? 'soft bad' : 'soft' }, `${FORMATS[d.format]} · ${r.rules.length ? plural(r.rules.length, 'thing') + ' to fix' : 'ready to play'}`)), h('span', { class: 'num' }, `${r.total}/60`))); }))
          : h('p', { class: 'empty' }, 'Build a deck to see what you own, what is missing and whether it follows the rules.'),
        h('form', { class: 'entry', onsubmit: e => { e.preventDefault(); const f = e.target; attempt(() => { open = store.newDeck(f.deckname.value, f.format.value); show(); }); } }, h('strong', null, 'New deck'),
          h('input', { name: 'deckname', required: true, maxlength: 40, placeholder: 'Deck name', 'aria-label': 'Deck name', autocomplete: 'off' }), h('select', { name: 'format', 'aria-label': 'Format' }, Object.entries(FORMATS).map(([v, t]) => h('option', { value: v }, t))), h('button', { class: 'go' }, 'Create deck')))];
    }
    const r = checkDeck(cat, deck), set = (c, q) => attempt(() => { store.setDeckCard(deck.id, c.id, q); show(); });
    const plan = cleanPlan(deck.plan);
    const kinds = [['Pokemon', 'Pokémon'], ['Trainer', 'Trainers'], ['Energy', 'Special Energy'], ['', 'Other']];
    const missing = r.list.map(x => ({ ...x, short: x.qty - copiesFor(cat, x.c, count) })).filter(x => x.short > 0), n = missing.reduce((s, x) => s + x.short, 0);
    return [h('header', { class: 'top' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', null, deck.name), h('span', { class: 'soft' }, `${r.total} of 60 cards${n ? `, ${n} you still need` : ''}`)), h('button', { onclick: () => { open = null; show(); } }, 'All decks'))),
      h('div', { class: 'body' }, h('div', { class: 'row' }, h('select', { class: 'grow', 'aria-label': 'Format', onchange: e => attempt(() => { store.setDeckFormat(deck.id, e.target.value); show(); }) }, Object.entries(FORMATS).map(([v, t]) => h('option', { value: v, selected: v === deck.format }, t))),
          h('button', { class: 'go', onclick: () => pick('Add to deck', { variants: false, legal: c => isLegal(cat, c, deck.format) }, c => store.setDeckCard(deck.id, c.id, (deck.cards[c.id] || 0) + 1)) }, 'Add card')),
        h('div', { class: 'note' }, r.rules.length ? r.rules.map(x => h('p', { class: 'bad' }, x)) : h('p', null, `This deck follows the ${FORMATS[deck.format]} deck-building rules checked here.`), r.tips.map(x => h('p', null, x)),
          deck.format !== 'casual' && h('p', { class: 'soft' }, `Legality is from TCGdex as of ${cat.built}. Check the official list before a tournament.`)),
        focusPanel(cat, deck, plan, r), energyPanel(cat, deck, plan, r, count),
        kinds.map(([k, title]) => { const l = r.list.filter(x => !isBasicEnergy(x.c) && (k ? x.c.kind === k : !kinds.some(y => y[0] && y[0] === x.c.kind))).sort((a, b) => a.c.name.localeCompare(b.c.name)); return l.length > 0 && [h('h3', null, `${title} (${l.reduce((s, x) => s + x.qty, 0)})`),
          h('ul', { class: 'lines' }, l.map(x => { const own = copiesFor(cat, x.c, count); return h('li', null, picture(x.c), h('div', null, h('b', null, x.c.name), h('div', { class: 'soft' }, `${x.c.set.name} · ${numberText(x.c)}`), h('div', { class: own < x.qty ? 'bad' : 'soft' }, own < x.qty ? `You have ${own} of ${x.qty}` : 'You have enough')), step(x.qty, () => set(x.c, x.qty - 1), () => set(x.c, x.qty + 1), x.c.name)); }))]; }),
        missing.length > 0 && h('button', { class: 'wide', onclick: () => chase(missing.map(x => ({ card: x.c.id, qty: x.qty, why: 'Already in the deck list' })), deck.id) }, `Add the ${plural(n, 'card')} I still need to my chase list`),
        trainerPanel(cat, deck, plan, count), advicePanel(cat, deck, r, count, plan), advicePanel(cat, deck, r, count, plan, true),
        h('button', { class: 'wide', onclick: () => attempt(() => { const old = deck; store.deleteDeck(deck.id); open = null; show(); toast(`Deleted ${old.name}.`, 'Undo', () => attempt(() => { store.restoreDeck(old); show(); })); }) }, 'Delete this deck'))];
  }
  const focusText = p => [p.types.length && `${p.types.join(' and ')} types`, p.speed !== 'any' && SPEEDS[p.speed], p.damage > 0 && `attacks of ${DAMAGE[p.damage]} damage`, p.target !== 'any' && `damage to ${TARGETS[p.target]}`].filter(Boolean).join('; ');
  function focusPanel(cat, deck, plan, r) {
    const save = p => attempt(() => { store.setDeckPlan(deck.id, { ...plan, ...p }); show(); });
    const choice = (name, key, map) => h('label', { class: 'field' }, name, h('select', { onchange: e => save({ [key]: e.target.value }) }, Object.entries(map).map(([v, t]) => h('option', { value: v, selected: v === String(plan[key]) }, t))));
    const mons = r.list.filter(x => x.c.kind === 'Pokemon'), below = new Set(mons.map(x => x.c.from)), main = mons.filter(x => !below.has(x.c.name) && attacksOf(x.c).length), off = main.filter(x => !fitsPlan(x.c, plan));
    return h('section', { class: 'note' }, h('h2', null, 'Deck focus'), h('p', { class: 'soft' }, 'Choose any of these, or none.'), h('strong', null, 'Primary types'),
      h('div', { class: 'chips' }, Object.keys(TYPES).map(t => h('button', { 'aria-pressed': String(plan.types.includes(t)), onclick: () => save({ types: plan.types.includes(t) ? plan.types.filter(x => x !== t) : [...plan.types, t] }) }, t))),
      choice('Attack speed', 'speed', SPEEDS), choice('Damage level', 'damage', DAMAGE), choice('Damage target', 'target', TARGETS),
      hasPlan(plan) && [main.length > 0 && h('p', { class: off.length ? null : 'soft' }, off.length ? `${main.length - off.length} of your ${main.length} main attackers fit. These do not: ${[...new Set(off.map(x => x.c.name))].join(', ')}.` : 'Every main attacker in this deck fits.'),
        h('button', { onclick: () => pick('Pokémon that fit', { variants: false, plan, legal: c => isLegal(cat, c, deck.format) }, c => store.setDeckCard(deck.id, c.id, (deck.cards[c.id] || 0) + 1)) }, 'Find Pokémon that fit')]);
  }
  function energyPanel(cat, deck, plan, r, count) {
    const now = energyNow(cat, deck), rec = recommendEnergy(cat, deck, plan), usable = energyTypes(cat, deck.format), total = Object.values(now).reduce((a, b) => a + b, 0), room = 60 - r.total;
    const rows = Object.keys(TYPES).filter(t => TYPES[t] && (now[t] || rec?.by[t] || (plan.types.includes(t) && usable.includes(t)))), rest = usable.filter(t => !rows.includes(t));
    const apply = want => attempt(() => { store.setDeckCards(deck.id, setEnergy(cat, deck, want, count)); show(); });
    const same = rec && !rec.anyType && rows.every(t => (now[t] || 0) === (rec.by[t] || 0)), own = t => { const c = cat.energy[t]?.[0]; return c ? copiesFor(cat, c, count) : 0; };
    return h('section', { class: 'note' }, h('h2', null, `Basic Energy: ${total}`),
      !rec ? h('p', null, 'Add a Pokémon with an attack to get a recommendation.')
        : [h('p', null, h('b', null, `Recommended: ${rec.total}`), rec.anyType ? ' of any type' : ` (${Object.entries(rec.by).map(([t, n]) => `${n} ${t}`).join(', ')})`),
          rec.total < rec.full && h('p', { class: 'bad' }, `This deck needs about ${rec.full}, but your other cards leave room for ${rec.total}.`),
          h('p', { class: 'soft' }, `Your main attacks cost ${Math.round(rec.avg * 10) / 10} Energy on average${rec.special ? `, and ${plural(rec.special, 'Special Energy card')} ${rec.special === 1 ? 'is' : 'are'} counted toward the total` : ''}. This is a starting point. Decks that search for or add extra Energy can use less.`)],
      h('ul', { class: 'lines energy' }, rows.map(t => { const n = now[t] || 0; return h('li', null, h('div', null, h('b', null, t), h('div', { class: 'soft' }, `${rec && !rec.anyType ? `Recommended ${rec.by[t] || 0} · ` : ''}You have ${own(t)}`)),
        step(n, () => n && apply({ [t]: n - 1 }), () => room > 0 ? apply({ [t]: n + 1 }) : toast('This deck is full at 60 cards. Take something out first.'), `${t} Energy`)); })),
      rest.length > 0 && h('select', { 'aria-label': 'Add another Energy type', onchange: e => room > 0 ? apply({ [e.target.value]: 1 }) : (toast('This deck is full at 60 cards. Take something out first.'), show()) }, h('option', { value: '' }, 'Add another type…'), rest.map(t => h('option', { value: t }, t))),
      rec && !rec.anyType && !same && h('button', { onclick: () => apply({ ...Object.fromEntries(Object.keys(now).map(t => [t, 0])), ...rec.by }) }, 'Use the recommended amounts'),
      h('p', { class: 'soft' }, room > 0 ? `Room for ${plural(room, 'more card')}.` : room === 0 ? 'The deck is full at 60 cards.' : `${plural(-room, 'card')} over the limit.`));
  }
  function trainerPanel(cat, deck, plan, count) {
    if (!r60(deck) && !plan.types.length) return h('section', { class: 'note' }, h('h2', null, 'Trainers that suit this deck'), h('p', null, 'Add a Pokémon or choose a type to see suggestions.'));
    const full = 60 - r60(deck) <= 0, all = suggestTrainers(cat, texts || {}, deck, deckFacts(cat, deck, plan, recommendEnergy(cat, deck, plan)), count).filter(x => x.inDeck < 4 && (!mineOnly || x.own));
    const group = (title, kind) => { const l = all.filter(x => x.kind === kind), n = wide[kind] ? 20 : 4; return l.length > 0 && [h('h3', null, title), h('ul', { class: 'lines' }, l.slice(0, n).map(x => h('li', null, picture(x.c), h('div', null, h('b', null, x.c.name), h('div', null, x.why), h('details', null, h('summary', null, 'What it does'), h('p', { class: 'soft' }, x.text)),
        h('div', { class: x.own ? 'own' : 'soft' }, `${x.own ? `You have ${x.own}` : 'Not in your binder'}${x.inDeck ? ` · ${x.inDeck} in deck` : ''}`)),
      h('div', { class: 'acts' }, h('button', { disabled: full, 'aria-label': `Add ${x.c.name} to deck`, onclick: () => attempt(() => { const id = Object.keys(deck.cards).find(i => cat.byId.get(i)?.name === x.c.name) || x.c.id; store.setDeckCard(deck.id, id, (deck.cards[id] || 0) + 1); show(); }) }, 'Add'),
        x.own <= x.inDeck && h('button', { disabled: chasing(x.c.id, deck.id), 'aria-label': `Chase ${x.c.name}`, onclick: () => chase([{ card: x.c.id, qty: x.own + 1, why: x.why }], deck.id) }, chasing(x.c.id, deck.id) ? 'Chasing' : 'Chase'))))),
      l.length > 4 && h('button', { onclick: () => { wide[kind] = !wide[kind]; show(); } }, wide[kind] ? 'Show fewer' : `Show more ${title}`)]; };
    return h('section', { class: 'note' }, h('h2', null, 'Trainers that suit this deck'), h('p', { class: 'soft' }, 'Matched from the text printed on each card. This shows what a card can do here, not how strong it is in tournaments.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: mineOnly, onchange: e => { mineOnly = e.target.checked; show(); } }), 'Only cards in my binder'),
      full && h('p', null, 'The deck is full at 60 cards. Take something out to add one of these.'),
      !texts || !Object.keys(texts).length ? h('p', { role: 'status' }, 'Loading Trainer cards…') : all.length ? [group('Items', 'Item'), group('Supporters', 'Supporter'), group('Stadiums', 'Stadium'), group('Pokémon Tools', 'Tool')] : h('p', null, mineOnly ? 'None of the Trainers in your binder match this deck.' : 'No Trainers match this deck.'));
  }
  const r60 = deck => Object.values(deck.cards).reduce((a, b) => a + b, 0);
  /** Swap ideas from Claude: from spare cards, or with `hunt`, from cards not owned yet. */
  function advicePanel(cat, deck, r, count, plan, hunt = false) {
    const key2 = hunt ? 'chase' : 'advice', me = deck.id + key2;
    const spare = [...count.keys()].map(id => cat.byId.get(id)).filter(c => c && c.kind && isLegal(cat, c, deck.format) && copiesFor(cat, c, count) > r.list.reduce((s, x) => s + (x.c.id === c.id || (c.kind !== 'Pokemon' && x.c.name === c.name) ? x.qty : 0), 0));
    const types = new Set(r.list.filter(x => x.c.kind === 'Pokemon').flatMap(x => x.c.types)), names = new Set(r.list.flatMap(x => [x.c.name, x.c.from]));
    const score = c => (names.has(c.name) || names.has(c.from) ? 4 : 0) + (c.kind === 'Trainer' ? 2 : 0) + (c.types.some(t => types.has(t)) ? 1 : 0) + (hasPlan(plan) && fitsPlan(c, plan) ? 3 : 0);
    const facts = hunt && deckFacts(cat, deck, plan, recommendEnergy(cat, deck, plan));
    const pool = !hunt ? spare.sort((a, b) => score(b) - score(a)).slice(0, 60) : [...wantedPokemon(cat, deck, facts, plan, count, fitsPlan), ...suggestTrainers(cat, texts || {}, deck, facts, count).filter(x => !x.own && !x.inDeck).slice(0, 35).map(x => x.c)], { key } = settings(), a = deck[key2];
    const ask = async () => { working = me; problem = null; show(); try { const got = await track(me, `Claude is studying ${deck.name}`, `Advice for ${deck.name}`, on => deckAdvice(deck, r.list, pool, FORMATS[deck.format], focusText(plan), hunt, on)), ok = got.swaps.filter(s => swapIsSound(cat, deck, s.out, s.in)); store.saveAdvice(deck.id, { ...got, swaps: ok, dropped: got.dropped + got.swaps.length - ok.length }, key2); } catch (e) { problem = { me, text: e.message }; } working = null; show('decks'); };
    return h('div', { class: 'note' }, h('h2', null, hunt ? 'Make this deck better' : 'Deck advice from Claude'),
      a && [h('p', null, a.summary), a.swaps.map(s => { const o = cat.byId.get(s.out), i = cat.byId.get(s.in); return (o || !s.out) && i && h('div', { class: 'swap' }, h('p', null, h('b', null, `${o ? `Swap 1 ${o.name} (${numberText(o)}) for` : 'Add'} 1 ${i.name} (${hunt ? `${i.set.name} ` : ''}${numberText(i)})`)), h('p', null, s.why), h('p', { class: 'soft' }, `The card says: “${s.quote}”`),
          hunt ? h('button', { disabled: chasing(i.id, deck.id), onclick: () => chase([{ card: i.id, qty: copiesFor(cat, i, count) + 1, why: s.why }], deck.id) }, chasing(i.id, deck.id) ? 'On your chase list' : 'Add to chase list')
          : swapIsSound(cat, deck, s.out, s.in) ? h('button', { onclick: () => attempt(() => { store.swapCard(deck.id, s); show(); }) }, 'Make this swap') : null); }),
        !a.swaps.length && h('p', null, `No suggestion from ${hunt ? 'the cards checked' : 'your own cards'} could be backed up by what the cards say.`), a.dropped > 0 && h('p', { class: 'soft' }, `${plural(a.dropped, 'suggestion')} left out because the app could not confirm the card text, or the swap would break the deck.`),
        a.sources.length > 0 && h('p', null, 'Pages read: ', a.sources.map((u, i) => [i ? ', ' : '', link(u, new URL(u).hostname.replace('www.', ''))])), h('p', { class: 'soft' }, `${day(a.at)}, cost about ${usd(a.cost)}. This is Claude’s opinion of how the cards work together, not a tested result.`)],
      problem?.me === me && h('p', { class: 'bad', role: 'alert' }, problem.text),
      working === me ? [h('p', null, 'Claude is reading the cards. This can take a few minutes, so keep the app open.'), ticker(h, me)]
        : !key ? h('p', { class: 'soft' }, hunt ? 'Add your Claude key under More to have Claude pick cards worth chasing. The suggestions above work without it.' : 'Add your Claude key under More to get swap ideas from cards you own.') : !r.list.length ? h('p', { class: 'soft' }, 'Add some cards to the deck first.')
        : !pool.length ? h('p', { class: 'soft' }, hunt ? 'No cards to compare yet.' : `You have no spare cards that are legal in ${FORMATS[deck.format]}, so there is nothing to swap in.`)
        : [!a && h('p', { class: 'soft' }, `Claude compares this deck with ${hunt ? `${plural(pool.length, 'card')} you do not own that suit it` : `${plural(pool.length, 'spare card')} you own`}, using the text printed on them. This sends the deck and those cards to Claude. It is charged to your Console account and costs more than a price look-up.`), h('button', { disabled: !!working, onclick: ask }, a ? 'Ask again' : hunt ? 'Find cards to chase' : 'Suggest swaps')]);
  }
  return { tradeScreen, decksScreen, pick, home: () => { open = null; } };
}
