import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DictionaryPackage, VocabularyEntry } from '../src/types';
import {
  DICTIONARY_LIMITS,
  normalizeDictionaryPackage,
  parseDictionaryPackageText,
} from '../src/lib/dictionaryPackages';
import { definitionFromCandidates, lookupLexiconCandidates } from '../src/lib/lexicon';
import { filterVocabularyEntries, normalizeVocabularyEntry } from '../src/lib/vocabulary';
import {
  DB_NAME,
  DB_VERSION,
  closeDB,
  commitBackupPlan,
  getDB,
  getDictionaryPackages,
  getSettings,
  putDictionaryPackages,
  putSettings,
} from '../src/lib/db';
import { createDefaultSettings } from '../src/lib/defaults';
import { buildBackupArchive, parseBackupZip, parseLegacyJson } from '../src/lib/backup';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

function makePkg(overrides: Partial<DictionaryPackage> = {}): DictionaryPackage {
  return {
    schema: 'read-ing-dictionary-v1',
    id: 'test-dictionary',
    name: '测试词典',
    language: 'en',
    license: 'CC0-1.0',
    sourceUrl: 'https://example.org/dictionaries/test-dictionary',
    attribution: 'Read I.N.G test fixture (original)',
    version: '1.0.0',
    entries: [
      { word: 'lantern', definitions: ['n. 提灯；灯笼'], ipa: '/ˈlæntərn/', examples: ['The lantern was lit.'] },
      { word: 'zzzqx', definitions: ['n. 测试专用词'] },
    ],
    ...overrides,
  };
}

function makeVocab(overrides: Partial<VocabularyEntry> = {}): VocabularyEntry {
  return {
    id: 'v-1',
    word: 'lantern',
    normalizedWord: 'lantern',
    language: 'en',
    definition: 'n. 灯笼',
    source: 'selection',
    status: 'new',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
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

beforeEach(async () => {
  await resetDB();
});

describe('dictionaryPackages · 词典包 schema 与许可校验', () => {
  it('接受合法 read-ing-dictionary-v1 包并规范化字段、保留导入时间', () => {
    const pkg = parseDictionaryPackageText(JSON.stringify(makePkg()));
    expect(pkg.schema).toBe('read-ing-dictionary-v1');
    expect(pkg.id).toBe('test-dictionary');
    expect(pkg.license).toBe('CC0-1.0');
    expect(pkg.entries).toHaveLength(2);
    expect(pkg.entries[0].examples).toEqual(['The lantern was lit.']);
    expect(typeof pkg.importedAt).toBe('number');
  });

  it('缺少任意必填元数据/许可占位/无效来源地址/空词条/空释义均拒绝', () => {
    const base = makePkg();
    for (const field of ['schema', 'id', 'name', 'language', 'license', 'sourceUrl', 'attribution', 'version', 'entries'] as const) {
      const raw = { ...base } as Record<string, unknown>;
      delete raw[field];
      expect(() => normalizeDictionaryPackage(raw), field).toThrow();
    }
    for (const license of ['unknown', 'N/A', '待定', '未声明', '']) {
      expect(() => normalizeDictionaryPackage({ ...base, license }), license).toThrow();
    }
    for (const sourceUrl of ['ftp://example.org/x', 'not-a-url', 'javascript:alert(1)']) {
      expect(() => normalizeDictionaryPackage({ ...base, sourceUrl }), sourceUrl).toThrow();
    }
    expect(() => normalizeDictionaryPackage({ ...base, entries: [] })).toThrow();
    expect(() => normalizeDictionaryPackage({ ...base, entries: [{ word: 'a', definitions: [] }] })).toThrow();
    expect(() => normalizeDictionaryPackage({ ...base, entries: [{ word: 'a', definitions: ['x', 'y', 'z', '1', '2', '3', '4', '5', '6'] }] })).toThrow();
    expect(() => normalizeDictionaryPackage({ ...base, id: '../evil' })).toThrow();
    expect(() => normalizeDictionaryPackage({ ...base, schema: 'other-v1' })).toThrow();
  });

  it('拒绝重复词条、无效 JSON、超大文件与超长词条', () => {
    const base = makePkg();
    expect(() =>
      normalizeDictionaryPackage({
        ...base,
        entries: [
          { word: 'Lantern', definitions: ['a'] },
          { word: ' lantern ', definitions: ['b'] },
        ],
      }),
    ).toThrow(/重复/);
    expect(() => parseDictionaryPackageText('{not json')).toThrow();
    expect(() => parseDictionaryPackageText('')).toThrow();
    const huge = JSON.stringify({ ...base, padding: 'x'.repeat(DICTIONARY_LIMITS.maxBytes + 10) });
    expect(() => parseDictionaryPackageText(huge)).toThrow(/2 MiB/);
    expect(() => normalizeDictionaryPackage({ ...base, entries: [{ word: 'x'.repeat(200), definitions: ['a'] }] })).toThrow();
  });
});

describe('lexicon · 生词本 > 内置可核源词表 > 导入词典包', () => {
  it('候选合并顺序：用户生词本优先，其次内置 Word Lens，再到导入包', () => {
    const saved = [makeVocab({ id: 'v-saved', word: 'lantern', normalizedWord: 'lantern', definition: '我的提灯笔记' })];
    const pkg = makePkg();
    const candidates = lookupLexiconCandidates('lantern', { saved, packages: [pkg] });
    const en = candidates.find((c) => c.language === 'en')!;
    expect(en.definitions[0].source).toBe('本机生词本');
    expect(en.definitions[0].text).toBe('我的提灯笔记');
    const sources = en.definitions.map((d) => d.source);
    expect(sources.findIndex((s) => s.includes('WordMaster'))).toBeGreaterThan(0);
    expect(sources.findIndex((s) => s.includes('测试词典') && s.includes('CC0-1.0'))).toBeGreaterThan(
      sources.findIndex((s) => s.includes('WordMaster')),
    );
    expect(definitionFromCandidates(candidates, 'en')).toContain('我的提灯笔记');
  });

  it('仅导入包命中的词可补释义并保留包名与许可证来源；无包时仍无命中', () => {
    const pkg = makePkg();
    expect(lookupLexiconCandidates('zzzqx')).toEqual([]);
    const candidates = lookupLexiconCandidates('zzzqx', { packages: [pkg] });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].definitions[0].text).toBe('n. 测试专用词');
    expect(candidates[0].definitions[0].source).toBe('测试词典 · CC0-1.0');
  });
});

describe('vocabulary · 可选 AI 缓存字段、无释义筛选与备份兼容', () => {
  it('normalize 保留可选 AI 缓存字段；旧条目无字段仍可用；仅看无释义按 definition 判断', () => {
    const withAi = normalizeVocabularyEntry({
      ...makeVocab({ id: 'v-ai' }),
      aiDefinition: 'AI 候选：提灯',
      aiDefinitionModel: 'mock-model',
      aiDefinitionAt: 12345,
    })!;
    expect(withAi.definition).toBe('n. 灯笼');
    expect(withAi.aiDefinition).toBe('AI 候选：提灯');
    expect(withAi.aiDefinitionModel).toBe('mock-model');
    expect(withAi.aiDefinitionAt).toBe(12345);

    const old = normalizeVocabularyEntry({ id: 'v-old', word: 'night', language: 'en' })!;
    expect(old.aiDefinition).toBeUndefined();
    expect(old.definition).toBeUndefined();

    const list = [
      makeVocab({ id: 'with-def', definition: '有释义' }),
      makeVocab({ id: 'no-def', word: 'night', definition: undefined, aiDefinition: 'AI 候选' }),
    ];
    expect(filterVocabularyEntries(list, { missingDefinition: true }).map((e) => e.id)).toEqual(['no-def']);
    expect(filterVocabularyEntries(list, { missingDefinition: false })).toHaveLength(2);
  });

  it('DB 仍为 v5：不新增 store，词典包与设置共用 settings store 的独立 key 且互不影响', async () => {
    const db = await getDB();
    expect(DB_VERSION).toBe(5);
    expect(db.version).toBe(5);
    expect(Array.from(db.objectStoreNames)).not.toContain('dictionaries');
    await putSettings({ ...createDefaultSettings(), ai: { ...createDefaultSettings().ai, apiKey: 'sk-keep' } });
    const pkg = makePkg();
    await putDictionaryPackages([pkg]);
    expect(await getDictionaryPackages()).toEqual([pkg]);
    const settings = await getSettings();
    expect(settings.ai.apiKey).toBe('sk-keep');
    expect((await getDictionaryPackages())[0].license).toBe('CC0-1.0');
  });

  it('完整备份往返包含词典包与生词 AI 缓存字段、排除 apiKey；旧版无词典包备份可读', async () => {
    const settings = createDefaultSettings();
    settings.ai.apiKey = 'sk-NOT-EXPORTED';
    const pkg = makePkg();
    const vocab = makeVocab({ aiDefinition: 'AI 缓存释义', aiDefinitionModel: 'mock-model', aiDefinitionAt: 2222 });
    const archive = await buildBackupArchive({
      appVersion: '1.9.0',
      exportedAt: '2026-12-31T00:00:00.000Z',
      settings,
      books: [],
      progress: [],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
      vocabulary: [vocab],
      dictionaries: [pkg],
      bookFiles: [],
      pdfFiles: [],
    });
    expect(archive.manifest.summary.dictionaries).toBe(1);
    expect(archive.manifest.files.some((f) => f.role === 'dictionaries' && f.path === 'data/dictionaries.json')).toBe(true);
    const parsed = await parseBackupZip(archive.data);
    expect(parsed.dictionaries).toEqual([pkg]);
    expect(parsed.vocabulary[0]).toMatchObject({ aiDefinition: 'AI 缓存释义', aiDefinitionModel: 'mock-model', aiDefinitionAt: 2222 });
    const rawJson = JSON.stringify({ manifest: archive.manifest, dictionaries: parsed.dictionaries, vocabulary: parsed.vocabulary });
    expect(rawJson).not.toContain('sk-NOT-EXPORTED');

    const oldArchive = await buildBackupArchive({
      appVersion: '1.8.0',
      exportedAt: '2026-12-31T00:00:00.000Z',
      settings: createDefaultSettings(),
      books: [],
      progress: [],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
      vocabulary: [],
      bookFiles: [],
      pdfFiles: [],
    });
    expect(oldArchive.manifest.files.some((f) => f.role === 'dictionaries')).toBe(false);
    const oldParsed = await parseBackupZip(oldArchive.data);
    expect(oldParsed.dictionaries).toEqual([]);
  });

  it('旧版 JSON 备份可按可选字段读取生词 AI 缓存，缺省词典包为空', async () => {
    const payload = await parseLegacyJson(
      enc(
        JSON.stringify({
          app: 'Read I.N.G',
          version: 1,
          exportedAt: '2026-12-30T00:00:00.000Z',
          settings: {},
          books: [],
          progress: [],
          sessions: [],
          annotations: [],
          vocabulary: [makeVocab({ aiDefinition: '旧 JSON AI', aiDefinitionModel: 'm' })],
        }),
      ),
    );
    expect(payload.dictionaries).toEqual([]);
    expect(payload.vocabulary[0].aiDefinition).toBe('旧 JSON AI');
  });

  it('commitBackupPlan：replace 写入/清理词典包，merge 跳过同 id 并补充新包', async () => {
    const pkgA = makePkg({ id: 'pkg-a', name: '词典 A' });
    const pkgB = makePkg({ id: 'pkg-b', name: '词典 B' });
    const empty = {
      books: [],
      bookFiles: [],
      pdfFiles: [],
      progress: [],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
      vocabulary: [],
    };
    const replaceSummary = await commitBackupPlan({
      ...empty,
      dictionaries: [pkgA, pkgB],
      settings: createDefaultSettings(),
      replace: true,
    });
    expect(replaceSummary.dictionaryPackagesAdded).toBe(2);
    expect((await getDictionaryPackages()).map((p) => p.id)).toEqual(['pkg-a', 'pkg-b']);

    const mergeSummary = await commitBackupPlan({
      ...empty,
      dictionaries: [pkgA, makePkg({ id: 'pkg-c', name: '词典 C' })],
      replace: false,
    });
    expect(mergeSummary.dictionaryPackagesAdded).toBe(1);
    expect(mergeSummary.dictionaryPackagesSkipped).toBe(1);
    expect((await getDictionaryPackages()).map((p) => p.id).sort()).toEqual(['pkg-a', 'pkg-b', 'pkg-c']);

    const replaceAgain = await commitBackupPlan({
      ...empty,
      dictionaries: [],
      settings: createDefaultSettings(),
      replace: true,
    });
    expect(replaceAgain.dictionaryPackagesAdded).toBe(0);
    expect(await getDictionaryPackages()).toEqual([]);
  });
});
