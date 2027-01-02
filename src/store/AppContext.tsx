import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AIConfig,
  Annotation,
  AppSettings,
  Book,
  BookFileRecord,
  DictionaryPackage,
  ExportBookMeta,
  ExportData,
  PdfFileRecord,
  ReaderPreferences,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
  VocabularyEntry,
} from '../types';
import * as db from '../lib/db';
import { normalizeVocabularyEntry } from '../lib/vocabulary';
import { selectionFieldKey } from '../lib/selection';
import { createDefaultSettings, mergeSettings } from '../lib/defaults';
import { detectBookFormat, finalizeBook, parseBookFile, parsePastedText, readFileBytes, type PastedTextInput } from '../lib/parsers';
import { parsePdfFile } from '../lib/pdf';
import { getSampleBooks } from '../lib/samples';
import { computeStats } from '../lib/stats';
import {
  BACKUP_LIMITS,
  buildBackupArchive,
  parseBackupBytes,
  previewBackup,
  sha256Hex,
  type ParsedBackup,
  type PreparedBackup,
} from '../lib/backup';
import type { BackupCommitSummary } from '../lib/db';
import { APP_VERSION } from '../lib/version';

/**
 * 应用全局状态：启动并行加载 IndexedDB → 首次写入示例书（seeded 标记）→ 提供全部读写方法。
 * 所有持久化方法先写库再更新内存状态；写库失败会向上抛出错误，内存状态保持不变。
 */

export interface AppContextValue {
  /** 启动加载是否完成（深链进入阅读器时必须等待 ready 后再从 books 查找） */
  ready: boolean;
  /** 按 lastOpenedAt 倒序，其次 addedAt 倒序 */
  books: Book[];
  /** bookId → ReadingProgress */
  progress: Record<string, ReadingProgress>;
  settings: AppSettings;
  /** 全部历史阅读会话（按 startedAt 倒序） */
  sessions: ReadingSession[];
  /** 全部标注（按书过滤由页面处理） */
  annotations: Annotation[];
  /** 全部选区标注（按书/章过滤由页面处理） */
  selectionAnnotations: SelectionAnnotation[];
  /** 全部生词本条目 */
  vocabulary: VocabularyEntry[];
  /** 本地导入词典包（read-ing-dictionary-v1） */
  dictionaryPackages: DictionaryPackage[];
  /** 启动加载失败时的可读错误信息 */
  error?: string;

  importBook(file: File): Promise<Book>;
  /** 导入粘贴文本为 TXT 书籍（纯本地；标题/作者可选，原文写入 bookFiles 供备份） */
  importPastedText(input: PastedTextInput): Promise<Book>;
  deleteBook(bookId: string): Promise<void>;
  restoreSamples(): Promise<void>;
  updateSettings(patch: Partial<AppSettings> | ((s: AppSettings) => AppSettings)): Promise<void>;
  saveAIConfig(ai: AIConfig): Promise<void>;
  saveReaderPrefs(patch: Partial<ReaderPreferences>): Promise<void>;
  /** saveReaderPrefs 的别名 */
  updateReaderPrefs(patch: Partial<ReaderPreferences>): Promise<void>;
  saveProgress(progress: ReadingProgress): Promise<void>;
  /** 新增会话；若 id 已存在则覆盖 */
  saveSession(session: ReadingSession): Promise<void>;
  /** 更新 lastOpenedAt 并持久化（阅读器进入时调用） */
  touchBook(bookId: string): Promise<void>;
  addAnnotation(annotation: Annotation): Promise<void>;
  removeAnnotation(id: string): Promise<void>;
  /** 新增或覆盖一条选区标注 */
  saveSelectionAnnotation(annotation: SelectionAnnotation): Promise<void>;
  toggleSelectionAnnotation(annotation: SelectionAnnotation): Promise<SelectionAnnotation | null>;
  removeSelectionAnnotation(id: string): Promise<void>;
  /** 新增或覆盖一条生词本条目 */
  saveVocabulary(entry: VocabularyEntry): Promise<void>;
  removeVocabulary(id: string): Promise<void>;
  /** 导入或替换一个本地词典包（id 相同则替换），仅保存在本机 */
  saveDictionaryPackage(pkg: DictionaryPackage): Promise<void>;
  /** 删除本地导入的词典包 */
  removeDictionaryPackage(id: string): Promise<void>;
  loadChapterTranslations(
    bookId: string,
    chapterIndex: number,
    targetLanguage: string,
  ): Promise<Record<number, string>>;
  saveChapterTranslation(entry: TranslationEntry): Promise<void>;
  clearChapterTranslations(bookId: string, chapterIndex: number, targetLanguage: string): Promise<void>;
  /** 清空全部会话并刷新状态（进度与书库保留） */
  resetStats(): Promise<void>;
  /** 导出 JSON（脱敏：不含 apiKey；书本仅导出元数据，不包含正文） */
  exportData(): Promise<Blob>;
  /** 导出完整 ZIP 备份（书籍原始字节、PDF、进度、设置脱敏、会话、新旧标注、书签、译文） */
  exportBackup(): Promise<Blob>;
  /** 读取并完整校验备份文件，返回预览信息；不会写入任何数据 */
  prepareBackupImport(file: File): Promise<PreparedBackup>;
  /** 事务导入已校验的备份；merge 不覆盖现有数据，replace 仅在显式确认后清空还原 */
  applyBackupImport(prepared: PreparedBackup, mode: 'merge' | 'replace'): Promise<BackupCommitSummary>;
}

const AppContext = createContext<AppContextValue | null>(null);

function sortBooks(list: Book[]): Book[] {
  return list
    .slice()
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt);
}

function sortSessions(list: ReadingSession[]): ReadingSession[] {
  return list.slice().sort((a, b) => b.startedAt - a.startedAt);
}

function toProgressMap(list: ReadingProgress[]): Record<string, ReadingProgress> {
  const map: Record<string, ReadingProgress> = {};
  for (const item of list) map[item.bookId] = item;
  return map;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return '未知错误';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [progress, setProgress] = useState<Record<string, ReadingProgress>>({});
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selectionAnnotations, setSelectionAnnotations] = useState<SelectionAnnotation[]>([]);
  const [vocabulary, setVocabulary] = useState<VocabularyEntry[]>([]);
  const [dictionaryPackages, setDictionaryPackages] = useState<DictionaryPackage[]>([]);
  const [error, setError] = useState<string | undefined>(undefined);

  const stateRef = useRef({ books, progress, settings, sessions, annotations, selectionAnnotations, vocabulary, dictionaryPackages });
  stateRef.current = { books, progress, settings, sessions, annotations, selectionAnnotations, vocabulary, dictionaryPackages };

  const bootstrappedRef = useRef(false);

  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    (async () => {
      try {
        const [
          loadedSettings,
          loadedBooks,
          loadedProgress,
          loadedSessions,
          loadedAnnotations,
          loadedSelections,
          loadedVocabulary,
          loadedDictionaries,
        ] = await Promise.all([
          db.getSettings(),
          db.getAllBooks(),
          db.getAllProgress(),
          db.getAllSessions(),
          db.getAllAnnotations(),
          db.getAllSelectionAnnotations(),
          db.getAllVocabulary(),
          db.getDictionaryPackages(),
        ]);

        let nextSettings = loadedSettings;
        let nextBooks = loadedBooks;

        // 首次运行：写入示例书并设置 seeded 标记；之后删除示例书不会再次自动写入
        if (!loadedSettings.seeded) {
          const existingIds = new Set(loadedBooks.map((b) => b.id));
          const samples = getSampleBooks().filter((b) => !existingIds.has(b.id));
          if (samples.length > 0) {
            await Promise.all(samples.map((b) => db.putBook(b)));
            nextBooks = [...loadedBooks, ...samples];
          }
          nextSettings = mergeSettings({ ...loadedSettings, seeded: true });
          await db.putSettings(nextSettings);
        }

        setSettings(nextSettings);
        setBooks(sortBooks(nextBooks));
        setProgress(toProgressMap(loadedProgress));
        setSessions(sortSessions(loadedSessions));
        setAnnotations(loadedAnnotations);
        setSelectionAnnotations(loadedSelections);
        setVocabulary(loadedVocabulary);
        setDictionaryPackages(loadedDictionaries);
        setError(undefined);
      } catch (err) {
        console.error('[readest] 初始化本地数据失败', err);
        setError(`加载本地数据失败：${errorMessage(err)}`);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const reloadAllFromDb = useCallback(async (): Promise<void> => {
    const [loadedSettings, loadedBooks, loadedProgress, loadedSessions, loadedAnnotations, loadedSelections, loadedVocabulary, loadedDictionaries] =
      await Promise.all([
        db.getSettings(),
        db.getAllBooks(),
        db.getAllProgress(),
        db.getAllSessions(),
        db.getAllAnnotations(),
        db.getAllSelectionAnnotations(),
        db.getAllVocabulary(),
        db.getDictionaryPackages(),
      ]);
    const nextBooks = sortBooks(loadedBooks);
    const nextProgress = toProgressMap(loadedProgress);
    const nextSessions = sortSessions(loadedSessions);
    stateRef.current = {
      books: nextBooks,
      progress: nextProgress,
      settings: loadedSettings,
      sessions: nextSessions,
      annotations: loadedAnnotations,
      selectionAnnotations: loadedSelections,
      vocabulary: loadedVocabulary,
      dictionaryPackages: loadedDictionaries,
    };
    setSettings(loadedSettings);
    setBooks(nextBooks);
    setProgress(nextProgress);
    setSessions(nextSessions);
    setAnnotations(loadedAnnotations);
    setSelectionAnnotations(loadedSelections);
    setVocabulary(loadedVocabulary);
    setDictionaryPackages(loadedDictionaries);
  }, []);

  // -------------------------------------------------------------------------
  // 书库
  // -------------------------------------------------------------------------

  const importBook = useCallback(async (file: File): Promise<Book> => {
    if (detectBookFormat(file.name || '', file.type || '') === 'pdf') {
      const { parsed, data } = await parsePdfFile(file);
      const book = finalizeBook(parsed);
      await db.putBookWithSource(book, {
        kind: 'pdf',
        record: { bookId: book.id, data, size: data.byteLength, addedAt: Date.now() },
      });
      setBooks((prev) => sortBooks([...prev.filter((b) => b.id !== book.id), book]));
      return book;
    }
    const raw = await readFileBytes(file);
    const bytes = new Uint8Array(raw);
    const book = await parseBookFile(file);
    if (bytes.length > 0) {
      await db.putBookWithSource(book, {
        kind: 'book',
        record: {
          bookId: book.id,
          data: bytes,
          size: bytes.length,
          sha256: await sha256Hex(bytes),
          fileName: file.name || book.sourceFileName || `${book.id}.${book.format}`,
          mediaType: file.type || (book.format === 'mobi' ? 'application/x-mobipocket-ebook' : 'application/octet-stream'),
          addedAt: Date.now(),
        },
      });
    } else {
      await db.putBook(book);
    }
    setBooks((prev) => sortBooks([...prev.filter((b) => b.id !== book.id), book]));
    return book;
  }, []);

  const importPastedText = useCallback(async (input: PastedTextInput): Promise<Book> => {
    const parsed = parsePastedText(input);
    const book = finalizeBook(parsed);
    const normalized = String(input.text ?? '').replace(/\r\n?/g, '\n');
    const bytes = new TextEncoder().encode(normalized);
    await db.putBookWithSource(book, {
      kind: 'book',
      record: {
        bookId: book.id,
        data: bytes,
        size: bytes.length,
        sha256: await sha256Hex(bytes),
        fileName: book.sourceFileName || `${book.id}.txt`,
        mediaType: 'text/plain;charset=utf-8',
        addedAt: Date.now(),
      },
    });
    setBooks((prev) => sortBooks([...prev.filter((b) => b.id !== book.id), book]));
    return book;
  }, []);

  const deleteBook = useCallback(async (bookId: string): Promise<void> => {
    // db.deleteBook 会级联清理 progress / annotations / selectionAnnotations / translations / pdfFiles，并保留历史 sessions
    await db.deleteBook(bookId);
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    setProgress((prev) => {
      if (!(bookId in prev)) return prev;
      const next = { ...prev };
      delete next[bookId];
      return next;
    });
    setAnnotations((prev) => prev.filter((a) => a.bookId !== bookId));
    setSelectionAnnotations((prev) => prev.filter((a) => a.bookId !== bookId));
    setVocabulary((prev) => prev.filter((v) => v.bookId !== bookId));
  }, []);

  const restoreSamples = useCallback(async (): Promise<void> => {
    const samples = getSampleBooks();
    await Promise.all(samples.map((b) => db.putBook(b)));
    const sampleIds = new Set(samples.map((b) => b.id));
    setBooks((prev) => sortBooks([...prev.filter((b) => !sampleIds.has(b.id)), ...samples]));
  }, []);

  const touchBook = useCallback(async (bookId: string): Promise<void> => {
    const existing = stateRef.current.books.find((b) => b.id === bookId);
    if (!existing) return;
    let latest = existing;
    try {
      const fromDb = await db.getBook(bookId);
      if (fromDb) latest = fromDb;
    } catch {
      // 读取失败时使用内存中的书
    }
    const updated: Book = { ...latest, lastOpenedAt: Date.now() };
    await db.putBook(updated);
    setBooks((prev) => sortBooks(prev.map((b) => (b.id === bookId ? updated : b))));
  }, []);

  // -------------------------------------------------------------------------
  // 设置
  // -------------------------------------------------------------------------

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings> | ((s: AppSettings) => AppSettings)): Promise<void> => {
      const current = stateRef.current.settings;
      const candidate = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
      const next = mergeSettings(candidate, current);
      await db.putSettings(next);
      stateRef.current = { ...stateRef.current, settings: next };
      setSettings(next);
    },
    [],
  );

  const saveAIConfig = useCallback(async (ai: AIConfig): Promise<void> => {
    const current = stateRef.current.settings;
    const next = mergeSettings({ ...current, ai: { ...current.ai, ...ai } }, current);
    await db.putSettings(next);
    stateRef.current = { ...stateRef.current, settings: next };
    setSettings(next);
  }, []);

  const saveReaderPrefs = useCallback(async (patch: Partial<ReaderPreferences>): Promise<void> => {
    const current = stateRef.current.settings;
    const next = mergeSettings({ ...current, reader: { ...current.reader, ...patch } }, current);
    await db.putSettings(next);
    stateRef.current = { ...stateRef.current, settings: next };
    setSettings(next);
  }, []);

  // -------------------------------------------------------------------------
  // 进度、会话、标注
  // -------------------------------------------------------------------------

  const saveProgress = useCallback(async (p: ReadingProgress): Promise<void> => {
    await db.putProgress(p);
    setProgress((prev) => ({ ...prev, [p.bookId]: p }));
  }, []);

  const saveSession = useCallback(async (session: ReadingSession): Promise<void> => {
    await db.putSession(session);
    setSessions((prev) => sortSessions([...prev.filter((s) => s.id !== session.id), session]));
  }, []);

  const addAnnotation = useCallback(async (annotation: Annotation): Promise<void> => {
    await db.putAnnotation(annotation);
    setAnnotations((prev) => {
      const index = prev.findIndex((a) => a.id === annotation.id);
      if (index === -1) return [...prev, annotation];
      const next = prev.slice();
      next[index] = annotation;
      return next;
    });
  }, []);

  const removeAnnotation = useCallback(async (id: string): Promise<void> => {
    await db.deleteAnnotation(id);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const saveSelectionAnnotation = useCallback(async (annotation: SelectionAnnotation): Promise<void> => {
    await db.putSelectionAnnotation(annotation);
    setSelectionAnnotations((prev) => {
      const index = prev.findIndex((a) => a.id === annotation.id);
      if (index === -1) return [...prev, annotation];
      const next = prev.slice();
      next[index] = annotation;
      return next;
    });
  }, []);

  const toggleSelectionAnnotation = useCallback(async (annotation: SelectionAnnotation): Promise<SelectionAnnotation | null> => {
    const result = await db.toggleSelectionAnnotation(annotation);
    setSelectionAnnotations((prev) => {
      const removed = new Set(result.deletedIds);
      const rest = prev.filter((item) => !removed.has(item.id));
      if (!result.annotation) return rest;
      const index = rest.findIndex((item) => item.id === result.annotation!.id);
      if (index < 0) return [...rest, result.annotation];
      const next = rest.slice();
      next[index] = result.annotation;
      return next;
    });
    return result.annotation;
  }, []);

  const removeSelectionAnnotation = useCallback(async (id: string): Promise<void> => {
    const removed = await db.deleteSelectionAnnotationGroup(id);
    const ids = new Set(removed.map((item) => item.id));
    setSelectionAnnotations((prev) => prev.filter((item) => !ids.has(item.id)));
  }, []);

  const saveVocabulary = useCallback(async (entry: VocabularyEntry): Promise<void> => {
    const normalized = normalizeVocabularyEntry(entry);
    if (!normalized) throw new Error('无效的生词条目');
    await db.putVocabulary(normalized);
    setVocabulary((prev) => {
      const index = prev.findIndex((item) => item.id === normalized.id);
      if (index === -1) return [...prev, normalized];
      const next = prev.slice();
      next[index] = normalized;
      return next;
    });
  }, []);

  const removeVocabulary = useCallback(async (id: string): Promise<void> => {
    await db.deleteVocabulary(id);
    setVocabulary((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const saveDictionaryPackage = useCallback(async (pkg: DictionaryPackage): Promise<void> => {
    const current = stateRef.current.dictionaryPackages;
    const next = [...current.filter((item) => item.id !== pkg.id), pkg];
    await db.putDictionaryPackages(next);
    stateRef.current = { ...stateRef.current, dictionaryPackages: next };
    setDictionaryPackages(next);
  }, []);

  const removeDictionaryPackage = useCallback(async (id: string): Promise<void> => {
    const current = stateRef.current.dictionaryPackages;
    const next = current.filter((item) => item.id !== id);
    await db.putDictionaryPackages(next);
    stateRef.current = { ...stateRef.current, dictionaryPackages: next };
    setDictionaryPackages(next);
  }, []);

  // -------------------------------------------------------------------------
  // 译文缓存
  // -------------------------------------------------------------------------

  const loadChapterTranslations = useCallback(
    async (bookId: string, chapterIndex: number, targetLanguage: string): Promise<Record<number, string>> => {
      const entries = await db.getTranslations(bookId, chapterIndex, targetLanguage);
      entries.sort((a, b) => a.createdAt - b.createdAt);
      const map: Record<number, string> = {};
      for (const entry of entries) map[entry.blockId] = entry.text;
      return map;
    },
    [],
  );

  const saveChapterTranslation = useCallback(async (entry: TranslationEntry): Promise<void> => {
    await db.putTranslation(entry);
  }, []);

  const clearChapterTranslations = useCallback(
    async (bookId: string, chapterIndex: number, targetLanguage: string): Promise<void> => {
      await db.deleteTranslations(bookId, chapterIndex, targetLanguage);
    },
    [],
  );

  // -------------------------------------------------------------------------
  // 统计与导出
  // -------------------------------------------------------------------------

  const resetStats = useCallback(async (): Promise<void> => {
    await db.deleteAllSessions();
    setSessions([]);
  }, []);

  const exportData = useCallback(async (): Promise<Blob> => {
    let freshSettings: AppSettings;
    let freshBooks: Book[];
    let freshProgress: ReadingProgress[];
    let freshSessions: ReadingSession[];
    let freshAnnotations: Annotation[];
    let freshSelections: SelectionAnnotation[];
    let freshVocabulary: VocabularyEntry[];
    try {
      [freshSettings, freshBooks, freshProgress, freshSessions, freshAnnotations, freshSelections, freshVocabulary] =
        await Promise.all([
          db.getSettings(),
          db.getAllBooks(),
          db.getAllProgress(),
          db.getAllSessions(),
          db.getAllAnnotations(),
          db.getAllSelectionAnnotations(),
          db.getAllVocabulary(),
        ]);
    } catch {
      // 数据库不可用时退回内存状态
      const s = stateRef.current;
      freshSettings = s.settings;
      freshBooks = s.books;
      freshProgress = Object.values(s.progress);
      freshSessions = s.sessions;
      freshAnnotations = s.annotations;
      freshSelections = s.selectionAnnotations;
      freshVocabulary = s.vocabulary;
    }

    const stats = computeStats(freshSessions);
    // 脱敏：导出数据中完全不包含 apiKey 字段
    const { apiKey: _omitted, ...safeAi } = freshSettings.ai;

    const bookMetas: ExportBookMeta[] = freshBooks.map((b) => {
      const meta: ExportBookMeta = {
        id: b.id,
        title: b.title,
        author: b.author,
        description: b.description,
        language: b.language,
        format: b.format,
        coverStyle: b.coverStyle,
        totalWords: b.totalWords,
        chapterCount: b.chapters.length,
        addedAt: b.addedAt,
      };
      if (b.pageCount !== undefined) meta.pageCount = b.pageCount;
      if (b.lastOpenedAt !== undefined) meta.lastOpenedAt = b.lastOpenedAt;
      if (b.sourceFileName) meta.sourceFileName = b.sourceFileName;
      if (b.builtin) meta.builtin = b.builtin;
      return meta;
    });

    const payload: ExportData = {
      app: 'Read I.N.G',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: { ...freshSettings, ai: safeAi },
      books: bookMetas,
      progress: freshProgress,
      sessions: freshSessions,
      annotations: freshAnnotations,
      selectionAnnotations: freshSelections,
      vocabulary: freshVocabulary,
      stats,
    };

    return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  }, []);

  const exportBackup = useCallback(async (): Promise<Blob> => {
    const [
      freshSettings,
      freshBooks,
      freshProgress,
      freshSessions,
      freshAnnotations,
      freshSelections,
      freshTranslations,
      freshBookFiles,
      freshPdfFiles,
      freshVocabulary,
      freshDictionaries,
    ] = await Promise.all([
      db.getSettings(),
      db.getAllBooks(),
      db.getAllProgress(),
      db.getAllSessions(),
      db.getAllAnnotations(),
      db.getAllSelectionAnnotations(),
      db.getAllTranslations(),
      db.getAllBookFiles(),
      db.getAllPdfFiles(),
      db.getAllVocabulary(),
      db.getDictionaryPackages(),
    ]);
    const { data } = await buildBackupArchive({
      appVersion: APP_VERSION,
      settings: freshSettings,
      books: freshBooks,
      progress: freshProgress,
      sessions: freshSessions,
      annotations: freshAnnotations,
      selectionAnnotations: freshSelections,
      translations: freshTranslations,
      vocabulary: freshVocabulary,
      dictionaries: freshDictionaries,
      bookFiles: freshBookFiles,
      pdfFiles: freshPdfFiles,
    });
    return new Blob([data as unknown as BlobPart], { type: 'application/zip' });
  }, []);

  const prepareBackupImport = useCallback(async (file: File): Promise<PreparedBackup> => {
    if (!file) throw new Error('未选择备份文件');
    if (file.size > BACKUP_LIMITS.maxZipBytes) throw new Error('备份文件超过大小上限（256 MiB）');
    const raw = await readFileBytes(file);
    const bytes = new Uint8Array(raw);
    const payload: ParsedBackup = await parseBackupBytes(bytes, file.name || '');
    const [existingBooks, existingProgress, existingSessions, existingAnnotations, existingSelections, existingTranslations, existingVocabulary] =
      await Promise.all([
        db.getAllBooks(),
        db.getAllProgress(),
        db.getAllSessions(),
        db.getAllAnnotations(),
        db.getAllSelectionAnnotations(),
        db.getAllTranslations(),
        db.getAllVocabulary(),
      ]);
    const preview = previewBackup(payload, {
      books: existingBooks,
      progress: existingProgress,
      sessions: existingSessions,
      annotations: existingAnnotations,
      selectionAnnotations: existingSelections,
      translations: existingTranslations,
      vocabulary: existingVocabulary,
    });
    return { fileName: file.name || 'backup', payload, preview };
  }, []);

  const applyBackupImport = useCallback(
    async (prepared: PreparedBackup, mode: 'merge' | 'replace'): Promise<BackupCommitSummary> => {
      const { payload } = prepared;
      if (mode === 'replace' && payload.kind !== 'zip') {
        throw new Error('旧版 JSON 备份仅含元数据，不支持清空还原；请使用合并导入');
      }
      const localSettings = await db.getSettings();
      const importedSettings = mergeSettings(payload.settings);
      importedSettings.seeded = true;
      const sameAi = localSettings.ai.provider === importedSettings.ai.provider && localSettings.ai.baseUrl === importedSettings.ai.baseUrl;
      importedSettings.ai.apiKey = sameAi ? localSettings.ai.apiKey : '';

      const now = Date.now();
      const bookFiles: BookFileRecord[] = [];
      const pdfFiles: PdfFileRecord[] = [];
      for (const [bookId, source] of payload.sources) {
        if (source.kind === 'pdf') {
          pdfFiles.push({ bookId, data: source.bytes, size: source.bytes.length, addedAt: now });
        } else {
          bookFiles.push({
            bookId,
            data: source.bytes,
            size: source.bytes.length,
            sha256: source.sha256,
            fileName: source.fileName,
            mediaType: source.mediaType,
            addedAt: now,
          });
        }
      }

      let books = payload.books;
      let progress = payload.progress;
      let annotations = payload.annotations;
      let selectionAnnotations = payload.selectionAnnotations;
      let sessions = payload.sessions;
      let translations = payload.translations;
      let vocabulary = payload.vocabulary;

      if (payload.kind === 'legacy-json') {
        books = [];
        const currentBooks = await db.getAllBooks();
        const lookup = new Map(currentBooks.map((b) => [b.id, b]));
        const hasBlock = (bookId: string, chapterIndex: number, blockId: number): boolean => {
          const book = lookup.get(bookId);
          const chapter = book?.chapters[chapterIndex];
          return !!chapter && chapter.blocks.some((block) => block.id === blockId);
        };
        progress = payload.progress.filter((p) => {
          const book = lookup.get(p.bookId);
          if (!book || p.chapterIndex >= book.chapters.length) return false;
          if (p.anchorBlockId > 0 && !hasBlock(p.bookId, p.chapterIndex, p.anchorBlockId)) return false;
          return true;
        });
        annotations = payload.annotations.filter((a) => hasBlock(a.bookId, a.chapterIndex, a.blockId));
        selectionAnnotations = payload.selectionAnnotations.filter((sel) => {
          const book = lookup.get(sel.bookId);
          const chapter = book?.chapters[sel.chapterIndex];
          if (!book || !chapter) return false;
          return sel.ranges.every((range) => {
            const block = chapter.blocks.find((b) => b.id === range.blockId);
            return !!block && range.end <= block.text.length;
          });
        });
        translations = [];
        vocabulary = payload.vocabulary.filter((entry) => !entry.bookId || lookup.has(entry.bookId));
      }

      const summary = await db.commitBackupPlan({
        books,
        bookFiles,
        pdfFiles,
        progress,
        sessions,
        annotations,
        selectionAnnotations,
        translations,
        vocabulary,
        dictionaries: payload.dictionaries ?? [],
        settings: mode === 'replace' ? importedSettings : undefined,
        replace: mode === 'replace',
        allowExistingBookRefs: payload.kind === 'legacy-json',
      });
      await reloadAllFromDb();
      return summary;
    },
    [reloadAllFromDb],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      books,
      progress,
      settings,
      sessions,
      annotations,
      selectionAnnotations,
      vocabulary,
      dictionaryPackages,
      error,
      importBook,
      importPastedText,
      deleteBook,
      restoreSamples,
      updateSettings,
      saveAIConfig,
      saveReaderPrefs,
      updateReaderPrefs: saveReaderPrefs,
      saveProgress,
      saveSession,
      touchBook,
      addAnnotation,
      removeAnnotation,
      saveSelectionAnnotation,
  removeSelectionAnnotation,
  toggleSelectionAnnotation,
      saveVocabulary,
      removeVocabulary,
      saveDictionaryPackage,
      removeDictionaryPackage,
      loadChapterTranslations,
      saveChapterTranslation,
      clearChapterTranslations,
      resetStats,
      exportData,
      exportBackup,
      prepareBackupImport,
      applyBackupImport,
    }),
    [
      ready,
      books,
      progress,
      settings,
      sessions,
      annotations,
      selectionAnnotations,
      vocabulary,
      dictionaryPackages,
      error,
      importBook,
      importPastedText,
      deleteBook,
      restoreSamples,
      updateSettings,
      saveAIConfig,
      saveReaderPrefs,
      saveProgress,
      saveSession,
      touchBook,
      addAnnotation,
      removeAnnotation,
      saveSelectionAnnotation,
      removeSelectionAnnotation,
      toggleSelectionAnnotation,
      saveVocabulary,
      removeVocabulary,
      saveDictionaryPackage,
      removeDictionaryPackage,
      loadChapterTranslations,
      saveChapterTranslation,
      clearChapterTranslations,
      resetStats,
      exportData,
      exportBackup,
      prepareBackupImport,
      applyBackupImport,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** 读取全局应用状态；必须在 <AppProvider> 内使用 */
export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 <AppProvider> 内使用');
  return ctx;
}

export { AppContext };
