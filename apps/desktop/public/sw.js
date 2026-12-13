const CACHE_PREFIX = 'vet360-desktop';
const CACHE_VERSION = 'v1';
const SHELL_CACHE = `${CACHE_PREFIX}-shell-${CACHE_VERSION}`;
const API_CACHE = `${CACHE_PREFIX}-api-${CACHE_VERSION}`;
const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

function isSiblingAppPath(pathname) {
  return (
    pathname === '/mobile' ||
    pathname.startsWith('/mobile/') ||
    pathname === '/tablet' ||
    pathname.startsWith('/tablet/') ||
    pathname === '/portal' ||
    pathname.startsWith('/portal/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== SHELL_CACHE && k !== API_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data && event.data.type === 'CLEAR_API_CACHE') {
    event.waitUntil(caches.delete(API_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept dedicated sibling PWA sub-apps served on the unified port
  if (isSiblingAppPath(url.pathname)) {
    return;
  }

  if (
    request.method === 'POST' &&
    (url.pathname === '/api/v1/auth/login' || url.pathname === '/api/v1/auth/logout')
  ) {
    event.respondWith(
      caches.delete(API_CACHE).catch(() => false).then(() => fetch(request))
    );
    return;
  }

  if (request.method !== 'GET') return;

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname.startsWith('/api/v1/auth/')) return;
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const apiCache = await caches.open(API_CACHE);
          const cached = await apiCache.match(request);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: 'Offline režim — data nejsou v mezipaměti.' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        })
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('./index.html', copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const shellCache = await caches.open(SHELL_CACHE);
          return (
            (await shellCache.match('./index.html')) ||
            (await shellCache.match('./')) ||
            new Response('Offline režim — stránka není v mezipaměti.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        })
    );
    return;
  }

  event.respondWith(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      const cached = await shellCache.match(request);
      if (cached) {
        fetch(request)
          .then((res) => {
            if (res.ok) {
              shellCache.put(request, res.clone()).catch(() => undefined);
            }
          })
          .catch(() => undefined);
        return cached;
      }
      try {
        const res = await fetch(request);
        if (res.ok) {
          shellCache.put(request, res.clone()).catch(() => undefined);
        }
        return res;
      } catch {
        return Response.error();
      }
    })()
  );
});
