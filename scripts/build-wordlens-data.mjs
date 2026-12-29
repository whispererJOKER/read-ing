#!/usr/bin/env node
/**
 * 生成 src/lib/wordLensData.json（单词透镜标准词表）。
 * 数据来源（WordMaster Word Lists，README 声明 MIT）：
 *   https://github.com/lratusa/wordmaster-wordlists
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_a1.json
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_a2.json
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_b1.json
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_b2.json
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_c1.json
 *   https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english/cefr_c2.json
 * 上游分级：CEFR-J Vocabulary Profile A1–B2（© Tono Laboratory, TUFS）与 Octanove Vocabulary Profile C1/C2（CC BY-SA 4.0）。
 * 用法：node scripts/build-wordlens-data.mjs   （可用环境变量 CEFR_SRC_DIR 指定源 JSON 目录）
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LEVELS = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const RANK = Object.fromEntries(LEVELS.map((level, index) => [level, index]));
const CDN_BASE = 'https://cdn.jsdelivr.net/gh/lratusa/wordmaster-wordlists@main/english';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = process.env.CEFR_SRC_DIR || path.join(os.tmpdir(), 'opencode', 'cefr-src');
const OUT_FILE = path.join(ROOT, 'src', 'lib', 'wordLensData.json');

const WORD_RE = /^[a-z][a-z'’-]*$/i;
const CONTENT_POS = new Set(['n.', 'v.', 'adj.', 'adv.']);
const STOPWORDS = new Set(
  (
    'a an the i you he she it we they me him her us them my your his its our their this that these those ' +
    'am is are was were be been being have has had do does did will would shall should can could may might must ' +
    'of to in on at for with by from as and or but if so not no yes up down out off over under than then there here ' +
    'when where who what which how why also too very just only even still ever never always often sometimes usually ' +
    'already yet again once twice soon away back together now almost enough quite rather really perhaps maybe indeed ' +
    'else otherwise instead however therefore thus hence meanwhile moreover furthermore besides anyway somehow somewhere ' +
    'anywhere everywhere nowhere elsewhere forward backward backwards forwards ahead apart aside abroad ok okay'
  ).split(/\s+/),
);

async function loadSource(level) {
  const file = path.join(SRC_DIR, `cefr_${level}.json`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(SRC_DIR, { recursive: true });
    const url = `${CDN_BASE}/cefr_${level}.json`;
    console.log(`[wordlens] downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to download ${url}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function normalizePos(rawPos) {
  const pos = clean(rawPos).replace(/^vern$/, 'v.');
  if (!pos) return null;
  const tokens = pos.split('/').map((t) => t.trim());
  return tokens.length > 0 && tokens.every((t) => CONTENT_POS.has(t)) ? tokens.join('/') : null;
}

const entries = new Map();

for (const level of LEVELS) {
  const data = await loadSource(level);
  const words = Array.isArray(data) ? data : Array.isArray(data?.words) ? data.words : [];
  for (const item of words) {
    const rawWord = clean(item?.word);
    if (!WORD_RE.test(rawWord)) continue;
    const word = rawWord.toLowerCase();
    if (STOPWORDS.has(word)) continue;
    const pos = normalizePos(item.part_of_speech);
    if (!pos) continue;
    const zh = clean(item.translation_cn);
    if (!zh) continue;
    const itemLevel = clean(item.cefr_level).toLowerCase();
    const wordLevel = itemLevel in RANK ? itemLevel : level;
    const existing = entries.get(word);
    if (existing && RANK[existing.level] <= RANK[wordLevel]) continue;

    const row = {
      word,
      phonetic: clean(item.phonetic),
      level: wordLevel,
      pos,
      zh,
    };
    const example = Array.isArray(item.examples)
      ? item.examples.find((ex) => clean(ex?.sentence) && clean(ex?.translation_cn))
      : null;
    if (example) {
      row.exEn = clean(example.sentence);
      row.exZh = clean(example.translation_cn);
    }
    entries.set(word, row);
  }
}

const rows = [...entries.values()].sort(
  (a, b) => RANK[a.level] - RANK[b.level] || a.word.localeCompare(b.word),
);
const counts = Object.fromEntries(LEVELS.map((level) => [level, 0]));
for (const row of rows) counts[row.level] += 1;

const json = JSON.stringify(rows);
fs.writeFileSync(OUT_FILE, `${json}\n`, 'utf8');
const sizeKb = (Buffer.byteLength(json) / 1024).toFixed(1);
console.log(`[wordlens] wrote ${path.relative(ROOT, OUT_FILE)}: ${rows.length} words, ${sizeKb} KB`);
console.log(`[wordlens] levels: ${LEVELS.map((level) => `${level}=${counts[level]}`).join(' ')}`);
