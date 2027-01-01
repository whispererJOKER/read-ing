// QA for Read I.N.G v1.11.0 (bundled offline EN→ZH dictionary slice):
// - version / DB v5 compatibility, built-in dictionary panel metadata (CC BY-SA 4.0, 18,102 entries)
// - on-demand shard lookup in vocabulary editor: only the needed first-letter shard is fetched, same-shard cache hit,
//   note keeps FreeDict+WikDict / CC BY-SA 4.0 source; CEFR (WordMaster) and user dictionary packages keep priority
// - one-click local batch fill of empty definitions: fills only empty entries, never overwrites existing definitions
//   or AI cache fields, unknown words remain empty, no AI / external requests
// - PWA offline: SW precaches all 28 dictionary JSON files; offline navigation + offline batch fill still work
// - 390x844 mobile layout, screenshots docs/screenshots/v1110-*.png
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = 'http://127.0.0.1:4311';
const fixturePath = path.join(root, 'tests', 'fixtures', 'dictionary-fixture.json');
const shots = path.join(root, 'docs', 'screenshots');
const work = path.join(tmpdir(), 'opencode', 'qa-v1110');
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
const dictRequests = [];
const allRequests = [];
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
    runtime.consoleErrors.push(`[${currentLabel}] ${msg.text()} (${msg.location().url})`);
  });
  page.on('request', (req) => {
    const url = req.url();
    allRequests.push(url);
    if (url.startsWith(base) && new URL(url).pathname.startsWith('/dict/')) dictRequests.push(new URL(url).pathname);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.startsWith(base) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
      runtime.failedRequests.push(`${req.failure()?.errorText} ${url}`);
    }
  });
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && !url.startsWith(base)) runtime.badResponses.push(`${res.status()} ${url}`);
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
  const file = `v1110-${name}.png`;
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await delay(250);
  await page.screenshot({ path: path.join(shots, file) });
  runtime.screenshots.push(file);
  return file;
}

async function openLibrary(page) {
  await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.lib-page').waitFor();
  await page.waitForSelector('article.book-card, .shelf-empty', { timeout: 15000 });
  await delay(300);
}
async function openVocab(page) {
  await page.goto(`${base}/#/notebook`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-notebook-page]').waitFor();
  await page.locator('[data-testid="notebook-tab-vocabulary"]').click();
  await page.locator('[data-vocabulary-panel]').waitFor();
  await delay(200);
}
async function addManualVocab(page, { word, language = 'en', definition = '' }) {
  await page.locator('[data-testid="vocab-add"]').click();
  await page.locator('[data-testid="vocab-word-input"]').waitFor();
  await page.locator('[data-testid="vocab-word-input"]').fill(word);
  await page.locator('[data-testid="vocab-language-input"]').selectOption(language);
  if (definition) await page.locator('[data-testid="vocab-definition-input"]').fill(definition);
  await page.locator('[data-testid="vocab-save"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-save"]'), null, { timeout: 8000 });
  await delay(120);
}
async function openVocabEdit(page, word) {
  const card = page.locator('[data-vocab-card]', { hasText: word }).first();
  await card.locator('[data-vocab-edit]').click();
  await page.locator('[data-testid="vocab-word-input"]').waitFor();
  await delay(100);
}
async function closeModal(page) {
  await page.locator('.modal .modal-close').click();
  await page.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 6000 });
  await delay(100);
}
async function runEditorLookup(page) {
  const before = dictRequests.length;
  const started = Date.now();
  await page.locator('[data-testid="vocab-lookup-offline"]').click();
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="vocab-lookup-offline"]');
      const input = document.querySelector('[data-testid="vocab-definition-input"]');
      return Boolean(btn) && !btn.disabled && Boolean(input) && input.value.trim().length > 0;
    },
    null,
    { timeout: 10000 },
  );
  const ms = Date.now() - started;
  const result = await page.evaluate(() => ({
    def: document.querySelector('[data-testid="vocab-definition-input"]')?.value || '',
    note: document.querySelector('[data-testid="vocab-lookup-note"]')?.textContent || '',
    lang: document.querySelector('[data-testid="vocab-language-input"]')?.value || '',
    btn: document.querySelector('[data-testid="vocab-lookup-offline"]')?.textContent?.trim() || '',
  }));
  return { ...result, ms, newDictRequests: dictRequests.slice(before) };
}
async function readDB(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('readest-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = Array.from(db.objectStoreNames).sort();
          const tx = db.transaction(['vocabulary', 'settings'], 'readonly');
          const vReq = tx.objectStore('vocabulary').getAll();
          const sReq = tx.objectStore('settings').get('app');
          const dReq = tx.objectStore('settings').get('dictionaries');
          tx.oncomplete = () => {
            resolve({
              version: db.version,
              stores,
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
function countByPath(paths) {
  const counts = {};
  for (const p of paths) counts[p] = (counts[p] || 0) + 1;
  return counts;
}

const preview = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4311', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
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

  await step('1. 版本 / 旧库兼容 / 内置词典说明面板（不预载任何分片）', async () => {
    const version = (await page.locator('.sidebar-version').innerText()).replace(/\s+/g, ' ').trim();
    check(`侧栏版本号 Read I.N.G ${APP_VERSION}`, version === `Read I.N.G ${APP_VERSION} · 读懂每一页`, version);
    const db = await readDB(page);
    check(
      'DB 仍为 v5、10 个 stores 未变，无新增 store/迁移',
      db.version === 5 &&
        db.stores.join(',') === 'annotations,bookFiles,books,pdfFiles,progress,selectionAnnotations,sessions,settings,translations,vocabulary',
      { version: db.version, stores: db.stores },
    );
    check('应用启动不自动加载任何内置词典分片', dictRequests.length === 0, dictRequests);
    await openVocab(page);
    await page.locator('[data-testid="vocab-dict-manage"]').click();
    await page.locator('[data-testid="vocab-dict-panel"]').waitFor();
    const builtin = (await page.locator('[data-testid="vocab-dict-builtin"]').innerText()).replace(/\s+/g, ' ');
    check(
      '词典包面板展示内置 FreeDict+WikDict：18,102 词、CC BY-SA 4.0、2026.12.07、NOTICE/LICENSE 与按需加载说明',
      builtin.includes('FreeDict+WikDict 英汉词典（内置）') &&
        builtin.includes('18,102') &&
        builtin.includes('CC BY-SA 4.0') &&
        builtin.includes('2026.12.07') &&
        builtin.includes('按需加载') &&
        builtin.includes('NOTICE.md') &&
        builtin.includes('LICENSE-CC-BY-SA-4.0.txt'),
      builtin.slice(0, 260),
    );
    check('打开词典包面板仍不加载词典分片', dictRequests.length === 0, dictRequests);
    await shot(page, 'dict-panel');
    await closeModal(page);
  });

  await step('2. 离线查词按需加载分片：仅取命中首字母分片、缓存命中、CEFR 与用户词典包优先', async () => {
    await addManualVocab(page, { word: 'futile', language: 'en' });
    await addManualVocab(page, { word: 'fable', language: 'en' });
    await addManualVocab(page, { word: 'taxonomy', language: 'en' });
    await addManualVocab(page, { word: 'lantern', language: 'en' });
    await addManualVocab(page, { word: 'zzzqx', language: 'en' });
    await addManualVocab(page, { word: 'velvet', language: 'en', definition: '手工保留：天鹅绒（不被覆盖）' });
    await addManualVocab(page, { word: 'serendipity', language: 'en', definition: '手工保留：意外发现' });
    await addManualVocab(page, { word: 'ubiquitous', language: 'en' });
    await addManualVocab(page, { word: 'quill', language: 'en' });
    await addManualVocab(page, { word: 'plinth', language: 'en' });
    check('手动添加生词（含空释义）不触发词典分片请求', dictRequests.length === 0, dictRequests);

    // 导入用户词典包（zzzqx / quokka）
    await page.locator('[data-testid="vocab-dict-manage"]').click();
    await page.locator('[data-testid="vocab-dict-panel"]').waitFor();
    await page.locator('[data-testid="vocab-dict-file"]').setInputFiles(fixturePath);
    await page.locator('[data-vocab-dict-card="qa-original-dictionary"]').waitFor({ timeout: 8000 });
    await closeModal(page);

    // FreeDict-only word -> only f.json
    await openVocabEdit(page, 'futile');
    const futile = await runEditorLookup(page);
    check(
      'futile 仅请求 f.json，释义含「徒劳」，来源标注 FreeDict+WikDict · CC BY-SA 4.0',
      futile.newDictRequests.join(',') === '/dict/freedict-en-zh/f.json' &&
        futile.def.includes('徒劳') &&
        futile.note.includes('FreeDict+WikDict') &&
        futile.note.includes('CC BY-SA 4.0'),
      futile,
    );
    await shot(page, 'editor-lookup');
    await closeModal(page);

    // Same shard -> no additional request
    await openVocabEdit(page, 'fable');
    const fable = await runEditorLookup(page);
    check(
      'fable 复用已缓存的 f.json（无新增分片请求），释义含「寓言」',
      fable.newDictRequests.length === 0 && fable.def.includes('寓言'),
      { def: fable.def, newDictRequests: fable.newDictRequests },
    );
    await closeModal(page);

    // Different shard -> t.json
    await openVocabEdit(page, 'taxonomy');
    const taxonomy = await runEditorLookup(page);
    check(
      'taxonomy 按需请求 t.json，释义含「分类学」',
      taxonomy.newDictRequests.join(',') === '/dict/freedict-en-zh/t.json' && taxonomy.def.includes('分类学'),
      taxonomy,
    );
    await closeModal(page);

    // CEFR word keeps WordMaster/CEFR while merged with bundled
    await openVocabEdit(page, 'lantern');
    const lantern = await runEditorLookup(page);
    check(
      'lantern 保留 WordMaster/CEFR 释义并合并 FreeDict 候选（请求 l.json）',
      lantern.newDictRequests.join(',') === '/dict/freedict-en-zh/l.json' &&
        lantern.def.includes('CEFR') &&
        lantern.note.includes('WordMaster') &&
        lantern.note.includes('CEFR') &&
        lantern.note.includes('FreeDict+WikDict') &&
        lantern.def.includes('灯笼'),
      lantern,
    );
    await closeModal(page);

    // User package keeps priority for zzzqx, bundled absent
    await openVocabEdit(page, 'zzzqx');
    const zzz = await runEditorLookup(page);
    check(
      'zzzqx 命中用户词典包（保留包名与 CC0-1.0 来源），z.json 无该词且不改写释义',
      zzz.def.includes('测试专用词') &&
        zzz.note.includes('QA 原创测试词典') &&
        zzz.note.includes('CC0-1.0') &&
        zzz.newDictRequests.join(',') === '/dict/freedict-en-zh/z.json',
      zzz,
    );
    await closeModal(page);

    const dictResourceTiming = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.includes('/dict/freedict-en-zh/'))
        .map((entry) => ({
          file: entry.name.split('/').pop(),
          durationMs: Math.round(entry.duration * 10) / 10,
          transferSize: entry.transferSize,
          encodedBodySize: entry.encodedBodySize,
          decodedBodySize: entry.decodedBodySize,
        })),
    );
    runtime.metrics.lookup = {
      futileMs: futile.ms,
      fableMs: fable.ms,
      taxonomyMs: taxonomy.ms,
      lanternMs: lantern.ms,
      zzzqxMs: zzz.ms,
      note: 'click→definition wait times include React render + Playwright waitForFunction polling',
    };
    runtime.metrics.dictResourceTiming = dictResourceTiming;
    runtime.metrics.dictRequestsAfterLookup = countByPath(dictRequests);
    check(
      '按需加载：会话内只请求 4 个字母分片（f/t/l/z 各 1 次），未加载其余 23 个分片',
      Object.keys(runtime.metrics.dictRequestsAfterLookup).sort().join(',') ===
        '/dict/freedict-en-zh/f.json,/dict/freedict-en-zh/l.json,/dict/freedict-en-zh/t.json,/dict/freedict-en-zh/z.json' &&
        Object.values(runtime.metrics.dictRequestsAfterLookup).every((n) => n === 1),
      runtime.metrics.dictRequestsAfterLookup,
    );
  });

  await step('3. 生词本一键本地批量补空释义：不覆盖现有释义、不调用 AI、不请求外站', async () => {
    const before = await readDB(page);
    const byWordBefore = Object.fromEntries(before.vocabulary.map((v) => [v.word, v]));
    const requestsBefore = allRequests.length;
    const dictBefore = dictRequests.length;

    const fillBtn = page.locator('[data-testid="vocab-fill-missing"]');
    const fillLabelBefore = (await fillBtn.innerText()).replace(/\s+/g, ' ').trim();
    check('批量补空按钮显示待补数量（8 条空释义）', fillLabelBefore.includes('一键补空释义') && fillLabelBefore.includes('（8）'), fillLabelBefore);

    await fillBtn.click();
    await page.locator('[data-testid="vocab-fill-note"]').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-fill-missing"]')?.disabled, null, { timeout: 15000 });
    const fillNote = (await page.locator('[data-testid="vocab-fill-note"]').innerText()).replace(/\s+/g, ' ').trim();
    const after = await readDB(page);
    const byWordAfter = Object.fromEntries(after.vocabulary.map((v) => [v.word, v]));
    check(
      '汇总：已补全 7 条、未找到 1 条（plinth）、保留已有释义 2 条，仅本地未调用 AI',
      fillNote.includes('已补全 7 条') && fillNote.includes('未找到 1 条') && fillNote.includes('保留已有释义 2 条') && fillNote.includes('未调用 AI'),
      fillNote,
    );
    check(
      '内置 FreeDict 补全：futile=徒劳 / fable=寓言 / taxonomy=分类学 / ubiquitous=无处不在 / quill 含笔或羽毛',
      byWordAfter.futile?.definition?.includes('徒劳') &&
        byWordAfter.fable?.definition?.includes('寓言') &&
        byWordAfter.taxonomy?.definition?.includes('分类学') &&
        byWordAfter.ubiquitous?.definition?.includes('无处不在') &&
        /笔|羽毛/.test(byWordAfter.quill?.definition || ''),
      {
        futile: byWordAfter.futile?.definition,
        fable: byWordAfter.fable?.definition,
        taxonomy: byWordAfter.taxonomy?.definition,
        ubiquitous: byWordAfter.ubiquitous?.definition,
        quill: byWordAfter.quill?.definition,
      },
    );
    check(
      'CEFR 与用户词典包参与补全：lantern 含 CEFR 灯笼，zzzqx 含包释义「测试专用词」',
      byWordAfter.lantern?.definition?.includes('CEFR') &&
        byWordAfter.lantern?.definition?.includes('灯笼') &&
        byWordAfter.zzzqx?.definition?.includes('测试专用词'),
      { lantern: byWordAfter.lantern?.definition, zzzqx: byWordAfter.zzzqx?.definition },
    );
    check('未知词 plinth 仍为空，不写占位/伪造释义', byWordAfter.plinth && !(byWordAfter.plinth.definition || '').trim());
    check(
      '已有释义完全未被覆盖：velvet / serendipity 的释义与 updatedAt 保持原值',
      byWordAfter.velvet?.definition === '手工保留：天鹅绒（不被覆盖）' &&
        byWordAfter.velvet?.updatedAt === byWordBefore.velvet?.updatedAt &&
        byWordAfter.serendipity?.definition === '手工保留：意外发现' &&
        byWordAfter.serendipity?.updatedAt === byWordBefore.serendipity?.updatedAt &&
        JSON.stringify(byWordAfter.velvet) === JSON.stringify(byWordBefore.velvet) &&
        JSON.stringify(byWordAfter.serendipity) === JSON.stringify(byWordBefore.serendipity),
      { velvet: byWordAfter.velvet, serendipity: byWordAfter.serendipity },
    );
    const newRequests = allRequests.slice(requestsBefore);
    const newDict = countByPath(dictRequests.slice(dictBefore));
    check(
      '批量补全只请求尚未缓存的内置分片（u/q/p），无 AI/外站请求，且每分片最多 1 次',
      newRequests.every((url) => url.startsWith(`${base}/dict/freedict-en-zh/`)) &&
        Object.keys(newDict).sort().join(',') ===
          '/dict/freedict-en-zh/p.json,/dict/freedict-en-zh/q.json,/dict/freedict-en-zh/u.json' &&
        Object.values(newDict).every((n) => n === 1) &&
        runtime.externalRequests.length === 0 &&
        !allRequests.some((url) => /chat\/completions|\/v1\//.test(url)),
      { newDict, newRequests: newRequests.length, external: runtime.externalRequests },
    );
    await shot(page, 'batch-fill');

    const fillLabelAfter = (await fillBtn.innerText()).replace(/\s+/g, ' ').trim();
    check('补全后按钮待补数量更新为 1', fillLabelAfter.includes('（1）'), fillLabelAfter);
    await fillBtn.click();
    await page.waitForFunction(
      () => (document.querySelector('[data-testid="vocab-fill-note"]')?.textContent || '').includes('已补全 0 条'),
      null,
      { timeout: 12000 },
    );
    await page.waitForFunction(() => !document.querySelector('[data-testid="vocab-fill-missing"]')?.disabled, null, { timeout: 8000 });
    const secondNote = (await page.locator('[data-testid="vocab-fill-note"]').innerText()).replace(/\s+/g, ' ').trim();
    const afterSecond = await readDB(page);
    check(
      '再次点击不覆盖任何已补/已有释义：已补 0、未找到 1、保留已有 9，数据不变',
      secondNote.includes('已补全 0 条') &&
        secondNote.includes('未找到 1 条') &&
        secondNote.includes('保留已有释义 9 条') &&
        JSON.stringify(afterSecond.vocabulary) === JSON.stringify(after.vocabulary),
      secondNote,
    );
  });

  await step('4. PWA 断网可用：SW 预缓存 28 个词典 JSON，断网导航并批量补空', async () => {
    const pwaCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pwa = attach(await pwaCtx.newPage());
    await pwa.goto(`${base}/`, { waitUntil: 'load' });
    await pwa.locator('.lib-page').waitFor();
    const reg = await pwa.evaluate(async () => {
      const r = await Promise.race([navigator.serviceWorker.ready, new Promise((res) => setTimeout(() => res(null), 10000))]);
      return r ? { active: Boolean(r.active), script: r.active?.scriptURL || '' } : null;
    });
    check('PWA Service Worker 已激活', Boolean(reg?.active) && reg.script.endsWith('/sw.js'), reg);
    await pwa.waitForTimeout(500);
    await pwa.reload({ waitUntil: 'load' });
    const controlled = await pwa.evaluate(() => Boolean(navigator.serviceWorker.controller));
    check('刷新后页面由 Service Worker 控制', controlled);
    let cacheState = null;
    for (let i = 0; i < 40; i += 1) {
      cacheState = await pwa.evaluate(async () => {
        const keys = (await caches.keys()).filter((k) => k.startsWith('read-ing-shell-'));
        const out = { keys, dict: [], entryJs: false };
        for (const key of keys) {
          const cache = await caches.open(key);
          const paths = (await cache.keys()).map((r) => new URL(r.url).pathname);
          out.dict.push(...paths.filter((p) => p.startsWith('/dict/freedict-en-zh/')));
          out.entryJs = out.entryJs || paths.some((p) => p.startsWith('/assets/index-') && p.endsWith('.js'));
        }
        return out;
      });
      if (cacheState.dict.length >= 28) break;
      await pwa.waitForTimeout(250);
    }
    check(
      'SW 安装即预缓存 28 个词典 JSON（manifest + 27 分片）与入口 JS',
      cacheState.keys.includes('read-ing-shell-v1.11.0') && cacheState.dict.length === 28 && cacheState.dict.includes('/dict/freedict-en-zh/manifest.json') && cacheState.dict.includes('/dict/freedict-en-zh/other.json') && cacheState.dict.includes('/dict/freedict-en-zh/z.json') && cacheState.entryJs,
      { keys: cacheState.keys, dictCount: cacheState.dict.length },
    );

    // Seed empty vocabulary while online (no lookup yet)
    await openVocab(pwa);
    await addManualVocab(pwa, { word: 'taxonomy', language: 'en' });
    await addManualVocab(pwa, { word: 'quill', language: 'en' });
    await addManualVocab(pwa, { word: 'lantern', language: 'en', definition: '移动端手工保留：提灯' });

    // Go offline: navigation + batch fill must work from SW cache + IndexedDB
    await pwaCtx.setOffline(true);
    await pwa.goto(`${base}/#/notebook`, { waitUntil: 'domcontentloaded' });
    await pwa.locator('[data-notebook-page]').waitFor();
    await pwa.locator('[data-testid="notebook-tab-vocabulary"]').click();
    await pwa.locator('[data-vocabulary-panel]').waitFor();
    await pwa.locator('[data-testid="vocab-fill-missing"]').click();
    await pwa.locator('[data-testid="vocab-fill-note"]').waitFor({ timeout: 12000 });
    await pwa.waitForFunction(() => !document.querySelector('[data-testid="vocab-fill-missing"]')?.disabled, null, { timeout: 12000 });
    const pwaNote = (await pwa.locator('[data-testid="vocab-fill-note"]').innerText()).replace(/\s+/g, ' ').trim();
    const pwaDb = await readDB(pwa);
    const pwaByWord = Object.fromEntries(pwaDb.vocabulary.map((v) => [v.word, v]));
    const layout = await pwa.evaluate(() => ({
      online: navigator.onLine,
      vw: window.innerWidth,
      docSw: document.documentElement.scrollWidth,
    }));
    check(
      '断网批量补空成功：taxonomy=分类学、quill 含笔或羽毛，保留手工定义',
      layout.online === false &&
        pwaNote.includes('已补全 2 条') &&
        pwaNote.includes('保留已有释义 1 条') &&
        pwaByWord.taxonomy?.definition?.includes('分类学') &&
        /笔|羽毛/.test(pwaByWord.quill?.definition || '') &&
        pwaByWord.lantern?.definition === '移动端手工保留：提灯',
      { online: layout.online, note: pwaNote, taxonomy: pwaByWord.taxonomy?.definition, quill: pwaByWord.quill?.definition, lantern: pwaByWord.lantern?.definition },
    );
    check('390px 断网生词本/结果栏无横向溢出', layout.docSw <= layout.vw, layout);
    await shot(pwa, 'mobile-offline-fill');
    await pwaCtx.setOffline(false);
    await pwaCtx.close();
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
    metrics: runtime.metrics,
    dictRequests: countByPath(dictRequests),
    runtime: {
      pageErrors: runtime.pageErrors,
      consoleErrors: runtime.consoleErrors,
      badResponses: runtime.badResponses,
      failedRequests: runtime.failedRequests,
      externalRequests: runtime.externalRequests,
    },
  };
  await writeFile(path.join(work, 'qa-v1110-summary.json'), JSON.stringify(summary, null, 2));
  console.log('\nSUMMARY', JSON.stringify({ totalChecks, failedChecks, steps: summary.steps.map((s) => `${s.ok ? 'PASS' : 'FAIL'} ${s.name.slice(0, 36)} (${s.checks})`), metrics: runtime.metrics, runtime: summary.runtime }, null, 2));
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
