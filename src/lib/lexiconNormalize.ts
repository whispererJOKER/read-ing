/**
 * Shared token normalization for offline lexicon lookups and the bundled dictionary build script
 * (`scripts/build-freedict-en-zh.mjs` keeps a local copy so it has no TypeScript runtime dependency).
 */
export function normalizeLexiconToken(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}
