import type { Book, BookFormat, ParsedBook } from '../../types';
import { parsePdfFile } from '../pdf';
import { parseCbzData } from './cbz';
import { parseEpubData } from './epub';
import { parseFb2 } from './fb2';
import { parseHtml } from './html';
import { parseMarkdown } from './markdown';
import { parseTxt } from './txt';
import { coverStyleFromTitle } from './util';

export { parseTxt, matchTxtHeading, textLinesToBlocks } from './txt';
export { parseMarkdown } from './markdown';
export { parseEpubData } from './epub';
export { parseCbzData, CBZ_MAX_PAGES, CBZ_MAX_TOTAL_BYTES } from './cbz';
export { parseFb2 } from './fb2';
export {
  buildChapter,
  escapeHtml,
  extractBlocksFromElement,
  extractBlocksFromHtml,
  finalizeBlocks,
  normalizeWhitespace,
  parseHtml,
} from './html';
export type { RawBlock } from './html';
export { sanitizeHtml } from './sanitize';
export { coverStyleFromTitle, titleFromFileName, totalWordsOf } from './util';
export { parsePdfFile, openPdfDocument, describePdfError, pdfAssetUrl } from '../pdf';

export type SupportedBookFormat = Extract<BookFormat, 'epub' | 'txt' | 'md' | 'html' | 'fb2' | 'cbz' | 'pdf'>;

/** 读取 Blob / File 的二进制内容（兼容旧环境） */
export async function readFileBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      return await file.arrayBuffer();
    } catch {
      // 退回 FileReader
    }
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(new Error('读取文件失败，请重试。'));
      reader.readAsArrayBuffer(file);
    } catch {
      reject(new Error('读取文件失败，请重试。'));
    }
  });
}

/** 解码文本文件：UTF-16 LE/BE BOM，否则严格 UTF-8 → GB18030（兼容 GBK/GB2312）→ Big5，最后回退宽松 UTF-8 */
export function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/^\uFEFF/, '');
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/^\uFEFF/, '');
    }
  }
  for (const encoding of ['utf-8', 'gb18030', 'big5']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
    } catch {
      // 尝试下一种编码
    }
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

/** 按扩展名（优先）与 MIME 判断书籍格式；不支持时返回 null */
export function detectBookFormat(fileName: string, mimeType = ''): SupportedBookFormat | null {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.epub')) return 'epub';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.fb2')) return 'fb2';
  if (lower.endsWith('.cbz')) return 'cbz';
  if (lower.endsWith('.pdf')) return 'pdf';
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'application/epub+zip') return 'epub';
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return 'md';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'text/html') return 'html';
  if (mime === 'application/x-fictionbook+xml' || mime === 'application/x-fictionbook') return 'fb2';
  if (mime === 'application/vnd.comicbook+zip' || mime === 'application/x-cbz') return 'cbz';
  if (mime === 'application/pdf') return 'pdf';
  return null;
}

function newId(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 为解析结果补齐 id / addedAt / coverStyle，得到可入库的 Book */
export function finalizeBook(parsed: ParsedBook): Book {
  const title = (parsed.title || '').trim() || '未命名文档';
  const rawStyle = parsed.coverStyle ?? coverStyleFromTitle(title);
  const coverStyle = ((Math.round(rawStyle) % 8) + 8) % 8;
  const book: Book = {
    id: newId(),
    title,
    author: (parsed.author || '').trim(),
    description: (parsed.description || '').trim(),
    language: parsed.language,
    format: parsed.format,
    coverStyle,
    chapters: parsed.chapters,
    totalWords: parsed.totalWords,
    addedAt: Date.now(),
  };
  if (parsed.coverUrl) book.coverUrl = parsed.coverUrl;
  if (parsed.pageCount !== undefined) book.pageCount = parsed.pageCount;
  if (parsed.sourceFileName) book.sourceFileName = parsed.sourceFileName;
  return book;
}

/**
 * 解析导入文件为 Book：
 * 按扩展名 / MIME 分派到 EPUB、TXT、Markdown、HTML、FB2 或 CBZ 解析器；
 * id 使用 crypto.randomUUID()，addedAt = Date.now()，coverStyle 由标题哈希取 0–7。
 * 失败时抛出可读的中文错误（供 UI 以 toast 展示）。
 */
export async function parseBookFile(file: File): Promise<Book> {
  if (!file) throw new Error('未选择文件');
  const format = detectBookFormat(file.name || '', file.type || '');
  if (!format) {
    throw new Error('不支持的文件格式：仅支持 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF');
  }

  if (format === 'pdf') {
    const { parsed } = await parsePdfFile(file);
    return finalizeBook(parsed);
  }
  const buffer = await readFileBytes(file);
  let parsed: ParsedBook;
  if (format === 'epub') {
    parsed = await parseEpubData(buffer, file.name || '');
  } else if (format === 'cbz') {
    parsed = await parseCbzData(buffer, file.name || '');
  } else {
    const text = decodeTextBuffer(buffer);
    if (format === 'txt') parsed = parseTxt(text, file.name || '');
    else if (format === 'md') parsed = parseMarkdown(text, file.name || '');
    else if (format === 'html') parsed = parseHtml(text, file.name || '');
    else parsed = parseFb2(text, file.name || '');
  }
  const book = finalizeBook(parsed);
  book.format = format;
  return book;
}
