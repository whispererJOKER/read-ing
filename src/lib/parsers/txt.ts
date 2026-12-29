import type { Chapter, ParsedBook } from '../../types';
import { countWords, joinWrappedLines } from '../words';
import { buildChapter, escapeHtml, type RawBlock } from './html';
import { finalizeParsedBook, titleFromFileName } from './util';

/**
 * TXT 解析：
 * - 章节标题：中文章节标题（第X章/节/回/卷/部/篇，及 序章/楔子/尾声 等常见篇名）、
 *   `Chapter N` / `Part N` / `Prologue` 等英文标题、`# 标题`；
 * - 空行分段；连续换行的硬折行自动拼接（中文不补空格，英文补空格）；
 * - 行首全角空格 / 两个以上空格 / Tab 也视为新段；
 * - 所有正文内容做 HTML 转义，TXT 中的标签不会被当作 HTML 渲染；
 * - 没有标题时单章「正文」；标题前有内容时作为「前言」章；空章节跳过。
 */

const CN_NUM = '零〇一二两三四五六七八九十百千万\\d';
const CN_CHAPTER_RE = new RegExp(`^第\\s*[${CN_NUM}]+\\s*[章节回卷部篇](?:[\\s:：、.．·\\-—]+.*)?$`);
const CN_SPECIAL_RE = /^(?:序章|序言|楔子|引子|前言|后记|尾声|终章|番外)(?:[\s:：、.．·\-—]+.*)?$/;

const EN_NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty';
const EN_CHAPTER_RE = new RegExp(
  `^(?:chapter|part|book)\\s+(?:\\d+|[ivxlcdm]+|${EN_NUMBER_WORDS})\\b(.*)$`,
  'i',
);
const EN_SPECIAL_RE = /^(?:prologue|epilogue|interlude|preface|foreword|afterword)\b(.*)$/i;
const MAX_WRAPPED_PARAGRAPH_CHARS = 4_096;

function cleanHeadingTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s:：、.．·\-—]+|[\s:：、.．·\-—]+$/g, '')
    .trim();
}

/** 判断一行是否为章节标题，是则返回标题文本，否则返回 null */
export function matchTxtHeading(line: string): string | null {
  const trimmed = (line || '').trim();
  if (!trimmed) return null;

  // Markdown 风格：# 标题 / ## 标题 / ### 标题
  const hash = /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(trimmed);
  if (hash) {
    const title = hash[1].replace(/\s+/g, ' ').trim();
    return title || null;
  }

  // 中文章节标题（限制长度，避免把正文句子误判为标题）
  if (trimmed.length <= 46 && CN_CHAPTER_RE.test(trimmed)) {
    return trimmed.replace(/\s+/g, ' ');
  }
  if (trimmed.length <= 30 && CN_SPECIAL_RE.test(trimmed)) {
    return trimmed.replace(/\s+/g, ' ');
  }

  // 英文标题（长度限制 + 排除以句末标点结尾的普通句子）
  if (trimmed.length <= 60) {
    const m = EN_CHAPTER_RE.exec(trimmed);
    if (m) {
      const rest = (m[1] || '').trim();
      const endsLikeSentence = /[.!?,;。！？，；]$/.test(rest);
      if (!endsLikeSentence) return trimmed.replace(/\s+/g, ' ');
    } else {
      const special = EN_SPECIAL_RE.exec(trimmed);
      if (special) {
        const rest = (special[1] || '').trim();
        if (!/[.!?,;]$/.test(rest)) return trimmed.replace(/\s+/g, ' ');
      }
    }
  }

  return null;
}

/** 将一章的多行正文转为段落块（空行 / 缩进行分段；硬折行智能拼接） */
export function textLinesToBlocks(lines: string[]): RawBlock[] {
  const paragraphs: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;

  const flushParagraph = (): void => {
    if (current.length === 0) return;
    paragraphs.push(current);
    current = [];
    currentChars = 0;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === '') {
      flushParagraph();
      continue;
    }
    const indented = /^(?:\u3000+|\t| {2,})/.test(rawLine);
    if (indented || currentChars + line.length > MAX_WRAPPED_PARAGRAPH_CHARS) flushParagraph();
    if (current.length > 0) currentChars += 1;
    current.push(line);
    currentChars += line.length;
  }
  flushParagraph();

  const blocks: RawBlock[] = [];
  for (const para of paragraphs) {
    const text = joinWrappedLines(para);
    if (!text) continue;
    blocks.push({
      type: 'paragraph',
      html: `<p>${escapeHtml(text)}</p>`,
      text,
      words: countWords(text),
    });
  }
  return blocks;
}

/** 解析 TXT 文本（纯文本层面，便于测试；parseBookFile 负责读取文件） */
export function parseTxt(text: string, fileName = ''): ParsedBook {
  const normalized = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');

  // 找出所有标题行
  const marks: Array<{ lineIndex: number; title: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const title = matchTxtHeading(lines[i]);
    if (title) marks.push({ lineIndex: i, title });
  }

  interface RawChapter {
    title: string;
    lines: string[];
  }
  const rawChapters: RawChapter[] = [];

  if (marks.length === 0) {
    rawChapters.push({ title: '正文', lines });
  } else {
    const first = marks[0];
    const preface = lines.slice(0, first.lineIndex);
    if (preface.some((l) => l.trim().length > 0)) {
      rawChapters.push({ title: '前言', lines: preface });
    }
    for (let m = 0; m < marks.length; m += 1) {
      const start = marks[m].lineIndex + 1;
      const end = m + 1 < marks.length ? marks[m + 1].lineIndex : lines.length;
      rawChapters.push({ title: marks[m].title, lines: lines.slice(start, end) });
    }
  }

  const chapters: Chapter[] = [];
  for (const rc of rawChapters) {
    const rawBlocks = textLinesToBlocks(rc.lines);
    if (rawBlocks.length === 0) continue; // 空章节跳过
    chapters.push(buildChapter(chapters.length, rc.title, rawBlocks));
  }

  if (chapters.length === 0) {
    if (normalized.trim().length === 0) {
      throw new Error('未能解析该 TXT：文件内容为空');
    }
    chapters.push(buildChapter(0, '正文', textLinesToBlocks(lines)));
  }

  const bookTitle = titleFromFileName(fileName) || cleanHeadingTitle(rawChapters[0]?.title || '') || '未命名文档';
  return finalizeParsedBook({
    title: bookTitle,
    author: '',
    description: `由 TXT 文件导入，共 ${chapters.length} 章。`,
    format: 'txt',
    chapters,
    sourceFileName: fileName || undefined,
  });
}
