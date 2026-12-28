import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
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

/** 单词透镜悬浮词典：定位在单词附近并自动 clamp 在视口内（不锁焦点）。 */
export default function WordLensPopover({ word, anchor, onClose }: WordLensPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const entry = useMemo(() => lookupWordLens(word), [word]);
  const [pos, setPos] = useState<PopoverPosition>({ top: 0, left: 0, ready: false });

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
  }, [anchor, entry]);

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
    </div>
  );
}
