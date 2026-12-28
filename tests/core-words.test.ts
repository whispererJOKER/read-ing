import { describe, expect, it } from 'vitest';
import {
  countCjkChars,
  countLatinWords,
  countWords,
  detectLanguage,
  estimateReadingMinutes,
  formatClock,
  formatCompactNumber,
  formatDuration,
  joinWrappedLines,
  pagesApprox,
  speedUnit,
  speedUnitShort,
  stripHtml,
} from '../src/lib/words';

describe('countWords 字数口径', () => {
  it('空文本、空白与纯符号计 0', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   \n\t  ')).toBe(0);
    expect(countWords('，。！？；：“”‘’（）《》—…·,.!?;:()[]{}<>---___')).toBe(0);
    expect(countWords('😀🎉')).toBe(0);
  });

  it('中文逐字计数，忽略标点与空白', () => {
    expect(countWords('读一本好书，就像和一个高尚的人谈话。')).toBe(16);
    expect(countWords('你好，世界！')).toBe(4);
    expect(countWords('春 眠 不 觉 晓')).toBe(5);
    expect(countCjkChars('汉字abc123')).toBe(2);
  });

  it('拉丁字母与数字词按词计数', () => {
    expect(countWords('Hello world')).toBe(2);
    expect(countWords("It's a well-known book, 2026 edition.")).toBe(6);
    expect(countWords('state-of-the-art design')).toBe(2);
    expect(countWords("don’t stop")).toBe(2);
    expect(countWords('a--b')).toBe(2);
    expect(countWords('hello_world')).toBe(2);
    expect(countWords('3.14 is pi')).toBe(4); // 小数点分隔两个数字词
    expect(countLatinWords('one two three')).toBe(3);
  });

  it('中英混排相加', () => {
    expect(countWords('我爱读 Readest 里的 deepseek-chat 模型。')).toBe(3 + 2 + 2 + 2);
    expect(countWords('第 2 章 Chapter 2')).toBe(2 + 3);
    expect(countWords('2026年12月28日')).toBe(3 + 3);
  });

  it('包含 CJK 扩展区汉字', () => {
    expect(countWords('\u3400\u4DBF')).toBe(2); // 扩展 A
    expect(countWords('\u{20000}\u{2A6DF}')).toBe(2); // 扩展 B
    expect(countWords('\uF900')).toBe(1); // 兼容表意文字
  });

  it('不把日文假名 / 韩文当作汉字或拉丁词', () => {
    expect(countWords('こんにちは')).toBe(0);
    expect(countWords('안녕하세요')).toBe(0);
    expect(countWords('日本語のテスト')).toBe(3);
  });
});

describe('stripHtml', () => {
  it('去除标签、解码实体、块级边界转为空格', () => {
    expect(stripHtml('<p>Hello <b>world</b></p><p>second&nbsp;line &amp; more</p>')).toBe(
      'Hello world second line & more',
    );
    expect(stripHtml('第一段<br/>第二段')).toBe('第一段 第二段');
    expect(stripHtml('<h1>标题</h1><blockquote><p>引用</p></blockquote>')).toBe('标题 引用');
    expect(stripHtml('<p>&lt;script&gt; 不是标签 &hellip;</p>')).toBe('<script> 不是标签 …');
  });

  it('忽略 script / style 内容', () => {
    expect(stripHtml('<p>正文</p><script>alert("x")</script><style>.a{color:red}</style>')).toBe('正文');
  });

  it('空值与纯标签返回空字符串', () => {
    expect(stripHtml('')).toBe('');
    expect(stripHtml('<div><span></span><br></div>')).toBe('');
  });
});

describe('detectLanguage', () => {
  it('中文为主 → zh', () => {
    expect(detectLanguage('这是一段中文。')).toBe('zh');
    expect(detectLanguage('我们读了 three books 今天')).toBe('zh');
    expect(detectLanguage('<p>带标签的中文内容</p>')).toBe('zh');
  });

  it('英文为主 → en', () => {
    expect(detectLanguage('This is a simple English sentence with several words.')).toBe('en');
    // 2 个汉字 + 12 个拉丁词 = 2/14 ≈ 0.143 ≤ 0.15
    expect(detectLanguage('Readest is a local first reader for everyone who loves real books 中文')).toBe('en');
  });

  it('CJK 占比刚刚超过 0.15 判为 zh', () => {
    // 2 个汉字 + 10 个拉丁词 = 2/12 ≈ 0.167 > 0.15
    expect(detectLanguage('中文 one two three four five six seven eight nine ten')).toBe('zh');
    // 1 个汉字 + 10 个拉丁词 = 1/11 ≈ 0.09
    expect(detectLanguage('中 one two three four five six seven eight nine ten')).toBe('en');
  });

  it('空文本或纯符号 → mixed', () => {
    expect(detectLanguage('')).toBe('mixed');
    expect(detectLanguage('123 456 !!!')).toBe('en');
    expect(detectLanguage('——……！！！')).toBe('mixed');
  });
});

describe('formatDuration / formatClock', () => {
  it('formatDuration 按 <1 分钟 / 分钟 / 小时 分 输出', () => {
    expect(formatDuration(0)).toBe('<1 分钟');
    expect(formatDuration(59_999)).toBe('<1 分钟');
    expect(formatDuration(60_000)).toBe('1 分钟');
    expect(formatDuration(12 * 60_000 + 30_000)).toBe('12 分钟');
    expect(formatDuration(59 * 60_000 + 59_000)).toBe('59 分钟');
    expect(formatDuration(3_600_000)).toBe('1 小时 00 分');
    expect(formatDuration(3_600_000 + 8 * 60_000 + 22_000)).toBe('1 小时 08 分');
    expect(formatDuration(25 * 3_600_000)).toBe('25 小时 00 分');
    expect(formatDuration(-5)).toBe('<1 分钟');
    expect(formatDuration(Number.NaN)).toBe('<1 分钟');
  });

  it('formatClock 输出 mm:ss 或 h:mm:ss', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(59_400)).toBe('00:59');
    expect(formatClock(65_000)).toBe('01:05');
    expect(formatClock(3_600_000 + 61_000)).toBe('1:01:01');
    expect(formatClock(-100)).toBe('00:00');
  });
});

describe('formatCompactNumber', () => {
  it('万 / 亿 紧凑格式', () => {
    expect(formatCompactNumber(0)).toBe('0');
    expect(formatCompactNumber(999)).toBe('999');
    expect(formatCompactNumber(9999)).toBe('9,999');
    expect(formatCompactNumber(10_000)).toBe('1 万');
    expect(formatCompactNumber(12_345)).toBe('1.2 万');
    expect(formatCompactNumber(100_000)).toBe('10 万');
    expect(formatCompactNumber(123_456_789)).toBe('1.2 亿');
    expect(formatCompactNumber(-12_345)).toBe('-1.2 万');
    expect(formatCompactNumber(Number.NaN)).toBe('0');
    expect(formatCompactNumber(99_999_999)).toBe('1 亿');
  });
});

describe('速度单位与估算辅助', () => {
  it('speedUnit 按书籍语言返回单位', () => {
    expect(speedUnit('zh')).toBe('字/分钟');
    expect(speedUnit('en')).toBe('词/分钟');
    expect(speedUnit('mixed')).toBe('字词/分钟');
    expect(speedUnitShort('zh')).toBe('字/分');
    expect(speedUnitShort('en')).toBe('词/分');
    expect(speedUnitShort('mixed')).toBe('字词/分');
  });

  it('pagesApprox 按 300 字词/页四舍五入', () => {
    expect(pagesApprox(0)).toBe(0);
    expect(pagesApprox(149)).toBe(0);
    expect(pagesApprox(150)).toBe(1);
    expect(pagesApprox(300)).toBe(1);
    expect(pagesApprox(450)).toBe(2);
    expect(pagesApprox(3000)).toBe(10);
    expect(pagesApprox(-10)).toBe(0);
  });

  it('estimateReadingMinutes 按 300 字词/分钟粗估', () => {
    expect(estimateReadingMinutes(0)).toBe(0);
    expect(estimateReadingMinutes(100)).toBe(1);
    expect(estimateReadingMinutes(600)).toBe(2);
    expect(estimateReadingMinutes(750)).toBe(3);
  });

  it('joinWrappedLines 智能拼接硬折行', () => {
    expect(joinWrappedLines(['这是第一行', '接着第二行'])).toBe('这是第一行接着第二行');
    expect(joinWrappedLines(['Hello', 'world'])).toBe('Hello world');
    expect(joinWrappedLines(['他说，', '明天见'])).toBe('他说，明天见');
    expect(joinWrappedLines(['  only  ', '', '  one  '])).toBe('only one');
  });
});
