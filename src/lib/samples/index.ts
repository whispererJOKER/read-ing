import type { Book } from '../../types';
import { buildSampleBook } from './helpers';
import { lanternLibraryChapters, lanternLibraryMeta } from './lanternLibrary';
import { paperStarsChapters, paperStarsMeta } from './paperStars';
import { slowReadingChapters, slowReadingMeta } from './slowReading';

export { makeChapter, quote, buildSampleBook } from './helpers';
export type { SampleBlockInput, SampleBookInput } from './helpers';
export { LANTERN_OPENING_SENTENCES } from './lanternLibrary';

/** 三本内置示例书的固定 id */
export const SAMPLE_BOOK_IDS = ['sample-slow-reading', 'sample-lantern-library', 'sample-paper-stars'] as const;

function clone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // fall through
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * 返回三本原创示例书（每次调用都是全新的深拷贝，可安全修改）：
 * 1. 《慢读的艺术》林知远 — 中文随笔，6 章，约 6,000–8,000 字，coverStyle 0
 * 2. "The Lantern Library" by Eleanor Hart — 英文小说，5 章，约 2,500–3,500 词，coverStyle 2
 * 3. 《纸上星空》顾遥 — 中文诗集 / 手记，4 辑，约 1,200–1,800 字，coverStyle 4
 *
 * addedAt 依次递减 1 秒，使「最近添加」排序稳定为上述顺序。
 */
export function getSampleBooks(): Book[] {
  const now = Date.now();
  const books: Book[] = [
    buildSampleBook({
      id: slowReadingMeta.id,
      title: slowReadingMeta.title,
      author: slowReadingMeta.author,
      description: slowReadingMeta.description,
      language: slowReadingMeta.language,
      coverStyle: slowReadingMeta.coverStyle,
      chapters: slowReadingChapters,
      addedAt: now,
    }),
    buildSampleBook({
      id: lanternLibraryMeta.id,
      title: lanternLibraryMeta.title,
      author: lanternLibraryMeta.author,
      description: lanternLibraryMeta.description,
      language: lanternLibraryMeta.language,
      coverStyle: lanternLibraryMeta.coverStyle,
      chapters: lanternLibraryChapters,
      addedAt: now - 1000,
    }),
    buildSampleBook({
      id: paperStarsMeta.id,
      title: paperStarsMeta.title,
      author: paperStarsMeta.author,
      description: paperStarsMeta.description,
      language: paperStarsMeta.language,
      coverStyle: paperStarsMeta.coverStyle,
      chapters: paperStarsChapters,
      addedAt: now - 2000,
    }),
  ];
  return clone(books);
}
