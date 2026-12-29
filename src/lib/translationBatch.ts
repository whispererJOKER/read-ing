import type { AIConfig, Block, Book, ChatMessage } from '../types';

export const FORWARD_PRETRANSLATION_DEFAULT_CHARS = 600;
export const FORWARD_PRETRANSLATION_MIN_CHARS = 100;
export const FORWARD_PRETRANSLATION_MAX_CHARS = 5000;

export interface ForwardWindowItem {
  chapterIndex: number;
  chapterTitle: string;
  blockId: number;
  text: string;
  charCount: number;
}

export interface ForwardWindowPlan {
  items: ForwardWindowItem[];
  totalChars: number;
  truncated: boolean;
  /** 首个可翻译段落本身就超过窗口上限 */
  firstOversize: boolean;
}

function translatableBlock(block: Block): boolean {
  if (!block) return false;
  if (block.type === 'image' || block.type === 'divider' || block.type === 'code') return false;
  return (block.text || '').trim().length > 0;
}

/** 按阅读顺序从当前锚点向后取整段，累计原文字符数不超过 windowChars（100–5000，默认 600） */
export function planForwardWindow(
  book: Book,
  opts: { startChapterIndex: number; startBlockId?: number; windowChars: number },
): ForwardWindowPlan {
  const windowChars = Math.min(
    FORWARD_PRETRANSLATION_MAX_CHARS,
    Math.max(1, Math.floor(Number(opts.windowChars) || FORWARD_PRETRANSLATION_DEFAULT_CHARS)),
  );
  const items: ForwardWindowItem[] = [];
  let totalChars = 0;
  let truncated = false;
  let firstOversize = false;
  const startChapter = Math.min(book.chapters.length - 1, Math.max(0, opts.startChapterIndex));
  for (let ch = startChapter; ch < book.chapters.length; ch += 1) {
    const chapter = book.chapters[ch];
    let startIdx = 0;
    if (ch === startChapter && opts.startBlockId !== undefined) {
      const idx = chapter.blocks.findIndex((b) => b.id >= (opts.startBlockId as number));
      if (idx >= 0) startIdx = idx;
    }
    for (let bi = startIdx; bi < chapter.blocks.length; bi += 1) {
      const block = chapter.blocks[bi];
      if (!translatableBlock(block)) continue;
      const text = block.text.trim();
      const len = text.length;
      if (len > windowChars) {
        if (items.length === 0) firstOversize = true;
        truncated = true;
        return { items, totalChars, truncated, firstOversize };
      }
      if (totalChars + len > windowChars) {
        truncated = true;
        return { items, totalChars, truncated, firstOversize };
      }
      items.push({
        chapterIndex: ch,
        chapterTitle: chapter.title,
        blockId: block.id,
        text,
        charCount: len,
      });
      totalChars += len;
    }
  }
  return { items, totalChars, truncated, firstOversize };
}

/** 保守 token 估算：CJK 按 ~1.1，拉丁按 ~0.3 字符/token，附固定开销 */
export function estimateTokens(text: string): number {
  const value = String(text ?? '');
  if (!value) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of value) {
    if (/[\u2e80-\u9fff\uac00-\ud7af\u3040-\u30ff\uf900-\ufaff]/u.test(ch)) cjk += 1;
    else if (!/\s/.test(ch)) other += 1;
  }
  return Math.max(1, Math.ceil(cjk * 1.1 + other * 0.3 + 1));
}

/** 已知模型上下文上限的保守估计；未知模型按 8K 处理，避免整章超上下文 */
export function resolveModelContextTokens(model: string | undefined): number {
  const m = String(model ?? '').toLowerCase();
  if (!m) return 8192;
  if (/moonshot-v1-8k/.test(m)) return 8192;
  if (/deepseek/.test(m)) return 64000;
  if (/gpt-4o|gpt-4\.1|gpt-5|o3|o4/.test(m)) return 128000;
  if (/qwen|qwq/.test(m)) return 32000;
  if (/kimi|moonshot/.test(m)) return 128000;
  if (/glm/.test(m)) return 128000;
  if (/claude|gemini/.test(m)) return 128000;
  if (/llama|qwen2\.5|qwen3|mistral/.test(m)) return 32000;
  return 8192;
}

/** 批量输入预算：留出输出与系统提示余量，单批最多 3000 token，永不超过模型上下文的 35% */
export function batchInputTokenBudget(model: string | undefined): number {
  const context = resolveModelContextTokens(model);
  return Math.max(220, Math.min(3000, Math.floor(context * 0.35)));
}

export interface BatchTranslationBatch {
  items: Array<{ id: string; sourceKey: string; chapterIndex: number; blockId: number; text: string; part: number; parts: number }>;
  inputTokens: number;
}

export interface BatchTranslationRequestItem {
  chapterIndex: number;
  blockId: number;
  text: string;
}

const BATCH_PROMPT_OVERHEAD = 160;
const BATCH_ITEM_OVERHEAD = 24;

function splitTextToBudget(text: string, maxTokens: number): string[] {
  const budget = Math.max(40, maxTokens);
  if (estimateTokens(text) <= budget) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    if (estimateTokens(rest) <= budget) {
      chunks.push(rest);
      break;
    }
    let lo = 1;
    let hi = rest.length;
    let best = 1;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (estimateTokens(rest.slice(0, mid)) <= budget) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    let cut = best;
    const slice = rest.slice(0, cut);
    const breakAt = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(' '), slice.lastIndexOf('。'), slice.lastIndexOf('，'));
    if (breakAt > Math.floor(cut * 0.6)) cut = breakAt + 1;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return chunks;
}

/**
 * 按模型 token 预算分批；不越上下文。超长单段会拆成多个 part（id 加 #序号），
 * 响应校验按批次顺序核对全部 id，全齐后才允许写回缓存。
 */
export function planBatchRequests(
  items: BatchTranslationRequestItem[],
  opts: { model?: string; targetLanguage?: string; customPrompt?: string } = {},
): BatchTranslationBatch[] {
  const budget = batchInputTokenBudget(opts.model);
  const maxItemTokens = Math.max(80, budget - BATCH_PROMPT_OVERHEAD - BATCH_ITEM_OVERHEAD - 48);
  const batches: BatchTranslationBatch[] = [];
  let current: BatchTranslationBatch | null = null;
  const flush = () => {
    if (current && current.items.length > 0) batches.push(current);
    current = null;
  };
  for (const source of items) {
    const text = String(source.text ?? '').trim();
    if (!text) continue;
    const chunks = splitTextToBudget(text, maxItemTokens);
    const sourceKey = `${source.chapterIndex}:${source.blockId}`;
    const parts = chunks.length;
    chunks.forEach((chunk, part) => {
      const id = parts > 1 ? `${sourceKey}#${part}` : sourceKey;
      const itemTokens = estimateTokens(chunk) + BATCH_ITEM_OVERHEAD;
      if (!current || current.inputTokens + itemTokens > budget - BATCH_PROMPT_OVERHEAD) {
        flush();
        current = { items: [], inputTokens: BATCH_PROMPT_OVERHEAD };
      }
      current!.items.push({
        id,
        sourceKey,
        chapterIndex: source.chapterIndex,
        blockId: source.blockId,
        text: chunk,
        part,
        parts,
      });
      current!.inputTokens += itemTokens;
    });
  }
  flush();
  return batches;
}

export function buildBatchTranslationMessages(
  ai: AIConfig,
  batch: BatchTranslationBatch,
  opts: { targetLanguage?: string; customPrompt?: string; bookTitle?: string; chapterTitle?: string } = {},
): ChatMessage[] {
  const target = (opts.targetLanguage || ai.targetLanguage || '简体中文').trim() || '简体中文';
  const extra = (opts.customPrompt ?? ai.customPrompt ?? '').trim();
  const system = [
    `你是专业文学翻译引擎。请把输入 JSON 中 items 的每一项翻译成${target}，并严格只输出合法 JSON。`,
    '输出格式必须为 {"translations":[{"id":"<与输入完全相同的 id>","text":"<译文>"}]}。',
    '必须包含输入中的每一个 id，且每个 id 恰好出现一次、顺序与输入完全一致；不要输出 Markdown 代码块、解释或多余字段。',
    '保留原文语气与段落换行；术语前后一致。',
    extra ? `额外要求：${extra}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const userPayload = {
    bookTitle: opts.bookTitle || '',
    chapterTitle: opts.chapterTitle || '',
    targetLanguage: target,
    items: batch.items.map((item) => ({ id: item.id, text: item.text })),
  };
  return [
    { role: 'system', content: system },
    { role: 'user', content: `【批量翻译】\n${JSON.stringify(userPayload)}` },
  ];
}

/** 严格校验批量响应：ID 齐全、唯一、顺序一致、译文非空；否则抛错由调用方回退逐段翻译 */
export function parseBatchTranslationResponse(content: string, expectedIds: string[]): Map<string, string> {
  let raw = String(content ?? '').trim();
  if (!raw) throw new Error('批量翻译返回空响应');
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        json = JSON.parse(raw.slice(start, end + 1));
      } catch {
        throw new Error('批量翻译响应不是有效 JSON');
      }
    } else {
      throw new Error('批量翻译响应不是有效 JSON');
    }
  }
  const list = Array.isArray(json)
    ? json
    : json && typeof json === 'object' && Array.isArray((json as { translations?: unknown }).translations)
      ? (json as { translations: unknown[] }).translations
      : null;
  if (!list) throw new Error('批量翻译响应缺少 translations 数组');
  if (list.length !== expectedIds.length) {
    throw new Error(`批量翻译条目数量不匹配（期望 ${expectedIds.length}，收到 ${list.length}）`);
  }
  const out = new Map<string, string>();
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') throw new Error('批量翻译条目格式无效');
    const id = (item as { id?: unknown }).id;
    const text = (item as { text?: unknown }).text;
    if (typeof id !== 'string' || typeof text !== 'string') throw new Error('批量翻译条目缺少 id 或 text');
    if (id !== expectedIds[i]) throw new Error(`批量翻译 ID 顺序/内容不一致（位置 ${i + 1}，期望 ${expectedIds[i]}，收到 ${id}）`);
    if (out.has(id)) throw new Error(`批量翻译 ID 重复：${id}`);
    const trimmed = text.trim();
    if (!trimmed) throw new Error(`批量翻译 ID ${id} 的译文为空`);
    out.set(id, trimmed);
  }
  return out;
}

export function computeRetryDelay(attempt: number, baseMs = 300, maxMs = 2400): number {
  const power = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, Math.max(0, baseMs) * 2 ** power);
}

export function isRetryableTranslationError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  if (/401|403|404|缺少 API Key|尚未配置|Base URL 格式/.test(message)) return false;
  return /429|5\d\d|暂时不可用|无法连接|超时|网络|空译文|读取流式|批量翻译条目数量不匹配|批量翻译响应/.test(message);
}

export function isFatalConfigError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /401|403|缺少 API Key|尚未配置|Base URL 格式/.test(message);
}
