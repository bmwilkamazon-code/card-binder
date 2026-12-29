// Builds our own card database from TCGdex (open data, MIT licence).
//   data/cards-full.json      everything, for later features such as deck advice
//   docs/data/catalog.json  the compact copy the phone searches
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { variantKey, variantsOf } from '../docs/variants.js';
import { attackText } from './attacks.mjs';
import { products } from './products.mjs';
import { otherPictures } from './pictures.mjs';

const API = 'https://api.tcgdex.net/v2', PAGE = 250;
const FIELDS = `id localId name image category hp types stage evolveFrom regulationMark
  legal{standard expanded} set{id} variants{normal reverse holo firstEdition wPromo}
  variants_detailed{type subtype size foil stamp} attacks{cost name effect damage} effect trainerType`;

async function get(url, init) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`${r.status} from ${url}`);
      return await r.json();
    } catch (e) { if (i === 4) throw e; await new Promise(r => setTimeout(r, 1500 * i)); }
  }
}
const gql = (page, fields) => get(`${API}/graphql`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `{cards(filters:{name:""},pagination:{page:${page},itemsPerPage:${PAGE}}){${fields}}}` }) });

const setList = await get(`${API}/en/sets`);
const sets = [];
for (let i = 0; i < setList.length; i += 6)
  sets.push(...await Promise.all(setList.slice(i, i + 6).map(s => get(`${API}/en/sets/${encodeURIComponent(s.id)}`))));
// Sets TCGdex does not have yet, kept by hand in extra-cards.json: [number, name, finish].
const extra = JSON.parse(await readFile(new URL('extra-cards.json', import.meta.url))).filter(x => !sets.some(s => s.id === x.id))
  .map(x => ({ ...x, cardCount: { official: x.official }, cards: x.cards.map(([localId, name, type]) => ({ id: `${x.id}-${localId}`, localId, name, set: { id: x.id }, variants_detailed: [{ type }] })) }));
sets.push(...extra);
const physical = sets.filter(s => s.serie?.id !== 'tcgp').sort((a, b) => (a.releaseDate || '').localeCompare(b.releaseDate || ''));
const setIndex = new Map(physical.map((s, i) => [s.id, i]));

const cards = new Map();
const readPage = async page => {
  // Rarity can be empty upstream, which GraphQL reports as an error beside usable data.
  const { data } = await gql(page, FIELDS + ' rarity');
  const list = data?.cards ?? (await gql(page, FIELDS)).data?.cards;
  if (!list) throw new Error(`Page ${page} could not be read`);
  return list;
};
for (let page = 1, more = true; more; page += 4) { // four pages at a time
  const lists = await Promise.all([0, 1, 2, 3].map(i => readPage(page + i)));
  for (const list of lists) for (const c of list) if (c && setIndex.has(c.set.id)) cards.set(c.id, c);
  more = lists.every(l => l.length === PAGE);
}
for (const x of extra) for (const c of x.cards) cards.set(c.id, c);
const expected = physical.reduce((n, s) => n + s.cards.length, 0);
console.log(`\nExpected ${expected}, got ${cards.size}`);
if (cards.size < expected * 0.99) throw new Error('Too many cards missing; keeping the old catalogue.');

const table = () => { const m = new Map(); return { list: m, at: v => (m.has(v) || m.set(v, m.size), m.get(v)) }; };
const rarities = table(), variants = table(), play = table(), attacks = table();
const product = await products([...cards.values()]), other = await otherPictures([...cards.values()].filter(c => !c.image));
const rows = [...cards.values()].map(c => {
  const s = physical[setIndex.get(c.set.id)];
  const usual = `https://assets.tcgdex.net/en/${s.serie.id}/${s.id}/${c.localId}`;
  // The same gold card is sometimes listed twice, as "holo" and as "holo, gold".
  let mine = variantsOf(c).map(variantKey); if (mine.includes('holo')) mine = mine.filter(v => v !== 'holo||gold');
  // A product number is kept where that version looks different, or where there is no other picture.
  const ids = { ...product[c.id] }, first = v => /1st-edition/.test(v);
  // One picture shared by two versions can only be right for one. Base Set's shared picture has the 1st Edition stamp; elsewhere it is the plain card.
  for (const v of mine) if (ids[v] && mine.some(o => o !== v && ids[o] === ids[v] && (c.set.id === 'base1' ? first(o) && !first(v) : v.length > o.length))) ids[v] = 0;
  const pics = mine.map(v => (v.includes('|') || !c.image || mine.some(x => /1st-edition/.test(x))) && ids[v] || 0);
  const row = [c.id, c.localId, c.name, setIndex.get(c.set.id), rarities.at(c.rarity && c.rarity !== 'None' ? c.rarity : ''),
    !c.image ? other.get(c.id) || 0 : c.image === usual ? 1 : c.image, mine.map(v => variants.at(v)),
    // Gameplay facts, shared by many cards: kind|stage|evolves from|types|legal formats
    play.at([c.category || '', c.stage || '', c.evolveFrom || '', (c.types || []).join('+'), (c.legal?.standard ? 'S' : '') + (c.legal?.expanded ? 'E' : '')].join('|')),
    attacks.at(c.category === 'Pokemon' ? attackText(c.attacks) : '')];
  if (pics.some(Boolean)) row.push(pics);
  return row;
});
const out = { built: new Date().toISOString().slice(0, 10),
  sets: physical.map(s => [s.id, s.name, s.serie.id, s.serie.name, s.releaseDate || '', s.cardCount?.official ?? 0, [...new Set([s.tcgOnline, s.abbreviation?.official].filter(Boolean).map(x => x.toLowerCase()))].join(' ')]),
  rarities: [...rarities.list.keys()], variants: [...variants.list.keys()], play: [...play.list.keys()], attacks: [...attacks.list.keys()], cards: rows };
await mkdir('data', { recursive: true });
await writeFile('data/cards-full.json', JSON.stringify([...cards.values()]));
await writeFile('docs/data/catalog.json', JSON.stringify(out));
// Trainer texts for deck suggestions, newest printing of each name: { name: [kind, text] }.
const NAMES = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', N: 'Dragon', C: 'Colorless' }, trainers = {};
for (const c of [...cards.values()].sort((a, b) => setIndex.get(a.set.id) - setIndex.get(b.set.id))) if (c.category === 'Trainer' && c.effect && /^(Item|Supporter|Stadium|Tool)$/.test(c.trainerType))
  trainers[c.name] = [c.trainerType, c.effect.replace(/<[^>]+>/g, '').replace(/\{([GRWLPFDMYNC])\}/g, (_, l) => NAMES[l] + ' ').replace(/\s+/g, ' ').trim()];
await writeFile('docs/data/trainers.json', JSON.stringify(trainers));
console.log(`${physical.length} sets, ${rows.length} cards, ${out.variants.length} kinds of variant, ${rows.filter(r => !r[5] && !r[9]).length} without a picture, ${rows.filter(r => r[9]).length} with pictures of their own versions`);
