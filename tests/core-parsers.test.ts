import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  buildChapter,
  coverStyleFromTitle,
  decodeTextBuffer,
  detectBookFormat,
  extractBlocksFromHtml,
  finalizeBlocks,
  matchTxtHeading,
  CBZ_MAX_PAGES,
  CBZ_MAX_TOTAL_BYTES,
  parseBookFile,
  parseCbzData,
  parseEpubData,
  parseFb2,
  parseHtml,
  parseMarkdown,
  parseTxt,
  sanitizeHtml,
  textLinesToBlocks,
} from '../src/lib/parsers';

/** 1x1 PNG（透明像素） */
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49,
  0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00,
  0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const PNG_BASE64 = btoa(Array.from(PNG_BYTES, (b) => String.fromCharCode(b)).join(''));

function makeFile(parts: BlobPart[], name: string, type = ''): File {
  return new File(parts, name, { type });
}

function expectSequentialBlocks(blocks: { id: number; words: number; wordStart: number; wordEnd: number }[], wordCount: number) {
  let cursor = 0;
  blocks.forEach((block, index) => {
    expect(block.id).toBe(index);
    expect(block.wordStart).toBe(cursor);
    expect(block.wordEnd).toBe(cursor + block.words);
    expect(block.words).toBeGreaterThanOrEqual(0);
    cursor = block.wordEnd;
  });
  expect(cursor).toBe(wordCount);
}

// ---------------------------------------------------------------------------
// HTML 抽取（净化 / 块类型 / wordStart / wordEnd）
// ---------------------------------------------------------------------------

describe('HTML → blocks 抽取', () => {
  it('抽取段落、标题、引用、列表、代码、分隔线并净化危险内容', () => {
    const raw = extractBlocksFromHtml(`
      <h1>大标题</h1>
      <h3>小标题</h3>
      <p>一段 <strong>加粗</strong> 文字，<a href="https://example.com" onclick="steal()">链接</a>。</p>
      <p><img src="https://example.com/a.png" alt="风景" onerror="steal()" style="width:1px" /></p>
      <blockquote><p>引用的一句话。</p></blockquote>
      <ul><li>第一项</li><li>第二项<ul><li>嵌套项</li></ul></li></ul>
      <pre><code>if (a &lt; b) { return "x"; }</code></pre>
      <hr />
      <p>正文</p><script>document.write('bad')</script>
      <iframe src="https://evil.example"></iframe>
      <p>   </p>
    `);
    const types = raw.map((b) => b.type);
    expect(types).toEqual([
      'heading',
      'heading',
      'paragraph',
      'image',
      'quote',
      'list-item',
      'list-item',
      'list-item',
      'code',
      'divider',
      'paragraph',
    ]);
    expect(raw[0]).toMatchObject({ type: 'heading', level: 1, text: '大标题', html: '<h1>大标题</h1>' });
    expect(raw[1]).toMatchObject({ type: 'heading', level: 3, text: '小标题' });
    expect(raw[2].text).toBe('一段 加粗 文字，链接。');
    expect(raw[2].html).toContain('<strong>加粗</strong>');
    expect(raw[2].html).toContain('target="_blank"');
    expect(raw[2].html).toContain('rel="noopener noreferrer"');
    expect(raw[2].html).not.toContain('onclick');
    expect(raw[3]).toMatchObject({ type: 'image', text: '风景', words: 0 });
    expect(raw[3].html).toContain('src="https://example.com/a.png"');
    expect(raw[3].html).not.toContain('onerror');
    expect(raw[3].html).not.toContain('style');
    expect(raw[4].text).toBe('引用的一句话。');
    expect(raw[5]).toMatchObject({ type: 'list-item', text: '第一项' });
    expect(raw[6].text).toBe('第二项');
    expect(raw[7].text).toBe('嵌套项');
    expect(raw[8]).toMatchObject({ type: 'code', text: 'if (a < b) { return "x"; }' });
    expect(raw[8].html).toContain('&lt;');
    expect(raw[8].words).toBe(5); // if / a / b / return / x
    expect(raw[9]).toMatchObject({ type: 'divider', text: '', words: 0 });
    expect(raw[10].text).toBe('正文');
    const joined = raw.map((b) => b.html).join('\n');
    expect(joined).not.toContain('<script');
    expect(joined).not.toContain('<iframe');
    expect(joined).not.toContain('document.write');
    expect(joined).not.toContain('steal()');
  });

  it('div 中的裸文本与内联节点合并为段落；纯图片 run 拆为 image 块', () => {
    const raw = extractBlocksFromHtml(`
      <div>第一段 <em>强调</em> 文本<span>。</span></div>
      <div><img src="https://example.com/one.png" alt="一" /><img src="https://example.com/two.png" alt="二" /></div>
      <div><p>嵌套段落一</p><section><p>嵌套段落二</p></section></div>
      <p>带换行<br/>的段落</p>
    `);
    expect(raw.map((b) => b.type)).toEqual(['paragraph', 'image', 'image', 'paragraph', 'paragraph', 'paragraph']);
    expect(raw[0].text).toBe('第一段 强调 文本。');
    expect(raw[0].html).toContain('<em>强调</em>');
    expect(raw[1]).toMatchObject({ type: 'image', text: '一', words: 0 });
    expect(raw[2]).toMatchObject({ type: 'image', text: '二', words: 0 });
    expect(raw[3].text).toBe('嵌套段落一');
    expect(raw[4].text).toBe('嵌套段落二');
    expect(raw[5].text).toBe('带换行 的段落');
    expect(raw[5].html).toBe('<p>带换行<br>的段落</p>');
  });

  it('table 按行转为段落；非法图片地址被丢弃；空块不产生 block', () => {
    const raw = extractBlocksFromHtml(`
      <table><thead><tr><th>名称</th><th>数量</th></tr></thead><tbody><tr><td>苹果</td><td>3</td></tr></tbody></table>
      <p><img src="javascript:alert(1)" alt="bad" /></p>
      <p><img src="data:text/html;base64,PHNjcmlwdD4=" alt="bad" /></p>
      <p></p><div>   </div>
    `);
    expect(raw.map((b) => b.text)).toEqual(['名称 · 数量', '苹果 · 3']);
    expect(raw.every((b) => b.type === 'paragraph')).toBe(true);
  });

  it('finalizeBlocks 计算 wordStart / wordEnd，图片与分隔线计 0 字', () => {
    const raw = extractBlocksFromHtml(
      '<p>一二三</p><img src="https://example.com/a.png" alt="说明文字" /><hr/><p>abc de</p><h2>标题字</h2>',
    );
    const blocks = finalizeBlocks(raw);
    expect(blocks.map((b) => b.words)).toEqual([3, 0, 0, 2, 3]);
    expectSequentialBlocks(blocks, 8);
    expect(blocks[1].wordStart).toBe(3);
    expect(blocks[1].wordEnd).toBe(3);
    expect(blocks[4]).toMatchObject({ type: 'heading', level: 2, wordStart: 5, wordEnd: 8 });
  });

  it('sanitizeHtml 移除脚本、事件属性、样式与 javascript: 协议', () => {
    const clean = sanitizeHtml(
      '<p style="color:red" class="x" onclick="a()">安全<script>alert(1)</script><a href="javascript:alert(1)">链接</a></p>',
    );
    expect(clean).toContain('安全');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('style=');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('class=');
  });

  it('buildChapter 生成 ch-N 与 wordCount', () => {
    const chapter = buildChapter(2, '  第三章  ', extractBlocksFromHtml('<p>一二</p><p>三</p>'));
    expect(chapter.id).toBe('ch-3');
    expect(chapter.title).toBe('第三章');
    expect(chapter.wordCount).toBe(3);
    expect(chapter.blocks[1].wordStart).toBe(2);
    expect(buildChapter(0, '', extractBlocksFromHtml('<p>字</p>')).title).toBe('第 1 章');
  });
});

// ---------------------------------------------------------------------------
// TXT
// ---------------------------------------------------------------------------

describe('TXT 解析', () => {
  it('识别中文章节标题、前言、硬折行与缩进分段', () => {
    const text = [
      '这是一段写在最前面的小引。',
      '',
      '第一章 把注意力放回句子',
      '这是第一段的第一行，',
      '接着第一行写完。',
      '　　这是缩进的第二段。',
      '',
      '第三章讲述了主人公离开故乡的那一年，并不是标题。',
      '',
      '第二章 另一天',
      '最后一段。',
    ].join('\n');
    const parsed = parseTxt(text, '我的_读书笔记.txt');
    expect(parsed.title).toBe('我的 读书笔记');
    expect(parsed.format).toBe('txt');
    expect(parsed.language).toBe('zh');
    expect(parsed.sourceFileName).toBe('我的_读书笔记.txt');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['前言', '第一章 把注意力放回句子', '第二章 另一天']);
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['这是一段写在最前面的小引。']);
    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual([
      '这是第一段的第一行，接着第一行写完。',
      '这是缩进的第二段。',
      '第三章讲述了主人公离开故乡的那一年，并不是标题。',
    ]);
    expect(parsed.chapters[1].wordCount).toBe(
      parsed.chapters[1].blocks.reduce((sum, b) => sum + b.words, 0),
    );
    expectSequentialBlocks(parsed.chapters[1].blocks, parsed.chapters[1].wordCount);
    expect(parsed.totalWords).toBe(parsed.chapters.reduce((sum, c) => sum + c.wordCount, 0));
  });

  it('没有标题时单章「正文」', () => {
    const parsed = parseTxt('第一段。\n\n第二段。\n', 'plain.txt');
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0].title).toBe('正文');
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['第一段。', '第二段。']);
  });

  it('TXT 中的 HTML 标签被转义，不会成为可执行标记', () => {
    const parsed = parseTxt('<script>alert("x")</script> 与 A & B <b>不加粗</b>', 'xss.txt');
    const block = parsed.chapters[0].blocks[0];
    expect(block.html).not.toContain('<script>');
    expect(block.html).not.toContain('<b>');
    expect(block.html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(block.html).toContain('&amp;');
    expect(block.text).toBe('<script>alert("x")</script> 与 A & B <b>不加粗</b>');
  });

  it('支持 # 标题 与英文 Chapter N 标题', () => {
    const mdLike = parseTxt('# 开篇\n内容一。\n\n## 第二节\n内容二。', 'notes.txt');
    expect(mdLike.chapters.map((c) => c.title)).toEqual(['开篇', '第二节']);

    const en = parseTxt(
      'Chapter 1: The Beginning\nIt was a bright cold day.\n\nChapter 2\nThe end of the story.\n\nChapter One was the hardest year of my life.\n',
      'novel.txt',
    );
    expect(en.language).toBe('en');
    expect(en.chapters.map((c) => c.title)).toEqual(['Chapter 1: The Beginning', 'Chapter 2']);
    expect(en.chapters[1].blocks.map((b) => b.text)).toEqual([
      'The end of the story.',
      'Chapter One was the hardest year of my life.',
    ]);
  });

  it('matchTxtHeading 不把普通正文误判为标题', () => {
    expect(matchTxtHeading('第一章 起点')).toBe('第一章 起点');
    expect(matchTxtHeading('第 12 节：风起')).toBe('第 12 节：风起');
    expect(matchTxtHeading('第三回')).toBe('第三回');
    expect(matchTxtHeading('序章')).toBe('序章');
    expect(matchTxtHeading('Chapter 3')).toBe('Chapter 3');
    expect(matchTxtHeading('# 标题')).toBe('标题');
    expect(matchTxtHeading('第三章讲述了一个很长的故事，所以这一行其实是正文而不是标题。')).toBeNull();
    expect(matchTxtHeading('Chapter 1 was the hardest part of that long winter.')).toBeNull();
    expect(matchTxtHeading('他翻到第一章，继续往下读。')).toBeNull();
    expect(matchTxtHeading('')).toBeNull();
  });

  it('空文件抛出可读中文错误', () => {
    expect(() => parseTxt('   \n\n  ', 'empty.txt')).toThrow('未能解析该 TXT：文件内容为空');
  });

  it('非空 TXT 的所有行都像章名时保留原始文字', async () => {
    const bytes = new TextEncoder().encode('第一章 开篇\r\n\r\n第二章 接续\r\n');
    const book = await parseBookFile(makeFile([bytes], 'titles.txt', 'text/plain'));
    expect(book.chapters.map((chapter) => chapter.title)).toEqual(['正文']);
    expect(book.chapters[0].blocks.map((block) => block.text)).toEqual(['第一章 开篇', '第二章 接续']);
  });

  it('textLinesToBlocks 合并硬折行并按空行 / 缩进分段', () => {
    const blocks = textLinesToBlocks([
      'Hello',
      'world, this is',
      'a paragraph.',
      '',
      'Second paragraph.',
      '  Indented new paragraph.',
    ]);
    expect(blocks.map((b) => b.text)).toEqual([
      'Hello world, this is a paragraph.',
      'Second paragraph.',
      'Indented new paragraph.',
    ]);
  });

  it('长 TXT 连续硬折行分成可渲染的块，保留字序与切章', async () => {
    const lines = Array.from({ length: 1_000 }, (_, i) => `窗外的树影轻轻移动，读者翻到了第 ${i + 1} 页。`);
    const bytes = new TextEncoder().encode(`第一章 开篇\n${lines.join('\n')}\n\n第二章 接续\n末尾仍然亮着灯。`);
    const book = await parseBookFile(makeFile([bytes], 'long.txt', 'text/plain'));
    expect(book.chapters.map((chapter) => chapter.title)).toEqual(['第一章 开篇', '第二章 接续']);
    const { blocks, wordCount } = book.chapters[0];
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.map((block) => block.text).join('')).toBe(lines.join(''));
    expectSequentialBlocks(blocks, wordCount);
    expect(book.chapters[1].blocks[0].text).toBe('末尾仍然亮着灯。');
  });

  it('parseBookFile 读取 TXT（UTF-8 / UTF-16LE）并生成完整 Book', async () => {
    const file = makeFile(['第一章 开始\n你好，世界。\n'], 'demo.txt', 'text/plain');
    const book = await parseBookFile(file);
    expect(book.id).toMatch(/^[0-9a-f-]{20,}$/i);
    expect(book.format).toBe('txt');
    expect(book.title).toBe('demo');
    expect(book.chapters).toHaveLength(1);
    expect(book.coverStyle).toBeGreaterThanOrEqual(0);
    expect(book.coverStyle).toBeLessThanOrEqual(7);
    expect(book.addedAt).toBeGreaterThan(0);
    expect(book.lastOpenedAt).toBeUndefined();
    expect(book.totalWords).toBe(4); // 你好世界

    // UTF-16LE BOM + ASCII 文本
    const ascii = 'Hi there.\n';
    const bytes = new Uint8Array(2 + ascii.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < ascii.length; i += 1) {
      bytes[2 + i * 2] = ascii.charCodeAt(i);
      bytes[3 + i * 2] = 0;
    }
    expect(decodeTextBuffer(bytes.buffer)).toBe('Hi there.\n');
    const utf16Book = await parseBookFile(makeFile([bytes], 'utf16.txt', 'text/plain'));
    expect(utf16Book.language).toBe('en');
    expect(utf16Book.chapters[0].blocks[0].text).toBe('Hi there.');
  });

  it('decodeTextBuffer / parseBookFile：UTF-8（含中文与 BOM）正确解码', async () => {
    const text = '第一章 旧信\n雨落在码头上。\n';
    const utf8 = new TextEncoder().encode(text);
    expect(decodeTextBuffer(utf8.buffer.slice(0) as ArrayBuffer)).toBe(text);
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
    expect(decodeTextBuffer(withBom.buffer as ArrayBuffer)).toBe(text);
    const book = await parseBookFile(makeFile([utf8], 'utf8.txt', 'text/plain'));
    expect(book.chapters[0].title).toBe('第一章 旧信');
    expect(book.chapters[0].blocks[0].text).toBe('雨落在码头上。');
  });

  it('decodeTextBuffer / parseBookFile：GBK / GB18030 编码的中文 TXT 正确解码并解析', async () => {
    // "第一章 旧信\n雨落在码头上。\n\n第二章 归航\n她找到了那封信。\n" 的 GBK 字节
    const gbkBytes = new Uint8Array([
      181, 218, 210, 187, 213, 194, 32, 190, 201, 208, 197, 10, 211, 234, 194, 228, 212, 218, 194, 235, 205, 183, 201, 207,
      161, 163, 10, 10, 181, 218, 182, 254, 213, 194, 32, 185, 233, 186, 189, 10, 203, 253, 213, 210, 181, 189, 193, 203,
      196, 199, 183, 226, 208, 197, 161, 163, 10,
    ]);
    const expectedText = '第一章 旧信\n雨落在码头上。\n\n第二章 归航\n她找到了那封信。\n';
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(gbkBytes)).toThrow();
    expect(decodeTextBuffer(gbkBytes.buffer as ArrayBuffer)).toBe(expectedText);

    const book = await parseBookFile(makeFile([gbkBytes], 'gbk小说.txt', 'text/plain'));
    expect(book.title).toBe('gbk小说');
    expect(book.format).toBe('txt');
    expect(book.language).toBe('zh');
    expect(book.chapters.map((c) => c.title)).toEqual(['第一章 旧信', '第二章 归航']);
    expect(book.chapters[0].blocks.map((b) => b.text)).toEqual(['雨落在码头上。']);
    expect(book.chapters[1].blocks.map((b) => b.text)).toEqual(['她找到了那封信。']);
  });

});

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

describe('Markdown 解析', () => {
  it('按顶层 # 标题分章，## 作为章内 heading，代码围栏中的 # 不切章', () => {
    const md = [
      '这是前言段落，**加粗**。',
      '',
      '# 第一章 起点',
      '',
      '正文第一段，包含 *斜体* 与 `行内代码`。',
      '',
      '## 小节',
      '',
      '- 列表项一',
      '- 列表项二',
      '',
      '> 引用文字',
      '',
      '```bash',
      '# 这是注释，不是标题',
      'echo "hi"',
      '```',
      '',
      '---',
      '',
      '# 第二章 终点',
      '',
      '第二段正文。',
    ].join('\n');
    const parsed = parseMarkdown(md, 'my-essay.md');
    expect(parsed.title).toBe('my-essay');
    expect(parsed.format).toBe('md');
    expect(parsed.language).toBe('zh');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['前言', '第一章 起点', '第二章 终点']);

    const ch1 = parsed.chapters[1];
    expect(ch1.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'heading',
      'list-item',
      'list-item',
      'quote',
      'code',
      'divider',
    ]);
    expect(ch1.blocks[0].text).toBe('正文第一段，包含 斜体 与 行内代码。');
    expect(ch1.blocks[0].html).toContain('<em>斜体</em>');
    expect(ch1.blocks[1]).toMatchObject({ type: 'heading', level: 2, text: '小节' });
    expect(ch1.blocks[2].text).toBe('列表项一');
    expect(ch1.blocks[4].text).toBe('引用文字');
    expect(ch1.blocks[5].text).toContain('# 这是注释，不是标题');
    expect(ch1.blocks[5].text).toContain('echo "hi"');
    expect(ch1.blocks[5].html).toContain('<code class="language-bash">');
    expect(ch1.blocks[6].type).toBe('divider');
    expectSequentialBlocks(ch1.blocks, ch1.wordCount);
    expect(parsed.chapters[2].blocks.map((b) => b.text)).toEqual(['第二段正文。']);
  });

  it('单个 # 标题作为章标题；没有 # 时整篇为「正文」并保留 ## heading', () => {
    const single = parseMarkdown('# 我的标题\n\n正文内容。\n\n## 子标题\n\n更多内容。', 'note.md');
    expect(single.title).toBe('note');
    expect(single.chapters).toHaveLength(1);
    expect(single.chapters[0].title).toBe('我的标题');
    expect(single.chapters[0].blocks.map((b) => b.type)).toEqual(['paragraph', 'heading', 'paragraph']);

    const noH1 = parseMarkdown('引言段落。\n\n## 第一节\n\n内容。\n\n### 小节\n\n更多。', 'no-h1.md');
    expect(noH1.chapters).toHaveLength(1);
    expect(noH1.chapters[0].title).toBe('正文');
    expect(noH1.chapters[0].blocks.map((b) => b.type)).toEqual(['paragraph', 'heading', 'paragraph', 'heading', 'paragraph']);
    expect(noH1.chapters[0].blocks[3]).toMatchObject({ level: 3, text: '小节' });
  });

  it('净化原始 HTML / script，保留安全链接与远程图片', () => {
    const md = [
      '# 安全测试',
      '',
      '段落里有 <script>alert("x")</script> 和 <span onclick="bad()">内联标签</span>。',
      '',
      '[链接](https://example.com/path)',
      '',
      '![海面](https://example.com/sea.png)',
      '',
      '<p style="color:red" onclick="x()">原始 HTML 段落</p>',
    ].join('\n');
    const parsed = parseMarkdown(md, 'safe.md');
    const blocks = parsed.chapters[0].blocks;
    const allHtml = blocks.map((b) => b.html).join('\n');
    expect(allHtml).not.toContain('<script');
    expect(allHtml).not.toContain('alert("x")');
    expect(allHtml).not.toContain('onclick');
    expect(allHtml).not.toContain('style=');
    const linkBlock = blocks.find((b) => b.text.includes('链接'));
    expect(linkBlock?.html).toContain('href="https://example.com/path"');
    expect(linkBlock?.html).toContain('rel="noopener noreferrer"');
    const imageBlock = blocks.find((b) => b.type === 'image');
    expect(imageBlock).toMatchObject({ text: '海面', words: 0 });
    expect(imageBlock?.html).toContain('https://example.com/sea.png');
    expect(blocks.some((b) => b.text === '原始 HTML 段落')).toBe(true);
  });

  it('表格转为行段落，空章节跳过', () => {
    const md = ['# 表格章', '', '| 项目 | 数值 |', '| --- | --- |', '| 字数 | 300 |', '', '# 空章', '', '# 最后一章', '', '结尾。'].join('\n');
    const parsed = parseMarkdown(md, 'table.md');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['表格章', '最后一章']);
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['项目 · 数值', '字数 · 300']);
  });

  it('空文件与只有标题的文件抛出可读中文错误', () => {
    expect(() => parseMarkdown('  \n', 'empty.md')).toThrow('未能解析该 Markdown：文件内容为空');
    expect(() => parseMarkdown('# 只有标题一\n\n# 只有标题二\n', 'only-titles.md')).toThrow(
      '未能解析该 Markdown：未找到正文内容',
    );
  });

  it('parseBookFile 解析 .md / .markdown 文件', async () => {
    const book = await parseBookFile(makeFile(['# Chapter One\n\nHello **world**.\n'], 'guide.markdown', 'text/markdown'));
    expect(book.format).toBe('md');
    expect(book.title).toBe('guide');
    expect(book.chapters[0].title).toBe('Chapter One');
    expect(book.chapters[0].blocks[0]).toMatchObject({ type: 'paragraph', text: 'Hello world.', words: 2 });
    expect(book.language).toBe('en');
  });
});

// ---------------------------------------------------------------------------
// EPUB
// ---------------------------------------------------------------------------

interface EpubOptions {
  opfPath?: string;
  opf?: string;
  files?: Record<string, string | Uint8Array>;
  includeContainer?: boolean;
  containerXml?: string;
}

async function buildZip(opts: EpubOptions): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  if (opts.includeContainer !== false) {
    zip.file(
      'META-INF/container.xml',
      opts.containerXml ??
        `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="${opts.opfPath ?? 'OEBPS/content.opf'}" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
    );
  }
  const opfPath = opts.opfPath ?? 'OEBPS/content.opf';
  if (opts.opf) zip.file(opfPath, opts.opf);
  for (const [path, content] of Object.entries(opts.files ?? {})) {
    if (path === opfPath) {
      if (opts.opf) zip.file(path, content);
    } else {
      zip.file(path, content);
    }
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

const EPUB3_OPF = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:test-1</dc:identifier>
    <dc:title>潮汐手记</dc:title>
    <dc:creator>林澜</dc:creator>
    <dc:creator>林澜</dc:creator>
    <dc:description>一段 &lt;b&gt;海边的&lt;/b&gt;故事</dc:description>
    <dc:language>zh-CN</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch3" href="text/ch3.xhtml" media-type="application/xhtml+xml"/>
    <item id="sea" href="images/sea.png" media-type="image/png"/>
    <item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
    <itemref idref="ch3"/>
  </spine>
</package>`;

const EPUB3_NAV = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body>
  <nav epub:type="landmarks"><ol><li><a href="text/ch1.xhtml">开始</a></li></ol></nav>
  <nav epub:type="toc">
    <ol>
      <li><a href="text/ch1.xhtml">第一章 潮声</a></li>
      <li><a href="text/ch2.xhtml#top">第二章 灯塔</a></li>
    </ol>
  </nav>
</body>
</html>`;

const EPUB3_CH1 = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Ch1</title><style>p { color: red; }</style></head>
<body>
  <h1>第一章 潮声</h1>
  <p>夜晚的<em>潮水</em>漫过了石阶，<script>alert('x')</script>带来远方的咸味。</p>
  <div>这是一个直接放在 div 里的段落，没有 p 标签。</div>
  <p>第一句有图片 <img src="../images/sea.png" alt="海面" /> 紧跟着文字。</p>
  <div><img src="../images/sea.png" alt="独立图片" /></div>
  <h2>小节标题</h2>
  <blockquote><p>引用的一句话。</p></blockquote>
  <ul><li>条目一</li><li>条目二<ul><li>嵌套条目</li></ul></li></ul>
  <pre><code>const a = 1 &lt; 2;</code></pre>
  <hr/>
  <p onclick="evil()">带事件属性的段落</p>
  <p><a href="https://example.com" onclick="evil()">外部链接</a></p>
  <p>   </p>
</body>
</html>`;

const EPUB3_CH2 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <p>灯塔在夜里亮起。</p>
  <p><img src="../images/missing.png" alt="缺失图片" /></p>
</body></html>`;

const EPUB3_CH3 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>空章</h1><script>onlyScript()</script></body></html>`;

async function makeEpub3Buffer(): Promise<ArrayBuffer> {
  return buildZip({
    opf: EPUB3_OPF,
    files: {
      'OEBPS/nav.xhtml': EPUB3_NAV,
      'OEBPS/text/ch1.xhtml': EPUB3_CH1,
      'OEBPS/text/ch2.xhtml': EPUB3_CH2,
      'OEBPS/text/ch3.xhtml': EPUB3_CH3,
      'OEBPS/images/sea.png': PNG_BYTES,
      'OEBPS/images/cover.png': PNG_BYTES,
    },
  });
}

describe('EPUB 解析', () => {
  it('EPUB3：metadata、nav 目录、spine 顺序、内联图片、封面、净化与空章节跳过', async () => {
    const buffer = await makeEpub3Buffer();
    const parsed = await parseEpubData(buffer, 'tide.epub');

    expect(parsed.title).toBe('潮汐手记');
    expect(parsed.author).toBe('林澜');
    expect(parsed.description).toBe('一段 海边的故事');
    expect(parsed.language).toBe('zh');
    expect(parsed.format).toBe('epub');
    expect(parsed.sourceFileName).toBe('tide.epub');
    expect(parsed.coverUrl).toBe(`data:image/png;base64,${PNG_BASE64}`);

    // 第三章只有标题 → 跳过
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 潮声', '第二章 灯塔']);
    expect(parsed.chapters.map((c) => c.id)).toEqual(['ch-1', 'ch-2']);

    const ch1 = parsed.chapters[0];
    expect(ch1.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
      'image',
      'heading',
      'quote',
      'list-item',
      'list-item',
      'list-item',
      'code',
      'divider',
      'paragraph',
      'paragraph',
    ]);
    expect(ch1.blocks[0].text).toBe('夜晚的潮水漫过了石阶，带来远方的咸味。');
    expect(ch1.blocks[0].html).toContain('<em>潮水</em>');
    expect(ch1.blocks[0].html).not.toContain('script');
    expect(ch1.blocks[1].text).toBe('这是一个直接放在 div 里的段落，没有 p 标签。');
    expect(ch1.blocks[2].text).toBe('第一句有图片 紧跟着文字。');
    expect(ch1.blocks[2].html).toContain(`src="data:image/png;base64,${PNG_BASE64}"`);
    expect(ch1.blocks[3]).toMatchObject({ type: 'image', text: '独立图片', words: 0 });
    expect(ch1.blocks[3].html).toContain(`data:image/png;base64,${PNG_BASE64}`);
    expect(ch1.blocks[4]).toMatchObject({ type: 'heading', level: 2, text: '小节标题' });
    expect(ch1.blocks[5]).toMatchObject({ type: 'quote', text: '引用的一句话。' });
    expect(ch1.blocks[6].text).toBe('条目一');
    expect(ch1.blocks[7].text).toBe('条目二');
    expect(ch1.blocks[8].text).toBe('嵌套条目');
    expect(ch1.blocks[9].text).toBe('const a = 1 < 2;');
    expect(ch1.blocks[10].type).toBe('divider');
    expect(ch1.blocks[11].text).toBe('带事件属性的段落');
    expect(ch1.blocks[11].html).not.toContain('onclick');
    expect(ch1.blocks[12].text).toBe('外部链接');
    expect(ch1.blocks[12].html).toContain('target="_blank"');
    expect(ch1.blocks[12].html).toContain('rel="noopener noreferrer"');
    expect(ch1.blocks[12].html).not.toContain('onclick');
    expect(ch1.blocks.some((b) => b.text.includes('空章'))).toBe(false);
    expectSequentialBlocks(ch1.blocks, ch1.wordCount);

    const ch2 = parsed.chapters[1];
    // 缺失图片被移除，不产生 image 块
    expect(ch2.blocks.map((b) => b.type)).toEqual(['paragraph']);
    expect(ch2.blocks[0].text).toBe('灯塔在夜里亮起。');
    expectSequentialBlocks(ch2.blocks, ch2.wordCount);
    expect(parsed.totalWords).toBe(ch1.wordCount + ch2.wordCount);
  });

  it('parseBookFile 解析 .epub 并补齐 id / addedAt / coverStyle', async () => {
    const buffer = await makeEpub3Buffer();
    const book = await parseBookFile(makeFile([buffer], 'tide.epub', 'application/epub+zip'));
    expect(book.id).toMatch(/^[0-9a-f-]{20,}$/i);
    expect(book.format).toBe('epub');
    expect(book.title).toBe('潮汐手记');
    expect(book.addedAt).toBeGreaterThan(0);
    expect(book.coverStyle).toBe(coverStyleFromTitle(book.title));
    expect(book.builtin).toBeUndefined();
    expect(book.coverUrl).toMatch(/^data:image\/png;base64,/);
    expect(book.totalWords).toBe(book.chapters.reduce((sum, c) => sum + c.wordCount, 0));
  });

  it('EPUB2：NCX 目录 + <meta name="cover"> 封面 + 英文章节', async () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>The Shore</dc:title>
    <dc:creator>E. Hart</dc:creator>
    <dc:language>en</dc:language>
    <meta name="cover" content="coverimg"/>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="Text/c1.html" media-type="application/xhtml+xml"/>
    <item id="c2" href="Text/c2.html" media-type="application/xhtml+xml"/>
    <item id="coverimg" href="Images/cover.jpg" media-type="image/jpeg"/>
  </manifest>
  <spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/></spine>
  <guide><reference type="cover" href="Text/c1.html" title="Cover"/></guide>
</package>`;
    const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="x"/></head>
  <docTitle><text>The Shore</text></docTitle>
  <navMap>
    <navPoint id="p1" playOrder="1"><navLabel><text>Prologue: The Shore</text></navLabel><content src="Text/c1.html"/></navPoint>
    <navPoint id="p2" playOrder="2"><navLabel><text>Chapter Two</text></navLabel><content src="Text/c2.html#start"/></navPoint>
  </navMap>
</ncx>`;
    const c1 = `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Prologue: The Shore</h1><p>Hello <b>world</b> &amp; friends.</p></body></html>`;
    const c2 = `<html xmlns="http://www.w3.org/1999/xhtml"><body><h2>Chapter Two</h2><p>Second chapter text here.</p><img src="../Images/missing.jpg"/></body></html>`;
    const buffer = await buildZip({
      opfPath: 'OPS/package.opf',
      opf,
      files: {
        'OPS/toc.ncx': ncx,
        'OPS/Text/c1.html': c1,
        'OPS/Text/c2.html': c2,
        'OPS/Images/cover.jpg': PNG_BYTES,
      },
    });
    const parsed = await parseEpubData(buffer, 'shore.epub');
    expect(parsed.title).toBe('The Shore');
    expect(parsed.author).toBe('E. Hart');
    expect(parsed.language).toBe('en');
    expect(parsed.coverUrl).toBe(`data:image/jpeg;base64,${PNG_BASE64}`);
    expect(parsed.chapters.map((c) => c.title)).toEqual(['Prologue: The Shore', 'Chapter Two']);
    expect(parsed.chapters[0].blocks.map((b) => b.text)).toEqual(['Hello world & friends.']);
    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual(['Second chapter text here.']);
  });

  it('EPUB3 nav 优先于 NCX；没有目录时用首个标题或「第 N 章」', async () => {
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Dual TOC</dc:title><dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="c3.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine>
</package>`;
    const nav = `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Nav Title</a></li></ol></nav></body></html>`;
    const ncx = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
      <navPoint id="p1"><navLabel><text>NCX Title</text></navLabel><content src="c1.xhtml"/></navPoint>
      <navPoint id="p2"><navLabel><text>NCX Two</text></navLabel><content src="c2.xhtml"/></navPoint>
    </navMap></ncx>`;
    const buffer = await buildZip({
      opf,
      files: {
        'OEBPS/nav.xhtml': nav,
        'OEBPS/toc.ncx': ncx,
        'OEBPS/c1.xhtml': `<html><body><p>First chapter body.</p></body></html>`,
        'OEBPS/c2.xhtml': `<html><body><h1>Heading Two</h1><p>Second chapter body.</p></body></html>`,
        'OEBPS/c3.xhtml': `<html><body><p>No title and no heading here.</p></body></html>`,
      },
    });
    const parsed = await parseEpubData(buffer, 'dual.epub');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['Nav Title', 'Heading Two', '第 3 章']);
    expect(parsed.chapters[0].blocks[0].text).toBe('First chapter body.');
    // c2 首个 heading 用作章标题后从块中移除
    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual(['Second chapter body.']);
    expect(parsed.chapters[2].blocks[0].text).toBe('No title and no heading here.');
  });

  it('EPUB2 中相对路径含 ../ 与大小写差异的图片也能内联', async () => {
    const opf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Paths</dc:title><dc:language>en</dc:language></metadata>
  <manifest>
    <item id="c1" href="Text/Deep/ch.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="Images/Pic.PNG" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/></spine>
</package>`;
    const buffer = await buildZip({
      opf,
      files: {
        'OEBPS/Text/Deep/ch.xhtml': `<html><body><h1>Paths</h1><p>Before <img src="../../images/pic.png" alt="图"/> after.</p></body></html>`,
        'OEBPS/Images/Pic.PNG': PNG_BYTES,
      },
    });
    const parsed = await parseEpubData(buffer, 'paths.epub');
    expect(parsed.chapters[0].title).toBe('Paths');
    expect(parsed.chapters[0].blocks).toHaveLength(1);
    expect(parsed.chapters[0].blocks[0].html).toContain(`data:image/png;base64,${PNG_BASE64}`);
    expect(parsed.coverUrl).toBeUndefined();
  });

  it('错误处理：无效压缩包、缺少 container、缺少 OPF、无有效章节', async () => {
    await expect(parseEpubData(new Uint8Array([1, 2, 3, 4, 5]))).rejects.toThrow(
      '未能解析该 EPUB：文件不是有效的 EPUB 压缩包',
    );
    await expect(parseEpubData(new ArrayBuffer(0))).rejects.toThrow('未能解析该 EPUB：文件内容为空');

    const noContainer = await buildZip({ includeContainer: false, files: { 'a.txt': 'x' } });
    await expect(parseEpubData(noContainer)).rejects.toThrow('未能解析该 EPUB：缺少 META-INF/container.xml');

    const noOpf = await buildZip({ includeContainer: true });
    await expect(parseEpubData(noOpf)).rejects.toThrow('未能解析该 EPUB：未找到内容清单（OPF）');

    const emptyBookOpf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Empty</dc:title></metadata>
  <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`;
    const emptyBuffer = await buildZip({
      opf: emptyBookOpf,
      files: {
        'OEBPS/c1.xhtml': '<html><body><h1>只有标题</h1><script>bad()</script></body></html>',
        'OEBPS/c2.xhtml': '<html><body>   </body></html>',
      },
    });
    await expect(parseEpubData(emptyBuffer)).rejects.toThrow('未能解析该 EPUB：未找到正文内容');
  });

  it('detectBookFormat 按扩展名与 MIME 判断', async () => {
    expect(detectBookFormat('a.EPUB')).toBe('epub');
    expect(detectBookFormat('a.txt')).toBe('txt');
    expect(detectBookFormat('a.md')).toBe('md');
    expect(detectBookFormat('a.markdown')).toBe('md');
    expect(detectBookFormat('a.html')).toBe('html');
    expect(detectBookFormat('a.HTM')).toBe('html');
    expect(detectBookFormat('a.fb2')).toBe('fb2');
    expect(detectBookFormat('a.cbz')).toBe('cbz');
    expect(detectBookFormat('a.pdf')).toBe('pdf');
    expect(detectBookFormat('a.DOCX')).toBe('docx');
    expect(detectBookFormat('a.rtf')).toBe('rtf');
    expect(detectBookFormat('noext', 'application/epub+zip')).toBe('epub');
    expect(detectBookFormat('noext', 'text/plain; charset=utf-8')).toBe('txt');
    expect(detectBookFormat('noext', 'text/markdown')).toBe('md');
    expect(detectBookFormat('noext', 'text/html; charset=utf-8')).toBe('html');
    expect(detectBookFormat('noext', 'application/x-fictionbook+xml')).toBe('fb2');
    expect(detectBookFormat('noext', 'application/vnd.comicbook+zip')).toBe('cbz');
    expect(detectBookFormat('noext', 'application/pdf')).toBe('pdf');
    expect(detectBookFormat('noext', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('docx');
    expect(detectBookFormat('noext', 'application/rtf')).toBe('rtf');
    expect(detectBookFormat('noext', 'text/rtf; charset=utf-8')).toBe('rtf');
    expect(detectBookFormat('a.doc', 'application/msword')).toBeNull();
    await expect(parseBookFile(makeFile(['x'], 'a.doc', 'application/msword'))).rejects.toThrow(
      '不支持的文件格式：仅支持 EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX、RTF、MOBI',
    );
  });
});

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

describe('HTML 解析', () => {
  const HTML_DOC = `<!doctype html>
<html lang="zh-CN">
<head>
  <title>潮声集 - 示例</title>
  <meta name="author" content="林知远">
  <meta name="description" content="一本关于海与灯的小书">
  <style>body { color: red; }</style>
  <script>window.tracker = 1;</script>
</head>
<body>
  <header><h1>站点页眉</h1></header>
  <nav><a href="/">首页</a></nav>
  <h1>第一章 潮声</h1>
  <p>夜晚的&amp;潮水&nbsp;漫过石阶，&lt;script&gt; 不是标签。</p>
  <p onclick="evil()">点击<script>alert(1)</script>无效 <a href="https://example.com" onclick="x()">链接</a></p>
  <img src="https://tracker.example/pixel.png" alt="远程追踪图">
  <img src="data:image/png;base64,AAAA" alt="内联图">
  <ul><li>条目一</li><li>条目二</li></ul>
  <blockquote><p>引用的一句话。</p></blockquote>
  <pre><code>const a = 1 &lt; 2;</code></pre>
  <h2>第二章 灯塔</h2>
  <p>灯塔在夜里亮起。</p>
  <form><input value="x"><button>提交</button></form>
  <aside>边栏无关内容</aside>
  <footer>页脚无关内容</footer>
</body>
</html>`;

  it('提取标题 / 作者 / 描述，按顶层 h1/h2 切章并移除标题与无关内容', () => {
    const parsed = parseHtml(HTML_DOC, 'tide.html');
    expect(parsed.title).toBe('潮声集 - 示例');
    expect(parsed.author).toBe('林知远');
    expect(parsed.description).toBe('一本关于海与灯的小书');
    expect(parsed.language).toBe('zh');
    expect(parsed.format).toBe('html');
    expect(parsed.sourceFileName).toBe('tide.html');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 潮声', '第二章 灯塔']);
    expect(parsed.chapters.map((c) => c.id)).toEqual(['ch-1', 'ch-2']);

    const ch1 = parsed.chapters[0];
    expect(ch1.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'paragraph',
      'image',
      'list-item',
      'list-item',
      'quote',
      'code',
    ]);
    expect(ch1.blocks[0].text).toBe('夜晚的&潮水 漫过石阶，<script> 不是标签。');
    expect(ch1.blocks[0].html).toContain('&lt;script&gt;');
    expect(ch1.blocks[0].html).not.toContain('<script');
    expect(ch1.blocks[1].text).toBe('点击无效 链接');
    expect(ch1.blocks[1].html).toContain('href="https://example.com"');
    expect(ch1.blocks[1].html).toContain('rel="noopener noreferrer"');
    expect(ch1.blocks[1].html).not.toContain('onclick');
    expect(ch1.blocks[1].html).not.toContain('alert(1)');
    expect(ch1.blocks[2]).toMatchObject({ type: 'image', text: '内联图', words: 0 });
    expect(ch1.blocks[2].html).toContain('src="data:image/png;base64,AAAA"');
    expect(ch1.blocks[3].text).toBe('条目一');
    expect(ch1.blocks[4].text).toBe('条目二');
    expect(ch1.blocks[5]).toMatchObject({ type: 'quote', text: '引用的一句话。' });
    expect(ch1.blocks[6]).toMatchObject({ type: 'code', text: 'const a = 1 < 2;' });
    expect(ch1.blocks[6].html).toContain('&lt;');
    expectSequentialBlocks(ch1.blocks, ch1.wordCount);
    expect(ch1.blocks.some((b) => b.text.includes('第一章 潮声'))).toBe(false);

    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual(['灯塔在夜里亮起。']);
    expectSequentialBlocks(parsed.chapters[1].blocks, parsed.chapters[1].wordCount);
    expect(parsed.totalWords).toBe(ch1.wordCount + parsed.chapters[1].wordCount);

    const allText = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.text)).join('\n');
    const allHtml = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.html)).join('\n');
    for (const removed of ['站点页眉', '首页', '提交', '边栏无关内容', '页脚无关内容', '窗口', 'window.tracker']) {
      expect(allText).not.toContain(removed);
    }
    expect(allHtml).not.toContain('tracker.example');
    expect(allHtml).not.toContain('<script');
    expect(allHtml).not.toContain('<style');
    expect(allHtml).not.toContain('evil()');
  });

  it('只有 1 个标题或没有顶层标题时单章「正文」，标题保留为 heading 块；书名回退首个 h1 / 文件名', () => {
    const single = parseHtml(
      '<html><head><meta name="author" content="A. Writer"></head><body><h1>My Notes</h1><p>Hello <b>world</b> &amp; friends.</p></body></html>',
      'notes.html',
    );
    expect(single.title).toBe('My Notes');
    expect(single.author).toBe('A. Writer');
    expect(single.language).toBe('en');
    expect(single.description).toBe('由 HTML 文件导入，共 1 章。');
    expect(single.chapters).toHaveLength(1);
    expect(single.chapters[0].title).toBe('正文');
    expect(single.chapters[0].blocks.map((b) => b.type)).toEqual(['heading', 'paragraph']);
    expect(single.chapters[0].blocks[0]).toMatchObject({ type: 'heading', level: 1, text: 'My Notes' });
    expect(single.chapters[0].blocks[1]).toMatchObject({
      text: 'Hello world & friends.',
      html: '<p>Hello <b>world</b> &amp; friends.</p>',
    });

    const noTitle = parseHtml('<p>Just a paragraph with <a href="https://example.com">a link</a>.</p>', 'fallback_name.html');
    expect(noTitle.title).toBe('fallback name');
    expect(noTitle.author).toBe('');
    expect(noTitle.chapters.map((c) => c.title)).toEqual(['正文']);
    expect(noTitle.chapters[0].blocks[0].html).toContain('href="https://example.com"');
  });

  it('首个标题前的内容作为「前言」章；嵌套较深的 h2 不参与切章而作为章内 heading', () => {
    const withPreface = parseHtml('<p>写在前面的话。</p><h1>甲</h1><p>甲的内容。</p><h1>乙</h1><p>乙的内容。</p>', 'x.html');
    expect(withPreface.chapters.map((c) => c.title)).toEqual(['前言', '甲', '乙']);
    expect(withPreface.chapters[0].blocks.map((b) => b.text)).toEqual(['写在前面的话。']);

    const nested = parseHtml(
      '<title>嵌套</title><body><main><h1>第一章</h1><p>开头。</p><section><h2>小节</h2><p>小节内容。</p></section><h1>第二章</h1><p>结尾。</p></main></body>',
      'nested.html',
    );
    expect(nested.chapters.map((c) => c.title)).toEqual(['第一章', '第二章']);
    expect(nested.chapters[0].blocks.map((b) => b.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(nested.chapters[0].blocks[1]).toMatchObject({ type: 'heading', level: 2, text: '小节' });
    expect(nested.chapters[1].blocks.map((b) => b.text)).toEqual(['结尾。']);
  });

  it('空文件 / 无正文 / 仅远程图片时抛出可读中文错误', () => {
    expect(() => parseHtml('   \n', 'empty.html')).toThrow('未能解析该 HTML：文件内容为空');
    expect(() => parseHtml('<html><body><script>only()</script><nav>menu</nav><style>.x{}</style></body></html>')).toThrow(
      '未能解析该 HTML：未找到正文内容',
    );
    expect(() => parseHtml('<html><body><img src="https://tracker.example/a.png"></body></html>')).toThrow(
      '未能解析该 HTML：未找到正文内容',
    );
  });

  it('parseBookFile 解析 .html / .htm 文件并生成完整 Book', async () => {
    const book = await parseBookFile(
      makeFile([HTML_DOC], 'tide.htm', 'text/html'),
    );
    expect(book.id).toMatch(/^[0-9a-f-]{20,}$/i);
    expect(book.format).toBe('html');
    expect(book.title).toBe('潮声集 - 示例');
    expect(book.author).toBe('林知远');
    expect(book.chapters).toHaveLength(2);
    expect(book.coverStyle).toBeGreaterThanOrEqual(0);
    expect(book.coverStyle).toBeLessThanOrEqual(7);
    expect(book.addedAt).toBeGreaterThan(0);
    expect(book.totalWords).toBe(book.chapters.reduce((sum, c) => sum + c.wordCount, 0));
  });
});

// ---------------------------------------------------------------------------
// FB2
// ---------------------------------------------------------------------------

const FB2_SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <genre>prose_classic</genre>
      <author><first-name>林</first-name><last-name>澜</last-name></author>
      <book-title>灯塔来信</book-title>
      <annotation><p>一部关于海与灯的中篇小说。</p><p>附插图版。</p></annotation>
      <lang>zh-CN</lang>
    </title-info>
  </description>
  <body>
    <title><p>正文</p></title>
    <section>
      <title><p>第一章 潮声</p><empty-line/><p>夜里的信</p></title>
      <epigraph><p>海把话藏在潮声里。</p></epigraph>
      <p>夜晚的潮水漫过石阶，<emphasis>很轻</emphasis>，也很<strong>坚定</strong>。</p>
      <p>他说：&quot;A &amp; B &lt; C&quot; 不是标签。</p>
      <empty-line/>
      <subtitle>小节一</subtitle>
      <p>第二段文字。</p>
      <poem>
        <title><p>夜航</p></title>
        <stanza><v>纸是岸，</v><v>笔是桨。</v></stanza>
        <text-author>佚名</text-author>
      </poem>
      <cite><p>引文第一句。</p><p>引文第二句。</p></cite>
      <section>
        <title><p>嵌套小节</p></title>
        <p>嵌套段落。</p>
      </section>
      <image l:href="#cover.jpg"/>
    </section>
    <section>
      <title><p>第二章 归航</p></title>
      <p>她找到了那封信。</p>
    </section>
  </body>
  <body name="notes">
    <section><title><p>注释</p></title><p>注释内容不应出现。</p></section>
  </body>
  <binary id="cover.jpg" content-type="image/jpeg">AAAA</binary>
</FictionBook>`;

describe('FB2 解析', () => {
  it('解析书名 / 作者 / 注释简介 / 语言，按顶层 section 成章并扁平化嵌套 section', () => {
    const parsed = parseFb2(FB2_SAMPLE, 'letters.fb2');
    expect(parsed.title).toBe('灯塔来信');
    expect(parsed.author).toBe('林 澜');
    expect(parsed.description).toBe('一部关于海与灯的中篇小说。 附插图版。');
    expect(parsed.language).toBe('zh');
    expect(parsed.format).toBe('fb2');
    expect(parsed.sourceFileName).toBe('letters.fb2');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第一章 潮声 夜里的信', '第二章 归航']);

    const ch1 = parsed.chapters[0];
    expect(ch1.blocks.map((b) => b.type)).toEqual([
      'quote',
      'paragraph',
      'paragraph',
      'heading',
      'paragraph',
      'heading',
      'quote',
      'paragraph',
      'quote',
      'heading',
      'paragraph',
    ]);
    expect(ch1.blocks[0].text).toBe('海把话藏在潮声里。');
    expect(ch1.blocks[1].text).toBe('夜晚的潮水漫过石阶，很轻，也很坚定。');
    expect(ch1.blocks[1].html).toContain('<em>很轻</em>');
    expect(ch1.blocks[1].html).toContain('<strong>坚定</strong>');
    expect(ch1.blocks[2].text).toBe('他说："A & B < C" 不是标签。');
    expect(ch1.blocks[2].html).toContain('&amp;');
    expect(ch1.blocks[2].html).toContain('&lt;');
    expect(ch1.blocks[2].html).not.toContain('<C');
    expect(ch1.blocks[3]).toMatchObject({ type: 'heading', level: 3, text: '小节一' });
    expect(ch1.blocks[4].text).toBe('第二段文字。');
    expect(ch1.blocks[5]).toMatchObject({ type: 'heading', level: 3, text: '夜航' });
    expect(ch1.blocks[6].text).toBe('纸是岸， 笔是桨。');
    expect(ch1.blocks[6].html).toContain('纸是岸，<br');
    expect(ch1.blocks[7].text).toBe('佚名');
    expect(ch1.blocks[8].text).toBe('引文第一句。 引文第二句。');
    expect(ch1.blocks[9]).toMatchObject({ type: 'heading', level: 2, text: '嵌套小节' });
    expect(ch1.blocks[10].text).toBe('嵌套段落。');
    expectSequentialBlocks(ch1.blocks, ch1.wordCount);

    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual(['她找到了那封信。']);
    expectSequentialBlocks(parsed.chapters[1].blocks, parsed.chapters[1].wordCount);
    expect(parsed.totalWords).toBe(ch1.wordCount + parsed.chapters[1].wordCount);

    const allText = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.text)).join('\n');
    const allHtml = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.html)).join('\n');
    expect(allText).not.toContain('注释内容不应出现');
    expect(allText).not.toContain('正文');
    expect(allHtml).not.toContain('cover.jpg');
    expect(allText).not.toContain('empty-line');
  });

  it('多 stanza 的诗各自成 quote；缺少书名 / 章节标题 / 语言时回退文件名、「第 N 章」与 detectLanguage', () => {
    const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description><title-info><lang>en</lang></title-info></description>
  <body>
    <section>
      <poem><stanza><v>First line</v><v>Second line</v></stanza><stanza><v>Third line</v></stanza></poem>
    </section>
    <section><p>An untitled section with enough English words to detect the language.</p></section>
  </body>
</FictionBook>`;
    const parsed = parseFb2(fb2, 'anonymous_book.fb2');
    expect(parsed.title).toBe('anonymous book');
    expect(parsed.author).toBe('');
    expect(parsed.language).toBe('en');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['第 1 章', '第 2 章']);
    expect(parsed.chapters[0].blocks.map((b) => b.type)).toEqual(['quote', 'quote']);
    expect(parsed.chapters[0].blocks[0].text).toBe('First line Second line');
    expect(parsed.chapters[0].blocks[1].text).toBe('Third line');
    expect(parsed.chapters[1].blocks.map((b) => b.text)).toEqual([
      'An untitled section with enough English words to detect the language.',
    ]);
  });

  it('错误处理：空文件 / XML 错误 / 非 FictionBook / 无正文', () => {
    expect(() => parseFb2('   ', 'a.fb2')).toThrow('未能解析该 FB2：文件内容为空');
    expect(() => parseFb2('<FictionBook><body><section><p>未闭合', 'bad.fb2')).toThrow('未能解析该 FB2：XML 格式错误');
    expect(() => parseFb2('<html><body><p>not fb2</p></body></html>', 'x.fb2')).toThrow(
      '未能解析该 FB2：不是有效的 FictionBook 文件',
    );
    expect(() =>
      parseFb2(
        '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><body><section><title><p>只有标题</p></title><empty-line/></section></body></FictionBook>',
        'empty.fb2',
      ),
    ).toThrow('未能解析该 FB2：未找到正文内容');
  });

  it('parseBookFile 解析 .fb2 文件并生成完整 Book', async () => {
    const book = await parseBookFile(makeFile([FB2_SAMPLE], 'letters.fb2', 'application/x-fictionbook+xml'));
    expect(book.format).toBe('fb2');
    expect(book.title).toBe('灯塔来信');
    expect(book.author).toBe('林 澜');
    expect(book.chapters).toHaveLength(2);
    expect(book.totalWords).toBeGreaterThan(0);
    expect(book.coverUrl).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// CBZ
// ---------------------------------------------------------------------------

async function buildCbz(files: Record<string, Uint8Array | string>, compression: 'STORE' | 'DEFLATE' = 'DEFLATE'): Promise<ArrayBuffer> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) zip.file(path, content);
  return zip.generateAsync({ type: 'arraybuffer', compression });
}

function pngWithMarker(marker: number): Uint8Array {
  return new Uint8Array([...PNG_BYTES, marker]);
}

function dataUrlOf(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
}

describe('CBZ 解析', () => {
  it('按自然顺序排列页面，过滤隐藏 / 非图片文件，每页一章并生成封面与元数据', async () => {
    const buffer = await buildCbz({
      'comic/p10.png': pngWithMarker(10),
      'comic/p2.png': pngWithMarker(2),
      'comic/p1.png': pngWithMarker(1),
      'comic/p3.jpeg': pngWithMarker(3),
      'comic/p4.gif': pngWithMarker(4),
      'comic/p11.jpg': pngWithMarker(11),
      'comic/p5.webp': pngWithMarker(5),
      '__MACOSX/comic/p1.png': pngWithMarker(99),
      'comic/.hidden.png': pngWithMarker(98),
      'comic/._p2.png': pngWithMarker(97),
      'comic/notes.txt': 'not an image',
    });
    const parsed = await parseCbzData(buffer, 'my_comic.cbz');

    expect(parsed.title).toBe('my comic');
    expect(parsed.author).toBe('');
    expect(parsed.description).toBe('CBZ 漫画，共 7 页');
    expect(parsed.language).toBe('zh');
    expect(parsed.format).toBe('cbz');
    expect(parsed.totalWords).toBe(0);
    expect(parsed.sourceFileName).toBe('my_comic.cbz');
    expect(parsed.coverStyle).toBeUndefined();

    const expectedPages: Array<[string, string, number]> = [
      ['image/png', 'png', 1],
      ['image/png', 'png', 2],
      ['image/jpeg', 'jpeg', 3],
      ['image/gif', 'gif', 4],
      ['image/webp', 'webp', 5],
      ['image/png', 'png', 10],
      ['image/jpeg', 'jpg', 11],
    ];
    expect(parsed.chapters).toHaveLength(7);
    parsed.chapters.forEach((chapter, index) => {
      const [mime, , marker] = expectedPages[index];
      const page = index + 1;
      const url = dataUrlOf(mime, pngWithMarker(marker));
      expect(chapter.id).toBe(`ch-${page}`);
      expect(chapter.title).toBe(`第 ${page} 页`);
      expect(chapter.wordCount).toBe(0);
      expect(chapter.blocks).toHaveLength(1);
      expect(chapter.blocks[0]).toEqual({
        id: 0,
        type: 'image',
        html: `<img src="${url}" alt="第 ${page} 页" />`,
        text: '',
        words: 0,
        wordStart: 0,
        wordEnd: 0,
      });
    });
    expect(parsed.coverUrl).toBe(dataUrlOf('image/png', pngWithMarker(1)));
    // 被忽略的文件不会混入任何页面
    const allHtml = parsed.chapters.map((c) => c.blocks[0].html).join('\n');
    expect(allHtml).not.toContain(dataUrlOf('image/png', pngWithMarker(99)));
    expect(allHtml).not.toContain(dataUrlOf('image/png', pngWithMarker(98)));
    expect(allHtml).not.toContain(dataUrlOf('image/png', pngWithMarker(97)));
  });

  it('parseBookFile 解析 .cbz 并生成完整 Book（封面为第一页）', async () => {
    const buffer = await buildCbz({
      'page2.png': pngWithMarker(2),
      'page10.png': pngWithMarker(10),
      'page1.png': pngWithMarker(1),
    });
    const book = await parseBookFile(makeFile([buffer], 'manga.cbz', 'application/vnd.comicbook+zip'));
    expect(book.id).toMatch(/^[0-9a-f-]{20,}$/i);
    expect(book.format).toBe('cbz');
    expect(book.title).toBe('manga');
    expect(book.author).toBe('');
    expect(book.description).toBe('CBZ 漫画，共 3 页');
    expect(book.language).toBe('zh');
    expect(book.totalWords).toBe(0);
    expect(book.coverUrl).toBe(dataUrlOf('image/png', pngWithMarker(1)));
    expect(book.chapters.map((c) => c.title)).toEqual(['第 1 页', '第 2 页', '第 3 页']);
    expect(book.coverStyle).toBeGreaterThanOrEqual(0);
    expect(book.coverStyle).toBeLessThanOrEqual(7);
    expect(book.addedAt).toBeGreaterThan(0);
  });

  it('没有图片 / 无效压缩包 / 空文件时抛出可读中文错误', async () => {
    const noImages = await buildCbz({ 'readme.txt': 'text', '__MACOSX/.hidden.png': pngWithMarker(1), 'cover.bmp': 'x' });
    await expect(parseCbzData(noImages, 'empty.cbz')).rejects.toThrow('未能解析该 CBZ：未找到图片页面');
    await expect(parseCbzData(new Uint8Array([1, 2, 3, 4]), 'bad.cbz')).rejects.toThrow(
      '未能解析该 CBZ：不是有效的 CBZ 压缩包',
    );
    await expect(parseCbzData(new ArrayBuffer(0), 'zero.cbz')).rejects.toThrow('未能解析该 CBZ：文件内容为空');
  });

  it('页数上限 200 页与图片总大小上限 80 MB', async () => {
    expect(CBZ_MAX_PAGES).toBe(200);
    expect(CBZ_MAX_TOTAL_BYTES).toBe(80 * 1024 * 1024);

    const tooMany: Record<string, Uint8Array> = {};
    for (let i = 1; i <= 201; i += 1) tooMany[`p${i}.png`] = new Uint8Array([i % 251, 1, 2, 3]);
    await expect(parseCbzData(await buildCbz(tooMany), 'long.cbz')).rejects.toThrow(
      '未能解析该 CBZ：图片页数超过上限（最多 200 页）',
    );

    const huge = new Uint8Array(CBZ_MAX_TOTAL_BYTES + 1);
    const hugeZip = await buildCbz({ 'huge.png': huge }, 'STORE');
    await expect(parseCbzData(hugeZip, 'huge.cbz')).rejects.toThrow('未能解析该 CBZ：图片总大小超过上限（最多 80 MB）');
  });
});
