import type { EnglishLevel } from '../types';
import rawWordLensData from './wordLensData.json?raw';
import { CURATED_WORD_LENS_ENTRIES } from './wordLensCurated';

export interface WordLensSense {
  pos: string;
  zh: string;
}

export interface WordLensEntry {
  word: string;
  phonetic?: string;
  level: EnglishLevel;
  senses: WordLensSense[];
  example?: string;
  exampleZh?: string;
  aliases?: string[];
}

export const ENGLISH_LEVEL_OPTIONS: Array<{ id: EnglishLevel; label: string; hint: string }> = [
  { id: 'a1', label: 'A1', hint: '入门 · 基础常用词' },
  { id: 'a2', label: 'A2', hint: '基础 · 日常与故事词汇' },
  { id: 'b1', label: 'B1', hint: '中级 · 独立阅读' },
  { id: 'b2', label: 'B2', hint: '中高级 · 较长文本' },
  { id: 'c1', label: 'C1', hint: '高级 · 原版文学' },
  { id: 'c2', label: 'C2', hint: '精通 · 文学与高阶词' },
];

const LEVELS: EnglishLevel[] = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const LEVEL_RANK: Record<EnglishLevel, number> = { a1: 0, a2: 1, b1: 2, b2: 3, c1: 4, c2: 5 };
const LEGACY_LEVELS: Record<string, EnglishLevel> = { beginner: 'a2', intermediate: 'b1', advanced: 'c1' };

function resolveLevel(raw: unknown): EnglishLevel | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toLowerCase();
  if ((LEVELS as string[]).includes(key)) return key as EnglishLevel;
  return LEGACY_LEVELS[key];
}

/** 接受 CEFR 代码（大小写不敏感）与旧别名 beginner→a2 / intermediate→b1 / advanced→c1 */
export function normalizeEnglishLevel(raw: unknown, fallback: EnglishLevel = 'b1'): EnglishLevel {
  return resolveLevel(raw) ?? resolveLevel(fallback) ?? 'b1';
}

export function getEnglishLevelLabel(level: EnglishLevel): string {
  return ENGLISH_LEVEL_OPTIONS.find((option) => option.id === level)?.label ?? 'B1';
}

/** 当前等级及以上：选择 B1 命中 B1/B2/C1/C2，选择 A1 命中全部，选择 C2 只命中 C2 */
export function meetsWordLensLevel(entryLevel: EnglishLevel, selected: EnglishLevel): boolean {
  const entryRank = LEVEL_RANK[entryLevel];
  const selectedRank = LEVEL_RANK[selected];
  return entryRank !== undefined && selectedRank !== undefined && entryRank >= selectedRank;
}

interface WordMasterRow {
  word: string;
  phonetic?: string;
  level: string;
  pos?: string;
  zh: string;
  exEn?: string;
  exZh?: string;
}

const curatedByWord = new Map<string, WordLensEntry>();
for (const entry of CURATED_WORD_LENS_ENTRIES) curatedByWord.set(entry.word.toLowerCase(), entry);

const standardEntries: WordLensEntry[] = [];
const standardWords = new Set<string>();
for (const row of JSON.parse(rawWordLensData) as WordMasterRow[]) {
  const word = String(row?.word ?? '').toLowerCase();
  const zh = String(row?.zh ?? '').trim();
  const level = resolveLevel(row?.level);
  if (!word || !zh || !level) continue;
  const curated = curatedByWord.get(word);
  const entry: WordLensEntry = { word, level, senses: [{ pos: String(row.pos ?? '').trim(), zh }] };
  const phonetic = String(row.phonetic ?? '').trim() || curated?.phonetic || '';
  if (phonetic) entry.phonetic = phonetic;
  const exEn = String(row.exEn ?? '').trim();
  const exZh = String(row.exZh ?? '').trim();
  if (exEn && exZh) {
    entry.example = exEn;
    entry.exampleZh = exZh;
  } else if (curated?.example && curated.exampleZh) {
    entry.example = curated.example;
    entry.exampleZh = curated.exampleZh;
  }
  if (curated?.aliases?.length) entry.aliases = [...curated.aliases];
  standardEntries.push(entry);
  standardWords.add(word);
}

export const WORD_LENS_ENTRIES: WordLensEntry[] = [
  ...standardEntries,
  ...CURATED_WORD_LENS_ENTRIES.filter((entry) => !standardWords.has(entry.word.toLowerCase())),
];

export const WORD_LENS_MAP: Map<string, WordLensEntry> = (() => {
  const map = new Map<string, WordLensEntry>();
  for (const entry of WORD_LENS_ENTRIES) {
    const key = entry.word.toLowerCase();
    if (!map.has(key)) map.set(key, entry);
  }
  for (const entry of WORD_LENS_ENTRIES) {
    for (const alias of entry.aliases ?? []) {
      const key = alias.toLowerCase();
      if (!map.has(key)) map.set(key, entry);
    }
  }
  return map;
})();

const GLOSS_MAX = 24;

/** 简短中文释义：取前 1–2 个义项，以「；」连接，约 ≤24 字符 */
export function lensGloss(entry: WordLensEntry): string {
  const source = entry.senses
    .slice(0, 2)
    .map((sense) => sense.zh)
    .join('；');
  const parts = source
    .split(/[；;，,]/)
    .map((part) => part.trim())
    .filter(Boolean);
  let out = '';
  for (const part of parts.slice(0, 2)) {
    const candidate = out ? `${out}；${part}` : part;
    if (candidate.length <= GLOSS_MAX) {
      out = candidate;
    } else {
      if (!out) out = `${part.slice(0, GLOSS_MAX - 1)}…`;
      break;
    }
  }
  return out || source.slice(0, GLOSS_MAX);
}

function normalizeToken(word: string): string {
  return String(word ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z]+|[^a-z]+$/g, '');
}

function resolveInflections(token: string): WordLensEntry | undefined {
  const candidates: string[] = [];
  const add = (value: string): void => {
    if (value.length >= 2 && value !== token && !candidates.includes(value)) candidates.push(value);
  };
  const addSingles = (value: string): void => {
    add(value);
    if (value.length > 2) {
      const last = value[value.length - 1];
      const prev = value[value.length - 2];
      if (last === prev && !'aeiou'.includes(last)) add(value.slice(0, -1));
    }
  };

  if (token.endsWith('ies')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('ied')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('ves')) {
    add(`${token.slice(0, -3)}f`);
    add(`${token.slice(0, -3)}fe`);
  }
  if (token.endsWith('es')) add(token.slice(0, -2));
  if (token.endsWith('s') && !token.endsWith('ss')) add(token.slice(0, -1));
  if (token.endsWith('ed')) {
    addSingles(token.slice(0, -2));
    add(token.slice(0, -1));
  }
  if (token.endsWith('ing')) {
    addSingles(token.slice(0, -3));
    add(`${token.slice(0, -3)}e`);
    if (token.endsWith('ying')) add(`${token.slice(0, -4)}ie`);
  }
  if (token.endsWith('ier')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('iest')) add(`${token.slice(0, -4)}y`);
  if (token.endsWith('er')) {
    addSingles(token.slice(0, -2));
    add(token.slice(0, -1));
  }
  if (token.endsWith('est')) {
    addSingles(token.slice(0, -3));
    add(token.slice(0, -2));
  }

  for (const candidate of candidates) {
    const hit = WORD_LENS_MAP.get(candidate);
    if (hit) return hit;
  }
  return undefined;
}

function resolve(token: string): WordLensEntry | undefined {
  const direct = WORD_LENS_MAP.get(token);
  if (direct) return direct;

  let stem = token;
  if (token.endsWith("'s")) stem = token.slice(0, -2);
  else if (token.endsWith("'")) stem = token.slice(0, -1);
  if (stem !== token && stem.length >= 2) {
    const hit = WORD_LENS_MAP.get(stem) ?? resolveInflections(stem);
    if (hit) return hit;
  }
  return resolveInflections(token);
}

/** 查询单词：对大小写、标点包裹、连字符复合词与常见屈折形式不敏感 */
export function lookupWordLens(word: string): WordLensEntry | undefined {
  const token = normalizeToken(word);
  if (!token) return undefined;
  const direct = resolve(token);
  if (direct) return direct;
  if (token.includes('-')) {
    const parts = token.split('-').filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const hit = resolve(parts[i]);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** 从文本中按出现顺序提取「selectedLevel 及以上」级别的词汇（去重）；enabled=false 时返回空数组 */
export function findLensWords(text: string, level: EnglishLevel, enabled = true): WordLensEntry[] {
  if (!enabled || !text) return [];
  const result: WordLensEntry[] = [];
  const seen = new Set<string>();
  const tokens = text.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g) ?? [];
  for (const token of tokens) {
    const entry = lookupWordLens(token);
    if (!entry || !meetsWordLensLevel(entry.level, level) || seen.has(entry.word)) continue;
    seen.add(entry.word);
    result.push(entry);
  }
  return result;
}
