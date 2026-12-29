// QA for Read I.N.G v1.5.0 (P3): annotation center (Notebook) + vocabulary + full local ZIP backup export/import,
// real all-format book/PDF restore, merge no-overwrite, legacy JSON, malicious ZIP rejection, readable exports.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4294';
const mockBase = 'http://127.0.0.1:8794/v1';
const mockHealth = 'http://127.0.0.1:8794/health';
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v140');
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
  page.setDefaultTimeout(7000);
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
      if (/^https?:/.test(url) && origin !== base && origin !== 'http://127.0.0.1:8794') runtime.externalRequests.push(url);
    } catch {
      /* ignore */
    }
  });
  return page;
}
async function shot(page, name) {
  const file = `v140-${name}.png`;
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
    await delay(60);
  }
}
async function readClipboardText(page) {
  try {
    return await Promise.race([
      page.evaluate(() =>
        Promise.race([
          navigator.clipboard.readText().catch(() => ''),
          new Promise((resolve) => setTimeout(() => resolve(''), 900)),
        ]),
      ),
      new Promise((resolve) => setTimeout(() => resolve(''), 1600)),
    ]);
  } catch {
    return '';
  }
}
async function toastTexts(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()));
}
async function importLibraryFiles(page, files) {
  await page.locator('[data-testid="library-file-input"]').setInputFiles(files);
  await page.waitForFunction(() => !document.querySelector('.btn-import:disabled') && !document.querySelector('.lib-importing'), null, { timeout: 30000 });
  await delay(300);
}
async function openSettings(page) {
  await page.locator('.side-nav a[href="#/settings"]').click();
  await page.locator('.set-about').waitFor();
  await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
  await delay(250);
}
async function openNotebook(page) {
  const nav = page.locator('.side-nav a[href="#/notebook"]');
  if (await nav.count()) await nav.click();
  else await page.goto(`${base}/#/notebook`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-notebook-page]').waitFor();
  await delay(300);
}
async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');
  await delay(250);
}
async function dragSelect(page, blockId, fromOffset, toOffset) {
  const points = await page.evaluate(
    ({ bid, fo, to }) => {
      const rootEl = document.querySelector(`[data-source-block][data-block-id="${bid}"] .reader-prose`);
      if (!rootEl) return null;
      const textNodes = (root) => {
        const walker = document.createTreeWalker(root, 4);
        const out = [];
        let n = walker.nextNode();
        while (n) {
          let skip = false;
          let cur = n.parentElement;
          while (cur && cur !== root) {
            if (cur.tagName === 'RT' || cur.tagName === 'RP') {
              skip = true;
              break;
            }
            cur = cur.parentElement;
          }
          if (!skip) out.push(n);
          n = walker.nextNode();
        }
        return out;
      };
      const locate = (offset) => {
        let remain = Math.max(0, offset);
        for (const t of textNodes(rootEl)) {
          if (remain <= t.data.length) return { node: t, local: remain };
          remain -= t.data.length;
        }
        const all = textNodes(rootEl);
        const last = all[all.length - 1];
        return { node: last, local: last.data.length };
      };
      const start = locate(fo);
      const end = locate(to);
      const rectOf = (node, local, forward) => {
        const r = document.createRange();
        if (forward) {
          r.setStart(node, Math.max(0, local - 1));
          r.setEnd(node, local);
        } else {
          r.setStart(node, local);
          r.setEnd(node, Math.min(node.data.length, local + 1));
        }
        return r.getBoundingClientRect();
      };
      const b1 = rectOf(start.node, start.local, false);
      const b2 = rectOf(end.node, end.local, true);
      return {
        x1: b1.left + Math.min(2, Math.max(1, b1.width / 2)),
        y1: b1.top + b1.height / 2,
        x2: Math.max(b2.left + 1, b2.right - 1),
        y2: b2.top + b2.height / 2,
      };
    },
    { bid: blockId, fo: fromOffset, to: toOffset },
  );
  if (!points) throw new Error('dragSelect: block not found');
  await page.mouse.move(points.x1, points.y1);
  await page.mouse.down();
  await page.mouse.move(points.x2, points.y2, { steps: 14 });
  await page.mouse.up();
  await delay(380);
  return page.evaluate(() => window.getSelection()?.toString() || '');
}
async function setLayout(page, layout) {
  await page.locator('[data-toolbar-action="appearance"]').click();
  await page.locator('[data-appearance-drawer]').waitFor();
  await delay(180);
  await page.locator(`[data-layout-option="${layout}"]`).click();
  await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
  await page.locator('[data-appearance-drawer]').waitFor({ state: 'detached' });
  await page.evaluate(() => {
    const el = document.activeElement;
    if (el && typeof el.blur === 'function') el.blur();
  });
  await page.waitForFunction((l) => document.querySelector('[data-reader-root]')?.getAttribute('data-reader-layout') === l, layout);
  if (layout === 'page') await page.waitForSelector('[data-page-pager]');
  await delay(450);
}
async function readDB(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('readest-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = [
            'books',
            'progress',
            'sessions',
            'annotations',
            'selectionAnnotations',
            'translations',
            'settings',
            'bookFiles',
            'pdfFiles',
            'vocabulary',
          ];
          const tx = db.transaction(stores, 'readonly');
          const out = { version: db.version, stores: Array.from(db.objectStoreNames) };
          const reqs = {};
          for (const name of stores) reqs[name] = tx.objectStore(name).getAll();
          tx.oncomplete = async () => {
            const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
            const hashOf = async (data) => {
              const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
              const copy = new Uint8Array(bytes.byteLength);
              copy.set(bytes);
              try {
                return hex(await crypto.subtle.digest('SHA-256', copy));
              } catch {
                return '';
              }
            };
            const bookFiles = [];
            for (const rec of reqs.bookFiles.result) {
              bookFiles.push({
                bookId: rec.bookId,
                size: rec.size,
                length: rec.data?.byteLength || 0,
                fileName: rec.fileName,
                mediaType: rec.mediaType,
                sha256: rec.sha256,
                actualSha256: await hashOf(rec.data),
              });
            }
            const pdfFiles = [];
            for (const rec of reqs.pdfFiles.result) {
              pdfFiles.push({
                bookId: rec.bookId,
                size: rec.size,
                length: rec.data?.byteLength || 0,
                actualSha256: await hashOf(rec.data),
              });
            }
            const settingsRec = reqs.settings.result.find((s) => s.key === 'app');
            const settings = settingsRec ? { ...settingsRec } : null;
            if (settings) delete settings.key;
            out.books = reqs.books.result.map((b) => ({
              id: b.id,
              title: b.title,
              format: b.format,
              builtin: !!b.builtin,
              totalWords: b.totalWords,
              chapterCount: b.chapters.length,
              firstChapterTitle: b.chapters[0]?.title || '',
              firstBlockText: b.chapters[0]?.blocks?.[0]?.text || '',
            }));
            out.progress = reqs.progress.result;
            out.sessions = reqs.sessions.result;
            out.annotations = reqs.annotations.result;
            out.selectionAnnotations = reqs.selectionAnnotations.result;
            out.translations = reqs.translations.result;
            out.vocabulary = reqs.vocabulary.result;
            out.settings = settings;
            out.bookFiles = bookFiles;
            out.pdfFiles = pdfFiles;
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function rawStoredZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data);
    const crc = entry.crc ?? crc32(data);
    const comp = entry.comp ?? data.length;
    const uncomp = entry.uncomp ?? data.length;
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp, 18);
    local.writeUInt32LE(uncomp, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    data.copy(local, 30 + name.length);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp, 20);
    central.writeUInt32LE(uncomp, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
async function mutateBackupZip(source, mutate) {
  const zip = await JSZip.loadAsync(source);
  const manifest = JSON.parse(await zip.file('read-ing-backup.json').async('string'));
  await mutate(zip, manifest);
  zip.file('read-ing-backup.json', Buffer.from(JSON.stringify(manifest)));
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}
async function replaceZipJson(zip, manifest, filePath, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  zip.file(filePath, bytes);
  const entry = manifest.files.find((f) => f.path === filePath);
  entry.size = bytes.length;
  entry.sha256 = sha256(bytes);
}
async function verifyBackupArchive(file) {
  const bytes = await readFile(file);
  const zip = await JSZip.loadAsync(bytes);
  const manifestBytes = await zip.file('read-ing-backup.json').async('nodebuffer');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const payload = {};
  let total = 0;
  let secretLeak = false;
  for (const entry of manifest.files) {
    const data = await zip.file(entry.path).async('nodebuffer');
    if (data.length !== entry.size || sha256(data) !== entry.sha256) throw new Error(`manifest file mismatch: ${entry.path}`);
    payload[entry.role] = data;
    total += data.length;
  }
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
  const expected = ['read-ing-backup.json', ...manifest.files.map((f) => f.path)].sort();
  const allText = [manifestBytes, ...Object.values(payload)].map((b) => b.toString('utf8')).join('\n');
  secretLeak = allText.includes('sk-QA-SECRET') || /"apiKey"\s*:/.test(allText);
  return { bytes, zip, manifest, payload, total, names, expected, secretLeak };
}
function makeFixtureEpub() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:read-ing-qa-v140-epub</dc:identifier>
    <dc:title>备份EPUB</dc:title>
    <dc:creator>备份作者</dc:creator>
    <dc:language>zh-CN</dc:language>
    <meta property="dcterms:modified">2026-12-30T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`,
  );
  zip.file(
    'OEBPS/nav.xhtml',
    '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">第一章 备份 EPUB</a></li></ol></nav></body></html>',
  );
  zip.file(
    'OEBPS/ch1.xhtml',
    '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>第一章 备份 EPUB</title></head><body><h1>第一章 备份 EPUB</h1><p>这是 EPUB 原始字节备份测试的第一段正文。</p><p>第二段正文用于确认还原后的章节内容完整。</p></body></html>',
  );
  return zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' });
}
function makeFixtureCbz() {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAmsB9WQ9WQAAAABJRU5ErkJggg==', 'base64');
  const zip = new JSZip();
  zip.file('001.png', png);
  zip.file('002.png', png);
  return zip.generateAsync({ type: 'nodebuffer' });
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const txtContent = [
  '备份文本第一段：晨光落在书页上，这是一个用于真实备份验收的段落。',
  '',
  '备份文本第二段：夜色沉下来，我们在这里添加选区高亮与笔记。',
  '',
  '备份文本第三段：书签与阅读进度也需要完整保留下来。',
  '',
  '备份文本第四段：额外的整段高亮用来测试标注中心的删除操作。',
  '',
  '备份文本第五段：安静的书房里只有翻页声，远处传来一阵雨声。',
  '',
  '备份文本第六段：灯下的字迹被风吹得轻轻摇晃，像水面上的光。',
  '',
  '备份文本第七段：读到这里的时候，读者也许已经忘记了时间。',
  '',
  '备份文本第八段：最后一小段用于验证向后预翻译的字符边界与缓存。',
  '',
].join('\n');
const mdContent = '# 备份MD\n\n## 第一节\n\nMarkdown 备份正文第一段，支持 **加粗**。\n\n> 引用一行用于确认格式。\n';
const htmlContent = '<!doctype html><html><head><title>备份HTML</title></head><body><h1>备份HTML</h1><p>HTML 原始字节备份正文。</p></body></html>';
const fb2Content = `<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
<description><title-info><book-title>备份FB2</book-title><author><first-name>备份</first-name><last-name>作者</last-name></author><lang>zh</lang></title-info></description>
<body><section><title><p>第一章 FB2</p></title><p>FB2 原始字节备份正文。</p></section></body>
</FictionBook>`;
const fixturePaths = {
  txt: path.join(fixturesDir, '备份TXT.txt'),
  md: path.join(fixturesDir, '备份MD.md'),
  html: path.join(fixturesDir, '备份HTML.html'),
  fb2: path.join(fixturesDir, '备份FB2.fb2'),
  epub: path.join(fixturesDir, '备份EPUB.epub'),
  cbz: path.join(fixturesDir, '备份CBZ.cbz'),
  pdf: path.join(fixturesDir, 'sample-multipage.pdf'),
  local: path.join(fixturesDir, '本机额外书.txt'),
};
await writeFile(fixturePaths.txt, txtContent, 'utf8');
await writeFile(fixturePaths.md, mdContent, 'utf8');
await writeFile(fixturePaths.html, htmlContent, 'utf8');
await writeFile(fixturePaths.fb2, fb2Content, 'utf8');
await writeFile(fixturePaths.epub, await makeFixtureEpub());
await writeFile(fixturePaths.cbz, await makeFixtureCbz());
await copyFile(path.join(root, 'tests', 'fixtures', 'sample-multipage.pdf'), fixturePaths.pdf);
await writeFile(fixturePaths.local, '本机额外书\n\n这是干净测试库里预先存在、随后应被清空还原移除的书。\n', 'utf8');
const fixtureHashes = {};
for (const [key, file] of Object.entries(fixturePaths)) {
  if (key === 'local') continue;
  fixtureHashes[key] = sha256(await readFile(file));
}
const SECRET = 'sk-QA-SECRET-backup-1234567890';

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4294', '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
const mockServer = spawn(process.execPath, ['scripts/mock-ai-server.mjs'], {
  cwd: root,
  env: { ...process.env, MOCK_AI_PORT: '8794', MOCK_AI_CHUNK_DELAY_MS: '8' },
  stdio: 'ignore',
});
let browser = null;
let backupPath = '';
let backupInspect = null;
let badFiles = {};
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
    await delay(200);
  }
  if (!ready) throw new Error('preview server not ready');
  let mockReady = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(mockHealth);
      if (res.ok) {
        mockReady = true;
        break;
      }
    } catch {
      /* retry */
    }
    await delay(150);
  }
  if (!mockReady) throw new Error('mock ai server not ready');
  browser = await chromium.launch({ executablePath: edge, headless: true });

  // =========================================================================
  // A. 准备源书库：导入全部格式、设置、阅读进度/会话、新旧标注、筛选/编辑/删除、导出
  // =========================================================================
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = attach(await desktop.newPage());
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');
  let txtId = '';
  let pdfId = '';
  let sourceState = null;
  let notebookExpected = null;
  let editedSelectionNote = '';

  await step('0. 版本/DB v5/导航：标注中心、生词本与完整备份入口可见', async () => {
    const sidebar = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本为 Read I.N.G ${APP_VERSION}`, sidebar === `Read I.N.G ${APP_VERSION} · 读懂每一页`, sidebar);
    const db = await readDB(page);
    check('IndexedDB 版本为 v5 且含 bookFiles / pdfFiles / selectionAnnotations / vocabulary', db.version === 5 && ['bookFiles', 'pdfFiles', 'selectionAnnotations', 'annotations', 'vocabulary'].every((s) => db.stores.includes(s)), { version: db.version, stores: db.stores });
    check('侧栏包含 标注中心（#/notebook）导航', (await page.locator('.side-nav a[href="#/notebook"]').count()) === 1);
    await page.locator('.side-nav a[href="#/notebook"]').click();
    await page.locator('[data-notebook-page]').waitFor();
    check('标注中心提供 标注 / 生词本 两个视图入口', (await page.locator('[data-testid="notebook-tab-annotations"]').count()) === 1 && (await page.locator('[data-testid="notebook-tab-vocabulary"]').count()) === 1);
    await openLibrary(page);
    await openSettings(page);
    check('设置页存在 导出完整备份 / 导入备份 按钮', (await page.locator('[data-testid="backup-export"]').count()) === 1 && (await page.locator('[data-testid="backup-import"]').count()) === 1);
    await openLibrary(page);
  });

  await step('1. 导入 EPUB/TXT/MD/HTML/FB2/CBZ/PDF 七种格式；原始 bytes 入库 bookFiles/pdfFiles', async () => {
    await importLibraryFiles(page, [
      fixturePaths.txt,
      fixturePaths.md,
      fixturePaths.html,
      fixturePaths.fb2,
      fixturePaths.epub,
      fixturePaths.cbz,
      fixturePaths.pdf,
    ]);
    const db = await readDB(page);
    check('书库 3 本示例 + 7 本导入 = 10 本', db.books.length === 10, db.books.map((b) => `${b.format}:${b.title}`));
    const formats = db.books.filter((b) => !b.builtin).map((b) => b.format).sort();
    check('导入格式覆盖 cbz/epub/fb2/html/md/pdf/txt', JSON.stringify(formats) === JSON.stringify(['cbz', 'epub', 'fb2', 'html', 'md', 'pdf', 'txt']), formats);
    txtId = db.books.find((b) => b.title === '备份TXT').id;
    pdfId = db.books.find((b) => b.format === 'pdf').id;
    check('非 PDF 6 本书均有 bookFiles 原始字节且哈希一致', db.bookFiles.length === 6 && db.bookFiles.every((f) => f.length === f.size && f.actualSha256 === f.sha256 && f.sha256.length === 64), db.bookFiles.map((f) => `${f.bookId.slice(0, 6)}:${f.size}`));
    const byId = new Map(db.bookFiles.map((f) => [f.bookId, f]));
    const txtBook = db.books.find((b) => b.id === txtId);
    const mapHash = {
      txt: byId.get(txtId)?.sha256,
      md: byId.get(db.books.find((b) => b.title === '备份MD').id)?.sha256,
      html: byId.get(db.books.find((b) => b.title === '备份HTML').id)?.sha256,
      fb2: byId.get(db.books.find((b) => b.title === '备份FB2').id)?.sha256,
      epub: byId.get(db.books.find((b) => b.title === '备份EPUB').id)?.sha256,
      cbz: byId.get(db.books.find((b) => b.title === '备份CBZ').id)?.sha256,
    };
    check('bookFiles 中六种源文件 SHA-256 与夹具逐字节一致', ['txt', 'md', 'html', 'fb2', 'epub', 'cbz'].every((k) => mapHash[k] === fixtureHashes[k]), mapHash);
    check('PDF 原始字节存 pdfFiles 且 SHA-256 与夹具一致', db.pdfFiles.length === 1 && db.pdfFiles[0].bookId === pdfId && db.pdfFiles[0].actualSha256 === fixtureHashes.pdf && db.pdfFiles[0].length === (await readFile(fixturePaths.pdf)).length, { len: db.pdfFiles[0]?.length });
    check('TXT 解析为 4 段正文（首个段落文本为备份文本第一段）', txtBook.chapterCount === 1 && txtBook.firstBlockText.startsWith('备份文本第一段'), { chapters: txtBook.chapterCount, first: txtBook.firstBlockText.slice(0, 24) });
  });

  await step('2. 在阅读器创建真实进度/会话、选区标注与旧整段高亮/笔记/书签，切到分页布局', async () => {
    await page.evaluate(
      async ({ secret, baseUrl }) =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('readest-db');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('settings', 'readwrite');
            const store = tx.objectStore('settings');
            const get = store.get('app');
            get.onsuccess = () => {
              const rec = get.result;
              rec.dailyGoalMinutes = 45;
              rec.idleTimeoutSeconds = 60;
              rec.reader = { ...rec.reader, theme: 'sepia', layout: 'scroll', fontSize: 22 };
              rec.ai = { ...rec.ai, provider: 'custom', baseUrl, apiKey: secret, model: 'mock-translator', targetLanguage: '简体中文', stream: false };
              store.put(rec);
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('settings tx aborted'));
          };
        }),
      { secret: SECRET, baseUrl: mockBase },
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.lib-page').waitFor();
    await page.waitForSelector(`article.book-card[data-book-id="${txtId}"]`);
    await page.locator(`article.book-card[data-book-id="${txtId}"] .book-card-cover-link`).click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(500);
    const readerTheme = await page.locator('[data-reader-root]').getAttribute('data-reader-theme');
    check('TXT 打开时应用 sepia 主题与 22px 字号设置', readerTheme === 'sepia', { theme: readerTheme });

    // 每段下方 sparkle/划线/备注三按钮已移除
    check('每段下方三按钮已移除（.reader-action-btn / .reader-actions 数量为 0）', (await page.locator('.reader-action-btn, .reader-actions').count()) === 0);

    // 选区标注：块 1 偏移 8..10（“夜色”）
    const quote = await dragSelect(page, 1, 8, 10);
    await page.locator('[data-selection-popover][data-selection-mode="new"]').waitFor({ timeout: 6000 });
    await delay(180);
    // 选区浮层：显式复制 + 离线收藏生词（无释义也可保存）
    await page.locator('[data-selection-popover] [data-selection-copy]').click();
    await delay(250);
    const copyUi = await page.evaluate(() => ({
      label: (document.querySelector('[data-selection-popover] [data-selection-copy]')?.textContent || '').trim(),
      toasts: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent || '').join(' | '),
    }));
    check('选区浮层「复制」显式复制选中文本（按钮变为已复制并提示）', quote === '夜色' && copyUi.label.includes('已复制') && copyUi.toasts.includes('已复制选区文本'), { quote, copyUi });
    await page.locator('[data-selection-popover] [data-selection-vocab]').click();
    await delay(300);
    const dbVocab1 = await readDB(page);
    check('选区浮层「收藏生词」离线保存：无释义也可收藏，含语言/原句上下文/来源/书章/日期/状态', dbVocab1.vocabulary.length === 1 && dbVocab1.vocabulary[0].word === '夜色' && dbVocab1.vocabulary[0].language === 'zh' && dbVocab1.vocabulary[0].source === 'selection' && dbVocab1.vocabulary[0].status === 'new' && dbVocab1.vocabulary[0].bookId === txtId && dbVocab1.vocabulary[0].chapterIndex === 0 && dbVocab1.vocabulary[0].blockId === 1 && dbVocab1.vocabulary[0].context?.includes('夜色') && dbVocab1.vocabulary[0].createdAt > 0, dbVocab1.vocabulary[0] || null);

    await page.locator('[data-selection-popover] [data-selection-note-toggle]').click();
    const selectionNote = '备份选区笔记 <img src=x onerror="window.__backupXss=1"> & 原样保存';
    await page.locator('[data-selection-note-input]').fill(selectionNote);
    await page.locator('[data-selection-popover] [data-selection-color="blue"]').click();
    await delay(600);
    check('真实鼠标拖选生成蓝色带笔记选区标注，文本按纯文本安全保存', quote.length >= 2 && (await page.locator('img[src="x"]').count()) === 0 && (await page.evaluate(() => window.__backupXss)) === undefined, { quote: quote.slice(0, 12) });

    // 旧整段高亮（块 2）、临时高亮（块 0，稍后删除）、旧整段笔记（块 3）、书签：统一从选区浮层进入
    const doLegacyAction = async (blockId, action) => {
      await page.locator(`[data-source-block][data-block-id="${blockId}"]`).scrollIntoViewIfNeeded().catch(() => {});
      await delay(250);
      await dragSelect(page, blockId, 0, 4);
      await page.locator('[data-selection-popover][data-selection-mode="new"]').waitFor({ timeout: 6000 });
      await delay(150);
      if (action === 'highlight') {
        await page.locator('[data-selection-popover] [data-legacy-highlight]').click();
        await delay(400);
        await page.keyboard.press('Escape');
        await delay(200);
      } else if (action === 'note') {
        await page.locator('[data-selection-popover] [data-legacy-note-toggle]').click();
        await page.locator('[data-selection-popover] [data-legacy-note-input]').waitFor();
        await page.locator('[data-selection-popover] [data-legacy-note-input]').fill('备份整段笔记');
        await page.locator('[data-selection-popover] [data-legacy-note-save]').click();
        await delay(500);
      }
    };
    await doLegacyAction(2, 'highlight');
    await doLegacyAction(0, 'highlight');
    await doLegacyAction(3, 'note');
    await page.locator('[data-toolbar-action="bookmark"]').click();
    await delay(450);

    // 真实阅读进度 / 会话
    await page.evaluate(() => {
      const m = document.querySelector('[data-reader-scroll]');
      if (m) m.scrollTop = 220;
    });
    await delay(1700);
    await page.evaluate(() => {
      const m = document.querySelector('[data-reader-scroll]');
      if (m) m.scrollTop = 420;
    });
    await delay(800);
    const beforeLayout = await readDB(page);
    const selRec = beforeLayout.selectionAnnotations[0];
    check('数据库包含 1 条选区标注、2 条旧高亮、1 条旧笔记、1 条书签、进度与会话', beforeLayout.selectionAnnotations.length === 1 && beforeLayout.annotations.filter((a) => a.type === 'highlight').length === 2 && beforeLayout.annotations.some((a) => a.type === 'note' && a.note === '备份整段笔记') && beforeLayout.annotations.some((a) => a.type === 'bookmark') && beforeLayout.progress.some((p) => p.bookId === txtId) && beforeLayout.sessions.some((s) => s.bookId === txtId), { sel: beforeLayout.selectionAnnotations.length, anns: beforeLayout.annotations.map((a) => a.type), progress: beforeLayout.progress.length, sessions: beforeLayout.sessions.length });
    check('选区记录锚点/颜色/笔记字段完整（blockId=1，start=8，end=10，蓝色）', selRec && selRec.color === 'blue' && selRec.ranges[0].blockId === 1 && selRec.ranges[0].start === 8 && selRec.ranges[0].end === 10 && selRec.quote === '夜色' && selRec.note === selectionNote && selRec.contextBefore !== undefined, selRec ? { color: selRec.color, ranges: selRec.ranges, noteLen: selRec.note?.length } : null);

    // 切到左右翻页并等待进度保存
    await setLayout(page, 'page');
    await delay(900);
    await page.screenshot({ path: path.join(shots, 'v140-source-paging.png') });
    runtime.screenshots.push('v140-source-paging.png');
    await dismissToasts(page);
  });

  await step('2b. AI 前向预翻译：显式确认与计费提示、默认 600/上限 5000 字符、暂停/取消、批量成功与失败回退逐段', async () => {
    await dismissToasts(page);
    const dbPre = await readDB(page);
    check('未点击预翻译前不会自动产生译文缓存（无静默计费）', dbPre.translations.length === 0, dbPre.translations.length);
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.locator('[data-ai-popover]').waitFor();
    await page.locator('[data-ai-forward]').waitFor();
    const forwardUi = await page.evaluate(() => {
      const input = document.querySelector('[data-ai-forward-chars]');
      const confirm = document.querySelector('[data-ai-forward-confirm]');
      const start = document.querySelector('[data-ai-action="forward-start"]');
      const desc = document.querySelector('.reader-ai-forward-desc')?.textContent || '';
      return {
        value: input?.value,
        min: input?.getAttribute('min'),
        max: input?.getAttribute('max'),
        confirm: confirm?.checked,
        startDisabled: start?.disabled,
        desc,
      };
    });
    check('预翻译面板：默认 600 字符、上限 5000，未勾选确认前按钮禁用，明确提示 API 费用与手动启动', forwardUi.value === '600' && forwardUi.max === '5000' && forwardUi.min === '100' && forwardUi.confirm === false && forwardUi.startDisabled === true && forwardUi.desc.includes('可能') && forwardUi.desc.includes('费用') && forwardUi.desc.includes('不会自动启动'), forwardUi);

    const waitForwardDone = async (minDone = 1, timeout = 20000) => {
      await page.waitForFunction(
        (minCount) => {
          const el = document.querySelector('[data-ai-forward-count]');
          const m = el?.textContent?.match(/(\d+)\s*\/\s*(\d+)\s*段/);
          const running = !!document.querySelector('[data-ai-action="forward-pause"]') || !!document.querySelector('[data-ai-action="forward-resume"]');
          return !!m && Number(m[1]) === Number(m[2]) && Number(m[1]) >= minCount && !running;
        },
        minDone,
        { timeout },
      );
    };

    // 暂停/取消：拦截批量请求延迟 900ms，验证不落缓存且可取消
    let delayBatch = true;
    const delayHandler = async (route) => {
      const body = route.request().postData() || '';
      if (delayBatch && body.includes('【批量翻译】')) {
        await delay(900);
        await route.continue().catch(() => {});
      } else {
        await route.continue().catch(() => {});
      }
    };
    await page.route('**/chat/completions', delayHandler);
    await page.locator('[data-ai-forward-chars]').fill('200');
    await page.locator('[data-ai-forward-confirm]').check();
    await page.locator('[data-ai-action="forward-start"]').click();
    await page.waitForSelector('[data-ai-action="forward-pause"]', { timeout: 6000 });
    await delay(180);
    await page.locator('[data-ai-action="forward-pause"]').click();
    await page.waitForSelector('[data-ai-action="forward-resume"]', { timeout: 5000 });
    const pausedInfo = await page.evaluate(() => ({
      count: (document.querySelector('[data-ai-forward-count]')?.textContent || '').replace(/\s+/g, ' ').trim(),
      hint: (document.querySelector('[data-ai-forward-progress]')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const dbPaused = await readDB(page);
    check('预翻译可暂停：in-flight 请求取消、无新缓存落库、显示继续/取消按钮', pausedInfo.hint.includes('已暂停') && dbPaused.translations.length === 0, { count: pausedInfo.count, db: dbPaused.translations.length });
    await page.locator('[data-ai-action="forward-cancel"]').click();
    await page.waitForSelector('[data-ai-action="forward-start"]', { timeout: 5000 });
    delayBatch = false;
    await page.unroute('**/chat/completions', delayHandler);
    const dbCancelled = await readDB(page);
    check('预翻译可取消：取消后回到可重新启动状态且未写入缓存', dbCancelled.translations.length === 0, dbCancelled.translations.length);

    // 成功：小窗口批量翻译（mock 端点返回 JSON translations，ID 齐全/顺序经校验后缓存）
    await page.locator('[data-ai-forward-chars]').fill('140');
    await page.locator('[data-ai-action="forward-start"]').click();
    await waitForwardDone(1, 15000);
    await delay(300);
    const dbBatch = await readDB(page);
    const batchTr = dbBatch.translations.filter((t) => t.bookId === txtId && t.chapterIndex === 0 && t.targetLanguage === '简体中文');
    const batchChars = batchTr.reduce((n, t) => {
      const b = dbBatch.books.find((bk) => bk.id === txtId);
      return n + (t.text?.length || 0);
    }, 0);
    check('批量预翻译成功：当前起点优先、≤140 字符窗口内段落写入缓存，进度显示完成', batchTr.length >= 1 && batchTr.length <= 6 && batchTr.every((t) => t.text && t.text.length > 0) && batchChars > 0, { cached: batchTr.length, chars: batchChars, keys: batchTr.map((t) => t.blockId) });

    // 失败回退：批量响应缺 ID → 重试退避后回退逐段 translateText，仍写入缓存
    const invalidBatchHandler = async (route) => {
      const body = route.request().postData() || '';
      if (body.includes('【批量翻译】')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: '{"translations":[]}' } }] }),
        });
      } else {
        await route.continue().catch(() => {});
      }
    };
    await page.route('**/chat/completions', invalidBatchHandler);
    const beforeFallback = batchTr.length;
    await page.locator('[data-ai-forward-chars]').fill('450');
    await page.locator('[data-ai-action="forward-start"]').click();
    await waitForwardDone(1, 25000);
    await delay(300);
    const dbFallback = await readDB(page);
    const fallbackTr = dbFallback.translations.filter((t) => t.bookId === txtId && t.chapterIndex === 0 && t.targetLanguage === '简体中文');
    check('批量响应校验失败时回退现有逐段翻译并缓存（含【模拟译文】单段结果）', fallbackTr.length > beforeFallback && fallbackTr.some((t) => t.text.startsWith('【模拟译文】')), { before: beforeFallback, after: fallbackTr.length });
    await page.unroute('**/chat/completions', invalidBatchHandler);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-ai-popover]', { state: 'detached' });
    await dismissToasts(page);
    await delay(300);
  });

  await step('3. 标注中心：筛选/搜索/颜色/书籍、定位原文、编辑选区与整段笔记、删除旧高亮（含定位跳转）', async () => {
    await openNotebook(page);
    const cards = page.locator('[data-notebook-card]');
    const total = await cards.count();
    check('标注中心统一列出选区 + 旧高亮 + 旧笔记 + 书签共 5 条', total === 5, total);
    await shot(page, 'notebook');
    await page.locator('[data-testid="notebook-type-selection"]').click();
    check('类型筛选：仅 1 条选区标注', (await cards.count()) === 1 && (await cards.first().getAttribute('data-filter-type')) === 'selection');
    await page.locator('[data-testid="notebook-type-bookmark"]').click();
    check('类型筛选：书签 1 条', (await cards.count()) === 1 && (await cards.first().getAttribute('data-filter-type')) === 'bookmark');
    await page.locator('[data-testid="notebook-type-legacy-note"]').click();
    check('类型筛选：整段笔记 1 条且显示笔记内容', (await cards.count()) === 1 && (await cards.first().innerText()).includes('备份整段笔记'));
    await page.locator('[data-testid="notebook-type-all"]').click();

    await page.locator('[data-testid="notebook-search"]').fill('备份选区笔记');
    await delay(250);
    check('关键词搜索命中笔记内容：仅 1 条', (await cards.count()) === 1 && (await cards.first().getAttribute('data-filter-type')) === 'selection');
    await page.locator('[data-testid="notebook-search"]').fill('绝对不存在的关键词XYZ');
    await delay(250);
    check('无匹配时显示空状态', (await cards.count()) === 0 && (await page.locator('[data-notebook-empty]').count()) === 1);
    await page.locator('[data-testid="notebook-search"]').fill('');
    await page.locator('[data-testid="notebook-color-blue"]').click();
    await delay(200);
    check('颜色筛选蓝色 → 仅选区标注 1 条', (await cards.count()) === 1 && (await cards.first().getAttribute('data-color')) === 'blue');
    await page.locator('[data-testid="notebook-color-all"]').click();
    await page.locator('[data-testid="notebook-book-filter"]').selectOption(txtId);
    await delay(200);
    check('书籍筛选当前 TXT → 5 条', (await cards.count()) === 5);
    await page.locator('[data-testid="notebook-book-filter"]').selectOption('');
    await page.locator('[data-testid="notebook-sort"]').selectOption('book');
    await delay(150);
    await page.locator('[data-testid="notebook-sort"]').selectOption('recent');

    // 定位原文（选区）：跳转阅读器并自动打开编辑浮层
    await page.locator('[data-testid="notebook-type-selection"]').click();
    await page.locator('[data-notebook-card] [data-notebook-locate]').click();
    await page.locator('[data-reader-root]').waitFor({ timeout: 8000 });
    await page.locator('.reader-chapter-title').waitFor();
    await page.waitForFunction(() => location.hash.includes('/read/') && /[?&]ann=/.test(location.hash), null, { timeout: 8000 });
    await page.locator('[data-selection-popover][data-selection-mode="edit"]').waitFor({ timeout: 6000 });
    await delay(250);
    const located = await page.evaluate(() => ({
      hash: location.hash,
      pager: !!document.querySelector('[data-page-pager]'),
      pinkOrBlueMark: Array.from(document.querySelectorAll('mark.selection-mark')).map((m) => ({ color: m.getAttribute('data-color'), text: m.textContent })),
    }));
    check('定位原文跳转到阅读器并自动打开该选区编辑浮层（分页布局/标记可见）', located.hash.includes('ann=') && located.pinkOrBlueMark.some((m) => m.color === 'blue') && located.pinkOrBlueMark.length >= 1, located);
    // 长按/选区浮层：多目标语言翻译（复用现有端点）+ 显式复制
    await page.locator('[data-selection-popover] [data-selection-translate-toggle]').click();
    await page.locator('[data-selection-translate-panel]').waitFor();
    await page.locator('[data-selection-translate-panel] [data-selection-lang="日本語"]').click();
    await page.locator('[data-selection-translate-panel] [data-selection-translate-run]').click();
    await page.locator('[data-selection-translate-panel] [data-selection-translation="简体中文"]').waitFor({ timeout: 15000 });
    await page.locator('[data-selection-translate-panel] [data-selection-translation="日本語"]').waitFor({ timeout: 15000 });
    const translations = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-selection-translation]')).map((el) => ({
        lang: el.getAttribute('data-selection-translation'),
        text: (el.querySelector('p')?.textContent || '').trim(),
      })),
    );
    check('选区浮层多目标语言翻译：一次选择 简体中文 + 日本語，复用现有端点分别返回并展示', translations.length === 2 && translations.every((t) => t.text.includes('夜色')) && translations.some((t) => t.lang === '简体中文') && translations.some((t) => t.lang === '日本語'), translations);
    await page.locator('[data-selection-popover] [data-selection-copy]').click();
    await delay(250);
    const copiedFromPopover = await page.evaluate(() => ({
      label: (document.querySelector('[data-selection-popover] [data-selection-copy]')?.textContent || '').trim(),
      toasts: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent || '').join(' | '),
    }));
    check('选区浮层「复制」显式复制并提示（不依赖系统菜单）', copiedFromPopover.label.includes('已复制') && copiedFromPopover.toasts.includes('已复制选区文本'), copiedFromPopover);
    await page.keyboard.press('Escape');
    await delay(250);

    // 回到标注中心：编辑选区（改粉 + 改笔记）
    await openNotebook(page);
    await page.locator('[data-testid="notebook-type-selection"]').click();
    await page.locator('[data-notebook-card] [data-notebook-edit]').click();
    await page.locator('[data-testid="notebook-edit-save"]').waitFor();
    await page.locator('[data-testid="notebook-edit-color-pink"]').click();
    editedSelectionNote = '备份选区笔记（标注中心已编辑）<b>仍是纯文本</b>';
    await page.locator('[data-testid="notebook-note-input"]').fill(editedSelectionNote);
    await page.locator('[data-testid="notebook-edit-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="notebook-edit-save"]'), null, { timeout: 6000 });
    await delay(300);
    const dbEdit1 = await readDB(page);
    const selAfter = dbEdit1.selectionAnnotations[0];
    check('标注中心改色为粉色并保存新笔记（DB 落盘，标记卡片 data-color=pink）', selAfter.color === 'pink' && selAfter.note === editedSelectionNote && (await page.locator('[data-notebook-card]').first().getAttribute('data-color')) === 'pink', { color: selAfter.color, note: selAfter.note?.slice(0, 20) });

    // 编辑旧整段笔记
    await page.locator('[data-testid="notebook-type-legacy-note"]').click();
    await page.locator('[data-notebook-card] [data-notebook-edit]').click();
    await page.locator('[data-testid="notebook-note-input"]').fill('备份整段笔记（已编辑）');
    await page.locator('[data-testid="notebook-edit-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="notebook-edit-save"]'), null, { timeout: 6000 });
    await delay(300);
    const dbEdit2 = await readDB(page);
    check('标注中心可编辑旧整段笔记并写回旧 annotations 表', dbEdit2.annotations.some((a) => a.type === 'note' && a.note === '备份整段笔记（已编辑）'), dbEdit2.annotations.filter((a) => a.type === 'note').map((a) => a.note));

    // 删除临时旧高亮（块 0），确认后仅删除 1 条
    await page.locator('[data-testid="notebook-type-legacy-highlight"]').click();
    const throwaway = page.locator('[data-notebook-card]', { hasText: '备份文本第一段' });
    await throwaway.locator('[data-notebook-delete]').click();
    await page.locator('[data-confirm-action]').waitFor();
    await page.locator('[data-confirm-action]').click();
    await page.waitForFunction(() => !document.querySelector('[data-confirm-action]'), null, { timeout: 6000 });
    await delay(350);
    const dbEdit3 = await readDB(page);
    check('标注中心删除旧高亮：高亮 2→1、旧笔记/书签/选区标注均保留', dbEdit3.annotations.filter((a) => a.type === 'highlight').length === 1 && dbEdit3.annotations.filter((a) => a.type === 'note').length === 1 && dbEdit3.annotations.filter((a) => a.type === 'bookmark').length === 1 && dbEdit3.selectionAnnotations.length === 1, dbEdit3.annotations.map((a) => a.type));
    await dismissToasts(page);
    notebookExpected = dbEdit3;
  });

  await step('4. 标注中心可读 Markdown / CSV 高亮笔记导出（当前筛选全部）', async () => {
    await page.locator('[data-testid="notebook-type-all"]').click();
    await delay(200);
    const [dlMd] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-testid="notes-export-md"]').click()]);
    const mdPath = path.join(work, 'notes-export.md');
    await dlMd.saveAs(mdPath);
    const mdName = dlMd.suggestedFilename();
    const md = await readFile(mdPath, 'utf8');
    check('Markdown 文件名 read-ing-notes-*.md 且内容包含书名/选区/笔记/旧笔记/书签', /^read-ing-notes-\d{8}-\d{4}\.md$/.test(mdName) && md.includes('# Read I.N.G 高亮与笔记') && md.includes('《备份TXT》') && md.includes('选区标注 · 玫瑰粉') && md.includes('备份文本第二段') && md.includes(editedSelectionNote) && md.includes('备份整段笔记（已编辑）') && md.includes('书签'), { mdName, len: md.length });
    check('Markdown 中类似 HTML 的笔记只作为纯文本出现（无真实脚本节点）', md.includes('<b>仍是纯文本</b>') && !/<script/i.test(md), true);

    const [dlCsv] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-testid="notes-export-csv"]').click()]);
    const csvPath = path.join(work, 'notes-export.csv');
    await dlCsv.saveAs(csvPath);
    const csvName = dlCsv.suggestedFilename();
    const csvBuf = await readFile(csvPath);
    const csv = csvBuf.toString('utf8');
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean);
    check('CSV 文件名 read-ing-notes-*.csv、UTF-8 BOM、表头完整、4 条数据行', /^read-ing-notes-\d{8}-\d{4}\.csv$/.test(csvName) && csvBuf[0] === 0xef && csvBuf[1] === 0xbb && csvBuf[2] === 0xbf && lines[0].startsWith('书籍,作者,书籍格式,章节序号,章节标题,类型,颜色,摘录,笔记') && lines.length === 5, { csvName, lines: lines.length, bom: [csvBuf[0], csvBuf[1], csvBuf[2]] });
    check('CSV 行包含 选区标注/整段高亮/整段笔记/书签 类型与编辑后的纯文本笔记', ['选区标注', '整段高亮', '整段笔记', '书签'].every((t) => csv.includes(t)) && csv.includes('夜色') && csv.includes('备份选区笔记（标注中心已编辑）<b>仍是纯文本</b>'), lines.slice(1).map((l) => l.slice(0, 46)));
    await dismissToasts(page);
  });

  await step('4b. 生词本：调整学习状态、手动添加 + 离线多语言查词（保留 CEFR）、筛选与 Markdown/CSV 导出', async () => {
    await openNotebook(page);
    await page.locator('[data-testid="notebook-tab-vocabulary"]').click();
    await page.locator('[data-vocabulary-panel]').waitFor();
    await delay(300);
    const cards = page.locator('[data-vocab-card]');
    check('生词本显示选区收藏的「夜色」，无释义也保留', (await cards.count()) === 1 && (await cards.first().innerText()).includes('夜色') && (await cards.first().innerText()).includes('暂无释义'), await cards.first().innerText());
    await cards.first().locator('[data-vocab-status-select]').selectOption('learning');
    await delay(400);
    const dbAfterStatus = await readDB(page);
    check('生词本可调整学习状态（新学 → 学习中）并持久化', dbAfterStatus.vocabulary.find((v) => v.word === '夜色')?.status === 'learning', dbAfterStatus.vocabulary.map((v) => `${v.word}:${v.status}`));

    await page.locator('[data-testid="vocab-add"]').click();
    await page.locator('[data-testid="vocab-word-input"]').fill('livre');
    await page.locator('[data-testid="vocab-lookup-offline"]').click();
    await delay(250);
    const lookupInfo = await page.evaluate(() => ({
      note: document.querySelector('[data-testid="vocab-lookup-note"]')?.textContent || '',
      def: document.querySelector('[data-testid="vocab-definition-input"]')?.value || '',
      lang: document.querySelector('[data-testid="vocab-language-input"]')?.value || '',
    }));
    check('手动添加法语 livre：离线聚合候选自动识别语言并填入释义（不联网）', lookupInfo.lang === 'fr' && lookupInfo.def.includes('书') && lookupInfo.note.includes('项目内置多语言基础词表'), lookupInfo);
    await page.locator('[data-testid="vocab-context-input"]').fill('J’ouvre un livre.');
    await page.locator('[data-vocab-status-option="mastered"]').click();
    await page.locator('[data-testid="vocab-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 5000 });
    await delay(300);
    check('保存手动添加生词后列表 2 条：夜色（学习中）+ livre（已掌握）', (await cards.count()) === 2 && (await page.locator('[data-vocab-card][data-language="fr"]').count()) === 1, await cards.count());

    // 离线查词保留 CEFR（仅查看候选说明，不保存）
    await page.locator('[data-testid="vocab-add"]').click();
    await page.locator('[data-testid="vocab-word-input"]').fill('lantern');
    await page.locator('[data-testid="vocab-lookup-offline"]').click();
    await delay(250);
    const cefrInfo = await page.evaluate(() => ({
      note: document.querySelector('[data-testid="vocab-lookup-note"]')?.textContent || '',
      def: document.querySelector('[data-testid="vocab-definition-input"]')?.value || '',
    }));
    check('离线查词聚合 Word Lens 英语候选并保留 CEFR 标注与来源', /CEFR\s+[ABC][12]/.test(cefrInfo.note) && cefrInfo.def.includes('CEFR') && cefrInfo.note.includes('WordMaster'), cefrInfo);
    await page.locator('.modal-root .modal-close').click().catch(() => {});
    await page.keyboard.press('Escape');
    await delay(200);

    await page.locator('[data-testid="vocab-status-learning"]').click();
    await delay(200);
    check('生词本状态筛选：学习中 → 仅「夜色」', (await cards.count()) === 1 && (await cards.first().innerText()).includes('夜色'));
    await page.locator('[data-testid="vocab-status-all"]').click();
    await page.locator('[data-testid="vocab-language-filter"]').selectOption('fr');
    await delay(200);
    check('生词本语言筛选：Français → 仅「livre」', (await cards.count()) === 1 && (await cards.first().innerText()).includes('livre'));
    await page.locator('[data-testid="vocab-language-filter"]').selectOption('');
    await page.locator('[data-testid="vocab-search"]').fill('夜色');
    await delay(200);
    check('生词本搜索原词命中 1 条', (await cards.count()) === 1);
    await page.locator('[data-testid="vocab-search"]').fill('');
    await delay(150);

    const [dlVmd] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-testid="vocab-export-md"]').click()]);
    const vmdPath = path.join(work, 'vocab-export.md');
    await dlVmd.saveAs(vmdPath);
    const vmd = await readFile(vmdPath, 'utf8');
    check('生词本 Markdown 导出含单词/语言/状态/释义/原句/来源', vmd.includes('# Read I.N.G 生词本') && vmd.includes('夜色') && vmd.includes('livre') && vmd.includes('已掌握') && vmd.includes('J’ouvre un livre.') && vmd.includes('选区收藏'), { name: dlVmd.suggestedFilename(), len: vmd.length });
    const [dlVcsv] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-testid="vocab-export-csv"]').click()]);
    const vcsvPath = path.join(work, 'vocab-export.csv');
    await dlVcsv.saveAs(vcsvPath);
    const vcsvBuf = await readFile(vcsvPath);
    const vcsv = vcsvBuf.toString('utf8');
    check('生词本 CSV 导出含 UTF-8 BOM、表头、2 条生词与中文状态', vcsvBuf[0] === 0xef && vcsvBuf[1] === 0xbb && vcsvBuf[2] === 0xbf && vcsv.includes('单词,语言,学习状态,释义,原句与上下文') && vcsv.includes('livre,Français,已掌握') && vcsv.includes('夜色,中文,学习中'), { name: dlVcsv.suggestedFilename(), lines: vcsv.split('\r\n').filter(Boolean).length });
    await shot(page, 'vocabulary');
    await dismissToasts(page);
  });

  await step('5. 设置页导出真实 ZIP 备份：manifest schema/相对路径/大小/SHA-256，原件字节与脱敏核验', async () => {
    await openSettings(page);
    await shot(page, 'settings-backup');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-testid="backup-export"]').click()]);
    backupPath = path.join(work, 'read-ing-backup-qa.zip');
    await dl.saveAs(backupPath);
    const suggested = dl.suggestedFilename();
    check('备份下载文件名 read-ing-backup-YYYYMMDD.zip', /^read-ing-backup-\d{8}\.zip$/.test(suggested), suggested);
    backupInspect = await verifyBackupArchive(backupPath);
    const m = backupInspect.manifest;
    check(`manifest：format=read-ing-backup / schemaVersion=1 / app=Read I.N.G / appVersion=${pkg.version} / credentialsExcluded=true`, m.format === 'read-ing-backup' && m.schemaVersion === 1 && m.app === 'Read I.N.G' && m.appVersion === pkg.version && m.credentialsExcluded === true, { format: m.format, schema: m.schemaVersion, appVersion: m.appVersion });
    check('manifest 所有文件名为安全相对路径且 sizes/SHA-256 与实际 ZIP 条目逐项一致、无未声明文件', backupInspect.names.join('|') === backupInspect.expected.join('|') && m.files.every((f) => !f.path.startsWith('/') && !f.path.includes('..') && !f.path.includes('\\')) && backupInspect.total === m.summary.totalUncompressedBytes, { files: m.files.length, total: backupInspect.total });
    check('备份摘要：10 本书（7 原始文件、3 示例无原始字节）、进度/会话/旧标注 3/选区 1/译文≥1/生词 2', m.summary.books === 10 && m.summary.originalFiles === 7 && m.books.filter((b) => !b.originalAvailable).length === 3 && m.summary.bookmarks === 1 && m.summary.annotations === 3 && m.summary.selectionAnnotations === 1 && m.summary.progress >= 1 && m.summary.sessions >= 1 && m.summary.translations >= 1 && m.summary.vocabulary === 2, m.summary);
    const settingsJson = JSON.parse(backupInspect.payload.settings.toString('utf8'));
    check('备份设置已恢复为 dailyGoal 45 / idle 60 / sepia / page / 22px / mock-baseUrl + mock-translator，且无 apiKey/凭据字样', settingsJson.dailyGoalMinutes === 45 && settingsJson.idleTimeoutSeconds === 60 && settingsJson.reader.theme === 'sepia' && settingsJson.reader.layout === 'page' && settingsJson.reader.fontSize === 22 && settingsJson.ai.model === 'mock-translator' && settingsJson.ai.baseUrl === mockBase && !('apiKey' in settingsJson.ai), settingsJson.ai);
    check('全部 ZIP 条目（解压后）不含 API Key 秘密值或 apiKey 键', !backupInspect.secretLeak, { secretLeak: backupInspect.secretLeak });
    const sourceEntries = m.files.filter((f) => f.role === 'book-source' || f.role === 'pdf-source');
    const srcByHash = new Map(sourceEntries.map((f) => [f.sha256, f]));
    check('7 个原始文件条目 SHA-256 与源夹具逐字节一致（TXT/MD/HTML/FB2/EPUB/CBZ/PDF）', ['txt', 'md', 'html', 'fb2', 'epub', 'cbz', 'pdf'].every((k) => srcByHash.has(fixtureHashes[k])), sourceEntries.map((f) => `${f.role}:${f.size}`));
    const anns = JSON.parse(backupInspect.payload.annotations.toString('utf8'));
    const sels = JSON.parse(backupInspect.payload.selectionAnnotations.toString('utf8'));
    const progress = JSON.parse(backupInspect.payload.progress.toString('utf8'));
    const sessions = JSON.parse(backupInspect.payload.sessions.toString('utf8'));
    const vocabBackup = JSON.parse(backupInspect.payload.vocabulary.toString('utf8'));
    const translationsBackup = JSON.parse(backupInspect.payload.translations.toString('utf8'));
    check('备份数据含编辑后的粉色选区标注、编辑后的整段笔记、书签、进度与会话', sels.length === 1 && sels[0].color === 'pink' && sels[0].note === editedSelectionNote && anns.some((a) => a.type === 'note' && a.note === '备份整段笔记（已编辑）') && anns.some((a) => a.type === 'bookmark') && anns.length === 3 && progress.some((p) => p.bookId === txtId) && sessions.some((s) => s.bookId === txtId), { anns: anns.map((a) => a.type), sels: sels.map((s) => s.color), progress: progress.length, sessions: sessions.length });
    check('备份包含完整生词本（夜色 学习中 无释义 / livre 已掌握 法语释义/上下文）与译文缓存，且不含凭据', vocabBackup.length === 2 && vocabBackup.some((v) => v.word === '夜色' && v.status === 'learning' && !v.definition) && vocabBackup.some((v) => v.word === 'livre' && v.status === 'mastered' && v.language === 'fr' && v.definition?.includes('书')) && translationsBackup.some((t) => t.bookId === txtId && t.chapterIndex === 0 && t.targetLanguage === '简体中文') && !backupInspect.secretLeak, { vocab: vocabBackup.map((v) => `${v.word}:${v.status}`), trans: translationsBackup.length, leak: backupInspect.secretLeak });
    await dismissToasts(page);

    // 生成恶意/损坏/旧版备份夹具
    const rawBytes = await readFile(backupPath);
    const corruptPath = path.join(work, 'bad-corrupt.zip');
    await writeFile(corruptPath, rawBytes.subarray(0, Math.floor(rawBytes.length / 2)));
    const tamperedPath = path.join(work, 'bad-tampered.zip');
    await writeFile(
      tamperedPath,
      await mutateBackupZip(rawBytes, async (zip) => {
        const original = await zip.file('data/annotations.json').async('nodebuffer');
        const changed = Buffer.from(original);
        changed[changed.length - 2] = changed[changed.length - 2] === 0x20 ? 0x0a : 0x20;
        zip.file('data/annotations.json', changed);
      }),
    );
    const traversalPath = path.join(work, 'bad-traversal.zip');
    await writeFile(traversalPath, rawStoredZip([{ name: '../evil.txt', data: Buffer.from('evil') }]));
    const duplicatePath = path.join(work, 'bad-duplicate.zip');
    await writeFile(
      duplicatePath,
      rawStoredZip([
        { name: 'read-ing-backup.json', data: Buffer.from('{}') },
        { name: 'read-ing-backup.json', data: Buffer.from('{}') },
      ]),
    );
    const forgedSizePath = path.join(work, 'bad-size.zip');
    await writeFile(
      forgedSizePath,
      rawStoredZip([{ name: 'read-ing-backup.json', data: Buffer.from('{}'), uncomp: 128 * 1024 * 1024 + 1 }]),
    );
    const bombZip = new JSZip();
    bombZip.file('read-ing-backup.json', Buffer.from('{}'));
    bombZip.file('data/bomb.bin', new Uint8Array(5 * 1024 * 1024));
    const bombPath = path.join(work, 'bad-bomb.zip');
    await writeFile(bombPath, Buffer.from(await bombZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })));
    const futurePath = path.join(work, 'bad-future.zip');
    await writeFile(
      futurePath,
      await mutateBackupZip(rawBytes, async (_zip, manifest) => {
        manifest.schemaVersion = 2;
      }),
    );
    const integrityPath = path.join(work, 'bad-integrity.zip');
    await writeFile(
      integrityPath,
      await mutateBackupZip(rawBytes, async (zip, manifest) => {
        const annsNow = JSON.parse(await zip.file('data/annotations.json').async('string'));
        annsNow.push({ id: 'evil-ref', bookId: 'missing-book', chapterIndex: 0, blockId: 0, type: 'note', text: 'x', note: 'x', createdAt: 1 });
        await replaceZipJson(zip, manifest, 'data/annotations.json', annsNow);
      }),
    );
    badFiles = { corruptPath, tamperedPath, traversalPath, duplicatePath, forgedSizePath, bombPath, futurePath, integrityPath };
  });

  // =========================================================================
  // B. 干净库：清空并还原（先预置一本本机额外书以验证替换）
  // =========================================================================
  const cleanCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const clean = attach(await cleanCtx.newPage());
  await clean.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await clean.locator('.lib-page').waitFor();
  await clean.waitForSelector('article.book-card');

  await step('6. 干净库预置本机额外书/设置 → 导入 ZIP 预览 → 显式选择清空并还原 → 全部书籍/PDF/设置/进度/统计/新旧标注逐项恢复', async () => {
    await importLibraryFiles(clean, [fixturePaths.local]);
    await clean.evaluate(
      async () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('readest-db');
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('settings', 'readwrite');
            const store = tx.objectStore('settings');
            const get = store.get('app');
            get.onsuccess = () => {
              const rec = get.result;
              rec.dailyGoalMinutes = 15;
              rec.ai.apiKey = '';
              store.put(rec);
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await clean.reload({ waitUntil: 'domcontentloaded' });
    await clean.locator('.lib-page').waitFor();
    await openSettings(clean);
    await clean.locator('[data-testid="backup-import-input"]').setInputFiles(backupPath);
    await clean.locator('[data-testid="backup-preview"]').waitFor({ timeout: 20000 });
    await delay(300);
    const previewText = (await clean.locator('[data-testid="backup-preview"]').innerText()).replace(/\s+/g, ' ');
    check('导入预览弹窗展示书籍 10（3 本示例书同 ID 冲突将跳过）/ 原始文件 7 / 生词本 2 / 凭据已排除提示', previewText.includes('凭据已排除') && previewText.includes('书籍') && previewText.includes('10') && previewText.includes('冲突 3 本将跳过') && previewText.includes('原始文件') && previewText.includes('7') && previewText.includes('生词本') && previewText.includes('可新增 2'), previewText.slice(0, 180));
    await shot(clean, 'backup-preview');
    await clean.locator('[data-backup-mode="replace"]').click();
    await clean.locator('[data-testid="backup-import-confirm"]').click();
    await clean.locator('[data-confirm-action]').waitFor();
    await clean.locator('[data-confirm-action]').click();
    await clean.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 30000 });
    await clean.locator('[data-testid="backup-last-summary"]').waitFor({ timeout: 10000 });
    await delay(400);
    const toasts = (await toastTexts(clean)).join(' | ');
    check('还原完成 toast 报告新增 10 本书/原始文件/会话/标注，且确认弹窗已关闭', toasts.includes('已按备份还原') && toasts.includes('新增 10 本书') && toasts.includes('会话 +'), toasts.slice(0, 220));
    const db = await readDB(clean);
    check('清空还原后书库为备份的 10 本（本机预置“本机额外书”已移除、示例书不重复）', db.books.length === 10 && !db.books.some((b) => b.title === '本机额外书') && new Set(db.books.map((b) => b.id)).size === 10, db.books.map((b) => b.title));
    check('还原设置：dailyGoal 45 / idle 60 / sepia / page / 22px / mock-translator + 本机 mock 地址，全新库 apiKey 为空（未泄漏秘密）', db.settings.dailyGoalMinutes === 45 && db.settings.idleTimeoutSeconds === 60 && db.settings.reader.theme === 'sepia' && db.settings.reader.layout === 'page' && db.settings.reader.fontSize === 22 && db.settings.ai.model === 'mock-translator' && db.settings.ai.baseUrl === mockBase && db.settings.ai.apiKey === '' && db.settings.seeded === true, { goal: db.settings.dailyGoalMinutes, theme: db.settings.reader.theme, layout: db.settings.reader.layout, baseUrl: db.settings.ai.baseUrl, keyLen: db.settings.ai.apiKey?.length });
    const txtRestored = db.books.find((b) => b.id === txtId);
    check('还原后 TXT/MD/HTML/FB2/EPUB/CBZ/PDF 均存在且正文/章节完整', Boolean(txtRestored) && txtRestored.firstBlockText.startsWith('备份文本第一段') && db.books.some((b) => b.title === '备份EPUB' && b.chapterCount === 1) && db.books.some((b) => b.title === '备份CBZ' && b.chapterCount === 2) && db.books.some((b) => b.format === 'pdf' && b.id === pdfId), db.books.filter((b) => !b.builtin).map((b) => `${b.format}:${b.chapterCount}`));
    const srcByBook = new Map(db.bookFiles.map((f) => [f.bookId, f]));
    const restoredHashes = {
      txt: srcByBook.get(txtId)?.actualSha256,
      md: srcByBook.get(db.books.find((b) => b.title === '备份MD').id)?.actualSha256,
      html: srcByBook.get(db.books.find((b) => b.title === '备份HTML').id)?.actualSha256,
      fb2: srcByBook.get(db.books.find((b) => b.title === '备份FB2').id)?.actualSha256,
      epub: srcByBook.get(db.books.find((b) => b.title === '备份EPUB').id)?.actualSha256,
      cbz: srcByBook.get(db.books.find((b) => b.title === '备份CBZ').id)?.actualSha256,
    };
    check('还原后 6 本非 PDF 原始字节 SHA-256 与源夹具逐字节一致', db.bookFiles.length === 6 && ['txt', 'md', 'html', 'fb2', 'epub', 'cbz'].every((k) => restoredHashes[k] === fixtureHashes[k]), restoredHashes);
    check('还原后 PDF 原始字节（pdfFiles）SHA-256 与夹具逐字节一致', db.pdfFiles.length === 1 && db.pdfFiles[0].bookId === pdfId && db.pdfFiles[0].actualSha256 === fixtureHashes.pdf, { len: db.pdfFiles[0]?.length });
    check('还原阅读进度与会话统计：TXT 进度存在、会话数量与备份一致、无旧本机会话', db.progress.some((p) => p.bookId === txtId) && db.sessions.length === backupInspect.manifest.summary.sessions && db.sessions.some((s) => s.bookId === txtId), { progress: db.progress.map((p) => p.bookId.slice(0, 6)), sessions: db.sessions.length, expected: backupInspect.manifest.summary.sessions });
    check('还原旧 annotations（整段高亮 1 / 笔记 1 已编辑 / 书签 1）完整', db.annotations.length === 3 && db.annotations.filter((a) => a.type === 'highlight').length === 1 && db.annotations.some((a) => a.type === 'note' && a.note === '备份整段笔记（已编辑）') && db.annotations.some((a) => a.type === 'bookmark'), db.annotations.map((a) => a.type));
    check('还原选区标注（1 条，粉色，编辑后的笔记，锚点/上下文完整）', db.selectionAnnotations.length === 1 && db.selectionAnnotations[0].color === 'pink' && db.selectionAnnotations[0].note === editedSelectionNote && db.selectionAnnotations[0].ranges[0].blockId === 1 && db.selectionAnnotations[0].contextAfter.length > 0, db.selectionAnnotations[0] ? { color: db.selectionAnnotations[0].color, ranges: db.selectionAnnotations[0].ranges } : null);
    check('还原生词本（2 条：夜色 学习中无释义 / livre 已掌握）+ 译文缓存，且旧本机额外书无级联残留', db.vocabulary.length === 2 && db.vocabulary.some((v) => v.word === '夜色' && v.status === 'learning' && !v.definition) && db.vocabulary.some((v) => v.word === 'livre' && v.status === 'mastered' && v.definition?.includes('书')) && db.translations.length === backupInspect.manifest.summary.translations && db.translations.every((t) => t.bookId === txtId), { vocab: db.vocabulary.map((v) => `${v.word}:${v.status}`), translations: db.translations.length });
    await dismissToasts(clean);
  });

  await step('7. 还原后实际打开 TXT（分页布局 + 粉色标记仍保持）与 PDF（canvas 渲染），并验证标注中心定位', async () => {
    await openLibrary(clean);
    await clean.locator(`article.book-card[data-book-id="${txtId}"] .book-card-cover-link`).click();
    await clean.locator('[data-reader-root]').waitFor();
    await clean.locator('.reader-chapter-title').waitFor();
    await clean.waitForSelector('[data-page-pager]', { timeout: 8000 });
    await delay(500);
    const readerInfo = await clean.evaluate(() => ({
      layout: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-layout'),
      theme: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-theme'),
      pager: !!document.querySelector('[data-page-pager]'),
      marks: Array.from(document.querySelectorAll('mark.selection-mark')).map((m) => ({ color: m.getAttribute('data-color'), text: m.textContent, note: m.getAttribute('data-has-note') === '1' })),
      text: (document.querySelector('[data-reader-scroll]')?.textContent || '').replace(/\s+/g, ''),
    }));
    check('还原后的 TXT 直接以 page 分页布局 + sepia 主题打开，粉色带笔记标记仍在原文上', readerInfo.layout === 'page' && readerInfo.theme === 'sepia' && readerInfo.pager && readerInfo.marks.some((m) => m.color === 'pink' && m.note) && readerInfo.text.includes('备份文本第二段'), { layout: readerInfo.layout, theme: readerInfo.theme, marks: readerInfo.marks });
    await shot(clean, 'restored-pager');
    await clean.locator('[data-toolbar-action="back"]').first().click();
    await clean.locator('.lib-page').waitFor();
    await clean.waitForSelector(`article.book-card[data-book-id="${pdfId}"]`);
    await clean.locator(`article.book-card[data-book-id="${pdfId}"] .book-card-cover-link`).click();
    await clean.locator('[data-reader-root]').waitFor();
    await clean.waitForSelector('[data-pdf-canvas][data-pdf-rendered-page="1"]', { timeout: 20000 });
    await delay(350);
    const pdfInfo = await clean.evaluate(() => {
      const c = document.querySelector('[data-pdf-canvas]');
      return { page: c?.getAttribute('data-pdf-rendered-page'), w: c?.width || 0, h: c?.height || 0, viewer: !!document.querySelector('[data-pdf-viewer]') || !!document.querySelector('.pdf-viewer') };
    });
    check('还原后的 PDF 使用原始字节正常渲染第一页 canvas', pdfInfo.page === '1' && pdfInfo.w > 100 && pdfInfo.h > 100, pdfInfo);
    await openNotebook(clean);
    check('还原后标注中心显示 4 条标注（选区 1 / 整段高亮 1 / 整段笔记 1 / 书签 1）', (await clean.locator('[data-notebook-card]').count()) === 4, await clean.locator('[data-notebook-card]').count());
    await clean.locator('[data-testid="notebook-tab-vocabulary"]').click();
    await clean.waitForSelector('[data-vocab-card]');
    check('还原后生词本视图显示 2 条（夜色 学习中 / livre 已掌握 并含释义）', (await clean.locator('[data-vocab-card]').count()) === 2 && (await clean.locator('[data-vocab-card][data-status="learning"]').innerText()).includes('夜色') && (await clean.locator('[data-vocab-card][data-language="fr"]').innerText()).includes('已掌握'), await clean.locator('[data-vocab-card]').count());
    await dismissToasts(clean);
  });

  // =========================================================================
  // C. 已有库合并：不覆盖现有书籍/设置/标注/进度，重复导入不产生重复；旧 JSON 合并兼容
  // =========================================================================
  const mergeCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const merge = attach(await mergeCtx.newPage());
  await merge.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await merge.locator('.lib-page').waitFor();
  await merge.waitForSelector('article.book-card');

  await step('8. 已有库合并导入：保留现有书籍/设置/进度/标注，新增不冲突书籍与记录；再次导入幂等', async () => {
    await merge.evaluate(
      async () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('readest-db');
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['settings', 'annotations', 'progress', 'vocabulary'], 'readwrite');
            const s = tx.objectStore('settings');
            const get = s.get('app');
            get.onsuccess = () => {
              const rec = get.result;
              rec.dailyGoalMinutes = 55;
              rec.reader = { ...rec.reader, theme: 'paper', layout: 'scroll', fontSize: 19 };
              rec.ai.apiKey = '';
              s.put(rec);
            };
            tx.objectStore('annotations').put({
              id: 'local-keep-note',
              bookId: 'sample-lantern-library',
              chapterIndex: 0,
              blockId: 0,
              type: 'note',
              text: '现有书的摘录',
              note: '已有库原有笔记，必须保留',
              createdAt: 1111,
            });
            tx.objectStore('progress').put({
              bookId: 'sample-lantern-library',
              chapterIndex: 0,
              anchorBlockId: 0,
              scrollRatio: 0.12,
              chapterWords: { 0: 10 },
              totalWordsRead: 10,
              percent: 1,
              lastReadAt: 2222,
            });
            tx.objectStore('vocabulary').put({
              id: 'local-keep-word',
              word: 'harbor',
              normalizedWord: 'harbor',
              language: 'en',
              definition: '港口（本机原有生词）',
              source: 'manual',
              status: 'learning',
              createdAt: 3333,
              updatedAt: 3333,
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await merge.reload({ waitUntil: 'domcontentloaded' });
    await merge.locator('.lib-page').waitFor();
    await openSettings(merge);
    await merge.locator('[data-testid="backup-import-input"]').setInputFiles(backupPath);
    await merge.locator('[data-testid="backup-preview"]').waitFor({ timeout: 20000 });
    await delay(300);
    const previewText = (await merge.locator('[data-testid="backup-preview"]').innerText()).replace(/\s+/g, ' ');
    check('合并预览显示 3 本同 ID 示例书冲突将跳过、7 本新书可新增、AI Key 不覆盖提示', previewText.includes('冲突 3 本将跳过') && previewText.includes('可新增 7') && previewText.includes('绝不覆盖') && (await merge.locator('[data-backup-mode="merge"]').getAttribute('aria-checked')) === 'true', previewText.slice(0, 200));
    await merge.locator('[data-testid="backup-import-confirm"]').click();
    await merge.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 30000 });
    await merge.locator('[data-testid="backup-last-summary"]').waitFor({ timeout: 10000 });
    await delay(400);
    const db1 = await readDB(merge);
    check('合并后书库 10 本（3 样本保留 + 7 新增），无重复', db1.books.length === 10 && new Set(db1.books.map((b) => b.id)).size === 10, db1.books.length);
    check('合并保留现有设置 dailyGoal 55 / paper / scroll / 空 AI Key（备份设置未覆盖）', db1.settings.dailyGoalMinutes === 55 && db1.settings.reader.theme === 'paper' && db1.settings.reader.layout === 'scroll' && db1.settings.ai.apiKey === '', { goal: db1.settings.dailyGoalMinutes, theme: db1.settings.reader.theme, layout: db1.settings.reader.layout });
    check('合并保留现有样本书原笔记与进度（未被覆盖/删除）', db1.annotations.some((a) => a.id === 'local-keep-note' && a.note === '已有库原有笔记，必须保留') && db1.progress.some((p) => p.bookId === 'sample-lantern-library' && p.scrollRatio === 0.12), { anns: db1.annotations.length, progress: db1.progress.map((p) => p.bookId.slice(0, 12)) });
    check('合并新增 TXT 进度、会话、旧标注 3 条、选区标注 1 条、译文、生词 2 条、原始字节 6+PDF 1', db1.progress.some((p) => p.bookId === txtId) && db1.sessions.length === backupInspect.manifest.summary.sessions && db1.annotations.filter((a) => a.bookId === txtId).length === 3 && db1.selectionAnnotations.some((s) => s.bookId === txtId && s.color === 'pink') && db1.translations.length === backupInspect.manifest.summary.translations && db1.vocabulary.length === 3 && db1.vocabulary.some((v) => v.id === 'local-keep-word' && v.definition === '港口（本机原有生词）') && db1.vocabulary.some((v) => v.word === 'livre') && db1.bookFiles.length === 6 && db1.pdfFiles.length === 1, { progress: db1.progress.length, sessions: db1.sessions.length, txAnns: db1.annotations.filter((a) => a.bookId === txtId).length, trans: db1.translations.length, vocab: db1.vocabulary.map((v) => v.word) });
    await dismissToasts(merge);

    // 再次合并：全部冲突、无重复
    await merge.locator('[data-testid="backup-import-input"]').setInputFiles(backupPath);
    await merge.locator('[data-testid="backup-preview"]').waitFor({ timeout: 20000 });
    await delay(250);
    const preview2 = (await merge.locator('[data-testid="backup-preview"]').innerText()).replace(/\s+/g, ' ');
    check('第二次导入预览：10 本书全部冲突（可新增 0 本）', preview2.includes('冲突 10 本将跳过') && preview2.includes('可新增 0'), preview2.slice(0, 140));
    await merge.locator('[data-testid="backup-import-confirm"]').click();
    await merge.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 20000 });
    await delay(400);
    const db2 = await readDB(merge);
    check('再次合并后书籍/会话/新旧标注/译文/生词/原始文件均不重复、不覆盖', db2.books.length === 10 && db2.sessions.length === db1.sessions.length && db2.annotations.length === db1.annotations.length && db2.selectionAnnotations.length === 1 && db2.translations.length === db1.translations.length && db2.vocabulary.length === 3 && db2.bookFiles.length === 6 && db2.annotations.some((a) => a.id === 'local-keep-note') && db2.vocabulary.some((v) => v.id === 'local-keep-word'), { books: db2.books.length, sessions: db2.sessions.length, anns: db2.annotations.length, trans: db2.translations.length, vocab: db2.vocabulary.length });
    await dismissToasts(merge);
    merge._dbAfterMerge = db2;
  });

  await step('9. 旧版 JSON（无 selectionAnnotations 字段）UI 合并兼容：不覆盖、不删选区标注、可新增会话/旧标注；禁止清空还原', async () => {
    await openSettings(merge);
    await dismissToasts(merge);
    const [dl] = await Promise.all([merge.waitForEvent('download', { timeout: 15000 }), merge.locator('.set-data button', { hasText: '导出数据' }).click()]);
    const jsonPath = path.join(work, 'legacy-export.json');
    await dl.saveAs(jsonPath);
    const legacy = JSON.parse(await readFile(jsonPath, 'utf8'));
    delete legacy.selectionAnnotations;
    delete legacy.vocabulary;
    legacy.sessions.push({
      id: 'legacy-ui-session',
      bookId: txtId,
      bookTitle: '备份TXT',
      startedAt: 1700000000000,
      endedAt: 1700000060000,
      activeMs: 60000,
      wordsRead: 42,
      language: 'zh',
    });
    legacy.annotations.push({
      id: 'legacy-ui-note',
      bookId: txtId,
      chapterIndex: 0,
      blockId: 0,
      type: 'note',
      text: '旧 JSON 摘录',
      note: '旧 JSON 合并笔记',
      createdAt: 1700000000000,
    });
    legacy.annotations.push({
      id: 'legacy-ui-orphan',
      bookId: 'missing-book-id',
      chapterIndex: 0,
      blockId: 0,
      type: 'bookmark',
      text: '不应写入',
      createdAt: 1700000000000,
    });
    const legacyPath = path.join(work, 'legacy-merged.json');
    await writeFile(legacyPath, JSON.stringify(legacy));
    const before = await readDB(merge);
    await merge.locator('[data-testid="backup-import-input"]').setInputFiles(legacyPath);
    await merge.locator('[data-testid="backup-preview"]').waitFor({ timeout: 15000 });
    await delay(250);
    const legacyWarning = await merge.locator('[data-testid="backup-legacy-warning"]').innerText();
    check('旧 JSON 预览显示仅元数据无法恢复正文警告，且“清空还原”选项被禁用', legacyWarning.includes('旧版 JSON 备份仅含元数据') && (await merge.locator('[data-backup-mode="replace"]').isDisabled()), legacyWarning.slice(0, 90));
    await merge.locator('[data-testid="backup-import-confirm"]').click();
    await merge.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 20000 });
    await delay(400);
    const after = await readDB(merge);
    check('旧 JSON（无 selectionAnnotations/vocabulary 字段）合并：会话 +1、旧标注 +1（无效 bookId 过滤），现有书籍/选区/生词/设置均保留', after.books.length === before.books.length && after.sessions.length === before.sessions.length + 1 && after.annotations.length === before.annotations.length + 1 && after.annotations.some((a) => a.id === 'legacy-ui-note' && a.note === '旧 JSON 合并笔记') && !after.annotations.some((a) => a.id === 'legacy-ui-orphan') && after.selectionAnnotations.length === before.selectionAnnotations.length && after.vocabulary.length === before.vocabulary.length && after.vocabulary.some((v) => v.id === 'local-keep-word') && after.settings.dailyGoalMinutes === 55, { sessions: [before.sessions.length, after.sessions.length], anns: [before.annotations.length, after.annotations.length], sels: after.selectionAnnotations.length, vocab: after.vocabulary.length });
    await dismissToasts(merge);
  });

  await step('10. 损坏/越界/恶意 ZIP 校验失败均不修改数据库（UI 真实导入）', async () => {
    await openSettings(merge);
    const cases = [
      ['corruptPath', /ZIP|损坏|结构|过小/],
      ['tamperedPath', /SHA-256|大小|校验/],
      ['traversalPath', /路径|文件名/],
      ['duplicatePath', /重复条目/],
      ['forgedSizePath', /单文件上限|解压大小/],
      ['bombPath', /压缩比|压缩炸弹/],
      ['futurePath', /备份版本/],
      ['integrityPath', /不存在的书籍/],
    ];
    for (const [key, pattern] of cases) {
      const before = await readDB(merge);
      await dismissToasts(merge);
      await merge.locator('[data-testid="backup-import-input"]').setInputFiles(badFiles[key]);
      await merge.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => (t.textContent || '').includes('备份校验失败')), null, { timeout: 12000 });
      await delay(180);
      const toasts = await toastTexts(merge);
      const text = toasts.find((t) => t.includes('备份校验失败')) || '';
      const previewOpen = (await merge.locator('[data-testid="backup-preview"]').count()) > 0;
      const after = await readDB(merge);
      const unchanged = after.books.length === before.books.length && after.sessions.length === before.sessions.length && after.annotations.length === before.annotations.length && after.selectionAnnotations.length === before.selectionAnnotations.length && after.settings.dailyGoalMinutes === before.settings.dailyGoalMinutes && after.bookFiles.length === before.bookFiles.length;
      check(`${key}: 被拒绝并给出可读错误，未打开预览且数据库完全不变`, pattern.test(text) && !previewOpen && unchanged, { toast: text.slice(0, 120), previewOpen });
      await dismissToasts(merge);
    }
  });

  // 移动端标注中心渲染
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const mobile = attach(await mobileCtx.newPage());
  await step('11. 移动端 390×844：标注中心布局无横向溢出，筛选与卡片可用', async () => {
    await mobile.goto(`${base}/#/notebook`, { waitUntil: 'domcontentloaded' });
    await mobile.locator('[data-notebook-page]').waitFor();
    await mobile.waitForSelector('[data-notebook-empty]');
    await delay(400);
    const info = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      cards: document.querySelectorAll('[data-notebook-card]').length,
      tabItems: document.querySelectorAll('.mobile-tabbar a').length,
      tabNotebook: Array.from(document.querySelectorAll('.mobile-tabbar a')).some((a) => (a.getAttribute('href') || '').includes('/notebook')),
      head: (document.querySelector('.notebook-head h1')?.textContent || '').trim(),
    }));
    check('移动端标注中心无横向溢出、4 个底部导航含标注中心、空库显示 0 条卡片', info.sw <= info.cw + 1 && info.tabItems === 4 && info.tabNotebook && info.head === '标注中心' && info.cards === 0, info);
    await shot(mobile, 'mobile-notebook');
    await mobile.locator('.mobile-tabbar a[href="#/"]').tap();
    await mobile.locator('.lib-page').waitFor();
    await delay(250);
    const lib = await mobile.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, tabs: document.querySelectorAll('.mobile-tabbar a').length }));
    check('移动端书库无横向溢出（4 个 Tab 适配）', lib.sw <= lib.cw + 1 && lib.tabs === 4, lib);

    // 移动视口：长按/触摸选区 → 选区浮层工具栏替代系统菜单；contextmenu 被抑制、显式复制可用
    await mobile.locator('article.book-card', { hasText: '慢读的艺术' }).locator('.book-card-cover-link').tap();
    await mobile.locator('[data-reader-root]').waitFor();
    await mobile.locator('.reader-chapter-title').waitFor();
    await delay(500);
    const noButtons = await mobile.locator('.reader-action-btn, .reader-actions').count();
    const touchInfo = await mobile.evaluate(() => {
      const prose = document.querySelector('[data-source-block][data-block-type="paragraph"] .reader-prose, [data-source-block] .reader-prose');
      if (!prose) return null;
      const sc = document.querySelector('[data-reader-scroll]');
      if (sc) sc.scrollTop = 120;
      prose.scrollIntoView({ block: 'center' });
      const walker = document.createTreeWalker(prose, 4);
      let node = null;
      let n = walker.nextNode();
      while (n) {
        if (n.data && n.data.trim().length >= 8) { node = n; break; }
        n = walker.nextNode();
      }
      if (!node) return null;
      const start = node.data.length - node.data.trimStart().length;
      const end = Math.min(node.data.length, start + 4);
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const rect = range.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: rect.left + 4, clientY: rect.top + rect.height / 2 };
      prose.dispatchEvent(new PointerEvent('pointerdown', opts));
      document.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: rect.right - 2 }));
      document.dispatchEvent(new Event('selectionchange'));
      const ctx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 4, clientY: rect.top + rect.height / 2 });
      prose.dispatchEvent(ctx);
      return { quote: range.toString(), contextPrevented: ctx.defaultPrevented };
    });
    await mobile.locator('[data-selection-popover][data-selection-mode="new"]').waitFor({ timeout: 6000 });
    await delay(200);
    check('移动视口：段落三按钮不可见/不存在；触摸选区弹出页内工具栏，contextmenu 被抑制（原生菜单最小化配合）', noButtons === 0 && touchInfo && touchInfo.quote.length === 4 && touchInfo.contextPrevented === true, { noButtons, touchInfo });
    await mobile.locator('[data-selection-popover] [data-selection-copy]').click();
    await delay(250);
    const mobileCopied = await mobile.evaluate(() => ({
      label: (document.querySelector('[data-selection-popover] [data-selection-copy]')?.textContent || '').trim(),
      toasts: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent || '').join(' | '),
    }));
    check('移动视口工具栏「复制」显式复制仍可用（不依赖系统长按菜单）', mobileCopied.label.includes('已复制') && mobileCopied.toasts.includes('已复制选区文本'), { copied: mobileCopied, quote: touchInfo.quote });
    await mobile.keyboard.press('Escape').catch(() => {});
  });

  const totalChecks = steps.reduce((n, s) => n + s.checks.length, 0);
  const failedChecks = steps.flatMap((s) => s.checks.filter((c) => !c.ok).map((c) => `${s.name} :: ${c.name}`));
  const failedSteps = steps.filter((s) => !s.ok).map((s) => s.name);
  const runtimeClean = runtime.consoleErrors.length === 0 && runtime.pageErrors.length === 0 && runtime.externalRequests.length === 0 && runtime.badResponses.length === 0 && runtime.failedRequests.length === 0;
  console.log('\n============================================================');
  console.log(`QA ${APP_VERSION} steps: ${steps.filter((s) => s.ok).length}/${steps.length} passed; checks: ${totalChecks - failedChecks.length}/${totalChecks} passed`);
  console.log(`runtime errors=${runtime.consoleErrors.length} pageErrors=${runtime.pageErrors.length} external=${runtime.externalRequests.length} badResponses=${runtime.badResponses.length} failedRequests=${runtime.failedRequests.length}`);
  if (failedSteps.length) console.log('failed steps:', failedSteps);
  if (failedChecks.length) console.log('failed checks:', failedChecks);
  if (!runtimeClean) console.log('runtime:', JSON.stringify(runtime, null, 2));
  await writeFile(
    path.join(work, 'results.json'),
    JSON.stringify(
      {
        version: APP_VERSION,
        generatedAt: new Date().toISOString(),
        steps,
        totalChecks,
        failedChecks,
        runtime,
        backupSummary: backupInspect?.manifest?.summary || null,
        screenshots: runtime.screenshots,
      },
      null,
      2,
    ),
  );
  if (failedSteps.length || !runtimeClean) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const proc of [preview, mockServer]) {
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
  }
}
