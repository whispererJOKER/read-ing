// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  describePdfError,
  detectBookFormat,
  openPdfDocument,
  parseBookFile,
  parsePdfFile,
  pdfAssetUrl,
} from '../src/lib/parsers';

const FIXTURES = path.resolve(process.cwd(), 'tests', 'fixtures');

function fixtureFile(name: string, fileName = name): File {
  const bytes = fs.readFileSync(path.join(FIXTURES, name));
  return new File([bytes], fileName, { type: 'application/pdf' });
}

describe('PDF 错误映射与资源地址', () => {
  it('describePdfError 将密码 / 损坏 / 缺失等异常转为可读中文', () => {
    expect(describePdfError(Object.assign(new Error('No password given'), { name: 'PasswordException' }))).toBe(
      '未能解析该 PDF：文件已加密，需要密码才能打开',
    );
    expect(describePdfError(Object.assign(new Error('Invalid PDF structure'), { name: 'InvalidPDFException' }))).toBe(
      '未能解析该 PDF：文件已损坏或不是有效的 PDF',
    );
    expect(describePdfError(Object.assign(new Error('missing'), { name: 'MissingPDFException' }))).toContain('文件内容缺失');
    expect(describePdfError(new Error('未能解析该 PDF：文件内容为空'))).toBe('未能解析该 PDF：文件内容为空');
    expect(describePdfError(new Error('boom'))).toBe('未能解析该 PDF：文件已损坏或格式不受支持');
    expect(describePdfError(null)).toBe('未能解析该 PDF：文件已损坏或格式不受支持');
  });

  it('pdfAssetUrl 生成离线资源地址（worker / cmaps / standard_fonts 随应用打包）', () => {
    const worker = pdfAssetUrl('pdfjs/pdf.worker.min.mjs');
    expect(worker).toMatch(/\/pdfjs\/pdf\.worker\.min\.mjs$/);
    expect(worker).not.toMatch(/[^:]\/\//);
    for (const rel of ['pdfjs/cmaps/', 'pdfjs/standard_fonts/']) {
      expect(pdfAssetUrl(rel)).toMatch(new RegExp(`/pdfjs/${rel.split('/')[1]}/$`));
    }
    // 打包后的静态资源确实存在于 public/pdfjs（Vite 复制到 dist 根目录）
    for (const rel of [
      'public/pdfjs/pdf.worker.min.mjs',
      'public/pdfjs/manifest.json',
      'public/pdfjs/cmaps/UniGB-UCS2-H.bcmap',
      'public/pdfjs/standard_fonts/FoxitSerif.pfb',
    ]) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel)), rel).toBe(true);
    }
    const manifest = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/pdfjs/manifest.json'), 'utf8')) as {
      version: string;
      files: string[];
    };
    expect(manifest.version).toMatch(/^4\./);
    expect(manifest.files).toContain('pdf.worker.min.mjs');
    expect(manifest.files.some((f) => f.startsWith('cmaps/') && f.endsWith('.bcmap'))).toBe(true);
    expect(manifest.files.some((f) => f.startsWith('standard_fonts/'))).toBe(true);
  });

  it('detectBookFormat 识别 .pdf 与 application/pdf', () => {
    expect(detectBookFormat('book.pdf')).toBe('pdf');
    expect(detectBookFormat('BOOK.PDF')).toBe('pdf');
    expect(detectBookFormat('noext', 'application/pdf')).toBe('pdf');
  });
});

describe('PDF 导入（真实多页夹具）', () => {
  it('解析 4 页 PDF：元数据、页数、语言、字节完整保留、扫描页无文本层', async () => {
    const file = fixtureFile('sample-multipage.pdf', 'renamed.pdf');
    const { parsed, data } = await parsePdfFile(file);
    expect(parsed.title).toBe('The Lantern Library PDF Fixture');
    expect(parsed.author).toBe('Read I.N.G QA');
    expect(parsed.description).toBe('PDF 文档，共 4 页');
    expect(parsed.format).toBe('pdf');
    expect(parsed.pageCount).toBe(4);
    expect(parsed.language).toBe('en');
    expect(parsed.chapters).toEqual([]);
    expect(parsed.totalWords).toBe(0);
    expect(parsed.sourceFileName).toBe('renamed.pdf');
    // 原始字节完整（PDF.js 拿到的应是副本，不得 detach 待入库的字节）
    const original = fs.readFileSync(path.join(FIXTURES, 'sample-multipage.pdf'));
    expect(data.byteLength).toBe(original.length);
    expect(Buffer.from(data).equals(original)).toBe(true);

    const doc = await openPdfDocument(data);
    try {
      expect(doc.numPages).toBe(4);
      const textOf = async (pageNo: number): Promise<string> => {
        const page = await doc.getPage(pageNo);
        const content = await page.getTextContent();
        const text = (content.items as Array<{ str?: string }>).map((i) => i.str || '').join(' ');
        page.cleanup();
        return text.replace(/\s+/g, ' ').trim();
      };
      expect(await textOf(1)).toContain('Marrowby Free Library');
      expect(await textOf(2)).toContain('A Catalogue of Rain');
      expect(await textOf(3)).toContain('The Silent Reading Room');
      // 第 4 页是纯扫描图片，没有文本层（仍需原样渲染）
      expect(await textOf(4)).toBe('');
    } finally {
      await doc.destroy();
    }
  });

  it('parseBookFile 解析 PDF 返回完整 Book（format=pdf、pageCount、无章节）', async () => {
    const book = await parseBookFile(fixtureFile('sample-multipage.pdf'));
    expect(book.id).toMatch(/^[0-9a-f-]{20,}$/i);
    expect(book.format).toBe('pdf');
    expect(book.title).toBe('The Lantern Library PDF Fixture');
    expect(book.author).toBe('Read I.N.G QA');
    expect(book.pageCount).toBe(4);
    expect(book.chapters).toEqual([]);
    expect(book.totalWords).toBe(0);
    expect(book.coverStyle).toBeGreaterThanOrEqual(0);
    expect(book.coverStyle).toBeLessThanOrEqual(7);
    expect(book.addedAt).toBeGreaterThan(0);
    expect(book.sourceFileName).toBe('sample-multipage.pdf');
  });

  it('无元数据时书名回退文件名', async () => {
    const raw = fs.readFileSync(path.join(FIXTURES, 'sample-multipage.pdf')).toString('latin1');
    const withoutInfo = raw.replace('/Info 13 0 R ', '');
    const file = new File([Buffer.from(withoutInfo, 'latin1')], 'my_doc.pdf', { type: 'application/pdf' });
    const { parsed } = await parsePdfFile(file);
    expect(parsed.title).toBe('my doc');
    expect(parsed.author).toBe('');
    expect(parsed.pageCount).toBe(4);
  });

  it('损坏 PDF / 密码保护 PDF / 空文件 / 非 PDF 均给出可读中文错误', async () => {
    await expect(parsePdfFile(fixtureFile('corrupt.pdf'))).rejects.toThrow(
      '未能解析该 PDF：文件已损坏或不是有效的 PDF',
    );
    await expect(parsePdfFile(fixtureFile('encrypted.pdf'))).rejects.toThrow(
      '未能解析该 PDF：文件已加密，需要密码才能打开',
    );
    await expect(parsePdfFile(new File([new Uint8Array(0)], 'empty.pdf', { type: 'application/pdf' }))).rejects.toThrow(
      '未能解析该 PDF：文件内容为空',
    );
    const text = new TextEncoder().encode('this is definitely not a pdf file at all');
    await expect(parsePdfFile(new File([text], 'fake.pdf', { type: 'application/pdf' }))).rejects.toThrow(
      '未能解析该 PDF：文件已损坏或不是有效的 PDF',
    );
    // parseBookFile 同样映射错误
    await expect(parseBookFile(fixtureFile('encrypted.pdf'))).rejects.toThrow(/已加密/);
  });
});
