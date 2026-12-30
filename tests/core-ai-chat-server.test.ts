// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMockServer } from '../scripts/mock-ai-server.mjs';
import type { AIConfig, Book } from '../src/types';
import { askBookQuestion, parseBookChatAnswer, retrieveBookExcerpts } from '../src/lib/bookChat';
import { askVocabularyDefinition } from '../src/lib/vocabAi';

let server: import('node:http').Server;
let baseUrl = '';
let port = '';

beforeAll(async () => {
  const started = await startMockServer({ host: '127.0.0.1', port: 0, silent: true });
  server = started.server;
  baseUrl = started.baseUrl;
  port = new URL(baseUrl).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(async () => {
  await fetch(`http://127.0.0.1:${port}/debug/requests`, { method: 'DELETE' });
});

async function logRequests(): Promise<Array<Record<string, unknown>>> {
  const res = await fetch(`http://127.0.0.1:${port}/debug/requests`);
  return ((await res.json()) as { requests: Array<Record<string, unknown>> }).requests;
}

function makeAi(overrides: Partial<AIConfig> = {}): AIConfig {
  return {
    provider: 'custom',
    baseUrl,
    apiKey: 'sk-local-mock-secret',
    model: 'mock-translator',
    targetLanguage: '简体中文',
    customPrompt: '',
    temperature: 0.2,
    stream: true,
    enabled: true,
    ...overrides,
  };
}

const book: Book = {
  id: 'mock-book',
  title: 'The Lantern Library',
  author: '',
  description: '',
  language: 'en',
  format: 'epub',
  coverStyle: 0,
  totalWords: 10,
  addedAt: 1,
  chapters: [
    {
      id: 'c0',
      title: 'The Lamp',
      wordCount: 10,
      blocks: [
        {
          id: 0,
          type: 'paragraph',
          html: '<p>The lantern was lit when the tide came in.</p>',
          text: 'The lantern was lit when the tide came in.',
          words: 9,
          wordStart: 0,
          wordEnd: 9,
        },
      ],
    },
  ],
};

describe('mock AI 服务 · 问书与逐词释义全链路（仅本地 mock）', () => {
  it('问书请求 body 仅 model/messages/stream，mock 返回带 [S1] 的可校验回答，无密钥进入 body', async () => {
    const ai = makeAi();
    const excerpts = retrieveBookExcerpts(book, 'lantern tide', 'book', 0);
    expect(excerpts.length).toBe(1);
    const answer = await askBookQuestion(ai, book.title, 'Why was the lantern lit?', excerpts);
    const parsed = parseBookChatAnswer(answer, excerpts);
    expect(parsed.ok).toBe(true);
    expect(parsed.citations[0].id).toBe('S1');
    expect(parsed.citations[0].blockId).toBe(0);
    const requests = await logRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0].bodyKeys).toEqual(['messages', 'model', 'stream']);
    expect(requests[0].hasAuthorization).toBe(true);
    expect(JSON.stringify(requests[0].body)).not.toContain(ai.apiKey);
    expect(JSON.stringify(requests[0].body)).not.toContain('customPrompt');
  });

  it('mock 支持无引用/错误引用模型，客户端校验会拒绝', async () => {
    const excerpts = retrieveBookExcerpts(book, 'lantern tide', 'book', 0);
    const noCiteAnswer = await askBookQuestion(makeAi({ model: 'mock-nocite' }), book.title, '问', excerpts);
    expect(parseBookChatAnswer(noCiteAnswer, excerpts)).toMatchObject({ ok: false, reason: 'no-citation' });
    const badAnswer = await askBookQuestion(makeAi({ model: 'mock-badcite' }), book.title, '问', excerpts);
    const bad = parseBookChatAnswer(badAnswer, excerpts);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('invalid-citation');
  });

  it('逐词释义只发 1 次请求，mock 返回释义；flaky 模型第一次失败、第二次手动重试成功', async () => {
    const answer = await askVocabularyDefinition(makeAi(), { word: 'lantern', language: 'en', context: 'The lantern was lit.' });
    expect(answer).toContain('lantern');
    expect(answer).toContain('模拟释义');
    expect(await logRequests()).toHaveLength(1);

    const flaky = makeAi({ model: 'mock-flaky' });
    await expect(askVocabularyDefinition(flaky, { word: 'lantern', language: 'en' })).rejects.toThrow();
    const retried = await askVocabularyDefinition(flaky, { word: 'lantern', language: 'en' });
    expect(retried).toContain('模拟释义');
    const requests = await logRequests();
    expect(requests).toHaveLength(3);
    expect(requests[1].bodyKeys).toEqual(['messages', 'model', 'stream']);
  });
});
