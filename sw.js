// 一度開けばネットが無くても動くようにする（service worker）。アプリの部品をこの iPad に写しておく。
// 部品を入れ替えたら VERSION を上げる（上げなくても、ネットのある所で 2 回開けば新しくなる）。
const VERSION = 'aruki-2026-12-17c';
const FILES = ['./', 'index.html', 'style.css', 'manifest.json', 'icon-180.png', 'icon-512.png',
  'js/app.js', 'js/geo.js', 'js/geom.js', 'js/site.js', 'js/coverage.js', 'js/status.js', 'js/store.js', 'js/gpx.js', 'js/map.js', 'js/device.js', 'js/share.js'];
const TILES = 'aruki-tiles', TILE_HOST = 'cyberjapandata.gsi.go.jp', TILE_MAX = 600;

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === TILE_HOST) { e.respondWith(tile(e.request)); return; }   // 航空写真: 一度見た所は残す
  if (url.origin !== location.origin) return;
  // アプリの部品: 写しがあればすぐ返し、裏で新しい物を取りに行く（次に開いたとき新しくなる）
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('ネットが無く、この部品はまだ写されていません', { status: 503 });
  }));
});

async function tile(req) {
  const c = await caches.open(TILES), hit = await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); c.keys().then(ks => { if (ks.length > TILE_MAX) c.delete(ks[0]); }); }
    return r;
  } catch { return Response.error(); }
}
