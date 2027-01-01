import type { DictionaryPackage, VocabularyEntry } from '../types';
import type { BundledDictionaryLoaderOptions } from './bundledDictionary';
import { definitionFromCandidates, lookupLexiconCandidatesAsync } from './lexicon';

export interface FillMissingDefinitionsOptions {
  packages?: DictionaryPackage[];
  /** Bundled dictionary loader overrides (tests) or false to disable bundled lookup. */
  bundled?: BundledDictionaryLoaderOptions | false;
  /** Override clock in tests. */
  now?: number;
  /** Optional resolver seam; defaults to local offline lexicon (CEFR / starter / user packages / bundled FreeDict). */
  lookup?: (entry: VocabularyEntry) => Promise<string | undefined> | string | undefined;
}

export interface FillMissingDefinitionsResult {
  /** New entry objects with a filled definition (only entries that had no definition). Unchanged entries are not included. */
  updated: VocabularyEntry[];
  /** Entries that already had a non-empty definition and were left untouched. */
  keptExisting: VocabularyEntry[];
  /** Empty entries for which no offline definition was found. */
  notFound: VocabularyEntry[];
}

export const VOCABULARY_PLACEHOLDER_DEFINITION = '（生词本已收藏，暂无释义）';

export function hasVocabularyDefinition(entry: Pick<VocabularyEntry, 'definition'>): boolean {
  return (entry.definition ?? '').trim() !== '';
}

/**
 * Resolve an offline definition for a vocabulary entry without touching AI/network services.
 * Bundled FreeDict shards are same-origin static assets fetched on demand; user packages and CEFR lists stay local.
 */
export async function resolveOfflineVocabularyDefinition(
  entry: VocabularyEntry,
  options: { packages?: DictionaryPackage[]; bundled?: BundledDictionaryLoaderOptions | false } = {},
): Promise<string | undefined> {
  const candidates = await lookupLexiconCandidatesAsync(entry.word, {
    fallbackLanguage: entry.language,
    packages: options.packages,
    bundled: options.bundled,
  });
  const definition = definitionFromCandidates(candidates, entry.language)?.trim();
  return definition && definition !== VOCABULARY_PLACEHOLDER_DEFINITION ? definition : undefined;
}

/**
 * Local batch fill: only entries with empty/whitespace definition are considered; existing definitions
 * (including manual edits and adopted AI definitions) are never overwritten. All other fields are preserved.
 */
export async function fillMissingVocabularyDefinitions(
  entries: VocabularyEntry[],
  options: FillMissingDefinitionsOptions = {},
): Promise<FillMissingDefinitionsResult> {
  const now = options.now ?? Date.now();
  const resolve =
    options.lookup ??
    ((entry: VocabularyEntry) =>
      resolveOfflineVocabularyDefinition(entry, { packages: options.packages, bundled: options.bundled }));
  const updated: VocabularyEntry[] = [];
  const keptExisting: VocabularyEntry[] = [];
  const notFound: VocabularyEntry[] = [];
  for (const entry of entries) {
    if (hasVocabularyDefinition(entry)) {
      keptExisting.push(entry);
      continue;
    }
    let definition: string | undefined;
    try {
      definition = (await resolve(entry))?.trim();
    } catch {
      definition = undefined;
    }
    if (!definition || definition === VOCABULARY_PLACEHOLDER_DEFINITION) {
      notFound.push(entry);
      continue;
    }
    updated.push({
      ...entry,
      definition: definition.slice(0, 4000),
      updatedAt: now,
    });
  }
  return { updated, keptExisting, notFound };
}
