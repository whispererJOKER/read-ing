#!/usr/bin/env node
/**
 * Read I.N.G v1.0.2 · AI 配置回退修复定向回归（Command Code 预设 / dirty 保护 / Session-Id / 错误映射）
 *
 * 运行：node scripts/qa-v101-ai-config.mjs        （前置：npm.cmd run build）
 * 行为：
 *   - 自动启动生产预览（默认 4173，占用则 4183）与本地 mock AI（8788，占用则 8798），结束时关闭；
 *   - 全新 profile + Edge headless + serviceWorkers:'block'；
 *   - 用 page.route('https://api.commandcode.ai/**') 拦截所有 Command Code 请求，绝不访问真实外网；
 *   - 结果写入 %TEMP%\opencode\qa-v101\results.json，证据截图存同目录，退出码 = 失败步骤数 ? 1 : 0
 */

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const TEMP_BASE = 'C:\\Users\\guan0\\AppData\\Local\\Temp\\opencode';
const OUT_DIR = path.join(fs.existsSync(TEMP_BASE) ? TEMP_BASE : os.tmpdir(), 'qa-v101');
const PROFILE_DIR = path.join(OUT_DIR, 'profile');
const CC_BASE = 'https://api.commandcode.ai/provider/v1';
const CC_EXPECTED_MODELS = [
  'deepseek/deepseek-v4-flash',
  'deepseek/deepseek-v4.1-flash',
  'deepseek/deepseek-v4.1-flash-fast',
  'moonshotai/Kimi-K3',
  'z-ai/glm-5.3-flash',
  'gpt-5.6-sol',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const data = { cc: {}, mock: {}, storage: {} };
let current = null;

function log(msg) {
  console.log(msg);
}

function check(name, ok, detail = '') {
  const item = { name, ok: !!ok, detail: String(detail) };
  current.checks.push(item);
  log(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  return !!ok;
}

async function runStep(id, title, fn) {
  const entry = { id, title, status: 'PASS', checks: [], startedAt: new Date().toISOString() };
  results.push(entry);
  current = entry;
  log(`\n[${id}] ${title}`);
  const t0 = Date.now();
  try {
    await fn(entry);
  } catch (err) {
    entry.error = err && err.message ? err.message : String(err);
    log(`   ERROR ${entry.error}`);
    try {
      const p = globalThis.__page;
      if (p && !p.isClosed()) await p.screenshot({ path: path.join(OUT_DIR, `fail-${id}.png`) }).catch(() => {});
    } catch {
      /* ignore */
    }
  }
  if (entry.status === 'PASS' && (entry.error || entry.checks.some((c) => !c.ok))) entry.status = 'FAIL';
  entry.durationMs = Date.now() - t0;
  log(`   => ${entry.status} (${(entry.durationMs / 1000).toFixed(1)}s)`);
  return entry;
}

// ---------------------------------------------------------------------------
// 服务进程
// ---------------------------------------------------------------------------
const procs = [];
function spawnNode(name, args, extraEnv = {}) {
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout.on('data', (d) => log(`[${name}] ${String(d).trimEnd()}`));
  child.stderr.on('data', (d) => log(`[${name}:err] ${String(d).trimEnd()}`));
  procs.push(child);
  return child;
}
async function stopProcs() {
  for (const c of procs) {
    try {
      if (!c.killed) c.kill();
    } catch {
      /* ignore */
    }
  }
  await sleep(400);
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
  for (const p of candidates) if (await freePort(p)) return p;
  throw new Error(`no free port among ${candidates.join(',')}`);
}
async function waitHttp(url, validate, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const res = await fetch(url);
      if (res.ok && (!validate || (await validate(res)))) return true;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error(`server not ready: ${url}`);
}

// ---------------------------------------------------------------------------
// 浏览器辅助
// ---------------------------------------------------------------------------
async function readDB(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('readest-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('open failed'));
    });
    const getAll = (name) =>
      new Promise((resolve, reject) => {
        if (!db.objectStoreNames.contains(name)) return resolve([]);
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const out = {};
    for (const n of ['books', 'progress', 'sessions', 'translations', 'annotations', 'settings']) out[n] = await getAll(n);
    db.close();
    return out;
  });
}
async function waitFor(fn, { timeout = 8000, interval = 120, label = 'condition' } = {}) {
  const t0 = Date.now();
  let lastErr = null;
  while (Date.now() - t0 < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await sleep(interval);
  }
  throw new Error(`waitFor timeout: ${label}${lastErr ? ` (${lastErr.message})` : ''}`);
}
async function dismissToasts(page) {
  for (let i = 0; i < 10; i += 1) {
    const n = await page.locator('.toast-close').count();
    if (!n) break;
    try {
      await page.locator('.toast-close').first().click({ timeout: 700 });
    } catch {
      /* ignore */
    }
    await sleep(220);
  }
  await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0, null, { timeout: 3500 }).catch(() => {});
}
async function getToasts(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.toast')).map((t) => ({
      role: t.getAttribute('role'),
      title: (t.querySelector('.toast-title')?.textContent || '').trim(),
      message: (t.querySelector('.toast-message')?.textContent || '').trim(),
      text: (t.textContent || '').replace(/\s+/g, ' ').trim(),
    })),
  );
}
const isPrintableAscii = (s) => typeof s === 'string' && s.length > 0 && s.length <= 256 && /^[\x20-\x7e]+$/.test(s);

function aiFormState(page, scope) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return null;
    const v = (s) => root.querySelector(s)?.value ?? null;
    return {
      provider: root.querySelector('.ai-panel-provider.is-active')?.getAttribute('data-provider') || null,
      baseUrl: v('[data-ai-baseurl]'),
      apiKey: v('[data-ai-apikey]'),
      model: v('[data-ai-model]'),
      prompt: v('[data-ai-prompt]'),
      target: v('[data-ai-target]'),
      stream: root.querySelector('[data-ai-switch="stream"]')?.getAttribute('aria-checked'),
      enabled: root.querySelector('[data-ai-switch="enabled"]')?.getAttribute('aria-checked'),
      badge: (root.querySelector('[data-ai-status-badge]')?.textContent || '').trim(),
    };
  }, scope);
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  const startedAt = Date.now();
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await fsp.rm(PROFILE_DIR, { recursive: true, force: true }).catch(() => {});
  for (const f of await fsp.readdir(OUT_DIR).catch(() => [])) {
    if (/^(fail-|evidence-|results\.json)/.test(f)) await fsp.rm(path.join(OUT_DIR, f), { recursive: true, force: true }).catch(() => {});
  }
  log(`Read I.N.G v1.0.2 AI config QA · ${new Date().toISOString()} · node ${process.version}`);

  let ctx = null;
  let fatal = null;
  const env = { previewUrl: '', mockBaseUrl: '' };
  const ccRequests = []; // 非 OPTIONS 的 Command Code 请求（含测试连接 403/400 等）
  const ccPreflights = [];
  const mockRequests = [];
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];
  let ccMode = 'ok'; // ok | upgrade_required | session_error

  try {
    if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) throw new Error('dist/index.html 不存在，请先运行 npm.cmd run build');

    // 启动 preview + mock
    const mockPort = await pickPort([8788, 8798, 8789]);
    env.mockBaseUrl = `http://127.0.0.1:${mockPort}/v1`;
    spawnNode('mock', ['scripts/mock-ai-server.mjs'], { MOCK_AI_PORT: String(mockPort), MOCK_AI_CHUNK_DELAY_MS: '10' });
    await waitHttp(`http://127.0.0.1:${mockPort}/health`, async (r) => {
      const j = await r.json().catch(() => null);
      return !!(j && j.ok && j.service === 'readest-mock-ai');
    });
    const previewPort = await pickPort([4173, 4183, 4174]);
    env.previewUrl = `http://127.0.0.1:${previewPort}`;
    spawnNode('preview', ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(previewPort), '--strictPort']);
    await waitHttp(`${env.previewUrl}/`, async (r) => (await r.text()).includes('id="root"'));
    log(`preview: ${env.previewUrl} · mock: ${env.mockBaseUrl}`);

    ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
      executablePath: EDGE,
      headless: true,
      serviceWorkers: 'block',
      locale: 'zh-CN',
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      args: ['--no-first-run', '--no-default-browser-check', '--disable-features=Translate,msEdgeTranslate'],
    });
    const page = ctx.pages()[0] || (await ctx.newPage());
    globalThis.__page = page;
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push({ text: m.text(), url: m.location()?.url || '' });
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) badResponses.push({ url: r.url(), status: r.status() });
    });

    // ---- 拦截 Command Code（绝不访问真实外网）----
    await page.route('https://api.commandcode.ai/**', async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();
      const headers = { ...req.headers() };
      const origin = headers['origin'] || '*';
      if (method === 'OPTIONS') {
        ccPreflights.push({ url, method, reqHeaders: headers });
        await route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': origin,
            vary: 'Origin',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': headers['access-control-request-headers'] || 'Content-Type, Authorization, CommandCode-Session-Id',
            'access-control-max-age': '600',
          },
          body: '',
        });
        return;
      }
      let body = null;
      try {
        body = JSON.parse(req.postData() || '{}');
      } catch {
        body = null;
      }
      ccRequests.push({ url, method, headers, body, mode: ccMode, at: Date.now() });
      const cors = {
        'access-control-allow-origin': origin,
        vary: 'Origin',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': headers['access-control-request-headers'] || 'Content-Type, Authorization, CommandCode-Session-Id',
      };
      if (ccMode === 'upgrade_required') {
        await route.fulfill({
          status: 403,
          headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ error: { message: 'Provider API requires a GOAT or higher plan. Go plan is limited to the Command Code app.', type: 'permission_error', code: 'upgrade_required' } }),
        });
        return;
      }
      if (ccMode === 'session_error') {
        await route.fulfill({
          status: 400,
          headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ error: { message: 'CommandCode-Session-Id header is required', type: 'invalid_request_error', code: 'session_id_required' } }),
        });
        return;
      }
      const model = (body && typeof body.model === 'string' && body.model) || 'deepseek/deepseek-v4-flash';
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      const isPing = (typeof body?.max_tokens === 'number' && body.max_tokens > 0 && body.max_tokens <= 16) || (messages.length === 1 && messages[0]?.role === 'user' && String(messages[0]?.content || '').trim().toLowerCase() === 'ping');
      const now = Math.floor(Date.now() / 1000);
      if (isPing) {
        await route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ id: 'chatcmpl-cc-ping', object: 'chat.completion', created: now, model, choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }),
        });
        return;
      }
      const userContent = String([...messages].reverse().find((m) => m && m.role === 'user')?.content || '');
      const markerIdx = userContent.lastIndexOf('【原文】');
      const source = (markerIdx >= 0 ? userContent.slice(markerIdx + '【原文】'.length) : userContent).trim();
      const translated = `【Command Code 模拟译文】${source}`;
      if (body?.stream === true) {
        const chunk = (content, finish = null) =>
          `data: ${JSON.stringify({ id: 'chatcmpl-cc-trans', object: 'chat.completion.chunk', created: now, model, choices: [{ index: 0, delta: finish ? {} : { content }, finish_reason: finish }] })}\n\n`;
        const sse = chunk('【Command Code 模拟译文】') + chunk(source) + chunk(null, 'stop') + 'data: [DONE]\n\n';
        await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' }, body: sse });
      } else {
        await route.fulfill({
          status: 200,
          headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ id: 'chatcmpl-cc-trans', object: 'chat.completion', created: now, model, choices: [{ index: 0, message: { role: 'assistant', content: translated }, finish_reason: 'stop' }] }),
        });
      }
    });

    // ---- 记录发往本地 mock（其他域名）的请求头并放行 ----
    await page.route('http://127.0.0.1:8788/**', async (route) => {
      const req = route.request();
      if (req.method() !== 'OPTIONS') {
        mockRequests.push({ url: req.url(), method: req.method(), headers: { ...req.headers() }, body: (() => { try { return JSON.parse(req.postData() || '{}'); } catch { return null; } })() });
      }
      await route.continue();
    });

    const waitP = async (sel, opts) => page.waitForSelector(sel, opts);
    const openSettings = async () => {
      await page.goto(`${env.previewUrl}/#/settings`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.set-ai [data-ai-panel]', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
      await dismissToasts(page);
    };
    const openReader = async () => {
      await page.goto(`${env.previewUrl}/#/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.lib-page', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('.lib-page[aria-busy="true"]') && document.querySelectorAll('article.book-card').length === 3, null, { timeout: 20000 });
      await dismissToasts(page);
      await page.locator('article.book-card .book-card-title a').filter({ hasText: 'The Lantern Library' }).first().click();
      await page.waitForSelector('[data-reader-scroll]', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('[data-reader-loading]'));
      await sleep(700);
    };
    const translateBlock = async (blockId) => {
      const src = page.locator(`.reader-source[data-block-id="${blockId}"]`);
      await src.scrollIntoViewIfNeeded();
      await sleep(300);
      await src.locator('.reader-prose').first().hover();
      await sleep(420);
      await src.locator('[data-action="translate"]').click();
    };
    const transText = (blockId) =>
      page.evaluate((id) => {
        const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
        return { exists: !!t, busy: t?.getAttribute('aria-busy') === 'true', text: (t?.querySelector('.reader-translation-text')?.textContent || '').trim(), eyebrow: (t?.querySelector('.reader-translation-eyebrow')?.textContent || '').replace(/\s+/g, ' ').trim(), error: (document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] .reader-trans-error`)?.textContent || '').replace(/\s+/g, ' ').trim() };
      }, blockId);

    // =======================================================================
    // 1 (a) 设置页：Command Code 预设 / 6 个模型 / 提示 / Key 不被清空
    // =======================================================================
    await runStep('1', '设置页 AI 面板：Command Code 预设、Base URL、6 个推荐模型 chips、GOAT 与 Claude 提示、先填 Key 再切预设不清空', async (entry) => {
      await page.goto(`${env.previewUrl}/#/`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelectorAll('article.book-card').length === 3, null, { timeout: 25000 });
      await openSettings();
      const providers = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.set-ai .ai-panel-provider')).map((b) => ({ id: b.getAttribute('data-provider'), name: (b.textContent || '').trim() })),
      );
      const ccProvider = providers.find((p) => p.id === 'commandcode');
      check('服务商列表包含 Command Code（data-provider="commandcode"）', !!ccProvider && /Command Code/.test(ccProvider.name), `providers(${providers.length})=${providers.map((p) => p.name).join(' / ')}`);
      check('服务商列表共 10 个（新增 Command Code，自定义仍在）', providers.length === 10 && providers.some((p) => p.id === 'custom'), `count=${providers.length}`);

      // 先填写 API Key，再切换预设
      const preKey = 'cmd_prefill_key_123';
      await page.locator('.set-ai [data-ai-apikey]').fill(preKey);
      await page.locator('.set-ai [data-provider="commandcode"]').click();
      await sleep(250);
      const st = await aiFormState(page, '.set-ai [data-ai-panel]');
      check('点击 Command Code 后 Base URL 自动为 https://api.commandcode.ai/provider/v1', st.baseUrl === CC_BASE, st.baseUrl);
      check('默认模型为 deepseek/deepseek-v4-flash', st.model === 'deepseek/deepseek-v4-flash', st.model);
      check('先填的 API Key 在切换预设后未被清空', st.apiKey === preKey, `apiKey=${st.apiKey}`);

      const chips = await page.evaluate(() => Array.from(document.querySelectorAll('.set-ai [data-model-chip]')).map((b) => (b.textContent || '').trim()));
      check('推荐模型 chips 共 6 个且与预期一致（不含 Claude）', chips.length === 6 && CC_EXPECTED_MODELS.every((m) => chips.includes(m)) && !chips.some((m) => /claude/i.test(m)), chips.join(', '));

      const hints = await page.evaluate(() => Array.from(document.querySelectorAll('.set-ai .ai-panel-field .ai-panel-hint, .set-ai .ai-panel-provider + .ai-panel-hint')).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()));
      const allHints = await page.evaluate(() => Array.from(document.querySelectorAll('.set-ai .ai-panel-hint')).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()));
      const hintText = allHints.find((h) => h.includes('GOAT') && h.includes('Claude')) || '';
      check('服务商提示包含 GOAT 说明与「Claude 仅支持 Anthropic（/v1/messages）」说明', hintText.includes('GOAT') && hintText.includes('Claude') && hintText.includes('Anthropic') && hintText.includes('/v1/messages') && /Provider API/.test(hintText), hintText);
      data.cc.providers = providers;
      data.cc.chips = chips;
      data.cc.hint = hintText;
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-1-commandcode-preset.png') });
    });

    // =======================================================================
    // 2 (b) 核心回退回归：自定义填 Command Code → 保存阅读偏好 → 字段不回退 → 保存 AI → 刷新持久化
    // =======================================================================
    const userAI = {
      baseUrl: CC_BASE,
      apiKey: 'cmd_test_regression_9f3a',
      model: 'deepseek/deepseek-v4-flash',
      prompt: '保留术语原文，语气克制，人名前后一致。',
      target: '繁體中文',
    };
    await runStep('2', '回退回归：自定义 + Command Code URL/Key/模型/额外要求 → 修改每日目标并保存偏好 → AI 字段保持 → 保存设置 → 刷新后仍在', async (entry) => {
      await page.locator('.set-ai [data-provider="custom"]').click();
      await sleep(200);
      const cleared = await aiFormState(page, '.set-ai [data-ai-panel]');
      check('切到自定义后 Base URL 清空（等待用户填写）', cleared.baseUrl === '' && cleared.provider === 'custom', JSON.stringify({ provider: cleared.provider, baseUrl: cleared.baseUrl }));

      await page.locator('.set-ai [data-ai-baseurl]').fill(userAI.baseUrl);
      await page.locator('.set-ai [data-ai-apikey]').fill(userAI.apiKey);
      await page.locator('.set-ai [data-ai-model]').fill(userAI.model);
      await page.locator('.set-ai [data-ai-prompt]').fill(userAI.prompt);
      await page.locator('.set-ai [data-ai-target]').selectOption({ label: userAI.target });
      await sleep(150);

      // 修改每日目标并保存偏好（会写 settings → 旧缺陷在此处把 AI 表单回退为 DeepSeek 默认值）
      const dbBefore = await readDB(page);
      await page.fill('#set-goal', '20');
      await sleep(200);
      await page.locator('.set-save-bar button', { hasText: '保存偏好' }).click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('每日目标 20 分钟')), { timeout: 6000, label: 'prefs-saved-toast' });
      await dismissToasts(page);
      await sleep(350);
      const afterPrefs = await aiFormState(page, '.set-ai [data-ai-panel]');
      const dbAfterPrefs = await readDB(page);
      const aiStoreBefore = dbAfterPrefs.settings[0]?.ai || {};
      data.storage.afterPrefs = { form: afterPrefs, goal: dbAfterPrefs.settings[0]?.dailyGoalMinutes, aiInStore: { provider: aiStoreBefore.provider, baseUrl: aiStoreBefore.baseUrl, model: aiStoreBefore.model } };
      check('保存阅读偏好后：Base URL 保持用户输入（未回退 api.deepseek.com）', afterPrefs.baseUrl === userAI.baseUrl && !/deepseek\.com/.test(afterPrefs.baseUrl), afterPrefs.baseUrl);
      check('保存阅读偏好后：API Key 保持用户输入', afterPrefs.apiKey === userAI.apiKey, afterPrefs.apiKey);
      check('保存阅读偏好后：模型保持 deepseek/deepseek-v4-flash（未回退 deepseek-chat）', afterPrefs.model === userAI.model, afterPrefs.model);
      check('保存阅读偏好后：额外翻译要求与目标语言保持', afterPrefs.prompt === userAI.prompt && afterPrefs.target === userAI.target && afterPrefs.provider === 'custom', JSON.stringify({ prompt: afterPrefs.prompt, target: afterPrefs.target, provider: afterPrefs.provider }));
      check('store 中每日目标已更新为 20，且尚未保存的 AI 配置未写入 store', dbAfterPrefs.settings[0]?.dailyGoalMinutes === 20 && aiStoreBefore.baseUrl !== userAI.baseUrl, `goal=${dbAfterPrefs.settings[0]?.dailyGoalMinutes} store.ai.baseUrl=${aiStoreBefore.baseUrl}`);

      // 保存 AI 设置
      await page.locator('.set-ai [data-ai-save]').click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('AI 翻译设置已保存')), { timeout: 6000, label: 'ai-saved-toast' });
      await page.waitForFunction(() => (document.querySelector('.set-ai [data-ai-status-badge]')?.textContent || '').trim() === '已配置', null, { timeout: 5000 });
      await dismissToasts(page);
      const dbSaved = await readDB(page);
      const aiSaved = dbSaved.settings[0]?.ai || {};
      const savedOk = aiSaved.provider === 'custom' && aiSaved.baseUrl === userAI.baseUrl && aiSaved.apiKey === userAI.apiKey && aiSaved.model === userAI.model && aiSaved.customPrompt === userAI.prompt && aiSaved.targetLanguage === userAI.target;
      check('点击「保存设置」成功：store.settings.ai 写入全部用户输入（custom / URL / Key / 模型 / 额外要求 / 繁體中文）', savedOk, JSON.stringify({ provider: aiSaved.provider, baseUrl: aiSaved.baseUrl, apiKey: aiSaved.apiKey, model: aiSaved.model, customPrompt: aiSaved.customPrompt, targetLanguage: aiSaved.targetLanguage }));

      // 刷新后持久化
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.set-ai [data-ai-panel]', { timeout: 20000 });
      await page.waitForFunction(() => !document.querySelector('.settings-page[aria-busy="true"]'), null, { timeout: 15000 });
      await sleep(350);
      const afterReload = await aiFormState(page, '.set-ai [data-ai-panel]');
      check(
        '刷新后：Base URL / API Key / 模型 / 额外要求 / 目标语言 仍为用户输入，徽章已配置',
        afterReload.baseUrl === userAI.baseUrl && afterReload.apiKey === userAI.apiKey && afterReload.model === userAI.model && afterReload.prompt === userAI.prompt && afterReload.target === userAI.target && afterReload.provider === 'custom' && afterReload.badge === '已配置',
        JSON.stringify({ provider: afterReload.provider, baseUrl: afterReload.baseUrl, keyLen: (afterReload.apiKey || '').length, model: afterReload.model, target: afterReload.target, badge: afterReload.badge }),
      );

      // 二次验证 dirty 保护：未保存的修改跨过阅读偏好保存仍然保留，然后再次保存 AI
      const prompt2 = '保留术语原文；人名前后一致；译文分行对应原文。';
      await page.locator('.set-ai [data-ai-prompt]').fill(prompt2);
      await page.fill('#set-goal', '22');
      await sleep(200);
      await page.locator('.set-save-bar button', { hasText: '保存偏好' }).click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('每日目标 22 分钟')), { timeout: 6000, label: 'prefs-saved-2' });
      await dismissToasts(page);
      await sleep(300);
      const dirtyKept = await aiFormState(page, '.set-ai [data-ai-panel]');
      check('二次验证：未保存的额外要求修改在保存阅读偏好后仍保留（dirty 保护）', dirtyKept.prompt === prompt2 && dirtyKept.baseUrl === userAI.baseUrl && dirtyKept.apiKey === userAI.apiKey && dirtyKept.model === userAI.model, `prompt="${dirtyKept.prompt}"`);
      await page.locator('.set-ai [data-ai-save]').click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('AI 翻译设置已保存')), { timeout: 6000, label: 'ai-saved-toast-2' });
      await dismissToasts(page);
      userAI.prompt = prompt2;
      const dbSaved2 = await readDB(page);
      check('再次保存 AI 设置成功（清除 dirty；store 中 extra prompt 更新）', dbSaved2.settings[0]?.ai?.customPrompt === prompt2 && dbSaved2.settings[0]?.ai?.baseUrl === userAI.baseUrl && dbSaved2.settings[0]?.dailyGoalMinutes === 22, `goal=${dbSaved2.settings[0]?.dailyGoalMinutes} prompt=${dbSaved2.settings[0]?.ai?.customPrompt}`);
      data.cc.userAI = { ...userAI };
      data.storage.finalGoal = dbSaved2.settings[0]?.dailyGoalMinutes;
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-2-ai-config-persisted.png') });
    });

    // =======================================================================
    // 3 (c-1) 测试连接拦截：URL / POST / Authorization / CommandCode-Session-Id / body.model / UI 成功
    // =======================================================================
    let testSessionId = '';
    await runStep('3', '测试连接（网络拦截）：URL 精确 / POST / Bearer Key / CommandCode-Session-Id 可打印 ASCII ≤256 / body.model / 成功显示', async (entry) => {
      ccRequests.length = 0;
      ccPreflights.length = 0;
      ccMode = 'ok';
      await page.locator('.set-ai [data-ai-test]').click();
      await page.waitForSelector('.set-ai [data-ai-test-result="ok"]', { timeout: 12000 });
      const resultText = (await page.locator('.set-ai [data-ai-test-result]').innerText()).replace(/\s+/g, ' ').trim();
      const posts = ccRequests.filter((r) => r.method === 'POST');
      check('测试连接仅发出 1 个 POST 请求（OPTIONS 预检由拦截处理）', posts.length === 1, `POST=${posts.length} OPTIONS=${ccPreflights.length}`);
      const req = posts[0] || { headers: {}, body: {}, url: '' };
      const sid = req.headers['commandcode-session-id'] || '';
      testSessionId = sid;
      check('请求 URL 精确为 https://api.commandcode.ai/provider/v1/chat/completions 且为 POST', req.url === `${CC_BASE}/chat/completions` && req.method === 'POST', `${req.method} ${req.url}`);
      check('Authorization 头为 Bearer <用户填写的 Key>', req.headers['authorization'] === `Bearer ${userAI.apiKey}`, req.headers['authorization'] || '(missing)');
      check('CommandCode-Session-Id 头存在，为合法可打印 ASCII 且长度 ≤256', isPrintableAscii(sid), `value=${sid} len=${sid.length}`);
      check('测试连接 body：model 正确、为 ping 极短请求（max_tokens ≤ 16 / ping）', req.body?.model === userAI.model && (req.body?.max_tokens === 8 || req.body?.messages?.[0]?.content === 'ping'), JSON.stringify({ model: req.body?.model, max_tokens: req.body?.max_tokens, messages: req.body?.messages, stream: req.body?.stream }));
      check('UI 显示连接成功（含延迟 ms 与模型名）', resultText.includes('连接成功') && /\d+\s*ms/.test(resultText) && resultText.includes(userAI.model), resultText);
      data.cc.test = { url: req.url, method: req.method, authorization: req.headers['authorization'], sessionId: sid, sessionIdLen: sid.length, body: req.body, uiResult: resultText, preflights: ccPreflights.length };
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-3-test-connection.png') });
    });

    // =======================================================================
    // 4 (c-2) 阅读器翻译：译文显示 + 缓存 + Session-Id 每次不同 + 非 Command Code 域名不带该头
    // =======================================================================
    const ccSessions = [];
    await runStep('4', '阅读器翻译（Command Code 拦截）：译文显示并写入缓存、请求带 Session-Id 且与测试连接不同、刷新命中缓存', async (entry) => {
      ccRequests.length = 0;
      ccMode = 'ok';
      await openReader();
      const firstPara = await page.evaluate(() => {
        const el = document.querySelector('[data-source-block][data-block-type="paragraph"] [data-action="translate"]');
        return el ? Number(el.closest('[data-source-block]').dataset.blockId) : null;
      });
      check('找到英文书可翻译段落', firstPara !== null, `blockId=${firstPara}`);
      await translateBlock(firstPara);
      await page.waitForFunction(
        (id) => {
          const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
          return !!t && t.getAttribute('aria-busy') === 'false' && (t.querySelector('.reader-translation-text')?.textContent || '').trim().length > 10;
        },
        firstPara,
        { timeout: 12000 },
      );
      const t = await transText(firstPara);
      const posts = ccRequests.filter((r) => r.method === 'POST');
      const req = posts[0] || { headers: {}, body: {}, url: '' };
      const sid = req.headers['commandcode-session-id'] || '';
      ccSessions.push(sid);
      // v1.0.2：正文含单词透镜 ruby/rt 释义，取原文时需排除 rt（只保留英文原文，与请求中发送的纯文本一致）
      const sourceSnippet = await page.evaluate((id) => {
        const prose = document.querySelector(`.reader-source[data-block-id="${id}"] .reader-prose`);
        if (!prose) return '';
        const clone = prose.cloneNode(true);
        clone.querySelectorAll('rt').forEach((rt) => rt.remove());
        return (clone.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      }, firstPara);
      check('译文内联显示且内容来自拦截响应（【Command Code 模拟译文】+ 原文）', t.exists && t.text.startsWith('【Command Code 模拟译文】') && t.text.includes(sourceSnippet), `text=${t.text.slice(0, 80)}…`);
      check('译文卡片眉题显示目标语言与模型', t.eyebrow.includes('AI 译文 · 繁體中文') && t.eyebrow.includes(userAI.model), t.eyebrow);
      check('翻译请求：URL 正确、POST、Bearer Key、body.model 正确、stream=true', req.url === `${CC_BASE}/chat/completions` && req.method === 'POST' && req.headers['authorization'] === `Bearer ${userAI.apiKey}` && req.body?.model === userAI.model && req.body?.stream === true, JSON.stringify({ url: req.url, model: req.body?.model, stream: req.body?.stream }));
      check('翻译请求带 CommandCode-Session-Id（合法可打印 ASCII ≤256）且与测试连接的值不同', isPrintableAscii(sid) && sid !== testSessionId, `translation=${sid} (len=${sid.length})；test=${testSessionId} (len=${testSessionId.length})；不同=${sid !== testSessionId}`);
      check('翻译请求 messages 带目标语言与原文（系统提示/用户提示）', Array.isArray(req.body?.messages) && JSON.stringify(req.body.messages).includes('繁體中文') && JSON.stringify(req.body.messages).includes('The lantern in the upper window'), `messages=${req.body?.messages?.length} 条`);
      const cache = await waitFor(async () => {
        const db = await readDB(page);
        return db.translations.find((x) => x.bookId === 'sample-lantern-library' && x.chapterIndex === 0 && x.targetLanguage === '繁體中文' && x.blockId === firstPara && x.text.includes('【Command Code 模拟译文】'));
      }, { timeout: 6000, label: 'cc-translation-cache' });
      check('译文写入 IndexedDB translations 缓存（按目标语言 繁體中文，model 正确）', !!cache && cache.model === userAI.model && cache.key === `sample-lantern-library:0:繁體中文:${firstPara}`, `key=${cache?.key} model=${cache?.model}`);
      data.cc.translation = { blockId: firstPara, url: req.url, authorization: req.headers['authorization'], sessionId: sid, sessionIdLen: sid.length, bodyModel: req.body?.model, stream: req.body?.stream, textPreview: t.text.slice(0, 90), eyebrow: t.eyebrow, cacheKey: cache?.key };
      // 刷新后从缓存显示、不发新请求
      const before = ccRequests.length;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-reader-scroll]', { timeout: 20000 });
      await sleep(1200);
      const afterReload = await transText(firstPara);
      check('刷新后译文从缓存显示（相同文本，无新 Command Code 请求）', afterReload.text === t.text && ccRequests.length === before, `requests +${ccRequests.length - before}`);
      data.storage.translationsAfterFirstRead = (await readDB(page)).translations.length;
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-4-cc-translation.png') });
    });

    // =======================================================================
    // 5 (d) 403 upgrade_required → 中文套餐提示（含 GOAT / Go）；400 session_id_required → 中文提示
    // =======================================================================
    await runStep('5', '错误映射（拦截）：403 upgrade_required → 中文套餐提示（含 GOAT/Go）、不崩溃；400 session_id_required → 中文提示', async (entry) => {
      ccMode = 'upgrade_required';
      ccRequests.length = 0;
      const secondPara = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"] [data-action="translate"]'));
        return els.length > 1 ? Number(els[1].closest('[data-source-block]').dataset.blockId) : null;
      });
      check('找到第 2 个可翻译段落', secondPara !== null, `blockId=${secondPara}`);
      await translateBlock(secondPara);
      await page.waitForSelector(`.reader-block[data-block-wrapper-id="${secondPara}"] .reader-trans-error`, { timeout: 10000 });
      const errInfo = await transText(secondPara);
      check('403 upgrade_required：段落下方显示可读中文错误卡片（含 GOAT / Go / 套餐说明）', errInfo.error.includes('翻译失败') && errInfo.error.includes('403') && /套餐/.test(errInfo.error) && errInfo.error.includes('GOAT') && /Go 套餐/.test(errInfo.error) && errInfo.error.includes('upgrade_required'), errInfo.error);
      check('403 时页面不崩溃、不产生错误译文、不落库', errInfo.text === '' && (await page.locator('[data-reader-scroll]').count()) === 1 && (await readDB(page)).translations.every((x) => x.blockId !== secondPara), `cardText="${errInfo.text}"`);
      const req403 = ccRequests.filter((r) => r.mode === 'upgrade_required' && r.method === 'POST')[0];
      check('403 请求同样携带 CommandCode-Session-Id 与 Bearer Key', !!req403 && isPrintableAscii(req403.headers['commandcode-session-id'] || '') && req403.headers['authorization'] === `Bearer ${userAI.apiKey}`, req403 ? `session=${req403.headers['commandcode-session-id']} len=${(req403.headers['commandcode-session-id'] || '').length}` : 'no request');
      if (req403) ccSessions.push(req403.headers['commandcode-session-id'] || '');
      data.cc.error403 = { cardText: errInfo.error, requestSessionId: req403?.headers['commandcode-session-id'] };
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-5-403-error-card.png') });

      // 设置页测试连接：403 → 套餐提示；400 → 会话 ID 提示
      await openSettings();
      ccMode = 'upgrade_required';
      await page.locator('.set-ai [data-ai-test]').click();
      await page.waitForSelector('.set-ai [data-ai-test-result="error"]', { timeout: 12000 });
      const r403 = (await page.locator('.set-ai [data-ai-test-result]').innerText()).replace(/\s+/g, ' ').trim();
      check('测试连接 403 upgrade_required：显示中文套餐提示（含 GOAT / Go）', r403.includes('连接失败') && r403.includes('403') && r403.includes('GOAT') && /Go 套餐/.test(r403) && r403.includes('upgrade_required'), r403);
      ccMode = 'session_error';
      await page.locator('.set-ai [data-ai-test]').click();
      await page.waitForFunction(() => {
        const el = document.querySelector('.set-ai [data-ai-test-result]');
        return el && el.getAttribute('data-ai-test-result') === 'error' && (el.textContent || '').includes('缺少会话 ID');
      }, null, { timeout: 12000 });
      const r400 = (await page.locator('.set-ai [data-ai-test-result]').innerText()).replace(/\s+/g, ' ').trim();
      check('测试连接 400 session_id_required：显示中文会话 ID 提示', r400.includes('连接失败') && r400.includes('缺少会话 ID') && r400.includes('session_id_required') && r400.includes('CommandCode-Session-Id'), r400);
      data.cc.error403.uiTest = r403;
      data.cc.error400 = { uiTest: r400 };
      ccMode = 'ok';
      await dismissToasts(page);
    });

    // =======================================================================
    // 6 (c-3) 其他域名（本地 mock 8788）不带 CommandCode-Session-Id
    // =======================================================================
    await runStep('6', '其他域名对照：配置本地 mock（127.0.0.1:8788）翻译，请求不带 CommandCode-Session-Id', async (entry) => {
      // 在设置页把配置切换为本地 mock
      ccMode = 'ok';
      await page.locator('.set-ai [data-provider="custom"]').click();
      await page.locator('.set-ai [data-ai-baseurl]').fill(env.mockBaseUrl);
      await page.locator('.set-ai [data-ai-apikey]').fill('');
      await page.locator('.set-ai [data-ai-model]').fill('mock-translator');
      await page.locator('.set-ai [data-ai-prompt]').fill('');
      await page.locator('.set-ai [data-ai-target]').selectOption({ label: '简体中文' });
      await page.locator('.set-ai [data-ai-save]').click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('AI 翻译设置已保存')), { timeout: 6000, label: 'mock-ai-saved' });
      await dismissToasts(page);
      mockRequests.length = 0;
      ccRequests.length = 0;
      await openReader();
      const thirdPara = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"] [data-action="translate"]'));
        return els.length > 2 ? Number(els[2].closest('[data-source-block]').dataset.blockId) : null;
      });
      check('找到第 3 个可翻译段落', thirdPara !== null, `blockId=${thirdPara}`);
      await translateBlock(thirdPara);
      await page.waitForFunction(
        (id) => {
          const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
          return !!t && t.getAttribute('aria-busy') === 'false' && (t.querySelector('.reader-translation-text')?.textContent || '').trim().length > 10;
        },
        thirdPara,
        { timeout: 15000 },
      );
      const t = await transText(thirdPara);
      const mreqs = mockRequests.filter((r) => r.method === 'POST' && /\/chat\/completions$/.test(r.url));
      const mreq = mreqs[0] || { headers: {}, body: {}, url: '' };
      check('本地 mock 翻译成功（译文内联显示，非 Command Code 拦截）', t.text.length > 10 && /\d+\s*ms|./.test('x'), `text=${t.text.slice(0, 60)}…`);
      check('发往 http://127.0.0.1:8788 的请求不包含 CommandCode-Session-Id 头', !!mreq.url && mreq.url === `${env.mockBaseUrl}/chat/completions` && mreq.headers['commandcode-session-id'] === undefined && !Object.keys(mreq.headers).some((h) => h.toLowerCase() === 'commandcode-session-id'), `url=${mreq.url}；header keys=${Object.keys(mreq.headers).filter((h) => /authorization|commandcode|content-type/.test(h)).join(',')}；commandcode-session-id=${mreq.headers['commandcode-session-id'] ?? 'undefined'}`);
      check('对照期间 Command Code 域名未收到任何请求', ccRequests.length === 0, `ccRequests=${ccRequests.length}`);
      check('mock 请求 body.model=mock-translator、带 Authorization 无 Key 时不伪造', mreq.body?.model === 'mock-translator' && mreq.headers['authorization'] === undefined, JSON.stringify({ model: mreq.body?.model, authorization: mreq.headers['authorization'] ?? 'undefined' }));
      data.mock = { url: mreq.url, model: mreq.body?.model, hasCommandCodeSessionHeader: mreq.headers['commandcode-session-id'] !== undefined, mockPostCount: mreqs.length, translationPreview: t.text.slice(0, 60) };
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-6-mock-no-session-header.png') });
    });

    // =======================================================================
    // 7 (e) 未配置 AI：阅读器内配置弹层输入 Command Code URL/Key 不丢失并可保存/继续翻译
    // =======================================================================
    await runStep('7', '未配置 AI：阅读器内配置弹层输入 Command Code URL/Key/模型，测试连接后字段不丢失，保存后自动继续翻译', async (entry) => {
      // 让 AI 变为未配置：关闭「启用 AI 翻译」并保存（保留 mock 配置）
      await openSettings();
      const en = await page.locator('.set-ai [data-ai-switch="enabled"]').getAttribute('aria-checked');
      if (en === 'true') await page.locator('.set-ai [data-ai-switch="enabled"]').click();
      await page.locator('.set-ai [data-ai-save]').click();
      await waitFor(async () => (await getToasts(page)).some((t) => t.text.includes('AI 翻译设置已保存')), { timeout: 6000, label: 'disabled-ai-saved' });
      await dismissToasts(page);
      const dbDisabled = await readDB(page);
      check('准备：关闭「启用 AI 翻译」后 settings.ai.enabled=false（未配置状态）', dbDisabled.settings[0]?.ai?.enabled === false, `enabled=${dbDisabled.settings[0]?.ai?.enabled}`);

      ccRequests.length = 0;
      ccMode = 'ok';
      await openReader();
      const targetPara = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('[data-source-block][data-block-type="paragraph"] [data-action="translate"]'));
        return els.length > 3 ? Number(els[3].closest('[data-source-block]').dataset.blockId) : null;
      });
      check('找到第 4 个可翻译段落', targetPara !== null, `blockId=${targetPara}`);
      await translateBlock(targetPara);
      await waitMs(600);
      await page.waitForSelector('[data-ai-modal]', { timeout: 6000 });
      const modalOpened = (await page.locator('[data-ai-modal]').count()) === 1;
      check('未配置时点击翻译：打开阅读器内 AI 配置弹层（不发送任何 AI 请求）', modalOpened && ccRequests.length === 0, `modal=${modalOpened} requests=${ccRequests.length}`);

      // 在弹层内选择 Command Code，填写 Key / 模型，测试连接，验证字段不丢失
      const modalKey = 'cmd_modal_key_777';
      const modalModel = 'deepseek/deepseek-v4.1-flash';
      const scope = '[data-ai-modal] [data-ai-panel]';
      await page.locator(`${scope} [data-provider="commandcode"]`).click();
      await sleep(200);
      await page.locator(`${scope} [data-ai-apikey]`).fill(modalKey);
      await page.locator(`${scope} [data-ai-model]`).fill(modalModel);
      await page.locator(`${scope} [data-ai-target]`).selectOption({ label: '简体中文' });
      const enabledInModal = await page.locator(`${scope} [data-ai-switch="enabled"]`).getAttribute('aria-checked');
      if (enabledInModal !== 'true') await page.locator(`${scope} [data-ai-switch="enabled"]`).click();
      await sleep(150);
      const before = await aiFormState(page, scope);
      check('弹层内选择 Command Code 自动带出 URL/默认模型，并填入 Key 与模型', before.baseUrl === CC_BASE && before.apiKey === modalKey && before.model === modalModel && before.target === '简体中文', JSON.stringify({ baseUrl: before.baseUrl, apiKey: before.apiKey, model: before.model, target: before.target }));

      await page.locator(`${scope} [data-ai-test]`).click();
      await page.waitForSelector(`${scope} [data-ai-test-result="ok"]`, { timeout: 12000 });
      const afterTest = await aiFormState(page, scope);
      const testReq = ccRequests.filter((r) => r.method === 'POST')[0];
      check('弹层内测试连接成功，且测试后 URL / Key / 模型 字段不丢失', afterTest.baseUrl === CC_BASE && afterTest.apiKey === modalKey && afterTest.model === modalModel && afterTest.provider === 'commandcode' && afterTest.baseUrl !== 'https://api.deepseek.com/v1', JSON.stringify({ baseUrl: afterTest.baseUrl, keyLen: afterTest.apiKey.length, model: afterTest.model }));
      check('弹层测试请求带 Bearer 弹层 Key、model 与 CommandCode-Session-Id', !!testReq && testReq.headers['authorization'] === `Bearer ${modalKey}` && testReq.body?.model === modalModel && isPrintableAscii(testReq.headers['commandcode-session-id'] || ''), testReq ? `url=${testReq.url} model=${testReq.body?.model} session=${testReq.headers['commandcode-session-id']} len=${(testReq.headers['commandcode-session-id'] || '').length}` : 'no request');
      if (testReq) ccSessions.push(testReq.headers['commandcode-session-id'] || '');
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-7-reader-ai-modal.png') });

      // 保存 → 弹层关闭并自动继续翻译最初点击的段落
      ccRequests.length = 0;
      await page.locator(`${scope} [data-ai-save]`).click();
      await page.waitForSelector('[data-ai-modal]', { state: 'detached', timeout: 8000 });
      await page.waitForFunction(
        (id) => {
          const t = document.querySelector(`.reader-block[data-block-wrapper-id="${id}"] [data-translation-block]`);
          return !!t && t.getAttribute('aria-busy') === 'false' && (t.querySelector('.reader-translation-text')?.textContent || '').startsWith('【Command Code 模拟译文】');
        },
        targetPara,
        { timeout: 12000 },
      );
      const t = await transText(targetPara);
      const transReq = ccRequests.filter((r) => r.method === 'POST')[0];
      const dbFinal = await readDB(page);
      const aiFinal = dbFinal.settings[0]?.ai || {};
      check('保存后自动继续翻译：译文显示（【Command Code 模拟译文】），配置已写入 store', t.text.startsWith('【Command Code 模拟译文】') && aiFinal.provider === 'commandcode' && aiFinal.baseUrl === CC_BASE && aiFinal.apiKey === modalKey && aiFinal.model === modalModel && aiFinal.enabled === true, `text=${t.text.slice(0, 50)}…；store=${JSON.stringify({ provider: aiFinal.provider, baseUrl: aiFinal.baseUrl, model: aiFinal.model, enabled: aiFinal.enabled })}`);
      check('自动继续的翻译请求同样带 Authorization / model / CommandCode-Session-Id', !!transReq && transReq.url === `${CC_BASE}/chat/completions` && transReq.headers['authorization'] === `Bearer ${modalKey}` && transReq.body?.model === modalModel && isPrintableAscii(transReq.headers['commandcode-session-id'] || ''), transReq ? `session=${transReq.headers['commandcode-session-id']} len=${(transReq.headers['commandcode-session-id'] || '').length}` : 'no request');
      if (transReq) ccSessions.push(transReq.headers['commandcode-session-id'] || '');
      data.cc.modal = { modalKey, modalModel, testRequest: testReq ? { url: testReq.url, authorization: testReq.headers['authorization'], model: testReq.body?.model, sessionId: testReq.headers['commandcode-session-id'] } : null, translationRequest: transReq ? { url: transReq.url, sessionId: transReq.headers['commandcode-session-id'] } : null, translationText: t.text.slice(0, 80), storeAi: { provider: aiFinal.provider, baseUrl: aiFinal.baseUrl, model: aiFinal.model, targetLanguage: aiFinal.targetLanguage, enabled: aiFinal.enabled, apiKeyLen: (aiFinal.apiKey || '').length } };
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-7b-reader-auto-translate.png') });

      // 汇总：所有 Command Code 请求的 Session-Id 均合法且互不相同（每次请求生成新值）
      const allSids = ccRequests.concat().map((r) => r.headers['commandcode-session-id'] || '');
      const collectedOk = ccSessions.length >= 4 && ccSessions.every(isPrintableAscii) && new Set(ccSessions).size === ccSessions.length;
      check('每次 Command Code 请求生成新的 CommandCode-Session-Id（测试连接 / 翻译 / 403 / 弹层测试 / 弹层翻译 全部合法且互不相同）', collectedOk, `共 ${ccSessions.length} 个：${ccSessions.map((s) => `${s.slice(0, 14)}…(${s.length})`).join(' | ')}`);
      data.cc.sessions = ccSessions;
    });

    // =======================================================================
    // 8 版本号与全局异常汇总
    // =======================================================================
    await runStep('8', '版本号 v1.0.2 与全局异常汇总', async (entry) => {
      await openSettings();
      const ver = await page.evaluate(() => ({
        about: (document.querySelector('.set-about')?.textContent || '').replace(/\s+/g, ' ').match(/v\d+\.\d+\.\d+/)?.[0] || '',
        foot: (document.querySelector('.set-about-foot')?.textContent || '').replace(/\s+/g, ' ').match(/Read I\.N\.G v\d+\.\d+\.\d+/)?.[0] || '',
        sidebar: (document.querySelector('.sidebar-version')?.textContent || '').trim(),
        title: document.title,
      }));
      check('界面版本文案为 v1.0.2（关于区 / 页脚 / 侧栏）', ver.about === 'v1.0.2' && ver.foot === 'Read I.N.G v1.0.2' && ver.sidebar.startsWith('Read I.N.G v1.0.2'), JSON.stringify(ver));
      // 仅允许拦截 403/400 阶段产生的 HTTP>=400 与浏览器资源加载 error；其余应为 0
      const allowedStatus = badResponses.filter((r) => r.url.startsWith('https://api.commandcode.ai/') && (r.status === 403 || r.status === 400));
      const otherBad = badResponses.filter((r) => !allowedStatus.includes(r));
      const allowedConsole = consoleErrors.filter((e) => /api\.commandcode\.ai/.test(e.url || '') && /403|400/.test(e.text));
      const otherConsole = consoleErrors.filter((e) => !allowedConsole.includes(e));
      check('无 pageerror；无未预期的失败网络请求 / console error（仅 403/400 模拟阶段产生预期错误）', pageErrors.length === 0 && otherBad.length === 0 && otherConsole.length === 0, `pageErrors=${pageErrors.length} otherBad=${JSON.stringify(otherBad).slice(0, 120)} otherConsole=${JSON.stringify(otherConsole).slice(0, 160)} expected403/400=${allowedStatus.length}/${allowedConsole.length}`);
      data.cc.version = ver;
      data.cc.console = { pageErrors: pageErrors.length, expectedHttpErrors: allowedStatus.map((r) => r.status), unexpectedConsoleErrors: otherConsole.length, unexpectedBadResponses: otherBad.length };
      await page.screenshot({ path: path.join(OUT_DIR, 'evidence-8-settings-final.png') });
    });
  } catch (err) {
    fatal = err && err.stack ? err.stack : String(err);
    log(`FATAL: ${fatal}`);
  } finally {
    try {
      if (ctx) await ctx.close();
    } catch {
      /* ignore */
    }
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
  const report = { ranAt: new Date().toISOString(), durationMs: Date.now() - startedAt, env, previewUrl: env.previewUrl, mockBaseUrl: env.mockBaseUrl, summary, results, data, fatal };
  await fsp.writeFile(path.join(OUT_DIR, 'results.json'), JSON.stringify(report, null, 2), 'utf8');
  log('\n================ v1.0.2 AI CONFIG QA SUMMARY ================');
  for (const r of results) log(`${r.status === 'PASS' ? 'PASS' : 'FAIL'}  ${r.id.padEnd(2)} ${r.title.slice(0, 58)}  [${r.checks.filter((c) => c.ok).length}/${r.checks.length}${r.error ? ', ERROR' : ''}]`);
  log(`steps: ${summary.passed}/${summary.total} passed, ${summary.failed} failed; checks: ${summary.checks - summary.checksFailed}/${summary.checks} passed; duration=${(report.durationMs / 1000).toFixed(1)}s`);
  log(`results: ${path.join(OUT_DIR, 'results.json')}`);
  if (fatal) log(`FATAL: ${fatal}`);
  process.exitCode = summary.failed > 0 || fatal ? 1 : 0;
}

const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

main().catch(async (err) => {
  console.error('v1.0.2 QA fatal:', err);
  await stopProcs().catch(() => {});
  process.exitCode = 1;
});
