import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { BookX, Feather, Library } from 'lucide-react';
import type {
  AIConfig,
  Annotation,
  Book,
  ReaderPreferences,
  ReadingProgress,
} from '../types';
import { useApp } from '../store/AppContext';
import { useToast } from '../components/ToastProvider';
import { isAIConfigured } from '../lib/ai';
import { useReadingTracker } from '../hooks/useReadingTracker';
import { clampNumber, displayPercent } from '../hooks/trackerHelpers';
import { parseVolumeKeyDirection, planPageTurn } from '../hooks/pagingHelpers';
import ReaderToolbar from '../components/reader/ReaderToolbar';
import ChapterView from '../components/reader/ChapterView';
import TocDrawer, { type TocDrawerTab } from '../components/reader/TocDrawer';
import AppearanceDrawer from '../components/reader/AppearanceDrawer';
import AiPopover from '../components/reader/AiPopover';
import AiSetupModal from '../components/reader/AiSetupModal';
import WordLensPopover, { type WordLensAnchor } from '../components/reader/WordLensPopover';
import BookSearchPanel from '../components/reader/BookSearchPanel';
import PdfReaderView from '../components/reader/PdfReaderView';
import TtsPanel from '../components/reader/TtsPanel';
import { useReaderTts } from '../components/reader/useReaderTts';
import type { BookSearchResult } from '../lib/search';
import { IDLE_CHAPTER_JOB, useTranslationEngine } from '../components/reader/useTranslationEngine';
import {
  READER_FONT_STACKS,
  collectVisibleSourceBlockIds,
  copyTextToClipboard,
  excerpt,
  isEditableTarget,
  isTranslatableBlock,
  newId,
  prefersReducedMotion,
  shallowEqualReaderPrefs,
} from '../components/reader/utils';
import '../styles/reader.css';

type DrawerState = { type: 'toc'; tab: TocDrawerTab } | { type: 'appearance' } | null;

type PendingIntent =
  | { kind: 'block'; blockId: number; force?: boolean }
  | { kind: 'chapter' }
  | { kind: 'visible' };

type PendingIntentWithAi = PendingIntent & { aiSnapshot?: AIConfig; nonce: number };

const EMPTY_STRINGS: Record<number, string> = {};
const EMPTY_FLAGS: Record<number, boolean> = {};

/**
 * 阅读器页面入口：等待数据 ready → 查找书籍 → 渲染全屏 ReaderView（按书 id 重新挂载）。
 * 书籍不存在或没有章节时给出优雅的说明与「返回书库」。
 */
export default function ReaderPage() {
  const { bookId } = useParams<{ bookId: string }>();
  const { ready, books, settings } = useApp();
  const navigate = useNavigate();
  const theme = settings?.reader?.theme ?? 'paper';

  if (!ready) {
    return (
      <div className="reader-root reader-state-root" data-reader-theme={theme}>
        <div className="reader-loading" role="status" aria-live="polite" data-reader-loading>
          <div className="reader-loading-mark" aria-hidden="true">
            <Feather size={26} strokeWidth={1.6} />
          </div>
          <p className="reader-loading-title">正在翻开书页</p>
          <p className="reader-loading-sub">备好纸墨、章节，还有你上次停留的地方…</p>
          <div className="reader-loading-lines" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    );
  }

  const book = bookId ? books.find((item) => item.id === bookId) : undefined;

  if (!book) {
    return (
      <div className="reader-root reader-state-root" data-reader-theme={theme}>
        <div className="reader-notfound" role="alert" data-reader-notfound>
          <div className="reader-notfound-mark" aria-hidden="true">
            <BookX size={30} strokeWidth={1.6} />
          </div>
          <p className="reader-eyebrow">READ I.N.G</p>
          <h1 className="reader-notfound-title">未找到这本书</h1>
          <p className="reader-notfound-text">它可能已被删除，或链接已经失效。回到书库，挑一本想读的书吧。</p>
          <button
            type="button"
            className="reader-btn reader-btn--primary reader-notfound-btn"
            onClick={() => navigate('/')}
          >
            <Library size={16} strokeWidth={1.9} aria-hidden="true" />
            返回书库
          </button>
        </div>
      </div>
    );
  }

  if (book.format === 'pdf') {
    return <PdfReaderView key={book.id} book={book} />;
  }

  if (book.chapters.length === 0) {
    return (
      <div className="reader-root reader-state-root" data-reader-theme={theme}>
        <div className="reader-notfound" role="alert">
          <div className="reader-notfound-mark" aria-hidden="true">
            <BookX size={30} strokeWidth={1.6} />
          </div>
          <p className="reader-eyebrow">READ I.N.G</p>
          <h1 className="reader-notfound-title">这本书没有可阅读的章节</h1>
          <p className="reader-notfound-text">它可能是空文件或格式不受支持。回到书库换一本试试。</p>
          <button
            type="button"
            className="reader-btn reader-btn--primary reader-notfound-btn"
            onClick={() => navigate('/')}
          >
            <Library size={16} strokeWidth={1.9} aria-hidden="true" />
            返回书库
          </button>
        </div>
      </div>
    );
  }

  return <ReaderView key={book.id} book={book} />;
}

function ReaderView({ book }: { book: Book }) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const {
    progress,
    settings,
    annotations,
    saveProgress,
    saveSession,
    touchBook,
    saveReaderPrefs,
    loadChapterTranslations,
    saveChapterTranslation,
    clearChapterTranslations,
    addAnnotation,
    removeAnnotation,
  } = useApp();

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // -------------------------------------------------------------------------
  // 阅读偏好：本地乐观更新 + 串行化持久化（避免异步写库回写造成滑块回跳）
  // -------------------------------------------------------------------------
  const [prefs, setPrefs] = useState<ReaderPreferences>(settings.reader);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const pendingPrefWritesRef = useRef(0);
  const prefWriteErrorRef = useRef(false);
  const prefTimerRef = useRef<number | null>(null);
  const prefChainRef = useRef<Promise<void>>(Promise.resolve());
  const saveReaderPrefsRef = useRef(saveReaderPrefs);
  saveReaderPrefsRef.current = saveReaderPrefs;

  const persistPrefsNow = useCallback(() => {
    if (prefTimerRef.current !== null) {
      window.clearTimeout(prefTimerRef.current);
      prefTimerRef.current = null;
    }
    const snapshot: ReaderPreferences = { ...prefsRef.current };
    pendingPrefWritesRef.current += 1;
    prefChainRef.current = prefChainRef.current.then(async () => {
      try {
        await saveReaderPrefsRef.current(snapshot);
      } catch (err) {
        prefWriteErrorRef.current = true;
        console.warn('[readest] 保存阅读偏好失败', err);
        toastRef.current.error('保存阅读设置失败，请稍后重试');
      } finally {
        pendingPrefWritesRef.current -= 1;
        if (pendingPrefWritesRef.current === 0 && prefWriteErrorRef.current) {
          prefWriteErrorRef.current = false;
          const fallback = settingsRef.current.reader;
          prefsRef.current = fallback;
          setPrefs(fallback);
        }
      }
    });
  }, []);
  const persistPrefsRef = useRef(persistPrefsNow);
  persistPrefsRef.current = persistPrefsNow;

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>, opts?: { debounce?: boolean }) => {
      const next: ReaderPreferences = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setPrefs(next);
      if (opts?.debounce) {
        if (prefTimerRef.current !== null) window.clearTimeout(prefTimerRef.current);
        prefTimerRef.current = window.setTimeout(() => {
          prefTimerRef.current = null;
          persistPrefsRef.current();
        }, 150);
      } else {
        persistPrefsRef.current();
      }
    },
    [],
  );

  const commitPrefs = useCallback(() => {
    if (prefTimerRef.current !== null) persistPrefsRef.current();
  }, []);

  // 外部（store）偏好变化时同步本地状态；有未完成写入时以本地为准，防止回跳
  useEffect(() => {
    if (pendingPrefWritesRef.current !== 0) return;
    const incoming = settings.reader;
    if (!shallowEqualReaderPrefs(prefsRef.current, incoming)) {
      prefsRef.current = incoming;
      setPrefs(incoming);
    }
  }, [settings.reader]);

  // 离开 / 页面隐藏时把防抖中的偏好写入落库
  useEffect(() => {
    const flushOnPageHide = () => {
      if (prefTimerRef.current !== null) persistPrefsRef.current();
    };
    window.addEventListener('pagehide', flushOnPageHide);
    return () => {
      window.removeEventListener('pagehide', flushOnPageHide);
      if (prefTimerRef.current !== null) persistPrefsRef.current();
    };
  }, []);

  // -------------------------------------------------------------------------
  // 章节与初始进度
  // -------------------------------------------------------------------------
  const initialProgressRef = useRef<ReadingProgress | null>(progress[book.id] ?? null);
  const initialChapter = useMemo(() => {
    const maxIdx = Math.max(0, book.chapters.length - 1);
    const raw = initialProgressRef.current?.chapterIndex ?? 0;
    return clampNumber(Math.floor(Number.isFinite(raw) ? raw : 0), 0, maxIdx);
  }, [book.chapters.length]);
  const [chapterIndex, setChapterIndex] = useState(initialChapter);
  const chapter = book.chapters[chapterIndex] ?? book.chapters[0];
  const scrollRef = useRef<HTMLElement | null>(null);

  // 进入阅读器：更新 lastOpenedAt（best effort）
  useEffect(() => {
    void touchBook(book.id).catch((err) => {
      console.warn('[readest] 更新最近打开时间失败', err);
    });
  }, [book.id, touchBook]);

  // -------------------------------------------------------------------------
  // 计时 / 会话 / 进度
  // -------------------------------------------------------------------------
  const idleTimeoutMs = settings.idleTimeoutSeconds * 1000;
  const aiConfigured = isAIConfigured(settings.ai);
  const sessionTargetLanguage =
    prefs.showTranslations && aiConfigured ? settings.ai.targetLanguage : undefined;

  const tracker = useReadingTracker({
    book,
    chapterIndex,
    enabled: book.chapters.length > 0,
    scrollRef,
    idleTimeoutMs,
    targetLanguage: sessionTargetLanguage,
    initialProgress: initialProgressRef.current,
    initialChapterIndex: initialChapter,
    saveProgress,
    saveSession,
  });
  const {
    frontierBlockId,
    jumpToBlock,
    getBookmarkBlockId,
    flush: flushTracker,
    reapplyRestore,
    registerInteraction,
    prepareChapterEntry,
    getProgress: getTrackerProgress,
  } = tracker;

  // 中英朗读（系统语音，不占用底部）
  const onTtsError = useCallback((message: string) => {
    toastRef.current.error(message, { title: '无法朗读' });
  }, []);
  const tts = useReaderTts({
    book,
    chapter,
    chapterIndex,
    chapterCount: book.chapters.length,
    frontierBlockId,
    setChapterIndex,
    onErrorToast: onTtsError,
  });

  // -------------------------------------------------------------------------
  // AI 译文引擎
  // -------------------------------------------------------------------------
  const engine = useTranslationEngine({
    book,
    chapterIndex,
    ai: settings.ai,
    loadChapterTranslations,
    saveChapterTranslation,
    clearChapterTranslations,
    toast,
  });
  const {
    syncedKey,
    translations: rawTranslations,
    streaming: rawStreaming,
    loading: rawLoading,
    errors: rawErrors,
    chapterJob: rawChapterJob,
    cacheLoading: rawCacheLoading,
    loadingCount: rawLoadingCount,
    translateBlock,
    startChapterJob,
    startBlocksJob,
    stopAll: stopAllTranslations,
    clearChapter,
  } = engine;

  // 切章 / 切换目标语言后的首帧（engine effect 尚未执行）不展示上一章的译文状态，避免闪烁
  const engineKey = `${book.id}:${chapterIndex}:${settings.ai.targetLanguage}`;
  const engineSynced = syncedKey === engineKey;
  const translations = engineSynced ? rawTranslations : EMPTY_STRINGS;
  const streaming = engineSynced ? rawStreaming : EMPTY_STRINGS;
  const loading = engineSynced ? rawLoading : EMPTY_FLAGS;
  const errors = engineSynced ? rawErrors : EMPTY_STRINGS;
  const chapterJob = engineSynced ? rawChapterJob : IDLE_CHAPTER_JOB;
  const cacheLoading = engineSynced ? rawCacheLoading : true;
  const loadingCount = engineSynced ? rawLoadingCount : 0;

  // 译文缓存等异步内容插入会改变锚点段落位置：缓存加载完成且用户尚未交互时，把锚点重新对齐到工具栏下方
  const prevCacheLoadingRef = useRef(true);
  useEffect(() => {
    if (prevCacheLoadingRef.current && !cacheLoading) {
      reapplyRestore();
    }
    prevCacheLoadingRef.current = cacheLoading;
  }, [cacheLoading, reapplyRestore]);

  // -------------------------------------------------------------------------
  // 标注（划线 / 笔记 / 书签）
  // -------------------------------------------------------------------------
  const bookAnnotations = useMemo(
    () => annotations.filter((a) => a.bookId === book.id),
    [annotations, book.id],
  );
  const chapterAnnotations = useMemo(
    () => bookAnnotations.filter((a) => a.chapterIndex === chapterIndex),
    [bookAnnotations, chapterIndex],
  );
  const highlights = useMemo(() => {
    const map = new Map<number, Annotation>();
    for (const a of chapterAnnotations) {
      if (a.type === 'highlight' && !map.has(a.blockId)) map.set(a.blockId, a);
    }
    return map;
  }, [chapterAnnotations]);
  const notes = useMemo(() => {
    const map = new Map<number, Annotation>();
    for (const a of chapterAnnotations) {
      if (a.type === 'note' && a.note && !map.has(a.blockId)) map.set(a.blockId, a);
    }
    return map;
  }, [chapterAnnotations]);

  const bookmarkActive = useMemo(
    () => chapterAnnotations.some((a) => a.type === 'bookmark' && a.blockId === frontierBlockId),
    [chapterAnnotations, frontierBlockId],
  );

  // -------------------------------------------------------------------------
  // UI 状态
  // -------------------------------------------------------------------------
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  // 支持 `/read/:bookId?ai=1` 直接打开 AI 快速配置弹层
  const [aiModalOpen, setAiModalOpen] = useState<boolean>(() => {
    try {
      return new URLSearchParams(location.search).get('ai') === '1';
    } catch {
      return false;
    }
  });
  const pendingIntentRef = useRef<PendingIntent | null>(null);
  const [pendingIntent, setPendingIntent] = useState<PendingIntentWithAi | null>(null);
  const [wordLens, setWordLens] = useState<{ word: string; anchor: WordLensAnchor } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [ttsPanelOpen, setTtsPanelOpen] = useState(false);
  const ttsPanelOpenRef = useRef(ttsPanelOpen);
  ttsPanelOpenRef.current = ttsPanelOpen;
  const ttsHandleRef = useRef({ status: tts.status, start: tts.start });
  ttsHandleRef.current = { status: tts.status, start: tts.start };
  const overlayOpen = drawer !== null || aiPanelOpen || aiModalOpen || searchOpen;

  // 最新数据镜像：让事件回调保持稳定（利于 BlockView 的 React.memo）
  const latestRef = useRef({
    book,
    chapter,
    chapterIndex,
    bookAnnotations,
    chapterAnnotations,
    highlights,
    notes,
    loading,
    translations,
    errors,
  });
  latestRef.current = {
    book,
    chapter,
    chapterIndex,
    bookAnnotations,
    chapterAnnotations,
    highlights,
    notes,
    loading,
    translations,
    errors,
  };

  const annotationBusyRef = useRef<Set<string>>(new Set());
  const withAnnotationLock = useCallback(async (key: string, task: () => Promise<void>) => {
    if (annotationBusyRef.current.has(key)) return;
    annotationBusyRef.current.add(key);
    try {
      await task();
    } finally {
      annotationBusyRef.current.delete(key);
    }
  }, []);

  const scrollByFraction = useCallback((fraction: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const delta = Math.round(window.innerHeight * fraction);
    try {
      el.scrollBy({ top: delta, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } catch {
      el.scrollTop += delta;
    }
  }, []);

  const isComicBook = book.format === 'cbz';
  const wordLensActive = !isComicBook && book.language === 'en' && settings.wordLensEnabled;

  const handleWordLensToggle = useCallback((word: string, anchor: WordLensAnchor) => {
    setWordLens((prev) => {
      if (
        prev &&
        prev.word === word &&
        Math.abs(prev.anchor.top - anchor.top) < 2 &&
        Math.abs(prev.anchor.left - anchor.left) < 2
      ) {
        return null;
      }
      return { word, anchor };
    });
  }, []);

  const closeWordLens = useCallback(() => setWordLens(null), []);

  useEffect(() => {
    if (overlayOpen) setWordLens(null);
  }, [overlayOpen]);

  useEffect(() => {
    setWordLens((prev) => (prev ? null : prev));
  }, [chapterIndex]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setWordLens((prev) => (prev ? null : prev));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const wordLensOpen = wordLens !== null;
  useEffect(() => {
    if (!wordLensOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-word-lens-popover]') || target.closest('ruby.word-lens')) return;
      setWordLens(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWordLens(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [wordLensOpen]);

  // -------------------------------------------------------------------------
  // 导航
  // -------------------------------------------------------------------------
  const goBack = useCallback(() => {
    navigate('/');
  }, [navigate]);

  const chapterCount = book.chapters.length;
  const selectChapter = useCallback(
    (index: number) => {
      const target = clampNumber(Math.floor(index), 0, Math.max(0, chapterCount - 1));
      setDrawer(null);
      setChapterIndex((prev) => (prev === target ? prev : target));
    },
    [chapterCount],
  );

  const goPrevChapter = useCallback(() => {
    setChapterIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNextChapter = useCallback(() => {
    setChapterIndex((prev) => Math.min(Math.max(0, chapterCount - 1), prev + 1));
  }, [chapterCount]);

  const openTocDrawer = useCallback(
    (tab: TocDrawerTab) => {
      flushTracker();
      setAiPanelOpen(false);
      setSearchOpen(false);
      setDrawer({ type: 'toc', tab });
    },
    [flushTracker],
  );

  const openAppearanceDrawer = useCallback(() => {
    setAiPanelOpen(false);
    setSearchOpen(false);
    setDrawer({ type: 'appearance' });
  }, []);

  const closeDrawer = useCallback(() => setDrawer(null), []);

  const openSearchPanel = useCallback(() => {
    flushTracker();
    setDrawer(null);
    setAiPanelOpen(false);
    setWordLens(null);
    setSearchOpen(true);
  }, [flushTracker]);

  const closeSearchPanel = useCallback(() => setSearchOpen(false), []);

  const handleSelectSearchResult = useCallback(
    (result: BookSearchResult) => {
      setSearchOpen(false);
      const target = result.chapterIndex;
      if (!Number.isInteger(target) || target < 0 || target >= chapterCount) return;
      const jumped = jumpToBlock(result.blockId, target);
      if (!jumped) setChapterIndex(target);
    },
    [chapterCount, jumpToBlock],
  );

  // -------------------------------------------------------------------------
  // 标注操作
  // -------------------------------------------------------------------------
  const handleToggleBookmark = useCallback(() => {
    const { book: bk, chapter: ch, chapterIndex: chIdx, chapterAnnotations: anns } = latestRef.current;
    if (!ch) return;
    const blockId = getBookmarkBlockId();
    const block = ch.blocks.find((b) => b.id === blockId) ?? ch.blocks[0];
    if (!block) return;
    const existing = anns.find((a) => a.type === 'bookmark' && a.blockId === block.id);
    const key = `bookmark:${chIdx}:${block.id}`;
    void withAnnotationLock(key, async () => {
      try {
        if (existing) {
          await removeAnnotation(existing.id);
          toastRef.current.info('已移除当前书签');
        } else {
          const text = excerpt(block.text, 80) || ch.title;
          const annotation: Annotation = {
            id: newId(),
            bookId: bk.id,
            chapterIndex: chIdx,
            blockId: block.id,
            type: 'bookmark',
            text,
            createdAt: Date.now(),
          };
          await addAnnotation(annotation);
          toastRef.current.success('已添加书签');
        }
      } catch (err) {
        console.warn('[readest] 更新书签失败', err);
        toastRef.current.error(existing ? '移除书签失败，请重试' : '添加书签失败，请重试');
      }
    });
  }, [addAnnotation, getBookmarkBlockId, removeAnnotation, withAnnotationLock]);

  const handleToggleHighlight = useCallback(
    (blockId: number) => {
      const {
        book: bk,
        chapter: ch,
        chapterIndex: chIdx,
        highlights: map,
      } = latestRef.current;
      const block = ch?.blocks.find((b) => b.id === blockId);
      if (!block) return;
      const existing = map.get(blockId);
      const key = `highlight:${chIdx}:${blockId}`;
      void withAnnotationLock(key, async () => {
        try {
          if (existing) {
            await removeAnnotation(existing.id);
            toastRef.current.info('已取消划线');
          } else {
            const annotation: Annotation = {
              id: newId(),
              bookId: bk.id,
              chapterIndex: chIdx,
              blockId,
              type: 'highlight',
              text: excerpt(block.text, 300),
              createdAt: Date.now(),
            };
            await addAnnotation(annotation);
            toastRef.current.info('已划线');
          }
        } catch (err) {
          console.warn('[readest] 更新划线失败', err);
          toastRef.current.error(existing ? '取消划线失败，请重试' : '划线失败，请重试');
        }
      });
    },
    [addAnnotation, removeAnnotation, withAnnotationLock],
  );

  const handleSaveNote = useCallback(
    async (blockId: number, noteText: string): Promise<boolean> => {
      const {
        book: bk,
        chapter: ch,
        chapterIndex: chIdx,
        notes: map,
      } = latestRef.current;
      const block = ch?.blocks.find((b) => b.id === blockId);
      const trimmed = noteText.trim();
      if (!block || !trimmed) return false;
      const existing = map.get(blockId);
      const key = `note:${chIdx}:${blockId}`;
      let ok = false;
      await withAnnotationLock(key, async () => {
        try {
          const annotation: Annotation = {
            id: existing?.id ?? newId(),
            bookId: bk.id,
            chapterIndex: chIdx,
            blockId,
            type: 'note',
            text: excerpt(block.text, 300),
            note: trimmed,
            createdAt: existing?.createdAt ?? Date.now(),
          };
          await addAnnotation(annotation);
          toastRef.current.success(existing ? '笔记已更新' : '笔记已保存');
          ok = true;
        } catch (err) {
          console.warn('[readest] 保存笔记失败', err);
          toastRef.current.error('保存笔记失败，请重试');
          ok = false;
        }
      });
      return ok;
    },
    [addAnnotation, withAnnotationLock],
  );

  const handleDeleteAnnotation = useCallback(
    (annotation: Annotation) => {
      const key = `ann:${annotation.id}`;
      const label = annotation.type === 'note' ? '笔记' : annotation.type === 'highlight' ? '划线' : '书签';
      void withAnnotationLock(key, async () => {
        try {
          await removeAnnotation(annotation.id);
          toastRef.current.info(`已删除${label}`);
        } catch (err) {
          console.warn('[readest] 删除标注失败', err);
          toastRef.current.error(`删除${label}失败，请重试`);
        }
      });
    },
    [removeAnnotation, withAnnotationLock],
  );

  const handleJumpAnnotation = useCallback(
    (annotation: Annotation) => {
      setDrawer(null);
      const target = annotation.chapterIndex;
      if (!Number.isInteger(target) || target < 0 || target >= chapterCount) return;
      const jumped = jumpToBlock(annotation.blockId, target);
      if (!jumped) setChapterIndex(target);
    },
    [chapterCount, jumpToBlock],
  );

  // -------------------------------------------------------------------------
  // AI 翻译操作
  // -------------------------------------------------------------------------
  const openAiSetup = useCallback((intent: PendingIntent | null) => {
    pendingIntentRef.current = intent;
    setAiPanelOpen(false);
    setSearchOpen(false);
    setAiModalOpen(true);
  }, []);

  const handleTranslateBlock = useCallback(
    (blockId: number) => {
      const {
        chapter: ch,
        loading: loadingMap,
        translations: tMap,
        errors: eMap,
      } = latestRef.current;
      const block = ch?.blocks.find((b) => b.id === blockId);
      if (!block) return;
      if (!isTranslatableBlock(block)) {
        toastRef.current.info('这一段没有可翻译的文本');
        return;
      }
      if (!isAIConfigured(settingsRef.current.ai)) {
        openAiSetup({ kind: 'block', blockId });
        return;
      }
      if (loadingMap[blockId]) return;
      if (tMap[blockId] && !eMap[blockId]) {
        if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
        toastRef.current.info('本段已有译文，可在译文卡片上重新翻译');
        return;
      }
      if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
      void translateBlock(blockId, { force: !!eMap[blockId] });
    },
    [openAiSetup, translateBlock, updatePrefs],
  );

  const handleRetranslateBlock = useCallback(
    (blockId: number) => {
      const { loading: loadingMap } = latestRef.current;
      if (loadingMap[blockId]) return;
      if (!isAIConfigured(settingsRef.current.ai)) {
        openAiSetup({ kind: 'block', blockId, force: true });
        return;
      }
      if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
      void translateBlock(blockId, { force: true });
    },
    [openAiSetup, translateBlock, updatePrefs],
  );

  const handleTranslateChapter = useCallback(() => {
    if (!isAIConfigured(settingsRef.current.ai)) {
      openAiSetup({ kind: 'chapter' });
      return;
    }
    if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
    void startChapterJob();
  }, [openAiSetup, startChapterJob, updatePrefs]);

  const handleTranslateVisible = useCallback(() => {
    if (!isAIConfigured(settingsRef.current.ai)) {
      openAiSetup({ kind: 'visible' });
      return;
    }
    if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
    const ids = collectVisibleSourceBlockIds(scrollRef.current);
    void startBlocksJob(ids, 'visible');
  }, [openAiSetup, startBlocksJob, updatePrefs]);

  const handleStopTranslations = useCallback(() => {
    stopAllTranslations();
  }, [stopAllTranslations]);

  const handleClearChapter = useCallback(() => {
    void clearChapter();
  }, [clearChapter]);

  const handleToggleShowTranslations = useCallback(() => {
    updatePrefs({ showTranslations: !prefsRef.current.showTranslations });
  }, [updatePrefs]);

  const handleOpenAiSettings = useCallback(() => {
    openAiSetup(null);
  }, [openAiSetup]);

  const handleAiButtonClick = useCallback(() => {
    setSearchOpen(false);
    if (!isAIConfigured(settingsRef.current.ai)) {
      setDrawer(null);
      openAiSetup(null);
      return;
    }
    setDrawer(null);
    setAiPanelOpen((prev) => !prev);
  }, [openAiSetup]);

  const handleTtsButtonClick = useCallback(() => {
    setDrawer(null);
    setAiPanelOpen(false);
    setSearchOpen(false);
    setWordLens(null);
    if (!ttsPanelOpenRef.current) {
      const current = ttsHandleRef.current;
      if (current.status === 'idle' || current.status === 'error') void current.start();
      setTtsPanelOpen(true);
    } else {
      setTtsPanelOpen(false);
    }
  }, []);

  const closeTtsPanel = useCallback(() => setTtsPanelOpen(false), []);

  const handleAiModalClose = useCallback(() => {
    pendingIntentRef.current = null;
    setAiModalOpen(false);
  }, []);

  const handleAiSaved = useCallback(
    (savedAi: AIConfig) => {
      setAiModalOpen(false);
      const intent = pendingIntentRef.current;
      pendingIntentRef.current = null;
      if (!intent) return;
      if (!isAIConfigured(savedAi)) {
        toastRef.current.info('已保存设置；启用 AI 翻译后即可开始翻译');
        return;
      }
      if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
      setPendingIntent({ ...intent, aiSnapshot: savedAi, nonce: Date.now() });
    },
    [updatePrefs],
  );

  const handleCopyTranslation = useCallback(async (text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) toastRef.current.success('已复制译文');
    else toastRef.current.error('复制失败，请手动选择文本复制');
  }, []);

  // 配置保存后继续最初的翻译意图（等重渲染与缓存加载 effect 之后执行）
  useEffect(() => {
    if (!pendingIntent) return;
    const intent = pendingIntent;
    setPendingIntent(null);
    if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
    toastRef.current.info('AI 已连接，正在继续翻译…');
    if (intent.kind === 'block') {
      void translateBlock(intent.blockId, { force: !!intent.force, aiOverride: intent.aiSnapshot });
    } else if (intent.kind === 'chapter') {
      void startChapterJob({ aiOverride: intent.aiSnapshot });
    } else {
      const ids = collectVisibleSourceBlockIds(scrollRef.current);
      if (ids.length === 0) {
        toastRef.current.info('当前可见区域没有可翻译的段落');
        return;
      }
      void startBlocksJob(ids, 'visible', { aiOverride: intent.aiSnapshot });
    }
  }, [pendingIntent, startBlocksJob, startChapterJob, translateBlock, updatePrefs]);

  // -------------------------------------------------------------------------
  // 键盘快捷键
  // -------------------------------------------------------------------------
  const shortcutsRef = useRef({
    overlayOpen,
    goPrev: goPrevChapter,
    goNext: goNextChapter,
    toggleBookmark: handleToggleBookmark,
    toggleAi: handleAiButtonClick,
  });
  shortcutsRef.current = {
    overlayOpen,
    goPrev: goPrevChapter,
    goNext: goNextChapter,
    toggleBookmark: handleToggleBookmark,
    toggleAi: handleAiButtonClick,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (isEditableTarget(target)) return;
      const s = shortcutsRef.current;
      if (s.overlayOpen) return;
      const key = event.key;

      if (key === ' ' || key === 'Spacebar') {
        // 焦点在按钮 / 链接 / 选项卡上时保留其原生激活行为
        if (
          target &&
          typeof target.closest === 'function' &&
          target.closest('button, a, [role="button"], [role="switch"], [role="tab"], [role="radio"]')
        ) {
          return;
        }
        event.preventDefault();
        scrollByFraction(event.shiftKey ? -0.85 : 0.85);
        return;
      }

      switch (key) {
        case 'j':
        case 'J':
          event.preventDefault();
          scrollByFraction(0.42);
          break;
        case 'k':
        case 'K':
          event.preventDefault();
          scrollByFraction(-0.42);
          break;
        case 'ArrowLeft':
        case '[':
          event.preventDefault();
          if (!event.repeat) s.goPrev();
          break;
        case 'ArrowRight':
        case ']':
          event.preventDefault();
          if (!event.repeat) s.goNext();
          break;
        case 'b':
        case 'B':
          if (!event.repeat) {
            event.preventDefault();
            s.toggleBookmark();
          }
          break;
        case 't':
        case 'T':
          if (!event.repeat) {
            event.preventDefault();
            s.toggleAi();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scrollByFraction]);

  // -------------------------------------------------------------------------
  // Android 音量键翻页
  // 原生侧在阅读器路由下把音量键转为 window 事件：
  //   window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' | 'prev' } }))
  // 仅在书籍已加载、没有弹层 / 抽屉 / AI 面板且焦点不在可编辑控件时响应。
  // -------------------------------------------------------------------------
  const volumeRef = useRef({
    overlayOpen,
    chapterIndex,
    chapterCount,
    scrollByFraction,
    registerInteraction,
    prepareChapterEntry,
    setChapterIndex,
  });
  volumeRef.current = {
    overlayOpen,
    chapterIndex,
    chapterCount,
    scrollByFraction,
    registerInteraction,
    prepareChapterEntry,
    setChapterIndex,
  };

  useEffect(() => {
    const onVolumeKey = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const direction = parseVolumeKeyDirection(detail);
      if (!direction) return;
      const v = volumeRef.current;
      // 弹层 / 抽屉 / AI 面板 / AI 配置弹层打开时忽略（不翻页，也不恢复计时）
      if (v.overlayOpen) return;
      // 输入框 / 文本域 / 下拉 / contenteditable / ARIA 文本控件聚焦时忽略
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (isEditableTarget(active)) return;
      if (
        active &&
        typeof (active as HTMLElement).closest === 'function' &&
        (active as HTMLElement).closest(
          '[role="textbox"], [role="combobox"], [role="searchbox"], [aria-multiline="true"]',
        )
      ) {
        return;
      }
      const el = scrollRef.current;
      if (!el) return;

      // 音量键事件视为真实用户交互：恢复自动暂停计时，后续滚动按正常口径累计字数与速度
      v.registerInteraction();

      const plan = planPageTurn({
        direction,
        scrollTop: el.scrollTop,
        maxScroll: el.scrollHeight - el.clientHeight,
        chapterIndex: v.chapterIndex,
        chapterCount: v.chapterCount,
      });
      if (plan.action === 'scroll') {
        // 与键盘 Space / Shift+Space 相同的整屏步长（0.85 视口高）
        v.scrollByFraction(plan.fraction);
      } else if (plan.action === 'chapter') {
        // 章末下一页 → 下一章顶部；章顶上一页 → 上一章底部（定位不产生字数增量）
        v.prepareChapterEntry(plan.targetChapter, plan.edge);
        v.setChapterIndex(plan.targetChapter);
      }
      // plan.action === 'none'：第一章上一页 / 最后一章下一页等边界，安全无操作
    };
    window.addEventListener('readest:volume-key', onVolumeKey as EventListener);
    return () => window.removeEventListener('readest:volume-key', onVolumeKey as EventListener);
  }, []);

  // -------------------------------------------------------------------------
  // 渲染
  // -------------------------------------------------------------------------
  const percent = displayPercent(tracker.percent);
  const trackerProgress = getTrackerProgress();
  const chapterWordsMap: Record<number, number> = {
    ...(progress[book.id]?.chapterWords ?? {}),
    ...(trackerProgress?.chapterWords ?? {}),
  };
  const translationCount = Object.keys(translations).length;
  const hasErrors = Object.keys(errors).length > 0;
  const hasNextChapter = chapterIndex < chapterCount - 1;
  const nextChapterTitle = hasNextChapter ? book.chapters[chapterIndex + 1]?.title : undefined;

  const rootStyle = {
    '--reader-font-size': `${prefs.fontSize}px`,
    '--reader-line-height': String(prefs.lineHeight),
    '--reader-content-width': `${prefs.contentWidth}px`,
    '--reader-font': READER_FONT_STACKS[prefs.fontFamily] ?? READER_FONT_STACKS.serif,
    '--reader-font-weight': String(prefs.fontWeight),
    '--reader-heading-weight': String(Math.min(700, prefs.fontWeight + 100)),
    '--reader-title-weight': String(Math.min(700, prefs.fontWeight + 300)),
    '--reader-letter-spacing': `${prefs.letterSpacing}em`,
    '--reader-paragraph-spacing': String(prefs.paragraphSpacing),
    '--reader-text-align': prefs.textAlign,
    '--reader-first-line-indent': prefs.firstLineIndent ? '2em' : '0em',
  } as CSSProperties;

  return (
    <div
      className="reader-root"
      data-reader-theme={prefs.theme}
      data-reader-lang={book.language}
      data-reader-font={prefs.fontFamily}
      data-reader-align={prefs.textAlign}
      data-reader-indent={prefs.firstLineIndent ? 'on' : 'off'}
      data-reader-root
      style={rootStyle}
    >
      <div className="reader-backdrop" aria-hidden="true" />

      <ReaderToolbar
        bookTitle={book.title}
        chapterTitle={chapter.title}
        percent={percent}
        bookmarkActive={bookmarkActive}
        aiConfigured={aiConfigured}
        aiVisible={prefs.showTranslations}
        aiBusy={chapterJob.active || loadingCount > 0}
        aiBadgeCount={translationCount}
        aiPanelOpen={aiPanelOpen}
        tocOpen={drawer?.type === 'toc' && drawer.tab === 'toc'}
        annotationsOpen={drawer?.type === 'toc' && drawer.tab === 'annotations'}
        appearanceOpen={drawer?.type === 'appearance'}
        searchOpen={searchOpen}
        ttsOpen={ttsPanelOpen}
        ttsStatus={tts.status}
        onBack={goBack}
        onToggleBookmark={handleToggleBookmark}
        onOpenSearch={openSearchPanel}
        onOpenToc={() => openTocDrawer('toc')}
        onOpenAnnotations={() => openTocDrawer('annotations')}
        onAiClick={handleAiButtonClick}
        onTtsClick={handleTtsButtonClick}
        onOpenAppearance={openAppearanceDrawer}
      />

      <main
        ref={scrollRef}
        className="reader-scroll"
        id="reader-main"
        tabIndex={-1}
        aria-label={`${book.title} 正文`}
        data-reader-scroll
      >
        <div className="reader-column">
          <ChapterView
            book={book}
            chapter={chapter}
            chapterIndex={chapterIndex}
            showTranslations={prefs.showTranslations}
            disableDropCap={prefs.firstLineIndent || isComicBook}
            isComic={isComicBook}
            targetLanguage={settings.ai.targetLanguage}
            modelName={settings.ai.model}
            translations={translations}
            streaming={streaming}
            loading={loading}
            errors={errors}
            highlights={highlights}
            notes={notes}
            wordLensEnabled={wordLensActive}
            wordLensLevel={settings.englishLevel}
            ttsBlockId={tts.activeBlockId}
            onWordLensToggle={handleWordLensToggle}
            hasNextChapter={hasNextChapter}
            nextChapterTitle={nextChapterTitle}
            onNextChapter={goNextChapter}
            onTranslate={handleTranslateBlock}
            onToggleHighlight={handleToggleHighlight}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteAnnotation}
            onRetranslate={handleRetranslateBlock}
            onCopyTranslation={handleCopyTranslation}
          />
        </div>
      </main>

      {wordLens && wordLensActive ? (
        <WordLensPopover
          key={wordLens.word}
          word={wordLens.word}
          anchor={wordLens.anchor}
          onClose={closeWordLens}
        />
      ) : null}

      <BookSearchPanel
        open={searchOpen}
        book={book}
        onClose={closeSearchPanel}
        onSelect={handleSelectSearchResult}
      />

      <TocDrawer
        open={drawer?.type === 'toc'}
        initialTab={drawer?.type === 'toc' ? drawer.tab : 'toc'}
        book={book}
        chapterIndex={chapterIndex}
        chapterWords={chapterWordsMap}
        annotations={bookAnnotations}
        currentBookmarkActive={bookmarkActive}
        onClose={closeDrawer}
        onSelectChapter={selectChapter}
        onJumpAnnotation={handleJumpAnnotation}
        onDeleteAnnotation={handleDeleteAnnotation}
        onToggleCurrentBookmark={handleToggleBookmark}
      />

      <AppearanceDrawer
        open={drawer?.type === 'appearance'}
        prefs={prefs}
        onClose={closeDrawer}
        onChange={updatePrefs}
        onCommit={commitPrefs}
      />

      <AiPopover
        open={aiPanelOpen}
        ai={settings.ai}
        configured={aiConfigured}
        showTranslations={prefs.showTranslations}
        translationCount={translationCount}
        hasErrors={hasErrors}
        loadingCount={loadingCount}
        cacheLoading={cacheLoading}
        chapterJob={chapterJob}
        onClose={() => setAiPanelOpen(false)}
        onToggleShowTranslations={handleToggleShowTranslations}
        onTranslateChapter={handleTranslateChapter}
        onTranslateVisible={handleTranslateVisible}
        onStop={handleStopTranslations}
        onClearChapter={handleClearChapter}
        onOpenSettings={handleOpenAiSettings}
        onConnectAI={() => openAiSetup(null)}
      />

      <TtsPanel
        open={ttsPanelOpen}
        onClose={closeTtsPanel}
        status={tts.status}
        error={tts.error}
        notice={tts.notice}
        rate={tts.rate}
        engineKind={tts.engineKind}
        chunkIndex={tts.chunkIndex}
        chunkTotal={tts.chunkTotal}
        activeBlockId={tts.activeBlockId}
        bookLanguage={book.language}
        onToggle={tts.toggle}
        onStop={tts.stop}
        onRateChange={tts.setRate}
      />

      <AiSetupModal open={aiModalOpen} onClose={handleAiModalClose} onSaved={handleAiSaved} />
    </div>
  );
}
