import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { BookOpen, ExternalLink, Globe, Loader2, X } from 'lucide-react';
import { getEnglishLevelLabel, lookupWordLens } from '../../lib/wordLens';
import { getToolbarBottom } from './utils';

export interface WordLensAnchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface WordLensPopoverProps {
  word: string;
  anchor: WordLensAnchor;
  onClose: () => void;
}

interface PopoverPosition {
  top: number;
  left: number;
  ready: boolean;
}

type WikiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; title: string; extract: string; url: string }
  | { status: 'notfound'; searchUrl: string }
  | { status: 'error'; searchUrl: string };

function wikiSearchUrl(word: string): string {
  return `https://zh.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(word)}`;
}

function wikiPageUrl(title: string): string {
  return `https://zh.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

/** 单词透镜悬浮词典：定位在单词附近并自动 clamp 在视口内（不锁焦点），附维基百科查词。 */
export default function WordLensPopover({ word, anchor, onClose }: WordLensPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const entry = useMemo(() => lookupWordLens(word), [word]);
  const [pos, setPos] = useState<PopoverPosition>({ top: 0, left: 0, ready: false });
  const [wiki, setWiki] = useState<WikiState>({ status: 'idle' });
  const wikiReqRef = useRef(0);
  const wikiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    wikiReqRef.current += 1;
    wikiAbortRef.current?.abort();
    wikiAbortRef.current = null;
    setWiki({ status: 'idle' });
    return () => {
      wikiAbortRef.current?.abort();
    };
  }, [entry?.word]);

  const lookupWikipedia = async () => {
    if (!entry) return;
    const wordKey = entry.word;
    const reqId = ++wikiReqRef.current;
    wikiAbortRef.current?.abort();
    const controller = new AbortController();
    wikiAbortRef.current = controller;
    setWiki({ status: 'loading' });
    const searchUrl = wikiSearchUrl(wordKey);
    try {
      const res = await fetch(
        `https://zh.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wordKey)}?redirect=true`,
        { signal: controller.signal, headers: { Accept: 'application/json' } },
      );
      if (reqId !== wikiReqRef.current) return;
      if (res.status === 404) {
        setWiki({ status: 'notfound', searchUrl });
        return;
      }
      if (!res.ok) {
        setWiki({ status: 'error', searchUrl });
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        title?: unknown;
        extract?: unknown;
      } | null;
      if (reqId !== wikiReqRef.current) return;
      const extract = typeof data?.extract === 'string' ? data.extract.trim() : '';
      const title = typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : wordKey;
      if (!extract) {
        setWiki({ status: 'notfound', searchUrl });
        return;
      }
      const summary = extract.length > 280 ? `${extract.slice(0, 279).trimEnd()}…` : extract;
      setWiki({ status: 'success', title, extract: summary, url: wikiPageUrl(title) });
    } catch {
      if (controller.signal.aborted || reqId !== wikiReqRef.current) return;
      setWiki({ status: 'error', searchUrl });
    }
  };

  useLayoutEffect(() => {
    if (!entry) return;
    const place = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const marginX = 12;
      const marginBottom = 12;
      const gap = 10;
      const minTop = Math.min(getToolbarBottom() + 8, Math.max(12, vh - 160));
      const pw = panel.offsetWidth;
      const ph = panel.offsetHeight;
      let left = anchor.left + anchor.width / 2 - pw / 2;
      left = Math.max(marginX, Math.min(vw - pw - marginX, left));
      let top = anchor.bottom + gap;
      if (top + ph > vh - marginBottom) {
        const above = anchor.top - ph - gap;
        top = above >= minTop ? above : Math.max(minTop, vh - ph - marginBottom);
      }
      top = Math.max(minTop, Math.min(vh - ph - marginBottom, top));
      setPos({ top: Math.round(top), left: Math.round(left), ready: true });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, entry, wiki]);

  if (!entry) return null;

  const style: CSSProperties = {
    top: pos.top,
    left: pos.left,
    visibility: pos.ready ? 'visible' : 'hidden',
  };

  return (
    <div
      ref={panelRef}
      className="word-lens-popover"
      role="dialog"
      aria-modal="false"
      aria-label="单词透镜"
      data-word-lens-popover
      data-word={entry.word}
      style={style}
    >
      <div className="word-lens-head">
        <div className="word-lens-title">
          <span className="word-lens-word" lang="en">
            {entry.word}
          </span>
          {entry.phonetic ? (
            <span className="word-lens-phonetic" lang="en">
              {entry.phonetic}
            </span>
          ) : null}
          <span className={`word-lens-level is-${entry.level}`}>{getEnglishLevelLabel(entry.level)} 词汇</span>
        </div>
        <button
          type="button"
          className="word-lens-close"
          onClick={onClose}
          aria-label="关闭单词释义"
          title="关闭 (Esc)"
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <ul className="word-lens-senses">
        {entry.senses.map((sense, index) => (
          <li key={`${sense.pos}-${index}`}>
            <span className="word-lens-pos">{sense.pos}</span>
            <span className="word-lens-zh">{sense.zh}</span>
          </li>
        ))}
      </ul>

      {entry.example ? (
        <div className="word-lens-example">
          <p className="word-lens-example-en" lang="en">
            {entry.example}
          </p>
          {entry.exampleZh ? <p className="word-lens-example-zh">{entry.exampleZh}</p> : null}
        </div>
      ) : null}

      <div className="word-lens-wiki" data-word-lens-wiki>
        <div className="word-lens-wiki-head">
          <span className="word-lens-wiki-label">
            <Globe size={13} strokeWidth={1.9} aria-hidden="true" />
            维基百科
          </span>
          <button
            type="button"
            className="word-lens-wiki-btn"
            data-word-lens-wiki-button
            onClick={() => void lookupWikipedia()}
            disabled={wiki.status === 'loading'}
            aria-label={`查询 ${entry.word} 的维基百科条目`}
          >
            {wiki.status === 'loading' ? (
              <Loader2 size={13} strokeWidth={2} className="reader-spin" aria-hidden="true" />
            ) : (
              <BookOpen size={13} strokeWidth={1.9} aria-hidden="true" />
            )}
            {wiki.status === 'loading' ? '查询中…' : '查询维基百科'}
          </button>
        </div>

        {wiki.status === 'loading' ? (
          <p className="word-lens-wiki-status" role="status">
            正在查询维基百科…
          </p>
        ) : null}

        {wiki.status === 'success' ? (
          <div className="word-lens-wiki-result">
            <p className="word-lens-wiki-title">{wiki.title}</p>
            <p className="word-lens-wiki-summary" data-word-lens-wiki-summary>
              {wiki.extract}
            </p>
            <a
              className="word-lens-wiki-link"
              data-word-lens-wiki-open
              href={wiki.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              在维基百科打开
              <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        ) : null}

        {wiki.status === 'notfound' ? (
          <div className="word-lens-wiki-empty">
            <p>未找到维基百科条目</p>
            <a
              className="word-lens-wiki-link"
              data-word-lens-wiki-search
              href={wiki.searchUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              在维基百科搜索「{entry.word}」
              <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        ) : null}

        {wiki.status === 'error' ? (
          <div className="word-lens-wiki-empty">
            <p>维基百科暂不可用</p>
            <a
              className="word-lens-wiki-link"
              data-word-lens-wiki-search
              href={wiki.searchUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              前往维基百科搜索「{entry.word}」
              <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
