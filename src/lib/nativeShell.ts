// Capacitor 原生壳基础行为：Android 物理返回键。
//
// 仅在原生环境（Capacitor.isNativePlatform()）注册一次 @capacitor/app 的 backbutton 监听；
// Web / PWA 直接返回，不产生任何副作用。不依赖 react-router hooks，只用 DOM + History。
//
// 返回键策略：
//   1. 有可见的弹层 / 抽屉 / popover → 派发 Escape 键盘事件，让现有组件自行关闭
//      （不直接 history.back()，避免在阅读器抽屉打开时离开阅读器）；
//   2. 没有弹层且处于书库根路由（'#/'、'#'、''）→ App.exitApp() 退出应用；
//   3. 没有弹层且在子路由（'#/read/...'、'#/stats'、'#/settings' 等）→ history.back()；
//      若没有可回退的历史（history.length <= 1）则把 hash 设为 '#/' 回到书库，避免卡死。
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** 检测弹层 / 抽屉的通用选择器（覆盖 Modal、阅读器抽屉、AI 弹层及常见约定）。 */
const OVERLAY_SELECTOR = [
  '[data-readest-overlay]',
  '[aria-modal="true"]',
  '[role="dialog"]',
  '[data-ai-popover]',
  '[data-ai-modal]',
  '[data-toc-drawer]',
  '[data-appearance-drawer]',
  '.modal-root',
  '.reader-overlay',
  '.reader-ai-layer',
  '.reader-sheet',
  '[data-state="open"]',
  '.drawer',
].join(',');

function parentWindow(el: Element): Window {
  return el.ownerDocument?.defaultView ?? window;
}

/** 过滤隐藏元素：display:none / visibility:hidden（含祖先）、hidden、aria-hidden、inert。 */
function isVisibleOverlay(el: Element): boolean {
  if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return false;
  if (!el.isConnected) return false;
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;

  const win = parentWindow(el);
  if (typeof win.getComputedStyle !== 'function') return true;

  for (
    let node: Element | null = el;
    node && node !== el.ownerDocument?.documentElement;
    node = node.parentElement
  ) {
    const style = win.getComputedStyle(node);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }
  }
  return true;
}

/** 当前是否存在用户可见的弹层 / 抽屉 / popover。 */
export function hasOpenOverlay(): boolean {
  if (typeof document === 'undefined') return false;
  const candidates = document.querySelectorAll(OVERLAY_SELECTOR);
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    if (isVisibleOverlay(candidates[i])) return true;
  }
  return false;
}

/** 把 hash 还原成路径：'#/stats?x=1' → '/stats'；'#' / '' / '#/' → '/'。 */
function hashToPath(hash: string): string {
  const raw = String(hash ?? '').replace(/^#/, '');
  const path = raw.split('?')[0] || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/** 是否书库根路由（'#/'、'#'、''；忽略尾部斜杠与查询串）。 */
export function isRootHashRoute(hash: string = typeof window !== 'undefined' ? window.location.hash : ''): boolean {
  const path = hashToPath(hash).replace(/\/+$/, '') || '/';
  return path === '/' || path === '/index.html';
}

/**
 * 向当前焦点（或 body）派发 Escape 键盘事件，让它冒泡经过 document 捕获/冒泡阶段与 window。
 * 说明：Modal / 阅读器抽屉 / useDialog 的 Esc 监听都挂在 document 捕获阶段，
 * 直接在 window 上 dispatch 不会到达 document，因此从 body / 当前焦点元素派发。
 */
function dispatchEscape(): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  const target: EventTarget =
    active instanceof HTMLElement && active !== document.body ? active : document.body;
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
}

function exitAppSafely(): void {
  try {
    const result = App.exitApp();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch((error: unknown) => {
        console.warn('[Readest] 退出应用失败：', error);
      });
    }
  } catch (error) {
    console.warn('[Readest] 退出应用失败：', error);
  }
}

/** 处理一次物理返回键按压（导出便于单测；正常由 App 监听触发）。 */
export function handleNativeBackButton(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1) 有弹层 / 抽屉：交还 Escape 让组件自行关闭，不离开当前页面
  if (hasOpenOverlay()) {
    dispatchEscape();
    return;
  }

  // 2) 书库根路由：退出应用
  if (isRootHashRoute(window.location.hash)) {
    exitAppSafely();
    return;
  }

  // 3) 子路由：优先回退历史；没有历史可退时直接回书库根路由，避免卡死
  if (window.history.length > 1) {
    window.history.back();
  } else {
    window.location.hash = '#/';
  }
}

let initialized = false;
let initPromise: Promise<() => void> | null = null;
let currentDispose: (() => void) | null = null;

/**
 * 初始化原生壳（幂等）。Web 端直接返回 no-op 清理函数。
 * 返回值：清理函数（移除 backbutton 监听并允许重新初始化）。
 */
export async function initNativeShell(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  if (initialized && initPromise) {
    return initPromise;
  }

  initialized = true;
  initPromise = (async () => {
    try {
      // Capacitor 7 JS API 事件名为 'backButton'（原生 AppPlugin 监听 backButton 并转发）
      const handle = await App.addListener('backButton', () => {
        handleNativeBackButton();
      });

      let disposed = false;
      const dispose = (): void => {
        if (disposed) return;
        disposed = true;
        initialized = false;
        initPromise = null;
        currentDispose = null;
        try {
          const removal = handle?.remove?.();
          if (removal && typeof (removal as Promise<void>).catch === 'function') {
            void (removal as Promise<void>).catch((error: unknown) => {
              console.warn('[Readest] 移除返回键监听失败：', error);
            });
          }
        } catch (error) {
          console.warn('[Readest] 移除返回键监听失败：', error);
        }
      };
      currentDispose = dispose;
      return dispose;
    } catch (error) {
      initialized = false;
      initPromise = null;
      currentDispose = null;
      console.warn('[Readest] 注册 Android 返回键监听失败：', error);
      return () => {};
    }
  })();

  return initPromise;
}

/** 当前是否已注册返回键监听（主要供测试/诊断）。 */
export function isNativeShellInitialized(): boolean {
  return initialized;
}

/**
 * 仅供测试/热更新场景重置模块状态：移除已有监听并允许再次 initNativeShell()。
 * 应用运行期不需要调用。
 */
export function resetNativeShellForTests(): void {
  currentDispose?.();
}
