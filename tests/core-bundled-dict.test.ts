import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DictionaryPackage, VocabularyEntry } from '../src/types';
import {
  BUNDLED_DICTIONARY_INFO,
  lookupBundledDictionary,
  lookupBundledDictionaryTerms,
  resetBundledDictionaryCache,
} from '../src/lib/bundledDictionary';
import { definitionFromCandidates, lookupLexiconCandidates, lookupLexiconCandidatesAsync } from '../src/lib/lexicon';
import { fillMissingVocabularyDefinitions, hasVocabularyDefinition } from '../src/lib/vocabularyFill';

const root = process.cwd();
const dictDir = path.join(root, 'public', 'dict', 'freedict-en-zh');
const manifest = JSON.parse(fs.readFileSync(path.join(dictDir, 'manifest.json'), 'utf8'));
const BASE = 'http://bundled.test/';
const requested: string[] = [];

function realBundledFetch(url: string | URL | Request): Promise<Response> {
  const href = String(url);
  requested.push(href);
  if (!href.startsWith(`${BASE}dict/freedict-en-zh/`)) return Promise.resolve(new Response('not found', { status: 404 }));
  const file = path.join(dictDir, href.slice(`${BASE}dict/freedict-en-zh/`.length));
  if (!fs.existsSync(file)) return Promise.resolve(new Response('not found', { status: 404 }));
  return Promise.resolve(new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } }));
}

const loader = { baseUrl: BASE, fetchImpl: realBundledFetch as unknown as typeof fetch };

function vocab(overrides: Partial<VocabularyEntry> = {}): VocabularyEntry {
  return {
    id: 'v-1',
    word: 'futile',
    normalizedWord: 'futile',
    language: 'en',
    source: 'selection',
    status: 'new',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

beforeEach(() => {
  resetBundledDictionaryCache();
  requested.length = 0;
});

describe('bundled dictionary · FreeDict+WikDict 数据完整性与许可', () => {
  it('常量与 public/dict manifest/precache 一致，27 分片文件、字节数、词条/义项数可核验', () => {
    expect(manifest.schema).toBe('read-ing-bundled-dictionary-v1');
    expect(manifest.id).toBe(BUNDLED_DICTIONARY_INFO.id);
    expect(manifest.name).toBe(BUNDLED_DICTIONARY_INFO.name);
    expect(manifest.license).toBe(BUNDLED_DICTIONARY_INFO.license);
    expect(manifest.license).toBe('CC BY-SA 4.0');
    expect(manifest.sourceUrl).toBe(BUNDLED_DICTIONARY_INFO.sourceUrl);
    expect(manifest.sourceVersion).toBe(BUNDLED_DICTIONARY_INFO.sourceVersion);
    expect(manifest.sourceBytes).toBe(BUNDLED_DICTIONARY_INFO.sourceBytes);
    expect(manifest.sourceSha256).toBe(BUNDLED_DICTIONARY_INFO.sourceSha256);
    expect(manifest.entryCount).toBe(BUNDLED_DICTIONARY_INFO.entryCount);
    expect(manifest.senseCount).toBe(BUNDLED_DICTIONARY_INFO.senseCount);
    expect(Object.keys(manifest.shards)).toHaveLength(BUNDLED_DICTIONARY_INFO.shardCount);

    const precache = JSON.parse(fs.readFileSync(path.join(root, 'public', 'dict', 'precache.json'), 'utf8'));
    expect(precache.files).toHaveLength(Object.keys(manifest.shards).length + 1);
    expect(precache.files[0]).toBe('freedict-en-zh/manifest.json');
    for (const file of precache.files) {
      expect(fs.existsSync(path.join(root, 'public', 'dict', file)), file).toBe(true);
    }

    let entries = 0;
    let senses = 0;
    let bytes = 0;
    for (const [shard, info] of Object.entries(manifest.shards as Record<string, { file: string; entries: number; bytes: number }>)) {
      const buf = fs.readFileSync(path.join(dictDir, info.file));
      bytes += buf.length;
      expect(buf.length).toBe(info.bytes);
      const data = JSON.parse(buf.toString('utf8'));
      expect(data.schema).toBe('read-ing-bundled-dict-shard-v1');
      expect(data.shard).toBe(shard);
      expect(Object.keys(data.entries)).toHaveLength(info.entries);
      entries += info.entries;
      for (const [, entry] of Object.entries(data.entries as Record<string, { w: string; s: Array<[string, string[]]> }>)) {
        expect(entry.w.length).toBeGreaterThan(0);
        expect(entry.s.length).toBeGreaterThan(0);
        senses += entry.s.length;
        for (const [, translations] of entry.s) {
          expect(translations.length).toBeGreaterThan(0);
          expect(translations.some((text) => /[\u3400-\u9fff]/.test(text)), `${entry.w} 应有中文释义`).toBe(true);
        }
      }
    }
    expect(bytes).toBe(BUNDLED_DICTIONARY_INFO.shardBytes);
    expect(entries).toBe(manifest.entryCount);
    expect(senses).toBe(manifest.senseCount);
    expect(precache.files).toEqual([
      'freedict-en-zh/manifest.json',
      ...Object.values(manifest.shards as Record<string, { file: string }>).map((info) => `freedict-en-zh/${info.file}`),
    ]);
  });

  it('数据许可与归属文件随仓库保留（CC BY-SA 4.0 原文、NOTICE 含来源/版本/修改说明）', () => {
    const notice = fs.readFileSync(path.join(dictDir, 'NOTICE.md'), 'utf8');
    expect(notice).toContain('CC BY-SA 4.0');
    expect(notice).toContain('https://download.freedict.org/generated/eng-zho/eng-zho.tei');
    expect(notice).toContain(manifest.sourceVersion);
    expect(notice).toContain(manifest.sourceSha256);
    expect(notice).toContain('scripts/build-freedict-en-zh.mjs');
    expect(notice).toContain('No definitions were machine-translated');
    const license = fs.readFileSync(path.join(dictDir, 'LICENSE-CC-BY-SA-4.0.txt'), 'utf8');
    expect(license).toContain('Attribution-ShareAlike 4.0 International');
    expect(license).toContain('Creative Commons Corporation');
    const script = fs.readFileSync(path.join(root, 'scripts', 'build-freedict-en-zh.mjs'), 'utf8');
    expect(script).toContain('bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797');
    expect(script).toContain('9261275');
    expect(script).toContain('19345');
  });
});

describe('bundled dictionary · 按需分片加载与安全校验', () => {
  it('只加载命中的首字母分片并缓存；大小写/标点归一化命中；中文查询不发请求', async () => {
    const hit = await lookupBundledDictionary('  Ubiquitous! ', loader);
    expect(hit?.word).toBe('ubiquitous');
    expect(hit?.normalizedWord).toBe('ubiquitous');
    expect(hit?.senses[0].translations.join('')).toContain('无处不在');
    expect(requested).toEqual([`${BASE}dict/freedict-en-zh/u.json`]);
    await lookupBundledDictionary('ubiquitous', loader);
    await lookupBundledDictionary('unique', loader);
    expect(requested).toEqual([`${BASE}dict/freedict-en-zh/u.json`]);

    const phrase = await lookupBundledDictionary('Make up', loader);
    expect(phrase?.word).toBe('make up');
    expect(phrase?.senses[0].translations).toContain('化妆');

    const before = requested.length;
    expect(await lookupBundledDictionary('猫', loader)).toBeNull();
    expect(await lookupBundledDictionary('', loader)).toBeNull();
    expect(requested.length).toBe(before);
    expect(await lookupBundledDictionary('zzzqx', loader)).toBeNull();
  });

  it('多词查询按分片合并请求且每个分片只取一次', async () => {
    const hits = await lookupBundledDictionaryTerms(['futile', 'fable', 'algorithm', 'not-a-real-word-xyz'], loader);
    expect([...hits.keys()].sort()).toEqual(['algorithm', 'fable', 'futile']);
    expect(requested.sort()).toEqual([
      `${BASE}dict/freedict-en-zh/a.json`,
      `${BASE}dict/freedict-en-zh/f.json`,
      `${BASE}dict/freedict-en-zh/n.json`,
    ]);
  });

  it('损坏/异常/超限/404 分片返回 null 且错误后可重试', async () => {
    let calls = 0;
    const flakyFetch = async (url: string | URL | Request): Promise<Response> => {
      calls += 1;
      const href = String(url);
      if (href.endsWith('/q.json')) return new Response('{not json', { status: 200 });
      if (href.endsWith('/w.json')) {
        return new Response(
          JSON.stringify({ schema: 'wrong-schema', shard: 'w', entries: { w: { w: 'w', s: [['n', ['x']]] } } }),
          { status: 200 },
        );
      }
      if (calls === 3) return new Response('offline', { status: 500 });
      return new Response(
        JSON.stringify({ schema: 'read-ing-bundled-dict-shard-v1', shard: 'r', entries: { read: { w: 'read', s: [['v', ['读']]] } } }),
        { status: 200 },
      );
    };
    const opts = { baseUrl: BASE, fetchImpl: flakyFetch as unknown as typeof fetch };
    expect(await lookupBundledDictionary('quiet', opts)).toBeNull();
    expect(await lookupBundledDictionary('wrong', opts)).toBeNull();
    expect(await lookupBundledDictionary('read', opts)).toBeNull();
    const retry = await lookupBundledDictionary('read', opts);
    expect(retry?.senses[0].translations).toEqual(['读']);
  });
});

describe('lexicon · 内置 FreeDict 候选与既有优先级/CEFR/词典包兼容', () => {
  it('同步聚合不触发分片请求，CEFR 与用户词典包行为不变', () => {
    const candidates = lookupLexiconCandidates('lantern');
    const en = candidates.find((c) => c.language === 'en');
    expect(en?.cefr).toMatch(/^[ABC][12]$/);
    expect(en?.definitions[0].source).toContain('WordMaster');
    expect(requested).toEqual([]);
  });

  it('异步聚合追加内置候选但优先级低于生词本、CEFR 词表与用户词典包', async () => {
    const saved = [vocab({ id: 'v-saved', word: 'lantern', normalizedWord: 'lantern', definition: '我的提灯笔记' })];
    const pkg: DictionaryPackage = {
      schema: 'read-ing-dictionary-v1',
      id: 'test-dictionary',
      name: '测试词典',
      language: 'en',
      license: 'CC0-1.0',
      sourceUrl: 'https://example.org/dictionaries/test-dictionary',
      attribution: 'Read I.N.G test fixture (original)',
      version: '1.0.0',
      entries: [{ word: 'lantern', definitions: ['n. 提灯（测试包）'] }],
    };
    const candidates = await lookupLexiconCandidatesAsync('lantern', { saved, packages: [pkg], fallbackLanguage: 'en', bundled: loader });
    const en = candidates.find((c) => c.language === 'en')!;
    expect(en.cefr).toMatch(/^[ABC][12]$/);
    const sources = en.definitions.map((d) => d.source);
    expect(sources[0]).toBe('本机生词本');
    const cefrIndex = sources.findIndex((s) => s.includes('WordMaster'));
    const pkgIndex = sources.findIndex((s) => s.includes('测试词典'));
    const bundledIndex = sources.findIndex((s) => s.includes('FreeDict+WikDict'));
    expect(cefrIndex).toBeGreaterThan(0);
    expect(pkgIndex).toBeGreaterThan(cefrIndex);
    expect(bundledIndex).toBeGreaterThan(pkgIndex);
    const definition = definitionFromCandidates(candidates, 'en');
    expect(definition).toContain('我的提灯笔记');
    // 仅按 lantern 命中；已请求 l.json
    expect(requested).toEqual([`${BASE}dict/freedict-en-zh/l.json`]);
  });

  it('内置词典覆盖 CEFR 词表之外的词并保留 CC BY-SA 4.0 来源；不存在的词仍无命中', async () => {
    for (const word of ['futile', 'taxonomy', 'quill']) {
      const candidates = await lookupLexiconCandidatesAsync(word, { fallbackLanguage: 'en', bundled: loader });
      const en = candidates.find((c) => c.language === 'en');
      expect(en, word).toBeDefined();
      expect(en!.definitions.some((d) => d.source === 'FreeDict+WikDict 英汉词典 · CC BY-SA 4.0')).toBe(true);
      const def = definitionFromCandidates(candidates, 'en');
      expect(def && def.length > 0).toBe(true);
    }
    const futile = await lookupLexiconCandidatesAsync('futile', { fallbackLanguage: 'en', bundled: loader });
    expect(definitionFromCandidates(futile, 'en')).toContain('徒劳');
    const missing = await lookupLexiconCandidatesAsync('zzzqx', { fallbackLanguage: 'en', bundled: loader });
    expect(missing).toEqual([]);
  });

  it('非英语查询/词条不追加英语内置候选；仅占位释义不返回占位文本', async () => {
    const before = requested.length;
    const fr = await lookupLexiconCandidatesAsync('subpoena', { fallbackLanguage: 'fr', bundled: loader });
    expect(requested.length).toBe(before);
    expect(fr).toEqual([]);

    const placeholderOnly = lookupLexiconCandidates('zzzqx', {
      saved: [vocab({ word: 'zzzqx', normalizedWord: 'zzzqx' })],
    });
    expect(placeholderOnly.length).toBe(1);
    expect(definitionFromCandidates(placeholderOnly, 'en')).toBeUndefined();

    const empty = await lookupLexiconCandidatesAsync('zzzqx', {
      fallbackLanguage: 'en',
      saved: [vocab({ word: 'zzzqx', normalizedWord: 'zzzqx' })],
      bundled: loader,
    });
    expect(definitionFromCandidates(empty, 'en')).toBeUndefined();
  });
});

describe('vocabulary batch fill · 仅补空释义、不覆盖已有释义、仅本地', () => {
  it('只更新空释义词条并保留其余字段；已有释义、AI 缓存与未命中词不被改写', async () => {
    const existing = vocab({ id: 'v-existing', word: 'lantern', definition: '手动笔记：灯笼', updatedAt: 1234 });
    const emptyWithAi = vocab({
      id: 'v-futile',
      word: 'futile',
      context: 'It was a futile attempt.',
      contextBefore: 'before',
      contextAfter: 'after',
      bookId: 'book-1',
      bookTitle: 'Test Book',
      chapterIndex: 2,
      blockId: 5,
      aiDefinition: 'AI 候选未采用',
      aiDefinitionModel: 'mock-model',
      aiDefinitionAt: 77,
    });
    const whitespace = vocab({ id: 'v-space', word: 'ubiquitous', definition: '   ' });
    const unknown = vocab({ id: 'v-unknown', word: 'zzzqx' });
    const french = vocab({ id: 'v-fr', word: 'subpoena', language: 'fr' });
    const entries = [existing, emptyWithAi, whitespace, unknown, french];
    const result = await fillMissingVocabularyDefinitions(entries, { bundled: loader, now: 9999 });

    expect(result.keptExisting.map((e) => e.id)).toEqual(['v-existing']);
    expect(result.keptExisting[0]).toBe(existing);
    expect(result.updated.map((e) => e.id).sort()).toEqual(['v-futile', 'v-space']);
    expect(result.notFound.map((e) => e.id).sort()).toEqual(['v-fr', 'v-unknown']);

    const filled = result.updated.find((e) => e.id === 'v-futile')!;
    expect(filled.definition).toContain('徒劳');
    expect(filled.updatedAt).toBe(9999);
    expect(filled).toMatchObject({
      word: 'futile',
      normalizedWord: 'futile',
      language: 'en',
      context: 'It was a futile attempt.',
      contextBefore: 'before',
      contextAfter: 'after',
      bookId: 'book-1',
      bookTitle: 'Test Book',
      chapterIndex: 2,
      blockId: 5,
      aiDefinition: 'AI 候选未采用',
      aiDefinitionModel: 'mock-model',
      aiDefinitionAt: 77,
      createdAt: 1000,
    });
    const ubiquitous = result.updated.find((e) => e.id === 'v-space')!;
    expect(ubiquitous.definition).toContain('无处不在');
    // 所有请求都只指向同源静态词典分片，没有跨域/AI 请求。
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.every((url) => url.startsWith(`${BASE}dict/freedict-en-zh/`))).toBe(true);
    // zzzqx 未命中；非英语词条未触发内置英汉查询；已有释义条目不触发查询。
    expect(requested.some((url) => url.endsWith('/z.json'))).toBe(true);
    expect(requested.some((url) => url.endsWith('/s.json'))).toBe(false);
    expect(requested.some((url) => url.endsWith('/l.json'))).toBe(false);
  });

  it('已有释义永不被 resolver 返回值覆盖；resolver 异常按未找到处理', async () => {
    const entries = [
      vocab({ id: 'a', word: 'lantern', definition: '保留我' }),
      vocab({ id: 'b', word: 'futile' }),
      vocab({ id: 'c', word: 'taxonomy' }),
    ];
    const seen: string[] = [];
    const result = await fillMissingVocabularyDefinitions(entries, {
      now: 5555,
      lookup: async (entry) => {
        seen.push(entry.word);
        if (entry.word === 'taxonomy') throw new Error('boom');
        return 'n. 不应覆盖已有';
      },
    });
    expect(seen).toEqual(['futile', 'taxonomy']);
    expect(result.keptExisting.map((e) => e.id)).toEqual(['a']);
    expect(result.keptExisting[0].definition).toBe('保留我');
    expect(result.updated.map((e) => e.id)).toEqual(['b']);
    expect(result.updated[0].definition).toBe('n. 不应覆盖已有');
    expect(result.notFound.map((e) => e.id)).toEqual(['c']);
  });

  it('用户导入词典包仍可优先补空（含非英语词条），且不覆盖已有释义', async () => {
    const pkg: DictionaryPackage = {
      schema: 'read-ing-dictionary-v1',
      id: 'fr-pkg',
      name: 'Français 测试包',
      language: 'fr',
      license: 'CC0-1.0',
      sourceUrl: 'https://example.org/fr-pkg',
      attribution: 'original test fixture',
      version: '1.0.0',
      entries: [{ word: 'subpoena', definitions: ['n. 测试法语释义（词典包）'] }],
    };
    const result = await fillMissingVocabularyDefinitions(
      [vocab({ id: 'fr', word: 'subpoena', language: 'fr' }), vocab({ id: 'en', word: 'subpoena', language: 'en', definition: '原有释义' })],
      { packages: [pkg], bundled: loader, now: 42 },
    );
    expect(result.updated).toHaveLength(1);
    expect(result.updated[0].definition).toBe('n. 测试法语释义（词典包）');
    expect(result.keptExisting[0].definition).toBe('原有释义');
    expect(hasVocabularyDefinition(result.updated[0])).toBe(true);
  });
});
