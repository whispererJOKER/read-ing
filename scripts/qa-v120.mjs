// QA for Read I.N.G v1.2.0: PDF import/canvas/pager/zoom/resume, TTS state flow (mock speech), TXT regression.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const PKG_VERSION = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const APP_VERSION = `v${PKG_VERSION}`;
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4283';
const shots = path.join(root, 'docs', 'screenshots');
const fixtures = path.join(root, 'tests', 'fixtures');
const work = path.join(tmpdir(), 'opencode', 'qa-v120');
await mkdir(shots, { recursive: true });
await mkdir(work, { recursive: true });

const steps = [];
let activeStep = null;
const runtime = {
  consoleErrors: [],
  pageErrors: [],
  badResponses: [],
  failedRequests: [],
  externalRequests: [],
  pdfjsRequests: [],
  screenshots: [],
};
let currentLabel = '';

function check(name, ok, detail) {
  activeStep.checks.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
}

async function step(name, run) {
  const result = { name, checks: [] };
  steps.push(result);
  activeStep = result;
  currentLabel = name;
  console.log(`\n${name}`);
  try {
    await run();
  } catch (error) {
    result.error = String(error?.stack || error);
    console.error(result.error);
  }
  result.ok = !result.error && result.checks.every((item) => item.ok);
}

function attach(page) {
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => runtime.pageErrors.push(`[${currentLabel}] ${error}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    runtime.consoleErrors.push(`[${currentLabel}] ${msg.text()} (${msg.location().url})`);
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (url.startsWith('http://127.0.0.1') || url.startsWith('https://127.0.0.1')) {
      // navigation cancels in-flight requests while leaving pages; only record fatal ones below
      if (request.failure()?.errorText !== 'net::ERR_ABORTED') runtime.failedRequests.push(`${request.failure()?.errorText} ${url}`);
    }
  });
  page.on('response', (response) => {
    const { status, url } = { status: response.status(), url: response.url() };
    if (url.includes('/pdfjs/')) runtime.pdfjsRequests.push({ status, url });
    if (status >= 400) runtime.badResponses.push(`${status} ${url}`);
    try {
      const origin = new URL(url).origin;
      if (/^https?:/.test(url) && origin !== base) runtime.externalRequests.push(url);
    } catch {
      // ignore
    }
  });
  return page;
}

const MOCK_TTS_LOCAL = `(() => {
  const voices = [
    { voiceURI: 'mock-zh', name: 'Mock 中文（本机）', lang: 'zh-CN', localService: true, default: true },
    { voiceURI: 'mock-en', name: 'Mock English (local)', lang: 'en-US', localService: true, default: false },
  ];
  const log = { speaks: [], cancels: 0, pauses: 0, resumes: 0 };
  window.__ttsLog = log;
  class MockUtterance {
    constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; this.onend = null; this.onerror = null; this.onstart = null; }
  }
  let timer = null; let current = null; let remaining = 260; let startedAt = 0;
  function schedule() {
    if (synth.paused || !current) return;
    startedAt = Date.now();
    timer = setTimeout(() => { const u = current; current = null; timer = null; synth.speaking = false; try { u.onend && u.onend({ type: 'end' }); } catch (e) {} }, remaining);
  }
  const synth = {
    paused: false, speaking: false,
    getVoices: () => voices,
    addEventListener: () => {}, removeEventListener: () => {},
    speak(utterance) {
      const voice = utterance.voice || voices.find((v) => v.lang === utterance.lang) || voices[0];
      log.speaks.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate, voice: voice ? voice.voiceURI : null, at: Date.now() });
      current = utterance; remaining = window.__ttsMockDelay || 260; synth.speaking = true; synth.paused = false; schedule();
    },
    cancel() { log.cancels += 1; if (timer) clearTimeout(timer); timer = null; current = null; synth.speaking = false; synth.paused = false; },
    pause() { log.pauses += 1; synth.paused = true; if (timer) { clearTimeout(timer); timer = null; remaining = Math.max(60, remaining - (Date.now() - startedAt)); } },
    resume() { log.resumes += 1; synth.paused = false; schedule(); },
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: MockUtterance });
})();`;

const MOCK_TTS_EMPTY = `(() => {
  window.__ttsLog = { speaks: [], cancels: 0, pauses: 0, resumes: 0 };
  class MockUtterance { constructor(text) { this.text = text; this.onend = null; this.onerror = null; } }
  const synth = { paused: false, getVoices: () => [], speak() {}, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: MockUtterance });
})();`;

const MOCK_TTS_REMOTE = `(() => {
  const voices = [{ voiceURI: 'remote-en', name: 'Online English (remote)', lang: 'en-US', localService: false, default: true }];
  const log = { speaks: [], cancels: 0, pauses: 0, resumes: 0 };
  window.__ttsLog = log;
  class MockUtterance { constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; this.onend = null; this.onerror = null; } }
  const synth = {
    paused: false,
    getVoices: () => voices, addEventListener: () => {}, removeEventListener: () => {},
    speak(utterance) { log.speaks.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate, voice: utterance.voice ? utterance.voice.voiceURI : null }); setTimeout(() => { try { utterance.onend && utterance.onend({ type: 'end' }); } catch (e) {} }, 250); },
    cancel() { log.cancels += 1; }, pause() { log.pauses += 1; }, resume() { log.resumes += 1; },
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: MockUtterance });
})();`;

const NO_TTS = `(() => {
  try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => undefined }); } catch (e) {}
  try { Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, get: () => undefined }); } catch (e) {}
})();`;

async function shot(page, name) {
  const file = `v120-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(320);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}

function bookCard(page, title) {
  return page.locator('article.book-card').filter({ has: page.getByRole('link', { name: `阅读《${title}》`, exact: true }) });
}

async function openBook(page, title) {
  await bookCard(page, title).locator('.book-card-cover-link').click();
  await page.locator('.reader-chapter-title').waitFor();
}

async function goLibrary(page) {
  await page.locator('[data-toolbar-action="back"]').first().click();
  await page.locator('.lib-page').waitFor();
}

async function importFiles(page, files) {
  await page.locator('[data-testid="library-file-input"]').setInputFiles(files);
  await page.waitForFunction(() => !document.querySelector('.btn-import:disabled') && !document.querySelector('.lib-importing'), null, { timeout: 20000 });
}

async function toastTexts(page) {
  return (await page.locator('.toast').allInnerTexts()).join('\n');
}

async function dismissToasts(page) {
  const count = await page.locator('.toast').count();
  for (let i = 0; i < count; i += 1) {
    await page.locator('.toast .toast-close').first().click({ timeout: 1000 }).catch(() => {});
    await delay(80);
  }
}

async function canvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-pdf-canvas]');
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let sum = 0;
    let dark = 0;
    let sampled = 0;
    const stride = 4 * 53;
    for (let i = 0; i < data.length; i += stride) {
      const v = data[i] + data[i + 1] + data[i + 2];
      sum = (sum + v * ((i % 251) + 1)) % 1000000007;
      if (v < 690) dark += 1;
      sampled += 1;
    }
    return {
      width,
      height,
      cssWidth: canvas.getBoundingClientRect().width,
      cssHeight: canvas.getBoundingClientRect().height,
      checksum: sum,
      darkRatio: dark / Math.max(1, sampled),
    };
  });
}

async function waitRendered(page, pageNo, zoom) {
  await page.waitForFunction(
    ({ n, z }) => {
      const canvas = document.querySelector('[data-pdf-canvas]');
      if (!canvas) return false;
      if (canvas.getAttribute('data-pdf-rendered-page') !== String(n)) return false;
      if (z !== undefined && Math.abs(Number(canvas.getAttribute('data-pdf-rendered-zoom')) - z) > 0.001) return false;
      return true;
    },
    { n: pageNo, z: zoom },
    { timeout: 15000 },
  );
  await delay(120);
}

async function ttsLog(page) {
  return page.evaluate(() => window.__ttsLog || { speaks: [], cancels: 0, pauses: 0, resumes: 0 });
}

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4283', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
let browser = null;

try {
  let ready = false;
  for (let i = 0; i < 60 && preview.exitCode === null; i += 1) {
    try {
      const res = await fetch(`${base}/`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await delay(200);
  }
  if (!ready) throw new Error('preview server not ready');
  browser = await chromium.launch({ executablePath: edge, headless: true });

  const pdfBytes = await readFile(path.join(fixtures, 'sample-multipage.pdf'));

  // -------------------------------------------------------------------------
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  await desktop.addInitScript(MOCK_TTS_LOCAL);
  const page = attach(await desktop.newPage());
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');

  await step(`1. 书库：示例书 + 导入入口包含 PDF + 版本显示 ${APP_VERSION}`, async () => {
    check('三本示例书可见', (await page.locator('article.book-card').count()) >= 3);
    const accept = await page.locator('[data-testid="library-file-input"]').getAttribute('accept');
    check('文件选择器接受 .pdf', accept.includes('.pdf'));
    const sidebarVersion = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本行显示 Read I.N.G ${APP_VERSION}`, sidebarVersion === `Read I.N.G ${APP_VERSION} · 读懂每一页`, sidebarVersion);
    await page.locator('.side-nav a[href="#/settings"]').click();
    await page.locator('.set-about').waitFor();
    const about = await page.evaluate(() => ({
      badge: (document.querySelector('.set-about-title-row .badge')?.textContent || '').trim(),
      foot: (document.querySelector('.set-about-foot')?.textContent || '').replace(/\s+/g, ' ').trim(),
      sidebar: (document.querySelector('.sidebar-version')?.textContent || '').trim(),
    }));
    check(
      `设置页关于区版本徽标与页脚均为 ${APP_VERSION}，无旧版本残留`,
      about.badge === APP_VERSION && about.foot.startsWith(`Read I.N.G ${APP_VERSION}`) && about.sidebar.startsWith(`Read I.N.G ${APP_VERSION}`) && !JSON.stringify(about).includes('v1.1.1'),
      about,
    );
    await page.locator('.side-nav a[href="#/"]').click();
    await page.locator('.lib-page').waitFor();
    await page.waitForSelector('article.book-card');
    await dismissToasts(page);
  });

  let gbkTitle = 'gbk-book';
  await step('2. TXT 回归：GBK 中文与 UTF-8 英文导入并打开', async () => {
    const gbkBytes = new Uint8Array([
      181, 218, 210, 187, 213, 194, 32, 190, 201, 208, 197, 10, 211, 234, 194, 228, 212, 218, 194, 235, 205, 183, 201, 207,
      161, 163, 10, 10, 181, 218, 182, 254, 213, 194, 32, 185, 233, 186, 189, 10, 203, 253, 213, 210, 181, 189, 193, 203, 196,
      199, 183, 226, 208, 197, 161, 163, 10,
    ]);
    const gbkFile = path.join(work, `${gbkTitle}.txt`);
    await writeFile(gbkFile, gbkBytes);
    const utf8File = path.join(work, 'utf8-book.txt');
    await writeFile(utf8File, 'Chapter 1\nHello illuminated world.\n\nChapter 2\nSecond chapter text.', 'utf8');
    await importFiles(page, [gbkFile, utf8File]);
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length >= 5, null, { timeout: 15000 });
    check('GBK TXT 与 UTF-8 TXT 均出现在书架', (await bookCard(page, gbkTitle).count()) === 1 && (await bookCard(page, 'utf8-book').count()) === 1);
    await dismissToasts(page);

    await openBook(page, gbkTitle);
    check('GBK TXT 章节标题正确', (await page.locator('.reader-chapter-title').innerText()).includes('第一章 旧信'));
    const gbkBody = await page.locator('.reader-prose').first().innerText();
    check('GBK TXT 正文中文正常', gbkBody.includes('雨落在码头上。'), gbkBody.slice(0, 40));
    await page.locator('.reader-next-chapter').click();
    await page.waitForFunction(() => document.querySelector('.reader-chapter-title')?.textContent?.includes('第二章 归航'));
    check('GBK TXT 第二章正常', (await page.locator('.reader-prose').first().innerText()).includes('她找到了那封信。'));
    await goLibrary(page);
    await dismissToasts(page);

    await openBook(page, 'utf8-book');
    const utf8Title = await page.locator('.reader-chapter-title').innerText();
    // 英文书默认开启单词透镜（ruby <rt> 注释），去掉 rt 后核对原文
    const utf8Body = await page.locator('.reader-prose').first().evaluate((el) => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('rt').forEach((node) => node.remove());
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    });
    check('UTF-8 TXT 英文正常打开', utf8Title.includes('Chapter 1') && utf8Body.includes('Hello illuminated world.'), {
      title: utf8Title,
      body: utf8Body.slice(0, 60),
    });
    await goLibrary(page);
  });

  let pdfBookId = '';
  await step('3. 导入多页 PDF：书架封面/格式/IndexedDB 原始字节', async () => {
    const before = await page.locator('article.book-card').count();
    await importFiles(page, path.join(fixtures, 'sample-multipage.pdf'));
    const card = bookCard(page, 'The Lantern Library PDF Fixture');
    await card.waitFor({ timeout: 20000 });
    await delay(300);
    check('PDF 书卡出现且数量 +1', (await page.locator('article.book-card').count()) === before + 1);
    check('PDF 格式角标', (await card.locator('.book-format-badge').innerText()).trim() === 'PDF');
    check('PDF 生成首页封面图（data URL）', (await card.locator('img').count()) >= 1);
    pdfBookId = (await card.getAttribute('data-book-id')) || '';
    check('书卡 data-book-id 可读取', pdfBookId.length > 0);
    const href = await card.locator('.book-card-cover-link').getAttribute('href');
    check('书卡链接为 #/read/:id', Boolean(href && href.includes(`/read/${pdfBookId}`)), href);

    const db = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('readest-db');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const idb = req.result;
            const tx = idb.transaction(['books', 'pdfFiles', 'progress'], 'readonly');
            const pdfReq = tx.objectStore('pdfFiles').getAll();
            const booksReq = tx.objectStore('books').getAll();
            const progressReq = tx.objectStore('progress').getAll();
            tx.oncomplete = () => {
              const rec = pdfReq.result[0];
              const pdfBook = booksReq.result.find((b) => b.format === 'pdf');
              resolve({
                version: idb.version,
                stores: Array.from(idb.objectStoreNames),
                pdfCount: pdfReq.result.length,
                pdfSize: rec ? rec.size : 0,
                pdfByteLength: rec && rec.data ? rec.data.byteLength : 0,
                pdfHead: rec && rec.data ? Array.from(rec.data.slice(0, 5)) : [],
                book: pdfBook ? { id: pdfBook.id, format: pdfBook.format, pageCount: pdfBook.pageCount, chapters: pdfBook.chapters.length, totalWords: pdfBook.totalWords, title: pdfBook.title, hasCover: Boolean(pdfBook.coverUrl) } : null,
                progressCount: progressReq.result.length,
              });
            };
          };
        }),
    );
    check('IndexedDB 版本为 5 且含 pdfFiles / selectionAnnotations store', db.version === 5 && db.stores.includes('pdfFiles') && db.stores.includes('selectionAnnotations'), { version: db.version, stores: db.stores });
    check('仅保存 1 份原始 PDF 字节（未整册渲染入库）', db.pdfCount === 1 && db.pdfByteLength === pdfBytes.length && db.pdfSize === pdfBytes.length, {
      bytes: db.pdfByteLength,
      expected: pdfBytes.length,
      head: db.pdfHead,
    });
    check('原始 PDF 头部为 %PDF-', db.pdfHead.join(',') === '37,80,68,70,45');
    check('Book 记录：format=pdf / pageCount=4 / 无章节 / 0 字词 / 有封面', Boolean(db.book && db.book.format === 'pdf' && db.book.pageCount === 4 && db.book.chapters === 0 && db.book.totalWords === 0 && db.book.hasCover), db.book);
    await shot(page, 'library-pdf');
    await dismissToasts(page);
  });

  await step('4. PDF 阅读：画布渲染、翻页、音量键、页码跳转与扫描页', async () => {
    await bookCard(page, 'The Lantern Library PDF Fixture').locator('.book-card-cover-link').click();
    await page.locator('[data-pdf-viewer]').waitFor({ timeout: 15000 });
    await waitRendered(page, 1);
    check('PDF 工具栏与页码指示', (await page.locator('[data-pdf-page-indicator]').innerText()).replace(/\s+/g, ' ').trim() === '第 1 / 4 页');
    const p1 = await canvasStats(page);
    check('第 1 页画布尺寸有效且非空白', Boolean(p1 && p1.width > 300 && p1.height > 300 && p1.darkRatio > 0.003), p1);
    check('worker 资源经本地 /pdfjs/ 加载（200）', runtime.pdfjsRequests.some((r) => r.url.endsWith('/pdfjs/pdf.worker.min.mjs') && r.status === 200));
    await shot(page, 'pdf-page1');

    await page.locator('[data-pdf-next]').click();
    await waitRendered(page, 2);
    const p2 = await canvasStats(page);
    check('下一页 → 第 2 页且画布内容变化', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页') && p2.checksum !== p1.checksum && p2.darkRatio > 0.003);

    // 缩放
    await page.locator('[data-pdf-zoom-in]').click();
    await waitRendered(page, 2, 1.25);
    await page.locator('[data-pdf-zoom-in]').click();
    await waitRendered(page, 2, 1.5);
    const zoomed = await canvasStats(page);
    const zoomText = (await page.locator('[data-pdf-zoom-value]').innerText()).trim();
    check('放大到 150% 且画布 CSS 宽度按比例增大', zoomText === '150%' && Math.abs(zoomed.cssWidth / p2.cssWidth - 1.5) < 0.04, {
      zoomText,
      base: p2.cssWidth,
      zoomed: zoomed.cssWidth,
    });
    await shot(page, 'pdf-zoom');
    await page.locator('[data-pdf-zoom-fit]').click();
    await waitRendered(page, 2, 1);
    const refit = await canvasStats(page);
    check('适应宽度回到 100%', (await page.locator('[data-pdf-zoom-value]').innerText()).trim() === '100%' && Math.abs(refit.cssWidth - p2.cssWidth) < 2);

    // 音量键翻页（保留既有 readest:volume-key 行为）
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' } })));
    await waitRendered(page, 3);
    const p3 = await canvasStats(page);
    check('音量键 next → 第 3 页', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 3 / 4 页') && p3.checksum !== p2.checksum);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'prev' } })));
    await waitRendered(page, 2);
    check('音量键 prev → 回到第 2 页', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页'));

    // 输入页码跳到扫描页（第 4 页）
    await page.locator('[data-pdf-page-input]').fill('4');
    await page.locator('[data-pdf-page-input]').press('Enter');
    await waitRendered(page, 4);
    const p4 = await canvasStats(page);
    check('输入页码 4 → 扫描页渲染非空白且与文字页不同', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 4 / 4 页') && p4.darkRatio > 0.01 && p4.checksum !== p3.checksum, p4);
    await shot(page, 'pdf-scanned-page4');
    check('到达末页后下一页按钮禁用', await page.locator('[data-pdf-next]').isDisabled());
  });

  await step('5. 保存页码与重开恢复（含刷新深链）', async () => {
    // 回到第 2 页并等待进度落库（第 4 页 → 第 3 页 → 第 2 页）
    await page.locator('[data-pdf-prev]').click();
    await waitRendered(page, 3);
    await page.locator('[data-pdf-prev]').click();
    await waitRendered(page, 2);
    await delay(700);
    await goLibrary(page);
    const card = bookCard(page, 'The Lantern Library PDF Fixture');
    const statusText = await card.locator('.book-card-status').innerText();
    check('书架进度显示 50%', statusText.includes('50%'), statusText);

    await card.locator('.book-card-cover-link').click();
    await page.locator('[data-pdf-viewer]').waitFor();
    await waitRendered(page, 2);
    check('重新打开恢复第 2 页', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页'));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-pdf-viewer]').waitFor({ timeout: 15000 });
    await waitRendered(page, 2);
    check('深链刷新后仍恢复第 2 页', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页'));
    await goLibrary(page);
  });

  await step('6. 损坏 / 密码保护 PDF 给出可读错误且不入库', async () => {
    const before = await page.locator('article.book-card').count();
    await importFiles(page, path.join(fixtures, 'corrupt.pdf'));
    await page.waitForFunction(() => document.querySelectorAll('.toast').length > 0, null, { timeout: 10000 });
    await delay(250);
    const corruptToast = await toastTexts(page);
    check('损坏 PDF 提示可读错误', corruptToast.includes('文件已损坏') || corruptToast.includes('不是有效的 PDF'), corruptToast.slice(0, 90));
    await dismissToasts(page);

    await importFiles(page, path.join(fixtures, 'encrypted.pdf'));
    await page.waitForFunction(() => document.querySelectorAll('.toast').length > 0, null, { timeout: 10000 });
    await delay(250);
    const encryptedToast = await toastTexts(page);
    check('密码保护 PDF 提示已加密', encryptedToast.includes('已加密') && encryptedToast.includes('密码'), encryptedToast.slice(0, 90));
    await dismissToasts(page);
    check('失败导入不增加书架书籍', (await page.locator('article.book-card').count()) === before);
  });

  await step('7. TTS 中文朗读（mock 语音）：播放/暂停/继续/语速/停止/离开停止/段落高亮', async () => {
    await openBook(page, '慢读的艺术');
    await page.locator('[data-toolbar-action="tts"]').click();
    await page.locator('[data-tts-panel]').waitFor();
    check('朗读工具入口在顶栏可见（非底部）', (await page.locator('.reader-toolbar [data-toolbar-action="tts"]').count()) === 1);
    await page.waitForFunction(() => window.__ttsLog && window.__ttsLog.speaks.length >= 1, null, { timeout: 6000 });
    check('面板状态为朗读中', (await page.locator('[data-tts-panel]').getAttribute('data-tts-status')) === 'playing');
    let log = await ttsLog(page);
    const first = log.speaks[0];
    check('首次朗读使用中文语音 zh-CN 与 1× 语速', first.lang === 'zh-CN' && first.rate === 1 && first.voice === 'mock-zh', first);
    check('朗读文本块长度受控（≤90 字）', first.text.length > 0 && first.text.length <= 90, first.text.length);
    check('当前朗读段落高亮并滚动可见', (await page.locator('.reader-block.is-tts-reading').count()) === 1 && (await page.locator('[data-tts-reading="true"]').count()) === 1);
    check('高亮段落内容与朗读文本一致（开头）', (await page.locator('.reader-block.is-tts-reading .reader-prose').innerText()).replace(/\s+/g, '').includes(first.text.slice(0, 8)));
    await shot(page, 'tts-playing');

    // 暂停
    await page.locator('[data-tts-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-tts-panel]')?.getAttribute('data-tts-status') === 'paused');
    log = await ttsLog(page);
    const speaksAtPause = log.speaks.length;
    check('暂停：状态 paused 且调用 synth.pause', log.pauses >= 1, { pauses: log.pauses, status: await page.locator('[data-tts-panel]').getAttribute('data-tts-status') });
    await delay(650);
    check('暂停期间不继续朗读下一块', (await ttsLog(page)).speaks.length === speaksAtPause);

    // 继续
    await page.locator('[data-tts-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-tts-panel]')?.getAttribute('data-tts-status') === 'playing');
    log = await ttsLog(page);
    check('继续：状态 playing 且调用 synth.resume', log.resumes >= 1, { resumes: log.resumes });
    await page.waitForFunction((n) => window.__ttsLog.speaks.length > n, speaksAtPause, { timeout: 5000 });
    check('继续后自动朗读下一块', (await ttsLog(page)).speaks.length > speaksAtPause);

    // 语速 1.5×
    await page.locator('[data-tts-rate="1.5"]').click();
    check('语速按钮 1.5× 处于选中态', (await page.locator('[data-tts-rate="1.5"]').getAttribute('aria-pressed')) === 'true');
    await page.waitForFunction(() => window.__ttsLog.speaks.some((s) => s.rate === 1.5), null, { timeout: 8000 });
    check('后续朗读请求使用 1.5× 语速', (await ttsLog(page)).speaks.some((s) => s.rate === 1.5));

    // 停止
    await page.locator('[data-tts-stop]').click();
    await page.waitForFunction(() => document.querySelector('[data-tts-panel]')?.getAttribute('data-tts-status') === 'idle');
    log = await ttsLog(page);
    const cancelsAfterStop = log.cancels;
    const speaksAfterStop = log.speaks.length;
    check('停止：状态 idle、清除高亮、调用 cancel', cancelsAfterStop >= 1 && (await page.locator('.reader-block.is-tts-reading').count()) === 0);
    await delay(700);
    check('停止后不再产生新的朗读请求', (await ttsLog(page)).speaks.length === speaksAfterStop);

    // 再次开始后直接离开阅读器 → 自动停止
    await page.locator('[data-tts-toggle]').click();
    await page.waitForFunction((n) => window.__ttsLog.speaks.length > n, speaksAfterStop, { timeout: 5000 });
    await goLibrary(page);
    await delay(350);
    log = await ttsLog(page);
    const speaksAfterLeave = log.speaks.length;
    check('离开阅读器自动停止朗读', log.cancels > cancelsAfterStop, { before: cancelsAfterStop, after: log.cancels });
    await delay(700);
    check('离开后无后续朗读请求', (await ttsLog(page)).speaks.length === speaksAfterLeave);
    await dismissToasts(page);
  });

  await step('7b. TTS 章末自动续读下一章', async () => {
    await openBook(page, '纸上星空');
    await page.evaluate(() => {
      window.__ttsMockDelay = 18;
    });
    const beforeSpeaks = (await ttsLog(page)).speaks.length;
    await page.locator('[data-toolbar-action="tts"]').click();
    await page.waitForFunction(() => window.__ttsLog.speaks.length > 0, null, { timeout: 6000 });
    await page.waitForFunction(
      () => document.querySelector('.reader-toolbar-chapter')?.textContent?.includes('辑二'),
      null,
      { timeout: 15000 },
    );
    await page.waitForFunction(
      (n) => window.__ttsLog.speaks.slice(n).some((s) => s.text.includes('白天不属于诗')),
      beforeSpeaks,
      { timeout: 8000 },
    );
    const log = await ttsLog(page);
    const status = await page.locator('[data-tts-panel]').getAttribute('data-tts-status');
    const chapterTitle = await page.locator('.reader-toolbar-chapter').innerText();
    check('章末自动切到下一章并继续朗读', chapterTitle.includes('辑二') && status === 'playing' && log.speaks.some((s) => s.text.includes('白天不属于诗')), {
      chapterTitle,
      status,
      speaks: log.speaks.length,
    });
    await page.locator('[data-tts-stop]').click();
    await page.locator('[data-tts-panel] [aria-label="关闭朗读面板"]').click();
    await page.evaluate(() => {
      window.__ttsMockDelay = 260;
    });
    await goLibrary(page);
    await dismissToasts(page);
  });

  await step('8. TTS 英文朗读（en-US）', async () => {
    await openBook(page, 'The Lantern Library');
    await page.locator('[data-toolbar-action="tts"]').click();
    await page.waitForFunction(() => window.__ttsLog.speaks.some((s) => s.lang === 'en-US'), null, { timeout: 6000 });
    const log = await ttsLog(page);
    const enSpeak = [...log.speaks].reverse().find((s) => s.lang === 'en-US');
    check('英文书使用 en-US 语音', Boolean(enSpeak && enSpeak.voice === 'mock-en'), enSpeak && { lang: enSpeak.lang, voice: enSpeak.voice });
    check('英文朗读块长度受控（≤180 字符）', Boolean(enSpeak && enSpeak.text.length > 0 && enSpeak.text.length <= 180), enSpeak && enSpeak.text.length);
    await shot(page, 'tts-english');
    await page.locator('[data-tts-stop]').click();
    await goLibrary(page);
    await dismissToasts(page);
  });

  const collectRuntime = () => {
    const ext = runtime.externalRequests.filter((u) => !u.startsWith('https://example.invalid'));
    check('无外部网络请求（PDF 不加载外链/脚本、TTS 不静默联网）', ext.length === 0, ext.slice(0, 5));
    check('无页面脚本错误与 console.error', runtime.pageErrors.length === 0 && runtime.consoleErrors.length === 0, {
      pageErrors: runtime.pageErrors.slice(0, 3),
      consoleErrors: runtime.consoleErrors.slice(0, 3),
    });
    check('无 4xx/5xx 响应与失败请求', runtime.badResponses.length === 0 && runtime.failedRequests.length === 0, {
      bad: runtime.badResponses.slice(0, 5),
      failed: runtime.failedRequests.slice(0, 5),
    });
  };
  await step('9. 桌面端运行时健康（无外链请求 / 无错误）', async () => collectRuntime());
  await desktop.close();

  // -------------------------------------------------------------------------
  await step('10. 平台不支持 / 无可用语音时显示提示', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.addInitScript(NO_TTS);
    const p = attach(await ctx.newPage());
    await p.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await p.locator('.lib-page').waitFor();
    await p.waitForSelector('article.book-card');
    await openBook(p, '慢读的艺术');
    await p.locator('[data-toolbar-action="tts"]').click();
    await p.locator('[data-tts-panel]').waitFor();
    await p.locator('[data-tts-error]').waitFor({ timeout: 5000 });
    const errText = await p.locator('[data-tts-error]').innerText();
    check('无语音引擎时面板显示“无法朗读”提示', errText.includes('无法朗读') && errText.includes('不支持'), errText.replace(/\s+/g, ' ').slice(0, 80));
    check('状态为 error', (await p.locator('[data-tts-panel]').getAttribute('data-tts-status')) === 'error');
    await shot(p, 'tts-unsupported');
    await ctx.close();

    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx2.addInitScript(MOCK_TTS_EMPTY);
    const p2 = attach(await ctx2.newPage());
    await p2.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await p2.locator('.lib-page').waitFor();
    await p2.waitForSelector('article.book-card');
    await openBook(p2, '慢读的艺术');
    await p2.locator('[data-toolbar-action="tts"]').click();
    await p2.locator('[data-tts-error]').waitFor({ timeout: 6000 });
    const noVoiceText = await p2.locator('[data-tts-error]').innerText();
    check('无可用语音包时提示缺少中文语音', noVoiceText.includes('没有可用的中文语音'), noVoiceText.replace(/\s+/g, ' ').slice(0, 80));
    await shot(p2, 'tts-no-voice');
    await ctx2.close();
  });

  await step('11. 仅在线语音时明确提示（不静默使用外部语音服务）', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.addInitScript(MOCK_TTS_REMOTE);
    const p = attach(await ctx.newPage());
    await p.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await p.locator('.lib-page').waitFor();
    await p.waitForSelector('article.book-card');
    await openBook(p, 'The Lantern Library');
    await p.locator('[data-toolbar-action="tts"]').click();
    await p.locator('[data-tts-notice]').waitFor({ timeout: 6000 });
    const notice = await p.locator('[data-tts-notice]').innerText();
    check('使用在线语音时面板显著提示可能联网', notice.includes('在线语音') && notice.includes('联网'), notice.replace(/\s+/g, ' ').slice(0, 80));
    await p.locator('[data-tts-stop]').click();
    await ctx.close();
  });

  // -------------------------------------------------------------------------
  await step('12. 移动端（390×844）：PDF 与朗读面板不破版', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.addInitScript(MOCK_TTS_LOCAL);
    const p = attach(await ctx.newPage());
    await p.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await p.locator('.lib-page').waitFor();
    await p.waitForSelector('article.book-card');
    await importFiles(p, path.join(fixtures, 'sample-multipage.pdf'));
    await bookCard(p, 'The Lantern Library PDF Fixture').waitFor({ timeout: 20000 });
    await dismissToasts(p);
    await bookCard(p, 'The Lantern Library PDF Fixture').locator('.book-card-cover-link').click();
    await p.locator('[data-pdf-viewer]').waitFor();
    await waitRendered(p, 1);
    const layout = await p.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pager: document.querySelector('[data-pdf-pager]')?.getBoundingClientRect().toJSON(),
      canvas: document.querySelector('[data-pdf-canvas]')?.getBoundingClientRect().toJSON(),
      viewportH: window.innerHeight,
    }));
    check('移动端 PDF 无页面级横向溢出', layout.scrollWidth <= layout.innerWidth + 1, { scrollWidth: layout.scrollWidth, innerWidth: layout.innerWidth });
    check('移动端翻页栏在可视区域内', Boolean(layout.pager && layout.pager.bottom <= layout.viewportH + 1 && layout.pager.left >= 0 && layout.pager.right <= layout.innerWidth + 1), layout.pager);
    check('移动端页面按宽度适配（画布不超过视口）', Boolean(layout.canvas && layout.canvas.width <= layout.innerWidth && layout.canvas.height > 200), layout.canvas);
    await shot(p, 'mobile-pdf');
    await p.locator('[data-pdf-next]').tap();
    await waitRendered(p, 2);
    check('移动端点击下一页生效', (await p.locator('[data-pdf-page-indicator]').innerText()).includes('第 2 / 4 页'));
    await p.locator('[data-toolbar-action="back"]').first().tap();
    await p.locator('.lib-page').waitFor();

    await openBook(p, '慢读的艺术');
    const mobileToolbar = await p.evaluate(() => {
      const titles = document.querySelector('.reader-toolbar-titles')?.getBoundingClientRect();
      const btns = Array.from(document.querySelectorAll('[data-reader-toolbar] .reader-tool-btn')).map((b) => b.getBoundingClientRect());
      return {
        titleWidth: titles ? Math.round(titles.width) : 0,
        buttons: btns.length,
        out: btns.filter((r) => r.left < -1 || r.right > window.innerWidth + 1 || r.width < 28 || r.height < 28).length,
      };
    });
    check('移动端阅读器顶栏：章节标题可见且全部按钮在视口内', mobileToolbar.titleWidth > 30 && mobileToolbar.buttons === 8 && mobileToolbar.out === 0, mobileToolbar);
    await p.locator('[data-toolbar-action="tts"]').tap();
    await p.locator('[data-tts-panel]').waitFor();
    await p.waitForFunction(() => window.__ttsLog && window.__ttsLog.speaks.length >= 1, null, { timeout: 6000 });
    const panelBox = await p.locator('[data-tts-panel]').boundingBox();
    check('移动端朗读面板位于顶栏下方且不超出视口', Boolean(panelBox && panelBox.x >= 0 && panelBox.x + panelBox.width <= 390 + 1 && panelBox.y < 200 && panelBox.y + panelBox.height <= 844), panelBox);
    check('移动端朗读入口在顶栏可见', (await p.locator('.reader-toolbar [data-toolbar-action="tts"]').count()) === 1);
    await shot(p, 'mobile-tts');
    await p.locator('[data-tts-stop]').tap();
    await p.locator('[data-tts-panel] [aria-label="关闭朗读面板"]').tap();
    check('关闭面板后不占用底部（面板已关闭）', (await p.locator('[data-tts-panel]').count()) === 0);
    await ctx.close();
  });

  // -------------------------------------------------------------------------
  await step('13. 最终运行时健康检查', async () => {
    collectRuntime();
  });
} catch (error) {
  console.error('[qa-v120] fatal:', error);
  steps.push({ name: 'fatal', ok: false, error: String(error?.stack || error), checks: [] });
} finally {
  await browser?.close().catch(() => {});
  if (preview.exitCode === null) {
    const stopped = once(preview, 'exit');
    preview.kill();
    await Promise.race([stopped, delay(1500)]);
  }
}

const failed = steps.filter((s) => !s.ok);
const totalChecks = steps.reduce((sum, s) => sum + s.checks.length, 0);
const passedChecks = steps.reduce((sum, s) => sum + s.checks.filter((c) => c.ok).length, 0);
const summary = {
  generatedAt: new Date().toISOString(),
  base,
  totalChecks,
  passedChecks,
  failedChecks: totalChecks - passedChecks,
  screenshots: runtime.screenshots,
  pdfjsRequests: [...new Set(runtime.pdfjsRequests.map((r) => `${r.status} ${new URL(r.url).pathname}`))],
  steps: steps.map((s) => ({ name: s.name, ok: s.ok, error: s.error, checks: s.checks })),
};
await writeFile(path.join(work, 'qa-v120-result.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(`\n[qa-v120] ${passedChecks}/${totalChecks} checks passed, ${failed.length} failed step(s)`);
if (failed.length > 0) {
  for (const f of failed) console.log(`  FAILED: ${f.name}${f.error ? ` — ${f.error.split('\n')[0]}` : ''}`);
  process.exitCode = 1;
}
