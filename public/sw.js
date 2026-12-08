const CACHE_NAME = 'hanzi-app-cache-v10';

const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  'https://cdn.jsdelivr.net/npm/hanzi-writer@3.5/dist/hanzi-writer.min.js',
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Sans+SC:wght@400;500;700;900&family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap'
];

// Pre-warm stroke data for Core Unit 1 & all 14 Stroke-Order Dojo rule characters so offline calligraphy works immediately
const PREWARM_HANZI_DATA = Array.from(
  new Set([
    '你', '好', '谢', '再', '见', '朋', '友', '学', '习', '水', '茶',
    '十', '工', '干', '王', '人', '八', '入', '木', '文', '三', '早',
    '立', '的', '明', '林', '休', '月', '同', '问', '风', '日', '国',
    '回', '田', '小', '办', '永',
    '主', '门', '广', '方', '我', '书', '犬', '瓦', '这', '远', '送',
    '进', '厅', '床', '病', '尾', '山', '医', '画', '区', '中', '车',
    '半', '平', '女', '子', '母', '舟'
  ])
).map((ch) => `https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/${encodeURIComponent(ch)}.json`);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        [...CORE_ASSETS, ...PREWARM_HANZI_DATA].map((url) =>
          fetch(url, { mode: 'cors' })
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                return cache.put(url, res);
              }
            })
            .catch(() => {})
        )
      );
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return null;
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Skip Vite HMR / WebSocket endpoints if running in dev
  if (url.pathname.includes('/@vite') || url.pathname.includes('/__vite')) {
    return;
  }

  // Offline linguistic datasets (/data/*.json, jsDelivr gh/*/hanziapp-data*/*.json, raw.githubusercontent.com/*/hanziapp-data*/*.json, and *.github.io/hanziapp-data/*.json)
  const isLocalDataJson =
    url.origin === self.location.origin &&
    url.pathname.startsWith('/data/') &&
    url.pathname.endsWith('.json');
  const isJsDelivrDataRepoJson =
    url.hostname === 'cdn.jsdelivr.net' &&
    /\/gh\/[^/]+\/hanziapp-data[^/]*\/.*\.json$/i.test(url.pathname);
  const isRawGithubDataRepoJson =
    url.hostname === 'raw.githubusercontent.com' &&
    /\/[^/]+\/hanziapp-data[^/]*\/.*\.json$/i.test(url.pathname);
  const isGithubPagesDataRepoJson =
    url.hostname.endsWith('.github.io') &&
    /\/hanziapp-data[^/]*\/.*\.json$/i.test(url.pathname);

  const isStaticLinguisticData =
    isLocalDataJson ||
    isJsDelivrDataRepoJson ||
    isRawGithubDataRepoJson ||
    isGithubPagesDataRepoJson;

  if (isStaticLinguisticData) {
    const cleanCacheKey = `${url.origin}${url.pathname}`;
    const isForceRefresh = url.searchParams.has('t');

    if (isForceRefresh) {
      // Network-first when ?t= forceRefresh is active; update cache under the clean base URL
      event.respondWith(
        fetch(request)
          .then((response) => {
            const contentType = (response.headers.get('content-type') || '').toLowerCase();
            if (response && response.status === 200 && !contentType.includes('text/html')) {
              const clone = response.clone();
              event.waitUntil(
                caches.open(CACHE_NAME).then((cache) => cache.put(cleanCacheKey, clone))
              );
            }
            return response;
          })
          .catch(async () => {
            return (await caches.match(cleanCacheKey)) || (await caches.match(request));
          })
      );
      return;
    }

    // Cache-first with background refresh & clean base URL storage
    event.respondWith(
      caches.match(cleanCacheKey).then(async (cachedClean) => {
        const cached = cachedClean || (await caches.match(request));
        const fetchAndCache = fetch(request)
          .then((response) => {
            const contentType = (response.headers.get('content-type') || '').toLowerCase();
            if (response && response.status === 200 && !contentType.includes('text/html')) {
              const clone = response.clone();
              event.waitUntil(
                caches.open(CACHE_NAME).then((cache) => cache.put(cleanCacheKey, clone))
              );
            }
            return response;
          })
          .catch(() => cached);

        if (cached) {
          event.waitUntil(fetchAndCache);
          return cached;
        }
        return fetchAndCache;
      })
    );
    return;
  }

  // Cache-first strategy for HanziWriter CDN scripts, character stroke JSONs, and Google Fonts
  const isCacheFirstCDN =
    url.hostname.includes('cdn.jsdelivr.net') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com');

  if (isCacheFirstCDN) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && (response.status === 200 || response.type === 'opaque')) {
              const clone = response.clone();
              event.waitUntil(
                caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
              );
            }
            return response;
          })
          .catch(() => cached);
      })
    );
    return;
  }

  // Network-first (cache fallback) for HTML navigations and /manifest.json so installed Android PWAs
  // immediately pick up fresh Vercel deployments when online while remaining 100% offline-capable
  const isNetworkFirstShell =
    request.mode === 'navigate' ||
    (url.origin === self.location.origin &&
      (url.pathname === '/manifest.json' || url.pathname === '/index.html'));

  if (isNetworkFirstShell) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            url.origin === self.location.origin
          ) {
            const responseClone = networkResponse.clone();
            const indexClone = request.mode === 'navigate' ? networkResponse.clone() : null;
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => {
                const writes = [cache.put(request, responseClone)];
                if (indexClone) {
                  writes.push(cache.put('/index.html', indexClone));
                }
                return Promise.all(writes);
              })
            );
          }
          return networkResponse;
        })
        .catch(async () => {
          const exactCached = await caches.match(request);
          if (exactCached) return exactCached;
          if (request.mode === 'navigate') {
            return (await caches.match('/index.html')) || (await caches.match('/'));
          }
          return undefined;
        })
    );
    return;
  }

  // Stale-while-revalidate for local hashed JS/CSS bundles and static icons
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const networkFetch = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            url.origin === self.location.origin
          ) {
            const responseClone = networkResponse.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone))
            );
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      if (cachedResponse) {
        event.waitUntil(networkFetch);
        return cachedResponse;
      }
      return networkFetch;
    })
  );
});
