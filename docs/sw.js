// Lets the installed app open without a connection: use the network when there is one, else the last copy.
const APP = 'card-binder-app-16', PICS = 'card-binder-pics-1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(APP).then(c => c.addAll(
  ['./', 'style.css', 'app.js', 'catalog.js', 'variants.js', 'xlsx.js', 'sheet.js', 'progress.js', 'pricing.js', 'store.js', 'research.js', 'play.js', 'extra.js', 'rarity.js', 'trainers.js', 'data/catalog.json', 'data/trainers.json', 'icon.svg', 'icon-192.png', 'manifest.webmanifest']))); });
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith(fromNetwork(e.request));
  else if (u.hostname === 'assets.tcgdex.net' && u.pathname.endsWith('/low.webp')) e.respondWith(picture(e.request));
});
let weakUntil = 0;
async function fromNetwork(req) {
  const c = await caches.open(APP), old = await c.match(req, { ignoreSearch: true });
  // With a saved copy to fall back on, a weak signal gets a few seconds once, not once per file.
  if (old && Date.now() < weakUntil) return old;
  try { const r = await fetch(req, old ? { signal: AbortSignal.timeout(3000) } : {}); if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }
  catch (err) { weakUntil = Date.now() + 30000; if (old) return old; throw err; }
}
async function picture(req) {
  const c = await caches.open(PICS), old = await c.match(req);
  if (old) return old;
  const r = await fetch(req.url, { mode: 'cors' }).catch(() => fetch(req));
  if (r.ok) { await c.put(req, r.clone()).catch(() => {}); const k = await c.keys(); if (k.length > 600) await Promise.all(k.slice(0, 100).map(x => c.delete(x))); }
  return r;
}
