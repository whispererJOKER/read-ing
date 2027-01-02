import type {
  Annotation,
  AnnotationType,
  Book,
  SelectionAnnotation,
  SelectionHighlightColor,
} from '../types';
import { SELECTION_COLOR_OPTIONS, selectionFieldKey } from './selection';

export type NotebookFilterType = 'all' | 'selection' | 'legacy-highlight' | 'legacy-note' | 'bookmark';
export type NotebookSort = 'recent' | 'created' | 'book';

export interface NotebookSelectionItem {
  kind: 'selection';
  key: string;
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: Book['format'] | '';
  bookExists: boolean;
  chapterIndex: number;
  chapterTitle: string;
  filterType: 'selection';
  label: string;
  color: SelectionHighlightColor;
  quote: string;
  note?: string;
  contextBefore: string;
  contextAfter: string;
  createdAt: number;
  updatedAt: number;
  blockId: number;
  annotation: SelectionAnnotation;
}

export interface NotebookLegacyItem {
  kind: 'legacy';
  key: string;
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: Book['format'] | '';
  bookExists: boolean;
  chapterIndex: number;
  chapterTitle: string;
  filterType: Exclude<NotebookFilterType, 'all' | 'selection'>;
  label: string;
  legacyType: AnnotationType;
  quote: string;
  note?: string;
  contextBefore: '';
  contextAfter: '';
  createdAt: number;
  updatedAt: number;
  blockId: number;
  annotation: Annotation;
}

export type NotebookItem = NotebookSelectionItem | NotebookLegacyItem;

export interface NotebookFilterOptions {
  type?: NotebookFilterType;
  bookId?: string;
  query?: string;
  color?: SelectionHighlightColor | '';
  sort?: NotebookSort;
}

export const NOTEBOOK_TYPE_OPTIONS: Array<{ id: NotebookFilterType; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'selection', label: '选区标注' },
  { id: 'legacy-highlight', label: '整段高亮' },
  { id: 'legacy-note', label: '整段笔记' },
  { id: 'bookmark', label: '书签' },
];

export const NOTEBOOK_COLOR_LABELS: Record<SelectionHighlightColor, string> = Object.fromEntries(
  SELECTION_COLOR_OPTIONS.map((item) => [item.id, item.label]),
) as Record<SelectionHighlightColor, string>;

const LEGACY_LABELS: Record<AnnotationType, string> = {
  highlight: '整段高亮',
  note: '整段笔记',
  bookmark: '书签',
};

function legacyFilterType(type: AnnotationType): NotebookLegacyItem['filterType'] {
  if (type === 'highlight') return 'legacy-highlight';
  if (type === 'note') return 'legacy-note';
  return 'bookmark';
}

export function buildNotebookItems(
  books: Book[],
  annotations: Annotation[],
  selectionAnnotations: SelectionAnnotation[],
): NotebookItem[] {
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const chapterTitleOf = (bookId: string, chapterIndex: number): { title: string; book?: Book } => {
    const book = bookMap.get(bookId);
    if (!book) return { title: `第 ${chapterIndex + 1} 章` };
    const chapter = book.chapters[chapterIndex];
    return {
      title: chapter?.title || `第 ${chapterIndex + 1} 章`,
      book,
    };
  };
  const items: NotebookItem[] = [];
  // 旧备份可能含重复记录。按字段键稳定选择最早创建、同时间按 id 排序的主记录，
  // 这样中心只显示一次且定位链接始终指向同一条记录。
  const uniqueSelections = new Map<string, SelectionAnnotation>();
  for (const annotation of selectionAnnotations) {
    const key = selectionFieldKey(annotation.bookId, annotation.chapterIndex, annotation.ranges, annotation.quote);
    const previous = uniqueSelections.get(key);
    if (!previous || annotation.createdAt < previous.createdAt || (annotation.createdAt === previous.createdAt && annotation.id < previous.id)) {
      uniqueSelections.set(key, annotation);
    }
  }
  for (const annotation of uniqueSelections.values()) {
    const { title, book } = chapterTitleOf(annotation.bookId, annotation.chapterIndex);
    const firstBlock = annotation.ranges[0]?.blockId ?? 0;
    items.push({
      kind: 'selection',
      key: `selection:${annotation.id}`,
      id: annotation.id,
      bookId: annotation.bookId,
      bookTitle: book?.title ?? '未知书籍（已删除）',
      bookAuthor: book?.author ?? '',
      bookFormat: book?.format ?? '',
      bookExists: !!book,
      chapterIndex: annotation.chapterIndex,
      chapterTitle: title,
      filterType: 'selection',
      label: '选区标注',
      color: annotation.color,
      quote: annotation.quote,
      note: annotation.note,
      contextBefore: annotation.contextBefore,
      contextAfter: annotation.contextAfter,
      createdAt: annotation.createdAt,
      updatedAt: annotation.updatedAt,
      blockId: firstBlock,
      annotation,
    });
  }
  for (const annotation of annotations) {
    const { title, book } = chapterTitleOf(annotation.bookId, annotation.chapterIndex);
    const filterType = legacyFilterType(annotation.type);
    items.push({
      kind: 'legacy',
      key: `legacy:${annotation.id}`,
      id: annotation.id,
      bookId: annotation.bookId,
      bookTitle: book?.title ?? '未知书籍（已删除）',
      bookAuthor: book?.author ?? '',
      bookFormat: book?.format ?? '',
      bookExists: !!book,
      chapterIndex: annotation.chapterIndex,
      chapterTitle: title,
      filterType,
      label: LEGACY_LABELS[annotation.type],
      legacyType: annotation.type,
      quote: annotation.text,
      note: annotation.note,
      contextBefore: '',
      contextAfter: '',
      createdAt: annotation.createdAt,
      updatedAt: annotation.createdAt,
      blockId: annotation.blockId,
      annotation,
    });
  }
  return items;
}

export function notebookItemMatches(item: NotebookItem, options: NotebookFilterOptions): boolean {
  const { type = 'all', bookId = '', query = '', color = '' } = options;
  if (type !== 'all' && item.filterType !== type) return false;
  if (bookId && item.bookId !== bookId) return false;
  if (color) {
    if (item.kind !== 'selection' || item.color !== color) return false;
  }
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length > 0) {
    const haystack = [
      item.bookTitle,
      item.bookAuthor,
      item.chapterTitle,
      item.label,
      item.quote,
      item.note ?? '',
      item.contextBefore,
      item.contextAfter,
    ]
      .join('\n')
      .toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) return false;
  }
  return true;
}

export function sortNotebookItems(items: NotebookItem[], sort: NotebookSort = 'recent'): NotebookItem[] {
  const arr = items.slice();
  if (sort === 'book') {
    arr.sort(
      (a, b) =>
        a.bookTitle.localeCompare(b.bookTitle, 'zh-CN') ||
        a.chapterIndex - b.chapterIndex ||
        a.blockId - b.blockId ||
        a.createdAt - b.createdAt,
    );
  } else if (sort === 'created') {
    arr.sort((a, b) => b.createdAt - a.createdAt || b.key.localeCompare(a.key));
  } else {
    arr.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || b.key.localeCompare(a.key));
  }
  return arr;
}

export function filterNotebookItems(items: NotebookItem[], options: NotebookFilterOptions = {}): NotebookItem[] {
  return sortNotebookItems(
    items.filter((item) => notebookItemMatches(item, options)),
    options.sort ?? 'recent',
  );
}

export function countNotebookItems(items: NotebookItem[]): Record<NotebookFilterType, number> {
  const counts: Record<NotebookFilterType, number> = {
    all: items.length,
    selection: 0,
    'legacy-highlight': 0,
    'legacy-note': 0,
    bookmark: 0,
  };
  for (const item of items) counts[item.filterType] += 1;
  return counts;
}

function formatTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  return new Date(ts).toISOString();
}

function displayTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function quoteLines(text: string, prefix: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.map((line) => `${prefix}${line}`);
}

export function notesExportStem(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `read-ing-notes-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function buildNotesMarkdown(items: NotebookItem[], now = new Date()): string {
  const lines: string[] = ['# Read I.N.G 高亮与笔记', '', `导出时间：${now.toISOString()}`, `条目数：${items.length}`, ''];
  if (items.length === 0) {
    lines.push('_当前筛选条件下没有标注。_', '');
    return lines.join('\n');
  }
  const sorted = sortNotebookItems(items, 'book');
  let currentBookId = '';
  let currentChapter = -1;
  for (const item of sorted) {
    if (item.bookId !== currentBookId) {
      currentBookId = item.bookId;
      currentChapter = -1;
      lines.push(`## 《${item.bookTitle}》${item.bookAuthor ? ` — ${item.bookAuthor}` : ''}`, '');
    }
    if (item.chapterIndex !== currentChapter) {
      currentChapter = item.chapterIndex;
      lines.push(`### 第 ${item.chapterIndex + 1} 章 · ${item.chapterTitle}`, '');
    }
    const colorLabel = item.kind === 'selection' ? ` · ${NOTEBOOK_COLOR_LABELS[item.color]}` : '';
    lines.push(`#### ${item.label}${colorLabel} · ${displayTime(item.updatedAt || item.createdAt)}`, '');
    if (item.contextBefore || item.contextAfter) {
      lines.push(`> 上下文：…${item.contextBefore}【${item.quote.replace(/\s+/g, ' ').slice(0, 24)}】${item.contextAfter}…`, '');
    }
    lines.push(...quoteLines(item.quote, '> '), '');
    if (item.note) {
      lines.push('**笔记：**', '', ...item.note.replace(/\r\n?/g, '\n').split('\n'), '');
    }
    lines.push('---', '');
  }
  return lines.join('\n');
}

function csvCell(value: string | number): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildNotesCsv(items: NotebookItem[]): string {
  const header = [
    '书籍',
    '作者',
    '书籍格式',
    '章节序号',
    '章节标题',
    '类型',
    '颜色',
    '摘录',
    '笔记',
    '上下文前',
    '上下文后',
    '创建时间',
    '更新时间',
    '标注ID',
    '定位段落',
  ];
  const rows = sortNotebookItems(items, 'book').map((item) => {
    const cells = [
      item.bookTitle,
      item.bookAuthor,
      item.bookFormat,
      item.chapterIndex + 1,
      item.chapterTitle,
      item.label,
      item.kind === 'selection' ? NOTEBOOK_COLOR_LABELS[item.color] : '',
      item.quote,
      item.note ?? '',
      item.contextBefore,
      item.contextAfter,
      formatTime(item.createdAt),
      formatTime(item.updatedAt),
      item.id,
      item.blockId,
    ];
    return cells.map(csvCell).join(',');
  });
  return `\uFEFF${[header.map(csvCell).join(','), ...rows].join('\r\n')}\r\n`;
}
