// Keeps a copy of the whole app so it opens instantly and works offline.
// The Docker build replaces the placeholder with a hash of the files, so every deploy that changes
// something is a new version and nobody has to remember to bump a number.
const BUILD = '__BUILD__';
const DEV = BUILD.startsWith('__');
const CACHE = `cards-${BUILD}`;
const FILES = [
  './', 'manifest.webmanifest', 'css/style.css',
  'js/cards.js', 'js/faces.js', 'js/ui.js', 'js/solitaire.js', 'js/klondike.js', 'js/spider.js', 'js/freecell.js',
  'js/table.js', 'js/hearts.js', 'js/uno.js', 'js/meowdoku.js', 'js/app.js', 'js/pwa.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];

async function install() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (file) => {
    const res = await fetch(file, { cache: 'reload' });
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    // Mid-rollout the other replica may still serve old files. Give up; the browser tries again later.
    const build = res.headers.get('X-Build');
    if (!DEV && build !== BUILD) throw new Error(`${file}: from build ${build}, wanted ${BUILD}`);
    await cache.put(file, res);
  }));
}

async function cleanUp() {
  for (const key of await caches.keys()) {
    if (key.startsWith('cards-') && key !== CACHE) await caches.delete(key);
  }
  await self.clients.claim();
}

async function answer(request) {
  const cache = await caches.open(CACHE);
  const saved = () => cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
  if (DEV) return fetch(request).catch(async () => (await saved()) || Response.error());
  return (await saved()) || fetch(request);
}

self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => e.waitUntil(cleanUp()));
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(answer(e.request));
});
