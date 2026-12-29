/**
 * 阅读器交互层工具（DOM 测量 / 格式化 / 纯判断），供 ReaderPage 与 reader 组件复用。
 */

import type { Block, BookLanguage, ReaderFont, ReaderPreferences } from '../../types';
import { countWords, speedUnit } from '../../lib/words';
import {
  BOTTOM_TOLERANCE_PX,
  READING_LINE_RATIO,
  RESTORE_OFFSET_PX,
  clampNumber,
  type BlockLayoutInput,
} from '../../hooks/trackerHelpers';

/** 生成唯一 id（crypto.randomUUID 不可用时退回随机串） */
export function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // ignore
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 字数单位：中文书「字」，英文书「词」，混排「字词」 */
export function wordUnit(language: BookLanguage | string | undefined): string {
  if (language === 'en') return '词';
  if (language === 'mixed') return '字词';
  return '字';
}

/** 章节眉题：英文书 CHAPTER N，其余 第 N 章 */
export function chapterEyebrow(index: number, language: BookLanguage | string | undefined): string {
  const n = Math.max(0, Math.floor(index)) + 1;
  if (language === 'en') return `CHAPTER ${n}`;
  return `第 ${n} 章`;
}

/** 相对时间：刚刚 / X 分钟前 / X 小时前 / 昨天 / M月D日 / YYYY年M月D日 */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  const diff = now - timestamp;
  if (diff >= 0 && diff < 60_000) return '刚刚';
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const date = new Date(timestamp);
  const nowDate = new Date(now);
  if (!Number.isFinite(date.getTime())) return '';
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfThatDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfThatDay) / 86_400_000);
  if (dayDiff === 1) return '昨天';
  if (dayDiff > 1 && dayDiff < 7) return `${dayDiff} 天前`;
  if (date.getFullYear() === nowDate.getFullYear()) return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/** 该块是否参与翻译：排除图片 / 分隔线 / 代码块，且文本非空、countWords >= 1 */
export function isTranslatableBlock(block: Block): boolean {
  if (!block) return false;
  if (block.type === 'image' || block.type === 'divider' || block.type === 'code') return false;
  const text = (block.text || '').trim();
  if (!text) return false;
  return countWords(text) >= 1;
}

/** 译文缓存 key：`${bookId}:${chapterIndex}:${targetLanguage}:${blockId}` */
export function translationKey(
  bookId: string,
  chapterIndex: number,
  targetLanguage: string,
  blockId: number,
): string {
  return `${bookId}:${chapterIndex}:${targetLanguage}:${blockId}`;
}

/** 文本截断（用于摘录） */
export function excerpt(text: string, max: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max);
}

/** 事件目标是否是可编辑控件（输入框 / textarea / 下拉 / contenteditable） */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === 'function') {
    const editable = el.closest('[contenteditable="true"], [contenteditable=""]');
    if (editable) return true;
  }
  return false;
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  } catch {
    return false;
  }
}

export const READER_FONT_STACKS: Record<ReaderFont, string> = {
  serif: "'Noto Serif SC Variable', 'Songti SC', Georgia, serif",
  sans: "'Noto Sans SC Variable', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  kai: "'LXGW WenKai Screen', 'LXGW WenKai', 'Kaiti SC', 'KaiTi', serif",
  system: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC Variable', sans-serif",
  lora: "'Lora Variable', 'Noto Serif SC Variable', 'Songti SC', serif",
  inter: "'Inter Variable', 'Noto Sans SC Variable', 'PingFang SC', sans-serif",
  instrument: "'Instrument Serif', 'Noto Serif SC Variable', Georgia, serif",
  mono: "'JetBrains Mono Variable', 'Noto Sans SC Variable', ui-monospace, Consolas, monospace",
};

export function shallowEqualReaderPrefs(a: ReaderPreferences, b: ReaderPreferences): boolean {
  return (
    a.theme === b.theme &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.lineHeight === b.lineHeight &&
    a.letterSpacing === b.letterSpacing &&
    a.paragraphSpacing === b.paragraphSpacing &&
    a.firstLineIndent === b.firstLineIndent &&
    a.textAlign === b.textAlign &&
    a.contentWidth === b.contentWidth &&
    a.layout === b.layout &&
    a.showTranslations === b.showTranslations
  );
}

/** 视口阅读线（px，视口坐标） */
export function getReadingLinePx(): number {
  if (typeof window === 'undefined') return 0;
  return window.innerHeight * READING_LINE_RATIO;
}

/** 顶部固定工具栏底部位置（含安全区），兜底 64px（含 1px 进度条） */
export function getToolbarBottom(): number {
  if (typeof document === 'undefined') return 64;
  const toolbar = document.querySelector<HTMLElement>('[data-reader-toolbar]');
  if (toolbar) {
    const rect = toolbar.getBoundingClientRect();
    if (Number.isFinite(rect.bottom) && rect.bottom > 0) return rect.bottom;
  }
  return 64;
}

/** 恢复锚点时段落顶部需要留出的距离：工具栏高度 + 20px */
export function getRestoreOffset(): number {
  return getToolbarBottom() + RESTORE_OFFSET_PX;
}

/** 是否已滚动到章末（距底部 4px 内） */
export function isElementAtBottom(el: HTMLElement, tolerance: number = BOTTOM_TOLERANCE_PX): boolean {
  const maxScroll = el.scrollHeight - el.clientHeight;
  if (maxScroll <= 0) return true;
  return el.scrollTop + el.clientHeight >= el.scrollHeight - tolerance;
}

/** 读取当前容器内所有源段落（[data-source-block]）相对视口的布局 */
export function measureBlockLayouts(container: HTMLElement): BlockLayoutInput[] {
  const nodes = container.querySelectorAll<HTMLElement>('[data-source-block][data-block-id]');
  const layouts: BlockLayoutInput[] = [];
  for (const node of Array.from(nodes)) {
    const id = Number(node.dataset.blockId);
    if (!Number.isFinite(id)) continue;
    const rect = node.getBoundingClientRect();
    layouts.push({ id, top: rect.top, bottom: rect.bottom });
  }
  return layouts;
}

/** 把容器滚动到指定源段落顶部（留出工具栏 + 20px），返回是否找到该段落 */
export function scrollContainerToBlock(
  container: HTMLElement,
  blockId: number,
  offsetPx: number = getRestoreOffset(),
): boolean {
  const node = container.querySelector<HTMLElement>(
    `[data-source-block][data-block-id="${Math.floor(blockId)}"]`,
  );
  if (!node) return false;
  const containerRect = container.getBoundingClientRect();
  const nodeRect = node.getBoundingClientRect();
  const nodeTopInContent = nodeRect.top - containerRect.top + container.scrollTop;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  const target = clampNumber(nodeTopInContent - offsetPx, 0, maxScroll);
  container.scrollTop = target;
  return true;
}

const flashTimers = new WeakMap<Element, number>();

/** 跳转到段落后高亮闪烁 1.5s */
export function flashSourceBlock(container: HTMLElement, blockId: number, durationMs = 1500): void {
  const node = container.querySelector<HTMLElement>(
    `[data-source-block][data-block-id="${Math.floor(blockId)}"]`,
  );
  if (!node) return;
  const prevTimer = flashTimers.get(node);
  if (prevTimer !== undefined) window.clearTimeout(prevTimer);
  node.classList.remove('is-jump-flash');
  // 强制重排以便重复触发动画
  void node.offsetWidth;
  node.classList.add('is-jump-flash');
  const timer = window.setTimeout(() => {
    node.classList.remove('is-jump-flash');
    flashTimers.delete(node);
  }, durationMs);
  flashTimers.set(node, timer);
}

/** 当前视口内可见的源段落 id（工具栏底部以下 ~ 视口 96% 以上） */
export function collectVisibleSourceBlockIds(container: HTMLElement | null): number[] {
  if (!container) return [];
  const topLimit = getToolbarBottom() + 4;
  const bottomLimit = window.innerHeight * 0.96;
  const nodes = container.querySelectorAll<HTMLElement>('[data-source-block][data-block-id]');
  const ids: number[] = [];
  for (const node of Array.from(nodes)) {
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom > topLimit && rect.top < bottomLimit) {
      const id = Number(node.dataset.blockId);
      if (Number.isFinite(id)) ids.push(id);
    }
  }
  ids.sort((a, b) => a - b);
  return ids;
}

/** 复制文本到剪贴板（带降级方案），返回是否成功 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 降级
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 速度单位（短文案沿用 lib/words 的口径） */
export function speedLabel(language: BookLanguage | string | undefined): string {
  return speedUnit(language);
}
