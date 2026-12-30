import { useEffect, useMemo, useState } from 'react';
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

/**
 * 书库离线全文搜索面板：
 * - 复用书内搜索的字面匹配与摘要高亮规则，跨书扫描现有 books.chapters（无新增索引表 / DB 迁移）；
 * - 输入防抖 + AbortController：新关键词会中止旧查询，大书库分片让出主线程；
 * - 结果最多显示全库 100 条 / 每本 20 条，并明确说明无文本层 PDF 暂不支持；
 * - 点击结果打开阅读器并复用 ?chapter=&block= 外部定位（滚动与分页布局均跳转到原段落）。
 */
export default function LibrarySearchPanel({ books, query, onSuggestion }: LibrarySearchPanelProps) {
  const trimmed = query.trim();
  const scope = useMemo(() => getLibrarySearchScope(books), [books]);
  const [resultState, setResultState] = useState<{ query: string; response: LibrarySearchResponse } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<{ query: string; message: string } | null>(null);

  useEffect(() => {
    if (!trimmed) {
      setResultState(null);
      setErrorState(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let disposed = false;
    setResultState(null);
    setErrorState(null);
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchLibrary(books, trimmed, { signal: controller.signal })
        .then((next) => {
          if (disposed || controller.signal.aborted) return;
          setResultState({ query: trimmed, response: next });
          setLoading(false);
        })
        .catch((err) => {
          if (disposed || controller.signal.aborted) return;
          setErrorState({ query: trimmed, message: errorMessage(err) });
          setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [books, trimmed]);

  // 输入变化后的防抖间隙里旧响应仍在状态中：只展示与当前关键词对应的结果，避免错配
  const activeResponse = trimmed && resultState?.query === trimmed ? resultState.response : null;
  const error = trimmed && errorState?.query === trimmed ? errorState.message : null;
  const groups = useMemo(() => (activeResponse ? groupByBook(activeResponse.results) : []), [activeResponse]);
  const pdfCount = scope.pdfCount;

  return (
    <section className="lib-ft panel" data-library-search-panel aria-label="书库全文搜索" aria-busy={loading || undefined}>
      {!trimmed ? (
        <div className="lib-ft-intro" data-testid="library-search-intro">
          <span className="lib-ft-intro-icon" aria-hidden="true">
            <TextSearch size={26} strokeWidth={1.6} />
          </span>
          <h2 className="lib-ft-title">在书库中查找正文</h2>
          <p className="lib-ft-desc">
            输入中文或英文关键词，一次搜索书架上的所有书籍正文；命中摘要会高亮关键词，点击结果直接打开原书并定位到所在段落（上下滚动与左右翻页均适用）。
          </p>
          <p className="lib-ft-scope" data-testid="library-search-scope">
            当前可搜索：<strong>{formatInt(scope.searchableBooks)}</strong> 本书 · <strong>{formatInt(scope.totalBlocks)}</strong> 段正文 · 约{' '}
            <strong>{formatInt(scope.totalChars)}</strong> 字符
          </p>
          <ul className="lib-ft-notes">
            <li>完全离线：直接扫描本机已保存的书籍正文，与书内搜索使用同一套字面匹配规则，不联网。</li>
            <li>
              为保持流畅：全书库最多显示前 {LIBRARY_SEARCH_DEFAULT_LIMIT} 条、每本书最多 {LIBRARY_SEARCH_DEFAULT_PER_BOOK}{' '}
              条；继续输入会立即中止上一次搜索。
            </li>
            <li className="lib-ft-pdf-note" data-testid="library-search-pdf-note">
              <Info size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>
                无文本层 PDF 暂不支持全文搜索
                {pdfCount > 0 ? `（已跳过书库中的 ${formatInt(pdfCount)} 本 PDF）` : ''}。
              </span>
            </li>
          </ul>
          {onSuggestion ? (
            <div className="lib-ft-suggest" aria-label="示例关键词">
              <span>试试：</span>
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
          <p className="lib-ft-state-title">正在搜索全库正文…</p>
          <p className="lib-ft-state-desc">在 {formatInt(scope.searchableBooks)} 本书中查找「{trimmed}」，输入新关键词会自动取消本次搜索。</p>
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
            已扫描 {formatInt(activeResponse.scannedBooks)} 本书、{formatInt(activeResponse.scannedBlocks)} 段正文（用时{' '}
            {Math.max(1, Math.round(activeResponse.durationMs))} ms）。换个更短的关键词或英文原词试试；搜索不跨段落匹配整句。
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
                在 {formatInt(activeResponse.scannedBooks)} 本书中命中 <strong>{formatInt(activeResponse.results.length)}</strong> 条
                {activeResponse.booksWithHits > 1 ? `（来自 ${formatInt(activeResponse.booksWithHits)} 本书）` : ''} · 扫描{' '}
                {formatInt(activeResponse.scannedBlocks)} 段 / 约 {formatInt(activeResponse.scannedChars)} 字符 · 用时{' '}
                {Math.max(1, Math.round(activeResponse.durationMs))} ms
              </p>
            </div>
            {activeResponse.truncated || activeResponse.perBookTruncated ? (
              <p className="lib-ft-limit" data-testid="library-search-limit-note">
                结果较多，已限制显示：全书库最多 {activeResponse.limit} 条、每本书最多 {activeResponse.perBookLimit} 条；输入更具体的关键词可缩小范围。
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
