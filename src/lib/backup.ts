import JSZip from 'jszip';
import type {
  AIConfig,
  Annotation,
  AppSettings,
  Block,
  Book,
  BookFileRecord,
  BookFormat,
  BookLanguage,
  Chapter,
  DictionaryPackage,
  ExportData,
  PdfFileRecord,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
  VocabularyEntry,
} from '../types';
import { mergeSettings } from './defaults';
import { normalizeSelectionAnnotation } from './selection';
import { normalizeVocabularyEntry } from './vocabulary';
import { DICTIONARY_LIMITS, normalizeDictionaryPackage } from './dictionaryPackages';
import { sanitizeHtml } from './parsers/sanitize';

export const BACKUP_FORMAT = 'read-ing-backup';
export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_MANIFEST_PATH = 'read-ing-backup.json';
export const BACKUP_APP_NAME = 'Read I.N.G';

export const BACKUP_LIMITS = {
  maxZipBytes: 256 * 1024 * 1024,
  maxLegacyJsonBytes: 64 * 1024 * 1024,
  maxEntries: 512,
  maxManifestBytes: 2 * 1024 * 1024,
  maxEntryBytes: 128 * 1024 * 1024,
  maxTotalUncompressedBytes: 256 * 1024 * 1024,
  maxCompressionRatio: 100,
  ratioCheckMinBytes: 4 * 1024 * 1024,
  maxBooks: 2000,
  maxSessions: 200000,
  maxAnnotations: 200000,
  maxSelectionAnnotations: 200000,
  maxTranslations: 200000,
  maxChaptersPerBook: 20000,
  maxBlocksPerChapter: 200000,
} as const;

export type BackupSettings = ExportData['settings'];

export interface BackupManifestSource {
  path: string;
  size: number;
  sha256: string;
  fileName: string;
  mediaType: string;
}

export interface BackupManifestFile {
  path: string;
  role: string;
  size: number;
  sha256: string;
  bookId?: string;
}

export interface BackupManifestBook {
  id: string;
  title: string;
  format: BookFormat;
  originalAvailable: boolean;
  source: BackupManifestSource | null;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  app: typeof BACKUP_APP_NAME;
  appVersion: string;
  exportedAt: string;
  credentialsExcluded: true;
  summary: {
    books: number;
    originalFiles: number;
    progress: number;
    sessions: number;
    annotations: number;
    bookmarks: number;
    selectionAnnotations: number;
    translations: number;
    vocabulary: number;
    dictionaries?: number;
    totalUncompressedBytes: number;
  };
  books: BackupManifestBook[];
  files: BackupManifestFile[];
}

export interface BackupSource {
  bytes: Uint8Array;
  sha256: string;
  fileName: string;
  mediaType: string;
  kind: 'book' | 'pdf';
}

export interface BackupPayload {
  kind: 'zip';
  manifest: BackupManifest;
  settings: BackupSettings;
  books: Book[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  annotations: Annotation[];
  selectionAnnotations: SelectionAnnotation[];
  translations: TranslationEntry[];
  vocabulary: VocabularyEntry[];
  /** 本地导入词典包（可选：旧备份可能缺省） */
  dictionaries?: DictionaryPackage[];
  sources: Map<string, BackupSource>;
}

export interface LegacyJsonPayload {
  kind: 'legacy-json';
  app: string;
  version: number;
  exportedAt: string;
  settings: BackupSettings;
  bookMetas: Array<{ id: string; title: string; format?: string }>;
  books: Book[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  annotations: Annotation[];
  selectionAnnotations: SelectionAnnotation[];
  translations: TranslationEntry[];
  vocabulary: VocabularyEntry[];
  dictionaries?: DictionaryPackage[];
  sources: Map<string, BackupSource>;
}

export type ParsedBackup = BackupPayload | LegacyJsonPayload;

export interface PreparedBackup {
  fileName: string;
  payload: ParsedBackup;
  preview: BackupPreview;
}

export interface BackupBuildInput {
  appVersion: string;
  exportedAt?: string;
  settings: AppSettings;
  books: Book[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  annotations: Annotation[];
  selectionAnnotations: SelectionAnnotation[];
  translations: TranslationEntry[];
  vocabulary: VocabularyEntry[];
  dictionaries?: DictionaryPackage[];
  bookFiles: BookFileRecord[];
  pdfFiles: PdfFileRecord[];
}

export interface BackupPreview {
  kind: 'zip' | 'legacy-json';
  appVersion: string;
  exportedAt: string;
  bookCount: number;
  metadataBookCount: number;
  originalFileCount: number;
  missingOriginalCount: number;
  progressCount: number;
  sessionCount: number;
  annotationCount: number;
  bookmarkCount: number;
  selectionCount: number;
  translationCount: number;
  vocabularyCount: number;
  totalUncompressedBytes: number;
  conflicts: {
    books: number;
    progress: number;
    sessions: number;
    annotations: number;
    selectionAnnotations: number;
    translations: number;
    vocabulary: number;
  };
  willAdd: {
    books: number;
    progress: number;
    sessions: number;
    annotations: number;
    selectionAnnotations: number;
    translations: number;
    vocabulary: number;
  };
  canReplace: boolean;
  settingsWillApply: 'replace' | 'empty-merge' | 'keep';
}

export interface BackupExistingState {
  books: Array<{ id: string }>;
  progress: Array<{ bookId: string }>;
  sessions: Array<{ id: string }>;
  annotations: Array<{ id: string }>;
  selectionAnnotations: Array<{ id: string }>;
  translations: Array<{ key: string }>;
  vocabulary?: Array<{ id: string }>;
}

type UnknownRecord = Record<string, unknown>;

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'quote', 'list-item', 'image', 'divider', 'code']);
const BOOK_FORMATS = new Set(['epub', 'txt', 'md', 'sample', 'html', 'fb2', 'cbz', 'pdf', 'docx', 'rtf', 'mobi']);
const LANGUAGES = new Set(['zh', 'en', 'mixed']);
const ANNOTATION_TYPES = new Set(['highlight', 'note', 'bookmark']);
const SENSITIVE_KEY = /(api[_-]?key|token|secret|password|passwd|credential|authorization|cookie)/i;
const SHA256_RE = /^[0-9a-f]{64}$/;
const SOURCE_EXT: Record<BookFormat, string> = {
  epub: 'epub',
  txt: 'txt',
  md: 'md',
  html: 'html',
  fb2: 'fb2',
  cbz: 'cbz',
  pdf: 'pdf',
  docx: 'docx',
  rtf: 'rtf',
  mobi: 'mobi',
  sample: 'txt',
};

const DATA_ROLES: Array<{ role: string; path: string; optional: boolean }> = [
  { role: 'settings', path: 'data/settings.json', optional: false },
  { role: 'books', path: 'data/books.json', optional: false },
  { role: 'progress', path: 'data/progress.json', optional: false },
  { role: 'sessions', path: 'data/sessions.json', optional: false },
  { role: 'annotations', path: 'data/annotations.json', optional: false },
  { role: 'selectionAnnotations', path: 'data/selectionAnnotations.json', optional: true },
  { role: 'translations', path: 'data/translations.json', optional: true },
  { role: 'vocabulary', path: 'data/vocabulary.json', optional: true },
  { role: 'dictionaries', path: 'data/dictionaries.json', optional: true },
];

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(message);
}

function finiteNumber(value: unknown, label: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} 不是有效数字`);
  if (value < min || value > max) fail(`${label} 超出允许范围`);
  return value;
}

function intNumber(value: unknown, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = finiteNumber(value, label, min, max);
  if (!Number.isInteger(n)) fail(`${label} 必须是整数`);
  return n;
}

function strValue(value: unknown, label: string, max = 2_000_000): string {
  if (typeof value !== 'string') fail(`${label} 必须是字符串`);
  if (value.length > max) fail(`${label} 超过长度上限`);
  return value;
}

function optionalString(value: unknown, label: string, max = 2_000_000): string | undefined {
  if (value === undefined || value === null) return undefined;
  return strValue(value, label, max);
}

function hex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

const SHA_CONST = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Pure(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15];
      const b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA_CONST[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  return Array.from(h, (n) => n.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
    return hex(new Uint8Array(digest));
  } catch {
    return sha256Pure(bytes);
  }
}

let crcTable: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function stripSensitiveFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripSensitiveFields(item)) as unknown as T;
  if (!isRecord(value)) return value;
  const out: UnknownRecord = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) continue;
    out[key] = stripSensitiveFields(item);
  }
  return out as T;
}

export function sanitizeSettingsForBackup(settings: AppSettings): BackupSettings {
  const clean = stripSensitiveFields(settings) as AppSettings;
  const { apiKey: _omitted, ...safeAi } = clean.ai ?? ({} as AIConfig);
  return { ...clean, ai: safeAi };
}

export function sanitizeSettingsRecord(raw: unknown): BackupSettings {
  const clean = stripSensitiveFields(raw);
  const merged = mergeSettings(clean);
  const { apiKey: _omitted, ...safeAi } = merged.ai;
  return { ...merged, ai: safeAi };
}

function looksUnsafeHtml(html: string): boolean {
  return /<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta|base|form|input|button|textarea|select|svg|math)\b|\son[a-z]+\s*=|\b(?:href|src|action|formaction|srcdoc)\s*=\s*['"]?\s*(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(
    html,
  );
}

export function sanitizeImportedBlockHtml(html: string): string {
  if (!looksUnsafeHtml(html)) return html;
  return sanitizeHtml(html);
}

function normalizeCoverUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return trimmed;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed) && trimmed.length <= 2000) return trimmed;
  return undefined;
}

function normalizeBlock(raw: unknown, chapterIndex: number, index: number): Block {
  const label = `书籍第 ${chapterIndex + 1} 章第 ${index + 1} 段`;
  if (!isRecord(raw)) fail(`${label} 格式无效`);
  const id = intNumber(raw.id, `${label} id`, 0, 10_000_000);
  const type = String(raw.type ?? '');
  if (!BLOCK_TYPES.has(type)) fail(`${label} 类型无效`);
  let html = strValue(raw.html ?? '', `${label} html`, 4_000_000);
  html = sanitizeImportedBlockHtml(html);
  const text = strValue(raw.text ?? '', `${label} text`, 8_000_000);
  const words = finiteNumber(raw.words ?? 0, `${label} words`, 0, 10_000_000);
  const wordStart = finiteNumber(raw.wordStart ?? 0, `${label} wordStart`, 0, 1_000_000_000);
  const wordEnd = finiteNumber(raw.wordEnd ?? wordStart, `${label} wordEnd`, 0, 1_000_000_000);
  const block: Block = { id, type: type as Block['type'], html, text, words, wordStart, wordEnd };
  if (raw.level !== undefined) {
    block.level = Math.min(6, Math.max(1, Math.floor(finiteNumber(raw.level, `${label} level`, 1, 6))));
  }
  return block;
}

function normalizeChapter(raw: unknown, index: number): Chapter {
  if (!isRecord(raw)) fail(`第 ${index + 1} 章格式无效`);
  const title = typeof raw.title === 'string' ? raw.title : `第 ${index + 1} 章`;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : `chapter-${index}`;
  if (!Array.isArray(raw.blocks)) fail(`第 ${index + 1} 章缺少段落`);
  if (raw.blocks.length > BACKUP_LIMITS.maxBlocksPerChapter) fail(`第 ${index + 1} 章段落数超过上限`);
  const seen = new Set<number>();
  const blocks: Block[] = [];
  for (let i = 0; i < raw.blocks.length; i += 1) {
    const block = normalizeBlock(raw.blocks[i], index, i);
    if (seen.has(block.id)) fail(`第 ${index + 1} 章存在重复段落 id`);
    seen.add(block.id);
    blocks.push(block);
  }
  const wordCount = finiteNumber(raw.wordCount ?? blocks.reduce((n, b) => n + b.words, 0), `第 ${index + 1} 章字数`, 0, 1_000_000_000);
  return { id, title, blocks, wordCount };
}

export function normalizeImportedBook(raw: unknown, index = 0): Book {
  if (!isRecord(raw)) fail(`第 ${index + 1} 本书格式无效`);
  const id = strValue(raw.id, `第 ${index + 1} 本书 id`, 200).trim();
  if (!id) fail(`第 ${index + 1} 本书缺少 id`);
  const format = String(raw.format ?? '');
  if (!BOOK_FORMATS.has(format)) fail(`《${String(raw.title ?? id)}》格式无效`);
  const language = LANGUAGES.has(String(raw.language)) ? (raw.language as BookLanguage) : 'zh';
  if (!Array.isArray(raw.chapters)) fail(`《${String(raw.title ?? id)}》缺少章节`);
  if (raw.chapters.length === 0 && format !== 'pdf') fail(`《${String(raw.title ?? id)}》没有章节`);
  if (raw.chapters.length > BACKUP_LIMITS.maxChaptersPerBook) fail(`《${String(raw.title ?? id)}》章节数超过上限`);
  const chapters: Chapter[] = raw.chapters.map((chapter, i) => normalizeChapter(chapter, i));
  const title = (typeof raw.title === 'string' ? raw.title : '').trim() || '未命名文档';
  const book: Book = {
    id,
    title,
    author: typeof raw.author === 'string' ? raw.author : '',
    description: typeof raw.description === 'string' ? raw.description.slice(0, 200_000) : '',
    language,
    format: format as BookFormat,
    coverStyle: Math.min(7, Math.max(0, Math.floor(typeof raw.coverStyle === 'number' && Number.isFinite(raw.coverStyle) ? raw.coverStyle : 0))),
    chapters,
    totalWords: finiteNumber(raw.totalWords ?? chapters.reduce((n, c) => n + c.wordCount, 0), `《${title}》总字数`, 0, 2_000_000_000),
    addedAt: finiteNumber(raw.addedAt ?? Date.now(), `《${title}》添加时间`, 0, 9_000_000_000_000),
  };
  const coverUrl = normalizeCoverUrl(raw.coverUrl);
  if (coverUrl) book.coverUrl = coverUrl;
  if (raw.pageCount !== undefined) book.pageCount = intNumber(raw.pageCount, `《${title}》页数`, 0, 1_000_000);
  if (raw.lastOpenedAt !== undefined) book.lastOpenedAt = finiteNumber(raw.lastOpenedAt, `《${title}》最近打开时间`, 0, 9_000_000_000_000);
  if (typeof raw.sourceFileName === 'string' && raw.sourceFileName) book.sourceFileName = raw.sourceFileName.slice(0, 500);
  if (raw.builtin === true) book.builtin = true;
  return book;
}

function normalizeProgress(raw: unknown, index: number): ReadingProgress {
  if (!isRecord(raw)) fail(`第 ${index + 1} 条阅读进度格式无效`);
  const bookId = strValue(raw.bookId, `阅读进度 ${index + 1} bookId`, 200);
  const chapterWordsRaw = isRecord(raw.chapterWords) ? raw.chapterWords : {};
  const chapterWords: Record<number, number> = {};
  for (const [key, value] of Object.entries(chapterWordsRaw)) {
    if (!/^\d+$/.test(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(`阅读进度 ${index + 1} 字数无效`);
    chapterWords[Number(key)] = value;
  }
  const out: ReadingProgress = {
    bookId,
    chapterIndex: intNumber(raw.chapterIndex ?? 0, `阅读进度 ${index + 1} chapterIndex`, 0, 100000),
    anchorBlockId: intNumber(raw.anchorBlockId ?? 0, `阅读进度 ${index + 1} anchorBlockId`, 0, 10_000_000),
    scrollRatio: Math.min(1, Math.max(0, finiteNumber(raw.scrollRatio ?? 0, `阅读进度 ${index + 1} scrollRatio`))),
    chapterWords,
    totalWordsRead: finiteNumber(raw.totalWordsRead ?? 0, `阅读进度 ${index + 1} totalWordsRead`, 0, 2_000_000_000),
    percent: Math.min(100, Math.max(0, finiteNumber(raw.percent ?? 0, `阅读进度 ${index + 1} percent`))),
    lastReadAt: finiteNumber(raw.lastReadAt ?? Date.now(), `阅读进度 ${index + 1} lastReadAt`, 0, 9_000_000_000_000),
  };
  if (raw.finishedAt !== undefined) {
    out.finishedAt = finiteNumber(raw.finishedAt, `阅读进度 ${index + 1} finishedAt`, 0, 9_000_000_000_000);
  }
  return out;
}

function normalizeSession(raw: unknown, index: number): ReadingSession {
  if (!isRecord(raw)) fail(`第 ${index + 1} 条阅读会话格式无效`);
  const language = LANGUAGES.has(String(raw.language)) ? (raw.language as BookLanguage) : 'zh';
  const out: ReadingSession = {
    id: strValue(raw.id, `阅读会话 ${index + 1} id`, 200),
    bookId: strValue(raw.bookId, `阅读会话 ${index + 1} bookId`, 200),
    bookTitle: strValue(raw.bookTitle ?? '', `阅读会话 ${index + 1} 书名`, 500),
    startedAt: finiteNumber(raw.startedAt, `阅读会话 ${index + 1} startedAt`, 0, 9_000_000_000_000),
    endedAt: finiteNumber(raw.endedAt, `阅读会话 ${index + 1} endedAt`, 0, 9_000_000_000_000),
    activeMs: finiteNumber(raw.activeMs ?? 0, `阅读会话 ${index + 1} activeMs`, 0, 9_000_000_000_000),
    wordsRead: finiteNumber(raw.wordsRead ?? 0, `阅读会话 ${index + 1} wordsRead`, 0, 2_000_000_000),
    language,
  };
  if (!out.id) fail(`阅读会话 ${index + 1} 缺少 id`);
  if (raw.targetLanguage !== undefined) out.targetLanguage = strValue(raw.targetLanguage, `阅读会话 ${index + 1} targetLanguage`, 200);
  return out;
}

export function normalizeLegacyAnnotation(raw: unknown, index = 0): Annotation {
  if (!isRecord(raw)) fail(`第 ${index + 1} 条整段标注格式无效`);
  const id = strValue(raw.id, `第 ${index + 1} 条标注 id`, 200);
  const bookId = strValue(raw.bookId, `第 ${index + 1} 条标注 bookId`, 200);
  if (!id || !bookId) fail(`第 ${index + 1} 条标注缺少 id 或 bookId`);
  const type = String(raw.type ?? '');
  if (!ANNOTATION_TYPES.has(type)) fail(`第 ${index + 1} 条标注类型无效`);
  const out: Annotation = {
    id,
    bookId,
    chapterIndex: intNumber(raw.chapterIndex, `第 ${index + 1} 条标注 chapterIndex`, 0, 100000),
    blockId: intNumber(raw.blockId, `第 ${index + 1} 条标注 blockId`, 0, 10_000_000),
    type: type as Annotation['type'],
    text: strValue(raw.text ?? '', `第 ${index + 1} 条标注摘录`, 2_000_000),
    createdAt: finiteNumber(raw.createdAt ?? Date.now(), `第 ${index + 1} 条标注创建时间`, 0, 9_000_000_000_000),
  };
  if (raw.note !== undefined && raw.note !== null) {
    const note = strValue(raw.note, `第 ${index + 1} 条标注笔记`, 200_000).trim();
    if (note) out.note = note;
  }
  return out;
}

function normalizeTranslation(raw: unknown, index: number): TranslationEntry {
  if (!isRecord(raw)) fail(`第 ${index + 1} 条译文格式无效`);
  const bookId = strValue(raw.bookId, `译文 ${index + 1} bookId`, 200);
  const targetLanguage = strValue(raw.targetLanguage, `译文 ${index + 1} 语言`, 200);
  const chapterIndex = intNumber(raw.chapterIndex, `译文 ${index + 1} chapterIndex`, 0, 100000);
  const blockId = intNumber(raw.blockId, `译文 ${index + 1} blockId`, 0, 10_000_000);
  const key = strValue(raw.key ?? `${bookId}:${chapterIndex}:${targetLanguage}:${blockId}`, `译文 ${index + 1} key`, 500);
  return {
    key,
    bookId,
    chapterIndex,
    targetLanguage,
    blockId,
    text: strValue(raw.text, `译文 ${index + 1} 正文`, 2_000_000),
    model: strValue(raw.model ?? '', `译文 ${index + 1} model`, 500),
    createdAt: finiteNumber(raw.createdAt ?? Date.now(), `译文 ${index + 1} 创建时间`, 0, 9_000_000_000_000),
  };
}

function assertUnique<T>(items: T[], getKey: (item: T) => string, label: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const key = getKey(item);
    if (seen.has(key)) fail(`${label} 存在重复记录`);
    seen.add(key);
  }
}

interface BookLookup {
  books: Map<string, Book>;
  lengths: Map<string, Map<number, number>>;
}

function buildBookLookup(books: Book[]): BookLookup {
  const map = new Map<string, Book>();
  const lengths = new Map<string, Map<number, number>>();
  for (const book of books) {
    map.set(book.id, book);
    book.chapters.forEach((chapter, chapterIndex) => {
      const blocks = new Map<number, number>();
      for (const block of chapter.blocks) blocks.set(block.id, block.text.length);
      lengths.set(`${book.id}:${chapterIndex}`, blocks);
    });
  }
  return { books: map, lengths };
}

function checkBlockRef(lookup: BookLookup, bookId: string, chapterIndex: number, blockId: number, label: string): number {
  const book = lookup.books.get(bookId);
  if (!book) fail(`${label} 引用了不存在的书籍`);
  if (chapterIndex < 0 || chapterIndex >= book.chapters.length) fail(`${label} 引用了不存在的章节`);
  const blocks = lookup.lengths.get(`${bookId}:${chapterIndex}`);
  const textLength = blocks?.get(blockId);
  if (textLength === undefined) fail(`${label} 引用了不存在的段落`);
  return textLength;
}

function validateZipData(
  data: Omit<BackupPayload, 'sources' | 'kind' | 'manifest'>,
  manifest: BackupManifest,
  sourceFiles: Map<string, { bytes: Uint8Array; meta: BackupManifestFile }>,
  sourceBooks: Map<string, BackupManifestBook>,
): Map<string, BackupSource> {
  assertUnique(data.books, (b) => b.id, '书籍');
  const lookup = buildBookLookup(data.books);
  assertUnique(data.progress, (p) => p.bookId, '阅读进度');
  assertUnique(data.sessions, (s) => s.id, '阅读会话');
  assertUnique(data.annotations, (a) => a.id, '整段标注');
  assertUnique(data.selectionAnnotations, (a) => a.id, '选区标注');
  assertUnique(data.translations, (t) => t.key, '译文');
  assertUnique(data.vocabulary, (v) => v.id, '生词');
  if (data.dictionaries) assertUnique(data.dictionaries, (d) => d.id, '词典包');

  const manifestIds = new Set<string>();
  assertUnique(manifest.books, (b) => b.id, '清单书籍');
  for (const entry of manifest.books) {
    manifestIds.add(entry.id);
    const book = lookup.books.get(entry.id);
    if (!book) fail(`清单书籍 ${entry.id} 在 books.json 中不存在`);
    if (entry.title !== book.title) fail(`清单书名与书籍记录不一致`);
    if (entry.format !== book.format) fail(`清单格式与书籍记录不一致`);
  }
  for (const book of data.books) {
    if (!manifestIds.has(book.id)) fail(`书籍《${book.title}》未出现在备份清单`);
  }

  for (const progress of data.progress) {
    const book = lookup.books.get(progress.bookId);
    if (!book) fail(`阅读进度引用了不存在的书籍 ${progress.bookId}`);
    if (book.format === 'pdf') continue;
    if (progress.chapterIndex >= book.chapters.length) fail(`阅读进度章节超出《${book.title}》范围`);
    if (progress.anchorBlockId > 0) checkBlockRef(lookup, progress.bookId, progress.chapterIndex, progress.anchorBlockId, '阅读进度');
  }
  for (const annotation of data.annotations) {
    checkBlockRef(lookup, annotation.bookId, annotation.chapterIndex, annotation.blockId, `整段标注（${annotation.type}）`);
  }
  for (const selection of data.selectionAnnotations) {
    const lookupBook = lookup.books.get(selection.bookId);
    if (!lookupBook) fail('选区标注引用了不存在的书籍');
    if (selection.chapterIndex >= lookupBook.chapters.length) fail('选区标注章节超出范围');
    for (const range of selection.ranges) {
      const textLength = checkBlockRef(lookup, selection.bookId, selection.chapterIndex, range.blockId, '选区标注');
      if (range.end > textLength) fail('选区标注偏移超出段落文本范围');
    }
  }
  for (const translation of data.translations) {
    checkBlockRef(lookup, translation.bookId, translation.chapterIndex, translation.blockId, '译文');
  }
  for (const entry of data.vocabulary) {
    if (entry.bookId && !lookup.books.has(entry.bookId)) fail(`生词“${entry.word}”引用了不存在的书籍`);
  }

  const sources = new Map<string, BackupSource>();
  for (const entry of manifest.books) {
    if (!entry.source) {
      if (entry.originalAvailable) fail('备份清单原始文件标记不一致');
      continue;
    }
    if (!entry.originalAvailable) fail('备份清单原始文件标记不一致');
    const src = entry.source;
    const file = sourceFiles.get(src.path);
    const manifestFile = sourceFiles.get(src.path)?.meta;
    if (!file || !manifestFile) fail(`书籍《${entry.title}》的原始文件缺失`);
    if (manifestFile.bookId !== entry.id) fail('原始文件与书籍对应关系不一致');
    const expectedRole = entry.format === 'pdf' ? 'pdf-source' : 'book-source';
    if (manifestFile.role !== expectedRole) fail('原始文件类型与书籍格式不一致');
    if (src.size !== manifestFile.size || src.sha256 !== manifestFile.sha256) fail('原始文件校验信息不一致');
    if (src.path !== `files/books/${encodeURIComponent(entry.id)}.${SOURCE_EXT[entry.format]}`) fail('原始文件路径与书籍不匹配');
    if (src.sha256 !== (sourceFiles.get(src.path)?.meta.sha256 ?? '')) fail('原始文件哈希不一致');
    const book = lookup.books.get(entry.id)!;
    const rawBytes = file.bytes;
    if (entry.format === 'pdf') {
      const head = new TextDecoder('latin1').decode(rawBytes.subarray(0, Math.min(5, rawBytes.length)));
      if (head !== '%PDF-') fail(`《${entry.title}》的 PDF 原始文件头无效`);
    } else if (entry.format === 'epub' || entry.format === 'cbz' || entry.format === 'docx') {
      if (rawBytes.length < 4 || rawBytes[0] !== 0x50 || rawBytes[1] !== 0x4b) fail(`《${entry.title}》的压缩包原始文件头无效`);
    } else if (entry.format === 'fb2') {
      const head = new TextDecoder('utf-8').decode(rawBytes.subarray(0, Math.min(rawBytes.length, 4096)));
      if (!/<FictionBook\b/i.test(head)) fail(`《${entry.title}》的 FB2 原始文件头无效`);
    } else if (entry.format === 'rtf') {
      const head = new TextDecoder('latin1').decode(rawBytes.subarray(0, Math.min(rawBytes.length, 512)));
      if (!/^\s*\{\\rtf(?![a-zA-Z])/i.test(head.replace(/^\uFEFF/, ''))) fail(`《${entry.title}》的 RTF 原始文件头无效`);
    } else if (entry.format === 'mobi') {
      if (rawBytes.length < 68) fail(`《${entry.title}》的 MOBI 原始文件头无效`);
      const head = new TextDecoder('latin1').decode(rawBytes.subarray(60, 68));
      if (head !== 'BOOKMOBI') fail(`《${entry.title}》的 MOBI 原始文件头无效`);
    } else if (rawBytes.length === 0) {
      fail(`《${entry.title}》的原始文件为空`);
    }
    const fileBook = sourceBooks.get(src.path);
    if (!fileBook || fileBook.id !== book.id) fail('原始文件未被清单书籍引用');
    sources.set(book.id, {
      bytes: rawBytes,
      sha256: src.sha256,
      fileName: src.fileName,
      mediaType: src.mediaType,
      kind: entry.format === 'pdf' ? 'pdf' : 'book',
    });
  }
  return sources;
}

export function normalizeBackupSettings(raw: unknown): BackupSettings {
  const clean = stripSensitiveFields(raw ?? {});
  const merged = mergeSettings(clean);
  const { apiKey: _omitted, ...safeAi } = merged.ai;
  return { ...merged, ai: safeAi };
}

export async function buildBackupArchive(input: BackupBuildInput): Promise<{ data: Uint8Array; manifest: BackupManifest }> {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const settings = sanitizeSettingsForBackup(input.settings);
  const books = input.books;
  const bookFiles = new Map(input.bookFiles.map((f) => [f.bookId, f]));
  const pdfFiles = new Map(input.pdfFiles.map((f) => [f.bookId, f]));
  const zip = new JSZip();
  const files: BackupManifestFile[] = [];
  const manifestBooks: BackupManifestBook[] = [];

  const addJson = async (path: string, role: string, value: unknown): Promise<void> => {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const sha256 = await sha256Hex(bytes);
    zip.file(path, bytes, { binary: true, createFolders: false });
    files.push({ path, role, size: bytes.length, sha256 });
  };

  await addJson('data/settings.json', 'settings', settings);
  await addJson('data/books.json', 'books', books);
  await addJson('data/progress.json', 'progress', input.progress);
  await addJson('data/sessions.json', 'sessions', input.sessions);
  await addJson('data/annotations.json', 'annotations', input.annotations);
  await addJson('data/selectionAnnotations.json', 'selectionAnnotations', input.selectionAnnotations);
  await addJson('data/translations.json', 'translations', input.translations);
  await addJson('data/vocabulary.json', 'vocabulary', input.vocabulary);
  const dictionaries = input.dictionaries ?? [];
  if (dictionaries.length > 0) await addJson('data/dictionaries.json', 'dictionaries', dictionaries);

  let originalFiles = 0;
  for (const book of books) {
    let bytes: Uint8Array | null = null;
    let fileName = book.sourceFileName || `${book.id}.${SOURCE_EXT[book.format]}`;
    let mediaType = 'application/octet-stream';
    if (book.format === 'pdf') {
      const record = pdfFiles.get(book.id);
      if (record) {
        bytes = record.data instanceof Uint8Array ? record.data : new Uint8Array(record.data);
        mediaType = 'application/pdf';
      }
    } else {
      const record = bookFiles.get(book.id);
      if (record) {
        bytes = record.data instanceof Uint8Array ? record.data : new Uint8Array(record.data);
        fileName = record.fileName || fileName;
        mediaType = record.mediaType || mediaType;
      }
    }
    let source: BackupManifestSource | null = null;
    if (bytes && bytes.length > 0) {
      if (bytes.length > BACKUP_LIMITS.maxEntryBytes) fail(`《${book.title}》源文件超过单文件上限`);
      const sha256 = await sha256Hex(bytes);
      const path = `files/books/${encodeURIComponent(book.id)}.${SOURCE_EXT[book.format]}`;
      zip.file(path, bytes, { binary: true, createFolders: false });
      source = { path, size: bytes.length, sha256, fileName, mediaType };
      files.push({ path, role: book.format === 'pdf' ? 'pdf-source' : 'book-source', size: bytes.length, sha256, bookId: book.id });
      originalFiles += 1;
    }
    manifestBooks.push({
      id: book.id,
      title: book.title,
      format: book.format,
      originalAvailable: !!source,
      source,
    });
  }

  const totalUncompressedBytes = files.reduce((n, f) => n + f.size, 0);
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_NAME,
    appVersion: input.appVersion,
    exportedAt,
    credentialsExcluded: true,
    summary: {
      books: books.length,
      originalFiles,
      progress: input.progress.length,
      sessions: input.sessions.length,
      annotations: input.annotations.length,
      bookmarks: input.annotations.filter((a) => a.type === 'bookmark').length,
      selectionAnnotations: input.selectionAnnotations.length,
      translations: input.translations.length,
      vocabulary: input.vocabulary.length,
      dictionaries: dictionaries.length,
      totalUncompressedBytes,
    },
    books: manifestBooks,
    files,
  };
  zip.file(BACKUP_MANIFEST_PATH, new TextEncoder().encode(JSON.stringify(manifest, null, 2)), {
    binary: true,
    createFolders: false,
  });
  const data = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'DOS',
  });
  return { data, manifest };
}

interface ZipEntryInfo {
  name: string;
  flags: number;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function decodeZipName(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function assertSafeEntryName(name: string, allowDirectory = false): void {
  if (!name || name.length > 500) fail('ZIP 包含无效文件名');
  if (/[\u0000-\u001f\u007f]/.test(name)) fail('ZIP 文件名包含控制字符');
  if (name.startsWith('/') || name.startsWith('\\') || /^[a-zA-Z]:/.test(name)) fail('ZIP 包含绝对路径，已拒绝');
  if (name.includes('\\')) fail('ZIP 路径包含反斜杠，已拒绝');
  const isDirectory = name.endsWith('/');
  if (isDirectory && !allowDirectory) fail('ZIP 包含目录项，已拒绝');
  const checkName = isDirectory ? name.slice(0, -1) : name;
  const parts = checkName.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) fail('ZIP 包含路径穿越或非法片段，已拒绝');
}

export function inspectZipContainer(bytes: Uint8Array): ZipEntryInfo[] {
  const len = bytes.length;
  if (len < 22) fail('ZIP 文件过小或已损坏');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const minPos = Math.max(0, len - 22 - 65535);
  for (let pos = len - 22; pos >= minPos; pos -= 1) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocd = pos;
      break;
    }
  }
  if (eocd < 0) fail('ZIP 结构损坏：未找到中央目录结束记录');
  const disk = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const commentLen = view.getUint16(eocd + 20, true);
  if (disk !== 0 || cdDisk !== 0) fail('不支持分卷 ZIP');
  if (diskEntries === 0xffff || totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('暂不支持 ZIP64 备份');
  if (eocd + 22 + commentLen !== len) fail('ZIP 结构损坏：结束记录长度不一致');
  if (totalEntries === 0) fail('ZIP 为空');
  if (totalEntries > BACKUP_LIMITS.maxEntries) fail('ZIP 条目数超过上限');
  if (cdOffset + cdSize > eocd) fail('ZIP 结构损坏：中央目录越界');

  const entries: ZipEntryInfo[] = [];
  const names = new Set<string>();
  let cursor = cdOffset;
  let totalUncompressed = 0;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) fail('ZIP 结构损坏：中央目录条目越界');
    if (view.getUint32(cursor, true) !== 0x02014b50) fail('ZIP 结构损坏：中央目录签名无效');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    if (flags & 0x1) fail('不支持加密 ZIP');
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) fail('暂不支持 ZIP64 备份');
    if (method !== 0 && method !== 8) fail('ZIP 使用了不支持的压缩方式');
    if (cursor + 46 + nameLen + extraLen + commentLength > cdOffset + cdSize) fail('ZIP 结构损坏：条目名越界');
    const name = decodeZipName(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const isDirectory = name.endsWith('/');
    assertSafeEntryName(name, true);
    if (names.has(name)) fail(`ZIP 包含重复条目：${name}`);
    names.add(name);
    if (isDirectory) {
      if (uncompressedSize !== 0 || compressedSize !== 0 || method !== 0) fail('ZIP 目录条目无效');
      cursor += 46 + nameLen + extraLen + commentLength;
      continue;
    }
    if (uncompressedSize > BACKUP_LIMITS.maxEntryBytes) fail(`ZIP 条目解压大小超过单文件上限（${name}）`);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > BACKUP_LIMITS.maxTotalUncompressedBytes) fail('ZIP 解压总量超过上限');
    if (name === BACKUP_MANIFEST_PATH && uncompressedSize > BACKUP_LIMITS.maxManifestBytes) fail('备份清单超过大小上限');
    if (method === 8 && uncompressedSize >= BACKUP_LIMITS.ratioCheckMinBytes) {
      if (compressedSize === 0 || uncompressedSize / compressedSize > BACKUP_LIMITS.maxCompressionRatio) {
        fail('ZIP 压缩比异常，疑似压缩炸弹');
      }
    }
    if (method === 0 && compressedSize !== uncompressedSize) fail('ZIP 存储条目大小不一致');

    if (localOffset + 30 > cdOffset) fail('ZIP 结构损坏：本地文件头越界');
    if (view.getUint32(localOffset, true) !== 0x04034b50) fail('ZIP 结构损坏：本地文件头签名无效');
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localCrc = view.getUint32(localOffset + 14, true);
    const localCompressed = view.getUint32(localOffset + 18, true);
    const localUncompressed = view.getUint32(localOffset + 22, true);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    if (localOffset + 30 + localNameLen + localExtraLen + compressedSize > cdOffset) fail('ZIP 结构损坏：压缩数据越界');
    const localName = decodeZipName(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLen));
    if (localName !== name) fail('ZIP 本地文件头与中央目录文件名不一致');
    if (localMethod !== method) fail('ZIP 压缩方式与中央目录不一致');
    if (!(flags & 0x8)) {
      if (localCrc !== crc || localCompressed !== compressedSize || localUncompressed !== uncompressedSize) {
        fail('ZIP 条目声明大小不一致');
      }
    }

    entries.push({ name, flags, method, crc32: crc, compressedSize, uncompressedSize, localHeaderOffset: localOffset });
    cursor += 46 + nameLen + extraLen + commentLength;
  }
  if (cursor !== cdOffset + cdSize) fail('ZIP 结构损坏：中央目录长度不一致');
  return entries;
}

function parseJsonBytes(bytes: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail(`${label} 不是有效的 UTF-8 JSON`);
  }
}

function validateManifest(raw: unknown): BackupManifest {
  if (!isRecord(raw)) fail('备份清单格式无效');
  if (raw.format !== BACKUP_FORMAT) fail('不是 Read I.N.G 备份文件');
  if (raw.schemaVersion !== BACKUP_SCHEMA_VERSION) fail(`不支持的备份版本：${String(raw.schemaVersion ?? '缺失')}`);
  if (raw.app !== BACKUP_APP_NAME) fail('备份应用标识无效');
  if (typeof raw.appVersion !== 'string' || !raw.appVersion) fail('备份缺少应用版本');
  if (typeof raw.exportedAt !== 'string' || !Number.isFinite(Date.parse(raw.exportedAt))) fail('备份导出时间无效');
  if (raw.credentialsExcluded !== undefined && raw.credentialsExcluded !== true) fail('备份清单凭据声明无效');
  if (!Array.isArray(raw.books)) fail('备份清单缺少书籍列表');
  if (!Array.isArray(raw.files)) fail('备份清单缺少文件列表');
  const files: BackupManifestFile[] = [];
  const paths = new Set<string>();
  for (const item of raw.files) {
    if (!isRecord(item)) fail('备份清单文件条目无效');
    const path = strValue(item.path, '清单文件路径', 500);
    assertSafeEntryName(path);
    if (paths.has(path)) fail('备份清单包含重复文件路径');
    paths.add(path);
    const role = strValue(item.role, '清单文件角色', 50);
    const size = intNumber(item.size, `清单文件大小（${path}）`, 0, BACKUP_LIMITS.maxEntryBytes);
    const sha256 = strValue(item.sha256, `清单文件哈希（${path}）`, 64);
    if (!SHA256_RE.test(sha256)) fail('备份清单包含无效 SHA-256');
    const entry: BackupManifestFile = { path, role, size, sha256 };
    if (item.bookId !== undefined) entry.bookId = strValue(item.bookId, '清单文件 bookId', 200);
    files.push(entry);
  }
  const books: BackupManifestBook[] = [];
  for (const item of raw.books) {
    if (!isRecord(item)) fail('备份清单书籍条目无效');
    const id = strValue(item.id, '清单书籍 id', 200);
    const title = strValue(item.title, '清单书名', 1000);
    const format = String(item.format ?? '');
    if (!BOOK_FORMATS.has(format)) fail(`清单书籍格式无效：${title}`);
    if (typeof item.originalAvailable !== 'boolean') fail('备份清单缺少原始文件标记');
    let source: BackupManifestSource | null = null;
    if (item.source !== null && item.source !== undefined) {
      if (!isRecord(item.source)) fail('备份清单源文件条目无效');
      const path = strValue(item.source.path, '源文件路径', 500);
      assertSafeEntryName(path);
      source = {
        path,
        size: intNumber(item.source.size, '源文件大小', 0, BACKUP_LIMITS.maxEntryBytes),
        sha256: strValue(item.source.sha256, '源文件哈希', 64),
        fileName: strValue(item.source.fileName ?? '', '源文件名', 500),
        mediaType: strValue(item.source.mediaType ?? 'application/octet-stream', '源文件类型', 200),
      };
      if (!SHA256_RE.test(source.sha256)) fail('备份清单源文件哈希无效');
    }
    books.push({ id, title, format: format as BookFormat, originalAvailable: item.originalAvailable, source });
  }
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_NAME,
    appVersion: raw.appVersion,
    exportedAt: raw.exportedAt,
    credentialsExcluded: true,
    summary: isRecord(raw.summary)
      ? {
          books: Number(raw.summary.books) || 0,
          originalFiles: Number(raw.summary.originalFiles) || 0,
          progress: Number(raw.summary.progress) || 0,
          sessions: Number(raw.summary.sessions) || 0,
          annotations: Number(raw.summary.annotations) || 0,
          bookmarks: Number(raw.summary.bookmarks) || 0,
          selectionAnnotations: Number(raw.summary.selectionAnnotations) || 0,
          translations: Number(raw.summary.translations) || 0,
          vocabulary: Number(raw.summary.vocabulary) || 0,
          dictionaries: Number(raw.summary.dictionaries) || 0,
          totalUncompressedBytes: Number(raw.summary.totalUncompressedBytes) || 0,
        }
      : {
          books: books.length,
          originalFiles: books.filter((b) => b.source).length,
          progress: 0,
          sessions: 0,
          annotations: 0,
          bookmarks: 0,
          selectionAnnotations: 0,
          translations: 0,
          vocabulary: 0,
          dictionaries: 0,
          totalUncompressedBytes: files.reduce((n, f) => n + f.size, 0),
        },
    books,
    files,
  };
}

export async function parseBackupZip(bytes: Uint8Array): Promise<BackupPayload> {
  if (bytes.length > BACKUP_LIMITS.maxZipBytes) fail('备份文件超过大小上限');
  const entries = inspectZipContainer(bytes);
  const entryMap = new Map(entries.map((entry) => [entry.name, entry]));
  if (!entryMap.has(BACKUP_MANIFEST_PATH)) fail('备份缺少 read-ing-backup.json 清单');
  const zip = await JSZip.loadAsync(bytes).catch(() => fail('ZIP 解压失败或文件已损坏'));
  const readEntry = async (entry: ZipEntryInfo): Promise<Uint8Array> => {
    const file = zip.file(entry.name);
    if (!file) fail(`ZIP 缺少条目：${entry.name}`);
    if (entry.uncompressedSize > BACKUP_LIMITS.maxEntryBytes) fail('ZIP 条目超过大小上限');
    let data: Uint8Array;
    try {
      data = await file.async('uint8array');
    } catch {
      fail(`ZIP 条目解压失败：${entry.name}`);
    }
    if (data.length !== entry.uncompressedSize) fail(`ZIP 条目实际解压大小与声明不一致：${entry.name}`);
    if (data.length > BACKUP_LIMITS.maxEntryBytes) fail('ZIP 条目超过大小上限');
    if (crc32(data) !== entry.crc32) fail(`ZIP 条目 CRC 校验失败：${entry.name}`);
    return data;
  };

  const manifestEntry = entryMap.get(BACKUP_MANIFEST_PATH)!;
  const manifestBytes = await readEntry(manifestEntry);
  const manifest = validateManifest(parseJsonBytes(manifestBytes, '备份清单'));

  const declaredPaths = new Set<string>([BACKUP_MANIFEST_PATH]);
  const filesByPath = new Map<string, BackupManifestFile>();
  for (const file of manifest.files) {
    if (declaredPaths.has(file.path)) fail('备份清单包含重复文件');
    declaredPaths.add(file.path);
    filesByPath.set(file.path, file);
  }
  for (const name of entryMap.keys()) {
    if (!declaredPaths.has(name)) fail(`ZIP 包含未声明的文件：${name}`);
  }
  for (const entry of manifest.files) {
    if (!entryMap.has(entry.path)) fail(`ZIP 缺少清单声明的文件：${entry.path}`);
  }

  const rolePaths = new Map<string, string>();
  for (const item of DATA_ROLES) rolePaths.set(item.role, item.path);
  const dataFiles = new Map<string, Uint8Array>();
  const sourceFiles = new Map<string, { bytes: Uint8Array; meta: BackupManifestFile }>();
  let totalBytes = 0;
  for (const file of manifest.files) {
    const entry = entryMap.get(file.path)!;
    if (entry.uncompressedSize !== file.size) fail(`文件大小与清单不一致：${file.path}`);
    const bytes = await readEntry(entry);
    totalBytes += bytes.length;
    if (bytes.length > BACKUP_LIMITS.maxTotalUncompressedBytes || totalBytes > BACKUP_LIMITS.maxTotalUncompressedBytes) {
      fail('备份解压总量超过上限');
    }
    const digest = await sha256Hex(bytes);
    if (digest !== file.sha256) fail(`文件 SHA-256 校验失败：${file.path}`);
    if (file.role === 'book-source' || file.role === 'pdf-source') {
      if (!file.bookId) fail('原始文件缺少书籍编号');
      sourceFiles.set(file.path, { bytes, meta: file });
    } else if (rolePaths.has(file.role)) {
      const expected = rolePaths.get(file.role);
      if (file.path !== expected) fail(`备份数据类型与路径不一致：${file.role}`);
      if (file.bookId !== undefined) fail('数据文件不应包含书籍编号');
      dataFiles.set(file.role, bytes);
    } else {
      fail(`备份包含未知文件类型：${file.role}`);
    }
  }
  for (const item of DATA_ROLES) {
    if (!item.optional && !dataFiles.has(item.role)) fail(`备份缺少数据文件：${item.path}`);
    if (dataFiles.has(item.role) && filesByPath.get(item.path)?.role !== item.role) fail('备份数据文件映射无效');
  }

  const settingsRaw = dataFiles.has('settings') ? parseJsonBytes(dataFiles.get('settings')!, '设置') : {};
  const booksRaw = parseJsonBytes(dataFiles.get('books')!, '书籍');
  if (!Array.isArray(booksRaw)) fail('书籍数据格式无效');
  if (booksRaw.length > BACKUP_LIMITS.maxBooks) fail('备份书籍数量超过上限');
  const books = booksRaw.map((raw, i) => normalizeImportedBook(raw, i));

  const progressRaw = parseJsonBytes(dataFiles.get('progress')!, '阅读进度');
  if (!Array.isArray(progressRaw)) fail('阅读进度格式无效');
  const progress = progressRaw.map((raw, i) => normalizeProgress(raw, i));

  const sessionsRaw = parseJsonBytes(dataFiles.get('sessions')!, '阅读会话');
  if (!Array.isArray(sessionsRaw)) fail('阅读会话格式无效');
  if (sessionsRaw.length > BACKUP_LIMITS.maxSessions) fail('阅读会话数量超过上限');
  const sessions = sessionsRaw.map((raw, i) => normalizeSession(raw, i));

  const annotationsRaw = parseJsonBytes(dataFiles.get('annotations')!, '整段标注');
  if (!Array.isArray(annotationsRaw)) fail('整段标注格式无效');
  if (annotationsRaw.length > BACKUP_LIMITS.maxAnnotations) fail('整段标注数量超过上限');
  const annotations = annotationsRaw.map((raw, i) => normalizeLegacyAnnotation(raw, i));

  const selectionsRaw = dataFiles.has('selectionAnnotations') ? parseJsonBytes(dataFiles.get('selectionAnnotations')!, '选区标注') : [];
  if (!Array.isArray(selectionsRaw)) fail('选区标注格式无效');
  if (selectionsRaw.length > BACKUP_LIMITS.maxSelectionAnnotations) fail('选区标注数量超过上限');
  const selectionAnnotations: SelectionAnnotation[] = [];
  selectionsRaw.forEach((raw, i) => {
    const normalized = normalizeSelectionAnnotation(raw);
    if (!normalized) fail(`第 ${i + 1} 条选区标注格式无效`);
    selectionAnnotations.push(normalized);
  });

  const translationsRaw = dataFiles.has('translations') ? parseJsonBytes(dataFiles.get('translations')!, '译文') : [];
  if (!Array.isArray(translationsRaw)) fail('译文格式无效');
  if (translationsRaw.length > BACKUP_LIMITS.maxTranslations) fail('译文数量超过上限');
  const translations = translationsRaw.map((raw, i) => normalizeTranslation(raw, i));

  const vocabularyRaw = dataFiles.has('vocabulary') ? parseJsonBytes(dataFiles.get('vocabulary')!, '生词本') : [];
  if (!Array.isArray(vocabularyRaw)) fail('生词本格式无效');
  if (vocabularyRaw.length > BACKUP_LIMITS.maxAnnotations) fail('生词数量超过上限');
  const vocabulary: VocabularyEntry[] = [];
  vocabularyRaw.forEach((raw, i) => {
    const normalized = normalizeVocabularyEntry(raw);
    if (!normalized) fail(`第 ${i + 1} 条生词格式无效`);
    vocabulary.push(normalized);
  });

  let dictionaries: DictionaryPackage[] = [];
  if (dataFiles.has('dictionaries')) {
    const dictionariesRaw = parseJsonBytes(dataFiles.get('dictionaries')!, '词典包');
    if (!Array.isArray(dictionariesRaw)) fail('词典包格式无效');
    if (dictionariesRaw.length > DICTIONARY_LIMITS.maxPackages) fail('词典包数量超过上限');
    dictionaries = dictionariesRaw.map((raw, i) => {
      try {
        return normalizeDictionaryPackage(raw);
      } catch (err) {
        return fail(`第 ${i + 1} 个词典包格式无效：${err instanceof Error ? err.message : '未知错误'}`);
      }
    });
  }

  const sourceBooks = new Map<string, BackupManifestBook>();
  for (const entry of manifest.books) {
    if (entry.source) {
      if (sourceBooks.has(entry.source.path)) fail('备份清单原始文件重复引用');
      sourceBooks.set(entry.source.path, entry);
    }
  }
  for (const path of sourceFiles.keys()) {
    if (!sourceBooks.has(path)) fail(`原始文件未被任何书籍引用：${path}`);
  }
  const data = {
    settings: normalizeBackupSettings(settingsRaw),
    books,
    progress,
    sessions,
    annotations,
    selectionAnnotations,
    translations,
    vocabulary,
    dictionaries,
  };
  const sources = validateZipData(data, manifest, sourceFiles, sourceBooks);
  return { kind: 'zip', manifest, ...data, sources };
}

export async function parseLegacyJson(bytes: Uint8Array): Promise<LegacyJsonPayload> {
  if (bytes.length > BACKUP_LIMITS.maxLegacyJsonBytes) fail('JSON 备份超过大小上限');
  const raw = parseJsonBytes(bytes, 'JSON 备份');
  if (!isRecord(raw)) fail('JSON 备份格式无效');
  if (raw.app !== BACKUP_APP_NAME || raw.version !== 1) fail('不是受支持的旧版 Read I.N.G JSON 备份');
  if (!Array.isArray(raw.books)) fail('JSON 备份缺少书籍元数据列表');
  if (!Array.isArray(raw.progress)) fail('JSON 备份缺少阅读进度');
  if (!Array.isArray(raw.sessions)) fail('JSON 备份缺少阅读会话');
  if (!Array.isArray(raw.annotations)) fail('JSON 备份缺少标注');
  const bookMetas: Array<{ id: string; title: string; format?: string }> = [];
  const metaIds = new Set<string>();
  for (const item of raw.books) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id) fail('JSON 备份书籍元数据无效');
    if (metaIds.has(item.id)) fail('JSON 备份书籍元数据重复');
    metaIds.add(item.id);
    bookMetas.push({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : '未命名文档',
      format: typeof item.format === 'string' ? item.format : undefined,
    });
  }
  if (raw.progress.length > BACKUP_LIMITS.maxBooks) fail('JSON 备份进度数量超过上限');
  if (raw.sessions.length > BACKUP_LIMITS.maxSessions) fail('JSON 备份会话数量超过上限');
  if (raw.annotations.length > BACKUP_LIMITS.maxAnnotations) fail('JSON 备份标注数量超过上限');
  const progress = raw.progress.map((item, i) => normalizeProgress(item, i));
  const sessions = raw.sessions.map((item, i) => normalizeSession(item, i));
  const annotations = raw.annotations.map((item, i) => normalizeLegacyAnnotation(item, i));
  const selectionRaw = raw.selectionAnnotations === undefined ? [] : raw.selectionAnnotations;
  if (!Array.isArray(selectionRaw)) fail('JSON 备份选区标注格式无效');
  if (selectionRaw.length > BACKUP_LIMITS.maxSelectionAnnotations) fail('JSON 备份选区标注数量超过上限');
  const selectionAnnotations: SelectionAnnotation[] = [];
  selectionRaw.forEach((item, i) => {
    const normalized = normalizeSelectionAnnotation(item);
    if (!normalized) fail(`JSON 备份第 ${i + 1} 条选区标注格式无效`);
    selectionAnnotations.push(normalized);
  });
  const vocabularyRaw = raw.vocabulary === undefined ? [] : raw.vocabulary;
  if (!Array.isArray(vocabularyRaw)) fail('JSON 备份生词本格式无效');
  const vocabulary: VocabularyEntry[] = [];
  vocabularyRaw.forEach((item, i) => {
    const normalized = normalizeVocabularyEntry(item);
    if (!normalized) fail(`JSON 备份第 ${i + 1} 条生词格式无效`);
    vocabulary.push(normalized);
  });
  assertUnique(sessions, (s) => s.id, 'JSON 会话');
  assertUnique(annotations, (a) => a.id, 'JSON 标注');
  assertUnique(selectionAnnotations, (a) => a.id, 'JSON 选区标注');
  assertUnique(vocabulary, (v) => v.id, 'JSON 生词');
  return {
    kind: 'legacy-json',
    app: BACKUP_APP_NAME,
    version: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    settings: normalizeBackupSettings(raw.settings ?? {}),
    bookMetas,
    books: [],
    progress,
    sessions,
    annotations,
    selectionAnnotations,
    translations: [],
    vocabulary,
    dictionaries: [],
    sources: new Map(),
  };
}

export async function parseBackupBytes(bytes: Uint8Array, fileName = ''): Promise<ParsedBackup> {
  if (bytes.length === 0) fail('备份文件为空');
  if (bytes.length > BACKUP_LIMITS.maxZipBytes) fail('备份文件超过大小上限');
  const isZipMagic = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
  const lower = fileName.toLowerCase();
  if (isZipMagic || lower.endsWith('.zip')) return parseBackupZip(bytes);
  if (lower.endsWith('.json') || bytes[0] === 0x7b) return parseLegacyJson(bytes);
  return fail('无法识别的备份文件格式');
}

export function previewBackup(payload: ParsedBackup, existing: BackupExistingState): BackupPreview {
  const existingBookIds = new Set(existing.books.map((b) => b.id));
  const existingProgress = new Set(existing.progress.map((p) => p.bookId));
  const existingSessionIds = new Set(existing.sessions.map((s) => s.id));
  const existingAnnotationIds = new Set(existing.annotations.map((a) => a.id));
  const existingSelectionIds = new Set(existing.selectionAnnotations.map((a) => a.id));
  const existingTranslationKeys = new Set(existing.translations.map((t) => t.key));
  const existingVocabularyIds = new Set((existing.vocabulary ?? []).map((v) => v.id));

  const isZip = payload.kind === 'zip';
  const conflictBooks = isZip ? payload.books.filter((b) => existingBookIds.has(b.id)).length : 0;
  const newBooks = isZip ? payload.books.length - conflictBooks : 0;
  const conflictBookIds = new Set(isZip ? payload.books.filter((b) => existingBookIds.has(b.id)).map((b) => b.id) : []);
  const refIsNew = (bookId: string): boolean => {
    if (isZip) return !existingBookIds.has(bookId) && !conflictBookIds.has(bookId);
    return existingBookIds.has(bookId);
  };
  const conflicts = {
    books: conflictBooks,
    progress: payload.progress.filter((p) => existingProgress.has(p.bookId) || !refIsNew(p.bookId)).length,
    sessions: payload.sessions.filter((s) => existingSessionIds.has(s.id) || conflictBookIds.has(s.bookId)).length,
    annotations: payload.annotations.filter((a) => existingAnnotationIds.has(a.id) || !refIsNew(a.bookId)).length,
    selectionAnnotations: payload.selectionAnnotations.filter((a) => existingSelectionIds.has(a.id) || !refIsNew(a.bookId)).length,
    translations: payload.translations.filter((t) => existingTranslationKeys.has(t.key) || !refIsNew(t.bookId)).length,
    vocabulary: payload.vocabulary.filter((v) => existingVocabularyIds.has(v.id) || (v.bookId ? !refIsNew(v.bookId) : false)).length,
  };
  const willAdd = {
    books: newBooks,
    progress: payload.progress.length - conflicts.progress,
    sessions: payload.sessions.length - conflicts.sessions,
    annotations: payload.annotations.length - conflicts.annotations,
    selectionAnnotations: payload.selectionAnnotations.length - conflicts.selectionAnnotations,
    translations: payload.translations.length - conflicts.translations,
    vocabulary: payload.vocabulary.length - conflicts.vocabulary,
  };
  const originalFileCount = isZip ? payload.manifest.books.filter((b) => b.originalAvailable).length : 0;
  const missingOriginalCount = isZip ? payload.manifest.books.filter((b) => !b.originalAvailable).length : 0;
  const totalUncompressedBytes = isZip ? payload.manifest.files.reduce((n, f) => n + f.size, 0) : 0;
  return {
    kind: payload.kind,
    appVersion: isZip ? payload.manifest.appVersion : `JSON v${payload.version}`,
    exportedAt: isZip ? payload.manifest.exportedAt : payload.exportedAt,
    bookCount: isZip ? payload.books.length : 0,
    metadataBookCount: isZip ? 0 : payload.bookMetas.length,
    originalFileCount,
    missingOriginalCount,
    progressCount: payload.progress.length,
    sessionCount: payload.sessions.length,
    annotationCount: payload.annotations.length,
    bookmarkCount: payload.annotations.filter((a) => a.type === 'bookmark').length,
    selectionCount: payload.selectionAnnotations.length,
    translationCount: payload.translations.length,
    vocabularyCount: payload.vocabulary.length,
    totalUncompressedBytes,
    conflicts,
    willAdd,
    canReplace: isZip,
    settingsWillApply: isZip ? 'replace' : 'keep',
  };
}


