import { marked } from 'marked';
import type { Chapter, ParsedBook } from '../../types';
import { stripHtml } from '../words';
import { buildChapter, extractBlocksFromHtml, type RawBlock } from './html';
import { finalizeParsedBook, titleFromFileName } from './util';

/**
 * Markdown 解析：
 * - marked 转 HTML → 复用 HTML 块抽取（净化、块级元素、列表、代码块、引用、分隔线、图片）；
 * - 顶层 `# 标题` 作为章标题（代码围栏内的 # 不会被误判）；
 * - 没有 `#` 标题时整篇为单章「正文」，`##`–`######` 作为章内 heading 块；
 * - 第一个 `#` 之前若有正文，作为「前言」章；空章节跳过。
 */

interface MdSection {
  title: string;
  lines: string[];
}

interface SplitResult {
  prefaceLines: string[];
  sections: MdSection[];
}

function stripInlineMarkdown(raw: string): string {
  const simplified = String(raw || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1');
  return stripHtml(simplified).trim();
}

function splitMarkdown(md: string): SplitResult {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const prefaceLines: string[] = [];
  const sections: MdSection[] = [];
  let fence: string | null = null;
  let current: string[] = prefaceLines;

  for (const line of lines) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1].charAt(0);
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      current.push(line);
      continue;
    }
    if (fence === null) {
      const h1 = /^\s{0,3}#\s+(.+?)\s*#*\s*$/.exec(line);
      if (h1) {
        const title = stripInlineMarkdown(h1[1]);
        const section: MdSection = { title, lines: [] };
        sections.push(section);
        current = section.lines;
        continue;
      }
    }
    current.push(line);
  }

  return { prefaceLines, sections };
}

function markdownToRawBlocks(md: string): RawBlock[] {
  if (!md.trim()) return [];
  let html: string;
  try {
    html = marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
  } catch {
    throw new Error('未能解析该 Markdown：文档语法无法解析');
  }
  return extractBlocksFromHtml(html);
}

/** 解析 Markdown 文本（纯文本层面，便于测试；parseBookFile 负责读取文件） */
export function parseMarkdown(md: string, fileName = ''): ParsedBook {
  const source = String(md ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');

  const { prefaceLines, sections } = splitMarkdown(source);
  const chapters: Chapter[] = [];

  if (sections.length === 0) {
    const rawBlocks = markdownToRawBlocks(source);
    if (rawBlocks.length > 0) {
      chapters.push(buildChapter(0, '正文', rawBlocks));
    }
  } else {
    if (prefaceLines.join('\n').trim()) {
      const prefaceBlocks = markdownToRawBlocks(prefaceLines.join('\n'));
      if (prefaceBlocks.length > 0) {
        chapters.push(buildChapter(chapters.length, '前言', prefaceBlocks));
      }
    }
    for (const section of sections) {
      const rawBlocks = markdownToRawBlocks(section.lines.join('\n'));
      if (rawBlocks.length === 0) continue; // 空章节跳过
      const title = section.title || `第 ${chapters.length + 1} 章`;
      chapters.push(buildChapter(chapters.length, title, rawBlocks));
    }
  }

  if (chapters.length === 0) {
    if (source.trim().length === 0) {
      throw new Error('未能解析该 Markdown：文件内容为空');
    }
    throw new Error('未能解析该 Markdown：未找到正文内容');
  }

  const base = titleFromFileName(fileName);
  const bookTitle = base || sections[0]?.title || '未命名文档';
  return finalizeParsedBook({
    title: bookTitle,
    author: '',
    description: `由 Markdown 文件导入，共 ${chapters.length} 章。`,
    format: 'md',
    chapters,
    sourceFileName: fileName || undefined,
  });
}
