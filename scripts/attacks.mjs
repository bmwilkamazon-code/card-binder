// Turns printed attacks into short facts for the deck builder: "FP200c" is a Fire + Psychic attack for 200 that hits the Active and the Bench.
const LETTER = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y', Colorless: 'C' };
const OPP = "(?:your opponent's|the opponent's|his or her|their)", SOME = '(?:(?:up to )?(?:\\d+|one|two|three|each|any|all)(?: other)? )?(?:of )?';
const HIT = `(?:does?|put|place|distribute)\\s+(?:up to )?(\\d+)(?: more)? damage(?: times [^.]*?)?\\s*(counters? )?(?:to|on|among)\\s+`;
const bench = new RegExp(`${HIT}${SOME}(?:${OPP} benched (?:basic )?pok|benched pok[^.(]*\\((?:both|yours)|pok\\S+ on (?:each player's|your opponent's|either) bench|each benched pok(?!\\S+ (?:you|of yours)))`, 'i');
const any = new RegExp(`${HIT}(${SOME})${OPP} pok`, 'i');
const chosen = /(?:choose (?:up to )?(?:\d+|any number) of your opponent's benched pok|opponent has any benched pok\S+, choose)/i, onIt = /(?:does?|put) (\d+) damage (counters? )?(?:to|on) (?:it|that|them|those|each)/i;

/** One attack as { cost, damage, hit }. hit: a Active, b Bench only, c both, x any one Pokémon. Null if it does no damage to the opponent. */
export function readAttack(a) {
  const text = String(a.effect || '').replace(/[’‘]/g, "'").replace(/<[^>]+>/g, '');
  const printed = parseInt(a.damage, 10) || 0, amount = m => m ? Number(m[1]) * (m[2] ? 10 : 1) : 0;
  const cost = (a.cost || []).map(t => LETTER[t] || 'C').join('');
  let b = bench.exec(text); if (!b && chosen.test(text)) b = onIt.exec(text);
  const o = !b && any.exec(text), each = o && /each|all/i.test(o[3] || '');
  if (b) return { cost, damage: printed || amount(b), hit: printed ? 'c' : 'b' };
  if (o) return { cost, damage: printed || amount(o), hit: printed || each ? 'c' : 'x' };
  return printed || /^\d*[?×x]/.test(a.damage || '') ? { cost, damage: printed, hit: 'a' } : null;
}
export const attackText = list => (list || []).filter(Boolean).map(readAttack).filter(Boolean).map(a => `${a.cost}${a.damage}${a.hit}`).join(',');
