import type { DictionaryEntry, DictionaryPackage } from '../types';
import { normalizeLexiconToken } from './lexicon';

export const DICTIONARY_PACKAGE_SCHEMA = 'read-ing-dictionary-v1' as const;

export const DICTIONARY_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  maxEntries: 50_000,
  maxDefinitionsPerEntry: 8,
  maxExamplesPerEntry: 5,
  maxWordChars: 160,
  maxDefinitionChars: 500,
  maxIpaChars: 120,
  maxExampleChars: 300,
  maxPackages: 50,
} as const;

const PLACEHOLDER_LICENSES = new Set(['unknown', 'none', 'n/a', 'na', 'tbd', 'todo', '待定', '未知', '未声明', '无']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`词典包字段 ${label} 必须是字符串。`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw new Error(`词典包缺少必填字段 ${label}。`);
  if (text.length > max) throw new Error(`词典包字段 ${label} 超过长度上限。`);
  return text;
}

export function normalizeDictionaryPackage(raw: unknown, importedAt?: number): DictionaryPackage {
  if (!isRecord(raw)) throw new Error('词典包必须是 JSON 对象。');
  if (raw.schema !== DICTIONARY_PACKAGE_SCHEMA) {
    throw new Error(`词典包 schema 必须为 ${DICTIONARY_PACKAGE_SCHEMA}。`);
  }
  const id = requiredString(raw.id, 'id', 80);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(id)) {
    throw new Error('词典包 id 只能包含字母、数字、点、下划线和连字符。');
  }
  const name = requiredString(raw.name, 'name', 120);
  const language = requiredString(raw.language, 'language', 20);
  const license = requiredString(raw.license, 'license', 160);
  if (PLACEHOLDER_LICENSES.has(license.toLowerCase())) {
    throw new Error('词典包必须声明可核验的许可证（license），不能是未知/待定占位。');
  }
  const sourceUrl = requiredString(raw.sourceUrl, 'sourceUrl', 500);
  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    parsedUrl = null;
  }
  if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) {
    throw new Error('词典包 sourceUrl 必须是有效的 http(s) 地址。');
  }
  const attribution = requiredString(raw.attribution, 'attribution', 500);
  const version = requiredString(raw.version, 'version', 60);
  if (!Array.isArray(raw.entries)) throw new Error('词典包 entries 必须是数组。');
  if (raw.entries.length === 0) throw new Error('词典包没有词条。');
  if (raw.entries.length > DICTIONARY_LIMITS.maxEntries) throw new Error('词典包词条数量超过上限。');

  const seen = new Set<string>();
  const entries: DictionaryEntry[] = [];
  for (let i = 0; i < raw.entries.length; i += 1) {
    const item = raw.entries[i];
    if (!isRecord(item)) throw new Error(`第 ${i + 1} 条词条格式无效。`);
    const word = requiredString(item.word, `entries[${i}].word`, DICTIONARY_LIMITS.maxWordChars);
    const norm = normalizeLexiconToken(word);
    if (!norm) throw new Error(`第 ${i + 1} 条词条缺少有效单词。`);
    if (seen.has(norm)) throw new Error(`词典包包含重复词条：「${word}」。`);
    seen.add(norm);
    if (!Array.isArray(item.definitions)) throw new Error(`第 ${i + 1} 条词条的 definitions 必须是数组。`);
    if (item.definitions.length === 0 || item.definitions.length > DICTIONARY_LIMITS.maxDefinitionsPerEntry) {
      throw new Error(`第 ${i + 1} 条词条的释义数量无效。`);
    }
    const definitions = item.definitions.map((def, j) => requiredString(def, `entries[${i}].definitions[${j}]`, DICTIONARY_LIMITS.maxDefinitionChars));
    const entry: DictionaryEntry = { word, definitions };
    if (item.ipa !== undefined && item.ipa !== null) {
      const ipa = typeof item.ipa === 'string' ? item.ipa.trim() : '';
      if (ipa) entry.ipa = ipa.slice(0, DICTIONARY_LIMITS.maxIpaChars);
    }
    if (item.examples !== undefined && item.examples !== null) {
      if (!Array.isArray(item.examples)) throw new Error(`第 ${i + 1} 条词条的 examples 必须是数组。`);
      if (item.examples.length > DICTIONARY_LIMITS.maxExamplesPerEntry) throw new Error(`第 ${i + 1} 条词条的例句数量超过上限。`);
      const examples = item.examples
        .map((ex, j) => requiredString(ex, `entries[${i}].examples[${j}]`, DICTIONARY_LIMITS.maxExampleChars));
      if (examples.length > 0) entry.examples = examples;
    }
    entries.push(entry);
  }

  const pkg: DictionaryPackage = {
    schema: DICTIONARY_PACKAGE_SCHEMA,
    id,
    name,
    language,
    license,
    sourceUrl,
    attribution,
    version,
    entries,
  };
  const stamp = typeof raw.importedAt === 'number' && Number.isFinite(raw.importedAt) && raw.importedAt > 0
    ? Math.floor(raw.importedAt)
    : typeof importedAt === 'number' && Number.isFinite(importedAt) && importedAt > 0
      ? Math.floor(importedAt)
      : undefined;
  if (stamp !== undefined) pkg.importedAt = stamp;
  return pkg;
}

/** 解析并校验词典包 JSON 文本（限制 UTF-8 字节数；不执行任何脚本、不联网） */
export function parseDictionaryPackageText(text: string): DictionaryPackage {
  if (typeof text !== 'string' || !text.trim()) throw new Error('词典包文件为空。');
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > DICTIONARY_LIMITS.maxBytes) throw new Error('词典包文件超过 2 MiB 上限。');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('词典包不是有效的 JSON 文件。');
  }
  return normalizeDictionaryPackage(raw, Date.now());
}
