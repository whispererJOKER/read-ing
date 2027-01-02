import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Highlighter,
  Languages,
  Loader2,
  MessageSquare,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AIConfig, SelectionAnnotation, SelectionHighlightColor } from '../../types';
import { TARGET_LANGUAGES, isAIConfigured, isAbortError, translateText } from '../../lib/ai';
import { SELECTION_COLOR_OPTIONS, type SelectionDraft } from '../../lib/selection';
import { lookupBundledDictionary, type BundledDictionaryHit } from '../../lib/bundledDictionary';
import type { SelectionUiState } from './useReaderSelection';

export interface SelectionPopoverProps {
  state: SelectionUiState;
  annotation?: SelectionAnnotation | null;
  onSaveNew(draft: SelectionDraft, color: SelectionHighlightColor, note: string): Promise<void> | void;
  onUpdate(id: string, patch: { color?: SelectionHighlightColor; note?: string | null }): Promise<void> | void;
  onDelete(id: string): Promise<void> | void;
  onClose(): void;
  onCopyText?(text: string): Promise<boolean | void> | void;
  onAddVocabulary?(payload: {
    word: string;
    quote: string;
    contextBefore: string;
    contextAfter: string;
    blockId: number | null;
  }): Promise<void> | void;
  legacyTarget?: { blockId: number; highlighted: boolean; note?: string } | null;
  onToggleLegacyHighlight?(blockId: number): Promise<void> | void;
  onSaveLegacyNote?(blockId: number, note: string): Promise<void> | void;
  onTranslateLegacyBlock?(blockId: number): void;
  ai?: AIConfig | null;
  bookTitle?: string;
  chapterTitle?: string;
  onOpenAiSettings?(): void;
}

/** 选区浮层：高亮/笔记、复制、收藏生词、多目标语言翻译，以及整段划线/笔记的统一入口。 */
export default function SelectionPopover({
  state,
  annotation,
  onSaveNew,
  onUpdate,
  onDelete,
  onClose,
  onCopyText,
  onAddVocabulary,
  legacyTarget,
  onToggleLegacyHighlight,
  onSaveLegacyNote,
  onTranslateLegacyBlock,
  ai,
  bookTitle,
  chapterTitle,
  onOpenAiSettings,
}: SelectionPopoverProps) {
  const isEdit = state.mode === 'edit';
  const [color, setColor] = useState<SelectionHighlightColor>(annotation?.color ?? 'yellow');
  const [note, setNote] = useState<string>(annotation?.note ?? '');
  const [showNote, setShowNote] = useState<boolean>(isEdit || !!annotation?.note);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [vocabAdded, setVocabAdded] = useState(false);
  const [showTranslate, setShowTranslate] = useState(false);
  const [showLegacyNote, setShowLegacyNote] = useState(false);
  const [legacyNote, setLegacyNote] = useState(legacyTarget?.note ?? '');
  const defaultLang = (() => {
    const lang = ai?.targetLanguage ?? '简体中文';
    return (TARGET_LANGUAGES as readonly string[]).includes(lang) ? lang : '简体中文';
  })();
  const [languages, setLanguages] = useState<string[]>([defaultLang]);
  const [translating, setTranslating] = useState(false);
  const [translateResults, setTranslateResults] = useState<Record<string, string>>({});
  const [translateErrors, setTranslateErrors] = useState<Record<string, string>>({});
  const [offlineHit, setOfflineHit] = useState<BundledDictionaryHit | null>(null);
  const [offlineLookupDone, setOfflineLookupDone] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const quote = state.mode === 'new' ? state.draft?.quote ?? '' : annotation?.quote ?? '';

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    },
    [],
  );

  // 长按选区优先查同源内置词典；这里只查单个英文词，中文或短语不会被误当成英文候选。
  useEffect(() => {
    let active = true;
    setOfflineHit(null);
    setOfflineLookupDone(false);
    const term = quote.trim().replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
    if (!term || /\s/.test(term) || !/^[A-Za-z]+(?:['-][A-Za-z]+)*$/.test(term)) {
      setOfflineLookupDone(true);
      return () => {
        active = false;
      };
    }
    void lookupBundledDictionary(term)
      .catch(() => null)
      .then((hit) => {
        if (!active) return;
        setOfflineHit(hit);
        setOfflineLookupDone(true);
      });
    return () => {
      active = false;
    };
  }, [quote]);

  const layout = useMemo(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const width = Math.max(260, Math.min(380, vw - 16));
    const center = (state.anchor.left + state.anchor.right) / 2;
    const left = Math.max(width / 2 + 8, Math.min(vw - width / 2 - 8, center));
    const above = state.anchor.top > 280;
    const top = above ? state.anchor.top - 10 : Math.max(12, Math.min(vh - 250, state.anchor.bottom + 10));
    const maxHeight = above
      ? Math.max(180, Math.min(vh - 24, state.anchor.top - 16))
      : Math.max(180, Math.min(vh - 24, vh - state.anchor.bottom - 16));
    return { left, top, width, above, maxHeight };
  }, [state.anchor, state.seq]);

  const quotePreview = quote.length > 84 ? `${quote.slice(0, 84)}…` : quote;
  const draftBefore = state.mode === 'new' ? state.draft?.contextBefore ?? '' : annotation?.contextBefore ?? '';
  const draftAfter = state.mode === 'new' ? state.draft?.contextAfter ?? '' : annotation?.contextAfter ?? '';
  const targetBlockId =
    state.mode === 'new'
      ? state.draft?.ranges[0]?.blockId ?? null
      : annotation?.ranges[0]?.blockId ?? legacyTarget?.blockId ?? null;
  const activeLegacy =
    legacyTarget && targetBlockId !== null && legacyTarget.blockId === targetBlockId ? legacyTarget : legacyTarget ?? null;
  const aiReady = !!ai && isAIConfigured(ai);

  const run = async (task: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (err) {
      console.warn('[readest] 保存选区标注失败', err);
    } finally {
      setBusy(false);
    }
  };

  const applyColor = (nextColor: SelectionHighlightColor) => {
    void run(async () => {
      setColor(nextColor);
      if (isEdit && annotation) {
        await onUpdate(annotation.id, { color: nextColor });
        return;
      }
      if (state.mode === 'new' && state.draft) {
        await onSaveNew(state.draft, nextColor, note.trim());
        onClose();
      }
    });
  };

  const saveNote = () => {
    void run(async () => {
      if (isEdit && annotation) {
        await onUpdate(annotation.id, { note: note.trim() || null });
        onClose();
        return;
      }
      if (state.mode === 'new' && state.draft) {
        await onSaveNew(state.draft, color, note.trim());
        onClose();
      }
    });
  };

  const remove = () => {
    if (!annotation) return;
    void run(async () => {
      await onDelete(annotation.id);
      onClose();
    });
  };

  const copyQuote = () => {
    if (!quote || !onCopyText) return;
    void (async () => {
      const ok = await onCopyText(quote);
      if (ok !== false) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
      }
    })();
  };

  const addVocabulary = () => {
    const word = quote.replace(/\s+/g, ' ').trim();
    if (!word || !onAddVocabulary) return;
    void (async () => {
      try {
        await onAddVocabulary({
          word,
          quote,
          contextBefore: draftBefore,
          contextAfter: draftAfter,
          blockId: targetBlockId,
        });
        setVocabAdded(true);
      } catch {
        /* ReaderPage 已提示错误 */
      }
    })();
  };

  const toggleLanguage = (lang: string) => {
    setLanguages((prev) => (prev.includes(lang) ? prev.filter((item) => item !== lang) : [...prev, lang]));
  };

  const runTranslate = () => {
    const text = quote.trim();
    if (!text || translating) return;
    if (!aiReady || !ai) {
      onOpenAiSettings?.();
      return;
    }
    if (languages.length === 0) return;
    const targets = TARGET_LANGUAGES.filter((lang) => languages.includes(lang));
    const ordered = targets.length > 0 ? targets : languages;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setTranslating(true);
    setTranslateErrors({});
    setTranslateResults((prev) => {
      const next = { ...prev };
      for (const lang of ordered) delete next[lang];
      return next;
    });
    void (async () => {
      const settled = await Promise.all(
        ordered.map(async (lang) => {
          try {
            const result = await translateText(ai, text, {
              targetLanguage: lang,
              customPrompt: ai.customPrompt,
              bookTitle,
              chapterTitle,
              signal: controller.signal,
            });
            return { lang, text: result };
          } catch (err) {
            if (controller.signal.aborted || isAbortError(err)) return { lang, aborted: true };
            return { lang, error: err instanceof Error && err.message ? err.message : '翻译失败，请稍后重试。' };
          }
        }),
      );
      if (controller.signal.aborted) return;
      const results: Record<string, string> = {};
      const errors: Record<string, string> = {};
      for (const item of settled) {
        if ('text' in item && item.text) results[item.lang] = item.text;
        else if ('error' in item && item.error) errors[item.lang] = item.error;
      }
      setTranslateResults((prev) => ({ ...prev, ...results }));
      setTranslateErrors(errors);
      setTranslating(false);
      if (controllerRef.current === controller) controllerRef.current = null;
    })();
  };

  const saveLegacyNote = () => {
    if (targetBlockId === null || !onSaveLegacyNote) return;
    const text = legacyNote.trim();
    if (!text) return;
    void run(async () => {
      await onSaveLegacyNote(targetBlockId, text);
      setShowLegacyNote(false);
      onClose();
    });
  };

  return (
    <div
      className={clsx('selection-popover', layout.above && 'is-above')}
      data-selection-popover
      data-selection-mode={state.mode}
      role="dialog"
      aria-label={isEdit ? '编辑标注' : '文本标注'}
      style={{
        left: `${layout.left}px`,
        top: `${layout.top}px`,
        width: `${layout.width}px`,
        maxHeight: `${layout.maxHeight}px`,
        overflowY: 'auto',
        transform: layout.above ? 'translate(-50%, -100%)' : 'translateX(-50%)',
      }}
      onMouseDown={(event) => {
        const target = event.target as HTMLElement | null;
        if (target && typeof target.closest === 'function' && target.closest('textarea, input')) return;
        event.preventDefault();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {quotePreview ? (
        <p className="selection-popover-quote" data-selection-quote>
          “{quotePreview}”
        </p>
      ) : null}
      {offlineHit ? (
        <section className="selection-offline-dictionary" data-selection-offline-dictionary aria-label="离线英汉词典">
          <div className="selection-offline-dictionary-title">离线英汉词典 · {offlineHit.word}</div>
          {offlineHit.senses.slice(0, 4).map((sense, index) => (
            <div key={`${sense.pos}-${index}`} className="selection-offline-dictionary-sense">
              {sense.pos ? <span>{sense.pos}</span> : null} {sense.translations.join('、')}
            </div>
          ))}
        </section>
      ) : offlineLookupDone ? (
        <p className="selection-offline-dictionary-empty" data-selection-offline-miss role="status">
          未命中内置离线词典；可使用下方“翻译选区”或“AI”入口（均需你主动点击）。
        </p>
      ) : null}
      <div className="selection-colors" role="group" aria-label="高亮颜色">
        {SELECTION_COLOR_OPTIONS.map((option) => {
          const active = color === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className={clsx('selection-color-btn', active && 'is-active')}
              data-selection-color={option.id}
              aria-label={`${option.label}高亮`}
              aria-pressed={active}
              title={option.label}
              disabled={busy}
              onClick={() => applyColor(option.id)}
            >
              <span className="selection-color-dot" style={{ background: option.hex }} aria-hidden="true" />
            </button>
          );
        })}
        {isEdit ? (
          <button
            type="button"
            className="selection-popover-action is-danger"
            data-selection-delete
            disabled={busy || !annotation}
            onClick={remove}
            aria-label="删除标注"
            title="删除标注"
          >
            <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
            删除
          </button>
        ) : (
          <button
            type="button"
            className={clsx('selection-popover-action', showNote && 'is-active')}
            data-selection-note-toggle
            aria-expanded={showNote}
            onClick={() => setShowNote((prev) => !prev)}
          >
            <MessageSquare size={14} strokeWidth={1.9} aria-hidden="true" />
            笔记
          </button>
        )}
      </div>

      <div className="selection-quick-actions" role="group" aria-label="选区工具">
        <button
          type="button"
          className="selection-popover-action is-compact"
          data-selection-copy
          onClick={copyQuote}
          disabled={!quote}
          title="显式复制选区文本"
        >
          {copied ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.9} aria-hidden="true" />}
          {copied ? '已复制' : '复制'}
        </button>
        <button
          type="button"
          className={clsx('selection-popover-action is-compact', vocabAdded && 'is-active')}
          data-selection-vocab
          onClick={addVocabulary}
          disabled={vocabAdded || !quote || !onAddVocabulary}
          title="加入生词本（离线保存，无需联网）"
        >
          {vocabAdded ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <BookOpen size={14} strokeWidth={1.9} aria-hidden="true" />}
          {vocabAdded ? '已收藏' : '收藏生词'}
        </button>
        <button
          type="button"
          className={clsx('selection-popover-action is-compact', showTranslate && 'is-active')}
          data-selection-translate-toggle
          aria-expanded={showTranslate}
          onClick={() => setShowTranslate((prev) => !prev)}
        >
          <Languages size={14} strokeWidth={1.9} aria-hidden="true" />
          翻译选区
        </button>
      </div>

      {targetBlockId !== null && onToggleLegacyHighlight ? (
        <div className="selection-legacy-actions" role="group" aria-label="整段操作">
          <span className="selection-legacy-label">整段</span>
          <button
            type="button"
            className={clsx('selection-popover-action is-compact', activeLegacy?.highlighted && 'is-active')}
            data-legacy-highlight
            disabled={busy}
            onClick={() => void run(async () => { await onToggleLegacyHighlight(targetBlockId); })}
            title="为该段添加或取消整段划线（旧版整段标注，仍保存在 annotations）"
          >
            <Highlighter size={14} strokeWidth={1.9} aria-hidden="true" />
            {activeLegacy?.highlighted ? '取消划线' : '整段划线'}
          </button>
          <button
            type="button"
            className={clsx('selection-popover-action is-compact', showLegacyNote && 'is-active')}
            data-legacy-note-toggle
            aria-expanded={showLegacyNote}
            disabled={!onSaveLegacyNote}
            onClick={() => {
              setLegacyNote(activeLegacy?.note ?? '');
              setShowLegacyNote((prev) => !prev);
            }}
            title="为该段添加或编辑整段笔记（旧版整段笔记，仍保存在 annotations）"
          >
            <MessageSquare size={14} strokeWidth={1.9} aria-hidden="true" />
            {activeLegacy?.note ? '编辑整段笔记' : '整段笔记'}
          </button>
          {onTranslateLegacyBlock ? (
            <button
              type="button"
              className="selection-popover-action is-compact"
              data-legacy-translate
              onClick={() => {
                onClose();
                onTranslateLegacyBlock(targetBlockId);
              }}
              title="翻译整段原文（AI 面板与译文卡片保留）"
            >
              <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
              翻译本段
            </button>
          ) : null}
        </div>
      ) : null}

      {showNote ? (
        <div className="selection-note-editor">
          <textarea
            className="selection-note-input"
            data-selection-note-input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="写下你对这段文字的想法…"
            rows={3}
            spellCheck={false}
            aria-label="选区笔记"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
              }
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                saveNote();
              }
            }}
          />
          <div className="selection-note-foot">
            <span className="selection-note-hint">Ctrl / ⌘ + Enter 保存</span>
            <button
              type="button"
              className="selection-note-save"
              data-selection-note-save
              disabled={busy || (isEdit && !annotation) || (!isEdit && !note.trim())}
              onClick={saveNote}
            >
              {busy ? '保存中…' : '保存笔记'}
            </button>
          </div>
        </div>
      ) : !isEdit ? (
        <p className="selection-popover-hint">点色块直接高亮，或添加笔记、收藏生词、翻译选区</p>
      ) : null}

      {showLegacyNote ? (
        <div className="selection-note-editor" data-legacy-note-editor>
          <textarea
            className="selection-note-input"
            data-legacy-note-input
            value={legacyNote}
            onChange={(event) => setLegacyNote(event.target.value)}
            placeholder="为整段写下想法…"
            rows={3}
            spellCheck={false}
            aria-label="整段笔记"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setShowLegacyNote(false);
              }
            }}
          />
          <div className="selection-note-foot">
            <span className="selection-note-hint">保存为旧版整段笔记（annotations）</span>
            <button
              type="button"
              className="selection-note-save"
              data-legacy-note-save
              disabled={busy || !legacyNote.trim()}
              onClick={saveLegacyNote}
            >
              {busy ? '保存中…' : '保存整段笔记'}
            </button>
          </div>
        </div>
      ) : null}

      {showTranslate ? (
        <div className="selection-translate-panel" data-selection-translate-panel>
          {!aiReady ? (
            <div className="selection-translate-setup">
              <span>翻译选区需要先配置你自己的 AI 接口（仅发送选区文本）。</span>
              <button type="button" className="selection-popover-action is-compact" onClick={() => onOpenAiSettings?.()} data-selection-ai-setup>
                配置 AI 翻译
              </button>
            </div>
          ) : (
            <>
              <div className="selection-translate-head">
                <span>目标语言（可多选）</span>
                <button
                  type="button"
                  className="selection-translate-run"
                  data-selection-translate-run
                  disabled={translating || languages.length === 0}
                  onClick={runTranslate}
                >
                  {translating ? <Loader2 size={13} className="reader-spin" aria-hidden="true" /> : <Languages size={13} strokeWidth={1.9} aria-hidden="true" />}
                  {translating ? '翻译中…' : `翻译 ${languages.length} 种语言`}
                </button>
              </div>
              <div className="selection-lang-chips" role="group" aria-label="目标语言">
                {TARGET_LANGUAGES.map((lang) => {
                  const active = languages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      className={clsx('selection-lang-chip', active && 'is-active')}
                      aria-pressed={active}
                      data-selection-lang={lang}
                      onClick={() => toggleLanguage(lang)}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
              {translating ? <p className="selection-translate-hint">正在调用你配置的接口，可关闭浮层取消。</p> : null}
              {Object.keys(translateErrors).length > 0 ? (
                <div className="selection-translate-error" role="alert">
                  <AlertCircle size={13} strokeWidth={1.9} aria-hidden="true" />
                  <span>{Object.values(translateErrors)[0]}</span>
                </div>
              ) : null}
              {Object.entries(translateResults).map(([lang, text]) => (
                <div key={lang} className="selection-translate-result" data-selection-translation={lang}>
                  <div className="selection-translate-result-head">
                    <strong>{lang}</strong>
                    {onCopyText ? (
                      <button
                        type="button"
                        className="selection-popover-action is-compact"
                        onClick={() => void onCopyText(text)}
                        title="复制此译文"
                        data-selection-translation-copy={lang}
                      >
                        <Copy size={12} strokeWidth={1.9} aria-hidden="true" />
                        复制
                      </button>
                    ) : null}
                  </div>
                  <p>{text}</p>
                </div>
              ))}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
