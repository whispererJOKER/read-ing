import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { SelectionDraft } from '../../lib/selection';
import { extractSelectionDraft } from './selectionDom';

export interface SelectionAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SelectionUiState {
  mode: 'new' | 'edit';
  seq: number;
  draft?: SelectionDraft;
  annotationId?: string;
  anchor: SelectionAnchorRect;
}

interface PointerTrack {
  id: number;
  pointerType: 'mouse' | 'touch';
  insideContainer: boolean;
  inPopover: boolean;
}

export interface ReaderSelectionApi {
  state: SelectionUiState | null;
  close(): void;
  openEdit(annotationId: string, rect: SelectionAnchorRect): void;
  /** 本次点击是否用于关闭浮层/选择（应吞掉、不翻页）；读取后自动复位 */
  consumeSuppressedClick(): boolean;
}

/**
 * 监听阅读正文的鼠标/触屏文本选择并维护浮层状态：
 * - 鼠标拖选：pointerup 后显示；触屏：selectionchange / touchend 防抖 320ms 后显示，避免与原生选区手柄冲突；
 * - 在浮层外按下指针或滚动时关闭；不干扰浮层内输入笔记；
 * - 与翻页的手势冲突由 ReaderPage 结合 consumeSuppressedClick / 非折叠选区判断处理。
 */
export function useReaderSelection(options: {
  containerRef: RefObject<HTMLElement | null>;
  blocks: Array<{ id: number }>;
  enabled: boolean;
}): ReaderSelectionApi {
  const { containerRef, blocks, enabled } = options;
  const [state, setState] = useState<SelectionUiState | null>(null);
  const stateRef = useRef<SelectionUiState | null>(null);
  stateRef.current = state;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const seqRef = useRef(0);
  const pointerRef = useRef<PointerTrack | null>(null);
  const lastPointerTypeRef = useRef<'mouse' | 'touch'>('mouse');
  const debounceRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const close = useCallback(() => {
    setState((prev) => (prev ? null : prev));
  }, []);

  const openEdit = useCallback((annotationId: string, rect: SelectionAnchorRect) => {
    seqRef.current += 1;
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
    setState({ mode: 'edit', seq: seqRef.current, annotationId, anchor: rect });
  }, []);

  const consumeSuppressedClick = useCallback((): boolean => {
    const value = suppressClickRef.current;
    suppressClickRef.current = false;
    return value;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const evaluate = () => {
      if (!enabledRef.current) return;
      const container = containerRef.current;
      if (!container) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && typeof active.closest === 'function' && active.closest('[data-selection-popover]')) return;
      const sel = window.getSelection();
      const current = stateRef.current;
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        if (current && current.mode === 'new') setState(null);
        return;
      }
      if (current && current.mode === 'edit') return;
      const range = sel.getRangeAt(0);
      const draft = extractSelectionDraft(container, range, blocksRef.current);
      if (!draft) {
        if (current && current.mode === 'new') setState(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      const rects = range.getClientRects();
      const first = rect.width > 0 && rect.height > 0 ? rect : rects.length > 0 ? rects[0] : rect;
      if (!first || (first.width === 0 && first.height === 0)) return;
      const prevDraft = current && current.mode === 'new' ? current.draft : undefined;
      if (
        prevDraft &&
        prevDraft.quote === draft.quote &&
        JSON.stringify(prevDraft.ranges) === JSON.stringify(draft.ranges)
      ) {
        return;
      }
      seqRef.current += 1;
      setState({
        mode: 'new',
        seq: seqRef.current,
        draft,
        anchor: { left: first.left, top: first.top, right: first.right, bottom: first.bottom },
      });
    };
    const scheduleEvaluate = (delay: number) => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        evaluate();
      }, delay);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      const inPopover = !!(target && typeof target.closest === 'function' && target.closest('[data-selection-popover]'));
      const container = containerRef.current;
      const insideContainer = !!(container && target && container.contains(target));
      const pointerType: 'mouse' | 'touch' = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse';
      lastPointerTypeRef.current = pointerType;
      pointerRef.current = { id: event.pointerId, pointerType, insideContainer, inPopover };
      const hadPopover = !!stateRef.current;
      suppressClickRef.current = hadPopover && !inPopover;
      if (hadPopover && !inPopover) setState(null);
    };
    const onPointerUp = (event: PointerEvent) => {
      const track = pointerRef.current;
      if (!track || track.id !== event.pointerId) return;
      pointerRef.current = null;
      const inside = track.insideContainer;
      const type = track.pointerType;
      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      if (type === 'touch') {
        scheduleEvaluate(320);
        return;
      }
      if (inside) scheduleEvaluate(0);
    };
    const onPointerCancel = () => {
      pointerRef.current = null;
    };
    const onSelectionChange = () => {
      if (!enabledRef.current) return;
      const track = pointerRef.current;
      if (track && track.pointerType === 'mouse') return;
      scheduleEvaluate(lastPointerTypeRef.current === 'touch' ? 320 : 160);
    };
    const onTouchEnd = () => {
      scheduleEvaluate(320);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift' || event.key.startsWith('Arrow')) scheduleEvaluate(80);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (stateRef.current) {
        event.preventDefault();
        event.stopPropagation();
        setState(null);
      }
    };
    const onResize = () => {
      if (stateRef.current) setState(null);
    };
    const onContainerScroll = () => {
      if (stateRef.current) setState(null);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('touchend', onTouchEnd, true);
    document.addEventListener('touchcancel', onTouchEnd, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    const container = containerRef.current;
    container?.addEventListener('scroll', onContainerScroll, { passive: true });
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('touchcancel', onTouchEnd, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      container?.removeEventListener('scroll', onContainerScroll);
    };
  }, [containerRef, enabled]);

  return { state, close, openEdit, consumeSuppressedClick };
}
