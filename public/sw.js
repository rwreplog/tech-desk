// Service Worker for Ryan's Desk PWA
const CACHE_NAME = 'ryans-desk-v6';

/** Never cache dynamic JSON/HTML API responses (stale board HTML resurrected deleted cards). */
const NO_CACHE_GET_PATHS =
    /^\/(stats|board-sync|profile|templates|quick-wins|weekly-review|standup|user-stats|activity-log|archive-cards|saved-links|saved-link-lists|calendar-events|calendar-summary|calendar-team|activity-heatmap|burndown)$/;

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

// Fetch event — navigations: network first, then offline page; other GETs: network + cache (API GETs never stored)
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    const sameOrigin = url.origin === self.location.origin;

    if (event.request.method === 'GET' && url.pathname.startsWith('/api/weekly-exports')) {
        event.respondWith(fetch(event.request));
        return;
    }
    if (event.request.method === 'GET' && NO_CACHE_GET_PATHS.test(url.pathname)) {
        event.respondWith(fetch(event.request));
        return;
    }

    if (event.request.method === 'GET' && event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request).catch(() => caches.match('/offline.html'))
        );
        return;
    }

    event.respondWith(
        fetch(event.request)
            .then((response) => {
                if (sameOrigin && response.status === 200 && event.request.method === 'GET') {
                    const responseClone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
