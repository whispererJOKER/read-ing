import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Bookmark,
  BookmarkPlus,
  BookOpen,
  Check,
  Highlighter,
  MessageSquare,
  NotebookPen,
  PanelLeft,
  Trash2,
  X,
} from 'lucide-react';
import type { Annotation, AnnotationType, Book } from '../../types';
import { formatCompactNumber } from '../../lib/words';
import { useDialog } from './useDialog';
import { formatRelativeTime, wordUnit } from './utils';

export type TocDrawerTab = 'toc' | 'annotations';

export interface TocDrawerProps {
  open: boolean;
  initialTab: TocDrawerTab;
  book: Book;
  chapterIndex: number;
  chapterWords: Record<number, number>;
  annotations: Annotation[];
  currentBookmarkActive: boolean;
  onClose: () => void;
  onSelectChapter: (chapterIndex: number) => void;
  onJumpAnnotation: (annotation: Annotation) => void;
  onDeleteAnnotation: (annotation: Annotation) => void;
  onToggleCurrentBookmark: () => void;
}

type AnnFilter = 'all' | AnnotationType;

const ANN_META: Record<AnnotationType, { label: string; Icon: typeof MessageSquare }> = {
  note: { label: '笔记', Icon: MessageSquare },
  highlight: { label: '划线', Icon: Highlighter },
  bookmark: { label: '书签', Icon: Bookmark },
};

const FILTERS: Array<{ id: AnnFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'note', label: '笔记' },
  { id: 'highlight', label: '划线' },
  { id: 'bookmark', label: '书签' },
];

/**
 * 目录 / 笔记与书签抽屉（左侧滑出）：
 * - 目录：章节列表（序号、标题、字数、当前章高亮、已读标记 / 百分比），点击切章并关闭；
 * - 笔记与书签：按时间倒序，可按类型筛选；点击跳转到对应章节与段落，支持删除；
 * - 底部固定「添加 / 移除当前书签」。
 */
export default function TocDrawer({
  open,
  initialTab,
  book,
  chapterIndex,
  chapterWords,
  annotations,
  currentBookmarkActive,
  onClose,
  onSelectChapter,
  onJumpAnnotation,
  onDeleteAnnotation,
  onToggleCurrentBookmark,
}: TocDrawerProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<TocDrawerTab>(initialTab);
  const [filter, setFilter] = useState<AnnFilter>('all');
  useDialog(open, panelRef, onClose, { trapFocus: true, initialFocusPanel: true });

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFilter('all');
    }
  }, [open, initialTab]);

  const bookAnnotations = useMemo(
    () =>
      annotations
        .filter((a) => a.bookId === book.id)
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt),
    [annotations, book.id],
  );

  const counts = useMemo(() => {
    const result: Record<AnnFilter, number> = { all: bookAnnotations.length, note: 0, highlight: 0, bookmark: 0 };
    for (const a of bookAnnotations) {
      if (a.type === 'note') result.note += 1;
      else if (a.type === 'highlight') result.highlight += 1;
      else if (a.type === 'bookmark') result.bookmark += 1;
    }
    return result;
  }, [bookAnnotations]);

  const filtered = useMemo(
    () => (filter === 'all' ? bookAnnotations : bookAnnotations.filter((a) => a.type === filter)),
    [bookAnnotations, filter],
  );

  const unit = wordUnit(book.language);
  const isComic = book.format === 'cbz';

  if (!open) return null;

  const renderEmptyAnnotations = () => {
    if (bookAnnotations.length === 0) {
      return (
        <div className="reader-empty" data-empty-annotations>
          <span className="reader-empty-icon" aria-hidden="true">
            <BookOpen size={26} strokeWidth={1.6} />
          </span>
          <h3 className="reader-empty-title">还没有笔记与书签</h3>
          <p className="reader-empty-text">
            阅读时把鼠标移到段落上，点击段落旁的图标即可划线、写笔记；也可以按 <kbd>B</kbd> 或下方按钮为当前位置添加书签。
          </p>
          <button
            type="button"
            className="reader-btn reader-btn--primary reader-empty-btn"
            onClick={onToggleCurrentBookmark}
            data-empty-add-bookmark
          >
            <BookmarkPlus size={15} strokeWidth={1.9} aria-hidden="true" />
            {currentBookmarkActive ? '当前段落已有书签' : '添加当前书签'}
          </button>
        </div>
      );
    }
    const filterLabel = FILTERS.find((f) => f.id === filter)?.label ?? '';
    return (
      <div className="reader-empty reader-empty--compact" data-empty-annotations-filter>
        <span className="reader-empty-icon" aria-hidden="true">
          <NotebookPen size={24} strokeWidth={1.6} />
        </span>
        <h3 className="reader-empty-title">还没有{filter === 'note' ? '笔记' : filterLabel === '划线' ? '划线' : filterLabel === '书签' ? '书签' : '内容'}</h3>
        <p className="reader-empty-text">换一个分类看看，或回到「全部」。</p>
      </div>
    );
  };

  return (
    <div
      className="reader-overlay reader-overlay--drawer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="reader-sheet reader-sheet--left reader-toc"
        role="dialog"
        aria-modal="true"
        aria-label="目录与笔记"
        tabIndex={-1}
        data-toc-drawer
      >
        <div className="reader-sheet-grabber" aria-hidden="true" />
        <header className="reader-toc-head">
          <div className="reader-tabs" role="tablist" aria-label="阅读导航">
            <button
              type="button"
              role="tab"
              id="reader-tab-toc"
              aria-selected={tab === 'toc'}
              aria-controls="reader-panel-toc"
              className={clsx('reader-tab', tab === 'toc' && 'is-active')}
              onClick={() => setTab('toc')}
              data-drawer-tab="toc"
            >
              <PanelLeft size={15} strokeWidth={1.9} aria-hidden="true" />
              目录
            </button>
            <button
              type="button"
              role="tab"
              id="reader-tab-annotations"
              aria-selected={tab === 'annotations'}
              aria-controls="reader-panel-annotations"
              className={clsx('reader-tab', tab === 'annotations' && 'is-active')}
              onClick={() => setTab('annotations')}
              data-drawer-tab="annotations"
            >
              <NotebookPen size={15} strokeWidth={1.9} aria-hidden="true" />
              笔记与书签
              {counts.all > 0 ? <span className="reader-tab-badge">{counts.all}</span> : null}
            </button>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭目录与笔记"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        {tab === 'toc' ? (
          <div
            className="reader-sheet-body reader-toc-body"
            role="tabpanel"
            id="reader-panel-toc"
            aria-labelledby="reader-tab-toc"
          >
            <div className="reader-toc-summary">
              <span>共 {book.chapters.length} {isComic ? '页' : '章'}</span>
              <span className="reader-toc-summary-dot" aria-hidden="true" />
              <span>{isComic ? '漫画' : `${formatCompactNumber(book.totalWords)} ${unit}`}</span>
            </div>
            <nav className="reader-toc-list" aria-label={isComic ? '漫画页目录' : '章节目录'}>
              {book.chapters.map((chapter, idx) => {
                const words = chapterWords[idx] ?? 0;
                const ratio = chapter.wordCount > 0 ? Math.min(1, words / chapter.wordCount) : 0;
                const done = chapter.wordCount > 0 && words >= chapter.wordCount;
                const partial = !done && words > 0;
                const current = idx === chapterIndex;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    className={clsx(
                      'reader-toc-item',
                      current && 'is-current',
                      done && 'is-done',
                      partial && 'is-partial',
                    )}
                    onClick={() => onSelectChapter(idx)}
                    aria-current={current ? 'true' : undefined}
                    aria-label={
                      isComic
                        ? `第 ${idx + 1} 页${current ? '，正在阅读' : ''}`
                        : `第 ${idx + 1} 章 ${chapter.title}，${formatCompactNumber(chapter.wordCount)} ${unit}${done ? '，已读完' : partial ? `，已读 ${Math.round(ratio * 100)}%` : ''}`
                    }
                    data-toc-index={idx}
                  >
                    <span className="reader-toc-index" aria-hidden="true">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="reader-toc-main">
                      <span className="reader-toc-title">{chapter.title}</span>
                      <span className="reader-toc-meta">
                        {isComic ? '漫画' : `${formatCompactNumber(chapter.wordCount)} ${unit}`}
                        {current ? <em className="reader-toc-current-tag">正在阅读</em> : null}
                      </span>
                    </span>
                    <span className="reader-toc-state" aria-hidden="true">
                      {done ? (
                        <span className="reader-toc-done" title="已读完">
                          <Check size={13} strokeWidth={2.4} />
                        </span>
                      ) : partial ? (
                        <span className="reader-toc-partial">{Math.round(ratio * 100)}%</span>
                      ) : (
                        <span className="reader-toc-chevron" />
                      )}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        ) : (
          <div
            className="reader-sheet-body reader-toc-body"
            role="tabpanel"
            id="reader-panel-annotations"
            aria-labelledby="reader-tab-annotations"
          >
            {bookAnnotations.length > 0 ? (
              <div className="reader-ann-filters" role="group" aria-label="按类型筛选">
                {FILTERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx('reader-ann-filter', filter === item.id && 'is-active')}
                    onClick={() => setFilter(item.id)}
                    aria-pressed={filter === item.id}
                    data-ann-filter={item.id}
                  >
                    {item.label}
                    <span className="reader-ann-filter-count">{counts[item.id]}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {filtered.length === 0 ? (
              renderEmptyAnnotations()
            ) : (
              <ul className="reader-ann-list" aria-label="笔记、划线与书签">
                {filtered.map((annotation) => {
                  const meta = ANN_META[annotation.type];
                  const Icon = meta.Icon;
                  const chapter = book.chapters[annotation.chapterIndex];
                  const chapterTitle = chapter?.title ?? `第 ${annotation.chapterIndex + 1} 章`;
                  const created = new Date(annotation.createdAt);
                  const fullDate = Number.isFinite(created.getTime())
                    ? `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')} ${String(created.getHours()).padStart(2, '0')}:${String(created.getMinutes()).padStart(2, '0')}`
                    : '';
                  return (
                    <li key={annotation.id} className={clsx('reader-ann-card', `is-${annotation.type}`)} data-ann-type={annotation.type}>
                      <button
                        type="button"
                        className="reader-ann-main"
                        onClick={() => onJumpAnnotation(annotation)}
                        aria-label={`跳转到第 ${annotation.chapterIndex + 1} 章《${chapterTitle}》的${meta.label}`}
                        title="点击跳转到原文段落"
                      >
                        <span className="reader-ann-top">
                          <span className={clsx('reader-ann-type', `is-${annotation.type}`)}>
                            <Icon size={13} strokeWidth={2} aria-hidden="true" />
                            {meta.label}
                          </span>
                          <span className="reader-ann-chapter">
                            第 {annotation.chapterIndex + 1} 章 · {chapterTitle}
                          </span>
                        </span>
                        {annotation.type === 'note' && annotation.note ? (
                          <span className="reader-ann-note">{annotation.note}</span>
                        ) : null}
                        {annotation.type === 'note' ? (
                          <span className="reader-ann-excerpt reader-ann-excerpt--small">{annotation.text}</span>
                        ) : (
                          <span className="reader-ann-excerpt">{annotation.text}</span>
                        )}
                        <span className="reader-ann-time" title={fullDate}>
                          {formatRelativeTime(annotation.createdAt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="reader-ann-delete"
                        onClick={() => onDeleteAnnotation(annotation)}
                        aria-label={`删除这条${meta.label}`}
                        title={`删除${meta.label}`}
                        data-ann-delete
                      >
                        <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <footer className="reader-toc-foot">
          <button
            type="button"
            className={clsx('reader-btn reader-bookmark-now', currentBookmarkActive && 'is-active')}
            onClick={onToggleCurrentBookmark}
            data-drawer-bookmark
          >
            <BookmarkPlus size={15} strokeWidth={1.9} aria-hidden="true" />
            {currentBookmarkActive ? '移除当前位置书签' : '添加当前书签'}
          </button>
        </footer>
      </aside>
    </div>
  );
}
