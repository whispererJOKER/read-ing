// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MOCK_SENTENCE_TRANSLATIONS, mockTranslate, startMockServer } from '../scripts/mock-ai-server.mjs';
import { parseSSE, parseSSEData, chatCompletionsUrl } from '../src/lib/ai';
import { getSampleBooks } from '../src/lib/samples';

let server: import('node:http').Server;
let baseUrl = '';

beforeAll(async () => {
  const started = await startMockServer({ host: '127.0.0.1', port: 0, silent: true });
  server = started.server;
  baseUrl = started.baseUrl;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function post(body: unknown, path = '/v1/chat/completions') {
  return fetch(`http://127.0.0.1:${new URL(baseUrl).port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer mock-key' },
    body: JSON.stringify(body),
  });
}

describe('mockTranslate 纯函数', () => {
  it('示例书第一章的每个内置句子都能得到自然中文译文', () => {
    const firstKey = Object.keys(MOCK_SENTENCE_TRANSLATIONS)[0];
    expect(mockTranslate(firstKey)).toBe('马罗比免费图书馆楼上窗子里的那盏提灯，只在入夜后潮水涌进来时才点亮。');
    for (const key of Object.keys(MOCK_SENTENCE_TRANSLATIONS)) {
      const translated = mockTranslate(key, '简体中文');
      expect(translated.startsWith('【模拟译文】'), `未命中内置译文：${key.slice(0, 40)}`).toBe(false);
      expect(/[\u4e00-\u9fff]/.test(translated)).toBe(true);
    }
  });

  it('未知文本回退为【模拟译文】+ 原文；非中文目标语言也回退', () => {
    expect(mockTranslate('An unknown sentence.')).toBe('【模拟译文】An unknown sentence.');
    const known = Object.keys(MOCK_SENTENCE_TRANSLATIONS)[0];
    expect(mockTranslate(known, 'English')).toBe(`【模拟译文】${known}`);
    expect(mockTranslate('   ')).toBe('');
  });

  it('示例书 The Lantern Library 第一章第一段可被完整译为自然中文', () => {
    const lantern = getSampleBooks().find((b) => b.id === 'sample-lantern-library')!;
    const firstParagraph = lantern.chapters[0].blocks[0].text;
    const translated = mockTranslate(firstParagraph, '简体中文');
    expect(translated.startsWith('【模拟译文】')).toBe(false);
    expect(translated).toContain('马罗比免费图书馆');
    expect(translated).toContain('四十一年');
    // 段落内不应残留英文句子
    expect(/[A-Za-z]{4,}/.test(translated)).toBe(false);
  });
});

describe('mock AI HTTP 服务', () => {
  it('GET /health 与 GET /v1/models', async () => {
    const health = await fetch(`http://127.0.0.1:${new URL(baseUrl).port}/health`);
    expect(health.status).toBe(200);
    expect((await health.json()).ok).toBe(true);
    const models = await fetch(`http://127.0.0.1:${new URL(baseUrl).port}/v1/models`);
    expect(models.status).toBe(200);
    expect((await models.json()).data.length).toBeGreaterThan(0);
  });

  it('CORS 头与 OPTIONS 预检', async () => {
    const preflight = await fetch(`http://127.0.0.1:${new URL(baseUrl).port}/v1/chat/completions`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, authorization',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:5173');
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  it('非流式：ping 测试回复 pong，翻译返回模拟译文，未知句子回退', async () => {
    const ping = await post({ model: 'mock-translator', messages: [{ role: 'user', content: 'ping' }], max_tokens: 8, stream: false });
    expect(ping.status).toBe(200);
    expect(ping.headers.get('access-control-allow-origin')).toBe('*');
    const pingJson = await ping.json();
    expect(pingJson.object).toBe('chat.completion');
    expect(pingJson.choices[0].message).toEqual({ role: 'assistant', content: 'pong' });
    expect(pingJson.choices[0].finish_reason).toBe('stop');

    const translation = await post({
      model: 'mock-translator',
      messages: [
        { role: 'system', content: '你是文学译者' },
        { role: 'user', content: '【书名】Demo\n\n【目标语言】简体中文\n\n【原文】\nA sentence that is not in the dictionary.' },
      ],
      stream: false,
    });
    const json = await translation.json();
    expect(json.choices[0].message.content).toBe('【模拟译文】A sentence that is not in the dictionary.');
  });

  it('流式 SSE：逐块返回 delta 并正确拼出完整译文，以 [DONE] 结束', async () => {
    const source = Object.keys(MOCK_SENTENCE_TRANSLATIONS)[0];
    const res = await post({
      model: 'mock-translator',
      messages: [{ role: 'user', content: `【目标语言】简体中文\n\n【原文】\n${source}` }],
      stream: true,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const raw = await res.text();
    expect(raw.endsWith('data: [DONE]\n\n')).toBe(true);

    const { events } = parseSSE(`${raw}\n\n`);
    expect(events[events.length - 1]).toBe('[DONE]');
    const contentEvents = events.slice(0, -1).map((data) => parseSSEData(data));
    expect(contentEvents.length).toBeGreaterThan(3);
    expect(contentEvents.some((e) => e.content.length > 0)).toBe(true);
    const full = contentEvents.map((e) => e.content).join('');
    expect(full).toBe(mockTranslate(source));
  });

  it('错误处理：400 非法 JSON / messages，404 未知路由，401/429/500 模型触发', async () => {
    const badJson = await fetch(`http://127.0.0.1:${new URL(baseUrl).port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.message).toBeTruthy();

    const noMessages = await post({ model: 'mock-translator', messages: [] });
    expect(noMessages.status).toBe(400);

    const notFound = await post({ model: 'mock-translator', messages: [{ role: 'user', content: 'ping' }] }, '/v1/unknown');
    expect(notFound.status).toBe(404);

    for (const status of [401, 404, 429, 500]) {
      const res = await post({
        model: `error-${status}`,
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
      });
      expect(res.status).toBe(status);
      const json = await res.json();
      expect(json.error.message).toContain('Mock');
    }
  });

  it('客户端 chatCompletionsUrl 与 mock baseUrl 拼接后可直接请求', async () => {
    const url = chatCompletionsUrl(baseUrl);
    expect(url).toBe(`${baseUrl}/chat/completions`);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'mock-translator', messages: [{ role: 'user', content: 'ping' }], max_tokens: 8 }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).choices[0].message.content).toBe('pong');
  });
});
