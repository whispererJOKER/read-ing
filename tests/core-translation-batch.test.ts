import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AIConfig, Book } from '../src/types';
import {
  FORWARD_PRETRANSLATION_DEFAULT_CHARS,
  FORWARD_PRETRANSLATION_MAX_CHARS,
  batchInputTokenBudget,
  buildBatchTranslationMessages,
  computeRetryDelay,
  estimateTokens,
  isFatalConfigError,
  isRetryableTranslationError,
  parseBatchTranslationResponse,
  planBatchRequests,
  planForwardWindow,
  resolveModelContextTokens,
} from '../src/lib/translationBatch';
import { translateBatchItems } from '../src/lib/ai';

function makeBook(): Book {
  return {
    id: 'b',
    title: 'Book',
    author: '',
    description: '',
    language: 'zh',
    format: 'txt',
    coverStyle: 0,
    totalWords: 10000,
    addedAt: 1,
    chapters: [
      {
        id: 'c0',
        title: '第一章',
        wordCount: 500,
        blocks: [
          { id: 0, type: 'heading', level: 1, html: '<h1>标题</h1>', text: '标题', words: 2, wordStart: 0, wordEnd: 2 },
          { id: 1, type: 'paragraph', html: '<p>第一段内容。</p>', text: '第一段内容。', words: 6, wordStart: 2, wordEnd: 8 },
          { id: 2, type: 'paragraph', html: '<p>第二段内容在这里。</p>', text: '第二段内容在这里。', words: 9, wordStart: 8, wordEnd: 17 },
          { id: 3, type: 'code', html: '<pre>code</pre>', text: 'code block', words: 2, wordStart: 17, wordEnd: 19 },
          { id: 4, type: 'paragraph', html: '<p>第三段很长很长。</p>', text: '第三段很长很长。', words: 8, wordStart: 19, wordEnd: 27 },
        ],
      },
      {
        id: 'c1',
        title: '第二章',
        wordCount: 100,
        blocks: [
          { id: 0, type: 'paragraph', html: '<p>下一章第一段。</p>', text: '下一章第一段。', words: 7, wordStart: 0, wordEnd: 7 },
          { id: 1, type: 'paragraph', html: '<p>下一章第二段。</p>', text: '下一章第二段。', words: 7, wordStart: 7, wordEnd: 14 },
        ],
      },
    ],
  };
}

const ai: AIConfig = {
  provider: 'custom',
  baseUrl: 'https://ai.example.com/v1',
  apiKey: 'sk-test',
  model: 'mock-translator',
  targetLanguage: 'English',
  customPrompt: 'keep terms',
  temperature: 0.2,
  stream: false,
  enabled: true,
};

describe('translationBatch · 字符窗口与批处理计划', () => {
  it('前向窗口默认 600 字符、上限 5000，按当前锚点向后按顺序取整段且不超上限', () => {
    expect(FORWARD_PRETRANSLATION_DEFAULT_CHARS).toBe(600);
    expect(FORWARD_PRETRANSLATION_MAX_CHARS).toBe(5000);
    const book = makeBook();
    const fromAnchor = planForwardWindow(book, { startChapterIndex: 0, startBlockId: 2, windowChars: 600 });
    expect(fromAnchor.items.map((i) => `${i.chapterIndex}:${i.blockId}`)).toEqual(['0:2', '0:4', '1:0', '1:1']);
    // title block id 0 excluded only when starting after it; starting at chapter top includes heading
    const all = planForwardWindow(book, { startChapterIndex: 0, windowChars: 600 });
    expect(all.items.map((i) => `${i.chapterIndex}:${i.blockId}`)).toEqual(['0:0', '0:1', '0:2', '0:4', '1:0', '1:1']);
    expect(all.items.some((i) => i.text === 'code block')).toBe(false);
    const limited = planForwardWindow(book, { startChapterIndex: 0, startBlockId: 1, windowChars: 9 });
    expect(limited.items.map((i) => i.blockId)).toEqual([1]);
    expect(limited.totalChars).toBeLessThanOrEqual(9);
    expect(limited.truncated).toBe(true);
    const hugeBook: Book = {
      ...book,
      chapters: [{ id: 'h', title: 'Huge', wordCount: 6000, blocks: [{ id: 0, type: 'paragraph', html: '<p>x</p>', text: '字'.repeat(6000), words: 6000, wordStart: 0, wordEnd: 6000 }] }],
    };
    const oversize = planForwardWindow(hugeBook, { startChapterIndex: 0, windowChars: 5000 });
    expect(oversize.items).toEqual([]);
    expect(oversize.firstOversize).toBe(true);
    const small = planForwardWindow(makeBook(), { startChapterIndex: 0, windowChars: 10 });
    expect(small.totalChars).toBeLessThanOrEqual(10);
    const capped = planForwardWindow(makeBook(), { startChapterIndex: 0, windowChars: 99999 });
    expect(capped.totalChars).toBeLessThanOrEqual(5000);
  });

  it('按模型上下文预算分批：不超预算，超长文本拆 part 且 ID 可还原；不同模型上下文不同', () => {
    expect(resolveModelContextTokens('deepseek-chat')).toBe(64000);
    expect(resolveModelContextTokens('gpt-4o-mini')).toBe(128000);
    expect(resolveModelContextTokens('moonshot-v1-8k')).toBe(8192);
    expect(resolveModelContextTokens('unknown-model')).toBe(8192);
    expect(batchInputTokenBudget('mock-translator')).toBeLessThanOrEqual(3000);
    expect(batchInputTokenBudget('mock-translator')).toBeGreaterThanOrEqual(220);
    const items = Array.from({ length: 24 }, (_, i) => ({
      chapterIndex: 0,
      blockId: i,
      text: `Paragraph ${i}. `.repeat(40),
    }));
    const batches = planBatchRequests(items, { model: 'mock-translator' });
    expect(batches.length).toBeGreaterThan(1);
    const budget = batchInputTokenBudget('mock-translator');
    for (const batch of batches) {
      expect(batch.inputTokens).toBeLessThanOrEqual(budget);
      expect(batch.items.length).toBeGreaterThan(0);
      for (const item of batch.items) {
        expect(estimateTokens(item.text) + 24).toBeLessThanOrEqual(batch.inputTokens);
      }
    }
    const ids = batches.flatMap((b) => b.items.map((it) => it.id));
    expect(new Set(ids).size).toBe(ids.length);

    const huge = planBatchRequests([{ chapterIndex: 2, blockId: 7, text: '长'.repeat(2500) }], { model: 'moonshot-v1-8k' });
    expect(huge.length).toBeGreaterThan(1);
    const first = huge[0].items[0];
    expect(first.parts).toBe(huge.reduce((n, b) => n + b.items.filter((it) => it.sourceKey === '2:7').length, 0));
    expect(huge.flatMap((b) => b.items).every((it) => it.sourceKey === '2:7')).toBe(true);
    expect(huge[0].items[0].id).toBe('2:7#0');
    expect(huge.flatMap((b) => b.inputTokens).length).toBe(huge.length);
    for (const batch of huge) expect(batch.inputTokens).toBeLessThanOrEqual(batchInputTokenBudget('moonshot-v1-8k'));
  });

  it('批量请求消息包含目标语言、JSON 结构与自定义要求', () => {
    const batch = planBatchRequests([{ chapterIndex: 0, blockId: 1, text: 'Hello' }], { model: 'mock-translator' })[0];
    const messages = buildBatchTranslationMessages(ai, batch, {
      targetLanguage: '日本語',
      customPrompt: '保留人名',
      bookTitle: 'Book',
      chapterTitle: 'Ch 1',
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('日本語');
    expect(messages[0].content).toContain('保留人名');
    expect(messages[0].content).toContain('translations');
    expect(messages[1].content).toContain('【批量翻译】');
    const json = JSON.parse(messages[1].content.split('【批量翻译】')[1].trim());
    expect(json.targetLanguage).toBe('日本語');
    expect(json.items).toEqual([{ id: '0:1', text: 'Hello' }]);
  });

  it('响应校验：ID 齐全、唯一、顺序一致、译文非空；缺失/重复/乱序/多余/空/非 JSON 均拒绝', () => {
    const expected = ['0:1', '0:2', '1:0'];
    const ok = parseBatchTranslationResponse(
      '```json\n{"translations":[{"id":"0:1","text":"A"},{"id":"0:2","text":"B"},{"id":"1:0","text":"C"}]}\n```',
      expected,
    );
    expect([...ok.entries()]).toEqual([['0:1', 'A'], ['0:2', 'B'], ['1:0', 'C']]);
    expect(parseBatchTranslationResponse(JSON.stringify([{ id: '0:1', text: 'A' }]), ['0:1']).get('0:1')).toBe('A');
    expect(() => parseBatchTranslationResponse('{"translations":[{"id":"0:1","text":"A"}]}', expected)).toThrow(/数量不匹配/);
    expect(() =>
      parseBatchTranslationResponse(
        '{"translations":[{"id":"0:1","text":"A"},{"id":"0:1","text":"B"},{"id":"1:0","text":"C"}]}',
        expected,
      ),
    ).toThrow(/顺序\/内容不一致/);
    expect(() =>
      parseBatchTranslationResponse(
        '{"translations":[{"id":"0:2","text":"B"},{"id":"0:1","text":"A"},{"id":"1:0","text":"C"}]}',
        expected,
      ),
    ).toThrow(/顺序\/内容不一致/);
    expect(() =>
      parseBatchTranslationResponse(
        '{"translations":[{"id":"0:1","text":"A"},{"id":"0:2","text":"  "},{"id":"1:0","text":"C"}]}',
        expected,
      ),
    ).toThrow(/译文为空/);
    expect(() => parseBatchTranslationResponse('not json at all', expected)).toThrow(/不是有效 JSON/);
    expect(() => parseBatchTranslationResponse('{"foo":[]}', expected)).toThrow(/translations/);
  });

  it('退避与错误分类：指数退避封顶；可重试错误 vs 配置/鉴权致命错误', () => {
    expect(computeRetryDelay(0, 150)).toBe(150);
    expect(computeRetryDelay(1, 150)).toBe(300);
    expect(computeRetryDelay(2, 150)).toBe(600);
    expect(computeRetryDelay(10, 150, 2400)).toBe(2400);
    expect(isRetryableTranslationError(new Error('请求过于频繁或额度不足（429）'))).toBe(true);
    expect(isRetryableTranslationError(new Error('AI 服务暂时不可用（502）'))).toBe(true);
    expect(isRetryableTranslationError(new Error('无法连接到 AI 服务：CORS'))).toBe(true);
    expect(isRetryableTranslationError(new Error('批量翻译条目数量不匹配'))).toBe(true);
    expect(isRetryableTranslationError(new Error('认证失败（401）'))).toBe(false);
    expect(isFatalConfigError(new Error('认证失败（401）'))).toBe(true);
    expect(isFatalConfigError(new Error('缺少 API Key'))).toBe(true);
    expect(isFatalConfigError(new Error('AI 服务暂时不可用（502）'))).toBe(false);
  });
});

describe('ai · 批量翻译端点复用与响应分发', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('复用 OpenAI 兼容 /chat/completions（非流式 JSON），校验后返回 id→译文 Map', async () => {
    const batch = planBatchRequests(
      [
        { chapterIndex: 0, blockId: 1, text: 'Hello' },
        { chapterIndex: 0, blockId: 2, text: 'World' },
      ],
      { model: 'mock-translator' },
    )[0];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.stream).toBe(false);
      expect(body.model).toBe('mock-translator');
      const content = JSON.stringify({
        translations: [
          { id: '0:1', text: '你好' },
          { id: '0:2', text: '世界' },
        ],
      });
      return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await translateBatchItems(ai, batch, { targetLanguage: '简体中文' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://ai.example.com/v1/chat/completions');
    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    expect([...result.entries()]).toEqual([
      ['0:1', '你好'],
      ['0:2', '世界'],
    ]);
  });

  it('HTTP 429 映射为可读错误；请求体包含批量翻译 JSON 协议', async () => {
    const batch = planBatchRequests([{ chapterIndex: 0, blockId: 1, text: 'Hello' }], { model: 'mock-translator' })[0];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.messages[1].content).toContain('【批量翻译】');
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(translateBatchItems(ai, batch)).rejects.toThrow(/429/);
  });

  it('响应缺 ID 时抛出校验错误，交给上层回退逐段翻译', async () => {
    const batch = planBatchRequests(
      [
        { chapterIndex: 0, blockId: 1, text: 'Hello' },
        { chapterIndex: 0, blockId: 2, text: 'World' },
      ],
      { model: 'mock-translator' },
    )[0];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translations: [{ id: '0:1', text: '你好' }] }) } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(translateBatchItems(ai, batch)).rejects.toThrow(/数量不匹配/);
  });
});
