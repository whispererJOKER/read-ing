import type { ReactNode } from 'react';

export interface SnippetMarkProps {
  snippet: string;
  matchStart: number;
  matchLength: number;
  markClassName?: string;
}

/** 安全渲染命中摘要：原文纯文本 + 单个 <mark> 包裹命中片段（不拼接 HTML），书内搜索与书库全文搜索共用 */
export default function SnippetMark({
  snippet,
  matchStart,
  matchLength,
  markClassName = 'reader-search-mark',
}: SnippetMarkProps): ReactNode {
  const start = Math.max(0, Math.min(snippet.length, matchStart));
  const end = Math.max(start, Math.min(snippet.length, start + Math.max(0, matchLength)));
  const before = snippet.slice(0, start);
  const match = snippet.slice(start, end);
  const after = snippet.slice(end);
  return (
    <>
      {before}
      {match ? <mark className={markClassName}>{match}</mark> : null}
      {after}
    </>
  );
}
