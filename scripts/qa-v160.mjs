// QA for Read I.N.G v1.6.0 (F5): pasted-text import + DOCX / RTF import, reader rendering,
// raw bytes persistence, malformed input errors, full ZIP backup roundtrip and 390px mobile layout.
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
const base = 'http://127.0.0.1:4296';
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v160');
const fixturesDir = path.join(work, 'fixtures');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const APP_VERSION = `v${pkg.version}`;
await mkdir(shots, { recursive: true });
await mkdir(fixturesDir, { recursive: true });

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
  page.setDefaultTimeout(8000);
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
  const file = `v160-${name}.png`;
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
  await page.locator('.side-nav a[href="#/settings"]').click();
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
            out.books = reqs.books.result.map((b) => ({
              id: b.id,
              title: b.title,
              author: b.author,
              format: b.format,
              totalWords: b.totalWords,
              chapterCount: b.chapters.length,
              chapterTitles: b.chapters.map((c) => c.title),
              firstChapterTitle: b.chapters[0]?.title || '',
              firstBlockText: b.chapters[0]?.blocks?.[0]?.text || '',
              firstBlockHtml: b.chapters[0]?.blocks?.[0]?.html || '',
              allText: b.chapters.flatMap((c) => c.blocks.map((bl) => bl.text)).join('\n'),
              allHtml: b.chapters.flatMap((c) => c.blocks.map((bl) => bl.html)).join('\n'),
            }));
            const bookFiles = [];
            for (const rec of reqs.bookFiles.result) {
              const bytes = rec.data instanceof Uint8Array ? rec.data : new Uint8Array(rec.data);
              bookFiles.push({
                bookId: rec.bookId,
                size: rec.size,
                length: bytes.byteLength,
                fileName: rec.fileName,
                mediaType: rec.mediaType,
                sha256: rec.sha256,
                actualSha256: await hashOf(rec.data),
                headHex: Array.from(bytes.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join(''),
                headText: new TextDecoder().decode(bytes.slice(0, 12)),
              });
            }
            out.bookFiles = bookFiles;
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
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
async function makeDocx() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>DOCX 导入样例</dc:title><dc:creator>测试作者</dc:creator><dc:subject>DOCX 浏览器验证</dc:subject></cp:coreProperties>`,
  );
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="${W_NS}"><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="Heading 2"/></w:style></w:styles>`,
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>DOCX 第一章 起点</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">Hello </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>DOCX bold</w:t></w:r><w:r><w:t xml:space="preserve"> and </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>italic</w:t></w:r><w:r><w:br/><w:t>second line</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>DOCX 列表项一</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>DOCX 小节标题</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>名称</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>数量</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>苹果</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t>&lt;script&gt;window.__docxXss=1&lt;/script&gt; 安全文本</w:t></w:r></w:p>
    <w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>DOCX 第二章 终点</w:t></w:r></w:p>
    <w:p><w:r><w:t>DOCX 正文结束。</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`,
  );
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  await writeFile(path.join(fixturesDir, 'sample.docx'), bytes);
  return bytes;
}
function rtfEscape(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (cp >= 0x20 && cp < 0x7f) out += ch;
    else if (cp > 0xffff) {
      const v = cp - 0x10000;
      const hi = Math.floor(v / 0x400) + 0xd800;
      const lo = (v % 0x400) + 0xdc00;
      out += `\\u${hi - 65536}?\\u${lo - 65536}?`;
    } else out += `\\u${cp > 32767 ? cp - 65536 : cp}?`;
  }
  return out;
}
async function makeRtf() {
  const rtf = [
    '{\\rtf1\\ansi\\ansicpg1252\\deff0',
    '{\\fonttbl{\\f0 Arial;}}',
    '{\\stylesheet{\\s1 heading 1;}{\\s0 Normal;}}',
    '{\\info{\\title RTF ignored title}}',
    '{\\*\\generator QA;}',
    `\\pard\\s1\\b ${rtfEscape('RTF 第一章 开始')}\\b0\\par`,
    `\\pard Hello \\b ${rtfEscape('粗体')}\\b0  and \\i italic\\i0.\\line ${rtfEscape('第二行：中文弯引号 “引号” 😀')}\\par`,
    `\\pard{\\listtext 1. }\\ls1\\ilvl0 ${rtfEscape('RTF 列表项一')}\\par`,
    `\\pard {\\field{\\*\\fldinst HYPERLINK "https://example.com"}{\\fldrslt ${rtfEscape('链接文字')}}} and \\'93quoted\\'94\\par`,
    `\\pard{\\pict\\pngblip 89504e47}${rtfEscape('图片后的文字')}\\par`,
    `\\pard\\outlinelevel0 ${rtfEscape('RTF 第二章 结束')}\\par`,
    `\\pard ${rtfEscape('RTF 正文结束。')}`,
    '}',
  ].join('\n');
  const bytes = new TextEncoder().encode(rtf);
  await writeFile(path.join(fixturesDir, 'sample.rtf'), bytes);
  return bytes;
}
const docxBytes = await makeDocx();
const rtfBytes = await makeRtf();
const docxHash = sha256(docxBytes);
const rtfHash = sha256(rtfBytes);
const badDocxPath = path.join(fixturesDir, 'bad.docx');
await writeFile(badDocxPath, 'this is not a docx file');
const fixturePaths = {
  docx: path.join(fixturesDir, 'sample.docx'),
  rtf: path.join(fixturesDir, 'sample.rtf'),
  badDocx: badDocxPath,
};

// ---------------------------------------------------------------------------
// Server + Browser
// ---------------------------------------------------------------------------
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4296', '--strictPort'], {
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

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = attach(await desktop.newPage());
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card');
  await delay(300);
  let docxId = '';
  let rtfId = '';
  let pastedId = '';

  await step('1. 版本/入口：侧栏 v1.6.0；文件选择器接受 .docx/.rtf；粘贴文本按钮可见', async () => {
    const sidebar = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本行显示 Read I.N.G ${APP_VERSION}`, sidebar === `Read I.N.G ${APP_VERSION} · 读懂每一页`, sidebar);
    const accept = (await page.locator('[data-testid="library-file-input"]').getAttribute('accept')) || '';
    check('文件选择器 accept 含 .docx 与 .rtf', accept.includes('.docx') && accept.includes('.rtf'), accept);
    check('书库工具栏存在「粘贴文本」按钮', (await page.locator('[data-testid="library-paste-button"]').count()) === 1);
    const db = await readDB(page);
    check('DB 仍为 v5、3 本示例书，无旧数据迁移', db.version === 5 && db.books.length === 3 && db.books.every((b) => b.format === 'sample'), { version: db.version, books: db.books.length });
  });

  await step('2. 粘贴文本弹窗：空正文报错；填写标题/作者/正文后本地入库为 TXT 并可阅读', async () => {
    await page.locator('[data-testid="library-paste-button"]').click();
    await page.locator('[data-testid="paste-text-form"]').waitFor();
    await delay(250);
    await shot(page, 'paste-modal-empty');
    const modalInfo = await page.evaluate(() => {
      const modal = document.querySelector('.modal');
      const rect = modal?.getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, modalW: rect?.width || 0, modalH: rect?.height || 0 };
    });
    check('粘贴弹窗在桌面视口内完整显示且无横向溢出', modalInfo.sw <= modalInfo.cw + 1 && modalInfo.modalW > 400 && modalInfo.modalH > 300, modalInfo);
    await page.locator('[data-testid="paste-submit-button"]').click();
    await page.locator('[data-testid="paste-error"]').waitFor();
    const errText = (await page.locator('[data-testid="paste-error"]').innerText()).trim();
    check('正文为空时提交显示可读错误且弹窗不关闭', errText === '请先粘贴正文内容' && (await page.locator('[data-testid="paste-text-form"]').count()) === 1, errText);
    await page.locator('[data-testid="paste-title-input"]').fill('剪贴板摘录');
    await page.locator('[data-testid="paste-author-input"]').fill('匿名作者');
    const pasteBody = '第一章 清晨\n这是粘贴导入的第一段。\n\n第二段包含「引号」与 <b>字面标签</b>。\n\n第二章 夜晚\n月光落在窗台上。';
    await page.locator('[data-testid="paste-body-input"]').fill(pasteBody);
    await page.locator('[data-testid="paste-submit-button"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="paste-text-form"]'), null, { timeout: 8000 });
    await page.waitForSelector('article.book-card:has-text("剪贴板摘录")');
    await delay(300);
    const db = await readDB(page);
    const pasted = db.books.find((b) => b.title === '剪贴板摘录');
    check('粘贴文本入库为 TXT：作者/2 章/正文段落正确', !!pasted && pasted.format === 'txt' && pasted.author === '匿名作者' && pasted.chapterCount === 2 && pasted.chapterTitles.join('|') === '第一章 清晨|第二章 夜晚' && pasted.firstBlockText === '这是粘贴导入的第一段。', pasted && { format: pasted.format, author: pasted.author, chapters: pasted.chapterTitles, first: pasted.firstBlockText });
    const pastedFile = db.bookFiles.find((f) => f.bookId === pasted?.id);
    check('粘贴原文写入 bookFiles（SHA-256 一致、媒体类型 text/plain）', !!pastedFile && pastedFile.sha256 === pastedFile.actualSha256 && pastedFile.sha256 === sha256(Buffer.from(pasteBody, 'utf8')) && pastedFile.fileName === '剪贴板摘录.txt' && (pastedFile.mediaType || '').startsWith('text/plain'), pastedFile && { size: pastedFile.size, name: pastedFile.fileName, media: pastedFile.mediaType });
    check('粘贴文本中的 HTML 标签按字面转义存储', !!pasted && pasted.allText.includes('<b>字面标签</b>') && pasted.allHtml.includes('&lt;b&gt;字面标签&lt;/b&gt;'), pasted?.allHtml.slice(0, 160));
    pastedId = pasted?.id || '';
    await dismissToasts(page);
    await page.locator('article.book-card', { hasText: '剪贴板摘录' }).locator('.book-card-cover-link').click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(450);
    const readerText = await page.locator('[data-reader-root]').innerText();
    const hasRawB = await page.evaluate(() => Array.from(document.querySelectorAll('.reader-prose b')).some((el) => el.textContent === '字面标签'));
    check('打开粘贴书籍后可读，标题/正文显示且字面标签未变成真实 <b> 元素', readerText.includes('这是粘贴导入的第一段。') && readerText.includes('<b>字面标签</b>') && !hasRawB, { hasRawB });
  });

  await step('3. 导入 DOCX / RTF：标题/章节/格式/表格/Unicode 正确，原始字节入库且哈希一致', async () => {
    await openLibrary(page);
    await importLibraryFiles(page, [fixturePaths.docx, fixturePaths.rtf]);
    const db = await readDB(page);
    const docx = db.books.find((b) => b.format === 'docx');
    const rtf = db.books.find((b) => b.format === 'rtf');
    docxId = docx?.id || '';
    rtfId = rtf?.id || '';
    check('DOCX 书名/作者/简介/2 章切分正确', !!docx && docx.title === 'DOCX 导入样例' && docx.author === '测试作者' && docx.chapterCount === 2 && docx.chapterTitles.join('|') === 'DOCX 第一章 起点|DOCX 第二章 终点', docx && { title: docx.title, author: docx.author, chapters: docx.chapterTitles });
    check('DOCX 段落/列表/标题/表格/行内格式被解析', !!docx && docx.firstBlockText === 'Hello DOCX bold and italic second line' && docx.firstBlockHtml.includes('<strong>DOCX bold</strong>') && docx.firstBlockHtml.includes('<em>italic</em>') && docx.allText.includes('DOCX 列表项一') && docx.allText.includes('DOCX 小节标题') && docx.allText.includes('名称 · 数量') && docx.allText.includes('苹果 · 3') && docx.allText.includes('DOCX 正文结束。'), docx?.firstBlockHtml);
    check('DOCX 危险标签按字面文本存储（HTML 已转义）', !!docx && docx.allText.includes('<script>window.__docxXss=1</script> 安全文本') && !docx.allHtml.includes('<script>') && docx.allHtml.includes('&lt;script&gt;'), docx?.allHtml.slice(-220));
    check('RTF 2 章切分、粗斜体/换行/列表/Unicode 弯引号/表情/跳过字体表与图片正确', !!rtf && rtf.title === 'sample' && rtf.chapterCount === 2 && rtf.chapterTitles.join('|') === 'RTF 第一章 开始|RTF 第二章 结束' && rtf.allText.includes('Hello 粗体 and italic.') && rtf.allText.includes('第二行：中文弯引号 “引号” 😀') && rtf.allText.includes('RTF 列表项一') && rtf.allText.includes('链接文字 and “quoted”') && rtf.allText.includes('图片后的文字') && rtf.allHtml.includes('<strong>粗体</strong>') && rtf.allHtml.includes('<em>italic</em>') && !rtf.allText.includes('RTF ignored title') && !rtf.allText.includes('HYPERLINK'), rtf && { chapters: rtf.chapterTitles, text: rtf.allText.slice(0, 240) });
    const docxFile = db.bookFiles.find((f) => f.bookId === docxId);
    const rtfFile = db.bookFiles.find((f) => f.bookId === rtfId);
    check('DOCX / RTF 原始字节均写入 bookFiles（SHA-256 与夹具一致、头部正确）', !!docxFile && !!rtfFile && docxFile.sha256 === docxHash && docxFile.actualSha256 === docxHash && rtfFile.sha256 === rtfHash && rtfFile.actualSha256 === rtfHash && docxFile.headHex.startsWith('504b') && rtfFile.headText.startsWith('{\\rtf'), { docx: docxFile?.sha256?.slice(0, 12), rtf: rtfFile?.sha256?.slice(0, 12) });
    const docxBadge = (await page.locator(`article.book-card[data-book-id="${docxId}"] .book-format-badge`).innerText()).trim();
    const rtfBadge = (await page.locator(`article.book-card[data-book-id="${rtfId}"] .book-format-badge`).innerText()).trim();
    check('书卡显示 DOCX / RTF 角标', docxBadge === 'DOCX' && rtfBadge === 'RTF', { docxBadge, rtfBadge });
    await dismissToasts(page);
    await shot(page, 'library-imported');
  });

  await step('4. 阅读器打开 DOCX 与 RTF：正文/粗体/表格渲染正常，脚本不执行，无外部请求', async () => {
    await page.locator('article.book-card', { hasText: 'DOCX 导入样例' }).locator('.book-card-cover-link').click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(500);
    const docxInfo = await page.evaluate(() => ({
      title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
      text: document.querySelector('[data-reader-root]')?.innerText || '',
      strongs: Array.from(document.querySelectorAll('.reader-prose strong')).map((el) => el.textContent || ''),
      scripts: document.querySelectorAll('.reader-prose script').length,
      xss: window.__docxXss,
      hasTable: Array.from(document.querySelectorAll('.reader-prose')).some((el) => (el.textContent || '').includes('名称 · 数量')),
    }));
    check('DOCX 阅读页：章节标题正确、粗体元素渲染、表格行与字面脚本文本可见', docxInfo.title.includes('DOCX 第一章 起点') && docxInfo.strongs.includes('DOCX bold') && docxInfo.hasTable && docxInfo.text.includes('<script>window.__docxXss=1</script> 安全文本'), { title: docxInfo.title, strongs: docxInfo.strongs, hasTable: docxInfo.hasTable });
    check('DOCX 内嵌脚本未执行、未生成 <script> 元素', docxInfo.scripts === 0 && docxInfo.xss === undefined, { scripts: docxInfo.scripts, xss: docxInfo.xss });
    await shot(page, 'docx-reader');
    await openLibrary(page);
    await page.locator('article.book-card', { hasText: 'sample' }).first().locator('.book-card-cover-link').click();
    await page.locator('[data-reader-root]').waitFor();
    await page.locator('.reader-chapter-title').waitFor();
    await delay(500);
    const rtfInfo = await page.evaluate(() => ({
      title: document.querySelector('.reader-chapter-title')?.textContent?.trim() || '',
      text: document.querySelector('[data-reader-root]')?.innerText || '',
      strongs: Array.from(document.querySelectorAll('.reader-prose strong')).map((el) => el.textContent || ''),
      italics: Array.from(document.querySelectorAll('.reader-prose em')).map((el) => el.textContent || ''),
    }));
    check('RTF 阅读页：章节标题/粗体/斜体/中文与表情正确渲染', rtfInfo.title.includes('RTF 第一章 开始') && rtfInfo.strongs.includes('粗体') && rtfInfo.italics.includes('italic') && rtfInfo.text.includes('第二行：中文弯引号 “引号” 😀'), { title: rtfInfo.title, strongs: rtfInfo.strongs, italics: rtfInfo.italics });
    await shot(page, 'rtf-reader');
    await openLibrary(page);
  });

  await step('5. 损坏 DOCX：可读错误提示，书库与 bookFiles 不变', async () => {
    const before = await readDB(page);
    await importLibraryFiles(page, [fixturePaths.badDocx]);
    const toastText = (await page.locator('.toast').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');
    const after = await readDB(page);
    check('损坏 DOCX 提示「未能解析该 DOCX」', /未能解析该 DOCX/.test(toastText), toastText.slice(0, 200));
    check('损坏 DOCX 未新增书籍或原始文件', after.books.length === before.books.length && after.bookFiles.length === before.bookFiles.length, { books: after.books.length, files: after.bookFiles.length });
    await dismissToasts(page);
  });

  await step('6. 完整 ZIP 备份：manifest 含 DOCX/RTF 原始字节与哈希；删除后合并导入可还原', async () => {
    await openSettings(page);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-testid="backup-export"]').click()]);
    backupPath = path.join(work, 'read-ing-backup-v160.zip');
    await dl.saveAs(backupPath);
    const archive = await verifyBackupArchive(backupPath);
    const m = archive.manifest;
    const docxEntry = m.books.find((b) => b.format === 'docx');
    const rtfEntry = m.books.find((b) => b.format === 'rtf');
    const docxSourcePath = `files/books/${encodeURIComponent(docxEntry?.id || '')}.docx`;
    const rtfSourcePath = `files/books/${encodeURIComponent(rtfEntry?.id || '')}.rtf`;
    check(`备份 appVersion=${pkg.version}、schema=1，含 6 本书（3 示例 + 粘贴 TXT + DOCX + RTF）`, m.appVersion === pkg.version && m.schemaVersion === 1 && m.summary.books === 6 && m.summary.originalFiles === 3 && m.books.filter((b) => !b.originalAvailable).length === 3, m.summary);
    check('备份内 DOCX / RTF 原始文件路径、哈希与夹具一致', !!docxEntry?.source && !!rtfEntry?.source && docxEntry.source.path === docxSourcePath && rtfEntry.source.path === rtfSourcePath && sha256(archive.files.get(docxSourcePath)) === docxHash && sha256(archive.files.get(rtfSourcePath)) === rtfHash, { docx: docxEntry?.source?.path, rtf: rtfEntry?.source?.path });
    const backupSettings = JSON.parse(archive.files.get('data/settings.json').toString('utf8'));
    check('备份声明凭据已排除且 settings.json 无 apiKey', m.credentialsExcluded === true && !('apiKey' in (backupSettings.ai || {})), { credentialsExcluded: m.credentialsExcluded });

    // 删除 DOCX / RTF / 粘贴书，再通过「合并导入」从备份还原
    await openLibrary(page);
    for (const title of ['DOCX 导入样例', '剪贴板摘录']) {
      const card = page.locator('article.book-card', { hasText: title });
      await card.hover();
      await card.locator('.book-card-del').click({ force: true });
      await page.locator('[data-confirm-action]').click();
      await page.waitForFunction((t) => !Array.from(document.querySelectorAll('.book-card-title')).some((el) => (el.textContent || '').includes(t)), title, { timeout: 8000 });
      await delay(200);
    }
    const rtfCard = page.locator('article.book-card', { hasText: 'sample' }).first();
    await rtfCard.hover();
    await rtfCard.locator('.book-card-del').click({ force: true });
    await page.locator('[data-confirm-action]').click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 8000 });
    const afterDelete = await readDB(page);
    check('删除 3 本导入书后仅剩 3 本示例书，bookFiles 清空', afterDelete.books.length === 3 && afterDelete.bookFiles.length === 0, { books: afterDelete.books.length, files: afterDelete.bookFiles.length });

    await openSettings(page);
    await page.locator('[data-testid="backup-import-input"]').setInputFiles(backupPath);
    await page.locator('[data-testid="backup-preview"]').waitFor({ timeout: 15000 });
    await delay(250);
    await page.locator('[data-testid="backup-import-confirm"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="backup-preview"]'), null, { timeout: 20000 });
    await delay(500);
    const restored = await readDB(page);
    const rDocx = restored.books.find((b) => b.format === 'docx');
    const rRtf = restored.books.find((b) => b.format === 'rtf');
    const rTxt = restored.books.find((b) => b.title === '剪贴板摘录');
    const rBlob = await (async () => {
      const recs = await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open('readest-db');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction('bookFiles', 'readonly');
              const getAll = tx.objectStore('bookFiles').getAll();
              getAll.onsuccess = () => {
                const out = getAll.result.map((rec) => ({ bookId: rec.bookId, size: rec.size, sha256: rec.sha256, fileName: rec.fileName }));
                db.close();
                resolve(out);
              };
              getAll.onerror = () => reject(getAll.error);
            };
          }),
      );
      return recs;
    })();
    const rDocxFile = rBlob.find((f) => f.bookId === rDocx?.id);
    const rRtfFile = rBlob.find((f) => f.bookId === rRtf?.id);
    const rTxtFile = rBlob.find((f) => f.bookId === rTxt?.id);
    check('合并导入还原 DOCX/RTF/粘贴 TXT 三本书及内容', !!rDocx && !!rRtf && !!rTxt && rDocx.title === 'DOCX 导入样例' && rRtf.chapterCount === 2 && rTxt.chapterCount === 2 && rTxt.firstBlockText === '这是粘贴导入的第一段。', { docx: rDocx?.title, rtf: rRtf?.title, txt: rTxt?.title });
    check('还原后 bookFiles 中 DOCX/RTF/TXT 原始文件哈希与备份一致', !!rDocxFile && !!rRtfFile && !!rTxtFile && rDocxFile.sha256 === docxHash && rRtfFile.sha256 === rtfHash && rTxtFile.sha256 === sha256(Buffer.from('第一章 清晨\n这是粘贴导入的第一段。\n\n第二段包含「引号」与 <b>字面标签</b>。\n\n第二章 夜晚\n月光落在窗台上。', 'utf8')), { docx: rDocxFile?.sha256?.slice(0, 12), rtf: rRtfFile?.sha256?.slice(0, 12) });
    await openLibrary(page);
    await delay(250);
    await shot(page, 'library-restored');
  });

  await step('7. 移动端 390×844：书库无横向溢出，粘贴按钮仅图标，粘贴弹窗不溢出且可关闭', async () => {
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const mobile = attach(await mobileCtx.newPage());
    await mobile.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
    await mobile.locator('.lib-page').waitFor();
    await mobile.waitForSelector('article.book-card');
    await delay(350);
    const lib = await mobile.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      labelDisplay: getComputedStyle(document.querySelector('.btn-paste-label')).display,
      pasteVisible: !!document.querySelector('[data-testid="library-paste-button"]'),
      importVisible: !!document.querySelector('.btn-import'),
    }));
    check('移动端书库无横向溢出；粘贴按钮可见且文字标签隐藏', lib.sw <= lib.cw + 1 && lib.pasteVisible && lib.importVisible && lib.labelDisplay === 'none', lib);
    await mobile.locator('[data-testid="library-paste-button"]').tap();
    await mobile.locator('[data-testid="paste-text-form"]').waitFor();
    await delay(300);
    const modal = await mobile.evaluate(() => {
      const el = document.querySelector('.modal');
      const rect = el?.getBoundingClientRect();
      const body = document.querySelector('.modal-body');
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, width: rect?.width || 0, left: rect?.left || 0, right: rect?.right || 0, bodySw: body?.scrollWidth || 0, bodyCw: body?.clientWidth || 0, vw: window.innerWidth };
    });
    check('移动端粘贴弹窗完整落在视口内且表单无横向溢出', modal.sw <= modal.cw + 1 && modal.left >= 0 && modal.right <= modal.vw + 1 && modal.bodySw <= modal.bodyCw + 1, modal);
    await shot(mobile, 'mobile-paste-modal');
    await mobile.locator('.modal [aria-label="关闭弹窗"], .modal .modal-close').first().click().catch(async () => {
      await mobile.keyboard.press('Escape');
    });
    await mobile.waitForFunction(() => !document.querySelector('[data-testid="paste-text-form"]'), null, { timeout: 5000 });
    check('移动端粘贴弹窗可关闭', (await mobile.locator('[data-testid="paste-text-form"]').count()) === 0);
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
    JSON.stringify({ version: APP_VERSION, generatedAt: new Date().toISOString(), steps, totalChecks, failedChecks, runtime, screenshots: runtime.screenshots }, null, 2),
  );
  if (failedSteps.length || !runtimeClean) process.exitCode = 1;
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
