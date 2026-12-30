import type { ParsedBook } from '../../types';
import type { RawBlock } from './html';
import { chaptersFromBlocks, makeRichBlock, type TextRun } from './rich';
import { finalizeParsedBook, titleFromFileName } from './util';

/** RTF 导入限制：单遍扫描，防止深层嵌套 / 超大文件拖垮 WebView */
export const RTF_MAX_BYTES = 20 * 1024 * 1024;
export const RTF_MAX_BLOCKS = 50_000;
const RTF_MAX_DEPTH = 200;

function rtfError(message: string): Error {
  return new Error(message.startsWith('未能解析') ? message : `未能解析该 RTF：${message}`);
}

/** 忽略的目标组（字体表、颜色表、图片、域指令、页眉页脚等） */
const SKIP_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'shp',
  'shpinst',
  'shprslt',
  'object',
  'objdata',
  'objclass',
  'result',
  'header',
  'headerl',
  'headerr',
  'headerf',
  'footer',
  'footerl',
  'footerr',
  'footerf',
  'footnote',
  'annotation',
  'atnid',
  'atnauthor',
  'atndate',
  'listtable',
  'listoverridetable',
  'listtext',
  'listpicture',
  'pntext',
  'revtbl',
  'rsidtbl',
  'generator',
  'xmlnstbl',
  'themedata',
  'colorschememapping',
  'datastore',
  'latentstyles',
  'mmathPr',
  'fldinst',
  'filetbl',
  'pgdsctbl',
  'ftnsep',
  'ftnsepc',
  'aftnsep',
  'aftnsepc',
  'bkmkstart',
  'bkmkend',
]);

const CODE_PAGES: Record<number, string> = {
  874: 'windows-874',
  932: 'shift_jis',
  936: 'gb18030',
  949: 'euc-kr',
  950: 'big5',
  1250: 'windows-1250',
  1251: 'windows-1251',
  1252: 'windows-1252',
  1253: 'windows-1253',
  1254: 'windows-1254',
  1255: 'windows-1255',
  1256: 'windows-1256',
  1257: 'windows-1257',
  1258: 'windows-1258',
  65001: 'utf-8',
  10000: 'macintosh',
};

/** windows-1252 在 0x80–0x9F 区间与 ISO-8859-1 不同（如 0x93/0x94 → 弯引号）；自行映射避免运行环境差异 */
const CP1252_EXTRA = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d,
  0x017d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x9d, 0x017e, 0x0178,
];

function decodeCp1252(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += String.fromCharCode(byte >= 0x80 && byte <= 0x9f ? CP1252_EXTRA[byte - 0x80] : byte);
  }
  return out;
}

function makeDecoder(codePage: number): (bytes: Uint8Array) => string {
  if (codePage === 1252 || !CODE_PAGES[codePage]) return decodeCp1252;
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(CODE_PAGES[codePage], { fatal: false });
  } catch {
    return decodeCp1252;
  }
  return (bytes) => decoder.decode(bytes);
}

/** 把原始字节逐字节映射为 U+0000–U+00FF 字符（不经过 windows-1252 再映射） */
export function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunk));
    out += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return out;
}

/** 从 \stylesheet 组中识别 Heading 1–6 样式编号（如 \s1 ... heading 1;） */
function extractStyleHeadings(src: string): Map<number, number> {
  const map = new Map<number, number>();
  const idx = src.search(/\\stylesheet\b/i);
  if (idx < 0) return map;
  const window = src.slice(idx, Math.min(src.length, idx + 300_000));
  const re = /\{\\s(\d+)\b([^{}]{0,240})/g;
  const cn: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  let match: RegExpExecArray | null;
  while ((match = re.exec(window))) {
    const id = Number(match[1]);
    const name = match[2]
      .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
      .replace(/[\\{};]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const hm = /^heading\s*([1-6])\b/i.exec(name) || /^标题\s*([1-6一二三四五六])/.exec(name);
    if (!hm) continue;
    const raw = hm[1];
    const level = /\d/.test(raw) ? Number(raw) : cn[raw];
    if (level >= 1 && level <= 6) map.set(id, level);
  }
  return map;
}

interface RtfState {
  skip: boolean;
  ucSkip: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

function cloneState(state: RtfState): RtfState {
  return { ...state };
}

/**
 * 纯文本层面的 RTF 解析（输入为逐字节 latin1 字符串或含 Unicode 的字符串）。
 * 独立实现：处理分组、\uN Unicode（含负值代理对）与 \'hh 代码页转义、跳过图片/字体表等目标组、
 * 段落 / 换行 / 制表符、粗体 / 斜体 / 下划线、\outlinelevel 与 Heading 样式标题、列表段落。
 */
export function parseRtfText(text: string, fileName = ''): ParsedBook {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  if (!/^\s*\{\\rtf(?![a-zA-Z])/i.test(src)) throw rtfError('不是有效的 RTF 文件（缺少 {\\rtf 文件头）');

  const styleHeadings = extractStyleHeadings(src);
  const blocks: RawBlock[] = [];
  let runs: TextRun[] = [];
  let pHeading = 0;
  let pList = false;
  let state: RtfState = { skip: false, ucSkip: 1, bold: false, italic: false, underline: false };
  const stack: RtfState[] = [];
  let pendingBytes: number[] = [];
  let decoder = makeDecoder(1252);
  let pendingSkip = 0;

  const pushText = (value: string): void => {
    if (state.skip || !value) return;
    runs.push({ text: value, bold: state.bold, italic: state.italic, underline: state.underline });
  };
  const flushBytes = (): void => {
    if (pendingBytes.length === 0) return;
    const decoded = decoder(Uint8Array.from(pendingBytes));
    pendingBytes = [];
    pushText(decoded);
  };
  const emitText = (value: string): void => {
    flushBytes();
    pushText(value);
  };
  const emitBreak = (): void => {
    if (state.skip) return;
    flushBytes();
    runs.push({ text: '\n', bold: state.bold, italic: state.italic, underline: state.underline });
  };
  const flushParagraph = (): void => {
    if (!state.skip) flushBytes();
    if (!state.skip && runs.length > 0) {
      const type: RawBlock['type'] = pHeading > 0 ? 'heading' : pList ? 'list-item' : 'paragraph';
      const block = makeRichBlock(type, runs, pHeading > 0 ? pHeading : undefined);
      if (block) {
        if (blocks.length >= RTF_MAX_BLOCKS) throw rtfError(`段落数量超过上限（最多 ${RTF_MAX_BLOCKS} 段）`);
        blocks.push(block);
      }
    }
    runs = [];
    pHeading = 0;
    pList = false;
  };
  const resetCharFormat = (): void => {
    state.bold = false;
    state.italic = false;
    state.underline = false;
  };

  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src[i];
    if (ch === '{') {
      if (stack.length >= RTF_MAX_DEPTH) throw rtfError('嵌套层级过深，已拒绝解析');
      stack.push(cloneState(state));
      state = cloneState(state);
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (stack.length === 0) throw rtfError('花括号不匹配，文件可能已损坏');
      state = stack.pop()!;
      pendingSkip = 0;
      i += 1;
      continue;
    }
    if (ch !== '\\') {
      if (ch === '\r' || ch === '\n') {
        i += 1;
        continue;
      }
      if (pendingSkip > 0) {
        pendingSkip -= 1;
        i += 1;
        continue;
      }
      if (state.skip) {
        i += 1;
        continue;
      }
      if (ch === '\t') {
        emitText('\t');
      } else {
        // 先把之前累积的 \'hh 字节按代码页输出，保持字符顺序
        if (pendingBytes.length > 0) flushBytes();
        pushText(ch);
      }
      i += 1;
      continue;
    }

    // 控制序列
    const next = src[i + 1];
    if (next === undefined) break;
    if (next === "'") {
      const hex = src.slice(i + 2, i + 4);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        i += 4;
        if (pendingSkip > 0) {
          pendingSkip -= 1;
          continue;
        }
        if (!state.skip) pendingBytes.push(parseInt(hex, 16));
        continue;
      }
      i += 2;
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      i += 2;
      if (next === '*') {
        state.skip = true;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (pendingSkip > 0) {
          pendingSkip -= 1;
          continue;
        }
        emitText(next);
      } else if (next === '~') {
        if (pendingSkip > 0) {
          pendingSkip -= 1;
          continue;
        }
        emitText(' ');
      } else if (next === '_') {
        if (pendingSkip > 0) {
          pendingSkip -= 1;
          continue;
        }
        emitText('-');
      }
      continue;
    }

    // 控制字：字母 + 可选数字参数 + 可选单个空格分隔符
    let j = i + 1;
    while (j < n && /[a-zA-Z]/.test(src[j])) j += 1;
    const word = src.slice(i + 1, j).toLowerCase();
    let param: number | undefined;
    const numStart = j;
    if (src[j] === '-' && /\d/.test(src[j + 1] ?? '')) j += 1;
    while (j < n && /\d/.test(src[j])) j += 1;
    if (j > numStart) {
      const parsed = Number(src.slice(numStart, j));
      if (Number.isFinite(parsed)) param = parsed;
    }
    if (src[j] === ' ') j += 1;
    i = j;

    if (word === 'bin') {
      if (param && param > 0) i = Math.min(n, i + param);
      continue;
    }
    if (word === 'ansicpg') {
      if (param !== undefined) decoder = makeDecoder(param);
      continue;
    }
    if (SKIP_DESTINATIONS.has(word)) {
      state.skip = true;
      continue;
    }
    if (state.skip) continue;

    switch (word) {
      case 'uc': {
        const value = param ?? 1;
        state.ucSkip = value >= 0 && value <= 32 ? value : 1;
        break;
      }
      case 'u': {
        const value = param ?? 0;
        emitText(String.fromCharCode(value < 0 ? value + 65536 : value));
        pendingSkip = state.ucSkip;
        break;
      }
      case 'par':
      case 'sect':
      case 'page':
        if (!state.skip) flushParagraph();
        break;
      case 'line':
        emitBreak();
        break;
      case 'tab':
        emitText('\t');
        break;
      case 'plain':
        resetCharFormat();
        break;
      case 'b':
        state.bold = param !== 0;
        break;
      case 'i':
        state.italic = param !== 0;
        break;
      case 'ul':
        state.underline = param !== 0;
        break;
      case 'ulnone':
        state.underline = false;
        break;
      case 'pard':
        pHeading = 0;
        pList = false;
        break;
      case 'outlinelevel': {
        const value = param ?? 9;
        pHeading = value >= 0 && value <= 5 ? value + 1 : 0;
        break;
      }
      case 's': {
        if (param !== undefined) {
          if (styleHeadings.has(param)) pHeading = styleHeadings.get(param)!;
          else if (param === 0) pHeading = 0;
        }
        break;
      }
      case 'ls': {
        if (param !== undefined && param > 0) pList = true;
        break;
      }
      case 'emdash':
        emitText('—');
        break;
      case 'endash':
        emitText('–');
        break;
      case 'lquote':
        emitText('‘');
        break;
      case 'rquote':
        emitText('’');
        break;
      case 'ldblquote':
        emitText('“');
        break;
      case 'rdblquote':
        emitText('”');
        break;
      case 'bullet':
        emitText('•');
        break;
      default:
        break;
    }
  }

  flushBytes();
  // 容忍末尾缺少 \par 或未闭合分组：补一个段落结束
  flushParagraph();
  if (blocks.length === 0) throw rtfError('未找到正文内容');

  const chapters = chaptersFromBlocks(blocks);
  if (chapters.length === 0) throw rtfError('未找到正文内容');

  return finalizeParsedBook({
    title: titleFromFileName(fileName) || '未命名文档',
    author: '',
    description: `由 RTF 文件导入，共 ${chapters.length} 章。`,
    format: 'rtf',
    chapters,
    sourceFileName: fileName || undefined,
  });
}

/** 解析 RTF 字节流：逐字节 latin1 预处理后交给 parseRtfText */
export function parseRtfData(data: ArrayBuffer | Uint8Array, fileName = ''): ParsedBook {
  if (!data) throw rtfError('文件内容为空');
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength === 0) throw rtfError('文件内容为空');
  if (bytes.byteLength > RTF_MAX_BYTES) {
    throw rtfError(`文件超过大小上限（最多 ${RTF_MAX_BYTES / (1024 * 1024)} MB）`);
  }
  const latin1 = bytesToLatin1(bytes);
  // 允许 UTF-8 BOM / 前导空白
  const cleaned = latin1.replace(/^(?:\uFEFF|\s)+/, '');
  return parseRtfText(cleaned, fileName);
}
