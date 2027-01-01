import type { Book, BookFormat, ParsedBook } from '../../types';
import { parsePdfFile } from '../pdf';
import { parseCbzData } from './cbz';
import { parseDocxData } from './docx';
import { parseEpubData } from './epub';
import { parseFb2 } from './fb2';
import { parseHtml } from './html';
import { parseMarkdown } from './markdown';
import { isKf8FileName, isMobiFileName, parseMobiData } from './mobi';
import { parseRtfData } from './rtf';
import { parseTxt } from './txt';
import { coverStyleFromTitle } from './util';

export { parseTxt, matchTxtHeading, textLinesToBlocks } from './txt';
export { parseMarkdown } from './markdown';
export { parseEpubData } from './epub';
export { parseCbzData, CBZ_MAX_PAGES, CBZ_MAX_TOTAL_BYTES } from './cbz';
export { parseFb2 } from './fb2';
export { parseDocxData, DOCX_MAX_BYTES, DOCX_MAX_TOTAL_UNCOMPRESSED, DOCX_MAX_XML_BYTES, DOCX_MAX_BLOCKS } from './docx';
export { parseRtfData, parseRtfText, bytesToLatin1, RTF_MAX_BYTES, RTF_MAX_BLOCKS } from './rtf';
export {
  parseMobiData,
  isMobiFileName,
  isKf8FileName,
  MOBI_MAX_BYTES,
  MOBI_MAX_RECORDS,
  MOBI_MAX_TEXT_RECORDS,
  MOBI_MAX_TEXT_BYTES,
  MOBI_MAX_TEXT_RECORD_BYTES,
  MOBI_MAX_RECORD_BYTES,
  MOBI_MAX_RECORD_OUTPUT,
  MOBI_MAX_IMAGE_BYTES,
  MOBI_MAX_IMAGE_TOTAL_BYTES,
  MOBI_MAX_IMAGES,
  MOBI_MAX_CHAPTERS,
  MOBI_MAX_BLOCKS,
  MOBI_MAX_CHARS,
} from './mobi';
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

export type SupportedBookFormat = Extract<BookFormat, 'epub' | 'txt' | 'md' | 'html' | 'fb2' | 'cbz' | 'pdf' | 'docx' | 'rtf' | 'mobi'>;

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
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.rtf')) return 'rtf';
  if (isMobiFileName(lower)) return 'mobi';
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'application/epub+zip') return 'epub';
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return 'md';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'text/html') return 'html';
  if (mime === 'application/x-fictionbook+xml' || mime === 'application/x-fictionbook') return 'fb2';
  if (mime === 'application/vnd.comicbook+zip' || mime === 'application/x-cbz') return 'cbz';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (mime === 'application/rtf' || mime === 'text/rtf') return 'rtf';
  if (mime === 'application/x-mobipocket-ebook') return 'mobi';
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
 * 按扩展名 / MIME 分派到 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX、RTF 或 MOBI 解析器；
 * id 使用 crypto.randomUUID()，addedAt = Date.now()，coverStyle 由标题哈希取 0–7。
 * 失败时抛出可读的中文错误（供 UI 以 toast 展示）。
 */
export async function parseBookFile(file: File): Promise<Book> {
  if (!file) throw new Error('未选择文件');
  if (isKf8FileName(file.name || '')) {
    throw new Error('未能解析该 MOBI：暂不支持 KF8/AZW3 格式（当前仅支持无 DRM 的 MOBI 6）');
  }
  const format = detectBookFormat(file.name || '', file.type || '');
  if (!format) {
    if (isKf8FileName(file.name || '') || /application\/(?:vnd\.amazon\.ebook|x-mobi8-ebook)/i.test(file.type || '')) {
      throw new Error('未能解析该 MOBI：暂不支持 KF8/AZW3 格式（当前仅支持无 DRM 的 MOBI 6）');
    }
    throw new Error('不支持的文件格式：仅支持 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX、RTF、MOBI');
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
  } else if (format === 'docx') {
    parsed = await parseDocxData(buffer, file.name || '');
  } else if (format === 'rtf') {
    parsed = parseRtfData(buffer, file.name || '');
  } else if (format === 'mobi') {
    parsed = parseMobiData(buffer, file.name || '');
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

export const PASTED_TEXT_MAX_CHARS = 2_000_000;

export interface PastedTextInput {
  title?: string;
  author?: string;
  text: string;
}

/** 为粘贴文本生成安全的 `.txt` 源文件名（保留中文，移除路径分隔符与控制字符） */
export function pastedTextFileName(title: string): string {
  const safe = String(title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${safe || '粘贴文本'}.txt`;
}

/** 解析「粘贴文本」为 TXT 书籍：标题/作者可选，正文必填，纯本地不入网 */
export function parsePastedText(input: PastedTextInput): ParsedBook {
  const text = String(input?.text ?? '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error('请先粘贴正文内容');
  if (text.length > PASTED_TEXT_MAX_CHARS) {
    throw new Error(`粘贴内容过长（最多 ${PASTED_TEXT_MAX_CHARS.toLocaleString('en-US')} 字符）`);
  }
  const parsed = parseTxt(text, '');
  const title = String(input?.title ?? '').trim().slice(0, 200) || '粘贴文本';
  const author = String(input?.author ?? '').trim().slice(0, 200);
  const chapters = parsed.chapters.map((chapter, index) => ({ ...chapter, id: `ch-${index + 1}` }));
  const adjusted = chapters.length > 0 ? chapters : parsed.chapters;
  return {
    ...parsed,
    title,
    author,
    description: `由粘贴文本导入，共 ${adjusted.length} 章。`,
    chapters: adjusted,
    format: 'txt',
    sourceFileName: pastedTextFileName(title),
  };
}
