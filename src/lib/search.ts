import type { Book, Chapter } from '../types';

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

/** 书库全文搜索：全书库最多返回条数（可通过 limit 调低，不能超过上限） */
export const LIBRARY_SEARCH_DEFAULT_LIMIT = 100;
export const LIBRARY_SEARCH_MAX_LIMIT = 200;
/** 单本书最多返回条数，避免高频词被一两本书占满 */
export const LIBRARY_SEARCH_DEFAULT_PER_BOOK = 20;
/** 每扫描多少段正文让出一次主线程（便于中止旧查询与刷新界面） */
export const LIBRARY_SEARCH_CHUNK_SIZE = 160;

export interface LibrarySearchResult extends BookSearchResult {
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: Book['format'];
}

export interface LibrarySearchResponse {
  results: LibrarySearchResult[];
  /** 全库上限触发，后续结果未扫描 */
  truncated: boolean;
  /** 某本书命中达到单本上限，已跳过该书剩余段落 */
  perBookTruncated: boolean;
  /** 查询被 AbortSignal 中止（结果为空，不再继续扫描） */
  aborted: boolean;
  limit: number;
  perBookLimit: number;
  /** 已扫描的可搜索书籍数（不含被跳过的 PDF） */
  scannedBooks: number;
  /** 已扫描的正文段落数 */
  scannedBlocks: number;
  /** 已扫描的正文字符数 */
  scannedChars: number;
  /** 书库中跳过的 PDF 数量（当前无文本层，不参与全文搜索） */
  pdfCount: number;
  /** 有命中的书籍数量 */
  booksWithHits: number;
  durationMs: number;
}

export interface LibrarySearchProgress {
  scannedBooks: number;
  scannedBlocks: number;
  results: number;
}

export interface LibrarySearchOptions {
  /** 全书库最多返回条数，默认 100，上限 200 */
  limit?: number;
  /** 单本最多返回条数，默认 20 */
  perBookLimit?: number;
  /** 中止旧查询 */
  signal?: AbortSignal;
  /** 分片大小（每个分片后让出主线程），默认 160 段 */
  chunkSize?: number;
  /** 每次让出主线程后回调（进度展示 / 测试中止） */
  onChunk?: (progress: LibrarySearchProgress) => void;
  /** 可注入计时函数（测试用） */
  now?: () => number;
}

export interface LibrarySearchScope {
  /** 可搜索（非 PDF 且含正文章节）的书籍数 */
  searchableBooks: number;
  totalBlocks: number;
  totalChars: number;
  /** 书库中 PDF 数量（无文本层，暂不支持全文搜索） */
  pdfCount: number;
}

function buildSnippet(text: string, index: number, matchLength: number): { snippet: string; matchStart: number } {
  const start = Math.max(0, index - SNIPPET_BEFORE);
  const end = Math.min(text.length, index + matchLength + SNIPPET_AFTER);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return {
    snippet: `${prefix}${text.slice(start, end)}${suffix}`,
    matchStart: prefix.length + (index - start),
  };
}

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

      const { snippet, matchStart } = buildSnippet(text, index, needle.length);
      results.push({
        chapterIndex,
        chapterTitle: chapter.title,
        blockId: block.id,
        snippet,
        matchStart,
        matchLength: needle.length,
      });
      if (results.length >= max) return results;
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// 书库离线全文搜索
// 复用与书内搜索相同的字面匹配 / 摘要截取规则；按书籍的 chapters 数组缓存小写文本，
// 不改动 IndexedDB 数据结构（旧库无需迁移；导入 / 删除 / 还原后 books 变化即自动反映）。
// ---------------------------------------------------------------------------

interface IndexedBlock {
  chapterIndex: number;
  chapterTitle: string;
  blockId: number;
  text: string;
  lower: string;
}

interface BookTextIndex {
  blocks: IndexedBlock[];
  chars: number;
}

const bookIndexCache = new WeakMap<Chapter[], BookTextIndex>();

function normalizeChapters(book: Book): Chapter[] {
  return Array.isArray(book?.chapters) ? book.chapters : [];
}

function getBookTextIndex(chapters: Chapter[]): BookTextIndex {
  const cached = bookIndexCache.get(chapters);
  if (cached) return cached;
  const blocks: IndexedBlock[] = [];
  let chars = 0;
  if (Array.isArray(chapters)) {
    for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex += 1) {
      const chapter = chapters[chapterIndex];
      if (!chapter) continue;
      const chapterTitle = chapter.title || `第 ${chapterIndex + 1} 章`;
      for (const block of chapter.blocks ?? []) {
        const text = block?.text || '';
        if (!text) continue;
        chars += text.length;
        blocks.push({
          chapterIndex,
          chapterTitle,
          blockId: block.id,
          text,
          lower: text.toLowerCase(),
        });
      }
    }
  }
  const index: BookTextIndex = { blocks, chars };
  bookIndexCache.set(chapters, index);
  return index;
}

/** 统计书库可搜索范围（不扫描匹配，仅读取 / 构建缓存索引）；PDF 会被计入 pdfCount 并跳过 */
export function getLibrarySearchScope(books: Book[]): LibrarySearchScope {
  const list = Array.isArray(books) ? books : [];
  let searchableBooks = 0;
  let totalBlocks = 0;
  let totalChars = 0;
  let pdfCount = 0;
  for (const book of list) {
    if (!book) continue;
    if (book.format === 'pdf') {
      pdfCount += 1;
      continue;
    }
    const index = getBookTextIndex(normalizeChapters(book));
    searchableBooks += 1;
    totalBlocks += index.blocks.length;
    totalChars += index.chars;
  }
  return { searchableBooks, totalBlocks, totalChars, pdfCount };
}

function yieldToMain(): Promise<void> {
  // MessageChannel 让出宏任务且没有 setTimeout 的最小延时钳制（浏览器约 4ms / 嵌套更久，Node 约 1ms+）
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/**
 * 书库全文搜索：跨书按字面子串匹配（中英文、大小写不敏感，与书内搜索一致）。
 * - 默认全书库最多 100 条、每本最多 20 条，达到上限即提前停止扫描；
 * - 每扫描若干段让出主线程，支持 AbortSignal 中止旧查询；
 * - PDF（无文本层）与空章节书被跳过，并在结果中报告 pdfCount；
 * - 返回扫描规模与耗时，便于界面提示与性能实测。
 */
export async function searchLibrary(
  books: Book[],
  query: string,
  options: LibrarySearchOptions = {},
): Promise<LibrarySearchResponse> {
  const clock = options.now ?? nowMs;
  const started = clock();
  const needle = String(query ?? '').trim();
  const needleLower = needle.toLowerCase();
  const rawLimit = Number.isFinite(options.limit) ? Math.floor(options.limit as number) : LIBRARY_SEARCH_DEFAULT_LIMIT;
  const limit = Math.max(0, Math.min(LIBRARY_SEARCH_MAX_LIMIT, rawLimit));
  const rawPerBook = Number.isFinite(options.perBookLimit)
    ? Math.floor(options.perBookLimit as number)
    : LIBRARY_SEARCH_DEFAULT_PER_BOOK;
  const perBookLimit = Math.max(1, Math.min(LIBRARY_SEARCH_MAX_LIMIT, rawPerBook));
  const rawChunk = Number.isFinite(options.chunkSize) ? Math.floor(options.chunkSize as number) : LIBRARY_SEARCH_CHUNK_SIZE;
  const chunkSize = Math.max(1, rawChunk);
  const list = Array.isArray(books) ? books : [];
  const signal = options.signal;

  let pdfCount = 0;
  for (const book of list) {
    if (book && book.format === 'pdf') pdfCount += 1;
  }

  const results: LibrarySearchResult[] = [];
  let truncated = false;
  let perBookTruncated = false;
  let aborted = false;
  let scannedBooks = 0;
  let scannedBlocks = 0;
  let scannedChars = 0;
  let booksWithHits = 0;

  const buildResponse = (): LibrarySearchResponse => ({
    results,
    truncated,
    perBookTruncated,
    aborted,
    limit,
    perBookLimit,
    scannedBooks,
    scannedBlocks,
    scannedChars,
    pdfCount,
    booksWithHits,
    durationMs: Math.max(0, clock() - started),
  });

  if (!needle || limit === 0) return buildResponse();
  if (signal?.aborted) {
    aborted = true;
    return buildResponse();
  }

  let sinceYield = 0;
  outer: for (const book of list) {
    if (!book || book.format === 'pdf') continue;
    if (signal?.aborted) {
      aborted = true;
      break;
    }
    const index = getBookTextIndex(normalizeChapters(book));
    scannedBooks += 1;
    scannedChars += index.chars;
    let bookHits = 0;
    for (const entry of index.blocks) {
      if (signal?.aborted) {
        aborted = true;
        break outer;
      }
      sinceYield += 1;
      if (sinceYield >= chunkSize) {
        sinceYield = 0;
        await yieldToMain();
        options.onChunk?.({ scannedBooks, scannedBlocks, results: results.length });
        if (signal?.aborted) {
          aborted = true;
          break outer;
        }
      }
      if (bookHits >= perBookLimit) {
        // 该书还有剩余段落但已达单本上限：只标记截断，不继续扫描
        perBookTruncated = true;
        break;
      }
      scannedBlocks += 1;
      const position = entry.lower.indexOf(needleLower);
      if (position < 0) continue;
      const { snippet, matchStart } = buildSnippet(entry.text, position, needle.length);
      results.push({
        bookId: book.id,
        bookTitle: book.title || '未命名书籍',
        bookAuthor: book.author || '',
        bookFormat: book.format,
        chapterIndex: entry.chapterIndex,
        chapterTitle: entry.chapterTitle,
        blockId: entry.blockId,
        snippet,
        matchStart,
        matchLength: needle.length,
      });
      bookHits += 1;
      if (bookHits === 1) booksWithHits += 1;
      if (results.length >= limit) {
        truncated = true;
        break outer;
      }
    }
  }

  return buildResponse();
}
