// Service Worker for the Desk PWA
const CACHE_NAME = 'desk-v7';

/**
 * Only same-origin static files are ever cached. Data routes (cards, notes, music, …) have no file
 * extension and always go to the network, so new routes can't accidentally be cached.
 */
const STATIC_ASSET_RE = /\.(?:js|mjs|css|svg|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|json|webmanifest|html)$/i;

/** Static shell only — do not precache `/` (board SSR includes live card data). */
const urlsToCache = ['/styles/main.css', '/js/app.js', '/manifest.json', '/offline.html'];

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Install — precache shell; do not skipWaiting here so updates wait for user "Refresh"
self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(urlsToCache)));
});

// Activate event - clean old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((cacheNames) =>
                Promise.all(cacheNames.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
            )
            .then(() => caches.open(CACHE_NAME))
            .then((cache) => cache.delete('/'))
            .then(() => self.clients.claim())
    );
});

// Fetch — navigations: network, offline page fallback; static assets: network first, cache fallback; all else: network only
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    const sameOrigin = url.origin === self.location.origin;

    if (event.request.method === 'GET' && event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request).catch(() => caches.match('/offline.html'))
        );
        return;
    }

    if (event.request.method !== 'GET' || !sameOrigin || !STATIC_ASSET_RE.test(url.pathname)) {
        return; // browser default: straight to network, never cached
    }

    event.respondWith(
        fetch(event.request)
            .then((response) => {
                if (response.status === 200) {
                    const responseClone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
