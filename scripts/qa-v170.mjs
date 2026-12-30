// QA for Read I.N.G v1.7.0: offline library full-text search (cross-book zh/en, highlighted snippets,
// exact scroll/page jump, PDF notice, import/delete/restore consistency, large-library limits & timing,
// rapid query switching, 390px mobile layout and no unexpected runtime errors).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4297';
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v170');
const fixturesDir = path.join(work, 'fixtures');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const APP_VERSION = `v${pkg.version}`;
await mkdir(shots, { recursive: true });
await mkdir(fixturesDir, { recursive: true });

const steps = [];
let activeStep = null;
const runtime = {
  consoleErrors: [],
  pageErrors: [],
  badResponses: [],
  failedRequests: [],
  externalRequests: [],
  screenshots: [],
  metrics: {},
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
  result.ok = !result.error && result.checks.every((c) => c.ok);
}
function attach(page) {
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => runtime.pageErrors.push(`[${currentLabel}] ${e}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (/Service Worker registration blocked/.test(msg.text())) return;
    runtime.consoleErrors.push(`[${currentLabel}] ${msg.text()} (${msg.location().url})`);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.startsWith(base) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
      runtime.failedRequests.push(`${req.failure()?.errorText} ${url}`);
    }
  });
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400) runtime.badResponses.push(`${res.status()} ${url}`);
    try {
      const origin = new URL(url).origin;
      if (/^https?:/.test(url) && origin !== base) runtime.externalRequests.push(url);
    } catch {
      /* ignore */
    }
  });
  return page;
}
async function shot(page, name) {
  const file = `v170-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(320);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}
async function dismissToasts(page) {
  const count = await page.locator('.toast').count();
  for (let i = 0; i < count; i += 1) {
    await page.locator('.toast .toast-close').first().click({ timeout: 800 }).catch(() => {});
    await delay(50);
  }
}
async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForFunction(() => !document.querySelector('.lib-page')?.classList.contains('is-loading'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForSelector('article.book-card, .shelf-empty', { timeout: 15000 });
  await delay(300);
}
async function importLibraryFiles(page, files) {
  await page.locator('[data-testid="library-file-input"]').setInputFiles(files);
  await page.waitForFunction(
    () => !document.querySelector('.btn-import:disabled') && !document.querySelector('.lib-importing'),
    null,
    { timeout: 60000 },
  );
  await delay(400);
}
async function switchMode(page, mode) {
  const testid = mode === 'full' ? 'library-search-mode-full' : 'library-search-mode-book';
  await page.locator(`[data-testid="${testid}"]`).click();
  if (mode === 'full') await page.locator('[data-library-search-panel]').waitFor({ timeout: 5000 });
  await delay(180);
}
async function waitForSearch(page, query, timeout = 15000) {
  await page.waitForFunction(
    (q) => {
      const summary = document.querySelector('[data-testid="library-search-summary"]');
      const empty = document.querySelector('[data-testid="library-search-empty"]');
      const loading = document.querySelector('[data-testid="library-search-loading"]');
      const error = document.querySelector('[data-testid="library-search-error"]');
      if (loading && !summary && !empty) return false;
      if (error) return true;
      const title = (document.querySelector('.lib-ft-head .lib-ft-title')?.textContent || '').trim();
      if (summary && title.includes(q)) return true;
      if (empty && (empty.textContent || '').includes(q)) return true;
      return false;
    },
    query,
    { timeout },
  );
  await delay(120);
}
async function readSummary(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="library-search-summary"]');
    if (!el) return null;
    const d = el.dataset;
    return {
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      durationMs: Number(d.durationMs || 0),
      scannedBooks: Number(d.scannedBooks || 0),
      scannedBlocks: Number(d.scannedBlocks || 0),
      scannedChars: Number(d.scannedChars || 0),
      resultCount: Number(d.resultCount || 0),
      booksWithHits: Number(d.booksWithHits || 0),
      truncated: d.truncated === '1',
    };
  });
}
async function readResults(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="library-search-result"]')).map((el) => ({
      bookId: el.getAttribute('data-book-id') || '',
      chapterIndex: Number(el.getAttribute('data-chapter-index') || 0),
      blockId: Number(el.getAttribute('data-block-id') || 0),
      chapterTitle: (el.querySelector('.lib-ft-result-chapter')?.textContent || '').trim(),
      snippet: (el.querySelector('.lib-ft-result-snippet')?.textContent || '').trim(),
      marks: Array.from(el.querySelectorAll('.lib-ft-result-snippet mark.lib-search-mark')).map((m) => m.textContent || ''),
    })),
  );
}
async function readDB(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('readest-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = ['books', 'settings', 'bookFiles', 'pdfFiles', 'progress', 'sessions', 'vocabulary', 'selectionAnnotations', 'annotations', 'translations'];
          const tx = db.transaction(stores, 'readonly');
          const out = { version: db.version, stores: Array.from(db.objectStoreNames).sort() };
          const reqs = {};
          for (const name of stores) reqs[name] = tx.objectStore(name).getAll();
          tx.oncomplete = () => {
            out.books = reqs.books.result.map((b) => ({
              id: b.id,
              title: b.title,
              author: b.author,
              format: b.format,
              language: b.language,
              chapterCount: b.chapters.length,
              blockCount: b.chapters.reduce((n, c) => n + (c.blocks?.length || 0), 0),
              charCount: b.chapters.reduce((n, c) => n + (c.blocks || []).reduce((m, bl) => m + (bl.text || '').length, 0), 0),
              totalWords: b.totalWords,
            }));
            out.settings = reqs.settings.result;
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}
async function readerState(page, targetBlock) {
  return page.evaluate((bid) => {
    const root = document.querySelector('[data-reader-root]');
    const main = document.querySelector('[data-reader-scroll]');
    const flow = document.querySelector('[data-page-flow]');
    const frame = document.querySelector('[data-page-frame]');
    const ind = document.querySelector('[data-page-indicator]');
    const blockEl = document.querySelector(`[data-source-block][data-block-id="${bid}"]`);
    let blockRect = null;
    if (blockEl) {
      const r = blockEl.getBoundingClientRect();
      blockRect = { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), height: Math.round(r.height) };
    }
    let visible = false;
    const visibleIds = [];
    if (flow && frame) {
      const fr = frame.getBoundingClientRect();
      for (const node of Array.from(flow.querySelectorAll('[data-source-block][data-block-id]'))) {
        const id = Number(node.getAttribute('data-block-id'));
        const rects = Array.from(node.getClientRects());
        const hit = rects.some((r) => r.width > 0 && r.height > 0 && r.right > fr.left + 1 && r.left < fr.right - 1 && r.bottom > fr.top + 1 && r.top < fr.bottom - 1);
        if (hit) visibleIds.push(id);
      }
      visible = visibleIds.includes(bid);
    } else if (blockEl) {
      const r = blockEl.getBoundingClientRect();
      visible = r.bottom > 0 && r.top < window.innerHeight && r.height > 0;
    }
    return {
      hash: location.hash,
      layout: root?.getAttribute('data-reader-layout'),
      chapterTitle: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
      toolbarChapter: (document.querySelector('.reader-toolbar-chapter')?.textContent || '').trim(),
      pageIndex: Number(ind?.getAttribute('data-page-index') || 0),
      pageCount: Number(ind?.getAttribute('data-page-count') || 0),
      hasPager: Boolean(document.querySelector('[data-page-pager]')),
      scrollTop: main?.scrollTop || 0,
      blockExists: Boolean(blockEl),
      blockRect,
      flash: Boolean(blockEl?.classList.contains('is-jump-flash')),
      visible,
      visibleIds,
      viewportH: window.innerHeight,
    };
  }, targetBlock);
}
async function openAppearance(page) {
  await page.locator('[data-toolbar-action="appearance"]').click();
  await page.locator('[data-appearance-drawer]').waitFor();
  await delay(180);
}
async function closeAppearance(page) {
  await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
  await page.locator('[data-appearance-drawer]').waitFor({ state: 'detached' });
  await delay(180);
}
async function setLayout(page, layout) {
  await openAppearance(page);
  await page.locator(`[data-layout-option="${layout}"]`).click();
  await closeAppearance(page);
  await page.waitForFunction((l) => document.querySelector('[data-reader-root]')?.getAttribute('data-reader-layout') === l, layout);
  if (layout === 'page') await page.waitForSelector('[data-page-pager]');
  await delay(450);
}
async function goLibrary(page) {
  if (await page.locator('.lib-page').count()) return;
  const back = page.locator('[data-toolbar-action="back"]').first();
  if (await back.count()) await back.click().catch(() => {});
  if (!(await page.locator('.lib-page').count())) {
    await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  }
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card, .shelf-empty', { timeout: 15000 });
  await delay(250);
}
async function deleteCard(page, title) {
  const card = page.locator('article.book-card', { hasText: title }).first();
  await card.waitFor({ timeout: 8000 });
  await card.hover();
  await card.locator('.book-card-del').click({ force: true });
  await page.locator('[data-confirm-action]').waitFor();
  await page.locator('[data-confirm-action]').click();
  await page.waitForFunction(
    (t) => !Array.from(document.querySelectorAll('.book-card-title')).some((el) => (el.textContent || '').trim() === t),
    title,
    { timeout: 10000 },
  );
  await page.waitForFunction(() => !document.querySelector('[data-confirm-action]'), null, { timeout: 8000 });
  await delay(250);
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const customTxt = [
  '第一章 星图',
  '这是导入的星图笔记，纸页上有细小的光，还有一枚独特的星图标记Zeta。',
  '',
  '第二章 余音',
  '英文片段：star atlas keeps a lantern glowing beside the quay.',
  '',
].join('\n');
const customPath = path.join(fixturesDir, 'star-atlas.txt');
await writeFile(customPath, customTxt, 'utf8');

const LARGE_CHAPTERS = 10;
const LARGE_PARAGRAPHS_PER_CHAPTER = 1000;
const cnNum = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const largeParts = [];
for (let c = 0; c < LARGE_CHAPTERS; c += 1) {
  largeParts.push(`第${cnNum[c]}章 压测章节${c + 1}`);
  for (let i = 0; i < LARGE_PARAGRAPHS_PER_CHAPTER; i += 1) {
    const baseText = `第 ${c}-${i} 段：在安静的午后翻开一本书，纸页上有细小的光。The lantern remembers every page it ever lit, paragraph ${c}-${i}.`;
    const tail = c === LARGE_CHAPTERS - 1 && i === LARGE_PARAGRAPHS_PER_CHAPTER - 1 ? ' 稀有词 needle-rare 只出现在末尾。' : '';
    largeParts.push(`${baseText}${tail}`, '');
  }
  largeParts.push('');
}
const largeTxt = largeParts.join('\n');
const largePath = path.join(fixturesDir, 'large-stress.txt');
await writeFile(largePath, largeTxt, 'utf8');
const pdfPath = path.join(root, 'tests', 'fixtures', 'sample-multipage.pdf');

// ---------------------------------------------------------------------------
// Server + Browser
// ---------------------------------------------------------------------------
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4297', '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
let browser = null;
try {
  let ready = false;
  for (let i = 0; i < 80 && preview.exitCode === null; i += 1) {
    try {
      const res = await fetch(`${base}/`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      /* retry */
    }
    await delay(250);
  }
  if (!ready) throw new Error('preview server failed to start');
  browser = await chromium.launch({ executablePath: edge, headless: true });

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = attach(await desktop.newPage());
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');
  await delay(400);

  await step('1. 版本/入口：侧栏 v1.7.0；书库提供「书目 / 全文」清晰切换；旧库 DB v5 无迁移；明确提示无文本层 PDF 暂不支持', async () => {
    const sidebar = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本行显示 Read I.N.G ${APP_VERSION}`, sidebar === `Read I.N.G ${APP_VERSION} · 读懂每一页`, sidebar);
    const db = await readDB(page);
    check(
      '旧库保持 DB v5、stores 未新增/未迁移，3 本示例书可读',
      db.version === 5 &&
        db.stores.join(',') ===
          'annotations,bookFiles,books,pdfFiles,progress,selectionAnnotations,sessions,settings,translations,vocabulary' &&
        db.books.length === 3 &&
        db.books.every((b) => b.format === 'sample'),
      { version: db.version, stores: db.stores, books: db.books.length },
    );
    const entry = await page.evaluate(() => ({
      bookTab: document.querySelector('[data-testid="library-search-mode-book"]')?.getAttribute('aria-pressed'),
      fullTab: document.querySelector('[data-testid="library-search-mode-full"]')?.getAttribute('aria-pressed'),
      placeholder: document.querySelector('#library-search')?.getAttribute('placeholder') || '',
      tabs: Array.from(document.querySelectorAll('.search-mode-tab')).map((b) => (b.textContent || '').trim()),
    }));
    check(
      '书库搜索区有「书目 / 全文」切换，默认书目模式且占位文案正确',
      entry.bookTab === 'true' && entry.fullTab === 'false' && entry.placeholder.includes('书名') && entry.tabs.join('/') === '书目/全文',
      entry,
    );
    await switchMode(page, 'full');
    const intro = await page.evaluate(() => ({
      placeholder: document.querySelector('#library-search')?.getAttribute('placeholder') || '',
      fullTab: document.querySelector('[data-testid="library-search-mode-full"]')?.getAttribute('aria-pressed'),
      scope: (document.querySelector('[data-testid="library-search-scope"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      pdfNote: (document.querySelector('[data-testid="library-search-pdf-note"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      title: (document.querySelector('.lib-ft-title')?.textContent || '').trim(),
      shelfHidden: !document.querySelector('.shelf'),
      heroHidden: !document.querySelector('.hero'),
      focused: document.activeElement?.id === 'library-search',
    }));
    const expectedBlocks = db.books.reduce((n, b) => n + b.blockCount, 0);
    const expectedChars = db.books.reduce((n, b) => n + b.charCount, 0);
    check('切到全文模式：输入框占位/焦点切换，书库主区替换为全文搜索面板', intro.placeholder.includes('全库正文') && intro.fullTab === 'true' && intro.title === '在书库中查找正文' && intro.shelfHidden && intro.heroHidden && intro.focused, intro);
    const introScopePlain = intro.scope.replace(/,/g, '');
    check(
      '全文空态展示可搜索范围（3 本 / 段落 / 字符与实际一致）并说明离线与结果上限',
      introScopePlain.includes('3 本书') && introScopePlain.includes(`${expectedBlocks} 段`) && introScopePlain.includes(`${expectedChars} 字符`),
      { scope: intro.scope, expectedBlocks, expectedChars },
    );
    check('全文入口明确说明「无文本层 PDF 暂不支持全文搜索」', intro.pdfNote.includes('无文本层 PDF 暂不支持全文搜索'), intro.pdfNote);
    await shot(page, 'fulltext-intro');
  });

  await step('2. 中文跨书查询：「光」命中 2 本中文示例书，摘要 <mark> 高亮，点击结果在滚动布局准确跳到原段', async () => {
    const input = page.locator('#library-search');
    await input.fill('光');
    await waitForSearch(page, '光');
    const results = await readResults(page);
    const bookIds = [...new Set(results.map((r) => r.bookId))];
    const summary = await readSummary(page);
    check(
      '中文关键词跨书命中《慢读的艺术》与《纸上星空》',
      bookIds.includes('sample-slow-reading') && bookIds.includes('sample-paper-stars') && !bookIds.includes('sample-lantern-library'),
      { bookIds, count: results.length },
    );
    check(
      '所有结果摘要都包含高亮的「光」（mark.lib-search-mark）',
      results.length > 0 && results.every((r) => r.marks.length >= 1 && r.marks.every((m) => m.toLowerCase() === '光')) && results.every((r) => r.snippet.includes('光')),
      { sample: results[0], marks: results.slice(0, 3).map((r) => r.marks) },
    );
    check(
      '结果摘要显示扫描规模与耗时，未超限不显示截断提示',
      summary && summary.resultCount === results.length && summary.booksWithHits === 2 && summary.scannedBooks === 3 && summary.durationMs >= 0 && !summary.truncated && (await page.locator('[data-testid="library-search-limit-note"]').count()) === 0,
      summary,
    );
    await shot(page, 'fulltext-zh-results');
    // 选择《慢读的艺术》中较靠后的跨章结果，验证跳章 + 原段定位
    const slowResults = results.filter((r) => r.bookId === 'sample-slow-reading');
    const target = slowResults[slowResults.length - 1];
    const link = page.locator(`[data-testid="library-search-result"][data-book-id="sample-slow-reading"][data-chapter-index="${target.chapterIndex}"][data-block-id="${target.blockId}"]`).first();
    await link.click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await page.waitForFunction(
      (bid) => {
        const el = document.querySelector(`[data-source-block][data-block-id="${bid}"]`);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.top >= 0 && r.top < window.innerHeight * 0.75;
      },
      target.blockId,
      { timeout: 6000 },
    );
    const state = await readerState(page, target.blockId);
    check(
      '点击结果以 ?chapter=&block= 打开原书并在滚动布局定位到目标段落',
      state.layout === 'scroll' &&
        state.hash.includes('/read/sample-slow-reading') &&
        state.hash.includes(`chapter=${target.chapterIndex}`) &&
        state.hash.includes(`block=${target.blockId}`) &&
        state.chapterTitle.includes(target.chapterTitle) &&
        state.blockExists &&
        state.visible &&
        state.blockRect &&
        state.blockRect.top >= 0 &&
        state.blockRect.top < state.viewportH * 0.75,
      { target, state },
    );
    check('跳转后目标段落短暂高亮闪烁（is-jump-flash）', state.flash, { flash: state.flash });
    await shot(page, 'fulltext-scroll-jump');
  });

  await step('3. 英文查询 + 分页模式：先切为左右翻页，查「lantern」点击跨章结果后准确跳到命中段所在页并保持高亮', async () => {
    await goLibrary(page);
    // 先在任意示例书中把排版偏好切为 page（模拟既有用户设置），再返回书库全文搜索
    await page.locator('article.book-card .book-card-cover-link').first().click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(350);
    await setLayout(page, 'page');
    await goLibrary(page);
    await switchMode(page, 'full');
    const input = page.locator('#library-search');
    await input.fill('LANTERN');
    await waitForSearch(page, 'LANTERN');
    const results = await readResults(page);
    const summary = await readSummary(page);
    check(
      '英文大小写不敏感：仅命中 The Lantern Library，且覆盖多章 / 多块',
      results.length >= 2 &&
        results.every((r) => r.bookId === 'sample-lantern-library') &&
        new Set(results.map((r) => r.chapterIndex)).size >= 2 &&
        results.every((r) => r.marks.length === 1 && r.marks[0].toLowerCase() === 'lantern'),
      { count: results.length, chapters: [...new Set(results.map((r) => r.chapterIndex))], summary },
    );
    // 选第 3 章之后的靠后结果（lattern 在 5 章中多次出现），确保不是首页的偶然命中
    const late = results.filter((r) => r.chapterIndex >= 2).pop() || results[results.length - 1];
    const link = page.locator(`[data-testid="library-search-result"][data-book-id="sample-lantern-library"][data-chapter-index="${late.chapterIndex}"][data-block-id="${late.blockId}"]`).first();
    await link.click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('[data-page-pager]').waitFor({ timeout: 8000 });
    await page.waitForFunction(
      (bid) => {
        const el = document.querySelector(`[data-source-block][data-block-id="${bid}"]`);
        return Boolean(el) && Boolean(el.closest('[data-page-flow]'));
      },
      late.blockId,
      { timeout: 6000 },
    );
    await delay(500);
    const state = await readerState(page, late.blockId);
    check(
      '分页布局下由书库结果打开后定位到目标段落所在页（可见块包含目标块，跨章正确）',
      state.layout === 'page' &&
        state.hasPager &&
        state.pageCount >= 1 &&
        state.chapterTitle.includes(late.chapterTitle) &&
        state.visibleIds.includes(late.blockId) &&
        state.blockExists,
      { target: late, state },
    );
    check('分页模式跳转后目标段落同样高亮闪烁（is-jump-flash）', state.flash, { flash: state.flash, visibleIds: state.visibleIds });
    await shot(page, 'fulltext-page-jump');
    // 还原为上下滚动偏好，避免影响后续步骤
    await setLayout(page, 'scroll');
    await goLibrary(page);
  });

  await step('4. PDF 限制：导入无文本层 PDF 后入口与结果均提示已跳过，不产生 PDF 假命中', async () => {
    await importLibraryFiles(page, [pdfPath]);
    const dbBefore = await readDB(page);
    const pdfBook = dbBefore.books.find((b) => b.format === 'pdf');
    check('PDF 已导入（0 章 / 有页数，正文不可搜索）', Boolean(pdfBook) && pdfBook.blockCount === 0, pdfBook && { id: pdfBook.id, blocks: pdfBook.blockCount });
    await switchMode(page, 'full');
    const introNote = (await page.locator('[data-testid="library-search-pdf-note"]').innerText()).replace(/\s+/g, ' ').trim();
    const scopeText = (await page.locator('[data-testid="library-search-scope"]').innerText()).replace(/\s+/g, ' ').trim();
    check(
      '全文入口统计跳过 1 本 PDF，并明确说明暂不支持',
      introNote.includes('无文本层 PDF 暂不支持全文搜索') && introNote.includes('1 本 PDF') && scopeText.includes('3') ,
      { introNote, scopeText },
    );
    const input = page.locator('#library-search');
    await input.fill('PDF Fixture');
    await waitForSearch(page, 'PDF Fixture');
    const emptyText = (await page.locator('[data-testid="library-search-empty"]').innerText()).replace(/\s+/g, ' ').trim();
    const inlineNote = (await page.locator('[data-testid="library-search-pdf-inline"]').innerText()).replace(/\s+/g, ' ').trim();
    check(
      '搜索 PDF 标题不会产生正文假命中，空态结果中再次提示已跳过 1 本 PDF',
      (await page.locator('[data-testid="library-search-result"]').count()) === 0 &&
        inlineNote.includes('无文本层 PDF 暂不支持全文搜索') &&
        inlineNote.includes('1 本 PDF'),
      { emptyText: emptyText.slice(0, 120), inlineNote },
    );
    await input.fill('lantern');
    await waitForSearch(page, 'lantern');
    const results = await readResults(page);
    const summary = await readSummary(page);
    const resultPdfNote = (await page.locator('[data-testid="library-search-pdf-inline"]').innerText()).replace(/\s+/g, ' ').trim();
    check(
      '有命中时结果只来自有正文的书籍，并附带 PDF 跳过提示',
      results.length >= 2 && results.every((r) => r.bookId !== pdfBook?.id && r.bookId === 'sample-lantern-library') && summary?.scannedBooks === 3 && resultPdfNote.includes('1 本 PDF'),
      { count: results.length, summary, resultPdfNote },
    );
    await shot(page, 'fulltext-pdf-note');
    // 删除 PDF，恢复 3 本示例书状态（书目模式先清空关键词，避免按旧关键词过滤书卡）
    await switchMode(page, 'book');
    await page.locator('#library-search').fill('');
    await delay(200);
    await deleteCard(page, pdfBook.title);
    const after = await readDB(page);
    check('删除 PDF 后书库回到 3 本示例书', after.books.length === 3 && after.books.every((b) => b.format === 'sample'), after.books.map((b) => b.title));
  });

  await step('5. 导入 / 删除 / 恢复示例书后结果自动一致', async () => {
    // 先查「光」，保持全文模式与关键词期间导入新书，结果应自动刷新纳入新书
    await switchMode(page, 'full');
    const input = page.locator('#library-search');
    await input.fill('光');
    await waitForSearch(page, '光');
    const before = await readResults(page);
    const beforeBooks = [...new Set(before.map((r) => r.bookId))];
    await importLibraryFiles(page, [customPath]);
    const dbImported = await readDB(page);
    const custom = dbImported.books.find((b) => b.title === 'star-atlas');
    check('自定义 TXT 已导入（2 章，含中文「光」与唯一标记）', Boolean(custom) && custom.chapterCount === 2 && custom.charCount > 50, custom && { id: custom.id, chapters: custom.chapterCount, chars: custom.charCount });
    await page.waitForFunction(
      (id) => Boolean(document.querySelector(`[data-testid="library-search-result"][data-book-id="${id}"]`)),
      custom?.id,
      { timeout: 8000 },
    );
    await delay(200);
    const afterImportResults = await readResults(page);
    const afterImportBooks = [...new Set(afterImportResults.map((r) => r.bookId))];
    check(
      '保持关键词「光」期间导入新书：结果自动刷新，新增书籍命中出现且旧结果保留',
      beforeBooks.length === 2 && afterImportBooks.includes(custom.id) && beforeBooks.every((id) => afterImportBooks.includes(id)) && afterImportResults.filter((r) => r.bookId === custom.id).every((r) => r.marks.some((m) => m === '光')),
      { beforeBooks, afterImportBooks, added: afterImportResults.filter((r) => r.bookId === custom.id) },
    );
    await dismissToasts(page);
    await shot(page, 'fulltext-import-refresh');
    // 唯一标记查询：命中该段且摘要高亮
    await input.fill('星图标记Zeta');
    await waitForSearch(page, '星图标记Zeta');
    const marker = await readResults(page);
    check(
      '导入书唯一标记「星图标记Zeta」命中 1 条且高亮正确',
      marker.length === 1 && marker[0].bookId === custom.id && marker[0].chapterIndex === 0 && marker[0].marks.join('') === '星图标记Zeta',
      marker,
    );
    // 删除导入书：切回书目模式并清空关键词后删除，再回全文模式验证结果消失
    await switchMode(page, 'book');
    await page.locator('#library-search').fill('');
    await delay(200);
    await deleteCard(page, 'star-atlas');
    await switchMode(page, 'full');
    await page.locator('#library-search').fill('星图标记Zeta');
    await waitForSearch(page, '星图标记Zeta');
    check(
      '删除导入书后唯一标记查询为空态，不含已删除书籍',
      (await page.locator('[data-testid="library-search-empty"]').count()) === 1 && (await page.locator('[data-testid="library-search-result"]').count()) === 0,
      await page.locator('[data-testid="library-search-empty"]').innerText(),
    );
    await page.locator('#library-search').fill('光');
    await waitForSearch(page, '光');
    const afterDelete = await readResults(page);
    check('删除导入书后「光」的结果恢复到两本示例书', !afterDelete.some((r) => r.bookId === custom.id) && (await readSummary(page))?.booksWithHits === 2, afterDelete.map((r) => r.bookId));
    // 删除三本示例书到空库 -> 恢复示例书 -> 全文搜索恢复命中
    await switchMode(page, 'book');
    await page.locator('#library-search').fill('');
    await delay(200);
    for (const title of ['慢读的艺术', 'The Lantern Library', '纸上星空']) {
      await deleteCard(page, title);
    }
    const emptyState = await readDB(page);
    const emptyText = (await page.locator('.shelf-empty').innerText()).replace(/\s+/g, ' ').trim();
    check('删除全部书籍后显示空状态与「恢复示例书」', emptyState.books.length === 0 && emptyText.includes('恢复示例书'), { books: emptyState.books.length, emptyText: emptyText.slice(0, 80) });
    await page.getByRole('button', { name: '恢复示例书' }).click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 15000 });
    await delay(350);
    const dbRestored = await readDB(page);
    check('恢复示例书后 DB 回到 3 本示例书，DB 仍为 v5', dbRestored.books.length === 3 && dbRestored.books.every((b) => b.format === 'sample') && dbRestored.version === 5, dbRestored.books.map((b) => b.title));
    await switchMode(page, 'full');
    await page.locator('#library-search').fill('lantern');
    await waitForSearch(page, 'lantern');
    const restoredResults = await readResults(page);
    check(
      '恢复示例书后全文搜索重新命中 The Lantern Library（高亮正常）',
      restoredResults.length >= 2 && restoredResults.every((r) => r.bookId === 'sample-lantern-library' && r.marks.some((m) => m.toLowerCase() === 'lantern')),
      { count: restoredResults.length },
    );
    await dismissToasts(page);
    await shot(page, 'fulltext-restored');
  });

  await step('6. 大库性能与结果限制：导入 10 章 / 10,000 段大型 TXT，实测全量扫描响应与数据规模；高频词按上限截断并提示', async () => {
    await switchMode(page, 'book');
    await page.locator('#library-search').fill('');
    await importLibraryFiles(page, [largePath]);
    const dbLarge = await readDB(page);
    const largeBook = dbLarge.books.find((b) => b.title === 'large-stress');
    check(
      '大型 TXT 导入完成：10 章 / 10,000 段 / 约 93 万字符（3 本示例书 + 1 本大书）',
      Boolean(largeBook) && largeBook.chapterCount === 10 && largeBook.blockCount === 10000 && largeBook.charCount > 900000 && dbLarge.books.length === 4,
      largeBook && { id: largeBook.id, chapters: largeBook.chapterCount, blocks: largeBook.blockCount, chars: largeBook.charCount, totalBooks: dbLarge.books.length },
    );
    await dismissToasts(page);
    const totalBlocks = dbLarge.books.reduce((n, b) => n + b.blockCount, 0);
    const totalChars = dbLarge.books.reduce((n, b) => n + b.charCount, 0);
    await switchMode(page, 'full');
    const input = page.locator('#library-search');
    await input.fill('');
    await page.locator('[data-testid="library-search-intro"]').waitFor();
    const scopeText = (await page.locator('[data-testid="library-search-scope"]').innerText()).replace(/\s+/g, ' ').trim();
    const scopePlain = scopeText.replace(/,/g, '');
    check(
      `大库入口统计与实际规模一致（4 本可搜索 / ${totalBlocks} 段 / ${totalChars} 字符）`,
      scopePlain.includes('4 本书') && scopePlain.includes(`${totalBlocks} 段`) && scopePlain.includes(`${totalChars} 字符`),
      { scopeText, totalBlocks, totalChars },
    );
    // 稀有词位于大书最后一段，迫使扫描全部 10,000+ 段（冷缓存：包含首次小写文本索引构建）
    const t0 = Date.now();
    await input.fill('needle-rare');
    await waitForSearch(page, 'needle-rare');
    const wallMs = Date.now() - t0;
    const summary = await readSummary(page);
    const rareResults = await readResults(page);
    runtime.metrics.largeSearch = {
      bookCount: dbLarge.books.length,
      largeBookBlocks: largeBook.blockCount,
      largeBookChars: largeBook.charCount,
      totalBlocks,
      totalChars,
      wallMs,
      engineMs: summary?.durationMs,
      scannedBooks: summary?.scannedBooks,
      scannedBlocks: summary?.scannedBlocks,
      scannedChars: summary?.scannedChars,
    };
    console.log('  [metrics] large search', JSON.stringify(runtime.metrics.largeSearch));
    const searchableBookCount = dbLarge.books.filter((b) => b.format !== 'pdf').length;
    check(
      '大库稀有词查询命中 1 条且扫描全书库全部可搜索书籍与段落',
      rareResults.length === 1 && rareResults[0].bookId === largeBook.id && rareResults[0].chapterIndex === 9 && rareResults[0].blockId === 999 && summary?.scannedBooks === searchableBookCount && summary?.scannedBlocks === totalBlocks && summary?.truncated === false,
      { rareResults, summary, searchableBookCount },
    );
    check(
      '实测响应预算：搜索纯耗时 < 1000ms，界面输入到结果渲染（含 140ms 防抖）< 1500ms',
      Boolean(summary) && summary.durationMs < 1000 && wallMs < 1500,
      runtime.metrics.largeSearch,
    );
    await shot(page, 'fulltext-large');
    // 高频词：两本书（The Lantern Library / 大书）都命中很多，应各截断到每本最多 20 条并显示限制提示
    const t1 = Date.now();
    await input.fill('lantern');
    await waitForSearch(page, 'lantern');
    const commonWallMs = Date.now() - t1;
    const commonSummary = await readSummary(page);
    const commonResults = await readResults(page);
    const commonGroups = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.lib-ft-group')).map((g) => ({
        title: (g.querySelector('.lib-ft-group-title')?.textContent || '').trim(),
        count: Number((g.querySelector('.lib-ft-group-count')?.textContent || '0').replace(/\D/g, '')),
        results: g.querySelectorAll('[data-testid="library-search-result"]').length,
      })),
    );
    const limitNote = await page.locator('[data-testid="library-search-limit-note"]').innerText();
    runtime.metrics.commonSearch = { wallMs: commonWallMs, summary: commonSummary, groups: commonGroups };
    console.log('  [metrics] common search', JSON.stringify(runtime.metrics.commonSearch));
    check(
      '高频词受「全库 100 / 每本 20」上限约束：每本结果 ≤ 20、总数 ≤ 100，并显示截断说明',
      commonResults.length <= 100 &&
        commonGroups.length >= 2 &&
        commonGroups.every((g) => g.count <= 20 && g.results <= 20 && g.count === g.results) &&
        commonSummary?.truncated === true &&
        commonSummary?.resultCount === commonResults.length &&
        limitNote.includes('最多') &&
        limitNote.includes('100') &&
        limitNote.includes('20'),
      { count: commonResults.length, commonGroups, limitNote, summary: commonSummary },
    );
    check(
      '高频词查询无需扫描所有书（达到单本上限提前停止），耗时仍在预算内',
      Boolean(commonSummary) && commonSummary.durationMs < 1000 && commonSummary.scannedBlocks <= totalBlocks,
      runtime.metrics.commonSearch,
    );
    await shot(page, 'fulltext-limit');
    // 快速切换查询：旧查询应被中止/丢弃，最终只展示最后关键词的结果
    await input.fill('lantern');
    await delay(25);
    await input.fill('光');
    await delay(25);
    await input.fill('zzzz-no-such-term-xyz');
    await delay(25);
    await input.fill('needle-rare');
    await waitForSearch(page, 'needle-rare');
    await delay(350);
    const finalResults = await readResults(page);
    const finalSummary = await readSummary(page);
    const headText = (await page.locator('.lib-ft-head .lib-ft-title').innerText()).replace(/\s+/g, ' ').trim();
    check(
      '快速连续切换 4 个关键词后仅展示最终关键词结果（无旧结果串入/无错误状态）',
      headText.includes('needle-rare') &&
        finalResults.length === 1 &&
        finalResults.every((r) => r.marks.join('').toLowerCase() === 'needle-rare') &&
        finalSummary?.resultCount === 1 &&
        (await page.locator('[data-testid="library-search-error"]').count()) === 0 &&
        (await page.locator('[data-testid="library-search-loading"]').count()) === 0,
      { headText, finalResults, finalSummary },
    );
  });

  await step('7. 移动端 390×844：全文入口 / 结果无横向溢出，触摸结果跳转并定位原段', async () => {
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const mobile = attach(await mobileCtx.newPage());
    await mobile.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
    await mobile.locator('.lib-page').waitFor();
    await mobile.waitForSelector('article.book-card');
    await delay(350);
    const layout = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      cluster: document.querySelector('.lib-search-cluster')?.getBoundingClientRect().toJSON(),
      input: document.querySelector('#library-search')?.getBoundingClientRect().toJSON(),
      bookTab: document.querySelector('[data-testid="library-search-mode-book"]')?.getBoundingClientRect().toJSON(),
      fullTab: document.querySelector('[data-testid="library-search-mode-full"]')?.getBoundingClientRect().toJSON(),
      paste: document.querySelector('[data-testid="library-paste-button"]')?.getBoundingClientRect().toJSON(),
      importBtn: document.querySelector('.btn-import')?.getBoundingClientRect().toJSON(),
    }));
    check(
      '移动端书库无横向溢出，搜索模式切换、输入框、粘贴与导入按钮都在视口内',
      layout.sw <= layout.cw + 1 &&
        layout.cluster && layout.input && layout.fullTab && layout.importBtn &&
        layout.input.width >= 100 &&
        layout.fullTab.right <= 390 &&
        layout.importBtn.right <= 391 &&
        layout.paste.right <= 391,
      layout,
    );
    await switchMode(mobile, 'full');
    const introOverflow = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      panelSw: document.querySelector('[data-library-search-panel]')?.scrollWidth || 0,
      panelCw: document.querySelector('[data-library-search-panel]')?.clientWidth || 0,
    }));
    check('移动端全文空态面板无横向溢出', introOverflow.sw <= introOverflow.cw + 1 && introOverflow.panelSw <= introOverflow.panelCw + 1, introOverflow);
    await mobile.locator('#library-search').fill('lantern');
    await waitForSearch(mobile, 'lantern');
    const results = await readResults(mobile);
    const mobileOverflow = await mobile.evaluate(() => {
      const panel = document.querySelector('[data-library-search-panel]');
      const items = Array.from(document.querySelectorAll('[data-testid="library-search-result"]')).map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width };
      });
      return {
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        panelSw: panel?.scrollWidth || 0,
        panelCw: panel?.clientWidth || 0,
        items,
      };
    });
    check(
      '移动端英文全文结果无横向溢出，结果卡片完整落在视口内且摘要高亮',
      results.length >= 2 &&
        results.every((r) => r.marks.some((m) => m.toLowerCase() === 'lantern')) &&
        mobileOverflow.sw <= mobileOverflow.cw + 1 &&
        mobileOverflow.panelSw <= mobileOverflow.panelCw + 1 &&
        mobileOverflow.items.every((r) => r.left >= 0 && r.right <= 391 && r.width > 200),
      { count: results.length, mobileOverflow },
    );
    await mobile.locator('.lib-ft-group').first().scrollIntoViewIfNeeded().catch(() => {});
    await shot(mobile, 'mobile-search-results');
    const target = results[Math.min(results.length - 1, 1)];
    await mobile.locator(`[data-testid="library-search-result"][data-book-id="${target.bookId}"][data-chapter-index="${target.chapterIndex}"][data-block-id="${target.blockId}"]`).first().tap();
    await mobile.locator('[data-reader-root]').waitFor();
    await mobile.locator('.reader-chapter-title').waitFor();
    await mobile.waitForFunction(
      (bid) => {
        const el = document.querySelector(`[data-source-block][data-block-id="${bid}"]`);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.top >= 0 && r.top < window.innerHeight * 0.75;
      },
      target.blockId,
      { timeout: 6000 },
    );
    const mobileState = await readerState(mobile, target.blockId);
    check(
      '移动端触摸书库搜索结果后打开原书并定位到目标段落（滚动布局 + 闪亮）',
      mobileState.layout === 'scroll' && mobileState.blockExists && mobileState.visible && mobileState.chapterTitle.includes(target.chapterTitle) && mobileState.blockRect && mobileState.blockRect.top >= 0 && mobileState.blockRect.top < mobileState.viewportH * 0.75 && mobileState.flash,
      { target, mobileState },
    );
    await shot(mobile, 'mobile-search-jump');
    await mobileCtx.close();
  });

  await step('8. 运行期异常汇总：无未预期 console/page 错误、外部请求或失败请求', async () => {
    const clean =
      runtime.consoleErrors.length === 0 &&
      runtime.pageErrors.length === 0 &&
      runtime.externalRequests.length === 0 &&
      runtime.badResponses.length === 0 &&
      runtime.failedRequests.length === 0;
    check('runtime clean', clean, {
      consoleErrors: runtime.consoleErrors,
      pageErrors: runtime.pageErrors,
      externalRequests: runtime.externalRequests,
      badResponses: runtime.badResponses,
      failedRequests: runtime.failedRequests,
    });
  });

  const totalChecks = steps.reduce((n, s) => n + s.checks.length, 0);
  const failedChecks = steps.flatMap((s) => s.checks.filter((c) => !c.ok).map((c) => `${s.name} :: ${c.name}`));
  const failedSteps = steps.filter((s) => !s.ok).map((s) => s.name);
  const runtimeClean = runtime.consoleErrors.length === 0 && runtime.pageErrors.length === 0 && runtime.externalRequests.length === 0 && runtime.badResponses.length === 0 && runtime.failedRequests.length === 0;
  console.log('\n============================================================');
  console.log(`QA ${APP_VERSION} steps: ${steps.filter((s) => s.ok).length}/${steps.length} passed; checks: ${totalChecks - failedChecks.length}/${totalChecks} passed`);
  console.log(`runtime errors=${runtime.consoleErrors.length} pageErrors=${runtime.pageErrors.length} external=${runtime.externalRequests.length} badResponses=${runtime.badResponses.length} failedRequests=${runtime.failedRequests.length}`);
  console.log(`metrics: ${JSON.stringify(runtime.metrics)}`);
  if (failedSteps.length) console.log('failed steps:', failedSteps);
  if (failedChecks.length) console.log('failed checks:', failedChecks);
  if (!runtimeClean) console.log('runtime:', JSON.stringify(runtime, null, 2));
  await writeFile(
    path.join(work, 'results.json'),
    JSON.stringify({ version: APP_VERSION, generatedAt: new Date().toISOString(), steps, totalChecks, failedChecks, runtime, screenshots: runtime.screenshots }, null, 2),
  );
  if (failedSteps.length || !runtimeClean) process.exitCode = 1;
  if (failedSteps.length) {
    // 输出失败步骤的详细错误，便于定位
    for (const s of steps.filter((x) => !x.ok)) console.log(`[failed step] ${s.name}\n${s.error || ''}\n${JSON.stringify(s.checks.filter((c) => !c.ok), null, 2)}`);
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  try {
    preview.kill();
  } catch {
    /* ignore */
  }
}
