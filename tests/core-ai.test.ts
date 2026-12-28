import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_PROVIDERS,
  DEFAULT_AI_CONFIG,
  TARGET_LANGUAGES,
  buildTranslationMessages,
  chatCompletionsUrl,
  createCommandCodeSessionId,
  describeHttpError,
  getProvider,
  isAIConfigured,
  isAbortError,
  isCommandCodeBaseUrl,
  isLocalBaseUrl,
  parseSSE,
  parseSSEData,
  testAIConnection,
  translateText,
} from '../src/lib/ai';
import type { AIConfig } from '../src/types';

function makeAi(overrides: Partial<AIConfig> = {}): AIConfig {
  return {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test-secret',
    model: 'deepseek-chat',
    targetLanguage: '简体中文',
    customPrompt: '',
    temperature: 0.2,
    stream: true,
    enabled: true,
    ...overrides,
  };
}

const COMMAND_CODE_BASE_URL = 'https://api.commandcode.ai/provider/v1';

function makeCommandCodeAi(overrides: Partial<AIConfig> = {}): AIConfig {
  return makeAi({
    provider: 'commandcode',
    baseUrl: COMMAND_CODE_BASE_URL,
    model: 'deepseek/deepseek-v4.1-flash',
    ...overrides,
  });
}

function expectValidSessionId(value: unknown): void {
  expect(typeof value).toBe('string');
  const id = value as string;
  expect(id.length).toBeGreaterThan(0);
  expect(id.length).toBeLessThanOrEqual(256);
  expect(/^[\x20-\x7e]+$/.test(id)).toBe(true);
  expect(id.startsWith('read-ing-')).toBe(true);
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function completion(content: string, model = 'deepseek-chat') {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 1,
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  };
}

function sseEvent(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function chunkEvent(content: string) {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'deepseek-chat',
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
  };
}

function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 预设与配置
// ---------------------------------------------------------------------------

describe('AI 预设与常量', () => {
  it('包含 10 个服务商预设，baseUrl 与推荐模型符合契约', () => {
    expect(AI_PROVIDERS).toHaveLength(10);
    expect(AI_PROVIDERS.map((p) => p.id)).toEqual([
      'deepseek',
      'openai',
      'qwen',
      'kimi',
      'zhipu',
      'siliconflow',
      'openrouter',
      'ollama',
      'commandcode',
      'custom',
    ]);
    expect(getProvider('deepseek')).toMatchObject({
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-chat', 'deepseek-reasoner'],
    });
    expect(getProvider('openai')).toMatchObject({
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    });
    expect(getProvider('qwen')).toMatchObject({
      name: '通义千问',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
    });
    expect(getProvider('kimi')).toMatchObject({
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['moonshot-v1-8k', 'kimi-latest'],
    });
    expect(getProvider('zhipu')).toMatchObject({
      name: '智谱 GLM',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4-flash', 'glm-4-plus'],
    });
    expect(getProvider('siliconflow')).toMatchObject({
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    });
    expect(getProvider('openrouter')).toMatchObject({
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['openai/gpt-4o-mini', 'deepseek/deepseek-chat'],
    });
    expect(getProvider('ollama')).toMatchObject({
      baseUrl: 'http://localhost:11434/v1',
      models: ['qwen2.5:7b', 'llama3.1:8b'],
      local: true,
    });
    expect(getProvider('commandcode')).toMatchObject({
      name: 'Command Code',
      baseUrl: 'https://api.commandcode.ai/provider/v1',
      models: [
        'deepseek/deepseek-v4-flash',
        'deepseek/deepseek-v4.1-flash',
        'deepseek/deepseek-v4.1-flash-fast',
        'moonshotai/Kimi-K3',
        'z-ai/glm-5.3-flash',
        'gpt-5.6-sol',
      ],
    });
    expect(getProvider('custom')).toMatchObject({ name: '自定义', baseUrl: '', models: [] });
    expect(getProvider('nope')).toBeUndefined();
  });

  it('Command Code 预设字段与提示完整', () => {
    const cc = getProvider('commandcode')!;
    expect(cc).toBeDefined();
    expect(cc.id).toBe('commandcode');
    expect(cc.name).toBe('Command Code');
    expect(cc.baseUrl).toBe(COMMAND_CODE_BASE_URL);
    expect(cc.local).toBeUndefined();
    for (const model of [
      'deepseek/deepseek-v4-flash',
      'deepseek/deepseek-v4.1-flash',
      'deepseek/deepseek-v4.1-flash-fast',
      'moonshotai/Kimi-K3',
      'z-ai/glm-5.3-flash',
      'gpt-5.6-sol',
    ]) {
      expect(cc.models).toContain(model);
    }
    // 推荐模型都应支持 /chat/completions（不能是仅支持 Anthropic 协议的 Claude 模型）
    expect(cc.models.some((m) => /claude/i.test(m))).toBe(false);
    expect(cc.hint).toContain('GOAT');
    expect(cc.hint).toContain('Pro');
    expect(cc.hint).toContain('Max');
    expect(cc.hint).toContain('Team');
    expect(cc.hint).toContain('Provider API');
    expect(cc.hint).toContain('会话 ID');
    expect(cc.hint).toContain('Claude');
    expect(cc.hint).toContain('Anthropic');
    // 位于 custom 之前
    const ids = AI_PROVIDERS.map((p) => p.id);
    expect(ids.indexOf('commandcode')).toBe(ids.indexOf('custom') - 1);
  });

  it('isCommandCodeBaseUrl 仅匹配 api.commandcode.ai 主机', () => {
    expect(isCommandCodeBaseUrl('https://api.commandcode.ai/provider/v1')).toBe(true);
    expect(isCommandCodeBaseUrl('https://api.commandcode.ai/provider/v1/chat/completions')).toBe(true);
    expect(isCommandCodeBaseUrl('  HTTPS://API.COMMANDCODE.AI/provider/v1  ')).toBe(true);
    expect(isCommandCodeBaseUrl('https://api.commandcode.ai/provider/v1?x=1')).toBe(true);
    expect(isCommandCodeBaseUrl('https://api.deepseek.com/v1')).toBe(false);
    expect(isCommandCodeBaseUrl('https://api.commandcode.ai.evil.example/provider/v1')).toBe(false);
    expect(isCommandCodeBaseUrl('https://evil.example/api.commandcode.ai/provider/v1')).toBe(false);
    expect(isCommandCodeBaseUrl('http://localhost:8788/v1')).toBe(false);
    expect(isCommandCodeBaseUrl('')).toBe(false);
    expect(isCommandCodeBaseUrl('not a url')).toBe(false);
    expect(isCommandCodeBaseUrl(undefined as unknown as string)).toBe(false);
  });

  it('createCommandCodeSessionId 生成可打印 ASCII、≤256 字符、带前缀且不重复', () => {
    const a = createCommandCodeSessionId();
    const b = createCommandCodeSessionId();
    expectValidSessionId(a);
    expectValidSessionId(b);
    expect(a).not.toBe(b);
    expect(a.length).toBeLessThanOrEqual(256);
    expect(/^read-ing-[0-9a-z-]+$/i.test(a)).toBe(true);
  });

  it('TARGET_LANGUAGES 与默认配置', () => {
    expect([...TARGET_LANGUAGES]).toEqual([
      '简体中文',
      '繁體中文',
      'English',
      '日本語',
      '한국어',
      'Français',
      'Deutsch',
      'Español',
    ]);
    expect(DEFAULT_AI_CONFIG.temperature).toBe(0.2);
    expect(DEFAULT_AI_CONFIG.targetLanguage).toBe('简体中文');
    expect(DEFAULT_AI_CONFIG.stream).toBe(true);
    expect(DEFAULT_AI_CONFIG.apiKey).toBe('');
    expect(isAIConfigured(DEFAULT_AI_CONFIG)).toBe(false);
  });

  it('isLocalBaseUrl 识别本机地址', () => {
    expect(isLocalBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalBaseUrl('http://127.0.0.1:8788/v1')).toBe(true);
    expect(isLocalBaseUrl('http://0.0.0.0:8080/v1')).toBe(true);
    expect(isLocalBaseUrl('http://[::1]:8080/v1')).toBe(true);
    expect(isLocalBaseUrl('https://api.deepseek.com/v1')).toBe(false);
    expect(isLocalBaseUrl('https://localhost.example.com/v1')).toBe(false);
    expect(isLocalBaseUrl('')).toBe(false);
    expect(isLocalBaseUrl('not a url')).toBe(false);
  });

  it('isAIConfigured 综合 enabled / baseUrl / model / apiKey / 本地地址', () => {
    expect(isAIConfigured(makeAi())).toBe(true);
    expect(isAIConfigured(makeAi({ enabled: false }))).toBe(false);
    expect(isAIConfigured(makeAi({ apiKey: '' }))).toBe(false);
    expect(isAIConfigured(makeAi({ apiKey: '   ' }))).toBe(false);
    expect(isAIConfigured(makeAi({ baseUrl: '' }))).toBe(false);
    expect(isAIConfigured(makeAi({ model: '' }))).toBe(false);
    expect(isAIConfigured(null)).toBe(false);
    expect(isAIConfigured(undefined)).toBe(false);
    // 本地服务允许空 Key
    expect(isAIConfigured(makeAi({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '' }))).toBe(true);
    expect(isAIConfigured(makeAi({ baseUrl: 'http://127.0.0.1:8788/v1', apiKey: '' }))).toBe(true);
    expect(isAIConfigured(makeAi({ baseUrl: 'http://0.0.0.0:9000/v1', apiKey: '' }))).toBe(true);
    expect(isAIConfigured(makeAi({ baseUrl: 'http://localhost:11434/v1', apiKey: '', enabled: false }))).toBe(false);
  });

  it('chatCompletionsUrl 规范化端点', () => {
    expect(chatCompletionsUrl('https://api.deepseek.com/v1')).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(chatCompletionsUrl('https://api.deepseek.com/v1/')).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(chatCompletionsUrl('https://api.deepseek.com/v1///')).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(chatCompletionsUrl('https://x.example/v1/chat/completions')).toBe('https://x.example/v1/chat/completions');
    expect(chatCompletionsUrl('https://x.example/v1/chat/completions/')).toBe('https://x.example/v1/chat/completions');
    expect(chatCompletionsUrl('  http://127.0.0.1:8788/v1  ')).toBe('http://127.0.0.1:8788/v1/chat/completions');
    expect(chatCompletionsUrl('')).toBe('');
  });

  it('chatCompletionsUrl 对 Command Code 预设地址得到官方端点', () => {
    expect(chatCompletionsUrl(getProvider('commandcode')!.baseUrl)).toBe(
      'https://api.commandcode.ai/provider/v1/chat/completions',
    );
    expect(chatCompletionsUrl(COMMAND_CODE_BASE_URL)).toBe('https://api.commandcode.ai/provider/v1/chat/completions');
    expect(chatCompletionsUrl(`${COMMAND_CODE_BASE_URL}/chat/completions`)).toBe(
      'https://api.commandcode.ai/provider/v1/chat/completions',
    );
    expect(chatCompletionsUrl(`${COMMAND_CODE_BASE_URL}/`)).toBe(
      'https://api.commandcode.ai/provider/v1/chat/completions',
    );
  });
});

// ---------------------------------------------------------------------------
// Command Code Provider（自定义会话 ID 请求头 + 套餐错误映射）
// ---------------------------------------------------------------------------

describe('Command Code 请求头与错误映射', () => {
  it('translateText 发往 api.commandcode.ai 时附带合法且每次新生成的 CommandCode-Session-Id', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('译文', 'deepseek/deepseek-v4.1-flash')));
    vi.stubGlobal('fetch', fetchMock);

    await expect(translateText(makeCommandCodeAi({ stream: false }), 'Hello')).resolves.toBe('译文');
    await expect(translateText(makeCommandCodeAi({ stream: false }), 'World')).resolves.toBe('译文');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const ids: string[] = [];
    for (const call of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) {
      const [url, init] = call;
      expect(url).toBe('https://api.commandcode.ai/provider/v1/chat/completions');
      const headers = init.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer sk-test-secret');
      expect(headers['Content-Type']).toBe('application/json');
      expectValidSessionId(headers['CommandCode-Session-Id']);
      ids.push(headers['CommandCode-Session-Id']);
    }
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('translateText 发往自定义的 api.commandcode.ai 完整端点 / 大写主机时同样附带会话 ID', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('ok')));
    vi.stubGlobal('fetch', fetchMock);
    await translateText(
      makeCommandCodeAi({ provider: 'custom', baseUrl: 'https://API.COMMANDCODE.AI/provider/v1/chat/completions', stream: false }),
      'Hi',
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://API.COMMANDCODE.AI/provider/v1/chat/completions');
    expectValidSessionId((init.headers as Record<string, string>)['CommandCode-Session-Id']);
  });

  it('translateText 流式请求同样附带会话 ID，且不影响 SSE 解析', async () => {
    const chunks = [sseEvent(chunkEvent('流式')), sseEvent(chunkEvent('译文')), 'data: [DONE]\n\n'];
    const fetchMock = vi.fn(async () => streamResponse(chunks));
    vi.stubGlobal('fetch', fetchMock);
    await expect(translateText(makeCommandCodeAi({ stream: true }), 'Hello')).resolves.toBe('流式译文');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expectValidSessionId((init.headers as Record<string, string>)['CommandCode-Session-Id']);
  });

  it('translateText 对其他服务商绝不添加 CommandCode-Session-Id', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('ok')));
    vi.stubGlobal('fetch', fetchMock);
    await translateText(makeAi({ stream: false }), 'Hello');
    await translateText(makeAi({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', stream: false }), 'Hello');
    await translateText(
      makeAi({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'qwen2.5:7b', stream: false }),
      'Hello',
    );
    await translateText(
      makeAi({ provider: 'custom', baseUrl: 'https://api.commandcode.ai.evil.example/provider/v1', stream: false }),
      'Hello',
    );
    for (const call of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) {
      const headers = call[1].headers as Record<string, string>;
      expect(headers['CommandCode-Session-Id']).toBeUndefined();
      expect(Object.keys(headers).some((k) => k.toLowerCase() === 'commandcode-session-id')).toBe(false);
    }
  });

  it('testAIConnection 发往 api.commandcode.ai 时附带合法会话 ID，发往 deepseek 时不附带', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('pong', 'deepseek/deepseek-v4.1-flash')));
    vi.stubGlobal('fetch', fetchMock);

    const ccResult = await testAIConnection(makeCommandCodeAi());
    expect(ccResult.ok).toBe(true);
    const [ccUrl, ccInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(ccUrl).toBe('https://api.commandcode.ai/provider/v1/chat/completions');
    const ccHeaders = ccInit.headers as Record<string, string>;
    expectValidSessionId(ccHeaders['CommandCode-Session-Id']);
    expect(ccHeaders.Authorization).toBe('Bearer sk-test-secret');

    const dsResult = await testAIConnection(makeAi());
    expect(dsResult.ok).toBe(true);
    const [, dsInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    const dsHeaders = dsInit.headers as Record<string, string>;
    expect(dsHeaders['CommandCode-Session-Id']).toBeUndefined();
    expect(dsHeaders.Authorization).toBe('Bearer sk-test-secret');
  });

  it('403 upgrade_required 映射为清晰的 Command Code 套餐提示（translateText 与 testAIConnection）', async () => {
    const body = JSON.stringify({
      error: { message: 'Provider API requires an upgraded plan', code: 'upgrade_required', type: 'upgrade_required' },
    });
    const message = describeHttpError(403, body);
    expect(message).toContain('Command Code');
    expect(message).toContain('upgrade_required');
    expect(message).toContain('403');
    expect(message).toContain('Provider API');
    expect(message).toContain('GOAT / Pro / Max / Team');
    expect(message).toContain('Go 套餐');
    // 其他 403 文案不回归
    expect(describeHttpError(403, '{"error":{"message":"forbidden model"}}')).toContain('没有访问权限（403）');
    expect(describeHttpError(403, '{"error":{"message":"forbidden model"}}')).toContain('forbidden model');
    expect(describeHttpError(403)).toContain('没有访问权限（403）');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 403 })));
    await expect(translateText(makeCommandCodeAi({ stream: false }), 'Hello')).rejects.toThrow(/upgrade_required.*GOAT \/ Pro \/ Max \/ Team/);
    const testResult = await testAIConnection(makeCommandCodeAi());
    expect(testResult.ok).toBe(false);
    expect(testResult.message).toContain('upgrade_required');
    expect(testResult.message).toContain('Go 套餐');
  });

  it('400 session_id_required 映射为缺少会话 ID 的提示，其他 400 文案不回归', () => {
    const message = describeHttpError(400, '{"error":{"message":"session_id_required","code":"session_id_required"}}');
    expect(message).toContain('缺少会话 ID');
    expect(message).toContain('400');
    expect(message).toContain('session_id_required');
    expect(message).toContain('CommandCode-Session-Id');
    expect(describeHttpError(400, '{"error":{"message":"model not found"}}')).toContain('请求参数有误（400）');
    expect(describeHttpError(400, '{"error":{"message":"model not found"}}')).toContain('model not found');
    expect(describeHttpError(400)).toContain('请求参数有误（400）');
  });
});

// ---------------------------------------------------------------------------
// 提示词
// ---------------------------------------------------------------------------

describe('buildTranslationMessages', () => {
  it('system 要求文学译者、只输出译文、不解释不加引号；user 含书名章节语言与原文', () => {
    const messages = buildTranslationMessages({
      text: 'The lantern was lit.',
      bookTitle: 'The Lantern Library',
      chapterTitle: 'The Lamp on the Quay',
      targetLanguage: '简体中文',
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
    const system = messages[0].content;
    expect(system).toContain('文学译者');
    expect(system).toContain('只输出译文');
    expect(system).toContain('不要解释');
    expect(system).toContain('不要加引号');
    expect(system).toContain('简体中文');
    expect(system).toContain('段落');
    expect(system).toContain('语气');
    expect(system).not.toContain('额外要求');

    const user = messages[1].content;
    expect(user).toContain('【书名】The Lantern Library');
    expect(user).toContain('【章节】The Lamp on the Quay');
    expect(user).toContain('【目标语言】简体中文');
    expect(user).toContain('【原文】\nThe lantern was lit.');
    expect(user).not.toContain('上文参考');
    expect(user).not.toContain('下文参考');
  });

  it('附带额外要求与可选上下文，并省略空字段', () => {
    const messages = buildTranslationMessages({
      text: '  Some text.  ',
      targetLanguage: 'English',
      customPrompt: '保留术语原文，语气克制',
      contextBefore: '上一段原文',
      contextAfter: '下一段原文',
    });
    expect(messages[0].content).toContain('额外要求：保留术语原文，语气克制');
    expect(messages[0].content).toContain('English');
    const user = messages[1].content;
    expect(user).toContain('上文参考');
    expect(user).toContain('上一段原文');
    expect(user).toContain('下文参考');
    expect(user).toContain('下一段原文');
    expect(user).toContain('Some text.');
    expect(user).not.toContain('【书名】');
    expect(user).not.toContain('【章节】');
    expect(user).not.toContain('  Some text.  ');
  });
});

// ---------------------------------------------------------------------------
// SSE 解析
// ---------------------------------------------------------------------------

describe('parseSSE / parseSSEData（纯函数）', () => {
  it('解析单个与多个完整事件，保留未完成尾部', () => {
    expect(parseSSE('data: {"a":1}\n\n')).toEqual({ events: ['{"a":1}'], rest: '' });
    const multi = parseSSE('data: one\n\ndata: two\n\ndata: thr');
    expect(multi.events).toEqual(['one', 'two']);
    expect(multi.rest).toBe('data: thr');
  });

  it('跨 chunk 切断的事件在拼接后完整解析', () => {
    const chunks = [
      'data: {"choices":[{"delta":{"con',
      'tent":"你"}}]}\n',
      '\ndata: {"choices":[{"delta":{"content":"好"}}]}\n\n',
      'data: [DO',
      'NE]\n\n',
    ];
    let buffer = '';
    const events: string[] = [];
    for (const chunk of chunks) {
      const parsed = parseSSE(buffer + chunk);
      buffer = parsed.rest;
      events.push(...parsed.events);
    }
    expect(events).toEqual([
      '{"choices":[{"delta":{"content":"你"}}]}',
      '{"choices":[{"delta":{"content":"好"}}]}',
      '[DONE]',
    ]);
    expect(buffer).toBe('');
  });

  it('兼容 CRLF、多行 data、无空格 data:、注释行与其他字段', () => {
    const input = ': keep-alive\r\n\r\nevent: message\r\ndata: line1\r\ndata:line2\r\nid: 7\r\n\r\ndata: [DONE]\r\n\r\n';
    expect(parseSSE(input)).toEqual({ events: ['line1\nline2', '[DONE]'], rest: '' });
  });

  it('流结束时用空行冲刷尾部事件', () => {
    const pending = parseSSE('data: tail-without-blank-line');
    expect(pending.events).toEqual([]);
    expect(pending.rest).toBe('data: tail-without-blank-line');
    expect(parseSSE(`${pending.rest}\n\n`).events).toEqual(['tail-without-blank-line']);
  });

  it('parseSSEData 提取 delta.content / message.content / 错误 / [DONE]', () => {
    expect(parseSSEData('[DONE]')).toEqual({ content: '', done: true });
    expect(parseSSEData('   ')).toEqual({ content: '', done: false });
    expect(parseSSEData('not json')).toEqual({ content: '', done: false });
    expect(parseSSEData(JSON.stringify(chunkEvent('译文')))).toEqual({ content: '译文', done: false });
    expect(parseSSEData(JSON.stringify(chunkEvent('')))).toEqual({ content: '', done: false });
    expect(parseSSEData(JSON.stringify(completion('整段译文')))).toEqual({ content: '整段译文', done: false });
    expect(
      parseSSEData(JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }] } }] })),
    ).toEqual({ content: 'AB', done: false });
    const err = parseSSEData(JSON.stringify({ error: { message: 'rate limited' } }));
    expect(err.error).toBe('rate limited');
    expect(err.content).toBe('');
    expect(parseSSEData(JSON.stringify({ error: 'plain error' })).error).toBe('plain error');
  });
});

// ---------------------------------------------------------------------------
// translateText
// ---------------------------------------------------------------------------

describe('translateText 非流式', () => {
  it('发送正确请求并返回 trim 后的译文', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(completion('  马罗比的灯火亮着。  ', 'deepseek-chat')),
    );
    vi.stubGlobal('fetch', fetchMock);

    const ai = makeAi({ stream: false, temperature: 0.3 });
    const result = await translateText(ai, '  The lantern was lit.  ', {
      bookTitle: 'The Lantern Library',
      chapterTitle: 'Chapter One',
      contextBefore: 'Before text',
      contextAfter: 'After text',
      targetLanguage: '简体中文',
    });

    expect(result).toBe('马罗比的灯火亮着。');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer sk-test-secret');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('deepseek-chat');
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0.3);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].content).toContain('【书名】The Lantern Library');
    expect(body.messages[1].content).toContain('【章节】Chapter One');
    expect(body.messages[1].content).toContain('Before text');
    expect(body.messages[1].content).toContain('After text');
    expect(body.messages[1].content).toContain('【原文】\nThe lantern was lit.');
  });

  it('本地服务不发送 Authorization 头', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('你好')));
    vi.stubGlobal('fetch', fetchMock);
    const ai = makeAi({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'qwen2.5:7b', stream: false });
    await expect(translateText(ai, 'Hello')).resolves.toBe('你好');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('流式请求遇到服务端 JSON 响应时自动降级解析', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(completion('直接返回的 JSON 译文')), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await translateText(makeAi({ stream: true }), 'Hello');
    expect(result).toBe('直接返回的 JSON 译文');
  });
});

describe('translateText 流式 SSE', () => {
  it('跨 chunk 累加 delta.content，onDelta 收到截至目前完整译文，返回 trim 结果', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"role":"assistant","content":""}}]}\n\n',
      'data: {"choices":[{"delta":{"con',
      'tent":"马罗比"}}]}\n\ndata: {"choices":[{"delta":{"content":"的灯火"}}]}\n\n',
      ': keep-alive\n\n',
      'data: {"choices":[{"delta":{"content":"亮着。"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ];
    const fetchMock = vi.fn(async () => streamResponse(chunks));
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const result = await translateText(makeAi({ stream: true }), 'The lantern was lit.', {
      onDelta: (full) => deltas.push(full),
    });

    expect(result).toBe('马罗比的灯火亮着。');
    expect(deltas).toEqual(['马罗比', '马罗比的灯火', '马罗比的灯火亮着。']);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.stream).toBe(true);
    expect((init.headers as Record<string, string>).Accept).toContain('text/event-stream');
  });

  it('尾部事件没有空行结尾也能被冲刷；没有 [DONE] 也能正常结束', async () => {
    const chunks = [
      sseEvent(chunkEvent('Hello ')),
      sseEvent(chunkEvent('world')),
      'data: {"choices":[{"delta":{"content":"!"},"finish_reason":null}]}', // 无结尾空行
    ];
    vi.stubGlobal('fetch', vi.fn(async () => streamResponse(chunks)));
    const deltas: string[] = [];
    const result = await translateText(makeAi(), 'x', { onDelta: (t) => deltas.push(t) });
    expect(result).toBe('Hello world!');
    expect(deltas).toEqual(['Hello ', 'Hello world', 'Hello world!']);
  });

  it('服务端在 stream:true 时返回普通 JSON 也能解析', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(completion('非流式兜底')), {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(translateText(makeAi({ stream: true }), 'x')).resolves.toBe('非流式兜底');
  });
});

describe('translateText 错误映射与取消', () => {
  it('401 / 404 / 429 / 500 转为可读中文', async () => {
    const cases: Array<[number, string, string[]]> = [
      [401, JSON.stringify({ error: { message: 'invalid api key' } }), ['401', 'API Key']],
      [404, JSON.stringify({ error: { message: 'model not found' } }), ['404', 'Base URL']],
      [429, JSON.stringify({ error: { message: 'quota exceeded' } }), ['429', '请求过于频繁']],
      [500, 'upstream exploded', ['500', '暂时不可用', 'upstream exploded']],
    ];
    for (const [status, body, parts] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': 'application/json' } })),
      );
      let caught: unknown;
      try {
        await translateText(makeAi({ stream: false }), 'Hello');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      for (const part of parts) expect((caught as Error).message).toContain(part);
    }
  });

  it('网络 / CORS 失败（fetch 抛 TypeError）转为可读中文', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(translateText(makeAi({ stream: false }), 'Hello')).rejects.toThrow(/无法连接到 AI 服务.*CORS/);
  });

  it('空译文、无法解析的响应与缺少配置都会抛错', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(completion('   '))));
    await expect(translateText(makeAi({ stream: false }), 'Hello')).rejects.toThrow('空译文');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>not json</html>', { status: 200 })));
    await expect(translateText(makeAi({ stream: false }), 'Hello')).rejects.toThrow('无法解析');

    await expect(translateText(makeAi({ baseUrl: '' }), 'Hello')).rejects.toThrow('Base URL');
    await expect(translateText(makeAi({ model: '' }), 'Hello')).rejects.toThrow('模型');
    await expect(translateText(makeAi({ apiKey: '' }), 'Hello')).rejects.toThrow('API Key');
    await expect(translateText(makeAi({ baseUrl: 'ftp://x' }), 'Hello')).rejects.toThrow('http:// 或 https://');
    // 空文本不发请求
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(translateText(makeAi(), '   ')).resolves.toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('已取消的 signal 直接抛出 AbortError 且不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();
    let caught: unknown;
    try {
      await translateText(makeAi(), 'Hello', { signal: controller.signal });
    } catch (err) {
      caught = err;
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(isAbortError(caught)).toBe(true);
    expect((caught as Error).name).toBe('AbortError');
  });

  it('请求进行中取消（fetch 以 AbortError 拒绝）映射为 AbortError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      }),
    );
    const controller = new AbortController();
    const promise = translateText(makeAi(), 'Hello', { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('流式读取中途取消映射为 AbortError', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          streamController.enqueue(encoder.encode(sseEvent(chunkEvent('第一段'))));
          init.signal?.addEventListener('abort', () => {
            streamController.error(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const deltas: string[] = [];
    const promise = translateText(makeAi(), 'Hello', {
      signal: controller.signal,
      onDelta: (full) => {
        deltas.push(full);
        controller.abort();
      },
    });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(deltas).toEqual(['第一段']);
  });
});

// ---------------------------------------------------------------------------
// testAIConnection 与错误描述
// ---------------------------------------------------------------------------

describe('testAIConnection', () => {
  it('成功时返回 ok / latencyMs / model / message，并发送 max_tokens 很小的非流式请求', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(completion('pong', 'deepseek-chat')));
    vi.stubGlobal('fetch', fetchMock);
    const result = await testAIConnection(makeAi());
    expect(result.ok).toBe(true);
    expect(result.model).toBe('deepseek-chat');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.message).toContain('连接成功');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.stream).toBe(false);
    expect(body.max_tokens).toBeLessThanOrEqual(16);
    expect(body.messages).toEqual([{ role: 'user', content: 'ping' }]);
  });

  it('失败时不抛异常，返回 ok:false 与可读信息', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })),
    );
    const unauthorized = await testAIConnection(makeAi());
    expect(unauthorized.ok).toBe(false);
    expect(unauthorized.message).toContain('401');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const network = await testAIConnection(makeAi());
    expect(network.ok).toBe(false);
    expect(network.message).toContain('CORS');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 200 })));
    const badJson = await testAIConnection(makeAi());
    expect(badJson.ok).toBe(false);
    expect(badJson.message).toContain('JSON');

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(completion(''))));
    const empty = await testAIConnection(makeAi());
    expect(empty.ok).toBe(false);
    expect(empty.message).toContain('没有返回内容');
  });

  it('配置不完整时直接返回 ok:false，不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await testAIConnection(makeAi({ baseUrl: '' }))).message).toContain('Base URL');
    expect((await testAIConnection(makeAi({ baseUrl: 'api.deepseek.com' }))).message).toContain('http:// 或 https://');
    expect((await testAIConnection(makeAi({ model: '' }))).message).toContain('模型');
    expect((await testAIConnection(makeAi({ apiKey: '' }))).message).toContain('API Key');
    expect(fetchMock).not.toHaveBeenCalled();
    // 本地服务空 Key 允许测试
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(completion('pong', 'qwen2.5:7b'))));
    const local = await testAIConnection(
      makeAi({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'qwen2.5:7b' }),
    );
    expect(local.ok).toBe(true);
    expect(local.model).toBe('qwen2.5:7b');
  });
});

describe('describeHttpError', () => {
  it('各类状态码都有可读中文说明', () => {
    expect(describeHttpError(400, '{"error":{"message":"bad model"}}')).toContain('bad model');
    expect(describeHttpError(401)).toContain('API Key');
    expect(describeHttpError(403)).toContain('没有访问权限');
    expect(describeHttpError(404)).toContain('Base URL');
    expect(describeHttpError(429)).toContain('请求过于频繁');
    expect(describeHttpError(503, 'Service Unavailable')).toContain('暂时不可用');
    expect(describeHttpError(503, 'Service Unavailable')).toContain('Service Unavailable');
    expect(describeHttpError(418)).toContain('418');
  });
});
