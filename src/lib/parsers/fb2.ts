import type { BookLanguage, Chapter, ParsedBook } from '../../types';
import { countWords, stripHtml } from '../words';
import { buildChapter, escapeHtml, normalizeWhitespace, type RawBlock } from './html';
import { sanitizeHtml } from './sanitize';
import { finalizeParsedBook, titleFromFileName } from './util';

const INLINE_TAGS: Record<string, string> = {
  emphasis: 'em',
  strong: 'strong',
  code: 'code',
  strikethrough: 's',
  sub: 'sub',
  sup: 'sup',
};

function childElements(el: Element | null | undefined, localName?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (const child of Array.from(el.children)) {
    if (!localName || child.localName === localName) out.push(child);
  }
  return out;
}

function firstChild(el: Element | null | undefined, localName: string): Element | null {
  if (!el) return null;
  for (const child of Array.from(el.children)) if (child.localName === localName) return child;
  return null;
}

function firstDescendant(root: Document | Element, localName: string): Element | null {
  const list = root.getElementsByTagNameNS('*', localName);
  return list.length > 0 ? list[0] : null;
}

function textOf(el: Element | null | undefined): string {
  return normalizeWhitespace(el?.textContent || '');
}

function inlineHtml(node: Node): string {
  if (node.nodeType === 3) return escapeHtml(node.textContent || '');
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  if (el.localName === 'image') return '';
  const inner = Array.from(el.childNodes).map(inlineHtml).join('');
  const tag = INLINE_TAGS[el.localName];
  return tag ? `<${tag}>${inner}</${tag}>` : inner;
}

function inlineOf(el: Element): string {
  return Array.from(el.childNodes).map(inlineHtml).join('');
}

function titleHtml(el: Element): string {
  const paragraphs = childElements(el, 'p');
  if (paragraphs.length > 0) {
    return paragraphs
      .map((p) => inlineOf(p).trim())
      .filter(Boolean)
      .join(' ');
  }
  return inlineOf(el).trim();
}

function titleText(el: Element | null | undefined): string {
  if (!el) return '';
  const paragraphs = childElements(el, 'p');
  if (paragraphs.length > 0) {
    return paragraphs
      .map((p) => textOf(p))
      .filter(Boolean)
      .join(' ');
  }
  return textOf(el);
}

function makeRaw(type: RawBlock['type'], innerHtml: string, level?: number): RawBlock | null {
  const sanitized = sanitizeHtml(innerHtml);
  const text = stripHtml(sanitized);
  if (!text) return null;
  const words = countWords(text);
  if (type === 'heading') {
    const lv = Math.min(6, Math.max(1, level ?? 3));
    return { type, level: lv, html: `<h${lv}>${sanitized}</h${lv}>`, text, words };
  }
  if (type === 'quote') return { type, html: `<blockquote>${sanitized}</blockquote>`, text, words };
  return { type, html: `<p>${sanitized}</p>`, text, words };
}

function sectionBlocks(section: Element, isTopLevel: boolean): RawBlock[] {
  const blocks: RawBlock[] = [];
  const push = (block: RawBlock | null): void => {
    if (block) blocks.push(block);
  };

  const quoteLines = (el: Element): string[] => {
    const lines: string[] = [];
    for (const child of Array.from(el.children)) {
      const name = child.localName;
      if (name === 'v' || name === 'p' || name === 'text-author') {
        const line = inlineOf(child).trim();
        if (line) lines.push(line);
      } else if (name === 'stanza' || name === 'poem' || name === 'cite' || name === 'epigraph') {
        lines.push(...quoteLines(child));
      }
    }
    return lines;
  };

  const quoteFromChildren = (el: Element): string => {
    const parts = quoteLines(el);
    if (parts.length === 0) {
      const inline = inlineOf(el).trim();
      if (inline) parts.push(inline);
    }
    return parts.join('<br/>');
  };

  const walk = (el: Element, top: boolean): void => {
    for (const child of Array.from(el.children)) {
      const name = child.localName;
      switch (name) {
        case 'title': {
          if (!top) push(makeRaw('heading', escapeHtml(titleText(child)), 2));
          break;
        }
        case 'subtitle': {
          push(makeRaw('heading', escapeHtml(titleText(child)), 3));
          break;
        }
        case 'p': {
          push(makeRaw('paragraph', inlineOf(child)));
          break;
        }
        case 'empty-line':
        case 'image':
        case 'binary':
          break;
        case 'poem': {
          const titleEl = firstChild(child, 'title');
          if (titleEl) push(makeRaw('heading', escapeHtml(titleText(titleEl)), 3));
          const stanzas = childElements(child, 'stanza');
          if (stanzas.length > 0) {
            for (const stanza of stanzas) {
              const sub = firstChild(stanza, 'subtitle');
              if (sub) push(makeRaw('heading', escapeHtml(titleText(sub)), 4));
              const lines = quoteLines(stanza);
              if (lines.length > 0) push(makeRaw('quote', lines.join('<br/>')));
            }
          } else {
            const lines = quoteLines(child);
            if (lines.length > 0) push(makeRaw('quote', lines.join('<br/>')));
          }
          for (const author of childElements(child, 'text-author')) push(makeRaw('paragraph', inlineOf(author)));
          for (const date of childElements(child, 'date')) push(makeRaw('paragraph', inlineOf(date)));
          break;
        }
        case 'cite':
        case 'epigraph': {
          const html = quoteFromChildren(child);
          if (html) push(makeRaw('quote', html));
          break;
        }
        case 'table': {
          for (const row of Array.from(child.getElementsByTagNameNS('*', 'tr'))) {
            const cells = Array.from(row.children)
              .filter((c) => c.localName === 'td' || c.localName === 'th')
              .map((c) => textOf(c))
              .filter(Boolean);
            if (cells.length > 0) push(makeRaw('paragraph', escapeHtml(cells.join(' · '))));
          }
          break;
        }
        case 'section': {
          walk(child, false);
          break;
        }
        case 'annotation':
        case 'text-author':
        case 'date': {
          walk(child, false);
          break;
        }
        default: {
          if (child.children.length > 0) walk(child, false);
          else push(makeRaw('paragraph', inlineOf(child)));
        }
      }
    }
  };

  walk(section, isTopLevel);
  return blocks;
}

/** 解析 FictionBook (FB2) XML 文本 */
export function parseFb2(xml: string, fileName = ''): ParsedBook {
  const source = String(xml ?? '').replace(/^\uFEFF/, '');
  if (!source.trim()) throw new Error('未能解析该 FB2：文件内容为空');

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(source, 'application/xml');
  } catch {
    throw new Error('未能解析该 FB2：XML 格式错误');
  }
  const root = doc.documentElement;
  const parseError =
    !root ||
    root.localName.toLowerCase() === 'parsererror' ||
    doc.getElementsByTagName('parsererror').length > 0 ||
    doc.getElementsByTagNameNS('*', 'parsererror').length > 0;
  if (parseError) throw new Error('未能解析该 FB2：XML 格式错误');
  if (root.localName !== 'FictionBook') throw new Error('未能解析该 FB2：不是有效的 FictionBook 文件');

  const descriptionEl = firstDescendant(doc, 'description');
  const titleInfo = firstChild(descriptionEl, 'title-info');
  const bookTitle = textOf(firstChild(titleInfo, 'book-title'));

  const authors: string[] = [];
  for (const authorEl of childElements(titleInfo, 'author')) {
    const name = ['first-name', 'middle-name', 'last-name']
      .map((tag) => textOf(firstChild(authorEl, tag)))
      .filter(Boolean)
      .join(' ');
    if (name && !authors.includes(name)) authors.push(name);
  }

  const langTag = textOf(firstChild(titleInfo, 'lang')).toLowerCase();
  let bookLanguage: BookLanguage | undefined;
  if (langTag.startsWith('zh')) bookLanguage = 'zh';
  else if (langTag.startsWith('en')) bookLanguage = 'en';

  const annotationEl = firstChild(titleInfo, 'annotation');
  const annotationParagraphs = annotationEl
    ? Array.from(annotationEl.getElementsByTagNameNS('*', 'p'))
        .map((p) => textOf(p))
        .filter(Boolean)
    : [];
  const annotationText = annotationParagraphs.length > 0 ? annotationParagraphs.join(' ') : textOf(annotationEl);

  const bodies = childElements(root, 'body').filter((body) => {
    const name = (body.getAttribute('name') || '').trim().toLowerCase();
    return name !== 'notes' && name !== 'comments';
  });
  if (bodies.length === 0) throw new Error('未能解析该 FB2：未找到正文内容');

  const chapters: Chapter[] = [];
  for (const body of bodies) {
    const sections = childElements(body, 'section');
    const targets =
      sections.length > 0
        ? sections.map((section) => ({ title: titleText(firstChild(section, 'title')), el: section }))
        : [{ title: titleText(firstChild(body, 'title')), el: body }];
    for (const target of targets) {
      const raw = sectionBlocks(target.el, true);
      if (raw.length === 0) continue;
      chapters.push(buildChapter(chapters.length, target.title || `第 ${chapters.length + 1} 章`, raw));
    }
  }
  if (chapters.length === 0) throw new Error('未能解析该 FB2：未找到正文内容');

  const title = bookTitle || titleFromFileName(fileName) || '未命名文档';
  const description = annotationText
    ? annotationText.length > 300
      ? `${annotationText.slice(0, 300)}…`
      : annotationText
    : `由 FB2 文件导入，共 ${chapters.length} 章。`;
  return finalizeParsedBook({
    title,
    author: authors.join(', '),
    description,
    language: bookLanguage,
    format: 'fb2',
    chapters,
    sourceFileName: fileName || undefined,
  });
}
