// PWA verification against a running `npm run preview` server (default http://127.0.0.1:4183).
// Usage: node scripts/verify-pwa.mjs [baseUrl]
// Optional env PWA_DIST_DIR: check static files from another build output dir instead of ./dist
// (e.g. a pre-verify build while QA keeps using ./dist).
// Checks: manifest fields & icon files/dimensions, meta tags, service worker registration + activation,
// cache population, offline navigation fallback, and that native Capacitor shells never register the SW.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const base = (process.argv[2] || 'http://127.0.0.1:4183').replace(/\/$/, '');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

// --- Static PWA asset checks (dist/, or PWA_DIST_DIR for a pre-verify build) ---
const distDir = process.env.PWA_DIST_DIR ? path.resolve(root, process.env.PWA_DIST_DIR) : path.join(root, 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'));
check('manifest name', manifest.name === 'Read I.N.G · 智能阅读', manifest.name);
check('manifest short_name', manifest.short_name === 'Read I.N.G', manifest.short_name);
check('manifest description brand', /^Read I\.N\.G\b/.test(manifest.description || '') && !/Readest/.test(manifest.description || ''));
check('manifest start_url/scope/display', manifest.start_url === './' && manifest.scope === './' && manifest.display === 'standalone');
check('manifest colors', manifest.background_color === '#F3EEE4' && manifest.theme_color === '#C35A3A');
check('manifest lang', manifest.lang === 'zh-CN');
check('manifest shortcuts', Array.isArray(manifest.shortcuts) && manifest.shortcuts.length === 2);
const expectedIcons = { 'icons/icon-192.png': 192, 'icons/icon-512.png': 512, 'icons/maskable-512.png': 512 };
for (const [src, size] of Object.entries(expectedIcons)) {
  const inManifest = manifest.icons.some((i) => i.src === src && i.sizes === `${size}x${size}`);
  const dim = pngSize(path.join(distDir, src));
  check(`icon ${src}`, inManifest && dim && dim.width === size && dim.height === size, dim ? `${dim.width}x${dim.height}` : 'missing');
}
const apple = pngSize(path.join(distDir, 'icons/apple-touch-icon.png'));
check('apple-touch-icon 180x180', apple && apple.width === 180 && apple.height === 180, apple ? `${apple.width}x${apple.height}` : 'missing');
for (const f of ['favicon.svg', 'sw.js', 'manifest.webmanifest', 'index.html']) {
  check(`dist/${f} exists`, fs.existsSync(path.join(distDir, f)));
}
const dictPrecache = JSON.parse(fs.readFileSync(path.join(distDir, 'dict', 'precache.json'), 'utf8'));
const dictManifest = JSON.parse(fs.readFileSync(path.join(distDir, 'dict', 'freedict-en-zh', 'manifest.json'), 'utf8'));
check(
  'dist/dict bundled dictionary complete (28 JSON + license/notice)',
  dictPrecache.files.length === 28 &&
    dictPrecache.files.every((f) => fs.existsSync(path.join(distDir, 'dict', f))) &&
    Object.keys(dictManifest.shards || {}).length === 27 &&
    dictManifest.entryCount === 18102 &&
    dictManifest.license === 'CC BY-SA 4.0' &&
    fs.existsSync(path.join(distDir, 'dict', 'freedict-en-zh', 'LICENSE-CC-BY-SA-4.0.txt')) &&
    fs.existsSync(path.join(distDir, 'dict', 'freedict-en-zh', 'NOTICE.md')),
  `${dictPrecache.files.length} precache files, ${dictManifest.entryCount} entries`,
);
const swSource = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
check('sw.js excludes cross-origin/AI requests', swSource.includes('url.origin !== self.location.origin') && /completions/.test(swSource));
check('sw.js precaches bundled dictionary shards', swSource.includes('./dict/precache.json') && swSource.includes("url.pathname.startsWith('/dict/')"));
check('sw.js navigation is network-first', /handleNavigation[\s\S]*fetchWithTimeout/.test(swSource) && swSource.includes("cache: 'no-store'"));

// --- Runtime checks in Edge ---
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  const resp = await page.goto(`${base}/`, { waitUntil: 'load' });
  check('preview index 200', resp && resp.status() === 200);
  const meta = await page.evaluate(() => ({
    title: document.title,
    lang: document.documentElement.lang,
    theme: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
    appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
    appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
    appleTitle: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content'),
    applicationName: document.querySelector('meta[name="application-name"]')?.getAttribute('content'),
    desc: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    rootChildren: document.getElementById('root')?.childElementCount || 0,
  }));
  check('index title', meta.title === 'Read I.N.G · 读懂每一页', meta.title);
  check('index app names', meta.applicationName === 'Read I.N.G' && meta.appleTitle === 'Read I.N.G', `${meta.applicationName} / ${meta.appleTitle}`);
  check('index description brand', /^Read I\.N\.G\b/.test(meta.desc || '') && !/Readest/.test(meta.desc || ''));
  check('index lang', meta.lang === 'zh-CN', meta.lang);
  check('index theme-color', meta.theme === '#C35A3A', meta.theme);
  check('index manifest link', meta.manifest === './manifest.webmanifest', meta.manifest);
  check('index apple meta/icons', meta.appleIcon === './icons/apple-touch-icon.png' && meta.appleCapable === 'yes');
  check('index meta description', Boolean(meta.desc));
  check('app rendered #root', meta.rootChildren > 0, `${meta.rootChildren} child node(s)`);

  // Service worker registration (happens on window load)
  const reg = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { ok: false, reason: 'unsupported' };
    const r = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((res) => setTimeout(() => res(null), 8000)),
    ]);
    if (!r) return { ok: false, reason: 'timeout' };
    return { ok: true, scope: r.scope, active: Boolean(r.active), script: r.active?.scriptURL };
  });
  check('service worker registered & active', reg.ok && reg.active, reg.script || reg.reason);
  check('service worker scope', reg.scope === `${base}/`, reg.scope || '');

  // Wait for controller + caches to be populated
  await page.waitForTimeout(1500);
  const cacheInfo = await page.evaluate(async () => {
    const keys = await caches.keys();
    const out = {};
    for (const key of keys) {
      const cache = await caches.open(key);
      out[key] = (await cache.keys()).map((r) => new URL(r.url).pathname);
    }
    return { keys, out };
  });
  check('cache created', cacheInfo.keys.some((k) => k.startsWith('read-ing-shell-')), cacheInfo.keys.join(', '));
  const cachedPaths = Object.values(cacheInfo.out).flat();
  check('app shell cached (index.html)', cachedPaths.includes('/index.html'));
  check('PWA icons cached', cachedPaths.includes('/icons/icon-192.png') && cachedPaths.includes('/icons/icon-512.png'));
  check(
    'entry JS/CSS precached at install',
    cachedPaths.some((p) => p.startsWith('/assets/index-') && p.endsWith('.js')) && cachedPaths.some((p) => p.startsWith('/assets/index-') && p.endsWith('.css')),
    cachedPaths.filter((p) => p.startsWith('/assets/index-')).join(', ') || 'none',
  );
  const dictCached = cachedPaths.filter((p) => p.startsWith('/dict/freedict-en-zh/'));
  check(
    'bundled dictionary 28 JSON files precached at install',
    dictCached.length === 28 && dictCached.includes('/dict/freedict-en-zh/manifest.json') && dictCached.includes('/dict/freedict-en-zh/z.json') && dictCached.includes('/dict/freedict-en-zh/other.json'),
    `${dictCached.length} dict file(s)`,
  );

  // Reload: must be controlled by the SW and still be served fresh
  await page.reload({ waitUntil: 'load' });
  const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  check('page controlled by service worker after reload', controlled);
  check('app still renders under SW', (await page.evaluate(() => document.getElementById('root')?.childElementCount || 0)) > 0);
  await page.waitForTimeout(800);
  const cachedAfterReload = await page.evaluate(async () => {
    const keys = (await caches.keys()).filter((k) => k.startsWith('read-ing-shell-'));
    const cache = await caches.open(keys[0]);
    return (await cache.keys()).map((r) => new URL(r.url).pathname);
  });
  check(
    'runtime static assets cached (hashed JS + fonts)',
    cachedAfterReload.some((p) => p.startsWith('/assets/index-') && p.endsWith('.js')) && cachedAfterReload.some((p) => p.startsWith('/assets/') && p.endsWith('.woff2')),
    `${cachedAfterReload.filter((p) => p.startsWith('/assets/')).length} asset(s)`,
  );

  // Offline navigation: network fails -> cached shell must render
  await context.setOffline(true);
  let offlineOk = false;
  try {
    const offResp = await page.goto(`${base}/`, { waitUntil: 'load', timeout: 15000 });
    offlineOk = Boolean(offResp) && (await page.evaluate(() => document.getElementById('root')?.childElementCount || 0)) > 0;
  } catch (error) {
    console.log('offline navigation error:', String(error));
  }
  let offlineDictOk = false;
  try {
    offlineDictOk = await page.evaluate(async () => {
      const res = await fetch('./dict/freedict-en-zh/u.json');
      if (!res.ok) return false;
      const data = await res.json();
      return data?.shard === 'u' && data?.entries?.ubiquitous?.s?.[0]?.[1]?.length > 0;
    });
  } catch (error) {
    console.log('offline dictionary fetch error:', String(error));
  }
  await context.setOffline(false);
  check('offline navigation falls back to cached shell', offlineOk);
  check('offline fetch of bundled dictionary shard served by SW cache', offlineDictOk);
  check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));
  await context.close();

  // Native Capacitor shell simulation: SW must NOT register.
  // Real Android WebView exposes window.androidBridge; @capacitor/core uses it to detect platform
  // and overrides window.Capacitor.isNativePlatform() during module init, so the bridge stub is required.
  const nativeContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await nativeContext.addInitScript(() => {
    window.androidBridge = { postMessage: () => {} };
    window.Capacitor = { ...(window.Capacitor || {}), isNativePlatform: () => true, getPlatform: () => 'android' };
  });
  const nativePage = await nativeContext.newPage();
  await nativePage.goto(`${base}/`, { waitUntil: 'load' });
  await nativePage.waitForTimeout(2500);
  const nativeSw = await nativePage.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    return regs.length;
  });
  check('no SW registration inside Capacitor native shell', nativeSw === 0, `registrations=${nativeSw}`);
  await nativeContext.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.error('Failed checks:', failed.map((f) => f.name).join('; '));
  process.exit(1);
}
