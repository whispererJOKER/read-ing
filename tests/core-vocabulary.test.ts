import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { VocabularyEntry } from '../src/types';
import {
  definitionFromCandidates,
  detectWordLanguage,
  lookupLexiconCandidates,
  normalizeLexiconToken,
} from '../src/lib/lexicon';
import {
  buildVocabularyCsv,
  buildVocabularyMarkdown,
  filterVocabularyEntries,
  isDuplicateVocabulary,
  normalizeVocabularyEntry,
  vocabularyExportStem,
  vocabularyLanguageLabel,
  vocabularyStatusCounts,
} from '../src/lib/vocabulary';
import {
  DB_NAME,
  DB_VERSION,
  closeDB,
  deleteBook,
  deleteVocabularyByBook,
  getAllVocabulary,
  getDB,
  putBook,
  putVocabulary,
} from '../src/lib/db';
import type { Book } from '../src/types';

function entry(overrides: Partial<VocabularyEntry> = {}): VocabularyEntry {
  return {
    id: 'v-1',
    word: 'lantern',
    normalizedWord: 'lantern',
    language: 'en',
    definition: 'n. 灯笼；提灯（CEFR A2）',
    context: 'The lantern in the upper window was lit.',
    contextBefore: 'on the sill',
    contextAfter: 'was lit',
    source: 'selection',
    bookId: 'book-1',
    chapterIndex: 0,
    blockId: 2,
    bookTitle: 'The Lantern Library',
    chapterTitle: '第一章',
    status: 'new',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeBook(id: string): Book {
  return {
    id,
    title: 'Test Book',
    author: '',
    description: '',
    language: 'en',
    format: 'epub',
    coverStyle: 0,
    totalWords: 1,
    addedAt: 1,
    chapters: [{ id: 'c', title: 'Ch', wordCount: 1, blocks: [{ id: 0, type: 'paragraph', html: '<p>hi</p>', text: 'hi', words: 1, wordStart: 0, wordEnd: 1 }] }],
  };
}

async function resetDB(): Promise<void> {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

describe('lexicon · 离线多语言候选聚合（保留 CEFR）', () => {
  it('英语候选来自 Word Lens/CEFR 并保留 CEFR 等级，释义不丢来源', () => {
    const candidates = lookupLexiconCandidates('lantern');
    const en = candidates.find((c) => c.language === 'en');
    expect(en).toBeDefined();
    expect(en!.cefr).toMatch(/^[ABC][12]$/);
    expect(en!.definitions[0].source).toContain('WordMaster');
    expect(en!.definitions[0].text).toContain('CEFR');
    expect(en!.definitions[0].text).toContain('灯');
  });

  it('多语言基础词表候选：法语/德语/西语/俄语/日语/韩语/中文可离线命中并按回退语言优先', () => {
    expect(lookupLexiconCandidates('livre').some((c) => c.language === 'fr') || lookupLexiconCandidates('livre').some((c) => c.language === 'en')).toBe(true);
    expect(lookupLexiconCandidates('Buch').some((c) => c.language === 'de')).toBe(true);
    expect(lookupLexiconCandidates('libro').some((c) => c.language === 'es')).toBe(true);
    expect(lookupLexiconCandidates('книга').some((c) => c.language === 'ru')).toBe(true);
    expect(lookupLexiconCandidates('読書').some((c) => c.language === 'ja')).toBe(true);
    expect(lookupLexiconCandidates('고양이').some((c) => c.language === 'ko')).toBe(true);
    const cat = lookupLexiconCandidates('猫', { fallbackLanguage: 'ja' });
    expect(cat.some((c) => c.language === 'ja' && c.definitions.some((d) => d.text.includes('ねこ')))).toBe(true);
    expect(cat.some((c) => c.language === 'zh')).toBe(true);
    expect(cat[0].language).toBe('ja');
    expect(lookupLexiconCandidates('绝对不存在的词XYZ')).toEqual([]);
    expect(detectWordLanguage('読書')).toBe('ja');
    expect(detectWordLanguage('고양이')).toBe('ko');
    expect(detectWordLanguage('книга')).toBe('ru');
    expect(detectWordLanguage('book', 'mixed')).toBe('en');
    expect(normalizeLexiconToken('  “Livres!”  ')).toBe('livres');
  });

  it('聚合本机生词本条目，按语言选择释义，不把候选说成完整词典', () => {
    const saved = [entry({ id: 'v-saved', word: 'serendipity', normalizedWord: 'serendipity', definition: '意外发现珍奇事物的运气', language: 'en' })];
    const candidates = lookupLexiconCandidates('serendipity', { saved });
    expect(candidates.some((c) => c.definitions.some((d) => d.source === '本机生词本'))).toBe(true);
    const def = definitionFromCandidates(candidates, 'en');
    expect(def).toContain('意外发现');
    const catDef = definitionFromCandidates(lookupLexiconCandidates('猫', { fallbackLanguage: 'ja' }), 'zh');
    expect(catDef).toContain('家猫');
    expect(lookupLexiconCandidates('x', { saved: [] })).toEqual([]);
  });
});

describe('vocabulary · 条目规范化、筛选、状态与可读导出', () => {
  it('normalize 接受无释义条目、补默认值、拒绝空 id/word', () => {
    const min = normalizeVocabularyEntry({ id: 'x', word: '  hello  ', language: 'en', source: 'selection', status: 'learning' }, 999);
    expect(min).toMatchObject({ id: 'x', word: 'hello', normalizedWord: 'hello', language: 'en', status: 'learning', createdAt: 999, updatedAt: 999 });
    expect(min!.definition).toBeUndefined();
    expect(normalizeVocabularyEntry({ id: '', word: 'x' })).toBeNull();
    expect(normalizeVocabularyEntry({ id: 'x', word: '   ' })).toBeNull();
    expect(normalizeVocabularyEntry(null)).toBeNull();
    const full = normalizeVocabularyEntry(entry({ status: 'mastered' }));
    expect(full).toMatchObject({ id: 'v-1', bookTitle: 'The Lantern Library', status: 'mastered', contextBefore: 'on the sill' });
  });

  it('去重按归一化单词 + 语言（忽略自身 id）；筛选/计数/排序正确', () => {
    const list = [
      entry(),
      entry({ id: 'v-2', word: 'Bonjour', normalizedWord: 'bonjour', language: 'fr', status: 'mastered', definition: '', updatedAt: 3000, bookTitle: 'French Book' }),
      entry({ id: 'v-3', word: '猫', normalizedWord: '猫', language: 'zh', status: 'learning', bookTitle: '中文书', updatedAt: 1500 }),
    ];
    expect(isDuplicateVocabulary(list, 'LANTERN', 'en')?.id).toBe('v-1');
    expect(isDuplicateVocabulary(list, 'lantern', 'fr')).toBeUndefined();
    expect(isDuplicateVocabulary(list, 'lantern', 'en', 'v-1' as string)).toBeUndefined();
    expect(vocabularyStatusCounts(list)).toEqual({ all: 3, new: 1, learning: 1, mastered: 1 });
    expect(filterVocabularyEntries(list, { status: 'learning' }).map((e) => e.id)).toEqual(['v-3']);
    expect(filterVocabularyEntries(list, { language: 'fr' }).map((e) => e.id)).toEqual(['v-2']);
    expect(filterVocabularyEntries(list, { query: 'lantern library' }).map((e) => e.id)).toEqual(['v-1']);
    expect(filterVocabularyEntries(list, { query: '中文书' }).map((e) => e.id)).toEqual(['v-3']);
    expect(filterVocabularyEntries(list, { sort: 'recent' }).map((e) => e.id)).toEqual(['v-2', 'v-1', 'v-3']);
    expect(vocabularyLanguageLabel('ja')).toBe('日本語');
    expect(vocabularyExportStem(new Date(2026, 0, 2, 3, 4))).toBe('read-ing-vocabulary-20260102-0304');
  });

  it('CSV 含 BOM/表头/转义与公式前缀；Markdown 包含释义/原句/来源/状态且空释义可导出', () => {
    const list = [
      entry({ context: 'say "hi", now\nnext line', definition: '=SUM(A1:A2)' }),
      entry({ id: 'v-note', word: '猫', language: 'zh', definition: undefined, context: undefined, contextBefore: undefined, contextAfter: undefined, bookId: undefined, bookTitle: undefined, source: 'manual', status: 'mastered' }),
    ];
    const csv = buildVocabularyCsv(list);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const header = csv.slice(1).split('\r\n')[0];
    expect(header).toBe('单词,语言,学习状态,释义,原句与上下文,来源,书籍,章节,添加时间,更新时间,ID');
    expect(csv).toContain('"on the sill ｜ say ""hi"", now\nnext line ｜ was lit"');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('选区收藏');
    expect(csv).toContain('手动添加');
    const md = buildVocabularyMarkdown(list, new Date('2026-12-30T00:00:00.000Z'));
    expect(md).toContain('# Read I.N.G 生词本');
    expect(md).toContain('### lantern · 新学');
    expect(md).toContain('### 猫 · 已掌握');
    expect(md).toContain('（暂无释义）');
    expect(md).toContain('原句/上下文');
    expect(buildVocabularyMarkdown([], new Date('2026-12-30T00:00:00.000Z'))).toContain('生词本为空');
  });
});

describe('db · vocabulary（v5 持久生词本）', () => {
  beforeEach(async () => {
    await resetDB();
  });

  it('DB v5 含 vocabulary store；读写/覆盖/删除/按书清理，deleteBook 级联清理生词', async () => {
    const db = await getDB();
    expect(DB_VERSION).toBe(5);
    expect(db.version).toBe(5);
    expect(Array.from(db.objectStoreNames)).toContain('vocabulary');
    await putVocabulary(entry({ id: 'a-1', bookId: 'a' }));
    await putVocabulary(entry({ id: 'a-2', bookId: 'a', word: 'night', language: 'en' }));
    await putVocabulary(entry({ id: 'b-1', bookId: 'b' }));
    await putVocabulary(entry({ id: 'manual-1', bookId: undefined, word: 'merci', language: 'fr', source: 'manual' }));
    expect((await getAllVocabulary()).map((v) => v.id).sort()).toEqual(['a-1', 'a-2', 'b-1', 'manual-1']);
    await putVocabulary(entry({ id: 'a-1', bookId: 'a', status: 'mastered' }));
    expect((await getAllVocabulary()).find((v) => v.id === 'a-1')?.status).toBe('mastered');
    await deleteVocabularyByBook('a');
    expect((await getAllVocabulary()).map((v) => v.id).sort()).toEqual(['b-1', 'manual-1']);

    await putBook(makeBook('book-x'));
    await putBook(makeBook('book-y'));
    await putVocabulary(entry({ id: 'x-1', bookId: 'book-x' }));
    await putVocabulary(entry({ id: 'y-1', bookId: 'book-y' }));
    await putVocabulary(entry({ id: 'global-1', bookId: undefined }));
    await deleteBook('book-x');
    expect((await getAllVocabulary()).map((v) => v.id).sort()).toEqual(['b-1', 'global-1', 'manual-1', 'y-1']);
  });
});
