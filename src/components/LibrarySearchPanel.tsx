import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Info, Loader2, Search, SearchX, TextSearch } from 'lucide-react';
import type { Book } from '../types';
import {
  LIBRARY_SEARCH_DEFAULT_LIMIT,
  LIBRARY_SEARCH_DEFAULT_PER_BOOK,
  getLibrarySearchScope,
  searchLibrary,
  type LibrarySearchResponse,
  type LibrarySearchResult,
} from '../lib/search';
import SnippetMark from './SnippetMark';
import { errorMessage } from './ui-utils';

export interface LibrarySearchPanelProps {
  books: Book[];
  query: string;
  /** 每次自增表示 IME 候选上屏 / 点示例词：跳过防抖立即搜索 */
  searchCommit?: number;
  /** 空态示例词：点击后填入搜索框 */
  onSuggestion?: (value: string) => void;
}

const SUGGESTIONS = ['光', 'lantern', '书'] as const;
const SEARCH_DEBOUNCE_MS = 140;

function formatInt(value: number): string {
  return Math.round(Math.max(0, value)).toLocaleString('zh-CN');
}

function resultHref(result: LibrarySearchResult): string {
  return `/read/${encodeURIComponent(result.bookId)}?chapter=${result.chapterIndex}&block=${result.blockId}`;
}

interface BookGroup {
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookFormat: Book['format'];
  items: Array<{ result: LibrarySearchResult; index: number }>;
}

function groupByBook(results: LibrarySearchResult[]): BookGroup[] {
  const groups: BookGroup[] = [];
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    const last = groups[groups.length - 1];
    if (last && last.bookId === result.bookId) {
      last.items.push({ result, index });
    } else {
      groups.push({
        bookId: result.bookId,
        bookTitle: result.bookTitle,
        bookAuthor: result.bookAuthor,
        bookFormat: result.bookFormat,
        items: [{ result, index }],
      });
    }
  }
  return groups;
}

interface SettledResult {
  query: string;
  books: Book[];
  response: LibrarySearchResponse;
}

interface SettledError {
  query: string;
  books: Book[];
  message: string;
}

/**
 * 书库离线全文搜索面板：
 * - 复用书内搜索的字面匹配与摘要高亮规则，跨书扫描现有 books.chapters（无新增索引表 / DB 迁移）；
 * - 输入防抖 + AbortController：新关键词（含 IME 组合输入）会立即中止旧查询；
 *   IME 候选上屏 / 点示例词通过 searchCommit 立即搜索，不再二次防抖；
 * - 结果最多显示全库 100 条 / 每本 20 条，无文本层 PDF 跳过并提示；
 * - 点击结果打开阅读器并复用 ?chapter=&block= 外部定位（滚动与分页布局均跳转到原段落）。
 */
export default function LibrarySearchPanel({ books, query, searchCommit = 0, onSuggestion }: LibrarySearchPanelProps) {
  const trimmed = query.trim();
  const scope = useMemo(() => getLibrarySearchScope(books), [books]);
  const [settled, setSettled] = useState<SettledResult | null>(null);
  const [failed, setFailed] = useState<SettledError | null>(null);
  const immediateRef = useRef(searchCommit);

  useEffect(() => {
    if (!trimmed) return;
    const immediate = immediateRef.current !== searchCommit;
    immediateRef.current = searchCommit;
    const controller = new AbortController();
    let disposed = false;
    const timer = window.setTimeout(
      () => {
        searchLibrary(books, trimmed, { signal: controller.signal })
          .then((next) => {
            if (disposed || controller.signal.aborted || next.aborted) return;
            setFailed(null);
            setSettled({ query: trimmed, books, response: next });
          })
          .catch((err) => {
            if (disposed || controller.signal.aborted) return;
            setSettled(null);
            setFailed({ query: trimmed, books, message: errorMessage(err) });
          });
      },
      immediate ? 0 : SEARCH_DEBOUNCE_MS,
    );
    // 查询词、书库或提交序号变化时立即取消计时器并中止旧查询
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [books, trimmed, searchCommit]);

  // 只展示与当前关键词 / 当前书库对应的结果，避免防抖间隙或书库更新后错配
  const activeResponse =
    trimmed && settled?.query === trimmed && settled.books === books ? settled.response : null;
  const error = trimmed && failed?.query === trimmed && failed.books === books ? failed.message : null;
  const loading = Boolean(trimmed) && !activeResponse && !error;
  const groups = useMemo(() => (activeResponse ? groupByBook(activeResponse.results) : []), [activeResponse]);
  const pdfCount = scope.pdfCount;

  return (
    <section className="lib-ft panel" data-library-search-panel aria-label="书库全文搜索" aria-busy={loading || undefined}>
      {!trimmed ? (
        <div className="lib-ft-intro" data-testid="library-search-intro">
          <span className="lib-ft-intro-icon" aria-hidden="true">
            <TextSearch size={22} strokeWidth={1.7} />
          </span>
          <div className="lib-ft-intro-main">
            <h2 className="lib-ft-title">在书库中查找正文</h2>
            <p className="lib-ft-scope" data-testid="library-search-scope">
              当前可搜索：<strong>{formatInt(scope.searchableBooks)}</strong> 本书 · <strong>{formatInt(scope.totalBlocks)}</strong> 段正文 · 约{' '}
              <strong>{formatInt(scope.totalChars)}</strong> 字符
            </p>
            <p className="lib-ft-pdf-note" data-testid="library-search-pdf-note">
              <Info size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>
                无文本层 PDF 暂不支持全文搜索
                {pdfCount > 0 ? `（已跳过 ${formatInt(pdfCount)} 本 PDF）` : ''}。
              </span>
            </p>
          </div>
          {onSuggestion ? (
            <div className="lib-ft-suggest" aria-label="示例关键词">
              <span>试试</span>
              {SUGGESTIONS.map((word) => (
                <button
                  key={word}
                  type="button"
                  className="lib-ft-chip"
                  onClick={() => onSuggestion(word)}
                  data-testid="library-search-suggestion"
                >
                  <Search size={12} strokeWidth={2} aria-hidden="true" />
                  {word}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : loading && !activeResponse ? (
        <div className="lib-ft-state" role="status" aria-live="polite" data-testid="library-search-loading">
          <Loader2 className="spin" size={22} strokeWidth={1.8} aria-hidden="true" />
          <p className="lib-ft-state-title">正在搜索…</p>
        </div>
      ) : error ? (
        <div className="lib-ft-state lib-ft-state--error" role="alert" data-testid="library-search-error">
          <p className="lib-ft-state-title">搜索失败</p>
          <p className="lib-ft-state-desc">{error}</p>
        </div>
      ) : activeResponse && activeResponse.results.length === 0 ? (
        <div className="lib-ft-state" data-testid="library-search-empty" aria-live="polite">
          <span className="lib-ft-state-icon" aria-hidden="true">
            <SearchX size={24} strokeWidth={1.6} />
          </span>
          <p className="lib-ft-state-title">没有找到「{trimmed}」</p>
          <p className="lib-ft-state-desc">
            已扫描 {formatInt(activeResponse.scannedBooks)} 本书、{formatInt(activeResponse.scannedBlocks)} 段（用时{' '}
            {Math.max(1, Math.round(activeResponse.durationMs))} ms）。换个更短的关键词试试。
          </p>
          {activeResponse.pdfCount > 0 ? (
            <p className="lib-ft-pdf-inline" data-testid="library-search-pdf-inline">
              <Info size={14} strokeWidth={1.8} aria-hidden="true" />
              无文本层 PDF 暂不支持全文搜索，已跳过 {formatInt(activeResponse.pdfCount)} 本 PDF。
            </p>
          ) : null}
        </div>
      ) : activeResponse ? (
        <>
          <header className="lib-ft-head">
            <div className="lib-ft-head-main">
              <h2 className="lib-ft-title">
                <Search size={18} strokeWidth={1.9} aria-hidden="true" />
                「{trimmed}」的搜索结果
              </h2>
              <p
                className="lib-ft-summary"
                data-testid="library-search-summary"
                data-duration-ms={activeResponse.durationMs.toFixed(2)}
                data-scanned-books={activeResponse.scannedBooks}
                data-scanned-blocks={activeResponse.scannedBlocks}
                data-scanned-chars={activeResponse.scannedChars}
                data-result-count={activeResponse.results.length}
                data-books-with-hits={activeResponse.booksWithHits}
                data-truncated={activeResponse.truncated || activeResponse.perBookTruncated ? '1' : '0'}
                aria-live="polite"
              >
                命中 <strong>{formatInt(activeResponse.results.length)}</strong> 条 · {formatInt(activeResponse.booksWithHits)} 本书 · 用时{' '}
                {Math.max(1, Math.round(activeResponse.durationMs))} ms
              </p>
            </div>
            {activeResponse.truncated || activeResponse.perBookTruncated ? (
              <p className="lib-ft-limit" data-testid="library-search-limit-note">
                已限制显示：全书库最多 {activeResponse.limit} 条、每本书最多 {activeResponse.perBookLimit} 条。
              </p>
            ) : null}
          </header>

          {activeResponse.pdfCount > 0 ? (
            <p className="lib-ft-pdf-inline" data-testid="library-search-pdf-inline">
              <Info size={14} strokeWidth={1.8} aria-hidden="true" />
              无文本层 PDF 暂不支持全文搜索，已跳过 {formatInt(activeResponse.pdfCount)} 本 PDF。
            </p>
          ) : null}

          <div className="lib-ft-groups" data-testid="library-search-results">
            {groups.map((group) => (
              <section key={group.bookId} className="lib-ft-group" aria-label={`《${group.bookTitle}》中的结果`}>
                <header className="lib-ft-group-head">
                  <span className="lib-ft-group-icon" aria-hidden="true">
                    <BookOpen size={15} strokeWidth={1.8} />
                  </span>
                  <h3 className="lib-ft-group-title">{group.bookTitle}</h3>
                  {group.bookAuthor ? <span className="lib-ft-group-author">{group.bookAuthor}</span> : null}
                  <span className="lib-ft-group-count">{group.items.length} 条</span>
                </header>
                <ul className="lib-ft-list">
                  {group.items.map(({ result, index }) => (
                    <li key={`${result.chapterIndex}-${result.blockId}-${index}`}>
                      <Link
                        to={resultHref(result)}
                        className="lib-ft-result"
                        data-testid="library-search-result"
                        data-result-index={index}
                        data-book-id={result.bookId}
                        data-chapter-index={result.chapterIndex}
                        data-block-id={result.blockId}
                        title="打开原书并定位到该段落"
                      >
                        <span className="lib-ft-result-meta">
                          <span className="lib-ft-result-num">{String(result.chapterIndex + 1).padStart(2, '0')}</span>
                          <span className="lib-ft-result-chapter">{result.chapterTitle}</span>
                        </span>
                        <span className="lib-ft-result-snippet">
                          <SnippetMark
                            snippet={result.snippet}
                            matchStart={result.matchStart}
                            matchLength={result.matchLength}
                            markClassName="lib-search-mark"
                          />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
