import { DEFAULT_AI_CONFIG } from './defaults';
import { stripHtml } from './words';
import { buildBatchTranslationMessages, parseBatchTranslationResponse, type BatchTranslationBatch } from './translationBatch';
import type {
  AIConfig,
  AIConnectionTestResult,
  AIProvider,
  ChatMessage,
  TranslateOptions,
  TranslationPromptInput,
} from '../types';

export { DEFAULT_AI_CONFIG };
export type {
  AIConfig,
  AIConnectionTestResult,
  AIProvider,
  ChatMessage,
  TranslateOptions,
  TranslationPromptInput,
} from '../types';

// ---------------------------------------------------------------------------
// 预设与常量
// ---------------------------------------------------------------------------

/** 服务商预设（全部走 OpenAI 兼容 /chat/completions 协议） */
export const AI_PROVIDERS: AIProvider[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    hint: '中文表现稳定，性价比高',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    hint: '通用能力强',
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
    hint: '阿里云百炼 OpenAI 兼容模式',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'kimi-latest'],
    hint: '长上下文',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-flash', 'glm-4-plus'],
    hint: 'GLM 系列模型',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    hint: '托管开源模型',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4o-mini', 'deepseek/deepseek-chat'],
    hint: '聚合多模型路由',
  },
  {
    id: 'ollama',
    name: 'Ollama（本地）',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen2.5:7b', 'llama3.1:8b'],
    local: true,
    hint: '本地运行，无需 API Key',
  },
  {
    id: 'commandcode',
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
    hint: 'GOAT / Pro / Max / Team 支持 Provider API；自动附带会话 ID；Claude 模型仅支持 Anthropic 协议（/v1/messages），请选其他模型',
  },
  {
    id: 'custom',
    name: '自定义',
    baseUrl: '',
    models: [],
    hint: '任意 OpenAI 兼容接口',
  },
];

/** 支持的目标语言 */
export const TARGET_LANGUAGES = [
  '简体中文',
  '繁體中文',
  'English',
  '日本語',
  '한국어',
  'Français',
  'Deutsch',
  'Español',
] as const;

/** 按 id 查找服务商预设 */
export function getProvider(id: string): AIProvider | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

/** baseUrl 是否指向本机（本机服务允许不填 API Key） */
export function isLocalBaseUrl(baseUrl: string): boolean {
  const raw = (baseUrl || '').trim();
  if (!raw) return false;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return LOCAL_HOSTS.has(host) || host.endsWith('.localhost');
  } catch {
    return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(\/|$)/i.test(raw);
  }
}

/** baseUrl 是否指向 Command Code Provider API（hostname === api.commandcode.ai） */
export function isCommandCodeBaseUrl(baseUrl: string): boolean {
  const raw = (baseUrl || '').trim();
  if (!raw) return false;
  try {
    return new URL(raw).hostname.toLowerCase() === 'api.commandcode.ai';
  } catch {
    return false;
  }
}

/** 生成 CommandCode-Session-Id：read-ing- 前缀 + UUID，保证可打印 ASCII 且 ≤256 字符 */
export function createCommandCodeSessionId(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  let id: string;
  if (c && typeof c.randomUUID === 'function') {
    id = c.randomUUID();
  } else {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  return `read-ing-${id.replace(/[^\x20-\x7e]/g, '').slice(0, 240)}`;
}

/**
 * AI 是否已可用：
 * enabled 且填写了 baseUrl、model，并且 apiKey 非空或 baseUrl 指向本机。
 */
export function isAIConfigured(ai: AIConfig | null | undefined): boolean {
  if (!ai) return false;
  const baseUrl = (ai.baseUrl || '').trim();
  const model = (ai.model || '').trim();
  const apiKey = (ai.apiKey || '').trim();
  if (!ai.enabled) return false;
  if (!baseUrl || !model) return false;
  return apiKey.length > 0 || isLocalBaseUrl(baseUrl);
}

/**
 * 计算 Chat Completions 端点：
 * 已以 /chat/completions 结尾则直接使用，否则去尾部斜杠后追加 /chat/completions。
 */
export function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

// ---------------------------------------------------------------------------
// 提示词
// ---------------------------------------------------------------------------

/**
 * 构造翻译消息（纯函数）。
 * system：文学译者、只输出译文、不解释不加引号、保留段落与语气（可附额外要求）；
 * user：书名 / 章节 / 目标语言 / 可选上下文 / 原文。
 */
export function buildTranslationMessages(input: TranslationPromptInput): ChatMessage[] {
  const target = (input.targetLanguage || '简体中文').trim() || '简体中文';
  const extra = (input.customPrompt || '').trim();

  const systemLines = [
    `你是一位优秀的文学译者。请把用户给出的原文翻译成${target}。`,
    '只输出译文：不要解释、不要加引号、不要复述原文，也不要添加“译文：”之类的前缀。',
    '保留原文的段落划分、语气、节奏与文体风格；人名、术语前后保持一致；原文中的 Markdown 式强调可转为对应的纯文本。',
  ];
  if (extra) systemLines.push(`额外要求：${extra}`);

  const sections: string[] = [];
  const bookTitle = (input.bookTitle || '').trim();
  const chapterTitle = (input.chapterTitle || '').trim();
  const before = (input.contextBefore || '').trim();
  const after = (input.contextAfter || '').trim();
  const text = (input.text || '').trim();

  if (bookTitle) sections.push(`【书名】${bookTitle}`);
  if (chapterTitle) sections.push(`【章节】${chapterTitle}`);
  sections.push(`【目标语言】${target}`);
  if (before) sections.push(`【上文参考（仅供理解，无需翻译）】\n${before}`);
  if (after) sections.push(`【下文参考（仅供理解，无需翻译）】\n${after}`);
  sections.push(`【原文】\n${text}`);

  return [
    { role: 'system', content: systemLines.join('\n') },
    { role: 'user', content: sections.join('\n\n') },
  ];
}

// ---------------------------------------------------------------------------
// SSE 解析（纯函数）
// ---------------------------------------------------------------------------

export interface SSEParseResult {
  /** 已完成的 SSE 事件的 data 负载（多行 data 以 \n 连接） */
  events: string[];
  /** 尚未遇到空行分隔符的残留文本 */
  rest: string;
}

/**
 * 解析 SSE 文本缓冲（纯函数）：
 * 传入「上次的 rest + 新到达的 chunk」，返回本次完整事件的 data 负载与新的 rest。
 * 事件以空行（\n\n 或 \r\n\r\n）分隔；只关心 data: 行；注释行（: 开头）与其他字段被忽略。
 * 流结束时可用 `parseSSE(rest + '\n\n')` 冲刷最后一个没有空行结尾的事件。
 */
export function parseSSE(buffer: string): SSEParseResult {
  const normalized = (buffer || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = normalized.split('\n\n');
  const rest = parts.pop() ?? '';
  const events: string[] = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    const dataLines: string[] = [];
    for (const line of part.split('\n')) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (dataLines.length > 0) events.push(dataLines.join('\n'));
  }
  return { events, rest };
}

export interface SSEDataResult {
  content: string;
  done: boolean;
  error?: string;
}

/**
 * 解析单条 SSE data 负载（纯函数）：
 * - `[DONE]` → done；
 * - JSON 中的 `choices[0].delta.content`（或 message.content / text）→ content；
 * - `error` 字段 → error；非 JSON / 无内容 → 空增量。
 */
export function parseSSEData(data: string): SSEDataResult {
  const trimmed = (data || '').trim();
  if (!trimmed) return { content: '', done: false };
  if (trimmed === '[DONE]') return { content: '', done: true };
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return { content: '', done: false };
  }
  if (!json || typeof json !== 'object') return { content: '', done: false };
  const obj = json as Record<string, unknown>;
  if (obj.error) {
    const errObj = obj.error;
    const message =
      typeof errObj === 'string'
        ? errObj
        : errObj && typeof errObj === 'object' && typeof (errObj as Record<string, unknown>).message === 'string'
          ? ((errObj as Record<string, unknown>).message as string)
          : 'AI 服务返回错误';
    return { content: '', done: false, error: message };
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const choice = choices[0] as Record<string, unknown>;
    const delta = choice.delta as Record<string, unknown> | undefined;
    const message = choice.message as Record<string, unknown> | undefined;
    const content = extractContent(delta?.content) || extractContent(message?.content) || extractContent(choice.text);
    return { content, done: false };
  }
  return { content: '', done: false };
}

/** 从 content 字段提取文本（兼容字符串与 [{type:'text', text:'...'}] 数组） */
function extractContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
          return (part as Record<string, unknown>).text as string;
        }
        return '';
      })
      .join('');
  }
  return '';
}

// ---------------------------------------------------------------------------
// 错误映射
// ---------------------------------------------------------------------------

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

function apiErrorDetail(bodyText: string): string {
  const text = (bodyText || '').trim();
  if (!text) return '';
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    const err = json.error;
    let msg: unknown = undefined;
    if (typeof err === 'string') msg = err;
    else if (err && typeof err === 'object') msg = (err as Record<string, unknown>).message ?? (err as Record<string, unknown>).code;
    if (msg === undefined) msg = json.message ?? json.detail;
    if (typeof msg === 'string' && msg.trim()) return truncate(msg.trim().replace(/\s+/g, ' '), 200);
  } catch {
    // 非 JSON，继续按文本处理
  }
  if (/<[a-z][\s\S]*>/i.test(text)) {
    const plain = stripHtml(text);
    return truncate(plain, 160);
  }
  return truncate(text.replace(/\s+/g, ' '), 200);
}

/** 将 HTTP 状态码与响应体转为可读中文错误 */
export function describeHttpError(status: number, bodyText = ''): string {
  const detail = apiErrorDetail(bodyText);
  switch (status) {
    case 400:
      if (/session_id_required/i.test(bodyText)) {
        return '缺少会话 ID（400 session_id_required）：Command Code 需要 CommandCode-Session-Id 请求头，请更新到最新版本后重试。';
      }
      return `请求参数有误（400）${detail ? `：${detail}` : '，请检查模型名称与 Base URL。'}`;
    case 401:
      return '认证失败（401）：API Key 无效、已过期或未正确填写，请检查密钥。';
    case 403:
      if (/upgrade_required/i.test(bodyText)) {
        return 'Command Code 当前套餐不支持 Provider API（403 upgrade_required）：需要 GOAT / Pro / Max / Team 或按量付费，Go 套餐仅限 Command Code 内使用。';
      }
      return `没有访问权限（403）${detail ? `：${detail}` : '：请检查该 API Key 是否有权使用所选模型。'}`;
    case 404:
      return '接口地址不存在（404）：请检查 Base URL 是否为 OpenAI 兼容地址（通常以 /v1 结尾）以及模型名称是否正确。';
    case 429:
      return `请求过于频繁或额度不足（429）${detail ? `：${detail}` : '，请稍后重试并检查账户余额。'}`;
    default:
      if (status >= 500) {
        return `AI 服务暂时不可用（${status}）${detail ? `：${detail}` : '，请稍后重试。'}`;
      }
      return `翻译请求失败（${status}）${detail ? `：${detail}` : '。'}`;
  }
}

const NETWORK_ERROR_MESSAGE =
  '无法连接到 AI 服务：请检查 Base URL 与网络连接，并确认该接口允许浏览器跨域访问（CORS）。';

function createAbortError(): Error {
  const err = new Error('已取消翻译');
  err.name = 'AbortError';
  return err;
}

/** 判断错误是否为取消（AbortSignal / AbortError） */
export function isAbortError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

function validateForRequest(ai: AIConfig | null | undefined): void {
  const baseUrl = (ai?.baseUrl || '').trim();
  const model = (ai?.model || '').trim();
  const apiKey = (ai?.apiKey || '').trim();
  if (!ai || !baseUrl) throw new Error('AI 翻译尚未配置：请先填写 Base URL。');
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error('Base URL 格式不正确：需以 http:// 或 https:// 开头。');
  if (!model) throw new Error('AI 翻译尚未配置：请先选择或填写模型。');
  if (!apiKey && !isLocalBaseUrl(baseUrl)) {
    throw new Error('缺少 API Key：请在 AI 翻译设置中填写密钥（本地服务可留空）。');
  }
}

// ---------------------------------------------------------------------------
// 翻译
// ---------------------------------------------------------------------------

/**
 * 翻译一段文本。
 * - 支持流式 SSE（ai.stream !== false）与非流式；
 * - 流式时每次增量回调 onDelta(截至目前完整译文)；
 * - 支持 AbortSignal：取消时抛出 name === 'AbortError' 的错误；
 * - 401 / 404 / 429 / 网络 / CORS 等错误转为可读中文；
 * - 返回 trim 后的译文；空译文抛错。
 */
export async function translateText(ai: AIConfig, text: string, opts: TranslateOptions = {}): Promise<string> {
  validateForRequest(ai);
  const source = (text || '').trim();
  if (!source) return '';

  const targetLanguage = (opts.targetLanguage || ai.targetLanguage || '简体中文').trim() || '简体中文';
  const messages = buildTranslationMessages({
    text: source,
    bookTitle: opts.bookTitle,
    chapterTitle: opts.chapterTitle,
    targetLanguage,
    customPrompt: opts.customPrompt !== undefined ? opts.customPrompt : ai.customPrompt,
    contextBefore: opts.contextBefore,
    contextAfter: opts.contextAfter,
  });

  const useStream = ai.stream !== false;
  const url = chatCompletionsUrl(ai.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
  };
  const apiKey = (ai.apiKey || '').trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (isCommandCodeBaseUrl(ai.baseUrl)) headers['CommandCode-Session-Id'] = createCommandCodeSessionId();

  const rawTemp = typeof ai.temperature === 'number' && Number.isFinite(ai.temperature) ? ai.temperature : 0.2;
  const temperature = Math.min(2, Math.max(0, rawTemp));
  const payload = {
    model: (ai.model || '').trim(),
    messages,
    temperature,
    stream: useStream,
  };

  const { signal } = opts;
  if (signal?.aborted) throw createAbortError();

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    throw new Error(NETWORK_ERROR_MESSAGE);
  }

  if (!res.ok) {
    let detail = '';
    try {
      detail = await res.text();
    } catch {
      detail = '';
    }
    throw new Error(describeHttpError(res.status, detail));
  }

  const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
  const parseJsonCompletion = (raw: string): string => {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error('AI 服务返回了无法解析的响应，请检查 Base URL 是否指向 OpenAI 兼容接口。');
    }
    const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    if (obj.error) {
      const msg = apiErrorDetail(raw) || 'AI 服务返回错误';
      throw new Error(`AI 服务返回错误：${msg}`);
    }
    const choices = obj.choices;
    const first = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const content = extractContent(message?.content) || extractContent(first?.text);
    const trimmed = content.trim();
    if (!trimmed) throw new Error('AI 返回了空译文，请重试或更换模型。');
    return trimmed;
  };

  // 服务端忽略 stream 参数、直接返回 JSON 的情况
  if (!useStream || (contentType.includes('application/json') && !contentType.includes('text/event-stream'))) {
    const raw = await res.text();
    if (signal?.aborted) throw createAbortError();
    return parseJsonCompletion(raw);
  }

  const reader = res.body?.getReader?.();
  if (!reader) {
    // 环境不支持流式读取：整段读取后再解析
    const raw = await res.text();
    return consumeSSEText(raw, opts);
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let full = '';
  let rawAll = '';
  let finished = false;

  try {
    while (!finished) {
      if (signal?.aborted) throw createAbortError();
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
      rawAll += chunk;
      const parsed = parseSSE(buffer + chunk);
      buffer = parsed.rest;
      for (const data of parsed.events) {
        const step = parseSSEData(data);
        if (step.error) throw new Error(`AI 服务返回错误：${truncate(step.error, 200)}`);
        if (step.done) {
          finished = true;
          break;
        }
        if (step.content) {
          full += step.content;
          opts.onDelta?.(full);
        }
      }
    }
    if (signal?.aborted) throw createAbortError();

    if (!finished) {
      const restOfDecode = decoder.decode();
      if (restOfDecode) rawAll += restOfDecode;
      const tail = parseSSE(buffer + restOfDecode + '\n\n');
      for (const data of tail.events) {
        const step = parseSSEData(data);
        if (step.error) throw new Error(`AI 服务返回错误：${truncate(step.error, 200)}`);
        if (step.done) break;
        if (step.content) {
          full += step.content;
          opts.onDelta?.(full);
        }
      }
    }
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    if (err instanceof Error) throw err;
    throw new Error('读取流式响应失败，请重试。');
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  if (!full.trim() && rawAll.trim()) {
    // 有些兼容接口在 stream:true 时仍返回普通 JSON
    const rawTrimmed = rawAll.trim();
    if (rawTrimmed.startsWith('{')) {
      return parseJsonCompletion(rawTrimmed);
    }
  }
  const result = full.trim();
  if (!result) throw new Error('AI 返回了空译文，请重试或更换模型。');
  return result;
}

export interface BatchTranslateOptions {
  targetLanguage?: string;
  customPrompt?: string;
  bookTitle?: string;
  chapterTitle?: string;
  signal?: AbortSignal;
}

/** 批量翻译：复用同一 OpenAI 兼容端点，非流式 JSON 输出；响应经 ID 齐全/唯一/顺序校验后返回 */
export async function translateBatchItems(
  ai: AIConfig,
  batch: BatchTranslationBatch,
  opts: BatchTranslateOptions = {},
): Promise<Map<string, string>> {
  validateForRequest(ai);
  if (!batch || batch.items.length === 0) return new Map();
  const messages = buildBatchTranslationMessages(ai, batch, opts);
  const url = chatCompletionsUrl(ai.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const apiKey = (ai.apiKey || '').trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (isCommandCodeBaseUrl(ai.baseUrl)) headers['CommandCode-Session-Id'] = createCommandCodeSessionId();
  const rawTemp = typeof ai.temperature === 'number' && Number.isFinite(ai.temperature) ? ai.temperature : 0.2;
  const temperature = Math.min(2, Math.max(0, rawTemp));
  const { signal } = opts;
  if (signal?.aborted) throw createAbortError();
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: (ai.model || '').trim(),
        messages,
        temperature,
        stream: false,
      }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    throw new Error(NETWORK_ERROR_MESSAGE);
  }
  let raw = '';
  try {
    raw = await res.text();
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    throw new Error('读取批量翻译响应失败，请重试。');
  }
  if (signal?.aborted) throw createAbortError();
  if (!res.ok) throw new Error(describeHttpError(res.status, raw));
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('AI 服务返回了无法解析的批量翻译响应。');
  }
  const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  if (obj.error) throw new Error(`AI 服务返回错误：${apiErrorDetail(raw) || 'AI 服务返回错误'}`);
  const choices = obj.choices;
  const first = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  const content = (extractContent(message?.content) || extractContent(first?.text)).trim();
  if (!content) throw new Error('AI 返回了空译文，请重试或更换模型。');
  return parseBatchTranslationResponse(content, batch.items.map((item) => item.id));
}

/** 将整段 SSE 文本解析为译文（非 ReadableStream 环境的兜底） */
function consumeSSEText(raw: string, opts: TranslateOptions): string {
  const trimmedRaw = raw.trim();
  if (trimmedRaw.startsWith('{')) {
    // 非流式 JSON 兜底
    let json: unknown;
    try {
      json = JSON.parse(trimmedRaw);
    } catch {
      throw new Error('AI 服务返回了无法解析的响应，请检查 Base URL 是否指向 OpenAI 兼容接口。');
    }
    const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    if (obj.error) throw new Error(`AI 服务返回错误：${apiErrorDetail(trimmedRaw) || 'AI 服务返回错误'}`);
    const choices = obj.choices;
    const first = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const content = (extractContent(message?.content) || extractContent(first?.text)).trim();
    if (!content) throw new Error('AI 返回了空译文，请重试或更换模型。');
    opts.onDelta?.(content);
    return content;
  }
  const { events } = parseSSE(`${raw}\n\n`);
  let full = '';
  for (const data of events) {
    const step = parseSSEData(data);
    if (step.error) throw new Error(`AI 服务返回错误：${truncate(step.error, 200)}`);
    if (step.done) break;
    if (step.content) {
      full += step.content;
      opts.onDelta?.(full);
    }
  }
  const result = full.trim();
  if (!result) throw new Error('AI 返回了空译文，请重试或更换模型。');
  return result;
}

// ---------------------------------------------------------------------------
// 连接测试
// ---------------------------------------------------------------------------

/** 测试 AI 连接：发送一条极短请求（max_tokens 8）。永不抛异常。 */
export async function testAIConnection(ai: AIConfig): Promise<AIConnectionTestResult> {
  const started = Date.now();
  try {
    const baseUrl = (ai?.baseUrl || '').trim();
    const model = (ai?.model || '').trim();
    const apiKey = (ai?.apiKey || '').trim();
    if (!baseUrl) return { ok: false, latencyMs: 0, message: '请先填写 Base URL。' };
    if (!/^https?:\/\//i.test(baseUrl)) {
      return { ok: false, latencyMs: 0, message: 'Base URL 格式不正确：需以 http:// 或 https:// 开头。' };
    }
    if (!model) return { ok: false, latencyMs: 0, message: '请先选择或填写模型。' };
    if (!apiKey && !isLocalBaseUrl(baseUrl)) {
      return { ok: false, latencyMs: 0, message: '请先填写 API Key（本地服务可留空）。' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (isCommandCodeBaseUrl(baseUrl)) headers['CommandCode-Session-Id'] = createCommandCodeSessionId();

    let res: Response;
    let raw = '';
    try {
      res = await fetch(chatCompletionsUrl(baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 8,
          temperature: 0,
          stream: false,
        }),
        signal: controller.signal,
      });
      // 读取响应体也受同一个 15 秒超时保护（服务器挂起不返回 body 时不会永久等待）
      raw = await res.text();
    } catch (err) {
      const latencyMs = Date.now() - started;
      const name = (err as { name?: string } | null)?.name;
      if (name === 'AbortError' || name === 'TimeoutError') {
        return { ok: false, latencyMs, message: '连接超时：接口在 15 秒内没有响应，请检查网络或 Base URL。' };
      }
      return { ok: false, latencyMs, message: NETWORK_ERROR_MESSAGE };
    } finally {
      clearTimeout(timer);
    }

    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return { ok: false, latencyMs, message: describeHttpError(res.status, raw) };
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, latencyMs, message: '接口有响应，但返回的不是有效的 JSON，请确认 Base URL 指向 OpenAI 兼容接口。' };
    }
    const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    if (obj.error) {
      const msg = apiErrorDetail(raw) || 'AI 服务返回错误';
      return { ok: false, latencyMs, message: `连接失败：${msg}` };
    }
    const choices = obj.choices;
    const first = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const reply = (extractContent(message?.content) || extractContent(first?.text)).trim();
    const resultModel = typeof obj.model === 'string' && obj.model ? obj.model : model;
    if (!reply) {
      return { ok: false, latencyMs, message: '接口已响应，但模型没有返回内容，请检查模型名称是否正确。', model: resultModel };
    }
    return { ok: true, latencyMs, message: `连接成功（${latencyMs} ms）`, model: resultModel };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: err instanceof Error && err.message ? err.message : '连接测试失败，请稍后重试。',
    };
  }
}
