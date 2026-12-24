/* eslint-env serviceworker */
// Saves the demo files, so the page also reloads without a connection. It asks
// the network first, so a visitor gets the current version when online.

const CACHE = 'airgap-demo-v1';
const PAGE = ['demo.html', 'demo.css', 'demo.js', 'styles.css', 'demo/dist/templates.json'];

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(PAGE);
      const templates = await (await cache.match('demo/dist/templates.json')).json();
      await cache.addAll(
        [...templates.map(({name}) => name), 'your-text'].map(name => `demo/dist/${name}.js`),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('airgap-demo-') && name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', event => {
  const {request} = event;
  const path = new URL(request.url).pathname;
  // Other pages of the site load as usual.
  if (request.method !== 'GET' || !/\/(?:demo[^/]*|demo\/dist\/[^/]+|styles\.css)$/.test(path))
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const saved = await cache.match(request, {ignoreSearch: true});
        if (saved) return saved;
        throw error;
      }
    })(),
  );
});
