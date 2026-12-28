import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import type { Book } from '../types';

export interface BookCoverProps {
  book: Book;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | string;
  className?: string;
}

const NAMED_SIZES = new Set(['xs', 'sm', 'md', 'lg', 'xl']);

const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** 视觉长度：CJK 记 2，其余记 1 */
function visualLength(text: string): number {
  let n = 0;
  for (const ch of Array.from(text)) {
    if (CJK_RE.test(ch)) n += 2;
    else if (!/\s/.test(ch)) n += 1;
  }
  return n;
}

function cjkCount(text: string): number {
  let n = 0;
  for (const ch of Array.from(text)) if (CJK_RE.test(ch)) n += 1;
  return n;
}

function normalizeStyle(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return ((Math.round(raw) % 8) + 8) % 8;
}

/** 每套封面的装饰纹样（纯 CSS 绘制，无外部资源） */
function CoverArt({ style, lang }: { style: number; lang: string }) {
  switch (style) {
    case 0:
      return (
        <>
          <span className="bc-glow bc0-glow" />
          <span className="bc-ring bc0-ring1" />
          <span className="bc-ring bc0-ring2" />
          <span className="bc-spark bc0-spark" />
        </>
      );
    case 1:
      return (
        <>
          <span className="bc-disc bc1-disc" />
          <span className="bc-ring bc1-ring" />
          <span className="bc-hlines bc1-lines" />
          <span className="bc-spark bc1-spark" />
        </>
      );
    case 2:
      return (
        <>
          <span className="bc-frame bc2-frame" />
          <span className="bc-frame bc2-frame-inner" />
          <span className="bc-moon bc2-lantern" />
          <span className="bc-stars bc2-stars" />
        </>
      );
    case 3:
      return (
        <>
          <span className="bc-ring bc3-arch" />
          <span className="bc-ring bc3-arch-inner" />
          <span className="bc-disc bc3-disc" />
          <span className="bc-hlines bc3-lines" />
        </>
      );
    case 4:
      return (
        <>
          <span className="bc-glow bc4-glow" />
          <span className="bc-orbit bc4-orbit" />
          <span className="bc-stars bc4-stars" />
          <span className="bc-stars bc4-stars-b" />
          <span className="bc-moon bc4-moon" />
        </>
      );
    case 5:
      return (
        <>
          <span className="bc-dots bc5-dots" />
          <span className="bc-ring bc5-ring" />
          <span className="bc-bar bc5-bar" />
          <span className="bc-vlines bc5-lines" />
        </>
      );
    case 6:
      return (
        <>
          <span className="bc-sun bc6-sun">
            <span className="bc-sun-lines" />
          </span>
          <span className="bc-stars bc6-stars" />
        </>
      );
    case 7:
      return (
        <>
          <span className="bc-band">
            <span>READ I.N.G EDITION</span>
          </span>
          <span className="bc-rule bc7-rule" />
          <span className="bc-seal">阅</span>
        </>
      );
    default:
      return null;
  }
}

function Kicker({ style, lang }: { style: number; lang: string }) {
  let text = 'READ I.N.G EDITION';
  if (style === 7) text = lang === 'zh' ? '精读文库' : 'READ I.N.G CLASSIC';
  if (style === 3 && lang === 'zh') text = 'READ I.N.G · 诗与随笔';
  return <span>{text}</span>;
}

/**
 * 统一 2:3 编辑感图书封面。
 * - book.coverUrl 存在时渲染图片（失败自动回退到生成封面）；
 * - 否则按 coverStyle 0–7 生成 8 套排版封面，字号以容器查询单位（cqw）随尺寸等比缩放。
 */
export default function BookCover({ book, size = 'md', className }: BookCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const coverUrl = book.coverUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  const title = (book.title || '').trim() || '未命名';
  const author = (book.author || '').trim() || '佚名';
  const style = normalizeStyle(book.coverStyle);
  const lang = book.language || 'zh';
  const sizeClass = NAMED_SIZES.has(size) ? `book-cover--${size}` : clsx('book-cover--fluid', size);

  const showImage = Boolean(coverUrl) && !imgFailed;
  const chars = Array.from(title);
  const cjk = cjkCount(title);
  const hasSpace = /\s/.test(title);
  const vertical = style === 4 && cjk > 0 && cjk >= chars.length * 0.6 && !hasSpace && cjk <= 7;
  const vSize = cjk <= 4 ? 'lg' : cjk <= 6 ? 'md' : 'sm';

  const vLen = visualLength(title);
  const sizeTone = vLen <= 9 ? 'short' : vLen <= 16 ? 'long' : 'xlong';

  const label = `${title} 封面`;

  let body: ReactNode;
  if (showImage) {
    body = (
      <>
        <img
          className="bc-img"
          src={coverUrl}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
        />
        <span className="bc-sheen" aria-hidden="true" />
      </>
    );
  } else {
    body = (
      <>
        <span className="bc-bg" aria-hidden="true" />
        <span className="bc-art" aria-hidden="true">
          <CoverArt style={style} lang={lang} />
        </span>
        <span className="bc-monogram" aria-hidden="true">
          {chars[0] || '书'}
        </span>
        <span className="bc-content" data-vertical={vertical ? 'true' : undefined}>
          <span className="bc-kicker">
            <Kicker style={style} lang={lang} />
          </span>
          <span className="bc-title-wrap">
            <span
              className={clsx(
                'bc-title',
                `bc-title--${sizeTone}`,
                vertical && `bc-title--v bc-title--v-${vSize}`,
              )}
            >
              {title}
            </span>
          </span>
          <span className="bc-author">
            <span className="bc-author-line" aria-hidden="true" />
            <span className="bc-author-name">{author}</span>
          </span>
        </span>
        <span className="bc-sheen" aria-hidden="true" />
      </>
    );
  }

  return (
    <span
      className={clsx('book-cover', sizeClass, className)}
      data-cover-style={style}
      role="img"
      aria-label={label}
      draggable={false}
    >
      {body}
    </span>
  );
}
