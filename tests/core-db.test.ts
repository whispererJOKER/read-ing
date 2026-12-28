import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Annotation, AppSettings, Book, ReadingProgress, ReadingSession, TranslationEntry } from '../src/types';
import {
  DB_NAME,
  closeDB,
  deleteAllSessions,
  deleteAllTranslations,
  deleteAnnotation,
  deleteBook,
  deleteProgress,
  deleteTranslations,
  getAllAnnotations,
  getAllBooks,
  getAllProgress,
  getAllSessions,
  getAnnotationsByBook,
  getBook,
  getDB,
  getProgress,
  getSettings,
  getTranslations,
  putAnnotation,
  putBook,
  putProgress,
  putSession,
  putSettings,
  putTranslation,
} from '../src/lib/db';
import { createDefaultSettings } from '../src/lib/defaults';

function makeBook(id: string, title = `Book ${id}`): Book {
  return {
    id,
    title,
    author: 'Author',
    description: 'Desc',
    language: 'zh',
    format: 'txt',
    coverStyle: 1,
    chapters: [
      { id: 'ch-1', title: '第一章', blocks: [{ id: 0, type: 'paragraph', html: '<p>你好</p>', text: '你好', words: 2, wordStart: 0, wordEnd: 2 }], wordCount: 2 },
    ],
    totalWords: 2,
    addedAt: 1000,
  };
}

function makeProgress(bookId: string, overrides: Partial<ReadingProgress> = {}): ReadingProgress {
  return {
    bookId,
    chapterIndex: 0,
    anchorBlockId: 0,
    scrollRatio: 0.25,
    chapterWords: { 0: 50 },
    totalWordsRead: 50,
    percent: 10,
    lastReadAt: 2000,
    ...overrides,
  };
}

function makeSession(id: string, bookId: string, overrides: Partial<ReadingSession> = {}): ReadingSession {
  return {
    id,
    bookId,
    bookTitle: `Book ${bookId}`,
    startedAt: 10_000,
    endedAt: 70_000,
    activeMs: 60_000,
    wordsRead: 300,
    language: 'zh',
    ...overrides,
  };
}

function makeAnnotation(id: string, bookId: string, overrides: Partial<Annotation> = {}): Annotation {
  return {
    id,
    bookId,
    chapterIndex: 0,
    blockId: 0,
    type: 'highlight',
    text: '原文摘录',
    createdAt: 5000,
    ...overrides,
  };
}

function makeTranslation(
  bookId: string,
  chapterIndex: number,
  targetLanguage: string,
  blockId: number,
  text = '译文',
): TranslationEntry {
  return {
    key: `${bookId}:${chapterIndex}:${targetLanguage}:${blockId}`,
    bookId,
    chapterIndex,
    targetLanguage,
    blockId,
    text,
    model: 'deepseek-chat',
    createdAt: 7000 + blockId,
  };
}

beforeEach(async () => {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
});

afterAll(async () => {
  await closeDB();
});

describe('db · settings', () => {
  it('首次打开自动建库；没有设置记录时返回默认设置（深拷贝）', async () => {
    const settings = await getSettings();
    const defaults = createDefaultSettings();
    expect(settings).toEqual(defaults);
    expect(settings).not.toBe(defaults);
    expect(settings.ai).not.toBe(defaults.ai);
    expect(settings.reader).not.toBe(defaults.reader);
  });

  it('putSettings / getSettings 往返，且以单条 key="app" 存储 AppSettings 字段', async () => {
    const next: AppSettings = {
      ...createDefaultSettings(),
      seeded: true,
      dailyGoalMinutes: 45,
      idleTimeoutSeconds: 120,
      ai: {
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-local-only',
        model: 'gpt-4o-mini',
        targetLanguage: 'English',
        customPrompt: '保留人名',
        temperature: 0.5,
        stream: false,
        enabled: true,
      },
      reader: { theme: 'dark', fontFamily: 'sans', fontSize: 22, lineHeight: 2.1, contentWidth: 820, showTranslations: false },
    };
    await putSettings(next);
    const loaded = await getSettings();
    expect(loaded).toEqual(next);

    // 存储记录是 key='app' 的单条记录，包含 AppSettings 的全部字段
    const db = await getDB();
    const record = await db.get('settings', 'app');
    expect(record).toMatchObject({ key: 'app', seeded: true, dailyGoalMinutes: 45 });
    expect(record?.ai.apiKey).toBe('sk-local-only');
    expect(await db.count('settings')).toBe(1);
  });

  it('读取残缺 / 旧版本 / 非法类型记录时与默认值深合并并钳制范围', async () => {
    const db = await getDB();
    await db.put('settings', {
      key: 'app',
      dailyGoalMinutes: 999,
      idleTimeoutSeconds: 5,
      reader: { theme: 'sepia', fontSize: 100, contentWidth: 'wide' },
      ai: { apiKey: 'sk-old', temperature: 3, stream: 'yes' },
    } as unknown as AppSettings & { key: string });
    const loaded = await getSettings();
    expect(loaded.seeded).toBe(false);
    expect(loaded.dailyGoalMinutes).toBe(240); // 钳制到上限
    expect(loaded.idleTimeoutSeconds).toBe(30); // 钳制到下限
    expect(loaded.reader.theme).toBe('sepia');
    expect(loaded.reader.fontFamily).toBe('serif'); // 缺失字段用默认
    expect(loaded.reader.fontSize).toBe(30); // 钳制到 30
    expect(loaded.reader.lineHeight).toBe(1.9);
    expect(loaded.reader.contentWidth).toBe(720); // 非法字符串回退默认
    expect(loaded.reader.showTranslations).toBe(true);
    expect(loaded.ai.apiKey).toBe('sk-old');
    expect(loaded.ai.provider).toBe('deepseek');
    expect(loaded.ai.temperature).toBe(1); // 钳制到 1
    expect(loaded.ai.stream).toBe(true); // 非布尔值回退默认
    expect(loaded.ai.targetLanguage).toBe('简体中文');

    await db.put('settings', { key: 'app', reader: { fontSize: 12, lineHeight: 0.5 }, dailyGoalMinutes: 1 } as unknown as AppSettings & { key: string });
    const loaded2 = await getSettings();
    expect(loaded2.reader.fontSize).toBe(15);
    expect(loaded2.reader.lineHeight).toBe(1.4);
    expect(loaded2.dailyGoalMinutes).toBe(5);
    expect(loaded2.ai.baseUrl).toBe('https://api.deepseek.com/v1');
  });

  it('putSettings 写入前规范化数值', async () => {
    const bad = {
      ...createDefaultSettings(),
      dailyGoalMinutes: 1000,
      idleTimeoutSeconds: 9999,
      reader: { ...createDefaultSettings().reader, fontSize: 5, lineHeight: 9, contentWidth: 5000 },
      ai: { ...createDefaultSettings().ai, temperature: 9 },
    };
    await putSettings(bad);
    const loaded = await getSettings();
    expect(loaded.dailyGoalMinutes).toBe(240);
    expect(loaded.idleTimeoutSeconds).toBe(600);
    expect(loaded.reader.fontSize).toBe(15);
    expect(loaded.reader.lineHeight).toBe(2.4);
    expect(loaded.reader.contentWidth).toBe(900);
    expect(loaded.ai.temperature).toBe(1);
  });
});

describe('db · books / progress / sessions', () => {
  it('books CRUD', async () => {
    expect(await getAllBooks()).toEqual([]);
    expect(await getBook('a')).toBeUndefined();
    await putBook(makeBook('a', '甲书'));
    await putBook(makeBook('b', '乙书'));
    expect((await getAllBooks()).map((b) => b.id).sort()).toEqual(['a', 'b']);
    expect((await getBook('a'))?.title).toBe('甲书');

    await putBook({ ...makeBook('a', '甲书（修订）') });
    expect((await getBook('a'))?.title).toBe('甲书（修订）');
    expect(await getAllBooks()).toHaveLength(2);
  });

  it('deleteBook 级联清理 progress / annotations / translations，保留 sessions 与其他书数据', async () => {
    await putBook(makeBook('a', '甲书'));
    await putBook(makeBook('b', '乙书'));

    await putProgress(makeProgress('a'));
    await putProgress(makeProgress('b'));

    await putAnnotation(makeAnnotation('an-a1', 'a'));
    await putAnnotation(makeAnnotation('an-a2', 'a', { type: 'note', note: '我的笔记' }));
    await putAnnotation(makeAnnotation('an-b1', 'b'));

    await putTranslation(makeTranslation('a', 0, '简体中文', 0, '译文一'));
    await putTranslation(makeTranslation('a', 0, '简体中文', 1, '译文二'));
    await putTranslation(makeTranslation('a', 1, '简体中文', 0, '另一章'));
    await putTranslation(makeTranslation('a', 0, 'English', 0, 'other lang'));
    await putTranslation(makeTranslation('b', 0, '简体中文', 0, '乙书译文'));

    await putSession(makeSession('s-a', 'a'));
    await putSession(makeSession('s-b', 'b'));

    await deleteBook('a');

    expect(await getBook('a')).toBeUndefined();
    expect((await getAllBooks()).map((b) => b.id)).toEqual(['b']);
    expect(await getProgress('a')).toBeUndefined();
    expect((await getProgress('b'))?.bookId).toBe('b');
    expect(await getAnnotationsByBook('a')).toEqual([]);
    expect((await getAnnotationsByBook('b')).map((x) => x.id)).toEqual(['an-b1']);
    expect(await getTranslations('a', 0, '简体中文')).toEqual([]);
    expect(await getTranslations('a', 1, '简体中文')).toEqual([]);
    expect(await getTranslations('a', 0, 'English')).toEqual([]);
    expect((await getTranslations('b', 0, '简体中文')).map((t) => t.text)).toEqual(['乙书译文']);
    // 历史 sessions 保留，用于维持阅读统计
    expect((await getAllSessions()).map((s) => s.id).sort()).toEqual(['s-a', 's-b']);
    expect(await getAllProgress()).toHaveLength(1);
    expect(await getAllAnnotations()).toHaveLength(1);
  });

  it('progress CRUD：按 bookId 覆盖', async () => {
    expect(await getAllProgress()).toEqual([]);
    await putProgress(makeProgress('a', { totalWordsRead: 50 }));
    await putProgress(makeProgress('b', { totalWordsRead: 80 }));
    await putProgress(makeProgress('a', { totalWordsRead: 120, percent: 24, chapterIndex: 1 }));
    const all = await getAllProgress();
    expect(all).toHaveLength(2);
    const a = all.find((p) => p.bookId === 'a');
    expect(a).toMatchObject({ totalWordsRead: 120, percent: 24, chapterIndex: 1 });
    expect(await getProgress('b')).toMatchObject({ totalWordsRead: 80 });
    await deleteProgress('a');
    expect(await getProgress('a')).toBeUndefined();
  });

  it('sessions CRUD：按 id 新增或覆盖；deleteAllSessions 清空', async () => {
    expect(await getAllSessions()).toEqual([]);
    await putSession(makeSession('s1', 'a', { activeMs: 60_000 }));
    await putSession(makeSession('s2', 'a', { activeMs: 30_000 }));
    await putSession(makeSession('s1', 'a', { activeMs: 90_000, endedAt: 100_000 }));
    const all = await getAllSessions();
    expect(all).toHaveLength(2);
    expect(all.find((s) => s.id === 's1')?.activeMs).toBe(90_000);
    await deleteAllSessions();
    expect(await getAllSessions()).toEqual([]);
  });
});

describe('db · annotations / translations', () => {
  it('annotations：按书查询索引、按 id 覆盖、删除', async () => {
    await putAnnotation(makeAnnotation('a1', 'book-a', { type: 'highlight', text: '划线' }));
    await putAnnotation(makeAnnotation('a2', 'book-a', { type: 'note', text: '原文', note: '笔记' }));
    await putAnnotation(makeAnnotation('a3', 'book-a', { type: 'bookmark', text: '', blockId: 3 }));
    await putAnnotation(makeAnnotation('b1', 'book-b', { type: 'highlight', text: '另一本' }));

    const aList = await getAnnotationsByBook('book-a');
    expect(aList.map((x) => x.id).sort()).toEqual(['a1', 'a2', 'a3']);
    expect((await getAnnotationsByBook('book-b')).map((x) => x.id)).toEqual(['b1']);
    expect(await getAnnotationsByBook('missing')).toEqual([]);
    expect(await getAllAnnotations()).toHaveLength(4);

    await putAnnotation(makeAnnotation('a2', 'book-a', { type: 'note', text: '原文', note: '修改后的笔记' }));
    const updated = (await getAnnotationsByBook('book-a')).find((x) => x.id === 'a2');
    expect(updated?.note).toBe('修改后的笔记');
    expect(await getAllAnnotations()).toHaveLength(4);

    await deleteAnnotation('a1');
    expect((await getAnnotationsByBook('book-a')).map((x) => x.id).sort()).toEqual(['a2', 'a3']);
    await deleteAnnotation('not-exist');
    expect(await getAllAnnotations()).toHaveLength(3);
  });

  it('translations：按 [bookId, chapterIndex, targetLanguage] 查询与清除', async () => {
    await putTranslation(makeTranslation('book-a', 0, '简体中文', 0, '零'));
    await putTranslation(makeTranslation('book-a', 0, '简体中文', 1, '一'));
    await putTranslation(makeTranslation('book-a', 0, '简体中文', 2, '二'));
    await putTranslation(makeTranslation('book-a', 1, '简体中文', 0, '另一章'));
    await putTranslation(makeTranslation('book-a', 0, 'English', 0, 'english'));
    await putTranslation(makeTranslation('book-b', 0, '简体中文', 0, '乙书'));

    const ch0 = await getTranslations('book-a', 0, '简体中文');
    expect(ch0.map((t) => t.blockId).sort()).toEqual([0, 1, 2]);
    expect(await getTranslations('book-a', 1, '简体中文')).toHaveLength(1);
    expect((await getTranslations('book-a', 0, 'English')).map((t) => t.text)).toEqual(['english']);
    expect(await getTranslations('book-b', 0, '简体中文')).toHaveLength(1);
    expect(await getTranslations('book-a', 0, '日本語')).toEqual([]);

    // 按 key 覆盖
    await putTranslation(makeTranslation('book-a', 0, '简体中文', 1, '更新后的译文'));
    const updated = await getTranslations('book-a', 0, '简体中文');
    expect(updated).toHaveLength(3);
    expect(updated.find((t) => t.blockId === 1)?.text).toBe('更新后的译文');

    // 只清除匹配的 bookId + chapterIndex + targetLanguage
    await deleteTranslations('book-a', 0, '简体中文');
    expect(await getTranslations('book-a', 0, '简体中文')).toEqual([]);
    expect(await getTranslations('book-a', 1, '简体中文')).toHaveLength(1);
    expect(await getTranslations('book-a', 0, 'English')).toHaveLength(1);
    expect(await getTranslations('book-b', 0, '简体中文')).toHaveLength(1);

    await deleteAllTranslations();
    expect(await getTranslations('book-a', 1, '简体中文')).toEqual([]);
    expect(await getTranslations('book-b', 0, '简体中文')).toEqual([]);
  });
});
