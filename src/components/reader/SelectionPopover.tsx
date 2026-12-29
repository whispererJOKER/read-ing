import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { MessageSquare, Trash2 } from 'lucide-react';
import type { SelectionAnnotation, SelectionHighlightColor } from '../../types';
import { SELECTION_COLOR_OPTIONS, type SelectionDraft } from '../../lib/selection';
import type { SelectionUiState } from './useReaderSelection';

export interface SelectionPopoverProps {
  state: SelectionUiState;
  annotation?: SelectionAnnotation | null;
  onSaveNew(draft: SelectionDraft, color: SelectionHighlightColor, note: string): Promise<void> | void;
  onUpdate(id: string, patch: { color?: SelectionHighlightColor; note?: string | null }): Promise<void> | void;
  onDelete(id: string): Promise<void> | void;
  onClose(): void;
}

/** 选区浮层：新建高亮/笔记，或编辑已有高亮的颜色、笔记与删除。 */
export default function SelectionPopover({
  state,
  annotation,
  onSaveNew,
  onUpdate,
  onDelete,
  onClose,
}: SelectionPopoverProps) {
  const isEdit = state.mode === 'edit';
  const [color, setColor] = useState<SelectionHighlightColor>(annotation?.color ?? 'yellow');
  const [note, setNote] = useState<string>(annotation?.note ?? '');
  const [showNote, setShowNote] = useState<boolean>(isEdit || !!annotation?.note);
  const [busy, setBusy] = useState(false);

  const layout = useMemo(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const width = Math.max(240, Math.min(340, vw - 16));
    const center = (state.anchor.left + state.anchor.right) / 2;
    const left = Math.max(width / 2 + 8, Math.min(vw - width / 2 - 8, center));
    const above = state.anchor.top > 230;
    const top = above ? state.anchor.top - 10 : Math.max(12, Math.min(vh - 250, state.anchor.bottom + 10));
    return { left, top, width, above };
  }, [state.anchor, state.seq]);

  const quote = state.mode === 'new' ? state.draft?.quote ?? '' : annotation?.quote ?? '';
  const quotePreview = quote.length > 84 ? `${quote.slice(0, 84)}…` : quote;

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
        <p className="selection-popover-hint">点色块直接高亮，或添加笔记</p>
      ) : null}
    </div>
  );
}
