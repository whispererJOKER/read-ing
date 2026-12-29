// QA for Read I.N.G v1.3.0: text paged layout (reflow / keyboard / click zones / volume-key / swipe / restore),
// text selection annotations (highlight colors, notes, edit/delete, persistence, theme, multi-block, touch),
// legacy paragraph annotations/bookmark/search/TTS/PDF regression.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4293';
const shots = path.join(root, 'docs', 'screenshots');
const fixtures = path.join(root, 'tests', 'fixtures');
const work = path.join(tmpdir(), 'opencode', 'qa-v130');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const APP_VERSION = `v${pkg.version}`;
await mkdir(shots, { recursive: true });
await mkdir(work, { recursive: true });

const steps = [];
let activeStep = null;
const runtime = { consoleErrors: [], pageErrors: [], badResponses: [], failedRequests: [], externalRequests: [], screenshots: [] };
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
  const file = `v130-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(320);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}
const bookCard = (page, title) =>
  page.locator('article.book-card').filter({ has: page.getByRole('link', { name: `阅读《${title}》`, exact: true }) });
async function openBook(page, title) {
  await bookCard(page, title).locator('.book-card-cover-link').click();
  await page.locator('[data-reader-root]').waitFor();
  await page.locator('.reader-chapter-title').waitFor();
  await delay(350);
}
async function goLibrary(page) {
  await page.locator('[data-toolbar-action="back"]').first().click();
  await page.locator('.lib-page').waitFor();
  await delay(200);
}
async function openAppearance(page) {
  await page.locator('[data-toolbar-action="appearance"]').click();
  await page.locator('[data-appearance-drawer]').waitFor();
  await delay(180);
}
async function blurActive(page) {
  await page.evaluate(() => {
    const el = document.activeElement;
    if (el && typeof el.blur === 'function') el.blur();
  });
}
async function closeAppearance(page) {
  await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
  await page.locator('[data-appearance-drawer]').waitFor({ state: 'detached' });
  await blurActive(page);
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
async function dismissToasts(page) {
  const count = await page.locator('.toast').count();
  for (let i = 0; i < count; i += 1) {
    await page.locator('.toast .toast-close').first().click({ timeout: 800 }).catch(() => {});
    await delay(60);
  }
}
async function importFiles(page, files) {
  await page.locator('[data-testid="library-file-input"]').setInputFiles(files);
  await page.waitForFunction(() => !document.querySelector('.btn-import:disabled') && !document.querySelector('.lib-importing'), null, { timeout: 20000 });
  await delay(250);
}
async function pageInfo(page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-reader-root]');
    const main = document.querySelector('[data-reader-scroll]');
    const flow = document.querySelector('[data-page-flow]');
    const frame = document.querySelector('[data-page-frame]');
    const track = document.querySelector('[data-page-track]');
    const indicator = document.querySelector('[data-page-indicator]');
    const pager = document.querySelector('[data-page-pager]');
    let tx = 0;
    if (track) {
      const t = getComputedStyle(track).transform;
      if (t && t !== 'none') {
        try {
          tx = Math.round(new DOMMatrixReadOnly(t).m41);
        } catch {
          tx = 0;
        }
      }
    }
    let visibleIds = [];
    let anchorId = null;
    let colWidth = 0;
    let colGap = 0;
    let spreadW = 0;
    let pageH = 0;
    let flowSW = 0;
    let frameBox = null;
    if (flow && frame) {
      const fr = frame.getBoundingClientRect();
      frameBox = { x: Math.round(fr.left), y: Math.round(fr.top), w: Math.round(fr.width), h: Math.round(fr.height), right: Math.round(fr.right), bottom: Math.round(fr.bottom) };
      const flowRect = flow.getBoundingClientRect();
      const styles = getComputedStyle(flow);
      colWidth = parseFloat(styles.columnWidth) || 0;
      colGap = parseFloat(styles.columnGap) || 0;
      spreadW = Math.round(frameRect(flow));
      pageH = Math.round(flow.getBoundingClientRect().height);
      flowSW = flow.scrollWidth;
      const ids = [];
      for (const node of Array.from(flow.querySelectorAll('[data-source-block][data-block-id]'))) {
        const id = Number(node.getAttribute('data-block-id'));
        const rects = Array.from(node.getClientRects());
        const hit = rects.some((r) => r.width > 0 && r.height > 0 && r.right > fr.left + 1 && r.left < fr.right - 1 && r.bottom > fr.top + 1 && r.top < fr.bottom - 1);
        if (hit) ids.push(id);
        const left = Math.round(node.getBoundingClientRect().left - flowRect.left);
        if (hit && anchorId === null && left >= 0) anchorId = id;
      }
      visibleIds = ids.sort((a, b) => a - b);
    }
    function frameRect() {
      return frame ? frame.getBoundingClientRect().width : 0;
    }
    const pagerBox = pager ? pager.getBoundingClientRect().toJSON() : null;
    return {
      layout: root?.getAttribute('data-reader-layout'),
      mainLayout: main?.getAttribute('data-reader-layout'),
      chapterTitle: (document.querySelector('.reader-toolbar-chapter')?.textContent || '').trim(),
      indicator: indicator?.textContent || '',
      pageIndex: Number(indicator?.getAttribute('data-page-index') || 0),
      pageCount: Number(indicator?.getAttribute('data-page-count') || 0),
      scrollTop: main?.scrollTop || 0,
      scrollH: main?.scrollHeight || 0,
      mainSW: main?.scrollWidth || 0,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      tx,
      flowSW,
      colWidth: Math.round(colWidth),
      colGap: Math.round(colGap),
      spreadW,
      pageH,
      frameBox,
      visibleIds,
      anchorId,
      pagerBox: pagerBox ? { x: Math.round(pagerBox.left), y: Math.round(pagerBox.top), w: Math.round(pagerBox.width), h: Math.round(pagerBox.height), right: Math.round(pagerBox.right), bottom: Math.round(pagerBox.bottom) } : null,
      marks: Array.from(document.querySelectorAll('mark.selection-mark')).map((m) => ({
        text: m.textContent,
        color: m.getAttribute('data-color'),
        id: m.getAttribute('data-selection-id'),
        note: m.getAttribute('data-has-note') === '1',
      })),
    };
  });
}
async function waitPageIndex(page, index) {
  await page.waitForFunction((n) => document.querySelector('[data-page-indicator]')?.getAttribute('data-page-index') === String(n), index, { timeout: 6000 });
  await delay(320);
}
async function readDB(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('readest-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const names = Array.from(db.objectStoreNames);
          const tx = db.transaction(['selectionAnnotations', 'annotations', 'books', 'progress'], 'readonly');
          const out = { version: db.version, stores: names };
          const sel = tx.objectStore('selectionAnnotations').getAll();
          const ann = tx.objectStore('annotations').getAll();
          const books = tx.objectStore('books').getAll();
          const prog = tx.objectStore('progress').getAll();
          tx.oncomplete = () => {
            out.selections = sel.result;
            out.annotations = ann.result;
            out.books = books.result.map((b) => ({ id: b.id, title: b.title, format: b.format }));
            out.progress = prog.result;
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/**
 * 通过真实鼠标从 fromBlock 块内偏移 fromOffset 拖到 toBlock 块内偏移 toOffset（源文本偏移，忽略 ruby rt）。
 * 返回拖选后的 DOM 选区文字。
 */
async function dragSelect(page, { fromBlock, fromOffset, toBlock, toOffset }) {
  const points = await page.evaluate(
    ({ fb, fo, tb, to }) => {
      const proseOf = (id) => document.querySelector(`[data-source-block][data-block-id="${id}"] .reader-prose`);
      const textNodes = (root) => {
        const walker = document.createTreeWalker(root, 4);
        const out = [];
        let n = walker.nextNode();
        while (n) {
          const el = n.parentElement;
          let skip = false;
          let cur = el;
          while (cur && cur !== root) {
            if (cur.tagName === 'RT' || cur.tagName === 'RP') { skip = true; break; }
            cur = cur.parentElement;
          }
          if (!skip) out.push(n);
          n = walker.nextNode();
        }
        return out;
      };
      const locate = (blockId, offset) => {
        const root = proseOf(blockId);
        if (!root) return null;
        let remain = Math.max(0, offset);
        let node = null;
        let local = 0;
        for (const t of textNodes(root)) {
          if (remain <= t.data.length) { node = t; local = remain; break; }
          remain -= t.data.length;
        }
        if (!node) {
          const all = textNodes(root);
          node = all[all.length - 1];
          local = node.data.length;
        }
        return { node, local };
      };
      const start = locate(fb, fo);
      const end = locate(tb, to);
      if (!start || !end) return null;
      const r1 = document.createRange();
      r1.setStart(start.node, start.local);
      r1.setEnd(start.node, Math.min(start.node.data.length, start.local + 1));
      const b1 = r1.getBoundingClientRect();
      const r2 = document.createRange();
      const endLocal = Math.max(0, Math.min(end.node.data.length, end.local));
      r2.setStart(end.node, Math.max(0, endLocal - (endLocal > 0 ? 1 : 0)));
      r2.setEnd(end.node, endLocal);
      const b2 = r2.getBoundingClientRect();
      return { x1: b1.left + Math.min(2, b1.width / 2), y1: b1.top + b1.height / 2, x2: b2.left + (endLocal > 0 ? Math.min(2, b2.width / 2) : 0), y2: b2.top + b2.height / 2 };
    },
    { fb: fromBlock, fo: fromOffset, tb: toBlock, to: toOffset },
  );
  if (!points) throw new Error('dragSelect: block not found');
  await page.mouse.move(points.x1, points.y1);
  await page.mouse.down();
  await page.mouse.move(points.x2, points.y2, { steps: 14 });
  await page.mouse.up();
  await delay(350);
  return page.evaluate(() => window.getSelection()?.toString() || '');
}

async function waitSelectionPopover(page, mode = 'new') {
  await page.locator(`[data-selection-popover][data-selection-mode="${mode}"]`).waitFor({ timeout: 5000 });
  await delay(150);
}

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4293', '--strictPort'], { cwd: root, stdio: 'ignore' });
let browser = null;
try {
  let ready = false;
  for (let i = 0; i < 80 && preview.exitCode === null; i += 1) {
    try {
      const res = await fetch(`${base}/`);
      if (res.ok) { ready = true; break; }
    } catch { /* retry */ }
    await delay(200);
  }
  if (!ready) throw new Error('preview server not ready');
  browser = await chromium.launch({ executablePath: edge, headless: true });

  // =========================================================================
  // 桌面：文字分页（滚动 ↔ 左右翻页）与选区标注
  // =========================================================================
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = attach(await desktop.newPage());
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');

  await step('0. 版本显示单一来源（侧栏 / 设置页）', async () => {
    const sidebar = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本行为 Read I.N.G ${APP_VERSION}`, sidebar === `Read I.N.G ${APP_VERSION} · 读懂每一页`, sidebar);
    await page.locator('.side-nav a[href="#/settings"]').click();
    await page.locator('.set-about').waitFor();
    const about = await page.evaluate(() => ({
      badge: (document.querySelector('.set-about-title-row .badge')?.textContent || '').trim(),
      foot: (document.querySelector('.set-about-foot')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    check('设置页关于区徽标与页脚为当前版本', about.badge === APP_VERSION && about.foot.startsWith(`Read I.N.G ${APP_VERSION}`), about);
    await page.locator('.side-nav a[href="#/"]').click();
    await page.locator('.lib-page').waitFor();
    await page.waitForSelector('article.book-card');
    await dismissToasts(page);
  });

  await step('1. 桌面 1440×900：切换左右翻页（双列自动分页）与版式几何', async () => {
    await openBook(page, '慢读的艺术');
    const before = await pageInfo(page);
    check('默认 scroll 布局：无翻页栏、root/main 标记 scroll', before.layout === 'scroll' && before.mainLayout === 'scroll' && before.pagerBox === null);
    await openAppearance(page);
    check('排版面板提供 上下滚动 / 左右翻页 两个选项', (await page.locator('[data-layout-option]').count()) === 2);
    await page.locator('[data-layout-option="page"]').click();
    await closeAppearance(page);
    await waitPageIndex(page, 1);
    const info = await pageInfo(page);
    check('切换为 page：root/main 标记 page 并显示翻页栏', info.layout === 'page' && info.mainLayout === 'page' && Boolean(info.pagerBox), { layout: info.layout });
    check('桌面宽屏自动双列（列间距 56px，跨页宽 1200，双列起点不同）', info.colGap === 56 && info.spreadW === 1200 && info.colWidth === 572 && info.frameBox.w === 1200, { colGap: info.colGap, spreadW: info.spreadW, colWidth: info.colWidth, frame: info.frameBox });
    check('章节首页显示第 1 页且多页可分', info.pageIndex === 1 && info.pageCount >= 2, { index: info.pageIndex, count: info.pageCount });
    check('分页容器无页面级横向溢出、无垂直滚动条', info.mainSW <= info.innerW + 1 && info.scrollTop === 0, { mainSW: info.mainSW, innerW: info.innerW });
    await shot(page, 'page-desktop-p1');
    globalThis.__anchorCount = info.pageCount;
  });

  await step('2. 翻页：键盘 / 音量键事件 / 左右点击区 / 页栏按钮 / 跨章切换', async () => {
    await blurActive(page);
    // 点击正文中央（非翻页区）让阅读区获得焦点，模拟用户点击页面后再用键盘翻页
    await page.mouse.click(720, 450);
    await delay(150);
    const first = await pageInfo(page);
    const ch1 = first.chapterTitle;
    await page.keyboard.press('ArrowRight');
    await waitPageIndex(page, 2);
    const p2 = await pageInfo(page);
    check('→ 方向键：第 2 页、轨道平移一页（-1256px）且可见块变化', p2.pageIndex === 2 && p2.tx === -1256 && JSON.stringify(p2.visibleIds) !== JSON.stringify(first.visibleIds), { tx: p2.tx, visible: p2.visibleIds, prev: first.visibleIds });
    await page.keyboard.press('ArrowLeft');
    await waitPageIndex(page, 1);
    check('← 方向键返回第 1 页', (await pageInfo(page)).pageIndex === 1);

    await page.keyboard.press('PageDown');
    await waitPageIndex(page, 2);
    check('PageDown → 第 2 页', (await pageInfo(page)).pageIndex === 2);
    await page.keyboard.press('PageUp');
    await waitPageIndex(page, 1);
    check('PageUp → 第 1 页', (await pageInfo(page)).pageIndex === 1);
    await page.keyboard.press('Space');
    await waitPageIndex(page, 2);
    check('Space → 第 2 页', (await pageInfo(page)).pageIndex === 2);

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'prev' } })));
    await waitPageIndex(page, 1);
    check('音量键 prev（readest:volume-key）→ 第 1 页', (await pageInfo(page)).pageIndex === 1);

    // 第 1 页再按 prev → 上一章（没有上一章则停在第 1 页）
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'prev' } })));
    await delay(350);
    check('第一章首页再 prev 保持第 1 页（边界安全）', (await pageInfo(page)).pageIndex === 1 && (await pageInfo(page)).chapterTitle === ch1);

    // 点击左侧翻页区（主区域左 24%）→ 边界；右侧点击区 → 第 2 页
    const vp = page.viewportSize();
    await page.mouse.click(vp.width - 40, 450);
    await waitPageIndex(page, 2);
    check('点击右侧翻页区 → 第 2 页', (await pageInfo(page)).pageIndex === 2);
    await page.mouse.click(40, 450);
    await waitPageIndex(page, 1);
    check('点击左侧翻页区 → 第 1 页', (await pageInfo(page)).pageIndex === 1);

    // 翻页栏按钮
    await page.locator('[data-page-next]').click();
    await waitPageIndex(page, 2);
    await page.locator('[data-page-prev]').click();
    await waitPageIndex(page, 1);
    check('翻页栏 prev/next 按钮可用', (await pageInfo(page)).pageIndex === 1);

    // 跳到末页 → 音量键 next 进入下一章首页；再 prev 回到上一章末页
    const total = (await pageInfo(page)).pageCount;
    await page.locator('[data-page-next]').click();
    await waitPageIndex(page, 2);
    // 若超过 2 页继续翻到末页
    let guard = 0;
    while ((await pageInfo(page)).pageIndex < (await pageInfo(page)).pageCount && guard < 12) {
      await page.keyboard.press('ArrowRight');
      await delay(280);
      guard += 1;
    }
    const lastCh1 = await pageInfo(page);
    check('到达第 1 章末页', lastCh1.pageIndex === lastCh1.pageCount && lastCh1.chapterTitle === ch1, { page: lastCh1.pageIndex, count: lastCh1.pageCount });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' } })));
    await page.waitForFunction((t) => (document.querySelector('.reader-toolbar-chapter')?.textContent || '').trim() !== t, ch1, { timeout: 6000 });
    await waitPageIndex(page, 1);
    const ch2 = await pageInfo(page);
    check('第 1 章末页按音量 next → 进入第 2 章首页（第 1 页）', ch2.chapterTitle !== ch1 && ch2.pageIndex === 1, { title: ch2.chapterTitle, idx: ch2.pageIndex, count: ch2.pageCount });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'prev' } })));
    await page.waitForFunction((t) => (document.querySelector('.reader-toolbar-chapter')?.textContent || '').trim() === t, ch1, { timeout: 6000 });
    await delay(350);
    const backCh1 = await pageInfo(page);
    check('第 2 章首页按音量 prev → 回到第 1 章末页', backCh1.chapterTitle === ch1 && backCh1.pageIndex === backCh1.pageCount, { idx: backCh1.pageIndex, count: backCh1.pageCount, ch: backCh1.chapterTitle });
    void total;
  });

  await step('3. 分页重排：字号变化与窗口尺寸变化后保持锚点段落所在页', async () => {
    // 先回到第 1 章第 1 页
    while ((await pageInfo(page)).pageIndex > 1) {
      await page.keyboard.press('ArrowLeft');
      await delay(260);
    }
    await waitPageIndex(page, 1);
    // 到第 2 页（若只有 1 页则跳过锚点跨页断言，但仍验证重排）
    if ((await pageInfo(page)).pageCount >= 2) {
      await page.keyboard.press('ArrowRight');
      await waitPageIndex(page, 2);
    }
    const before = await pageInfo(page);
    const anchor = before.anchorId;
    check('分页锚点段落（当前页首个块）可读取', Number.isInteger(anchor) && anchor >= 0, { anchor, page: before.pageIndex, visible: before.visibleIds });
    // 字号 +2：打开排版面板点两次「增大字号」
    await openAppearance(page);
    await page.locator('[data-step="font-plus"]').click();
    await page.locator('[data-step="font-plus"]').click();
    await closeAppearance(page);
    await delay(450);
    const afterFont = await pageInfo(page);
    const reflowed =
      afterFont.pageCount !== before.pageCount ||
      afterFont.flowSW !== before.flowSW ||
      afterFont.pageIndex !== before.pageIndex ||
      JSON.stringify(afterFont.visibleIds) !== JSON.stringify(before.visibleIds);
    check('增大字号后重新分页（页容/页数或可见块变化），锚点段落仍在当前页', afterFont.visibleIds.includes(anchor) && reflowed, { anchor, before: { page: before.pageIndex, count: before.pageCount, flowSW: before.flowSW, visible: before.visibleIds }, after: { page: afterFont.pageIndex, count: afterFont.pageCount, flowSW: afterFont.flowSW, visible: afterFont.visibleIds } });
    const fontState = await pageInfo(page);
    // 视口缩窄到 1060 → 内宽 980 < 1000 → 单列
    await page.setViewportSize({ width: 1060, height: 820 });
    await delay(550);
    const narrow = await pageInfo(page);
    check('窗口缩窄后自动改单列（列间距 0，跨页宽 720），锚点段落仍在当前页', narrow.colGap === 0 && narrow.spreadW === 720 && narrow.frameBox.w === 720 && narrow.visibleIds.includes(anchor), { colGap: narrow.colGap, spreadW: narrow.spreadW, frame: narrow.frameBox, visible: narrow.visibleIds, anchor });
    await page.setViewportSize({ width: 1440, height: 900 });
    await delay(550);
    const wide = await pageInfo(page);
    check('窗口恢复 1440 后回到双列，锚点段落仍在当前页', wide.colGap === 56 && wide.spreadW === 1200 && wide.visibleIds.includes(anchor), { colGap: wide.colGap, spreadW: wide.spreadW, visible: wide.visibleIds, anchor });
    await shot(page, 'page-desktop-reflow');
    // 还原字号（两次减小）供后续测试使用
    await openAppearance(page);
    await page.locator('[data-step="font-minus"]').click();
    await page.locator('[data-step="font-minus"]').click();
    await closeAppearance(page);
    await delay(400);
    void fontState;
  });

  await step('4. 页码恢复：刷新后仍停留在保存页（DB 进度锚点）', async () => {
    while ((await pageInfo(page)).pageIndex > 1) {
      await page.keyboard.press('ArrowLeft');
      await delay(260);
    }
    await waitPageIndex(page, 1);
    const count = (await pageInfo(page)).pageCount;
    let target = Math.min(2, count);
    await page.keyboard.press('ArrowRight');
    await waitPageIndex(page, target);
    const saved = await pageInfo(page);
    const anchor = saved.anchorId;
    await delay(900);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await page.waitForSelector('[data-page-pager]');
    await delay(600);
    const restored = await pageInfo(page);
    check('刷新后仍为 page 布局并恢复到保存页', restored.layout === 'page' && restored.pageIndex === target && restored.visibleIds.includes(anchor), { target, anchor, restored: { idx: restored.pageIndex, count: restored.pageCount, visible: restored.visibleIds }, saved: { idx: saved.pageIndex } });
    await goLibrary(page);
    await openBook(page, '慢读的艺术');
    await page.waitForSelector('[data-page-pager]');
    await delay(600);
    const reopened = await pageInfo(page);
    check('返回书库再打开仍恢复该页', reopened.pageIndex === target && reopened.visibleIds.includes(anchor), { idx: reopened.pageIndex, visible: reopened.visibleIds, anchor });
    target = reopened.pageIndex;
    void target;
  });

  await step('5. 切回 scroll：无翻页栏并从分页锚点段落继续阅读', async () => {
    const before = await pageInfo(page);
    const anchor = before.anchorId;
    await setLayout(page, 'scroll');
    await delay(500);
    const after = await pageInfo(page);
    check('切回 scroll：标记恢复、翻页栏移除', after.layout === 'scroll' && after.pagerBox === null);
    const anchorPos = await page.evaluate((id) => {
      const el = document.querySelector(`[data-source-block][data-block-id="${id}"]`);
      const main = document.querySelector('[data-reader-scroll]');
      if (!el || !main) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), scrollTop: Math.round(main.scrollTop) };
    }, anchor);
    check('scroll 布局定位到分页时的锚点段落（段落位于视口上部）', Boolean(anchorPos && anchorPos.top >= 0 && anchorPos.top < 260), { anchor, anchorPos });
    await shot(page, 'scroll-restored');
  });

  await step('6. 选区标注：真实鼠标拖选 → 浮层 → 高亮色；刷新 / 换主题 / 翻页仍保持', async () => {
    // 回到书首顶部，确保前两个段落可见
    await page.evaluate(() => { const m = document.querySelector('[data-reader-scroll]'); if (m) m.scrollTop = 0; });
    await delay(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    const blockText = await page.evaluate(() => {
      const p = document.querySelector('[data-source-block][data-block-id="0"] .reader-prose');
      return (p?.textContent || '').replace(/\s+/g, '');
    });
    const drag = await dragSelect(page, { fromBlock: 0, fromOffset: 4, toBlock: 0, toOffset: 16 });
    await waitSelectionPopover(page, 'new');
    const popInfo = await page.evaluate(() => ({
      mode: document.querySelector('[data-selection-popover]')?.getAttribute('data-selection-mode'),
      quote: (document.querySelector('[data-selection-quote]')?.textContent || '').replace(/[“”]/g, ''),
      colors: Array.from(document.querySelectorAll('[data-selection-popover] [data-selection-color]')).map((b) => b.getAttribute('data-selection-color')),
    }));
    check('真实鼠标拖选后弹出新建浮层，提供 4 种高亮色', popInfo.mode === 'new' && popInfo.colors.join(',') === 'yellow,green,blue,pink', { selected: drag.length, pop: popInfo });
    check('浮层摘要与选区文字一致', popInfo.quote.length >= 4 && drag.replace(/\s+/g, '').includes(popInfo.quote.slice(0, 4).replace(/\s+/g, '')), { drag: drag.slice(0, 30), quote: popInfo.quote.slice(0, 30) });
    await page.locator('[data-selection-popover] [data-selection-color="yellow"]').click();
    await delay(450);
    const afterHighlight = await pageInfo(page);
    const yellow = afterHighlight.marks.filter((m) => m.color === 'yellow');
    check('点击黄色 → 生成高亮标记、浮层关闭、toast 提示', yellow.length >= 1 && afterHighlight.marks.length === yellow.length && (await page.locator('[data-selection-popover]').count()) === 0, { marks: afterHighlight.marks.map((m) => ({ t: m.text, c: m.color })) });
    check('高亮文字与选区一致', yellow.map((m) => m.text).join('') === popInfo.quote, { marked: yellow.map((m) => m.text).join(''), quote: popInfo.quote });
    const db1 = await readDB(page);
    check('IndexedDB 升级为 v5 并写入独立 selectionAnnotations store', db1.version === 5 && db1.stores.includes('selectionAnnotations') && db1.stores.includes('annotations') && db1.selections.length === 1, { version: db1.version, stores: db1.stores, count: db1.selections.length });
    const rec = db1.selections[0];
    check(
      '锚点字段完整：blockId + start/end（长度与 quote 一致）+ quote + contextBefore/After + color',
      rec &&
        rec.ranges.length === 1 &&
        rec.ranges[0].blockId === 0 &&
        rec.ranges[0].start === 4 &&
        rec.ranges[0].end > rec.ranges[0].start &&
        rec.ranges[0].end - rec.ranges[0].start === rec.quote.length &&
        rec.quote === popInfo.quote &&
        rec.quote.length > 0 &&
        typeof rec.contextBefore === 'string' &&
        rec.contextBefore.length > 0 &&
        typeof rec.contextAfter === 'string' &&
        rec.color === 'yellow',
      rec ? { ranges: rec.ranges, quote: rec.quote.slice(0, 20), before: rec.contextBefore, after: rec.contextAfter } : null,
    );
    check('旧 annotations store 未混入选区记录', db1.annotations.length === 0, db1.annotations.length);
    const textNow = await page.evaluate(() => (document.querySelector('[data-source-block][data-block-id="0"] .reader-prose')?.textContent || '').replace(/\s+/g, ''));
    check('DOM 原文未改变（标记只包装文本节点）', textNow === blockText, { before: blockText.length, after: textNow.length });

    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(550);
    const reloaded = await pageInfo(page);
    check('刷新后高亮标记仍在（颜色/文字保持）', reloaded.marks.length === 1 && reloaded.marks[0].color === 'yellow' && reloaded.marks[0].text === popInfo.quote, reloaded.marks);

    // 换主题（夜间）后标记仍在
    await openAppearance(page);
    await page.locator('[data-theme-option="dark"]').click();
    await closeAppearance(page);
    await delay(350);
    const darkMarks = await pageInfo(page);
    check('切换夜间主题后高亮标记仍保持且颜色属性不变', darkMarks.marks.length === 1 && darkMarks.marks[0].color === 'yellow' && darkMarks.marks[0].text === popInfo.quote, darkMarks.marks);
    await openAppearance(page);
    await page.locator('[data-theme-option="paper"]').click();
    await closeAppearance(page);
    await delay(250);
    globalThis.__firstQuote = popInfo.quote;
    globalThis.__blockText0 = blockText;
  });

  await step('7. 选区笔记：多块选区 + 带上下文笔记（含 untrusted 文本安全）；编辑颜色、再编辑笔记、删除', async () => {
    // 多块拖选：块 0 末尾到块 1 中部
    const t0 = await page.evaluate(() => (document.querySelector('[data-source-block][data-block-id="0"] .reader-prose')?.textContent || '').length);
    const t1 = await page.evaluate(() => (document.querySelector('[data-source-block][data-block-id="1"] .reader-prose')?.textContent || '').length);
    await page.evaluate(() => { const m = document.querySelector('[data-reader-scroll]'); if (m) m.scrollTop = 0; });
    await delay(350);
    await dragSelect(page, { fromBlock: 0, fromOffset: Math.max(0, t0 - 8), toBlock: 1, toOffset: Math.min(t1 - 2, 10) });
    await waitSelectionPopover(page, 'new');
    const multiQuote = (await page.locator('[data-selection-quote]').innerText()).replace(/[“”]/g, '').replace(/\s+/g, '');
    await page.locator('[data-selection-note-toggle]').click();
    const noteText = '想法 <img src=x onerror="window.__xss=1"> & 笔记';
    await page.locator('[data-selection-note-input]').fill(noteText);
    await page.locator('[data-selection-note-save]').click();
    await delay(500);
    const afterNote = await pageInfo(page);
    const db2 = await readDB(page);
    const sel2 = db2.selections.find((s) => s.note && s.quote.includes('\n'));
    check('跨块选择生成多个 ranges 的带笔记标注', Boolean(sel2) && sel2.ranges.length === 2 && sel2.ranges[0].blockId === 0 && sel2.ranges[1].blockId === 1, sel2 ? { ranges: sel2.ranges, quote: sel2.quote.slice(0, 30) } : null);
    check('笔记原文（含类似 HTML 的不可信文本）原样存储，不生成任何 HTML 节点', Boolean(sel2) && sel2.note === noteText && (await page.locator('img[src="x"]').count()) === 0 && (await page.evaluate(() => window.__xss)) === undefined, sel2 ? { note: sel2.note } : null);
    check('带笔记标注的标记带 data-has-note=1 且跨两块显示', afterNote.marks.some((m) => m.note) && afterNote.marks.filter((m) => m.id === sel2.id).length >= 2, afterNote.marks.map((m) => ({ t: m.text, n: m.note, id: m.id.slice(0, 6) })));
    check('多块选区 quote 与选区内容一致', multiQuote.length > 0 && sel2.quote.replace(/\s+/g, '').endsWith(multiQuote.slice(-6)), { quote: sel2.quote.slice(0, 40) });
    await dismissToasts(page);

    // 点击已有的黄色高亮 → 编辑浮层：改色为蓝色
    const yellowMark = page.locator('mark.selection-mark[data-color="yellow"]').first();
    await yellowMark.scrollIntoViewIfNeeded().catch(() => {});
    await delay(200);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await yellowMark.click();
    await waitSelectionPopover(page, 'edit');
    const editInfo = await page.evaluate(() => ({
      mode: document.querySelector('[data-selection-popover]')?.getAttribute('data-selection-mode'),
      activeColor: document.querySelector('[data-selection-popover] [data-selection-color][aria-pressed="true"]')?.getAttribute('data-selection-color'),
      hasDelete: !!document.querySelector('[data-selection-delete]'),
    }));
    check('点击已有高亮打开编辑浮层（当前颜色选中、有删除按钮）', editInfo.mode === 'edit' && editInfo.activeColor === 'yellow' && editInfo.hasDelete, editInfo);
    await page.locator('[data-selection-popover] [data-selection-color="blue"]').click();
    await delay(450);
    const db3 = await readDB(page);
    const blueRec = db3.selections.find((s) => s.id === db3.selections.find((x) => x.quote === globalThis.__firstQuote)?.id);
    check('编辑浮层改色 → 持久化为蓝色且标记 data-color 同步', Boolean(blueRec) && blueRec.color === 'blue' && (await page.locator('mark.selection-mark[data-color="blue"]').count()) >= 1, { color: blueRec?.color });
    await page.keyboard.press('Escape');
    await delay(250);

    // 带笔记的标注：点击 → 文本域预填 → 追加文字保存 → 刷新后仍在 → 删除
    const noteMark = page.locator('mark.selection-mark[data-has-note="1"]').first();
    if ((await noteMark.count()) === 0) {
      await page.evaluate(() => { const m = document.querySelector('[data-reader-scroll]'); if (m) m.scrollTop = 260; });
      await delay(300);
    }
    await page.locator('mark.selection-mark[data-has-note="1"]').first().scrollIntoViewIfNeeded().catch(() => {});
    await delay(200);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.locator('mark.selection-mark[data-has-note="1"]').first().click();
    await waitSelectionPopover(page, 'edit');
    const prefilled = await page.locator('[data-selection-note-input]').inputValue();
    check('再次打开带笔记标注时笔记内容预填', prefilled === noteText, prefilled);
    await page.locator('[data-selection-note-input]').fill(`${noteText}（已补充）`);
    await page.locator('[data-selection-note-save]').click();
    await delay(450);
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(550);
    const db4 = await readDB(page);
    const edited = db4.selections.find((s) => s.note && s.note.includes('（已补充）'));
    check('再编辑笔记保存并在刷新后持久', Boolean(edited) && db4.selections.length === 2, { count: db4.selections.length, note: edited?.note?.slice(0, 20) });
    const persistedMarks = (await pageInfo(page)).marks;
    const blue = persistedMarks.find((m) => m.color === 'blue' && !m.note);
    check('刷新后蓝色高亮（改色结果）与带笔记标记同时存在', persistedMarks.length >= 2 && Boolean(blue) && persistedMarks.some((m) => m.note), persistedMarks.map((m) => ({ t: m.text, c: m.color, n: m.note })));

    // 删除蓝色高亮
    await page.locator('mark.selection-mark[data-color="blue"]').first().scrollIntoViewIfNeeded().catch(() => {});
    await delay(200);
    await page.locator('mark.selection-mark[data-color="blue"]').first().click();
    await waitSelectionPopover(page, 'edit');
    await page.locator('[data-selection-delete]').click();
    await delay(450);
    const db5 = await readDB(page);
    check('删除标注：DB 仅剩带笔记的选区记录，蓝色标记消失', db5.selections.length === 1 && db5.selections[0].note && (await page.locator('mark.selection-mark[data-color="blue"]').count()) === 0, { remaining: db5.selections.length });
    await dismissToasts(page);
    globalThis.__noteText = noteText;
  });

  await step('8. 分页模式下的选区标注：跨页保留、拖选、浮层优先于翻页', async () => {
    // 记录当前（scroll）选区标注数量与 DB
    const beforeDB = await readDB(page);
    await setLayout(page, 'page');
    await delay(500);
    const paged = await pageInfo(page);
    check('切换到 page 后选区标注仍在 DOM（带笔记高亮跨块 2 个标记，未被重排/innerHTML 重置清除）', paged.marks.length >= 2 && paged.marks.some((m) => m.note) && paged.marks.every((m) => m.color === 'yellow'), paged.marks.map((m) => ({ t: m.text, c: m.color, n: m.note })));
    const visibleProse = await page.evaluate(() => {
      const fr = document.querySelector('[data-page-frame]').getBoundingClientRect();
      const el = Array.from(document.querySelectorAll('[data-source-block] .reader-prose')).find((p) => {
        const r = p.getBoundingClientRect();
        return r.width > 150 && r.height > 20 && r.left >= fr.left - 1 && r.right <= fr.right + 1 && r.top >= fr.top && r.bottom <= fr.bottom;
      });
      if (!el) return null;
      const block = el.closest('[data-source-block]');
      return { blockId: Number(block.getAttribute('data-block-id')), len: (el.textContent || '').length };
    });
    check('当前页存在可选择的正文段落', Boolean(visibleProse && visibleProse.len > 20), visibleProse);
    const startIdx = (await pageInfo(page)).pageIndex;
    await dragSelect(page, { fromBlock: visibleProse.blockId, fromOffset: 2, toBlock: visibleProse.blockId, toOffset: Math.min(visibleProse.len, 14) });
    await waitSelectionPopover(page, 'new');
    await page.locator('[data-selection-popover] [data-selection-color="pink"]').click();
    await delay(450);
    const pinkInfo = await pageInfo(page);
    check('分页模式下拖选并保存粉色高亮', pinkInfo.marks.some((m) => m.color === 'pink') && (await readDB(page)).selections.length === beforeDB.selections.length + 1, { marks: pinkInfo.marks.length });
    await dismissToasts(page);

    // 再次拖选让浮层打开（不保存），点击右侧翻页区：第一次只关闭浮层不翻页，第二次才翻页
    const countBefore = (await pageInfo(page)).pageCount;
    if (countBefore > 1) {
      await dragSelect(page, { fromBlock: visibleProse.blockId, fromOffset: 2, toBlock: visibleProse.blockId, toOffset: Math.min(visibleProse.len, 10) });
      await waitSelectionPopover(page, 'new');
      const idxBefore = (await pageInfo(page)).pageIndex;
      const targetIdx = idxBefore < countBefore ? idxBefore + 1 : idxBefore - 1;
      await page.mouse.click(1400, 450);
      await delay(450);
      const afterFirst = await pageInfo(page);
      check('浮层打开时点击翻页区：仅关闭浮层、不翻页', afterFirst.pageIndex === idxBefore && (await page.locator('[data-selection-popover]').count()) === 0, { before: idxBefore, after: afterFirst.pageIndex });
      await page.mouse.click(1400, 450);
      await waitPageIndex(page, targetIdx);
      check('浮层关闭后再次点击翻页区才翻页', (await pageInfo(page)).pageIndex === targetIdx, { target: targetIdx });
      // 回到含有标注的页
      while ((await pageInfo(page)).pageIndex !== startIdx) {
        const cur = (await pageInfo(page)).pageIndex;
        await page.keyboard.press(cur > startIdx ? 'ArrowLeft' : 'ArrowRight');
        await delay(300);
      }
    }
    await shot(page, 'page-selection-pink');
    await dismissToasts(page);
  });

  await step('9. 旧版整段批注 / 笔记 / 书签 / 全文搜索与选区标注共存（不回退）', async () => {
    await setLayout(page, 'scroll');
    await delay(450);
    await dismissToasts(page);
    // 滚到块 3 附近，避免与已有选区重叠干扰；段落三按钮已移除，整段划线/笔记从选区浮层进入
    await page.evaluate(() => {
      const m = document.querySelector('[data-reader-scroll]');
      const el = document.querySelector('[data-source-block][data-block-id="3"]');
      if (m && el) m.scrollTop += el.getBoundingClientRect().top - 280;
    });
    await delay(500);
    const block = page.locator('[data-source-block][data-block-id="3"]');
    const wrapper = page.locator('[data-block-wrapper-id="3"]');
    await block.scrollIntoViewIfNeeded().catch(() => {});
    await delay(200);
    await dragSelect(page, { fromBlock: 3, fromOffset: 0, toBlock: 3, toOffset: 4 });
    await waitSelectionPopover(page, 'new');
    await page.locator('[data-selection-popover] [data-legacy-highlight]').click();
    await delay(500);
    check('旧版整段划线仍可从选区浮层操作并生效（.reader-source.is-highlighted）', await block.evaluate((el) => el.classList.contains('is-highlighted')));
    await page.locator('[data-selection-popover] [data-legacy-note-toggle]').click();
    await page.locator('[data-selection-popover] [data-legacy-note-input]').waitFor();
    await page.locator('[data-selection-popover] [data-legacy-note-input]').fill('旧版整段笔记');
    await page.locator('[data-selection-popover] [data-legacy-note-save]').click();
    await delay(550);
    check('旧版整段笔记仍可从选区浮层保存并显示卡片', (await wrapper.locator('.reader-note-card').count()) === 1 && (await wrapper.locator('.reader-note-card-text').innerText()).includes('旧版整段笔记'));
    // 旧版标注与选区标注分表存储（1 条旧 note + 2 条选区：带笔记黄色 + 粉色）
    const db = await readDB(page);
    check('旧 annotations（整段 highlight + note）与 selectionAnnotations 分开存储', db.annotations.length === 2 && db.annotations.some((a) => a.type === 'highlight') && db.annotations.some((a) => a.type === 'note') && db.selections.length === 2, { annotations: db.annotations.map((a) => a.type), selections: db.selections.length });

    // 书签
    await page.evaluate(() => { const m = document.querySelector('[data-reader-scroll]'); if (m) m.scrollTop = 900; });
    await delay(350);
    await page.locator('[data-toolbar-action="bookmark"]').click();
    await delay(400);
    const bm = await page.evaluate(() => ({ active: document.querySelector('[data-toolbar-action="bookmark"]')?.getAttribute('aria-pressed') || document.querySelector('[data-toolbar-action="bookmark"]')?.className, annotations: 0 }));
    const dbB = await readDB(page);
    check('书签仍可添加（annotations 新增 bookmark，与选区标注互不影响）', dbB.annotations.some((a) => a.type === 'bookmark') && dbB.selections.length === 2, { annotations: dbB.annotations.map((a) => a.type), bookmarks: bm.active });
    await dismissToasts(page);

    // 刷新后旧标注、书签与选区标注同时仍在
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(600);
    const afterReload = await pageInfo(page);
    const dbR = await readDB(page);
    check('刷新后选区标注仍渲染（含笔记与粉色高亮）', afterReload.marks.some((m) => m.note) && afterReload.marks.some((m) => m.color === 'pink'), afterReload.marks.map((m) => ({ c: m.color, n: m.note })));
    check('刷新后旧版整段笔记与书签仍在 DB 中', dbR.annotations.some((a) => a.type === 'note' && a.note === '旧版整段笔记') && dbR.annotations.some((a) => a.type === 'bookmark'), dbR.annotations.map((a) => a.type));

    // 全文搜索跳转（在 page 模式下也应定位到含命中块的页）
    await setLayout(page, 'page');
    await page.locator('[data-toolbar-action="search"]').click();
    await page.locator('[data-book-search]').waitFor({ timeout: 5000 });
    await page.locator('[data-search-input]').fill('读书');
    await page.locator('[data-search-result]').first().waitFor({ timeout: 6000 });
    const result = page.locator('[data-search-result]').first();
    const targetBlock = Number(await result.getAttribute('data-block-id'));
    const targetChapter = Number(await result.getAttribute('data-chapter-index'));
    const resultCount = await page.locator('[data-search-result]').count();
    await result.click();
    await delay(1000);
    const afterJump = await pageInfo(page);
    const searchClosed = (await page.locator('[data-book-search]').count()) === 0;
    check(
      '全文搜索命中跳转在分页模式下关闭面板并定位到命中块所在页',
      resultCount >= 1 && searchClosed && afterJump.layout === 'page' && afterJump.visibleIds.includes(targetBlock),
      { resultCount, targetBlock, targetChapter, page: afterJump.pageIndex, visible: afterJump.visibleIds, chapter: afterJump.chapterTitle, searchClosed },
    );
    await page.keyboard.press('Escape').catch(() => {});
    await delay(250);
  });

  await step('10. 朗读与 PDF 不受分页影响；PDF 固定页阅读', async () => {
    // PDF 导入并打开：即使在 page 布局偏好下仍是固定页 PDF 阅读器、无翻页栏
    await page.locator('[data-toolbar-action="back"]').first().click().catch(() => {});
    await delay(300);
    if (!(await page.locator('.lib-page').count())) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.locator('[data-toolbar-action="back"]').first().click().catch(() => {});
      await page.locator('.lib-page').waitFor();
    }
    await importFiles(page, path.join(fixtures, 'sample-multipage.pdf'));
    await bookCard(page, 'The Lantern Library PDF Fixture').waitFor({ timeout: 20000 });
    await dismissToasts(page);
    await bookCard(page, 'The Lantern Library PDF Fixture').locator('.book-card-cover-link').click();
    await page.locator('[data-pdf-viewer]').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-pdf-canvas]')?.getAttribute('data-pdf-rendered-page') === '1', null, { timeout: 15000 });
    const pdfInfo = await page.evaluate(() => ({ pager: !!document.querySelector('[data-page-pager]'), flow: !!document.querySelector('[data-page-flow]'), readerScroll: !!document.querySelector('[data-reader-scroll]'), rootLayout: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-layout') || null, indicator: document.querySelector('[data-pdf-page-indicator]')?.textContent || '', canvas: (() => { const c = document.querySelector('[data-pdf-canvas]'); return c ? { w: c.width, h: c.height } : null; })() }));
    check('PDF 打开为固定页 PDF 阅读器（无分页翻页栏/分页流/文本滚动容器，canvas 非空）', !pdfInfo.pager && !pdfInfo.flow && !pdfInfo.readerScroll && pdfInfo.rootLayout === null && pdfInfo.indicator.includes('第 1 / 4 页') && pdfInfo.canvas && pdfInfo.canvas.w > 300, pdfInfo);
    await page.locator('[data-pdf-next]').click();
    await page.waitForFunction(() => document.querySelector('[data-pdf-canvas]')?.getAttribute('data-pdf-rendered-page') === '2', null, { timeout: 15000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' } })));
    await page.waitForFunction(() => document.querySelector('[data-pdf-canvas]')?.getAttribute('data-pdf-rendered-page') === '3', null, { timeout: 15000 });
    check('PDF 仍保留自身翻页与音量键翻页（第 3 页）', (await page.locator('[data-pdf-page-indicator]').innerText()).includes('第 3 / 4 页'));
    await goLibrary(page);

    // 回到文本书 page 布局，验证朗读面板入口与（mock）朗读高亮仍工作
    await openBook(page, '慢读的艺术');
    await page.waitForSelector('[data-page-pager]').catch(() => {});
    await page.locator('[data-toolbar-action="tts"]').click();
    await page.locator('[data-tts-panel]').waitFor();
    const ttsPanel = await page.evaluate(() => ({ panel: !!document.querySelector('[data-tts-panel]'), status: document.querySelector('[data-tts-panel]')?.getAttribute('data-tts-status') }));
    check('文本阅读器（page 布局）仍可打开朗读面板', ttsPanel.panel && (ttsPanel.status === 'error' || ttsPanel.status === 'playing' || ttsPanel.status === 'idle'), ttsPanel);
    await page.locator('[data-tts-panel] [aria-label="关闭朗读面板"]').click().catch(() => {});
  });

  await desktop.close();

  // =========================================================================
  // 移动端 390×844：单列分页、触屏翻页/轻扫、触摸选区流水线
  // =========================================================================
  await step('11. 移动端 390×844：单列分页、触屏点击/轻扫翻页、翻页栏不破版', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = attach(await ctx.newPage());
    await p.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await p.locator('.lib-page').waitFor();
    await p.waitForSelector('article.book-card');
    await openBook(p, '慢读的艺术');
    await setLayout(p, 'page');
    await p.waitForSelector('[data-page-pager]');
    await delay(500);
    const info = await pageInfo(p);
    check('移动端 page 布局自动单列（列间距 0、跨页宽 350）', info.layout === 'page' && info.colGap === 0 && info.spreadW === 350 && info.frameBox.w === 350 && info.colWidth === 350, { colGap: info.colGap, spreadW: info.spreadW, colWidth: info.colWidth, frame: info.frameBox });
    check('移动端无页面级横向溢出、翻页栏在视口内', info.mainSW <= info.innerW + 1 && info.pagerBox && info.pagerBox.x >= 0 && info.pagerBox.right <= info.innerW && info.pagerBox.bottom <= info.innerH, { mainSW: info.mainSW, innerW: info.innerW, pager: info.pagerBox });
    check('移动端第 1 页有内容且可分页', info.pageIndex === 1 && info.pageCount >= 2 && info.visibleIds.length >= 1, { count: info.pageCount, visible: info.visibleIds });
    await shot(p, 'mobile-page-p1');
    // 触屏点击右侧翻页区（x=360 在右 24% 内）
    await p.touchscreen.tap(360, 430);
    await waitPageIndex(p, 2);
    check('触屏点击右侧翻页区 → 第 2 页', (await pageInfo(p)).pageIndex === 2);
    await p.touchscreen.tap(30, 430);
    await waitPageIndex(p, 1);
    check('触屏点击左侧翻页区 → 第 1 页', (await pageInfo(p)).pageIndex === 1);
    // 合成 pointer 事件模拟左右轻扫（真实触摸屏由 PointerEvent 传递）
    const swipe = (fromX, toX) =>
      p.evaluate(({ fx, tx }) => {
        const main = document.querySelector('[data-reader-scroll]');
        const mk = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: 420 });
        main.dispatchEvent(mk('pointerdown', fx));
        main.dispatchEvent(mk('pointerup', tx));
      }, { fx: fromX, tx: toX });
    await swipe(330, 110);
    await waitPageIndex(p, 2);
    check('触屏向左轻扫 → 下一页', (await pageInfo(p)).pageIndex === 2);
    await swipe(80, 310);
    await waitPageIndex(p, 1);
    check('触屏向右轻扫 → 上一页', (await pageInfo(p)).pageIndex === 1);
    await p.locator('[data-page-next]').tap();
    await waitPageIndex(p, 2);
    check('移动端翻页栏按钮可点按', (await pageInfo(p)).pageIndex === 2);

    // 触摸选区流水线：合成 selection + touch pointer 事件 → 浮层在视口内 → 点按粉色保存
    await p.locator('[data-page-prev]').tap();
    await waitPageIndex(p, 1);
    const visibleProse = await p.evaluate(() => {
      const fr = document.querySelector('[data-page-frame]').getBoundingClientRect();
      const el = Array.from(document.querySelectorAll('[data-source-block] .reader-prose')).find((pr) => {
        const r = pr.getBoundingClientRect();
        return r.width > 150 && r.height > 20 && r.left >= fr.left - 1 && r.right <= fr.right + 1 && r.top >= fr.top + 10 && r.bottom <= fr.bottom - 10;
      });
      if (!el) return null;
      return { blockId: Number(el.closest('[data-source-block]').getAttribute('data-block-id')) };
    });
    check('移动端当前页有可选择段落', Boolean(visibleProse), visibleProse);
    const touchDragInfo = await p.evaluate((blockId) => {
      const prose = document.querySelector(`[data-source-block][data-block-id="${blockId}"] .reader-prose`);
      const walker = document.createTreeWalker(prose, 4);
      const nodes = [];
      let n = walker.nextNode();
      while (n) {
        let skip = false;
        let cur = n.parentElement;
        while (cur && cur !== prose) { if (cur.tagName === 'RT' || cur.tagName === 'RP') { skip = true; break; } cur = cur.parentElement; }
        if (!skip) nodes.push(n);
        n = walker.nextNode();
      }
      const total = nodes.reduce((s, t) => s + t.data.length, 0);
      const locate = (offset) => { let rem = offset; for (const t of nodes) { if (rem <= t.data.length) return { node: t, local: rem }; rem -= t.data.length; } const last = nodes[nodes.length - 1]; return { node: last, local: last.data.length }; };
      const s = locate(Math.min(4, total - 2));
      const e = locate(Math.min(total - 2, 14));
      const range = document.createRange();
      range.setStart(s.node, s.local);
      range.setEnd(e.node, e.local);
      const r = range.getBoundingClientRect();
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const main = document.querySelector('[data-reader-scroll]');
      const mk = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y });
      main.dispatchEvent(mk('pointerdown', r.left + 4, r.top + r.height / 2));
      main.dispatchEvent(mk('pointerup', r.left + 4, r.top + r.height / 2));
      document.dispatchEvent(new Event('selectionchange'));
      return { selected: sel.toString(), x: r.left, y: r.top };
    }, visibleProse.blockId);
    await p.locator('[data-selection-popover][data-selection-mode="new"]').waitFor({ timeout: 6000 });
    await delay(200);
    const touchPop = await p.evaluate(() => {
      const el = document.querySelector('[data-selection-popover]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), mode: el.getAttribute('data-selection-mode'), colors: el.querySelectorAll('[data-selection-color]').length };
    });
    check('触摸选区（selectionchange + pointerType=touch）弹出浮层，完整位于 390 视口内', Boolean(touchPop) && touchPop.x >= 0 && touchPop.right <= 391 && touchPop.y >= 0 && touchPop.bottom <= 845 && touchPop.colors === 4, { touchPop, selected: touchDragInfo.selected });
    await shot(p, 'mobile-selection-popover');
    const pinkBox = await p.locator('[data-selection-popover] [data-selection-color="pink"]').boundingBox();
    await p.touchscreen.tap(pinkBox.x + pinkBox.width / 2, pinkBox.y + pinkBox.height / 2);
    await delay(500);
    const mobileMarks = await pageInfo(p);
    check('移动端触摸选区保存粉色高亮并持久化到 DB', mobileMarks.marks.some((m) => m.color === 'pink') && (await readDB(p)).selections.some((s) => s.color === 'pink'), mobileMarks.marks.map((m) => ({ t: m.text, c: m.color })));
    await dismissToasts(p);
    await shot(p, 'mobile-page-pink');
    await ctx.close();
  });

  await step('12. 运行时健康检查（无外部请求 / 无脚本错误 / 无 4xx）', async () => {
    check('无外部网络请求', runtime.externalRequests.length === 0, runtime.externalRequests.slice(0, 5));
    check('无页面脚本错误与 console.error', runtime.pageErrors.length === 0 && runtime.consoleErrors.length === 0, { pageErrors: runtime.pageErrors.slice(0, 3), consoleErrors: runtime.consoleErrors.slice(0, 3) });
    check('无 4xx/5xx 与失败的同源请求', runtime.badResponses.length === 0 && runtime.failedRequests.length === 0, { bad: runtime.badResponses.slice(0, 5), failed: runtime.failedRequests.slice(0, 5) });
  });
} catch (error) {
  console.error('[qa-v130] fatal:', error);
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
  version: APP_VERSION,
  totalChecks,
  passedChecks,
  failedChecks: totalChecks - passedChecks,
  screenshots: runtime.screenshots,
  steps: steps.map((s) => ({ name: s.name, ok: s.ok, error: s.error, checks: s.checks })),
};
await writeFile(path.join(work, 'qa-v130-result.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(`\n[qa-v130] ${passedChecks}/${totalChecks} checks passed, ${failed.length} failed step(s)`);
if (failed.length > 0) {
  for (const f of failed) console.log(`  FAILED: ${f.name}${f.error ? ` — ${f.error.split('\n')[0]}` : ''}`);
  process.exitCode = 1;
}
