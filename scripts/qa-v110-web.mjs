import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4273';
const out = path.join(tmpdir(), 'opencode', 'qa-v110', 'features');
const shots = path.join(root, 'docs', 'screenshots');
const index = path.join(root, 'dist', 'index.html');
const indexHash = createHash('sha256').update(await readFile(index)).digest('hex');
const indexMtime = (await stat(index)).mtime.toISOString();
const started = Date.now();
const steps = [];
const unexpected = [];
const expectedWikiFailures = [];
const screenshots = [];
const wikiPath = 'https://zh.wikipedia.org/api/rest_v1/page/summary/';
const wikiCalls = [];
let wikiMode = 'success';
let activeStep;

function check(name, ok, detail) {
  activeStep.checks.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
}

async function step(name, run) {
  const result = { name, checks: [] };
  steps.push(result);
  activeStep = result;
  console.log(`\n${name}`);
  try {
    await run();
  } catch (error) {
    result.error = String(error);
    console.error(result.error);
  }
  result.ok = !result.error && result.checks.every((item) => item.ok);
}

async function shot(page, name) {
  const file = `v110-${name}.png`;
  await page.evaluate(() => document.fonts.ready);
  const animations = name === 'search-jump' ? 'allow' : 'disabled';
  await page.screenshot({ path: path.join(shots, file), animations });
  screenshots.push(file);
}

async function readerPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => unexpected.push(String(error)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = msg.location().url;
    if (url.startsWith(wikiPath) && wikiMode !== 'success') {
      expectedWikiFailures.push({ mode: wikiMode, kind: 'console', url, message: msg.text() });
    } else {
      unexpected.push(`console: ${msg.text()} (${url})`);
    }
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (url.startsWith(wikiPath) && wikiMode === 'network') {
      expectedWikiFailures.push({ mode: wikiMode, kind: 'requestfailed', url });
    } else {
      unexpected.push(`${request.failure()?.errorText} ${url}`);
    }
  });
  page.on('response', (response) => {
    const { status, url } = { status: response.status(), url: response.url() };
    if (status < 400) return;
    if (url.startsWith(wikiPath) && String(status) === wikiMode) {
      expectedWikiFailures.push({ mode: wikiMode, kind: 'response', url, status });
    } else {
      unexpected.push(`${status} ${url}`);
    }
  });
  await page.route('https://example.invalid/**', (route) => route.abort());
  await page.route(`${wikiPath}**`, async (route) => {
    wikiCalls.push({ mode: wikiMode, url: route.request().url() });
    if (wikiMode === 'network') return route.abort('failed');
    if (wikiMode === 'success') {
      await delay(450);
      return route.fulfill({ json: {
        title: 'Warning',
        extract: '警告（warning）是对潜在危险的提示。在这部小说中，灯号与钟声提醒人们注意即将到来的风暴。'.repeat(9),
      } });
    }
    return route.fulfill({ status: Number(wikiMode), json: {} });
  });
  return page;
}

function bookCard(page, title) {
  return page.locator('article.book-card').filter({ has: page.getByRole('link', { name: `阅读《${title}》`, exact: true }) });
}

async function dismissToasts(page) {
  await page.locator('.toast:not(.is-leaving) .toast-close').evaluateAll((buttons) => {
    for (const button of buttons) button.click();
  });
  await page.locator('.toast').first().waitFor({ state: 'detached' });
}

async function openBook(page, title) {
  await bookCard(page, title).getByRole('link', { name: `阅读《${title}》`, exact: true }).click();
  await page.locator('.reader-chapter-title').waitFor();
}

async function go(page, route) {
  await page.goto(`${base}/#/${route}`, { waitUntil: 'domcontentloaded' });
}

async function importFiles(page, files) {
  const button = page.locator('.btn-import');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(files);
  await page.waitForFunction(() => !document.querySelector('.btn-import:disabled, .lib-importing'));
}

async function selectChapter(page, index) {
  await page.locator('[data-toolbar-action="toc"]').click();
  await page.locator(`[data-toc-index="${index}"]`).click();
  await page.locator(`.reader-chapter[data-chapter-index="${index}"]`).waitFor();
}

async function imageWidth(page, width) {
  await page.waitForFunction((expected) => {
    const image = document.querySelector('.reader-prose--image img');
    return image?.complete && image.naturalWidth === expected;
  }, width);
  return await page.locator('.reader-prose--image img').evaluate((image) => ({ width: image.naturalWidth, height: image.naturalHeight, left: image.getBoundingClientRect().left, right: image.getBoundingClientRect().right }));
}

async function makeFixtures(page) {
  const folder = path.join(out, 'fixtures');
  await mkdir(folder, { recursive: true });
  const js = 'function readingSpeed(words) {\n  return words > 300 ? "fast" : "slow";\n}';
  const html = (title) => `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>${title}</title><meta name="author" content="网页作者"></head><body>
    <h1>第一章 纸页</h1><p>窗边有一本打开的书。</p><pre><code class="language-javascript">${js}</code></pre>
    <pre><code class="language-python"># 阅读批注\ndef count_words(text):\n    return len(text.split())</code></pre>
    <pre><code>body { color: #c35a3a; font-size: 19px; }</code></pre>
    <h2>第二章 回信</h2><p>她把回信放在纸页之间。</p>
    <script type="application/json">{"note":"非正文脚本"}</script><img src="https://example.invalid/offline-fixture.png" alt="远程插图"></body></html>`;
  const markdown = ['# 代码示例', '', '```javascript', js, '```', '', '```python', '# 阅读批注', 'def count_words(text):', '    return len(text.split())', '```'].join('\n');
  const fb2 = `<?xml version="1.0" encoding="UTF-8"?>
    <FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info>
    <book-title>FB2 渡口</book-title><author><first-name>林</first-name><last-name>青</last-name></author><lang>zh</lang>
    </title-info></description><body><section><title><p>第一章 过河</p></title><p>她看见渡船靠岸。</p></section>
    <section><title><p>第二章 到家</p></title><p>桌上还留着热茶。</p></section></body></FictionBook>`;
  const pageImages = await page.evaluate(() => [600, 640, 680].map((width, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, width, 1200);
    gradient.addColorStop(0, ['#aa4730', '#284d65', '#635637'][i]);
    gradient.addColorStop(1, '#191c20');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, 1200);
    ctx.fillStyle = '#f9edcc';
    ctx.font = 'bold 80px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`PAGE ${[1, 2, 10][i]}`, width / 2, 370);
    return canvas.toDataURL('image/png').split(',')[1];
  }));
  const zip = new JSZip();
  for (const [name, i] of [['p10', 2], ['p2', 1], ['p1', 0]]) {
    zip.file(`pages/${name}.png`, pageImages[i], { base64: true });
  }
  zip.file('note.txt', '该文件不是漫画页');
  const overflow = new JSZip();
  for (let i = 1; i <= 201; i += 1) overflow.file(`p${i}.png`, pageImages[0], { base64: true });
  const inputs = [
    ['fixture.html', html('HTML 纸页')], ['fixture.htm', html('HTM 回信')], ['fixture.fb2', fb2],
    ['图片排序.cbz', await zip.generateAsync({ type: 'nodebuffer' })],
    ['超页.cbz', await overflow.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })], ['代码围栏.md', markdown],
  ];
  return Promise.all(inputs.map(async ([name, content]) => {
    const file = path.join(folder, name);
    await writeFile(file, content);
    return file;
  }));
}

async function checkOverflow(page) {
  return await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
}

async function search(page, word) {
  await page.locator('[data-toolbar-action="search"]').click();
  const input = page.locator('[data-search-input]');
  await page.waitForFunction(() => document.activeElement?.matches('[data-search-input]'));
  await input.fill(word);
  return input;
}

async function openWord(page, word) {
  await page.locator(`ruby.word-lens[data-word="${word}"]`).first().click();
  const popover = page.locator(`[data-word-lens-popover][data-word="${word}"]`);
  await popover.waitFor();
  return popover;
}

async function viewportRect(locator) {
  return await locator.evaluate((node) => {
    const { left, top, right, bottom, width } = node.getBoundingClientRect();
    return { left, top, right, bottom, width, viewportWidth: innerWidth, viewportHeight: innerHeight };
  });
}

const inViewport = (rect) => rect.left >= 0 && rect.top >= 0 && rect.right <= rect.viewportWidth + 1 && rect.bottom <= rect.viewportHeight + 1;

await Promise.all([mkdir(out, { recursive: true }), mkdir(shots, { recursive: true })]);
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4273', '--strictPort'], { cwd: root, stdio: 'inherit' });
let browser;
let fatal;
try {
  let ready = false;
  for (let i = 0; i < 40 && preview.exitCode === null; i += 1) {
    const response = await fetch(base).catch(() => null);
    if (response?.ok && createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex') === indexHash) {
      ready = true;
      break;
    }
    await delay(250);
  }
  if (!ready || preview.exitCode !== null) throw new Error('生产预览未启动或提供的 index.html 与 dist 不一致');
  browser = await chromium.launch({ executablePath: edge, headless: true });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const page = await readerPage(desktop);
  await go(page, '');
  await page.locator('.btn-import').waitFor();
  const files = await makeFixtures(page);

  await step('导入 HTML / HTM / FB2 / CBZ 并打开、切章', async () => {
    const accept = await page.locator('input[type=file]').getAttribute('accept');
    check('文件选择器包含四个扩展名', ['.html', '.htm', '.fb2', '.cbz'].every((ext) => accept.split(',').includes(ext)), accept);
    await importFiles(page, files.slice(0, 4));
    const titles = ['HTML 纸页', 'HTM 回信', 'FB2 渡口', '图片排序'];
    const formats = ['HTML', 'HTML', 'FB2', 'CBZ'];
    for (const [i, title] of titles.entries()) {
      const label = await bookCard(page, title).locator('.book-format-badge').innerText();
      check(`《${title}》已入架且格式角标正确`, label === formats[i], label);
    }
    check('书架共 7 本，含 3 本示例书', await page.locator('article.book-card').count() === 7);
    const notices = await page.locator('.toast').allInnerTexts();
    check('四个夹具分别显示导入成功提示', titles.every((title) => notices.some((notice) => notice.includes('导入成功') && notice.includes(`《${title}》`))));
    await page.locator('.shelf-grid').scrollIntoViewIfNeeded();
    await shot(page, 'library-import');
    await importFiles(page, [files[4]]);
    const alert = page.getByRole('alert').filter({ hasText: '图片页数超过上限' });
    await alert.waitFor();
    check('201 页 CBZ 显示 200 页上限并拒绝入架', (await alert.innerText()).includes('200 页') && await bookCard(page, '超页').count() === 0);
    await dismissToasts(page);
    for (const [title, author, first, firstText, second, secondText] of [
      ['HTML 纸页', '网页作者', '第一章 纸页', '窗边有一本打开的书。', '第二章 回信', '她把回信放在纸页之间。'],
      ['HTM 回信', '网页作者', '第一章 纸页', '窗边有一本打开的书。', '第二章 回信', '她把回信放在纸页之间。'],
      ['FB2 渡口', '林 青', '第一章 过河', '她看见渡船靠岸。', '第二章 到家', '桌上还留着热茶。'],
    ]) {
      await go(page, '');
      check(`《${title}》作者元数据`, (await bookCard(page, title).locator('.book-card-author').innerText()) === author, author);
      await openBook(page, title);
      const chapterTitle = page.locator('.reader-chapter-title');
      const body = page.locator('.reader-blocks');
      check(`《${title}》封面打开首章与正文`, (await chapterTitle.innerText()) === first && (await body.innerText()).includes(firstText), first);
      await selectChapter(page, 1);
      check(`《${title}》目录切换第二章与正文`, (await chapterTitle.innerText()) === second && (await body.innerText()).includes(secondText), second);
      if (title === 'HTML 纸页') check('离线 HTML 的远程图与脚本不进入正文', await body.locator('script, img').count() === 0 && !(await body.innerText()).includes('非正文脚本'));
      if (title === 'FB2 渡口') await shot(page, 'fb2-reader');
    }
  });

  await step('真实 HTML 代码块和三套主题', async () => {
    await go(page, '');
    await openBook(page, 'HTML 纸页');
    await selectChapter(page, 0);
    await page.waitForFunction(() => document.querySelectorAll('pre code[data-highlighted="1"]').length === 3);
    const code = page.locator('.reader-prose--code pre code');
    const classes = await code.evaluateAll((blocks) => blocks.map((block) => block.className));
    check('有语言声明的代码保留 JavaScript / Python 类，无声明代码走自动识别', classes[0].includes('language-javascript') && classes[1].includes('language-python') && !classes[2].includes('language-'), classes);
    check('三个代码块均保留正文并产生语法 token', await code.evaluateAll((blocks) => blocks.length === 3 && blocks.every((block) => block.textContent.trim() && block.querySelector('[class^="hljs-"]'))));
    const colors = [];
    for (const theme of ['paper', 'sepia', 'dark']) {
      await page.locator('[data-toolbar-action="appearance"]').click();
      await page.locator(`[data-theme-option="${theme}"]`).click();
      await page.keyboard.press('Escape');
      const palette = await code.first().evaluate((block) => ({
        theme: document.querySelector('[data-reader-root]').getAttribute('data-reader-theme'),
        background: getComputedStyle(block.closest('pre')).backgroundColor,
        keyword: getComputedStyle(block.querySelector('.hljs-keyword')).color,
        string: getComputedStyle(block.querySelector('.hljs-string')).color,
      }));
      check(`${theme} 主题代码仍高亮、关键字与字符串配色不同`, palette.theme === theme && palette.keyword !== palette.string, palette);
      colors.push(palette.background);
      await shot(page, `code-${theme}`);
    }
    check('三套主题的代码背景不同', new Set(colors).size === 3, colors);
    await go(page, '');
    await importFiles(page, [files[5]]);
    await dismissToasts(page);
    await openBook(page, '代码围栏');
    const fenced = page.locator('pre code[data-highlighted="1"]');
    await fenced.nth(1).waitFor();
    check('真实 Markdown 围栏按声明语言高亮', await fenced.evaluateAll(([jsCode, pyCode, extra]) => !extra && jsCode.matches('.language-javascript') && jsCode.querySelector('.hljs-keyword') && jsCode.querySelector('.hljs-string') && pyCode.matches('.language-python') && pyCode.querySelector('.hljs-keyword') && pyCode.querySelector('.hljs-comment')));
  });

  await step('CBZ 自然顺序、浏览器音量键与目录', async () => {
    await go(page, '');
    const cover = bookCard(page, '图片排序').locator('.bc-img');
    await cover.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('article.book-card .bc-img')].some((image) => image.naturalWidth === 600));
    check('封面显示排序后的首图 p1', await cover.evaluate((image) => image.naturalWidth) === 600);
    await openBook(page, '图片排序');
    check('第 1 页实际解码且高 1200px', (await imageWidth(page, 600)).height === 1200);
    check('漫画页无段落操作、透镜或首字下沉', await page.locator('.reader-actions, .reader-dropcap, ruby.word-lens').count() === 0);
    await shot(page, 'cbz-page-1');
    const scroll = page.locator('[data-reader-scroll]');
    const max = await scroll.evaluate((el) => el.scrollHeight - el.clientHeight);
    const volume = (direction) => page.evaluate((dir) => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: dir } })), direction);
    await volume('next');
    await page.waitForFunction(() => document.querySelector('[data-reader-scroll]').scrollTop > 0);
    check('长漫画先随音量事件滚动', max > 0 && (await page.locator('.reader-chapter-title').innerText()) === '第 1 页', max);
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-reader-scroll]');
      return el.scrollHeight - el.clientHeight - el.scrollTop <= 2;
    });
    await volume('next');
    const page2 = await imageWidth(page, 640);
    check('下一次音量事件翻到第 2 页 p2（不是 p10）', (await page.locator('.reader-chapter-title').innerText()) === '第 2 页', page2.width);
    await shot(page, 'cbz-page-2');
    await volume('prev');
    check('第 2 页章顶的上一页音量事件回到 p1', (await imageWidth(page, 600)).width === 600);
    await selectChapter(page, 2);
    check('目录可进入第 3 页 p10 且无下一页按钮', (await imageWidth(page, 680)).width === 680 && await page.locator('.reader-next-chapter').count() === 0);
  });

  const lantern = 'read/sample-lantern-library';
  await step('中英文搜索、高亮与跨章定位', async () => {
    await go(page, lantern);
    const input = await search(page, 'LANTERN');
    const results = page.locator('[data-search-result]');
    await results.first().waitFor();
    const marks = await results.locator('mark').allTextContents();
    check('英文大小写不敏感，所有结果的匹配词均有 mark', marks.length === await results.count() && marks.every((text) => text.toLowerCase() === 'lantern'), marks.length);
    const position = await page.locator('[data-reader-scroll]').evaluate((el) => el.scrollTop);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' } })));
    await delay(280);
    check('搜索抽屉打开时音量事件不翻页', await page.locator('[data-reader-scroll]').evaluate((el) => el.scrollTop) === position);
    await shot(page, 'search-results');
    const cross = results.locator('xpath=self::button[@data-chapter-index!="0"]').first();
    const chapter = await cross.getAttribute('data-chapter-index');
    const block = await cross.getAttribute('data-block-id');
    await cross.click();
    const target = page.locator(`.reader-chapter[data-chapter-index="${chapter}"] [data-source-block][data-block-id="${block}"].is-jump-flash`);
    await target.waitFor();
    const rect = await viewportRect(target);
    check('选择跨章结果：面板关闭、目标段进入视口且闪亮', chapter !== '0' && await page.locator('[data-book-search]').count() === 0 && rect.top >= 0 && rect.top < rect.viewportHeight, { chapter, block, top: rect.top });
    await shot(page, 'search-jump');
    await target.waitFor({ state: 'detached' });
    check('跳转闪亮按时清除', true);
    await search(page, 'zzzz-not-found-xyz');
    await page.locator('[data-search-empty]').waitFor();
    check('无结果显示空态且结果数为 0', (await page.locator('[data-search-count]').innerText()) === '0 条结果');
    await page.locator('[data-search-clear]').click();
    check('清空后恢复初始态', await input.inputValue() === '' && await page.locator('[data-search-initial]').isVisible());
    await page.keyboard.press('Escape');
    await page.locator('[data-book-search]').waitFor({ state: 'detached' });
    await go(page, 'read/sample-slow-reading');
    await search(page, '阅读');
    await page.locator('[data-search-result] mark').first().waitFor();
    const chinese = await page.locator('[data-search-result]').evaluateAll((items) => ({
      count: items.length,
      chapters: new Set(items.map((item) => item.dataset.chapterIndex)).size,
      match: items.every((item) => item.querySelector('mark')?.textContent === '阅读'),
    }));
    check('中文搜索跨多个章节且逐条高亮', chinese.match && chinese.chapters > 1, chinese);
  });

  await step('维基摘要成功、404、500 与网络失败', async () => {
    await go(page, lantern);
    await selectChapter(page, 0);
    const wikiButton = page.locator('[data-word-lens-wiki-button]');
    const panel = await openWord(page, 'warning');
    check('查词由用户触发，打开词典时无维基请求', wikiCalls.length === 0 && (await wikiButton.innerText()).includes('查询维基百科'));
    await wikiButton.click();
    await panel.getByRole('status').waitFor();
    check('查询时展示加载状态并禁用重复点击', await wikiButton.isDisabled());
    const summary = panel.locator('[data-word-lens-wiki-summary]');
    const text = await summary.innerText();
    check('正确请求词条并截断过长摘要', wikiCalls[0].url === `${wikiPath}warning?redirect=true` && text.startsWith('警告（warning）') && text.endsWith('…') && text.length <= 280, text.length);
    const link = panel.locator('[data-word-lens-wiki-open]');
    check('成功外链正确，浮层位于视口内', await link.getAttribute('href') === 'https://zh.wikipedia.org/wiki/Warning' && await link.getAttribute('target') === '_blank' && (await link.getAttribute('rel')).includes('noopener') && inViewport(await viewportRect(panel)));
    await shot(page, 'wiki-success');
    for (const [mode, word, message] of [
      ['404', 'invitation', '未找到维基百科条目'], ['500', 'quay', '维基百科暂不可用'], ['network', 'harbor', '维基百科暂不可用'],
    ]) {
      await page.keyboard.press('Escape');
      const nextPanel = await openWord(page, word);
      wikiMode = mode;
      check(`${mode} 新词浮层不复用上次摘要`, await nextPanel.locator('[data-word-lens-wiki-summary]').count() === 0);
      const settled = page.waitForEvent(mode === 'network' ? 'requestfailed' : 'requestfinished', (request) => request.url() === `${wikiPath}${word}?redirect=true`);
      await wikiButton.click();
      await nextPanel.getByText(message, { exact: true }).waitFor();
      await settled;
      const fallback = nextPanel.locator('[data-word-lens-wiki-search]');
      check(`${mode} 有可读提示和对应搜索外链，保留本地词义`, await fallback.getAttribute('href') === `https://zh.wikipedia.org/wiki/Special:Search?search=${word}` && await nextPanel.locator('.word-lens-senses').isVisible());
      if (mode !== '500') await shot(page, `wiki-${mode}`);
    }
    wikiMode = 'success';
  });

  await step('移动触摸视口：输入、跳转、维基与漫画', async () => {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    try {
      const phone = await readerPage(mobile);
      await go(phone, lantern);
      await phone.locator('[data-toolbar-action="search"]').tap();
      await phone.locator('[data-search-input]').fill('lantern');
      const result = phone.locator('[data-search-result]').first();
      await result.waitFor();
      const panel = await viewportRect(phone.locator('[data-book-search]'));
      const overflow = await checkOverflow(phone);
      check('移动搜索底部面板全宽，结果高亮且横向不溢出', panel.width === 390 && panel.bottom >= 843 && inViewport(panel) && overflow.content === overflow.width && await result.locator('mark').isVisible(), panel);
      await shot(phone, 'mobile-search');
      await result.tap();
      await phone.locator('[data-source-block].is-jump-flash').waitFor();
      check('触摸选择搜索结果后跳转并高亮', await phone.locator('[data-book-search]').count() === 0);
      await go(phone, lantern);
      await selectChapter(phone, 0);
      await phone.locator('ruby.word-lens[data-word="warning"]').first().tap();
      await phone.locator('[data-word-lens-wiki-button]').tap();
      await phone.locator('[data-word-lens-wiki-summary]').waitFor();
      const wikiRect = await viewportRect(phone.locator('[data-word-lens-popover]'));
      check('触摸查询的长摘要浮层仍完整在视口内', inViewport(wikiRect), wikiRect);
      await shot(phone, 'mobile-wiki');
      await go(phone, '');
      await importFiles(phone, [files[3]]);
      await dismissToasts(phone);
      await bookCard(phone, '图片排序').getByRole('link', { name: '阅读《图片排序》', exact: true }).tap();
      const image = await imageWidth(phone, 600);
      const pageWidth = await checkOverflow(phone);
      check('移动端真实导入并从封面打开漫画，图片与页面无横向溢出', image.left >= 0 && image.right <= 390 && pageWidth.content === pageWidth.width, image);
      await shot(phone, 'mobile-cbz');
      for (const width of [360, 320]) {
        await phone.setViewportSize({ width, height: 844 });
        const toolbar = await phone.locator('[data-reader-toolbar]').evaluate((el) => ({
          titleWidth: Math.round(el.querySelector('.reader-toolbar-titles').getBoundingClientRect().width),
          buttonsFit: [...el.querySelectorAll('button')].every((button) => button.getBoundingClientRect().right <= innerWidth),
          progressVisible: el.querySelector('[role="progressbar"]').getBoundingClientRect().height > 0,
        }));
        check(`${width}px 顶栏保留章节标题和总进度条，按钮均在视口内`, toolbar.titleWidth > 30 && toolbar.buttonsFit && toolbar.progressVisible, toolbar);
      }
    } finally {
      await mobile.close();
    }
  });

  await desktop.close();
  await step('浏览器异常汇总', async () => {
    check('未预期 console error / pageerror / requestfailed / HTTP 错误为 0', unexpected.length === 0, unexpected);
    check('确实触发了模拟 404、500 和网络失败', expectedWikiFailures.some((event) => event.status === 404) && expectedWikiFailures.some((event) => event.status === 500) && expectedWikiFailures.some((event) => event.mode === 'network' && event.kind === 'requestfailed'), expectedWikiFailures);
  });
} catch (error) {
  fatal = String(error);
  console.error(fatal);
} finally {
  await browser?.close();
  if (preview.exitCode === null) {
    const stopped = once(preview, 'exit');
    preview.kill();
    await stopped;
  }
}

const checks = steps.flatMap((item) => item.checks);
const summary = { steps: steps.length, passedSteps: steps.filter((item) => item.ok).length, checks: checks.length, passedChecks: checks.filter((item) => item.ok).length };
const report = { ranAt: new Date().toISOString(), durationMs: Date.now() - started, indexHash, indexMtime, summary, steps, unexpected, expectedWikiFailures, wikiCalls, screenshots, fatal };
await writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
console.log(`\n${summary.passedSteps}/${summary.steps} 步，${summary.passedChecks}/${summary.checks} 断言 · ${path.join(out, 'results.json')}`);
process.exitCode = fatal || summary.passedSteps !== summary.steps ? 1 : 0;
