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
  loveball: 'Love Ball pattern', friendball: 'Friend Ball pattern', quickball: 'Quick Ball pattern', duskball: 'Dusk Ball pattern', 'team-rocket': 'Team Rocket pattern', energy: 'Energy pattern',
  '1st-edition': '1st Edition', '1999-2000-copyright': '1999–2000 copyright',
};
const nice = s => NAMES[s] || s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());

export function variantLabel(key) {
  const [type, subtype, foil, stamps, size] = key.split('|');
  return [nice(type), foil && nice(foil), subtype && nice(subtype),
    ...(stamps ? stamps.split('+').map(s => s === '1st-edition' ? nice(s) : nice(s) + ' stamp') : []),
    size && nice(size)].filter(Boolean).join(', ');
}

// How to recognise a variant in the hand. Patterns that could not be confirmed are named, not described.
const FOIL = {
  pokeball: 'The shiny part has a pattern of Poké Balls.', masterball: 'The shiny part has a pattern of Master Balls, the ones with an M.',
  friendball: 'The shiny part has a pattern of Friend Balls.', loveball: 'The shiny part has a pattern of Love Balls.', quickball: 'The shiny part has a pattern of Quick Balls.', duskball: 'The shiny part has a pattern of Dusk Balls.',
  'team-rocket': 'The shiny part has a pattern of Team Rocket R’s.', energy: 'The shiny part has a pattern of Energy symbols.',
  cosmos: 'The foil has dots and circles of different sizes.', 'cracked-ice': 'The foil looks like cracked or shattered glass.', tinsel: 'The foil has stripes running across it.', starlight: 'The foil has starbursts of different sizes.',
};
const PRINT = {
  shadowless: 'No shadow along the edge of the picture frame. The small copyright line includes “99” before Nintendo.',
  '1999-2000-copyright': 'The copyright line at the bottom says “1999-2000 Wizards”.', '1999-copyright': 'The copyright line at the bottom says “1999 Wizards”.',
  'missing-expansion-symbol': 'The set symbol is missing beside the picture.', 'no-e-reader': 'Printed without the e-Reader dot strip along the edge.',
  'blue-border': 'The card has a blue border.', 'gold-border': 'The card has a gold border.', 'peelable-ditto': 'The front peels off to show Ditto.',
};
const STAMP = { '1st-edition': 'Has a small “Edition 1” stamp, usually just below the left of the picture.', 'set-logo': 'Has the set’s logo stamped on it.', staff: 'Has “Staff” printed on it.', 'pre-release': 'Has a prerelease stamp.', snowflake: 'Has a snowflake stamp.', winner: 'Has “Winner” printed on it.' };
/** One or two plain sentences. `others` are the card's variants, so only differences that matter are mentioned. */
export function explain(key, others = []) {
  const [type, subtype, foil, stamps, size] = key.split('|'), rest = others.filter(v => v !== key).map(v => v.split('|')), out = [];
  // Shine is only worth describing when it helps tell this card's versions apart.
  if (!rest.length || rest.some(v => v[0] !== type)) out.push({ normal: 'No foil on the card.', reverse: 'The card is shiny around the picture, but the picture is not.', holo: `The picture is shiny.${rest.length ? '' : ' On full-art cards, shine can cover the whole card.'}`, lenticular: 'The picture changes as you tilt the card.', metal: 'The card is made of metal.' }[type] || `${nice(type)} card.`);
  if (foil) out.push(FOIL[foil] || `Has the “${nice(foil)}” foil pattern.`);
  else if (type === 'reverse' && rest.some(v => v[0] === 'reverse' && v[2])) out.push('The shine is plain, without the special pattern.');
  if (subtype === 'unlimited') out.push('Has a shadow along the right edge of the picture frame and no “Edition 1” stamp. The copyright line says “1999 Wizards”.');
  else if (subtype) out.push(PRINT[subtype] || `${/error|missing/.test(subtype) ? 'A misprint' : 'A special printing'}: ${nice(subtype).toLowerCase()}.`);
  const list = stamps ? stamps.split('+') : [];
  for (const s of list) out.push(STAMP[s] || `Marked “${nice(s)}”.`);
  if (!list.length && subtype !== 'unlimited' && rest.some(v => /1st-edition/.test(v[3] || ''))) out.push('No “Edition 1” stamp.');
  else if (!list.length && rest.some(v => v[0] === type && (v[1] || '') === (subtype || '') && (v[2] || '') === (foil || '') && v[3] && !/1st-edition/.test(v[3]))) out.push('No extra stamp.');
  if (size === 'jumbo') out.push('An oversized card, much bigger than a normal one.'); else if (size) out.push(`Size: ${nice(size)}.`);
  return out.join(' ') || 'The ordinary version, without the extra marks listed for the others.';
}
