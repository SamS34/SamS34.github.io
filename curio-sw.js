/*
 * Curio app-shell service worker.
 *
 * Curio stores inventory in the browser database, so this worker only caches
 * the static application shell. It never caches /v1 API calls, uploaded bytes
 * or authenticated responses. The cache name must change when the shell
 * contract changes; ordinary app deploys are picked up by network-first
 * fetches for documents and scripts.
 */
'use strict';

const CACHE = 'curio-shell-v11';
const CORE = [
  './',
  'index.html',
  'flutter_bootstrap.js',
  'main.dart.js',
  'pwa.js',
  'manifest.json',
  'version.json',
  'favicon.png',
  'drift_worker.js',
  'sqlite3.wasm',
  'icons/Icon-192.png',
  'icons/Icon-512.png',
  'icons/Icon-maskable-192.png',
  'icons/Icon-maskable-512.png',
  'assets/AssetManifest.bin',
  'assets/AssetManifest.bin.json',
  'assets/FontManifest.json',
  'assets/fonts/MaterialIcons-Regular.otf',
  'assets/assets/fonts/Roboto-Regular.ttf',
  'assets/assets/fonts/Roboto-Bold.ttf',
  'assets/assets/models/imagenet_labels.txt',
  'assets/assets/sample/bearing-mark.png',
  'assets/assets/sample/power_supply.jpg',
  'assets/assets/sample/beakers.jpg',
  'assets/assets/sample/bearing.png',
  'assets/assets/sample/bearing-side.png',
  'assets/assets/sample/multimeter.jpg',
  'assets/assets/sample/soldering_station.jpg',
  'assets/assets/sample/desk_lamp.jpg',
  'assets/assets/sample/vintage_camera.jpg',
  'assets/assets/sample/goggles.jpg',
  'assets/assets/sample/fasteners.png',
  'assets/assets/sample/hardcover_books.jpg',
  'assets/assets/sample/microscope.jpg',
  'assets/assets/sample/robot_kit.jpg',
  'assets/assets/sample/drill.png',
  'assets/assets/sample/chip.png',
  'assets/assets/sample/skillet.jpg',
  'assets/assets/sample/hot_plate.jpg',
  'canvaskit/canvaskit.js',
  'canvaskit/canvaskit.wasm',
  'canvaskit/chromium/canvaskit.js',
  'canvaskit/chromium/canvaskit.wasm',
];

const isApi = (url) =>
  url.pathname.startsWith('/v1/') ||
  url.pathname.endsWith('/v1') ||
  url.pathname.startsWith('/health');

const put = async (request, response) => {
  if (!response || (!response.ok && response.type !== 'opaque')) return response;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  } catch (_) {
    // A full or private cache must not break a working network request.
  }
  return response;
};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(async (path) => {
      try {
        await cache.add(new Request(path, { cache: 'reload' }));
      } catch (_) {
        // Optional and platform-specific shell assets can be absent.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith('curio-shell-') && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isApi(url)) return;
  if (request.headers.has('range')) return;

  const navigation = request.mode === 'navigate';
  // The recognition models are large and never change within one release, so
  // they are fetched once, on first use, and then work offline.
  const model = url.pathname.endsWith('.onnx') || url.pathname.endsWith('ort-wasm-simd-threaded.wasm');
  const cacheFirst = model || ['font', 'image'].includes(request.destination);

  if (navigation) {
    event.respondWith((async () => {
      let response = null;
      try {
        response = await fetch(request);
      } catch (_) {
        // Network unavailable: use the cached shell below.
      }
      if (response && response.ok) return put(request, response);
      // A gateway or proxy error (for example 502 while the origin restarts)
      // is still "offline" for the shell. Prefer the cached app over the error.
      const cached = (await caches.match(request)) ||
        (await caches.match('index.html')) ||
        (await caches.match('./'));
      if (cached) return cached;
      if (response) return response;
      return new Response('Curio is offline. Reconnect once to load the app shell.', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    })());
    return;
  }

  if (cacheFirst) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok) return put(request, response);
        return response || new Response('', { status: 504 });
      } catch (_) {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) return put(request, response);
      const cached = await caches.match(request);
      return cached || response || new Response('', { status: 504 });
    } catch (_) {
      return (await caches.match(request)) || new Response('', { status: 504 });
    }
  })());
});
