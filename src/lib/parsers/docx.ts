import JSZip from 'jszip';
import type { ParsedBook } from '../../types';
import { inspectZipContainer } from '../backup';
import { normalizeWhitespace, type RawBlock } from './html';
import { chaptersFromBlocks, makeRichBlock, type TextRun } from './rich';
import { finalizeParsedBook, titleFromFileName } from './util';

/** DOCX 导入限制：防止压缩炸弹 / 超大 XML 拖垮 WebView */
export const DOCX_MAX_BYTES = 40 * 1024 * 1024;
export const DOCX_MAX_TOTAL_UNCOMPRESSED = 80 * 1024 * 1024;
export const DOCX_MAX_XML_BYTES = 16 * 1024 * 1024;
export const DOCX_MAX_BLOCKS = 50_000;

function docxError(message: string): Error {
  return new Error(message.startsWith('未能解析') ? message : `未能解析该 DOCX：${message}`);
}

function childrenOf(el: Element | null | undefined, localName?: string): Element[] {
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

function attr(el: Element | null | undefined, name: string): string {
  if (!el) return '';
  return (el.getAttribute(name) ?? el.getAttribute(`w:${name}`) ?? '').trim();
}

function parseXml(text: string, label: string): Document {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(text, 'application/xml');
  } catch {
    throw docxError(`${label} XML 无法解析`);
  }
  const root = doc.documentElement;
  if (!root || root.localName === 'parsererror' || doc.getElementsByTagName('parsererror').length > 0) {
    throw docxError(`${label} XML 无法解析`);
  }
  return doc;
}

function plainTextOf(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Element): void => {
    for (const child of Array.from(node.children)) {
      const name = child.localName;
      if (name === 't') parts.push(child.textContent || '');
      else if (name === 'tab' || name === 'ptab' || name === 'br' || name === 'cr') parts.push(' ');
      else if (name === 'noBreakHyphen') parts.push('-');
      else if (name === 'del' || name === 'moveFrom' || name === 'drawing' || name === 'pict' || name === 'object') continue;
      else walk(child);
    }
  };
  walk(el);
  return parts.join('');
}

function styleHeadingsFromXml(stylesDoc: Document | null): Map<string, number> {
  const map = new Map<string, number>();
  if (!stylesDoc) return map;
  const numeric: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  for (const style of Array.from(stylesDoc.getElementsByTagNameNS('*', 'style'))) {
    const styleId = attr(style, 'styleId');
    if (!styleId) continue;
    const nameEl = firstChild(style, 'name');
    const name = normalizeWhitespace(attr(nameEl, 'val') || nameEl?.textContent || '');
    const match = /^heading\s*([1-6])$/i.exec(name) || /^标题\s*([1-6一二三四五六])/.exec(name);
    if (!match) continue;
    const raw = match[1];
    const level = /\d/.test(raw) ? Number(raw) : numeric[raw];
    if (level >= 1 && level <= 6) map.set(styleId, level);
  }
  return map;
}

function truthyProp(el: Element | null): boolean {
  if (!el) return false;
  const val = attr(el, 'val').toLowerCase();
  return !(val === '0' || val === 'false' || val === 'off' || val === 'none');
}

function parseRun(run: Element, runs: TextRun[]): void {
  const rPr = firstChild(run, 'rPr');
  const bold = truthyProp(firstChild(rPr, 'b'));
  const italic = truthyProp(firstChild(rPr, 'i'));
  const uEl = firstChild(rPr, 'u');
  const underline = Boolean(uEl) && attr(uEl, 'val').toLowerCase() !== 'none';
  for (const child of Array.from(run.children)) {
    const name = child.localName;
    if (name === 't') {
      runs.push({ text: child.textContent || '', bold, italic, underline });
    } else if (name === 'tab' || name === 'ptab') {
      runs.push({ text: '\t', bold, italic, underline });
    } else if (name === 'br' || name === 'cr') {
      runs.push({ text: '\n', bold, italic, underline });
    } else if (name === 'noBreakHyphen') {
      runs.push({ text: '-', bold, italic, underline });
    }
  }
}

function collectInline(el: Element, runs: TextRun[]): void {
  for (const child of Array.from(el.children)) {
    const name = child.localName;
    if (name === 'r') {
      parseRun(child, runs);
    } else if (name === 'hyperlink' || name === 'ins' || name === 'smartTag' || name === 'fldSimple' || name === 'customXml' || name === 'moveTo') {
      collectInline(child, runs);
    } else if (name === 'sdt') {
      const content = firstChild(child, 'sdtContent');
      if (content) collectInline(content, runs);
    } else if (name === 'del' || name === 'moveFrom' || name === 'pPr' || name === 'oMath' || name === 'oMathPara') {
      continue;
    }
  }
}

function inlineRunsOfParagraph(p: Element): TextRun[] {
  const runs: TextRun[] = [];
  collectInline(p, runs);
  return runs;
}

export interface DocxParseOptions {
  fileName?: string;
}

/** 解析 DOCX（OOXML）为 ParsedBook：正文段落/标题/列表/粗斜体/下划线/换行/表格 + 核心属性 */
export async function parseDocxData(data: ArrayBuffer | Uint8Array, fileName = ''): Promise<ParsedBook> {
  if (!data) throw docxError('文件内容为空');
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength === 0) throw docxError('文件内容为空');
  if (bytes.byteLength > DOCX_MAX_BYTES) {
    throw docxError(`文件超过大小上限（最多 ${DOCX_MAX_BYTES / (1024 * 1024)} MB）`);
  }

  let entries;
  try {
    entries = inspectZipContainer(bytes);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('未能解析')) throw err;
    throw docxError(err instanceof Error ? err.message : '不是有效的 DOCX 压缩包');
  }
  const entryMap = new Map(entries.map((entry) => [entry.name, entry]));
  const documentEntry = entryMap.get('word/document.xml');
  if (!documentEntry) throw docxError('缺少 word/document.xml（不是有效的 Word 文档，或为旧版 .doc 改名）');
  let totalUncompressed = 0;
  for (const entry of entries) {
    if (entry.uncompressedSize > DOCX_MAX_XML_BYTES && entry.name.startsWith('word/')) {
      throw docxError(`文档内容 ${entry.name} 解压后超过大小上限`);
    }
    totalUncompressed += entry.uncompressedSize;
  }
  if (totalUncompressed > DOCX_MAX_TOTAL_UNCOMPRESSED) throw docxError('文档解压总量超过大小上限');
  if (documentEntry.uncompressedSize > DOCX_MAX_XML_BYTES) throw docxError('正文 XML 超过大小上限');

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw docxError('不是有效的 DOCX 压缩包');
  }

  const readXmlText = async (path: string, required: boolean): Promise<string | null> => {
    const entry = entryMap.get(path);
    const file = zip.file(path);
    if (!entry || !file) {
      if (required) throw docxError(`缺少 ${path}`);
      return null;
    }
    if (entry.uncompressedSize > DOCX_MAX_XML_BYTES) throw docxError(`${path} 超过大小上限`);
    try {
      const text = await file.async('string');
      if (text.length > DOCX_MAX_XML_BYTES) throw docxError(`${path} 超过大小上限`);
      return text;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('未能解析')) throw err;
      throw docxError(`${path} 解压失败或已损坏`);
    }
  };

  const documentXml = await readXmlText('word/document.xml', true);
  const doc = parseXml(documentXml!, '正文');
  const root = doc.documentElement;
  if (root.localName !== 'document') throw docxError('word/document.xml 结构无效');
  const body = firstChild(root, 'body');
  if (!body) throw docxError('文档缺少正文 body');

  let stylesDoc: Document | null = null;
  const stylesXml = await readXmlText('word/styles.xml', false);
  if (stylesXml) {
    try {
      stylesDoc = parseXml(stylesXml, '样式表');
    } catch {
      stylesDoc = null; // 样式表损坏不阻断正文导入
    }
  }
  const styleHeadings = styleHeadingsFromXml(stylesDoc);

  let title = '';
  let author = '';
  let description = '';
  const coreXml = await readXmlText('docProps/core.xml', false);
  if (coreXml) {
    try {
      const core = parseXml(coreXml, '文档属性');
      const pick = (localName: string): string => {
        const list = core.getElementsByTagNameNS('*', localName);
        return list.length > 0 ? normalizeWhitespace(list[0].textContent || '') : '';
      };
      title = pick('title');
      author = pick('creator');
      description = pick('description') || pick('subject');
    } catch {
      // 核心属性损坏时忽略元数据
    }
  }

  const blocks: RawBlock[] = [];
  const pushBlock = (block: RawBlock | null): void => {
    if (!block) return;
    if (blocks.length >= DOCX_MAX_BLOCKS) throw docxError(`段落数量超过上限（最多 ${DOCX_MAX_BLOCKS} 段）`);
    blocks.push(block);
  };

  const paragraphBlock = (p: Element): void => {
    const pPr = firstChild(p, 'pPr');
    let headingLevel = 0;
    let isList = false;
    if (pPr) {
      const pStyle = firstChild(pPr, 'pStyle');
      const styleId = attr(pStyle, 'val');
      if (styleId) {
        const direct = /^Heading\s*([1-6])$/i.exec(styleId) || /^标题\s*([1-6])/.exec(styleId);
        if (direct) headingLevel = Number(direct[1]);
        else if (styleHeadings.has(styleId)) headingLevel = styleHeadings.get(styleId)!;
      }
      const outline = firstChild(pPr, 'outlineLvl');
      const outlineVal = attr(outline, 'val');
      if (/^\d+$/.test(outlineVal)) {
        const n = Number(outlineVal);
        if (n >= 0 && n <= 5) headingLevel = n + 1;
        else if (n >= 6) headingLevel = 0;
      }
      isList = Boolean(firstChild(pPr, 'numPr'));
    }
    const runs = inlineRunsOfParagraph(p);
    if (headingLevel > 0) pushBlock(makeRichBlock('heading', runs, headingLevel));
    else if (isList) pushBlock(makeRichBlock('list-item', runs));
    else pushBlock(makeRichBlock('paragraph', runs));
  };

  const tableBlocks = (tbl: Element): void => {
    for (const row of Array.from(tbl.getElementsByTagNameNS('*', 'tr'))) {
      // 跳过嵌套表格中属于内层表格的行（由内层表格自己处理）
      let parent = row.parentElement;
      let nested = false;
      while (parent && parent !== tbl) {
        if (parent.localName === 'tbl') {
          nested = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (nested) continue;
      const cells: string[] = [];
      for (const cell of childrenOf(row, 'tc')) {
        const paragraphs = Array.from(cell.getElementsByTagNameNS('*', 'p'));
        const text = paragraphs.map((p) => normalizeWhitespace(plainTextOf(p))).filter(Boolean).join(' ');
        if (text) cells.push(text);
      }
      if (cells.length === 0) continue;
      const text = cells.join(' · ');
      const block = makeRichBlock('paragraph', [{ text }]);
      pushBlock(block);
    }
  };

  const walk = (container: Element): void => {
    for (const child of Array.from(container.children)) {
      const name = child.localName;
      if (name === 'p') paragraphBlock(child);
      else if (name === 'tbl') tableBlocks(child);
      else if (name === 'sdt') {
        const content = firstChild(child, 'sdtContent');
        if (content) walk(content);
      } else if (name === 'sectPr' || name === 'bookmarkStart' || name === 'bookmarkEnd' || name === 'proofErr') {
        continue;
      } else if (name === 'customXml' || name === 'ins' || name === 'moveTo') {
        walk(child);
      }
    }
  };
  walk(body);

  const chapters = chaptersFromBlocks(blocks);
  if (chapters.length === 0 || blocks.length === 0) throw docxError('未找到正文内容');

  const fallbackTitle = titleFromFileName(fileName) || '未命名文档';
  const cleanTitle = (title || fallbackTitle).slice(0, 200);
  const descSource = description ? description.slice(0, 300) : `由 DOCX 文件导入，共 ${chapters.length} 章。`;
  return finalizeParsedBook({
    title: cleanTitle,
    author: author.slice(0, 200),
    description: descSource,
    format: 'docx',
    chapters,
    sourceFileName: fileName || undefined,
  });
}

