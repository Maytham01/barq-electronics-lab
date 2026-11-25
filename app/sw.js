/**
 * BARQ | بَرْق — Offline Service Worker
 * - Versioned cache name with dedicated BARQ prefix ('barq-cache-')
 * - Cleans old caches ONLY of BARQ's own prefix on activate
 * - Network-first for navigation / index.html
 * - Cache-first with background revalidation for app shell, modules, CSS, SVG, fonts
 */

const CACHE_PREFIX = 'barq-cache-';
const CACHE_VERSION = 'v3';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const CORE_ASSETS = [
  './',
  './index.html',
  './app.js',
  './manifest.webmanifest',
  './core/bus.js',
  './core/store.js',
  './core/i18n.js',
  './core/strings.js',
  './core/commands.js',
  './core/persist.js',
  './core/settings.js',
  './core/onboarding.js',
  './core/shell.css',
  './ui/theme.css',
  './ui/kit.css',
  './ui/kit.js',
  './ui/icons.svg',
  './ui/logo.svg',
  './ui/favicon.svg',
  './vendor/katex/katex.min.css',
  './vendor/katex/katex.min.js',
  './vendor/fonts/jetbrains-mono-latin-wght-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-arabic-300-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-arabic-500-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-latin-300-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-latin-400-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-latin-500-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-latin-600-normal.woff2',
  './vendor/fonts/ibm-plex-sans-arabic-latin-700-normal.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Cache each asset individually so an optional/not-yet-built asset never aborts SW install
      await Promise.allSettled(
        CORE_ASSETS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-cache' });
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch {
            // Ignore individual fetch errors during pre-cache
          }
        }),
      );
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

function isIndexRequest(request, url) {
  if (request.mode === 'navigate') return true;
  if (url.pathname.endsWith('/app/') || url.pathname.endsWith('/app/index.html') || url.pathname.endsWith('/index.html')) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for index.html / navigation requests and code/data files
  // (keeps offline fallback in cache while ensuring fresh modules after updates)
  const isFontOrVendorStatic = /\.(?:woff2?|ttf|otf)$/i.test(url.pathname);
  if (isIndexRequest(request, url) || !isFontOrVendorStatic) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            const cacheKey = isIndexRequest(request, url) ? './index.html' : request;
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cachedReq = await caches.match(request);
          if (cachedReq) return cachedReq;
          if (isIndexRequest(request, url)) {
            const cached = await caches.match('./index.html');
            if (cached) return cached;
          }
          return Response.error();
        }),
    );
    return;
  }

  // Cache-first with background refresh for immutable font assets
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkPromise = fetch(request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }
      return networkPromise.then((res) => res || Response.error());
    }),
  );
});
