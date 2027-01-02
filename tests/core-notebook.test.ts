import { describe, expect, it } from 'vitest';
import type { Annotation, Book, SelectionAnnotation } from '../src/types';
import {
  buildNotebookItems,
  buildNotesCsv,
  buildNotesMarkdown,
  countNotebookItems,
  filterNotebookItems,
  notesExportStem,
  sortNotebookItems,
} from '../src/lib/notebook';

function book(id: string, title: string, chapterTitles = ['第一章 起', '第二章 承']): Book {
  return {
    id,
    title,
    author: '作者甲',
    description: '',
    language: 'zh',
    format: 'epub',
    coverStyle: 0,
    totalWords: 20,
    addedAt: 1,
    chapters: chapterTitles.map((t, i) => ({
      id: `c-${i}`,
      title: t,
      wordCount: 10,
      blocks: [{ id: 0, type: 'paragraph', html: `<p>${t}正文内容</p>`, text: `${t}正文内容`, words: 5, wordStart: 0, wordEnd: 5 }],
    })),
  };
}

function selection(overrides: Partial<SelectionAnnotation> = {}): SelectionAnnotation {
  return {
    id: 'sel-1',
    bookId: 'b1',
    chapterIndex: 0,
    ranges: [{ blockId: 0, start: 2, end: 4 }],
    quote: '选区原文',
    contextBefore: '前文',
    contextAfter: '后文',
    color: 'yellow',
    note: '选区笔记',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function annotation(overrides: Partial<Annotation> = {}): Annotation {
  return {
    id: 'ann-1',
    bookId: 'b1',
    chapterIndex: 0,
    blockId: 0,
    type: 'note',
    text: '整段摘录',
    note: '整段笔记',
    createdAt: 1500,
    ...overrides,
  };
}

describe('notebook · 标注中心数据与可读导出', () => {
  const books = [book('b1', '书一'), book('b2', '书二', ['唯一章'])];
  const selections = [
    selection(),
    selection({ id: 'sel-2', bookId: 'b2', chapterIndex: 0, color: 'pink', quote: '第二本选区', note: undefined, updatedAt: 3000, createdAt: 2500 }),
  ];
  const annotations = [
    annotation(),
    annotation({ id: 'ann-2', bookId: 'b2', type: 'highlight', text: '整段高亮', note: undefined, chapterIndex: 0 }),
    annotation({ id: 'ann-3', bookId: 'b1', type: 'bookmark', text: '书签摘录', note: undefined, chapterIndex: 1 }),
    annotation({ id: 'ann-orphan', bookId: 'missing', type: 'bookmark', text: '孤立书签', note: undefined }),
  ];

  it('合并选区标注与旧整段标注/书签，未知书籍仍可显示但标记 bookExists=false', () => {
    const items = buildNotebookItems(books, annotations, selections);
    expect(items).toHaveLength(6);
    const ids = items.map((i) => i.key).sort();
    expect(ids).toEqual(['legacy:ann-1', 'legacy:ann-2', 'legacy:ann-3', 'legacy:ann-orphan', 'selection:sel-1', 'selection:sel-2']);
    const sel = items.find((i) => i.id === 'sel-1')!;
    expect(sel).toMatchObject({
      kind: 'selection',
      bookTitle: '书一',
      chapterTitle: '第一章 起',
      label: '选区标注',
      color: 'yellow',
      blockId: 0,
      filterType: 'selection',
    });
    const bookmark = items.find((i) => i.id === 'ann-3')!;
    expect(bookmark).toMatchObject({ filterType: 'bookmark', chapterTitle: '第二章 承', quote: '书签摘录', blockId: 0 });
    const orphan = items.find((i) => i.id === 'ann-orphan')!;
    expect(orphan.bookExists).toBe(false);
    expect(orphan.bookTitle).toContain('未知书籍');
    expect(orphan.chapterTitle).toBe('第 1 章');
  });

  it('标注中心按稳定字段键折叠旧重复数据，并保留最早主记录', () => {
    const older = selection({ id: 'sel-old', createdAt: 100, updatedAt: 100 });
    const newer = selection({ id: 'sel-new', createdAt: 200, updatedAt: 200, color: 'pink', note: undefined });
    const items = buildNotebookItems(books, [], [newer, older]);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('sel-old');
    expect(items[0].blockId).toBe(0);
  });

  it('按类型、书籍、关键词、颜色筛选，并支持排序', () => {
    const items = buildNotebookItems(books, annotations, selections);
    expect(countNotebookItems(items)).toEqual({ all: 6, selection: 2, 'legacy-highlight': 1, 'legacy-note': 1, bookmark: 2 });
    expect(filterNotebookItems(items, { type: 'selection' }).map((i) => i.id).sort()).toEqual(['sel-1', 'sel-2']);
    expect(filterNotebookItems(items, { type: 'bookmark' }).map((i) => i.id).sort()).toEqual(['ann-3', 'ann-orphan']);
    expect(filterNotebookItems(items, { bookId: 'b2' }).map((i) => i.id).sort()).toEqual(['ann-2', 'sel-2']);
    expect(filterNotebookItems(items, { query: '整段笔记' }).map((i) => i.id)).toEqual(['ann-1']);
    expect(filterNotebookItems(items, { query: '书二 第二本' }).map((i) => i.id)).toEqual(['sel-2']);
    expect(filterNotebookItems(items, { color: 'pink' }).map((i) => i.id)).toEqual(['sel-2']);
    expect(filterNotebookItems(items, { color: 'yellow', type: 'legacy-note' })).toEqual([]);
    const recent = filterNotebookItems(items, { sort: 'recent' }).map((i) => i.id);
    expect(recent.slice(0, 2)).toEqual(['sel-2', 'sel-1']);
    const byBook = filterNotebookItems(items, { sort: 'book' }).map((i) => i.id);
    expect(byBook.slice(0, 2).sort()).toEqual(['ann-2', 'sel-2']);
    expect(byBook.slice(2).filter((id) => id !== 'ann-orphan')).toEqual(['sel-1', 'ann-1', 'ann-3']);
    expect(byBook[byBook.length - 1]).toBe('ann-orphan');
    const created = sortNotebookItems(items, 'created').map((i) => i.createdAt);
    expect(created).toEqual([...created].sort((a, b) => b - a));
  });

  it('Markdown 导出按书/章分组，包含摘录、笔记、颜色与上下文，纯文本保留潜在 HTML 字样', () => {
    const items = buildNotebookItems(books, annotations, selections);
    const md = buildNotesMarkdown(items, new Date('2026-12-30T00:00:00.000Z'));
    expect(md).toContain('# Read I.N.G 高亮与笔记');
    expect(md).toContain('## 《书一》 — 作者甲');
    expect(md).toContain('### 第 1 章 · 第一章 起');
    expect(md).toContain('#### 选区标注 · 琥珀黄');
    expect(md).toContain('> 选区原文');
    expect(md).toContain('**笔记：**');
    expect(md).toContain('> 上下文：…前文【选区原文】后文…');
    expect(md).toContain('#### 书签');
    expect(md).toContain('> 书签摘录');
    expect(md).toContain('《未知书籍（已删除）》');
    expect(buildNotesMarkdown([], new Date('2026-12-30T00:00:00.000Z'))).toContain('当前筛选条件下没有标注');
  });

  it('Markdown 不把 HTML 作为标签输出为可执行结构（只输出文本）', () => {
    const item = selection({ quote: '<img src=x onerror=alert(1)>', note: '<script>alert(1)</script>' });
    const md = buildNotesMarkdown(buildNotebookItems(books, [], [item]));
    expect(md).toContain('> <img src=x onerror=alert(1)>');
    expect(md).toContain('<script>alert(1)</script>');
    expect(md).not.toContain('<script src=');
  });

  it('CSV 导出含 UTF-8 BOM、完整表头、所有类型，并正确转义引号/逗号/换行与公式前缀', () => {
    const items = buildNotebookItems(books, annotations, [
      selection({
        quote: '带"引号"和,逗号\n以及换行',
        note: '=SUM(A1:A2)',
        contextBefore: '前"文,',
        contextAfter: '后文',
      }),
    ]);
    const csv = buildNotesCsv(items);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe(
      '书籍,作者,书籍格式,章节序号,章节标题,类型,颜色,摘录,笔记,上下文前,上下文后,创建时间,更新时间,标注ID,定位段落',
    );
    expect(csv).toContain('"带""引号""和,逗号\n以及换行"');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('选区标注,琥珀黄');
    expect(csv).toContain('整段笔记');
    expect(csv).toContain('书签');
  });

  it('导出文件名主干带日期时间且格式稳定', () => {
    expect(notesExportStem(new Date(2026, 0, 2, 3, 4))).toBe('read-ing-notes-20260102-0304');
  });
});
