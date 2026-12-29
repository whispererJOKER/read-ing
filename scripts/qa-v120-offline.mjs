import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const cacheName = `read-ing-shell-v${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`;
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4284';
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4284', '--strictPort'], { cwd: root, stdio: 'ignore' });
let browser = null;
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
};
try {
  let ready = false;
  for (let i = 0; i < 60 && preview.exitCode === null; i += 1) {
    try { const res = await fetch(`${base}/`); if (res.ok) { ready = true; break; } } catch {}
    await delay(200);
  }
  if (!ready) throw new Error('preview not ready');
  browser = await chromium.launch({ executablePath: edge, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const swResponses = [];
  page.on('response', (r) => {
    if (r.url().includes('/pdfjs/')) swResponses.push({ status: r.status(), fromSW: r.fromServiceWorker(), path: new URL(r.url()).pathname });
  });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(async (name) => {
    const names = await caches.keys();
    if (!names.includes(name)) return false;
    const cache = await caches.open(name);
    const keys = await cache.keys();
    return (
      keys.filter((k) => k.url.includes('/pdfjs/')).length >= 187 &&
      keys.some((k) => /\/assets\/pdf-[^/]+\.js$/.test(k.url))
    );
  }, cacheName, { timeout: 20000 });
  const cacheInfo = await page.evaluate(async (name) => {
    const names = await caches.keys();
    const cache = await caches.open(name);
    const keys = (await cache.keys()).map((k) => new URL(k.url).pathname);
    return {
      names,
      total: keys.length,
      pdfjs: keys.filter((k) => k.startsWith('/pdfjs/')).length,
      worker: keys.includes('/pdfjs/pdf.worker.min.mjs'),
      license: keys.includes('/pdfjs/LICENSE'),
      cmapCount: keys.filter((k) => k.startsWith('/pdfjs/cmaps/')).length,
      fontCount: keys.filter((k) => k.startsWith('/pdfjs/standard_fonts/')).length,
      pdfChunk: keys.filter((k) => /^\/assets\/pdf-.*\.js$/.test(k)),
      hasEntryJs: keys.some((k) => /^\/assets\/index-.*\.js$/.test(k)),
    };
  }, cacheName);
  check(
    'SW 安装即预缓存 PDF.js worker/CMaps/字体 与按需 PDF 代码分片',
    cacheInfo.pdfjs === 187 && cacheInfo.worker && cacheInfo.license && cacheInfo.cmapCount === 169 && cacheInfo.fontCount === 16 && cacheInfo.pdfChunk.length === 1,
    { ...cacheInfo, names: undefined },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  check('页面由 Service Worker 接管', controlled);

  await ctx.setOffline(true);
  await page.locator('[data-testid="library-file-input"]').setInputFiles(path.join(root, 'tests', 'fixtures', 'sample-multipage.pdf'));
  const card = page.locator('article.book-card').filter({ hasText: 'The Lantern Library PDF Fixture' });
  await card.waitFor({ timeout: 20000 });
  await card.locator('.book-card-cover-link').click();
  await page.locator('[data-pdf-viewer]').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('[data-pdf-canvas]')?.getAttribute('data-pdf-rendered-page') === '1', null, { timeout: 20000 });
  const sample = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-pdf-canvas]');
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let dark = 0, sampled = 0;
      for (let i = 0; i < data.length; i += 4 * 53) { if (data[i] + data[i + 1] + data[i + 2] < 690) dark += 1; sampled += 1; }
      return { page: c.getAttribute('data-pdf-rendered-page'), w: c.width, h: c.height, darkRatio: dark / sampled };
    });
  let stats = await sample();
  for (let i = 0; i < 20 && stats.darkRatio <= 0.003; i += 1) {
    await delay(150);
    stats = await sample();
  }
  check('离线（断网）状态下导入并渲染 PDF 第 1 页', stats.w > 300 && stats.darkRatio > 0.003, stats);
  await page.locator('[data-pdf-next]').click();
  await page.waitForFunction(() => document.querySelector('[data-pdf-canvas]')?.getAttribute('data-pdf-rendered-page') === '2', null, { timeout: 15000 });
  await delay(200);
  const stats2 = await sample();
  check('离线翻到第 2 页且画布非空白', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页') && stats2.darkRatio > 0.003, stats2);
  const workerResp = swResponses.filter((r) => r.path === '/pdfjs/pdf.worker.min.mjs');
  check('PDF.js worker 请求由 Service Worker 响应', workerResp.length >= 1 && workerResp.every((r) => r.fromSW && r.status === 200), workerResp);
  await ctx.close();
} catch (error) {
  check('fatal', false, String(error?.stack || error));
} finally {
  await browser?.close().catch(() => {});
  if (preview.exitCode === null) { const stopped = once(preview, 'exit'); preview.kill(); await Promise.race([stopped, delay(1500)]); }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n[qa-sw-pdf] ${results.length - failed.length}/${results.length} checks passed`);
process.exitCode = failed.length ? 1 : 0;
