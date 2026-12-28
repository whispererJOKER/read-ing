import DOMPurify from 'dompurify';

/**
 * HTML 净化：所有进入书库的 HTML（EPUB / Markdown / 摘录）都经由此处处理。
 * - 采用白名单标签与属性，移除脚本、样式、事件属性、内联样式与 iframe 等；
 * - 链接强制新窗口打开并带 rel="noopener noreferrer"；
 * - 图片仅允许 data:image/ 与 http(s) 地址；
 * - DOMPurify 依赖 window，在无 DOM 环境下退回保守的正则净化。
 */

const ALLOWED_TAGS = [
  'p',
  'br',
  'hr',
  'em',
  'strong',
  'b',
  'i',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'small',
  'sub',
  'sup',
  'code',
  'pre',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'span',
  'div',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'ruby',
  'rt',
  'rp',
  'abbr',
  'cite',
  'q',
];

const ALLOWED_ATTR = ['href', 'title', 'alt', 'src', 'colspan', 'rowspan', 'lang', 'dir', 'start'];

const FORBID_ATTR = ['style', 'class', 'id', 'srcset', 'sizes', 'loading', 'tabindex', 'contenteditable', 'draggable'];

type Purifier = ReturnType<typeof DOMPurify>;

let purifier: Purifier | null = null;
let purifierFailed = false;

function getPurifier(): Purifier | null {
  if (purifier) return purifier;
  if (purifierFailed) return null;
  if (typeof window === 'undefined') return null;
  try {
    const instance = (DOMPurify as unknown as (root: unknown) => Purifier)(window);
    if (!instance || typeof instance.sanitize !== 'function') {
      purifierFailed = true;
      return null;
    }
    instance.addHook('afterSanitizeAttributes', (node) => {
      if (!node || typeof (node as Element).tagName !== 'string') return;
      const el = node as Element;
      const tag = el.tagName.toUpperCase();
      if (tag === 'A') {
        const href = el.getAttribute('href');
        if (!href) {
          el.removeAttribute('href');
        } else {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'IMG') {
        const src = (el.getAttribute('src') || '').trim();
        if (!/^(data:image\/|https?:\/\/)/i.test(src)) {
          el.removeAttribute('src');
        }
      }
    });
    purifier = instance;
    return instance;
  } catch {
    purifierFailed = true;
    return null;
  }
}

function sanitizeFallback(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|noscript|template|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|noscript|template|svg|math|link|meta|base|input)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
}

/** 净化一段 HTML 片段，返回可安全渲染的 HTML 字符串 */
export function sanitizeHtml(html: string): string {
  if (!html) return '';
  const instance = getPurifier();
  if (!instance) return sanitizeFallback(html);
  try {
    const clean = instance.sanitize(html, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_ATTR,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      RETURN_TRUSTED_TYPE: false,
    });
    return typeof clean === 'string' ? clean : String(clean);
  } catch {
    return sanitizeFallback(html);
  }
}
