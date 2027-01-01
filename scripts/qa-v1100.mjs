// QA for Read I.N.G v1.10.0 (MOBI 6 slice):
// - version / DB v5 compatibility, settings About text, .mobi accept
// - import original no-DRM MOBI (PalmDOC, UTF-8, NCX TOC, cover + inline image)
// - reader: TOC chapters, inline image, HTML sanitization (no script execution),
//   in-book search jump, progress persistence + reload restore, library full-text search
// - DRM / KF8 / corrupt / HUFF / LZ77 fixtures rejected with readable errors, library unchanged
// - full ZIP backup roundtrip with original .mobi bytes byte-identical, restore and re-export
// - 390x844 mobile layout, screenshots docs/screenshots/v1100-*.png
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4310';
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v1100');
const fixturesDir = path.join(work, 'fixtures');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const APP_VERSION = `v${pkg.version}`;
await mkdir(shots, { recursive: true });
await mkdir(fixturesDir, { recursive: true });

const steps = [];
let activeStep = null;
const runtime = { consoleErrors: [], pageErrors: [], badResponses: [], failedRequests: [], externalRequests: [], screenshots: [] };
let currentLabel = '';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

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
  const file = `v1100-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(280);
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
async function importLibraryFiles(page, files) {
  await page.locator('[data-testid="library-file-input"]').setInputFiles(files);
  await page.waitForFunction(
    () => !document.querySelector('.btn-import:disabled') && !document.querySelector('.lib-importing'),
    null,
    { timeout: 30000 },
  );
  await delay(350);
}
async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');
  await delay(300);
}
async function openSettings(page) {
  await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
  await page.locator('.set-about').waitFor();
  await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
  await delay(250);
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
          const out = { version: db.version, stores: Array.from(db.objectStoreNames) };
          const reqs = {
            books: tx.objectStore('books').getAll(),
            bookFiles: tx.objectStore('bookFiles').getAll(),
            progress: tx.objectStore('progress').getAll(),
            settings: tx.objectStore('settings').get('app'),
          };
          tx.oncomplete = () => {
            out.books = reqs.books.result.map((b) => ({
              id: b.id,
              title: b.title,
              author: b.author,
              format: b.format,
              language: b.language,
              chapterCount: b.chapters.length,
              chapterTitles: b.chapters.map((c) => c.title),
              totalWords: b.totalWords,
              cover: typeof b.coverUrl === 'string' ? b.coverUrl.slice(0, 32) : '',
              firstBlockText: b.chapters[0]?.blocks?.[0]?.text || '',
            }));
            out.bookFiles = reqs.bookFiles.result.map((f) => ({
              bookId: f.bookId,
              size: f.size,
              sha256: f.sha256,
              fileName: f.fileName,
              mediaType: f.mediaType,
              dataLength: f.data?.byteLength ?? 0,
            }));
            out.progress = reqs.progress.result.map((p) => ({ bookId: p.bookId, chapterIndex: p.chapterIndex, anchorBlockId: p.anchorBlockId, percent: p.percent }));
            out.settings = reqs.settings.result;
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}
async function verifyBackupArchive(file) {
  const bytes = await readFile(file);
  const zip = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse(await zip.file('read-ing-backup.json').async('string'));
  const files = new Map();
  for (const entry of manifest.files) {
    const data = await zip.file(entry.path).async('nodebuffer');
    if (data.length !== entry.size || sha256(data) !== entry.sha256) throw new Error(`manifest file mismatch: ${entry.path}`);
    files.set(entry.path, data);
  }
  return { manifest, files };
}

// ---------------------------------------------------------------------------
// Fixtures: original valid MOBI + derived malicious/corrupt copies
// ---------------------------------------------------------------------------
const zhPath = path.join(root, 'tests', 'fixtures', 'sample-original-zh.mobi');
const cpPath = path.join(root, 'tests', 'fixtures', 'sample-original-cp1252.mobi');
const kf8Path = path.join(root, 'tests', 'fixtures', 'sample-kf8-reject.azw3');
const zhBytes = await readFile(zhPath);
const zhHash = sha256(zhBytes);
const cpBytes = await readFile(cpPath);
const cpHash = sha256(cpBytes);
const r0 = zhBytes.readUInt32BE(78);

async function writeDerived(name, bytes) {
  const p = path.join(fixturesDir, name);
  await writeFile(p, bytes);
  return p;
}
const drm = Buffer.from(zhBytes);
drm.writeUInt16BE(2, r0 + 12);
const drmPath = await writeDerived('drm-encryption.mobi', drm);
const drmField = Buffer.from(zhBytes);
drmField.writeUInt32BE(0, r0 + 0xa8);
const drmFieldPath = await writeDerived('drm-field.mobi', drmField);
const truncatedPath = await writeDerived('truncated.mobi', zhBytes.subarray(0, Math.floor(zhBytes.length / 2)));
const huff = Buffer.from(zhBytes);
huff.writeUInt16BE(17480, r0);
const huffPath = await writeDerived('huff-unsupported.mobi', huff);
const lz = Buffer.from(zhBytes);
const rec1 = lz.readUInt32BE(78 + 8);
lz[rec1] = 0x80;
lz[rec1 + 1] = 0x08;
const lzPath = await writeDerived('lz77-oob.mobi', lz);
const badHeader = Buffer.from(zhBytes);
badHeader.writeUInt32BE(12, r0 + 20);
const badHeaderPath = await writeDerived('bad-header.mobi', badHeader);

// ---------------------------------------------------------------------------
// Server + Browser
// ---------------------------------------------------------------------------
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4310', '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
let browser = null;
let backupPath = '';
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block', acceptDownloads: true });
  const page = attach(await context.newPage());
  await openLibrary(page);

  await step('1. 版本 / 旧库兼容：v1.10.0、DB 仍 v5 10 stores、关于文案与 .mobi 选择器', async () => {
    const version = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本为 Read I.N.G ${APP_VERSION} · 读懂每一页`, version === `Read I.N.G ${APP_VERSION} · 读懂每一页`, version);
    const db = await readDB(page);
    check(
      'DB 仍为 v5、10 个 stores 未变（旧库 v2–v5 兼容，无新 store/迁移）',
      db.version === 5 &&
        db.stores.join(',') === 'annotations,bookFiles,books,pdfFiles,progress,selectionAnnotations,sessions,settings,translations,vocabulary',
      { version: db.version, stores: db.stores },
    );
    const accept = await page.locator('[data-testid="library-file-input"]').getAttribute('accept');
    check('.mobi 导入选择器接受 .mobi/.prc 与 MOBI MIME，不含 .azw3', accept.includes('.mobi') && accept.includes('.prc') && accept.includes('application/x-mobipocket-ebook') && !accept.includes('.azw3'), accept);
    await openSettings(page);
    const about = (await page.locator('.set-about').innerText()).replace(/\s+/g, ' ');
    check('设置关于页写明 MOBI 6（PalmDOC，无 DRM）且明确 KF8/AZW3 暂不支持', about.includes('MOBI 6') && about.includes('PalmDOC') && about.includes('KF8/AZW3 暂不支持') && !about.includes('MOBI/AZW3 后续支持'), about.slice(-260));
    await shot(page, 'settings-about');
    await openLibrary(page);
  });

  await step('2. 导入原创无 DRM MOBI（UTF-8 / PalmDOC / NCX 目录 / 封面）与 Windows-1252 样本', async () => {
    await importLibraryFiles(page, [zhPath, cpPath]);
    const db = await readDB(page);
    const zh = db.books.find((b) => b.title === '墨色灯塔：MOBI 原创样本');
    const cp = db.books.find((b) => b.title === 'Café by the Harbour');
    check(
      'UTF-8 MOBI 入库：标题/作者/2 章 NCX 目录/封面 data URL/字词计数',
      !!zh && zh.format === 'mobi' && zh.author === '林澈' && zh.chapterCount === 2 && zh.chapterTitles.join('|') === '第一章 潮声|第二章 灯芯' && zh.cover.startsWith('data:image/png;base64,') && zh.totalWords > 50,
      zh,
    );
    check(
      'Windows-1252 MOBI 入库：重音标题/作者与标题切章（2 章）正确解码',
      !!cp && cp.format === 'mobi' && cp.author === 'Renée Aubert' && cp.chapterCount === 2 && cp.chapterTitles.join('|') === 'Chapitre I — Le café|Chapitre II — La mer',
      cp,
    );
    const zhFile = db.bookFiles.find((f) => f.bookId === zh?.id);
    const cpFile = db.bookFiles.find((f) => f.bookId === cp?.id);
    check(
      'bookFiles 持久化原始字节：sha256/字节长度与夹具逐字节一致（.mobi、mediaType）',
      !!zhFile && zhFile.sha256 === zhHash && zhFile.size === zhBytes.length && zhFile.dataLength === zhBytes.length && zhFile.fileName === 'sample-original-zh.mobi' && zhFile.mediaType === 'application/x-mobipocket-ebook' && !!cpFile && cpFile.sha256 === cpHash && cpFile.size === cpBytes.length,
      { zh: zhFile, cp: cpFile },
    );
    const card = page.locator('article.book-card', { hasText: '墨色灯塔：MOBI 原创样本' });
    const badge = (await card.locator('.book-format-badge').innerText()).trim();
    check('书卡显示 MOBI 格式角标、作者与封面', badge === 'MOBI' && (await card.innerText()).includes('林澈') && (await card.locator('img').count()) >= 1, badge);
    await shot(page, 'library-mobi');
  });

  await step('3. 阅读器：章节/目录/内嵌插图渲染、HTML 净化不执行脚本、无外部请求', async () => {
    await page.locator('article.book-card', { hasText: '墨色灯塔：MOBI 原创样本' }).locator('.book-card-cover-link').click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(600);
    const info = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll('.reader-prose'));
      const imgs = Array.from(document.querySelectorAll('.reader-prose img'));
      const html = blocks.map((el) => el.innerHTML).join('\n');
      return {
        title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
        text: blocks.map((el) => el.innerText || '').join('\n'),
        html,
        imgs: imgs.map((img) => ({ src: (img.getAttribute('src') || '').slice(0, 32), alt: img.getAttribute('alt') || '', complete: img.complete, naturalWidth: img.naturalWidth })),
        scripts: document.querySelectorAll('.reader-prose script').length,
        xss: window.__mobiPwned,
        badAttrs: document.querySelectorAll('.reader-prose [onerror], .reader-prose [onclick], .reader-prose [style]').length,
        hasJsHref: /javascript:/i.test(html),
      };
    });
    check('第一章「第一章 潮声」：中文/英文正文、引用与列表渲染', info.title === '第一章 潮声' && info.text.includes('港口起雾的清晨') && info.text.includes('The harbour was quiet') && info.text.includes('阅读是缓慢的靠岸') && info.text.includes('铜制灯座'), { title: info.title, sample: info.text.slice(0, 120) });
    check(
      '正文插图内联为 data:image/png 且成功加载，保留 alt；不出现远程图片或危险 SVG',
      info.imgs.length === 1 && info.imgs[0].src.startsWith('data:image/png;base64,') && info.imgs[0].alt === '原创插图：灯塔与海面' && info.imgs[0].complete && info.imgs[0].naturalWidth > 0 && !info.html.includes('example.invalid/tracker.png') && !info.html.includes('data:image/svg'),
      info.imgs,
    );
    check('HTML 净化：无 script 元素、无事件/内联样式属性、无 javascript: 链接、脚本未执行', info.scripts === 0 && info.xss === undefined && info.badAttrs === 0 && !info.hasJsHref && info.text.includes('仍然正常显示'), { scripts: info.scripts, xss: info.xss, badAttrs: info.badAttrs, hasJsHref: info.hasJsHref });
    await shot(page, 'mobi-reader');

    // 目录切换到第二章；危险 SVG 图片记录被忽略
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    const toc = (await page.locator('[data-toc-drawer] [data-toc-index]').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    check('目录抽屉显示 NCX 两章标题', toc.length === 2 && toc[0].includes('第一章 潮声') && toc[1].includes('第二章 灯芯'), toc);
    await page.locator('[data-toc-drawer] [data-toc-index="1"]').click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 灯芯', null, { timeout: 6000 });
    await delay(450);
    const ch2 = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll('.reader-prose'));
      return {
        title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
        text: blocks.map((el) => el.innerText || '').join('\n'),
        imgs: document.querySelectorAll('.reader-prose img').length,
        scripts: document.querySelectorAll('.reader-prose script').length,
        xss: window.__mobiPwned,
      };
    });
    check('第二章「第二章 灯芯」：正文正确，非白名单位图记录被忽略，脚本仍未执行', ch2.title === '第二章 灯芯' && ch2.text.includes('防波堤') && ch2.text.includes('The lantern turned slowly') && ch2.imgs === 0 && ch2.scripts === 0 && ch2.xss === undefined, ch2);
    await shot(page, 'mobi-chapter2');
  });

  await step('4. 书内搜索跳转、阅读进度持久化与刷新恢复定位', async () => {
    // 先回到第一章，再用书内搜索跳到第二章
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await page.locator('[data-toc-drawer] [data-toc-index="0"]').click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第一章 潮声', null, { timeout: 6000 });
    await page.locator('[data-toolbar-action="search"]').click();
    await page.locator('[data-book-search]').waitFor();
    await page.locator('[data-search-input]').fill('防波堤');
    await page.locator('[data-search-result]').first().waitFor();
    const resultCount = await page.locator('[data-search-result]').count();
    const resultInfo = await page.locator('[data-search-result]').first().innerText();
    await page.locator('[data-search-result]').first().click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 灯芯', null, { timeout: 6000 });
    const jumpedTitle = (await page.locator('.reader-chapter-title').innerText()).trim();
    check('书内搜索「防波堤」命中并跳转到第二章对应段落', resultCount >= 1 && resultInfo.includes('防波堤') && jumpedTitle === '第二章 灯芯', { resultCount, resultInfo: resultInfo.replace(/\s+/g, ' ').slice(0, 120), jumpedTitle });
    await page.keyboard.press('Escape').catch(() => {});

    const dbAfterJump = await readDB(page);
    let progress = null;
    for (let i = 0; i < 40; i += 1) {
      const db = await readDB(page);
      progress = db.progress.find((p) => {
        const book = db.books.find((b) => b.title === '墨色灯塔：MOBI 原创样本');
        return p.bookId === book?.id;
      });
      if (progress && progress.chapterIndex === 1) break;
      await delay(250);
    }
    check('阅读进度写入 IndexedDB progress（chapterIndex=1，可为 0 基锚点）', !!progress && progress.chapterIndex === 1, progress);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 灯芯', null, { timeout: 8000 });
    const restoredTitle = (await page.locator('.reader-chapter-title').innerText()).trim();
    const restoredText = await page.evaluate(() => Array.from(document.querySelectorAll('.reader-prose')).map((el) => el.innerText || '').join('\n'));
    check('刷新后从本地进度恢复到第二章并显示正文', restoredTitle === '第二章 灯芯' && restoredText.includes('防波堤'), { restoredTitle, hasText: restoredText.includes('防波堤') });

    // 书库全文搜索命中 MOBI 正文并可跳转
    await openLibrary(page);
    await page.locator('[data-testid="library-search-mode-full"]').click();
    await page.locator('#library-search').fill('防波堤');
    await page.locator('[data-testid="library-search-result"]').first().waitFor({ timeout: 15000 });
    const libResult = (await page.locator('[data-testid="library-search-result"]').first().innerText()).replace(/\s+/g, ' ');
    const libGroup = (await page.locator('[data-testid="library-search-results"]').innerText()).replace(/\s+/g, ' ');
    const libMarks = await page.locator('[data-testid="library-search-result"] .lib-search-mark').allInnerTexts();
    check('书库全文搜索覆盖 MOBI 正文并高亮命中', libGroup.includes('墨色灯塔：MOBI 原创样本') && libResult.includes('防波堤') && libMarks.some((t) => t.includes('防波堤')), { libResult: libResult.slice(0, 120), libMarks });
    await shot(page, 'library-search-mobi');
    await page.locator('[data-testid="library-search-result"]').first().click();
    await page.locator('[data-reader-root]').waitFor();
    await delay(500);
    check('书库全文搜索结果可跳转到阅读器命中段落', (await page.locator('.reader-chapter-title').innerText()).trim() === '第二章 灯芯', await page.locator('.reader-chapter-title').innerText());
  });

  await step('5. DRM / KF8 / 损坏 / HUFF / LZ77 越界文件：可读错误且书库与 bookFiles 不变', async () => {
    await openLibrary(page);
    const before = await readDB(page);
    const badFiles = [
      [drmPath, /DRM\/加密/],
      [drmFieldPath, /DRM\/加密/],
      [kf8Path, /KF8\/AZW3/],
      [truncatedPath, /记录表被截断|超出文件范围|文件过短|正文不完整/],
      [huffPath, /HUFF\/CDIC/],
      [lzPath, /LZ77 回指越界/],
      [badHeaderPath, /MOBI 头长度无效/],
    ];
    const results = [];
    for (const [file, pattern] of badFiles) {
      await importLibraryFiles(page, [file]);
      const text = (await page.locator('.toast').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');
      results.push({ file: path.basename(file), ok: pattern.test(text), text: text.slice(0, 140) });
      await dismissToasts(page);
    }
    check('7 个恶意/DRM/KF8/损坏夹具全部被拒绝并显示可读中文错误', results.every((r) => r.ok), results);
    const after = await readDB(page);
    check(
      '拒绝路径不写库：书籍数、bookFiles 与 sha256 完全不变',
      after.books.length === before.books.length && after.bookFiles.length === before.bookFiles.length && JSON.stringify(after.bookFiles) === JSON.stringify(before.bookFiles),
      { books: after.books.length, files: after.bookFiles.length },
    );
  });

  await step('6. 完整 ZIP 备份：含 .mobi 原始字节；删除后合并导入还原，重开阅读并再次导出逐字节一致', async () => {
    await openSettings(page);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-testid="backup-export"]').click()]);
    backupPath = path.join(work, 'read-ing-backup-v1100.zip');
    await dl.saveAs(backupPath);
    const archive = await verifyBackupArchive(backupPath);
    const m = archive.manifest;
    const zhMeta = m.books.find((b) => b.format === 'mobi' && b.title === '墨色灯塔：MOBI 原创样本');
    const cpMeta = m.books.find((b) => b.format === 'mobi' && b.title === 'Café by the Harbour');
    const zhSrc = `files/books/${encodeURIComponent(zhMeta?.id || '')}.mobi`;
    const cpSrc = `files/books/${encodeURIComponent(cpMeta?.id || '')}.mobi`;
    check(
      `备份 appVersion=${pkg.version}、schema=1，2 本 MOBI 原始文件路径/哈希/字节与夹具一致`,
      m.appVersion === pkg.version && m.schemaVersion === 1 && m.summary.books === 5 && m.summary.originalFiles === 2 && !!zhMeta?.source && !!cpMeta?.source && zhMeta.source.path === zhSrc && cpMeta.source.path === cpSrc && sha256(archive.files.get(zhSrc)) === zhHash && sha256(archive.files.get(cpSrc)) === cpHash && archive.files.get(zhSrc).equals(zhBytes) && archive.files.get(cpSrc).equals(cpBytes),
      { summary: m.summary, zh: zhMeta?.source, cp: cpMeta?.source },
    );

    // 删除 2 本 MOBI（保留示例书），bookFiles 清空
    await openLibrary(page);
    for (const title of ['墨色灯塔：MOBI 原创样本', 'Café by the Harbour']) {
      const card = page.locator('article.book-card', { hasText: title });
      await card.hover();
      await card.locator('.book-card-del').click({ force: true });
      await page.locator('[data-confirm-action]').click();
      await page.waitForFunction((t) => !Array.from(document.querySelectorAll('.book-card-title')).some((el) => (el.textContent || '').includes(t)), title, { timeout: 8000 });
      await delay(200);
    }
    const afterDelete = await readDB(page);
    check('删除 MOBI 后仅剩 3 本示例书，bookFiles 级联清空（无残留原始字节）', afterDelete.books.length === 3 && afterDelete.bookFiles.length === 0, { books: afterDelete.books.length, files: afterDelete.bookFiles.length });

    await openSettings(page);
    await page.locator('[data-testid="backup-import-input"]').setInputFiles(backupPath);
    await page.locator('[data-testid="backup-preview"]').waitFor({ timeout: 15000 });
    await delay(250);
    await page.locator('[data-testid="backup-import-confirm"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 20000 });
    await delay(500);
    const restored = await readDB(page);
    const rZh = restored.books.find((b) => b.title === '墨色灯塔：MOBI 原创样本');
    const rCp = restored.books.find((b) => b.title === 'Café by the Harbour');
    const rZhFile = restored.bookFiles.find((f) => f.bookId === rZh?.id);
    const rCpFile = restored.bookFiles.find((f) => f.bookId === rCp?.id);
    check(
      '合并导入还原 2 本 MOBI 书籍与原始字节（sha256/长度与备份一致）',
      !!rZh && !!rCp && rZh.format === 'mobi' && rZh.chapterCount === 2 && rCp.format === 'mobi' && rZhFile?.sha256 === zhHash && rZhFile?.size === zhBytes.length && rZhFile?.dataLength === zhBytes.length && rCpFile?.sha256 === cpHash && rCpFile?.size === cpBytes.length,
      { zh: rZhFile, cp: rCpFile },
    );

    await openLibrary(page);
    await page.locator('article.book-card', { hasText: '墨色灯塔：MOBI 原创样本' }).locator('.book-card-cover-link').click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(500);
    let reopenedTitle = (await page.locator('.reader-chapter-title').innerText()).trim();
    if (reopenedTitle !== '第一章 潮声') {
      await page.locator('[data-toolbar-action="toc"]').click();
      await page.waitForSelector('[data-toc-drawer]');
      await page.locator('[data-toc-drawer] [data-toc-index="0"]').click();
      await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第一章 潮声', null, { timeout: 6000 });
      reopenedTitle = (await page.locator('.reader-chapter-title').innerText()).trim();
    }
    await delay(350);
    const reopened = await page.evaluate(() => ({
      title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
      text: Array.from(document.querySelectorAll('.reader-prose')).map((el) => el.innerText || '').join('\n'),
      imgs: Array.from(document.querySelectorAll('.reader-prose img')).map((img) => ({ complete: img.complete, naturalWidth: img.naturalWidth })),
    }));
    check('还原后的 MOBI 可离线重开阅读（章节正文与内嵌插图正常）', reopened.title === '第一章 潮声' && reopened.text.includes('港口起雾的清晨') && reopened.imgs.length === 1 && reopened.imgs[0].complete && reopened.imgs[0].naturalWidth > 0, { title: reopened.title, imgs: reopened.imgs });

    // 再次导出并核对 MOBI 原始字节仍逐字节一致
    await openSettings(page);
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-testid="backup-export"]').click()]);
    const backupPath2 = path.join(work, 'read-ing-backup-v1100-again.zip');
    await dl2.saveAs(backupPath2);
    const archive2 = await verifyBackupArchive(backupPath2);
    const zh2 = archive2.manifest.books.find((b) => b.format === 'mobi' && b.title === '墨色灯塔：MOBI 原创样本');
    const zhSrc2 = `files/books/${encodeURIComponent(zh2?.id || '')}.mobi`;
    check('还原后再次导出：MOBI 原始字节与首次导入夹具逐字节一致（sha256 相同）', !!archive2.files.get(zhSrc2) && archive2.files.get(zhSrc2).equals(zhBytes) && sha256(archive2.files.get(zhSrc2)) === zhHash, { sha256: sha256(archive2.files.get(zhSrc2) || Buffer.alloc(0)) });
    await openLibrary(page);
    await shot(page, 'library-restored');
  });

  await step('7. 移动端 390×844：书库与 MOBI 阅读器无横向溢出、目录/搜索/插图可用', async () => {
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const mobile = attach(await mobileCtx.newPage());
    await openLibrary(mobile);
    await importLibraryFiles(mobile, [zhPath]);
    const lib = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      vw: window.innerWidth,
      badge: Array.from(document.querySelectorAll('.book-format-badge')).map((el) => el.textContent?.trim()),
      card: document.querySelector('article.book-card')?.getBoundingClientRect().width || 0,
    }));
    check('390px 书库无横向溢出，MOBI 角标可见', lib.sw <= lib.vw && lib.badge.includes('MOBI') && lib.card > 0 && lib.card <= lib.vw, lib);
    await shot(mobile, 'mobile-library');
    const card = mobile.locator('article.book-card', { hasText: '墨色灯塔：MOBI 原创样本' });
    await card.locator('.book-card-cover-link').tap();
    await mobile.locator('[data-reader-root]').waitFor();
    await mobile.locator('.reader-chapter-title').waitFor();
    await delay(600);
    const reader = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      vw: window.innerWidth,
      title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
      imgs: document.querySelectorAll('.reader-prose img').length,
      imgOk: Array.from(document.querySelectorAll('.reader-prose img')).every((img) => img.complete && img.naturalWidth > 0),
      imgSw: document.querySelector('.reader-prose img')?.getBoundingClientRect().width || 0,
      xss: window.__mobiPwned,
    }));
    check('390px MOBI 阅读器无横向溢出、正文与插图可见、无脚本执行', reader.sw <= reader.vw && reader.title === '第一章 潮声' && reader.imgs === 1 && reader.imgOk && reader.imgSw > 0 && reader.imgSw <= reader.vw && reader.xss === undefined, reader);
    await shot(mobile, 'mobile-mobi-reader');
    await mobile.locator('[data-toolbar-action="toc"]').tap();
    await mobile.waitForSelector('[data-toc-drawer]');
    const mobileToc = await mobile.locator('[data-toc-drawer] [data-toc-index]').count();
    check('390px 移动端目录可打开并显示 2 章', mobileToc === 2, mobileToc);
    await mobile.locator('[data-toc-drawer] [data-toc-index="1"]').tap();
    await mobile.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 灯芯', null, { timeout: 6000 });
    check('390px 移动端目录切换第二章成功', (await mobile.locator('.reader-chapter-title').innerText()).trim() === '第二章 灯芯');
    await mobileCtx.close();
  });

  const totalChecks = steps.reduce((n, s) => n + s.checks.length, 0);
  const failedChecks = steps.reduce((n, s) => n + s.checks.filter((c) => !c.ok).length, 0);
  const summary = {
    appVersion: APP_VERSION,
    dbVersion: 5,
    steps: steps.map((s) => ({ name: s.name, ok: s.ok, checks: s.checks.length, error: s.error || null })),
    totalChecks,
    failedChecks,
    shots: runtime.screenshots,
    runtime: {
      pageErrors: runtime.pageErrors,
      consoleErrors: runtime.consoleErrors,
      badResponses: runtime.badResponses,
      failedRequests: runtime.failedRequests,
      externalRequests: runtime.externalRequests,
    },
  };
  await writeFile(path.join(work, 'qa-v1100-summary.json'), JSON.stringify(summary, null, 2));
  console.log('\nSUMMARY', JSON.stringify({ totalChecks, failedChecks, steps: summary.steps.map((s) => `${s.ok ? 'PASS' : 'FAIL'} ${s.name.slice(0, 36)} (${s.checks})`), runtime: summary.runtime }, null, 2));
  if (failedChecks > 0 || steps.some((s) => s.error)) process.exitCode = 1;
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  try {
    preview.kill();
  } catch {
    /* ignore */
  }
}
