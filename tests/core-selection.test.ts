import { describe, expect, it } from 'vitest';
import type { SelectionAnnotation } from '../src/types';
import {
  SELECTION_CONTEXT_CHARS,
  buildSelectionDraft,
  normalizeSelectionAnnotation,
  normalizeSelectionRanges,
  patchSelectionAnnotation,
  rangesForBlock,
  selectionFieldKey,
} from '../src/lib/selection';
import {
  applySelectionMarks,
  clearSelectionMarks,
  extractSelectionDraft,
  findSelectionMark,
  getSourceText,
  getSourceTextNodes,
  sliceFromDomBlocks,
  sourceOffsetAtPoint,
} from '../src/components/reader/selectionDom';

function makeAnn(id: string, overrides: Partial<SelectionAnnotation> = {}): SelectionAnnotation {
  return {
    id,
    bookId: 'book-1',
    chapterIndex: 0,
    ranges: [{ blockId: 0, start: 0, end: 5 }],
    quote: 'Hello',
    contextBefore: '',
    contextAfter: '',
    color: 'yellow',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('selection · 纯函数（偏移裁剪 / quote / context / 补丁）', () => {
  it('selectionFieldKey 对同一书/章/范围/文本稳定，颜色和笔记不影响去重', () => {
    const first = selectionFieldKey('book', 2, [{ blockId: 3, start: 4, end: 8 }], '  hello  ');
    const second = selectionFieldKey('book', 2, [{ blockId: 3, start: 4, end: 8 }], 'hello');
    expect(first).toBe(second);
    expect(selectionFieldKey('book', 2, [{ blockId: 3, start: 5, end: 8 }], 'hello')).not.toBe(first);
  });
  it('normalizeSelectionRanges 排序、合并、裁剪并去掉首尾空白', () => {
    const texts = { 0: '  first block  ', 1: 'second' };
    const ranges = normalizeSelectionRanges(
      [
        { blockId: 1, start: -5, end: 99 },
        { blockId: 0, start: 0, end: 15 },
        { blockId: 0, start: 2, end: 8 },
        { blockId: 9, start: 0, end: 3 },
        { blockId: 1, start: 4, end: 2 },
      ],
      texts,
    );
    // 只裁掉整个选区最前与最后的空白：block 0 末尾空白属于选区内部，保留
    expect(ranges).toEqual([
      { blockId: 0, start: 2, end: 15 },
      { blockId: 1, start: 0, end: 6 },
    ]);
  });

  it('纯空白选区返回 null；中间块的纯空白片段被丢弃', () => {
    expect(normalizeSelectionRanges([{ blockId: 0, start: 0, end: 6 }], { 0: '      ' })).toEqual([]);
    expect(buildSelectionDraft([{ blockId: 0, start: 0, end: 5 }], { 0: '     ' })).toBeNull();
    const draft = buildSelectionDraft(
      [
        { blockId: 0, start: 0, end: 5 },
        { blockId: 1, start: 0, end: 3 },
        { blockId: 2, start: 0, end: 4 },
      ],
      { 0: 'alpha', 1: '   ', 2: 'beta' },
    );
    expect(draft).toEqual({
      ranges: [
        { blockId: 0, start: 0, end: 5 },
        { blockId: 2, start: 0, end: 4 },
      ],
      quote: 'alpha\nbeta',
      contextBefore: '',
      contextAfter: '',
    });
  });

  it('buildSelectionDraft 生成跨块 quote 与最多 48 字符的前后文（空白折叠）', () => {
    const before = `${'前'.repeat(60)}，`;
    const after = `。${'后'.repeat(60)}`;
    const blockA = `${before}【引用一`;
    const blockB = `引用二】${after}`;
    const draft = buildSelectionDraft(
      [
        { blockId: 0, start: before.length, end: blockA.length },
        { blockId: 1, start: 0, end: '引用二】'.length },
      ],
      { 0: blockA, 1: blockB },
    );
    expect(draft).not.toBeNull();
    expect(draft!.quote).toBe('【引用一\n引用二】');
    expect(draft!.ranges).toEqual([
      { blockId: 0, start: before.length, end: blockA.length },
      { blockId: 1, start: 0, end: 4 },
    ]);
    expect(draft!.contextBefore.length).toBeLessThanOrEqual(SELECTION_CONTEXT_CHARS);
    expect(draft!.contextBefore.endsWith('，')).toBe(true);
    expect(draft!.contextBefore.startsWith(' ', 0)).toBe(false);
    expect(draft!.contextAfter).toBe(`。${'后'.repeat(SELECTION_CONTEXT_CHARS - 1)}`);
    expect(buildSelectionDraft([{ blockId: 0, start: 0, end: 0 }], { 0: blockA })).toBeNull();
  });

  it('patchSelectionAnnotation 修改颜色 / 笔记（空笔记删除字段）且不修改原对象', () => {
    const prev = makeAnn('a1', { note: '旧笔记', color: 'yellow' });
    const recolored = patchSelectionAnnotation(prev, { color: 'blue' }, 2000);
    expect(recolored).toMatchObject({ id: 'a1', color: 'blue', note: '旧笔记', updatedAt: 2000 });
    expect(prev.color).toBe('yellow');
    expect(prev.updatedAt).toBe(1000);
    expect(recolored.ranges).not.toBe(prev.ranges);
    const rewrote = patchSelectionAnnotation(recolored, { note: '  新笔记  ' }, 3000);
    expect(rewrote.note).toBe('新笔记');
    expect(rewrote.updatedAt).toBe(3000);
    const removed = patchSelectionAnnotation(rewrote, { note: '   ' }, 4000);
    expect('note' in removed).toBe(false);
    expect(patchSelectionAnnotation(prev, { color: 'invalid' as never }, 5000).color).toBe('yellow');
  });

  it('normalizeSelectionAnnotation 宽松解析（排序、颜色回退、丢弃非法 range）', () => {
    const normalized = normalizeSelectionAnnotation(
      {
        id: ' s1 ',
        bookId: 'book-1',
        chapterIndex: 2.9,
        ranges: [
          { blockId: 2, start: 10, end: 14 },
          { blockId: 'x', start: 0, end: 3 },
          { blockId: 1, start: 3, end: 3 },
          { blockId: 0, start: 1, end: 4 },
        ],
        quote: 'quote',
        color: 'neon',
        note: '   ',
        createdAt: 'bad',
        updatedAt: 123,
      },
      999,
    );
    expect(normalized).toMatchObject({
      id: 's1',
      chapterIndex: 2,
      quote: 'quote',
      color: 'yellow',
      createdAt: 999,
      updatedAt: 123,
    });
    expect(normalized!.ranges).toEqual([
      { blockId: 0, start: 1, end: 4 },
      { blockId: 2, start: 10, end: 14 },
    ]);
    expect('note' in normalized!).toBe(false);
    expect(normalizeSelectionAnnotation(null)).toBeNull();
    expect(normalizeSelectionAnnotation({ id: 'x', bookId: 'b', chapterIndex: -1, ranges: [] })).toBeNull();
    expect(normalizeSelectionAnnotation({ id: 'x', bookId: 'b', chapterIndex: 0, ranges: [{ blockId: 0, start: 2, end: 2 }] })).toBeNull();
  });

  it('rangesForBlock 仅返回对应块并裁剪到文本长度', () => {
    const ann = makeAnn('a', {
      ranges: [
        { blockId: 0, start: 1, end: 20 },
        { blockId: 1, start: 2, end: 5 },
        { blockId: 1, start: 5, end: 9 },
      ],
    });
    expect(rangesForBlock(ann, 0, 10)).toEqual([{ blockId: 0, start: 1, end: 10 }]);
    expect(rangesForBlock(ann, 1, 20)).toEqual([
      { blockId: 1, start: 2, end: 5 },
      { blockId: 1, start: 5, end: 9 },
    ]);
    expect(rangesForBlock(ann, 2, 20)).toEqual([]);
  });
});

const BLOCK_HTML = `<div data-selection-test>
  <div data-source-block data-block-id="0"><div class="reader-prose"><p id="p0">Hello <em>beautiful</em> world <ruby class="word-lens" data-word="world">world<rt>世界</rt></ruby> again.</p></div></div>
  <div data-source-block data-block-id="1"><div class="reader-prose"><p id="p1">第二段：<strong>夜晚</strong>的潮水漫过石阶。</p></div></div>
  <div data-source-block data-block-id="2"><div class="reader-prose"><p id="p2">  spaced text  </p></div></div>
</div>`;

function mountHtml(): { root: HTMLElement; container: HTMLElement } {
  const root = document.createElement('div');
  root.innerHTML = BLOCK_HTML;
  document.body.appendChild(root);
  const container = root.querySelector<HTMLElement>('[data-selection-test]')!;
  return { root, container };
}

function findTextNode(root: Node, needle: string, occurrence = 0): Text {
  const walker = document.createTreeWalker(root, 4);
  let found = 0;
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const idx = text.data.indexOf(needle);
    if (idx !== -1) {
      if (found === occurrence) return text;
      found += 1;
    }
    node = walker.nextNode();
  }
  throw new Error(`text not found: ${needle}`);
}

describe('selection · DOM 偏移与提取（忽略 ruby rt、跨节点、跨块、边界）', () => {
  it('getSourceText 忽略 ruby 的 rt 注释，源文本与 DOM 文本节点拼接一致', () => {
    const { root, container } = mountHtml();
    const p0 = root.querySelector<HTMLElement>('#p0')!;
    expect(getSourceText(p0)).toBe('Hello beautiful world world again.');
    expect(getSourceText(p0)).not.toContain('世界');
    expect(getSourceTextNodes(p0).length).toBeGreaterThanOrEqual(4);
    expect(getSourceText(container.querySelector<HTMLElement>('#p1')!)).toBe('第二段：夜晚的潮水漫过石阶。');
    root.remove();
  });

  it('sourceOffsetAtPoint：文本节点 / 元素边界 / 块外 / rt 内', () => {
    const { root } = mountHtml();
    const p0 = root.querySelector<HTMLElement>('#p0')!;
    const text = p0.firstChild as Text; // "Hello "
    expect(sourceOffsetAtPoint(p0, text, 3)).toBe(3);
    expect(sourceOffsetAtPoint(p0, text, 999)).toBe(6); // 裁剪到节点长度
    expect(sourceOffsetAtPoint(p0, p0, 0)).toBe(0);
    expect(sourceOffsetAtPoint(p0, p0, 1)).toBe(6); // 跳过 "Hello "
    const rt = p0.querySelector('rt')!.firstChild as Text;
    expect(sourceOffsetAtPoint(p0, rt, 1)).toBe(27); // rt 位于 ruby 基字（22..27）之后，本身不计长度
    expect(sourceOffsetAtPoint(p0, p0, p0.childNodes.length)).toBe(getSourceText(p0).length);
    const p1 = root.querySelector<HTMLElement>('#p1')!;
    expect(sourceOffsetAtPoint(p0, p1.firstChild as Text, 2)).toBe(getSourceText(p0).length); // 位于块后
    root.remove();
  });

  it('extractSelectionDraft：跨内联元素与 ruby（rt 不计入偏移）精确选区', () => {
    const { root, container } = mountHtml();
    const p0 = root.querySelector<HTMLElement>('#p0')!;
    const emText = p0.querySelector('em')!.firstChild as Text; // beautiful
    const rubyBase = p0.querySelector('ruby')!.firstChild as Text; // world (ruby 基字，22..27)
    const afterRuby = p0.querySelector('ruby')!.nextSibling as Text; // " again."（27..34）
    const range = document.createRange();
    range.setStart(emText, 0);
    range.setEnd(afterRuby, 6); // "beautiful world world again"
    const source = getSourceText(p0);
    const draft = extractSelectionDraft(container, range, [{ id: 0 }, { id: 1 }]);
    expect(draft).not.toBeNull();
    expect(draft!.ranges).toEqual([{ blockId: 0, start: 6, end: 33 }]);
    expect(draft!.quote).toBe(source.slice(6, 33));
    expect(draft!.quote).toBe('beautiful world world again');
    expect(draft!.quote).not.toContain('世界');
    expect(draft!.contextBefore).toBe('Hello');
    expect(draft!.contextAfter).toBe('.');
    root.remove();
  });

  it('extractSelectionDraft：从 ruby 基字内部开始、到下一文本节点结束', () => {
    const { root, container } = mountHtml();
    const p0 = root.querySelector<HTMLElement>('#p0')!;
    const rubyBase = p0.querySelector('ruby')!.firstChild as Text;
    const afterRuby = p0.querySelector('ruby')!.nextSibling as Text;
    const range = document.createRange();
    range.setStart(rubyBase, 3);
    range.setEnd(afterRuby, 4);
    const source = getSourceText(p0);
    expect(source.slice(22, 27)).toBe('world');
    const draft = extractSelectionDraft(container, range, [{ id: 0 }]);
    expect(draft!.ranges).toEqual([{ blockId: 0, start: 25, end: 31 }]);
    expect(draft!.quote).toBe('ld aga');
    root.remove();
  });

  it('extractSelectionDraft：跨多个块（元素起点边界），块间以换行连接', () => {
    const { root, container } = mountHtml();
    const prose0 = root.querySelector<HTMLElement>('[data-block-id="0"] .reader-prose')!;
    const p1 = root.querySelector<HTMLElement>('#p1')!;
    const p1Strong = p1.querySelector('strong')!.firstChild as Text; // 夜晚
    const range = document.createRange();
    range.setStart(prose0, 0);
    range.setEnd(p1Strong, 1); // 到 "夜"
    const s0 = getSourceText(prose0);
    const draft = extractSelectionDraft(container, range, [{ id: 0 }, { id: 1 }]);
    expect(draft).not.toBeNull();
    expect(draft!.ranges).toEqual([
      { blockId: 0, start: 0, end: s0.length },
      { blockId: 1, start: 0, end: 5 },
    ]);
    expect(draft!.quote).toBe(`${s0}\n第二段：夜`);
    expect(draft!.contextAfter).toBe('晚的潮水漫过石阶。');
    root.remove();
  });

  it('extractSelectionDraft：首尾空白被裁剪且偏移随之调整；折叠选区返回 null', () => {
    const { root, container } = mountHtml();
    const p2 = root.querySelector<HTMLElement>('#p2')!;
    const text = p2.firstChild as Text; // "  spaced text  "
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, text.data.length);
    const draft = extractSelectionDraft(container, range, [{ id: 2 }]);
    expect(draft).toEqual({
      ranges: [{ blockId: 2, start: 2, end: 13 }],
      quote: 'spaced text',
      contextBefore: '',
      contextAfter: '',
    });
    const collapsed = document.createRange();
    collapsed.setStart(text, 3);
    collapsed.collapse(true);
    expect(extractSelectionDraft(container, collapsed, [{ id: 2 }])).toBeNull();
    const outside = document.createRange();
    outside.selectNodeContents(root.querySelector('#p1')!);
    expect(extractSelectionDraft(container, outside, [{ id: 2 }])).toBeNull();
    root.remove();
  });
});

describe('selection · 标记渲染（安全包装 / 重叠 / 重排后保持 / 文字不变）', () => {
  const RENDER_HTML = `<div class="reader-prose" id="prose"><p>Hello <em>beautiful</em> world <ruby class="word-lens" data-word="world">world<rt>世界</rt></ruby> again.</p></div>`;

  function mountProse(): HTMLElement {
    const host = document.createElement('div');
    host.innerHTML = RENDER_HTML;
    document.body.appendChild(host);
    return host.querySelector<HTMLElement>('#prose')!;
  }

  it('applySelectionMarks 按文本节点切段包装 mark；不改变文字、不包 rt、不注入 HTML', () => {
    const prose = mountProse();
    const before = getSourceText(prose);
    const ann = makeAnn('a1', {
      ranges: [{ blockId: 0, start: 6, end: 21 }],
      quote: 'beautiful world',
      color: 'green',
      note: '<img src=x onerror=alert(1)>',
    });
    applySelectionMarks(prose, 0, [ann]);
    expect(getSourceText(prose)).toBe(before);
    // DOM textContent 仍包含原有 rt 注释文字，标记不改变任何文字
    expect(prose.textContent).toBe('Hello beautiful world world世界 again.');
    const marks = Array.from(prose.querySelectorAll<HTMLElement>('mark.selection-mark'));
    expect(marks.length).toBe(2); // "beautiful"（em 内）与 " world"（em 后文本节点）
    expect(marks.map((m) => m.textContent).join('')).toBe('beautiful world');
    for (const mark of marks) {
      expect(mark.getAttribute('data-color')).toBe('green');
      expect(mark.getAttribute('data-selection-id')).toBe('a1');
      expect(mark.getAttribute('data-has-note')).toBe('1');
    }
    // 点击定位：从 mark 的子文本向上找到 mark
    const child = marks[0].firstChild!;
    expect(findSelectionMark(child)).toBe(marks[0]);
    // 只有文字节点与 mark，不产生脚本/图片等元素
    expect(prose.querySelectorAll('script, img, iframe').length).toBe(0);
    expect(prose.querySelector('rt')!.textContent).toBe('世界');
    expect(prose.querySelectorAll('rt mark').length).toBe(0);
    prose.remove();
  });

  it('多个相交/重叠选区按边界合并为同一 mark，data-selection-ids 记录全部并取较新颜色', () => {
    const prose = mountProse();
    const before = getSourceText(prose);
    const older = makeAnn('older', { ranges: [{ blockId: 0, start: 0, end: 10 }], color: 'yellow', updatedAt: 1000 });
    const newer = makeAnn('newer', { ranges: [{ blockId: 0, start: 6, end: 16 }], color: 'blue', updatedAt: 2000 });
    applySelectionMarks(prose, 0, [older, newer]);
    expect(getSourceText(prose)).toBe(before);
    const marks = Array.from(prose.querySelectorAll<HTMLElement>('mark.selection-mark'));
    expect(marks.map((m) => m.textContent).join('')).toBe('Hello beautiful ');
    const overlap = marks.find((m) => (m.getAttribute('data-selection-ids') || '').includes('older') && (m.getAttribute('data-selection-ids') || '').includes('newer'));
    expect(overlap).toBeDefined();
    expect(overlap!.getAttribute('data-selection-id')).toBe('newer');
    expect(overlap!.getAttribute('data-color')).toBe('blue');
    expect(overlap!.textContent).toBe('beau');
    const onlyOlder = marks.find((m) => m.getAttribute('data-selection-id') === 'older' && m.getAttribute('data-selection-ids') === 'older');
    expect(onlyOlder?.textContent).toBe('Hello ');
    prose.remove();
  });

  it('重复渲染（重整 innerHTML / 新标记替换旧标记）后偏移与样式保持；清空标注后还原纯文本', () => {
    const prose = mountProse();
    const before = getSourceText(prose);
    const ann = makeAnn('a1', { ranges: [{ blockId: 0, start: 6, end: 15 }], color: 'pink' });
    applySelectionMarks(prose, 0, [ann]);
    expect(prose.querySelectorAll('mark.selection-mark').length).toBeGreaterThan(0);
    // 再次调用（相当于更新标注/主题切换后重新套用）
    applySelectionMarks(prose, 0, [ann]);
    expect(getSourceText(prose)).toBe(before);
    expect(Array.from(prose.querySelectorAll('mark.selection-mark')).map((m) => m.textContent).join('')).toBe('beautiful');
    // 模拟 React 重置 innerHTML（例如切换单词透镜）后重新套用
    prose.innerHTML = `<p>Hello <em>beautiful</em> world <ruby class="word-lens" data-word="world">world<rt>世界</rt></ruby> again.</p>`;
    expect(prose.querySelectorAll('mark.selection-mark').length).toBe(0);
    applySelectionMarks(prose, 0, [ann]);
    expect(getSourceText(prose)).toBe(before);
    expect(Array.from(prose.querySelectorAll('mark.selection-mark')).map((m) => m.textContent).join('')).toBe('beautiful');
    // 清空
    applySelectionMarks(prose, 0, []);
    expect(prose.querySelectorAll('mark.selection-mark').length).toBe(0);
    expect(getSourceText(prose)).toBe(before);
    prose.remove();
  });

  it('clearSelectionMarks 与 sliceFromDomBlocks（重新编辑时校验锚点）', () => {
    const { root, container } = mountHtml();
    const prose = root.querySelector<HTMLElement>('[data-block-id="0"] .reader-prose')!;
    const before = getSourceText(prose);
    applySelectionMarks(prose, 0, [makeAnn('a1', { ranges: [{ blockId: 0, start: 0, end: 5 }] })]);
    expect(prose.querySelectorAll('mark.selection-mark').length).toBe(1);
    clearSelectionMarks(prose);
    expect(prose.querySelectorAll('mark.selection-mark').length).toBe(0);
    expect(getSourceText(prose)).toBe(before);
    expect(
      sliceFromDomBlocks(container, [
        { blockId: 0, start: 6, end: 15 },
        { blockId: 1, start: 0, end: 4 },
      ]),
    ).toBe('beautiful\n第二段：');
    root.remove();
  });
});
