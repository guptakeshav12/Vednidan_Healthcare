// VedNidan Healthcare Progressive Web App Service Worker
// Strategy:
//  - /api/* & dynamic uploads: Always Network-only (zero stale orders/bookings/payments/OTPs)
//  - Same-origin HTML/CSS/JS/Assets: Network-first with offline cache fallback

const CACHE_NAME = 'vednidan-app-shell-v20261218';

const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/admin.html',
  '/provider.html',
  '/manifest.json',
  '/manifest-admin.json',
  '/manifest-provider.json',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png',
  '/assets/vednidan-logo-transparent.png',
  '/css/variables.css',
  '/css/layout.css',
  '/css/pwa-app.css',
  '/js/app-config.js',
  '/js/pwa-app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        APP_SHELL_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Only handle same-origin requests
  if (url.origin !== self.location.origin) return;

  // Never cache live API data or uploaded files
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
    return;
  }

  // Network-first strategy so code updates reflect immediately while offline fallback still works
  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          if (url.pathname.includes('admin')) return caches.match('/admin.html');
          if (url.pathname.includes('provider')) return caches.match('/provider.html');
          return caches.match('/index.html');
        }
        return new Response('Offline — please reconnect to VedNidan Healthcare.', {
          status: 503,
          statusText: 'Service Unavailable'
        });
      })
  );
});
