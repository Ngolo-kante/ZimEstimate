// Keep offline resources limited to public assets on this origin.
const CACHE_NAME = 'zimestimate-v4';
const STATIC_ASSETS = ['/offline', '/manifest.json'];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(STATIC_ASSETS);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names
            .filter((name) => name.startsWith('zimestimate-') && name !== CACHE_NAME)
            .map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('authorization')) return;

    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(async () => (await caches.match('/offline', { cacheName: CACHE_NAME })) || Response.error()));
        return;
    }

    if (url.pathname.startsWith('/_next/static/') || STATIC_ASSETS.includes(url.pathname)) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME);
            const cached = await cache.match(request);
            if (cached) return cached;
            const response = await fetch(request);
            const cacheControl = response.headers.get('cache-control') || '';
            if (response.ok && !response.redirected && !/\b(?:private|no-store|no-cache)\b/i.test(cacheControl)) {
                await cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
        })());
    }
});

self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data?.json() || {};
    } catch {
        data = { body: event.data.text() };
    }
    event.waitUntil(self.registration.showNotification(data.title || 'ZimEstimate', {
        body: data.body || 'You have a new notification.',
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-72x72.png',
        data: { url: data.url || '/notifications' },
    }));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = new URL(event.notification.data?.url || '/', self.location.origin);
    if (url.origin !== self.location.origin) return;
    event.waitUntil((async () => {
        const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
        const existing = windows.find((client) => client.url === url.href);
        return existing ? existing.focus() : clients.openWindow(url.href);
    })());
});
