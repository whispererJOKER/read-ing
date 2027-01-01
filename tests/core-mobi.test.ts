import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BookFileRecord, BookFormat } from '../src/types';
import {
  MOBI_MAX_BYTES,
  MOBI_MAX_TEXT_BYTES,
  detectBookFormat,
  parseBookFile,
  parseMobiData,
} from '../src/lib/parsers';
import {
  buildBackupArchive,
  parseBackupZip,
  sha256Hex,
  type BackupBuildInput,
} from '../src/lib/backup';
import {
  DB_NAME,
  closeDB,
  commitBackupPlan,
  deleteBook,
  getBook,
  getBookFile,
  putBookWithSource,
} from '../src/lib/db';
import { createDefaultSettings, DEFAULT_READER_PREFERENCES } from '../src/lib/defaults';

const root = process.cwd();
const fixture = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(root, 'tests', 'fixtures', name)));
const zhBytes = (): Uint8Array => fixture('sample-original-zh.mobi');
const cpBytes = (): Uint8Array => fixture('sample-original-cp1252.mobi');
const rawBytes = (): Uint8Array => fixture('sample-original-raw.mobi');
const kf8Bytes = (): Uint8Array => fixture('sample-kf8-reject.azw3');

function makeFile(bytes: Uint8Array, name: string, type = 'application/x-mobipocket-ebook'): File {
  const copy = new Uint8Array(bytes);
  return new File([copy.buffer], name, { type });
}

function record0Offset(bytes: Uint8Array): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(78, false);
}

function recordOffset(bytes: Uint8Array, index: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(78 + index * 8, false);
}

/** 测试用最小 MOBI 容器构造器（用于构造恶意/边界样本） */
function minimalMobi(options: {
  textRecords: Uint8Array[];
  compression?: number;
  version?: number;
  encryption?: number;
  textLength?: number;
  drmOffset?: number;
  drmCount?: number;
  firstImageIndex?: number;
  indxIndex?: number;
  trailingFlags?: number;
  extraRecords?: Uint8Array[];
  numRecordsOverride?: number;
}): Uint8Array {
  const {
    textRecords,
    compression = 2,
    version = 6,
    encryption = 0,
    textLength,
    drmOffset = 0xffffffff,
    drmCount = 0,
    firstImageIndex = 0xffffffff,
    indxIndex = 0xffffffff,
    trailingFlags = 0,
    extraRecords = [],
    numRecordsOverride,
  } = options;
  const title = Buffer.from('Boundary Fixture', 'utf8');
  const headerLength = 232;
  const titleOffset = 16 + headerLength;
  const rec0 = new Uint8Array(titleOffset + title.length);
  const dv = new DataView(rec0.buffer);
  dv.setUint16(0, compression, false);
  dv.setUint32(4, textLength ?? textRecords.reduce((n, r) => n + r.length, 0), false);
  dv.setUint16(8, textRecords.length, false);
  dv.setUint16(10, 4096, false);
  dv.setUint16(12, encryption, false);
  rec0.set(Buffer.from('MOBI', 'ascii'), 16);
  dv.setUint32(20, headerLength, false);
  dv.setUint32(24, 2, false);
  dv.setUint32(28, 65001, false);
  dv.setUint32(32, 1, false);
  dv.setUint32(36, version, false);
  dv.setUint32(0x50, 1 + textRecords.length, false);
  dv.setUint32(0x54, titleOffset, false);
  dv.setUint32(0x58, title.length, false);
  dv.setUint32(0x5c, 0x0409, false);
  dv.setUint32(0x6c, firstImageIndex, false);
  dv.setUint32(0xa8, drmOffset, false);
  dv.setUint32(0xac, drmCount, false);
  dv.setUint32(0xf0, trailingFlags, false);
  dv.setUint32(0xf4, indxIndex, false);
  rec0.set(title, titleOffset);
  const records = [rec0, ...textRecords, ...extraRecords];
  const headerSize = 78 + records.length * 8 + 2;
  const out = new Uint8Array(headerSize + records.reduce((n, r) => n + r.length, 0));
  const outView = new DataView(out.buffer);
  out.set(Buffer.from('BOOKMOBI', 'ascii'), 60);
  outView.setUint16(76, numRecordsOverride ?? records.length, false);
  let off = headerSize;
  records.forEach((rec, i) => {
    outView.setUint32(78 + i * 8, off, false);
    out.set(rec, off);
    off += rec.length;
  });
  return out;
}

describe('MOBI 6 导入 · 原创无 DRM 夹具', () => {
  it('解析 UTF-8 样本：标题/作者/简介/语言、NCX 目录、PalmDOC 解压、封面与正文插图', async () => {
    const parsed = await parseBookFile(makeFile(zhBytes(), '墨色灯塔.mobi'));
    expect(parsed.format).toBe('mobi');
    expect(parsed.title).toBe('墨色灯塔：MOBI 原创样本');
    expect(parsed.author).toBe('林澈');
    expect(parsed.description).toContain('原创无 DRM MOBI 6 样本');
    expect(parsed.language).toBe('zh');
    expect(parsed.sourceFileName).toBe('墨色灯塔.mobi');
    expect(parsed.coverUrl).toMatch(/^data:image\/png;base64,/);
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 潮声', '第二章 灯芯']);
    expect(parsed.totalWords).toBeGreaterThan(50);

    const first = parsed.chapters[0];
    const allText = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.text)).join('\n');
    expect(allText).toContain('港口起雾的清晨');
    expect(allText).toContain('The harbour was quiet');
    expect(allText).toContain('阅读是缓慢的靠岸');
    // 列表项与引用
    expect(first.blocks.some((b) => b.type === 'list-item' && b.text.includes('铜制灯座'))).toBe(true);
    expect(first.blocks.some((b) => b.type === 'quote')).toBe(true);
    // 正文插图被内联为 data URL，保留 alt；损坏/非白名单图片记录被忽略
    const images = parsed.chapters.flatMap((c) => c.blocks.filter((b) => b.type === 'image'));
    expect(images).toHaveLength(1);
    expect(images[0].html).toContain('src="data:image/png;base64,');
    expect(images[0].html).toContain('原创插图：灯塔与海面');
    expect(images[0].words).toBe(0);
    expect(first.blocks.every((b, index) => b.id === index)).toBe(true);
    // 章节 wordStart/wordEnd 连续
    for (const chapter of parsed.chapters) {
      let cursor = 0;
      for (const block of chapter.blocks) {
        expect(block.wordStart).toBe(cursor);
        expect(block.wordEnd).toBe(cursor + block.words);
        cursor = block.wordEnd;
      }
      expect(chapter.wordCount).toBe(cursor);
    }
  });

  it('净化 HTML：脚本/事件属性/javascript 链接/远程图片/危险 SVG 不进入书库内容，也不执行', async () => {
    const parsed = parseMobiData(zhBytes(), '墨色灯塔.mobi');
    const html = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.html)).join('\n');
    const text = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.text)).join('\n');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toContain('example.invalid/tracker.png');
    expect(html).not.toContain('data:image/svg');
    expect(text).not.toContain('window.__mobiPwned');
    expect(text).toContain('仍然正常显示');
    const anchorHtml = html.match(/<a [^>]*>外部阅读笔记链接[^<]*<\/a>/)?.[0] ?? '';
    expect(anchorHtml).toContain('target="_blank"');
    expect(anchorHtml).toContain('rel="noopener noreferrer"');
    expect((globalThis as unknown as Record<string, unknown>).__mobiPwned).toBeUndefined();
  });

  it('解析 Windows-1252 样本：重音元数据/正文、无 NCX 时按标题切章', () => {
    const parsed = parseMobiData(cpBytes(), 'cafe.mobi');
    expect(parsed.title).toBe('Café by the Harbour');
    expect(parsed.author).toBe('Renée Aubert');
    expect(parsed.description).toContain('Windows-1252');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['Chapitre I — Le café', 'Chapitre II — La mer']);
    const text = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.text)).join('\n');
    expect(text).toContain('Renée ouvre le café à sept heures.');
    expect(text).toContain('l’horizon');
    expect(text).toContain('pêcheurs rentrent au port');
  });

  it('解析未压缩样本（压缩类型 1）与无目录标题切章', () => {
    const parsed = parseMobiData(rawBytes(), 'plain.mobi');
    expect(parsed.title).toBe('Plain Signal');
    expect(parsed.author).toBe('Read I.N.G Fixtures');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['First Light', 'Second Light']);
    expect(parsed.chapters[1].blocks[0].text).toContain('headings can still be used as chapters');
  });

  it('detectBookFormat / parseBookFile 识别 MOBI，原始字节经 IndexedDB + 备份往返一致，删除级联清理', async () => {
    expect(detectBookFormat('novel.MOBI')).toBe('mobi');
    expect(detectBookFormat('novel.prc')).toBe('mobi');
    expect(detectBookFormat('novel.bin', 'application/x-mobipocket-ebook')).toBe('mobi');
    expect(detectBookFormat('novel.azw3')).toBeNull();
    expect(detectBookFormat('novel.kf8')).toBeNull();

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
    await closeDB();

    const bytes = zhBytes();
    const sha256 = await sha256Hex(bytes);
    const book = await parseBookFile(makeFile(bytes, '墨色灯塔.mobi'));
    const record: BookFileRecord = {
      bookId: book.id,
      data: bytes,
      size: bytes.length,
      sha256,
      fileName: '墨色灯塔.mobi',
      mediaType: 'application/x-mobipocket-ebook',
      addedAt: Date.now(),
    };
    await putBookWithSource(book, { kind: 'book', record });
    expect((await getBookFile(book.id))?.sha256).toBe(sha256);

    const settings = createDefaultSettings();
    const input: BackupBuildInput = {
      appVersion: '1.10.0',
      settings: { ...settings, reader: { ...DEFAULT_READER_PREFERENCES, ...settings.reader } },
      books: [book],
      progress: [],
      sessions: [],
      annotations: [],
      selectionAnnotations: [],
      translations: [],
      vocabulary: [],
      bookFiles: [record],
      pdfFiles: [],
    };
    const exported = await buildBackupArchive(input);
    const mobiMeta = exported.manifest.books.find((b) => b.id === book.id)!;
    expect(mobiMeta.format).toBe('mobi');
    expect(mobiMeta.originalAvailable).toBe(true);
    expect(mobiMeta.source?.path).toBe(`files/books/${encodeURIComponent(book.id)}.mobi`);
    expect(exported.manifest.files.some((f) => f.path === `files/books/${encodeURIComponent(book.id)}.mobi` && f.role === 'book-source')).toBe(true);

    const parsedBackup = await parseBackupZip(exported.data);
    const restoredSource = parsedBackup.sources.get(book.id)!;
    expect(restoredSource.sha256).toBe(sha256);
    expect(Array.from(restoredSource.bytes)).toEqual(Array.from(bytes));

    // 清空后还原（模拟业务层恢复）并再次导出：原始字节逐字节一致
    await deleteBook(book.id);
    expect(await getBook(book.id)).toBeUndefined();
    expect(await getBookFile(book.id)).toBeUndefined();
    await commitBackupPlan({
      books: parsedBackup.books,
      bookFiles: parsedBackup.sources.size > 0
        ? parsedBackup.books
            .filter((b) => parsedBackup.sources.has(b.id))
            .map((b) => {
              const source = parsedBackup.sources.get(b.id)!;
              return {
                bookId: b.id,
                data: source.bytes,
                size: source.bytes.length,
                sha256: source.sha256,
                fileName: source.fileName,
                mediaType: source.mediaType,
                addedAt: Date.now(),
              };
            })
        : [],
      pdfFiles: [],
      progress: parsedBackup.progress,
      sessions: parsedBackup.sessions,
      annotations: parsedBackup.annotations,
      selectionAnnotations: parsedBackup.selectionAnnotations,
      translations: parsedBackup.translations,
      vocabulary: parsedBackup.vocabulary,
      replace: true,
    });
    const restoredBook = await getBook(book.id);
    const restoredFile = await getBookFile(book.id);
    expect(restoredBook?.format).toBe('mobi');
    expect(restoredFile?.sha256).toBe(sha256);
    expect(Array.from(restoredFile!.data)).toEqual(Array.from(bytes));
    expect(restoredBook && parseMobiData(restoredFile!.data, restoredFile!.fileName).title).toBe(book.title);

    const reExport = await buildBackupArchive({
      ...input,
      books: [restoredBook!],
      bookFiles: [restoredFile!],
    });
    const reParsed = await parseBackupZip(reExport.data);
    expect(Array.from(reParsed.sources.get(book.id)!.bytes)).toEqual(Array.from(bytes));

    await deleteBook(book.id);
    expect(await getBookFile(book.id)).toBeUndefined();
    await closeDB();
  });
});

describe('MOBI 6 导入 · DRM/KF8/损坏与边界拒绝', () => {
  it('拒绝 DRM/加密标志（PalmDOC encryption 与 MOBI DRM 字段），错误可读', () => {
    const enc = zhBytes();
    const r0 = record0Offset(enc);
    new DataView(enc.buffer).setUint16(r0 + 12, 2, false);
    expect(() => parseMobiData(enc, 'drm-encryption.mobi')).toThrow(/DRM\/加密/);

    const drm = zhBytes();
    const r0b = record0Offset(drm);
    new DataView(drm.buffer).setUint32(r0b + 0xa8, 0, false);
    expect(() => parseMobiData(drm, 'drm-offset.mobi')).toThrow(/DRM\/加密/);

    const drmCount = zhBytes();
    new DataView(drmCount.buffer).setUint32(record0Offset(drmCount) + 0xac, 3, false);
    expect(() => parseMobiData(drmCount, 'drm-count.mobi')).toThrow(/DRM\/加密/);

    const drmFlags = zhBytes();
    new DataView(drmFlags.buffer).setUint32(record0Offset(drmFlags) + 0xb4, 1, false);
    expect(() => parseMobiData(drmFlags, 'drm-flags.mobi')).toThrow(/DRM\/加密/);
  });

  it('明确拒绝 KF8/AZW3（版本 8、.azw3 扩展名与 Amazon MIME），不误报支持', async () => {
    expect(() => parseMobiData(kf8Bytes(), 'sample.azw3')).toThrow(/KF8\/AZW3/);
    expect(() => parseMobiData(kf8Bytes(), 'sample.mobi')).toThrow(/KF8\/AZW3/);
    await expect(parseBookFile(makeFile(kf8Bytes(), 'sample.azw3'))).rejects.toThrow(/KF8\/AZW3/);
    await expect(parseBookFile(makeFile(kf8Bytes(), 'sample.mobi'))).rejects.toThrow(/KF8\/AZW3/);
    await expect(parseBookFile(makeFile(rawBytes(), 'sample.azw3', 'application/vnd.amazon.ebook'))).rejects.toThrow(/KF8\/AZW3/);
    await expect(parseBookFile(makeFile(rawBytes(), 'sample.azw3'))).rejects.toThrow(/KF8\/AZW3/);
    const v8 = zhBytes();
    new DataView(v8.buffer).setUint32(record0Offset(v8) + 36, 8, false);
    expect(() => parseMobiData(v8, 'v8.mobi')).toThrow(/KF8\/AZW3/);
  });

  it('拒绝 HUFF/CDIC 压缩（17480）并给出可读原因', () => {
    const huff = minimalMobi({ compression: 17480, textRecords: [new Uint8Array([1, 2, 3])] });
    expect(() => parseMobiData(huff, 'huff.mobi')).toThrow(/HUFF\/CDIC/);
  });

  it('拒绝空文件、超限文件、错误 PalmDB/BOOKMOBI 标识与缺失/截断记录表', () => {
    expect(() => parseMobiData(new Uint8Array(), 'empty.mobi')).toThrow(/文件内容为空/);
    expect(() => parseMobiData(new Uint8Array(MOBI_MAX_BYTES + 1), 'huge.mobi')).toThrow(/大小上限/);
    expect(() => parseMobiData(new Uint8Array(20), 'short.mobi')).toThrow(/文件过短/);
    const badMagic = zhBytes();
    badMagic[64] = 0x58; // creator 不再是 MOBI
    expect(() => parseMobiData(badMagic, 'badmagic.mobi')).toThrow(/BOOKMOBI/);
    expect(() => parseMobiData(zhBytes().slice(0, 90), 'truncated-table.mobi')).toThrow(/记录表被截断/);
    const noRec = zhBytes();
    new DataView(noRec.buffer).setUint16(76, 0, false);
    expect(() => parseMobiData(noRec, 'norec.mobi')).toThrow(/没有可用记录/);
    const tooMany = zhBytes();
    new DataView(tooMany.buffer).setUint16(76, 9000, false);
    expect(() => parseMobiData(tooMany, 'manyrec.mobi')).toThrow(/记录数量超过上限/);
  });

  it('拒绝记录偏移越界、非递增/重叠偏移与无效 MOBI 头长度', () => {
    const outOfRange = zhBytes();
    new DataView(outOfRange.buffer).setUint32(78, outOfRange.length + 100, false);
    expect(() => parseMobiData(outOfRange, 'oob.mobi')).toThrow(/超出文件范围|记录偏移越界/);

    const overlap = zhBytes();
    const r1 = recordOffset(overlap, 1);
    new DataView(overlap.buffer).setUint32(78 + 16, r1, false); // record 2 与 record 1 起始重复 → 零长度记录
    expect(() => parseMobiData(overlap, 'overlap.mobi')).toThrow(/记录偏移非递增|记录长度无效|记录偏移/);

    const badHeaderLen = zhBytes();
    new DataView(badHeaderLen.buffer).setUint32(record0Offset(badHeaderLen) + 20, 12, false);
    expect(() => parseMobiData(badHeaderLen, 'badheader.mobi')).toThrow(/MOBI 头长度无效/);

    const badVersion = zhBytes();
    new DataView(badVersion.buffer).setUint32(record0Offset(badVersion) + 36, 5, false);
    expect(() => parseMobiData(badVersion, 'v5.mobi')).toThrow(/不支持的 MOBI 版本/);

    const missingText = zhBytes();
    new DataView(missingText.buffer).setUint16(record0Offset(missingText) + 8, 5000, false);
    expect(() => parseMobiData(missingText, 'manytext.mobi')).toThrow(/文本记录数量超过上限|文本记录数量超出文件记录范围/);

    const badCompression = minimalMobi({ compression: 9, textRecords: [new Uint8Array([1, 2, 3])] });
    expect(() => parseMobiData(badCompression, 'comp.mobi')).toThrow(/不支持的压缩类型/);

    const badEncoding = zhBytes();
    new DataView(badEncoding.buffer).setUint32(record0Offset(badEncoding) + 28, 12345, false);
    expect(() => parseMobiData(badEncoding, 'enc.mobi')).toThrow(/不支持的文本编码/);
  });

  it('拒绝截断文本记录、正文长度与头信息不一致以及正文超限', () => {
    const truncated = zhBytes();
    new DataView(truncated.buffer).setUint32(record0Offset(truncated) + 4, 100000, false); // textLength > 实际
    expect(() => parseMobiData(truncated, 'trunc.mobi')).toThrow(/正文不完整/);

    const tiny = new TextEncoder().encode('<html><body><p>Hello world</p></body></html>');
    const truncatedRecord = minimalMobi({ textRecords: [tiny.subarray(0, 8)], textLength: tiny.length });
    expect(() => parseMobiData(truncatedRecord, 'short-text.mobi')).toThrow(/正文不完整|解压输出/);

    const overhead = minimalMobi({ textRecords: [tiny], textLength: MOBI_MAX_TEXT_BYTES + 1 });
    expect(() => parseMobiData(overhead, 'bigtext.mobi')).toThrow(/正文长度超过解压上限/);

    const emptyRecords = minimalMobi({ textRecords: [], textLength: 10 });
    expect(() => parseMobiData(emptyRecords, 'notext.mobi')).toThrow(/文本记录数量|没有正文/);
  });

  it('拒绝 LZ77 回指越界、记录边界截断与解压输出超预算（含重复/嵌套式膨胀）', () => {
    const backref = zhBytes();
    const rec1 = recordOffset(backref, 1);
    backref[rec1] = 0x80;
    backref[rec1 + 1] = 0x08; // distance=1，但输出缓冲为空 → 越界
    expect(() => parseMobiData(backref, 'backref.mobi')).toThrow(/LZ77 回指越界/);

    const literalOob = zhBytes();
    const rec1b = recordOffset(literalOob, 1);
    literalOob[rec1b] = 0x08; // 要求复制后续 8 字节，但随后立即到记录末尾附近
    for (let i = 1; i < 16 && rec1b + i < literalOob.length; i += 1) {
      // 让记录提前结束：直接把该记录后续长度之外设为新记录边界不可行，此处用最小样本验证
    }
    const sevenOnly = minimalMobi({ compression: 2, textRecords: [new Uint8Array([0x08, 0x41])] });
    expect(() => parseMobiData(sevenOnly, 'literaloob.mobi')).toThrow(/字面量复制越过记录边界/);

    // 单记录膨胀炸弹：3 字节字面量 + 150,000 个距离 1、长度 10 的回指 → 输出约 1.5 MB > 单记录 1 MiB 上限
    const pairCount = 150_000;
    const bomb = new Uint8Array(3 + pairCount * 2);
    bomb[0] = 0x41;
    bomb[1] = 0x41;
    bomb[2] = 0x41;
    for (let i = 0; i < pairCount; i += 1) {
      bomb[3 + i * 2] = 0x80;
      bomb[4 + i * 2] = 0x0f; // distance = 1, length = 10
    }
    const bombMobi = minimalMobi({ compression: 2, textRecords: [bomb], textLength: 500_000 });
    expect(() => parseMobiData(bombMobi, 'bomb.mobi')).toThrow(/解压输出超过上限/);
  });
});
