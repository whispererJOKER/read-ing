import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Book } from '../../types';
import { searchBook, type BookSearchResult } from '../../lib/search';
import { useDialog } from './useDialog';

export interface BookSearchPanelProps {
  open: boolean;
  book: Book;
  onClose: () => void;
  onSelect: (result: BookSearchResult) => void;
}

function renderSnippet(result: BookSearchResult) {
  const { snippet, matchStart, matchLength } = result;
  const start = Math.max(0, Math.min(snippet.length, matchStart));
  const end = Math.max(start, Math.min(snippet.length, start + Math.max(0, matchLength)));
  const before = snippet.slice(0, start);
  const match = snippet.slice(start, end);
  const after = snippet.slice(end);
  return (
    <>
      {before}
      {match ? <mark className="reader-search-mark">{match}</mark> : null}
      {after}
    </>
  );
}

/** 书内全文搜索面板（桌面右侧滑出，移动端底部 sheet） */
export default function BookSearchPanel({ open, book, onClose, onSelect }: BookSearchPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const [searched, setSearched] = useState(false);

  useDialog(open, panelRef, onClose, { trapFocus: true, initialFocusPanel: true });

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setQuery('');
    setResults([]);
    setSearched(false);
  }, [book.id]);

  const trimmed = query.trim();

  useEffect(() => {
    if (!open) return;
    if (!trimmed) {
      setResults([]);
      setSearched(false);
      return;
    }
    const timer = window.setTimeout(() => {
      let list: BookSearchResult[] = [];
      try {
        list = searchBook(book.chapters, trimmed, 100);
      } catch {
        list = [];
      }
      setResults(list);
      setSearched(true);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [book.chapters, open, trimmed]);

  if (!open) return null;

  const hasQuery = trimmed.length > 0;
  let countText = '输入关键词开始搜索';
  if (hasQuery && searched) {
    countText = results.length === 0 ? '0 条结果' : `${results.length} 条结果${results.length >= 100 ? '（最多显示前 100 条）' : ''}`;
  } else if (hasQuery) {
    countText = '正在搜索…';
  }

  const clearQuery = () => {
    setQuery('');
    setResults([]);
    setSearched(false);
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      className="reader-overlay reader-overlay--drawer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="reader-sheet reader-sheet--right reader-search"
        role="dialog"
        aria-modal="true"
        aria-label="搜索书内内容"
        tabIndex={-1}
        data-book-search
      >
        <div className="reader-sheet-grabber" aria-hidden="true" />
        <header className="reader-sheet-head reader-search-head">
          <div>
            <h2 className="reader-sheet-title">搜索书内内容</h2>
            <p className="reader-sheet-subtitle">{book.title}</p>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭搜索"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="reader-search-bar">
          <Search size={16} strokeWidth={1.9} aria-hidden="true" className="reader-search-bar-icon" />
          <input
            ref={inputRef}
            type="search"
            className="reader-search-input"
            data-search-input
            placeholder="搜索书内内容…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results.length > 0) {
                event.preventDefault();
                onSelect(results[0]);
              }
            }}
            aria-label="搜索书内内容"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {hasQuery ? (
            <button
              type="button"
              className="reader-search-clear"
              data-search-clear
              onClick={clearQuery}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <p className="reader-search-count" data-search-count aria-live="polite">
          {countText}
        </p>

        <div className="reader-sheet-body reader-search-body">
          {!hasQuery ? (
            <div className="reader-empty reader-search-initial" data-search-initial>
              <span className="reader-empty-icon" aria-hidden="true">
                <Search size={24} strokeWidth={1.6} />
              </span>
              <h3 className="reader-empty-title">在全书中查找</h3>
              <p className="reader-empty-text">
                输入关键词，快速定位 {book.chapters.length} 个章节中的原文段落；点击结果即可跳转并高亮所在段落。
              </p>
            </div>
          ) : searched && results.length === 0 ? (
            <div className="reader-empty reader-empty--compact reader-search-empty" data-search-empty>
              <span className="reader-empty-icon" aria-hidden="true">
                <Search size={24} strokeWidth={1.6} />
              </span>
              <h3 className="reader-empty-title">没有找到「{trimmed}」</h3>
              <p className="reader-empty-text">换个关键词试试，支持中英文、词组与整句片段。</p>
            </div>
          ) : results.length > 0 ? (
            <ul className="reader-search-results" aria-label="搜索结果">
              {results.map((result, index) => (
                <li key={`${result.chapterIndex}-${result.blockId}-${index}`}>
                  <button
                    type="button"
                    className="reader-search-result"
                    data-search-result
                    data-result-index={index}
                    data-chapter-index={result.chapterIndex}
                    data-block-id={result.blockId}
                    onClick={() => onSelect(result)}
                    aria-label={`第 ${result.chapterIndex + 1} 章 ${result.chapterTitle}：${result.snippet}`}
                    title="点击跳转到该段落"
                  >
                    <span className="reader-search-result-chapter">
                      <span className="reader-search-result-num">{String(result.chapterIndex + 1).padStart(2, '0')}</span>
                      <span className="reader-search-result-title">{result.chapterTitle}</span>
                    </span>
                    <span className="reader-search-result-snippet">{renderSnippet(result)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
