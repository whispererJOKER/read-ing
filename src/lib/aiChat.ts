import {
  chatCompletionsUrl,
  createCommandCodeSessionId,
  describeHttpError,
  isAbortError,
  isCommandCodeBaseUrl,
  isLocalBaseUrl,
} from './ai';
import type { AIConfig, ChatMessage } from '../types';

const NETWORK_ERROR = '网络请求失败：请检查网络连接、Base URL 或服务商跨域设置后重试。';

function createAbortError(): Error {
  const err = new Error('请求已取消');
  err.name = 'AbortError';
  return err;
}

function validateChatRequest(ai: AIConfig | null | undefined): void {
  const baseUrl = (ai?.baseUrl || '').trim();
  const model = (ai?.model || '').trim();
  const apiKey = (ai?.apiKey || '').trim();
  if (!ai || !baseUrl) throw new Error('AI 尚未配置：请先在设置中填写 Base URL。');
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error('Base URL 格式不正确：需要以 http:// 或 https:// 开头。');
  if (!model) throw new Error('AI 尚未配置：请先选择或填写模型。');
  if (!apiKey && !isLocalBaseUrl(baseUrl)) {
    throw new Error('缺少 API Key：请在 AI 设置中填写密钥（本地服务可留空）。');
  }
}

export interface ChatCompletionOptions {
  signal?: AbortSignal;
}

/**
 * 最小化的单次 Chat Completions 请求（非流式 JSON）。
 * - 只发送 model / messages / stream；不发送 customPrompt、targetLanguage 等配置，
 *   也不发送书籍全文、书库或其他无关数据；
 * - API Key 仅放在 Authorization 请求头，不进入请求体、日志或错误信息；
 * - 不自动重试；取消时抛出 name === 'AbortError' 的错误。
 */
export async function requestChatCompletion(
  ai: AIConfig,
  messages: ChatMessage[],
  opts: ChatCompletionOptions = {},
): Promise<string> {
  validateChatRequest(ai);
  if (!Array.isArray(messages) || messages.length === 0) throw new Error('请求内容为空。');
  const { signal } = opts;
  if (signal?.aborted) throw createAbortError();

  const url = chatCompletionsUrl(ai.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const apiKey = (ai.apiKey || '').trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (isCommandCodeBaseUrl(ai.baseUrl)) headers['CommandCode-Session-Id'] = createCommandCodeSessionId();

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: (ai.model || '').trim(),
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        stream: false,
      }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    throw new Error(NETWORK_ERROR);
  }

  let raw = '';
  try {
    raw = await res.text();
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    throw new Error('读取 AI 响应失败，请重试。');
  }
  if (signal?.aborted) throw createAbortError();
  if (!res.ok) throw new Error(describeHttpError(res.status, raw));

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('AI 服务返回了无法解析的响应，请检查 Base URL 是否指向 OpenAI 兼容接口。');
  }
  const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  if (obj.error) throw new Error('AI 服务返回错误，请稍后重试。');
  const choices = obj.choices;
  const first = Array.isArray(choices) && choices.length > 0 ? (choices[0] as Record<string, unknown>) : undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  let content = '';
  const rawContent = message?.content ?? first?.text;
  if (typeof rawContent === 'string') content = rawContent;
  else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
          return String((part as Record<string, unknown>).text);
        }
        return '';
      })
      .join('');
  }
  const trimmed = content.trim();
  if (!trimmed) throw new Error('AI 返回了空内容，请重试或更换模型。');
  return trimmed;
}
