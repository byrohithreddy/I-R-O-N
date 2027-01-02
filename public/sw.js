/* IRON Standalone PWA Service Worker
 * - Precaches core app shell assets for fast standalone launch and offline resilience
 * - Never caches /api/* requests (all recruitment data remains fresh & authorized)
 * - Handles Web Push notifications with generic, privacy-safe payloads
 */

const CACHE_NAME = 'iron-shell-v3';
const APP_SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
];

const ALLOWED_NOTIFICATION_TYPES = new Set([
  'DRIVE_NEW',
  'DRIVE_UPCOMING',
  'ROUND_ADVANCED',
  'SYSTEM_MAINTENANCE',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache backend API routes or authenticated endpoints
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network-first with cached shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error()))
    );
    return;
  }

  // Static assets: stale-while-revalidate for fast standalone loads
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/icon.svg'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

// Web Push Delivery Handler — validates event type and displays generic safe copy
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let data;
  try {
    data = event.data.json();
  } catch {
    return;
  }

  if (!data || !ALLOWED_NOTIFICATION_TYPES.has(data.type)) return;

  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'IRON Placement Update';
  const rawBody =
    typeof data.body === 'string' && data.body.trim()
      ? data.body.trim()
      : typeof data.message === 'string' && data.message.trim()
      ? data.message.trim()
      : 'Open IRON to view the latest placement update.';
  const eventId = typeof data.eventId === 'string' && data.eventId.trim() ? data.eventId.trim() : 'general';

  event.waitUntil(
    self.registration.showNotification(title, {
      body: rawBody,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: `${data.type}-${eventId}`,
      renotify: false,
      data: {
        type: data.type,
      },
    })
  );
});

// Notification Click Handler — always opens IRON home page (no roll number or student URLs)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow('/');
      })
  );
});
