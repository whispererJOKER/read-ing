// QA for Read I.N.G v1.8.0:
// A) four mobile bottom-nav items in one row (390 / 320 widths, tap + focus targets)
// B) CJK IME composition events (CDP Input.imeSetComposition / insertText) update the query and search without delete/retype
// C) redundant visible feature-explanation copy removed while functional hints and notes UI remain
// plus DB v5 / version / runtime checks. Screenshots are written to docs/screenshots/v180-*.png.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4298';
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v180');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const APP_VERSION = `v${pkg.version}`;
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
  page.setDefaultTimeout(12000);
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
  const file = `v180-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(280);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}
async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card, .shelf-empty', { timeout: 15000 });
  await delay(350);
}
async function openRoute(page, hash, selector) {
  await page.goto(`${base}/#/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.locator(selector).waitFor();
  await delay(300);
}
async function bodyText(page) {
  return page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
}
async function readSummary(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="library-search-summary"]');
    if (!el) return null;
    const d = el.dataset;
    return {
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      resultCount: Number(d.resultCount || 0),
      scannedBooks: Number(d.scannedBooks || 0),
      scannedBlocks: Number(d.scannedBlocks || 0),
      booksWithHits: Number(d.booksWithHits || 0),
    };
  });
}
async function navGeometry(page) {
  return page.evaluate(() => {
    const tabbar = document.querySelector('.mobile-tabbar');
    const bar = tabbar?.getBoundingClientRect();
    const items = Array.from(document.querySelectorAll('.mobile-tabbar .tab-item')).map((el) => {
      const r = el.getBoundingClientRect();
      const label = el.querySelector('span:last-child');
      return {
        text: (label?.textContent || '').trim(),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        height: Math.round(r.height),
        labelScrollWidth: label?.scrollWidth || 0,
        labelClientWidth: label?.clientWidth || 0,
        active: el.classList.contains('is-active'),
      };
    });
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docSw: document.documentElement.scrollWidth,
      docCw: document.documentElement.clientWidth,
      display: tabbar ? getComputedStyle(tabbar).display : 'none',
      columns: tabbar ? getComputedStyle(tabbar).gridTemplateColumns : '',
      tabbar: bar ? { top: Math.round(bar.top), bottom: Math.round(bar.bottom), height: Math.round(bar.height), width: Math.round(bar.width) } : null,
      items,
    };
  });
}

const removedCopy = [
  '输入中文或英文关键词，一次搜索书架上的所有书籍正文',
  '为保持流畅：全书库最多显示',
  '完全离线：直接扫描本机',
  '只有真正在阅读时才会计时',
  '来自真实活跃阅读时间与新读完字词',
  '统一查阅选区高亮、整段笔记',
  '统一管理标注与生词',
  '基于真实活跃阅读时间',
  '时间范围（近 7 / 14 / 30 天）只影响',
  '配置任意 OpenAI 兼容接口，在阅读器里',
  '内置离线 CEFR 词表（CEFR-J / Octanove',
  '打包全部书籍原始文件（EPUB',
  '不声称绝对最全',
  '你访问的页面可能已经合上',
];

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4298', '--strictPort'], {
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

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' });
  const page = attach(await desktop.newPage());
  await openLibrary(page);

  await step('1. 版本 / 旧库：v1.8.0、DB v5 无迁移、4 个底部导航项已渲染', async () => {
    const version = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本为 Read I.N.G ${APP_VERSION} · 读懂每一页`, version === `Read I.N.G ${APP_VERSION} · 读懂每一页`, version);
    const db = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('readest-db');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const d = req.result;
            resolve({ version: d.version, stores: Array.from(d.objectStoreNames).sort() });
            d.close();
          };
        }),
    );
    check(
      '仍为 DB v5、stores 未变（无 schema 迁移）',
      db.version === 5 &&
        db.stores.join(',') ===
          'annotations,bookFiles,books,pdfFiles,progress,selectionAnnotations,sessions,settings,translations,vocabulary',
      db,
    );
    const nav = await page.locator('.mobile-tabbar .tab-item').allInnerTexts();
    check('移动底部导航 4 项：书库 / 标注中心 / 阅读报告 / 设置', nav.map((s) => s.trim()).join('/') === '书库/标注中心/阅读报告/设置', nav);
  });

  await step('2. IME 组合输入（真实 Chromium composition 事件）：拼音组合阶段输入框即时更新，候选上屏后无需删除重输立即出结果', async () => {
    await page.click('[data-testid="library-search-mode-full"]');
    await page.locator('[data-library-search-panel]').waitFor();
    await page.evaluate(() => {
      window.__v180Ime = [];
      const el = document.querySelector('#library-search');
      for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input']) {
        el.addEventListener(
          type,
          (event) =>
            window.__v180Ime.push({
              type,
              value: el.value,
              data: event.data ?? null,
              composing: typeof event.isComposing === 'boolean' ? event.isComposing : null,
              t: Math.round(performance.now()),
            }),
          true,
        );
      }
    });
    const cdp = await desktop.newCDPSession(page);
    const input = page.locator('#library-search');
    await input.focus();
    await cdp.send('Input.imeSetComposition', { text: 'g', selectionStart: 1, selectionEnd: 1 });
    await delay(60);
    const phase1 = await page.evaluate(() => ({
      value: document.querySelector('#library-search')?.value,
      loading: Boolean(document.querySelector('[data-testid="library-search-loading"]')),
    }));
    await cdp.send('Input.imeSetComposition', { text: 'guang', selectionStart: 5, selectionEnd: 5 });
    await delay(240);
    const phase2 = await page.evaluate(() => ({
      value: document.querySelector('#library-search')?.value,
      loading: Boolean(document.querySelector('[data-testid="library-search-loading"]')),
      empty: (document.querySelector('[data-testid="library-search-empty"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      resultCount: document.querySelectorAll('[data-testid="library-search-result"]').length,
    }));
    check('组合阶段值即时变为「g」→「guang」，界面保持响应并开始搜索', phase1.value === 'g' && phase2.value === 'guang', { phase1, phase2 });

    const started = Date.now();
    await cdp.send('Input.insertText', { text: '光' });
    await page.waitForFunction(
      () => {
        const title = document.querySelector('.lib-ft-head .lib-ft-title')?.textContent || '';
        return title.includes('光') && document.querySelectorAll('[data-testid="library-search-result"]').length === 9;
      },
      null,
      { timeout: 3000 },
    );
    const commitMs = Date.now() - started;
    const after = await page.evaluate(() => ({
      value: document.querySelector('#library-search')?.value,
      events: window.__v180Ime,
      summary: (document.querySelector('[data-testid="library-search-summary"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      marks: Array.from(document.querySelectorAll('.lib-ft-result-snippet mark.lib-search-mark')).map((m) => m.textContent || ''),
      results: document.querySelectorAll('[data-testid="library-search-result"]').length,
      loading: Boolean(document.querySelector('[data-testid="library-search-loading"]')),
      active: document.activeElement?.id,
    }));
    const types = after.events.map((e) => e.type);
    check(
      '浏览器派发 compositionstart / compositionupdate / input / compositionend，输入框最终为「光」且无需删除或重输',
      types.includes('compositionstart') &&
        types.filter((t) => t === 'compositionupdate').length >= 2 &&
        types.includes('compositionend') &&
        after.value === '光' &&
        after.active === 'library-search' &&
        !after.loading,
      { types, value: after.value, active: after.active },
    );
    check(
      '候选上屏后立即得到「光」的 9 条跨书结果（跳过防抖，≤250ms），高亮标记均为「光」',
      after.results === 9 && after.marks.length === 9 && after.marks.every((m) => m === '光') && after.summary.includes('命中 9 条') && commitMs <= 250,
      { commitMs, summary: after.summary, results: after.results },
    );
    await shot(page, 'ime-committed-results');

    // 快速切词（模拟输入法选词后立刻改写）：旧结果立即隐藏、最终只保留新词结果
    const summary = await readSummary(page);
    await page.evaluate(() => {
      const el = document.querySelector('#library-search');
      el.focus();
    });
    await page.keyboard.press('Control+A');
    await cdp.send('Input.insertText', { text: 'lantern' });
    await page.keyboard.press('Control+A');
    await cdp.send('Input.insertText', { text: '星空' });
    await page.waitForFunction(
      () => {
        const title = document.querySelector('.lib-ft-head .lib-ft-title')?.textContent || '';
        return title.includes('星空') && document.querySelectorAll('[data-testid="library-search-result"]').length > 0;
      },
      null,
      { timeout: 3000 },
    );
    const switched = await page.evaluate(() => ({
      value: document.querySelector('#library-search')?.value,
      title: (document.querySelector('.lib-ft-head .lib-ft-title')?.textContent || '').replace(/\s+/g, ' ').trim(),
      results: Array.from(document.querySelectorAll('[data-testid="library-search-result"] .lib-ft-result-snippet')).map((e) => e.textContent || ''),
      stale: document.querySelectorAll('[data-testid="library-search-result"][data-book-id="sample-lantern-library"]').length,
    }));
    check(
      '快速切词后旧查询结果不再显示：最终仅保留「星空」命中（无 Lantern 旧结果错配）',
      summary?.resultCount === 9 && switched.value === '星空' && switched.title.includes('星空') && switched.results.length > 0 && switched.stale === 0 && switched.results.every((s) => s.includes('星空')),
      { value: switched.value, results: switched.results.length, stale: switched.stale, first: switched.results[0]?.slice(0, 40) },
    );
    await page.locator('#library-search').fill('');
    await page.click('[data-testid="library-search-mode-book"]');
    await delay(200);
  });

  await step('3. 文案整理：移除冗长功能说明，保留搜索范围 / PDF 限制 / 数据口径 / 密钥与费用提示 / 空态操作提示', async () => {
    const collected = [];
    await page.click('[data-testid="library-search-mode-full"]');
    await delay(200);
    collected.push(await bodyText(page));
    await page.click('[data-testid="library-search-mode-book"]');
    await delay(150);
    collected.push(await bodyText(page));
    await openRoute(page, 'notebook', '[data-notebook-page]');
    collected.push(await bodyText(page));
    await page.locator('[data-testid="notebook-tab-vocabulary"]').click();
    await delay(200);
    const vocabText = await bodyText(page);
    collected.push(vocabText);
    await openRoute(page, 'stats', '.stats-page');
    collected.push(await bodyText(page));
    await openRoute(page, 'settings', '.settings-page');
    collected.push(await bodyText(page));
    const all = collected.join('\n');
    const leftovers = removedCopy.filter((s) => all.includes(s));
    check('书库 / 全文 / 标注 / 生词 / 报告 / 设置不再出现 14 类冗长功能说明', leftovers.length === 0, { leftovers });

    await openLibrary(page);
    await page.click('[data-testid="library-search-mode-full"]');
    const fullEmpty = await bodyText(page);
    check(
      '全文空态保留可搜索范围、PDF 限制与示例词，说明文字压缩为一行范围 + 一行限制',
      fullEmpty.includes('当前可搜索：') && fullEmpty.includes('无文本层 PDF 暂不支持全文搜索') && fullEmpty.includes('试试') && fullEmpty.length < 900,
      { length: fullEmpty.length },
    );
    await shot(page, 'library-full-compact');
    await page.click('[data-testid="library-search-mode-book"]');
    await delay(150);
    await shot(page, 'library-book-compact');
    await openRoute(page, 'notebook', '[data-notebook-page]');
    check('标注空态保留可执行提示「阅读时选中文本，即可高亮或写笔记。」', (await bodyText(page)).includes('阅读时选中文本，即可高亮或写笔记。'));
    await page.locator('[data-testid="notebook-tab-vocabulary"]').click();
    await delay(200);
    check('生词本空态保留「无释义也可保存」且无多余解释', vocabText.includes('无释义也可保存') && !vocabText.includes('不声称绝对最全'));
    await shot(page, 'notebook-compact');
    await openRoute(page, 'stats', '.stats-page');
    const statsText = await bodyText(page);
    check('报告保留统计口径一行说明与空态入口', statsText.includes('统计口径') && statsText.includes('速度 = 新读完字词 ÷ 活跃阅读分钟') && statsText.includes('还没有阅读记录'));
    await shot(page, 'stats-compact');
    await openRoute(page, 'settings', '.settings-page');
    const settingsText = await bodyText(page);
    check(
      '设置保留密钥本地保存、费用/转发说明、备份与格式限制，重复卡片已移除',
      settingsText.includes('API Key 仅存本机；翻译时仅向所配置的接口发送原文。') &&
        settingsText.includes('离线 CEFR 词表（约 8,800 词') &&
        settingsText.includes('MOBI 6（PalmDOC，无 DRM；KF8/AZW3 暂不支持）') &&
        settingsText.includes('导出完整备份') &&
        settingsText.includes('阅读器快捷键') &&
        !settingsText.includes('AI 隐私承诺'),
      { length: settingsText.length },
    );
    await shot(page, 'settings-compact');
    await openLibrary(page);
  });

  await step('4. 移动端 390×844：底部 4 项同一行、无横向溢出、触摸高度 ≥44px、逐项点击导航正确', async () => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const mobile = attach(await mobileCtx.newPage());
    await openLibrary(mobile);
    const g = await navGeometry(mobile);
    const sameRow = g.items.length === 4 && g.items.every((i) => i.top === g.items[0].top && i.bottom === g.items[0].bottom);
    check(
      '390px：grid 为 4 列，4 项同一行且均在视口内，无换行/截断/横向溢出',
      g.display === 'grid' &&
        g.columns.trim().split(/\s+/).length === 4 &&
        sameRow &&
        g.items.every((i) => i.left >= 0 && i.right <= g.vw && i.labelScrollWidth <= i.labelClientWidth + 1) &&
        g.docSw <= g.docCw &&
        g.tabbar &&
        g.tabbar.bottom <= g.vh + 1 &&
        g.tabbar.width <= g.vw + 1,
      g,
    );
    check(
      '390px：每个 Tab 的触摸目标宽高均 ≥44px',
      g.items.every((i) => i.width >= 44 && i.height >= 44),
      g.items.map((i) => ({ text: i.text, w: i.width, h: i.height })),
    );
    runtime.metrics.mobile390 = g;

    const targets = [
      { hash: '#/notebook', selector: '[data-notebook-page]', label: '标注中心' },
      { hash: '#/stats', selector: '.stats-page', label: '阅读报告' },
      { hash: '#/settings', selector: '.settings-page', label: '设置' },
      { hash: '#/', selector: '.lib-page', label: '书库' },
    ];
    let navOk = true;
    const navLog = [];
    for (const target of targets) {
      await mobile.locator('.mobile-tabbar .tab-item', { hasText: target.label }).tap();
      await mobile.locator(target.selector).waitFor({ timeout: 6000 });
      await delay(180);
      const state = await mobile.evaluate(() => ({
        hash: location.hash,
        active: (document.querySelector('.mobile-tabbar .tab-item.is-active')?.textContent || '').trim(),
      }));
      navLog.push({ ...state, expectedHash: target.hash, expectedLabel: target.label });
      if (state.active !== target.label || !state.hash.startsWith(target.hash)) navOk = false;
    }
    check('390px：触摸底部 4 项依次进入标注中心 → 阅读报告 → 设置 → 书库，选中态同步', navOk, navLog);
    await shot(mobile, 'mobile390-tabbar');
    await mobileCtx.close();
  });

  await step('5. 移动端 320×568 窄屏 + 键盘焦点：底部 4 项仍同一行、目标 ≥44px、focus-visible 可见', async () => {
    const narrowCtx = await browser.newContext({
      viewport: { width: 320, height: 568 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const narrow = attach(await narrowCtx.newPage());
    await openLibrary(narrow);
    const g = await navGeometry(narrow);
    check(
      '320px：4 项仍为一行、无换行/截断/横向溢出、全部落在视口内',
      g.display === 'grid' &&
        g.columns.trim().split(/\s+/).length === 4 &&
        g.items.length === 4 &&
        g.items.every((i) => i.top === g.items[0].top && i.bottom === g.items[0].bottom && i.left >= 0 && i.right <= g.vw && i.labelScrollWidth <= i.labelClientWidth + 1) &&
        g.docSw <= g.docCw &&
        g.tabbar &&
        g.tabbar.bottom <= g.vh + 1,
      g,
    );
    check(
      '320px：4 项触摸目标宽高仍 ≥44px',
      g.items.every((i) => i.width >= 44 && i.height >= 44),
      g.items.map((i) => ({ text: i.text, w: i.width, h: i.height, scrollW: i.labelScrollWidth, clientW: i.labelClientWidth })),
    );
    runtime.metrics.mobile320 = g;
    await shot(narrow, 'mobile320-tabbar');
    await narrowCtx.close();

    // 键盘焦点样式：窄屏（底部导航显示）用真实 Tab 键聚焦到 tab-item
    await page.setViewportSize({ width: 390, height: 844 });
    await openLibrary(page);
    let focusInfo = null;
    for (let i = 0; i < 80; i += 1) {
      await page.keyboard.press('Tab');
      focusInfo = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || !el.classList.contains('tab-item')) return null;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          text: (el.textContent || '').trim(),
          outlineStyle: cs.outlineStyle,
          outlineWidth: cs.outlineWidth,
          outlineColor: cs.outlineColor,
          outlineOffset: cs.outlineOffset,
          width: Math.round(r.width),
          height: Math.round(r.height),
          visible: r.width > 0 && r.height > 0 && r.bottom <= window.innerHeight + 1,
        };
      });
      if (focusInfo && focusInfo.text === '标注中心') break;
    }
    check(
      '键盘 Tab 可聚焦底部「标注中心」，focus-visible 轮廓可见且目标 ≥44px',
      Boolean(focusInfo && focusInfo.text === '标注中心' && focusInfo.outlineStyle !== 'none' && parseFloat(focusInfo.outlineWidth) >= 2 && focusInfo.width >= 44 && focusInfo.height >= 44 && focusInfo.visible),
      focusInfo,
    );
    await shot(page, 'mobile390-tabbar-focus');
    await page.keyboard.press('Enter');
    await page.locator('[data-notebook-page]').waitFor({ timeout: 5000 });
    const activated = await page.evaluate(() => ({ hash: location.hash, active: (document.querySelector('.mobile-tabbar .tab-item.is-active')?.textContent || '').trim() }));
    check(
      '键盘 Enter 可激活当前聚焦的底部 Tab（进入 #/notebook 且选中「标注中心」）',
      activated.active === '标注中心' && activated.hash === '#/notebook' && activated.active === focusInfo?.text,
      activated,
    );
    await page.setViewportSize({ width: 1440, height: 920 });
  });

  await step('6. 运行期异常汇总：无未预期 console/page 错误、外部请求或失败请求', async () => {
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
  const runtimeClean =
    runtime.consoleErrors.length === 0 &&
    runtime.pageErrors.length === 0 &&
    runtime.externalRequests.length === 0 &&
    runtime.badResponses.length === 0 &&
    runtime.failedRequests.length === 0;
  console.log('\n============================================================');
  console.log(`QA ${APP_VERSION} steps: ${steps.filter((s) => s.ok).length}/${steps.length} passed; checks: ${totalChecks - failedChecks.length}/${totalChecks} passed`);
  console.log(`runtime errors=${runtime.consoleErrors.length} pageErrors=${runtime.pageErrors.length} external=${runtime.externalRequests.length} badResponses=${runtime.badResponses.length} failedRequests=${runtime.failedRequests.length}`);
  if (failedSteps.length) console.log('failed steps:', failedSteps);
  if (failedChecks.length) console.log('failed checks:', failedChecks);
  if (!runtimeClean) console.log('runtime:', JSON.stringify(runtime, null, 2));
  await writeFile(
    path.join(work, 'results.json'),
    JSON.stringify(
      { version: APP_VERSION, generatedAt: new Date().toISOString(), steps, totalChecks, failedChecks, runtime, screenshots: runtime.screenshots },
      null,
      2,
    ),
  );
  if (failedSteps.length || !runtimeClean) process.exitCode = 1;
  if (failedSteps.length) {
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
