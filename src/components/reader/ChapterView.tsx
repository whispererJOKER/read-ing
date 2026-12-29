import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import clsx from 'clsx';
import hljs from 'highlight.js/lib/common';
import {
  ArrowRight,
  Clock3,
  Highlighter,
  Loader2,
  MessageSquare,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Annotation, Block, Book, Chapter, EnglishLevel, SelectionAnnotation } from '../../types';
import { estimateReadingMinutes, formatCompactNumber } from '../../lib/words';
import TranslationBlock from './TranslationBlock';
import { annotateEnglishHtml, findWordLensRuby } from './wordLensDom';
import type { WordLensAnchor } from './WordLensPopover';
import { chapterEyebrow, isTranslatableBlock, prefersReducedMotion, wordUnit } from './utils';
import { applySelectionMarks, findSelectionMark } from './selectionDom';

export interface ChapterViewProps {
  book: Book;
  chapter: Chapter;
  chapterIndex: number;
  showTranslations: boolean;
  disableDropCap?: boolean;
  isComic?: boolean;
  /** page 布局：跳过 scrollIntoView，由分页引擎负责定位 */
  paged?: boolean;
  selectionAnnotations?: SelectionAnnotation[];
  onSelectionMarkClick?: (annotationId: string, rect: { left: number; top: number; right: number; bottom: number }) => void;
  targetLanguage: string;
  modelName: string;
  translations: Record<number, string>;
  streaming: Record<number, string>;
  loading: Record<number, boolean>;
  errors: Record<number, string>;
  highlights: Map<number, Annotation>;
  notes: Map<number, Annotation>;
  wordLensEnabled?: boolean;
  wordLensLevel?: EnglishLevel;
  ttsBlockId?: number | null;
  onWordLensToggle?: (word: string, anchor: WordLensAnchor) => void;
  hasNextChapter: boolean;
  nextChapterTitle?: string;
  onNextChapter: () => void;
  onTranslate: (blockId: number) => void;
  onToggleHighlight: (blockId: number) => void;
  onSaveNote: (blockId: number, noteText: string) => Promise<boolean>;
  onDeleteNote: (annotation: Annotation) => void;
  onRetranslate: (blockId: number) => void;
  onCopyTranslation: (text: string) => void;
}

interface BlockViewProps {
  block: Block;
  lang: string;
  wordLensEnabled: boolean;
  wordLensLevel: EnglishLevel;
  dropCap: boolean;
  showTranslations: boolean;
  targetLanguage: string;
  modelName: string;
  translated?: string;
  streamingText?: string;
  isLoading: boolean;
  error?: string;
  highlight?: Annotation;
  note?: Annotation;
  selections?: SelectionAnnotation[];
  ttsReading?: boolean;
  onTranslate: (blockId: number) => void;
  onToggleHighlight: (blockId: number) => void;
  onSaveNote: (blockId: number, noteText: string) => Promise<boolean>;
  onDeleteNote: (annotation: Annotation) => void;
  onRetranslate: (blockId: number) => void;
  onCopyTranslation: (text: string) => void;
}

const BlockView = memo(function BlockView({
  block,
  lang,
  wordLensEnabled,
  wordLensLevel,
  dropCap,
  showTranslations,
  targetLanguage,
  modelName,
  translated,
  streamingText,
  isLoading,
  error,
  highlight,
  note,
  selections,
  ttsReading = false,
  onTranslate,
  onToggleHighlight,
  onSaveNote,
  onDeleteNote,
  onRetranslate,
  onCopyTranslation,
}: BlockViewProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const proseRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (block.type !== 'code') return;
    const root = proseRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('pre code').forEach((code) => {
      if (code.dataset.highlighted === '1' || code.classList.contains('hljs')) return;
      const text = code.textContent || '';
      const langClass = Array.from(code.classList).find((name) => name.startsWith('language-'));
      const lang = langClass ? langClass.slice('language-'.length).toLowerCase() : '';
      try {
        const result =
          lang && hljs.getLanguage(lang)
            ? hljs.highlight(text, { language: lang, ignoreIllegals: true })
            : hljs.highlightAuto(text);
        code.innerHTML = result.value;
        code.classList.add('hljs');
        code.dataset.highlighted = '1';
      } catch {
        // keep plain text if highlighting fails
      }
    });
  }, [block.id, block.html, block.type]);

  useEffect(() => {
    if (!editing) return;
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus({ preventScroll: true });
    const len = ta.value.length;
    try {
      ta.setSelectionRange(len, len);
    } catch {
      // ignore
    }
  }, [editing]);

  const hasText = block.type !== 'image' && block.type !== 'divider' && block.text.trim().length > 0;
  const canTranslate = isTranslatableBlock(block);
  const isHighlighted = !!highlight;
  const hasNote = !!note && !!note.note;

  const startEditNote = () => {
    if (editing) {
      textareaRef.current?.focus({ preventScroll: true });
      return;
    }
    setDraft(note?.note ?? '');
    setEditing(true);
  };

  const cancelEditNote = () => {
    setEditing(false);
    setDraft('');
  };

  const saveNote = async () => {
    const text = draft.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      const ok = await onSaveNote(block.id, text);
      if (ok) {
        setEditing(false);
        setDraft('');
      }
    } finally {
      setSaving(false);
    }
  };

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelEditNote();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void saveNote();
    }
  };

  const proseClass = clsx(
    'reader-prose',
    `reader-prose--${block.type}`,
    block.type === 'heading' && `reader-prose--h${Math.min(6, Math.max(1, block.level ?? 3))}`,
    dropCap && 'reader-dropcap',
  );

  const renderedHtml = useMemo(
    () =>
      wordLensEnabled && block.type !== 'code'
        ? annotateEnglishHtml(block.html, wordLensLevel, true)
        : block.html,
    [block.id, block.html, block.type, wordLensEnabled, wordLensLevel],
  );

  // 选区标注：在受控正文 DOM 上按文本节点偏移安全包装 <mark>，不写入 HTML 字符串；
  // renderedHtml 变化（单词透镜/块内容）会重置 innerHTML，这里重新套用，保证主题切换/重排后标记仍在。
  useLayoutEffect(() => {
    const root = proseRef.current;
    if (!root) return;
    applySelectionMarks(root, block.id, selections);
  }, [renderedHtml, selections, block.id]);

  const translateLabel = isLoading
    ? '正在翻译本段'
    : error
      ? '重试翻译本段'
      : translated
        ? '本段已有译文'
        : '翻译本段';

  return (
    <div
      className={clsx('reader-block', ttsReading && 'is-tts-reading')}
      data-block-kind={block.type}
      data-block-wrapper-id={block.id}
      data-tts-reading={ttsReading ? 'true' : undefined}
    >
      <div
        className={clsx('reader-source', isHighlighted && 'is-highlighted')}
        data-source-block
        data-block-id={block.id}
        data-block-type={block.type}
      >
        <div
          ref={proseRef}
          className={proseClass}
          lang={lang}
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />

        {hasText ? (
          <div className="reader-actions" role="group" aria-label="段落操作">
            {canTranslate ? (
              <button
                type="button"
                className={clsx(
                  'reader-action-btn',
                  'reader-action-btn--translate',
                  isLoading && 'is-loading',
                  !!translated && !error && 'is-done',
                  !!error && 'is-error',
                )}
                data-action="translate"
                onClick={() => onTranslate(block.id)}
                aria-label={translateLabel}
                aria-pressed={!!translated && !error}
                title={translateLabel}
              >
                {isLoading ? (
                  <Loader2 size={17} strokeWidth={1.9} className="reader-spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={17} strokeWidth={1.9} aria-hidden="true" />
                )}
              </button>
            ) : null}
            <button
              type="button"
              className={clsx('reader-action-btn', 'reader-action-btn--highlight', isHighlighted && 'is-active')}
              data-action="highlight"
              onClick={() => onToggleHighlight(block.id)}
              aria-label={isHighlighted ? '取消划线' : '划线'}
              aria-pressed={isHighlighted}
              title={isHighlighted ? '取消划线' : '划线'}
            >
              <Highlighter size={17} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={clsx(
                'reader-action-btn',
                'reader-action-btn--note',
                (hasNote || editing) && 'is-active',
              )}
              data-action="note"
              onClick={startEditNote}
              aria-label={hasNote ? '编辑笔记' : '添加笔记'}
              aria-pressed={hasNote || editing}
              title={hasNote ? '编辑笔记' : '添加笔记'}
            >
              <MessageSquare size={17} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="reader-note-editor">
          <label className="reader-note-editor-label" htmlFor={`reader-note-input-${block.id}`}>
            <MessageSquare size={13} strokeWidth={1.9} aria-hidden="true" />
            {hasNote ? '编辑笔记' : '写下你的想法'}
          </label>
          <textarea
            id={`reader-note-input-${block.id}`}
            ref={textareaRef}
            className="reader-note-textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onTextareaKeyDown}
            placeholder="这句话让你想到了什么？"
            rows={3}
            spellCheck={false}
          />
          <div className="reader-note-editor-foot">
            <span className="reader-note-hint">Ctrl / ⌘ + Enter 保存 · Esc 取消</span>
            <div className="reader-note-editor-buttons">
              <button type="button" className="reader-btn reader-btn--ghost" onClick={cancelEditNote}>
                取消
              </button>
              <button
                type="button"
                className="reader-btn reader-btn--primary"
                onClick={() => void saveNote()}
                disabled={!draft.trim() || saving}
              >
                {saving ? '保存中…' : '保存笔记'}
              </button>
            </div>
          </div>
        </div>
      ) : hasNote && note ? (
        <div className="reader-note-card">
          <div className="reader-note-card-head">
            <span className="reader-note-card-title">
              <MessageSquare size={13} strokeWidth={1.9} aria-hidden="true" />
              我的笔记
            </span>
            <div className="reader-note-card-actions">
              <button
                type="button"
                className="reader-note-card-btn"
                onClick={startEditNote}
                aria-label="编辑这条笔记"
                title="编辑笔记"
              >
                <Pencil size={13} strokeWidth={1.9} aria-hidden="true" />
                编辑
              </button>
              <button
                type="button"
                className="reader-note-card-btn is-danger"
                onClick={() => onDeleteNote(note)}
                aria-label="删除这条笔记"
                title="删除笔记"
              >
                <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                删除
              </button>
            </div>
          </div>
          <p className="reader-note-card-text">{note.note}</p>
        </div>
      ) : null}

      {showTranslations ? (
        <TranslationBlock
          blockId={block.id}
          translated={translated}
          streamingText={streamingText}
          isLoading={isLoading}
          error={error}
          targetLanguage={targetLanguage}
          modelName={modelName}
          onRetranslate={onRetranslate}
          onCopy={onCopyTranslation}
        />
      ) : null}
    </div>
  );
});

/**
 * 章节正文：章节眉题、标题、预计阅读时间与字数，以及带段落操作 / 笔记 / 内联译文的源块列表。
 */
export default function ChapterView({
  book,
  chapter,
  chapterIndex,
  showTranslations,
  disableDropCap = false,
  isComic = false,
  paged = false,
  selectionAnnotations,
  onSelectionMarkClick,
  targetLanguage,
  modelName,
  translations,
  streaming,
  loading,
  errors,
  highlights,
  notes,
  wordLensEnabled = false,
  wordLensLevel = 'b1',
  ttsBlockId = null,
  onWordLensToggle,
  hasNextChapter,
  nextChapterTitle,
  onNextChapter,
  onTranslate,
  onToggleHighlight,
  onSaveNote,
  onDeleteNote,
  onRetranslate,
  onCopyTranslation,
}: ChapterViewProps) {
  const dropCapBlockId = useMemo(() => {
    if (isComic) return null;
    const firstContent = chapter.blocks.find((b) => b.type !== 'divider' && b.type !== 'image');
    if (!firstContent || firstContent.type !== 'paragraph') return null;
    return /^\s*<p(?:\s[^>]*)?>[A-Za-z\u3400-\u9fff]/.test(firstContent.html) ? firstContent.id : null;
  }, [chapter, isComic]);

  const unit = wordUnit(book.language);
  const minutes = estimateReadingMinutes(chapter.wordCount);
  const proseLang = book.language === 'en' ? 'en' : 'zh-CN';
  const articleRef = useRef<HTMLElement | null>(null);
  const selectionsByBlock = useMemo(() => {
    const map = new Map<number, SelectionAnnotation[]>();
    for (const annotation of selectionAnnotations ?? []) {
      for (const range of annotation.ranges) {
        const list = map.get(range.blockId);
        if (list) {
          if (!list.includes(annotation)) list.push(annotation);
        } else {
          map.set(range.blockId, [annotation]);
        }
      }
    }
    return map;
  }, [selectionAnnotations]);

  useEffect(() => {
    if (paged) return;
    if (ttsBlockId === null || ttsBlockId === undefined) return;
    const el = articleRef.current?.querySelector<HTMLElement>(`[data-block-wrapper-id="${ttsBlockId}"]`);
    if (!el) return;
    try {
      el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } catch {
      el.scrollIntoView();
    }
  }, [ttsBlockId, chapterIndex, paged]);

  const activateLens = (ruby: HTMLElement): boolean => {
    if (!onWordLensToggle) return false;
    const word = ruby.getAttribute('data-word');
    if (!word) return false;
    const rect = ruby.getBoundingClientRect();
    onWordLensToggle(word, {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
    });
    return true;
  };

  const handleBlocksClick = (event: MouseEvent<HTMLDivElement>) => {
    const mark = findSelectionMark(event.target);
    if (mark && onSelectionMarkClick) {
      const live = window.getSelection();
      // 在已有高亮上拖选新文本时不当作点击编辑，交给选区浮层处理
      if (live && !live.isCollapsed) return;
      const id = mark.getAttribute('data-selection-id');
      if (id) {
        const rect = mark.getBoundingClientRect();
        event.preventDefault();
        event.stopPropagation();
        onSelectionMarkClick(id, { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
        return;
      }
    }
    if (!wordLensEnabled) return;
    const ruby = findWordLensRuby(event.target);
    if (ruby && activateLens(ruby)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const handleBlocksKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!wordLensEnabled) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const ruby = findWordLensRuby(event.target);
    if (ruby && activateLens(ruby)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <article
      ref={articleRef}
      className={isComic ? 'reader-chapter reader-chapter--comic' : 'reader-chapter'}
      lang={proseLang}
      data-chapter-index={chapterIndex}
    >
      <header className="reader-chapter-head">
        <p className="reader-eyebrow">{isComic ? `漫画 · 共 ${book.chapters.length} 页` : chapterEyebrow(chapterIndex, book.language)}</p>
        <h1 className="reader-chapter-title">{chapter.title}</h1>
        <p className="reader-chapter-meta">
          {isComic ? (
            <span className="reader-chapter-meta-item">
              第 {chapterIndex + 1} / {book.chapters.length} 页
            </span>
          ) : (
            <>
              <span className="reader-chapter-meta-item">
                <Clock3 size={14} strokeWidth={1.8} aria-hidden="true" />约 {minutes} 分钟
              </span>
              <span className="reader-chapter-meta-dot" aria-hidden="true" />
              <span className="reader-chapter-meta-item">
                {formatCompactNumber(chapter.wordCount)} {unit}
              </span>
            </>
          )}
        </p>
        <div className="reader-chapter-ornament" aria-hidden="true">
          <span />
          <i />
          <span />
        </div>
      </header>

      <div className="reader-blocks" onClick={handleBlocksClick} onKeyDown={handleBlocksKeyDown}>
        {chapter.blocks.map((block) => (
          <BlockView
            key={block.id}
            block={block}
            lang={proseLang}
            wordLensEnabled={wordLensEnabled}
            wordLensLevel={wordLensLevel}
            dropCap={!disableDropCap && dropCapBlockId === block.id}
            showTranslations={showTranslations}
            targetLanguage={targetLanguage}
            modelName={modelName}
            translated={translations[block.id]}
            streamingText={streaming[block.id]}
            isLoading={!!loading[block.id]}
            error={errors[block.id]}
            highlight={highlights.get(block.id)}
            note={notes.get(block.id)}
            selections={selectionsByBlock.get(block.id)}
            ttsReading={ttsBlockId === block.id}
            onTranslate={onTranslate}
            onToggleHighlight={onToggleHighlight}
            onSaveNote={onSaveNote}
            onDeleteNote={onDeleteNote}
            onRetranslate={onRetranslate}
            onCopyTranslation={onCopyTranslation}
          />
        ))}
      </div>

      <footer className="reader-chapter-end">
        <div className="reader-end-mark" aria-hidden="true">
          <span />
          <em>{isComic ? '本页完' : '本章完'}</em>
          <span />
        </div>
        {hasNextChapter ? (
          <button type="button" className="reader-next-chapter" onClick={onNextChapter}>
            <span className="reader-next-chapter-label">{isComic ? '下一页' : '下一章'}</span>
            {nextChapterTitle ? <span className="reader-next-chapter-title">{nextChapterTitle}</span> : null}
            <ArrowRight size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>
        ) : (
          <p className="reader-book-end">{isComic ? `已读完 · 共 ${book.chapters.length} 页` : '全书完 · 感谢你慢慢读完'}</p>
        )}
      </footer>
    </article>
  );
}
