import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { X } from 'lucide-react';

export interface ModalProps {
  open?: boolean;
  title?: ReactNode;
  onClose?: () => void;
  children?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | string;
  className?: string;
  description?: ReactNode;
  footer?: ReactNode;
  /** 隐藏右上角关闭按钮（例如强制确认场景） */
  hideCloseButton?: boolean;
  /** 无 title 时的可访问名称 */
  ariaLabel?: string;
}

const SIZES = new Set(['sm', 'md', 'lg', 'xl']);
const EXIT_MS = 190;

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null,
  );
}

/**
 * 通用弹窗：portal 到 body、焦点管理（自动聚焦 + Tab 循环 + 关闭后归还焦点）、
 * Esc 与点击遮罩关闭、锁定背景滚动、进出场动效。
 */
export default function Modal({
  open = false,
  title,
  onClose,
  children,
  size = 'md',
  className,
  description,
  footer,
  hideCloseButton = false,
  ariaLabel,
}: ModalProps) {
  const reactId = useId();
  const titleId = `${reactId}-title`;
  const descId = `${reactId}-desc`;

  const [rendered, setRendered] = useState<boolean>(open);
  const [closing, setClosing] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const downOnBackdropRef = useRef(false);

  // 打开 / 关闭（含退场动画）生命周期
  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return undefined;
    }
    if (!rendered) return undefined;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  // 锁定背景滚动（补偿滚动条宽度，避免布局跳动）
  useEffect(() => {
    if (!open) return undefined;
    const body = document.body;
    const prevOverflow = body.style.overflow;
    const prevPaddingRight = body.style.paddingRight;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    return () => {
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPaddingRight;
    };
  }, [open]);

  // 焦点：打开时移入弹窗，关闭时归还
  useEffect(() => {
    if (!open) return undefined;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
      const target = preferred ?? dialog;
      target.focus({ preventScroll: true });
    }, 20);
    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      if (prev && document.contains(prev)) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // 键盘：Esc 关闭、Tab 焦点循环（仅最上层弹窗响应）
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      const roots = document.querySelectorAll('.modal-root');
      if (roots.length > 0 && roots[roots.length - 1] !== rootRef.current) return;

      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const items = getFocusable(dialog);
        if (items.length === 0) {
          event.preventDefault();
          dialog.focus({ preventScroll: true });
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const inside = active ? dialog.contains(active) : false;
        if (event.shiftKey) {
          if (!inside || active === first || active === dialog) {
            event.preventDefault();
            last.focus();
          }
        } else if (!inside || active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [open]);

  const handleBackdropMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    downOnBackdropRef.current = event.target === event.currentTarget;
  }, []);

  const handleBackdropClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (downOnBackdropRef.current && event.target === event.currentTarget) {
        onCloseRef.current?.();
      }
      downOnBackdropRef.current = false;
    },
    [],
  );

  // 点击滚动容器空白处（弹窗外的遮罩区域）关闭；拖动滚动条时不触发
  const handleScrollMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    downOnBackdropRef.current = event.target === event.currentTarget;
  }, []);

  const handleScrollClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const wasDown = downOnBackdropRef.current;
    downOnBackdropRef.current = false;
    if (!wasDown || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const onScrollbar =
      event.clientX - rect.left > event.currentTarget.clientWidth ||
      event.clientY - rect.top > event.currentTarget.clientHeight;
    if (onScrollbar) return;
    onCloseRef.current?.();
  }, []);

  if (!rendered || typeof document === 'undefined') return null;

  const sizeClass = SIZES.has(size) ? `modal--${size}` : 'modal--md';
  const extraClass = SIZES.has(size) ? undefined : size;
  const showHeader = title != null || description != null || (onClose && !hideCloseButton);
  const showClose = Boolean(onClose) && !hideCloseButton;
  const hasFooter = footer != null;

  return createPortal(
    <div ref={rootRef} className={clsx('modal-root', closing && 'is-closing')}>
      <div
        className="modal-backdrop"
        aria-hidden="true"
        onMouseDown={handleBackdropMouseDown}
        onClick={handleBackdropClick}
      />
      <div className="modal-scroll" onMouseDown={handleScrollMouseDown} onClick={handleScrollClick}>
        <div
          ref={dialogRef}
          className={clsx('modal', sizeClass, extraClass, className)}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title != null ? titleId : undefined}
          aria-describedby={description != null ? descId : undefined}
          aria-label={title == null ? ariaLabel ?? '对话框' : undefined}
          tabIndex={-1}
        >
          {showHeader ? (
            <header className={clsx('modal-head', title == null && 'modal-head--plain')}>
              <div className="modal-head-text">
                {title != null ? (
                  <h2 id={titleId} className="modal-title">
                    {title}
                  </h2>
                ) : null}
                {description != null ? (
                  <p id={descId} className="modal-desc">
                    {description}
                  </p>
                ) : null}
              </div>
              {showClose ? (
                <button type="button" className="icon-btn modal-close" aria-label="关闭对话框" onClick={onClose}>
                  <X />
                </button>
              ) : null}
            </header>
          ) : null}
          {children != null ? <div className="modal-body">{children}</div> : null}
          {hasFooter ? <footer className="modal-foot">{footer}</footer> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
