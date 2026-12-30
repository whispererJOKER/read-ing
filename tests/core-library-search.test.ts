import { describe, expect, it } from 'vitest';
import type { Book, Chapter } from '../src/types';
import {
  LIBRARY_SEARCH_DEFAULT_LIMIT,
  LIBRARY_SEARCH_DEFAULT_PER_BOOK,
  LIBRARY_SEARCH_MAX_LIMIT,
  getLibrarySearchScope,
  searchLibrary,
} from '../src/lib/search';
import { countWords } from '../src/lib/words';

function makeChapter(index: number, title: string, texts: string[]): Chapter {
  let cursor = 0;
  const blocks = texts.map((text, id) => {
    const words = countWords(text);
    const block = {
      id,
      type: 'paragraph' as const,
      html: `<p>${text}</p>`,
      text,
      words,
      wordStart: cursor,
      wordEnd: cursor + words,
    };
    cursor += words;
    return block;
  });
  return { id: `ch-${index + 1}`, title, blocks, wordCount: cursor };
}

function makeBook(
  id: string,
  title: string,
  chapters: Chapter[],
  overrides: Partial<Book> = {},
): Book {
  return {
    id,
    title,
    author: `${title} 作者`,
    description: '',
    language: 'mixed',
    format: 'txt',
    coverStyle: 0,
    chapters,
    totalWords: chapters.reduce((sum, ch) => sum + ch.wordCount, 0),
    addedAt: 1,
    ...overrides,
  };
}

const BOOKS: Book[] = [
  makeBook('zh-a', '慢读笔记', [
    makeChapter(0, '清晨', ['雨落在码头上，灯笼还亮着。', '慢一点，才能看清纸页上的光。']),
    makeChapter(1, '夜晚', ['台灯把房间照得很安静。']),
  ]),
  makeBook('en-a', 'The Lantern Library', [
    makeChapter(0, 'The Lamp', ['The lantern glowed in the window.', 'A second lantern answered from the quay.']),
    makeChapter(1, 'Reading Room', ['Slow reading keeps the lantern lit.']),
  ]),
  makeBook('zh-b', '纸上星光', [makeChapter(0, '夜航', ['把台灯拧到最暗的一档，纸页上便亮起了细小的光。'])]),
];

describe('searchLibrary · 跨书中英文查询', () => {
  it('中文关键词跨书命中并按书 / 章 / 块顺序返回', async () => {
    const response = await searchLibrary(BOOKS, '光');
    expect(response.aborted).toBe(false);
    expect(response.results.map((r) => [r.bookId, r.chapterIndex, r.blockId])).toEqual([
      ['zh-a', 0, 1],
      ['zh-b', 0, 0],
    ]);
    expect(response.booksWithHits).toBe(2);
    expect(response.scannedBlocks).toBe(7);
    expect(response.scannedBooks).toBe(3);
    for (const hit of response.results) {
      expect(hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)).toBe('光');
      expect(hit.matchLength).toBe(1);
    }
  });

  it('英文大小写不敏感，保留原文摘要大小写与命中索引', async () => {
    const response = await searchLibrary(BOOKS, 'LANTERN');
    expect(response.results.map((r) => r.bookId)).toEqual(['en-a', 'en-a', 'en-a']);
    expect(response.results.map((r) => r.blockId)).toEqual([0, 1, 0]);
    expect(response.results[2].chapterIndex).toBe(1);
    expect(response.results[2].chapterTitle).toBe('Reading Room');
    for (const hit of response.results) {
      expect(hit.matchLength).toBe(7);
      expect(hit.snippet.slice(hit.matchStart, hit.matchStart + 7).toLowerCase()).toBe('lantern');
    }
    expect(response.results[0].snippet.slice(response.results[0].matchStart, response.results[0].matchStart + 7)).toBe('lantern');
    expect(response.results[2].snippet.slice(response.results[2].matchStart, response.results[2].matchStart + 7)).toBe('lantern');
  });

  it('中英文均可命中且每块只取首次命中；首尾空白被忽略', async () => {
    const mixed = [
      makeBook('mix', '中英混排', [makeChapter(0, '混合', ['hello 世界 hello', '世界 hello world'])]),
    ];
    const en = await searchLibrary(mixed, '  HELLO  ');
    expect(en.results).toHaveLength(2);
    expect(en.results.map((r) => r.matchStart)).toEqual([0, 3]);
    expect(en.results[0].matchLength).toBe(5);
    const zh = await searchLibrary(mixed, '世界');
    expect(zh.results.map((r) => [r.blockId, r.matchStart])).toEqual([
      [0, 6],
      [1, 0],
    ]);
  });

  it('空查询、空书库、空白关键词返回空结果且不扫描', async () => {
    for (const query of ['', '   ', '\n\t']) {
      const response = await searchLibrary(BOOKS, query);
      expect(response.results).toEqual([]);
      expect(response.scannedBooks).toBe(0);
      expect(response.scannedBlocks).toBe(0);
      expect(response.durationMs).toBeGreaterThanOrEqual(0);
    }
    const empty = await searchLibrary([], 'lantern');
    expect(empty.results).toEqual([]);
    expect(empty.scannedBooks).toBe(0);
    expect(empty.pdfCount).toBe(0);
  });

  it('长文本摘要截断与高亮索引正确', async () => {
    const text = `${'甲'.repeat(40)}目标词${'乙'.repeat(60)}`;
    const response = await searchLibrary(
      [makeBook('long', '长文', [makeChapter(0, '长', [text])])],
      '目标词',
    );
    expect(response.results).toHaveLength(1);
    const hit = response.results[0];
    expect(hit.snippet).toBe(`…${'甲'.repeat(24)}目标词${'乙'.repeat(48)}…`);
    expect(hit.matchStart).toBe(25);
    expect(hit.matchLength).toBe(3);
    expect(hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)).toBe('目标词');
  });
});

describe('searchLibrary · 结果上限与提前停止', () => {
  const manyHitsBook = makeBook(
    'many',
    '高频词之书',
    [
      makeChapter(
        0,
        '第一章',
        Array.from({ length: 60 }, (_, i) => `第 ${i} 段包含 needle 关键词`),
      ),
      makeChapter(1, '第二章', Array.from({ length: 60 }, (_, i) => `第二章第 ${i} 段也有 needle`)),
    ],
  );
  const secondBook = makeBook(
    'second',
    '第二本',
    [makeChapter(0, '一', Array.from({ length: 10 }, (_, i) => `另一本 ${i} 的 needle`))],
  );

  it('默认全书库最多 100 条、每本最多 20 条，并标记截断', async () => {
    const response = await searchLibrary([manyHitsBook, secondBook], 'needle');
    expect(response.limit).toBe(LIBRARY_SEARCH_DEFAULT_LIMIT);
    expect(response.perBookLimit).toBe(LIBRARY_SEARCH_DEFAULT_PER_BOOK);
    expect(response.results).toHaveLength(30);
    expect(response.results.filter((r) => r.bookId === 'many')).toHaveLength(20);
    expect(response.results.filter((r) => r.bookId === 'second')).toHaveLength(10);
    expect(response.booksWithHits).toBe(2);
    expect(response.truncated).toBe(false);
    expect(response.perBookTruncated).toBe(true);
    // 第一本达到单本上限后不再扫描剩余段落
    expect(response.scannedBlocks).toBe(20 + 10);
  });

  it('调低 limit 时达到全库上限立即停止扫描后续书', async () => {
    const response = await searchLibrary([manyHitsBook, secondBook], 'needle', { limit: 5, perBookLimit: 20 });
    expect(response.results).toHaveLength(5);
    expect(response.truncated).toBe(true);
    expect(response.scannedBooks).toBe(1);
    expect(response.scannedBlocks).toBe(5);
    expect(response.perBookTruncated).toBe(false);
  });

  it('未超过限制时不标记截断；limit 被钳制在 0..200', async () => {
    const ok = await searchLibrary([manyHitsBook], '第 59 段包含', { perBookLimit: 100 });
    expect(ok.results).toHaveLength(1);
    expect(ok.truncated).toBe(false);
    expect(ok.perBookTruncated).toBe(false);

    const zero = await searchLibrary([manyHitsBook], 'needle', { limit: 0 });
    expect(zero.results).toEqual([]);
    expect(zero.scannedBlocks).toBe(0);
    expect(zero.truncated).toBe(false);

    const huge = await searchLibrary([manyHitsBook], 'needle', { limit: 9999 });
    expect(huge.limit).toBe(LIBRARY_SEARCH_MAX_LIMIT);

    const negative = await searchLibrary([manyHitsBook], 'needle', { limit: -10 });
    expect(negative.results).toEqual([]);
    expect(negative.limit).toBe(0);
  });

  it('全书库上限 100 在足够多书时触发并停止扫描', async () => {
    const books = Array.from({ length: 10 }, (_, index) =>
      makeBook(`book-${index}`, `书 ${index}`, [
        makeChapter(0, '一', Array.from({ length: 15 }, (_, i) => `book ${index} para ${i} needle`)),
      ]),
    );
    const response = await searchLibrary(books, 'needle', { perBookLimit: 20, limit: 100 });
    expect(response.results).toHaveLength(100);
    expect(response.truncated).toBe(true);
    expect(response.booksWithHits).toBe(7); // 6*15=90 + 7th 前 10 条
    expect(response.scannedBooks).toBe(7);
    expect(response.scannedBlocks).toBe(100);
  });
});

describe('searchLibrary · 中止旧查询', () => {
  it('已中止的 signal 立即返回空结果且不扫描', async () => {
    const controller = new AbortController();
    controller.abort();
    const response = await searchLibrary(BOOKS, 'lantern', { signal: controller.signal });
    expect(response.aborted).toBe(true);
    expect(response.results).toEqual([]);
    expect(response.scannedBooks).toBe(0);
    expect(response.scannedBlocks).toBe(0);
  });

  it('扫描中途中止：停止扫描并返回 aborted', async () => {
    const big = makeBook(
      'big',
      '大书',
      [makeChapter(0, '长章', Array.from({ length: 500 }, (_, i) => `段落 ${i} 没有命中词`))],
    );
    const controller = new AbortController();
    let chunks = 0;
    const response = await searchLibrary([big], '不存在的词', {
      signal: controller.signal,
      chunkSize: 20,
      onChunk: (progress) => {
        chunks += 1;
        if (progress.scannedBlocks >= 40) controller.abort();
      },
    });
    expect(response.aborted).toBe(true);
    expect(response.results).toEqual([]);
    expect(chunks).toBeGreaterThanOrEqual(2);
    expect(response.scannedBlocks).toBeLessThan(500);
    expect(response.scannedBlocks).toBeLessThanOrEqual(60);
  });

  it('未中止时按分片让出主线程并回调进度，最终扫描完整书库', async () => {
    const progress: number[] = [];
    const response = await searchLibrary(BOOKS, 'lantern', {
      chunkSize: 2,
      onChunk: (p) => progress.push(p.scannedBlocks),
    });
    expect(response.aborted).toBe(false);
    expect(response.results).toHaveLength(3);
    expect(response.scannedBlocks).toBe(7);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBeLessThanOrEqual(7);
  });
});

describe('searchLibrary · 兼容性、PDF 跳过与缓存', () => {
  it('无文本层 PDF 被跳过并计数；空章节 / 缺失字段不报错', async () => {
    const pdf = makeBook('pdf-1', '扫描 PDF', [], { format: 'pdf', pageCount: 12, language: 'zh' });
    const empty = makeBook('empty', '空书', []);
    const broken = { ...makeBook('broken', '缺章节', []), chapters: undefined as unknown as Chapter[] };
    const response = await searchLibrary([pdf, empty, broken, BOOKS[1]], 'lantern');
    expect(response.pdfCount).toBe(1);
    expect(response.results).toHaveLength(3);
    expect(response.results.every((r) => r.bookId === 'en-a')).toBe(true);
    expect(response.scannedBooks).toBe(3); // pdf 之外的三本都被计数
    const scope = getLibrarySearchScope([pdf, empty, broken, BOOKS[1]]);
    expect(scope.pdfCount).toBe(1);
    expect(scope.searchableBooks).toBe(3);
    expect(scope.totalBlocks).toBe(2 + 1);
  });

  it('书库范围统计返回书籍 / 段落 / 字符数', () => {
    const scope = getLibrarySearchScope(BOOKS);
    expect(scope.pdfCount).toBe(0);
    expect(scope.searchableBooks).toBe(3);
    expect(scope.totalBlocks).toBe(7);
    const chars = BOOKS.flatMap((b) => b.chapters.flatMap((c) => c.blocks.map((bl) => bl.text))).reduce(
      (sum, text) => sum + text.length,
      0,
    );
    expect(scope.totalChars).toBe(chars);
  });

  it('chapters 数组替换后缓存失效，新导入 / 删除 / 还原后的内容立即反映', async () => {
    const book = makeBook('live', '动态书库', [makeChapter(0, '一', ['旧内容包含旧词'])]);
    const first = await searchLibrary([book], '旧词');
    expect(first.results).toHaveLength(1);

    // 模拟导入 / 还原后状态替换（新 chapters 数组）
    const restored = makeBook('live', '动态书库', [makeChapter(0, '一', ['新内容包含新词'])]);
    const oldWord = await searchLibrary([restored], '旧词');
    expect(oldWord.results).toHaveLength(0);
    const newWord = await searchLibrary([restored], '新词');
    expect(newWord.results).toHaveLength(1);

    // 模拟删除：书不再出现在列表
    const afterDelete = await searchLibrary([], '新词');
    expect(afterDelete.results).toHaveLength(0);
  });

  it('提供稳定计时字段且参数默认值生效', async () => {
    let tick = 100;
    const response = await searchLibrary(BOOKS, 'lantern', {
      now: () => {
        tick += 12.5;
        return tick;
      },
    });
    expect(response.durationMs).toBeGreaterThan(0);
    expect(response.limit).toBe(100);
    expect(response.perBookLimit).toBe(20);
  });
});

describe('searchLibrary · 大库性能预算（万段文本）', () => {
  it('10,000+ 段 / 约 50 万字符：查询返回正确并在 1 秒内完成', async () => {
    const perBookParagraphs = 1000;
    const books = Array.from({ length: 10 }, (_, bookIndex) =>
      makeBook(`perf-${bookIndex}`, `性能书 ${bookIndex}`, [
        makeChapter(
          0,
          '第一章',
          Array.from({ length: perBookParagraphs }, (_, i) => {
            const base = `第 ${bookIndex}-${i} 段：在安静的午后翻开一本书，纸页上有细小的光。The lantern remembers every page it ever lit, paragraph ${bookIndex}-${i}.`;
            if (i === perBookParagraphs - 1) return `${base} 稀有词 needle-rare 只出现在末尾。`;
            return base;
          }),
        ),
      ]),
    );
    const totalBlocks = books.reduce((sum, b) => sum + b.chapters[0].blocks.length, 0);
    const totalChars = books
      .flatMap((b) => b.chapters[0].blocks)
      .reduce((sum, block) => sum + block.text.length, 0);
    expect(totalBlocks).toBe(10000);
    expect(totalChars).toBeGreaterThan(500000);

    // 末尾稀有词迫使扫描全部 10,000 段：首次包含懒构建小写缓存，第二次为缓存命中
    const cold = await searchLibrary(books, 'needle-rare', { perBookLimit: 5, limit: 100 });
    expect(cold.results).toHaveLength(10);
    expect(cold.scannedBlocks).toBe(10000);
    expect(cold.booksWithHits).toBe(10);
    const warm = await searchLibrary(books, 'needle-rare', { perBookLimit: 5, limit: 100 });
    expect(warm.results).toHaveLength(10);
    expect(warm.scannedBlocks).toBe(10000);
    // 高频词受单本上限约束：每本只扫描到第 5 次命中即停止
    const common = await searchLibrary(books, 'lantern', { perBookLimit: 5, limit: 100 });
    expect(common.results).toHaveLength(50);
    expect(common.perBookTruncated).toBe(true);
    expect(common.scannedBlocks).toBeLessThan(100);
    // 记录实测数据，便于核对；预算为纯函数冷查询 < 1000ms
    console.log(
      `[library-search perf] blocks=${totalBlocks} chars=${totalChars} cold=${cold.durationMs.toFixed(1)}ms warm=${warm.durationMs.toFixed(1)}ms`,
    );
    expect(cold.durationMs).toBeLessThan(1000);
    expect(warm.durationMs).toBeLessThan(1000);
  });
});
