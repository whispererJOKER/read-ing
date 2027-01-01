import type { DictionaryPackage, VocabularyEntry } from '../types';
import { lensGloss, lookupWordLens, type WordLensEntry } from './wordLens';
import { STARTER_LEXICON } from './lexiconData';
import { normalizeLexiconToken } from './lexiconNormalize';
import {
  BUNDLED_DICTIONARY_SOURCE,
  lookupBundledDictionaryTerms,
  type BundledDictionaryHit,
  type BundledDictionaryLoaderOptions,
} from './bundledDictionary';

export { normalizeLexiconToken } from './lexiconNormalize';

export interface LexiconDefinition {
  text: string;
  source: string;
  cefr?: string;
  pos?: string;
  phonetic?: string;
  example?: string;
}

export interface LexiconCandidate {
  word: string;
  language: string;
  normalizedWord: string;
  definitions: LexiconDefinition[];
  cefr?: string;
}

export const LEXICON_LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  zh: '中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский',
  und: '未识别',
};

const STARTER_INDEX = new Map<string, typeof STARTER_LEXICON>();
for (const entry of STARTER_LEXICON) {
  const key = `${entry.language}:${normalizeLexiconToken(entry.word)}`;
  const list = STARTER_INDEX.get(key);
  if (list) list.push(entry);
  else STARTER_INDEX.set(key, [entry]);
}

export function detectWordLanguage(word: string, fallback?: string): string {
  const text = String(word ?? '');
  const fb = fallback && fallback !== 'mixed' ? fallback : '';
  const normalized = normalizeLexiconToken(text);
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  if (/[\u4e00-\u9fff]/.test(text)) {
    const has = (lang: string) => STARTER_INDEX.has(`${lang}:${normalized}`);
    if (fb === 'ja' && has('ja')) return 'ja';
    if (fb === 'zh' && has('zh')) return 'zh';
    if (has('zh') && !has('ja')) return 'zh';
    if (has('ja') && !has('zh')) return 'ja';
    return fb === 'ja' ? 'ja' : 'zh';
  }
  if (/[a-z]/i.test(text)) {
    const langs = ['en', 'fr', 'de', 'es'];
    const hits = langs.filter((lang) => STARTER_INDEX.has(`${lang}:${normalized}`));
    if (fb && hits.includes(fb)) return fb;
    if (hits.includes('en')) return 'en';
    if (hits.length > 0) return hits[0];
    return fb && langs.includes(fb) ? fb : 'en';
  }
  return fb || 'und';
}

export function extractLookupTerms(text: string, maxTerms = 6): string[] {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  const whole = normalizeLexiconToken(raw);
  const out: string[] = [];
  const push = (value: string) => {
    const token = normalizeLexiconToken(value);
    if (token && token.length <= 40 && !out.includes(token)) out.push(token);
  };
  if (whole && whole.length <= 40) push(whole);
  const parts = raw.split(/[\s,.;:!?，。；：！？、"'“”‘’()（）\[\]{}<>《》\n\r]+/u);
  for (const part of parts) {
    if (out.length >= maxTerms) break;
    push(part);
  }
  if (whole) push(whole);
  return out.slice(0, maxTerms);
}

function fromWordLens(entry: WordLensEntry, matched: string): LexiconCandidate {
  const cefr = entry.level.toUpperCase();
  const gloss = lensGloss(entry);
  const full = entry.senses
    .slice(0, 4)
    .map((sense) => `${sense.pos ? `${sense.pos} ` : ''}${sense.zh}`)
    .join('；');
  return {
    word: entry.word,
    language: 'en',
    normalizedWord: normalizeLexiconToken(matched) || entry.word,
    cefr,
    definitions: [
      {
        text: `${full || gloss}（CEFR ${cefr}）`,
        source: 'WordMaster / CEFR-J / Octanove',
        cefr,
        pos: entry.senses[0]?.pos,
        phonetic: entry.phonetic,
        example: entry.example,
      },
    ],
  };
}

export interface LexiconLookupOptions {
  saved?: VocabularyEntry[];
  fallbackLanguage?: string;
  maxCandidates?: number;
  packages?: DictionaryPackage[];
  /** Bundled dictionary loader overrides (tests) or false to disable the bundled FreeDict shard lookup. */
  bundled?: BundledDictionaryLoaderOptions | false;
}

export function fromBundledDictionary(hit: BundledDictionaryHit, matched: string): LexiconCandidate {
  const definitions: LexiconDefinition[] = [];
  for (const sense of hit.senses.slice(0, 4)) {
    const text = sense.translations.slice(0, 4).join('；');
    if (!text) continue;
    definitions.push({
      text: sense.pos ? `${sense.pos}. ${text}` : text,
      source: BUNDLED_DICTIONARY_SOURCE,
      pos: sense.pos || undefined,
    });
  }
  return {
    word: hit.word,
    language: 'en',
    normalizedWord: normalizeLexiconToken(matched) || hit.normalizedWord,
    definitions,
  };
}

/**
 * 离线多语言词汇候选聚合（同步基础层）：本机生词本 > Word Lens CEFR 英语词表 / 项目原创多语言基础词表 > 本地导入词典包。
 * 不联网、不声称穷尽所有词典；无命中时返回空数组，条目仍可无释义收藏。
 * 内置 FreeDict 英汉词典分片按需异步加载，见 `lookupLexiconCandidatesAsync`。
 */
export function lookupLexiconCandidates(
  query: string,
  options: LexiconLookupOptions = {},
): LexiconCandidate[] {
  const maxCandidates = options.maxCandidates ?? 6;
  const terms = extractLookupTerms(query);
  const candidates = new Map<string, LexiconCandidate>();
  const add = (candidate: LexiconCandidate) => {
    if (candidates.size >= maxCandidates) return;
    const key = `${candidate.normalizedWord}:${candidate.language}`;
    const existing = candidates.get(key);
    if (!existing) {
      candidates.set(key, { ...candidate, definitions: [...candidate.definitions] });
      return;
    }
    if (!existing.cefr && candidate.cefr) existing.cefr = candidate.cefr;
    for (const def of candidate.definitions) {
      if (!existing.definitions.some((d) => d.text === def.text && d.source === def.source)) existing.definitions.push(def);
    }
  };
  // 1) 用户生词本优先（含仅有 AI 缓存的条目，缓存不冒充已有释义）
  for (const saved of options.saved ?? []) {
    const norm = saved.normalizedWord || normalizeLexiconToken(saved.word);
    if (!terms.includes(norm)) continue;
    add({
      word: saved.word,
      language: saved.language,
      normalizedWord: norm,
      definitions: [
        {
          text: saved.definition?.trim() || '（生词本已收藏，暂无释义）',
          source: '本机生词本',
          pos: undefined,
        },
      ],
    });
  }
  // 2) 内置可核源词表（Word Lens CEFR + 原创基础词表）
  for (const term of terms) {
    const lens = lookupWordLens(term);
    if (lens) add(fromWordLens(lens, term));
    const starterMatches = STARTER_LEXICON.filter((e) => normalizeLexiconToken(e.word) === term);
    const ordered = options.fallbackLanguage
      ? [...starterMatches.filter((e) => e.language === options.fallbackLanguage), ...starterMatches.filter((e) => e.language !== options.fallbackLanguage)]
      : starterMatches;
    for (const entry of ordered) {
      add({
        word: entry.word,
        language: entry.language,
        normalizedWord: term,
        definitions: [{ text: entry.definition, source: '项目内置多语言基础词表（原创）', pos: entry.pos, example: entry.example }],
      });
    }
  }
  // 3) 本地导入词典包（用户导入；保留包名与许可证来源）
  for (const pkg of options.packages ?? []) {
    if (!pkg || !Array.isArray(pkg.entries)) continue;
    const source = `${pkg.name} · ${pkg.license}`;
    for (const term of terms) {
      const entry = pkg.entries.find((item) => normalizeLexiconToken(item.word) === term);
      if (!entry) continue;
      add({
        word: entry.word,
        language: pkg.language,
        normalizedWord: term,
        definitions: entry.definitions.map((def) => ({
          text: def,
          source,
          phonetic: entry.ipa,
          example: entry.examples?.[0],
        })),
      });
    }
  }
  return [...candidates.values()];
}

/**
 * 异步离线查词：在同步基础层之上按需加载内置 FreeDict 英汉词典分片（同源静态资源，只加载命中的首字母分片）。
 * 内置词典优先级低于本机生词本、Word Lens CEFR / 原创基础词表与用户导入词典包；同词候选会合并释义并保留来源。
 */
export async function lookupLexiconCandidatesAsync(
  query: string,
  options: LexiconLookupOptions = {},
): Promise<LexiconCandidate[]> {
  const base = lookupLexiconCandidates(query, options);
  if (options.bundled === false) return base;
  // 内置词典是英汉词典：非英语词条/查询不追加英语候选，避免把英语同形词误当释义。
  const fallbackLanguage = (options.fallbackLanguage || '').toLowerCase();
  if (fallbackLanguage && fallbackLanguage !== 'en' && fallbackLanguage !== 'und') return base;
  const terms = extractLookupTerms(query);
  if (terms.length === 0) return base;
  const hits = await lookupBundledDictionaryTerms(terms, options.bundled || undefined);
  if (hits.size === 0) return base;
  const maxCandidates = options.maxCandidates ?? 6;
  const candidates = new Map<string, LexiconCandidate>();
  for (const candidate of base) {
    candidates.set(`${candidate.normalizedWord}:${candidate.language}`, {
      ...candidate,
      definitions: [...candidate.definitions],
    });
  }
  for (const term of terms) {
    const hit = hits.get(term);
    if (!hit) continue;
    const candidate = fromBundledDictionary(hit, term);
    if (candidate.definitions.length === 0) continue;
    const key = `${candidate.normalizedWord}:${candidate.language}`;
    const existing = candidates.get(key);
    if (!existing) {
      if (candidates.size >= maxCandidates) continue;
      candidates.set(key, candidate);
      continue;
    }
    if (!existing.cefr && candidate.cefr) existing.cefr = candidate.cefr;
    for (const def of candidate.definitions) {
      if (!existing.definitions.some((d) => d.text === def.text && d.source === def.source)) existing.definitions.push(def);
    }
  }
  return [...candidates.values()];
}

export function definitionFromCandidates(candidates: LexiconCandidate[], language?: string): string | undefined {
  if (candidates.length === 0) return undefined;
  const preferred = language
    ? candidates.find((c) => c.language === language) ?? candidates[0]
    : candidates[0];
  const usable = preferred.definitions.filter((d) => d.text && d.text !== '（生词本已收藏，暂无释义）');
  // 只有占位释义（生词本已收藏但暂无释义）时不返回占位文本，避免把占位写入 definition。
  if (usable.length === 0) return undefined;
  const parts: string[] = [];
  for (const def of usable.slice(0, 3)) {
    if (!def.text || parts.includes(def.text)) continue;
    parts.push(def.text);
  }
  return parts.length > 0 ? parts.join('；') : undefined;
}
