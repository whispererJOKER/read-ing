import type { BookLanguage } from '../types';

/**
 * 字数口径（与 docs/design-spec.md 4.1 一致）：
 * - CJK 汉字（含扩展区）逐字计 1；
 * - 连续的拉丁字母 / 数字词计 1（允许词内的 ' ’ - 连接，如 don't、well-known、state-of-the-art）；
 * - 忽略标点、空白与纯符号；中英混排相加。
 */

/** CJK 统一表意文字：基本区、扩展 A、兼容表意文字、扩展 B–G 及兼容补充 */
const CJK_CHAR_RE =
  /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}\u{2A700}-\u{2EBEF}\u{2F800}-\u{2FA1F}\u{30000}-\u{3134F}]/gu;

/** 拉丁字母 / 数字词 */
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g;

const CJK_CHAR_CLASS = '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF';
const CJK_START_RE = new RegExp(`^[${CJK_CHAR_CLASS}]`);
const CJK_END_RE = new RegExp(`[${CJK_CHAR_CLASS}]$`);

/** 统计一段纯文本中的 CJK 汉字数量 */
export function countCjkChars(text: string): number {
  if (!text) return 0;
  const matches = text.match(CJK_CHAR_RE);
  return matches ? matches.length : 0;
}

/** 统计一段纯文本中的拉丁 / 数字词数量 */
export function countLatinWords(text: string): number {
  if (!text) return 0;
  const matches = text.match(LATIN_WORD_RE);
  return matches ? matches.length : 0;
}

/**
 * 字数统计：CJK 逐字 + 拉丁 / 数字词。
 * 例：countWords('读一本好书，就像和一个高尚的人谈话。') === 16
 *     countWords("It's a well-known book, 2026 edition.") === 6
 */
export function countWords(text: string): number {
  if (!text) return 0;
  return countCjkChars(text) + countLatinWords(text);
}

// ---------------------------------------------------------------------------
// HTML 纯文本化
// ---------------------------------------------------------------------------

const BLOCK_TAGS =
  'p,div,section,article,main,header,footer,aside,nav,blockquote,pre,li,ul,ol,h1,h2,h3,h4,h5,h6,tr,td,th,table,figure,figcaption,hr,dt,dd,dl,address';
const DROP_TAGS = 'script,style,noscript,template,svg,math,iframe,object,embed';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  middot: '·',
  copy: '©',
  reg: '®',
};

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
      return whole;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : whole;
  });
}

/** 无 DOM 环境下的降级实现：去标签 + 解码常见实体 */
function stripHtmlFallback(html: string): string {
  const withoutDropped = html.replace(
    new RegExp(`<(${DROP_TAGS.split(',').join('|')})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi'),
    ' ',
  );
  const withBreaks = withoutDropped
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(new RegExp(`<\\/?(?:${BLOCK_TAGS})(?:\\s[^>]*)?>`, 'gi'), ' ')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(withBreaks).replace(/\s+/g, ' ').trim();
}

/**
 * 将 HTML 转为用于计数 / 翻译的纯文本：
 * 去标签、解码实体、块级边界与 <br> 转为空格，压缩连续空白。
 */
export function stripHtml(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') return stripHtmlFallback(html);
  try {
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
    doc.querySelectorAll(DROP_TAGS).forEach((el) => el.remove());
    doc.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    doc.querySelectorAll(BLOCK_TAGS).forEach((el) => el.append(' '));
    const text = doc.body ? doc.body.textContent || '' : '';
    return text.replace(/\s+/g, ' ').trim();
  } catch {
    return stripHtmlFallback(html);
  }
}

// ---------------------------------------------------------------------------
// 语言检测
// ---------------------------------------------------------------------------

/**
 * 语言检测：
 * - 以 CJK 汉字数与拉丁词数为基本单位；
 * - CJK 占比 > 0.15 → 'zh'；
 * - 否则有拉丁词 → 'en'；
 * - 没有任何字词（空文本 / 纯符号）→ 'mixed'。
 */
export function detectLanguage(text: string): BookLanguage {
  const plain = /<[a-z][\s\S]*>/i.test(text) ? stripHtml(text) : text;
  const cjk = countCjkChars(plain);
  const latin = countLatinWords(plain);
  const total = cjk + latin;
  if (total === 0) return 'mixed';
  if (cjk / total > 0.15) return 'zh';
  if (latin > 0) return 'en';
  return 'mixed';
}

// ---------------------------------------------------------------------------
// 展示格式化
// ---------------------------------------------------------------------------

/**
 * 人类可读时长：
 * <1 分钟、12 分钟、1 小时 08 分。
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 60_000) return '<1 分钟';
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} 小时 ${String(minutes).padStart(2, '0')} 分`;
}

/** 计时器格式：mm:ss（满 1 小时为 h:mm:ss） */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const totalSeconds = Math.floor(ms / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes >= 60) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(totalMinutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * 紧凑数字：
 * 9999 → 9,999；10000 → 1 万；12345 → 1.2 万；123456789 → 1.2 亿。
 */
export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const trim = (v: number) => {
    const rounded = Math.round(v * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (abs < 9999.5) {
    const rounded = Math.round(abs);
    return sign + rounded.toLocaleString('en-US');
  }
  if (abs < 99_995_000) {
    // 四舍五入到 0.1 万后仍小于 1 亿
    return sign + trim(abs / 10_000) + ' 万';
  }
  return sign + trim(abs / 100_000_000) + ' 亿';
}

/** 速度单位（完整）：中文书 字/分钟，英文书 词/分钟，混排 字词/分钟 */
export function speedUnit(language: BookLanguage | string | undefined): string {
  if (language === 'en') return '词/分钟';
  if (language === 'mixed') return '字词/分钟';
  return '字/分钟';
}

/** 速度单位（短）：字/分、词/分、字词/分 */
export function speedUnitShort(language: BookLanguage | string | undefined): string {
  if (language === 'en') return '词/分';
  if (language === 'mixed') return '字词/分';
  return '字/分';
}

/** 书籍语言的中文展示名 */
export const LANGUAGE_LABELS: Record<BookLanguage, string> = {
  zh: '中文',
  en: 'English',
  mixed: '中英混排',
};

/** 约当页数：字词数 ÷ 300，四舍五入 */
export function pagesApprox(words: number): number {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return Math.round(words / 300);
}

/** 预计阅读分钟数（按 300 字词/分钟粗估；0 字为 0，其余至少 1 分钟） */
export function estimateReadingMinutes(words: number): number {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return Math.max(1, Math.round(words / 300));
}

/** 按行拼接段落时的智能连接：中文之间不补空格，拉丁文本之间补一个空格 */
export function joinWrappedLines(lines: string[]): string {
  let out = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!out) {
      out = line;
      continue;
    }
    const prevEnd = out[out.length - 1];
    const nextStart = line[0];
    const prevCjk = CJK_END_RE.test(prevEnd);
    const nextCjk = CJK_START_RE.test(nextStart);
    const needSpace = !(prevCjk || nextCjk);
    out += needSpace ? ` ${line}` : line;
  }
  return out;
}
