import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Annotation,
  AppSettings,
  Book,
  BookFileRecord,
  DictionaryPackage,
  PdfFileRecord,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
  VocabularyEntry,
} from '../types';
import { DEFAULT_SETTINGS, mergeSettings } from './defaults';
import { chooseSelectionPrimary, normalizeSelectionAnnotation, selectionFieldKey, selectionNoteKey } from './selection';

export { DEFAULT_SETTINGS, mergeSettings } from './defaults';

/**
 * Readest 本地 IndexedDB（库名 readest-db，version 3）
 * stores：books / progress / sessions / translations / annotations / settings / pdfFiles / selectionAnnotations
 * v3 仅新增 selectionAnnotations 与 byBook 索引，旧 stores 与旧记录保持不变。
 */

export const DB_NAME = 'readest-db';
export const DB_VERSION = 5;
export const SETTINGS_KEY = 'app';
/** 本地词典包与设置共存在 settings store 的独立 key，保持 DB v5 不变，不新增 store */
export const DICTIONARIES_KEY = 'dictionaries';

type SettingsRecord = AppSettings & { key: string };
type DictionariesRecord = { key: string; packages: DictionaryPackage[] };

interface ReadestDBSchema extends DBSchema {
  books: { key: string; value: Book };
  progress: { key: string; value: ReadingProgress };
  sessions: { key: string; value: ReadingSession };
  translations: {
    key: string;
    value: TranslationEntry;
    indexes: { byBook: [string, number, string] };
  };
  annotations: {
    key: string;
    value: Annotation;
    indexes: { byBook: string };
  };
  settings: { key: string; value: SettingsRecord };
  pdfFiles: { key: string; value: PdfFileRecord };
  bookFiles: { key: string; value: BookFileRecord };
  selectionAnnotations: {
    key: string;
    value: SelectionAnnotation;
    indexes: { byBook: string };
  };
  vocabulary: {
    key: string;
    value: VocabularyEntry;
    indexes: { byBook: string };
  };
}

type ReadestDB = IDBPDatabase<ReadestDBSchema>;

let dbPromise: Promise<ReadestDB> | null = null;

/** 获取（并在首次调用时打开 / 建库）数据库连接 */
export function getDB(): Promise<ReadestDB> {
  if (!dbPromise) {
    dbPromise = openDB<ReadestDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('books')) {
          db.createObjectStore('books', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('progress')) {
          db.createObjectStore('progress', { keyPath: 'bookId' });
        }
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('translations')) {
          const store = db.createObjectStore('translations', { keyPath: 'key' });
          store.createIndex('byBook', ['bookId', 'chapterIndex', 'targetLanguage']);
        }
        if (!db.objectStoreNames.contains('annotations')) {
          const store = db.createObjectStore('annotations', { keyPath: 'id' });
          store.createIndex('byBook', 'bookId');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('pdfFiles')) {
          db.createObjectStore('pdfFiles', { keyPath: 'bookId' });
        }
        if (!db.objectStoreNames.contains('bookFiles')) {
          db.createObjectStore('bookFiles', { keyPath: 'bookId' });
        }
        if (!db.objectStoreNames.contains('selectionAnnotations')) {
          const store = db.createObjectStore('selectionAnnotations', { keyPath: 'id' });
          store.createIndex('byBook', 'bookId');
        }
        if (!db.objectStoreNames.contains('vocabulary')) {
          const store = db.createObjectStore('vocabulary', { keyPath: 'id' });
          store.createIndex('byBook', 'bookId');
        }
      },
      blocked() {
        console.warn('[readest] IndexedDB 升级被其他标签页阻塞');
      },
      blocking() {
        // 其他标签页请求升级时主动让出连接
        void closeDB();
      },
      terminated() {
        dbPromise = null;
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** 关闭当前数据库连接（下一个操作会重新打开；主要用于测试与多标签升级） */
export async function closeDB(): Promise<void> {
  const pending = dbPromise;
  dbPromise = null;
  if (!pending) return;
  try {
    const db = await pending;
    db.close();
  } catch {
    // 打开失败过，无需关闭
  }
}

// ---------------------------------------------------------------------------
// books
// ---------------------------------------------------------------------------

export async function getAllBooks(): Promise<Book[]> {
  const db = await getDB();
  return db.getAll('books');
}

export async function getBook(id: string): Promise<Book | undefined> {
  const db = await getDB();
  return db.get('books', id);
}

export async function putBook(book: Book): Promise<void> {
  const db = await getDB();
  await db.put('books', book);
}

/**
 * 删除书籍，并级联清理其阅读进度、整段标注、选区标注、译文缓存与 PDF 文件字节。
 * 历史阅读会话（sessions）保留，以维持统计数据的连续性。
 */
export async function deleteBook(bookId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['books', 'progress', 'annotations', 'selectionAnnotations', 'translations', 'pdfFiles', 'bookFiles', 'vocabulary'],
    'readwrite',
  );
  const annotationStore = tx.objectStore('annotations');
  const selectionStore = tx.objectStore('selectionAnnotations');
  const translationStore = tx.objectStore('translations');
  const vocabularyStore = tx.objectStore('vocabulary');

  await tx.objectStore('books').delete(bookId);
  await tx.objectStore('progress').delete(bookId);
  await tx.objectStore('pdfFiles').delete(bookId);
  await tx.objectStore('bookFiles').delete(bookId);

  const annotationKeys = await annotationStore.index('byBook').getAllKeys(bookId);
  await Promise.all(annotationKeys.map((key) => annotationStore.delete(key)));
  const selectionKeys = await selectionStore.index('byBook').getAllKeys(bookId);
  await Promise.all(selectionKeys.map((key) => selectionStore.delete(key)));
  const vocabularyKeys = await vocabularyStore.index('byBook').getAllKeys(bookId);
  await Promise.all(vocabularyKeys.map((key) => vocabularyStore.delete(key)));

  const allTranslations = await translationStore.getAll();
  const translationKeys = allTranslations.filter((t) => t.bookId === bookId).map((t) => t.key);
  await Promise.all(translationKeys.map((key) => translationStore.delete(key)));

  await tx.done;
}

/** 删除所有书籍（不清理 sessions；主要供测试与重置使用） */
export async function deleteAllBooks(): Promise<void> {
  const db = await getDB();
  await db.clear('books');
}

// ---------------------------------------------------------------------------
// progress
// ---------------------------------------------------------------------------

export async function getAllProgress(): Promise<ReadingProgress[]> {
  const db = await getDB();
  return db.getAll('progress');
}

export async function getProgress(bookId: string): Promise<ReadingProgress | undefined> {
  const db = await getDB();
  return db.get('progress', bookId);
}

export async function putProgress(progress: ReadingProgress): Promise<void> {
  const db = await getDB();
  await db.put('progress', progress);
}

export async function deleteProgress(bookId: string): Promise<void> {
  const db = await getDB();
  await db.delete('progress', bookId);
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------

export async function getAllSessions(): Promise<ReadingSession[]> {
  const db = await getDB();
  return db.getAll('sessions');
}

export async function putSession(session: ReadingSession): Promise<void> {
  const db = await getDB();
  await db.put('sessions', session);
}

export async function deleteAllSessions(): Promise<void> {
  const db = await getDB();
  await db.clear('sessions');
}

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------

/** 读取设置：与默认设置深合并、容错缺字段；无记录时返回默认设置 */
export async function getSettings(): Promise<AppSettings> {
  const db = await getDB();
  const record = await db.get('settings', SETTINGS_KEY);
  return mergeSettings(record ?? {});
}

/** 写入设置（单条 key: 'app'，value 为 AppSettings 字段 + key） */
export async function putSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  const normalized = mergeSettings(settings);
  const record: SettingsRecord = { ...normalized, key: SETTINGS_KEY };
  await db.put('settings', record);
}

/** 读取本地导入词典包（settings store 的独立 key；旧库无该 key 返回空数组） */
export async function getDictionaryPackages(): Promise<DictionaryPackage[]> {
  const db = await getDB();
  const record = (await db.get('settings', DICTIONARIES_KEY)) as unknown as DictionariesRecord | undefined;
  if (!record || !Array.isArray(record.packages)) return [];
  return record.packages;
}

/** 覆盖写入本地词典包列表（不触碰 'app' 设置记录） */
export async function putDictionaryPackages(packages: DictionaryPackage[]): Promise<void> {
  const db = await getDB();
  const record: DictionariesRecord = { key: DICTIONARIES_KEY, packages };
  await db.put('settings', record as unknown as SettingsRecord);
}

// ---------------------------------------------------------------------------
// annotations
// ---------------------------------------------------------------------------

export async function getAllAnnotations(): Promise<Annotation[]> {
  const db = await getDB();
  return db.getAll('annotations');
}

export async function getAnnotationsByBook(bookId: string): Promise<Annotation[]> {
  const db = await getDB();
  return db.getAllFromIndex('annotations', 'byBook', bookId);
}

export async function putAnnotation(annotation: Annotation): Promise<void> {
  const db = await getDB();
  await db.put('annotations', annotation);
}

export async function deleteAnnotation(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('annotations', id);
}

// ---------------------------------------------------------------------------
// selectionAnnotations（任意文本选区标注，与旧版整段 annotations 分开存储）
// ---------------------------------------------------------------------------

export async function getAllSelectionAnnotations(): Promise<SelectionAnnotation[]> {
  const db = await getDB();
  const rows = await db.getAll('selectionAnnotations');
  const out: SelectionAnnotation[] = [];
  for (const row of rows) {
    const normalized = normalizeSelectionAnnotation(row);
    if (normalized) out.push(normalized);
  }
  return out;
}

export async function getSelectionAnnotationsByBook(bookId: string): Promise<SelectionAnnotation[]> {
  const db = await getDB();
  const rows = await db.getAllFromIndex('selectionAnnotations', 'byBook', bookId);
  const out: SelectionAnnotation[] = [];
  for (const row of rows) {
    const normalized = normalizeSelectionAnnotation(row);
    if (normalized) out.push(normalized);
  }
  return out;
}

export async function putSelectionAnnotation(annotation: SelectionAnnotation): Promise<void> {
  const normalized = normalizeSelectionAnnotation(annotation);
  if (!normalized) throw new Error('无效的选区标注');
  const db = await getDB();
  await db.put('selectionAnnotations', normalized);
}

export async function deleteSelectionAnnotation(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('selectionAnnotations', id);
}

function isMeaningfulNote(annotation: SelectionAnnotation): boolean {
  return typeof annotation.note === 'string' && annotation.note.trim().length > 0;
}

/**
 * 原子地切换新选区：同一字段的纯高亮再次操作删除整组；带笔记则更新稳定主记录，
 * 不会因为重复点击抹掉已有笔记。所有查找和写入在同一 IndexedDB 事务内完成。
 */
export interface ToggleSelectionAnnotationResult {
  /** 实际写入（或保留）的主记录；整组纯高亮删除时为空。 */
  annotation: SelectionAnnotation | null;
  /** 事务中实际删除的记录 ID。 */
  deletedIds: string[];
}

export async function toggleSelectionAnnotation(annotation: SelectionAnnotation): Promise<ToggleSelectionAnnotationResult> {
  const normalized = normalizeSelectionAnnotation(annotation);
  if (!normalized) throw new Error('无效的选区标注');
  const db = await getDB();
  const tx = db.transaction('selectionAnnotations', 'readwrite');
  const store = tx.objectStore('selectionAnnotations');
  const rows = await store.index('byBook').getAll(normalized.bookId);
  const key = selectionFieldKey(normalized.bookId, normalized.chapterIndex, normalized.ranges, normalized.quote);
  const matches = rows
    .map((row) => normalizeSelectionAnnotation(row))
    .filter((row): row is SelectionAnnotation => !!row && selectionFieldKey(row.bookId, row.chapterIndex, row.ranges, row.quote) === key)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  if (matches.length === 0) {
    await store.put(normalized);
    await tx.done;
    return { annotation: normalized, deletedIds: [] };
  }
  const primary = chooseSelectionPrimary(matches) ?? matches[0];
  if (isMeaningfulNote(normalized)) {
    const sameNote = matches.find((item) => selectionNoteKey(item) === selectionNoteKey(normalized));
    const next = sameNote
      ? { ...sameNote, color: normalized.color, updatedAt: normalized.updatedAt }
      : normalized;
    await store.put(next);
    for (const duplicate of matches) {
      if (duplicate.id === next.id) continue;
      if (!isMeaningfulNote(duplicate) || selectionNoteKey(duplicate) === selectionNoteKey(next)) await store.delete(duplicate.id);
    }
    await tx.done;
    return {
      annotation: next,
      deletedIds: matches.filter((item) => item.id !== next.id && (!isMeaningfulNote(item) || selectionNoteKey(item) === selectionNoteKey(next))).map((item) => item.id),
    };
  }
  if (matches.some(isMeaningfulNote)) {
    const next = { ...primary, color: normalized.color, updatedAt: normalized.updatedAt };
    await store.put(next);
    for (const match of matches) {
      if (match.id !== next.id && !isMeaningfulNote(match)) await store.delete(match.id);
    }
    await tx.done;
    return {
      annotation: next,
      deletedIds: matches.filter((item) => item.id !== next.id && !isMeaningfulNote(item)).map((item) => item.id),
    };
  }
  for (const match of matches) await store.delete(match.id);
  await tx.done;
  // 纯高亮再次操作表示删除；带笔记记录不会在这里被删除，调用方可继续保留。
  return { annotation: matches.some(isMeaningfulNote) ? primary : null, deletedIds: matches.map((match) => match.id) };
}

/** 删除选区字段的全部重复记录，供阅读器和标注中心共用。 */
export async function deleteSelectionAnnotationGroup(id: string): Promise<SelectionAnnotation[]> {
  const db = await getDB();
  const tx = db.transaction('selectionAnnotations', 'readwrite');
  const store = tx.objectStore('selectionAnnotations');
  const target = await store.get(id);
  if (!target) {
    await tx.done;
    return [];
  }
  const normalized = normalizeSelectionAnnotation(target);
  if (!normalized) {
    await store.delete(id);
    await tx.done;
    return [target];
  }
  const key = selectionFieldKey(normalized.bookId, normalized.chapterIndex, normalized.ranges, normalized.quote);
  const rows = await store.index('byBook').getAll(normalized.bookId);
  const removed: SelectionAnnotation[] = [];
  for (const row of rows) {
    const item = normalizeSelectionAnnotation(row);
    if (item && selectionFieldKey(item.bookId, item.chapterIndex, item.ranges, item.quote) === key) {
      await store.delete(item.id);
      removed.push(item);
    }
  }
  await tx.done;
  return removed;
}

// ---------------------------------------------------------------------------
// translations
// ---------------------------------------------------------------------------

export async function getTranslations(
  bookId: string,
  chapterIndex: number,
  targetLanguage: string,
): Promise<TranslationEntry[]> {
  const db = await getDB();
  return db.getAllFromIndex('translations', 'byBook', [bookId, chapterIndex, targetLanguage]);
}

export async function putTranslation(entry: TranslationEntry): Promise<void> {
  const db = await getDB();
  await db.put('translations', entry);
}

export async function getAllTranslations(): Promise<TranslationEntry[]> {
  const db = await getDB();
  return db.getAll('translations');
}

/** 清除某本书某一章某一种目标语言的全部译文缓存 */
export async function deleteTranslations(
  bookId: string,
  chapterIndex: number,
  targetLanguage: string,
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('translations', 'readwrite');
  const store = tx.objectStore('translations');
  const keys = await store.index('byBook').getAllKeys([bookId, chapterIndex, targetLanguage]);
  await Promise.all(keys.map((key) => store.delete(key)));
  await tx.done;
}

/** 清除全部译文缓存 */
export async function deleteAllTranslations(): Promise<void> {
  const db = await getDB();
  await db.clear('translations');
}

// ---------------------------------------------------------------------------
// pdfFiles（原始 PDF 字节，离线打开用）
// ---------------------------------------------------------------------------

export async function putPdfFile(record: PdfFileRecord): Promise<void> {
  const db = await getDB();
  await db.put('pdfFiles', record);
}

export async function getPdfFile(bookId: string): Promise<PdfFileRecord | undefined> {
  const db = await getDB();
  return db.get('pdfFiles', bookId);
}

export async function getAllPdfFiles(): Promise<PdfFileRecord[]> {
  const db = await getDB();
  return db.getAll('pdfFiles');
}

export async function deletePdfFile(bookId: string): Promise<void> {
  const db = await getDB();
  await db.delete('pdfFiles', bookId);
}

// ---------------------------------------------------------------------------
// bookFiles（非 PDF 原始字节）
// ---------------------------------------------------------------------------

export async function getAllBookFiles(): Promise<BookFileRecord[]> {
  const db = await getDB();
  return db.getAll('bookFiles');
}

export async function getBookFile(bookId: string): Promise<BookFileRecord | undefined> {
  const db = await getDB();
  return db.get('bookFiles', bookId);
}

export async function putBookFile(record: BookFileRecord): Promise<void> {
  const db = await getDB();
  await db.put('bookFiles', record);
}

export async function deleteBookFile(bookId: string): Promise<void> {
  const db = await getDB();
  await db.delete('bookFiles', bookId);
}

// ---------------------------------------------------------------------------
// vocabulary（持久生词本）
// ---------------------------------------------------------------------------

export async function getAllVocabulary(): Promise<VocabularyEntry[]> {
  const db = await getDB();
  return db.getAll('vocabulary');
}

export async function putVocabulary(entry: VocabularyEntry): Promise<void> {
  const db = await getDB();
  await db.put('vocabulary', entry);
}

export async function deleteVocabulary(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('vocabulary', id);
}

export async function deleteVocabularyByBook(bookId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('vocabulary', 'readwrite');
  const store = tx.objectStore('vocabulary');
  const keys = await store.index('byBook').getAllKeys(bookId);
  await Promise.all(keys.map((key) => store.delete(key)));
  await tx.done;
}

/** 原子写入新书与原始字节（非 PDF 写 bookFiles，PDF 写 pdfFiles） */
export async function putBookWithSource(
  book: Book,
  source:
    | { kind: 'book'; record: BookFileRecord }
    | { kind: 'pdf'; record: PdfFileRecord },
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['books', 'bookFiles', 'pdfFiles'], 'readwrite');
  tx.done.catch(() => undefined);
  try {
    await tx.objectStore('books').put(book);
    if (source.kind === 'book') await tx.objectStore('bookFiles').put(source.record);
    else await tx.objectStore('pdfFiles').put(source.record);
    await tx.done;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // already aborted
    }
    throw err;
  }
}

export interface BackupCommitData {
  books: Book[];
  bookFiles: BookFileRecord[];
  pdfFiles: PdfFileRecord[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  annotations: Annotation[];
  selectionAnnotations: SelectionAnnotation[];
  translations: TranslationEntry[];
  vocabulary: VocabularyEntry[];
  /** 本地导入词典包（可选；旧备份缺省为空） */
  dictionaries?: DictionaryPackage[];
  settings?: AppSettings;
  replace: boolean;
  /** 旧版 JSON 合并时允许标注/进度挂到现有书籍 */
  allowExistingBookRefs?: boolean;
}

export interface BackupCommitSummary {
  booksAdded: number;
  booksSkipped: number;
  bookFilesAdded: number;
  pdfFilesAdded: number;
  progressAdded: number;
  progressSkipped: number;
  sessionsAdded: number;
  sessionsSkipped: number;
  annotationsAdded: number;
  annotationsSkipped: number;
  selectionAnnotationsAdded: number;
  selectionAnnotationsSkipped: number;
  translationsAdded: number;
  translationsSkipped: number;
  vocabularyAdded: number;
  vocabularySkipped: number;
  dictionaryPackagesAdded: number;
  dictionaryPackagesSkipped: number;
  settingsRestored: boolean;
}

const BACKUP_STORES = [
  'books',
  'bookFiles',
  'pdfFiles',
  'progress',
  'sessions',
  'annotations',
  'selectionAnnotations',
  'translations',
  'vocabulary',
  'settings',
] as const;

function keySet(keys: unknown[]): Set<string> {
  const out = new Set<string>();
  for (const key of keys) out.add(String(key));
  return out;
}

/** 将已验证的备份计划在单个 IndexedDB 事务中提交；合并模式只插入不存在的记录，绝不覆盖现有数据 */
export async function commitBackupPlan(plan: BackupCommitData): Promise<BackupCommitSummary> {
  const db = await getDB();
  const tx = db.transaction(BACKUP_STORES, 'readwrite');
  tx.done.catch(() => undefined);
  const summary: BackupCommitSummary = {
    booksAdded: 0,
    booksSkipped: 0,
    bookFilesAdded: 0,
    pdfFilesAdded: 0,
    progressAdded: 0,
    progressSkipped: 0,
    sessionsAdded: 0,
    sessionsSkipped: 0,
    annotationsAdded: 0,
    annotationsSkipped: 0,
    selectionAnnotationsAdded: 0,
    selectionAnnotationsSkipped: 0,
    translationsAdded: 0,
    translationsSkipped: 0,
    vocabularyAdded: 0,
    vocabularySkipped: 0,
    dictionaryPackagesAdded: 0,
    dictionaryPackagesSkipped: 0,
    settingsRestored: false,
  };
  try {
    const stores = {
      books: tx.objectStore('books'),
      bookFiles: tx.objectStore('bookFiles'),
      pdfFiles: tx.objectStore('pdfFiles'),
      progress: tx.objectStore('progress'),
      sessions: tx.objectStore('sessions'),
      annotations: tx.objectStore('annotations'),
      selectionAnnotations: tx.objectStore('selectionAnnotations'),
      translations: tx.objectStore('translations'),
      vocabulary: tx.objectStore('vocabulary'),
      settings: tx.objectStore('settings'),
    };

    if (plan.replace) {
      for (const name of BACKUP_STORES) {
        if (name === 'settings' && !plan.settings) continue;
        await stores[name].clear();
      }
      for (const book of plan.books) {
        await stores.books.put(book);
        summary.booksAdded += 1;
      }
      for (const record of plan.bookFiles) {
        await stores.bookFiles.put(record);
        summary.bookFilesAdded += 1;
      }
      for (const record of plan.pdfFiles) {
        await stores.pdfFiles.put(record);
        summary.pdfFilesAdded += 1;
      }
      for (const record of plan.progress) {
        await stores.progress.put(record);
        summary.progressAdded += 1;
      }
      for (const record of plan.sessions) {
        await stores.sessions.put(record);
        summary.sessionsAdded += 1;
      }
      for (const record of plan.annotations) {
        await stores.annotations.put(record);
        summary.annotationsAdded += 1;
      }
      for (const record of plan.selectionAnnotations) {
        await stores.selectionAnnotations.put(record);
        summary.selectionAnnotationsAdded += 1;
      }
      for (const record of plan.translations) {
        await stores.translations.put(record);
        summary.translationsAdded += 1;
      }
      for (const record of plan.vocabulary) {
        await stores.vocabulary.put(record);
        summary.vocabularyAdded += 1;
      }
      if (plan.settings) {
        await stores.settings.put({ ...plan.settings, key: SETTINGS_KEY });
        summary.settingsRestored = true;
      }
      const replaceDicts = plan.dictionaries ?? [];
      if (replaceDicts.length > 0) {
        await stores.settings.put({ key: DICTIONARIES_KEY, packages: replaceDicts } as unknown as SettingsRecord);
        summary.dictionaryPackagesAdded = replaceDicts.length;
      }
      await tx.done;
      return summary;
    }

    const existingBookIds = keySet(await stores.books.getAllKeys());
    const existingBookKeys = new Set(existingBookIds);
    const existingBookFileIds = keySet(await stores.bookFiles.getAllKeys());
    const existingPdfIds = keySet(await stores.pdfFiles.getAllKeys());
    const existingProgressIds = keySet(await stores.progress.getAllKeys());
    const existingSessionIds = keySet(await stores.sessions.getAllKeys());
    const existingAnnotationIds = keySet(await stores.annotations.getAllKeys());
    const existingSelectionIds = keySet(await stores.selectionAnnotations.getAllKeys());
    const existingTranslationIds = keySet(await stores.translations.getAllKeys());
    const existingVocabularyIds = keySet(await stores.vocabulary.getAllKeys());
    const existingSettings = await stores.settings.get(SETTINGS_KEY);

    const addedBookIds = new Set<string>();
    const skippedBookIds = new Set<string>();
    for (const book of plan.books) {
      if (existingBookKeys.has(book.id)) {
        skippedBookIds.add(book.id);
        summary.booksSkipped += 1;
      } else {
        await stores.books.put(book);
        addedBookIds.add(book.id);
        existingBookKeys.add(book.id);
        summary.booksAdded += 1;
      }
    }

    for (const record of plan.bookFiles) {
      if (!addedBookIds.has(record.bookId)) continue;
      if (existingBookFileIds.has(record.bookId)) continue;
      await stores.bookFiles.put(record);
      existingBookFileIds.add(record.bookId);
      summary.bookFilesAdded += 1;
    }
    for (const record of plan.pdfFiles) {
      if (!addedBookIds.has(record.bookId)) continue;
      if (existingPdfIds.has(record.bookId)) continue;
      await stores.pdfFiles.put(record);
      existingPdfIds.add(record.bookId);
      summary.pdfFilesAdded += 1;
    }

    const refAllowed = (bookId: string): boolean => {
      if (addedBookIds.has(bookId)) return true;
      if (plan.allowExistingBookRefs && existingBookIds.has(bookId) && !skippedBookIds.has(bookId)) return true;
      return false;
    };

    for (const record of plan.progress) {
      if (!refAllowed(record.bookId) || existingProgressIds.has(record.bookId)) {
        summary.progressSkipped += 1;
        continue;
      }
      await stores.progress.put(record);
      existingProgressIds.add(record.bookId);
      summary.progressAdded += 1;
    }
    for (const record of plan.sessions) {
      if (existingSessionIds.has(record.id) || skippedBookIds.has(record.bookId)) {
        summary.sessionsSkipped += 1;
        continue;
      }
      await stores.sessions.put(record);
      existingSessionIds.add(record.id);
      summary.sessionsAdded += 1;
    }
    for (const record of plan.annotations) {
      if (!refAllowed(record.bookId) || existingAnnotationIds.has(record.id)) {
        summary.annotationsSkipped += 1;
        continue;
      }
      await stores.annotations.put(record);
      existingAnnotationIds.add(record.id);
      summary.annotationsAdded += 1;
    }
    for (const record of plan.selectionAnnotations) {
      if (!refAllowed(record.bookId) || existingSelectionIds.has(record.id)) {
        summary.selectionAnnotationsSkipped += 1;
        continue;
      }
      await stores.selectionAnnotations.put(record);
      existingSelectionIds.add(record.id);
      summary.selectionAnnotationsAdded += 1;
    }
    for (const record of plan.translations) {
      if (!refAllowed(record.bookId) || existingTranslationIds.has(record.key)) {
        summary.translationsSkipped += 1;
        continue;
      }
      await stores.translations.put(record);
      existingTranslationIds.add(record.key);
      summary.translationsAdded += 1;
    }
    for (const record of plan.vocabulary) {
      const refOk = record.bookId ? refAllowed(record.bookId) : true;
      if (!refOk || existingVocabularyIds.has(record.id)) {
        summary.vocabularySkipped += 1;
        continue;
      }
      await stores.vocabulary.put(record);
      existingVocabularyIds.add(record.id);
      summary.vocabularyAdded += 1;
    }

    if (plan.settings && existingBookIds.size === 0 && !existingSettings) {
      await stores.settings.put({ ...plan.settings, key: SETTINGS_KEY });
      summary.settingsRestored = true;
    }

    const incomingDicts = plan.dictionaries ?? [];
    if (incomingDicts.length > 0) {
      const existingDictRecord = (await stores.settings.get(DICTIONARIES_KEY)) as unknown as DictionariesRecord | undefined;
      const existingPackages = existingDictRecord && Array.isArray(existingDictRecord.packages) ? existingDictRecord.packages : [];
      const mergedPackages = [...existingPackages];
      const existingIds = new Set(existingPackages.map((pkg) => pkg.id));
      for (const pkg of incomingDicts) {
        if (existingIds.has(pkg.id)) {
          summary.dictionaryPackagesSkipped += 1;
          continue;
        }
        mergedPackages.push(pkg);
        existingIds.add(pkg.id);
        summary.dictionaryPackagesAdded += 1;
      }
      if (summary.dictionaryPackagesAdded > 0) {
        await stores.settings.put({ key: DICTIONARIES_KEY, packages: mergedPackages } as unknown as SettingsRecord);
      }
    }

    await tx.done;
    return summary;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // already aborted / finished
    }
    throw err;
  }
}
