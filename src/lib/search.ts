import type { Chapter } from '../types';

export interface BookSearchResult {
  chapterIndex: number;
  chapterTitle: string;
  blockId: number;
  snippet: string;
  matchStart: number;
  matchLength: number;
}

const SNIPPET_BEFORE = 24;
const SNIPPET_AFTER = 48;

/** 书内搜索：对每个块做大小写不敏感的字面子串匹配，每块取首次命中，按章节 / 块顺序返回 */
export function searchBook(chapters: Chapter[], query: string, limit = 100): BookSearchResult[] {
  const needle = String(query ?? '').trim();
  if (!needle || !Array.isArray(chapters)) return [];
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 100;
  if (max === 0) return [];

  const needleLower = needle.toLowerCase();
  const results: BookSearchResult[] = [];

  for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex += 1) {
    const chapter = chapters[chapterIndex];
    if (!chapter) continue;
    for (const block of chapter.blocks ?? []) {
      const text = block.text || '';
      if (!text) continue;
      const index = text.toLowerCase().indexOf(needleLower);
      if (index < 0) continue;

      const start = Math.max(0, index - SNIPPET_BEFORE);
      const end = Math.min(text.length, index + needle.length + SNIPPET_AFTER);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < text.length ? '…' : '';
      results.push({
        chapterIndex,
        chapterTitle: chapter.title,
        blockId: block.id,
        snippet: `${prefix}${text.slice(start, end)}${suffix}`,
        matchStart: prefix.length + (index - start),
        matchLength: needle.length,
      });
      if (results.length >= max) return results;
    }
  }
  return results;
}
