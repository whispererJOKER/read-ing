import type { BookLanguage, Chapter, ParsedBook } from '../../types';
import { buildChapter, extractBlocksFromElement, normalizeWhitespace, type RawBlock } from './html';
import { finalizeParsedBook, titleFromFileName } from './util';

/**
 * 无 DRM MOBI 6（PalmDOC）导入：本项目原创最小解析器，不依赖第三方 MOBI 库。
 * 支持：PalmDB/BACKMOBI 容器、MOBI 6 头与 EXTH 元数据、压缩类型 1（未压缩）与 2（PalmDOC LZ77）、
 * UTF-8 / Windows-1252 / GBK / Big5 文本编码、NCX 目录（INDX/TAGX/CNCX）、按标题切章、
 * 封面与正文内嵌位图（白名单 PNG/JPEG/GIF/WebP，data URL 内联）。
 * 明确不支持：DRM/加密、KF8/AZW3（version >= 8）、HUFF/CDIC（压缩类型 17480）、字体/音频/视频/远程资源。
 * 所有长度、记录边界与解压输出均受上限约束；HTML 复用项目统一白名单净化，不执行脚本。
 */

export const MOBI_MAX_BYTES = 50 * 1024 * 1024;
export const MOBI_MAX_RECORDS = 8192;
export const MOBI_MAX_TEXT_RECORDS = 4096;
export const MOBI_MAX_TEXT_BYTES = 24 * 1024 * 1024;
export const MOBI_MAX_TEXT_RECORD_BYTES = 1024 * 1024;
export const MOBI_MAX_RECORD_BYTES = 4 * 1024 * 1024;
export const MOBI_MAX_RECORD_OUTPUT = 1024 * 1024;
export const MOBI_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MOBI_MAX_IMAGE_TOTAL_BYTES = 12 * 1024 * 1024;
export const MOBI_MAX_IMAGES = 64;
export const MOBI_MAX_CHAPTERS = 2000;
export const MOBI_MAX_BLOCKS = 50_000;
export const MOBI_MAX_CHARS = 4_000_000;

const NO_INDEX = 0xffffffff;
const MOBI_HEADER_MIN_LENGTH = 228;

function mobiError(detail: string): Error {
  return new Error(`未能解析该 MOBI：${detail}`);
}

export function isMobiFileName(fileName: string): boolean {
  return /\.(?:mobi|prc)$/i.test(String(fileName || ''));
}

export function isKf8FileName(fileName: string): boolean {
  return /\.(?:azw3?|kf8)$/i.test(String(fileName || ''));
}

function u16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

function u32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

interface MobiDecoder {
  decode(input?: Uint8Array): string;
}

const WINDOWS_1252_EXTRA: Record<number, string> = {
  0x80: '\u20ac', 0x82: '\u201a', 0x83: '\u0192', 0x84: '\u201e', 0x85: '\u2026', 0x86: '\u2020', 0x87: '\u2021',
  0x88: '\u02c6', 0x89: '\u2030', 0x8a: '\u0160', 0x8b: '\u2039', 0x8c: '\u0152', 0x8e: '\u017d', 0x91: '\u2018',
  0x92: '\u2019', 0x93: '\u201c', 0x94: '\u201d', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014', 0x98: '\u02dc',
  0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203a', 0x9c: '\u0153', 0x9e: '\u017e', 0x9f: '\u0178',
};

/** 显式 Windows-1252 解码（不依赖运行环境的 TextDecoder 标签映射差异） */
function decodeWindows1252(bytes: Uint8Array): string {
  let raw = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    raw += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return raw.replace(/[\u0080-\u009f]/g, (ch) => WINDOWS_1252_EXTRA[ch.charCodeAt(0)] ?? ch);
}

function decodeWith(encoding: number): MobiDecoder {
  switch (encoding) {
    case 65001: {
      const decoder = new TextDecoder('utf-8');
      return { decode: (input?: Uint8Array) => decoder.decode(input) };
    }
    case 1252:
      return { decode: (input?: Uint8Array) => decodeWindows1252(input ?? new Uint8Array()) };
    case 936:
      return new TextDecoder('gbk');
    case 950:
      return new TextDecoder('big5');
    default:
      throw mobiError(`不支持的文本编码（${encoding}）`);
  }
}

interface PdbRecord {
  start: number;
  end: number;
}

interface MobiHeaderInfo {
  compression: number;
  textLength: number;
  textRecordCount: number;
  recordSize: number;
  encoding: number;
  version: number;
  firstNonBookIndex: number;
  firstImageIndex: number;
  trailingFlags: number;
  indxIndex: number;
  headerLength: number;
  exth: Map<number, Uint8Array[]>;
}

function parseRecordTable(bytes: Uint8Array): PdbRecord[] {
  if (bytes.length < 78) throw mobiError('文件过短，不是有效的 PalmDB/MOBI 文件');
  const type = ascii(bytes, 60, 4);
  const creator = ascii(bytes, 64, 4);
  if (type !== 'BOOK' || creator !== 'MOBI') {
    throw mobiError('不是有效的 MOBI 文件（缺少 BOOKMOBI 标识）');
  }
  const count = u16(bytes, 76);
  if (count < 1) throw mobiError('文件没有可用记录');
  if (count > MOBI_MAX_RECORDS) throw mobiError(`记录数量超过上限（最多 ${MOBI_MAX_RECORDS} 条）`);
  const tableEnd = 78 + count * 8;
  if (tableEnd + 2 > bytes.length) throw mobiError('记录表被截断');
  const recordsStart = tableEnd + 2;
  const offsets: number[] = [];
  for (let i = 0; i < count; i += 1) {
    offsets.push(u32(bytes, 78 + i * 8));
  }
  if (offsets[0] < recordsStart) throw mobiError('记录偏移越界（首条记录早于记录表末尾）');
  const records: PdbRecord[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = offsets[i];
    const end = i + 1 < count ? offsets[i + 1] : bytes.length;
    if (start > bytes.length || end > bytes.length) throw mobiError(`第 ${i} 条记录超出文件范围`);
    if (i + 1 < count && end <= start) throw mobiError(`第 ${i} 条记录长度无效（记录偏移非递增或重复）`);
    const length = end - start;
    if (length > MOBI_MAX_RECORD_BYTES) throw mobiError(`第 ${i} 条记录长度超过上限`);
    records.push({ start, end });
  }
  return records;
}

function parseExth(bytes: Uint8Array, start: number, _encoding: number): Map<number, Uint8Array[]> {
  const result = new Map<number, Uint8Array[]>();
  if (start + 12 > bytes.length) return result;
  if (ascii(bytes, start, 4) !== 'EXTH') return result;
  const totalLength = u32(bytes, start + 4);
  const count = u32(bytes, start + 8);
  if (totalLength < 12 || start + totalLength > bytes.length) throw mobiError('EXTH 元数据长度无效');
  if (count > 1024) throw mobiError('EXTH 元数据条目过多');
  let pos = start + 12;
  const limit = start + totalLength;
  for (let i = 0; i < count; i += 1) {
    if (pos + 8 > limit) throw mobiError('EXTH 元数据被截断');
    const type = u32(bytes, pos);
    const length = u32(bytes, pos + 4);
    if (length < 8 || pos + length > limit) throw mobiError('EXTH 元数据记录长度无效');
    const data = bytes.subarray(pos + 8, pos + length);
    const list = result.get(type) || [];
    list.push(data);
    result.set(type, list);
    pos += length;
  }
  return result;
}

function parseHeader(record0: Uint8Array): MobiHeaderInfo {
  if (record0.length < 16 + 40) throw mobiError('MOBI 头被截断');
  const encryption = u16(record0, 12);
  if (encryption !== 0) throw mobiError('该文件受 DRM/加密保护，暂不支持导入');
  const compression = u16(record0, 0);
  if (compression === 17480) {
    throw mobiError('不支持 HUFF/CDIC 压缩（17480）的 MOBI 文件');
  }
  if (compression !== 1 && compression !== 2) {
    throw mobiError(`不支持的压缩类型（${compression}），仅支持未压缩（1）与 PalmDOC（2）`);
  }
  if (ascii(record0, 16, 4) !== 'MOBI') throw mobiError('缺少 MOBI 头标识');
  const headerLength = u32(record0, 20);
  const version = u32(record0, 36);
  if (version >= 8) throw mobiError('暂不支持 KF8/AZW3 格式（当前仅支持无 DRM 的 MOBI 6）');
  if (version !== 6) throw mobiError(`不支持的 MOBI 版本（${version}），仅支持 MOBI 6`);
  if (headerLength < MOBI_HEADER_MIN_LENGTH || 16 + headerLength > record0.length) {
    throw mobiError('MOBI 头长度无效');
  }
  const exthFlag = u32(record0, 0x80);
  if (record0.length < 16 + headerLength) throw mobiError('MOBI 头长度无效');
  const textEncoding = u32(record0, 28);
  decodeWith(textEncoding);
  const textLength = u32(record0, 4);
  const textRecordCount = u16(record0, 8);
  const recordSize = u16(record0, 10);
  if (textRecordCount < 1) throw mobiError('没有正文文本记录');
  if (textRecordCount > MOBI_MAX_TEXT_RECORDS) throw mobiError(`文本记录数量超过上限（最多 ${MOBI_MAX_TEXT_RECORDS} 条）`);
  if (textLength < 1) throw mobiError('未找到正文内容');
  if (textLength > MOBI_MAX_TEXT_BYTES) throw mobiError('正文长度超过解压上限');

  // DRM 字段（MOBI 头绝对偏移 0xA8..0xB4）：无 DRM 时 offset=0xFFFFFFFF、count=0 或 0xFFFFFFFF、size/flags=0
  const drmOffset = u32(record0, 0xa8);
  const drmCount = u32(record0, 0xac);
  const drmSize = u32(record0, 0xb0);
  const drmFlags = u32(record0, 0xb4);
  if (drmOffset !== NO_INDEX || (drmCount !== 0 && drmCount !== NO_INDEX) || drmSize !== 0 || drmFlags !== 0) {
    throw mobiError('该文件受 DRM/加密保护，暂不支持导入');
  }

  const firstNonBookIndex = u32(record0, 0x50);
  const firstImageIndex = u32(record0, 0x6c);
  const trailingFlags = u32(record0, 0xf0);
  const indxIndex = 16 + headerLength >= 0xf8 ? u32(record0, 0xf4) : NO_INDEX;
  const exth = exthFlag & 0x40 ? parseExth(record0, 16 + headerLength, textEncoding) : new Map<number, Uint8Array[]>();
  return {
    compression,
    textLength,
    textRecordCount,
    recordSize,
    encoding: textEncoding,
    version,
    firstNonBookIndex,
    firstImageIndex,
    trailingFlags,
    indxIndex,
    headerLength,
    exth,
  };
}

function stripTrailingEntries(record: Uint8Array, flags: number): Uint8Array {
  if (flags === 0) return record;
  if (flags > 0x3ffffff) throw mobiError('文本记录尾部附加标记无效');
  let out = record;
  let entryCount = 0;
  for (let f = flags >>> 1; f; f >>>= 1) if (f & 1) entryCount += 1;
  for (let i = 0; i < entryCount; i += 1) {
    if (out.length === 0) throw mobiError('文本记录尾部附加数据损坏');
    const windowStart = Math.max(0, out.length - 4);
    let start = -1;
    for (let p = out.length - 1; p >= windowStart; p -= 1) {
      if (out[p] & 0x80) {
        start = p;
        break;
      }
    }
    if (start < 0) throw mobiError('文本记录尾部附加数据损坏');
    let value = 0;
    for (let p = start; p < out.length; p += 1) value = (value * 128 + (out[p] & 0x7f)) >>> 0;
    if (value < out.length - start || value > out.length) throw mobiError('文本记录尾部附加数据长度无效');
    out = out.subarray(0, out.length - value);
  }
  if (flags & 1) {
    if (out.length === 0) throw mobiError('文本记录多字节尾部数据损坏');
    const length = (out[out.length - 1] & 0x03) + 1;
    if (length > out.length) throw mobiError('文本记录多字节尾部数据长度无效');
    out = out.subarray(0, out.length - length);
  }
  return out;
}

function decompressPalmDoc(input: Uint8Array, maxOutput: number): Uint8Array {
  let capacity = Math.min(maxOutput, Math.max(64, input.length * 2));
  let output = new Uint8Array(capacity);
  let length = 0;
  const ensure = (extra: number): void => {
    if (length + extra > maxOutput) throw mobiError('解压输出超过上限');
    if (length + extra <= capacity) return;
    let next = capacity;
    while (next < length + extra) next = Math.min(maxOutput, next * 2);
    const grown = new Uint8Array(next);
    grown.set(output.subarray(0, length));
    output = grown;
    capacity = next;
  };
  for (let i = 0; i < input.length; i += 1) {
    const byte = input[i];
    if (byte === 0) {
      ensure(1);
      output[length++] = 0;
    } else if (byte <= 8) {
      if (i + byte >= input.length) throw mobiError('字面量复制越过记录边界');
      ensure(byte);
      for (let k = 0; k < byte; k += 1) output[length++] = input[i + 1 + k];
      i += byte;
    } else if (byte <= 0x7f) {
      ensure(1);
      output[length++] = byte;
    } else if (byte <= 0xbf) {
      if (i + 1 >= input.length) throw mobiError('LZ77 回指越界或记录被截断');
      const pair = (byte << 8) | input[i + 1];
      i += 1;
      const distance = (pair & 0x3fff) >>> 3;
      const count = (pair & 0x07) + 3;
      if (distance < 1 || distance > length) throw mobiError('LZ77 回指越界（损坏的压缩数据）');
      ensure(count);
      for (let k = 0; k < count; k += 1) {
        output[length] = output[length - distance];
        length += 1;
      }
    } else {
      ensure(2);
      output[length++] = 32;
      output[length++] = byte ^ 0x80;
    }
  }
  return output.subarray(0, length);
}

/** 解析 NCX 目录（INDX/TAGX/CNCX）；格式异常时返回空数组，由标题切章兜底 */
function parseNcxEntries(
  getRecord: (index: number) => Uint8Array,
  indxIndex: number,
  recordCount: number,
  textLength: number,
): Array<{ label: string; offset: number }> {
  if (indxIndex === NO_INDEX || indxIndex >= recordCount) return [];
  const main = getRecord(indxIndex);
  if (main.length < 64 || ascii(main, 0, 4) !== 'INDX') return [];
  const headerLength = u32(main, 4);
  const idxt = u32(main, 20);
  const numRecords = u32(main, 24);
  const encoding = u32(main, 28);
  const numCncx = u32(main, 52);
  if (headerLength < 52 || headerLength + 12 > main.length) return [];
  if (idxt > main.length || numRecords < 1 || numRecords > 64 || numCncx > 64) return [];
  if (encoding !== 65001 && encoding !== 1252) return [];
  const decoder = decodeWith(encoding);
  const tagxLength = u32(main, headerLength + 4);
  if (tagxLength < 12 || headerLength + tagxLength > main.length) return [];
  const numTags = Math.max(0, Math.floor((tagxLength - 12) / 4));
  const numControlBytes = u32(main, headerLength + 8);
  if (numControlBytes < 1 || numControlBytes > 16) return [];
  const tagRows: Array<[number, number, number, number]> = [];
  for (let i = 0; i < numTags; i += 1) {
    const p = headerLength + 12 + i * 4;
    if (p + 4 > headerLength + tagxLength) break;
    tagRows.push([main[p], main[p + 1], main[p + 2], main[p + 3]]);
  }
  if (tagRows.length === 0) return [];

  const readVarLen = (buf: Uint8Array, pos: number): { value: number; length: number } | null => {
    let value = 0;
    let length = 0;
    for (let i = 0; i < 4 && pos + i < buf.length; i += 1) {
      const b = buf[pos + i];
      value = value * 128 + (b & 0x7f);
      length += 1;
      if (b & 0x80) return { value: value >>> 0, length };
    }
    return null;
  };

  const labels = new Map<number, string>();
  for (let i = 0; i < numCncx; i += 1) {
    const idx = indxIndex + numRecords + 1 + i;
    if (idx >= recordCount) break;
    const rec = getRecord(idx);
    let pos = 0;
    while (pos < rec.length) {
      const labelOffset = pos;
      const len = readVarLen(rec, pos);
      if (!len || len.value > rec.length - pos - len.length) break;
      pos += len.length;
      const text = decoder.decode(rec.subarray(pos, pos + len.value));
      pos += len.value;
      // 标签索引是 CNCX 记录内的字节偏移（与 MOBI/foliate 约定一致），不是序号
      labels.set(i * 0x10000 + labelOffset, text);
    }
  }

  const MAX_NCX_ENTRIES = 20_000;
  const entries: Array<{ label: string; offset: number }> = [];
  outer: for (let r = 0; r < numRecords; r += 1) {
    const recIndex = indxIndex + 1 + r;
    if (recIndex >= recordCount) break;
    const rec = getRecord(recIndex);
    if (rec.length < 52 || ascii(rec, 0, 4) !== 'INDX') continue;
    const subHeaderLength = u32(rec, 4);
    const subIdxt = u32(rec, 20);
    const subCount = u32(rec, 24);
    if (subHeaderLength < 52 || subIdxt + 4 > rec.length || subCount > 20_000) continue;
    if (ascii(rec, subIdxt, 4) !== 'IDXT') continue;
    for (let j = 0; j < subCount; j += 1) {
      const offPos = subIdxt + 4 + j * 2;
      if (offPos + 2 > rec.length) break;
      const offset = u16(rec, offPos);
      if (offset < subHeaderLength || offset >= rec.length) continue;
      const nameLength = rec[offset];
      const controlPos = offset + 1 + nameLength;
      if (controlPos + numControlBytes > rec.length) continue;
      const startPos = controlPos;
      let pos = startPos + numControlBytes;
      const tagValues = new Map<number, number[]>();
      let controlIndex = 0;
      let valid = true;
      for (const [tag, numValues, mask, end] of tagRows) {
        if (end & 1) {
          controlIndex += 1;
          continue;
        }
        if (controlIndex >= numControlBytes) {
          valid = false;
          break;
        }
        const control = rec[startPos + controlIndex];
        const values: number[] = [];
        let bits = mask;
        let bitCount = 0;
        while (bits) {
          bitCount += bits & 1;
          bits >>>= 1;
        }
        if (bitCount === 0) continue;
        if ((control & mask) === mask) {
          if (bitCount === 1) {
            // 单一位：存在标记，读取 numValues 个变长整数
            for (let k = 0; k < numValues; k += 1) {
              const v = readVarLen(rec, pos);
              if (!v) {
                valid = false;
                break;
              }
              pos += v.length;
              values.push(v.value);
            }
          } else {
            // 多位掩码：先读字节预算，再按变长整数的实际字节数消耗
            const budget = readVarLen(rec, pos);
            if (!budget) {
              valid = false;
            } else {
              pos += budget.length;
              let consumed = 0;
              while (consumed < budget.value && valid) {
                const v = readVarLen(rec, pos);
                if (!v) {
                  valid = false;
                  break;
                }
                pos += v.length;
                consumed += v.length;
                values.push(v.value);
              }
            }
          }
        } else {
          let shift = 0;
          let trailing = mask;
          while (trailing && (trailing & 1) === 0) {
            shift += 1;
            trailing >>>= 1;
          }
          const count = control >> shift;
          for (let k = 0; k < count * numValues; k += 1) {
            const v = readVarLen(rec, pos);
            if (!v) {
              valid = false;
              break;
            }
            pos += v.length;
            values.push(v.value);
          }
        }
        if (!valid) break;
        tagValues.set(tag, values);
      }
      if (!valid) continue;
      const position = tagValues.get(1)?.[0];
      const labelIndex = tagValues.get(3)?.[0];
      if (position === undefined || position < 0 || position >= textLength) continue;
      const label = labelIndex !== undefined ? labels.get(labelIndex) ?? '' : '';
      entries.push({ label: normalizeWhitespace(label).slice(0, 120), offset: position });
      if (entries.length >= MAX_NCX_ENTRIES) break outer;
    }
  }
  entries.sort((a, b) => a.offset - b.offset);
  const deduped: Array<{ label: string; offset: number }> = [];
  for (const entry of entries) {
    if (deduped.length > 0 && deduped[deduped.length - 1].offset === entry.offset) continue;
    deduped.push(entry);
    if (deduped.length >= MOBI_MAX_CHAPTERS) break;
  }
  return deduped;
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

function decodeExthText(data: Uint8Array | undefined, decoder: MobiDecoder): string {
  if (!data) return '';
  return normalizeWhitespace(decoder.decode(data).replace(/\u0000+$/g, ''));
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanMetadataText(text: string, max = 200): string {
  return normalizeWhitespace(decodeBasicEntities(String(text || ''))).replace(/\s+/g, ' ').slice(0, max).trim();
}

function mapMobiLanguage(tag: string, locale: number): BookLanguage | undefined {
  const t = String(tag || '').trim().toLowerCase();
  if (t) {
    if (t.startsWith('zh') || t.includes('chinese')) return 'zh';
    if (t.startsWith('en') || t.includes('english')) return 'en';
    return undefined;
  }
  const languageByte = locale & 0xff;
  if (languageByte === 25) return 'zh'; // MOBI 语言代码 25 = 中文
  if (languageByte === 9) return 'en';
  return undefined;
}

const SKIP_TAGS = 'script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,link,meta,base,svg,math,canvas,audio,video,source,track';

interface ImageContext {
  firstImageIndex: number;
  recordCount: number;
  getRecord: (index: number) => Uint8Array;
  maxImages: number;
  totalBytes: number;
}

function imageRecordToDataUrl(ctx: ImageContext, recIndex: number): string | null {
  if (!Number.isFinite(recIndex)) return null;
  const index = ctx.firstImageIndex + recIndex;
  if (ctx.firstImageIndex === NO_INDEX || ctx.firstImageIndex >= ctx.recordCount) return null;
  if (index < 0 || index >= ctx.recordCount) return null;
  if (ctx.maxImages <= 0) return null;
  const rec = ctx.getRecord(index);
  if (rec.length === 0 || rec.length > MOBI_MAX_IMAGE_BYTES) return null;
  if (ctx.totalBytes + rec.length > MOBI_MAX_IMAGE_TOTAL_BYTES) return null;
  const mime = sniffImageMime(rec);
  if (!mime) return null;
  try {
    const url = `data:${mime};base64,${bytesToBase64(rec)}`;
    ctx.maxImages -= 1;
    ctx.totalBytes += rec.length;
    return url;
  } catch {
    return null;
  }
}

function compactTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[.,:;!?，。：；！？、·•\-—_"'“”‘’()（）\[\]【】《》〈〉]/g, '');
}

function titlesMatch(a: string, b: string): boolean {
  const ca = compactTitle(a);
  const cb = compactTitle(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  return ca.length >= 3 && cb.length >= 3 && (ca.startsWith(cb) || cb.startsWith(ca));
}

function prepareMobiBody(html: string, imageCtx: ImageContext): HTMLElement | null {
  const cleaned = html
    .replace(/<\s*(?:mbp:)?pagebreak\b[^>]*>\s*(?:<\s*\/\s*(?:mbp:)?pagebreak\s*>)?/gi, '')
    .replace(/<\s*\/\s*(?:mbp:)?pagebreak\s*>/gi, '');
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(cleaned, 'text/html');
  } catch {
    throw mobiError('正文 HTML 无法解析');
  }
  const body = doc.body;
  if (!body) return null;
  body.querySelectorAll(SKIP_TAGS).forEach((el) => el.remove());
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const raw = (img.getAttribute('recindex') || '').trim();
    if (!/^\d{1,6}$/.test(raw)) {
      img.remove();
      continue;
    }
    const recIndex = Number(raw) - 1;
    const url = imageRecordToDataUrl(imageCtx, recIndex);
    if (!url) {
      img.remove();
      continue;
    }
    const alt = normalizeWhitespace(img.getAttribute('alt') || '');
    for (const attr of Array.from(img.attributes)) {
      const name = attr.name.toLowerCase();
      if (name !== 'alt' && name !== 'title') img.removeAttribute(attr.name);
    }
    img.setAttribute('src', url);
    if (alt) img.setAttribute('alt', alt);
  }
  body.querySelectorAll('a').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!/^https?:\/\//i.test(href) || a.hasAttribute('filepos')) {
      a.removeAttribute('href');
    }
    a.removeAttribute('filepos');
    a.removeAttribute('recindex');
    a.removeAttribute('onclick');
  });
  // 清理可能被错误保留的危险属性（最终仍由 extractBlocksFromElement → sanitizeHtml 二次净化）
  body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    }
  });
  return body;
}

function extractChapterRaw(body: HTMLElement, doc: Document, title: string): RawBlock[] {
  let raw = extractBlocksFromElement(body);
  if (raw.length > 0 && raw[0].type === 'heading' && titlesMatch(raw[0].text, title)) {
    raw = raw.slice(1);
  }
  return raw;
}

function splitByHeadings(body: HTMLElement, doc: Document): Array<{ title: string; raw: RawBlock[] }> {
  const headings = Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  if (headings.length === 0) {
    return [{ title: '正文', raw: extractBlocksFromElement(body) }];
  }
  if (headings.length > MOBI_MAX_CHAPTERS * 4) throw mobiError('章节标题数量超过上限');
  const minLevel = headings.reduce((min, el) => Math.min(min, Number(el.tagName.charAt(1))), 6);
  const boundaries = headings.filter((el) => Number(el.tagName.charAt(1)) === minLevel);
  const boundarySet = new Set<Node>(boundaries);
  const sections: Array<{ title: string; nodes: Node[] }> = [];
  const prefaceNodes: Node[] = [];
  let target: Node[] = prefaceNodes;

  const visit = (node: Node): void => {
    if (node.nodeType === 1) {
      const el = node as Element;
      if (boundarySet.has(el)) {
        if (sections.length >= MOBI_MAX_CHAPTERS) throw mobiError(`章节数量超过上限（最多 ${MOBI_MAX_CHAPTERS} 章）`);
        sections.push({ title: normalizeWhitespace(el.textContent || '') || `第 ${sections.length + 1} 章`, nodes: [] });
        target = sections[sections.length - 1].nodes;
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

  const out: Array<{ title: string; raw: RawBlock[] }> = [];
  const blocksFromNodes = (nodes: Node[]): RawBlock[] => {
    if (nodes.length === 0) return [];
    const wrapper = doc.createElement('div');
    for (const node of nodes) wrapper.appendChild(node.cloneNode(true));
    return extractBlocksFromElement(wrapper);
  };
  if (prefaceNodes.length > 0) {
    const raw = blocksFromNodes(prefaceNodes);
    if (raw.length > 0) out.push({ title: '前言', raw });
  }
  for (const section of sections) {
    const raw = blocksFromNodes(section.nodes);
    if (raw.length > 0) out.push({ title: section.title, raw });
  }
  return out;
}

/**
 * 解析 MOBI 6 二进制数据为 ParsedBook（便于测试；parseBookFile 负责读取 File）。
 */
export function parseMobiData(data: ArrayBuffer | Uint8Array, fileName = ''): ParsedBook {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!bytes || bytes.byteLength === 0) throw mobiError('文件内容为空');
  if (bytes.byteLength > MOBI_MAX_BYTES) {
    throw mobiError(`文件超过大小上限（最多 ${MOBI_MAX_BYTES / (1024 * 1024)} MB）`);
  }
  const records = parseRecordTable(bytes);
  const getRecord = (index: number): Uint8Array => {
    if (index < 0 || index >= records.length) throw mobiError(`记录索引越界（${index}）`);
    return bytes.subarray(records[index].start, records[index].end);
  };
  const header = parseHeader(getRecord(0));
  if (header.textRecordCount + 1 > records.length) throw mobiError('文本记录数量超出文件记录范围');

  const decoder = decodeWith(header.encoding);
  const textParts: Uint8Array[] = [];
  let totalOutput = 0;
  for (let i = 0; i < header.textRecordCount; i += 1) {
    let rec: Uint8Array;
    try {
      rec = getRecord(i + 1);
    } catch {
      throw mobiError(`第 ${i + 1} 条文本记录缺失`);
    }
    if (rec.length === 0) throw mobiError(`第 ${i + 1} 条文本记录为空`);
    if (rec.length > MOBI_MAX_TEXT_RECORD_BYTES) throw mobiError(`第 ${i + 1} 条文本记录超过大小上限`);
    rec = stripTrailingEntries(rec, header.trailingFlags);
    const remaining = MOBI_MAX_TEXT_BYTES - totalOutput;
    if (remaining <= 0) throw mobiError('解压输出超过上限');
    const maxOutput = Math.min(MOBI_MAX_RECORD_OUTPUT, remaining);
    let decoded: Uint8Array;
    if (header.compression === 1) {
      if (rec.length > maxOutput) throw mobiError('解压输出超过上限');
      decoded = rec;
    } else {
      decoded = decompressPalmDoc(rec, maxOutput);
    }
    totalOutput += decoded.length;
    textParts.push(decoded);
  }
  if (totalOutput < header.textLength) throw mobiError('正文不完整（文本记录被截断）');
  const rawText = new Uint8Array(Math.min(totalOutput, header.textLength));
  let offset = 0;
  for (const part of textParts) {
    if (offset >= rawText.length) break;
    const take = Math.min(part.length, rawText.length - offset);
    rawText.set(part.subarray(0, take), offset);
    offset += take;
  }

  // 元数据
  const exth = header.exth;
  const fullNameOffset = u32(getRecord(0), 0x54);
  const fullNameLength = u32(getRecord(0), 0x58);
  let fullName = '';
  if (fullNameOffset + fullNameLength <= getRecord(0).length && fullNameLength > 0) {
    fullName = cleanMetadataText(decoder.decode(getRecord(0).subarray(fullNameOffset, fullNameOffset + fullNameLength)), 200);
  }
  const exthTitle = cleanMetadataText(decodeExthText(exth.get(503)?.[0], decoder), 200);
  const title = exthTitle || fullName || titleFromFileName(fileName) || '未命名文档';
  const authors = (exth.get(100) || []).map((d) => cleanMetadataText(decoder.decode(d), 120)).filter(Boolean);
  const author = Array.from(new Set(authors)).join(', ').slice(0, 300);
  const rawDescription = decodeExthText(exth.get(103)?.[0], decoder);
  const description = rawDescription
    ? rawDescription.length > 300
      ? `${rawDescription.slice(0, 300)}…`
      : rawDescription
    : `由 MOBI 文件导入，共 {chapters} 章。`;
  const languageTag = decodeExthText(exth.get(524)?.[0], decoder);
  const locale = u32(getRecord(0), 0x5c);
  const language = mapMobiLanguage(languageTag, locale);

  // 图片上下文（封面 + 正文插图共享预算）
  const imageCtx: ImageContext = {
    firstImageIndex: header.firstImageIndex,
    recordCount: records.length,
    getRecord,
    maxImages: MOBI_MAX_IMAGES,
    totalBytes: 0,
  };
  let coverUrl: string | undefined;
  const coverOffsetData = exth.get(201)?.[0];
  const coverOffset = coverOffsetData && coverOffsetData.length >= 4 ? u32(coverOffsetData, 0) : NO_INDEX;
  if (coverOffset !== NO_INDEX) {
    const url = imageRecordToDataUrl(imageCtx, coverOffset);
    if (url) coverUrl = url;
  }

  // 目录（NCX）或标题切章
  const ncxEntries = parseNcxEntries(getRecord, header.indxIndex, records.length, rawText.length);
  const chapters: Chapter[] = [];
  let totalBlocks = 0;
  let totalChars = 0;

  const pushChapter = (chapterTitle: string, raw: RawBlock[]): void => {
    if (raw.length === 0) return;
    if (chapters.length >= MOBI_MAX_CHAPTERS) throw mobiError(`章节数量超过上限（最多 ${MOBI_MAX_CHAPTERS} 章）`);
    let chars = 0;
    for (const block of raw) chars += block.text.length;
    if (totalBlocks + raw.length > MOBI_MAX_BLOCKS) throw mobiError(`段落数量超过上限（最多 ${MOBI_MAX_BLOCKS} 段）`);
    if (totalChars + chars > MOBI_MAX_CHARS) throw mobiError('正文字符数量超过上限');
    totalBlocks += raw.length;
    totalChars += chars;
    chapters.push(buildChapter(chapters.length, chapterTitle.slice(0, 200) || `第 ${chapters.length + 1} 章`, raw));
  };

  if (ncxEntries.length > 0) {
    const firstOffset = ncxEntries[0].offset;
    if (firstOffset > 0) {
      const prefaceHtml = decoder.decode(rawText.subarray(0, firstOffset));
      const prefaceBody = prepareMobiBody(prefaceHtml, imageCtx);
      if (prefaceBody) {
        for (const part of splitByHeadings(prefaceBody, prefaceBody.ownerDocument)) {
          pushChapter(part.title === '正文' ? '前言' : part.title, part.raw);
        }
      }
    }
    for (let i = 0; i < ncxEntries.length; i += 1) {
      const start = ncxEntries[i].offset;
      const end = i + 1 < ncxEntries.length ? ncxEntries[i + 1].offset : rawText.length;
      if (end <= start) continue;
      const sliceHtml = decoder.decode(rawText.subarray(start, end));
      const body = prepareMobiBody(sliceHtml, imageCtx);
      if (!body) continue;
      const entryTitle = ncxEntries[i].label || `第 ${chapters.length + 1} 章`;
      const raw = extractChapterRaw(body, body.ownerDocument, entryTitle);
      pushChapter(entryTitle, raw);
    }
  } else {
    const html = decoder.decode(rawText);
    const body = prepareMobiBody(html, imageCtx);
    if (!body) throw mobiError('未找到正文内容');
    for (const part of splitByHeadings(body, body.ownerDocument)) {
      pushChapter(part.title, part.raw);
    }
  }

  if (chapters.length === 0) throw mobiError('未找到正文内容');
  const finalDescription = description.replace('{chapters}', String(chapters.length));
  return finalizeParsedBook({
    title,
    author,
    description: finalDescription,
    language,
    format: 'mobi',
    coverUrl,
    chapters,
    sourceFileName: fileName || undefined,
  });
}
