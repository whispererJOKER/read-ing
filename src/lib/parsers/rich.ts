import type { Chapter } from '../../types';
import { countWords } from '../words';
import { buildChapter, escapeHtml, type RawBlock } from './html';
import { sanitizeHtml } from './sanitize';

/** DOCX / RTF 等富文本解析共用的行内片段 */
export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface RenderedRichText {
  /** 已净化的行内 HTML（无外层 p/h/li 包裹） */
  html: string;
  /** 纯文本（行内换行以空格连接） */
  text: string;
}

function wrapRun(text: string, run: TextRun): string {
  let html = escapeHtml(text);
  if (run.underline) html = `<u>${html}</u>`;
  if (run.italic) html = `<em>${html}</em>`;
  if (run.bold) html = `<strong>${html}</strong>`;
  return html;
}

function sameFormat(a: Omit<TextRun, 'text'>, b: Omit<TextRun, 'text'>): boolean {
  return Boolean(a.bold) === Boolean(b.bold) && Boolean(a.italic) === Boolean(b.italic) && Boolean(a.underline) === Boolean(b.underline);
}

function cleanLine(runs: TextRun[]): TextRun[] {
  const cleaned: TextRun[] = [];
  for (const run of runs) {
    const text = String(run.text ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/[\t ]+/g, ' ');
    if (!text) continue;
    const fmt = { bold: run.bold, italic: run.italic, underline: run.underline };
    const prev = cleaned[cleaned.length - 1];
    if (prev && sameFormat(prev, fmt)) prev.text += text;
    else cleaned.push({ ...fmt, text });
  }
  while (cleaned.length > 0) {
    cleaned[0].text = cleaned[0].text.replace(/^ +/, '');
    if (cleaned[0].text) break;
    cleaned.shift();
  }
  while (cleaned.length > 0) {
    const last = cleaned[cleaned.length - 1];
    last.text = last.text.replace(/ +$/, '');
    if (last.text) break;
    cleaned.pop();
  }
  return cleaned;
}

/** 把带格式片段渲染为安全行内 HTML：合并空白、\n 转 <br/>、跳过空行 */
export function renderRichHtml(runs: TextRun[]): RenderedRichText {
  const lines: TextRun[][] = [[]];
  for (const run of runs) {
    const pieces = String(run.text ?? '').split('\n');
    pieces.forEach((piece, index) => {
      if (index > 0) lines.push([]);
      if (piece) lines[lines.length - 1].push({ ...run, text: piece });
    });
  }
  const htmlLines: string[] = [];
  const textLines: string[] = [];
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (line.length === 0) continue;
    htmlLines.push(line.map((run) => wrapRun(run.text, run)).join(''));
    textLines.push(line.map((run) => run.text).join(''));
  }
  if (htmlLines.length === 0) return { html: '', text: '' };
  return {
    html: sanitizeHtml(htmlLines.join('<br/>')),
    text: textLines.join(' '),
  };
}

/** 由渲染好的行内片段生成原始块（样式与 HTML 抽取保持一致） */
export function makeRichBlock(type: RawBlock['type'], runs: TextRun[], level?: number): RawBlock | null {
  const rendered = renderRichHtml(runs);
  if (!rendered.text) return null;
  const words = countWords(rendered.text);
  if (type === 'heading') {
    const safeLevel = Math.min(6, Math.max(1, Math.round(level ?? 2)));
    return { type, level: safeLevel, html: `<h${safeLevel}>${rendered.html}</h${safeLevel}>`, text: rendered.text, words };
  }
  if (type === 'list-item') {
    return { type, html: `<li>${rendered.html}</li>`, text: rendered.text, words };
  }
  if (type === 'quote') {
    return { type, html: `<blockquote>${rendered.html}</blockquote>`, text: rendered.text, words };
  }
  return { type: 'paragraph', html: `<p>${rendered.html}</p>`, text: rendered.text, words };
}

/**
 * 一级标题切章：遇到 heading level 1 时开始新章，标题文字作为章名；
 * 第一个一级标题前若有内容则作为「前言」；没有一级标题时单章「正文」。
 */
export function chaptersFromBlocks(blocks: RawBlock[]): Chapter[] {
  const hasBoundary = blocks.some((block) => block.type === 'heading' && block.level === 1);
  const chapters: Chapter[] = [];
  if (!hasBoundary) {
    if (blocks.length > 0) chapters.push(buildChapter(0, '正文', blocks));
    return chapters;
  }
  let title = '前言';
  let started = false;
  let current: RawBlock[] = [];
  const flush = (): void => {
    if (current.length === 0) return;
    chapters.push(buildChapter(chapters.length, title || `第 ${chapters.length + 1} 章`, current));
    current = [];
  };
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 1) {
      flush();
      started = true;
      title = block.text || `第 ${chapters.length + 1} 章`;
      continue;
    }
    current.push(block);
  }
  flush();
  if (!started) return chapters;
  return chapters;
}
