// Which Trainer cards make sense for a deck, judged only from the card's printed text and what is in the deck.
import { TYPES, attacksOf, isBasicEnergy, energyType, isLegal } from './play.js';

const TYPE = Object.keys(TYPES).join('|'), own = "[A-Z][\\w.]*(?: [A-Z][\\w.]*)?'s";
/** What the rules need to know about a deck. Before any Pokémon are added, the chosen types stand in for them. */
export function deckFacts(cat, deck, plan, rec) {
  const list = Object.entries(deck.cards).map(([id, qty]) => ({ c: cat.byId.get(id), qty })).filter(x => x.c), mons = list.filter(x => x.c.kind === 'Pokemon').map(x => x.c);
  const energy = new Set(list.filter(x => isBasicEnergy(x.c)).map(x => energyType(x.c))); for (const t of Object.keys(rec?.by || {})) if (rec.by[t]) energy.add(t);
  if (!mons.length) for (const t of plan.types) if (TYPES[t]) energy.add(t);
  return { list, mons, energy, types: new Set(mons.length ? mons.flatMap(c => c.types) : plan.types), names: mons.map(c => c.name), known: mons.length > 0, target: plan.target,
    stage2: mons.some(c => c.stage === 'Stage2'), evolves: mons.some(c => c.from), basic: !mons.length || mons.some(c => c.stage === 'Basic'), ex: mons.some(c => / ex$/i.test(c.name)), mega: mons.some(c => /^(M|Mega) .+ ex$/i.test(c.name)), plain: !mons.length || mons.some(c => !/ (ex|gx|v|vmax|vstar|v-union)$/i.test(c.name)) };
}
const monWords = cat => (cat.monWords ||= new Set(cat.cards.filter(c => c.kind === 'Pokemon').flatMap(c => c.name.replace(/^.*['’]s /, '').split(/[ -]/)).filter(w => /^[A-Z][a-zé]{3,}/.test(w) && !/^(Mega|Dark|Light|Team|Basic|Ball|Mask|Form|Star|Fossil|Energy|Trainer|Item|Stadium|Rapid|Single|Strike|Radiant|Shining|Special|Prime|Black|White|Ultra|Legend|Forme|Style|Rocket|Active|Bench|Pokémon|Choose|Once|Draw|Heal|Search|Switch|Attach|Rain|Sun|Snow|Heat|Wash|Frost|Mow|Origin|Alolan|Galarian|Hisuian|Paldean)$/.test(w))));

const ROLES = [ // first match wins; the number is how useful the job is to any deck
  [/opponent's benched (basic )?pok\S+ (to|into) the active|gust/i, 4, 'Brings a Benched target into the Active Spot'],
  [/search your deck for (?:(?!energy|attach)[^.])*(pok[eé]mon(?! tool)|evol)|(look at|reveal) the (top|bottom) \d+ cards of your deck[^.]*\.[^.]*pok[eé]mon|search their deck for [^.]*pok[eé]mon/i, 5, 'Finds Pokémon'],
  [/(?<!they )\bdraw (\d+ cards?|cards|a card)|each player [^.]*draws/i, 5, 'Draws cards'],
  [/search your deck for [^.]*energy|attach [^.]*energy[^.]*(from your discard|to \d of your)|energy cards? from (your|their) discard pile/i, 3, 'Finds or recovers Energy'],
  [/switch (your|their) active|retreat cost [^.]*less|no retreat cost/i, 3, 'Helps your Active Pokémon move'],
  [/search your deck for [^.]*(trainer|supporter|item|card)/i, 2, 'Finds other cards'],
  [/\d+ more damage/i, 3, 'Adds damage'],
  [/from your discard pile/i, 2, 'Recovers used cards'],
  [/heal |less damage|gets \+\d+ hp|prevent all damage/i, 1, 'Heals or protects your Pokémon'],
];
/** { score, why } if the Trainer suits the deck, else null. Anything the deck cannot use is left out. */
export function suits(cat, name, text, f) {
  if (!text) return null;
  const t = text.replace(/[’‘]/g, "'"), mine = t.replace(/\([^)]*\)/g, ' ').replace(/opponent's (?:[A-Z]\w+ )?Pok\S+/g, m => m.replace(new RegExp(`(${TYPE}) `), '')), why = []; let score = 0;
  if (/as if it were|attack on this card|gets? -\d|put this card into play only|have no abilities|more damage counters|cost Colorless more|same name as \d+ of your opponent|opponent's mega|poisoned pok|confused pok/i.test(t)) return null;
  if (/\b(Tera|Ancient|Future|Fusion Strike|Single Strike|Rapid Strike|Technical Machine|Prism Star|Ultra Beast|Team (?:Plasma|Flare|Aqua|Magma)|TAG TEAM|Pokémon[ -](?:GX|EX|V|VMAX|VSTAR|LV\.X|SP))\b/.test(mine)) return null; // the database does not mark these, so they cannot be checked
  if (new RegExp(`opponent's (${TYPE}) Pok`).test(t) || /each player discards|each of your opponent's|opponent's (?:hand|deck|prize)/i.test(t) && !/draw|opponent's benched/i.test(t)) return null;
  const non = new RegExp(`non-(${TYPE})`).exec(t); if (non && !(f.known && [...f.types].every(x => x === non[1]))) return null;
  const body = mine.replace(/non-\w+/g, '').replace(/(Retreat Cost|costs?)[^.]*?((?:Colorless ?)+)(less|more)/gi, '$1');
  for (const [, type, what] of body.matchAll(new RegExp(`\\b(${TYPE}) (Pok[eé]mon|Energy)`, 'g'))) {
    if (what === 'Energy' ? f.energy.has(type) : f.types.has(type)) { if (!why.some(w => w.includes(type))) { why.push(`Works with your ${type} ${what === 'Energy' ? 'Energy' : 'Pokémon'}`); score += 6; } }
    else if (what !== 'Energy' || !why.length) return null;
  }
  for (const [, q] of mine.matchAll(/"([^"]+)" in (?:it|its)/g)) { if (!f.list.some(x => x.c.name.includes(q))) return null; why.push(`Works with your ${q} cards`); score += 5; }
  const owners = [...mine.matchAll(new RegExp(`(${own}) (?:Pok|[A-Z])`, 'g'))].map(m => m[1].replace(/^(?:Basic|Active|Benched|Evolution|If|The|Each|Attacks|When|Once) /, '')).filter(o => !/^(Each|Player|Opponent)/i.test(o) && !name.replace(/’/g, "'").startsWith(o + ' ') || new RegExp(`${o} Pok`).test(mine));
  for (const o of new Set(owners)) if (f.names.some(n => n.replace(/’/g, "'").startsWith(o))) { why.push(`Made for ${o} Pokémon`); score += 6; } else return null;
  const words = [...new Set(mine.match(/\b[A-Z][a-zé]{3,}/g) || [])].filter(w => monWords(cat).has(w) && !name.includes(w));
  if (words.length) { const hit = words.find(w => f.names.some(n => n.split(/[ -]/).includes(w))); if (!hit) return null; why.push(`Names your ${hit}`); score += 6; }
  if (/mega evolution pok/i.test(mine)) { if (!f.mega || /isn't a mega/i.test(mine)) return null; why.push('Works with your Mega Evolution Pokémon'); score += 5; }
  else if (/pok[eé]mon ex\b/i.test(mine) && !/opponent's [^.]*pok[eé]mon ex/i.test(mine)) { if (!f.ex) return null; why.push('Works with your Pokémon ex'); score += 4; }
  if (/(?:doesn't|don't) have a rule box/i.test(mine) && !f.plain) return null;
  if (/stage 2/i.test(mine)) { if (!f.stage2) return null; why.push('Helps you reach your Stage 2 Pokémon'); score += 5; }
  else if (/stage 1|(?<!mega )evolution pok|evolves from/i.test(mine)) { if (!f.evolves) return null; why.push('Helps you evolve'); score += 3; }
  const role = ROLES.find(([re]) => re.test(mine));
  if (role) { score += role[1]; why.push(role[2]); } else if (!why.length) return null;
  if (role === ROLES[0] && (f.target === 'active' || f.target === 'both')) score += 2;
  if (role === ROLES[2] && Number(/draw (\d+)/i.exec(mine)?.[1]) >= 5) score += 1;
  if (/is damaged by an attack|is knocked out by/i.test(t)) score -= 3;
  if (/you can use this card only (?:if (?!you discard)|when)|ask your opponent|only during your first turn|flip (?:a|\d) coin|if you go first|last card in your hand/i.test(t)) score -= 2;
  return score > 0 ? { score, why: why.slice(0, 2).join('. ') } : null;
}
const usual = c => { const n = parseInt(c.number, 10); return !c.set.official || (n && n <= c.set.official); }; // an ordinary printing, not a secret rare
/** One ordinary recent printing to stand for all printings of a card. Owned ones come first. */
export const bestPrint = (list, count) => [...list].sort((a, b) => !!count.get(b.id) - !!count.get(a.id) || usual(b) - usual(a) || !!b.img - !!a.img || b.set.i - a.set.i)[0];
/** Trainers that suit the deck, best first: { c, kind, text, why, score, own, inDeck }. */
export function suggestTrainers(cat, texts, deck, facts, count) {
  const by = (cat.trainers ||= cat.cards.filter(c => c.kind === 'Trainer').reduce((m, c) => (m.has(c.name) ? m.get(c.name).push(c) : m.set(c.name, [c]), m), new Map())), out = [], ace = facts.list.some(x => x.c.rarity === 'ACE SPEC Rare');
  for (const [name, list] of by) {
    if (ace && list.some(x => x.rarity === 'ACE SPEC Rare')) continue; // only one is allowed in a deck
    const t = texts[name]; if (!t || !isLegal(cat, list[0], deck.format)) continue;
    const s = suits(cat, name, t[1], facts); if (!s) continue;
    const c = bestPrint(list, count);
    out.push({ c, kind: t[0], text: t[1], ...s, own: list.reduce((n, x) => n + (count.get(x.id) || 0), 0), inDeck: list.reduce((n, x) => n + (deck.cards[x.id] || 0), 0), newest: Math.max(...list.map(x => x.set.i)) });
  }
  return out.sort((a, b) => b.score - a.score || b.newest - a.newest);
}
/** Pokémon worth a look that are not owned: they suit the focus, share the deck's types or extend its evolution lines. */
export function wantedPokemon(cat, deck, facts, plan, count, fits, limit = 25) {
  const have = new Set(facts.names), from = new Set(facts.mons.map(c => c.from).filter(Boolean)), seen = new Map();
  const kind = c => `${c.name}|${c.attackText}`, got = new Set([...count.keys(), ...Object.keys(deck.cards)].filter(id => count.get(id) || deck.cards[id]).map(id => cat.byId.get(id)).filter(Boolean).map(kind)); // another printing of the same card is not new
  for (const c of cat.cards) {
    if (c.kind !== 'Pokemon' || got.has(kind(c)) || !isLegal(cat, c, deck.format)) continue;
    const a = attacksOf(c), best = Math.max(0, ...a.map(x => x.damage / (x.cost.length + 1))), line = have.has(c.from), missing = from.has(c.name) && !have.has(c.name), type = c.types.some(t => facts.types.has(t));
    if (!line && !missing && !type && !facts.types.has('Colorless')) continue;
    const s = (missing ? 12 : 0) + (line ? 5 : 0) + (type ? 2 : 0) + (fits(c, plan) ? 4 : 0) + Math.min(4, best / 25) - (c.from && !line && !missing ? 4 : 0);
    const k = kind(c), old = seen.get(k); if (!old) seen.set(k, { s, l: [c] }); else old.l.push(c);
  }
  return [...seen.values()].sort((a, b) => b.s - a.s).slice(0, limit).map(x => bestPrint(x.l, count));
}
