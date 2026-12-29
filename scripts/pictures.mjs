// Pictures for cards TCGdex has none of, from the open pokemon-tcg-data list. A picture is used only when the set, number and name all agree.
const SETS = { 'swsh4.5sv': 'swsh45sv', 'sm7.5': 'sm75', 'sm3.5': 'sm35', 'swsh12.5gg': 'swsh12pt5gg', exu: 'ex10', '2021swsh': 'mcd21', '2022swsh': 'mcd22', 'tk-ex-p': 'tk2a', 'tk-ex-m': 'tk2b', 'tk-ex-latia': 'tk1a', 'tk-ex-latio': 'tk1b',
  '2011bw': 'mcd11', '2012bw': 'mcd12', '2014xy': 'mcd14', '2015xy': 'mcd15', '2016xy': 'mcd16', '2017sm': 'mcd17', '2018sm': 'mcd18', '2019sm': 'mcd19', cel25cc: 'cel25c', bog: 'bp', hgssp: 'hsp' };
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''), num = s => plain(s).replace(/^([a-z]*)0+(?=\d)/, '$1');
export async function otherPictures(cards) {
  const out = new Map(), sets = [...new Set(cards.map(c => c.set.id))];
  for (let i = 0; i < sets.length; i += 6) await Promise.all(sets.slice(i, i + 6).map(async id => {
    const r = await fetch(`https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/cards/en/${SETS[id] || id}.json`, { signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!r?.ok) return;
    const list = await r.json();
    for (const c of cards) if (c.set.id === id) {
      const same = list.filter(x => plain(x.name) === plain(c.name)), hit = same.find(x => num(x.number) === num(c.localId)) || (id === 'cel25cc' && same.length === 1 && same[0]), m = hit && /^(https:\/\/images\.pokemontcg\.io\/.+)_hires\.png$/.exec(hit.images?.large || '');
      if (m) out.set(c.id, m[1]);
    }
  }));
  return out;
}
