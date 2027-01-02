import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  Annotation,
  AppSettings,
  Book,
  ReadingProgress,
  ReadingSession,
  SelectionAnnotation,
  TranslationEntry,
} from '../src/types';
import {
  DB_NAME,
  DB_VERSION,
  closeDB,
  deleteAllSessions,
  deleteAllTranslations,
  deleteAnnotation,
  deleteBook,
  deletePdfFile,
  deleteProgress,
  deleteSelectionAnnotation,
  deleteSelectionAnnotationGroup,
  deleteTranslations,
  getAllAnnotations,
  getAllBooks,
  getAllProgress,
  getAllSelectionAnnotations,
  getAllSessions,
  getAnnotationsByBook,
  getBook,
  getDB,
  getPdfFile,
  getProgress,
  getSelectionAnnotationsByBook,
  getSettings,
  getTranslations,
  putAnnotation,
  putBook,
  putPdfFile,
  putProgress,
  putSelectionAnnotation,
  toggleSelectionAnnotation,
  putSession,
  putSettings,
  putTranslation,
} from '../src/lib/db';
import {
  DEFAULT_READER_PREFERENCES,
  DEFAULT_SETTINGS,
  READER_FONTS,
  READER_LIMITS,
  createDefaultSettings,
  mergeSettings,
  normalizeReaderPreferences,
} from '../src/lib/defaults';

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

function makeSelection(id: string, bookId: string, overrides: Partial<SelectionAnnotation> = {}): SelectionAnnotation {
  return {
    id,
    bookId,
    chapterIndex: 0,
    ranges: [{ blockId: 0, start: 2, end: 6 }],
    quote: '原文选区',
    contextBefore: '之前',
    contextAfter: '之后',
    color: 'yellow',
    createdAt: 8000,
    updatedAt: 8000,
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
    expect(settings.reader).toEqual({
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
    expect(settings.englishLevel).toBe('b1');
    expect(settings.wordLensEnabled).toBe(true);
  });

  it('putSettings / getSettings 往返，且以单条 key="app" 存储 AppSettings 字段', async () => {
    const next: AppSettings = {
      ...createDefaultSettings(),
      seeded: true,
      dailyGoalMinutes: 45,
      idleTimeoutSeconds: 120,
      englishLevel: 'c2',
      wordLensEnabled: false,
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
      reader: {
        theme: 'dark',
        fontFamily: 'kai',
        fontSize: 22,
        lineHeight: 2.1,
        contentWidth: 820,
        layout: 'page',
        showTranslations: false,
        fontWeight: 600,
        letterSpacing: 0.03,
        paragraphSpacing: 1.6,
        firstLineIndent: true,
        textAlign: 'justify',
      },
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
      englishLevel: 'expert',
      wordLensEnabled: 'yes',
      reader: { theme: 'sepia', fontSize: 100, contentWidth: 'wide' },
      ai: { apiKey: 'sk-old', temperature: 3, stream: 'yes' },
    } as unknown as AppSettings & { key: string });
    const loaded = await getSettings();
    expect(loaded.seeded).toBe(false);
    expect(loaded.dailyGoalMinutes).toBe(240); // 钳制到上限
    expect(loaded.idleTimeoutSeconds).toBe(30); // 钳制到下限
    expect(loaded.englishLevel).toBe('b1'); // 非法值回退默认
    expect(loaded.wordLensEnabled).toBe(true); // 非布尔值回退默认
    expect(loaded.reader.theme).toBe('sepia');
    expect(loaded.reader.fontFamily).toBe('serif'); // 缺失字段用默认
    expect(loaded.reader.fontSize).toBe(30); // 钳制到 30
    expect(loaded.reader.lineHeight).toBe(1.9);
    expect(loaded.reader.contentWidth).toBe(720); // 非法字符串回退默认
    expect(loaded.reader.showTranslations).toBe(true);
    // 旧存储缺少的新排版字段用默认值补齐
    expect(loaded.reader.fontWeight).toBe(400);
    expect(loaded.reader.letterSpacing).toBe(0);
    expect(loaded.reader.paragraphSpacing).toBe(1.25);
    expect(loaded.reader.firstLineIndent).toBe(false);
    expect(loaded.reader.textAlign).toBe('justify'); // 缺失 / 非法回退默认 justify
    expect(loaded.ai.apiKey).toBe('sk-old');
    expect(loaded.ai.provider).toBe('deepseek');
    expect(loaded.ai.temperature).toBe(1); // 钳制到 1
    expect(loaded.ai.stream).toBe(true); // 非布尔值回退默认
    expect(loaded.ai.targetLanguage).toBe('简体中文');

    await db.put('settings', { key: 'app', reader: { fontSize: 12, lineHeight: 0.5 }, dailyGoalMinutes: 1 } as unknown as AppSettings & { key: string });
    const loaded2 = await getSettings();
    expect(loaded2.reader.fontSize).toBe(15);
    expect(loaded2.reader.lineHeight).toBe(1.4);
    expect(loaded2.reader.fontWeight).toBe(400);
    expect(loaded2.reader.letterSpacing).toBe(0);
    expect(loaded2.reader.paragraphSpacing).toBe(1.25);
    expect(loaded2.reader.firstLineIndent).toBe(false);
    expect(loaded2.reader.textAlign).toBe('justify');
    expect(loaded2.englishLevel).toBe('b1');
    expect(loaded2.wordLensEnabled).toBe(true);
    expect(loaded2.dailyGoalMinutes).toBe(5);
    expect(loaded2.ai.baseUrl).toBe('https://api.deepseek.com/v1');

    // 旧版本存储的英文水平别名自动映射到 CEFR
    const legacyLevels: Array<[string, string]> = [
      ['beginner', 'a2'],
      ['intermediate', 'b1'],
      ['advanced', 'c1'],
    ];
    for (const [oldLevel, cefr] of legacyLevels) {
      await db.put('settings', { key: 'app', seeded: true, englishLevel: oldLevel } as unknown as AppSettings & {
        key: string;
      });
      expect((await getSettings()).englishLevel, `${oldLevel} → ${cefr}`).toBe(cefr);
    }
  });

  it('putSettings 写入前规范化数值', async () => {
    const bad = {
      ...createDefaultSettings(),
      dailyGoalMinutes: 1000,
      idleTimeoutSeconds: 9999,
      reader: {
        ...createDefaultSettings().reader,
        fontSize: 5,
        lineHeight: 9,
        contentWidth: 5000,
        fontWeight: 950,
        letterSpacing: 0.5,
        paragraphSpacing: 0.1,
      },
      englishLevel: 'fluent',
      wordLensEnabled: 'on',
      ai: { ...createDefaultSettings().ai, temperature: 9 },
    };
    await putSettings(bad as unknown as AppSettings);
    const loaded = await getSettings();
    expect(loaded.dailyGoalMinutes).toBe(240);
    expect(loaded.idleTimeoutSeconds).toBe(600);
    expect(loaded.englishLevel).toBe('b1');
    expect(loaded.wordLensEnabled).toBe(true);
    expect(loaded.reader.fontSize).toBe(15);
    expect(loaded.reader.lineHeight).toBe(2.4);
    expect(loaded.reader.contentWidth).toBe(900);
    expect(loaded.reader.fontWeight).toBe(700);
    expect(loaded.reader.letterSpacing).toBe(0.2);
    expect(loaded.reader.paragraphSpacing).toBe(0.4);
    expect(loaded.ai.temperature).toBe(1);
  });
});

describe('defaults · 排版偏好规范化', () => {
  it('字体列表、范围常量与默认值', () => {
    expect([...READER_FONTS]).toEqual(['serif', 'sans', 'kai', 'system', 'lora', 'inter', 'instrument', 'mono']);
    expect(READER_LIMITS.fontWeight).toEqual({ min: 300, max: 700, default: 400 });
    expect(READER_LIMITS.letterSpacing).toEqual({ min: 0, max: 0.2, default: 0 });
    expect(READER_LIMITS.paragraphSpacing).toEqual({ min: 0.4, max: 2.4, default: 1.25 });
    expect(READER_LIMITS.fontSize).toEqual({ min: 15, max: 30, default: 19 });
    expect(READER_LIMITS.lineHeight).toEqual({ min: 1.4, max: 2.4, default: 1.9 });
    expect(READER_LIMITS.contentWidth).toEqual({ min: 560, max: 900, default: 720 });
    expect(DEFAULT_READER_PREFERENCES).toEqual({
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
  });

  it('旧数据（缺少新字段）补齐新默认值并保留已有字段', () => {
    const legacy = {
      theme: 'sepia',
      fontFamily: 'sans',
      fontSize: 21,
      lineHeight: 2.2,
      contentWidth: 800,
      showTranslations: false,
    };
    expect(normalizeReaderPreferences(legacy)).toEqual({
      ...legacy,
      layout: 'scroll',
      fontWeight: 400,
      letterSpacing: 0,
      paragraphSpacing: 1.25,
      firstLineIndent: false,
      textAlign: 'justify',
    });
    // 已有用户显式保存的 left 保持不变
    expect(normalizeReaderPreferences({ textAlign: 'left' }).textAlign).toBe('left');
    // 阅读布局：合法值保留，非法值回退默认 / base
    expect(normalizeReaderPreferences({ layout: 'page' }).layout).toBe('page');
    expect(normalizeReaderPreferences({ layout: 'flip' }).layout).toBe('scroll');
    expect(normalizeReaderPreferences({ layout: 'nope' }, { ...DEFAULT_READER_PREFERENCES, layout: 'page' }).layout).toBe('page');
    // 完全空白的旧记录
    expect(normalizeReaderPreferences({})).toEqual(DEFAULT_READER_PREFERENCES);
    expect(normalizeReaderPreferences(undefined)).toEqual(DEFAULT_READER_PREFERENCES);
    expect(normalizeReaderPreferences('broken')).toEqual(DEFAULT_READER_PREFERENCES);
  });

  it('接受 8 种字体与 left / justify，默认两端对齐', () => {
    for (const fontFamily of ['serif', 'sans', 'kai', 'system', 'lora', 'inter', 'instrument', 'mono'] as const) {
      expect(normalizeReaderPreferences({ fontFamily }).fontFamily).toBe(fontFamily);
      expect(normalizeReaderPreferences({ fontFamily }, { ...DEFAULT_READER_PREFERENCES, fontFamily: 'kai' }).fontFamily).toBe(
        fontFamily,
      );
    }
    expect(normalizeReaderPreferences({ textAlign: 'justify' }).textAlign).toBe('justify');
    expect(normalizeReaderPreferences({ textAlign: 'left' }).textAlign).toBe('left');
    expect(normalizeReaderPreferences({}).textAlign).toBe('justify');
    expect(
      normalizeReaderPreferences({ fontFamily: 'lora', textAlign: 'left', firstLineIndent: true }),
    ).toMatchObject({ fontFamily: 'lora', textAlign: 'left', firstLineIndent: true });
    expect(
      normalizeReaderPreferences({ fontFamily: 'mono', textAlign: 'justify' }),
    ).toMatchObject({ fontFamily: 'mono', textAlign: 'justify' });
  });

  it('非法 fontFamily / textAlign / 布尔 / 数值回退默认值或 base', () => {
    const normalized = normalizeReaderPreferences({
      fontFamily: 'comic-sans',
      textAlign: 'center',
      firstLineIndent: 'yes',
      fontWeight: 'bold',
      letterSpacing: null,
      paragraphSpacing: {},
    });
    expect(normalized.fontFamily).toBe('serif');
    expect(normalized.textAlign).toBe('justify');
    expect(normalized.firstLineIndent).toBe(false);
    expect(normalized.fontWeight).toBe(400);
    expect(normalized.letterSpacing).toBe(0);
    expect(normalized.paragraphSpacing).toBe(1.25);

    const base = {
      ...DEFAULT_READER_PREFERENCES,
      fontFamily: 'kai' as const,
      textAlign: 'left' as const,
      firstLineIndent: true,
      fontWeight: 600,
      letterSpacing: 0.05,
      paragraphSpacing: 1.6,
    };
    const fromBase = normalizeReaderPreferences(
      { fontFamily: 'nope', textAlign: 'nope', fontWeight: 9999 },
      base,
    );
    expect(fromBase.fontFamily).toBe('kai');
    expect(fromBase.textAlign).toBe('left');
    expect(fromBase.firstLineIndent).toBe(true);
    expect(fromBase.fontWeight).toBe(700);
    expect(fromBase.letterSpacing).toBe(0.05);
    expect(fromBase.paragraphSpacing).toBe(1.6);
  });

  it('数值越界钳制，fontWeight 取整，letterSpacing / paragraphSpacing 保留两位小数', () => {
    expect(normalizeReaderPreferences({ fontWeight: 900 }).fontWeight).toBe(700);
    expect(normalizeReaderPreferences({ fontWeight: 100 }).fontWeight).toBe(300);
    expect(normalizeReaderPreferences({ fontWeight: 450.6 }).fontWeight).toBe(451);
    expect(normalizeReaderPreferences({ fontWeight: '500' }).fontWeight).toBe(500);

    expect(normalizeReaderPreferences({ letterSpacing: -0.5 }).letterSpacing).toBe(0);
    expect(normalizeReaderPreferences({ letterSpacing: 0.5 }).letterSpacing).toBe(0.2);
    expect(normalizeReaderPreferences({ letterSpacing: 0.034 }).letterSpacing).toBe(0.03);
    expect(normalizeReaderPreferences({ letterSpacing: 0.036 }).letterSpacing).toBe(0.04);
    expect(normalizeReaderPreferences({ letterSpacing: 0.1234 }).letterSpacing).toBe(0.12);

    expect(normalizeReaderPreferences({ paragraphSpacing: 0.1 }).paragraphSpacing).toBe(0.4);
    expect(normalizeReaderPreferences({ paragraphSpacing: 0.399 }).paragraphSpacing).toBe(0.4);
    expect(normalizeReaderPreferences({ paragraphSpacing: 5 }).paragraphSpacing).toBe(2.4);
    expect(normalizeReaderPreferences({ paragraphSpacing: 1.237 }).paragraphSpacing).toBe(1.24);
    expect(normalizeReaderPreferences({ paragraphSpacing: 0.856 }).paragraphSpacing).toBe(0.86);
  });

  it('往返持久化不丢字段（mergeSettings + JSON 序列化）', () => {
    const custom = {
      theme: 'dark' as const,
      fontFamily: 'system' as const,
      fontSize: 23,
      lineHeight: 2.05,
      contentWidth: 860,
      layout: 'page' as const,
      showTranslations: false,
      fontWeight: 600,
      letterSpacing: 0.04,
      paragraphSpacing: 1.7,
      firstLineIndent: true,
      textAlign: 'justify' as const,
    };
    const merged = mergeSettings({
      ...createDefaultSettings(),
      seeded: true,
      englishLevel: 'c2',
      wordLensEnabled: false,
      reader: custom,
    });
    expect(merged.reader).toEqual(custom);
    expect(merged.englishLevel).toBe('c2');
    expect(merged.wordLensEnabled).toBe(false);
    expect(mergeSettings(merged).reader).toEqual(custom);
    expect(mergeSettings(JSON.parse(JSON.stringify(merged))).reader).toEqual(custom);
    expect(mergeSettings(JSON.parse(JSON.stringify(merged))).englishLevel).toBe('c2');
    expect(mergeSettings(JSON.parse(JSON.stringify(merged))).wordLensEnabled).toBe(false);
    expect(normalizeReaderPreferences(normalizeReaderPreferences(custom))).toEqual(custom);
  });

  it('englishLevel 与 wordLensEnabled 的默认值、CEFR 往返、旧别名映射与回退', () => {
    const defaults = createDefaultSettings();
    expect(defaults.englishLevel).toBe('b1');
    expect(defaults.wordLensEnabled).toBe(true);
    expect(defaults.reader.textAlign).toBe('justify');
    expect(DEFAULT_SETTINGS.englishLevel).toBe('b1');

    // 6 个 CEFR 级别往返；大小写不敏感
    for (const level of ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'] as const) {
      expect(mergeSettings({ englishLevel: level }).englishLevel).toBe(level);
      expect(mergeSettings(JSON.parse(JSON.stringify(mergeSettings({ englishLevel: level })))).englishLevel).toBe(level);
    }
    expect(mergeSettings({ englishLevel: 'B2' }).englishLevel).toBe('b2');
    expect(mergeSettings({ englishLevel: ' c1 ' }).englishLevel).toBe('c1');

    // 旧版本别名自动映射
    expect(mergeSettings({ englishLevel: 'beginner' }).englishLevel).toBe('a2');
    expect(mergeSettings({ englishLevel: 'intermediate' }).englishLevel).toBe('b1');
    expect(mergeSettings({ englishLevel: 'advanced' }).englishLevel).toBe('c1');
    expect(mergeSettings({ englishLevel: 'Advanced' }).englishLevel).toBe('c1');

    // 非法值回退默认 b1
    expect(mergeSettings({ englishLevel: 'native' }).englishLevel).toBe('b1');
    expect(mergeSettings({ englishLevel: 'fluent' }).englishLevel).toBe('b1');
    expect(mergeSettings({ englishLevel: 3 }).englishLevel).toBe('b1');
    expect(mergeSettings({ englishLevel: '' }).englishLevel).toBe('b1');

    expect(mergeSettings({ wordLensEnabled: false }).wordLensEnabled).toBe(false);
    expect(mergeSettings({ wordLensEnabled: true }).wordLensEnabled).toBe(true);
    expect(mergeSettings({ wordLensEnabled: 'false' }).wordLensEnabled).toBe(true);
    expect(mergeSettings({ wordLensEnabled: 0 }).wordLensEnabled).toBe(true);

    // 非法值回退到 base 中的非默认值
    const base = mergeSettings({ englishLevel: 'b2', wordLensEnabled: false });
    expect(mergeSettings({ englishLevel: 'expert', wordLensEnabled: 'yes' }, base)).toMatchObject({
      englishLevel: 'b2',
      wordLensEnabled: false,
    });
    // base 自身来自旧别名时，回退到映射后的 CEFR 级别
    const legacyBase = mergeSettings({ englishLevel: 'advanced' });
    expect(legacyBase.englishLevel).toBe('c1');
    expect(mergeSettings({ englishLevel: 'expert' }, legacyBase).englishLevel).toBe('c1');
    expect(mergeSettings({ englishLevel: 'beginner' }, legacyBase).englishLevel).toBe('a2');
    // 旧存储缺失这两个字段时补默认
    const legacy = mergeSettings({ ...createDefaultSettings(), englishLevel: undefined, wordLensEnabled: undefined });
    expect(legacy.englishLevel).toBe('b1');
    expect(legacy.wordLensEnabled).toBe(true);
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

describe('db · pdfFiles（PDF 原始字节持久化）', () => {
  it('数据库版本升为 4 并包含 pdfFiles / bookFiles / selectionAnnotations store；读写与删除', async () => {
    expect(DB_VERSION).toBe(5);
    const db = await getDB();
    expect(db.version).toBe(5);
    expect(Array.from(db.objectStoreNames)).toContain('pdfFiles');
    expect(Array.from(db.objectStoreNames)).toContain('bookFiles');
    expect(Array.from(db.objectStoreNames)).toContain('selectionAnnotations');

    const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 1, 2, 3, 250]);
    await putPdfFile({ bookId: 'pdf-1', data: bytes, size: bytes.byteLength, addedAt: 1234 });
    const loaded = await getPdfFile('pdf-1');
    expect(loaded).toBeDefined();
    expect(loaded!.bookId).toBe('pdf-1');
    expect(loaded!.size).toBe(bytes.byteLength);
    expect(loaded!.addedAt).toBe(1234);
    expect(Array.from(loaded!.data)).toEqual(Array.from(bytes));

    // 覆盖写入（同一本书重新导入）
    const next = new Uint8Array([37, 80, 68, 70, 45, 50, 46, 48]);
    await putPdfFile({ bookId: 'pdf-1', data: next, size: next.byteLength, addedAt: 5678 });
    expect(Array.from((await getPdfFile('pdf-1'))!.data)).toEqual(Array.from(next));

    await deletePdfFile('pdf-1');
    expect(await getPdfFile('pdf-1')).toBeUndefined();
    await deletePdfFile('missing');
    expect(await getPdfFile('missing')).toBeUndefined();
  });

  it('deleteBook 级联清理 pdfFiles，不影响其他书的 PDF 字节', async () => {
    await putBook(makeBook('a', 'PDF A'));
    await putBook(makeBook('b', 'PDF B'));
    const bytesA = new Uint8Array([1, 2, 3, 4]);
    const bytesB = new Uint8Array([5, 6, 7, 8]);
    await putPdfFile({ bookId: 'a', data: bytesA, size: 4, addedAt: 1 });
    await putPdfFile({ bookId: 'b', data: bytesB, size: 4, addedAt: 1 });

    await deleteBook('a');
    expect(await getBook('a')).toBeUndefined();
    expect(await getPdfFile('a')).toBeUndefined();
    expect(Array.from((await getPdfFile('b'))!.data)).toEqual(Array.from(bytesB));

    // 非 PDF 书删除同样安全（无 pdfFiles 记录）
    await putBook(makeBook('c', '普通书'));
    await expect(deleteBook('c')).resolves.toBeUndefined();
  });
});

describe('db · selectionAnnotations（任意选区标注，独立于旧 annotations）', () => {
  it('同组已有笔记时无笔记重复切换只改色并保留笔记，明确组删除才删除全部', async () => {
    const noted = makeSelection('noted', 'book-a', { note: '保留这条笔记', createdAt: 1 });
    const duplicate = makeSelection('duplicate', 'book-a', { color: 'blue', createdAt: 2 });
    await putSelectionAnnotation(noted);
    await putSelectionAnnotation(duplicate);
    const toggled = await toggleSelectionAnnotation({ ...duplicate, color: 'pink' });
    expect(toggled.annotation?.note).toBe('保留这条笔记');
    expect(toggled.annotation?.color).toBe('pink');
    expect((await getAllSelectionAnnotations()).map((item) => item.id)).toEqual(['noted']);
    expect(await deleteSelectionAnnotationGroup('noted')).toHaveLength(1);
    expect(await getAllSelectionAnnotations()).toEqual([]);
  });

  it('不同笔记内容不被重复去重静默删除，点纯色别名仍保留笔记主记录', async () => {
    const first = makeSelection('note-a', 'book-a', { note: '第一条笔记', createdAt: 1 });
    const second = makeSelection('note-b', 'book-a', { note: '第二条笔记', createdAt: 2 });
    await putSelectionAnnotation(first);
    await putSelectionAnnotation(second);
    const result = await toggleSelectionAnnotation({ ...makeSelection('plain', 'book-a'), color: 'pink' });
    expect(result.annotation?.note).toBe('第一条笔记');
    expect((await getAllSelectionAnnotations()).map((item) => item.note).sort()).toEqual(['第一条笔记', '第二条笔记']);
  });
  it('读写 / 按书查询 / 覆盖 / 删除；非法记录被拒绝', async () => {
    await putSelectionAnnotation(makeSelection('sel-1', 'book-a'));
    await putSelectionAnnotation(
      makeSelection('sel-2', 'book-a', {
        ranges: [
          { blockId: 1, start: 0, end: 3 },
          { blockId: 2, start: 1, end: 4 },
        ],
        quote: '跨块选区',
        note: '  一条笔记  ',
        color: 'green',
      }),
    );
    await putSelectionAnnotation(makeSelection('sel-3', 'book-b', { color: 'blue' }));
    const all = await getAllSelectionAnnotations();
    expect(all.map((a) => a.id).sort()).toEqual(['sel-1', 'sel-2', 'sel-3']);
    const forA = await getSelectionAnnotationsByBook('book-a');
    expect(forA).toHaveLength(2);
    expect(forA.find((a) => a.id === 'sel-2')).toMatchObject({
      quote: '跨块选区',
      note: '一条笔记',
      color: 'green',
      ranges: [
        { blockId: 1, start: 0, end: 3 },
        { blockId: 2, start: 1, end: 4 },
      ],
    });
    await putSelectionAnnotation(
      makeSelection('sel-1', 'book-a', { color: 'pink', note: '更新后的笔记', updatedAt: 9000 }),
    );
    expect((await getAllSelectionAnnotations()).find((a) => a.id === 'sel-1')).toMatchObject({
      color: 'pink',
      note: '更新后的笔记',
      updatedAt: 9000,
    });
    await deleteSelectionAnnotation('sel-1');
    expect(await getSelectionAnnotationsByBook('book-a')).toHaveLength(1);
    await expect(putSelectionAnnotation({ ...makeSelection('bad', 'book-a'), ranges: [] })).rejects.toThrow(
      '无效的选区标注',
    );
    expect(await getAllSelectionAnnotations()).toHaveLength(2);
  });

  it('deleteBook 级联清理选区标注与旧标注/进度/译文/PDF，保留其他书与历史 sessions', async () => {
    await putBook(makeBook('a'));
    await putBook(makeBook('b'));
    await putAnnotation(makeAnnotation('old-a', 'a', { type: 'note', note: '旧笔记' }));
    await putAnnotation(makeAnnotation('old-b', 'b'));
    await putSelectionAnnotation(makeSelection('sel-a', 'a'));
    await putSelectionAnnotation(makeSelection('sel-b', 'b'));
    await putProgress(makeProgress('a'));
    await putProgress(makeProgress('b'));
    await putTranslation(makeTranslation('a', 0, '简体中文', 0));
    await putTranslation(makeTranslation('b', 0, '简体中文', 0));
    await putPdfFile({ bookId: 'a', data: new Uint8Array([1]), size: 1, addedAt: 1 });
    await putSession(makeSession('s-a', 'a'));

    await deleteBook('a');
    expect(await getSelectionAnnotationsByBook('a')).toEqual([]);
    expect(await getAnnotationsByBook('a')).toEqual([]);
    expect(await getPdfFile('a')).toBeUndefined();
    expect(await getTranslations('a', 0, '简体中文')).toEqual([]);
    expect(await getProgress('a')).toBeUndefined();
    expect((await getAllSessions()).map((s) => s.id)).toContain('s-a');

    expect(await getSelectionAnnotationsByBook('b')).toHaveLength(1);
    expect(await getAnnotationsByBook('b')).toHaveLength(1);
    expect(await getTranslations('b', 0, '简体中文')).toHaveLength(1);
    expect(await getProgress('b')).toBeDefined();
  });

  it('从 v2 数据库升级到 v3：旧 books / annotations / progress / settings 保留，新增 selectionAnnotations', async () => {
    await closeDB();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const raw = req.result;
        raw.createObjectStore('books', { keyPath: 'id' });
        raw.createObjectStore('progress', { keyPath: 'bookId' });
        raw.createObjectStore('sessions', { keyPath: 'id' });
        const tr = raw.createObjectStore('translations', { keyPath: 'key' });
        tr.createIndex('byBook', ['bookId', 'chapterIndex', 'targetLanguage']);
        const an = raw.createObjectStore('annotations', { keyPath: 'id' });
        an.createIndex('byBook', 'bookId');
        raw.createObjectStore('settings', { keyPath: 'key' });
        raw.createObjectStore('pdfFiles', { keyPath: 'bookId' });
      };
      req.onsuccess = () => {
        const raw = req.result;
        const tx = raw.transaction(['books', 'annotations', 'progress', 'settings'], 'readwrite');
        tx.objectStore('books').put(makeBook('legacy', '旧版书'));
        tx.objectStore('annotations').put(
          makeAnnotation('legacy-ann', 'legacy', { type: 'note', text: '旧段落', note: '旧整段笔记' }),
        );
        tx.objectStore('progress').put(makeProgress('legacy', { anchorBlockId: 0, scrollRatio: 0.42 }));
        tx.objectStore('settings').put({
          ...createDefaultSettings(),
          key: 'app',
          reader: { ...DEFAULT_READER_PREFERENCES, theme: 'sepia' },
        });
        tx.oncomplete = () => {
          raw.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const db = await getDB();
    expect(db.version).toBe(5);
    expect(Array.from(db.objectStoreNames)).toContain('selectionAnnotations');
    expect(Array.from(db.objectStoreNames)).toContain('bookFiles');
    expect((await getBook('legacy'))?.title).toBe('旧版书');
    expect(await getAnnotationsByBook('legacy')).toMatchObject([
      { id: 'legacy-ann', type: 'note', note: '旧整段笔记', blockId: 0 },
    ]);
    expect((await getProgress('legacy'))?.scrollRatio).toBe(0.42);
    const settings = await getSettings();
    expect(settings.reader.theme).toBe('sepia');
    expect(settings.reader.layout).toBe('scroll');
    await putSelectionAnnotation(makeSelection('legacy-sel', 'legacy'));
    expect(await getSelectionAnnotationsByBook('legacy')).toHaveLength(1);
  });
});
