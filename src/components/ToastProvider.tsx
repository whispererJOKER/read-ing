import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, CircleAlert, Info, X } from 'lucide-react';

/** 带视觉的全局 Toast：右上桌面 / 底部居中移动端；可堆叠、自动消失、悬停暂停、手动关闭 */

export type ToastType = 'info' | 'success' | 'error' | 'warning';

export interface ToastOptions {
  type?: ToastType;
  /** 自动消失毫秒数；0 表示不自动关闭 */
  duration?: number;
  title?: string;
}

export type ToastFn = (message: string, options?: ToastOptions | ToastType) => void;

export interface ToastContextValue {
  showToast: ToastFn;
  toast: ToastFn;
  success: (message: string, options?: ToastOptions) => void;
  error: (message: string, options?: ToastOptions) => void;
  info: (message: string, options?: ToastOptions) => void;
  warning: (message: string, options?: ToastOptions) => void;
}

interface ToastRecord {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  duration: number;
  leaving?: boolean;
}

const MAX_TOASTS = 5;
const EXIT_MS = 220;

const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 3800,
  info: 4200,
  warning: 6000,
  error: 7000,
};

const ICONS: Record<ToastType, typeof Info> = {
  success: CheckCircle2,
  error: CircleAlert,
  warning: AlertTriangle,
  info: Info,
};

const ToastContext = createContext<ToastContextValue | null>(null);

let toastSeq = 0;

function normalize(rawMessage: string, options?: ToastOptions | ToastType): { type: ToastType; title?: string; message: string; duration: number } {
  const opts: ToastOptions = typeof options === 'string' ? { type: options } : options ?? {};
  const type: ToastType = opts.type ?? 'info';
  const message = typeof rawMessage === 'string' ? rawMessage : String(rawMessage ?? '');
  const duration = typeof opts.duration === 'number' && Number.isFinite(opts.duration) ? Math.max(0, opts.duration) : DEFAULT_DURATION[type];
  return { type, title: opts.title, message, duration };
}

function ToastItem({ toast, onDismiss }: { toast: ToastRecord; onDismiss: (id: string) => void }) {
  const { id, type, title, message, duration, leaving } = toast;
  const Icon = ICONS[type] ?? Info;

  const timerRef = useRef<number | null>(null);
  const remainingRef = useRef<number>(duration);
  const startedRef = useRef<number>(0);
  const pausedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    if (duration <= 0) return;
    clearTimer();
    startedRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onDismiss(id);
    }, Math.max(0, remainingRef.current));
  }, [clearTimer, duration, id, onDismiss]);

  useEffect(() => {
    remainingRef.current = duration;
    pausedRef.current = false;
    if (duration <= 0) return undefined;
    startTimer();
    return clearTimer;
  }, [duration, startTimer, clearTimer]);

  const handleEnter = () => {
    if (duration <= 0 || pausedRef.current) return;
    pausedRef.current = true;
    clearTimer();
    const elapsed = Date.now() - startedRef.current;
    remainingRef.current = Math.max(0, remainingRef.current - elapsed);
  };

  const handleLeave = () => {
    if (duration <= 0 || !pausedRef.current) return;
    pausedRef.current = false;
    // 悬停到超时后，至少再给 1.4 秒阅读
    remainingRef.current = Math.max(remainingRef.current, 1400);
    startTimer();
  };

  return (
    <div
      className={clsx('toast', `toast--${type}`, leaving && 'is-leaving')}
      role={type === 'error' ? 'alert' : 'status'}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
    >
      <span className="toast-icon" aria-hidden="true">
        <Icon />
      </span>
      <div className="toast-body">
        {title ? <p className="toast-title">{title}</p> : null}
        {message ? <p className="toast-message">{message}</p> : null}
      </div>
      <button type="button" className="toast-close" aria-label="关闭通知" title="关闭通知" onClick={() => onDismiss(id)}>
        <X />
      </button>
      {duration > 0 ? (
        <span
          className="toast-progress"
          aria-hidden="true"
          style={{ animationDuration: `${Math.max(600, duration)}ms` }}
        />
      ) : null}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const exitTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const dismissingRef = useRef<Set<string>>(new Set());

  const dismiss = useCallback((id: string) => {
    if (dismissingRef.current.has(id)) return;
    dismissingRef.current.add(id);
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    const timer = window.setTimeout(() => {
      exitTimersRef.current.delete(timer);
      dismissingRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_MS);
    exitTimersRef.current.add(timer);
  }, []);

  const showToast = useCallback<ToastFn>(
    (message, options) => {
      const { type, title, message: msg, duration } = normalize(message, options);
      if (!msg && !title) return;
      toastSeq += 1;
      const id = `toast-${Date.now().toString(36)}-${toastSeq}`;
      const record: ToastRecord = { id, type, title, message: msg, duration };
      setToasts((prev) => {
        const next = [...prev, record];
        // 超过上限时丢弃最早的记录
        while (next.length > MAX_TOASTS) {
          const idx = next.findIndex((t) => !t.leaving);
          if (idx === -1) break;
          next.splice(idx, 1);
        }
        return next;
      });
    },
    [],
  );

  const value = useMemo<ToastContextValue>(() => {
    const success = (message: string, options?: ToastOptions) => showToast(message, { ...options, type: 'success' });
    const error = (message: string, options?: ToastOptions) => showToast(message, { ...options, type: 'error' });
    const info = (message: string, options?: ToastOptions) => showToast(message, { ...options, type: 'info' });
    const warning = (message: string, options?: ToastOptions) => showToast(message, { ...options, type: 'warning' });
    return { showToast, toast: showToast, success, error, info, warning };
  }, [showToast]);

  const viewport =
    typeof document !== 'undefined'
      ? createPortal(
          <div className="toast-viewport" aria-live="polite" aria-atomic="false" aria-label="通知">
            {toasts.map((t) => (
              <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {viewport}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // 理论上不应发生（App 根节点已包裹 ToastProvider）；提供安全降级避免崩溃
    const fallback: ToastFn = () => {};
    return {
      showToast: fallback,
      toast: fallback,
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {},
    };
  }
  return ctx;
}

export default ToastProvider;
