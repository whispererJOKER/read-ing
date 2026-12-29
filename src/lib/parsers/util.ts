import type { BookFormat, BookLanguage, Chapter, ParsedBook } from '../../types';
import { detectLanguage } from '../words';

/** 由文件名得到书名：去目录、去扩展名、下划线转空格 */
export function titleFromFileName(fileName: string): string {
  const base = String(fileName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base;
}

/** 由标题生成 0–7 的封面样式（FNV-1a 哈希） */
export function coverStyleFromTitle(title: string): number {
  let hash = 0x811c9dc5;
  const text = String(title || 'readest');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 8;
}

/** 章节列表的总字词数 */
export function totalWordsOf(chapters: Chapter[]): number {
  let total = 0;
  for (const chapter of chapters) total += chapter.wordCount;
  return total;
}

/** 拼接若干章节的正文样本（用于语言检测，限制长度避免超大书耗时） */
export function chaptersSampleText(chapters: Chapter[], maxChars = 24_000): string {
  const parts: string[] = [];
  let length = 0;
  outer: for (const chapter of chapters) {
    for (const block of chapter.blocks) {
      if (!block.text) continue;
      parts.push(block.text);
      length += block.text.length;
      if (length >= maxChars) break outer;
    }
  }
  return parts.join('\n');
}

export interface ParsedBookInput {
  title: string;
  author?: string;
  description?: string;
  language?: BookLanguage;
  format: BookFormat;
  coverUrl?: string;
  chapters: Chapter[];
  pageCount?: number;
  sourceFileName?: string;
}

/** 组装 ParsedBook：计算总字词数，语言缺省时按正文自动检测 */
export function finalizeParsedBook(input: ParsedBookInput): ParsedBook {
  const chapters = input.chapters;
  const totalWords = totalWordsOf(chapters);
  const language = input.language ?? detectLanguage(chaptersSampleText(chapters));
  const book: ParsedBook = {
    title: (input.title || '').trim() || '未命名文档',
    author: (input.author || '').trim(),
    description: (input.description || '').trim(),
    language,
    format: input.format,
    chapters,
    totalWords,
  };
  if (input.coverUrl) book.coverUrl = input.coverUrl;
  if (input.pageCount !== undefined) book.pageCount = input.pageCount;
  if (input.sourceFileName) book.sourceFileName = input.sourceFileName;
  return book;
}
