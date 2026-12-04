const CACHE_NAME = 'kaya-mundi-pwa-v4';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './data.js',
  './supabase-client.js',
  './supabase-config.js',
  './push-notifications.js',
  './manifest.json',
  './images/icon-192.png',
  './images/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // cache.add individual tolera arquivos opcionais (ex.: supabase-config.js em dev)
      Promise.all(CORE_ASSETS.map((asset) => cache.add(asset).catch(() => null)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// ---------------------------------------------------------------------------
// Web Push — exibe a notificação na tela do cliente
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {};

      try {
        payload = event.data ? event.data.json() : {};
      } catch (_) {
        payload = {
          title: 'Kaya Mundi',
          body: event.data ? event.data.text() : ''
        };
      }

      const title = payload.title || 'Kaya Mundi';
      const data = payload.data || {};
      const iconUrl = new URL('images/icon-192.png', self.registration.scope).href;

      try {
        await self.registration.showNotification(title, {
          body: payload.body || '',
          icon: iconUrl,
          badge: iconUrl,
          tag: payload.tag || `kaya-${Date.now()}`,
          data
        });
      } catch (err) {
        // Permissão revogada ou notificação inválida: o navegador pode
        // invalidar a subscription automaticamente.
        console.warn('[KayaMundi] Falha ao exibir notificação push:', err);
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const params = new URLSearchParams();

  if (data.notification_id) params.set('notif', data.notification_id);
  if (data.related_trip_id) params.set('tab', 'trips');

  const targetUrl = new URL(
    `./${params.toString() ? `?${params.toString()}` : ''}`,
    self.registration.scope
  ).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });

      for (const client of windowClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'kaya-notification-click', data });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

// O navegador pode renovar a subscription sozinho. Avisamos a página para
// registrar a nova subscription em `device_tokens`.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });

      for (const client of windowClients) {
        client.postMessage({ type: 'kaya-push-subscription-change' });
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Nunca intercepta chamadas externas (Supabase, fontes, CDN)
  if (url.origin !== self.location.origin) return;

  // Navegação (HTML): network-first com fallback para cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Assets locais: network-first com fallback para cache (garante atualizações imediatas)
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
