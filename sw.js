const CACHE_NAME = 'life-helper-pwa-v4';

const APP_SHELL_FILES = [
  './',
  './index.html',
  './css/styles.css?v=4',
  './js/logic.js?v=4',
  './js/storage.js?v=4',
  './js/sync.js?v=4',
  './js/app.js?v=4',
  './manifest.webmanifest',
  './icons/icon-192.png?v=2',
  './icons/icon-512.png?v=2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        APP_SHELL_FILES.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      )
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Supabase / 外部 API 一律直接走网络，不写入离线页面缓存
  if (url.hostname.includes('supabase.co') || url.origin !== self.location.origin) {
    return;
  }

  // 有网优先拿最新版本并顺便更新离线缓存；断网（飞行模式）秒回本地缓存
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') return caches.match('./index.html');
          return new Response('', { status: 504 });
        })
      )
  );
});
