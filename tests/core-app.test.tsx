import 'fake-indexeddb/auto';
import { Component, act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  Annotation,
  AIConfig,
  ExportData,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
} from '../src/types';
import { AppProvider, useApp, type AppContextValue } from '../src/store/AppContext';
import {
  DB_NAME,
  closeDB,
  getAllAnnotations,
  getAllBookFiles,
  getAllBooks,
  getAllSelectionAnnotations,
  getAllSessions,
  getAllTranslations,
  getAnnotationsByBook,
  getBook,
  getBookFile,
  getProgress,
  getSelectionAnnotationsByBook,
  getSettings,
  getTranslations,
} from '../src/lib/db';
import { parseBackupZip, type BackupPayload } from '../src/lib/backup';
import { SAMPLE_BOOK_IDS } from '../src/lib/samples';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: AppContextValue | null = null;
function Probe() {
  current = useApp();
  return null;
}
function snapshot(): AppContextValue | null {
  return current;
}

interface Mounted {
  root: Root;
  container: HTMLDivElement;
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mountApp(): Promise<Mounted> {
  current = null;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );
  });
  for (let i = 0; i < 200 && !snapshot()?.ready; i += 1) {
    await flush(5);
  }
  if (!snapshot()?.ready) throw new Error('AppProvider 未在预期时间内 ready');
  return { root, container };
}

async function unmountApp(mounted: Mounted | null): Promise<void> {
  if (!mounted) return;
  await act(async () => {
    mounted.root.unmount();
  });
  mounted.container.remove();
  current = null;
}

function app(): AppContextValue {
  const value = snapshot();
  if (!value) throw new Error('AppProvider 未挂载');
  return value;
}

async function resetDatabase(): Promise<void> {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function demoProgress(bookId: string, totalWords: number): ReadingProgress {
  return {
    bookId,
    chapterIndex: 0,
    anchorBlockId: 1,
    scrollRatio: 0.4,
    chapterWords: { 0: 100 },
    totalWordsRead: 100,
    percent: Math.min(100, (100 / Math.max(1, totalWords)) * 100),
    lastReadAt: Date.now(),
  };
}

function demoSession(id: string, bookId: string, bookTitle: string, overrides: Partial<ReadingSession> = {}): ReadingSession {
  const startedAt = Date.now() - 3_600_000;
  return {
    id,
    bookId,
    bookTitle,
    startedAt,
    endedAt: startedAt + 60_000,
    activeMs: 60_000,
    wordsRead: 300,
    language: 'zh',
    ...overrides,
  };
}

function demoAnnotation(id: string, bookId: string, overrides: Partial<Annotation> = {}): Annotation {
  return {
    id,
    bookId,
    chapterIndex: 0,
    blockId: 0,
    type: 'highlight',
    text: '摘录',
    createdAt: Date.now(),
    ...overrides,
  };
}

function demoTranslation(bookId: string, chapterIndex: number, blockId: number, text: string): TranslationEntry {
  return {
    key: `${bookId}:${chapterIndex}:简体中文:${blockId}`,
    bookId,
    chapterIndex,
    targetLanguage: '简体中文',
    blockId,
    text,
    model: 'mock-model',
    createdAt: Date.now() + blockId,
  };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取 Blob 失败'));
    reader.readAsText(blob);
  });
}

function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('读取 Blob 失败'));
    reader.readAsArrayBuffer(blob);
  });
}

let mounted: Mounted | null = null;
const originalConsoleError = console.error;

beforeEach(async () => {
  // 仅过滤 React 在测试环境下的 act(...) 提示（异步 IndexedDB 状态更新时序导致），不影响真实错误输出
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === 'string' && (first.includes('not wrapped in act') || first.includes('wrapped into act'))) {
      return;
    }
    originalConsoleError(...args);
  };
  await resetDatabase();
});

afterEach(async () => {
  await unmountApp(mounted);
  mounted = null;
  console.error = originalConsoleError;
});

describe('AppContext · 启动与首次 seed', () => {
  it('首次运行写入 3 本示例书并设置 seeded，刷新后不重复写入', async () => {
    mounted = await mountApp();
    const ctx = app();
    expect(ctx.ready).toBe(true);
    expect(ctx.error).toBeUndefined();
    expect(ctx.books.map((b) => b.id)).toEqual([...SAMPLE_BOOK_IDS]);
    expect(ctx.books.every((b) => b.builtin && b.format === 'sample')).toBe(true);
    expect(ctx.progress).toEqual({});
    expect(ctx.sessions).toEqual([]);
    expect(ctx.annotations).toEqual([]);
    expect(ctx.settings.seeded).toBe(true);
    expect(ctx.settings.reader).toEqual({
      theme: 'paper',
      fontFamily: 'serif',
      fontSize: 19,
      lineHeight: 1.9,
      contentWidth: 720,
      layout: 'scroll',
      showTranslations: true,
      fontWeight: 400,
      letterSpacing: 0,
      paragraphSpacing: 1.25,
      firstLineIndent: false,
      textAlign: 'justify',
    });
    expect(ctx.settings.englishLevel).toBe('b1');
    expect(ctx.settings.wordLensEnabled).toBe(true);

    // 已持久化
    expect((await getSettings()).seeded).toBe(true);
    expect(await getAllBooks()).toHaveLength(3);

    // 删除一本示例书后重新挂载（模拟刷新）：不会自动补回
    await ctx.deleteBook('sample-lantern-library');
    await flush();
    expect(app().books.map((b) => b.id)).toEqual(['sample-slow-reading', 'sample-paper-stars']);

    await unmountApp(mounted);
    mounted = await mountApp();
    expect(app().books.map((b) => b.id)).toEqual(['sample-slow-reading', 'sample-paper-stars']);
    expect(app().settings.seeded).toBe(true);
    expect(await getAllBooks()).toHaveLength(2);
  });

  it('restoreSamples 恢复三本示例书并按 addedAt 排序', async () => {
    mounted = await mountApp();
    const ctx = app();
    await ctx.deleteBook('sample-slow-reading');
    await ctx.deleteBook('sample-paper-stars');
    await flush();
    expect(app().books.map((b) => b.id)).toEqual(['sample-lantern-library']);

    await act(async () => {
      await app().restoreSamples();
    });
    await flush();
    const books = app().books;
    expect(books).toHaveLength(3);
    expect(books.map((b) => b.id)).toEqual([...SAMPLE_BOOK_IDS]);
    expect(books[0].addedAt).toBeGreaterThan(books[1].addedAt);
    expect(books[1].addedAt).toBeGreaterThan(books[2].addedAt);
    expect(await getAllBooks()).toHaveLength(3);
    // 恢复示例书不重置 seeded
    expect(app().settings.seeded).toBe(true);
  });
});

describe('AppContext · 导入、touchBook、删除', () => {
  it('importBook 解析并入库 TXT；失败时抛出可读错误且不改动书库', async () => {
    mounted = await mountApp();
    const file = new File(['第一章 清晨\n这是第一段。\n\n这是第二段。\n'], '我的随笔.txt', { type: 'text/plain' });
    let imported: Awaited<ReturnType<AppContextValue['importBook']>> | null = null;
    await act(async () => {
      imported = await app().importBook(file);
    });
    expect(imported).not.toBeNull();
    const book = imported!;
    expect(book.title).toBe('我的随笔');
    expect(book.format).toBe('txt');
    expect(book.chapters[0].title).toBe('第一章 清晨');
    expect(book.chapters[0].blocks.map((b) => b.text)).toEqual(['这是第一段。', '这是第二段。']);
    expect(app().books).toHaveLength(4);
    expect(app().books[0].id).toBe(book.id); // 最新添加排在最前
    expect((await getAllBooks()).some((b) => b.id === book.id)).toBe(true);

    let caught: unknown;
    try {
      await app().importBook(new File(['x'], 'bad.doc', { type: 'application/msword' }));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain('不支持的文件格式');
    expect(app().books).toHaveLength(4);
  });

  it('importPastedText 以 TXT 入库并持久化原文与作者；空正文报错且不改书库', async () => {
    mounted = await mountApp();
    let imported: Awaited<ReturnType<AppContextValue['importPastedText']>> | null = null;
    await act(async () => {
      imported = await app().importPastedText({
        title: '剪贴板摘录',
        author: '匿名',
        text: '第一章 开始\n第一段。\n\n第二段。',
      });
    });
    const book = imported!;
    expect(book.title).toBe('剪贴板摘录');
    expect(book.author).toBe('匿名');
    expect(book.format).toBe('txt');
    expect(book.sourceFileName).toBe('剪贴板摘录.txt');
    expect(book.chapters).toHaveLength(1);
    expect(book.chapters[0].title).toBe('第一章 开始');
    expect(book.chapters[0].blocks.map((b) => b.text)).toEqual(['第一段。', '第二段。']);
    expect(app().books[0].id).toBe(book.id);
    const stored = await getBook(book.id);
    expect(stored?.author).toBe('匿名');
    const file = await getBookFile(book.id);
    expect(file?.fileName).toBe('剪贴板摘录.txt');
    expect(new TextDecoder().decode(file!.data)).toBe('第一章 开始\n第一段。\n\n第二段。');
    expect(file?.sha256).toMatch(/^[0-9a-f]{64}$/);

    await expect(app().importPastedText({ text: '   ' })).rejects.toThrow('请先粘贴正文内容');
    expect(app().books).toHaveLength(4);
  });

  it('touchBook 更新 lastOpenedAt 并置顶；deleteBook 清理进度/标注/译文但保留 sessions', async () => {
    mounted = await mountApp();
    const ctx = app();
    const lantern = ctx.books.find((b) => b.id === 'sample-lantern-library')!;

    await act(async () => {
      await app().touchBook('sample-lantern-library');
    });
    await flush();
    expect(app().books[0].id).toBe('sample-lantern-library');
    expect(app().books[0].lastOpenedAt).toBeGreaterThan(0);
    const persisted = (await getAllBooks()).find((b) => b.id === 'sample-lantern-library');
    expect(persisted?.lastOpenedAt).toBe(app().books[0].lastOpenedAt);

    await act(async () => {
      await app().touchBook('not-exist');
    });

    // 准备关联数据
    await act(async () => {
      await app().saveProgress(demoProgress(lantern.id, lantern.totalWords));
      await app().saveSession(demoSession('s-lantern', lantern.id, lantern.title));
      await app().addAnnotation(demoAnnotation('an-1', lantern.id));
      await app().addAnnotation(demoAnnotation('an-2', 'sample-slow-reading', { type: 'note', note: '笔记' }));
      await app().saveChapterTranslation(demoTranslation(lantern.id, 0, 0, '译文零'));
      await app().saveChapterTranslation(demoTranslation(lantern.id, 0, 1, '译文一'));
    });
    await flush();
    expect(Object.keys(app().progress)).toEqual([lantern.id]);
    expect(app().sessions).toHaveLength(1);
    expect(app().annotations).toHaveLength(2);

    await act(async () => {
      await app().deleteBook(lantern.id);
    });
    await flush();
    expect(app().books.map((b) => b.id)).toEqual(['sample-slow-reading', 'sample-paper-stars']);
    expect(app().progress[lantern.id]).toBeUndefined();
    expect(app().annotations.map((a) => a.id)).toEqual(['an-2']);
    expect(await getProgress(lantern.id)).toBeUndefined();
    expect(await getAnnotationsByBook(lantern.id)).toEqual([]);
    expect(await getTranslations(lantern.id, 0, '简体中文')).toEqual([]);
    // sessions 保留（状态与数据库）
    expect(app().sessions.map((s) => s.id)).toEqual(['s-lantern']);
    expect((await getAllSessions()).map((s) => s.id)).toEqual(['s-lantern']);
  });
});

describe('AppContext · 设置、进度、会话、标注、译文', () => {
  it('updateSettings / saveAIConfig / saveReaderPrefs 深合并并持久化', async () => {
    mounted = await mountApp();
    await act(async () => {
      await app().updateSettings({ dailyGoalMinutes: 45 });
    });
    await flush();
    expect(app().settings.dailyGoalMinutes).toBe(45);
    expect(app().settings.reader.fontSize).toBe(19); // 其它字段保持
    expect((await getSettings()).dailyGoalMinutes).toBe(45);

    const ai: AIConfig = {
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-super-secret-key',
      model: 'gpt-4o-mini',
      targetLanguage: 'English',
      customPrompt: '语气克制',
      temperature: 0.4,
      stream: false,
      enabled: true,
    };
    await act(async () => {
      await app().saveAIConfig(ai);
    });
    await flush();
    expect(app().settings.ai).toEqual(ai);
    expect(app().settings.dailyGoalMinutes).toBe(45);
    expect((await getSettings()).ai.apiKey).toBe('sk-super-secret-key');

    await act(async () => {
      await app().saveReaderPrefs({
        theme: 'dark',
        fontSize: 24,
        fontFamily: 'kai',
        layout: 'page',
        fontWeight: 600,
        letterSpacing: 0.02,
        paragraphSpacing: 1.5,
        firstLineIndent: true,
        textAlign: 'justify',
      });
    });
    await flush();
    const expectedReader = {
      theme: 'dark',
      fontFamily: 'kai',
      fontSize: 24,
      lineHeight: 1.9,
      contentWidth: 720,
      layout: 'page',
      showTranslations: true,
      fontWeight: 600,
      letterSpacing: 0.02,
      paragraphSpacing: 1.5,
      firstLineIndent: true,
      textAlign: 'justify',
    };
    expect(app().settings.reader).toEqual(expectedReader);
    const persistedReader = (await getSettings()).reader;
    expect(persistedReader).toEqual(expectedReader);

    // 切换为 system 字体与 left 对齐（显式 left 保持），其余排版字段保留
    await act(async () => {
      await app().saveReaderPrefs({ fontFamily: 'system', textAlign: 'left' });
    });
    await flush();
    expect(app().settings.reader).toEqual({ ...expectedReader, fontFamily: 'system', textAlign: 'left' });
    expect((await getSettings()).reader).toEqual({ ...expectedReader, fontFamily: 'system', textAlign: 'left' });

    // 新增英文 / 等宽 / 衬线字体均被接受并持久化
    await act(async () => {
      await app().saveReaderPrefs({ fontFamily: 'lora' });
    });
    await flush();
    expect(app().settings.reader.fontFamily).toBe('lora');
    expect((await getSettings()).reader.fontFamily).toBe('lora');
    await act(async () => {
      await app().saveReaderPrefs({ fontFamily: 'mono', textAlign: 'justify' });
    });
    await flush();
    expect(app().settings.reader).toMatchObject({ fontFamily: 'mono', textAlign: 'justify' });
    expect((await getSettings()).reader).toMatchObject({ fontFamily: 'mono', textAlign: 'justify' });

    // 英语水平（CEFR）与单词透镜开关持久化；非法值回退当前值
    await act(async () => {
      await app().updateSettings({ englishLevel: 'c2', wordLensEnabled: false });
    });
    await flush();
    expect(app().settings.englishLevel).toBe('c2');
    expect(app().settings.wordLensEnabled).toBe(false);
    expect((await getSettings()).englishLevel).toBe('c2');
    expect((await getSettings()).wordLensEnabled).toBe(false);
    await act(async () => {
      await app().updateSettings({ englishLevel: 'expert' as never, wordLensEnabled: 'yes' as never });
    });
    await flush();
    expect(app().settings.englishLevel).toBe('c2');
    expect(app().settings.wordLensEnabled).toBe(false);
    // 旧别名 beginner/intermediate/advanced 自动映射到 CEFR
    await act(async () => {
      await app().updateSettings({ englishLevel: 'beginner' as never });
    });
    await flush();
    expect(app().settings.englishLevel).toBe('a2');
    expect((await getSettings()).englishLevel).toBe('a2');
    await act(async () => {
      await app().updateSettings({ englishLevel: 'advanced' as never, wordLensEnabled: true });
    });
    await flush();
    expect(app().settings.englishLevel).toBe('c1');
    expect((await getSettings()).englishLevel).toBe('c1');
    expect(app().settings.wordLensEnabled).toBe(true);
    expect((await getSettings()).wordLensEnabled).toBe(true);
    await act(async () => {
      await app().updateSettings({ englishLevel: 'b2' });
    });
    await flush();
    expect(app().settings.englishLevel).toBe('b2');
    expect((await getSettings()).englishLevel).toBe('b2');

    // 越界值会被钳制
    await act(async () => {
      await app().saveReaderPrefs({
        fontSize: 99,
        lineHeight: 0.2,
        fontWeight: 999,
        letterSpacing: 1,
        paragraphSpacing: 9,
      });
      await app().updateSettings((s) => ({ ...s, idleTimeoutSeconds: 5 }));
    });
    await flush();
    expect(app().settings.reader.fontSize).toBe(30);
    expect(app().settings.reader.lineHeight).toBe(1.4);
    expect(app().settings.reader.fontWeight).toBe(700);
    expect(app().settings.reader.letterSpacing).toBe(0.2);
    expect(app().settings.reader.paragraphSpacing).toBe(2.4);
    expect(app().settings.idleTimeoutSeconds).toBe(30);
  });

  it('saveProgress / saveSession（按 id 新增或覆盖）/ addAnnotation / removeAnnotation', async () => {
    mounted = await mountApp();
    const book = app().books[0];
    const progress = demoProgress(book.id, book.totalWords);
    await act(async () => {
      await app().saveProgress(progress);
    });
    await flush();
    expect(app().progress[book.id]).toEqual(progress);

    const s1 = demoSession('s1', book.id, book.title, { startedAt: 2000 });
    const s2 = demoSession('s2', book.id, book.title, { startedAt: 3000 });
    const s1Updated = { ...s1, activeMs: 120_000, wordsRead: 600 };
    await act(async () => {
      await app().saveSession(s1);
      await app().saveSession(s2);
      await app().saveSession(s1Updated);
    });
    await flush();
    expect(app().sessions).toHaveLength(2);
    expect(app().sessions.map((s) => s.id)).toEqual(['s2', 's1']); // 按 startedAt 倒序
    expect(app().sessions.find((s) => s.id === 's1')?.activeMs).toBe(120_000);
    expect((await getAllSessions()).find((s) => s.id === 's1')?.activeMs).toBe(120_000);

    const a1 = demoAnnotation('a1', book.id, { type: 'highlight', text: '原文一' });
    const a2 = demoAnnotation('a2', book.id, { type: 'note', text: '原文二', note: '想法' });
    await act(async () => {
      await app().addAnnotation(a1);
      await app().addAnnotation(a2);
    });
    await flush();
    expect(app().annotations.map((a) => a.id)).toEqual(['a1', 'a2']);

    await act(async () => {
      await app().removeAnnotation('a1');
    });
    await flush();
    expect(app().annotations.map((a) => a.id)).toEqual(['a2']);
    expect((await getAnnotationsByBook(book.id)).map((a) => a.id)).toEqual(['a2']);
  });

  it('译文缓存：保存、按章节加载、按章节清除', async () => {
    mounted = await mountApp();
    const bookId = app().books[1].id;
    await act(async () => {
      await app().saveChapterTranslation(demoTranslation(bookId, 0, 0, '第零段译文'));
      await app().saveChapterTranslation(demoTranslation(bookId, 0, 2, '第二段译文'));
      await app().saveChapterTranslation(demoTranslation(bookId, 1, 0, '另一章译文'));
    });
    let map: Record<number, string> = {};
    await act(async () => {
      map = await app().loadChapterTranslations(bookId, 0, '简体中文');
    });
    expect(map).toEqual({ 0: '第零段译文', 2: '第二段译文' });

    await act(async () => {
      await app().clearChapterTranslations(bookId, 0, '简体中文');
    });
    await act(async () => {
      map = await app().loadChapterTranslations(bookId, 0, '简体中文');
    });
    expect(map).toEqual({});
    let other: Record<number, string> = {};
    await act(async () => {
      other = await app().loadChapterTranslations(bookId, 1, '简体中文');
    });
    expect(other).toEqual({ 0: '另一章译文' });
  });
});

describe('AppContext · 重置统计与导出', () => {
  it('resetStats 仅清空 sessions，保留书库与进度', async () => {
    mounted = await mountApp();
    const book = app().books[0];
    await act(async () => {
      await app().saveProgress(demoProgress(book.id, book.totalWords));
      await app().saveSession(demoSession('s1', book.id, book.title));
      await app().saveSession(demoSession('s2', book.id, book.title, { startedAt: Date.now() - 1000 }));
    });
    await flush();
    expect(app().sessions).toHaveLength(2);

    await act(async () => {
      await app().resetStats();
    });
    await flush();
    expect(app().sessions).toEqual([]);
    expect(await getAllSessions()).toEqual([]);
    expect(app().books).toHaveLength(3);
    expect(app().progress[book.id]).toBeDefined();
    expect(await getProgress(book.id)).toBeDefined();
  });

  it('exportData 导出脱敏 JSON：不含 apiKey、不含书籍正文，包含 books/progress/sessions/annotations/settings/stats', async () => {
    mounted = await mountApp();
    const lantern = app().books.find((b) => b.id === 'sample-lantern-library')!;
    const ai: AIConfig = {
      ...app().settings.ai,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-super-secret-key',
      model: 'gpt-4o-mini',
      enabled: true,
    };
    await act(async () => {
      await app().saveAIConfig(ai);
      await app().saveProgress(demoProgress(lantern.id, lantern.totalWords));
      await app().saveSession(demoSession('s-export', lantern.id, lantern.title, { activeMs: 60_000, wordsRead: 300 }));
      await app().addAnnotation(demoAnnotation('an-export', lantern.id, { type: 'note', text: '原文', note: '我的笔记' }));
      await app().saveSelectionAnnotation({
        id: 'sel-export',
        bookId: lantern.id,
        chapterIndex: 0,
        ranges: [{ blockId: 0, start: 2, end: 9 }],
        quote: 'The lantern',
        contextBefore: 'In the harbor',
        contextAfter: 'was lit only',
        color: 'green',
        note: '选区笔记',
        createdAt: 1000,
        updatedAt: 2000,
      });
      await app().saveChapterTranslation(demoTranslation(lantern.id, 0, 0, '不应出现在导出中的译文'));
    });
    await flush();

    let blob: Blob | null = null;
    await act(async () => {
      blob = await app().exportData();
    });
    expect(blob).toBeInstanceOf(Blob);
    expect(blob!.type).toContain('application/json');
    const text = await readBlob(blob!);
    const data = JSON.parse(text) as ExportData & { settings: { ai: Record<string, unknown> } };

    expect(text).not.toContain('sk-super-secret-key');
    expect(text).not.toContain('"apiKey"');
    expect('apiKey' in data.settings.ai).toBe(false);
    expect(data.settings.ai.baseUrl).toBe('https://api.openai.com/v1');
    expect(data.settings.ai.model).toBe('gpt-4o-mini');
    expect(data.settings.seeded).toBe(true);
    expect(data.settings.englishLevel).toBe('b1');
    expect(data.settings.wordLensEnabled).toBe(true);
    expect(data.settings.reader.textAlign).toBe('justify');

    expect(data.app).toBe('Read I.N.G');
    expect(text).not.toContain('"app": "Readest"');
    expect(data.version).toBe(1);
    expect(typeof data.exportedAt).toBe('string');
    expect(data.books).toHaveLength(3);
    const lanternMeta = data.books.find((b) => b.id === lantern.id)!;
    expect(lanternMeta.title).toBe('The Lantern Library');
    expect(lanternMeta.chapterCount).toBe(5);
    expect(lanternMeta.totalWords).toBe(lantern.totalWords);
    expect('chapters' in lanternMeta).toBe(false);
    expect(text).not.toContain('The lantern in the upper window'); // 不导出正文
    expect(text).not.toContain('不应出现在导出中的译文'); // 不导出译文缓存

    expect(data.progress).toHaveLength(1);
    expect(data.progress[0].bookId).toBe(lantern.id);
    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].id).toBe('s-export');
    expect(data.annotations).toHaveLength(1);
    expect(data.annotations[0].note).toBe('我的笔记');
    expect(data.selectionAnnotations).toHaveLength(1);
    expect(data.selectionAnnotations?.[0]).toMatchObject({
      id: 'sel-export',
      bookId: lantern.id,
      chapterIndex: 0,
      ranges: [{ blockId: 0, start: 2, end: 9 }],
      quote: 'The lantern',
      contextBefore: 'In the harbor',
      contextAfter: 'was lit only',
      color: 'green',
      note: '选区笔记',
    });
    expect(data.stats.allTime.sessions).toBe(1);
    expect(data.stats.allTime.wordsRead).toBe(300);
    expect(data.stats.byBook[0].bookTitle).toBe(lantern.title);
  });

  it('选区标注：保存 / 重载保留 / 覆盖更新 / 删除，deleteBook 级联清理且不影响旧标注与书签', async () => {
    const mounted = await mountApp();
    try {
      const lantern = app().books.find((b) => b.id === 'sample-lantern-library')!;
      const base: SelectionAnnotation = {
        id: 'sel-ctx',
        bookId: lantern.id,
        chapterIndex: 1,
        ranges: [
          { blockId: 0, start: 1, end: 6 },
          { blockId: 1, start: 0, end: 4 },
        ],
        quote: 'alpha\nbeta',
        contextBefore: 'before',
        contextAfter: 'after',
        color: 'yellow',
        createdAt: 100,
        updatedAt: 100,
      };
      await act(async () => {
        await app().saveSelectionAnnotation(base);
        await app().addAnnotation(demoAnnotation('old-note', lantern.id, { type: 'note', text: '旧段落', note: '旧笔记' }));
        await app().addAnnotation(demoAnnotation('old-bm', lantern.id, { type: 'bookmark', blockId: 1 }));
      });
      await flush();
      expect(app().selectionAnnotations).toHaveLength(1);
      expect(app().annotations).toHaveLength(2);

      // 重新挂载（模拟刷新）后仍从 DB 读取
      await unmountApp(mounted);
      mounted.root = createRoot(mounted.container);
      await act(async () => {
        mounted.root.render(
          <AppProvider>
            <Probe />
          </AppProvider>,
        );
      });
      for (let i = 0; i < 200 && !snapshot()?.ready; i += 1) await flush(5);
      expect(app().selectionAnnotations).toEqual([base]);
      expect(app().annotations).toHaveLength(2);

      // 覆盖更新（改色 + 笔记 + updatedAt）
      await act(async () => {
        await app().saveSelectionAnnotation({ ...base, color: 'blue', note: '想法', updatedAt: 250 });
      });
      await flush();
      expect(app().selectionAnnotations[0]).toMatchObject({ color: 'blue', note: '想法', updatedAt: 250 });
      expect(await getSelectionAnnotationsByBook(lantern.id)).toMatchObject([{ id: 'sel-ctx', color: 'blue', note: '想法' }]);

      // 删除
      await act(async () => {
        await app().removeSelectionAnnotation('sel-ctx');
      });
      await flush();
      expect(app().selectionAnnotations).toEqual([]);
      expect(await getSelectionAnnotationsByBook(lantern.id)).toEqual([]);
      expect(app().annotations).toHaveLength(2);

      // 再写入两条，随后删除书籍：选区标注被级联清理，其他书的旧数据保持
      const paper = app().books.find((b) => b.id === 'sample-paper-stars')!;
      await act(async () => {
        await app().saveSelectionAnnotation({ ...base, id: 'sel-a', bookId: lantern.id });
        await app().saveSelectionAnnotation({ ...base, id: 'sel-b', bookId: paper.id, color: 'pink' });
        await app().addAnnotation(demoAnnotation('old-paper', paper.id));
      });
      await flush();
      await act(async () => {
        await app().deleteBook(lantern.id);
      });
      await flush();
      expect(app().books.some((b) => b.id === lantern.id)).toBe(false);
      expect(app().selectionAnnotations.map((s) => s.id)).toEqual(['sel-b']);
      expect(app().annotations.map((a) => a.id)).toEqual(['old-paper']);
      expect(await getSelectionAnnotationsByBook(lantern.id)).toEqual([]);
      expect(await getAnnotationsByBook(lantern.id)).toEqual([]);
      expect(await getSelectionAnnotationsByBook(paper.id)).toMatchObject([{ id: 'sel-b', color: 'pink' }]);
    } finally {
      await unmountApp(mounted);
    }
  });
});

describe('AppContext · 完整本地备份导入导出', () => {
  it('ZIP 导出脱敏 -> 校验预览 -> 合并保留现有 -> 清空还原全部数据与原始字节；旧 JSON 可合并、不可清空还原', async () => {
    mounted = await mountApp();
    try {
      const file = new File(['第一章 备份测试\n这是第一段原文。\n\n这是第二段原文，用于选区。\n'], '备份测试.txt', {
        type: 'text/plain',
      });
      let importedId = '';
      await act(async () => {
        const book = await app().importBook(file);
        importedId = book.id;
      });
      await flush();
      const importedBytes = await readBlobBytes(file);
      const importedFileRecord = await getBookFile(importedId);
      expect(importedFileRecord?.size).toBe(importedBytes.length);
      expect(Array.from(importedFileRecord!.data)).toEqual(Array.from(importedBytes));

      const secret = 'sk-app-backup-secret-1234567890';
      const lan = app().books.find((b) => b.id === 'sample-lantern-library')!;
      await act(async () => {
        await app().saveAIConfig({
          ...app().settings.ai,
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: secret,
          model: 'gpt-4o-mini',
        });
        await app().updateSettings({ dailyGoalMinutes: 45, idleTimeoutSeconds: 60 });
        await app().saveReaderPrefs({ theme: 'sepia', layout: 'page', fontSize: 22 });
        await app().saveProgress(demoProgress(lan.id, lan.totalWords));
        await app().saveSession(demoSession('bk-session', lan.id, lan.title, { activeMs: 60_000, wordsRead: 300 }));
        await app().addAnnotation(demoAnnotation('bk-note', lan.id, { type: 'note', text: '原文', note: '旧整段笔记' }));
        await app().addAnnotation(demoAnnotation('bk-mark', lan.id, { type: 'bookmark', text: '书签' }));
        await app().saveSelectionAnnotation({
          id: 'bk-sel',
          bookId: importedId,
          chapterIndex: 0,
          ranges: [{ blockId: 0, start: 0, end: 2 }],
          quote: '这是',
          contextBefore: '',
          contextAfter: '第一段',
          color: 'blue',
          note: '选区笔记',
          createdAt: 1000,
          updatedAt: 2000,
        });
        await app().saveChapterTranslation(demoTranslation(lan.id, 0, 0, '译文内容'));
      });
      await flush();

      let backupBlob: Blob | null = null;
      await act(async () => {
        backupBlob = await app().exportBackup();
      });
      expect(backupBlob!.type).toContain('application/zip');
      const backupBytes = await readBlobBytes(backupBlob!);
      expect(backupBytes[0]).toBe(0x50);
      expect(backupBytes[1]).toBe(0x4b);
      const parsed = await parseBackupZip(backupBytes);
      expect(parsed.books).toHaveLength(4);
      expect(parsed.sources.get(importedId)?.kind).toBe('book');
      expect(Array.from(parsed.sources.get(importedId)!.bytes)).toEqual(Array.from(importedBytes));
      expect(parsed.settings.dailyGoalMinutes).toBe(45);
      expect(parsed.settings.reader).toMatchObject({ theme: 'sepia', layout: 'page', fontSize: 22 });
      expect(JSON.stringify(parsed.settings)).not.toContain(secret);
      expect((parsed.settings.ai as any).apiKey).toBeUndefined();
      expect(parsed.settings.ai.model).toBe('gpt-4o-mini');
      expect(parsed.progress.map((p) => p.bookId)).toEqual([lan.id]);
      expect(parsed.sessions.map((s) => s.id)).toEqual(['bk-session']);
      expect(parsed.annotations.map((a) => a.id).sort()).toEqual(['bk-mark', 'bk-note']);
      expect(parsed.selectionAnnotations.map((s) => s.id)).toEqual(['bk-sel']);
      expect(parsed.translations).toHaveLength(1);

      let prepared = null as Awaited<ReturnType<AppContextValue['prepareBackupImport']>> | null;
      await act(async () => {
        prepared = await app().prepareBackupImport(new File([backupBlob!], 'backup.zip', { type: 'application/zip' }));
      });
      expect(prepared!.preview).toMatchObject({ kind: 'zip', bookCount: 4, originalFileCount: 1, missingOriginalCount: 3, canReplace: true, settingsWillApply: 'replace' });

      // 合并导入到相同书库：全部冲突、不覆盖任何现有数据，之后修改的设置也保留
      await act(async () => {
        await app().updateSettings({ dailyGoalMinutes: 55 });
      });
      await act(async () => {
        await app().addAnnotation(demoAnnotation('keep-extra', lan.id, { type: 'note', note: '导出后新增' }));
      });
      let merged = null as Awaited<ReturnType<AppContextValue['applyBackupImport']>> | null;
      await act(async () => {
        merged = await app().applyBackupImport(prepared!, 'merge');
      });
      await flush();
      expect(merged).toMatchObject({ booksAdded: 0, booksSkipped: 4, sessionsAdded: 0, annotationsAdded: 0, settingsRestored: false });
      expect(app().settings.dailyGoalMinutes).toBe(55);
      expect(app().settings.ai.apiKey).toBe(secret);
      expect(app().books).toHaveLength(4);
      expect(app().annotations.map((a) => a.id).sort()).toEqual(['bk-mark', 'bk-note', 'keep-extra']);

      // 新增一本导出后导入的书，再清空还原：旧书消失、备份完整恢复、同服务商本机 AI Key 保留
      await act(async () => {
        await app().importBook(new File(['临时新增'], '临时.txt', { type: 'text/plain' }));
      });
      await flush();
      expect(app().books).toHaveLength(5);
      let replaced = null as Awaited<ReturnType<AppContextValue['applyBackupImport']>> | null;
      await act(async () => {
        replaced = await app().applyBackupImport(prepared!, 'replace');
      });
      await flush();
      expect(replaced).toMatchObject({
        booksAdded: 4,
        booksSkipped: 0,
        sessionsAdded: 1,
        annotationsAdded: 2,
        selectionAnnotationsAdded: 1,
        translationsAdded: 1,
        settingsRestored: true,
      });
      expect(app().books).toHaveLength(4);
      expect(app().books.some((b) => b.title === '临时')).toBe(false);
      expect(app().books.some((b) => b.id === importedId)).toBe(true);
      expect(app().settings.dailyGoalMinutes).toBe(45);
      expect(app().settings.reader).toMatchObject({ theme: 'sepia', layout: 'page', fontSize: 22 });
      expect(app().settings.ai.apiKey).toBe(secret);
      expect(app().annotations.map((a) => a.id).sort()).toEqual(['bk-mark', 'bk-note']);
      expect(app().selectionAnnotations.map((a) => a.id)).toEqual(['bk-sel']);
      expect(app().sessions.map((s) => s.id)).toEqual(['bk-session']);
      expect(Array.from((await getBookFile(importedId))!.data)).toEqual(Array.from(importedBytes));
      expect(await getAllBookFiles()).toHaveLength(1);
      expect(await getAllTranslations()).toHaveLength(1);
      expect(await getAllSelectionAnnotations()).toHaveLength(1);
      expect((await getAllAnnotations()).length).toBe(2);

      // 旧版 JSON：去除 selectionAnnotations 字段（更旧版本），合并不覆盖并可新增会话/标注；禁止清空还原
      const jsonText = await readBlob(await app().exportData());
      const legacy = JSON.parse(jsonText);
      delete legacy.selectionAnnotations;
      legacy.sessions.push({
        id: 'legacy-json-session',
        bookId: lan.id,
        bookTitle: lan.title,
        startedAt: 5000,
        endedAt: 6000,
        activeMs: 1000,
        wordsRead: 10,
        language: 'zh',
      });
      legacy.annotations.push({
        id: 'legacy-json-note',
        bookId: lan.id,
        chapterIndex: 0,
        blockId: 0,
        type: 'note',
        text: '旧 JSON 原文',
        note: '旧 JSON 笔记',
        createdAt: 7000,
      });
      legacy.annotations.push({
        id: 'legacy-json-orphan',
        bookId: 'missing-book',
        chapterIndex: 0,
        blockId: 0,
        type: 'bookmark',
        text: '不应写入',
        createdAt: 7000,
      });
      let legacyPrepared = null as Awaited<ReturnType<AppContextValue['prepareBackupImport']>> | null;
      await act(async () => {
        legacyPrepared = await app().prepareBackupImport(
          new File([JSON.stringify(legacy)], 'read-ing-data-legacy.json', { type: 'application/json' }),
        );
      });
      expect(legacyPrepared!.preview).toMatchObject({ kind: 'legacy-json', bookCount: 0, canReplace: false, metadataBookCount: 4 });
      await expect(app().applyBackupImport(legacyPrepared!, 'replace')).rejects.toThrow(/旧版 JSON/);
      let legacySummary = null as Awaited<ReturnType<AppContextValue['applyBackupImport']>> | null;
      await act(async () => {
        legacySummary = await app().applyBackupImport(legacyPrepared!, 'merge');
      });
      await flush();
      expect(legacySummary).toMatchObject({ booksAdded: 0, sessionsAdded: 1, annotationsAdded: 1 });
      expect(app().sessions.map((s) => s.id).sort()).toEqual(['bk-session', 'legacy-json-session']);
      expect(app().annotations.map((a) => a.id).sort()).toEqual(['bk-mark', 'bk-note', 'legacy-json-note']);
      expect(await getBook('missing-book')).toBeUndefined();
      expect(app().settings.dailyGoalMinutes).toBe(45);
      expect(app().selectionAnnotations.map((a) => a.id)).toEqual(['bk-sel']);
    } finally {
      await unmountApp(mounted);
      await resetDatabase();
    }
  });

  it('损坏/越限备份在 prepareBackupImport 阶段被拒绝且不改动状态', async () => {
    mounted = await mountApp();
    const beforeBooks = app().books.map((b) => b.id);
    await expect(
      app().prepareBackupImport(new File([new Uint8Array([1, 2, 3, 4])], 'bad.zip', { type: 'application/zip' })),
    ).rejects.toThrow(/ZIP 结构损坏|ZIP/);
    await expect(
      app().prepareBackupImport(new File(['{"app":"Read I.N.G","version":1}'], 'bad.json', { type: 'application/json' })),
    ).rejects.toThrow(/JSON 备份/);
    expect(app().books.map((b) => b.id)).toEqual(beforeBooks);
    expect(await getAllBooks()).toHaveLength(3);
  });
});

describe('useApp 守卫', () => {
  it('在 AppProvider 外调用 useApp 会抛出明确错误', async () => {
    // 直接渲染一个调用 useApp 的组件并捕获错误边界
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    class Boundary extends Component<{ children: ReactNode }, { message: string }> {
      state = { message: '' };
      static getDerivedStateFromError(err: unknown) {
        return { message: err instanceof Error ? err.message : String(err) };
      }
      render() {
        return this.state.message ? <div role="alert">{this.state.message}</div> : this.props.children;
      }
    }
    const originalError = console.error;
    console.error = () => {};
    try {
      await act(async () => {
        root.render(
          <Boundary>
            <Probe />
          </Boundary>,
        );
      });
      expect(container.textContent).toContain('useApp 必须在 <AppProvider> 内使用');
    } finally {
      console.error = originalError;
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
