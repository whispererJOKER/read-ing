import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  Download,
  FileText,
  Highlighter,
  Loader2,
  MessageSquare,
  NotebookPen,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import VocabularyPanel from '../components/VocabularyPanel';
import { useApp } from '../store/AppContext';
import type { SelectionHighlightColor } from '../types';
import {
  NOTEBOOK_COLOR_LABELS,
  NOTEBOOK_TYPE_OPTIONS,
  buildNotebookItems,
  buildNotesCsv,
  buildNotesMarkdown,
  countNotebookItems,
  filterNotebookItems,
  notesExportStem,
  type NotebookFilterType,
  type NotebookItem,
  type NotebookSort,
} from '../lib/notebook';
import { SELECTION_COLOR_OPTIONS, patchSelectionAnnotation } from '../lib/selection';
import ConfirmDialog from '../components/ConfirmDialog';
import Modal from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { downloadBlob, errorMessage, formatDateTime, relativeTime } from '../components/ui-utils';
import '../styles/notebook.css';

function ItemIcon({ item }: { item: NotebookItem }) {
  if (item.kind === 'selection') return <Highlighter size={14} strokeWidth={2} aria-hidden="true" />;
  if (item.legacyType === 'bookmark') return <Bookmark size={14} strokeWidth={2} aria-hidden="true" />;
  if (item.legacyType === 'note') return <MessageSquare size={14} strokeWidth={2} aria-hidden="true" />;
  return <Highlighter size={14} strokeWidth={2} aria-hidden="true" />;
}

function NotebookSkeleton() {
  return (
    <div className="ui-page notebook-page" aria-busy="true" aria-live="polite">
      <div className="notebook-head">
        <div>
          <span className="sk" style={{ width: 170, height: 12 }} />
          <span className="sk" style={{ width: 240, height: 42, marginTop: 14, borderRadius: 12 }} />
        </div>
      </div>
      <div className="notebook-list">
        {[0, 1, 2].map((i) => (
          <span key={i} className="sk" style={{ height: 170, borderRadius: 20 }} />
        ))}
      </div>
    </div>
  );
}

export default function NotebookPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const {
    ready,
    books,
    annotations,
    selectionAnnotations,
    vocabulary,
    saveSelectionAnnotation,
    removeSelectionAnnotation,
    addAnnotation,
    removeAnnotation,
  } = useApp();
  const [view, setView] = useState<'annotations' | 'vocabulary'>(() =>
    new URLSearchParams(location.search).get('tab') === 'vocabulary' ? 'vocabulary' : 'annotations',
  );

  const [query, setQuery] = useState('');
  const [type, setType] = useState<NotebookFilterType>('all');
  const [bookFilter, setBookFilter] = useState('');
  const [colorFilter, setColorFilter] = useState<SelectionHighlightColor | ''>('');
  const [sort, setSort] = useState<NotebookSort>('recent');

  const [editing, setEditing] = useState<NotebookItem | null>(null);
  const [editColor, setEditColor] = useState<SelectionHighlightColor>('yellow');
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<NotebookItem | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [exporting, setExporting] = useState<'md' | 'csv' | null>(null);

  const items = useMemo(
    () => buildNotebookItems(books, annotations, selectionAnnotations),
    [books, annotations, selectionAnnotations],
  );
  const counts = useMemo(() => countNotebookItems(items), [items]);
  const filtered = useMemo(
    () => filterNotebookItems(items, { type, bookId: bookFilter, query, color: colorFilter, sort }),
    [items, type, bookFilter, query, colorFilter, sort],
  );
  const bookChoices = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const item of items) {
      const existing = map.get(item.bookId);
      if (existing) existing.count += 1;
      else map.set(item.bookId, { id: item.bookId, title: item.bookTitle, count: 1 });
    }
    return [...map.values()].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  }, [items]);

  const clearFilters = useCallback(() => {
    setQuery('');
    setType('all');
    setBookFilter('');
    setColorFilter('');
    setSort('recent');
  }, []);

  const handleLocate = useCallback(
    (item: NotebookItem) => {
      if (!item.bookExists) {
        toast.error('原书已删除，无法定位到原文。');
        return;
      }
      const params = new URLSearchParams({
        chapter: String(item.chapterIndex),
        block: String(item.blockId),
      });
      if (item.kind === 'selection') params.set('ann', item.id);
      navigate(`/read/${encodeURIComponent(item.bookId)}?${params.toString()}`);
    },
    [navigate, toast],
  );

  const openEditor = useCallback((item: NotebookItem) => {
    setEditing(item);
    setEditColor(item.kind === 'selection' ? item.color : 'yellow');
    setEditNote(item.note ?? '');
  }, []);

  const closeEditor = useCallback(() => {
    if (saving) return;
    setEditing(null);
  }, [saving]);

  const handleSaveEdit = useCallback(async () => {
    if (!editing || saving) return;
    setSaving(true);
    try {
      if (editing.kind === 'selection') {
        const updated = patchSelectionAnnotation(editing.annotation, {
          color: editColor,
          note: editNote.trim() ? editNote : null,
        });
        await saveSelectionAnnotation(updated);
        toast.success('选区标注已更新', { title: '已保存' });
      } else if (editing.legacyType === 'note') {
        const note = editNote.trim();
        if (!note) {
          toast.error('整段笔记内容不能为空。');
          return;
        }
        await addAnnotation({ ...editing.annotation, note });
        toast.success('整段笔记已更新', { title: '已保存' });
      }
      setEditing(null);
    } catch (err) {
      toast.error(errorMessage(err), { title: '保存失败' });
    } finally {
      setSaving(false);
    }
  }, [addAnnotation, editColor, editNote, editing, saveSelectionAnnotation, saving, toast]);

  const confirmDelete = useCallback(async () => {
    if (!deleting || deletingBusy) return;
    setDeletingBusy(true);
    try {
      if (deleting.kind === 'selection') await removeSelectionAnnotation(deleting.id);
      else await removeAnnotation(deleting.id);
      toast.info(`已删除${deleting.label}`);
      if (editing?.key === deleting.key) setEditing(null);
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err), { title: '删除失败' });
    } finally {
      setDeletingBusy(false);
    }
  }, [deleting, deletingBusy, editing, removeAnnotation, removeSelectionAnnotation, toast]);

  const handleExport = useCallback(
    async (format: 'md' | 'csv') => {
      if (exporting) return;
      setExporting(format);
      try {
        const text = format === 'md' ? buildNotesMarkdown(filtered) : buildNotesCsv(filtered);
        const blob = new Blob([text], {
          type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/csv;charset=utf-8',
        });
        const filename = `${notesExportStem()}.${format}`;
        const result = await downloadBlob(blob, filename);
        if (result === 'cancelled') {
          toast.info(`已取消导出 ${filename}。`, { title: '导出已取消' });
        } else if (result === 'shared') {
          toast.success(`已通过系统分享导出 ${filename}（${filtered.length} 条）。`, { title: '笔记已导出' });
        } else {
          toast.success(`已开始下载 ${filename}（${filtered.length} 条，Markdown/CSV 为纯文本）。`, { title: '笔记已导出' });
        }
      } catch (err) {
        toast.error(errorMessage(err), { title: '导出失败' });
      } finally {
        setExporting(null);
      }
    },
    [exporting, filtered, toast],
  );

  useEffect(() => {
    if (new URLSearchParams(location.search).get('tab') === 'vocabulary') setView('vocabulary');
  }, [location.search]);

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || editing || deleting) return;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [editing, deleting]);

  if (!ready) return <NotebookSkeleton />;

  const hasActiveFilter = type !== 'all' || bookFilter !== '' || query.trim() !== '' || colorFilter !== '' || sort !== 'recent';

  if (view === 'vocabulary') {
    return (
      <div className="ui-page notebook-page" data-notebook-page data-notebook-view="vocabulary">
        <header className="notebook-head">
          <div className="notebook-head-text">
            <p className="eyebrow">READ I.N.G · NOTEBOOK</p>
            <h1>标注中心</h1>
            <p className="notebook-head-sub">
              统一管理标注与生词：选区高亮、整段笔记、书签；离线收藏生词、调整复习状态并导出，全部保存于本机。
            </p>
          </div>
        </header>
        <div className="notebook-view-tabs" role="tablist" aria-label="标注中心视图">
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="notebook-view-tab"
            onClick={() => setView('annotations')}
            data-testid="notebook-tab-annotations"
          >
            <NotebookPen size={15} strokeWidth={1.9} aria-hidden="true" />
            标注
            <span>{items.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected
            className="notebook-view-tab is-active"
            onClick={() => setView('vocabulary')}
            data-testid="notebook-tab-vocabulary"
          >
            <BookOpen size={15} strokeWidth={1.9} aria-hidden="true" />
            生词本
            <span>{vocabulary.length}</span>
          </button>
        </div>
        <VocabularyPanel />
      </div>
    );
  }

  return (
    <div className="ui-page notebook-page" data-notebook-page data-notebook-view="annotations">
      <header className="notebook-head">
        <div className="notebook-head-text">
          <p className="eyebrow">READ I.N.G · NOTEBOOK</p>
          <h1>标注中心</h1>
          <p className="notebook-head-sub">
            统一查阅选区高亮、整段笔记、整段划线与书签；筛选、定位原文、编辑或删除，全部保存于本机。
          </p>
        </div>
        <div className="notebook-head-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleExport('md')}
            disabled={exporting !== null}
            data-testid="notes-export-md"
            title="导出当前筛选结果为可读 Markdown"
          >
            {exporting === 'md' ? <Loader2 className="spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
            {exporting === 'md' ? '正在导出…' : '导出 Markdown'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleExport('csv')}
            disabled={exporting !== null}
            data-testid="notes-export-csv"
            title="导出当前筛选结果为逗号分隔 CSV（UTF-8 BOM）"
          >
            {exporting === 'csv' ? <Loader2 className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            {exporting === 'csv' ? '正在导出…' : '导出 CSV'}
          </button>
        </div>
      </header>

      <div className="notebook-view-tabs" role="tablist" aria-label="标注中心视图">
        <button
          type="button"
          role="tab"
          aria-selected
          className="notebook-view-tab is-active"
          onClick={() => setView('annotations')}
          data-testid="notebook-tab-annotations"
        >
          <NotebookPen size={15} strokeWidth={1.9} aria-hidden="true" />
          标注
          <span>{items.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={false}
          className="notebook-view-tab"
          onClick={() => setView('vocabulary')}
          data-testid="notebook-tab-vocabulary"
        >
          <BookOpen size={15} strokeWidth={1.9} aria-hidden="true" />
          生词本
          <span>{vocabulary.length}</span>
        </button>
      </div>

      <section className="notebook-stats" aria-label="标注统计">
        {NOTEBOOK_TYPE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={clsx('notebook-stat', type === option.id && 'is-active', `notebook-stat--${option.id}`)}
            onClick={() => setType(option.id)}
            aria-pressed={type === option.id}
            data-testid={`notebook-stat-${option.id}`}
          >
            <span className="notebook-stat-label">{option.label}</span>
            <strong className="notebook-stat-value">{counts[option.id]}</strong>
          </button>
        ))}
      </section>

      <section className="panel notebook-toolbar" aria-label="筛选标注">
        <div className="notebook-toolbar-main">
          <label className="notebook-search">
            <Search size={17} strokeWidth={1.9} aria-hidden="true" />
            <input
              type="search"
              className="input"
              placeholder="搜索书名、章节、摘录、笔记…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-testid="notebook-search"
              aria-label="搜索标注"
            />
            {query ? (
              <button
                type="button"
                className="notebook-search-clear"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <div className="select-wrap notebook-select">
            <select
              className="select"
              value={bookFilter}
              onChange={(event) => setBookFilter(event.target.value)}
              data-testid="notebook-book-filter"
              aria-label="按书籍筛选"
            >
              <option value="">全部书籍</option>
              {bookChoices.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.title}（{book.count}）
                </option>
              ))}
            </select>
            <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="select-wrap notebook-select notebook-select--sort">
            <select
              className="select"
              value={sort}
              onChange={(event) => setSort(event.target.value as NotebookSort)}
              data-testid="notebook-sort"
              aria-label="排序方式"
            >
              <option value="recent">最近更新</option>
              <option value="created">创建时间</option>
              <option value="book">按书籍与章节</option>
            </select>
            <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          </div>
        </div>
        <div className="notebook-toolbar-sub">
          <div className="notebook-type-tabs" role="tablist" aria-label="按类型筛选">
            {NOTEBOOK_TYPE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={type === option.id}
                className={clsx('notebook-type-tab', type === option.id && 'is-active')}
                onClick={() => setType(option.id)}
                data-testid={`notebook-type-${option.id}`}
              >
                {option.label}
                <span>{counts[option.id]}</span>
              </button>
            ))}
          </div>
          <div className="notebook-color-filter" role="group" aria-label="按高亮颜色筛选">
            <button
              type="button"
              className={clsx('notebook-color-chip', colorFilter === '' && 'is-active')}
              onClick={() => setColorFilter('')}
              aria-pressed={colorFilter === ''}
              data-testid="notebook-color-all"
            >
              全部颜色
            </button>
            {SELECTION_COLOR_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={clsx('notebook-color-chip notebook-color-chip--swatch', colorFilter === option.id && 'is-active')}
                onClick={() => setColorFilter(colorFilter === option.id ? '' : option.id)}
                aria-pressed={colorFilter === option.id}
                aria-label={`${option.label}高亮`}
                title={option.label}
                data-testid={`notebook-color-${option.id}`}
              >
                <span className="notebook-swatch" style={{ background: option.hex }} aria-hidden="true" />
                <span className="notebook-color-name">{option.label}</span>
              </button>
            ))}
          </div>
          {hasActiveFilter ? (
            <button type="button" className="btn btn-ghost btn-sm notebook-clear" onClick={clearFilters}>
              <X size={14} aria-hidden="true" />
              清除筛选
            </button>
          ) : null}
        </div>
      </section>

      <div className="notebook-result-bar" aria-live="polite">
        <span>
          显示 <strong>{filtered.length}</strong> / {items.length} 条标注
        </span>
        {colorFilter ? (
          <span className="notebook-result-hint">颜色筛选仅匹配选区标注（{NOTEBOOK_COLOR_LABELS[colorFilter]}）</span>
        ) : null}
      </div>

      {items.length === 0 ? (
        <section className="panel notebook-empty" data-notebook-empty>
          <span className="notebook-empty-icon" aria-hidden="true">
            <NotebookPen size={28} strokeWidth={1.6} />
          </span>
          <h2>还没有标注</h2>
          <p>在阅读器中拖选任意文本即可高亮或写笔记；也可以使用段落操作添加整段划线、笔记与书签。</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
            去书库选一本
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </section>
      ) : filtered.length === 0 ? (
        <section className="panel notebook-empty" data-notebook-empty>
          <span className="notebook-empty-icon" aria-hidden="true">
            <Search size={28} strokeWidth={1.6} />
          </span>
          <h2>没有符合条件的标注</h2>
          <p>换一个关键词、书籍或颜色试试，或清除全部筛选。</p>
          <button type="button" className="btn btn-secondary" onClick={clearFilters}>
            清除筛选
          </button>
        </section>
      ) : (
        <section className="notebook-list" aria-label="标注列表">
          {filtered.map((item) => {
            const canEdit = item.kind === 'selection' || (item.kind === 'legacy' && item.legacyType === 'note');
            const colorLabel = item.kind === 'selection' ? NOTEBOOK_COLOR_LABELS[item.color] : '';
            return (
              <article
                key={item.key}
                className={clsx(
                  'notebook-card',
                  item.kind === 'selection' ? `notebook-card--selection notebook-card--${item.color}` : `notebook-card--${item.filterType}`,
                )}
                data-notebook-card
                data-item-kind={item.kind}
                data-item-id={item.id}
                data-filter-type={item.filterType}
                data-book-id={item.bookId}
                data-color={item.kind === 'selection' ? item.color : ''}
              >
                <header className="notebook-card-head">
                  <span className={clsx('notebook-type-badge', item.kind === 'selection' ? `is-${item.color}` : `is-${item.filterType}`)}>
                    <ItemIcon item={item} />
                    {item.label}
                    {colorLabel ? <span className="notebook-type-color">{colorLabel}</span> : null}
                  </span>
                  <span className="notebook-card-book" title={item.bookAuthor ? `${item.bookTitle} · ${item.bookAuthor}` : item.bookTitle}>
                    《{item.bookTitle}》
                    <span className="notebook-card-dot" aria-hidden="true" />
                    第 {item.chapterIndex + 1} 章 · {item.chapterTitle}
                  </span>
                  <time className="notebook-card-time" title={formatDateTime(item.updatedAt || item.createdAt)}>
                    {relativeTime(item.updatedAt || item.createdAt)}
                  </time>
                </header>

                {item.kind === 'selection' && (item.contextBefore || item.contextAfter) ? (
                  <p className="notebook-context">
                    <span>…{item.contextBefore}</span>
                    <mark className={`is-${item.color}`}>{item.quote.replace(/\s+/g, ' ')}</mark>
                    <span>{item.contextAfter}…</span>
                  </p>
                ) : (
                  <blockquote className="notebook-quote">{item.quote || '（无摘录）'}</blockquote>
                )}

                {item.note ? (
                  <div className="notebook-note">
                    <MessageSquare size={15} strokeWidth={1.9} aria-hidden="true" />
                    <p>{item.note}</p>
                  </div>
                ) : null}

                <footer className="notebook-card-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleLocate(item)}
                    disabled={!item.bookExists}
                    data-notebook-locate
                    title={item.bookExists ? '打开阅读器并定位到原文段落' : '原书已删除'}
                  >
                    <ArrowRight size={14} aria-hidden="true" />
                    定位原文
                  </button>
                  {canEdit ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openEditor(item)}
                      data-notebook-edit
                    >
                      <Pencil size={14} aria-hidden="true" />
                      编辑
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm notebook-delete"
                    onClick={() => setDeleting(item)}
                    data-notebook-delete
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    删除
                  </button>
                </footer>
              </article>
            );
          })}
        </section>
      )}

      <Modal
        open={!!editing}
        title={editing?.kind === 'selection' ? '编辑选区标注' : '编辑整段笔记'}
        description={
          editing?.kind === 'selection'
            ? `《${editing.bookTitle}》· 第 ${editing.chapterIndex + 1} 章 · ${editing.chapterTitle}`
            : editing
              ? `《${editing.bookTitle}》· 第 ${editing.chapterIndex + 1} 章 · ${editing.chapterTitle}`
              : undefined
        }
        size="md"
        className="notebook-edit-modal"
        onClose={closeEditor}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeEditor} disabled={saving}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSaveEdit()}
              disabled={saving}
              aria-busy={saving || undefined}
              data-testid="notebook-edit-save"
            >
              {saving ? <Loader2 className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
              {saving ? '正在保存…' : '保存修改'}
            </button>
          </>
        }
      >
        {editing ? (
          <div className="notebook-editor">
            {editing.kind === 'selection' ? (
              <div className="notebook-editor-field">
                <span className="notebook-editor-label">高亮颜色</span>
                <div className="notebook-color-options" role="radiogroup" aria-label="高亮颜色">
                  {SELECTION_COLOR_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={editColor === option.id}
                      className={clsx('notebook-color-option', editColor === option.id && 'is-active')}
                      onClick={() => setEditColor(option.id)}
                      data-edit-color={option.id}
                      data-testid={`notebook-edit-color-${option.id}`}
                    >
                      <span className="notebook-swatch notebook-swatch--lg" style={{ background: option.hex }} aria-hidden="true" />
                      {option.label}
                      {editColor === option.id ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                    </button>
                  ))}
                </div>
                <div className="notebook-editor-quote">
                  <span>摘录</span>
                  <blockquote>{editing.quote}</blockquote>
                </div>
              </div>
            ) : (
              <div className="notebook-editor-quote">
                <span>段落摘录</span>
                <blockquote>{editing.quote}</blockquote>
              </div>
            )}
            <label className="notebook-editor-field">
              <span className="notebook-editor-label">
                {editing.kind === 'selection' ? '笔记（可留空；仅保存在本机）' : '整段笔记'}
              </span>
              <textarea
                className="input notebook-textarea"
                rows={5}
                maxLength={4000}
                value={editNote}
                onChange={(event) => setEditNote(event.target.value)}
                placeholder={editing.kind === 'selection' ? '写下这一段给你的想法…' : '写下整段笔记…'}
                data-testid="notebook-note-input"
              />
              <span className="notebook-editor-count">{editNote.length} / 4000</span>
            </label>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={deleting ? `删除${deleting.label}？` : '删除标注？'}
        description={
          deleting ? (
            <>
              将删除《{deleting.bookTitle}》第 {deleting.chapterIndex + 1} 章中的这条{deleting.label}
              {deleting.note ? '及其笔记' : ''}，“{deleting.quote.replace(/\s+/g, ' ').slice(0, 48)}”
              {deleting.quote.length > 48 ? '…' : ''}。此操作不可撤销。
            </>
          ) : undefined
        }
        confirmLabel="确认删除"
        loading={deletingBusy}
        tone="danger"
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deletingBusy) setDeleting(null);
        }}
      />
    </div>
  );
}
