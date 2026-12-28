import type { Block, BlockType, Book, BookLanguage, Chapter } from '../../types';
import { escapeHtml } from '../parsers/html';
import { countWords, stripHtml } from '../words';

/** 示例书正文条目：字符串为普通段落；对象可指定块类型（quote 用于诗句） */
export type SampleBlockInput = string | { type?: BlockType; text: string };

/** 诗句 / 引文块（换行以 <br /> 保留） */
export function quote(text: string): SampleBlockInput {
  return { type: 'quote', text };
}

/**
 * 生成一个章节：自动转义 HTML、按 countWords 计字数，
 * 并写入章内 id、wordStart、wordEnd、wordCount。
 */
export function makeChapter(index: number, title: string, entries: SampleBlockInput[]): Chapter {
  let cursor = 0;
  const blocks: Block[] = entries.map((entry, blockIndex) => {
    const type: BlockType = typeof entry === 'string' ? 'paragraph' : (entry.type ?? 'paragraph');
    const rawText = typeof entry === 'string' ? entry : entry.text;
    const lines = rawText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    let html: string;
    if (type === 'quote') {
      html = `<blockquote>${lines.map((line) => escapeHtml(line)).join('<br />')}</blockquote>`;
    } else if (type === 'heading') {
      html = `<h3>${escapeHtml(lines.join(' '))}</h3>`;
    } else {
      html = `<p>${lines.map((line) => escapeHtml(line)).join('<br />')}</p>`;
    }

    const text = stripHtml(html);
    const words = countWords(text);
    const block: Block = {
      id: blockIndex,
      type,
      html,
      text,
      words,
      wordStart: cursor,
      wordEnd: cursor + words,
    };
    if (type === 'heading') block.level = 3;
    cursor += words;
    return block;
  });

  return {
    id: `ch-${index + 1}`,
    title,
    blocks,
    wordCount: cursor,
  };
}

export interface SampleBookInput {
  id: string;
  title: string;
  author: string;
  description: string;
  language: BookLanguage;
  coverStyle: number;
  chapters: Chapter[];
  addedAt: number;
}

/** 生成示例书对象（format 固定为 sample，builtin 为 true） */
export function buildSampleBook(input: SampleBookInput): Book {
  const totalWords = input.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
  return {
    id: input.id,
    title: input.title,
    author: input.author,
    description: input.description,
    language: input.language,
    format: 'sample',
    coverStyle: input.coverStyle,
    chapters: input.chapters,
    totalWords,
    addedAt: input.addedAt,
    builtin: true,
  };
}
