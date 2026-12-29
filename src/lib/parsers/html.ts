import type { Block, BlockType, Chapter, ParsedBook } from '../../types';
import { countWords, stripHtml } from '../words';
import { sanitizeHtml } from './sanitize';
import { finalizeParsedBook, titleFromFileName } from './util';

/**
 * HTML → 块（Block）抽取
 * 输入为已解析的 DOM 元素（EPUB 章节 body / Markdown 经 marked 生成的 HTML），
 * 输出按文档顺序排列的原始块（未做 wordStart / wordEnd 累计）。
 */

const NODE_ELEMENT = 1;
const NODE_TEXT = 3;

export function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeWhitespace(text: string): string {
  return String(text ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RawBlock {
  type: BlockType;
  level?: number;
  html: string;
  text: string;
  words: number;
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'SVG',
  'MATH',
  'CANVAS',
  'AUDIO',
  'VIDEO',
  'SOURCE',
  'TRACK',
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'OPTION',
  'LINK',
  'META',
  'BASE',
  'TITLE',
  'HEAD',
  'MAP',
  'AREA',
  'DIALOG',
]);

const SKIP_SELECTOR = Array.from(SKIP_TAGS, (t) => t.toLowerCase()).join(',');

const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'PRE',
  'HR',
  'IMG',
  'DIV',
  'SECTION',
  'ARTICLE',
  'MAIN',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'NAV',
  'CENTER',
  'ADDRESS',
  'DETAILS',
  'SUMMARY',
  'FIGURE',
  'FIGCAPTION',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TD',
  'TH',
  'DL',
  'DT',
  'DD',
  'HGROUP',
  'MENU',
  'DIR',
  'FIELDSET',
  'BODY',
  'HTML',
]);

/** `<p>` 等内部出现这些直接子元素时改为递归处理（多见于排版不规范的 EPUB） */
const NESTED_BLOCK_CHILDREN = new Set([
  'P',
  'DIV',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'PRE',
  'TABLE',
  'HR',
  'SECTION',
  'ARTICLE',
  'FIGURE',
]);

function tagOf(el: Element): string {
  return (el.tagName || '').toUpperCase();
}

function hasNestedBlockChild(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (NESTED_BLOCK_CHILDREN.has(tagOf(child))) return true;
  }
  return false;
}

/**
 * 从 DOM 元素中抽取原始块（按文档顺序）。
 * 递归进入容器元素；连续的文本 / 内联节点合并为段落；纯图片 run 拆为 image 块。
 */
export function extractBlocksFromElement(root: Element): RawBlock[] {
  const doc = root.ownerDocument ?? (root as unknown as Document);
  const blocks: RawBlock[] = [];

  const pushText = (type: BlockType, innerHtml: string, level?: number): void => {
    const sanitized = sanitizeHtml(innerHtml);
    const text = stripHtml(sanitized);
    if (!text) return;
    const words = countWords(text);
    let html: string;
    let safeLevel: number | undefined;
    if (type === 'heading') {
      safeLevel = Math.min(6, Math.max(1, Math.round(level ?? 2)));
      html = `<h${safeLevel}>${sanitized}</h${safeLevel}>`;
    } else if (type === 'quote') {
      html = `<blockquote>${sanitized}</blockquote>`;
    } else if (type === 'list-item') {
      html = `<li>${sanitized}</li>`;
    } else {
      html = `<p>${sanitized}</p>`;
    }
    const raw: RawBlock = { type, html, text, words };
    if (safeLevel !== undefined) raw.level = safeLevel;
    blocks.push(raw);
  };

  const emitImage = (img: Element): void => {
    const src = (img.getAttribute('src') || '').trim();
    if (!/^(data:image\/|https?:\/\/)/i.test(src)) return;
    const alt = normalizeWhitespace(img.getAttribute('alt') || '');
    blocks.push({
      type: 'image',
      html: `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />`,
      text: alt,
      words: 0,
    });
  };

  const emitInlineNodes = (nodes: Node[]): void => {
    if (nodes.length === 0) return;
    const wrapper = doc.createElement('div');
    for (const node of nodes) wrapper.appendChild(node.cloneNode(true));
    wrapper.querySelectorAll(SKIP_SELECTOR).forEach((el) => el.remove());

    const hasText = normalizeWhitespace(wrapper.textContent || '').length > 0;
    if (!hasText) {
      wrapper.querySelectorAll('img').forEach((img) => emitImage(img));
      return;
    }
    pushText('paragraph', wrapper.innerHTML);
  };

  const handleList = (list: Element): void => {
    for (const child of Array.from(list.children)) {
      const tag = tagOf(child);
      if (tag === 'LI') {
        handleListItem(child);
      } else if (tag === 'UL' || tag === 'OL' || tag === 'MENU' || tag === 'DIR') {
        handleList(child);
      } else if (BLOCK_TAGS.has(tag) && !SKIP_TAGS.has(tag)) {
        handleBlock(child, tag);
      } else {
        // 列表直接包含内联内容（不规范 HTML）：按单条 list-item 处理
        const clone = child.cloneNode(true) as Element;
        clone.querySelectorAll(SKIP_SELECTOR).forEach((el) => el.remove());
        pushText('list-item', clone.outerHTML);
      }
    }
  };

  const handleListItem = (li: Element): void => {
    const clone = li.cloneNode(true) as Element;
    clone.querySelectorAll(SKIP_SELECTOR).forEach((el) => el.remove());
    clone.querySelectorAll('ul, ol').forEach((el) => el.remove());

    const text = normalizeWhitespace(clone.textContent || '');
    if (text) {
      pushText('list-item', clone.innerHTML);
    } else {
      clone.querySelectorAll('img').forEach((img) => emitImage(img));
    }

    // 嵌套列表（最近 li 祖先为当前 li），按文档顺序继续展开
    const nested = Array.from(li.querySelectorAll('ul, ol')).filter((list) => list.closest('li') === li);
    for (const list of nested) handleList(list);
  };

  const handleTable = (table: Element): void => {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) {
      walkContainer(table);
      return;
    }
    for (const row of rows) {
      const cells = Array.from(row.children).filter((c) => {
        const t = tagOf(c);
        return t === 'TD' || t === 'TH';
      });
      const parts = cells.map((c) => normalizeWhitespace(c.textContent || '')).filter(Boolean);
      if (parts.length === 0) continue;
      const joined = parts.join(' · ');
      pushText('paragraph', escapeHtml(joined));
    }
  };

  const handleBlock = (el: Element, tag: string): void => {
    if (SKIP_TAGS.has(tag)) return;
    switch (tag) {
      case 'P': {
        if (hasNestedBlockChild(el)) {
          walkContainer(el);
          return;
        }
        const text = normalizeWhitespace(el.textContent || '');
        if (!text) {
          el.querySelectorAll('img').forEach((img) => emitImage(img));
          return;
        }
        pushText('paragraph', el.innerHTML);
        return;
      }
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6': {
        const level = Number(tag.charAt(1));
        const text = normalizeWhitespace(el.textContent || '');
        if (!text) {
          el.querySelectorAll('img').forEach((img) => emitImage(img));
          return;
        }
        pushText('heading', el.innerHTML, level);
        return;
      }
      case 'UL':
      case 'OL':
      case 'MENU':
      case 'DIR': {
        handleList(el);
        return;
      }
      case 'LI': {
        handleListItem(el);
        return;
      }
      case 'BLOCKQUOTE': {
        pushText('quote', el.innerHTML);
        return;
      }
      case 'PRE': {
        const text = (el.textContent || '')
          .replace(/\r\n?/g, '\n')
          .replace(/\u00a0/g, ' ')
          .replace(/^\n+|\n+$/g, '')
          .replace(/[ \t]+$/gm, '');
        if (!text.trim()) return;
        const languageClass = Array.from(el.querySelector('code')?.classList ?? [])
          .find((name) => /^language-[\w+-]+$/i.test(name));
        const classAttr = languageClass ? ` class="${languageClass.toLowerCase()}"` : '';
        blocks.push({
          type: 'code',
          html: `<pre><code${classAttr}>${escapeHtml(text)}</code></pre>`,
          text,
          words: countWords(text),
        });
        return;
      }
      case 'HR': {
        blocks.push({ type: 'divider', html: '<hr />', text: '', words: 0 });
        return;
      }
      case 'IMG': {
        emitImage(el);
        return;
      }
      case 'TABLE': {
        handleTable(el);
        return;
      }
      default: {
        walkContainer(el);
      }
    }
  };

  const walkContainer = (container: Element): void => {
    let buffer: Node[] = [];
    const flush = (): void => {
      if (buffer.length === 0) return;
      const chunk = buffer;
      buffer = [];
      emitInlineNodes(chunk);
    };

    for (const child of Array.from(container.childNodes)) {
      if (child.nodeType === NODE_TEXT) {
        const content = child.textContent || '';
        if (buffer.length > 0 || content.trim().length > 0) buffer.push(child);
        continue;
      }
      if (child.nodeType !== NODE_ELEMENT) continue;
      const el = child as Element;
      const tag = tagOf(el);
      if (SKIP_TAGS.has(tag)) continue;
      if (tag === 'BR') {
        buffer.push(child);
        continue;
      }
      if (BLOCK_TAGS.has(tag)) {
        flush();
        handleBlock(el, tag);
      } else {
        buffer.push(child);
      }
    }
    flush();
  };

  walkContainer(root);
  return blocks;
}

/** 解析 HTML 片段字符串并抽取原始块（Markdown / 片段复用） */
export function extractBlocksFromHtml(html: string): RawBlock[] {
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
  if (!doc.body) return [];
  return extractBlocksFromElement(doc.body);
}

/**
 * 为原始块分配章内 id（从 0 递增）、wordStart / wordEnd 与 words。
 * image / divider 块固定计 0 字词，避免图片 alt 文本干扰阅读统计。
 */
export function finalizeBlocks(raw: RawBlock[]): Block[] {
  let cursor = 0;
  return raw.map((rb, index) => {
    const zeroWeight = rb.type === 'image' || rb.type === 'divider';
    const words = zeroWeight ? 0 : Math.max(0, Math.round(rb.words));
    const block: Block = {
      id: index,
      type: rb.type,
      html: rb.html,
      text: rb.text,
      words,
      wordStart: cursor,
      wordEnd: cursor + words,
    };
    if (rb.type === 'heading') block.level = rb.level ?? 2;
    cursor += words;
    return block;
  });
}

/** 由原始块构建章节（id = `ch-{index+1}`，wordCount = 末块 wordEnd） */
export function buildChapter(index: number, title: string, rawBlocks: RawBlock[]): Chapter {
  const blocks = finalizeBlocks(rawBlocks);
  const wordCount = blocks.length > 0 ? blocks[blocks.length - 1].wordEnd : 0;
  return {
    id: `ch-${index + 1}`,
    title: (title || '').trim() || `第 ${index + 1} 章`,
    blocks,
    wordCount,
  };
}

const HTML_STRIP_SELECTOR =
  'script, style, noscript, template, iframe, object, embed, svg, canvas, form, button, input, select, textarea, nav, header, footer, aside, link, meta, base';

function elementDepth(el: Element, root: Element): number {
  let depth = 0;
  let cur = el.parentElement;
  while (cur && cur !== root) {
    depth += 1;
    cur = cur.parentElement;
  }
  return depth;
}

/** 解析完整 HTML 文档：多顶层 h1/h2 时按标题切章，否则单章「正文」；移除远程图片与脚本样式等非正文 */
export function parseHtml(html: string, fileName = ''): ParsedBook {
  const source = String(html ?? '').replace(/^\uFEFF/, '');
  if (!source.trim()) throw new Error('未能解析该 HTML：文件内容为空');
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const body = doc.body;
  if (!body) throw new Error('未能解析该 HTML：未找到正文内容');

  const metaContent = (name: string): string => {
    for (const meta of Array.from(doc.querySelectorAll('meta'))) {
      if ((meta.getAttribute('name') || '').trim().toLowerCase() === name) {
        const content = normalizeWhitespace(meta.getAttribute('content') || '');
        if (content) return content;
      }
    }
    return '';
  };

  const metaTitle = normalizeWhitespace(doc.querySelector('title')?.textContent || '');
  const firstH1 = normalizeWhitespace(body.querySelector('h1')?.textContent || '');
  const metaAuthor = metaContent('author');
  const metaDescription = metaContent('description');

  body.querySelectorAll(HTML_STRIP_SELECTOR).forEach((el) => el.remove());
  body.querySelectorAll('img').forEach((img) => {
    if (!/^data:image\//i.test((img.getAttribute('src') || '').trim())) img.remove();
  });

  // 顶层标题 = 文档中最浅层级的 h1/h2
  const headings = Array.from(body.querySelectorAll('h1, h2'));
  const minDepth = headings.reduce((min, el) => Math.min(min, elementDepth(el, body)), Infinity);
  const boundaries = headings.filter((el) => elementDepth(el, body) === minDepth);

  interface RawChapter {
    title: string;
    raw: RawBlock[];
  }
  const rawChapters: RawChapter[] = [];
  const blocksFromNodes = (nodes: Node[]): RawBlock[] => {
    const wrapper = doc.createElement('div');
    for (const node of nodes) wrapper.appendChild(node.cloneNode(true));
    return extractBlocksFromElement(wrapper);
  };

  if (boundaries.length < 2) {
    rawChapters.push({ title: '正文', raw: extractBlocksFromElement(body) });
  } else {
    const boundarySet = new Set<Node>(boundaries);
    const prefaceNodes: Node[] = [];
    const sections: Array<{ title: string; nodes: Node[] }> = [];
    let target: Node[] = prefaceNodes;

    const visit = (node: Node): void => {
      if (node.nodeType === NODE_ELEMENT) {
        const el = node as Element;
        if (boundarySet.has(el)) {
          const section = {
            title: normalizeWhitespace(el.textContent || '') || `第 ${sections.length + 1} 章`,
            nodes: [] as Node[],
          };
          sections.push(section);
          target = section.nodes;
          return;
        }
        if (boundaries.some((heading) => el.contains(heading))) {
          for (const child of Array.from(el.childNodes)) visit(child);
          return;
        }
      }
      target.push(node);
    };
    for (const child of Array.from(body.childNodes)) visit(child);

    if (prefaceNodes.length > 0) {
      const preface = blocksFromNodes(prefaceNodes);
      if (preface.length > 0) rawChapters.push({ title: '前言', raw: preface });
    }
    for (const section of sections) rawChapters.push({ title: section.title, raw: blocksFromNodes(section.nodes) });
  }

  const chapters: Chapter[] = [];
  for (const rc of rawChapters) {
    if (rc.raw.length === 0) continue;
    chapters.push(buildChapter(chapters.length, rc.title, rc.raw));
  }
  if (chapters.length === 0) throw new Error('未能解析该 HTML：未找到正文内容');

  const title = metaTitle || firstH1 || titleFromFileName(fileName) || '未命名文档';
  const description = metaDescription
    ? metaDescription.length > 300
      ? `${metaDescription.slice(0, 300)}…`
      : metaDescription
    : `由 HTML 文件导入，共 ${chapters.length} 章。`;
  return finalizeParsedBook({
    title,
    author: metaAuthor,
    description,
    format: 'html',
    chapters,
    sourceFileName: fileName || undefined,
  });
}
