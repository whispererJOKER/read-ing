// Build the bundled English→Chinese glossary from the FreeDict+WikDict eng-zho TEI release.
//
// Source (pinned):
//   https://download.freedict.org/generated/eng-zho/eng-zho.tei
//   edition 2026.12.07 (2026-12-08), 9,261,275 bytes
//   SHA-256 bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797
//   License: CC BY-SA 4.0 (Copyright (C) 2002-2026 Wiktionary contributors;
//            Copyright (C) 2014-2026 Karl Bartel (WikDict); FreeDict project)
//
// Usage:
//   node scripts/build-freedict-en-zh.mjs [--input path/to/eng-zho.tei] [--out public/dict/freedict-en-zh]
//
// The script is deterministic (no build timestamp in output) and verifies the source
// hash/header before extracting anything. It never downloads data and never modifies the
// source; keep the downloaded TEI outside the repository (e.g. .tools/freedict/eng-zho.tei).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
const inputPath = path.resolve(root, argValue('--input', '.tools/freedict/eng-zho.tei'));
const outDir = path.resolve(root, argValue('--out', 'public/dict/freedict-en-zh'));

const EXPECTED_SHA256 = 'bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797';
const EXPECTED_BYTES = 9261275;
const EXPECTED_EDITION = '2026.12.07';
const EXPECTED_HEADWORDS = 19345;
const MAX_WORD_CHARS = 80;
const MAX_TRANSLATIONS_PER_POS = 6;

function decodeXml(text) {
  return String(text)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Same normalization as src/lib/lexicon.ts normalizeLexiconToken (kept local so this script has no TS runtime dep). */
function normalizeToken(raw) {
  return String(raw ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

if (!fs.existsSync(inputPath)) {
  console.error(`[dict] source TEI not found: ${inputPath}`);
  console.error('[dict] download it from https://download.freedict.org/generated/eng-zho/eng-zho.tei and retry with --input <path>');
  process.exit(1);
}
const raw = fs.readFileSync(inputPath);
const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
if (raw.length !== EXPECTED_BYTES || sha256 !== EXPECTED_SHA256) {
  console.error(`[dict] source mismatch: bytes=${raw.length} sha256=${sha256}`);
  console.error(`[dict] expected bytes=${EXPECTED_BYTES} sha256=${EXPECTED_SHA256}`);
  process.exit(1);
}
const xml = raw.toString('utf8');
for (const needle of [
  `<edition>${EXPECTED_EDITION}</edition>`,
  `<extent>${EXPECTED_HEADWORDS} headwords</extent>`,
  'https://creativecommons.org/licenses/by-sa/4.0/legalcode',
  'Creative Commons Attribution-ShareAlike 4.0 International',
  'Copyright (C) 2002-2026 Wiktionary contributors',
  'Copyright (C) 2014-2026 Karl Bartel (WikDict)',
  'Base data from <ref target="https://www.wiktionary.org/">Wiktionary.org</ref>',
]) {
  if (!xml.includes(needle)) {
    console.error(`[dict] source header missing expected marker: ${needle}`);
    process.exit(1);
  }
}

const entryBlocks = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
if (entryBlocks.length !== EXPECTED_HEADWORDS) {
  console.error(`[dict] expected ${EXPECTED_HEADWORDS} entries, parsed ${entryBlocks.length}`);
  process.exit(1);
}

/** @type {Map<string, { word: string, senses: Map<string, string[]> }>} */
const headwords = new Map();
const stats = { parsed: 0, skippedEmpty: 0, withoutCjk: 0, duplicateQuotesRemoved: 0, mergedDuplicates: 0 };

for (const block of entryBlocks) {
  stats.parsed += 1;
  const orthMatch = block.match(/<form>[\s\S]*?<orth>([\s\S]*?)<\/orth>/);
  const word = decodeXml(orthMatch?.[1] ?? '');
  const key = normalizeToken(word);
  if (!key || word.length > MAX_WORD_CHARS) {
    stats.skippedEmpty += 1;
    continue;
  }
  const posRaw = decodeXml(block.match(/<gramGrp>[\s\S]*?<pos>([\s\S]*?)<\/pos>/)?.[1] ?? '');
  const pos = posRaw ? posRaw.toLowerCase().slice(0, 24) : '';
  const quotes = [...block.matchAll(/<quote>([\s\S]*?)<\/quote>/g)].map((m) => decodeXml(m[1]));
  const seen = new Set();
  const translations = [];
  for (const quote of quotes) {
    if (!quote || quote.length > 80) continue;
    if (!/[\u3400-\u9fff]/.test(quote)) {
      stats.withoutCjk += 1;
      continue;
    }
    if (seen.has(quote)) {
      stats.duplicateQuotesRemoved += 1;
      continue;
    }
    seen.add(quote);
    translations.push(quote);
    if (translations.length >= MAX_TRANSLATIONS_PER_POS) break;
  }
  if (translations.length === 0) {
    stats.skippedEmpty += 1;
    continue;
  }
  let record = headwords.get(key);
  if (!record) {
    record = { word, senses: new Map() };
    headwords.set(key, record);
  } else {
    stats.mergedDuplicates += 1;
    // Prefer the shortest display spelling for the same normalized headword (e.g. lowercase form).
    if (word.length < record.word.length) record.word = word;
  }
  const existing = record.senses.get(pos) ?? [];
  for (const tr of translations) {
    if (!existing.includes(tr) && existing.length < MAX_TRANSLATIONS_PER_POS) existing.push(tr);
  }
  record.senses.set(pos, existing);
}

const shardBuckets = new Map();
let totalSenses = 0;
for (const [key, record] of headwords) {
  const first = key[0];
  const shard = first >= 'a' && first <= 'z' ? first : 'other';
  if (!shardBuckets.has(shard)) shardBuckets.set(shard, {});
  const senses = [];
  for (const [pos, translations] of record.senses) {
    senses.push(pos ? [pos, translations] : ['', translations]);
    totalSenses += 1;
  }
  shardBuckets.get(shard)[key] = { w: record.word, s: senses };
}

const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'other'];
fs.mkdirSync(outDir, { recursive: true });
for (const existing of fs.readdirSync(outDir)) {
  // Keep checked-in LICENSE/NOTICE files; only shard/manifest JSON outputs are regenerated.
  if (existing.endsWith('.json')) fs.unlinkSync(path.join(outDir, existing));
}
const shardInfo = {};
const precacheFiles = ['freedict-en-zh/manifest.json'];
let shardBytes = 0;

for (const shard of order) {
  const bucket = shardBuckets.get(shard);
  if (!bucket) continue;
  const sorted = {};
  for (const key of Object.keys(bucket).sort()) sorted[key] = bucket[key];
  const payload = `${JSON.stringify({ schema: 'read-ing-bundled-dict-shard-v1', shard, entries: sorted })}\n`;
  const file = `${shard}.json`;
  fs.writeFileSync(path.join(outDir, file), payload, 'utf8');
  const bytes = Buffer.byteLength(payload, 'utf8');
  shardBytes += bytes;
  shardInfo[shard] = { file, entries: Object.keys(sorted).length, bytes };
  precacheFiles.push(`freedict-en-zh/${file}`);
}

const manifest = {
  schema: 'read-ing-bundled-dictionary-v1',
  id: 'freedict-wikdict-eng-zho',
  name: 'FreeDict+WikDict 英汉词典',
  language: 'en',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  sourceUrl: 'https://download.freedict.org/generated/eng-zho/eng-zho.tei',
  sourceHome: 'https://freedict.org/downloads/',
  sourceVersion: EXPECTED_EDITION,
  sourceDate: '2026-12-07',
  sourceBytes: EXPECTED_BYTES,
  sourceSha256: EXPECTED_SHA256,
  sourceHeadwords: EXPECTED_HEADWORDS,
  attribution:
    'Copyright (C) 2002-2026 Wiktionary contributors; Copyright (C) 2014-2026 Karl Bartel (WikDict); FreeDict project (https://freedict.org/). Base data from Wiktionary.org via DBnary; Wiktionary authors are listed in each word page history.',
  modifications:
    'Extracted <orth>, <pos> and Chinese <quote> translations from TEI XML; stripped markup/XML entities, normalized headwords (NFKC, lowercase), merged duplicate headwords/POS, deduplicated translations, dropped entries without a Chinese translation, kept at most 6 translations per POS, split into by-first-letter shards. No definitions were machine-translated or invented by Read I.N.G.',
  generatedBy: 'scripts/build-freedict-en-zh.mjs',
  entryCount: headwords.size,
  senseCount: totalSenses,
  shardScheme: 'first normalized character a-z, otherwise other',
  shards: shardInfo,
};
const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestText, 'utf8');
const precachePath = path.resolve(outDir, '..', 'precache.json');
fs.writeFileSync(precachePath, `${JSON.stringify({ schema: 'read-ing-dict-precache-v1', files: precacheFiles }, null, 2)}\n`, 'utf8');

console.log(`[dict] source verified: ${EXPECTED_EDITION} sha256=${EXPECTED_SHA256}`);
console.log(
  `[dict] headwords=${headwords.size} senses=${totalSenses} shards=${Object.keys(shardInfo).length} bytes=${shardBytes} manifest=${Buffer.byteLength(manifestText)} stats=${JSON.stringify(stats)}`,
);
