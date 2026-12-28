import { describe, expect, it } from 'vitest';
import { getSampleBooks, SAMPLE_BOOK_IDS } from '../src/lib/samples';
import { countWords } from '../src/lib/words';

const books = getSampleBooks();

function chaptersWords(book: (typeof books)[number]): number {
  return book.chapters.reduce((sum, c) => sum + c.wordCount, 0);
}

function blockWords(book: (typeof books)[number]): number {
  return book.chapters.reduce(
    (sum, c) => sum + c.blocks.reduce((s, b) => s + countWords(b.text), 0),
    0,
  );
}

describe('示例书 · 结构与元数据', () => {
  it('共 3 本，id / 标题 / 作者 / 封面样式与契约一致', () => {
    expect(books).toHaveLength(3);
    expect(books.map((b) => b.id)).toEqual([...SAMPLE_BOOK_IDS]);
    expect(books.map((b) => b.title)).toEqual(['慢读的艺术', 'The Lantern Library', '纸上星空']);
    expect(books.map((b) => b.author)).toEqual(['林知远', 'Eleanor Hart', '顾遥']);
    expect(books.map((b) => b.coverStyle)).toEqual([0, 2, 4]);
    expect(books.map((b) => b.language)).toEqual(['zh', 'en', 'zh']);
    for (const book of books) {
      expect(book.format).toBe('sample');
      expect(book.builtin).toBe(true);
      expect(book.description.length).toBeGreaterThan(20);
      expect(book.coverUrl).toBeUndefined();
      expect(book.lastOpenedAt).toBeUndefined();
      expect(book.addedAt).toBeGreaterThan(0);
    }
    // addedAt 依次递减 1 秒，使「最近添加」顺序稳定
    expect(books[0].addedAt).toBeGreaterThan(books[1].addedAt);
    expect(books[1].addedAt).toBeGreaterThan(books[2].addedAt);
  });

  it('每章块 id 连续、wordStart/wordEnd 累计正确、wordCount 与 totalWords 一致', () => {
    for (const book of books) {
      let total = 0;
      book.chapters.forEach((chapter, chapterIndex) => {
        expect(chapter.id).toBe(`ch-${chapterIndex + 1}`);
        expect(chapter.title.length).toBeGreaterThan(0);
        expect(chapter.blocks.length).toBeGreaterThan(0);
        let cursor = 0;
        chapter.blocks.forEach((block, blockIndex) => {
          expect(block.id).toBe(blockIndex);
          expect(block.wordStart).toBe(cursor);
          expect(block.words).toBe(countWords(block.text));
          expect(block.wordEnd).toBe(cursor + block.words);
          expect(block.words).toBeGreaterThan(0);
          expect(block.html.length).toBeGreaterThan(0);
          expect(block.html).not.toMatch(/<script/i);
          cursor = block.wordEnd;
        });
        expect(chapter.wordCount).toBe(cursor);
        total += chapter.wordCount;
      });
      expect(book.totalWords).toBe(total);
      expect(book.totalWords).toBe(blockWords(book));
      expect(book.totalWords).toBe(chaptersWords(book));
    }
  });

  it('getSampleBooks 每次返回全新的深拷贝', () => {
    const first = getSampleBooks();
    const originalTitle = first[0].title;
    const originalText = first[0].chapters[0].blocks[0].text;
    first[0].title = '被修改';
    first[0].chapters[0].blocks[0].text = '被修改';
    first[0].chapters.pop();
    const second = getSampleBooks();
    expect(second[0].title).toBe(originalTitle);
    expect(second[0].chapters[0].blocks[0].text).toBe(originalText);
    expect(second[0].chapters).toHaveLength(6);
  });
});

describe('示例书 · 内容篇幅与质量', () => {
  it('《慢读的艺术》：6 章，合计 6,000–8,000 字，章目正确，段落适合阅读统计', () => {
    const book = books[0];
    expect(book.chapters.map((c) => c.title)).toEqual([
      '把注意力放回句子',
      '阅读的呼吸',
      '笔记不是抄写',
      '重读的勇气',
      '在碎片时代读完一本书',
      '慢读者的日常',
    ]);
    expect(book.chapters).toHaveLength(6);
    expect(book.totalWords, `《慢读的艺术》实际字数：${book.totalWords}`).toBeGreaterThanOrEqual(6000);
    expect(book.totalWords, `《慢读的艺术》实际字数：${book.totalWords}`).toBeLessThanOrEqual(8000);
    for (const chapter of book.chapters) {
      expect(chapter.blocks.length, `章节「${chapter.title}」段落数`).toBeGreaterThanOrEqual(7);
      expect(chapter.wordCount, `章节「${chapter.title}」字数`).toBeGreaterThanOrEqual(900);
      expect(chapter.wordCount).toBeLessThanOrEqual(1400);
      for (const block of chapter.blocks) {
        expect(block.type).toBe('paragraph');
        expect(block.words).toBeGreaterThanOrEqual(60);
        expect(block.html.startsWith('<p>')).toBe(true);
        // 每段应当是完整的句子而非碎片
        expect(block.text.endsWith('。')).toBe(true);
      }
    }
  });

  it('The Lantern Library：5 章，合计 2,500–3,500 词，全英文正文', () => {
    const book = books[1];
    expect(book.chapters.map((c) => c.title)).toEqual([
      'The Lamp on the Quay',
      'A Catalogue of Rain',
      'The Silent Reading Room',
      'What the Tide Returned',
      'The Last Borrower',
    ]);
    expect(book.chapters).toHaveLength(5);
    expect(book.totalWords, `The Lantern Library 实际词数：${book.totalWords}`).toBeGreaterThanOrEqual(2500);
    expect(book.totalWords, `The Lantern Library 实际词数：${book.totalWords}`).toBeLessThanOrEqual(3500);
    for (const chapter of book.chapters) {
      expect(chapter.blocks.length, `章节「${chapter.title}」段落数`).toBeGreaterThanOrEqual(6);
      expect(chapter.wordCount, `章节「${chapter.title}」词数`).toBeGreaterThanOrEqual(450);
      expect(chapter.wordCount).toBeLessThanOrEqual(800);
      for (const block of chapter.blocks) {
        expect(block.type).toBe('paragraph');
        // 正文不应含 CJK 字符
        expect(/[\u4e00-\u9fff]/.test(block.text), `出现中文字符：${block.text.slice(0, 30)}`).toBe(false);
        expect(block.words).toBeGreaterThanOrEqual(30);
      }
    }
    // 第一章开头句子存在（mock server 内置译文与之一一对应）
    expect(book.chapters[0].blocks[0].text).toContain(
      'The lantern in the upper window of the Marrowby Free Library was lit only when the tide came in after dark.',
    );
  });

  it('《纸上星空》：4 辑，合计 1,200–1,800 字，含诗句引用块与手记段落', () => {
    const book = books[2];
    expect(book.chapters.map((c) => c.title)).toEqual([
      '辑一 · 夜航',
      '辑二 · 白昼手记',
      '辑三 · 旧物',
      '辑四 · 纸上星空',
    ]);
    expect(book.chapters).toHaveLength(4);
    expect(book.totalWords, `《纸上星空》实际字数：${book.totalWords}`).toBeGreaterThanOrEqual(1200);
    expect(book.totalWords, `《纸上星空》实际字数：${book.totalWords}`).toBeLessThanOrEqual(1800);
    for (const chapter of book.chapters) {
      expect(chapter.blocks.length, `辑「${chapter.title}」块数`).toBeGreaterThanOrEqual(4);
      expect(chapter.wordCount, `辑「${chapter.title}」字数`).toBeGreaterThanOrEqual(250);
      const quotes = chapter.blocks.filter((b) => b.type === 'quote');
      const paragraphs = chapter.blocks.filter((b) => b.type === 'paragraph');
      expect(quotes.length).toBeGreaterThanOrEqual(2);
      expect(paragraphs.length).toBeGreaterThanOrEqual(2);
      for (const quote of quotes) {
        expect(quote.html.startsWith('<blockquote>')).toBe(true);
        expect(quote.html).toContain('<br />');
      }
      for (const paragraph of paragraphs) {
        expect(paragraph.html.startsWith('<p>')).toBe(true);
      }
    }
  });

  it('三本示例书没有重复的段落文本，也没有占位式内容', () => {
    const seen = new Map<string, string>();
    for (const book of books) {
      for (const chapter of book.chapters) {
        for (const block of chapter.blocks) {
          const key = block.text.trim();
          expect(key.length, `空文本块 ${book.id}/${chapter.id}`).toBeGreaterThan(0);
          expect(seen.has(key), `重复文本：${key.slice(0, 30)}（${seen.get(key)} 与 ${book.id}）`).toBe(false);
          seen.set(key, book.id);
          expect(key).not.toMatch(/lorem ipsum|占位|TODO|placeholder|待补充/i);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(80);
  });
});
