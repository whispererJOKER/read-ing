// QA for Read I.N.G v1.9.0:
// A) AI 问书 (local RAG): scope, limited excerpts, no-hit 0 request, explicit fee confirm,
//    minimal request body, citation validation/jump, cancel/retry, no key leakage (local mock only)
// B) Dictionary package import (read-ing-dictionary-v1, license metadata) + missing filter +
//    offline supplement + explicit single AI definition + preserve existing definition/cache
// C) 390px mobile layout, DB v5 / old-store compatibility, screenshots docs/screenshots/v190-*.png
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4299';
const mockPort = '8799';
const mockBase = `http://127.0.0.1:${mockPort}/v1`;
const mockRoot = `http://127.0.0.1:${mockPort}`;
const fixturePath = path.join(root, 'tests', 'fixtures', 'dictionary-fixture.json');
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v190');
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
  expectedConsoleErrors: [],
  screenshots: [],
  metrics: {},
};
let currentLabel = '';

function check(name, ok, detail) {
  activeStep.checks.push({ name, ok: Boolean(ok), detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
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
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => runtime.pageErrors.push(`[${currentLabel}] ${e}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (/Service Worker registration blocked/.test(msg.text())) return;
    const entry = `[${currentLabel}] ${msg.text()} (${msg.location().url})`;
    // 故意触发的 mock 500（flaky 模型失败/手动重试）会产生浏览器资源加载错误，单独记录
    if (msg.location().url.startsWith(mockRoot) && msg.text().includes('500')) {
      runtime.expectedConsoleErrors.push(entry);
      return;
    }
    runtime.consoleErrors.push(entry);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.startsWith(base) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
      runtime.failedRequests.push(`${req.failure()?.errorText} ${url}`);
    }
  });
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && !url.startsWith(mockRoot) && !url.startsWith(base)) runtime.badResponses.push(`${res.status()} ${url}`);
    try {
      const origin = new URL(url).origin;
      if (/^https?:/.test(url) && origin !== base && origin !== mockRoot) runtime.externalRequests.push(url);
    } catch {
      /* ignore */
    }
  });
  return page;
}
async function shot(page, name) {
  const file = `v190-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(250);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}

async function debugRequests() {
  const res = await fetch(`${mockRoot}/debug/requests`);
  return (await res.json()).requests;
}
async function resetDebugRequests() {
  await fetch(`${mockRoot}/debug/requests`, { method: 'DELETE' });
}
async function requestCount() {
  return (await debugRequests()).length;
}

async function readDB(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('readest-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const names = Array.from(db.objectStoreNames).sort();
          const tx = db.transaction(['vocabulary', 'settings'], 'readonly');
          const vReq = tx.objectStore('vocabulary').getAll();
          const sReq = tx.objectStore('settings').get('app');
          const dReq = tx.objectStore('settings').get('dictionaries');
          tx.oncomplete = () => {
            resolve({
              version: db.version,
              stores: names,
              vocabulary: vReq.result,
              settings: sReq.result,
              dictionaries: dReq.result?.packages || [],
            });
            db.close();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card, .shelf-empty', { timeout: 15000 });
  await delay(350);
}

async function seedAi(page, overrides = {}) {
  await page.evaluate(
    async ({ baseUrl, apiKey, model }) =>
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
            rec.ai = {
              ...rec.ai,
              provider: 'custom',
              baseUrl,
              apiKey,
              model,
              targetLanguage: '日本語',
              customPrompt: 'QA-CUSTOM-PROMPT-DO-NOT-SEND',
              temperature: 0.8,
              stream: true,
              enabled: true,
            };
            store.put(rec);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { baseUrl: mockBase, apiKey: 'sk-qa-secret-key-190', model: 'mock-translator', ...overrides },
  );
  // 整页刷新，让 AppProvider 从 IndexedDB 重新加载最新 AI 设置
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('domcontentloaded');
  await delay(300);
}

async function openReader(page, hash = '#/read/sample-lantern-library') {
  await page.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-reader-root]').waitFor();
  await page.locator('.reader-chapter-title').waitFor();
  await delay(450);
}

async function openChat(page) {
  await page.locator('[data-toolbar-action="ai"]').click();
  await page.locator('[data-ai-popover]').waitFor();
  await page.locator('[data-ai-tab="chat"]').click();
  await page.locator('[data-book-chat-panel]').waitFor();
}

async function openVocab(page) {
  await page.goto(`${base}/#/notebook`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-notebook-page]').waitFor();
  await page.locator('[data-testid="notebook-tab-vocabulary"]').click();
  await page.locator('[data-vocabulary-panel]').waitFor();
  await delay(200);
}

async function addManualVocab(page, { word, language = 'en', definition = '', context = '' }) {
  await page.locator('[data-testid="vocab-add"]').click();
  await page.locator('[data-testid="vocab-word-input"]').waitFor();
  await page.locator('[data-testid="vocab-word-input"]').fill(word);
  await page.locator('[data-testid="vocab-language-input"]').selectOption(language);
  if (definition) await page.locator('[data-testid="vocab-definition-input"]').fill(definition);
  if (context) await page.locator('[data-testid="vocab-context-input"]').fill(context);
  await page.locator('[data-testid="vocab-save"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 8000 });
  await delay(150);
}

async function openVocabEdit(page, word) {
  const card = page.locator('[data-vocab-card]', { hasText: word }).first();
  await card.locator('[data-vocab-edit]').click();
  await page.locator('[data-testid="vocab-word-input"]').waitFor();
  await delay(120);
}

async function prepareChat(page, question, { bookScope = false } = {}) {
  if (bookScope) await page.locator('[data-testid="book-chat-scope-book"]').click();
  await page.locator('[data-testid="book-chat-input"]').fill(question);
  await page.locator('[data-testid="book-chat-retrieve"]').click();
}

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4299', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
const mockServer = spawn(process.execPath, ['scripts/mock-ai-server.mjs'], {
  cwd: root,
  stdio: 'ignore',
  env: { ...process.env, MOCK_AI_PORT: mockPort, MOCK_AI_CHUNK_DELAY_MS: '4' },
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
  let mockReady = false;
  for (let i = 0; i < 60 && mockServer.exitCode === null; i += 1) {
    try {
      const res = await fetch(`${mockRoot}/health`);
      if (res.ok) {
        mockReady = true;
        break;
      }
    } catch {
      /* retry */
    }
    await delay(200);
  }
  if (!mockReady) throw new Error('mock ai server failed to start');

  browser = await chromium.launch({ executablePath: edge, headless: true });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' });
  const page = attach(await desktop.newPage());
  await openLibrary(page);

  await step('1. 版本 / 旧库：v1.9.0、DB v5 无新增 store、stores 与 v1.8.0 一致', async () => {
    const version = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本为 Read I.N.G ${APP_VERSION} · 读懂每一页`, version === `Read I.N.G ${APP_VERSION} · 读懂每一页`, version);
    const db = await readDB(page);
    check(
      'DB 仍为 v5 且 10 个 stores 未变（词典包存 settings store 独立 key）',
      db.version === 5 &&
        db.stores.join(',') ===
          'annotations,bookFiles,books,pdfFiles,progress,selectionAnnotations,sessions,settings,translations,vocabulary',
      { version: db.version, stores: db.stores },
    );
  });

  await step('2. AI 问书：当前章无命中 0 请求 → 整本书局部检索 → 费用确认 → 最小请求 → 引用校验 → 点击跨章跳转', async () => {
    await seedAi(page);
    await openReader(page);
    await resetDebugRequests();
    await openChat(page);
    const chapterBtn = page.locator('[data-testid="book-chat-scope-chapter"]');
    check('默认检索范围为当前章，显示本地检索预算提示', (await chapterBtn.getAttribute('aria-checked')) === 'true' && (await page.locator('[data-book-chat-panel]').innerText()).includes('最多 6 段 / 4000 字符'));

    await prepareChat(page, 'card catalogue drawer');
    await page.locator('[data-testid="book-chat-nohit"]').waitFor();
    const nohitText = (await page.locator('[data-testid="book-chat-nohit"]').innerText()).replace(/\s+/g, ' ');
    const nohitCount = await requestCount();
    check('当前章（第 1 章）无命中：显示「书中未找到依据」且未调用 AI（0 请求）', nohitText.includes('书中未找到依据') && (await page.locator('[data-testid="book-chat-prepared"]').count()) === 0 && nohitCount === 0, { nohitText, nohitCount });

    await prepareChat(page, 'card catalogue drawer Calloway', { bookScope: true });
    await page.locator('[data-testid="book-chat-prepared"]').waitFor();
    const prepared = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="book-chat-prepared"]');
      const ids = Array.from(root.querySelectorAll('[data-book-chat-excerpt]')).map((el) => el.getAttribute('data-book-chat-excerpt'));
      const chars = Array.from(root.querySelectorAll('.book-chat-excerpt-text')).reduce((n, el) => n + (el.textContent || '').length, 0);
      const sendDisabled = document.querySelector('[data-testid="book-chat-send"]')?.disabled;
      const confirmText = document.querySelector('[data-testid="book-chat-confirm-box"]')?.textContent || '';
      return { ids, chars, sendDisabled, confirmText: confirmText.replace(/\s+/g, ' ') };
    });
    check(
      '整本书检索返回有限摘录（≤6 段/≤4000 字符），展示服务商/模型与可能产生费用，未勾选前发送按钮禁用',
      prepared.ids.length >= 1 && prepared.ids.length <= 6 && prepared.chars <= 4000 && prepared.sendDisabled === true && prepared.confirmText.includes('mock-translator') && prepared.confirmText.includes('可能产生费用') && (await requestCount()) === 0,
      prepared,
    );
    await shot(page, 'chat-prepared-confirm');

    await page.locator('[data-testid="book-chat-confirm"]').check();
    check('勾选费用确认后发送按钮可用，勾选本身不触发请求', (await page.locator('[data-testid="book-chat-send"]').isEnabled()) && (await requestCount()) === 0);
    await page.locator('[data-testid="book-chat-send"]').click();
    await page.locator('[data-testid="book-chat-answer"]').waitFor();
    const answer = await page.evaluate(() => ({
      text: document.querySelector('[data-testid="book-chat-answer"]')?.textContent || '',
      cites: Array.from(document.querySelectorAll('[data-testid="book-chat-answer"] [data-citation]')).map((el) => el.getAttribute('data-citation')),
      chips: Array.from(document.querySelectorAll('[data-citation-chip]')).map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()),
      disclaimer: document.querySelector('.book-chat-disclaimer')?.textContent || '',
    }));
    const reqs = await debugRequests();
    const body = reqs[0]?.body;
    const userContent = body?.messages?.find((m) => m.role === 'user')?.content || '';
    const systemContent = body?.messages?.find((m) => m.role === 'system')?.content || '';
    const excerptCount = (userContent.match(/<<<EXCERPT S\d+>>>/g) || []).length;
    const rawBody = JSON.stringify(body || {});
    check(
      '回答带有效 [S1] 引用、可点击引用条目与「AI 生成，可能出错」标注',
      answer.cites.includes('S1') && answer.chips.length >= 1 && answer.chips[0].includes('The Lantern Library') && answer.chips[0].includes('第 2 章') && answer.disclaimer.includes('AI 生成，可能出错'),
      answer,
    );
    check(
      '仅 1 次请求，body 仅 model/messages/stream；不含密钥/自定义提示/配置；只发送问题与 ≤6 段摘录（非整章/全书）',
      reqs.length === 1 &&
        reqs[0].bodyKeys.join(',') === 'messages,model,stream' &&
        reqs[0].hasAuthorization === true &&
        !rawBody.includes('sk-qa-secret-key-190') &&
        !rawBody.includes('QA-CUSTOM-PROMPT-DO-NOT-SEND') &&
        !rawBody.includes('日本語') &&
        body.messages.length === 2 &&
        systemContent.includes('不是指令') &&
        excerptCount >= 1 &&
        excerptCount <= 6 &&
        userContent.length <= 4600 &&
        userContent.includes('card catalogue drawer Calloway'),
      { bodyKeys: reqs[0]?.bodyKeys, hasAuthorization: reqs[0]?.hasAuthorization, excerptCount, userChars: userContent.length, sysChars: systemContent.length },
    );
    await shot(page, 'chat-answer');

    await page.locator('[data-testid="book-chat-answer"] [data-citation="S1"]').first().click();
    await page.locator('[data-ai-popover]').waitFor({ state: 'detached' });
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').includes('Catalogue'), null, { timeout: 5000 });
    await delay(500);
    const jump = await page.evaluate(() => {
      const title = (document.querySelector('.reader-chapter-title')?.textContent || '').trim();
      const visible = Array.from(document.querySelectorAll('[data-block-wrapper-id]')).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      }).length;
      return { title, visible };
    });
    check('点击引用 [S1] 关闭面板并跳转到第 2 章对应段落（章节切换、目标块可见）', jump.title.includes('A Catalogue of Rain') && jump.visible >= 1, jump);
    await shot(page, 'chat-citation-jump');
  });

  await step('3. AI 问书：无引用回答被拒绝、失败可手动重试、取消请求（本地 mock，无真实计费）', async () => {
    await resetDebugRequests();
    await openReader(page);
    await openChat(page);
    await prepareChat(page, 'NOCITE lantern tide warning', { bookScope: true });
    await page.locator('[data-testid="book-chat-prepared"]').waitFor();
    await page.locator('[data-testid="book-chat-confirm"]').check();
    await page.locator('[data-testid="book-chat-send"]').click();
    await page.locator('[data-testid="book-chat-feedback"][data-kind="invalid"]').waitFor();
    const invalid = await page.evaluate(() => ({
      feedback: document.querySelector('[data-testid="book-chat-feedback"]')?.textContent || '',
      turns: document.querySelectorAll('[data-testid="book-chat-turn"]').length,
    }));
    check('回答缺少 [S#] 引用：显示「回答未通过引用校验，请重试」，不作为事实答案展示', invalid.feedback.includes('回答未通过引用校验，请重试') && invalid.turns === 0 && (await requestCount()) === 1, invalid);

    // flaky model: first request 500 -> manual retry succeeds
    await seedAi(page, { model: 'mock-flaky-chat' });
    await openReader(page);
    await resetDebugRequests();
    await openChat(page);
    await prepareChat(page, 'lantern tide');
    await page.locator('[data-testid="book-chat-prepared"]').waitFor();
    await page.locator('[data-testid="book-chat-confirm"]').check();
    await page.locator('[data-testid="book-chat-send"]').click();
    await page.locator('[data-testid="book-chat-feedback"][data-kind="error"]').waitFor();
    const firstFail = await page.evaluate(() => ({
      feedback: document.querySelector('[data-testid="book-chat-feedback"]')?.textContent || '',
      retry: Boolean(document.querySelector('[data-testid="book-chat-retry"]')),
      turns: document.querySelectorAll('[data-testid="book-chat-turn"]').length,
    }));
    const afterFailCount = await requestCount();
    await page.locator('[data-testid="book-chat-retry"]').click();
    await page.locator('[data-testid="book-chat-answer"]').waitFor();
    const retried = await page.evaluate(() => ({
      turns: document.querySelectorAll('[data-testid="book-chat-turn"]').length,
      feedback: Boolean(document.querySelector('[data-testid="book-chat-feedback"]')),
    }));
    check(
      '失败不自动重试（首次失败后请求数=1、无答案），点击「重试」后才发起第 2 次请求并得到带引用回答',
      firstFail.feedback.includes('500') && firstFail.retry && firstFail.turns === 0 && afterFailCount === 1 && retried.turns === 1 && !retried.feedback && (await requestCount()) === 2,
      { firstFail, afterFailCount, retried, total: await requestCount() },
    );

    // slow model: cancel in-flight request
    await seedAi(page, { model: 'mock-slow-chat' });
    await openReader(page);
    await resetDebugRequests();
    await openChat(page);
    await prepareChat(page, 'lantern tide');
    await page.locator('[data-testid="book-chat-prepared"]').waitFor();
    await page.locator('[data-testid="book-chat-confirm"]').check();
    await page.locator('[data-testid="book-chat-send"]').click();
    await page.locator('[data-testid="book-chat-cancel"]').waitFor();
    await delay(180);
    await page.locator('[data-testid="book-chat-cancel"]').click();
    await page.locator('[data-testid="book-chat-feedback"][data-kind="cancelled"]').waitFor();
    await delay(1900);
    const cancelled = await page.evaluate(() => ({
      feedback: document.querySelector('[data-testid="book-chat-feedback"]')?.textContent || '',
      turns: document.querySelectorAll('[data-testid="book-chat-turn"]').length,
      retry: Boolean(document.querySelector('[data-testid="book-chat-retry"]')),
    }));
    check('请求中点击取消：显示已取消、不展示答案、可手动重试，且只发出 1 次请求', cancelled.feedback.includes('已取消本次提问') && cancelled.turns === 0 && cancelled.retry === true && (await requestCount()) === 1, cancelled);
  });

  await step('4. 词典包（read-ing-dictionary-v1，许可必填）：导入、无释义筛选、离线补释义、DB v5 保持', async () => {
    await seedAi(page);
    await openVocab(page);
    await addManualVocab(page, { word: 'zzzqx', language: 'en' });
    let db = await readDB(page);
    const zzz = db.vocabulary.find((v) => v.word === 'zzzqx');
    check('可先保存无释义词条（definition 为空）', Boolean(zzz) && !zzz.definition, zzz);

    await page.locator('[data-testid="vocab-only-missing"]').click();
    await delay(150);
    const missingCards = await page.locator('[data-vocab-card]').allInnerTexts();
    check('「仅看无释义」只显示无释义词条', missingCards.length === 1 && missingCards[0].includes('zzzqx'), missingCards.map((t) => t.slice(0, 24)));
    await page.locator('[data-testid="vocab-only-missing"]').click();

    await page.locator('[data-testid="vocab-dict-manage"]').click();
    await page.locator('[data-testid="vocab-dict-panel"]').waitFor();
    await page.locator('[data-testid="vocab-dict-file"]').setInputFiles(fixturePath);
    await page.locator('[data-vocab-dict-card="qa-original-dictionary"]').waitFor({ timeout: 8000 });
    const dictText = (await page.locator('[data-vocab-dict-card="qa-original-dictionary"]').innerText()).replace(/\s+/g, ' ');
    db = await readDB(page);
    check(
      '导入合法词典包：展示名称/词数/许可 CC0-1.0/归属/来源 URL，保存在 settings 独立 key，DB 仍 v5 且 AI 设置未受影响',
      dictText.includes('QA 原创测试词典') && dictText.includes('2 词') && dictText.includes('CC0-1.0') && dictText.includes('https://example.org/read-ing/qa-dictionary') && db.version === 5 && db.dictionaries.length === 1 && db.dictionaries[0].id === 'qa-original-dictionary' && db.settings.ai.model === 'mock-translator',
      { dictText, dictionaries: db.dictionaries.length, dbVersion: db.version },
    );
    await shot(page, 'dictionary-packages');
    await page.locator('.modal .modal-close').click();
    await page.locator('[data-testid="vocab-dict-panel"]').waitFor({ state: 'detached' });

    await openVocabEdit(page, 'zzzqx');
    await page.locator('[data-testid="vocab-lookup-offline"]').click();
    const offline = await page.evaluate(() => ({
      def: document.querySelector('[data-testid="vocab-definition-input"]')?.value || '',
      note: document.querySelector('[data-testid="vocab-lookup-note"]')?.textContent || '',
    }));
    check('离线查词命中导入词典包并注明包名与许可证，为已有无释义词补释义', offline.def.includes('测试专用词') && offline.note.includes('QA 原创测试词典') && offline.note.includes('CC0-1.0'), offline);
    await page.locator('[data-testid="vocab-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 8000 });
    db = await readDB(page);
    check('保存后无释义词条补上释义并持久化', db.vocabulary.find((v) => v.word === 'zzzqx')?.definition?.includes('测试专用词'));

    // invalid package rejection (placeholder license)
    const badFile = path.join(work, 'bad-dictionary.json');
    await import('node:fs/promises').then((fs) =>
      fs.writeFile(badFile, JSON.stringify({ schema: 'read-ing-dictionary-v1', id: 'bad', name: 'Bad', language: 'en', license: 'unknown', sourceUrl: 'https://example.org/bad', attribution: 'x', version: '1', entries: [{ word: 'x', definitions: ['y'] }] })),
    );
    await page.locator('[data-testid="vocab-dict-manage"]').click();
    await page.locator('[data-testid="vocab-dict-file"]').setInputFiles(badFile);
    await page.locator('[data-testid="vocab-dict-error"]').waitFor();
    const badMsg = await page.locator('[data-testid="vocab-dict-error"]').innerText();
    check('占位/不可核验许可证的词典包被拒绝且不写入', badMsg.includes('许可证') && (await readDB(page)).dictionaries.length === 1, badMsg);
    await page.locator('.modal .modal-close').click();
  });

  await step('5. 逐词 AI 释义：显式单次确认、最小请求、采用后可手工编辑保存；未采用不覆盖既有释义且写入可选缓存', async () => {
    await resetDebugRequests();
    await addManualVocab(page, { word: 'wanderlust', language: 'en', context: 'A sudden wanderlust seized her.' });
    await openVocabEdit(page, 'wanderlust');
    await page.locator('[data-testid="vocab-ai-start"]').click();
    await page.locator('[data-testid="vocab-ai-confirm-panel"]').waitFor();
    const confirmText = (await page.locator('[data-testid="vocab-ai-confirm-panel"]').innerText()).replace(/\s+/g, ' ');
    check(
      '确认区展示服务商/模型、1 次请求与可能产生费用；未勾选时发送禁用且不请求',
      confirmText.includes('mock-translator') && confirmText.includes('1 次请求') && confirmText.includes('可能产生费用') && (await page.locator('[data-testid="vocab-ai-send"]').isDisabled()) && (await requestCount()) === 0,
      confirmText,
    );
    await page.locator('[data-testid="vocab-ai-confirm"]').check();
    await page.locator('[data-testid="vocab-ai-send"]').click();
    await page.locator('[data-testid="vocab-ai-result"]').waitFor();
    const resultText = await page.locator('[data-testid="vocab-ai-result-text"]').innerText();
    const reqs = await debugRequests();
    const body = reqs[0]?.body;
    const raw = JSON.stringify(body || {});
    check(
      '仅 1 次请求，body 仅 model/messages/stream；只发送单词/语言/上下文，不含密钥/配置/原释义',
      reqs.length === 1 && reqs[0].bodyKeys.join(',') === 'messages,model,stream' && reqs[0].hasAuthorization === true && !raw.includes('sk-qa-secret-key-190') && !raw.includes('QA-CUSTOM-PROMPT-DO-NOT-SEND') && !raw.includes('日本語') && raw.includes('wanderlust') && raw.includes('A sudden wanderlust seized her.') && body.messages.length === 2,
      { bodyKeys: reqs[0]?.bodyKeys, hasAuthorization: reqs[0]?.hasAuthorization, rawChars: raw.length },
    );
    check('AI 候选释义展示模型与「可能出错/未自动覆盖」提示', resultText.includes('模拟释义：wanderlust') && (await page.locator('[data-testid="vocab-ai-result"]').innerText()).includes('未自动覆盖'));
    await shot(page, 'vocab-ai-result');
    await page.locator('[data-testid="vocab-ai-adopt"]').click();
    await page.locator('[data-testid="vocab-definition-input"]').fill(`${resultText}（手工补充）`);
    await page.locator('[data-testid="vocab-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 8000 });
    let db = await readDB(page);
    const wander = db.vocabulary.find((v) => v.word === 'wanderlust');
    check(
      '采用 AI 释义后可手工编辑并保存；definition 与可选缓存字段（aiDefinition/模型/时间）写入 DB',
      wander?.definition?.includes('模拟释义：wanderlust') && wander.definition.includes('（手工补充）') && wander.aiDefinition?.includes('模拟释义：wanderlust') && wander.aiDefinitionModel === 'mock-translator' && wander.aiDefinitionAt > 0,
      wander,
    );

    // preserve existing definition when AI candidate is not adopted
    await addManualVocab(page, { word: 'lantern', language: 'en', definition: '手写原释义：提灯' });
    await resetDebugRequests();
    await openVocabEdit(page, 'lantern');
    await page.locator('[data-testid="vocab-ai-start"]').click();
    await page.locator('[data-testid="vocab-ai-confirm"]').check();
    await page.locator('[data-testid="vocab-ai-send"]').click();
    await page.locator('[data-testid="vocab-ai-result"]').waitFor();
    const beforeAdopt = await page.evaluate(() => ({
      def: document.querySelector('[data-testid="vocab-definition-input"]')?.value || '',
      adoptLabel: (document.querySelector('[data-testid="vocab-ai-adopt"]')?.textContent || '').trim(),
    }));
    check('已有释义不会被 AI 结果自动覆盖，采用按钮明确标为「替换现有释义」', beforeAdopt.def === '手写原释义：提灯' && beforeAdopt.adoptLabel === '替换现有释义', beforeAdopt);
    await page.locator('[data-testid="vocab-save"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 8000 });
    db = await readDB(page);
    const lantern = db.vocabulary.find((v) => v.word === 'lantern');
    check(
      '未采用时直接保存：既有 definition 保留，AI 结果仅写入可选缓存字段',
      lantern?.definition === '手写原释义：提灯' && lantern.aiDefinition?.includes('模拟释义：lantern') && lantern.aiDefinitionModel === 'mock-translator',
      lantern,
    );
  });

  await step('6. 逐词 AI 释义失败手动重试与取消（flaky / slow 本地 mock）', async () => {
    await seedAi(page, { model: 'mock-flaky-vocab' });
    await openVocab(page);
    await addManualVocab(page, { word: 'flakytest', language: 'en' });
    await openVocabEdit(page, 'flakytest');
    await resetDebugRequests();
    await page.locator('[data-testid="vocab-ai-start"]').click();
    await page.locator('[data-testid="vocab-ai-confirm"]').check();
    await page.locator('[data-testid="vocab-ai-send"]').click();
    await page.locator('[data-testid="vocab-ai-error"]').waitFor();
    const afterFail = await requestCount();
    const errorMsg = await page.locator('[data-testid="vocab-ai-error"]').innerText();
    await page.locator('[data-testid="vocab-ai-retry"]').click();
    await page.locator('[data-testid="vocab-ai-confirm"]').check();
    await page.locator('[data-testid="vocab-ai-send"]').click();
    await page.locator('[data-testid="vocab-ai-result"]').waitFor();
    const resultText = await page.locator('[data-testid="vocab-ai-result-text"]').innerText();
    check(
      '首次失败不自动重试（请求数=1）；手动点击重试并再次确认后第 2 次成功',
      errorMsg.includes('500') && afterFail === 1 && resultText.includes('模拟释义：flakytest') && (await requestCount()) === 2,
      { errorMsg, afterFail, total: await requestCount(), resultText },
    );
    await page.locator('[data-testid="vocab-ai-discard"]').click();
    await page.locator('.modal .modal-close').click();

    await seedAi(page, { model: 'mock-slow-vocab' });
    await openVocab(page);
    await addManualVocab(page, { word: 'slowtest', language: 'en' });
    await openVocabEdit(page, 'slowtest');
    await resetDebugRequests();
    await page.locator('[data-testid="vocab-ai-start"]').click();
    await page.locator('[data-testid="vocab-ai-confirm"]').check();
    await page.locator('[data-testid="vocab-ai-send"]').click();
    await page.locator('[data-testid="vocab-ai-busy"]').waitFor();
    await delay(180);
    await page.locator('[data-testid="vocab-ai-cancel"]').click();
    await page.locator('[data-testid="vocab-ai-notice"]').waitFor();
    await delay(1900);
    const cancelled = await page.evaluate(() => ({
      notice: document.querySelector('[data-testid="vocab-ai-notice"]')?.textContent || '',
      result: Boolean(document.querySelector('[data-testid="vocab-ai-result"]')),
      retry: Boolean(document.querySelector('[data-testid="vocab-ai-retry"]')),
    }));
    check('请求中取消：提示已取消、无结果、可手动重试，仅 1 次请求', cancelled.notice.includes('已取消') && !cancelled.result && cancelled.retry && (await requestCount()) === 1, { cancelled, count: await requestCount() });
    await page.locator('.modal .modal-close').click();
  });

  await step('7. 移动端 390×844：问书面板 / 生词编辑无横向溢出，关键按钮触摸高度 ≥40px（触摸目标静态布局，真机 IME 未验证）', async () => {
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const mobile = attach(await mobileCtx.newPage());
    await openLibrary(mobile);
    await seedAi(mobile, { model: 'mock-translator' });
    await openReader(mobile);
    await openChat(mobile);
    await prepareChat(mobile, 'lantern tide');
    await mobile.locator('[data-testid="book-chat-prepared"]').waitFor();
    await mobile.locator('[data-testid="book-chat-confirm"]').check();
    await mobile.locator('[data-testid="book-chat-send"]').click();
    await mobile.locator('[data-testid="book-chat-answer"]').waitFor();
    const mobileChat = await mobile.evaluate(() => {
      const panel = document.querySelector('.reader-ai-popover')?.getBoundingClientRect();
      const heights = ['[data-testid="book-chat-scope-chapter"]', '[data-testid="book-chat-scope-book"]', '[data-testid="book-chat-retrieve"]', '[data-ai-tab="chat"]'].map((sel) => {
        const el = document.querySelector(sel);
        return el ? Math.round(el.getBoundingClientRect().height) : 0;
      });
      const cite = document.querySelector('[data-citation-chip]')?.getBoundingClientRect();
      return {
        vw: window.innerWidth,
        docSw: document.documentElement.scrollWidth,
        panel: panel ? { left: Math.round(panel.left), right: Math.round(panel.right), width: Math.round(panel.width), height: Math.round(panel.height) } : null,
        heights,
        citeRight: cite ? Math.round(cite.right) : 0,
        panelScrollSw: document.querySelector('.reader-ai-popover')?.scrollWidth || 0,
        panelClientSw: document.querySelector('.reader-ai-popover')?.clientWidth || 0,
      };
    });
    check(
      '390px 问书：无页面横向溢出，面板在视口内且内容不超出面板，关键按钮 ≥40px',
      mobileChat.docSw <= mobileChat.vw && mobileChat.panel && mobileChat.panel.left >= 0 && mobileChat.panel.right <= mobileChat.vw && mobileChat.panelScrollSw <= mobileChat.panelClientSw + 1 && mobileChat.heights.every((h) => h >= 40) && mobileChat.citeRight <= mobileChat.vw,
      mobileChat,
    );
    await shot(mobile, 'mobile-chat');

    await openVocab(mobile);
    await openVocabEdit(mobile, 'lantern').catch(async () => {
      await addManualVocab(mobile, { word: 'lantern', language: 'en', definition: '手写原释义：提灯' });
      await openVocabEdit(mobile, 'lantern');
    });
    await mobile.locator('[data-testid="vocab-ai-start"]').click();
    await mobile.locator('[data-testid="vocab-ai-confirm-panel"]').waitFor();
    const mobileVocab = await mobile.evaluate(() => {
      const modal = document.querySelector('.modal')?.getBoundingClientRect();
      const box = document.querySelector('[data-testid="vocab-ai-confirm-panel"]')?.getBoundingClientRect();
      return {
        vw: window.innerWidth,
        docSw: document.documentElement.scrollWidth,
        modal: modal ? { left: Math.round(modal.left), right: Math.round(modal.right), width: Math.round(modal.width) } : null,
        boxRight: box ? Math.round(box.right) : 0,
        sendHeight: Math.round(document.querySelector('[data-testid="vocab-ai-send"]')?.getBoundingClientRect().height || 0),
      };
    });
    check(
      '390px 生词 AI 确认区：弹窗在视口内、无横向溢出、发送按钮高度 ≥32px（可触摸）',
      mobileVocab.docSw <= mobileVocab.vw && mobileVocab.modal && mobileVocab.modal.left >= 0 && mobileVocab.modal.right <= mobileVocab.vw && mobileVocab.boxRight <= mobileVocab.vw && mobileVocab.sendHeight >= 32,
      mobileVocab,
    );
    await shot(mobile, 'mobile-vocab-ai');
    await mobile.locator('.modal .modal-close').click();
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
    mockRequests: await requestCount(),
    runtime: {
      pageErrors: runtime.pageErrors,
      consoleErrors: runtime.consoleErrors,
      expectedConsoleErrors: runtime.expectedConsoleErrors,
      badResponses: runtime.badResponses,
      failedRequests: runtime.failedRequests,
      externalRequests: runtime.externalRequests,
    },
  };
  runtime.metrics.summary = summary;
  await import('node:fs/promises').then((fs) => fs.writeFile(path.join(work, 'qa-v190-summary.json'), JSON.stringify(summary, null, 2)));
  console.log('\nSUMMARY', JSON.stringify({ totalChecks, failedChecks, steps: summary.steps.map((s) => `${s.ok ? 'PASS' : 'FAIL'} ${s.name.slice(0, 32)} (${s.checks})`), runtime: summary.runtime }, null, 2));
  if (failedChecks > 0 || steps.some((s) => s.error)) process.exitCode = 1;
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  for (const proc of [preview, mockServer]) {
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
  }
}
