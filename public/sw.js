/* Read I.N.G service worker — production web (PWA) only.
 *
 * Strategy
 *  - Navigation / HTML: network-first (no-store) with timeout, fallback to cached app shell.
 *    This keeps QA and users on the freshest build whenever the network is available.
 *  - Same-origin static assets (hashed JS/CSS, fonts, icons, manifest): cache-first + fill.
 *  - Everything cross-origin (AI endpoints, Ollama, mock servers, etc.) or non-GET: untouched.
 *  - Old cache versions are deleted on activate.
 *
 * Bump SW_VERSION whenever the shell strategy/cache layout changes.
 * Native Capacitor builds never register this worker (see index.html).
 */
const SW_VERSION = 'v1.11.0';
const CACHE_PREFIX = 'read-ing-';
const CACHE_NAME = `${CACHE_PREFIX}shell-${SW_VERSION}`;
// Prefixes from previous shell caches (including the legacy pre-rename prefix) cleaned up on activate.
const CACHE_PREFIXES = [CACHE_PREFIX, 'readest-'];
const NAV_TIMEOUT_MS = 3500;

// Static shell files available at install time (hashed assets are discovered at runtime).
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

async function precacheUrls(cache, urls) {
  await Promise.allSettled(
    urls.map(async (url) => {
      try {
        const request = new Request(url, { cache: 'reload' });
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response);
      } catch {
        /* one missing shell file must not fail installation */
      }
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await precacheUrls(cache, PRECACHE_URLS);

      // Precache the hashed entry JS/CSS referenced by index.html so the app boots offline
      // right after the very first visit (fonts/images are filled in lazily at runtime).
      try {
        const indexResponse = (await cache.match('./index.html')) || (await cache.match('./'));
        if (indexResponse) {
          const html = await indexResponse.clone().text();
          const assetUrls = new Set();
          const re = /(?:src|href)=["']([^"']+)["']/g;
          let match;
          while ((match = re.exec(html))) {
            const value = match[1];
            if (/(^|\/)assets\/[^"']+\.(?:js|css)(?:[?#].*)?$/i.test(value) && !/^https?:/i.test(value)) {
              assetUrls.add(new URL(value, self.registration.scope).href);
            }
          }
          if (assetUrls.size) await precacheUrls(cache, [...assetUrls]);
        }
      } catch {
        /* non-fatal: runtime caching still fills assets once controlled */
      }

      // Precache bundled PDF.js runtime (worker, CMaps, standard fonts) so PDFs open offline after install.
      try {
        const manifestUrl = new URL('./pdfjs/manifest.json', self.registration.scope).href;
        const manifestRes = await fetch(new Request(manifestUrl, { cache: 'reload' }));
        if (manifestRes.ok) {
          const manifest = await manifestRes.json();
          const pdfUrls = (manifest.files || []).map((file) => new URL(`./pdfjs/${file}`, self.registration.scope).href);
          if (pdfUrls.length) await precacheUrls(cache, pdfUrls);
        }
        // PDF.js 代码分片为按需加载，构建时写入 pdfjs/precache.json，这里一并预缓存
        const chunkUrl = new URL('./pdfjs/precache.json', self.registration.scope).href;
        const chunkRes = await fetch(new Request(chunkUrl, { cache: 'reload' }));
        if (chunkRes.ok) {
          const extra = await chunkRes.json();
          const base = new URL('./pdfjs/', self.registration.scope);
          const chunkUrls = (extra.files || []).map((file) => new URL(file, base).href);
          if (chunkUrls.length) await precacheUrls(cache, chunkUrls);
        }
      } catch {
        /* non-fatal: PDF.js assets are also runtime-cached when fetched */
      }

      // Precache bundled offline dictionary shards (FreeDict+WikDict eng-zho, ~1.09 MB JSON)
      // so on-demand lookup also works offline right after install.
      try {
        const dictManifestUrl = new URL('./dict/precache.json', self.registration.scope).href;
        const dictManifestRes = await fetch(new Request(dictManifestUrl, { cache: 'reload' }));
        if (dictManifestRes.ok) {
          const dictManifest = await dictManifestRes.json();
          const dictBase = new URL('./dict/', self.registration.scope);
          const dictUrls = (dictManifest.files || [])
            .filter((file) => typeof file === 'string' && !file.includes('..') && !/^[a-z]+:/i.test(file))
            .map((file) => new URL(file, dictBase).href);
          if (dictUrls.length) await precacheUrls(cache, dictUrls);
        }
      } catch {
        /* non-fatal: dictionary shards are also runtime-cached once fetched */
      }

      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/** AI / data endpoints must never be intercepted, even if proxied same-origin. */
function isAIPath(url) {
  return (
    /\/chat\/completions\/?$/i.test(url.pathname) ||
    (/^\/(v1|ai|api)\//i.test(url.pathname) && !/\.(?:js|css|woff2?|png|svg|webmanifest|json)$/i.test(url.pathname))
  );
}

function isCacheableAsset(request, url) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (isAIPath(url)) return false;
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/dict/') ||
    /\.(?:js|mjs|css|woff2?|ttf|otf|pfb|bcmap|png|jpe?g|webp|gif|svg|ico|webmanifest)$/i.test(url.pathname)
  );
}

function isNavigation(request) {
  return (
    request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html')
  );
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetchWithTimeout(new Request(request, { cache: 'no-store' }), NAV_TIMEOUT_MS);
    if (response && response.ok) {
      // Keep a fresh copy of the app shell for offline fallback.
      cache.put('./index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached =
      (await cache.match('./index.html')) ||
      (await cache.match('./')) ||
      (await caches.match('./index.html'));
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Read I.N.G · 离线</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3EEE4;color:#221F1A;font-family:system-ui,sans-serif;text-align:center;padding:24px}main{max-width:420px}h1{font-family:Georgia,serif;color:#C35A3A}p{color:#4C463D;line-height:1.7}</style></head><body><main><h1>Read I.N.G</h1><p>当前处于离线状态，且尚未缓存应用外壳。请连接网络后重新打开。</p></main></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  // 静态资源文件名带内容哈希；忽略 Vary（如开发预览服务器的 Vary: Origin）与查询串，确保离线命中预缓存
  const cached =
    (await cache.match(request, { ignoreVary: true })) ||
    (await cache.match(request, { ignoreVary: true, ignoreSearch: true }));
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const fallback = await cache.match(request, { ignoreVary: true, ignoreSearch: true });
    if (fallback) return fallback;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only handle http(s) same-origin requests. Cross-origin AI / API calls pass straight through.
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isAIPath(url)) return;

  if (isNavigation(request)) {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isCacheableAsset(request, url)) {
    event.respondWith(handleAsset(request));
  }
});
