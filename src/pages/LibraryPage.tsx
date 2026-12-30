import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import {
  ArrowRight,
  ArrowUpRight,
  BookCheck,
  BookOpen,
  ChevronDown,
  ClipboardPaste,
  Clock3,
  Flame,
  Gauge,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  TextSearch,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { Book, ReadingProgress } from '../types';
import { computeStats } from '../lib/stats';
import { formatCompactNumber, formatDuration } from '../lib/words';
import BookCard from '../components/BookCard';
import BookCover from '../components/BookCover';
import ConfirmDialog from '../components/ConfirmDialog';
import LibrarySearchPanel from '../components/LibrarySearchPanel';
import PasteTextModal from '../components/PasteTextModal';
import DurationText from '../components/DurationText';
import EmptyState from '../components/EmptyState';
import { useToast } from '../components/ToastProvider';
import {
  clamp,
  displayPercent,
  errorMessage,
  formatChineseDate,
  greetingForHour,
} from '../components/ui-utils';

type FilterKey = 'all' | 'reading' | 'unread' | 'done';
type SortKey = 'recent' | 'added' | 'title';
type Category = 'reading' | 'unread' | 'done';
type SearchMode = 'book' | 'full';

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'reading', label: '在读' },
  { key: 'unread', label: '未读' },
  { key: 'done', label: '已读完' },
];

const FILTER_EMPTY: Record<FilterKey, { title: string; description: string }> = {
  all: { title: '没有找到书', description: '换个筛选条件或搜索词试试。' },
  reading: { title: '还没有在读的书', description: '从书架挑一本开始读，或者切换筛选看看其他书。' },
  unread: { title: '没有未读的书', description: '书架上的每一本都已经开始读了，挑一本继续吧。' },
  done: { title: '还没有读完的书', description: '读完一本书后，它会出现在这里，成为你的第一枚勋章。' },
};

function categoryOf(progress?: ReadingProgress): Category {
  if (!progress) return 'unread';
  if (progress.finishedAt || progress.percent >= 99.5) return 'done';
  if (progress.percent > 0) return 'reading';
  return 'unread';
}

function sortBooks(list: Book[], sort: SortKey): Book[] {
  const arr = list.slice();
  if (sort === 'added') {
    arr.sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title, 'zh-CN'));
  } else if (sort === 'title') {
    arr.sort(
      (a, b) =>
        a.title.localeCompare(b.title, 'zh-CN', { numeric: true, sensitivity: 'base' }) ||
        (a.author || '').localeCompare(b.author || '', 'zh-CN'),
    );
  } else {
    arr.sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt);
  }
  return arr;
}

function queryTokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesTokens(book: Book, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = `${book.title} ${book.author || ''} ${book.description || ''}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** 空书架插画：三本立着的书、星芒与加号徽标（内联 SVG，无外链） */
function EmptyShelfIllustration() {
  return (
    <svg className="empty-illo" viewBox="0 0 272 184" fill="none" aria-hidden="true" focusable="false">
      <circle cx="136" cy="92" r="78" stroke="#221F1A" strokeOpacity="0.13" strokeWidth="1.5" strokeDasharray="3 7" />
      <circle cx="136" cy="92" r="58" fill="#FAEDE6" />
      <circle cx="136" cy="92" r="58" stroke="#C35A3A" strokeOpacity="0.14" />
      <ellipse cx="136" cy="156" rx="88" ry="7" fill="#221F1A" fillOpacity="0.08" />
      <path d="M40 156h192" stroke="#221F1A" strokeOpacity="0.2" strokeWidth="2" strokeLinecap="round" />

      {/* 鼠尾草绿书 */}
      <g transform="rotate(-9 92 116)">
        <rect x="73" y="78" width="38" height="72" rx="4" fill="#5E7464" />
        <rect x="77" y="78" width="3" height="72" fill="#221F1A" fillOpacity="0.14" />
        <rect x="85" y="89" width="18" height="3.4" rx="1.7" fill="#F5EFE2" fillOpacity="0.9" />
        <rect x="85" y="97" width="11" height="3" rx="1.5" fill="#F5EFE2" fillOpacity="0.5" />
        <circle cx="94" cy="128" r="7" stroke="#F5EFE2" strokeOpacity="0.7" strokeWidth="1.5" />
      </g>

      {/* 赤陶主书 */}
      <g>
        <rect x="117" y="64" width="44" height="86" rx="4" fill="#C35A3A" />
        <rect x="121" y="64" width="3.5" height="86" fill="#221F1A" fillOpacity="0.16" />
        <rect x="130" y="76" width="22" height="4" rx="2" fill="#F5EFE2" fillOpacity="0.92" />
        <rect x="130" y="85" width="14" height="3.4" rx="1.7" fill="#F5EFE2" fillOpacity="0.55" />
        <path
          d="M139 104.5c.62 3.5 1.55 4.43 5.05 5.05-3.5.62-4.43 1.55-5.05 5.05-.62-3.5-1.55-4.43-5.05-5.05 3.5-.62 4.43-1.55 5.05-5.05Z"
          fill="#F7EACB"
        />
        <rect x="130" y="128" width="18" height="2.8" rx="1.4" fill="#F5EFE2" fillOpacity="0.5" />
      </g>

      {/* 金色斜靠书 */}
      <g transform="rotate(11 191 120)">
        <rect x="175" y="86" width="34" height="66" rx="4" fill="#D7A84A" />
        <rect x="179" y="86" width="3" height="66" fill="#221F1A" fillOpacity="0.14" />
        <rect x="186" y="96" width="16" height="3.2" rx="1.6" fill="#221F1A" fillOpacity="0.62" />
        <rect x="186" y="103.5" width="10" height="2.8" rx="1.4" fill="#221F1A" fillOpacity="0.38" />
        <circle cx="194" cy="130" r="6" stroke="#221F1A" strokeOpacity="0.45" strokeWidth="1.5" />
      </g>

      {/* 星芒与圆点 */}
      <path
        d="M206 40c.8 4.6 2 5.8 6.6 6.6-4.6.8-5.8 2-6.6 6.6-.8-4.6-2-5.8-6.6-6.6 4.6-.8 5.8-2 6.6-6.6Z"
        fill="#C35A3A"
      />
      <circle cx="57" cy="56" r="3.2" fill="#D7A84A" />
      <circle cx="224" cy="96" r="2.4" fill="#5E7464" />
      <circle cx="44" cy="112" r="2" fill="#C35A3A" fillOpacity="0.6" />

      {/* 加号徽标 */}
      <circle cx="216" cy="138" r="16" fill="#FFFDF9" stroke="#221F1A" strokeOpacity="0.14" />
      <path d="M216 130.5v15M208.5 138h15" stroke="#A3452A" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function LibrarySkeleton() {
  return (
    <div className="ui-page lib-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载本地书库…</span>
      <div className="lib-head">
        <div className="lib-greeting">
          <span className="sk" style={{ width: 168, height: 12 }} />
          <span className="sk" style={{ width: 'min(420px, 82%)', height: 44, marginTop: 16, borderRadius: 12 }} />
          <span className="sk" style={{ width: 'min(300px, 62%)', height: 14, marginTop: 14 }} />
        </div>
        <div className="lib-actions">
          <span className="sk" style={{ width: 280, height: 42, borderRadius: 12 }} />
          <span className="sk" style={{ width: 136, height: 42, borderRadius: 12 }} />
        </div>
      </div>
      <span className="sk lib-sk-hero" />
      <div className="pulse-grid">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="sk lib-sk-pulse" />
        ))}
      </div>
      <div className="shelf-head">
        <span className="sk" style={{ width: 168, height: 30 }} />
        <span className="sk" style={{ width: 300, height: 38, borderRadius: 12 }} />
      </div>
      <div className="shelf-grid">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="lib-sk-card">
            <span className="sk lib-sk-cover" />
            <span className="sk" style={{ width: '82%', height: 15, marginTop: 12 }} />
            <span className="sk" style={{ width: '48%', height: 12, marginTop: 8 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 书库首页：问候 + 搜索 + 导入；继续阅读 Hero；今日脉搏；我的书架（筛选 / 排序 / 导入 Tile / 拖放）。
 */
export default function LibraryPage() {
  const {
    ready,
    books,
    progress,
    settings,
    sessions,
    error,
    importBook,
    deleteBook,
    restoreSamples,
  } = useApp();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('book');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<SortKey>('recent');
  const [importState, setImportState] = useState<{ total: number; done: number; current: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const importingRef = useRef(false);
  const dragDepthRef = useRef(0);

  const importing = importState !== null;

  // 统计：今日脉搏与 Hero 小信息
  const stats = useMemo(() => computeStats(sessions), [sessions]);
  const today = stats.today;

  // 筛选计数
  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = { all: books.length, reading: 0, unread: 0, done: 0 };
    for (const book of books) result[categoryOf(progress[book.id])] += 1;
    return result;
  }, [books, progress]);

  const tokens = useMemo(() => (searchMode === 'book' ? queryTokens(query) : []), [query, searchMode]);
  const hasQuery = tokens.length > 0;

  const visibleBooks = useMemo(() => {
    const matched = books.filter((book) => {
      if (filter !== 'all' && categoryOf(progress[book.id]) !== filter) return false;
      return matchesTokens(book, tokens);
    });
    return sortBooks(matched, sort);
  }, [books, progress, filter, tokens, sort]);

  // 继续阅读 Hero 选书：在读（最近阅读）→ 最近打开 / 最近添加 →（全部读完时）最近读完
  const featured = useMemo(() => {
    if (books.length === 0) return null;
    const inReading = books
      .filter((b) => categoryOf(progress[b.id]) === 'reading')
      .sort(
        (a, b) =>
          (progress[b.id]?.lastReadAt ?? 0) - (progress[a.id]?.lastReadAt ?? 0) ||
          (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0),
      );
    if (inReading.length > 0) return { book: inReading[0], mode: 'continue' as const };

    const byRecent = sortBooks(books, 'recent');
    const notFinished = byRecent.find((b) => categoryOf(progress[b.id]) !== 'done');
    if (notFinished) return { book: notFinished, mode: 'start' as const };

    const doneSorted = books
      .slice()
      .sort(
        (a, b) =>
          (progress[b.id]?.lastReadAt ?? 0) - (progress[a.id]?.lastReadAt ?? 0) ||
          (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0),
      );
    return { book: doneSorted[0], mode: 'reread' as const };
  }, [books, progress]);

  const finishedCount = counts.done;
  const now = new Date();
  const greeting = greetingForHour(now.getHours());
  const dateText = formatChineseDate(now);

  const goalMinutes = Math.max(1, settings.dailyGoalMinutes || 30);
  const goalMs = goalMinutes * 60_000;
  const goalRatio = goalMs > 0 ? today.activeMs / goalMs : 0;
  const goalAchieved = today.activeMs >= goalMs;
  const goalPct = today.activeMs > 0 ? Math.max(1, Math.min(100, Math.round(goalRatio * 100))) : 0;

  // 速度口径：优先今日；今日无速度时回退累计平均并如实标注
  let speedValue: string;
  let speedSub: string;
  let speedHasData = false;
  if (today.avgSpeed > 0) {
    speedValue = String(Math.round(today.avgSpeed));
    speedSub = '今日均速 · 字/分钟';
    speedHasData = true;
  } else if (stats.allTime.avgSpeed > 0) {
    speedValue = String(Math.round(stats.allTime.avgSpeed));
    speedSub = '累计均速 · 今日暂无速度';
    speedHasData = true;
  } else {
    speedValue = '--';
    speedSub = '今日暂无速度数据';
  }

  const openPicker = useCallback(() => {
    if (importingRef.current) return;
    fileInputRef.current?.click();
  }, []);

  const resetFilters = useCallback(() => {
    setFilter('all');
    setQuery('');
  }, []);

  const switchSearchMode = useCallback((mode: SearchMode) => {
    setSearchMode(mode);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  }, []);

  const handleFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      const files = Array.from(fileList ?? []);
      if (files.length === 0) return;
      if (importingRef.current) {
        toast.info('正在导入其他书籍，请稍候片刻。');
        return;
      }
      importingRef.current = true;
      setImportState({ total: files.length, done: 0, current: files[0]?.name ?? '' });

      const imported: Book[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setImportState({ total: files.length, done: i, current: file.name });
        try {
          const book = await importBook(file);
          imported.push(book);
          toast.success(`《${book.title}》已加入书架`, {
            title: files.length > 1 ? `导入成功 · ${i + 1}/${files.length}` : '导入成功',
            duration: 4200,
          });
        } catch (err) {
          toast.error(errorMessage(err), {
            title: `未导入「${file.name}」`,
            duration: 7500,
          });
        }
        // 让出主线程，保证导入中的 UI 可以刷新
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 0);
        });
      }

      importingRef.current = false;
      setImportState(null);

      if (imported.length > 0) {
        // 若当前筛选 / 书目搜索会隐藏新书，自动切回「全部」并清理不匹配的搜索词；
        // 全文搜索模式保留关键词，结果会随书库更新自动刷新。
        setFilter('all');
        if (searchMode === 'book') {
          setQuery((prev) => {
            const t = queryTokens(prev);
            if (t.length === 0) return prev;
            const anyVisible = imported.some((book) => matchesTokens(book, t));
            return anyVisible ? prev : '';
          });
        }
      }
    },
    [importBook, searchMode, toast],
  );

  const onPasteImported = useCallback(
    (book: Book) => {
      setFilter('all');
      if (searchMode === 'full') return;
      setQuery((prev) => {
        const t = queryTokens(prev);
        if (t.length === 0) return prev;
        return matchesTokens(book, t) ? prev : '';
      });
    },
    [searchMode],
  );

  const onFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (files && files.length > 0) void handleFiles(files);
      // 允许重复选择同一个文件
      event.target.value = '';
    },
    [handleFiles],
  );

  const handleRestore = useCallback(async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      await restoreSamples();
      toast.success('《慢读的艺术》《The Lantern Library》《纸上星空》已回到书架', {
        title: '已恢复示例书',
      });
    } catch (err) {
      toast.error(errorMessage(err), { title: '恢复示例书失败' });
    } finally {
      setRestoring(false);
    }
  }, [restoreSamples, restoring, toast]);

  const requestDelete = useCallback((book: Book) => {
    setDeleteTarget(book);
  }, []);

  const cancelDelete = useCallback(() => {
    if (deleting) return;
    setDeleteTarget(null);
  }, [deleting]);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteBook(target.id);
      toast.success(`《${target.title}》已从书架移除`, { title: '已删除' });
      setDeleteTarget(null);
    } catch (err) {
      toast.error(errorMessage(err), { title: '删除失败' });
    } finally {
      setDeleting(false);
    }
  }, [deleteBook, deleteTarget, deleting, toast]);

  // 拖放：仅响应文件拖入
  const isFileDrag = (event: DragEvent<HTMLElement>) => {
    const types = event.dataTransfer?.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  };

  const onDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  }, []);

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragActive(false);
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) void handleFiles(files);
    },
    [handleFiles],
  );

  // 拖拽离开浏览器窗口时复位蒙层
  useEffect(() => {
    const reset = () => {
      dragDepthRef.current = 0;
      setDragActive(false);
    };
    window.addEventListener('dragend', reset);
    window.addEventListener('drop', reset);
    return () => {
      window.removeEventListener('dragend', reset);
      window.removeEventListener('drop', reset);
    };
  }, []);

  // 「/」聚焦搜索框
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!ready) return <LibrarySkeleton />;

  const heroData = featured;
  const deleteIsSample = Boolean(deleteTarget && (deleteTarget.builtin || deleteTarget.format === 'sample'));

  let heroEyebrow = '开始阅读';
  let heroEyebrowSoft = '从第一页开始';
  let heroCta = '开始阅读';
  if (heroData?.mode === 'continue') {
    heroEyebrow = '继续阅读';
    heroEyebrowSoft = '接着上次的位置';
    heroCta = '继续阅读';
  } else if (heroData?.mode === 'reread') {
    heroEyebrow = '继续阅读';
    heroEyebrowSoft = '已读完 · 可随时重温';
    heroCta = '继续阅读';
  }

  const heroProgress = heroData ? progress[heroData.book.id] : undefined;
  const heroRawPercent = heroProgress?.percent ?? 0;
  const heroFinished = heroData?.mode === 'reread';
  const heroBarPct = heroFinished ? 100 : Math.max(0, Math.min(100, heroRawPercent));
  const heroPctText = heroFinished ? 100 : displayPercent(heroRawPercent);
  const heroChapters = heroData?.book.chapters ?? [];
  const heroChapterIndex = clamp(heroProgress?.chapterIndex ?? 0, 0, Math.max(0, heroChapters.length - 1));
  const heroChapter = heroChapters[heroChapterIndex];
  const heroWordsRead = heroProgress?.totalWordsRead ?? 0;
  const heroIsPdf = heroData?.book.format === 'pdf';
  const heroPageCount = Math.max(0, heroData?.book.pageCount ?? 0);
  const heroPage = clamp((heroProgress?.chapterIndex ?? 0) + 1, 1, Math.max(1, heroPageCount));

  let todayGoalSub: string;
  if (goalAchieved) {
    const over = today.activeMs - goalMs;
    todayGoalSub = over >= 60_000 ? `已超出目标 ${formatDuration(over)}` : '今日目标已达成';
  } else if (today.activeMs > 0) {
    todayGoalSub = `目标 ${goalMinutes} 分钟 · 还差 ${Math.max(1, Math.ceil((goalMs - today.activeMs) / 60_000))} 分钟`;
  } else {
    todayGoalSub = `目标 ${goalMinutes} 分钟 · 今天还没开始`;
  }

  const noResult = books.length > 0 && visibleBooks.length === 0;
  const filterEmptyText = hasQuery
    ? {
        title: `没有找到与「${query.trim()}」匹配的书`,
        description: '试试更短的关键词，或者搜索作者名与简介里的词。',
      }
    : FILTER_EMPTY[filter];

  return (
    <section
      className="ui-page lib-page"
      aria-label="书库"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* 页头 */}
      <header className="lib-head">
        <div className="lib-greeting">
          <p className="eyebrow">{dateText}</p>
          <h1 className="lib-title">
            {greeting}，<span className="lib-title-mark">欢迎回来</span>
          </h1>
          <p className="lib-sub">
            {today.activeMs > 0
              ? `今天已读 ${formatDuration(today.activeMs)}${goalAchieved ? '，今日目标已达成。' : `，距离 ${goalMinutes} 分钟目标还差 ${Math.max(1, Math.ceil((goalMs - today.activeMs) / 60_000))} 分钟。`}`
              : books.length > 0
                ? '挑一本书，安静地读上几分钟。'
                : '把第一本书放进书架，开始你的阅读科学。'}
          </p>
        </div>

        <div className="lib-actions">
          <div className="lib-search-cluster">
            <div className="search-mode-switch" role="group" aria-label="搜索范围">
              <button
                type="button"
                className={clsx('search-mode-tab', searchMode === 'book' && 'is-active')}
                aria-pressed={searchMode === 'book'}
                onClick={() => switchSearchMode('book')}
                data-testid="library-search-mode-book"
                title="按书名、作者或简介筛选书架"
              >
                <BookOpen size={13} strokeWidth={1.9} aria-hidden="true" />
                书目
              </button>
              <button
                type="button"
                className={clsx('search-mode-tab', searchMode === 'full' && 'is-active')}
                aria-pressed={searchMode === 'full'}
                onClick={() => switchSearchMode('full')}
                data-testid="library-search-mode-full"
                title="在书库全部书籍正文中离线搜索"
              >
                <TextSearch size={13} strokeWidth={1.9} aria-hidden="true" />
                全文
              </button>
            </div>
            <div className="search-box" role="search">
              <Search className="search-icon" aria-hidden="true" />
              <label htmlFor="library-search" className="sr-only">
                {searchMode === 'full' ? '搜索书库全文' : '搜索书架'}
              </label>
              <input
                ref={searchRef}
                id="library-search"
                type="search"
                className="search-input"
                data-testid="library-search-input"
                placeholder={searchMode === 'full' ? '搜索全库正文（中英文）…' : '搜索书名、作者或简介…'}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
              />
              {query ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清除搜索"
                  title="清除搜索"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                >
                  <X aria-hidden="true" />
                </button>
              ) : (
                <kbd className="search-kbd" aria-hidden="true">
                  /
                </kbd>
              )}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-paste"
            onClick={() => setPasteOpen(true)}
            disabled={importing}
            aria-label="粘贴文本导入"
            title="粘贴文本"
            data-testid="library-paste-button"
          >
            <ClipboardPaste aria-hidden="true" />
            <span className="btn-paste-label">粘贴文本</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".epub,.txt,.md,.markdown,.html,.htm,.fb2,.cbz,.pdf,.docx,.rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/rtf,text/rtf"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFileChange}
            data-testid="library-file-input"
          />
          <button
            type="button"
            className="btn btn-primary btn-import"
            onClick={openPicker}
            disabled={importing}
            aria-busy={importing || undefined}
          >
            {importing ? (
              <Loader2 className="spin" aria-hidden="true" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {importing && importState
              ? `导入中 ${Math.min(importState.done + 1, importState.total)}/${importState.total}`
              : '导入书籍'}
          </button>
        </div>
      </header>

      {error ? (
        <div className="lib-error" role="alert">
          <strong>本地数据加载失败：</strong>
          <span>{error}</span>
          <span className="lib-error-hint">请确认浏览器允许本站使用本地存储（IndexedDB），然后刷新页面重试。</span>
        </div>
      ) : null}

      {importing && importState ? (
        <div className="lib-importing" role="status" aria-live="polite">
          <Loader2 className="spin" aria-hidden="true" />
          <span>
            正在解析并导入 <strong>{importState.current}</strong>（{Math.min(importState.done + 1, importState.total)} / {importState.total}）…
          </span>
        </div>
      ) : null}

      {searchMode === 'full' ? (
        <LibrarySearchPanel
          books={books}
          query={query}
          onSuggestion={(value) => {
            setQuery(value);
            searchRef.current?.focus();
          }}
        />
      ) : (
        <>
      {/* 继续阅读 Hero */}
      {heroData ? (
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-bg" aria-hidden="true">
            <span className="hero-arc hero-arc--a" />
            <span className="hero-arc hero-arc--b" />
            <span className="hero-arc hero-arc--c" />
            <span className="hero-rule" />
            <span className="hero-star hero-star--a" />
            <span className="hero-star hero-star--b" />
            <span className="hero-star hero-star--c" />
          </div>

          <div className="hero-cover-stage">
            <div className="hero-cover-stack">
              <span className="hero-sheet hero-sheet--back" aria-hidden="true" />
              <span className="hero-sheet hero-sheet--mid" aria-hidden="true" />
              <BookCover book={heroData.book} size="lg" className="hero-cover" />
            </div>
          </div>

          <div className="hero-content">
            <p className="hero-eyebrow">
              <span className="hero-eyebrow-dot" aria-hidden="true" />
              {heroEyebrow}
              <span className="hero-eyebrow-sep" aria-hidden="true">
                /
              </span>
              <span className="hero-eyebrow-soft">{heroEyebrowSoft}</span>
            </p>
            <h2 id="hero-title" className="hero-title">
              {heroData.book.title}
            </h2>
            <p className="hero-author">
              <span>{heroData.book.author || '佚名'}</span>
              <span className="hero-sep" aria-hidden="true">
                ·
              </span>
              {heroIsPdf ? (
                <>
                  <span>PDF 文档</span>
                  <span className="hero-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>共 {heroPageCount} 页</span>
                </>
              ) : (
                <>
                  <span>{heroChapters.length} 章</span>
                  <span className="hero-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>约 {formatCompactNumber(heroData.book.totalWords)} 字词</span>
                </>
              )}
            </p>
            <p className="hero-chapter">
              <BookOpen aria-hidden="true" />
              <span>
                {heroIsPdf
                  ? `第 ${heroPage} 页 · 共 ${heroPageCount} 页`
                  : heroChapter
                    ? `第 ${heroChapterIndex + 1} 章 · ${heroChapter.title || '未命名章节'}`
                    : `共 ${heroChapters.length} 章`}
              </span>
            </p>
            {heroData.book.description ? <p className="hero-desc">{heroData.book.description}</p> : null}

            <div className="hero-progress">
              <div className="hero-progress-head">
                <span>{heroData.mode === 'start' || heroRawPercent <= 0 ? '阅读进度' : '已读进度'}</span>
                <span className="hero-progress-num">
                  <span className="num">{heroPctText}</span>
                  <span className="hero-progress-pct">%</span>
                </span>
              </div>
              <div
                className="hero-progress-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={heroPctText}
                aria-label="全书阅读进度"
              >
                <span style={{ width: `${heroBarPct}%` }} />
              </div>
              <div className="hero-progress-meta">
                <span>
                  {heroIsPdf
                    ? heroRawPercent > 0 || heroFinished
                      ? `已读到第 ${heroPage} 页`
                      : '从第一页开始翻阅'
                    : heroRawPercent > 0 || heroFinished
                      ? `已读约 ${formatCompactNumber(heroWordsRead)} 字词`
                      : '翻开第一页，计时会自动开始'}
                </span>
                <span className="hero-sep" aria-hidden="true">
                  ·
                </span>
                <span>
                  {heroIsPdf
                    ? `全书共 ${heroPageCount} 页`
                    : `全书约 ${formatCompactNumber(heroData.book.totalWords)} 字词`}
                </span>
              </div>
            </div>

            <div className="hero-foot">
              <Link to={`/read/${heroData.book.id}`} className="btn btn-cream btn-lg hero-cta">
                {heroCta}
                <ArrowRight className="btn-arrow" aria-hidden="true" />
              </Link>
              {today.activeMs > 0 ? (
                <div className="hero-today">
                  <span className="hero-chip">
                    <Clock3 aria-hidden="true" />
                    今日已读 {formatDuration(today.activeMs)}
                  </span>
                  {today.avgSpeed > 0 ? (
                    <span className="hero-chip">
                      <Gauge aria-hidden="true" />
                      今日均速 {Math.round(today.avgSpeed)} 字/分
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="hero-note">只有真正在阅读时才会计时，空闲会自动暂停。</p>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {/* 今日脉搏 */}
      <section className="pulse" aria-labelledby="pulse-title">
        <div className="section-head">
          <div>
            <h2 id="pulse-title" className="section-title">
              今日脉搏
            </h2>
            <p className="section-sub">来自真实活跃阅读时间与新读完字词</p>
          </div>
          <Link to="/stats" className="link-btn">
            查看阅读报告
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>

        <div className="pulse-grid">
          <Link
            to="/stats"
            className={clsx('pulse-card', 'pulse-card--accent', goalAchieved && 'is-achieved')}
            aria-label={`今日阅读 ${formatDuration(today.activeMs)}，目标 ${goalMinutes} 分钟，查看阅读报告`}
          >
            <div className="pulse-top">
              <span className="pulse-icon" aria-hidden="true">
                <Clock3 />
              </span>
              <span className="pulse-label">今日阅读</span>
              <ArrowUpRight className="pulse-go" aria-hidden="true" />
            </div>
            <div className="pulse-value">
              <DurationText text={formatDuration(today.activeMs)} />
            </div>
            <div className="pulse-sub">{todayGoalSub}</div>
            <div className="pulse-bar-row">
              <div
                className="pulse-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={goalPct}
                aria-label="今日阅读目标完成度"
              >
                <span style={{ width: `${Math.min(100, goalRatio * 100)}%` }} />
              </div>
              <span className="pulse-bar-pct">{goalPct}%</span>
            </div>
          </Link>

          <Link
            to="/stats"
            className="pulse-card pulse-card--sage"
            aria-label={`平均阅读速度 ${speedValue} ${speedHasData ? '字每分钟' : ''}，${speedSub}，查看阅读报告`}
          >
            <div className="pulse-top">
              <span className="pulse-icon" aria-hidden="true">
                <Gauge />
              </span>
              <span className="pulse-label">平均阅读速度</span>
              <ArrowUpRight className="pulse-go" aria-hidden="true" />
            </div>
            <div className="pulse-value">
              {speedValue}
              {speedHasData ? <span className="pulse-unit">字/分</span> : null}
            </div>
            <div className="pulse-sub">{speedSub}</div>
            <div className="pulse-foot-note">
              {speedHasData ? '新读完字词 ÷ 活跃阅读分钟' : '读完几段文字后开始记录'}
            </div>
          </Link>

          <Link
            to="/stats"
            className="pulse-card pulse-card--gold"
            aria-label={`连续阅读 ${stats.streak.current} 天，最长连续 ${stats.streak.longest} 天，查看阅读报告`}
          >
            <div className="pulse-top">
              <span className="pulse-icon" aria-hidden="true">
                <Flame />
              </span>
              <span className="pulse-label">连续阅读</span>
              <ArrowUpRight className="pulse-go" aria-hidden="true" />
            </div>
            <div className="pulse-value">
              {stats.streak.current}
              <span className="pulse-unit">天</span>
            </div>
            <div className="pulse-sub">
              {stats.streak.longest > 0 ? `最长连续 ${stats.streak.longest} 天` : '读几分钟，就点亮第一天'}
            </div>
            <div className="pulse-foot-note">
              {stats.streak.current > 0 ? '今天有阅读，连续记录保持中' : '今天读一会儿，连续就不断'}
            </div>
          </Link>

          <Link
            to="/stats"
            className="pulse-card pulse-card--navy"
            aria-label={`读完的书 ${finishedCount} 本，书架共 ${books.length} 本，查看阅读报告`}
          >
            <div className="pulse-top">
              <span className="pulse-icon" aria-hidden="true">
                <BookCheck />
              </span>
              <span className="pulse-label">读完的书</span>
              <ArrowUpRight className="pulse-go" aria-hidden="true" />
            </div>
            <div className="pulse-value">
              {finishedCount}
              <span className="pulse-unit">本</span>
            </div>
            <div className="pulse-sub">书架共 {books.length} 本藏书</div>
            <div className="pulse-foot-note">
              {finishedCount > 0 ? '每一本读完的书都算数' : '读完第一本时，会亮在这里'}
            </div>
          </Link>
        </div>
      </section>

      {/* 我的书架 */}
      <section className="shelf" aria-labelledby="shelf-title">
        <div className="shelf-head">
          <div className="shelf-title-wrap">
            <h2 id="shelf-title" className="section-title">
              我的书架
            </h2>
            <span className="shelf-count">
              {hasQuery || filter !== 'all'
                ? `显示 ${visibleBooks.length} / ${books.length} 本`
                : `${books.length} 本`}
            </span>
          </div>

          {books.length > 0 ? (
            <div className="shelf-controls">
              <div className="shelf-tabs" role="group" aria-label="筛选书籍">
                {FILTERS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={clsx('shelf-tab', filter === item.key && 'is-active')}
                    aria-pressed={filter === item.key}
                    onClick={() => setFilter(item.key)}
                  >
                    {item.label}
                    <span className="shelf-tab-count">{counts[item.key]}</span>
                  </button>
                ))}
              </div>

              <div className="select-wrap shelf-sort">
                <select
                  className="select"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortKey)}
                  aria-label="排序方式"
                >
                  <option value="recent">最近阅读</option>
                  <option value="added">最近添加</option>
                  <option value="title">按书名</option>
                </select>
                <ChevronDown aria-hidden="true" />
              </div>
            </div>
          ) : null}
        </div>

        {books.length === 0 ? (
          <div className="panel shelf-empty">
            <EmptyState
              illustration={<EmptyShelfIllustration />}
              title="书架还是空的"
              description="欢迎来到 Read I.N.G。导入一本 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX 或 RTF，也可以直接粘贴文本；或者先让三本原创示例书陪你读起来——读懂每一页，从第一页开始。"
              actions={
                <>
                  <button type="button" className="btn btn-primary btn-lg" onClick={openPicker} disabled={importing}>
                    {importing && importState ? (
                      <Loader2 className="spin" aria-hidden="true" />
                    ) : (
                      <Upload aria-hidden="true" />
                    )}
                    {importing && importState
                      ? `导入中 ${Math.min(importState.done + 1, importState.total)}/${importState.total}`
                      : '导入书籍'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-lg"
                    onClick={handleRestore}
                    disabled={restoring || importing}
                  >
                    {restoring ? <Loader2 className="spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
                    {restoring ? '正在恢复…' : '恢复示例书'}
                  </button>
                </>
              }
            />
            <p className="shelf-empty-formats">支持 EPUB · TXT · Markdown · HTML · FB2 · CBZ · PDF · DOCX · RTF，也可以直接粘贴文本或把文件拖到页面上</p>
          </div>
        ) : noResult ? (
          <div className="panel shelf-noresult">
            <EmptyState
              variant="compact"
              icon={<SearchX />}
              title={filterEmptyText.title}
              description={filterEmptyText.description}
              actions={
                <>
                  {hasQuery ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setQuery('');
                        searchRef.current?.focus();
                      }}
                    >
                      <X aria-hidden="true" />
                      清除搜索
                    </button>
                  ) : null}
                  {filter !== 'all' || hasQuery ? (
                    <button type="button" className="btn btn-secondary" onClick={resetFilters}>
                      查看全部书籍
                    </button>
                  ) : null}
                </>
              }
            />
          </div>
        ) : (
          <div
            className="shelf-grid"
            onDragOver={(event) => {
              // 允许 drop 到网格本身（冒泡到页面级处理器）
              if (isFileDrag(event)) event.preventDefault();
            }}
          >
            {visibleBooks.map((book, index) => (
              <BookCard
                key={book.id}
                book={book}
                progress={progress[book.id]}
                onDelete={requestDelete}
                index={index}
              />
            ))}

            <button
              type="button"
              className={clsx('import-tile', importing && 'is-busy')}
              onClick={openPicker}
              disabled={importing}
              aria-label="导入书籍：点击选择或拖放 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX、RTF 文件"
              aria-busy={importing || undefined}
            >
              <span className="import-tile-icon" aria-hidden="true">
                {importing ? <Loader2 className="spin" /> : <Plus />}
              </span>
              <span className="import-tile-title">
                {importing && importState ? `导入中 ${Math.min(importState.done + 1, importState.total)}/${importState.total}` : '导入书籍'}
              </span>
              <span className="import-tile-sub">
                {importing && importState ? importState.current : '点击选择，或拖入文件'}
              </span>
              <span className="import-tile-formats" aria-hidden="true">
                EPUB · TXT · MD · HTML · FB2 · CBZ · PDF · DOCX · RTF
              </span>
            </button>
          </div>
        )}
      </section>
        </>
      )}

      {/* 拖放覆盖层 */}
      {dragActive ? (
        <div className="lib-drop" aria-hidden="true">
          <div className="lib-drop-frame">
            <span className="lib-drop-icon">
              <Upload />
            </span>
            <p className="lib-drop-title">松开以导入 EPUB / TXT / Markdown / HTML / FB2 / CBZ / PDF / DOCX / RTF</p>
            <p className="lib-drop-sub">支持 .epub · .txt · .md · .markdown · .html · .htm · .fb2 · .cbz · .pdf · .docx · .rtf，可一次拖入多本书</p>
          </div>
        </div>
      ) : null}

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `删除《${deleteTarget.title}》？` : '删除这本书？'}
        description={
          deleteIsSample
            ? '这是内置示例书。删除后可通过「恢复示例书」重新加入；它的阅读进度与笔记会被清除，阅读报告中的历史统计会保留。'
            : '将从此设备移除这本书，它的阅读进度、笔记、书签与译文缓存会一并清除；阅读报告中的历史统计会保留。此操作无法撤销。'
        }
        confirmLabel={deleting ? '正在删除…' : '删除书籍'}
        cancelLabel="保留书籍"
        tone="danger"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />

      {/* 粘贴文本导入 */}
      <PasteTextModal open={pasteOpen} onClose={() => setPasteOpen(false)} onImported={onPasteImported} />
    </section>
  );
}
