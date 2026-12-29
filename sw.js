const CACHE_NAME = 'odalys-torrens-v76';

const STATIC_ASSETS = [
    './',
    './index.html',
    './admin.html',
    './style.css',
    './app.js',
    './admin.js',
    './config-appsscript.js',
    './manifest.json',
    './icons/icon-horizontal.png',
    './icons/icon-horizontal-pink.png',
    './logo-v-192.png',
    './logo-v-512.png',
    './icons/app-icon-transparent.png'
];

// Install — cache static shell
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            return cache.addAll(STATIC_ASSETS);
        })
    );
    self.skipWaiting(); // Force activation to break out of frozen states
});

// Listener para forzar skipWaiting por orden del banner
self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Activate — clean old caches
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
            )
        )
    );
    self.clients.claim();
});

// Fetch — Network First with Cache Fallback
self.addEventListener('fetch', event => {
    // Skip non-GET and cross-origin requests
    if (event.request.method !== 'GET') return;

    // For API requests and remote images, always try the network first.
    const url = new URL(event.request.url);
    if (url.origin !== location.origin) {
        event.respondWith(
            fetch(event.request).catch(() => caches.match(event.request))
        );
        return;
    }

    // For local assets — Network first, cache fallback
    // We explicitly set cache: 'no-store' to bypass mobile HTTP cache traps
    event.respondWith(
        fetch(event.request, { cache: 'no-store' })
            .then(response => {
                // Clone and cache successful responses
                const clone = response.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
