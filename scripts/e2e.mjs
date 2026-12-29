#!/usr/bin/env node
/**
 * Read I.N.G v1.2.0 · 浏览器端到端回归脚本（playwright-core + 系统 Edge，headless）
 * 说明：v1.0.1 起阅读器底部计时 HUD / 暂停按钮 / p 快捷键已移除；计时、字数、速度、自动暂停全部从 IndexedDB 的 sessions & progress 读取验证。
 * v1.0.2：单词透镜升级为标准 CEFR 词表（8276 词，阈值语义：当前等级及以上，等级越低越密）；TXT 支持 GBK/GB18030 自动识别解码；版本号 v1.0.2。
 *
 * 前置：npm.cmd run build（dist/ 已是最新生产构建）。脚本会自行启动：
 *   - vite preview（默认 127.0.0.1:4173，若占用则尝试 4183；--strictPort）
 *   - scripts/mock-ai-server.mjs（默认 127.0.0.1:8788，若占用则尝试 8798）
 * 结束时关闭自己启动的进程。
 *
 * 运行：npm.cmd run e2e   （等价 node scripts/e2e.mjs）
 * 可选参数：--base-url=http://...  --mock-url=http://...  --no-screenshots  --keep-temp
 *
 * 产物：
 *   - docs/screenshots/*.png（最终截图，真实交互产生；译文由本地 mock 提供）
 *   - %TEMP%\opencode\qa-v110\regression\results.json（断言、数值摘要、异常收集）
 *   - 同目录保存失败与导出数据证据
 */

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const APP_VERSION = 'v1.5.0';
if (PKG_VERSION !== APP_VERSION.slice(1)) {
  console.error(`[e2e] package.json version ${PKG_VERSION} != 发布版本 ${APP_VERSION.slice(1)}`);
  process.exit(1);
}
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const TEMP_BASE = 'C:\\Users\\guan0\\AppData\\Local\\Temp\\opencode';
const TEMP_DIR = path.join(fs.existsSync(TEMP_BASE) ? TEMP_BASE : os.tmpdir(), 'qa-v110', 'regression');
const SHOTS_DIR = path.join(ROOT, 'docs', 'screenshots');
const PROFILE_DIR = path.join(TEMP_DIR, 'profile-main');
const FIXTURE_DIR = path.join(TEMP_DIR, 'fixtures');

const ARGS = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const WANT_SCREENSHOTS = ARGS.get('no-screenshots') !== 'true';
const KEEP_TEMP = ARGS.get('keep-temp') === 'true';
const READ_SECONDS = Number(ARGS.get('read-seconds') || 32);
const STOP_AFTER = ARGS.get('stop-after') || '';
const SKIP_MOBILE = ARGS.get('skip-mobile') === 'true';

class StopSignal extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// 结果记录
// ---------------------------------------------------------------------------
const results = [];
let currentStep = null;
const data = { translation: {} }; // 关键数值摘要
const issues = {
  unexpected: [],
  intentional: [],
  rechartsWarnings: [],
  otherWarnings: [],
};
const allowRules = []; // { phase, test(info) }
const aiRequests = [];

let logStream = null;
function log(msg) {
  const line = String(msg);
  console.log(line);
  if (logStream) logStream.write(line + '\n');
}

function recordIssue(kind, info) {
  const phase = currentStep ? currentStep.id : 'boot';
  const entry = { phase, kind, at: nowIso(), ...info };
  const allowed = allowRules.some((r) => r.phase === phase && r.test(entry));
  if (allowed) issues.intentional.push({ ...entry, allowed: true });
  else issues.unexpected.push(entry);
}

async function withIntentional(phase, test, fn) {
  const rule = { phase, test };
  allowRules.push(rule);
  try {
    return await fn();
  } finally {
    const idx = allowRules.indexOf(rule);
    if (idx >= 0) allowRules.splice(idx, 1);
  }
}

function recordCheck(entry, name, ok, detail) {
  const item = { name, ok: !!ok, detail: detail === undefined ? '' : String(detail) };
  entry.checks.push(item);
  log(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`);
  return !!ok;
}

async function runStep(id, title, fn) {
  const entry = { id, title, status: 'PASS', checks: [], startedAt: nowIso() };
  results.push(entry);
  currentStep = entry;
  log(`\n[${id}] ${title}`);
  const t0 = Date.now();
  try {
    await fn(entry);
  } catch (err) {
    entry.error = err && err.message ? err.message : String(err);
    log(`   ERROR ${entry.error}`);
    try {
      const p = globalThis.__page;
      if (p && !p.isClosed()) {
        await p.screenshot({ path: path.join(TEMP_DIR, `fail-${id}.png`) }).catch(() => {});
        const html = await p.content().catch(() => '');
        await fsp.writeFile(path.join(TEMP_DIR, `fail-${id}.html`), html, 'utf8');
      }
    } catch {
      /* ignore */
    }
  }
  if (entry.status === 'PASS' && (entry.error || entry.checks.some((c) => !c.ok))) entry.status = 'FAIL';
  entry.durationMs = Date.now() - t0;
  log(`   => ${entry.status} (${(entry.durationMs / 1000).toFixed(1)}s)`);
  if (STOP_AFTER && id === STOP_AFTER) throw new StopSignal(`stopped after ${id}`);
  return entry;
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------
function parseClock(clock) {
  const parts = String(clock || '').trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return NaN;
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms < 60_000) return '<1 分钟';
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} 小时 ${String(minutes).padStart(2, '0')} 分`;
}

function fmtCompact(n) {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const trim = (v) => {
    const rounded = Math.round(v * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (abs < 9999.5) return Math.round(abs).toLocaleString('en-US');
  if (abs < 99_995_000) return `${trim(abs / 10_000)} 万`;
  return `${trim(abs / 100_000_000)} 亿`;
}

function localDateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function waitFor(fn, { timeout = 8000, interval = 120, label = 'condition' } = {}) {
  const t0 = Date.now();
  let lastErr = null;
  while (Date.now() - t0 < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      lastErr = err;
    }
    await sleep(interval);
  }
  throw new Error(`waitFor timeout: ${label}${lastErr ? ` (${lastErr.message})` : ''}`);
}

function freePort(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function pickPort(candidates) {
  for (const p of candidates) {
    if (await freePort(p)) return p;
  }
  throw new Error(`no free port among ${candidates.join(', ')}`);
}

function memDuration(ms) {
  return fmtDuration(ms);
}

// ---------------------------------------------------------------------------
// 夹具生成（临时目录）
// ---------------------------------------------------------------------------
async function makeFixtures() {
  await fsp.mkdir(FIXTURE_DIR, { recursive: true });

  const txtName = '导入测试-中文随笔.txt';
  const txtContent = [
    '第一章 清晨的纸页',
    '',
    '清晨的光落在书桌上，像一层薄薄的蜂蜜。我翻开笔记本，把昨天没有写完的句子接着写下去，窗外的鸟叫声一阵一阵传进来。',
    '这一行里带着 <b>这不是加粗</b> 标签，还有 <img src=x onerror=alert(1)> 这样的内容，它们都应当作为普通文字被看见，而不是被浏览器解释成网页元素。',
    '',
    '第二章 夜里的灯',
    '',
    '夜色沉下来以后，窗外的路灯一盏一盏亮起。我合上书，听见远处有火车经过的声音，缓慢而悠长。',
    '最后一段用来确认章节切换以后，正文仍然可以被正常地阅读、划线、做笔记，并且在刷新之后继续保留下来。',
    '',
  ].join('\n');

  const mdName = '笔记样例.md';
  const mdContent = [
    '# 山间笔记',
    '',
    '清晨的雾还没散，我沿着石阶慢慢往上走，听见松针上的水珠一颗一颗落下来。',
    '',
    '## 第一节 石阶与松风',
    '',
    '- 石阶共有三百级，每一级都被雨水磨得发亮。',
    '- 走到半山腰，能看见整座小镇 **安静** 地卧在谷底。',
    '',
    '> 慢一点走，风景才有机会追上你。',
    '',
    '## 第二节 山顶的云',
    '',
    '山顶的风很大，云从脚下流过。我把这一页合上，**认真** 记下此刻的光。',
    '',
  ].join('\n');

  const epubName = '灯下小书.epub';
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:readest-e2e-fixture-0001</dc:identifier>
    <dc:title>灯下小书</dc:title>
    <dc:creator>测试作者</dc:creator>
    <dc:language>zh-CN</dc:language>
    <dc:description>用于 Read I.N.G E2E 验收的最小 EPUB 夹具，包含两章正文与目录。</dc:description>
    <meta property="dcterms:modified">2026-12-28T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`,
  );
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>目录</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>
      <li><a href="ch1.xhtml">第一章 灯下</a></li>
      <li><a href="ch2.xhtml">第二章 归途</a></li>
    </ol>
  </nav>
</body>
</html>`,
  );
  zip.file(
    'OEBPS/ch1.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>第一章 灯下</title></head>
<body>
  <h1>第一章 灯下</h1>
  <p>港口的夜雾漫过石阶，老图书管理员把一盏铜灯放到窗台上，灯光落在潮湿的木地板上。</p>
  <p>女孩抱着一本褪色的潮汐表站在门口，问他是否还记得许多年前借书的那个人。</p>
  <p>窗外潮声起伏，书架深处的灰尘在灯影里缓缓浮动，像一群不肯落地的鸟。</p>
</body>
</html>`,
  );
  zip.file(
    'OEBPS/ch2.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>第二章 归途</title></head>
<body>
  <h1>第二章 归途</h1>
  <p>天快亮时雨停了，渡口的灯还亮着。女孩把潮汐表抱得更紧了一些，沿着来时的石阶往回走。</p>
  <p>老管理员站在门口目送她，直到那盏铜灯的光被清晨一点点吞没。</p>
</body>
</html>`,
  );
  const epubBuf = await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' });

  const corruptName = '损坏的书.epub';
  // v1.0.2：真实 GBK/GB18030 编码中文 TXT（与 tests/core-parsers.test.ts 相同的 GBK 字节样本）
  // 期望解码文本："第一章 旧信\n雨落在码头上。\n\n第二章 归航\n她找到了那封信。\n"
  const gbkName = 'gbk旧信.txt';
  const gbkBytes = Buffer.from([
    181, 218, 210, 187, 213, 194, 32, 190, 201, 208, 197, 10, 211, 234, 194, 228, 212, 218, 194, 235, 205, 183, 201, 207,
    161, 163, 10, 10, 181, 218, 182, 254, 213, 194, 32, 185, 233, 186, 189, 10, 203, 253, 213, 210, 181, 189, 193, 203,
    196, 199, 183, 226, 208, 197, 161, 163, 10,
  ]);
  const files = {
    txt: { name: txtName, path: path.join(FIXTURE_DIR, txtName), title: '导入测试-中文随笔', badge: 'TXT' },
    md: { name: mdName, path: path.join(FIXTURE_DIR, mdName), title: '笔记样例', badge: 'MD' },
    epub: { name: epubName, path: path.join(FIXTURE_DIR, epubName), title: '灯下小书', badge: 'EPUB' },
    gbk: { name: gbkName, path: path.join(FIXTURE_DIR, gbkName), title: 'gbk旧信', badge: 'TXT' },
    corrupt: { name: corruptName, path: path.join(FIXTURE_DIR, corruptName) },
  };
  await fsp.writeFile(files.txt.path, txtContent, 'utf8');
  await fsp.writeFile(files.md.path, mdContent, 'utf8');
  await fsp.writeFile(files.epub.path, epubBuf);
  await fsp.writeFile(files.gbk.path, gbkBytes);
  await fsp.writeFile(files.corrupt.path, 'this is definitely not a zip archive — readest e2e corrupt fixture', 'utf8');
  return files;
}

// ---------------------------------------------------------------------------
// 服务进程管理
// ---------------------------------------------------------------------------
const procs = [];
function spawnNode(name, args, extraEnv = {}) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (d) => log(`[${name}] ${String(d).trimEnd()}`));
  child.stderr.on('data', (d) => log(`[${name}:err] ${String(d).trimEnd()}`));
  child.on('exit', (code) => log(`[${name}] exited code=${code}`));
  procs.push(child);
  return child;
}

async function waitHttp(url, { timeout = 30000, validate } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        if (!validate) return true;
        if (await validate(res)) return true;
      }
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error(`server not ready: ${url}`);
}

async function stopProcs() {
  for (const child of procs) {
    try {
      if (!child.killed) child.kill();
    } catch {
      /* ignore */
    }
  }
  await sleep(400);
}

async function startServers() {
  const out = { previewUrl: ARGS.get('base-url') || '', mockBaseUrl: ARGS.get('mock-url') || '', spawned: [] };
  if (!out.mockBaseUrl) {
    const port = await pickPort([8788, 8798, 8789]);
    out.mockBaseUrl = `http://127.0.0.1:${port}/v1`;
    spawnNode('mock', ['scripts/mock-ai-server.mjs'], { MOCK_AI_PORT: String(port), MOCK_AI_CHUNK_DELAY_MS: '14' });
    out.spawned.push('mock');
    await waitHttp(`http://127.0.0.1:${port}/health`, {
      validate: async (r) => {
        const j = await r.json().catch(() => null);
        return !!(j && j.ok && j.service === 'readest-mock-ai');
      },
    });
  }
  if (!out.previewUrl) {
    const port = await pickPort([4173, 4183, 4174]);
    out.previewUrl = `http://127.0.0.1:${port}`;
    spawnNode('preview', ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']);
    out.spawned.push('preview');
    await waitHttp(`${out.previewUrl}/`, {
      validate: async (r) => {
        const t = await r.text();
        return t.includes('id="root"') || t.includes("id='root'");
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 浏览器辅助
// ---------------------------------------------------------------------------
function attachCollectors(page) {
  page.on('console', (msg) => {
    const type = msg.type();
    const info = {
      text: msg.text(),
      location: msg.location() ? `${msg.location().url || ''}:${msg.location().lineNumber || 0}` : '',
      url: msg.location()?.url || '',
    };
    if (type === 'error') recordIssue('console.error', info);
    else if (type === 'warning') {
      if (/recharts|width\(0\)|height\(0\)|greater than 0/i.test(info.text)) issues.rechartsWarnings.push({ phase: currentStep?.id || 'boot', ...info });
      else issues.otherWarnings.push({ phase: currentStep?.id || 'boot', ...info });
    }
  });
  page.on('pageerror', (err) => recordIssue('pageerror', { message: err.message, stack: (err.stack || '').split('\n').slice(0, 4).join(' | ') }));
  page.on('requestfailed', (req) => {
    const failure = req.failure();
    recordIssue('requestfailed', { url: req.url(), method: req.method(), errorText: failure ? failure.errorText : '' });
  });
  page.on('response', (res) => {
    if (res.status() >= 400) recordIssue('http>=400', { url: res.url(), status: res.status(), method: res.request().method() });
  });
  page.on('request', (req) => {
    if (req.url().includes('/chat/completions')) {
      aiRequests.push({ phase: currentStep?.id || 'boot', url: req.url(), method: req.method(), at: Date.now() });
    }
  });
}

async function readDB(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('readest-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('indexedDB open failed'));
    });
    const getAll = (name) =>
      new Promise((resolve, reject) => {
        if (!db.objectStoreNames.contains(name)) {
          resolve([]);
          return;
        }
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const out = {};
    for (const name of ['books', 'progress', 'sessions', 'translations', 'annotations', 'settings']) {
      out[name] = await getAll(name);
    }
    db.close();
    return out;
  });
}

async function pollDB(page, predicate, { timeout = 9000, interval = 220, label = 'db-condition' } = {}) {
  return waitFor(
    async () => {
      const db = await readDB(page);
      const v = await predicate(db);
      return v || false;
    },
    { timeout, interval, label },
  );
}

// v1.0.1：阅读器底部计时 HUD（含暂停按钮）已移除；计时 / 字数 / 速度 / 自动暂停一律从 IndexedDB 的 sessions & progress 读取验证
function sessionWpm(s) {
  if (!s || !(s.activeMs >= 1000) || !(s.wordsRead > 0)) return 0;
  return s.wordsRead / (s.activeMs / 60000);
}

async function getBookState(page, bookId) {
  const db = await readDB(page);
  const progress = db.progress.find((p) => p.bookId === bookId) || null;
  const sessions = db.sessions.filter((s) => s.bookId === bookId).sort((a, b) => b.startedAt - a.startedAt);
  return { progress, sessions, latest: sessions[0] || null, db };
}

async function waitBookState(page, bookId, predicate, { timeout = 12000, interval = 280, label = 'db-state' } = {}) {
  return waitFor(async () => {
    const st = await getBookState(page, bookId);
    return predicate(st) ? st : false;
  }, { timeout, interval, label });
}

// 阅读器界面检查：无 HUD 节点 / 无底部固定计时或暂停控件 / 底部可视区域无遮挡按钮
function inspectReaderChrome() {
  const root = document.querySelector('[data-reader-root]');
  if (!root) return { ok: false, reason: 'no reader root' };
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const hudSel = '.reading-hud, [data-reading-hud], .reader-hud, .reader-hud-wrap, [data-hud-toggle], [data-hud-clock], [data-hud-speed], [data-hud-auto-note], .reader-hud-status-text';
  const hudNodes = Array.from(root.querySelectorAll(hudSel)).map((el) => `${el.tagName}.${String(el.className).slice(0, 30)}`);
  const fixedBottom = Array.from(root.querySelectorAll('*'))
    .filter((el) => {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
      return r.bottom > vh - 170 && r.top > vh * 0.5;
    })
    .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`);
  // v1.0.2：单词透镜 ruby.word-lens 也是 role=button，其 aria-label 为「单词：中文释义」（如 pause：暂停；停顿），
  // 属于正文内容而非暂停控件；按 aria-label 匹配「暂停」时需排除正文 .reader-prose 内的 ruby。
  const pauseBtns = Array.from(root.querySelectorAll('button, [role="button"]'))
    .filter((b) => !b.closest('.reader-prose'))
    .filter((b) => /暂停|继续计时|暂停计时/.test(`${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`))
    .map((b) => b.getAttribute('aria-label') || (b.textContent || '').trim().slice(0, 20));
  // 只检查正文滚动容器之外的界面文本（工具栏 / 可能残留的底部控件），避免误伤正文里的「阅读」等词
  const chromeText = Array.from(root.children)
    .filter((el) => !el.matches('[data-reader-scroll]'))
    .map((el) => el.innerText || '')
    .join(' ');
  const hudTexts = ['阅读中', '已暂停', '自动暂停计时', '暂停计时', '继续计时', '本次阅读', '字/分钟', '词/分钟'].filter((t) => chromeText.includes(t));
  const points = [
    [Math.round(vw / 2), vh - 36],
    [Math.round(vw / 2), vh - 10],
    [Math.round(vw * 0.2), vh - 28],
    [Math.round(vw * 0.8), vh - 28],
  ];
  const bottomHits = points.map(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    // 正文滚动容器内的内容（如带 role=button 的 ruby.word-lens 单词透镜、链接）属于正文，不算底部遮挡控件；只把正文之外的按钮/固定控件视为遮挡
    const inMain = !!el?.closest('[data-reader-scroll]');
    const hitControl = !!el?.closest('button, a, [role="button"], [data-reading-hud], .reader-hud, .reader-hud-wrap');
    return {
      x,
      y,
      tag: el?.tagName || '',
      cls: String(el?.className || '').slice(0, 48),
      inButton: hitControl && !inMain,
      inMain,
    };
  });
  const toolbar = root.querySelector('[data-reader-toolbar]')?.getBoundingClientRect();
  return {
    hudNodes,
    fixedBottom,
    pauseBtns,
    hudTexts,
    bottomHits,
    toolbarTop: toolbar ? Math.round(toolbar.top) : null,
    toolbarBottom: toolbar ? Math.round(toolbar.bottom) : null,
    vh,
    vw,
  };
}

function chromeOk(c) {
  return !!c && c.hudNodes.length === 0 && c.fixedBottom.length === 0 && c.pauseBtns.length === 0 && c.hudTexts.length === 0 && c.bottomHits.every((h) => !h.inButton && h.inMain);
}
function chromeBrief(c) {
  if (!c) return 'null';
  return JSON.stringify({ hudNodes: c.hudNodes, fixedBottom: c.fixedBottom, pauseBtns: c.pauseBtns, hudTexts: c.hudTexts, bottomHits: c.bottomHits.map((h) => `${h.tag}${h.inButton ? '!btn' : ''}${h.inMain ? '' : '!main'}`) });
}

async function getScroll(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-reader-scroll]');
    const ch = document.querySelector('[data-chapter-index]');
    if (!el) return null;
    return {
      scrollTop: el.scrollTop,
      maxScroll: Math.max(0, el.scrollHeight - el.clientHeight),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      winH: window.innerHeight,
      chapterIndex: ch ? Number(ch.getAttribute('data-chapter-index')) : null,
    };
  });
}

// 设置 range 滑块（React 受控组件需用原生 setter + input/change 事件触发 onChange）
async function setRangeValue(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

// 把目标段落滚动到视口中上部并真实拖选其中一小段文字，打开选区浮层（段落下方的三按钮已移除，操作统一由此进入）
async function openParagraphPopover(page, blockId) {
  await page.evaluate((id) => {
    const el = document.querySelector(`[data-source-block][data-block-id="${id}"]`);
    const sc = document.querySelector('[data-reader-scroll]');
    if (!el || !sc) return;
    const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 64;
    const r = el.getBoundingClientRect();
    const targetTop = tb + Math.max(84, Math.min(320, (sc.clientHeight - tb) * 0.36));
    sc.scrollTo({ top: Math.max(0, sc.scrollTop + (r.top - targetTop)), behavior: 'auto' });
  }, blockId);
  await sleep(500);
  const ok = await page.evaluate((id) => {
    const src = document.querySelector(`[data-source-block][data-block-id="${id}"]`);
    const rootEl = src?.querySelector('.reader-prose');
    if (!src || !rootEl) return false;
    const walker = document.createTreeWalker(rootEl, 4);
    let node = null;
    let n = walker.nextNode();
    while (n) {
      let skip = false;
      let cur = n.parentElement;
      while (cur && cur !== rootEl) {
        if (cur.tagName === 'RT' || cur.tagName === 'RP') { skip = true; break; }
        cur = cur.parentElement;
      }
      if (!skip && n.data && n.data.trim().length >= 4) { node = n; break; }
      n = walker.nextNode();
    }
    if (!node) return false;
    const leading = node.data.length - node.data.trimStart().length;
    const start = Math.min(leading, Math.max(0, node.data.length - 4));
    const end = Math.min(node.data.length, start + Math.min(4, node.data.trim().length));
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const rect = range.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: rect.left + Math.min(3, Math.max(1, rect.width / 2)),
      clientY: rect.top + rect.height / 2,
    };
    rootEl.dispatchEvent(new PointerEvent('pointerdown', opts));
    document.dispatchEvent(new PointerEvent('pointerup', opts));
    return true;
  }, blockId);
  if (!ok) throw new Error(`openParagraphPopover: block ${blockId} text not found`);
  await page.waitForSelector('[data-selection-popover]', { timeout: 5000 });
  await sleep(180);
}

async function hoverParagraphAction(page, blockId, action) {
  if (!action) {
    await page.evaluate((id) => {
      const el = document.querySelector(`[data-source-block][data-block-id="${id}"]`);
      const sc = document.querySelector('[data-reader-scroll]');
      if (!el || !sc) return;
      const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 64;
      const r = el.getBoundingClientRect();
      const targetTop = tb + Math.max(84, Math.min(320, (sc.clientHeight - tb) * 0.36));
      sc.scrollTo({ top: Math.max(0, sc.scrollTop + (r.top - targetTop)), behavior: 'auto' });
    }, blockId);
    await sleep(600);
    await page.locator(`.reader-source[data-block-id="${blockId}"] .reader-prose`).first().hover();
    await sleep(450);
    return;
  }
  await openParagraphPopover(page, blockId);
  const pop = page.locator('[data-selection-popover]');
  if (action === 'highlight') {
    await pop.locator('[data-legacy-highlight]').click();
    await sleep(350);
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(150);
  } else if (action === 'note') {
    await pop.locator('[data-legacy-note-toggle]').click();
    await pop.locator('[data-legacy-note-input]').waitFor({ timeout: 4000 });
    await sleep(120);
  } else if (action === 'translate') {
    await pop.locator('[data-legacy-translate]').click();
    await page.waitForSelector('[data-selection-popover]', { state: 'detached', timeout: 4000 }).catch(() => {});
    await sleep(200);
  }
}

const FONT_EXPECT = {
  serif: 'Noto Serif',
  sans: 'Noto Sans',
  kai: 'LXGW WenKai',
  system: 'system-ui',
  lora: 'Lora',
  inter: 'Inter',
  instrument: 'Instrument Serif',
  mono: 'JetBrains Mono',
};

async function getToasts(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.toast')).map((t) => ({
      cls: t.className,
      role: t.getAttribute('role'),
      title: (t.querySelector('.toast-title')?.textContent || '').trim(),
      message: (t.querySelector('.toast-message')?.textContent || '').trim(),
      text: (t.textContent || '').trim(),
    })),
  );
}

async function dismissToasts(page) {
  for (let i = 0; i < 12; i += 1) {
    const n = await page.locator('.toast-close').count();
    if (!n) break;
    try {
      await page.locator('.toast-close').first().click({ timeout: 800 });
    } catch {
      /* ignore */
    }
    await sleep(240);
  }
  await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0, null, { timeout: 4000 }).catch(() => {});
}

async function waitLibraryReady(page) {
  await page.waitForSelector('.lib-page', { timeout: 25000 });
  await page.waitForFunction(
    () => !document.querySelector('.lib-page[aria-busy="true"]') && !!document.querySelector('.shelf-grid, .shelf-empty'),
    null,
    { timeout: 25000 },
  );
}

async function waitReaderReady(page) {
  await page.waitForSelector('[data-reader-scroll]', { timeout: 25000 });
  await page.waitForFunction(() => !document.querySelector('[data-reader-loading]'), null, { timeout: 25000 });
  await page.waitForSelector('[data-chapter-index]', { timeout: 15000 });
}

async function cardTitles(page) {
  const t = await page.locator('article.book-card .book-card-title').allInnerTexts();
  return t.map((s) => s.trim());
}

async function openBookFromLibrary(page, title) {
  // 封面在 hover 时会被 overlay（继续阅读 / 删除按钮）覆盖，因此点击卡片标题链接进入阅读
  const link = page.locator('article.book-card .book-card-title a').filter({ hasText: title }).first();
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await waitReaderReady(page);
}

async function dispatchVolumeKey(page, direction) {
  await page.evaluate((dir) => {
    window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: dir } }));
  }, direction);
}

async function shot(page, filename, { fullPage = false, toDocs = true } = {}) {
  if (!WANT_SCREENSHOTS) return;
  await page.evaluate(() => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())).catch(() => {});
  await sleep(150);
  const dir = toDocs ? SHOTS_DIR : TEMP_DIR;
  await fsp.mkdir(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, filename), fullPage });
  log(`   shot saved: ${toDocs ? 'docs/screenshots/' : ''}${filename}${fullPage ? ' (fullPage)' : ''}`);
}

async function openTocAndSelect(page, index) {
  await page.locator('[data-toolbar-action="toc"]').click();
  await page.waitForSelector('[data-toc-drawer]');
  await page.locator(`[data-toc-drawer] [data-toc-index="${index}"]`).click();
  await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
  await page.waitForSelector(`[data-chapter-index="${index}"]`, { timeout: 5000 });
}

function expectedPaths() {
  return { shots: SHOTS_DIR, temp: TEMP_DIR };
}

// ---------------------------------------------------------------------------
// 桌面端主流程
// ---------------------------------------------------------------------------
async function runDesktop(ctx, page, env) {
  const base = env.previewUrl;
  const mockBase = env.mockBaseUrl;

  // -------------------------------------------------------------------------
  // A1 首次使用：书库 3 本示例书
  // -------------------------------------------------------------------------
  await runStep('A1', '全新 profile 打开书库：3 本示例书、封面、0 数据、无错误', async (entry) => {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelectorAll('article.book-card').length === 3 && !document.querySelector('.lib-page[aria-busy="true"]'),
      null,
      { timeout: 30000 },
    );
    const titles = await cardTitles(page);
    recordCheck(entry, '书库显示 3 本示例书', titles.length === 3, titles.join(' / '));
    recordCheck(entry, '包含《慢读的艺术》', titles.includes('慢读的艺术'), titles.join(' / '));
    recordCheck(entry, '包含 The Lantern Library', titles.includes('The Lantern Library'), titles.join(' / '));
    recordCheck(entry, '包含《纸上星空》', titles.includes('纸上星空'), titles.join(' / '));

    const covers = await page.evaluate(() =>
      Array.from(document.querySelectorAll('article.book-card')).map((card) => {
        const cover = card.querySelector('.book-cover');
        const r = cover ? cover.getBoundingClientRect() : { width: 0, height: 0 };
        return {
          title: (card.querySelector('.book-card-title')?.textContent || '').trim(),
          w: Math.round(r.width),
          h: Math.round(r.height),
          role: cover?.getAttribute('role'),
          coverStyle: cover?.getAttribute('data-cover-style'),
          hasArt: !!cover && (cover.textContent || '').trim().length > 0,
        };
      }),
    );
    recordCheck(
      entry,
      '3 本书封面均正常渲染（2:3 比例、非空）',
      covers.length === 3 && covers.every((c) => c.w >= 90 && c.h >= 130 && c.hasArt && c.role === 'img'),
      covers.map((c) => `${c.title}:${c.w}x${c.h}#${c.coverStyle}`).join(', '),
    );

    const pulse = (await page.locator('.pulse-card').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    recordCheck(entry, '今日脉搏 4 张卡显示 0 / --（不造假）', pulse.length === 4 && pulse[0].includes('今日阅读') && pulse[1].includes('--') && pulse[2].includes('连续阅读') && pulse[3].includes('读完的书'), pulse.join(' || ').slice(0, 240));
    const bodyText = await page.evaluate(() => document.body.innerText);
    recordCheck(entry, '书库无 NaN/undefined/Infinity 文本', !/NaN|undefined|Infinity/.test(bodyText));
    const brand = await page.evaluate(() => ({
      title: document.title,
      lockup: (document.querySelector('.sidebar .brand-lockup')?.textContent || '').replace(/\s+/g, ' ').trim(),
      version: (document.querySelector('.sidebar-version')?.textContent || '').trim(),
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '',
    }));
    data.brand = brand;
    recordCheck(entry, `品牌为 Read I.N.G ${APP_VERSION}（title / 侧栏字标 / 版本行），页面可见文本无旧品牌 Readest`, brand.title.startsWith('Read I.N.G') && brand.lockup.startsWith('Read I.N.G') && brand.version === `Read I.N.G ${APP_VERSION} · 读懂每一页` && !/Readest/.test(bodyText), JSON.stringify(brand));
    const heroText = (await page.locator('.hero').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '无进度时 Hero 显示「开始阅读」而非虚假进度', heroText.includes('开始阅读') && heroText.includes('开始阅读'.length ? '翻开第一页' : ''), heroText.slice(0, 120));

    const db = await readDB(page);
    recordCheck(entry, 'IndexedDB：books=3，sessions/progress/annotations/translations 均为空', db.books.length === 3 && db.sessions.length === 0 && db.progress.length === 0 && db.annotations.length === 0 && db.translations.length === 0, `books=${db.books.length} sessions=${db.sessions.length} progress=${db.progress.length} ann=${db.annotations.length} trans=${db.translations.length}`);
    recordCheck(entry, 'settings.seeded=true（首次写入示例书标记）', db.settings[0]?.seeded === true, `seeded=${db.settings[0]?.seeded}`);
    const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    recordCheck(entry, '桌面书库无横向溢出', overflow.sw <= overflow.iw + 1, `${overflow.sw} <= ${overflow.iw}`);
    data.fresh = { titles, pulse, seeded: db.settings[0]?.seeded };
    await dismissToasts(page);
  });

  // -------------------------------------------------------------------------
  // A2 搜索 / 筛选 / 排序
  // -------------------------------------------------------------------------
  await runStep('A2', '搜索、筛选（全部/在读/未读/已读完）、排序与空态', async (entry) => {
    await page.fill('#library-search', 'Lantern');
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 1, null, { timeout: 4000 });
    let titles = await cardTitles(page);
    recordCheck(entry, '搜索 "Lantern" 命中 1 本', titles.length === 1 && titles[0] === 'The Lantern Library', titles.join(' / '));

    await page.fill('#library-search', '不存在的书名xyz');
    await page.waitForSelector('.shelf-noresult');
    const noResText = (await page.locator('.shelf-noresult').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '搜索无结果空态可读', noResText.includes('没有找到与') && (await page.locator('article.book-card').count()) === 0, noResText.slice(0, 80));

    await page.locator('.shelf-noresult button', { hasText: '清除搜索' }).click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3);
    const searchVal = await page.inputValue('#library-search');
    recordCheck(entry, '清除搜索恢复 3 本', searchVal === '' && (await cardTitles(page)).length === 3);

    const tab = (label) => page.locator('.shelf-tabs button').filter({ hasText: label });
    await tab('在读').click();
    await page.waitForSelector('.shelf-noresult');
    let t = (await page.locator('.shelf-noresult').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '筛选「在读」空态（0 本在读）', t.includes('还没有在读的书'), t.slice(0, 60));
    await tab('已读完').click();
    await sleep(150);
    t = (await page.locator('.shelf-noresult').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '筛选「已读完」空态（0 本已读完）', t.includes('还没有读完的书'), t.slice(0, 60));
    await tab('未读').click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3);
    recordCheck(entry, '筛选「未读」显示 3 本', (await page.locator('article.book-card').count()) === 3);
    await tab('全部').click();
    await sleep(150);
    recordCheck(entry, '筛选「全部」显示 3 本', (await page.locator('article.book-card').count()) === 3);

    const recentOrder = await cardTitles(page);
    await page.selectOption('select[aria-label="排序方式"]', 'title');
    await sleep(250);
    const titleOrder = await cardTitles(page);
    const expectedTitleOrder = recentOrder.slice().sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' }));
    recordCheck(entry, '排序「按书名」结果符合 zh-CN localeCompare', JSON.stringify(titleOrder) === JSON.stringify(expectedTitleOrder), titleOrder.join(' / '));
    await page.selectOption('select[aria-label="排序方式"]', 'added');
    await sleep(250);
    const addedOrder = await cardTitles(page);
    recordCheck(entry, '排序「最近添加」顺序正确（慢读→Lantern→纸上星空）', addedOrder.join('|') === ['慢读的艺术', 'The Lantern Library', '纸上星空'].join('|'), addedOrder.join(' / '));
    await page.selectOption('select[aria-label="排序方式"]', 'recent');
    await sleep(200);
    data.libraryFilters = { recentOrder, titleOrder, addedOrder };
  });

  // -------------------------------------------------------------------------
  // A3 导入 TXT / MD / EPUB / 损坏文件、格式角标、阅读、删除
  // -------------------------------------------------------------------------
  await runStep('A3', '导入夹具（TXT/MD/EPUB）、HTML 转义为纯文本、损坏文件提示、拖放蒙层、删除确认', async (entry) => {
    // 通过文件选择器一次导入 3 个夹具
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.btn-import').click()]);
    await chooser.setFiles([env.fixtures.txt.path, env.fixtures.md.path, env.fixtures.epub.path]);
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 6, null, { timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector('.lib-importing') && !document.querySelector('.btn-import[disabled]'), null, { timeout: 20000 });
    const titles = await cardTitles(page);
    recordCheck(entry, '导入后书架 6 本（3 示例 + TXT + MD + EPUB）', titles.length === 6, titles.join(' / '));
    recordCheck(entry, '三本导入书均出现', [env.fixtures.txt.title, env.fixtures.md.title, env.fixtures.epub.title].every((t) => titles.includes(t)), titles.join(' / '));

    const badges = {};
    for (const key of ['txt', 'md', 'epub']) {
      const f = env.fixtures[key];
      const card = page.locator('article.book-card', { hasText: f.title });
      badges[key] = (await card.locator('.book-format-badge').innerText()).trim();
    }
    recordCheck(entry, '格式角标正确（TXT / MD / EPUB）', badges.txt === 'TXT' && badges.md === 'MD' && badges.epub === 'EPUB', JSON.stringify(badges));

    const dbAfterImport = await readDB(page);
    const imported = dbAfterImport.books.filter((b) => !b.builtin && b.format !== 'sample');
    const formats = imported.map((b) => b.format).sort();
    const byFmt = Object.fromEntries(imported.map((b) => [b.format, b]));
    recordCheck(entry, 'DB 中导入书记录格式为 epub/md/txt', JSON.stringify(formats) === JSON.stringify(['epub', 'md', 'txt']), formats.join(','));
    recordCheck(
      entry,
      'EPUB 夹具包含 2 章 + 目录标题 + 元数据',
      byFmt.epub && byFmt.epub.chapters.length === 2 && byFmt.epub.chapters[0].title === '第一章 灯下' && byFmt.epub.chapters[1].title === '第二章 归途' && byFmt.epub.author === '测试作者',
      byFmt.epub ? `title=${byFmt.epub.title} chapters=${byFmt.epub.chapters.map((c) => c.title).join('/')} author=${byFmt.epub.author}` : 'missing',
    );
    recordCheck(entry, 'TXT 解析为 2 章（第一章/第二章）', byFmt.txt && byFmt.txt.chapters.length === 2 && byFmt.txt.chapters[0].title.includes('第一章'), byFmt.txt ? byFmt.txt.chapters.map((c) => c.title).join(' / ') : 'missing');
    recordCheck(entry, 'MD 解析为 1 章（# 山间笔记）', byFmt.md && byFmt.md.chapters.length === 1 && byFmt.md.chapters[0].title === '山间笔记', byFmt.md ? byFmt.md.chapters.map((c) => c.title).join(' / ') : 'missing');
    data.imports = {
      txt: { title: byFmt.txt?.title, chapters: byFmt.txt?.chapters.length, words: byFmt.txt?.totalWords },
      md: { title: byFmt.md?.title, chapters: byFmt.md?.chapters.length, words: byFmt.md?.totalWords },
      epub: { title: byFmt.epub?.title, chapters: byFmt.epub?.chapters.length, words: byFmt.epub?.totalWords, chapterTitles: byFmt.epub?.chapters.map((c) => c.title) },
    };

    // 打开 TXT：HTML 标签按纯文本显示
    await dismissToasts(page);
    await openBookFromLibrary(page, env.fixtures.txt.title);
    const h1Txt = (await page.locator('.reader-chapter-title').innerText()).trim();
    recordCheck(entry, 'TXT 可打开阅读，首章标题「第一章 清晨的纸页」', h1Txt === '第一章 清晨的纸页', h1Txt);
    const txtInfo = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll('[data-source-block]'));
      const b = blocks.find((x) => (x.textContent || '').includes('这不是加粗'));
      const prose = b?.querySelector('.reader-prose');
      return {
        found: !!b,
        text: prose ? prose.textContent : '',
        boldEls: prose ? prose.querySelectorAll('b, strong').length : -1,
        imgEls: prose ? prose.querySelectorAll('img').length : -1,
        chapterImgs: document.querySelectorAll('[data-reader-scroll] img').length,
      };
    });
    recordCheck(
      entry,
      'TXT 中 HTML 标签按纯文本显示（<b> 与 <img onerror> 未被解释）',
      txtInfo.found && txtInfo.text.includes('<b>这不是加粗</b>') && txtInfo.text.includes('<img src=x onerror=alert(1)>') && txtInfo.boldEls === 0 && txtInfo.imgEls === 0 && txtInfo.chapterImgs === 0,
      `found=${txtInfo.found} boldEls=${txtInfo.boldEls} imgEls=${txtInfo.imgEls} text=${txtInfo.text.slice(0, 70)}`,
    );
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    let tocCount = await page.locator('[data-toc-drawer] [data-toc-index]').count();
    recordCheck(entry, 'TXT 目录 2 章', tocCount === 2, `count=${tocCount}`);
    await page.locator('[data-toc-drawer] [data-toc-index="1"]').click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 夜里的灯', null, { timeout: 4000 });
    recordCheck(entry, 'TXT 目录切到第二章', true, '第二章 夜里的灯');
    await page.locator('[data-toolbar-action="back"]').click();
    await waitLibraryReady(page);

    // 打开 MD
    await openBookFromLibrary(page, env.fixtures.md.title);
    const mdInfo = await page.evaluate(() => ({
      h1: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
      strong: document.querySelectorAll('[data-reader-scroll] strong').length,
      quote: document.querySelectorAll('[data-reader-scroll] [data-block-type="quote"]').length,
      listItems: document.querySelectorAll('[data-reader-scroll] [data-block-type="list-item"]').length,
      headings: document.querySelectorAll('[data-reader-scroll] [data-block-type="heading"]').length,
      text: (document.querySelector('.reader-blocks')?.textContent || '').slice(0, 200),
    }));
    recordCheck(entry, 'MD 可打开阅读，标题「山间笔记」', mdInfo.h1 === '山间笔记', mdInfo.h1);
    recordCheck(entry, 'MD 渲染加粗/引用/列表/小节标题', mdInfo.strong >= 2 && mdInfo.quote >= 1 && mdInfo.listItems >= 2 && mdInfo.headings >= 2, JSON.stringify({ strong: mdInfo.strong, quote: mdInfo.quote, list: mdInfo.listItems, headings: mdInfo.headings }));
    await page.locator('[data-toolbar-action="back"]').click();
    await waitLibraryReady(page);

    // 打开 EPUB
    await openBookFromLibrary(page, env.fixtures.epub.title);
    const epubH1 = (await page.locator('.reader-chapter-title').innerText()).trim();
    recordCheck(entry, 'EPUB 可打开阅读，第一章标题「第一章 灯下」', epubH1 === '第一章 灯下', epubH1);
    const epubBody1 = await page.locator('.reader-blocks').innerText();
    recordCheck(entry, 'EPUB 第一章正文渲染', epubBody1.includes('港口的夜雾漫过石阶'), epubBody1.slice(0, 50).replace(/\s+/g, ' '));
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    const epubToc = await page.locator('[data-toc-drawer] [data-toc-index]').allInnerTexts();
    recordCheck(entry, 'EPUB 目录 2 章（第一章 灯下 / 第二章 归途）', epubToc.length === 2 && epubToc[0].includes('第一章 灯下') && epubToc[1].includes('第二章 归途'), epubToc.map((s) => s.replace(/\s+/g, ' ')).join(' | '));
    await page.locator('[data-toc-drawer] [data-toc-index="1"]').click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 归途', null, { timeout: 4000 });
    const epubBody2 = await page.locator('.reader-blocks').innerText();
    recordCheck(entry, 'EPUB 第二章正文渲染', epubBody2.includes('渡口的灯还亮着'), epubBody2.slice(0, 40).replace(/\s+/g, ' '));
    await page.locator('[data-toolbar-action="back"]').click();
    await waitLibraryReady(page);
    await dismissToasts(page);

    // 损坏文件
    const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.btn-import').click()]);
    await chooser2.setFiles([env.fixtures.corrupt.path]);
    const errToast = await waitFor(
      async () => {
        const t = await getToasts(page);
        return t.find((x) => x.role === 'alert') || null;
      },
      { timeout: 8000, label: 'corrupt-file-toast' },
    );
    recordCheck(entry, '导入损坏 EPUB 显示可读错误 toast（非崩溃）', errToast.title.includes('未导入「损坏的书.epub」') && /未能解析该 EPUB/.test(errToast.message), `${errToast.title} | ${errToast.message}`);
    recordCheck(entry, '损坏文件未入架（仍 6 本）', (await page.locator('article.book-card').count()) === 6 && (await readDB(page)).books.length === 6);
    await dismissToasts(page);

    // 拖放蒙层（合成 DragEvent 仅用于检查蒙层；真实文件导入已由 filechooser 验证）
    const dragRes = await page.evaluate(async () => {
      const target = document.querySelector('.lib-page');
      const dt = new DataTransfer();
      dt.items.add(new File(['拖放测试'], 'drag-test.txt', { type: 'text/plain' }));
      target.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await new Promise((r) => setTimeout(r, 200));
      const overlay = document.querySelector('.lib-drop');
      const visible = !!overlay;
      const text = overlay ? overlay.textContent.replace(/\s+/g, ' ').trim() : '';
      const dt2 = new DataTransfer();
      dt2.items.add(new File(['x'], 'x.txt', { type: 'text/plain' }));
      target.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: dt2 }));
      await new Promise((r) => setTimeout(r, 200));
      return { visible, text, gone: !document.querySelector('.lib-drop') };
    });
    recordCheck(entry, '拖放蒙层列出六种格式与 .htm 扩展名，离开后消失', dragRes.visible && dragRes.text.includes('松开以导入 EPUB / TXT / Markdown / HTML / FB2 / CBZ') && dragRes.text.includes('.htm ·') && dragRes.gone, JSON.stringify(dragRes));

    // library-import.png：含 6 本书的书架截图
    await dismissToasts(page);
    await page.evaluate(() => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())).catch(() => {});
    await page.locator('#shelf-title').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -110));
    await sleep(500);
    await shot(page, 'library-import.png');

    // 删除导入书：取消 → 保留；确认 → 移除
    const mdCard = page.locator('article.book-card', { hasText: env.fixtures.md.title });
    await mdCard.hover();
    await mdCard.locator('.book-card-del').click();
    await page.waitForSelector('.modal');
    const modalText = (await page.locator('.modal').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '删除导入书弹出确认对话框（含后果说明）', modalText.includes(`删除《${env.fixtures.md.title}》`) && modalText.includes('无法撤销') && modalText.includes('译文缓存'), modalText.slice(0, 90));
    await page.locator('.modal .btn-secondary').click();
    await page.waitForSelector('.modal', { state: 'detached' });
    recordCheck(entry, '取消删除后仍 6 本', (await page.locator('article.book-card').count()) === 6 && (await readDB(page)).books.length === 6);
    await mdCard.hover();
    await mdCard.locator('.book-card-del').click();
    await page.waitForSelector('.modal');
    await page.locator('[data-confirm-action]').click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 5, null, { timeout: 6000 });
    await page.waitForSelector('.modal', { state: 'detached' });
    const dbAfterDel = await readDB(page);
    recordCheck(entry, '确认删除后书架 5 本且 DB 同步移除', (await page.locator('article.book-card').count()) === 5 && dbAfterDel.books.length === 5 && !dbAfterDel.books.some((b) => b.title === env.fixtures.md.title));
    await dismissToasts(page);
  });

  // -------------------------------------------------------------------------
  // A3b v1.0.2：TXT 编码自动识别验收（GBK / GB18030 真实字节；UTF-8 回归已在 A3 覆盖）
  // -------------------------------------------------------------------------
  await runStep('A3b', 'TXT 编码验收（v1.0.2）：导入真实 GBK 字节 TXT「gbk旧信.txt」→ 成功 toast、书架出现并带 TXT 角标、点击封面进入阅读器、章节标题与正文为正确中文（非乱码/非问号）、目录 2 章可切章；随后删除该书恢复状态', async (entry) => {
    await dismissToasts(page);
    const gbk = env.fixtures.gbk;
    const [chooserGbk] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.btn-import').click()]);
    await chooserGbk.setFiles([gbk.path]);
    const okToast = await waitFor(
      async () => {
        const tt = await getToasts(page);
        return tt.find((x) => x.role !== 'alert' && x.title.includes('导入成功') && x.message.includes(`《${gbk.title}》已加入书架`)) || null;
      },
      { timeout: 12000, label: 'gbk-import-toast' },
    );
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 6, null, { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.lib-importing') && !document.querySelector('.btn-import[disabled]'), null, { timeout: 20000 });
    const titles = await cardTitles(page);
    const alertToasts = (await getToasts(page)).filter((t) => t.role === 'alert');
    recordCheck(entry, '导入真实 GBK 字节 TXT 成功：toast「导入成功 / 《gbk旧信》已加入书架」（无错误 alert）、书架 6 本且出现《gbk旧信》', !!okToast && titles.length === 6 && titles.includes(gbk.title) && alertToasts.length === 0, `toast="${okToast?.title} | ${okToast?.message}" titles=${titles.join(' / ')}`);

    const badge = (await page.locator('article.book-card', { hasText: gbk.title }).locator('.book-format-badge').innerText()).trim();
    const dbGbk = await readDB(page);
    const gbkBook = dbGbk.books.find((b) => b.title === gbk.title);
    recordCheck(
      entry,
      'GBK TXT 入库解析正确：格式 TXT / 语言 zh / 2 章「第一章 旧信」「第二章 归航」/ 正文「雨落在码头上。」「她找到了那封信。」，无替换符 � / 乱码问号',
      badge === 'TXT' && !!gbkBook && gbkBook.format === 'txt' && gbkBook.language === 'zh' && gbkBook.chapters.length === 2 && gbkBook.chapters[0].title === '第一章 旧信' && gbkBook.chapters[1].title === '第二章 归航' && gbkBook.chapters[0].blocks[0]?.text === '雨落在码头上。' && gbkBook.chapters[1].blocks[0]?.text === '她找到了那封信。' && !/[?\uFFFD]/.test(JSON.stringify(gbkBook.chapters)),
      gbkBook ? JSON.stringify({ badge, format: gbkBook.format, language: gbkBook.language, chapters: gbkBook.chapters.map((c) => ({ title: c.title, blocks: c.blocks.map((b) => b.text) })), words: gbkBook.totalWords }) : 'missing',
    );
    await dismissToasts(page);

    // 点击封面中心进入阅读器（与 B5 相同的封面中心点击路径）
    const gbkCard0 = page.locator('article.book-card', { hasText: gbk.title }).first();
    await gbkCard0.scrollIntoViewIfNeeded();
    await sleep(450);
    const gbkCoverBox = await gbkCard0.locator('.book-card-cover').boundingBox();
    await page.mouse.click(gbkCoverBox.x + gbkCoverBox.width / 2, gbkCoverBox.y + gbkCoverBox.height / 2);
    await waitReaderReady(page);
    await sleep(300);
    const h1 = (await page.locator('.reader-chapter-title').innerText()).trim();
    const body1 = (await page.locator('.reader-blocks').innerText()).replace(/\s+/g, ' ').trim();
    const langInfo = await page.evaluate(() => ({ chapter: document.querySelector('.reader-chapter')?.getAttribute('lang'), root: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-lang') }));
    recordCheck(entry, '点击《gbk旧信》封面中心进入阅读器：首章标题「第一章 旧信」、正文「雨落在码头上。」为正确中文（无乱码/无问号、无替换符），语言为 zh', h1 === '第一章 旧信' && body1.includes('雨落在码头上。') && !/[?\uFFFD]/.test(body1) && body1.length <= 40 && langInfo.chapter === 'zh-CN' && langInfo.root === 'zh', JSON.stringify({ h1, body1: body1.slice(0, 60), langInfo }));

    // 目录切章
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    const toc = (await page.locator('[data-toc-drawer] [data-toc-index]').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    await page.locator('[data-toc-drawer] [data-toc-index="1"]').click();
    await page.waitForFunction(() => (document.querySelector('.reader-chapter-title')?.textContent || '').trim() === '第二章 归航', null, { timeout: 5000 });
    await sleep(300);
    const h2 = (await page.locator('.reader-chapter-title').innerText()).trim();
    const body2 = (await page.locator('.reader-blocks').innerText()).replace(/\s+/g, ' ').trim();
    recordCheck(entry, 'GBK TXT 目录 2 章（第一章 旧信 / 第二章 归航）并可切换到第二章：标题与正文「她找到了那封信。」为正确中文（无乱码/无问号）', toc.length === 2 && toc[0].includes('第一章 旧信') && toc[1].includes('第二章 归航') && h2 === '第二章 归航' && body2.includes('她找到了那封信。') && !/[?\uFFFD]/.test(body2), `toc=${toc.join(' | ')} body2=${body2.slice(0, 60)}`);
    data.gbkTxt = { title: gbk.title, chapters: gbkBook?.chapters.map((c) => c.title), words: gbkBook?.totalWords, h1, h2, body1, body2, toc };

    // 返回书库并删除 GBK 夹具书，恢复 5 本状态（A4 依赖）
    await page.locator('[data-toolbar-action="back"]').click();
    await waitLibraryReady(page);
    await dismissToasts(page);
    const gbkCard = page.locator('article.book-card', { hasText: gbk.title });
    await gbkCard.scrollIntoViewIfNeeded();
    await gbkCard.hover();
    await gbkCard.locator('.book-card-del').click();
    await page.waitForSelector('.modal');
    await page.locator('[data-confirm-action]').click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 5, null, { timeout: 8000 });
    await page.waitForSelector('.modal', { state: 'detached' });
    await dismissToasts(page);
  });

  // -------------------------------------------------------------------------
  // A4 删除示例书 → 空状态 → 恢复示例书
  // -------------------------------------------------------------------------
  await runStep('A4', '删除全部书籍 → 空书架状态 → 恢复示例书恢复 3 本', async (entry) => {
    const deleteCard = async (title, expectedSample) => {
      const card = page.locator('article.book-card', { hasText: title });
      await card.scrollIntoViewIfNeeded();
      await card.hover();
      await card.locator('.book-card-del').click();
      await page.waitForSelector('.modal');
      const txt = (await page.locator('.modal').innerText()).replace(/\s+/g, ' ');
      if (expectedSample) {
        recordCheck(entry, `删除示例书《${title}》确认文案说明可恢复`, txt.includes('内置示例书') && txt.includes('恢复示例书'), txt.slice(0, 60));
      }
      const before = await page.locator('article.book-card').count();
      await page.locator('[data-confirm-action]').click();
      await page.waitForFunction((n) => document.querySelectorAll('article.book-card').length === n - 1, before, { timeout: 8000 });
      await page.waitForSelector('.modal', { state: 'detached' });
      await dismissToasts(page);
    };
    await deleteCard('慢读的艺术', true);
    await deleteCard('The Lantern Library', true);
    await deleteCard('纸上星空', true);
    const remain = await cardTitles(page);
    recordCheck(entry, '删除 3 本示例书后剩余 2 本导入书', remain.length === 2 && remain.includes(env.fixtures.txt.title) && remain.includes(env.fixtures.epub.title), remain.join(' / '));

    await deleteCard(env.fixtures.txt.title, false);
    await deleteCard(env.fixtures.epub.title, false);
    await page.waitForSelector('.shelf-empty', { timeout: 5000 });
    const emptyText = (await page.locator('.shelf-empty').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '书架为空时显示空状态「书架还是空的」+ 导入 + 恢复示例书，且空态文案使用新品牌 Read I.N.G', emptyText.includes('书架还是空的') && emptyText.includes('恢复示例书') && emptyText.includes('导入书籍') && emptyText.includes('欢迎来到 Read I.N.G') && !/Readest/.test(emptyText), emptyText.slice(0, 100));
    const dbEmpty = await readDB(page);
    recordCheck(entry, 'DB books=0（sessions 历史保留但为 0）', dbEmpty.books.length === 0 && dbEmpty.sessions.length === 0, `books=${dbEmpty.books.length} sessions=${dbEmpty.sessions.length}`);

    await page.getByRole('button', { name: '恢复示例书' }).click();
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 12000 });
    const restored = await cardTitles(page);
    recordCheck(entry, '恢复示例书恢复 3 本且标题正确', restored.length === 3 && ['慢读的艺术', 'The Lantern Library', '纸上星空'].every((t) => restored.includes(t)), restored.join(' / '));
    const dbRestored = await readDB(page);
    recordCheck(entry, '恢复后 DB 中 3 本示例书 builtin=true', dbRestored.books.length === 3 && dbRestored.books.every((b) => b.builtin), dbRestored.books.map((b) => `${b.id}:${b.builtin}`).join(','));
    await dismissToasts(page);
  });

  // -------------------------------------------------------------------------
  // B 准备：空闲阈值调为 30s（用于 B7 真实空闲自动暂停）
  // -------------------------------------------------------------------------
  await runStep('B-prep', '在 /settings 将空闲自动暂停阈值设为 30 秒并验证刷新后持久化', async (entry) => {
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await dismissToasts(page);
    const before = await page.inputValue('#set-idle');
    await page.fill('#set-idle', '30');
    await page.locator('button', { hasText: '保存偏好' }).click();
    await waitFor(async () => {
      const tt = await getToasts(page);
      return tt.some((t) => t.title.includes('偏好已保存') || t.message.includes('空闲暂停 30 秒'));
    }, { timeout: 6000, label: 'save-prefs-toast' });
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    const after = await page.inputValue('#set-idle');
    const db = await readDB(page);
    recordCheck(entry, '空闲阈值 30 秒保存成功并刷新后保持', before === '90' && after === '30' && db.settings[0]?.idleTimeoutSeconds === 30, `before=${before} after=${after} db=${db.settings[0]?.idleTimeoutSeconds}`);
    await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
    await waitLibraryReady(page);
    await dismissToasts(page);
  });

  // -------------------------------------------------------------------------
  // B5 阅读器与排版（主题/字体/字号/行距/版心）+ 目录 + 持久化
  // -------------------------------------------------------------------------
  await runStep('B5', '书架封面点击进入阅读器（回归）+ 阅读器无底部计时 HUD + 首章排版 + 目录切章、Aa 抽屉主题/字体/字号/行距/版心，刷新后持久化', async (entry) => {
    // ---- 书架封面点击回归（v1.0.1 修复：hover 后 overlay 不再拦截 pointer-events，点击封面中心应进入阅读页）----
    const slowCard = page.locator('article.book-card').filter({ has: page.locator('.book-card-title a', { hasText: '慢读的艺术' }) }).first();
    await slowCard.scrollIntoViewIfNeeded();
    await sleep(600);
    const shelfInfo = await slowCard.evaluate((card) => {
      const cover = card.querySelector('.book-card-cover');
      const link = card.querySelector('.book-card-cover-link');
      const r = cover.getBoundingClientRect();
      return {
        title: (card.querySelector('.book-card-title')?.textContent || '').trim(),
        author: (card.querySelector('.book-card-author')?.textContent || '').trim(),
        cover: { x: r.x, y: r.y, w: r.width, h: r.height },
        coverLinkLabel: link?.getAttribute('aria-label') || '',
        badge: (card.querySelector('.book-format-badge')?.textContent || '').trim(),
      };
    });
    recordCheck(entry, '书架卡片：封面、书名、作者与格式角标正常显示', shelfInfo.title === '慢读的艺术' && shelfInfo.author.length > 0 && shelfInfo.cover.w > 90 && shelfInfo.cover.h > 130 && shelfInfo.badge === '示例', JSON.stringify({ title: shelfInfo.title, author: shelfInfo.author, cover: `${Math.round(shelfInfo.cover.w)}x${Math.round(shelfInfo.cover.h)}`, badge: shelfInfo.badge }));

    // 悬停卡片：overlay 淡入但不拦截指针；「开始/继续阅读」按钮与删除按钮自身可点
    const cx = Math.round(shelfInfo.cover.x + shelfInfo.cover.w / 2);
    const cy = Math.round(shelfInfo.cover.y + shelfInfo.cover.h * 0.38);
    await page.mouse.move(cx, cy);
    await sleep(500);
    const overlayState = await slowCard.evaluate((card) => {
      const ov = card.querySelector('.book-card-overlay');
      const read = card.querySelector('.book-card-read');
      const del = card.querySelector('.book-card-del');
      const cs = (el) => getComputedStyle(el);
      const rr = read.getBoundingClientRect();
      const dr = del.getBoundingClientRect();
      return {
        ovOpacity: Number(cs(ov).opacity).toFixed(2),
        ovPointer: cs(ov).pointerEvents,
        readPointer: cs(read).pointerEvents,
        readBox: `${Math.round(rr.width)}x${Math.round(rr.height)}`,
        readText: (read.textContent || '').trim(),
        delPointer: cs(del).pointerEvents,
        delBox: `${Math.round(dr.width)}x${Math.round(dr.height)}`,
      };
    });
    recordCheck(entry, 'hover 书卡：overlay 淡入但不拦截指针，阅读按钮与删除按钮自身可点', parseFloat(overlayState.ovOpacity) > 0.9 && overlayState.ovPointer === 'none' && overlayState.readPointer === 'auto' && overlayState.delPointer === 'auto' && overlayState.readText.length > 0 && parseFloat(overlayState.readBox) > 40 && parseFloat(overlayState.delBox) > 20, JSON.stringify(overlayState));
    // 鼠标位于封面中心（非按钮、非角标）时记录命中元素，再真实点击该点
    const hit = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return { tag: el?.tagName || '', cls: String(el?.className || '').slice(0, 50), inOverlay: !!el?.closest('.book-card-overlay'), inActionBtn: !!el?.closest('.book-card-read, .book-card-del, .book-format-badge'), linkLabel: el?.closest('a')?.getAttribute('aria-label') || '' };
    }, [cx, cy]);
    const overlayRectInfo = await slowCard.evaluate((card, [x, y]) => {
      const read = card.querySelector('.book-card-read').getBoundingClientRect();
      const del = card.querySelector('.book-card-del').getBoundingClientRect();
      const badge = card.querySelector('.book-format-badge').getBoundingClientRect();
      const inRect = (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      return { hitsRead: inRect(read), hitsDel: inRect(del), hitsBadge: inRect(badge) };
    }, [cx, cy]);
    recordCheck(entry, '点击点位于封面中心区域并命中封面链接（避开「阅读」按钮 / 删除按钮 / 格式角标 / overlay）', hit.linkLabel === '阅读《慢读的艺术》' && !hit.inOverlay && !hit.inActionBtn && !overlayRectInfo.hitsRead && !overlayRectInfo.hitsDel && !overlayRectInfo.hitsBadge, JSON.stringify({ hit, overlayRectInfo }));
    await page.mouse.click(cx, cy);
    await page.waitForFunction(() => location.hash.startsWith('#/read/sample-slow-reading'), null, { timeout: 8000 });
    await waitReaderReady(page);
    const hashAfterCoverClick = await page.evaluate(() => location.hash);
    const h1 = (await page.locator('.reader-chapter-title').innerText()).trim();
    recordCheck(entry, '鼠标点击封面中心 → 进入 #/read/sample-slow-reading 且正文加载', hashAfterCoverClick === '#/read/sample-slow-reading' && h1.length > 0 && (await page.locator('[data-source-block]').count()) > 3, `hash=${hashAfterCoverClick} h1=${h1} blocks=${await page.locator('[data-source-block]').count()}`);

    // ---- v1.0.1：阅读器底部计时 HUD 已整体移除（无计时条 / 暂停按钮 / 任何底部固定悬浮控件）----
    const noHudChrome = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '阅读器无 .reading-hud / [data-reading-hud] / 暂停按钮 / 底部固定计时控件，底部可视区域无遮挡', chromeOk(noHudChrome), chromeBrief(noHudChrome));
    data.noHud = { desktop: noHudChrome };

    const db0 = await readDB(page);
    const slowBook = db0.books.find((b) => b.id === 'sample-slow-reading');
    data.booksMeta = { slow: { title: slowBook.title, chapters: slowBook.chapters.map((c) => ({ title: c.title, words: c.wordCount, blocks: c.blocks.length })), totalWords: slowBook.totalWords } };
    recordCheck(entry, '首章标题正确并显示「第 1 章」眉题', h1 === slowBook.chapters[0].title && (await page.locator('.reader-eyebrow').innerText()).includes('第 1 章'), h1);
    // 读取当前正文计算样式（主题 / 字体 / 字号 / 字重 / 行距 / 字间距 / 段间距 / 缩进 / 对齐 / 版心）
    const readTypo = () =>
      page.evaluate(() => {
        const root = document.querySelector('[data-reader-root]');
        const prose = document.querySelector('.reader-prose');
        const cs = getComputedStyle(prose);
        const blocks = document.querySelector('.reader-blocks');
        const col = document.querySelector('.reader-column');
        return {
          theme: root.getAttribute('data-reader-theme'),
          fontAttr: root.getAttribute('data-reader-font'),
          alignAttr: root.getAttribute('data-reader-align'),
          indentAttr: root.getAttribute('data-reader-indent'),
          langAttr: root.getAttribute('data-reader-lang'),
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          lineHeight: cs.lineHeight,
          lhRatio: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize),
          letterSpacing: cs.letterSpacing,
          textAlign: cs.textAlign,
          textIndent: cs.textIndent,
          fontFamily: cs.fontFamily,
          rowGap: getComputedStyle(blocks).rowGap,
          colMax: getComputedStyle(col).maxWidth,
          colVar: root.style.getPropertyValue('--reader-content-width').trim(),
          paras: document.querySelectorAll('[data-source-block][data-block-type="paragraph"]').length,
          textLen: (blocks?.textContent || '').length,
          firstParaLen: (prose?.textContent || '').length,
          drawerOpen: !!document.querySelector('[data-appearance-drawer]'),
        };
      });
    const near = (a, b, tol) => Math.abs(parseFloat(a) - b) <= tol;
    const isZeroSpacing = (s) => s === 'normal' || near(s, 0, 0.01);
    const initial = await readTypo();
    recordCheck(
      entry,
      '默认排版：纸感 / serif / 19px / 行距 1.9 / 字重 400 / 字间距 0 / 段间距 1.25 / 首行缩进关 / 两端对齐 / 版心 720px',
      initial.theme === 'paper' && initial.fontAttr === 'serif' && initial.fontSize === '19px' && Math.abs(initial.lhRatio - 1.9) < 0.03 && /Noto Serif/.test(initial.fontFamily) && initial.fontWeight === '400' && isZeroSpacing(initial.letterSpacing) && near(initial.rowGap, 19 * 1.25, 0.35) && initial.textAlign === 'justify' && initial.alignAttr === 'justify' && initial.indentAttr === 'off' && near(initial.textIndent, 0, 0.2) && initial.colMax === '784px' && initial.colVar === '720px' && initial.paras === slowBook.chapters[0].blocks.length && initial.firstParaLen > 80 && initial.textLen > 800,
      JSON.stringify(initial),
    );
    // 中文书：正文 lang="zh-CN"（英文书 lang="en" 在 C 段验证），无 hyphens auto 规则
    const zhLang = await page.evaluate(() => ({
      rootLang: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-lang'),
      proseLang: document.querySelector('.reader-prose')?.getAttribute('lang'),
      chapterLang: document.querySelector('.reader-chapter')?.getAttribute('lang'),
    }));
    recordCheck(entry, '中文书：data-reader-lang="zh"、正文容器 lang="zh-CN"', zhLang.rootLang === 'zh' && zhLang.proseLang === 'zh-CN' && zhLang.chapterLang === 'zh-CN', JSON.stringify(zhLang));

    // 目录切章
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    const tocItems = await page.locator('[data-toc-drawer] [data-toc-index]').count();
    recordCheck(entry, '目录列出 6 章', tocItems === 6, `count=${tocItems}`);
    await page.locator('[data-toc-drawer] [data-toc-index="1"]').click();
    await page.waitForSelector('[data-chapter-index="1"]', { timeout: 5000 });
    const h1b = (await page.locator('.reader-chapter-title').innerText()).trim();
    recordCheck(entry, '目录点击第 2 章切换成功且抽屉关闭', h1b === slowBook.chapters[1].title && (await page.locator('[data-toc-drawer]').count()) === 0, h1b);
    await openTocAndSelect(page, 0);
    recordCheck(entry, '目录切回第 1 章', (await page.locator('.reader-chapter-title').innerText()).trim() === slowBook.chapters[0].title);
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
    recordCheck(entry, 'Esc 关闭目录抽屉', true);

    // Aa 抽屉
    await page.locator('[data-toolbar-action="appearance"]').click();
    await page.waitForSelector('[data-appearance-drawer]');
    const readRootBg = () => page.evaluate(() => ({ attr: document.querySelector('[data-reader-root]').getAttribute('data-reader-theme'), bg: getComputedStyle(document.querySelector('[data-reader-root]')).backgroundColor }));
    await page.locator('[data-theme-option="sepia"]').click();
    await sleep(700);
    const sepia = await readRootBg();
    recordCheck(entry, '主题切换为护眼 sepia（#F2E4C9）', sepia.attr === 'sepia' && sepia.bg === 'rgb(242, 228, 201)', JSON.stringify(sepia));
    await page.locator('[data-theme-option="dark"]').click();
    await sleep(700);
    const dark = await readRootBg();
    recordCheck(entry, '主题切换为夜间 dark（#15171A）', dark.attr === 'dark' && dark.bg === 'rgb(21, 23, 26)', JSON.stringify(dark));
    // —— 8 个字体选项（v1.0.1 扩展）——
    const fontOpts = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-appearance-drawer] [data-font-option]')).map((b) => ({
        id: b.getAttribute('data-font-option'),
        checked: b.getAttribute('aria-checked'),
        text: (b.querySelector('.reader-font-name')?.textContent || b.textContent || '').replace(/\s+/g, ' ').trim(),
        label: b.getAttribute('aria-label') || '',
      })),
    );
    const fontIds = fontOpts.map((f) => f.id);
    const fontNames = fontOpts.map((f) => f.text);
    recordCheck(
      entry,
      'Aa 字体选项共 8 个：思源宋体 / 思源黑体 / 霞鹜文楷 / 系统默认 / Lora / Inter / Instrument / JetBrains Mono',
      fontOpts.length === 8 && ['serif', 'sans', 'kai', 'system', 'lora', 'inter', 'instrument', 'mono'].every((id) => fontIds.includes(id)) && ['思源宋体', '思源黑体', '霞鹜文楷', '系统默认', 'Lora', 'Inter', 'Instrument', 'JetBrains Mono'].every((n) => fontNames.some((t) => t.includes(n))),
      fontOpts.map((f) => `${f.id}:${f.text}`).join(' | '),
    );

    await page.locator('[data-theme-option="paper"]').click();
    await sleep(100);
    await page.locator('[data-font-option="sans"]').click();
    await page.locator('[data-step="font-plus"]').click();
    await page.locator('[data-step="font-plus"]').click();
    await page.locator('[data-step="line-plus"]').click();
    await page.locator('[data-step="width-minus"]').click();
    await sleep(200);
    const vals = await page.evaluate(() => ({
      fontSize: document.querySelector('[data-pref-value="fontSize"]').textContent.trim(),
      lineHeight: document.querySelector('[data-pref-value="lineHeight"]').textContent.trim(),
      contentWidth: document.querySelector('[data-pref-value="contentWidth"]').textContent.trim(),
      fontChecked: document.querySelector('[data-font-option="sans"]').getAttribute('aria-checked'),
    }));
    recordCheck(entry, 'Aa 抽屉可调字号/行距/版心（21px / 2.0 / 700px / sans）', vals.fontSize === '21 px' && vals.lineHeight === '2.0' && vals.contentWidth === '700 px' && vals.fontChecked === 'true', JSON.stringify(vals));

    // —— 字重 600 ——
    await page.locator('[data-appearance-drawer] [data-weight-option="600"]').click();
    await sleep(180);
    const afterWeight = await page.evaluate(() => ({
      output: document.querySelector('[data-pref-value="fontWeight"]')?.textContent.trim(),
      checked: document.querySelector('[data-weight-option="600"]')?.getAttribute('aria-checked'),
      computed: getComputedStyle(document.querySelector('.reader-prose')).fontWeight,
    }));
    recordCheck(entry, '字重切换为 600：抽屉输出、radio 选中态与正文 computed font-weight 均生效', afterWeight.output === '600' && afterWeight.checked === 'true' && afterWeight.computed === '600', JSON.stringify(afterWeight));

    // —— 字间距 0.06em ——
    await setRangeValue(page, '[data-appearance-drawer] [data-range="letterSpacing"]', 0.06);
    await sleep(450);
    const afterLS = await page.evaluate(() => ({
      output: document.querySelector('[data-pref-value="letterSpacing"]')?.textContent.trim(),
      computed: getComputedStyle(document.querySelector('.reader-prose')).letterSpacing,
      varEm: document.querySelector('[data-reader-root]').style.getPropertyValue('--reader-letter-spacing').trim(),
    }));
    recordCheck(entry, '字间距设为 0.06em：抽屉输出 0.06 em，正文 computed letter-spacing ≈ 1.26px（21px × 0.06）', afterLS.output === '0.06 em' && afterLS.varEm === '0.06em' && near(afterLS.computed, 21 * 0.06, 0.03), JSON.stringify(afterLS));

    // —— 段间距 1.8em ——
    await setRangeValue(page, '[data-appearance-drawer] [data-range="paragraphSpacing"]', 1.8);
    await sleep(450);
    const afterPS = await page.evaluate(() => ({
      output: document.querySelector('[data-pref-value="paragraphSpacing"]')?.textContent.trim(),
      rowGap: getComputedStyle(document.querySelector('.reader-blocks')).rowGap,
      varVal: document.querySelector('[data-reader-root]').style.getPropertyValue('--reader-paragraph-spacing').trim(),
    }));
    recordCheck(entry, '段间距设为 1.8em：抽屉输出 1.80 em，段落容器 gap ≈ 37.8px（21px × 1.8）', afterPS.output === '1.80 em' && afterPS.varVal === '1.8' && near(afterPS.rowGap, 21 * 1.8, 0.5), JSON.stringify(afterPS));

    // —— 首行缩进开关 ——
    const indentBefore = await page.locator('[data-indent-toggle]').getAttribute('aria-checked');
    if (indentBefore !== 'true') await page.locator('[data-indent-toggle]').click();
    await sleep(220);
    const afterIndent = await page.evaluate(() => ({
      checked: document.querySelector('[data-indent-toggle]')?.getAttribute('aria-checked'),
      attr: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-indent'),
      textIndent: getComputedStyle(document.querySelector('.reader-prose--paragraph')).textIndent,
      dropCapHidden: !document.querySelector('.reader-dropcap'),
    }));
    recordCheck(entry, '首行缩进开启：aria-checked=true、data-reader-indent=on、正文 text-indent = 2em（42px，21px 字号）', afterIndent.checked === 'true' && afterIndent.attr === 'on' && near(afterIndent.textIndent, 42, 0.6), JSON.stringify(afterIndent));

    // —— 对齐方式：左对齐 ↔ 两端对齐 ——
    await page.locator('[data-align-option="left"]').click();
    await sleep(200);
    const alignLeft = await page.evaluate(() => ({ attr: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-align'), computed: getComputedStyle(document.querySelector('.reader-prose')).textAlign, checked: document.querySelector('[data-align-option="left"]')?.getAttribute('aria-checked') }));
    await page.locator('[data-align-option="justify"]').click();
    await sleep(200);
    const alignJustify = await page.evaluate(() => ({ attr: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-align'), computed: getComputedStyle(document.querySelector('.reader-prose')).textAlign, checked: document.querySelector('[data-align-option="justify"]')?.getAttribute('aria-checked') }));
    recordCheck(entry, '对齐方式可切：左对齐 → data-reader-align=left / text-align:left；两端对齐 → justify / text-align:justify', alignLeft.attr === 'left' && alignLeft.computed === 'left' && alignLeft.checked === 'true' && alignJustify.attr === 'justify' && alignJustify.computed === 'justify' && alignJustify.checked === 'true', JSON.stringify({ alignLeft, alignJustify }));

    // —— 切换各字体：computed font-family 生效（lora / inter / instrument / mono / system / kai，最后保留 kai）——
    const fontChecks = {};
    for (const fid of ['lora', 'inter', 'instrument', 'mono', 'system', 'kai']) {
      await page.locator(`[data-appearance-drawer] [data-font-option="${fid}"]`).click();
      await sleep(140);
      fontChecks[fid] = await page.evaluate(() => ({
        attr: document.querySelector('[data-reader-root]')?.getAttribute('data-reader-font'),
        family: getComputedStyle(document.querySelector('.reader-prose')).fontFamily,
      }));
    }
    const SWITCHED_FONTS = ['lora', 'inter', 'instrument', 'mono', 'system', 'kai'];
    const fontSwitchesOk = SWITCHED_FONTS.every((fid) => fontChecks[fid] && fontChecks[fid].attr === fid && fontChecks[fid].family.includes(FONT_EXPECT[fid]));
    recordCheck(entry, '切换字体 Lora / Inter / Instrument / JetBrains Mono / 系统默认 / 霞鹜文楷：data-reader-font 与 computed font-family 均生效（另 serif 默认与 sans 见前两项）', fontSwitchesOk, JSON.stringify(fontChecks));
    data.fontSwitches = fontChecks;

    await page.locator('[data-theme-option="sepia"]').click();
    await sleep(600);
    const drawerVals = await page.evaluate(() => ({
      fontSize: document.querySelector('[data-pref-value="fontSize"]').textContent.trim(),
      fontWeight: document.querySelector('[data-pref-value="fontWeight"]').textContent.trim(),
      letterSpacing: document.querySelector('[data-pref-value="letterSpacing"]').textContent.trim(),
      lineHeight: document.querySelector('[data-pref-value="lineHeight"]').textContent.trim(),
      paragraphSpacing: document.querySelector('[data-pref-value="paragraphSpacing"]').textContent.trim(),
      contentWidth: document.querySelector('[data-pref-value="contentWidth"]').textContent.trim(),
      fontChecked: document.querySelector('[data-font-option="kai"]').getAttribute('aria-checked'),
      weightChecked: document.querySelector('[data-weight-option="600"]').getAttribute('aria-checked'),
      alignChecked: document.querySelector('[data-align-option="justify"]').getAttribute('aria-checked'),
      indentChecked: document.querySelector('[data-indent-toggle]').getAttribute('aria-checked'),
    }));
    recordCheck(entry, 'Aa 抽屉输出与选中态：21px / 600 / 0.06 em / 2.0 / 1.80 em / 700px / kai / 两端对齐 / 首行缩进开', drawerVals.fontSize === '21 px' && drawerVals.fontWeight === '600' && drawerVals.letterSpacing === '0.06 em' && drawerVals.lineHeight === '2.0' && drawerVals.paragraphSpacing === '1.80 em' && drawerVals.contentWidth === '700 px' && drawerVals.fontChecked === 'true' && drawerVals.weightChecked === 'true' && drawerVals.alignChecked === 'true' && drawerVals.indentChecked === 'true', JSON.stringify(drawerVals));
    data.drawerVals = drawerVals;
    await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
    await page.waitForSelector('[data-appearance-drawer]', { state: 'detached' });
    await sleep(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(650);
    const persisted = await readTypo();
    const dbP = await readDB(page);
    const savedReader = dbP.settings[0]?.reader;
    const persistedOk =
      persisted.theme === 'sepia' &&
      persisted.fontAttr === 'kai' &&
      persisted.alignAttr === 'justify' &&
      persisted.indentAttr === 'on' &&
      persisted.fontSize === '21px' &&
      persisted.fontWeight === '600' &&
      Math.abs(persisted.lhRatio - 2.0) < 0.03 &&
      near(persisted.letterSpacing, 1.26, 0.03) &&
      near(persisted.rowGap, 37.8, 0.6) &&
      near(persisted.textIndent, 42, 0.6) &&
      persisted.textAlign === 'justify' &&
      /LXGW WenKai|KaiTi/i.test(persisted.fontFamily) &&
      persisted.colMax === '764px' &&
      persisted.colVar === '700px' &&
      !persisted.drawerOpen &&
      savedReader.theme === 'sepia' &&
      savedReader.fontFamily === 'kai' &&
      savedReader.fontSize === 21 &&
      savedReader.lineHeight === 2 &&
      savedReader.contentWidth === 700 &&
      savedReader.fontWeight === 600 &&
      savedReader.letterSpacing === 0.06 &&
      savedReader.paragraphSpacing === 1.8 &&
      savedReader.firstLineIndent === true &&
      savedReader.textAlign === 'justify';
    recordCheck(entry, '刷新后全部排版偏好持久化：sepia / kai / 21px / 字重 600 / 字间距 0.06em / 行距 2.0 / 段间距 1.8em / 首行缩进 / 两端对齐 / 版心 700px（计算样式 + DB 一致）', persistedOk, `${JSON.stringify(persisted)} db=${JSON.stringify(savedReader)}`);
    data.typoPersisted = { persisted, savedReader };

    // 重新打开 Aa 抽屉：控件回显持久化值
    await page.locator('[data-toolbar-action="appearance"]').click();
    await page.waitForSelector('[data-appearance-drawer]');
    await sleep(300);
    const echoed = await page.evaluate(() => ({
      font: document.querySelector('[data-font-option="kai"]')?.getAttribute('aria-checked'),
      weight: document.querySelector('[data-weight-option="600"]')?.getAttribute('aria-checked'),
      align: document.querySelector('[data-align-option="justify"]')?.getAttribute('aria-checked'),
      indent: document.querySelector('[data-indent-toggle]')?.getAttribute('aria-checked'),
      ls: document.querySelector('[data-pref-value="letterSpacing"]')?.textContent.trim(),
      ps: document.querySelector('[data-pref-value="paragraphSpacing"]')?.textContent.trim(),
      weightOut: document.querySelector('[data-pref-value="fontWeight"]')?.textContent.trim(),
    }));
    recordCheck(entry, '刷新后重新打开 Aa 抽屉：字体 kai / 字重 600 / 两端对齐 / 首行缩进 / 间距 回显正确', echoed.font === 'true' && echoed.weight === 'true' && echoed.align === 'true' && echoed.indent === 'true' && echoed.ls === '0.06 em' && echoed.ps === '1.80 em' && echoed.weightOut === '600', JSON.stringify(echoed));

    // 恢复默认（paper / serif / 19px / 400 / 字间距 0 / 行距 1.9 / 段间距 1.25 / 缩进关 / 两端对齐 / 720px）并再次持久化
    await page.locator('[data-theme-option="paper"]').click();
    await page.locator('[data-font-option="serif"]').click();
    await page.locator('[data-step="font-minus"]').click();
    await page.locator('[data-step="font-minus"]').click();
    await page.locator('[data-step="line-minus"]').click();
    await page.locator('[data-step="width-plus"]').click();
    await page.locator('[data-appearance-drawer] [data-weight-option="400"]').click();
    await setRangeValue(page, '[data-appearance-drawer] [data-range="letterSpacing"]', 0);
    await setRangeValue(page, '[data-appearance-drawer] [data-range="paragraphSpacing"]', 1.25);
    const indentNow = await page.locator('[data-indent-toggle]').getAttribute('aria-checked');
    if (indentNow === 'true') await page.locator('[data-indent-toggle]').click();
    await page.locator('[data-align-option="justify"]').click();
    await sleep(500);
    await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
    await page.waitForSelector('[data-appearance-drawer]', { state: 'detached' });
    await sleep(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(650);
    const restored = await readTypo();
    const dbR = await readDB(page);
    const rr = dbR.settings[0]?.reader;
    const restoredOk =
      restored.theme === 'paper' &&
      restored.fontAttr === 'serif' &&
      restored.fontSize === '19px' &&
      Math.abs(restored.lhRatio - 1.9) < 0.03 &&
      /Noto Serif|Songti|Georgia|serif/i.test(restored.fontFamily) &&
      restored.fontWeight === '400' &&
      isZeroSpacing(restored.letterSpacing) &&
      near(restored.rowGap, 19 * 1.25, 0.35) &&
      restored.textAlign === 'justify' &&
      restored.alignAttr === 'justify' &&
      restored.indentAttr === 'off' &&
      near(restored.textIndent, 0, 0.2) &&
      restored.colMax === '784px' &&
      rr.theme === 'paper' &&
      rr.fontFamily === 'serif' &&
      rr.fontSize === 19 &&
      rr.lineHeight === 1.9 &&
      rr.contentWidth === 720 &&
      rr.fontWeight === 400 &&
      rr.letterSpacing === 0 &&
      rr.paragraphSpacing === 1.25 &&
      rr.firstLineIndent === false &&
      rr.textAlign === 'justify';
    recordCheck(entry, '恢复默认后再次刷新：paper / serif / 19px / 400 / 字间距 0 / 行距 1.9 / 段间距 1.25 / 缩进关 / 两端对齐 / 720px 持久化', restoredOk, `${JSON.stringify(restored)} db=${JSON.stringify(rr)}`);
    data.readerPrefs = rr;
    // 回到章首，方便后续真实阅读从顶部开始
    await page.evaluate(() => {
      const el = document.querySelector('[data-reader-scroll]');
      if (el) el.scrollTop = 0;
    });
    await sleep(300);
  });

  // -------------------------------------------------------------------------
  // B6 真实阅读统计（32 秒人类节奏滚动）
  // -------------------------------------------------------------------------
  let mainReadMs = 0;
  let read1SessionId = '';
  await runStep('B6', `真实阅读 ${READ_SECONDS}s：滚轮人类节奏滚动，IndexedDB sessions/progress 产生真实 activeMs / wordsRead / wpm`, async (entry) => {
    const dbPre = await readDB(page);
    const slowBook = dbPre.books.find((b) => b.id === 'sample-slow-reading');
    const ch0 = slowBook.chapters[0];
    const scStart = await getScroll(page);
    recordCheck(entry, '从第 1 章顶部开始阅读（scrollTop≈0）', scStart.chapterIndex === 0 && scStart.scrollTop <= 2, JSON.stringify({ chapter: scStart.chapterIndex, top: scStart.scrollTop, max: scStart.maxScroll }));
    // 阅读器界面：底部计时 HUD / 暂停按钮已移除（计时在后台进行）
    const chromeB6 = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '阅读器界面无底部计时/暂停控件（HUD 已移除）', chromeOk(chromeB6), chromeBrief(chromeB6));

    const preState = await getBookState(page, 'sample-slow-reading');
    const preSessionIds = new Set(preState.sessions.map((s) => s.id));
    await page.mouse.move(700, 480);
    await page.mouse.click(700, 480);
    await sleep(300);
    const t0 = Date.now();
    let i = 0;
    let midProbe = null;
    while (Date.now() - t0 < READ_SECONDS * 1000) {
      // 每 1.6–2.2 秒滚动一次，模拟人类阅读节奏
      await sleep(1600 + (i % 3) * 300);
      const sc = await getScroll(page);
      const room = sc.maxScroll - sc.scrollTop;
      const delta = room < 480 ? 110 : 290 + (i % 4) * 30;
      await page.mouse.wheel(0, delta);
      i += 1;
      // 中途探针：确认 activeMs 随真实阅读持续增长（会话每 ~4s 节流落库）
      if (!midProbe && Date.now() - t0 >= 15000) {
        const stMid = await getBookState(page, 'sample-slow-reading');
        const cur = stMid.latest && !preSessionIds.has(stMid.latest.id) ? stMid.latest : null;
        midProbe = cur ? { atMs: Date.now() - t0, activeMs: cur.activeMs, wordsRead: cur.wordsRead } : null;
      }
    }
    const elapsed = Date.now() - t0;
    await sleep(500);
    const scEnd = await getScroll(page);
    // 等待节流落库（每 ~4s 保存；结束时最多等 10s）
    const stEnd = await waitBookState(page, 'sample-slow-reading', (st) => {
      const cur = st.latest;
      return cur && !preSessionIds.has(cur.id) && cur.activeMs >= 25000 && cur.wordsRead > 0 ? st : false;
    }, { timeout: 10000, interval: 350, label: 'session-save-b6' });
    const p = stEnd.progress;
    const s = stEnd.latest;
    read1SessionId = s.id;
    const wpm = sessionWpm(s);
    const cw0 = p.chapterWords['0'] ?? 0;
    const sumCh = Object.values(p.chapterWords).reduce((a, b) => a + b, 0);
    const expPct = Math.min(100, (p.totalWordsRead / slowBook.totalWords) * 100);
    data.reading1 = {
      wheels: i,
      elapsedMs: elapsed,
      scrollTop: Math.round(scEnd.scrollTop),
      maxScroll: Math.round(scEnd.maxScroll),
      midProbe,
      session: { id: s.id, activeMs: s.activeMs, wordsRead: s.wordsRead, wpm: Number(wpm.toFixed(1)), startedAt: s.startedAt, endedAt: s.endedAt, bookTitle: s.bookTitle, language: s.language },
      progress: { chapterIndex: p.chapterIndex, anchorBlockId: p.anchorBlockId, scrollRatio: Number(p.scrollRatio.toFixed(4)), chapterWords: p.chapterWords, totalWordsRead: p.totalWordsRead, percent: Number(p.percent.toFixed(3)) },
      chapter0Words: ch0.wordCount,
      bookTotalWords: slowBook.totalWords,
    };

    recordCheck(entry, `真实滚动推进阅读前沿（${i} 次滚轮，${(elapsed / 1000).toFixed(1)}s）`, scEnd.scrollTop > scStart.scrollTop + 1000 && scEnd.chapterIndex === 0, `scrollTop ${Math.round(scStart.scrollTop)} → ${Math.round(scEnd.scrollTop)} / max ${Math.round(scEnd.maxScroll)}`);
    recordCheck(entry, 'sessions 落库：本次新会话 activeMs 真实累计 ≥ 25s 且与真实耗时相符（≤ 实际 + 6s）', s.activeMs >= 25000 && s.activeMs <= elapsed + 6000, `activeMs=${s.activeMs}ms（实际滚动 ${(elapsed / 1000).toFixed(1)}s），wordsRead=${s.wordsRead}`);
    recordCheck(entry, '阅读过程中 activeMs 持续增长（中途落库探针值 < 最终 activeMs）', !!midProbe && midProbe.activeMs > 0 && midProbe.activeMs < s.activeMs && midProbe.atMs >= 14000, `中途 ${midProbe?.atMs}ms 探针 activeMs=${midProbe?.activeMs} → 最终 ${s.activeMs}`);
    recordCheck(entry, 'session.wordsRead > 0 且速度 = wordsRead ÷ (activeMs/60000) 合理 > 0', s.wordsRead > 0 && s.wordsRead <= ch0.wordCount && wpm > 0 && Number.isFinite(wpm), `wordsRead=${s.wordsRead}/${ch0.wordCount} activeMs=${s.activeMs} wpm=${wpm.toFixed(0)} 字/分钟`);
    recordCheck(entry, 'progress.totalWordsRead > 0 且 = 各章 chapterWords 之和 = session.wordsRead', p.totalWordsRead > 0 && p.totalWordsRead === sumCh && p.totalWordsRead === s.wordsRead, `totalWordsRead=${p.totalWordsRead} sum=${sumCh} session=${s.wordsRead}`);
    recordCheck(entry, 'chapterWords[0] 合理（0 < 已读 ≤ 整章字数）', cw0 > 0 && cw0 <= ch0.wordCount, `${cw0} / ${ch0.wordCount}`);
    recordCheck(entry, 'percent > 0 且 = totalWordsRead / totalWords', p.percent > 0 && Math.abs(p.percent - expPct) < 0.05, `percent=${p.percent.toFixed(3)} 期望=${expPct.toFixed(3)}`);
    recordCheck(entry, 'session 元数据完整（id / startedAt ≤ endedAt / bookTitle=慢读的艺术）', !!s.id && s.startedAt <= s.endedAt && s.bookTitle === '慢读的艺术', `bookTitle=${s.bookTitle}`);
  });

  // -------------------------------------------------------------------------
  // B7 空闲自动暂停（30s 阈值；无手动暂停控件，全部以 IndexedDB sessions.activeMs 验证）
  // -------------------------------------------------------------------------
  await runStep('B7', '空闲 30s 自动暂停：IndexedDB session.activeMs 冻结在空闲截止点；滚动一次自动恢复并继续累计', async (entry) => {
    await page.mouse.move(700, 480);
    const db0 = await getBookState(page, 'sample-slow-reading');
    const base = db0.latest;
    recordCheck(entry, '起始会话为 B6 本次真实会话（同一 session id）', !!base && base.id === read1SessionId && base.activeMs >= 25000, base ? `id=${base.id.slice(0, 8)} activeMs=${base.activeMs}` : 'none');
    // 真实滚轮交互一次（当前位于章末无法继续下滚，但仍会刷新「最近交互时间」并触发周期落库）
    await page.mouse.wheel(0, 180);
    const st0 = await waitBookState(page, 'sample-slow-reading', (st) => {
      const cur = st.latest;
      return cur && cur.id === base.id && cur.activeMs >= base.activeMs + 500 ? st : false;
    }, { timeout: 10000, interval: 250, label: 'save-after-wheel' });
    const a0 = st0.latest.activeMs;
    const a0At = Date.now();
    // 静置 34s（阈值 30s）：期间不产生任何鼠标 / 键盘 / 滚动交互
    await sleep(34000);
    const st1 = await getBookState(page, 'sample-slow-reading');
    const a1 = st1.latest.activeMs;
    const read1At = Date.now();
    // 再静置 3s：确认自动暂停期间计时冻结、不再落库增长
    await sleep(3000);
    const st2 = await getBookState(page, 'sample-slow-reading');
    const a2 = st2.latest.activeMs;
    const delta = a1 - a0;
    const wallElapsed = read1At - a0At;
    data.reading1.idle = { snapshotActiveMs: a0, autoPausedActiveMs: a1, frozenActiveMs: a2, idleDeltaMs: delta, wallElapsedMs: wallElapsed };
    recordCheck(entry, '静置超过 30s 触发自动暂停并落库：activeMs 增量 ≈ 空闲截止点（≥24.5s 且 ≤31s）', st1.latest.id === base.id && delta >= 24500 && delta <= 31000, `基线 ${a0}ms → 自动暂停后 ${a1}ms（Δ${(delta / 1000).toFixed(1)}s）`);
    // 说明：基线快照取自滚轮交互后首次周期落库（延迟 s ∈ (0,4]s），自动暂停截止点 = 交互 + 30s，因此墙钟等待 34s 与 activeMs 增量之差 ≈ 4s + s ∈ (4s, 8s]
    recordCheck(entry, '自动暂停结算到空闲截止点：等待的 34s 中至少 4s 超出部分未被计入', wallElapsed - delta >= 3900 && wallElapsed - delta <= 9000, `墙钟等待 ${(wallElapsed / 1000).toFixed(1)}s，activeMs 增量 ${(delta / 1000).toFixed(1)}s，差值 ${((wallElapsed - delta) / 1000).toFixed(1)}s（≈ 4s 额外等待 + 基线落库延迟）`);
    recordCheck(entry, '自动暂停期间 activeMs 冻结（再等 3s，DB 中 activeMs 不再增长）', a2 === a1, `${a1}ms → ${a2}ms`);
    // 真实滚动一次 → 自动恢复计时
    const scR0 = await getScroll(page);
    await page.mouse.wheel(0, -260);
    await sleep(600);
    const scR1 = await getScroll(page);
    const st3 = await waitBookState(page, 'sample-slow-reading', (st) => (st.latest && st.latest.id === base.id && st.latest.activeMs >= a1 + 1500 ? st : false), { timeout: 12000, interval: 300, label: 'resume-after-idle' });
    const a3 = st3.latest.activeMs;
    recordCheck(entry, '自动暂停后滚动一次：恢复计时并继续落库（activeMs 在冻结值基础上增长 ≥1.5s）', a3 >= a1 + 1500 && scR1.scrollTop < scR0.scrollTop, `activeMs ${a1}ms（冻结）→ ${a3}ms（+${((a3 - a1) / 1000).toFixed(1)}s）；scrollTop ${Math.round(scR0.scrollTop)} → ${Math.round(scR1.scrollTop)}`);
    data.reading1.idle.resumedActiveMs = a3;
    recordCheck(entry, '未触发 console error / pageerror', issues.unexpected.filter((x) => x.phase === 'B7').length === 0, `unexpected=${issues.unexpected.filter((x) => x.phase === 'B7').length}`);
  });

  // -------------------------------------------------------------------------
  // B8 位置恢复
  // -------------------------------------------------------------------------
  await runStep('B8', '滚动到章节中部刷新：回到同一章与锚点位置，无虚假字数增量', async (entry) => {
    // 滚到约 55% 位置（真实滚轮）
    const sc0 = await getScroll(page);
    const target = Math.round(sc0.maxScroll * 0.55);
    let guard = 0;
    while ((await getScroll(page)).scrollTop < target && guard < 16) {
      await page.mouse.wheel(0, 320);
      await sleep(320);
      guard += 1;
    }
    await sleep(1100);
    const pre = await getScroll(page);
    const preAnchor = await page.evaluate(() => {
      const tb = document.querySelector('[data-reader-toolbar]').getBoundingClientRect().bottom;
      const blocks = Array.from(document.querySelectorAll('[data-source-block]'));
      const vis = blocks
        .map((el) => ({ id: Number(el.dataset.blockId), top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, text: (el.textContent || '').slice(0, 24) }))
        .filter((b) => b.bottom > tb + 10 && b.top < window.innerHeight * 0.6)
        .sort((a, b) => Math.abs(a.top - 260) - Math.abs(b.top - 260));
      return { toolbarBottom: tb, near260: vis[0] || null };
    });
    const dbPre = await readDB(page);
    const pPre = dbPre.progress.find((x) => x.bookId === 'sample-slow-reading');
    const preLatest = dbPre.sessions.filter((x) => x.bookId === 'sample-slow-reading').sort((a, b) => b.startedAt - a.startedAt)[0];
    await sleep(500);

    const reloadAt = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(900);
    const post = await getScroll(page);
    const postAnchor = await page.evaluate((nearId) => {
      const tb = document.querySelector('[data-reader-toolbar]').getBoundingClientRect().bottom;
      const el = document.querySelector(`[data-source-block][data-block-id="${nearId}"]`);
      const r = el ? el.getBoundingClientRect() : null;
      const anchorEl = document.querySelector(`[data-source-block][data-block-id="${Number(document.querySelector('[data-reader-root]') ? 0 : 0)}"]`);
      return { toolbarBottom: tb, nearTop: r ? r.top : null, nearBottom: r ? r.bottom : null };
    }, preAnchor.near260 ? preAnchor.near260.id : 0);
    await sleep(700);
    const dbPost = await readDB(page);
    const pPost = dbPost.progress.find((x) => x.bookId === 'sample-slow-reading');
    const topDiff = preAnchor.near260 && postAnchor.nearTop !== null ? Math.abs(postAnchor.nearTop - preAnchor.near260.top) : 9999;

    recordCheck(entry, '刷新后仍在同一章（第 1 章）', post.chapterIndex === 0 && pPost.chapterIndex === 0, `chapter ${pre.chapterIndex} → ${post.chapterIndex}`);
    recordCheck(entry, '刷新后滚动位置接近刷新前（同一参考段落回到视口相近位置）', topDiff <= 90, `参考段落 #${preAnchor.near260?.id} top ${Math.round(preAnchor.near260?.top || 0)} → ${Math.round(postAnchor.nearTop || 0)}（差 ${Math.round(topDiff)}px）；scrollTop ${Math.round(pre.scrollTop)} → ${Math.round(post.scrollTop)}`);

    // 刷新后：新会话从 0 计（不刷新滚动就不应产生任何新读完字词）；等待新会话首次节流落库（约 4s 保存一次）
    const reloadedNew = await waitFor(async () => {
      const st = await getBookState(page, 'sample-slow-reading');
      const ns = st.sessions.find((s) => s.startedAt >= reloadAt - 400);
      if (!ns || !(ns.activeMs > 0)) return null;
      return { st, ns };
    }, { timeout: 12000, interval: 350, label: 'new-session-after-reload' });
    const pAfterNew = reloadedNew.st.progress;
    const newSessions = reloadedNew.st.sessions.filter((s) => s.startedAt >= reloadAt - 400);
    const anyNewWords = newSessions.some((s) => s.wordsRead > 0);
    const oldSessionInDb = reloadedNew.st.sessions.find((s) => preLatest && s.id === preLatest.id);
    data.reading1.restore = { pre: { scrollTop: Math.round(pre.scrollTop), chapter: pre.chapterIndex, anchorBlockId: pPre.anchorBlockId, nearBlock: preAnchor.near260?.id, nearTop: Math.round(preAnchor.near260?.top || 0), totalWordsRead: pPre.totalWordsRead, sessionId: preLatest?.id, sessionWords: preLatest?.wordsRead }, post: { scrollTop: Math.round(post.scrollTop), chapter: post.chapterIndex, anchorBlockId: pPost.anchorBlockId, nearTop: Math.round(postAnchor.nearTop || 0), totalWordsRead: pPost.totalWordsRead, newSession: { id: reloadedNew.ns.id, activeMs: reloadedNew.ns.activeMs, wordsRead: reloadedNew.ns.wordsRead }, newSessionCount: newSessions.length } };
    recordCheck(entry, '刷新后恢复定位不产生虚假字数增量（DB totalWordsRead 不变 = 刷新前）', pPost.totalWordsRead === pPre.totalWordsRead && pAfterNew.totalWordsRead === pPre.totalWordsRead, `${pPre.totalWordsRead} → ${pPost.totalWordsRead} → ${pAfterNew.totalWordsRead}`);
    // 旧会话在刷新前离页 flush 时 activeMs 可能再增加 ≤3s（真实计时到离页瞬间），但 wordsRead 不得变化
    const oldOk = !preLatest || (oldSessionInDb && oldSessionInDb.wordsRead === preLatest.wordsRead && oldSessionInDb.activeMs >= preLatest.activeMs && oldSessionInDb.activeMs <= preLatest.activeMs + 3500);
    recordCheck(entry, '刷新后新会话从 0 词开始（新 session 落库 activeMs > 0、wordsRead = 0），旧会话 wordsRead 不变（仅离页 flush 的 activeMs 正常结算）', reloadedNew.ns.wordsRead === 0 && reloadedNew.ns.activeMs > 0 && !anyNewWords && oldOk, `新会话 ${reloadedNew.ns.id.slice(0, 8)} activeMs=${reloadedNew.ns.activeMs}ms wordsRead=${reloadedNew.ns.wordsRead}；新会话数=${newSessions.length}；旧会话=${preLatest ? `${preLatest.id.slice(0, 8)} wordsRead ${preLatest.wordsRead}→${oldSessionInDb?.wordsRead} activeMs ${preLatest.activeMs}→${oldSessionInDb?.activeMs}` : 'none'}`);
  });

  // -------------------------------------------------------------------------
  // B9 划线 / 笔记 / 书签，抽屉跳转、删除
  // -------------------------------------------------------------------------
  await runStep('B9', '划线、笔记、书签：内联显示、刷新持久化、笔记/书签抽屉跳转、删除书签', async (entry) => {
    const visibleParas = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"]'))
        .map((el) => ({ id: Number(el.dataset.blockId), top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }))
        .filter((b) => b.top >= 110 && b.bottom <= 830 && b.bottom - b.top > 24)
        .sort((a, b) => a.top - b.top);
    });
    if (visibleParas.length < 2) {
      await page.mouse.move(700, 480);
      await page.mouse.wheel(0, -400);
      await sleep(700);
    }
    const vis = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"]'))
        .map((el) => ({ id: Number(el.dataset.blockId), top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }))
        .filter((b) => b.top >= 110 && b.bottom <= 830 && b.bottom - b.top > 24)
        .sort((a, b) => a.top - b.top),
    );
    recordCheck(entry, '视口内至少 2 个可操作段落', vis.length >= 2, vis.map((v) => `#${v.id}@${Math.round(v.top)}`).join(', '));
    const hId = vis[0].id;
    const nId = vis[1].id;

    // 划线
    await hoverParagraphAction(page, hId, 'highlight');
    await page.waitForSelector(`.reader-source[data-block-id="${hId}"].is-highlighted`, { timeout: 5000 });
    const hlToast = await waitFor(async () => (await getToasts(page)).find((t) => t.text.includes('已划线')), { timeout: 4000, label: 'highlight-toast' });
    await pollDB(page, (db) => db.annotations.some((a) => a.bookId === 'sample-slow-reading' && a.type === 'highlight' && a.blockId === hId), { label: 'highlight-db' });
    recordCheck(entry, '段落划线成功：高亮样式 + toast + 写入 annotations', !!hlToast, `blockId=${hId}`);
    await dismissToasts(page);
    await sleep(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(800);
    const hlAfter = await page.locator(`.reader-source[data-block-id="${hId}"].is-highlighted`).count();
    recordCheck(entry, '刷新后划线仍保留（.is-highlighted）', hlAfter === 1, `count=${hlAfter}`);

    // 笔记
    await hoverParagraphAction(page, nId, 'note');
    const ta = page.locator('[data-selection-popover] [data-legacy-note-input]');
    await ta.waitFor({ timeout: 4000 });
    const noteText = '慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。';
    await ta.fill(noteText);
    await page.locator('[data-selection-popover] [data-legacy-note-save]').click();
    await page.waitForSelector('[data-selection-popover]', { state: 'detached', timeout: 4000 }).catch(() => {});
    await page.waitForFunction(
      ({ id, text }) => (document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-note-card-text`)?.textContent || '') === text,
      { id: nId, text: noteText },
      { timeout: 5000 },
    );
    await pollDB(page, (db) => db.annotations.some((a) => a.type === 'note' && a.blockId === nId && a.note === noteText), { label: 'note-db' });
    recordCheck(entry, '添加笔记：内联笔记卡片显示 + 写入 annotations', true, `blockId=${nId}`);
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(800);
    const noteAfter = await page.locator(`.reader-block[data-block-wrapper-id="${nId}"] .reader-note-card-text`).innerText().catch(() => '');
    recordCheck(entry, '刷新后笔记仍显示', noteAfter.trim() === noteText, noteAfter.slice(0, 30));

    // 书签
    await page.locator('[data-toolbar-action="bookmark"]').click();
    await page.waitForFunction(() => document.querySelector('[data-toolbar-action="bookmark"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
    const bm = await pollDB(page, (db) => db.annotations.find((a) => a.bookId === 'sample-slow-reading' && a.type === 'bookmark'), { label: 'bookmark-db' });
    recordCheck(entry, '添加当前书签：按钮高亮 + 写入 annotations', !!bm, bm ? `blockId=${bm.blockId} chapter=${bm.chapterIndex}` : '');
    await dismissToasts(page);

    // 打开笔记与书签抽屉
    await page.locator('[data-toolbar-action="annotations"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await sleep(350);
    const annTypes = await page.evaluate(() => Array.from(document.querySelectorAll('.reader-ann-card')).map((el) => el.getAttribute('data-ann-type')));
    const annText = (await page.locator('.reader-ann-list').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '笔记与书签抽屉中同时出现 笔记 / 划线 / 书签 三类标注', annTypes.length === 3 && ['note', 'highlight', 'bookmark'].every((t) => annTypes.includes(t)) && annText.includes('慢读笔记'), `${annTypes.join(',')} | ${annText.slice(0, 80)}`);
    await dismissToasts(page);
    await sleep(300);
    await shot(page, 'reader-notes.png');

    // 从抽屉跳转：先切到第 3 章，再点笔记跳回第 1 章对应段落
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
    await openTocAndSelect(page, 2);
    recordCheck(entry, '切到第 3 章（用于验证抽屉跳转）', (await page.locator('[data-chapter-index]').getAttribute('data-chapter-index')) === '2');
    await page.locator('[data-toolbar-action="annotations"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await page.locator('.reader-ann-card[data-ann-type="note"] .reader-ann-main').first().click();
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
    await page.waitForSelector('[data-chapter-index="0"]', { timeout: 5000 });
    await sleep(500);
    const jumpRect = await page.evaluate((id) => {
      const el = document.querySelector(`[data-source-block][data-block-id="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const tb = document.querySelector('[data-reader-toolbar]').getBoundingClientRect().bottom;
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), tb: Math.round(tb) };
    }, nId);
    recordCheck(entry, '点击笔记跳转：回到第 1 章且笔记段落定位在视口上方', !!jumpRect && jumpRect.top >= 40 && jumpRect.top <= 320, JSON.stringify(jumpRect));

    // 删除书签
    await page.locator('[data-toolbar-action="annotations"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await page.locator('[data-ann-filter="bookmark"]').click();
    await sleep(200);
    const bmBefore = await page.locator('.reader-ann-card').count();
    await page.locator('.reader-ann-card[data-ann-type="bookmark"] [data-ann-delete]').click();
    await waitFor(async () => {
      const t = await getToasts(page);
      return t.some((x) => x.text.includes('已删除书签'));
    }, { timeout: 5000, label: 'delete-bookmark-toast' });
    await page.waitForFunction(() => document.querySelectorAll('.reader-ann-card').length === 0, null, { timeout: 5000 });
    const emptyFilter = (await page.locator('[data-empty-annotations-filter]').innerText()).replace(/\s+/g, ' ');
    const dbAfterDel = await readDB(page);
    recordCheck(entry, '删除书签后从列表消失并写入 DB（仅剩笔记 + 划线）', bmBefore === 1 && emptyFilter.includes('还没有书签') && !dbAfterDel.annotations.some((a) => a.type === 'bookmark') && dbAfterDel.annotations.filter((a) => a.bookId === 'sample-slow-reading').length === 2, `剩余=${dbAfterDel.annotations.map((a) => a.type).join(',')}`);
    await dismissToasts(page);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
  });

  // -------------------------------------------------------------------------
  // B10 切章继续累计 & 回看已读不重复计
  // -------------------------------------------------------------------------
  await runStep('B10', '切到第 3 章继续阅读：进度与 session 字数累计；回到第 1 章回看已读段落不重复计', async (entry) => {
    const db0 = await readDB(page);
    const slowBook = db0.books.find((b) => b.id === 'sample-slow-reading');
    const p0 = db0.progress.find((x) => x.bookId === 'sample-slow-reading');
    const sess0 = db0.sessions.filter((x) => x.bookId === 'sample-slow-reading').sort((a, b) => b.startedAt - a.startedAt)[0];
    await dismissToasts(page);
    await openTocAndSelect(page, 2);
    await sleep(900);
    const dbJump = await readDB(page);
    const pJump = dbJump.progress.find((x) => x.bookId === 'sample-slow-reading');
    recordCheck(entry, '目录跳到第 3 章不会把跳过的第 2 章计为已读（totalWordsRead 不变且 chapterWords[1] 为空）', pJump.totalWordsRead === p0.totalWordsRead && !(pJump.chapterWords['1'] > 0), `total ${p0.totalWordsRead} → ${pJump.totalWordsRead}；chapterWords=${JSON.stringify(pJump.chapterWords)}`);

    // 在第 3 章真实阅读约 9 秒
    await page.mouse.move(700, 480);
    await page.mouse.click(700, 480);
    const t0 = Date.now();
    let k = 0;
    while (Date.now() - t0 < 9200) {
      await sleep(1700);
      await page.mouse.wheel(0, 310 + (k % 2) * 40);
      k += 1;
    }
    await sleep(800);
    // 轮询等进度（600ms 节流）与会话（~4s 节流）落库：同一 session 的 wordsRead 与 activeMs 都要增长
    const stCh = await waitBookState(page, 'sample-slow-reading', (st) => {
      const p = st.progress;
      const s = st.latest;
      return p && (p.chapterWords['2'] ?? 0) > 0 && p.totalWordsRead > p0.totalWordsRead && s && sess0 && s.id === sess0.id && s.wordsRead > sess0.wordsRead && s.activeMs >= sess0.activeMs + 6000 ? st : false;
    }, { timeout: 14000, interval: 350, label: 'chapter2-progress+session' });
    const pCh = stCh.progress;
    const sessCh = stCh.latest;
    data.reading2 = { chapter2Words: pCh.chapterWords['2'], chapter2Total: slowBook.chapters[2].wordCount, totalBefore: p0.totalWordsRead, totalAfter: pCh.totalWordsRead, sessionBefore: sess0 ? { id: sess0.id, wordsRead: sess0.wordsRead, activeMs: sess0.activeMs } : null, sessionAfter: { id: sessCh.id, wordsRead: sessCh.wordsRead, activeMs: sessCh.activeMs, wpm: Number(sessionWpm(sessCh).toFixed(1)) }, scrollTop: (await getScroll(page)).scrollTop };
    recordCheck(entry, '第 3 章阅读后 totalWordsRead / percent 增加', pCh.totalWordsRead > p0.totalWordsRead && pCh.percent > p0.percent, `${p0.totalWordsRead} → ${pCh.totalWordsRead}（${p0.percent.toFixed(2)}% → ${pCh.percent.toFixed(2)}%）`);
    recordCheck(entry, 'chapterWords[2] 合理（0 < 已读 ≤ 整章字数）', (pCh.chapterWords['2'] ?? 0) > 0 && pCh.chapterWords['2'] <= slowBook.chapters[2].wordCount, `${pCh.chapterWords['2']} / ${slowBook.chapters[2].wordCount}`);
    recordCheck(entry, '同一会话继续累计（session id 不变、wordsRead 增加、activeMs 未重置且继续增长）', !!sess0 && sessCh.id === sess0.id && sessCh.wordsRead > sess0.wordsRead && sessCh.activeMs >= sess0.activeMs + 6000, `session ${sessCh.id.slice(0, 8)}：wordsRead ${sess0?.wordsRead} → ${sessCh.wordsRead}；activeMs ${sess0?.activeMs} → ${sessCh.activeMs}ms（wpm ${sessionWpm(sessCh).toFixed(0)}）`);

    // 回第 1 章：恢复位置后向上滚（已读区域）不重复计字（以 DB progress.totalWordsRead 与 session.wordsRead 对比）
    await openTocAndSelect(page, 0);
    await sleep(1000);
    const scR = await getScroll(page);
    // 确保位于有已读内容的位置
    let guard = 0;
    while (scR.scrollTop < 350 && guard < 8) {
      await page.mouse.wheel(0, 260);
      await sleep(350);
      guard += 1;
    }
    // 等一次周期落库（~4s），让 DB 基线包含刚才回第 1 章后的最新前沿与会话字数
    await page.mouse.move(700, 480);
    await sleep(4700);
    const stR0 = await getBookState(page, 'sample-slow-reading');
    const pR0 = stR0.progress;
    const sR0 = stR0.latest;
    const scRBefore = await getScroll(page);
    for (let j = 0; j < 3; j += 1) {
      await page.mouse.wheel(0, -300);
      await sleep(450);
    }
    // 再等一次周期落库（~4.6s）：若回看被错误计字，此处 DB 会体现
    await sleep(4700);
    const stR1 = await getBookState(page, 'sample-slow-reading');
    const pR1 = stR1.progress;
    const sR1 = stR1.latest;
    const scRAfter = await getScroll(page);
    data.reading2.reread = { before: { totalWordsRead: pR0.totalWordsRead, sessionWords: sR0?.wordsRead, sessionActiveMs: sR0?.activeMs, scrollTop: Math.round(scRBefore.scrollTop) }, after: { totalWordsRead: pR1.totalWordsRead, sessionWords: sR1?.wordsRead, sessionActiveMs: sR1?.activeMs, scrollTop: Math.round(scRAfter.scrollTop) }, chapterWords0: pR1.chapterWords['0'] };
    recordCheck(entry, '回看已读段落（向上滚动 3 次）：DB progress.totalWordsRead 不增加', scRAfter.scrollTop < scRBefore.scrollTop && pR1.totalWordsRead === pR0.totalWordsRead, `scrollTop ${Math.round(scRBefore.scrollTop)} → ${Math.round(scRAfter.scrollTop)}；totalWordsRead ${pR0.totalWordsRead} → ${pR1.totalWordsRead}`);
    recordCheck(entry, '回看时本次会话 session.wordsRead 不增加（无异常跳增），activeMs 仍正常累计', !!sR0 && !!sR1 && sR1.id === sR0.id && sR1.wordsRead === sR0.wordsRead && sR1.activeMs > sR0.activeMs, `wordsRead ${sR0?.wordsRead} → ${sR1?.wordsRead}；activeMs ${sR0?.activeMs} → ${sR1?.activeMs}ms`);
    recordCheck(entry, 'chapterWords[0] 不超过历史最大值（不回退）', (pR1.chapterWords['0'] ?? 0) <= slowBook.chapters[0].wordCount, `chapterWords[0]=${pR1.chapterWords['0']} / ${slowBook.chapters[0].wordCount}`);
  });

  // -------------------------------------------------------------------------
  // C11 未配置 AI：点击翻译 → 配置弹层；无效地址测试连接 → 可读错误
  // -------------------------------------------------------------------------
  await runStep('C11', '未配置 AI 时点击段落翻译 → 打开配置弹层不报错；无效 Base URL 测试连接 → 可读错误、不崩溃', async (entry) => {
    const pid = await page.evaluate(() => {
      const el = document.querySelector('[data-source-block][data-block-type="paragraph"][data-translatable="true"]');
      return el ? Number(el.dataset.blockId) : null;
    });
    recordCheck(entry, '找到可翻译段落', pid !== null, `blockId=${pid}`);
    await hoverParagraphAction(page, pid, 'translate');
    await page.waitForSelector('[data-ai-modal]', { timeout: 5000 });
    const modalInfo = await page.evaluate(() => ({
      dialog: document.querySelector('[data-ai-modal]')?.getAttribute('role'),
      label: document.querySelector('[data-ai-modal]')?.getAttribute('aria-label'),
      heading: (document.querySelector('[data-ai-modal] h2')?.textContent || '').trim(),
      badge: (document.querySelector('[data-ai-modal] [data-ai-status-badge]')?.textContent || '').trim(),
      hasPanel: !!document.querySelector('[data-ai-modal] [data-ai-panel]'),
      translationBlocks: document.querySelectorAll('[data-translation-block]').length,
    }));
    recordCheck(entry, '未配置时点击翻译：出现 AI 配置引导弹层（不报错、不产生错误译文卡片）', modalInfo.dialog === 'dialog' && modalInfo.hasPanel && modalInfo.badge === '未配置' && modalInfo.translationBlocks === 0, JSON.stringify(modalInfo));
    recordCheck(entry, '弹层打开阶段无 console error / pageerror', issues.unexpected.filter((x) => x.phase === 'C11').length === 0);

    // 无效地址测试连接
    await page.locator('[data-ai-modal] [data-provider="custom"]').click();
    await page.locator('[data-ai-modal] [data-ai-baseurl]').fill('http://127.0.0.1:59999/v1');
    await page.locator('[data-ai-modal] [data-ai-model]').fill('mock-translator');
    const testBtn = page.locator('[data-ai-modal] [data-ai-test]');
    await waitFor(async () => !(await testBtn.isDisabled()), { timeout: 3000, label: 'test-btn-enabled' });
    const testTxt = await withIntentional(
      'C11',
      (info) => /127\.0\.0\.1:59999|ERR_CONNECTION_REFUSED|Failed to fetch|net::ERR/.test(`${info.url || ''} ${info.text || ''} ${info.errorText || ''}`),
      async () => {
        await testBtn.click();
        await page.waitForSelector('[data-ai-modal] [data-ai-test-result="error"]', { timeout: 20000 });
        return (await page.locator('[data-ai-modal] [data-ai-test-result]').innerText()).replace(/\s+/g, ' ').trim();
      },
    );
    const stillAlive = await page.evaluate(() => !!document.querySelector('[data-reader-scroll]') && !!document.querySelector('[data-ai-modal]'));
    recordCheck(entry, '无效 Base URL 测试连接显示可读中文错误（不崩溃，弹层仍在）', testTxt.includes('连接失败') && /无法连接|失败|超时/.test(testTxt) && stillAlive, testTxt);
    data.aiInvalidTest = { message: testTxt };
    await page.locator('[data-ai-modal] [aria-label="关闭 AI 配置"]').click();
    await page.waitForSelector('[data-ai-modal]', { state: 'detached' });
    recordCheck(entry, '关闭配置弹层后阅读器仍正常（未产生译文）', (await page.locator('[data-translation-block]').count()) === 0);
  });

  // -------------------------------------------------------------------------
  // C12 在 /settings 配置 mock AI 并测试连接、保存、刷新持久化
  // -------------------------------------------------------------------------
  await runStep('C12', '在 /settings 配置 mock AI（custom / 127.0.0.1:8788/v1 / 空 Key / mock-translator / 简体中文 / 流式）：测试连接成功、保存、刷新持久化', async (entry) => {
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    await dismissToasts(page);
    const badge0 = (await page.locator('.set-ai [data-ai-panel] [data-ai-status-badge]').innerText()).trim();
    recordCheck(entry, '配置前 AI 状态徽章为「未配置」', badge0 === '未配置', badge0);

    await page.locator('.set-ai [data-provider="custom"]').click();
    await page.locator('.set-ai [data-ai-baseurl]').fill(mockBase);
    await page.locator('.set-ai [data-ai-apikey]').fill('');
    await page.locator('.set-ai [data-ai-model]').fill('mock-translator');
    await page.locator('.set-ai [data-ai-target]').selectOption({ label: '简体中文' });
    const streamOn = await page.locator('.set-ai [data-ai-switch="stream"]').getAttribute('aria-checked');
    if (streamOn !== 'true') await page.locator('.set-ai [data-ai-switch="stream"]').click();
    const enabledOn = await page.locator('.set-ai [data-ai-switch="enabled"]').getAttribute('aria-checked');
    if (enabledOn !== 'true') await page.locator('.set-ai [data-ai-switch="enabled"]').click();
    const formState = await page.evaluate(() => ({
      baseUrl: document.querySelector('.set-ai [data-ai-baseurl]').value,
      apiKey: document.querySelector('.set-ai [data-ai-apikey]').value,
      model: document.querySelector('.set-ai [data-ai-model]').value,
      target: document.querySelector('.set-ai [data-ai-target]').value,
      stream: document.querySelector('.set-ai [data-ai-switch="stream"]').getAttribute('aria-checked'),
      enabled: document.querySelector('.set-ai [data-ai-switch="enabled"]').getAttribute('aria-checked'),
      errors: document.querySelectorAll('.set-ai [data-ai-errors] li').length,
    }));
    recordCheck(entry, '表单填写：localhost 允许 Key 留空，校验通过无错误提示', formState.baseUrl === mockBase && formState.apiKey === '' && formState.model === 'mock-translator' && formState.target === '简体中文' && formState.stream === 'true' && formState.enabled === 'true' && formState.errors === 0, JSON.stringify(formState));

    const reqBefore = aiRequests.length;
    await page.locator('.set-ai [data-ai-test]').click();
    await page.waitForSelector('.set-ai [data-ai-test-result="ok"]', { timeout: 15000 });
    const testTxt = (await page.locator('.set-ai [data-ai-test-result]').innerText()).replace(/\s+/g, ' ').trim();
    recordCheck(entry, '测试连接成功：显示延迟 ms 与模型 mock-translator', testTxt.includes('连接成功') && /\d+\s*ms/.test(testTxt) && testTxt.includes('mock-translator'), testTxt);
    recordCheck(entry, '测试连接确实请求了本地 mock 服务', aiRequests.length === reqBefore + 1, `requests +${aiRequests.length - reqBefore}`);
    data.aiTest = { result: testTxt, latencyText: (testTxt.match(/\d+\s*ms/) || [''])[0] };

    await page.locator('.set-ai [data-ai-save]').click();
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('AI 翻译设置已保存')), { timeout: 6000, label: 'ai-save-toast' });
    await page.waitForFunction(() => (document.querySelector('.set-ai [data-ai-status-badge]')?.textContent || '').trim() === '已配置', null, { timeout: 5000 });
    const pageBadge = (await page.locator('#set-ai-title').locator('xpath=..').innerText()).trim();
    recordCheck(entry, '保存后状态徽章变为「已配置」', pageBadge.includes('已配置'), pageBadge.replace(/\s+/g, ' '));
    await dismissToasts(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    const after = await page.evaluate(() => ({
      badge: (document.querySelector('.set-ai [data-ai-status-badge]')?.textContent || '').trim(),
      baseUrl: document.querySelector('.set-ai [data-ai-baseurl]').value,
      apiKey: document.querySelector('.set-ai [data-ai-apikey]').value,
      apiKeyType: document.querySelector('.set-ai [data-ai-apikey]').type,
      model: document.querySelector('.set-ai [data-ai-model]').value,
      target: document.querySelector('.set-ai [data-ai-target]').value,
      stream: document.querySelector('.set-ai [data-ai-switch="stream"]').getAttribute('aria-checked'),
      enabled: document.querySelector('.set-ai [data-ai-switch="enabled"]').getAttribute('aria-checked'),
    }));
    const db = await readDB(page);
    const ai = db.settings[0]?.ai || {};
    recordCheck(
      entry,
      '刷新后 AI 配置持久化（模型/地址/语言/流式/启用；Key 为空、密码框）',
      after.badge === '已配置' && after.baseUrl === mockBase && after.apiKey === '' && after.apiKeyType === 'password' && after.model === 'mock-translator' && after.target === '简体中文' && after.stream === 'true' && after.enabled === 'true' && ai.provider === 'custom' && ai.baseUrl === mockBase && ai.apiKey === '' && ai.model === 'mock-translator' && ai.targetLanguage === '简体中文' && ai.stream === true && ai.enabled === true,
      `${JSON.stringify(after)} db.ai=${JSON.stringify({ provider: ai.provider, baseUrl: ai.baseUrl, apiKey: ai.apiKey, model: ai.model, targetLanguage: ai.targetLanguage, stream: ai.stream, enabled: ai.enabled })}`,
    );
    data.aiConfig = { provider: ai.provider, baseUrl: ai.baseUrl, apiKey: ai.apiKey, model: ai.model, targetLanguage: ai.targetLanguage, stream: ai.stream, enabled: ai.enabled };
  });

  // -------------------------------------------------------------------------
  // C12b 设置页「英语阅读」卡片（英语水平 / 单词透镜开关）—— v1.0.1 新增
  // -------------------------------------------------------------------------
  await runStep('C12b', '/settings 英语阅读卡片（v1.0.2 / CEFR A1–C2）：位于 AI 与阅读统计之间；v1.0.2 新说明/阈值规则提示条/署名脚注；6 个等级选项且默认 B1+透镜开；切 A1/C2/B1 立即持久化并 toast；方向键循环；关闭透镜刷新保持；恢复开启并截图 settings-english.png', async (entry) => {
    await dismissToasts(page);
    const cardState = () =>
      page.evaluate(() => {
        const sec = document.querySelector('section.set-english') || document.querySelector('.set-english');
        if (!sec) return null;
        const levels = Array.from(sec.querySelectorAll('[data-english-level-option]')).map((b) => ({ id: b.getAttribute('data-english-level-option'), checked: b.getAttribute('aria-checked'), role: b.getAttribute('role'), text: (b.textContent || '').replace(/\s+/g, ' ').trim() }));
        const toggle = sec.querySelector('[data-word-lens-toggle]');
        return {
          title: (sec.querySelector('#set-english-title, .set-card-title')?.textContent || '').trim(),
          badge: (sec.querySelector('.set-card-title-row .badge')?.textContent || '').replace(/\s+/g, ' ').trim(),
          levels,
          toggle: toggle ? { checked: toggle.getAttribute('aria-checked'), role: toggle.getAttribute('role') } : null,
          sub: (sec.querySelector('.set-card-sub')?.textContent || '').replace(/\s+/g, ' ').trim(),
          note: (sec.querySelector('.set-level-note')?.textContent || '').replace(/\s+/g, ' ').trim(),
          hint: (sec.querySelector('.set-english-foot')?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
    const order = await page.evaluate(() => Array.from(document.querySelectorAll('.settings-stack > section')).map((s) => String(s.className)));
    const idxEnglish = order.findIndex((c) => /set-english/.test(c));
    const idxAi = order.findIndex((c) => /set-ai/.test(c));
    const idxReading = order.findIndex((c) => /set-reading/.test(c));
    recordCheck(entry, '「英语阅读」卡片位于「AI 翻译」与「阅读与统计」之间（section.panel.set-card.set-english）', idxEnglish > idxAi && idxEnglish < idxReading && idxAi >= 0 && idxReading >= 0, `card order=${order.map((c) => c.replace('panel set-card ', '')).join(' → ')}`);
    const st0 = await cardState();
    const CEFR_IDS = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
    const cefrCopy = `${st0?.sub || ''} ${st0?.hint || ''}`;
    recordCheck(
      entry,
      '英语阅读卡片：标题「英语阅读」；CEFR 6 个 role=radio 等级选项（A1/A2/B1/B2/C1/C2，含中文提示）且默认选中 B1；role=switch 透镜开关默认开；徽章「B1 · 单词透镜已开启」；文案含 CEFR',
      !!st0 && st0.title === '英语阅读' && st0.levels.length === 6 && st0.levels.every((l) => l.role === 'radio') && CEFR_IDS.every((id) => st0.levels.some((l) => l.id === id && l.text.toUpperCase().startsWith(id.toUpperCase()))) && st0.levels.find((l) => l.id === 'b1')?.checked === 'true' && st0.levels.filter((l) => l.checked === 'true').length === 1 && st0.toggle?.role === 'switch' && st0.toggle?.checked === 'true' && st0.badge.includes('B1') && st0.badge.includes('已开启') && /CEFR/.test(cefrCopy),
      JSON.stringify({ badge: st0?.badge, levels: st0?.levels.map((l) => `${l.id}:${l.text.slice(0, 8)}`), cefr: /CEFR/.test(cefrCopy) }),
    );
    const db0 = await readDB(page);
    recordCheck(entry, 'DB 初始 settings.englishLevel=b1 / wordLensEnabled=true', db0.settings[0]?.englishLevel === 'b1' && db0.settings[0]?.wordLensEnabled === true, JSON.stringify({ englishLevel: db0.settings[0]?.englishLevel, wordLensEnabled: db0.settings[0]?.wordLensEnabled }));
    const v102Copy = { sub: st0?.sub || '', note: st0?.note || '', foot: st0?.hint || '' };
    recordCheck(
      entry,
      'v1.0.2 英语阅读新文案：说明含「内置离线 CEFR 词表（CEFR-J / Octanove，约 8,800 词，含音标、中文释义与例句）」；规则提示条含「按当前等级及以上」「选 B1 会标注 B1–C2」「等级越低标注越密」「C2 只标 C2」；脚注署名 CEFR-J / Octanove / WordMaster（THIRD_PARTY_NOTICES.md）',
      v102Copy.sub.includes('内置离线 CEFR 词表') && v102Copy.sub.includes('CEFR-J / Octanove') && v102Copy.sub.includes('约 8,800 词') && v102Copy.sub.includes('音标') && v102Copy.sub.includes('中文释义与例句') &&
        v102Copy.note.includes('当前等级及以上') && v102Copy.note.includes('选 B1') && v102Copy.note.includes('B1–C2') && v102Copy.note.includes('生僻') && v102Copy.note.includes('等级越低') && v102Copy.note.includes('越密') && v102Copy.note.includes('C2 只标 C2') &&
        v102Copy.foot.includes('CEFR-J / Octanove / WordMaster') && v102Copy.foot.includes('THIRD_PARTY_NOTICES.md'),
      JSON.stringify({ sub: v102Copy.sub.slice(0, 70), note: v102Copy.note.slice(0, 90), foot: v102Copy.foot.slice(0, 90) }),
    );

    // 切 A1
    await page.locator('.set-english [data-english-level-option="a1"]').click();
    await waitFor(async () => (await readDB(page)).settings[0]?.englishLevel === 'a1', { timeout: 6000, label: 'level-a1-db' });
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('英语水平已切换为「A1」')), { timeout: 5000, label: 'level-a1-toast' });
    await page.waitForFunction(() => document.querySelector('[data-english-level-option="a1"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 4000 });
    const stB = await cardState();
    recordCheck(entry, '切到 A1：立即写 DB、toast「英语水平已切换为「A1」…」、aria-checked 与徽章更新为 A1', stB.badge.includes('A1') && stB.levels.find((l) => l.id === 'a1')?.checked === 'true', stB.badge);
    await dismissToasts(page);

    // 切 C2
    await page.locator('.set-english [data-english-level-option="c2"]').click();
    await waitFor(async () => (await readDB(page)).settings[0]?.englishLevel === 'c2', { timeout: 6000, label: 'level-c2-db' });
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('英语水平已切换为「C2」')), { timeout: 5000, label: 'level-c2-toast' });
    const stA = await cardState();
    recordCheck(entry, '切到 C2：立即写 DB、toast、aria-checked 与徽章更新为 C2', stA.badge.includes('C2') && stA.levels.find((l) => l.id === 'c2')?.checked === 'true', stA.badge);
    await dismissToasts(page);

    // 方向键切换（radiogroup：C2 → ArrowRight → 循环回 A1）
    await page.locator('.set-english [data-english-level-option="c2"]').focus();
    await page.keyboard.press('ArrowRight');
    await waitFor(async () => (await readDB(page)).settings[0]?.englishLevel === 'a1', { timeout: 6000, label: 'level-arrow-db' });
    await dismissToasts(page);
    recordCheck(entry, '英语水平 radiogroup 支持方向键切换（C2 → ArrowRight → 循环回 A1）并写入 DB', (await readDB(page)).settings[0]?.englishLevel === 'a1');
    await page.locator('.set-english [data-english-level-option="b1"]').click();
    await waitFor(async () => (await readDB(page)).settings[0]?.englishLevel === 'b1', { timeout: 6000, label: 'level-b1-db' });
    await dismissToasts(page);

    // 关闭单词透镜 + 刷新持久化
    await page.locator('.set-english [data-word-lens-toggle]').click();
    await waitFor(async () => (await readDB(page)).settings[0]?.wordLensEnabled === false, { timeout: 6000, label: 'lens-off-db' });
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('单词透镜已关闭')), { timeout: 5000, label: 'lens-off-toast' });
    const stOff = await cardState();
    recordCheck(entry, '关闭「显示单词透镜」：aria-checked=false、toast「单词透镜已关闭」、DB=false、徽章含已关闭', stOff.toggle?.checked === 'false' && stOff.badge.includes('已关闭'), JSON.stringify({ badge: stOff.badge, toggle: stOff.toggle?.checked }));
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.set-english [data-word-lens-toggle]', { timeout: 20000 });
    await sleep(350);
    const stOffR = await cardState();
    recordCheck(entry, '刷新后：英语水平仍为 B1、单词透镜仍关闭', stOffR.toggle?.checked === 'false' && stOffR.levels.find((l) => l.id === 'b1')?.checked === 'true' && (await readDB(page)).settings[0]?.wordLensEnabled === false, JSON.stringify({ badge: stOffR.badge, toggle: stOffR.toggle?.checked }));

    // 重新开启 + 刷新保持
    await page.locator('.set-english [data-word-lens-toggle]').click();
    await waitFor(async () => (await readDB(page)).settings[0]?.wordLensEnabled === true, { timeout: 6000, label: 'lens-on-db' });
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('单词透镜已开启')), { timeout: 5000, label: 'lens-on-toast' });
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.set-english [data-word-lens-toggle]', { timeout: 20000 });
    await sleep(350);
    const stOnR = await cardState();
    const dbOnR = await readDB(page);
    recordCheck(entry, '重新开启透镜并刷新：toggle=true、englishLevel=b1 持久化', stOnR.toggle?.checked === 'true' && stOnR.badge.includes('已开启') && dbOnR.settings[0]?.wordLensEnabled === true && dbOnR.settings[0]?.englishLevel === 'b1', JSON.stringify({ badge: stOnR.badge, englishLevel: dbOnR.settings[0]?.englishLevel, wordLensEnabled: dbOnR.settings[0]?.wordLensEnabled }));

    // settings-english.png：英语阅读卡片（卡片区域截图）
    if (WANT_SCREENSHOTS) {
      await page.evaluate(() => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())).catch(() => {});
      await page.locator('section.set-english').scrollIntoViewIfNeeded();
      await sleep(600);
      await dismissToasts(page);
      await fsp.mkdir(SHOTS_DIR, { recursive: true });
      await page.locator('section.set-english').screenshot({ path: path.join(SHOTS_DIR, 'settings-english.png') });
      log('   shot saved: docs/screenshots/settings-english.png (section.set-english)');
    }
    data.englishSettings = { order: order.map((c) => c.replace('panel set-card ', '')), defaultState: st0, copy: v102Copy, afterOffReload: stOffR, afterOnReload: stOnR };
  });

  // -------------------------------------------------------------------------
  // C13 The Lantern Library：单段流式翻译、内联显示、缓存、刷新后不再请求
  // -------------------------------------------------------------------------
  let lanternBookId = 'sample-lantern-library';
  let firstParaId = 0;
  let totalTranslatable = 0;
  let naturalZhText = '';
  await runStep('C13', '打开 The Lantern Library：先真实阅读一小段，再对首段触发翻译（mock 流式），译文内联显示、写入缓存，刷新后缓存仍在且不发请求', async (entry) => {
    await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded' });
    await waitLibraryReady(page);
    await dismissToasts(page);
    await openBookFromLibrary(page, 'The Lantern Library');
    await sleep(500);
    const db0 = await readDB(page);
    const lantern = db0.books.find((b) => b.id === lanternBookId);
    data.lanternMeta = { chapters: lantern.chapters.map((c) => ({ title: c.title, words: c.wordCount })), totalWords: lantern.totalWords };
    recordCheck(entry, '打开英文书：首章标题正确', (await page.locator('.reader-chapter-title').innerText()).trim() === lantern.chapters[0].title, (await page.locator('.reader-chapter-title').innerText()).trim());

    // v1.0.1：英文书默认两端对齐 + 自动断词（data-reader-lang="en" / 正文 lang="en"）
    const enTypo = await page.evaluate(() => {
      const root = document.querySelector('[data-reader-root]');
      const chapter = document.querySelector('.reader-chapter');
      const prose = document.querySelector('.reader-prose');
      const cs = getComputedStyle(prose);
      return {
        rootLang: root.getAttribute('data-reader-lang'),
        alignAttr: root.getAttribute('data-reader-align'),
        chapterLang: chapter?.getAttribute('lang'),
        proseLang: prose?.getAttribute('lang'),
        textAlign: cs.textAlign,
        hyphens: cs.hyphens || '',
        webkitHyphens: cs.webkitHyphens || '',
        textJustify: cs.textJustify,
        overflowWrap: cs.overflowWrap,
        wordBreak: cs.wordBreak,
      };
    });
    data.enTypo = enTypo;
    recordCheck(entry, '英文书默认排版：data-reader-lang="en"、章节与正文 lang="en"、text-align=justify、hyphens=auto（自动断词）、text-justify=inter-word、overflow-wrap=normal', enTypo.rootLang === 'en' && enTypo.alignAttr === 'justify' && enTypo.chapterLang === 'en' && enTypo.proseLang === 'en' && enTypo.textAlign === 'justify' && (enTypo.hyphens === 'auto' || enTypo.webkitHyphens === 'auto') && (enTypo.textJustify === 'inter-word' || enTypo.textJustify === 'auto') && enTypo.overflowWrap === 'normal' && enTypo.wordBreak === 'normal', JSON.stringify(enTypo));

    // v1.0.1：单词透镜默认开启（CEFR B1）—— 英文正文单词渲染 ruby.word-lens（上方小号中文释义）
    const lens0 = await page.evaluate(() => {
      const rubies = Array.from(document.querySelectorAll('ruby.word-lens'));
      const CJK = /[\u3400-\u9fff]/;
      return {
        count: rubies.length,
        words: rubies.map((r) => r.getAttribute('data-word') || ''),
        allRoleButton: rubies.every((r) => r.getAttribute('role') === 'button' && r.getAttribute('tabindex') === '0'),
        allHaveGloss: rubies.every((r) => CJK.test(r.querySelector('rt')?.textContent || '')),
        allHaveAria: rubies.every((r) => {
          const aria = r.getAttribute('aria-label') || '';
          const w = r.getAttribute('data-word') || '\u0000';
          return aria.includes('：') && aria.includes(w) && CJK.test(aria);
        }),
        inEnProse: rubies.every((r) => !!r.closest('.reader-prose[lang="en"]')),
        sample: rubies.slice(0, 6).map((r) => `${r.getAttribute('data-word')}=${(r.querySelector('rt')?.textContent || '').trim()}`),
      };
    });
    data.lensChapter0Default = { count: lens0.count, uniqueWords: Array.from(new Set(lens0.words)).sort(), sample: lens0.sample };
    recordCheck(entry, '单词透镜默认开启（CEFR B1）：英文正文渲染 ruby.word-lens（数量 > 0），均带 data-word / role=button / tabindex=0 / aria-label / 中文 rt 释义且位于 lang="en" 正文内', lens0.count > 0 && lens0.allRoleButton && lens0.allHaveGloss && lens0.allHaveAria && lens0.inEnProse, JSON.stringify({ count: lens0.count, sample: lens0.sample, allRoleButton: lens0.allRoleButton, allHaveGloss: lens0.allHaveGloss, allHaveAria: lens0.allHaveAria, inEnProse: lens0.inEnProse }));

    const ids = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('[data-source-block]'));
      const paras = nodes.filter((n) => n.getAttribute('data-block-type') === 'paragraph' && n.getAttribute('data-translatable') === 'true');
      return {
        firstPara: paras.length ? Number(paras[0].dataset.blockId) : null,
        translatable: document.querySelectorAll('[data-source-block][data-translatable="true"]').length,
        totalBlocks: nodes.length,
        scrollTop: document.querySelector('[data-reader-scroll]').scrollTop,
      };
    });
    firstParaId = ids.firstPara;
    totalTranslatable = ids.translatable;
    recordCheck(entry, '找到首段与可翻译块数量', firstParaId !== null && totalTranslatable >= 6, `firstParaId=${firstParaId} translatable=${totalTranslatable} blocks=${ids.totalBlocks}`);

    // 真实阅读 ~8 秒，产生 The Lantern Library 的真实 session（只滚到约一半，保留未读前沿给后续阅读）
    // 点击正文左侧空白边距建立交互（避免点中 ruby 弹出词典），再把鼠标移回正文中心滚动
    await page.mouse.click(150, 480);
    await page.mouse.move(700, 480);
    const t0 = Date.now();
    const preLanternIds = new Set((await getBookState(page, 'sample-lantern-library')).sessions.map((s) => s.id));
    let k = 0;
    while (Date.now() - t0 < 8200) {
      await sleep(1650);
      const sc = await getScroll(page);
      if (sc.scrollTop < sc.maxScroll * 0.5) {
        await page.mouse.wheel(0, 250 + (k % 2) * 30);
        k += 1;
      }
    }
    await sleep(500);
    const scRead = await getScroll(page);
    // 轮询等节流落库：本次新会话 activeMs ≥ 5s 且 wordsRead > 0（章节未读完）
    const stRead = await waitBookState(page, 'sample-lantern-library', (st) => {
      const cur = st.latest;
      return cur && !preLanternIds.has(cur.id) && cur.activeMs >= 5000 && cur.wordsRead > 0 ? st : false;
    }, { timeout: 11000, interval: 350, label: 'lantern-session-save' });
    const lr = stRead.latest;
    const lrWpm = sessionWpm(lr);
    recordCheck(entry, '英文书真实阅读落库：新会话 activeMs ≥ 5s、wordsRead > 0 且 < 整章字数（保留后续阅读空间）', lr.activeMs >= 5000 && lr.wordsRead > 0 && lr.wordsRead < lantern.chapters[0].wordCount && lrWpm > 0 && scRead.scrollTop < scRead.maxScroll - 10, `activeMs=${lr.activeMs}ms wpm=${lrWpm.toFixed(0)} 词/分钟 wordsRead=${lr.wordsRead}/${lantern.chapters[0].wordCount} scrollTop=${Math.round(scRead.scrollTop)}/${Math.round(scRead.maxScroll)}`);
    data.lanternRead = { wheels: k, session: { id: lr.id, activeMs: lr.activeMs, wordsRead: lr.wordsRead, wpm: Number(lrWpm.toFixed(1)) }, scrollTop: Math.round(scRead.scrollTop), maxScroll: Math.round(scRead.maxScroll) };
    // 回到章首（真实向上滚动）
    for (let j = 0; j < 10; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(220);
    }
    await sleep(500);

    const reqBefore = aiRequests.length;
    await hoverParagraphAction(page, firstParaId, 'translate');

    // 采样流式文本
    const samples = [];
    let busySeen = false;
    let skeletonSeen = false;
    const pollStart = Date.now();
    let finished = false;
    while (Date.now() - pollStart < 12000) {
      const s = await page.evaluate((id) => {
        const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-translation`);
        const txt = t?.querySelector('.reader-translation-text')?.textContent || '';
        return {
          exists: !!t,
          text: txt,
          busy: t?.getAttribute('aria-busy') === 'true',
          skeleton: !!t?.querySelector('.reader-trans-skeleton'),
          cursor: !!t?.querySelector('.reader-trans-cursor'),
        };
      }, firstParaId);
      if (s.exists) {
        if (s.busy) busySeen = true;
        if (s.skeleton) skeletonSeen = true;
        const prev = samples[samples.length - 1];
        if (!prev || prev.text !== s.text || prev.busy !== s.busy) samples.push({ at: Date.now() - pollStart, text: s.text, len: s.text.length, busy: s.busy, cursor: s.cursor });
        if (!s.busy && s.text.length > 0) {
          await sleep(160);
          const again = await page.evaluate((id) => document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-translation`)?.getAttribute('aria-busy'), firstParaId);
          if (again !== 'true') {
            finished = true;
            break;
          }
        }
      }
      await sleep(40);
    }
    const textLens = Array.from(new Set(samples.filter((s) => s.len > 0 && s.busy === false || s.len > 0).map((s) => s.len))).sort((a, b) => a - b);
    const finalText = samples.length ? samples[samples.length - 1].text : '';
    naturalZhText = finalText;
    const growingSamples = samples.filter((s) => s.len > 0 && s.len < finalText.length).length;
    data.translation.single = { blockId: firstParaId, requestDelta: aiRequests.length - reqBefore, sampleCount: samples.length, growingSamples, distinctLengths: textLens.slice(0, 12), busySeen, skeletonSeen, finalLength: finalText.length, finalText: finalText.slice(0, 80) };
    recordCheck(entry, '单段翻译发起 1 次 mock 请求并最终完成', finished && aiRequests.length === reqBefore + 1 && finalText.length > 10, `requests +${aiRequests.length - reqBefore}；字数 ${finalText.length}`);
    recordCheck(entry, '流式逐渐出现（采样到加载态/骨架与多个递增文本片段）', (busySeen || skeletonSeen) && growingSamples >= 1 && samples.length >= 3, `samples=${samples.length} growing=${growingSamples} lengths=${textLens.slice(0, 8).join(',')}`);
    recordCheck(entry, '首段返回 mock 内置自然中文译文（含「马罗比」）', finalText.includes('马罗比') && finalText.includes('提灯'), finalText.slice(0, 46));

    const inline = await page.evaluate((id) => {
      const wrapper = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"]`);
      const srcEl = wrapper?.querySelector('.reader-source');
      const trans = wrapper?.querySelector('[data-translation-block]');
      const eyebrow = trans?.querySelector('.reader-translation-eyebrow')?.textContent || '';
      const sr = srcEl?.getBoundingClientRect();
      const tr = trans?.getBoundingClientRect();
      return { inWrapper: !!trans, afterSource: !!(sr && tr && tr.top >= sr.bottom - 2), eyebrow: eyebrow.replace(/\s+/g, ' ').trim(), label: trans?.getAttribute('aria-label'), busy: trans?.getAttribute('aria-busy') };
    }, firstParaId);
    recordCheck(entry, '译文内联显示在原文段落正下方，眉题含「AI 译文 · 简体中文 · mock-translator」', inline.inWrapper && inline.afterSource && inline.eyebrow.includes('AI 译文 · 简体中文') && inline.eyebrow.includes('mock-translator') && inline.label === 'AI 译文' && inline.busy === 'false', JSON.stringify(inline));

    const entryDb = await pollDB(page, (db) => db.translations.find((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文' && t.blockId === firstParaId), { label: 'translation-cache' });
    recordCheck(entry, '译文写入 IndexedDB translations（key 含书名/章/语言/段落，model=mock-translator）', entryDb && entryDb.text === finalText && entryDb.model === 'mock-translator' && entryDb.key === `${lanternBookId}:0:简体中文:${firstParaId}`, `key=${entryDb?.key}`);

    // 刷新后缓存仍在，且不发新请求
    const reqBeforeReload = aiRequests.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await page.waitForFunction(
      ({ id, text }) => (document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-translation-text`)?.textContent || '') === text,
      { id: firstParaId, text: finalText },
      { timeout: 8000 },
    );
    await sleep(1400);
    recordCheck(entry, '刷新后译文直接来自缓存（无骨架、无新 AI 请求）', aiRequests.length === reqBeforeReload && (await page.locator(`.reader-block[data-block-wrapper-id="${firstParaId}"] [data-translation-block]`).count()) === 1, `新增请求=${aiRequests.length - reqBeforeReload}`);
    const dbR = await readDB(page);
    recordCheck(entry, '刷新后 DB translations 仍为 1 条（本章）', dbR.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === 1);
  });

  // -------------------------------------------------------------------------
  // C14 整章翻译 / 进度 / 隐藏显示 / 清除 / 取消
  // -------------------------------------------------------------------------
  await runStep('C14', '整章翻译（进度/完成持久化）、隐藏/显示译文、清除本章译文、取消进行中的整章任务', async (entry) => {
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    const panel0 = await page.evaluate(() => ({
      status: document.querySelector('[data-ai-status]')?.getAttribute('data-ai-status'),
      badge: (document.querySelector('.reader-ai-status-badge')?.textContent || '').trim(),
      meta: (document.querySelector('.reader-ai-status-meta')?.textContent || '').replace(/\s+/g, ' ').trim(),
      toggle: document.querySelector('[data-ai-toggle-visibility]')?.getAttribute('aria-checked'),
      desc: (document.querySelector('.reader-ai-toggle-desc')?.textContent || '').trim(),
    }));
    recordCheck(entry, 'AI 面板：已配置 / mock-translator · 简体中文 / 显示译文开 / 本章已有 1 段译文', panel0.status === 'configured' && panel0.badge === '已配置' && panel0.meta.includes('mock-translator') && panel0.meta.includes('简体中文') && panel0.toggle === 'true' && panel0.desc.includes('本章已有 1 段译文'), JSON.stringify(panel0));

    const candidates = totalTranslatable - 1;
    const reqBeforeChapter = aiRequests.length;
    await page.locator('[data-ai-action="translate-chapter"]').click();
    const progressSamples = [];
    const toastLog = [];
    await waitFor(async () => (await page.locator('[data-ai-progress]').count()) > 0 || (await page.locator('[data-ai-action="translate-chapter"]').isDisabled()), { timeout: 3000, label: 'chapter-job-start' });
    const jobStart = Date.now();
    let done = false;
    while (Date.now() - jobStart < 90000) {
      const st = await page.evaluate(() => {
        const prog = document.querySelector('[data-ai-progress]');
        return {
          active: !!prog,
          count: (document.querySelector('[data-ai-progress-count]')?.textContent || '').trim(),
          valueNow: document.querySelector('[data-ai-progress] [role="progressbar"]')?.getAttribute('aria-valuenow'),
          toasts: Array.from(document.querySelectorAll('.toast')).map((t) => (t.textContent || '').replace(/\s+/g, ' ').trim()),
        };
      });
      for (const t of st.toasts) if (!toastLog.includes(t)) toastLog.push(t);
      if (st.active && st.count) {
        const last = progressSamples[progressSamples.length - 1];
        if (last !== st.count) progressSamples.push(st.count);
      }
      if (!st.active && progressSamples.length > 0) {
        done = true;
        break;
      }
      await sleep(90);
    }
    await sleep(500);
    const dbAfter = await pollDB(
      page,
      (db) => {
        const list = db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文');
        return list.length >= totalTranslatable ? db : false;
      },
      { timeout: 12000, label: 'chapter-translations-db' },
    ).catch(() => null);
    const dbFull = dbAfter || (await readDB(page));
    const zhList = dbFull.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文');
    const domCount = await page.locator('[data-translation-block]').count();
    const reqUsed = aiRequests.length - reqBeforeChapter;
    data.translation.chapter = { totalTranslatable, candidates, progressSamples, requestsUsed: reqUsed, dbCount: zhList.length, domCount, toastLog: toastLog.filter((t) => t.includes('翻译')), allNonEmpty: zhList.every((t) => t.text && t.text.trim().length > 0) };
    const progressDone = progressSamples.map((s) => Number(s.split('/')[0].trim()));
    const lastDone = progressDone.length ? progressDone[progressDone.length - 1] : -1;
    const progressFormatOk = progressSamples.length > 0 && progressSamples.every((s) => s.endsWith(`/ ${candidates}`));
    const monotonic = progressDone.every((v, i) => i === 0 || v >= progressDone[i - 1]);
    // 最后一段完成时任务立刻 active=false，进度条随之卸载，因此最后一个可见进度可能是 N-1 或 N
    recordCheck(entry, '整章翻译观察到进度（完成数/总数递增）并最终完成', done && progressFormatOk && progressDone[0] === 0 && monotonic && lastDone >= candidates - 1, `samples: ${progressSamples.slice(0, 10).join(' → ')}${progressSamples.length > 10 ? ' …' : ''}（完成后卸载进度条，DB/面板显示最终 ${totalTranslatable} 段）`);
    recordCheck(entry, `整章翻译完成：DB 译文 ${totalTranslatable} 段（跳过已有 1 段，仅请求 ${candidates} 段）`, zhList.length === totalTranslatable && reqUsed === candidates && domCount === totalTranslatable && zhList.every((t) => t.text.trim().length > 0), `DB=${zhList.length}/${totalTranslatable} dom=${domCount} requests=${reqUsed} candidates=${candidates}`);
    recordCheck(entry, '整章完成 toast 出现「整章翻译完成」', toastLog.some((t) => t.includes('整章翻译完成')), toastLog.filter((t) => t.includes('翻译')).join(' || ').slice(0, 120));
    const panelDesc = (await page.locator('.reader-ai-toggle-desc').innerText()).trim();
    recordCheck(entry, 'AI 面板同步显示「本章已有 N 段译文」', panelDesc.includes(`本章已有 ${totalTranslatable} 段译文`), panelDesc);

    // 隐藏 / 显示
    await page.locator('[data-ai-toggle-visibility]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-translation-block]').length === 0, null, { timeout: 4000 });
    const hiddenDb = await readDB(page);
    const toggleHidden = await page.locator('[data-ai-toggle-visibility]').getAttribute('aria-checked');
    recordCheck(entry, '隐藏译文：译文从页面消失但缓存保留（DB 仍 N 条）', toggleHidden === 'false' && hiddenDb.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0).length === totalTranslatable, `toggle=${toggleHidden} db=${hiddenDb.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0).length}`);
    await page.locator('[data-ai-toggle-visibility]').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-translation-block]').length === n, totalTranslatable, { timeout: 4000 });
    recordCheck(entry, '显示译文：全部译文重新出现', true, `count=${totalTranslatable}`);

    // 清除本章译文
    const reqBeforeClear = aiRequests.length;
    await page.locator('[data-ai-action="clear"]').click();
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes(`已清除本章 ${totalTranslatable} 段译文缓存`)), { timeout: 6000, label: 'clear-toast' });
    await pollDB(page, (db) => db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === 0, { label: 'clear-db' });
    await page.waitForFunction(() => document.querySelectorAll('[data-translation-block]').length === 0, null, { timeout: 4000 });
    recordCheck(entry, '清除本章译文：页面译文消失、DB 缓存清空、无额外 AI 请求', (await page.locator('[data-translation-block]').count()) === 0 && aiRequests.length === reqBeforeClear, `toast + db=0，requests +${aiRequests.length - reqBeforeClear}`);
    await dismissToasts(page);

    // 取消进行中的整章任务（主动 abort 会产生被浏览器标记为 ERR_ABORTED 的请求，属于预期）
    const reqBeforeCancel = aiRequests.length;
    await page.locator('[data-ai-action="translate-chapter"]').click();
    await page.waitForSelector('[data-ai-progress]', { timeout: 4000 });
    await sleep(180);
    await withIntentional(
      'C14',
      (info) => info.kind === 'requestfailed' && /ERR_ABORTED/.test(info.errorText || '') && /\/chat\/completions/.test(info.url || ''),
      async () => {
        await page.locator('[data-ai-action="stop"]').click();
        await page.waitForSelector('[data-ai-progress]', { state: 'detached', timeout: 10000 });
        await sleep(900);
      },
    );
    const summary = await waitFor(async () => {
      const el = await page.locator('[data-ai-summary]').first().innerText().catch(() => '');
      return el && el.includes('已停止翻译') ? el.replace(/\s+/g, ' ').trim() : null;
    }, { timeout: 6000, label: 'cancel-summary' });
    const mCancel = /完成\s+(\d+)\s*\/\s*(\d+)\s*段/.exec(summary);
    const cancelledDone = mCancel ? Number(mCancel[1]) : -1;
    await sleep(700);
    const dbCancel1 = await readDB(page);
    const cancelledInDb = dbCancel1.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length;
    const domCancel1 = await page.locator('[data-translation-block]').count();
    await sleep(1700);
    const dbCancel2 = await readDB(page);
    const cancelledInDb2 = dbCancel2.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length;
    const domCancel2 = await page.locator('[data-translation-block]').count();
    const stopGone = (await page.locator('[data-ai-action="stop"]').count()) === 0 && (await page.locator('[data-ai-action="translate-visible"]').count()) === 1;
    data.translation.cancel = { summary, cancelledDone, cancelledInDb, cancelledInDb2, domCancel1, domCancel2, requestsStarted: aiRequests.length - reqBeforeCancel, stopGone };
    recordCheck(entry, '取消整章任务：立即停止并显示「已停止翻译：完成 X / N 段」', cancelledDone >= 0 && cancelledDone <= totalTranslatable && summary.includes(`/ ${totalTranslatable} 段`), summary);
    recordCheck(entry, '取消后不再继续增加（1.7s 后 DB 译文数与页面译文卡片数不变）', cancelledInDb === cancelledDone && cancelledInDb2 === cancelledInDb && domCancel2 === domCancel1 && cancelledInDb <= 2, `已落库=${cancelledInDb} → ${cancelledInDb2}；dom ${domCancel1} → ${domCancel2}；X=${cancelledDone}`);
    recordCheck(entry, '取消后 UI 恢复（停止按钮消失、可见段落按钮回归）且无 pageerror', stopGone && issues.unexpected.filter((x) => x.phase === 'C14').length === 0, `stopGone=${stopGone}`);
    await dismissToasts(page);

    // 清理：清除取消后残留的缓存，方便后续错误/重试与语言测试
    if ((await page.locator('[data-ai-action="clear"]').isEnabled())) {
      await page.locator('[data-ai-action="clear"]').click();
      await pollDB(page, (db) => db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === 0, { label: 'clear-after-cancel' });
      await sleep(300);
      await dismissToasts(page);
    }
  });

  // -------------------------------------------------------------------------
  // C15 错误（mock-401）→ 可读错误卡片 → 恢复 mock-translator 重试成功
  // -------------------------------------------------------------------------
  await runStep('C15', '模型改为 mock-401：翻译显示可读中文错误卡片不崩溃；恢复 mock-translator 后重试成功', async (entry) => {
    // 通过 AI 面板 → AI 翻译设置 打开弹层
    await page.locator('[data-ai-popover] [data-ai-open-settings]').click();
    await page.waitForSelector('[data-ai-modal]');
    await page.locator('[data-ai-modal] [data-ai-model]').fill('mock-401');
    await page.locator('[data-ai-modal] [data-ai-save]').click();
    await page.waitForSelector('[data-ai-modal]', { state: 'detached', timeout: 6000 });
    await sleep(300);
    await dismissToasts(page);
    const db401 = await readDB(page);
    recordCheck(entry, '模型已切换为 mock-401 并保存', db401.settings[0]?.ai.model === 'mock-401', db401.settings[0]?.ai.model);

    const src = page.locator(`.reader-source[data-block-id="${firstParaId}"]`);
    const errText = await withIntentional(
      'C15',
      (info) => (info.kind === 'http>=400' && info.status === 401) || /401|Unauthorized|Failed to load resource/.test(`${info.text || ''} ${info.url || ''}`),
      async () => {
        await hoverParagraphAction(page, firstParaId, 'translate');
        await page.waitForSelector(`.reader-block[data-block-wrapper-id="${firstParaId}"] .reader-trans-error`, { timeout: 10000 });
        return (await page.locator(`.reader-block[data-block-wrapper-id="${firstParaId}"] .reader-trans-error`).innerText()).replace(/\s+/g, ' ').trim();
      },
    );
    const errState = await page.evaluate((id) => ({
      card: !!document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-trans-error[role="alert"]`),
      retryBtn: !!document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-trans-retry`),
      text: (document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-translation-text`)?.textContent || ''),
      alive: !!document.querySelector('[data-reader-scroll]') && !!document.querySelector('[data-reader-scroll] .reader-block'),
    }), firstParaId);
    const dbErr = await readDB(page);
    recordCheck(entry, '错误以可读中文卡片显示在段落下方（含 401 说明与「重试」按钮），无错误译文', errState.card && errState.retryBtn && errText.includes('翻译失败') && /401/.test(errText) && /API Key|密钥|验证失败|认证失败/.test(errText) && errState.text === '', errText.slice(0, 90));
    recordCheck(entry, '错误不会落库、页面不崩溃', errState.alive && dbErr.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === 0, `alive=${errState.alive} db=${dbErr.translations.length}`);
    data.translation.error401 = { errorText: errText };

    // 恢复 mock-translator
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    await page.locator('[data-ai-popover] [data-ai-open-settings]').click();
    await page.waitForSelector('[data-ai-modal]');
    await page.locator('[data-ai-modal] [data-ai-model]').fill('mock-translator');
    await page.locator('[data-ai-modal] [data-ai-save]').click();
    await page.waitForSelector('[data-ai-modal]', { state: 'detached', timeout: 6000 });
    await sleep(300);
    await dismissToasts(page);
    await src.scrollIntoViewIfNeeded();
    await src.locator('.reader-prose').first().hover();
    await src.locator('.reader-block[data-block-wrapper-id="x"]').count().catch(() => {});
    await page.locator(`.reader-block[data-block-wrapper-id="${firstParaId}"] .reader-trans-retry`).click();
    await page.waitForFunction(
      (id) => {
        const w = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"]`);
        const txt = w?.querySelector('.reader-translation-text')?.textContent || '';
        return txt.includes('马罗比') && !w.querySelector('.reader-trans-error') && w.querySelector('[data-translation-block]')?.getAttribute('aria-busy') === 'false';
      },
      firstParaId,
      { timeout: 12000 },
    );
    const dbRetry = await readDB(page);
    const retryEntry = dbRetry.translations.find((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文' && t.blockId === firstParaId);
    const errGone = (await page.locator(`.reader-block[data-block-wrapper-id="${firstParaId}"] .reader-trans-error`).count()) === 0;
    recordCheck(entry, '恢复 mock-translator 后点击「重试」成功：错误卡片消失、自然中文译文出现并缓存', errGone && !!retryEntry && retryEntry.text.includes('马罗比') && retryEntry.model === 'mock-translator', retryEntry ? `len=${retryEntry.text.length} model=${retryEntry.model}` : 'no cache');
    const cfg = (await readDB(page)).settings[0]?.ai;
    recordCheck(entry, '模型已恢复为 mock-translator', cfg?.model === 'mock-translator', cfg?.model);
    data.translation.retry = { ok: errGone && !!retryEntry, textLength: retryEntry?.text.length };
  });

  // -------------------------------------------------------------------------
  // C16 切换目标语言按语言分别缓存
  // -------------------------------------------------------------------------
  await runStep('C16', '切换目标语言为 日本語：不复用中文译文，按语言分别缓存；切回简体中文命中缓存不再请求', async (entry) => {
    const openSettingsModal = async () => {
      await page.locator('[data-toolbar-action="ai"]').click();
      await page.waitForSelector('[data-ai-popover]');
      await page.locator('[data-ai-popover] [data-ai-open-settings]').click();
      await page.waitForSelector('[data-ai-modal]');
    };
    await openSettingsModal();
    await page.locator('[data-ai-modal] [data-ai-target]').selectOption({ label: '日本語' });
    await page.locator('[data-ai-modal] [data-ai-save]').click();
    await page.waitForSelector('[data-ai-modal]', { state: 'detached', timeout: 6000 });
    await sleep(900);
    const dbJa = await readDB(page);
    const zhCount = dbJa.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length;
    const jaCount0 = dbJa.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '日本語').length;
    const shown0 = await page.locator('[data-translation-block]').count();
    recordCheck(entry, '切到 日本語 后：已有中文译文（DB 1 条）不被复用/展示，日语缓存为空', zhCount === 1 && jaCount0 === 0 && shown0 === 0, `zh=${zhCount} ja=${jaCount0} dom=${shown0}`);

    const reqBeforeJa = aiRequests.length;
    await hoverParagraphAction(page, firstParaId, 'translate');
    await page.waitForFunction(
      (id) => {
        const w = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"]`);
        const t = w?.querySelector('[data-translation-block]');
        return !!t && t.getAttribute('aria-busy') === 'false' && (t.querySelector('.reader-translation-text')?.textContent || '').length > 10;
      },
      firstParaId,
      { timeout: 10000 },
    );
    await sleep(300);
    const jaInfo = await page.evaluate((id) => {
      const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
      return { text: (t?.querySelector('.reader-translation-text')?.textContent || '').trim(), eyebrow: (t?.querySelector('.reader-translation-eyebrow')?.textContent || '').replace(/\s+/g, ' ').trim() };
    }, firstParaId);
    const dbJa2 = await readDB(page);
    const jaEntries = dbJa2.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '日本語');
    recordCheck(entry, '日本語 翻译返回 mock 【模拟译文】+ 原文（非中文译文），眉题显示「AI 译文 · 日本語」', jaInfo.text.startsWith('【模拟译文】') && jaInfo.text.includes('The lantern in the upper window') && !jaInfo.text.includes('马罗比') && jaInfo.eyebrow.includes('AI 译文 · 日本語'), `${jaInfo.eyebrow} | ${jaInfo.text.slice(0, 50)}`);
    recordCheck(entry, '日语译文按语言单独缓存（日本語 1 条 + 简体中文 1 条共存，请求 +1）', jaEntries.length === 1 && jaEntries[0].targetLanguage === '日本語' && aiRequests.length === reqBeforeJa + 1 && dbJa2.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === 1, `ja=${jaEntries.length} requests+${aiRequests.length - reqBeforeJa}`);

    // 切回简体中文
    await openSettingsModal();
    await page.locator('[data-ai-modal] [data-ai-target]').selectOption({ label: '简体中文' });
    await page.locator('[data-ai-modal] [data-ai-save]').click();
    await page.waitForSelector('[data-ai-modal]', { state: 'detached', timeout: 6000 });
    await page.waitForFunction(
      ({ id, text }) => (document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-translation-text`)?.textContent || '') === text,
      { id: firstParaId, text: naturalZhText },
      { timeout: 6000 },
    );
    const reqBeforeSwitchBack = aiRequests.length;
    await sleep(1200);
    const backInfo = await page.evaluate((id) => {
      const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
      return { text: (t?.querySelector('.reader-translation-text')?.textContent || '').trim(), eyebrow: (t?.querySelector('.reader-translation-eyebrow')?.textContent || '').replace(/\s+/g, ' ').trim() };
    }, firstParaId);
    recordCheck(entry, '切回简体中文：直接命中中文缓存（自然中文译文 + 眉题简体中文），无新增 AI 请求', backInfo.text === naturalZhText && backInfo.eyebrow.includes('AI 译文 · 简体中文') && aiRequests.length === reqBeforeSwitchBack, `eyebrow=${backInfo.eyebrow} requests+${aiRequests.length - reqBeforeSwitchBack}`);
    const dbFinal = await readDB(page);
    data.translation.languages = {
      简体中文: dbFinal.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length,
      日本語: dbFinal.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '日本語').length,
    };
  });

  // -------------------------------------------------------------------------
  // C17 刷新持久化（AI 配置 / 译文缓存 / showTranslations）+ 最终整章翻译与截图
  // -------------------------------------------------------------------------
  await runStep('C17', '整章翻译补齐中文缓存；刷新后 AI 配置、译文缓存、showTranslations 偏好保持（无新请求）；截取 reader-translation.png', async (entry) => {
    // 最终整章翻译（简体中文）
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    const descBefore = await page.locator('.reader-ai-toggle-desc').innerText();
    if (!descBefore.includes(`本章已有 ${totalTranslatable} 段译文`)) {
      await page.locator('[data-ai-action="translate-chapter"]').click();
      await page.waitForSelector('[data-ai-progress]', { timeout: 4000 });
      await page.waitForSelector('[data-ai-progress]', { state: 'detached', timeout: 90000 });
      await pollDB(page, (db) => db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length >= totalTranslatable, { timeout: 12000, label: 'final-zh-translations' });
      await sleep(400);
    }
    await dismissToasts(page);
    const dbZh = await readDB(page);
    const zhAll = dbZh.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文');
    recordCheck(entry, `简体中文整章缓存完整（${totalTranslatable} 段）`, zhAll.length === totalTranslatable && zhAll.every((t) => t.text.trim().length > 0), `count=${zhAll.length}/${totalTranslatable}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-ai-popover]', { state: 'detached' });

    // 关闭显示译文 → 刷新 → 偏好保持（隐藏）
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    await page.locator('[data-ai-toggle-visibility]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-translation-block]').length === 0, null, { timeout: 4000 });
    await sleep(500);
    const reqBeforeReload = aiRequests.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(1300);
    const hiddenState = await page.evaluate(() => ({
      blocks: document.querySelectorAll('[data-translation-block]').length,
      theme: document.querySelector('[data-reader-root]').getAttribute('data-reader-theme'),
    }));
    const dbH = await readDB(page);
    const aiDb = dbH.settings[0]?.ai || {};
    recordCheck(entry, 'showTranslations=false 刷新后保持：译文不显示、缓存仍在、AI 配置仍在', hiddenState.blocks === 0 && dbH.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 0 && t.targetLanguage === '简体中文').length === totalTranslatable && dbH.settings[0]?.reader?.showTranslations === false && aiRequests.length === reqBeforeReload && aiDb.model === 'mock-translator' && aiDb.baseUrl === mockBase && aiDb.targetLanguage === '简体中文' && aiDb.apiKey === '' && aiDb.stream === true && aiDb.enabled === true && hiddenState.theme === 'paper', `dom=${hiddenState.blocks} db=${dbH.translations.length} pref=${dbH.settings[0]?.reader?.showTranslations} req+${aiRequests.length - reqBeforeReload}`);

    // 重新打开显示译文 → 刷新 → 译文从缓存直接显示且无 AI 请求
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    await page.locator('[data-ai-toggle-visibility]').click();
    await page.waitForFunction((n) => document.querySelectorAll('[data-translation-block]').length === n, totalTranslatable, { timeout: 4000 });
    await sleep(450);
    const reqBeforeReload2 = aiRequests.length;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await page.waitForFunction((n) => document.querySelectorAll('[data-translation-block]').length === n, totalTranslatable, { timeout: 8000 });
    await sleep(1400);
    const shownState = await page.evaluate((id) => {
      const w = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"]`);
      return {
        blocks: document.querySelectorAll('[data-translation-block]').length,
        eyebrow: (w?.querySelector('.reader-translation-eyebrow')?.textContent || '').replace(/\s+/g, ' ').trim(),
        firstText: (w?.querySelector('.reader-translation-text')?.textContent || '').trim(),
        firstPara: (document.querySelector(`.reader-source[data-block-id="${id}"] .reader-prose`)?.textContent || '').slice(0, 80),
      };
    }, firstParaId);
    const prefOn = (await readDB(page)).settings[0]?.reader?.showTranslations;
    recordCheck(entry, 'showTranslations=true 刷新后保持：全部译文直接从缓存显示、无骨架、无新 AI 请求', shownState.blocks === totalTranslatable && shownState.eyebrow.includes('AI 译文 · 简体中文') && shownState.firstText === naturalZhText && prefOn === true && aiRequests.length === reqBeforeReload2, `dom=${shownState.blocks} pref=${prefOn} req+${aiRequests.length - reqBeforeReload2}`);

    // 刷新后新会话：以真实阅读产生新的真实会话（The Lantern Library 的又一条真实会话记录，用于统计与截图）
    // 点击正文左侧空白边距建立交互（避免点中 ruby 弹出词典导致滚轮落在浮层上），再把鼠标移回正文中心滚动
    await page.keyboard.press('Escape').catch(() => {});
    await page.mouse.click(150, 480);
    await page.mouse.move(700, 480);
    const preShotIds = new Set((await getBookState(page, 'sample-lantern-library')).sessions.map((s) => s.id));
    const t0 = Date.now();
    let k = 0;
    while (Date.now() - t0 < 10000) {
      await sleep(1600);
      // 兜底：若意外弹出了单词透镜浮层（固定定位会吞掉滚轮），先 Esc 关闭再滚
      if (await page.locator('[data-word-lens-popover]').count()) {
        await page.keyboard.press('Escape');
        await page.mouse.move(700, 480);
        await sleep(150);
      }
      const sc = await getScroll(page);
      // 自适应滚动：滚到接近章末（确保越过 C13 已读前沿 ~780px 产生新读完词数），但留出章末余量
      if (sc.scrollTop < sc.maxScroll - 140) {
        await page.mouse.wheel(0, 320 + (k % 2) * 30);
        k += 1;
      }
    }
    const elapsedShot = Date.now() - t0;
    // 向上滚回章首，让原文首段 + 内联译文同屏（底部已无 HUD）
    for (let j = 0; j < 12; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -640);
      await sleep(200);
    }
    await sleep(900);
    const stShot = await waitBookState(page, 'sample-lantern-library', (st) => {
      const cur = st.latest;
      return cur && !preShotIds.has(cur.id) && cur.activeMs >= 6000 && cur.wordsRead > 0 ? st : false;
    }, { timeout: 16000, interval: 350, label: 'lantern-shot-session' });
    const sessShot = stShot.latest;
    const sessShotWpm = sessionWpm(sessShot);
    const shotInfo = await page.evaluate((id) => {
      const tr = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`)?.getBoundingClientRect();
      const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect();
      return { trTop: tr ? Math.round(tr.top) : null, trBottom: tr ? Math.round(tr.bottom) : null, toolbarBottom: tb ? Math.round(tb.bottom) : null, vw: window.innerWidth, vh: window.innerHeight };
    }, firstParaId);
    const chromeShot = await page.evaluate(inspectReaderChrome);
    await dismissToasts(page);
    recordCheck(entry, '截图前阅读数据已落库（刷新后新会话 activeMs ≥ 6s、wordsRead > 0、速度 > 0）', sessShot.activeMs >= 6000 && sessShot.activeMs <= elapsedShot + 7000 && sessShot.wordsRead > 0 && sessShotWpm > 0, `activeMs=${sessShot.activeMs}ms（实际阅读 ${(elapsedShot / 1000).toFixed(1)}s）wordsRead=${sessShot.wordsRead} wpm=${sessShotWpm.toFixed(0)} 词/分钟`);
    recordCheck(entry, 'reader-translation.png 取景：首段译文完整位于顶栏下方与视口内（底部无 HUD/遮挡控件，无 toast）', shotInfo.trTop > shotInfo.toolbarBottom && shotInfo.trTop > 60 && shotInfo.trBottom <= shotInfo.vh - 12 && chromeOk(chromeShot) && (await page.locator('.toast').count()) === 0, JSON.stringify({ ...shotInfo, chrome: chromeBrief(chromeShot) }).slice(0, 320));
    data.translation.final = { zhCount: totalTranslatable, session: { id: sessShot.id, activeMs: sessShot.activeMs, wordsRead: sessShot.wordsRead, wpm: Number(sessShotWpm.toFixed(1)) }, shotInfo, priorSessionCount: preShotIds.size };
    await shot(page, 'reader-translation.png');
    await shot(page, 'reader-translation.png', { toDocs: false });

    // 为移动端截图准备：翻译第 2 章（index 1，简体中文，mock 返回【模拟译文】）+ 真实阅读几秒（保留未读前沿）；
    // 移动端打开本书会恢复到第 2 章，触摸滑动可产生新的真实词数
    await openTocAndSelect(page, 1);
    await sleep(900);
    const stCh1Pre = await getBookState(page, 'sample-lantern-library');
    const ch1SessionBefore = stCh1Pre.latest; // 切章会 flush 当前会话，作为第 2 章阅读前的基线
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    const ch1Translatable = await page.locator('[data-source-block][data-translatable="true"]').count();
    await page.locator('[data-ai-action="translate-chapter"]').click();
    await page.waitForSelector('[data-ai-progress]', { timeout: 4000 });
    await page.waitForSelector('[data-ai-progress]', { state: 'detached', timeout: 90000 });
    await pollDB(page, (db) => db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 1 && t.targetLanguage === '简体中文').length >= ch1Translatable, { timeout: 12000, label: 'ch1-translations' });
    await sleep(400);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-ai-popover]', { state: 'detached' });
    await dismissToasts(page);
    // 点击左侧空白边距建立交互（避免点中 ruby 弹出词典浮层吞掉滚轮），再把鼠标移到正文中心
    await page.keyboard.press('Escape').catch(() => {});
    await page.mouse.click(150, 480);
    await page.mouse.move(700, 480);
    const t1 = Date.now();
    let k1 = 0;
    while (Date.now() - t1 < 8800) {
      await sleep(1650);
      if (await page.locator('[data-word-lens-popover]').count()) {
        await page.keyboard.press('Escape');
        await page.mouse.move(700, 480);
        await sleep(150);
      }
      const sc = await getScroll(page);
      if (sc.scrollTop < sc.maxScroll * 0.35) {
        await page.mouse.wheel(0, 240 + (k1 % 2) * 30);
        k1 += 1;
      }
    }
    await sleep(900);
    const scCh1 = await getScroll(page);
    const stCh1 = await waitBookState(page, 'sample-lantern-library', (st) => {
      const cur = st.latest;
      return cur && cur.id === ch1SessionBefore.id && cur.wordsRead > ch1SessionBefore.wordsRead && cur.activeMs >= ch1SessionBefore.activeMs + 6000 ? st : false;
    }, { timeout: 16000, interval: 350, label: 'ch1-read-session' });
    const sessCh1 = stCh1.latest;
    const ch1Zh = stCh1.db.translations.filter((t) => t.bookId === lanternBookId && t.chapterIndex === 1 && t.targetLanguage === '简体中文').length;
    const ch1WordsDelta = sessCh1.wordsRead - ch1SessionBefore.wordsRead;
    data.translation.chapter2 = { translatable: ch1Translatable, zhCached: ch1Zh, sessionBefore: { id: ch1SessionBefore.id, activeMs: ch1SessionBefore.activeMs, wordsRead: ch1SessionBefore.wordsRead }, sessionAfter: { id: sessCh1.id, activeMs: sessCh1.activeMs, wordsRead: sessCh1.wordsRead, wpm: Number(sessionWpm(sessCh1).toFixed(1)) }, wordsDelta: ch1WordsDelta, scrollTop: Math.round(scCh1.scrollTop), maxScroll: Math.round(scCh1.maxScroll) };
    recordCheck(entry, '第 2 章整章翻译完成且真实阅读产生新词数（为移动端截图保留未读内容）', ch1Zh === ch1Translatable && ch1Zh >= 6 && ch1WordsDelta > 0 && sessCh1.activeMs >= ch1SessionBefore.activeMs + 6000 && sessionWpm(sessCh1) > 0 && scCh1.scrollTop < scCh1.maxScroll - 8, JSON.stringify(data.translation.chapter2));
  });

  // -------------------------------------------------------------------------
  // C18 单词透镜 + 英语水平 + 英文两端对齐/断词（v1.0.2 阈值语义：当前等级及以上，A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2）
  // -------------------------------------------------------------------------
  await runStep('C18', '单词透镜与英文排版（v1.0.2 阈值语义）：默认 justify/hyphens auto；默认 B1 标注 > 25 处且含 C1/C2 生僻词（irreplaceable →「C2 词汇」）；A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2 嵌套（A1 约 220 处、C2 仅 1 处）；徽章显示词自身级别；浮层（词/音标/级别/中文释义/例句）点击/切换/外部/Esc/滚动/抽屉关闭；关闭透镜 0 ruby 刷新保持；重拍 reader-word-lens.png', async (entry) => {
    const CJK_RE = /[\u3400-\u9fff]/;
    const setEnglishLevel = async (lvl, label) => {
      await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.set-english [data-english-level-option]', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
      await dismissToasts(page);
      const cur = (await readDB(page)).settings[0]?.englishLevel;
      if (cur !== lvl) {
        await page.locator(`.set-english [data-english-level-option="${lvl}"]`).click();
        await waitFor(async () => (await readDB(page)).settings[0]?.englishLevel === lvl, { timeout: 6000, label: `set-level-${lvl}` });
        await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes(`英语水平已切换为「${label}」`)), { timeout: 5000, label: `set-level-toast-${lvl}` });
        await dismissToasts(page);
      }
    };
    const openEnglishBook = async () => {
      await page.goto(`${base}/#/read/sample-lantern-library`, { waitUntil: 'domcontentloaded' });
      await waitReaderReady(page);
      await sleep(1000);
    };
    const readLens = () =>
      page.evaluate(() => {
        const rubies = Array.from(document.querySelectorAll('ruby.word-lens'));
        const CJK = /[\u3400-\u9fff]/;
        return {
          count: rubies.length,
          words: rubies.map((r) => r.getAttribute('data-word') || ''),
          allHaveGloss: rubies.every((r) => CJK.test(r.querySelector('rt')?.textContent || '')),
          allInProse: rubies.every((r) => !!r.closest('.reader-prose')),
          chapter: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
        };
      });
    const readPopover = () =>
      page.evaluate(() => {
        const p = document.querySelector('[data-word-lens-popover]');
        if (!p) return null;
        const r = p.getBoundingClientRect();
        const cs = getComputedStyle(p);
        return {
          role: p.getAttribute('role'),
          ariaLabel: p.getAttribute('aria-label'),
          dataWord: p.getAttribute('data-word'),
          word: (p.querySelector('.word-lens-word')?.textContent || '').trim(),
          phonetic: (p.querySelector('.word-lens-phonetic')?.textContent || '').trim(),
          levelBadge: (p.querySelector('.word-lens-level')?.textContent || '').trim(),
          senses: Array.from(p.querySelectorAll('.word-lens-senses li')).map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim()),
          exampleEn: (p.querySelector('.word-lens-example-en')?.textContent || '').trim(),
          exampleZh: (p.querySelector('.word-lens-example-zh')?.textContent || '').trim(),
          rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) },
          vw: window.innerWidth,
          vh: window.innerHeight,
          visibility: cs.visibility,
        };
      });
    const popoverVisible = () => page.locator('[data-word-lens-popover]').count();
    // 计算某个 ruby 词当前在视口内可点击的坐标（用 elementFromPoint 校验命中该 ruby，避免点到 rt 之外或被遮挡处）
    const rubyPoint = (word) =>
      page.evaluate((w) => {
        const rubies = Array.from(document.querySelectorAll('ruby.word-lens')).filter((r) => r.getAttribute('data-word') === w);
        for (const el of rubies) {
          const r = el.getBoundingClientRect();
          for (const fy of [0.68, 0.6, 0.76, 0.52, 0.86]) {
            const x = r.left + r.width / 2;
            const y = r.top + r.height * fy;
            if (x < 2 || y < 2 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
            const hit = document.elementFromPoint(x, y);
            const ruby = hit && hit.closest ? hit.closest('ruby.word-lens') : null;
            if (ruby && ruby.getAttribute('data-word') === w) return { x, y, top: Math.round(r.top), bottom: Math.round(r.bottom) };
          }
        }
        return null;
      }, word);
    // 把目标词的 ruby 瞬时滚动到视口中上部，等滚动事件稳定后再用鼠标点击（避免 click 自动滚动触发「滚动关闭浮层」）
    const clickRubyWord = async (word) => {
      if (!word) return false;
      // 若已有浮层打开（上一子步骤遗留），先 Esc 关闭：产品设计中再次点击同一个词会「关闭」浮层，直接点会导致后续等待超时
      if ((await popoverVisible()) > 0) {
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-word-lens-popover]', { state: 'detached', timeout: 2500 }).catch(() => {});
        await sleep(180);
      }
      let pt = await rubyPoint(word);
      if (!pt || pt.top < 96 || pt.bottom > 930) {
        await page.evaluate((w) => {
          const el = Array.from(document.querySelectorAll('ruby.word-lens')).find((r) => r.getAttribute('data-word') === w);
          if (!el) return;
          const sc = document.querySelector('[data-reader-scroll]');
          const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 64;
          const r = el.getBoundingClientRect();
          const target = tb + Math.max(90, Math.min(320, (sc.clientHeight - tb) * 0.34));
          sc.scrollTo({ top: Math.max(0, sc.scrollTop + (r.top - target)), behavior: 'auto' });
        }, word);
        await sleep(650);
        pt = await rubyPoint(word);
      }
      if (!pt) return false;
      await page.mouse.click(pt.x, pt.y);
      await page.waitForSelector('[data-word-lens-popover]', { timeout: 4000 });
      await sleep(240);
      return true;
    };

    // 1) 回到第 1 章章首（C17 结束于第 2 章）
    await dismissToasts(page);
    await openTocAndSelect(page, 0);
    await sleep(800);
    await page.mouse.move(700, 480);
    for (let j = 0; j < 12; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(180);
    }
    await sleep(700);
    const alignState = await page.evaluate(() => {
      const root = document.querySelector('[data-reader-root]');
      const prose = document.querySelector('.reader-prose');
      const cs = getComputedStyle(prose);
      return {
        rootLang: root.getAttribute('data-reader-lang'),
        alignAttr: root.getAttribute('data-reader-align'),
        chapterLang: document.querySelector('.reader-chapter')?.getAttribute('lang'),
        proseLang: prose?.getAttribute('lang'),
        textAlign: cs.textAlign,
        hyphens: cs.hyphens || '',
        textJustify: cs.textJustify,
        overflowWrap: cs.overflowWrap,
        wordBreak: cs.wordBreak,
        chapter: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
      };
    });
    data.englishAlign = alignState;
    recordCheck(entry, '英文书第 1 章：两端对齐 + 自动断词（data-reader-lang="en" / lang="en" / text-align=justify / hyphens=auto / text-justify=inter-word / overflow-wrap=normal）', alignState.chapter === 'The Lamp on the Quay' && alignState.rootLang === 'en' && alignState.alignAttr === 'justify' && alignState.chapterLang === 'en' && alignState.proseLang === 'en' && alignState.textAlign === 'justify' && alignState.hyphens === 'auto' && (alignState.textJustify === 'inter-word' || alignState.textJustify === 'auto') && alignState.overflowWrap === 'normal' && alignState.wordBreak === 'normal', JSON.stringify(alignState));

    // 2) 默认（CEFR B1，阈值语义：标注 B1–C2）单词透镜
    const lensInt = await readLens();
    const intSet = Array.from(new Set(lensInt.words)).sort();
    data.wordLens = { b1: { count: lensInt.count, unique: intSet.length, words: intSet } };
    recordCheck(entry, '默认（CEFR B1，阈值语义：标注 B1 及以上）单词透镜：ruby.word-lens 数量 > 25（实际约 43 处），全部含中文 rt 释义且位于正文内，且包含 C2 生僻词 irreplaceable', lensInt.count > 25 && lensInt.allHaveGloss && lensInt.allInProse && intSet.includes('irreplaceable'), `count=${lensInt.count} unique=${intSet.length} hasIrreplaceable=${intSet.includes('irreplaceable')} sample=${intSet.slice(0, 10).join(', ')}`);

    // 3) 点击第一个 ruby → 词典浮层字段（徽章应为该词自身级别：B1–C2 之一）
    const firstWordAttr = await page.evaluate(() => document.querySelector('ruby.word-lens')?.getAttribute('data-word') || null);
    const opened1 = await clickRubyWord(firstWordAttr);
    if (!opened1) throw new Error(`无法点击 ruby 打开词典：${firstWordAttr}`);
    const pop1 = await readPopover();
    const LEVEL_BADGE_RE = /^(A1|A2|B1|B2|C1|C2) 词汇$/;
    const pop1Ok = !!pop1 && pop1.role === 'dialog' && pop1.ariaLabel === '单词透镜' && pop1.dataWord === firstWordAttr && pop1.word === pop1.dataWord && pop1.phonetic.length > 0 && LEVEL_BADGE_RE.test(pop1.levelBadge) && /^(B1|B2|C1|C2) 词汇$/.test(pop1.levelBadge) && pop1.senses.length >= 1 && pop1.senses.every((s) => CJK_RE.test(s)) && pop1.exampleEn.length > 10 && pop1.exampleZh.length > 0 && pop1.rect.l >= 0 && pop1.rect.t >= 0 && pop1.rect.r <= pop1.vw + 1 && pop1.rect.b <= pop1.vh + 1 && pop1.visibility === 'visible';
    recordCheck(entry, '点击 .word-lens 弹出词典浮层 [data-word-lens-popover]（role=dialog aria-label="单词透镜"）：含单词、音标、级别徽章（该词自身级别，B1–C2 之一，形如「B1 词汇」）、中文释义、英文例句与中文例句，且完整位于视口内', pop1Ok, JSON.stringify({ ...(pop1 || {}), senses: pop1 ? pop1.senses.slice(0, 2) : null }));
    data.wordLens.popover1 = pop1;

    // 4) 浮层保持打开时点击视口内另一个不同的词 → 切换为该词（不触发滚动/关闭）
    const secondVisible = await page.evaluate((w1) => {
      const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 64;
      const vh = window.innerHeight;
      const rubies = Array.from(document.querySelectorAll('ruby.word-lens')).filter((r) => {
        const w = r.getAttribute('data-word') || '';
        if (!w || w === w1) return false;
        const b = r.getBoundingClientRect();
        return b.top > tb + 16 && b.bottom < vh - 24 && b.left > 120 && b.right < window.innerWidth - 120;
      });
      for (const el of rubies) {
        const r = el.getBoundingClientRect();
        for (const fy of [0.68, 0.6, 0.76, 0.52, 0.86]) {
          const x = r.left + r.width / 2;
          const y = r.top + r.height * fy;
          const hit = document.elementFromPoint(x, y);
          const ruby = hit && hit.closest ? hit.closest('ruby.word-lens') : null;
          if (ruby && ruby.getAttribute('data-word') === el.getAttribute('data-word')) return { word: el.getAttribute('data-word'), x, y };
        }
      }
      return null;
    }, firstWordAttr);
    if (secondVisible) {
      await page.mouse.click(secondVisible.x, secondVisible.y);
      await page.waitForFunction((w) => document.querySelector('[data-word-lens-popover]')?.getAttribute('data-word') === w, secondVisible.word, { timeout: 4000 });
      await sleep(240);
      const pop2 = await readPopover();
      recordCheck(entry, '浮层打开时点击视口内另一个 ruby（页面不滚动）：词典直接切换为新词（data-word / 单词 / 释义更新）', !!pop2 && pop2.dataWord === secondVisible.word && pop2.word === secondVisible.word && pop2.dataWord !== pop1.dataWord && pop2.senses.length >= 1 && pop2.levelBadge.length > 0, JSON.stringify({ word: pop2?.dataWord, badge: pop2?.levelBadge, zh: pop2?.senses?.[0] }));
    } else {
      // 视口内没有第二个不同的 ruby 时：关闭后滚到另一个词再点击
      await page.keyboard.press('Escape');
      await sleep(200);
      const secondWordAttr = await page.evaluate((w1) => Array.from(document.querySelectorAll('ruby.word-lens')).map((r) => r.getAttribute('data-word')).find((w) => w && w !== w1) || null, firstWordAttr);
      const opened2 = secondWordAttr ? await clickRubyWord(secondWordAttr) : false;
      const pop2 = opened2 ? await readPopover() : null;
      recordCheck(entry, '点击另一个 ruby：词典切换为新词（data-word / 单词 / 释义更新；视口内无第二个不同词时滚动后点击）', opened2 && !!pop2 && pop2.dataWord === secondWordAttr && pop2.word === secondWordAttr && pop2.dataWord !== pop1.dataWord && pop2.senses.length >= 1 && pop2.levelBadge.length > 0, JSON.stringify({ word: pop2?.dataWord, badge: pop2?.levelBadge, fallbackScrolled: true }));
    }

    // 5) 点击外部关闭
    await page.mouse.click(120, 520);
    await sleep(350);
    recordCheck(entry, '点击浮层外部关闭词典', (await popoverVisible()) === 0);

    // 6) 键盘 Enter / Space 打开、Esc 关闭
    const kbRuby = page.locator('ruby.word-lens').first();
    await kbRuby.scrollIntoViewIfNeeded();
    await sleep(500); // 等滚动事件稳定后再聚焦并按 Enter/Space（滚动会自动关闭浮层）
    await kbRuby.focus();
    await sleep(150);
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-word-lens-popover]', { timeout: 3000 });
    const kbOpen1 = await page.evaluate(() => document.querySelector('[data-word-lens-popover]')?.getAttribute('data-word'));
    await page.keyboard.press('Escape');
    await sleep(250);
    const kbClosed1 = (await popoverVisible()) === 0;
    await kbRuby.focus();
    await page.keyboard.press('Space');
    await page.waitForSelector('[data-word-lens-popover]', { timeout: 3000 });
    const kbOpen2 = await page.evaluate(() => document.querySelector('[data-word-lens-popover]')?.getAttribute('data-word'));
    await page.keyboard.press('Escape');
    await sleep(250);
    const kbClosed2 = (await popoverVisible()) === 0;
    const kbExpected = await kbRuby.getAttribute('data-word');
    recordCheck(entry, '键盘可用：聚焦 ruby 按 Enter 或 Space 打开词典（词一致），Esc 关闭', !!kbOpen1 && kbOpen1 === kbExpected && kbClosed1 && !!kbOpen2 && kbOpen2 === kbExpected && kbClosed2, JSON.stringify({ kbOpen1, kbOpen2, kbExpected, kbClosed1, kbClosed2 }));

    // 7) 滚动正文 / 打开目录抽屉时浮层自动关闭
    const opened7 = await clickRubyWord(firstWordAttr);
    // 注意：浮层固定定位在正文列内（覆盖 700,480 附近），把鼠标移到右侧空白边距（仍在阅读容器内）再滚动，才会滚动正文
    await page.mouse.move(1180, 600);
    await page.mouse.wheel(0, 160);
    await sleep(500);
    const closedByScroll = (await popoverVisible()) === 0;
    for (let j = 0; j < 4; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(180);
    }
    await sleep(500);
    const opened7b = await clickRubyWord(firstWordAttr);
    let closedByDrawer = false;
    if (opened7b) {
      await page.locator('[data-toolbar-action="toc"]').click();
      await page.waitForSelector('[data-toc-drawer]');
      await sleep(300);
      closedByDrawer = (await popoverVisible()) === 0;
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
      await sleep(250);
    }
    recordCheck(entry, '滚动正文或打开目录抽屉时词典浮层自动关闭', opened7 && opened7b && closedByScroll && closedByDrawer, JSON.stringify({ opened7, opened7b, closedByScroll, closedByDrawer }));

    // 8) 开启透镜时英文段落划线（高亮）仍正常，且不破坏 ruby 标注
    const hlBlockId = await page.evaluate(() => Number(document.querySelector('.reader-source[data-block-type="paragraph"]')?.dataset.blockId ?? 0));
    await hoverParagraphAction(page, hlBlockId, 'highlight');
    await page.waitForSelector('.reader-source.is-highlighted', { timeout: 5000 });
    const hlWithLens = await readLens();
    await hoverParagraphAction(page, hlBlockId, 'highlight');
    await page.waitForFunction(() => !document.querySelector('.reader-source.is-highlighted'), null, { timeout: 5000 });
    recordCheck(entry, '开启单词透镜时英文段落划线操作仍正常（高亮可加可取消，ruby 数量不变）', hlWithLens.count === lensInt.count && hlWithLens.count > 0, `highlighted rubies=${hlWithLens.count}/${lensInt.count}（翻译流程见 C13–C17，均在透镜开启状态下完成）`);
    await dismissToasts(page);

    // 9) 截图 reader-word-lens.png：默认 B1 阈值下优先命中 C2 生僻词 irreplaceable（浮层徽章「C2 词汇」）
    //    —— 体现 v1.0.2 阈值语义（选 B1 会标注 B1–C2 进阶/生僻词）；若定位失败则回退到视口内上部的 ruby
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(200);
    let shotRubyWord = null;
    let shotPop = null;
    let shotOk = false;
    const shotTries = [];
    if (intSet.includes('irreplaceable')) {
      const openedRare = await clickRubyWord('irreplaceable');
      if (openedRare) {
        await sleep(420);
        shotPop = await readPopover();
        shotRubyWord = 'irreplaceable';
        if (shotPop && shotPop.visibility === 'visible' && shotPop.rect.l >= 0 && shotPop.rect.t >= 0 && shotPop.rect.r <= shotPop.vw && shotPop.rect.b <= shotPop.vh && shotPop.levelBadge === 'C2 词汇') {
          shotOk = true;
          shotTries.push({ word: 'irreplaceable', badge: shotPop.levelBadge, ok: true });
        } else {
          shotTries.push({ word: 'irreplaceable', badge: shotPop?.levelBadge || null, rect: shotPop?.rect || null, ok: false });
          await page.keyboard.press('Escape');
          await sleep(220);
        }
      } else {
        shotTries.push({ word: 'irreplaceable', opened: false });
      }
    }
    if (!shotOk) {
      await page.mouse.move(700, 480);
      for (let j = 0; j < 8; j += 1) {
        const sc = await getScroll(page);
        if (sc.scrollTop <= 2) break;
        await page.mouse.wheel(0, -700);
        await sleep(180);
      }
      await sleep(600);
      const cand = await page.evaluate(() => {
        const rubies = Array.from(document.querySelectorAll('ruby.word-lens'));
        const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 64;
        const el = rubies.find((r) => {
          const b = r.getBoundingClientRect();
          return b.top > tb + 110 && b.bottom < window.innerHeight - 320 && b.left > 200 && b.right < window.innerWidth - 200;
        });
        return el ? el.getAttribute('data-word') : null;
      });
      if (cand) {
        const openedCand = await clickRubyWord(cand);
        if (openedCand) {
          await sleep(420);
          shotPop = await readPopover();
          shotRubyWord = cand;
          shotOk = !!shotPop && shotPop.visibility === 'visible' && shotPop.rect.l >= 0 && shotPop.rect.t >= 0 && shotPop.rect.r <= shotPop.vw && shotPop.rect.b <= shotPop.vh;
        }
      }
    }
    await dismissToasts(page);
    const chromeBeforePop = await page.evaluate(inspectReaderChrome);
    if (shotOk) {
      recordCheck(entry, 'reader-word-lens.png 取景：默认 B1 阈值下命中 C2 生僻词（irreplaceable → 浮层徽章「C2 词汇」）+ ruby 标注正文，浮层完整位于视口内、无底部计时 HUD / toast', shotPop?.levelBadge === 'C2 词汇' && chromeOk(chromeBeforePop), JSON.stringify({ pop: { word: shotPop.word, badge: shotPop.levelBadge, rect: shotPop.rect, vw: shotPop.vw, vh: shotPop.vh }, tries: shotTries, chrome: chromeBrief(chromeBeforePop) }).slice(0, 340));
      await shot(page, 'reader-word-lens.png');
      data.wordLens.shot = { word: shotPop?.word, badge: shotPop?.levelBadge, rect: shotPop?.rect, chapter: 'The Lamp on the Quay', rubyCount: lensInt.count };
    } else {
      recordCheck(entry, 'reader-word-lens.png 取景：默认 B1 阈值下命中 C1/C2 生僻词并打开词典（徽章「C2 词汇」）、无 HUD/toast', false, JSON.stringify({ shotRubyWord, tries: shotTries, shotPop: shotPop ? { badge: shotPop.levelBadge, visibility: shotPop.visibility, rect: shotPop.rect } : null, chrome: chromeBrief(chromeBeforePop) }).slice(0, 300));
    }
    await page.keyboard.press('Escape');
    await sleep(250);

    // 10) 阈值语义（v1.0.2）：当前等级及以上 —— A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2
    //     按 C2→C1→B2→B1→A2→A1 顺序切级别，收集第 1 章词集/处数；每档对「本级独有词」（选中本级新增、更高档没有的词）抽样徽章，应显示词自身级别
    const ensureChapter0 = async () => {
      const title = (await page.locator('.reader-chapter-title').innerText()).trim();
      if (title === 'The Lamp on the Quay') return;
      await openTocAndSelect(page, 0);
      await page.mouse.move(700, 480);
      for (let j = 0; j < 12; j += 1) {
        const sc = await getScroll(page);
        if (sc.scrollTop <= 2) break;
        await page.mouse.wheel(0, -700);
        await sleep(150);
      }
      await sleep(700);
    };
    const LEVEL_CHAIN = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
    const collectOrder = [['c2', 'C2'], ['c1', 'C1'], ['b2', 'B2'], ['b1', 'B1'], ['a2', 'A2'], ['a1', 'A1']];
    const lvlData = {};
    let higherSet = [];
    for (const [lvl, label] of collectOrder) {
      await setEnglishLevel(lvl, label);
      await openEnglishBook();
      await ensureChapter0();
      const lens = await readLens();
      const set = Array.from(new Set(lens.words)).sort();
      const exclusive = set.filter((w) => !higherSet.includes(w));
      const badgeSamples = [];
      for (const w of exclusive.slice(0, 2)) {
        const opened = await clickRubyWord(w);
        if (!opened) {
          badgeSamples.push({ word: w, badge: '(open-failed)' });
          await page.keyboard.press('Escape').catch(() => {});
          await sleep(150);
          continue;
        }
        const badge = (await page.locator('[data-word-lens-popover] .word-lens-level').innerText()).trim();
        badgeSamples.push({ word: w, badge });
        await page.keyboard.press('Escape');
        await sleep(200);
      }
      let rareProbe = null;
      if (lvl === 'b1' && set.includes('irreplaceable')) {
        const openedRare = await clickRubyWord('irreplaceable');
        if (openedRare) {
          const badge = (await page.locator('[data-word-lens-popover] .word-lens-level').innerText()).trim();
          rareProbe = { word: 'irreplaceable', badge };
          await page.keyboard.press('Escape');
          await sleep(200);
        } else {
          rareProbe = { word: 'irreplaceable', badge: '(open-failed)' };
        }
      }
      const rec = { count: lens.count, unique: set.length, words: set, badges: badgeSamples, rareProbe, chapterUsed: lens.chapter, exclusiveCount: exclusive.length };
      lvlData[lvl] = rec;
      data.wordLens.levels ||= {};
      data.wordLens.levels[lvl] = rec;
      higherSet = set;
    }
    // 恢复默认 B1（供后续关闭/恢复透镜与移动端步骤使用）
    await setEnglishLevel('b1', 'B1');

    const setEq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const sets = Object.fromEntries(LEVEL_CHAIN.map((l) => [l, lvlData[l].words]));
    const isSubset = (a, b) => a.every((x) => b.includes(x));
    const nested = LEVEL_CHAIN.slice(1).every((l, i) => isSubset(sets[l], sets[LEVEL_CHAIN[i]]) && sets[LEVEL_CHAIN[i]].length > sets[l].length);
    const countsStrict = LEVEL_CHAIN.every((l, i) => i === 0 || lvlData[LEVEL_CHAIN[i - 1]].count > lvlData[l].count);
    const a1Count = lvlData.a1.count;
    const b1Count = lvlData.b1.count;
    const c2Count = lvlData.c2.count;
    const a1Larger = a1Count > 150 && a1Count > b1Count * 3;
    const c2Only = c2Count === 1 && sets.c2.length === 1 && sets.c2[0] === 'irreplaceable';
    const b1Rare = sets.b1.includes('irreplaceable') && lvlData.b1.rareProbe?.badge === 'C2 词汇';
    recordCheck(
      entry,
      '阈值语义嵌套（v1.0.2）：第 1 章词集严格嵌套 A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2（更高档词集是更低档子集），标注处数随等级升高逐级递减（A1 显著大于 B1 且 >150 处，约 220；默认 B1 > 25 处，约 43；C2 仅 1 处 irreplaceable）；默认 B1 下包含并点中 C2 生僻词 irreplaceable → 徽章「C2 词汇」',
      nested && countsStrict && a1Larger && c2Only && b1Rare,
      JSON.stringify({ counts: Object.fromEntries(LEVEL_CHAIN.map((l) => [l, lvlData[l].count])), unique: Object.fromEntries(LEVEL_CHAIN.map((l) => [l, sets[l].length])), nested, countsStrict, a1Larger, c2Only, b1Rare, rareBadge: lvlData.b1.rareProbe, sample: { b1: sets.b1.slice(0, 12), c2: sets.c2 } }).slice(0, 760),
    );
    const badgeOk = (lvl, label) => {
      const d = lvlData[lvl];
      return d.badges.length > 0 && d.badges.every((x) => x.badge === `${label} 词汇`);
    };
    recordCheck(
      entry,
      '徽章显示该词自身级别（不是当前所选等级）：A1 独有词→「A1 词汇」、A2→「A2 词汇」、B1→「B1 词汇」、B2→「B2 词汇」、C1→「C1 词汇」、C2→「C2 词汇」，各档抽样均通过',
      LEVEL_CHAIN.every((l) => badgeOk(l, l.toUpperCase())),
      JSON.stringify(Object.fromEntries(LEVEL_CHAIN.map((l) => [l, { exclusive: lvlData[l].exclusiveCount, badges: lvlData[l].badges }]))).slice(0, 640),
    );
    recordCheck(entry, 'B1 档收集到的第 1 章词集与最初默认 B1 完全一致（同章同 level 稳定，已切回 B1）', setEq(sets.b1, intSet) && lvlData.b1.count === lensInt.count && lvlData.b1.chapterUsed === 'The Lamp on the Quay' && (await readDB(page)).settings[0]?.englishLevel === 'b1', `initial=${intSet.length}词/${lensInt.count}处 → 收集=${sets.b1.length}词/${lvlData.b1.count}处`);

    // 11) 关闭单词透镜：设置关闭 → 英文书 0 个 ruby；刷新仍 0；重新开启恢复
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.set-english [data-word-lens-toggle]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    await dismissToasts(page);
    if ((await page.locator('.set-english [data-word-lens-toggle]').getAttribute('aria-checked')) !== 'false') {
      await page.locator('.set-english [data-word-lens-toggle]').click();
      await waitFor(async () => (await readDB(page)).settings[0]?.wordLensEnabled === false, { timeout: 6000, label: 'lens-off-c18' });
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('单词透镜已关闭')), { timeout: 5000, label: 'lens-off-toast-c18' });
      await dismissToasts(page);
    }
    await openEnglishBook();
    await sleep(700);
    const offState = await page.evaluate(() => ({
      rubies: document.querySelectorAll('ruby.word-lens').length,
      paragraphs: document.querySelectorAll('[data-source-block][data-block-type="paragraph"]').length,
      proseLen: Array.from(document.querySelectorAll('.reader-prose--paragraph')).reduce((a, p) => a + (p.textContent || '').length, 0),
      lang: document.querySelector('.reader-prose')?.getAttribute('lang'),
      textAlign: getComputedStyle(document.querySelector('.reader-prose')).textAlign,
      chapter: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
    }));
    recordCheck(entry, '关闭单词透镜后打开英文书：0 个 ruby.word-lens，正文完整（英文书仍两端对齐、lang=en）', offState.rubies === 0 && offState.paragraphs >= 6 && offState.proseLen > 1500 && offState.lang === 'en' && offState.textAlign === 'justify' && offState.chapter === 'The Lamp on the Quay', JSON.stringify(offState));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReaderReady(page);
    await sleep(900);
    const offReload = await page.evaluate(() => ({ rubies: document.querySelectorAll('ruby.word-lens').length, paragraphs: document.querySelectorAll('[data-source-block][data-block-type="paragraph"]').length }));
    recordCheck(entry, '关闭透镜后刷新英文书仍为 0 个 ruby（开关持久化）', offReload.rubies === 0 && offReload.paragraphs >= 6, JSON.stringify(offReload));

    // 重新开启（B1）：英文书 lens 恢复
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.set-english [data-word-lens-toggle]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    await dismissToasts(page);
    await page.locator('.set-english [data-word-lens-toggle]').click();
    await waitFor(async () => {
      const s = (await readDB(page)).settings[0];
      return s?.wordLensEnabled === true && s?.englishLevel === 'b1' ? s : false;
    }, { timeout: 6000, label: 'lens-on-c18' });
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('单词透镜已开启')), { timeout: 5000, label: 'lens-on-toast-c18' });
    await dismissToasts(page);
    await openEnglishBook();
    await sleep(600);
    const onAgain = await readLens();
    const finalSet = await readDB(page);
    recordCheck(entry, '重新开启后再次打开英文书：单词透镜恢复（ruby 数量与默认 B1 一致；englishLevel=b1、wordLensEnabled=true）', onAgain.count === lensInt.count && onAgain.count > 0 && finalSet.settings[0]?.englishLevel === 'b1' && finalSet.settings[0]?.wordLensEnabled === true, `rubies=${onAgain.count}/${lensInt.count}；englishLevel=${finalSet.settings[0]?.englishLevel} wordLensEnabled=${finalSet.settings[0]?.wordLensEnabled}`);
    data.wordLens.finalState = { englishLevel: finalSet.settings[0]?.englishLevel, wordLensEnabled: finalSet.settings[0]?.wordLensEnabled };

    // 结束状态（供 D18 统计与 E21 移动端续读）：切到第 2 章章首 A Catalogue of Rain
    // —— 该章已有整章简体中文译文缓存、单词透镜可见，且 chapterWords[1] 尚未读满（保留未读前沿，移动端滑动可产生新的真实词数）
    await openTocAndSelect(page, 1);
    await page.mouse.move(700, 480);
    for (let j = 0; j < 12; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(180);
    }
    await sleep(800);
    const ch1Final = await page.evaluate(() => ({
      chapter: (document.querySelector('.reader-chapter-title')?.textContent || '').trim(),
      rubies: document.querySelectorAll('ruby.word-lens').length,
      textAlign: getComputedStyle(document.querySelector('.reader-prose')).textAlign,
      scrollTop: Math.round(document.querySelector('[data-reader-scroll]')?.scrollTop || 0),
    }));
    const stCh1Final = await getBookState(page, 'sample-lantern-library');
    const ch1WordsRead = stCh1Final.progress?.chapterWords?.['1'] ?? 0;
    data.wordLens.finalChapter = { ...ch1Final, progressChapterIndex: stCh1Final.progress?.chapterIndex, chapterWords1: ch1WordsRead };
    recordCheck(entry, '结束状态：位于第 2 章章首（A Catalogue of Rain，整章简中译文已缓存、单词透镜可见且两端对齐、保留未读前沿供移动端续读）', ch1Final.chapter === 'A Catalogue of Rain' && ch1Final.rubies > 0 && ch1Final.textAlign === 'justify' && ch1Final.scrollTop <= 4 && stCh1Final.progress?.chapterIndex === 1 && ch1WordsRead < 686, JSON.stringify(data.wordLens.finalChapter));
  });

  // -------------------------------------------------------------------------
  // D18 阅读报告（真实数据）
  // -------------------------------------------------------------------------
  let statsSnapshot = null;
  await runStep('D18', '/stats：今日目标环、平均速度、累计时长、字词、天数/连续、速度趋势、每日时长、时段、热力图、书籍明细、最近记录；7/14/30 天切换', async (entry) => {
    await page.locator('[data-toolbar-action="back"]').click();
    await waitLibraryReady(page);
    await dismissToasts(page);
    // 最终书库首屏截图：此时已有真实阅读进度（继续阅读 Hero + 今日脉搏 + 带进度的书架）
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 8000 });
    await sleep(500);
    await shot(page, 'library.png');
    // 通过侧栏导航进入阅读报告
    await page.locator('.side-nav a', { hasText: '阅读报告' }).click();
    await page.waitForSelector('.stats-page', { timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector('.stats-page[aria-busy="true"]') && !!document.querySelector('.goal-card'), null, { timeout: 15000 });
    await sleep(900);
    await page.evaluate(() => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())).catch(() => {});
    await sleep(300);
    const db = await readDB(page);
    const sessions = db.sessions;
    const books = db.books;
    const todayKey = localDateKey(Date.now());
    const todayLabel = (() => {
      const d = new Date();
      return `${d.getMonth() + 1}/${d.getDate()}`;
    })();
    const earliestLabel = (n) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (n - 1));
      return `${d.getMonth() + 1}/${d.getDate()}`;
    };
    const todaySessions = sessions.filter((s) => localDateKey(s.startedAt) === todayKey);
    const totalMs = sessions.reduce((a, s) => a + s.activeMs, 0);
    const totalWords = sessions.reduce((a, s) => a + s.wordsRead, 0);
    const expectedAvgSpeed = totalMs >= 1000 && totalWords > 0 ? Math.round(totalWords / (totalMs / 60000)) : 0;
    const bookAgg = {};
    for (const s of sessions) {
      const b = (bookAgg[s.bookId] ||= { title: s.bookTitle, activeMs: 0, wordsRead: 0, sessions: 0 });
      b.activeMs += s.activeMs;
      b.wordsRead += s.wordsRead;
      b.sessions += 1;
    }
    data.stats = { sessions: sessions.map((s) => ({ bookId: s.bookId, title: s.bookTitle, activeMs: s.activeMs, wordsRead: s.wordsRead, startedAt: s.startedAt, language: s.language, targetLanguage: s.targetLanguage })), sessionCount: sessions.length, totalMs, totalWords, expectedAvgSpeed, todayActiveMs: todaySessions.reduce((a, s) => a + s.activeMs, 0), todaySessions: todaySessions.length, byBook: bookAgg };
    recordCheck(entry, '真实 sessions 已积累（≥2 本书、≥2 条会话）', sessions.length >= 2 && Object.keys(bookAgg).length >= 2, `sessions=${sessions.length} books=${Object.keys(bookAgg).map((id) => `${id}:${bookAgg[id].sessions}次/${bookAgg[id].activeMs}ms/${bookAgg[id].wordsRead}字`).join(' | ')}`);

    const pageInfo = await page.evaluate(() => {
      const text = (sel) => (document.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
      // 统计卡片按中文标签定位（卡片类名是配色 tone，不是指标 key）
      const metric = (label) => {
        const card = Array.from(document.querySelectorAll('.metric-grid .metric-card')).find(
          (c) => (c.querySelector('.metric-label')?.textContent || '').trim() === label,
        );
        return {
          found: !!card,
          label: (card?.querySelector('.metric-label')?.textContent || '').trim(),
          value: (card?.querySelector('.metric-value')?.textContent || '').replace(/\s+/g, ' ').trim(),
          sub: (card?.querySelector('.metric-sub')?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      };
      // Recharts 3 把坐标轴文字渲染在 .recharts-xAxis-tick-labels / .recharts-yAxis-tick-labels 内
      const xLabels = (c) =>
        Array.from(c.querySelectorAll('.recharts-xAxis-tick-labels text'))
          .map((t) => (t.textContent || '').trim())
          .filter(Boolean);
      return {
        bodyText: document.body.innerText,
        ringLabel: document.querySelector('.goal-ring')?.getAttribute('aria-label') || '',
        goalTitle: text('.goal-title'),
        goalLine: text('.goal-line'),
        goalChips: text('.goal-chips'),
        speed: metric('平均阅读速度'),
        duration: metric('累计阅读时长'),
        words: metric('累计读完字词'),
        days: metric('阅读天数'),
        chartCards: Array.from(document.querySelectorAll('.chart-card')).map((c) => ({
          title: (c.querySelector('.chart-title')?.textContent || '').trim(),
          legend: (c.querySelector('.chart-legend')?.textContent || '').replace(/\s+/g, ' ').trim(),
          svg: c.querySelectorAll('svg.recharts-surface').length,
          svgW: Math.round(c.querySelector('svg.recharts-surface')?.getBoundingClientRect().width || 0),
          svgH: Math.round(c.querySelector('svg.recharts-surface')?.getBoundingClientRect().height || 0),
          empty: !!c.querySelector('.chart-empty'),
          areaPath: !!c.querySelector('.recharts-area-area, .recharts-area-curve'),
          // Recharts 3 只为非零数值渲染柱形；单日数据时只有 1 根非空柱
          bars: c.querySelectorAll('.recharts-bar-rectangles > g').length,
          xLabels: xLabels(c),
          yLabels: Array.from(c.querySelectorAll('.recharts-yAxis-tick-labels text'))
            .map((t) => (t.textContent || '').trim())
            .filter(Boolean),
        })),
        heatTotalCells: document.querySelectorAll('.heat-grid .heat-cell').length,
        heatCells: document.querySelectorAll('.heat-grid [role="listitem"]').length,
        heatToday: document.querySelector('.heat-cell.is-today')?.getAttribute('data-date') || '',
        heatMinutes: Number(document.querySelector('.heat-cell.is-today')?.getAttribute('data-minutes') || 0),
        heatSummary: text('.heat-summary'),
        bookRows: Array.from(document.querySelectorAll('.bsr')).map((li) => ({
          title: (li.querySelector('.bsr-title')?.textContent || '').trim(),
          metrics: Array.from(li.querySelectorAll('.bsr-metrics > div')).map((d) => `${d.querySelector('dt')?.textContent?.trim()}=${d.querySelector('dd')?.textContent?.trim()}`),
          pct: li.querySelector('.bsr-progress-text')?.textContent?.trim() || '',
          bar: li.querySelector('.bsr-bar')?.getAttribute('aria-valuenow') || '',
        })),
        recent: Array.from(document.querySelectorAll('.recent-table tbody tr')).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent.replace(/\s+/g, ' ').trim())),
        recentSub: text('.stats-recent .stats-section-sub'),
        emptyState: !!document.querySelector('.stats-empty'),
      };
    });
    statsSnapshot = pageInfo;
    recordCheck(entry, '页面文本无 NaN / Infinity / undefined', !/NaN|Infinity|undefined/.test(pageInfo.bodyText));

    // 口径核对
    const ringPct = Number((/完成度\s+(\d+)%/.exec(pageInfo.ringLabel) || [])[1]);
    const expectedRing = data.stats.todayActiveMs > 0 ? Math.max(1, Math.min(100, Math.round((data.stats.todayActiveMs / (30 * 60000)) * 100))) : 0;
    recordCheck(entry, '今日目标环有数据且 % 与 DB 计算一致（目标 30 分钟）', ringPct === expectedRing && ringPct > 0 && pageInfo.ringLabel.includes('目标 30 分钟'), `aria="${pageInfo.ringLabel}" 期望=${expectedRing}% todayActiveMs=${data.stats.todayActiveMs}`);
    recordCheck(entry, '4 张核心指标卡均定位到（平均阅读速度 / 累计阅读时长 / 累计读完字词 / 阅读天数）', pageInfo.speed.found && pageInfo.duration.found && pageInfo.words.found && pageInfo.days.found, [pageInfo.speed.label, pageInfo.duration.label, pageInfo.words.label, pageInfo.days.label].join(' / '));
    recordCheck(entry, '平均阅读速度 = 读完字词 ÷ 活跃分钟（口径核对）', pageInfo.speed.value.replace(/\s+/g, '') === `${expectedAvgSpeed.toLocaleString('zh-CN')}字/分`, `UI="${pageInfo.speed.value}" DB 计算=${expectedAvgSpeed}（${totalWords} 字词 / ${(totalMs / 60000).toFixed(2)} 分钟）`);
    const expDuration = fmtDuration(totalMs);
    recordCheck(entry, '累计阅读时长与 DB sessions 计算一致', pageInfo.duration.value.replace(/\s+/g, ' ') === expDuration, `UI="${pageInfo.duration.value}" DB 计算="${expDuration}"（${data.stats.sessions.length} 次）`);
    const expWords = fmtCompact(totalWords);
    recordCheck(entry, '累计读完字词与 DB sessions 计算一致（约当页数 = 字词/300）', pageInfo.words.value.replace(/\s+/g, '') === `${expWords}字词` && pageInfo.words.sub.includes(`约 ${Math.round(totalWords / 300)} 页`), `UI="${pageInfo.words.value}" 期望="${expWords} 字词" sub="${pageInfo.words.sub}"`);
    const expDays = new Set(sessions.map((s) => localDateKey(s.startedAt))).size;
    recordCheck(entry, '阅读天数 = 有阅读的本地日期数；连续天数 ≥ 1', pageInfo.days.value.replace(/\s+/g, '') === `${expDays}天` && /连续阅读\s*1\s*天/.test(pageInfo.goalChips), `UI="${pageInfo.days.value}" 期望=${expDays} 天 chips="${pageInfo.goalChips}"`);
    data.stats.ui = { ringLabel: pageInfo.ringLabel, ringPct, speed: pageInfo.speed, duration: pageInfo.duration, words: pageInfo.words, days: pageInfo.days, goalChips: pageInfo.goalChips };

    // 图表
    const chartByTitle = Object.fromEntries(pageInfo.chartCards.map((c) => [c.title, c]));
    const trendTitles = ['阅读速度趋势', '每日阅读时长', '阅读时段分布', '近 12 周热力图'];
    recordCheck(entry, '4 个图表卡片齐全（速度趋势 / 每日时长 / 时段分布 / 热力图）', trendTitles.every((t) => chartByTitle[t]), pageInfo.chartCards.map((c) => c.title).join(' / '));
    const speedCard = chartByTitle['阅读速度趋势'];
    const durCard = chartByTitle['每日阅读时长'];
    const hourCard = chartByTitle['阅读时段分布'];
    recordCheck(entry, '速度趋势 AreaChart 已绘制且非空态（无 Recharts 宽高警告）', speedCard && speedCard.svg === 1 && speedCard.svgW > 200 && speedCard.svgH > 120 && speedCard.areaPath && !speedCard.empty && issues.rechartsWarnings.length === 0, JSON.stringify({ svgW: speedCard?.svgW, svgH: speedCard?.svgH, empty: speedCard?.empty, rechartsWarnings: issues.rechartsWarnings.length }));
    const activeDays14 = 1; // 仅今天有数据（所有真实会话均在本次运行当天产生）
    recordCheck(entry, '每日阅读时长 BarChart 已绘制且非空态（今天有 1 根非空柱，14 天 X 轴首尾为 14 天前与今天）', !!durCard && durCard.svg === 1 && durCard.bars === activeDays14 && !durCard.empty && durCard.svgW > 200 && durCard.xLabels[0] === earliestLabel(14) && durCard.xLabels[durCard.xLabels.length - 1] === todayLabel, JSON.stringify({ bars: durCard?.bars, svgW: durCard?.svgW, svgH: durCard?.svgH, xFirst: durCard?.xLabels?.[0], xLast: durCard?.xLabels?.[durCard.xLabels.length - 1] }));
    recordCheck(entry, '时段分布条形图已绘制且非空态（当前时段 1 根非空柱，6 个时段标签）', !!hourCard && hourCard.svg === 1 && hourCard.bars >= 1 && !hourCard.empty && hourCard.svgH > 100 && (hourCard.yLabels || []).length >= 6, JSON.stringify({ bars: hourCard?.bars, svgH: hourCard?.svgH, yLabels: hourCard?.yLabels }));
    const todayWeekday = (new Date().getDay() + 6) % 7; // 周一=0 … 周日=6
    const expectedRealHeatCells = 84 - (6 - todayWeekday);
    const expectedTodayMinutes = Math.round(data.stats.todayActiveMs / 6000) / 10;
    recordCheck(entry, '12 周热力图：12×7=84 格（周一起始，今天之后留空），已过天数格数正确、今日高亮且分钟数与 DB 一致', pageInfo.heatTotalCells === 84 && pageInfo.heatCells === expectedRealHeatCells && pageInfo.heatToday === todayKey && Math.abs(pageInfo.heatMinutes - expectedTodayMinutes) <= 0.11, `total=${pageInfo.heatTotalCells} realCells=${pageInfo.heatCells}/${expectedRealHeatCells}（今天周${'一二三四五六日'[todayWeekday]}，其后 ${84 - expectedRealHeatCells} 格留空） today=${pageInfo.heatToday} minutes=${pageInfo.heatMinutes}（期望 ${expectedTodayMinutes}）；${pageInfo.heatSummary}`);

    // 书籍明细
    const rowTitles = pageInfo.bookRows.map((r) => r.title);
    recordCheck(entry, '书籍明细至少包含《慢读的艺术》与 The Lantern Library', rowTitles.includes('慢读的艺术') && rowTitles.includes('The Lantern Library'), rowTitles.join(' / '));
    const slowRow = pageInfo.bookRows.find((r) => r.title === '慢读的艺术');
    const lanternRow = pageInfo.bookRows.find((r) => r.title === 'The Lantern Library');
    const slowAgg = bookAgg['sample-slow-reading'];
    const lanternAgg = bookAgg['sample-lantern-library'];
    recordCheck(entry, '书籍明细《慢读的艺术》数值与 DB 分组一致', !!slowRow && slowRow.metrics.includes(`累计时长=${fmtDuration(slowAgg.activeMs)}`) && slowRow.metrics.includes(`读完字词=${fmtCompact(slowAgg.wordsRead)}`) && slowRow.metrics.some((m) => m === `阅读次数=${slowAgg.sessions} 次`), JSON.stringify(slowRow));
    recordCheck(entry, '书籍明细 The Lantern Library 数值与 DB 分组一致', !!lanternRow && lanternAgg && lanternRow.metrics.includes(`累计时长=${fmtDuration(lanternAgg.activeMs)}`) && lanternRow.metrics.includes(`读完字词=${fmtCompact(lanternAgg.wordsRead)}`) && lanternRow.metrics.some((m) => m === `阅读次数=${lanternAgg.sessions} 次`), JSON.stringify(lanternRow));
    data.stats.byBookUi = pageInfo.bookRows;

    // 最近阅读记录：与 DB 最新 10 条 session 逐行核对（行数 = min(10, sessions)，按 startedAt 倒序；书名 / 字词 / 时长 / 速度；0 字词或不足 1s 显示 --；至少 1 行真实正速度；无 NaN）
    const expectedRecent = sessions.slice().sort((a, b) => b.startedAt - a.startedAt).slice(0, 10);
    const recentRows = pageInfo.recent;
    const recentRowCheck = recentRows.map((r, i) => {
      const s = expectedRecent[i];
      if (!s) return { ok: false, why: 'extra-row' };
      const titleOk = r[1].includes(s.bookTitle);
      const wordsOk = r[3].replace(/\s+/g, '') === `${fmtCompact(s.wordsRead)}字词`;
      const durOk = r[2].replace(/\s+/g, ' ').trim() === fmtDuration(s.activeMs);
      const wpm = sessionWpm(s);
      let speedOk;
      if (wpm <= 0) {
        speedOk = r[4] === '--';
      } else {
        const m = /^([\d,]+)\s*(字|词)\/分$/.exec(r[4]);
        const shown = m ? Number(m[1].replace(/,/g, '')) : NaN;
        const unitOk = !!m && m[2] === (s.language === 'en' ? '词' : '字');
        speedOk = !!m && unitOk && Math.abs(shown - wpm) <= Math.max(2, wpm * 0.01);
      }
      return { ok: titleOk && wordsOk && durOk && speedOk, book: s.bookTitle, wordsOk, durOk, speedOk };
    });
    const positiveSpeedRows = expectedRecent.filter((s) => sessionWpm(s) > 0).length;
    const zeroSpeedRows = expectedRecent.filter((s) => sessionWpm(s) <= 0).length;
    const recentTitles = Array.from(new Set(expectedRecent.map((s) => s.bookTitle)));
    recordCheck(
      entry,
      '最近阅读记录与 DB 最新 10 条 session 逐行一致：行数 = min(10, sessions)、按开始时间倒序、书名/字词/时长/速度（wordsRead÷(activeMs/60000)）吻合、0 字词或不足 1s 显示 --、至少 1 行真实正速度、无 NaN',
      recentRows.length === expectedRecent.length && recentRowCheck.every((x) => x.ok) && positiveSpeedRows >= 1 && recentRows.every((r) => !/NaN|undefined|Infinity/.test(r.join(' '))),
      `rows=${recentRows.length}/${expectedRecent.length} 正速度行=${positiveSpeedRows} 0值行=${zeroSpeedRows} 涉及书=${recentTitles.join('/')}；不一致=${JSON.stringify(recentRowCheck.filter((x) => !x.ok).slice(0, 2))}；示例=${JSON.stringify(recentRows[0])}`,
    );
    data.stats.recent = recentRows;
    data.stats.recentCheck = { positiveSpeedRows, zeroSpeedRows, titles: recentTitles };

    // 范围切换 7 / 14 / 30
    const rangeResults = {};
    for (const label of ['近 7 天', '近 14 天', '近 30 天']) {
      await page.locator('.segmented button', { hasText: label }).click();
      await sleep(600);
      const r = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('.chart-card'));
        const byTitle = (t) => cards.find((c) => (c.querySelector('.chart-title')?.textContent || '').trim() === t);
        const dur = byTitle('每日阅读时长');
        const speed = byTitle('阅读速度趋势');
        const xLabels = (c) =>
          Array.from(c.querySelectorAll('.recharts-xAxis-tick-labels text'))
            .map((t) => (t.textContent || '').trim())
            .filter(Boolean);
        return {
          pressed: Array.from(document.querySelectorAll('.segmented button')).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim()),
          activeClass: Array.from(document.querySelectorAll('.segmented button')).filter((b) => b.classList.contains('is-active')).map((b) => b.textContent.trim()),
          durBars: dur ? dur.querySelectorAll('.recharts-bar-rectangles > g').length : 0,
          durX: xLabels(dur),
          speedX: xLabels(speed),
          durLegend: (dur?.querySelector('.chart-legend')?.textContent || '').replace(/\s+/g, ' ').trim(),
          speedLegend: (speed?.querySelector('.chart-legend')?.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      });
      rangeResults[label] = r;
    }
    data.stats.ranges = rangeResults;
    const rangeOk = [7, 14, 30].every((n) => {
      const key = `近 ${n} 天`;
      const r = rangeResults[key];
      return r.durX[0] === earliestLabel(n) && r.speedX[0] === earliestLabel(n) && r.durX[r.durX.length - 1] === todayLabel && r.speedX[r.speedX.length - 1] === todayLabel && r.durBars >= 1;
    });
    recordCheck(entry, '切换 7/14/30 天：速度趋势与每日时长两张图的 X 轴范围分别更新为 7/14/30 天（首刻度 = 起始日，末刻度 = 今天）', rangeOk && new Set([rangeResults['近 7 天'].durX[0], rangeResults['近 14 天'].durX[0], rangeResults['近 30 天'].durX[0]]).size === 3, JSON.stringify({ d7: rangeResults['近 7 天'].durX, d14: rangeResults['近 14 天'].durX, d30: rangeResults['近 30 天'].durX }));
    recordCheck(entry, '切换范围按钮 aria-pressed 与 is-active 同步，仅影响每日趋势图（累计指标/图例合计保持不变）', ['近 7 天', '近 14 天', '近 30 天'].every((k) => rangeResults[k].pressed.length === 1 && rangeResults[k].pressed[0] === k && rangeResults[k].activeClass.length === 1 && rangeResults[k].activeClass[0] === k) && rangeResults['近 7 天'].durLegend === rangeResults['近 14 天'].durLegend && rangeResults['近 14 天'].durLegend === rangeResults['近 30 天'].durLegend && /合计\s*[\d.]+\s*分钟/.test(rangeResults['近 7 天'].durLegend), JSON.stringify({ d7: rangeResults['近 7 天'].durLegend, d30: rangeResults['近 30 天'].durLegend }));

    // 回到 14 天，原始数据状态无错误后截图 stats.png（fullPage）
    await page.locator('.segmented button', { hasText: '近 14 天' }).click();
    await sleep(700);
    await dismissToasts(page);
    recordCheck(entry, '截至截图时无 Recharts 宽高警告、无 console error / pageerror', issues.rechartsWarnings.length === 0 && issues.unexpected.filter((x) => x.phase === 'D18').length === 0, `rechartsWarnings=${issues.rechartsWarnings.length} unexpected=${issues.unexpected.filter((x) => x.phase === 'D18').length}`);
    await shot(page, 'stats.png', { fullPage: true });
  });

  // -------------------------------------------------------------------------
  // D19 导出（/stats 与 /settings）JSON 校验
  // -------------------------------------------------------------------------
  await runStep('D19', '在 /stats 与 /settings 导出数据：捕获 download，JSON 可解析、含 sessions/progress/books、settings.ai 不含 apiKey', async (entry) => {
    const dbBefore = await readDB(page);
    const validateExport = async (file, label) => {
      const raw = await fsp.readFile(file, 'utf8');
      const json = JSON.parse(raw);
      const ai = json?.settings?.ai || {};
      const aiStr = JSON.stringify(ai);
      const res = {
        app: json.app,
        version: json.version,
        exportedAt: json.exportedAt,
        sessions: Array.isArray(json.sessions) ? json.sessions.length : -1,
        progress: Array.isArray(json.progress) ? json.progress.length : -1,
        books: Array.isArray(json.books) ? json.books.length : -1,
        annotations: Array.isArray(json.annotations) ? json.annotations.length : -1,
        hasStats: !!json.stats && typeof json.stats.allTime === 'object',
        aiKeys: Object.keys(ai),
        apiKeyKeyPresent: Object.prototype.hasOwnProperty.call(ai, 'apiKey'),
        apiKeyStringInAi: aiStr.includes('apiKey'),
        apiKeyAnywhereInSettings: JSON.stringify(json.settings).includes('apiKey'),
        aiModel: ai.model,
        aiBaseUrl: ai.baseUrl,
        bookHasChapters: Array.isArray(json.books) && json.books.some((b) => Array.isArray(b.chapters)),
        size: raw.length,
      };
      recordCheck(
        entry,
        `${label} 导出 JSON 可解析、app 字段为「Read I.N.G」，包含 sessions/progress/books/annotations/stats`,
        res.app === 'Read I.N.G' && res.version === 1 && res.sessions === dbBefore.sessions.length && res.sessions >= 2 && res.progress >= 2 && res.books === dbBefore.books.length && res.annotations === dbBefore.annotations.length && res.hasStats,
        `app=${res.app} version=${res.version} sessions=${res.sessions}/${dbBefore.sessions.length} progress=${res.progress} books=${res.books}/${dbBefore.books.length} annotations=${res.annotations} size=${res.size}B`,
      );
      recordCheck(
        entry,
        `${label} 导出脱敏：settings.ai 中不存在 apiKey 键（不是空串），也无 apiKey 字符串`,
        !res.apiKeyKeyPresent && !res.apiKeyStringInAi && !res.apiKeyAnywhereInSettings && res.aiModel === 'mock-translator' && res.aiBaseUrl === mockBase,
        `ai keys=[${res.aiKeys.join(',')}] apiKeyKeyPresent=${res.apiKeyKeyPresent} model=${res.aiModel}`,
      );
      recordCheck(entry, `${label} 导出书本仅元数据（不含 chapters 正文）`, res.bookHasChapters === false, `bookHasChapters=${res.bookHasChapters}`);
      return res;
    };

    // /stats 导出
    await dismissToasts(page);
    const [dl1] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('.stats-head button', { hasText: '导出数据' }).click()]);
    const file1 = path.join(TEMP_DIR, 'export-stats.json');
    await dl1.saveAs(file1);
    const exp1 = await validateExport(file1, '/stats');
    exp1.suggestedFilename = dl1.suggestedFilename();
    recordCheck(entry, '/stats 下载文件名为 read-ing-data-YYYYMMDD.json（新品牌）', /^read-ing-data-\d{8}\.json$/.test(exp1.suggestedFilename), exp1.suggestedFilename);
    data.exports = { stats: exp1 };
    await dismissToasts(page);

    // /settings 导出
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    await dismissToasts(page);
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('.set-data button', { hasText: '导出数据' }).click()]);
    const file2 = path.join(TEMP_DIR, 'export-settings.json');
    await dl2.saveAs(file2);
    const exp2 = await validateExport(file2, '/settings');
    exp2.suggestedFilename = dl2.suggestedFilename();
    recordCheck(entry, '/settings 下载文件名为 read-ing-data-YYYYMMDD.json（新品牌）', /^read-ing-data-\d{8}\.json$/.test(exp2.suggestedFilename), exp2.suggestedFilename);
    data.exports.settings = exp2;
    await dismissToasts(page);
    // settings-ai.png：AI 已配置 + 阅读与统计（全页）
    await sleep(400);
    await shot(page, 'settings-ai.png', { fullPage: true });
  });

  // -------------------------------------------------------------------------
  // D20 设置项修改持久化、报告目标同步、快捷键小抄、重置统计（保留书库/进度/笔记/译文）
  // -------------------------------------------------------------------------
  await runStep('D20', '/settings：AI 已配置；改每日目标 15 分钟 + 空闲 45 秒并持久化；报告目标同步；快捷键小抄含音量键；重置统计仅清 sessions', async (entry) => {
    const dbBefore = await readDB(page);
    const badge = (await page.locator('.set-ai [data-ai-status-badge]').innerText()).trim();
    recordCheck(entry, '设置页 AI 面板显示「已配置」', badge === '已配置', badge);
    const kbdInfo = await page.evaluate(() => ({
      items: Array.from(document.querySelectorAll('.kbd-list li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
      keys: Array.from(document.querySelectorAll('.kbd-list kbd')).map((k) => (k.textContent || '').trim()),
    }));
    const kbd = kbdInfo.items;
    recordCheck(entry, '快捷键小抄列出手机音量键映射（音量下/音量上 → 下一页/上一页，Android App 阅读器内）', kbd.some((k) => k.includes('音量下') && k.includes('音量上') && k.includes('下一页') && k.includes('上一页') && k.includes('Android')), kbd[0] || 'missing');
    recordCheck(entry, '快捷键小抄已移除「暂停/继续阅读计时」与 P 行（底部计时控件移除），保留 音量键/方向键/Space/B/T/Esc 共 6 项', kbd.length === 6 && !kbd.some((k) => k.includes('暂停') || k.includes('继续阅读计时')) && !kbdInfo.keys.includes('P') && kbd.some((k) => k.includes('上一章')) && kbd.some((k) => k.includes('向下')) && kbd.some((k) => k.includes('添加书签')) && kbd.some((k) => k.includes('翻译')) && kbd.some((k) => k.includes('Esc')), `count=${kbd.length} keys=[${kbdInfo.keys.join(',')}]`);
    data.kbd = kbd;
    const aboutInfo = await page.evaluate(() => ({
      text: (document.querySelector('.set-about')?.textContent || '').replace(/\s+/g, ' ').trim(),
      badge: (document.querySelector('.set-about-title-row .badge')?.textContent || '').trim(),
      version: (document.querySelector('.set-about-foot')?.textContent || '').replace(/\s+/g, ' ').trim(),
      pageText: document.body.innerText,
      sidebar: (document.querySelector('.sidebar-version')?.textContent || '').trim(),
      brand: (document.querySelector('.sidebar .brand-name')?.textContent || '').trim(),
    }));
    recordCheck(
      entry,
      `设置页关于区与全页使用 Read I.N.G ${APP_VERSION}，可见文本无旧品牌 Readest`,
      aboutInfo.text.includes('关于 Read I.N.G') && aboutInfo.badge === APP_VERSION && aboutInfo.text.includes(APP_VERSION) && aboutInfo.version.includes(`Read I.N.G ${APP_VERSION}`) && aboutInfo.sidebar.startsWith(`Read I.N.G ${APP_VERSION}`) && aboutInfo.brand === 'Read I.N.G' && !/Readest/.test(aboutInfo.pageText),
      `brand=${aboutInfo.brand}｜badge=${aboutInfo.badge}｜version=${aboutInfo.version.slice(0, 40)}｜oldBrandVisible=${/Readest/.test(aboutInfo.pageText)}`,
    );
    const exp2Text = await fsp.readFile(path.join(TEMP_DIR, 'export-settings.json'), 'utf8');
    recordCheck(entry, '导出 JSON 全文无旧品牌字符串 Readest（技术标识外）', !/Readest/.test(exp2Text), `containsOldBrand=${/Readest/.test(exp2Text)}`);

    const sessionsBefore = dbBefore.sessions.length;
    const progressBefore = dbBefore.progress.length;
    const annBefore = dbBefore.annotations.length;
    const transBefore = dbBefore.translations.length;
    const booksBefore = dbBefore.books.length;

    await page.fill('#set-goal', '15');
    await page.fill('#set-idle', '45');
    await sleep(200);
    const dirtyStatus = (await page.locator('.set-save-bar .set-status').innerText()).trim();
    recordCheck(entry, '修改目标/空闲后显示「有未保存的更改」', dirtyStatus.includes('有未保存的更改'), dirtyStatus);
    await page.locator('.set-save-bar button', { hasText: '保存偏好' }).click();
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('每日目标 15 分钟') && t.text.includes('空闲暂停 45 秒')), { timeout: 6000, label: 'prefs-saved-toast' });
    await dismissToasts(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    const persisted = { goal: await page.inputValue('#set-goal'), idle: await page.inputValue('#set-idle') };
    const dbSet = await readDB(page);
    recordCheck(entry, '每日目标 15 分钟 / 空闲阈值 45 秒 刷新后持久化', persisted.goal === '15' && persisted.idle === '45' && dbSet.settings[0]?.dailyGoalMinutes === 15 && dbSet.settings[0]?.idleTimeoutSeconds === 45, JSON.stringify(persisted));
    data.settingsAfter = { dailyGoalMinutes: dbSet.settings[0]?.dailyGoalMinutes, idleTimeoutSeconds: dbSet.settings[0]?.idleTimeoutSeconds };

    // 报告页目标随之变化
    await page.locator('.side-nav a', { hasText: '阅读报告' }).click();
    await page.waitForSelector('.stats-page .goal-card', { timeout: 15000 });
    await sleep(800);
    const ring2 = await page.locator('.goal-ring').getAttribute('aria-label');
    const goalTitle2 = (await page.locator('.goal-title').innerText()).trim();
    const todayMs = data.stats.todayActiveMs;
    const expectedPct15 = todayMs > 0 ? Math.max(1, Math.min(100, Math.round((todayMs / (15 * 60000)) * 100))) : 0;
    const ringPct2 = Number((/完成度\s+(\d+)%/.exec(ring2) || [])[1]);
    recordCheck(entry, '阅读报告今日目标环随设置变化（目标 15 分钟，完成度 % 按新目标重算）', ring2.includes('目标 15 分钟') && ringPct2 === expectedPct15 && ringPct2 !== data.stats.ui.ringPct, `旧 ${data.stats.ui.ringPct}% → 新 ${ringPct2}%（期望 ${expectedPct15}%）；aria="${ring2}"`);
    data.stats.goalAfterChange = { ring2, ringPct2, expectedPct15, goalTitle2 };

    // 重置统计：确认文案 + 取消 + 确认
    await page.goto(`${base}/#/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai-panel]', { timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
    await dismissToasts(page);
    await page.locator('.set-data button', { hasText: '重置统计' }).click();
    await page.waitForSelector('.modal');
    const confirmTxt = (await page.locator('.modal').innerText()).replace(/\s+/g, ' ');
    recordCheck(entry, '重置统计确认弹窗说明保留书库/进度/笔记/书签/译文', confirmTxt.includes('重置全部阅读统计') && confirmTxt.includes('书库藏书、阅读进度、笔记、书签与译文缓存都会保留') && confirmTxt.includes('清空所有阅读会话') && confirmTxt.includes('确认重置统计'), confirmTxt.slice(0, 130));
    await page.locator('.modal .btn-secondary').click();
    await page.waitForSelector('.modal', { state: 'detached' });
    recordCheck(entry, '取消重置：sessions 未清空', (await readDB(page)).sessions.length === sessionsBefore, `sessions=${sessionsBefore}`);
    await page.locator('.set-data button', { hasText: '重置统计' }).click();
    await page.waitForSelector('.modal');
    await page.locator('[data-confirm-action]').click();
    await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('阅读会话与速度统计已清空')), { timeout: 8000, label: 'reset-toast' });
    await page.waitForSelector('.modal', { state: 'detached' });
    await dismissToasts(page);
    await pollDB(page, (db) => db.sessions.length === 0, { label: 'sessions-cleared' });
    const dbAfterReset = await readDB(page);
    recordCheck(entry, '确认重置：sessions 清空为 0', dbAfterReset.sessions.length === 0, `sessions=${dbAfterReset.sessions.length}`);
    recordCheck(
      entry,
      '重置后保留：书库 3 本、阅读进度、笔记/划线、译文缓存、设置',
      dbAfterReset.books.length === booksBefore && dbAfterReset.progress.length === progressBefore && dbAfterReset.annotations.length === annBefore && dbAfterReset.translations.length === transBefore && dbAfterReset.settings[0]?.dailyGoalMinutes === 15 && dbAfterReset.settings[0]?.ai?.model === 'mock-translator',
      `books=${dbAfterReset.books.length}/${booksBefore} progress=${dbAfterReset.progress.length}/${progressBefore} annotations=${dbAfterReset.annotations.length}/${annBefore} translations=${dbAfterReset.translations.length}/${transBefore}`,
    );
    data.reset = { sessionsBefore, progressBefore, annBefore, transBefore, booksBefore, after: { sessions: dbAfterReset.sessions.length, books: dbAfterReset.books.length, progress: dbAfterReset.progress.length, annotations: dbAfterReset.annotations.length, translations: dbAfterReset.translations.length } };

    // 报告页空态
    await page.locator('.side-nav a', { hasText: '阅读报告' }).click();
    await page.waitForSelector('.stats-page', { timeout: 15000 });
    await sleep(900);
    const emptyInfo = await page.evaluate(() => {
      const metric = (label) => {
        const card = Array.from(document.querySelectorAll('.metric-grid .metric-card')).find((c) => (c.querySelector('.metric-label')?.textContent || '').trim() === label);
        return { value: (card?.querySelector('.metric-value')?.textContent || '').replace(/\s+/g, ' ').trim(), sub: (card?.querySelector('.metric-sub')?.textContent || '').replace(/\s+/g, ' ').trim() };
      };
      return {
        text: document.body.innerText,
        emptyState: !!document.querySelector('.stats-empty'),
        emptyText: (document.querySelector('.stats-empty')?.textContent || '').replace(/\s+/g, ' ').trim(),
        speed: metric('平均阅读速度').value,
        duration: metric('累计阅读时长').value,
        words: metric('累计读完字词').value,
        days: metric('阅读天数').value,
        ring: document.querySelector('.goal-ring')?.getAttribute('aria-label') || '',
        chartEmpty: document.querySelectorAll('.chart-empty').length,
        resetDisabled: document.querySelector('.stats-head .btn-danger-ghost')?.disabled === true,
      };
    });
    recordCheck(
      entry,
      '重置后报告回到空态：优雅 0 / --，无 NaN/Infinity/undefined，无 Recharts 警告',
      emptyInfo.emptyState && emptyInfo.emptyText.includes('还没有阅读记录') && emptyInfo.speed === '--' && emptyInfo.duration.replace(/\s+/g, ' ') === '0 分钟' && emptyInfo.words.replace(/\s+/g, '') === '0字词' && emptyInfo.days.replace(/\s+/g, '') === '0天' && !/NaN|Infinity|undefined/.test(emptyInfo.text) && emptyInfo.ring.includes('完成度 0%') && emptyInfo.chartEmpty >= 3 && emptyInfo.resetDisabled && issues.rechartsWarnings.length === 0,
      JSON.stringify({ emptyState: emptyInfo.emptyState, speed: emptyInfo.speed, duration: emptyInfo.duration, words: emptyInfo.words, days: emptyInfo.days, ring: emptyInfo.ring, chartEmpty: emptyInfo.chartEmpty, resetDisabled: emptyInfo.resetDisabled, rechartsWarn: issues.rechartsWarnings.length }),
    );
    await dismissToasts(page);

    // 重置后再真实阅读一小段，产生最终数据（供最终状态与移动端截图使用）
    await page.locator('.side-nav a', { hasText: '书库' }).click();
    await waitLibraryReady(page);
    await dismissToasts(page);
    await openBookFromLibrary(page, '慢读的艺术');
    await openTocAndSelect(page, 3);
    await sleep(600);
    const preFinalIds = new Set((await getBookState(page, 'sample-slow-reading')).sessions.map((s) => s.id));
    await page.mouse.move(700, 480);
    await page.mouse.click(700, 480);
    const t0 = Date.now();
    let k = 0;
    while (Date.now() - t0 < 10500) {
      await sleep(1650);
      await page.mouse.wheel(0, 310 + (k % 2) * 30);
      k += 1;
    }
    const elapsedFinal = Date.now() - t0;
    // 向上滚回章首，让章节标题与正文首屏可见（底部已无 HUD）
    for (let j = 0; j < 12; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -620);
      await sleep(190);
    }
    await sleep(1000);
    const scFinal = await getScroll(page);
    const stFinal = await waitBookState(page, 'sample-slow-reading', (st) => {
      const cur = st.latest;
      return cur && !preFinalIds.has(cur.id) && cur.activeMs >= 8000 && cur.wordsRead > 0 ? st : false;
    }, { timeout: 11000, interval: 350, label: 'final-read-session' });
    const sessFinal = stFinal.latest;
    const finalWpm = sessionWpm(sessFinal);
    await dismissToasts(page);
    recordCheck(entry, '重置后在第 4 章「重读的勇气」真实阅读 ~10.5s：新会话落库 activeMs ≥ 8s、wordsRead > 0、速度 > 0', scFinal.chapterIndex === 3 && sessFinal.activeMs >= 8000 && sessFinal.activeMs <= elapsedFinal + 7000 && sessFinal.wordsRead > 0 && finalWpm > 0, JSON.stringify({ chapter: scFinal.chapterIndex, activeMs: sessFinal.activeMs, elapsedMs: elapsedFinal, wordsRead: sessFinal.wordsRead, wpm: Number(finalWpm.toFixed(1)) }));
    data.finalRead = { chapter: 3, sessionId: sessFinal.id, activeMs: sessFinal.activeMs, elapsedMs: elapsedFinal, wordsRead: sessFinal.wordsRead, wpm: Number(finalWpm.toFixed(1)), progress: { totalWordsRead: stFinal.progress.totalWordsRead, percent: Number(stFinal.progress.percent.toFixed(2)), chapterWords: stFinal.progress.chapterWords } };
    // reader.png（纸感 + 章节正文首屏；底部无计时 HUD、无遮挡控件）
    const boxInfo = await page.evaluate(() => {
      const h1 = document.querySelector('.reader-chapter-title')?.getBoundingClientRect();
      return { h1Top: Math.round(h1?.top || 0), h1Bottom: Math.round(h1?.bottom || 0), vh: window.innerHeight, viewportScroll: window.scrollY };
    });
    const chromeFinal = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, 'reader.png 截图取景：章节标题可见、底部无计时/暂停控件且无遮挡、无弹层/toast', boxInfo.h1Top > 60 && boxInfo.h1Bottom < 420 && chromeOk(chromeFinal) && (await page.locator('.toast').count()) === 0 && (await page.locator('[data-toc-drawer], [data-appearance-drawer], [data-ai-popover]').count()) === 0, JSON.stringify({ ...boxInfo, chrome: chromeBrief(chromeFinal) }).slice(0, 320));
    data.noHud.final = chromeFinal;
    await shot(page, 'reader.png');

    // reader-dark.png：切夜间主题截图后恢复纸感
    await page.locator('[data-toolbar-action="appearance"]').click();
    await page.waitForSelector('[data-appearance-drawer]');
    await page.locator('[data-theme-option="dark"]').click();
    await sleep(350);
    await page.locator('[data-appearance-drawer] [aria-label="关闭排版面板"]').click();
    await page.waitForSelector('[data-appearance-drawer]', { state: 'detached' });
    await sleep(450);
    const darkState = await page.evaluate(() => ({ theme: document.querySelector('[data-reader-root]').getAttribute('data-reader-theme'), bg: getComputedStyle(document.querySelector('[data-reader-root]')).backgroundColor }));
    const chromeDark = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '夜间主题切换成功（#15171A）且底部仍无计时/暂停控件（用于 reader-dark.png）', darkState.theme === 'dark' && darkState.bg === 'rgb(21, 23, 26)' && chromeOk(chromeDark), JSON.stringify({ darkState, chrome: chromeBrief(chromeDark) }).slice(0, 280));
    await shot(page, 'reader-dark.png');
    await page.locator('[data-toolbar-action="appearance"]').click();
    await page.waitForSelector('[data-appearance-drawer]');
    await page.locator('[data-theme-option="paper"]').click();
    await sleep(250);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-appearance-drawer]', { state: 'detached' });
    await sleep(450);
    const paperBack = await page.evaluate(() => document.querySelector('[data-reader-root]').getAttribute('data-reader-theme'));
    recordCheck(entry, '截图后恢复纸感主题并保持（Esc 关闭抽屉）', paperBack === 'paper', paperBack);
  });

  // -------------------------------------------------------------------------
  // E22 键盘可用性
  // -------------------------------------------------------------------------
  await runStep('E22', '键盘：焦点样式、Space/j/k 滚动、b 书签、←/→ 与 [ ] 换章、t 开关 AI 面板、p 不再触发暂停、Esc 关闭抽屉、弹层打开时不误触发、输入框聚焦时不触发快捷键', async (entry) => {
    // 焦点可见
    const active0 = await page.evaluate(() => {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      return document.activeElement.tagName;
    });
    await page.keyboard.press('Tab');
    await sleep(150);
    const focusInfo = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      return { tag: el?.tagName, label: el?.getAttribute('aria-label') || (el?.textContent || '').trim().slice(0, 20), outlineStyle: cs?.outlineStyle, outlineWidth: cs?.outlineWidth, outlineColor: cs?.outlineColor, boxShadow: cs?.boxShadow };
    });
    recordCheck(entry, 'Tab 聚焦元素显示可见焦点样式（:focus-visible 2px 轮廓）', !!focusInfo.tag && focusInfo.tag !== 'BODY' && focusInfo.outlineStyle !== 'none' && parseFloat(focusInfo.outlineWidth) >= 1.5, JSON.stringify(focusInfo));

    // 回到章首再测试向下快捷键（上一步可能停在章末，避免向下滚动被边界钳制）
    await page.evaluate(() => {
      const sc = document.querySelector('[data-reader-scroll]');
      if (sc) sc.scrollTop = 0;
    });
    await sleep(350);
    // 点击正文左边距空白，让焦点离开按钮
    await page.locator('[data-reader-scroll]').click({ position: { x: 160, y: 420 } });
    await sleep(200);
    const sc0 = await getScroll(page);
    // Space 下滚一屏（0.85 视口）
    await page.keyboard.press('Space');
    await sleep(900);
    const sc1 = await getScroll(page);
    recordCheck(entry, 'Space 向下滚动约一屏（0.85 × 视口高度）', sc1.scrollTop - sc0.scrollTop >= sc0.winH * 0.6 && sc1.chapterIndex === sc0.chapterIndex, `${Math.round(sc0.scrollTop)} → ${Math.round(sc1.scrollTop)}（Δ${Math.round(sc1.scrollTop - sc0.scrollTop)}，视口 ${sc0.winH}）`);
    // j / k
    await page.keyboard.press('j');
    await sleep(800);
    const sc2 = await getScroll(page);
    await page.keyboard.press('k');
    await sleep(800);
    const sc3 = await getScroll(page);
    recordCheck(entry, 'j 向下 / k 向上滚动', sc2.scrollTop > sc1.scrollTop && sc3.scrollTop < sc2.scrollTop, `${Math.round(sc1.scrollTop)} → j:${Math.round(sc2.scrollTop)} → k:${Math.round(sc3.scrollTop)}`);

    // v1.0.1：p 暂停快捷键与底部计时 HUD 已移除 —— 按 p 不应改变滚动位置/章节，也不应出现任何计时或暂停控件
    const pBefore = await getScroll(page);
    await page.keyboard.press('p');
    await sleep(450);
    const pAfter = await getScroll(page);
    const chromeAfterP = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '按 p 不再触发暂停/继续：滚动位置与章节不变，页面无任何计时/暂停控件或提示', pAfter.scrollTop === pBefore.scrollTop && pAfter.chapterIndex === pBefore.chapterIndex && chromeOk(chromeAfterP) && (await page.locator('.toast').count()) === 0, JSON.stringify({ scrollTop: Math.round(pBefore.scrollTop), chapter: pBefore.chapterIndex, chrome: chromeBrief(chromeAfterP) }).slice(0, 280));

    // t 开关 AI 双语面板（Esc 关闭）
    await page.keyboard.press('t');
    await page.waitForSelector('[data-ai-popover]', { timeout: 4000 });
    const aiOpenByT = (await page.locator('[data-ai-popover]').count()) === 1;
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-ai-popover]', { state: 'detached', timeout: 4000 });
    recordCheck(entry, 't 打开 AI 双语面板，Esc 关闭', aiOpenByT && (await page.locator('[data-ai-popover]').count()) === 0, `opened=${aiOpenByT}`);

    // b 添加 / 移除书签
    const bmBefore = (await readDB(page)).annotations.filter((a) => a.bookId === 'sample-slow-reading' && a.type === 'bookmark').length;
    await page.keyboard.press('b');
    await pollDB(page, (db) => db.annotations.filter((a) => a.bookId === 'sample-slow-reading' && a.type === 'bookmark').length === bmBefore + 1, { label: 'b-key-add-bookmark' });
    await dismissToasts(page);
    await page.keyboard.press('b');
    await pollDB(page, (db) => db.annotations.filter((a) => a.bookId === 'sample-slow-reading' && a.type === 'bookmark').length === bmBefore, { label: 'b-key-remove-bookmark' });
    recordCheck(entry, 'b 添加书签（+1）再按一次移除（-1）', true, `bookmarks ${bmBefore} → ${bmBefore + 1} → ${bmBefore}`);
    await dismissToasts(page);

    // ←/→ 与 [ ] 换章
    const ch0 = (await getScroll(page)).chapterIndex;
    await page.keyboard.press('ArrowRight');
    await sleep(700);
    const chR = (await getScroll(page)).chapterIndex;
    await page.keyboard.press('ArrowLeft');
    await sleep(700);
    const chL = (await getScroll(page)).chapterIndex;
    await page.keyboard.press(']');
    await sleep(700);
    const chBracketR = (await getScroll(page)).chapterIndex;
    await page.keyboard.press('[');
    await sleep(700);
    const chBracketL = (await getScroll(page)).chapterIndex;
    recordCheck(entry, '← / → 与 [ / ] 换章（上一章 / 下一章）', chR === ch0 + 1 && chL === ch0 && chBracketR === ch0 + 1 && chBracketL === ch0, `start=${ch0} → →:${chR} → ←:${chL} → ]:${chBracketR} → [:${chBracketL}`);

    // Esc 关闭抽屉 + 弹层打开时快捷键不误触发
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    const chOverlay0 = (await getScroll(page)).chapterIndex;
    await page.keyboard.press('ArrowRight');
    await sleep(350);
    const chOverlay1 = (await getScroll(page)).chapterIndex;
    const drawerStill = (await page.locator('[data-toc-drawer]').count()) === 1;
    recordCheck(entry, '目录抽屉打开时 ←/→ 快捷键不切换章节', chOverlay1 === chOverlay0 && drawerStill, `chapter ${chOverlay0} → ${chOverlay1}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
    recordCheck(entry, 'Esc 关闭目录抽屉', (await page.locator('[data-toc-drawer]').count()) === 0);

    // 输入框聚焦时不触发快捷键（笔记编辑框）
    const pickNotePara = () => {
      const cands = Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"]'))
        .filter((b) => (b.textContent || '').trim().length >= 12 && b.getAttribute('data-translatable') === 'true')
        .map((b) => {
          const r = b.getBoundingClientRect();
          return { id: Number(b.dataset.blockId), top: r.top, bottom: r.bottom };
        })
        .filter((x) => x.top > 150 && x.bottom < window.innerHeight - 70);
      return cands.length ? cands[Math.floor(cands.length / 2)] : null;
    };
    let notePick = await page.evaluate(pickNotePara);
    if (!notePick) {
      // 当前视口没有完整段落：向上滚一点再看
      await page.mouse.move(700, 460);
      await page.mouse.wheel(0, -280);
      await sleep(900);
      notePick = await page.evaluate(pickNotePara);
    }
    recordCheck(entry, '找到视口内可写笔记的段落（整段位于顶栏下方、视口内）', !!notePick, notePick ? `blockId=${notePick.id} top=${Math.round(notePick.top)} bottom=${Math.round(notePick.bottom)}` : 'none');
    const notePid = notePick ? notePick.id : 0;
    await hoverParagraphAction(page, notePid, 'note');
    const ta = page.locator('[data-selection-popover] [data-legacy-note-input]');
    await ta.waitFor({ timeout: 4000 });
    await ta.click();
    const focusedType = await page.evaluate(() => document.activeElement?.tagName);
    const scAtEdit = await getScroll(page);
    const typed = 'p b [ ] Space 不会被当成快捷键';
    await page.keyboard.type(typed);
    await sleep(350);
    const guard = await page.evaluate(() => ({
      value: document.querySelector('[data-selection-popover] [data-legacy-note-input]')?.value || '',
      chapter: Number(document.querySelector('[data-chapter-index]')?.getAttribute('data-chapter-index')),
      hudNodes: document.querySelectorAll('.reading-hud, [data-reading-hud], [data-hud-toggle], .reader-hud').length,
    }));
    const dbGuard = await readDB(page);
    const guardBm = dbGuard.annotations.filter((a) => a.bookId === 'sample-slow-reading' && a.type === 'bookmark').length;
    const guardScroll = await getScroll(page);
    recordCheck(entry, '输入框聚焦时快捷键不误触发（文本完整输入、未换章、未加书签、未滚动、无计时/暂停控件）', focusedType === 'TEXTAREA' && guard.value === typed && guard.chapter === ch0 && guardBm === bmBefore && guardScroll.chapterIndex === ch0 && Math.abs(guardScroll.scrollTop - scAtEdit.scrollTop) < 2 && guard.hudNodes === 0, JSON.stringify({ focusedType, value: guard.value.slice(0, 24), chapter: guard.chapter, scrollTop: Math.round(guardScroll.scrollTop), bookmarks: guardBm, hudNodes: guard.hudNodes }));
    await page.keyboard.press('Escape');
    await ta.waitFor({ state: 'detached', timeout: 3000 });
    recordCheck(entry, '整段笔记编辑框内 Esc 取消编辑（不保存）', (await page.locator('[data-selection-popover] [data-legacy-note-input]').count()) === 0);
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForSelector('[data-selection-popover]', { state: 'detached', timeout: 3000 }).catch(() => {});
  });

  // -------------------------------------------------------------------------
  // E22b 手机音量键翻页（浏览器派发 readest:volume-key 事件）
  // -------------------------------------------------------------------------
  await runStep('E22b', '手机音量键翻页：next/prev 滚动、章末/章顶切章、TOC/AI 弹层打开时不翻页且不误计字数、自动暂停后事件翻页并恢复计时（IndexedDB 验证）', async (entry) => {
    // 确保在章节顶部、无弹层；阅读器无 HUD / 暂停按钮
    await page.keyboard.press('Escape').catch(() => {});
    await page.mouse.move(700, 480);
    for (let j = 0; j < 14; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(160);
    }
    await sleep(600);
    const start = await getScroll(page);
    const startChapter = start.chapterIndex;
    const chromeStart = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '起始位置：章节顶部、无弹层、无任何计时/暂停控件（底部 HUD 已移除）', start.scrollTop <= 2 && start.maxScroll > 800 && (await page.locator('[data-toc-drawer], [data-ai-popover], [data-ai-modal]').count()) === 0 && chromeOk(chromeStart), JSON.stringify({ chapter: startChapter, top: start.scrollTop, max: start.maxScroll, chrome: chromeBrief(chromeStart) }).slice(0, 300));

    // next：向下滚一屏（0.85 视口高）
    await dispatchVolumeKey(page, 'next');
    await sleep(950);
    const s1 = await getScroll(page);
    const expectNext = Math.min(start.maxScroll, start.scrollTop + 0.85 * start.winH);
    recordCheck(entry, '无弹层时 next：向下滚动 0.85 视口高、不切章', s1.chapterIndex === startChapter && Math.abs(s1.scrollTop - expectNext) <= 14, `scrollTop ${Math.round(start.scrollTop)} → ${Math.round(s1.scrollTop)}（期望 ${Math.round(expectNext)}）`);

    // prev：向上滚一屏
    await dispatchVolumeKey(page, 'prev');
    await sleep(950);
    const s2 = await getScroll(page);
    recordCheck(entry, '无弹层时 prev：向上回退一屏', s2.chapterIndex === startChapter && Math.abs(s2.scrollTop - start.scrollTop) <= 14, `scrollTop ${Math.round(s1.scrollTop)} → ${Math.round(s2.scrollTop)}（期望 ${Math.round(start.scrollTop)}）`);

    // 连续 next 到章末 → 进入下一章顶部；验证切章本身不误计字数
    const dbW0 = await readDB(page);
    const w0 = dbW0.progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    let presses = 0;
    let atBottom = false;
    let wBeforeSwitch = w0;
    let switched = null;
    while (presses < 18) {
      const sc = await getScroll(page);
      if (sc.chapterIndex !== startChapter) {
        switched = sc;
        break;
      }
      if (sc.maxScroll - sc.scrollTop <= 4) {
        atBottom = true;
        await sleep(950);
        wBeforeSwitch = (await readDB(page)).progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
        await dispatchVolumeKey(page, 'next');
        presses += 1;
        await sleep(1100);
        const after = await getScroll(page);
        if (after.chapterIndex !== startChapter) {
          switched = after;
          break;
        }
        continue;
      }
      await dispatchVolumeKey(page, 'next');
      presses += 1;
      await sleep(750);
    }
    await sleep(950);
    const dbW1 = await readDB(page);
    const wAfterSwitch = dbW1.progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    recordCheck(entry, '章末按 next：进入下一章顶部', atBottom && !!switched && switched.chapterIndex === startChapter + 1 && switched.scrollTop <= 4, `按 next ${presses} 次到章末并切章；chapter ${startChapter} → ${switched?.chapterIndex}，scrollTop=${Math.round(switched?.scrollTop ?? -1)}`);
    recordCheck(entry, '章末→下一章 的切章定位不产生字数增量', wAfterSwitch === wBeforeSwitch, `totalWordsRead ${wBeforeSwitch} → ${wAfterSwitch}`);
    const chNext = switched ? switched.chapterIndex : startChapter + 1;

    // 章顶 prev → 上一章底部
    await dispatchVolumeKey(page, 'prev');
    await sleep(1100);
    const sPrev = await getScroll(page);
    const wPrev = (await readDB(page)).progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    await sleep(800);
    const dbWPrev2 = await readDB(page);
    const wPrev2 = dbWPrev2.progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    recordCheck(entry, '章顶按 prev：回到上一章底部', sPrev.chapterIndex === startChapter && sPrev.scrollTop >= sPrev.maxScroll - 8, `chapter ${chNext} → ${sPrev.chapterIndex}，scrollTop=${Math.round(sPrev.scrollTop)} / max=${Math.round(sPrev.maxScroll)}`);
    recordCheck(entry, '章顶→上一章底部 的定位不产生字数增量（等待落库后仍不变）', wPrev === wBeforeSwitch && wPrev2 === wPrev, `totalWordsRead ${wBeforeSwitch} → ${wPrev} → ${wPrev2}`);

    // 打开目录抽屉：派发事件不翻页、不切章、不误计字数
    await page.locator('[data-toolbar-action="toc"]').click();
    await page.waitForSelector('[data-toc-drawer]');
    await sleep(400);
    const scO0 = await getScroll(page);
    const dbO0 = await readDB(page);
    const wO0 = dbO0.progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    await dispatchVolumeKey(page, 'next');
    await sleep(700);
    await dispatchVolumeKey(page, 'prev');
    await sleep(700);
    const scO1 = await getScroll(page);
    const wO1 = (await readDB(page)).progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    recordCheck(entry, '目录弹层打开时派发 next/prev：不翻页、不切章、不误计字数', scO1.scrollTop === scO0.scrollTop && scO1.chapterIndex === scO0.chapterIndex && wO1 === wO0 && (await page.locator('[data-toc-drawer]').count()) === 1, `scrollTop ${Math.round(scO0.scrollTop)} → ${Math.round(scO1.scrollTop)}；chapter ${scO0.chapterIndex} → ${scO1.chapterIndex}；words ${wO0} → ${wO1}`);

    // AI 弹层打开时：不翻页
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-toc-drawer]', { state: 'detached' });
    // 定位到章节中部，确保“若翻页 scrollTop 会变化”（先把鼠标移到正文区域，滚轮才会作用在阅读容器上）
    await page.mouse.move(700, 480);
    for (let j = 0; j < 8; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop < 400 && sc.maxScroll - sc.scrollTop > 900) break;
      await page.mouse.wheel(0, -700);
      await sleep(200);
    }
    await sleep(700);
    await page.locator('[data-toolbar-action="ai"]').click();
    await page.waitForSelector('[data-ai-popover]');
    await sleep(300);
    const scA0 = await getScroll(page);
    const wA0 = (await readDB(page)).progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    await dispatchVolumeKey(page, 'next');
    await sleep(700);
    await dispatchVolumeKey(page, 'prev');
    await sleep(700);
    const scA1 = await getScroll(page);
    const wA1 = (await readDB(page)).progress.find((x) => x.bookId === 'sample-slow-reading')?.totalWordsRead ?? 0;
    recordCheck(entry, 'AI 弹层打开时派发 next/prev：不翻页、不切章、不误计字数', scA1.scrollTop === scA0.scrollTop && scA1.chapterIndex === scA0.chapterIndex && wA1 === wA0 && (await page.locator('[data-ai-popover]').count()) === 1, `scrollTop ${Math.round(scA0.scrollTop)} → ${Math.round(scA1.scrollTop)}；chapter ${scA0.chapterIndex} → ${scA1.chapterIndex}；words ${wA0} → ${wA1}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-ai-popover]', { state: 'detached' });
    await sleep(250);

    // 自动暂停后：派发音量键事件翻页并恢复计时（无手动暂停控件；空闲阈值 45s，全程以 IndexedDB sessions.activeMs 验证）
    // 1) 回到章节顶部，做一次真实滚轮交互；等本次交互后的首次周期落库（≤4s）作为自动暂停前的 activeMs 基线
    await page.mouse.move(700, 480);
    for (let j = 0; j < 10; j += 1) {
      const sc = await getScroll(page);
      if (sc.scrollTop <= 2) break;
      await page.mouse.wheel(0, -700);
      await sleep(180);
    }
    await sleep(500);
    const preIdle = await getBookState(page, 'sample-slow-reading');
    const preIdleBase = preIdle.latest;
    await page.mouse.wheel(0, 160);
    const stA0 = await waitBookState(page, 'sample-slow-reading', (st) => {
      const cur = st.latest;
      return cur && preIdleBase && cur.id === preIdleBase.id && cur.activeMs >= preIdleBase.activeMs + 500 ? st : false;
    }, { timeout: 10000, interval: 250, label: 'save-before-idle' });
    const a0 = stA0.latest.activeMs;
    const a0At = Date.now();
    // 2) 静置 49s（阈值 45s，多出的 ~4s 不应被计时）：期间无任何交互
    await sleep(49000);
    const stA1 = await getBookState(page, 'sample-slow-reading');
    const a1 = stA1.latest.activeMs;
    const read1At = Date.now();
    const idleDelta = a1 - a0;
    const wallElapsed = read1At - a0At;
    recordCheck(entry, '静置超过 45s 触发自动暂停并落库：activeMs 增量 ≈ 空闲截止点（≥39.5s 且 ≤46.5s）', stA1.latest.id === stA0.latest.id && idleDelta >= 39500 && idleDelta <= 46500, `基线 ${a0}ms → 自动暂停后 ${a1}ms（Δ${(idleDelta / 1000).toFixed(1)}s）`);
    recordCheck(entry, '自动暂停结算到空闲截止点：等待的 49s 中至少 4s 超出部分未被计入', wallElapsed - idleDelta >= 3900 && wallElapsed - idleDelta <= 9000, `墙钟等待 ${(wallElapsed / 1000).toFixed(1)}s，activeMs 增量 ${(idleDelta / 1000).toFixed(1)}s，差值 ${((wallElapsed - idleDelta) / 1000).toFixed(1)}s（≈ 4s 额外等待 + 基线落库延迟）`);
    // 3) 自动暂停期间再等 2.5s：DB activeMs 冻结（无增长）
    await sleep(2500);
    const stA2 = await getBookState(page, 'sample-slow-reading');
    const a2 = stA2.latest.activeMs;
    recordCheck(entry, '自动暂停期间 activeMs 冻结（再等 2.5s，DB 中 activeMs 不再增长）', a2 === a1, `${a1}ms → ${a2}ms`);
    // 4) 派发音量键 next：翻页并恢复计时（会话继续节流落库，activeMs 在冻结值基础上增长）
    const scAuto0 = await getScroll(page);
    await dispatchVolumeKey(page, 'next');
    await sleep(950);
    const scAuto1 = await getScroll(page);
    const stA3 = await waitBookState(page, 'sample-slow-reading', (st) => (st.latest && st.latest.id === stA0.latest.id && st.latest.activeMs >= a1 + 1500 ? st : false), { timeout: 12000, interval: 300, label: 'volume-resume-timing' });
    const a3 = stA3.latest.activeMs;
    recordCheck(entry, '自动暂停时派发音量键 next：翻页（约 0.85 视口高）并恢复计时（DB activeMs 在冻结值基础上增长 ≥1.5s）', scAuto1.chapterIndex === scAuto0.chapterIndex && scAuto1.scrollTop > scAuto0.scrollTop + 200 && a3 >= a1 + 1500, `scrollTop ${Math.round(scAuto0.scrollTop)} → ${Math.round(scAuto1.scrollTop)}；activeMs ${a1}ms（冻结）→ ${a3}ms（+${((a3 - a1) / 1000).toFixed(1)}s）`);
    data.volumeAutoResume = { snapshotActiveMs: a0, autoPausedActiveMs: a1, frozenActiveMs: a2, resumedActiveMs: a3, idleDeltaMs: idleDelta, wallElapsedMs: wallElapsed, scrollBefore: Math.round(scAuto0.scrollTop), scrollAfter: Math.round(scAuto1.scrollTop) };

    // 非法 detail 安全忽略
    const scBad0 = await getScroll(page);
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'sideways' } }));
      window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: null }));
      window.dispatchEvent(new CustomEvent('readest:volume-key'));
    });
    await sleep(500);
    const scBad1 = await getScroll(page);
    recordCheck(entry, '非法/缺失 direction 的事件被安全忽略（不滚动、不报错）', scBad1.scrollTop === scBad0.scrollTop && scBad1.chapterIndex === scBad0.chapterIndex && issues.unexpected.filter((x) => x.phase === 'E22b').length === 0, `scrollTop ${Math.round(scBad0.scrollTop)} → ${Math.round(scBad1.scrollTop)}；unexpected=${issues.unexpected.filter((x) => x.phase === 'E22b').length}`);
  });

}

async function checkBrowserIssues() {
  await runStep('E23', '全流程 console error / pageerror / 失败请求（排除故意触发的错误 AI 请求）最终应为 0', async (entry) => {
    const unexpected = issues.unexpected;
    const byKind = {};
    for (const u of unexpected) byKind[u.kind] = (byKind[u.kind] || 0) + 1;
    recordCheck(entry, '无未预期的 console error / pageerror / requestfailed / HTTP>=400', unexpected.length === 0, unexpected.length ? JSON.stringify(unexpected.slice(0, 6)) : `unexpected=0；故意触发并放行=${issues.intentional.length}（${issues.intentional.map((i) => `${i.phase}:${i.kind}`).join(', ')}）`);
    recordCheck(entry, '全程无 Recharts 宽高/尺寸警告', issues.rechartsWarnings.length === 0, issues.rechartsWarnings.length ? JSON.stringify(issues.rechartsWarnings.slice(0, 3)) : '0');
    data.console = { unexpectedCount: unexpected.length, intentionalCount: issues.intentional.length, intentional: issues.intentional.map((i) => ({ phase: i.phase, kind: i.kind, status: i.status, url: i.url })), otherWarnings: issues.otherWarnings.slice(0, 10), rechartsWarnings: issues.rechartsWarnings };
  });
}

// ---------------------------------------------------------------------------
// 移动端冒烟（390×844 touch，isMobile+hasTouch，同一 profile 保留真实数据）
// ---------------------------------------------------------------------------
async function cdpSwipe(cdp, { fromY, toY, x = 195, steps = 10 }) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: fromY, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  for (let i = 1; i <= steps; i += 1) {
    const y = fromY + ((toY - fromY) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await sleep(18);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function runMobile(ctx, page, env) {
  const base = env.previewUrl;
  const cdp = await ctx.newCDPSession(page);

  await runStep('E21', '移动端 390×844（isMobile+hasTouch）：书库 / 阅读器（译文、无底部计时控件、AI 面板）/ 报告 / 设置无横向溢出、顶部不裁切；截取 3 张移动截图', async (entry) => {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await waitLibraryReady(page);
    await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 15000 });
    await sleep(700);
    await dismissToasts(page);
    const m1 = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tab = document.querySelector('.mobile-tabbar')?.getBoundingClientRect();
      const side = document.querySelector('.sidebar');
      const sideDisplay = side ? getComputedStyle(side).display : 'none';
      const cards = Array.from(document.querySelectorAll('article.book-card')).map((c) => { const r = c.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
      const hero = document.querySelector('.hero')?.getBoundingClientRect();
      const topbar = document.querySelector('.mobile-topbar')?.getBoundingClientRect();
      return {
        vw, vh, sw: document.documentElement.scrollWidth, bodySw: document.body.scrollWidth, innerW: window.innerWidth,
        tabVisible: !!tab && tab.width > 0 && tab.bottom <= vh + 1, tabDisplay: tab ? getComputedStyle(document.querySelector('.mobile-tabbar')).display : 'none',
        sideDisplay, cards,
        cardsInViewport: cards.every((c) => c.l >= -1 && c.r <= vw + 1),
        heroInViewport: hero ? hero.left >= -1 && hero.right <= vw + 1 : false,
        topbar: topbar ? { top: Math.round(topbar.top), h: Math.round(topbar.height) } : null,
        progressText: Array.from(document.querySelectorAll('.book-card-progress')).map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
      };
    });
    recordCheck(entry, '移动端书库：无横向溢出（scrollWidth ≤ innerWidth+1）', m1.sw <= m1.innerW + 1 && m1.bodySw <= m1.innerW + 2, `scrollWidth=${m1.sw} bodyScrollWidth=${m1.bodySw} innerWidth=${m1.innerW}`);
    recordCheck(entry, '移动端书库：底部 Tab 栏显示、侧边栏隐藏、书卡与 Hero 未越界', m1.tabDisplay !== 'none' && m1.tabVisible && m1.sideDisplay === 'none' && m1.cards.length === 3 && m1.cardsInViewport && m1.heroInViewport, JSON.stringify({ tabDisplay: m1.tabDisplay, tabVisible: m1.tabVisible, sideDisplay: m1.sideDisplay, cards: m1.cards, heroInViewport: m1.heroInViewport }));
    recordCheck(entry, '移动端书库显示真实阅读进度（至少 1 本在读）', m1.progressText.some((t) => t.includes('已读')), m1.progressText.join(' | '));
    await shot(page, 'mobile-library.png');

    // 打开 The Lantern Library：译文 + 无底部计时控件
    await page.locator('article.book-card .book-card-title a').filter({ hasText: 'The Lantern Library' }).first().tap();
    await waitReaderReady(page);
    const readerOpenAt = Date.now();
    // 第 2 章整章译文已缓存在 C17：等缓存加载完成并渲染（放宽到 15s，兼容 CEFR ruby 增高的行高）
    await page.waitForFunction(() => document.querySelectorAll('[data-translation-block]').length > 0, null, { timeout: 15000 });
    await sleep(600);
    const readTop = await page.evaluate(() => {
      const tb = document.querySelector('[data-reader-toolbar]').getBoundingClientRect();
      const btns = Array.from(document.querySelectorAll('[data-reader-toolbar] .reader-tool-btn')).map((b) => { const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; });
      const titles = document.querySelector('.reader-toolbar-titles')?.getBoundingClientRect();
      return {
        vw: window.innerWidth, vh: window.innerHeight,
        sw: document.documentElement.scrollWidth,
        scrollSw: (() => { const s = document.querySelector('[data-reader-scroll]'); return s.scrollWidth - s.clientWidth; })(),
        tbTop: Math.round(tb.top), tbm: Math.round(tb.bottom), titleWidth: titles ? Math.round(titles.width) : 0,
        titlesVisible: titles ? titles.width > 30 && titles.left >= 0 : false,
        btnOut: btns.filter((b) => b.l < -1 || b.r > window.innerWidth + 1 || b.w < 28 || b.h < 28),
        translations: document.querySelectorAll('[data-translation-block]').length,
        firstTransText: (document.querySelector('[data-translation-block] .reader-translation-text')?.textContent || '').slice(0, 24),
        rubies: document.querySelectorAll('ruby.word-lens').length,
        rubiesInProse: Array.from(document.querySelectorAll('ruby.word-lens')).every((r) => !!r.closest('.reader-prose')),
        lang: document.querySelector('.reader-prose')?.getAttribute('lang'),
        textAlign: getComputedStyle(document.querySelector('.reader-prose')).textAlign,
        hyphens: getComputedStyle(document.querySelector('.reader-prose')).hyphens || '',
      };
    });
    const chromeM = await page.evaluate(inspectReaderChrome);
    recordCheck(entry, '移动端阅读器：无横向溢出（文档与正文滚动容器）', readTop.sw <= readTop.vw + 1 && readTop.scrollSw <= 1, `docScrollWidth=${readTop.sw}/${readTop.vw} contentOverflowX=${readTop.scrollSw}`);
    recordCheck(entry, '移动端阅读器：顶栏完整不裁切、按钮均在视口内且可点尺寸', readTop.tbTop >= 0 && readTop.titlesVisible && readTop.btnOut.length === 0, JSON.stringify({ tbTop: readTop.tbTop, titleWidth: readTop.titleWidth, btnOut: readTop.btnOut }));
    recordCheck(entry, '移动端阅读器：无底部计时/暂停 HUD 或固定悬浮控件，底部可视区域无遮挡', chromeOk(chromeM), chromeBrief(chromeM));
    recordCheck(entry, '移动端阅读器：缓存译文已渲染（简体中文）', readTop.translations >= 1 && readTop.firstTransText.length > 4, `blocks=${readTop.translations} first="${readTop.firstTransText}"`);
    recordCheck(entry, '移动端英文书：单词透镜 ruby 标注可见（>0，均在正文内）且两端对齐 + 自动断词（lang=en / justify / hyphens=auto）', readTop.rubies > 0 && readTop.rubiesInProse && readTop.lang === 'en' && readTop.textAlign === 'justify' && readTop.hyphens === 'auto', JSON.stringify({ rubies: readTop.rubies, lang: readTop.lang, textAlign: readTop.textAlign, hyphens: readTop.hyphens }));

    // 移动端单词透镜浮层：点按可见 ruby → 词典浮层位于 390×844 视口内；点关闭按钮关闭
    const findVisibleRubyWord = () =>
      page.evaluate(() => {
        const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 56;
        const r = Array.from(document.querySelectorAll('ruby.word-lens')).find((x) => {
          const b = x.getBoundingClientRect();
          return b.top > tb + 16 && b.bottom < window.innerHeight - 80 && b.left > 16 && b.right < window.innerWidth - 16;
        });
        return r ? r.getAttribute('data-word') : null;
      });
    let mobileRuby = await findVisibleRubyWord();
    if (!mobileRuby) {
      // 章首视口内没有 ruby 时：瞬时滚动到第一个 ruby 附近再找
      await page.evaluate(() => {
        const r = document.querySelector('ruby.word-lens');
        const sc = document.querySelector('[data-reader-scroll]');
        if (r && sc) sc.scrollTo({ top: Math.max(0, sc.scrollTop + r.getBoundingClientRect().top - 330), behavior: 'auto' });
      });
      await sleep(650);
      mobileRuby = await findVisibleRubyWord();
    }
    let mobilePop = null;
    let mobilePopClosed = false;
    if (mobileRuby) {
      await page.locator(`ruby.word-lens[data-word="${mobileRuby}"]`).first().tap();
      await page.waitForSelector('[data-word-lens-popover]', { timeout: 4000 });
      await sleep(300);
      mobilePop = await page.evaluate(() => {
        const p = document.querySelector('[data-word-lens-popover]');
        if (!p) return null;
        const r = p.getBoundingClientRect();
        return {
          role: p.getAttribute('role'),
          ariaLabel: p.getAttribute('aria-label'),
          dataWord: p.getAttribute('data-word'),
          word: (p.querySelector('.word-lens-word')?.textContent || '').trim(),
          phonetic: (p.querySelector('.word-lens-phonetic')?.textContent || '').trim(),
          levelBadge: (p.querySelector('.word-lens-level')?.textContent || '').trim(),
          senses: Array.from(p.querySelectorAll('.word-lens-senses li')).map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim()),
          exampleEn: (p.querySelector('.word-lens-example-en')?.textContent || '').trim(),
          rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) },
          vw: window.innerWidth,
          vh: window.innerHeight,
          visibility: getComputedStyle(p).visibility,
        };
      });
      await page.locator('[data-word-lens-popover] [aria-label="关闭单词释义"]').tap();
      await page.waitForSelector('[data-word-lens-popover]', { state: 'detached', timeout: 3000 });
      mobilePopClosed = (await page.locator('[data-word-lens-popover]').count()) === 0;
    }
    recordCheck(entry, '移动端单词透镜：点按 ruby 弹出词典浮层，完整位于 390×844 视口内且含词/音标/级别徽章/中文释义/例句；点关闭按钮关闭', !!mobileRuby && !!mobilePop && mobilePop.role === 'dialog' && mobilePop.ariaLabel === '单词透镜' && mobilePop.word.length > 1 && mobilePop.phonetic.length > 0 && mobilePop.levelBadge.length > 0 && mobilePop.senses.length >= 1 && mobilePop.exampleEn.length > 8 && mobilePop.rect.l >= 0 && mobilePop.rect.t >= 0 && mobilePop.rect.r <= mobilePop.vw && mobilePop.rect.b <= mobilePop.vh && mobilePopClosed, JSON.stringify({ mobileRuby, pop: mobilePop ? { word: mobilePop.word, badge: mobilePop.levelBadge, rect: mobilePop.rect, vw: mobilePop.vw, vh: mobilePop.vh } : null, mobilePopClosed }));
    data.mobilePopover = { ruby: mobileRuby, pop: mobilePop, closed: mobilePopClosed };

    // 真实触摸滑动阅读几屏（新会话从恢复锚点开始，滑动越过历史前沿才会产生新读完词数；计时/字数/速度以 IndexedDB sessions 验证）
    const sc0 = await getScroll(page);
    let swipeCount = 0;
    let mobileSession = null;
    const findMobileSession = (st) => st.sessions.find((s) => s.startedAt >= readerOpenAt - 1500 && s.wordsRead > 0 && s.activeMs >= 2500) || null;
    // 第 2 章已有历史已读前沿（C17 读过约 35%）：持续触摸滑动（每屏约 500px，最多 22 次）直到越过旧前沿进入未读段落并触底，
    // 并轮询 IndexedDB：新会话 wordsRead > 0 且 activeMs ≥ 2.5s（会话每 ~4s 节流落库；到章末触底时整章计为读完）
    for (let s = 0; s < 22; s += 1) {
      await cdpSwipe(cdp, { fromY: 700, toY: 200, steps: 12 });
      swipeCount += 1;
      await sleep(1000);
      const st = await getBookState(page, 'sample-lantern-library');
      mobileSession = findMobileSession(st);
      if (mobileSession) break;
      const scNow = await getScroll(page);
      if (scNow.scrollTop >= scNow.maxScroll - 24) {
        // 已到章末（触底整章读完），跳出滑动循环等待节流会话落库
        break;
      }
    }
    if (!mobileSession) {
      // 会话每 ~4s 节流落库：放宽轮询到 20s，仍要求 activeMs ≥ 2.5s 且 wordsRead > 0（不放宽为仅 activeMs）
      const st = await waitBookState(page, 'sample-lantern-library', (x) => (findMobileSession(x) ? x : false), { timeout: 20000, interval: 400, label: 'mobile-session-save' });
      mobileSession = findMobileSession(st);
    }
    const sc1 = await getScroll(page);
    const mobileWpm = sessionWpm(mobileSession);
    recordCheck(
      entry,
      '移动端触摸滑动可滚动正文并触发真实计时/读完词数落库（IndexedDB：activeMs ≥ 2.5s、wordsRead > 0、速度 > 0 词/分钟）',
      sc1.scrollTop > sc0.scrollTop + 150 && !!mobileSession && mobileSession.activeMs >= 2500 && mobileSession.wordsRead > 0 && mobileWpm > 0,
      `滑动 ${swipeCount} 次；scrollTop ${Math.round(sc0.scrollTop)} → ${Math.round(sc1.scrollTop)}；新会话 activeMs=${mobileSession?.activeMs}ms wordsRead=${mobileSession?.wordsRead} wpm=${mobileWpm.toFixed(0)} 词/分钟`,
    );

    // 用真实触摸滑动调整位置，让「完整的内联译文卡片 + 可见的单词透镜 ruby」同屏落在顶栏下方与视口底部之间（底部已无 HUD，随后截图）
    // 1) 优先定位到「同段含 ruby 标注且译文卡片较矮」的段落：把其译文卡片贴到视口底部上方，使上方原文区域的 ruby 与整张译文卡片同时完整可见
    const placedShot = await page.evaluate(() => {
      const sc = document.querySelector('[data-reader-scroll]');
      const tb = document.querySelector('[data-reader-toolbar]')?.getBoundingClientRect().bottom || 56;
      const vh = window.innerHeight;
      const options = [];
      document.querySelectorAll('.reader-block[data-block-wrapper-id]').forEach((w) => {
        const tr = w.querySelector('[data-translation-block]');
        if (!tr) return;
        const rubies = Array.from(w.querySelectorAll('ruby.word-lens'));
        if (!rubies.length) return;
        const rtr = tr.getBoundingClientRect();
        const h = rtr.height;
        if (h > vh - tb - 80) return;
        const transTopFinal = vh - 14 - h >= tb + 36 ? vh - 14 - h : tb + 36;
        const visRubies = rubies.filter((rb) => {
          const rr = rb.getBoundingClientRect();
          const nt = transTopFinal + (rr.top - rtr.top);
          return nt > tb + 8 && nt < transTopFinal - 10;
        }).length;
        if (visRubies > 0) options.push({ blockId: Number(w.getAttribute('data-block-wrapper-id')), h: Math.round(h), visRubies, deltaY: Math.round(rtr.top - transTopFinal) });
      });
      if (!options.length) return null;
      options.sort((a, b) => b.visRubies - a.visRubies || a.h - b.h);
      const pick = options[0];
      sc.scrollTo({ top: Math.max(0, sc.scrollTop + pick.deltaY), behavior: 'auto' });
      return pick;
    });
    if (placedShot) await sleep(800);
    // 2) 若视口内仍没有完整译文卡片，用真实触摸滑动微调
    const readShotState = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-reader-scroll]');
        const toolbar = document.querySelector('[data-reader-toolbar]').getBoundingClientRect();
        const vh = window.innerHeight;
        const blocks = Array.from(document.querySelectorAll('[data-translation-block]')).map((b) => {
          const r = b.getBoundingClientRect();
          const head = (b.querySelector('.reader-translation-eyebrow')?.textContent || '').replace(/\s+/g, ' ').trim();
          const text = (b.querySelector('.reader-translation-text')?.textContent || '').trim();
          return { blockId: Number(b.getAttribute('data-block-id')), t: Math.round(r.top), b: Math.round(r.bottom), head, textLen: text.length };
        });
        const visible = blocks.filter((x) => x.t > toolbar.bottom + 4 && x.b <= vh - 12 && x.b - x.t > 20);
        const first = blocks.find((x) => x.b > toolbar.bottom + 40) || null;
        const chapter = (document.querySelector('.reader-chapter-title')?.textContent || '').trim();
        const rubiesVisible = Array.from(document.querySelectorAll('ruby.word-lens')).filter((rb) => {
          const b = rb.getBoundingClientRect();
          return b.top > toolbar.bottom + 4 && b.bottom < vh - 8;
        }).length;
        return { scrollTop: Math.round(el.scrollTop), chapter, visible, first, toolbarBottom: Math.round(toolbar.bottom), vh, rubiesVisible };
      });
    let shotState = await readShotState();
    for (let j = 0; j < 14 && shotState.visible.length === 0; j += 1) {
      if (shotState.first && shotState.first.b > shotState.vh - 12) {
        // 第一段译文在屏幕下方 → 上滑适量（内容上移）
        const delta = Math.min(230, Math.max(80, shotState.first.b - (shotState.vh - 36)));
        await cdpSwipe(cdp, { fromY: 560, toY: 560 - delta });
      } else {
        // 译文在顶栏上方 → 下滑回到更靠前的位置（内容下移）
        await cdpSwipe(cdp, { fromY: 320, toY: 320 + 130 });
      }
      await sleep(800);
      shotState = await readShotState();
    }
    await sleep(600);
    shotState = await readShotState();
    const chromeShotM = await page.evaluate(inspectReaderChrome);
    const fullTrOnScreen = shotState.visible.some((v) => v.head.includes('AI 译文 · 简体中文') && v.textLen > 4);
    recordCheck(
      entry,
      'mobile-reader.png 取景：完整内联译文卡片 + 可见的单词透镜 ruby 同屏位于顶栏下方与视口底部之间（底部无 HUD/遮挡控件），且已有真实计时/字数落库',
      fullTrOnScreen && shotState.rubiesVisible >= 1 && chromeOk(chromeShotM) && !!mobileSession && mobileSession.activeMs >= 2500 && mobileWpm > 0,
      JSON.stringify({ chapter: shotState.chapter, visible: shotState.visible, rubiesVisible: shotState.rubiesVisible, placed: placedShot, vh: shotState.vh, chrome: chromeBrief(chromeShotM), session: { activeMs: mobileSession?.activeMs, wordsRead: mobileSession?.wordsRead, wpm: Number(mobileWpm.toFixed(1)) } }).slice(0, 420),
    );
    data.mobileReaderShot = { chapter: shotState.chapter, visible: shotState.visible, rubiesVisible: shotState.rubiesVisible, placed: placedShot, chrome: chromeBrief(chromeShotM), session: { id: mobileSession?.id, activeMs: mobileSession?.activeMs, wordsRead: mobileSession?.wordsRead, wpm: Number(mobileWpm.toFixed(1)) } };
    await dismissToasts(page);
    await shot(page, 'mobile-reader.png');

    // AI 面板打开时布局不溢出
    await page.locator('[data-toolbar-action="ai"]').tap();
    await page.waitForSelector('[data-ai-popover]');
    await sleep(500);
    const aiM = await page.evaluate(() => {
      const p = document.querySelector('[data-ai-popover]')?.getBoundingClientRect();
      return { l: Math.round(p.left), r: Math.round(p.right), t: Math.round(p.top), b: Math.round(p.bottom), vw: window.innerWidth, vh: window.innerHeight, sw: document.documentElement.scrollWidth };
    });
    recordCheck(entry, '移动端 AI 面板：底部弹层位于视口内且无横向溢出', aiM.l >= -1 && aiM.r <= aiM.vw + 1 && aiM.b <= aiM.vh + 1 && aiM.sw <= aiM.vw + 1, JSON.stringify(aiM));
    await page.locator('[data-ai-popover] [aria-label="关闭 AI 翻译面板"]').tap();
    await page.waitForSelector('[data-ai-popover]', { state: 'detached' });

    // 离开阅读器回书库（经工具栏返回），再进阅读报告
    await page.locator('[data-toolbar-action="back"]').tap();
    await waitLibraryReady(page);
    await dismissToasts(page);
    await page.locator('.mobile-tabbar a', { hasText: '阅读报告' }).tap();
    await page.waitForSelector('.stats-page .goal-card', { timeout: 15000 });
    await sleep(1100);
    const sM = await page.evaluate(() => {
      const vw = window.innerWidth;
      const text = document.body.innerText;
      const ring = document.querySelector('.goal-ring')?.getAttribute('aria-label') || '';
      const metric = (label) => {
        const card = Array.from(document.querySelectorAll('.metric-grid .metric-card')).find((c) => (c.querySelector('.metric-label')?.textContent || '').trim() === label);
        return { value: (card?.querySelector('.metric-value')?.textContent || '').replace(/\s+/g, ' ').trim(), sub: (card?.querySelector('.metric-sub')?.textContent || '').replace(/\s+/g, ' ').trim() };
      };
      const speed = metric('平均阅读速度').value;
      const words = metric('累计读完字词').value;
      const durationSub = metric('累计阅读时长').sub;
      const wide = Array.from(document.querySelectorAll('.stats-page *')).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1.5 && getComputedStyle(el).position !== 'fixed'; }).slice(0, 5).map((el) => `${el.tagName}.${String(el.className).slice(0, 30)}:${Math.round(el.getBoundingClientRect().right)}`);
      return { vw, sw: document.documentElement.scrollWidth, bodySw: document.body.scrollWidth, badText: /NaN|Infinity|undefined/.test(text), ring, speed, words, tabDisplay: getComputedStyle(document.querySelector('.mobile-tabbar')).display, wide, sessionsSub: durationSub, charts: document.querySelectorAll('.chart-card svg.recharts-surface').length };
    });
    recordCheck(entry, '移动端阅读报告：无横向溢出、无 NaN/Infinity/undefined、Tab 栏可见', sM.sw <= sM.vw + 1 && sM.bodySw <= sM.vw + 2 && !sM.badText && sM.tabDisplay !== 'none', `scrollWidth=${sM.sw}/${sM.vw} badText=${sM.badText} wideEls=${JSON.stringify(sM.wide)}`);
    recordCheck(entry, '移动端阅读报告显示重置后再次阅读的真实数据（目标环/速度/字词非空，图表已绘制）', !sM.ring.includes('完成度 0%') && /\d[\d,]*\s*字\/分/.test(sM.speed) && !/^0(\D|$)/.test(sM.words) && sM.charts >= 3 && !sM.sessionsSub.includes('还没有阅读记录'), JSON.stringify({ ring: sM.ring, speed: sM.speed, words: sM.words, charts: sM.charts, durationSub: sM.sessionsSub }));
    data.mobile = { library: { sw: m1.sw, innerW: m1.innerW }, reader: { sw: readTop.sw, innerW: readTop.vw, translations: readTop.translations, rubies: readTop.rubies, lang: readTop.lang, textAlign: readTop.textAlign, hyphens: readTop.hyphens, chrome: chromeBrief(chromeM), session: { activeMs: mobileSession?.activeMs, wordsRead: mobileSession?.wordsRead, wpm: Number(mobileWpm.toFixed(1)) }, shotSession: data.mobileReaderShot.session }, stats: { sw: sM.sw, innerW: sM.vw, ring: sM.ring, speed: sM.speed, words: sM.words, charts: sM.charts, durationSub: sM.sessionsSub } };
    await dismissToasts(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(300);
    await shot(page, 'mobile-stats.png');

    // 移动端设置页冒烟（不要求截图）
    await page.locator('.mobile-tabbar a', { hasText: '设置' }).tap();
    await page.waitForSelector('[data-ai-panel]', { timeout: 15000 });
    await sleep(900);
    const setM = await page.evaluate(() => {
      const kbdItems = Array.from(document.querySelectorAll('.kbd-list li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim());
      return {
        vw: window.innerWidth, sw: document.documentElement.scrollWidth,
        badge: (document.querySelector('.set-ai [data-ai-status-badge]')?.textContent || '').trim(),
        goal: document.querySelector('#set-goal')?.value, idle: document.querySelector('#set-idle')?.value,
        kbd: kbdItems.some((k) => k.includes('音量下') && k.includes('音量上') && k.includes('Android')),
        kbdCount: kbdItems.length,
        kbdHasPause: kbdItems.some((k) => k.includes('暂停') || k.includes('继续阅读计时')),
        version: (document.querySelector('.set-about-foot')?.textContent || '').replace(/\s+/g, ' ').trim().match(/v\d+\.\d+\.\d+/)?.[0] || '',
        aiPanelWidth: Math.round(document.querySelector('[data-ai-panel]')?.getBoundingClientRect().width || 0),
      };
    });
    recordCheck(entry, `移动端设置页：无横向溢出、AI 已配置、目标 15 分 / 空闲 45 秒、快捷键小抄含音量键且无 P/暂停行、版本 ${APP_VERSION}`, setM.sw <= setM.vw + 1 && setM.badge === '已配置' && setM.goal === '15' && setM.idle === '45' && setM.kbd && setM.kbdCount === 6 && !setM.kbdHasPause && setM.version === APP_VERSION && setM.aiPanelWidth > 250 && setM.aiPanelWidth <= setM.vw, JSON.stringify(setM));
    data.mobile.settings = setM;
    await shot(page, 'mobile-settings.png', { toDocs: false });
  });
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  const startedAt = Date.now();
  await fsp.mkdir(TEMP_DIR, { recursive: true });
  await fsp.rm(PROFILE_DIR, { recursive: true, force: true }).catch(() => {});
  if (!KEEP_TEMP) {
    for (const f of await fsp.readdir(TEMP_DIR).catch(() => [])) {
      if (/^(fail-|export-|results|run\.log)/.test(f)) await fsp.rm(path.join(TEMP_DIR, f), { recursive: true, force: true }).catch(() => {});
    }
  }
  logStream = fs.createWriteStream(path.join(TEMP_DIR, 'run.log'), { flags: 'w' });
  log(`Read I.N.G E2E · ${nowIso()} · node ${process.version} · ${process.platform}`);

  // 构建产物检查
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    log('dist/index.html 不存在：请先运行 npm.cmd run build');
    process.exitCode = 2;
    logStream.end();
    return;
  }
  if (!fs.existsSync(EDGE)) throw new Error(`未找到系统 Edge：${EDGE}`);
  const edgeVersion = (await fsp.stat(EDGE)).mtime.toISOString();
  const distMtime = (await fsp.stat(path.join(ROOT, 'dist', 'index.html'))).mtime.toISOString();

  await fsp.mkdir(SHOTS_DIR, { recursive: true });
  const fixtures = await makeFixtures();
  let servers = { previewUrl: '', mockBaseUrl: '', spawned: [] };
  let ctxDesktop = null;
  let ctxMobile = null;
  let fatal = null;

  try {
    servers = await startServers();
    log(`preview: ${servers.previewUrl} · mock: ${servers.mockBaseUrl}`);
    const env = { previewUrl: servers.previewUrl, mockBaseUrl: servers.mockBaseUrl, fixtures };
    const launchOpts = {
      executablePath: EDGE,
      headless: true,
      serviceWorkers: 'block',
      acceptDownloads: true,
      locale: 'zh-CN',
      args: ['--no-first-run', '--no-default-browser-check', '--disable-features=Translate,msEdgeTranslate'],
    };

    // 桌面
    ctxDesktop = await chromium.launchPersistentContext(PROFILE_DIR, {
      ...launchOpts,
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
    });
    const page = ctxDesktop.pages()[0] || (await ctxDesktop.newPage());
    globalThis.__page = page;
    attachCollectors(page);
    await runDesktop(ctxDesktop, page, env);
    await sleep(1200); // 等待 IndexedDB 事务落盘
    await ctxDesktop.close();
    ctxDesktop = null;
    if (SKIP_MOBILE || STOP_AFTER === 'E23') {
      await checkBrowserIssues();
      throw new StopSignal('desktop-only run');
    }

    // 移动（同一 profile，保留真实数据）
    ctxMobile = await chromium.launchPersistentContext(PROFILE_DIR, {
      ...launchOpts,
      viewport: { width: 390, height: 844 },
      screen: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
    });
    const mpage = ctxMobile.pages()[0] || (await ctxMobile.newPage());
    globalThis.__page = mpage;
    attachCollectors(mpage);
    await runMobile(ctxMobile, mpage, env);
    await sleep(600);
    await ctxMobile.close();
    ctxMobile = null;
    await checkBrowserIssues();
  } catch (err) {
    if (err instanceof StopSignal) {
      log(`(early stop: ${err.message})`);
    } else {
      fatal = err && err.stack ? err.stack : String(err);
      log(`FATAL: ${fatal}`);
    }
  } finally {
    try {
      if (ctxMobile) await ctxMobile.close();
    } catch {}
    try {
      if (ctxDesktop) await ctxDesktop.close();
    } catch {}
    await stopProcs();
  }

  const summary = {
    total: results.length,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
    failedIds: results.filter((r) => r.status === 'FAIL').map((r) => r.id),
    checks: results.reduce((a, r) => a + r.checks.length, 0),
    checksFailed: results.reduce((a, r) => a + r.checks.filter((c) => !c.ok).length, 0),
  };
  const report = {
    ranAt: nowIso(),
    durationMs: Date.now() - startedAt,
    env: {
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      edge: EDGE,
      edgeMtime: edgeVersion,
      headless: true,
      previewUrl: servers.previewUrl,
      mockBaseUrl: servers.mockBaseUrl,
      spawnedByScript: servers.spawned,
      distIndexMtime: distMtime,
      readSeconds: READ_SECONDS,
    },
    summary,
    checksFailed: results.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => ({ step: r.id, ...c }))),
    results,
    data,
    issues: { unexpected: issues.unexpected, intentional: issues.intentional, rechartsWarnings: issues.rechartsWarnings, otherWarnings: issues.otherWarnings, aiRequestsTotal: aiRequests.length },
    fatal,
  };
  await fsp.writeFile(path.join(TEMP_DIR, 'results.json'), JSON.stringify(report, null, 2), 'utf8');

  log('\n================ E2E SUMMARY ================');
  for (const r of results) log(`${r.status === 'PASS' ? 'PASS' : 'FAIL'}  ${r.id.padEnd(6)} ${r.title}  [${r.checks.filter((c) => c.ok).length}/${r.checks.length}${r.error ? ', ERROR' : ''}]`);
  log(`steps: ${summary.passed}/${summary.total} passed, ${summary.failed} failed; checks: ${summary.checks - summary.checksFailed}/${summary.checks} passed`);
  log(`unexpected console/page/network issues: ${issues.unexpected.length}; intentional (allowed): ${issues.intentional.length}; recharts warnings: ${issues.rechartsWarnings.length}; AI requests: ${aiRequests.length}`);
  log(`results: ${path.join(TEMP_DIR, 'results.json')}`);
  if (fatal) log(`FATAL: ${fatal}`);
  logStream.end();
  process.exitCode = summary.failed > 0 || fatal ? 1 : 0;
}

main().catch(async (err) => {
  console.error('E2E fatal:', err);
  await stopProcs().catch(() => {});
  process.exitCode = 1;
});
