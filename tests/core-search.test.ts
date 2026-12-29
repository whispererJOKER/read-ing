import { describe, expect, it } from 'vitest';
import type { Chapter } from '../src/types';
import { searchBook } from '../src/lib/search';
import { countWords } from '../src/lib/words';

function makeChapter(index: number, title: string, texts: string[]): Chapter {
  let cursor = 0;
  const blocks = texts.map((text, id) => {
    const words = countWords(text);
    const block = {
      id,
      type: 'paragraph' as const,
      html: `<p>${text}</p>`,
      text,
      words,
      wordStart: cursor,
      wordEnd: cursor + words,
    };
    cursor += words;
    return block;
  });
  return { id: `ch-${index + 1}`, title, blocks, wordCount: cursor };
}

const BOOK: Chapter[] = [
  makeChapter(0, '第一章 清晨', ['雨落在码头上，灯笼还亮着。', 'The Lantern glowed in the window.']),
  makeChapter(1, 'Chapter Two', ['Nobody spoke. The lantern flickered once.', 'A second lantern answered from the quay.']),
  makeChapter(2, '第三章', ['最后一章没有那个词。']),
];

describe('searchBook · 基础匹配', () => {
  it('中文子串匹配并按章节 / 块顺序返回', () => {
    const results = searchBook(BOOK, '灯笼');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      chapterIndex: 0,
      chapterTitle: '第一章 清晨',
      blockId: 0,
      matchLength: 2,
    });
    expect(results[0].snippet).toBe('雨落在码头上，灯笼还亮着。');
    expect(results[0].matchStart).toBe(7);
    expect(results[0].snippet.slice(results[0].matchStart, results[0].matchStart + results[0].matchLength)).toBe('灯笼');
  });

  it('英文大小写不敏感，snippet 保留原文大小写', () => {
    const results = searchBook(BOOK, 'LANTERN');
    expect(results.map((r) => [r.chapterIndex, r.blockId])).toEqual([
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
    expect(results.map((r) => r.chapterTitle)).toEqual(['第一章 清晨', 'Chapter Two', 'Chapter Two']);
    for (const r of results) {
      expect(r.matchLength).toBe(7);
      expect(r.snippet.slice(r.matchStart, r.matchStart + r.matchLength).toLowerCase()).toBe('lantern');
    }
    expect(results[0].snippet.slice(results[0].matchStart, results[0].matchStart + 7)).toBe('Lantern');
    expect(results[1].snippet.slice(results[1].matchStart, results[1].matchStart + 7)).toBe('lantern');
    // 小写查询同样命中
    expect(searchBook(BOOK, 'lantern')).toHaveLength(3);
  });

  it('每块只返回首次命中', () => {
    const chapters = [makeChapter(0, '重复', ['abc abc abc', 'ABC'])];
    const results = searchBook(chapters, 'abc');
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ blockId: 0, matchStart: 0, matchLength: 3 });
    expect(results[1]).toMatchObject({ blockId: 1, matchStart: 0, matchLength: 3 });
  });

  it('查询首尾空白被 trim，matchLength 为 trim 后长度', () => {
    const results = searchBook(BOOK, '  lantern  ');
    expect(results).toHaveLength(3);
    for (const r of results) {
      expect(r.matchLength).toBe(7);
      expect(r.snippet.slice(r.matchStart, r.matchStart + r.matchLength).toLowerCase()).toBe('lantern');
    }
  });

  it('空查询、无结果、空书与非法 limit', () => {
    expect(searchBook(BOOK, '')).toEqual([]);
    expect(searchBook(BOOK, '   ')).toEqual([]);
    expect(searchBook(BOOK, '\n\t')).toEqual([]);
    expect(searchBook(BOOK, '不存在的词')).toEqual([]);
    expect(searchBook([], 'lantern')).toEqual([]);
    expect(searchBook([makeChapter(0, '空', [''])], 'a')).toEqual([]);
    expect(searchBook(BOOK, 'lantern', 0)).toEqual([]);
    expect(searchBook(BOOK, 'lantern', -5)).toEqual([]);
  });

  it('limit 限制返回数量（按顺序截断），默认最多 100 条', () => {
    const results = searchBook(BOOK, 'lantern', 2);
    expect(results.map((r) => [r.chapterIndex, r.blockId])).toEqual([
      [0, 1],
      [1, 0],
    ]);
    const many = [makeChapter(0, '多', Array.from({ length: 130 }, (_, i) => `第 ${i} 段包含 needle 关键词`))];
    expect(searchBook(many, 'needle')).toHaveLength(100);
    expect(searchBook(many, 'needle', 5)).toHaveLength(5);
    expect(searchBook(many, 'needle', 5).map((r) => r.blockId)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('searchBook · 字面匹配与正则特殊字符', () => {
  it('正则元字符按字面处理', () => {
    const chapters = [
      makeChapter(0, '特殊字符', [
        '价格是 a.b*c? 美元',
        'axbccc 不应命中',
        '代码 [test](x) 与 C++ 以及 foo\\bar',
        '正则 .* 与 (group) 和 ^start$',
      ]),
    ];
    const dotStar = searchBook(chapters, 'a.b*c?');
    expect(dotStar).toHaveLength(1);
    expect(dotStar[0].blockId).toBe(0);
    expect(dotStar[0].snippet.slice(dotStar[0].matchStart, dotStar[0].matchStart + dotStar[0].matchLength)).toBe(
      'a.b*c?',
    );
    expect(searchBook(chapters, 'axbccc')).toHaveLength(1);

    const brackets = searchBook(chapters, '[test](x)');
    expect(brackets).toHaveLength(1);
    expect(brackets[0].blockId).toBe(2);

    const plus = searchBook(chapters, 'C++');
    expect(plus).toHaveLength(1);
    expect(plus[0].blockId).toBe(2);

    const backslash = searchBook(chapters, 'foo\\bar');
    expect(backslash).toHaveLength(1);

    // '.*' 不应作为通配符匹配所有块，只命中字面包含 '.*' 的块
    const literal = searchBook(chapters, '.*');
    expect(literal).toHaveLength(1);
    expect(literal[0].blockId).toBe(3);

    expect(searchBook(chapters, '(group)')).toHaveLength(1);
    expect(searchBook(chapters, '^start$')).toHaveLength(1);
    // 无效正则表达式也不会抛错
    expect(() => searchBook(chapters, '([unclosed')).not.toThrow();
  });

  it('不跨块匹配', () => {
    const chapters = [makeChapter(0, '跨块', ['hello', 'world'])];
    expect(searchBook(chapters, 'hello world')).toEqual([]);
    expect(searchBook(chapters, 'hello')).toHaveLength(1);
  });
});

describe('searchBook · snippet 截取与索引', () => {
  it('长文本保留匹配前约 24 字符、后约 48 字符，并加省略号', () => {
    const before = '甲'.repeat(40);
    const after = '乙'.repeat(60);
    const target = '目标词';
    const text = `${before}${target}${after}`;
    const results = searchBook([makeChapter(0, '长文', [text])], target);
    expect(results).toHaveLength(1);
    const r = results[0];
    expect(r.matchLength).toBe(3);
    expect(r.matchStart).toBe(1 + 24);
    expect(r.snippet).toBe(`…${'甲'.repeat(24)}${target}${'乙'.repeat(48)}…`);
    expect(r.snippet.length).toBe(1 + 24 + 3 + 48 + 1);
    expect(r.snippet.slice(r.matchStart, r.matchStart + r.matchLength)).toBe(target);
  });

  it('匹配靠近开头时不加前省略号；靠近结尾时不加后省略号', () => {
    const startText = `目标词${'乙'.repeat(80)}`;
    const startHit = searchBook([makeChapter(0, '开头', [startText])], '目标词')[0];
    expect(startHit.snippet).toBe(`${'目标词'}${'乙'.repeat(48)}…`);
    expect(startHit.matchStart).toBe(0);

    const endText = `${'甲'.repeat(80)}目标词`;
    const endHit = searchBook([makeChapter(0, '结尾', [endText])], '目标词')[0];
    expect(endHit.snippet).toBe(`…${'甲'.repeat(24)}目标词`);
    expect(endHit.matchStart).toBe(25);

    const shortText = 'hello world';
    const shortHit = searchBook([makeChapter(0, '短', [shortText])], 'world')[0];
    expect(shortHit.snippet).toBe('hello world');
    expect(shortHit.matchStart).toBe(6);
    expect(shortHit.matchLength).toBe(5);
    expect(shortHit.snippet.slice(shortHit.matchStart, shortHit.matchStart + shortHit.matchLength)).toBe('world');
  });

  it('匹配位置恰好在截断边界时索引仍正确', () => {
    for (const offset of [0, 1, 23, 24, 25, 26, 60, 61]) {
      const text = `${'x'.repeat(offset)}KEY${'y'.repeat(70)}`;
      const r = searchBook([makeChapter(0, '边界', [text])], 'KEY')[0];
      expect(r.snippet.slice(r.matchStart, r.matchStart + r.matchLength), `offset=${offset}`).toBe('KEY');
      expect(r.matchLength).toBe(3);
    }
  });

  it('空文本块被跳过且 blockId / chapterIndex 与原始数据一致', () => {
    const chapters: Chapter[] = [
      makeChapter(0, 'A', ['', 'first key', 'second key']),
      makeChapter(1, 'B', ['']),
      makeChapter(2, 'C', ['third key']),
    ];
    const results = searchBook(chapters, 'key');
    expect(results.map((r) => [r.chapterIndex, r.chapterTitle, r.blockId])).toEqual([
      [0, 'A', 1],
      [0, 'A', 2],
      [2, 'C', 0],
    ]);
  });
});
