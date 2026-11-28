// Service worker for Cross-Origin Isolation + offline PWA caching of app shell and 5x5 assets.
const scope = new URL(self.registration.scope);
const CACHE_PREFIX = 'cube-solver:' + scope.pathname + ':';
const CACHE_NAME = CACHE_PREFIX + 'v1';
const APP_SHELL = [
  './', 'index.html', 'styles.css', 'cube.js', 'cube-view.js', 'app.js',
  'solver4-worker.js', 'solver5-worker.js', 'vendor/nxn-model.js',
  'manifest.webmanifest', 'icons/cube-192.png', 'icons/cube-512.png',
];

function withIsolation(response) {
  if (!response || response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).catch(() => {}).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const isImmutableSolverAsset = url.pathname.startsWith(scope.pathname + 'vendor/gullicube/');

  if (isImmutableSolverAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async cache => {
        const cached = await cache.match(request);
        if (cached) return withIsolation(cached);
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return withIsolation(response);
      }),
    );
    return;
  }

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, clone)).catch(() => {});
      }
      return withIsolation(response);
    }).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return withIsolation(cached);
      throw new Error('Network unavailable');
    }),
  );
});
