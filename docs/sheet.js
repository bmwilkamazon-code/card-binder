// Reads an Excel (.xlsx) or CSV file on the device and works out which cards it says someone has.
// Only a clear match counts. Anything else is handed back for the person to decide.
import { norm } from './catalog.js';
import { variantLabel } from './variants.js';

// ---------- files to rows of text ----------
const MAX = 20e6, OPEN_MAX = 150e6;
const unesc = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, x, d, n) => x || d ? String.fromCodePoint(Math.min(0x10ffff, x ? parseInt(x, 16) : +d)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] ?? m);
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s); return m ? unesc(m[1]) : null; };
const texts = xml => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => unesc(m[1])).join('');

async function unzip(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf), files = new Map(), bad = () => { throw new Error('That Excel file could not be read. Try saving it again, or save it as CSV.'); };
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) bad();
  let at = v.getUint32(e + 16, true), total = 0;
  for (let i = v.getUint16(e + 10, true); i--;) {
    if (at + 46 > buf.byteLength || v.getUint32(at, true) !== 0x02014b50) bad();
    const n = v.getUint16(at + 28, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + n));
    files.set(name.replace(/^\//, ''), { how: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), at: v.getUint32(at + 42, true) });
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return async name => {
    const f = files.get(name); if (!f) return '';
    if ((total += f.size) > OPEN_MAX) throw new Error('That file is too big to open on a phone. Try saving only the card sheet.');
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), data = b.subarray(from, from + f.packed);
    if (f.how === 0) return new TextDecoder().decode(data);
    if (f.how !== 8) bad();
    try { return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); } catch { return bad(); }
  };
}
const colOf = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
async function readXlsx(buf) {
  const get = await unzip(buf), book = await get('xl/workbook.xml');
  if (!book) throw new Error('That is not an Excel workbook. Save it as .xlsx or CSV and try again.');
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\/>/g)].map(m => texts(m[1] || ''));
  const styles = [...(/<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(await get('xl/styles.xml'))?.[0] || '').matchAll(/<(?:\w+:)?xf\s([^>]*)>/g)].map(m => +attr(m[1], 'numFmtId'));
  const out = [];
  for (const m of book.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)) {
    const name = attr(m[1], 'name') || 'Sheet', hidden = /hidden/i.test(attr(m[1], 'state') || ''), target = rels.get(attr(m[1], '[\\w]+:id')) || '';
    const xml = hidden ? '' : await get(target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')), rows = [];
    let r = -1;
    for (const row of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      r = attr(row[1], 'r') ? attr(row[1], 'r') - 1 : r + 1; if (r > 50000) break;
      const cells = []; let c = -1;
      for (const x of (row[2] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = attr(x[1], 'r'), t = attr(x[1], 't'); c = ref ? colOf(ref) : c + 1; if (c > 200) break;
        const val = unesc(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(x[2] || '')?.[1] || ''), fmt = styles[attr(x[1], 's') || 0];
        cells[c] = t === 's' ? shared[val] || '' : t === 'inlineStr' ? texts(x[2] || '') : t === 'b' ? (val === '1' ? 'TRUE' : 'FALSE') : t === 'e' ? '' : fmt === 16 || fmt === 17 ? undate(+val, fmt) : val;
      }
      rows[r] = Array.from(cells, x => (x ?? '').trim());
    }
    out.push({ name, hidden, rows: Array.from(rows, x => x || []) });
  }
  return out;
}
/** Excel turns a typed 10/25 into 25 October, and 5/83 into May 1983. Turn those back. */
function undate(serial, fmt) { const d = new Date(Date.UTC(1899, 11, 30) + serial * 864e5); return Number.isNaN(+d) ? '' : `${d.getUTCMonth() + 1}/${fmt === 16 ? d.getUTCDate() : String(d.getUTCFullYear()).slice(2)}`; }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const mended = s => { const a = /^(\d{1,2})-([a-z]{3})$/i.exec(s), b = /^([a-z]{3})-(\d{2})$/i.exec(s), m = MONTHS.indexOf((a?.[2] || b?.[1] || '').toLowerCase()) + 1; return m ? `${m}/${a ? a[1] : b[2]}` : s; };

export function readCsv(text) {
  text = text.replace(/^\ufeff/, ''); const told = /^sep=(.)\r?\n/i.exec(text); if (told) text = text.slice(told[0].length);
  const first = text.slice(0, 5000).replace(/"[^"]*"/g, ''), sep = told?.[1] || [',', ';', '\t'].map(s => [first.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}
/** [{ name, hidden, rows }] from a chosen file. */
export async function readSheets(file) {
  if (file.size > MAX) throw new Error('That file is over 20 MB. Try saving only the card sheet.');
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return readXlsx(buf);
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('That is an older or password-protected Excel file. In Excel, save it as .xlsx without a password and try again.');
  const wide = b[0] === 0xff && b[1] === 0xfe; let text;
  try { text = new TextDecoder(wide ? 'utf-16le' : 'utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  if (text.includes('\0')) throw new Error('That file is not a spreadsheet. Choose an .xlsx or .csv file.');
  return [{ name: file.name, hidden: false, rows: readCsv(text) }];
}

// ---------- rows to cards ----------
const loose = s => norm(s).replace(/[^a-z0-9]+/g, ''), spaced = s => ` ${norm(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
const HEADS = { // within a line, the earlier wording wins
  name: ['card name', 'product name', 'pokemon name', 'card title', 'name', 'card', 'pokemon', 'title'],
  number: ['card number', 'card no', 'card #', 'card num', 'collector number', 'number', 'set number', 'no', 'num', '#'],
  set: ['set name', 'set', 'expansion', 'expansion name', 'series', 'set/series', 'set code'],
  variant: ['variant', 'variance', 'printing', 'finish', 'version', 'foil', 'holo', 'edition', 'type'],
  qty: ['quantity', 'qty', 'copies', 'count', 'quantity owned', 'qty owned', 'number owned', '# owned', 'how many', 'amount', 'total owned'],
  owned: ['owned', 'have', 'own', 'have it', 'got', 'got it', 'collected', 'in collection', 'in binder', 'do i have it', 'do you have it', 'owned y/n', 'have y/n', 'status'],
  lacking: ['need', 'needed', 'need it', 'missing', 'want', 'wanted', 'wishlist'],
};
function headings(row) {
  const cells = row.map(c => norm(c).replace(/[?:.()*]/g, ' ').replace(/\s+/g, ' ').trim()), at = {};
  for (const [role, words] of Object.entries(HEADS)) for (const w of words) { const i = cells.indexOf(w); if (i >= 0 && !Object.values(at).includes(i)) { at[role] = i; break; } }
  return at.name != null && Object.keys(at).length > 1 || at.number != null && at.set != null ? at : null;
}
const NOT = /\b(?:dont|do not|not|didnt) (?:have|own|yet)|\bmissing\b|\bneed(?:ed|s)?\b|\bwant(?:ed|s|list)?\b|\bwish ?list\b|\bchase\b/, HAVE = /\b(?:have|own|owned|collected|my cards|my collection|binder)\b/;
/** true: has it, false: does not, null: the cell does not say. */
function says(text) {
  const t = norm(text).trim(); if (/^(?:true|yes|y|x|✓|✔|☑|✅|have|have it|own|owned|got|got it|collected|in binder|in collection|1)$/.test(t)) return true;
  if (/^(?:|false|no|n|none|0|-|✗|✘|❌|☐)$/.test(t) || NOT.test(t)) return false;
  return /^\d+$/.test(t) ? +t > 0 : null;
}
const count = t => { const m = /^x?\s*(\d{1,3})(?:\.0+)?\s*x?$/i.exec(t || ''); return m ? +m[1] : null; };

const NUMBER = /#?\s*\b([a-z]{0,5}\d{1,3}[a-z]?)\s*\/\s*([a-z]{0,5}\d{1,3})\b/i, NUMBER_CELL = /^#?\s*(?:[a-z]{0,5}\s?\d{1,3}[a-z]?)(?:\s*\/\s*[a-z]{0,5}\d{1,3})?$/i;
const EXTRA = /\b(?:reverse holo(?:foil)?|rev\.? holo|reverse|non[ -]?holo|holo(?:foil)?|1st ed(?:ition)?|first edition|unlimited|shadowless|(?:pok[eé]|master) ?ball(?: pattern)?)\b/gi;
function parts(name, number) {
  let text = name, hint = ''; const num = NUMBER.exec(number) || NUMBER.exec(name);
  if (!number && num) text = text.replace(num[0], ' '); else if (!number) { const m = /#\s*([a-z]{0,5}\d{1,3}[a-z]?)\b/i.exec(text); if (m) { number = m[1]; text = text.replace(m[0], ' '); } }
  if (num && number) text = text.replace(NUMBER, ' ');
  const full = text; text = text.replace(/[([]([^)\]]*)[)\]]/g, (_, x) => { hint += ' ' + x; return ' '; });
  const bare = text.replace(EXTRA, x => { hint += ' ' + x; return ' '; });
  const n = (num ? num[1] : number.replace(/\.0+$/, '')).replace(/[#\s]/g, ''), total = num && /^\d+$/.test(num[2]) ? +num[2] : null;
  return { names: new Set([full, text, bare].map(loose).filter(Boolean)), text: bare, n: norm(n).replace(/^([a-z]*)0+(?=\d)/, '$1'), total, hint };
}
function indexOf(cat) {
  if (!cat.lookup) { const put = (m, k, c) => m.has(k) ? m.get(k).push(c) : m.set(k, [c]), l = cat.lookup = { num: new Map(), name: new Map() }; for (const c of cat.cards) { put(l.num, c.num, c); put(l.name, loose(c.name), c); } }
  return cat.lookup;
}
const setFit = (set, text) => { const t = loose(text), s = loose(set.name); return t === s || t === loose(set.id) ? 2 : t.length > 2 && s.length > 2 && (s.includes(t) || t.includes(s)) ? 1 : 0; };
const best = (list, text) => { const top = Math.max(0, ...list.map(c => setFit(c.set, text))); return top ? list.filter(c => setFit(c.set, text) === top) : []; };
/** { card } when only one card fits what is written, else { options } to choose from. */
export function findCard(cat, name, number, set) {
  const p = parts(name, number), { num, name: byName } = indexOf(cat), same = p.n ? num.get(p.n) || [] : [];
  const official = l => p.total ? l.filter(c => c.set.official === p.total) : [], newest = l => [...new Set(l)].sort((a, b) => b.set.i - a.set.i).slice(0, 12);
  const named = [...p.names].flatMap(n => byName.get(n) || []), done = l => l.length === 1 ? { card: l[0], hint: p.hint } : null;
  if (p.n && name) {
    let l = same.filter(c => p.names.has(loose(c.name)));
    if (!l.length) l = same.filter(c => { const t = spaced(p.text), n = spaced(c.name); return t.includes(n) && t.replace(n, ' ').trim().split(/\s+/).every(w => spaced(`${c.set.name} ${c.set.serie} card pokemon tcg`).includes(` ${w} `)); });
    const byTotal = official(l), a = byTotal.length ? byTotal : l, bySet = set ? best(a, set) : [], b = bySet.length ? bySet : a;
    // The number's total or the exact set name has to back the match, and neither may contradict it.
    const sure = c => { const exact = set && setFit(c.set, set) === 2, other = set && !exact && cat.sets.some(s => setFit(s, set) === 2) && !bySet.length; return p.total ? c.set.official === p.total ? !other : exact : set ? bySet.length > 0 : true; };
    if (b.length === 1 && sure(b[0])) return done(b);
    if (b.length) return { options: newest(b), hint: p.hint };
    const near = official(same), nearSet = set ? best(p.total ? near : same, set) : near;
    return { options: newest([...(set ? best(named, set) : []), ...(nearSet.length ? nearSet : near), ...named]), hint: p.hint };
  }
  if (p.n) { const l = (set ? best(official(same).length ? official(same) : same, set) : official(same)); return (set && l.length === 1 && setFit(l[0].set, set) === 2 && done(l)) || { options: newest(l), hint: p.hint }; }
  const l = set ? best(named, set) : named;
  return done(l) || { options: newest(l.length ? l : named), hint: p.hint };
}

const FOILS = { pokeball: /pok[eé]? ?ball/, masterball: /master ?ball/, '1st-edition': /1st ed|first ed/, shadowless: /shadowless/ };
/** { variant, sure }. Not sure means the sheet did not settle it, so the plainest version is offered. */
export function findVariant(card, hint) {
  const t = norm(hint || ''), flat = loose(hint || ''), extras = v => v.split('|').slice(1).flatMap(x => x.split('+')).filter(x => x && x !== 'unlimited');
  const plain = [...card.variants].sort((a, b) => extras(a).length - extras(b).length || ['normal', 'holo', 'reverse'].indexOf(a.split('|')[0]) - ['normal', 'holo', 'reverse'].indexOf(b.split('|')[0]))[0];
  const exact = flat && card.variants.find(v => loose(variantLabel(v)) === flat); if (exact) return { variant: exact, sure: true };
  const asked = Object.keys(FOILS).filter(k => FOILS[k].test(t)), ball = asked.some(k => /ball/.test(k)), type = ball ? null : /\brev/.test(t) ? 'reverse' : /non.?holo|\bregular\b|\bnormal\b/.test(t) ? 'normal' : /holo|\bfoil\b/.test(t) ? 'holo' : null;
  const told = asked.length || type || /unlimited/.test(t);
  if (!told) return { variant: plain, sure: card.variants.length === 1 };
  const named = x => FOILS[x] ? FOILS[x].test(t) || x === 'shadowless' && asked.includes('1st-edition') : flat.includes(loose(x));
  const fit = card.variants.filter(v => (!type || v.split('|')[0] === type) && extras(v).every(named) && asked.every(k => extras(v).includes(k))), most = Math.max(0, ...fit.map(v => extras(v).length)), l = fit.filter(v => extras(v).length === most);
  return l.length === 1 ? { variant: l[0], sure: true } : { variant: l.length ? l[0] : plain, sure: false, told: hint.trim() };
}

/** Everything the file says, sorted by how certain it is. */
export function readCards(cat, sheets) {
  const out = { ready: [], version: [], choose: [], unclear: [], missing: [], notOwned: 0, skipped: [] }, setNames = new Set(cat.sets.map(s => loose(s.name))), { name: known } = indexOf(cat);
  const open = sheets.filter(s => !s.hidden && s.rows.some(r => r.some(Boolean))), headed = open.some(s => s.rows.some(headings));
  for (const s of sheets) if (s.hidden) out.skipped.push(`${s.name} (hidden)`);
  open.forEach((s, sheet) => {
    const wanted = NOT.test(norm(s.name).replace(/['’]/g, '')); let at = null, section = null, title = setNames.has(loose(s.name)) ? s.name : '', used = false;
    s.rows.forEach((row, r) => {
      const cells = row.filter(Boolean); if (!cells.length) return;
      const top = headings(row); if (top) { at = top; used = true; return; }
      if (cells.length === 1) {
        const t = norm(cells[0]).replace(/['’]/g, '');
        if (!known.has(loose(cells[0])) && !NUMBER.test(cells[0])) { if (NOT.test(t)) { section = false; return; } if (HAVE.test(t)) { section = true; return; } }
        if (setNames.has(loose(cells[0])) && !known.has(loose(cells[0]))) { title = cells[0]; section = null; return; }
      }
      let name = '', number = '', set = title, hint = '', own = null, qty = null, asks = false;
      if (at) {
        const get = k => at[k] == null ? '' : row[at[k]] || '';
        name = get('name'); number = mended(get('number')); set = get('set') || title; hint = get('variant');
        if (!name && !number || /^(sub|grand )?totals?\b/i.test(name)) return;
        qty = count(get('qty')); asks = at.qty != null || at.owned != null || at.lacking != null;
        const mark = at.owned == null ? null : says(get('owned')), marked = count(get('owned'));
        if (at.owned != null) own = mark === true && qty === 0 ? null : mark; else if (at.qty != null) own = qty == null ? null : qty > 0;
        if (at.owned != null && qty == null && marked > 1) qty = marked;
        if (at.lacking != null && get('lacking')) { const l = says(get('lacking')) ?? NOT.test(norm(get('lacking'))); if (l) own = own && at.owned != null ? null : false; else if (at.owned == null && own == null) own = true; }
        else if (at.lacking != null && at.owned == null && at.qty == null) own = null;
      } else {
        if (headed) return;
        number = mended(cells.find(c => NUMBER_CELL.test(mended(c)) && mended(c).includes('/')) || ''); const inside = cells.find(c => c !== number && NUMBER.test(c));
        const named = cells.find(c => known.has(loose(c)) || [...parts(c, '').names].some(n => known.has(n)));
        name = named || (number ? '' : inside) || ''; if (!number && !NUMBER.test(name)) number = cells.find(c => c !== name && NUMBER_CELL.test(c)) || '';
        if (!name && !number || !name && !set) { if (number.includes('/')) name = cells.find(c => /[a-z]{3}/i.test(c)) || ''; if (!name) return; }
        set = cells.find(c => c !== name && setNames.has(loose(c))) || title; hint = cells.filter(c => c !== name && c !== number && c !== set).join(' '); qty = count(cells.find(c => /^(x\s*\d+|\d+\s*x)$/i.test(c))); used = true;
        if (NOT.test(norm(hint).replace(/['’]/g, ''))) own = false; asks = own === false;
      }
      if (section === false || wanted) own = false; else if (own == null && (!asks || section)) own = true;
      if (own === false) { out.notOwned++; return; }
      const found = findCard(cat, name, number, set), line = { sheet, where: `${open.length > 1 ? `${s.name}, ` : ''}row ${r + 1}`, text: [name, number, set, hint].filter(Boolean).join(' · ').slice(0, 160), find: `${name} ${number}`.trim().slice(0, 80), hint: `${hint} ${found.hint || ''}`.trim(), qty: qty || 1, on: own === true };
      if (found.card) Object.assign(line, { card: found.card }, findVariant(found.card, line.hint));
      if (!found.card && !found.options.length) out.missing.push(line);
      else if (!found.card) out.choose.push({ ...line, options: found.options });
      else if (!line.on) out.unclear.push(line);
      else (line.sure ? out.ready : out.version).push(line);
    });
    if (!used) out.skipped.push(s.name);
  });
  return out;
}
/** One count per card and version: rows on one sheet add up, and a card listed on several sheets counts once. */
export function tally(lines) {
  const by = new Map();
  for (const l of lines) { const k = `${l.card.id} ${l.variant}`, x = by.get(k) || by.set(k, { card: l.card.id, variant: l.variant, per: new Map() }).get(k); x.per.set(l.sheet, (x.per.get(l.sheet) || 0) + l.qty); }
  return [...by.values()].map(({ card, variant, per }) => ({ card, variant, qty: Math.min(999, Math.max(...per.values())) }));
}
