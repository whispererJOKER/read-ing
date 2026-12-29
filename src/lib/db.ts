import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Annotation,
  AppSettings,
  Book,
  PdfFileRecord,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
} from '../types';
import { DEFAULT_SETTINGS, mergeSettings } from './defaults';
import { normalizeSelectionAnnotation } from './selection';

export { DEFAULT_SETTINGS, mergeSettings } from './defaults';

/**
 * Readest 本地 IndexedDB（库名 readest-db，version 3）
 * stores：books / progress / sessions / translations / annotations / settings / pdfFiles / selectionAnnotations
 * v3 仅新增 selectionAnnotations 与 byBook 索引，旧 stores 与旧记录保持不变。
 */

export const DB_NAME = 'readest-db';
export const DB_VERSION = 3;
export const SETTINGS_KEY = 'app';

type SettingsRecord = AppSettings & { key: string };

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
  selectionAnnotations: {
    key: string;
    value: SelectionAnnotation;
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
        if (!db.objectStoreNames.contains('selectionAnnotations')) {
          const store = db.createObjectStore('selectionAnnotations', { keyPath: 'id' });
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
    ['books', 'progress', 'annotations', 'selectionAnnotations', 'translations', 'pdfFiles'],
    'readwrite',
  );
  const annotationStore = tx.objectStore('annotations');
  const selectionStore = tx.objectStore('selectionAnnotations');
  const translationStore = tx.objectStore('translations');

  await tx.objectStore('books').delete(bookId);
  await tx.objectStore('progress').delete(bookId);
  await tx.objectStore('pdfFiles').delete(bookId);

  const annotationKeys = await annotationStore.index('byBook').getAllKeys(bookId);
  await Promise.all(annotationKeys.map((key) => annotationStore.delete(key)));
  const selectionKeys = await selectionStore.index('byBook').getAllKeys(bookId);
  await Promise.all(selectionKeys.map((key) => selectionStore.delete(key)));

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

export async function deletePdfFile(bookId: string): Promise<void> {
  const db = await getDB();
  await db.delete('pdfFiles', bookId);
}
