// Vite prepends GAME_BUILD with the content revision and public game files.
const prefix = 'xiangyun-yxph-';
const cacheName = prefix + GAME_BUILD.version;
const paths = new Set(GAME_BUILD.paths);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      for (let i = 0; i < GAME_BUILD.paths.length; i += 8) {
        const batch = GAME_BUILD.paths.slice(i, i + 8);
        await Promise.all(batch.map(async path => {
          const response = await fetch(path, { cache: 'reload' });
          const html = response.headers.get('content-type')?.includes('text/html');
          if (!response.ok || (html && path !== '/index.html')) throw new Error(path);
          await cache.put(path, response);
        }));
      }
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function serveAsset(request, path) {
  const response = await caches.match(path, { cacheName });
  if (!response) return fetch(request);
  const range = request.headers.get('Range');
  if (!range) return response;
  // Media elements can seek within a cached sound without a network request.
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return fetch(request);
  const data = await response.blob();
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), data.size - 1) : data.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.size}` } });
  return new Response(data.slice(start, end + 1, data.type), {
    status: 206,
    headers: { 'Content-Range': `bytes ${start}-${end}/${data.size}`, 'Accept-Ranges': 'bytes' },
  });
}

async function serveIndexNetworkFirst(request) {
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      const cache = await caches.open(cacheName);
      await cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match('/index.html', { cacheName });
    if (cached) return cached;
    return new Response('离线页面暂不可用', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

// Only the game SPA root may use the index network-first fallback. Standalone
// pages such as manager.html and /apk/* must remain independent.
function isSpaIndexPath(pathname) {
  return pathname === '/' || pathname === '/index.html';
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  // Only the game SPA entry uses the HTML network-first fallback. Management,
  // APK and other standalone pages must remain network-bound and never replace
  // the cached game entry.
  if (isSpaIndexPath(url.pathname)) {
    event.respondWith(serveIndexNetworkFirst(request));
    return;
  }
  if (paths.has(path)) event.respondWith(serveAsset(request, path));
});
