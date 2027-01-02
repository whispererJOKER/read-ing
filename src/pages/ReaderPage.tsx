import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { BookX, ChevronLeft, ChevronRight, Feather, Library } from 'lucide-react';
import clsx from 'clsx';
import type {
  AIConfig,
  Annotation,
  Book,
  ReaderPreferences,
  ReadingProgress,
  SelectionAnnotation,
  SelectionHighlightColor,
  VocabularyEntry,
} from '../types';
import { useApp } from '../store/AppContext';
import { useToast } from '../components/ToastProvider';
import { isAIConfigured } from '../lib/ai';
import { useReadingTracker } from '../hooks/useReadingTracker';
import { usePagedReader } from '../hooks/usePagedReader';
import { clampNumber, displayPercent } from '../hooks/trackerHelpers';
import { parseVolumeKeyDirection, planPageTurn } from '../hooks/pagingHelpers';
import { resolvePageTurn } from '../lib/paged';
import { chooseSelectionPrimary, patchSelectionAnnotation, selectionFieldKey, type SelectionDraft } from '../lib/selection';
import { definitionFromCandidates, detectWordLanguage, lookupLexiconCandidatesAsync } from '../lib/lexicon';
import { isDuplicateVocabulary, normalizeVocabularyWord } from '../lib/vocabulary';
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
import SelectionPopover from '../components/reader/SelectionPopover';
import { useReaderSelection, type SelectionAnchorRect } from '../components/reader/useReaderSelection';
import type { BookSearchResult } from '../lib/search';
import { IDLE_CHAPTER_JOB, useTranslationEngine } from '../components/reader/useTranslationEngine';
import { useForwardTranslation } from '../hooks/useForwardTranslation';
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

interface ReaderExternalTarget {
  chapterIndex: number;
  blockId: number;
  annotationId?: string;
}

function parseReaderTarget(search: string, chapterCount: number): ReaderExternalTarget | null {
  if (!search || chapterCount <= 0) return null;
  const params = new URLSearchParams(search);
  const chapterRaw = params.get('chapter');
  const blockRaw = params.get('block');
  if (chapterRaw === null || blockRaw === null) return null;
  const chapterIndex = Number(chapterRaw);
  const blockId = Number(blockRaw);
  if (!Number.isInteger(chapterIndex) || chapterIndex < 0 || chapterIndex >= chapterCount) return null;
  if (!Number.isInteger(blockId) || blockId < 0) return null;
  const annotationId = params.get('ann') || undefined;
  return { chapterIndex, blockId, annotationId };
}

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
    selectionAnnotations,
    saveSelectionAnnotation,
    toggleSelectionAnnotation,
    removeSelectionAnnotation,
    vocabulary,
    saveVocabulary,
  } = useApp();

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const vocabularyRef = useRef(vocabulary);
  vocabularyRef.current = vocabulary;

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
  const externalTarget = useMemo(
    () => parseReaderTarget(location.search, book.chapters.length),
    [location.search, book.chapters.length],
  );
  const initialChapter = useMemo(() => {
    const maxIdx = Math.max(0, book.chapters.length - 1);
    const raw = externalTarget ? externalTarget.chapterIndex : initialProgressRef.current?.chapterIndex ?? 0;
    return clampNumber(Math.floor(Number.isFinite(raw) ? raw : 0), 0, maxIdx);
  }, [book.chapters.length, externalTarget]);
  const [chapterIndex, setChapterIndex] = useState(initialChapter);
  const chapter = book.chapters[chapterIndex] ?? book.chapters[0];
  const scrollRef = useRef<HTMLElement | null>(null);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const isComicBook = book.format === 'cbz';
  const paged = prefs.layout === 'page' && !isComicBook;

  // 文本分页引擎（page 布局）：须在阅读追踪器之前调用，使追踪器的恢复流程可通过桥读取当前页
  const pager = usePagedReader({
    enabled: paged,
    chapterKey: `${book.id}:${chapterIndex}`,
    chapter,
    prefs,
    scrollRef,
    flowRef,
  });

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
    pagedBridge: pager.bridgeRef,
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
    sync: syncTracker,
    restoreFromProgress,
  } = tracker;

  // 任意文本选区 → 浮层（新建/编辑）；与翻页/弹层冲突由下方点击与手势守卫处理
  const selection = useReaderSelection({
    containerRef: scrollRef,
    blocks: chapter.blocks,
    enabled: true,
  });
  const selectionUiOpen = selection.state !== null;
  const selectionOpenEdit = selection.openEdit;
  const externalTargetKeyRef = useRef<string>('');
  useEffect(() => {
    if (!externalTarget) return;
    const key = `${externalTarget.chapterIndex}:${externalTarget.blockId}:${externalTarget.annotationId ?? ''}`;
    if (externalTargetKeyRef.current === key) return;
    externalTargetKeyRef.current = key;
    const target = externalTarget;
    let popoverTimer: number | null = null;
    const openTimer = window.setTimeout(() => {
      const jumped = jumpToBlock(target.blockId, target.chapterIndex);
      if (!jumped) {
        setChapterIndex(target.chapterIndex);
      }
      if (target.annotationId) {
        popoverTimer = window.setTimeout(() => {
          const root = scrollRef.current;
          if (!root) return;
          const marks = Array.from(root.querySelectorAll<HTMLElement>('mark.selection-mark'));
          const mark = marks.find((el) =>
            (el.getAttribute('data-selection-ids') || '').split(/\s+/).includes(target.annotationId as string),
          );
          if (!mark) return;
          const rect = mark.getBoundingClientRect();
          selectionOpenEdit(target.annotationId as string, {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          });
        }, 260);
      }
    }, 180);
    return () => {
      window.clearTimeout(openTimer);
      if (popoverTimer !== null) window.clearTimeout(popoverTimer);
    };
  }, [externalTarget, jumpToBlock, selectionOpenEdit, scrollRef]);
  const activePopoverAnnotation =
    selection.state?.mode === 'edit'
      ? selectionAnnotations.find((a) => a.id === selection.state?.annotationId) ?? null
      : null;
  const selectionBlockId =
    selection.state?.mode === 'new'
      ? selection.state.draft?.ranges[0]?.blockId ?? null
      : activePopoverAnnotation?.ranges[0]?.blockId ?? null;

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
    injectTranslations,
  } = engine;

  const forward = useForwardTranslation({
    book,
    ai: settings.ai,
    targetLanguage: settings.ai.targetLanguage,
    currentChapterIndex: chapterIndex,
    getStartBlockId: () => {
      const ids = paged ? pager.visibleBlockIds() : collectVisibleSourceBlockIds(scrollRef.current);
      return ids[0] ?? frontierBlockId;
    },
    loadChapterTranslations,
    saveChapterTranslation,
    injectTranslations,
    toast,
  });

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

  const bookSelections = useMemo(
    () => selectionAnnotations.filter((a) => a.bookId === book.id),
    [selectionAnnotations, book.id],
  );
  const chapterSelections = useMemo(
    () => bookSelections.filter((a) => a.chapterIndex === chapterIndex),
    [bookSelections, chapterIndex],
  );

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
  const overlayOpen = drawer !== null || aiPanelOpen || aiModalOpen || searchOpen || selectionUiOpen;

  // 最新数据镜像：让事件回调保持稳定（利于 BlockView 的 React.memo）
  const latestRef = useRef({
    book,
    chapter,
    chapterIndex,
    bookAnnotations,
    chapterAnnotations,
    highlights,
    notes,
    chapterSelections,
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
    chapterSelections,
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

  // 左右翻页（键盘 / 音量键 / 翻页栏 / 点击翻页区 / 触屏轻扫）：页内优先，边界切章
  const turnPage = useCallback(
    (direction: 'next' | 'prev') => {
      const plan = resolvePageTurn({
        direction,
        pageIndex: pager.pageIndexRef.current,
        pageCount: pager.pageCountRef.current,
        chapterIndex: latestRef.current.chapterIndex,
        chapterCount,
      });
      if (plan.action === 'page') {
        const changed = pager.goToPage(plan.targetPage);
        if (changed) {
          registerInteraction();
          syncTracker();
        }
      } else if (plan.action === 'chapter') {
        prepareChapterEntry(plan.targetChapter, plan.edge);
        setChapterIndex(plan.targetChapter);
      }
    },
    [chapterCount, pager, prepareChapterEntry, registerInteraction, syncTracker],
  );

  // 切换 scroll / page 布局后按当前进度锚点重新定位；分页翻页/重排后同步阅读追踪器
  const previousLayoutRef = useRef(prefs.layout);
  useLayoutEffect(() => {
    if (previousLayoutRef.current === prefs.layout) return;
    previousLayoutRef.current = prefs.layout;
    selection.close();
    restoreFromProgress();
  }, [prefs.layout, restoreFromProgress, selection.close]);

  useEffect(() => {
    if (!paged) return;
    syncTracker();
  }, [paged, pager.pageIndex, pager.pageCount, pager.revision, syncTracker]);

  // 朗读进行中翻到当前朗读块所在页（ChapterView 在 page 布局下不再 scrollIntoView）
  const pagerGoToBlock = pager.goToBlock;
  useEffect(() => {
    if (!paged) return;
    if (tts.activeBlockId === null || tts.activeBlockId === undefined) return;
    if (pagerGoToBlock(tts.activeBlockId)) syncTracker();
  }, [paged, tts.activeBlockId, pagerGoToBlock, syncTracker]);

  // 翻页区点击与触屏轻扫：非折叠选区、已打开的选区浮层、可交互元素、标记、ruby 上不触发翻页
  const readerPointerRef = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
  } | null>(null);
  const justSwipedRef = useRef(false);
  const selectionUiRef = useRef(selectionUiOpen);
  selectionUiRef.current = selectionUiOpen;

  const handleReaderPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!paged) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      readerPointerRef.current = null;
      const live = window.getSelection();
      if (live && !live.isCollapsed) return;
      if (selectionUiRef.current) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        typeof target.closest === 'function' &&
        target.closest(
          'button, a, input, textarea, select, label, [role="button"], mark.selection-mark, ruby.word-lens, [data-page-pager], [data-selection-popover]',
        )
      ) {
        return;
      }
      readerPointerRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, t: Date.now() };
    },
    [paged],
  );

  const handleReaderPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!paged) return;
      const track = readerPointerRef.current;
      if (!track || track.id !== event.pointerId) return;
      readerPointerRef.current = null;
      const live = window.getSelection();
      if (live && !live.isCollapsed) return;
      if (selectionUiRef.current) return;
      const dx = event.clientX - track.x;
      const dy = event.clientY - track.y;
      const dt = Date.now() - track.t;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25 && dt < 900) {
        justSwipedRef.current = true;
        turnPage(dx < 0 ? 'next' : 'prev');
        window.setTimeout(() => {
          justSwipedRef.current = false;
        }, 350);
      }
    },
    [paged, turnPage],
  );

  const handleReaderPointerCancel = useCallback(() => {
    readerPointerRef.current = null;
  }, []);

  const handleReaderClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (!paged) return;
      if (selection.consumeSuppressedClick()) return;
      if (justSwipedRef.current) {
        justSwipedRef.current = false;
        return;
      }
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        typeof target.closest === 'function' &&
        target.closest(
          'button, a, input, textarea, select, label, [role="button"], mark.selection-mark, ruby.word-lens, [data-word-lens-popover], [data-selection-popover], [data-page-pager], .reader-actions, .reader-note-card, .reader-note-editor, .reader-next-chapter',
        )
      ) {
        return;
      }
      const live = window.getSelection();
      if (live && !live.isCollapsed) return;
      if (selectionUiRef.current) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const zone = Math.min(160, rect.width * 0.24);
      if (event.clientX <= rect.left + zone) turnPage('prev');
      else if (event.clientX >= rect.right - zone) turnPage('next');
    },
    [paged, selection.consumeSuppressedClick, turnPage],
  );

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

  const handleJumpCitation = useCallback(
    (targetChapter: number, blockId: number) => {
      setAiPanelOpen(false);
      if (!Number.isInteger(targetChapter) || targetChapter < 0 || targetChapter >= chapterCount) return;
      if (!Number.isInteger(blockId) || blockId < 0) return;
      const jumped = jumpToBlock(blockId, targetChapter);
      if (!jumped) setChapterIndex(targetChapter);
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
  // 选区标注（任意文本选区高亮 / 笔记，与旧版整段标注分开存储）
  // -------------------------------------------------------------------------
  const closeSelectionPopover = selection.close;
  const openSelectionEdit = selection.openEdit;

  const handleSaveNewSelection = useCallback(
    async (draft: SelectionDraft, color: SelectionHighlightColor, note: string): Promise<void> => {
      const { book: bk, chapterIndex: chIdx } = latestRef.current;
      const now = Date.now();
      const trimmed = note.trim();
      const annotation: SelectionAnnotation = {
        id: newId(),
        bookId: bk.id,
        chapterIndex: chIdx,
        ranges: draft.ranges.map((range) => ({ ...range })),
        quote: draft.quote,
        contextBefore: draft.contextBefore,
        contextAfter: draft.contextAfter,
        color,
        createdAt: now,
        updatedAt: now,
      };
      if (trimmed) annotation.note = trimmed;
      try {
        const result = await toggleSelectionAnnotation(annotation);
        toastRef.current.info(result ? (trimmed ? '笔记已保存' : '已添加高亮') : '已删除已有高亮');
      } catch (err) {
        console.warn('[readest] 保存选区标注失败', err);
        toastRef.current.error(trimmed ? '保存笔记失败，请重试' : '添加高亮失败，请重试');
        throw err;
      }
    },
    [toggleSelectionAnnotation],
  );

  const handleUpdateSelection = useCallback(
    async (id: string, patch: { color?: SelectionHighlightColor; note?: string | null }): Promise<void> => {
      const existing = latestRef.current.chapterSelections.find((a) => a.id === id);
      if (!existing) return;
      const next = patchSelectionAnnotation(existing, patch, Date.now());
      try {
        await saveSelectionAnnotation(next);
        if (patch.color) toastRef.current.info('已更新高亮颜色');
        else toastRef.current.success(next.note ? '笔记已更新' : '笔记已移除');
      } catch (err) {
        console.warn('[readest] 更新选区标注失败', err);
        toastRef.current.error('更新标注失败，请重试');
        throw err;
      }
    },
    [saveSelectionAnnotation],
  );

  const handleDeleteSelection = useCallback(
    async (id: string): Promise<void> => {
      const existing = latestRef.current.chapterSelections.find((a) => a.id === id);
      if (!existing) return;
      const groupKey = selectionFieldKey(existing.bookId, existing.chapterIndex, existing.ranges, existing.quote);
      const groupHasNote = latestRef.current.chapterSelections.some(
        (item) => selectionFieldKey(item.bookId, item.chapterIndex, item.ranges, item.quote) === groupKey && item.note?.trim(),
      );
      if (groupHasNote && !window.confirm('此范围含有笔记，确认删除该范围的全部标注与笔记吗？')) return;
      try {
        await removeSelectionAnnotation(id);
        toastRef.current.info(existing.note ? '已删除笔记与高亮' : '已删除高亮');
      } catch (err) {
        console.warn('[readest] 删除选区标注失败', err);
        toastRef.current.error('删除标注失败，请重试');
        throw err;
      }
    },
    [removeSelectionAnnotation],
  );

  const handleSelectionMarkClick = useCallback(
    (annotationId: string, rect: SelectionAnchorRect) => {
      const existing = latestRef.current.chapterSelections.find((a) => a.id === annotationId);
      if (!existing) return;
      // 纯高光点击切换删除；带笔记的标注点击保留编辑入口。
      const key = selectionFieldKey(existing.bookId, existing.chapterIndex, existing.ranges, existing.quote);
      const primary = chooseSelectionPrimary(
        latestRef.current.chapterSelections.filter(
          (item) => selectionFieldKey(item.bookId, item.chapterIndex, item.ranges, item.quote) === key,
        ),
      );
      if (primary?.note?.trim()) openSelectionEdit(primary.id, rect);
      else void handleDeleteSelection(annotationId);
    },
    [handleDeleteSelection, openSelectionEdit],
  );

  const handleCopySelectionText = useCallback(async (text: string): Promise<boolean> => {
    const ok = await copyTextToClipboard(text);
    if (ok) toastRef.current.success('已复制选区文本');
    else toastRef.current.error('复制失败，请手动选择文本复制');
    return ok;
  }, []);

  const handleAddVocabularyFromSelection = useCallback(
    async (payload: {
      word: string;
      quote: string;
      contextBefore: string;
      contextAfter: string;
      blockId: number | null;
    }): Promise<void> => {
      const { book: bk, chapter: ch, chapterIndex: chIdx } = latestRef.current;
      const word = payload.word.replace(/\s+/g, ' ').trim();
      if (!word) return;
      const language = detectWordLanguage(word, bk.language);
      const duplicate = isDuplicateVocabulary(vocabularyRef.current, word, language);
      if (duplicate) {
        toastRef.current.info(`生词本已有「${duplicate.word}」（${duplicate.language}），未重复添加`);
        return;
      }
      const candidates = await lookupLexiconCandidatesAsync(word, {
        saved: vocabularyRef.current,
        fallbackLanguage: language,
      });
      const definition = definitionFromCandidates(candidates, language);
      const now = Date.now();
      const context = [payload.contextBefore, payload.quote, payload.contextAfter]
        .map((part) => part.trim())
        .filter(Boolean)
        .join(' … ')
        .slice(0, 2000);
      const entry: VocabularyEntry = {
        id: newId(),
        word: word.slice(0, 160),
        normalizedWord: normalizeVocabularyWord(word),
        language,
        source: 'selection',
        status: 'new',
        createdAt: now,
        updatedAt: now,
        bookId: bk.id,
        chapterIndex: chIdx,
        bookTitle: bk.title,
        chapterTitle: ch?.title ?? `第 ${chIdx + 1} 章`,
      };
      if (definition) entry.definition = definition;
      if (context) entry.context = context;
      if (payload.contextBefore.trim()) entry.contextBefore = payload.contextBefore.trim().slice(0, 300);
      if (payload.contextAfter.trim()) entry.contextAfter = payload.contextAfter.trim().slice(0, 300);
      if (payload.blockId !== null) entry.blockId = payload.blockId;
      try {
        await saveVocabulary(entry);
        toastRef.current.success(
          definition ? '已加入生词本（附离线释义，可在标注中心复习）' : '已加入生词本（暂无离线释义，可稍后编辑补充）',
        );
      } catch (err) {
        console.warn('[readest] 收藏生词失败', err);
        toastRef.current.error('收藏生词失败，请重试');
      }
    },
    [saveVocabulary],
  );

  // 切换章节 / 布局 / 打开其他弹层时收起选区浮层；编辑目标被删除时也收起
  useEffect(() => {
    closeSelectionPopover();
  }, [chapterIndex, prefs.layout, drawer, aiPanelOpen, aiModalOpen, searchOpen, ttsPanelOpen, closeSelectionPopover]);

  useEffect(() => {
    if (selection.state?.mode === 'edit' && !activePopoverAnnotation) closeSelectionPopover();
  }, [selection.state, activePopoverAnnotation, closeSelectionPopover]);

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
    const ids = paged ? pager.visibleBlockIds() : collectVisibleSourceBlockIds(scrollRef.current);
    void startBlocksJob(ids, 'visible');
  }, [openAiSetup, paged, pager.visibleBlockIds, startBlocksJob, updatePrefs]);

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
      const ids = paged ? pager.visibleBlockIds() : collectVisibleSourceBlockIds(scrollRef.current);
      if (ids.length === 0) {
        toastRef.current.info('当前可见区域没有可翻译的段落');
        return;
      }
      void startBlocksJob(ids, 'visible', { aiOverride: intent.aiSnapshot });
    }
  }, [pendingIntent, paged, pager.visibleBlockIds, startBlocksJob, startChapterJob, translateBlock, updatePrefs]);

  // -------------------------------------------------------------------------
  // 键盘快捷键
  // -------------------------------------------------------------------------
  const shortcutsRef = useRef({
    overlayOpen,
    paged,
    turnPage,
    goPrev: goPrevChapter,
    goNext: goNextChapter,
    toggleBookmark: handleToggleBookmark,
    toggleAi: handleAiButtonClick,
  });
  shortcutsRef.current = {
    overlayOpen,
    paged,
    turnPage,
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
        if (s.paged) {
          if (!event.repeat) s.turnPage(event.shiftKey ? 'prev' : 'next');
        } else {
          scrollByFraction(event.shiftKey ? -0.85 : 0.85);
        }
        return;
      }

      switch (key) {
        case 'j':
        case 'J':
          event.preventDefault();
          if (s.paged) {
            if (!event.repeat) s.turnPage('next');
          } else {
            scrollByFraction(0.42);
          }
          break;
        case 'k':
        case 'K':
          event.preventDefault();
          if (s.paged) {
            if (!event.repeat) s.turnPage('prev');
          } else {
            scrollByFraction(-0.42);
          }
          break;
        case 'ArrowLeft':
        case '[':
          event.preventDefault();
          if (!event.repeat) {
            if (s.paged) s.turnPage('prev');
            else s.goPrev();
          }
          break;
        case 'ArrowRight':
        case ']':
          event.preventDefault();
          if (!event.repeat) {
            if (s.paged) s.turnPage('next');
            else s.goNext();
          }
          break;
        case 'PageUp':
          if (!s.paged) break;
          event.preventDefault();
          if (!event.repeat) s.turnPage('prev');
          break;
        case 'PageDown':
          if (!s.paged) break;
          event.preventDefault();
          if (!event.repeat) s.turnPage('next');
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
    paged,
    turnPage,
    chapterIndex,
    chapterCount,
    scrollByFraction,
    registerInteraction,
    prepareChapterEntry,
    setChapterIndex,
  });
  volumeRef.current = {
    overlayOpen,
    paged,
    turnPage,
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
      // 音量键事件视为真实用户交互：恢复自动暂停计时，后续滚动按正常口径累计字数与速度
      v.registerInteraction();

      if (v.paged) {
        v.turnPage(direction);
        return;
      }

      const el = scrollRef.current;
      if (!el) return;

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

  const prevTurn = resolvePageTurn({
    direction: 'prev',
    pageIndex: pager.pageIndex,
    pageCount: pager.pageCount,
    chapterIndex,
    chapterCount,
  });
  const nextTurn = resolvePageTurn({
    direction: 'next',
    pageIndex: pager.pageIndex,
    pageCount: pager.pageCount,
    chapterIndex,
    chapterCount,
  });

  const chapterView = (
    <ChapterView
      book={book}
      chapter={chapter}
      chapterIndex={chapterIndex}
      showTranslations={prefs.showTranslations}
      disableDropCap={prefs.firstLineIndent || isComicBook}
      isComic={isComicBook}
      paged={paged}
      selectionAnnotations={chapterSelections}
      onSelectionMarkClick={handleSelectionMarkClick}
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
      onSaveNote={handleSaveNote}
      onDeleteNote={handleDeleteAnnotation}
      onRetranslate={handleRetranslateBlock}
      onCopyTranslation={handleCopyTranslation}
    />
  );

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
      data-reader-layout={paged ? 'page' : 'scroll'}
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
        className={clsx('reader-scroll', paged && 'reader-scroll--paged')}
        id="reader-main"
        tabIndex={-1}
        aria-label={`${book.title} 正文`}
        data-reader-scroll
        data-reader-layout={paged ? 'page' : 'scroll'}
        onClick={handleReaderClick}
        onContextMenu={(event) => {
          const target = event.target as HTMLElement | null;
          if (target && typeof target.closest === 'function' && target.closest('[data-selection-popover], textarea, input')) return;
          event.preventDefault();
        }}
        onPointerDown={handleReaderPointerDown}
        onPointerUp={handleReaderPointerUp}
        onPointerCancel={handleReaderPointerCancel}
      >
        {paged ? (
          <div
            className="reader-paged-viewport"
            ref={frameRef}
            data-page-frame
            style={
              {
                '--paged-top': `${pager.geometry.topPad}px`,
                '--paged-spread-w': `${pager.geometry.spreadWidth}px`,
                '--paged-page-h': `${pager.geometry.pageHeight}px`,
              } as CSSProperties
            }
          >
            <div
              className="reader-paged-track"
              data-page-track
              style={{ transform: `translate3d(${-pager.pageIndex * pager.geometry.stepX}px, 0, 0)` }}
            >
              <div
                ref={flowRef}
                className="reader-column reader-column--paged"
                data-page-flow
                style={{
                  width: `${pager.geometry.spreadWidth}px`,
                  height: `${pager.geometry.pageHeight}px`,
                  columnWidth: `${pager.geometry.columnWidth}px`,
                  columnGap: `${pager.geometry.gap}px`,
                }}
              >
                {chapterView}
              </div>
            </div>
          </div>
        ) : (
          <div className="reader-column">{chapterView}</div>
        )}
      </main>

      {paged ? (
        <div className="reader-pager" data-page-pager role="group" aria-label="翻页">
          <button
            type="button"
            className="reader-pager-btn"
            data-page-prev
            onClick={() => turnPage('prev')}
            disabled={prevTurn.action === 'none'}
            aria-label="上一页"
            title="上一页（← / PageUp / 音量上键）"
          >
            <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
          </button>
          <span
            className="reader-pager-indicator"
            data-page-indicator
            data-page-index={pager.pageIndex + 1}
            data-page-count={pager.pageCount}
            aria-live="polite"
          >
            第 {pager.pageIndex + 1} / {pager.pageCount} 页
          </span>
          <button
            type="button"
            className="reader-pager-btn"
            data-page-next
            onClick={() => turnPage('next')}
            disabled={nextTurn.action === 'none'}
            aria-label="下一页"
            title="下一页（→ / PageDown / 音量下键）"
          >
            <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {selection.state ? (
        <SelectionPopover
          key={selection.state.seq}
          state={selection.state}
          annotation={activePopoverAnnotation}
          onSaveNew={handleSaveNewSelection}
          onUpdate={handleUpdateSelection}
          onDelete={handleDeleteSelection}
          onClose={closeSelectionPopover}
          onCopyText={handleCopySelectionText}
          onAddVocabulary={handleAddVocabularyFromSelection}
          legacyTarget={
            selectionBlockId !== null
              ? {
                  blockId: selectionBlockId,
                  highlighted: highlights.has(selectionBlockId),
                  note: notes.get(selectionBlockId)?.note,
                }
              : null
          }
          onToggleLegacyHighlight={handleToggleHighlight}
          onSaveLegacyNote={async (blockId, noteText) => {
            await handleSaveNote(blockId, noteText);
          }}
          onTranslateLegacyBlock={handleTranslateBlock}
          ai={settings.ai}
          bookTitle={book.title}
          chapterTitle={chapter.title}
          onOpenAiSettings={handleOpenAiSettings}
        />
      ) : null}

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
        book={book}
        chapterIndex={chapterIndex}
        onJumpToCitation={handleJumpCitation}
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
        forwardJob={forward.job}
        onForwardStart={(chars) => {
          if (!prefsRef.current.showTranslations) updatePrefs({ showTranslations: true });
          void forward.start(chars);
        }}
        onForwardPause={forward.pause}
        onForwardResume={forward.resume}
        onForwardCancel={forward.cancel}
        onForwardRetry={() => void forward.retryFailed()}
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
