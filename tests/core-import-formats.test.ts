import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  DOCX_MAX_BYTES,
  PASTED_TEXT_MAX_CHARS,
  RTF_MAX_BYTES,
  detectBookFormat,
  parseBookFile,
  parseDocxData,
  parsePastedText,
  parseRtfData,
  parseRtfText,
  pastedTextFileName,
} from '../src/lib/parsers';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const CORE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>测试文档 DOCX</dc:title>
  <dc:creator>作者甲</dc:creator>
  <dc:subject>摘要主题</dc:subject>
</cp:coreProperties>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles xmlns:w="${W_NS}">
  <w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="Heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Normal"/></w:style>
</w:styles>`;

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>第一章 起点</w:t></w:r></w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Hello </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r>
      <w:r><w:t xml:space="preserve"> and </w:t></w:r>
      <w:r><w:rPr><w:i/><w:u w:val="single"/></w:rPr><w:t>italic</w:t></w:r>
      <w:r><w:br/><w:t>second line</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>列表项一</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>小节标题</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>名称</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>数量</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>苹果</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt; 安全</w:t></w:r></w:p>
    <w:p>
      <w:del><w:r><w:delText>被删除文本</w:delText></w:r></w:del>
      <w:hyperlink r:id="rId1"><w:r><w:t>链接文字</w:t></w:r></w:hyperlink>
    </w:p>
    <w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>第二章 终点</w:t></w:r></w:p>
    <w:p><w:r><w:t>正文结束。</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`;

async function buildDocx(extra: Record<string, string | Uint8Array> = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('word/document.xml', DOCUMENT_XML);
  zip.file('word/styles.xml', STYLES_XML);
  zip.file('docProps/core.xml', CORE_XML);
  for (const [name, content] of Object.entries(extra)) zip.file(name, content);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function makeFile(parts: BlobPart[], name: string, type = ''): File {
  return new File(parts, name, { type });
}

describe('DOCX 导入', () => {
  it('解析标题/作者/简介、Heading 样式与 outlineLvl 切章、段落/列表/表格/行内格式与安全转义', async () => {
    const bytes = await buildDocx();
    const parsed = await parseDocxData(bytes, 'my-note.docx');
    expect(parsed.format).toBe('docx');
    expect(parsed.title).toBe('测试文档 DOCX');
    expect(parsed.author).toBe('作者甲');
    expect(parsed.description).toBe('摘要主题');
    expect(parsed.sourceFileName).toBe('my-note.docx');
    expect(parsed.chapters).toHaveLength(2);
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 起点', '第二章 终点']);

    const first = parsed.chapters[0];
    expect(first.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'list-item',
      'heading',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
    ]);
    const para = first.blocks[0];
    expect(para.text).toBe('Hello bold and italic second line');
    expect(para.html).toContain('<strong>bold</strong>');
    expect(para.html).toContain('<em><u>italic</u></em>');
    expect(para.html).toContain('<br>');
    expect(first.blocks[1]).toMatchObject({ type: 'list-item', text: '列表项一', html: '<li>列表项一</li>' });
    expect(first.blocks[2]).toMatchObject({ type: 'heading', level: 2, text: '小节标题', html: '<h2>小节标题</h2>' });
    expect(first.blocks[3].text).toBe('名称 · 数量');
    expect(first.blocks[4].text).toBe('苹果 · 3');
    const scriptBlock = first.blocks[5];
    expect(scriptBlock.text).toBe('<script>alert(1)</script> 安全');
    expect(scriptBlock.html).toContain('&lt;script&gt;');
    expect(scriptBlock.html).not.toContain('<script>');
    const linkBlock = first.blocks[6];
    expect(linkBlock.text).toBe('链接文字');
    expect(linkBlock.text).not.toContain('被删除文本');

    const second = parsed.chapters[1];
    expect(second.blocks).toHaveLength(1);
    expect(second.blocks[0].text).toBe('正文结束。');

    // 章节内 wordStart / wordEnd 连续
    for (const chapter of parsed.chapters) {
      let cursor = 0;
      chapter.blocks.forEach((block, index) => {
        expect(block.id).toBe(index);
        expect(block.wordStart).toBe(cursor);
        expect(block.wordEnd).toBe(cursor + block.words);
        cursor = block.wordEnd;
      });
      expect(chapter.wordCount).toBe(cursor);
    }
    expect(parsed.totalWords).toBe(parsed.chapters.reduce((sum, c) => sum + c.wordCount, 0));
  });

  it('缺少核心属性时回退文件名；损坏/伪造/恶意 ZIP 给出可读中文错误', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', `<w:document xmlns:w="${W_NS}"><w:body><w:p><w:r><w:t>仅有正文</w:t></w:r></w:p></w:body></w:document>`);
    const minimal = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const parsed = await parseDocxData(minimal, 'fallback-name.docx');
    expect(parsed.title).toBe('fallback-name');
    expect(parsed.author).toBe('');
    expect(parsed.description).toContain('由 DOCX 文件导入');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['正文']);

    await expect(parseDocxData(new Uint8Array(0), 'empty.docx')).rejects.toThrow('未能解析该 DOCX：文件内容为空');
    await expect(parseDocxData(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 'bad.docx')).rejects.toThrow(
      '未能解析该 DOCX：',
    );

    const notDocxZip = new JSZip();
    notDocxZip.file('hello.txt', 'not a word document');
    const notDocx = await notDocxZip.generateAsync({ type: 'uint8array' });
    await expect(parseDocxData(notDocx, 'fake.docx')).rejects.toThrow('未能解析该 DOCX：缺少 word/document.xml');

    const brokenZip = new JSZip();
    brokenZip.file('word/document.xml', '<w:document><w:body><w:p></w:body>');
    const broken = await brokenZip.generateAsync({ type: 'uint8array' });
    await expect(parseDocxData(broken, 'broken.docx')).rejects.toThrow('正文 XML 无法解析');

    const emptyBodyZip = new JSZip();
    emptyBodyZip.file('word/document.xml', `<w:document xmlns:w="${W_NS}"><w:body><w:p/><w:sectPr/></w:body></w:document>`);
    const emptyBody = await emptyBodyZip.generateAsync({ type: 'uint8array' });
    await expect(parseDocxData(emptyBody, 'empty-body.docx')).rejects.toThrow('未能解析该 DOCX：未找到正文内容');

    // 路径穿越条目在 ZIP 结构校验阶段即被拒绝
    const traversal = await buildDocx({ '../evil.txt': 'escape' });
    await expect(parseDocxData(traversal, 'traversal.docx')).rejects.toThrow(/未能解析该 DOCX：.*路径穿越/);

    // 伪造 zip 头（让中央目录/本地头不一致）或损坏内容
    const tampered = (await buildDocx()).slice();
    tampered[0] = 0x00;
    await expect(parseDocxData(tampered, 'tampered.docx')).rejects.toThrow('未能解析该 DOCX：');

    // 超大文件在解析前拒绝
    const tooBig = new Uint8Array(DOCX_MAX_BYTES + 1);
    await expect(parseDocxData(tooBig, 'too-big.docx')).rejects.toThrow('未能解析该 DOCX：文件超过大小上限');
  });

  it('压缩炸弹（超高压缩比）被拒绝', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', `<w:document xmlns:w="${W_NS}"><w:body><w:p><w:r><w:t>${'A'.repeat(5 * 1024 * 1024)}</w:t></w:r></w:p></w:body></w:document>`);
    const bomb = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    await expect(parseDocxData(bomb, 'bomb.docx')).rejects.toThrow(/未能解析该 DOCX：.*压缩比异常/);
  });

  it('parseBookFile 按扩展名/MIME 分派 DOCX 并保留原始字节入口', async () => {
    const bytes = await buildDocx();
    expect(detectBookFormat('report.DOCX')).toBe('docx');
    const book = await parseBookFile(makeFile([Uint8Array.from(bytes).buffer], 'report.docx', 'application/octet-stream'));
    expect(book.format).toBe('docx');
    expect(book.title).toBe('测试文档 DOCX');
    expect(book.chapters).toHaveLength(2);
    const badBook = makeFile(['not a zip'], 'bad.docx');
    await expect(parseBookFile(badBook)).rejects.toThrow('未能解析该 DOCX：');
  });
});

describe('RTF 导入', () => {
  const RTF_SAMPLE = String.raw`{\rtf1\ansi\ansicpg1252\deff0
{\fonttbl{\f0\fnil Arial;}}
{\stylesheet{\s1 heading 1;}{\s0 Normal;}}
{\info{\title 不应出现的标题}}
{\*\generator Riched20 10.0;}
\pard\s1\b 第一章 开始\b0\par
\pard Hello \b bold\b0  and \i italic\i0.\line Second line\par
\pard{\listtext 1. }\ls1\ilvl0 列表项一\par
\pard {\field{\*\fldinst HYPERLINK "https://example.com"}{\fldrslt 链接文字}} and \'93quoted\'94\par
\pard {\*\bkmkstart b1}{\*\bkmkend b1}Unicode: \u20013?\u25991? and emoji \u-10179?\u-8704?\par
\pard{\pict\pngblip 89504e47}after pict\par
\pard\outlinelevel0 第二章 结束\par
\pard The end.}`;

  it('解析标题/列表/基础格式/换行/Unicode/域结果并跳过字体表、图片、域指令与删除目标', () => {
    const parsed = parseRtfText(RTF_SAMPLE, 'sample.rtf');
    expect(parsed.format).toBe('rtf');
    expect(parsed.title).toBe('sample');
    expect(parsed.chapters).toHaveLength(2);
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 开始', '第二章 结束']);

    const first = parsed.chapters[0];
    expect(first.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'list-item',
      'paragraph',
      'paragraph',
      'paragraph',
    ]);
    const hello = first.blocks[0];
    expect(hello.text).toBe('Hello bold and italic. Second line');
    expect(hello.html).toContain('<strong>bold</strong>');
    expect(hello.html).toContain('<em>italic</em>');
    expect(hello.html).toContain('<br>');
    expect(first.blocks[1]).toMatchObject({ type: 'list-item', text: '列表项一', html: '<li>列表项一</li>' });
    expect(first.blocks[2].text).toBe('链接文字 and “quoted”');
    expect(first.blocks[3].text).toBe('Unicode: 中文 and emoji 😀');
    expect(first.blocks[4].text).toBe('after pict');
    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual(['The end.']);

    const all = JSON.stringify(parsed);
    expect(all).not.toContain('不应出现的标题');
    expect(all).not.toContain('HYPERLINK');
    expect(all).not.toContain('Riched20');
    expect(all).not.toContain('Arial');
    expect(all).not.toContain('89504e47');
  });

  it('处理 \\ucN、\\uc0、\\bin、转义花括号/反斜杠与符号', () => {
    const parsed = parseRtfText(
      String.raw`{\rtf1\ansi\uc0 \u20013\u25991\par a \{b\} c\\d\~e\_f\par Before {\bin3 xyz}after\par \uc1 {\u20013}next\par}`,
      'codes.rtf',
    );
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['中文', 'a {b} c\\d e-f', 'Before after', '中next']);
  });

  it('按 \\ansicpg936 解码 \\\'hh 十六进制字节（GBK 中文）', () => {
    const parsed = parseRtfText(String.raw`{\rtf1\ansi\ansicpg936 \'d6\'d0\'ce\'c4\par}`, 'gbk.rtf');
    expect(parsed.chapters[0].blocks[0].text).toBe('中文');
    const encoded = new TextEncoder().encode("{\\rtf1\\ansi\\ansicpg936 \\'d6\\'d0\\'ce\\'c4\\par}");
    const fromBytes = parseRtfData(encoded, 'gbk-bytes.rtf');
    expect(fromBytes.chapters[0].blocks[0].text).toBe('中文');
  });

  it('保留粗斜体下划线组合，并让标题样式不影响普通段落', () => {
    const parsed = parseRtfText(String.raw`{\rtf1\ansi\pard\b\i\ul Both\ulnone\par \pard\plain Plain\par}`, 'format.rtf');
    expect(parsed.chapters[0].blocks[0].html).toBe('<p><strong><em><u>Both</u></em></strong></p>');
    expect(parsed.chapters[0].blocks[1].html).toBe('<p>Plain</p>');
  });

  it('拒绝无效文件、空正文、花括号不匹配、嵌套过深与超大文件', () => {
    expect(() => parseRtfText('not rtf', 'x.rtf')).toThrow('未能解析该 RTF：不是有效的 RTF 文件');
    expect(() => parseRtfText('{\\rtf1\\ansi\\par}', 'empty.rtf')).toThrow('未能解析该 RTF：未找到正文内容');
    expect(() => parseRtfText('{\\rtf1\\ansi text}}', 'bad.rtf')).toThrow('未能解析该 RTF：花括号不匹配');
    const deep = `{\\rtf1\\ansi ${'{'.repeat(260)}x${'}'.repeat(260)}}`;
    expect(() => parseRtfText(deep, 'deep.rtf')).toThrow('未能解析该 RTF：嵌套层级过深');
    expect(() => parseRtfData(new Uint8Array(0), 'empty.rtf')).toThrow('未能解析该 RTF：文件内容为空');
    const tooBig = new Uint8Array(RTF_MAX_BYTES + 1);
    expect(() => parseRtfData(tooBig, 'too-big.rtf')).toThrow('未能解析该 RTF：文件超过大小上限');
  });

  it('parseBookFile 读取 RTF 字节流（含 UTF-8 BOM 容忍）', async () => {
    const rtf = String.raw`{\rtf1\ansi\ansicpg1252 Hello \b RTF\b0 !\par}`;
    const bytes = new TextEncoder().encode(rtf);
    const book = await parseBookFile(makeFile([bytes], 'notes.RTF', 'application/rtf'));
    expect(book.format).toBe('rtf');
    expect(book.title).toBe('notes');
    expect(book.chapters[0].blocks[0].text).toBe('Hello RTF!');
    const bad = makeFile(['plain text'], 'bad.rtf');
    await expect(parseBookFile(bad)).rejects.toThrow('未能解析该 RTF：');
  });
});

describe('粘贴文本导入', () => {
  it('标题/作者可选，按 TXT 规则自动分章，默认标题为「粘贴文本」', () => {
    const text = '第一章 清晨\n第一段文字。\n\n第二段文字。\n\n第二章 夜晚\n月光落在窗台上。';
    const parsed = parsePastedText({ title: '  我的摘录  ', author: ' 佚名 ', text });
    expect(parsed.format).toBe('txt');
    expect(parsed.title).toBe('我的摘录');
    expect(parsed.author).toBe('佚名');
    expect(parsed.sourceFileName).toBe('我的摘录.txt');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 清晨', '第二章 夜晚']);
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['第一段文字。', '第二段文字。']);
    expect(parsed.chapters[1].blocks[0].text).toBe('月光落在窗台上。');
    expect(parsed.description).toBe('由粘贴文本导入，共 2 章。');

    const fallback = parsePastedText({ text: '只有一行正文。' });
    expect(fallback.title).toBe('粘贴文本');
    expect(fallback.author).toBe('');
    expect(fallback.sourceFileName).toBe('粘贴文本.txt');
    expect(fallback.chapters).toHaveLength(1);
    expect(fallback.chapters[0].blocks[0].text).toBe('只有一行正文。');

    const crlf = parsePastedText({ text: 'line one\r\nline two\r\n\r\n第二段' });
    expect(crlf.chapters[0].blocks.map((b) => b.text)).toEqual(['line one line two', '第二段']);
  });

  it('空正文、纯空白、超长内容与危险文件名给出可读处理', () => {
    expect(() => parsePastedText({ text: '' })).toThrow('请先粘贴正文内容');
    expect(() => parsePastedText({ text: '   \n\t  ' })).toThrow('请先粘贴正文内容');
    expect(() => parsePastedText({ text: 'x'.repeat(PASTED_TEXT_MAX_CHARS + 1) })).toThrow('粘贴内容过长');
    expect(pastedTextFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j.txt');
    expect(pastedTextFileName('   ')).toBe('粘贴文本.txt');
  });
});
