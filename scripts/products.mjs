// Finds TCGplayer product numbers for cards whose versions look different, or that have no picture.
// Product numbers rarely change, so answers are kept in data/products.json and only new cards are asked about.
import { readFile, writeFile } from 'node:fs/promises';
import { variantKey, variantsOf } from '../docs/variants.js';
import { productFor } from '../docs/pricing.js';
const FILE = new URL('../data/products.json', import.meta.url);
export async function products(cards) {
  const known = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));
  const need = cards.filter(c => { const v = variantsOf(c); return !known[c.id] && (!c.image || (v.length > 1 && v.some(x => variantKey(x).includes('|')))); });
  console.log(`${need.length} cards to look up`); let done = 0, failed = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { for (let c; (c = need.shift());) {
    for (let i = 1; i <= 3; i++) try {
      const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(c.id)}`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok && r.status !== 404) throw 0;
      const d = r.ok ? await r.json() : {}; known[c.id] = Object.fromEntries((d.variants_detailed ? variantsOf(d) : []).map(v => [variantKey(v), productFor(d, variantKey(v))?.id]).filter(x => x[1])); break;
    } catch { if (i === 3) failed++; else await new Promise(r => setTimeout(r, 800 * i)); }
    if (++done % 500 === 0) { console.log(done, 'done'); await writeFile(FILE, JSON.stringify(known)); }
  } }));
  await writeFile(FILE, JSON.stringify(known)); console.log(`${done} looked up, ${failed} failed`); return known;
}
if (process.argv[1]?.endsWith('products.mjs')) await products(JSON.parse(await readFile(new URL('../data/cards-full.json', import.meta.url), 'utf8')));
