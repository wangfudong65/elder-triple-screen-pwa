'use strict';

const CACHE = 'elder-ts-1.12.0-alerts1';
const ASSET_VERSION = '1.12.0';
const asset = (p) => `${p}?v=${ASSET_VERSION}`;
const PRECACHE = [
  './',
  asset('./index.html'),
  asset('./styles.css'),
  asset('./app.js'),
  asset('./cb.js'),
  asset('./ai.js'),
  asset('./bottom.js'),
  asset('./account.js'),
  asset('./journal.js'),
  asset('./scan.js'),
  asset('./lof.js'),
  asset('./api-web.js'),
  asset('./alert-config.js'),
  asset('./alerts.js'),
  asset('./vendor/lightweight-charts.standalone.production.js'),
  asset('./manifest.json'),
  asset('./icons/icon-192.png'),
  asset('./icons/icon-512.png'),
  asset('./icons/icon-maskable-512.png'),
  asset('./icons/apple-touch-icon.png'),
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  // 跨域行情请求不拦截，直接走网络
  if (url.origin !== self.location.origin) return;

  // 页面导航：优先网络，失败回退本地 index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(asset('./index.html'), copy));
          return res;
        })
        .catch(() => caches.match(asset('./index.html')))
    );
    return;
  }

  // 静态资源：优先网络（确保更新立即生效），失败回退缓存
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// ---------- Web Push 提醒 ----------
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: '三重过滤网提醒', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || '三重过滤网提醒';
  const options = {
    body: data.body || '',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: data.tag || undefined,
    renotify: true,
    data: { url: data.url || './index.html' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || './index.html';
  let target;
  try {
    target = new URL(rawUrl, self.registration.scope).href;
  } catch {
    target = new URL('./index.html', self.registration.scope).href;
  }
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if (typeof client.navigate === 'function') {
            client.navigate(target).catch(() => {});
          }
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(target);
    })
  );
});
