import type { SelectionAnnotation, SelectionHighlightColor, SelectionTextRange } from '../types';

/** 选区标注的纯数据工具：偏移裁剪、quote/context 构建、规范化与补丁。不依赖 DOM / React。 */

export const SELECTION_COLOR_OPTIONS: Array<{ id: SelectionHighlightColor; label: string; hex: string }> = [
  { id: 'yellow', label: '琥珀黄', hex: '#f2c14e' },
  { id: 'green', label: '鼠尾草绿', hex: '#7fa88a' },
  { id: 'blue', label: '雾蓝', hex: '#6f9cc4' },
  { id: 'pink', label: '玫瑰粉', hex: '#d98c9c' },
];

export const SELECTION_COLORS: SelectionHighlightColor[] = SELECTION_COLOR_OPTIONS.map((item) => item.id);
export const SELECTION_CONTEXT_CHARS = 48;

export interface SelectionDraft {
  ranges: SelectionTextRange[];
  quote: string;
  contextBefore: string;
  contextAfter: string;
}

/** 稳定的选区字段键：用于导入/旧数据库去重，不包含颜色和笔记。 */
export function selectionFieldKey(
  bookId: string,
  chapterIndex: number,
  ranges: SelectionTextRange[],
  quote: string,
): string {
  const normalizedRanges = ranges
    .map((range) => `${range.blockId}:${range.start}-${range.end}`)
    .join('|');
  return `${bookId}\u0000${chapterIndex}\u0000${normalizedRanges}\u0000${quote.trim()}`;
}

export function selectionNoteKey(annotation: SelectionAnnotation): string {
  return annotation.note?.trim() ?? '';
}

export function chooseSelectionPrimary(matches: SelectionAnnotation[]): SelectionAnnotation | undefined {
  return matches
    .slice()
    .sort((a, b) => {
      const aNote = selectionNoteKey(a) ? 0 : 1;
      const bNote = selectionNoteKey(b) ? 0 : 1;
      return aNote - bNote || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
    })[0];
}

export type SelectionTextLookup = (blockId: number) => string | undefined;

export function isSelectionColor(value: unknown): value is SelectionHighlightColor {
  return value === 'yellow' || value === 'green' || value === 'blue' || value === 'pink';
}

function toTextLookup(source: Map<number, string> | Record<number, string> | SelectionTextLookup): SelectionTextLookup {
  if (typeof source === 'function') return source;
  if (source instanceof Map) return (blockId) => source.get(blockId);
  const record = source as Record<number, string>;
  return (blockId) => record[blockId];
}

function compactContext(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * 规范化并合并选区 ranges：按 blockId 升序、裁剪到块文本长度、去掉首尾空白与空 range。
 * 首尾空白被裁掉后对应偏移随之调整，保证 quote 不含前导/尾随空白。
 */
export function normalizeSelectionRanges(
  ranges: SelectionTextRange[],
  textSource: Map<number, string> | Record<number, string> | SelectionTextLookup,
): SelectionTextRange[] {
  const textAt = toTextLookup(textSource);
  const byBlock = new Map<number, { start: number; end: number }>();
  for (const raw of ranges) {
    if (!raw || !Number.isInteger(raw.blockId) || raw.blockId < 0) continue;
    const text = textAt(raw.blockId);
    if (typeof text !== 'string' || text.length === 0) continue;
    const s = Number.isFinite(raw.start) ? Math.floor(raw.start) : 0;
    const e = Number.isFinite(raw.end) ? Math.floor(raw.end) : 0;
    const start = Math.max(0, Math.min(text.length, s));
    const end = Math.max(0, Math.min(text.length, e));
    if (end <= start) continue;
    const prev = byBlock.get(raw.blockId);
    if (prev) {
      prev.start = Math.min(prev.start, start);
      prev.end = Math.max(prev.end, end);
    } else {
      byBlock.set(raw.blockId, { start, end });
    }
  }
  const out: SelectionTextRange[] = [...byBlock.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([blockId, value]) => ({ blockId, start: value.start, end: value.end }));

  while (out.length > 0) {
    const first = out[0];
    const text = textAt(first.blockId) ?? '';
    while (first.start < first.end && /\s/.test(text[first.start])) first.start += 1;
    if (first.end <= first.start) {
      out.shift();
      continue;
    }
    break;
  }
  while (out.length > 0) {
    const last = out[out.length - 1];
    const text = textAt(last.blockId) ?? '';
    while (last.end > last.start && /\s/.test(text[last.end - 1])) last.end -= 1;
    if (last.end <= last.start) {
      out.pop();
      continue;
    }
    break;
  }
  return out.filter((range) => {
    const text = textAt(range.blockId) ?? '';
    return range.end > range.start && text.slice(range.start, range.end).trim().length > 0;
  });
}

/** 由规范化 ranges 生成 quote（块间以换行连接）与前后文（各最多 48 字符、空白折叠） */
export function buildSelectionDraft(
  ranges: SelectionTextRange[],
  textSource: Map<number, string> | Record<number, string> | SelectionTextLookup,
): SelectionDraft | null {
  const textAt = toTextLookup(textSource);
  const normalized = normalizeSelectionRanges(ranges, textAt);
  if (normalized.length === 0) return null;
  const parts = normalized.map((range) => (textAt(range.blockId) ?? '').slice(range.start, range.end));
  const quote = parts.join('\n');
  if (quote.trim().length === 0) return null;
  const first = normalized[0];
  const last = normalized[normalized.length - 1];
  const firstText = textAt(first.blockId) ?? '';
  const lastText = textAt(last.blockId) ?? '';
  const contextBefore = compactContext(firstText.slice(Math.max(0, first.start - SELECTION_CONTEXT_CHARS), first.start));
  const contextAfter = compactContext(lastText.slice(last.end, last.end + SELECTION_CONTEXT_CHARS));
  return { ranges: normalized, quote, contextBefore, contextAfter };
}

/** 某条选区标注在指定块内的有效 ranges（裁剪到当前块文本长度） */
export function rangesForBlock(annotation: SelectionAnnotation, blockId: number, textLength: number): SelectionTextRange[] {
  if (!annotation || !Array.isArray(annotation.ranges)) return [];
  const max = Math.max(0, Math.floor(textLength));
  const out: SelectionTextRange[] = [];
  for (const range of annotation.ranges) {
    if (!range || range.blockId !== blockId) continue;
    const start = Math.max(0, Math.min(max, Math.floor(range.start)));
    const end = Math.max(0, Math.min(max, Math.floor(range.end)));
    if (end > start) out.push({ blockId, start, end });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** 宽松解析单条记录（DB 读取 / 旧数据容错），非法返回 null */
export function normalizeSelectionAnnotation(raw: unknown, now: number = Date.now()): SelectionAnnotation | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = typeof src.id === 'string' ? src.id.trim() : '';
  const bookId = typeof src.bookId === 'string' ? src.bookId : '';
  const chapterIndex = typeof src.chapterIndex === 'number' && Number.isFinite(src.chapterIndex) ? Math.floor(src.chapterIndex) : -1;
  if (!id || !bookId || chapterIndex < 0 || !Array.isArray(src.ranges)) return null;
  const ranges: SelectionTextRange[] = [];
  for (const item of src.ranges) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const blockId = typeof r.blockId === 'number' && Number.isFinite(r.blockId) ? Math.floor(r.blockId) : -1;
    const start = typeof r.start === 'number' && Number.isFinite(r.start) ? Math.floor(r.start) : -1;
    const end = typeof r.end === 'number' && Number.isFinite(r.end) ? Math.floor(r.end) : -1;
    if (blockId < 0 || start < 0 || end <= start) continue;
    ranges.push({ blockId, start, end });
  }
  if (ranges.length === 0) return null;
  ranges.sort((a, b) => a.blockId - b.blockId || a.start - b.start);
  const quote = typeof src.quote === 'string' ? src.quote : '';
  const color = isSelectionColor(src.color) ? src.color : 'yellow';
  const noteRaw = typeof src.note === 'string' ? src.note.trim() : '';
  const createdAt = typeof src.createdAt === 'number' && Number.isFinite(src.createdAt) ? src.createdAt : now;
  const updatedAt = typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt) ? src.updatedAt : createdAt;
  const out: SelectionAnnotation = {
    id,
    bookId,
    chapterIndex,
    ranges,
    quote,
    contextBefore: typeof src.contextBefore === 'string' ? src.contextBefore.slice(0, SELECTION_CONTEXT_CHARS) : '',
    contextAfter: typeof src.contextAfter === 'string' ? src.contextAfter.slice(0, SELECTION_CONTEXT_CHARS) : '',
    color,
    createdAt,
    updatedAt,
  };
  if (noteRaw) out.note = noteRaw;
  return out;
}

/** 生成更新后的选区标注（用于改色 / 编辑笔记 / 删除笔记字段），不修改入参 */
export function patchSelectionAnnotation(
  prev: SelectionAnnotation,
  patch: { color?: SelectionHighlightColor; note?: string | null },
  now: number = Date.now(),
): SelectionAnnotation {
  const next: SelectionAnnotation = { ...prev, ranges: prev.ranges.map((r) => ({ ...r })), updatedAt: now };
  if (patch.color && isSelectionColor(patch.color)) next.color = patch.color;
  if (patch.note !== undefined) {
    const trimmed = typeof patch.note === 'string' ? patch.note.trim() : '';
    if (trimmed) next.note = trimmed;
    else delete next.note;
  }
  return next;
}

/** 判断一条选区标注是否属于某章 */
export function selectionBelongsTo(annotation: SelectionAnnotation, bookId: string, chapterIndex: number): boolean {
  return annotation.bookId === bookId && annotation.chapterIndex === chapterIndex;
}
