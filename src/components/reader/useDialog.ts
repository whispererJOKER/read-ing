import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    return el.getClientRects().length > 0 || el.offsetParent !== null;
  });
}

export interface UseDialogOptions {
  /** 是否把 Tab 焦点限制在面板内（抽屉 / 模态框开启；轻量 popover 关闭） */
  trapFocus?: boolean;
  /** 打开时自动聚焦面板容器（而不是首个可聚焦元素） */
  initialFocusPanel?: boolean;
}

/**
 * 弹层通用行为：打开时记录并移动焦点、Esc 关闭、可选焦点陷阱、关闭后恢复焦点。
 * 监听挂在 document 捕获阶段，确保 Esc 关闭最上层弹层且不被其它快捷键拦截。
 */
export function useDialog(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  opts: UseDialogOptions = {},
): void {
  const { trapFocus = true, initialFocusPanel = false } = opts;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const trapRef = useRef(trapFocus);
  trapRef.current = trapFocus;
  const initialRef = useRef(initialFocusPanel);
  initialRef.current = initialFocusPanel;

  useEffect(() => {
    if (!open) return;
    if (typeof document === 'undefined') return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    let rafId = 0;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        const panel = panelRef.current;
        if (!panel) return;
        if (initialRef.current) {
          panel.focus({ preventScroll: true });
          return;
        }
        const focusables = getFocusable(panel);
        const target = focusables[0] ?? panel;
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      });
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !trapRef.current) return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = getFocusable(panel);
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!active || !panel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown, true);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {
          previouslyFocused.focus();
        }
      }
    };
  }, [open, panelRef]);
}
