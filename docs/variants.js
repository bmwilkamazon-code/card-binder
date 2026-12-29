// Shared by the phone app, the server and the catalogue builder.
// A variant key is readable and stable: type|subtype|foil|stamps|size

export const variantKey = v =>
  [v.type, v.subtype || '', v.foil || '', [...(v.stamp || [])].sort().join('+'),
   v.size && v.size !== 'standard' ? v.size : ''].join('|').replace(/\|+$/, '');

/** Variants of a TCGdex card, falling back to its older yes/no flags. */
export function variantsOf(card) {
  let list = card.variants_detailed;
  if (!list?.length) {
    const f = card.variants || {};
    list = [];
    if (f.normal) list.push({ type: 'normal' });
    if (f.holo) list.push({ type: 'holo' });
    if (f.reverse) list.push({ type: 'reverse' });
    if (f.firstEdition) list.push({ type: f.holo && !f.normal ? 'holo' : 'normal', stamp: ['1st-edition'] });
    if (!list.length) list.push({ type: 'normal' });
  }
  const seen = new Set();
  return list.filter(v => !seen.has(variantKey(v)) && seen.add(variantKey(v)));
}

const NAMES = {
  normal: 'Regular', holo: 'Holo', reverse: 'Reverse holo',
  pokeball: 'Poké Ball pattern', masterball: 'Master Ball pattern',
  '1st-edition': '1st Edition', '1999-2000-copyright': '1999–2000 copyright',
};
const nice = s => NAMES[s] || s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());

export function variantLabel(key) {
  const [type, subtype, foil, stamps, size] = key.split('|');
  return [nice(type), foil && nice(foil), subtype && nice(subtype),
    ...(stamps ? stamps.split('+').map(s => s === '1st-edition' ? nice(s) : nice(s) + ' stamp') : []),
    size && nice(size)].filter(Boolean).join(', ');
}
