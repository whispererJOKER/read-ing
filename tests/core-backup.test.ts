import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type {
  Annotation,
  AppSettings,
  Book,
  BookFileRecord,
  BookFormat,
  PdfFileRecord,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
  VocabularyEntry,
} from '../src/types';
import {
  BACKUP_FORMAT,
  BACKUP_LIMITS,
  BACKUP_MANIFEST_PATH,
  BACKUP_SCHEMA_VERSION,
  buildBackupArchive,
  crc32,
  inspectZipContainer,
  normalizeImportedBook,
  parseBackupBytes,
  parseBackupZip,
  parseLegacyJson,
  previewBackup,
  sanitizeSettingsForBackup,
  sha256Hex,
  stripSensitiveFields,
  type BackupBuildInput,
} from '../src/lib/backup';
import {
  DB_NAME,
  closeDB,
  commitBackupPlan,
  deleteBook,
  getBook,
  getBookFile,
  getAllAnnotations,
  getAllBookFiles,
  getAllBooks,
  getAllProgress,
  getAllSelectionAnnotations,
  getAllSessions,
  getAllTranslations,
  getAllVocabulary,
  getProgress,
  getSettings,
  getDB,
  putAnnotation,
  putBook,
  putBookWithSource,
  putProgress,
  putSelectionAnnotation,
  putSession,
  putSettings,
  putTranslation,
} from '../src/lib/db';
import { createDefaultSettings, DEFAULT_READER_PREFERENCES, mergeSettings } from '../src/lib/defaults';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

function makeBook(id: string, format: BookFormat, title = `Book ${id}`): Book {
  return {
    id,
    title,
    author: 'Author',
    description: 'Desc',
    language: 'zh',
    format,
    coverStyle: 2,
    chapters: [
      {
        id: 'ch-0',
        title: '第一章',
        wordCount: 11,
        blocks: [
          {
            id: 0,
            type: 'paragraph',
            html: '<p>Hello world</p>',
            text: 'Hello world',
            words: 5,
            wordStart: 0,
            wordEnd: 5,
          },
          {
            id: 1,
            type: 'paragraph',
            html: '<p>第二段文本</p>',
            text: '第二段文本',
            words: 5,
            wordStart: 5,
            wordEnd: 10,
          },
        ],
      },
    ],
    totalWords: 10,
    addedAt: 1000,
    sourceFileName: `${id}.${format}`,
  };
}

function makeProgress(bookId: string, overrides: Partial<ReadingProgress> = {}): ReadingProgress {
  return {
    bookId,
    chapterIndex: 0,
    anchorBlockId: 1,
    scrollRatio: 0.4,
    chapterWords: { 0: 8 },
    totalWordsRead: 8,
    percent: 80,
    lastReadAt: 2000,
    ...overrides,
  };
}

function makeSession(id: string, bookId: string, overrides: Partial<ReadingSession> = {}): ReadingSession {
  return {
    id,
    bookId,
    bookTitle: `Book ${bookId}`,
    startedAt: 10_000,
    endedAt: 70_000,
    activeMs: 60_000,
    wordsRead: 120,
    language: 'zh',
    ...overrides,
  };
}

function makeAnnotation(
  id: string,
  bookId: string,
  overrides: Partial<Annotation> = {},
): Annotation {
  return {
    id,
    bookId,
    chapterIndex: 0,
    blockId: 0,
    type: 'note',
    text: 'Hello world',
    note: '整段笔记',
    createdAt: 5000,
    ...overrides,
  };
}

function makeSelection(
  id: string,
  bookId: string,
  overrides: Partial<SelectionAnnotation> = {},
): SelectionAnnotation {
  return {
    id,
    bookId,
    chapterIndex: 0,
    ranges: [{ blockId: 0, start: 0, end: 5 }],
    quote: 'Hello',
    contextBefore: '',
    contextAfter: ' world',
    color: 'yellow',
    note: '选区笔记',
    createdAt: 3000,
    updatedAt: 3500,
    ...overrides,
  };
}

function makeTranslation(bookId: string, overrides: Partial<TranslationEntry> = {}): TranslationEntry {
  return {
    key: `${bookId}:0:简体中文:0`,
    bookId,
    chapterIndex: 0,
    targetLanguage: '简体中文',
    blockId: 0,
    text: '你好世界',
    model: 'mock-model',
    createdAt: 4000,
    ...overrides,
  };
}

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return mergeSettings({
    ...createDefaultSettings(),
    dailyGoalMinutes: 45,
    idleTimeoutSeconds: 60,
    reader: { ...DEFAULT_READER_PREFERENCES, theme: 'sepia', layout: 'page', fontSize: 22 },
    ai: {
      provider: 'custom',
      baseUrl: 'https://ai.example.com/v1',
      apiKey: 'sk-SUPER-SECRET-LEAK-123456',
      model: 'custom-model',
      targetLanguage: 'English',
      customPrompt: 'keep prompt',
      temperature: 0.5,
      stream: false,
      enabled: true,
    },
    seeded: true,
    ...overrides,
  });
}

function makeInput(overrides: Partial<BackupBuildInput> = {}): BackupBuildInput {
  const formats: BookFormat[] = ['epub', 'txt', 'md', 'html', 'fb2', 'cbz', 'pdf', 'docx', 'rtf', 'sample'];
  const books = formats.map((format) => makeBook(format, format));
  const bookFiles: BookFileRecord[] = [];
  const pdfFiles: PdfFileRecord[] = [];
  for (const book of books) {
    if (book.format === 'sample') continue;
    if (book.format === 'pdf') {
      const bytes = enc('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
      pdfFiles.push({ bookId: book.id, data: bytes, size: bytes.length, addedAt: 1000 });
      continue;
    }
    const bytes =
      book.format === 'epub' || book.format === 'cbz' || book.format === 'docx'
        ? new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])
        : book.format === 'fb2'
          ? enc('<?xml version="1.0"?><FictionBook><body/></FictionBook>')
          : book.format === 'rtf'
            ? enc('{\\rtf1\\ansi source bytes for rtf}')
            : enc(`source bytes for ${book.format}`);
    bookFiles.push({
      bookId: book.id,
      data: bytes,
      size: bytes.length,
      sha256: 'placeholder',
      fileName: `${book.id}.${book.format}`,
      mediaType: 'application/octet-stream',
      addedAt: 1000,
    });
  }
  return {
    appVersion: '1.4.0',
    exportedAt: '2026-12-30T00:00:00.000Z',
    settings: makeSettings(),
    books,
    bookFiles,
    pdfFiles,
    progress: [makeProgress('epub')],
    sessions: [makeSession('s-1', 'epub'), makeSession('s-old', 'deleted-book', { bookTitle: '已删除的书' })],
    annotations: [
      makeAnnotation('a-highlight', 'epub', { type: 'highlight', note: undefined }),
      makeAnnotation('a-note', 'epub', { type: 'note', note: '整段笔记内容' }),
      makeAnnotation('a-bookmark', 'epub', { type: 'bookmark', blockId: 1, text: '第二段文本', note: undefined }),
    ],
    selectionAnnotations: [
      makeSelection('sel-1', 'epub'),
      makeSelection('sel-2', 'epub', {
        ranges: [
          { blockId: 0, start: 6, end: 11 },
          { blockId: 1, start: 0, end: 3 },
        ],
        quote: 'world\n第二段',
        color: 'pink',
        note: '跨段笔记',
      }),
    ],
    translations: [makeTranslation('epub')],
    vocabulary: [],
    ...overrides,
  };
}

async function readyInput(overrides: Partial<BackupBuildInput> = {}): Promise<BackupBuildInput> {
  const input = makeInput(overrides);
  input.bookFiles = await Promise.all(
    input.bookFiles.map(async (file) => ({ ...file, sha256: await sha256Hex(file.data) })),
  );
  return input;
}

async function resetDB(): Promise<void> {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

async function mutateArchive(
  source: Uint8Array,
  mutate: (zip: JSZip, manifest: Record<string, unknown>) => Promise<void>,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(source);
  const manifest = JSON.parse(await zip.file(BACKUP_MANIFEST_PATH)!.async('string'));
  await mutate(zip, manifest);
  zip.file(BACKUP_MANIFEST_PATH, enc(JSON.stringify(manifest)));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

async function replaceJsonFile(
  zip: JSZip,
  manifest: any,
  path: string,
  value: unknown,
): Promise<void> {
  const bytes = enc(JSON.stringify(value));
  zip.file(path, bytes, { binary: true });
  const entry = manifest.files.find((f: { path: string }) => f.path === path);
  entry.size = bytes.length;
  entry.sha256 = await sha256Hex(bytes);
}

function rawStoredZip(
  entries: Array<{
    name: string;
    data: Uint8Array;
    declaredUncompressed?: number;
    declaredCompressed?: number;
    crcOverride?: number;
  }>,
): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = enc(entry.name);
    const crc = entry.crcOverride ?? crc32(entry.data);
    const comp = entry.declaredCompressed ?? entry.data.length;
    const uncomp = entry.declaredUncompressed ?? entry.data.length;
    const local = new Uint8Array(30 + name.length + entry.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, comp, true);
    lv.setUint32(22, uncomp, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(entry.data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp, true);
    cv.setUint32(24, uncomp, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let cursor = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

describe('backup · 哈希与脱敏', () => {
  it('SHA-256 与 CRC32 标准向量；Node/jsdom 环境均可用', async () => {
    expect(await sha256Hex(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256Hex(enc('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(crc32(enc('123456789'))).toBe(0xcbf43926);
  });

  it('导出设置严格剔除 API Key / token / secret / credentials，保留非敏感 AI 配置与自定义扩展名 key', () => {
    const settings = makeSettings();
    const safe = sanitizeSettingsForBackup(settings);
    const serialized = JSON.stringify(safe);
    expect(serialized).not.toContain('sk-SUPER-SECRET-LEAK');
    expect(serialized).not.toMatch(/apiKey|"token"|secret|password|credential/i);
    expect((safe.ai as any).baseUrl).toBe('https://ai.example.com/v1');
    expect(safe.ai.model).toBe('custom-model');
    expect(safe.dailyGoalMinutes).toBe(45);
    expect(safe.reader.layout).toBe('page');
    const stripped = stripSensitiveFields({
      key: 'translation-key',
      nested: { apiKey: 'x', accessToken: 'y', password: 'z', ok: 1 },
      list: [{ refresh_token: 'q', value: 'v' }],
    });
    expect(stripped).toEqual({ key: 'translation-key', nested: { ok: 1 }, list: [{ value: 'v' }] });
  });
});

describe('backup · ZIP 构建与解析往返', () => {
  it('构建 manifest：schema、相对路径、sizes/SHA-256、全部格式原始字节与 PDF；解析后完整还原且无凭据泄漏', async () => {
    const input = await readyInput();
    const { data, manifest } = await buildBackupArchive(input);
    expect(manifest.format).toBe(BACKUP_FORMAT);
    expect(manifest.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(manifest.app).toBe('Read I.N.G');
    expect(manifest.credentialsExcluded).toBe(true);
    expect(manifest.summary).toMatchObject({
      books: 10,
      originalFiles: 9,
      progress: 1,
      sessions: 2,
      annotations: 3,
      bookmarks: 1,
      selectionAnnotations: 2,
      translations: 1,
      vocabulary: 0,
    });
    expect(manifest.books.find((b) => b.format === 'sample')?.originalAvailable).toBe(false);
    expect(manifest.books.filter((b) => b.originalAvailable)).toHaveLength(9);
    for (const file of manifest.files) {
      expect(file.path).not.toMatch(/^\/|\\|\.\./);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(file.size).toBeGreaterThanOrEqual(0);
    }
    expect(manifest.summary.totalUncompressedBytes).toBe(manifest.files.reduce((n, f) => n + f.size, 0));

    const zip = await JSZip.loadAsync(data);
    const names = Object.keys(zip.files).sort();
    expect(names).toContain(BACKUP_MANIFEST_PATH);
    expect(names).toEqual([BACKUP_MANIFEST_PATH, ...manifest.files.map((f) => f.path)].sort());
    for (const name of names) {
      const bytes = await zip.file(name)!.async('uint8array');
      expect(new TextDecoder().decode(bytes)).not.toContain('sk-SUPER-SECRET-LEAK');
      expect(new TextDecoder().decode(bytes)).not.toMatch(/apiKey|refresh_token/i);
    }

    const parsed = await parseBackupZip(data);
    expect(parsed.kind).toBe('zip');
    expect(parsed.books).toEqual(input.books);
    expect(parsed.books.map((b) => b.title)).toEqual(input.books.map((b) => b.title));
    expect(parsed.progress).toEqual(input.progress);
    expect(parsed.sessions).toEqual(input.sessions);
    expect(parsed.annotations).toEqual(input.annotations);
    expect(parsed.selectionAnnotations).toEqual(input.selectionAnnotations);
    expect(parsed.translations).toEqual(input.translations);
    expect(parsed.settings.dailyGoalMinutes).toBe(45);
    expect(parsed.settings.reader.theme).toBe('sepia');
    expect(parsed.settings.ai.model).toBe('custom-model');
    expect((parsed.settings.ai as any).apiKey).toBeUndefined();
    expect(parsed.settings.seeded).toBe(true);
    expect(parsed.sources.size).toBe(9);
    for (const file of input.bookFiles) {
      expect(Array.from(parsed.sources.get(file.bookId)!.bytes)).toEqual(Array.from(file.data));
      expect(parsed.sources.get(file.bookId)!.kind).toBe('book');
      expect(parsed.sources.get(file.bookId)!.sha256).toBe(file.sha256);
    }
    expect(parsed.sources.get('pdf')!.kind).toBe('pdf');
    expect(Array.from(parsed.sources.get('pdf')!.bytes)).toEqual(Array.from(input.pdfFiles[0].data));
    expect(parsed.sources.has('sample')).toBe(false);
    expect(parsed.manifest.exportedAt).toBe('2026-12-30T00:00:00.000Z');
  });

  it('真实 PDF 书籍（0 章节，按页码进度）及其 pdfFiles 字节可完整备份并还原', async () => {
    const pdfBook: Book = {
      ...makeBook('pdf-real', 'pdf', 'Real PDF'),
      chapters: [],
      totalWords: 0,
      pageCount: 4,
    };
    const pdfBytes = enc('%PDF-1.7\nreal pdf bytes\n%%EOF');
    const input = await readyInput({
      books: [pdfBook],
      progress: [makeProgress('pdf-real', { chapterIndex: 2, anchorBlockId: 0, scrollRatio: 0.5, chapterWords: {}, totalWordsRead: 0, percent: 50 })],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
      vocabulary: [],
      bookFiles: [],
      pdfFiles: [{ bookId: 'pdf-real', data: pdfBytes, size: pdfBytes.length, addedAt: 1 }],
    });
    const { data, manifest } = await buildBackupArchive(input);
    expect(manifest.books[0]).toMatchObject({ id: 'pdf-real', format: 'pdf', originalAvailable: true });
    const parsed = await parseBackupZip(data);
    expect(parsed.books[0]).toMatchObject({ id: 'pdf-real', format: 'pdf', chapters: [], pageCount: 4 });
    expect(parsed.progress[0]).toMatchObject({ bookId: 'pdf-real', chapterIndex: 2, percent: 50 });
    expect(Array.from(parsed.sources.get('pdf-real')!.bytes)).toEqual(Array.from(pdfBytes));
    expect(parsed.sources.get('pdf-real')!.kind).toBe('pdf');
  });

  it('旧版书籍/示例书没有原始字节时仍以解析后的完整 Book 备份并还原', async () => {
    const input = await readyInput({
      bookFiles: [],
      pdfFiles: [],
      books: [makeBook('legacy-txt', 'txt', '旧版 TXT')],
      progress: [],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
    });
    const { data, manifest } = await buildBackupArchive(input);
    expect(manifest.books[0].originalAvailable).toBe(false);
    expect(manifest.books[0].source).toBeNull();
    expect(manifest.summary.originalFiles).toBe(0);
    const parsed = await parseBackupZip(data);
    expect(parsed.books).toEqual(input.books);
    expect(parsed.sources.size).toBe(0);
    expect(parsed.selectionAnnotations).toEqual([]);
    expect(parsed.translations).toEqual([]);
  });

  it('旧版 JSON 备份（含/不含 selectionAnnotations）可解析并脱敏，预览不可清空还原', async () => {
    const legacy: Record<string, unknown> = {
      app: 'Read I.N.G',
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      settings: { ...makeSettings(), ai: { ...makeSettings().ai, apiKey: 'sk-OLD-SECRET-TOKEN' } },
      books: [{ id: 'epub', title: 'Book epub', format: 'epub', chapterCount: 1 }],
      progress: [makeProgress('epub')],
      sessions: [makeSession('s-1', 'epub')],
      annotations: [makeAnnotation('a-1', 'epub', { type: 'bookmark' })],
      selectionAnnotations: [makeSelection('sel-1', 'epub')],
      stats: {},
    };
    const parsed = await parseLegacyJson(enc(JSON.stringify(legacy)));
    expect(parsed.kind).toBe('legacy-json');
    expect(parsed.books).toEqual([]);
    expect(parsed.bookMetas).toEqual([{ id: 'epub', title: 'Book epub', format: 'epub' }]);
    expect(JSON.stringify(parsed)).not.toContain('sk-OLD-SECRET');
    expect((parsed.settings.ai as any).apiKey).toBeUndefined();
    expect(parsed.selectionAnnotations).toHaveLength(1);
    expect(parsed.annotations[0].type).toBe('bookmark');
    const older = { ...legacy };
    delete older.selectionAnnotations;
    const parsedOlder = await parseLegacyJson(enc(JSON.stringify(older)));
    expect(parsedOlder.selectionAnnotations).toEqual([]);
    const viaDetect = await parseBackupBytes(enc(JSON.stringify(legacy)), 'read-ing-data-20261201.json');
    expect(viaDetect.kind).toBe('legacy-json');

    const preview = previewBackup(parsed, {
      books: [{ id: 'epub' }],
      progress: [{ bookId: 'epub' }],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
    });
    expect(preview).toMatchObject({
      kind: 'legacy-json',
      bookCount: 0,
      metadataBookCount: 1,
      canReplace: false,
      settingsWillApply: 'keep',
      willAdd: { books: 0, sessions: 1, annotations: 1, selectionAnnotations: 1 },
    });
    expect(preview.conflicts.progress).toBe(1);
    expect(preview.conflicts.sessions).toBe(0);
  });

  it('预览统计冲突与新增数量（ZIP）', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const parsed = await parseBackupZip(data);
    const preview = previewBackup(parsed, {
      books: [{ id: 'epub' }, { id: 'extra' }],
      progress: [{ bookId: 'epub' }],
      sessions: [{ id: 's-1' }],
      annotations: [{ id: 'a-note' }],
      selectionAnnotations: [],
      translations: [],
    });
    expect(preview.kind).toBe('zip');
    expect(preview.bookCount).toBe(10);
    expect(preview.conflicts.books).toBe(1);
    expect(preview.willAdd.books).toBe(9);
    expect(preview.conflicts.sessions).toBe(1);
    expect(preview.willAdd.sessions).toBe(1);
    expect(preview.conflicts.annotations).toBe(3);
    expect(preview.conflicts.selectionAnnotations).toBe(2);
    expect(preview.willAdd.selectionAnnotations).toBe(0);
    expect(preview.settingsWillApply).toBe('replace');
    expect(preview.canReplace).toBe(true);
    expect(preview.originalFileCount).toBe(9);
    expect(preview.missingOriginalCount).toBe(1);
    expect(preview.bookmarkCount).toBe(1);
  });
});

describe('backup · 篡改与引用完整性校验', () => {
  it('数据文件哈希不匹配、未声明额外文件、schema 过新均拒绝', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const tampered = await mutateArchive(data, async (zip) => {
      const original = await zip.file('data/annotations.json')!.async('uint8array');
      const changed = original.slice();
      changed[changed.length - 2] = changed[changed.length - 2] === 0x20 ? 0x0a : 0x20;
      zip.file('data/annotations.json', changed);
    });
    await expect(parseBackupZip(tampered)).rejects.toThrow(/SHA-256 校验失败/);

    const extra = await mutateArchive(data, async (zip) => {
      zip.file('extra.txt', enc('evil'));
    });
    await expect(parseBackupZip(extra)).rejects.toThrow(/未声明的文件/);

    const future = await mutateArchive(data, async (_zip, manifest) => {
      manifest.schemaVersion = 2;
    });
    await expect(parseBackupZip(future)).rejects.toThrow(/不支持的备份版本/);

    const manifestTraversal = await mutateArchive(data, async (_zip, manifest) => {
      (manifest.files as Array<Record<string, unknown>>).push({
        path: '../evil.txt',
        role: 'settings',
        size: 1,
        sha256: '0'.repeat(64),
      });
    });
    await expect(parseBackupZip(manifestTraversal)).rejects.toThrow(/绝对路径|路径穿越/);
  });

  it('引用完整性：标注/进度/选区/译文引用不存在的书、章节、段落或越界偏移均拒绝', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);

    const badAnnotation = await mutateArchive(data, async (zip, manifest) => {
      await replaceJsonFile(zip, manifest, 'data/annotations.json', [makeAnnotation('bad', 'missing-book')]);
    });
    await expect(parseBackupZip(badAnnotation)).rejects.toThrow(/不存在的书籍/);

    const badChapter = await mutateArchive(data, async (zip, manifest) => {
      await replaceJsonFile(zip, manifest, 'data/progress.json', [makeProgress('epub', { chapterIndex: 5 })]);
    });
    await expect(parseBackupZip(badChapter)).rejects.toThrow(/章节超出/);

    const badBlock = await mutateArchive(data, async (zip, manifest) => {
      await replaceJsonFile(zip, manifest, 'data/annotations.json', [makeAnnotation('bad', 'epub', { blockId: 99 })]);
    });
    await expect(parseBackupZip(badBlock)).rejects.toThrow(/不存在的段落/);

    const badRange = await mutateArchive(data, async (zip, manifest) => {
      await replaceJsonFile(zip, manifest, 'data/selectionAnnotations.json', [
        makeSelection('bad', 'epub', { ranges: [{ blockId: 0, start: 0, end: 999 }] }),
      ]);
    });
    await expect(parseBackupZip(badRange)).rejects.toThrow(/偏移超出/);

    const badTranslation = await mutateArchive(data, async (zip, manifest) => {
      await replaceJsonFile(zip, manifest, 'data/translations.json', [makeTranslation('epub', { blockId: 7 })]);
    });
    await expect(parseBackupZip(badTranslation)).rejects.toThrow(/不存在的段落/);

    const dupBook = await mutateArchive(data, async (zip, manifest) => {
      const books = JSON.parse(await zip.file('data/books.json')!.async('string'));
      books.push(books[0]);
      await replaceJsonFile(zip, manifest, 'data/books.json', books);
    });
    await expect(parseBackupZip(dupBook)).rejects.toThrow(/重复记录/);
  });

  it('原始文件格式头、哈希、清单对应关系与缺失均校验', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const badPdf = await mutateArchive(data, async (zip, manifest) => {
      const m = manifest as any;
      const entry = m.files.find((f: any) => f.role === 'pdf-source');
      const bytes = enc('not a pdf');
      zip.file(entry.path, bytes, { binary: true });
      entry.size = bytes.length;
      entry.sha256 = await sha256Hex(bytes);
      const bookEntry = m.books.find((b: any) => b.id === 'pdf');
      bookEntry.source.size = bytes.length;
      bookEntry.source.sha256 = entry.sha256;
    });
    await expect(parseBackupZip(badPdf)).rejects.toThrow(/PDF 原始文件头无效/);

    const missingSource = await mutateArchive(data, async (zip, manifest) => {
      const m = manifest as any;
      const entry = m.files.find((f: any) => f.bookId === 'txt');
      delete zip.files[entry.path];
      m.files = m.files.filter((f: any) => f.path !== entry.path);
      const bookEntry = m.books.find((b: any) => b.id === 'txt');
      bookEntry.source = null;
      bookEntry.originalAvailable = false;
    });
    const parsedMissing = await parseBackupZip(missingSource);
    expect(parsedMissing.manifest.books.find((b) => b.id === 'txt')?.originalAvailable).toBe(false);
    expect(parsedMissing.sources.has('txt')).toBe(false);
  });

  it('备份中的恶意书籍 HTML 在解析时净化，危险属性/脚本不保留', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const hostile = await mutateArchive(data, async (zip, manifest) => {
      const books = JSON.parse(await zip.file('data/books.json')!.async('string'));
      books[0].chapters[0].blocks[0].html = '<p onclick="alert(1)">Hello<script>alert(2)</script><img src="x" onerror="alert(3)"></p>';
      books[0].coverUrl = 'javascript:alert(4)';
      await replaceJsonFile(zip, manifest, 'data/books.json', books);
    });
    const parsed = await parseBackupZip(hostile);
    const html = parsed.books[0].chapters[0].blocks[0].html;
    expect(html).not.toMatch(/<script|onclick|onerror/i);
    expect(parsed.books[0].coverUrl).toBeUndefined();
    expect(html).toContain('Hello');
    const normalized = normalizeImportedBook({
      ...makeBook('x', 'txt'),
      chapters: [{ id: 'c', title: 't', wordCount: 5, blocks: [{ id: 0, type: 'paragraph', html: '<svg onload=alert(1)>x</svg>', text: 'x', words: 1, wordStart: 0, wordEnd: 1 }] }],
    });
    expect(normalized.chapters[0].blocks[0].html).not.toMatch(/<svg|onload/i);
  });
});

describe('backup · 恶意/越限 ZIP 容器防护', () => {
  it('路径穿越、绝对路径、反斜杠、重复条目、目录项与控制字符均在解压前拒绝', async () => {
    const manifestBytes = enc('{}');
    for (const badName of ['../evil.txt', '/abs/evil.txt', 'C:/evil.txt', 'a\\b.txt', 'data/../evil.txt', 'bad\u0001name.txt', '//abs/']) {
      const bytes = rawStoredZip([{ name: badName, data: enc('x') }]);
      await expect(parseBackupZip(bytes)).rejects.toThrow(/路径|文件名|目录项/);
    }
    const duplicate = rawStoredZip([
      { name: BACKUP_MANIFEST_PATH, data: manifestBytes },
      { name: BACKUP_MANIFEST_PATH, data: manifestBytes },
    ]);
    await expect(parseBackupZip(duplicate)).rejects.toThrow(/重复条目/);
  });

  it('伪造声明大小、单文件超限、条目数超限、CRC 错误均拒绝', async () => {
    const tooBig = rawStoredZip([
      { name: BACKUP_MANIFEST_PATH, data: enc('{}'), declaredUncompressed: BACKUP_LIMITS.maxEntryBytes + 1 },
    ]);
    await expect(parseBackupZip(tooBig)).rejects.toThrow(/单文件上限/);

    const forgedSmall = rawStoredZip([
      { name: BACKUP_MANIFEST_PATH, data: enc('{}'), declaredUncompressed: 99 },
    ]);
    await expect(parseBackupZip(forgedSmall)).rejects.toThrow(/实际解压大小与声明不一致|存储条目大小不一致/);

    const manifestMismatch = rawStoredZip([
      { name: BACKUP_MANIFEST_PATH, data: enc('{}'), declaredUncompressed: 3, declaredCompressed: 2 },
    ]);
    await expect(parseBackupZip(manifestMismatch)).rejects.toThrow(/存储条目大小不一致/);

    const badCrc = rawStoredZip([{ name: BACKUP_MANIFEST_PATH, data: enc('{}'), crcOverride: 123 }]);
    await expect(parseBackupZip(badCrc)).rejects.toThrow(/CRC 校验失败/);

    const entries = Array.from({ length: BACKUP_LIMITS.maxEntries + 1 }, (_, i) => ({
      name: `f-${i}.txt`,
      data: enc('x'),
    }));
    await expect(parseBackupZip(rawStoredZip(entries))).rejects.toThrow(/条目数超过上限/);
  });

  it('压缩炸弹（高压缩比）在解压前拒绝', async () => {
    const zip = new JSZip();
    zip.file(BACKUP_MANIFEST_PATH, enc('{}'));
    zip.file('data/bomb.bin', new Uint8Array(5 * 1024 * 1024));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    expect(() => inspectZipContainer(bytes)).toThrow(/压缩比异常|压缩炸弹/);
    await expect(parseBackupZip(bytes)).rejects.toThrow(/压缩比异常|压缩炸弹/);
  });

  it('损坏 ZIP / 截断文件 / 空文件 / 非备份 JSON 给出可读错误', async () => {
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    await expect(parseBackupZip(data.slice(0, Math.floor(data.length / 2)))).rejects.toThrow(/ZIP 结构损坏|ZIP/);
    await expect(parseBackupBytes(new Uint8Array(), 'x.zip')).rejects.toThrow(/备份文件为空/);
    await expect(parseBackupBytes(enc('{"app":"other"}'), 'x.json')).rejects.toThrow(/不是受支持的旧版/);
    await expect(parseBackupBytes(enc('not-json'), 'x.json')).rejects.toThrow(/JSON/);
    await expect(parseBackupBytes(enc('random'), 'x.bin')).rejects.toThrow(/无法识别/);
  });
});

describe('backup · DOCX / RTF 原始文件', () => {
  it('导出包含 DOCX / RTF 原始字节并随备份还原；伪造 RTF 文件头被拒绝', async () => {
    const input = await readyInput();
    const { data, manifest } = await buildBackupArchive(input);
    const docxMeta = manifest.books.find((b) => b.id === 'docx')!;
    const rtfMeta = manifest.books.find((b) => b.id === 'rtf')!;
    expect(docxMeta.format).toBe('docx');
    expect(docxMeta.originalAvailable).toBe(true);
    expect(docxMeta.source?.path).toBe('files/books/docx.docx');
    expect(rtfMeta.source?.path).toBe('files/books/rtf.rtf');
    expect(manifest.files.some((f) => f.path === 'files/books/rtf.rtf' && f.role === 'book-source' && f.bookId === 'rtf')).toBe(
      true,
    );

    const parsed = await parseBackupZip(data);
    const rtfSource = parsed.sources.get('rtf')!;
    expect(new TextDecoder().decode(rtfSource.bytes)).toBe('{\\rtf1\\ansi source bytes for rtf}');
    expect(Array.from(parsed.sources.get('docx')!.bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // 还原后 bookFiles 中包含两种新格式
    await resetDB();
    await commitBackupPlan({
      books: parsed.books,
      bookFiles: input.bookFiles,
      pdfFiles: input.pdfFiles,
      progress: parsed.progress,
      sessions: parsed.sessions,
      annotations: parsed.annotations,
      selectionAnnotations: parsed.selectionAnnotations,
      translations: parsed.translations,
      vocabulary: parsed.vocabulary,
      replace: true,
    });
    expect((await getBook('docx'))?.format).toBe('docx');
    expect((await getBook('rtf'))?.format).toBe('rtf');
    expect((await getBookFile('docx'))?.size).toBeGreaterThan(0);
    expect((await getBookFile('rtf'))?.size).toBeGreaterThan(0);

    const badRtf = await mutateArchive(data, async (zip, m) => {
      const mAny = m as any;
      const bytes = enc('not an rtf file');
      const sha = await sha256Hex(bytes);
      zip.file('files/books/rtf.rtf', bytes, { binary: true });
      const fileEntry = mAny.files.find((f: { path: string }) => f.path === 'files/books/rtf.rtf');
      fileEntry.size = bytes.length;
      fileEntry.sha256 = sha;
      const rtfBook = mAny.books.find((b: { id: string }) => b.id === 'rtf');
      rtfBook.source.size = bytes.length;
      rtfBook.source.sha256 = sha;
    });
    await expect(parseBackupZip(badRtf)).rejects.toThrow(/RTF 原始文件头无效/);
  });
});

describe('backup · 生词本与译文随完整备份', () => {
  it('vocabulary.json 写入 manifest/摘要/哈希；往返还原；引用不存在书籍拒绝；合并跳过冲突、还原全量写入', async () => {
    const vocabA: VocabularyEntry = {
      id: 'vocab-a',
      word: 'lantern',
      normalizedWord: 'lantern',
      language: 'en',
      definition: 'n. 灯笼；提灯（CEFR A2）',
      context: 'The lantern in the window.',
      contextBefore: 'on the sill',
      contextAfter: 'was lit',
      source: 'selection',
      bookId: 'epub',
      chapterIndex: 0,
      blockId: 0,
      bookTitle: 'Book epub',
      chapterTitle: '第一章',
      status: 'learning',
      createdAt: 1000,
      updatedAt: 2000,
    };
    const vocabGlobal: VocabularyEntry = {
      id: 'vocab-global',
      word: 'merci',
      normalizedWord: 'merci',
      language: 'fr',
      definition: '谢谢',
      source: 'manual',
      status: 'mastered',
      createdAt: 1100,
      updatedAt: 2100,
    };
    const input = await readyInput({ vocabulary: [vocabA, vocabGlobal] });
    const { data, manifest } = await buildBackupArchive(input);
    expect(manifest.summary.vocabulary).toBe(2);
    expect(manifest.files.some((f) => f.role === 'vocabulary' && f.path === 'data/vocabulary.json')).toBe(true);
    const parsed = await parseBackupZip(data);
    expect(parsed.vocabulary).toEqual([vocabA, vocabGlobal]);
    expect(JSON.stringify(parsed.vocabulary)).not.toContain('sk-SUPER-SECRET');

    const badRef = await mutateArchive(data, async (zip, m) => {
      const mAny = m as any;
      const list = JSON.parse(await zip.file('data/vocabulary.json')!.async('string'));
      list.push({ ...vocabGlobal, id: 'vocab-bad', bookId: 'missing-book', word: 'bad' });
      await replaceJsonFile(zip, mAny, 'data/vocabulary.json', list);
    });
    await expect(parseBackupZip(badRef)).rejects.toThrow(/生词.*不存在的书籍/);

    // 合并：现有书库已有 epub 时跳过其生词，无书全局生词仍新增；替换清空并写入全部
    await resetDB();
    await putBook(makeBook('epub', 'epub', 'Existing EPUB'));
    const payload = await parseBackupZip(data);
    const mergeSummary = await commitBackupPlan({
      books: payload.books,
      bookFiles: input.bookFiles,
      pdfFiles: input.pdfFiles,
      progress: payload.progress,
      sessions: payload.sessions,
      annotations: payload.annotations,
      selectionAnnotations: payload.selectionAnnotations,
      translations: payload.translations,
      vocabulary: payload.vocabulary,
      replace: false,
    });
    expect(mergeSummary.vocabularyAdded).toBe(1);
    expect(mergeSummary.vocabularySkipped).toBe(1);
    expect((await getAllVocabulary()).map((v) => v.id)).toEqual(['vocab-global']);

    const replaceSummary = await commitBackupPlan({
      books: payload.books,
      bookFiles: input.bookFiles,
      pdfFiles: input.pdfFiles,
      progress: payload.progress,
      sessions: payload.sessions,
      annotations: payload.annotations,
      selectionAnnotations: payload.selectionAnnotations,
      translations: payload.translations,
      vocabulary: payload.vocabulary,
      settings: makeSettings(),
      replace: true,
    });
    expect(replaceSummary.vocabularyAdded).toBe(2);
    expect((await getAllVocabulary()).map((v) => v.id).sort()).toEqual(['vocab-a', 'vocab-global']);

    // 旧版 JSON 可选 vocabulary 字段：缺失兼容为空，存在则解析
    const legacyBase = {
      app: 'Read I.N.G',
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      settings: {},
      books: [],
      progress: [],
      sessions: [],
      annotations: [],
    };
    const withoutVocab = await parseLegacyJson(enc(JSON.stringify(legacyBase)));
    expect(withoutVocab.vocabulary).toEqual([]);
    const withVocab = await parseLegacyJson(enc(JSON.stringify({ ...legacyBase, vocabulary: [vocabGlobal] })));
    expect(withVocab.vocabulary).toEqual([vocabGlobal]);
  });
});

describe('backup · DB v4 原子导入与合并策略', () => {
  beforeEach(async () => {
    await resetDB();
  });

  it('bookFiles 与书籍原子写入；deleteBook 级联清理且不影响其他书', async () => {
    const db = await getDB();
    expect(db.version).toBe(5);
    expect(Array.from(db.objectStoreNames)).toContain('bookFiles');
    const bookA = makeBook('a', 'txt');
    const bookB = makeBook('b', 'txt');
    const bytesA = enc('source A');
    const bytesB = enc('source B');
    await putBookWithSource(bookA, {
      kind: 'book',
      record: {
        bookId: 'a',
        data: bytesA,
        size: bytesA.length,
        sha256: await sha256Hex(bytesA),
        fileName: 'a.txt',
        mediaType: 'text/plain',
        addedAt: 1,
      },
    });
    await putBookWithSource(bookB, {
      kind: 'book',
      record: {
        bookId: 'b',
        data: bytesB,
        size: bytesB.length,
        sha256: await sha256Hex(bytesB),
        fileName: 'b.txt',
        mediaType: 'text/plain',
        addedAt: 1,
      },
    });
    expect(await getBook('a')).toEqual(bookA);
    expect(Array.from((await getBookFile('a'))!.data)).toEqual(Array.from(bytesA));
    expect((await getAllBookFiles()).map((f) => f.bookId).sort()).toEqual(['a', 'b']);
    await deleteBook('a');
    expect(await getBook('a')).toBeUndefined();
    expect(await getBookFile('a')).toBeUndefined();
    expect(await getBookFile('b')).toBeDefined();
  });

  it('合并模式：相同 ID 书籍与依赖记录跳过、绝不覆盖现有书籍/进度/标注/设置；新书籍与记录加入', async () => {
    const settings = mergeSettings({ ...createDefaultSettings(), dailyGoalMinutes: 30, seeded: true });
    await putSettings(settings);
    await putBook(makeBook('epub', 'epub', 'Existing EPUB'));
    await putProgress(makeProgress('epub', { scrollRatio: 0.9, percent: 99 }));
    await putAnnotation(makeAnnotation('existing-ann', 'epub', { note: 'existing note' }));
    await putSelectionAnnotation(makeSelection('existing-sel', 'epub', { note: 'existing sel' }));

    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const payload = await parseBackupZip(data);
    const summary = await commitBackupPlan({
      books: payload.books,
      bookFiles: input.bookFiles.map((f) => ({ ...f, addedAt: 100 })),
      pdfFiles: input.pdfFiles.map((f) => ({ ...f, addedAt: 100 })),
      progress: payload.progress,
      sessions: payload.sessions,
      annotations: payload.annotations,
      selectionAnnotations: payload.selectionAnnotations,
      translations: payload.translations,
      vocabulary: payload.vocabulary,
      settings: makeSettings(),
      replace: false,
    });
    expect(summary.booksSkipped).toBe(1);
    expect(summary.booksAdded).toBe(9);
    expect(summary.progressAdded).toBe(0);
    expect(summary.progressSkipped).toBe(1);
    expect(summary.annotationsAdded).toBe(0);
    expect(summary.selectionAnnotationsAdded).toBe(0);
    expect(summary.sessionsAdded).toBe(1);
    expect(summary.sessionsSkipped).toBe(1);
    expect(summary.translationsAdded).toBe(0);
    expect(summary.booksSkipped).toBe(1);
    expect(summary.settingsRestored).toBe(false);

    const existing = await getBook('epub');
    expect(existing?.title).toBe('Existing EPUB');
    expect((await getProgress('epub'))?.scrollRatio).toBe(0.9);
    expect((await getSettings()).dailyGoalMinutes).toBe(30);
    const annotations = await getAllAnnotations();
    expect(annotations.map((a) => a.id)).toEqual(['existing-ann']);
    const selections = await getAllSelectionAnnotations();
    expect(selections.map((a) => a.id)).toEqual(['existing-sel']);
    expect(await getBook('pdf')).toMatchObject({ format: 'pdf', title: 'Book pdf' });
    expect((await getAllBookFiles()).map((f) => f.bookId)).not.toContain('epub');
    expect((await getAllBookFiles()).length).toBe(7);
    expect((await getAllSessions()).map((s) => s.id).sort()).toEqual(['s-old']);
    expect(await getAllTranslations()).toEqual([]);

    // 再次合并：全部冲突，不产生重复
    const repeats: Record<number, number> = {};
    for (let i = 0; i < 2; i += 1) {
      const again = await commitBackupPlan({
        books: payload.books,
        bookFiles: input.bookFiles,
        pdfFiles: input.pdfFiles,
        progress: payload.progress,
        sessions: payload.sessions,
        annotations: payload.annotations,
        selectionAnnotations: payload.selectionAnnotations,
        translations: payload.translations,
        vocabulary: payload.vocabulary,
        replace: false,
      });
      repeats[i] = again.booksAdded + again.sessionsAdded + again.annotationsAdded + again.selectionAnnotationsAdded;
    }
    expect(repeats).toEqual({ 0: 0, 1: 0 });
    expect((await getAllBooks()).length).toBe(10);
    expect((await getAllSessions()).length).toBe(1);
  });

  it('替换模式：清空旧书库与记录后完整写入备份（含设置、译文、原始文件）', async () => {
    await putSettings(mergeSettings({ ...createDefaultSettings(), dailyGoalMinutes: 30, seeded: true }));
    await putBook(makeBook('old', 'txt', '旧书'));
    await putProgress(makeProgress('old'));
    await putSession(makeSession('old-session', 'old'));
    await putAnnotation(makeAnnotation('old-ann', 'old'));
    await putSelectionAnnotation(makeSelection('old-sel', 'old'));
    await putTranslation(makeTranslation('old'));
    const input = await readyInput();
    const { data } = await buildBackupArchive(input);
    const payload = await parseBackupZip(data);
    const summary = await commitBackupPlan({
      books: payload.books,
      bookFiles: input.bookFiles.map((f) => ({ ...f, addedAt: 100 })),
      pdfFiles: input.pdfFiles.map((f) => ({ ...f, addedAt: 100 })),
      progress: payload.progress,
      sessions: payload.sessions,
      annotations: payload.annotations,
      selectionAnnotations: payload.selectionAnnotations,
      translations: payload.translations,
      vocabulary: payload.vocabulary,
      settings: makeSettings(),
      replace: true,
    });
    expect(summary).toMatchObject({
      booksAdded: 10,
      booksSkipped: 0,
      bookFilesAdded: 8,
      pdfFilesAdded: 1,
      progressAdded: 1,
      sessionsAdded: 2,
      annotationsAdded: 3,
      selectionAnnotationsAdded: 2,
      translationsAdded: 1,
      settingsRestored: true,
    });
    expect(await getBook('old')).toBeUndefined();
    expect(await getBook('epub')).toMatchObject({ title: 'Book epub' });
    expect((await getSettings()).dailyGoalMinutes).toBe(45);
    expect((await getSettings()).reader.layout).toBe('page');
    expect(await getAllSessions()).toHaveLength(2);
    expect(await getAllAnnotations()).toHaveLength(3);
    expect(await getAllSelectionAnnotations()).toHaveLength(2);
    expect(await getAllTranslations()).toHaveLength(1);
    expect(await getAllBookFiles()).toHaveLength(8);
    expect(await getAllProgress()).toHaveLength(1);
  });

  it('事务回滚：写入中途失败时清空与新增全部回滚，原数据保持一致', async () => {
    await putSettings(mergeSettings({ ...createDefaultSettings(), dailyGoalMinutes: 30, seeded: true }));
    await putBook(makeBook('keep', 'txt', '保留书'));
    await putProgress(makeProgress('keep', { scrollRatio: 0.33 }));
    await putAnnotation(makeAnnotation('keep-ann', 'keep'));
    await putSelectionAnnotation(makeSelection('keep-sel', 'keep'));
    await putSession(makeSession('keep-session', 'keep'));
    await putTranslation(makeTranslation('keep'));

    const input = await readyInput();
    const badSession = { ...makeSession('bad-clone', 'epub'), nonCloneable: () => 1 } as unknown as ReadingSession;
    await expect(
      commitBackupPlan({
        books: input.books,
        bookFiles: input.bookFiles,
        pdfFiles: input.pdfFiles,
        progress: input.progress,
        sessions: [input.sessions[0], badSession],
        annotations: input.annotations,
        selectionAnnotations: input.selectionAnnotations,
        translations: input.translations,
        vocabulary: input.vocabulary,
        settings: makeSettings(),
        replace: true,
      }),
    ).rejects.toThrow();
    expect((await getBook('keep'))?.title).toBe('保留书');
    expect(await getBook('epub')).toBeUndefined();
    expect((await getProgress('keep'))?.scrollRatio).toBe(0.33);
    expect((await getSettings()).dailyGoalMinutes).toBe(30);
    expect((await getAllAnnotations()).map((a) => a.id)).toEqual(['keep-ann']);
    expect((await getAllSelectionAnnotations()).map((a) => a.id)).toEqual(['keep-sel']);
    expect((await getAllSessions()).map((s) => s.id)).toEqual(['keep-session']);
    expect((await getAllTranslations()).map((t) => t.bookId)).toEqual(['keep']);
    expect(await getAllBookFiles()).toEqual([]);
  });
});
