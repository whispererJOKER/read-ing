import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowRight, Check, Trash2 } from 'lucide-react';
import type { Book, ReadingProgress } from '../types';
import BookCover from './BookCover';
import { displayPercent } from './ui-utils';

export interface BookCardProps {
  book: Book;
  progress?: ReadingProgress;
  onDelete: (book: Book) => void;
  /** 第几本，用于错落入场（0 起） */
  index?: number;
}

const FORMAT_LABEL: Record<string, string> = {
  epub: 'EPUB',
  txt: 'TXT',
  md: 'MD',
  html: 'HTML',
  fb2: 'FB2',
  cbz: 'CBZ',
  pdf: 'PDF',
  docx: 'DOCX',
  rtf: 'RTF',
  mobi: 'MOBI',
  sample: '示例',
};

export function formatBadgeLabel(book: Book): string {
  if (book.format === 'sample' || book.builtin) return '示例';
  return FORMAT_LABEL[book.format] ?? book.format.toUpperCase();
}

/** 书架上的一张书卡：封面、格式角标、hover/焦点操作层（阅读 + 删除）、书名、作者、进度 */
export default function BookCard({ book, progress, onDelete, index = 0 }: BookCardProps) {
  const raw = progress?.percent ?? 0;
  const finished = Boolean(progress?.finishedAt) || raw >= 99.5;
  const barPercent = finished ? 100 : Math.max(0, Math.min(100, raw));
  const started = !finished && raw > 0;
  const actionLabel = started || finished ? '继续阅读' : '开始阅读';
  const readTo = `/read/${book.id}`;
  const badge = formatBadgeLabel(book);
  const author = (book.author || '').trim() || '佚名';

  return (
    <article
      className="book-card"
      style={index > 0 && index < 12 ? { animationDelay: `${Math.min(index, 8) * 35}ms` } : undefined}
      data-book-id={book.id}
    >
      <div className="book-card-cover-wrap">
        <Link to={readTo} className="book-card-cover-link" aria-label={`阅读《${book.title}》`} draggable={false}>
          <BookCover book={book} size="fluid" className="book-card-cover" />
        </Link>

        <span className={clsx('book-format-badge', badge === '示例' && 'is-sample')}>{badge}</span>

        <div className="book-card-overlay">
          <Link to={readTo} className="btn btn-cream btn-sm book-card-read" tabIndex={-1}>
            {actionLabel}
            <ArrowRight aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="book-card-del"
            onClick={() => onDelete(book)}
            aria-label={`删除《${book.title}》`}
            title="删除这本书"
          >
            <Trash2 aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="book-card-meta">
        <h3 className="book-card-title">
          <Link to={readTo} title={book.title}>
            {book.title}
          </Link>
        </h3>
        <p className="book-card-author" title={author}>
          {author}
        </p>
        <div className="book-card-progress">
          <div
            className="book-card-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(barPercent)}
            aria-label={`《${book.title}》阅读进度`}
          >
            <span
              className={clsx('book-card-bar-fill', finished && 'is-done')}
              style={{ width: `${barPercent}%` }}
            />
          </div>
          {finished ? (
            <span className="book-card-status is-done">
              <Check aria-hidden="true" />
              已读完
            </span>
          ) : started ? (
            <span className="book-card-status">已读 {displayPercent(raw)}%</span>
          ) : (
            <span className="book-card-status is-idle">未开始</span>
          )}
        </div>
      </div>
    </article>
  );
}
